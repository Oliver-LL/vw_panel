#!/usr/bin/env bash
set -euo pipefail
# Self-contained installer. No GitHub checkout, npm, pip or Docker required for panel startup.
edition='@EDITION@'
installer_name='@INSTALLER_NAME@'
payload_sha='@PAYLOAD_SHA256@'
extract_payload() {
    local target="$1" archive="$2"
    awk 'found { print } /^__VW_PANEL_PAYLOAD__$/ { found=1 }' "$0" | base64 -d > "$archive"
    printf '%s  %s\n' "$payload_sha" "$archive" | sha256sum -c - >/dev/null
    tar -xzf "$archive" -C "$target"
}
if [[ "${1:-}" == --extract ]]; then
    [[ $# -eq 2 ]] || { echo "用法：bash $installer_name --extract 目标目录"; exit 1; }
    mkdir -p "$2"
    archive="$(mktemp)"
    trap 'rm -f "$archive"' EXIT
    extract_payload "$2" "$archive"
    echo "文件已解包到：$2（未安装或启动服务）"
    exit 0
fi
if [[ "${1:-}" == --help ]]; then
    echo "用法：sudo bash $installer_name"
    echo "      bash $installer_name --extract 目标目录"
    echo '选项：--install 安装/升级；--menu 管理菜单；--uninstall 卸载面板'
    exit 0
fi
[[ $# -eq 0 || ( $# -eq 1 && ( "$1" == --upgrade || "$1" == --install || "$1" == --menu || "$1" == --uninstall ) ) ]] || { echo '未知参数，请使用 --help。'; exit 1; }
[[ "$(uname -s)" == Linux ]] || { echo '请把安装文件上传到 Linux 服务器执行。'; exit 1; }
[[ "$EUID" -eq 0 ]] || { echo "请执行 sudo bash $installer_name"; exit 1; }
(( BASH_VERSINFO[0] >= 4 )) || { echo '需要 Bash 4 或更高版本。'; exit 1; }
command -v systemctl >/dev/null && [[ -d /run/systemd/system ]] || { echo '需要使用 systemd 的 Linux 服务器（例如 Debian 12）。'; exit 1; }
if [[ "${1:-}" == --upgrade ]]; then
    [[ -f /var/lib/vw-panel/panel.json && -f /var/lib/vw-panel/credentials.json ]] || { echo '后台升级只适用于已经安装的面板。'; exit 1; }
    exec 3</dev/null
else
    [[ -r /dev/tty && -w /dev/tty ]] || { echo '请在交互式 SSH 会话中执行。'; exit 1; }
    exec 3<>/dev/tty
fi
choice=1
edition_label='纯网页版'
if [[ "$edition" == full ]]; then
    edition_label='网页版 + 脚本版（一体版）'
fi
case "${1:-}" in
    --menu) choice=menu;; --uninstall) choice=uninstall;;
    --install|--upgrade) choice=1;;
    '')
        echo "========== Vaultwarden · $edition_label =========="
        echo ' 1) 安装 / 升级面板'
        echo ' 2) 已安装面板的管理菜单'
        echo ' 3) 卸载面板（保留密码库和备份）'
        echo ' 0) 退出'
        read -r -p '请选择 [默认 1]: ' choice <&3
        choice="${choice:-1}"
        case "$choice" in
            2) choice=menu;;
            3) choice=uninstall;;
            0|1|q|Q) ;;
            *) choice=invalid;;
        esac;;
esac
case "$choice" in
    0|q|Q) exit 0;;
    menu|uninstall)
        [[ -x /usr/local/bin/vwp ]] || { echo '尚未安装网页面板。'; exit 1; }
        if [[ "$choice" == uninstall ]]; then exec /usr/local/bin/vwp uninstall; fi
        exec /usr/local/bin/vwp menu;;
    1) ;; *) echo '无效的菜单选项。'; exit 1;;
esac
if ! command -v python3 >/dev/null; then
    echo '正在安装 Python 3…'
    if command -v apt-get >/dev/null; then apt-get update; apt-get install -y python3;
    elif command -v dnf >/dev/null; then dnf install -y python3;
    elif command -v yum >/dev/null; then yum install -y python3;
    else echo '请先安装 Python 3.9+ 后重新执行。'; exit 1; fi
fi
python3 -c 'import sys,hashlib,fcntl,pty; assert sys.version_info >= (3,9), "需要 Python 3.9+"; assert hasattr(hashlib,"scrypt"), "Python 需支持 scrypt"'
command -v flock >/dev/null || { echo '缺少 flock，请先安装 util-linux。'; exit 1; }
mkdir -p /opt/vw-panel/releases /var/lib/vw-panel
chmod 700 /var/lib/vw-panel
exec 8>/var/lib/vw-panel/install.lock
if ! flock -n 8; then
    if [[ "${1:-}" != --upgrade || ( "${VW_PANEL_INSTALL_LOCK_HELD:-0}" != 1 && "${VW_PANEL_UPDATER_LOCKED:-0}" != 1 ) ]]; then
        echo '另一个安装器正在运行。'
        exit 1
    fi
fi
exec 7>/var/lib/vw-panel/operation.lock
flock -n 7 || { echo '有网页任务正在执行，请完成后再升级。'; exit 1; }
if [[ "${1:-}" != --upgrade && -f /opt/vw-panel/current/web/updater.py ]]; then
    python3 /opt/vw-panel/current/web/updater.py busy --state-dir /var/lib/vw-panel
fi
if [[ -f /opt/vw-panel/current/version.json ]]; then
    installed_edition="$(python3 -c 'import json;print(json.load(open("/opt/vw-panel/current/version.json")).get("edition","full"))' 2>/dev/null || echo full)"
    if [[ "$installed_edition" != "$edition" ]]; then
        installed_label='网页版 + 脚本版（一体版）'
        if [[ "$installed_edition" == web ]]; then installed_label='纯网页版'; fi
        if [[ "${1:-}" == --upgrade ]]; then
            echo "版本类型不一致（已安装：${installed_label}，目标：${edition_label}），拒绝跨版本自动升级。"
            exit 1
        fi
        echo "检测到当前已安装「${installed_label}」，而本次安装包为「${edition_label}」。"
        echo '两个版本各自独立发布和更新；继续将切换为此版本（保留密码库、备份和面板设置）。'
        read -r -p '输入 y 确认切换版本 [默认取消]: ' switch_confirm <&3
        [[ "$switch_confirm" == y || "$switch_confirm" == Y ]] || { echo '已取消，保持原版本不变。'; exit 0; }
    fi
fi
if [[ -f /var/lib/vw-panel/panel.json ]]; then
    panel_port="$(python3 -c 'import json;print(json.load(open("/var/lib/vw-panel/panel.json"))["port"])')"
    echo "检测到已有面板，保留密码、端口 $panel_port 和域名配置，更新程序文件。"
else
    while true; do
        read -r -p '面板访问端口 [回车随机选择空闲端口]: ' panel_port <&3
        if [[ -z "$panel_port" ]]; then
            panel_port="$(python3 -c 'import socket;s=socket.socket();s.bind(("0.0.0.0",0));print(s.getsockname()[1]);s.close()')"
        fi
        if python3 - "$panel_port" <<'PY'
import socket,sys
try:
    port=int(sys.argv[1]); assert 1024 <= port <= 65535
    with socket.socket() as s: s.bind(('0.0.0.0',port))
except (ValueError,AssertionError,OSError):
    raise SystemExit('请输入 1024～65535 之间未被占用的端口。')
PY
        then break; fi
    done
fi
stage="$(mktemp -d /opt/vw-panel/releases/.stage.XXXXXXXX)"
archive="$(mktemp)"
bootstrap_secret="$(mktemp /var/lib/vw-panel/.bootstrap.XXXXXXXX)"
unit_backup=''
install_complete=false
had_credentials=true
had_panel_json=true
chmod 600 "$bootstrap_secret"
cleanup_on_exit() {
    rm -f "${archive:-}" "${bootstrap_secret:-}" "${unit_backup:-}"
    if [[ -n "${stage:-}" && -d "$stage" ]]; then rm -rf -- "$stage"; fi
    if [[ "${install_complete:-false}" != true ]]; then
        if [[ "${had_credentials:-true}" != true && -f /var/lib/vw-panel/credentials.json ]]; then
            rm -f /var/lib/vw-panel/credentials.json
        fi
        if [[ "${had_panel_json:-true}" != true && -f /var/lib/vw-panel/panel.json ]]; then
            rm -f /var/lib/vw-panel/panel.json
        fi
    fi
}
trap cleanup_on_exit EXIT
extract_payload "$stage" "$archive"
chmod -R go-w "$stage"
had_credentials=false
[[ -f /var/lib/vw-panel/credentials.json ]] && had_credentials=true
had_panel_json=false
[[ -f /var/lib/vw-panel/panel.json ]] && had_panel_json=true
if [[ ! -f /var/lib/vw-panel/panel.json || ! -f /var/lib/vw-panel/credentials.json ]]; then
    # getpass reads /dev/tty; works when installer is launched with process substitution.
    config_attempts=0
    while true; do
        config_rc=0
        python3 "$stage/web/server.py" configure --state-dir /var/lib/vw-panel --port "$panel_port" --host 0.0.0.0 --bootstrap-secret-file "$bootstrap_secret" || config_rc=$?
        if [[ "$config_rc" -eq 0 ]]; then
            break
        fi
        if [[ "$config_rc" -ge 128 ]]; then
            echo '初始化已中断。'
            exit "$config_rc"
        fi
        config_attempts=$((config_attempts + 1))
        if [[ "$config_attempts" -ge 5 ]]; then
            echo '管理员密码设置失败次数过多或输入已结束，已中止安装。'
            exit 1
        fi
        echo '请重新设置管理员密码。'
    done
fi
release="/opt/vw-panel/releases/$(date -u +%Y%m%dT%H%M%SZ)-$$"
mv "$stage" "$release"
stage=''
previous="$(readlink /opt/vw-panel/current 2>/dev/null || true)"
rm -f /opt/vw-panel/.current-new
ln -sfn "$release" /opt/vw-panel/.current-new
mv -Tf /opt/vw-panel/.current-new /opt/vw-panel/current
python_path="$(command -v python3)"
if [[ -f /etc/systemd/system/vw-panel.service ]]; then
    unit_backup="$(mktemp)"
    chmod 600 "$unit_backup"
    cp -p /etc/systemd/system/vw-panel.service "$unit_backup"
fi
cat > /etc/systemd/system/vw-panel.service <<EOF
[Unit]
Description=Vaultwarden Web Manager
After=network.target

[Service]
Type=simple
User=root
Environment=HOME=/root
WorkingDirectory=/opt/vw-panel/current
ExecStart=$python_path /opt/vw-panel/current/web/server.py serve --state-dir /var/lib/vw-panel
Restart=on-failure
RestartSec=3
UMask=0077
KillMode=control-group
TimeoutStopSec=30

[Install]
WantedBy=multi-user.target
EOF
healthy=false
started=true
if ! systemctl daemon-reload; then
    started=false
elif ! systemctl enable vw-panel >/dev/null; then
    started=false
elif ! systemctl restart vw-panel; then
    started=false
fi
if [[ "$started" == true ]]; then
    for attempt in {1..15}; do
        if python3 - "$panel_port" <<'PY' 2>/dev/null
import sys,urllib.request
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
with opener.open('http://127.0.0.1:'+sys.argv[1]+'/',timeout=1) as r:
    assert r.status==200 and b'Vaultwarden' in r.read()
PY
        then healthy=true; break; fi
        sleep 1
    done
fi
if [[ "$healthy" != true ]]; then
    echo '面板启动检查失败，请执行 journalctl -u vw-panel -n 80 查看原因。'
    if [[ -n "$previous" && -d "$previous" ]]; then
        rm -f /opt/vw-panel/.current-rollback
        ln -sfn "$previous" /opt/vw-panel/.current-rollback
        mv -Tf /opt/vw-panel/.current-rollback /opt/vw-panel/current
        if [[ -n "$unit_backup" && -f "$unit_backup" ]]; then
            cp -f "$unit_backup" /etc/systemd/system/vw-panel.service || true
            systemctl daemon-reload || true
        fi
        systemctl restart vw-panel || true
        if [[ -n "$release" && "$release" != "$previous" && -d "$release" ]]; then
            rm -rf -- "$release" || true
        fi
        echo '已切回上一版本程序文件。'
    else
        systemctl stop vw-panel 2>/dev/null || true
        rm -f /opt/vw-panel/current
        if [[ -n "$unit_backup" && -f "$unit_backup" ]]; then
            cp -f "$unit_backup" /etc/systemd/system/vw-panel.service || true
        else
            rm -f /etc/systemd/system/vw-panel.service
        fi
        systemctl daemon-reload 2>/dev/null || true
        if [[ -n "$release" && -d "$release" ]]; then
            rm -rf -- "$release" || true
        fi
        if [[ "$had_credentials" != true && -f /var/lib/vw-panel/credentials.json ]]; then
            rm -f /var/lib/vw-panel/credentials.json
        fi
        if [[ "$had_panel_json" != true && -f /var/lib/vw-panel/panel.json ]]; then
            rm -f /var/lib/vw-panel/panel.json
        fi
        echo '已清理本次首次安装未完成的初始化状态，重试时将重新配置并放行端口。'
    fi
    exit 1
fi
install_complete=true
if [[ -z "$previous" ]]; then
    python3 "$release/web/server.py" open-port --state-dir /var/lib/vw-panel ||
        echo "本机防火墙放行失败，请手动放行 TCP $panel_port。"
fi
install -m 755 "$release/panel-cli.sh" /usr/local/bin/vwp
# Remove only the earlier command installed by this project; never touch `vw`.
if [[ -f /usr/local/bin/vw-panel ]] && grep -Eq 'panel_root=/opt/vw-panel|/opt/vw-panel/current/web/server.py' /usr/local/bin/vw-panel; then
    rm -f /usr/local/bin/vw-panel
fi
local_ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
echo
echo '================ 安装完成 ================'
python3 - "$local_ip" <<'PYINFO'
import json, sys
config = json.load(open('/var/lib/vw-panel/panel.json'))
route = config.get('panel_route', {})
if route.get('origin'):
    print('面板域名：' + route['origin'])
if route.get('protected'):
    print('公网直连已限制。需要恢复时执行 sudo vwp public。')
else:
    print('网页地址：http://%s:%s' % (sys.argv[1] or '服务器IP', config['port']))
    print('若无法访问，请检查云安全组及服务器防火墙。')
PYINFO
if [[ -s "$bootstrap_secret" ]]; then
    printf '管理员密码：'; cat "$bootstrap_secret"; echo
    echo '请保存此密码，安装完成后不会在服务器保存密码原文。'
else
    echo '升级保留原面板密码；忘记后执行 sudo vwp password。'
fi
rm -f "$bootstrap_secret"
echo "面板端口：$panel_port"
echo '终端管理菜单：sudo vwp'
if [[ "$edition" == full ]]; then echo '一体化 Bash 菜单：sudo vwp bash（与网页配置实时同步）'; fi
echo '卸载网页面板：sudo vwp uninstall（保留密码库与备份）'
echo '后续绑定域名：网页 → 域名与反代'
echo '面板已设置开机启动。'
exit 0
