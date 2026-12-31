const { app, BrowserWindow, WebContentsView, shell, Menu, ipcMain, session, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const crypto = require('crypto');

let mainWindow = null;

// Read / persist window state
function getWindowStateFile() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowState() {
  try {
    const file = getWindowStateFile();
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch (_) { }
  return { width: 1480, height: 940 };
}

function saveWindowState() {
  if (!mainWindow) return;
  try {
    const bounds = mainWindow.getBounds();
    fs.writeFileSync(getWindowStateFile(), JSON.stringify(bounds), 'utf8');
  } catch (_) { }
}

// Check if a local port is responding
function checkPort(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://localhost:${port}`, (res) => {
      resolve(res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(600, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function resolveAppUrl() {
  // 1. Check custom PORT from env
  if (process.env.APP_PORT && (await checkPort(Number(process.env.APP_PORT)))) {
    return `http://localhost:${process.env.APP_PORT}`;
  }
  // 2. Check default docker / vite port 5174
  if (await checkPort(5174)) {
    return 'http://localhost:5174';
  }
  // 3. Check fallback port 5173
  if (await checkPort(5173)) {
    return 'http://localhost:5173';
  }
  // 4. Fallback to 5174 anyway
  return 'http://localhost:5174';
}

function createMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
        {
          label: app.name,
          submenu: [
            { role: 'about' },
            { type: 'separator' },
            { role: 'services' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        },
      ]
      : []),
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [{ type: 'separator' }, { role: 'front' }, { type: 'separator' }, { role: 'window' }]
          : [{ role: 'close' }]),
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

async function createWindow() {
  const state = loadWindowState();
  const iconPath = path.join(__dirname, 'icon.png');

  mainWindow = new BrowserWindow({
    width: state.width || 1480,
    height: state.height || 940,
    x: state.x,
    y: state.y,
    minWidth: 1040,
    minHeight: 680,
    title: 'Bave',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#0b0f17',
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      webviewTag: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  createMenu();

  // Load URL
  const targetUrl = await resolveAppUrl();
  console.log('[ELECTRON] Loading app from:', targetUrl);
  mainWindow.loadURL(targetUrl);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('close', saveWindowState);
  mainWindow.on('closed', () => {
    try { ipcMain.emit('insite-fb:internal-cleanup'); } catch (_) { }
    mainWindow = null;
  });

  // Open external links (e.g. Facebook URLs, external sites) in system browser,
  // except the built-in Facebook Login window which opens as an in-app BrowserWindow
  const lastExternalOpenByUrl = new Map();
  mainWindow.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url.startsWith('http://localhost') || url.startsWith('http://127.0.0.1')) {
      return { action: 'allow' };
    }
    if (frameName === 'FacebookExternalLogin' || url.includes('facebook.com/login')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1020,
          height: 800,
          title: 'Facebook Login — Bave',
          backgroundColor: '#0b0f17',
          autoHideMenuBar: true,
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            partition: 'persist:facebook-login',
          },
        },
      };
    }
    if (/^https?:\/\//i.test(String(url || ''))) {
      const now = Date.now();
      const key = String(url).split('#')[0];
      const prevTs = Number(lastExternalOpenByUrl.get(key) || 0);
      if (now - prevTs > 4000) {
        lastExternalOpenByUrl.set(key, now);
        console.log('[ELECTRON] Opening external URL via shell.openExternal:', key);
        shell.openExternal(url);
      } else {
        console.warn('[ELECTRON] Suppressed rapid repeat shell.openExternal:', key);
      }
    }
    return { action: 'deny' };
  });

  // Watch the built-in Facebook login window natively (stays inside Electron persist partition, never forwarded to Docker browser-worker)
  mainWindow.webContents.on('did-create-window', (childWindow, details) => {
    if (details.frameName === 'FacebookExternalLogin' || (details.url && details.url.includes('facebook.com'))) {
      let synced = false;
      const checkAndSyncFacebookCookies = async () => {
        if (synced || childWindow.isDestroyed()) return;
        try {
          const cookies = await childWindow.webContents.session.cookies.get({ domain: 'facebook.com' });
          const hasCUser = cookies.some((c) => c.name === 'c_user' && c.value);
          const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
          if (hasCUser && hasXs) {
            synced = true;
            await childWindow.webContents.session.cookies.flushStore().catch(() => { });
            setTimeout(() => {
              if (!childWindow.isDestroyed()) childWindow.close();
            }, 600);
          }
        } catch (_) { }
      };

      const pollTimer = setInterval(checkAndSyncFacebookCookies, 1500);
      childWindow.webContents.on('did-navigate', checkAndSyncFacebookCookies);
      childWindow.webContents.on('did-finish-load', checkAndSyncFacebookCookies);
      childWindow.on('closed', () => clearInterval(pollTimer));
    }
  });

  // Handle load errors gracefully
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
    console.warn(`[ELECTRON] Page failed to load (${errorCode}): ${errorDescription}`);
    setTimeout(async () => {
      if (mainWindow) {
        const retryUrl = await resolveAppUrl();
        mainWindow.loadURL(retryUrl);
      }
    }, 2000);
  });
}

app.whenReady().then(async () => {
  // Enable native right-click context menu (Copy / Cut / Paste / Select All) on all Electron BrowserWindows & WebContentsViews
  app.on('web-contents-created', (_event, contents) => {
    contents.on('context-menu', (_ctxEvent, params) => {
      if (!params) return;
      const selText = typeof params.selectionText === 'string' ? params.selectionText : '';
      const hasSel = selText.trim().length > 0;
      const flags = params.editFlags || {};
      const template = [];

      if (params.isEditable) {
        template.push(
          { label: 'Undo', role: 'undo', enabled: Boolean(flags.canUndo) },
          { label: 'Redo', role: 'redo', enabled: Boolean(flags.canRedo) },
          { type: 'separator' },
          { label: 'Cut', role: 'cut', enabled: Boolean(flags.canCut) },
          {
            label: 'Copy',
            accelerator: 'CmdOrCtrl+C',
            enabled: Boolean(flags.canCopy || hasSel),
            click: () => {
              if (selText) {
                try { clipboard.writeText(selText); } catch (_) {}
              }
              try { contents.copy(); } catch (_) {}
            },
          },
          { label: 'Paste', role: 'paste', enabled: Boolean(flags.canPaste) },
          { type: 'separator' },
          { label: 'Select All', role: 'selectAll', enabled: flags.canSelectAll !== false }
        );
      } else if (hasSel) {
        template.push(
          {
            label: 'Copy',
            accelerator: 'CmdOrCtrl+C',
            click: () => {
              try { clipboard.writeText(selText); } catch (_) {}
              try { contents.copy(); } catch (_) {}
            },
          },
          { type: 'separator' },
          {
            label: 'Select All',
            accelerator: 'CmdOrCtrl+A',
            click: () => {
              try { contents.selectAll(); } catch (_) {}
            },
          }
        );
      }

      if (template.length === 0) return;
      try {
        const win = BrowserWindow.fromWebContents(contents) || BrowserWindow.getFocusedWindow() || mainWindow;
        const menu = Menu.buildFromTemplate(template);
        menu.popup({ window: win || undefined });
      } catch (_) {}
    });
  });

  // Prune disposable HTTP/JS/GPU caches across Chromium partitions on startup (keeps logins, cookies & storage intact)
  const pruneBavePartitionCachesSync = () => {
    try {
      const partitionsRoot = path.join(app.getPath('userData'), 'Partitions');
      if (!fs.existsSync(partitionsRoot)) return;
      const cacheSubdirs = ['Cache', 'Code Cache', 'GPUCache', 'DawnWebGPUCache', 'DawnGraphiteCache'];
      const entries = fs.readdirSync(partitionsRoot, { withFileTypes: true });
      const dirSizeQuick = (p) => {
        let bytes = 0;
        try {
          const stack = [p];
          while (stack.length > 0 && bytes < 64 * 1024 * 1024) {
            const cur = stack.pop();
            for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
              const full = path.join(cur, ent.name);
              if (ent.isDirectory()) stack.push(full);
              else if (ent.isFile()) {
                try { bytes += fs.statSync(full).size; } catch (_) { }
              }
            }
          }
        } catch (_) { }
        return bytes;
      };
      const cleanCorruptSessionStorage = (baseDir) => {
        try {
          const ssTmp = path.join(baseDir, 'Session Storage__tmp_for_rebuild');
          if (fs.existsSync(ssTmp)) {
            fs.rmSync(ssTmp, { recursive: true, force: true });
          }
          const ssDir = path.join(baseDir, 'Session Storage');
          if (fs.existsSync(ssDir)) {
            const ssLog = path.join(ssDir, 'LOG');
            const ssLogOld = path.join(ssDir, 'LOG.old');
            const ssCur = path.join(ssDir, 'CURRENT');
            let ssCorrupt =
              (fs.existsSync(ssLog) && fs.statSync(ssLog).size === 0) ||
              (fs.existsSync(ssLogOld) && fs.statSync(ssLogOld).size === 0);
            if (!ssCorrupt && fs.existsSync(ssCur)) {
              const curName = fs.readFileSync(ssCur, 'utf8').trim();
              if (curName && !fs.existsSync(path.join(ssDir, curName))) ssCorrupt = true;
            }
            if (ssCorrupt) {
              fs.rmSync(ssDir, { recursive: true, force: true });
            }
          }
          for (const f of fs.readdirSync(baseDir)) {
            if (f.startsWith('.com.github.Electron.TransportSecurity.')) {
              try { fs.rmSync(path.join(baseDir, f), { force: true }); } catch (_) { }
            }
          }
        } catch (_) { }
      };

      // Also repair corrupted Session Storage & orphaned crash temp files in root userData
      cleanCorruptSessionStorage(app.getPath('userData'));

      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const partDir = path.join(partitionsRoot, ent.name);
        // Reset corrupted Session Storage LevelDB journals (e.g. 0-byte LOG from prior crash; keeps Cookies/Local Storage intact)
        cleanCorruptSessionStorage(partDir);
        let cacheBytes = 0;
        for (const sub of ['Cache', 'Code Cache']) {
          const p = path.join(partDir, sub);
          if (fs.existsSync(p)) cacheBytes += dirSizeQuick(p);
        }
        if (cacheBytes < 60 * 1024 * 1024) continue;
        for (const sub of cacheSubdirs) {
          const target = path.join(partDir, sub);
          if (fs.existsSync(target)) {
            try { fs.rmSync(target, { recursive: true, force: true }); } catch (_) { }
          }
        }
        const swCache = path.join(partDir, 'Service Worker', 'CacheStorage');
        if (fs.existsSync(swCache)) {
          try { fs.rmSync(swCache, { recursive: true, force: true }); } catch (_) { }
        }
      }
    } catch (_) { }
  };
  pruneBavePartitionCachesSync();

  // IPC handlers for Insite External Browser webview partitions
  ipcMain.handle('insite:set-partition-cookies', async (_event, { partition, cookies }) => {
    try {
      if (!partition || !Array.isArray(cookies)) return { ok: false, count: 0 };
      const ses = session.fromPartition(partition);
      let count = 0;
      for (const c of cookies) {
        if (!c || !c.name || c.value === undefined) continue;
        const domain = String(c.domain || '.facebook.com').replace(/^\./, '');
        const scheme = c.secure === false ? 'http' : 'https';
        const url = `${scheme}://${domain}${c.path || '/'}`;
        try {
          await ses.cookies.set({
            url,
            name: String(c.name),
            value: String(c.value),
            domain: c.domain || undefined,
            path: c.path || '/',
            secure: c.secure !== undefined ? Boolean(c.secure) : true,
            httpOnly: Boolean(c.httpOnly),
            sameSite: ['no_restriction', 'lax', 'strict'].includes(String(c.sameSite).toLowerCase())
              ? String(c.sameSite).toLowerCase()
              : undefined,
            expirationDate: c.expirationDate ? Number(c.expirationDate) : undefined,
          });
          count++;
        } catch (_) { }
      }
      await ses.cookies.flushStore().catch(() => { });
      return { ok: true, count };
    } catch (err) {
      return { ok: false, error: err.message, count: 0 };
    }
  });

  ipcMain.handle('insite:clear-partition-cookies', async (_event, { partition }) => {
    try {
      if (!partition) return { ok: false };
      const ses = session.fromPartition(partition);
      await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers'] });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // ── Shared Safe WebContentsView / BrowserWindow Teardown & Power Throttling ──
  const setWebContentsActive = (wc, active) => {
    try {
      if (wc && !wc.isDestroyed() && typeof wc.setBackgroundThrottling === 'function') {
        wc.setBackgroundThrottling(!active);
      }
    } catch (_) { }
  };

  const safeCloseBrowserWindow = (win) => {
    if (!win) return;
    try {
      if (win.isDestroyed()) return;
      const wc = win.webContents;
      if (wc && !wc.isDestroyed()) {
        if (wc.debugger && wc.debugger.isAttached()) {
          try { wc.debugger.detach(); } catch (_) { }
        }
        try { wc.stop(); } catch (_) { }
        try { wc.removeAllListeners(); } catch (_) { }
      }
      try { win.hide(); } catch (_) { }
      try { win.close(); } catch (_) { }
      setTimeout(() => {
        try {
          if (!win.isDestroyed()) win.destroy();
        } catch (_) { }
      }, 250);
    } catch (_) { }
  };

  const safeCloseWebContentsView = (view) => {
    if (!view) return;
    try {
      view.__eaAttached = false;
      if (mainWindow && !mainWindow.isDestroyed()) {
        const children = mainWindow.contentView.children || [];
        if (children.includes(view)) {
          mainWindow.contentView.removeChildView(view);
        }
      }
      const wc = view.webContents;
      if (wc && !wc.isDestroyed()) {
        if (wc.debugger && wc.debugger.isAttached()) {
          try { wc.debugger.detach(); } catch (_) { }
        }
        try { wc.stop(); } catch (_) { }
        try { wc.removeAllListeners(); } catch (_) { }
        setTimeout(() => {
          try {
            if (!wc.isDestroyed()) wc.close();
          } catch (_) { }
        }, 250);
      }
    } catch (_) { }
  };

  // ── Native GPU-Accelerated Multi-Tab Embedded WebContentsViews for In-Site Group Browser ──
  const groupSession = {
    tabs: [], // { id, windowId, canvasId, boxId, boxTitle, accountLabel, partition, postAsType, pageId, pageName, url, groupTitle, status, statusMessage, attachedCount, fillToken, view, closed }
    activeTabId: '',
    activeTabIdByCanvas: {}, // canvasId -> tabId
    activeTabIdByWindow: {}, // scopeKey(windowId||canvasId) -> tabId
    windows: {}, // scopeKey -> { windowId, canvasId, bounds, visible, occluded, zIndex }
    bounds: { x: 80, y: 120, width: 1000, height: 640 },
    boundsByCanvas: {}, // canvasId -> bounds
    visible: false,
    visibleCanvasId: '',
    rendererFocusCanvasId: '',
    nextTabSeq: 1,
  };
  const groupImageMaterializeCache = new Map(); // cacheKey -> { expiresAt, paths }
  const groupImageMaterializeInFlight = new Map(); // cacheKey -> Promise<string[]>

  const getGroupWindowScopeKey = (windowId = '', canvasId = '') => {
    const cleanWid = String(windowId || '').trim();
    if (cleanWid) return cleanWid;
    const cleanCid = String(canvasId || '').trim();
    return cleanCid ? `canvas:${cleanCid}` : 'default';
  };

  const ensureGroupWindowMeta = (windowId = '', canvasId = '') => {
    const key = getGroupWindowScopeKey(windowId, canvasId);
    if (!groupSession.windows[key]) {
      groupSession.windows[key] = {
        windowId: String(windowId || '').trim(),
        canvasId: String(canvasId || '').trim(),
        bounds: (canvasId && groupSession.boundsByCanvas[canvasId]) || { ...groupSession.bounds },
        visible: true,
        occluded: false,
        zIndex: 120,
      };
    } else if (canvasId && !groupSession.windows[key].canvasId) {
      groupSession.windows[key].canvasId = String(canvasId).trim();
    }
    return { key, meta: groupSession.windows[key] };
  };

  const serializeGroupTab = (t) => ({
    id: t.id,
    windowId: t.windowId || '',
    canvasId: t.canvasId || '',
    boxId: t.boxId || '',
    boxTitle: t.boxTitle || '',
    accountLabel: t.accountLabel || '',
    url: t.url || '',
    groupTitle: t.groupTitle || '',
    status: t.status || 'idle',
    statusMessage: t.statusMessage || '',
    attachedCount: Number(t.attachedCount || 0),
  });

  const emitGroupTabsState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const alive = groupSession.tabs.filter((t) => !t.closed && t.view && !t.view.webContents.isDestroyed());
    try {
      mainWindow.webContents.send('group-view:state', {
        tabs: alive.map(serializeGroupTab),
        activeTabId: groupSession.activeTabId || '',
        activeTabIdByCanvas: { ...(groupSession.activeTabIdByCanvas || {}) },
        activeTabIdByWindow: { ...(groupSession.activeTabIdByWindow || {}) },
        visible: Boolean(groupSession.visible),
        visibleCanvasId: groupSession.visibleCanvasId || '',
      });
    } catch (_) { }
  };

  const EXTRACT_FB_GROUP_MEMBER_INFO_SCRIPT = `
    (() => {
      try {
        const path = String(location.pathname || '');
        const hasLoginForm = Boolean(document.querySelector('input[name="email"]') && document.querySelector('input[name="pass"]'));
        if (path.startsWith('/login') || (hasLoginForm && !document.querySelector('[role="main"] h1'))) {
          return { memberCount: '', memberCountNum: 0, groupName: '', needsLogin: true };
        }
        const mmMap = { '၀':'0','၁':'1','၂':'2','၃':'3','၄':'4','၅':'5','၆':'6','၇':'7','၈':'8','၉':'9' };
        const normDigits = (s) => String(s || '').replace(/[၀-၉]/g, (d) => mmMap[d] || d);
        const formatCompact = (num) => {
          if (!Number.isFinite(num) || num <= 0) return '';
          if (num >= 1000000000) return (num / 1000000000).toFixed(num >= 10000000000 ? 0 : 1).replace(/\\.0$/, '') + 'B';
          if (num >= 1000000) return (num / 1000000).toFixed(num >= 10000000 ? 0 : 1).replace(/\\.0$/, '') + 'M';
          if (num >= 1000) return (num / 1000).toFixed(num >= 100000 ? 0 : 1).replace(/\\.0$/, '') + 'K';
          return String(Math.round(num));
        };
        const parseCountTuple = (rawNumStr, rawSuffix) => {
          const clean = normDigits(rawNumStr).replace(/,/g, '').trim();
          const base = parseFloat(clean);
          if (!Number.isFinite(base) || base <= 0) return null;
          const suf = String(rawSuffix || '').trim().toUpperCase();
          let mult = 1;
          if (suf === 'K' || suf === 'พัน') mult = 1000;
          else if (suf === 'หมื่น') mult = 10000;
          else if (suf === 'แสน') mult = 100000;
          else if (suf === 'M' || suf === 'ล้าน') mult = 1000000;
          else if (suf === 'B') mult = 1000000000;
          const num = Math.round(base * mult);
          if (!Number.isFinite(num) || num <= 0) return null;
          return { memberCount: formatCompact(num), memberCountNum: num };
        };
        const extractFromText = (txt) => {
          const s = normDigits(txt).replace(/\\s+/g, ' ').trim();
          if (!s) return null;
          let m = s.match(/([\\d,.]+)\\s*([KMB])?\\s+(?:total\\s+)?members?\\b/i);
          if (m) return parseCountTuple(m[1], m[2]);
          m = s.match(/สมาชิก(?:ทั้งหมด)?\\s*([\\d,.]+)\\s*(พัน|หมื่น|แสน|ล้าน|[KMB])?/i);
          if (m) return parseCountTuple(m[1], m[2]);
          m = s.match(/([\\d,.]+)\\s*(พัน|หมื่น|แสน|ล้าน|[KMB])?\\s*(?:คน\\s*)?สมาชิก/i);
          if (m) return parseCountTuple(m[1], m[2]);
          m = s.match(/(?:အဖွဲ့ဝင်(?:ဦးရေ)?)\\s*[:：]?\\s*([\\d,.]+)\\s*([KMB])?/i);
          if (m) return parseCountTuple(m[1], m[2]);
          return null;
        };

        const mainRoot = document.querySelector('[role="main"]') || document.body;
        const h1List = Array.from((mainRoot || document).querySelectorAll('h1'));
        let primaryH1 = h1List.find((el) => {
          const r = el.getBoundingClientRect();
          const t = (el.textContent || '').trim();
          return r.width > 40 && r.height > 10 && t.length > 1 && !/^facebook$/i.test(t) && !/^notifications?$/i.test(t);
        });
        let groupName = primaryH1 ? (primaryH1.textContent || '').replace(/\\s+/g, ' ').trim() : '';
        if (!groupName) {
          groupName = String(document.title || '').replace(/\\s*[|·•-]\\s*Facebook\\s*$/i, '').replace(/^\\(\\d+\\)\\s*/, '').trim();
        }
        if (/^(facebook|log\\s*in|notifications?)$/i.test(groupName)) groupName = '';

        // 1. DOM header candidates: members link or header container near primary H1
        const candidateTexts = [];
        if (mainRoot) {
          const memberLinks = Array.from(mainRoot.querySelectorAll('a[href*="/members"]'));
          for (const a of memberLinks) {
            const r = a.getBoundingClientRect();
            if (r.top >= -100 && r.top <= 900 && (a.textContent || '').trim()) {
              candidateTexts.push(a.textContent || '');
            }
          }
          if (primaryH1) {
            let p = primaryH1.parentElement;
            for (let depth = 0; depth < 5 && p && p !== mainRoot; depth += 1) {
              candidateTexts.push(p.innerText || p.textContent || '');
              p = p.parentElement;
            }
          }
          const headerNodes = Array.from(mainRoot.querySelectorAll('span, div, a')).slice(0, 140);
          for (const node of headerNodes) {
            const t = (node.textContent || '').trim();
            if (!t || t.length > 140) continue;
            if (/member|สมาชิก|အဖွဲ့ဝင်/i.test(t)) {
              const r = node.getBoundingClientRect();
              if (r.top >= -100 && r.top <= 950) candidateTexts.push(t);
            }
          }
        }
        for (const txt of candidateTexts) {
          const parsed = extractFromText(txt);
          if (parsed && parsed.memberCountNum > 0) {
            return { ...parsed, groupName, needsLogin: false };
          }
        }

        // 2. Fallback: embedded Facebook Relay JSON payloads
        const jsonScripts = Array.from(document.querySelectorAll('script[type="application/json"], script:not([src])'));
        for (const sc of jsonScripts) {
          const raw = sc.textContent || '';
          if (!raw || raw.length < 40) continue;
          if (!raw.includes('group_member_profiles') && !raw.includes('member_count')) continue;
          const m1 = raw.match(/"group_member_profiles"\\s*:\\s*\\{\\s*"count"\\s*:\\s*(\\d+)/);
          if (m1) {
            const num = parseInt(m1[1], 10);
            if (num > 0) return { memberCount: formatCompact(num), memberCountNum: num, groupName, needsLogin: false };
          }
          const m2 = raw.match(/"member_count"\\s*:\\s*(\\d+)/);
          if (m2) {
            const num = parseInt(m2[1], 10);
            if (num > 0) return { memberCount: formatCompact(num), memberCountNum: num, groupName, needsLogin: false };
          }
        }
        return { memberCount: '', memberCountNum: 0, groupName, needsLogin: false };
      } catch (_) {
        return { memberCount: '', memberCountNum: 0, groupName: '', needsLogin: false };
      }
    })()
  `;

  const extractGroupMemberInfo = async (wc) => {
    if (!wc || wc.isDestroyed()) return null;
    try {
      return await wc.executeJavaScript(EXTRACT_FB_GROUP_MEMBER_INFO_SCRIPT);
    } catch (_) {
      return null;
    }
  };

  const lastSavedMemberCaptureAt = new Map();
  const saveGroupMemberCountToBackend = async ({ url, memberCount, memberCountNum, groupName = '' }) => {
    const cleanUrl = String(url || '').trim();
    const num = Number(memberCountNum || 0);
    const label = String(memberCount || '').trim();
    if (!cleanUrl || (!label && num <= 0)) return { ok: false, updated: 0 };
    try {
      const res = await fetch('http://127.0.0.1:8085/api/group-links/member-counts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: cleanUrl,
          member_count: label,
          member_count_num: num,
          group_name: String(groupName || '').trim(),
        }),
        signal: AbortSignal.timeout(4000),
      });
      const json = await res.json().catch(() => null);
      const updated = Number(json?.updated || 0);
      if (updated > 0 && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('group-links:member-count-updated', {
          url: cleanUrl,
          memberCount: label,
          memberCountNum: num,
          groupName: String(groupName || '').trim(),
          data: Array.isArray(json?.data) ? json.data : [],
        });
      }
      return { ok: Boolean(json?.status === 'success'), updated, data: json?.data || [] };
    } catch (_) {
      return { ok: false, updated: 0 };
    }
  };

  const schedulePassiveGroupMemberCapture = (wc, rawUrl = '', delayMs = 1400) => {
    if (!wc || wc.isDestroyed()) return;
    const candidateUrl = String(rawUrl || (wc.isDestroyed() ? '' : wc.getURL()) || '').trim();
    if (!/facebook\.com\/groups\/[^/?#]+/i.test(candidateUrl)) return;
    const key = candidateUrl.split('?')[0].replace(/\/+$/, '').toLowerCase();
    const prevAt = Number(lastSavedMemberCaptureAt.get(key) || 0);
    if (Date.now() - prevAt < 15000) return;
    setTimeout(async () => {
      try {
        if (!wc || wc.isDestroyed()) return;
        const liveUrl = String(wc.getURL() || candidateUrl).trim();
        if (!/facebook\.com\/groups\/[^/?#]+/i.test(liveUrl)) return;
        const info = await extractGroupMemberInfo(wc);
        if (info && !info.needsLogin && Number(info.memberCountNum || 0) > 0) {
          lastSavedMemberCaptureAt.set(key, Date.now());
          await saveGroupMemberCountToBackend({
            url: liveUrl,
            memberCount: info.memberCount,
            memberCountNum: info.memberCountNum,
            groupName: info.groupName || '',
          });
        }
      } catch (_) { }
    }, delayMs);
  };

  const resolveTargetGroupTab = ({ tabId = '', windowId = '', canvasId = '', boxId = '' } = {}) => {
    const cleanTabId = String(tabId || '').trim();
    const cleanWid = String(windowId || '').trim();
    const cleanCid = String(canvasId || '').trim();
    const cleanBox = String(boxId || '').trim();
    const alive = groupSession.tabs.filter((t) => !t.closed && t.view && !t.view.webContents.isDestroyed());
    if (cleanTabId) {
      const exact = alive.find((t) => t.id === cleanTabId);
      if (exact) return exact;
    }
    if (cleanWid) {
      const winKey = getGroupWindowScopeKey(cleanWid, cleanCid);
      const byWinActive = groupSession.activeTabIdByWindow[winKey];
      if (byWinActive) {
        const hit = alive.find((t) => t.id === byWinActive);
        if (hit) return hit;
      }
      const byWid = alive.find((t) => t.windowId === cleanWid);
      if (byWid) return byWid;
    }
    if (cleanCid && groupSession.activeTabIdByCanvas[cleanCid]) {
      const byCanvasActive = alive.find((t) => t.id === groupSession.activeTabIdByCanvas[cleanCid]);
      if (byCanvasActive) return byCanvasActive;
    }
    if (groupSession.activeTabId) {
      const active = alive.find((t) => t.id === groupSession.activeTabId);
      if (active && (!cleanCid || !active.canvasId || active.canvasId === cleanCid)) return active;
    }
    if (cleanBox) {
      const byBox = alive.find((t) => t.boxId === cleanBox && (!cleanCid || !t.canvasId || t.canvasId === cleanCid));
      if (byBox) return byBox;
    }
    if (cleanCid) {
      const byCid = alive.find((t) => t.canvasId === cleanCid);
      if (byCid) return byCid;
    }
    return alive[0] || null;
  };

  const layoutGroupActiveTab = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const focusCid = String(groupSession.rendererFocusCanvasId || groupSession.visibleCanvasId || '').trim();
    const children = mainWindow.contentView.children || [];

    // Group alive tabs by window scopeKey so multiple non-occluded floating windows can show side-by-side cleanly
    const visibleItems = [];
    const shownTabIds = new Set();

    const scopeKeysWithTabs = new Set();
    for (const t of groupSession.tabs) {
      if (t.closed || !t.view || t.view.webContents.isDestroyed()) continue;
      scopeKeysWithTabs.add(getGroupWindowScopeKey(t.windowId, t.canvasId));
    }

    for (const scopeKey of scopeKeysWithTabs) {
      const winMeta = groupSession.windows[scopeKey] || null;
      const scopeTabs = groupSession.tabs.filter(
        (t) => !t.closed && t.view && !t.view.webContents.isDestroyed() && getGroupWindowScopeKey(t.windowId, t.canvasId) === scopeKey
      );
      if (scopeTabs.length === 0) continue;

      const tabCid = String(winMeta?.canvasId || scopeTabs[0]?.canvasId || '').trim();
      const belongsToVisibleCanvas =
        (!focusCid || !tabCid || tabCid === focusCid) &&
        (!groupSession.rendererFocusCanvasId || !tabCid || tabCid === groupSession.rendererFocusCanvasId);

      const isWinVisible = winMeta ? Boolean(winMeta.visible) : Boolean(groupSession.visible);
      const isOccluded = Boolean(winMeta?.occluded);
      if (!groupSession.visible || !belongsToVisibleCanvas || !isWinVisible || isOccluded) continue;

      const preferredActiveId =
        groupSession.activeTabIdByWindow[scopeKey] ||
        (tabCid && !winMeta?.windowId ? groupSession.activeTabIdByCanvas[tabCid] : '') ||
        groupSession.activeTabId ||
        '';
      const activeTab = scopeTabs.find((t) => t.id === preferredActiveId) || scopeTabs[0];
      if (!activeTab) continue;

      const b = winMeta?.bounds || (tabCid && groupSession.boundsByCanvas[tabCid]) || groupSession.bounds || { x: 80, y: 120, width: 1000, height: 640 };
      visibleItems.push({
        tab: activeTab,
        bounds: b,
        zIndex: Number(winMeta?.zIndex || 120),
      });
      shownTabIds.add(activeTab.id);
    }

    // Keep active occluded tabs compositing at a 2x2 corner anchor inside mainWindow so Chromium's Viz/RAF/CDP
    // and live capturePage keep running at full speed in the background without covering front windows!
    const winContentB = mainWindow.getContentBounds();
    const contentW = Math.max(800, Number(winContentB?.width || 1280));
    const contentH = Math.max(600, Number(winContentB?.height || 800));

    for (const t of groupSession.tabs) {
      if (t.closed || !t.view || t.view.webContents.isDestroyed()) continue;
      if (shownTabIds.has(t.id)) continue;
      try {
        const scopeKey = getGroupWindowScopeKey(t.windowId, t.canvasId);
        const winMeta = groupSession.windows[scopeKey];
        const tabCid = String(winMeta?.canvasId || t.canvasId || '').trim();
        const belongsToVisibleCanvas =
          (!focusCid || !tabCid || tabCid === focusCid) &&
          (!groupSession.rendererFocusCanvasId || !tabCid || tabCid === groupSession.rendererFocusCanvasId);
        const preferredActiveId =
          groupSession.activeTabIdByWindow[scopeKey] ||
          (tabCid && !winMeta?.windowId ? groupSession.activeTabIdByCanvas[tabCid] : '') ||
          groupSession.activeTabId ||
          '';
        const isOccludedActiveTab =
          Boolean(groupSession.visible) &&
          belongsToVisibleCanvas &&
          Boolean(winMeta?.visible ?? true) &&
          Boolean(winMeta?.occluded) &&
          t.id === preferredActiveId;
        const isBackgroundRunningTab =
          (t.status === 'opening' || t.status === 'filling' || t.status === 'auto_posting') &&
          t.id === preferredActiveId;
        const keepCompositingHidden = isOccludedActiveTab || isBackgroundRunningTab;

        const b = winMeta?.bounds || (t.canvasId && groupSession.boundsByCanvas[t.canvasId]) || groupSession.bounds || { width: 1000, height: 640 };
        if (keepCompositingHidden) {
          if (!children.includes(t.view)) {
            mainWindow.contentView.addChildView(t.view);
            t.view.__eaAttached = true;
          }
          t.view.setVisible(true);
          t.view.setBounds({
            x: Math.max(0, contentW - 2),
            y: Math.max(0, contentH - 2),
            width: Math.max(820, Math.round(b.width || 1000)),
            height: Math.max(540, Math.round(b.height || 640)),
          });
        } else if (children.includes(t.view)) {
          t.view.setVisible(false);
          t.view.setBounds({
            x: -10000,
            y: -10000,
            width: Math.max(820, Math.round(b.width || 1000)),
            height: Math.max(540, Math.round(b.height || 640)),
          });
        }
      } catch (_) { }
    }

    // Add/update visible views sorted by ascending zIndex so highest-z focused window always stacks on top
    visibleItems.sort((a, b) => a.zIndex - b.zIndex);
    for (const item of visibleItems) {
      const { tab: t, bounds: b } = item;
      const curChildren = mainWindow.contentView.children || [];
      try {
        if (!curChildren.includes(t.view)) {
          mainWindow.contentView.addChildView(t.view);
        }
      } catch (_) { }
      try {
        t.view.__eaAttached = true;
        t.view.setVisible(true);
        t.view.setBounds({
          x: Math.round(b.x || 0),
          y: Math.round(b.y || 0),
          width: Math.max(200, Math.round(b.width || 800)),
          height: Math.max(160, Math.round(b.height || 520)),
        });
      } catch (_) { }
    }
  };

  const syncGroupAuthToCompanion = async (boxId, ses) => {
    if (!boxId || !ses) return;
    try {
      await ses.cookies.flushStore().catch(() => { });
      const cookies = await ses.cookies.get({ domain: 'facebook.com' }).catch(() => []);
      const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
      if (!cUser || !hasXs) return;
      await fetch('http://127.0.0.1:9224/group-post/save-cookies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boxId, cUser, cookies }),
        signal: AbortSignal.timeout(4000),
      }).catch(() => { });
    } catch (_) { }
  };

  const closeGroupTabById = (tabId) => {
    const idx = groupSession.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return false;
    const closingTab = groupSession.tabs[idx];
    closingTab.fillToken = (closingTab.fillToken || 0) + 1;
    closingTab.closed = true;
    groupSession.tabs.splice(idx, 1);
    try {
      if (closingTab.partition) {
        const ses = session.fromPartition(closingTab.partition);
        syncGroupAuthToCompanion(closingTab.boxId, ses).catch(() => { });
      }
      safeCloseWebContentsView(closingTab.view);
    } catch (_) { }

    const cid = closingTab.canvasId || '';
    const winKey = getGroupWindowScopeKey(closingTab.windowId, cid);
    if (groupSession.activeTabIdByWindow[winKey] === tabId) {
      const replacement = groupSession.tabs.find((t) => !t.closed && getGroupWindowScopeKey(t.windowId, t.canvasId) === winKey);
      if (replacement) groupSession.activeTabIdByWindow[winKey] = replacement.id;
      else delete groupSession.activeTabIdByWindow[winKey];
    }
    if (cid && groupSession.activeTabIdByCanvas[cid] === tabId) {
      const replacement = groupSession.tabs.find((t) => !t.closed && t.canvasId === cid);
      if (replacement) groupSession.activeTabIdByCanvas[cid] = replacement.id;
      else delete groupSession.activeTabIdByCanvas[cid];
    }
    if (groupSession.activeTabId === tabId) {
      const replacement =
        (cid ? groupSession.tabs.find((t) => !t.closed && t.canvasId === cid) : null) ||
        groupSession.tabs.find((t) => !t.closed) ||
        null;
      groupSession.activeTabId = replacement ? replacement.id : '';
    }
    if (!groupSession.tabs.some((t) => !t.closed && (!cid || t.canvasId === cid))) {
      if (!cid || groupSession.visibleCanvasId === cid) {
        groupSession.visible = false;
      }
    }
    layoutGroupActiveTab();
    emitGroupTabsState();
    return true;
  };

  const closeActiveGroupView = (targetCanvasId = '', targetWindowId = '') => {
    const cleanWid = String(targetWindowId || '').trim();
    const cleanCid = String(targetCanvasId || '').trim();
    const toClose = cleanWid
      ? groupSession.tabs.filter((t) => t.windowId === cleanWid)
      : groupSession.tabs.filter((t) => !cleanCid || !t.canvasId || t.canvasId === cleanCid);
    if (toClose.length === 0) {
      if (cleanWid) {
        const winKey = getGroupWindowScopeKey(cleanWid, cleanCid);
        delete groupSession.activeTabIdByWindow[winKey];
        delete groupSession.windows[winKey];
      } else if (!cleanCid || groupSession.visibleCanvasId === cleanCid) {
        groupSession.visible = false;
        groupSession.visibleCanvasId = '';
      }
      layoutGroupActiveTab();
      emitGroupTabsState();
      return;
    }
    const syncedPartitions = new Set();
    for (const closingTab of toClose) {
      closingTab.fillToken = (closingTab.fillToken || 0) + 1;
      closingTab.closed = true;
      try {
        if (closingTab.partition && !syncedPartitions.has(closingTab.partition)) {
          syncedPartitions.add(closingTab.partition);
          const ses = session.fromPartition(closingTab.partition);
          syncGroupAuthToCompanion(closingTab.boxId, ses).catch(() => { });
        }
        safeCloseWebContentsView(closingTab.view);
      } catch (_) { }
    }
    if (cleanWid) {
      const closedIds = new Set(toClose.map((t) => t.id));
      const winKey = getGroupWindowScopeKey(cleanWid, cleanCid);
      groupSession.tabs = groupSession.tabs.filter((t) => t.windowId !== cleanWid);
      delete groupSession.activeTabIdByWindow[winKey];
      delete groupSession.windows[winKey];
      if (cleanCid && closedIds.has(groupSession.activeTabIdByCanvas[cleanCid])) {
        const rep = groupSession.tabs.find((t) => t.canvasId === cleanCid);
        if (rep) groupSession.activeTabIdByCanvas[cleanCid] = rep.id;
        else delete groupSession.activeTabIdByCanvas[cleanCid];
      }
      if (!groupSession.tabs.some((t) => !t.closed && (!cleanCid || t.canvasId === cleanCid))) {
        if (!cleanCid || groupSession.visibleCanvasId === cleanCid) {
          groupSession.visible = false;
          groupSession.visibleCanvasId = '';
        }
      }
      if (!groupSession.tabs.some((t) => t.id === groupSession.activeTabId)) {
        groupSession.activeTabId = groupSession.tabs[0]?.id || '';
      }
    } else if (cleanCid) {
      groupSession.tabs = groupSession.tabs.filter((t) => t.canvasId && t.canvasId !== cleanCid);
      delete groupSession.activeTabIdByCanvas[cleanCid];
      for (const [wk, wm] of Object.entries(groupSession.windows)) {
        if (!wm.canvasId || wm.canvasId === cleanCid) {
          delete groupSession.windows[wk];
          delete groupSession.activeTabIdByWindow[wk];
        }
      }
      if (groupSession.visibleCanvasId === cleanCid) {
        groupSession.visibleCanvasId = '';
        groupSession.visible = false;
      }
      if (!groupSession.tabs.some((t) => t.id === groupSession.activeTabId)) {
        groupSession.activeTabId = groupSession.tabs[0]?.id || '';
      }
    } else {
      groupSession.tabs = [];
      groupSession.activeTabId = '';
      groupSession.activeTabIdByCanvas = {};
      groupSession.activeTabIdByWindow = {};
      groupSession.windows = {};
      groupSession.visible = false;
      groupSession.visibleCanvasId = '';
    }
    layoutGroupActiveTab();
    emitGroupTabsState();
  };

  ipcMain.handle('group-view:get-state', async () => {
    const alive = groupSession.tabs.filter((t) => !t.closed && t.view && !t.view.webContents.isDestroyed());
    return {
      ok: true,
      tabs: alive.map(serializeGroupTab),
      activeTabId: groupSession.activeTabId || '',
      activeTabIdByCanvas: { ...(groupSession.activeTabIdByCanvas || {}) },
      activeTabIdByWindow: { ...(groupSession.activeTabIdByWindow || {}) },
      visible: Boolean(groupSession.visible),
      visibleCanvasId: groupSession.visibleCanvasId || '',
    };
  });

  ipcMain.handle('group-view:open', async (_event, payload = {}) => {
    try {
      if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: 'Main window unavailable' };
      const {
        tabId = '',
        windowId = '',
        canvasId = '',
        formatId = '',
        boxId = 'default',
        boxTitle = '',
        accountLabel = '',
        profileKey = '',
        profileName = '',
        groupTitle = '',
        url,
        bounds,
        cookies,
        postAsType,
        pageId,
        pageName,
        newTab = false,
        activate = true,
      } = payload || {};

      const cleanBoxId = String(boxId || 'default').trim() || 'default';
      const resolvedCanvasId = String(canvasId || formatId || '').trim();
      const resolvedWindowId = String(windowId || resolvedCanvasId || 'default').trim();
      const winScope = ensureGroupWindowMeta(resolvedWindowId, resolvedCanvasId);
      const resolvedUrl = String(url || '').trim();
      const partition = getGroupPartition(cleanBoxId, profileKey);
      const ses = session.fromPartition(partition);
      try {
        ses.setUserAgent(getCleanChromeUserAgent(ses));
      } catch (_) { }

      const existingFbCookies = await ses.cookies.get({ domain: 'facebook.com' }).catch(() => []);
      const alreadyHasAuth =
        existingFbCookies.some((c) => c.name === 'c_user' && c.value) &&
        existingFbCookies.some((c) => c.name === 'xs' && c.value);

      const hasExistingPartitionTab = groupSession.tabs.some((t) => !t.closed && t.partition === partition);
      if (!alreadyHasAuth && !hasExistingPartitionTab) {
        let initialCookies = Array.isArray(cookies) && cookies.length > 0 ? cookies : [];
        if (initialCookies.length === 0 && profileKey) {
          const insiteSes = session.fromPartition(getInsitePartition(profileKey));
          const insiteFb = await insiteSes.cookies.get({ domain: 'facebook.com' }).catch(() => []);
          if (insiteFb.length > 0) {
            initialCookies = insiteFb.filter((c) => c && c.name !== 'i_user');
          }
        }
        if (initialCookies.length > 0) {
          await applyPartitionCookies(ses, initialCookies);
        }
      }

      if (postAsType !== undefined || pageId !== undefined) {
        await ensurePartitionPostingIdentity(ses, { postAsType, pageId, pageName }).catch(() => { });
      }

      const cleanTabId = String(tabId || '').trim();
      let entry = cleanTabId
        ? groupSession.tabs.find((t) => t.id === cleanTabId && !t.closed && t.view && !t.view.webContents.isDestroyed()) || null
        : null;

      if (!entry && !newTab && resolvedUrl) {
        entry =
          groupSession.tabs.find(
            (t) =>
              !t.closed &&
              t.view &&
              !t.view.webContents.isDestroyed() &&
              t.boxId === cleanBoxId &&
              t.partition === partition &&
              t.windowId === resolvedWindowId &&
              (!resolvedCanvasId || !t.canvasId || t.canvasId === resolvedCanvasId) &&
              t.url === resolvedUrl
          ) || null;
      }

      if (!entry) {
        const view = new WebContentsView({
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            backgroundThrottling: true,
            partition,
          },
        });
        try {
          view.webContents.setUserAgent(getCleanChromeUserAgent(view.webContents.session));
        } catch (_) { }
        view.setBackgroundColor('#0b0f17');
        mainWindow.contentView.addChildView(view);
        view.__eaAttached = true;

        const createdId = `gtab_${groupSession.nextTabSeq++}_${Date.now().toString(36).slice(-4)}`;
        entry = {
          id: createdId,
          windowId: resolvedWindowId,
          canvasId: resolvedCanvasId,
          boxId: cleanBoxId,
          boxTitle: String(boxTitle || '').trim(),
          accountLabel: String(accountLabel || '').trim(),
          partition,
          postAsType: postAsType === 'page' ? 'page' : 'account',
          pageId: String(pageId || ''),
          pageName: String(pageName || ''),
          url: resolvedUrl,
          groupTitle: String(groupTitle || '').trim(),
          status: 'opening',
          statusMessage: 'Opening group...',
          attachedCount: 0,
          fillToken: 0,
          isAutomatingFocus: false,
          lastAutomatedAt: 0,
          view,
          closed: false,
        };
        groupSession.tabs.push(entry);

        view.webContents.on('focus', () => {
          if (!entry || entry.closed || !mainWindow || mainWindow.isDestroyed()) return;
          const metaNow = groupSession.windows[getGroupWindowScopeKey(entry.windowId, entry.canvasId)];
          if (metaNow?.occluded) return;
          if (entry.isAutomatingFocus || (entry.lastAutomatedAt && Date.now() - entry.lastAutomatedAt < 650)) return;
          mainWindow.webContents.send('group-view:window-focused', {
            windowId: entry.windowId,
            canvasId: entry.canvasId,
            tabId: entry.id,
          });
        });

        view.webContents.on('did-navigate', (_e, nextUrl) => {
          ses.cookies.flushStore().catch(() => { });
          if (entry && !entry.closed) entry.url = nextUrl;
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('group-view:url-changed', {
              tabId: entry.id,
              windowId: entry.windowId,
              canvasId: entry.canvasId,
              boxId: entry.boxId,
              url: nextUrl,
            });
          }
          emitGroupTabsState();
        });
        view.webContents.on('did-navigate-in-page', (_e, nextUrl) => {
          if (entry && !entry.closed) entry.url = nextUrl;
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('group-view:url-changed', {
              tabId: entry.id,
              windowId: entry.windowId,
              canvasId: entry.canvasId,
              boxId: entry.boxId,
              url: nextUrl,
            });
          }
        });
        view.webContents.on('page-title-updated', (_e, title) => {
          if (!entry || entry.closed) return;
          const clean = String(title || '').replace(/\s*\|\s*Facebook\s*$/i, '').replace(/^\(\d+\)\s*/, '').trim();
          if (clean && !/^facebook$/i.test(clean) && !/^log\s*in/i.test(clean)) {
            entry.groupTitle = clean;
            emitGroupTabsState();
          }
        });
        view.webContents.on('did-finish-load', () => {
          if (!entry || entry.closed || view.webContents.isDestroyed()) return;
          schedulePassiveGroupMemberCapture(view.webContents, view.webContents.getURL() || entry.url, 1400);
        });
      } else {
        if (resolvedWindowId && !entry.windowId) entry.windowId = resolvedWindowId;
        if (resolvedCanvasId && !entry.canvasId) entry.canvasId = resolvedCanvasId;
        if (boxTitle) entry.boxTitle = String(boxTitle).trim();
        if (accountLabel) entry.accountLabel = String(accountLabel).trim();
        if (groupTitle) entry.groupTitle = String(groupTitle).trim();
        entry.postAsType = postAsType === 'page' ? 'page' : entry.postAsType;
        if (pageId !== undefined) entry.pageId = String(pageId || '');
        if (pageName !== undefined) entry.pageName = String(pageName || '');
      }

      if (bounds) {
        const cleanB = {
          x: Math.round(bounds.x || 0),
          y: Math.round(bounds.y || 0),
          width: Math.max(200, Math.round(bounds.width || 800)),
          height: Math.max(160, Math.round(bounds.height || 520)),
        };
        winScope.meta.bounds = cleanB;
        if (resolvedCanvasId) groupSession.boundsByCanvas[resolvedCanvasId] = cleanB;
        const canUpdateGlobal =
          !groupSession.rendererFocusCanvasId ||
          !resolvedCanvasId ||
          groupSession.rendererFocusCanvasId === resolvedCanvasId;
        if (canUpdateGlobal) groupSession.bounds = cleanB;
      }

      const canShowNow =
        !groupSession.rendererFocusCanvasId ||
        !resolvedCanvasId ||
        groupSession.rendererFocusCanvasId === resolvedCanvasId;

      const hasActiveOnWindow = Boolean(
        groupSession.activeTabIdByWindow[winScope.key] &&
        groupSession.tabs.some((t) => !t.closed && t.id === groupSession.activeTabIdByWindow[winScope.key])
      );

      if (activate || !hasActiveOnWindow) {
        groupSession.activeTabIdByWindow[winScope.key] = entry.id;
        if (!winScope.meta.occluded) {
          if (resolvedCanvasId) groupSession.activeTabIdByCanvas[resolvedCanvasId] = entry.id;
          if (canShowNow) {
            groupSession.activeTabId = entry.id;
            if (resolvedCanvasId) groupSession.visibleCanvasId = resolvedCanvasId;
            groupSession.visible = true;
          }
        }
      } else if (canShowNow && !winScope.meta.occluded) {
        if (resolvedCanvasId) groupSession.visibleCanvasId = resolvedCanvasId;
        groupSession.visible = true;
      }

      layoutGroupActiveTab();
      emitGroupTabsState();

      if (resolvedUrl) {
        entry.url = resolvedUrl;
        entry.status = 'opening';
        entry.fillToken = (entry.fillToken || 0) + 1;
        emitGroupTabsState();
        await entry.view.webContents.loadURL(resolvedUrl).catch(() => { });
      }
      const liveUrl = !entry.view.webContents.isDestroyed() ? entry.view.webContents.getURL() : resolvedUrl;
      return { ok: true, tabId: entry.id, windowId: entry.windowId, url: liveUrl || resolvedUrl };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('group-view:switch-tab', async (_event, payload = {}) => {
    const cleanTabId = String(payload?.tabId || '').trim();
    const cleanWid = String(payload?.windowId || '').trim();
    const cleanCid = String(payload?.canvasId || payload?.formatId || '').trim();
    const target = resolveTargetGroupTab({ tabId: cleanTabId, windowId: cleanWid, canvasId: cleanCid });
    if (!target) return { ok: false, error: 'Tab not found' };
    const cid = cleanCid || target.canvasId || '';
    const winKey = getGroupWindowScopeKey(cleanWid || target.windowId, cid);
    groupSession.activeTabIdByWindow[winKey] = target.id;
    if (cid) {
      groupSession.activeTabIdByCanvas[cid] = target.id;
      groupSession.visibleCanvasId = cid;
    }
    groupSession.activeTabId = target.id;
    groupSession.visible = true;
    layoutGroupActiveTab();
    emitGroupTabsState();
    return {
      ok: true,
      tabId: target.id,
      url: !target.view.webContents.isDestroyed() ? target.view.webContents.getURL() || target.url : target.url,
    };
  });

  ipcMain.handle('group-view:close-tab', async (_event, payload = {}) => {
    const cleanTabId = String(payload?.tabId || '').trim();
    if (!cleanTabId) return { ok: false };
    const closed = closeGroupTabById(cleanTabId);
    return { ok: closed };
  });

  ipcMain.handle('group-view:update-window', async (_event, payload = {}) => {
    try {
      const cleanWid = String(payload?.windowId || '').trim();
      const cleanCid = String(payload?.canvasId || payload?.formatId || '').trim();
      const { meta } = ensureGroupWindowMeta(cleanWid, cleanCid);
      if (payload?.bounds && typeof payload.bounds.x === 'number') {
        const cleanB = {
          x: Math.round(payload.bounds.x || 0),
          y: Math.round(payload.bounds.y || 0),
          width: Math.max(200, Math.round(payload.bounds.width || 800)),
          height: Math.max(160, Math.round(payload.bounds.height || 520)),
        };
        meta.bounds = cleanB;
        if (cleanCid) groupSession.boundsByCanvas[cleanCid] = cleanB;
      }
      if (typeof payload?.visible === 'boolean') meta.visible = payload.visible;
      if (typeof payload?.occluded === 'boolean') meta.occluded = payload.occluded;
      if (typeof payload?.zIndex === 'number') meta.zIndex = payload.zIndex;

      if (meta.visible && (!groupSession.rendererFocusCanvasId || !cleanCid || groupSession.rendererFocusCanvasId === cleanCid)) {
        if (cleanCid) groupSession.visibleCanvasId = cleanCid;
        groupSession.visible = true;
        if (!meta.occluded) {
          const winKey = getGroupWindowScopeKey(cleanWid, cleanCid);
          const winActiveId = groupSession.activeTabIdByWindow[winKey];
          if (winActiveId) {
            groupSession.activeTabId = winActiveId;
            if (cleanCid) groupSession.activeTabIdByCanvas[cleanCid] = winActiveId;
          }
        }
      }
      layoutGroupActiveTab();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('group-view:capture-snapshot', async (_event, payload = {}) => {
    const target = resolveTargetGroupTab(payload || {});
    if (!target || target.view.webContents.isDestroyed()) return { ok: false, dataUrl: '' };
    try {
      const img = await target.view.webContents.capturePage();
      if (!img || img.isEmpty()) return { ok: false, dataUrl: '' };
      return { ok: true, tabId: target.id, dataUrl: img.toJPEG(72).toDataURL() };
    } catch (_) {
      return { ok: false, dataUrl: '' };
    }
  });

  ipcMain.handle('group-view:set-bounds', async (_event, bounds = {}) => {
    if (!bounds || typeof bounds.x !== 'number') return { ok: false };
    try {
      const cleanWid = String(bounds.windowId || '').trim();
      const cleanCid = String(bounds.canvasId || bounds.formatId || '').trim();
      const cleanB = {
        x: Math.round(bounds.x || 0),
        y: Math.round(bounds.y || 0),
        width: Math.max(200, Math.round(bounds.width || 800)),
        height: Math.max(160, Math.round(bounds.height || 520)),
      };
      const { meta } = ensureGroupWindowMeta(cleanWid, cleanCid);
      meta.bounds = cleanB;
      if (cleanCid) groupSession.boundsByCanvas[cleanCid] = cleanB;
      if (!groupSession.rendererFocusCanvasId || !cleanCid || groupSession.rendererFocusCanvasId === cleanCid) {
        groupSession.bounds = cleanB;
      }
      layoutGroupActiveTab();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('group-view:set-visible', async (_event, payload = {}) => {
    const nextVis = typeof payload === 'boolean' ? payload : Boolean(payload?.visible);
    const cleanWid = typeof payload === 'object' ? String(payload?.windowId || '').trim() : '';
    const cleanCid = typeof payload === 'object' ? String(payload?.canvasId || payload?.formatId || '').trim() : '';
    const canApply =
      !nextVis ||
      !groupSession.rendererFocusCanvasId ||
      !cleanCid ||
      groupSession.rendererFocusCanvasId === cleanCid;
    if (!canApply) {
      return { ok: true, skippedForHiddenCanvas: true, visible: Boolean(groupSession.visible) };
    }
    const { meta } = ensureGroupWindowMeta(cleanWid, cleanCid);
    meta.visible = nextVis;
    if (nextVis) {
      if (cleanCid) {
        groupSession.visibleCanvasId = cleanCid;
        if (groupSession.activeTabIdByCanvas[cleanCid]) {
          groupSession.activeTabId = groupSession.activeTabIdByCanvas[cleanCid];
        }
      }
      groupSession.visible = true;
    } else if (!cleanWid && (!cleanCid || !groupSession.visibleCanvasId || groupSession.visibleCanvasId === cleanCid)) {
      groupSession.visible = false;
    }
    layoutGroupActiveTab();
    emitGroupTabsState();
    return { ok: true, visible: Boolean(groupSession.visible) };
  });

  ipcMain.handle('group-view:action', async (_event, payload = {}) => {
    const { type, url, tabId = '', windowId = '', canvasId = '' } = payload || {};
    const target = resolveTargetGroupTab({ tabId, windowId, canvasId });
    if (!target || target.view.webContents.isDestroyed()) return { ok: false };
    const wc = target.view.webContents;
    try {
      if (type === 'back' && wc.navigationHistory?.canGoBack?.()) wc.navigationHistory.goBack();
      else if (type === 'back' && wc.canGoBack()) wc.goBack();
      else if (type === 'forward' && wc.navigationHistory?.canGoForward?.()) wc.navigationHistory.goForward();
      else if (type === 'forward' && wc.canGoForward()) wc.goForward();
      else if (type === 'reload') wc.reload();
      else if (type === 'goto' && url) {
        let next = String(url).trim();
        if (!/^https?:\/\//i.test(next)) next = `https://${next}`;
        target.url = next;
        await wc.loadURL(next).catch(() => { });
      }
      return { ok: true, tabId: target.id, url: wc.getURL() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('group-view:close', async (_event, payload = {}) => {
    const cleanWid = String(payload?.windowId || '').trim();
    const cleanCid = String(payload?.canvasId || payload?.formatId || '').trim();
    closeActiveGroupView(cleanCid, cleanWid);
    return { ok: true };
  });

  // Helper: materialize image URLs / data URIs to local temp files concurrently with timeout + shared cache for fast parallel tabs
  const materializeGroupImages = async (imageUrls, preserveSlots = false, targetBasenames = null) => {
    const baseTmpDir = path.join(os.tmpdir(), 'bave-group-post-imgs');
    const useCustomNames = Array.isArray(targetBasenames) && targetBasenames.length > 0;
    const list = Array.isArray(imageUrls) ? imageUrls : [];
    if (list.length === 0) return [];

    const canUseCache = !preserveSlots && !useCustomNames;
    const cacheKey = canUseCache ? JSON.stringify(list) : '';
    if (canUseCache) {
      const hit = groupImageMaterializeCache.get(cacheKey);
      if (hit && hit.expiresAt > Date.now() && Array.isArray(hit.paths) && hit.paths.length > 0 && hit.paths.every((p) => fs.existsSync(p))) {
        return [...hit.paths];
      }
      const inFlight = groupImageMaterializeInFlight.get(cacheKey);
      if (inFlight) {
        const res = await inFlight;
        return [...res];
      }
    }

    const runMaterialize = async () => {
      const tmpDir = useCustomNames
        ? path.join(baseTmpDir, `run_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)
        : baseTmpDir;
      try { fs.mkdirSync(tmpDir, { recursive: true }); } catch (_) { }
      const results = new Array(list.length).fill(null);
      const workers = Math.min(6, Math.max(1, list.length));
      let cursor = 0;

    const buildOutPath = (i, ext) => {
      const customBase = useCustomNames && targetBasenames[i]
        ? String(targetBasenames[i]).replace(/[\/\\?%*:|"<>]/g, '_').replace(/\.(?:png|jpe?g|webp)$/i, '')
        : '';
      const fname = customBase ? `${customBase}.${ext}` : `gp_${Date.now()}_${i}.${ext}`;
      return path.join(tmpDir, fname);
    };

    const processOne = async (i) => {
      let raw = String(list[i] || '').trim();
      if (!raw) return;
      if (raw.startsWith('/') && !fs.existsSync(raw)) raw = `http://127.0.0.1:8085${raw}`;
      try {
        if (raw.startsWith('data:')) {
          const m = raw.match(/^data:([^;]+);base64,(.+)$/i);
          if (!m) return;
          const mime = m[1].toLowerCase();
          const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
          const fpath = buildOutPath(i, ext);
          const buf = Buffer.from(m[2], 'base64');
          if (buf.length > 100) {
            fs.writeFileSync(fpath, buf);
            results[i] = fpath;
          }
        } else if (raw.startsWith('http://') || raw.startsWith('https://')) {
          const resp = await fetch(raw, { signal: AbortSignal.timeout(25000) });
          if (!resp.ok) return;
          const buf = Buffer.from(await resp.arrayBuffer());
          if (buf.length <= 100) return;
          const ct = (resp.headers.get('content-type') || 'image/jpeg').toLowerCase();
          const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
          const fpath = buildOutPath(i, ext);
          fs.writeFileSync(fpath, buf);
          results[i] = fpath;
        } else if (fs.existsSync(raw)) {
          if (fs.statSync(raw).size > 100) {
            if (useCustomNames && targetBasenames[i]) {
              const ext = (path.extname(raw) || '.jpg').replace(/^\./, '') || 'jpg';
              const fpath = buildOutPath(i, ext);
              fs.copyFileSync(raw, fpath);
              results[i] = fpath;
            } else {
              results[i] = raw;
            }
          }
        }
      } catch (err) {
        console.warn(`[GROUP VIEW] Image #${i + 1} fetch skipped:`, err?.message || err);
      }
    };

      await Promise.all(
        Array.from({ length: workers }, async () => {
          while (cursor < list.length) {
            const idx = cursor++;
            await processOne(idx);
          }
        })
      );
      return preserveSlots ? results : results.filter(Boolean);
    };

    if (!canUseCache) {
      return await runMaterialize();
    }
    const promise = runMaterialize();
    groupImageMaterializeInFlight.set(cacheKey, promise);
    try {
      const out = await promise;
      if (Array.isArray(out) && out.length > 0) {
        groupImageMaterializeCache.set(cacheKey, {
          expiresAt: Date.now() + 5 * 60 * 1000,
          paths: [...out],
        });
      }
      return [...out];
    } finally {
      groupImageMaterializeInFlight.delete(cacheKey);
    }
  };

  ipcMain.handle('group-view:check-dialog', async (_event, payload = {}) => {
    const target = resolveTargetGroupTab(payload || {});
    if (!target || target.view.webContents.isDestroyed()) {
      return { ok: false, dialogOpen: false, postButtonEnabled: false };
    }
    const wc = target.view.webContents;
    try {
      const state = await wc.executeJavaScript(`
        (() => {
          const dialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
            const t = (d.innerText || '').toLowerCase();
            return t.includes('create post') || Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]'));
          }) || null;
          if (!dialog) return { dialogOpen: false, postButtonEnabled: false };
          const postBtn = Array.from(dialog.querySelectorAll('div[role="button"], button')).find((el) => {
            const t = (el.textContent || '').trim().toLowerCase();
            const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
            const disabled = el.getAttribute('aria-disabled') === 'true' || el.disabled;
            return !disabled && (t === 'post' || aria === 'post');
          });
          return { dialogOpen: true, postButtonEnabled: Boolean(postBtn) };
        })()
      `);
      return { ok: true, tabId: target.id, ...state, url: wc.getURL() };
    } catch (err) {
      return { ok: false, tabId: target.id, dialogOpen: false, postButtonEnabled: false, error: err.message };
    }
  });

  ipcMain.handle('group-view:check-all-dialogs', async (_event, payload = {}) => {
    const tabIds = Array.isArray(payload?.tabIds) ? payload.tabIds.map((x) => String(x || '')).filter(Boolean) : [];
    const targets = tabIds.length > 0
      ? groupSession.tabs.filter((t) => !t.closed && tabIds.includes(t.id) && t.view && !t.view.webContents.isDestroyed())
      : groupSession.tabs.filter((t) => !t.closed && t.view && !t.view.webContents.isDestroyed());
    const results = {};
    await Promise.all(
      targets.map(async (t) => {
        try {
          const state = await t.view.webContents.executeJavaScript(`
            (() => {
              const dialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
                const txt = (d.innerText || '').toLowerCase();
                return txt.includes('create post') || Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]'));
              }) || null;
              if (!dialog) return { dialogOpen: false, postButtonEnabled: false };
              const postBtn = Array.from(dialog.querySelectorAll('div[role="button"], button')).find((el) => {
                const txt = (el.textContent || '').trim().toLowerCase();
                const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
                const disabled = el.getAttribute('aria-disabled') === 'true' || el.disabled;
                return !disabled && (txt === 'post' || aria === 'post');
              });
              return { dialogOpen: true, postButtonEnabled: Boolean(postBtn) };
            })()
          `);
          results[t.id] = { ok: true, ...state };
        } catch (_) {
          results[t.id] = { ok: false, dialogOpen: true, postButtonEnabled: false };
        }
      })
    );
    return { ok: true, results };
  });

  ipcMain.handle('group-view:click-post', async (_event, payload = {}) => {
    const target = resolveTargetGroupTab(payload || {});
    if (!target || target.view.webContents.isDestroyed()) {
      return { ok: false, error: 'View not active' };
    }
    const wc = target.view.webContents;
    try {
      target.status = 'auto_posting';
      target.statusMessage = 'Posting...';
      emitGroupTabsState();
      let attachedByClickPost = false;
      try {
        if (!wc.debugger.isAttached()) {
          wc.debugger.attach('1.3');
          attachedByClickPost = true;
        }
        await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => { });
        await wc.debugger.sendCommand('Page.setWebLifecycleState', { state: 'active' }).catch(() => { });
      } catch (_) { }

      const raceTimeout = (promise, ms) =>
        Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);

      let finalStatus = 'ready';
      let finalError = '';
      const t0 = Date.now();
      let clickAttempts = 0;
      let lastClickAt = 0;
      while (Date.now() - t0 < 22000) {
        const probe = await wc.executeJavaScript(`
          (() => {
            const dialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
              const t = (d.innerText || '').toLowerCase();
              return t.includes('create post') || Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]'));
            }) || null;
            if (!dialog) return { dialogOpen: false };
            const postBtn = Array.from(dialog.querySelectorAll('div[role="button"], button')).find((el) => {
              const t = (el.textContent || '').trim().toLowerCase();
              const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
              const disabled = el.getAttribute('aria-disabled') === 'true' || el.disabled;
              const r = el.getBoundingClientRect();
              return !disabled && r.width > 20 && r.height > 14 && (t === 'post' || aria === 'post');
            });
            if (!postBtn) return { dialogOpen: true, btnRect: null };
            postBtn.scrollIntoView({ block: 'center', behavior: 'instant' });
            const r = postBtn.getBoundingClientRect();
            return {
              dialogOpen: true,
              btnRect: { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) },
            };
          })()
        `).catch(() => ({ dialogOpen: true, btnRect: null }));

        if (!probe?.dialogOpen) {
          finalStatus = clickAttempts > 0 ? 'posted' : 'error';
          finalError = clickAttempts > 0 ? '' : 'Create post dialog closed';
          break;
        }
        if (probe.btnRect && (clickAttempts === 0 || (clickAttempts < 3 && Date.now() - lastClickAt >= 3200))) {
          clickAttempts += 1;
          lastClickAt = Date.now();
          if (wc.debugger.isAttached()) {
            await raceTimeout(
              (async () => {
                await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: probe.btnRect.x, y: probe.btnRect.y, button: 'none' }).catch(() => { });
                await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x: probe.btnRect.x, y: probe.btnRect.y, button: 'left', clickCount: 1 }).catch(() => { });
                await new Promise((r) => setTimeout(r, 60));
                await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x: probe.btnRect.x, y: probe.btnRect.y, button: 'left', clickCount: 1 }).catch(() => { });
              })(),
              2400
            );
          }
          if (!wc.debugger.isAttached() || clickAttempts >= 2) {
            await wc.executeJavaScript(`
              (() => {
                const dialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
                  const t = (d.innerText || '').toLowerCase();
                  return t.includes('create post') || Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]'));
                });
                const btn = dialog && Array.from(dialog.querySelectorAll('div[role="button"], button')).find((el) => {
                  const t = (el.textContent || '').trim().toLowerCase();
                  const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
                  const disabled = el.getAttribute('aria-disabled') === 'true' || el.disabled;
                  return !disabled && (t === 'post' || aria === 'post');
                });
                if (btn) btn.click();
              })()
            `).catch(() => { });
          }
        }
        await new Promise((r) => setTimeout(r, 380));
      }

      if (attachedByClickPost && !wc.isDestroyed() && wc.debugger.isAttached()) {
        await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => { });
        try { wc.debugger.detach(); } catch (_) { }
      }
      const res = {
        status: finalStatus === 'posted' ? 'posted' : finalStatus === 'error' ? 'error' : 'ready',
        error: finalStatus === 'posted' || finalStatus === 'error' ? finalError : 'Post dialog still open — review tab or click Post',
      };
      if (res?.status === 'posted') {
        target.status = 'posted';
        target.statusMessage = 'Posted ✓';
      } else if (res?.status === 'error') {
        target.status = 'error';
        target.statusMessage = res?.error || 'Post failed';
      } else {
        target.status = 'waiting_manual';
        target.statusMessage = 'Ready — click Post';
      }
      emitGroupTabsState();
      return { ok: true, tabId: target.id, ...(res || {}) };
    } catch (err) {
      target.status = 'error';
      target.statusMessage = err.message;
      emitGroupTabsState();
      return { ok: false, tabId: target.id, error: err.message };
    }
  });

  ipcMain.handle('group-view:fill-current', async (_event, payload = {}) => {
    const { tabId = '', windowId = '', canvasId = '', boxId = '', description, imageUrls, autoPublish, postAsType, pageId, pageName } = payload || {};
    const target = resolveTargetGroupTab({ tabId, windowId, canvasId, boxId });
    if (!target || target.view.webContents.isDestroyed()) {
      return { ok: false, status: 'error', error: 'Native group browser view is not open.' };
    }
    const wc = target.view.webContents;
    const myFillToken = ++target.fillToken;
    const isStale = () => myFillToken !== target.fillToken || Boolean(target.closed) || wc.isDestroyed();
    let debuggerAttachedByUs = false;
    target.isAutomatingFocus = true;
    target.lastAutomatedAt = Date.now();
    target.status = 'filling';
    target.statusMessage = 'Filling post...';
    emitGroupTabsState();
    try {
      const hasImages = Array.isArray(imageUrls) && imageUrls.length > 0;
      // Download images concurrently IN PARALLEL while the Facebook group page stabilizes (shared across tabs via cache)
      const imagesPromise = hasImages ? materializeGroupImages(imageUrls) : Promise.resolve([]);

      // Wait briefly for page DOM to stabilize if still loading
      const waitStart = Date.now();
      while (wc.isLoading() && Date.now() - waitStart < 12000) {
        if (isStale()) return { ok: false, tabId: target.id, status: 'cancelled' };
        await new Promise((r) => setTimeout(r, 200));
      }
      await new Promise((r) => setTimeout(r, 700));
      if (isStale()) return { ok: false, tabId: target.id, status: 'cancelled' };
      schedulePassiveGroupMemberCapture(wc, wc.getURL() || target.url, 50);

      try {
        const curWinMeta = groupSession.windows[getGroupWindowScopeKey(target.windowId, target.canvasId)];
        if (groupSession.visible && !curWinMeta?.occluded && target.id === groupSession.activeTabId) wc.focus();
      } catch (_) { }
      if (!wc.debugger.isAttached()) {
        wc.debugger.attach('1.3');
        debuggerAttachedByUs = true;
      }
      await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => { });
      await wc.debugger.sendCommand('Page.setWebLifecycleState', { state: 'active' }).catch(() => { });

      const raceCdp = (promise, ms = 2500) =>
        Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);

      const dispatchTrustedClick = async (x, y) => {
        await raceCdp(
          (async () => {
            await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
              type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: 'none',
            }).catch(() => { });
            await humanDelay(90, 170);
            await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
              type: 'mousePressed', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1,
            }).catch(() => { });
            await new Promise((r) => setTimeout(r, 55 + Math.round(Math.random() * 45)));
            await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
              type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1,
            }).catch(() => { });
          })(),
          2600
        );
      };

      // 1. Open Create Post dialog with retries, auto-scroll reveal + trusted CDP mouse clicks until mounted
      let dialogReady = false;
      let noCreateReason = '';
      const openStart = Date.now();
      let lastClickAttempt = 0;
      let scrollAttempts = 0;
      let lastScrollAt = 0;
      while (Date.now() - openStart < 12000 && !dialogReady) {
        if (isStale()) return { ok: false, status: 'cancelled' };
        const probe = await wc.executeJavaScript(`
          (() => {
            const isVisible = (el) => {
              if (!el) return false;
              const r = el.getBoundingClientRect();
              return r.width > 20 && r.height > 16;
            };
            const dialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
              const r = d.getBoundingClientRect();
              if (r.width < 220 || r.height < 140) return false;
              const ed = d.querySelector('div[role="textbox"][contenteditable="true"], [contenteditable="true"]');
              return Boolean(ed && isVisible(ed));
            });
            if (dialog) return { dialogOpen: true };

            const triggerPhrases = [
              'write something',
              'create a public post',
              'start a public post',
              'create a post',
              'create post',
              "what's on your mind",
              'share something',
              'sell something',
              'เขียนอะไร',
              'คุณกำลังคิดอะไรอยู่',
              'สร้างโพสต์',
            ];
            const candidates = Array.from(document.querySelectorAll('div[role="button"], button, span'));
            let bestBtn = null;
            for (const el of candidates) {
              const t = (el.textContent || '').trim().toLowerCase();
              const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
              const matched = triggerPhrases.some((p) => t === p || t.startsWith(p) || aria.includes(p));
              if (matched) {
                const btn = el.closest('[role="button"], button') || el;
                if (isVisible(btn)) {
                  const r = btn.getBoundingClientRect();
                  if (r.width >= 80 && r.height >= 24 && r.width < 950) { bestBtn = btn; break; }
                }
              }
            }
            if (!bestBtn) {
              const joinBtn = candidates.find((el) => {
                const t = (el.textContent || '').trim().toLowerCase();
                const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
                if (!(t === 'join group' || t === 'request to join' || t === 'cancel request' || t === 'เข้าร่วมกลุ่ม' || aria === 'join group' || aria === 'cancel request')) return false;
                const b = el.closest('[role="button"], button') || el;
                return isVisible(b) && b.getBoundingClientRect().top < 750;
              });
              const mainTxt = (document.querySelector('[role="main"]')?.innerText || '').toLowerCase();
              const restricted =
                mainTxt.includes("this content isn't available") ||
                mainTxt.includes("this page isn't available") ||
                mainTxt.includes('link may be broken') ||
                mainTxt.includes('only admins can post') ||
                mainTxt.includes('posting is turned off') ||
                mainTxt.includes('group is paused');
              return {
                dialogOpen: false,
                foundTrigger: false,
                notJoined: Boolean(joinBtn),
                restricted: Boolean(restricted),
              };
            }
            bestBtn.scrollIntoView({ block: 'center', behavior: 'instant' });
            const r = bestBtn.getBoundingClientRect();
            return {
              dialogOpen: false,
              foundTrigger: true,
              x: Math.round(r.left + r.width / 2),
              y: Math.round(r.top + r.height / 2),
            };
          })()
        `);

        if (probe?.dialogOpen) {
          dialogReady = true;
          break;
        }
        if (!probe?.foundTrigger) {
          if ((probe?.notJoined || probe?.restricted) && Date.now() - openStart >= 1500) {
            noCreateReason = probe.notJoined
              ? 'Group requires joining — skipped'
              : 'Posting unavailable in this group — skipped';
            break;
          }
          if (scrollAttempts >= 3 && Date.now() - openStart >= 5200) {
            noCreateReason = 'No Create Post box found — skipped';
            break;
          }
          if (scrollAttempts < 3 && Date.now() - lastScrollAt >= 1000) {
            scrollAttempts += 1;
            lastScrollAt = Date.now();
            await wc.executeJavaScript(`window.scrollBy(0, 340);`).catch(() => { });
          }
        } else if (probe?.foundTrigger && Date.now() - lastClickAttempt >= 1100) {
          lastClickAttempt = Date.now();
          await wc.executeJavaScript(`
            (() => {
              const isVisible = (el) => {
                if (!el) return false;
                const r = el.getBoundingClientRect();
                return r.width > 20 && r.height > 16;
              };
              const triggerPhrases = [
                'write something',
                'create a public post',
                'start a public post',
                'create a post',
                'create post',
                "what's on your mind",
                'share something',
                'sell something',
                'เขียนอะไร',
                'คุณกำลังคิดอะไรอยู่',
                'สร้างโพสต์',
              ];
              const candidates = Array.from(document.querySelectorAll('div[role="button"], button, span'));
              for (const el of candidates) {
                const t = (el.textContent || '').trim().toLowerCase();
                const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
                const matched = triggerPhrases.some((p) => t === p || t.startsWith(p) || aria.includes(p));
                if (matched) {
                  const btn = el.closest('[role="button"], button') || el;
                  if (isVisible(btn)) { btn.click(); break; }
                }
              }
            })()
          `).catch(() => { });
          await dispatchTrustedClick(probe.x, probe.y).catch(() => { });
        }
        await new Promise((r) => setTimeout(r, 300));
      }

      if (!dialogReady) {
        target.status = 'skipped';
        target.statusMessage = noCreateReason || 'No Create Post — skipped';
        emitGroupTabsState();
        return {
          ok: false,
          tabId: target.id,
          status: 'skipped',
          reason: 'no_create_post',
          error: noCreateReason || 'No Create Post box in this group — skipped',
        };
      }

      // 1a. If posting as a specific managed Facebook Page & the Group dialog shows an in-group "Posting as" / actor switcher, ensure Page is selected
      if (postAsType === 'page' && pageName) {
        await wc.executeJavaScript(`
          (async () => {
            const targetName = ${JSON.stringify(String(pageName || '').trim().toLowerCase())};
            const targetId = ${JSON.stringify(String(pageId || '').trim())};
            if (!targetName) return;
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const dialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
              const r = d.getBoundingClientRect();
              return r.width >= 220 && r.height >= 140 && Boolean(d.querySelector('div[role="textbox"][contenteditable="true"], [contenteditable="true"]'));
            });
            if (!dialog) return;
            // Look for an actor/identity selector button near the top of the Create Post dialog
            const headerBtns = Array.from(dialog.querySelectorAll('[role="button"], button')).filter((el) => {
              const r = el.getBoundingClientRect();
              const dRect = dialog.getBoundingClientRect();
              const aria = (el.getAttribute('aria-label') || '').toLowerCase();
              const txt = (el.textContent || '').trim().toLowerCase();
              const isNearTop = r.height > 14 && r.top >= dRect.top + 40 && r.top <= dRect.top + 165;
              const looksLikeActor = aria.includes('acting as') || aria.includes('posting as') || aria.includes('switch profile') || aria.includes('interact as') || (isNearTop && (el.querySelector('svg, img, image') && (el.getAttribute('aria-haspopup') === 'menu' || el.getAttribute('aria-haspopup') === 'listbox' || el.getAttribute('aria-haspopup') === 'dialog')));
              return looksLikeActor && !txt.includes('close') && !txt.includes('anonymous');
            });
            if (headerBtns.length === 0) return;
            const curText = (headerBtns[0].textContent || '').trim().toLowerCase();
            if (curText.includes(targetName)) return;
            headerBtns[0].click();
            await sleep(550);
            const menuItems = Array.from(document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menu"] [role="menuitemradio"], [role="listbox"] [role="option"], div[role="dialog"] [role="radio"], div[role="dialog"] [role="button"]'));
            const match = menuItems.find((item) => {
              const t = (item.textContent || '').trim().toLowerCase();
              const href = item.getAttribute?.('href') || item.querySelector?.('a')?.getAttribute?.('href') || '';
              return t.includes(targetName) || (targetId && href.includes(targetId));
            });
            if (match) {
              match.click();
              await sleep(600);
            } else {
              document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            }
          })()
        `).catch(() => { });
      }

      // 1b. Hydrate dialog buttons, click Photo/video if file input isn't in DOM yet, and mark file + editor nodes
      await new Promise((r) => setTimeout(r, 450));
      let prep = await wc.executeJavaScript(`
        (() => {
          document.querySelectorAll('[data-bave-gp-file]').forEach((el) => el.removeAttribute('data-bave-gp-file'));
          document.querySelectorAll('[data-bave-gp-editor]').forEach((el) => el.removeAttribute('data-bave-gp-editor'));
          const isVisible = (el) => {
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.width > 20 && r.height > 16;
          };
          const dialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
            const r = d.getBoundingClientRect();
            const ed = d.querySelector('div[role="textbox"][contenteditable="true"], [contenteditable="true"]');
            return r.width >= 220 && r.height >= 140 && ed && isVisible(ed);
          });
          if (!dialog) return { ok: false };

          const inputs = Array.from(dialog.querySelectorAll('input[type="file"]'));
          const fi =
            inputs.find((i) => i.multiple && (i.accept || '').includes('image')) ||
            inputs.find((i) => (i.accept || '').includes('image')) ||
            inputs[inputs.length - 1] ||
            null;
          if (fi) fi.setAttribute('data-bave-gp-file', '1');

          const ed = dialog.querySelector('div[role="textbox"][contenteditable="true"]') || dialog.querySelector('[contenteditable="true"]');
          let edRect = null;
          if (ed) {
            ed.setAttribute('data-bave-gp-editor', '1');
            const r = ed.getBoundingClientRect();
            edRect = { x: Math.round(r.left + Math.min(80, r.width / 2)), y: Math.round(r.top + Math.min(28, r.height / 2)) };
          }

          let photoBtnRect = null;
          if (!fi) {
            const pBtn = Array.from(dialog.querySelectorAll('[role="button"], button')).find((el) => {
              const a = ((el.getAttribute('aria-label') || '') + ' ' + (el.textContent || '')).toLowerCase();
              return isVisible(el) && (a.includes('photo/video') || a.includes('photo') || a.includes('image'));
            });
            if (pBtn) {
              pBtn.click();
              const pr = pBtn.getBoundingClientRect();
              photoBtnRect = { x: Math.round(pr.left + pr.width / 2), y: Math.round(pr.top + pr.height / 2) };
            }
          }
          return {
            ok: true,
            hasFileInput: Boolean(fi),
            isMultiple: Boolean(fi?.multiple),
            hasEditor: Boolean(ed),
            edRect,
            photoBtnRect,
          };
        })()
      `);

      if (hasImages && prep?.ok && !prep.hasFileInput && prep.photoBtnRect) {
        await dispatchTrustedClick(prep.photoBtnRect.x, prep.photoBtnRect.y).catch(() => { });
        const fWait = Date.now();
        while (Date.now() - fWait < 3500 && !prep.hasFileInput) {
          await new Promise((r) => setTimeout(r, 200));
          prep = await wc.executeJavaScript(`
            (() => {
              const dialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) =>
                Boolean(d.querySelector('[data-bave-gp-editor="1"]') || d.querySelector('div[role="textbox"][contenteditable="true"]'))
              );
              if (!dialog) return { ok: false, hasFileInput: false };
              const inputs = Array.from(dialog.querySelectorAll('input[type="file"]'));
              const fi =
                inputs.find((i) => i.multiple && (i.accept || '').includes('image')) ||
                inputs.find((i) => (i.accept || '').includes('image')) ||
                inputs[inputs.length - 1] ||
                null;
              if (fi) fi.setAttribute('data-bave-gp-file', '1');
              const ed = dialog.querySelector('[data-bave-gp-editor="1"]') || dialog.querySelector('div[role="textbox"][contenteditable="true"]');
              const r = ed ? ed.getBoundingClientRect() : null;
              return {
                ok: true,
                hasFileInput: Boolean(fi),
                isMultiple: Boolean(fi?.multiple),
                hasEditor: Boolean(ed),
                edRect: r ? { x: Math.round(r.left + Math.min(80, r.width / 2)), y: Math.round(r.top + Math.min(28, r.height / 2)) } : null,
              };
            })()
          `);
        }
      }

      if (!prep?.ok) {
        return { ok: false, status: 'error', error: 'Could not find Create Post dialog controls' };
      }

      if (isStale()) return { ok: false, status: 'cancelled' };
      // 2. Attach images natively via CDP DOM.setFileInputFiles
      let attachedCount = 0;
      const localPaths = await imagesPromise;
      if (localPaths.length > 0 && prep.hasFileInput) {
        const doc = await wc.debugger.sendCommand('DOM.getDocument', { depth: -1 });
        const q = await wc.debugger.sendCommand('DOM.querySelector', {
          nodeId: doc.root.nodeId,
          selector: 'input[data-bave-gp-file="1"]',
        });
        if (q?.nodeId) {
          const filesToAttach = prep.isMultiple ? localPaths : [localPaths[0]];
          await wc.debugger.sendCommand('DOM.setFileInputFiles', {
            nodeId: q.nodeId,
            files: filesToAttach,
          });
          attachedCount = filesToAttach.length;
          // Wait for Facebook to mount image preview thumbnails inside the dialog
          const thumbWait = Date.now();
          while (Date.now() - thumbWait < Math.min(4000, 1200 + attachedCount * 220)) {
            await new Promise((r) => setTimeout(r, 250));
            const previewReady = await wc.executeJavaScript(`
              (() => {
                const dialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) =>
                  Boolean(d.querySelector('[data-bave-gp-editor="1"]') || d.querySelector('div[role="textbox"][contenteditable="true"]'))
                );
                if (!dialog) return false;
                return Boolean(dialog.querySelector('img[src^="blob:"], img[src^="data:"], [aria-label*="Edit photo"], [aria-label*="Remove photo"], [aria-label*="Add photos"]'));
              })()
            `).catch(() => false);
            if (previewReady && Date.now() - thumbWait >= 900) break;
          }
        }
      }

      // 3. Fill content body + 1-by-1 #hashtags (selecting first Facebook autocomplete suggestion for each)
      const rawDescText = String(description || '').trim();
      const splitBodyAndHashtags = (txt) => {
        const lines = txt.split(/\r?\n/);
        const hashtags = [];
        const seen = new Set();
        const isTag = (tok) => /^#[\p{L}\p{M}\p{N}_]+$/u.test(tok) && /\p{L}/u.test(tok);
        const keptLines = [];
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) {
            keptLines.push(line);
            continue;
          }
          const tokens = trimmed.split(/\s+/);
          if (tokens.length > 0 && tokens.every((t) => isTag(t.replace(/[,;]+$/, '')))) {
            for (const t of tokens) {
              const clean = t.replace(/[,;]+$/, '');
              const key = clean.toLowerCase();
              if (!seen.has(key)) { seen.add(key); hashtags.push(clean); }
            }
          } else {
            // Also check trailing hashtag cluster at end of a line
            const endTokens = [];
            const rest = [...tokens];
            while (rest.length > 0 && isTag(rest[rest.length - 1].replace(/[,;]+$/, ''))) {
              endTokens.unshift(rest.pop().replace(/[,;]+$/, ''));
            }
            if (endTokens.length >= 2) {
              for (const clean of endTokens) {
                const key = clean.toLowerCase();
                if (!seen.has(key)) { seen.add(key); hashtags.push(clean); }
              }
              keptLines.push(rest.join(' '));
            } else {
              keptLines.push(line);
            }
          }
        }
        return { body: keptLines.join('\n').trim(), hashtags };
      };

      if (rawDescText && prep.hasEditor) {
        const { body: bodyText, hashtags } = splitBodyAndHashtags(rawDescText);
        const curEdRect = await wc.executeJavaScript(`
          (() => {
            const ed = document.querySelector('[data-bave-gp-editor="1"]');
            if (!ed) return null;
            ed.focus();
            ed.click();
            const r = ed.getBoundingClientRect();
            return { x: Math.round(r.left + Math.min(80, r.width / 2)), y: Math.round(r.top + Math.min(28, r.height / 2)) };
          })()
        `).catch(() => prep.edRect);
        if (curEdRect) {
          await dispatchTrustedClick(curEdRect.x, curEdRect.y).catch(() => { });
        }
        await new Promise((r) => setTimeout(r, 220));

        const sendKey = async (key, code, vk) => {
          await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
            type: 'keyDown',
            key,
            code,
            windowsVirtualKeyCode: vk,
            nativeVirtualKeyCode: vk,
          });
          await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
            type: 'keyUp',
            key,
            code,
            windowsVirtualKeyCode: vk,
            nativeVirtualKeyCode: vk,
          });
        };

        // 3a. Insert main content body first
        if (bodyText) {
          await wc.debugger.sendCommand('Input.insertText', { text: bodyText });
          await new Promise((r) => setTimeout(r, 320));

          const editorLen = await wc.executeJavaScript(`
            (() => {
              const ed = document.querySelector('[data-bave-gp-editor="1"]');
              return ed ? (ed.innerText || '').trim().length : 0;
            })()
          `);
          if (editorLen < Math.min(5, bodyText.length)) {
            await wc.executeJavaScript(`
              (() => {
                const ed = document.querySelector('[data-bave-gp-editor="1"]');
                if (!ed) return;
                ed.focus();
                const text = ${JSON.stringify(bodyText)};
                try {
                  const dt = new DataTransfer();
                  dt.setData('text/plain', text);
                  ed.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
                } catch (_) {}
              })()
            `);
            await new Promise((r) => setTimeout(r, 250));
          }
        }

        // 3b. Insert each #hashtag one by one, wait for Facebook dropdown, select the first suggestion, and repeat
        if (hashtags.length > 0) {
          if (bodyText) {
            await sendKey('Enter', 'Enter', 13);
            await new Promise((r) => setTimeout(r, 120));
            await sendKey('Enter', 'Enter', 13);
            await new Promise((r) => setTimeout(r, 150));
          }

          for (let hIdx = 0; hIdx < hashtags.length; hIdx++) {
            const tag = hashtags[hIdx];
            await wc.debugger.sendCommand('Input.insertText', { text: tag });

            // Poll up to 2000ms for Facebook's hashtag autocomplete dropdown to appear
            const optionRect = await wc.executeJavaScript(`
              (async () => {
                const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
                const t0 = Date.now();
                while (Date.now() - t0 < 2000) {
                  const options = Array.from(
                    document.querySelectorAll('[role="listbox"] [role="option"], ul[role="listbox"] li, div[role="listbox"] div[role="option"]')
                  ).filter((el) => {
                    const r = el.getBoundingClientRect();
                    return r.width > 40 && r.height > 16;
                  });
                  if (options.length > 0) {
                    const r = options[0].getBoundingClientRect();
                    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
                  }
                  await sleep(120);
                }
                return null;
              })()
            `);

            if (optionRect) {
              // First suggestion is already highlighted -> send real Enter key!
              await sendKey('Enter', 'Enter', 13);
              await new Promise((r) => setTimeout(r, 300));

              // If dropdown is still open, click the first suggestion with a trusted CDP mouse click
              const stillOpen = await wc.executeJavaScript(`
                (() => Array.from(
                  document.querySelectorAll('[role="listbox"] [role="option"], ul[role="listbox"] li, div[role="listbox"] div[role="option"]')
                ).some((el) => {
                  const r = el.getBoundingClientRect();
                  return r.width > 40 && r.height > 16;
                }))()
              `);
              if (stillOpen) {
                await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x: optionRect.x, y: optionRect.y, button: 'left', clickCount: 1 });
                await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x: optionRect.x, y: optionRect.y, button: 'left', clickCount: 1 });
                await new Promise((r) => setTimeout(r, 300));
              }
            } else {
              await new Promise((r) => setTimeout(r, 150));
            }

            if (hIdx < hashtags.length - 1) {
              const needsSpace = await wc.executeJavaScript(`
                (() => {
                  const ed = document.querySelector('[data-bave-gp-editor="1"]');
                  const txt = ed ? (ed.innerText || '') : '';
                  return txt.length > 0 && !/\\s$/.test(txt);
                })()
              `);
              if (needsSpace) {
                await wc.debugger.sendCommand('Input.insertText', { text: ' ' });
              }
              await new Promise((r) => setTimeout(r, 160));
            }
          }
        }
      }

      // 4. Auto-Publish if enabled (using trusted CDP click + waiting for dialog close), otherwise leave open for Manual posting
      if (autoPublish) {
        target.status = 'auto_posting';
        target.statusMessage = 'Clicking Post...';
        emitGroupTabsState();
        await new Promise((r) => setTimeout(r, 650));

        let finalStatus = 'ready';
        let finalError = '';
        const t0 = Date.now();
        let clickAttempts = 0;
        let lastClickAt = 0;

        while (Date.now() - t0 < 22000) {
          if (isStale()) return { ok: false, tabId: target.id, status: 'cancelled' };
          const probe = await wc.executeJavaScript(`
            (() => {
              const dialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
                const t = (d.innerText || '').toLowerCase();
                return t.includes('create post') || Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]'));
              }) || null;
              if (!dialog) return { dialogOpen: false };
              const postBtn = Array.from(dialog.querySelectorAll('div[role="button"], button')).find((el) => {
                const t = (el.textContent || '').trim().toLowerCase();
                const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
                const disabled = el.getAttribute('aria-disabled') === 'true' || el.disabled;
                const r = el.getBoundingClientRect();
                return !disabled && r.width > 20 && r.height > 14 && (t === 'post' || aria === 'post');
              });
              if (!postBtn) return { dialogOpen: true, btnRect: null };
              postBtn.scrollIntoView({ block: 'center', behavior: 'instant' });
              const r = postBtn.getBoundingClientRect();
              return {
                dialogOpen: true,
                btnRect: { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) },
              };
            })()
          `).catch(() => ({ dialogOpen: true, btnRect: null }));

          if (!probe?.dialogOpen) {
            finalStatus = clickAttempts > 0 ? 'posted' : 'error';
            finalError = clickAttempts > 0 ? '' : 'Dialog closed unexpectedly';
            break;
          }
          if (probe.btnRect && (clickAttempts === 0 || (clickAttempts < 3 && Date.now() - lastClickAt >= 3200))) {
            clickAttempts += 1;
            lastClickAt = Date.now();
            if (wc.debugger.isAttached()) {
              await dispatchTrustedClick(probe.btnRect.x, probe.btnRect.y).catch(() => { });
            }
            if (!wc.debugger.isAttached() || clickAttempts >= 2) {
              await wc.executeJavaScript(`
                (() => {
                  const dialog = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
                    const t = (d.innerText || '').toLowerCase();
                    return t.includes('create post') || Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]'));
                  });
                  const btn = dialog && Array.from(dialog.querySelectorAll('div[role="button"], button')).find((el) => {
                    const t = (el.textContent || '').trim().toLowerCase();
                    const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
                    const disabled = el.getAttribute('aria-disabled') === 'true' || el.disabled;
                    return !disabled && (t === 'post' || aria === 'post');
                  });
                  if (btn) btn.click();
                })()
              `).catch(() => { });
            }
          }
          await new Promise((r) => setTimeout(r, 400));
        }

        if (isStale()) return { ok: false, tabId: target.id, status: 'cancelled' };
        target.attachedCount = attachedCount;
        if (finalStatus === 'posted') {
          target.status = 'posted';
          target.statusMessage = 'Posted ✓';
        } else if (finalStatus === 'error') {
          target.status = 'error';
          target.statusMessage = finalError || 'Auto-post failed';
        } else {
          target.status = 'waiting_manual';
          target.statusMessage = 'Ready — click Post';
        }
        emitGroupTabsState();
        return {
          ok: true,
          tabId: target.id,
          attachedCount,
          status: target.status === 'posted' ? 'posted' : target.status === 'error' ? 'error' : 'ready',
          error: finalError,
        };
      }

      if (debuggerAttachedByUs && myFillToken === target.fillToken && !wc.isDestroyed() && wc.debugger.isAttached()) {
        try { wc.debugger.detach(); } catch (_) { }
        debuggerAttachedByUs = false;
      }

      // Show sleek frosted-dark top-right toast inside the Facebook page for Manual mode
      await wc.executeJavaScript(`
        (() => {
          let el = document.getElementById('bave-gp-ready-banner');
          if (!el) {
            el = document.createElement('div');
            el.id = 'bave-gp-ready-banner';
            el.style.cssText = 'position:fixed;top:16px;right:20px;z-index:2147483647;min-width:250px;max-width:330px;padding:11px 14px;border-radius:12px;background:rgba(20,23,28,0.92);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(16,185,129,0.28);box-shadow:0 16px 40px rgba(0,0,0,0.52);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",Segoe UI,Roboto,sans-serif;display:flex;align-items:center;gap:11px;pointer-events:none;';
            document.body.appendChild(el);
          }
          el.innerHTML = '<div style="width:28px;height:28px;border-radius:8px;background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.32);display:flex;align-items:center;justify-content:center;flex-shrink:0;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10B981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></div><div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:2px;"><span style="font-size:12.5px;font-weight:600;color:#F8FAFC;">Ready to Post</span><span style="font-size:11.5px;color:#94A3B8;">' + ${JSON.stringify(`${attachedCount} photo${attachedCount === 1 ? '' : 's'} & caption attached`)} + '</span></div>';
        })()
      `).catch(() => { });

      target.attachedCount = attachedCount;
      target.status = 'waiting_manual';
      target.statusMessage = `Ready (${attachedCount} photos)`;
      emitGroupTabsState();
      return { ok: true, tabId: target.id, status: 'ready', attachedCount };
    } catch (err) {
      if (myFillToken === target.fillToken) {
        target.status = 'error';
        target.statusMessage = err?.message || 'Fill error';
        emitGroupTabsState();
      }
      return { ok: false, tabId: target.id, status: 'error', error: err.message };
    } finally {
      target.isAutomatingFocus = false;
      target.lastAutomatedAt = Date.now();
      if (debuggerAttachedByUs && myFillToken === target.fillToken && !wc.isDestroyed() && wc.debugger.isAttached()) {
        await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => { });
        try { wc.debugger.detach(); } catch (_) { }
        debuggerAttachedByUs = false;
      }
    }
  });

  // ── Isolated Group Post Per-Node / Per-Account Facebook Login & Multi-Group Runner ────────
  const getGroupPartition = (boxId, profileKey = '') => {
    const pk = String(profileKey || '').trim().toLowerCase();
    if (pk) {
      return `persist:insite-profile-${pk.replace(/[^a-z0-9_-]/g, '_')}`;
    }
    return `persist:group-post-${String(boxId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  };

  const applyPartitionCookies = async (ses, cookies) => {
    if (!Array.isArray(cookies) || cookies.length === 0) return 0;
    let applied = 0;
    const valid = cookies.filter((c) => c && c.name && c.value !== undefined && c.domain);
    const BATCH_SIZE = 40;
    for (let i = 0; i < valid.length; i += BATCH_SIZE) {
      const batch = valid.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (c) => {
          const rawDomain = String(c.domain || '');
          const cleanHost = rawDomain.replace(/^\./, '');
          if (!cleanHost) return;
          const cookieName = String(c.name);
          const nowSec = Date.now() / 1000;
          const rawExp = c.expires && Number(c.expires) > 0 ? Number(c.expires) : c.expirationDate ? Number(c.expirationDate) : undefined;
          if (rawExp && rawExp <= nowSec) return;
          const rawSameSite = String(c.sameSite || '').toLowerCase();
          const sameSite = rawSameSite === 'none'
            ? 'no_restriction'
            : ['no_restriction', 'lax', 'strict'].includes(rawSameSite)
              ? rawSameSite
              : undefined;
          const secure =
            cookieName.startsWith('__Host-') || cookieName.startsWith('__Secure-') || sameSite === 'no_restriction'
              ? true
              : (c.secure !== undefined ? Boolean(c.secure) : true);
          const scheme = secure ? 'https' : 'http';
          const isHostOnly = Boolean(c.hostOnly) || cookieName.startsWith('__Host-') || !rawDomain.startsWith('.');
          const cookiePath = cookieName.startsWith('__Host-') ? '/' : (c.path || '/');
          try {
            await ses.cookies.set({
              url: `${scheme}://${cleanHost}${cookiePath}`,
              name: cookieName,
              value: String(c.value),
              domain: isHostOnly ? undefined : rawDomain,
              path: cookiePath,
              secure,
              httpOnly: Boolean(c.httpOnly),
              sameSite,
              expirationDate: rawExp,
            });
            applied++;
          } catch (_) { }
        })
      );
    }
    await ses.cookies.flushStore().catch(() => { });
    return applied;
  };

  const ensurePartitionPostingIdentity = async (ses, { postAsType, pageId } = {}) => {
    const cookies = await ses.cookies.get({ domain: 'facebook.com' });
    const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
    const currentIUser = cookies.find((c) => c.name === 'i_user' && c.value)?.value || '';

    if (postAsType === 'page' && pageId && String(pageId) !== String(cUser)) {
      const targetId = String(pageId).trim();
      if (currentIUser === targetId) return { ok: true, activePageId: targetId, switched: false };
      await ses.cookies.set({
        url: 'https://www.facebook.com',
        name: 'i_user',
        value: targetId,
        domain: '.facebook.com',
        path: '/',
        secure: true,
        httpOnly: false,
        sameSite: 'no_restriction',
      }).catch(() => { });
      await ses.cookies.flushStore().catch(() => { });
      return { ok: true, activePageId: targetId, switched: true };
    }

    // Direct Personal Account mode -> clear any active Page i_user cookie
    if (currentIUser) {
      for (const removeUrl of ['https://www.facebook.com', 'https://facebook.com', 'https://m.facebook.com', 'https://web.facebook.com']) {
        await ses.cookies.remove(removeUrl, 'i_user').catch(() => { });
      }
      await ses.cookies.flushStore().catch(() => { });
      return { ok: true, activePageId: '', switched: true };
    }
    return { ok: true, activePageId: '', switched: false };
  };

  const discoverFacebookAccountAndPages = async (partition) => {
    const ses = session.fromPartition(partition);
    const cookies = await ses.cookies.get({ domain: 'facebook.com' });
    const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
    const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
    const activePageId = cookies.find((c) => c.name === 'i_user' && c.value)?.value || '';
    if (!cUser || !hasXs) {
      return { ok: false, error: 'Facebook account not logged in.', cUser: '', accountName: '', pages: [] };
    }

    // Temporarily inspect under personal account if i_user is active so /pages/?category=your_pages renders managed pages cleanly, then restore i_user
    if (activePageId) {
      await ensurePartitionPostingIdentity(ses, { postAsType: 'account' }).catch(() => { });
    }

    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 860,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        partition,
      },
    });

    try {
      await win.loadURL('https://www.facebook.com/pages/?category=your_pages').catch(() => { });
      await new Promise((r) => setTimeout(r, 2200));

      const pageExtract = await win.webContents.executeJavaScript(`
        (async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const cUser = ${JSON.stringify(cUser)};
          let accountName = '';
          const discovered = new Map();
          const addCandidate = (id, name, url, avatar, source) => {
            const cleanName = String(name || '').replace(/\\s+/g, ' ').trim();
            const cleanId = String(id || '').trim();
            if (!cleanName || cleanName.length < 2) return;
            if (cleanId && cleanId === String(cUser)) {
              if (!accountName) accountName = cleanName;
              return;
            }
            const bad = ['see all profiles', 'meta business suite', 'create new page', 'create page', 'switch now', 'switch', 'promote', 'view page', 'pages you manage', 'learn more', 'discover', 'liked pages', 'invites'];
            if (bad.includes(cleanName.toLowerCase())) return;
            const key = cleanId || cleanName.toLowerCase();
            const existing = discovered.get(key) || {};
            discovered.set(key, {
              id: cleanId || existing.id || '',
              name: cleanName.length > (existing.name || '').length ? cleanName : (existing.name || cleanName),
              url: url || existing.url || (cleanId ? ('https://www.facebook.com/profile.php?id=' + cleanId) : ''),
              avatar: avatar || existing.avatar || '',
              source: existing.source || source || 'dom',
            });
          };

          // 1. Scan embedded Relay/JSON scripts for CurrentUserInitialData & managed profiles/pages
          const scripts = Array.from(document.querySelectorAll('script'));
          for (const s of scripts) {
            const txt = s.textContent || '';
            if (!txt || txt.length < 40) continue;
            const accMatch = txt.match(/"ACCOUNT_ID":"(\\d+)"/);
            const nameMatch = txt.match(/"NAME":"((?:[^"\\\\]|\\\\.)*)"/);
            if (nameMatch && (!accMatch || accMatch[1] === cUser) && !accountName) {
              try { accountName = JSON.parse('"' + nameMatch[1] + '"'); } catch (_) {}
            }
            if (txt.includes('additional_profile') || txt.includes('delegate_page') || txt.includes('CometProfileSwitcher') || txt.includes('admined_pages') || txt.includes('profile_switcher')) {
              const rx = /"__typename":"(?:Page|User|ProfilePlusDelegatePage)"[^{}]*?"id":"(\\d+)"[^{}]*?"name":"((?:[^"\\\\]|\\\\.)*)"/g;
              let m;
              while ((m = rx.exec(txt)) !== null) {
                try {
                  const nm = JSON.parse('"' + m[2] + '"');
                  addCandidate(m[1], nm, '', '', 'relay_json');
                } catch (_) {}
              }
              const rx2 = /"id":"(\\d+)"[^{}]{0,220}?"name":"((?:[^"\\\\]|\\\\.)*)"[^{}]{0,220}?"__typename":"(?:Page|ProfilePlusDelegatePage)"/g;
              while ((m = rx2.exec(txt)) !== null) {
                try {
                  const nm = JSON.parse('"' + m[2] + '"');
                  addCandidate(m[1], nm, '', '', 'relay_json2');
                } catch (_) {}
              }
            }
          }

          // Helper to walk React fiber props for profile/page id attached to a DOM node
          const findIdInReactFiber = (el) => {
            if (!el) return '';
            const keys = Object.keys(el);
            const fKey = keys.find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactProps$'));
            if (!fKey) return '';
            let node = el[fKey];
            const visited = new Set();
            const stack = [{ obj: node, depth: 0 }];
            while (stack.length > 0) {
              const { obj, depth } = stack.pop();
              if (!obj || typeof obj !== 'object' || visited.has(obj) || depth > 8) continue;
              visited.add(obj);
              const candidateKeys = ['profileID', 'profileId', 'pageID', 'pageId', 'targetID', 'additionalProfileID', 'delegatePageID', 'id'];
              for (const ck of candidateKeys) {
                const v = obj[ck];
                if (typeof v === 'string' && /^\\d{6,20}$/.test(v) && v !== cUser) return v;
              }
              if (obj.memoizedProps) stack.push({ obj: obj.memoizedProps, depth: depth + 1 });
              if (obj.child) stack.push({ obj: obj.child, depth: depth + 2 });
              if (obj.return && depth < 4) stack.push({ obj: obj.return, depth: depth + 1 });
              for (const k of Object.keys(obj)) {
                if (k === 'children' || k === 'return' || k === 'alternate' || k === '_owner') continue;
                const val = obj[k];
                if (val && typeof val === 'object' && depth < 6) stack.push({ obj: val, depth: depth + 1 });
              }
            }
            return '';
          };

          // 2. Parse /pages/?category=your_pages DOM list cards
          const mainEl = document.querySelector('div[role="main"]') || document.body;
          const switchBtns = Array.from(mainEl.querySelectorAll('[role="button"], button, a')).filter((el) => {
            const t = (el.textContent || '').trim().toLowerCase();
            return t === 'switch now' || t === 'switch' || (el.getAttribute('aria-label') || '').toLowerCase().includes('switch into');
          });
          for (const btn of switchBtns) {
            const card = btn.closest('div[style], li, article') || btn.parentElement?.parentElement?.parentElement;
            if (!card) continue;
            const link = Array.from(card.querySelectorAll('a[href]')).find((a) => !/facebook\\.com\\/(pages|ads|business|help)/i.test(a.href));
            const href = link?.href || '';
            const idMatch = href.match(/[?&]id=(\\d+)|\\/(\\d{8,20})(?:\\/|$|\\?)/);
            const id = idMatch ? (idMatch[1] || idMatch[2]) : findIdInReactFiber(btn) || findIdInReactFiber(card);
            const img = card.querySelector('img[src], image');
            const avatar = img?.getAttribute('src') || img?.getAttribute('xlink:href') || '';
            const aria = btn.getAttribute('aria-label') || '';
            let name = aria.replace(/^switch into\\s+/i, '').trim();
            if (!name || name.length < 2) {
              const titleNode = link || card.querySelector('h2, h3, strong, span[dir="auto"]');
              name = (titleNode?.textContent || '').trim();
            }
            addCandidate(id, name, href, avatar, 'pages_dom');
          }

          // 3. Also inspect Facebook's top-right Profile Switcher ("Your profile" -> "See all profiles") for New Pages Experience profiles
          const profileBtn =
            document.querySelector('div[role="banner"] [aria-label="Your profile"]') ||
            document.querySelector('div[role="banner"] [aria-label*="Account controls"]') ||
            document.querySelector('div[role="banner"] [aria-label*="Account"]');
          if (profileBtn) {
            profileBtn.click();
            await sleep(900);
            const seeAllBtn = Array.from(document.querySelectorAll('[role="menu"] [role="button"], [role="dialog"] [role="button"], [role="menu"] a, [role="dialog"] [role="menuitem"]')).find((el) => {
              const t = (el.textContent || '').trim().toLowerCase();
              return t.includes('see all profiles') || t.includes('switch profile') || t.includes('all profiles');
            });
            if (seeAllBtn) {
              seeAllBtn.click();
              await sleep(1200);
            }
            const switcherItems = Array.from(document.querySelectorAll('[role="dialog"] [role="button"], [role="dialog"] [role="menuitemradio"], [role="dialog"] [role="radio"], [role="menu"] [role="menuitem"], [role="menu"] [role="menuitemradio"]'));
            for (const row of switcherItems) {
              const r = row.getBoundingClientRect();
              if (r.width < 120 || r.height < 32) continue;
              const txtLines = (row.innerText || '').split('\\n').map((s) => s.trim()).filter(Boolean);
              if (txtLines.length === 0) continue;
              const rowName = txtLines[0];
              const rowSub = txtLines.slice(1).join(' ').toLowerCase();
              const looksLikeProfile = Boolean(row.querySelector('img, image')) || rowSub.includes('page') || rowSub.includes('notification') || row.getAttribute('role') === 'menuitemradio' || row.getAttribute('role') === 'radio';
              if (!looksLikeProfile) continue;
              if (/settings|privacy|help|support|display|accessibility|feedback|log out|create new profile|meta/i.test(rowName)) continue;
              const img = row.querySelector('img[src], image');
              const avatar = img?.getAttribute('src') || img?.getAttribute('xlink:href') || '';
              const id = findIdInReactFiber(row) || '';
              if (!accountName && !rowSub.includes('page') && rowName === txtLines[0] && switcherItems.indexOf(row) <= 1) {
                // Keep first personal account label as fallback accountName if needed
              }
              addCandidate(id, rowName, '', avatar, 'switcher');
            }
          }

          const pages = Array.from(discovered.values()).filter((p) => p.name && (!accountName || p.name !== accountName || (p.id && p.id !== cUser)));
          return { accountName, pages };
        })()
      `).catch(() => ({ accountName: '', pages: [] }));

      return {
        ok: true,
        cUser,
        accountName: String(pageExtract?.accountName || '').trim(),
        activePageId,
        pages: Array.isArray(pageExtract?.pages) ? pageExtract.pages : [],
      };
    } catch (err) {
      return { ok: false, error: err.message, cUser, accountName: '', pages: [] };
    } finally {
      if (activePageId) {
        await ensurePartitionPostingIdentity(ses, { postAsType: 'page', pageId: activePageId }).catch(() => { });
      }
      if (!win.isDestroyed()) win.close();
    }
  };

  ipcMain.handle('group-post:get-status', async (_event, { boxId, profileKey } = {}) => {
    try {
      const ses = session.fromPartition(getGroupPartition(boxId, profileKey));
      const cookies = await ses.cookies.get({ domain: 'facebook.com' });
      const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const iUser = cookies.find((c) => c.name === 'i_user' && c.value)?.value || '';
      const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
      return { connected: Boolean(cUser && hasXs), cUser, iUser };
    } catch (err) {
      return { connected: false, cUser: '', iUser: '', error: err.message };
    }
  });

  ipcMain.handle('group-post:get-pages', async (_event, { boxId, profileKey } = {}) => {
    return await discoverFacebookAccountAndPages(getGroupPartition(boxId, profileKey));
  });

  ipcMain.handle('group-post:get-cookies', async (_event, { boxId, profileKey } = {}) => {
    try {
      const ses = session.fromPartition(getGroupPartition(boxId, profileKey));
      const cookies = await ses.cookies.get({ domain: 'facebook.com' });
      const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
      return { ok: Boolean(cUser && hasXs), cUser, cookies };
    } catch (err) {
      return { ok: false, error: err.message, cookies: [] };
    }
  });

  ipcMain.handle('group-post:set-cookies', async (_event, { boxId, cookies, profileKey } = {}) => {
    try {
      const ses = session.fromPartition(getGroupPartition(boxId, profileKey));
      await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers'] }).catch(() => { });
      // Copy auth cookies without any leftover i_user from another node so each node starts cleanly as the base account or picks its own page
      const filtered = Array.isArray(cookies) ? cookies.filter((c) => c && c.name !== 'i_user') : [];
      await applyPartitionCookies(ses, filtered);
      await syncGroupAuthToCompanion(boxId, ses);
      const nextCookies = await ses.cookies.get({ domain: 'facebook.com' });
      const cUser = nextCookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const hasXs = nextCookies.some((c) => c.name === 'xs' && c.value);
      return { ok: Boolean(cUser && hasXs), connected: Boolean(cUser && hasXs), cUser };
    } catch (err) {
      return { ok: false, connected: false, error: err.message };
    }
  });

  ipcMain.handle('group-post:switch-identity', async (_event, { boxId, profileKey, postAsType, pageId, pageName } = {}) => {
    try {
      const ses = session.fromPartition(getGroupPartition(boxId, profileKey));
      return await ensurePartitionPostingIdentity(ses, { postAsType, pageId, pageName });
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('group-post:logout', async (_event, { boxId, profileKey } = {}) => {
    try {
      const ses = session.fromPartition(getGroupPartition(boxId, profileKey));
      await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers'] });
      await ses.cookies.flushStore().catch(() => { });
      await fetch('http://127.0.0.1:9224/group-post/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boxId }),
        signal: AbortSignal.timeout(3000),
      }).catch(() => { });
      return { ok: true, connected: false };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('group-post:open-login', async (_event, { boxId, profileKey } = {}) => {
    const partition = getGroupPartition(boxId, profileKey);
    const ses = session.fromPartition(partition);
    try {
      ses.setUserAgent(getCleanChromeUserAgent(ses));
    } catch (_) { }

    return new Promise((resolve) => {
      let settled = false;
      const loginWin = new BrowserWindow({
        width: 1020,
        height: 800,
        title: `Facebook Login — Group Post (${boxId})`,
        backgroundColor: '#0b0f17',
        autoHideMenuBar: true,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          partition,
        },
      });
      try {
        loginWin.webContents.setUserAgent(getCleanChromeUserAgent(loginWin.webContents.session));
      } catch (_) { }

      const finish = (result) => {
        if (settled) return;
        settled = true;
        insiteFbStatusCache.delete(partition);
        clearInterval(pollTimer);
        if (!loginWin.isDestroyed()) loginWin.close();
        resolve(result);
      };

      const checkCookies = async () => {
        if (settled || loginWin.isDestroyed()) return;
        try {
          const cookies = await ses.cookies.get({ domain: 'facebook.com' });
          const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
          const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
          if (cUser && hasXs) {
            await syncGroupAuthToCompanion(boxId, ses);
            setTimeout(() => finish({ connected: true, cUser }), 500);
          }
        } catch (_) { }
      };

      const pollTimer = setInterval(checkCookies, 1200);
      loginWin.webContents.on('did-navigate', checkCookies);
      loginWin.webContents.on('did-finish-load', checkCookies);
      loginWin.on('closed', () => {
        if (!settled) {
          settled = true;
          clearInterval(pollTimer);
          resolve({ connected: false, cUser: '', closed: true });
        }
      });

      loginWin.loadURL('https://www.facebook.com/login');
    });
  });

  ipcMain.handle('group-post:run', async (_event, { boxId, profileKey, groupUrls, description, imageUrls, autoPublish, postAsType, pageId, pageName }) => {
    const partition = getGroupPartition(boxId, profileKey);
    const ses = session.fromPartition(partition);
    const cookies = await ses.cookies.get({ domain: 'facebook.com' });
    const hasAuth = cookies.some((c) => c.name === 'c_user' && c.value) && cookies.some((c) => c.name === 'xs' && c.value);
    if (!hasAuth) {
      return { ok: false, error: 'Facebook account not logged in for this Group Post box.', results: [] };
    }

    await ensurePartitionPostingIdentity(ses, { postAsType, pageId, pageName }).catch(() => { });

    const urls = Array.isArray(groupUrls) ? groupUrls.filter(Boolean) : [];
    if (urls.length === 0) {
      return { ok: false, error: 'No Facebook Group URLs configured.', results: [] };
    }

    const runWin = new BrowserWindow({
      width: 1120,
      height: 820,
      title: `Group Post Runner (${boxId})`,
      backgroundColor: '#0b0f17',
      autoHideMenuBar: true,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        partition,
      },
    });
    try {
      runWin.webContents.setUserAgent(getCleanChromeUserAgent(runWin.webContents.session));
    } catch (_) { }

    const results = [];
    for (const groupUrl of urls) {
      if (runWin.isDestroyed()) break;
      try {
        await runWin.loadURL(groupUrl);
        await new Promise((r) => setTimeout(r, 2200));

        const res = await runWin.webContents.executeJavaScript(`
          (async () => {
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const desc = ${JSON.stringify(String(description || ''))};
            const imgs = ${JSON.stringify(Array.isArray(imageUrls) ? imageUrls : [])};
            const shouldPost = ${Boolean(autoPublish)};

            const findDialog = () => Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
              const t = (d.innerText || '').toLowerCase();
              return t.includes('create post') || Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]'));
            }) || null;

            let dialog = findDialog();
            if (!dialog) {
              const trigger = Array.from(document.querySelectorAll('div[role="button"], button, span')).find((el) => {
                const t = (el.textContent || '').trim().toLowerCase();
                return t === 'write something...' || t.startsWith('write something') || t.includes('create a public post');
              });
              const btn = trigger?.closest('[role="button"], button') || trigger;
              if (btn) btn.click();
              const t0 = Date.now();
              while (Date.now() - t0 < 6000) {
                dialog = findDialog();
                if (dialog) break;
                await sleep(250);
              }
            }
            if (!dialog) return { status: 'error', error: 'Create post dialog did not open' };

            if (imgs.length > 0) {
              const findFileInput = () =>
                Array.from(dialog.querySelectorAll('input[type="file"]')).find((i) => (i.accept || '').includes('image') || !i.accept) ||
                Array.from(document.querySelectorAll('div[role="dialog"] input[type="file"]')).pop() ||
                null;
              let fi = findFileInput();
              if (!fi) {
                const pBtn = Array.from(dialog.querySelectorAll('[role="button"], button')).find((el) => {
                  const a = (el.getAttribute('aria-label') || '').toLowerCase();
                  return a.includes('photo/video') || a.includes('photo') || a.includes('image');
                });
                if (pBtn) {
                  pBtn.click();
                  const f0 = Date.now();
                  while (Date.now() - f0 < 2500) {
                    fi = findFileInput();
                    if (fi) break;
                    await sleep(150);
                  }
                }
              }
              if (fi) {
                const dt = new DataTransfer();
                for (let i = 0; i < imgs.length; i++) {
                  try {
                    const r = await fetch(imgs[i]);
                    const b = await r.blob();
                    const ext = (b.type || '').includes('png') ? 'png' : 'jpg';
                    dt.items.add(new File([b], 'group_img_' + (i + 1) + '.' + ext, { type: b.type || 'image/jpeg' }));
                  } catch {}
                }
                if (dt.files.length > 0) {
                  fi.files = dt.files;
                  fi.dispatchEvent(new Event('change', { bubbles: true }));
                  await sleep(1200);
                }
              }
            }

            if (desc) {
              const ed = dialog.querySelector('div[role="textbox"][contenteditable="true"]') || dialog.querySelector('[contenteditable="true"]');
              if (ed) {
                ed.focus();
                ed.click();
                await sleep(120);
                try {
                  const dt = new DataTransfer();
                  dt.setData('text/plain', desc);
                  ed.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
                } catch {}
                if ((ed.innerText || '').trim().length < Math.min(8, desc.length)) {
                  document.execCommand('insertText', false, desc);
                  ed.dispatchEvent(new InputEvent('input', { bubbles: true, data: desc, inputType: 'insertText' }));
                }
              }
            }

            if (shouldPost) {
              await sleep(1200);
              const postBtn = Array.from(dialog.querySelectorAll('div[role="button"], button')).find((el) => {
                const t = (el.textContent || '').trim().toLowerCase();
                const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
                const disabled = el.getAttribute('aria-disabled') === 'true' || el.disabled;
                return !disabled && (t === 'post' || aria === 'post');
              });
              if (postBtn) {
                postBtn.click();
                await sleep(3000);
                return { status: 'posted' };
              }
              return { status: 'ready', error: 'Post button not enabled yet' };
            }
            return { status: 'ready' };
          })()
        `);
        results.push({ url: groupUrl, ...(res || { status: 'ready' }) });
      } catch (err) {
        results.push({ url: groupUrl, status: 'error', error: err.message });
      }
    }

    if (!runWin.isDestroyed()) {
      setTimeout(() => {
        if (!runWin.isDestroyed()) runWin.close();
      }, 1200);
    }

    return { ok: true, results };
  });

  // ── Isolated Facebook Marketplace Per-Node Login & Step-by-Step Automation ──
  const getMarketplacePartition = (boxId) =>
    `persist:marketplace-${String(boxId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  const marketplaceViews = new Map(); // boxId -> { view, boxId, partition, profileKey, profileName, boxLabel, url, fillToken, status, statusMessage }
  let activeMarketplaceBoxId = null;
  let marketplaceVisible = true;
  let marketplaceBounds = { x: 40, y: 100, width: 1080, height: 680 };

  const buildMarketplaceStateSnapshot = () => ({
    activeBoxId: activeMarketplaceBoxId,
    visible: marketplaceVisible,
    tabs: Array.from(marketplaceViews.values()).map((entry, idx) => ({
      boxId: entry.boxId,
      index: idx + 1,
      profileKey: entry.profileKey || '',
      profileName: entry.profileName || entry.profileKey || 'FB Account',
      boxLabel: entry.boxLabel || `Marketplace ${idx + 1}`,
      url: entry.url || 'https://www.facebook.com/marketplace',
      status: entry.status || 'idle',
      statusMessage: entry.statusMessage || '',
    })),
  });

  const emitMarketplaceState = () => {
    try {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('marketplace-view:state-changed', buildMarketplaceStateSnapshot());
      }
    } catch (_) { }
  };

  const layoutMarketplaceViews = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const viewBounds = {
      x: Math.round(marketplaceBounds.x || 0),
      y: Math.round(marketplaceBounds.y || 0),
      width: Math.max(200, Math.round(marketplaceBounds.width || 800)),
      height: Math.max(180, Math.round(marketplaceBounds.height || 600)),
    };
    for (const entry of marketplaceViews.values()) {
      if (!entry.view || entry.view.webContents.isDestroyed()) continue;
      try {
        mainWindow.contentView.removeChildView(entry.view);
      } catch (_) { }
    }
    if (!marketplaceVisible) return;
    const allEntries = Array.from(marketplaceViews.values());
    const inactiveEntries = allEntries.filter((e) => e.boxId !== activeMarketplaceBoxId);
    const activeEntry = allEntries.find((e) => e.boxId === activeMarketplaceBoxId);
    for (const entry of [...inactiveEntries, ...(activeEntry ? [activeEntry] : [])]) {
      if (!entry.view || entry.view.webContents.isDestroyed()) continue;
      try {
        mainWindow.contentView.addChildView(entry.view);
        entry.view.setBounds(viewBounds);
      } catch (_) { }
    }
  };

  const closeSingleMarketplaceView = (boxId) => {
    const entry = marketplaceViews.get(boxId);
    if (!entry) return;
    entry.fillToken += 1;
    marketplaceViews.delete(boxId);
    try {
      if (entry.partition) {
        session.fromPartition(entry.partition).cookies.flushStore().catch(() => { });
      }
      safeCloseWebContentsView(entry.view);
    } catch (_) { }
    if (activeMarketplaceBoxId === boxId) {
      const remaining = Array.from(marketplaceViews.keys());
      activeMarketplaceBoxId = remaining[remaining.length - 1] || null;
    }
    layoutMarketplaceViews();
    emitMarketplaceState();
  };

  const closeActiveMarketplaceView = () => {
    for (const boxId of Array.from(marketplaceViews.keys())) {
      closeSingleMarketplaceView(boxId);
    }
    activeMarketplaceBoxId = null;
    marketplaceVisible = false;
    emitMarketplaceState();
  };

  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.__eaMarketplaceReloadCleanupBound) {
    mainWindow.__eaMarketplaceReloadCleanupBound = true;
    mainWindow.webContents.on('did-start-navigation', (details) => {
      if (!details?.isMainFrame || details?.isSameDocument) return;
      closeActiveMarketplaceView();
      closeActiveGroupView();
    });
  }

  const getMarketplaceSessionPartition = (boxId, profileKey, _postAsType = 'account', _pageId = '') => {
    const pk = String(profileKey || '').trim();
    if (pk) {
      return `persist:insite-profile-${pk.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    }
    return getMarketplacePartition(boxId);
  };

  ipcMain.handle('marketplace-post:get-status', async (_event, { boxId, profileKey } = {}) => {
    try {
      const ses = session.fromPartition(getMarketplaceSessionPartition(boxId, profileKey));
      const cookies = await ses.cookies.get({ domain: 'facebook.com' });
      const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
      return { ok: true, connected: Boolean(cUser && hasXs), cUser };
    } catch (err) {
      return { ok: false, connected: false, error: err.message };
    }
  });

  ipcMain.handle('marketplace-post:get-pages', async (_event, { boxId, profileKey = '', profileName = '' } = {}) => {
    try {
      const basePartition = getMarketplaceSessionPartition(boxId, profileKey);
      const ses = session.fromPartition(basePartition);
      let cookies = await ses.cookies.get({ domain: 'facebook.com' }).catch(() => []);
      let hasAuth =
        cookies.some((c) => c.name === 'c_user' && c.value) &&
        cookies.some((c) => c.name === 'xs' && c.value);
      if (!hasAuth && profileKey && typeof syncChromeProfileCookiesIfNeeded === 'function') {
        await syncChromeProfileCookiesIfNeeded(profileKey, profileName || profileKey, false, 'https://www.facebook.com').catch(() => { });
      }
      return await discoverFacebookAccountAndPages(basePartition);
    } catch (err) {
      return { ok: false, error: err.message, cUser: '', accountName: '', pages: [] };
    }
  });

  ipcMain.handle('marketplace-post:switch-identity', async (_event, { boxId, profileKey = '', postAsType = 'account', pageId = '', pageName = '' } = {}) => {
    try {
      const targetPartition = getMarketplaceSessionPartition(boxId, profileKey, postAsType, pageId);
      const ses = session.fromPartition(targetPartition);
      const existing = await ses.cookies.get({ domain: 'facebook.com' }).catch(() => []);
      const hasAuth =
        existing.some((c) => c.name === 'c_user' && c.value) &&
        existing.some((c) => c.name === 'xs' && c.value);
      if (!hasAuth && postAsType === 'page' && pageId) {
        const basePartition = getMarketplaceSessionPartition(boxId, profileKey);
        const baseSes = session.fromPartition(basePartition);
        const baseCookies = await baseSes.cookies.get({ domain: 'facebook.com' }).catch(() => []);
        const filtered = baseCookies.filter((c) => c && c.name !== 'i_user');
        if (filtered.length > 0) {
          await applyPartitionCookies(ses, filtered);
        }
      }
      return await ensurePartitionPostingIdentity(ses, { postAsType, pageId, pageName });
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('marketplace-post:get-cookies', async (_event, { boxId }) => {
    try {
      const ses = session.fromPartition(getMarketplacePartition(boxId));
      const cookies = await ses.cookies.get({ domain: 'facebook.com' });
      return { ok: true, cookies };
    } catch (err) {
      return { ok: false, cookies: [], error: err.message };
    }
  });

  ipcMain.handle('marketplace-post:set-cookies', async (_event, { boxId, cookies }) => {
    try {
      const ses = session.fromPartition(getMarketplacePartition(boxId));
      const applied = await applyPartitionCookies(ses, cookies);
      const fbCookies = await ses.cookies.get({ domain: 'facebook.com' });
      const cUser = fbCookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const hasXs = fbCookies.some((c) => c.name === 'xs' && c.value);
      return { ok: true, applied, connected: Boolean(cUser && hasXs), cUser };
    } catch (err) {
      return { ok: false, connected: false, error: err.message };
    }
  });

  ipcMain.handle('marketplace-post:logout', async (_event, { boxId }) => {
    try {
      const ses = session.fromPartition(getMarketplacePartition(boxId));
      await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers'] });
      await ses.cookies.flushStore().catch(() => { });
      insiteFbStatusCache.delete(partition);
      return { ok: true, connected: false };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('marketplace-post:open-login', async (_event, { boxId }) => {
    const partition = getMarketplacePartition(boxId);
    const ses = session.fromPartition(partition);
    try {
      ses.setUserAgent(getCleanChromeUserAgent(ses));
    } catch (_) { }

    return new Promise((resolve) => {
      let settled = false;
      const loginWin = new BrowserWindow({
        width: 1020,
        height: 800,
        title: `Facebook Login — Marketplace (${boxId})`,
        backgroundColor: '#0b0f17',
        autoHideMenuBar: true,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          partition,
        },
      });
      try {
        loginWin.webContents.setUserAgent(getCleanChromeUserAgent(loginWin.webContents.session));
      } catch (_) { }

      const finish = (result) => {
        if (settled) return;
        settled = true;
        insiteFbStatusCache.delete(partition);
        clearInterval(pollTimer);
        if (!loginWin.isDestroyed()) loginWin.close();
        resolve(result);
      };

      const checkCookies = async () => {
        if (settled || loginWin.isDestroyed()) return;
        try {
          const cookies = await ses.cookies.get({ domain: 'facebook.com' });
          const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
          const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
          if (cUser && hasXs) {
            await ses.cookies.flushStore().catch(() => { });
            setTimeout(() => finish({ connected: true, cUser }), 500);
          }
        } catch (_) { }
      };

      const pollTimer = setInterval(checkCookies, 1200);
      loginWin.webContents.on('did-navigate', checkCookies);
      loginWin.webContents.on('did-finish-load', checkCookies);
      loginWin.on('closed', () => {
        if (!settled) {
          settled = true;
          clearInterval(pollTimer);
          resolve({ connected: false, cUser: '', closed: true });
        }
      });

      loginWin.loadURL('https://www.facebook.com/login');
    });
  });

  ipcMain.handle('marketplace-view:open', async (_event, { boxId = 'default', url, bounds, cookies, profileKey, profileName, boxLabel } = {}) => {
    try {
      if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: 'Main window unavailable' };
      const targetBoxId = String(boxId || 'default');
      const targetUrl = String(url || '').trim() || 'https://www.facebook.com/marketplace';
      const partition = getMarketplaceSessionPartition(targetBoxId, profileKey);
      const ses = session.fromPartition(partition);
      try {
        ses.setUserAgent(getCleanChromeUserAgent(ses));
      } catch (_) { }

      let existingFbCookies = await ses.cookies.get({ domain: 'facebook.com' }).catch(() => []);
      let alreadyHasAuth =
        existingFbCookies.some((c) => c.name === 'c_user' && c.value) &&
        existingFbCookies.some((c) => c.name === 'xs' && c.value);

      if (!alreadyHasAuth && profileKey && typeof syncChromeProfileCookiesIfNeeded === 'function') {
        await syncChromeProfileCookiesIfNeeded(profileKey, profileName || profileKey, false, targetUrl).catch(() => { });
        existingFbCookies = await ses.cookies.get({ domain: 'facebook.com' }).catch(() => []);
        alreadyHasAuth =
          existingFbCookies.some((c) => c.name === 'c_user' && c.value) &&
          existingFbCookies.some((c) => c.name === 'xs' && c.value);
      }

      const incomingCUser = Array.isArray(cookies)
        ? String(cookies.find((c) => c && c.name === 'c_user' && c.value)?.value || '')
        : '';
      const existingCUser = String(existingFbCookies.find((c) => c.name === 'c_user' && c.value)?.value || '');
      if (Array.isArray(cookies) && cookies.length > 0 && (!alreadyHasAuth || (incomingCUser && incomingCUser !== existingCUser))) {
        await applyPartitionCookies(ses, cookies);
        await ses.cookies.flushStore().catch(() => { });
      }

      let entry = marketplaceViews.get(targetBoxId) || null;
      if (entry && entry.partition !== partition) {
        closeSingleMarketplaceView(targetBoxId);
        entry = null;
      }

      if (!entry || !entry.view || entry.view.webContents.isDestroyed()) {
        const view = new WebContentsView({
          webPreferences: {
            partition,
            nodeIntegration: false,
            contextIsolation: true,
            backgroundThrottling: true,
          },
        });
        try {
          view.webContents.setUserAgent(getCleanChromeUserAgent(view.webContents.session));
        } catch (_) { }
        view.setBackgroundColor('#0b0f17');
        entry = {
          view,
          boxId: targetBoxId,
          partition,
          profileKey: String(profileKey || ''),
          profileName: String(profileName || profileKey || 'FB Account'),
          boxLabel: String(boxLabel || 'FB Marketplace'),
          url: targetUrl,
          fillToken: 0,
          status: 'idle',
          statusMessage: 'Opening Marketplace...',
        };
        marketplaceViews.set(targetBoxId, entry);

        const viewRef = entry;
        view.webContents.on('did-navigate', (_e, nextUrl) => {
          ses.cookies.flushStore().catch(() => { });
          viewRef.url = nextUrl || viewRef.url;
          emitMarketplaceState();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('marketplace-view:url-changed', { boxId: viewRef.boxId, url: nextUrl });
          }
        });
        view.webContents.on('did-navigate-in-page', (_e, nextUrl) => {
          viewRef.url = nextUrl || viewRef.url;
          emitMarketplaceState();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('marketplace-view:url-changed', { boxId: viewRef.boxId, url: nextUrl });
          }
        });
      } else {
        entry.profileKey = String(profileKey || entry.profileKey || '');
        entry.profileName = String(profileName || entry.profileName || 'FB Account');
        entry.boxLabel = String(boxLabel || entry.boxLabel || 'FB Marketplace');
      }

      activeMarketplaceBoxId = targetBoxId;
      marketplaceVisible = true;
      if (bounds) marketplaceBounds = bounds;
      layoutMarketplaceViews();
      emitMarketplaceState();

      await entry.view.webContents.loadURL(targetUrl).catch(() => { });
      entry.url = entry.view.webContents.getURL() || targetUrl;
      emitMarketplaceState();
      return { ok: true, boxId: targetBoxId, url: entry.url };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('marketplace-view:set-bounds', async (_event, bounds) => {
    if (!bounds) return { ok: false };
    try {
      marketplaceBounds = bounds;
      layoutMarketplaceViews();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('marketplace-view:switch', async (_event, { boxId } = {}) => {
    if (!boxId || !marketplaceViews.has(boxId)) return { ok: false };
    activeMarketplaceBoxId = boxId;
    layoutMarketplaceViews();
    emitMarketplaceState();
    const entry = marketplaceViews.get(boxId);
    if (mainWindow && !mainWindow.isDestroyed() && entry && !entry.view.webContents.isDestroyed()) {
      mainWindow.webContents.send('marketplace-view:url-changed', {
        boxId,
        url: entry.view.webContents.getURL() || entry.url,
      });
    }
    return { ok: true, boxId };
  });

  ipcMain.handle('marketplace-view:set-visible', async (_event, { visible }) => {
    marketplaceVisible = Boolean(visible);
    layoutMarketplaceViews();
    emitMarketplaceState();
    return { ok: true, visible: marketplaceVisible };
  });

  ipcMain.handle('marketplace-view:get-state', () => buildMarketplaceStateSnapshot());

  ipcMain.handle('marketplace-view:action', async (_event, { boxId, type, url }) => {
    const targetEntry = marketplaceViews.get(boxId || activeMarketplaceBoxId);
    if (!targetEntry || targetEntry.view.webContents.isDestroyed()) return { ok: false };
    const wc = targetEntry.view.webContents;
    try {
      if (type === 'back' && wc.navigationHistory?.canGoBack?.()) wc.navigationHistory.goBack();
      else if (type === 'back' && wc.canGoBack()) wc.goBack();
      else if (type === 'forward' && wc.navigationHistory?.canGoForward?.()) wc.navigationHistory.goForward();
      else if (type === 'forward' && wc.canGoForward()) wc.goForward();
      else if (type === 'reload') wc.reload();
      else if (type === 'goto' && url) {
        const cleanUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;
        await wc.loadURL(cleanUrl).catch(() => { });
      }
      targetEntry.url = wc.getURL() || targetEntry.url;
      emitMarketplaceState();
      return { ok: true, url: targetEntry.url };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('marketplace-view:close', async (_event, payload = {}) => {
    if (payload && payload.boxId) {
      closeSingleMarketplaceView(payload.boxId);
    } else {
      closeActiveMarketplaceView();
    }
    return { ok: true };
  });

  // ── Published Post / Listing URL Harvester (shared across Meta, TikTok, FB Group, Marketplace) ──
  const buildPublishUrlDomExtractorJs = (platformHint = '') => `(() => {
    try {
      const plat = ${JSON.stringify(String(platformHint || ''))};
      const curHref = String(window.location.href || '');
      const cleanPostUrl = (raw) => {
        if (!raw || typeof raw !== 'string') return '';
        let u = raw.trim().replace(/\\\\u002F/g, '/').replace(/\\\\\//g, '/');
        if (u.startsWith('/')) {
          if (curHref.includes('tiktok.com')) u = 'https://www.tiktok.com' + u;
          else if (curHref.includes('facebook.com')) u = 'https://www.facebook.com' + u;
        }
        if (!/^https?:\\/\\//i.test(u)) return '';
        const low = u.toLowerCase();
        if (
          low.includes('fbcdn.net') ||
          low.includes('tiktokcdn') ||
          low.includes('scontent') ||
          low.includes('/latest/composer') ||
          low.includes('/marketplace/create') ||
          low.includes('/tiktokstudio/upload') ||
          low.includes('/login') ||
          low.includes('/help')
        ) {
          return '';
        }
        try {
          const parsed = new URL(u);
          if (parsed.hostname.includes('facebook.com')) {
            const mpMatch = parsed.pathname.match(/^(\\/marketplace\\/item\\/\\d+)/);
            if (mpMatch) return 'https://www.facebook.com' + mpMatch[1] + '/';
            const grpMatch = parsed.pathname.match(/^(\\/groups\\/[^/]+\\/(?:posts|permalink)\\/\\d+)/);
            if (grpMatch) return 'https://www.facebook.com' + grpMatch[1] + '/';
            if (parsed.pathname === '/permalink.php' && parsed.searchParams.get('story_fbid')) {
              const sf = parsed.searchParams.get('story_fbid');
              const pid = parsed.searchParams.get('id') || '';
              return 'https://www.facebook.com/permalink.php?story_fbid=' + encodeURIComponent(sf) + (pid ? '&id=' + encodeURIComponent(pid) : '');
            }
            if (/^\\/[^/]+\\/(?:posts|videos|reel|photos)\\/[^/?#]+/.test(parsed.pathname) || /^\\/(?:reel|watch)\\/\\d+/.test(parsed.pathname)) {
              return 'https://www.facebook.com' + parsed.pathname.replace(/\\/+$/, '');
            }
          }
          if (parsed.hostname.includes('tiktok.com')) {
            if (/^\\/@[^/]+\\/(?:video|photo)\\/\\d+/.test(parsed.pathname)) {
              return 'https://www.tiktok.com' + parsed.pathname;
            }
            if (/^(?:vm|vt)\\.tiktok\\.com$/i.test(parsed.hostname) && parsed.pathname.length > 2) {
              return parsed.origin + parsed.pathname;
            }
          }
        } catch (_) {}
        return '';
      };

      // 0. Check already-captured network URL on tracker
      if (window.__bolthavenPublishTracker && window.__bolthavenPublishTracker.foundUrl) {
        const netU = cleanPostUrl(window.__bolthavenPublishTracker.foundUrl) || window.__bolthavenPublishTracker.foundUrl;
        if (netU) return netU;
      }

      // 1. Direct URL check
      const direct = cleanPostUrl(curHref);
      if (direct) return direct;

      // 2. Scan DOM anchors
      const anchors = Array.from(document.querySelectorAll('a[href]'));
      for (const a of anchors) {
        const txt = (a.innerText || a.textContent || a.getAttribute('aria-label') || '').trim().toLowerCase();
        const cleaned = cleanPostUrl(a.getAttribute('href') || a.href || '');
        if (!cleaned) continue;
        if (
          txt.includes('view post') ||
          txt.includes('see post') ||
          txt.includes('view listing') ||
          txt.includes('ดูโพสต์') ||
          plat === 'marketplace' ||
          plat === 'facebook_group' ||
          plat === 'tiktok' ||
          plat === 'meta'
        ) {
          const isExplicitViewLink =
            txt.includes('view post') ||
            txt.includes('see post') ||
            txt.includes('view listing') ||
            txt.includes('ดูโพสต์');
          if (plat === 'marketplace') {
            const isMpItem = cleaned.includes('/marketplace/item/');
            const isGroupListingLink = curHref.includes('/groups/') && isExplicitViewLink && (cleaned.includes('/groups/') || cleaned.includes('permalink.php'));
            if (!isMpItem && !isGroupListingLink) continue;
          }
          if (plat === 'facebook_group' && !cleaned.includes('/groups/') && !cleaned.includes('permalink.php')) continue;
          if (plat === 'tiktok' && !cleaned.includes('tiktok.com/')) continue;
          return cleaned;
        }
      }

      // 3. Meta Business Suite selected_post_id / asset_id fallback on Published/Content views
      if (curHref.includes('business.facebook.com')) {
        const sp = new URL(curHref);
        const selId = sp.searchParams.get('selected_post_id') || sp.searchParams.get('post_id') || '';
        const assetId = sp.searchParams.get('asset_id') || '';
        if (selId && /^\\d{8,}$/.test(selId)) {
          return assetId ? ('https://www.facebook.com/' + assetId + '/posts/' + selId) : ('https://www.facebook.com/' + selId);
        }
        for (const a of anchors) {
          const href = String(a.getAttribute('href') || a.href || '');
          if (href.includes('selected_post_id=') || href.includes('post_id=')) {
            try {
              const ap = new URL(href, curHref);
              const pid = ap.searchParams.get('selected_post_id') || ap.searchParams.get('post_id') || '';
              const aid = ap.searchParams.get('asset_id') || assetId || '';
              if (pid && /^\\d{8,}$/.test(pid)) {
                return aid ? ('https://www.facebook.com/' + aid + '/posts/' + pid) : ('https://www.facebook.com/' + pid);
              }
            } catch (_) {}
          }
        }
      }

      // 4. TikTok Studio content row / data-item-id fallback
      if (curHref.includes('tiktok.com')) {
        let handle = '';
        for (const a of anchors) {
          const hm = String(a.getAttribute('href') || a.href || '').match(/tiktok\\.com\\/@([a-zA-Z0-9._]+)/);
          if (hm && hm[1]) { handle = hm[1]; break; }
          const relM = String(a.getAttribute('href') || '').match(/^\\/@([a-zA-Z0-9._]+)/);
          if (relM && relM[1]) { handle = relM[1]; break; }
        }
        const itemEl = document.querySelector('[data-item-id], [data-aweme-id], [data-post-id]');
        const itemId = itemEl ? (itemEl.getAttribute('data-item-id') || itemEl.getAttribute('data-aweme-id') || itemEl.getAttribute('data-post-id') || '') : '';
        if (handle && /^\\d{15,}$/.test(itemId)) {
          return 'https://www.tiktok.com/@' + handle + '/video/' + itemId;
        }
      }
    } catch (_) {}
    return '';
  })()`;

  const installPublishUrlHarvesterOnWc = async (wc, metaInfo = {}) => {
    if (!wc || wc.isDestroyed()) return;
    if (!wc.__bolthavenPublishUrlHooked) {
      wc.__bolthavenPublishUrlHooked = true;
      wc.on('console-message', (_e, _lvl, msg) => {
        if (!String(msg || '').startsWith('__BOLTHAVEN_INSITE_PUBLISHED_URL__')) return;
        try {
          const info = JSON.parse(String(msg).slice('__BOLTHAVEN_INSITE_PUBLISHED_URL__'.length));
          const publishedUrl = String(info?.publishedUrl || '').trim();
          if (!publishedUrl) return;
          wc.__bolthavenLastPublishedUrl = publishedUrl;
          emitInsiteProgress({
            kind: 'social_autofill',
            step: 'published_url',
            boxId: info.boxId || '',
            tabId: info.tabId || '',
            canvasId: info.canvasId || '',
            batchItemId: info.batchItemId || '',
            dispatchId: info.dispatchId || '',
            platform: info.platform || '',
            publishedUrl,
            postUrl: publishedUrl,
            via: info.via || 'network',
            ...(info.platform === 'marketplace' ? { marketplaceStage: 'published' } : {}),
            message: 'Published ✓',
          });
        } catch (_) {}
      });
    }

    const safeMeta = {
      boxId: String(metaInfo.boxId || ''),
      tabId: String(metaInfo.tabId || ''),
      canvasId: String(metaInfo.canvasId || ''),
      batchItemId: String(metaInfo.batchItemId || ''),
      dispatchId: String(metaInfo.dispatchId || ''),
      platform: String(metaInfo.platform || ''),
    };

    await wc.executeJavaScript(`
      (() => {
        if (!window.__bolthavenPublishTracker) {
          window.__bolthavenPublishTracker = { activeUntil: 0, foundUrl: '', meta: {}, platform: '' };
        }
        window.__bolthavenPublishTracker.meta = Object.assign({}, window.__bolthavenPublishTracker.meta || {}, ${JSON.stringify(safeMeta)});
        if (${JSON.stringify(safeMeta.platform)}) {
          window.__bolthavenPublishTracker.platform = ${JSON.stringify(safeMeta.platform)};
        }

        window.__bolthavenBeginPublishCapture = (plat) => {
          const tr = window.__bolthavenPublishTracker || (window.__bolthavenPublishTracker = { activeUntil: 0, foundUrl: '', meta: {}, platform: '' });
          tr.activeUntil = Date.now() + 35000;
          tr.foundUrl = '';
          if (plat) tr.platform = String(plat);
        };

        if (window.__bolthavenNetUrlHookInstalled) return;
        window.__bolthavenNetUrlHookInstalled = true;

        const cleanCandidate = (raw, ctxPageId) => {
          if (!raw || typeof raw !== 'string') return '';
          let u = raw.trim().replace(/\\\\u002F/g, '/').replace(/\\\\\//g, '/');
          if (!/^https?:\\/\\//i.test(u)) return '';
          const low = u.toLowerCase();
          if (
            low.includes('fbcdn.net') ||
            low.includes('tiktokcdn') ||
            low.includes('scontent') ||
            low.includes('/latest/composer') ||
            low.includes('/marketplace/create') ||
            low.includes('/tiktokstudio/upload') ||
            low.includes('/login') ||
            low.includes('/help')
          ) return '';
          try {
            const p = new URL(u);
            if (p.hostname.includes('facebook.com')) {
              const mp = p.pathname.match(/^(\\/marketplace\\/item\\/\\d+)/);
              if (mp) return 'https://www.facebook.com' + mp[1] + '/';
              const grp = p.pathname.match(/^(\\/groups\\/[^/]+\\/(?:posts|permalink)\\/\\d+)/);
              if (grp) return 'https://www.facebook.com' + grp[1] + '/';
              if (p.pathname === '/permalink.php' && p.searchParams.get('story_fbid')) {
                const sf = p.searchParams.get('story_fbid');
                const pid = p.searchParams.get('id') || ctxPageId || '';
                return 'https://www.facebook.com/permalink.php?story_fbid=' + encodeURIComponent(sf) + (pid ? '&id=' + encodeURIComponent(pid) : '');
              }
              if (/^\\/[^/]+\\/(?:posts|videos|reel|photos)\\/[^/?#]+/.test(p.pathname) || /^\\/(?:reel|watch)\\/\\d+/.test(p.pathname)) {
                return 'https://www.facebook.com' + p.pathname.replace(/\\/+$/, '');
              }
            }
            if (p.hostname.includes('tiktok.com')) {
              if (/^\\/@[^/]+\\/(?:video|photo)\\/\\d+/.test(p.pathname)) return 'https://www.tiktok.com' + p.pathname;
              if (/^(?:vm|vt)\\.tiktok\\.com$/i.test(p.hostname) && p.pathname.length > 2) return p.origin + p.pathname;
            }
          } catch (_) {}
          return '';
        };

        const getTikTokHandle = () => {
          const links = document.querySelectorAll('a[href*="/@"]');
          for (const a of links) {
            const m = String(a.getAttribute('href') || a.href || '').match(/\\/@([a-zA-Z0-9._]+)/);
            if (m && m[1]) return m[1];
          }
          return '';
        };

        const scanJsonForPublishedUrl = (rawText, reqUrl) => {
          const tr = window.__bolthavenPublishTracker;
          if (!tr || Date.now() > tr.activeUntil || tr.foundUrl) return '';
          if (!rawText || typeof rawText !== 'string' || rawText.length < 16 || rawText.length > 1500000) return '';
          const reqLow = String(reqUrl || '').toLowerCase();
          const isRelevantEndpoint =
            reqLow.includes('graphql') ||
            reqLow.includes('tiktok') ||
            reqLow.includes('/api/') ||
            reqLow.includes('/aweme/') ||
            reqLow.includes('/post') ||
            reqLow.includes('composer') ||
            reqLow.includes('publish');
          if (!isRelevantEndpoint) return '';

          const trimmed = rawText.replace(/^for\\s*\\(\\s*;\\s*;\\s*\\);\\s*/, '').trim();
          const lines = trimmed.split(/\\r?\\n/).slice(0, 12);
          const plat = tr.platform || (String(window.location.href || '').includes('tiktok.com') ? 'tiktok' : 'meta');
          let ttHandle = plat === 'tiktok' ? getTikTokHandle() : '';
          let ttIsPhoto = false;
          let ttItemId = '';
          let fbPageId = '';
          let fbStoryId = '';
          let mpListingId = '';
          let isPublishPayload = /story_create|composer_story|publish_post|PublishedPost|MarketplaceCreateListing|listing_create|aweme_id|item_id|share_url|permalink_url/i.test(trimmed);

          const visit = (node, depth, insidePublishBranch) => {
            if (!node || depth > 7) return '';
            if (typeof node === 'string') {
              if (node.startsWith('http')) {
                const c = cleanCandidate(node, fbPageId);
                if (c) return c;
              }
              return '';
            }
            if (Array.isArray(node)) {
              for (let i = 0; i < Math.min(node.length, 40); i++) {
                const found = visit(node[i], depth + 1, insidePublishBranch);
                if (found) return found;
              }
              return '';
            }
            if (typeof node === 'object') {
              const keys = Object.keys(node);
              let branchPub = insidePublishBranch;
              if (keys.some((k) => /story_create|composer_story_create|marketplace_listing_create|publish/i.test(k))) {
                branchPub = true;
              }
              if (typeof node.unique_id === 'string' && !ttHandle) ttHandle = node.unique_id;
              if (typeof node.uniqueId === 'string' && !ttHandle) ttHandle = node.uniqueId;
              if (node.image_post_info || node.imagePostInfo) ttIsPhoto = true;
              if (typeof node.page_id === 'string' || typeof node.page_id === 'number') fbPageId = String(node.page_id);
              if (typeof node.actor_id === 'string' || typeof node.actor_id === 'number') fbPageId = String(node.actor_id);

              for (const k of ['permalink_url', 'permalink', 'share_url', 'post_url', 'story_url', 'url']) {
                if (typeof node[k] === 'string') {
                  const c = cleanCandidate(node[k], fbPageId);
                  if (c) return c;
                }
              }

              if ((branchPub || isPublishPayload) && plat === 'marketplace') {
                for (const k of ['marketplace_listing_id', 'listing_id', 'commerce_listing_id', 'id']) {
                  const v = String(node[k] || '');
                  if (/^\\d{8,20}$/.test(v) && (k !== 'id' || branchPub)) {
                    mpListingId = v;
                  }
                }
              }
              if ((branchPub || isPublishPayload) && (plat === 'meta' || plat === 'facebook_group')) {
                for (const k of ['legacy_story_id', 'post_id', 'story_fbid', 'published_post_id']) {
                  const v = String(node[k] || '');
                  if (v && !fbStoryId) fbStoryId = v;
                }
              }
              if ((branchPub || isPublishPayload) && plat === 'tiktok') {
                for (const k of ['item_id', 'aweme_id', 'itemId', 'awemeId']) {
                  const v = String(node[k] || '');
                  if (/^\\d{15,22}$/.test(v) && !ttItemId) ttItemId = v;
                }
              }

              for (let i = 0; i < Math.min(keys.length, 40); i++) {
                const found = visit(node[keys[i]], depth + 1, branchPub);
                if (found) return found;
              }
            }
            return '';
          };

          for (const line of lines) {
            const s = line.trim();
            if (!s || (s[0] !== '{' && s[0] !== '[')) continue;
            try {
              const parsed = JSON.parse(s);
              const found = visit(parsed, 0, false);
              if (found) return found;
            } catch (_) {}
          }

          if (mpListingId) return 'https://www.facebook.com/marketplace/item/' + mpListingId + '/';
          if (ttItemId && ttHandle) {
            return 'https://www.tiktok.com/@' + ttHandle + '/' + (ttIsPhoto ? 'photo' : 'video') + '/' + ttItemId;
          }
          if (fbStoryId) {
            if (fbStoryId.includes('_')) {
              const parts = fbStoryId.split('_');
              if (parts.length === 2 && /^\\d+$/.test(parts[0]) && parts[1]) {
                return 'https://www.facebook.com/' + parts[0] + '/posts/' + parts[1];
              }
            }
            if (/^\\d{8,}$/.test(fbStoryId) && fbPageId) {
              return 'https://www.facebook.com/' + fbPageId + '/posts/' + fbStoryId;
            }
            if (/^pfbid[a-zA-Z0-9]+$/.test(fbStoryId)) {
              return fbPageId
                ? ('https://www.facebook.com/' + fbPageId + '/posts/' + fbStoryId)
                : ('https://www.facebook.com/' + fbStoryId);
            }
          }
          return '';
        };

        const reportFound = (foundUrl, via) => {
          const tr = window.__bolthavenPublishTracker;
          if (!tr || !foundUrl || tr.foundUrl) return;
          tr.foundUrl = foundUrl;
          console.log('__BOLTHAVEN_INSITE_PUBLISHED_URL__' + JSON.stringify(Object.assign({}, tr.meta || {}, { publishedUrl: foundUrl, via })));
        };

        try {
          const origFetch = window.fetch;
          if (typeof origFetch === 'function') {
            window.fetch = function(...args) {
              const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
              return origFetch.apply(this, args).then((res) => {
                try {
                  const tr = window.__bolthavenPublishTracker;
                  if (tr && Date.now() <= tr.activeUntil && !tr.foundUrl && res && typeof res.clone === 'function') {
                    res.clone().text().then((txt) => {
                      const u = scanJsonForPublishedUrl(txt, reqUrl);
                      if (u) reportFound(u, 'fetch');
                    }).catch(() => {});
                  }
                } catch (_) {}
                return res;
              });
            };
          }
        } catch (_) {}

        try {
          const origOpen = XMLHttpRequest.prototype.open;
          const origSend = XMLHttpRequest.prototype.send;
          XMLHttpRequest.prototype.open = function(_m, url, ...rest) {
            this.__bolthavenReqUrl = String(url || '');
            return origOpen.apply(this, [_m, url, ...rest]);
          };
          XMLHttpRequest.prototype.send = function(...args) {
            if (!this.__bolthavenXhrHooked) {
              this.__bolthavenXhrHooked = true;
              this.addEventListener('load', () => {
                try {
                  const tr = window.__bolthavenPublishTracker;
                  if (tr && Date.now() <= tr.activeUntil && !tr.foundUrl && (!this.responseType || this.responseType === 'text')) {
                    const u = scanJsonForPublishedUrl(this.responseText || '', this.__bolthavenReqUrl || '');
                    if (u) reportFound(u, 'xhr');
                  }
                } catch (_) {}
              });
            }
            return origSend.apply(this, args);
          };
        } catch (_) {}
      })()
    `).catch(() => { });
  };

  const beginPublishUrlCaptureOnWc = async (wc, metaInfo = {}) => {
    if (!wc || wc.isDestroyed()) return;
    wc.__bolthavenLastPublishedUrl = '';
    await installPublishUrlHarvesterOnWc(wc, metaInfo);
    await wc.executeJavaScript(
      `window.__bolthavenBeginPublishCapture && window.__bolthavenBeginPublishCapture(${JSON.stringify(String(metaInfo.platform || ''))})`
    ).catch(() => { });
  };

  const waitAndHarvestPublishedUrl = async (wc, platformHint = '', timeoutMs = 3500) => {
    if (!wc || wc.isDestroyed()) return '';
    if (wc.__bolthavenLastPublishedUrl) return wc.__bolthavenLastPublishedUrl;
    const deadline = Date.now() + Math.max(400, Number(timeoutMs) || 3500);
    const domJs = buildPublishUrlDomExtractorJs(platformHint);
    while (Date.now() < deadline) {
      if (wc.isDestroyed()) break;
      if (wc.__bolthavenLastPublishedUrl) return wc.__bolthavenLastPublishedUrl;
      const domUrl = await wc.executeJavaScript(domJs).catch(() => '');
      if (domUrl && typeof domUrl === 'string') {
        wc.__bolthavenLastPublishedUrl = domUrl;
        return domUrl;
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    return wc.__bolthavenLastPublishedUrl || '';
  };

  const runMarketplaceAutofillOnEntry = async (targetEntry, payload = {}, opts = {}) => {
    if (!targetEntry || !targetEntry.view || targetEntry.view.webContents.isDestroyed()) {
      return { ok: false, status: 'error', error: 'Native Marketplace browser view is not open.' };
    }
    const wc = targetEntry.view.webContents;
    const isInsiteTab = Boolean(opts.isInsite);
    const myFillToken = ++targetEntry.fillToken;
    const isStale = () => myFillToken !== targetEntry.fillToken || Boolean(targetEntry.closed) || wc.isDestroyed();
    let debuggerAttachedByUs = false;

    const {
      listingType = 'Rent',
      propertyType = 'Apartment',
      bedrooms = '',
      bathrooms = '',
      price = '',
      location = '',
      description = '',
      sqm = '',
      imageUrls = [],
      autoNext = true,
      autoPublish = false,
      safeMode = true,
      safetyPace = 'safe',
      postAsType = 'account',
      pageId = '',
      pageName = '',
    } = payload;

    const syncEntryState = () => {
      if (isInsiteTab) {
        emitInsiteTabsState();
      } else {
        emitMarketplaceState();
      }
    };

    targetEntry.status = 'running';
    targetEntry.statusMessage = 'Preparing Marketplace steps...';
    syncEntryState();

    const sendStep = (step, totalSteps, message, extra = {}) => {
      targetEntry.statusMessage = message;
      syncEntryState();
      try {
        if (isInsiteTab) {
          emitInsiteProgress({
            kind: 'social_autofill',
            platform: 'marketplace',
            step: extra.stage || 'filling',
            tabId: targetEntry.id,
            boxId: targetEntry.boxId || '',
            canvasId: targetEntry.canvasId || '',
            current: step,
            total: totalSteps,
            message,
            ...extra,
          });
        } else if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('marketplace-view:progress', {
            boxId: targetEntry.boxId,
            step,
            totalSteps,
            message,
          });
        }
      } catch (_) { }
    };

    const paceMult = !safeMode ? 0.35 : safetyPace === 'slow' ? 1.65 : 1.0;
    const humanDelay = (minMs, maxMs = minMs + 280) => {
      const span = Math.max(0, maxMs - minMs);
      const raw = minMs + Math.random() * span;
      return new Promise((r) => setTimeout(r, Math.max(120, Math.round(raw * paceMult))));
    };

    const checkMetaSafetyWarning = async () => {
      return await wc.executeJavaScript(`
        (() => {
          const href = String(location.href || '').toLowerCase();
          if (href.includes('checkpoint') || href.includes('two_step_verification') || href.includes('login/identify')) {
            return { blocked: true, reason: 'Facebook security checkpoint or verification detected — paused to keep account safe.' };
          }
          const alertNodes = Array.from(document.querySelectorAll('[role="alert"], [role="dialog"]'));
          for (const el of alertNodes) {
            const r = el.getBoundingClientRect();
            if (r.width < 100 || r.height < 24) continue;
            const t = (el.innerText || '').trim();
            const low = t.toLowerCase();
            if (
              low.includes('account restricted') ||
              low.includes('temporarily blocked') ||
              low.includes('you are blocked') ||
              low.includes('confirm your identity') ||
              low.includes('try again later') ||
              low.includes("couldn't save") ||
              low.includes('error saving') ||
              low.includes('something went wrong')
            ) {
              return { blocked: true, reason: 'Meta warning detected: ' + t.slice(0, 140) };
            }
          }
          return { blocked: false };
        })()
      `).catch(() => ({ blocked: false }));
    };

    try {
      const cappedImages = Array.isArray(imageUrls) ? imageUrls.filter(Boolean).slice(0, 50) : [];
      const imagesPromise = cappedImages.length > 0 ? materializeGroupImages(cappedImages) : Promise.resolve([]);

      const waitLoad = async () => {
        const start = Date.now();
        while (wc.isLoading() && Date.now() - start < 12000) {
          if (isStale()) return;
          await new Promise((r) => setTimeout(r, 200));
        }
        await new Promise((r) => setTimeout(r, 700));
      };
      await waitLoad();
      if (isStale()) return { ok: false, status: 'cancelled' };

      try { wc.focus(); } catch (_) { }
      if (!wc.debugger.isAttached()) {
        wc.debugger.attach('1.3');
        debuggerAttachedByUs = true;
      }
      await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => { });
      await wc.debugger.sendCommand('Page.setWebLifecycleState', { state: 'active' }).catch(() => { });

      const raceCdp = (promise, ms = 2500) =>
        Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);

      const dispatchTrustedClick = async (x, y) => {
        await raceCdp(
          (async () => {
            await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
              type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: 'none',
            }).catch(() => { });
            await humanDelay(90, 170);
            await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
              type: 'mousePressed', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1,
            }).catch(() => { });
            await new Promise((r) => setTimeout(r, 55 + Math.round(Math.random() * 45)));
            await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
              type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1,
            }).catch(() => { });
          })(),
          2600
        );
      };

      const LISTING_ROOT_HELPER = `
        const getListingRoot = () => {
          const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((d) => {
            if (d.getClientRects().length === 0) return false;
            const r = d.getBoundingClientRect();
            return r.width >= 260 && r.height >= 220;
          });
          for (let i = dialogs.length - 1; i >= 0; i -= 1) {
            const d = dialogs[i];
            const t = (d.innerText || '').toLowerCase();
            if (
              t.includes('property for sale or rent') ||
              t.includes('property for sale or to let') ||
              t.includes('home for sale or rent') ||
              t.includes('new home listing') ||
              t.includes('number of bedrooms') ||
              t.includes('property description') ||
              t.includes('choose listing type') ||
              t.includes('create new listing') ||
              t.includes('add photos')
            ) {
              return d;
            }
          }
          return document;
        };
      `;

      const checkFormMounted = () => wc.executeJavaScript(`
        (() => {
          ${LISTING_ROOT_HELPER}
          const scope = getListingRoot();
          const txt = ((scope === document ? document.body?.innerText : scope.innerText) || '').toLowerCase();
          const hasFileInput = Boolean(scope.querySelector('input[type="file"]'));
          const hasRentalForm =
            (
              txt.includes('new home listing') ||
              txt.includes('number of bedrooms') ||
              txt.includes('property description') ||
              txt.includes('property for sale or to let')
            ) && hasFileInput;
          const hasChooseType =
            txt.includes('choose listing type') ||
            txt.includes('home for sale or rent') ||
            txt.includes('property for sale or rent') ||
            txt.includes('item for sale');
          const bodyTxt = (document.body?.innerText || '').toLowerCase();
          return {
            hasRentalForm,
            hasChooseType,
            hasCreateBtn: bodyTxt.includes('create new listing') || bodyTxt.includes('sell something'),
            isGroupUrl: String(location.href || '').toLowerCase().includes('/groups/'),
            url: location.href,
          };
        })()
      `).catch(() => ({ hasRentalForm: false, hasChooseType: false, hasCreateBtn: false, isGroupUrl: false, url: '' }));

      // Step 1 & Step 2:
      // - Marketplace: "+ Create new listing" -> "Home for sale or rent"
      // - Buy & Sell Group: ("Buy and sell" tab if needed ->) "Sell Something" -> "Property for sale or rent"
      sendStep(1, 7, 'Step 1/7 · Opening Create Listing...');
      const initialSafety = await checkMetaSafetyWarning();
      if (initialSafety?.blocked) {
        return { ok: false, status: 'meta_safety_stop', error: initialSafety.reason };
      }

      let stateProbe = await checkFormMounted();
      // Give SPA group/marketplace feeds a brief moment to render composer buttons if still hydrating
      if (!stateProbe.hasRentalForm && !stateProbe.hasChooseType && !stateProbe.hasCreateBtn) {
        const hydrateStart = Date.now();
        while (Date.now() - hydrateStart < 3500) {
          if (isStale()) return { ok: false, status: 'cancelled' };
          await new Promise((r) => setTimeout(r, 350));
          stateProbe = await checkFormMounted();
          if (stateProbe.hasRentalForm || stateProbe.hasChooseType || stateProbe.hasCreateBtn) break;
        }
      }

      // When posting in a Buy & Sell Group as a Facebook Page, also check any in-page "Interacting as / Posting as" switcher
      const ensureGroupActorInPage = async (insideDialogOnly = false) => {
        if (!stateProbe.isGroupUrl || postAsType !== 'page' || !pageName) return;
        await wc.executeJavaScript(`
          (async () => {
            const targetName = ${JSON.stringify(String(pageName || '').trim().toLowerCase())};
            const targetId = ${JSON.stringify(String(pageId || '').trim())};
            const dialogOnly = ${JSON.stringify(Boolean(insideDialogOnly))};
            if (!targetName) return;
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            ${LISTING_ROOT_HELPER}
            const activeRoot = getListingRoot();
            if (dialogOnly && activeRoot === document) return;
            const scope = activeRoot !== document ? activeRoot : (document.querySelector('[role="main"]') || document.body);
            if (!scope) return;
            const candidates = Array.from(scope.querySelectorAll('[role="button"], button')).filter((el) => {
              if (el.getClientRects().length === 0) return false;
              const aria = (el.getAttribute('aria-label') || '').toLowerCase();
              const txt = (el.textContent || '').trim().toLowerCase();
              if (txt.includes('close') || txt.includes('anonymous')) return false;
              const hasActorAria =
                aria.includes('acting as') ||
                aria.includes('posting as') ||
                aria.includes('interacting as') ||
                aria.includes('switch profile');
              const isDialogTopSwitcher =
                activeRoot !== document &&
                Boolean(el.querySelector('svg, img, image')) &&
                ['menu', 'listbox', 'dialog'].includes(String(el.getAttribute('aria-haspopup') || '').toLowerCase()) &&
                el.getBoundingClientRect().top <= activeRoot.getBoundingClientRect().top + 170;
              return hasActorAria || isDialogTopSwitcher;
            });
            if (candidates.length === 0) return;
            const curText = (candidates[0].textContent || '').trim().toLowerCase();
            if (curText.includes(targetName)) return;
            candidates[0].click();
            await sleep(550);
            const menuItems = Array.from(document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menu"] [role="menuitemradio"], [role="listbox"] [role="option"], div[role="dialog"] [role="radio"], div[role="dialog"] [role="button"]'));
            const match = menuItems.find((item) => {
              if (item.getClientRects().length === 0) return false;
              const t = (item.textContent || '').trim().toLowerCase();
              const href = item.getAttribute?.('href') || item.querySelector?.('a')?.getAttribute?.('href') || '';
              return t.includes(targetName) || (targetId && href.includes(targetId));
            });
            if (match) {
              match.click();
              await sleep(700);
            } else {
              document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            }
          })()
        `).catch(() => { });
      };

      if (stateProbe.isGroupUrl && postAsType === 'page' && pageName) {
        await ensureGroupActorInPage(false);
      }

      if (!stateProbe.hasRentalForm) {
        if (!stateProbe.hasChooseType) {
          const findTriggerCoords = async () => wc.executeJavaScript(`
            (() => {
              const isGroup = String(location.href || '').toLowerCase().includes('/groups/');
              if (isGroup) {
                const els = Array.from(document.querySelectorAll('[role="button"], button, a, span, div'));
                for (const el of els) {
                  if (el.getClientRects().length === 0) continue;
                  const t = (el.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
                  if (t === 'sell something' || (t.includes('sell something') && t.length < 36)) {
                    const target = el.closest('[role="button"], button, a') || el;
                    const r = target.getBoundingClientRect();
                    if (r.width > 50 && r.height > 20 && r.width < 950) {
                      target.scrollIntoView({ block: 'center', behavior: 'instant' });
                      const rr = target.getBoundingClientRect();
                      return { kind: 'sell_something', found: true, x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) };
                    }
                  }
                }
                // If Group opened on Discussion tab instead of Buy and sell tab, switch to Buy and sell first
                const tabs = Array.from(document.querySelectorAll('a, [role="tab"], [role="button"], span'));
                for (const el of tabs) {
                  if (el.getClientRects().length === 0) continue;
                  const t = (el.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
                  const href = String(el.getAttribute?.('href') || '').toLowerCase();
                  const ariaSel = el.closest('[aria-selected]')?.getAttribute('aria-selected');
                  if (
                    (t === 'buy and sell' || t === 'buy & sell' || href.includes('/buy_sell_discussion') || href.includes('/for_sale')) &&
                    ariaSel !== 'true'
                  ) {
                    const target = el.closest('a, [role="tab"], [role="button"]') || el;
                    const r = target.getBoundingClientRect();
                    if (r.width > 30 && r.height > 18 && r.width < 320) {
                      target.scrollIntoView({ block: 'center', behavior: 'instant' });
                      const rr = target.getBoundingClientRect();
                      return { kind: 'buy_and_sell_tab', found: true, x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) };
                    }
                  }
                }
                return { found: false };
              }

              const els = Array.from(document.querySelectorAll('a, [role="button"], button, span'));
              for (const el of els) {
                if (el.getClientRects().length === 0) continue;
                const t = (el.textContent || '').trim().toLowerCase();
                const href = el.getAttribute?.('href') || '';
                if (t === 'create new listing' || t === '+ create new listing' || href.includes('/marketplace/create')) {
                  const target = el.closest('a, [role="button"], button') || el;
                  const r = target.getBoundingClientRect();
                  if (r.width > 30 && r.height > 18) {
                    target.scrollIntoView({ block: 'center', behavior: 'instant' });
                    const rr = target.getBoundingClientRect();
                    return { kind: 'create_listing', found: true, x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) };
                  }
                }
              }
              return { found: false };
            })()
          `).catch(() => ({ found: false }));

          let createCoords = await findTriggerCoords();
          if (createCoords?.found && createCoords.kind === 'buy_and_sell_tab') {
            sendStep(1, 7, 'Step 1/7 · Opening Group Buy and sell tab...');
            await humanDelay(300, 550);
            await dispatchTrustedClick(createCoords.x, createCoords.y).catch(() => { });
            const tabWaitStart = Date.now();
            while (Date.now() - tabWaitStart < 4500) {
              if (isStale()) return { ok: false, status: 'cancelled' };
              await new Promise((r) => setTimeout(r, 350));
              createCoords = await findTriggerCoords();
              if (createCoords?.found && createCoords.kind === 'sell_something') break;
            }
          }

          if (createCoords?.found && createCoords.kind !== 'buy_and_sell_tab') {
            if (createCoords.kind === 'sell_something') {
              sendStep(1, 7, 'Step 1/7 · Clicking Sell Something in Group...');
            }
            await humanDelay(350, 650);
            await dispatchTrustedClick(createCoords.x, createCoords.y).catch(() => { });
            const t0 = Date.now();
            while (Date.now() - t0 < 8000) {
              if (isStale()) return { ok: false, status: 'cancelled' };
              stateProbe = await checkFormMounted();
              if (stateProbe.hasChooseType || stateProbe.hasRentalForm) break;
              await new Promise((r) => setTimeout(r, 350));
            }
          }
        }

        if (!stateProbe.hasRentalForm) {
          sendStep(2, 7, stateProbe.isGroupUrl ? 'Step 2/7 · Selecting Property for sale or rent...' : 'Step 2/7 · Selecting Home for sale or rent...');
          await humanDelay(450, 800);
          const rentalCardCoords = await wc.executeJavaScript(`
            (() => {
              const isGroup = String(location.href || '').toLowerCase().includes('/groups/');
              if (!isGroup) {
                const directLink = document.querySelector('a[href*="/marketplace/create/rental"]');
                if (directLink && directLink.getClientRects().length > 0) {
                  directLink.scrollIntoView({ block: 'center', behavior: 'instant' });
                  const r = directLink.getBoundingClientRect();
                  return { found: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
                }
              }

              ${LISTING_ROOT_HELPER}
              const scope = getListingRoot();
              const wants = ['property for sale or rent', 'home for sale or rent', 'property for sale or to let'];

              // Pass 1: Exact card heading text inside the listing-type modal
              const els = Array.from(scope.querySelectorAll('span, div, a, [role="button"]'));
              for (const el of els) {
                if (el.getClientRects().length === 0) continue;
                const t = (el.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
                if (wants.includes(t)) {
                  const target = el.closest('a, [role="button"], [tabindex="0"]') || el;
                  const r = target.getBoundingClientRect();
                  if (r.width > 60 && r.height > 40 && r.width < 600 && r.height < 480) {
                    target.scrollIntoView({ block: 'center', behavior: 'instant' });
                    const rr = target.getBoundingClientRect();
                    return { found: true, x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) };
                  }
                }
              }

              // Pass 2: Card container including title + subtitle
              const cards = Array.from(scope.querySelectorAll('a, [role="button"], [tabindex="0"]'));
              for (const card of cards) {
                if (card.getClientRects().length === 0) continue;
                const t = (card.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
                if (t.length > 160) continue;
                if (wants.some((w) => t.includes(w))) {
                  const r = card.getBoundingClientRect();
                  if (r.width > 60 && r.height > 40 && r.width < 600 && r.height < 480) {
                    card.scrollIntoView({ block: 'center', behavior: 'instant' });
                    const rr = card.getBoundingClientRect();
                    return { found: true, x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) };
                  }
                }
              }
              return { found: false };
            })()
          `).catch(() => ({ found: false }));

          if (rentalCardCoords?.found) {
            await dispatchTrustedClick(rentalCardCoords.x, rentalCardCoords.y).catch(() => { });
          } else if (!stateProbe.isGroupUrl) {
            await wc.loadURL('https://www.facebook.com/marketplace/create/rental').catch(() => { });
          }

          const t1 = Date.now();
          while (Date.now() - t1 < 11000) {
            if (isStale()) return { ok: false, status: 'cancelled' };
            stateProbe = await checkFormMounted();
            if (stateProbe.hasRentalForm) break;
            await new Promise((r) => setTimeout(r, 350));
          }
          await humanDelay(600, 1000);
        }
      }

      if (!stateProbe.hasRentalForm) {
        return {
          ok: false,
          status: 'error',
          error: stateProbe.isGroupUrl
            ? 'Group "Property for sale or rent" listing modal did not open (verify Group Buy & Sell tab and Facebook login).'
            : 'Marketplace listing form did not open (verify Facebook login).',
        };
      }

      if (stateProbe.isGroupUrl && postAsType === 'page' && pageName) {
        await ensureGroupActorInPage(true);
      }

      const prePhotoSafety = await checkMetaSafetyWarning();
      if (prePhotoSafety?.blocked) {
        return { ok: false, status: 'meta_safety_stop', error: prePhotoSafety.reason };
      }

      // Step 3: Attach photos safely via CDP DOM.setFileInputFiles & wait until uploads settle
      const tempFiles = await imagesPromise;
      let attachedPhotos = 0;
      if (tempFiles.length > 0) {
        sendStep(3, 7, `Step 3/7 · Uploading ${tempFiles.length} photos safely...`);
        try {
          await wc.executeJavaScript(`
            (() => {
              document.querySelectorAll('input[data-bh-mp-file-input]').forEach((el) => el.removeAttribute('data-bh-mp-file-input'));
              ${LISTING_ROOT_HELPER}
              const scope = getListingRoot();
              const fileInputs = Array.from(scope.querySelectorAll('input[type="file"]'));
              const picked =
                fileInputs.find((inp) => (inp.getAttribute('accept') || '').toLowerCase().includes('image')) ||
                fileInputs[0] ||
                null;
              if (picked) picked.setAttribute('data-bh-mp-file-input', '1');
            })()
          `).catch(() => { });

          const { root } = await wc.debugger.sendCommand('DOM.getDocument', { depth: -1, pierce: true });
          const markedRes = await wc.debugger.sendCommand('DOM.querySelector', {
            nodeId: root.nodeId,
            selector: 'input[data-bh-mp-file-input="1"]',
          }).catch(() => ({ nodeId: 0 }));

          let targetNodeId = markedRes?.nodeId || 0;
          if (!targetNodeId) {
            const markRes = await wc.debugger.sendCommand('DOM.querySelectorAll', {
              nodeId: root.nodeId,
              selector: 'input[type="file"]',
            }).catch(() => ({ nodeIds: [] }));
            const nodeIds = markRes?.nodeIds || [];
            for (const nid of nodeIds) {
              const desc = await wc.debugger.sendCommand('DOM.describeNode', { nodeId: nid }).catch(() => null);
              const attrs = desc?.node?.attributes || [];
              const acceptIdx = attrs.indexOf('accept');
              const acceptVal = acceptIdx >= 0 ? String(attrs[acceptIdx + 1] || '') : '';
              if (!acceptVal || acceptVal.includes('image')) {
                targetNodeId = nid;
                break;
              }
            }
            if (!targetNodeId && nodeIds.length > 0) targetNodeId = nodeIds[0];
          }
          if (targetNodeId) {
            await humanDelay(350, 650);
            await wc.debugger.sendCommand('DOM.setFileInputFiles', {
              nodeId: targetNodeId,
              files: tempFiles,
            });
            attachedPhotos = tempFiles.length;
            await wc.executeJavaScript(`
              (() => {
                document.querySelectorAll('input[data-bh-mp-file-input]').forEach((el) => el.removeAttribute('data-bh-mp-file-input'));
              })()
            `).catch(() => { });
            // Poll Facebook's "Photos · N / 50" indicator until upload finishes or 12s elapses
            const uploadWaitStart = Date.now();
            while (Date.now() - uploadWaitStart < 12000) {
              if (isStale()) return { ok: false, status: 'cancelled' };
              const uploadProbe = await wc.executeJavaScript(`
                (() => {
                  ${LISTING_ROOT_HELPER}
                  const scope = getListingRoot();
                  const txt = (scope === document ? document.body?.innerText : scope.innerText) || '';
                  const m = txt.match(/Photos\\s*[·•]?\\s*(\\d+)\\s*\\/\\s*50/i);
                  const count = m ? Number(m[1]) : 0;
                  const spin = scope.querySelectorAll('[role="progressbar"]').length;
                  return { count, spin };
                })()
              `).catch(() => ({ count: 0, spin: 0 }));
              if (uploadProbe.count >= tempFiles.length && uploadProbe.spin === 0) break;
              await new Promise((r) => setTimeout(r, 600));
            }
            await humanDelay(700, 1200);
          }
        } catch (err) {
          console.warn('[MARKETPLACE CDP PHOTO WARN]', err?.message);
        }
      }
      if (isStale()) return { ok: false, status: 'cancelled' };

      // Helper in page context to click a combobox matching label, always pick its first option, and verify selection
      const selectFirstDropdownOption = async (labelCandidates) => {
        const readTriggerState = async () => {
          return await wc.executeJavaScript(`
            (() => {
              ${LISTING_ROOT_HELPER}
              const scope = getListingRoot();
              const wants = ${JSON.stringify(labelCandidates.map((s) => s.toLowerCase()))};
              const norm = (s) => String(s || '').replace(/\\s+/g, ' ').trim().toLowerCase();
              const findBox = () => {
                const triggers = Array.from(scope.querySelectorAll('[role="combobox"], [aria-haspopup="listbox"], label[aria-label], div[role="button"][aria-expanded]'));
                for (const el of triggers) {
                  if (el.getClientRects().length === 0) continue;
                  const aria = norm(el.getAttribute('aria-label'));
                  const txt = norm(el.innerText || el.textContent);
                  const lblSpan = el.querySelector('span, label');
                  const combined = (aria + ' ' + txt + ' ' + norm(lblSpan?.textContent)).trim();
                  if (wants.some((w) => combined.includes(w))) return el;
                }
                const spans = Array.from(scope.querySelectorAll('span, label'));
                for (const sp of spans) {
                  const st = norm(sp.textContent);
                  if (wants.some((w) => st === w || st.startsWith(w))) {
                    const box = sp.closest('[role="combobox"], [aria-haspopup="listbox"], [role="button"], label');
                    if (box && box.getClientRects().length > 0 && (scope === document || scope.contains(box))) return box;
                  }
                }
                return null;
              };
              const el = findBox();
              if (!el) return { found: false };
              el.scrollIntoView({ block: 'center', behavior: 'instant' });
              const r = el.getBoundingClientRect();
              if (r.width <= 40 || r.height <= 20) return { found: false };
              const lines = String(el.innerText || el.textContent || '')
                .split('\\n')
                .map((s) => s.trim())
                .filter(Boolean);
              return {
                found: true,
                hasValue: lines.length >= 2,
                text: norm(el.innerText || el.textContent),
                x: Math.round(r.left + r.width / 2),
                y: Math.round(r.top + r.height / 2),
                left: Math.round(r.left),
                right: Math.round(r.right),
                top: Math.round(r.top),
                bottom: Math.round(r.bottom),
              };
            })()
          `).catch(() => ({ found: false }));
        };

        // Wait up to 1.8s in case Facebook is still rendering/updating this dropdown after the previous one
        let trigger = { found: false };
        const waitTrigStart = Date.now();
        while (Date.now() - waitTrigStart < 1800) {
          if (isStale()) return false;
          trigger = await readTriggerState();
          if (trigger?.found) break;
          await new Promise((r) => setTimeout(r, 150));
        }
        if (!trigger?.found) return false;
        if (trigger.hasValue) return true;

        const dispatchKey = async (key, code, vk) => {
          await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
            type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk,
          });
          await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
            type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk,
          });
        };

        wc.focus();

        for (let attempt = 0; attempt < 3; attempt += 1) {
          if (isStale()) return false;
          // Re-scroll & measure fresh coordinates cleanly before clicking
          trigger = await readTriggerState();
          if (!trigger?.found) return false;
          if (trigger.hasValue) return true;
          await new Promise((r) => setTimeout(r, 120));
          trigger = await readTriggerState();
          if (!trigger?.found) return false;

          await dispatchTrustedClick(trigger.x, trigger.y).catch(() => { });

          // Poll up to 1.5s for the opened dropdown option list to appear
          let firstOpt = { found: false };
          const waitOptStart = Date.now();
          while (Date.now() - waitOptStart < 1500) {
            if (isStale()) return false;
            await new Promise((r) => setTimeout(r, 150));
            firstOpt = await wc.executeJavaScript(`
              (() => {
                const trigLeft = ${Number(trigger.left || 0)};
                const trigRight = ${Number(trigger.right || 0)};
                const trigTop = ${Number(trigger.top || 0)};
                const candidates = Array.from(document.querySelectorAll(
                  '[role="listbox"] [role="option"], [role="listbox"] [role="menuitemradio"], [role="listbox"] [role="menuitem"], [role="listbox"] [role="radio"], [role="listbox"] [role="button"], [role="option"], [role="menuitemradio"], [role="menuitem"]'
                ));
                const valid = [];
                for (const o of candidates) {
                  if (o.getClientRects().length === 0) continue;
                  const style = window.getComputedStyle(o);
                  if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
                  const txt = String(o.innerText || o.textContent || '').trim();
                  if (!txt) continue;
                  const r = o.getBoundingClientRect();
                  const alignsHoriz = r.left >= trigLeft - 60 && r.left <= trigRight + 60;
                  if (alignsHoriz && r.width > 30 && r.height >= 16 && r.height <= 90 && r.top >= trigTop - 20 && r.bottom <= window.innerHeight) {
                    valid.push({ top: r.top, x: Math.round(r.left + Math.min(r.width / 2, 120)), y: Math.round(r.top + r.height / 2) });
                  }
                }
                if (valid.length === 0) return { found: false };
                valid.sort((a, b) => a.top - b.top);
                return { found: true, x: valid[0].x, y: valid[0].y };
              })()
            `).catch(() => ({ found: false }));
            if (firstOpt?.found) break;
          }

          if (firstOpt?.found) {
            await dispatchTrustedClick(firstOpt.x, firstOpt.y).catch(() => { });
            await new Promise((r) => setTimeout(r, 480));
          } else {
            await dispatchKey('ArrowDown', 'ArrowDown', 40).catch(() => { });
            await new Promise((r) => setTimeout(r, 150));
            await dispatchKey('Enter', 'Enter', 13).catch(() => { });
            await new Promise((r) => setTimeout(r, 480));
          }

          const checkAfter = await readTriggerState();
          if (checkAfter?.hasValue || (checkAfter?.text && trigger.text && checkAfter.text !== trigger.text)) return true;

          // Close any lingering menu cleanly before next retry
          await dispatchKey('Escape', 'Escape', 27).catch(() => { });
          await new Promise((r) => setTimeout(r, 250));
        }
        return false;
      };

      // Step 4 & Step 5: Always select the first option for both Listing type and Property/Rental type dropdowns
      sendStep(4, 7, 'Step 4/7 · Selecting first sale/rent option...');
      await selectFirstDropdownOption([
        'home for sale or rent',
        'property for sale or to let',
        'property for sale or rent',
        'sale or rent',
        'for sale or to let',
        'sale or to let',
      ]);
      if (isStale()) return { ok: false, status: 'cancelled' };
      await humanDelay(750, 1050);

      sendStep(5, 7, 'Step 5/7 · Selecting first property type option...');
      await selectFirstDropdownOption([
        'type of property for rent',
        'type of property for sale',
        'type of property',
        'rental type',
        'property type',
        'home type',
      ]);
      if (isStale()) return { ok: false, status: 'cancelled' };
      await humanDelay(550, 900);

      // Helper to fill React text/number input or textarea reliably
      const fillLabeledField = async (labelCandidates, rawVal, isLocation = false) => {
        const val = String(rawVal ?? '').trim();
        if (!val) return false;
        const fieldInfo = await wc.executeJavaScript(`
          (() => {
            ${LISTING_ROOT_HELPER}
            const scope = getListingRoot();
            const wants = ${JSON.stringify(labelCandidates.map((s) => s.toLowerCase()))};
            const isLoc = ${JSON.stringify(Boolean(isLocation))};
            const inputs = Array.from(scope.querySelectorAll('input:not([type="file"]):not([type="hidden"]), textarea'));
            let target = null;
            for (const inp of inputs) {
              if (inp.getClientRects().length === 0) continue;
              const aria = (inp.getAttribute('aria-label') || '').toLowerCase();
              const ph = (inp.getAttribute('placeholder') || '').toLowerCase();
              const id = inp.id || '';
              const lbl = id ? (scope.querySelector('label[for="' + CSS.escape(id) + '"]')?.innerText || '').toLowerCase() : '';
              let ownContainerTxt = (inp.closest('label, [aria-label]')?.innerText || '').slice(0, 140).toLowerCase();
              if (!ownContainerTxt) {
                let p = inp.parentElement;
                for (let step = 0; step < 4 && p; step += 1) {
                  if (p.querySelectorAll('input:not([type="file"]):not([type="hidden"]), textarea').length === 1) {
                    const txt = (p.innerText || '').trim();
                    if (txt) {
                      ownContainerTxt = txt.slice(0, 140).toLowerCase();
                      break;
                    }
                  }
                  p = p.parentElement;
                }
              }
              const blob = aria + ' ' + ph + ' ' + lbl + ' ' + ownContainerTxt;
              if (wants.some((w) => blob.includes(w))) {
                target = inp;
                break;
              }
            }
            // Fallback for Location: Facebook renders a pin-icon combobox input (often without text placeholder)
            if (!target && isLoc) {
              target =
                inputs.find((inp) => inp.getClientRects().length > 0 && inp.getAttribute('role') === 'combobox' && inp.tagName === 'INPUT') ||
                inputs.find((inp) => {
                  if (inp.getClientRects().length === 0 || inp.tagName !== 'INPUT') return false;
                  let p = inp.closest('label') || inp.parentElement;
                  for (let step = 0; step < 3 && p; step += 1) {
                    if (p.querySelectorAll('input:not([type="file"]):not([type="hidden"])').length === 1) {
                      if (p.querySelector('svg, i') && !(p.innerText || '').trim()) return true;
                    }
                    p = p.parentElement;
                  }
                  return false;
                }) ||
                null;
            }
            if (!target) return { found: false };
            target.scrollIntoView({ block: 'center', behavior: 'instant' });
            const r = target.getBoundingClientRect();
            if (!isLoc) {
              const isTextarea = target.tagName === 'TEXTAREA';
              const proto = isTextarea ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
              const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
              target.focus();
              if (setter) {
                setter.call(target, ${JSON.stringify(val)});
                target.dispatchEvent(new Event('input', { bubbles: true }));
                target.dispatchEvent(new Event('change', { bubbles: true }));
              } else {
                target.value = ${JSON.stringify(val)};
                target.dispatchEvent(new Event('input', { bubbles: true }));
              }
            }
            return {
              found: true,
              x: Math.round(r.left + r.width / 2),
              y: Math.round(r.top + r.height / 2),
              bottom: Math.round(r.bottom),
              valueAfter: String(target.value ?? ''),
            };
          })()
        `).catch(() => ({ found: false }));

        if (!fieldInfo?.found) return false;
        if (!isLocation && fieldInfo.valueAfter !== val) {
          await dispatchTrustedClick(fieldInfo.x, fieldInfo.y).catch(() => { });
          await new Promise((r) => setTimeout(r, 140));
          await wc.debugger.sendCommand('Input.insertText', { text: val }).catch(() => { });
          await new Promise((r) => setTimeout(r, 120));
        }
        if (isLocation) {
          // Click Location box, clear existing text, and paste via CDP Input.insertText so Facebook triggers typeahead results
          await dispatchTrustedClick(fieldInfo.x, fieldInfo.y).catch(() => { });
          await new Promise((r) => setTimeout(r, 200));
          await wc.executeJavaScript(`
            (() => {
              const inp = document.activeElement;
              if (inp && ('value' in inp)) {
                inp.select?.();
              }
            })()
          `).catch(() => { });
          await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
            type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8,
          }).catch(() => { });
          await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
            type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8,
          }).catch(() => { });
          await wc.debugger.sendCommand('Input.insertText', { text: val }).catch(() => { });

          // Wait up to 3.5s for autocomplete dropdown below Location field, then select the 1st result
          let locPick = { found: false };
          const waitLocStart = Date.now();
          while (Date.now() - waitLocStart < 3500) {
            if (isStale()) return false;
            await new Promise((r) => setTimeout(r, 250));
            locPick = await wc.executeJavaScript(`
              (() => {
                const fieldBottom = ${Number(fieldInfo.bottom || 0)};
                const opts = Array.from(document.querySelectorAll(
                  '[role="listbox"] [role="option"], ul[role="listbox"] li, [role="option"], [role="listbox"] [role="button"], [role="listbox"] > div > div'
                ));
                const valid = [];
                for (const o of opts) {
                  if (o.getClientRects().length === 0) continue;
                  const t = (o.innerText || '').trim();
                  if (!t || t.length < 3) continue;
                  const r = o.getBoundingClientRect();
                  if (r.width > 80 && r.height >= 24 && r.height <= 140 && r.top >= fieldBottom - 20 && r.bottom <= window.innerHeight) {
                    valid.push({ el: o, top: r.top, x: Math.round(r.left + Math.min(r.width / 2, 140)), y: Math.round(r.top + r.height / 2) });
                  }
                }
                if (valid.length === 0) return { found: false };
                valid.sort((a, b) => a.top - b.top);
                return { found: true, x: valid[0].x, y: valid[0].y };
              })()
            `).catch(() => ({ found: false }));
            if (locPick?.found) break;
          }

          if (locPick?.found) {
            await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
              type: 'mouseMoved', x: locPick.x, y: locPick.y, button: 'none',
            }).catch(() => { });
            await new Promise((r) => setTimeout(r, 60));
            await dispatchTrustedClick(locPick.x, locPick.y).catch(() => { });
            await new Promise((r) => setTimeout(r, 450));
          } else {
            // Keyboard fallback: ArrowDown + Enter
            await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
              type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40,
            }).catch(() => { });
            await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
              type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40,
            }).catch(() => { });
            await new Promise((r) => setTimeout(r, 150));
            await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
              type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
            }).catch(() => { });
            await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
              type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
            }).catch(() => { });
            await new Promise((r) => setTimeout(r, 350));
          }
        }
        return true;
      };

      // Step 6: Fill Bedrooms, Bathrooms, Price, Location, Description, Square meters step-by-step with human delays
      sendStep(6, 7, 'Step 6/7 · Filling Bedrooms, Price, Location & Description...');
      if (bedrooms) {
        await fillLabeledField(['number of bedrooms', 'bedrooms'], bedrooms);
        await humanDelay(380, 680);
      }
      if (bathrooms) {
        await fillLabeledField(['number of bathrooms', 'bathrooms'], bathrooms);
        await humanDelay(380, 680);
      }
      if (price) {
        await fillLabeledField(['price per month', 'price'], price);
        await humanDelay(420, 750);
      }
      if (location) {
        await fillLabeledField(['rental location', 'location', 'neighborhood', 'city', 'address', 'postal'], location, true);
        await humanDelay(550, 900);
      }
      if (description) {
        await fillLabeledField(['rental description', 'property description', 'description'], description);
        await humanDelay(500, 850);
      }
      if (sqm) {
        const cleanSqm = String(sqm).trim().match(/^\d+/)?.[0] || String(sqm).replace(/[^\d]/g, '').trim();
        if (cleanSqm) {
          const expandedAdvanced = await wc.executeJavaScript(`
            (() => {
              ${LISTING_ROOT_HELPER}
              const scope = getListingRoot();
              const els = Array.from(scope.querySelectorAll('[aria-expanded="false"], [role="button"][aria-expanded="false"]'));
              for (const el of els) {
                if (el.getClientRects().length === 0) continue;
                const txt = (el.innerText || '').toLowerCase();
                if (txt.includes('advanced details')) {
                  el.scrollIntoView({ block: 'center', behavior: 'instant' });
                  const r = el.getBoundingClientRect();
                  return { click: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
                }
              }
              return { click: false };
            })()
          `).catch(() => ({ click: false }));
          if (expandedAdvanced?.click) {
            await dispatchTrustedClick(expandedAdvanced.x, expandedAdvanced.y).catch(() => { });
            await humanDelay(300, 500);
          }
          await fillLabeledField(
            ['square metres', 'square meters', 'sq metres', 'sq meters', 'square metre', 'square meter', 'sq. metres', 'sq. meters', 'sqm'],
            cleanSqm,
          );
          await humanDelay(450, 780);
        }
      }

      if (isStale()) return { ok: false, status: 'cancelled' };

      const postFillSafety = await checkMetaSafetyWarning();
      if (postFillSafety?.blocked) {
        return { ok: false, status: 'meta_safety_stop', error: postFillSafety.reason };
      }

      // Step 7: Optional Next & Publish / Post (waits for form/draft validation safely first)
      let clickedNext = false;
      let clickedPublish = false;
      if (autoNext || autoPublish) {
        sendStep(7, 7, 'Step 7/7 · Verifying listing draft before advancing...');
        await humanDelay(1100, 1750);
        const nextBtn = await wc.executeJavaScript(`
          (() => {
            ${LISTING_ROOT_HELPER}
            const scope = getListingRoot();
            const btns = Array.from(scope.querySelectorAll('[aria-label="Next"], div[role="button"], button'));
            for (const b of btns) {
              const t = (b.textContent || '').trim().toLowerCase();
              const aria = (b.getAttribute('aria-label') || '').trim().toLowerCase();
              const disabled = b.getAttribute('aria-disabled') === 'true' || b.disabled;
              if (!disabled && (t === 'next' || aria === 'next')) {
                b.scrollIntoView({ block: 'center', behavior: 'instant' });
                const r = b.getBoundingClientRect();
                if (r.width > 40 && r.height > 20) {
                  return { found: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
                }
              }
            }
            return { found: false };
          })()
        `).catch(() => ({ found: false }));

        if (nextBtn?.found) {
          await dispatchTrustedClick(nextBtn.x, nextBtn.y).catch(() => { });
          clickedNext = true;
          await humanDelay(1200, 1800);
        }

        const postNextSafety = await checkMetaSafetyWarning();
        if (postNextSafety?.blocked) {
          return { ok: false, status: 'meta_safety_stop', error: postNextSafety.reason };
        }

        if (autoPublish) {
          const pubBtn = await wc.executeJavaScript(`
            (() => {
              ${LISTING_ROOT_HELPER}
              const scope = getListingRoot();
              const isDialogScope = scope !== document;
              const btns = Array.from(scope.querySelectorAll('[aria-label="Publish"], [aria-label="Post"], div[role="button"], button'));
              const matchBtn = (wantLabels) => {
                for (const b of btns) {
                  if (b.getClientRects().length === 0) continue;
                  const t = (b.textContent || '').trim().toLowerCase();
                  const aria = (b.getAttribute('aria-label') || '').trim().toLowerCase();
                  const disabled = b.getAttribute('aria-disabled') === 'true' || b.disabled;
                  if (!disabled && (wantLabels.includes(t) || wantLabels.includes(aria))) {
                    b.scrollIntoView({ block: 'center', behavior: 'instant' });
                    const r = b.getBoundingClientRect();
                    if (r.width > 40 && r.height > 20) {
                      return { found: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
                    }
                  }
                }
                return null;
              };
              const pub = matchBtn(['publish']) || (isDialogScope ? matchBtn(['post']) : null);
              return pub || { found: false };
            })()
          `).catch(() => ({ found: false }));
          if (pubBtn?.found) {
            await beginPublishUrlCaptureOnWc(wc, {
              boxId: targetEntry.boxId || '',
              tabId: targetEntry.id || '',
              canvasId: targetEntry.canvasId || '',
              platform: 'marketplace',
            });
            await dispatchTrustedClick(pubBtn.x, pubBtn.y).catch(() => { });
            clickedPublish = true;
            await humanDelay(1800, 2500);
          }
        }
      }

      let marketplacePublishedUrl = '';
      if (clickedPublish) {
        marketplacePublishedUrl = await waitAndHarvestPublishedUrl(wc, 'marketplace', 4200);
      } else if (clickedNext && isInsiteTab) {
        await installPublishUrlHarvesterOnWc(wc, {
          boxId: targetEntry.boxId || '',
          tabId: targetEntry.id || '',
          canvasId: targetEntry.canvasId || '',
          platform: 'marketplace',
        });
      }

      if (debuggerAttachedByUs && !wc.isDestroyed() && wc.debugger.isAttached()) {
        try { wc.debugger.detach(); } catch (_) { }
      }

      targetEntry.status = 'done';
      targetEntry.statusMessage = clickedPublish
        ? 'Published listing ✓'
        : clickedNext
          ? 'Ready to Publish ✓'
          : `Filled (${attachedPhotos} photos) ✓`;
      syncEntryState();
      const doneStage = clickedPublish ? 'published' : clickedNext ? 'ready_publish' : 'filled';
      if (isInsiteTab) {
        emitInsiteProgress({
          kind: 'social_autofill',
          platform: 'marketplace',
          step: clickedPublish ? 'published' : 'filled',
          marketplaceStage: doneStage,
          tabId: targetEntry.id,
          boxId: targetEntry.boxId || '',
          canvasId: targetEntry.canvasId || '',
          attachedCount: attachedPhotos,
          ...(marketplacePublishedUrl ? { publishedUrl: marketplacePublishedUrl, postUrl: marketplacePublishedUrl } : {}),
          message: targetEntry.statusMessage,
        });
      }
      return {
        ok: true,
        boxId: targetEntry.boxId,
        tabId: targetEntry.id || '',
        status: doneStage,
        attachedCount: attachedPhotos,
        clickedNext,
        clickedPublish,
        ...(marketplacePublishedUrl ? { publishedUrl: marketplacePublishedUrl } : {}),
      };
    } catch (err) {
      targetEntry.status = 'error';
      targetEntry.statusMessage = err?.message || 'Fill error';
      syncEntryState();
      if (isInsiteTab) {
        emitInsiteProgress({
          kind: 'social_autofill',
          platform: 'marketplace',
          step: 'error',
          marketplaceStage: 'error',
          tabId: targetEntry.id,
          boxId: targetEntry.boxId || '',
          canvasId: targetEntry.canvasId || '',
          message: targetEntry.statusMessage,
        });
      }
      if (debuggerAttachedByUs && myFillToken === targetEntry.fillToken && !wc.isDestroyed() && wc.debugger.isAttached()) {
        try { wc.debugger.detach(); } catch (_) { }
      }
      return { ok: false, boxId: targetEntry.boxId, status: 'error', error: err.message };
    }
  };

  ipcMain.handle('marketplace-view:fill-current', async (_event, payload = {}) => {
    const bid = payload?.boxId || activeMarketplaceBoxId;
    const insiteMatch = bid
      ? insiteSession.tabs.find((t) => t.boxId === String(bid) && t.view && !t.view.webContents.isDestroyed())
      : null;
    if (insiteMatch) {
      return runMarketplaceAutofillOnEntry(insiteMatch, payload, { isInsite: true });
    }
    const targetEntry = marketplaceViews.get(bid);
    return runMarketplaceAutofillOnEntry(targetEntry, payload, { isInsite: false });
  });

  ipcMain.handle('marketplace-view:click-publish', async (_event, payload = {}) => {
    const targetEntry = marketplaceViews.get(payload?.boxId || activeMarketplaceBoxId);
    if (!targetEntry || targetEntry.view.webContents.isDestroyed()) {
      return { ok: false, error: 'Marketplace browser view not active' };
    }
    const wc = targetEntry.view.webContents;
    try {
      const res = await wc.executeJavaScript(`
        (() => {
          const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((d) => d.getClientRects().length > 0);
          const activeDialog = dialogs.slice().reverse().find((d) => {
            const t = (d.innerText || '').toLowerCase();
            return t.includes('property for sale') || t.includes('home for sale') || t.includes('number of bedrooms') || t.includes('property description');
          });
          const scope = activeDialog || document;
          const btns = Array.from(scope.querySelectorAll('[aria-label="Publish"], [aria-label="Post"], [aria-label="Next"], div[role="button"], button'));
          for (const b of btns) {
            const t = (b.textContent || '').trim().toLowerCase();
            const aria = (b.getAttribute('aria-label') || '').trim().toLowerCase();
            const disabled = b.getAttribute('aria-disabled') === 'true' || b.disabled;
            if (!disabled && (t === 'publish' || aria === 'publish' || (activeDialog && (t === 'post' || aria === 'post')))) {
              b.click();
              return { ok: true, action: 'publish' };
            }
          }
          return { ok: false, error: 'Publish button not ready yet' };
        })()
      `);
      return res;
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // ── In-App Multi-Tab Insite Browser Engine & CDP Tab Automation ──────────
  const getInsitePartition = (profileKey) =>
    `persist:insite-profile-${String(profileKey || 'default').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`;

  const getCleanChromeUserAgent = (ses) => {
    try {
      const base = (ses && typeof ses.getUserAgent === 'function' ? ses.getUserAgent() : app.userAgentFallback) || '';
      const cleaned = base
        .replace(/\s+Electron\/[^\s]+/ig, '')
        .replace(/\s+bolthaven[^\s]*/ig, '')
        .replace(/\s+frontend[^\s]*/ig, '');
      if (cleaned.includes('Chrome/')) return cleaned;
    } catch (_) { }
    return 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
  };

  const insiteSession = {
    profileKey: '',
    partition: '',
    groupName: '',
    tabs: [], // [{ id, title, url, canvasId, isLoading, status, view }]
    activeTabId: null,
    activeTabIdByCanvas: {}, // canvasId -> tabId
    boundsByCanvas: {}, // canvasId -> { x, y, width, height }
    rendererFocusCanvasId: '',
    visibleCanvasId: '',
    bounds: { x: 80, y: 120, width: 1080, height: 680 },
    hasRendererBounds: false,
    visible: false,
    minimized: false,
    minimizedByCanvas: {},
  };

  const isInsiteCanvasMinimized = (canvasId = '') => {
    const cid = String(canvasId || insiteSession.visibleCanvasId || insiteSession.rendererFocusCanvasId || '').trim();
    if (cid && insiteSession.minimizedByCanvas && Object.prototype.hasOwnProperty.call(insiteSession.minimizedByCanvas, cid)) {
      return Boolean(insiteSession.minimizedByCanvas[cid]);
    }
    return Boolean(insiteSession.minimized);
  };

  const resolveDefaultInsiteOverlayBounds = (explicitBounds = null) => {
    if (explicitBounds) return explicitBounds;
    if (insiteSession.hasRendererBounds && insiteSession.bounds) {
      return insiteSession.bounds;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      const [w, h] = mainWindow.getContentSize();
      const bw = Math.min(1160, Math.max(580, w - 110));
      const bh = Math.min(760, Math.max(420, h - 110));
      return {
        x: Math.max(32, Math.round((w - bw) / 2)) + 1,
        y: Math.max(32, Math.round((h - bh) / 2)) + 82,
        width: Math.max(240, bw - 2),
        height: Math.max(180, bh - 99),
      };
    }
    return { x: 64, y: 120, width: 1020, height: 620 };
  };
  let insiteTabSeq = 1;
  let insiteRunSeq = 1;
  let insiteRunToken = 0;
  let insiteStopToken = 0;
  let insiteActiveRunCount = 0;
  let insiteCloseEpoch = 0;
  const activeInsiteRuns = new Map(); // runId -> { runId, nodeId, boxId, canvasId, groupName, profileKey, kind, cancelled }

  const resolveCanvasActiveTab = (canvasId = '') => {
    const cid = String(canvasId || '').trim();
    if (!cid) {
      return insiteSession.tabs.find((t) => t.id === insiteSession.activeTabId) || insiteSession.tabs[0] || null;
    }
    const mappedId = insiteSession.activeTabIdByCanvas?.[cid];
    if (mappedId) {
      const mapped = insiteSession.tabs.find((t) => t.id === mappedId && (!t.canvasId || t.canvasId === cid));
      if (mapped) return mapped;
    }
    return insiteSession.tabs.find((t) => t.canvasId === cid) || null;
  };

  const buildInsiteTabsSnapshot = () => {
    const profileKeys = new Set(
      insiteSession.tabs
        .map((t) => t.profileKey || insiteSession.profileKey || 'default')
        .filter(Boolean)
    );
    const activeRuns = Array.from(activeInsiteRuns.values())
      .filter((r) => !r.cancelled)
      .map((r) => ({
        runId: r.runId,
        nodeId: r.nodeId || '',
        boxId: r.boxId || '',
        canvasId: r.canvasId || '',
        groupName: r.groupName || '',
        profileKey: r.profileKey || '',
        kind: r.kind || '',
      }));
    return {
      profileKey: insiteSession.profileKey,
      profileCount: profileKeys.size,
      groupName: insiteSession.groupName,
      activeTabId: insiteSession.activeTabId,
      activeTabIdByCanvas: { ...(insiteSession.activeTabIdByCanvas || {}) },
      visibleCanvasId: insiteSession.visibleCanvasId || '',
      visible: insiteSession.visible,
      isRunning: insiteActiveRunCount > 0 || activeRuns.length > 0 || insiteSession.tabs.some((t) => t.status === 'running'),
      activeRuns,
      runningNodeIds: Array.from(new Set(activeRuns.flatMap((r) => [r.nodeId, r.boxId].filter(Boolean)))),
      runningGroupNames: Array.from(new Set(activeRuns.map((r) => r.groupName).filter(Boolean))),
      tabs: insiteSession.tabs.map((t, idx) => ({
        id: t.id,
        index: idx + 1,
        title: t.title || `Tab ${idx + 1}`,
        url: t.url || '',
        profileKey: t.profileKey || insiteSession.profileKey || '',
        profileName: t.profileName || t.profileKey || insiteSession.profileKey || 'Profile',
        partition: t.partition || insiteSession.partition || '',
        boxId: t.boxId || '',
        boxLabel: t.boxLabel || '',
        canvasId: t.canvasId || '',
        platform: t.platform || '',
        groupName: t.groupName || '',
        statusMessage: t.statusMessage || '',
        isLoading: Boolean(t.isLoading),
        status: t.status || 'idle',
      })),
    };
  };

  const emitInsiteTabsState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('insite-tabs:state-changed', buildInsiteTabsSnapshot());
  };

  ipcMain.handle('insite-tabs:get-state', () => buildInsiteTabsSnapshot());

  const emitInsiteProgress = (payload) => {
    if (payload && (payload.tabId || payload.boxId)) {
      const targetTab = insiteSession.tabs.find(
        (t) => (payload.tabId && t.id === payload.tabId) || (payload.boxId && t.boxId === String(payload.boxId))
      );
      if (targetTab) {
        if (payload.message) targetTab.statusMessage = String(payload.message);
        if (payload.step === 'filled' || payload.step === 'published' || payload.step === 'completed' || payload.step === 'done') targetTab.status = 'done';
        else if (payload.step === 'error') targetTab.status = 'error';
        else if (['filling', 'uploading_media', 'publishing', 'stage1_running', 'generating_image', 'running'].includes(payload.step)) targetTab.status = 'running';
        emitInsiteTabsState();
      }
    }
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('insite-tabs:progress', payload);
  };

  const layoutInsiteActiveTab = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const activeBounds =
      (insiteSession.visibleCanvasId && insiteSession.boundsByCanvas?.[insiteSession.visibleCanvasId]) ||
      insiteSession.bounds;
    const rawX = Number(activeBounds?.x);
    const rawY = Number(activeBounds?.y);
    const rawW = Number(activeBounds?.width);
    const rawH = Number(activeBounds?.height);
    const viewBounds = {
      x: Math.round(Number.isFinite(rawX) ? rawX : 80),
      y: Math.round(Number.isFinite(rawY) ? rawY : 120),
      width: Math.max(240, Math.round(Number.isFinite(rawW) && rawW > 0 ? rawW : 1000)),
      height: Math.max(200, Math.round(Number.isFinite(rawH) && rawH > 0 ? rawH : 640)),
    };
    const currentChildren = mainWindow.contentView.children || [];
    const hasChild = (view) => Boolean(view && currentChildren.includes(view));
    const displayTab = !insiteSession.visible
      ? null
      : (resolveCanvasActiveTab(insiteSession.visibleCanvasId) ||
        insiteSession.tabs.find((t) => t.id === insiteSession.activeTabId) ||
        null);

    if (!insiteSession.visible || !displayTab) {
      insiteSession._lastTopTabId = null;
      for (const tab of insiteSession.tabs) {
        if (!tab.view || tab.view.webContents.isDestroyed()) continue;
        try {
          // Prefer WebContentsView.setVisible(false) so macOS NSView hierarchy stays intact while hidden
          if (typeof tab.view.setVisible === 'function') {
            if (!hasChild(tab.view)) {
              mainWindow.contentView.addChildView(tab.view);
              tab.view.__eaAttached = true;
            }
            tab.view.setVisible(false);
          } else if (hasChild(tab.view)) {
            mainWindow.contentView.removeChildView(tab.view);
            tab.view.__eaAttached = false;
            tab._lastBounds = null;
          }
        } catch (_) { }
      }
      return;
    }

    const syncBoundsIfChanged = (tab, force = false) => {
      const b = tab._lastBounds;
      if (
        force ||
        !b ||
        b.x !== viewBounds.x ||
        b.y !== viewBounds.y ||
        b.width !== viewBounds.width ||
        b.height !== viewBounds.height
      ) {
        tab.view.setBounds(viewBounds);
        tab._lastBounds = { ...viewBounds };
      }
    };

    const inactiveTabs = insiteSession.tabs.filter((t) => t.id !== displayTab.id);
    for (const tab of inactiveTabs) {
      if (!tab.view || tab.view.webContents.isDestroyed()) continue;
      try {
        const wasAttached = hasChild(tab.view);
        if (!wasAttached) {
          mainWindow.contentView.addChildView(tab.view);
          tab.view.__eaAttached = true;
        }
        syncBoundsIfChanged(tab, !wasAttached);
        if (typeof tab.view.setVisible === 'function') {
          tab.view.setVisible(false);
        }
      } catch (_) { }
    }

    if (displayTab && displayTab.view && !displayTab.view.webContents.isDestroyed()) {
      try {
        const latestChildren = mainWindow.contentView.children || [];
        const wasAttached = hasChild(displayTab.view);
        const isAlreadyTop =
          wasAttached &&
          ((latestChildren.length > 0 && latestChildren[latestChildren.length - 1] === displayTab.view) ||
            insiteSession._lastTopTabId === displayTab.id);
        if (!isAlreadyTop) {
          mainWindow.contentView.addChildView(displayTab.view);
          displayTab.view.__eaAttached = true;
          insiteSession._lastTopTabId = displayTab.id;
        }
        if (typeof displayTab.view.setVisible === 'function') {
          displayTab.view.setVisible(true);
        }
        syncBoundsIfChanged(displayTab, !wasAttached);
      } catch (_) { }
    }
  };

  const closeSingleInsiteTab = (tabId) => {
    const idx = insiteSession.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    const [removed] = insiteSession.tabs.splice(idx, 1);
    removed.closed = true;
    try {
      if (insiteSession._lastTopTabId === tabId) {
        insiteSession._lastTopTabId = null;
      }
      safeCloseWebContentsView(removed.view);
    } catch (_) { }
    if (removed.canvasId) {
      const sameCanvasNext = insiteSession.tabs.find((t) => t.canvasId === removed.canvasId) || null;
      if (sameCanvasNext) {
        insiteSession.activeTabIdByCanvas[removed.canvasId] = sameCanvasNext.id;
      } else {
        delete insiteSession.activeTabIdByCanvas[removed.canvasId];
      }
    }
    if (insiteSession.activeTabId === tabId) {
      const nextTab = insiteSession.tabs[Math.min(idx, insiteSession.tabs.length - 1)] || null;
      insiteSession.activeTabId = nextTab?.id || null;
      if (nextTab) {
        insiteSession.profileKey = nextTab.profileKey || insiteSession.profileKey;
        insiteSession.partition = nextTab.partition || insiteSession.partition;
      }
    }
    if (insiteSession.tabs.length === 0) {
      insiteSession.visible = false;
      insiteSession.visibleCanvasId = '';
    }
    layoutInsiteActiveTab();
    emitInsiteTabsState();
  };

  const insiteLogPath = path.join(os.homedir(), '.bolthaven-insite-outputs', 'insite_lifecycle.log');
  const logInsiteLifecycle = (event, data = {}) => {
    try {
      fs.mkdirSync(path.dirname(insiteLogPath), { recursive: true });
      if (fs.existsSync(insiteLogPath) && fs.statSync(insiteLogPath).size > 65536) {
        fs.writeFileSync(insiteLogPath, '');
      }
      fs.appendFileSync(insiteLogPath, `[${new Date().toISOString()}] ${event} ${JSON.stringify(data)}\n`);
    } catch (_) { }
  };

  const closeAllInsiteTabs = (targetCanvasId = '') => {
    const cleanCanvasId = String(targetCanvasId || '').trim();
    logInsiteLifecycle('closeAllInsiteTabs', { cleanCanvasId, tabCount: insiteSession.tabs.length, activeRuns: activeInsiteRuns.size });
    if (cleanCanvasId) {
      const toClose = insiteSession.tabs.filter((t) => t.canvasId === cleanCanvasId);
      insiteSession.tabs = insiteSession.tabs.filter((t) => t.canvasId !== cleanCanvasId);
      for (const tab of toClose) {
        tab.closed = true;
        if (insiteSession._lastTopTabId === tab.id) {
          insiteSession._lastTopTabId = null;
        }
        safeCloseWebContentsView(tab.view);
      }
      for (const runEntry of activeInsiteRuns.values()) {
        if (runEntry.canvasId === cleanCanvasId) {
          runEntry.cancelled = true;
        }
      }
      delete insiteSession.activeTabIdByCanvas[cleanCanvasId];
      delete insiteSession.minimizedByCanvas[cleanCanvasId];
      if (!insiteSession.tabs.some((t) => t.id === insiteSession.activeTabId)) {
        insiteSession.activeTabId = insiteSession.tabs[0]?.id || null;
      }
      if (insiteSession.visibleCanvasId === cleanCanvasId) {
        insiteSession.visibleCanvasId = '';
        insiteSession.visible = false;
      }
      if (insiteSession.tabs.length === 0) {
        insiteSession.visible = false;
        insiteSession.minimized = false;
        insiteSession.hasRendererBounds = false;
      }
      layoutInsiteActiveTab();
      emitInsiteTabsState();
      return;
    }
    insiteRunToken += 1;
    insiteStopToken += 1;
    insiteCloseEpoch += 1;
    insiteSession.visible = false;
    insiteSession.minimized = false;
    insiteSession.minimizedByCanvas = {};
    insiteSession.visibleCanvasId = '';
    insiteSession.activeTabId = null;
    insiteSession.activeTabIdByCanvas = {};
    insiteSession.boundsByCanvas = {};
    insiteSession._lastTopTabId = null;
    insiteSession.hasRendererBounds = false;
    for (const tab of insiteSession.tabs) {
      tab.closed = true;
      safeCloseWebContentsView(tab.view);
    }
    insiteSession.tabs = [];
    emitInsiteTabsState();
  };

  const createInsiteTab = (targetUrl, titleHint, tabMeta = {}) => {
    const tabId = `it_${insiteTabSeq++}`;
    const tabPartition = tabMeta.partition || insiteSession.partition || getInsitePartition(tabMeta.profileKey || 'default');
    const view = new WebContentsView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: true,
        partition: tabPartition,
      },
    });
    view.setBackgroundColor('#0b0f17');

    const tabObj = {
      id: tabId,
      title: titleHint || tabMeta.boxLabel || 'New Tab',
      url: targetUrl || 'https://chatgpt.com/',
      profileKey: String(tabMeta.profileKey || insiteSession.profileKey || 'default'),
      profileName: String(tabMeta.profileName || tabMeta.profileKey || insiteSession.profileKey || 'Default'),
      partition: tabPartition,
      boxId: String(tabMeta.boxId || ''),
      boxLabel: String(tabMeta.boxLabel || ''),
      canvasId: String(tabMeta.canvasId || ''),
      platform: String(tabMeta.platform || ''),
      groupName: String(tabMeta.groupName || insiteSession.groupName || ''),
      statusMessage: '',
      fillToken: 0,
      isLoading: true,
      status: 'idle',
      closed: false,
      view,
    };

    const wc = view.webContents;
    try {
      wc.setUserAgent(getCleanChromeUserAgent(wc.session));
    } catch (_) { }
    wc.setWindowOpenHandler(({ url }) => {
      if (url && /^https?:\/\//i.test(url)) {
        const opened = createInsiteTab(url, 'Tab', {
          profileKey: tabObj.profileKey,
          profileName: tabObj.profileName,
          partition: tabObj.partition,
          boxId: '',
          boxLabel: '',
          groupName: tabObj.groupName,
        });
        insiteSession.activeTabId = opened.id;
        layoutInsiteActiveTab();
        emitInsiteTabsState();
      }
      return { action: 'deny' };
    });

    wc.on('did-start-loading', () => {
      tabObj.isLoading = true;
      emitInsiteTabsState();
    });
    wc.on('did-stop-loading', () => {
      tabObj.isLoading = false;
      tabObj.url = wc.getURL() || tabObj.url;
      emitInsiteTabsState();
    });
    wc.on('page-title-updated', (_e, title) => {
      if (title) {
        tabObj.title = title;
        emitInsiteTabsState();
      }
    });
    wc.on('did-navigate', (_e, nextUrl) => {
      if (nextUrl) {
        tabObj.url = nextUrl;
        emitInsiteTabsState();
      }
    });
    wc.on('did-navigate-in-page', (_e, nextUrl) => {
      if (nextUrl) {
        tabObj.url = nextUrl;
        emitInsiteTabsState();
      }
    });

    insiteSession.tabs.push(tabObj);
    if (tabObj.url) {
      wc.loadURL(tabObj.url).catch(() => { });
    }
    return tabObj;
  };

  const applyOriginStorageToInsiteTabs = async (originStorage) => {
    if (!originStorage || !originStorage.origin || !originStorage.localStorage) return;
    const entries = Object.entries(originStorage.localStorage);
    if (entries.length === 0) return;
    for (const tab of insiteSession.tabs) {
      if (!tab.view || tab.view.webContents.isDestroyed()) continue;
      const curUrl = tab.view.webContents.getURL() || tab.url || '';
      if (!curUrl.startsWith(originStorage.origin)) continue;
      try {
        await tab.view.webContents.executeJavaScript(`(() => {
          const kv = ${JSON.stringify(originStorage.localStorage)};
          for (const [k, v] of Object.entries(kv)) {
            try { localStorage.setItem(k, v); } catch (_) {}
          }
          return true;
        })()`);
      } catch (_) { }
    }
  };

  const lastSyncedCookieTsByPartition = new Map();
  let insitePoolLock = Promise.resolve();
  const withInsitePoolLock = (fn) => {
    const next = insitePoolLock.then(fn, fn);
    insitePoolLock = next.catch(() => { });
    return next;
  };

  const isFacebookDomainCookie = (c) => {
    const dom = String(c?.domain || '').toLowerCase();
    return dom.includes('facebook.com') || dom.includes('messenger.com') || dom.includes('fbcdn.net') || dom.includes('fb.com');
  };

  const filterNonFacebookCookies = (cookies = []) =>
    (Array.isArray(cookies) ? cookies : []).filter((c) => c && !isFacebookDomainCookie(c));

  // Never forward Facebook cookies to Docker Linux browser-worker (:9223); FB stays natively inside Electron persist partitions
  const forwardFacebookCookiesToBackend = () => {};

  const clearStaleOpenAICookiesIfIncomingHasAuth = async (ses, incomingCookies = []) => {
    const hasIncomingChatGptAuth = incomingCookies.some(
      (c) =>
        c &&
        c.value &&
        String(c.domain || '').toLowerCase().includes('chatgpt.com') &&
        String(c.name || '').includes('session-token')
    );
    if (!hasIncomingChatGptAuth) return;
    try {
      const existing = await ses.cookies.get({}).catch(() => []);
      const staleOpenAI = existing.filter((c) => {
        const d = String(c?.domain || '').toLowerCase();
        return d.includes('chatgpt.com') || d.includes('openai.com');
      });
      await Promise.all(
        staleOpenAI.map((c) => {
          const host = String(c.domain || '').replace(/^\./, '');
          const scheme = c.secure ? 'https' : 'http';
          const cookiePath = c.path || '/';
          return ses.cookies.remove(`${scheme}://${host}${cookiePath}`, c.name).catch(() => { });
        })
      );
    } catch (_) { }
  };

  const resolvePostSyncTabUrl = (rawUrl, fallbackUrl = 'https://chatgpt.com/') => {
    const cur = String(rawUrl || '').trim();
    if (!cur) return fallbackUrl;
    try {
      const u = new URL(cur);
      if (u.hostname.includes('chatgpt.com') && u.pathname.startsWith('/auth/login')) {
        const nextParam = u.searchParams.get('next');
        if (nextParam && nextParam.startsWith('/')) {
          return `https://chatgpt.com${nextParam}`;
        }
        return 'https://chatgpt.com/';
      }
    } catch (_) { }
    return cur;
  };

  const syncChromeProfileCookiesIfNeeded = async (profileKey, profileName, forceSync = false, targetUrl = '') => {
    const partition = getInsitePartition(profileKey);
    const ses = session.fromPartition(partition);
    try {
      ses.setUserAgent(getCleanChromeUserAgent(ses));
    } catch (_) { }

    const activeTabUrl = insiteSession.tabs.find((t) => t.id === insiteSession.activeTabId)?.url || insiteSession.tabs[0]?.url || '';
    const resolvedTargetUrl = resolvePostSyncTabUrl(targetUrl || activeTabUrl || 'https://chatgpt.com/', 'https://chatgpt.com/');

    if (!forceSync) {
      const existing = await ses.cookies.get({}).catch(() => []);
      const hasSessionAuth = existing.some(
        (c) =>
          c.value &&
          (String(c.name || '').includes('session-token') ||
            c.name === 'sessionid' ||
            c.name === 'SID')
      );
      const prevAppliedTs = Number(lastSyncedCookieTsByPartition.get(partition) || 0);

      // Always check persisted companion cookie store so freshly synced ChatGPT/TikTok workflow cookies update cleanly (FB excluded)
      try {
        const res = await fetch(
          `http://127.0.0.1:9224/profile-cookies?profileKey=${encodeURIComponent(profileKey || '')}&profileName=${encodeURIComponent(profileName || '')}`,
          { signal: AbortSignal.timeout(2500) }
        );
        const data = await res.json().catch(() => null);
        const cookies = filterNonFacebookCookies(data?.cookies);
        const remoteTs = Number(data?.updated_at || 0);
        if (cookies.length > 0 && (!hasSessionAuth || (remoteTs > 0 && remoteTs > prevAppliedTs))) {
          await clearStaleOpenAICookiesIfIncomingHasAuth(ses, cookies);
          const applied = await applyPartitionCookies(ses, cookies);
          lastSyncedCookieTsByPartition.set(partition, remoteTs || Date.now());
          return { ok: true, count: applied || cookies.length, originStorage: data?.originStorage || null, reused: false };
        }
      } catch (_) { }
      if (hasSessionAuth) return { ok: true, count: existing.length, reused: true };
      return { ok: false, count: 0 };
    }

    // Explicit 1-click Sync for ChatGPT/TikTok: open external Chrome profile once, sync workflow cookies back (Facebook excluded)
    try {
      const res = await fetch('http://127.0.0.1:9224/sync-profile-cookies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileKey: profileKey || '',
          profileName: profileName || '',
          targetUrl: resolvedTargetUrl,
        }),
        signal: AbortSignal.timeout(20000),
      });
      const data = await res.json().catch(() => null);
      if (data?.ok && Array.isArray(data.cookies) && data.cookies.length > 0) {
        const nonFbCookies = filterNonFacebookCookies(data.cookies);
        await clearStaleOpenAICookiesIfIncomingHasAuth(ses, nonFbCookies);
        const applied = nonFbCookies.length > 0 ? await applyPartitionCookies(ses, nonFbCookies) : 0;
        lastSyncedCookieTsByPartition.set(partition, Number(data.updated_at || Date.now()));
        return {
          ok: true,
          count: applied || nonFbCookies.length,
          originStorage: data.originStorage || null,
          profileKey: data.profileKey || profileKey,
          reused: false,
        };
      }
      return {
        ok: false,
        count: 0,
        extensionMissing: Boolean(data?.extensionMissing),
        extensionPath: data?.extensionPath || '',
        error: data?.error || 'Could not retrieve cookies from Chrome profile.',
      };
    } catch (err) {
      return { ok: false, count: 0, error: err?.message || 'Companion service unavailable' };
    }
  };

  // ── Paced Authenticated Group Member Count Sync (General URL -> Group Links) ──
  const groupMemberSyncState = {
    running: false,
    cancelled: false,
    win: null,
  };

  ipcMain.handle('group-links:stop-member-sync', async () => {
    groupMemberSyncState.cancelled = true;
    safeCloseBrowserWindow(groupMemberSyncState.win);
    groupMemberSyncState.win = null;
    return { ok: true };
  });

  ipcMain.handle('group-links:sync-member-counts', async (_event, payload = {}) => {
    const rawUrls = Array.isArray(payload?.urls) ? payload.urls : [];
    const urls = rawUrls.map((u) => String(u || '').trim()).filter(Boolean);
    const profileKey = String(payload?.profileKey || '').trim();
    const profileName = String(payload?.profileName || profileKey || '').trim();

    if (urls.length === 0) {
      return { ok: false, error: 'No group URLs to sync', updated: 0 };
    }
    if (groupMemberSyncState.running) {
      return { ok: false, error: 'Member count sync is already running', updated: 0 };
    }

    const emitProgress = (data) => {
      try {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('group-links:member-sync-progress', data);
        }
      } catch (_) { }
    };

    const hasFbAuthInSession = async (sesObj) => {
      try {
        const fbCookies = await sesObj.cookies.get({ domain: 'facebook.com' });
        const hasCUser = fbCookies.some((c) => c.name === 'c_user' && c.value);
        const hasXs = fbCookies.some((c) => c.name === 'xs' && c.value);
        return Boolean(hasCUser && hasXs);
      } catch (_) {
        return false;
      }
    };

    let targetPartition = getInsitePartition(profileKey || 'default');
    if (profileKey) {
      await syncChromeProfileCookiesIfNeeded(profileKey, profileName, false, 'https://www.facebook.com').catch(() => { });
      let ses = session.fromPartition(targetPartition);
      let okAuth = await hasFbAuthInSession(ses);
      if (!okAuth) {
        await syncChromeProfileCookiesIfNeeded(profileKey, profileName, true, 'https://www.facebook.com').catch(() => { });
        okAuth = await hasFbAuthInSession(ses);
      }
    }

    // Check selected partition; if no FB cookies there, check if any active group tab partition has valid FB auth
    let finalSes = session.fromPartition(targetPartition);
    let hasAuth = await hasFbAuthInSession(finalSes);
    if (!hasAuth) {
      for (const tab of groupSession.tabs) {
        if (!tab.closed && tab.partition) {
          const candidateSes = session.fromPartition(tab.partition);
          if (await hasFbAuthInSession(candidateSes)) {
            targetPartition = tab.partition;
            finalSes = candidateSes;
            hasAuth = true;
            break;
          }
        }
      }
    }

    if (!hasAuth) {
      const msg = 'No logged-in Facebook session found for the selected profile. Sync or log in to Facebook in that profile first.';
      emitProgress({ status: 'error', current: 0, total: urls.length, updated: 0, error: msg });
      return { ok: false, updated: 0, error: msg };
    }

    groupMemberSyncState.running = true;
    groupMemberSyncState.cancelled = false;
    let updatedCount = 0;

    try {
      const syncWin = new BrowserWindow({
        width: 1220,
        height: 820,
        show: false,
        webPreferences: {
          partition: targetPartition,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false,
          backgroundThrottling: true,
        },
      });
      groupMemberSyncState.win = syncWin;
      try {
        syncWin.webContents.setUserAgent(getCleanChromeUserAgent(syncWin.webContents.session));
      } catch (_) { }

      emitProgress({
        status: 'running',
        current: 0,
        total: urls.length,
        updated: 0,
        currentUrl: '',
      });

      for (let i = 0; i < urls.length; i += 1) {
        if (groupMemberSyncState.cancelled || syncWin.isDestroyed()) {
          emitProgress({
            status: 'stopped',
            current: i,
            total: urls.length,
            updated: updatedCount,
            currentUrl: urls[i],
          });
          return { ok: true, stopped: true, updated: updatedCount, total: urls.length };
        }

        const targetUrl = urls[i];
        emitProgress({
          status: 'running',
          current: i + 1,
          total: urls.length,
          updated: updatedCount,
          currentUrl: targetUrl,
        });

        try {
          await new Promise((resolve) => {
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              clearTimeout(timer);
              try {
                syncWin.webContents.removeListener('did-finish-load', finish);
              } catch (_) { }
              resolve();
            };
            const timer = setTimeout(finish, 14000);
            syncWin.webContents.once('did-finish-load', finish);
            syncWin.loadURL(targetUrl).catch(finish);
          });

          if (groupMemberSyncState.cancelled || syncWin.isDestroyed()) break;

          let info = null;
          const pollDeadline = Date.now() + 4500;
          while (Date.now() < pollDeadline) {
            if (groupMemberSyncState.cancelled || syncWin.isDestroyed()) break;
            info = await extractGroupMemberInfo(syncWin.webContents);
            if (info?.needsLogin) break;
            if (info && Number(info.memberCountNum || 0) > 0) break;
            await new Promise((r) => setTimeout(r, 380));
          }

          if (info?.needsLogin && i === 0) {
            const msg = 'Facebook requested login on the synced session. Please re-sync your Chrome profile on facebook.com.';
            emitProgress({ status: 'error', current: i + 1, total: urls.length, updated: updatedCount, currentUrl: targetUrl, error: msg });
            return { ok: false, updated: updatedCount, error: msg };
          }

          if (info && !info.needsLogin && Number(info.memberCountNum || 0) > 0) {
            const saved = await saveGroupMemberCountToBackend({
              url: targetUrl,
              memberCount: info.memberCount,
              memberCountNum: info.memberCountNum,
              groupName: info.groupName || '',
            });
            if (saved.updated > 0) updatedCount += saved.updated;
            emitProgress({
              status: 'running',
              current: i + 1,
              total: urls.length,
              updated: updatedCount,
              currentUrl: targetUrl,
              memberCount: info.memberCount,
              memberCountNum: info.memberCountNum,
              groupName: info.groupName || '',
            });
          }
        } catch (_) { }

        if (i < urls.length - 1 && !groupMemberSyncState.cancelled) {
          const jitterMs = 1100 + Math.round(Math.random() * 650);
          await new Promise((r) => setTimeout(r, jitterMs));
        }
      }

      if (groupMemberSyncState.cancelled) {
        emitProgress({ status: 'stopped', current: urls.length, total: urls.length, updated: updatedCount });
        return { ok: true, stopped: true, updated: updatedCount, total: urls.length };
      }

      emitProgress({ status: 'done', current: urls.length, total: urls.length, updated: updatedCount });
      return { ok: true, updated: updatedCount, total: urls.length };
    } catch (err) {
      const msg = err?.message || 'Member count sync failed';
      emitProgress({ status: 'error', current: 0, total: urls.length, updated: updatedCount, error: msg });
      return { ok: false, updated: updatedCount, error: msg };
    } finally {
      groupMemberSyncState.running = false;
      safeCloseBrowserWindow(groupMemberSyncState.win);
      groupMemberSyncState.win = null;
    }
  });

  const ensureInsiteTabsPool = ({
    profileKey,
    profileName,
    partition: explicitPartition = '',
    groupName,
    boxId = '',
    boxLabel = '',
    canvasId = '',
    formatId = '',
    platform = '',
    tabUrls,
    workerCount,
    bounds,
    cookies,
    visible = true,
    preserveExistingTabs = false,
  }) =>
    withInsitePoolLock(async () => {
      const partition = explicitPartition || getInsitePartition(profileKey);
      const ses = session.fromPartition(partition);
      const resolvedProfileKey = String(profileKey || 'default');
      const resolvedProfileName = String(profileName || resolvedProfileKey);
      const resolvedBoxId = String(boxId || '').trim();
      const resolvedBoxLabel = String(boxLabel || '').trim();
      const resolvedCanvasId = String(canvasId || formatId || '').trim();
      const resolvedPlatform = String(platform || '').trim();

      const myCloseEpoch = insiteCloseEpoch;
      const prevGroupName = String(insiteSession.groupName || '').trim();
      const nextGroupName = String(groupName || '').trim();
      const groupChanged = Boolean(nextGroupName && prevGroupName && nextGroupName.toLowerCase() !== prevGroupName.toLowerCase());
      insiteSession.profileKey = resolvedProfileKey;
      insiteSession.partition = partition;
      insiteSession.groupName = nextGroupName;
      const canShowNow = !insiteSession.rendererFocusCanvasId || !resolvedCanvasId || insiteSession.rendererFocusCanvasId === resolvedCanvasId;
      const minHidden = isInsiteCanvasMinimized(resolvedCanvasId);
      const effectiveVisible = Boolean(visible) && !minHidden;
      if (bounds) {
        const cleanB = {
          x: Math.round(bounds.x || 80),
          y: Math.round(bounds.y || 120),
          width: Math.max(240, Math.round(bounds.width || 1000)),
          height: Math.max(200, Math.round(bounds.height || 640)),
        };
        if (resolvedCanvasId) insiteSession.boundsByCanvas[resolvedCanvasId] = cleanB;
        if (canShowNow) insiteSession.bounds = cleanB;
        insiteSession.hasRendererBounds = true;
      }
      if (effectiveVisible && canShowNow) {
        if (resolvedCanvasId) insiteSession.visibleCanvasId = resolvedCanvasId;
        insiteSession.visible = true;
      } else if (!effectiveVisible && (!resolvedCanvasId || insiteSession.visibleCanvasId === resolvedCanvasId || minHidden)) {
        insiteSession.visible = false;
      }

      const desiredUrls = (Array.isArray(tabUrls) && tabUrls.length > 0 ? tabUrls : ['https://chatgpt.com/'])
        .map((u) => resolvePostSyncTabUrl(String(u || 'https://chatgpt.com/').trim(), 'https://chatgpt.com/'))
        .filter(Boolean);
      const targetCount = Math.max(desiredUrls.length, Number(workerCount) || desiredUrls.length || 1);
      while (desiredUrls.length < targetCount) {
        desiredUrls.push(desiredUrls[0] || 'https://chatgpt.com/');
      }

      if (Array.isArray(cookies) && cookies.length > 0) {
        await applyPartitionCookies(ses, cookies);
      } else {
        await syncChromeProfileCookiesIfNeeded(resolvedProfileKey, resolvedProfileName, false, desiredUrls[0]).catch(() => { });
      }

      if (myCloseEpoch !== insiteCloseEpoch) {
        insiteSession.visible = false;
        layoutInsiteActiveTab();
        return insiteSession.tabs;
      }

      const isAdditiveMode = Boolean(preserveExistingTabs || nextGroupName === 'social-autofill');

      if (isAdditiveMode) {
        let matchedTab = null;
        const desiredUrl = desiredUrls[0];
        if (resolvedBoxId) {
          matchedTab = insiteSession.tabs.find(
            (t) =>
              t.partition === partition &&
              t.boxId === resolvedBoxId &&
              (!resolvedCanvasId || !t.canvasId || t.canvasId === resolvedCanvasId) &&
              !t.view.webContents.isDestroyed()
          ) || null;
        }
        if (!matchedTab) {
          let wantHost = '';
          try { wantHost = new URL(desiredUrl).hostname.replace(/^www\./, ''); } catch (_) { }
          matchedTab = insiteSession.tabs.find((t) => {
            if (t.partition !== partition || t.view.webContents.isDestroyed()) return false;
            if (resolvedCanvasId && t.canvasId && t.canvasId !== resolvedCanvasId) return false;
            if (resolvedBoxId && t.boxId !== resolvedBoxId) return false;
            try {
              const curHost = new URL(t.view.webContents.getURL() || t.url || '').hostname.replace(/^www\./, '');
              return Boolean(curHost && wantHost && (curHost === wantHost || curHost.endsWith(`.${wantHost}`) || wantHost.endsWith(`.${curHost}`)));
            } catch {
              return false;
            }
          }) || null;
        }

        if (matchedTab) {
          matchedTab.profileKey = resolvedProfileKey;
          matchedTab.profileName = resolvedProfileName;
          if (resolvedBoxId) matchedTab.boxId = resolvedBoxId;
          if (resolvedBoxLabel) matchedTab.boxLabel = resolvedBoxLabel;
          if (resolvedCanvasId) matchedTab.canvasId = resolvedCanvasId;
          if (resolvedPlatform) matchedTab.platform = resolvedPlatform;
          const curUrl = matchedTab.view.webContents.getURL() || '';
          let shouldNav = false;
          try {
            shouldNav = !curUrl || new URL(curUrl).hostname !== new URL(desiredUrl).hostname;
          } catch {
            shouldNav = curUrl !== desiredUrl;
          }
          if (shouldNav && desiredUrl) {
            matchedTab.url = desiredUrl;
            matchedTab.view.webContents.loadURL(desiredUrl).catch(() => { });
          }
          insiteSession.activeTabId = matchedTab.id;
          if (resolvedCanvasId) insiteSession.activeTabIdByCanvas[resolvedCanvasId] = matchedTab.id;
        } else {
          const created = createInsiteTab(desiredUrl, resolvedBoxLabel || `Tab ${insiteSession.tabs.length + 1}`, {
            profileKey: resolvedProfileKey,
            profileName: resolvedProfileName,
            partition,
            boxId: resolvedBoxId,
            boxLabel: resolvedBoxLabel,
            canvasId: resolvedCanvasId,
            platform: resolvedPlatform,
            groupName: nextGroupName,
          });
          insiteSession.activeTabId = created.id;
          if (resolvedCanvasId) insiteSession.activeTabIdByCanvas[resolvedCanvasId] = created.id;
        }
      } else {
        // Batch tab-pool mode (Enhance / Hero): keep each canvas & node/group's own tabs strictly isolated
        const matchingPoolTabs = insiteSession.tabs.filter((t) => {
          if (t.partition !== partition || t.groupName === 'social-autofill') return false;
          if (resolvedCanvasId && t.canvasId && t.canvasId !== resolvedCanvasId) return false;
          if (resolvedBoxId) return t.boxId === resolvedBoxId;
          if (nextGroupName) return t.groupName === nextGroupName && !t.boxId;
          return !t.boxId && !t.groupName;
        });
        while (matchingPoolTabs.length > targetCount) {
          const removed = matchingPoolTabs.pop();
          const globalIdx = insiteSession.tabs.indexOf(removed);
          if (globalIdx !== -1) insiteSession.tabs.splice(globalIdx, 1);
          if (removed) removed.closed = true;
          safeCloseWebContentsView(removed?.view);
        }

        for (let i = 0; i < targetCount; i++) {
          const desiredUrl = desiredUrls[i];
          const isMemorizedThread = Boolean(desiredUrl && desiredUrl.includes('/c/'));
          const existingSlot = matchingPoolTabs[i];
          if (existingSlot && !existingSlot.view.webContents.isDestroyed()) {
            const curUrl = existingSlot.view.webContents.getURL() || '';
            const shouldNavigate = (() => {
              if (!desiredUrl) return false;
              if (isMemorizedThread) {
                return !curUrl.includes(desiredUrl.split('?')[0].replace(/^https?:\/\//, ''));
              }
              if (groupChanged && curUrl.includes('/c/')) {
                return true;
              }
              try {
                return new URL(curUrl).hostname !== new URL(desiredUrl).hostname;
              } catch {
                return curUrl !== desiredUrl;
              }
            })();
            existingSlot.memorizedUrl = isMemorizedThread ? desiredUrl : '';
            existingSlot.profileKey = resolvedProfileKey;
            existingSlot.profileName = resolvedProfileName;
            existingSlot.groupName = nextGroupName;
            if (resolvedBoxId) existingSlot.boxId = resolvedBoxId;
            if (resolvedBoxLabel) existingSlot.boxLabel = resolvedBoxLabel;
            if (resolvedCanvasId) existingSlot.canvasId = resolvedCanvasId;
            if (resolvedPlatform) existingSlot.platform = resolvedPlatform;
            if (shouldNavigate) {
              existingSlot.url = desiredUrl;
              existingSlot.view.webContents.loadURL(desiredUrl).catch(() => { });
            }
          } else {
            const created = createInsiteTab(desiredUrl, resolvedBoxLabel || nextGroupName || `Tab ${insiteSession.tabs.length + 1}`, {
              profileKey: resolvedProfileKey,
              profileName: resolvedProfileName,
              partition,
              boxId: resolvedBoxId,
              boxLabel: resolvedBoxLabel || nextGroupName || '',
              canvasId: resolvedCanvasId,
              platform: resolvedPlatform,
              groupName: nextGroupName,
            });
            created.memorizedUrl = isMemorizedThread ? desiredUrl : '';
            matchingPoolTabs.push(created);
          }
        }

        if (resolvedCanvasId && matchingPoolTabs.length > 0) {
          const curCidTabId = insiteSession.activeTabIdByCanvas[resolvedCanvasId];
          if (!curCidTabId || !matchingPoolTabs.some((t) => t.id === curCidTabId)) {
            insiteSession.activeTabIdByCanvas[resolvedCanvasId] = matchingPoolTabs[0].id;
          }
        }
        if (
          !insiteSession.activeTabId ||
          !insiteSession.tabs.some((t) => t.id === insiteSession.activeTabId) ||
          (activeInsiteRuns.size <= 1 && matchingPoolTabs.length > 0 && !preserveExistingTabs)
        ) {
          insiteSession.activeTabId = matchingPoolTabs[0]?.id || insiteSession.tabs[0]?.id || null;
        }
      }

      layoutInsiteActiveTab();
      emitInsiteTabsState();
      return insiteSession.tabs;
    });

  ipcMain.handle('insite-tabs:open', async (_event, payload) => {
    try {
      await ensureInsiteTabsPool(payload || {});
      return { ok: true, count: insiteSession.tabs.length, activeTabId: insiteSession.activeTabId };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('insite-tabs:switch-tab', async (_event, payload = {}) => {
    const { tabId, canvasId, formatId } = payload || {};
    const resolvedCid = String(canvasId || formatId || '').trim();
    const targetTab = insiteSession.tabs.find((t) => t.id === tabId);
    if (targetTab) {
      insiteSession.activeTabId = tabId;
      const cid = resolvedCid || targetTab.canvasId || '';
      if (cid) {
        insiteSession.activeTabIdByCanvas[cid] = tabId;
        insiteSession.visibleCanvasId = cid;
      }
      if (targetTab.profileKey) insiteSession.profileKey = targetTab.profileKey;
      if (targetTab.partition) insiteSession.partition = targetTab.partition;
      layoutInsiteActiveTab();
      emitInsiteTabsState();
      return { ok: true, activeTabId: tabId };
    }
    return { ok: false };
  });

  ipcMain.handle('insite-tabs:new-tab', async (_event, payload = {}) => {
    const { url, profileKey, profileName, canvasId, formatId } = payload || {};
    const resolvedCid = String(canvasId || formatId || insiteSession.visibleCanvasId || '').trim();
    const activeTab = insiteSession.tabs.find((t) => t.id === insiteSession.activeTabId);
    const resolvedKey = String(profileKey || activeTab?.profileKey || insiteSession.profileKey || 'default');
    const resolvedName = String(profileName || activeTab?.profileName || resolvedKey);
    const resolvedPartition = getInsitePartition(resolvedKey);
    const created = createInsiteTab(url || 'https://chatgpt.com/', `Tab ${insiteSession.tabs.length + 1}`, {
      profileKey: resolvedKey,
      profileName: resolvedName,
      partition: resolvedPartition,
      canvasId: resolvedCid,
    });
    insiteSession.activeTabId = created.id;
    if (resolvedCid) {
      insiteSession.activeTabIdByCanvas[resolvedCid] = created.id;
      insiteSession.visibleCanvasId = resolvedCid;
    }
    layoutInsiteActiveTab();
    emitInsiteTabsState();
    return { ok: true, tabId: created.id };
  });

  ipcMain.handle('insite-tabs:close-tab', async (_event, { tabId }) => {
    if (!insiteSession.tabs.some((t) => t.id === tabId)) return { ok: false };
    closeSingleInsiteTab(tabId);
    return { ok: true };
  });

  ipcMain.handle('insite-tabs:nav', async (_event, { tabId, type, url }) => {
    const target = insiteSession.tabs.find((t) => t.id === (tabId || insiteSession.activeTabId));
    if (!target || target.view.webContents.isDestroyed()) return { ok: false };
    const wc = target.view.webContents;
    try {
      if (type === 'back' && wc.navigationHistory?.canGoBack?.()) wc.navigationHistory.goBack();
      else if (type === 'back' && wc.canGoBack()) wc.goBack();
      else if (type === 'forward' && wc.navigationHistory?.canGoForward?.()) wc.navigationHistory.goForward();
      else if (type === 'forward' && wc.canGoForward()) wc.goForward();
      else if (type === 'reload') wc.reload();
      else if (type === 'goto' && url) {
        let next = String(url).trim();
        if (!/^https?:\/\//i.test(next)) next = `https://${next}`;
        await wc.loadURL(next).catch(() => { });
      }
      return { ok: true, url: wc.getURL() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('insite-tabs:set-focus-canvas', async (_event, payload = {}) => {
    const cleanCid = String(payload?.canvasId || payload?.formatId || '').trim();
    insiteSession.rendererFocusCanvasId = cleanCid;
    groupSession.rendererFocusCanvasId = cleanCid;
    if (!cleanCid) {
      if (insiteSession.visible || insiteSession.visibleCanvasId) {
        insiteSession.visibleCanvasId = '';
        insiteSession.visible = false;
        layoutInsiteActiveTab();
        emitInsiteTabsState();
      }
      if (groupSession.visible || groupSession.visibleCanvasId) {
        groupSession.visibleCanvasId = '';
        groupSession.visible = false;
        layoutGroupActiveTab();
        emitGroupTabsState();
      }
      return { ok: true, canvasId: '' };
    }
    if (insiteSession.visibleCanvasId && insiteSession.visibleCanvasId !== cleanCid) {
      insiteSession.visibleCanvasId = '';
      insiteSession.visible = false;
      layoutInsiteActiveTab();
      emitInsiteTabsState();
    }
    if (groupSession.visibleCanvasId && groupSession.visibleCanvasId !== cleanCid) {
      groupSession.visibleCanvasId = '';
      groupSession.visible = false;
      layoutGroupActiveTab();
      emitGroupTabsState();
    } else {
      layoutGroupActiveTab();
    }
    return { ok: true, canvasId: cleanCid };
  });

  ipcMain.handle('insite-tabs:set-bounds', async (_event, bounds) => {
    if (!bounds) return { ok: false };
    const nx = Math.round(bounds.x || 80);
    const ny = Math.round(bounds.y || 120);
    const nw = Math.max(240, Math.round(bounds.width || 1000));
    const nh = Math.max(200, Math.round(bounds.height || 640));
    const bCid = String(bounds.canvasId || bounds.formatId || '').trim();
    insiteSession.hasRendererBounds = true;
    const nextB = { x: nx, y: ny, width: nw, height: nh };
    if (bCid) {
      const prevC = insiteSession.boundsByCanvas?.[bCid];
      if (prevC && prevC.x === nx && prevC.y === ny && prevC.width === nw && prevC.height === nh) {
        if (!insiteSession.visibleCanvasId || insiteSession.visibleCanvasId === bCid) {
          return { ok: true };
        }
      }
      insiteSession.boundsByCanvas[bCid] = nextB;
      if (insiteSession.visibleCanvasId && insiteSession.visibleCanvasId !== bCid) {
        return { ok: true };
      }
    } else {
      const prev = insiteSession.bounds || {};
      if (prev.x === nx && prev.y === ny && prev.width === nw && prev.height === nh) {
        return { ok: true };
      }
    }
    insiteSession.bounds = nextB;
    layoutInsiteActiveTab();
    return { ok: true };
  });

  ipcMain.handle('insite-tabs:set-visible', async (_event, payload = {}) => {
    const nextVis = Boolean(payload?.visible);
    const resolvedCid = String(payload?.canvasId || payload?.formatId || '').trim();
    if (typeof payload?.minimized === 'boolean') {
      if (resolvedCid) {
        insiteSession.minimizedByCanvas[resolvedCid] = payload.minimized;
      }
      if (!resolvedCid || !insiteSession.visibleCanvasId || insiteSession.visibleCanvasId === resolvedCid) {
        insiteSession.minimized = payload.minimized;
      }
    } else if (nextVis && resolvedCid && payload?.explicit === true) {
      insiteSession.minimizedByCanvas[resolvedCid] = false;
      insiteSession.minimized = false;
    }
    if (!nextVis) {
      // Do not hide if a different canvas currently owns the visible slot
      if (resolvedCid && insiteSession.visibleCanvasId && insiteSession.visibleCanvasId !== resolvedCid) {
        return { ok: true, visible: insiteSession.visible };
      }
      if (resolvedCid && insiteSession.visibleCanvasId === resolvedCid) {
        insiteSession.visibleCanvasId = '';
      }
      insiteSession.visible = false;
      layoutInsiteActiveTab();
      emitInsiteTabsState();
      return { ok: true, visible: false };
    }
    if (isInsiteCanvasMinimized(resolvedCid) && payload?.minimized !== false) {
      insiteSession.visible = false;
      layoutInsiteActiveTab();
      emitInsiteTabsState();
      return { ok: true, visible: false };
    }
    if (resolvedCid) {
      insiteSession.rendererFocusCanvasId = resolvedCid;
      insiteSession.visibleCanvasId = resolvedCid;
      const cidTab = resolveCanvasActiveTab(resolvedCid);
      if (cidTab) insiteSession.activeTabId = cidTab.id;
    }
    insiteSession.visible = true;
    layoutInsiteActiveTab();
    emitInsiteTabsState();
    return { ok: true, visible: insiteSession.visible };
  });

  ipcMain.handle('insite-tabs:close-all', async (_event, payload = {}) => {
    const targetCanvasId = String(payload?.canvasId || payload?.formatId || '').trim();
    closeAllInsiteTabs(targetCanvasId);
    return { ok: true };
  });

  ipcMain.handle('insite-tabs:clear-session', async (_event, { profileKey }) => {
    const partition = getInsitePartition(profileKey || insiteSession.profileKey);
    insiteFbStatusCache.delete(partition);
    const ses = session.fromPartition(partition);
    await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers'] }).catch(() => { });
    for (const tab of insiteSession.tabs) {
      if (tab.partition === partition && !tab.view.webContents.isDestroyed()) tab.view.webContents.reload();
    }
    return { ok: true };
  });

  ipcMain.handle('insite-tabs:sync-cookies', async (_event, { profileKey, profileName, targetUrl }) => {
    const partition = getInsitePartition(profileKey || insiteSession.profileKey);
    const res = await syncChromeProfileCookiesIfNeeded(profileKey, profileName, true, targetUrl || '');
    if (res?.ok) {
      if (res.originStorage) {
        await applyOriginStorageToInsiteTabs(res.originStorage);
      }
      for (const tab of insiteSession.tabs) {
        if (tab.partition === partition && !tab.view.webContents.isDestroyed()) {
          const curUrl = tab.view.webContents.getURL() || tab.url || '';
          const nextUrl = resolvePostSyncTabUrl(curUrl, 'https://chatgpt.com/');
          if (nextUrl && nextUrl !== curUrl) {
            tab.url = nextUrl;
            tab.view.webContents.loadURL(nextUrl).catch(() => { });
          } else {
            tab.view.webContents.reload();
          }
        }
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          mainWindow.show();
          mainWindow.focus();
        } catch (_) { }
      }
    }
    return res;
  });

  // Fast zero-partition SQLite pre-check + mtime cache so checking 18+ profiles never spawns 20 Chromium StoragePartitions / NetworkConfigWatchers
  const insiteFbStatusCache = new Map();
  const hasFbCookiesInSqlite = (cookiesPath) => {
    try {
      if (!fs.existsSync(cookiesPath)) return false;
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(cookiesPath, { readOnly: true });
      try {
        const rows = db
          .prepare("SELECT DISTINCT name FROM cookies WHERE host_key LIKE '%facebook.com' AND name IN ('c_user', 'xs')")
          .all();
        const names = new Set((rows || []).map((r) => r?.name));
        return names.has('c_user') && names.has('xs');
      } finally {
        db.close();
      }
    } catch {
      // If SQLite is locked by an active Chromium partition, fall back to session.fromPartition
      return true;
    }
  };

  const inspectInsiteFbPartitionStatus = async (pk, { forceSession = false } = {}) => {
    const partition = getInsitePartition(pk);
    const partitionsRoot = path.join(app.getPath('userData'), 'Partitions');
    const partDirName = partition.replace(/^persist:/, '');
    const partDir = path.join(partitionsRoot, partDirName);
    const cookiesPath = path.join(partDir, 'Cookies');

    if (!forceSession) {
      if (!fs.existsSync(partDir) || !fs.existsSync(cookiesPath)) {
        return { ok: true, profileKey: pk, connected: false, cUser: '', iUser: '', partition };
      }
      let sig = '';
      try {
        const st = fs.statSync(cookiesPath);
        sig = `${st.size}:${Math.round(st.mtimeMs)}`;
        const cached = insiteFbStatusCache.get(partition);
        if (cached && cached.sig === sig) {
          return { ...cached.status, profileKey: pk };
        }
      } catch (_) { }

      if (!hasFbCookiesInSqlite(cookiesPath)) {
        const status = { ok: true, profileKey: pk, connected: false, cUser: '', iUser: '', partition };
        if (sig) insiteFbStatusCache.set(partition, { sig, status });
        return status;
      }
    }

    const ses = session.fromPartition(partition);
    const cookies = await ses.cookies.get({ domain: 'facebook.com' }).catch(() => []);
    const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
    const iUser = cookies.find((c) => c.name === 'i_user' && c.value)?.value || '';
    const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
    const status = {
      ok: true,
      profileKey: pk,
      connected: Boolean(cUser && hasXs),
      cUser,
      iUser,
      partition,
    };
    try {
      if (fs.existsSync(cookiesPath)) {
        const st = fs.statSync(cookiesPath);
        insiteFbStatusCache.set(partition, { sig: `${st.size}:${Math.round(st.mtimeMs)}`, status });
      }
    } catch (_) { }
    return status;
  };

  // Native In-App Facebook Session on Electron persist:insite-profile-* (keeps all logins, datr & localStorage inside Bave without Chrome cookie replay)
  ipcMain.handle('insite-fb:get-status', async (_event, { profileKey } = {}) => {
    try {
      const pk = profileKey || insiteSession.profileKey || 'default';
      return await inspectInsiteFbPartitionStatus(pk, { forceSession: false });
    } catch (err) {
      return { ok: false, connected: false, cUser: '', error: err?.message || 'Status check failed' };
    }
  });

  ipcMain.handle('insite-fb:get-all-statuses', async (_event, { profileKeys = [] } = {}) => {
    try {
      const keys = Array.from(
        new Set(
          (Array.isArray(profileKeys) ? profileKeys : [])
            .map((k) => String(k || '').trim())
            .filter(Boolean)
        )
      );
      if (keys.length === 0) keys.push('Default');

      const accounts = {};
      for (const pk of keys) {
        try {
          accounts[pk] = await inspectInsiteFbPartitionStatus(pk, { forceSession: false });
        } catch {
          accounts[pk] = { ok: false, profileKey: pk, connected: false, cUser: '' };
        }
      }
      return { ok: true, accounts };
    } catch (err) {
      return { ok: false, accounts: {}, error: err?.message || 'Multi-status check failed' };
    }
  });

  // ── Embedded In-App Facebook Sign-In Overlay (WebContentsView inside mainWindow — prevents macOS Full-Screen black window) ──
  const fbOverlayState = {
    view: null,
    profileKey: '',
    partition: '',
    hadAuthBefore: false,
    pollTimer: null,
    sessionId: 0,
  };

  const sendFbOverlayEvent = (payload) => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      try {
        mainWindow.webContents.send('insite-fb:overlay-event', payload);
      } catch (_) { }
    }
  };

  const closeFbOverlayView = () => {
    if (fbOverlayState.pollTimer) {
      clearInterval(fbOverlayState.pollTimer);
      fbOverlayState.pollTimer = null;
    }
    if (fbOverlayState.view) {
      safeCloseWebContentsView(fbOverlayState.view);
      fbOverlayState.view = null;
    }
    fbOverlayState.profileKey = '';
    fbOverlayState.partition = '';
    fbOverlayState.hadAuthBefore = false;
  };

  ipcMain.on('insite-fb:internal-cleanup', () => {
    closeFbOverlayView();
    if (fbExtractorState && fbExtractorState.win) {
      safeCloseBrowserWindow(fbExtractorState.win);
      fbExtractorState.win = null;
    }
  });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.on('did-finish-load', closeFbOverlayView);
    mainWindow.webContents.on('render-process-gone', closeFbOverlayView);
  }

  ipcMain.handle('insite-fb:overlay-open', async (_event, { profileKey, bounds } = {}) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { ok: false, error: 'Main window unavailable.' };
    }
    closeFbOverlayView();

    const key = String(profileKey || insiteSession.profileKey || 'default').trim() || 'default';
    const partition = getInsitePartition(key);
    const ses = session.fromPartition(partition);
    try {
      ses.setUserAgent(getCleanChromeUserAgent(ses));
    } catch (_) { }

    let hadAuthBefore = false;
    try {
      const preCookies = await ses.cookies.get({ domain: 'facebook.com' });
      const preUser = preCookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const preXs = preCookies.some((c) => c.name === 'xs' && c.value);
      hadAuthBefore = Boolean(preUser && preXs);
    } catch (_) { }

    const sessionId = ++fbOverlayState.sessionId;
    const view = new WebContentsView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        partition,
      },
    });
    try {
      if (typeof view.setBackgroundColor === 'function') {
        view.setBackgroundColor('#ffffff');
      }
      view.webContents.setUserAgent(getCleanChromeUserAgent(view.webContents.session));
    } catch (_) { }

    view.webContents.setWindowOpenHandler(({ url }) => {
      try {
        const parsed = new URL(url);
        if (parsed.hostname.endsWith('facebook.com') || parsed.hostname.endsWith('messenger.com') || parsed.hostname.endsWith('fb.com')) {
          view.webContents.loadURL(url).catch(() => { });
          return { action: 'deny' };
        }
      } catch (_) { }
      if (url.startsWith('http://') || url.startsWith('https://')) {
        shell.openExternal(url).catch(() => { });
      }
      return { action: 'deny' };
    });

    const clampBounds = (b) => {
      const rawX = Number(b?.x);
      const rawY = Number(b?.y);
      const rawW = Number(b?.width);
      const rawH = Number(b?.height);
      return {
        x: Math.round(Number.isFinite(rawX) ? Math.max(0, rawX) : 120),
        y: Math.round(Number.isFinite(rawY) ? Math.max(0, rawY) : 120),
        width: Math.max(320, Math.round(Number.isFinite(rawW) && rawW > 0 ? rawW : 840)),
        height: Math.max(240, Math.round(Number.isFinite(rawH) && rawH > 0 ? rawH : 600)),
      };
    };

    fbOverlayState.view = view;
    fbOverlayState.profileKey = key;
    fbOverlayState.partition = partition;
    fbOverlayState.hadAuthBefore = hadAuthBefore;

    mainWindow.contentView.addChildView(view);
    view.__eaAttached = true;
    view.setBounds(clampBounds(bounds));
    if (typeof view.setVisible === 'function') view.setVisible(true);

    let notifiedAutoComplete = false;
    const emitState = async (extra = {}) => {
      if (fbOverlayState.sessionId !== sessionId || fbOverlayState.view !== view) return;
      if (view.webContents.isDestroyed()) return;
      let cUser = '';
      let hasXs = false;
      try {
        const cookies = await ses.cookies.get({ domain: 'facebook.com' });
        cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
        hasXs = cookies.some((c) => c.name === 'xs' && c.value);
      } catch (_) { }
      const connected = Boolean(cUser && hasXs);
      const currentUrl = (() => {
        try { return view.webContents.getURL() || ''; } catch (_) { return ''; }
      })();
      sendFbOverlayEvent({
        sessionId,
        type: 'state',
        url: currentUrl,
        connected,
        cUser,
        ...extra,
      });
      if (connected && !hadAuthBefore && !notifiedAutoComplete) {
        notifiedAutoComplete = true;
        await ses.cookies.flushStore().catch(() => { });
        setTimeout(() => {
          if (fbOverlayState.sessionId === sessionId) {
            sendFbOverlayEvent({ sessionId, type: 'connected', cUser, partition });
          }
        }, 650);
      }
    };

    fbOverlayState.pollTimer = setInterval(() => { emitState(); }, 1200);
    view.webContents.on('did-start-loading', () => emitState({ loading: true, error: '' }));
    view.webContents.on('did-finish-load', () => emitState({ loading: false }));
    view.webContents.on('did-navigate', () => emitState());
    view.webContents.on('did-navigate-in-page', () => emitState());
    view.webContents.on('did-fail-load', (_ev, errorCode, errorDescription, validatedURL) => {
      if (errorCode === -3) return; // ERR_ABORTED
      const desc = `${errorDescription || 'Load failed'} (${errorCode})`;
      sendFbOverlayEvent({
        sessionId,
        type: 'state',
        loading: false,
        url: validatedURL || 'https://www.facebook.com/',
        error: desc,
      });
      const fallbackHtml = `<!doctype html><html><body style="font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#ffffff;color:#111827;"><div style="text-align:center;max-width:380px;padding:24px;"><h2 style="margin:0 0 8px;font-size:18px;">Could not load Facebook</h2><p style="margin:0 0 16px;font-size:13px;color:#6b7280;">${String(desc).replace(/[<>&]/g, '')}</p><button onclick="location.href='https://www.facebook.com/'" style="padding:10px 18px;border:0;border-radius:999px;background:#0a84ff;color:#fff;font-weight:600;cursor:pointer;">Retry Facebook</button></div></body></html>`;
      view.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(fallbackHtml)}`).catch(() => { });
    });

    view.webContents.loadURL('https://www.facebook.com/').catch(() => { });
    return { ok: true, sessionId, partition, hadAuthBefore };
  });

  ipcMain.handle('insite-fb:overlay-set-bounds', async (_event, bounds = {}) => {
    const view = fbOverlayState.view;
    if (!view || view.webContents.isDestroyed() || !mainWindow || mainWindow.isDestroyed()) {
      return { ok: false };
    }
    try {
      if (typeof bounds.visible === 'boolean' && typeof view.setVisible === 'function') {
        view.setVisible(bounds.visible);
      }
      if (Number.isFinite(Number(bounds.width)) && Number.isFinite(Number(bounds.height))) {
        view.setBounds({
          x: Math.max(0, Math.round(Number(bounds.x) || 0)),
          y: Math.max(0, Math.round(Number(bounds.y) || 0)),
          width: Math.max(320, Math.round(Number(bounds.width))),
          height: Math.max(240, Math.round(Number(bounds.height))),
        });
      }
      const children = mainWindow.contentView.children || [];
      if (!children.includes(view) || children[children.length - 1] !== view) {
        mainWindow.contentView.addChildView(view);
        view.__eaAttached = true;
      }
      return { ok: true };
    } catch (_) {
      return { ok: false };
    }
  });

  ipcMain.handle('insite-fb:overlay-reload', async () => {
    const view = fbOverlayState.view;
    if (!view || view.webContents.isDestroyed()) return { ok: false };
    try {
      const url = view.webContents.getURL() || '';
      if (!url || url.startsWith('data:')) {
        await view.webContents.loadURL('https://www.facebook.com/');
      } else {
        view.webContents.reloadIgnoringCache();
      }
      return { ok: true };
    } catch (_) {
      return { ok: false };
    }
  });

  ipcMain.handle('insite-fb:overlay-close', async () => {
    const partition = fbOverlayState.partition;
    if (partition) insiteFbStatusCache.delete(partition);
    let cUser = '';
    let connected = false;
    if (partition) {
      try {
        const ses = session.fromPartition(partition);
        await ses.cookies.flushStore().catch(() => { });
        const cookies = await ses.cookies.get({ domain: 'facebook.com' });
        cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
        const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
        connected = Boolean(cUser && hasXs);
      } catch (_) { }
    }
    closeFbOverlayView();
    if (connected && partition) {
      for (const tab of insiteSession.tabs) {
        if (tab.partition === partition && !tab.view.webContents.isDestroyed()) {
          tab.view.webContents.reload();
        }
      }
    }
    return { ok: true, connected, cUser, partition };
  });

  ipcMain.handle('insite-fb:open-login', async (_event, { profileKey, profileName } = {}) => {
    const key = String(profileKey || insiteSession.profileKey || 'default').trim() || 'default';
    const label = String(profileName || key).trim() || key;
    const partition = getInsitePartition(key);
    const ses = session.fromPartition(partition);
    try {
      ses.setUserAgent(getCleanChromeUserAgent(ses));
    } catch (_) { }

    let hadAuthBefore = false;
    try {
      const preCookies = await ses.cookies.get({ domain: 'facebook.com' });
      const preUser = preCookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const preXs = preCookies.some((c) => c.name === 'xs' && c.value);
      hadAuthBefore = Boolean(preUser && preXs);
    } catch (_) { }

    return new Promise((resolve) => {
      let settled = false;
      // Do NOT set `parent: mainWindow`: on macOS Full Screen, parented child windows trigger an OS black-screen space transition.
      const loginWin = new BrowserWindow({
        width: 1040,
        height: 800,
        show: false,
        fullscreenable: false,
        title: `Facebook Sign In — ${label} (In-App)`,
        backgroundColor: '#ffffff',
        autoHideMenuBar: true,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          partition,
        },
      });
      try {
        loginWin.webContents.setUserAgent(getCleanChromeUserAgent(loginWin.webContents.session));
      } catch (_) { }

      const showFallbackTimer = setTimeout(() => {
        if (!settled && !loginWin.isDestroyed() && !loginWin.isVisible()) {
          loginWin.show();
          loginWin.focus();
        }
      }, 1200);

      loginWin.once('ready-to-show', () => {
        clearTimeout(showFallbackTimer);
        if (!settled && !loginWin.isDestroyed()) {
          loginWin.show();
          loginWin.focus();
        }
      });

      const finish = (result) => {
        if (settled) return;
        settled = true;
        insiteFbStatusCache.delete(partition);
        clearInterval(pollTimer);
        clearTimeout(showFallbackTimer);
        if (!loginWin.isDestroyed()) loginWin.close();
        for (const tab of insiteSession.tabs) {
          if (tab.partition === partition && !tab.view.webContents.isDestroyed()) tab.view.webContents.reload();
        }
        resolve(result);
      };

      const checkCookies = async () => {
        if (settled || loginWin.isDestroyed()) return;
        try {
          const cookies = await ses.cookies.get({ domain: 'facebook.com' });
          const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
          const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
          if (cUser && hasXs && !hadAuthBefore) {
            await ses.cookies.flushStore().catch(() => { });
            setTimeout(() => finish({ ok: true, connected: true, cUser, partition }), 650);
          }
        } catch (_) { }
      };

      const pollTimer = setInterval(checkCookies, 1200);
      loginWin.webContents.on('did-navigate', checkCookies);
      loginWin.webContents.on('did-finish-load', checkCookies);
      loginWin.webContents.on('did-fail-load', (_ev, errorCode, errorDescription) => {
        if (errorCode === -3 || settled || loginWin.isDestroyed()) return;
        if (!loginWin.isVisible()) loginWin.show();
        const fallbackHtml = `<!doctype html><html><body style="font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#ffffff;color:#111827;"><div style="text-align:center;max-width:380px;padding:24px;"><h2 style="margin:0 0 8px;font-size:18px;">Could not load Facebook</h2><p style="margin:0 0 16px;font-size:13px;color:#6b7280;">${String(errorDescription || errorCode).replace(/[<>&]/g, '')}</p><button onclick="location.href='https://www.facebook.com/'" style="padding:10px 18px;border:0;border-radius:999px;background:#0a84ff;color:#fff;font-weight:600;cursor:pointer;">Retry Facebook</button></div></body></html>`;
        loginWin.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(fallbackHtml)}`).catch(() => { });
      });
      loginWin.on('closed', async () => {
        if (!settled) {
          settled = true;
          insiteFbStatusCache.delete(partition);
          clearInterval(pollTimer);
          clearTimeout(showFallbackTimer);
          let cUser = '';
          let connected = false;
          try {
            await ses.cookies.flushStore().catch(() => { });
            const cookies = await ses.cookies.get({ domain: 'facebook.com' });
            cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
            const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
            connected = Boolean(cUser && hasXs);
          } catch (_) { }
          resolve({ ok: connected, connected, cUser, partition, closed: true });
        }
      });

      loginWin.loadURL('https://www.facebook.com/');
    });
  });

  ipcMain.handle('insite-fb:logout', async (_event, { profileKey } = {}) => {
    try {
      const partition = getInsitePartition(profileKey || insiteSession.profileKey || 'default');
      const ses = session.fromPartition(partition);
      const fbDomains = ['https://www.facebook.com', 'https://facebook.com', 'https://m.facebook.com', 'https://web.facebook.com', 'https://business.facebook.com', 'https://www.messenger.com'];
      for (const origin of fbDomains) {
        await ses.clearStorageData({ origin, storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers'] }).catch(() => { });
      }
      const fbCookies = await ses.cookies.get({ domain: 'facebook.com' }).catch(() => []);
      for (const c of fbCookies) {
        const host = String(c.domain || 'www.facebook.com').replace(/^\./, '');
        await ses.cookies.remove(`https://${host}${c.path || '/'}`, c.name).catch(() => { });
      }
      await ses.cookies.flushStore().catch(() => { });
      insiteFbStatusCache.delete(partition);
      return { ok: true, connected: false };
    } catch (err) {
      return { ok: false, error: err?.message || 'Logout failed' };
    }
  });

  // ── Native In-App Electron Facebook Extractor & Live Preview (uses selected persist:insite-profile-<key> partition; zero Docker Linux :9223) ──
  const fbExtractorState = {
    win: null,
    profileKey: '',
    partition: '',
    jobId: '',
    stopped: false,
    extracting: false,
    lastPreviewAt: 0,
    idleUnloadTimer: null,
    phase: 'idle',
    url: '',
    caption: '',
    author: '',
    postId: '',
    estimatedTotalImages: 0,
    updatedAt: 0,
  };

  const parkExtractorWindow = async ({ forceClose = false } = {}) => {
    if (fbExtractorState.idleUnloadTimer) {
      clearTimeout(fbExtractorState.idleUnloadTimer);
      fbExtractorState.idleUnloadTimer = null;
    }
    const win = fbExtractorState.win;
    if (!win || win.isDestroyed()) return;
    const wc = win.webContents;
    setWebContentsActive(wc, false);
    if (forceClose) {
      safeCloseBrowserWindow(win);
      fbExtractorState.win = null;
      return;
    }
    try {
      const cur = wc.getURL() || '';
      if (cur && cur !== 'about:blank') {
        await wc.loadURL('about:blank').catch(() => { });
      }
    } catch (_) { }
  };

  const extDelay = (ms) => new Promise((r) => setTimeout(r, ms));

  const hasInsiteFbCookies = async (profileKey) => {
    const partition = getInsitePartition(profileKey || 'default');
    const ses = session.fromPartition(partition);
    try {
      const cookies = await ses.cookies.get({ domain: 'facebook.com' });
      const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
      return { connected: Boolean(cUser && hasXs), cUser, partition, ses };
    } catch (_) {
      return { connected: false, cUser: '', partition, ses };
    }
  };

  const ensureExtractorWindow = async (profileKey, { forceRecreate = false } = {}) => {
    const key = String(profileKey || insiteSession.profileKey || 'default').trim() || 'default';
    const partition = getInsitePartition(key);
    const ses = session.fromPartition(partition);
    try { ses.setUserAgent(getCleanChromeUserAgent(ses)); } catch (_) { }

    if (forceRecreate && fbExtractorState.win && !fbExtractorState.win.isDestroyed()) {
      safeCloseBrowserWindow(fbExtractorState.win);
      fbExtractorState.win = null;
    }

    if (fbExtractorState.win && !fbExtractorState.win.isDestroyed() && fbExtractorState.partition === partition) {
      return fbExtractorState.win;
    }

    if (fbExtractorState.win && !fbExtractorState.win.isDestroyed()) {
      safeCloseBrowserWindow(fbExtractorState.win);
      fbExtractorState.win = null;
    }

    const win = new BrowserWindow({
      width: 1080,
      height: 760,
      show: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        partition,
        backgroundThrottling: true,
      },
    });
    try {
      win.webContents.setUserAgent(getCleanChromeUserAgent(win.webContents.session));
      win.webContents.setAudioMuted(true);
      if (typeof win.webContents.setFrameRate === 'function') {
        win.webContents.setFrameRate(12);
      }
    } catch (_) { }
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url && (url.includes('facebook.com') || url.includes('fb.com'))) {
        win.webContents.loadURL(url).catch(() => { });
      }
      return { action: 'deny' };
    });
    win.on('closed', () => {
      if (fbExtractorState.win === win) {
        fbExtractorState.win = null;
      }
    });

    fbExtractorState.win = win;
    fbExtractorState.profileKey = key;
    fbExtractorState.partition = partition;
    return win;
  };

  const loadExtractorUrl = async (wc, targetUrl, timeoutMs = 28000) => {
    if (!wc || wc.isDestroyed()) return;
    await new Promise((resolve) => {
      let done = false;
      let pollTimer = null;
      let settleTimer = null;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (pollTimer) clearInterval(pollTimer);
        if (settleTimer) clearTimeout(settleTimer);
        wc.removeListener('did-finish-load', finish);
        wc.removeListener('did-fail-load', finish);
        wc.removeListener('dom-ready', onDomReady);
        resolve();
      };
      const checkReadyDom = async () => {
        if (done || !wc || wc.isDestroyed()) {
          finish();
          return;
        }
        try {
          const ready = await wc.executeJavaScript(`(() => {
            if (document.readyState === 'loading') return false;
            if (document.querySelector('form[action*="/login"], input[name="email"][type="text"], input[name="pass"][type="password"]')) return true;
            const postEl = document.querySelector('[data-ad-preview="message"], [data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"]');
            if (postEl && (postEl.innerText || '').trim().length > 0) return true;
            const dlg = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
              const lbl = (d.getAttribute('aria-label') || '').toLowerCase();
              if (lbl.includes('notification') || lbl.includes('messenger') || lbl.includes('chat')) return false;
              const r = d.getBoundingClientRect();
              return r.width > 300 && r.height > 140;
            });
            if (dlg && ((dlg.innerText || '').trim().length > 40 || dlg.querySelector('img[src*="fbcdn"]'))) return true;
            const article = document.querySelector('div[role="article"]');
            if (article && (article.innerText || '').trim().length > 40) return true;
            return false;
          })()`);
          if (ready && !done && !settleTimer) {
            settleTimer = setTimeout(finish, 900);
          }
        } catch (_) { }
      };
      const onDomReady = () => {
        if (done || pollTimer) return;
        settleTimer = setTimeout(() => {
          settleTimer = null;
          checkReadyDom();
          if (!done) pollTimer = setInterval(checkReadyDom, 450);
        }, 900);
      };
      const timer = setTimeout(finish, timeoutMs);
      wc.once('did-finish-load', finish);
      wc.once('did-fail-load', finish);
      wc.once('dom-ready', onDomReady);
      wc.loadURL(targetUrl).catch(finish);
    });
  };

  const sendExtractorClick = async (wc, x, y) => {
    if (!wc || wc.isDestroyed()) return;
    const rx = Math.max(1, Math.round(x));
    const ry = Math.max(1, Math.round(y));
    try {
      wc.sendInputEvent({ type: 'mouseMove', x: rx, y: ry });
      await extDelay(50);
      wc.sendInputEvent({ type: 'mouseDown', x: rx, y: ry, button: 'left', clickCount: 1 });
      await extDelay(40);
      wc.sendInputEvent({ type: 'mouseUp', x: rx, y: ry, button: 'left', clickCount: 1 });
    } catch (_) { }
  };

  const sendExtractorKey = async (wc, keyCode) => {
    if (!wc || wc.isDestroyed()) return;
    try {
      wc.sendInputEvent({ type: 'keyDown', keyCode });
      await extDelay(40);
      wc.sendInputEvent({ type: 'keyUp', keyCode });
    } catch (_) { }
  };

  ipcMain.handle('insite-fb:extract-post', async (_event, { url: targetUrl, profileKey, jobId, maxImages = 25 } = {}) => {
    const cleanUrl = String(targetUrl || '').trim().replace(/#$/, '');
    if (!cleanUrl) {
      return { ok: false, error_code: 'INVALID_URL', error_message: 'No Facebook URL provided.' };
    }
    const key = String(profileKey || insiteSession.profileKey || 'default').trim() || 'default';
    const effJobId = String(jobId || `fb_${Date.now()}`);
    const maxCap = Math.min(Number(maxImages) || 25, 60);

    const auth = await hasInsiteFbCookies(key);
    if (!auth.connected) {
      return {
        ok: false,
        error_code: 'LOGIN_REQUIRED',
        error_message: `Selected profile "${key}" is not signed in to Facebook yet. Sign in via Settings -> Facebook Session.`,
      };
    }

    if (fbExtractorState.idleUnloadTimer) {
      clearTimeout(fbExtractorState.idleUnloadTimer);
      fbExtractorState.idleUnloadTimer = null;
    }
    fbExtractorState.jobId = effJobId;
    fbExtractorState.stopped = false;
    fbExtractorState.extracting = true;
    fbExtractorState.phase = 'navigating';
    fbExtractorState.url = cleanUrl;
    fbExtractorState.caption = '';
    fbExtractorState.author = '';
    fbExtractorState.postId = '';
    fbExtractorState.estimatedTotalImages = 0;
    fbExtractorState.updatedAt = Date.now();

    const isCancelled = () => fbExtractorState.stopped || fbExtractorState.jobId !== effJobId;
    let activeExtractWc = null;

    try {
      const win = await ensureExtractorWindow(key);
      const wc = win.webContents;
      activeExtractWc = wc;
      setWebContentsActive(wc, true);

      await loadExtractorUrl(wc, cleanUrl, 28000);
      if (isCancelled()) return { ok: false, error_code: 'CANCELLED', error_message: 'Cancelled by user' };
      // Pause any autoplaying Facebook video/reels so hardware video decoder stays idle
      await wc.executeJavaScript(`(() => {
        document.querySelectorAll('video').forEach((v) => { try { v.pause(); v.preload = 'none'; v.removeAttribute('autoplay'); } catch (_) {} });
      })()`).catch(() => { });
      await extDelay(800);
      if (isCancelled()) return { ok: false, error_code: 'CANCELLED', error_message: 'Cancelled by user' };

      let currentUrl = '';
      try { currentUrl = wc.getURL() || cleanUrl; } catch (_) { currentUrl = cleanUrl; }

      // 1. Check login state inside DOM + cookies
      const authNow = await hasInsiteFbCookies(key);
      const domLoggedOut = await wc.executeJavaScript(`(() => {
        const hasNav = Boolean(document.querySelector('[aria-label="Your profile"], [aria-label="Account"], [aria-label="Messenger"], [aria-label="Notifications"]'));
        if (hasNav) return false;
        const hasLoginForm = Boolean(document.querySelector('form[action*="/login"], input[name="email"][type="text"], input[name="pass"][type="password"]'));
        const topText = (document.body?.innerText || '').slice(0, 600).toLowerCase();
        return hasLoginForm && (topText.includes('forgot password?') || topText.includes('log into facebook') || topText.includes('see more on facebook'));
      })()`).catch(() => false);

      if (!authNow.connected || domLoggedOut || currentUrl.includes('/login') || currentUrl.includes('/checkpoint') || currentUrl.includes('/two_factor')) {
        return {
          ok: false,
          error_code: 'LOGIN_REQUIRED',
          error_message: `Facebook session for "${key}" expired or requires checkpoint verification. Open Settings -> Facebook Session and click Re-Auth.`,
        };
      }

      // Wait briefly for post DOM hydration
      for (let w = 0; w < 10; w++) {
        if (isCancelled()) return { ok: false, error_code: 'CANCELLED', error_message: 'Cancelled by user' };
        const hasDom = await wc.executeJavaScript(`Boolean(document.querySelector('div[role="dialog"], [data-ad-preview="message"], [data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"], div[role="article"], div[role="main"]'))`).catch(() => false);
        if (hasDom) break;
        await extDelay(450);
      }

      // 2. Check for unavailable/deleted/private post markers
      const accessCheck = await wc.executeJavaScript(`((origUrl) => {
        const markers = [
          "this content isn't available right now",
          "this content isn't available at the moment",
          "sorry, this content isn't available",
          "this page isn't available",
          "the link you followed may be broken",
          "you must be a member to see this group",
          "content not found",
          "when this happens, it's usually because the owner only shared it with a small group of people",
          "เนื้อหานี้ไม่พร้อมใช้งาน",
          "หน้านี้ไม่พร้อมใช้งาน",
          "ลิงก์ที่คุณติดตามอาจเสียหาย",
          "คุณต้องเป็นสมาชิกเพื่อดูเนื้อหานี้",
          "ขออภัย เนื้อหานี้ไม่พร้อมใช้งาน",
          "ဤအကြောင်းအရာကို ယခုလောလောဆယ် မရရှိနိုင်ပါ",
        ];
        const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]')).filter((d) => {
          const lbl = (d.getAttribute('aria-label') || '').toLowerCase();
          if (lbl.includes('notification') || lbl.includes('messenger') || lbl.includes('chat')) return false;
          const r = d.getBoundingClientRect();
          return r.width > 300 && r.height > 140;
        });
        const mainEl = document.querySelector('div[role="main"]');
        const scopeText = (dialogs.map((d) => d.innerText || '').join('\\n') + '\\n' + (mainEl ? mainEl.innerText : (document.body ? document.body.innerText : ''))).toLowerCase();
        for (const m of markers) {
          if (scopeText.includes(m)) return { restricted: true, reason: 'Post expired or unavailable on Facebook (' + m + ')' };
        }
        const href = location.href || '';
        const requestedPost = /\\/(?:permalink|posts|videos|reel|photo)\\/|fbid=|story_fbid=|\\/share\\/p\\//i.test(origUrl || '');
        const stillHasPost = /\\/(?:permalink|posts|videos|reel|photo)\\/|fbid=|story_fbid=/i.test(href);
        if (requestedPost && !stillHasPost && dialogs.length === 0) {
          const hasMsg = Boolean(mainEl && mainEl.querySelector('[data-ad-preview="message"], [data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"]'));
          if (!hasMsg) return { restricted: true, reason: 'Post link redirected to feed or expired on Facebook' };
        }
        return { restricted: false };
      })(${JSON.stringify(cleanUrl)})`).catch(() => ({ restricted: false }));

      if (accessCheck?.restricted) {
        return { ok: false, error_code: 'POST_UNAVAILABLE', error_message: accessCheck.reason };
      }

      // 3. Expand "See more" in post scope
      const clickSeeMoreScript = `(() => {
        const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]')).filter((d) => {
          const lbl = (d.getAttribute('aria-label') || '').toLowerCase();
          if (lbl.includes('notification') || lbl.includes('messenger') || lbl.includes('chat')) return false;
          const r = d.getBoundingClientRect();
          return r.width > 360 && r.height > 200;
        }).sort((a, b) => (a.getBoundingClientRect().width * a.getBoundingClientRect().height) - (b.getBoundingClientRect().width * b.getBoundingClientRect().height));
        const root = dialogs[0] || document.querySelector('div[role="main"]') || document;
        root.querySelectorAll('div[role="button"], span[role="button"], a[role="button"], span[dir="auto"], [aria-label*="See more"], [aria-label*="ดูเพิ่มเติม"], [aria-label*="နောက်ထပ်"]').forEach((btn) => {
          if (btn.closest('[aria-label*="Comment" i], [aria-label*="Reply" i], [aria-label*="ความคิดเห็น"]')) return;
          const txt = (btn.innerText || btn.getAttribute('aria-label') || '').trim();
          if (txt === 'See more' || txt === 'ดูเพิ่มเติม' || txt === 'See More' || txt === 'နောက်ထပ်ကြည့်ရန်' || txt.includes('See more') || txt.includes('ดูเพิ่มเติม') || txt.includes('နောက်ထပ်')) {
            try { btn.scrollIntoView({ block: 'center' }); btn.click(); } catch (_) { }
          }
        });
      })()`;
      await wc.executeJavaScript(clickSeeMoreScript).catch(() => { });
      await extDelay(900);
      await wc.executeJavaScript(clickSeeMoreScript).catch(() => { });
      await extDelay(450);
      if (isCancelled()) return { ok: false, error_code: 'CANCELLED', error_message: 'Cancelled by user' };

      // 4. Extract caption, author, postId, and collage anchors cleanly
      const postInfo = await wc.executeJavaScript(`((urlFromServer) => {
        const isCommentOrReply = (el) => {
          if (!el) return true;
          const aria = (el.getAttribute('aria-label') || '').toLowerCase();
          if (aria.includes('comment by') || aria.includes('ความคิดเห็นโดย') || aria.includes('reply by') || aria.includes('ตอบกลับโดย')) return true;
          if (el.closest('[aria-label*="Comments" i], [aria-label*="Comment list" i], [aria-label*="Comment by" i], [aria-label*="Reply by" i], [aria-label*="ความคิดเห็น"], [data-testid*="comment" i], ul[role="group"], form[role="presentation"]')) return true;
          const nearestArticle = el.closest('div[role="article"], article');
          if (nearestArticle && nearestArticle.parentElement && nearestArticle.parentElement.closest('div[role="article"], article')) return true;
          if (el.closest('div[role="complementary"], [role="navigation"]')) return true;
          return false;
        };

        const MSG_SEL = '[data-ad-preview="message"], [data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"]';
        const postDialogs = Array.from(document.querySelectorAll('div[role="dialog"]')).filter((d) => {
          const lbl = (d.getAttribute('aria-label') || '').toLowerCase();
          if (lbl.includes('notification') || lbl.includes('messenger') || lbl.includes('chat')) return false;
          const r = d.getBoundingClientRect();
          return r.width > 360 && r.height > 200;
        }).sort((a, b) => {
          const aMsg = Boolean(a.querySelector(MSG_SEL));
          const bMsg = Boolean(b.querySelector(MSG_SEL));
          if (aMsg !== bMsg) return aMsg ? -1 : 1;
          return (a.getBoundingClientRect().width * a.getBoundingClientRect().height) - (b.getBoundingClientRect().width * b.getBoundingClientRect().height);
        });
        const mainDialog = postDialogs[0] || null;
        const mainFeedEl = document.querySelector('div[role="main"]');
        const urlMatch = (urlFromServer || '').match(/\\/(?:posts|permalink|videos|reel)\\/([0-9a-zA-Z_-]+)/) || (urlFromServer || '').match(/[?&](?:story_fbid|fbid|v)=([0-9a-zA-Z_-]+)/);
        const targetPostIdFromUrl = urlMatch ? urlMatch[1] : '';

        const articleRoot = mainDialog || mainFeedEl || document;
        const allArticles = Array.from(articleRoot.querySelectorAll('div[role="article"], article, div[data-pagelet*="FeedUnit"]')).filter((el) => {
          if (el.parentElement && el.parentElement.closest('div[role="article"], article')) return false;
          if (isCommentOrReply(el)) return false;
          const r = el.getBoundingClientRect();
          return r.width > 200 && r.height > 80;
        });

        let targetScope = null;
        if (mainDialog) {
          targetScope = allArticles.find((el) => mainDialog.contains(el) && Boolean(el.querySelector(MSG_SEL))) || mainDialog;
        } else if (targetPostIdFromUrl) {
          targetScope = allArticles.find((el) => Boolean(el.querySelector(MSG_SEL)) && Array.from(el.querySelectorAll('a[href]')).some((a) => (a.href || '').includes(targetPostIdFromUrl)))
            || allArticles.find((el) => Array.from(el.querySelectorAll('a[href]')).some((a) => (a.href || '').includes(targetPostIdFromUrl)))
            || null;
        }
        if (!targetScope) {
          const firstMsgInMain = mainFeedEl ? Array.from(mainFeedEl.querySelectorAll(MSG_SEL)).find((el) => !isCommentOrReply(el)) : null;
          targetScope = allArticles.find((el) => Boolean(el.querySelector(MSG_SEL)))
            || (firstMsgInMain && (firstMsgInMain.closest('div[role="article"], article, div[data-pagelet*="FeedUnit"]') || mainFeedEl))
            || allArticles[0] || mainFeedEl || document.body;
        }

        const scoreMsg = (el, txt) => {
          let score = Math.min(txt.length, 2500);
          if (targetScope && targetScope.contains(el)) score += 3500;
          const r = el.getBoundingClientRect();
          if (r.top >= -150 && r.top < 950) score += 1200;
          if (/rent|เช่า|ให้เช่า|ขาย|ငှား|ရောင်း/i.test(txt)) score += 1000;
          if (/bed|bath|br|bedroom|sqm|ตร\\.ม|ห้องนอน|ห้องน้ำ|ขนาด|အခန်း/i.test(txt)) score += 1000;
          if (/floor|building|ชั้น|ตึก|อาคาร|คอนโด|condo|လွှာ|ကွန်ဒို/i.test(txt)) score += 800;
          if (/thb|บาท|baht|price|deposit|สัญญา|မီး|သိန်း|ဘတ်/i.test(txt)) score += 800;
          if (/bts|mrt|station|ใกล้|ဘူတာ/i.test(txt)) score += 800;
          if (/tel|line|whatsapp|contact|call|โทร|ติดต่อ|co-agent|ဖုန်း|ဆက်သွယ်/i.test(txt)) score += 600;
          return score;
        };

        const searchRoot = targetScope || document;
        let candidateMessages = [];
        for (const sel of ['[data-ad-preview="message"]', '[data-ad-rendering-role="story_message"]', '[data-ad-comet-preview="message"]', 'div[dir="auto"][style*="-webkit-line-clamp"]']) {
          Array.from(searchRoot.querySelectorAll(sel)).filter((el) => !isCommentOrReply(el)).forEach((m) => {
            const txt = (m.innerText || '').trim();
            if (txt.length > 10) candidateMessages.push({ el: m, text: txt, score: scoreMsg(m, txt) });
          });
        }
        if (candidateMessages.length === 0 && targetScope) {
          const noise = new Set(['See more', 'ดูเพิ่มเติม', 'See translation', 'ดูคำแปล', 'Like', 'Comment', 'Share', 'Write a comment...', 'Send', 'Follow', 'Join']);
          Array.from(targetScope.querySelectorAll('div[dir="auto"], span[dir="auto"]')).filter((el) => !isCommentOrReply(el)).forEach((b) => {
            if (b.closest('h2, h3, h4, [role="heading"], button, [role="button"]')) return;
            const txt = (b.innerText || '').trim();
            if (txt.length > 20 && !noise.has(txt)) candidateMessages.push({ el: b, text: txt, score: scoreMsg(b, txt) });
          });
        }
        candidateMessages.sort((a, b) => b.score - a.score);
        let caption = candidateMessages[0]?.text || '';
        const container = targetScope || candidateMessages[0]?.el?.closest('div[role="article"], article, div[role="main"]') || null;
        if (!container) return { found: false };

        if (!caption || caption.trim().length < 8) {
          const fbRoot = mainDialog || mainFeedEl || document.body;
          const noise = new Set(['Like', 'Comment', 'Share', 'See more', 'ดูเพิ่มเติม', 'See translation', 'ดูคำแปล', 'Write a comment...', 'Sponsored', 'Follow', 'Join', 'Send']);
          const fbCands = Array.from(fbRoot.querySelectorAll(MSG_SEL + ', div[dir="auto"]'))
            .filter((el) => !isCommentOrReply(el) && !el.closest('h1, h2, h3, h4, [role="heading"], button, [role="button"], nav'))
            .map((el) => ({ el, txt: (el.innerText || '').trim() }))
            .filter(({ txt }) => txt.length > 20 && !noise.has(txt))
            .sort((a, b) => scoreMsg(b.el, b.txt) - scoreMsg(a.el, a.txt));
          if (fbCands[0]) caption = fbCands[0].txt;
        }

        let author = '';
        for (const a of Array.from(container.querySelectorAll('h2 a[role="link"], h3 a[role="link"], h4 a[role="link"], h2 a, h3 a, h4 a, [role="heading"] a, strong a'))) {
          const txt = (a.innerText || '').trim();
          if (txt && txt.length > 1 && txt.length < 80 && !['See more', 'ดูเพิ่มเติม', 'Follow', 'Like', 'Share', 'Comment'].includes(txt)) {
            author = txt.split('\\n')[0];
            break;
          }
        }

        let detectedPostId = targetPostIdFromUrl || '';
        if (!detectedPostId) {
          for (const l of Array.from(container.querySelectorAll('a[href]'))) {
            const href = l.href || '';
            const m = href.match(/\\/posts\\/([0-9a-zA-Z_-]+)/) || href.match(/fbid=([0-9]+)/) || href.match(/\\/permalink\\/([0-9a-zA-Z_-]+)/);
            if (m && m[1]) { detectedPostId = m[1]; break; }
          }
        }

        const rejectAnchor = (a) => {
          const href = a.href || '';
          if (href.includes('/user/') || href.includes('/profile.php') || href.includes('/groups/members') || href.includes('profile_id')) return true;
          const aria = (a.getAttribute('aria-label') || '').toLowerCase();
          if (aria.includes('profile') || aria.includes('avatar')) return true;
          const img = a.querySelector('img');
          if (img) {
            const cs = window.getComputedStyle(img);
            if (cs.borderRadius === '50%' || cs.borderRadius.includes('9999px')) return true;
            const src = img.src || '';
            if (/[_\\/](p|s)(32|40|50|60|80|100|120|130|160)x\\d+[_\\/.]/i.test(src)) return true;
          }
          return false;
        };

        const PHOTO_SEL = 'a[href*="/photo"], a[href*="fbid="], a[href*="/photos/"], a[href*="photo.php"], a[href*="/commerce/listing/"], a[href*="media_id="], a[href*="/marketplace/item/"], a[href*="/marketplace/listing/"]';
        const scopes = [container, container.parentElement, container.parentElement?.parentElement, mainDialog].filter(Boolean);
        let photoAnchors = [];
        for (const sc of scopes) {
          const found = Array.from(sc.querySelectorAll(PHOTO_SEL)).filter((a) => !rejectAnchor(a) && a.getBoundingClientRect().width >= 50 && a.getBoundingClientRect().height >= 50);
          if (found.length > 0) { photoAnchors = found; break; }
        }
        if (photoAnchors.length === 0) {
          for (const sc of scopes) {
            const found = Array.from(sc.querySelectorAll('a')).filter((a) => {
              if (rejectAnchor(a)) return false;
              const img = a.querySelector('img[src*="scontent"], img[src*="fbcdn"]');
              return img && (a.offsetWidth >= 60 || img.offsetWidth >= 60);
            });
            if (found.length > 0) { photoAnchors = found; break; }
          }
        }
        photoAnchors.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          return Math.abs(ra.top - rb.top) > 30 ? ra.top - rb.top : ra.left - rb.left;
        });

        let additional = 0;
        const lastA = photoAnchors[photoAnchors.length - 1];
        if (lastA) {
          const m1 = (lastA.innerText || '').trim().match(/\\+([0-9]+)/);
          const m2 = (lastA.getAttribute('aria-label') || '').match(/([0-9]+)\\s+remaining/i);
          if (m1) additional = parseInt(m1[1], 10);
          else if (m2) additional = parseInt(m2[1], 10);
        }

        if (photoAnchors[0]) photoAnchors[0].scrollIntoView({ block: 'center', behavior: 'instant' });

        const anchors = photoAnchors.map((a, idx) => {
          try { a.setAttribute('data-ea-fb-anchor', String(idx)); } catch (_) { }
          let bestSrc = '';
          const img = a.querySelector('img');
          if (img) {
            bestSrc = img.currentSrc || img.src || '';
            if (img.srcset) {
              let maxW = 0;
              for (const part of img.srcset.split(',')) {
                const [u, d] = part.trim().split(/\\s+/);
                const w = d ? parseInt(d.replace('w', ''), 10) : 0;
                if (w > maxW) { maxW = w; bestSrc = u; }
              }
            }
          }
          const r = a.getBoundingClientRect();
          return { index: idx, href: a.href || '', click_x: Math.round(r.left + r.width / 2), click_y: Math.round(r.top + r.height / 2), width: Math.round(r.width), height: Math.round(r.height), src: bestSrc };
        });

        return {
          found: true,
          caption,
          author,
          detectedPostId,
          anchors,
          estimatedTotal: photoAnchors.length + additional,
        };
      })(${JSON.stringify(currentUrl)})`).catch(() => ({ found: false }));

      if (!postInfo || !postInfo.found) {
        return { ok: false, error_code: 'TARGET_POST_NOT_FOUND', error_message: 'Could not identify the target post container on Facebook.' };
      }

      fbExtractorState.phase = 'caption_ready';
      fbExtractorState.url = currentUrl;
      fbExtractorState.caption = postInfo.caption || '';
      fbExtractorState.author = postInfo.author || '';
      fbExtractorState.postId = postInfo.detectedPostId || '';
      fbExtractorState.estimatedTotalImages = postInfo.estimatedTotal || (postInfo.anchors || []).length;
      fbExtractorState.updatedAt = Date.now();

      // 5. Gallery Extraction via Viewer
      const extractedImages = [];
      const seenIds = new Set();
      const seenBases = new Set();
      const getPhotoId = (urlStr, fbidVal) => {
        if (fbidVal && String(fbidVal).length > 3) return `fbid_${fbidVal}`;
        if (!urlStr) return '';
        const m = urlStr.match(/fbid=([0-9]+)/);
        if (m) return `fbid_${m[1]}`;
        const cleanPath = urlStr.split('?')[0];
        return cleanPath.split('/').pop() || cleanPath;
      };

      const anchors = Array.isArray(postInfo.anchors) ? postInfo.anchors : [];
      if (anchors.length > 0 && !isCancelled()) {
        const firstAnchor = anchors[0];
        let viewerOpen = false;
        for (let attempt = 0; attempt < 2 && !viewerOpen && !isCancelled(); attempt++) {
          await wc.executeJavaScript(`(() => {
            const targetHref = ${JSON.stringify(firstAnchor.href || '')};
            const el = document.querySelector('[data-ea-fb-anchor="${firstAnchor.index}"]')
              || (targetHref ? Array.from(document.querySelectorAll('a[href]')).find((a) => a.href === targetHref) : null);
            if (el) {
              try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (_) {}
              el.click();
            }
          })()`).catch(() => { });
          await sendExtractorClick(wc, firstAnchor.click_x, firstAnchor.click_y);
          await extDelay(1800);
          viewerOpen = await wc.executeJavaScript(`(() => {
            const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));
            const hasBig = dialogs.some((d) => Array.from(d.querySelectorAll('img')).some((i) => ((i.src || '').includes('scontent') || (i.src || '').includes('fbcdn')) && i.offsetWidth > 220));
            return hasBig || location.href.includes('/photo') || location.href.includes('fbid=') || location.href.includes('/commerce/listing/') || location.href.includes('media_id=');
          })()`).catch(() => false);
        }

        if (viewerOpen) {
          const readViewerImg = async (tries = 8) => {
            for (let t = 0; t < tries; t++) {
              const r = await wc.executeJavaScript(`(() => {
                const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [data-pagelet*="MediaViewer"]'));
                let viewer = null;
                for (let i = dialogs.length - 1; i >= 0; i--) {
                  const hasBig = Array.from(dialogs[i].querySelectorAll('img')).some((img) => {
                    const src = img.currentSrc || img.src || '';
                    if (!src.includes('scontent') && !src.includes('fbcdn')) return false;
                    return (img.naturalWidth >= 200 || img.width >= 200) && (img.naturalHeight >= 200 || img.height >= 200);
                  });
                  if (hasBig) { viewer = dialogs[i]; break; }
                }
                if (!viewer) viewer = dialogs[dialogs.length - 1] || document;
                const candidates = [];
                for (const img of viewer.querySelectorAll('img')) {
                  const src = img.currentSrc || img.src || '';
                  if (!src || src.includes('/static.xx/') || src.includes('/rsrc.php/') || src.includes('/emoji/')) continue;
                  if (!src.includes('scontent') && !src.includes('fbcdn')) continue;
                  if (/[_\\/](p|s)(32|40|50|60|80|100|120|130|160)x(32|40|50|60|80|100|120|130|160)[_\\/.]/.test(src)) continue;
                  const nw = img.naturalWidth || img.width || 0;
                  const nh = img.naturalHeight || img.height || 0;
                  if (nw < 150 || nh < 150) continue;
                  candidates.push({ img, area: nw * nh, loaded: Boolean(img.complete && img.naturalWidth > 0) });
                }
                candidates.sort((a, b) => (a.loaded !== b.loaded ? (a.loaded ? -1 : 1) : b.area - a.area));
                let best = null;
                for (const c of candidates) {
                  const cs = window.getComputedStyle(c.img);
                  if (cs.borderRadius === '50%' || cs.borderRadius.includes('9999px')) continue;
                  best = c.img;
                  break;
                }
                if (!best) return null;
                let bestUrl = best.currentSrc || best.src;
                if (best.srcset) {
                  let maxW = 0;
                  for (const p of best.srcset.split(',')) {
                    const [u, d] = p.trim().split(/\\s+/);
                    const w = d ? parseInt(d.replace('w', ''), 10) : 0;
                    if (w > maxW) { maxW = w; bestUrl = u; }
                  }
                }
                const fm = location.href.match(/fbid=([0-9]+)/) || location.href.match(/media_id=([0-9]+)/);
                return { source_url: bestUrl, fbid: fm ? fm[1] : '', width: best.naturalWidth || best.width || 1200, height: best.naturalHeight || best.height || 900 };
              })()`).catch(() => null);
              if (r && r.source_url && r.width > 0) return r;
              await extDelay(280);
            }
            return null;
          };

          const waitForNextViewerImg = async (prevId, prevBase, maxWaitMs = 2400) => {
            const deadline = Date.now() + maxWaitMs;
            while (Date.now() < deadline && !isCancelled()) {
              const cand = await readViewerImg(2);
              if (cand && cand.source_url) {
                const candBase = cand.source_url.split('?')[0];
                const candId = getPhotoId(cand.source_url, cand.fbid);
                if (candId !== prevId && candBase !== prevBase) return cand;
              }
              await extDelay(220);
            }
            return await readViewerImg(3);
          };

          let firstId = null;
          let firstBase = null;
          let prevId = null;
          let prevBase = null;
          let dupTries = 0;
          while (extractedImages.length < maxCap && !isCancelled()) {
            const cur = prevId ? await waitForNextViewerImg(prevId, prevBase) : await readViewerImg(10);
            if (!cur || !cur.source_url) break;
            const curBase = cur.source_url.split('?')[0];
            const curId = getPhotoId(cur.source_url, cur.fbid);
            if (extractedImages.length > 0 && ((firstId && curId === firstId) || (firstBase && curBase === firstBase))) {
              break;
            }
            if (seenIds.has(curId) || seenBases.has(curBase)) {
              dupTries++;
              if (dupTries >= 3) break;
            } else {
              dupTries = 0;
              seenIds.add(curId);
              seenBases.add(curBase);
              if (extractedImages.length === 0) {
                firstId = curId;
                firstBase = curBase;
              }
              extractedImages.push({
                index: extractedImages.length + 1,
                facebook_photo_id: curId,
                source_url: cur.source_url,
                width: cur.width || 1200,
                height: cur.height || 900,
              });
            }
            prevId = curId;
            prevBase = curBase;
            if (extractedImages.length >= maxCap || (anchors.length === 1 && fbExtractorState.estimatedTotalImages <= 1)) break;

            const nextBtn = await wc.executeJavaScript(`(() => {
              const sels = ['[aria-label="Next photo"]', '[aria-label="Next image"]', '[aria-label*="Next" i]', '[aria-label="ถัดไป"]', '[aria-label*="ถัดไป"]', '[data-testid*="next" i]'];
              for (const s of sels) {
                for (const b of Array.from(document.querySelectorAll(s))) {
                  if (b.getAttribute('aria-disabled') === 'true') continue;
                  const r = b.getBoundingClientRect();
                  if (r.width > 0 && r.height > 0 && r.left > window.innerWidth * 0.45) {
                    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
                  }
                }
              }
              return null;
            })()`).catch(() => null);

            if (nextBtn) {
              await sendExtractorClick(wc, nextBtn.x, nextBtn.y);
            } else {
              await sendExtractorKey(wc, 'Right');
            }
            await extDelay(450);
          }
        }

        // Fill any remaining anchor sources if viewer missed collage items
        for (const anc of anchors) {
          if (!anc.src || extractedImages.length >= maxCap) continue;
          const b = anc.src.split('?')[0];
          const id = getPhotoId(anc.src, '');
          if (!seenBases.has(b) && !seenIds.has(id)) {
            seenBases.add(b);
            seenIds.add(id);
            extractedImages.push({
              index: extractedImages.length + 1,
              facebook_photo_id: id,
              source_url: anc.src,
              width: anc.width || 1080,
              height: anc.height || 1080,
            });
          }
        }
      }

      fbExtractorState.phase = 'completed';
      fbExtractorState.updatedAt = Date.now();
      return {
        ok: true,
        canonical_url: currentUrl,
        caption: postInfo.caption || '',
        author: postInfo.author || '',
        post_id: postInfo.detectedPostId || '',
        images: extractedImages,
      };
    } catch (err) {
      fbExtractorState.phase = 'error';
      fbExtractorState.updatedAt = Date.now();
      return { ok: false, error_code: 'EXTRACT_FAILED', error_message: err?.message || 'Extraction failed inside In-App Electron browser.' };
    } finally {
      fbExtractorState.extracting = false;
      if (activeExtractWc) setWebContentsActive(activeExtractWc, false);
      // Park the hidden Facebook SPA window to about:blank right after extraction unless preview is actively viewing
      if (fbExtractorState.idleUnloadTimer) clearTimeout(fbExtractorState.idleUnloadTimer);
      const previewRecentlyActive = Date.now() - Number(fbExtractorState.lastPreviewAt || 0) < 4000;
      if (!previewRecentlyActive) {
        parkExtractorWindow({ forceClose: false }).catch(() => { });
      } else {
        fbExtractorState.idleUnloadTimer = setTimeout(() => {
          fbExtractorState.idleUnloadTimer = null;
          if (!fbExtractorState.extracting && Date.now() - Number(fbExtractorState.lastPreviewAt || 0) >= 4000) {
            parkExtractorWindow({ forceClose: false }).catch(() => { });
          }
        }, 3500);
      }
    }
  });

  ipcMain.handle('insite-fb:extract-progress', async () => {
    return {
      ok: true,
      jobId: fbExtractorState.jobId,
      phase: fbExtractorState.phase,
      url: fbExtractorState.url,
      caption: fbExtractorState.caption,
      author: fbExtractorState.author,
      postId: fbExtractorState.postId,
      estimatedTotalImages: fbExtractorState.estimatedTotalImages,
      updatedAt: fbExtractorState.updatedAt,
    };
  });

  ipcMain.handle('insite-fb:extract-live-screenshot', async (_event, { profileKey, autoLoad = false } = {}) => {
    try {
      const existingWin = fbExtractorState.win && !fbExtractorState.win.isDestroyed() ? fbExtractorState.win : null;
      if (!existingWin && !autoLoad && !fbExtractorState.extracting) {
        return {
          ok: true,
          success: false,
          screenshot: '',
          current_url: '',
          phase: fbExtractorState.phase || 'idle',
          parked: true,
        };
      }
      const key = String(profileKey || fbExtractorState.profileKey || insiteSession.profileKey || 'default').trim() || 'default';
      const win = existingWin || (await ensureExtractorWindow(key));
      const wc = win.webContents;
      const curUrl = (() => { try { return wc.getURL() || ''; } catch (_) { return ''; } })();
      if (!curUrl || curUrl === 'about:blank') {
        if (!autoLoad && !fbExtractorState.extracting) {
          return {
            ok: true,
            success: false,
            screenshot: '',
            current_url: '',
            phase: fbExtractorState.phase || 'idle',
            parked: true,
          };
        }
        fbExtractorState.lastPreviewAt = Date.now();
        await wc.loadURL('https://www.facebook.com/').catch(() => { });
        await extDelay(900);
      } else if (autoLoad || fbExtractorState.extracting) {
        fbExtractorState.lastPreviewAt = Date.now();
      }
      const img = await wc.capturePage();
      let dataUrl = '';
      if (img && !img.isEmpty()) {
        // Resize + JPEG encode (~45 KB vs ~1.5 MB lossless PNG) to eliminate GPU readback & IPC heat
        const sz = img.getSize();
        const scaled = sz && sz.width > 720 ? img.resize({ width: 720, quality: 'good' }) : img;
        const jpegBuf = scaled.toJPEG(60);
        if (jpegBuf && jpegBuf.length > 0) {
          dataUrl = `data:image/jpeg;base64,${jpegBuf.toString('base64')}`;
        }
      }
      return {
        ok: true,
        success: Boolean(dataUrl),
        screenshot: dataUrl,
        current_url: (() => { try { return wc.getURL() || 'https://www.facebook.com/'; } catch (_) { return 'https://www.facebook.com/'; } })(),
        phase: fbExtractorState.phase || 'idle',
      };
    } catch (err) {
      return { ok: false, success: false, error: err?.message || 'Could not capture In-App screenshot' };
    }
  });

  ipcMain.handle('insite-fb:extract-park', async () => {
    fbExtractorState.lastPreviewAt = 0;
    if (!fbExtractorState.extracting) {
      await parkExtractorWindow({ forceClose: false });
    }
    return { ok: true };
  });

  ipcMain.handle('insite-fb:extract-navigate', async (_event, { url: nextUrl, profileKey } = {}) => {
    try {
      const key = String(profileKey || fbExtractorState.profileKey || insiteSession.profileKey || 'default').trim() || 'default';
      const win = await ensureExtractorWindow(key);
      const clean = String(nextUrl || '').trim();
      if (clean) {
        await win.webContents.loadURL(clean).catch(() => { });
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Navigate failed' };
    }
  });

  ipcMain.handle('insite-fb:extract-restart', async (_event, { profileKey } = {}) => {
    try {
      const key = String(profileKey || fbExtractorState.profileKey || insiteSession.profileKey || 'default').trim() || 'default';
      const win = await ensureExtractorWindow(key, { forceRecreate: true });
      await win.webContents.loadURL('https://www.facebook.com/').catch(() => { });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Restart failed' };
    }
  });

  ipcMain.handle('insite-fb:extract-stop', async () => {
    fbExtractorState.stopped = true;
    fbExtractorState.extracting = false;
    fbExtractorState.phase = 'idle';
    fbExtractorState.updatedAt = Date.now();
    await parkExtractorWindow({ forceClose: false });
    return { ok: true };
  });

  ipcMain.handle('insite-tabs:show-settings-menu', async (_event, payload) => {
    if (!mainWindow || mainWindow.isDestroyed()) return { action: null };
    const { x, y, profileName = '', isSyncing = false } = payload || {};
    return new Promise((resolve) => {
      let settled = false;
      const done = (action) => {
        if (settled) return;
        settled = true;
        resolve({ action });
      };
      const template = [
        ...(profileName ? [{ label: `Profile: ${profileName}`, enabled: false }, { type: 'separator' }] : []),
        {
          label: isSyncing ? 'Syncing Cookies...' : 'Sync Cookies (Chrome Profile)',
          enabled: !isSyncing,
          click: () => done('sync'),
        },
        { type: 'separator' },
        {
          label: 'Sign Out / Clear Session',
          click: () => done('logout'),
        },
      ];
      try {
        const menu = Menu.buildFromTemplate(template);
        menu.popup({
          window: mainWindow,
          x: typeof x === 'number' ? Math.round(x) : undefined,
          y: typeof y === 'number' ? Math.round(y) : undefined,
          callback: () => setTimeout(() => done(null), 40),
        });
      } catch (_) {
        done(null);
      }
    });
  });

  const clearInsiteOutputsDir = () => {
    const outDir = path.join(os.homedir(), '.bolthaven-insite-outputs');
    try {
      if (fs.existsSync(outDir)) {
        for (const f of fs.readdirSync(outDir)) {
          try { fs.unlinkSync(path.join(outDir, f)); } catch (_) { }
        }
      }
    } catch (_) { }
  };

  ipcMain.handle('insite-tabs:clear-outputs', async () => {
    clearInsiteOutputsDir();
    return { ok: true };
  });

  ipcMain.handle('insite-tabs:read-output-file', async (_e, filename) => {
    try {
      const safeName = path.basename(String(filename || '').split('?')[0].split('#')[0]).trim();
      if (!safeName) return { ok: false, dataUrl: '' };
      const candidateDirs = [
        path.join(os.homedir(), '.bolthaven-insite-outputs'),
        path.join(os.homedir(), 'Pictures', 'BoltHavenProperty', 'Processing', 'canvas_cache'),
        path.join(os.homedir(), 'Pictures', 'BoltHavenProperty', 'Processing'),
      ];
      for (const dir of candidateDirs) {
        const target = path.join(dir, safeName);
        if (fs.existsSync(target)) {
          const buf = fs.readFileSync(target);
          if (buf.length > 0) {
            const lower = safeName.toLowerCase();
            const mime = lower.endsWith('.jpg') || lower.endsWith('.jpeg')
              ? 'image/jpeg'
              : lower.endsWith('.webp')
                ? 'image/webp'
                : 'image/png';
            return { ok: true, dataUrl: `data:${mime};base64,${buf.toString('base64')}` };
          }
        }
      }
    } catch (_) { }
    return { ok: false, dataUrl: '' };
  });

  ipcMain.handle('insite-tabs:stop', async (_event, payload = {}) => {
    const cleanNodeId = String(payload?.nodeId || '').trim();
    const cleanBoxId = String(payload?.boxId || '').trim();
    const cleanGroupName = String(payload?.groupName || '').trim();
    const cleanCanvasId = String(payload?.canvasId || payload?.formatId || '').trim();
    const hasFilter = Boolean(cleanNodeId || cleanBoxId || cleanGroupName || cleanCanvasId);
    logInsiteLifecycle('insite-tabs:stop', { cleanNodeId, cleanBoxId, cleanGroupName, cleanCanvasId, hasFilter });

    if (hasFilter) {
      for (const runEntry of activeInsiteRuns.values()) {
        if (cleanCanvasId && runEntry.canvasId !== cleanCanvasId) {
          continue;
        }
        const matchesNode =
          (cleanNodeId && (runEntry.nodeId === cleanNodeId || runEntry.boxId === cleanNodeId)) ||
          (cleanBoxId && (runEntry.boxId === cleanBoxId || runEntry.nodeId === cleanBoxId)) ||
          (cleanGroupName && !runEntry.nodeId && !runEntry.boxId && runEntry.groupName === cleanGroupName) ||
          (cleanCanvasId && !cleanNodeId && !cleanBoxId && !cleanGroupName && runEntry.canvasId === cleanCanvasId);
        if (matchesNode) {
          runEntry.cancelled = true;
        }
      }
      for (const tab of insiteSession.tabs) {
        if (cleanCanvasId && tab.canvasId && tab.canvasId !== cleanCanvasId) {
          continue;
        }
        const tabMatches =
          (cleanNodeId && tab.boxId === cleanNodeId) ||
          (cleanBoxId && tab.boxId === cleanBoxId) ||
          (cleanGroupName && !tab.boxId && tab.groupName === cleanGroupName) ||
          (cleanCanvasId && !cleanNodeId && !cleanBoxId && !cleanGroupName && tab.canvasId === cleanCanvasId);
        if (tabMatches) {
          tab.status = 'idle';
          tab.statusMessage = 'Stopped';
          if (tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents.debugger.isAttached()) {
            try { tab.view.webContents.debugger.detach(); } catch (_) { }
          }
        }
      }
      emitInsiteTabsState();
      return { ok: true, targeted: true };
    }

    insiteRunToken += 1;
    insiteStopToken += 1;
    insiteActiveRunCount = 0;
    for (const runEntry of activeInsiteRuns.values()) {
      runEntry.cancelled = true;
    }
    for (const tab of insiteSession.tabs) {
      tab.status = 'idle';
      if (tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents.debugger.isAttached()) {
        try { tab.view.webContents.debugger.detach(); } catch (_) { }
      }
    }
    emitInsiteTabsState();
    return { ok: true, targeted: false };
  });

  // Direct per-session download capture for Insite tabs (no OS Save-As dialog, captures full-res directly)
  const handledInsiteDownloadSessions = new WeakSet();
  const pendingInsiteDownloads = new Map(); // webContentsId -> { targetName, resolve }

  const attachInsiteDownloadHandler = (ses) => {
    if (!ses || handledInsiteDownloadSessions.has(ses)) return;
    handledInsiteDownloadSessions.add(ses);
    ses.on('will-download', (_event, item, webContents) => {
      try {
        const outDir = path.join(os.homedir(), '.bolthaven-insite-outputs');
        try { fs.mkdirSync(outDir, { recursive: true }); } catch (_) { }
        const wcId = webContents && !webContents.isDestroyed() ? webContents.id : null;
        const hostWcId = webContents && !webContents.isDestroyed() && webContents.hostWebContents ? webContents.hostWebContents.id : null;
        let pending = wcId ? pendingInsiteDownloads.get(wcId) : null;
        if (!pending && hostWcId) pending = pendingInsiteDownloads.get(hostWcId);
        if (!pending && pendingInsiteDownloads.size === 1) pending = Array.from(pendingInsiteDownloads.values())[0];
        const origName = item.getFilename() || `insite_${Date.now()}.png`;
        const cleanName = String((pending && pending.targetName) || origName).replace(/[\/\\]/g, '_');
        const savePath = path.join(outDir, cleanName);
        item.setSavePath(savePath);
        item.once('done', (_ev, state) => {
          if (wcId && pendingInsiteDownloads.get(wcId) === pending) {
            pendingInsiteDownloads.delete(wcId);
          }
          if (state === 'completed' && fs.existsSync(savePath)) {
            pending?.resolve?.({ ok: true, localPath: savePath, filename: cleanName });
          } else {
            pending?.resolve?.({ ok: false });
          }
        });
      } catch (_) { }
    });
  };

  const reportInsiteMemorizedTabs = async (groupName) => {
    if (!groupName || !insiteSession.tabs.length) return;
    try {
      const tabsPayload = insiteSession.tabs.map((t, idx) => {
        const liveUrl = t.view && !t.view.webContents.isDestroyed() ? (t.view.webContents.getURL() || t.url || '') : (t.url || '');
        return {
          id: idx + 1,
          url: liveUrl || 'https://chatgpt.com/',
          title: t.title || `Worker #${idx + 1}`,
          groupName,
          profileKey: insiteSession.profileKey || 'default',
        };
      });
      if (tabsPayload.some((t) => t.url.includes('/c/'))) {
        await fetch('http://127.0.0.1:9224/report-memorized-tabs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ groupName, profileKey: insiteSession.profileKey || 'default', tabs: tabsPayload }),
          signal: AbortSignal.timeout(4000),
        }).catch(() => { });
      }
    } catch (_) { }
  };

  // Sequential setup-and-send lock across parallel Insite worker tabs (mirrors Extension acquireAttachmentMutex)
  let insiteSetupChain = Promise.resolve();
  const withInsiteSetupLock = async (fn) => {
    const prev = insiteSetupChain;
    let release;
    insiteSetupChain = new Promise((r) => { release = r; });
    await prev.catch(() => { });
    try {
      return await fn();
    } finally {
      release();
    }
  };

  // Helper: execute one ChatGPT prompt (+ optional local image uploads) inside an Electron WebContentsView tab using CDP
  const deleteChatGptConversationInInsiteTab = async (tabObj) => {
    const wc = tabObj?.view?.webContents;
    if (!wc || wc.isDestroyed()) return false;
    const liveUrl = wc.getURL() || '';
    const convMatch = liveUrl.match(/\/c\/([a-zA-Z0-9-]+)/);
    const convId = convMatch ? convMatch[1] : '';
    if (!convId || liveUrl.includes('local-chatgpt')) {
      try {
        await wc.loadURL('https://chatgpt.com/').catch(() => { });
        tabObj.url = 'https://chatgpt.com/';
        tabObj.memorizedUrl = '';
        tabObj.title = 'ChatGPT';
        emitInsiteTabsState();
      } catch (_) { }
      return true;
    }

    let deletedOk = false;
    try {
      // 1. Open conversation options menu ("..." in top header, matching screenshot flow) or sidebar active item "..."
      const menuOpened = await wc.executeJavaScript(`
        (() => {
          const isVisible = (el) => {
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };
          const header = document.querySelector('header') || document.body;
          const headerBtns = Array.from(header.querySelectorAll('button')).filter(isVisible);
          // Explicit conversation options button selectors
          let dotsBtn = headerBtns.find((b) => {
            const tid = (b.getAttribute('data-testid') || '').toLowerCase();
            const aria = (b.getAttribute('aria-label') || '').toLowerCase();
            return tid.includes('conversation-options') || tid.includes('more-actions') || aria.includes('conversation options') || aria.includes('more actions') || aria.includes('more options');
          });
          // Fallback: header button with 3 dots SVG (circles/paths) positioned top-right next to Share/Renew
          if (!dotsBtn) {
            dotsBtn = headerBtns.find((b) => {
              const r = b.getBoundingClientRect();
              if (r.top > 90 || r.left < window.innerWidth * 0.45) return false;
              const txt = (b.innerText || '').trim().toLowerCase();
              if (txt && !txt.includes('...')) return false;
              const aria = (b.getAttribute('aria-label') || '').toLowerCase();
              if (aria.includes('share') || aria.includes('sidebar') || aria.includes('new chat') || aria.includes('profile') || aria.includes('temporary')) return false;
              const circles = b.querySelectorAll('svg circle');
              if (circles.length === 3) return true;
              const svgHtml = b.querySelector('svg')?.outerHTML || '';
              return svgHtml.includes('M3 12') || svgHtml.includes('M5 12') || svgHtml.includes('ellipsis');
            });
          }
          // Fallback: active conversation item "..." button in left sidebar
          if (!dotsBtn) {
            const navLink = document.querySelector('nav a[href*="${convId}"], aside a[href*="${convId}"]');
            const row = navLink?.closest('li, div') || navLink?.parentElement;
            if (row) {
              const rowBtns = Array.from(row.querySelectorAll('button')).filter(isVisible);
              dotsBtn = rowBtns[rowBtns.length - 1] || null;
            }
          }
          if (dotsBtn) {
            dotsBtn.click();
            return true;
          }
          return false;
        })()
      `).catch(() => false);

      if (menuOpened) {
        // 2. Wait for dropdown and click "Delete"
        let deleteClicked = false;
        const menuStart = Date.now();
        while (Date.now() - menuStart < 2500 && !deleteClicked) {
          await new Promise((r) => setTimeout(r, 150));
          deleteClicked = await wc.executeJavaScript(`
            (() => {
              const candidates = Array.from(document.querySelectorAll('[role="menuitem"], [role="menu"] button, [role="menu"] div[role="button"], button, a'))
                .filter((el) => {
                  const r = el.getBoundingClientRect();
                  if (r.width <= 0 || r.height <= 0) return false;
                  const t = (el.innerText || el.textContent || '').trim().toLowerCase();
                  return t === 'delete' || t === 'delete chat';
                });
              if (candidates.length > 0) {
                candidates[candidates.length - 1].click();
                return true;
              }
              return false;
            })()
          `).catch(() => false);
        }

        if (deleteClicked) {
          // 3. Wait for "Delete chat?" modal, ensure "Also delete files uploaded or created in this chat" is checked, click "Delete chat"
          const dlgStart = Date.now();
          while (Date.now() - dlgStart < 3500 && !deletedOk) {
            await new Promise((r) => setTimeout(r, 180));
            deletedOk = await wc.executeJavaScript(`
              (() => {
                const dialogs = Array.from(document.querySelectorAll('[role="dialog"], div[data-state="open"]'))
                  .filter((d) => {
                    const txt = (d.innerText || '').toLowerCase();
                    return txt.includes('delete chat') || txt.includes('this can’t be undone') || txt.includes("this can't be undone");
                  });
                const dlg = dialogs[dialogs.length - 1];
                if (!dlg) return false;

                // Ensure "Also delete files uploaded or created in this chat" checkbox is checked
                const checks = Array.from(dlg.querySelectorAll('input[type="checkbox"], button[role="checkbox"], [role="checkbox"]'));
                for (const chk of checks) {
                  const isChecked = chk.tagName === 'INPUT' ? Boolean(chk.checked) : chk.getAttribute('aria-checked') === 'true';
                  if (!isChecked) {
                    try { chk.click(); } catch (_) {}
                  }
                }

                const confirmBtn = Array.from(dlg.querySelectorAll('button')).find((b) => {
                  if (b.disabled) return false;
                  const t = (b.innerText || b.textContent || '').trim().toLowerCase();
                  return t === 'delete chat' || t === 'delete';
                });
                if (confirmBtn) {
                  confirmBtn.click();
                  return true;
                }
                return false;
              })()
            `).catch(() => false);
          }
          if (deletedOk) {
            await new Promise((r) => setTimeout(r, 900));
          }
        }
      }
    } catch (_) { }

    // 4. Fallback via authenticated backend-api PATCH is_visible: false if UI modal didn't confirm
    if (!deletedOk) {
      await wc.executeJavaScript(`
        (async () => {
          try {
            const sResp = await fetch('https://chatgpt.com/api/auth/session', { credentials: 'include' });
            const sJson = await sResp.json().catch(() => null);
            const tok = sJson?.accessToken || '';
            const headers = { 'Content-Type': 'application/json' };
            if (tok) headers['Authorization'] = 'Bearer ' + tok;
            await fetch('https://chatgpt.com/backend-api/conversation/${convId}', {
              method: 'PATCH',
              credentials: 'include',
              headers,
              body: JSON.stringify({ is_visible: false }),
            });
            return true;
          } catch (_) { return false; }
        })()
      `).catch(() => false);
    }

    // 5. Ensure tab is reset cleanly to a brand-new ChatGPT home (New Chat)
    const afterUrl = wc.getURL() || '';
    if (afterUrl.includes('/c/')) {
      await wc.loadURL('https://chatgpt.com/').catch(() => { });
    }
    tabObj.url = 'https://chatgpt.com/';
    tabObj.memorizedUrl = '';
    tabObj.title = 'ChatGPT';
    emitInsiteTabsState();
    return true;
  };

  // Global semaphore capping concurrent active ChatGPT Insite tabs so parallel profiles/tab-groups/batches never overload RAM/CPU
  const MAX_GLOBAL_INSITE_AI_TABS = 3;
  let activeInsiteAiSlots = 0;
  const insiteAiSlotWaiters = [];
  const acquireGlobalInsiteAiSlot = (isCancelledFn) => {
    if (typeof isCancelledFn === 'function' && isCancelledFn()) return Promise.resolve(false);
    if (activeInsiteAiSlots < MAX_GLOBAL_INSITE_AI_TABS) {
      activeInsiteAiSlots += 1;
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      let settled = false;
      let cancelCheck = null;
      const tryAcquire = () => {
        if (settled) return;
        if (typeof isCancelledFn === 'function' && isCancelledFn()) {
          settled = true;
          if (cancelCheck) clearInterval(cancelCheck);
          const idx = insiteAiSlotWaiters.indexOf(waiter);
          if (idx !== -1) insiteAiSlotWaiters.splice(idx, 1);
          resolve(false);
          return;
        }
        if (activeInsiteAiSlots < MAX_GLOBAL_INSITE_AI_TABS) {
          settled = true;
          if (cancelCheck) clearInterval(cancelCheck);
          activeInsiteAiSlots += 1;
          resolve(true);
        }
      };
      const waiter = { tryAcquire };
      insiteAiSlotWaiters.push(waiter);
      cancelCheck = setInterval(tryAcquire, 300);
    });
  };
  const releaseGlobalInsiteAiSlot = () => {
    activeInsiteAiSlots = Math.max(0, activeInsiteAiSlots - 1);
    while (activeInsiteAiSlots < MAX_GLOBAL_INSITE_AI_TABS && insiteAiSlotWaiters.length > 0) {
      const next = insiteAiSlotWaiters.shift();
      try { next?.tryAcquire?.(); } catch (_) { }
    }
  };

  const runChatGptPromptInInsiteTab = async (
    tabObj,
    { filePaths = [], prompt = '', expectImage = true, runToken, isRunCancelled, timeoutMs = 360000, filenameHint = '', listingCode = '', condoName = '', reuseSessionTabs = true, forceFreshChat = false, autoDeleteChat = false, groupName = '', nodeId = '' }
  ) => {
    const wc = tabObj.view.webContents;
    const isCancelled = () =>
      (typeof isRunCancelled === 'function' ? Boolean(isRunCancelled()) : runToken !== insiteRunToken) ||
      Boolean(tabObj.closed) ||
      wc.isDestroyed();
    const ses = session.fromPartition(tabObj.partition || insiteSession.partition);
    attachInsiteDownloadHandler(ses);
    let attached = false;
    let slotAcquired = false;

    slotAcquired = await acquireGlobalInsiteAiSlot(isCancelled);
    if (!slotAcquired) {
      return { ok: false, cancelled: true, retryable: false, error: 'Stopped by user' };
    }
    setWebContentsActive(wc, true);

    const triggerNativeSiteDownload = async (hintName, targetSrc) => {
      if (!wc || wc.isDestroyed()) return null;
      return new Promise((resolve) => {
        let settled = false;
        const finish = (val) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (pendingInsiteDownloads.get(wc.id)?.resolve === finish) {
            pendingInsiteDownloads.delete(wc.id);
          }
          resolve(val);
        };
        const timer = setTimeout(() => finish(null), 5000);
        pendingInsiteDownloads.set(wc.id, { targetName: hintName, resolve: finish });

        wc.executeJavaScript(`
          (() => {
            const targetSrc = ${JSON.stringify(targetSrc || '')};
            const targetBase = targetSrc ? targetSrc.split('?')[0] : '';
            const matchedImg = Array.from(document.querySelectorAll('img')).find((i) => {
              const s = i.currentSrc || i.src || '';
              return s === targetSrc || (targetBase && s.split('?')[0] === targetBase);
            });
            const hoverTargets = [];
            if (matchedImg) {
              hoverTargets.push(matchedImg);
              let p = matchedImg.parentElement;
              for (let d = 0; d < 6 && p && p !== document.body; d++) {
                hoverTargets.push(p);
                p = p.parentElement;
              }
            }
            hoverTargets.forEach((el) => {
              try {
                el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
                el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
              } catch (_) {}
            });
            const dlSelector = 'button[aria-label*="Download" i], a[download], button[data-testid*="download" i], a[aria-label*="Download" i], button[title*="Download" i], a[title*="Download" i], button[aria-label*="Save" i]';
            const pickVisibleBtn = (root) => {
              if (!root) return null;
              const btns = Array.from(root.querySelectorAll(dlSelector)).filter((el) => {
                if (el.closest('header, nav, aside')) return false;
                const aria = (el.getAttribute('aria-label') || '').toLowerCase();
                if (aria.includes('share') && !aria.includes('download')) return false;
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
              });
              return btns.length > 0 ? btns[btns.length - 1] : null;
            };
            let btn = null;
            if (matchedImg) {
              let container = matchedImg.parentElement;
              for (let d = 0; d < 6 && container && container !== document.body; d++) {
                btn = pickVisibleBtn(container);
                if (btn) break;
                container = container.parentElement;
              }
            }
            if (!btn) {
              btn = pickVisibleBtn(document);
            }
            if (btn) {
              btn.scrollIntoView({ block: 'nearest' });
              btn.click();
              return true;
            }
            return false;
          })()
        `).then((clicked) => {
          if (!clicked) finish(null);
        }).catch(() => finish(null));
      });
    };

    const triggerUrlDownloadFallback = async (hintName, targetUrl) => {
      if (!wc || wc.isDestroyed() || !targetUrl || targetUrl.startsWith('blob:') || targetUrl.startsWith('data:')) return null;
      const absUrl = targetUrl.startsWith('/') ? `https://chatgpt.com${targetUrl}` : targetUrl;
      if (!absUrl.startsWith('http://') && !absUrl.startsWith('https://')) return null;
      return new Promise((resolve) => {
        let settled = false;
        const finish = (val) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (pendingInsiteDownloads.get(wc.id)?.resolve === finish) {
            pendingInsiteDownloads.delete(wc.id);
          }
          resolve(val);
        };
        const timer = setTimeout(() => finish(null), 6500);
        pendingInsiteDownloads.set(wc.id, { targetName: hintName, resolve: finish });
        try {
          wc.downloadURL(absUrl);
        } catch (_) {
          finish(null);
        }
      });
    };

    // Secondary download process strictly for ChatGPT Code-Interpreter / Canvas image file outputs (e.g. *.png card or right-side preview drawer)
    const triggerArtifactImageDownload = async (hintName, artifactFile) => {
      if (!wc || wc.isDestroyed()) return null;
      const logArtifactDebug = (msg) => {
        try {
          const outDir = path.join(os.homedir(), '.bolthaven-insite-outputs');
          fs.mkdirSync(outDir, { recursive: true });
          fs.appendFileSync(path.join(outDir, 'artifact-debug.log'), `[${new Date().toISOString()}] ${msg}\n`);
        } catch (_) {}
      };
      return new Promise((resolve) => {
        let settled = false;
        const finish = (val) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (pendingInsiteDownloads.get(wc.id)?.resolve === finish) {
            pendingInsiteDownloads.delete(wc.id);
          }
          logArtifactDebug(`finish ok=${Boolean(val?.ok)} path=${val?.localPath || ''}`);
          resolve(val);
        };
        const timer = setTimeout(() => {
          logArtifactDebug('timeout waiting for will-download');
          finish(null);
        }, 20000);
        pendingInsiteDownloads.set(wc.id, { targetName: hintName, resolve: finish });

        const ensureFocusEmulation = async () => {
          try {
            if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
            await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => { });
            await wc.debugger.sendCommand('Page.setWebLifecycleState', { state: 'active' }).catch(() => { });
          } catch (_) {}
        };

        const sendTrustedHover = async (x, y) => {
          const rx = Math.round(x);
          const ry = Math.round(y);
          try { wc.sendInputEvent({ type: 'mouseMove', x: rx, y: ry }); } catch (_) {}
          try {
            if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
            await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
              type: 'mouseMoved',
              x: rx,
              y: ry,
              button: 'none',
              pointerType: 'mouse',
            }).catch(() => { });
          } catch (_) {}
        };

        const sendTrustedClick = async (x, y) => {
          const rx = Math.round(x);
          const ry = Math.round(y);
          await sendTrustedHover(rx, ry);
          await new Promise((r) => setTimeout(r, 90));
          try {
            if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
            await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
              type: 'mousePressed',
              x: rx,
              y: ry,
              button: 'left',
              clickCount: 1,
              pointerType: 'mouse',
            });
            await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
              type: 'mouseReleased',
              x: rx,
              y: ry,
              button: 'left',
              clickCount: 1,
              pointerType: 'mouse',
            });
            return true;
          } catch (e) {
            logArtifactDebug(`sendTrustedClick err: ${e?.message || e}`);
            return false;
          }
        };

        const checkRightPaneAndDownload = async () => {
          if (settled || wc.isDestroyed()) return true;
          const paneState = await wc.executeJavaScript(`
            (() => {
              const allRightBtns = Array.from(document.querySelectorAll('button, a')).filter((el) => {
                const r = el.getBoundingClientRect();
                if (r.width < 20 || r.height < 20 || r.width > 64 || r.height > 64) return false;
                if (r.top < 0 || r.top > 135 || r.left < window.innerWidth * 0.42) return false;
                if (el.closest('nav')) return false;
                const aria = (el.getAttribute('aria-label') || el.getAttribute('title') || '').toLowerCase();
                if (aria.includes('close') || aria.includes('more') || aria.includes('expand') || aria.includes('setting') || aria.includes('share') || aria.includes('copy') || aria.includes('edit')) return false;
                return true;
              });
              const explicit = allRightBtns.find((el) => {
                const a = (el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('data-testid') || '').toLowerCase();
                return a.includes('download') || a.includes('save') || el.hasAttribute('download');
              });
              if (explicit) {
                const r = explicit.getBoundingClientRect();
                return { exact: { x: r.left + r.width / 2, y: r.top + r.height / 2 }, probe: [] };
              }
              return {
                exact: null,
                probe: allRightBtns.map((el) => {
                  const r = el.getBoundingClientRect();
                  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
                }),
              };
            })()
          `).catch(() => ({ exact: null, probe: [] }));

          if (paneState?.exact) {
            logArtifactDebug(`right-pane explicit Download at (${Math.round(paneState.exact.x)}, ${Math.round(paneState.exact.y)})`);
            await sendTrustedClick(paneState.exact.x, paneState.exact.y);
            return true;
          }
          for (const pt of (paneState?.probe || [])) {
            if (settled || wc.isDestroyed()) return true;
            await sendTrustedHover(pt.x, pt.y);
            await new Promise((r) => setTimeout(r, 100));
            const matchedTip = await wc.executeJavaScript(`
              (() => {
                const tip = Array.from(document.querySelectorAll('[role="tooltip"], [data-radix-popper-content-wrapper], div, span')).find((t) => {
                  const tr = t.getBoundingClientRect();
                  if (tr.width <= 0 || tr.height <= 0 || tr.top > 180 || tr.left < window.innerWidth * 0.4) return false;
                  const txt = (t.innerText || '').trim().toLowerCase();
                  return txt === 'download' || txt === 'save image';
                });
                return Boolean(tip);
              })()
            `).catch(() => false);
            if (matchedTip) {
              logArtifactDebug(`right-pane tooltip Download at (${Math.round(pt.x)}, ${Math.round(pt.y)})`);
              await sendTrustedClick(pt.x, pt.y);
              return true;
            }
          }
          return false;
        };

        (async () => {
          try {
            await ensureFocusEmulation();
            logArtifactDebug(`start hint=${hintName} artifact=${JSON.stringify(artifactFile || {})}`);

            // 1. If right-side preview drawer is already open, click its Download button directly
            if (await checkRightPaneAndDownload()) return;

            // 2. Scroll the file box cleanly into viewport center, wait for scroll settle, and read exact coordinates
            const artifactName = artifactFile?.fileName || '';
            await wc.executeJavaScript(`
              (() => {
                const artifactName = ${JSON.stringify(artifactName)};
                const imgFileRe = /[^\\s\\/\\\\]+\\.(?:png|jpe?g|webp)(?:$|[^a-z0-9_])/i;
                const matchImgName = (el) => {
                  const raw = (el.innerText || el.textContent || el.getAttribute('aria-label') || '').trim();
                  const spaced = raw.replace(/\\s+/g, ' ').trim();
                  const unwrapped = raw.replace(/[\\r\\n]+/g, '').trim();
                  if (!spaced || spaced.length > 260) return '';
                  if (artifactName && (spaced.includes(artifactName) || unwrapped.includes(artifactName))) return artifactName;
                  const m = spaced.match(imgFileRe) || unwrapped.match(imgFileRe);
                  return m ? m[0].replace(/[^a-z0-9._-]+$/i, '') : '';
                };
                const cards = Array.from(document.querySelectorAll('div, a, button, [role="button"]')).filter((el) => {
                  if (el.closest('header, nav, aside, pre, code')) return false;
                  const r = el.getBoundingClientRect();
                  if (r.width < 150 || r.height < 32 || r.height > 125) return false;
                  if (!el.querySelector('svg')) return false;
                  return Boolean(matchImgName(el));
                });
                const card = cards.length > 0 ? cards[cards.length - 1] : null;
                if (card) card.scrollIntoView({ block: 'center', behavior: 'instant' });
              })()
            `).catch(() => { });
            await new Promise((r) => setTimeout(r, 220));

            const cardBox = await wc.executeJavaScript(`
              (() => {
                const artifactName = ${JSON.stringify(artifactName)};
                const imgFileRe = /[^\\s\\/\\\\]+\\.(?:png|jpe?g|webp)(?:$|[^a-z0-9_])/i;
                const matchImgName = (el) => {
                  const raw = (el.innerText || el.textContent || el.getAttribute('aria-label') || '').trim();
                  const spaced = raw.replace(/\\s+/g, ' ').trim();
                  const unwrapped = raw.replace(/[\\r\\n]+/g, '').trim();
                  if (!spaced || spaced.length > 260) return '';
                  if (artifactName && (spaced.includes(artifactName) || unwrapped.includes(artifactName))) return artifactName;
                  const m = spaced.match(imgFileRe) || unwrapped.match(imgFileRe);
                  return m ? m[0].replace(/[^a-z0-9._-]+$/i, '') : '';
                };
                const cards = Array.from(document.querySelectorAll('div, a, button, [role="button"]')).filter((el) => {
                  if (el.closest('header, nav, aside, pre, code')) return false;
                  const r = el.getBoundingClientRect();
                  if (r.width < 150 || r.height < 32 || r.height > 125) return false;
                  if (!el.querySelector('svg')) return false;
                  return Boolean(matchImgName(el));
                });
                const card = cards.length > 0 ? cards[cards.length - 1] : null;
                if (card) {
                  let searchRoot = card;
                  if (card.parentElement && card.parentElement.getBoundingClientRect().height <= 135) searchRoot = card.parentElement;
                  if (searchRoot.parentElement && searchRoot.parentElement.getBoundingClientRect().height <= 135 && searchRoot.parentElement.getBoundingClientRect().width >= searchRoot.getBoundingClientRect().width) {
                    searchRoot = searchRoot.parentElement;
                  }
                  const r = searchRoot.getBoundingClientRect();
                  return {
                    found: true,
                    kind: 'card',
                    w: Math.round(r.width),
                    h: Math.round(r.height),
                    cx: r.left + r.width * 0.4,
                    midX: r.left + r.width * 0.72,
                    cy: r.top + r.height / 2,
                    rightX: Math.max(r.left + 20, r.right - 26),
                    rightY: r.top + r.height / 2,
                  };
                }
                const links = Array.from(document.querySelectorAll('a, button, [role="button"]')).filter((el) => {
                  if (el.closest('header, nav, aside, pre, code')) return false;
                  const r = el.getBoundingClientRect();
                  if (r.width <= 0 || r.height <= 0) return false;
                  return Boolean(matchImgName(el));
                });
                if (links.length > 0) {
                  const lc = links[links.length - 1];
                  lc.scrollIntoView({ block: 'center', behavior: 'instant' });
                  const r = lc.getBoundingClientRect();
                  return { found: true, kind: 'link', w: Math.round(r.width), h: Math.round(r.height), cx: r.left + r.width / 2, midX: r.left + r.width / 2, cy: r.top + r.height / 2, rightX: r.left + r.width / 2, rightY: r.top + r.height / 2 };
                }
                return null;
              })()
            `).catch(() => null);

            logArtifactDebug(`cardBox=${JSON.stringify(cardBox)}`);
            if (!cardBox?.found) {
              finish(null);
              return;
            }

            // 3. Sweep real Chromium mouse + synthetic hover across the box so CSS :hover / group-hover reveals [↓] on the right
            await wc.executeJavaScript(`
              (() => {
                const el = document.elementFromPoint(${Math.round(cardBox.cx)}, ${Math.round(cardBox.cy)});
                let p = el;
                for (let d = 0; d < 4 && p && p !== document.body; d++) {
                  try {
                    p.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
                    p.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
                    p.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
                    p.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
                  } catch (_) {}
                  p = p.parentElement;
                }
              })()
            `).catch(() => { });
            await sendTrustedHover(cardBox.cx, cardBox.cy);
            await new Promise((r) => setTimeout(r, 140));
            await sendTrustedHover(cardBox.midX, cardBox.cy);
            await new Promise((r) => setTimeout(r, 140));
            await sendTrustedHover(cardBox.rightX, cardBox.rightY);
            await new Promise((r) => setTimeout(r, 240));

            // 4. Locate the revealed [↓] download button OR right-side <svg> icon inside that hovered box row
            const revealedBtn = await wc.executeJavaScript(`
              (() => {
                const artifactName = ${JSON.stringify(artifactName)};
                const imgFileRe = /[^\\s\\/\\\\]+\\.(?:png|jpe?g|webp)(?:$|[^a-z0-9_])/i;
                const dlSelector = 'button[aria-label*="Download" i], a[download], button[data-testid*="download" i], a[aria-label*="Download" i], button[title*="Download" i], a[title*="Download" i], button[aria-label*="Save" i]';
                const matchImgName = (el) => {
                  const raw = (el.innerText || el.textContent || el.getAttribute('aria-label') || '').trim();
                  const spaced = raw.replace(/\\s+/g, ' ').trim();
                  const unwrapped = raw.replace(/[\\r\\n]+/g, '').trim();
                  if (!spaced || spaced.length > 260) return '';
                  if (artifactName && (spaced.includes(artifactName) || unwrapped.includes(artifactName))) return artifactName;
                  const m = spaced.match(imgFileRe) || unwrapped.match(imgFileRe);
                  return m ? m[0].replace(/[^a-z0-9._-]+$/i, '') : '';
                };
                const cards = Array.from(document.querySelectorAll('div, a, button, [role="button"]')).filter((el) => {
                  if (el.closest('header, nav, aside, pre, code')) return false;
                  const r = el.getBoundingClientRect();
                  if (r.width < 150 || r.height < 32 || r.height > 125) return false;
                  if (!el.querySelector('svg')) return false;
                  return Boolean(matchImgName(el));
                });
                const card = cards.length > 0 ? cards[cards.length - 1] : null;
                if (!card) return null;
                let searchRoot = card;
                if (card.parentElement && card.parentElement.getBoundingClientRect().height <= 135) searchRoot = card.parentElement;
                if (searchRoot.parentElement && searchRoot.parentElement.getBoundingClientRect().height <= 135 && searchRoot.parentElement.getBoundingClientRect().width >= searchRoot.getBoundingClientRect().width) {
                  searchRoot = searchRoot.parentElement;
                }
                const rowRect = searchRoot.getBoundingClientRect();
                const explicit = searchRoot.querySelector(dlSelector) || card.querySelector(dlSelector);
                if (explicit) {
                  const tr = explicit.getBoundingClientRect();
                  if (tr.width > 0 && tr.height > 0) return { x: tr.left + tr.width / 2, y: tr.top + tr.height / 2, source: 'explicit' };
                }
                const rightAction = Array.from(searchRoot.querySelectorAll('button, a, [role="button"], span, div')).filter((el) => {
                  if (el === searchRoot || el === card) return false;
                  const r = el.getBoundingClientRect();
                  if (r.width < 14 || r.height < 14 || r.width > 72 || r.height > 72) return false;
                  if (!el.querySelector('svg')) return false;
                  return r.left >= rowRect.left + rowRect.width * 0.6 && r.top >= rowRect.top - 12 && r.bottom <= rowRect.bottom + 12;
                }).pop();
                if (rightAction) {
                  const tr = rightAction.getBoundingClientRect();
                  return { x: tr.left + tr.width / 2, y: tr.top + tr.height / 2, source: 'rightAction:' + rightAction.tagName };
                }
                const rightSvg = Array.from(searchRoot.querySelectorAll('svg')).filter((svg) => {
                  const r = svg.getBoundingClientRect();
                  return r.width >= 10 && r.height >= 10 && r.width <= 48 && r.left >= rowRect.left + rowRect.width * 0.6;
                }).pop();
                if (rightSvg) {
                  const clickTarget = rightSvg.closest('button, a, [role="button"]') || rightSvg.parentElement || rightSvg;
                  const tr = clickTarget.getBoundingClientRect();
                  if (tr.width > 0 && tr.height > 0) return { x: tr.left + tr.width / 2, y: tr.top + tr.height / 2, source: 'rightSvg:' + clickTarget.tagName };
                }
                return null;
              })()
            `).catch(() => null);

            logArtifactDebug(`revealedBtn=${JSON.stringify(revealedBtn)}`);
            if (revealedBtn) {
              const ok = await sendTrustedClick(revealedBtn.x, revealedBtn.y);
              await new Promise((r) => setTimeout(r, 450));
              if (!settled && (!ok || !wc.isDestroyed())) {
                await wc.executeJavaScript(`
                  (() => {
                    const el = document.elementFromPoint(${Math.round(revealedBtn.x)}, ${Math.round(revealedBtn.y)});
                    const btn = el?.closest('button, a, [role="button"]') || el;
                    if (btn && typeof btn.click === 'function') btn.click();
                  })()
                `).catch(() => { });
              }
            } else {
              logArtifactDebug(`fallback click rightX=${Math.round(cardBox.rightX)} rightY=${Math.round(cardBox.rightY)}`);
              await sendTrustedClick(cardBox.rightX, cardBox.rightY);
            }

            // 5. Wait cleanly across 3 checkpoints; if clicking opened the right-side preview drawer, click its top-right [↓] button
            for (const waitMs of [950, 1200, 1600]) {
              await new Promise((r) => setTimeout(r, waitMs));
              if (settled || wc.isDestroyed()) return;
              if (await checkRightPaneAndDownload()) return;
            }
          } catch (e) {
            logArtifactDebug(`error: ${e?.message || e}`);
            finish(null);
          }
        })();
      });
    };

    const saveResultImage = async (imgSrc, explicitName, explicitListing, artifactFile) => {
      const cleanName = String(explicitName || filenameHint || `insite_${Date.now()}.png`).replace(/[\/\\]/g, '_');
      let dataUrl = '';
      let localPath = '';

      // 1. Prefer direct ChatGPT native Download button inside this Insite site session (full PNG resolution)
      //    Or use secondary artifact download process if output came as a file card / side preview drawer
      const dlRes = artifactFile
        ? await triggerArtifactImageDownload(cleanName, artifactFile).catch(() => null)
        : await triggerNativeSiteDownload(cleanName, imgSrc).catch(() => null);
      if (dlRes?.ok && dlRes.localPath && fs.existsSync(dlRes.localPath)) {
        try {
          const buf = fs.readFileSync(dlRes.localPath);
          if (buf.length > 500) {
            localPath = dlRes.localPath;
            const ext = cleanName.toLowerCase().endsWith('.jpg') || cleanName.toLowerCase().endsWith('.jpeg') ? 'image/jpeg' : cleanName.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/png';
            dataUrl = `data:${ext};base64,${buf.toString('base64')}`;
          }
        } catch (_) { }
      }

      // If artifact click opened the side preview drawer without triggering will-download, read its rendered <img> src
      if (artifactFile && !dataUrl && (!imgSrc || imgSrc.startsWith('sandbox:'))) {
        imgSrc = await wc.executeJavaScript(`
          (() => {
            const imgs = Array.from(document.querySelectorAll('img')).filter((img) => {
              if (!img.complete) return false;
              const r = img.getBoundingClientRect();
              if (r.width < 120 || r.height < 120 || r.left < window.innerWidth * 0.42) return false;
              const s = (img.currentSrc || img.src || '').toLowerCase();
              return s && !s.includes('avatar') && !s.includes('profile') && !s.includes('icon') && !s.includes('emoji') && !s.includes('logo');
            });
            return imgs.length > 0 ? (imgs[imgs.length - 1].currentSrc || imgs[imgs.length - 1].src || '') : '';
          })()
        `).catch(() => '');
      }

      // 2. Fallback: in-page authenticated fetch (supports blob:, relative /backend-api/estuary/..., and CDN URLs with cookies)
      if (!dataUrl && imgSrc) {
        if (imgSrc.startsWith('data:')) {
          dataUrl = imgSrc;
        } else {
          dataUrl = await wc.executeJavaScript(`
            (async () => {
              const src = ${JSON.stringify(imgSrc)};
              try {
                const r = await fetch(src, { credentials: 'include' });
                if (r.ok) {
                  const blob = await r.blob();
                  if (blob && blob.size > 500) {
                    return await new Promise((res) => {
                      const fr = new FileReader();
                      fr.onloadend = () => res(typeof fr.result === 'string' ? fr.result : '');
                      fr.onerror = () => res('');
                      fr.readAsDataURL(blob);
                    });
                  }
                }
              } catch (_) {}
              return '';
            })()
          `).catch(() => '');
        }
      }

      // 3. Fallback: Electron partition session.fetch
      if (!dataUrl && imgSrc && !imgSrc.startsWith('blob:')) {
        try {
          const absUrl = imgSrc.startsWith('/') ? `https://chatgpt.com${imgSrc}` : imgSrc;
          const resp = await ses.fetch(absUrl, { signal: AbortSignal.timeout(20000) });
          if (resp.ok) {
            const buf = Buffer.from(await resp.arrayBuffer());
            if (buf.length > 500) {
              const ct = (resp.headers.get('content-type') || 'image/png').toLowerCase();
              dataUrl = `data:${ct.split(';')[0]};base64,${buf.toString('base64')}`;
            }
          }
        } catch (_) { }
      }

      // 3.5 Fallback: Electron WebContents.downloadURL using live authenticated session + will-download handler
      if (!dataUrl && imgSrc && !imgSrc.startsWith('blob:')) {
        const directDl = await triggerUrlDownloadFallback(cleanName, imgSrc).catch(() => null);
        if (directDl?.ok && directDl.localPath && fs.existsSync(directDl.localPath)) {
          try {
            const buf = fs.readFileSync(directDl.localPath);
            if (buf.length > 500) {
              localPath = directDl.localPath;
              const ext = cleanName.toLowerCase().endsWith('.jpg') || cleanName.toLowerCase().endsWith('.jpeg') ? 'image/jpeg' : cleanName.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/png';
              dataUrl = `data:${ext};base64,${buf.toString('base64')}`;
            }
          } catch (_) { }
        }
      }

      // 4. Fallback: render from live <img> element (plus right-pane preview <img> / <canvas> for artifact outputs)
      if (!dataUrl && (imgSrc || artifactFile)) {
        dataUrl = await wc.executeJavaScript(`
          (async () => {
            const src = ${JSON.stringify(imgSrc || '')};
            let img = src ? Array.from(document.querySelectorAll('img')).find((i) => i.src === src || i.currentSrc === src) : null;
            if (!img && ${Boolean(artifactFile)}) {
              const rightImgs = Array.from(document.querySelectorAll('img')).filter((i) => {
                if (!i.complete || !i.naturalWidth) return false;
                const r = i.getBoundingClientRect();
                const s = (i.currentSrc || i.src || '').toLowerCase();
                return r.width >= 120 && r.height >= 120 && r.left >= window.innerWidth * 0.42 && !s.includes('avatar') && !s.includes('icon');
              });
              if (rightImgs.length > 0) img = rightImgs[rightImgs.length - 1];
            }
            if (img && img.naturalWidth) {
              try {
                const c = document.createElement('canvas');
                c.width = img.naturalWidth;
                c.height = img.naturalHeight;
                c.getContext('2d').drawImage(img, 0, 0);
                return c.toDataURL('image/png');
              } catch (_) {}
            }
            if (${Boolean(artifactFile)}) {
              const canvases = Array.from(document.querySelectorAll('canvas')).filter((cv) => {
                const r = cv.getBoundingClientRect();
                return r.width >= 120 && r.height >= 120 && r.left >= window.innerWidth * 0.42 && cv.width >= 120 && cv.height >= 120;
              });
              if (canvases.length > 0) {
                try {
                  return canvases[canvases.length - 1].toDataURL('image/png');
                } catch (_) {}
              }
            }
            return '';
          })()
        `).catch(() => '');
      }

      if (!dataUrl) return { dataUrl: '', savedUrl: imgSrc || '', localPath: '', filename: cleanName };

      const outDir = path.join(os.homedir(), '.bolthaven-insite-outputs');
      try { fs.mkdirSync(outDir, { recursive: true }); } catch (_) { }
      if (!localPath) {
        const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
        localPath = path.join(outDir, cleanName);
        if (m) {
          fs.writeFileSync(localPath, Buffer.from(m[2], 'base64'));
        }
      }

      // Persist directly into companion storage & ~/Downloads so enhanced/hero loaders pick it up cleanly
      let companionUrl = '';
      let savedFilename = cleanName;
      try {
        const compResp = await fetch('http://127.0.0.1:9224/save-generated-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: dataUrl,
            filename: cleanName,
            listingCode: explicitListing || listingCode || '',
            condo_name: condoName || '',
            node_id: nodeId || '',
            group_name: groupName || '',
          }),
          signal: AbortSignal.timeout(15000),
        });
        const compJson = await compResp.json().catch(() => null);
        if (compJson?.url) companionUrl = compJson.url;
        else if (compJson?.file_url) companionUrl = compJson.file_url;
        if (compJson?.filename) savedFilename = compJson.filename;
      } catch (_) { }

      return { dataUrl, savedUrl: companionUrl || dataUrl, localPath, filename: savedFilename };
    };

    try {
      tabObj.status = 'running';
      emitInsiteTabsState();

      const memorizedThread = !autoDeleteChat && !forceFreshChat && reuseSessionTabs ? (tabObj.memorizedUrl || tabObj.url || '') : '';
      const useExistingThread = Boolean(memorizedThread && memorizedThread.includes('/c/'));
      const startTargetUrl = useExistingThread ? memorizedThread : 'https://chatgpt.com/';
      const currentLiveUrl = wc.getURL() || '';
      const alreadyOnTarget = useExistingThread
        ? currentLiveUrl.includes(startTargetUrl.split('?')[0].replace(/^https?:\/\//, ''))
        : false;

      if (!alreadyOnTarget) {
        await wc.loadURL(startTargetUrl).catch(() => { });
        const loadStart = Date.now();
        while (wc.isLoading() && Date.now() - loadStart < 15000) {
          if (isCancelled()) return { ok: false, cancelled: true };
          await new Promise((r) => setTimeout(r, 200));
        }
      }

      let composerReady = false;
      let clickedNewChatReset = false;
      const compStart = Date.now();
      while (Date.now() - compStart < 18000) {
        if (isCancelled()) return { ok: false, cancelled: true };
        const state = await wc.executeJavaScript(`
          (() => {
            const path = location.pathname || '/';
            const turns = document.querySelectorAll('[data-message-author-role], [data-turn], article[data-testid*="conversation-turn"]').length;
            const ed =
              document.querySelector('#prompt-textarea') ||
              document.querySelector('div[contenteditable="true"][id="prompt-textarea"]') ||
              document.querySelector('textarea[name="prompt-textarea"]') ||
              document.querySelector('form div[contenteditable="true"]');
            const bodyTxt = document.body?.innerText || '';
            const hasAccountErr = bodyTxt.includes('Your account changed');
            const wasStoppedErr = bodyTxt.includes('You stopped') && Array.from(document.querySelectorAll('button')).some((b) => (b.innerText || '').trim() === 'Resume');
            const notFoundErr = bodyTxt.includes('Unable to load conversation') || bodyTxt.includes("Conversation not found");
            const newBtn = document.querySelector('[data-testid="create-new-chat-button"], a[href="/"]');
            return {
              path,
              turns,
              hasEd: Boolean(ed),
              hasAccountErr,
              wasStoppedErr,
              notFoundErr,
              hasNewBtn: Boolean(newBtn),
            };
          })()
        `).catch(() => null);

        if (state) {
          if (state.notFoundErr || state.hasAccountErr || (forceFreshChat && state.wasStoppedErr)) {
            if (!clickedNewChatReset) {
              clickedNewChatReset = true;
              await wc.loadURL('https://chatgpt.com/').catch(() => { });
              await new Promise((r) => setTimeout(r, 700));
              continue;
            }
          }
          if (useExistingThread) {
            const historyReady = !state.path.startsWith('/c/') || state.path.includes('local-chatgpt') || state.turns > 0 || (Date.now() - compStart > 3500);
            if (state.hasEd && !state.hasAccountErr && !state.notFoundErr && !state.wasStoppedErr && historyReady) {
              composerReady = true;
              break;
            }
            if (!clickedNewChatReset && state.wasStoppedErr) {
              clickedNewChatReset = true;
              await wc.loadURL('https://chatgpt.com/').catch(() => { });
              await new Promise((r) => setTimeout(r, 700));
              continue;
            }
          } else {
            if (state.hasEd && state.turns === 0 && !state.hasAccountErr && (state.path === '/' || state.path === '')) {
              composerReady = true;
              break;
            }
            if (!clickedNewChatReset && (state.turns > 0 || state.hasAccountErr || state.path.startsWith('/c/'))) {
              clickedNewChatReset = true;
              await wc.executeJavaScript(`
                (() => {
                  const b = document.querySelector('[data-testid="create-new-chat-button"], a[href="/"]');
                  if (b) b.click();
                })()
              `).catch(() => { });
              await new Promise((r) => setTimeout(r, 700));
              await wc.loadURL('https://chatgpt.com/').catch(() => { });
            } else if (state.hasEd && Date.now() - compStart > 4500 && !state.hasAccountErr) {
              composerReady = true;
              break;
            }
          }
        }
        await new Promise((r) => setTimeout(r, 350));
      }

      if (!composerReady) {
        tabObj.status = 'error';
        emitInsiteTabsState();
        return { ok: false, retryable: true, error: 'ChatGPT composer not ready (check login or Sync Cookies inside Insite tab)' };
      }

      if (!wc || wc.isDestroyed()) {
        tabObj.status = 'error';
        emitInsiteTabsState();
        return { ok: false, retryable: false, error: 'Insite tab was closed' };
      }
      if (!wc.debugger.isAttached()) {
        wc.debugger.attach('1.3');
        attached = true;
      }

      const validFiles = (Array.isArray(filePaths) ? filePaths : []).filter((p) => p && fs.existsSync(p));
      const sentTurnToken = `bh_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const preRunToken = `pre_${sentTurnToken}`;

      // Parallel per-tab setup & Send across all Insite worker tabs (every tab has its own isolated WebContentsView & CDP debugger).
      // Only brief CDP keyboard/focus fallbacks use withInsiteSetupLock so all tabs attach, prompt & submit simultaneously!
      const performSetupAndSend = async () => {
        if (isCancelled()) return { ok: false, cancelled: true };

        // 0a. If this tab still has a leftover active generation (Stop button visible from a prior aborted run), cancel it cleanly first
        const hadActiveStop = await wc.executeJavaScript(`
          (() => {
            const stopBtns = Array.from(document.querySelectorAll('button[data-testid="stop-button"], button[aria-label="Stop"], button[aria-label*="Stop streaming" i], button[aria-label*="Stop generating" i]'))
              .filter((b) => {
                const r = b.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && !b.disabled;
              });
            if (stopBtns.length > 0) {
              stopBtns[stopBtns.length - 1].click();
              return true;
            }
            return false;
          })()
        `).catch(() => false);
        if (hadActiveStop) {
          console.log(`[INSITE TAB] Cancelled leftover active generation on tab before attaching ${filenameHint || 'prompt'}`);
          const stopWaitStart = Date.now();
          while (Date.now() - stopWaitStart < 4500) {
            await new Promise((r) => setTimeout(r, 300));
            const stillStopping = await wc.executeJavaScript(`
              Array.from(document.querySelectorAll('button[data-testid="stop-button"], button[aria-label="Stop"], button[aria-label*="Stop streaming" i], button[aria-label*="Stop generating" i]'))
                .some((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
            `).catch(() => false);
            if (!stillStopping) break;
          }
        }

        // 0. Clean ALL residual attachments, file inputs, & prompt text BEFORE attaching (loop until composer has 0 attachments)
        const pruneComposerAttachments = async (maxKeep = 0) => {
          for (let cleanPass = 0; cleanPass < 6; cleanPass++) {
            const remCount = await wc.executeJavaScript(`
              (() => {
                const maxKeep = ${Number(maxKeep) || 0};
                if (maxKeep === 0) {
                  document.querySelectorAll('input[type="file"]').forEach((fi) => {
                    try {
                      fi.value = '';
                      if (fi._valueTracker) fi._valueTracker.setValue('');
                      fi.dispatchEvent(new Event('change', { bubbles: true }));
                    } catch (_) {}
                  });
                }
                const form = document.querySelector('form') || document.body;
                const getComposerCount = () => {
                  const rem = form.querySelectorAll('button[aria-label*="Remove" i], button[aria-label*="Delete" i]').length;
                  const imgs = Array.from(form.querySelectorAll('img')).filter((i) => !i.closest('button[aria-label*="avatar"]')).length;
                  const chips = form.querySelectorAll('[data-testid*="attachment" i], [data-testid*="file" i]').length;
                  return Math.max(rem, imgs, chips);
                };
                const curCount = getComposerCount();
                if (curCount > maxKeep) {
                  const tiles = Array.from(form.querySelectorAll('[data-testid*="attachment" i], [data-testid*="file" i], div[class*="relative"]')).filter((el) =>
                    Boolean(el.querySelector('img, canvas')) && !el.closest('header, nav')
                  );
                  tiles.forEach((t) => {
                    try {
                      t.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
                      t.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
                    } catch (_) {}
                  });
                  const isSafeAction = (b) => {
                    const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                    const tid = (b.getAttribute('data-testid') || '').toLowerCase();
                    const txt = (b.innerText || '').trim().toLowerCase();
                    if (b.getAttribute('aria-haspopup') || txt.includes('instant') || txt.includes('model')) return true;
                    return (
                      aria.includes('send') || aria.includes('attach') || aria.includes('plus') ||
                      aria.includes('add') || aria.includes('mic') || aria.includes('voice') ||
                      aria.includes('speech') || aria.includes('stop') || aria.includes('model') ||
                      tid.includes('send') || tid.includes('plus') || tid.includes('composer-submit')
                    );
                  };
                  const explicitRem = Array.from(form.querySelectorAll('button[aria-label*="Remove" i], button[aria-label*="Delete" i], button[aria-label*="Close" i], button[aria-label*="Clear" i]'))
                    .filter((b) => !isSafeAction(b));
                  const tileBtns = [];
                  for (const t of tiles) {
                    const btns = Array.from(t.querySelectorAll('button, [role="button"]')).filter((b) => {
                      if (isSafeAction(b)) return false;
                      const r = b.getBoundingClientRect();
                      return r.width <= 40 && r.height <= 40;
                    });
                    for (const b of btns) {
                      if (!explicitRem.includes(b) && !tileBtns.includes(b)) tileBtns.push(b);
                    }
                  }
                  const allRem = [...explicitRem, ...tileBtns];
                  const toClick = maxKeep === 0 ? allRem.length : Math.max(1, curCount - maxKeep);
                  for (let i = allRem.length - 1; i >= Math.max(0, allRem.length - toClick); i--) {
                    try { allRem[i].click(); } catch (_) {}
                  }
                }
                if (maxKeep === 0) {
                  const ed = document.querySelector('#prompt-textarea') || document.querySelector('div[contenteditable="true"][id="prompt-textarea"]') || document.querySelector('form div[contenteditable="true"]') || document.querySelector('textarea');
                  if (ed) {
                    ed.focus();
                    if (ed.tagName === 'TEXTAREA') {
                      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
                      if (setter) setter.call(ed, '');
                      else ed.value = '';
                    } else {
                      try {
                        document.execCommand('selectAll', false, null);
                        document.execCommand('delete', false, null);
                      } catch (_) {}
                      if ((ed.innerText || '').trim().length > 0) {
                        ed.innerHTML = '<p><br></p>';
                      }
                    }
                    ed.dispatchEvent(new Event('input', { bubbles: true }));
                    ed.dispatchEvent(new Event('change', { bubbles: true }));
                  }
                }
                return getComposerCount();
              })()
            `).catch(() => 0);
            if (remCount <= maxKeep) break;
            await new Promise((r) => setTimeout(r, 220));
          }
        };
        await pruneComposerAttachments(0);
        await new Promise((r) => setTimeout(r, 120));

        // Capture baseline counts & URLs right before attach/send
        const baseline = await wc.executeJavaScript(`
          (() => {
            const preTok = ${JSON.stringify(preRunToken)};
            document.querySelectorAll('article, [data-message-author-role], [data-turn], img, button, [data-testid*="generated-image"], [data-testid*="conversation-turn"]').forEach((el) => {
              try { el.setAttribute('data-bh-pre-run', preTok); } catch (_) {}
            });
            const userTurns = document.querySelectorAll('[data-message-author-role="user"], [data-turn="user"], [data-testid*="user-message"]').length;
            const assistantTurns = Array.from(document.querySelectorAll('[data-message-author-role="assistant"], [data-turn="assistant"], article[data-testid*="conversation-turn"]'))
              .filter((t) => {
                const role = t.getAttribute('data-message-author-role') || t.getAttribute('data-turn') || '';
                return role !== 'user' && !t.querySelector('[data-message-author-role="user"], [data-turn="user"]');
              }).length;
            const preUrls = Array.from(document.querySelectorAll('img')).map((i) => i.currentSrc || i.src || '').filter(Boolean);
            return { userTurns, assistantTurns, preUrls };
          })()
        `).catch((err) => {
          console.warn('[INSITE BASELINE ERR]', err?.message || err);
          return { userTurns: 0, assistantTurns: 0, preUrls: [] };
        });

        // 1. Attach ALL files reliably via this tab's CDP DOM.setFileInputFiles (batch + sequential fallback matching Extension)
        if (validFiles.length > 0) {
          const resolveComposerFileInputNode = async () => {
            await wc.executeJavaScript(`
              (() => {
                document.querySelectorAll('input[type="file"]').forEach((fi) => {
                  try {
                    fi.multiple = true;
                    fi.value = '';
                    if (fi._valueTracker) fi._valueTracker.setValue('');
                  } catch (_) {}
                });
              })()
            `).catch(() => { });
            let fileCount = await wc.executeJavaScript(`document.querySelectorAll('input[type="file"]').length`).catch(() => 0);
            if (!fileCount) {
              await wc.executeJavaScript(`
                (() => {
                  const btn = document.querySelector('button[data-testid="composer-plus-btn"], button[aria-label*="Add files" i], button[aria-label*="Attach" i], button[aria-label*="Upload" i]');
                  if (btn) btn.click();
                })()
              `).catch(() => { });
              await new Promise((r) => setTimeout(r, 450));
              await wc.executeJavaScript(`
                (() => {
                  document.querySelectorAll('input[type="file"]').forEach((fi) => {
                    try { fi.multiple = true; } catch (_) {}
                  });
                })()
              `).catch(() => { });
            }
            const doc = await wc.debugger.sendCommand('DOM.getDocument', { depth: -1 });
            const formInputs = await wc.debugger.sendCommand('DOM.querySelectorAll', { nodeId: doc.root.nodeId, selector: 'form input[type="file"]' }).catch(() => ({ nodeIds: [] }));
            const allInputs = (Array.isArray(formInputs?.nodeIds) && formInputs.nodeIds.length > 0)
              ? formInputs
              : await wc.debugger.sendCommand('DOM.querySelectorAll', { nodeId: doc.root.nodeId, selector: 'input[type="file"]' }).catch(() => ({ nodeIds: [] }));
            const nodeIds = Array.isArray(allInputs?.nodeIds) ? allInputs.nodeIds : [];
            if (nodeIds.length === 0) return null;
            let chosenId = nodeIds[nodeIds.length - 1];
            for (const nid of nodeIds) {
              const attrs = await wc.debugger.sendCommand('DOM.getAttributes', { nodeId: nid }).catch(() => ({ attributes: [] }));
              const list = attrs?.attributes || [];
              const accIdx = list.indexOf('accept');
              const acceptVal = accIdx !== -1 ? String(list[accIdx + 1] || '') : '';
              if (acceptVal.includes('image') || acceptVal === '') {
                chosenId = nid;
              }
            }
            return chosenId;
          };

          const probeComposerUploads = () =>
            wc.executeJavaScript(`
              (() => {
                const form = document.querySelector('form') || document.body;
                const removeBtns = form.querySelectorAll('button[aria-label*="Remove" i], button[aria-label*="Delete" i]').length;
                const thumbImgs = Array.from(form.querySelectorAll('img')).filter((i) => {
                  if (i.closest('button[aria-label*="avatar" i], header, nav, aside')) return false;
                  const r = i.getBoundingClientRect();
                  return r.width === 0 || (r.width >= 20 && r.height >= 20);
                }).length;
                const fileChips = form.querySelectorAll('[data-testid*="attachment" i], [data-testid*="file" i]').length;
                const spinners = form.querySelectorAll('[role="progressbar"], .animate-spin, circle[stroke-dasharray]').length;
                return { count: Math.max(removeBtns, thumbImgs, fileChips), uploading: spinners > 0 };
              })()
            `).catch(() => ({ count: 0, uploading: false }));

          const attachFilesOnce = async (filesList) => {
            const chosenId = await resolveComposerFileInputNode();
            if (!chosenId) return false;
            await wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId: chosenId, files: filesList });
            return true;
          };

          let attachSet = await attachFilesOnce(validFiles);
          const uploadWaitStart = Date.now();
          let attachVerified = false;
          let triedSequentialFallback = false;
          let lastAttachmentCount = 0;
          const uploadTimeoutMs = validFiles.length > 1 ? 40000 : 25000;

          while (Date.now() - uploadWaitStart < uploadTimeoutMs) {
            if (isCancelled()) return { ok: false, cancelled: true };
            const upProbe = await probeComposerUploads();

            lastAttachmentCount = upProbe.count;
            if (upProbe.count >= validFiles.length && !upProbe.uploading) {
              attachVerified = true;
              break;
            }
            // If batch attach didn't attach ALL files after 4.5s, fall back to sequential per-file attachment + paste fallback
            if (!triedSequentialFallback && Date.now() - uploadWaitStart > 4500 && upProbe.count < validFiles.length && !upProbe.uploading) {
              triedSequentialFallback = true;
              const startIdx = Math.max(0, upProbe.count);
              for (let fIdx = startIdx; fIdx < validFiles.length; fIdx++) {
                if (isCancelled()) return { ok: false, cancelled: true };
                const cur = await probeComposerUploads();
                if (cur.count >= validFiles.length) break;
                const okOne = await attachFilesOnce([validFiles[fIdx]]).catch(() => false);
                if (okOne) attachSet = true;
                await new Promise((r) => setTimeout(r, 700));
                const afterFileInput = await probeComposerUploads();
                if (afterFileInput.count <= cur.count) {
                  // Clipboard DataTransfer paste fallback onto #prompt-textarea
                  try {
                    const fBuf = fs.readFileSync(validFiles[fIdx]);
                    const ext = path.extname(validFiles[fIdx]).toLowerCase().replace('.', '') || 'png';
                    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
                    const b64 = fBuf.toString('base64');
                    const fname = path.basename(validFiles[fIdx]);
                    const pastedOk = await wc.executeJavaScript(`
                      (() => {
                        try {
                          const b64 = ${JSON.stringify(b64)};
                          const mime = ${JSON.stringify(mime)};
                          const fname = ${JSON.stringify(fname)};
                          const bin = atob(b64);
                          const arr = new Uint8Array(bin.length);
                          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
                          const file = new File([arr], fname, { type: mime });
                          const dt = new DataTransfer();
                          dt.items.add(file);
                          const ed = document.querySelector('#prompt-textarea, div[contenteditable="true"], textarea');
                          if (!ed) return false;
                          ed.focus();
                          const pasteEvt = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
                          ed.dispatchEvent(pasteEvt);
                          return true;
                        } catch (_) { return false; }
                      })()
                    `).catch(() => false);
                    if (pastedOk) attachSet = true;
                    await new Promise((r) => setTimeout(r, 700));
                  } catch (_) { }
                }
              }
            }
            await new Promise((r) => setTimeout(r, 300));
          }
          if (!attachSet || !attachVerified || lastAttachmentCount === 0) {
            await pruneComposerAttachments(0);
            return {
              ok: false,
              retryable: true,
              error: `Attached ${lastAttachmentCount} of ${validFiles.length} images inside ChatGPT composer`,
            };
          }
          if (lastAttachmentCount > validFiles.length) {
            await pruneComposerAttachments(validFiles.length);
          }
        }

        // 2. Insert prompt directly into this tab's composer in parallel (brief focus fallback only if DOM insert fails)
        if (prompt) {
          const insertedInDom = await wc.executeJavaScript(`
            (() => {
              const ed = document.querySelector('#prompt-textarea') || document.querySelector('div[contenteditable="true"][id="prompt-textarea"]') || document.querySelector('form div[contenteditable="true"]') || document.querySelector('textarea');
              if (!ed) return false;
              ed.focus();
              if (ed.tagName === 'TEXTAREA') {
                const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
                if (setter) setter.call(ed, ${JSON.stringify(String(prompt))});
                else ed.value = ${JSON.stringify(String(prompt))};
                ed.dispatchEvent(new Event('input', { bubbles: true }));
                return true;
              }
              ed.focus();
              try {
                document.execCommand('selectAll', false, null);
                document.execCommand('delete', false, null);
              } catch (_) {}
              const ok = document.execCommand('insertText', false, ${JSON.stringify(String(prompt))});
              if (!ok || !(ed.innerText || '').trim()) {
                return false;
              }
              ed.dispatchEvent(new Event('input', { bubbles: true }));
              return true;
            })()
          `).catch(() => false);

          if (!insertedInDom) {
            await withInsiteSetupLock(async () => {
              const edRect = await wc.executeJavaScript(`
                (() => {
                  const ed = document.querySelector('#prompt-textarea') || document.querySelector('div[contenteditable="true"][id="prompt-textarea"]') || document.querySelector('form div[contenteditable="true"]') || document.querySelector('textarea');
                  if (!ed) return null;
                  ed.focus();
                  ed.click();
                  const r = ed.getBoundingClientRect();
                  return { x: Math.round(r.left + Math.min(80, Math.max(12, r.width / 2))), y: Math.round(r.top + Math.min(20, Math.max(10, r.height / 2))) };
                })()
              `).catch(() => null);
              if (edRect) {
                await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x: edRect.x, y: edRect.y, button: 'left', clickCount: 1 }).catch(() => { });
                await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x: edRect.x, y: edRect.y, button: 'left', clickCount: 1 }).catch(() => { });
              }
              await wc.debugger.sendCommand('Input.insertText', { text: String(prompt) }).catch(() => { });
            });
          }
          await new Promise((r) => setTimeout(r, 300));
        }

        // 3. Click enabled Send button in parallel via DOM first (avoid blind double-clicking onto the Stop button!)
        const checkTurnSubmitted = () =>
          wc.executeJavaScript(`
            (() => {
              const userTurns = document.querySelectorAll('[data-message-author-role="user"]').length;
              const allTurns = Array.from(document.querySelectorAll('[data-message-author-role="assistant"], article[data-testid*="conversation-turn"]'))
                .filter((t) => t.getAttribute('data-message-author-role') !== 'user' && !t.querySelector('[data-message-author-role="user"]')).length;
              const stopBtn = Array.from(document.querySelectorAll('button')).find((b) => {
                const r = b.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0) return false;
                const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                const tid = (b.getAttribute('data-testid') || '').toLowerCase();
                if (tid.includes('stop') || aria.includes('stop') || aria.includes('cancel')) return true;
                if (b.closest('form') && b.querySelector('svg rect')) return true;
                return false;
              });
              const ed = document.querySelector('#prompt-textarea, form div[contenteditable="true"], div[contenteditable="true"], textarea');
              const remainingTxt = (ed?.innerText || ed?.value || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
              return userTurns > ${baseline.userTurns} || allTurns > ${baseline.assistantTurns} || Boolean(stopBtn) || remainingTxt.length === 0;
            })()
          `).catch(() => false);

        const sendWait = Date.now();
        let sent = false;
        let sendAttempts = 0;
        while (Date.now() - sendWait < 25000 && !sent) {
          if (isCancelled()) return { ok: false, cancelled: true };
          if (sendAttempts > 0 && await checkTurnSubmitted()) {
            sent = true;
            break;
          }
          sendAttempts += 1;
          const btnInfo = await wc.executeJavaScript(`
            (() => {
              const ed =
                document.querySelector('#prompt-textarea') ||
                document.querySelector('div[contenteditable="true"][id="prompt-textarea"]') ||
                document.querySelector('div[contenteditable="true"]') ||
                document.querySelector('textarea');
              const scope = (ed && ed.closest('form')) || (ed && ed.parentElement?.parentElement?.parentElement) || document;
              const isExcludedBtn = (b) => {
                if (!b) return true;
                if (b.closest('header, nav, aside')) return true;
                const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                const tid = (b.getAttribute('data-testid') || '').toLowerCase();
                const txt = (b.innerText || '').trim().toLowerCase();
                const hasPopup = Boolean(b.getAttribute('aria-haspopup'));
                const hasStopRect = Boolean(b.querySelector('svg rect'));
                return (
                  hasPopup ||
                  hasStopRect ||
                  txt === 'instant' || txt === 'stop' || txt === 'cancel' || txt.includes('instant') || txt.includes('model') || txt.includes('share') ||
                  aria.includes('stop') || aria.includes('cancel') || aria.includes('attach') || aria.includes('plus') || aria.includes('add') ||
                  aria.includes('mic') || aria.includes('voice') || aria.includes('dictat') || aria.includes('speech') ||
                  aria.includes('model') || aria.includes('switch') || aria.includes('share') || aria.includes('copy') ||
                  aria.includes('remove') || aria.includes('search') || aria.includes('record') || aria.includes('expand') ||
                  aria.includes('fullscreen') || aria.includes('menu') || aria.includes('temporary') ||
                  tid.includes('stop') || tid.includes('plus') || tid.includes('attach') || tid.includes('model') || tid.includes('share') || tid.includes('voice') || tid.includes('speech')
                );
              };
              const isGoodBtn = (b) => {
                if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
                if (isExcludedBtn(b)) return false;
                const r = b.getBoundingClientRect();
                return r.width >= 18 && r.height >= 18 && r.bottom > 0 && r.right > 0;
              };
              const explicitCandidates = [
                scope.querySelector('#composer-submit-button'),
                scope.querySelector('button[data-testid="send-button"]'),
                scope.querySelector('button[data-testid="composer-send-button"]'),
                scope.querySelector('button[data-testid*="send" i]'),
                scope.querySelector('button[aria-label="Send prompt"]'),
                scope.querySelector('button[aria-label="Send message"]'),
                scope.querySelector('button[aria-label*="Send" i]'),
                scope.querySelector('button[type="submit"]'),
              ].filter((el, idx, arr) => el && arr.indexOf(el) === idx && !isExcludedBtn(el));

              let btn = explicitCandidates.find(isGoodBtn) || null;
              if (!btn && explicitCandidates.length > 0) {
                return { found: false, waitingEnabled: true, hasEd: Boolean(ed) };
              }
              if (!btn && scope !== document) {
                const pRect = ed ? ed.getBoundingClientRect() : null;
                const cands = Array.from(scope.querySelectorAll('button')).filter((cand) => {
                  if (!isGoodBtn(cand)) return false;
                  const r = cand.getBoundingClientRect();
                  if (r.width < 24 || r.width > 52 || r.height < 24 || r.height > 52) return false;
                  if (pRect && r.bottom < pRect.top - 10) return false;
                  if ((cand.innerText || '').trim().length > 0) return false;
                  return Boolean(cand.querySelector('svg'));
                });
                if (cands.length > 0) {
                  cands.sort((a, c) => c.getBoundingClientRect().right - a.getBoundingClientRect().right || c.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
                  btn = cands[0];
                }
              }
              if (!btn) {
                return { found: false, hasEd: Boolean(ed) };
              }
              btn.scrollIntoView({ block: 'nearest' });
              const r = btn.getBoundingClientRect();
              const coords = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
              const btnSig = (btn.getAttribute('aria-label') || '') + '|' + (btn.getAttribute('data-testid') || '') + '|' + Boolean(btn.querySelector('svg rect'));
              btn.click();
              return { found: true, ...coords, btnSig };
            })()
          `).catch(() => null);

          if (btnInfo?.found) {
            // Wait long enough for ChatGPT React UI to mount streaming/Stop state so fallback NEVER clicks the newly-swapped Stop button at the same (x, y)
            await new Promise((r) => setTimeout(r, 1200));
            if (await checkTurnSubmitted()) {
              sent = true;
              break;
            }
            const verifyCanSendAtPoint = () =>
              wc.executeJavaScript(`
                (() => {
                  const stopEl = Array.from(document.querySelectorAll('button'))
                    .find((b) => {
                      const r = b.getBoundingClientRect();
                      if (r.width <= 0 || r.height <= 0) return false;
                      const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                      const tid = (b.getAttribute('data-testid') || '').toLowerCase();
                      const txt = (b.innerText || '').trim().toLowerCase();
                      return tid.includes('stop') || aria.includes('stop') || aria.includes('cancel') || txt === 'stop' || txt === 'cancel' || Boolean(b.closest('form') && b.querySelector('svg rect'));
                    });
                  if (stopEl) return { safe: false, reason: 'stop_visible' };
                  const hit = document.elementFromPoint(${btnInfo.x}, ${btnInfo.y});
                  const hitBtn = hit?.closest ? hit.closest('button') : null;
                  if (hitBtn) {
                    const aria = (hitBtn.getAttribute('aria-label') || '').toLowerCase();
                    const tid = (hitBtn.getAttribute('data-testid') || '').toLowerCase();
                    const txt = (hitBtn.innerText || '').trim().toLowerCase();
                    const hitSig = (hitBtn.getAttribute('aria-label') || '') + '|' + (hitBtn.getAttribute('data-testid') || '') + '|' + Boolean(hitBtn.querySelector('svg rect'));
                    if (aria.includes('stop') || aria.includes('cancel') || tid.includes('stop') || txt === 'stop' || txt === 'cancel' || Boolean(hitBtn.querySelector('svg rect')) || hitSig !== ${JSON.stringify(btnInfo.btnSig || '')}) {
                      return { safe: false, reason: 'btn_changed_or_stop' };
                    }
                  }
                  const ed = document.querySelector('#prompt-textarea, form div[contenteditable="true"], div[contenteditable="true"], textarea');
                  const remainingTxt = (ed?.innerText || ed?.value || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
                  return { safe: remainingTxt.length > 0, reason: remainingTxt.length > 0 ? 'unsent' : 'composer_empty' };
                })()
              `).catch(() => ({ safe: false, reason: 'err' }));

            // Brief fallback under lock ONLY if DOM btn.click() didn't trigger React submission and Stop button is confirmed absent
            const fallbackOk = await withInsiteSetupLock(async () => {
              if (await checkTurnSubmitted()) return true;
              const checkMouse = await verifyCanSendAtPoint();
              if (!checkMouse.safe) return await checkTurnSubmitted();
              await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x: btnInfo.x, y: btnInfo.y, button: 'left', clickCount: 1 }).catch(() => { });
              await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x: btnInfo.x, y: btnInfo.y, button: 'left', clickCount: 1 }).catch(() => { });
              await new Promise((r) => setTimeout(r, 850));
              if (await checkTurnSubmitted()) return true;
              const checkEnter = await verifyCanSendAtPoint();
              if (!checkEnter.safe) return await checkTurnSubmitted();
              await wc.executeJavaScript(`(() => { const ed = document.querySelector('#prompt-textarea, div[contenteditable="true"], textarea'); if (ed) ed.focus(); })()`).catch(() => { });
              await wc.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }).catch(() => { });
              await wc.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }).catch(() => { });
              await new Promise((r) => setTimeout(r, 850));
              return await checkTurnSubmitted();
            });
            if (fallbackOk) {
              sent = true;
              break;
            }
          } else if (await checkTurnSubmitted()) {
            sent = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 350));
        }

        if (!sent) {
          return { ok: false, retryable: true, error: 'Could not click enabled Send button inside ChatGPT' };
        }

        // Wait briefly for the new user turn to mount and tag it with data-bh-sent-turn
        let taggedSentTurn = false;
        for (let k = 0; k < 8; k++) {
          taggedSentTurn = await wc.executeJavaScript(`
            (() => {
              const preTok = ${JSON.stringify(preRunToken)};
              const allUsers = Array.from(document.querySelectorAll('[data-message-author-role="user"], [data-turn="user"], [data-testid*="user-message"]'))
                .filter((el) => !el.querySelector('[data-message-author-role="assistant"], [data-turn="assistant"]'));
              const freshUsers = allUsers.filter((el) => el.getAttribute('data-bh-pre-run') !== preTok);
              let target = freshUsers[freshUsers.length - 1] || null;
              if (!target) {
                const freshArticles = Array.from(document.querySelectorAll('article[data-testid*="conversation-turn"], article'))
                  .filter((a) => a.getAttribute('data-bh-pre-run') !== preTok && (a.getAttribute('data-turn') === 'user' || a.querySelector('[data-message-author-role="user"], button[aria-label*="Edit message" i]')));
                target = freshArticles[freshArticles.length - 1] || null;
              }
              if (!target && allUsers.length > ${baseline.userTurns}) {
                target = allUsers[allUsers.length - 1];
              }
              if (target) {
                target.setAttribute('data-bh-sent-turn', ${JSON.stringify(sentTurnToken)});
                return true;
              }
              return false;
            })()
          `).catch((err) => {
            console.warn('[INSITE ANCHOR ERR]', err?.message || err);
            return false;
          });
          if (taggedSentTurn) break;
          await new Promise((r) => setTimeout(r, 250));
        }

        const sentUploadUrls = await wc.executeJavaScript(`
          (() => {
            return Array.from(document.querySelectorAll('[data-message-author-role="user"] img, [data-turn="user"] img, form img'))
              .map((i) => i.currentSrc || i.src || '')
              .filter(Boolean);
          })()
        `).catch(() => []);

        return {
          ok: true,
          baseline,
          sentUploadUrls,
          taggedSentTurn,
        };
      };

      const setupOutcome = await performSetupAndSend();

      if (!setupOutcome?.ok) {
        if (setupOutcome?.cancelled) return { ok: false, cancelled: true };
        console.warn(`[INSITE TAB] Setup/Send failed on ${filenameHint || 'prompt'}: ${setupOutcome?.error || ''}`);
        tabObj.status = 'error';
        emitInsiteTabsState();
        return { ok: false, retryable: setupOutcome?.retryable !== false, error: setupOutcome?.error || 'Setup failed' };
      }

      const baseline = setupOutcome.baseline || { userTurns: 0, assistantTurns: 0, preUrls: [] };
      const combinedPreUrls = Array.from(new Set([...(baseline.preUrls || []), ...(setupOutcome.sentUploadUrls || [])]));
      console.log(`[INSITE TAB] Sent prompt cleanly (${filenameHint || 'text'}, anchored=${setupOutcome.taggedSentTurn}) -> waiting for generation...`);

      // 4. Poll assistant turn completion strictly excluding pre-run elements & anchoring after the just-sent turn
      const pollStart = Date.now();
      let resultImageSrc = '';
      let resultArtifactFile = null;
      let resultText = '';
      let sawStreaming = false;
      let retryableErr = '';
      let calmChecks = 0;
      let pollIter = 0;
      let resumeAttempts = 0;
      let lastResumeClickAt = 0;
      let stoppedNoticeSince = 0;
      const preUrlSetJson = JSON.stringify(combinedPreUrls);
      const sentTokenJson = JSON.stringify(sentTurnToken);
      const preTokenJson = JSON.stringify(preRunToken);
      while (Date.now() - pollStart < timeoutMs) {
        if (isCancelled()) return { ok: false, cancelled: true };
        await new Promise((r) => setTimeout(r, 1000));
        pollIter += 1;
        const probe = await wc.executeJavaScript(`
          (() => {
            const preUrls = new Set(${preUrlSetJson});
            const sentToken = ${sentTokenJson};
            const preTok = ${preTokenJson};
            let sentUserEl = document.querySelector('[data-bh-sent-turn="' + sentToken + '"]');
            if (!sentUserEl) {
              const allUsers = Array.from(document.querySelectorAll('[data-message-author-role="user"], [data-turn="user"], [data-testid*="user-message"]'))
                .filter((el) => !el.querySelector('[data-message-author-role="assistant"], [data-turn="assistant"]'));
              const freshUsers = allUsers.filter((el) => el.getAttribute('data-bh-pre-run') !== preTok);
              sentUserEl = freshUsers[freshUsers.length - 1] || (allUsers.length > ${baseline.userTurns} ? allUsers[allUsers.length - 1] : null);
              if (sentUserEl) sentUserEl.setAttribute('data-bh-sent-turn', sentToken);
            }
            const sentArticle = sentUserEl ? (sentUserEl.closest('article[data-testid*="conversation-turn"], article') || sentUserEl) : null;

            const isPreRunNode = (node) => {
              if (!node) return false;
              if (node.getAttribute && node.getAttribute('data-bh-pre-run') === preTok) return true;
              const preTurn = node.closest ? node.closest('[data-bh-pre-run="' + preTok + '"]') : null;
              return Boolean(preTurn);
            };

            const isNodeAfterSentTurn = (node) => {
              if (!node) return false;
              if (!sentUserEl) return !isPreRunNode(node);
              if (sentUserEl.contains(node)) return false;
              if (sentArticle && sentArticle !== sentUserEl && sentArticle.contains(node)) {
                const asstSub = node.closest('[data-message-author-role="assistant"], [data-turn="assistant"]');
                if (!asstSub) return false;
              }
              return Boolean(sentUserEl.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
            };

            // Auto-skip comparison prompts ("Which image do you like more?")
            const bodyTxt = (document.body?.innerText || '');
            if (bodyTxt.includes('Which image do you like more') || bodyTxt.includes('Prefer this response')) {
              const skipBtn = Array.from(document.querySelectorAll('button')).find((b) => {
                const t = (b.innerText || '').trim().toLowerCase();
                return t === 'prefer this response' || t === 'skip';
              });
              if (skipBtn && !skipBtn.disabled) {
                try { skipBtn.click(); } catch (_) {}
              }
            }

            const stopBtn = Array.from(document.querySelectorAll('button'))
              .find((b) => {
                const r = b.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0) return false;
                const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                const tid = (b.getAttribute('data-testid') || '').toLowerCase();
                if (tid.includes('stop') || aria.includes('stop') || aria.includes('cancel')) return true;
                if (b.closest('form') && b.querySelector('svg rect')) return true;
                return false;
              });
            const streaming = Boolean(stopBtn);

            const isUserAttachmentImg = (img) => {
              if (!img) return true;
              if (img.closest('button[data-testid*="generated-image"], [data-testid="generated-image-preview"], button[aria-label*="Generated image" i]')) {
                return false;
              }
              if (img.closest('form, div[class*="composer"], header, nav, aside')) return true;
              if (img.closest('[data-message-author-role="user"], [data-turn="user"], div[class*="user-message"], div[class*="user-turn"]')) return true;
              if (sentUserEl && sentUserEl.contains(img)) return true;
              return false;
            };

            const isValidOutputImg = (img) => {
              if (!img || !img.complete) return false;
              if (isPreRunNode(img)) return false;
              if (sentUserEl && !isNodeAfterSentTurn(img)) return false;
              const src = img.currentSrc || img.src || '';
              if (!src) return false;
              const cleanSrc = src.split('?')[0];
              if (preUrls.has(src) || preUrls.has(cleanSrc)) return false;
              const s = src.toLowerCase();
              if (s.includes('avatar') || s.includes('profile') || s.includes('icon') || s.includes('emoji') || s.includes('logo')) return false;
              const w = img.naturalWidth || img.width || 0;
              const h = img.naturalHeight || img.height || 0;
              return (w >= 100 && h >= 100) || s.includes('oaiusercontent.com') || s.includes('file-service') || s.includes('estuary') || s.startsWith('blob:');
            };

            const findGeneratedImg = () => {
              // Tier 1: Generated image preview button
              const previewBtns = Array.from(document.querySelectorAll('button[data-testid="generated-image-preview"], button[data-testid*="generated-image"], button[aria-label*="Generated image" i], div[data-testid*="generated-image"]'));
              for (let i = previewBtns.length - 1; i >= 0; i--) {
                const btn = previewBtns[i];
                if (isPreRunNode(btn)) continue;
                if (sentUserEl && !isNodeAfterSentTurn(btn)) continue;
                const img = btn.querySelector('img') || btn.parentElement?.querySelector('img') || btn.closest('div[class*="relative"], article, section')?.querySelector('img');
                if (img && !isUserAttachmentImg(img) && isValidOutputImg(img)) return img;
              }
              // Tier 2: ChatGPT "Edit" button inside generated image card
              const editBtns = Array.from(document.querySelectorAll('button')).filter((b) => {
                if (isPreRunNode(b)) return false;
                const txt = (b.textContent || '').trim();
                const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                return txt === 'Edit' || aria.includes('edit generated image');
              });
              for (let i = editBtns.length - 1; i >= 0; i--) {
                if (sentUserEl && !isNodeAfterSentTurn(editBtns[i])) continue;
                let container = editBtns[i].parentElement;
                for (let depth = 0; depth < 6 && container && container !== document.body; depth++) {
                  const found = Array.from(container.querySelectorAll('img')).filter((img) => !isUserAttachmentImg(img) && isValidOutputImg(img));
                  if (found.length > 0) return found[found.length - 1];
                  container = container.parentElement;
                }
              }
              // Tier 3: Assistant image action buttons (Copy image, Share generated image, Like this image)
              const actionBtns = Array.from(document.querySelectorAll('button')).filter((b) => {
                if (isPreRunNode(b)) return false;
                const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                return aria === 'copy image' || aria.includes('share generated image') || aria === 'like this image';
              });
              for (let i = actionBtns.length - 1; i >= 0; i--) {
                if (sentUserEl && !isNodeAfterSentTurn(actionBtns[i])) continue;
                let container = actionBtns[i].parentElement;
                for (let depth = 0; depth < 6 && container && container !== document.body; depth++) {
                  const found = Array.from(container.querySelectorAll('img')).filter((img) => !isUserAttachmentImg(img) && isValidOutputImg(img));
                  if (found.length > 0) return found[found.length - 1];
                  container = container.parentElement;
                }
              }
              // Tier 4: Assistant turns strictly following sentUserEl (and not pre-run)
              const turns = Array.from(document.querySelectorAll('div[data-message-author-role="assistant"], [data-turn="assistant"], div[data-testid*="conversation-turn"], article[data-testid*="conversation-turn"], article'))
                .filter((turn) => {
                  if (isPreRunNode(turn)) return false;
                  const role = turn.getAttribute('data-message-author-role') || turn.getAttribute('data-turn') || '';
                  if (role === 'user') return false;
                  if (turn.querySelector('[data-message-author-role="user"], [data-turn="user"]')) return false;
                  return !sentUserEl || isNodeAfterSentTurn(turn);
                });
              for (let i = turns.length - 1; i >= 0; i--) {
                const found = Array.from(turns[i].querySelectorAll('img')).filter((img) => !isUserAttachmentImg(img) && isValidOutputImg(img));
                if (found.length > 0) return found[found.length - 1];
              }
              // Tier 5: Any new large/CDN generated image strictly after sentUserEl & not pre-run
              const anyImgs = Array.from(document.querySelectorAll('img')).filter((img) => !isUserAttachmentImg(img) && isValidOutputImg(img));
              if (anyImgs.length > 0) return anyImgs[anyImgs.length - 1];
              return null;
            };

            const findGeneratedArtifactFile = () => {
              const imgFileRe = /[^\\s\\/\\\\]+\\.(?:png|jpe?g|webp)(?:$|[^a-z0-9_])/i;
              const matchFileInEl = (el) => {
                if (!el) return null;
                const raw = (el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('download') || '').trim();
                const spaced = raw.replace(/\\s+/g, ' ').trim();
                const unwrapped = raw.replace(/[\\r\\n]+/g, '').trim();
                if (!spaced || spaced.length > 260) return null;
                const m = spaced.match(imgFileRe) || unwrapped.match(imgFileRe);
                if (!m) return null;
                const rawHref = (el.getAttribute && el.getAttribute('href')) || '';
                return {
                  found: true,
                  fileName: m[0].replace(/[^a-z0-9._-]+$/i, ''),
                  href: rawHref.startsWith('sandbox:') ? '' : rawHref,
                };
              };
              const freshTurns = Array.from(document.querySelectorAll('div[data-message-author-role="assistant"], [data-turn="assistant"], div[data-testid*="conversation-turn"], article[data-testid*="conversation-turn"], article'))
                .filter((turn) => {
                  if (isPreRunNode(turn)) return false;
                  const role = turn.getAttribute('data-message-author-role') || turn.getAttribute('data-turn') || '';
                  if (role === 'user') return false;
                  if (turn.querySelector('[data-message-author-role="user"], [data-turn="user"]')) return false;
                  return !sentUserEl || isNodeAfterSentTurn(turn);
                });
              for (let i = freshTurns.length - 1; i >= 0; i--) {
                const turn = freshTurns[i];
                const cardCandidates = Array.from(turn.querySelectorAll('div, a, button, [role="button"]')).filter((el) => {
                  if (el.closest('pre, code')) return false;
                  const r = el.getBoundingClientRect();
                  if (r.width < 150 || r.height < 32 || r.height > 125) return false;
                  if (!el.querySelector('svg')) return false;
                  return Boolean(matchFileInEl(el));
                });
                if (cardCandidates.length > 0) {
                  return matchFileInEl(cardCandidates[cardCandidates.length - 1]);
                }
                const candidates = Array.from(turn.querySelectorAll('a, button, [role="button"]')).filter((el) => {
                  if (el.closest('pre, code')) return false;
                  const r = el.getBoundingClientRect();
                  if (r.width <= 0 || r.height <= 0) return false;
                  const dlAttr = el.getAttribute('download') || '';
                  const href = el.getAttribute('href') || '';
                  if (el.hasAttribute('download') && (imgFileRe.test(dlAttr) || href.includes('sandbox') || href.includes('estuary') || href.includes('file'))) return true;
                  return Boolean(matchFileInEl(el));
                });
                if (candidates.length > 0) {
                  return matchFileInEl(candidates[candidates.length - 1]) || { found: true, fileName: '', href: '' };
                }
              }
              // Document-wide fallback (if ChatGPT wrapped assistant artifact card outside standard turn selectors)
              const docCards = Array.from(document.querySelectorAll('div, a, button, [role="button"]')).filter((el) => {
                if (isPreRunNode(el)) return false;
                if (el.closest('header, nav, aside, pre, code, form, [data-message-author-role="user"], [data-turn="user"]')) return false;
                if (sentUserEl && !isNodeAfterSentTurn(el)) return false;
                const r = el.getBoundingClientRect();
                if (r.width < 150 || r.height < 32 || r.height > 125) return false;
                if (!el.querySelector('svg')) return false;
                return Boolean(matchFileInEl(el));
              });
              if (docCards.length > 0) {
                return matchFileInEl(docCards[docCards.length - 1]);
              }
              const rightPaneImg = Array.from(document.querySelectorAll('img')).filter((img) => {
                if (!img || !img.complete || isPreRunNode(img) || isUserAttachmentImg(img)) return false;
                const r = img.getBoundingClientRect();
                if (r.width < 120 || r.height < 120 || r.left < window.innerWidth * 0.42) return false;
                const src = img.currentSrc || img.src || '';
                if (!src || preUrls.has(src) || preUrls.has(src.split('?')[0])) return false;
                const s = src.toLowerCase();
                return !s.includes('avatar') && !s.includes('profile') && !s.includes('icon') && !s.includes('emoji') && !s.includes('logo');
              }).pop();
              if (rightPaneImg) {
                return { found: true, fileName: '', href: rightPaneImg.currentSrc || rightPaneImg.src || '' };
              }
              return null;
            };

            const genImg = findGeneratedImg();
            const artifactFile = !genImg ? findGeneratedArtifactFile() : null;
            const turns = Array.from(document.querySelectorAll('[data-message-author-role="assistant"], [data-turn="assistant"], article[data-testid*="conversation-turn"]'))
              .filter((t) => {
                const role = t.getAttribute('data-message-author-role') || t.getAttribute('data-turn') || '';
                return role !== 'user' && !t.querySelector('[data-message-author-role="user"], [data-turn="user"]');
              });
            const freshTurnsCount = turns.filter((t) => !isPreRunNode(t)).length;
            const freshGenMarkers = Array.from(document.querySelectorAll('button')).filter((b) => {
              if (isPreRunNode(b)) return false;
              const txt = (b.textContent || '').trim();
              const aria = (b.getAttribute('aria-label') || '').toLowerCase();
              const tid = (b.getAttribute('data-testid') || '').toLowerCase();
              return txt === 'Edit' || aria.includes('edit generated image') || tid.includes('generated-image');
            }).length;
            const lastTurn = turns.length > 0 ? turns[turns.length - 1] : null;
            const text = lastTurn ? (lastTurn.innerText || '').trim() : '';
            const lastImg = genImg ? (genImg.currentSrc || genImg.src || '') : '';
            const accountChanged = bodyTxt.includes('Your account changed. Send your message again');
            const retryBtns = Array.from(document.querySelectorAll('button')).some((b) => !isPreRunNode(b) && (b.innerText || '').trim() === 'Retry' && b.getBoundingClientRect().width > 0);
            const hasResumeBtn = Array.from(document.querySelectorAll('button')).some((b) => !isPreRunNode(b) && (b.innerText || '').trim() === 'Resume' && !b.disabled && b.getBoundingClientRect().width > 0);
            const hasStoppedNotice = Boolean(
              hasResumeBtn ||
              Array.from(document.querySelectorAll('article, [data-message-author-role], div, span')).some((el) => {
                if (isPreRunNode(el)) return false;
                if (sentUserEl && !isNodeAfterSentTurn(el)) return false;
                const t = (el.innerText || '').trim();
                return t === 'You stopped' || t === 'Generation stopped';
              })
            );
            return {
              streaming,
              turnCount: turns.length,
              freshTurnsCount,
              freshGenMarkers,
              hasSentAnchor: Boolean(sentUserEl),
              hasImg: Boolean(lastImg),
              lastImg,
              artifactFile,
              text,
              accountChanged,
              retryBtns,
              hasResumeBtn,
              hasStoppedNotice,
            };
          })()
        `).catch((err) => {
          console.warn(`[INSITE PROBE ERR] ${filenameHint}:`, err?.message || err);
          return null;
        });

        if (!probe) continue;
        if (pollIter === 1 || pollIter % 15 === 0) {
          console.log(`[INSITE PROBE ${filenameHint || 'tab'} t=${pollIter}s] stream=${probe.streaming} anchor=${probe.hasSentAnchor} turns=${probe.turnCount}(+${probe.freshTurnsCount}) markers=${probe.freshGenMarkers} hasImg=${probe.hasImg} artifact=${probe.artifactFile?.fileName || ''}`);
          try {
            const outDir = path.join(os.homedir(), '.bolthaven-insite-outputs');
            fs.mkdirSync(outDir, { recursive: true });
            fs.appendFileSync(path.join(outDir, 'artifact-debug.log'), `[${new Date().toISOString()}] probe t=${pollIter}s stream=${probe.streaming} anchor=${probe.hasSentAnchor} turns=${probe.turnCount}(+${probe.freshTurnsCount}) hasImg=${probe.hasImg} artifact=${JSON.stringify(probe.artifactFile || null)}\n`);
          } catch (_) {}
        }
        if (probe.accountChanged || (probe.retryBtns && !probe.streaming && !probe.hasImg && !probe.artifactFile?.found)) {
          retryableErr = probe.accountChanged ? 'ChatGPT session rotated ("Your account changed")' : 'ChatGPT requested Retry';
          console.warn(`[INSITE TAB] Retryable ChatGPT error on ${filenameHint || 'prompt'}: ${retryableErr}`);
          break;
        }
        if ((probe.hasStoppedNotice || probe.hasResumeBtn) && !probe.streaming && !probe.hasImg && !probe.artifactFile?.found) {
          if (!stoppedNoticeSince) stoppedNoticeSince = Date.now();
          if (probe.hasResumeBtn && resumeAttempts < 2 && Date.now() - lastResumeClickAt > 4000) {
            resumeAttempts += 1;
            lastResumeClickAt = Date.now();
            const clicked = await wc.executeJavaScript(`
              (() => {
                const preTok = ${preTokenJson};
                const btn = Array.from(document.querySelectorAll('button')).find((b) => {
                  if (b.closest('[data-bh-pre-run="' + preTok + '"]')) return false;
                  return (b.innerText || '').trim() === 'Resume' && !b.disabled && b.getBoundingClientRect().width > 0;
                });
                if (btn) { btn.click(); return true; }
                return false;
              })()
            `).catch(() => false);
            if (clicked) {
              console.log(`[INSITE TAB] Auto-clicked "Resume" for stopped turn (${filenameHint || 'prompt'}, attempt ${resumeAttempts}/2)`);
              calmChecks = 0;
              continue;
            }
          }
          if (Date.now() - stoppedNoticeSince > 10000) {
            retryableErr = 'ChatGPT stopped generation ("You stopped")';
            console.warn(`[INSITE TAB] Stopping wait on ${filenameHint || 'prompt'}: ${retryableErr}`);
            break;
          }
        } else if (probe.streaming || probe.hasImg) {
          stoppedNoticeSince = 0;
        }
        if (probe.streaming) {
          sawStreaming = true;
          calmChecks = 0;
          continue;
        }
        const elapsed = Date.now() - pollStart;
        if (expectImage) {
          const hasTurnOrStreamEvidence =
            probe.hasSentAnchor ||
            sawStreaming ||
            probe.freshTurnsCount > 0 ||
            probe.turnCount > (baseline.assistantTurns || 0) ||
            (probe.freshGenMarkers > 0 && elapsed >= 15000);
          const hasArtifactFile = Boolean(probe.artifactFile?.found);
          if (((probe.hasImg && probe.lastImg) || hasArtifactFile) && hasTurnOrStreamEvidence && elapsed >= 6000) {
            calmChecks += 1;
            if (calmChecks >= 2) {
              resultImageSrc = probe.lastImg || probe.artifactFile?.href || '';
              resultArtifactFile = probe.hasImg ? null : (probe.artifactFile || null);
              resultText = probe.text;
              console.log(
                `[INSITE IMAGE] Detected generated ${resultArtifactFile ? 'artifact file' : 'image'} for ${filenameHint || 'image'}:`,
                (resultImageSrc || resultArtifactFile?.fileName || '').slice(0, 90)
              );
              break;
            }
          } else {
            calmChecks = 0;
          }
        } else {
          if ((probe.freshTurnsCount > 0 || probe.turnCount > (baseline.assistantTurns || 0)) && (sawStreaming || elapsed > 3500) && probe.text.length > 5) {
            resultText = probe.text;
            break;
          }
        }
      }

      if (retryableErr) {
        tabObj.status = 'error';
        emitInsiteTabsState();
        return { ok: false, retryable: true, error: retryableErr };
      }

      if (expectImage) {
        if (!resultImageSrc && !resultArtifactFile) {
          tabObj.status = 'error';
          emitInsiteTabsState();
          return { ok: false, retryable: true, error: 'Timed out waiting for ChatGPT image generation inside Insite tab' };
        }
        const saved = await saveResultImage(resultImageSrc, filenameHint, listingCode, resultArtifactFile);
        if (!saved.dataUrl && !saved.savedUrl) {
          tabObj.status = 'error';
          emitInsiteTabsState();
          return { ok: false, retryable: true, error: 'Generated image could not be downloaded from Insite tab' };
        }
        if (wc.isDestroyed()) {
          return { ok: true, imageUrl: saved.savedUrl, dataUrl: saved.dataUrl, localPath: saved.localPath, filename: saved.filename, text: resultText };
        }
        tabObj.status = 'done';
        const liveUrl = wc.getURL() || '';
        if (autoDeleteChat) {
          await deleteChatGptConversationInInsiteTab(tabObj).catch(() => { });
        } else {
          if (liveUrl.includes('/c/') && !liveUrl.includes('local-chatgpt')) {
            tabObj.url = liveUrl;
            tabObj.memorizedUrl = liveUrl;
          }
          emitInsiteTabsState();
          if (groupName && liveUrl.includes('/c/') && !liveUrl.includes('local-chatgpt')) {
            reportInsiteMemorizedTabs(groupName).catch(() => { });
          }
        }
        return { ok: true, imageUrl: saved.savedUrl, dataUrl: saved.dataUrl, localPath: saved.localPath, filename: saved.filename, text: resultText };
      }

      tabObj.status = resultText ? 'done' : 'error';
      if (autoDeleteChat && resultText) {
        await deleteChatGptConversationInInsiteTab(tabObj).catch(() => { });
      }
      emitInsiteTabsState();
      return { ok: Boolean(resultText), text: resultText };
    } catch (err) {
      const destroyedOrCancelled = isCancelled() || !wc || wc.isDestroyed() || /Object has been destroyed/i.test(String(err?.message || ''));
      if (!tabObj.closed) {
        tabObj.status = destroyedOrCancelled && isCancelled() ? 'idle' : 'error';
        emitInsiteTabsState();
      }
      if (destroyedOrCancelled && isCancelled()) {
        return { ok: false, cancelled: true, retryable: false, error: 'Stopped by user' };
      }
      return {
        ok: false,
        retryable: !tabObj.closed,
        error: !wc || wc.isDestroyed() || /Object has been destroyed/i.test(String(err?.message || ''))
          ? 'Insite tab was closed before finishing'
          : err.message,
      };
    } finally {
      setWebContentsActive(wc, false);
      if (slotAcquired) releaseGlobalInsiteAiSlot();
      if (attached && !wc.isDestroyed() && wc.debugger.isAttached()) {
        try { wc.debugger.detach(); } catch (_) { }
      }
    }
  };

  ipcMain.handle('insite-tabs:run-enhance', async (_event, payload) => {
    const myStopToken = insiteStopToken;
    const {
      profileKey,
      profileName,
      groupName = 'Enhance IMG',
      nodeId = '',
      boxId = '',
      boxLabel = '',
      canvasId = '',
      formatId = '',
      tabUrls,
      workerCount = 4,
      images = [],
      prompt = '',
      listingCode = '',
      reuseSessionTabs = true,
      autoDeleteChat = false,
      isResume = false,
    } = payload || {};
    const resolvedNodeId = String(nodeId || boxId || '').trim();
    const resolvedBoxId = String(boxId || nodeId || '').trim();
    const resolvedBoxLabel = String(boxLabel || groupName || 'Enhance IMG').trim();
    const resolvedCanvasId = String(canvasId || formatId || '').trim();
    const runId = `run_${insiteRunSeq++}`;
    const runEntry = {
      runId,
      nodeId: resolvedNodeId,
      boxId: resolvedBoxId,
      canvasId: resolvedCanvasId,
      groupName: String(groupName || 'Enhance IMG'),
      profileKey: String(profileKey || ''),
      kind: 'enhance',
      cancelled: false,
    };
    const isRunAborted = () => runEntry.cancelled || myStopToken !== insiteStopToken;
    activeInsiteRuns.set(runId, runEntry);
    insiteActiveRunCount += 1;
    emitInsiteTabsState();

    try {
      // Strictly deduplicate & sort selected images ascending by original_position (matches Extension process)
      const cleanListingCode = listingCode ? String(listingCode).replace(/[\/\\?%*:|"<>]/g, '').trim() : '';
      const seenPositions = new Set();
      const sortedImages = [...images].sort((a, b) => {
        const pa = Number(a?.original_position ?? a?.index ?? 0);
        const pb = Number(b?.original_position ?? b?.index ?? 0);
        return pa - pb;
      });
      const uniqueJobs = [];
      for (let i = 0; i < sortedImages.length; i++) {
        const imgMeta = sortedImages[i];
        const posNum = Number(imgMeta?.original_position ?? imgMeta?.index ?? (i + 1));
        if (seenPositions.has(posNum)) continue;
        seenPositions.add(posNum);
        uniqueJobs.push({
          posNum,
          origPos: posNum - 1,
          url: imgMeta?.url || imgMeta?.stored_url || imgMeta?.source_url || '',
          imgPrompt: imgMeta?.resolved_prompt || prompt || 'Enhance this real estate photo with realistic natural lighting and crisp clarity.',
        });
      }

      const imageUrls = uniqueJobs.map((j) => j.url);
      const targetBasenames = uniqueJobs.map((j) => `property_image_${j.posNum}`);
      const localPaths = await materializeGroupImages(imageUrls, true, targetBasenames);
      const taskQueue = uniqueJobs
        .map((j, idx) => ({
          idx,
          posNum: j.posNum,
          origPos: j.origPos,
          localPath: localPaths[idx],
          imgPrompt: j.imgPrompt,
          attempts: 0,
        }))
        .filter((t) => Boolean(t.localPath));

      const desiredWorkers = Math.min(Math.max(1, Number(workerCount) || 2), 3, Math.max(1, taskQueue.length || 1));
      const allPoolTabs = await ensureInsiteTabsPool({
        profileKey,
        profileName,
        groupName: groupName || 'Enhance IMG',
        boxId: resolvedBoxId,
        boxLabel: resolvedBoxLabel,
        canvasId: resolvedCanvasId,
        platform: 'enhance',
        tabUrls,
        workerCount: desiredWorkers,
        visible: true,
        preserveExistingTabs: false,
      });
      if (isRunAborted()) {
        return { ok: false, cancelled: true, error: 'Stopped by user', photosMap: {}, enhancedList: [] };
      }
      const myRunToken = insiteRunToken;
      const nodePool = allPoolTabs.filter((t) =>
        (!resolvedCanvasId || !t.canvasId || t.canvasId === resolvedCanvasId) &&
        (resolvedBoxId ? t.boxId === resolvedBoxId : t.groupName === (groupName || 'Enhance IMG'))
      );
      const healthyFirst = [
        ...nodePool.filter((t) => t.status !== 'error'),
        ...nodePool.filter((t) => t.status === 'error'),
      ];
      const tabs = healthyFirst.slice(0, desiredWorkers);

      const photosMap = {};
      const enhancedList = [];
      let completed = 0;
      const total = taskQueue.length;
      const activeByTab = new Map();

      const formatParallelProgress = () => {
        const activeNums = Array.from(activeByTab.values())
          .map((n) => `#${n}`)
          .join(', ');
        return activeNums
          ? `Enhancing ${activeNums} in ${tabs.length} parallel tabs (${completed}/${total} done)...`
          : `Enhanced ${completed}/${total} photos in Insite Browser`;
      };

      // Strictly lock initial round 1:1 by serial order: Tab #1 -> Image #1, Tab #2 -> Image #2, ...
      const initialTasks = tabs.map(() => taskQueue.shift() || null);

      await Promise.all(
        tabs.map(async (tabObj, tIdx) => {
          let task = initialTasks[tIdx];
          while (task && !isRunAborted()) {
            task.attempts += 1;
            const posNum = task.posNum;
            activeByTab.set(tIdx + 1, posNum);
            emitInsiteProgress({
              kind: 'enhance',
              groupName,
              nodeId: resolvedNodeId,
              boxId: resolvedBoxId,
              canvasId: resolvedCanvasId,
              tabId: tabObj.id,
              tabIndex: tIdx + 1,
              completed,
              total,
              step: 'running',
              message: formatParallelProgress(),
            });
            const hintName = cleanListingCode
              ? `${cleanListingCode}-${posNum}.png`
              : `enhanced_${posNum}_${Date.now()}.png`;
            const res = await runChatGptPromptInInsiteTab(tabObj, {
              filePaths: [task.localPath],
              prompt: task.imgPrompt,
              expectImage: true,
              runToken: myRunToken,
              isRunCancelled: isRunAborted,
              filenameHint: hintName,
              listingCode: cleanListingCode,
              reuseSessionTabs: autoDeleteChat ? false : reuseSessionTabs,
              forceFreshChat: Boolean(autoDeleteChat) || task.attempts > 1 || Boolean(isResume) || tabObj.status === 'error',
              autoDeleteChat: Boolean(autoDeleteChat),
              groupName: groupName || 'Enhance IMG',
              nodeId: resolvedNodeId,
            });
            if (isRunAborted()) break;
            if (res?.ok && (res.imageUrl || res.dataUrl)) {
              const outUrl = res.imageUrl || res.dataUrl;
              photosMap[task.origPos] = outUrl;
              const existingIdx = enhancedList.findIndex((it) => it.position === posNum);
              const itemObj = {
                filename: res.filename || hintName,
                position: posNum,
                url: outUrl,
                backend_url: outUrl,
              };
              if (existingIdx >= 0) enhancedList[existingIdx] = itemObj;
              else enhancedList.push(itemObj);
              completed = Object.keys(photosMap).length;
              console.log(`[INSITE WORKER #${tIdx + 1}] ✓ Image #${posNum} downloaded as ${itemObj.filename} (${completed}/${total})`);
              activeByTab.delete(tIdx + 1);
              emitInsiteProgress({
                kind: 'enhance',
                groupName,
                nodeId: resolvedNodeId,
                boxId: resolvedBoxId,
                canvasId: resolvedCanvasId,
                tabId: tabObj.id,
                completed,
                total,
                photosMap: { ...photosMap },
                enhancedList: [...enhancedList].sort((a, b) => a.position - b.position),
                message: formatParallelProgress(),
              });
            } else {
              console.warn(`[INSITE WORKER #${tIdx + 1}] ✕ Image #${posNum} attempt ${task.attempts} failed:`, res?.error || 'unknown');
              if (task.attempts < 3 && res?.retryable !== false && !isRunAborted()) {
                taskQueue.push(task);
              }
              activeByTab.delete(tIdx + 1);
            }
            task = taskQueue.shift() || null;
          }
        })
      );

      enhancedList.sort((a, b) => a.position - b.position);
      const enhanceOk = !isRunAborted() && completed > 0;
      let allTabsClosed = false;
      if (enhanceOk && autoDeleteChat) {
        for (const t of tabs) {
          closeSingleInsiteTab(t.id);
        }
        allTabsClosed =
          activeInsiteRuns.size <= 1 &&
          (resolvedCanvasId
            ? !insiteSession.tabs.some((t) => t.canvasId === resolvedCanvasId)
            : insiteSession.tabs.length === 0);
        emitInsiteProgress({
          kind: 'enhance',
          groupName,
          nodeId: resolvedNodeId,
          boxId: resolvedBoxId,
          canvasId: resolvedCanvasId,
          completed,
          total,
          autoClosed: allTabsClosed,
          message: allTabsClosed
            ? `✓ Enhanced & downloaded ${completed}/${total} photos — chats deleted & browser closed!`
            : `✓ Enhanced & downloaded ${completed}/${total} photos — chats deleted!`,
        });
      }
      if (!enhanceOk) {
        emitInsiteProgress({
          kind: 'enhance',
          groupName,
          nodeId: resolvedNodeId,
          boxId: resolvedBoxId,
          canvasId: resolvedCanvasId,
          completed,
          total,
          step: 'error',
          message: isRunAborted()
            ? `Stopped [${groupName}]`
            : `❌ Enhance failed in Insite Browser (${completed}/${total}) [${groupName}]`,
        });
      }
      return { ok: enhanceOk, photosMap, enhancedList, completed, total, listingCode, allTabsClosed };
    } catch (err) {
      emitInsiteProgress({
        kind: 'enhance',
        groupName,
        nodeId: resolvedNodeId,
        boxId: resolvedBoxId,
        canvasId: resolvedCanvasId,
        step: 'error',
        message: `❌ ${err.message}`,
      });
      return { ok: false, error: err.message, photosMap: {}, enhancedList: [] };
    } finally {
      activeInsiteRuns.delete(runId);
      insiteActiveRunCount = Math.max(0, insiteActiveRunCount - 1);
      emitInsiteTabsState();
    }
  });

  ipcMain.handle('insite-tabs:run-hero', async (_event, payload) => {
    const myStopToken = insiteStopToken;
    const {
      profileKey,
      profileName,
      groupName = 'FB Hero',
      nodeId = '',
      boxId = '',
      boxLabel = '',
      canvasId = '',
      formatId = '',
      tabUrls,
      skipTab1 = false,
      condoName = '',
      initialPrompt = '',
      referenceImage = '',
      images = [],
      prefix = 'fb_hero',
      listingCode = '',
      autoDeleteChat = false,
    } = payload || {};
    const resolvedNodeId = String(nodeId || boxId || '').trim();
    const resolvedBoxId = String(boxId || nodeId || '').trim();
    const resolvedBoxLabel = String(boxLabel || groupName || 'FB Hero').trim();
    const resolvedCanvasId = String(canvasId || formatId || '').trim();
    const runId = `run_${insiteRunSeq++}`;
    const runEntry = {
      runId,
      nodeId: resolvedNodeId,
      boxId: resolvedBoxId,
      canvasId: resolvedCanvasId,
      groupName: String(groupName || 'FB Hero'),
      profileKey: String(profileKey || ''),
      kind: 'hero',
      cancelled: false,
    };
    const isRunAborted = () => runEntry.cancelled || myStopToken !== insiteStopToken;
    activeInsiteRuns.set(runId, runEntry);
    insiteActiveRunCount += 1;
    emitInsiteTabsState();

    try {
      const workerCount = skipTab1 ? 1 : 2;
      const allPoolTabs = await ensureInsiteTabsPool({
        profileKey,
        profileName,
        groupName,
        boxId: resolvedBoxId,
        boxLabel: resolvedBoxLabel,
        canvasId: resolvedCanvasId,
        platform: 'hero',
        tabUrls,
        workerCount,
        visible: true,
        preserveExistingTabs: false,
      });
      if (isRunAborted()) {
        return { ok: false, cancelled: true, error: 'Stopped by user' };
      }
      const tabs = allPoolTabs.filter((t) =>
        (!resolvedCanvasId || !t.canvasId || t.canvasId === resolvedCanvasId) &&
        (resolvedBoxId ? t.boxId === resolvedBoxId : t.groupName === groupName)
      );
      if (!Array.isArray(tabs) || tabs.length === 0) {
        return { ok: false, error: 'Could not open worker tab inside Insite Browser' };
      }
      const myRunToken = insiteRunToken;

      const reuseTabs = autoDeleteChat ? false : payload?.reuseSessionTabs !== false;
      let stage2Prompt = initialPrompt;
      if (!skipTab1 && tabs.length >= 2 && initialPrompt) {
        emitInsiteProgress({
          kind: 'hero',
          groupName,
          nodeId: resolvedNodeId,
          boxId: resolvedBoxId,
          canvasId: resolvedCanvasId,
          tabId: tabs[0].id,
          step: 'stage1_running',
          message: `Insite Tab #1: generating prompt for ${condoName || 'Hero'}...`,
        });
        const t1Res = await runChatGptPromptInInsiteTab(tabs[0], {
          filePaths: [],
          prompt: initialPrompt,
          expectImage: false,
          runToken: myRunToken,
          isRunCancelled: isRunAborted,
          timeoutMs: 90000,
          reuseSessionTabs: reuseTabs,
          forceFreshChat: Boolean(autoDeleteChat),
          autoDeleteChat: Boolean(autoDeleteChat),
          groupName,
          nodeId: resolvedNodeId,
        });
        if (t1Res?.ok && t1Res.text) {
          stage2Prompt = t1Res.text;
        }
      }

      if (isRunAborted()) {
        return { ok: false, cancelled: true, error: 'Stopped by user' };
      }

      const targetTab = (!skipTab1 && tabs.length >= 2) ? tabs[1] : tabs[0];
      if (resolvedCanvasId) {
        insiteSession.activeTabIdByCanvas[resolvedCanvasId] = targetTab.id;
      }
      if (!resolvedCanvasId || !insiteSession.visibleCanvasId || insiteSession.visibleCanvasId === resolvedCanvasId) {
        insiteSession.activeTabId = targetTab.id;
      }
      layoutInsiteActiveTab();
      emitInsiteTabsState();

      const rawAttachList = [referenceImage, ...images].filter(Boolean);
      const attachPaths = await materializeGroupImages(rawAttachList, false);
      if (rawAttachList.length > 0 && attachPaths.length === 0) {
        return { ok: false, error: 'Failed to prepare attached photos (check Drive link or local folder access)' };
      }

      emitInsiteProgress({
        kind: 'hero',
        groupName,
        nodeId: resolvedNodeId,
        boxId: resolvedBoxId,
        canvasId: resolvedCanvasId,
        tabId: targetTab.id,
        step: 'generating_image',
        message: `Insite Tab: attaching ${attachPaths.length} photo(s) & generating Hero image...`,
      });

      const safeCondo = String(condoName || 'Property').replace(/[^a-zA-Z0-9]+/g, '_');
      const finalFile = `${prefix}_${safeCondo}_${Date.now()}.png`;
      let genRes = await runChatGptPromptInInsiteTab(targetTab, {
        filePaths: attachPaths,
        prompt: stage2Prompt || `Generate a luxury real estate hero image for ${condoName || 'condominium'}.`,
        expectImage: true,
        runToken: myRunToken,
        isRunCancelled: isRunAborted,
        timeoutMs: 360000,
        filenameHint: finalFile,
        listingCode,
        condoName,
        reuseSessionTabs: reuseTabs,
        forceFreshChat: Boolean(autoDeleteChat),
        autoDeleteChat: Boolean(autoDeleteChat),
        groupName,
        nodeId: resolvedNodeId,
      });

      if (!genRes?.ok && genRes?.retryable && !isRunAborted()) {
        genRes = await runChatGptPromptInInsiteTab(targetTab, {
          filePaths: attachPaths,
          prompt: stage2Prompt || `Generate a luxury real estate hero image for ${condoName || 'condominium'}.`,
          expectImage: true,
          runToken: myRunToken,
          isRunCancelled: isRunAborted,
          timeoutMs: 360000,
          filenameHint: finalFile,
          listingCode,
          condoName,
          reuseSessionTabs: reuseTabs,
          forceFreshChat: true,
          autoDeleteChat: Boolean(autoDeleteChat),
          groupName,
          nodeId: resolvedNodeId,
        });
      }

      if (!genRes?.ok) {
        const errMsg = genRes?.error || (genRes?.cancelled ? 'Stopped by user' : 'Hero generation failed in Insite Browser');
        emitInsiteProgress({
          kind: 'hero',
          groupName,
          nodeId: resolvedNodeId,
          boxId: resolvedBoxId,
          canvasId: resolvedCanvasId,
          tabId: targetTab?.id,
          condoName,
          step: 'error',
          message: `❌ ${errMsg}`,
        });
        return { ok: false, error: errMsg };
      }

      const finalUrl = genRes.imageUrl || genRes.dataUrl;
      const resolvedFilename = genRes.filename || finalFile;
      let allTabsClosed = false;
      if (autoDeleteChat) {
        for (const t of tabs) {
          closeSingleInsiteTab(t.id);
        }
        allTabsClosed =
          activeInsiteRuns.size <= 1 &&
          (resolvedCanvasId
            ? !insiteSession.tabs.some((t) => t.canvasId === resolvedCanvasId)
            : insiteSession.tabs.length === 0);
      }
      emitInsiteProgress({
        kind: 'hero',
        groupName,
        nodeId: resolvedNodeId,
        boxId: resolvedBoxId,
        canvasId: resolvedCanvasId,
        tabId: targetTab.id,
        condoName,
        filename: resolvedFilename,
        localPath: genRes.localPath || '',
        step: 'completed',
        autoClosed: Boolean(autoDeleteChat && allTabsClosed),
        downloaded_image_url: finalUrl,
        downloaded_data_url: genRes.dataUrl || finalUrl,
        message: autoDeleteChat
          ? (allTabsClosed
            ? `✓ Hero downloaded & chat deleted — browser closed [${groupName}]!`
            : `✓ Hero downloaded & tab deleted [${groupName}]!`)
          : `✓ Hero image downloaded inside Insite Browser [${groupName}]!`,
      });

      return {
        ok: true,
        downloaded_image_url: finalUrl,
        downloaded_data_url: genRes.dataUrl || finalUrl,
        filename: resolvedFilename,
        localPath: genRes.localPath || '',
        allTabsClosed,
      };
    } catch (err) {
      emitInsiteProgress({
        kind: 'hero',
        groupName,
        nodeId: resolvedNodeId,
        boxId: resolvedBoxId,
        canvasId: resolvedCanvasId,
        condoName,
        step: 'error',
        message: `❌ ${err.message}`,
      });
      return { ok: false, error: err.message };
    } finally {
      activeInsiteRuns.delete(runId);
      insiteActiveRunCount = Math.max(0, insiteActiveRunCount - 1);
      emitInsiteTabsState();
    }
  });

  // ── Internal (Insite) Browser Social Autofill (Meta Business Suite, TikTok Studio, Facebook Group) ──
  ipcMain.handle('insite-tabs:social-autofill', async (_event, payload = {}) => {
    const {
      profileKey = 'default',
      profileName = 'Default',
      targetUrl = '',
      platform = 'auto',
      title = '',
      description = '',
      hashtags = [],
      imageUrls = [],
      autoFill = true,
      autoPublish = false,
      batchSize = 5,
      openOnly = false,
      reuseCurrentTab = true,
      forceReloadUrl = false,
      keepOpenOnPublish = false,
      uploadMode = 'serial',
      boxId = '',
      boxLabel = '',
      canvasId = '',
      formatId = '',
      batchItemId = '',
      dispatchId = '',
      bounds = null,
    } = payload || {};
    const resolvedCanvasId = String(canvasId || formatId || '').trim();

    const defaultUrlForPlatform = (plat) => {
      if (plat === 'tiktok') return 'https://www.tiktok.com/tiktokstudio/upload';
      if (plat === 'facebook_group') return 'https://www.facebook.com/';
      return 'https://business.facebook.com/latest/composer';
    };

    const resolvedUrl = String(targetUrl || '').trim() || defaultUrlForPlatform(platform);
    const delayMs = (ms) => new Promise((r) => setTimeout(r, ms));
    const myStopToken = insiteStopToken;
    let existingTab = null;
    const isAborted = () =>
      myStopToken !== insiteStopToken ||
      Boolean(existingTab?.closed) ||
      (existingTab?.view && existingTab.view.webContents.isDestroyed());
    const isMacPlatform = process.platform === 'darwin';

    const showOverlayBounds = resolveDefaultInsiteOverlayBounds(bounds);

    const normalizePlatformFromUrl = (urlStr, explicitPlat) => {
      if (explicitPlat && explicitPlat !== 'auto') return explicitPlat;
      const u = String(urlStr || '').toLowerCase();
      if (u.includes('tiktok.com')) return 'tiktok';
      if (u.includes('business.facebook.com')) return 'meta';
      if (u.includes('facebook.com')) return 'facebook_group';
      return 'meta';
    };

    let attachedHere = false;
    let targetWc = null;
    insiteActiveRunCount += 1;
    emitInsiteTabsState();

    try {
      const normalizedProfileKey = String(profileKey || insiteSession.profileKey || 'default');
      const normalizedProfileName = String(profileName || normalizedProfileKey);
      const targetPartition = getInsitePartition(normalizedProfileKey);
      const cleanBoxId = String(boxId || '').trim();
      const resolvedPlatHint = normalizePlatformFromUrl(resolvedUrl, platform);

      // Match strictly by profile partition + boxId (or hostname if no boxId) so parallel boxes never overwrite each other
      if (cleanBoxId) {
        existingTab =
          insiteSession.tabs.find(
            (t) =>
              t.partition === targetPartition &&
              t.boxId === cleanBoxId &&
              (!resolvedCanvasId || !t.canvasId || t.canvasId === resolvedCanvasId) &&
              t.view &&
              !t.view.webContents.isDestroyed()
          ) || null;
      }
      if (!existingTab && reuseCurrentTab && !cleanBoxId && insiteSession.tabs.length > 0) {
        const curActive = insiteSession.tabs.find((t) => t.id === insiteSession.activeTabId);
        if (
          curActive &&
          curActive.partition === targetPartition &&
          (!resolvedCanvasId || !curActive.canvasId || curActive.canvasId === resolvedCanvasId) &&
          curActive.view &&
          !curActive.view.webContents.isDestroyed()
        ) {
          const curUrl = (curActive.view.webContents.getURL() || '').toLowerCase();
          try {
            const wantHost = new URL(resolvedUrl).hostname.replace(/^www\./, '');
            const curHost = new URL(curUrl).hostname.replace(/^www\./, '');
            if (curHost && (curHost === wantHost || curHost.endsWith(`.${wantHost}`) || wantHost.endsWith(`.${curHost}`))) {
              existingTab = curActive;
            }
          } catch (_) { }
        }
      }

      let wasTabJustOpened = false;
      if (!existingTab) {
        wasTabJustOpened = true;
        const tabs = await ensureInsiteTabsPool({
          profileKey: normalizedProfileKey,
          profileName: normalizedProfileName,
          groupName: 'social-autofill',
          boxId: cleanBoxId,
          boxLabel: String(boxLabel || ''),
          canvasId: resolvedCanvasId,
          platform: resolvedPlatHint,
          tabUrls: [resolvedUrl],
          workerCount: 1,
          bounds: (!insiteSession.hasRendererBounds || bounds) ? showOverlayBounds : undefined,
          visible: !isInsiteCanvasMinimized(resolvedCanvasId),
          preserveExistingTabs: true,
        });
        existingTab =
          (cleanBoxId
            ? tabs.find((t) => t.partition === targetPartition && t.boxId === cleanBoxId)
            : null) ||
          tabs.find((t) => t.id === insiteSession.activeTabId) ||
          tabs[tabs.length - 1];
      } else {
        existingTab.profileKey = normalizedProfileKey;
        existingTab.profileName = normalizedProfileName;
        if (cleanBoxId) existingTab.boxId = cleanBoxId;
        if (boxLabel) existingTab.boxLabel = String(boxLabel);
        existingTab.platform = resolvedPlatHint;
        insiteSession.activeTabId = existingTab.id;
        insiteSession.profileKey = normalizedProfileKey;
        insiteSession.partition = targetPartition;
        const minHidden = isInsiteCanvasMinimized(resolvedCanvasId);
        if (!minHidden) {
          if (resolvedCanvasId) insiteSession.visibleCanvasId = resolvedCanvasId;
          insiteSession.visible = true;
        } else {
          insiteSession.visible = false;
        }
        if (!insiteSession.hasRendererBounds || bounds) {
          insiteSession.bounds = showOverlayBounds;
        }
        layoutInsiteActiveTab();
        emitInsiteTabsState();
      }

      if (!existingTab || !existingTab.view || existingTab.view.webContents.isDestroyed()) {
        return { ok: false, error: 'Failed to open Internal Browser tab' };
      }

      if (myStopToken !== insiteStopToken || existingTab.closed) {
        return { ok: false, error: 'Aborted' };
      }

      targetWc = existingTab.view.webContents;
      if (targetWc.__bolthavenReturnTimer) {
        clearTimeout(targetWc.__bolthavenReturnTimer);
        targetWc.__bolthavenReturnTimer = null;
      }
      if (forceReloadUrl && resolvedUrl && !wasTabJustOpened) {
        try {
          existingTab.status = 'running';
          existingTab.statusMessage = 'Loading next composer...';
          emitInsiteTabsState();
          await targetWc.loadURL(resolvedUrl).catch(() => { });
        } catch (_) { }
      }
      try {
        if (!isInsiteCanvasMinimized(resolvedCanvasId)) {
          if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
            mainWindow.show();
          }
          if (insiteSession.activeTabId === existingTab.id) {
            targetWc.focus();
          }
        }
      } catch (_) { }

      if (openOnly || !autoFill) {
        const openWaitStart = Date.now();
        while (targetWc.isLoading() && Date.now() - openWaitStart < 12000) {
          if (isAborted() || targetWc.isDestroyed()) return { ok: false, error: 'Aborted' };
          await delayMs(150);
        }
        existingTab.status = 'idle';
        existingTab.statusMessage = `Ready (${normalizedProfileName}) — click Fill when ready`;
        emitInsiteTabsState();
        emitInsiteProgress({
          kind: 'social_autofill',
          step: 'ready',
          tabId: existingTab.id,
          boxId: cleanBoxId,
          profileKey: normalizedProfileKey,
          profileName: normalizedProfileName,
          message: `Ready (${normalizedProfileName}) — click Fill when ready`,
        });
        return { ok: true, opened: true, filled: false, tabId: existingTab.id, url: targetWc.getURL() || resolvedUrl };
      }

      existingTab.status = 'running';
      existingTab.statusMessage = 'Preparing media & form...';
      emitInsiteTabsState();

      // Normalize & deduplicate URLs before materializing local files so duplicates are never uploaded
      const normalizeSocialImgKey = (rawU) => {
        const s = String(rawU || '').trim();
        if (!s) return '';
        if (s.startsWith('data:')) return `data:${s.length}:${s.slice(0, 64)}:${s.slice(-64)}`;
        try {
          const parsed = new URL(s, 'http://127.0.0.1');
          parsed.searchParams.delete('_cb');
          parsed.searchParams.delete('t');
          return parsed.toString();
        } catch {
          return s;
        }
      };
      const seenUrlKeys = new Set();
      const cleanImageUrls = [];
      for (const rawU of Array.isArray(imageUrls) ? imageUrls : []) {
        const s = String(rawU || '').trim();
        if (!s) continue;
        const k = normalizeSocialImgKey(s);
        if (seenUrlKeys.has(k)) continue;
        seenUrlKeys.add(k);
        cleanImageUrls.push(s);
      }
      const imagesPromise = cleanImageUrls.length > 0 ? materializeGroupImages(cleanImageUrls) : Promise.resolve([]);

      const loadWaitStart = Date.now();
      while (targetWc.isLoading() && Date.now() - loadWaitStart < 18000) {
        if (isAborted() || targetWc.isDestroyed()) return { ok: false, error: 'Aborted' };
        await delayMs(200);
      }
      await delayMs(600);
      if (isAborted() || targetWc.isDestroyed()) return { ok: false, error: 'Aborted' };

      const rawLocalPaths = await imagesPromise;
      const seenHashes = new Set();
      const localPaths = [];
      for (const fp of rawLocalPaths) {
        try {
          const buf = fs.readFileSync(fp);
          const hash = crypto.createHash('sha1').update(buf).digest('hex');
          if (seenHashes.has(hash)) continue;
          seenHashes.add(hash);
          localPaths.push(fp);
        } catch {
          localPaths.push(fp);
        }
      }
      const activeUrl = targetWc.getURL() || resolvedUrl;
      const effectivePlatform = normalizePlatformFromUrl(activeUrl, platform);

      emitInsiteProgress({
        kind: 'social_autofill',
        step: 'filling',
        message: `Filling ${effectivePlatform === 'tiktok' ? 'TikTok Studio' : effectivePlatform === 'facebook_group' ? 'Facebook Group' : 'Meta Business Suite'} (${localPaths.length} photo(s))...`,
      });

      if (!targetWc.debugger.isAttached()) {
        targetWc.debugger.attach('1.3');
        attachedHere = true;
      }

      const cdp = (method, params = {}) => targetWc.debugger.sendCommand(method, params);
      await cdp('Page.enable').catch(() => { });
      await cdp('DOM.enable').catch(() => { });
      await cdp('Runtime.enable').catch(() => { });

      const evalPage = async (expression) => {
        try {
          const r = await cdp('Runtime.evaluate', { expression, returnByValue: true });
          if (r?.exceptionDetails) {
            const msg = r.exceptionDetails?.exception?.description || r.exceptionDetails?.text || '';
            console.warn('[INSITE CDP EVAL ERR]', msg);
          } else if (r?.result && 'value' in r.result) {
            return r.result.value;
          }
        } catch (_) { }
        try {
          return await targetWc.executeJavaScript(expression);
        } catch (err) {
          console.warn('[INSITE EXECJS ERR]', err?.message || err);
          return null;
        }
      };

      const evalAcrossFrames = async (expression) => {
        const mainRes = await evalPage(expression);
        if (mainRes && (mainRes.found || mainRes === true)) return { res: mainRes, frame: targetWc.mainFrame };
        try {
          const frames = targetWc.mainFrame?.framesInSubtree || [];
          for (const frm of frames) {
            if (frm === targetWc.mainFrame) continue;
            try {
              const r = await frm.executeJavaScript(expression);
              if (r && (r.found || r === true)) return { res: r, frame: frm };
            } catch (_) { }
          }
        } catch (_) { }
        return { res: mainRes, frame: targetWc.mainFrame };
      };
      const cdpClick = async (x, y) => {
        const rx = Math.round(x);
        const ry = Math.round(y);
        await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rx, y: ry, button: 'none' }).catch(() => { });
        await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: rx, y: ry, button: 'left', clickCount: 1 });
        await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rx, y: ry, button: 'left', clickCount: 1 });
      };
      const clearEditorWithSelectAll = async () => {
        const mod = isMacPlatform ? 4 : 2;
        await cdp('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: mod, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: mod, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
        await delayMs(60);
        await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        await delayMs(80);
      };
      const showInPageToast = (msg, ok = true) =>
        targetWc.executeJavaScript(`
          (() => {
            const ex = document.getElementById('bolthaven-autofill-toast');
            if (ex) ex.remove();
            const t = document.createElement('div');
            t.id = 'bolthaven-autofill-toast';
            t.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:2147483647;background:${ok ? '#064E3B' : '#7F1D1D'};color:#F8FAFC;border:1px solid ${ok ? '#10B981' : '#EF4444'};border-radius:10px;padding:10px 14px;font-family:-apple-system,sans-serif;font-size:12px;font-weight:600;box-shadow:0 10px 25px rgba(0,0,0,0.45);pointer-events:none;';
            t.textContent = ${JSON.stringify(`BoltHaven: ${msg}`)};
            document.body.appendChild(t);
            setTimeout(() => t.remove(), 4500);
          })()
        `).catch(() => { });

      // Mirror Chrome Extension publish-click + return-to-composer tracking + Published URL capture
      const armInsitePublishWatcher = async (composerReturnUrl, effPlat) => {
        try {
          if (!targetWc || targetWc.isDestroyed()) return;
          await installPublishUrlHarvesterOnWc(targetWc, {
            boxId: String(boxId || ''),
            tabId: String(existingTab?.id || ''),
            canvasId: String(resolvedCanvasId || ''),
            batchItemId: String(batchItemId || ''),
            dispatchId: String(dispatchId || ''),
            platform: String(effPlat || ''),
          });
          if (!targetWc.__bolthavenPublishHooked) {
            targetWc.__bolthavenPublishHooked = true;
            targetWc.on('console-message', (_e, _lvl, msg) => {
              if (!String(msg || '').startsWith('__BOLTHAVEN_INSITE_PUBLISHED__')) return;
              try {
                const info = JSON.parse(String(msg).slice('__BOLTHAVEN_INSITE_PUBLISHED__'.length));
                const immediateUrl = String(targetWc.__bolthavenLastPublishedUrl || '').trim();
                if (!info.forceReturn) {
                  emitInsiteProgress({
                    kind: 'social_autofill',
                    step: 'published',
                    boxId: info.boxId || '',
                    tabId: info.tabId || '',
                    canvasId: info.canvasId || '',
                    batchItemId: info.batchItemId || '',
                    dispatchId: info.dispatchId || '',
                    via: info.via || 'publish_click',
                    platform: info.platform || '',
                    ...(immediateUrl ? { publishedUrl: immediateUrl, postUrl: immediateUrl } : {}),
                    message: `Published ✓ (${info.via || 'post'})`,
                  });
                } else {
                  emitInsiteProgress({
                    kind: 'social_autofill',
                    step: 'published',
                    boxId: info.boxId || '',
                    tabId: info.tabId || '',
                    canvasId: info.canvasId || '',
                    batchItemId: info.batchItemId || '',
                    dispatchId: info.dispatchId || '',
                    via: info.via || 'meta_confirmed',
                    platform: info.platform || '',
                    ...(immediateUrl ? { publishedUrl: immediateUrl, postUrl: immediateUrl } : {}),
                    message: `Published ✓ (${info.via || 'post'})`,
                  });
                }
                if (info.dispatchId || (info.boxId && info.batchItemId)) {
                  fetch('http://127.0.0.1:9224/dispatch-post/ack', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      id: info.dispatchId || '',
                      boxId: info.boxId || '',
                      batchItemId: info.batchItemId || '',
                      status: 'done',
                    }),
                  }).catch(() => { });
                }

                // Wait briefly for network/DOM published post URL BEFORE returning to Meta composer
                (async () => {
                  let capturedUrl = String(targetWc.__bolthavenLastPublishedUrl || '').trim();
                  if (!capturedUrl && !targetWc.isDestroyed()) {
                    const waitMs = info.forceReturn ? 3200 : 4200;
                    capturedUrl = await waitAndHarvestPublishedUrl(targetWc, info.platform || '', waitMs);
                  }
                  if (capturedUrl) {
                    emitInsiteProgress({
                      kind: 'social_autofill',
                      step: 'published_url',
                      boxId: info.boxId || '',
                      tabId: info.tabId || '',
                      canvasId: info.canvasId || '',
                      batchItemId: info.batchItemId || '',
                      dispatchId: info.dispatchId || '',
                      platform: info.platform || '',
                      publishedUrl: capturedUrl,
                      postUrl: capturedUrl,
                      via: info.via || 'post',
                      message: `Published ✓ (${info.via || 'post'})`,
                    });
                  }
                  if (info.returnUrl && info.platform === 'meta' && !info.keepOpenOnPublish && info.forceReturn) {
                    if (targetWc.__bolthavenReturnTimer) {
                      clearTimeout(targetWc.__bolthavenReturnTimer);
                    }
                    targetWc.__bolthavenReturnTimer = setTimeout(() => {
                      targetWc.__bolthavenReturnTimer = null;
                      try {
                        if (!targetWc.isDestroyed()) {
                          const curU = targetWc.getURL() || '';
                          if (info.forceReturn || (curU.includes('business.facebook.com') && !curU.includes('/latest/composer'))) {
                            targetWc.loadURL(info.returnUrl).catch(() => { });
                          }
                        }
                      } catch (_) { }
                    }, 900);
                  }
                })();
              } catch (_) { }
            });
          }

          await targetWc.executeJavaScript(`
            (() => {
              window.__bolthavenInsiteActiveMeta = ${JSON.stringify({
            boxId: String(boxId || ''),
            tabId: String(existingTab?.id || ''),
            canvasId: String(resolvedCanvasId || ''),
            batchItemId: String(batchItemId || ''),
            dispatchId: String(dispatchId || ''),
            platform: String(effPlat || ''),
            returnUrl: String(composerReturnUrl || ''),
            keepOpenOnPublish: Boolean(keepOpenOnPublish),
          })};
              if (window.__bolthavenInsiteWatcherInstalled) return;
              window.__bolthavenInsiteWatcherInstalled = true;
              const matchPublishBtn = (target) => {
                if (!target || typeof target.closest !== 'function') return null;
                const btn = target.closest('button, [role="button"], input[type="submit"]');
                if (!btn) return null;
                const aria = btn.getAttribute('aria-disabled') || '';
                if (btn.disabled || aria === 'true') return null;
                const rawText = (btn.innerText || btn.textContent || btn.value || btn.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().toLowerCase();
                if (!rawText || rawText.length > 36) return null;
                const pat = /^(publish|publish now|publish post|post|post now|schedule|schedule post|share now|เผยแพร่|โพสต์|ตั้งเวลา|တင်မည်|ပို့စ်တင်မည်)$/;
                if (!pat.test(rawText)) return null;
                if (btn.getAttribute('role') === 'switch' || btn.getAttribute('role') === 'tab' || btn.tagName === 'A') return null;
                return rawText;
              };
              document.addEventListener('click', (evt) => {
                const active = window.__bolthavenInsiteActiveMeta;
                if (!active) return;
                const lbl = matchPublishBtn(evt.target);
                if (!lbl) return;
                window.__bolthavenInsiteActiveMeta = null;
                if (window.__bolthavenBeginPublishCapture) {
                  window.__bolthavenBeginPublishCapture(active.platform);
                }
                console.log('__BOLTHAVEN_INSITE_PUBLISHED__' + JSON.stringify({ ...active, via: 'publish_click:' + lbl }));
                if (window.location.hostname.includes('business.facebook.com') && active.returnUrl) {
                  let done = false;
                  const obs = new MutationObserver(() => {
                    if (done) return;
                    const txt = document.body?.innerText || '';
                    if (txt.includes('Your post is published') || txt.includes('Your post was scheduled')) {
                      done = true;
                      obs.disconnect();
                      console.log('__BOLTHAVEN_INSITE_PUBLISHED__' + JSON.stringify({ ...active, via: 'meta_confirmed', forceReturn: true }));
                    }
                  });
                  obs.observe(document.body, { childList: true, subtree: true });
                  setTimeout(() => obs.disconnect(), 22000);
                }
              }, true);
            })()
          `).catch(() => { });
        } catch (_) { }
      };

      // Auto Publish & Close helper shared by Meta, TikTok, and Facebook Group
      const performAutoPublishAndClose = async (effPlat) => {
        if (!autoPublish || isAborted() || targetWc.isDestroyed()) return false;
        try {
          emitInsiteProgress({
            kind: 'social_autofill',
            step: 'publishing',
            boxId,
            batchItemId,
            dispatchId,
            message: 'Waiting for uploads to finish before Publish...',
          });

          // 1. Wait up to 20s for any media upload spinners to clear
          const spinStart = Date.now();
          while (Date.now() - spinStart < 20000) {
            if (isAborted() || targetWc.isDestroyed()) return false;
            const busyCount = await evalPage(`(() => {
              const root = document.querySelector('[data-pagelet="BusinessComposerLayoutContainer"], [role="dialog"]') || document;
              return root.querySelectorAll('[role="progressbar"], [aria-busy="true"]').length;
            })()`);
            if (!busyCount) break;
            await delayMs(350);
          }

          // 2. Find enabled Publish / Post primary button (up to 12s)
          const findPublishBtnScript = `(() => {
            const pat = /^(publish|publish now|publish post|post|post now|share now|เผยแพร่|โพสต์|တင်မည်|ပို့စ်တင်မည်)$/;
            const cands = Array.from(document.querySelectorAll('button, [role="button"], input[type="submit"]'));
            const scored = [];
            for (const btn of cands) {
              if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') continue;
              if (btn.getAttribute('role') === 'switch' || btn.getAttribute('role') === 'tab' || btn.tagName === 'A') continue;
              if (btn.closest('[aria-hidden="true"], nav, header')) continue;
              const r = btn.getBoundingClientRect();
              if (r.width < 44 || r.height < 24) continue;
              const txt = (btn.innerText || btn.textContent || btn.value || btn.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().toLowerCase();
              if (!txt || txt.length > 36 || !pat.test(txt)) continue;
              let score = 0;
              if (btn.closest('[data-pagelet="BusinessComposerLayoutContainer"], [data-surface*="bizweb_create_post"], [role="dialog"]')) score += 40;
              if (/^publish$|^publish now$|^post$/.test(txt)) score += 25;
              const bg = window.getComputedStyle(btn).backgroundColor || '';
              if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') score += 10;
              scored.push({ btn, score, txt, r });
            }
            scored.sort((a, b) => b.score - a.score);
            const best = scored[0];
            if (!best) return null;
            best.btn.scrollIntoView({ block: 'center', behavior: 'instant' });
            const r2 = best.btn.getBoundingClientRect();
            return { x: Math.round(r2.left + r2.width / 2), y: Math.round(r2.top + r2.height / 2), label: best.txt };
          })()`;

          let pubBtn = null;
          const btnWaitStart = Date.now();
          while (Date.now() - btnWaitStart < 12000) {
            if (isAborted() || targetWc.isDestroyed()) return false;
            pubBtn = await evalPage(findPublishBtnScript);
            if (pubBtn) break;
            await delayMs(350);
          }

          if (!pubBtn) {
            await showInPageToast('Publish button not ready — please publish manually', false);
            return false;
          }

          emitInsiteProgress({
            kind: 'social_autofill',
            step: 'publishing',
            boxId,
            batchItemId,
            dispatchId,
            message: `Clicking ${pubBtn.label}...`,
          });

          await beginPublishUrlCaptureOnWc(targetWc, {
            boxId: String(boxId || ''),
            tabId: String(existingTab?.id || ''),
            canvasId: String(resolvedCanvasId || ''),
            batchItemId: String(batchItemId || ''),
            dispatchId: String(dispatchId || ''),
            platform: String(effPlat || ''),
          });
          const preClickUrl = targetWc.getURL() || '';
          await cdpClick(pubBtn.x, pubBtn.y);
          await showInPageToast(`Auto-clicked "${pubBtn.label}" — publishing...`, true);

          // 3. Wait for confirmation / navigation / dialog close (min 3s settle, max 20s)
          const pubConfirmStart = Date.now();
          let confirmed = false;
          while (Date.now() - pubConfirmStart < 20000) {
            if (isAborted() || targetWc.isDestroyed()) break;
            const elapsed = Date.now() - pubConfirmStart;
            const curU = targetWc.getURL() || '';
            const state = await evalPage(`(() => {
              const txt = (document.body?.innerText || '').toLowerCase();
              const hasConfirm =
                txt.includes('your post is published') ||
                txt.includes('your post was scheduled') ||
                txt.includes('post published') ||
                txt.includes('your video is being uploaded') ||
                txt.includes('your photos are being uploaded') ||
                txt.includes('published successfully');
              const dlgOpen = Boolean(Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => d.querySelector('[contenteditable="true"][role="textbox"]')));
              return { hasConfirm, dlgOpen };
            })()`);

            if (state?.hasConfirm) {
              confirmed = true;
              break;
            }
            if (effPlat === 'facebook_group' && elapsed > 2500 && !state?.dlgOpen) {
              confirmed = true;
              break;
            }
            if (elapsed > 2500 && curU && curU !== preClickUrl && !curU.includes('/latest/composer')) {
              confirmed = true;
              break;
            }
            if (elapsed >= 6000 && effPlat === 'meta') {
              // On Meta, if a few seconds elapsed after clicking Publish without error banner, let closing complete cleanly
              confirmed = true;
              break;
            }
            await delayMs(400);
          }

          // Harvest published post URL BEFORE detaching/closing tab
          const harvestedUrl = await waitAndHarvestPublishedUrl(targetWc, effPlat, 3200);

          if (dispatchId || (boxId && batchItemId)) {
            await fetch('http://127.0.0.1:9224/dispatch-post/ack', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                id: dispatchId || '',
                boxId: boxId || '',
                batchItemId: batchItemId || '',
                status: 'done',
              }),
            }).catch(() => { });
          }

          if (attachedHere && targetWc && !targetWc.isDestroyed() && targetWc.debugger.isAttached()) {
            try { targetWc.debugger.detach(); } catch (_) { }
            attachedHere = false;
          }

          const closedTabId = existingTab?.id;
          if (!keepOpenOnPublish) {
            if (closedTabId) {
              closeSingleInsiteTab(closedTabId);
            } else {
              closeAllInsiteTabs(resolvedCanvasId);
            }
          }
          emitInsiteProgress({
            kind: 'social_autofill',
            step: 'published',
            autoClosed:
              !keepOpenOnPublish &&
              (resolvedCanvasId
                ? !insiteSession.tabs.some((t) => t.canvasId === resolvedCanvasId)
                : insiteSession.tabs.length === 0),
            platform: effPlat,
            tabId: closedTabId || '',
            boxId,
            canvasId: resolvedCanvasId,
            batchItemId,
            dispatchId,
            ...(harvestedUrl ? { publishedUrl: harvestedUrl, postUrl: harvestedUrl } : {}),
            via: `auto_publish:${pubBtn.label}`,
            message: keepOpenOnPublish
              ? (confirmed ? 'Published ✓ — loading next post...' : 'Publish triggered — loading next post...')
              : (confirmed ? 'Published ✓ — tab closed' : 'Publish triggered — tab closed'),
          });
          return { ok: true, publishedUrl: harvestedUrl || '' };
        } catch (pubErr) {
          console.warn('[INSITE AUTO PUBLISH ERR]', pubErr?.message || pubErr);
          return false;
        }
      };

      const cleanHashtags = (Array.isArray(hashtags) ? hashtags : []).map((h) => String(h || '').trim()).filter(Boolean);
      const normalizedDesc = String(description || '').trim();

      // ════════════════════════════════════════════════════════════════════════
      // PLATFORM 1: META BUSINESS SUITE
      // ════════════════════════════════════════════════════════════════════════
      if (effectivePlatform === 'meta') {
        const fullText = [
          normalizedDesc,
          cleanHashtags.length > 0 ? cleanHashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ') : '',
        ].filter(Boolean).join('\n\n');

        const detectMetaEditorScript = `(() => {
          const collectRoots = () => {
            const roots = [{ doc: document, frameOffsetX: 0, frameOffsetY: 0, frameLabel: 'main' }];
            const walkShadow = (rootNode, ox, oy, label) => {
              try {
                for (const el of rootNode.querySelectorAll('*')) {
                  if (el.shadowRoot) {
                    roots.push({ doc: el.shadowRoot, frameOffsetX: ox, frameOffsetY: oy, frameLabel: label + '>shadow' });
                    walkShadow(el.shadowRoot, ox, oy, label + '>shadow');
                  }
                }
              } catch (_) {}
            };
            walkShadow(document, 0, 0, 'main');
            Array.from(document.querySelectorAll('iframe')).forEach((ifr, idx) => {
              try {
                const idoc = ifr.contentDocument;
                if (idoc) {
                  const ir = ifr.getBoundingClientRect();
                  roots.push({ doc: idoc, frameOffsetX: ir.left, frameOffsetY: ir.top, frameLabel: 'iframe#' + idx });
                  walkShadow(idoc, ir.left, ir.top, 'iframe#' + idx);
                }
              } catch (_) {}
            });
            return roots;
          };

          const roots = collectRoots();
          const diag = [];
          const scored = [];

          for (const rCtx of roots) {
            const { doc, frameOffsetX, frameOffsetY, frameLabel } = rCtx;
            const seen = new Set();
            const els = [];
            const pushEl = (el) => { if (el && !seen.has(el)) { seen.add(el); els.push(el); } };
            doc.querySelectorAll('[contenteditable], [role="textbox"], [aria-multiline="true"], textarea, input[type="text"], [data-lexical-editor], [data-slate-editor]').forEach(pushEl);
            try { doc.querySelectorAll('div, span, p').forEach((el) => { if (el.isContentEditable) pushEl(el); }); } catch (_) {}

            for (const el of els) {
              const rect = el.getBoundingClientRect();
              const st = window.getComputedStyle(el);
              const isHidden = rect.width < 10 || rect.height < 10 || st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0' || Boolean(el.closest('[aria-hidden="true"]'));
              const ariaLabel = el.getAttribute('aria-label') || '';
              const placeholder = el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || el.getAttribute('aria-placeholder') || '';
              const role = el.getAttribute('role') || '';
              const ce = el.getAttribute('contenteditable');
              const isMultiline = el.getAttribute('aria-multiline') === 'true';
              const insidePostDetails = Boolean(el.closest('[data-surface*="lib:bizweb_create_post:post_details"]'));
              const insideComposer = Boolean(el.closest('[data-pagelet="BusinessComposerLayoutContainer"], [data-surface*="bizweb_create_post:left_panel"], [data-surface*="bizweb_create_post"]'));
              const insidePreview = Boolean(el.closest('[data-surface*="preview"]'));
              const isGrammarly = el.tagName === 'GRAMMARLY-EXTENSION' || Boolean(el.closest('grammarly-extension'));

              diag.push({
                frame: frameLabel,
                tag: el.tagName,
                role,
                ce,
                w: Math.round(rect.width),
                h: Math.round(rect.height),
                hidden: isHidden,
                insidePostDetails,
                insideComposer,
                insidePreview,
                aria: ariaLabel.slice(0, 30),
              });

              if (isHidden || insidePreview || isGrammarly) continue;
              if (el.type === 'search') continue;
              if (role === 'combobox' && !isMultiline && !el.isContentEditable && rect.height < 36) continue;
              if (rect.width < 90 || rect.height < 12) continue;

              const isEditable = el.isContentEditable || ce === 'true' || ce === '' || el.tagName === 'TEXTAREA' || role === 'textbox' || isMultiline;
              if (!isEditable) continue;

              let score = 0;
              if (insidePostDetails) score += 60;
              if (insideComposer) score += 30;
              if (el.classList.contains('notranslate') || el.classList.contains('_5rpu')) score += 25;
              if (el.querySelector && el.querySelector('[data-contents="true"]')) score += 25;
              if (el.hasAttribute('data-lexical-editor') || el.hasAttribute('data-slate-editor')) score += 20;
              if (role === 'textbox' || isMultiline) score += 15;
              if (rect.width >= 200) score += 15;
              if (rect.width >= 250 && rect.height >= 40 && el.tagName !== 'INPUT') score += 20;
              const labelHint = (ariaLabel + ' ' + placeholder).toLowerCase();
              if (/search|collaborator|username|page url/.test(labelHint)) score -= 80;
              if (el.tagName === 'INPUT') score -= 40;

              if (score > 0 || insideComposer) {
                scored.push({ el, score, frameOffsetX, frameOffsetY, frameLabel });
              }
            }
          }

          // Fallback: find editor right under the "Text" heading in Post details card
          if (scored.length === 0) {
            for (const rCtx of roots) {
              const labels = Array.from(rCtx.doc.querySelectorAll('div, span, label, h3, h4')).filter((n) => /^text$/i.test((n.textContent || '').trim()));
              for (const lbl of labels) {
                let box = lbl.parentElement;
                for (let d = 0; d < 4 && box; d++) {
                  const ed = box.querySelector('[contenteditable="true"], textarea, [role="textbox"]');
                  if (ed && !ed.closest('[data-surface*="preview"]')) {
                    const r = ed.getBoundingClientRect();
                    if (r.width >= 120 && r.height >= 16) {
                      scored.push({ el: ed, score: 50, frameOffsetX: rCtx.frameOffsetX, frameOffsetY: rCtx.frameOffsetY, frameLabel: rCtx.frameLabel + ':text-fallback' });
                      break;
                    }
                  }
                  box = box.parentElement;
                }
              }
            }
          }

          scored.sort((a, b) => b.score - a.score);
          const best = scored[0] || null;
          if (!best) {
            return { found: false, url: location.href, cands: diag.slice(0, 15), iframes: document.querySelectorAll('iframe').length };
          }
          best.el.scrollIntoView({ block: 'center' });
          const r = best.el.getBoundingClientRect();
          return {
            found: true,
            score: best.score,
            frame: best.frameLabel,
            x: best.frameOffsetX + r.left + Math.min(40, r.width / 2),
            y: best.frameOffsetY + r.top + Math.min(14, r.height / 2),
            hasText: (best.el.innerText || best.el.textContent || best.el.value || '').trim().length > 0,
          };
        })()`;

        const detectMetaEditor = async () => {
          const { res } = await evalAcrossFrames(detectMetaEditorScript);
          return res;
        };

        // Wait up to 16s for Meta Composer editor/media surface if freshly opened
        let editorInfo = null;
        const waitMetaStart = Date.now();
        while (Date.now() - waitMetaStart < 16000) {
          if (isAborted()) return { ok: false, error: 'Aborted' };
          editorInfo = await detectMetaEditor();
          if (editorInfo?.found) break;
          // Also break early if Add photo/video button is already visible (composer loaded)
          const hasAddBtn = await evalPage(`Boolean(Array.from(document.querySelectorAll('div[role="button"], button, span')).find(n => /^add photo\\/video$|^add photos$/i.test((n.textContent || '').trim())))`);
          if (hasAddBtn && Date.now() - waitMetaStart > 3500) break;
          await delayMs(400);
        }

        if (!editorInfo?.found) {
          console.warn('[INSITE META DIAG]', JSON.stringify(editorInfo));
        }

        const fillMetaTextNow = async (info) => {
          if (!info?.found || !fullText) return false;
          await cdpClick(info.x, info.y);
          await delayMs(120);
          if (info.hasText) {
            await clearEditorWithSelectAll();
          }
          const lines = fullText.split('\n');
          for (let li = 0; li < lines.length; li++) {
            if (lines[li]) await cdp('Input.insertText', { text: lines[li] });
            if (li < lines.length - 1) {
              await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
              await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
            }
          }
          await delayMs(250);
          const firstLine = fullText.split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, 20) || '';
          const verified = await evalPage(`(() => {
            const root = document.querySelector('[data-pagelet="BusinessComposerLayoutContainer"]') || document;
            const cands = Array.from(root.querySelectorAll('[contenteditable="true"], [role="textbox"], textarea')).filter(el => !el.closest('[data-surface*="preview"]'));
            return cands.some((ed) => {
              const raw = (ed.innerText || ed.textContent || ed.value || '');
              return ${JSON.stringify(firstLine)} ? raw.includes(${JSON.stringify(firstLine)}) : raw.trim().length > 0;
            });
          })()`);
          return Boolean(verified);
        };

        // 1. Fill Text FIRST (if composer editor detected)
        let textFilled = false;
        if (fullText) {
          if (!editorInfo?.found) {
            await evalPage(`(() => {
              const pd = document.querySelector('[data-surface*="lib:bizweb_create_post:post_details"]') || document;
              const trig = Array.from(pd.querySelectorAll('div[role="button"], button, span')).find(n => /^text$|^write a post/i.test((n.textContent || '').trim()));
              if (trig) (trig.closest('[role="button"], button') || trig).click();
            })()`);
            await delayMs(400);
            editorInfo = await detectMetaEditor();
          }
          if (editorInfo?.found) {
            emitInsiteProgress({ kind: 'social_autofill', step: 'filling_text', message: 'Meta: filling caption...' });
            textFilled = await fillMetaTextNow(editorInfo);
          }
        }

        // 2. Always attempt Media Upload (even if text failed earlier) with per-photo tracking
        let attachedCount = 0;
        if (localPaths.length > 0) {
          await cdp('Page.setInterceptFileChooserDialog', { enabled: true }).catch(() => { });
          let chooserParams = null;
          const onDbgEvent = (_ev, method, params) => {
            if (method === 'Page.fileChooserOpened') {
              chooserParams = { mode: params?.mode || '', backendNodeId: params?.backendNodeId || 0 };
            }
          };
          targetWc.debugger.on('message', onDbgEvent);

          const countMetaThumbs = () => evalPage(`(() => {
            const root = document.querySelector('[data-surface*="lib:bizweb_create_post:media"]') || document.querySelector('[data-surface*="bizweb_create_post:left_panel"]') || document;
            return {
              mediaEls: root.querySelectorAll('img, video, [style*="background-image"]').length,
              progressEls: root.querySelectorAll('[role="progressbar"], [aria-busy="true"]').length,
            };
          })()`);

          const waitThumbs = async (beforeCount, timeoutMs = 18000) => {
            const st = Date.now();
            let sawProg = false;
            while (Date.now() - st < (sawProg ? 35000 : timeoutMs)) {
              const snap = await countMetaThumbs();
              if (snap?.progressEls > 0) sawProg = true;
              if ((snap?.mediaEls || 0) > beforeCount) return { afterCount: snap.mediaEls, sawProg };
              await delayMs(300);
            }
            const f = await countMetaThumbs();
            return { afterCount: f?.mediaEls || beforeCount, sawProg };
          };

          const findMediaInputObjId = async () => {
            const r = await cdp('Runtime.evaluate', {
              expression: `(() => {
                const s = document.querySelector('[data-surface*="lib:bizweb_create_post:media"]');
                if (s) {
                  const inp = s.querySelector('input[type="file"]');
                  if (inp && inp.isConnected) return inp;
                }
                return null;
              })()`,
              returnByValue: false,
            }).catch(() => null);
            return r?.result?.objectId || null;
          };

          const uploadMetaFilesOnce = async (filesList) => {
            chooserParams = null;
            const directId = await findMediaInputObjId();
            if (directId) {
              await cdp('DOM.setFileInputFiles', { objectId: directId, files: filesList });
              return true;
            }
            const btnInfo = await evalPage(`(() => {
              const composer = document.querySelector('[data-pagelet="BusinessComposerLayoutContainer"]') || document;
              const mediaSurf = composer.querySelector('[data-surface*="lib:bizweb_create_post:media"]') || composer;
              const cands = Array.from(mediaSurf.querySelectorAll('div[role="button"], button, span'));
              const el = cands.find(n => /^add photo\\/video$|^add photos$/i.test((n.textContent || '').trim()))
                || cands.find(n => /add photo\\/video|add photo/i.test((n.textContent || '').trim()));
              const btn = el ? (el.closest('[role="button"], button') || el) : null;
              if (!btn) return null;
              btn.scrollIntoView({ block: 'center', behavior: 'instant' });
              const r = btn.getBoundingClientRect();
              const prevTexts = Array.from(document.querySelectorAll('[role="menuitem"], [role="menu"] [role="button"], [role="dialog"] [role="button"], div[role="button"], button')).map(n => (n.textContent || '').trim()).filter(Boolean);
              return { x: r.left + r.width / 2, y: r.top + r.height / 2, beforeInputs: document.querySelectorAll('input[type="file"]').length, prevTexts };
            })()`);
            if (!btnInfo) return false;
            await cdpClick(btnInfo.x, btnInfo.y);
            await delayMs(200);

            const ps = Date.now();
            while (Date.now() - ps < 2500) {
              if (chooserParams?.backendNodeId) {
                await cdp('DOM.setFileInputFiles', { backendNodeId: chooserParams.backendNodeId, files: filesList });
                return true;
              }
              const objRes = await cdp('Runtime.evaluate', {
                expression: `(() => {
                  const s = document.querySelector('[data-surface*="lib:bizweb_create_post:media"]');
                  if (s) { const i = s.querySelector('input[type="file"]'); if (i && i.isConnected) return i; }
                  const all = Array.from(document.querySelectorAll('input[type="file"]'));
                  if (all.length > ${btnInfo.beforeInputs}) return all[all.length - 1];
                  return null;
                })()`,
                returnByValue: false,
              }).catch(() => null);
              if (objRes?.result?.objectId) {
                await cdp('DOM.setFileInputFiles', { objectId: objRes.result.objectId, files: filesList });
                return true;
              }
              const menuPt = await evalPage(`(() => {
                const prev = new Set(${JSON.stringify(btnInfo.prevTexts || [])});
                const nodes = Array.from(document.querySelectorAll('[role="menuitem"], [role="option"], div[role="button"], button'));
                for (const n of nodes) {
                  const r = n.getBoundingClientRect();
                  if (r.width <= 0 || r.height <= 0 || n.closest('[aria-hidden="true"]')) continue;
                  const lbl = (n.getAttribute('aria-label') || n.textContent || '').trim();
                  if (!lbl || lbl.length > 80) continue;
                  if (/video|reel|template|story|cancel|close/.test(lbl.toLowerCase())) continue;
                  if (Math.hypot((r.left + r.width / 2) - ${btnInfo.x}, (r.top + r.height / 2) - ${btnInfo.y}) < 12) continue;
                  if (!prev.has(lbl) && /(upload from desktop|upload photo|add photo|from computer|from device)/i.test(lbl)) {
                    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
                  }
                }
                return null;
              })()`);
              if (menuPt) {
                await cdpClick(menuPt.x, menuPt.y);
                await delayMs(350);
                if (chooserParams?.backendNodeId) {
                  await cdp('DOM.setFileInputFiles', { backendNodeId: chooserParams.backendNodeId, files: filesList });
                  return true;
                }
                const postRes = await cdp('Runtime.evaluate', {
                  expression: `(() => {
                    const m = document.querySelector('[role="menu"] input[type="file"], [role="dialog"] input[type="file"]');
                    if (m) return m;
                    const s = document.querySelector('[data-surface*="lib:bizweb_create_post:media"] input[type="file"]');
                    return s || null;
                  })()`,
                  returnByValue: false,
                }).catch(() => null);
                if (postRes?.result?.objectId) {
                  await cdp('DOM.setFileInputFiles', { objectId: postRes.result.objectId, files: filesList });
                  return true;
                }
              }
              await delayMs(150);
            }
            return false;
          };

          try {
            if (uploadMode === 'parallel') {
              const bSnap = await countMetaThumbs();
              emitInsiteProgress({ kind: 'social_autofill', step: 'uploading_media', current: 0, total: localPaths.length, message: `Meta: uploading ${localPaths.length} photos...` });
              const okUp = await uploadMetaFilesOnce(localPaths);
              if (okUp) {
                await waitThumbs(bSnap?.mediaEls || 0);
                attachedCount = localPaths.length;
                emitInsiteProgress({ kind: 'social_autofill', step: 'uploading_media', current: attachedCount, total: localPaths.length, message: `Meta: uploaded ${attachedCount}/${localPaths.length} photos` });
              }
            } else {
              for (let idx = 0; idx < localPaths.length; idx++) {
                if (isAborted()) break;
                emitInsiteProgress({ kind: 'social_autofill', step: 'uploading_media', current: idx + 1, total: localPaths.length, message: `Meta: uploading photo ${idx + 1}/${localPaths.length}...` });
                const bSnap = await countMetaThumbs();
                let okOne = await uploadMetaFilesOnce([localPaths[idx]]);
                if (!okOne) {
                  await delayMs(700);
                  okOne = await uploadMetaFilesOnce([localPaths[idx]]);
                }
                if (!okOne) break;
                const snapRes = await waitThumbs(bSnap?.mediaEls || 0, 15000);
                if (snapRes.afterCount > (bSnap?.mediaEls || 0) || snapRes.sawProg) attachedCount++;
                await delayMs(220);
              }
            }
          } finally {
            targetWc.debugger.removeListener('message', onDbgEvent);
            await cdp('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => { });
          }
        }

        // Retry text once after media upload if text failed before media
        if (fullText && !textFilled) {
          await delayMs(450);
          const retryInfo = await detectMetaEditor();
          if (retryInfo?.found) {
            textFilled = await fillMetaTextNow(retryInfo);
          }
        }

        const okMeta = Boolean(textFilled || attachedCount > 0);
        const msgMeta = okMeta
          ? `Filled Meta (${attachedCount}/${localPaths.length} photos${textFilled ? ' + caption' : ''})`
          : 'Could not find Meta Composer fields — open Meta Create Post page first';
        await showInPageToast(msgMeta, okMeta);
        if (okMeta) {
          emitInsiteProgress({
            kind: 'social_autofill',
            step: 'filled',
            platform: 'meta',
            attachedCount,
            totalImages: localPaths.length,
            textFilled,
            boxId,
            batchItemId,
            dispatchId,
            message: msgMeta,
          });
          if (autoPublish) {
            const autoRes = await performAutoPublishAndClose('meta');
            const autoDone = Boolean(autoRes);
            return {
              ok: true,
              platform: 'meta',
              attachedCount,
              textFilled,
              published: autoDone,
              autoClosed: autoDone,
              ...(autoRes?.publishedUrl ? { publishedUrl: autoRes.publishedUrl } : {}),
            };
          }
          await armInsitePublishWatcher(activeUrl || resolvedUrl, 'meta');
        } else {
          emitInsiteProgress({
            kind: 'social_autofill',
            step: 'error',
            platform: 'meta',
            attachedCount,
            totalImages: localPaths.length,
            textFilled,
            boxId,
            batchItemId,
            dispatchId,
            message: msgMeta,
          });
        }
        return { ok: okMeta, platform: 'meta', attachedCount, textFilled, error: okMeta ? undefined : msgMeta };
      }

      // ════════════════════════════════════════════════════════════════════════
      // PLATFORM 2: TIKTOK STUDIO (2-Step + CDP #Hashtag Tokenization)
      // ════════════════════════════════════════════════════════════════════════
      if (effectivePlatform === 'tiktok') {
        const findTikTokDetails = () => evalPage(`(() => {
          const titleInput = document.querySelector('input[placeholder*="title" i]') || document.querySelector('textarea[placeholder*="title" i]');
          const editors = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter((el) => {
            if (titleInput && (el === titleInput || el.contains(titleInput) || titleInput.contains(el))) return false;
            const r = el.getBoundingClientRect();
            return r.width > 120 && r.height >= 16;
          });
          const descEditor = editors.find((el) => {
            const ct = (el.closest('div[class*="editor" i], div[class*="caption" i], div[class*="desc" i]')?.textContent || el.parentElement?.textContent || '').toLowerCase();
            const aria = (el.getAttribute('aria-label') || el.getAttribute('data-placeholder') || '').toLowerCase();
            return ct.includes('writing a long description') || aria.includes('description') || ct.includes('hashtags');
          }) || editors.sort((a, b) => (b.getBoundingClientRect().width * b.getBoundingClientRect().height) - (a.getBoundingClientRect().width * a.getBoundingClientRect().height))[0] || null;
          if (!titleInput && !descEditor) return null;
          let coords = null;
          if (descEditor) {
            descEditor.scrollIntoView({ block: 'center' });
            const rect = descEditor.getBoundingClientRect();
            coords = { x: Math.round(rect.left + Math.min(rect.width * 0.25, 80)), y: Math.round(rect.top + Math.min(rect.height * 0.5, 24)) };
          }
          return { hasTitle: Boolean(titleInput), hasDesc: Boolean(descEditor), coords };
        })()`);

        const findTikTokPhotoInputObjId = async () => {
          const res = await cdp('Runtime.evaluate', {
            expression: `(() => {
              const all = Array.from(document.querySelectorAll('input[type="file"]'));
              const nonVid = all.filter((el) => {
                const a = (el.getAttribute('accept') || '').toLowerCase();
                return !(a.includes('video') && !/image|jpg|jpeg|png|webp/.test(a));
              });
              return nonVid.find((el) => /image|jpg|jpeg|png|webp/.test((el.getAttribute('accept') || '').toLowerCase())) || nonVid[0] || null;
            })()`,
            returnByValue: false,
          }).catch(() => null);
          return res?.result?.objectId || null;
        };

        // Wait for TikTok upload surface to mount before checking details/inputs
        const ttReadyStart = Date.now();
        while (Date.now() - ttReadyStart < 12000) {
          if (isAborted()) return { ok: false, error: 'Aborted' };
          const hasSurface = await evalPage(`Boolean(document.querySelector('input[type="file"]') || Array.from(document.querySelectorAll('button, div[role="tab"], span')).find(el => (el.textContent || '').trim() === 'Photos'))`);
          if (hasSurface) break;
          await delayMs(300);
        }

        let details = await findTikTokDetails();
        let attachedCount = 0;

        // TikTok photo count + busy state (uploaded photo thumbnails & upload progress)
        const probeTikTokUploads = () => evalPage(`(() => {
          const root = document.querySelector('[class*="upload" i][class*="container" i], [class*="photo-editor" i], [class*="image-list" i], main') || document;
          const uploadedImgs = Array.from(root.querySelectorAll('img')).filter((img) => {
            if (img.closest('header, nav, [class*="avatar" i], [class*="sidebar" i]')) return false;
            const src = (img.currentSrc || img.src || '').toLowerCase();
            if (!src || src.startsWith('data:image/svg')) return false;
            const r = img.getBoundingClientRect();
            return r.width >= 36 && r.height >= 36 && r.width <= 320;
          });
          const allComplete = uploadedImgs.every((img) => img.complete && img.naturalWidth > 0);
          const busyEls = document.querySelectorAll('[role="progressbar"], [aria-busy="true"], [class*="uploading" i], [class*="progress" i] [class*="bar" i], [class*="loading" i][class*="photo" i], [class*="spinner" i]').length;
          const bodyTxt = (document.body?.innerText || '').toLowerCase();
          const uploadingTxt = /(?:^|\\s)(?:uploading|processing\\s*\\d|\\d{1,3}%)(?:\\s|$)/.test(bodyTxt);
          return { thumbs: uploadedImgs.length, allComplete, busy: busyEls > 0 || uploadingTxt };
        })()`);

        const waitTikTokBatchSettled = async (expectedMinThumbs, timeoutMs = 45000) => {
          const st = Date.now();
          let stableHits = 0;
          await delayMs(1200);
          while (Date.now() - st < timeoutMs) {
            if (isAborted()) return false;
            const snap = await probeTikTokUploads();
            const enough = (snap?.thumbs || 0) >= expectedMinThumbs;
            const loaded = snap?.allComplete !== false;
            if (!snap?.busy && loaded && enough) {
              stableHits += 1;
              if (stableHits >= 2) return true;
            } else if (!snap?.busy && loaded && Date.now() - st > 18000 && (snap?.thumbs || 0) > 0) {
              stableHits += 1;
              if (stableHits >= 3) return true;
            } else {
              stableHits = 0;
            }
            await delayMs(500);
          }
          return false;
        };

        const tikTokBatchSize = Math.max(1, Math.min(35, Number(batchSize) || 5));
        const tikTokBatches = [];
        for (let i = 0; i < localPaths.length; i += tikTokBatchSize) {
          tikTokBatches.push(localPaths.slice(i, i + tikTokBatchSize));
        }

        for (let bIdx = 0; bIdx < tikTokBatches.length; bIdx++) {
          if (isAborted()) return { ok: false, error: 'Aborted' };
          const batch = tikTokBatches[bIdx];
          const rangeStart = attachedCount + 1;
          const rangeEnd = attachedCount + batch.length;
          emitInsiteProgress({
            kind: 'social_autofill',
            step: 'uploading_media',
            platform: 'tiktok',
            boxId,
            batchItemId,
            dispatchId,
            current: rangeStart - 1,
            total: localPaths.length,
            batchIndex: bIdx + 1,
            totalBatches: tikTokBatches.length,
            message: `TikTok: uploading ${rangeStart}-${rangeEnd} of ${localPaths.length} (batch ${bIdx + 1}/${tikTokBatches.length})...`,
          });

          if (!details) {
            // Step 1A: First batch on initial upload screen — switch to "Photos" tab
            await evalPage(`(() => {
              const tab = Array.from(document.querySelectorAll('button, div[role="tab"], span')).find(el => (el.textContent || '').trim() === 'Photos');
              if (tab) tab.click();
            })()`);
            await delayMs(500);
          } else {
            // Wait briefly if previous upload is still finalizing before attaching next batch
            const preWait = Date.now();
            while (Date.now() - preWait < 10000) {
              const s = await probeTikTokUploads();
              if (!s?.busy && s?.allComplete !== false) break;
              await delayMs(400);
            }
          }

          let inpObjId = await findTikTokPhotoInputObjId();
          if (!inpObjId) {
            // Try clicking the "+" / Add photos control on the Details editor to mount an input
            await evalPage(`(() => {
              const btn = Array.from(document.querySelectorAll('button, div[role="button"], span')).find((el) => {
                const t = (el.textContent || el.getAttribute('aria-label') || '').trim().toLowerCase();
                return t === '+' || t === 'add' || t.includes('add photo') || t.includes('add image');
              });
              if (btn) (btn.closest('button, [role="button"]') || btn).click();
            })()`);
            await delayMs(600);
            inpObjId = await findTikTokPhotoInputObjId();
          }
          if (!inpObjId) {
            await showInPageToast(`Could not find TikTok photo uploader for batch ${bIdx + 1}`, false);
            break;
          }

          // Clear previous input selection value so React onChange triggers cleanly for every new batch without reusing stale files
          await cdp('Runtime.callFunctionOn', {
            objectId: inpObjId,
            functionDeclaration: 'function() { try { this.value = ""; } catch (_) {} }',
          }).catch(() => { });

          const beforeSnap = await probeTikTokUploads();
          await cdp('DOM.setFileInputFiles', { objectId: inpObjId, files: batch });
          attachedCount += batch.length;

          if (!details) {
            const waitDetStart = Date.now();
            while (Date.now() - waitDetStart < 35000) {
              if (isAborted()) return { ok: false, error: 'Aborted' };
              details = await findTikTokDetails();
              if (details) break;
              await delayMs(450);
            }
          }

          // Wait until this batch's uploaded photos settle before uploading next batch
          await waitTikTokBatchSettled((beforeSnap?.thumbs || 0) + batch.length);
          emitInsiteProgress({
            kind: 'social_autofill',
            step: 'uploading_media',
            platform: 'tiktok',
            boxId,
            batchItemId,
            dispatchId,
            current: attachedCount,
            total: localPaths.length,
            batchIndex: bIdx + 1,
            totalBatches: tikTokBatches.length,
            message: `TikTok: uploaded ${attachedCount}/${localPaths.length} photos`,
          });
          await showInPageToast(`Uploaded ${attachedCount}/${localPaths.length} photos`, true);
          if (bIdx < tikTokBatches.length - 1) await delayMs(800);
        }

        // Step 2: Fill Title
        let titleFilled = false;
        const cleanTitle = String(title || '').trim().slice(0, 90);
        if (details?.hasTitle && cleanTitle) {
          titleFilled = await evalPage(`(() => {
            const inp = document.querySelector('input[placeholder*="title" i]') || document.querySelector('textarea[placeholder*="title" i]');
            if (!inp) return false;
            const proto = inp.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
            const desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && desc.set) desc.set.call(inp, ${JSON.stringify(cleanTitle)});
            else inp.value = ${JSON.stringify(cleanTitle)};
            if (inp._valueTracker) inp._valueTracker.setValue('');
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
          })()`);
        }

        // Step 3: Fill Description + Tokenized #Hashtags via CDP
        let descFilled = false;
        details = await findTikTokDetails();
        if (details?.coords && (normalizedDesc || cleanHashtags.length > 0)) {
          await cdpClick(details.coords.x, details.coords.y);
          await delayMs(120);
          await clearEditorWithSelectAll();

          if (normalizedDesc) {
            const lines = normalizedDesc.split(/\r?\n/);
            for (let li = 0; li < lines.length; li++) {
              if (lines[li]) await cdp('Input.insertText', { text: lines[li] });
              if (li < lines.length - 1) {
                await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
              }
            }
          }

          if (cleanHashtags.length > 0) {
            await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
            await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
            await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
            await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });

            for (let hi = 0; hi < cleanHashtags.length; hi++) {
              if (isAborted()) break;
              const cleanTag = cleanHashtags[hi].replace(/^#+/, '').trim();
              if (!cleanTag) continue;
              const tag = `#${cleanTag}`;
              if (hi > 0) {
                await cdp('Input.insertText', { text: ' ' });
                await delayMs(70);
              }
              await cdp('Input.insertText', { text: tag });
              let ddReady = false;
              const popStart = Date.now();
              while (Date.now() - popStart < 1800) {
                ddReady = await evalPage(`(() => {
                  const opt = document.querySelector('[class*="hashtag" i] [role="option"], [class*="mention" i] [role="option"], [role="listbox"] [role="option"]');
                  if (opt && !opt.closest('[class*="history" i]')) {
                    const r = opt.getBoundingClientRect();
                    if (r.width > 40 && r.height > 16) return true;
                  }
                  return false;
                })()`);
                if (ddReady) break;
                await delayMs(100);
              }
              if (ddReady) {
                await delayMs(90);
                await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                await delayMs(200);
              } else {
                await cdp('Input.insertText', { text: ' ' });
                await delayMs(90);
              }
            }
          }
          descFilled = true;
        }

        const okTik = Boolean(attachedCount > 0 || titleFilled || descFilled);
        const msgTik = okTik
          ? `Filled TikTok (${attachedCount} photos${titleFilled ? ' + title' : ''}${descFilled ? ' + desc' : ''})`
          : 'Could not find TikTok Studio upload/details fields';
        await showInPageToast(msgTik, okTik);
        if (okTik) {
          emitInsiteProgress({
            kind: 'social_autofill',
            step: 'filled',
            platform: 'tiktok',
            attachedCount,
            totalImages: localPaths.length,
            textFilled: Boolean(titleFilled || descFilled),
            boxId,
            batchItemId,
            dispatchId,
            message: msgTik,
          });
          if (autoPublish) {
            const autoRes = await performAutoPublishAndClose('tiktok');
            const autoDone = Boolean(autoRes);
            return {
              ok: true,
              platform: 'tiktok',
              attachedCount,
              titleFilled,
              descFilled,
              published: autoDone,
              autoClosed: autoDone,
              ...(autoRes?.publishedUrl ? { publishedUrl: autoRes.publishedUrl } : {}),
            };
          }
          await armInsitePublishWatcher(activeUrl || resolvedUrl, 'tiktok');
        } else {
          emitInsiteProgress({
            kind: 'social_autofill',
            step: 'error',
            platform: 'tiktok',
            attachedCount,
            totalImages: localPaths.length,
            textFilled: Boolean(titleFilled || descFilled),
            boxId,
            batchItemId,
            dispatchId,
            message: msgTik,
          });
        }
        return { ok: okTik, platform: 'tiktok', attachedCount, titleFilled, descFilled, error: okTik ? undefined : msgTik };
      }

      // ════════════════════════════════════════════════════════════════════════
      // PLATFORM 3: FACEBOOK GROUP / FEED
      // ════════════════════════════════════════════════════════════════════════
      const fullFbText = [
        normalizedDesc,
        cleanHashtags.length > 0 ? cleanHashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ') : '',
      ].filter(Boolean).join('\n\n');

      // Open Create Post dialog if not open yet
      const dlgInfo = await evalPage(`(() => {
        const dlg = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
          const ed = d.querySelector('[contenteditable="true"][role="textbox"], [contenteditable="true"]');
          return ed && ed.getBoundingClientRect().width > 120;
        });
        if (dlg) {
          const ed = dlg.querySelector('[contenteditable="true"][role="textbox"], [contenteditable="true"]');
          const r = ed.getBoundingClientRect();
          return { open: true, x: r.left + 40, y: r.top + 16 };
        }
        const trig = Array.from(document.querySelectorAll('div[role="button"], button, span')).find((el) => {
          const t = (el.textContent || '').trim().toLowerCase();
          return t.startsWith('write something') || t.includes('what\'s on your mind') || t.includes('create a public post');
        });
        if (trig) {
          const btn = trig.closest('[role="button"], button') || trig;
          btn.click();
        }
        return { open: false };
      })()`);

      let fbEditor = dlgInfo?.open ? dlgInfo : null;
      if (!fbEditor) {
        const ws = Date.now();
        while (Date.now() - ws < 8000) {
          fbEditor = await evalPage(`(() => {
            const dlg = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
              const ed = d.querySelector('[contenteditable="true"][role="textbox"], [contenteditable="true"]');
              return ed && ed.getBoundingClientRect().width > 120;
            });
            if (!dlg) return null;
            const ed = dlg.querySelector('[contenteditable="true"][role="textbox"], [contenteditable="true"]');
            const r = ed.getBoundingClientRect();
            return { x: r.left + 40, y: r.top + 16 };
          })()`);
          if (fbEditor) break;
          await delayMs(350);
        }
      }

      let fbTextOk = false;
      if (fbEditor && fullFbText) {
        await cdpClick(fbEditor.x, fbEditor.y);
        await delayMs(120);
        const lines = fullFbText.split('\n');
        for (let li = 0; li < lines.length; li++) {
          if (lines[li]) await cdp('Input.insertText', { text: lines[li] });
          if (li < lines.length - 1) {
            await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
            await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
          }
        }
        fbTextOk = true;
      }

      let fbImgsOk = 0;
      if (localPaths.length > 0) {
        const objRes = await cdp('Runtime.evaluate', {
          expression: `(() => {
            const dlg = Array.from(document.querySelectorAll('div[role="dialog"]')).find(d => d.querySelector('input[type="file"]'));
            if (dlg) return dlg.querySelector('input[type="file"]');
            return document.querySelector('input[type="file"][accept*="image"]') || document.querySelector('input[type="file"]') || null;
          })()`,
          returnByValue: false,
        }).catch(() => null);
        if (objRes?.result?.objectId) {
          await cdp('DOM.setFileInputFiles', { objectId: objRes.result.objectId, files: localPaths });
          fbImgsOk = localPaths.length;
        }
      }

      const okFb = Boolean(fbTextOk || fbImgsOk > 0);
      const msgFb = okFb
        ? `Filled Facebook (${fbImgsOk} photos${fbTextOk ? ' + caption' : ''})`
        : 'Could not find Facebook composer dialog';
      await showInPageToast(msgFb, okFb);
      if (okFb) {
        emitInsiteProgress({
          kind: 'social_autofill',
          step: 'filled',
          platform: 'facebook_group',
          attachedCount: fbImgsOk,
          totalImages: localPaths.length,
          textFilled: fbTextOk,
          boxId,
          batchItemId,
          dispatchId,
          message: msgFb,
        });
        if (autoPublish) {
          const autoRes = await performAutoPublishAndClose('facebook_group');
          const autoDone = Boolean(autoRes);
          return {
            ok: true,
            platform: 'facebook_group',
            attachedCount: fbImgsOk,
            textFilled: fbTextOk,
            published: autoDone,
            autoClosed: autoDone,
            ...(autoRes?.publishedUrl ? { publishedUrl: autoRes.publishedUrl } : {}),
          };
        }
        await armInsitePublishWatcher(activeUrl || resolvedUrl, 'facebook_group');
      } else {
        emitInsiteProgress({
          kind: 'social_autofill',
          step: 'error',
          platform: 'facebook_group',
          attachedCount: fbImgsOk,
          totalImages: localPaths.length,
          textFilled: fbTextOk,
          boxId,
          batchItemId,
          dispatchId,
          message: msgFb,
        });
      }
      return { ok: okFb, platform: 'facebook_group', attachedCount: fbImgsOk, textFilled: fbTextOk, error: okFb ? undefined : msgFb };
    } catch (err) {
      if (existingTab) {
        existingTab.status = 'error';
        existingTab.statusMessage = err?.message || 'Internal autofill failed';
      }
      return { ok: false, error: err?.message || 'Internal autofill failed' };
    } finally {
      if (existingTab && existingTab.status === 'running') {
        existingTab.status = 'idle';
      }
      if (attachedHere && targetWc && !targetWc.isDestroyed() && targetWc.debugger.isAttached()) {
        try { targetWc.debugger.detach(); } catch (_) { }
      }
      insiteActiveRunCount = Math.max(0, insiteActiveRunCount - 1);
      emitInsiteTabsState();
    }
  });

  // ── Internal (Insite) Browser Marketplace Autofill & Publish (runs inside the unified InsiteMultiTabOverlay) ──
  ipcMain.handle('insite-tabs:marketplace-autofill', async (_event, payload = {}) => {
    const {
      profileKey = '',
      profileName = '',
      boxId = 'default',
      boxLabel = 'FB Marketplace',
      canvasId = '',
      formatId = '',
      targetUrl = 'https://www.facebook.com/marketplace',
      cookies,
      autoFill = true,
      fillOnly = false,
      bounds = null,
      marketplacePayload = {},
      postAsType: rawPostAsType,
      pageId: rawPageId,
      pageName: rawPageName,
    } = payload || {};

    const cleanBoxId = String(boxId || 'default').trim() || 'default';
    const resolvedCanvasId = String(canvasId || formatId || '').trim();
    const resolvedUrl = String(targetUrl || '').trim() || 'https://www.facebook.com/marketplace';
    const isGroupDestination = /facebook\.com\/groups\//i.test(resolvedUrl);
    const postAsType =
      isGroupDestination && (rawPostAsType === 'page' || marketplacePayload?.postAsType === 'page')
        ? 'page'
        : 'account';
    const pageId = postAsType === 'page' ? String(rawPageId || marketplacePayload?.pageId || '').trim() : '';
    const pageName = postAsType === 'page' ? String(rawPageName || marketplacePayload?.pageName || '').trim() : '';
    const rawProfKey = String(profileKey || '').trim();
    const resolvedProfKey = rawProfKey || `mp_${cleanBoxId}`;
    const resolvedProfName = String(profileName || rawProfKey || boxLabel || 'FB Account').trim();
    const basePartition = getMarketplaceSessionPartition(cleanBoxId, rawProfKey);
    const targetPartition = getMarketplaceSessionPartition(cleanBoxId, rawProfKey, postAsType, pageId);

    const showOverlayBounds = resolveDefaultInsiteOverlayBounds(bounds);
    const canShowNow =
      !insiteSession.rendererFocusCanvasId ||
      !resolvedCanvasId ||
      insiteSession.rendererFocusCanvasId === resolvedCanvasId;

    insiteActiveRunCount += 1;
    emitInsiteTabsState();

    let targetTab = null;
    try {
      // If user toggled Account <-> Page for this box on a Group URL, close any stale tab on the old identity partition
      const staleTabs = insiteSession.tabs.filter(
        (t) =>
          t.boxId === cleanBoxId &&
          t.platform === 'marketplace' &&
          (!resolvedCanvasId || !t.canvasId || t.canvasId === resolvedCanvasId) &&
          t.partition !== targetPartition
      );
      for (const oldTab of staleTabs) {
        closeSingleInsiteTab(oldTab.id);
      }

      const ses = session.fromPartition(targetPartition);
      try { ses.setUserAgent(getCleanChromeUserAgent(ses)); } catch (_) { }

      let existingFbCookies = await ses.cookies.get({ domain: 'facebook.com' }).catch(() => []);
      let alreadyHasAuth =
        existingFbCookies.some((c) => c.name === 'c_user' && c.value) &&
        existingFbCookies.some((c) => c.name === 'xs' && c.value);

      if (!alreadyHasAuth && targetPartition !== basePartition) {
        const baseSes = session.fromPartition(basePartition);
        const baseFbCookies = await baseSes.cookies.get({ domain: 'facebook.com' }).catch(() => []);
        if (baseFbCookies.some((c) => c.name === 'c_user' && c.value) && baseFbCookies.some((c) => c.name === 'xs' && c.value)) {
          await applyPartitionCookies(ses, baseFbCookies.filter((c) => c && c.name !== 'i_user'));
          existingFbCookies = await ses.cookies.get({ domain: 'facebook.com' }).catch(() => []);
          alreadyHasAuth =
            existingFbCookies.some((c) => c.name === 'c_user' && c.value) &&
            existingFbCookies.some((c) => c.name === 'xs' && c.value);
        }
      }

      if (!alreadyHasAuth && rawProfKey && typeof syncChromeProfileCookiesIfNeeded === 'function') {
        await syncChromeProfileCookiesIfNeeded(rawProfKey, resolvedProfName, false, resolvedUrl).catch(() => { });
        if (targetPartition !== basePartition) {
          const baseSes = session.fromPartition(basePartition);
          const syncedBase = await baseSes.cookies.get({ domain: 'facebook.com' }).catch(() => []);
          if (syncedBase.length > 0) {
            await applyPartitionCookies(ses, syncedBase.filter((c) => c && c.name !== 'i_user'));
          }
        }
        existingFbCookies = await ses.cookies.get({ domain: 'facebook.com' }).catch(() => []);
        alreadyHasAuth =
          existingFbCookies.some((c) => c.name === 'c_user' && c.value) &&
          existingFbCookies.some((c) => c.name === 'xs' && c.value);
      }

      const incomingCookiesClean = Array.isArray(cookies) ? cookies.filter((c) => c && c.name !== 'i_user') : [];
      const incomingCUser = incomingCookiesClean.length > 0
        ? String(incomingCookiesClean.find((c) => c && c.name === 'c_user' && c.value)?.value || '')
        : '';
      const existingCUser = String(existingFbCookies.find((c) => c.name === 'c_user' && c.value)?.value || '');
      if (incomingCookiesClean.length > 0 && (!alreadyHasAuth || (incomingCUser && incomingCUser !== existingCUser))) {
        await applyPartitionCookies(ses, incomingCookiesClean);
        await ses.cookies.flushStore().catch(() => { });
      }

      let identitySwitched = false;
      if (isGroupDestination) {
        const idRes = await ensurePartitionPostingIdentity(ses, { postAsType, pageId, pageName }).catch(() => ({ switched: false }));
        identitySwitched = Boolean(idRes?.switched);
      }

      targetTab = insiteSession.tabs.find(
        (t) =>
          t.partition === targetPartition &&
          t.boxId === cleanBoxId &&
          (!resolvedCanvasId || !t.canvasId || t.canvasId === resolvedCanvasId) &&
          t.view &&
          !t.view.webContents.isDestroyed()
      ) || null;

      const effectiveLabel =
        isGroupDestination && postAsType === 'page' && pageName
          ? `${resolvedProfName} · ${pageName}`
          : resolvedProfName;

      if (!targetTab) {
        const tabs = await ensureInsiteTabsPool({
          profileKey: resolvedProfKey,
          profileName: effectiveLabel,
          partition: targetPartition,
          groupName: 'social-autofill',
          boxId: cleanBoxId,
          boxLabel: String(boxLabel || 'FB Marketplace'),
          canvasId: resolvedCanvasId,
          platform: 'marketplace',
          tabUrls: [resolvedUrl],
          workerCount: 1,
          bounds: (!insiteSession.hasRendererBounds || bounds) ? showOverlayBounds : undefined,
          cookies: incomingCookiesClean.length > 0 && !alreadyHasAuth ? incomingCookiesClean : undefined,
          visible: canShowNow,
          preserveExistingTabs: true,
        });
        if (isGroupDestination) {
          await ensurePartitionPostingIdentity(ses, { postAsType, pageId, pageName }).catch(() => { });
        }
        targetTab =
          tabs.find((t) => t.partition === targetPartition && t.boxId === cleanBoxId && (!resolvedCanvasId || t.canvasId === resolvedCanvasId)) ||
          tabs.find((t) => resolvedCanvasId && t.id === insiteSession.activeTabIdByCanvas[resolvedCanvasId]) ||
          tabs.find((t) => t.id === insiteSession.activeTabId) ||
          tabs[tabs.length - 1] ||
          null;
      } else {
        targetTab.profileKey = resolvedProfKey;
        targetTab.profileName = effectiveLabel;
        targetTab.boxId = cleanBoxId;
        targetTab.boxLabel = String(boxLabel || targetTab.boxLabel || 'FB Marketplace');
        if (resolvedCanvasId && !targetTab.canvasId) {
          targetTab.canvasId = resolvedCanvasId;
        }
        targetTab.platform = 'marketplace';
        if (resolvedCanvasId) {
          insiteSession.activeTabIdByCanvas[resolvedCanvasId] = targetTab.id;
        }
        if (bounds && resolvedCanvasId) {
          insiteSession.boundsByCanvas[resolvedCanvasId] = showOverlayBounds;
        }
        if (canShowNow && !isInsiteCanvasMinimized(resolvedCanvasId)) {
          insiteSession.activeTabId = targetTab.id;
          insiteSession.profileKey = resolvedProfKey;
          insiteSession.partition = targetPartition;
          if (resolvedCanvasId) insiteSession.visibleCanvasId = resolvedCanvasId;
          insiteSession.visible = true;
          if (!insiteSession.hasRendererBounds || bounds) {
            insiteSession.bounds = showOverlayBounds;
          }
        } else {
          insiteSession.activeTabId = targetTab.id;
          insiteSession.profileKey = resolvedProfKey;
          insiteSession.partition = targetPartition;
        }
        layoutInsiteActiveTab();
        emitInsiteTabsState();

        if (!fillOnly || identitySwitched) {
          targetTab.url = resolvedUrl;
          await targetTab.view.webContents.loadURL(resolvedUrl).catch(() => { });
        }
      }

      if (!targetTab || !targetTab.view || targetTab.view.webContents.isDestroyed()) {
        return { ok: false, status: 'error', error: 'Failed to open Marketplace tab in Internal Browser.' };
      }

      try {
        if (canShowNow && !isInsiteCanvasMinimized(resolvedCanvasId)) {
          if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
            mainWindow.show();
          }
          if (insiteSession.activeTabId === targetTab.id) {
            targetTab.view.webContents.focus();
          }
        }
      } catch (_) { }

      if (!autoFill) {
        targetTab.status = 'idle';
        targetTab.statusMessage = `Ready (${resolvedProfName}) — click Fill Marketplace when ready`;
        emitInsiteTabsState();
        emitInsiteProgress({
          kind: 'social_autofill',
          platform: 'marketplace',
          step: 'ready',
          marketplaceStage: 'idle',
          tabId: targetTab.id,
          boxId: cleanBoxId,
          canvasId: targetTab.canvasId || resolvedCanvasId,
          message: targetTab.statusMessage,
        });
        return {
          ok: true,
          opened: true,
          filled: false,
          status: 'idle',
          tabId: targetTab.id,
          boxId: cleanBoxId,
          url: targetTab.view.webContents.getURL() || resolvedUrl,
        };
      }

      return await runMarketplaceAutofillOnEntry(targetTab, marketplacePayload || {}, { isInsite: true });
    } catch (err) {
      if (targetTab) {
        targetTab.status = 'error';
        targetTab.statusMessage = err?.message || 'Marketplace autofill failed';
      }
      return { ok: false, status: 'error', boxId: cleanBoxId, error: err?.message || 'Marketplace autofill failed' };
    } finally {
      if (targetTab && targetTab.status === 'running') {
        targetTab.status = 'idle';
      }
      insiteActiveRunCount = Math.max(0, insiteActiveRunCount - 1);
      emitInsiteTabsState();
    }
  });

  ipcMain.handle('insite-tabs:marketplace-publish', async (_event, payload = {}) => {
    const cleanBoxId = String(payload?.boxId || '').trim();
    const cleanTabId = String(payload?.tabId || '').trim();
    const resolvedCanvasId = String(payload?.canvasId || payload?.formatId || '').trim();
    const targetTab =
      (cleanTabId ? insiteSession.tabs.find((t) => t.id === cleanTabId) : null) ||
      (cleanBoxId
        ? insiteSession.tabs.find(
            (t) => t.boxId === cleanBoxId && (!resolvedCanvasId || !t.canvasId || t.canvasId === resolvedCanvasId)
          )
        : null) ||
      (resolvedCanvasId && insiteSession.activeTabIdByCanvas[resolvedCanvasId]
        ? insiteSession.tabs.find((t) => t.id === insiteSession.activeTabIdByCanvas[resolvedCanvasId])
        : null) ||
      insiteSession.tabs.find((t) => t.id === insiteSession.activeTabId) ||
      null;

    if (!targetTab || !targetTab.view || targetTab.view.webContents.isDestroyed()) {
      return { ok: false, error: 'Marketplace tab not active' };
    }
    const wc = targetTab.view.webContents;
    try {
      await beginPublishUrlCaptureOnWc(wc, {
        boxId: targetTab.boxId || cleanBoxId,
        tabId: targetTab.id,
        canvasId: targetTab.canvasId || resolvedCanvasId,
        platform: 'marketplace',
      });
      const res = await wc.executeJavaScript(`
        (() => {
          const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter((d) => d.getClientRects().length > 0);
          const activeDialog = dialogs.slice().reverse().find((d) => {
            const t = (d.innerText || '').toLowerCase();
            return t.includes('property for sale') || t.includes('home for sale') || t.includes('number of bedrooms') || t.includes('property description');
          });
          const scope = activeDialog || document;
          const btns = Array.from(scope.querySelectorAll('[aria-label="Publish"], [aria-label="Post"], [aria-label="Next"], div[role="button"], button'));
          for (const b of btns) {
            const t = (b.textContent || '').trim().toLowerCase();
            const aria = (b.getAttribute('aria-label') || '').trim().toLowerCase();
            const disabled = b.getAttribute('aria-disabled') === 'true' || b.disabled;
            if (!disabled && (t === 'publish' || aria === 'publish' || (activeDialog && (t === 'post' || aria === 'post')))) {
              b.click();
              return { ok: true, action: 'publish' };
            }
          }
          return { ok: false, error: 'Publish button not ready yet' };
        })()
      `);
      if (res?.ok) {
        const publishedUrl = await waitAndHarvestPublishedUrl(wc, 'marketplace', 4200);
        targetTab.status = 'done';
        targetTab.statusMessage = 'Published listing ✓';
        emitInsiteProgress({
          kind: 'social_autofill',
          platform: 'marketplace',
          step: 'published',
          marketplaceStage: 'published',
          tabId: targetTab.id,
          boxId: targetTab.boxId || cleanBoxId,
          canvasId: targetTab.canvasId || resolvedCanvasId,
          ...(publishedUrl ? { publishedUrl, postUrl: publishedUrl } : {}),
          message: targetTab.statusMessage,
        });
        emitInsiteTabsState();
        if (publishedUrl) res.publishedUrl = publishedUrl;
      }
      return res;
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  const electron = require('electron');
  if (electron.nativeTheme) {
    electron.nativeTheme.themeSource = 'dark';
  }

  if (process.platform === 'darwin' && app.dock) {
    const iconPath = path.join(__dirname, 'icon.png');
    if (fs.existsSync(iconPath)) {
      app.dock.setIcon(iconPath);
    }
  }

  await createWindow();

  const attachMainReloadCleanup = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.on('did-start-navigation', (details) => {
      if (!details?.isMainFrame || details?.isSameDocument) return;
      logInsiteLifecycle('mainWindow:full-navigation', { url: details?.url || '' });
      closeAllInsiteTabs();
      closeActiveGroupView();
    });
    mainWindow.webContents.on('render-process-gone', () => {
      logInsiteLifecycle('mainWindow:render-process-gone');
      closeAllInsiteTabs();
      closeActiveGroupView();
    });
  };
  attachMainReloadCleanup();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow().then(attachMainReloadCleanup).catch(() => { });
    } else if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
