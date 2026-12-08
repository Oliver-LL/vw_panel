"""Configure one Vaultwarden route on an existing, locally detected NPM."""
import ipaddress
import json
import re
from urllib.parse import urlsplit
from pathlib import Path
from managed_proxy import ManagedProxyMixin, NPMAPIError

class ExistingNPM(ManagedProxyMixin):
    def __init__(self, manager, data):
        from manager import read_vars
        from proxy_environment import detect_environment
        self.manager=manager
        memory=read_vars(manager.memory)
        app,_=manager.paths()
        domain_url=urlsplit(read_vars(app/'vaultwarden.env').get('DOMAIN',''))
        self.domain=(domain_url.hostname or '').rstrip('.').lower()
        if memory.get('PROXY_MODE')!='docker_ext' or (memory.get('PANEL_PROXY_KIND') and memory.get('PANEL_PROXY_DETACHED')!='true') or not self.domain:
            raise ValueError('请先保存使用现有容器反代的密码库配置。')
        if manager.application_state().get('core')=='pending':raise ValueError('请先应用主服务配置，再创建 NPM 站点。')
        self.target=data['target'];network=memory.get('DOCKER_NET','')
        self.replace=bool(data.get('replace',False))
        if not re.fullmatch(r'[a-f0-9]{12,64}',self.target):raise ValueError('请选择有效的 NPM 实例。')
        if domain_url.port not in (None,443):raise ValueError('自动配置现有 NPM 使用 HTTPS 443，请使用不带自定义端口的地址。')
        choices=detect_environment().get('proxies',[])
        saved_target=memory.get('PANEL_PROXY_TARGET','')
        saved_name=memory.get('PANEL_PROXY_NAME','')
        same_net_npms=[p for p in choices if p.get('kind')=='Nginx Proxy Manager' and p.get('running') and network in p.get('networks',[])]
        choice=next((p for p in same_net_npms if p.get('id')==self.target),None)
        self._rebind_target=False
        if saved_target and self.target!=saved_target:
            if any(p.get('id')==saved_target and p.get('running') for p in choices):
                raise ValueError('所选 NPM 与已保存的反代不一致，请重新检测。')
            if not choice:raise ValueError('未找到所选 NPM 或共享网络已变化，请重新检测。')
            if saved_name and choice.get('name')!=saved_name and any(p.get('name')==saved_name for p in same_net_npms):
                raise ValueError('所选 NPM 与已保存的反代不一致，请重新检测。')
            self._rebind_target=True
        elif not choice and saved_target and self.target==saved_target and not any(p.get('id')==saved_target for p in choices):
            name_matches=[p for p in same_net_npms if saved_name and p.get('name')==saved_name]
            resolved=name_matches[0] if len(name_matches)==1 else (same_net_npms[0] if not saved_name and len(same_net_npms)==1 else None)
            if resolved:
                choice=resolved;self.target=resolved['id'];self._rebind_target=True
        if not choice:raise ValueError('未找到所选 NPM 或共享网络已变化，请重新检测。')
        self.proxy_name=choice.get('name','') if isinstance(choice.get('name'),str) else ''
        self._saved_target=saved_target;self._saved_name=saved_name
        # Inspect only network metadata; never read the NPM environment or mounted secrets.
        drivers=choice.get('network_drivers')
        if isinstance(drivers,dict) and network in drivers:
            is_bridge=drivers[network]=='bridge'
        else:
            is_bridge=True
            try:
                raw_driver=manager._command(['docker','network','inspect','--format','{{json .Driver}}',network],secret=True)
                parsed_driver=json.loads(raw_driver)
                if isinstance(parsed_driver,str):is_bridge=parsed_driver=='bridge'
            except (ValueError,TypeError,OSError):
                pass
        self.base=None
        if is_bridge:
            raw=manager._command(['docker','inspect','--format','{{json .NetworkSettings.Networks}}',self.target],secret=True)
            try:
                address=json.loads(raw)[network]['IPAddress']
                ip=ipaddress.ip_address(address)
                if ip.version==4 and ip.is_private and not (ip.is_loopback or ip.is_unspecified or ip.is_link_local):
                    self.base='http://%s:81/api/'%ip
            except (ValueError,KeyError,TypeError):
                pass
        if self.base is None:
            admin_port=choice.get('admin_port')
            if choice.get('admin_local') and type(admin_port) is int and 1<=admin_port<=65535:
                loopback='[::1]' if choice.get('admin_bind')=='::1' else '127.0.0.1'
                self.base='http://%s:%s/api/'%(loopback,admin_port)
            elif not is_bridge:
                raise ValueError('所选网络（%s）不是本机 bridge 网络，且 NPM 管理端口未仅绑定回环地址，无法安全直连 NPM API。'%network)
            else:
                raise ValueError('无法获取 NPM 的本机 Docker 网络地址。')
        if manager._command(['docker','inspect','--format','{{.State.Running}}','vaultwarden']).strip()!='true':
            raise ValueError('请先启用密码库主服务，再创建 NPM 站点。')
        try:
            main_networks=json.loads(manager._command(['docker','inspect','--format','{{json .NetworkSettings.Networks}}','vaultwarden'],secret=True))
            if not isinstance(main_networks,dict) or network not in main_networks:raise ValueError()
        except (ValueError,TypeError):raise ValueError('密码库尚未接入所选 NPM 的网络，请重新应用主服务配置。') from None
        self.email=data['email'];self.password=data['password']
        self.folder=manager.state/'existing-npm'/self.target
        self.folder.mkdir(parents=True,exist_ok=True,mode=0o700)
        self.network=network

    def proxy_folder(self, memory=None, strict=True):return self.folder
    def proxy_settings(self, strict=True):return {'domain':self.domain}
    def _npm_api_base(self):return self.base
    def emit(self,message):self.manager.emit(message)
    def _npm_token(self):
        if not getattr(self,'_version_checked',False):
            self._version_checked=True;self._legacy_certificate=False
            try:info=self._npm_request('')
            except NPMAPIError as error:
                if error.status!=404:raise
                info={}
            version=info.get('version',{}) if isinstance(info,dict) else {}
            if isinstance(version,dict) and all(isinstance(version.get(key),int) and not isinstance(version.get(key),bool) for key in ('major','minor')):
                self._legacy_certificate=(version['major'],version['minor'])<(2,14)
                self.emit('检测到 NPM %s.%s，已选择对应证书参数。'%(version['major'],version['minor']))
        self.emit('正在使用现有 NPM 账号登录…')
        result=self._npm_request('tokens',{'identity':self.email,'secret':self.password})
        if not isinstance(result,dict) or not isinstance(result.get('token'),str) or not result['token']:
            raise ValueError('NPM 登录未返回有效授权，请检查 NPM 账号与接口版本。')
        token=result['token'];self.email_source='login'
        try:
            profile=self._npm_request('users/me',token=token)
            email=profile.get('email','') if isinstance(profile,dict) else ''
            if isinstance(email,str) and re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email):
                self.email=email;self.email_source='npm'
                self.emit('已通过授权读取 NPM 当前账号邮箱；密码不回传。')
        except ValueError:
            self.emit('NPM 用户资料接口暂不可用，保留本次已登录邮箱。')
        return token

    def _npm_request(self,path,data=None,token=None,method=None,timeout=15):
        if path!='nginx/certificates' or data is None:return super()._npm_request(path,data,token,method,timeout)
        def payload(legacy):
            result={**data,'meta':dict(data.get('meta',{}))}
            result['meta'].pop('letsencrypt_email',None);result['meta'].pop('letsencrypt_agree',None)
            if legacy:result['meta'].update(letsencrypt_email=self.email,letsencrypt_agree=True)
            return result
        legacy=getattr(self,'_legacy_certificate',False)
        try:return super()._npm_request(path,payload(legacy),token,method,timeout)
        except NPMAPIError as error:
            # Retry once only for an explicit schema rejection, never an ACME/network failure.
            if (legacy and error.compat=='legacy-rejected') or (not legacy and error.compat=='legacy-required'):
                self.emit('NPM 证书接口参数有差异，按接口校验结果切换一次兼容格式。')
                self._legacy_certificate=not legacy
                return super()._npm_request(path,payload(not legacy),token,method,timeout)
            raise

    def _find_migrated_state(self, state, token=None, hosts=None):
        root=self.manager.state/'existing-npm'
        if not root.is_dir():return None,None,token,hosts
        matches=[]
        for candidate in sorted(root.glob('*/route-state.json'))[:64]:
            if candidate==state or not re.fullmatch(r'[a-f0-9]{12,64}',candidate.parent.name):continue
            try:previous=json.loads(candidate.read_text())
            except (OSError,ValueError):continue
            if not isinstance(previous,dict):continue
            prev_domain=(previous.get('domain') or '').rstrip('.').lower()
            hid=previous.get('host_id')
            if prev_domain==self.domain and previous.get('network')==self.network and type(hid) is int and hid>0:
                matches.append((candidate,previous))
        if not matches:return None,None,token,hosts
        if len(matches)==1:return matches[0][1],matches[0][0],token,hosts
        if token is None:token=self._npm_token()
        if hosts is None:
            hosts=self._npm_request('nginx/proxy-hosts',token=token)
            if not isinstance(hosts,list) or not all(isinstance(h,dict) for h in hosts):
                raise ValueError('NPM 站点列表格式不正确。')
        live_ids={h.get('id') for h in hosts if isinstance(h.get('id'),int)}
        by_id={}
        for candidate,previous in matches:
            hid=previous.get('host_id')
            if hid not in live_ids or hid in by_id:
                try:
                    candidate.unlink(missing_ok=True)
                    candidate.parent.rmdir()
                except OSError:pass
            else:by_id[hid]=(candidate,previous)
        if len(by_id)==1:
            candidate,previous=next(iter(by_id.values()))
            return previous,candidate,token,hosts
        return None,None,token,hosts

    def configure(self):
        from manager import update_vars, write_private
        state=self.folder/'route-state.json'
        previous_state_raw=state.read_text() if state.exists() else None
        superseded_state=None;stale_missing=False;wrote_migrated=False
        token=None;hosts=None
        try:
            saved=json.loads(previous_state_raw) if previous_state_raw is not None else None
            if saved is None:
                saved,superseded_state,token,hosts=self._find_migrated_state(state,token,hosts)
            if isinstance(saved,dict):
                saved_domain=(saved.get('domain') or '').rstrip('.').lower()
                saved_network=saved.get('network')
                saved_host_id=saved.get('host_id')
                mismatch=saved_network not in (None,self.network) or saved_domain!=self.domain
                if token is None:token=self._npm_token()
                if hosts is None:
                    hosts=self._npm_request('nginx/proxy-hosts',token=token)
                    if not isinstance(hosts,list) or not all(isinstance(h,dict) for h in hosts):
                        raise ValueError('NPM 站点列表格式不正确。')
                host=next((h for h in hosts if h.get('id')==saved_host_id),None)
                def _norm_domains(item):
                    return [d.rstrip('.').lower() for d in (item.get('domain_names') or []) if isinstance(d,str)]
                if mismatch:
                    if host is None:
                        self.emit('原记录的 NPM 站点（域名：%s，站点 ID：%s）已不存在，已清理过期记录并重新配置。'%(saved.get('domain') or '未知',saved_host_id))
                        state.unlink(missing_ok=True);stale_missing=True;saved=None
                    elif self.replace:
                        self.emit('按请求替换原密码库路由记录（域名：%s，站点 ID：%s）。'%(saved.get('domain') or '未知',saved_host_id))
                        if not (saved_domain==self.domain and _norm_domains(host)==[self.domain] and host.get('forward_host')=='vaultwarden' and host.get('forward_port')==80 and host.get('forward_scheme') in (None,'http')):
                            state.unlink(missing_ok=True);saved=None
                    else:
                        raise ValueError('该 NPM 已记录其他密码库路由（域名：%s，站点 ID：%s）。请先在 NPM 删除旧站点，或确认替换后再配置。'%(saved.get('domain') or '未知',saved_host_id))
                elif host:
                    if _norm_domains(host)!=[self.domain] or host.get('forward_host')!='vaultwarden' or host.get('forward_port')!=80 or host.get('forward_scheme') not in (None,'http'):
                        raise ValueError('已记录站点在 NPM 中被修改，请手动确认，面板不会覆盖。')
                if saved is not None and superseded_state is not None and not state.exists():
                    write_private(state,json.dumps(saved));wrote_migrated=True
            self.configure_npm(token=token)
            saved=json.loads(state.read_text())
            saved['network']=self.network;saved['email']=self.email;saved['email_source']=getattr(self,'email_source','login');saved['online']=True
            write_private(state,json.dumps(saved))
            last_meta={'target':self.target}
            if self.proxy_name:last_meta['name']=self.proxy_name
            write_private(self.manager.state/'existing-npm'/'last-target.json',json.dumps(last_meta))
            memory_updates={}
            if getattr(self,'_rebind_target',False):memory_updates['PANEL_PROXY_TARGET']=self.target
            if self.proxy_name and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,127}',self.proxy_name) and self.proxy_name!=getattr(self,'_saved_name',''):
                memory_updates['PANEL_PROXY_NAME']=self.proxy_name
            if memory_updates and self.manager.memory.exists():
                update_vars(self.manager.memory,memory_updates)
            if superseded_state and superseded_state!=state:
                try:
                    superseded_state.unlink(missing_ok=True)
                    superseded_state.parent.rmdir()
                except OSError:pass
            self.emit('已在现有 NPM 写入密码库站点与 HTTPS。请实际打开密码库验证访问。')
        except Exception as error:
            offline=getattr(self,'_last_npm_online',None) is False or '未能加载' in str(error)
            if state.exists():
                try:
                    if wrote_migrated and getattr(self,'_last_npm_host',None) is None:
                        state.unlink(missing_ok=True)
                    else:
                        saved=json.loads(state.read_text())
                        if (saved.get('domain') or '').rstrip('.').lower()==self.domain:
                            changed=False
                            if not saved.get('network'):
                                saved['network']=self.network;saved['email']=self.email;saved['email_source']=getattr(self,'email_source','login');changed=True
                            if offline:
                                saved['online']=False;changed=True
                            if changed:write_private(state,json.dumps(saved))
                except (OSError,ValueError):pass
            elif previous_state_raw is not None and not stale_missing:
                try:write_private(state,previous_state_raw)
                except OSError:pass
            raise
        finally:
            self.password=''
            self._last_npm_token=None

def public_route(manager,memory,core):
    """Return last completed route metadata, never login credentials or live-health claims."""
    try:
        if (memory.get('PANEL_PROXY_KIND') and memory.get('PANEL_PROXY_DETACHED')!='true') or memory.get('PROXY_MODE')!='docker_ext':return {}
        root=manager.state/'existing-npm'
        domain=(urlsplit(core.get('DOMAIN','')).hostname or '').rstrip('.').lower()
        target=memory.get('PANEL_PROXY_TARGET','')
        if not target:
            if (root/'last-target.json').exists():target=json.loads((root/'last-target.json').read_text()).get('target','')
            else:
                matches=[]
                for candidate in list(root.glob('*/route-state.json'))[:32]:
                    if not re.fullmatch(r'[a-f0-9]{12,64}',candidate.parent.name):continue
                    try:previous=json.loads(candidate.read_text())
                    except (OSError,ValueError):continue
                    if (previous.get('domain') or '').rstrip('.').lower()==domain and previous.get('network')==memory.get('DOCKER_NET') and isinstance(previous.get('host_id'),int):matches.append(candidate.parent.name)
                if len(matches)==1:target=matches[0]
        if not isinstance(target,str) or not re.fullmatch(r'[a-f0-9]{12,64}',target):return {}
        state=json.loads((root/target/'route-state.json').read_text())
        if (state.get('domain') or '').rstrip('.').lower()!=domain or state.get('network')!=memory.get('DOCKER_NET') or not isinstance(state.get('host_id'),int):return {}
        online=bool(state.get('online',True))
        return {'recorded':online,'online':online,'target':target,'domain':domain,'email':state.get('email','') if isinstance(state.get('email',''),str) else '','email_source':'npm' if state.get('email_source')=='npm' else 'login'}
    except (OSError,ValueError,TypeError,AttributeError):return {}
