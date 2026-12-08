import json
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'web'))

import backup_result
import backup_targets
import compose_yaml
import managed_proxy
from manager import Manager, read_vars, text
import operations
import panel_access
import panel_domain
import proxy_environment
import server
import session_store
import storage_presets
import updater


class V085SecurityAndLogicTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.state = self.root / 'state'
        self.state.mkdir(mode=0o700)
        self.memory = self.root / 'memory.conf'
        self.manager = Manager(self.state, self.memory)
        self.deploy = self.root / 'deployment'
        p = patch.object(self.manager, '_check_host_ext_port', return_value=None)
        p.start()
        self.addCleanup(p.stop)

    def tearDown(self):
        if self.manager.logfile:
            self.manager.logfile.close()
        self.temp.cleanup()

    def test_p0_1_caddy_exclusive_check_rejects_import_and_non_vw_blocks(self):
        good_managed = (
            '# BEGIN VW_MANAGED vw.example.com\n'
            'vw.example.com {\n'
            '  reverse_proxy vaultwarden:80 {\n'
            '    header_up X-Real-IP {remote_host}\n'
            '  }\n'
            '}\n'
            '# END VW_MANAGED vw.example.com\n'
        )
        self.assertTrue(operations._is_exclusive_vw_caddyfile(good_managed))
        with_import = 'import sites/*.caddy\n' + good_managed
        self.assertFalse(operations._is_exclusive_vw_caddyfile(with_import))
        other_upstream = 'panel.example.com {\n  reverse_proxy 127.0.0.1:8787\n}\n'
        self.assertFalse(operations._is_exclusive_vw_caddyfile(other_upstream))
        two_sites = good_managed + '\nblog.example.com {\n  file_server\n}\n'
        self.assertFalse(operations._is_exclusive_vw_caddyfile(two_sites))

    def test_p0_2_default_caddyfile_sets_x_real_ip_and_renames_safely(self):
        data = dict(
            DOMAIN='https://vw.example.com',
            SERVER_ADMIN_EMAIL='admin@example.com',
            directory=str(self.deploy),
            mode='caddy',
            port='8080',
            network='caddy_default',
        )
        with patch('manager.ensure_caddy_available', return_value=None):
            self.manager.save('core', data)
        caddyfile = self.deploy / 'caddy' / 'Caddyfile'
        content = caddyfile.read_text()
        self.assertIn('header_up X-Real-IP {remote_host}', content)
        # Sibling .cn block listed BEFORE vw.example.com must not be mangled by prefix match
        sibling = (
            '# BEGIN VW_MANAGED vw.example.com.cn\n'
            'vw.example.com.cn {\n  reverse_proxy other:80\n}\n'
            '# END VW_MANAGED vw.example.com.cn\n\n'
        )
        caddyfile.write_text(sibling + content)
        self.manager.save('core', dict(data, DOMAIN='https://new.example.com'))
        updated = caddyfile.read_text()
        self.assertIn('# BEGIN VW_MANAGED vw.example.com.cn\nvw.example.com.cn {\n  reverse_proxy other:80\n}\n# END VW_MANAGED vw.example.com.cn', updated)
        self.assertIn('# BEGIN VW_MANAGED new.example.com\nnew.example.com {', updated)
        self.assertIn('header_up X-Real-IP {remote_host}', updated)

    def test_p1_2_managed_npm_binds_loopback_admin_port_and_omits_bootstrap_after_init(self):
        data = dict(
            DOMAIN='https://vw.example.com',
            SERVER_ADMIN_EMAIL='admin@example.com',
            directory=str(self.deploy),
            mode='npm',
            port='8080',
            network='nginx-proxy-manager_default',
            NPM_ADMIN_PORT=8181,
            NPM_ADMIN_PASSWORD='StrongPassword123!',
        )
        with patch('managed_proxy.ensure_proxy_ports', return_value=None):
            self.manager.save('core', data)
        compose = (self.deploy / 'npm' / 'docker-compose.yml').read_text()
        self.assertIn('127.0.0.1:8181:81', compose)
        self.assertIn('INITIAL_ADMIN_PASSWORD', compose)
        # Re-saving BEFORE first deploy (empty data/) still keeps bootstrap env
        self.manager.save('core', dict(data, NPM_ADMIN_PASSWORD=''))
        self.assertIn('INITIAL_ADMIN_PASSWORD', (self.deploy / 'npm' / 'docker-compose.yml').read_text())
        # Once data/ has initialized DB file, omit INITIAL_ADMIN_*
        (self.deploy / 'npm' / 'data' / 'database.sqlite').write_bytes(b'sqlite')
        self.manager.save('core', dict(data, NPM_ADMIN_PASSWORD='short8ch'))
        compose_after = (self.deploy / 'npm' / 'docker-compose.yml').read_text()
        self.assertNotIn('INITIAL_ADMIN_PASSWORD', compose_after)
        self.assertTrue((self.deploy / 'npm' / 'credentials.json.panel-backup').is_file())

    def test_p1_14_managed_nginx_dynamic_resolver_body_size_and_safe_redirect(self):
        conf = managed_proxy.https_nginx('vw.example.com')
        self.assertIn('resolver 127.0.0.11 valid=30s ipv6=off;', conf)
        self.assertIn('set $vw_upstream http://vaultwarden:80;', conf)
        self.assertIn('proxy_pass $vw_upstream;', conf)
        self.assertIn('client_max_body_size 525m;', conf)
        self.assertIn('return 301 https://vw.example.com$request_uri;', conf)
        self.assertNotIn('https://$host$request_uri', conf)

    def test_p1_6_p1_7_p1_8_bidirectional_domain_collision_and_strict_validation(self):
        panel_cfg = {'port': 8787, 'host': '0.0.0.0', 'origins': ['https://panel.example.com']}
        (self.state / 'panel.json').write_text(json.dumps(panel_cfg))
        base = dict(
            SERVER_ADMIN_EMAIL='admin@example.com',
            directory=str(self.deploy),
            mode='host_ext',
            port='8080',
            network='vaultwarden_net',
        )
        # Vault -> Panel collision
        with self.assertRaisesRegex(ValueError, '管理面板'):
            self.manager.save('core', dict(base, DOMAIN='https://PANEL.example.com.'))
        # Malformed / non-FQDN / IP / trailing-colon URLs rejected
        for bad in (
            'https://vault.example.com:',
            'https://@vault.example.com',
            'https://vault.example.com: 443',
            'https://vault.example.com:+443',
            'https://vault.example.com:4_4_3',
            'https://localhost',
            'https://1.2.3.4',
        ):
            with self.assertRaises(ValueError, msg=bad):
                self.manager.save('core', dict(base, DOMAIN=bad))
        # Valid save then Panel -> Vault collision + IP literal rejected in Application.domain()
        self.manager.save('core', dict(base, DOMAIN='https://Vault.Example.COM:443/'))
        self.assertEqual(read_vars(self.deploy / 'vaultwarden' / 'vaultwarden.env')['DOMAIN'], 'https://vault.example.com')
        app = server.Application(self.state)
        app.manager = self.manager
        with self.assertRaisesRegex(ValueError, '密码库'):
            app.domain('https://vault.example.com', manual=True)
        for bad_origin in ('https://1.2.3.4:8787', 'https://a..b', 'https://localhost', 'https://@panel2.example.com'):
            with self.assertRaises(ValueError, msg=bad_origin):
                app.domain(bad_origin, manual=True)

    def test_p1_5_protected_panel_blocks_non_loopback_direct_ip(self):
        panel_cfg = {
            'port': 8787,
            'host': '0.0.0.0',
            'origins': ['https://panel.example.com'],
            'panel_route': {'origin': 'https://panel.example.com', 'protected': True, 'proxy': 'npm', 'gateway': '172.18.0.1', 'interface': 'br-1', 'port': 8787},
        }
        (self.state / 'panel.json').write_text(json.dumps(panel_cfg))
        app = server.Application(self.state)
        app.manager = self.manager
        self.assertFalse(app.allowed_origin('http://203.0.113.10:8787'))
        self.assertFalse(app.allowed_origin('http://172.18.0.1:8787'))
        self.assertTrue(app.allowed_origin('http://127.0.0.1:8787'))
        self.assertTrue(app.allowed_origin('https://panel.example.com'))

    def test_p1_28_p1_31_p2_32_storage_presets_and_unicode_line_separators(self):
        # Local preset rejects unmounted path
        with self.assertRaises(ValueError):
            storage_presets.normalize('local', {'directory': '/mnt/backups'})
        ok_local = storage_presets.normalize('local', {'directory': '/vwp/backups/sub'})
        self.assertEqual(ok_local['directory'], '/vwp/backups/sub')
        # Metadata SSRF blocked; RFC1918 allowed
        with self.assertRaises(ValueError):
            storage_presets.normalize('s3', {'endpoint': 'http://169.254.169.254/latest', 'access_key_id': 'ak', 'secret_access_key': 'sk', 'bucket': 'bkt'})
        # SFTP malformed host blocked
        with self.assertRaises(ValueError):
            storage_presets.normalize('sftp', {'host': '-bad host;id', 'port': '22', 'user': 'u', 'pass': 'p', 'directory': '/bk'})
        # Unicode line separators rejected everywhere
        for sep in ('\u0085', '\u2028', '\u2029', '\x7f'):
            with self.assertRaises(ValueError):
                text(f'ok{sep}ADMIN_TOKEN=evil', '测试')
            with self.assertRaises(ValueError):
                storage_presets.normalize('local', {'directory': f'/vwp/backups/a{sep}'})
        # compose_yaml escapes C1 / DEL / line separators
        rendered = compose_yaml.scalar('a\x7fb\u2028c')
        self.assertNotIn('\x7f', rendered)
        self.assertNotIn('\u2028', rendered)

    def test_p1_35_corrupt_update_json_and_ntp_skew_and_const_eq(self):
        upd = self.state / 'update.json'
        u = updater.Updates(self.state)
        for raw in ('{bad', '[]', 'null', '{"state":"upgrading","started":"oops"}', '{"state":"upgrading","started":true}'):
            upd.write_text(raw)
            info = u.progress()
            self.assertEqual(info['state'], 'failed')
            self.assertFalse(u.busy())
        (self.state / 'credentials.json').write_text(json.dumps({'salt': 's', 'hash': 'h'}))
        store = session_store.SessionStore(self.state, ttl=3600)
        token, csrf = store.create()
        # Simulate 60s NTP backwards jump (created is 60s in the future)
        with patch('session_store.time.time', return_value=time.time() - 60):
            self.assertEqual(store.auth(token), csrf)
        # Non-ASCII CSRF comparison never raises TypeError
        self.assertFalse(server._const_eq('héllo\u00e9', 'expected'))

    def test_p2_14_proxy_env_tcp_ports_and_ufw_ipv4(self):
        self.assertEqual(proxy_environment.published_tcp_ports('0.0.0.0:443->443/udp'), set())
        self.assertEqual(proxy_environment.published_tcp_ports('0.0.0.0:80-82->80-82/tcp'), {80})
        self.assertEqual(proxy_environment.published_tcp_ports('0.0.0.0:80-82->80-82/tcp', target_ports=None), {80, 81, 82})
        ipv6_only = 'Status: active\n[ 1] 8787/tcp (v6) ALLOW IN Anywhere (v6)\n'
        self.assertFalse(panel_access._ufw_has_unblocked_ipv4_allow(ipv6_only, '8787'))
        ipv4_ok = 'Status: active\n[ 1] 8787/tcp ALLOW IN Anywhere\n'
        self.assertTrue(panel_access._ufw_has_unblocked_ipv4_allow(ipv4_ok, '8787'))
        ipv4_denied_first = 'Status: active\n[ 1] 8787/tcp DENY IN Anywhere\n[ 2] 8787/tcp ALLOW IN Anywhere\n'
        self.assertFalse(panel_access._ufw_has_unblocked_ipv4_allow(ipv4_denied_first, '8787'))


if __name__ == '__main__':
    unittest.main()
