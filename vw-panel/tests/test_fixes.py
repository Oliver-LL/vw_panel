import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'web'))
from manager import Manager, format_env_value, read_vars, update_vars
import server


class BackendRegressionFixesTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.manager = Manager(self.root / 'state', self.root / 'memory.conf')
        port_patch = patch.object(self.manager, '_check_host_ext_port', return_value=None)
        port_patch.start()
        self.addCleanup(port_patch.stop)
        self.deploy = self.root / 'deployment'
        self.data = dict(
            DOMAIN='https://vault.example.com',
            SERVER_ADMIN_EMAIL='admin@example.com',
            directory=str(self.deploy),
            mode='host_ext',
            port='8080',
            network='vaultwarden_net',
            SIGNUPS_ALLOWED=True,
            INVITATIONS_ALLOWED=True,
            SENDS_ALLOWED=False,
        )

    def tearDown(self):
        if self.manager.logfile:
            self.manager.logfile.close()
        self.temp.cleanup()

    def test_env_formatting_uses_compose_safe_double_quotes_for_quotes_and_backslashes(self):
        env = self.root / 'test.env'
        # Plain values keep single quotes for legacy shell compatibility and verbatim '$'
        self.assertEqual(format_env_value('false'), "'false'")
        self.assertEqual(format_env_value('$argon2id$v=19$m=65536'), "'$argon2id$v=19$m=65536'")
        # Values with single quotes or backslashes use double quotes so Docker Compose env_file parses them accurately
        tricky = "-S smtp-use-starttls -S smtp-auth-password='abc$123\\xyz\"q'"
        formatted = format_env_value(tricky)
        self.assertTrue(formatted.startswith('"') and formatted.endswith('"'))
        update_vars(env, {'PLAIN': 'false', 'TOKEN': '$argon2id$abc', 'MAIL_SMTP_VARIABLES': tricky})
        parsed = read_vars(env)
        self.assertEqual(parsed['PLAIN'], 'false')
        self.assertEqual(parsed['TOKEN'], '$argon2id$abc')
        self.assertEqual(parsed['MAIL_SMTP_VARIABLES'], tricky)

    def test_read_vars_preserves_legacy_single_quoted_escapes(self):
        env = self.root / 'legacy.env'
        env.write_text("OLD='a\\'b\\\\c'\n")
        self.assertEqual(read_vars(env)['OLD'], "a'b\\c")

    def test_backup_notification_security_none_roundtrips(self):
        self.manager.save('core', self.data)
        self.manager.save('backup', {
            'CRON': '0 3 * * *',
            'TIMEZONE': 'Asia/Shanghai',
            'BACKUP_KEEP_DAYS': 30,
            'ZIP_PASSWORD': 'BackupPassword123!',
        })
        self.manager.save('notifications', {
            'MAIL_SMTP_ENABLE': True,
            'MAIL_TO': 'to@example.com',
            'from': 'from@example.com',
            'host': 'smtp.example.com',
            'port': 25,
            'security': 'none',
            'user': 'user',
            'password': "pass'with$quote",
            'MAIL_WHEN_SUCCESS': False,
            'MAIL_WHEN_FAILURE': True,
            'MAIL_FORCE_THREAD': False,
        })
        smtp = self.manager.extended_config()['notification_smtp']
        self.assertEqual(smtp['security'], 'none')
        self.assertEqual(smtp['port'], 25)
        self.assertTrue(smtp['password_set'])

    def test_origin_and_host_normalization_handles_case_and_default_ports(self):
        self.assertEqual(server.valid_origin('HTTPS://Panel.Example.Com:443/'), 'https://panel.example.com')
        self.assertEqual(server.valid_origin('http://LocalHost:80'), 'http://localhost')
        self.assertEqual(server.normalize_host('Panel.Example.Com:443', 'https'), 'panel.example.com')

        state = self.root / 'panel_state'
        state.mkdir()
        server.atomic_json(state / 'panel.json', {'host': '0.0.0.0', 'port': 8787, 'origins': ['https://panel.example.com']})
        server.atomic_json(state / 'credentials.json', {'salt': '00' * 16, 'hash': '00' * 32})
        app = server.Application(state)
        self.assertTrue(app.allowed_origin('https://Panel.Example.Com:443'))
        self.assertTrue(app.allowed_host('Panel.Example.Com:443'))
        self.assertFalse(app.allowed_origin('https://evil.example.com'))

    def test_read_logs_does_not_touch_task_state_and_redacts_secrets(self):
        self.manager.save('core', self.data)
        update_vars(self.deploy / 'vaultwarden/vaultwarden.env', {'SMTP_PASSWORD': 'SuperSecretSmtpValue'})
        self.manager.job = {'id': 'keep-me', 'state': 'success', 'title': '部署', 'output': 'deploy ok', 'error': ''}
        fake = SimpleNamespace(returncode=0, stdout='line1 SuperSecretSmtpValue ok\n', stderr='')
        with patch('operations.subprocess.run', return_value=fake):
            result = self.manager.read_logs('logs')
        self.assertNotIn('SuperSecretSmtpValue', result['output'])
        self.assertIn('[已隐藏]', result['output'])
        self.assertEqual(self.manager.job['id'], 'keep-me')

    def test_ui_links_and_web_script_repo_consistency(self):
        html = (ROOT / 'web/static/index.html').read_text()
        self.assertIn('https://github.com/Oliver-LL/vw_panel/blob/main/vw-panel/CHANGELOG.md', html)
        self.assertNotIn('Oliver-LL/vw_web', html)
        self.assertIn('id="mobile-logout"', html)
        self.assertIn('id="backup-cron-preset"', html)
        self.assertIn('data-page="cleanup"', html)
        web_sh = (ROOT / 'vw_web.sh').read_text()
        self.assertIn('Oliver-LL/vw_panel/main/vw-panel/vw_original.sh', web_sh)

    def test_streaming_command_writes_redacted_output_incrementally(self):
        self.manager.save('core', self.data)
        update_vars(self.deploy / 'vaultwarden/vaultwarden.env', {'SMTP_PASSWORD': 'StreamSecret999'})
        with tempfile.NamedTemporaryFile(mode='w+b', dir=self.root) as log:
            self.manager.logfile = log
            raw = self.manager._command([sys.executable, '-c', 'print("hello StreamSecret999"); print("done")'])
            self.manager.logfile = None
            log.seek(0)
            written = log.read().decode()
        self.assertNotIn('StreamSecret999', raw)
        self.assertIn('[已隐藏]', raw)
        self.assertIn('done', written)
        self.assertNotIn('StreamSecret999', written)

    def test_local_backup_file_delete_is_bounded_and_confirmed(self):
        self.manager.save('core', self.data)
        self.manager.save('backup', {
            'CRON': '0 3 * * *',
            'TIMEZONE': 'Asia/Shanghai',
            'BACKUP_KEEP_DAYS': 30,
            'ZIP_PASSWORD': 'BackupPassword123!',
        })
        backups = self.deploy / 'vaultwarden-backup/backups'
        archive = backups / 'uploaded' / 'sample.zip'
        archive.parent.mkdir(parents=True, exist_ok=True)
        archive.write_bytes(b'zipdata')
        with self.assertRaises(ValueError):
            self.manager.start('backup-file-delete', {'file': 'uploaded/sample.zip', 'confirmation': 'NO'})
        with self.assertRaises(ValueError):
            self.manager.start('backup-file-delete', {'file': '../backup.env', 'confirmation': 'DELETE'})
        self.manager.start('backup-file-delete', {'file': 'uploaded/sample.zip', 'confirmation': 'DELETE'})
        import time
        deadline = time.monotonic() + 5
        while self.manager.task()['state'] == 'running' and time.monotonic() < deadline:
            time.sleep(0.02)
        self.assertEqual(self.manager.task()['state'], 'success')
        self.assertFalse(archive.exists())

    def test_upgrade_backup_does_not_start_paused_or_disabled_service(self):
        self.manager.save('core', self.data)
        self.manager.save('backup', {
            'CRON': '0 3 * * *',
            'TIMEZONE': 'Asia/Shanghai',
            'BACKUP_KEEP_DAYS': 30,
            'ZIP_PASSWORD': 'BackupPassword123!',
        })
        calls = []
        with patch.object(self.manager, '_command', side_effect=lambda args, **kw: calls.append(args) or ''), \
             patch('backup_targets.running', return_value=False):
            self.manager.start('upgrade-backup', {'confirmed': True})
            import time
            deadline = time.monotonic() + 5
            while self.manager.task()['state'] == 'running' and time.monotonic() < deadline:
                time.sleep(0.02)
        self.assertEqual(self.manager.task()['state'], 'success')
        self.assertTrue(any('pull' in c for c in calls))
        self.assertFalse(any('up' in c for c in calls))

    def test_remove_domain_protects_active_and_panel_route_origins(self):
        state = self.root / 'panel_state_rm'
        state.mkdir()
        server.atomic_json(state / 'panel.json', {
            'host': '0.0.0.0',
            'port': 8787,
            'origins': ['https://active.example.com', 'https://old.example.com', 'https://route.example.com'],
            'preferred_origin': 'https://old.example.com',
            'panel_route': {'origin': 'https://route.example.com', 'proxy': 'npm', 'protected': True},
        })
        server.atomic_json(state / 'credentials.json', {'salt': '00' * 16, 'hash': '00' * 32})
        app = server.Application(state)
        with self.assertRaises(ValueError):
            app.remove_domain('https://active.example.com', current_origin='https://active.example.com')
        with self.assertRaises(ValueError):
            app.remove_domain('https://route.example.com', current_origin='https://active.example.com')
        remaining = app.remove_domain('https://old.example.com', current_origin='https://active.example.com')
        self.assertEqual(remaining, ['https://active.example.com', 'https://route.example.com'])
        self.assertNotIn('preferred_origin', app.config)

    def test_unified_edition_web_and_bash_bidirectional_compatibility(self):
        import re as _re
        import subprocess as _sub
        web_sh = (ROOT / 'vw_web.sh').read_text()

        # 1. Manager writes Caddyfile with VW_MANAGED markers recognized by vw_web.sh
        with patch('manager.ensure_caddy_available'):
            self.manager.save('core', {**self.data, 'mode': 'caddy'})
        caddy_file = self.deploy / 'caddy/Caddyfile'
        caddy_text = caddy_file.read_text()
        self.assertIn('# BEGIN VW_MANAGED vault.example.com', caddy_text)
        self.assertIn('# END VW_MANAGED vault.example.com', caddy_text)

        # 2. Manager --set-env and read_vars round-trip ADMIN_TOKEN and secrets cleanly
        env_file = self.deploy / 'vaultwarden/vaultwarden.env'
        argon2_hash = '$argon2id$v=19$m=65536,t=3,p=4$saltsalt$hashhash'
        _sub.run(
            [sys.executable, str(ROOT / 'web/manager.py'), '--set-env', str(env_file), 'ADMIN_TOKEN'],
            env={**os.environ, 'VW_ENV_VAL': argon2_hash},
            check=True,
        )
        self.assertEqual(read_vars(env_file)['ADMIN_TOKEN'], argon2_hash)

        # 3. vw_web.sh recognizes both single-$ (web) and double-$$ (legacy) Argon2 tokens
        fn_block = '\n'.join(
            _re.search(pattern, web_sh, _re.S | _re.M).group()
            for pattern in (
                r'^is_argon2_token\(\) \{.*?^\}',
                r'^vw_caddy_block_begin\(\) \{.*?^\}',
                r'^caddy_manages_domain\(\) \{.*?^\}',
            )
        )
        check_script = self.root / 'check_compat.sh'
        check_script.write_text(
            fn_block
            + f"\nis_argon2_token '{argon2_hash}' || exit 11\n"
            + "is_argon2_token '$$argon2id$$v=19$$abc' || exit 12\n"
            + 'is_argon2_token "plaintext123" && exit 13\n'
            + f'CADDY_DIR="{self.deploy / "caddy"}"\n'
            + 'caddy_manages_domain "vault.example.com" || exit 14\n'
        )
        res = _sub.run(['bash', str(check_script)], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)

        # 4. Sentinel disabled targets in backup.env are filtered out by vw_web.sh
        backup_env = self.deploy / 'vaultwarden-backup/backup.env'
        backup_env.parent.mkdir(parents=True, exist_ok=True)
        update_vars(backup_env, {
            'RCLONE_REMOTE_NAME': '__vwp_disabled_targets__',
            'RCLONE_REMOTE_DIR': '/',
            'VW_PANEL_TARGETS_DISABLED': 'true',
        })
        get_fn = _re.search(r'^get_env_var\(\) \{.*?^\}', web_sh, _re.S | _re.M).group()
        list_fn = _re.search(r'^list_backup_remote_targets\(\) \{.*?^\}', web_sh, _re.S | _re.M).group()
        sentinel_dir = self.root / 'sentinel_check'
        sentinel_dir.mkdir()
        (sentinel_dir / 'web').symlink_to(ROOT / 'web', target_is_directory=True)
        sentinel_sh = sentinel_dir / 'check_sentinel.sh'
        sentinel_sh.write_text(
            get_fn + '\n' + list_fn + f'\n_BACKUP_ENV_FILE="{backup_env}"\nlist_backup_remote_targets\n'
        )
        res = _sub.run(['bash', str(sentinel_sh)], capture_output=True, text=True, check=True)
        self.assertEqual(res.stdout.strip(), '')

    def test_three_editions_are_cleanly_separated(self):
        import subprocess as _sub
        cli = (ROOT / 'panel-cli.sh').read_text()
        header = (ROOT / 'installer-header.sh').read_text()
        self.assertIn('vw_web.sh', cli)
        self.assertNotIn('exec bash "$panel_root/current/vw_original.sh"', cli)
        self.assertIn('installed_edition', header)
        self.assertNotIn('--original', header)
        for installer_name in ('install-vw-web.sh', 'install-vw-web-only.sh'):
            installer = ROOT / installer_name
            res = _sub.run(['bash', str(installer), '--original'], capture_output=True, text=True)
            self.assertNotEqual(res.returncode, 0)

    def test_v0749_dotenv_dollar_escape_and_empty_path_safety(self):
        # Empty path returns {} instead of raising IsADirectoryError
        self.assertEqual(read_vars(Path('')), {})
        # Double-quoted values escape '$' so Docker Compose never interpolates variables
        sample = "-S smtp-auth-password='abc$def${bar}\\end\"q'"
        formatted = format_env_value(sample)
        self.assertTrue(formatted.startswith('"') and formatted.endswith('"'))
        self.assertIn('\\$def', formatted)
        self.assertIn('\\${bar}', formatted)
        env = self.root / 'dollar.env'
        update_vars(env, {'MAIL_SMTP_VARIABLES': sample, 'PLAIN_DOLLAR': '$argon2id$v=19'})
        parsed = read_vars(env)
        self.assertEqual(parsed['MAIL_SMTP_VARIABLES'], sample)
        self.assertEqual(parsed['PLAIN_DOLLAR'], '$argon2id$v=19')

    def test_v0749_caddyfile_update_preserves_inode_and_nginx_webroot_mode(self):
        with patch('manager.ensure_caddy_available'):
            self.manager.save('core', {**self.data, 'mode': 'caddy'})
        caddy = self.deploy / 'caddy/Caddyfile'
        inode_before = caddy.stat().st_ino
        self.manager.save('core', {**self.data, 'mode': 'caddy', 'DOMAIN': 'https://vault2.example.com'})
        self.assertEqual(caddy.stat().st_ino, inode_before)
        self.assertIn('vault2.example.com', caddy.read_text())

        # Managed nginx webroot must be world-traversable (0o755) for UID 101 worker
        mgr2 = Manager(self.root / 'state2', self.root / 'memory2.conf')
        plan = mgr2.prepare_proxy('nginx', self.root / 'deploy2', 'vault.example.com', 'nginx_default', 'a@example.com', {})
        old_umask = os.umask(0o077)
        try:
            mgr2.write_proxy_plan(plan)
        finally:
            os.umask(old_umask)
        webroot_mode = (self.root / 'deploy2/nginx/webroot').stat().st_mode & 0o777
        self.assertEqual(webroot_mode, 0o755)

    def test_v0749_streaming_command_timeout_and_non_utf8_read_logs(self):
        # Streaming Popen must honor timeout even when child writes nothing (no newline)
        with tempfile.NamedTemporaryFile(mode='w+b', dir=self.root) as log:
            self.manager.logfile = log
            real_monotonic = __import__('time').monotonic
            start = real_monotonic()
            with patch('manager.time.monotonic', side_effect=lambda: start + (905 if real_monotonic() - start > 0.15 else 0)):
                with self.assertRaises(ValueError) as ctx:
                    self.manager._command([sys.executable, '-c', 'import time; time.sleep(10)'])
            self.manager.logfile = None
        self.assertIn('超时', str(ctx.exception))

        # read_logs replaces raw non-UTF-8 bytes instead of crashing with UnicodeDecodeError
        fake = SimpleNamespace(returncode=0, stdout=b'ok\xff\xfeend\n', stderr=b'')
        with patch('operations.subprocess.run', return_value=fake):
            result = self.manager.read_logs('logs')
        self.assertIn('ok', result['output'])
        self.assertIn('end', result['output'])

    def test_v0749_sso_client_id_text_and_index_version_sync(self):
        import re as _re
        catalog = json.loads((ROOT / 'web/env_catalog.json').read_text())
        sso = next(item for item in catalog['core'] if item.get('key') == 'SSO_CLIENT_ID')
        self.assertEqual(sso['type'], 'text')

        build_src = (ROOT / 'build.py').read_text()
        ver = _re.search(r"VERSION\s*=\s*'([0-9]+\.[0-9]+\.[0-9]+)'", build_src).group(1)
        html = (ROOT / 'web/static/index.html').read_text()
        found = _re.findall(r'(?:[?&]v=|id="panel-version">|id="popover-current">v|· v)([0-9]+\.[0-9]+\.[0-9]+)', html)
        self.assertTrue(len(found) >= 5, found)
        self.assertEqual(set(found), {ver})

    def test_v0749_vw_web_get_env_empty_file_and_admin_token_length(self):
        import re as _re
        import subprocess as _sub
        web_sh = (ROOT / 'vw_web.sh').read_text()
        get_fn = _re.search(r'^get_env_var\(\) \{.*?^\}', web_sh, _re.S | _re.M).group()
        probe_dir = self.root / 'env_probe'
        probe_dir.mkdir()
        (probe_dir / 'web').symlink_to(ROOT / 'web', target_is_directory=True)
        sh = probe_dir / 'probe.sh'
        sh.write_text(get_fn + '\nget_env_var "" DOMAIN\n')
        res = _sub.run(['bash', str(sh)], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual(res.stdout, '')
        self.assertEqual(res.stderr, '')

        # admin-token rejects >= 128 UTF-8 byte passwords clearly
        with self.assertRaises(ValueError) as ctx:
            self.manager.start('admin-token', {'password': 'a' * 128})
        self.assertIn('127', str(ctx.exception))

    def test_v0749_client_ip_trusts_npm_source_ip_and_updater_catches_http_exception(self):
        import http.client
        import updater
        state = self.root / 'panel_state_ip'
        state.mkdir()
        server.atomic_json(state / 'panel.json', {
            'host': '0.0.0.0', 'port': 8787, 'origins': ['https://p.example.com'],
            'panel_route': {'origin': 'https://p.example.com', 'proxy': 'npm', 'gateway': '172.18.0.1', 'source_ip': '172.18.0.2', 'protected': True},
        })
        server.atomic_json(state / 'credentials.json', {'salt': '00' * 16, 'hash': '00' * 32})
        app = server.Application(state)
        handler = server.Handler.__new__(server.Handler)
        handler.server = SimpleNamespace(app=app)
        handler.client_address = ('172.18.0.2', 54321)
        handler.headers = {'X-Forwarded-For': '203.0.113.9, 172.18.0.2'}
        self.assertEqual(handler.client_ip(), '203.0.113.9')

        # Updater check catches IncompleteRead without raising
        u = updater.Updates(state, ROOT)
        with patch('updater.fetch', side_effect=http.client.IncompleteRead(b'part')):
            checked = u.check(force=True)
        self.assertTrue(checked['error'])
        self.assertIsNone(checked['latest'])

    def test_v0749_ufw_insert_fallback_and_upgrade_backup_keeps_pending_when_paused(self):
        import panel_access
        calls = []

        def fake_run(*cmd):
            calls.append(list(cmd))
            if 'status' in cmd:
                return SimpleNamespace(returncode=0, stdout='Status: active\n', stderr='')
            if 'insert' in cmd:
                return SimpleNamespace(returncode=1, stdout='', stderr="ERROR: Invalid position '1'")
            return SimpleNamespace(returncode=0, stdout='', stderr='')

        with patch('panel_access.run', side_effect=fake_run):
            panel_access.change(('ufw', 'proto', 'tcp', 'from', 'any', 'to', 'any', 'port', '8787'), True)
        self.assertTrue(any('insert' in c for c in calls))
        self.assertTrue(any(c[:2] == ['ufw', 'allow'] for c in calls))

        # upgrade-backup while backup container stopped must NOT mark backup applied
        self.manager.save('core', self.data)
        self.manager.save('backup', {
            'CRON': '0 3 * * *', 'TIMEZONE': 'Asia/Shanghai',
            'BACKUP_KEEP_DAYS': 30, 'ZIP_PASSWORD': 'BackupPassword123!',
        })
        self.assertEqual(self.manager.application_state()['backup'], 'pending')
        with patch.object(self.manager, '_command', return_value=''), \
             patch('backup_targets.running', return_value=False):
            self.manager.start('upgrade-backup', {'confirmed': True})
            import time
            deadline = time.monotonic() + 5
            while self.manager.task()['state'] == 'running' and time.monotonic() < deadline:
                time.sleep(0.02)
        self.assertEqual(self.manager.task()['state'], 'success')
        self.assertEqual(self.manager.application_state()['backup'], 'pending')


if __name__ == '__main__':
    unittest.main()
