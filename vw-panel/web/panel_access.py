"""Manage only the panel's own ingress exceptions in active host firewalls."""
import json
import os
import re
import shutil
import subprocess

from manager import write_private


def run(*args):
    if not args or not shutil.which(args[0]):
        raise FileNotFoundError(args[0] if args else '')
    return subprocess.run(args, text=True, capture_output=True, timeout=8,
                          env=dict(os.environ, LC_ALL='C'))


def checked(*args):
    result = run(*args)
    if result.returncode:
        raise ValueError('无法更新本机防火墙中的面板端口规则。')
    return result.stdout


def rules(port, gateway=None, interface=None):
    if type(port) is not int or not 1024 <= port <= 65535:
        raise ValueError('面板端口无效。')
    result = []
    if shutil.which('ufw') and checked('ufw', 'status').startswith('Status: active'):
        args = ['in']
        if gateway:
            args += ['on', interface]
        args += ['proto', 'tcp', 'from', 'any', 'to', gateway or 'any', 'port', str(port)]
        result.append(['ufw', *args])
    if shutil.which('firewall-cmd') and run('firewall-cmd', '--state').returncode == 0:
        active = checked('firewall-cmd', '--get-active-zones')
        zones = {line.strip() for line in active.splitlines() if line and not line[0].isspace()}
        zones.add(checked('firewall-cmd', '--get-default-zone').strip())
        for zone in sorted(zones):
            if not re.fullmatch(r'[\w-]+', zone):
                raise ValueError('无法识别防火墙区域。')
            destination = f'family="ipv4" destination address="{gateway}" ' if gateway else ''
            rule = f'rule priority="-24139" {destination}port port="{port}" protocol="tcp" accept'
            for permanent in (False, True):
                result.append(['firewall-cmd', *(['--permanent'] if permanent else []), '--zone='+zone, rule])
    return result


def _ufw_rule_covers_tcp_port(to_part, port):
    cleaned = re.sub(r'\s+on\s+\S+$', '', to_part.strip())
    if '/udp' in cleaned.lower():
        return False
    if cleaned == 'Anywhere':
        return True
    port_num = int(port)
    if re.search(r'(?:^|\s)' + re.escape(str(port_num)) + r'(?:/tcp)?$', cleaned):
        return True
    range_match = re.search(r'(?:^|\s)(\d+):(\d+)(?:/tcp)?$', cleaned)
    if range_match:
        low, high = int(range_match.group(1)), int(range_match.group(2))
        return low <= port_num <= high
    return False


def _ufw_has_unblocked_ipv4_allow(status, port):
    port_str = str(port)
    allow_re = re.compile(r'^' + re.escape(port_str) + r'/tcp\s+ALLOW IN\s+Anywhere$')
    for line in status.splitlines():
        match = re.match(r'^\[\s*\d+\]\s+(.+?)(?:\s+#.*)?$', line)
        if not match:
            continue
        body = ' '.join(match.group(1).split())
        if '(v6)' in body:
            continue
        if allow_re.fullmatch(body):
            return True
        parsed = re.match(r'^(.+?)\s+(ALLOW|DENY|REJECT|LIMIT)\s+IN\s+(.+)$', body)
        if parsed and parsed.group(2) in ('DENY', 'REJECT') and _ufw_rule_covers_tcp_port(parsed.group(1), port_str):
            return False
    return False


def _firewalld_not_running(result):
    combined = ((result.stdout or '') + ' ' + (result.stderr or '')).lower()
    if result.returncode == 252 or 'not running' in combined:
        return True
    if result.returncode not in (0, 1):
        try:
            return run('firewall-cmd', '--state').returncode != 0
        except FileNotFoundError:
            return False
    return False


def change(rule, adding):
    if not isinstance(rule, (list, tuple)) or not rule:
        return 'skipped' if not adding else None
    if rule[0] == 'ufw':
        # Numbered output includes the exact comment we own; delete from the bottom
        # because rule indexes shift after each removal.
        try:
            status = checked('ufw', 'status', 'numbered')
        except FileNotFoundError:
            if not adding:
                return 'skipped'
            raise
        if not adding and re.match(r'^\s*Status:\s+inactive\b', status, re.I):
            # UFW hides rules while disabled; retain tracking so stale rules are not forgotten.
            return False
        marker = 'VW PANEL ' + rule[-1] + (' proxy' if 'on' in rule else ' public')
        destination = rule[rule.index('to') + 1] if 'on' in rule else ''
        entries = re.findall(r'^\[\s*(\d+)\]\s*(.*?)\s+#\s*'+re.escape(marker)+r'\s*$', status, re.M)
        if destination:
            target = f'{destination} {rule[-1]}/tcp on {rule[rule.index("on") + 1]}'
            entries = [(index, line) for index, line in entries if ' '.join(line.split()).startswith(target + ' ')]
        indexes = [index for index, _ in entries]
        if adding and not indexes:
            # Keep pre-existing broad IPv4 allows, including their comments, unless a
            # preceding DENY/REJECT rule overrides the port. The dedicated nftables
            # restriction still blocks external traffic.
            if 'on' not in rule and _ufw_has_unblocked_ipv4_allow(status, rule[-1]):
                return True
            result = run('ufw', 'insert', '1', 'allow', *rule[1:], 'comment', marker)
            if result.returncode:
                combined = (result.stdout or '') + (result.stderr or '')
                if 'invalid position' in combined.lower():
                    checked('ufw', 'allow', *rule[1:], 'comment', marker)
                else:
                    raise ValueError('无法更新本机防火墙中的面板端口规则。')
        elif not adding:
            for index in reversed(indexes):
                checked('ufw', '--force', 'delete', index)
        return True
    else:
        prefix, rich_rule = list(rule[:-1]), rule[-1]
        try:
            query = run(*prefix, '--query-rich-rule='+rich_rule)
        except FileNotFoundError:
            if not adding:
                return 'skipped'
            raise
        if not adding and _firewalld_not_running(query):
            if '--permanent' not in prefix:
                return True
            if shutil.which('firewall-offline-cmd'):
                offline = ['firewall-offline-cmd', *(arg for arg in prefix[1:] if arg != '--permanent')]
                off_query = run(*offline, '--query-rich-rule='+rich_rule)
                if off_query.returncode == 0:
                    checked(*offline, '--remove-rich-rule='+rich_rule)
                    return True
                if off_query.returncode == 1:
                    return True
            return False
        if query.returncode not in (0, 1):
            raise ValueError('无法更新本机防火墙中的面板端口规则。')
        exists = query.returncode == 0
        if exists != adding:
            checked(*prefix, ('--add-rich-rule=' if adding else '--remove-rich-rule=')+rich_rule)
        return True


def sync(state_dir, port=None, gateway=None, interface=None):
    path = state_dir / 'panel-firewall.json'
    previous = json.loads(path.read_text()) if path.exists() else []
    desired = rules(port, gateway, interface) if port is not None else []
    added, removed, retained = [], [], []
    try:
        for rule in desired:
            change(rule, True)
            if rule not in previous:
                added.append(rule)
        for rule in previous:
            if rule not in desired:
                outcome = change(rule, False)
                if outcome is False:
                    retained.append(rule)
                elif outcome != 'skipped':
                    removed.append(rule)
        tracked = desired + retained
        if tracked or path.exists():
            write_private(path, json.dumps(tracked))
    except (OSError, ValueError, subprocess.SubprocessError):
        for rule, adding in [(r, True) for r in removed] + [(r, False) for r in reversed(added)]:
            try:
                change(rule, adding)
            except (OSError, ValueError, subprocess.SubprocessError):
                pass
        raise
    return bool(desired)
