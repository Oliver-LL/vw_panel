#!/usr/bin/env bash
set -euo pipefail
panel_root=/opt/vw-panel
panel_state=/var/lib/vw-panel
edition_label='纯网页版'
has_scripts=false
if [[ -f "$panel_root/current/vw_web.sh" ]]; then
    edition_label='网页版 + 脚本版（一体版）'
    has_scripts=true
fi
case "${1:-menu}" in
    bash)
        if [[ "$has_scripts" != true ]]; then
            echo '此入口仅适用于网页版 + 脚本版（一体版）。'
            exit 1
        fi;;
    original)
        echo '已移除不兼容网页格式的原始脚本入口。'
        if [[ "$has_scripts" == true ]]; then
            echo '请使用 sudo vwp bash 进入与网页配置完全兼容同步的一体化菜单；如需独立脚本版请单独下载 vw_original.sh。'
        else
            echo '当前为纯网页版；如需独立脚本版请单独下载 vw_original.sh。'
        fi
        exit 1;;
esac
need_root() { [[ "$EUID" -eq 0 ]] || { echo '请使用 sudo vwp。'; exit 1; }; }
menu() {
    local uninstall_option=10 check_option=11 update_option=12
    if [[ "$has_scripts" == true ]]; then
        uninstall_option=11
        check_option=12
        update_option=13
    fi
    while true; do
        local is_protected=false
        if [[ -f "$panel_state/panel.json" ]] && grep -q '"protected": true' "$panel_state/panel.json"; then
            is_protected=true
        fi
        echo; echo "========== Vaultwarden · $edition_label =========="
        echo ' 1) 面板地址与信息'; echo ' 2) 查看面板状态'; echo ' 3) 启动面板'; echo ' 4) 停止面板'
        echo ' 5) 重启面板'; echo ' 6) 查看面板日志'; echo ' 7) 重设面板密码（回车随机）'
        echo ' 8) 修改面板端口（回车随机）'; echo ' 9) 登记面板可信域名（用于已有反代）'
        if [[ "$has_scripts" == true ]]; then
            echo '10) 进入一体化 Bash 菜单（与网页配置完全兼容同步）'
        fi
        echo "$uninstall_option) 卸载网页面板（保留密码库与备份）"
        echo "$check_option) 检查面板更新"
        echo "$update_option) 升级网页面板"
        if [[ "$is_protected" == true ]]; then
            echo ' p) 恢复面板 IP 直连'
        fi
        echo ' r) 检测并修复面板反代'
        echo ' 0) 退出'
        local prompt_extra='r'
        if [[ "$is_protected" == true ]]; then prompt_extra='p/r'; fi
        read -r -p "请选择 [0-$update_option, $prompt_extra]: " option || return
        case "$option" in
            1) "$0" info || true;;
            2) "$0" status || true;;
            3) "$0" start || true;;
            4) "$0" stop || true;;
            5) "$0" restart || true;;
            6) trap ':' INT; "$0" logs || true; trap - INT;;
            7) "$0" password || true;;
            8) read -r -p '新端口 [回车随机]: ' value || continue; "$0" port "$value" || true;;
            9) read -r -p '面板 HTTPS 地址: ' value || continue; "$0" domain "$value" || true;;
            "$uninstall_option") "$0" uninstall || true; if [[ ! -x /usr/local/bin/vwp ]]; then return; fi;;
            "$check_option") "$0" check-update || true;;
            "$update_option") "$0" update || true;;
            10) "$0" bash || true;;
            p|P) "$0" public || true;;
            r|R) "$0" repair-proxy || true;;
            0|q|Q) return;;
            *) echo '请选择正确的编号。';;
        esac
    done
}
check_updater_busy() {
    if [[ -f "$panel_root/current/web/updater.py" ]]; then
        python3 "$panel_root/current/web/updater.py" busy --state-dir "$panel_state"
    fi
}
case "${1:-menu}" in
    bash|password|port|domain|public|repair-proxy|uninstall|restart|stop|start)
        need_root
        check_updater_busy;;
esac
case "${1:-menu}" in
    menu) need_root; menu;;
    bash)
        need_root
        exec 9>"$panel_state/operation.lock"; flock -n 9 || { echo '有任务正在执行，请结束后再操作。'; exit 1; }
        check_updater_busy
        export HOME=/root
        export VW_WEB_MODE=1
        unset VW_PANEL_LOCK
        exec bash "$panel_root/current/vw_web.sh";;
    password)
        need_root
        exec 9>"$panel_state/operation.lock"; flock -n 9 || { echo '有任务正在执行，请结束后再修改。'; exit 1; }
        check_updater_busy
        python3 "$panel_root/current/web/server.py" reset-password --state-dir "$panel_state"
        systemctl restart vw-panel;;
    port)
        need_root
        exec 9>"$panel_state/operation.lock"; flock -n 9 || { echo '有任务正在执行，请结束后再修改。'; exit 1; }
        check_updater_busy
        python3 - "${2:-}" "$panel_state/panel.json" <<'PY'
import ipaddress,json,socket,sys,os,secrets
p=sys.argv[2]; c=json.load(open(p))
if c.get('panel_route', {}).get('protected'):
    raise SystemExit('请先执行 sudo vwp public，再修改端口并重新配置域名。')
try:
    family=socket.AF_INET6 if ipaddress.ip_address(c['host']).version==6 else socket.AF_INET
    if sys.argv[1]:
        port=int(sys.argv[1]); assert 1024 <= port <= 65535
        if port != c['port']:
            with socket.socket(family) as s:s.bind((c['host'],port))
    else:
        with socket.socket(family) as s:
            s.bind((c['host'],0));port=s.getsockname()[1]
except (ValueError,AssertionError,OSError):
    raise SystemExit('端口需在 1024～65535 之间且未被占用。')
c['port']=port
path=p+'.'+secrets.token_hex(8)
fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
with os.fdopen(fd,'w') as f:json.dump(c,f)
os.replace(path,p)
print('面板端口：',port,'；请同步反向代理。')
PY
        python3 "$panel_root/current/web/server.py" open-port --state-dir "$panel_state" || echo '请手动放行新的面板端口。'
        systemctl restart vw-panel;;
    domain)
        need_root; [[ -n "${2:-}" ]] || { echo '用法：sudo vwp domain https://面板域名'; exit 1; }
        exec 9>"$panel_state/operation.lock"; flock -n 9 || { echo '有任务正在执行，请结束后再修改。'; exit 1; }
        check_updater_busy
        python3 "$panel_root/current/web/server.py" domain --state-dir "$panel_state" --origin "$2"
        systemctl restart vw-panel;;
    repair-proxy)
        if python3 "$panel_root/current/web/server.py" repair-proxy --state-dir "$panel_state"; then
            systemctl restart vw-panel
        else
            return_code=$?; [[ "$return_code" == 3 ]] || exit "$return_code"
        fi
        ;;
    public)
        need_root
        exec 9>"$panel_state/operation.lock"; flock -n 9 || { echo '有任务正在执行，请结束后再操作。'; exit 1; }
        check_updater_busy
        before_cfg="$(python3 -c 'import hashlib,pathlib,sys;p=pathlib.Path(sys.argv[1]);print(hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else "")' "$panel_state/panel.json" 2>/dev/null || true)"
        public_rc=0
        python3 "$panel_root/current/web/server.py" public --state-dir "$panel_state" || public_rc=$?
        after_cfg="$(python3 -c 'import hashlib,pathlib,sys;p=pathlib.Path(sys.argv[1]);print(hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else "")' "$panel_state/panel.json" 2>/dev/null || true)"
        if [[ "$public_rc" -eq 0 ]]; then
            systemctl restart vw-panel
        elif [[ -n "$after_cfg" && "$after_cfg" != "$before_cfg" ]]; then
            echo '面板配置已更新，正在重启面板以使解除限制生效；请检查上方防火墙提示并手动放行面板端口。'
            systemctl restart vw-panel || true
            exit "$public_rc"
        else
            exit "$public_rc"
        fi;;
    uninstall)
        need_root
        echo '仅卸载网页面板：服务、程序与终端菜单。密码库、Caddy、备份和 Docker 均保留。'
        read -r -p '输入 UNINSTALL 确认卸载 [默认取消]: ' confirm
        [[ "$confirm" == UNINSTALL ]] || { echo '已取消。'; exit 0; }
        read -r -p '是否同时删除面板密码和域名设置？[y/N]: ' purge
        exec 8>"$panel_state/install.lock"; flock -n 8 || { echo '安装器正在运行，请稍后操作。'; exit 1; }
        exec 9>"$panel_state/operation.lock"; flock -n 9 || { echo '网页任务正在运行，请结束后再卸载。'; exit 1; }
        check_updater_busy
        while IFS= read -r update_unit; do
            [[ -n "$update_unit" ]] || continue
            systemctl stop "$update_unit" 2>/dev/null || true
        done < <(systemctl list-units --type=service --state=running,activating --no-legend --plain 'vw-panel-update-*.service' 2>/dev/null | awk '{print $1}')
        if [[ -f "$panel_root/current/web/panel_domain.py" ]]; then
            python3 "$panel_root/current/web/server.py" remove-port-rules --state-dir "$panel_state" || echo '清理防火墙规则失败，继续卸载面板。'
        fi
        systemctl disable --now vw-panel || true
        rm -f /etc/systemd/system/vw-panel.service
        systemctl daemon-reload
        rm -rf -- /opt/vw-panel
        rm -f /usr/local/bin/vwp
        if [[ "$purge" == y || "$purge" == Y ]]; then rm -rf -- /var/lib/vw-panel; fi
        echo '网页面板已卸载。密码库和备份保留。';;
    check-update|update) need_root; python3 "$panel_root/current/web/updater.py" "${1/check-update/check}" --state-dir "$panel_state";;
    restart|stop)
        need_root
        if [[ -n "${2:-}" && "${2:-}" != --force ]]; then
            echo "用法：sudo vwp $1 [--force]"
            exit 1
        fi
        if [[ "${2:-}" != --force ]]; then
            exec 9>"$panel_state/operation.lock"
            flock -n 9 || { echo '有网页任务正在执行（如恢复或部署），请结束后再操作；如需强制执行请加 --force。'; exit 1; }
            check_updater_busy
        fi
        systemctl "$1" vw-panel;;
    start|status) need_root; systemctl "$1" vw-panel;;
    logs) need_root; journalctl -u vw-panel -f;;
    info)
        need_root
        python3 - "$panel_state/panel.json" <<'PY'
import json,sys,socket
c=json.load(open(sys.argv[1]))
print('面板端口：',c['port'])
if c.get('panel_route', {}).get('protected'):
    print('公网直连已限制。需要恢复时执行 sudo vwp public。')
else:
    print('访问地址：http://服务器公网IP:'+str(c['port']))
for origin in c.get('origins',[]):print('域名访问：'+origin)
print('密码仅在安装或重设时显示，忘记后可执行 sudo vwp password。')
PY
        echo '管理菜单：sudo vwp | 卸载面板：sudo vwp uninstall'
        if [[ "$has_scripts" == true ]]; then echo '一体化 Bash 菜单：sudo vwp bash'; fi;;
    *) echo '命令：menu、info、status、start、stop、restart、logs、password、port、domain、public、repair-proxy、check-update、update、uninstall'
       if [[ "$has_scripts" == true ]]; then echo '脚本命令：bash'; fi
       exit 1;;
esac
