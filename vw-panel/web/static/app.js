'use strict';

/* ==========================================================================
   VW Panel Frontend Application
   Organized into clear sections; zero external dependencies.
   ========================================================================== */

const $ = id => document.getElementById(id);

function setText(el, value) {
  const next = String(value ?? '');
  if (el && el.textContent !== next) el.textContent = next;
}

function setHidden(el, value) {
  const next = !!value;
  if (el && el.hidden !== next) el.hidden = next;
}

function setDisabled(el, value) {
  const next = !!value;
  if (el && el.disabled !== next) el.disabled = next;
}

function setClassName(el, value) {
  if (el && el.className !== value) el.className = value;
}

function setAttr(el, name, value) {
  const next = String(value);
  if (el && el.getAttribute(name) !== next) el.setAttribute(name, next);
}

function parseVaultHttpsUrl(rawDomain) {
  if (typeof rawDomain !== 'string') return null;
  const trimmed = rawDomain.trim();
  if (!trimmed || /^https:\/\/[^/?#]*@/i.test(trimmed)) return null;
  try {
    const candidate = new URL(trimmed);
    if (candidate.protocol === 'https:' && !candidate.username && !candidate.password) return candidate;
  } catch {}
  return null;
}

function normalizeHostForCompare(rawValue) {
  const text = String(rawValue || '').trim();
  if (!text) return '';
  try {
    const candidate = new URL(text.includes('://') ? text : text.startsWith('//') ? 'https:' + text : 'https://' + text);
    return candidate.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  } catch {
    return '';
  }
}

function isIpLiteral(hostname) {
  const clean = String(hostname || '').replace(/^\[|\]$/g, '');
  return /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(clean) || clean.includes(':');
}

const PANEL_PROTECT_FAILED_KEY = 'vw-panel-protect-failed';
const WIZARD_ACTIONS = new Set(['remote-wizard', 'remote-continue', 'remote-oauth-start', 'remote-oauth-complete']);

const THEME_STORAGE_KEY = 'vw-panel-theme';
const THEME_ORDER = ['pro-dark', 'icloud-light', 'titanium'];
const PANEL_THEMES = {
  'pro-dark': { short: '钛金属玻璃', title: 'Pro Dark', subtitle: '钛金属液态玻璃', full: 'Pro Dark · 钛金属液态玻璃', scheme: 'dark' },
  'icloud-light': { short: 'iCloud 浅色', title: 'iCloud', subtitle: '冰川浅色液态玻璃', full: 'iCloud · 冰川浅色液态玻璃', scheme: 'light' },
  titanium: { short: '阳极氧化铝', title: 'Mac Studio', subtitle: '阳极氧化铝', full: 'Mac Studio · 阳极氧化铝', scheme: 'dark' },
};
const OVERVIEW_PROXY_LABELS = {
  caddy: 'Caddy',
  npm: 'NPM',
  nginx: 'Nginx',
  docker_ext: '容器反代',
  host_ext: '宿主机反代',
};
const SECURITY_RING_CIRCUMFERENCE = 150.8;

const PAGE_NAMES = {
  overview: '运行概览',
  vault: '密码库配置',
  mail: '邮件服务',
  proxy: '域名与反代',
  backup: '备份设置',
  targets: '备份目标',
  archives: '备份文件与恢复',
  tasks: '任务与日志',
  settings: '面板设置',
  remote: '远程存储',
  restore: '备份文件与恢复',
  diagnostics: '诊断与状态',
  cleanup: '卸载与清理',
};

const SCOPE_FORMS = {
  core: ['core-form', 'permissions-form', 'mail-form', 'advanced-form', 'push-form', 'core-env-form'],
  backup: ['backup-form', 'notifications-form', 'backup-env-form'],
};

const NEW_PROXY_NETWORKS = {
  caddy: 'caddy_default',
  npm: 'nginx-proxy-manager_default',
  nginx: 'nginx_default',
};

const PROXY_MODES = {
  install: [
    ['caddy', 'Caddy · 自动 HTTPS，配置简单'],
    ['npm', 'Nginx Proxy Manager · 可视化管理'],
    ['nginx', 'Nginx · 自动配置 HTTPS 与续期'],
  ],
  existing: [
    ['docker_ext', '已有容器反代（NPM / Caddy 等）'],
    ['host_ext', '已有宿主机反代（Nginx / Caddy 等）'],
  ],
};

const CRON_PRESETS = new Set(['0 3 * * *', '0 */12 * * *', '0 */6 * * *', '0 * * * *']);

const EXTRA_DEFAULTS = {
  ENABLE_WEBSOCKET: true,
  LOGIN_RATELIMIT_MAX_BURST: '10',
  LOGIN_RATELIMIT_SECONDS: '60',
  WEB_VAULT_ENABLED: true,
  EMERGENCY_ACCESS_ALLOWED: true,
  ENABLE_DB_WAL: true,
  ADMIN_RATELIMIT_MAX_BURST: '5',
  ADMIN_RATELIMIT_SECONDS: '60',
  ADMIN_SESSION_LIFETIME: '20',
  TZ: 'Asia/Shanghai',
};

const BASE_CLOUD_TYPES = [
  { name: 'drive', description: 'Google Drive' },
  { name: 'onedrive', description: 'Microsoft OneDrive' },
  { name: 'dropbox', description: 'Dropbox' },
];

const WIZARD_CHINESE = {
  client_id: '应用 ID（可留空，使用默认应用）',
  client_secret: '应用密钥（可留空）',
  root_folder_id: '保存到哪个文件夹（留空使用云盘根目录）',
  service_account_file: '服务账号文件（个人云盘留空）',
  config_change_team_drive: '是否使用共享云端硬盘',
  config_team_drive: '选择共享云端硬盘',
  config_driveid: '选择要连接的云盘',
  drive_type: '云盘类型',
  config_refresh_token: '是否重新授权云盘',
  config_verification_code: '服务商返回的验证码',
  scope: '允许面板访问哪些文件',
};

const WIZARD_HELP_CHINESE = {
  client_id: '普通使用可直接下一步；只有自己创建了 OAuth 应用时才需要填写。',
  client_secret: '与自定义应用 ID 配套；使用默认应用时留空即可。',
  scope: '备份需要读取和写入文件。请选择符合需要的权限，随后会在服务商页面再次确认。',
  root_folder_id: '不填则使用云盘根目录；备份保存的子目录在备份设置中填写。',
  service_account_file: '个人账号直接留空。服务账号是另一种授权方式，仅在你已准备对应文件时使用。',
  config_change_team_drive: '个人 Google 账号请选择“否，使用我的云端硬盘”；只有使用组织共享云端硬盘时才选择“是”。',
  config_team_drive: '选择组织中的共享云端硬盘。个人云盘请返回并选择“否”。',
};

/* ---------- Unified Application State (No TDZ Hazards) ---------- */

let authEpoch = 0;
let authPhase = 'checking';
let authController = new AbortController();
let authRecheck = null;
let csrf = '';

let cfg = null;
let environment = null;
let settingsSnapshot = null;
let presentationJob = null;
let lastStatus = 0;
let configLoadSeq = 0;
let settingsLoadSeq = 0;
let statusLoadSeq = 0;
let taskPollSeq = 0;
let lastPaintedJobSig = '';
let lastRenderedResultSig = '';
let lastStatusSig = '';
let lastPanelUpdateSig = '';
let lastOverviewVisualsSig = '';

let timer = null;
let refreshing = false;
let taskRunning = false;
let taskStarting = false;
let currentTask = '';
let finishedTask = '';
let trackedTask = null;
let lastSubmittedForm = null;
let lastAutoOpenedTaskKey = '';
let lastSavedOriginsKey = '';
let presentationFrame = 0;

let noticeTimer = null;
let pendingDialog = null;
const dirty = new Set();
const formBaselines = new Map();
const envBaselines = new Map();
const savingForms = new Set();
const activeUploads = new Set();

let tokenState = { id: '', phase: '', message: '' };
let tokenStarting = false;

let proxyLogPreference = '';
let proxySourcePreference = 'auto';
let autoProxyTarget = '';
let lastAutoProxyTarget = '';
let autoInstallMode = 'caddy';
let proxyEnvironment = null;
let proxyDetectionLoading = false;
let proxyDetectionSequence = 0;
let proxyNetworkEdited = false;
let proxyManualNetwork = '';
let externalProxyMethod = '';
let externalNpmEmailTouched = false;
let npmCredentialsSequence = 0;

let panelProxyOptions = [];
let panelProxyScanning = false;
let panelProxyChecked = false;
let panelProxySequence = 0;
let panelDomainSubmitting = false;
let panelProxyMethod = '';
let panelRepair = null;
let panelEditing = false;
let panelRepairChecking = false;
let panelPortProtecting = false;

let cursor = 0;
let generation = '';
let raw = '';
let consoleRunning = false;
let hiddenInput = false;
let lastConsoleEcho = true;
let consolePollPromise = null;
let consolePollQueued = false;
let consoleEpoch = 0;

let wizardId = '';
let wizardJobId = '';
let wizardEditingName = '';
let browserOAuthWizard = '';
let resultSeen = '';
let lastLive = 0;
let serviceLogLoading = false;
let serviceLogSequence = 0;
let remoteBrowse = {};
let presetSubmitted = null;
let storageDraftBaseline = null;
let storageSubmittedDraft = null;
let storageDraftGeneration = 0;
let storageSubmittedGeneration = 0;
let storageConfigSequence = 0;
let storageProviders = [];
let storageTypesLoading = false;
let storageTypesReady = false;

let panelUpdating = false;
let checkingUpdates = false;
let panelUpdateInfo = null;
let updateWatch = null;
let loadedPanelBuild = '';
let upgradeTargetBuild = '';
let panelReloadPending = false;
let versionPopoverOpen = false;
let updateCheckError = '';

const environmentEditors = new Map();
const workspaceNoticeHome = $('notice').parentElement;

/* ==========================================================================
   1. Clipboard, Password Toggles & Mobile Drawer Helpers
   ========================================================================== */

function activeModalDialog() {
  const action = $('action-dialog');
  if (action?.open) return action;
  const openDialogs = Array.from(document.querySelectorAll('dialog[open]'));
  return openDialogs[openDialogs.length - 1] || null;
}

function syncDialogScrollLock() {
  document.body.classList.toggle('dialog-open', !!document.querySelector('dialog[open]'));
}

function isOutsideDialog(dialog, event) {
  const rect = dialog.getBoundingClientRect();
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
}

function bindDialogBackdropClose(dialog, onClose) {
  let pointerDownOutside = false;
  dialog.addEventListener('pointerdown', event => {
    pointerDownOutside = event.target === dialog && isOutsideDialog(dialog, event);
  });
  dialog.addEventListener('click', event => {
    const startedOutside = pointerDownOutside;
    pointerDownOutside = false;
    if (startedOutside && event.target === dialog && isOutsideDialog(dialog, event)) {
      onClose();
    }
  });
}

function normalizePanelTheme(value) {
  return Object.hasOwn(PANEL_THEMES, value) ? value : 'pro-dark';
}

function readSavedPanelTheme() {
  try {
    return normalizePanelTheme(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'pro-dark';
  }
}

function applyPanelTheme(theme, { persist = true, notify = false } = {}) {
  const next = normalizePanelTheme(theme);
  const meta = PANEL_THEMES[next];
  document.documentElement.dataset.theme = next;
  const schemeMeta = document.querySelector('meta[name="color-scheme"]');
  if (schemeMeta) schemeMeta.setAttribute('content', meta.scheme);
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {}
  }
  document.querySelectorAll('[data-theme-choice]').forEach(btn => {
    btn.setAttribute('aria-checked', String(btn.dataset.themeChoice === next));
  });
  const quickLabel = $('theme-quick-label');
  if (quickLabel) quickLabel.textContent = meta.short;
  const activeBadge = $('appearance-active-badge');
  if (activeBadge) activeBadge.textContent = '当前：' + meta.short;
  const quickBtn = $('theme-quick-toggle');
  if (quickBtn) {
    const tip = '当前材质：' + meta.full + '（点击选择外观材质）';
    quickBtn.title = tip;
    quickBtn.setAttribute('aria-label', tip);
  }
  if (notify && authPhase === 'authenticated') {
    notice('已切换外观材质：' + meta.full, false, { kind: 'info' });
  }
}

let themeQuickMenu = null;
let themeQuickItems = [];
let themeQuickActiveIdx = -1;

function isThemeQuickMenuOpen() {
  return Boolean(themeQuickMenu && !themeQuickMenu.hidden);
}

function setThemeQuickHighlight(index) {
  if (!themeQuickItems.length) {
    themeQuickActiveIdx = -1;
    return;
  }
  themeQuickActiveIdx = (index + themeQuickItems.length) % themeQuickItems.length;
  themeQuickItems.forEach((btn, i) => {
    btn.classList.toggle('is-active', i === themeQuickActiveIdx);
  });
}

function ensureThemeQuickMenu() {
  if (themeQuickMenu) return themeQuickMenu;
  const menu = document.createElement('div');
  menu.id = 'theme-quick-menu';
  menu.className = 'theme-quick-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', '选择外观材质');
  menu.tabIndex = -1;
  if (supportsPopoverApi) menu.setAttribute('popover', 'manual');
  menu.hidden = true;

  const heading = document.createElement('div');
  heading.className = 'theme-quick-heading';
  heading.textContent = '外观与材质';
  menu.append(heading);

  themeQuickItems = THEME_ORDER.map((id, idx) => {
    const meta = PANEL_THEMES[id];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-quick-item';
    btn.setAttribute('role', 'menuitemradio');
    btn.setAttribute('aria-checked', 'false');
    btn.dataset.themeChoice = id;

    const swatch = document.createElement('span');
    swatch.className = 'theme-quick-swatch swatch-' + id;
    swatch.setAttribute('aria-hidden', 'true');

    const copy = document.createElement('span');
    copy.className = 'theme-quick-copy';
    const title = document.createElement('strong');
    title.textContent = meta.title;
    const subtitle = document.createElement('small');
    subtitle.textContent = meta.subtitle;
    copy.append(title, subtitle);

    const check = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    check.setAttribute('class', 'theme-quick-check');
    check.setAttribute('viewBox', '0 0 24 24');
    check.setAttribute('fill', 'none');
    check.setAttribute('stroke', 'currentColor');
    check.setAttribute('stroke-width', '2.6');
    check.setAttribute('stroke-linecap', 'round');
    check.setAttribute('stroke-linejoin', 'round');
    check.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M5 12.5 10 17.5 19 7');
    check.append(path);

    btn.addEventListener('pointerenter', () => setThemeQuickHighlight(idx));
    btn.append(swatch, copy, check);
    menu.append(btn);
    return btn;
  });

  document.body.append(menu);
  themeQuickMenu = menu;
  return menu;
}

function closeThemeQuickMenu({ restoreFocus = false } = {}) {
  const trigger = $('theme-quick-toggle');
  if (trigger) trigger.setAttribute('aria-expanded', 'false');
  themeQuickActiveIdx = -1;
  themeQuickItems.forEach(btn => btn.classList.remove('is-active'));
  if (!themeQuickMenu) return;
  if (supportsPopoverApi) {
    try {
      if (themeQuickMenu.matches(':popover-open')) themeQuickMenu.hidePopover();
    } catch {}
  }
  themeQuickMenu.hidden = true;
  if (restoreFocus && trigger && trigger.isConnected) {
    trigger.focus({ preventScroll: true });
  }
}

function openThemeQuickMenu() {
  const trigger = $('theme-quick-toggle');
  if (!trigger) return;
  if (isThemeQuickMenuOpen()) {
    closeThemeQuickMenu({ restoreFocus: true });
    return;
  }
  closeGlassSelect();
  const menu = ensureThemeQuickMenu();
  const current = normalizePanelTheme(document.documentElement.dataset.theme);
  themeQuickItems.forEach(btn => {
    btn.setAttribute('aria-checked', String(btn.dataset.themeChoice === current));
  });
  menu.hidden = false;
  if (supportsPopoverApi) {
    try {
      if (!menu.matches(':popover-open')) menu.showPopover();
    } catch {}
  }
  const rect = trigger.getBoundingClientRect();
  const topbarBottom = trigger.closest('.topbar')?.getBoundingClientRect().bottom || rect.bottom;
  const menuW = menu.offsetWidth || 248;
  const menuH = menu.offsetHeight || 176;
  const left = Math.max(8, Math.min(rect.right - menuW, window.innerWidth - menuW - 8));
  const belowTop = Math.max(rect.bottom + 6, topbarBottom + 6);
  const top = belowTop + menuH <= window.innerHeight - 8 ? belowTop : Math.max(8, rect.top - menuH - 6);
  menu.style.left = Math.round(left) + 'px';
  menu.style.top = Math.round(top) + 'px';
  trigger.setAttribute('aria-expanded', 'true');
  const currentIdx = Math.max(0, THEME_ORDER.indexOf(current));
  setThemeQuickHighlight(currentIdx);
}

function getFixedContainingOrigin(host) {
  if (!host || host === document.body || host === document.documentElement) return { left: 0, top: 0 };
  const style = getComputedStyle(host);
  const createsBlock =
    (style.backdropFilter && style.backdropFilter !== 'none') ||
    (style.webkitBackdropFilter && style.webkitBackdropFilter !== 'none') ||
    (style.transform && style.transform !== 'none');
  if (!createsBlock) return { left: 0, top: 0 };
  const rect = host.getBoundingClientRect();
  return {
    left: rect.left + (parseFloat(style.borderLeftWidth) || 0),
    top: rect.top + (parseFloat(style.borderTopWidth) || 0),
  };
}

let activeGlassSelect = null;
let glassSelectMenu = null;
let glassSelectItems = [];
let glassSelectActiveIdx = -1;
let glassSelectTypeBuf = '';
let glassSelectTypeTimer = 0;
let glassSelectOptionSig = '';

const supportsPopoverApi = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';

function ensureGlassSelectMenu() {
  if (glassSelectMenu) return glassSelectMenu;
  const menu = document.createElement('div');
  menu.id = 'glass-select-menu';
  menu.className = 'glass-select-menu';
  menu.setAttribute('role', 'listbox');
  menu.tabIndex = -1;
  if (supportsPopoverApi) menu.setAttribute('popover', 'manual');
  menu.hidden = true;
  document.body.append(menu);
  glassSelectMenu = menu;
  return menu;
}

function isGlassSelectEligible(node) {
  if (
    !(node instanceof HTMLSelectElement) ||
    node.multiple ||
    node.size > 1 ||
    node.disabled ||
    node.options.length === 0
  ) {
    return false;
  }
  if (!supportsPopoverApi && node.closest('dialog[open]')) return false;
  return true;
}

function setGlassSelectHighlight(index, scroll = true) {
  if (!glassSelectItems.length) {
    glassSelectActiveIdx = -1;
    return;
  }
  glassSelectItems.forEach((btn, i) => {
    btn.classList.toggle('is-active', i === index);
  });
  glassSelectActiveIdx = index;
  if (scroll && index >= 0 && glassSelectItems[index] && glassSelectMenu) {
    const item = glassSelectItems[index];
    const itemTop = item.offsetTop;
    const itemBottom = itemTop + item.offsetHeight;
    if (itemTop < glassSelectMenu.scrollTop) {
      glassSelectMenu.scrollTop = Math.max(0, itemTop - 5);
    } else if (itemBottom > glassSelectMenu.scrollTop + glassSelectMenu.clientHeight) {
      glassSelectMenu.scrollTop = itemBottom - glassSelectMenu.clientHeight + 5;
    }
  }
}

function moveGlassSelectHighlight(delta) {
  if (!glassSelectItems.length) return;
  const count = glassSelectItems.length;
  let idx = glassSelectActiveIdx;
  for (let step = 0; step < count; step++) {
    idx = (idx + delta + count) % count;
    if (!glassSelectItems[idx].disabled) {
      setGlassSelectHighlight(idx, true);
      return;
    }
  }
}

function closeGlassSelect({ restoreFocus = false } = {}) {
  const prev = activeGlassSelect;
  activeGlassSelect = null;
  glassSelectItems = [];
  glassSelectActiveIdx = -1;
  glassSelectTypeBuf = '';
  glassSelectOptionSig = '';
  if (prev) {
    delete prev.dataset.glassOpen;
    prev.setAttribute('aria-expanded', 'false');
    if (restoreFocus && prev.isConnected && !prev.disabled) {
      prev.focus({ preventScroll: true });
    }
  }
  if (glassSelectMenu) {
    if (supportsPopoverApi) {
      try {
        if (glassSelectMenu.matches(':popover-open')) glassSelectMenu.hidePopover();
      } catch {}
    }
    glassSelectMenu.classList.remove('is-live-updated');
    glassSelectMenu.hidden = true;
    glassSelectMenu.replaceChildren();
    if (glassSelectMenu.parentElement !== document.body) {
      document.body.append(glassSelectMenu);
    }
  }
}

function commitGlassSelectOption(optionValue) {
  const select = activeGlassSelect;
  if (!select) return;
  const validOption = Array.from(select.options).some(
    o => o.value === optionValue && !o.hidden && !o.disabled && !o.parentElement?.disabled
  );
  if (!select.isConnected || select.disabled || !validOption) {
    closeGlassSelect();
    return;
  }
  const changed = select.value !== optionValue;
  select.value = optionValue;
  closeGlassSelect({ restoreFocus: true });
  if (changed) {
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function setStyleProp(el, prop, value) {
  if (el.style[prop] !== value) el.style[prop] = value;
}

function positionGlassSelectMenu(select, menu, { inPlace = false } = {}) {
  const host = select.closest('dialog[open]') || document.body;
  if (menu.parentElement !== host) {
    if (supportsPopoverApi) {
      try {
        if (menu.matches(':popover-open')) menu.hidePopover();
      } catch {}
    }
    host.append(menu);
  }
  if (!inPlace || menu.hidden) menu.hidden = false;
  let inTopLayer = false;
  if (supportsPopoverApi) {
    try {
      inTopLayer = menu.matches(':popover-open');
      if (!inTopLayer) {
        menu.showPopover();
        inTopLayer = menu.matches(':popover-open');
      }
    } catch {
      inTopLayer = false;
    }
  }
  const rect = select.getBoundingClientRect();
  const origin = inTopLayer ? { left: 0, top: 0 } : getFixedContainingOrigin(host);
  const minWidth = Math.min(Math.max(Math.round(rect.width), 176), Math.max(176, innerWidth - 16));
  const maxWidth = Math.min(Math.max(minWidth, 440), Math.max(176, innerWidth - 16));
  setStyleProp(menu, 'minWidth', minWidth + 'px');
  setStyleProp(menu, 'maxWidth', maxWidth + 'px');
  menu.style.width = 'max-content';
  const width = Math.min(maxWidth, Math.max(minWidth, Math.ceil(menu.getBoundingClientRect().width)));
  setStyleProp(menu, 'width', width + 'px');
  menu.style.maxHeight = '';
  const measuredHeight = Math.min(menu.scrollHeight + 2, 340);
  const spaceBelow = innerHeight - rect.bottom - 14;
  const spaceAbove = rect.top - 14;
  const openAbove = spaceBelow < Math.min(measuredHeight, 180) && spaceAbove > spaceBelow;
  const maxHeight = Math.max(96, Math.min(340, openAbove ? spaceAbove : spaceBelow));
  setStyleProp(menu, 'maxHeight', maxHeight + 'px');
  const actualHeight = Math.min(menu.scrollHeight + 2, maxHeight);
  const left = Math.max(8, Math.min(rect.left, innerWidth - width - 8));
  const top = openAbove ? Math.max(8, rect.top - actualHeight - 6) : Math.min(innerHeight - actualHeight - 8, rect.bottom + 6);
  menu.classList.toggle('is-above', openAbove);
  setStyleProp(menu, 'left', Math.round(left - origin.left) + 'px');
  setStyleProp(menu, 'top', Math.round(top - origin.top) + 'px');
}

function glassSelectSignature(select) {
  const parts = ['v=' + select.value];
  for (const child of select.children) {
    if (child.tagName === 'OPTGROUP') {
      if (child.hidden) continue;
      parts.push('g:' + (child.label || '') + '|' + (child.disabled ? '1' : '0'));
      for (const opt of child.children) {
        if (opt.tagName === 'OPTION' && !opt.hidden) {
          parts.push(
            'o:' + opt.value + '|' + (opt.textContent || opt.label || '') + '|' + (opt.disabled || child.disabled ? '1' : '0')
          );
        }
      }
    } else if (child.tagName === 'OPTION' && !child.hidden) {
      parts.push('o:' + child.value + '|' + (child.textContent || child.label || '') + '|' + (child.disabled ? '1' : '0'));
    }
  }
  return parts.join('\n');
}

function buildGlassSelectFragment(select) {
  const frag = document.createDocumentFragment();
  const buttons = [];
  let selectedIdx = -1;

  const appendOption = (opt, groupDisabled = false) => {
    if (opt.hidden) return;
    const isDisabled = !!opt.disabled || groupDisabled;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'glass-select-option';
    btn.setAttribute('role', 'option');
    btn.dataset.optionValue = opt.value;
    const isSelected = opt.value === select.value;
    btn.setAttribute('aria-selected', String(isSelected));
    btn.disabled = isDisabled;
    const check = document.createElement('span');
    check.className = 'glass-select-check';
    check.setAttribute('aria-hidden', 'true');
    if (isSelected) {
      const svg = createSvgNode('svg', {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '2.6',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      });
      svg.append(createSvgNode('path', { d: 'm5 12 5 5L20 7' }));
      check.append(svg);
    }
    const label = document.createElement('span');
    label.className = 'glass-select-label';
    label.textContent = opt.textContent || opt.label || '';
    btn.append(check, label);
    const myIdx = buttons.length;
    if (isSelected && !isDisabled) selectedIdx = myIdx;
    btn.addEventListener('pointerenter', () => {
      if (!btn.disabled) setGlassSelectHighlight(myIdx, false);
    });
    btn.addEventListener('mousedown', event => {
      event.preventDefault();
    });
    btn.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (!btn.disabled) commitGlassSelectOption(opt.value);
    });
    buttons.push(btn);
    frag.append(btn);
  };

  for (const child of select.children) {
    if (child.tagName === 'OPTGROUP') {
      if (child.hidden) continue;
      const heading = document.createElement('div');
      heading.className = 'glass-select-group';
      heading.textContent = child.label || '';
      frag.append(heading);
      for (const opt of child.children) {
        if (opt.tagName === 'OPTION') appendOption(opt, !!child.disabled);
      }
    } else if (child.tagName === 'OPTION') {
      appendOption(child, false);
    }
  }
  return { frag, buttons, selectedIdx };
}

function openGlassSelect(select) {
  if (!isGlassSelectEligible(select)) return;
  if (activeGlassSelect === select) {
    closeGlassSelect({ restoreFocus: true });
    return;
  }
  closeGlassSelect();
  const menu = ensureGlassSelectMenu();
  const { frag, buttons, selectedIdx } = buildGlassSelectFragment(select);
  if (!buttons.length) return;
  menu.classList.remove('is-live-updated');
  menu.replaceChildren(frag);
  activeGlassSelect = select;
  glassSelectItems = buttons;
  glassSelectOptionSig = glassSelectSignature(select);
  select.dataset.glassOpen = 'true';
  select.setAttribute('aria-expanded', 'true');
  positionGlassSelectMenu(select, menu);
  const firstEnabled = selectedIdx >= 0 ? selectedIdx : buttons.findIndex(b => !b.disabled);
  setGlassSelectHighlight(firstEnabled, true);
}

function refreshOpenGlassSelect(select) {
  if (!select || activeGlassSelect !== select || !glassSelectMenu) return;
  if (!select.isConnected || !isGlassSelectEligible(select)) {
    closeGlassSelect();
    return;
  }
  const nextSig = glassSelectSignature(select);
  if (nextSig === glassSelectOptionSig) return;
  const prevScrollTop = glassSelectMenu.scrollTop;
  const prevActiveValue = glassSelectItems[glassSelectActiveIdx]?.dataset.optionValue;
  const { frag, buttons, selectedIdx } = buildGlassSelectFragment(select);
  if (!buttons.length) {
    closeGlassSelect();
    return;
  }
  glassSelectOptionSig = nextSig;
  glassSelectMenu.classList.add('is-live-updated');
  glassSelectMenu.replaceChildren(frag);
  glassSelectItems = buttons;
  positionGlassSelectMenu(select, glassSelectMenu, { inPlace: true });
  const maxScroll = Math.max(0, glassSelectMenu.scrollHeight - glassSelectMenu.clientHeight);
  glassSelectMenu.scrollTop = Math.min(prevScrollTop, maxScroll);
  let nextIdx =
    prevActiveValue !== undefined
      ? buttons.findIndex(b => !b.disabled && b.dataset.optionValue === prevActiveValue)
      : -1;
  if (nextIdx < 0) nextIdx = selectedIdx >= 0 ? selectedIdx : buttons.findIndex(b => !b.disabled);
  setGlassSelectHighlight(nextIdx, false);
}

function initGlassSelectPopovers() {
  document.addEventListener('mousedown', event => {
    if (event.button !== 0) return;
    if (isGlassSelectEligible(event.target)) {
      closeThemeQuickMenu();
      event.preventDefault();
      event.target.focus({ preventScroll: true });
      openGlassSelect(event.target);
    }
  });
  document.addEventListener('pointerdown', event => {
    if (isThemeQuickMenuOpen() && themeQuickMenu) {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest('#theme-quick-toggle') && !themeQuickMenu.contains(event.target)) {
        closeThemeQuickMenu();
      }
    }
    if (!activeGlassSelect || !glassSelectMenu) return;
    if (event.target === activeGlassSelect || glassSelectMenu.contains(event.target)) return;
    closeGlassSelect();
  });
  document.addEventListener(
    'keydown',
    event => {
      if (isThemeQuickMenuOpen()) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          closeThemeQuickMenu({ restoreFocus: true });
          return;
        }
        if (event.key === 'Tab') {
          closeThemeQuickMenu();
          return;
        }
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setThemeQuickHighlight(themeQuickActiveIdx + 1);
          return;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setThemeQuickHighlight(themeQuickActiveIdx - 1);
          return;
        }
        if (event.key === 'Home') {
          event.preventDefault();
          setThemeQuickHighlight(0);
          return;
        }
        if (event.key === 'End') {
          event.preventDefault();
          setThemeQuickHighlight(themeQuickItems.length - 1);
          return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          themeQuickItems[themeQuickActiveIdx]?.click();
          return;
        }
      } else if (event.target?.id === 'theme-quick-toggle' && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        openThemeQuickMenu();
        return;
      }
      if (activeGlassSelect) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          closeGlassSelect({ restoreFocus: true });
          return;
        }
        if (event.key === 'Tab') {
          closeGlassSelect();
          return;
        }
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          moveGlassSelectHighlight(1);
          return;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          moveGlassSelectHighlight(-1);
          return;
        }
        if (event.key === 'Home') {
          event.preventDefault();
          setGlassSelectHighlight(
            glassSelectItems.findIndex(b => !b.disabled),
            true
          );
          return;
        }
        if (event.key === 'End') {
          event.preventDefault();
          for (let i = glassSelectItems.length - 1; i >= 0; i--) {
            if (!glassSelectItems[i].disabled) {
              setGlassSelectHighlight(i, true);
              break;
            }
          }
          return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          const btn = glassSelectItems[glassSelectActiveIdx];
          if (btn && !btn.disabled) btn.click();
          return;
        }
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          glassSelectTypeBuf += event.key.toLowerCase();
          clearTimeout(glassSelectTypeTimer);
          glassSelectTypeTimer = setTimeout(() => {
            glassSelectTypeBuf = '';
          }, 550);
          const match = glassSelectItems.findIndex(
            b => !b.disabled && (b.textContent || '').trim().toLowerCase().startsWith(glassSelectTypeBuf)
          );
          if (match >= 0) setGlassSelectHighlight(match, true);
          return;
        }
      } else if (isGlassSelectEligible(event.target) && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        openGlassSelect(event.target);
      }
    },
    true
  );
  addEventListener('resize', () => {
    if (activeGlassSelect) closeGlassSelect();
    if (isThemeQuickMenuOpen()) closeThemeQuickMenu();
  });
  addEventListener(
    'scroll',
    event => {
      const target = event.target;
      if (isThemeQuickMenuOpen()) {
        const toggle = $('theme-quick-toggle');
        if (target === document || (target instanceof Node && toggle && target.contains(toggle))) {
          closeThemeQuickMenu();
        }
      }
      if (!activeGlassSelect || !glassSelectMenu) return;
      if (target === glassSelectMenu || (target instanceof Node && glassSelectMenu.contains(target))) return;
      if (target === document || (target instanceof Node && target.contains(activeGlassSelect))) {
        closeGlassSelect();
      }
    },
    { capture: true, passive: true }
  );
  addEventListener('hashchange', () => {
    closeGlassSelect();
    closeThemeQuickMenu();
  });
  document.addEventListener(
    'close',
    () => {
      closeGlassSelect();
      closeThemeQuickMenu();
    },
    true
  );
}

function initSpecularGlassGlare() {
  if (!window.matchMedia?.('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return;
  let frame = 0;
  let pendingTile = null;
  let pendingX = 0;
  let pendingY = 0;
  document.addEventListener(
    'pointermove',
    event => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const tile = target.closest('.glass-tile');
      if (!tile) return;
      pendingTile = tile;
      pendingX = event.clientX;
      pendingY = event.clientY;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!pendingTile || !pendingTile.isConnected) return;
        const rect = pendingTile.getBoundingClientRect();
        pendingTile.style.setProperty('--mx', (pendingX - rect.left).toFixed(1) + 'px');
        pendingTile.style.setProperty('--my', (pendingY - rect.top).toFixed(1) + 'px');
      });
    },
    { passive: true }
  );
}

function createSvgNode(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function populatePasswordEyeIcons(button) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.9',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  };
  const eye = createSvgNode('svg', { ...common, class: 'icon-eye' });
  eye.append(
    createSvgNode('path', { d: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z' }),
    createSvgNode('circle', { cx: '12', cy: '12', r: '3' })
  );
  const eyeOff = createSvgNode('svg', { ...common, class: 'icon-eye-off' });
  eyeOff.append(
    createSvgNode('path', { d: 'M9.88 9.88a3 3 0 1 0 4.24 4.24' }),
    createSvgNode('path', { d: 'M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68' }),
    createSvgNode('path', { d: 'M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61' }),
    createSvgNode('line', { x1: '2', x2: '22', y1: '2', y2: '22' })
  );
  button.replaceChildren(eye, eyeOff);
}

function passwordInputs(scope = document) {
  if (!scope) return [];
  return Array.from(scope.querySelectorAll('input[type="password"],input[data-password-field]'));
}

function resetPasswordVisibility(scope = document) {
  if (!scope) return;
  for (const input of passwordInputs(scope)) {
    input.type = 'password';
  }
  for (const toggleBtn of scope.querySelectorAll('[data-toggle-password]')) {
    toggleBtn.setAttribute('aria-pressed', 'false');
    toggleBtn.setAttribute('aria-label', '显示密码');
    if (!toggleBtn.querySelector('svg')) populatePasswordEyeIcons(toggleBtn);
    const target = $(toggleBtn.dataset.togglePassword);
    if (target && (scope === document || scope.contains(target))) target.type = 'password';
  }
}

function clearPasswordInputs(scope = document) {
  if (!scope) return;
  for (const input of passwordInputs(scope)) {
    input.value = '';
  }
  resetPasswordVisibility(scope);
}

async function copyTextValue(value, onDone) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const prevFocus = document.activeElement;
      const host = activeModalDialog() || document.body;
      const temp = document.createElement('textarea');
      temp.value = value;
      temp.setAttribute('readonly', '');
      temp.style.position = 'fixed';
      temp.style.top = '0';
      temp.style.left = '-9999px';
      temp.style.opacity = '0';
      host.append(temp);
      temp.focus({ preventScroll: true });
      temp.select();
      const ok = document.execCommand('copy');
      temp.remove();
      if (prevFocus instanceof HTMLElement && prevFocus.isConnected && prevFocus.checkVisibility?.()) {
        prevFocus.focus({ preventScroll: true });
      }
      if (!ok) throw new Error();
    }
    if (onDone) onDone(true);
    else notice('已复制到剪贴板。');
  } catch {
    if (onDone) onDone(false);
    else notice('复制失败，请手动选中复制。', true);
  }
}

document.addEventListener('click', event => {
  const themeChoice = event.target.closest('[data-theme-choice]');
  if (themeChoice) {
    const fromQuickMenu = Boolean(themeQuickMenu && themeQuickMenu.contains(themeChoice));
    const current = normalizePanelTheme(document.documentElement.dataset.theme);
    const next = normalizePanelTheme(themeChoice.dataset.themeChoice);
    applyPanelTheme(next, { persist: true, notify: current !== next });
    if (fromQuickMenu) closeThemeQuickMenu({ restoreFocus: true });
    return;
  }

  if (event.target.closest('#theme-quick-toggle')) {
    openThemeQuickMenu();
    return;
  }

  const toggleBtn = event.target.closest('[data-toggle-password]');
  if (toggleBtn) {
    const input = $(toggleBtn.dataset.togglePassword);
    if (!input) return;
    input.dataset.passwordField = 'true';
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    toggleBtn.setAttribute('aria-pressed', String(!showing));
    toggleBtn.setAttribute('aria-label', showing ? '显示密码' : '隐藏密码');
    if (!toggleBtn.querySelector('svg')) populatePasswordEyeIcons(toggleBtn);
    return;
  }

  const copyTextBtn = event.target.closest('[data-copy-text]');
  if (copyTextBtn) {
    const source = $(copyTextBtn.dataset.copyText);
    if (source?.textContent) copyTextValue(source.textContent.trim());
    return;
  }

  const copyRouteBtn = event.target.closest('[data-copy-route]');
  if (copyRouteBtn) {
    const field = $(copyRouteBtn.dataset.copyRoute);
    if (!field) return;
    copyTextValue(field.value, ok => {
      if ($('external-copy-result') && copyRouteBtn.closest('#external-proxy-card')) {
        $('external-copy-result').textContent = ok ? '已复制到剪贴板。' : '请选中上方内容手动复制。';
      } else {
        notice(ok ? '已复制到剪贴板。' : '请选中内容手动复制。', !ok);
      }
      if (!ok) {
        field.focus();
        field.select();
      }
    });
  }
});

function setMobileNav(open) {
  document.body.classList.toggle('nav-open', open);
  $('nav-backdrop').hidden = !open;
  $('nav-toggle')?.setAttribute('aria-expanded', String(open));
  if (!open && versionPopoverOpen) setVersionPopover(false);
}

const desktopNavMedia = window.matchMedia('(min-width: 841px)');
desktopNavMedia.addEventListener?.('change', event => {
  if (event.matches && document.body.classList.contains('nav-open')) setMobileNav(false);
});

$('nav-toggle')?.addEventListener('click', () => setMobileNav(!document.body.classList.contains('nav-open')));
$('nav-close')?.addEventListener('click', () => setMobileNav(false));
$('nav-backdrop')?.addEventListener('click', () => setMobileNav(false));
document.querySelector('aside nav')?.addEventListener('click', event => {
  if (event.target.closest('a[data-page]')) setMobileNav(false);
});

/* ==========================================================================
   2. Toast Notifications & Action Dialogs
   ========================================================================== */

function mountNotice() {
  const noticeEl = $('notice');
  const target = activeModalDialog() || workspaceNoticeHome;
  if (noticeEl.parentElement !== target) target.append(noticeEl);
}

function dismissActionDialog(value = false) {
  const pending = pendingDialog;
  if (!pending) return;
  pendingDialog = null;
  $('action-dialog').close();
  syncDialogScrollLock();
  $('action-dialog-input').value = '';
  mountNotice();
  pending.resolve(pending.input ? (typeof value === 'string' ? value : null) : value === true);
  if (pending.focus?.isConnected && pending.focus.checkVisibility()) {
    pending.focus.focus({ preventScroll: true });
  }
}

function actionDialog(message, options = {}) {
  if (pendingDialog || authPhase !== 'authenticated') {
    return Promise.resolve(options.input ? null : false);
  }
  return new Promise(resolve => {
    pendingDialog = { resolve, input: !!options.input, expected: options.expected, focus: document.activeElement };
    const dialog = $('action-dialog');
    const field = $('action-dialog-input');
    $('action-dialog-title').textContent = options.title || '确认操作';
    $('action-dialog-message').textContent = message;
    dialog.classList.toggle('is-danger', !!options.danger);
    $('action-dialog-icon').textContent = options.danger ? '!' : '↗';
    $('action-dialog-accept').className = options.danger ? 'danger' : 'primary';
    $('action-dialog-accept').textContent = options.accept || '确认';
    $('action-dialog-field').hidden = !options.input;
    field.disabled = !options.input;
    field.value = '';
    field.placeholder = options.placeholder || '';
    field.removeAttribute('aria-invalid');
    $('action-dialog-label').textContent = options.inputLabel || '确认内容';
    $('action-dialog-error').hidden = true;
    $('action-dialog-error').textContent = '';
    dialog.showModal();
    syncDialogScrollLock();
    mountNotice();
    (options.input ? field : options.danger ? $('action-dialog-cancel') : $('action-dialog-accept')).focus({ preventScroll: true });
  });
}

function confirmDialog(message, options = {}) {
  return actionDialog(message, options);
}

function promptDialog(message, options = {}) {
  return actionDialog(message, { ...options, input: true });
}

$('action-dialog-cancel').onclick = () => dismissActionDialog();
$('action-dialog-close').onclick = () => dismissActionDialog();
$('action-dialog').addEventListener('cancel', event => {
  event.preventDefault();
  dismissActionDialog();
});
$('action-dialog').addEventListener('close', () => {
  if (!$('action-dialog').open) dismissActionDialog();
});
bindDialogBackdropClose($('action-dialog'), () => dismissActionDialog());

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('nav-open')) {
    if (document.querySelector('dialog[open]')) return;
    setMobileNav(false);
    return;
  }
  if (event.key !== 'Tab' || !pendingDialog || !$('action-dialog').open) return;
  const items = Array.from(
    $('action-dialog').querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]')
  ).filter(item => item.checkVisibility());
  const first = items[0];
  const last = items[items.length - 1];
  if (!first) return;
  if (!$('action-dialog').contains(document.activeElement)) {
    event.preventDefault();
    first.focus();
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}, true);

$('action-dialog-input').oninput = () => {
  $('action-dialog-input').removeAttribute('aria-invalid');
  $('action-dialog-error').hidden = true;
};

$('action-dialog-form').onsubmit = event => {
  event.preventDefault();
  if (!pendingDialog) return;
  if (pendingDialog.input) {
    const value = $('action-dialog-input').value.trim();
    if (!value || (pendingDialog.expected && value !== pendingDialog.expected)) {
      $('action-dialog-error').textContent = pendingDialog.expected
        ? '请输入 ' + pendingDialog.expected + ' 以确认。'
        : '请填写确认内容。';
      $('action-dialog-error').hidden = false;
      $('action-dialog-input').setAttribute('aria-invalid', 'true');
      $('action-dialog-input').focus();
      return;
    }
    dismissActionDialog(value);
  } else {
    dismissActionDialog(true);
  }
};

function isAuthMessage(message) {
  return typeof message === 'string' && /^请先登录[。.!！]?$/.test(message.trim());
}

function notice(message, error = false, options = {}) {
  if (error && isAuthMessage(message) && authPhase === 'authenticated') {
    notice('正在确认登录状态…', false, { kind: 'loading' });
    reconcileAuthNotice();
    return;
  }
  if (authPhase !== 'authenticated') {
    message = '';
    error = false;
  }
  clearTimeout(noticeTimer);
  const box = $('notice');
  box.replaceChildren();
  box.hidden = !message;
  if (!message) return;
  mountNotice();

  const kind = error ? 'error' : options.kind || (/^(请|有|未|暂|当前)/.test(message) ? 'info' : 'success');
  box.className = 'toast ' + kind;
  box.setAttribute('role', error ? 'alert' : 'status');

  const icon = document.createElement('span');
  icon.className = 'toast-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = kind === 'loading' ? '' : kind === 'error' ? '!' : kind === 'success' ? '✓' : 'i';

  const text = document.createElement('span');
  text.id = 'notice-message';
  text.textContent = message;
  box.append(icon, text);

  if (options.detail) {
    const detail = document.createElement('button');
    detail.type = 'button';
    detail.className = 'toast-detail';
    detail.textContent = options.detailLabel || '查看失败详情';
    detail.onclick = event => {
      event.stopPropagation();
      if (options.onDetail) {
        options.onDetail();
      } else {
        closeWorkspaceDialogs();
        location.hash = 'tasks';
        route();
        $('task-details').open = true;
      }
    };
    box.append(detail);
  }

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close';
  close.setAttribute('aria-label', '关闭提示');
  close.textContent = '×';
  close.onclick = () => notice('');
  box.append(close);

  if (!options.persistent && (kind === 'success' || kind === 'info')) {
    noticeTimer = setTimeout(() => notice(''), 5000);
  }
}

/* ==========================================================================
   3. Session & API Client
   ========================================================================== */

function sessionChanged() {
  const error = new Error('');
  error.name = 'SessionChanged';
  return error;
}

function isSessionTransition(error) {
  return error?.name === 'SessionChanged';
}

function invalidateAuth(phase) {
  dismissActionDialog();
  closeGlassSelect();
  closeThemeQuickMenu();
  setMobileNav(false);
  resetLocalStorageWizard({ clearDraft: true });
  presetSubmitted = null;
  trackedTask = null;
  taskStarting = false;
  lastAutoOpenedTaskKey = '';
  lastSavedOriginsKey = '';
  lastPaintedJobSig = '';
  lastRenderedResultSig = '';
  resultSeen = '';
  lastStatusSig = '';
  lastPanelUpdateSig = '';
  lastSecurityChecklistKey = '';
  lastOverviewTargetsKey = '';
  lastArchiveLegendKey = '';
  lastOverviewVisualsSig = '';
  configLoadSeq++;
  settingsLoadSeq++;
  statusLoadSeq++;
  taskPollSeq++;
  savingForms.clear();
  externalProxyMethod = '';
  externalNpmEmailTouched = false;
  npmCredentialsSequence++;
  $('external-npm-form').reset();
  clearPasswordInputs($('external-npm-form'));
  clearPasswordInputs($('domain-form'));
  $('external-copy-result').textContent = '';
  tokenState = { id: '', phase: '', message: '' };
  tokenStarting = false;
  setVersionPopover(false);
  authEpoch++;
  authController.abort();
  authController = new AbortController();
  authPhase = phase;
  csrf = '';
  clearInterval(timer);
  timer = null;
  clearTimeout(updateWatch);
  updateWatch = null;
  for (const xhr of activeUploads) xhr.abort();
  activeUploads.clear();
  if ($('upload-status')) $('upload-status').textContent = '';
  for (const button of document.querySelectorAll('#workspace form button:not([type=button]), dialog.workspace-dialog form button:not([type=button])')) {
    if (!button.closest('#input-form')) button.disabled = false;
  }
  serviceLogSequence++;
  serviceLogLoading = false;
  if ($('view-service-logs')) $('view-service-logs').disabled = false;
  consoleEpoch++;
  consolePollPromise = null;
  consolePollQueued = false;
  consoleRunning = false;
  lastConsoleEcho = true;
  if ($('terminal-input')) $('terminal-input').disabled = true;
  if ($('send')) $('send').disabled = true;
  if ($('enter')) $('enter').disabled = true;
  if ($('interrupt')) $('interrupt').disabled = true;
  refreshing = false;
  checkingUpdates = false;
  lastSubmittedForm = null;
  proxyEnvironment = null;
  proxyDetectionLoading = false;
  proxyDetectionSequence++;
  proxyNetworkEdited = false;
  proxyManualNetwork = '';
  proxySourcePreference = 'auto';
  autoProxyTarget = '';
  lastAutoProxyTarget = '';
  autoInstallMode = 'caddy';
  proxyLogPreference = '';
  panelProxyOptions = [];
  panelProxyChecked = false;
  panelProxyScanning = false;
  panelProxySequence++;
  $('npm-credentials').hidden = true;
  $('npm-login-password').value = '';
  $('npm-login-password').type = 'password';
  $('npm-login-email').value = '';
  $('show-npm-credentials').textContent = '查看 NPM 管理账号';
  return authEpoch;
}

async function sessionRequest(url, options = {}) {
  const epoch = authEpoch;
  try {
    const response = await fetch(url, { ...options, signal: options.signal || authController.signal });
    if (epoch !== authEpoch) throw sessionChanged();
    return response;
  } catch (error) {
    if (epoch !== authEpoch) throw sessionChanged();
    if (error.name === 'AbortError') throw Error('连接超时，请重试。');
    throw error;
  }
}

function expireSession() {
  const phase = authPhase;
  showLogin(
    phase === 'authenticated'
      ? '登录状态已失效，请重新登录。'
      : phase === 'authenticating'
      ? '登录状态未能保持，请确认允许 Cookie，并使用同一个访问地址。'
      : ''
  );
}

async function verifyCurrentSession(epoch = authEpoch) {
  if (epoch !== authEpoch) throw sessionChanged();
  if (authRecheck?.epoch === epoch) return authRecheck.promise;
  const request = { epoch };
  request.promise = (async () => {
    const response = await sessionRequest('/api/session', { credentials: 'same-origin' });
    if (epoch !== authEpoch) throw sessionChanged();
    if (response.status === 401) return null;
    const value = await response.json();
    if (epoch !== authEpoch) throw sessionChanged();
    if (isAuthMessage(value.error)) return null;
    if (!response.ok || typeof value.csrf !== 'string' || !value.csrf) {
      throw Error('暂时无法确认登录状态，请稍后重试。');
    }
    csrf = value.csrf;
    return value;
  })().finally(() => {
    if (authRecheck === request) authRecheck = null;
  });
  authRecheck = request;
  return request.promise;
}

async function reconcileAuthNotice() {
  const epoch = authEpoch;
  try {
    const valid = await verifyCurrentSession(epoch);
    if (epoch !== authEpoch) return;
    if (!valid) {
      expireSession();
      return;
    }
    if ($('notice-message')?.textContent === '正在确认登录状态…') notice('');
  } catch (error) {
    if (isSessionTransition(error) || epoch !== authEpoch) return;
    notice('暂时无法确认登录状态，请稍后重试。', true);
  }
}

async function api(path, data, retried = false) {
  const epoch = authEpoch;
  const options = { credentials: 'same-origin', headers: {} };
  if (data !== undefined) {
    options.method = 'POST';
    options.headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
    options.body = JSON.stringify(data);
  }
  let response;
  try {
    response = await sessionRequest('/api/' + path, options);
  } catch (error) {
    if (panelUpdating && data === undefined && authPhase === 'authenticated') throw sessionChanged();
    throw error;
  }
  if (epoch !== authEpoch) throw sessionChanged();

  let value = null;
  if (response.status !== 401 || path === 'login') {
    try {
      value = await response.json();
    } catch {
      if (epoch !== authEpoch) throw sessionChanged();
      throw Error(
        response.status >= 500
          ? '服务器或反代返回 HTTP ' + response.status + '，请检查面板服务和反代连接。'
          : '服务器没有返回有效结果（HTTP ' + response.status + '）。'
      );
    }
  }
  if (epoch !== authEpoch) throw sessionChanged();

  if (path !== 'login' && (response.status === 401 || isAuthMessage(value?.error))) {
    if (authPhase === 'authenticated' && path !== 'session') {
      const valid = await verifyCurrentSession(epoch);
      if (epoch !== authEpoch) throw sessionChanged();
      if (valid) {
        if (data === undefined && !retried) return api(path, undefined, true);
        throw Error('当前登录有效，但此请求未能完成，请重试。');
      }
    }
    expireSession();
    throw sessionChanged();
  }
  if (!response.ok) {
    if (lastSubmittedForm && (path.startsWith('config/') || path === 'task/start')) {
      revealGroup(lastSubmittedForm.querySelector(':invalid') || lastSubmittedForm);
    }
    throw Error(value?.error || '操作失败');
  }
  return value;
}

function showLogin(message = '') {
  closeWorkspaceDialogs();
  invalidateAuth('anonymous');
  $('auth-loading').hidden = true;
  $('workspace').hidden = true;
  $('login').hidden = false;
  clearPasswordInputs(document);
  $('login-error').textContent = typeof message === 'string' ? message : '';
  const loginBtn = $('login-form').querySelector('button[type=submit]');
  loginBtn.disabled = false;
  loginBtn.textContent = '登录管理中心 →';
  $('domain-form').elements.password.value = '';
  raw = '';
  cursor = 0;
  generation = '';
  if ($('output')) $('output').textContent = '';
  $('task-output').textContent = '';
  if ($('service-log-output')) $('service-log-output').textContent = '';
  if ($('service-log-meta')) $('service-log-meta').textContent = '';
  if ($('live-logs')) $('live-logs').checked = false;
  lastLive = 0;
  closeGlassSelect();
  closeThemeQuickMenu();
  dirty.clear();
  formBaselines.clear();
  envBaselines.clear();
  notice('');
}

async function enter(session, epoch = authEpoch) {
  if (epoch !== authEpoch) throw sessionChanged();
  if (typeof session?.csrf !== 'string' || !session.csrf) throw Error('登录状态不完整，请重新连接。');
  csrf = session.csrf;
  authPhase = 'authenticated';
  clearPasswordInputs($('login-form'));
  $('login-error').textContent = '';
  notice('');
  $('workspace').hidden = false;
  $('login').hidden = true;
  $('auth-loading').hidden = true;
  $('server-address').textContent = location.host;
  route();
  await Promise.all([loadConfig(), refreshStatus(), loadSettings(), poll()]);
  if (epoch !== authEpoch || !csrf) return;
  if (!timer) timer = setInterval(poll, 1500);
  checkPanelUpdates(false);
  const panelRoute = settingsSnapshot?.panel_route;
  let prevProtectFailedOrigin = '';
  try {
    prevProtectFailedOrigin = sessionStorage.getItem(PANEL_PROTECT_FAILED_KEY) || '';
  } catch {}
  if (
    panelRoute?.origin === location.origin &&
    !panelRoute.protected &&
    !taskRunning &&
    !panelUpdating &&
    !consoleRunning &&
    prevProtectFailedOrigin !== panelRoute.origin
  ) {
    await protectPanelPort();
  }
}

async function restoreSession() {
  const epoch = invalidateAuth('checking');
  $('login').hidden = true;
  $('workspace').hidden = true;
  $('auth-loading').hidden = false;
  $('auth-spinner').hidden = false;
  $('auth-retry').hidden = true;
  $('auth-loading-title').textContent = '正在连接管理面板';
  $('auth-loading-description').textContent = '正在确认登录状态，请稍候。';
  const timeout = setTimeout(() => {
    if (epoch === authEpoch) authController.abort();
  }, 15000);
  try {
    const session = await api('session');
    clearTimeout(timeout);
    await enter(session, epoch);
  } catch (error) {
    if (isSessionTransition(error) || epoch !== authEpoch) return;
    authPhase = 'unavailable';
    $('auth-loading').hidden = false;
    $('auth-spinner').hidden = true;
    $('auth-retry').hidden = false;
    $('auth-loading-title').textContent = '暂时无法连接面板';
    $('auth-loading-description').textContent = '服务器可能正在重启或网络暂时不可用，请稍后重新连接。';
  } finally {
    clearTimeout(timeout);
  }
}

$('auth-retry').onclick = restoreSession;

$('login-form').onsubmit = async event => {
  event.preventDefault();
  if (authPhase === 'authenticating') return;
  const password = $('password').value;
  const epoch = invalidateAuth('authenticating');
  const button = $('login-form').querySelector('button[type=submit]');
  button.disabled = true;
  button.textContent = '正在登录…';
  $('login-error').textContent = '';
  try {
    await api('login', { password });
    const verified = await api('session');
    await enter(verified, epoch);
  } catch (error) {
    if (isSessionTransition(error) || epoch !== authEpoch) return;
    authPhase = 'anonymous';
    $('login-error').textContent =
      error.name === 'TypeError' ? '暂时无法连接面板，请稍后重试。' : error.message || '暂时无法登录，请稍后重试。';
  } finally {
    if (epoch === authEpoch) {
      button.disabled = false;
      button.textContent = '登录管理中心 →';
    }
  }
};

async function performLogout() {
  try {
    await api('logout', {});
    showLogin();
  } catch (error) {
    if (isSessionTransition(error)) return;
    notice(error.message, true);
  }
}

$('logout').onclick = performLogout;
$('mobile-logout')?.addEventListener('click', performLogout);

/* ==========================================================================
   4. Routing & Dialog Management (Decoupled from data-view)
   ========================================================================== */

let preserveNoticeOnNextHash = false;

function route() {
  const requested = location.hash.slice(1);
  const page = requested === 'restore' ? 'archives' : Object.hasOwn(PAGE_NAMES, requested) ? requested : 'overview';
  if (requested === 'restore' && authPhase === 'authenticated') {
    history.replaceState(null, '', '#archives');
    requestAnimationFrame(() => {
      if (location.hash !== '#archives' || authPhase !== 'authenticated') return;
      openWorkspaceDialog('restore-backup-dialog');
    });
  }
  document.querySelectorAll('section[data-view]').forEach(v => (v.hidden = v.dataset.view !== page));
  document.querySelectorAll('[data-page]').forEach(v => v.classList.toggle('active', v.dataset.page === page));
  document.querySelectorAll('.nav-group').forEach(group => {
    if (group.querySelector('[data-page="' + page + '"]')) group.open = true;
  });
  for (const dialog of document.querySelectorAll('dialog.workspace-dialog[open]')) {
    const owner = dialog.querySelector('[data-owner-view]')?.dataset.ownerView;
    if (owner && owner !== page) dialog.close();
  }
  $('breadcrumb').textContent = PAGE_NAMES[page];
  document.title = PAGE_NAMES[page] + ' · VW PANEL';
}

addEventListener('hashchange', () => {
  dismissActionDialog();
  setMobileNav(false);
  route();
  if (preserveNoticeOnNextHash) {
    preserveNoticeOnNextHash = false;
  } else {
    notice('');
  }
  if (location.hash === '#proxy' && authPhase === 'authenticated' && !panelProxyChecked) {
    detectPanelProxy();
  }
});

function closeWorkspaceDialogs() {
  for (const dialog of document.querySelectorAll('dialog.workspace-dialog[open]')) {
    dialog.close();
  }
}

function openWorkspaceDialog(id) {
  if (authPhase !== 'authenticated') return;
  const dialog = $(id);
  if (!dialog) return;
  if (id === 'storage-dialog') loadStorageTypes();
  for (const other of document.querySelectorAll('dialog.workspace-dialog[open]')) {
    if (other !== dialog) other.close();
  }
  const ownerView = dialog.querySelector('[data-owner-view]')?.dataset.ownerView;
  if (ownerView && location.hash !== '#' + ownerView) {
    preserveNoticeOnNextHash = true;
    location.hash = ownerView;
    route();
  }
  const content = dialog.querySelector('.dialog-content-card');
  if (content) {
    content.hidden = false;
    if (content.tagName === 'DETAILS') content.open = true;
  }
  if (!dialog.open) dialog.showModal();
  syncDialogScrollLock();
  mountNotice();
}

function mountWorkspaceDialogs() {
  const mounts = [
    ['storage-dialog', $('preset-card')],
    ['remote-files-dialog', $('remote-browser-card')],
    ['import-backup-dialog', $('import-backup-card')],
    ['restore-backup-dialog', $('restore-backup-card')],
  ];
  for (const [id, source] of mounts) {
    if (!source) continue;
    source.classList.add('dialog-content-card');
    if (source.tagName === 'DETAILS') source.open = true;
    $(id).querySelector('.workspace-dialog-body').append(source);
  }
  for (const dialog of document.querySelectorAll('dialog.workspace-dialog')) {
    dialog.addEventListener('close', () => {
      if (dialog.id === 'storage-config-dialog' && !dialog.open) {
        storageConfigSequence++;
        $('storage-config-content').textContent = '';
      }
      if (dialog.id === 'storage-dialog' && !dialog.open) {
        $('preset-card').hidden = true;
        resetPasswordVisibility($('preset-card'));
        dirty.delete('preset-form');
        dirty.delete('wizard-start-form');
      }
      if (dialog.id === 'target-dialog' && !dialog.open) {
        dirty.delete('target-editor-form');
      }
      if (dialog.id === 'restore-backup-dialog' && !dialog.open) {
        resetPasswordVisibility($('restore-form'));
      }
      syncDialogScrollLock();
      mountNotice();
    });
    bindDialogBackdropClose(dialog, () => dialog.close());
  }
  for (const button of document.querySelectorAll('[data-close-workspace]')) {
    button.onclick = () => $(button.dataset.closeWorkspace).close();
  }
  $('open-import-backup').onclick = () => openWorkspaceDialog('import-backup-dialog');
}

/* ==========================================================================
   5. Progressive Disclosure Groups & Form Helpers
   ========================================================================== */

function groupIcon(title) {
  const box = document.createElement('span');
  box.className = 'number';
  box.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute(
    'd',
    /导入|上传/.test(title)
      ? 'M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5'
      : /恢复/.test(title)
      ? 'M4 11a8 8 0 1 1 1 6M4 4v7h7'
      : /邮件|SMTP/.test(title)
      ? 'M3 5h18v14H3zM3 6l9 7 9-7'
      : /存储|远程|云/.test(title)
      ? 'M7 18H5a4 4 0 0 1-.7-7.9 7 7 0 0 1 13.4 0A4 4 0 0 1 19 18h-2M12 13v8m-3-3 3 3 3-3'
      : /文件|备份目标/.test(title)
      ? 'M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h8'
      : /计划/.test(title)
      ? 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m0 4v6l4 2'
      : 'M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M10 15v6'
  );
  svg.append(path);
  box.append(svg);
  return box;
}

function setupGroups() {
  const defaults = { vault: '基本信息', mail: 'SMTP 连接', backup: '自动备份计划', cleanup: '卸载范围与数据' };
  const dialogHosted = new Set(['preset-card', 'remote-browser-card', 'import-backup-card', 'restore-backup-card']);
  for (const view of document.querySelectorAll('section[data-view]')) {
    if (!(view.dataset.view in defaults)) continue;
    for (const card of view.querySelectorAll('article.card')) {
      if (dialogHosted.has(card.id)) continue;
      const heading = card.querySelector(':scope > .card-heading');
      const titleNode = heading?.querySelector('h2') || card.querySelector('h2');
      const title = titleNode?.textContent || (card.querySelector('#remove-form') ? '卸载范围与数据' : '');
      if (!title) continue;
      const group = document.createElement('details');
      group.className = card.className + ' config-group';
      group.dataset.groupTitle = title;
      group.open = defaults[view.dataset.view] === title;
      if (card.id) group.id = card.id;
      if (card.hidden) group.hidden = true;
      const summary = document.createElement('summary');
      summary.className = 'group-summary';
      if (heading) {
        const oldIcon = heading.querySelector('.number');
        if (oldIcon && !/^\d+$/.test(oldIcon.textContent.trim())) oldIcon.replaceWith(groupIcon(title));
        else if (!oldIcon) heading.prepend(groupIcon(title));
        summary.append(heading);
      } else {
        const label = document.createElement('span');
        label.className = 'group-label';
        const h2 = document.createElement('h2');
        h2.textContent = title;
        label.append(groupIcon(title), h2);
        summary.append(label);
        titleNode?.remove();
      }
      const meta = document.createElement('span');
      meta.className = 'group-meta';
      const status = document.createElement('span');
      status.className = 'group-status';
      const changed = document.createElement('span');
      changed.className = 'group-changed';
      changed.textContent = '未保存';
      changed.hidden = true;
      const toggle = document.createElement('span');
      toggle.className = 'group-toggle';
      toggle.setAttribute('aria-hidden', 'true');
      meta.append(status, changed, toggle);
      const badge = heading?.querySelector('.badge');
      if (badge) meta.prepend(badge);
      summary.append(meta);
      const body = document.createElement('div');
      body.className = 'group-body';
      while (card.firstChild) body.append(card.firstChild);
      group.append(summary, body);
      card.replaceWith(group);
    }
  }
}

function revealCurrentGroup(element) {
  const modal = element?.closest('dialog.workspace-dialog');
  if (modal && !modal.open) return;
  if (!element?.closest('section[data-view]')?.hidden) revealGroup(element);
}

function revealGroup(element) {
  if (!element) return;
  const modal = element.closest('dialog.workspace-dialog');
  if (modal) openWorkspaceDialog(modal.id);
  const view = element.closest('section[data-view]');
  if (view?.hidden) {
    location.hash = view.dataset.view;
    route();
  }
  let group = element.closest('details.config-group') || element.querySelector?.('details.config-group');
  while (group) {
    group.open = true;
    group = group.parentElement?.closest('details.config-group');
  }
}

function updateGroupSummaries() {
  for (const group of document.querySelectorAll('.config-group')) {
    const value = name => group.querySelector('[name="' + name + '"]')?.value || '';
    const checked = name => !!group.querySelector('[name="' + name + '"]')?.checked;
    const title = group.dataset.groupTitle;
    let status = '按需配置';
    if (title === '基本信息') status = value('DOMAIN') || '待配置';
    else if (title === '注册与权限') status = '注册' + (checked('SIGNUPS_ALLOWED') ? '开放' : '关闭') + ' · 邀请' + (checked('INVITATIONS_ALLOWED') ? '开放' : '关闭');
    else if (title === '管理后台口令') status = '';
    else if (title === '运行与安全设置') status = '会话 ' + value('ADMIN_SESSION_LIFETIME') + ' 分钟';
    else if (title === '官方 Push 推送') status = checked('enabled') ? '已开启' : '未开启';
    else if (title === 'SMTP 连接') status = value('SMTP_HOST') || '未配置';
    else if (title === '自动备份计划') status = value('CRON') + ' · 保留 ' + value('BACKUP_KEEP_DAYS') + ' 天';
    else if (title === '备份邮件通知') status = checked('MAIL_SMTP_ENABLE') ? '已开启' : '未开启';
    else if (title === '卸载范围与数据') status = value('delete_data') === 'delete' ? '将删除数据' : '保留数据';
    else if (title.includes('环境配置')) {
      const scope = group.querySelector('.env-editor')?.dataset.scope;
      const state = scope ? environmentEditors.get(scope) : null;
      status = state ? '已添加 ' + state.rows.size + ' 项' : '按需配置';
    }

    const statusEl = group.querySelector('.group-status');
    setText(statusEl, status);
    setHidden(statusEl, !status);

    const form = group.closest('form') || group.querySelector('form');
    const formId = form?.getAttribute('id') || '';
    if (formId) {
      const nextChanged =
        formId === 'token-form'
          ? !!(form.elements.password?.value || form.elements.confirmation?.value)
          : dirty.has(formId);
      const changedStr = nextChanged ? 'true' : 'false';
      if (group.dataset.changed !== changedStr) group.dataset.changed = changedStr;
    }
    setHidden(group.querySelector('.group-changed'), group.dataset.changed !== 'true');
  }
}

function serializeFormState(id) {
  const form = $(id);
  if (!form) return '';
  const values = {};
  const skipPushCreds = id === 'push-form' && !form.elements.enabled?.checked;
  const skipNotifyFields = id === 'notifications-form' && !form.elements.MAIL_SMTP_ENABLE?.checked;
  const skipBackupZip = id === 'backup-form' && !form.elements.ZIP_ENABLE?.checked;
  const coreMode = id === 'core-form' ? form.elements.mode?.value || '' : '';
  for (const field of form.elements) {
    if (!field.name || field.disabled) continue;
    if (id === 'core-form') {
      if ((field.name === 'NPM_ADMIN_PORT' || field.name === 'NPM_ADMIN_PASSWORD') && coreMode !== 'npm') continue;
      if (field.name === 'port' && coreMode !== 'host_ext') continue;
      if (field.name === 'network' && coreMode !== 'docker_ext') continue;
    }
    if (skipPushCreds && field.closest('#push-credentials')) continue;
    if (skipNotifyFields && field.closest('#notifications-fields')) continue;
    if (skipBackupZip && (field.closest('#backup-zip-fields') || field.closest('#backup-password-field'))) continue;
    values[field.name] = field.type === 'checkbox' ? field.checked : field.value;
  }
  return JSON.stringify(Object.keys(values).sort().map(key => [key, values[key]]));
}

function setFormGroupChanged(form, changed) {
  if (!form) return;
  const group = form.closest('.config-group') || form.querySelector('.config-group');
  const next = changed ? 'true' : 'false';
  if (group && group.dataset.changed !== next) group.dataset.changed = next;
}

function captureFormBaseline(id) {
  const form = $(id);
  if (!form) return;
  formBaselines.set(id, serializeFormState(id));
  dirty.delete(id);
  setFormGroupChanged(form, false);
}

function syncFormDirty(id) {
  if (!id) return false;
  const form = $(id);
  if (!form) return false;
  if (id === 'core-env-form' || id === 'backup-env-form') {
    const scope = id === 'core-env-form' ? 'core' : 'backup';
    if (!envBaselines.has(scope)) return false;
    const isDirty = serializeEnvironmentState(scope) !== envBaselines.get(scope);
    if (isDirty) dirty.add(id);
    else dirty.delete(id);
    setFormGroupChanged(form, isDirty);
    return isDirty;
  }
  if (id === 'token-form') {
    const hasVal = !!(form.elements.password?.value || form.elements.confirmation?.value);
    setFormGroupChanged(form, hasVal);
    return hasVal;
  }
  if (!formBaselines.has(id)) return false;
  const isDirty = serializeFormState(id) !== formBaselines.get(id);
  if (isDirty) dirty.add(id);
  else dirty.delete(id);
  setFormGroupChanged(form, isDirty);
  return isDirty;
}

function formValues(id, { includeDisabled = false } = {}) {
  const values = {};
  for (const field of $(id).elements) {
    if (!field.name || (!includeDisabled && field.disabled)) continue;
    values[field.name] = field.type === 'checkbox' ? field.checked : field.value;
  }
  return values;
}

function fill(id, values) {
  if (dirty.has(id)) return;
  const form = $(id);
  if (!form) return;
  for (const [key, value] of Object.entries(values)) {
    const field = form.elements.namedItem(key);
    if (!field) continue;
    if (field.type === 'checkbox') {
      field.checked = value === true || value === 'true';
    } else {
      if (field.tagName === 'SELECT' && value && !Array.from(field.options).some(o => o.value === value)) {
        field.add(new Option('当前设置：' + value, value));
      }
      field.value = value;
    }
  }
  captureFormBaseline(id);
}

function formatSize(bytes) {
  if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(2) + ' GB';
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : (bytes / 1024).toFixed(1) + ' KB';
}

function formatBackupTime(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)
    : '—';
}

function syncBackupCronUI() {
  const preset = $('backup-cron-preset');
  const input = $('backup-form')?.elements.CRON;
  const customField = $('backup-cron-custom-field');
  if (!preset || !input || !customField) return;
  if (preset.value === 'custom' && !customField.hidden && document.activeElement === input) return;
  const val = input.value.trim();
  if (CRON_PRESETS.has(val)) {
    preset.value = val;
    customField.hidden = true;
  } else {
    preset.value = 'custom';
    customField.hidden = false;
  }
}

$('backup-cron-preset')?.addEventListener('change', event => {
  event.stopPropagation();
  const preset = $('backup-cron-preset');
  const input = $('backup-form').elements.CRON;
  const customField = $('backup-cron-custom-field');
  if (preset.value === 'custom') {
    customField.hidden = false;
    input.focus();
    schedulePresentation();
    return;
  }
  input.value = preset.value;
  customField.hidden = true;
  syncFormDirty('backup-form');
  schedulePresentation();
});

for (const id of [
  'core-form',
  'permissions-form',
  'mail-form',
  'backup-form',
  'preset-form',
  'wizard-start-form',
  'advanced-form',
  'push-form',
  'notifications-form',
  'target-editor-form',
]) {
  const form = $(id);
  if (!form) continue;
  form.addEventListener('input', event => {
    if (event.target.id === 'backup-cron-preset') return;
    syncFormDirty(id);
  });
  form.addEventListener('change', event => {
    if (event.target.id === 'backup-cron-preset') return;
    syncFormDirty(id);
  });
}

/* ==========================================================================
   6. Config, Status & Vault Addresses
   ========================================================================== */

function proxyContext(value) {
  return value ? JSON.stringify([value.configured, value.mode, value.network, value.proxy_target, value.proxy?.kind]) : '';
}

function renderVaultAddresses() {
  const rawDomain = cfg?.core?.DOMAIN || '';
  const url = parseVaultHttpsUrl(rawDomain);
  setText($('vault-url'), rawDomain || '完成配置后显示');
  const admin = url ? new URL('/admin', url).href : '';
  setText($('vault-admin-url'), admin || '完成配置后显示');
  setHidden($('copy-vault-url'), !url);
  setHidden($('copy-vault-admin-url'), !admin);
  for (const [id, value] of [
    ['open-vault', url?.href],
    ['open-vault-admin', admin],
  ]) {
    const link = $(id);
    setHidden(link, !value);
    if (value) {
      if (link.href !== value) link.href = value;
    } else if (link.hasAttribute('href')) {
      link.removeAttribute('href');
    }
  }
  const adminTitle = cfg?.admin_set ? '使用密码库管理口令登录' : '需先设置密码库管理口令';
  if ($('open-vault-admin').title !== adminTitle) $('open-vault-admin').title = adminTitle;
}

const REMOTE_TYPE_LABELS = {
  local: '本机目录',
  s3: 'S3 / R2',
  webdav: 'WebDAV',
  sftp: 'SFTP',
  ftp: 'FTP',
  drive: 'Google Drive',
  onedrive: 'OneDrive',
  dropbox: 'Dropbox',
};

let lastSecurityChecklistKey = '';
let lastOverviewTargetsKey = '';
let lastArchiveLegendKey = '';

function setActionMetaPill(id, text, tone = '') {
  const pill = $(id);
  if (!pill) return;
  setHidden(pill, !text);
  setText(pill, text || '');
  const nextClass = 'action-meta-pill' + (tone ? ' ' + tone : '');
  setClassName(pill, nextClass);
}

function createCheckIconSvg(ok) {
  const svg = createSvgNode('svg', {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2.6',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  if (ok) {
    svg.append(createSvgNode('path', { d: 'm5 12 5 5L20 7' }));
  } else {
    svg.append(createSvgNode('circle', { cx: '12', cy: '12', r: '3', fill: 'currentColor', stroke: 'none' }));
  }
  return svg;
}

function syncOverviewAppleVisuals() {
  const orb = $('overview-orb');
  if (!orb) return;
  const rawDomain = cfg?.core?.DOMAIN || '';
  const parsedUrl = parseVaultHttpsUrl(rawDomain);

  const containers = Array.isArray(environment?.containers) ? environment.containers : [];
  const core = containers.find(row => row.Names === 'vaultwarden');
  const backup = containers.find(row => row.Names === 'vaultwarden-backup');
  const stateUnknown = !environment || environment.unknown || !environment.available;
  const active = !stateUnknown && core?.State === 'running';
  const stopped = !stateUnknown && !!core && !active;
  const backupActive = !stateUnknown && backup?.State === 'running';
  const corePending = cfg?.application?.core === 'pending';
  const backupPending = cfg?.application?.backup === 'pending';
  const files = Array.isArray(cfg?.files) ? cfg.files : [];
  const targets = Array.isArray(cfg?.extras?.targets) ? cfg.extras.targets : [];
  const remotes = Array.isArray(cfg?.extras?.remotes) ? cfg.extras.remotes : [];
  const panelProtected = Boolean(settingsSnapshot?.panel_route?.protected);
  const panelRouteOrigin = settingsSnapshot?.panel_route?.origin || '';
  const originsList = Array.isArray(settingsSnapshot?.origins) ? settingsSnapshot.origins : [];
  const overviewSig = JSON.stringify([
    rawDomain,
    active,
    stopped,
    backupActive,
    stateUnknown,
    !!core,
    corePending,
    backupPending,
    !!cfg,
    cfg?.configured || false,
    cfg?.directory || '',
    cfg?.mode || '',
    cfg?.port || '',
    cfg?.network || '',
    !!cfg?.admin_set,
    cfg?.core?.SMTP_HOST || '',
    cfg?.core?.SIGNUPS_ALLOWED || '',
    !!cfg?.extras?.push?.enabled,
    cfg?.extras?.notifications?.MAIL_SMTP_ENABLE || '',
    !!cfg?.backup_configured,
    cfg?.backup?.CRON || '',
    panelProtected,
    panelRouteOrigin,
    originsList,
    files.map(f => [f?.name || '', Number(f?.size) || 0]),
    targets.map(t => [t?.name || '', t?.directory || t?.path || '', t?.enabled !== false]),
    remotes.map(r => [r?.name || '', r?.type || '']),
    presentationJob?.id || '',
    presentationJob?.state || 'idle',
    presentationJob?.title || '',
  ]);
  if (overviewSig === lastOverviewVisualsSig) return;
  lastOverviewVisualsSig = overviewSig;

  const orbState = active ? 'is-running' : stopped ? 'is-stopped' : 'is-idle';
  if (!orb.classList.contains(orbState)) {
    orb.classList.remove('is-running', 'is-stopped', 'is-idle');
    orb.classList.add(orbState);
  }

  const heroBadge = $('overview-hero-badge');
  if (heroBadge && !heroBadge.classList.contains(orbState)) {
    heroBadge.classList.remove('is-running', 'is-stopped', 'is-idle');
    heroBadge.classList.add(orbState);
  }

  setText($('overview-hero-domain'), parsedUrl ? parsedUrl.host : rawDomain || (cfg ? '尚未配置密码库域名' : '读取中…'));
  setText($('overview-hero-dir'), (active || stopped) && cfg?.directory ? ' · ' + cfg.directory : '');

  const subtitle = $('overview-subtitle');
  if (subtitle && cfg && environment) {
    setText(
      subtitle,
      active
        ? backupActive
          ? '主服务与自动备份均正常运行中，数据持续受保护。'
          : '主服务正常运行中，建议启用自动备份保障数据安全。'
        : stopped
        ? '密码库服务当前已暂停，已有配置与本地数据保持完整。'
        : '实时查看密码库运行状态、安全防护与备份归档。'
    );
  }

  const proxyModeEl = $('overview-proxy-mode');
  const proxyDetailEl = $('overview-proxy-detail');
  if (proxyModeEl && proxyDetailEl) {
    const mode = cfg?.mode || '';
    setText(proxyModeEl, cfg?.configured ? OVERVIEW_PROXY_LABELS[mode] || mode || '已配置' : '未配置');
    if (!cfg?.configured) {
      setText(proxyDetailEl, '等待选择访问方式');
    } else if (mode === 'host_ext') {
      setText(proxyDetailEl, cfg.port ? '127.0.0.1:' + cfg.port : '宿主机端口转发');
    } else if (cfg.network) {
      setText(proxyDetailEl, '网络 ' + cfg.network);
    } else {
      setText(proxyDetailEl, parsedUrl ? 'HTTPS 已配置' : '请确认 HTTPS 域名');
    }
  }

  const adminStatusEl = $('overview-admin-status');
  const adminDetailEl = $('overview-admin-detail');
  if (adminStatusEl && adminDetailEl) {
    const adminSet = !!cfg?.admin_set;
    setText(adminStatusEl, cfg ? (adminSet ? '已保护' : '未设置') : '—');
    adminStatusEl.classList.toggle('good', adminSet);
    adminStatusEl.classList.toggle('warn', !!cfg && !adminSet);
    setText(adminDetailEl, adminSet ? '离线 Argon2id 哈希' : '建议设置 /admin 口令');
  }

  const mailStatusEl = $('overview-mail-status');
  const mailDetailEl = $('overview-mail-detail');
  if (mailStatusEl && mailDetailEl) {
    if (!cfg) {
      setText(mailStatusEl, '—');
      setText(mailDetailEl, '等待读取服务配置');
    } else {
      const smtpOn = !!cfg.core?.SMTP_HOST;
      const pushOn = !!cfg.extras?.push?.enabled;
      const notifyOn = cfg.extras?.notifications?.MAIL_SMTP_ENABLE === 'true';
      setText(mailStatusEl, smtpOn ? 'SMTP 已连接' : notifyOn ? '仅备份通知' : '未配置');
      mailStatusEl.classList.toggle('good', smtpOn);
      const parts = [];
      if (smtpOn) parts.push(cfg.core.SMTP_HOST);
      parts.push(pushOn ? '移动推送已开启' : '推送未开启');
      setText(mailDetailEl, parts.join(' · '));
    }
  }

  setText($('overview-backup-cron'), cfg?.backup_configured && cfg.backup?.CRON ? cfg.backup.CRON : '未配置');
  setText(
    $('overview-signup-state'),
    !cfg?.configured ? '未配置' : cfg.core?.SIGNUPS_ALLOWED === 'false' ? '已关闭' : '允许注册'
  );

  // Real 5-point security readiness ring + clickable checklist card
  const ringProgress = $('security-ring-progress');
  const ringScore = $('security-ring-score');
  const ringRatio = $('security-ring-ratio');
  const ringLabel = $('security-ring-label');
  const ringHint = $('security-ring-hint');
  if (cfg && ringProgress && ringScore && ringRatio && ringLabel && ringHint) {
    const panelHttps = Boolean(
      panelRouteOrigin ||
        originsList.some(origin => typeof origin === 'string' && origin.startsWith('https://'))
    );
    const panelHardened = Boolean(panelProtected || panelHttps);
    const checks = [
      {
        id: 'https',
        ok: !!parsedUrl,
        title: 'HTTPS 密码库域名',
        detail: parsedUrl ? parsedUrl.href : '尚未配置有效的 https:// 域名',
        missing: '配置 HTTPS 域名',
        href: '#vault',
        groupForm: 'core-form',
      },
      {
        id: 'admin',
        ok: !!cfg.admin_set,
        title: '管理后台口令保护',
        detail: cfg.admin_set ? '已启用离线 Argon2id 哈希保护 /admin' : '尚未设置 /admin 管理口令',
        missing: '设置管理口令',
        href: '#vault',
        groupForm: 'token-form',
      },
      {
        id: 'signup',
        ok: cfg.configured && cfg.core?.SIGNUPS_ALLOWED === 'false',
        title: '关闭公开注册',
        detail: !cfg.configured ? '请先保存基本配置' : cfg.core?.SIGNUPS_ALLOWED === 'false' ? '仅允许受邀或已有账号访问' : '当前允许任意访客注册账号',
        missing: '关闭公开注册',
        href: '#vault',
        groupForm: 'permissions-form',
      },
      {
        id: 'backup',
        ok: backupActive,
        title: '自动备份服务运行',
        detail: backupActive
          ? '计划 ' + (cfg.backup?.CRON || '已启用') + ' 正常运行'
          : cfg.backup_configured
          ? '备份计划已保存，服务尚未运行'
          : '尚未配置自动备份计划',
        missing: '启动自动备份',
        href: '#backup',
        groupForm: '',
      },
      {
        id: 'panel',
        ok: panelHardened,
        title: '管理面板访问加固',
        detail: panelProtected
          ? '已配置面板入口并限制公网直连端口'
          : panelHttps
          ? '已配置 HTTPS 面板访问域名'
          : '建议配置 HTTPS 域名或限制公网端口直连',
        missing: '配置面板 HTTPS',
        href: '#proxy',
        groupForm: '',
      },
    ];
    const passed = checks.filter(item => item.ok).length;
    const total = checks.length;
    const offset = (SECURITY_RING_CIRCUMFERENCE * (1 - passed / total)).toFixed(1);
    if (ringProgress.style.strokeDashoffset !== offset) ringProgress.style.strokeDashoffset = offset;
    ringProgress.classList.toggle('is-good', passed >= 4);
    ringProgress.classList.toggle('is-warn', passed <= 2);
    setText(ringScore, String(Math.round((passed / total) * 100)));
    setText(ringRatio, passed + '/' + total);
    setText(ringLabel, passed === total ? '全部就绪' : passed >= 4 ? '防护良好' : passed >= 2 ? '建议加固' : '待完善');
    const firstMissing = checks.find(item => !item.ok);
    setText(ringHint, firstMissing ? '下一步：' + firstMissing.missing : '5 项安全基线已全部达成');

    const checklistBadge = $('overview-checklist-badge');
    if (checklistBadge) {
      setText(checklistBadge, passed + ' / ' + total + ' 通过');
      setClassName(checklistBadge, 'badge' + (passed === total ? ' success' : ''));
    }
    setText(
      $('overview-checklist-summary'),
      passed === total ? '全部安全基线已就绪，点击任意项可复核配置。' : '还有 ' + (total - passed) + ' 项建议完善，点击可直接跳转设置。'
    );
    const listBox = $('overview-security-list');
    const nextKey = JSON.stringify(checks.map(c => [c.id, c.ok, c.detail]));
    if (listBox && nextKey !== lastSecurityChecklistKey) {
      lastSecurityChecklistKey = nextKey;
      const frag = document.createDocumentFragment();
      for (const item of checks) {
        const row = document.createElement('a');
        row.className = 'insight-row';
        row.href = item.href;
        if (item.groupForm) {
          row.addEventListener('click', () => {
            const targetForm = $(item.groupForm);
            if (targetForm) setTimeout(() => revealGroup(targetForm), 0);
          });
        }
        const icon = document.createElement('span');
        icon.className = 'insight-check ' + (item.ok ? 'is-ok' : 'is-todo');
        icon.append(createCheckIconSvg(item.ok));
        const copy = document.createElement('span');
        copy.className = 'insight-row-copy';
        const strong = document.createElement('strong');
        strong.textContent = item.title;
        const small = document.createElement('small');
        small.textContent = item.detail;
        copy.append(strong, small);
        const status = document.createElement('span');
        status.className = 'insight-row-status ' + (item.ok ? 'is-ok' : 'is-todo');
        status.textContent = item.ok ? '已就绪' : '去配置';
        const arrow = document.createElement('span');
        arrow.className = 'insight-row-arrow';
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '→';
        row.append(icon, copy, status, arrow);
        frag.append(row);
      }
      listBox.replaceChildren(frag);
    }
  }

  // Real local archive breakdown + format legend
  let zipBytes = 0;
  let sevenZBytes = 0;
  let otherBytes = 0;
  for (const file of files) {
    const size = Math.max(0, Number(file?.size) || 0);
    if (/\.7z$/i.test(file?.name || '')) sevenZBytes += size;
    else if (/\.zip$/i.test(file?.name || '')) zipBytes += size;
    else otherBytes += size;
  }
  const primaryBytes = zipBytes + otherBytes;
  const totalBytes = primaryBytes + sevenZBytes;
  setText($('overview-archive-count'), files.length + ' 份');
  setText($('overview-archive-size'), formatSize(totalBytes));
  if ($('overview-archive-zip')) {
    const pct = (totalBytes > 0 ? (primaryBytes / totalBytes) * 100 : 0).toFixed(1) + '%';
    if ($('overview-archive-zip').style.width !== pct) $('overview-archive-zip').style.width = pct;
  }
  if ($('overview-archive-7z')) {
    const pct = (totalBytes > 0 ? (sevenZBytes / totalBytes) * 100 : 0).toFixed(1) + '%';
    if ($('overview-archive-7z').style.width !== pct) $('overview-archive-7z').style.width = pct;
  }
  const legendBox = $('overview-archive-legend');
  if (legendBox) {
    const legendKey = primaryBytes + ':' + sevenZBytes + ':' + otherBytes;
    if (legendKey !== lastArchiveLegendKey) {
      lastArchiveLegendKey = legendKey;
      const frag = document.createDocumentFragment();
      if (totalBytes > 0) {
        if (primaryBytes > 0) {
          const item = document.createElement('span');
          item.className = 'archive-legend-item';
          const dot = document.createElement('i');
          dot.className = 'archive-legend-dot dot-primary';
          const label = zipBytes > 0 && otherBytes > 0 ? 'ZIP/其他' : zipBytes > 0 ? 'ZIP' : '其他';
          item.append(dot, document.createTextNode(label + ' ' + formatSize(primaryBytes)));
          frag.append(item);
        }
        if (sevenZBytes > 0) {
          const item = document.createElement('span');
          item.className = 'archive-legend-item';
          const dot = document.createElement('i');
          dot.className = 'archive-legend-dot dot-green';
          item.append(dot, document.createTextNode('7Z ' + formatSize(sevenZBytes)));
          frag.append(item);
        }
      }
      legendBox.replaceChildren(frag);
    }
  }

  // Quick-action status pills (real state cues on wide horizontal cards)
  const enabledTargets = targets.filter(t => t.enabled !== false);
  setActionMetaPill(
    'action-badge-deploy',
    !cfg ? '' : corePending ? '待应用' : active ? '已同步' : cfg.configured ? '待启动' : '未配置',
    corePending ? 'is-warn' : active ? 'is-good' : ''
  );
  setActionMetaPill(
    'action-badge-backup',
    !cfg ? '' : backupPending ? '待应用' : enabledTargets.length ? enabledTargets.length + ' 个目标' : '无目标',
    backupPending ? 'is-warn' : backupActive && enabledTargets.length ? 'is-good' : ''
  );
  setActionMetaPill('action-badge-upgrade', core ? 'Docker' : '', '');
  setActionMetaPill('action-badge-stop', !environment || stateUnknown ? '' : active ? '运行中' : core ? '已暂停' : '', active ? 'is-good' : '');

  // Overview backup targets & latest task card
  const targetsSummary = $('overview-targets-summary');
  const targetsBox = $('overview-targets-list');
  if (cfg && targetsSummary && targetsBox) {
    setText(
      targetsSummary,
      targets.length
        ? '共 ' + targets.length + ' 个目标，已启用 ' + enabledTargets.length + ' 个'
        : cfg.backup_configured
        ? '尚未添加备份投递目标'
        : '保存备份计划后可添加本机或云盘目标'
    );
    const shown = targets.slice(0, 4).map(target => {
      const remote = remotes.find(r => r.name === target.name);
      const rawType = remote?.type || (target.name === 'local' ? 'local' : '');
      return {
        name: target.name || '未命名目标',
        typeLabel: REMOTE_TYPE_LABELS[rawType] || (rawType ? rawType.toUpperCase() : '远程存储'),
        dir: target.directory || target.path || '根目录',
        enabled: target.enabled !== false,
      };
    });
    const tKey = JSON.stringify([cfg.backup_configured, targets.length, shown]);
    if (tKey !== lastOverviewTargetsKey) {
      lastOverviewTargetsKey = tKey;
      const frag = document.createDocumentFragment();
      if (!shown.length) {
        const empty = document.createElement('div');
        empty.className = 'insight-empty';
        const msg = document.createElement('span');
        msg.textContent = cfg.backup_configured
          ? '还没有配置备份目标，可前往添加本机目录或 R2 / WebDAV / 网盘。'
          : '完成备份计划配置后，自动与手动备份会同时投递至已启用目标。';
        const cta = document.createElement('a');
        cta.className = 'secondary compact';
        cta.href = cfg.backup_configured ? '#targets' : '#backup';
        cta.textContent = cfg.backup_configured ? '前往添加目标 →' : '配置备份计划 →';
        empty.append(msg, cta);
        frag.append(empty);
      } else {
        for (const item of shown) {
          const row = document.createElement('a');
          row.className = 'insight-row';
          row.href = '#targets';
          const icon = document.createElement('span');
          icon.className = 'insight-check ' + (item.enabled ? 'is-ok' : '');
          icon.append(createCheckIconSvg(item.enabled));
          const copy = document.createElement('span');
          copy.className = 'insight-row-copy';
          const strong = document.createElement('strong');
          strong.textContent = item.name;
          const small = document.createElement('small');
          small.textContent = item.typeLabel + ' · ' + item.dir;
          copy.append(strong, small);
          const status = document.createElement('span');
          status.className = 'insight-row-status ' + (item.enabled ? 'is-ok' : '');
          status.textContent = item.enabled ? '已启用' : '已停用';
          row.append(icon, copy, status);
          frag.append(row);
        }
        if (targets.length > shown.length) {
          const more = document.createElement('a');
          more.className = 'insight-row';
          more.href = '#targets';
          const copy = document.createElement('span');
          copy.className = 'insight-row-copy';
          const small = document.createElement('small');
          small.textContent = '还有 ' + (targets.length - shown.length) + ' 个备份目标，点击查看全部';
          copy.append(small);
          const arrow = document.createElement('span');
          arrow.className = 'insight-row-arrow';
          arrow.textContent = '→';
          more.append(copy, arrow);
          frag.append(more);
        }
      }
      targetsBox.replaceChildren(frag);
    }
  }

  const taskTitleEl = $('overview-last-task-title');
  const taskBadgeEl = $('overview-last-task-badge');
  if (taskTitleEl && taskBadgeEl) {
    const state = presentationJob?.state || 'idle';
    const hasTask = !!presentationJob?.id || (state && state !== 'idle');
    setText(taskTitleEl, hasTask && presentationJob?.title ? presentationJob.title : '当前无后台任务记录');
    setClassName(
      taskBadgeEl,
      'badge' + (state === 'success' ? ' success' : state === 'failed' ? ' failed' : state === 'running' ? ' running' : '')
    );
    setText(
      taskBadgeEl,
      state === 'running' ? '执行中' : state === 'success' ? '已完成' : state === 'failed' ? '失败' : '空闲'
    );
  }
}

async function loadConfig() {
  const epoch = authEpoch;
  const seq = ++configLoadSeq;
  try {
    const previousContext = proxyContext(cfg);
    const nextCfg = await api('config');
    if (epoch !== authEpoch || seq !== configLoadSeq) return;
    cfg = nextCfg;
    if (previousContext && previousContext !== proxyContext(cfg)) {
      proxyEnvironment = null;
      proxyLogPreference = '';
      proxyDetectionSequence++;
      proxyDetectionLoading = false;
      lastAutoProxyTarget = '';
      panelProxyChecked = false;
    }
    const defaults = { SIGNUPS_ALLOWED: !cfg.configured, INVITATIONS_ALLOWED: true, SENDS_ALLOWED: false };
    for (const key of Object.keys(defaults)) {
      if (cfg.core[key] !== '') defaults[key] = cfg.core[key];
    }
    fill('core-form', { ...cfg.core, ...defaults, directory: cfg.directory, mode: cfg.mode, port: cfg.port, network: cfg.network });
    fill('permissions-form', { ...cfg.core, ...defaults });
    fill('mail-form', {
      SMTP_HOST: '',
      SMTP_FROM: '',
      SMTP_USERNAME: '',
      ...cfg.core,
      SMTP_PORT: cfg.core.SMTP_PORT || '587',
      SMTP_SECURITY: cfg.core.SMTP_SECURITY || 'starttls',
    });
    fill('backup-form', {
      CRON: '0 3 * * *',
      BACKUP_KEEP_DAYS: '30',
      TIMEZONE: 'Asia/Shanghai',
      ZIP_ENABLE: true,
      ZIP_TYPE: 'zip',
      BACKUP_FILE_SUFFIX: '%Y%m%d-%H%M%S',
      DISPLAY_NAME: cfg.backup_configured ? '' : 'vaultwarden',
      ...Object.fromEntries(Object.entries(cfg.backup || {}).filter(([, v]) => v !== '')),
      ...(cfg.backup_configured && Object.hasOwn(cfg.backup || {}, 'DISPLAY_NAME') ? { DISPLAY_NAME: cfg.backup.DISPLAY_NAME } : {}),
    });
    if (!dirty.has('backup-form')) syncBackupCronUI();

    $('admin-badge').textContent = cfg.admin_set ? '已设置 · 留空保留' : '尚未设置';
    $('admin-badge').className = 'badge' + (cfg.admin_set ? ' success' : '');
    for (const field of $('core-form').elements) {
      if (['directory', 'mode', 'port', 'network'].includes(field.name)) field.disabled = cfg.configured;
    }
    $('topology-note').hidden = !cfg.configured;
    $('mail-form').elements.SMTP_PASSWORD.placeholder = cfg.smtp_password_set ? '已保存 · 留空保留原值' : '填写邮箱授权码';
    $('backup-form').elements.ZIP_PASSWORD.placeholder = cfg.zip_password_set ? '已保存 · 留空保留原值' : '首次配置请设置加密密码';
    $('step-config').classList.toggle('done', cfg.configured);
    $('step-config').querySelector('b').textContent = cfg.configured ? '已保存' : '待配置';
    $('step-token').classList.toggle('done', cfg.admin_set);
    $('step-token').querySelector('b').textContent = cfg.admin_set ? '已保护' : '待设置';

    renderVaultAddresses();
    renderFiles(cfg.files);
    renderExtras(cfg);
    routeHelp();
    if (!dirty.has('core-form')) captureFormBaseline('core-form');
    updateGroupSummaries();
    renderPresentation();
    if (!proxyEnvironment && !proxyDetectionLoading) loadProxyEnvironment();
  } catch (e) {
    if (isSessionTransition(e) || epoch !== authEpoch || seq !== configLoadSeq) return;
    notice(e.message, true);
  }
}

function renderFiles(files) {
  const box = $('backup-files');
  box.replaceChildren();
  if (!files.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    const title = document.createElement('strong');
    title.textContent = '还没有本机备份';
    empty.append(title, document.createTextNode('保存备份计划并启用后，可在「备份目标」点击“立即备份”创建第一份。'));
    box.append(empty);
  }
  for (const file of files) {
    const row = document.createElement('div');
    row.className = 'file-row';
    for (const [i, value] of [
      file.name,
      formatSize(file.size),
      new Date(file.modified * 1000).toLocaleString('zh-CN', { hour12: false }),
    ].entries()) {
      const span = document.createElement(i === 0 ? 'strong' : 'span');
      span.textContent = value;
      row.append(span);
    }
    const actions = document.createElement('div');
    actions.className = 'backup-file-actions';
    const download = document.createElement('a');
    download.textContent = '下载';
    download.href = '/api/backups/download?file=' + encodeURIComponent(file.name);
    actions.append(download);
    if (/\.(zip|7z)$/i.test(file.name)) {
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'secondary compact';
      restore.textContent = '选择恢复';
      restore.onclick = () => {
        const form = $('restore-form');
        if (form.elements.file.value !== file.name) clearPasswordInputs(form);
        form.elements.file.value = file.name;
        form.elements.confirmation.value = '';
        openWorkspaceDialog('restore-backup-dialog');
        form.elements.password.focus();
      };
      actions.append(restore);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'ghost compact danger-text';
      del.textContent = '删除';
      del.onclick = async () => {
        if (
          !(await confirmDialog('永久删除服务器上的本机备份「' + file.name + '」？远程云盘中的备份不受影响。', {
            title: '删除本机备份',
            accept: '确认删除',
            danger: true,
          }))
        ) {
          return;
        }
        await startTask('backup-file-delete', { file: file.name, confirmation: 'DELETE' });
      };
      actions.append(del);
    }
    row.append(actions);
    box.append(row);
  }
  const latest = files[0];
  $('latest-backup').textContent = latest ? new Date(latest.modified * 1000).toLocaleDateString('zh-CN') : '暂无归档';
  $('latest-detail').textContent = latest ? latest.name : '启用自动备份，保护你的数据';
  syncOverviewAppleVisuals();
}

async function refreshStatus({ force = false } = {}) {
  const epoch = authEpoch;
  const seq = ++statusLoadSeq;
  try {
    const status = await api('status');
    if (epoch !== authEpoch || seq !== statusLoadSeq) return;
    const sig = JSON.stringify(status);
    lastStatus = Date.now();
    if (!force && environment && !environment.unknown && sig === lastStatusSig) return;
    lastStatusSig = sig;
    environment = status;
    for (const [name, id] of [
      ['vaultwarden', 'vault'],
      ['vaultwarden-backup', 'backup'],
    ]) {
      const row = status.containers.find(r => r.Names === name);
      const active = row && row.State === 'running';
      setText(
        $(id + '-state'),
        !status.available
          ? status.docker_installed === false
            ? '环境未就绪'
            : '状态未知'
          : !row
          ? '尚未部署'
          : active
          ? '运行中'
          : '已停止'
      );
      $(id + '-state').classList.toggle('good', !!active);
      setText($(id + '-detail'), row ? row.Status : status.message || '完成配置后即可启动');
      if (id === 'vault') {
        $('step-deploy').classList.toggle('done', !!active);
        setText($('step-deploy').querySelector('b'), active ? '已运行' : '待部署');
        setText($('setup-heading'), active ? '你的密码库，正在安心运行。' : '三步，拥有自己的密码库。');
      }
    }
    setHidden($('docker-help'), status.available);
    renderPresentation();
  } catch (e) {
    if (isSessionTransition(e) || epoch !== authEpoch || seq !== statusLoadSeq) return;
    lastStatusSig = '';
    environment = { unknown: true, available: false, docker_installed: null, containers: [] };
    for (const id of ['vault', 'backup']) {
      setText($(id + '-state'), '状态未知');
      $(id + '-state').classList.remove('good');
      setText($(id + '-detail'), '暂时无法读取服务状态');
    }
    renderPresentation();
    notice(e.message, true);
  }
}

/* ==========================================================================
   7. Proxy Discovery, Vault Proxy & Panel Domain
   ========================================================================== */

function proxyNetworkChoices() {
  const choices = new Map();
  const target = $('core-form').elements.PROXY_TARGET.value;
  for (const proxy of proxyEnvironment?.proxies || []) {
    if (!proxy.running || (target && proxy.id !== target)) continue;
    for (const network of proxy.networks || []) {
      if (!choices.has(network)) choices.set(network, []);
      choices.get(network).push(proxy.name + '（' + proxy.kind + '）');
    }
  }
  return choices;
}

function paintProxyEnvironment() {
  const form = $('core-form');
  const mode = form.elements.mode.value;
  const network = form.elements.network;
  const choices = proxyNetworkChoices();
  const select = $('proxy-choice');
  $('proxy-environment').hidden = !!cfg?.configured || proxySourcePreference === 'auto';
  $('detect-proxy').disabled = proxyDetectionLoading;
  $('detect-proxy').textContent = proxyDetectionLoading ? '正在检测…' : '↻ 重新检测';
  select.replaceChildren(new Option('请选择反代使用的网络', ''));
  for (const [name, proxies] of choices) select.add(new Option(proxies.join('、') + ' · ' + name, name));
  setHidden($('proxy-choice-field'), mode !== 'docker_ext' || !!cfg?.configured || !choices.size);
  setDisabled(select, !!cfg?.configured || proxyDetectionLoading);
  const targetSelected = !!form.elements.PROXY_TARGET.value;
  const networkInvalidForTarget = targetSelected && (!choices.size || !choices.has(network.value));
  if (!cfg?.configured && mode === 'docker_ext' && !proxyNetworkEdited) {
    if (
      !network.value ||
      network.value === 'vaultwarden_net' ||
      Object.values(NEW_PROXY_NETWORKS).includes(network.value) ||
      network.value === network.dataset.detected ||
      networkInvalidForTarget
    ) {
      network.value = proxyEnvironment?.complete && choices.size === 1 ? [...choices.keys()][0] : '';
      network.dataset.detected = network.value;
    }
  }
  select.value = choices.has(network.value) ? network.value : '';
  refreshOpenGlassSelect(select);
  let message = '点击“重新检测”读取服务器反代和网络。';
  if (proxyDetectionLoading) {
    message = '正在检测服务器的反代、Docker 网络和 80 / 443 端口…';
  } else if (proxyEnvironment) {
    const env = proxyEnvironment;
    const descriptions = (env.proxies || []).map(p => p.name + '（' + p.kind + (p.running ? '' : '，已停止') + '）');
    if (!env.available || !env.complete) {
      message = env.message || '检测未完成，请重试或手动填写已确认的网络。';
    } else if (descriptions.length) {
      message =
        '检测到 ' +
        descriptions.join('、') +
        '。' +
        (choices.size === 1
          ? '可自动使用网络 ' + [...choices.keys()][0] + '。'
          : choices.size > 1
          ? '存在多个网络，请选择使用哪一个。'
          : '没有可直接接入的自定义网络，请先为反代配置网络。');
    } else {
      message =
        '未检测到可识别的代理容器。' +
        (env.busy_ports?.length
          ? '80 / 443 中已有端口被占用，请确认宿主机反代或其他占用服务。'
          : '新服务器可选择安装 Caddy、NPM 或 Nginx。如有未识别到的反代，也可手动填写其网络。');
    }
    if (env.busy_ports?.length) message += ' 已占用端口：' + env.busy_ports.join(' / ') + '。';
    else if (!env.ports_checked) message += ' 端口占用情况未能完整确认。';
  }
  $('proxy-detection-message').textContent = message;
}

function readSerializedFormMap(id) {
  try {
    return new Map(JSON.parse(serializeFormState(id) || '[]'));
  } catch {
    return new Map();
  }
}

function applyCoreAutoBaseline(beforeMap) {
  if (!dirty.has('core-form')) {
    captureFormBaseline('core-form');
    return;
  }
  if (cfg?.configured || proxySourcePreference !== 'auto' || proxyNetworkEdited || !formBaselines.has('core-form')) return;
  try {
    const baseMap = new Map(JSON.parse(formBaselines.get('core-form') || '[]'));
    const currMap = readSerializedFormMap('core-form');
    for (const key of ['mode', 'PROXY_TARGET', 'network', 'port', 'NPM_ADMIN_PORT', 'NPM_ADMIN_PASSWORD']) {
      if (beforeMap.get(key) === baseMap.get(key)) {
        if (currMap.has(key)) baseMap.set(key, currMap.get(key));
        else baseMap.delete(key);
      }
    }
    formBaselines.set('core-form', JSON.stringify(Array.from(baseMap.entries()).sort((a, b) => a[0].localeCompare(b[0]))));
    syncFormDirty('core-form');
  } catch {}
}

async function loadProxyEnvironment() {
  const epoch = authEpoch;
  const sequence = ++proxyDetectionSequence;
  const beforeStart = readSerializedFormMap('core-form');
  proxyDetectionLoading = true;
  routeHelp();
  applyCoreAutoBaseline(beforeStart);
  try {
    const env = await api('proxy/environment');
    if (epoch !== authEpoch || sequence !== proxyDetectionSequence) return;
    proxyEnvironment = env;
  } catch (error) {
    if (isSessionTransition(error) || epoch !== authEpoch || sequence !== proxyDetectionSequence) return;
    proxyEnvironment = { available: false, complete: false, proxies: [], message: '无法完成反代检测，请重试；也可手动填写已确认的网络。' };
  } finally {
    if (epoch === authEpoch && sequence === proxyDetectionSequence) {
      const beforeFinish = readSerializedFormMap('core-form');
      proxyDetectionLoading = false;
      routeHelp();
      applyCoreAutoBaseline(beforeFinish);
    }
  }
}

function proxySource(mode) {
  return ['caddy', 'npm', 'nginx'].includes(mode) ? 'install' : 'existing';
}

function syncProxyModes(source, selected) {
  const select = $('core-form').elements.mode;
  const options = PROXY_MODES[source];
  if (Array.from(select.options).map(o => o.value).join(',') !== options.map(o => o[0]).join(',')) {
    select.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
  }
  select.value = options.some(o => o[0] === selected) ? selected : options[0][0];
  refreshOpenGlassSelect(select);
  $('proxy-source').disabled = !!cfg?.configured;
  $('proxy-mode-label').textContent = cfg?.configured ? '当前反代配置' : source === 'install' ? '安装的反代' : '已有反代类型';
  $('proxy-mode-help').textContent = cfg?.configured
    ? '沿用已保存的反代配置。'
    : source === 'install'
    ? '安装和 HTTPS 配置由面板任务完成。'
    : '已自动带出接入类型，也可以手动调整。';
}

function resolveSetupChoice() {
  const env = proxyEnvironment;
  const recommend = env?.recommendation;
  if (autoProxyTarget) {
    const proxy = env?.proxies?.find(p => p.id === autoProxyTarget && p.running);
    if (proxy) {
      return { state: 'existing', mode: proxy.source === 'host' ? 'host_ext' : 'docker_ext', target: proxy.id, name: proxy.name, kind: proxy.kind };
    }
    autoProxyTarget = '';
  }
  return recommend || { state: 'unknown', reason: proxyDetectionLoading ? '正在检测服务器环境…' : '尚未完成检测，请重新检测或手动指定。' };
}

function paintAutoSetup(choice) {
  const source = $('proxy-source');
  const saved = source.querySelector('option[value=configured]');
  if (cfg?.configured && proxySource(cfg.mode) === 'install') {
    const labels = { caddy: 'Caddy 自动 HTTPS', npm: 'NPM（面板管理）', nginx: 'Nginx（面板管理）' };
    const option = saved || new Option('', 'configured');
    option.textContent = '当前配置：' + (labels[cfg.mode] || cfg.mode);
    if (!saved) source.add(option);
    source.value = 'configured';
  } else {
    saved?.remove();
    source.value = cfg?.configured
      ? 'existing'
      : proxySourcePreference === 'auto'
      ? choice.state === 'existing'
        ? 'existing'
        : choice.state === 'install'
        ? 'install'
        : 'auto'
      : proxySourcePreference;
  }
  source.disabled = !!cfg?.configured;
  const active = !cfg?.configured && proxySourcePreference === 'auto';
  const needsChoice = choice.state === 'choose';
  const unresolved = choice.state === 'unknown';
  $('proxy-auto-status').hidden = !active || proxyDetectionLoading || (!needsChoice && !unresolved);
  $('auto-proxy-target-field').hidden = !active || (!needsChoice && !(choice.state === 'existing' && (proxyEnvironment?.proxies?.length || 0) > 1));
  const existingOption = source.querySelector('option[value=existing]');
  const installOption = source.querySelector('option[value=install]');
  const kind = choice.kind === 'Nginx Proxy Manager' ? 'NPM' : choice.kind;
  existingOption.textContent =
    active && choice.state === 'existing'
      ? '使用已有反代（检测到 ' + kind + '）'
      : active && needsChoice
      ? '使用已有反代（检测到多个或需确认）'
      : '使用已有反代';
  installOption.textContent = active && choice.state === 'install' ? '安装新的反代（未检测到反代）' : '安装新的反代';
  source.title = active && choice.state === 'existing' ? '检测到 ' + choice.kind + ' · ' + choice.name : source.selectedOptions[0]?.textContent || '';
  let help = cfg?.configured
    ? '沿用当前已保存的配置。'
    : proxyDetectionLoading
    ? '正在确认服务器环境…'
    : active && choice.state === 'existing'
    ? '已自动选中，可按需要调整接入类型。'
    : active && choice.state === 'install'
    ? '可在下方选择 Caddy、NPM 或 Nginx。'
    : active
    ? '请根据检测结果确认，或手动选择接入方式。'
    : '已使用你的手动选择。';
  if (proxyEnvironment?.docker_installed === false) help += ' 请先在运行概览安装 Docker。';
  $('proxy-source-help').textContent = help;
  $('auto-detect-proxy').disabled = proxyDetectionLoading;
  $('auto-detect-proxy').textContent = proxyDetectionLoading ? '检测中…' : '↻ 重新检测';
  $('refresh-proxy-logs').disabled = proxyDetectionLoading;
  refreshOpenGlassSelect(source);
  if (!active) return;
  const title = $('proxy-auto-title');
  const reason = $('proxy-auto-reason');
  const select = $('auto-proxy-target');
  select.replaceChildren(new Option('请选择检测到的反代', ''));
  for (const proxy of proxyEnvironment?.proxies || []) {
    const option = new Option(proxy.name + '（' + proxy.kind + (proxy.running ? '' : '，已停止') + '）', proxy.id);
    option.disabled = !proxy.running || (proxy.source !== 'host' && !proxy.networks?.length);
    select.add(option);
  }
  select.add(new Option('手动填写已有反代 / Docker 网络', '__manual__'));
  select.value = choice.target || '';
  refreshOpenGlassSelect(select);
  $('auto-proxy-target-field').hidden = choice.state !== 'choose' && !(choice.state === 'existing' && (proxyEnvironment?.proxies?.length || 0) > 1);
  if (proxyDetectionLoading) {
    title.textContent = '正在检测服务器环境…';
    reason.textContent = '正在识别已有反代和入口端口，无需先判断服务器是否安装过反代。';
  } else if (choice.state === 'existing') {
    title.textContent = '已自动选择：使用 ' + choice.kind;
    reason.textContent =
      '检测到 ' +
      choice.name +
      '，将接入现有反代，不会重复安装反代。' +
      (choice.mode === 'docker_ext' ? '面板会读取它的 Docker 网络。' : '使用本机转发端口接入现有服务。');
  } else if (choice.state === 'install') {
    title.textContent = '入口空闲，已选择新装反代';
    reason.textContent = '推荐配置简单的 Caddy，也可以在下方改选 NPM 或 Nginx。';
  } else {
    title.textContent = choice.state === 'choose' ? '请选择检测到的反代' : '环境暂未确认';
    reason.textContent = choice.reason || '请重新检测，或在服务器环境中切换到手动选择。';
  }
  if (proxyEnvironment?.docker_installed === false) {
    reason.textContent += ' Vaultwarden 还需要 Docker，请先在运行概览安装。';
  }
}

function paintProxyLogSources() {
  const select = $('proxy-log-source');
  if (!select) return;
  const sources = proxyEnvironment?.log_sources || proxyEnvironment?.proxies || [];
  select.replaceChildren(
    new Option(sources.length ? '请选择日志来源' : proxyDetectionLoading ? '正在检测反代…' : '未检测到可读取的反代', '')
  );
  for (const source of sources) {
    select.add(new Option(source.name + '（' + source.kind + (source.running ? '' : '，已停止') + '）', source.id));
  }
  const target =
    sources.find(p => p.id === proxyLogPreference) ||
    sources.find(p => p.id === cfg?.proxy_target) ||
    sources.find(p => p.id === $('core-form').elements.PROXY_TARGET.value) ||
    (sources.length === 1 ? sources[0] : null);
  select.value = target?.id || '';
  select.disabled = proxyDetectionLoading || !sources.length;
  refreshOpenGlassSelect(select);
  for (const card of document.querySelectorAll('[data-task="proxy-logs"]')) {
    const title = card.querySelector('strong');
    if (title) title.textContent = target ? target.kind + ' 日志' : '反代日志';
    const detail = card.querySelector('small');
    if (detail) detail.textContent = target ? '日志来源：' + target.name : '先检测并选择实际使用的服务';
  }
  $('proxy-log-hint').textContent = target
    ? '将读取 ' + target.name + ' 的日志。'
    : sources.length > 1
    ? '检测到多个反代，请选择实际使用的服务。'
    : '尚未部署或未能识别反代。可重新检测服务器环境。';
}

function renderNpmLink(id, proxy) {
  const link = $(id);
  if (!link) return;
  const port = Number(proxy?.admin_port);
  let host = proxy?.admin_bind || '';
  const wildcard = ['', '0.0.0.0', '::'].includes(host);
  if (wildcard) {
    const bind = host;
    host = location.hostname;
    if ((bind === '0.0.0.0' && host.includes(':')) || (bind === '::' && !host.includes(':'))) host = '';
  }
  const ip = /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(host) || /^\[?[0-9a-f]*:[0-9a-f:.]+\]?$/i.test(host);
  link.removeAttribute('href');
  link.hidden = true;
  if (
    !ip ||
    proxy?.admin_local ||
    host.startsWith('127.') ||
    host === '::1' ||
    host === '[::1]' ||
    host === '169.254.169.254' ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    return;
  }
  if (host.includes(':') && !host.startsWith('[')) host = '[' + host + ']';
  try {
    link.href = new URL('http://' + host + ':' + port + '/').href;
    link.hidden = false;
  } catch {}
}

function renderManagedProxy() {
  const proxy = cfg?.proxy || {};
  const npm = proxy.kind === 'npm';
  const managed = !!proxy.managed;
  $('managed-proxy-info').hidden = !managed || !npm || externalProxyMethod !== 'managed';
  $('open-vault-npm-tools').hidden = !managed || !npm;
  $('npm-access').hidden = !npm;
  const hideRemoveProxy = !managed || $('remove-form').elements.scope.value === 'backup';
  $('remove-proxy-field').hidden = hideRemoveProxy;
  $('remove-form').elements.remove_proxy.disabled = hideRemoveProxy;
  if (hideRemoveProxy) $('remove-form').elements.remove_proxy.checked = false;
  if ($('remove-summary')) $('remove-summary').textContent = removalDescription();
  if (npm) {
    const instance = (proxyEnvironment?.proxies || []).find(
      item => item.source === 'docker' && item.name === 'nginx-proxy-manager' && item.running
    );
    renderNpmLink('open-npm', instance);
    const localOnly =
      Boolean(instance?.admin_local) ||
      Boolean(proxy.admin_local) ||
      (typeof instance?.admin_bind === 'string' &&
        (instance.admin_bind.startsWith('127.') || instance.admin_bind === '::1' || instance.admin_bind === '[::1]'));
    const adminPort = instance?.admin_port || proxy.admin_port || 8181;
    setText(
      $('managed-proxy-description'),
      localOnly
        ? '面板已保存 NPM 管理账号，可按需查看或复制。NPM 管理端口默认仅监听本机回环地址（127.0.0.1:' +
          adminPort +
          '），如需远程访问请使用 SSH 端口转发或通过 HTTPS 反代访问。'
        : '面板已保存 NPM 管理账号，可按需查看或复制。'
    );
  } else if (managed) {
    setText(
      $('managed-proxy-description'),
      'Nginx 与证书续期服务由面板管理；修改域名后保存并应用配置，证书申请失败会恢复之前的 Nginx 配置。'
    );
  }
}

function prefillExternalNpmEmail() {
  const form = $('external-npm-form');
  const email = form?.elements.email;
  const select = form?.elements.target;
  const record = cfg?.external_proxy;
  if (!email || !select || externalNpmEmailTouched || document.activeElement === email || email.value) return;
  const selectedLabel = select.selectedOptions[0]?.textContent || '';
  const matchesTarget =
    (record?.target && record.target === select.value) ||
    (record?.proxy && selectedLabel && record.proxy === selectedLabel);
  if (cfg?.configured && record?.email && matchesTarget) {
    email.value = record.email;
  }
}

function renderExternalProxyGuide() {
  const core = $('core-form');
  const configured = !!cfg?.configured;
  const mode = configured ? core.elements.mode.value || cfg?.mode || '' : cfg?.mode || core.elements.mode.value;
  const card = $('external-proxy-card');
  const address = cfg?.core?.DOMAIN || '';
  const corePending = cfg?.application?.core === 'pending';
  const vaultUrl = parseVaultHttpsUrl(address);
  setText($('proxy-current-domain'), address || '尚未配置域名');
  const vaultLink = $('open-vault-domain');
  setHidden(vaultLink, !vaultUrl);
  if (vaultUrl) {
    if (vaultLink.href !== vaultUrl.href) vaultLink.href = vaultUrl.href;
  } else if (vaultLink.hasAttribute('href')) {
    vaultLink.removeAttribute('href');
  }
  const baseRouteText = !address
    ? '在密码库基本信息中设置访问地址。'
    : cfg?.proxy?.managed || mode === 'caddy'
    ? '由面板管理反代与 HTTPS。'
    : mode === 'host_ext'
    ? '使用宿主机反代。'
    : '使用已有容器反代。';
  setText($('proxy-current-route'), address && corePending ? baseRouteText.replace(/。$/, '') + '（有新配置待应用）。' : baseRouteText);

  const external = configured && mode === 'docker_ext' && !cfg?.proxy?.managed;
  setHidden(card, !external || !['auto', 'manual'].includes(externalProxyMethod));
  setHidden($('external-method-auto'), true);
  setHidden($('external-method-manual'), !external);
  setHidden($('external-npm-empty'), true);
  if (!external) {
    clearPasswordInputs($('external-npm-form'));
    return;
  }

  const target = cfg?.proxy_target || '';
  const network = cfg?.network || '';
  const runningNpmsOnNetwork = (proxyEnvironment?.proxies || []).filter(
    p => p.kind === 'Nginx Proxy Manager' && p.running && network && p.networks?.includes(network)
  );
  const exactTargetChoices = target ? runningNpmsOnNetwork.filter(p => p.id === target) : runningNpmsOnNetwork;
  const targetRecreated = !!target && !exactTargetChoices.length && runningNpmsOnNetwork.length > 0;
  const choices = exactTargetChoices.length ? exactTargetChoices : runningNpmsOnNetwork;
  const form = $('external-npm-form');
  const select = form.elements.target;
  const previous = select.value;
  const nextOptions = (choices.length > 1 ? [['', '请选择 NPM 实例']] : []).concat(choices.map(p => [p.id, p.name]));
  const currentSignature = Array.from(select.options).map(o => o.value + ':' + o.textContent).join('|');
  const nextSignature = nextOptions.map(o => o[0] + ':' + o[1]).join('|');
  if (currentSignature !== nextSignature) {
    select.replaceChildren(...nextOptions.map(([v, label]) => new Option(label, v)));
    if (choices.some(p => p.id === previous)) select.value = previous;
    refreshOpenGlassSelect(select);
  }
  setHidden($('vault-npm-instance'), choices.length === 1);

  const record = cfg?.external_proxy;
  const automatic = choices.length > 0 && externalProxyMethod === 'auto';
  setHidden($('external-npm-auto'), !automatic);
  setHidden($('external-manual-body'), externalProxyMethod !== 'manual');
  const showEmptyAuto = externalProxyMethod === 'auto' && !choices.length;
  setHidden($('external-npm-empty'), !showEmptyAuto);
  if (showEmptyAuto) {
    setText(
      $('external-npm-empty-message'),
      target
        ? '原绑定的 NPM 容器未在运行或已离开网络 ' +
          (network || '（未设置）') +
          '（可能已停止或重建）。请确认容器运行后重新检测，或关闭弹窗改用“手动配置”。'
        : '当前在网络 ' +
          (network || '（未设置）') +
          ' 上未检测到运行中的 NPM 容器。请确认容器运行后重新检测，或关闭弹窗改用“手动配置”。'
    );
  }
  if (record?.recorded && vaultUrl && record.domain === vaultUrl.hostname) {
    setText(
      $('proxy-current-route'),
      corePending ? 'NPM 站点已配置（主服务有新配置待应用）。' : 'NPM 站点已配置。'
    );
  }
  setHidden($('external-method-auto'), !choices.length);
  setDisabled($('external-method-auto'), taskRunning || panelUpdating);
  setText(
    $('external-manual-description'),
    choices.length
      ? '在 NPM 的 Hosts → Proxy Hosts 中点击 Add Proxy Host，按下列参数填写。已有同域名站点时请检查原规则。'
      : '在现有反代中添加下列域名与转发目标；已有同域名规则时，请先检查原配置。'
  );
  setText(
    $('external-manual-ssl'),
    choices.length
      ? '开启 Websockets Support。SSL 中选择已有证书或 Request a new SSL Certificate，再开启 Force SSL 和 HTTP/2。申请证书前，将域名解析到本服务器并放行 80 / 443。'
      : '为站点启用 WebSocket 支持和 HTTPS 证书，将域名解析到本服务器；证书申请方式由现有反代管理。'
  );

  let domain = address.trim();
  if (domain) {
    try {
      domain = new URL(domain.includes('://') ? domain : 'https://' + domain).hostname;
    } catch {
      domain = '';
    }
  }
  if ($('external-route-domain').value !== domain) $('external-route-domain').value = domain;
  setText(
    $('external-route-network'),
    'Scheme 填 http，Forward Hostname / IP 填 vaultwarden，Forward Port 填 80。NPM 与密码库需处于同一 Docker 网络：' +
      (network || '尚未设置') +
      '。' +
      (corePending ? '（主服务有新配置待应用，请先应用后再验证反代。）' : '')
  );
  const running = environment?.containers?.some(row => row.Names === 'vaultwarden' && row.State === 'running');
  setDisabled(
    form.querySelector('button[type=submit]'),
    taskRunning || panelUpdating || !configured || !running || hasUnsaved('core') || corePending || !choices.length
  );
  setText(
    $('external-npm-ready'),
    !configured
      ? '请先保存主服务配置。'
      : !running
      ? '请先启用主服务，再创建反代站点。'
      : hasUnsaved('core') || corePending
      ? '请先保存并应用主服务修改。'
      : targetRecreated
      ? '原绑定的 NPM 容器可能已重建，请确认所选运行中实例后继续。'
      : '请先将域名解析到服务器。'
  );

  const selected = choices.find(p => p.id === select.value);
  renderNpmLink('external-open-npm', selected);
  renderNpmLink('vault-auto-open-npm', selected);
}

$('external-npm-form').onsubmit = async event => {
  event.preventDefault();
  if (await startTask('existing-npm', formValues('external-npm-form'))) {
    clearPasswordInputs($('external-npm-form'));
  }
};
$('external-npm-form').elements.email.addEventListener('input', () => {
  externalNpmEmailTouched = true;
});
$('external-npm-form').elements.target.onchange = () => {
  externalNpmEmailTouched = false;
  renderExternalProxyGuide();
  prefillExternalNpmEmail();
};

$('edit-vault-domain')?.addEventListener('click', event => {
  event.preventDefault();
  location.hash = 'vault';
  route();
  const coreForm = $('core-form');
  revealGroup(coreForm);
  requestAnimationFrame(() => coreForm?.elements.DOMAIN?.focus());
});

function openVaultProxy(method, title) {
  externalProxyMethod = method;
  externalNpmEmailTouched = false;
  $('vault-domain-dialog-title').textContent = title;
  renderManagedProxy();
  renderExternalProxyGuide();
  if (method === 'auto') prefillExternalNpmEmail();
  openWorkspaceDialog('vault-domain-dialog');
}

$('external-method-auto').onclick = () => openVaultProxy('auto', '自动配置密码库反代');
$('external-method-manual').onclick = () => openVaultProxy('manual', '手动配置密码库反代');
$('open-vault-npm-tools').onclick = () => openVaultProxy('managed', 'NPM 管理');

function routeHelp() {
  const form = $('core-form');
  let mode = form.elements.mode.value;
  const choice = resolveSetupChoice();
  if (!cfg?.configured && proxySourcePreference === 'auto') {
    if (choice.state === 'install') {
      syncProxyModes('install', autoInstallMode);
      mode = form.elements.mode.value;
      form.elements.PROXY_TARGET.value = '';
    } else if (choice.state === 'existing') {
      syncProxyModes('existing', choice.mode);
      mode = form.elements.mode.value;
      form.elements.PROXY_TARGET.value = choice.target || '';
      lastAutoProxyTarget = choice.target || '';
    } else {
      form.elements.mode.replaceChildren(new Option(proxyDetectionLoading ? '正在检测…' : '请先确认服务器环境', ''));
      refreshOpenGlassSelect(form.elements.mode);
      mode = '';
      form.elements.PROXY_TARGET.value = '';
      $('proxy-source').value = 'auto';
      $('proxy-source').disabled = false;
      $('proxy-mode-label').textContent = '检测结果';
    }
  } else {
    syncProxyModes(proxySource(mode), mode);
    mode = form.elements.mode.value;
    if (!cfg?.configured) {
      const recovered =
        !proxyNetworkEdited && lastAutoProxyTarget
          ? (proxyEnvironment?.proxies || []).find(
              p => p.id === lastAutoProxyTarget && p.running && (p.source === 'host' ? 'host_ext' : 'docker_ext') === mode
            )
          : null;
      form.elements.PROXY_TARGET.value = recovered ? recovered.id : '';
    }
  }

  form.elements.mode.required = true;
  form.elements.mode.closest('label').hidden = false;
  form.elements.mode.setCustomValidity(
    !cfg?.configured && proxySourcePreference === 'auto' && !mode ? '请先完成服务器环境检测，或手动选择接入方式。' : ''
  );
  paintAutoSetup(choice);
  paintProxyLogSources();

  $('npm-port-field').hidden = mode !== 'npm';
  $('npm-password-field').hidden = mode !== 'npm';
  form.elements.NPM_ADMIN_PORT.disabled = mode !== 'npm' || !!cfg?.configured;
  form.elements.NPM_ADMIN_PASSWORD.disabled = mode !== 'npm';
  if (mode !== 'npm') {
    if (form.elements.NPM_ADMIN_PASSWORD.value) form.elements.NPM_ADMIN_PASSWORD.value = '';
    resetPasswordVisibility($('npm-password-field'));
  }
  form.elements.NPM_ADMIN_PASSWORD.placeholder = cfg?.configured ? '留空保留现有密码' : '留空自动生成随机密码';
  form.elements.SERVER_ADMIN_EMAIL.required = ['npm', 'nginx'].includes(mode);
  $('npm-password-label').textContent = cfg?.configured ? 'NPM 当前管理密码' : 'NPM 管理密码';
  $('npm-password-help').textContent = cfg?.configured
    ? '留空保留。若在 NPM 改过密码，请在这里填写当前密码，以便面板继续自动配置站点。'
    : '留空自动生成随机密码；保存后可在「域名与反代」查看管理账号。';
  if (cfg?.proxy?.admin_port) form.elements.NPM_ADMIN_PORT.value = cfg.proxy.admin_port;

  renderManagedProxy();
  const portHidden = mode !== 'host_ext';
  form.elements.port.closest('label').hidden = portHidden;
  form.elements.port.disabled = !!cfg?.configured || portHidden;
  form.elements.network.closest('label').hidden = mode !== 'docker_ext';
  form.elements.network.required = mode === 'docker_ext' && !cfg?.configured;
  if (!cfg?.configured) {
    if (mode !== 'docker_ext') form.elements.network.value = NEW_PROXY_NETWORKS[mode] || cfg?.network || 'vaultwarden_net';
    else if (proxyNetworkEdited) form.elements.network.value = proxyManualNetwork;
  }

  paintProxyEnvironment();
  renderExternalProxyGuide();

  if (!cfg?.configured && mode === 'npm') {
    $('route-help').textContent =
      '新装 NPM：自动启动代理、创建管理账号、配置密码库站点并申请 HTTPS；无需再手动新增转发规则。需要域名已解析到本机，80 / 443 和管理端口可用。';
    return;
  }
  if (!cfg?.configured && mode === 'nginx') {
    $('route-help').textContent =
      '新装 Nginx：自动生成反代配置、申请 HTTPS 并启用证书续期；无需手写 Nginx 配置。需要域名已解析到本机，80 / 443 端口可用。';
    return;
  }
  if (cfg?.configured && ['npm', 'nginx'].includes(mode)) {
    $('route-help').textContent =
      mode === 'npm'
        ? '当前由面板安装的 NPM 提供 HTTPS；保存并应用配置会自动更新密码库站点。'
        : '当前由面板安装的 Nginx 提供 HTTPS，证书定时续期。保存后应用配置以生效。';
    return;
  }
  if (cfg?.configured) {
    $('route-help').textContent =
      mode === 'caddy'
        ? '当前使用 Caddy 自动 HTTPS，代理目标为 vaultwarden:80。更换域名后保存并应用配置。'
        : mode === 'host_ext'
        ? '当前使用宿主机反向代理，转发目标为 http://127.0.0.1:' + form.elements.port.value + '，域名和证书由现有反代管理。'
        : '当前通过 Docker 网络 ' + form.elements.network.value + ' 接入容器反代，转发目标为 http://vaultwarden:80，域名和证书由现有反代管理。';
    return;
  }
  $('route-help').textContent =
    mode === 'caddy'
      ? '无需预装反代：部署时自动启动 Caddy 容器并申请 HTTPS 证书。请将域名解析到本服务器并放行 80 / 443；若端口已有服务，请选择已有反代方式。'
      : mode === 'host_ext'
      ? '使用服务器上已经运行的 Nginx、Caddy 等反代，转发到 http://127.0.0.1:' + form.elements.port.value + '，域名和 HTTPS 由现有反代配置。此选项不会安装宿主机反代。'
      : '使用已运行的 NPM、Caddy、Traefik 等代理容器，Vaultwarden 加入所选网络；在现有反代中添加密码库域名，目标填写 http://vaultwarden:80 并配置 HTTPS。此选项不会安装 NPM，也不会改写已有反代配置。';
}

$('proxy-source').onchange = () => {
  proxySourcePreference = $('proxy-source').value;
  if (proxySourcePreference === 'auto') {
    const network = $('core-form').elements.network;
    proxyNetworkEdited = false;
    proxyManualNetwork = '';
    network.value = '';
    network.dataset.detected = '';
  } else {
    syncProxyModes(proxySourcePreference);
  }
  routeHelp();
  syncFormDirty('core-form');
  if ((proxySourcePreference === 'auto' || !proxyEnvironment) && !proxyDetectionLoading) loadProxyEnvironment();
};

$('core-form').elements.mode.onchange = () => {
  if (!cfg?.configured) {
    proxySourcePreference = proxySource($('core-form').elements.mode.value);
    if (proxySourcePreference === 'install') autoInstallMode = $('core-form').elements.mode.value;
  }
  routeHelp();
  syncFormDirty('core-form');
  if (!cfg?.configured && !proxyEnvironment && !proxyDetectionLoading) loadProxyEnvironment();
};

$('core-form').elements.port.oninput = routeHelp;
$('core-form').elements.network.oninput = () => {
  proxyNetworkEdited = true;
  proxyManualNetwork = $('core-form').elements.network.value;
  if (!cfg?.configured && proxySourcePreference === 'auto') {
    const choices = proxyNetworkChoices();
    if (!choices.has(proxyManualNetwork)) {
      proxySourcePreference = 'existing';
      autoProxyTarget = '';
    }
  }
  routeHelp();
};
$('proxy-choice').onchange = () => {
  if (!$('proxy-choice').value) return;
  $('core-form').elements.network.value = $('proxy-choice').value;
  proxyNetworkEdited = true;
  proxyManualNetwork = $('proxy-choice').value;
  routeHelp();
  syncFormDirty('core-form');
};
$('proxy-log-source').onchange = () => {
  proxyLogPreference = $('proxy-log-source').value;
  paintProxyLogSources();
};
$('refresh-proxy-logs').onclick = loadProxyEnvironment;
$('detect-proxy').onclick = loadProxyEnvironment;
$('auto-detect-proxy').onclick = loadProxyEnvironment;
$('auto-proxy-target').onchange = () => {
  if ($('auto-proxy-target').value === '__manual__') {
    autoProxyTarget = '';
    proxySourcePreference = 'existing';
    syncProxyModes('existing');
    routeHelp();
    syncFormDirty('core-form');
    return;
  }
  autoProxyTarget = $('auto-proxy-target').value;
  proxyNetworkEdited = false;
  proxyManualNetwork = '';
  const network = $('core-form').elements.network;
  network.value = '';
  network.dataset.detected = '';
  routeHelp();
  syncFormDirty('core-form');
};

$('show-npm-credentials').onclick = async () => {
  if (!$('npm-credentials').hidden) {
    npmCredentialsSequence++;
    $('npm-credentials').hidden = true;
    $('npm-login-password').value = '';
    $('npm-login-password').type = 'password';
    $('show-npm-credentials').textContent = '查看 NPM 管理账号';
    return;
  }
  const sequence = ++npmCredentialsSequence;
  const openedInDialog = !!$('vault-domain-dialog')?.open;
  try {
    const credentials = await api('proxy/credentials', {});
    if (sequence !== npmCredentialsSequence || (openedInDialog && !$('vault-domain-dialog')?.open)) return;
    $('npm-login-email').value = credentials.email;
    $('npm-login-password').value = credentials.password;
    $('npm-login-password').type = 'text';
    $('npm-credentials').hidden = false;
    $('show-npm-credentials').textContent = '隐藏 NPM 管理账号';
  } catch (error) {
    if (!isSessionTransition(error)) notice(error.message, true);
  }
};

/* ---------- Panel Domain Management ---------- */

function renderPanelDomain() {
  const routeInfo = settingsSnapshot?.panel_route;
  const origins = (settingsSnapshot?.origins || []).filter(origin => typeof origin === 'string' && origin.startsWith('https://'));
  const address =
    routeInfo?.origin ||
    settingsSnapshot?.preferred_origin ||
    (origins.includes(location.origin) ? location.origin : origins[0]);
  const verified = !!routeInfo?.origin;
  const alternate = settingsSnapshot?.preferred_origin;
  const alternateLink = $('panel-alternate-domain');
  alternateLink.hidden = !alternate || alternate === address;
  if (!alternateLink.hidden) alternateLink.href = alternate;

  $('panel-access-address').textContent = address || (settingsSnapshot ? '尚未配置域名' : '正在读取域名…');
  $('panel-access-state').textContent = routeInfo?.protected
    ? 'HTTPS 已验证 · 公网直连已限制'
    : verified
    ? 'HTTPS 已验证 · 登录新域名后自动关闭公网直连'
    : address
    ? '已保存域名 · 反代状态未验证'
    : '当前可通过 IP 和端口访问。';

  const link = $('open-panel-domain');
  link.hidden = !address;
  if (address) link.href = address;

  const canProtect = routeInfo?.origin === location.origin && !routeInfo.protected;
  $('protect-panel-port').hidden = !canProtect;

  const savedOriginsBox = $('panel-saved-origins');
  if (savedOriginsBox) {
    const extraOrigins = origins.filter(item => item !== routeInfo?.origin);
    const originsKey = JSON.stringify([location.origin, extraOrigins]);
    savedOriginsBox.hidden = extraOrigins.length === 0;
    if (originsKey !== lastSavedOriginsKey) {
      lastSavedOriginsKey = originsKey;
      savedOriginsBox.replaceChildren();
      for (const item of extraOrigins) {
        const chip = document.createElement('span');
        chip.className = 'origin-chip';
        chip.append(document.createTextNode(item.replace(/^https:\/\//, '')));
        if (item !== location.origin) {
          const removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.title = '移除此允许域名';
          removeBtn.setAttribute('aria-label', '移除域名 ' + item);
          removeBtn.textContent = '×';
          removeBtn.onclick = async () => {
            if (
              !(await confirmDialog('从面板允许列表中移除「' + item + '」？移除后该域名将无法访问本面板。', {
                title: '移除已保存域名',
                accept: '确认移除',
                danger: true,
              }))
            ) {
              return;
            }
            try {
              await api('domain/remove', { origin: item });
              await loadSettings();
              notice('已移除域名 ' + item + '。');
            } catch (error) {
              if (!isSessionTransition(error)) notice(error.message, true);
            }
          };
          chip.append(removeBtn);
        }
        savedOriginsBox.append(chip);
      }
    }
  }

  const proxy = panelProxyOptions.find(item => item.id === $('panel-proxy').value);
  if (!panelProxyOptions.length && panelProxyMethod === 'auto') panelProxyMethod = 'manual';
  const repair = panelRepair;
  const editing = panelEditing;
  const method = editing ? panelProxyMethod || (!panelProxyOptions.length && panelProxyChecked ? 'manual' : '') : '';
  const automatic = method === 'auto';
  const manual = method === 'manual';
  const needsCredentials = repair ? !repair.managed : automatic && !!proxy && !proxy.managed;

  $('panel-repair-check').hidden = !routeInfo?.proxy;
  $('edit-panel-domain').textContent = address ? '修改配置' : '配置访问';
  $('panel-access-methods').hidden = !editing || !!repair;
  $('panel-repair-check').disabled = taskRunning || panelUpdating || panelRepairChecking || panelDomainSubmitting;
  $('edit-panel-domain').disabled = taskRunning || panelUpdating || panelRepairChecking || panelDomainSubmitting;
  $('domain').closest('label').hidden = !!repair;
  $('domain').required = !repair;

  for (const [id, selected] of [
    ['panel-method-auto', automatic],
    ['panel-method-manual', manual],
  ]) {
    const button = $(id);
    button.className = selected ? 'primary' : 'secondary';
    button.setAttribute('aria-pressed', String(selected));
  }
  $('panel-method-auto').disabled = !panelProxyOptions.length;
  $('domain-form').hidden = !method && !repair;
  $('panel-proxy-field').hidden = !!repair || !automatic || panelProxyOptions.length < 2;
  $('panel-proxy-help').hidden = !!repair || !automatic;
  $('panel-proxy-help').textContent = panelProxyScanning
    ? '正在检测反代…'
    : proxy?.managed
    ? '使用面板已保存的 NPM 账号。'
    : proxy
    ? '使用已有 NPM 账号。密码仅用于本次配置。'
    : '请选择用于配置的 NPM。';
  renderNpmLink('panel-open-npm', !repair && needsCredentials ? proxy : null);
  $('panel-manual-guide').hidden = !manual || !!repair;
  $('panel-manual-upstream').textContent = routeInfo?.protected
    ? '当前限制下请沿用已有反代的转发目标。'
    : settingsSnapshot?.port
    ? '宿主机反代转发到 http://127.0.0.1:' + settingsSnapshot.port + '。Docker 反代请使用容器可达的宿主机地址和同一端口。'
    : '宿主机反代转发到面板本机监听端口。Docker 反代请使用容器可达的宿主机地址和同一端口。';

  const credentials = $('panel-npm-credentials');
  credentials.hidden = !needsCredentials;
  for (const input of credentials.querySelectorAll('input')) {
    input.required = needsCredentials;
    input.disabled = !needsCredentials;
  }
  const submit = $('configure-panel-domain');
  submit.textContent = repair ? '执行修复并验证' : manual ? '保存域名' : '配置域名与 HTTPS';
  submit.disabled =
    panelDomainSubmitting || (!repair && (!method || (automatic && !proxy) || panelProxyScanning)) || taskRunning || panelUpdating;
  $('detect-panel-proxy').disabled = panelProxyScanning || taskRunning || panelUpdating;
  $('protect-panel-port').disabled = panelPortProtecting || taskRunning || panelUpdating;
}

async function loadSettings() {
  const epoch = authEpoch;
  const seq = ++settingsLoadSeq;
  try {
    const nextSettings = await api('settings');
    if (epoch !== authEpoch || seq !== settingsLoadSeq) return;
    settingsSnapshot = nextSettings;
    renderPanelDomain();
    renderPresentation();
    if (location.hash === '#proxy' && !panelProxyChecked) detectPanelProxy();
  } catch (error) {
    if (!isSessionTransition(error) && epoch === authEpoch && seq === settingsLoadSeq) {
      notice(error.message, true);
    }
  }
}

async function detectPanelProxy() {
  if (panelProxyScanning) return;
  const epoch = authEpoch;
  const seq = ++panelProxySequence;
  panelProxyScanning = true;
  renderPanelDomain();
  const previous = $('panel-proxy').value;
  setText($('panel-proxy-status'), '正在检测宿主机和 Docker 容器…');
  setText($('proxy-summary-caption'), '检测中…');
  const list = $('detected-proxies');
  list.replaceChildren();
  list.hidden = true;
  try {
    const result = await api('domain/proxies');
    if (epoch !== authEpoch || seq !== panelProxySequence) return;
    panelProxyOptions = result.proxies;
    panelProxyChecked = true;
    for (const proxy of result.detected) {
      const item = document.createElement('li');
      const kind = document.createElement('strong');
      kind.textContent = proxy.kind + (proxy.name && proxy.name !== proxy.kind ? ' · ' + proxy.name : '');
      const status = document.createElement('span');
      status.className = 'muted';
      status.textContent =
        (proxy.source === 'host' ? '宿主机' : 'Docker') +
        ' · ' +
        (proxy.running ? '运行中' : '未运行') +
        (proxy.automatic ? ' · 可自动配置面板' : '');
      item.append(kind, status);
      list.append(item);
    }
    list.hidden = !result.detected.length;
    const kinds = [...new Set(result.detected.map(proxy => (proxy.kind === 'Nginx Proxy Manager' ? 'NPM' : proxy.kind)))];
    $('proxy-summary-caption').textContent = kinds.length ? kinds.join('、') : result.message ? '检测未完成' : '未检测到反代';

    const select = $('panel-proxy');
    select.replaceChildren(new Option('请选择用于公网访问的 NPM', ''));
    for (const proxy of panelProxyOptions) select.add(new Option('NPM · ' + proxy.name, proxy.id));
    const savedProxyName = settingsSnapshot?.panel_route?.proxy;
    select.value = panelProxyOptions.some(proxy => proxy.id === previous)
      ? previous
      : (savedProxyName && panelProxyOptions.find(proxy => proxy.name === savedProxyName)?.id) ||
        panelProxyOptions.find(proxy => proxy.managed)?.id ||
        (panelProxyOptions.length === 1 ? panelProxyOptions[0].id : '');
    refreshOpenGlassSelect(select);
    if (panelEditing && !panelProxyMethod && settingsSnapshot?.panel_route?.proxy) {
      panelProxyMethod = panelProxyOptions.length ? 'auto' : 'manual';
    }
    $('panel-proxy-field').hidden = !panelProxyOptions.length;
    $('panel-proxy-status').textContent = result.message || (result.detected.length ? '已检测到 ' + result.detected.length + ' 个服务。' : '未检测到反代。');
  } catch (error) {
    if (isSessionTransition(error) || epoch !== authEpoch || seq !== panelProxySequence) return;
    panelProxyOptions = [];
    $('panel-proxy-field').hidden = true;
    $('panel-proxy-status').textContent = error.message;
    $('proxy-summary-caption').textContent = '检测失败';
  } finally {
    if (epoch === authEpoch && seq === panelProxySequence) {
      panelProxyScanning = false;
      renderPanelDomain();
    }
  }
}

$('detect-panel-proxy').onclick = detectPanelProxy;
$('panel-domain-dialog').addEventListener('close', () => {
  if ($('panel-domain-dialog').open) return;
  clearPasswordInputs($('domain-form'));
  panelProxyMethod = '';
  panelRepair = null;
  panelEditing = false;
  $('panel-repair-result').hidden = true;
  renderPanelDomain();
});
$('vault-domain-dialog').addEventListener('close', () => {
  if ($('vault-domain-dialog').open) return;
  npmCredentialsSequence++;
  externalNpmEmailTouched = false;
  clearPasswordInputs($('external-npm-form'));
  $('npm-login-password').value = '';
  $('npm-login-password').type = 'password';
  $('npm-credentials').hidden = true;
  $('show-npm-credentials').textContent = '查看 NPM 管理账号';
  externalProxyMethod = '';
});
$('panel-method-auto').onclick = () => {
  panelProxyMethod = 'auto';
  renderPanelDomain();
};
$('panel-method-manual').onclick = () => {
  panelProxyMethod = 'manual';
  clearPasswordInputs($('domain-form'));
  renderPanelDomain();
};

$('panel-repair-check').onclick = async () => {
  panelRepairChecking = true;
  panelEditing = false;
  panelRepair = null;
  $('panel-domain-dialog-title').textContent = '检测并修复反代';
  openWorkspaceDialog('panel-domain-dialog');
  clearPasswordInputs($('domain-form'));
  const output = $('panel-repair-result');
  output.hidden = false;
  output.textContent = '正在检测当前 NPM 和 Docker 网桥…';
  renderPanelDomain();
  try {
    const result = await api('domain/repair-check', {});
    if (!$('panel-domain-dialog').open) return;
    panelRepair = result;
    output.textContent =
      (panelRepair.changed ? '检测到反代网络变化。' : '网桥与网关未变化，可验证当前 HTTPS。') +
      ' 当前网关 ' +
      panelRepair.gateway +
      '，网桥 ' +
      panelRepair.interface +
      '。';
  } catch (error) {
    if (!isSessionTransition(error)) output.textContent = error.message;
  } finally {
    panelRepairChecking = false;
    renderPanelDomain();
  }
};

$('edit-panel-domain').onclick = () => {
  panelEditing = true;
  panelRepair = null;
  $('panel-repair-result').hidden = true;
  $('panel-domain-dialog-title').textContent = $('edit-panel-domain').textContent;
  const address = $('open-panel-domain').hidden ? '' : $('open-panel-domain').href;
  let initialDomain = '';
  if (address) {
    try {
      const parsed = new URL(address);
      initialDomain = parsed.port || isIpLiteral(parsed.hostname) ? parsed.origin : parsed.hostname;
    } catch {}
  }
  $('domain').value = initialDomain;
  panelProxyMethod = settingsSnapshot?.panel_route?.proxy
    ? panelProxyOptions.length
      ? 'auto'
      : panelProxyChecked
      ? 'manual'
      : ''
    : '';
  renderPanelDomain();
  openWorkspaceDialog('panel-domain-dialog');
  if (!panelProxyChecked) detectPanelProxy();
};

$('panel-proxy').onchange = () => {
  clearPasswordInputs($('domain-form'));
  renderPanelDomain();
};

$('domain-form').onsubmit = async event => {
  event.preventDefault();
  if ($('configure-panel-domain').disabled) return;
  const rawInput = $('domain').value.trim();
  if (!panelRepair) {
    const panelHost = normalizeHostForCompare(rawInput);
    const vaultHost = normalizeHostForCompare(cfg?.core?.DOMAIN);
    if (panelHost && vaultHost && panelHost === vaultHost) {
      notice('管理面板域名不能与密码库域名（' + vaultHost + '）相同，请使用独立域名。', true);
      return;
    }
  }
  panelDomainSubmitting = true;
  renderPanelDomain();
  try {
    if (!panelRepair && (panelProxyMethod === 'manual' || !panelProxyOptions.length)) {
      const activeRoute = settingsSnapshot?.panel_route;
      if (
        activeRoute?.proxy &&
        !activeRoute.protected &&
        !(await confirmDialog(
          '当前面板已通过 ' +
            activeRoute.proxy +
            ' 配置了自动 HTTPS 入口（' +
            (activeRoute.origin || '') +
            '）。改为手动保存域名会移除该自动反代关联记录（不会删除 NPM 中的站点），是否继续？',
          { title: '切换为手动面板域名？', accept: '继续保存' }
        ))
      ) {
        return;
      }
      await api('domain', { origin: rawInput, manual: true });
      await loadSettings();
      $('panel-domain-dialog').close();
      notice('域名已保存。配置反代和 HTTPS 后，可打开该地址验证。');
      return;
    }
    const job = await api(panelRepair ? 'domain/repair' : 'domain/configure', formValues('domain-form'));
    clearPasswordInputs($('domain-form'));
    trackTask(job);
    paintTask(job, { fromStart: true });
    notice(panelRepair ? '正在修复并验证 HTTPS…' : '正在配置面板域名和 HTTPS…', false, { kind: 'loading' });
    await poll();
  } catch (error) {
    if (!isSessionTransition(error)) notice(error.message, true);
  } finally {
    panelDomainSubmitting = false;
    renderPanelDomain();
  }
};

async function protectPanelPort() {
  if (panelPortProtecting) return;
  panelPortProtecting = true;
  $('protect-panel-port').disabled = true;
  notice('正在限制直连并验证 HTTPS…', false, { kind: 'loading' });
  try {
    await api('domain/protect', {});
    try {
      sessionStorage.removeItem(PANEL_PROTECT_FAILED_KEY);
    } catch {}
    await loadSettings();
    notice('公网直连已限制，HTTPS 域名仍可访问。');
  } catch (error) {
    if (!isSessionTransition(error)) {
      const failedOrigin = settingsSnapshot?.panel_route?.origin || location.origin;
      try {
        sessionStorage.setItem(PANEL_PROTECT_FAILED_KEY, failedOrigin);
      } catch {}
      notice('未能限制公网直连：' + error.message, true);
    }
  } finally {
    panelPortProtecting = false;
    renderPanelDomain();
  }
}

$('protect-panel-port').onclick = async () => {
  if (await confirmDialog('启用后，请使用当前 HTTPS 域名访问面板。服务器终端可随时执行 sudo vwp public 恢复 IP 直连。', { title: '限制公网直连', accept: '确认限制' })) {
    await protectPanelPort();
  }
};

/* ==========================================================================
   8. Core Forms, Tasks, Non-Locking Service Logs & Advanced Terminal
   ========================================================================== */

function normalizeVaultAddress() {
  const field = $('core-form').elements.DOMAIN;
  const value = field.value.trim();
  field.value = value && !value.includes('://') ? (value.startsWith('//') ? 'https:' + value : 'https://' + value) : value;
}

$('core-form').elements.DOMAIN.addEventListener('blur', () => {
  const field = $('core-form').elements.DOMAIN;
  const previous = field.value;
  normalizeVaultAddress();
  if (previous !== field.value) field.dispatchEvent(new Event('input', { bubbles: true }));
});

for (const [id, section] of [
  ['core-form', 'core'],
  ['permissions-form', 'permissions'],
  ['mail-form', 'mail'],
  ['backup-form', 'backup'],
  ['advanced-form', 'advanced'],
  ['push-form', 'push'],
  ['notifications-form', 'notifications'],
]) {
  $(id).onsubmit = async event => {
    event.preventDefault();
    if (savingForms.has(id)) return;
    const epoch = authEpoch;
    const form = event.currentTarget;
    const button = form.querySelector('button[type=submit]') || form.querySelector('button');
    savingForms.add(id);
    button.disabled = true;
    try {
      if (id === 'core-form') {
        normalizeVaultAddress();
        const vaultHost = normalizeHostForCompare(form.elements.DOMAIN.value);
        const panelOrigins = [
          settingsSnapshot?.panel_route?.origin,
          ...(Array.isArray(settingsSnapshot?.origins) ? settingsSnapshot.origins : []),
        ].filter(Boolean);
        if (vaultHost && panelOrigins.some(origin => normalizeHostForCompare(origin) === vaultHost)) {
          notice('密码库域名不能与管理面板域名（' + vaultHost + '）相同，请使用独立域名。', true);
          return;
        }
      }
      const wasConfigured = !!cfg?.configured;
      const submittedSnapshot = serializeFormState(id);
      const submittedPasswords = new Map(passwordInputs(form).map(input => [input, input.value]));
      const result = await api('config/' + section, formValues(id));
      if (epoch !== authEpoch) return;
      if (serializeFormState(id) === submittedSnapshot) {
        dirty.delete(id);
        clearPasswordInputs(form);
      } else {
        for (const [input, sent] of submittedPasswords) {
          if (input.isConnected && input.value === sent) input.value = '';
        }
        resetPasswordVisibility(form);
        dirty.add(id);
      }
      notice(result.message);
      await loadConfig();
      if (id === 'core-form' && !wasConfigured && cfg?.configured && !cfg?.admin_set) {
        revealGroup($('token-form'));
      }
    } catch (e) {
      if (isSessionTransition(e)) return;
      notice(e.message, true);
    } finally {
      savingForms.delete(id);
      if (epoch === authEpoch) {
        button.disabled =
          taskRunning ||
          panelUpdating ||
          (['permissions-form', 'backup-form', 'mail-form', 'advanced-form', 'push-form'].includes(id) && !cfg?.configured) ||
          (id === 'notifications-form' && !cfg?.backup_configured);
        renderPresentation();
      }
    }
  };
}

function trackTask(job) {
  if (job?.id) trackedTask = { id: job.id, action: job.action, context: job.context || {} };
}

function taskOutcome(job) {
  if (!trackedTask || trackedTask.id !== job.id || job.state === 'running') return;
  const action = trackedTask.action || job.action;
  const context = trackedTask.context || {};
  trackedTask = null;

  if (job.cancelled) {
    notice('存储配置已结束，可更新面板或重新开始配置。', false, { kind: 'info' });
    return;
  }
  if (job.state === 'failed') {
    if (action === 'remote-list' && context.name === $('remote-browse-form').elements.name.value) {
      remoteBrowserState('文件读取失败，请检查连接和目录，或点击刷新重试。');
    }
    if (action === 'remote-preset-save') {
      presetSubmitted = null;
      storageSubmittedDraft = null;
    }
    let message = job.error;
    const generic =
      !message ||
      ['操作失败，请检查连接与配置。凭据未写入日志。', '命令执行失败，请查看任务详情。', '操作失败，请查看执行详情。'].includes(message);
    if (generic) {
      message =
        {
          'backup-now': '备份未完成，请查看失败详情，确认数据库及目标存储是否可用。',
          'remote-check': '连接验证未完成，请检查存储连接信息和目录权限。',
          'remote-about': '未能读取存储信息，请检查授权状态。',
          'remote-list': '未能读取备份列表，请检查存储、Bucket 和保存目录。',
          'remote-download': '备份下载失败，请检查源文件、服务器网络和可用空间。',
          'remote-file-delete': '远程备份删除失败，请检查文件是否存在，以及存储账号是否有删除权限。',
          'mail-test': '测试邮件发送失败，请检查 SMTP 地址、端口、授权码和收件地址。',
          'remote-wizard': '存储向导未能启动，请检查 Docker 与备份镜像。',
          'remote-continue': '存储配置未完成，请检查本步填写内容，或重新开始授权。',
          restore: '备份恢复失败，请检查压缩包、加密密码和可用空间。',
          logs: '密码库日志读取失败，请确认服务已经部署。',
          'backup-logs': '备份日志读取失败，请确认备份服务已经部署。',
          'proxy-logs': '反代日志读取失败，请检查所选反代是否存在。',
        }[action] || '本次请求未完成，请打开失败详情，按具体原因重试。';
    }
    notice(message, true, { detail: true });
    return;
  }

  if (action === 'backup-target-save') {
    $('target-dialog').close();
    dirty.delete('target-editor-form');
  }
  if (action === 'backup-target-toggle' || action === 'backup-target-save') {
    const count = (cfg?.extras?.targets || []).filter(row => row.enabled !== false).length;
    const running = environment?.containers?.some(row => row.Names === 'vaultwarden-backup' && row.State === 'running');
    notice(
      !count
        ? '所有目标已停用，备份投递已暂停。'
        : running
        ? '备份目标已生效，当前启用 ' + count + ' 个目标。'
        : '备份目标已保存。请在备份设置中启动备份服务。'
    );
    return;
  }
  if (action === 'panel-domain-repair') {
    $('panel-domain-dialog').close();
    loadSettings();
    notice('反代已修复，HTTPS 验证通过。');
    return;
  }
  if (action === 'panel-domain') {
    loadSettings();
    const access = job.result?.panel_route;
    $('panel-domain-dialog').close();
    if (access?.origin) {
      notice(access.protected ? '新域名 HTTPS 已验证。' : 'HTTPS 已配置。通过新域名登录后，会自动关闭公网直连。', false, {
        kind: 'success',
        persistent: true,
        detail: true,
        detailLabel: '打开新域名',
        onDetail: () => location.assign(access.origin + '/#proxy'),
      });
    }
    return;
  }
  if (action === 'remote-oauth-start') {
    notice('授权链接已生成，请打开服务商授权页面继续。', false, { kind: 'info' });
    return;
  }
  if (action === 'remote-preset-save' && presetSubmitted) {
    const form = $('preset-form');
    const sameEditor = storageDraftGeneration === storageSubmittedGeneration;
    if (sameEditor) storageDraftBaseline = storageSubmittedDraft;
    if (sameEditor && form && JSON.stringify(formValues('preset-form')) === presetSubmitted) {
      clearPasswordInputs(form);
      dirty.delete('preset-form');
      clearStorageDraft();
      $('storage-dialog').close();
    }
    presetSubmitted = null;
    storageSubmittedDraft = null;
  }
  if (job.state !== 'success' || job.result?.question) return;
  if (job.result?.done && ['remote-wizard', 'remote-continue', 'remote-oauth-complete'].includes(action)) {
    clearStorageDraft();
  }
  if (action === 'backup-now') {
    const result = job.result?.backup_result;
    if (!result) {
      notice('备份脚本已执行完成，请查看备份日志确认投递位置。', false, { kind: 'info', detail: true, detailLabel: '查看备份详情' });
      return;
    }
    const targets = result.destinations || [];
    const remote = targets.filter(row => !row.local);
    const local = result.local_files || [];
    let message = targets.length
      ? '备份已完成，投递目标：' + targets.map(row => row.name).join('、') + '。'
      : '备份脚本已完成，未能读取实际投递目标，请查看任务日志。';
    message += local.length
      ? ' 本机列表新增或更新 ' + local.length + ' 个文件。'
      : remote.length
      ? ' 本机未留存新副本，可从远程存储浏览。'
      : ' 本机列表未找到新文件，请查看备份详情。';
    notice(message, false, {
      kind: local.length || remote.length ? 'success' : 'info',
      detail: true,
      detailLabel: remote.length === 1 ? '浏览远程备份' : remote.length ? '查看远程存储' : '查看备份详情',
      onDetail: remote.length
        ? () => {
            if (remote.length === 1) openRemoteBrowser(remote[0].name, remote[0].directory);
            else {
              closeWorkspaceDialogs();
              location.hash = 'remote';
            }
          }
        : undefined,
    });
    return;
  }
  if (action === 'remote-check') {
    notice('「' + (job.result?.remote_validation?.name || context.name || '存储') + '」连接正常，已成功读取存储。');
    return;
  }
  if (action === 'remote-file-delete') {
    notice('远程备份「' + (job.result?.remote_deleted?.file || '所选文件') + '」已删除，服务器上已下载的副本保留。');
    return;
  }
  if (action === 'remote-list') {
    notice('备份列表已读取，找到 ' + (job.result?.remote_files?.length || 0) + ' 份 ZIP / 7z 备份。');
    return;
  }
  if (action === 'remote-providers') {
    notice('已读取 ' + (job.result?.providers?.length || 0) + ' 种存储类型，请在类型列表中选择。');
    return;
  }
  if (action === 'remote-about') {
    const info = job.result?.storage_info;
    notice(
      info?.available === false ? '该存储未返回容量或账号信息，请查看查询结果。' : '存储信息查询已完成，可查看已返回的容量和账号信息。',
      false,
      { kind: 'info', detail: true, detailLabel: '查看查询结果' }
    );
    return;
  }

  const reports = {
    info: ['服务器访问信息已读取。', '查看访问信息'],
    doctor: ['环境体检已完成，请查看检查报告。', '查看检查报告'],
    'backup-diagnose': ['备份诊断已完成，请查看诊断报告。', '查看诊断报告'],
    logs: ['密码库日志已读取。', '查看日志'],
    'backup-logs': ['备份日志已读取。', '查看日志'],
    'proxy-logs': ['反代日志已读取。', '查看日志'],
  };
  if (reports[action]) {
    notice(reports[action][0], false, { kind: 'info', detail: location.hash !== '#tasks', detailLabel: reports[action][1] });
    return;
  }
  if (action === 'remote-delete') {
    notice('存储「' + (context.name || '所选存储') + '」的连接配置已删除，备份文件保留。');
    return;
  }
  if (action === 'remove-services') {
    const label = { core: '密码库主服务', backup: '备份服务', all: '密码库与备份服务' }[context.scope] || '所选服务';
    notice(label + '已卸载，' + (context.delete_data ? '所选数据与配置已删除。' : '数据与配置已保留。'));
    return;
  }
  if (['remote-preset-save', 'remote-wizard', 'remote-continue', 'remote-oauth-complete'].includes(action) && job.result?.storage_saved) {
    if (job.result.done) $('storage-dialog').close();
    const result = job.result.storage_saved;
    let text = result.label + '「' + result.name + '」' + (result.verified ? '连接验证通过，已保存。' : '配置已保存。');
    if (result.directory) text += ' 保存目录：' + result.directory + '。';
    if (result.target_updated) {
      text += result.references_only
        ? ' 备份目标名称已同步，启停状态保持。'
        : result.target_applied
        ? ' 备份目标已生效。'
        : ' 启动备份服务后即可向该目标备份。';
    } else {
      text += ' 可在备份目标页面添加投递位置。';
    }
    notice(text);
    return;
  }

  if ((['remote-oauth-complete', 'remote-continue'].includes(action) && job.result?.done) || action === 'restore') {
    $(action === 'restore' ? 'restore-backup-dialog' : 'storage-dialog').close();
  }
  if (action === 'existing-npm') {
    $('vault-domain-dialog').close();
  }
  const messages = {
    deploy: '主服务已启动，配置已应用',
    upgrade: '主服务升级成功',
    'backup-start': '备份服务已启动，配置已应用',
    'backup-stop': '自动备份已暂停',
    'backup-now': '备份任务已完成',
    'upgrade-backup': '备份服务升级成功',
    stop: '主服务已停止',
    'admin-token': '管理口令已加密保存',
    'remote-save': 'WebDAV 连接已保存',
    'remote-r2-save': 'Cloudflare R2 存储已保存（只读验证通过）',
    'remote-oauth-complete': '云盘授权完成，存储配置已保存',
    'remote-preset-save': '云存储配置已保存',
    'remote-download': '备份已下载到服务器，可在本机备份文件列表下载或恢复',
    'mail-test': '测试邮件已提交发送，请检查收件箱和垃圾邮件。',
    'remote-wizard': '存储配置已保存，可验证连接并添加备份目标。',
    'remote-continue': '存储配置已保存，可验证连接并添加备份目标。',
    'existing-npm': 'NPM 站点与 HTTPS 已配置',
    'remove-services': '服务卸载成功',
    'backup-file-delete': '所选本机备份文件已删除',
    restore: '备份恢复成功',
  };
  notice(messages[action] || (job.title && job.title !== '暂无任务' ? job.title + '已完成。' : '请求已处理，请查看任务结果。'));
}

async function startTask(action, extra = {}) {
  const epoch = authEpoch;
  if (action === 'mail-test' && dirty.has('notifications-form')) {
    notice('备份邮件通知有未保存修改，请先点击“保存通知设置”再发送测试邮件。', true);
    return false;
  }
  if (['backup-start', 'backup-now'].includes(action) && cfg?.backup_configured && !(cfg.extras?.targets || []).some(row => row.enabled !== false)) {
    notice('没有启用的备份目标，请先在“备份目标”页面启用一个。', true);
    return false;
  }
  if (action === 'proxy-logs') {
    if (!$('proxy-log-source').value) {
      notice('请先在诊断与状态中选择反代日志来源。', true);
      return false;
    }
    extra = { ...extra, proxy_id: $('proxy-log-source').value };
  }
  if (panelUpdating) {
    notice('面板正在升级，请完成后再操作。', true);
    return false;
  }
  if (taskRunning || taskStarting) {
    notice('已有任务正在执行，请等待完成。', false, { kind: 'info', detail: true, detailLabel: '查看任务' });
    return false;
  }
  if ((action === 'deploy' && hasUnsaved('core')) || (action === 'backup-start' && hasUnsaved('backup'))) {
    notice('有尚未保存的配置，请先保存，再应用。', true);
    return false;
  }
  if (action === 'backup-start' && (!cfg?.configured || !cfg?.admin_set)) {
    notice('请先保存主服务配置并设置管理口令。', true);
    return false;
  }
  if (
    action === 'backup-start' &&
    !environment?.containers?.some(row => row.Names === 'vaultwarden' && row.State === 'running') &&
    !(await confirmDialog('将先启动密码库主服务，再启用备份服务。', { title: '启用备份服务', accept: '启动服务' }))
  ) {
    return false;
  }

  const confirmations = {
    'upgrade-backup': '升级会重建备份容器，确认继续？',
    stop: '停止后客户端将暂时无法同步。确认停止密码库？',
    upgrade: '升级会下载最新镜像并重建容器，期间服务短暂不可用。建议先完成一次备份，确认继续？',
    'backup-stop': '暂停后将不再按计划自动备份。确认暂停？',
    'install-docker': '将通过 Docker 官方安装器安装 Docker 和 Compose，并修改服务器系统软件。确认安装？',
  };
  if (
    confirmations[action] &&
    !(await confirmDialog(confirmations[action], {
      title: { 'upgrade-backup': '升级备份服务', stop: '停止主服务', upgrade: '升级主服务', 'backup-stop': '暂停自动备份', 'install-docker': '安装 Docker' }[action],
      accept: { 'upgrade-backup': '开始升级', stop: '确认停止', upgrade: '开始升级', 'backup-stop': '确认暂停', 'install-docker': '确认安装' }[action],
      danger: action === 'stop',
    }))
  ) {
    return false;
  }
  if (epoch !== authEpoch || authPhase !== 'authenticated') return false;
  if (taskRunning || taskStarting || panelUpdating) {
    notice('已有操作正在执行，请完成后重试。', true);
    return false;
  }
  taskStarting = true;
  try {
    const job = await api('task/start', { action, confirmed: true, ...extra });
    if (WIZARD_ACTIONS.has(action) && job?.id) wizardJobId = job.id;
    trackTask({ ...job, action, context: { name: extra.name, scope: extra.scope, delete_data: extra.delete_data } });
    paintTask(job, { fromStart: true });
    if (!['logs', 'backup-logs', 'proxy-logs'].includes(action)) {
      notice(
        {
          'remote-check': '正在验证存储连接，请稍候…',
          'remote-list': '正在读取备份文件列表，请稍候…',
          'remote-about': '正在查询存储容量与账号信息…',
          'remote-download': '正在下载备份到服务器…',
          'remote-file-delete': '正在删除所选远程备份…',
          'mail-test': '正在发送测试邮件…',
        }[action] || '正在' + (job.title || '处理请求') + '，请稍候…',
        false,
        { kind: 'loading', detail: location.hash !== '#tasks', detailLabel: '查看进度' }
      );
    } else {
      notice('');
    }
    await poll();
    if (epoch !== authEpoch) return false;
    return true;
  } catch (e) {
    if (isSessionTransition(e)) return false;
    notice(e.message, true);
    return false;
  } finally {
    if (epoch === authEpoch) {
      taskStarting = false;
      renderPresentation();
    }
  }
}

document.querySelectorAll('[data-task]').forEach(button => {
  button.onclick = () => startTask(button.dataset.task);
});

document.querySelectorAll('[data-uninstall]').forEach(button => {
  button.onclick = () => {
    const form = $('remove-form');
    form.elements.scope.value = button.dataset.uninstall;
    form.elements.delete_data.value = 'keep';
    form.elements.remove_proxy.checked = false;
    form.dispatchEvent(new Event('change', { bubbles: true }));
    location.hash = 'cleanup';
    route();
    revealGroup(form);
  };
});

/* ---------- Dedicated Non-Locking Live Service Logs ---------- */

async function loadServiceLogs(silent = false) {
  if (!csrf || serviceLogLoading || panelUpdating) return;
  const service = $('log-service').value;
  const proxyId = service === 'proxy-logs' ? $('proxy-log-source').value : '';
  if (service === 'proxy-logs' && !proxyId) {
    if (!silent) notice('请先在「诊断与状态」中检测并选择反代日志来源。', true);
    $('service-log-meta').textContent = '未选择反代日志来源。';
    return;
  }
  const epoch = authEpoch;
  const sequence = ++serviceLogSequence;
  serviceLogLoading = true;
  const btn = $('view-service-logs');
  if (btn) btn.disabled = true;
  try {
    const query = 'logs?service=' + encodeURIComponent(service) + (proxyId ? '&proxy_id=' + encodeURIComponent(proxyId) : '');
    const data = await api(query);
    if (epoch !== authEpoch || sequence !== serviceLogSequence) return;
    const output = $('service-log-output');
    const atBottom = output.scrollHeight - output.scrollTop - output.clientHeight < 60;
    const nextLogOutput = plain(data.output || '（暂无日志输出）');
    if (output.textContent !== nextLogOutput) output.textContent = nextLogOutput;
    if (atBottom) output.scrollTop = output.scrollHeight;
    $('service-log-meta').textContent =
      '来源：' + data.source + ' · 更新于 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false });
  } catch (error) {
    if (isSessionTransition(error) || epoch !== authEpoch || sequence !== serviceLogSequence) return;
    $('service-log-meta').textContent = '读取失败：' + error.message;
    if (!silent) notice(error.message, true);
  } finally {
    if (sequence === serviceLogSequence) {
      serviceLogLoading = false;
      if (btn) btn.disabled = false;
    }
  }
}

$('view-service-logs').onclick = () => loadServiceLogs(false);
$('log-service').onchange = () => {
  if ($('live-logs').checked) loadServiceLogs(true);
};
$('copy-service-logs').onclick = () => copyTextValue($('service-log-output').textContent);

setInterval(() => {
  if (!csrf || location.hash !== '#tasks' || !$('live-logs').checked || panelUpdating || Date.now() - lastLive < 5000) return;
  lastLive = Date.now();
  loadServiceLogs(true);
}, 1000);

/* ---------- Admin Token Form ---------- */

function syncTokenJob(job) {
  if (!tokenState.id || job.id !== tokenState.id) return;
  tokenState.phase = job.state;
  tokenState.message =
    job.state === 'running'
      ? '正在加密并保存管理口令，请稍候…'
      : job.state === 'success'
      ? '管理口令已加密保存。应用密码库配置后生效；原口令不回显，留空保留。'
      : job.state === 'failed'
      ? '管理口令保存失败：' + (job.error || '请稍后重试。')
      : tokenState.message;
}

function renderTokenForm() {
  const form = $('token-form');
  const busy = tokenStarting || tokenState.phase === 'running';
  const saved = !!cfg?.admin_set;
  const editing = !!(form.elements.password.value || form.elements.confirmation.value);
  for (const name of ['password', 'confirmation']) {
    form.elements[name].required = !saved || editing;
    form.elements[name].disabled = busy;
  }
  form.elements.password.placeholder = saved ? '已设置，填写新口令才修改' : '输入新口令';
  form.elements.confirmation.placeholder = saved ? '修改时请再次输入新口令' : '再次输入以确认';
  const button = form.querySelector('button[type=submit]');
  setDisabled(button, busy || taskRunning || panelUpdating || !cfg?.configured);
  setText(button, busy ? '正在加密保存…' : '加密并保存管理口令');
  setText(
    $('token-feedback'),
    tokenState.message ||
      (!cfg?.configured
        ? '请先保存基本信息，再设置管理口令。'
        : saved
        ? '已设置管理口令。仅保存加密结果，原口令不回显；留空保留，填写新口令可修改。'
        : '尚未设置管理口令，请填写并保存。')
  );
  $('token-feedback').classList.toggle('error', tokenState.phase === 'failed');
}

$('token-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const epoch = authEpoch;
  const feedback = (message, error = false) => {
    tokenState = { id: '', phase: error ? 'failed' : '', message };
    renderTokenForm();
  };
  if (tokenStarting || tokenState.phase === 'running') return;
  if (!cfg?.configured) return feedback('请先保存主服务基本信息，再设置管理口令。', true);
  if (panelUpdating || taskRunning) return feedback('有任务正在执行，请完成后再保存管理口令。', true);
  const password = form.elements.password.value;
  const confirmation = form.elements.confirmation.value;
  if (!password && !confirmation && cfg?.admin_set) return feedback('未修改管理口令，继续保留现有口令。');
  if (password !== confirmation) return feedback('两次输入的管理口令不一致。', true);
  if (password.length < 12) return feedback('管理口令至少需要 12 个字符。', true);
  tokenStarting = true;
  tokenState = { id: '', phase: 'running', message: '正在加密并保存管理口令，请稍候…' };
  renderTokenForm();
  try {
    const job = await api('task/start', { action: 'admin-token', confirmed: true, password });
    if (epoch !== authEpoch) return;
    form.reset();
    resetPasswordVisibility(form);
    tokenState.id = job.id;
    syncTokenJob(job);
    trackTask({ ...job, action: 'admin-token' });
    paintTask(job, { fromStart: true });
    notice('正在加密保存管理口令…', false, { kind: 'loading' });
    await poll();
  } catch (error) {
    if (isSessionTransition(error)) return;
    feedback(error.message, true);
  } finally {
    if (epoch === authEpoch) {
      tokenStarting = false;
      renderTokenForm();
    }
  }
};

function plain(s) {
  return s
    .replace(/\x1b\][\s\S]*?(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(line => line.split('\r').pop().replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ''))
    .join('\n');
}

function jobSignature(job) {
  if (!job) return '';
  return JSON.stringify([
    job.id || '',
    job.state || '',
    job.action || '',
    job.title || '',
    !!job.cancelled,
    job.error || '',
    typeof job.output === 'string' ? job.output.length : 0,
    job.output || '',
    job.result === undefined ? null : job.result,
    !!cfg,
    !!environment,
    panelUpdating,
  ]);
}

function trackWizardJob(job) {
  if (!job || !WIZARD_ACTIONS.has(job.action)) return;
  if (job.result?.done || job.result?.wizard_cancelled || job.cancelled) {
    wizardJobId = '';
  } else if (job.id && (job.state === 'running' || job.result?.question || job.result?.browser_oauth)) {
    wizardJobId = job.id;
  }
}

function paintTask(job, { fromStart = false } = {}) {
  if (fromStart) taskPollSeq++;
  lastPaintedJobSig = jobSignature(job);
  syncTokenJob(job);
  trackWizardJob(job);
  presentationJob = job;
  taskRunning = job.state === 'running';
  currentTask = job.id;
  setText($('task-title'), job.title);
  setText(
    $('task-badge'),
    job.cancelled
      ? job.state === 'running'
        ? '正在取消'
        : '已取消'
      : { idle: '等待操作', running: '执行中', success: '已完成', failed: '执行失败' }[job.state] || job.state
  );
  setClassName($('task-badge'), 'badge ' + (job.cancelled ? 'info' : job.state));
  setHidden($('task-spinner'), !taskRunning);
  const topbarPill = $('topbar-task-pill');
  if (topbarPill) {
    setHidden(topbarPill, !taskRunning);
    setText($('topbar-task-label'), job.title || '任务执行中');
  }
  setText(
    $('task-description'),
    job.cancelled
      ? '存储配置已结束，可重新开始或更新面板。'
      : taskRunning
      ? '任务在后台执行。镜像下载可能需要几分钟，请耐心等待。'
      : job.state === 'success'
      ? '操作已完成。配置和服务状态已刷新。'
      : job.state === 'failed'
      ? '请根据下面的错误处理后重试。'
      : '从配置页面或概览发起操作。'
  );
  const nextTaskOutput = plain(job.output || '暂无输出');
  setText($('task-output'), nextTaskOutput);
  setHidden($('task-error'), !job.error || !!job.cancelled);
  setText($('task-error'), job.error || '');
  const shouldAutoOpen =
    job.state === 'failed' ||
    ['logs', 'backup-logs', 'proxy-logs', 'info', 'doctor', 'backup-diagnose'].includes(job.action);
  const autoOpenKey = shouldAutoOpen ? (job.id || '') + ':' + job.state + ':' + (job.action || '') : '';
  if (shouldAutoOpen && autoOpenKey !== lastAutoOpenedTaskKey) {
    lastAutoOpenedTaskKey = autoOpenKey;
    $('task-details').open = true;
  }
  document.querySelectorAll('[data-task]').forEach(b => {
    if (b.dataset.navRepurposed === 'true') return;
    setDisabled(b, taskRunning || panelUpdating || !cfg || !environment);
  });
  renderPresentation();
  syncVersionPopover();
}

async function poll() {
  if (refreshing || !csrf) return;
  const epoch = authEpoch;
  const pollSeq = ++taskPollSeq;
  refreshing = true;
  try {
    const job = await api('task');
    if (epoch !== authEpoch || pollSeq !== taskPollSeq) return;
    const nextJobSig = jobSignature(job);
    if (nextJobSig !== lastPaintedJobSig) {
      paintTask(job);
    } else {
      syncTokenJob(job);
      trackWizardJob(job);
      presentationJob = job;
      taskRunning = job.state === 'running';
      currentTask = job.id;
    }
    if (job.result) {
      const nextResultSig = JSON.stringify([job.id || '', job.result]);
      if (nextResultSig !== lastRenderedResultSig) {
        renderResult(job);
      }
    }
    if (Date.now() - lastStatus > 15000) await refreshStatus();
    if (epoch !== authEpoch || pollSeq !== taskPollSeq) return;
    if (job.id && job.state !== 'running' && finishedTask !== job.id) {
      finishedTask = job.id;
      const invalidateProxy = ['deploy', 'upgrade', 'stop', 'remove-services', 'install-docker'].includes(job.action);
      if (invalidateProxy) {
        proxyEnvironment = null;
        proxyDetectionSequence++;
        proxyDetectionLoading = false;
        panelProxyChecked = false;
        panelProxySequence++;
        panelProxyScanning = false;
      }
      const refreshes = [loadConfig(), refreshStatus()];
      if (['panel-domain', 'panel-domain-repair', 'remove-services'].includes(job.action)) {
        refreshes.push(loadSettings());
      }
      await Promise.all(refreshes);
      if (epoch !== authEpoch) return;
      if (
        invalidateProxy &&
        !panelProxyChecked &&
        (location.hash === '#proxy' || $('panel-domain-dialog')?.open || $('vault-domain-dialog')?.open)
      ) {
        detectPanelProxy();
      }
    }
    if (epoch !== authEpoch || pollSeq !== taskPollSeq) return;
    if (job.state !== 'running') taskOutcome(job);
    if ($('advanced')?.open || consoleRunning) await pollConsole();
  } catch (e) {
    if (isSessionTransition(e) || epoch !== authEpoch || pollSeq !== taskPollSeq) return;
    if (!panelUpdating) notice(e.message, true);
  } finally {
    if (epoch === authEpoch) refreshing = false;
  }
}

$('refresh').onclick = async () => {
  const epoch = authEpoch;
  await Promise.all([loadConfig(), refreshStatus({ force: true }), loadSettings(), poll()]);
  if (epoch !== authEpoch) return;
  notice('状态已刷新，未保存的表单已保留。');
};
$('refresh-files').onclick = loadConfig;

/* ---------- Advanced Terminal (Full Edition Only) ---------- */

async function pollConsole() {
  if (!$('output') || !csrf) return;
  if (consolePollPromise) {
    consolePollQueued = true;
    return consolePollPromise;
  }
  const epoch = authEpoch;
  const seq = ++consoleEpoch;
  consolePollPromise = (async () => {
    const state = await api('terminal?cursor=' + cursor + '&generation=' + generation);
    if (epoch !== authEpoch || seq !== consoleEpoch) return;
    if (state.reset) raw = '';
    raw = (raw + state.output).slice(-524288);
    cursor = state.cursor;
    generation = state.generation;
    const wasRunning = consoleRunning;
    consoleRunning = state.running;
    lastConsoleEcho = !!state.echo;
    const nextOutput = plain(raw) || '高级控制台尚未启动';
    if ($('output').textContent !== nextOutput) $('output').textContent = nextOutput;
    setText($('console-status'), consoleRunning ? '运行中' : '未运行');
    setDisabled($('terminal-input'), !consoleRunning);
    setDisabled($('send'), !consoleRunning);
    setDisabled($('enter'), !consoleRunning);
    setDisabled($('interrupt'), !consoleRunning);
    const nextInputType = !lastConsoleEcho || hiddenInput ? 'password' : 'text';
    if ($('terminal-input').type !== nextInputType) $('terminal-input').type = nextInputType;
    if ($('follow').checked && state.output) $('output').scrollTop = $('output').scrollHeight;
    if (wasRunning && !consoleRunning) {
      Promise.all([loadConfig(), refreshStatus({ force: true }), loadSettings()]).catch(() => {});
    }
  })();
  try {
    await consolePollPromise;
  } finally {
    if (seq === consoleEpoch) {
      consolePollPromise = null;
      if (consolePollQueued && epoch === authEpoch && csrf) {
        consolePollQueued = false;
        pollConsole().catch(e => {
          if (!isSessionTransition(e)) notice(e.message, true);
        });
      } else {
        consolePollQueued = false;
      }
    }
  }
}

if ($('advanced')) {
  $('advanced').ontoggle = () => {
    if ($('advanced').open && csrf) {
      pollConsole().catch(e => {
        if (!isSessionTransition(e)) notice(e.message, true);
      });
    }
  };
  $('start').onclick = async () => {
    try {
      await api('terminal/start', {});
      await pollConsole();
    } catch (e) {
      if (!isSessionTransition(e)) notice(e.message, true);
    }
  };
  $('stop').onclick = async () => {
    if (!consoleRunning || !(await confirmDialog('结束控制台会中断当前脚本操作。', { title: '结束高级控制台', accept: '结束控制台', danger: true }))) {
      return;
    }
    try {
      await api('terminal/stop', {});
      await pollConsole();
      await Promise.all([loadConfig(), refreshStatus({ force: true }), loadSettings()]);
    } catch (e) {
      if (!isSessionTransition(e)) notice(e.message, true);
    }
  };
  async function sendTerminal(value) {
    try {
      await api('terminal/input', { text: value });
      await pollConsole();
    } catch (e) {
      if (!isSessionTransition(e)) notice(e.message, true);
    }
  }
  $('input-form').onsubmit = async event => {
    event.preventDefault();
    const field = $('terminal-input');
    const value = field.value;
    field.value = '';
    await sendTerminal(value + '\n');
  };
  $('enter').onclick = () => sendTerminal('\n');
  $('interrupt').onclick = async () => {
    if (await confirmDialog('当前脚本操作将被中断。', { title: '中断当前操作', accept: '确认中断', danger: true })) {
      sendTerminal('\x03');
    }
  };
  $('secret').onclick = () => {
    hiddenInput = !hiddenInput;
    $('secret').textContent = hiddenInput ? '显示输入' : '隐藏输入';
    if ($('terminal-input')) $('terminal-input').type = !lastConsoleEcho || hiddenInput ? 'password' : 'text';
    pollConsole().catch(e => {
      if (!isSessionTransition(e)) notice(e.message, true);
    });
  };
}

/* ==========================================================================
   9. Storage Presets, OAuth Wizard, Targets & Remote File Browser
   ========================================================================== */

function presetCatalog() {
  return cfg?.extras?.storage_presets || [];
}

function presetById(id) {
  return presetCatalog().find(item => item.id === id);
}

function presetForRemote(remote) {
  const type = String(remote.type || '').toLowerCase();
  const fields = remote.fields || {};
  const provider = String(fields.provider || '').toLowerCase();
  if (type === 's3') {
    if (String(fields.env_auth || '').toLowerCase() === 'true' || !fields.access_key_id) return '';
    return provider === 'cloudflare' ? 'r2' : 's3';
  }
  if (type === 'sftp' && (fields.key_file || fields.key_pem || fields.key_use_agent)) return '';
  if (type === 'webdav' && fields.bearer_token) return '';
  if (['webdav', 'sftp', 'ftp', 'local'].includes(type)) return type;
  return '';
}

function renderPresetFields(presetId, values = {}) {
  const preset = presetById(presetId);
  const box = $('preset-fields');
  if (!preset || !box) return;
  $('preset-description').textContent = preset.description || '';
  if ($('preset-description-visible')) $('preset-description-visible').textContent = preset.description || '';
  box.replaceChildren();
  const grid = document.createElement('div');
  grid.className = 'form-grid';
  const toggles = document.createElement('div');
  toggles.className = 'spaced';

  for (const field of preset.fields) {
    const value = values[field.key] !== undefined ? values[field.key] : field.default;
    if (field.type === 'checkbox') {
      const label = document.createElement('label');
      label.className = 'toggle';
      const copy = document.createElement('div');
      const strong = document.createElement('strong');
      const small = document.createElement('small');
      strong.textContent = field.label;
      small.textContent = field.help || '';
      copy.append(strong, small);
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.name = field.key;
      input.setAttribute('role', 'switch');
      input.checked = value === true || value === 'true';
      const span = document.createElement('span');
      span.className = 'switch';
      label.append(copy, input, span);
      toggles.append(label);
      continue;
    }

    const label = document.createElement('label');
    label.className = 'field';
    const span = document.createElement('span');
    span.textContent = field.label;
    let input;
    let controlNode;
    if (field.type === 'select') {
      input = document.createElement('select');
      for (const option of field.options || []) input.add(new Option(option.label, option.value));
      if (value !== undefined && value !== null && value !== '' && !Array.from(input.options).some(option => option.value === value)) {
        input.add(new Option('当前设置：' + value, value));
      }
      controlNode = input;
    } else {
      input = document.createElement('input');
      input.type = field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text';
      if (field.maxlength) input.maxLength = field.maxlength;
      if (field.min !== undefined) input.min = field.min;
      if (field.max !== undefined) input.max = field.max;
      if (field.pattern) input.pattern = field.pattern;
      if (field.placeholder) input.placeholder = field.placeholder;
      if (field.type === 'password') {
        input.dataset.passwordField = 'true';
        input.autocomplete = 'new-password';
        const inputId = 'preset-field-' + field.key;
        input.id = inputId;
        const wrap = document.createElement('span');
        wrap.className = 'password-wrap';
        const eye = document.createElement('button');
        eye.type = 'button';
        eye.className = 'password-toggle';
        eye.dataset.togglePassword = inputId;
        eye.setAttribute('aria-label', '显示密码');
        eye.setAttribute('aria-pressed', 'false');
        populatePasswordEyeIcons(eye);
        wrap.append(input, eye);
        controlNode = wrap;
      } else {
        input.autocomplete = 'off';
        input.spellcheck = false;
        controlNode = input;
      }
    }
    input.name = field.key;
    if (field.required) input.required = true;
    if (value !== undefined && value !== null) input.value = String(value);
    if (field.pattern_message) input.title = field.pattern_message;
    const small = document.createElement('small');
    small.textContent = field.help || '';
    if ($('preset-form').elements.original_name.value && (field.secret || field.reuse_blank)) {
      input.placeholder = '留空保留原值';
      input.required = false;
      small.textContent = '留空保留原值；填写新值则替换。';
    }
    label.append(span, controlNode, small);
    grid.append(label);
  }
  if (grid.children.length) box.append(grid);
  if (toggles.children.length) box.append(toggles);
}

function storageDraftSnapshot({ emptyName = false } = {}) {
  const type = $('storage-type').value;
  const name = emptyName ? '' : $('storage-profile-name').value;
  const form = type.startsWith('p:') ? 'preset-form' : type.startsWith('w:') ? 'wizard-start-form' : null;
  const values = form ? formValues(form, { includeDisabled: true }) : {};
  if (emptyName && Object.hasOwn(values, 'name')) values.name = '';
  return JSON.stringify({ type, name, values });
}

function markStorageDraftBaseline(options = {}) {
  storageDraftGeneration++;
  storageDraftBaseline = storageDraftSnapshot(options);
}

function hasStorageDraftChanges() {
  return storageDraftBaseline !== null && storageDraftSnapshot() !== storageDraftBaseline;
}

function clearStorageDraft() {
  storageDraftGeneration++;
  storageDraftBaseline = null;
  storageSubmittedDraft = null;
  wizardEditingName = '';
  dirty.delete('preset-form');
  dirty.delete('wizard-start-form');
}

function resetLocalStorageWizard({ clearDraft = false } = {}) {
  wizardId = '';
  wizardJobId = '';
  wizardEditingName = '';
  browserOAuthWizard = '';
  dirty.delete('wizard-start-form');
  if ($('wizard-question-form')) $('wizard-question-form').hidden = true;
  if ($('wizard-question')) $('wizard-question').replaceChildren();
  if ($('wizard-next')) $('wizard-next').hidden = false;
  if (clearDraft) clearStorageDraft();
}

async function ensureNoActiveWizard(targetName, { isPreset = false } = {}) {
  if (!wizardId) return true;
  const activeName = $('wizard-start-form')?.elements.name.value || '当前存储';
  if (!isPreset && activeName === targetName && !$('wizard-question-form').hidden) {
    openWorkspaceDialog('storage-dialog');
    return false;
  }
  const ok = await confirmDialog(
    '存储「' + activeName + '」的配置向导尚未完成，切换编辑「' + targetName + '」会取消当前向导。',
    { title: '取消当前配置向导？', accept: '取消向导并切换' }
  );
  if (!ok) {
    if (!$('storage-dialog').open) openWorkspaceDialog('storage-dialog');
    return false;
  }
  return cancelStorageWizard();
}

function initPresetForm() {
  const form = $('preset-form');
  if (!form) return;
  const select = form.elements.preset;
  if (!select || select.options.length) return;
  for (const preset of presetCatalog()) select.add(new Option(preset.label, preset.id));
  if (select.options.length) select.value = select.options[0].value;
  select.onchange = () => renderPresetFields(select.value);
  renderPresetFields(select.value);
  renderStorageTypes();
}

async function prefillPresetForm(remote) {
  const presetId = presetForRemote(remote);
  if (!presetId) return false;
  const form = $('preset-form');
  if (!form) return false;
  if (!(await ensureNoActiveWizard(remote.name, { isPreset: true }))) return true;
  if (
    hasStorageDraftChanges() &&
    !(await confirmDialog('当前存储还有未保存的修改，继续编辑会清空这些输入。', { title: '放弃当前修改？', accept: '放弃并编辑' }))
  ) {
    if (!$('storage-dialog').open) openWorkspaceDialog('storage-dialog');
    return true;
  }
  initPresetForm();
  const select = form.elements.preset;
  if (!select || !Array.from(select.options).some(option => option.value === presetId)) return false;
  select.value = presetId;
  const fields = remote.fields || {};
  const values = {};
  const target =
    (cfg?.extras?.targets || []).find(item => item.name === remote.name && item.enabled !== false) ||
    (cfg?.extras?.targets || []).find(item => item.name === remote.name);
  const remembered = String(remote.target || '');
  const directory = String(target?.directory || remembered).replace(/^\/+/, '');
  const parts = directory.split('/').filter(Boolean);
  if (presetId === 'r2' || presetId === 's3') {
    values.bucket = parts[0] || '';
    values.path = parts.slice(1).join('/');
  } else if (directory) {
    values.directory = String(target?.directory || remembered);
  }
  for (const key of ['provider', 'region', 'endpoint', 'url', 'vendor', 'user', 'host', 'port', 'tls']) {
    if (fields[key] !== undefined) values[key] = fields[key];
  }
  if (presetId === 'r2') {
    const match = /^https:\/\/([a-f0-9]{32})(\.[a-z0-9-]+)?\.r2\.cloudflarestorage\.com\/?$/i.exec(String(fields.endpoint || '').trim());
    if (match) {
      values.account_id = match[1].toLowerCase();
      values.jurisdiction = (match[2] || '').replace(/^\./, '');
    }
    values.no_check_bucket = String(fields.no_check_bucket || '').toLowerCase() === 'true';
  } else if (presetId === 's3') {
    values.no_check_bucket = String(fields.no_check_bucket || '').toLowerCase() === 'true';
  }
  wizardEditingName = '';
  dirty.delete('wizard-start-form');
  $('storage-dialog-title').textContent = '编辑存储 · ' + remote.name;
  form.elements.original_name.value = remote.name;
  form.elements.name.value = remote.name;
  renderPresetFields(presetId, values);
  form.elements.set_target.checked = !!target && target.enabled !== false;
  captureFormBaseline('preset-form');
  showStorageMethod('preset');
  markStorageDraftBaseline();
  openWorkspaceDialog('storage-dialog');
  const first = form.querySelector('#preset-fields input:not([type=checkbox]),#preset-fields select');
  if (first) first.focus();
  return true;
}

function ensureStorageType(value, label) {
  const select = $('storage-type');
  if (!Array.from(select.options).some(option => option.value === value)) {
    select.add(new Option(label || value, value));
  }
}

function renderStorageTypes() {
  const select = $('storage-type');
  const current = select.value;
  select.replaceChildren();
  const placeholder = new Option('请选择存储类型', '');
  placeholder.disabled = true;
  select.append(placeholder);

  const common = document.createElement('optgroup');
  common.label = '常用存储';
  for (const preset of presetCatalog()) common.append(new Option(preset.label, 'p:' + preset.id));
  select.append(common);

  const covered = new Set(presetCatalog().map(item => item.type));
  const others = document.createElement('optgroup');
  others.label = '云盘与其他存储';
  const kinds = new Map([...BASE_CLOUD_TYPES, ...storageProviders].map(item => [item.name, item]));
  for (const provider of kinds.values()) {
    if (!covered.has(provider.name)) others.append(new Option(provider.description, 'w:' + provider.name));
  }
  select.append(others);

  const advanced = document.createElement('optgroup');
  advanced.label = '高级配置（完整向导）';
  for (const kind of covered) {
    if (kind) {
      advanced.append(
        new Option({ s3: 'S3 兼容对象存储', webdav: 'WebDAV', sftp: 'SFTP', ftp: 'FTP', local: '本机目录' }[kind] || kind, 'w:' + kind)
      );
    }
  }
  if (advanced.children.length) select.append(advanced);

  if (current) {
    ensureStorageType(current, current.startsWith('w:') ? current.slice(2) + '（高级配置）' : current.slice(2));
    select.value = current;
  } else {
    select.value = '';
  }
}

async function loadStorageTypes(force = false) {
  if (storageTypesLoading || (storageTypesReady && !force)) return;
  storageTypesLoading = true;
  $('storage-type').setAttribute('aria-busy', 'true');
  $('storage-type-status').hidden = false;
  $('storage-type-status-text').textContent = '正在读取其他存储类型…';
  $('storage-type-retry').hidden = true;
  try {
    const result = await api('storage/providers');
    storageProviders = result.providers || [];
    storageTypesReady = true;
    renderStorageTypes();
    refreshOpenGlassSelect($('storage-type'));
    $('storage-type-status').hidden = true;
  } catch (error) {
    if (isSessionTransition(error)) return;
    $('storage-type-status-text').textContent = '其他类型暂未读取成功，当前常用类型仍可使用。';
    $('storage-type-retry').hidden = false;
  } finally {
    storageTypesLoading = false;
    $('storage-type').setAttribute('aria-busy', 'false');
  }
}

function reflectStorageEditor(method) {
  const wizard = method === 'wizard';
  const form = $(wizard ? 'wizard-start-form' : 'preset-form');
  const kind = wizard ? form.elements.type.value : form.elements.preset.value;
  const value = (wizard ? 'w:' : 'p:') + kind;
  ensureStorageType(value, BASE_CLOUD_TYPES.find(item => item.name === kind)?.description || kind);
  if ($('storage-type').value !== value) $('storage-type').value = value;
  const locked =
    taskRunning || panelUpdating || !!wizardId || !!$('preset-form').elements.original_name.value || !!wizardEditingName;
  setDisabled($('storage-type'), locked);
  if (locked && activeGlassSelect === $('storage-type')) closeGlassSelect();
  if ($('storage-profile-name').value !== form.elements.name.value) $('storage-profile-name').value = form.elements.name.value;
  setHidden($('storage-type-note'), !wizard || !BASE_CLOUD_TYPES.some(item => item.name === kind));
  setText($('storage-type-note'), '通过浏览器授权连接，无需在面板填写云盘密码。');
  if (wizard) setText(form.querySelector('button.primary'), BASE_CLOUD_TYPES.some(item => item.name === kind) ? '连接并授权' : '开始配置');
}

function showStorageMethod(method) {
  const common = method !== 'wizard';
  setHidden($('preset-form'), !common);
  setHidden($('storage-wizard'), common);
  reflectStorageEditor(common ? 'preset' : 'wizard');
}

$('storage-type').onchange = () => {
  const value = $('storage-type').value;
  const name = $('storage-profile-name').value;
  const isNew = !$('preset-form').elements.original_name.value && !wizardEditingName;
  if (value.startsWith('p:')) {
    const form = $('preset-form');
    const prevSetTarget = form.elements.set_target.checked;
    form.elements.preset.value = value.slice(2);
    renderPresetFields(value.slice(2));
    dirty.delete('wizard-start-form');
    if (isNew) {
      form.elements.name.value = '';
      form.elements.set_target.checked = true;
      showStorageMethod('preset');
      captureFormBaseline('preset-form');
      markStorageDraftBaseline({ emptyName: true });
      form.elements.name.value = name;
      $('storage-profile-name').value = name;
      form.elements.set_target.checked = prevSetTarget;
      syncFormDirty('preset-form');
    } else {
      form.elements.name.value = name;
      showStorageMethod('preset');
    }
  } else if (value.startsWith('w:')) {
    const form = $('wizard-start-form');
    const kind = value.slice(2);
    const prevDir = form.elements.directory.value;
    const prevDefaultDir = form.elements.directory.dataset.defaultDirectory ?? '';
    const dirWasEdited = prevDir !== prevDefaultDir;
    const prevSetTarget = form.elements.set_target.checked;
    if (!Array.from(form.elements.type.options).some(option => option.value === kind)) {
      form.elements.type.add(new Option(kind, kind));
    }
    form.elements.type.value = kind;
    const defaultGuided = BASE_CLOUD_TYPES.some(item => item.name === kind);
    dirty.delete('preset-form');
    if (isNew) {
      form.elements.name.value = '';
      form.elements.set_target.checked = true;
      form.elements.guided.checked = defaultGuided;
      syncWizardDirectory(true);
      showStorageMethod('wizard');
      captureFormBaseline('wizard-start-form');
      markStorageDraftBaseline({ emptyName: true });
      form.elements.name.value = name;
      $('storage-profile-name').value = name;
      if (dirWasEdited) form.elements.directory.value = prevDir;
      form.elements.set_target.checked = prevSetTarget;
      syncFormDirty('wizard-start-form');
    } else {
      form.elements.name.value = name;
      form.elements.guided.checked = defaultGuided;
      syncWizardDirectory();
      showStorageMethod('wizard');
    }
  }
};

$('storage-profile-name').oninput = () => {
  for (const id of ['preset-form', 'wizard-start-form']) {
    $(id).elements.name.value = $('storage-profile-name').value;
  }
  const type = $('storage-type').value;
  const activeId = type.startsWith('p:') ? 'preset-form' : type.startsWith('w:') ? 'wizard-start-form' : '';
  if (activeId && formBaselines.has(activeId)) syncFormDirty(activeId);
};

$('storage-type-retry').onclick = () => loadStorageTypes(true);

$('new-storage').onclick = async () => {
  if (wizardId && !$('wizard-question-form').hidden) {
    openWorkspaceDialog('storage-dialog');
    return;
  }
  if (
    hasStorageDraftChanges() &&
    !(await confirmDialog('当前存储还有未保存的修改，新增会清空这些输入。', { title: '放弃当前修改？', accept: '放弃并新增' }))
  ) {
    if (!$('storage-dialog').open) openWorkspaceDialog('storage-dialog');
    return;
  }
  wizardEditingName = '';
  $('storage-dialog-title').textContent = '新增存储';
  $('wizard-start-form').elements.name.value = '';
  syncWizardDirectory(true);
  $('wizard-start-form').elements.set_target.checked = true;
  captureFormBaseline('wizard-start-form');
  initPresetForm();
  const form = $('preset-form');
  form.elements.original_name.value = '';
  form.elements.name.value = '';
  renderPresetFields(form.elements.preset.value);
  form.elements.set_target.checked = true;
  captureFormBaseline('preset-form');
  dirty.delete('preset-form');
  dirty.delete('wizard-start-form');
  showStorageMethod('preset');
  $('storage-type').value = '';
  $('preset-form').hidden = true;
  $('storage-wizard').hidden = true;
  $('storage-type-note').hidden = true;
  markStorageDraftBaseline();
  openWorkspaceDialog('storage-dialog');
  requestAnimationFrame(() => $('storage-type').focus());
};

/* ---------- Remote File Browser ---------- */

function remoteDefaultDirectory(name) {
  const extra = cfg?.extras || {};
  const remote = (extra.remotes || []).find(item => item.name === name);
  const target =
    (extra.targets || []).find(item => item.name === name && item.enabled !== false) ||
    (extra.targets || []).find(item => item.name === name);
  return target?.directory || remote?.target || (remote?.type === 'local' ? '/vwp/backups/archive' : remote?.type === 's3' ? '' : '/');
}

function remoteBrowserState(message) {
  const box = $('remote-files');
  box.replaceChildren();
  const state = document.createElement('p');
  state.className = 'remote-files-empty';
  state.textContent = message;
  box.append(state);
}

function remoteDirectoryLabel(directory) {
  $('remote-files-context').textContent = directory || '尚未设置备份目录';
  $('remote-files-context').title = directory || '';
}

function toggleRemoteDirectory(open) {
  $('remote-browse-form').hidden = !open;
  $('remote-change-directory').setAttribute('aria-expanded', String(open));
}

function clearRemoteFiles() {
  $('remote-files').replaceChildren();
}

function syncRemoteDirectory(force = false) {
  const form = $('remote-browse-form');
  const input = form.elements.directory;
  const select = form.elements.name;
  const next = remoteDefaultDirectory(select.value);
  if (force || !input.value || input.value === input.dataset.defaultDir) {
    if (input.value !== next) clearRemoteFiles();
    input.value = next;
  }
  input.dataset.defaultDir = next;
  const isS3 = (cfg?.extras?.remotes || []).find(item => item.name === select.value)?.type === 's3';
  input.placeholder = isS3 ? '例如 bucket/VaultBackup' : '填写保存目录';
  form.querySelector('small').hidden = !isS3;
  const submit = form.querySelector('button');
  submit.disabled = !select.value || taskRunning || panelUpdating;
  $('remote-refresh').disabled = submit.disabled;
  $('remote-change-directory').disabled = taskRunning || panelUpdating;
}

function refreshRemoteBrowser(extra) {
  const form = $('remote-browse-form');
  const select = form.elements.name;
  const previous = select.value;
  select.replaceChildren();
  for (const remote of extra.remotes || []) {
    select.add(new Option(remote.name + ' · ' + (remote.fields?.provider === 'Cloudflare' ? 'R2' : remote.type), remote.name));
  }
  if (Array.from(select.options).some(option => option.value === previous)) select.value = previous;
  refreshOpenGlassSelect(select);
  if (previous !== select.value) clearRemoteFiles();
  syncRemoteDirectory(previous !== select.value);
}

$('remote-browse-form').elements.name.addEventListener('change', () => {
  clearRemoteFiles();
  syncRemoteDirectory(true);
});
$('remote-browse-form').elements.directory.addEventListener('input', clearRemoteFiles);

function openRemoteBrowser(name, directory = null) {
  const form = $('remote-browse-form');
  const select = form.elements.name;
  if (!Array.from(select.options).some(option => option.value === name)) {
    notice('未找到存储「' + name + '」，可能已被删除或重命名，请刷新后重试。', true);
    return;
  }
  select.value = name;
  clearRemoteFiles();
  syncRemoteDirectory(true);
  if (directory !== null) form.elements.directory.value = directory;
  $('remote-files-dialog-title').textContent = name + ' · 备份文件';
  const trimmedDir = form.elements.directory.value.trim();
  remoteDirectoryLabel(trimmedDir);
  toggleRemoteDirectory(!trimmedDir);
  openWorkspaceDialog('remote-files-dialog');
  if (trimmedDir) {
    form.requestSubmit();
  } else {
    remoteBrowserState('先设置此存储的备份目录，再读取文件。');
    form.elements.directory.focus();
  }
}

/* ---------- Storage List & Dropdown Menus ---------- */

function positionStorageMenu(more) {
  const menu = more.querySelector('.storage-menu');
  menu.classList.remove('menu-above', 'menu-align-start');
  menu.style.maxHeight = '';
  menu.style.transform = '';
  const trigger = more.querySelector('summary').getBoundingClientRect();
  if (menu.getBoundingClientRect().left < 12) menu.classList.add('menu-align-start');
  const rect = menu.getBoundingClientRect();
  if (rect.right > innerWidth - 8) {
    const shift = rect.right - (innerWidth - 8);
    menu.style.transform = 'translateX(' + -Math.ceil(Math.min(shift, Math.max(0, rect.left - 8))) + 'px)';
  } else if (rect.left < 8) {
    menu.style.transform = 'translateX(' + Math.ceil(8 - rect.left) + 'px)';
  }
  const above = trigger.top - 18;
  const below = innerHeight - trigger.bottom - 18;
  const up = below < menu.scrollHeight && above > below;
  menu.classList.toggle('menu-above', up);
  menu.style.maxHeight = Math.max(48, up ? above : below) + 'px';
}

function closeStorageMenus(focus = false) {
  for (const more of document.querySelectorAll('.storage-more[open]')) {
    more.open = false;
    if (focus) more.querySelector('summary').focus();
  }
}

document.addEventListener('click', event => {
  if (!event.target.closest('.storage-more')) closeStorageMenus();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !document.querySelector('dialog[open]') && document.querySelector('.storage-more[open]')) {
    event.preventDefault();
    event.stopPropagation();
    closeStorageMenus(true);
  }
});
document.addEventListener('focusin', event => {
  if (!event.target.closest('.storage-more')) closeStorageMenus();
});
addEventListener('resize', () => closeStorageMenus());
addEventListener(
  'scroll',
  event => {
    const target = event.target;
    if (target instanceof Element && target.closest('.storage-menu')) return;
    for (const more of document.querySelectorAll('.storage-more[open]')) {
      if (target === document || (target instanceof Node && target.contains(more))) {
        more.open = false;
      }
    }
  },
  { capture: true, passive: true }
);

function renderStorageList(extra) {
  const box = $('remote-list');
  box.replaceChildren();
  if (!extra.remotes.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '还没有连接存储。点击右上角“新增存储”，选择 Cloudflare R2、WebDAV 或其他云盘。';
    box.append(empty);
  }
  for (const remote of extra.remotes) {
    const row = document.createElement('article');
    row.className = 'storage-row';
    const copy = document.createElement('div');
    copy.className = 'storage-row-copy';
    const head = document.createElement('div');
    head.className = 'remote-row-head';
    const title = document.createElement('strong');
    const badge = document.createElement('span');
    title.textContent = remote.name;
    badge.className = 'badge';
    badge.textContent = remote.fields?.provider === 'Cloudflare' ? 'Cloudflare R2' : remote.type === 'local' ? '本机目录' : remote.type;
    head.append(title, badge);

    const path = document.createElement('p');
    path.className = 'muted';
    const destinations = (extra.targets || []).filter(item => item.name === remote.name);
    const enabled = destinations.filter(item => item.enabled !== false);
    path.textContent = enabled.length
      ? '备份目标 · ' + enabled[0].directory + (enabled.length > 1 ? '（共 ' + enabled.length + ' 个启用位置）' : '')
      : destinations.length
      ? '备份目标已停用 · ' + destinations[0].directory
      : '已连接，尚未设置备份目标';
    copy.append(head, path);

    const actions = document.createElement('div');
    actions.className = 'storage-row-actions';
    const browse = document.createElement('button');
    browse.type = 'button';
    browse.className = 'secondary compact';
    browse.textContent = '浏览备份';
    browse.onclick = () => openRemoteBrowser(remote.name);

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'secondary compact';
    edit.textContent = '重新配置 / 授权';
    edit.onclick = async () => {
      if (!(await ensureNoActiveWizard(remote.name, { isPreset: !!presetForRemote(remote) }))) return;
      if (await prefillPresetForm(remote)) return;
      if (
        hasStorageDraftChanges() &&
        !(await confirmDialog('当前存储还有未保存的修改，继续编辑会清空这些输入。', { title: '放弃当前修改？', accept: '放弃并编辑' }))
      ) {
        if (!$('storage-dialog').open) openWorkspaceDialog('storage-dialog');
        return;
      }
      $('wizard-question-form').hidden = true;
      wizardEditingName = remote.name;
      dirty.delete('preset-form');
      $('storage-dialog-title').textContent = '编辑存储 · ' + remote.name;
      $('preset-form').elements.original_name.value = '';
      const form = $('wizard-start-form');
      form.elements.name.value = remote.name;
      if (!Array.from(form.elements.type.options).some(option => option.value === remote.type)) {
        form.elements.type.add(new Option(remote.type, remote.type));
      }
      form.elements.type.value = remote.type;
      syncWizardDirectory(true, remote);
      captureFormBaseline('wizard-start-form');
      showStorageMethod('wizard');
      markStorageDraftBaseline();
      openWorkspaceDialog('storage-dialog');
    };

    const view = document.createElement('button');
    view.type = 'button';
    view.className = 'secondary compact';
    view.textContent = '查看配置';
    view.onclick = async () => {
      const sequence = ++storageConfigSequence;
      $('storage-config-content').textContent = '正在读取配置…';
      $('storage-config-dialog-title').textContent = remote.name + ' · 存储配置';
      openWorkspaceDialog('storage-config-dialog');
      try {
        const result = await api('storage/config', { name: remote.name });
        if (sequence === storageConfigSequence && $('storage-config-dialog').open) {
          $('storage-config-content').textContent = JSON.stringify(result.fields, null, 2);
        }
      } catch (error) {
        if (isSessionTransition(error)) return;
        if (sequence === storageConfigSequence && $('storage-config-dialog').open) {
          $('storage-config-content').textContent = '读取配置失败，请关闭后重试。';
          notice(error.message, true);
        }
      }
    };

    const more = document.createElement('details');
    more.className = 'storage-more';
    const summary = document.createElement('summary');
    summary.textContent = '更多 ⌄';
    summary.setAttribute('aria-haspopup', 'menu');
    summary.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div');
    menu.className = 'storage-menu';
    menu.setAttribute('role', 'menu');
    more.append(summary, menu);
    more.addEventListener('toggle', () => {
      summary.setAttribute('aria-expanded', String(more.open));
      if (!more.open) return;
      for (const other of document.querySelectorAll('.storage-more[open]')) {
        if (other !== more) other.open = false;
      }
      positionStorageMenu(more);
    });
    summary.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        more.open = true;
        requestAnimationFrame(() => {
          const items = menu.querySelectorAll('button');
          items[event.key === 'ArrowDown' ? 0 : items.length - 1]?.focus();
        });
      }
    });
    menu.addEventListener('keydown', event => {
      const items = [...menu.querySelectorAll('button')];
      const index = items.indexOf(document.activeElement);
      let next;
      if (event.key === 'ArrowDown') next = (index + 1) % items.length;
      else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = items.length - 1;
      if (next !== undefined) {
        event.preventDefault();
        items[next]?.focus();
      }
    });

    for (const [action, label] of [
      ['remote-check', '验证连接'],
      ['remote-about', '容量与身份'],
      ['remote-delete', '删除配置'],
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ghost' + (action === 'remote-delete' ? ' danger-text' : '');
      button.textContent = label;
      button.setAttribute('role', 'menuitem');
      button.onclick = async () => {
        more.open = false;
        summary.focus();
        let confirmation = '';
        if (action === 'remote-delete') {
          confirmation =
            (await promptDialog('删除 ' + remote.name + ' 的连接配置，存储中的备份文件会保留。', {
              title: '删除存储配置',
              accept: '删除配置',
              danger: true,
              inputLabel: '输入 DELETE 确认',
              expected: 'DELETE',
              placeholder: 'DELETE',
            })) || '';
          if (confirmation !== 'DELETE') return;
        }
        startTask(action, { name: remote.name, directory: remoteDefaultDirectory(remote.name), confirmation });
      };
      menu.append(button);
    }

    actions.append(browse, edit, view, more);
    row.append(copy, actions);
    box.append(row);
  }
}

/* ---------- Backup Targets ---------- */

function syncTargetServiceHint(extra = cfg?.extras) {
  const hint = $('target-service-hint');
  if (!hint || !cfg) return;
  const rows = extra?.targets || [];
  const active = rows.filter(row => row.enabled !== false).length;
  const backupRunning = environment?.containers?.some(row => row.Names === 'vaultwarden-backup' && row.State === 'running');
  hint.textContent = !cfg.backup_configured
    ? '请先在备份设置中保存备份计划。'
    : !active
    ? '没有启用的目标，备份不会投递。'
    : backupRunning
    ? '开关会自动应用当前已保存的备份配置；停用只停止向该位置投递。'
    : '备份服务未运行。启用的目标会在备份服务启动后按计划投递。';
}

function renderTargetList(extra) {
  const rows = extra.targets || [];
  const box = $('backup-target-list');
  box.replaceChildren();
  const active = rows.filter(row => row.enabled !== false).length;
  $('target-enabled-count').textContent = active + ' 个启用 / ' + rows.length + ' 个目标';
  syncTargetServiceHint(extra);

  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '还没有备份目标。保存备份计划后，可添加本机目录或已连接的远程存储。';
    box.append(empty);
  }

  for (const [index, target] of rows.entries()) {
    const row = document.createElement('div');
    row.className = 'storage-row target-list-row';
    row.dataset.targetId = target.id || 'legacy-' + index;
    const copy = document.createElement('div');
    copy.className = 'storage-row-copy';
    const heading = document.createElement('div');
    heading.className = 'remote-row-head';
    const title = document.createElement('strong');
    const badge = document.createElement('span');
    title.textContent = target.name;
    badge.className = 'badge' + (target.enabled !== false ? ' success' : '');
    badge.textContent = target.enabled === false ? '已停用' : '已启用';
    heading.append(title, badge);

    const path = document.createElement('p');
    path.className = 'muted';
    const source = (extra.remotes || []).find(item => item.name === target.name);
    path.textContent = (source?.type === 'local' ? '本机目录' : '远程存储') + ' · ' + target.directory;
    copy.append(heading, path);

    const actions = document.createElement('div');
    actions.className = 'storage-row-actions';
    const toggle = document.createElement('label');
    toggle.className = 'toggle target-flag';
    const text = document.createElement('span');
    text.textContent = target.enabled === false ? '停用' : '启用';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.setAttribute('aria-label', target.name + ' 启用状态');
    input.checked = target.enabled !== false;
    input.dataset.targetControl = '';
    const visual = document.createElement('span');
    visual.className = 'switch';
    input.onchange = async () => {
      input.disabled = true;
      if (!(await startTask('backup-target-toggle', { id: target.id, enabled: input.checked }))) {
        renderTargetList(cfg.extras);
      }
    };
    toggle.append(text, input, visual);

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'secondary compact';
    edit.dataset.targetControl = '';
    edit.textContent = '编辑';
    edit.onclick = () => openTargetEditor(target);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'ghost compact danger-text';
    remove.dataset.targetControl = '';
    remove.textContent = '移除';
    remove.onclick = async () => {
      if (!(await confirmDialog('移除 ' + target.name + ' 的这个备份目标？已有备份文件会保留。', { title: '移除备份目标', accept: '移除目标', danger: true }))) {
        return;
      }
      const freshTargets = (cfg?.extras?.targets || []).filter(item =>
        target.id ? item.id !== target.id : !(item.name === target.name && item.directory === target.directory)
      );
      startTask('backup-target-save', { targets: freshTargets });
    };
    actions.append(toggle, edit, remove);
    row.append(copy, actions);
    box.append(row);
  }
}

function openTargetEditor(target = null) {
  if (!cfg?.backup_configured) return notice('请先在备份设置中保存备份计划。', true);
  const form = $('target-editor-form');
  const select = form.elements.name;
  const remotes = cfg.extras.remotes || [];
  select.replaceChildren(new Option(remotes.length ? '请选择存储' : '暂无可用存储，请先前往「远程存储」新增', ''));
  for (const remote of remotes) {
    select.add(new Option(remote.name + ' · ' + (remote.type === 'local' ? '本机目录' : remote.type), remote.name));
  }
  if (target?.name && !remotes.some(remote => remote.name === target.name)) {
    const missing = new Option(target.name + '（连接未找到）', target.name);
    missing.disabled = true;
    select.add(missing);
  }
  form.elements.target_id.value = target?.id || '';
  select.value = target?.name || '';
  form.elements.directory.value = target?.directory || '';
  form.elements.enabled.checked = target?.enabled !== false;
  $('target-dialog-title').textContent = target ? '编辑备份目标' : '添加备份目标';
  const submit = form.querySelector('button[type=submit]');
  if (submit) submit.disabled = taskRunning || panelUpdating || taskStarting;
  captureFormBaseline('target-editor-form');
  openWorkspaceDialog('target-dialog');
}

$('new-backup-target').onclick = () => openTargetEditor();
$('target-editor-form').elements.name.onchange = () => {
  const form = $('target-editor-form');
  form.elements.directory.value = remoteDefaultDirectory(form.elements.name.value);
};
$('target-editor-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = formValues('target-editor-form');
  const targets = (cfg.extras.targets || []).map(row => ({ ...row }));
  data.id = data.target_id;
  delete data.target_id;
  const index = targets.findIndex(row => row.id === data.id);
  if (index >= 0) targets[index] = data;
  else {
    delete data.id;
    targets.push(data);
  }
  form.querySelector('button[type=submit]').disabled = true;
  try {
    await startTask('backup-target-save', { targets });
  } finally {
    form.querySelector('button[type=submit]').disabled = taskRunning || panelUpdating || taskStarting;
  }
};

function renderExtras(config) {
  const extra = config.extras;
  if (!extra) return;
  renderEnvironmentEditors(extra.environment);
  fill('advanced-form', { ...EXTRA_DEFAULTS, ...Object.fromEntries(Object.entries(extra.advanced).filter(([, v]) => v !== '')) });
  fill('push-form', extra.push);
  fill('notifications-form', {
    MAIL_SMTP_ENABLE: false,
    MAIL_WHEN_SUCCESS: false,
    MAIL_WHEN_FAILURE: true,
    MAIL_FORCE_THREAD: false,
    MAIL_TO: '',
    from: '',
    host: '',
    port: '587',
    security: 'starttls',
    user: '',
    ...Object.fromEntries(Object.entries(extra.notifications || {}).filter(([, v]) => v !== '')),
    ...Object.fromEntries(Object.entries(extra.notification_smtp || {}).filter(([, v]) => v !== '')),
  });
  renderStorageList(extra);
  renderTargetList(extra);
  refreshRemoteBrowser(extra);

  const restoreSelect = $('restore-form').elements.file;
  const current = restoreSelect.value;
  restoreSelect.replaceChildren(new Option('选择一份备份', ''));
  for (const file of config.files.filter(f => /\.(zip|7z)$/i.test(f.name))) {
    restoreSelect.add(new Option(file.name + ' · ' + formatSize(file.size), file.name));
  }
  if (Array.from(restoreSelect.options).some(o => o.value === current)) restoreSelect.value = current;
  refreshOpenGlassSelect(restoreSelect);
  initPresetForm();
}

/* ---------- Rclone Wizard & Browser OAuth ---------- */

function syncWizardDirectory(force = false, remote = null) {
  const form = $('wizard-start-form');
  const field = form.elements.directory;
  const kind = form.elements.type.value;
  const target = remote
    ? (cfg.extras.targets || []).find(item => item.name === remote.name && item.enabled !== false) ||
      (cfg.extras.targets || []).find(item => item.name === remote.name)
    : null;
  const next = target?.directory || remote?.target || (kind === 's3' ? '' : kind === 'local' ? '/vwp/backups/archive' : '/VaultBackup');
  if (force || !field.value || field.value === field.dataset.defaultDirectory) field.value = next;
  field.dataset.defaultDirectory = next;
  field.placeholder = kind === 's3' ? 'bucket/VaultBackup' : '/VaultBackup';
  $('wizard-directory-help').textContent =
    kind === 's3'
      ? '包含 Bucket，例如 my-bucket/VaultBackup。'
      : kind === 'local'
      ? '使用持久目录，例如 /vwp/backups/archive。'
      : '例如 /VaultBackup，位于当前云盘连接的根目录下。';
  if (remote) {
    form.elements.set_target.checked = !!target && target.enabled !== false;
    form.elements.guided.checked = BASE_CLOUD_TYPES.some(item => item.name === kind);
  }
  if (!$('storage-wizard').hidden) reflectStorageEditor('wizard');
}

$('wizard-start-form').elements.type.onchange = () => syncWizardDirectory();
$('wizard-start-form').onsubmit = async event => {
  event.preventDefault();
  if (!$('storage-profile-name').reportValidity()) return;
  const values = formValues('wizard-start-form');
  if (
    cfg?.extras?.remotes.some(r => r.name === values.name) &&
    !(await confirmDialog('将重新配置 ' + values.name + '，向导完成前不会修改原配置。', { title: '重新配置远程存储', accept: '开始配置' }))
  ) {
    return;
  }
  await startTask('remote-wizard', values);
};

function storageWizardRunning() {
  return taskRunning && ['remote-wizard', 'remote-continue', 'remote-oauth-start', 'remote-oauth-complete'].includes(presentationJob?.action);
}

async function cancelStorageWizard() {
  const targetJobId = wizardJobId || (WIZARD_ACTIONS.has(presentationJob?.action) ? currentTask : '');
  if (!targetJobId) {
    resetLocalStorageWizard({ clearDraft: true });
    renderPresentation();
    notice('原存储配置向导已结束，已重置为可重新配置状态。', false, { kind: 'info' });
    return true;
  }
  try {
    const result = await api('storage/wizard/cancel', { job_id: targetJobId });
    resetLocalStorageWizard({ clearDraft: true });
    notice(result.message, false, { kind: 'info' });
    await poll();
    renderPresentation();
    return true;
  } catch (error) {
    if (isSessionTransition(error)) return false;
    const message = String(error.message || '');
    if (message.includes('任务已变化') || message.includes('配置向导已过期') || message.includes('只能取消存储配置')) {
      resetLocalStorageWizard({ clearDraft: true });
      renderPresentation();
      notice('原存储配置向导已结束或已过期，已重置为可重新配置状态。', false, { kind: 'info' });
      return true;
    }
    notice(message, true);
    return false;
  }
}

$('cancel-storage-wizard').onclick = cancelStorageWizard;
$('cancel-storage-for-update').onclick = cancelStorageWizard;

$('wizard-question-form').onsubmit = async event => {
  event.preventDefault();
  if (browserOAuthWizard) {
    if (document.activeElement?.closest('.oauth-manual')) {
      const manualInput = $('wizard-answer');
      if (!manualInput?.value) return notice('请先填写授权结果。', true);
      if (await startTask('remote-continue', { wizard_id: wizardId, answer: manualInput.value })) manualInput.value = '';
      return;
    }
    return submitBrowserOAuth();
  }
  const input = $('wizard-answer');
  const value = input.value;
  if (input.tagName === 'SELECT' && !value) return notice('请先选择一个选项。', true);
  if (
    (await startTask('remote-continue', { wizard_id: wizardId, answer: value })) &&
    (input.type === 'password' || input.dataset.passwordField === 'true')
  ) {
    input.value = '';
  }
};

$('preset-form').onsubmit = async event => {
  event.preventDefault();
  if (!$('storage-profile-name').reportValidity()) return;
  const values = formValues('preset-form');
  if (
    !values.original_name &&
    (cfg?.extras?.remotes || []).some(r => r.name === values.name) &&
    !(await confirmDialog(
      '已存在同名远程存储「' + values.name + '」，继续保存会覆盖其连接配置' + (values.set_target ? '及对应备份目标目录' : '') + '。',
      { title: '覆盖已有存储？', accept: '覆盖保存' }
    ))
  ) {
    return;
  }
  presetSubmitted = JSON.stringify(values);
  storageSubmittedDraft = storageDraftSnapshot();
  storageSubmittedGeneration = storageDraftGeneration;
  if (!(await startTask('remote-preset-save', values))) {
    presetSubmitted = null;
    storageSubmittedDraft = null;
  }
};

function renderHelp(box, help) {
  const regex = /https?:\/\/[^\s<>"']+/g;
  let index = 0;
  for (const match of help.matchAll(regex)) {
    box.append(document.createTextNode(help.slice(index, match.index)));
    const link = document.createElement('a');
    link.href = match[0];
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = match[0];
    box.append(link);
    index = match.index + match[0].length;
  }
  box.append(document.createTextNode(help.slice(index)));
}

function renderBrowserOAuth(result) {
  wizardId = result.wizard_id;
  browserOAuthWizard = wizardId;
  showStorageMethod('wizard');
  const provider = result.oauth_available?.provider || result.browser_oauth?.provider || '云盘';
  const box = $('wizard-question');
  box.replaceChildren();
  const heading = document.createElement('h3');
  heading.textContent = '连接 ' + provider;
  box.append(heading);
  const intro = document.createElement('p');
  intro.className = 'muted';
  intro.textContent = '不用安装 Rclone，也不用运行命令。面板会替你生成授权链接并保存授权结果。';
  box.append(intro);
  const steps = document.createElement('ol');
  steps.className = 'oauth-steps';
  for (const text of [
    '打开服务商授权页面，登录并同意访问。',
    '授权后可能显示“无法访问此网站”，这是因为返回地址指向你自己的电脑；请复制地址栏里的完整地址。',
    '回到这里粘贴地址，面板自动完成验证和保存。',
  ]) {
    const item = document.createElement('li');
    item.textContent = text;
    steps.append(item);
  }
  box.append(steps);

  const actions = document.createElement('div');
  actions.className = 'button-row spaced';
  const generate = document.createElement('button');
  generate.type = 'button';
  generate.className = result.browser_oauth ? 'secondary' : 'primary';
  generate.textContent = result.browser_oauth ? '重新生成链接' : '生成授权链接';
  generate.onclick = () => startTask('remote-oauth-start', { wizard_id: wizardId });
  actions.append(generate);
  if (result.browser_oauth) {
    const link = document.createElement('a');
    link.className = 'primary';
    link.textContent = '打开 ' + provider + ' 授权 ↗';
    link.href = result.browser_oauth.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    actions.prepend(link);
  }
  box.append(actions);

  if (result.browser_oauth) {
    const label = document.createElement('label');
    label.className = 'field spaced';
    const title = document.createElement('span');
    title.textContent = '粘贴授权后的完整返回地址';
    const input = document.createElement('input');
    input.id = 'oauth-callback';
    input.type = 'password';
    input.dataset.passwordField = 'true';
    input.autocomplete = 'off';
    input.maxLength = 20000;
    input.placeholder = 'http://127.0.0.1:53682/?state=…&code=…';
    label.append(title, input);
    box.append(label);
    const finish = document.createElement('button');
    finish.id = 'oauth-complete';
    finish.type = 'button';
    finish.className = 'primary spaced';
    finish.textContent = '验证并完成授权';
    finish.onclick = () => submitBrowserOAuth();
    input.onkeydown = event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        submitBrowserOAuth();
      }
    };
    box.append(finish);
  }

  const manual = document.createElement('details');
  manual.className = 'oauth-manual spaced';
  const summary = document.createElement('summary');
  summary.textContent = '高级：已有 Rclone 授权结果，手动填写';
  const input = document.createElement('input');
  input.id = 'wizard-answer';
  input.type = 'password';
  input.dataset.passwordField = 'true';
  input.maxLength = 60000;
  input.placeholder = '粘贴已有授权结果';
  input.autocomplete = 'off';
  const submit = document.createElement('button');
  submit.className = 'secondary spaced';
  submit.type = 'button';
  submit.textContent = '使用已有授权结果';
  submit.onclick = async () => {
    if (!input.value) return notice('请先填写授权结果。', true);
    if (await startTask('remote-continue', { wizard_id: wizardId, answer: input.value })) input.value = '';
  };
  input.onkeydown = event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      submit.click();
    }
  };
  manual.append(summary, input, submit);
  box.append(manual);

  if (result.error) {
    const error = document.createElement('p');
    error.className = 'danger-text spaced';
    error.setAttribute('role', 'alert');
    error.textContent = result.error;
    box.append(error);
  }

  $('wizard-next').hidden = true;
  $('wizard-question-form').hidden = false;
  revealCurrentGroup($('wizard-question-form'));
  if (result.error) notice(result.error, true);
  else notice('请在远程存储页面继续云盘授权。', false, { kind: 'info' });
}

async function submitBrowserOAuth() {
  const input = $('oauth-callback');
  if (!input?.value) return notice('请先粘贴授权后地址栏中的完整返回地址。', true);
  if (await startTask('remote-oauth-complete', { wizard_id: browserOAuthWizard, callback_url: input.value })) {
    input.value = '';
  }
}

function normalizeRemoteDir(value) {
  return String(value || '').trim().replace(/^\/+|\/+$/g, '');
}

function renderResult(job) {
  const sig = JSON.stringify([job.id || '', job.result]);
  if (resultSeen === job.id && lastRenderedResultSig === sig) return;
  resultSeen = job.id;
  lastRenderedResultSig = sig;
  const result = job.result;
  if (result.wizard_cancelled) {
    resetLocalStorageWizard();
  }
  if (result.remote_deleted) {
    const deleted = result.remote_deleted;
    const form = $('remote-browse-form');
    if (
      form.elements.name.value === deleted.name &&
      normalizeRemoteDir(form.elements.directory.value) === normalizeRemoteDir(deleted.directory)
    ) {
      for (const row of $('remote-files').querySelectorAll('[data-remote-file]')) {
        if (row.dataset.remoteFile === deleted.file) row.remove();
      }
      if (!$('remote-files').children.length) remoteBrowserState('该目录暂无 ZIP / 7z 备份。');
    }
  }
  if (result.browser_oauth || (result.question && result.oauth_available)) {
    renderBrowserOAuth(result);
    return;
  }
  if (result.providers) {
    const select = $('wizard-start-form').elements.type;
    const old = select.value;
    select.replaceChildren();
    for (const p of result.providers) select.add(new Option(p.description + ' (' + p.name + ')', p.name));
    select.value = old;
    refreshOpenGlassSelect(select);
    revealCurrentGroup($('wizard-start-form'));
    notice('全部存储类型已加载。');
  }
  if (result.question) {
    browserOAuthWizard = '';
    $('wizard-next').hidden = false;
    wizardId = result.wizard_id;
    const option = result.question;
    const box = $('wizard-question');
    box.replaceChildren();
    const title = document.createElement('label');
    title.className = 'question-label';
    title.htmlFor = 'wizard-answer';
    title.textContent =
      WIZARD_CHINESE[option.Name] ||
      {
        client_id: '客户端 ID（通常可留空）',
        client_secret: '客户端密钥',
        config_token: '授权令牌',
        config_is_local: '使用服务器上的浏览器授权（远程服务器固定为否）',
        host: '服务器地址',
        user: '登录账号',
        pass: '登录密码',
        port: '端口',
        vendor: '服务商类型',
        scope: '授权范围',
        key_file: '私钥文件路径',
      }[option.Name] ||
      option.Name;
    const help = document.createElement('div');
    help.className = 'question-help';
    renderHelp(help, WIZARD_HELP_CHINESE[option.Name] || option.Help || '');
    let input;
    if (option.Exclusive && option.Examples?.length) {
      input = document.createElement('select');
      for (const item of option.Examples) {
        input.add(
          new Option(
            {
              drive: '全部文件（备份和读取已有文件）',
              'drive.file': '仅本应用创建的文件',
              'drive.readonly': '仅读取（不能用于上传备份）',
              'drive.appfolder': '应用专用文件夹',
              'drive.metadata.readonly': '仅文件信息（不能用于备份）',
              true: '是',
              false: '否',
            }[String(item.Value)] || (item.Help ? item.Help + ' · ' : '') + item.Value,
            item.Value
          )
        );
      }
    } else {
      input = document.createElement('input');
      const isSecret = !!(option.IsPassword || /token|secret|pass/i.test(option.Name));
      input.type = isSecret ? 'password' : 'text';
      if (isSecret) input.dataset.passwordField = 'true';
      input.maxLength = 60000;
      if (option.Examples?.length) {
        const hints = document.createElement('p');
        hints.className = 'muted';
        hints.textContent = '可选值：' + option.Examples.map(v => v.Value + ' (' + v.Help + ')').join('、');
        box.append(hints);
      }
    }
    if (option.Name === 'config_change_team_drive' && input.tagName === 'SELECT') {
      for (const item of input.options) {
        if (item.value === 'false') item.textContent = '否，使用我的云端硬盘';
        if (item.value === 'true') item.textContent = '是，使用组织共享云端硬盘';
      }
    }
    input.id = 'wizard-answer';
    input.required = !!option.Required;
    const preferred = String(option.Default ?? option.Value ?? '');
    if (input.tagName === 'SELECT') {
      if (Array.from(input.options).some(item => item.value === preferred)) input.value = preferred;
      else input.selectedIndex = 0;
    } else {
      input.value = preferred;
    }
    if (option.Name === 'config_is_local') {
      input.value = 'false';
      input.disabled = true;
      input.dataset.fixed = 'true';
    }
    box.append(title, help, input);
    if (result.error) {
      const error = document.createElement('p');
      error.textContent = result.error;
      error.className = 'danger-text';
      box.append(error);
    }
    $('wizard-question-form').hidden = false;
    revealCurrentGroup($('wizard-question-form'));
    notice('下一步：' + title.textContent, false, { kind: 'info' });
  }
  if (result.done) {
    resetLocalStorageWizard();
    notice('存储配置已保存，可验证连接并添加为备份目标。');
  }
  if (result.remote_files) {
    const origin = { ...(result.remote_location || remoteBrowse) };
    const form = $('remote-browse-form');
    if (
      origin.name !== form.elements.name.value ||
      normalizeRemoteDir(origin.directory) !== normalizeRemoteDir(form.elements.directory.value)
    ) {
      return;
    }
    const box = $('remote-files');
    box.replaceChildren();
    remoteDirectoryLabel(origin.directory);
    for (const file of result.remote_files) {
      const row = document.createElement('div');
      row.className = 'file-row';
      row.dataset.remoteFile = file.name;
      const name = document.createElement('strong');
      name.textContent = file.name;
      name.className = 'remote-file-name';
      const icon = document.createElement('span');
      icon.className = 'remote-file-type';
      icon.textContent = file.name.toLowerCase().endsWith('.7z') ? '7Z' : 'ZIP';
      icon.setAttribute('aria-hidden', 'true');
      const filename = document.createElement('div');
      filename.className = 'remote-file-identity';
      filename.append(icon, name);
      const size = document.createElement('span');
      size.textContent = formatSize(file.size);
      size.className = 'remote-file-size';
      const date = document.createElement('span');
      date.textContent = formatBackupTime(file.modified);
      date.className = 'remote-file-date';
      date.title = file.modified || '';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary compact';
      button.textContent = '下载到服务器';
      button.onclick = () => startTask('remote-download', { ...origin, file: file.name });
      const actions = document.createElement('div');
      actions.className = 'remote-file-actions';
      actions.append(button);
      if ((cfg.extras.remotes || []).find(remote => remote.name === origin.name)?.type !== 'local') {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'ghost compact danger-text';
        remove.textContent = '删除';
        remove.onclick = async () => {
          if (
            await confirmDialog('删除「' + origin.name + '」中的备份「' + file.name + '」？此操作会删除该远程文件，服务器上已下载的副本保留。', {
              title: '删除远程备份',
              accept: '删除备份',
              danger: true,
            })
          ) {
            await startTask('remote-file-delete', { ...origin, file: file.name, confirmation: 'DELETE' });
          }
        };
        actions.append(remove);
      }
      row.append(filename, size, date, actions);
      box.append(row);
    }
    if (!result.remote_files.length) remoteBrowserState('该目录暂无 ZIP / 7z 备份。');
  }
}

$('remote-change-directory').onclick = () => {
  toggleRemoteDirectory($('remote-browse-form').hidden);
  if (!$('remote-browse-form').hidden) $('remote-browse-form').elements.directory.focus();
};
$('remote-refresh').onclick = () => {
  const form = $('remote-browse-form');
  if (!form.elements.directory.value.trim()) {
    toggleRemoteDirectory(true);
    form.elements.directory.focus();
    return;
  }
  form.requestSubmit();
};
$('remote-browse-form').onsubmit = async event => {
  event.preventDefault();
  remoteBrowse = formValues('remote-browse-form');
  remoteBrowse.directory = String(remoteBrowse.directory || '').trim();
  $('remote-browse-form').elements.directory.value = remoteBrowse.directory;
  remoteDirectoryLabel(remoteBrowse.directory);
  remoteBrowserState('正在读取备份文件…');
  if (await startTask('remote-list', remoteBrowse)) toggleRemoteDirectory(false);
  else remoteBrowserState('未能读取备份，请检查目录后重试。');
};

/* ---------- Restore, Upload & Remove Services ---------- */

$('restore-form').onsubmit = async event => {
  event.preventDefault();
  const values = formValues('restore-form');
  if (values.confirmation !== 'RESTORE') return notice('请输入 RESTORE 确认覆盖恢复。', true);
  if (!values.file) return notice('请选择备份文件。', true);
  if (await startTask('restore', values)) {
    clearPasswordInputs($('restore-form'));
    $('restore-form').elements.confirmation.value = '';
  }
};

function removalDescription() {
  const form = $('remove-form');
  const scope = form.elements.scope.value;
  const deleteData = form.elements.delete_data.value === 'delete';
  const scopeNames = { backup: '备份服务', core: '密码库主服务', all: '密码库与备份服务' };
  const contents = {
    backup: '本机备份文件及备份配置（含远程存储配置）',
    core: '密码库数据库、附件及主服务配置',
    all: '密码库数据库、附件、本机备份文件及所选服务配置',
  };
  return (
    '卸载' +
    scopeNames[scope] +
    '。' +
    (deleteData ? '同时永久删除' + contents[scope] + '，无法撤销。' : '保留数据和配置，可重新部署使用。') +
    (scope === 'core' ? '备份服务也会暂停，其数据保留。' : '') +
    (form.elements.remove_proxy.checked ? '同时移除面板安装的反代，会影响其所有站点。' : '') +
    '云盘内文件不会删除，网页面板保持运行。'
  );
}

$('remove-form').onsubmit = async event => {
  event.preventDefault();
  const values = formValues('remove-form');
  values.delete_data = values.delete_data === 'delete';
  if (
    !(await confirmDialog(removalDescription(), {
      title: '卸载服务',
      accept: values.delete_data ? '卸载并删除数据' : '确认卸载',
      danger: true,
    }))
  ) {
    return;
  }
  await startTask('remove-services', { ...values, confirmation: 'DELETE' });
};
$('remove-form').elements.scope.addEventListener('change', () => {
  if ($('remove-form').elements.scope.value === 'backup') $('remove-form').elements.remove_proxy.checked = false;
  renderManagedProxy();
});
$('remove-form').onchange = () => {
  $('remove-summary').textContent = removalDescription();
};
$('remove-summary').textContent = removalDescription();

$('upload-form').onsubmit = event => {
  event.preventDefault();
  const file = $('backup-upload').files[0];
  if (!file) return;
  const epoch = authEpoch;
  const xhr = new XMLHttpRequest();
  activeUploads.add(xhr);
  xhr.onloadend = () => activeUploads.delete(xhr);
  xhr.open('POST', '/api/backup/upload?name=' + encodeURIComponent(file.name));
  xhr.setRequestHeader('Content-Type', 'application/octet-stream');
  xhr.setRequestHeader('X-CSRF-Token', csrf);
  const button = $('upload-form').querySelector('button');
  button.disabled = true;
  xhr.upload.onprogress = e => {
    if (epoch !== authEpoch) return;
    $('upload-status').textContent = e.lengthComputable ? '上传 ' + Math.round((e.loaded / e.total) * 100) + '%' : '上传中…';
  };
  xhr.onload = async () => {
    if (epoch !== authEpoch) return;
    button.disabled = false;
    try {
      if (xhr.status === 401) {
        $('upload-status').textContent = '';
        expireSession();
        return;
      }
      let result = null;
      try {
        result = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        if (xhr.status === 413) {
          throw Error('上传文件超过反代大小限制（HTTP 413），请检查 Nginx/NPM 的 client_max_body_size。');
        }
        if (xhr.status === 502 || xhr.status === 504) {
          throw Error('反代网关响应超时或连接中断（HTTP ' + xhr.status + '），请检查面板服务与反代超时设置。');
        }
        throw Error('上传失败，服务器返回无效响应（HTTP ' + xhr.status + '）。');
      }
      if (xhr.status !== 200) {
        if (xhr.status === 413) {
          throw Error(result?.error || '上传文件超过反代大小限制（HTTP 413），请检查 Nginx/NPM 的 client_max_body_size。');
        }
        throw Error(result?.error || '上传失败（HTTP ' + xhr.status + '）。');
      }
      $('upload-status').textContent = '上传完成';
      $('backup-upload').value = '';
      await loadConfig();
      if (epoch !== authEpoch) return;
      $('restore-form').elements.file.value = result.file;
      $('restore-form').elements.confirmation.value = '';
      $('import-backup-dialog').close();
      $('upload-status').textContent = '';
      notice('备份已导入。可在文件列表中选择恢复。');
    } catch (e) {
      if (isSessionTransition(e)) return;
      $('upload-status').textContent = '';
      notice(e.message, true);
    }
  };
  xhr.onerror = () => {
    if (epoch !== authEpoch) return;
    button.disabled = false;
    $('upload-status').textContent = '';
    notice('上传连接中断，请重新上传。', true);
  };
  xhr.onabort = () => {
    button.disabled = false;
    $('upload-status').textContent = '';
  };
  xhr.send(file);
};

/* ---------- Original Script Feature Map (Full Edition) ---------- */

const featureMap = [
  [1, '生成主服务配置', 'vault'],
  [2, '初始化备份服务', 'backup'],
  [3, '配置远程存储', 'remote'],
  [4, '启动 / 应用主服务', 'deploy'],
  [5, '停止主服务', 'stop'],
  [6, '启动 / 应用备份', 'backup-start'],
  [7, '停止备份服务', 'backup-stop'],
  [8, '升级服务镜像', 'upgrade'],
  [9, '加密管理口令', 'vault'],
  [10, '修改主服务配置', 'vault'],
  [11, '修改备份配置', 'backup'],
  [12, '立即备份', 'backup-now'],
  [13, '访问信息与状态', 'info'],
  [14, '服务日志', 'tasks'],
  [15, '备份诊断', 'backup-diagnose'],
  [16, '恢复备份数据', 'restore'],
  [17, '环境体检', 'doctor'],
  [18, '卸载与清理', 'cleanup'],
];

if ($('feature-map')) {
  for (const [id, label, target] of featureMap) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'feature-link';
    const number = document.createElement('b');
    number.textContent = String(id).padStart(2, '0');
    button.append(number, document.createTextNode(label));
    button.onclick = () => (Object.hasOwn(PAGE_NAMES, target) ? (location.hash = target) : startTask(target));
    $('feature-map').append(button);
  }
}

/* ==========================================================================
   10. Environment Variable Editor (Category Filter + Search + Undoable Remove)
   ========================================================================== */

function renderEnvironmentEditors(catalog) {
  for (const scope of ['core', 'backup']) {
    const form = $(scope + '-env-form');
    if (!catalog?.[scope]) {
      form.querySelector('.env-selection').textContent = '读取配置目录后即可按需添加。';
      continue;
    }
    const formId = form.getAttribute('id') || '';
    if (dirty.has(formId)) continue;
    const state = { specs: new Map(catalog[scope].map(item => [item.key, item])), rows: new Map(), removed: new Set() };
    environmentEditors.set(scope, state);
    form.querySelector('.env-source').href = catalog.sources[scope].url;
    form.querySelector('.env-rows').replaceChildren();

    const categorySelect = form.querySelector('.env-category');
    if (categorySelect) {
      const previousCategory = categorySelect.value;
      const categories = [...new Set(catalog[scope].map(item => item.category).filter(Boolean))];
      categorySelect.replaceChildren(new Option('全部分类', ''));
      for (const cat of categories) categorySelect.add(new Option(cat, cat));
      if (previousCategory && categories.includes(previousCategory)) {
        categorySelect.value = previousCategory;
      }
      refreshOpenGlassSelect(categorySelect);
    }

    for (const spec of state.specs.values()) {
      if (spec.present && (spec.editable || spec.category === '未收录配置')) addEnvironmentRow(scope, spec);
    }
    envBaselines.set(scope, serializeEnvironmentState(scope));
    dirty.delete(formId);
    setFormGroupChanged(form, false);
    renderRemovedEnvChips(scope);
    updateEnvironmentPicker(scope);
  }
}

function serializeEnvironmentState(scope) {
  const state = environmentEditors.get(scope);
  if (!state) return '';
  const rows = Array.from(state.rows.entries())
    .filter(([, row]) => row.spec.editable)
    .map(([key, row]) => [key, row.input.value])
    .sort((a, b) => a[0].localeCompare(b[0]));
  const removed = [...state.removed].sort();
  return JSON.stringify({ rows, removed });
}

function environmentChanged(scope) {
  syncFormDirty(scope + '-env-form');
  renderRemovedEnvChips(scope);
  schedulePresentation();
}

function renderRemovedEnvChips(scope) {
  const form = $(scope + '-env-form');
  const state = environmentEditors.get(scope);
  const bar = form.querySelector('.env-removed-bar');
  if (!bar || !state) return;
  bar.replaceChildren();
  bar.hidden = state.removed.size === 0;
  if (!state.removed.size) return;
  const label = document.createElement('span');
  label.textContent = '以下变量将在点击“保存环境配置”后恢复默认：';
  bar.append(label);
  for (const key of state.removed) {
    const chip = document.createElement('span');
    chip.className = 'env-removed-chip';
    chip.append(document.createTextNode(key));
    const undo = document.createElement('button');
    undo.type = 'button';
    undo.textContent = '撤销';
    undo.onclick = () => {
      const spec = state.specs.get(key);
      if (spec) {
        addEnvironmentRow(scope, spec);
        updateEnvironmentPicker(scope);
        environmentChanged(scope);
      }
    };
    chip.append(undo);
    bar.append(chip);
  }
}

function updateEnvironmentPicker(scope) {
  const form = $(scope + '-env-form');
  const state = environmentEditors.get(scope);
  if (!state) return;
  const query = form.querySelector('.env-search').value.trim().toLowerCase();
  const category = form.querySelector('.env-category')?.value || '';
  const select = form.querySelector('.env-select');
  const previous = select.value;
  select.replaceChildren();
  for (const spec of state.specs.values()) {
    if (state.rows.has(spec.key)) continue;
    if (category && spec.category !== category) continue;
    if (query && ![spec.key, spec.label, spec.category, spec.location, spec.help].join(' ').toLowerCase().includes(query)) continue;
    select.add(new Option(spec.key + ' · ' + (spec.editable ? spec.label : spec.location), spec.key));
  }
  if (Array.from(select.options).some(option => option.value === previous)) select.value = previous;
  refreshOpenGlassSelect(select);
  updateEnvironmentSelection(scope);
  form.querySelector('.env-empty').hidden = state.rows.size > 0;
}

function updateEnvironmentSelection(scope) {
  const form = $(scope + '-env-form');
  const state = environmentEditors.get(scope);
  const spec = state?.specs.get(form.querySelector('.env-select').value);
  const button = form.querySelector('.env-add');
  button.disabled = !spec || (!spec.editable && !spec.page) || (spec?.location || '').startsWith('由容器');
  button.textContent = spec && !spec.editable ? '前往设置' : '添加';
  form.querySelector('.env-selection').textContent = spec
    ? spec.editable
      ? spec.help + ' 默认值：' + (spec.secret ? '请参阅官方说明' : spec.default || '由服务决定')
      : '已有专用入口：' + spec.location + '。' + spec.help
    : '没有匹配的选项；已添加的配置在下方显示。';
}

function addEnvironmentRow(scope, spec) {
  const form = $(scope + '-env-form');
  const state = environmentEditors.get(scope);
  if (!state || state.rows.has(spec.key)) return;
  const row = document.createElement('div');
  row.className = 'env-row';
  row.dataset.key = spec.key;
  const label = document.createElement('label');
  label.className = 'field';
  const heading = document.createElement('span');
  heading.textContent = spec.label === spec.key ? spec.key : spec.label + ' · ' + spec.key;
  let input;
  if (spec.type === 'bool' && !spec.secret) {
    input = document.createElement('select');
    for (const value of ['true', 'false']) input.add(new Option(value === 'true' ? '开启 · true' : '关闭 · false', value));
    input.value = (spec.value || spec.default || 'false').toLowerCase();
  } else {
    input = document.createElement('input');
    input.type = spec.secret ? 'password' : spec.type === 'number' ? 'number' : 'text';
    if (spec.secret) input.dataset.passwordField = 'true';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = spec.secret ? '' : spec.present ? spec.value : spec.default.includes('${') ? '' : spec.default;
    input.placeholder = spec.secret ? (spec.present ? '已设置 · 留空保留原值' : '填写新值，保存后隐藏') : '填写配置值';
    if (spec.type === 'number') input.step = '1';
  }
  input.setAttribute('aria-label', spec.key);
  input.disabled = !spec.editable;
  const help = document.createElement('small');
  help.textContent = !spec.editable
    ? spec.help
    : spec.overridden
    ? '此项被密码库 /admin 中的配置覆盖，请先在 /admin 中核对。'
    : spec.secret
    ? '敏感值不回显；留空保留，点击“恢复默认”并保存后移除。'
    : spec.help;
  label.append(heading, input, help);
  row.append(label);

  if (spec.editable) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'ghost compact env-remove';
    remove.textContent = spec.present ? '恢复默认' : '移除';
    remove.setAttribute('aria-label', spec.key + ' 恢复默认');
    remove.onclick = () => {
      state.rows.delete(spec.key);
      if (spec.present) state.removed.add(spec.key);
      row.remove();
      updateEnvironmentPicker(scope);
      environmentChanged(scope);
    };
    row.append(remove);
  }
  input.addEventListener('input', () => environmentChanged(scope));
  input.addEventListener('change', () => environmentChanged(scope));
  state.removed.delete(spec.key);
  state.rows.set(spec.key, { spec, input });
  form.querySelector('.env-rows').append(row);
}

for (const scope of ['core', 'backup']) {
  const form = $(scope + '-env-form');
  form.querySelector('.env-category')?.addEventListener('change', () => updateEnvironmentPicker(scope));
  form.querySelector('.env-search').addEventListener('input', () => updateEnvironmentPicker(scope));
  form.querySelector('.env-select').addEventListener('change', () => updateEnvironmentSelection(scope));
  form.querySelector('.env-add').onclick = () => {
    const state = environmentEditors.get(scope);
    const spec = state?.specs.get(form.querySelector('.env-select').value);
    if (!spec) return;
    if (!spec.editable) {
      const forms = {
        基本信息: 'core-form',
        注册与权限: 'permissions-form',
        运行与安全设置: 'advanced-form',
        官方推送: 'push-form',
        管理口令加密设置: 'token-form',
        邮件服务: 'mail-form',
        备份计划: 'backup-form',
        备份邮件通知: 'notifications-form',
        备份目标与保存目录: 'backup-target-list',
      };
      location.hash = spec.page;
      route();
      const target = $(forms[spec.location]);
      if (target) {
        revealGroup(target);
        requestAnimationFrame(() => target.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      }
      return;
    }
    addEnvironmentRow(scope, spec);
    updateEnvironmentPicker(scope);
    environmentChanged(scope);
    state.rows.get(spec.key).input.focus();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const formId = form.getAttribute('id') || '';
    if (savingForms.has(formId)) return;
    const state = environmentEditors.get(scope);
    if (!state) return;
    const values = Object.fromEntries(
      Array.from(state.rows)
        .filter(([, row]) => row.spec.editable)
        .map(([key, row]) => [key, row.input.value])
    );
    const button = form.querySelector('button[type=submit]');
    const epoch = authEpoch;
    savingForms.add(formId);
    button.disabled = true;
    try {
      const submittedEnvSig = serializeEnvironmentState(scope);
      const submittedPasswords = new Map(passwordInputs(form).map(input => [input, input.value]));
      const result = await api('config/' + scope + '-env', { values, remove: [...state.removed] });
      if (epoch !== authEpoch) return;
      if (serializeEnvironmentState(scope) === submittedEnvSig) {
        dirty.delete(formId);
        clearPasswordInputs(form);
      } else {
        for (const [input, sent] of submittedPasswords) {
          if (input.isConnected && input.value === sent) input.value = '';
        }
        resetPasswordVisibility(form);
        dirty.add(formId);
      }
      notice(result.message);
      await loadConfig();
    } catch (error) {
      if (!isSessionTransition(error)) notice(error.message, true);
    } finally {
      savingForms.delete(formId);
      if (epoch === authEpoch) {
        button.disabled =
          taskRunning || panelUpdating || !(scope === 'core' ? cfg?.configured : cfg?.backup_configured);
        renderPresentation();
      }
    }
  };
}

/* ==========================================================================
   11. Presentation State Synchronization (Debounced)
   ========================================================================== */

function hasUnsaved(scope) {
  return SCOPE_FORMS[scope].some(id => dirty.has(id));
}

function viewElement(view, selector) {
  return document.querySelector('section[data-view="' + view + '"] ' + selector);
}

function applyPresentation(bar, scope, row) {
  const configured = scope === 'core' ? cfg.configured : cfg.backup_configured;
  const pending = cfg.application?.[scope] === 'pending';
  const active = row?.State === 'running';
  const unsaved = hasUnsaved(scope);
  const action = scope === 'core' ? 'deploy' : 'backup-start';
  const applying = presentationJob?.state === 'running' && [action, scope === 'core' ? 'upgrade' : 'upgrade-backup'].includes(presentationJob.action);
  const failed = presentationJob?.state === 'failed' && [action, scope === 'core' ? 'upgrade' : 'upgrade-backup'].includes(presentationJob.action);

  let title = '';
  let description = '';
  let label = '';
  let needsToken = false;

  if (applying) {
    title = scope === 'core' ? '正在应用密码库配置' : '正在应用备份配置';
    description = '任务正在后台执行，完成后会自动更新状态。';
    label = '执行中…';
  } else if (unsaved) {
    title = '有尚未保存的修改';
    description = '先保存修改，再应用到' + (scope === 'core' ? '密码库' : '备份服务') + '。';
    label = '请先保存配置';
  } else if (!configured) {
    bar.hidden = true;
    return;
  } else if (scope === 'core' && !cfg.admin_set) {
    title = '还需设置管理口令';
    description = '基本配置已保存，请先设置并加密管理后台口令。';
    label = '设置管理口令';
    needsToken = true;
  } else if (pending) {
    title = failed ? '上次应用未成功，配置仍待应用' : '有新配置待应用';
    description = active ? '将重新创建服务容器并加载已保存配置，期间服务会短暂中断，数据保留。' : '启动服务并加载已保存的配置。';
    label = active ? '重启并应用' : '启动服务';
  } else if (environment?.unknown || !environment?.available) {
    bar.hidden = true;
    return;
  } else if (!row) {
    title = scope === 'core' ? '配置已就绪，可以部署密码库' : '备份计划已保存，尚未启用';
    description = scope === 'core' ? '将下载所需镜像并启动服务。' : '启动备份服务后，才会按计划执行备份。';
    label = '启动服务';
  } else if (!active) {
    title = scope === 'core' ? '密码库服务已停止' : '自动备份已暂停';
    description = '配置和数据仍保留，可以在需要时重新启动。';
    label = '启动服务';
  } else {
    bar.hidden = true;
    return;
  }

  setHidden(bar, false);
  setText(bar.querySelector('strong'), title);
  setText(bar.querySelector('p'), description);
  const button = bar.dataset.actionButton ? $(bar.dataset.actionButton) : bar.querySelector('button');
  setText(button, label);

  if (scope === 'backup' && (!cfg.configured || !cfg.admin_set)) {
    setText(bar.querySelector('strong'), '请先完成主服务配置');
    setText(bar.querySelector('p'), '备份依赖密码库。请先保存主服务配置并设置管理口令。');
    setText(button, '配置主服务');
    button.dataset.navRepurposed = 'true';
    setDisabled(button, false);
    if (button.title) button.title = '';
    button.onclick = () => {
      location.hash = 'vault';
    };
    return;
  }
  delete button.dataset.navRepurposed;
  if (
    scope === 'backup' &&
    !active &&
    !environment?.unknown &&
    environment?.available &&
    !environment.containers.some(item => item.Names === 'vaultwarden' && item.State === 'running')
  ) {
    setText(bar.querySelector('p'), '启用备份时将先启动密码库主服务，再启动备份服务。');
  }
  const btnDisabled = taskRunning || unsaved || (!needsToken && (!environment?.available || environment?.unknown));
  setDisabled(button, btnDisabled);
  const nextTitle = btnDisabled
    ? unsaved
      ? '请先保存修改'
      : taskRunning
      ? '已有任务正在执行'
      : '请先确认 Docker 和服务状态'
    : '';
  if (button.title !== nextTitle) button.title = nextTitle;
  button.onclick = needsToken
    ? () => {
        revealGroup($('token-form'));
        requestAnimationFrame(() => $('token-form').elements.password.focus());
      }
    : () => startTask(action);
}

function renderPresentation() {
  const pushEnabled = $('push-form').elements.enabled.checked;
  setHidden($('push-credentials'), !pushEnabled);
  setAttr($('push-form').elements.enabled, 'aria-expanded', String(pushEnabled));
  for (const el of $('push-credentials').querySelectorAll('input,select,textarea')) setDisabled(el, !pushEnabled);

  const zipEnabled = $('backup-form').elements.ZIP_ENABLE.checked;
  setHidden($('backup-zip-fields'), !zipEnabled);
  setHidden($('backup-password-field'), !zipEnabled);
  setAttr($('backup-form').elements.ZIP_ENABLE, 'aria-expanded', String(zipEnabled));
  for (const el of $('backup-zip-fields').querySelectorAll('input,select,textarea')) setDisabled(el, !zipEnabled);

  const notifyEnabled = $('notifications-form').elements.MAIL_SMTP_ENABLE.checked;
  setHidden($('notifications-fields'), !notifyEnabled);
  setAttr($('notifications-form').elements.MAIL_SMTP_ENABLE, 'aria-expanded', String(notifyEnabled));
  for (const el of $('notifications-fields').querySelectorAll('input,select,textarea')) setDisabled(el, !notifyEnabled);

  const storageTypeEl = $('storage-type');
  const storageTypeDisabled =
    taskRunning || panelUpdating || !!wizardId || !!$('preset-form').elements.original_name.value || !!wizardEditingName;
  setDisabled(storageTypeEl, storageTypeDisabled);
  if (storageTypeDisabled && activeGlassSelect === storageTypeEl) closeGlassSelect();
  setDisabled($('storage-profile-name'), taskRunning || panelUpdating || !!wizardId);
  setHidden($('cancel-storage-wizard'), !storageWizardRunning() && !wizardId);
  for (const control of $('wizard-start-form').querySelectorAll('input,select,button')) {
    setDisabled(control, taskRunning || panelUpdating || !!wizardId);
  }
  setDisabled($('cancel-storage-wizard'), panelUpdating);
  for (const control of $('wizard-question-form').querySelectorAll('input,select,button')) {
    setDisabled(control, taskRunning || panelUpdating || (control.id === 'wizard-answer' && control.dataset.fixed === 'true'));
  }

  const targetSubmit = $('target-editor-form')?.querySelector('button[type=submit]');
  setDisabled(targetSubmit, taskRunning || panelUpdating || taskStarting);

  setDisabled($('core-form')?.querySelector('button[type=submit]'), savingForms.has('core-form') || taskRunning || panelUpdating);
  for (const formId of ['mail-form', 'advanced-form', 'push-form']) {
    const formSubmit = $(formId)?.querySelector('button[type=submit]');
    setDisabled(formSubmit, savingForms.has(formId) || taskRunning || panelUpdating || !cfg?.configured);
  }
  setDisabled(
    $('notifications-form')?.querySelector('button[type=submit]'),
    savingForms.has('notifications-form') || taskRunning || panelUpdating || !cfg?.backup_configured
  );

  if (!cfg || !environment) return;

  syncTargetServiceHint(cfg.extras);

  $('permissions-form').querySelector('button[type=submit]').disabled =
    savingForms.has('permissions-form') || taskRunning || !cfg.configured || panelUpdating;
  $('permissions-form').querySelector('.form-footer>span').textContent = cfg.configured
    ? '独立保存权限设置，应用主服务配置后生效。'
    : '请先保存基本信息，再保存注册与权限。';
  for (const scope of ['core', 'backup']) {
    $(scope + '-env-form').querySelector('button[type=submit]').disabled =
      savingForms.has(scope + '-env-form') ||
      taskRunning ||
      panelUpdating ||
      !(scope === 'core' ? cfg.configured : cfg.backup_configured);
  }
  if ($('mail-test-btn')) {
    $('mail-test-btn').disabled = taskRunning || panelUpdating || !cfg.backup_configured || cfg.extras?.notifications?.MAIL_SMTP_ENABLE !== 'true';
  }

  renderTokenForm();
  renderExternalProxyGuide();

  const core = environment.containers.find(row => row.Names === 'vaultwarden');
  const backup = environment.containers.find(row => row.Names === 'vaultwarden-backup');
  const active = core?.State === 'running';
  const backupActive = backup?.State === 'running';
  const ready = cfg.configured && cfg.admin_set;

  const setup = viewElement('overview', '.setup-card');
  setup.hidden = !!(!environment.available || environment.unknown || (core && ready));
  if (!setup.hidden) {
    const heading = $('setup-heading');
    const description = setup.querySelector('.setup-copy>p');
    const link = setup.querySelector('a.primary');
    const pill = setup.querySelector('.pill');
    pill.textContent = core ? '部署配置' : '下一步';
    if (!cfg.configured) {
      heading.textContent = core ? '检测到已有密码库，请先确认配置' : '先填写密码库的基本信息';
      description.textContent = core ? '服务已经存在，请确认部署目录与访问方式，再继续管理。' : '填写域名与访问方式，保存后继续设置管理口令。';
      link.textContent = '填写基本信息 →';
    } else if (!cfg.admin_set) {
      heading.textContent = '基本配置已保存，接着设置管理口令';
      description.textContent = '管理口令用于保护密码库的 /admin 后台。';
      link.textContent = '设置管理口令 →';
    } else {
      heading.textContent = '配置已就绪，可以部署密码库';
      description.textContent = '启动后即可通过已配置的地址访问。';
      link.textContent = '前往部署 →';
    }
    link.onclick = () => {
      if (cfg.configured && !cfg.admin_set) revealGroup($('token-form'));
    };
  }

  const corePending = cfg.application?.core === 'pending';
  const backupPending = cfg.application?.backup === 'pending';
  $('pending-overview').hidden = !corePending && !backupPending;
  $('pending-overview-detail').textContent =
    [corePending ? '密码库设置' : '', backupPending ? '备份设置' : ''].filter(Boolean).join('、') + '已保存，需要应用后由服务加载。';
  document.querySelectorAll('[data-pending-scope]').forEach(link => {
    link.hidden = link.dataset.pendingScope === 'core' ? !corePending : !backupPending;
  });

  for (const bar of document.querySelectorAll('[data-apply-scope]')) {
    applyPresentation(bar, bar.dataset.applyScope, bar.dataset.applyScope === 'core' ? core : backup);
  }

  const docker = $('docker-help');
  docker.hidden = environment.available || environment.unknown;
  docker.querySelector('button').hidden = environment.docker_installed !== false;
  if (!docker.hidden) {
    docker.querySelector('strong').textContent = environment.docker_installed === false ? '服务器尚未安装 Docker' : '暂时无法连接 Docker';
    docker.querySelector('p').textContent =
      environment.docker_installed === false
        ? '安装 Docker 后即可继续部署密码库。'
        : 'Docker 已存在，请检查服务是否启动、访问权限或稍后刷新，无需重复安装。';
  }

  if (!cfg.files.length) {
    setText(
      $('latest-detail'),
      backupActive
        ? '备份服务运行中；本机暂无归档，可查看远程目标'
        : cfg.backup_configured
        ? '备份计划已保存；本机暂无归档'
        : '配置备份计划后可创建第一份归档'
    );
    const empty = $('backup-files').querySelector('.empty');
    if (empty) {
      const hasRemoteTarget = (cfg.extras?.targets || []).some(
        target => target.enabled !== false && (cfg.extras.remotes || []).find(remote => remote.name === target.name)?.type !== 'local'
      );
      const message = backupActive
        ? hasRemoteTarget
          ? '本页仅显示本机文件。远程备份请到“远程存储”点击“浏览备份”；需要同时保留本机副本，请启用本地备份目标。'
          : '启用本地备份目标后，备份文件会在这里显示。'
        : !cfg.backup_configured
        ? '先保存备份计划，再启用备份服务。'
        : backup
        ? '备份服务已暂停，可重新启用或从远程存储下载备份。'
        : '备份计划已保存，启用备份服务后可创建第一份归档。';
      if (empty.dataset.emptySig !== message) {
        empty.dataset.emptySig = message;
        const strong = document.createElement('strong');
        strong.textContent = '本机暂无备份归档';
        empty.replaceChildren(strong, document.createTextNode(message));
      }
    }
  }

  setText(
    viewElement('vault', '.page-title>.muted'),
    !cfg.configured
      ? '填写基本信息、设置管理口令后即可部署。'
      : !cfg.admin_set
      ? '基本配置已保存，还需设置管理口令。'
      : corePending
      ? '有已保存的配置等待应用。'
      : core
      ? '管理域名、访问权限和运行参数；修改后保存并应用。'
      : '配置已就绪，可以部署或重新启动密码库。'
  );

  const smtp = !!cfg.core.SMTP_HOST;
  setText(viewElement('mail', '.page-title h1'), smtp ? '邮件服务' : '连接邮件服务');
  setText(
    viewElement('mail', '.page-title>.muted'),
    smtp
      ? '已填写 SMTP 配置，可在下方修改。是否能实际投递取决于邮箱服务商设置。'
      : '填写邮箱服务商提供的 SMTP 信息，用于邀请、邮箱验证和密码提示。'
  );
  setText(
    viewElement('mail', '.form-footer>span'),
    !cfg.configured
      ? '请先保存主服务基本信息，再保存邮件设置。'
      : dirty.has('mail-form')
      ? '修改尚未保存'
      : corePending
      ? '已保存，等待应用到密码库'
      : smtp
      ? '修改设置后保存，再应用到密码库'
      : '填写后保存，邮件配置由密码库服务加载'
  );

  const backupGroup = $('backup-form').querySelector('.config-group .card-heading p');
  if (backupGroup) {
    setText(
      backupGroup,
      cfg.backup_configured
        ? '管理备份频率、保留策略与加密密码；已有远程目标保持不变。'
        : '新建备份计划默认保存到本机，也可以添加远程目标。'
    );
  }
  setText(
    $('backup-form').querySelector('.form-footer>span'),
    dirty.has('backup-form')
      ? '修改尚未保存'
      : backupPending
      ? '计划已保存，等待应用到备份服务'
      : cfg.backup_configured
      ? '修改计划后保存，再应用备份配置'
      : '先填写备份计划与加密密码'
  );

  for (const button of document.querySelectorAll('[data-task="backup-start"]')) {
    if (!button.closest('[data-apply-scope]') && (button.id !== 'backup-service-start' || document.querySelector('[data-apply-scope=backup]').hidden)) {
      button.textContent = backupActive ? '重启并应用' : '启动服务';
    }
  }

  const stateUnknown = !environment.available || environment.unknown;
  $('core-service-status').textContent = stateUnknown ? '状态未知' : active ? '运行中' : core ? '已停止' : cfg.configured ? '待启用' : '未配置';
  $('core-service-status').classList.toggle('is-running', !!active && !stateUnknown);
  $('core-service-description').textContent = stateUnknown
    ? '暂时无法确认服务状态，请刷新后重试。'
    : active
    ? '配置修改后保存，再应用到服务。'
    : core
    ? '服务已停止，配置与数据保留。'
    : cfg.configured
    ? '完成配置后即可启用服务。'
    : '先填写并保存下方配置，再启用服务。';

  const coreStart = $('core-service-start');
  if (viewElement('vault', '[data-apply-scope]').hidden) {
    setText(coreStart, active ? '重启并应用' : '启动服务');
    setDisabled(coreStart, taskRunning || stateUnknown || !ready || hasUnsaved('core'));
    coreStart.onclick = () => startTask('deploy');
  }
  const upgradeDisabled = taskRunning || panelUpdating || stateUnknown || !core || !ready;
  for (const btn of document.querySelectorAll('[data-task="upgrade"]')) {
    setDisabled(btn, upgradeDisabled);
  }

  const prerequisite = !cfg.configured || !cfg.admin_set;
  $('backup-prerequisite').hidden = !prerequisite;
  $('backup-prerequisite').querySelector('span').textContent = !cfg.configured
    ? '请先保存主服务配置，再设置备份计划。'
    : '主服务尚未设置管理口令，完成后才能启用备份。';
  $('backup-form').querySelector('button[type=submit]').disabled =
    savingForms.has('backup-form') || taskRunning || panelUpdating || !cfg.configured;
  $('new-backup-target').disabled = taskRunning || panelUpdating || !cfg.backup_configured;
  document.querySelectorAll('[data-target-control]').forEach(button => (button.disabled = taskRunning || panelUpdating));

  const presetForm = $('preset-form');
  if (presetForm) {
    const presetSubmit = presetForm.querySelector('button[type=submit]');
    if (presetSubmit) presetSubmit.disabled = taskRunning || panelUpdating;
    const presetTip = presetForm.elements.set_target.closest('.toggle').querySelector('small');
    if (presetTip) {
      presetTip.textContent = !cfg?.backup_configured
        ? '备份计划尚未保存；保存配置后可在备份设置中添加目标。'
        : '保存后加入备份目标，保留其他目标。';
    }
  }

  $('backup-service-status').textContent = stateUnknown ? '状态未知' : backupActive ? '运行中' : backup ? '已暂停' : cfg.backup_configured ? '待启用' : '未配置';
  $('backup-service-status').classList.toggle('is-running', !!backupActive && !stateUnknown);
  $('backup-service-description').textContent = stateUnknown
    ? '暂时无法确认服务状态，请刷新后重试。'
    : backupActive
    ? '按已保存的计划自动备份，也可以在「备份目标」立即创建一份。'
    : backup
    ? '自动备份已暂停，已有配置和备份文件保留。'
    : cfg.backup_configured
    ? '备份计划已保存，启用后开始自动执行。'
    : '先填写并保存下方备份计划，再启用服务。';

  const backupStart = $('backup-service-start');
  setHidden(backupStart, false);
  if (document.querySelector('[data-apply-scope=backup]').hidden) {
    delete backupStart.dataset.navRepurposed;
    setDisabled(backupStart, taskRunning || stateUnknown || prerequisite || !cfg.backup_configured || hasUnsaved('backup'));
    backupStart.onclick = () => startTask('backup-start');
  }
  setClassName(backupStart, backupActive ? 'secondary' : 'primary');

  $('backup-service').querySelector('[data-task="upgrade-backup"]').disabled = taskRunning || stateUnknown || !backup;

  for (const button of document.querySelectorAll('[data-task="backup-stop"]')) {
    button.disabled = taskRunning || !backupActive;
    button.title = backupActive ? '暂停计划任务，保留备份文件' : '备份服务当前未运行';
  }
  for (const button of document.querySelectorAll('[data-task="backup-now"]')) {
    button.disabled = taskRunning || !backupActive;
    button.title = backupActive ? '立即向所有已启用的备份目标执行一次备份' : '请先启动备份服务';
    const caption = button.querySelector('small');
    if (caption) caption.textContent = backupActive ? '立即生成一份加密备份' : '启动备份服务后可手动执行';
  }
  for (const button of document.querySelectorAll('[data-task="stop"]')) {
    button.disabled = taskRunning || !active;
  }

  document.querySelectorAll('[data-uninstall]').forEach(button => {
    button.disabled = taskRunning || panelUpdating || (button.dataset.uninstall === 'core' ? !cfg.configured : !cfg.backup_configured);
  });

  renderPanelDomain();

  for (const button of document.querySelectorAll('.action-card[data-task="deploy"]')) {
    button.querySelector('strong').textContent = active ? '应用密码库配置' : core ? '启动密码库' : '部署密码库';
    button.querySelector('small').textContent = corePending
      ? '有已保存的修改等待加载'
      : active
      ? '服务运行中，可按需重新应用'
      : core
      ? '使用现有配置重新启动'
      : cfg.configured
      ? '使用已保存的配置部署'
      : '先完成密码库配置';
  }

  if (cfg.backup_configured && !(cfg.extras?.targets || []).some(row => row.enabled !== false)) {
    setText($('backup-service-description'), '所有备份目标已停用，请先在“备份目标”页面启用一个。');
    for (const button of document.querySelectorAll('[data-task="backup-start"],[data-task="backup-now"]')) {
      if (button.dataset.navRepurposed === 'true') continue;
      setDisabled(button, true);
      if (button.title !== '请先在备份目标页面启用一个目标') button.title = '请先在备份目标页面启用一个目标';
    }
  }

  updateGroupSummaries();
  syncOverviewAppleVisuals();
  if (panelUpdating) {
    document.querySelectorAll('[data-task]').forEach(button => {
      if (button.dataset.navRepurposed === 'true') return;
      setDisabled(button, true);
    });
  }
  if (presentationJob?.state === 'running') {
    $('task-description').textContent = ['deploy', 'upgrade', 'upgrade-backup', 'install-docker'].includes(presentationJob.action)
      ? '正在准备并应用服务，镜像下载可能需要几分钟。'
      : '任务正在服务器后台执行，完成后会自动刷新结果。';
  }
}

function schedulePresentation() {
  if (presentationFrame) return;
  presentationFrame = requestAnimationFrame(() => {
    presentationFrame = 0;
    renderPresentation();
  });
}

/* ==========================================================================
   12. Panel Self-Update Popover
   ========================================================================== */

function upgradeMarker() {
  try {
    const value = JSON.parse(sessionStorage.getItem('vwp-upgrade') || 'null');
    if (value && /^[a-f0-9]{64}$/.test(value.build) && Date.now() - value.started < 900000) return value;
    sessionStorage.removeItem('vwp-upgrade');
  } catch {}
  return null;
}

function rememberUpgrade(build, version) {
  try {
    sessionStorage.setItem('vwp-upgrade', JSON.stringify({ build, version, started: Date.now() }));
  } catch {}
}

function forgetUpgrade() {
  try {
    sessionStorage.removeItem('vwp-upgrade');
  } catch {}
}

function paintPanelUpdate(info) {
  clearTimeout(updateWatch);
  panelUpdateInfo = info;
  const installed = info.installed || {};
  const latest = info.latest;
  const marker = upgradeMarker();
  if (marker && info.progress?.state === 'failed') {
    forgetUpgrade();
    notice(info.progress.error || '面板升级失败，请查看详情。', true, {
      detail: true,
      onDetail: () => {
        if (window.matchMedia('(max-width: 840px)').matches) setMobileNav(true);
        setVersionPopover(true);
      },
    });
  } else if (marker && installed.build_id === marker.build) {
    forgetUpgrade();
    notice('面板已升级到 v' + (installed.version || marker.version || '最新版本'));
  } else if (marker) {
    upgradeTargetBuild = marker.build;
  }

  $('panel-version').textContent = installed.version || '未知版本';
  $('check-updates').title = '当前构建 ' + (installed.build_id || '未记录').slice(0, 8) + ' · 点击检查更新';
  if (!loadedPanelBuild && /^[a-f0-9]{64}$/.test(installed.build_id || '')) loadedPanelBuild = installed.build_id;
  if (info.progress?.state === 'failed' || installed.build_id === upgradeTargetBuild) upgradeTargetBuild = '';
  panelUpdating = info.progress?.state === 'upgrading' || !!upgradeTargetBuild;
  $('panel-update').className = 'panel-update';
  $('update-dot').hidden = !info.available;
  $('upgrade-panel').hidden = !info.available || panelUpdating;
  $('upgrade-panel').disabled = taskRunning || consoleRunning || panelUpdating;
  $('upgrade-panel').title = taskRunning || consoleRunning ? '请先完成当前任务或结束高级控制台' : '';

  if (panelUpdating) {
    $('update-message').textContent = '面板升级中，完成后将自动刷新。';
  } else if (info.progress?.state === 'failed') {
    $('panel-update').classList.add('error');
    $('update-message').textContent = info.progress.error || '升级失败，请重试。';
  } else if (info.error) {
    $('panel-update').classList.add('error');
    $('update-message').textContent = info.error;
  } else if (info.available && latest) {
    $('panel-update').classList.add('available');
    $('update-message').textContent = '可升级到 ' + latest.version + ' · 构建 ' + latest.build_id.slice(0, 8);
  } else {
    $('update-message').textContent = '已是最新构建 · 点击版本号可重新检查';
  }

  if (panelUpdating) {
    clearTimeout(updateWatch);
    updateWatch = setTimeout(() => checkPanelUpdates(false), 3000);
  }
  lastPanelUpdateSig = JSON.stringify([info, upgradeTargetBuild, !!upgradeMarker()]);
  syncVersionPopover();
  renderPresentation();
}

async function checkPanelUpdates(force = false) {
  if (!csrf || checkingUpdates) return;
  const epoch = authEpoch;
  const parentSignal = authController.signal;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  parentSignal.addEventListener('abort', cancel, { once: true });
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 20000);
  const hadError = !!updateCheckError;
  const visibleCheck = force || versionPopoverOpen || hadError;
  checkingUpdates = true;
  updateCheckError = '';
  if (visibleCheck) syncVersionPopover();
  let updated = false;
  try {
    let response = await sessionRequest('/api/updates' + (force ? '?force=1' : ''), {
      credentials: 'same-origin',
      signal: controller.signal,
    });
    if (epoch !== authEpoch) throw sessionChanged();
    if (response.status === 401) {
      if (panelUpdating) {
        location.reload();
        return;
      }
      const valid = await verifyCurrentSession(epoch);
      if (epoch !== authEpoch) throw sessionChanged();
      if (!valid) {
        expireSession();
        return;
      }
      response = await sessionRequest('/api/updates' + (force ? '?force=1' : ''), {
        credentials: 'same-origin',
        signal: controller.signal,
      });
      if (epoch !== authEpoch) throw sessionChanged();
      if (response.status === 401) throw Error('更新检查暂不可用，请稍后重试。');
    }
    const info = await response.json();
    if (epoch !== authEpoch) throw sessionChanged();
    if (!response.ok || !info.installed || typeof info.available !== 'boolean') {
      throw Error(info.error || '暂时无法检查更新');
    }
    if (
      loadedPanelBuild &&
      /^[a-f0-9]{64}$/.test(info.installed.build_id || '') &&
      info.installed.build_id !== loadedPanelBuild &&
      info.progress?.state !== 'failed'
    ) {
      if (!panelReloadPending) {
        panelReloadPending = true;
        clearTimeout(updateWatch);
        rememberUpgrade(info.installed.build_id, info.installed.version);
        location.reload();
      }
      return;
    }
    const nextSig = JSON.stringify([info, upgradeTargetBuild, !!upgradeMarker()]);
    if (!force && !hadError && panelUpdateInfo && nextSig === lastPanelUpdateSig) {
      if (panelUpdating) {
        clearTimeout(updateWatch);
        updateWatch = setTimeout(() => checkPanelUpdates(false), 3000);
      }
      return;
    }
    updated = true;
    paintPanelUpdate(info);
  } catch (error) {
    if (isSessionTransition(error) || epoch !== authEpoch) return;
    lastPanelUpdateSig = '';
    updated = true;
    updateCheckError = timedOut ? '检查超时，请点击右上角刷新重试。' : '连接失败，请点击右上角刷新重试。';
    setClassName($('panel-update'), 'panel-update error');
    setText($('update-message'), panelUpdating ? '面板暂时离线，正在等待重新连接…' : '检查失败，点击版本号重试');
    setHidden($('upgrade-panel'), true);
    if (panelUpdating) {
      clearTimeout(updateWatch);
      updateWatch = setTimeout(() => checkPanelUpdates(false), 3000);
    }
  } finally {
    clearTimeout(timeout);
    parentSignal.removeEventListener('abort', cancel);
    if (epoch === authEpoch) {
      checkingUpdates = false;
      if (visibleCheck || updated || versionPopoverOpen) syncVersionPopover();
    }
  }
}

function positionVersionPopover() {
  if (!versionPopoverOpen) return;
  const popup = $('panel-update');
  const anchor = $('check-updates').getBoundingClientRect();
  const box = popup.getBoundingClientRect();
  const left = Math.max(16, Math.min(anchor.left, innerWidth - box.width - 16));
  let top = anchor.top - box.height - 10;
  if (top < 16) top = anchor.bottom + 10;
  top = Math.max(16, Math.min(top, innerHeight - box.height - 16));
  const host = popup.closest('aside');
  const hostStyle = host ? getComputedStyle(host) : null;
  const hostClipsFixed =
    hostStyle &&
    ((hostStyle.backdropFilter && hostStyle.backdropFilter !== 'none') ||
      (hostStyle.webkitBackdropFilter && hostStyle.webkitBackdropFilter !== 'none') ||
      (hostStyle.transform && hostStyle.transform !== 'none'));
  const origin = hostClipsFixed ? host.getBoundingClientRect() : { left: 0, top: 0 };
  popup.style.left = left - origin.left + 'px';
  popup.style.top = top - origin.top + 'px';
}

function setVersionPopover(open, focusBack = false) {
  versionPopoverOpen = open;
  $('version-menu').open = open;
  document.body.classList.toggle('version-popover-open', open);
  if (open) {
    syncVersionPopover();
    requestAnimationFrame(positionVersionPopover);
  } else if (focusBack) {
    $('check-updates').focus({ preventScroll: true });
  }
}

function syncVersionPopover() {
  const info = panelUpdateInfo;
  const latest = info?.latest;
  const failed = info?.progress?.state === 'failed' && info?.available;
  const error = updateCheckError || info?.error;
  setText($('popover-current'), 'v' + (info?.installed?.version || $('panel-version').textContent));
  setText($('popover-latest'), checkingUpdates ? '检查中…' : latest && !error ? 'v' + latest.version : error ? '暂不可用' : '等待检查');
  setDisabled($('refresh-updates'), checkingUpdates || panelUpdating);
  $('refresh-updates').classList.toggle('is-checking', checkingUpdates);
  setAttr($('refresh-updates'), 'aria-busy', String(checkingUpdates));
  const available = !!(info?.available && !error);
  $('check-updates').classList.toggle('has-update', available);
  $('panel-update').classList.toggle('error', !panelUpdating && !checkingUpdates && !!(error || failed));
  $('panel-update').classList.toggle('available', !panelUpdating && !checkingUpdates && available && !failed);
  setText(
    $('popover-status-title'),
    panelUpdating
      ? '正在更新面板'
      : checkingUpdates
      ? '正在检查更新'
      : failed
      ? '上次更新未完成'
      : error
      ? '暂时无法检查更新'
      : available
      ? '有新版本可用！'
      : info
      ? '已是最新版本'
      : '检查面板更新'
  );

  if (panelUpdating) setText($('update-message'), '更新完成后自动刷新并回到面板，密码库服务保持运行。');
  else if (failed) setText($('update-message'), info.progress.error || '可重新检查后重试。');
  else if (checkingUpdates) setText($('update-message'), '正在获取最新版本信息，请稍候。');
  else if (error) setText($('update-message'), error);
  else if (!panelUpdating && !error && latest) {
    setText(
      $('update-message'),
      available
        ? latest.version === info.installed.version
          ? '包含新的修复，可立即更新。'
          : 'v' + latest.version
        : '当前面板无需更新。'
    );
  }
  setHidden($('upgrade-panel'), !available || panelUpdating);
  setText($('upgrade-panel'), panelUpdating ? '正在更新…' : '↓ 立即更新');
  setDisabled($('upgrade-panel'), checkingUpdates || panelUpdating || taskRunning || consoleRunning);
  setHidden($('cancel-storage-for-update'), !available || !storageWizardRunning() || panelUpdating);
  if (storageWizardRunning() && available) setText($('update-message'), '存储配置正在执行，结束配置后即可更新。');
  if (versionPopoverOpen) requestAnimationFrame(positionVersionPopover);
}

$('version-menu').addEventListener('toggle', () => {
  const open = $('version-menu').open;
  if (open === versionPopoverOpen) return;
  setVersionPopover(open);
  if (open && !panelUpdating) checkPanelUpdates(true);
});
$('refresh-updates').onclick = () => checkPanelUpdates(true);
document.addEventListener('click', event => {
  if (versionPopoverOpen && !$('panel-update').contains(event.target) && !$('check-updates').contains(event.target)) {
    setVersionPopover(false);
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && versionPopoverOpen && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    setVersionPopover(false, true);
  }
});
addEventListener('resize', positionVersionPopover);
addEventListener('scroll', positionVersionPopover, { capture: true, passive: true });

$('upgrade-panel').onclick = async () => {
  if (!panelUpdateInfo?.available || !panelUpdateInfo.latest || checkingUpdates || panelUpdating) return;
  if (taskRunning || consoleRunning) return notice('请先完成当前任务或结束高级控制台。', true);
  const hasInput =
    dirty.size ||
    [
      ...passwordInputs($('workspace')),
      ...Array.from(document.querySelectorAll('dialog.workspace-dialog')).flatMap(dialog => passwordInputs(dialog)),
    ].some(input => !input.readOnly && input.value);
  const message =
    (hasInput ? '页面还有未保存输入，重启后将丢失。\n' : '') +
    '确认升级管理面板？升级会重启面板，完成后将自动重新连接；密码库与备份容器保持运行。';
  setVersionPopover(false);
  if (!(await confirmDialog(message, { title: '更新管理面板', accept: '立即更新' }))) return;
  if (panelUpdating || taskRunning || consoleRunning || authPhase !== 'authenticated') return;
  $('upgrade-panel').disabled = true;
  try {
    const targetBuild = panelUpdateInfo.latest.build_id;
    const progress = await api('updates/start', { build_id: targetBuild, confirmed: true });
    upgradeTargetBuild = targetBuild;
    rememberUpgrade(targetBuild, panelUpdateInfo.latest.version);
    notice('面板正在升级，完成后将自动刷新…', false, { kind: 'loading' });
    paintPanelUpdate({ ...panelUpdateInfo, progress });
  } catch (error) {
    if (isSessionTransition(error)) return;
    notice(error.message, true);
    $('upgrade-panel').disabled = false;
  }
};

/* ==========================================================================
   13. Initialization & Event Delegation
   ========================================================================== */

applyPanelTheme(readSavedPanelTheme(), { persist: false, notify: false });
initSpecularGlassGlare();
initGlassSelectPopovers();

document.querySelector('.theme-grid')?.addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  const choices = Array.from(event.currentTarget.querySelectorAll('[data-theme-choice]'));
  const idx = choices.indexOf(document.activeElement);
  if (idx < 0 || choices.length < 2) return;
  event.preventDefault();
  const nextBtn = choices[(idx + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1) + choices.length) % choices.length];
  nextBtn.focus();
  applyPanelTheme(nextBtn.dataset.themeChoice, { persist: true, notify: true });
});

document.querySelectorAll('input[type="password"]').forEach(input => {
  input.dataset.passwordField = 'true';
});
setupGroups();
mountWorkspaceDialogs();
route();

document.addEventListener('input', event => {
  if (event.target.matches('.env-search,.env-select,.env-category,#terminal-input,#action-dialog-input,#password,#backup-cron-preset')) return;
  const form = event.target.closest('form');
  const formId = form?.getAttribute('id') || '';
  if (formId) {
    syncFormDirty(formId);
  } else {
    const group = event.target.closest('.config-group');
    if (group) group.dataset.changed = 'true';
  }
  schedulePresentation();
});

document.addEventListener('change', event => {
  if (event.target.matches('.env-search,.env-select,.env-category,#terminal-input,#action-dialog-input,#password,#log-service,#live-logs')) {
    return;
  }
  renderPresentation();
});

document.addEventListener(
  'submit',
  event => {
    lastSubmittedForm = event.target;
    updateGroupSummaries();
  },
  true
);

document.addEventListener('invalid', event => revealGroup(event.target), true);

document.addEventListener(
  'reset',
  event => {
    const target = event.target;
    const resetFormId = target instanceof HTMLFormElement ? target.getAttribute('id') || '' : '';
    if (resetFormId) dirty.delete(resetFormId);
    const group = target.querySelector?.('.config-group') || target.closest?.('.config-group');
    if (group) group.dataset.changed = 'false';
    if (target instanceof Element) resetPasswordVisibility(target);
    setTimeout(updateGroupSummaries, 0);
  },
  true
);

setInterval(() => {
  if (csrf && !panelUpdating) checkPanelUpdates(false);
}, 60000);

restoreSession();
