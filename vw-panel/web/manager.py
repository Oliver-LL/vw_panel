"""Form based configuration and bounded, non-interactive Docker tasks."""
from compose_yaml import compose_yaml
import base64
import configparser
import contextlib
import errno
import fcntl
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import selectors
import shlex
import shutil
import socket
import stat
import subprocess
_REAL_SUBPROCESS_RUN = subprocess.run
import tempfile
import threading
import time
import sqlite3
import tarfile
import unicodedata
from urllib.parse import urlsplit


def format_env_value(value):
    value = str(value)
    # Docker Compose env_file does not interpret backslash escapes inside single quotes.
    # Use single quotes for plain values (preserving '$' verbatim and legacy shell compatibility),
    # and double quotes with '\\', '\"', and '\$' escaping when the value contains single quotes or backslashes.
    if "'" in value or '\\' in value:
        escaped = value.replace('\\', '\\\\').replace('"', '\\"').replace('$', '\\$')
        return '"' + escaped + '"'
    return "'" + value + "'"


def split_env_lines(raw):
    """Split dotenv content strictly on LF (stripping optional trailing CR), ignoring Unicode separators."""
    if not raw:
        return []
    lines = raw.split('\n')
    if lines and lines[-1] == '':
        lines.pop()
    return [line[:-1] if line.endswith('\r') else line for line in lines]


def _has_forbidden_char(value):
    for ch in value:
        code = ord(ch)
        if code < 32 or 0x7f <= code <= 0x9f or ch in ('\u2028', '\u2029'):
            return True
        if unicodedata.category(ch) in ('Cc', 'Zl', 'Zp'):
            return True
    return False


def _render_managed_caddy_block(netloc):
    return (
        f'# BEGIN VW_MANAGED {netloc}\n'
        f'{netloc} {{\n'
        f'  reverse_proxy vaultwarden:80 {{\n'
        f'    header_up X-Real-IP {{remote_host}}\n'
        f'  }}\n'
        f'}}\n'
        f'# END VW_MANAGED {netloc}'
    )


def _count_caddy_top_blocks(lines):
    depth = 0
    blocks = 0
    for ln in lines:
        stripped = ln.lstrip()
        if not stripped or stripped.startswith('#'):
            continue
        in_quote = None
        escaped = False
        for ch in stripped:
            if escaped:
                escaped = False
                continue
            if ch == '\\' and in_quote:
                escaped = True
                continue
            if in_quote:
                if ch == in_quote:
                    in_quote = None
                continue
            if ch in ('"', '`'):
                in_quote = ch
            elif ch == '#':
                break
            elif ch == '{':
                if depth == 0:
                    blocks += 1
                depth += 1
            elif ch == '}':
                depth -= 1
                if depth < 0:
                    return -1
    return blocks if depth == 0 else -1


def _update_caddyfile_domain(original_caddy, old_host, new_host):
    old_host = (old_host or '').strip()
    if not old_host:
        raise ValueError('无法识别原密码库域名，已保留原 Caddyfile。')
    esc_old = re.escape(old_host)
    begin_re = re.compile(r'(?m)^# BEGIN VW_MANAGED ' + esc_old + r'[ \t]*\r?$')
    end_re = re.compile(r'(?m)^# END VW_MANAGED ' + esc_old + r'[ \t]*\r?$')
    begin_matches = list(begin_re.finditer(original_caddy))
    end_matches = list(end_re.finditer(original_caddy))
    if begin_matches or end_matches:
        if len(begin_matches) != 1 or len(end_matches) != 1:
            raise ValueError('Caddyfile 中受管标记重复或不完整，已保留原文件。')
        bm, em = begin_matches[0], end_matches[0]
        if em.start() <= bm.end():
            raise ValueError('Caddyfile 中受管标记顺序异常，已保留原文件。')
        inner = original_caddy[bm.end():em.start()]
        eol = '\r\n' if bm.group(0).endswith('\r') else '\n'
        if inner.startswith('\n'):
            inner = inner[1:]
        has_trailing_nl = inner.endswith('\n')
        body_lines = split_env_lines(inner)
        header_re = re.compile(r'^([ \t]*)' + esc_old + r'([ \t]*\{[ \t]*(?:#.*)?)$')
        header_hits = [i for i, ln in enumerate(body_lines) if header_re.match(ln)]
        if len(header_hits) != 1:
            raise ValueError('受管 Caddy 块内未识别到唯一站点头，已保留原文件。')
        hi = header_hits[0]
        body_lines[hi] = header_re.sub(lambda m: m.group(1) + new_host + m.group(2), body_lines[hi])
        # Upgrade bare generated reverse_proxy vaultwarden:80 line to preserve real client IP.
        bare_rp_re = re.compile(r'^([ \t]*)reverse_proxy[ \t]+vaultwarden:80[ \t]*$')
        upgraded = []
        for ln in body_lines:
            match = bare_rp_re.match(ln)
            if match:
                indent = match.group(1)
                upgraded.append(f'{indent}reverse_proxy vaultwarden:80 {{')
                upgraded.append(f'{indent}  header_up X-Real-IP {{remote_host}}')
                upgraded.append(f'{indent}}}')
            else:
                upgraded.append(ln)
        end_suffix = '\r' if em.group(0).endswith('\r') else ''
        block = (
            f'# BEGIN VW_MANAGED {new_host}{eol}'
            + eol.join(upgraded)
            + (eol if has_trailing_nl or upgraded else '')
            + f'# END VW_MANAGED {new_host}{end_suffix}'
        )
        return original_caddy[:bm.start()] + block + original_caddy[em.end():]
    lines = split_env_lines(original_caddy)
    active_lines = [ln.strip() for ln in lines if ln.strip() and not ln.lstrip().startswith('#')]
    if any(re.match(r'^import(?:\s|$)', ln) for ln in active_lines):
        raise ValueError('检测到 Caddyfile 包含 import 指令，已保留原文件。')
    non_comment_text = '\n'.join(re.sub(r'#.*$', '', ln) for ln in active_lines)
    header_re = re.compile(r'^([ \t]*)' + esc_old + r'([ \t]*\{[ \t]*(?:#.*)?)$')
    header_hits = [i for i, ln in enumerate(lines) if header_re.match(ln)]
    if (len(re.findall(r'\breverse_proxy\b', non_comment_text)) == 1
            and _count_caddy_top_blocks(lines) == 1
            and len(header_hits) == 1):
        hi = header_hits[0]
        lines[hi] = header_re.sub(lambda m: m.group(1) + new_host + m.group(2), lines[hi])
        trailing = '\n' if original_caddy.endswith('\n') else ''
        return '\n'.join(lines) + trailing
    raise ValueError('未识别到独立或带管理标记的站点配置，已保留原文件。')


_RCLONE_SECRET_KEYS = frozenset({
    'secret_access_key', 'pass', 'password', 'token', 'client_secret',
    'key', 'api_key', 'sas_url', 'account_key',
})

_SAFE_BACKUP_SUFFIX_RE = re.compile(
    r'^(?:[A-Za-z0-9_. -]|%(?:%|[-_0]?[YymdjHIMSsFNzZUVWGguwCaAbBhpP])){1,100}$'
)


def _extract_docker_run_name(args):
    if not isinstance(args, (list, tuple)) or len(args) < 3 or args[0] != 'docker' or args[1] != 'run':
        return None
    i = 2
    while i < len(args):
        arg = args[i]
        if not isinstance(arg, str):
            i += 1
            continue
        if arg == '--':
            break
        if arg == '--name' and i + 1 < len(args):
            return args[i + 1] if isinstance(args[i + 1], str) else None
        if arg.startswith('--name='):
            return arg.split('=', 1)[1]
        i += 1
    return None


def _cleanup_timed_out_container(args, container_name=None):
    target = container_name or _extract_docker_run_name(args)
    if target and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,127}', target):
        try:
            subprocess.run(
                ['docker', 'rm', '-f', target],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=15,
            )
        except (OSError, subprocess.SubprocessError):
            pass


def read_vars(path):
    values = {}
    if path.is_file():
        for line in split_env_lines(path.read_text()):
            if '=' not in line or line.lstrip().startswith('#'):
                continue
            key, value = line.split('=', 1)
            if len(value) >= 2 and value.startswith("'") and value.endswith("'"):
                value = re.sub(r'\\(.)', lambda m: m.group(1) if m.group(1) in ("'", '\\') else m.group(0), value[1:-1])
            elif len(value) >= 2 and value.startswith('"') and value.endswith('"'):
                value = re.sub(r'\\(.)', lambda m: m.group(1) if m.group(1) in ('"', '\\', '$') else m.group(0), value[1:-1])
            values[key] = value
    return values


def write_private(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + '.' + secrets.token_hex(6))
    fd = os.open(temp, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    try:
        with os.fdopen(fd, 'w') as stream:
            stream.write(text)
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def write_in_place_private(path, text):
    # Preserve the inode of an existing regular file (e.g. a single-file Docker bind mount like Caddyfile).
    path = Path(path)
    if path.is_symlink():
        raise ValueError('配置文件不能是符号链接。')
    if not path.exists():
        write_private(path, text)
        return
    if not path.is_file():
        raise ValueError('配置路径不是普通文件。')
    data = text.encode('utf-8')
    flags = os.O_RDWR | getattr(os, 'O_NOFOLLOW', 0)
    fd = os.open(path, flags)
    try:
        st = os.fstat(fd)
        os.lseek(fd, 0, os.SEEK_SET)
        chunks = []
        while True:
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            chunks.append(chunk)
        original = b''.join(chunks)
        os.lseek(fd, 0, os.SEEK_SET)
        try:
            view = memoryview(data)
            written = 0
            while written < len(data):
                written += os.write(fd, view[written:])
            os.ftruncate(fd, len(data))
            os.fsync(fd)
        except OSError:
            try:
                os.lseek(fd, 0, os.SEEK_SET)
                view = memoryview(original)
                restored = 0
                while restored < len(original):
                    restored += os.write(fd, view[restored:])
                os.ftruncate(fd, len(original))
                os.fsync(fd)
            except OSError:
                pass
            raise
        mode = stat.S_IMODE(st.st_mode)
        if mode not in (0o600, 0o640, 0o644):
            os.fchmod(fd, 0o600)
    finally:
        os.close(fd)


def update_vars(path, updates):
    # Preserve comments and every unknown setting, including upstream secrets.
    original = path.read_text() if path.exists() else None
    old = split_env_lines(original) if original is not None else []
    result = [line for line in old if line.split('=', 1)[0] not in updates]
    for key, value in updates.items():
        result.append(key + '=' + format_env_value(value))
    if original is not None:
        write_private(path.with_name(path.name + '.panel-backup'), original)
    write_private(path, '\n'.join(result) + '\n')


def text(value, label, maximum=512):
    if not isinstance(value, str) or len(value) > maximum or _has_forbidden_char(value):
        raise ValueError(label + '格式不正确。')
    return value.strip()


def secret_text(value, label, maximum=1024):
    text(value, label, maximum)
    if not value.strip():
        raise ValueError(label + '不能仅包含空白字符。')
    return value


def number(value, label, low, high):
    try:
        value = int(value)
    except (ValueError, TypeError):
        raise ValueError(label + '必须是整数。')
    if not low <= value <= high:
        raise ValueError('%s必须在 %s～%s 之间。' % (label, low, high))
    return value


from operations import OperationsMixin, EXTRA_TASKS
from proxy_environment import existing_network, ensure_caddy_available
from managed_proxy import ManagedProxyMixin, ensure_proxy_ports


class Manager(ManagedProxyMixin, OperationsMixin):
    def __init__(self, state_dir, memory=None):
        self.state = Path(state_dir)
        self.memory = memory or Path.home() / '.vw_deploy.conf'
        self.job = {'id': '', 'state': 'idle', 'title': '暂无任务', 'output': '', 'error': ''}
        self.mutex = threading.RLock()
        self.storage_provider_lock=threading.Lock()
        self.storage_provider_cache=None
        self.logfile = None
        if self.state.is_dir():
            for stale in self.state.glob('panel-task-*.log'):
                try:
                    stale.unlink(missing_ok=True)
                except OSError:
                    pass
            for stale_dir in self.state.glob('remote-wizard-*'):
                if stale_dir.is_dir() and not stale_dir.is_symlink():
                    shutil.rmtree(stale_dir, ignore_errors=True)
        try:
            _, backup = self.paths()
            uploaded = backup / 'backups' / 'uploaded'
            if uploaded.is_dir() and not uploaded.is_symlink():
                for stale_upload in uploaded.glob('*.uploading'):
                    try:
                        if stale_upload.is_file() and not stale_upload.is_symlink():
                            stale_upload.unlink(missing_ok=True)
                    except OSError:
                        pass
        except OSError:
            pass

    @staticmethod
    def _escape_memory_value(value):
        return str(value).replace('\\', '\\\\').replace('"', '\\"').replace('$', '\\$').replace('`', '\\`')

    def _write_memory(self, memory):
        # Script memory uses double quoted literals; escape shell metacharacters.
        write_private(self.memory, '\n'.join('%s="%s"' % (k, self._escape_memory_value(v)) for k, v in memory.items()) + '\n')

    def _active_managed_proxy(self, memory=None):
        memory = memory if memory is not None else read_vars(self.memory)
        kind = memory.get('PANEL_PROXY_KIND')
        if kind not in ('npm', 'nginx'):
            return None
        if memory.get('PANEL_PROXY_DETACHED') == 'true':
            return None
        if memory.get('PROXY_MODE') not in ('', 'docker_ext') or memory.get('PANEL_PROXY_TARGET'):
            return None
        recorded_dir = memory.get('PANEL_PROXY_DIR', '')
        if recorded_dir and Path(recorded_dir) != self.root() / kind:
            return None
        return kind

    def public_proxy(self):
        try:
            return super().public_proxy()
        except (OSError, ValueError):
            return {}

    def _check_host_ext_port(self, port):
        panel_file = self.state / 'panel.json'
        if panel_file.is_file():
            try:
                panel_cfg = json.loads(panel_file.read_text())
            except (OSError, ValueError):
                panel_cfg = {}
            if isinstance(panel_cfg, dict) and panel_cfg.get('port') == port:
                raise ValueError('密码库端口不能与管理面板端口（%s）相同。' % port)
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
                probe.bind(('127.0.0.1', port))
        except OSError as error:
            if error.errno == errno.EADDRINUSE:
                raise ValueError('本机端口 127.0.0.1:%s 已被占用，请更换密码库端口。' % port) from None

    @contextlib.contextmanager
    def exclusive(self):
        self.state.mkdir(parents=True, exist_ok=True)
        with (self.state / 'operation.lock').open('a') as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise ValueError('已有任务或高级控制台正在运行，请结束后再操作。')
            yield

    def revision(self, scope):
        app, backup = self.paths()
        folder = app if scope == 'core' else backup
        if not (folder / 'docker-compose.yml').exists():
            return None
        paths = [folder / 'docker-compose.yml', folder / ('vaultwarden.env' if scope == 'core' else 'backup.env')]
        proxy_invalid = False
        if scope == 'core':
            memory = read_vars(self.memory)
            if memory.get('PROXY_MODE') == 'caddy' and memory.get('CADDY_DIR'):
                paths.append(Path(memory['CADDY_DIR']) / 'Caddyfile')
            if self._active_managed_proxy(memory):
                try:
                    proxy_dir = self.proxy_folder(memory)
                except (OSError, ValueError):
                    proxy_dir = None
                    proxy_invalid = True
                if proxy_dir is not None:
                    paths.extend(proxy_dir / name for name in ('settings.json', 'docker-compose.yml', 'desired.conf', 'credentials.json'))
        else:
            paths.append(folder / 'vw-backup-config/rclone/rclone.conf')
        digest = hashlib.sha256()
        if proxy_invalid:
            digest.update(b'proxy-invalid\0')
        for file in paths:
            digest.update(str(file).encode());digest.update(b'\0')
            if file.name in ('vaultwarden.env','backup.env'):
                digest.update(json.dumps(read_vars(file),sort_keys=True,ensure_ascii=False).encode())
            else:
                digest.update(file.read_bytes() if file.exists() else b'absent')
            digest.update(b'\0')
        return digest.hexdigest()

    def application_record(self):
        path = self.state / 'application.json'
        return json.loads(path.read_text()) if path.exists() else {}

    def application_state(self):
        record = self.application_record()
        result = {}
        for scope in ('core', 'backup'):
            revision = self.revision(scope)
            item = record.get(scope, {})
            if revision is None: result[scope] = 'unconfigured'
            elif item.get('applied') == revision: result[scope] = 'applied'
            elif item.get('applied') or item.get('pending'): result[scope] = 'pending'
            else: result[scope] = 'unknown'
        return result

    def note_changes(self, before):
        record = self.application_record()
        changed = False
        for scope, previous in before.items():
            revision = self.revision(scope)
            if revision != previous and revision:
                item = record.setdefault(scope, {})
                item['pending'] = revision
                changed = True
        if changed:
            write_private(self.state / 'application.json', json.dumps(record))

    def note_applied(self, scope):
        revision = self.revision(scope)
        if revision:
            record = self.application_record()
            record[scope] = {'applied': revision}
            write_private(self.state / 'application.json', json.dumps(record))

    def root(self):
        saved = read_vars(self.memory)
        value = saved.get('VW_DIR', '/opt/vaultwarden')
        # Legacy script quotes its values with double quotes. Never source this file.
        return Path(value)

    def paths(self):
        root = self.root()
        return root / 'vaultwarden', root / 'vaultwarden-backup'

    def config(self):
        app, backup = self.paths()
        core = read_vars(app / 'vaultwarden.env')
        bk = read_vars(backup / 'backup.env')
        memory = read_vars(self.memory)
        safe_keys = ('DOMAIN', 'SERVER_ADMIN_EMAIL', 'SIGNUPS_ALLOWED', 'INVITATIONS_ALLOWED',
                     'SENDS_ALLOWED', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURITY', 'SMTP_FROM', 'SMTP_USERNAME')
        from existing_npm import public_route
        return {'external_proxy':public_route(self,memory,core),'application': self.application_state(), 'directory': str(self.root()), 'configured': (app / 'docker-compose.yml').exists(),
                'backup_configured': (backup / 'docker-compose.yml').exists(),
                'mode': self._active_managed_proxy(memory) or memory.get('PROXY_MODE', 'caddy'), 'proxy': self.public_proxy(), 'port': memory.get('EXT_PORT', '8080'),
                'network': memory.get('DOCKER_NET', 'vaultwarden_net'), 'proxy_target':memory.get('PANEL_PROXY_TARGET',''),
                'core': {key: core.get(key, '') for key in safe_keys},
                'admin_set': bool(core.get('ADMIN_TOKEN')), 'smtp_password_set': bool(core.get('SMTP_PASSWORD')),
                'backup': {**{key: bk.get(key, '') for key in ('CRON','BACKUP_KEEP_DAYS','TIMEZONE','ZIP_TYPE','BACKUP_FILE_SUFFIX','DISPLAY_NAME')},'ZIP_ENABLE':bk.get('ZIP_ENABLE','TRUE').upper()!='FALSE'},
                'extras': self.extended_config(), 'zip_password_set': bool(bk.get('ZIP_PASSWORD')), 'remote': self.remote_info(), 'files': self.files()}

    def remote_info(self):
        _, backup = self.paths()
        env = read_vars(backup / 'backup.env')
        parser = configparser.ConfigParser(interpolation=None)
        path = backup / 'vw-backup-config/rclone/rclone.conf'
        try:
            parser.read(path)
            name = env.get('RCLONE_REMOTE_NAME', '')
            section = parser[name] if name in parser else {}
            url = section.get('url', '')
            from environment import sensitive
            if sensitive('url', url):url=''
            return {'name': name, 'type': section.get('type', ''),
                    'url': url, 'user': section.get('user', ''),
                    'directory': env.get('RCLONE_REMOTE_DIR', '/VaultBackup'),
                    'password_set': bool(section.get('pass'))}
        except (configparser.Error, UnicodeDecodeError):
            return {'name': '', 'type': 'unknown'}

    def files(self):
        _, backup = self.paths()
        folder = backup / 'backups'
        if not folder.exists():
            return []
        entries = []
        for p in folder.rglob('*'):
            try:
                if p.is_symlink() or p.name.endswith('.uploading'):
                    continue
                st = p.stat()
                if not stat.S_ISREG(st.st_mode):
                    continue
                entries.append((st.st_mtime, str(p.relative_to(folder)), st.st_size))
            except OSError:
                continue
        entries.sort(key=lambda item: item[0], reverse=True)
        return [{'name': name, 'size': size, 'modified': mtime} for mtime, name, size in entries[:40]]

    def save(self, section, data):
        with self.exclusive():
            before = {scope: self.revision(scope) for scope in ('core', 'backup')}
            try:
                result = self._save(section, data)
            finally:
                self.note_changes(before)
            scope = 'core' if section in ('core','permissions','mail','advanced','push','core-env') else 'backup'
            state = self.application_state()[scope]
            if scope=='core' and not read_vars(self.paths()[0]/'vaultwarden.env').get('ADMIN_TOKEN'):
                result['message']='配置已保存。设置管理口令后即可部署密码库。'
            elif state=='pending':
                result['message']=('密码库' if scope=='core' else '备份')+'设置已保存，等待应用到服务。'
            elif state=='applied':
                result['message']='设置已保存，内容未改变，无需重新应用。'
            else:
                result['message']='设置已保存。现有部署尚无应用记录，可按需重新应用。'
            return result

    def _save(self, section, data):
        app, backup = self.paths()
        if section == 'core':
            return self.save_core(data, app)
        if section in ('core-env','backup-env'):
            from environment import save_environment
            save_environment(self,'core' if section=='core-env' else 'backup',data)
            return {'ok':True,'message':'环境配置已保存。'}
        if section == 'permissions':
            if not (app/'vaultwarden.env').exists():raise ValueError('请先保存基本信息。')
            updates={}
            for key in ('SIGNUPS_ALLOWED','INVITATIONS_ALLOWED','SENDS_ALLOWED'):
                if not isinstance(data.get(key),bool):raise ValueError('开关值不正确。')
                updates[key]=str(data[key]).lower()
            update_vars(app/'vaultwarden.env',updates)
            return {'ok':True,'message':'注册与权限已保存。'}
        if section == 'mail':
            if not (app / 'vaultwarden.env').exists():
                raise ValueError('请先保存密码库配置。')
            keys = ('SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURITY', 'SMTP_FROM', 'SMTP_USERNAME')
            updates = {key: text(data.get(key, ''), key) for key in keys}
            if updates['SMTP_PORT']:
                number(updates['SMTP_PORT'], '邮件端口', 1, 65535)
            if updates['SMTP_SECURITY'] not in ('starttls', 'force_tls', 'off'):
                raise ValueError('请选择邮件加密方式。')
            if data.get('SMTP_PASSWORD'):
                updates['SMTP_PASSWORD'] = secret_text(data['SMTP_PASSWORD'], '邮件密码')
            update_vars(app / 'vaultwarden.env', updates)
        elif section in ('advanced','push','notifications','targets'):
            self.save_extended(section,data)
        elif section == 'backup':
            if not (app / 'docker-compose.yml').exists():
                raise ValueError('请先配置密码库。')
            cron = data.get('CRON', '')
            if not isinstance(cron,str) or len(cron.split())!=5 or not re.fullmatch(r'[0-9* /,\-]+',cron):
                raise ValueError('请输入标准五段 CRON 表达式。')
            bounds=((0,59),(0,23),(1,31),(1,12),(0,7))
            for part,(low,high) in zip(cron.split(),bounds):
                for item in part.split(','):
                    base,sep,step=item.partition('/')
                    if sep and (not step.isdigit() or not 1<=int(step)<=high):raise ValueError('CRON 步长无效。')
                    if base!='*':
                        values=base.split('-')
                        if len(values)>2 or any(not v.isdigit() or not low<=int(v)<=high for v in values):raise ValueError('CRON 数值超出范围。')
                        if len(values)==2 and int(values[0])>int(values[1]):raise ValueError('CRON 范围无效。')
            timezone = text(data.get('TIMEZONE', 'Asia/Shanghai'), '时区')
            if not re.fullmatch(r'[A-Za-z_]+(?:/[A-Za-z0-9_+\-]+)+|UTC', timezone):
                raise ValueError('时区格式不正确。')
            updates = {'CRON': cron, 'TIMEZONE': timezone,
                       'BACKUP_KEEP_DAYS': number(data.get('BACKUP_KEEP_DAYS'), '保留天数', 0, 3650)}
            old = read_vars(backup / 'backup.env')
            enabled=data.get('ZIP_ENABLE',old.get('ZIP_ENABLE','TRUE').upper()!='FALSE')
            if not isinstance(enabled,bool):raise ValueError('打包压缩开关不正确。')
            if 'ZIP_ENABLE' in data:updates['ZIP_ENABLE']='TRUE' if enabled else 'FALSE'
            if 'ZIP_TYPE' in data:
                if data['ZIP_TYPE'] not in ('zip','7z'):raise ValueError('请选择 zip 或 7z。')
                updates['ZIP_TYPE']=data['ZIP_TYPE']
            if 'BACKUP_FILE_SUFFIX' in data:
                suffix=text(data['BACKUP_FILE_SUFFIX'],'文件名后缀',100)
                if not suffix or suffix in ('.','..') or not _SAFE_BACKUP_SUFFIX_RE.fullmatch(suffix):
                    raise ValueError('文件名后缀不正确，不能包含目录、控制字符或不安全的日期占位符。')
                updates['BACKUP_FILE_SUFFIX']=suffix
            if 'DISPLAY_NAME' in data:updates['DISPLAY_NAME']=text(data['DISPLAY_NAME'],'备份显示名称',100)
            if enabled and data.get('ZIP_PASSWORD'):
                password = secret_text(data['ZIP_PASSWORD'], '备份密码')
                if len(password) < 12:
                    raise ValueError('备份密码至少 12 个字符。')
                updates['ZIP_PASSWORD'] = password
            elif enabled and not old.get('ZIP_PASSWORD'):
                raise ValueError('首次配置请设置备份加密密码。')
            if not (backup / 'docker-compose.yml').exists():
                config_file = backup / 'vw-backup-config/rclone/rclone.conf'
                existing = config_file.read_text() if config_file.exists() else ''
                names = set(re.findall(r'(?m)^\[([^\]]+)\]\s*$', existing))
                local_name = 'BitwardenBackup'
                if local_name in names:
                    section = re.search(r'(?ms)^\[%s\][^\n]*(?:\n|\Z)(.*?)(?=^\[|\Z)' % re.escape(local_name), existing)
                    if not re.search(r'(?mi)^\s*type\s*=\s*local\s*$', section.group(1) if section else ''):
                        local_name = 'PanelLocal'
                        index = 0
                        while local_name in names:
                            index += 1
                            local_name = 'PanelLocal' + str(index)
                if not read_vars(backup / 'backup.env').get('RCLONE_REMOTE_NAME'):
                    updates.update(RCLONE_REMOTE_NAME=local_name, RCLONE_REMOTE_DIR='/vwp/backups/archive')
                updates.setdefault('BACKUP_FILE_SUFFIX','%Y%m%d-%H%M%S')
                for name in ('backups', 'vw-backup-config/rclone'):
                    (backup / name).mkdir(parents=True, exist_ok=True)
                if not existing.strip():
                    write_private(config_file, '[%s]\ntype = local\n' % local_name)
                elif local_name not in names:
                    write_private(config_file.with_name('rclone.conf.panel-backup'), existing)
                    write_private(config_file, existing.rstrip() + '\n\n[%s]\ntype = local\n' % local_name)
                compose = {'services': {'backup': {'image': 'ttionya/vaultwarden-backup:latest',
                    'container_name': 'vaultwarden-backup', 'restart': 'unless-stopped',
                    'env_file': ['./backup.env'], 'volumes': ['../vaultwarden/data:/bitwarden/data:ro',
                    './backups:/vwp/backups', './vw-backup-config:/config']}}}
                write_private(backup / 'docker-compose.yml', compose_yaml(compose))
            update_vars(backup / 'backup.env', updates)
            from backup_result import prepare_storage
            prepare_storage(self)
        else:
            raise ValueError('未知配置页面。')
        return {'ok': True, 'message': '已保存。点击“应用配置”后生效。'}


    def save_core(self, data, app):
        current = self.config()
        domain = text(data.get('DOMAIN', ''), '密码库地址')
        if not domain or any(c.isspace() for c in domain):
            raise ValueError('请输入完整的 HTTPS 密码库域名，不带路径或空白字符。')
        if '://' not in domain:
            domain = 'https:' + domain if domain.startswith('//') else 'https://' + domain
        p = urlsplit(domain)
        if (p.scheme != 'https' or not p.hostname or p.path not in ('', '/')
                or p.query or p.fragment or p.username is not None or p.password is not None):
            raise ValueError('请输入完整的 HTTPS 密码库域名，不带路径。')
        authority = p.netloc
        if not authority or '@' in authority or '[' in authority or ']' in authority or any(c.isspace() for c in authority):
            raise ValueError('域名格式不正确。')
        if ':' in authority:
            raw_host, raw_port = authority.split(':', 1)
            if not re.fullmatch(r'[0-9]{1,5}', raw_port) or not 1 <= int(raw_port) <= 65535:
                raise ValueError('域名端口格式不正确。')
            domain_port = int(raw_port)
        else:
            raw_host = authority
            domain_port = None
        if not raw_host or raw_host.startswith('.') or '..' in raw_host:
            raise ValueError('域名格式不正确。')
        host = raw_host.rstrip('.').lower()
        try:
            ipaddress.ip_address(host)
        except ValueError:
            pass
        else:
            raise ValueError('域名格式不正确，不能直接使用 IP 地址。')
        labels = host.split('.') if host else []
        if (not host or len(host) > 253 or len(labels) < 2
                or any(not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label) for label in labels)
                or not re.fullmatch(r'(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})', labels[-1])):
            raise ValueError('域名格式不正确，请填写完整域名（例如 vault.example.com）。')
        canonical_netloc = f'{host}:{domain_port}' if domain_port and domain_port != 443 else host
        canonical_domain = 'https://' + canonical_netloc
        panel_file = self.state / 'panel.json'
        if panel_file.is_file():
            try:
                panel_cfg = json.loads(panel_file.read_text())
            except (OSError, ValueError):
                panel_cfg = {}
            if isinstance(panel_cfg, dict):
                panel_hosts = set()
                route = panel_cfg.get('panel_route')
                if isinstance(route, dict) and isinstance(route.get('origin'), str):
                    rh = (urlsplit(route['origin']).hostname or '').rstrip('.').lower()
                    if rh:
                        panel_hosts.add(rh)
                for item in panel_cfg.get('origins') or []:
                    if isinstance(item, str):
                        oh = (urlsplit(item).hostname or '').rstrip('.').lower()
                        if oh:
                            panel_hosts.add(oh)
                if host in panel_hosts:
                    raise ValueError('此域名已用于管理面板，请为密码库使用另一个域名。')
        password = data.get('ADMIN_TOKEN', '')
        updates = {'DOMAIN': canonical_domain, 'SERVER_ADMIN_EMAIL': text(data.get('SERVER_ADMIN_EMAIL', ''), '邮箱')}
        for key in ('SIGNUPS_ALLOWED', 'INVITATIONS_ALLOWED', 'SENDS_ALLOWED'):
            if key in data:
                if not isinstance(data[key],bool):raise ValueError('开关值不正确。')
                updates[key]=str(data[key]).lower()
            else:
                existing=current['core'].get(key,'')
                default=not current['configured'] if key=='SIGNUPS_ALLOWED' else key=='INVITATIONS_ALLOWED'
                updates[key]=existing if existing in ('true','false') else str(default).lower()
        # Token hashing is a separate job; never store a new plaintext admin token.
        if password:
            raise ValueError('请通过“设置管理口令”单独提交密码。')
        memory = read_vars(self.memory)
        caddy_rollback = None
        host_ext_rollback = None
        if not current['configured']:
            directory = text(data.get('directory', '/opt/vaultwarden'), '安装目录')
            if not re.fullmatch(r'/[A-Za-z0-9_./-]+', directory) or '..' in Path(directory).parts or len(Path(directory).parts) < 3:
                raise ValueError('请使用 /opt/vaultwarden 这样的独立绝对目录。')
            app = Path(directory) / 'vaultwarden'
            if app.exists() and any(app.iterdir()):
                raise ValueError('目标已有文件，请先确认原部署目录，避免覆盖已有数据。')
            mode = data.get('mode', 'caddy')
            if mode not in ('caddy', 'npm', 'nginx', 'host_ext', 'docker_ext'):
                raise ValueError('请选择访问方式。')
            default_network = {'caddy': 'caddy_default', 'npm': 'nginx-proxy-manager_default', 'nginx': 'nginx_default'}
            network = text(default_network[mode] if mode in default_network else data.get('network', 'vaultwarden_net'), '网络名')
            if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,63}', network):
                raise ValueError('Docker 网络名不正确。')
            if mode == 'docker_ext':
                existing_network(network)
            elif mode == 'caddy':
                ensure_caddy_available()
            if mode in ('caddy', 'npm', 'nginx') and domain_port not in (None, 443):
                raise ValueError('自动安装的反代使用 HTTPS 443 端口，请填写不带自定义端口的域名。')
            port = number(data.get('port', 8080), '密码库端口', 1024, 65535)
            if mode == 'host_ext':
                self._check_host_ext_port(port)
            proxy_plan = self.prepare_proxy(mode, Path(directory), host, network, updates['SERVER_ADMIN_EMAIL'], data, existing=memory.get('PANEL_PROXY_KIND')==mode and memory.get('PANEL_PROXY_DIR')==str(Path(directory)/mode)) if mode in ('npm', 'nginx') else None
            target=data.get('PROXY_TARGET','')
            if not isinstance(target,str) or target and not re.fullmatch(r'(?:[a-f0-9]{12,64}|host:(?:nginx|caddy|traefik|haproxy|apache2|httpd))',target):
                raise ValueError('所选反代信息无效，请重新检测。')
            match = None
            if target:
                from proxy_environment import detect_environment
                choices=detect_environment().get('proxies',[])
                match=next((item for item in choices if item['id']==target and item.get('running')),None)
                if not match or mode not in ('host_ext','docker_ext') or (mode=='host_ext' and match.get('source')!='host') or (mode=='docker_ext' and network not in match.get('networks',[])):
                    raise ValueError('所选反代或网络已变化，请重新检测后保存。')
            memory['PANEL_PROXY_TARGET']=target
            proxy_name = match.get('name', '').strip() if (match and isinstance(match.get('name'), str)) else ''
            if proxy_name and not _has_forbidden_char(proxy_name):
                memory['PANEL_PROXY_NAME'] = proxy_name
            else:
                memory.pop('PANEL_PROXY_NAME', None)
            memory.update(VW_DIR=directory, PROXY_MODE='docker_ext' if mode in ('npm', 'nginx') else mode, DOCKER_NET=network, EXT_PORT=str(port),
                          SKIP_CADDY='false' if mode == 'caddy' else 'true')
            service = {'image': 'vaultwarden/server:latest', 'container_name': 'vaultwarden',
                       'restart': 'unless-stopped', 'env_file': ['./vaultwarden.env'],
                       'volumes': ['./data:/data'], 'networks': [network]}
            if mode == 'host_ext':
                service['ports'] = ['127.0.0.1:%s:80' % port]
            compose = {'services': {'vaultwarden': service}, 'networks': {network: {'external': True}}}
            if mode == 'caddy':
                caddy = Path(directory) / 'caddy'
                if caddy.exists() and any(caddy.iterdir()):
                    raise ValueError('Caddy 目录已存在，请先确认配置。')
            (app / 'data').mkdir(parents=True, exist_ok=True)
            write_private(app / 'docker-compose.yml', compose_yaml(compose))
            if mode == 'caddy':
                proxy = {'services': {'caddy': {'image': 'caddy:2', 'container_name': 'caddy',
                    'restart': 'unless-stopped', 'ports': ['80:80', '443:443'], 'networks': [network],
                    'volumes': ['./Caddyfile:/etc/caddy/Caddyfile:ro', './data:/data', './config:/config']}},
                    'networks': {network: {'external': True}}}
                write_private(caddy / 'docker-compose.yml', compose_yaml(proxy))
                write_private(caddy / 'Caddyfile', _render_managed_caddy_block(canonical_netloc) + '\n')
                memory.update(CADDY_DIR=str(caddy), CADDY_EXISTS='false')
                memory.pop('EXISTING_CADDY_ID', None)
            if proxy_plan:
                self.write_proxy_plan(proxy_plan)
                memory.update(PANEL_PROXY_KIND=mode, PANEL_PROXY_DIR=str(proxy_plan[0]))
                memory.pop('PANEL_PROXY_DETACHED', None)
            else:
                old_kind = memory.get('PANEL_PROXY_KIND')
                old_dir = memory.get('PANEL_PROXY_DIR')
                keep_managed = False
                if old_kind in ('npm', 'nginx') and old_dir:
                    try:
                        old_path = Path(old_dir)
                        if not old_path.is_symlink() and (old_path / 'managed.json').is_file():
                            keep_managed = True
                    except OSError:
                        pass
                if keep_managed:
                    memory['PANEL_PROXY_DETACHED'] = 'true'
                else:
                    memory.pop('PANEL_PROXY_KIND', None)
                    memory.pop('PANEL_PROXY_DIR', None)
                    memory.pop('PANEL_PROXY_DETACHED', None)
            self._write_memory(memory)
            updates.update(TZ='Asia/Shanghai', WEB_VAULT_ENABLED='true', ENABLE_DB_WAL='true')
        elif current['mode'] == 'caddy':
            if domain_port not in (None, 443):
                raise ValueError('自动安装的反代使用 HTTPS 443 端口。')
            old_domain = current['core'].get('DOMAIN', '')
            old_host = urlsplit(old_domain).netloc
            if old_domain != canonical_domain and old_host != canonical_netloc:
                caddy_file=Path(memory.get('CADDY_DIR','/nonexistent'))/'Caddyfile'
                if not caddy_file.exists():raise ValueError('没有找到已管理的 Caddy 配置文件。')
                original_caddy=caddy_file.read_text()
                content = _update_caddyfile_domain(original_caddy, old_host, canonical_netloc)
                caddy_rollback = (caddy_file, original_caddy, content)
        elif current['mode'] == 'host_ext' and 'port' in data and data.get('port') not in (None, ''):
            new_port = number(data.get('port'), '密码库端口', 1024, 65535)
            old_port = str(memory.get('EXT_PORT', '8080'))
            if str(new_port) != old_port:
                self._check_host_ext_port(new_port)
                compose_path = app / 'docker-compose.yml'
                if not compose_path.is_file():
                    raise ValueError('未找到密码库 docker-compose.yml 文件。')
                original_compose = compose_path.read_text()
                port_pattern = re.compile(r'([\'"]?127\.0\.0\.1:)' + re.escape(old_port) + r'(:80[\'"]?)')
                if not port_pattern.search(original_compose):
                    raise ValueError('未在 docker-compose.yml 中找到原端口映射 127.0.0.1:%s:80，已保留原文件。' % old_port)
                updated_compose = port_pattern.sub(r'\g<1>' + str(new_port) + r'\g<2>', original_compose, count=1)
                original_memory = self.memory.read_text() if self.memory.is_file() else None
                updated_memory = dict(memory, EXT_PORT=str(new_port))
                host_ext_rollback = (compose_path, original_compose, updated_compose, original_memory, updated_memory)
        if current['configured'] and current['mode'] in ('npm', 'nginx'):
            if domain_port not in (None, 443):raise ValueError('自动安装的反代使用 HTTPS 443 端口。')
            plan = self.prepare_proxy(current['mode'], self.root(), host, current['network'], updates['SERVER_ADMIN_EMAIL'], data, existing=True)
            self.write_proxy_plan(plan)
        env_path = app / 'vaultwarden.env'
        env_original = env_path.read_text() if env_path.is_file() else None
        update_vars(env_path, updates)
        try:
            if caddy_rollback is not None:
                caddy_file, original_caddy, content = caddy_rollback
                write_private(caddy_file.with_name('Caddyfile.panel-backup'), original_caddy)
                write_in_place_private(caddy_file, content)
            if host_ext_rollback is not None:
                compose_path, original_compose, updated_compose, original_memory, updated_memory = host_ext_rollback
                write_private(compose_path.with_name('docker-compose.yml.panel-backup'), original_compose)
                write_private(compose_path, updated_compose)
                self._write_memory(updated_memory)
        except Exception:
            try:
                if env_original is not None:
                    write_private(env_path, env_original)
                if caddy_rollback is not None:
                    write_in_place_private(caddy_rollback[0], caddy_rollback[1])
                if host_ext_rollback is not None:
                    write_private(host_ext_rollback[0], host_ext_rollback[1])
                    if host_ext_rollback[3] is not None:
                        write_private(self.memory, host_ext_rollback[3])
            except OSError:
                pass
            raise
        return {'ok': True, 'message': '密码库配置已保存。首次部署请设置管理口令，再点击“部署 / 应用配置”。'}

    def task(self):
        with self.mutex:
            worker=getattr(self,'task_worker',None)
            if self.job.get('state')=='running' and worker is not None and getattr(self,'task_worker_job',None)==self.job.get('id') and not worker.is_alive():
                self.job.update(state='failed',error='后台任务已异常结束，请重新读取配置后重试；现在可以更新面板。')
            result = dict(self.job)
            if self.logfile:
                self.logfile.flush()
                with open(self.logfile.name, 'rb') as stream:
                    stream.seek(max(0, os.fstat(stream.fileno()).st_size - 64000))
                    result['output'] = stream.read().decode('utf-8', 'replace')
            return result

    def start(self, action, data, application=None):
        titles = {'deploy': '部署 / 应用配置', 'stop': '停止密码库', 'upgrade': '升级密码库',
                  'backup-start': '应用备份配置', 'backup-stop': '停止自动备份', 'backup-now': '立即备份',
                  'admin-token': '加密管理口令', 'logs': '读取服务日志', 'backup-logs': '读取备份日志', 'install-docker': '安装 Docker', 'remote-save': '连接 WebDAV 备份存储'}
        titles.update(EXTRA_TASKS)
        if application is not None:
            titles.update({'panel-domain': '配置面板域名', 'panel-domain-repair': '修复面板反代'})
        if not isinstance(action, str) or action not in titles:
            raise ValueError('未知操作。')
        if action in ('stop', 'upgrade', 'backup-stop', 'install-docker') and data.get('confirmed') is not True:
            raise ValueError('请确认此操作。')
        # Acquire the cross-process lock before reading/preparing mutable state to avoid races.
        guard = self.exclusive()
        guard.__enter__()
        try:
            if action in ('panel-domain', 'panel-domain-repair'):
                password = data
            elif action in EXTRA_TASKS:
                password=self.prepare_extended(action,data)
            elif action == 'admin-token':
                password = secret_text(data.get('password', ''), '管理口令')
                if len(password) < 12:
                    raise ValueError('管理口令至少 12 个字符。')
                if len(password.encode('utf-8')) > 127:
                    raise ValueError('管理口令 UTF-8 长度不能超过 127 字节。')
            elif action == 'remote-save':
                url = text(data.get('url', ''), 'WebDAV 地址')
                parsed = urlsplit(url)
                if (parsed.scheme != 'https' or not parsed.hostname
                        or parsed.username is not None or parsed.password is not None
                        or parsed.fragment or parsed.query):
                    raise ValueError('请输入完整的 HTTPS WebDAV 地址。')
                directory = text(data.get('directory', '/VaultBackup'), '远程目录')
                if not directory.startswith('/') or '..' in Path(directory).parts:
                    raise ValueError('请输入 /VaultBackup 这样的远程目录。')
                password = {'url': url, 'directory': directory,
                            'user': text(data.get('user', ''), 'WebDAV 用户名'),
                            'password': secret_text(data['password'], 'WebDAV 密码') if data.get('password') else ''}
            else:
                password = None
            with self.mutex:
                if self.logfile:
                    old_log = self.logfile
                    self.logfile = None
                    try:
                        old_log.close()
                    finally:
                        Path(old_log.name).unlink(missing_ok=True)
                self.logfile = tempfile.NamedTemporaryFile(mode='w+b', delete=False, dir=self.state, prefix='panel-task-', suffix='.log')
                self.job = {'id': secrets.token_hex(8), 'state': 'running', 'title': titles[action],
                            'output': '', 'error': '', 'action': action, 'started': time.time()}
                self.task_worker=threading.Thread(target=self._run, args=(action, password, guard, application), daemon=True)
                self.task_worker_job=self.job['id']
                try:self.task_worker.start()
                except Exception:
                    self.job.update(state='failed',error='无法启动后台任务，请稍后重试。')
                    raise ValueError('无法启动后台任务，请稍后重试。')
        except Exception:
            guard.__exit__(None, None, None)
            raise
        return self.task()

    def _collect_secrets(self):
        app, backup = self.paths()
        from environment import sensitive
        items = set()

        def add_secret(val):
            if isinstance(val, str) and len(val) >= 4:
                items.add(val)
                unescaped = val.replace('$$', '$')
                if len(unescaped) >= 4:
                    items.add(unescaped)

        for path in (app / 'vaultwarden.env', backup / 'backup.env'):
            try:
                env_vars = read_vars(path)
            except (OSError, UnicodeDecodeError):
                continue
            for key, value in env_vars.items():
                if sensitive(key, value) and value:
                    add_secret(value)
                if key == 'MAIL_SMTP_VARIABLES' and value:
                    try:
                        tokens = shlex.split(value)
                    except ValueError:
                        tokens = []
                        for match in re.finditer(r"smtp-auth-password=(?:'([^']*)'|\"([^\"]*)\"|(\S+))", value):
                            add_secret(next((g for g in match.groups() if g is not None), ''))
                    for token in tokens:
                        if token.startswith('smtp-auth-password='):
                            add_secret(token.split('=', 1)[1])

        rclone_conf = backup / 'vw-backup-config/rclone/rclone.conf'
        try:
            if rclone_conf.is_file() and rclone_conf.stat().st_size <= 4 * 1024 * 1024:
                parser = configparser.ConfigParser(interpolation=None)
                parser.read(rclone_conf)
                for section in parser.sections():
                    for key, value in parser.items(section):
                        low_key = key.strip().lower()
                        if low_key not in _RCLONE_SECRET_KEYS or not value:
                            continue
                        add_secret(value)
                        if low_key == 'token':
                            try:
                                parsed_tok = json.loads(value)
                            except ValueError:
                                parsed_tok = None
                            if isinstance(parsed_tok, dict):
                                for tk in ('access_token', 'refresh_token', 'id_token'):
                                    add_secret(parsed_tok.get(tk))
        except (OSError, configparser.Error, UnicodeDecodeError):
            pass

        try:
            if read_vars(self.memory).get('PANEL_PROXY_KIND') == 'npm':
                password = self.npm_credentials().get('password', '')
                if password:
                    add_secret(password)
        except (ValueError, OSError, KeyError, UnicodeDecodeError):
            pass

        return sorted(items, key=len, reverse=True)

    def _redact(self, raw, secrets_list=None):
        if secrets_list is None:
            secrets_list = self._collect_secrets()
        for item in secrets_list:
            if item in raw:
                raw = raw.replace(item, '[已隐藏]')
        return re.sub(r'(Creating a new user: [^\r\n]* with password: )[^\r\n]*', r'\1[已隐藏]', raw, flags=re.IGNORECASE)

    def _command(self, args, input_text=None, secret=False, container_name=None):
        secrets_snapshot = None if secret else self._collect_secrets()
        if not secret:
            with self.mutex:
                if self.logfile:
                    self.logfile.write(self._redact('正在执行：' + ' '.join(args[:3]) + '\n', secrets_snapshot).encode())
                    self.logfile.flush()
            if subprocess.run is _REAL_SUBPROCESS_RUN:
                try:
                    proc = subprocess.Popen(
                        args,
                        stdin=subprocess.PIPE if input_text is not None else subprocess.DEVNULL,
                        stdout=subprocess.PIPE,
                        stderr=subprocess.STDOUT,
                    )
                except OSError as error:
                    raise ValueError('无法启动命令：' + str(error))
                chunks = []
                collected = 0
                deadline = time.monotonic() + 900
                selector = selectors.DefaultSelector()
                timed_out = False
                try:
                    if input_text is not None:
                        try:
                            proc.stdin.write(input_text.encode())
                            proc.stdin.close()
                        except OSError:
                            pass
                    fd = proc.stdout.fileno()
                    selector.register(fd, selectors.EVENT_READ)
                    buf = bytearray()
                    max_secret_len = len(secrets_snapshot[0]) if secrets_snapshot else 0
                    overlap = min(max_secret_len, 16384)
                    line_limit = max(8192, overlap + 4096)
                    carry = ''

                    def write_redacted(text_out):
                        nonlocal collected
                        if not text_out:
                            return
                        if collected < 256000:
                            take = text_out[:256000 - collected]
                            chunks.append(take)
                            collected += len(take)
                        with self.mutex:
                            if self.logfile:
                                self.logfile.write(text_out.encode())
                                self.logfile.flush()

                    def flush_bytes(raw_bytes, final=True):
                        nonlocal carry
                        piece = raw_bytes.decode('utf-8', 'replace') if raw_bytes else ''
                        combined = carry + piece
                        if not combined:
                            return
                        redacted = self._redact(combined, secrets_snapshot)
                        if final or overlap <= 0:
                            carry = ''
                            write_redacted(redacted)
                        elif len(redacted) <= overlap:
                            carry = redacted
                        else:
                            carry = redacted[-overlap:]
                            write_redacted(redacted[:-overlap])

                    while True:
                        remaining = deadline - time.monotonic()
                        if remaining <= 0:
                            raise subprocess.TimeoutExpired(args, 900)
                        if not selector.select(timeout=min(1.0, remaining)):
                            continue
                        data = os.read(fd, 4096)
                        if not data:
                            break
                        buf.extend(data)
                        while True:
                            nl = buf.find(b'\n')
                            cr = buf.find(b'\r')
                            if nl == -1 and cr == -1:
                                break
                            idx = nl if cr == -1 else (cr if nl == -1 else min(nl, cr))
                            end = idx + 2 if buf[idx:idx + 2] == b'\r\n' else idx + 1
                            flush_bytes(bytes(buf[:end]), final=True)
                            del buf[:end]
                        while len(buf) >= line_limit:
                            cut = line_limit
                            while cut > line_limit - 4 and (buf[cut - 1] & 0xC0) == 0x80:
                                cut -= 1
                            if cut > line_limit - 4 and (buf[cut - 1] & 0xC0) == 0xC0:
                                cut -= 1
                            flush_bytes(bytes(buf[:cut]), final=False)
                            del buf[:cut]
                    if buf or carry:
                        flush_bytes(bytes(buf), final=True)
                        buf.clear()
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        raise subprocess.TimeoutExpired(args, 900)
                    returncode = proc.wait(timeout=remaining)
                except subprocess.TimeoutExpired:
                    timed_out = True
                    raise ValueError('操作超时，请检查容器日志后再重试。')
                finally:
                    try:
                        selector.close()
                    except OSError:
                        pass
                    if proc.stdin and not proc.stdin.closed:
                        try:
                            proc.stdin.close()
                        except OSError:
                            pass
                    if proc.stdout:
                        try:
                            proc.stdout.close()
                        except OSError:
                            pass
                    if proc.poll() is None:
                        try:
                            proc.kill()
                        except OSError:
                            pass
                        try:
                            proc.wait(timeout=5)
                        except (OSError, subprocess.TimeoutExpired):
                            pass
                    if timed_out:
                        _cleanup_timed_out_container(args, container_name)
                raw = ''.join(chunks)
                if returncode:
                    raise ValueError('命令执行失败，请查看任务详情。')
                return raw

        with tempfile.TemporaryFile() as output, tempfile.TemporaryFile() as errors:
            try:
                result = subprocess.run(args, input=input_text.encode() if input_text is not None else None,
                                        stdout=output, stderr=errors if secret else output, timeout=900)
            except subprocess.TimeoutExpired:
                _cleanup_timed_out_container(args, container_name)
                raise ValueError('操作超时，请检查容器日志后再重试。')
            output.seek(0)
            raw = output.read(4*1024*1024 if secret else 256000).decode('utf-8', 'replace')
        if not secret:
            raw = self._redact(raw, secrets_snapshot)
            with self.mutex:
                if self.logfile:
                    self.logfile.write(raw.encode())
                    self.logfile.flush()
        if result.returncode:
            raise ValueError('命令执行失败，请查看任务详情。' if not secret else '操作失败，请检查连接与配置。凭据未写入日志。')
        return raw

    def _resolve_caddy_target(self, memory):
        if memory.get('CADDY_EXISTS') == 'false':
            return 'caddy'
        target = memory.get('EXISTING_CADDY_ID', '').strip()
        if target:
            try:
                probe = subprocess.run(
                    ['docker', 'inspect', '--format', '{{.State.Running}}', target],
                    capture_output=True, text=True, timeout=10,
                )
                if probe.returncode == 0 and (getattr(probe, 'stdout', '') or '').strip() == 'true':
                    return target
            except (OSError, subprocess.SubprocessError):
                pass
        caddy_dir = memory.get('CADDY_DIR', '').strip()
        if caddy_dir:
            try:
                expected = (Path(caddy_dir) / 'Caddyfile').resolve()
                listed = subprocess.run(['docker', 'ps', '-q'], capture_output=True, text=True, timeout=10)
                ids = [cid.strip() for cid in (getattr(listed, 'stdout', '') or '').splitlines() if cid.strip()] if listed.returncode == 0 else []
                if ids:
                    inspected = subprocess.run(
                        ['docker', 'inspect', '--format', '{{json .}}', *ids],
                        capture_output=True, text=True, timeout=10,
                    )
                    if inspected.returncode == 0:
                        for line in (getattr(inspected, 'stdout', '') or '').splitlines():
                            if not line.strip():
                                continue
                            info = json.loads(line)
                            for mount in info.get('Mounts') or []:
                                src = mount.get('Source', '')
                                dst = mount.get('Destination', '')
                                if not src:
                                    continue
                                try:
                                    src_path = Path(src).resolve()
                                except OSError:
                                    continue
                                if (dst == '/etc/caddy/Caddyfile' and src_path == expected) or (
                                    dst == '/etc/caddy' and expected.parent == src_path
                                ):
                                    cid = info.get('Id') or (info.get('Name') or '').lstrip('/')
                                    if cid:
                                        return cid
            except (OSError, subprocess.SubprocessError, ValueError, TypeError):
                pass
        return target or 'caddy'

    def _vaultwarden_running_on(self, network):
        try:
            probe = subprocess.run(
                ['docker', 'inspect', '--format', '{{.State.Running}} {{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', 'vaultwarden'],
                capture_output=True, text=True, timeout=10,
            )
        except (OSError, subprocess.SubprocessError):
            return False
        if probe.returncode != 0:
            return False
        parts = (getattr(probe, 'stdout', '') or '').strip().split()
        if not parts or parts[0] != 'true':
            return False
        return (not network) or (network in parts[1:])

    def _deploy_core(self, action='deploy'):
        app, backup = self.paths()
        memory = read_vars(self.memory)
        compose = self.compose
        env = read_vars(app / 'vaultwarden.env')
        if not env.get('ADMIN_TOKEN'):
            raise ValueError('请先在密码库配置页设置管理口令。')
        self._command(['docker', 'compose', 'version'])
        network = memory.get('DOCKER_NET')
        active_proxy = self._active_managed_proxy(memory)
        if memory.get('PROXY_MODE') == 'docker_ext' and not active_proxy:
            existing_network(network)
        if active_proxy in ('npm', 'nginx'):
            settings = self.proxy_settings()
            ensure_proxy_ports(settings['kind'], self.proxy_folder(), settings.get('admin_port'))
        if memory.get('PROXY_MODE') == 'caddy' and memory.get('CADDY_EXISTS') == 'false':
            ensure_caddy_available(Path(memory['CADDY_DIR']) / 'Caddyfile')
        if network:
            result = subprocess.run(['docker', 'network', 'inspect', network], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
            if result.returncode:
                if memory.get('PROXY_MODE') == 'docker_ext' and not active_proxy:
                    raise ValueError('反代网络已不存在，请恢复原网络后重新部署。')
                self._command(['docker', 'network', 'create', network])
        proxy_first = active_proxy in ('npm', 'nginx') and self._vaultwarden_running_on(network)
        if proxy_first:
            # Configure/renew proxy certificate before restarting an already-running Vaultwarden on a new DOMAIN.
            self.deploy_managed_proxy(upgrade=action == 'upgrade')
        if action == 'upgrade':
            self._command(compose(app, 'pull'))
        self._command(compose(app, 'up', '-d'))
        if memory.get('PROXY_MODE') == 'caddy' and memory.get('CADDY_EXISTS') == 'false':
            caddy_dir = Path(memory['CADDY_DIR'])
            if action == 'upgrade':
                self._command(compose(caddy_dir, 'pull'))
            self._command(compose(caddy_dir, 'up', '-d'))
        if active_proxy in ('npm', 'nginx') and not proxy_first:
            self.deploy_managed_proxy(upgrade=action=='upgrade')
        if memory.get('PROXY_MODE') == 'caddy':
            caddy_target = self._resolve_caddy_target(memory)
            last_error = None
            for attempt in range(5):
                try:
                    self._command(['docker', 'exec', caddy_target, 'caddy', 'reload', '--config', '/etc/caddy/Caddyfile'])
                    last_error = None
                    break
                except ValueError as error:
                    last_error = error
                    if attempt < 4:
                        time.sleep(1)
            if last_error:
                raise last_error
        result = self._command(['docker', 'inspect', '--format', '{{.State.Running}}', 'vaultwarden'])
        if result.strip() != 'true':
            raise ValueError('容器未保持运行，请查看服务日志。')

    def _run(self, action, password, guard, application=None):
        before = {}; succeeded = False
        try:
            before = {scope: self.revision(scope) for scope in ('core', 'backup')}
            app, backup = self.paths()
            memory = read_vars(self.memory)
            if action in ('panel-domain', 'panel-domain-repair'):
                from panel_domain import configure, repair
                operation = repair if action == 'panel-domain-repair' else configure
                self.job['result'] = {'panel_route': operation(application, password)}
                succeeded = True
                return
            if action in EXTRA_TASKS:
                self.run_extended(action,password)
                succeeded=True
                return
            if not (app / 'docker-compose.yml').exists() and action not in ('logs', 'backup-logs', 'install-docker'):
                raise ValueError('请先保存密码库配置。')
            compose = lambda folder, *args: ['docker', 'compose', '--project-directory', str(folder), '-f', str(folder / 'docker-compose.yml'), *args]
            if action == 'install-docker':
                with tempfile.NamedTemporaryFile() as script:
                    self._command(['curl', '-fsSL', '--connect-timeout', '15', '--max-time', '120', 'https://get.docker.com', '-o', script.name])
                    self._command(['sh', script.name])
                self._command(['docker', 'compose', 'version'])
            elif action == 'admin-token':
                salt = base64.b64encode(secrets.token_bytes(32)).decode()
                import shutil as _shutil
                local_argon2 = _shutil.which('argon2')
                if local_argon2:
                    self.emit('正在使用本机 argon2 工具加密管理口令…')
                    raw = self._command([local_argon2, salt, '-e', '-id', '-m', '16', '-t', '3', '-p', '4'], password, secret=True)
                else:
                    self.emit('正在通过容器工具加密管理口令（首次可能需拉取轻量镜像）…')
                    cname = 'vwp-argon2-' + secrets.token_hex(6)
                    raw = self._command(['docker', 'run', '--rm', '--name', cname, '-i', 'alpine:3.20', 'sh', '-c',
                        'apk add --no-cache argon2 >/dev/null 2>&1 && argon2 "$1" -e -id -m 16 -t 3 -p 4',
                        'hash', salt], password, secret=True)
                match = re.search(r'\$argon2id\$[^\s\'"`]+', raw)
                if not match:
                    raise ValueError('未获得有效加密结果，原口令未修改。')
                update_vars(app / 'vaultwarden.env', {'ADMIN_TOKEN': match.group()})
            elif action == 'remote-save':
                if not (backup / 'backup.env').exists():
                    raise ValueError('请先保存备份计划和加密密码。')
                config = backup / 'vw-backup-config/rclone/rclone.conf'
                parser = configparser.ConfigParser(interpolation=None)
                try:
                    parser.read(config)
                except (configparser.Error, UnicodeDecodeError):
                    raise ValueError('rclone.conf 格式损坏，请检查配置文件。') from None
                previous = dict(parser['PanelWebDAV']) if 'PanelWebDAV' in parser else {}
                if password['password']:
                    obscure_name = 'vwp-rclone-' + secrets.token_hex(6)
                    obscured = self._command(['docker', 'run', '--rm', '--name', obscure_name, '-i', 'ttionya/vaultwarden-backup:latest',
                        'rclone', 'obscure', '-'], password['password'] + '\n', secret=True).strip()
                    if not re.fullmatch(r'[A-Za-z0-9_+/=-]+', obscured):
                        raise ValueError('WebDAV 密码处理失败，原配置未修改。')
                else:
                    obscured = previous.get('pass', '')
                    if not obscured:
                        raise ValueError('首次连接请填写 WebDAV 密码。')
                block = '[PanelWebDAV]\ntype = webdav\nvendor = other\nurl = %s\nuser = %s\npass = %s\n' % (password['url'], password['user'], obscured)
                had_config = config.exists()
                original = config.read_text() if had_config else ''
                cleaned = re.sub(r'(?ms)^\[PanelWebDAV\][^\n]*(?:\n|\Z).*?(?=^\[|\Z)', '', original).rstrip('\n')
                candidate = (cleaned + '\n\n' + block) if cleaned else block
                with tempfile.TemporaryDirectory(dir=self.state) as directory:
                    trial = Path(directory) / 'rclone.conf'
                    write_private(trial, candidate)
                    target = 'PanelWebDAV:' + password['directory']
                    try:
                        for subcmd in ('mkdir', 'lsd'):
                            probe_name = 'vwp-rclone-' + secrets.token_hex(6)
                            self._command(
                                ['docker', 'run', '--rm', '--name', probe_name, '-v', str(trial) + ':/config/rclone/rclone.conf:ro',
                                 '--entrypoint', 'rclone', 'ttionya/vaultwarden-backup:latest', subcmd, target],
                                secret=True,
                            )
                    except ValueError:
                        raise ValueError('无法连接 WebDAV，请检查地址、账号和目录权限。原目标未修改。')
                if had_config:
                    write_private(config.with_name('rclone.conf.panel-backup'), original)
                write_private(config, candidate)
                try:
                    from backup_targets import read as read_targets, save as save_targets
                    existing_targets = read_targets(self)
                    new_dir = password['directory']
                    matched = None
                    others = []
                    for row in existing_targets:
                        if row['name'] == 'PanelWebDAV' and row['directory'] == new_dir:
                            if matched is None:
                                matched = {**row, 'enabled': True}
                        else:
                            others.append(row)
                    if matched is None:
                        if len(others) >= 20:
                            raise ValueError('备份目标已达上限（20 个），请先移除一个目标后再连接。')
                        matched = {'name': 'PanelWebDAV', 'directory': new_dir, 'enabled': True}
                    save_targets(self, [matched, *others])
                except Exception:
                    try:
                        if had_config:
                            write_private(config, original)
                        else:
                            config.unlink(missing_ok=True)
                    except OSError:
                        pass
                    raise
                msg = ('WebDAV 连接验证成功，配置未变化，无需重新应用。\n'
                       if before.get('backup') == self.revision('backup')
                       else 'WebDAV 连接验证成功，配置已保存。应用备份配置后加载新目标。\n')
                with self.mutex:
                    if self.logfile:
                        self.logfile.write(msg.encode())
                        self.logfile.flush()
            elif action in ('logs', 'backup-logs'):
                self._command(['docker', 'logs', '--tail', '150', 'vaultwarden' if action == 'logs' else 'vaultwarden-backup'])
            elif action == 'stop':
                self._command(['docker', 'stop', 'vaultwarden'])
            elif action.startswith('backup-'):
                if not (backup / 'docker-compose.yml').exists():
                    raise ValueError('请先保存备份配置。')
                if action in ('backup-start','backup-now'):
                    from backup_targets import read as read_targets
                    if not any(row['enabled'] for row in read_targets(self)):raise ValueError('没有启用的备份目标，请先在备份目标页面启用一个目标。')
                if action == 'backup-start':
                    from backup_result import prepare_storage
                    prepare_storage(self)
                    try:
                        running = self._command(['docker', 'inspect', '--format', '{{.State.Running}}', 'vaultwarden']).strip() == 'true'
                    except ValueError:
                        running = False
                    if not running:
                        self.emit('主服务尚未运行，先启动主服务。')
                        self._deploy_core()
                        self.note_applied('core')
                if action == 'backup-now':
                    from backup_result import run_now
                    run_now(self)
                else:
                    self._command(compose(backup, *(['up', '-d', '--force-recreate'] if action == 'backup-start' else ['stop'])))
                    if action == 'backup-start':
                        result = self._command(['docker', 'inspect', '--format', '{{.State.Running}}', 'vaultwarden-backup'])
                        if result.strip() != 'true':
                            raise ValueError('备份容器未保持运行，请查看备份日志。')
                if action in ('backup-start','backup-stop'):
                    from backup_targets import clear_pause
                    clear_pause(self)
            else:
                self._deploy_core(action)
            if action in ('deploy','upgrade'):self.note_applied('core')
            if action=='backup-start' and self.revision('backup'):self.note_applied('backup')
            succeeded=True
        except (ValueError, OSError, subprocess.SubprocessError, configparser.Error, sqlite3.Error, tarfile.TarError) as error:
            with self.mutex:
                self.job.update(state='failed', error=str(error))
        except Exception as error:
            # A worker crash must never leave a finished thread recorded as running.
            # Do not log exception values: they may contain credential-bearing responses.
            self.emit('任务意外中断，异常类型：'+type(error).__name__)
            with self.mutex:
                self.job.update(state='failed',error='操作意外中断，任务已结束。请重新读取配置确认状态，再重试；现在可以更新面板。')
        finally:
            try:
                self.note_changes(before)
                if succeeded:
                    with self.mutex:self.job['state']='success'
            except Exception:
                with self.mutex:self.job.update(state='failed',error='配置应用记录保存失败，请检查面板状态目录权限。')
            finally:guard.__exit__(None, None, None)


if __name__ == '__main__':
    import sys
    if len(sys.argv) == 3 and sys.argv[1] == '--export-env':
        for key, value in read_vars(Path(sys.argv[2])).items():
            print(key + '=' + value)
    elif len(sys.argv) == 4 and sys.argv[1] == '--set-env':
        update_vars(Path(sys.argv[2]), {sys.argv[3]: os.environ.get('VW_ENV_VAL', '')})
    elif len(sys.argv) == 3:
        print(read_vars(Path(sys.argv[1])).get(sys.argv[2], ''))
