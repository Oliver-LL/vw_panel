#!/usr/bin/env python3
"""Authenticated, single-administrator bridge to the bundled Vaultwarden script."""
import argparse
import codecs
import collections
import contextlib
import fcntl
import getpass
import hashlib
import hmac
from http.cookies import SimpleCookie, CookieError
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
import os
from pathlib import Path
import pty
import re
import secrets
import select
import signal
import socket
import struct
import shutil
import subprocess
import sys
import termios
import threading
import time
from urllib.parse import urlsplit, parse_qs, quote

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from manager import Manager, read_vars
from updater import Updates
from session_store import SessionStore
import panel_domain
import panel_access
from proxy_environment import detect_environment, log_sources

SCRIPT = ROOT.parent / 'vw_web.sh'
ACTIONS = {str(i) for i in range(1, 19)}
PROMPT = '请选择操作 [1-18, q]: '
LIMIT = 512 * 1024
TTL = 12 * 3600
MAX_CONCURRENT_UPLOADS = 2
UPLOAD_DEADLINE_SECONDS = 1800


def _const_eq(a, b):
    if not isinstance(a, str) or not isinstance(b, str):
        return False
    return hmac.compare_digest(a.encode('utf-8'), b.encode('utf-8'))


def _rate_limit_key(address):
    if not isinstance(address, str):
        return str(address)
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return address
    if ip.version == 6 and ip.ipv4_mapped:
        return str(ip.ipv4_mapped)
    if ip.version == 6:
        return str(ipaddress.IPv6Network(f'{ip}/64', strict=False))
    return str(ip)


def _validate_domain_hostname(hostname):
    if (not hostname or hostname.startswith('.') or hostname.endswith('.')
            or '..' in hostname or len(hostname) > 253):
        raise ValueError('请输入有效的 HTTPS 域名（不能使用 IP、localhost 或非法字符）。')
    try:
        ipaddress.ip_address(hostname)
    except ValueError:
        pass
    else:
        raise ValueError('面板域名不能使用 IP 地址，请填写完整域名。')
    labels = hostname.split('.')
    if (len(labels) < 2
            or any(not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label) for label in labels)
            or not re.fullmatch(r'(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})', labels[-1])):
        raise ValueError('请输入有效的 HTTPS 域名（例如 panel.example.com）。')


def create_http_server(host, port, handler_cls):
    if ipaddress.ip_address(host).version == 6:
        class IPv6ThreadingHTTPServer(ThreadingHTTPServer):
            address_family = socket.AF_INET6

            def server_bind(self):
                if host == '::':
                    try:
                        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
                    except OSError:
                        pass
                super().server_bind()

        return IPv6ThreadingHTTPServer((host, port), handler_cls)
    return ThreadingHTTPServer((host, port), handler_cls)


class RateLimitError(ValueError):
    """Raised when login rate limit is exceeded for a client IP."""


def digest(password, salt):
    return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()


def atomic_json(path, value):
    path = Path(path)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temporary = path.with_name(path.name + '.' + secrets.token_hex(8))
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w') as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)
    os.replace(temporary, path)


def valid_origin(value):
    if not isinstance(value, str):
        raise ValueError('请输入不带路径的完整地址，例如 https://vw-panel.example.com')
    value = value.strip()
    if not value or any(c.isspace() for c in value):
        raise ValueError('请输入不带路径的完整地址，例如 https://vw-panel.example.com')
    p = urlsplit(value)
    if (p.scheme not in ('http', 'https') or not p.hostname
            or p.username is not None or p.password is not None
            or p.path not in ('', '/') or p.query or p.fragment):
        raise ValueError('请输入不带路径的完整地址，例如 https://vw-panel.example.com')
    authority = p.netloc
    if not authority or '@' in authority or any(c.isspace() for c in authority):
        raise ValueError('请输入不带路径的完整地址，例如 https://vw-panel.example.com')
    if authority.startswith('['):
        bracket_end = authority.find(']')
        if bracket_end == -1:
            raise ValueError('请输入不带路径的完整地址，例如 https://vw-panel.example.com')
        raw_host = authority[1:bracket_end]
        rest = authority[bracket_end + 1:]
        if rest:
            if not rest.startswith(':'):
                raise ValueError('请输入不带路径的完整地址，例如 https://vw-panel.example.com')
            raw_port = rest[1:]
            if not re.fullmatch(r'[0-9]{1,5}', raw_port) or not 1 <= int(raw_port) <= 65535:
                raise ValueError('端口格式不正确。')
            port = int(raw_port)
        else:
            port = None
        try:
            host = '[' + str(ipaddress.IPv6Address(raw_host)) + ']'
        except ValueError:
            raise ValueError('请输入不带路径的完整地址，例如 https://vw-panel.example.com') from None
    else:
        if '[' in authority or ']' in authority:
            raise ValueError('请输入不带路径的完整地址，例如 https://vw-panel.example.com')
        if ':' in authority:
            raw_host, raw_port = authority.split(':', 1)
            if not re.fullmatch(r'[0-9]{1,5}', raw_port) or not 1 <= int(raw_port) <= 65535:
                raise ValueError('端口格式不正确。')
            port = int(raw_port)
        else:
            raw_host = authority
            port = None
        if not raw_host:
            raise ValueError('请输入不带路径的完整地址，例如 https://vw-panel.example.com')
        host = raw_host.lower()
    default_port = 443 if p.scheme == 'https' else 80
    netloc = host if (port is None or port == default_port) else f'{host}:{port}'
    return f'{p.scheme}://{netloc}'


def normalize_host(host, scheme='https'):
    if not isinstance(host, str) or not host:
        return ''
    try:
        return urlsplit(valid_origin(scheme + '://' + host)).netloc
    except ValueError:
        return ''


class Terminal:
    def __init__(self, script=SCRIPT, state_dir=None):
        self.script = str(script)
        self.state_dir = state_dir
        self.lock = threading.RLock()
        self.process = None
        self.fd = None
        self.reader = None
        self.text = ''
        self.base = 0
        self.generation = secrets.token_hex(8)
        self.pending = None
        self.exit_code = None

    def start(self, action=None):
        with self.lock:
            if self.fd is not None or (self.process and self.process.poll() is None):
                raise ValueError('当前控制台仍在运行，请先完成操作或结束控制台。')
            if action is not None and action not in ACTIONS:
                raise ValueError('未知功能。')
            master, slave = pty.openpty()
            fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 35, 120, 0, 0))
            env = dict(os.environ, VW_WEB_MODE='1', TERM='dumb', COLUMNS='100', PYTHONUNBUFFERED='1')
            if self.state_dir:
                env['VW_PANEL_LOCK'] = str(self.state_dir / 'operation.lock')
            try:
                proc = subprocess.Popen([sys.executable, str(ROOT / 'tty_worker.py'), self.script],
                                        stdin=slave, stdout=slave, stderr=slave,
                                        cwd=str(ROOT.parent), env=env, start_new_session=True)
            except Exception:
                os.close(master)
                raise
            finally:
                os.close(slave)
            self.fd, self.process = master, proc
            self.text, self.base, self.pending, self.exit_code = '', 0, action, None
            self.generation = secrets.token_hex(8)
            reader = threading.Thread(target=self._reader, args=(master, proc), daemon=True)
            self.reader = reader
            reader.start()

    def _reader(self, fd, proc):
        decoder = codecs.getincrementaldecoder('utf-8')('replace')
        try:
            while True:
                if not select.select([fd], [], [], .5)[0]:
                    if proc.poll() is not None:
                        break
                    continue
                try:
                    chunk = os.read(fd, 8192)
                except OSError:
                    break
                if not chunk:
                    break
                with self.lock:
                    self.text += decoder.decode(chunk)
                    if len(self.text) > LIMIT:
                        excess = len(self.text) - LIMIT
                        self.text = self.text[excess:]
                        self.base += excess
                    if self.pending and PROMPT in self.text[-300:]:
                        os.write(fd, (self.pending + '\n').encode())
                        self.pending = None
        finally:
            code = proc.wait()
            with self.lock:
                if self.fd == fd:
                    self.fd = None
                try:
                    os.close(fd)
                except OSError:
                    pass
                self.exit_code = code

    def state(self, cursor=0, generation=''):
        with self.lock:
            reset = generation != self.generation or not self.base <= cursor <= self.base + len(self.text)
            echo = True
            if self.fd is not None:
                try:
                    echo = bool(termios.tcgetattr(self.fd)[3] & termios.ECHO)
                except termios.error:
                    pass
            return {'output': self.text[0 if reset else cursor - self.base:],
                    'cursor': self.base + len(self.text), 'generation': self.generation,
                    'reset': reset, 'echo': echo, 'pending': self.pending,
                    'running': bool(self.process and self.process.poll() is None), 'exit_code': self.exit_code}

    def send(self, value):
        with self.lock:
            if self.fd is None or self.process.poll() is not None:
                raise ValueError('控制台尚未运行。')
            if len(value.encode()) > 4000:
                raise ValueError('单次输入不能超过 4000 字节。')
            os.write(self.fd, value.encode())

    def stop(self):
        with self.lock:
            proc = self.process
            reader = self.reader
        if proc and proc.poll() is None:
            try:
                os.killpg(proc.pid, signal.SIGTERM)
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    pass
            except ProcessLookupError:
                pass
        if reader and reader.is_alive() and reader is not threading.current_thread():
            reader.join(timeout=2)


class Application:
    def __init__(self, state_dir, terminal=None):
        self.state_dir = Path(state_dir)
        self.config_path = self.state_dir / 'panel.json'
        self.config = json.loads(self.config_path.read_text())
        self._config_stat = self._read_config_stat()
        self.terminal = terminal or Terminal(state_dir=self.state_dir)
        self.session_store = SessionStore(self.state_dir, TTL)
        self.sessions = self.session_store.sessions
        self.attempts = collections.OrderedDict()
        self.lock = threading.RLock()
        self.operation_lock = threading.Lock()
        self.in_flight_upload_bytes = 0
        self.in_flight_uploads = 0
        self.manager = Manager(self.state_dir)
        self.updates = Updates(self.state_dir)
        self.domain_challenge = None

    def _read_config_stat(self):
        try:
            st = self.config_path.stat()
            return (st.st_mtime_ns, st.st_size, st.st_ino)
        except OSError:
            return None

    def reload_config_if_changed(self):
        with self.lock:
            current_stat = self._read_config_stat()
            if current_stat is None or current_stat == self._config_stat:
                return
            try:
                loaded = json.loads(self.config_path.read_text())
            except (OSError, ValueError):
                return
            if isinstance(loaded, dict):
                self.config = loaded
                self._config_stat = current_stat

    def _configured_origins(self):
        self.reload_config_if_changed()
        with self.lock:
            raw_origins = list(self.config.get('origins', []))
        configured = set()
        for item in raw_origins:
            try:
                configured.add(valid_origin(item))
            except ValueError:
                pass
        return configured

    def allowed_origin(self, value):
        self.reload_config_if_changed()
        try:
            origin = valid_origin(value)
            p = urlsplit(origin)
            port = p.port or (443 if p.scheme == 'https' else 80)
            with self.lock:
                cfg = self.config
            configured = set()
            for item in cfg.get('origins', []):
                try:
                    configured.add(valid_origin(item))
                except ValueError:
                    pass
            if origin in configured or origin == 'http://localhost:%s' % cfg['port']:
                return True
            # Direct IP access is limited to loopback once panel_route is protected.
            try:
                ip = ipaddress.ip_address(p.hostname)
                if ip.version == 6 and ip.ipv4_mapped:
                    ip = ip.ipv4_mapped
                if (cfg.get('panel_route') or {}).get('protected') is True and not ip.is_loopback:
                    return False
                return p.scheme == 'http' and port == cfg['port']
            except ValueError:
                return False
        except (ValueError, TypeError):
            return False

    def allowed_host(self, host):
        if self.allowed_origin('http://' + host) or self.allowed_origin('https://' + host):
            return True
        host_norm = normalize_host(host, 'https')
        if not host_norm or ':' in host_norm:
            return False
        for item in self._configured_origins():
            p = urlsplit(item)
            if p.scheme == 'https' and p.port not in (None, 443) and p.hostname == host_norm:
                return True
        return False

    def login(self, password, address):
        bucket = _rate_limit_key(address)
        now = time.monotonic()
        with self.lock:
            attempts = [t for t in self.attempts.get(bucket, []) if now - t < 300]
            if len(attempts) >= 5:
                self.attempts[bucket] = attempts
                self.attempts.move_to_end(bucket)
                raise RateLimitError('尝试次数过多，请 5 分钟后重试。')
            self.attempts[bucket] = attempts
            self.attempts.move_to_end(bucket)
            if len(self.attempts) > 1024:
                self.attempts.popitem(last=False)
            try:
                credentials = json.loads((self.state_dir / 'credentials.json').read_text())
                salt, expected_hash = credentials['salt'], credentials['hash']
                binding = hashlib.sha256(json.dumps({'salt': salt, 'hash': expected_hash}, sort_keys=True).encode()).hexdigest()
            except (OSError, ValueError, KeyError, TypeError):
                raise ValueError('管理员凭据不可读取，请检查配置后重试。') from None
        # Compute scrypt outside self.lock so auth() and other requests are not stalled.
        try:
            computed = digest(password, salt)
        except (ValueError, TypeError):
            raise ValueError('管理员凭据不可读取，请检查配置后重试。') from None
        matched = _const_eq(computed, expected_hash)
        done_at = time.monotonic()
        with self.lock:
            attempts = [t for t in self.attempts.get(bucket, []) if done_at - t < 300]
            if len(attempts) >= 5:
                self.attempts[bucket] = attempts
                self.attempts.move_to_end(bucket)
                raise RateLimitError('尝试次数过多，请 5 分钟后重试。')
            if not matched or self.session_store.credential_binding() != binding:
                attempts.append(done_at)
                self.attempts[bucket] = attempts
                self.attempts.move_to_end(bucket)
                if len(self.attempts) > 1024:
                    self.attempts.popitem(last=False)
                return None
            self.attempts.pop(bucket, None)
            return self.session_store.create()

    def auth(self, cookie):
        try:
            parsed = SimpleCookie()
            parsed.load(cookie or '')
            token = parsed['vw_session'].value
        except (KeyError, CookieError):
            return None
        with self.lock:
            csrf = self.session_store.auth(token)
            return (token, csrf) if csrf else None

    def save_config(self, config):
        atomic_json(self.config_path, config)
        self.config = config
        self._config_stat = self._read_config_stat()

    def domain(self, origin, manual=False):
        if not isinstance(origin, str):
            raise ValueError('请输入域名访问地址。')
        raw = origin.strip()
        if '://' not in raw:
            if raw.endswith('.'):
                raise ValueError('请输入有效的 HTTPS 域名（不能以点号结尾）。')
            origin = 'https://' + panel_domain.normalize(raw)
        else:
            origin = valid_origin(raw)
        parsed = urlsplit(origin)
        if parsed.scheme != 'https':
            raise ValueError('域名反代地址请使用 HTTPS。')
        if parsed.netloc.startswith('['):
            raise ValueError('面板域名不能使用 IP 地址，请填写完整域名。')
        _validate_domain_hostname(parsed.hostname or '')
        host_norm = (parsed.hostname or '').rstrip('.').lower()
        vault_dir, _ = self.manager.paths()
        vault_domain = read_vars(vault_dir / 'vaultwarden.env').get('DOMAIN', '')
        vault_host = (urlsplit(vault_domain).hostname or '').rstrip('.').lower() if vault_domain else ''
        if vault_host and host_norm == vault_host:
            raise ValueError('此域名已用于密码库，请为面板使用另一个域名。')
        with self.lock:
            self.reload_config_if_changed()
            origins = list(self.config.get('origins', []))
            if origin not in origins:
                if len(origins) >= 10:
                    raise ValueError('最多配置 10 个域名访问地址。')
                origins.append(origin)
            config = dict(self.config, origins=origins)
            if manual:
                if not config.get('panel_route', {}).get('protected'):
                    config.pop('panel_route', None)
                config['preferred_origin'] = origin
            self.save_config(config)
        return origin

    def remove_domain(self, origin, current_origin=''):
        target = valid_origin(origin)
        current = valid_origin(current_origin) if current_origin else ''
        with self.lock:
            self.reload_config_if_changed()
            origins = list(self.config.get('origins', []))
            canonical_map = []
            for item in origins:
                try:
                    canonical_map.append((item, valid_origin(item)))
                except ValueError:
                    canonical_map.append((item, item))
            if not any(norm == target for _, norm in canonical_map):
                raise ValueError('该域名不在已保存列表中。')
            if current and target == current:
                raise ValueError('不能移除当前正在访问的域名，请切换地址后再移除。')
            route = self.config.get('panel_route', {})
            if route.get('origin') and valid_origin(route['origin']) == target:
                raise ValueError('该域名正被面板反代使用，不能直接移除。')
            remaining = [raw for raw, norm in canonical_map if norm != target]
            config = dict(self.config, origins=remaining)
            if config.get('preferred_origin'):
                try:
                    if valid_origin(config['preferred_origin']) == target:
                        config.pop('preferred_origin', None)
                except ValueError:
                    pass
            self.save_config(config)
        return remaining


def status():
    try:
        result = subprocess.run(['docker', 'ps', '-a', '--format', '{{json .}}'], capture_output=True, text=True, timeout=8)
        if result.returncode:
            return {'available': False, 'docker_installed': True, 'message': 'Docker 未运行或权限不足。', 'containers': []}
        rows = [json.loads(line) for line in result.stdout.splitlines() if line.strip()]
        return {'available': True, 'docker_installed': True, 'containers': [
            {key: row.get(key, '') for key in ('Names', 'State', 'Status', 'Image')}
            for row in rows if row.get('Names') in ('vaultwarden', 'vaultwarden-backup', 'caddy', 'nginx-proxy-manager', 'nginx', 'certbot')]}
    except FileNotFoundError:
        return {'available': False, 'docker_installed': False, 'message': '尚未安装 Docker。', 'containers': []}
    except (OSError, subprocess.TimeoutExpired, ValueError):
        return {'available': False, 'docker_installed': True, 'message': 'Docker 状态读取失败，请检查服务、权限或稍后刷新。', 'containers': []}


class Handler(BaseHTTPRequestHandler):
    server_version = 'VWPanel'

    def setup(self):
        super().setup()
        try:
            self.connection.settimeout(30)
        except OSError:
            pass

    @contextlib.contextmanager
    def try_operation_lock(self, timeout=0):
        acquired = self.app.operation_lock.acquire(blocking=False) if timeout <= 0 else self.app.operation_lock.acquire(timeout=timeout)
        if not acquired:
            raise ValueError('已有操作正在执行，请稍后再试。')
        try:
            yield
        finally:
            self.app.operation_lock.release()

    def client_ip(self):
        if hasattr(self.app, 'reload_config_if_changed'):
            self.app.reload_config_if_changed()
        peer_raw = self.client_address[0]
        try:
            peer_ip = ipaddress.ip_address(peer_raw)
            if peer_ip.version == 6 and peer_ip.ipv4_mapped:
                peer_ip = peer_ip.ipv4_mapped
        except ValueError:
            return peer_raw
        cfg = self.app.config
        trusted_nets = []
        route = cfg.get('panel_route') or {}
        if isinstance(route, dict):
            for key in ('source_ip', 'gateway'):
                value = route.get(key)
                if isinstance(value, str) and value.strip():
                    try:
                        addr = ipaddress.ip_address(value.strip())
                        if addr.version == 6 and addr.ipv4_mapped:
                            addr = addr.ipv4_mapped
                        trusted_nets.append(ipaddress.ip_network(addr))
                    except ValueError:
                        pass
        raw_trusted = cfg.get('trusted_proxies') or []
        if isinstance(raw_trusted, list):
            for item in raw_trusted:
                if isinstance(item, str) and item.strip():
                    try:
                        net = ipaddress.ip_network(item.strip(), strict=False)
                        trusted_nets.append(net)
                    except ValueError:
                        pass
        if cfg.get('trust_loopback_proxy') is True:
            trusted_nets.append(ipaddress.ip_network('127.0.0.1/32'))
            trusted_nets.append(ipaddress.ip_network('::1/128'))

        def is_trusted(addr):
            return any(addr.version == net.version and addr in net for net in trusted_nets)

        if is_trusted(peer_ip):
            if hasattr(self.headers, 'get_all'):
                xff_headers = self.headers.get_all('X-Forwarded-For') or []
            else:
                single = self.headers.get('X-Forwarded-For', '')
                if isinstance(single, str) and single:
                    xff_headers = [single]
                elif isinstance(single, (list, tuple)):
                    xff_headers = [item for item in single if isinstance(item, str) and item]
                else:
                    xff_headers = []
            if xff_headers:
                parts = [item.strip() for header in xff_headers for item in header.split(',') if item.strip()]
                for candidate in reversed(parts):
                    try:
                        addr = ipaddress.ip_address(candidate)
                        if addr.version == 6 and addr.ipv4_mapped:
                            addr = addr.ipv4_mapped
                    except ValueError:
                        break
                    if not is_trusted(addr):
                        return str(addr)
        return str(peer_ip)

    @property
    def app(self):
        return self.server.app

    def log_message(self, fmt, *args):
        sys.stderr.write('%s %s %s\n' % (self.address_string(), self.command, urlsplit(self.path).path))

    def reply(self, code, data, mime='application/json; charset=utf-8', cookie=None):
        body = json.dumps(data, ensure_ascii=False).encode() if isinstance(data, dict) else data
        self.send_response(code)
        for key, value in {'Content-Type': mime, 'Content-Length': str(len(body)), 'Cache-Control': 'no-store',
                           'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
                           'Referrer-Policy': 'no-referrer',
                           'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}.items():
            self.send_header(key, value)
        if cookie:
            self.send_header('Set-Cookie', cookie)
        self.end_headers()
        try:
            if self.command != 'HEAD':
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def cookie(self, value, age=TTL):
        origin = self.headers.get('Origin', '').strip()
        # Set Secure strictly from the current request's validated Origin protocol.
        secure = origin.lower().startswith('https://')
        return 'vw_session=%s; HttpOnly; SameSite=Strict; Path=/; Max-Age=%s%s' % (value, age, '; Secure' if secure else '')

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.app.allowed_host(self.headers.get('Host', '')):
            return self.reply(403, {'error': '该域名尚未配置。请先使用 IP 登录，在「域名与反代」中添加域名。'})
        path = urlsplit(self.path).path
        challenge = self.app.domain_challenge
        if not challenge and path.startswith('/_vw-panel-check/'):
            try:
                challenge = json.loads((self.app.state_dir / 'panel-repair-probe.json').read_text())
            except (OSError, ValueError):
                pass
        if (isinstance(challenge, (list, tuple)) and len(challenge) == 3
                and normalize_host(self.headers.get('Host', ''), 'https') == normalize_host(challenge[0], 'https')
                and path == '/_vw-panel-check/' + challenge[1]):
            return self.reply(200, challenge[2].encode(), 'text/plain; charset=utf-8')
        assets = {'/': ('index.html', 'text/html; charset=utf-8'), '/app.js': ('app.js', 'text/javascript; charset=utf-8'), '/style.css': ('style.css', 'text/css; charset=utf-8')}
        if path in assets:
            name, mime = assets[path]
            return self.reply(200, (ROOT / 'static' / name).read_bytes(), mime)
        try:
            auth = self.app.auth(self.headers.get('Cookie'))
        except (ValueError, OSError) as error:
            return self.reply(500, {'error': str(error) if isinstance(error, ValueError) else '登录状态校验失败，请检查面板状态目录权限。'})
        if not auth:
            return self.reply(401, {'error': '请先登录。'})
        if path == '/api/session':
            return self.reply(200, {'csrf': auth[1]})
        if path == '/api/status':
            return self.reply(200, status())
        if path == '/api/storage/providers':
            try:return self.reply(200,{'providers':self.app.manager.storage_providers()})
            except ValueError as error:return self.reply(503,{'error':str(error)})
        if path == '/api/proxy/environment':
            environment=detect_environment()
            environment['log_sources']=log_sources(environment,read_vars(self.app.manager.memory),(self.app.manager.paths()[0]/'docker-compose.yml').exists())
            return self.reply(200, environment)
        if path == '/api/settings':
            self.app.reload_config_if_changed()
            with self.app.lock:
                cfg = dict(self.app.config)
            route = cfg.get('panel_route') or {}
            return self.reply(200, {'port': cfg['port'], 'origins': cfg.get('origins', []),
                                    'preferred_origin': cfg.get('preferred_origin'),
                                    'panel_route': {k: route[k] for k in ('origin', 'proxy', 'protected') if k in route}})
        if path == '/api/domain/proxies':
            environment = detect_environment()
            options = panel_domain.npm_options(environment)
            proxies = [{'id': item['id'], 'name': item['name'], 'managed': panel_domain.managed_npm(self.app.manager, item),
                        **{key: item.get(key) for key in ('admin_port', 'admin_bind', 'admin_local')}}
                       for item in options]
            automatic_ids = {item['id'] for item in proxies}
            detected = [
                {**{key: item.get(key) for key in ('name', 'kind', 'source', 'running')},
                 'automatic': item['id'] in automatic_ids}
                for item in environment.get('proxies', [])
            ]
            message = ''
            if not environment.get('host_checked') or not environment.get('complete') or (
                environment.get('docker_installed') and not environment.get('available')
            ):
                message = '部分服务器环境未能读取，可重新检测。'
            elif not detected and environment.get('busy_ports'):
                message = '80 或 443 端口已有服务占用，暂未识别出反代类型。'
            return self.reply(200, {'proxies': proxies, 'detected': detected, 'message': message})

        if path == '/api/backups/download':
            try:
                query = parse_qs(urlsplit(self.path).query)
                file = self.app.manager.archive_path(query.get('file', [''])[0])
                source = file.open('rb')
            except (ValueError, OSError):
                return self.reply(404, {'error': '备份文件不可读取。'})
            try:
                size = os.fstat(source.fileno()).st_size
            except OSError:
                source.close()
                return self.reply(404, {'error': '备份文件不可读取。'})
            try:
                with source:
                    try:
                        self.connection.settimeout(300)
                    except OSError:
                        pass
                    self.send_response(200)
                    self.send_header('Content-Type', 'application/octet-stream')
                    self.send_header('Content-Length', str(size))
                    self.send_header('Content-Disposition', "attachment; filename*=UTF-8''" + quote(file.name))
                    self.send_header('Cache-Control', 'no-store')
                    self.send_header('X-Content-Type-Options', 'nosniff')
                    self.end_headers()
                    if self.command != 'HEAD':
                        shutil.copyfileobj(source, self.wfile)
            except (OSError, TimeoutError):
                pass
            return
        if path == '/api/updates':
            try:
                force=parse_qs(urlsplit(self.path).query).get('force',['0'])[0]=='1'
                return self.reply(200,self.app.updates.check(force=force))
            except (OSError,ValueError):
                return self.reply(503,{'error':'暂时无法读取面板更新状态。'})
        if path == '/api/config':
            try:
                return self.reply(200, self.app.manager.config())
            except (OSError, ValueError):
                return self.reply(500, {'error': '读取部署配置失败，请检查目录权限。'})
        if path == '/api/task':
            return self.reply(200, self.app.manager.task())
        if path == '/api/logs':
            query = parse_qs(urlsplit(self.path).query)
            service = query.get('service', ['logs'])[0]
            proxy_id = query.get('proxy_id', [''])[0]
            try:
                return self.reply(200, self.app.manager.read_logs(service, proxy_id))
            except ValueError as error:
                return self.reply(409, {'error': str(error)})
            except (OSError, subprocess.SubprocessError):
                return self.reply(500, {'error': '读取日志失败，请检查服务状态。'})
        if path == '/api/terminal' and SCRIPT.is_file():
            query = parse_qs(urlsplit(self.path).query)
            try:
                return self.reply(200, self.app.terminal.state(int(query.get('cursor', ['0'])[0]), query.get('generation', [''])[0]))
            except ValueError:
                return self.reply(400, {'error': '游标格式错误。'})
        self.reply(404, {'error': '接口不存在。'})

    def do_POST(self):
        origin = self.headers.get('Origin', '')
        try:
            canonical_origin = valid_origin(origin)
            origin_parts = urlsplit(canonical_origin)
            origin_scheme = origin_parts.scheme
            origin_netloc = origin_parts.netloc
        except (ValueError, TypeError):
            return self.reply(403, {'error': '请求来源不匹配。请使用面板 IP 地址或已配置的域名。'})
        host_norm = normalize_host(self.headers.get('Host', ''), origin_scheme)
        host_matches = origin_netloc == host_norm
        if (not host_matches and origin_scheme == 'https'
                and origin_parts.port not in (None, 443)
                and canonical_origin in self.app._configured_origins()
                and host_norm == origin_parts.hostname):
            host_matches = True
        if not self.app.allowed_origin(canonical_origin) or not host_matches:
            return self.reply(403, {'error': '请求来源不匹配。请使用面板 IP 地址或已配置的域名。'})
        if urlsplit(self.path).path=='/api/backup/upload':
            try:
                auth=self.app.auth(self.headers.get('Cookie'))
            except (ValueError,OSError) as error:
                return self.reply(500,{'error':str(error) if isinstance(error,ValueError) else '登录状态校验失败，请检查面板状态目录权限。'})
            if not auth:return self.reply(401,{'error':'请先登录。'})
            if not _const_eq(self.headers.get('X-CSRF-Token',''),auth[1]):
                return self.reply(403,{'error':'请求校验失败。'})
            temporary=None
            fd=None
            reserved=0
            upload_counted=False
            try:
                try:
                    size=int(self.headers.get('Content-Length','0'))
                except ValueError:
                    return self.reply(400,{'error':'请求大小格式不正确。'})
                if not 0<size<=2*1024**3:return self.reply(413,{'error':'备份文件大小须在 1 字节～2 GiB。'})
                name=parse_qs(urlsplit(self.path).query).get('name',[''])[0]
                if (not name or '\\' in name or '/' in name or Path(name).name!=name
                        or name in ('.','..') or len(name.encode('utf-8'))>200
                        or any(ord(c)<32 or 0x7f<=ord(c)<=0x9f or c in ('\u2028','\u2029') for c in name)
                        or not name.lower().endswith(('.zip','.7z'))):
                    raise ValueError('请选择有效的 zip 或 7z 备份文件（文件名不含路径且不超过 200 字节）。')
                with self.try_operation_lock(), self.app.manager.exclusive():
                    if self.app.updates.busy():raise ValueError('面板正在升级，请完成后再上传。')
                    if self.app.terminal.state()['running']:raise ValueError('请先结束高级控制台。')
                    _,backup=self.app.manager.paths()
                    folder=backup/'backups'/'uploaded';folder.mkdir(parents=True,exist_ok=True)
                    with self.app.lock:
                        if self.app.in_flight_uploads >= MAX_CONCURRENT_UPLOADS:
                            raise ValueError('当前并发上传数量已达上限，请等待完成后重试。')
                        if shutil.disk_usage(folder).free < size + self.app.in_flight_upload_bytes + 512*1024**2:
                            raise ValueError('剩余空间不足，无法上传备份。')
                        self.app.in_flight_upload_bytes += size
                        self.app.in_flight_uploads += 1
                        reserved = size
                        upload_counted = True
                    target=folder/(secrets.token_hex(5)+'-'+name)
                    temporary=target.with_name(target.name+'.uploading')
                    fd=os.open(temporary,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
                stream=os.fdopen(fd,'wb')
                fd=None
                upload_deadline=time.monotonic()+UPLOAD_DEADLINE_SECONDS
                with stream:
                    remaining=size
                    while remaining:
                        left=upload_deadline-time.monotonic()
                        if left<=0:
                            raise TimeoutError('upload deadline exceeded')
                        try:
                            self.connection.settimeout(min(300,max(1.0,left)))
                        except OSError:
                            pass
                        chunk=self.rfile.read(min(1024*1024,remaining))
                        if not chunk:raise ValueError('文件上传不完整。')
                        stream.write(chunk);remaining-=len(chunk)
                with self.try_operation_lock(timeout=2), self.app.manager.exclusive():
                    if self.app.updates.busy():raise ValueError('面板正在升级，请完成后再上传。')
                    if self.app.terminal.state()['running']:raise ValueError('请先结束高级控制台。')
                    expected_folder=self.app.manager.paths()[1]/'backups'/'uploaded'
                    if expected_folder!=folder or not folder.exists() or folder.is_symlink():
                        raise ValueError('备份目录在上传期间已变化，已取消保存，请重新上传。')
                    os.replace(temporary,target)
                    temporary=None
                return self.reply(200,{'ok':True,'file':'uploaded/'+target.name})
            except ValueError as error:
                return self.reply(409,{'error':str(error)})
            except (TimeoutError, socket.timeout):
                return self.reply(409,{'error':'文件上传超时，请重试。'})
            except OSError:
                return self.reply(500,{'error':'保存上传文件失败，请检查磁盘空间与目录权限。'})
            finally:
                if upload_counted:
                    with self.app.lock:
                        self.app.in_flight_upload_bytes=max(0,self.app.in_flight_upload_bytes-reserved)
                        self.app.in_flight_uploads=max(0,self.app.in_flight_uploads-1)
                if fd is not None:
                    try:os.close(fd)
                    except OSError:pass
                if temporary:temporary.unlink(missing_ok=True)
        if self.headers.get_content_type() != 'application/json':
            return self.reply(415, {'error': '只接受 JSON 请求。'})
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 65536:
                return self.reply(413, {'error': '请求大小不合法。'})
            self.connection.settimeout(10)
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise ValueError()
        except (ValueError, TimeoutError, socket.timeout):
            return self.reply(400, {'error': '请求格式错误。'})
        path = urlsplit(self.path).path
        if path == '/api/login':
            password = data.get('password', '')
            if not isinstance(password, str) or len(password) > 1024:
                return self.reply(400, {'error': '密码格式错误。'})
            try:
                auth = self.app.login(password, self.client_ip())
            except RateLimitError as error:
                return self.reply(429, {'error': str(error)})
            except (ValueError, OSError) as error:
                return self.reply(500, {'error': str(error) if isinstance(error, ValueError) else '保存登录状态失败，请检查面板状态目录权限。'})
            if not auth:
                return self.reply(401, {'error': '密码错误。'})
            return self.reply(200, {'csrf': auth[1]}, cookie=self.cookie(auth[0]))
        try:
            auth = self.app.auth(self.headers.get('Cookie'))
        except (ValueError, OSError) as error:
            return self.reply(500, {'error': str(error) if isinstance(error, ValueError) else '登录状态校验失败，请检查面板状态目录权限。'})
        if not auth:
            return self.reply(401, {'error': '请先登录。'})
        if not _const_eq(self.headers.get('X-CSRF-Token', ''), auth[1]):
            return self.reply(403, {'error': '请求校验失败，请刷新页面。'})
        if path.startswith('/api/terminal/') and not SCRIPT.is_file():
            return self.reply(404, {'error': '接口不存在。'})
        try:
            if path == '/api/storage/wizard/cancel':
                from remote_config import cancel
                return self.reply(200,cancel(self.app.manager,data.get('job_id')))
            if path == '/api/updates/start':
                if data.get('confirmed') is not True:raise ValueError('请确认升级面板。')
                with self.try_operation_lock():
                    if self.app.updates.busy():raise ValueError('面板正在升级，请等待完成。')
                    if self.app.terminal.state()['running'] or self.app.manager.task()['state']=='running':
                        raise ValueError('请先完成当前任务或结束高级控制台，再升级面板。')
                    return self.reply(200,self.app.updates.start(data.get('build_id')))
            if path!='/api/logout' and self.app.updates.busy():
                raise ValueError('面板正在升级，暂时不能修改配置或执行任务。')
            if path == '/api/logout':
                with self.app.lock:
                    self.app.session_store.revoke(auth[0])
                return self.reply(200, {'ok': True}, cookie=self.cookie('', 0))
            if path == '/api/storage/config':
                return self.reply(200,self.app.manager.remote_config(data.get('name')))
            if path == '/api/proxy/credentials':
                return self.reply(200, self.app.manager.npm_credentials())
            if path in ('/api/domain/repair-check', '/api/domain/repair', '/api/domain/configure', '/api/domain/protect'):
                with self.try_operation_lock():
                    if self.app.updates.busy():
                        raise ValueError('面板正在升级，请等待完成。')
                    if path.endswith('/repair-check'):
                        return self.reply(200, panel_domain.repair_status(self.app))
                    if path.endswith('/protect'):
                        with self.app.manager.exclusive():
                            panel_domain.protect(self.app, canonical_origin)
                        return self.reply(200, {'ok': True})
                    if self.app.terminal.state()['running']:
                        raise ValueError('请先结束高级控制台，再配置域名或反代。')
                    payload = {key: data.get(key, '') for key in ('domain', 'proxy', 'email', 'password')}
                    if not all(isinstance(value, str) and len(value) <= 1024 and not any(ord(c) < 32 for c in value)
                               for value in payload.values()):
                        raise ValueError('域名或反代账号格式不正确。')
                    action = 'panel-domain-repair' if path.endswith('/repair') else 'panel-domain'
                    if action == 'panel-domain':
                        panel_domain.normalize(payload['domain'])
                    return self.reply(200, self.app.manager.start(action, payload, application=self.app))
            if path == '/api/domain':
                if not isinstance(data.get('origin'), str):
                    raise ValueError('请输入域名访问地址。')
                with self.try_operation_lock(), self.app.manager.exclusive():
                    return self.reply(200, {'origin': self.app.domain(data['origin'], manual=data.get('manual') is True)})
            if path == '/api/domain/remove':
                if not isinstance(data.get('origin'), str):
                    raise ValueError('请指定要移除的域名。')
                with self.try_operation_lock(), self.app.manager.exclusive():
                    return self.reply(200, {'origins': self.app.remove_domain(data['origin'], current_origin=canonical_origin)})
            if path.startswith('/api/config/') or path == '/api/task/start':
                with self.try_operation_lock():
                    if self.app.updates.busy():raise ValueError('面板正在升级，请等待完成。')
                    if self.app.terminal.state()['running']:
                        raise ValueError('请先结束高级控制台，再使用表单或任务按钮。')
                    if path == '/api/task/start':
                        return self.reply(200, self.app.manager.start(data.get('action'), data))
                    return self.reply(200, self.app.manager.save(path.rsplit('/', 1)[-1], data))
            # Serialize start/stop/input, so a slow stop cannot terminate a new session.
            with self.app.operation_lock:
                if self.app.updates.busy():raise ValueError('面板正在升级，请等待完成。')
                if path == '/api/terminal/start':
                    action = data.get('action')
                    if action is not None and (not isinstance(action, str) or action not in ACTIONS):
                        raise ValueError('未知功能。')
                    if self.app.manager.task()['state'] == 'running':
                        raise ValueError('后台任务正在执行，请完成后再打开高级工具。')
                    self.app.terminal.start(action)
                elif path == '/api/terminal/input':
                    value = data.get('text')
                    if not isinstance(value, str):
                        raise ValueError('输入必须是文本。')
                    self.app.terminal.send(value)
                elif path == '/api/terminal/stop':
                    self.app.terminal.stop()
                else:
                    return self.reply(404, {'error': '接口不存在。'})
        except ValueError as error:
            return self.reply(409, {'error': str(error)})
        except (OSError, subprocess.SubprocessError):
            return self.reply(500, {'error': '服务器操作失败或超时，请检查面板服务日志。'})
        self.reply(200, {'ok': True})


def main():
    parser = argparse.ArgumentParser(description='Vaultwarden 网页管理面板')
    parser.add_argument('command', choices=['configure', 'serve', 'reset-password', 'domain', 'public', 'open-port', 'remove-port-rules', 'repair-proxy'])
    parser.add_argument('--state-dir', type=Path, default=Path('/var/lib/vw-panel'))
    parser.add_argument('--port', type=int, default=8787)
    parser.add_argument('--host', default='0.0.0.0')
    parser.add_argument('--origin')
    parser.add_argument('--bootstrap-secret-file', type=Path)
    args = parser.parse_args()
    config_path = args.state_dir / 'panel.json'
    credentials = args.state_dir / 'credentials.json'
    if args.command in ('configure', 'reset-password'):
        need_config = args.command == 'configure' and not config_path.exists()
        if need_config:
            if not 1 <= args.port <= 65535:
                raise SystemExit('端口不合法。')
            ipaddress.ip_address(args.host)
        if args.command == 'reset-password' or not credentials.exists():
            password = getpass.getpass('设置管理员密码（至少 12 个字符，回车随机生成）: ')
            generated = not password
            if generated:
                password = secrets.token_urlsafe(18)
            elif len(password) < 12 or password != getpass.getpass('再次输入密码: '):
                raise SystemExit('密码太短或两次输入不一致。')
            salt = secrets.token_hex(16)
            hashed = digest(password, salt)
            if need_config:
                atomic_json(config_path, {'port': args.port, 'host': args.host, 'origins': []})
                need_config = False
            atomic_json(credentials, {'salt': salt, 'hash': hashed})
            if args.bootstrap_secret_file:
                from manager import write_private
                write_private(args.bootstrap_secret_file, password)
            elif generated or args.command == 'reset-password':
                print('管理员密码：' + password)
            print('密码已保存。')
        elif need_config:
            atomic_json(config_path, {'port': args.port, 'host': args.host, 'origins': []})
        return
    if not config_path.exists() or not credentials.exists():
        raise SystemExit('请先运行安装器完成初始化。')
    app = Application(args.state_dir)
    if args.command == 'remove-port-rules':
        errors = []
        for step in (lambda: panel_access.sync(app.state_dir), panel_domain.firewall):
            try:
                step()
            except (ValueError, OSError, subprocess.SubprocessError) as error:
                errors.append(error)
        if errors:
            raise SystemExit(str(errors[0]))
        try:
            config = dict(app.config)
            config.pop('panel_route', None)
            app.save_config(config)
        except OSError as error:
            raise SystemExit(str(error))
        return
    if args.command == 'open-port':
        if app.config.get('panel_route', {}).get('protected'):
            return
        try:
            opened = panel_access.sync(app.state_dir, app.config['port'])
        except (ValueError, OSError, subprocess.SubprocessError) as error:
            raise SystemExit(str(error))
        if opened:
            print('已在本机防火墙放行 TCP %s。' % app.config['port'])
        else:
            print('未发现启用的 UFW 或 firewalld。请确认其他防火墙及云安全组允许 TCP %s。' % app.config['port'])
        return
    if args.command == 'public':
        previous_route = dict(app.config.get('panel_route') or {})
        opened = False
        sync_error = None
        fw_error = None
        try:
            opened = panel_access.sync(app.state_dir, app.config['port'])
        except (ValueError, OSError, subprocess.SubprocessError) as error:
            sync_error = error
        try:
            panel_domain.firewall()
        except (ValueError, OSError, subprocess.SubprocessError) as error:
            fw_error = error
        if fw_error is not None:
            if sync_error is None and previous_route.get('protected') and previous_route.get('gateway') and previous_route.get('interface'):
                try:
                    panel_access.sync(app.state_dir, previous_route['port'], previous_route['gateway'], previous_route['interface'])
                except (ValueError, OSError, subprocess.SubprocessError):
                    pass
            raise SystemExit(str(sync_error or fw_error))
        try:
            config = dict(app.config)
            if sync_error is not None:
                # nftables table was cleared, but host firewall update failed; preserve route record accurately.
                if previous_route:
                    config['panel_route'] = dict(previous_route, protected=False)
                app.save_config(config)
            else:
                config.pop('panel_route', None)
                app.save_config(config)
        except OSError as error:
            raise SystemExit(str(error))
        if sync_error is not None:
            print('已解除 nftables 直连端口限制，但本机防火墙放行规则更新失败；已保留反代记录并解除面板内直连拦截。请修复防火墙或手动放行 TCP %s 后重新执行 sudo vwp public。' % app.config['port'])
            raise SystemExit(str(sync_error))
        if opened:
            print('已在本机防火墙放行 TCP %s。' % app.config['port'])
        else:
            print('未发现启用的 UFW 或 firewalld。请确认其他防火墙及云安全组允许 TCP %s。' % app.config['port'])
        print('面板直连端口限制已解除。')
        return
    if args.command == 'repair-proxy':
        try:
            with app.manager.exclusive():
                result = panel_domain.repair_status(app)
                print('NPM：%s；网桥：%s；网关：%s' % (result['proxy'], result['interface'], result['gateway']))
                print('检测到网络变化。' if result['changed'] else '网桥和网关未变化，可以继续验证 HTTPS。')
                if input('执行修复并验证 HTTPS？[y/N] ').strip().lower() != 'y':
                    raise SystemExit(3)
                data = {'email': '', 'password': ''}
                if not result['managed']:
                    data['email'] = input('NPM 管理邮箱：').strip()
                    data['password'] = getpass.getpass('NPM 管理密码：')
                app.manager.emit = print
                panel_domain.repair(app, data)
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            raise SystemExit(str(error))
        print('修复完成，HTTPS 验证通过。')
        return
    if args.command == 'domain':
        try:
            print('已允许域名访问：' + app.domain(args.origin))
        except (ValueError, TypeError) as error:
            raise SystemExit(str(error))
        return
    lock = (args.state_dir / 'server.lock').open('w')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise SystemExit('面板已在运行。')
    route = app.config.get('panel_route', {})
    if route.get('protected'):
        panel_domain.firewall(route['port'], route['gateway'], route['interface'], source_ip=route.get('source_ip'))
    httpd = create_http_server(app.config['host'], app.config['port'], Handler)
    httpd.daemon_threads = True
    httpd.app = app
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=httpd.shutdown, daemon=True).start())
    bind_host, bind_port = httpd.server_address[0], httpd.server_address[1]
    bind_label = f'[{bind_host}]:{bind_port}' if ':' in bind_host else f'{bind_host}:{bind_port}'
    print('VW Panel listening on %s' % bind_label, flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        try:
            import browser_oauth
            browser_oauth.cancel(app.manager)
        except Exception:
            pass
        app.terminal.stop()
        httpd.server_close()
        worker = getattr(app.manager, 'task_worker', None)
        if worker is not None and worker.is_alive() and worker is not threading.current_thread():
            worker.join(timeout=25)
        lock.close()


if __name__ == '__main__':
    main()
