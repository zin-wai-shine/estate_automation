const { app, BrowserWindow, WebContentsView, shell, Menu, ipcMain, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');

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
  } catch (_) {}
  return { width: 1480, height: 940 };
}

function saveWindowState() {
  if (!mainWindow) return;
  try {
    const bounds = mainWindow.getBounds();
    fs.writeFileSync(getWindowStateFile(), JSON.stringify(bounds), 'utf8');
  } catch (_) {}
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
    mainWindow = null;
  });

  // Open external links (e.g. Facebook URLs, external sites) in system browser,
  // except the built-in Facebook Login window which opens as an in-app BrowserWindow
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
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Watch the built-in Facebook login window for authenticated cookies and sync to backend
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
            const payload = JSON.stringify({
              cookies: cookies.map((c) => ({
                name: c.name,
                value: c.value,
                domain: c.domain,
                path: c.path || '/',
                secure: Boolean(c.secure),
                httpOnly: Boolean(c.httpOnly),
                sameSite: c.sameSite === 'no_restriction' ? 'None' : c.sameSite === 'strict' ? 'Strict' : 'Lax',
              })),
            });
            const req = http.request(
              'http://localhost:8085/api/social/facebook/browser/import-cookies',
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Content-Length': Buffer.byteLength(payload),
                },
              },
              (res) => {
                let resBody = '';
                res.on('data', (chunk) => { resBody += chunk; });
                res.on('end', () => {
                  try {
                    const data = JSON.parse(resBody || '{}');
                    if (res.statusCode === 200 && data.is_connected) {
                      if (!childWindow.isDestroyed()) {
                        setTimeout(() => {
                          if (!childWindow.isDestroyed()) childWindow.close();
                        }, 600);
                      }
                      return;
                    }
                  } catch (_) {}
                  synced = false;
                });
              }
            );
            req.on('error', () => { synced = false; });
            req.write(payload);
            req.end();
          }
        } catch (_) {}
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
        } catch (_) {}
      }
      await ses.cookies.flushStore().catch(() => {});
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

  // ── Native GPU-Accelerated Embedded WebContentsView for In-Site Group Browser ──
  let activeGroupEmbeddedView = null; // { view, boxId, partition }
  let activeGroupFillToken = 0;

  const closeActiveGroupView = () => {
    activeGroupFillToken += 1;
    if (!activeGroupEmbeddedView) return;
    try {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.contentView.removeChildView(activeGroupEmbeddedView.view);
      }
      if (!activeGroupEmbeddedView.view.webContents.isDestroyed()) {
        activeGroupEmbeddedView.view.webContents.close();
      }
    } catch (_) {}
    activeGroupEmbeddedView = null;
  };

  ipcMain.handle('group-view:open', async (_event, { boxId, url, bounds, cookies }) => {
    try {
      if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: 'Main window unavailable' };
      activeGroupFillToken += 1;
      const partition = getGroupPartition(boxId);
      const ses = session.fromPartition(partition);

      const needCookieSync = !activeGroupEmbeddedView || activeGroupEmbeddedView.boxId !== boxId;
      // Sync cookies from mac_companion only on initial open for this box so Next Group transitions stay instant
      if (needCookieSync && Array.isArray(cookies) && cookies.length > 0) {
        for (const c of cookies) {
          if (!c || !c.name || c.value === undefined) continue;
          const dom = String(c.domain || '.facebook.com').replace(/^\./, '');
          const scheme = c.secure === false ? 'http' : 'https';
          try {
            await ses.cookies.set({
              url: `${scheme}://${dom}${c.path || '/'}`,
              name: String(c.name),
              value: String(c.value),
              domain: c.domain || undefined,
              path: c.path || '/',
              secure: c.secure !== undefined ? Boolean(c.secure) : true,
              httpOnly: Boolean(c.httpOnly),
              sameSite: ['no_restriction', 'lax', 'strict'].includes(String(c.sameSite).toLowerCase())
                ? String(c.sameSite).toLowerCase()
                : undefined,
              expirationDate: c.expires && Number(c.expires) > 0 ? Number(c.expires) : c.expirationDate ? Number(c.expirationDate) : undefined,
            });
          } catch (_) {}
        }
        await ses.cookies.flushStore().catch(() => {});
      }

      if (activeGroupEmbeddedView && activeGroupEmbeddedView.boxId !== boxId) {
        closeActiveGroupView();
      }

      if (!activeGroupEmbeddedView) {
        const view = new WebContentsView({
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            partition,
          },
        });
        view.setBackgroundColor('#0b0f17');
        mainWindow.contentView.addChildView(view);
        view.webContents.on('did-navigate', (_e, nextUrl) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('group-view:url-changed', { url: nextUrl });
          }
        });
        view.webContents.on('did-navigate-in-page', (_e, nextUrl) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('group-view:url-changed', { url: nextUrl });
          }
        });
        activeGroupEmbeddedView = { view, boxId, partition };
      }

      if (bounds) {
        activeGroupEmbeddedView.view.setBounds({
          x: Math.round(bounds.x || 0),
          y: Math.round(bounds.y || 0),
          width: Math.max(200, Math.round(bounds.width || 800)),
          height: Math.max(160, Math.round(bounds.height || 520)),
        });
      }

      if (url) {
        await activeGroupEmbeddedView.view.webContents.loadURL(url).catch(() => {});
      }
      return { ok: true, url: activeGroupEmbeddedView.view.webContents.getURL() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('group-view:set-bounds', async (_event, bounds) => {
    if (!activeGroupEmbeddedView || !bounds) return { ok: false };
    try {
      activeGroupEmbeddedView.view.setBounds({
        x: Math.round(bounds.x || 0),
        y: Math.round(bounds.y || 0),
        width: Math.max(200, Math.round(bounds.width || 800)),
        height: Math.max(160, Math.round(bounds.height || 520)),
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('group-view:action', async (_event, { type, url }) => {
    if (!activeGroupEmbeddedView) return { ok: false };
    const wc = activeGroupEmbeddedView.view.webContents;
    try {
      if (type === 'back' && wc.navigationHistory?.canGoBack?.()) wc.navigationHistory.goBack();
      else if (type === 'back' && wc.canGoBack()) wc.goBack();
      else if (type === 'forward' && wc.navigationHistory?.canGoForward?.()) wc.navigationHistory.goForward();
      else if (type === 'forward' && wc.canGoForward()) wc.goForward();
      else if (type === 'reload') wc.reload();
      else if (type === 'goto' && url) {
        let next = String(url).trim();
        if (!/^https?:\/\//i.test(next)) next = `https://${next}`;
        await wc.loadURL(next).catch(() => {});
      }
      return { ok: true, url: wc.getURL() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('group-view:close', async () => {
    closeActiveGroupView();
    return { ok: true };
  });

  // Helper: materialize image URLs / data URIs to local temp files concurrently with timeout for CDP DOM.setFileInputFiles
  const materializeGroupImages = async (imageUrls) => {
    const tmpDir = path.join(os.tmpdir(), 'bave-group-post-imgs');
    try { fs.mkdirSync(tmpDir, { recursive: true }); } catch (_) {}
    const list = Array.isArray(imageUrls) ? imageUrls : [];
    const results = new Array(list.length).fill(null);
    const workers = Math.min(6, Math.max(1, list.length));
    let cursor = 0;

    const processOne = async (i) => {
      let raw = String(list[i] || '').trim();
      if (!raw) return;
      if (raw.startsWith('/')) raw = `http://127.0.0.1:8085${raw}`;
      try {
        if (raw.startsWith('data:')) {
          const m = raw.match(/^data:([^;]+);base64,(.+)$/i);
          if (!m) return;
          const mime = m[1].toLowerCase();
          const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
          const fpath = path.join(tmpDir, `gp_${Date.now()}_${i}.${ext}`);
          const buf = Buffer.from(m[2], 'base64');
          if (buf.length > 100) {
            fs.writeFileSync(fpath, buf);
            results[i] = fpath;
          }
        } else if (raw.startsWith('http://') || raw.startsWith('https://')) {
          const resp = await fetch(raw, { signal: AbortSignal.timeout(12000) });
          if (!resp.ok) return;
          const buf = Buffer.from(await resp.arrayBuffer());
          if (buf.length <= 100) return;
          const ct = (resp.headers.get('content-type') || 'image/jpeg').toLowerCase();
          const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
          const fpath = path.join(tmpDir, `gp_${Date.now()}_${i}.${ext}`);
          fs.writeFileSync(fpath, buf);
          results[i] = fpath;
        } else if (fs.existsSync(raw)) {
          if (fs.statSync(raw).size > 100) results[i] = raw;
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
    return results.filter(Boolean);
  };

  ipcMain.handle('group-view:check-dialog', async () => {
    if (!activeGroupEmbeddedView || activeGroupEmbeddedView.view.webContents.isDestroyed()) {
      return { ok: false, dialogOpen: false, postButtonEnabled: false };
    }
    const wc = activeGroupEmbeddedView.view.webContents;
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
      return { ok: true, ...state, url: wc.getURL() };
    } catch (err) {
      return { ok: false, dialogOpen: false, postButtonEnabled: false, error: err.message };
    }
  });

  ipcMain.handle('group-view:click-post', async () => {
    if (!activeGroupEmbeddedView || activeGroupEmbeddedView.view.webContents.isDestroyed()) {
      return { ok: false, error: 'View not active' };
    }
    const wc = activeGroupEmbeddedView.view.webContents;
    try {
      const res = await wc.executeJavaScript(`
        (async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const findDialog = () => Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
            const t = (d.innerText || '').toLowerCase();
            return t.includes('create post') || Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]'));
          }) || null;
          const t0 = Date.now();
          let clicked = false;
          while (Date.now() - t0 < 12000) {
            const dialog = findDialog();
            if (!dialog) return { status: clicked ? 'posted' : 'error', error: clicked ? '' : 'Create post dialog closed' };
            if (!clicked) {
              const postBtn = Array.from(dialog.querySelectorAll('div[role="button"], button')).find((el) => {
                const t = (el.textContent || '').trim().toLowerCase();
                const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
                const disabled = el.getAttribute('aria-disabled') === 'true' || el.disabled;
                return !disabled && (t === 'post' || aria === 'post');
              });
              if (postBtn) {
                postBtn.click();
                clicked = true;
              }
            }
            await sleep(400);
          }
          return { status: clicked ? 'posted' : 'ready', error: clicked ? '' : 'Post button not enabled yet' };
        })()
      `);
      return { ok: true, ...(res || {}) };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('group-view:fill-current', async (_event, { description, imageUrls, autoPublish }) => {
    if (!activeGroupEmbeddedView || activeGroupEmbeddedView.view.webContents.isDestroyed()) {
      return { ok: false, status: 'error', error: 'Native group browser view is not open.' };
    }
    const wc = activeGroupEmbeddedView.view.webContents;
    const myFillToken = ++activeGroupFillToken;
    const isStale = () => myFillToken !== activeGroupFillToken || wc.isDestroyed();
    let debuggerAttachedByUs = false;
    try {
      const hasImages = Array.isArray(imageUrls) && imageUrls.length > 0;
      // Download images concurrently IN PARALLEL while the Facebook group page stabilizes
      const imagesPromise = hasImages ? materializeGroupImages(imageUrls) : Promise.resolve([]);

      // Wait briefly for page DOM to stabilize if still loading
      const waitStart = Date.now();
      while (wc.isLoading() && Date.now() - waitStart < 12000) {
        if (isStale()) return { ok: false, status: 'cancelled' };
        await new Promise((r) => setTimeout(r, 200));
      }
      await new Promise((r) => setTimeout(r, 700));
      if (isStale()) return { ok: false, status: 'cancelled' };

      try { wc.focus(); } catch (_) {}
      if (!wc.debugger.isAttached()) {
        wc.debugger.attach('1.3');
        debuggerAttachedByUs = true;
      }

      const dispatchTrustedClick = async (x, y) => {
        await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
          type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: 'none',
        }).catch(() => {});
        await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
          type: 'mousePressed', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1,
        });
        await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
          type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1,
        });
      };

      // 1. Open Create Post dialog with retries + trusted CDP mouse clicks until mounted
      let dialogReady = false;
      const openStart = Date.now();
      let lastClickAttempt = 0;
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

            const candidates = Array.from(document.querySelectorAll('div[role="button"], button, span'));
            let bestBtn = null;
            for (const el of candidates) {
              const t = (el.textContent || '').trim().toLowerCase();
              if (t === 'write something...' || t === 'write something' || t.startsWith('write something') || t.includes('create a public post')) {
                const btn = el.closest('[role="button"], button') || el;
                if (isVisible(btn)) {
                  const r = btn.getBoundingClientRect();
                  if (r.width >= 80 && r.height >= 24) { bestBtn = btn; break; }
                }
              }
            }
            if (!bestBtn) return { dialogOpen: false, foundTrigger: false };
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
        if (probe?.foundTrigger && Date.now() - lastClickAttempt >= 1100) {
          lastClickAttempt = Date.now();
          await wc.executeJavaScript(`
            (() => {
              const isVisible = (el) => {
                if (!el) return false;
                const r = el.getBoundingClientRect();
                return r.width > 20 && r.height > 16;
              };
              const candidates = Array.from(document.querySelectorAll('div[role="button"], button, span'));
              for (const el of candidates) {
                const t = (el.textContent || '').trim().toLowerCase();
                if (t === 'write something...' || t === 'write something' || t.startsWith('write something') || t.includes('create a public post')) {
                  const btn = el.closest('[role="button"], button') || el;
                  if (isVisible(btn)) { btn.click(); break; }
                }
              }
            })()
          `).catch(() => {});
          await dispatchTrustedClick(probe.x, probe.y).catch(() => {});
        }
        await new Promise((r) => setTimeout(r, 300));
      }

      if (!dialogReady) {
        return { ok: false, status: 'error', error: 'Create post dialog did not open (check if joined or logged in)' };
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
        await dispatchTrustedClick(prep.photoBtnRect.x, prep.photoBtnRect.y).catch(() => {});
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
          await dispatchTrustedClick(curEdRect.x, curEdRect.y).catch(() => {});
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

      // Always detach debugger before auto-post or manual handoff (only if still owner of this fill token)
      if (debuggerAttachedByUs && myFillToken === activeGroupFillToken && !wc.isDestroyed() && wc.debugger.isAttached()) {
        try { wc.debugger.detach(); } catch (_) {}
        debuggerAttachedByUs = false;
      }

      // 4. Auto-Publish if enabled, otherwise leave open for Manual posting
      if (autoPublish) {
        await new Promise((r) => setTimeout(r, 800));
        const postRes = await wc.executeJavaScript(`
          (async () => {
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const findDialog = () => Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
              const t = (d.innerText || '').toLowerCase();
              return t.includes('create post') || Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]'));
            }) || null;

            const t0 = Date.now();
            let clicked = false;
            while (Date.now() - t0 < 15000) {
              const dialog = findDialog();
              if (!dialog) {
                return { status: clicked ? 'posted' : 'error', error: clicked ? '' : 'Dialog closed unexpectedly' };
              }
              if (!clicked) {
                const postBtn = Array.from(dialog.querySelectorAll('div[role="button"], button')).find((el) => {
                  const t = (el.textContent || '').trim().toLowerCase();
                  const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
                  const disabled = el.getAttribute('aria-disabled') === 'true' || el.disabled;
                  return !disabled && (t === 'post' || aria === 'post');
                });
                if (postBtn) {
                  postBtn.click();
                  clicked = true;
                }
              }
              await sleep(450);
            }
            return { status: clicked ? 'posted' : 'ready', error: clicked ? '' : 'Post button did not become enabled in time' };
          })()
        `);
        return { ok: true, attachedCount, ...(postRes || { status: 'posted' }) };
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
      `).catch(() => {});

      return { ok: true, status: 'ready', attachedCount };
    } catch (err) {
      if (debuggerAttachedByUs && myFillToken === activeGroupFillToken && !wc.isDestroyed() && wc.debugger.isAttached()) {
        try { wc.debugger.detach(); } catch (_) {}
      }
      return { ok: false, status: 'error', error: err.message };
    }
  });

  // ── Isolated Group Post Per-Node Facebook Login & Multi-Group Runner ────────
  const getGroupPartition = (boxId) => `persist:group-post-${String(boxId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  ipcMain.handle('group-post:get-status', async (_event, { boxId }) => {
    try {
      const ses = session.fromPartition(getGroupPartition(boxId));
      const cookies = await ses.cookies.get({ domain: 'facebook.com' });
      const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
      return { connected: Boolean(cUser && hasXs), cUser };
    } catch (err) {
      return { connected: false, cUser: '', error: err.message };
    }
  });

  ipcMain.handle('group-post:logout', async (_event, { boxId }) => {
    try {
      const ses = session.fromPartition(getGroupPartition(boxId));
      await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers'] });
      return { ok: true, connected: false };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('group-post:open-login', async (_event, { boxId }) => {
    const partition = getGroupPartition(boxId);
    const ses = session.fromPartition(partition);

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

      const finish = (result) => {
        if (settled) return;
        settled = true;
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
            await ses.cookies.flushStore().catch(() => {});
            setTimeout(() => finish({ connected: true, cUser }), 500);
          }
        } catch (_) {}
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

  ipcMain.handle('group-post:run', async (_event, { boxId, groupUrls, description, imageUrls, autoPublish }) => {
    const partition = getGroupPartition(boxId);
    const ses = session.fromPartition(partition);
    const cookies = await ses.cookies.get({ domain: 'facebook.com' });
    const hasAuth = cookies.some((c) => c.name === 'c_user' && c.value) && cookies.some((c) => c.name === 'xs' && c.value);
    if (!hasAuth) {
      return { ok: false, error: 'Facebook account not logged in for this Group Post box.', results: [] };
    }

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

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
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
