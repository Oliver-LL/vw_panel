"""Create and verify a panel HTTPS route before restricting direct access."""
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess
import time
from urllib.parse import urlsplit

from existing_npm import ExistingNPM
import panel_access
from proxy_environment import detect_environment, docker

TABLE = 'vw_panel_access'
NFT_DROPIN_DIR = Path('/etc/nftables.d')
NFT_CONF = Path('/etc/nftables.conf')


def normalize(value):
    if not isinstance(value, str) or any(c.isspace() for c in value.strip()):
        raise ValueError('请输入面板域名，例如 panel.example.com。')
    value = value.strip()
    url = urlsplit(value if '://' in value else 'https://' + value)
    host = (url.hostname or '').rstrip('.')
    labels = host.split('.')
    if (url.scheme != 'https' or url.username is not None or url.password is not None
            or url.path not in ('', '/') or url.query or url.fragment or url.port not in (None, 443)
            or len(host) > 253 or len(labels) < 2 or not any(c.isalpha() for c in labels[-1])
            or any(not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label) for label in labels)):
        raise ValueError('请输入独立的 HTTPS 域名，无需填写协议、端口或路径。')
    return host


def npm_options(environment):
    return [proxy for proxy in environment.get('proxies', [])
            if proxy['kind'] == 'Nginx Proxy Manager' and proxy.get('running')
            and proxy.get('https_published') and proxy.get('networks')]


def managed_npm(manager, proxy):
    if proxy['name'] != 'nginx-proxy-manager':
        return False
    try:
        folder = manager.proxy_folder()
        if folder is None or manager.proxy_settings().get('kind') != 'npm':
            return False
        result = docker(['inspect', '--format', '{{json .Mounts}}', proxy['id']])
        return not result.returncode and any(
            mount.get('Destination') == '/data'
            and Path(mount.get('Source', '')).resolve() == (folder / 'data').resolve()
            for mount in json.loads(result.stdout)
        )
    except (ValueError, OSError, subprocess.SubprocessError):
        return False


def network_endpoint(proxy, preferred=None):
    try:
        result = docker(['inspect', '--format', '{{json .NetworkSettings.Networks}}', proxy['id']])
        if result.returncode:
            raise ValueError('无法读取 NPM 容器网络，请重新检测。')
        networks = json.loads(result.stdout)
    except (OSError, subprocess.SubprocessError, ValueError):
        raise ValueError('无法读取 NPM 容器网络，请重新检测。') from None
    if not isinstance(networks, dict):
        raise ValueError('无法读取 NPM 容器网络，请重新检测。')
    candidates = []
    for name in proxy.get('networks', []):
        item = networks.get(name, {})
        if not isinstance(item, dict):
            continue
        try:
            address = ipaddress.IPv4Address(item.get('IPAddress', ''))
            gateway = ipaddress.IPv4Address(item.get('Gateway', ''))
            if not all(ip.is_private and not (ip.is_loopback or ip.is_link_local or ip.is_unspecified)
                       for ip in (address, gateway)):
                continue
            inspected = docker(['network', 'inspect', '--format', '{{json .}}', name])
            if inspected.returncode or json.loads(inspected.stdout).get('Driver') != 'bridge':
                continue
            route = subprocess.run(['ip', '-j', '-4', 'route', 'get', str(address)],
                                   capture_output=True, text=True, timeout=5, check=True)
            rows = json.loads(route.stdout)
            if not rows or rows[0].get('prefsrc') != str(gateway):
                continue
            interface = rows[0].get('dev', '')
            if re.fullmatch(r'[a-zA-Z0-9_.-]{1,15}', interface) and interface != 'lo':
                endpoint = (str(address), str(gateway), interface)
                if preferred and (str(gateway), interface) == tuple(preferred):
                    return endpoint
                candidates.append(endpoint)
        except (OSError, subprocess.SubprocessError, ValueError, TypeError, AttributeError):
            continue
    if candidates:
        return candidates[0]
    raise ValueError('没有找到可安全访问面板的本机 NPM 网桥。')


def _nft_dropin_path():
    try:
        if NFT_DROPIN_DIR.is_dir() and not NFT_DROPIN_DIR.is_symlink():
            return NFT_DROPIN_DIR / f'{TABLE}.nft'
        if NFT_CONF.is_file() and not NFT_CONF.is_symlink():
            for line in NFT_CONF.read_text(encoding='utf-8', errors='replace').splitlines():
                match = re.match(r'^\s*include\s+"(/etc/[^"]+)/\*\.nft"\s*$', line)
                if match:
                    directory = Path(match.group(1))
                    if directory.is_dir() and not directory.is_symlink():
                        return directory / f'{TABLE}.nft'
    except OSError:
        return None
    return None


def _sync_nft_dropin(port=None, gateway=None, interface=None, source_ip=None):
    path = _nft_dropin_path()
    if path is None:
        return
    try:
        if path.is_symlink():
            return
        if port is None:
            path.unlink(missing_ok=True)
            return
        source_clause = f'ip saddr {source_ip} ' if source_ip else ''
        content = (
            f'# Managed by VW Panel\n'
            f'table inet {TABLE}\n'
            f'delete table inet {TABLE}\n'
            f'table inet {TABLE} {{\n'
            f'    chain input {{\n'
            f'        type filter hook input priority -5; policy accept;\n'
            f'        tcp dport {port} iifname "lo" accept\n'
            f'        tcp dport {port} iifname "{interface}" {source_clause}ip daddr {gateway} accept\n'
            f'        tcp dport {port} drop\n'
            f'    }}\n'
            f'}}\n'
        )
        tmp = path.with_name(path.name + '.tmp')
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        try:
            os.write(fd, content.encode('utf-8'))
        finally:
            os.close(fd)
        os.replace(tmp, path)
    except OSError:
        pass


def firewall_active(port=None):
    nft = shutil.which('nft')
    if not nft:
        return False
    try:
        result = subprocess.run([nft, 'list', 'table', 'inet', TABLE],
                                capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        return False
    if result.returncode != 0:
        return False
    if port is not None:
        try:
            port_num = int(port)
        except (TypeError, ValueError):
            return False
        return bool(re.search(rf'\btcp\s+dport\s+{port_num}\s+drop\b', result.stdout))
    return f'table inet {TABLE}' in result.stdout


def firewall(port=None, gateway=None, interface=None, source_ip=None):
    nft = shutil.which('nft')
    if not nft:
        if port is None:
            _sync_nft_dropin(None)
            return
        raise ValueError('服务器缺少 nft 命令，无法自动限制面板直连端口。请先安装 nftables。')
    listed = subprocess.run([nft, 'list', 'tables'], capture_output=True, text=True, timeout=5)
    if listed.returncode:
        raise ValueError('无法读取服务器防火墙，请检查 nftables 是否可用。')
    exists = 'table inet ' + TABLE in listed.stdout.splitlines()
    rules = ['delete table inet ' + TABLE] if exists else []
    validated_source = None
    if port is not None:
        port = int(port)
        if not 1024 <= port <= 65535 or not re.fullmatch(r'[a-zA-Z0-9_.-]{1,15}', interface or ''):
            raise ValueError('面板端口或网桥配置无效。')
        gateway = str(ipaddress.IPv4Address(gateway))
        if source_ip:
            validated_source = str(ipaddress.IPv4Address(source_ip))
        source_clause = f'ip saddr {validated_source} ' if validated_source else ''
        rules += [
            f'add table inet {TABLE}',
            f'add chain inet {TABLE} input {{ type filter hook input priority -5; policy accept; }}',
            f'add rule inet {TABLE} input tcp dport {port} iifname "lo" accept',
            f'add rule inet {TABLE} input tcp dport {port} iifname "{interface}" {source_clause}ip daddr {gateway} accept',
            f'add rule inet {TABLE} input tcp dport {port} drop',
        ]
    if rules:
        result = subprocess.run([nft, '-f', '-'], input='\n'.join(rules) + '\n',
                                capture_output=True, text=True, timeout=5)
        if result.returncode:
            raise ValueError('无法应用面板端口限制。请检查 nftables 状态。')
    _sync_nft_dropin(port, gateway, interface, validated_source)


def verify_https(host, token, expected):
    # A fresh challenge ensures a valid certificate alone cannot be mistaken for this panel.
    for _ in range(5):
        connection = http.client.HTTPSConnection(host, timeout=5)
        try:
            connection.request('GET', '/_vw-panel-check/' + token)
            response = connection.getresponse()
            if response.status == 200 and response.read(128) == expected.encode():
                return
        except (OSError, http.client.HTTPException):
            pass
        finally:
            connection.close()
        time.sleep(1)
    raise ValueError('HTTPS 尚未从本机连到本面板，已自动回滚本次未通过验证的变更。请检查域名 A / AAAA 记录、反代的 80 / 443 端口、证书状态及服务器 NAT 回环（hairpin）；若云服务器不支持本机回环访问公网域名，请改用「手动配置域名」保存。')


def _cleanup_empty_parents(path, root):
    try:
        parent = path.parent
        while parent != root and parent.is_relative_to(root):
            try:
                parent.rmdir()
            except OSError:
                break
            parent = parent.parent
    except OSError:
        pass


def _find_panel_route_state(state_dir, target_path, host, adapter=None, expected_upstream=None, token=None):
    """Locate route-state.json across recreated NPM container IDs, pruning dead duplicates."""
    if target_path.exists():
        return json.loads(target_path.read_text()), None, token
    panel_npm_root = state_dir / 'panel-npm'
    if not panel_npm_root.is_dir():
        return None, None, token
    matches = []
    for path in sorted(panel_npm_root.glob('*/' + host + '/route-state.json')):
        if path == target_path:
            continue
        try:
            saved = json.loads(path.read_text())
        except (OSError, ValueError):
            continue
        if not isinstance(saved, dict):
            continue
        if (saved.get('domain') or '').rstrip('.').lower() != host:
            continue
        if expected_upstream is not None:
            if saved.get('forward_host') != expected_upstream[0] or saved.get('forward_port') != expected_upstream[1]:
                continue
        matches.append((path, saved))
    if not matches:
        return None, None, token
    if len(matches) == 1:
        return matches[0][1], matches[0][0], token
    if adapter is not None:
        if token is None:
            token = adapter._npm_token()
        hosts = adapter._npm_request('nginx/proxy-hosts', token=token)
        if isinstance(hosts, list):
            live_ids = {h.get('id') for h in hosts if isinstance(h, dict) and isinstance(h.get('id'), int)}
            by_id = {}
            for path, saved in matches:
                hid = saved.get('host_id')
                if hid not in live_ids or hid in by_id:
                    try:
                        path.unlink(missing_ok=True)
                        _cleanup_empty_parents(path, panel_npm_root)
                    except OSError:
                        pass
                else:
                    by_id[hid] = (path, saved)
            if len(by_id) == 1:
                path, saved = next(iter(by_id.values()))
                return saved, path, token
            if not by_id:
                return None, None, token
    raise ValueError('无法确认原 NPM 站点的归属，请在 NPM 检查现有站点。')


class PanelNPM(ExistingNPM):
    _retain_npm_token = True

    def __init__(self, manager, proxy, domain, gateway, port, address, email, password):
        self.manager = manager
        self.domain = domain
        self.base = f'http://{address}:81/api/'
        self.folder = manager.state / 'panel-npm' / proxy['id'] / domain
        self.forward_host, self.forward_port = gateway, port
        if not password and managed_npm(manager, proxy):
            credentials = manager.npm_credentials()
            email, password = credentials['email'], credentials['password']
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email) or not password:
            raise ValueError('请输入现有 NPM 的管理邮箱和密码，供本次自动配置使用。')
        self.email, self.password = email, password
        self.route_label = '面板'
        self._created_host_id = None
        self._rollback_token = None
        self._previous_state = None
        self._superseded_state = None
        self._touched_state = False

    def configure(self):
        from manager import write_private
        state_path = self.folder / 'route-state.json'
        self._previous_state = state_path.read_text() if state_path.exists() else None
        self._superseded_state = None
        self._created_host_id = None
        self._rollback_token = None
        self._touched_state = False
        token = None
        try:
            if self._previous_state is None:
                migrated, superseded, token = _find_panel_route_state(
                    self.manager.state, state_path, self.domain, adapter=self
                )
                if migrated is not None and superseded is not None:
                    self._superseded_state = superseded
                    self._touched_state = True
                    write_private(state_path, json.dumps(migrated))
            self._touched_state = True
            self.configure_npm(token=token)
        finally:
            last = getattr(self, '_last_npm_host', None)
            if isinstance(last, dict) and last.get('created') and type(last.get('id')) is int and last['id'] > 0:
                self._created_host_id = last['id']
            self._rollback_token = getattr(self, '_last_npm_token', None) or token
            self._last_npm_token = None
            self.password = ''

    def commit(self):
        state_path = self.folder / 'route-state.json'
        if self._superseded_state and self._superseded_state != state_path:
            try:
                self._superseded_state.unlink(missing_ok=True)
                _cleanup_empty_parents(self._superseded_state, self.manager.state / 'panel-npm')
            except OSError:
                pass
        self._superseded_state = None
        self.clear_secrets()

    def rollback(self):
        state_path = self.folder / 'route-state.json'
        host_id = self._created_host_id
        token = self._rollback_token
        try:
            if host_id and token:
                self._npm_request(f'nginx/proxy-hosts/{int(host_id)}', token=token, method='DELETE')
                self.manager.emit(f'验证未通过，已自动删除本次新建的 NPM 站点（ID {host_id}）。')
        except (ValueError, OSError, subprocess.SubprocessError):
            self.manager.emit(f'验证未通过，但未能自动删除本次新建的 NPM 站点（ID {host_id}），请在 NPM 手动清理。')
        finally:
            self.clear_secrets()
            if self._touched_state:
                try:
                    if self._previous_state is None:
                        state_path.unlink(missing_ok=True)
                        _cleanup_empty_parents(state_path, self.manager.state / 'panel-npm')
                    else:
                        from manager import write_private
                        write_private(state_path, self._previous_state)
                except OSError:
                    pass
                self._touched_state = False

    def clear_secrets(self):
        self.password = ''
        self._rollback_token = None
        self._last_npm_token = None
        self._created_host_id = None


def configure(app, data):
    host = normalize(data.get('domain'))
    origin = 'https://' + host
    manager = app.manager
    before = app.config
    previous = before.get('panel_route')
    vault, _ = manager.paths()
    from manager import read_vars
    vault_host = (urlsplit(read_vars(vault / 'vaultwarden.env').get('DOMAIN', '')).hostname or '').rstrip('.').lower()
    if vault_host == host:
        raise ValueError('此域名已用于密码库，请为面板使用另一个域名。')
    try:
        socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise ValueError('域名尚未解析，请先添加指向服务器的 A 或 AAAA 记录。') from None
    environment = detect_environment()
    options = npm_options(environment)
    selected = data.get('proxy')
    proxy = next((item for item in options if item['id'] == selected), None)
    if proxy is None:
        if selected or len(options) != 1:
            if not options:
                raise ValueError('未找到可自动配置的 NPM。检测到的其他反代暂不支持自动写入。')
            raise ValueError('请选择当前用于对外访问的 NPM。')
        proxy = options[0]
    preferred = (
        (previous['gateway'], previous['interface'])
        if previous and previous.get('gateway') and previous.get('interface') else None
    )
    address, gateway, interface = network_endpoint(proxy, preferred=preferred) if preferred else network_endpoint(proxy)
    port = before['port']
    protected = bool(previous and previous.get('protected'))
    if previous and not previous.get('manual') and previous.get('origin') == origin:
        if proxy['name'] != previous['proxy']:
            raise ValueError('同一域名已绑定另一台 NPM。请选择原 NPM，或使用其他域名。')
        return repair(app, data)
    if protected and (gateway, interface, port) != (previous['gateway'], previous['interface'], previous['port']):
        raise ValueError('反代网络已变化，请先检测并修复反代，再修改域名。')

    manager.emit('已检测到 NPM：' + proxy['name'])
    route = PanelNPM(manager, proxy, host, gateway, port, address, data['email'], data['password'])
    token = secrets.token_hex(24)
    proof = secrets.token_hex(24)
    app.domain_challenge = (host, token, proof)
    try:
        app.domain(origin)
        route.configure()
        manager.emit('正在验证 HTTPS 是否连接到本面板。')
        verify_https(host, token, proof)
        config = dict(app.config, panel_route={
            'origin': origin, 'gateway': gateway, 'interface': interface,
            'source_ip': address, 'proxy': proxy['name'], 'port': port, 'protected': protected,
        })
        config.pop('preferred_origin', None)
        app.save_config(config)
        route.commit()
    except Exception:
        route.rollback()
        app.save_config(before)
        raise
    finally:
        route.clear_secrets()
        app.domain_challenge = None
    if previous and previous.get('origin') and previous.get('origin') != origin:
        old_host = (urlsplit(previous['origin']).hostname or previous['origin']).rstrip('.')
        old_proxy = previous.get('proxy') or ''
        if old_proxy:
            manager.emit(f'提示：原面板域名 {old_host} 在 NPM（{old_proxy}）中的站点已保留，确认新域名访问正常后请按需在 NPM 清理旧站点，并在面板中移除旧允许域名。')
        else:
            manager.emit(f'提示：原面板域名 {old_host} 的反代配置已保留，确认新域名访问正常后请按需清理旧站点。')
    manager.emit('HTTPS 验证通过。' if protected else 'HTTPS 验证通过。通过新域名登录后，将自动关闭公网直连。')
    return {'origin': origin, 'proxy': proxy['name'], 'protected': protected}



def protect(app, request_origin):
    route = app.config.get('panel_route', {})
    if not route or request_origin != route.get('origin') or app.config['port'] != route.get('port'):
        raise ValueError('请先打开已配置的 HTTPS 面板域名并登录。')
    if route.get('protected'):
        return
    host = urlsplit(request_origin).hostname
    token = secrets.token_hex(24)
    proof = secrets.token_hex(24)
    app.domain_challenge = (host, token, proof)
    applied = False
    host_rules_changed = False
    fw_kwargs = {'source_ip': route['source_ip']} if route.get('source_ip') else {}
    try:
        verify_https(host, token, proof)
        firewall(route['port'], route['gateway'], route['interface'], **fw_kwargs)
        applied = True
        panel_access.sync(app.state_dir, route['port'], route['gateway'], route['interface'])
        host_rules_changed = True
        verify_https(host, token, proof)
        app.save_config(dict(app.config, panel_route=dict(route, protected=True)))
    except Exception:
        try:
            if host_rules_changed:
                panel_access.sync(app.state_dir, route['port'])
        finally:
            if applied:
                firewall()
        raise
    finally:
        app.domain_challenge = None


def repair_target(app):
    route = app.config.get('panel_route', {})
    if not route.get('proxy') or route.get('manual'):
        raise ValueError('当前没有面板自动配置的 NPM 站点。')
    choices = npm_options(detect_environment())
    proxy = next((item for item in choices if item['name'] == route['proxy']), None)
    if not proxy:
        raise ValueError('未找到已配置的 NPM 实例，请检查容器是否运行。')
    preferred = (route['gateway'], route['interface']) if route.get('gateway') and route.get('interface') else None
    endpoint = network_endpoint(proxy, preferred=preferred) if preferred else network_endpoint(proxy)
    return route, proxy, endpoint


def repair_status(app):
    route, proxy, (address, gateway, interface) = repair_target(app)
    return {
        'proxy': proxy['name'], 'managed': managed_npm(app.manager, proxy),
        'gateway': gateway, 'interface': interface, 'source_ip': address,
        'changed': (address, gateway, interface, app.config['port']) !=
                   (route.get('source_ip'), route['gateway'], route['interface'], route['port']),
    }


def repair(app, data):
    from manager import write_private
    route, proxy, (address, gateway, interface) = repair_target(app)
    port = app.config['port']
    host = normalize(route['origin'])
    adapter = PanelNPM(app.manager, proxy, host, gateway, port, address, data['email'], data['password'])
    state_path = adapter.folder / 'route-state.json'
    previous_state = state_path.read_text() if state_path.exists() else None
    token_path = app.state_dir / 'panel-repair-probe.json'
    protected = route.get('protected')
    scope_source = bool(route.get('source_ip'))
    firewall_changed = host_rules_changed = upstream_changed = False
    path = token = None
    old = {'forward_host': route['gateway'], 'forward_port': route['port']}
    try:
        saved, superseded_state, token = _find_panel_route_state(
            app.state_dir, state_path, host, adapter=adapter,
            expected_upstream=(route['gateway'], route['port']),
        )
        if saved is None:
            raise ValueError('无法确认原 NPM 站点的归属，请在 NPM 检查现有站点。')
        if ((saved.get('domain') or '').rstrip('.').lower(), saved.get('forward_host', route['gateway']), saved.get('forward_port', route['port'])) != (host, route['gateway'], route['port']):
            raise ValueError('NPM 站点记录与当前面板配置不一致。')
        if token is None:
            token = adapter._npm_token()
        host_id = saved.get('host_id')
        if type(host_id) is not int or host_id <= 0:
            raise ValueError('原 NPM 站点记录无效。')
        path = f'nginx/proxy-hosts/{host_id}'
        current = adapter._npm_request(path, token=token)
        current_domains = [d.rstrip('.').lower() for d in (current.get('domain_names') or []) if isinstance(d, str)] if isinstance(current, dict) else []
        if (not isinstance(current, dict) or current_domains != [host] or current.get('forward_scheme') != 'http'
                or any(current.get(key) != value for key, value in old.items())):
            raise ValueError('NPM 中的站点与面板记录不一致，请检查现有站点。')
        new = {'forward_host': gateway, 'forward_port': port}
        challenge = [host, secrets.token_hex(24), secrets.token_hex(24)]
        write_private(token_path, json.dumps(challenge))
        if protected:
            firewall(port, gateway, interface, **({'source_ip': address} if scope_source else {}))
            firewall_changed = True
            panel_access.sync(app.state_dir, port, gateway, interface)
            host_rules_changed = True
        if new != old:
            upstream_changed = True
            adapter._npm_request(path, new, token, method='PUT')
        verify_https(*challenge)
        write_private(state_path, json.dumps(dict(saved, **new)))
        app.save_config(dict(app.config, panel_route=dict(route, gateway=gateway, interface=interface, source_ip=address, port=port)))
        if superseded_state and superseded_state != state_path:
            try:
                superseded_state.unlink(missing_ok=True)
                _cleanup_empty_parents(superseded_state, app.state_dir / 'panel-npm')
            except OSError:
                pass
    except Exception as error:
        rollback_failed = False
        if upstream_changed and path and token:
            try:
                adapter._npm_request(path, old, token, method='PUT')
            except (ValueError, OSError, subprocess.SubprocessError):
                rollback_failed = True
        if firewall_changed:
            try:
                firewall(route['port'], route['gateway'], route['interface'],
                         **({'source_ip': route['source_ip']} if scope_source else {}))
            except (ValueError, OSError, subprocess.SubprocessError):
                rollback_failed = True
        if host_rules_changed:
            try:
                panel_access.sync(app.state_dir, route['port'], route['gateway'], route['interface'])
            except (ValueError, OSError, subprocess.SubprocessError):
                rollback_failed = True
        if firewall_changed or host_rules_changed or upstream_changed:
            if previous_state is None:
                state_path.unlink(missing_ok=True)
            else:
                write_private(state_path, previous_state)
        if rollback_failed:
            raise ValueError('修复失败，部分规则无法恢复。请从 SSH 检查 NPM 和面板防火墙。') from error
        raise
    finally:
        adapter.password = ''
        token_path.unlink(missing_ok=True)
    return {'origin': route['origin'], 'proxy': proxy['name'], 'protected': bool(protected)}
