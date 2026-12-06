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

  ipcMain.handle('group-view:open', async (_event, { boxId, url, bounds, cookies, postAsType, pageId, pageName }) => {
    try {
      if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: 'Main window unavailable' };
      activeGroupFillToken += 1;
      const partition = getGroupPartition(boxId);
      const ses = session.fromPartition(partition);

      const needCookieSync = !activeGroupEmbeddedView || activeGroupEmbeddedView.boxId !== boxId;
      // Sync cookies from mac_companion only on initial open for this box so Next Group transitions stay instant
      if (needCookieSync && Array.isArray(cookies) && cookies.length > 0) {
        await applyPartitionCookies(ses, cookies);
      }

      if (postAsType !== undefined || pageId !== undefined) {
        await ensurePartitionPostingIdentity(ses, { postAsType, pageId, pageName }).catch(() => {});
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

  ipcMain.handle('group-view:fill-current', async (_event, { description, imageUrls, autoPublish, postAsType, pageId, pageName }) => {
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
        `).catch(() => {});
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
          const sameSite = ['no_restriction', 'lax', 'strict'].includes(String(c.sameSite).toLowerCase())
            ? String(c.sameSite).toLowerCase()
            : undefined;
          const secure = sameSite === 'no_restriction' ? true : (c.secure !== undefined ? Boolean(c.secure) : true);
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
              expirationDate: c.expires && Number(c.expires) > 0 ? Number(c.expires) : c.expirationDate ? Number(c.expirationDate) : undefined,
            });
            applied++;
          } catch (_) {}
        })
      );
    }
    await ses.cookies.flushStore().catch(() => {});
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
      }).catch(() => {});
      await ses.cookies.flushStore().catch(() => {});
      return { ok: true, activePageId: targetId, switched: true };
    }

    // Direct Personal Account mode -> clear any active Page i_user cookie
    if (currentIUser) {
      for (const removeUrl of ['https://www.facebook.com', 'https://facebook.com', 'https://m.facebook.com', 'https://web.facebook.com']) {
        await ses.cookies.remove(removeUrl, 'i_user').catch(() => {});
      }
      await ses.cookies.flushStore().catch(() => {});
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
      await ensurePartitionPostingIdentity(ses, { postAsType: 'account' }).catch(() => {});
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
      await win.loadURL('https://www.facebook.com/pages/?category=your_pages').catch(() => {});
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
        await ensurePartitionPostingIdentity(ses, { postAsType: 'page', pageId: activePageId }).catch(() => {});
      }
      if (!win.isDestroyed()) win.close();
    }
  };

  ipcMain.handle('group-post:get-status', async (_event, { boxId }) => {
    try {
      const ses = session.fromPartition(getGroupPartition(boxId));
      const cookies = await ses.cookies.get({ domain: 'facebook.com' });
      const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const iUser = cookies.find((c) => c.name === 'i_user' && c.value)?.value || '';
      const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
      return { connected: Boolean(cUser && hasXs), cUser, iUser };
    } catch (err) {
      return { connected: false, cUser: '', iUser: '', error: err.message };
    }
  });

  ipcMain.handle('group-post:get-pages', async (_event, { boxId }) => {
    return await discoverFacebookAccountAndPages(getGroupPartition(boxId));
  });

  ipcMain.handle('group-post:get-cookies', async (_event, { boxId }) => {
    try {
      const ses = session.fromPartition(getGroupPartition(boxId));
      const cookies = await ses.cookies.get({ domain: 'facebook.com' });
      const cUser = cookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const hasXs = cookies.some((c) => c.name === 'xs' && c.value);
      return { ok: Boolean(cUser && hasXs), cUser, cookies };
    } catch (err) {
      return { ok: false, error: err.message, cookies: [] };
    }
  });

  ipcMain.handle('group-post:set-cookies', async (_event, { boxId, cookies }) => {
    try {
      const ses = session.fromPartition(getGroupPartition(boxId));
      await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers'] }).catch(() => {});
      // Copy auth cookies without any leftover i_user from another node so each node starts cleanly as the base account or picks its own page
      const filtered = Array.isArray(cookies) ? cookies.filter((c) => c && c.name !== 'i_user') : [];
      await applyPartitionCookies(ses, filtered);
      const nextCookies = await ses.cookies.get({ domain: 'facebook.com' });
      const cUser = nextCookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
      const hasXs = nextCookies.some((c) => c.name === 'xs' && c.value);
      return { ok: Boolean(cUser && hasXs), connected: Boolean(cUser && hasXs), cUser };
    } catch (err) {
      return { ok: false, connected: false, error: err.message };
    }
  });

  ipcMain.handle('group-post:switch-identity', async (_event, { boxId, postAsType, pageId, pageName }) => {
    try {
      const ses = session.fromPartition(getGroupPartition(boxId));
      return await ensurePartitionPostingIdentity(ses, { postAsType, pageId, pageName });
    } catch (err) {
      return { ok: false, error: err.message };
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

  ipcMain.handle('group-post:run', async (_event, { boxId, groupUrls, description, imageUrls, autoPublish, postAsType, pageId, pageName }) => {
    const partition = getGroupPartition(boxId);
    const ses = session.fromPartition(partition);
    const cookies = await ses.cookies.get({ domain: 'facebook.com' });
    const hasAuth = cookies.some((c) => c.name === 'c_user' && c.value) && cookies.some((c) => c.name === 'xs' && c.value);
    if (!hasAuth) {
      return { ok: false, error: 'Facebook account not logged in for this Group Post box.', results: [] };
    }

    await ensurePartitionPostingIdentity(ses, { postAsType, pageId, pageName }).catch(() => {});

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

  // ── In-App Multi-Tab Insite Browser Engine & CDP Tab Automation ──────────
  const getInsitePartition = (profileKey) =>
    `persist:insite-profile-${String(profileKey || 'default').replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  const getCleanChromeUserAgent = (ses) => {
    try {
      const base = (ses && typeof ses.getUserAgent === 'function' ? ses.getUserAgent() : app.userAgentFallback) || '';
      const cleaned = base
        .replace(/\s+Electron\/[^\s]+/ig, '')
        .replace(/\s+bolthaven[^\s]*/ig, '')
        .replace(/\s+frontend[^\s]*/ig, '');
      if (cleaned.includes('Chrome/')) return cleaned;
    } catch (_) {}
    return 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
  };

  const insiteSession = {
    profileKey: '',
    partition: '',
    groupName: '',
    tabs: [], // [{ id, title, url, isLoading, status, view }]
    activeTabId: null,
    bounds: { x: 80, y: 120, width: 1080, height: 680 },
    visible: false,
  };
  let insiteTabSeq = 1;
  let insiteRunToken = 0;
  let insiteVisibilityEpoch = 0;

  const emitInsiteTabsState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('insite-tabs:state-changed', {
      profileKey: insiteSession.profileKey,
      groupName: insiteSession.groupName,
      activeTabId: insiteSession.activeTabId,
      visible: insiteSession.visible,
      tabs: insiteSession.tabs.map((t, idx) => ({
        id: t.id,
        index: idx + 1,
        title: t.title || `Tab ${idx + 1}`,
        url: t.url || '',
        isLoading: Boolean(t.isLoading),
        status: t.status || 'idle',
      })),
    });
  };

  const emitInsiteProgress = (payload) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('insite-tabs:progress', payload);
  };

  const layoutInsiteActiveTab = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    for (const tab of insiteSession.tabs) {
      if (!tab.view || tab.view.webContents.isDestroyed()) continue;
      const shouldShow = insiteSession.visible && tab.id === insiteSession.activeTabId;
      try {
        mainWindow.contentView.removeChildView(tab.view);
      } catch (_) {}
      if (shouldShow) {
        try {
          mainWindow.contentView.addChildView(tab.view);
          tab.view.setBounds({
            x: Math.round(insiteSession.bounds.x || 80),
            y: Math.round(insiteSession.bounds.y || 120),
            width: Math.max(240, Math.round(insiteSession.bounds.width || 1000)),
            height: Math.max(200, Math.round(insiteSession.bounds.height || 640)),
          });
        } catch (_) {}
      }
    }
  };

  const closeAllInsiteTabs = () => {
    insiteRunToken += 1;
    insiteVisibilityEpoch += 1;
    insiteSession.visible = false;
    insiteSession.activeTabId = null;
    for (const tab of insiteSession.tabs) {
      try {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.contentView.removeChildView(tab.view);
        }
        if (tab.view && !tab.view.webContents.isDestroyed()) {
          if (tab.view.webContents.debugger.isAttached()) {
            try { tab.view.webContents.debugger.detach(); } catch (_) {}
          }
          tab.view.webContents.close();
        }
      } catch (_) {}
    }
    insiteSession.tabs = [];
    emitInsiteTabsState();
  };

  const createInsiteTab = (targetUrl, titleHint) => {
    const tabId = `it_${insiteTabSeq++}`;
    const view = new WebContentsView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: false,
        partition: insiteSession.partition,
      },
    });
    view.setBackgroundColor('#0b0f17');

    const tabObj = {
      id: tabId,
      title: titleHint || 'New Tab',
      url: targetUrl || 'https://chatgpt.com/',
      isLoading: true,
      status: 'idle',
      view,
    };

    const wc = view.webContents;
    try {
      wc.setUserAgent(getCleanChromeUserAgent(wc.session));
    } catch (_) {}
    wc.setWindowOpenHandler(({ url }) => {
      if (url && /^https?:\/\//i.test(url)) {
        const opened = createInsiteTab(url, 'Tab');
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
      wc.loadURL(tabObj.url).catch(() => {});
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
      } catch (_) {}
    }
  };

  const syncChromeProfileCookiesIfNeeded = async (profileKey, profileName, forceSync = false, targetUrl = '') => {
    const partition = getInsitePartition(profileKey);
    const ses = session.fromPartition(partition);
    try {
      ses.setUserAgent(getCleanChromeUserAgent(ses));
    } catch (_) {}

    const activeTabUrl = insiteSession.tabs.find((t) => t.id === insiteSession.activeTabId)?.url || insiteSession.tabs[0]?.url || '';
    const resolvedTargetUrl = String(targetUrl || activeTabUrl || 'https://chatgpt.com/').trim() || 'https://chatgpt.com/';

    if (!forceSync) {
      const existing = await ses.cookies.get({}).catch(() => []);
      const hasSessionAuth = existing.some(
        (c) =>
          c.value &&
          (String(c.name || '').includes('session-token') ||
            c.name === 'c_user' ||
            c.name === 'SID')
      );
      if (hasSessionAuth) return { ok: true, count: existing.length, reused: true };

      // Try persisted companion cookie store on initial open without popping Chrome
      try {
        const res = await fetch(
          `http://127.0.0.1:9224/profile-cookies?profileKey=${encodeURIComponent(profileKey || '')}&profileName=${encodeURIComponent(profileName || '')}`,
          { signal: AbortSignal.timeout(2500) }
        );
        const data = await res.json().catch(() => null);
        const cookies = Array.isArray(data?.cookies) ? data.cookies : [];
        if (cookies.length > 0) {
          const applied = await applyPartitionCookies(ses, cookies);
          return { ok: true, count: applied || cookies.length, originStorage: data?.originStorage || null, reused: false };
        }
      } catch (_) {}
      return { ok: false, count: 0 };
    }

    // Explicit 1-click Sync: open external Chrome profile once at a new window, trigger extension sync, and apply cookies back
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
        const applied = await applyPartitionCookies(ses, data.cookies);
        return {
          ok: true,
          count: applied || data.cookies.length,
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

  const ensureInsiteTabsPool = async ({ profileKey, profileName, groupName, tabUrls, workerCount, bounds, cookies, visible = true }) => {
    const myEpoch = ++insiteVisibilityEpoch;
    const partition = getInsitePartition(profileKey);
    const ses = session.fromPartition(partition);

    if (insiteSession.partition && insiteSession.partition !== partition) {
      closeAllInsiteTabs();
    }

    insiteSession.profileKey = String(profileKey || 'default');
    insiteSession.partition = partition;
    insiteSession.groupName = String(groupName || '');
    if (bounds) insiteSession.bounds = bounds;
    insiteSession.visible = Boolean(visible);

    if (Array.isArray(cookies) && cookies.length > 0) {
      await applyPartitionCookies(ses, cookies);
    } else {
      await syncChromeProfileCookiesIfNeeded(profileKey, profileName, false).catch(() => {});
    }

    if (myEpoch !== insiteVisibilityEpoch) {
      insiteSession.visible = false;
      layoutInsiteActiveTab();
      return insiteSession.tabs;
    }

    const desiredUrls = (Array.isArray(tabUrls) && tabUrls.length > 0 ? tabUrls : ['https://chatgpt.com/'])
      .map((u) => String(u || 'https://chatgpt.com/').trim())
      .filter(Boolean);
    const targetCount = Math.max(desiredUrls.length, Number(workerCount) || desiredUrls.length || 1);
    while (desiredUrls.length < targetCount) {
      desiredUrls.push(desiredUrls[0] || 'https://chatgpt.com/');
    }

    // Reuse existing tabs cleanly or create missing tabs inside Insite browser
    while (insiteSession.tabs.length > targetCount) {
      const removed = insiteSession.tabs.pop();
      try {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.contentView.removeChildView(removed.view);
        if (!removed.view.webContents.isDestroyed()) removed.view.webContents.close();
      } catch (_) {}
    }

    for (let i = 0; i < targetCount; i++) {
      const desiredUrl = desiredUrls[i];
      if (insiteSession.tabs[i] && !insiteSession.tabs[i].view.webContents.isDestroyed()) {
        const curUrl = insiteSession.tabs[i].view.webContents.getURL() || '';
        const sameDomain = curUrl && desiredUrl && (() => {
          try { return new URL(curUrl).hostname === new URL(desiredUrl).hostname; } catch { return curUrl === desiredUrl; }
        })();
        if (!sameDomain && desiredUrl) {
          insiteSession.tabs[i].url = desiredUrl;
          insiteSession.tabs[i].view.webContents.loadURL(desiredUrl).catch(() => {});
        }
      } else {
        createInsiteTab(desiredUrl, `Tab ${i + 1}`);
      }
    }

    if (!insiteSession.activeTabId || !insiteSession.tabs.some((t) => t.id === insiteSession.activeTabId)) {
      insiteSession.activeTabId = insiteSession.tabs[0]?.id || null;
    }

    layoutInsiteActiveTab();
    emitInsiteTabsState();
    return insiteSession.tabs;
  };

  ipcMain.handle('insite-tabs:open', async (_event, payload) => {
    try {
      await ensureInsiteTabsPool(payload || {});
      return { ok: true, count: insiteSession.tabs.length, activeTabId: insiteSession.activeTabId };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('insite-tabs:switch-tab', async (_event, { tabId }) => {
    if (insiteSession.tabs.some((t) => t.id === tabId)) {
      insiteSession.activeTabId = tabId;
      layoutInsiteActiveTab();
      emitInsiteTabsState();
      return { ok: true, activeTabId: tabId };
    }
    return { ok: false };
  });

  ipcMain.handle('insite-tabs:new-tab', async (_event, { url }) => {
    if (!insiteSession.partition) {
      insiteSession.partition = getInsitePartition('default');
      insiteSession.profileKey = 'default';
    }
    const created = createInsiteTab(url || 'https://chatgpt.com/', `Tab ${insiteSession.tabs.length + 1}`);
    insiteSession.activeTabId = created.id;
    layoutInsiteActiveTab();
    emitInsiteTabsState();
    return { ok: true, tabId: created.id };
  });

  ipcMain.handle('insite-tabs:close-tab', async (_event, { tabId }) => {
    const idx = insiteSession.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return { ok: false };
    const [removed] = insiteSession.tabs.splice(idx, 1);
    try {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.contentView.removeChildView(removed.view);
      if (removed.view && !removed.view.webContents.isDestroyed()) removed.view.webContents.close();
    } catch (_) {}
    if (insiteSession.activeTabId === tabId) {
      insiteSession.activeTabId = insiteSession.tabs[Math.min(idx, insiteSession.tabs.length - 1)]?.id || null;
    }
    layoutInsiteActiveTab();
    emitInsiteTabsState();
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
        await wc.loadURL(next).catch(() => {});
      }
      return { ok: true, url: wc.getURL() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('insite-tabs:set-bounds', async (_event, bounds) => {
    if (!bounds) return { ok: false };
    insiteSession.bounds = bounds;
    layoutInsiteActiveTab();
    return { ok: true };
  });

  ipcMain.handle('insite-tabs:set-visible', async (_event, { visible }) => {
    insiteVisibilityEpoch += 1;
    insiteSession.visible = Boolean(visible);
    layoutInsiteActiveTab();
    emitInsiteTabsState();
    return { ok: true, visible: insiteSession.visible };
  });

  ipcMain.handle('insite-tabs:close-all', async () => {
    closeAllInsiteTabs();
    return { ok: true };
  });

  ipcMain.handle('insite-tabs:clear-session', async (_event, { profileKey }) => {
    const partition = getInsitePartition(profileKey || insiteSession.profileKey);
    const ses = session.fromPartition(partition);
    await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers'] }).catch(() => {});
    for (const tab of insiteSession.tabs) {
      if (!tab.view.webContents.isDestroyed()) tab.view.webContents.reload();
    }
    return { ok: true };
  });

  ipcMain.handle('insite-tabs:sync-cookies', async (_event, { profileKey, profileName, targetUrl }) => {
    const res = await syncChromeProfileCookiesIfNeeded(profileKey, profileName, true, targetUrl || '');
    if (res?.ok) {
      if (res.originStorage) {
        await applyOriginStorageToInsiteTabs(res.originStorage);
      }
      for (const tab of insiteSession.tabs) {
        if (!tab.view.webContents.isDestroyed()) tab.view.webContents.reload();
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          mainWindow.show();
          mainWindow.focus();
        } catch (_) {}
      }
    }
    return res;
  });

  ipcMain.handle('insite-tabs:stop', async () => {
    insiteRunToken += 1;
    for (const tab of insiteSession.tabs) {
      tab.status = 'idle';
      if (tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents.debugger.isAttached()) {
        try { tab.view.webContents.debugger.detach(); } catch (_) {}
      }
    }
    emitInsiteTabsState();
    return { ok: true };
  });

  // Helper: execute one ChatGPT prompt (+ optional local image uploads) inside an Electron WebContentsView tab using CDP
  const runChatGptPromptInInsiteTab = async (tabObj, { filePaths = [], prompt = '', expectImage = true, runToken, timeoutMs = 160000 }) => {
    const wc = tabObj.view.webContents;
    const isCancelled = () => runToken !== insiteRunToken || wc.isDestroyed();
    const ses = session.fromPartition(insiteSession.partition);
    let attached = false;

    const saveResultImage = async (imgSrc, filenameHint) => {
      let dataUrl = '';
      if (imgSrc && imgSrc.startsWith('data:')) {
        dataUrl = imgSrc;
      } else if (imgSrc) {
        try {
          const resp = await ses.fetch(imgSrc, { signal: AbortSignal.timeout(20000) });
          if (resp.ok) {
            const buf = Buffer.from(await resp.arrayBuffer());
            if (buf.length > 500) {
              const ct = (resp.headers.get('content-type') || 'image/png').toLowerCase();
              dataUrl = `data:${ct.split(';')[0]};base64,${buf.toString('base64')}`;
            }
          }
        } catch (_) {}
      }

      if (!dataUrl && imgSrc) {
        dataUrl = await wc.executeJavaScript(`
          (async () => {
            const src = ${JSON.stringify(imgSrc)};
            const img = Array.from(document.querySelectorAll('img')).find((i) => i.src === src || i.currentSrc === src);
            if (!img || !img.naturalWidth) return '';
            try {
              const c = document.createElement('canvas');
              c.width = img.naturalWidth;
              c.height = img.naturalHeight;
              c.getContext('2d').drawImage(img, 0, 0);
              return c.toDataURL('image/png');
            } catch (_) { return ''; }
          })()
        `).catch(() => '');
      }

      if (!dataUrl) return { dataUrl: '', savedUrl: imgSrc || '' };

      const outDir = path.join(os.homedir(), '.bolthaven-insite-outputs');
      try { fs.mkdirSync(outDir, { recursive: true }); } catch (_) {}
      const cleanName = String(filenameHint || `insite_${Date.now()}.png`).replace(/[\/\\]/g, '_');
      const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
      const localPath = path.join(outDir, cleanName);
      if (m) {
        fs.writeFileSync(localPath, Buffer.from(m[2], 'base64'));
      }

      // Mirror cleanly into mac_companion storage if running so downstream viewers/Crop Studio can load via HTTP URL too
      let companionUrl = '';
      try {
        const compResp = await fetch('http://127.0.0.1:9224/save-generated-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: dataUrl, filename: cleanName }),
          signal: AbortSignal.timeout(12000),
        });
        const compJson = await compResp.json().catch(() => null);
        if (compJson?.url) companionUrl = compJson.url;
        else if (compJson?.file_url) companionUrl = compJson.file_url;
      } catch (_) {}

      return { dataUrl, savedUrl: companionUrl || dataUrl, localPath };
    };

    try {
      tabObj.status = 'running';
      emitInsiteTabsState();

      // Always start a clean conversation on chatgpt.com for predictable output
      await wc.loadURL('https://chatgpt.com/').catch(() => {});
      const loadStart = Date.now();
      while (wc.isLoading() && Date.now() - loadStart < 15000) {
        if (isCancelled()) return { ok: false, cancelled: true };
        await new Promise((r) => setTimeout(r, 250));
      }

      // Wait up to 14s for ChatGPT composer prompt box to mount
      let composerReady = false;
      const compStart = Date.now();
      while (Date.now() - compStart < 14000) {
        if (isCancelled()) return { ok: false, cancelled: true };
        composerReady = await wc.executeJavaScript(`
          Boolean(
            document.querySelector('#prompt-textarea') ||
            document.querySelector('div[contenteditable="true"][id="prompt-textarea"]') ||
            document.querySelector('textarea[name="prompt-textarea"]') ||
            document.querySelector('form div[contenteditable="true"]')
          )
        `).catch(() => false);
        if (composerReady) break;
        await new Promise((r) => setTimeout(r, 400));
      }

      if (!composerReady) {
        tabObj.status = 'error';
        emitInsiteTabsState();
        return { ok: false, error: 'ChatGPT composer not ready (check login inside Insite tab)' };
      }

      if (!wc.debugger.isAttached()) {
        wc.debugger.attach('1.3');
        attached = true;
      }

      // Capture baseline assistant turn & image count
      const baseline = await wc.executeJavaScript(`
        (() => {
          const turns = document.querySelectorAll('[data-message-author-role="assistant"]').length;
          const imgs = Array.from(document.querySelectorAll('[data-message-author-role="assistant"] img'))
            .filter((i) => i.naturalWidth >= 160 && i.naturalHeight >= 160).length;
          return { turns, imgs };
        })()
      `).catch(() => ({ turns: 0, imgs: 0 }));

      // 1. Attach files if any via CDP DOM.setFileInputFiles
      if (Array.isArray(filePaths) && filePaths.length > 0) {
        let hasFileInput = await wc.executeJavaScript(`Boolean(document.querySelector('input[type="file"]'))`).catch(() => false);
        if (!hasFileInput) {
          await wc.executeJavaScript(`
            (() => {
              const btn = document.querySelector('button[aria-label*="Attach"], button[aria-label*="Upload"], button[data-testid*="attach"], form button[aria-haspopup="menu"]');
              if (btn) btn.click();
            })()
          `).catch(() => {});
          await new Promise((r) => setTimeout(r, 600));
        }
        const doc = await wc.debugger.sendCommand('DOM.getDocument', { depth: -1 });
        const q = await wc.debugger.sendCommand('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type="file"]' });
        if (q?.nodeId) {
          await wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId: q.nodeId, files: filePaths });
          await new Promise((r) => setTimeout(r, Math.min(4500, 1400 + filePaths.length * 400)));
        }
      }

      // 2. Focus composer and insert prompt via CDP
      const edRect = await wc.executeJavaScript(`
        (() => {
          const ed = document.querySelector('#prompt-textarea') || document.querySelector('div[contenteditable="true"][id="prompt-textarea"]') || document.querySelector('form div[contenteditable="true"]') || document.querySelector('textarea');
          if (!ed) return null;
          ed.focus();
          ed.click();
          const r = ed.getBoundingClientRect();
          return { x: Math.round(r.left + Math.min(80, r.width / 2)), y: Math.round(r.top + Math.min(20, r.height / 2)) };
        })()
      `).catch(() => null);

      if (edRect) {
        await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x: edRect.x, y: edRect.y, button: 'left', clickCount: 1 }).catch(() => {});
        await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x: edRect.x, y: edRect.y, button: 'left', clickCount: 1 }).catch(() => {});
      }

      if (prompt) {
        await wc.debugger.sendCommand('Input.insertText', { text: String(prompt) });
        await new Promise((r) => setTimeout(r, 500));
      }

      // Wait briefly until Send button is enabled (handles ongoing file uploads cleanly)
      const sendWait = Date.now();
      let sent = false;
      while (Date.now() - sendWait < 12000 && !sent) {
        if (isCancelled()) return { ok: false, cancelled: true };
        sent = await wc.executeJavaScript(`
          (() => {
            const btn = document.querySelector('button[data-testid="send-button"]') || document.querySelector('button[aria-label*="Send"]');
            if (btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true') {
              btn.click();
              return true;
            }
            return false;
          })()
        `).catch(() => false);
        if (!sent) await new Promise((r) => setTimeout(r, 350));
      }
      if (!sent) {
        await wc.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }).catch(() => {});
        await wc.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }).catch(() => {});
      }

      // 3. Poll assistant turn completion
      const pollStart = Date.now();
      let resultImageSrc = '';
      let resultText = '';
      let sawStreaming = false;
      while (Date.now() - pollStart < timeoutMs) {
        if (isCancelled()) return { ok: false, cancelled: true };
        await new Promise((r) => setTimeout(r, 1000));
        const probe = await wc.executeJavaScript(`
          (() => {
            const stopBtn = document.querySelector('button[data-testid="stop-button"], button[aria-label*="Stop streaming"], button[aria-label*="Stop generating"]');
            const turns = Array.from(document.querySelectorAll('[data-message-author-role="assistant"]'));
            const imgs = Array.from(document.querySelectorAll('[data-message-author-role="assistant"] img'))
              .filter((i) => i.complete && i.naturalWidth >= 160 && i.naturalHeight >= 160 && !i.closest('button[aria-label*="avatar"]'));
            const lastTurn = turns.length > 0 ? turns[turns.length - 1] : null;
            const text = lastTurn ? (lastTurn.innerText || '').trim() : '';
            const lastImg = imgs.length > 0 ? (imgs[imgs.length - 1].currentSrc || imgs[imgs.length - 1].src || '') : '';
            return {
              streaming: Boolean(stopBtn),
              turnCount: turns.length,
              imgCount: imgs.length,
              lastImg,
              text,
            };
          })()
        `).catch(() => null);

        if (!probe) continue;
        if (probe.streaming) sawStreaming = true;
        if (expectImage) {
          if (probe.imgCount > baseline.imgs && !probe.streaming && probe.lastImg) {
            await new Promise((r) => setTimeout(r, 800));
            resultImageSrc = probe.lastImg;
            resultText = probe.text;
            break;
          }
        } else {
          if (probe.turnCount > baseline.turns && !probe.streaming && (sawStreaming || Date.now() - pollStart > 3500) && probe.text.length > 5) {
            resultText = probe.text;
            break;
          }
        }
      }

      if (expectImage) {
        if (!resultImageSrc) {
          tabObj.status = 'error';
          emitInsiteTabsState();
          return { ok: false, error: 'Timed out waiting for ChatGPT image generation inside Insite tab' };
        }
        const saved = await saveResultImage(resultImageSrc);
        tabObj.status = 'done';
        emitInsiteTabsState();
        return { ok: true, imageUrl: saved.savedUrl, dataUrl: saved.dataUrl, localPath: saved.localPath, text: resultText };
      }

      tabObj.status = resultText ? 'done' : 'error';
      emitInsiteTabsState();
      return { ok: Boolean(resultText), text: resultText };
    } catch (err) {
      tabObj.status = 'error';
      emitInsiteTabsState();
      return { ok: false, error: err.message };
    } finally {
      if (attached && !wc.isDestroyed() && wc.debugger.isAttached()) {
        try { wc.debugger.detach(); } catch (_) {}
      }
    }
  };

  ipcMain.handle('insite-tabs:run-enhance', async (_event, payload) => {
    const myRunToken = ++insiteRunToken;
    const { profileKey, profileName, groupName, tabUrls, workerCount = 4, images = [], prompt = '', listingCode = '' } = payload || {};
    try {
      const tabs = await ensureInsiteTabsPool({
        profileKey,
        profileName,
        groupName: groupName || 'Enhance IMG',
        tabUrls,
        workerCount: Math.min(Math.max(1, Number(workerCount) || 4), Math.max(1, images.length || 1)),
        visible: insiteSession.visible,
      });
      const imageUrls = images.map((im) => im.url || im.stored_url || im.source_url).filter(Boolean);
      const localPaths = await materializeGroupImages(imageUrls);
      const photosMap = {};
      let cursor = 0;
      let completed = 0;

      await Promise.all(
        tabs.map(async (tabObj, tIdx) => {
          while (cursor < localPaths.length && myRunToken === insiteRunToken) {
            const idx = cursor++;
            const imgMeta = images[idx] || {};
            const origPos = Number(imgMeta.original_position ?? (idx + 1)) - 1;
            const imgPrompt = imgMeta.resolved_prompt || prompt || 'Enhance this real estate photo with realistic natural lighting and crisp clarity.';
            emitInsiteProgress({
              kind: 'enhance',
              groupName,
              tabIndex: tIdx + 1,
              completed,
              total: localPaths.length,
              message: `Insite Tab #${tIdx + 1}: enhancing image ${idx + 1}/${localPaths.length}...`,
            });
            const res = await runChatGptPromptInInsiteTab(tabObj, {
              filePaths: [localPaths[idx]],
              prompt: imgPrompt,
              expectImage: true,
              runToken: myRunToken,
            });
            if (res?.ok && (res.imageUrl || res.dataUrl)) {
              const outUrl = res.imageUrl || res.dataUrl;
              photosMap[origPos] = outUrl;
              completed += 1;
              emitInsiteProgress({
                kind: 'enhance',
                groupName,
                completed,
                total: localPaths.length,
                photosMap: { ...photosMap },
                message: `Enhanced ${completed}/${localPaths.length} photos in Insite Browser`,
              });
            }
          }
        })
      );

      return { ok: myRunToken === insiteRunToken, photosMap, completed, total: localPaths.length, listingCode };
    } catch (err) {
      return { ok: false, error: err.message, photosMap: {} };
    }
  });

  ipcMain.handle('insite-tabs:run-hero', async (_event, payload) => {
    const myRunToken = ++insiteRunToken;
    const {
      profileKey,
      profileName,
      groupName = 'FB Hero',
      tabUrls,
      skipTab1 = false,
      condoName = '',
      initialPrompt = '',
      referenceImage = '',
      images = [],
      prefix = 'fb_hero',
    } = payload || {};
    try {
      const workerCount = skipTab1 ? 1 : 2;
      const tabs = await ensureInsiteTabsPool({
        profileKey,
        profileName,
        groupName,
        tabUrls,
        workerCount,
        visible: insiteSession.visible,
      });

      let stage2Prompt = initialPrompt;
      if (!skipTab1 && tabs.length >= 2 && initialPrompt) {
        emitInsiteProgress({
          kind: 'hero',
          groupName,
          step: 'stage1_running',
          message: `Insite Tab #1: generating prompt for ${condoName || 'Hero'}...`,
        });
        const t1Res = await runChatGptPromptInInsiteTab(tabs[0], {
          filePaths: [],
          prompt: initialPrompt,
          expectImage: false,
          runToken: myRunToken,
          timeoutMs: 90000,
        });
        if (t1Res?.ok && t1Res.text) {
          stage2Prompt = t1Res.text;
        }
      }

      if (myRunToken !== insiteRunToken) return { ok: false, cancelled: true };

      const targetTab = (!skipTab1 && tabs.length >= 2) ? tabs[1] : tabs[0];
      insiteSession.activeTabId = targetTab.id;
      layoutInsiteActiveTab();
      emitInsiteTabsState();

      const rawAttachList = [referenceImage, ...images].filter(Boolean);
      const attachPaths = await materializeGroupImages(rawAttachList);

      emitInsiteProgress({
        kind: 'hero',
        groupName,
        step: 'generating_image',
        message: `Insite Tab: attaching ${attachPaths.length} photo(s) & generating Hero image...`,
      });

      const genRes = await runChatGptPromptInInsiteTab(targetTab, {
        filePaths: attachPaths,
        prompt: stage2Prompt || `Generate a luxury real estate hero image for ${condoName || 'condominium'}.`,
        expectImage: true,
        runToken: myRunToken,
        timeoutMs: 180000,
      });

      if (!genRes?.ok) {
        return { ok: false, error: genRes?.error || 'Hero generation failed in Insite Browser' };
      }

      // Also save under mac_companion naming convention if possible
      const safeCondo = String(condoName || 'Property').replace(/[^a-zA-Z0-9]+/g, '_');
      const finalFile = `${prefix}_${safeCondo}_${Date.now()}.png`;
      let finalUrl = genRes.imageUrl || genRes.dataUrl;
      if (genRes.dataUrl) {
        try {
          const r = await fetch('http://127.0.0.1:9224/save-generated-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: genRes.dataUrl, filename: finalFile, condo_name: condoName }),
            signal: AbortSignal.timeout(10000),
          }).then((resp) => resp.json()).catch(() => null);
          if (r?.url || r?.file_url) finalUrl = r.url || r.file_url;
        } catch (_) {}
      }

      emitInsiteProgress({
        kind: 'hero',
        groupName,
        step: 'completed',
        downloaded_image_url: finalUrl,
        downloaded_data_url: genRes.dataUrl || finalUrl,
        message: `✓ Hero image generated inside Insite Browser [${groupName}]!`,
      });

      return {
        ok: true,
        downloaded_image_url: finalUrl,
        downloaded_data_url: genRes.dataUrl || finalUrl,
      };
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
    mainWindow.webContents.on('did-start-loading', () => {
      closeAllInsiteTabs();
      closeActiveGroupView();
    });
    mainWindow.webContents.on('render-process-gone', () => {
      closeAllInsiteTabs();
      closeActiveGroupView();
    });
  };
  attachMainReloadCleanup();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow().then(attachMainReloadCleanup).catch(() => {});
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
