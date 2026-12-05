import json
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


if __name__ == '__main__':
    unittest.main()
