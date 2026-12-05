# Vaultwarden 管理工具

提供三个各自独立、互不影响的版本，按需择一安装：

1. **纯网页版**（`install-vw-web-only.sh`）：轻量 Web 管理面板，不含 Bash 部署脚本与网页终端。
2. **网页版 + 脚本版（一体版）**（`install-vw-web.sh`）：Web 管理面板与一体化 Bash 菜单深度融合，共享同一套配置与任务锁，任意一边修改另一边实时可见。
3. **独立 Bash 脚本版**（`vw_original.sh`）：纯 Bash 单文件脚本，零面板依赖，完全独立。

---

## 一、纯网页版（推荐）

在 Linux 服务器的 SSH 会话中执行，选择安装或升级面板：

```bash
curl -fL --retry 3 https://raw.githubusercontent.com/Oliver-LL/vw_panel/main/vw-panel/install-vw-web-only.sh -o install-vw-web-only.sh && sudo bash install-vw-web-only.sh
```

需要 Linux、systemd 和 Bash 4+。安装完成后，使用终端显示的地址和密码登录；升级可执行同一条命令，自动更新仅跟踪 `release-web.json`，不会串版。

## 二、网页版 + 脚本版（一体版）

包含完整网页管理功能，并内置与网页配置 100% 互通的一体化 Bash 菜单（终端执行 `sudo vwp bash` 或在 `sudo vwp` 菜单中进入）：

```bash
curl -fL --retry 3 https://raw.githubusercontent.com/Oliver-LL/vw_panel/main/vw-panel/install-vw-web.sh -o install-vw-web.sh && sudo bash install-vw-web.sh
```

两种面板版本都通过 `sudo vwp` 管理，各自使用独立安装包与更新清单（`release-web.json` / `release.json`）。若在已安装某一版本的机器上运行另一版本的安装包，安装器会先提醒并要求明确确认后才切换，不会静默覆盖。

## 三、独立 Bash 脚本版

[下载独立 Vaultwarden Bash 脚本](https://raw.githubusercontent.com/Oliver-LL/vw_panel/main/vw-panel/vw_original.sh)

直接在服务器上下载并运行，无需安装任何网页面板或 Python 服务：

```bash
curl -fL --retry 3 https://raw.githubusercontent.com/Oliver-LL/vw_panel/main/vw-panel/vw_original.sh -o vw_original.sh && sudo bash vw_original.sh
```

此版本与网页面板完全独立，互不影响。
