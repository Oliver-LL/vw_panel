"""Keep retained archives outside the upstream image's disposable work directory."""
import configparser
import json
from pathlib import Path
import re

WORK='/bitwarden/backup'
STORE='/vwp/backups'

def retained_directory(value):
    if value==WORK or value.startswith(WORK+'/'):return STORE+value[len(WORK):]
    return value

def _split_yaml_comment(line):
    in_single=False;in_double=False
    for idx,ch in enumerate(line):
        if ch=="'" and not in_double:in_single=not in_single
        elif ch=='"' and not in_single:in_double=not in_double
        elif ch=='#' and not in_single and not in_double and (idx==0 or line[idx-1].isspace()):
            return line[:idx],line[idx:]
    return line,''

def _rewrite_compose_mounts(original):
    revised_lines=[]
    for line in original.split('\n'):
        code,comment=_split_yaml_comment(line)
        if not code.strip():
            revised_lines.append(line);continue
        updated=re.sub(r'(?<=:)/bitwarden/backup(?=[:\"\x27\s]|$)',STORE,code)
        if WORK in updated:
            raise ValueError('备份使用了自定义临时目录挂载，请将持久目录改挂载到 /vwp/backups，再重启并应用备份服务。')
        revised_lines.append(updated+comment)
    return '\n'.join(revised_lines)

def _migrate_env_targets(env_text,env,local):
    from backup_targets import SENTINEL
    from manager import format_env_value
    raw_pairs=[]
    for index in range(20):
        suffix='' if index==0 else '_'+str(index)
        rname=env.get('RCLONE_REMOTE_NAME'+suffix)
        if not rname:break
        rdir=env.get('RCLONE_REMOTE_DIR'+suffix,'')
        raw_pairs.append((rname,rdir))
    if not raw_pairs or any(rname==SENTINEL for rname,_ in raw_pairs):
        return None
    migrated=[]
    seen=set()
    for rname,rdir in raw_pairs:
        new_dir=retained_directory(rdir) if rname in local else rdir
        key=(rname,new_dir)
        if key in seen:continue
        seen.add(key);migrated.append(key)
    if migrated==raw_pairs:return None
    raw_lines=env_text.split('\n')
    if raw_lines and raw_lines[-1]=='':raw_lines.pop()
    lines=[line.rstrip('\r') for line in raw_lines if not re.fullmatch(r'RCLONE_REMOTE_(NAME|DIR)(_[0-9]+)?',line.rstrip('\r').split('=',1)[0])]
    for index,(rname,rdir) in enumerate(migrated):
        suffix='' if index==0 else '_'+str(index)
        lines.append('RCLONE_REMOTE_NAME'+suffix+'='+format_env_value(rname))
        lines.append('RCLONE_REMOTE_DIR'+suffix+'='+format_env_value(rdir))
    return '\n'.join(lines)+'\n'

def prepare_storage(manager):
    from manager import read_vars,write_private
    _,folder=manager.paths();compose=folder/'docker-compose.yml'
    if not compose.exists():return
    original=compose.read_text()
    # Only change a short volume's container destination, preserving source paths, comments and other settings.
    revised=_rewrite_compose_mounts(original)
    env_file=folder/'backup.env';meta_file=folder/'panel-targets.json'
    parser=configparser.ConfigParser(interpolation=None)
    try:parser.read(folder/'vw-backup-config/rclone/rclone.conf')
    except (configparser.Error,UnicodeDecodeError):raise ValueError('rclone.conf 格式损坏，请检查配置文件。') from None
    local={name for name in parser.sections() if parser[name].get('type','').lower()=='local'}
    env_original=env_file.read_text() if env_file.exists() else ''
    env_revised=_migrate_env_targets(env_original,read_vars(env_file),local) if env_file.exists() else None
    meta=None;meta_changed=False
    if meta_file.exists():
        try:loaded=json.loads(meta_file.read_text())
        except (OSError,ValueError):loaded=None
        if isinstance(loaded,dict):
            meta=loaded
            if isinstance(meta.get('targets'),list):
                dedup_targets=[];seen_targets={}
                for row in meta['targets']:
                    if not isinstance(row,dict):
                        dedup_targets.append(row);continue
                    updated_row=dict(row);rname=updated_row.get('name');rdir=updated_row.get('directory')
                    if rname in local and isinstance(rdir,str):
                        new_dir=retained_directory(rdir)
                        if new_dir!=rdir:updated_row['directory']=new_dir;meta_changed=True
                    if isinstance(rname,str) and isinstance(updated_row.get('directory'),str):
                        key=(rname,updated_row['directory'])
                        if key in seen_targets:
                            meta_changed=True
                            prev=dedup_targets[seen_targets[key]]
                            if updated_row.get('enabled') is True and not prev.get('enabled'):
                                dedup_targets[seen_targets[key]]=dict(prev,enabled=True)
                            continue
                        seen_targets[key]=len(dedup_targets)
                    dedup_targets.append(updated_row)
                meta['targets']=dedup_targets
            if isinstance(meta.get('active'),list):
                dedup_active=[];seen_active=set()
                for row in meta['active']:
                    if not isinstance(row,dict):
                        dedup_active.append(row);continue
                    updated_row=dict(row);rname=updated_row.get('name');rdir=updated_row.get('directory')
                    if rname in local and isinstance(rdir,str):
                        new_dir=retained_directory(rdir)
                        if new_dir!=rdir:updated_row['directory']=new_dir;meta_changed=True
                    if isinstance(rname,str) and isinstance(updated_row.get('directory'),str):
                        key=(rname,updated_row['directory'])
                        if key in seen_active:meta_changed=True;continue
                        seen_active.add(key)
                    dedup_active.append(updated_row)
                meta['active']=dedup_active
    if revised==original and env_revised is None and not meta_changed:
        return
    paths=[compose,env_file,meta_file];snapshots={p:p.read_bytes() if p.exists() else None for p in paths}
    try:
        if revised!=original:
            write_private(compose.with_name('docker-compose.yml.panel-backup'),original)
            write_private(compose,revised)
        if env_revised is not None:
            write_private(env_file.with_name('backup.env.panel-backup'),env_original)
            write_private(env_file,env_revised)
        if meta is not None and meta_changed:
            write_private(meta_file,json.dumps(meta,ensure_ascii=False)+'\n')
    except Exception:
        for path,old in snapshots.items():
            if old is None:path.unlink(missing_ok=True)
            else:write_private(path,old.decode())
        raise

def run_now(manager):
    from backup_targets import active_from_env
    _,folder=manager.paths()
    raw=manager._command(['docker','inspect','--format','{"env":{{json .Config.Env}},"mounts":{{json .Mounts}}}','vaultwarden-backup'],secret=True)
    try:
        runtime=json.loads(raw)
        mounts=runtime['mounts'];values=runtime['env']
        if not isinstance(mounts,list) or not isinstance(values,list):raise ValueError()
        env=dict(item.split('=',1) for item in values if isinstance(item,str) and '=' in item)
    except (ValueError,KeyError,TypeError):raise ValueError('无法确认备份服务实际使用的目录，请刷新服务状态后重试。')
    if any(isinstance(row,dict) and (row.get('Destination')==WORK or str(row.get('Destination','')).startswith(WORK+'/')) for row in mounts):
        raise ValueError('备份服务仍将本机文件挂载在临时清理目录。请到备份设置点击“重启并应用”修复后再备份；已有文件保留。')
    targets=active_from_env(env)
    if not targets:
        raise ValueError('备份容器尚未加载启用中的目标，请先重启/应用备份配置后再立即备份。')
    parser=configparser.ConfigParser(interpolation=None)
    try:parser.read(folder/'vw-backup-config/rclone/rclone.conf')
    except (configparser.Error,UnicodeDecodeError):raise ValueError('rclone.conf 格式损坏，请检查配置文件。') from None
    destinations=[]
    for target in targets:
        local=target['name'] in parser and parser[target['name']].get('type','').lower()=='local'
        directory=target['directory']
        if local and retained_directory(directory)!=directory:
            raise ValueError('本地目标仍指向临时清理目录，请在备份设置重启并应用后再备份。')
        destinations.append(dict(target,local=local))
    before={row['name']:(row['size'],row['modified']) for row in manager.files()}
    manager._command(['docker','exec','vaultwarden-backup','/app/backup.sh'])
    after=manager.files()
    added=[row['name'] for row in after if before.get(row['name'])!=(row['size'],row['modified'])]
    manager.job['result']={'backup_result':{'destinations':destinations,'local_files':added,'local_total':len(after)}}
    for target in destinations:manager.emit('本次备份目标：'+target['name']+' · '+target['directory'])
    manager.emit('本机列表新增或更新 %s 个文件；远程文件请从对应存储浏览。'%len(added))
