const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { chromium } = require('playwright');

const PROFILES_DIR = process.env.BROWSER_PROFILES_DIR || path.join(__dirname, '..', 'browser-profiles');
const STORAGE_DIR = process.env.STORAGE_DIR || path.join(__dirname, '..', 'storage');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const GENERATED_DIR = path.join(STORAGE_DIR, 'generated');
const API_INTERNAL_ORIGIN = process.env.API_INTERNAL_ORIGIN || 'http://api:8085';

fs.mkdirSync(PROFILES_DIR, { recursive: true });
fs.mkdirSync(GENERATED_DIR, { recursive: true });

const profileContexts = new Map();
const profileLaunchPromises = new Map();
const tabPages = new Map(); // tabId -> { page, ctx, cleanKey }
const cdpSessions = new WeakMap();
const desiredPageDims = new WeakMap();

async function getCdpSession(ctx, page) {
  let cdp = cdpSessions.get(page);
  if (!cdp && ctx && typeof ctx.newCDPSession === 'function') {
    cdp = await ctx.newCDPSession(page).catch(() => null);
    if (cdp) cdpSessions.set(page, cdp);
  }
  return cdp;
}

async function applyExactViewport(ctx, page, w, h) {
  const prev = desiredPageDims.get(page);
  if (prev && Math.abs(prev.width - w) <= 6 && Math.abs(prev.height - h) <= 6) {
    return prev;
  }
  await page.setViewportSize({ width: w, height: h }).catch(() => {});
  const cdp = await getCdpSession(ctx, page);
  if (cdp) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: h,
      deviceScaleFactor: 1,
      mobile: false,
    }).catch(() => {});
  }
  const dims = { width: w, height: h };
  desiredPageDims.set(page, dims);
  return dims;
}

async function captureFastPageFrame(ctx, page) {
  const dims = desiredPageDims.get(page) || page.viewportSize() || { width: 1080, height: 720 };
  const cdp = await getCdpSession(ctx, page);
  if (cdp) {
    try {
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 68,
        clip: { x: 0, y: 0, width: dims.width, height: dims.height, scale: 1 },
      });
      if (data) return { screenshot: `data:image/jpeg;base64,${data}`, ...dims };
    } catch (_) {
      cdpSessions.delete(page);
    }
  }
  const buf = await page.screenshot({ type: 'jpeg', quality: 68, animations: 'allow' });
  return { screenshot: `data:image/jpeg;base64,${buf.toString('base64')}`, ...dims };
}

function getCookieBackupPath(cleanKey) {
  return path.join(PROFILES_DIR, `insite_cookies_${cleanKey}.json`);
}

function isBlockedGoogleCookieDomain(domain) {
  const dom = String(domain || '').toLowerCase();
  return /(^|\.)(google\.|youtube\.|youtu\.be|gstatic\.|googleapis\.|googleusercontent\.|gmail\.|1e100\.|doubleclick\.|googleadservices\.)/.test(dom);
}

function isFacebookCookieDomain(domain) {
  const dom = String(domain || '').toLowerCase();
  return dom.includes('facebook.com') || dom.includes('messenger.com') || dom.includes('fbcdn.net');
}

function shouldSkipDatacenterFbCookies() {
  if (process.platform === 'darwin') return false;
  if (String(process.env.ALLOW_DATACENTER_FB_COOKIE_SYNC || '').toLowerCase() === 'true') return false;
  return !Boolean(String(process.env.BROWSER_PROXY_SERVER || '').trim());
}

function loadBackedUpCookies(cleanKey) {
  try {
    const p = getCookieBackupPath(cleanKey);
    if (!fs.existsSync(p)) return [];
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8') || '[]');
    if (!Array.isArray(parsed)) return [];
    const skipFb = shouldSkipDatacenterFbCookies();
    return parsed.filter((c) => c && !isBlockedGoogleCookieDomain(c.domain) && (!skipFb || !isFacebookCookieDomain(c.domain)));
  } catch (_) {
    return [];
  }
}

async function addCookiesResilient(ctx, cookiesList) {
  if (!ctx || !Array.isArray(cookiesList) || cookiesList.length === 0) return 0;
  let importedCount = 0;
  try {
    await ctx.addCookies(cookiesList);
    importedCount = cookiesList.length;
  } catch (_) {
    for (const ck of cookiesList) {
      try {
        await ctx.addCookies([ck]);
        importedCount++;
      } catch (_) {}
    }
  }
  return importedCount;
}

function sanitizeKey(raw) {
  let s = String(raw || 'Default').trim();
  for (const prefix of ['persist:insite-', 'persist_insite-', 'chrome_sync:']) {
    if (s.toLowerCase().startsWith(prefix)) {
      s = s.slice(prefix.length);
      break;
    }
  }
  return s
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'default';
}

function loadSyncedCookiesForProfile(cleanKey) {
  try {
    const filePath = path.join(DATA_DIR, 'fb_synced_sessions.json');
    if (!fs.existsSync(filePath)) return [];
    const store = JSON.parse(fs.readFileSync(filePath, 'utf8') || '{}');
    const profiles = store && store.profiles ? store.profiles : {};
    const rec =
      profiles[cleanKey] ||
      (store.active_profile_key ? profiles[sanitizeKey(store.active_profile_key)] : null) ||
      Object.values(profiles).find((p) => p && Array.isArray(p.cookies) && p.cookies.length > 0) ||
      null;
    if (rec && Array.isArray(rec.cookies) && rec.cookies.length > 0) {
      return rec.cookies;
    }
  } catch (_) {}
  return [];
}

function normalizeCookiesList(cookies) {
  const skipFb = shouldSkipDatacenterFbCookies();
  return (Array.isArray(cookies) ? cookies : [])
    .filter((c) => {
      if (!c || !c.name || c.value === undefined) return false;
      if (isBlockedGoogleCookieDomain(c.domain)) return false;
      if (skipFb && isFacebookCookieDomain(c.domain)) return false;
      return true;
    })
    .map((c) => {
      const name = String(c.name);
      const rawSS = String(c.sameSite || '').toLowerCase();
      const sameSite = rawSS === 'no_restriction' || rawSS === 'none' ? 'None' : rawSS === 'strict' ? 'Strict' : 'Lax';
      let dom = String(c.domain || '.facebook.com').trim();
      if (name.startsWith('__Host-')) dom = dom.replace(/^\./, '');
      const secure = name.startsWith('__Host-') || name.startsWith('__Secure-') || sameSite === 'None'
        ? true
        : c.secure !== false;
      const out = {
        name,
        value: String(c.value),
        domain: dom,
        path: name.startsWith('__Host-') ? '/' : (c.path || '/'),
        secure,
        httpOnly: Boolean(c.httpOnly),
        sameSite,
      };
      const exp = Number(c.expirationDate ?? c.expires);
      if (Number.isFinite(exp) && exp > 0) out.expires = exp;
      return out;
    });
}

function cleanStaleProfileLocks(profilePath) {
  for (const name of ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'lockfile']) {
    const p = path.join(profilePath, name);
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch (_) {}
  }
}

function getProxyConfig() {
  const server = String(process.env.BROWSER_PROXY_SERVER || '').trim();
  if (!server) return undefined;
  const proxy = { server };
  const username = String(process.env.BROWSER_PROXY_USERNAME || '').trim();
  const password = String(process.env.BROWSER_PROXY_PASSWORD || '').trim();
  if (username) proxy.username = username;
  if (password) proxy.password = password;
  return proxy;
}

async function getOrLaunchProfileContext(profileKey = 'Default') {
  const cleanKey = sanitizeKey(profileKey);
  const existing = profileContexts.get(cleanKey);
  if (existing) {
    try {
      // Probe if context is still alive
      existing.pages();
      return existing;
    } catch (_) {
      profileContexts.delete(cleanKey);
    }
  }

  if (profileLaunchPromises.has(cleanKey)) {
    return profileLaunchPromises.get(cleanKey);
  }

  const p = (async () => {
    const profilePath = path.join(PROFILES_DIR, `insite_${cleanKey}`);
    fs.mkdirSync(profilePath, { recursive: true });
    cleanStaleProfileLocks(profilePath);

    const launchArgs = [
      '--test-type',
      '--window-position=0,0',
      '--window-size=1280,800',
      '--disable-profile-error-dialogs',
      '--disable-session-crashed-bubble',
      '--hide-crash-restore-bubble',
      '--suppress-message-center-popups',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-infobars',
      '--disable-blink-features=AutomationControlled',
      '--disable-features=ProfilePickerOnStartup,DestroyProfileOnBrowserClose,OptimizationHints,MediaRouter,LensOverlay,HttpsUpgrades,Translate',
    ];
    if (process.platform !== 'darwin') {
      launchArgs.push('--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage');
    }

    const opts = {
      headless: false,
      acceptDownloads: true,
      viewport: { width: 1080, height: 720 },
      args: launchArgs,
      ignoreDefaultArgs: ['--enable-automation'],
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    };
    const proxy = getProxyConfig();
    if (proxy) opts.proxy = proxy;

    const ctx = await chromium.launchPersistentContext(profilePath, opts);
    await ctx.addInitScript(() => {
      try {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        if (!window.chrome) window.chrome = { runtime: {} };
        Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en', 'th'] });
      } catch (_) {}
    }).catch(() => {});
    // Restore safe persisted workflow cookies (never Google cookies, never datacenter-replayed FB cookies without proxy)
    try {
      const backedUp = loadBackedUpCookies(cleanKey);
      if (backedUp.length > 0) {
        await addCookiesResilient(ctx, backedUp);
      }
      if (!shouldSkipDatacenterFbCookies()) {
        const curCookies = await ctx.cookies(['https://www.facebook.com']).catch(() => []);
        const hasFBAuth = curCookies.some((c) => c.name === 'c_user' && c.value) && curCookies.some((c) => c.name === 'xs' && c.value);
        if (!hasFBAuth) {
          const savedCookies = loadSyncedCookiesForProfile(cleanKey);
          if (savedCookies.length > 0) {
            await addCookiesResilient(ctx, normalizeCookiesList(savedCookies));
          }
        }
      }
    } catch (_) {}
    ctx.on('close', () => {
      profileContexts.delete(cleanKey);
      for (const [tid, entry] of tabPages.entries()) {
        if (entry.cleanKey === cleanKey || entry.ctx === ctx) {
          tabPages.delete(tid);
        }
      }
    });
    profileContexts.set(cleanKey, ctx);
    return ctx;
  })();

  profileLaunchPromises.set(cleanKey, p);
  try {
    return await p;
  } finally {
    profileLaunchPromises.delete(cleanKey);
  }
}

async function getOrCreateTabPage(profileKey, opts = {}) {
  const { tabId = '', targetUrl = '', openIfMissing = true, forceNavigate = false } = opts || {};
  const cleanTabId = String(tabId || '').trim();
  const cleanKey = sanitizeKey(profileKey);

  if (cleanTabId && tabPages.has(cleanTabId)) {
    const existing = tabPages.get(cleanTabId);
    if (existing?.page && !existing.page.isClosed()) {
      await existing.page.bringToFront().catch(() => {});
      const cur = existing.page.url() || '';
      if (targetUrl && (forceNavigate || !cur || cur === 'about:blank')) {
        await existing.page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      }
      return { ctx: existing.ctx, page: existing.page, tabId: cleanTabId };
    }
    tabPages.delete(cleanTabId);
  }

  const ctx = await getOrLaunchProfileContext(profileKey);
  const livePages = ctx.pages().filter((pg) => !pg.isClosed());
  const boundPages = new Set(Array.from(tabPages.values()).map((e) => e.page));

  let page = null;
  if (cleanTabId) {
    // Reuse a blank unbound page first (e.g. Chromium initial about:blank tab) before spawning another
    page = livePages.find((pg) => !boundPages.has(pg) && (pg.url() || 'about:blank') === 'about:blank') || null;
    if (!page && openIfMissing) {
      page = await ctx.newPage();
    }
    if (!page) {
      page = livePages[0] || await ctx.newPage();
    }
    tabPages.set(cleanTabId, { page, ctx, cleanKey });
    page.on('close', () => {
      if (tabPages.get(cleanTabId)?.page === page) {
        tabPages.delete(cleanTabId);
      }
    });
  } else {
    page = livePages[0] || (await ctx.newPage());
  }

  await page.bringToFront().catch(() => {});
  if (targetUrl) {
    const cur = page.url() || '';
    if (forceNavigate || !cur || cur === 'about:blank') {
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    }
  }
  return { ctx, page, tabId: cleanTabId };
}

async function getProfilePage(profileKey, targetUrl, tabId = '') {
  return getOrCreateTabPage(profileKey, {
    tabId,
    targetUrl,
    openIfMissing: true,
    forceNavigate: false,
  });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}'));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function downloadToBuffer(rawUrl, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 5) return reject(new Error('Too many redirects'));
    let fullUrl = String(rawUrl || '').trim();
    if (fullUrl.startsWith('/storage/') || fullUrl.startsWith('/api/')) {
      fullUrl = `${API_INTERNAL_ORIGIN}${fullUrl}`;
    }
    const client = fullUrl.startsWith('https:') ? https : http;
    const req = client.get(fullUrl, { timeout: 30000 }, (resp) => {
      if (resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location) {
        return resolve(downloadToBuffer(resp.headers.location, redirectCount + 1));
      }
      if (resp.statusCode !== 200) {
        return reject(new Error(`HTTP ${resp.statusCode} fetching ${fullUrl}`));
      }
      const chunks = [];
      resp.on('data', (c) => chunks.push(c));
      resp.on('end', () => resolve({ buffer: Buffer.concat(chunks), contentType: resp.headers['content-type'] || '' }));
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('Download timeout'));
    });
  });
}

async function materializeInputFiles(items = [], workDir, prefix = 'img') {
  fs.mkdirSync(workDir, { recursive: true });
  const outPaths = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const src = typeof item === 'string'
      ? item
      : (item?.url || item?.stored_url || item?.source_url || item?.data_url || item?.dataUrl || '');
    if (!src) continue;
    try {
      let buf = null;
      let ext = 'png';
      if (src.startsWith('data:image/')) {
        const m = src.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (!m) continue;
        ext = m[1].replace('jpeg', 'jpg').split('+')[0];
        buf = Buffer.from(m[2], 'base64');
      } else if (src.startsWith('http://') || src.startsWith('https://') || src.startsWith('/storage/') || src.startsWith('/api/')) {
        const dl = await downloadToBuffer(src);
        buf = dl.buffer;
        if (dl.contentType.includes('jpeg') || src.toLowerCase().includes('.jpg')) ext = 'jpg';
        else if (dl.contentType.includes('webp') || src.toLowerCase().includes('.webp')) ext = 'webp';
      } else if (fs.existsSync(src)) {
        outPaths.push(src);
        continue;
      }
      if (buf && buf.length > 200) {
        const dest = path.join(workDir, `${prefix}_${i + 1}.${ext}`);
        fs.writeFileSync(dest, buf);
        outPaths.push(dest);
      }
    } catch (e) {
      console.warn('[InsiteVPS] Failed to materialize image:', e.message);
    }
  }
  return outPaths;
}

async function saveBufferToStorage(runId, filename, buf) {
  const cleanRun = sanitizeKey(runId || `run_${Date.now()}`);
  const cleanName = String(filename || `output_${Date.now()}.png`).replace(/[^a-zA-Z0-9._-]+/g, '_');
  const dir = path.join(GENERATED_DIR, cleanRun);
  fs.mkdirSync(dir, { recursive: true });
  const fullPath = path.join(dir, cleanName);
  fs.writeFileSync(fullPath, buf);
  return `/storage/generated/${cleanRun}/${cleanName}`;
}

async function savePageScreenshot(page, runId, name) {
  try {
    const buf = await page.screenshot({ type: 'png' });
    return await saveBufferToStorage(runId, name, buf);
  } catch (_) {
    return '';
  }
}

async function inspectProfileSession(profileKey) {
  const cleanKey = sanitizeKey(profileKey);
  const profileDir = path.join(PROFILES_DIR, `insite_${cleanKey}`);
  const existsOnDisk = fs.existsSync(profileDir);
  const ctx = profileContexts.get(cleanKey);
  let fbConnected = false;
  let chatgptConnected = false;
  let activeUrl = '';
  const cookiesSource = [];
  if (ctx) {
    try {
      cookiesSource.push(...(await ctx.cookies()));
      const livePage = ctx.pages().find((p) => !p.isClosed());
      activeUrl = livePage ? livePage.url() : '';
    } catch (_) {}
  } else {
    cookiesSource.push(...loadBackedUpCookies(cleanKey));
  }
  if (cookiesSource.length > 0) {
    const hasCUser = cookiesSource.some((c) => String(c.domain || '').includes('facebook.com') && c.name === 'c_user' && c.value);
    const hasXs = cookiesSource.some((c) => String(c.domain || '').includes('facebook.com') && c.name === 'xs' && c.value);
    fbConnected = hasCUser && hasXs;
    chatgptConnected = cookiesSource.some(
      (c) => (String(c.domain || '').includes('chatgpt.com') || String(c.domain || '').includes('openai.com')) &&
             (String(c.name || '').includes('session-token') || c.name === 'oai-did') && c.value
    );
  }
  return {
    profileKey: cleanKey,
    existsOnDisk,
    isOpen: Boolean(ctx),
    fbConnected,
    chatgptConnected,
    activeUrl,
  };
}

async function runChatGptPromptOnPage(page, opts = {}) {
  const {
    tabUrl = 'https://chatgpt.com',
    filePaths = [],
    prompt = '',
    expectImage = true,
    timeoutMs = 240000,
    runId = `run_${Date.now()}`,
    outputName = `chatgpt_${Date.now()}.png`,
  } = opts;

  const targetUrl = tabUrl && tabUrl.includes('chatgpt.com') ? tabUrl : 'https://chatgpt.com';
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2000);

  // Detect login or Cloudflare challenge
  const gateState = await page.evaluate(() => {
    const txt = (document.body?.innerText || '').toLowerCase();
    const hasLoginBtn = Boolean(
      document.querySelector('[data-testid="login-button"], a[href*="/auth/login"], button:has-text("Log in")')
    ) || (txt.includes('log in') && txt.includes('sign up') && !document.querySelector('#prompt-textarea'));
    const hasCloudflare = txt.includes('verify you are human') || Boolean(document.querySelector('iframe[src*="challenges.cloudflare.com"]'));
    return {
      hasLoginBtn,
      hasCloudflare,
      hasComposer: Boolean(document.querySelector('#prompt-textarea, div[contenteditable="true"], textarea')),
      href: location.href,
    };
  });

  if (gateState.hasCloudflare) {
    const shot = await savePageScreenshot(page, runId, `cf_${Date.now()}.png`);
    return { ok: false, errorCode: 'CHALLENGE_REQUIRED', error: 'ChatGPT Cloudflare check detected. Open Remote Browser (/vnc/) to verify once.', screenshotUrl: shot };
  }
  if (!gateState.hasComposer || gateState.hasLoginBtn) {
    const shot = await savePageScreenshot(page, runId, `login_${Date.now()}.png`);
    return { ok: false, errorCode: 'LOGIN_REQUIRED', error: 'ChatGPT login required on VPS profile. Open Remote Browser (/vnc/) to sign in once.', screenshotUrl: shot };
  }

  // Record existing assistant state before sending
  const baseline = await page.evaluate(() => ({
    turnCount: document.querySelectorAll('[data-message-author-role="assistant"], article').length,
    imgSrcs: Array.from(document.querySelectorAll('img')).map((i) => i.currentSrc || i.src).filter(Boolean),
  }));

  if (Array.isArray(filePaths) && filePaths.length > 0) {
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles(filePaths);
    await page.waitForTimeout(Math.min(12000, 2500 + filePaths.length * 1000));
  }

  const composer = page.locator('#prompt-textarea, div[contenteditable="true"], textarea').first();
  await composer.click();
  await composer.fill(prompt || '');
  await page.waitForTimeout(600);

  const sendBtn = page.locator('button[data-testid="send-button"], button[aria-label*="Send"]').first();
  if (await sendBtn.isVisible().catch(() => false)) {
    await sendBtn.click();
  } else {
    await composer.press('Enter');
  }

  const start = Date.now();
  let calm = 0;
  let lastImgSrc = '';
  let lastArtifactName = '';
  let lastText = '';

  while (Date.now() - start < timeoutMs) {
    await page.waitForTimeout(2500);
    const probe = await page.evaluate((base) => {
      const turns = Array.from(document.querySelectorAll('[data-message-author-role="assistant"], article'));
      const freshTurns = turns.slice(base.turnCount);
      const isStreaming = Boolean(document.querySelector('button[data-testid="stop-button"], button[aria-label*="Stop"]'));
      const prevSet = new Set(base.imgSrcs || []);

      // 1. Standard inline generated image
      let foundImg = '';
      for (const turn of freshTurns.length ? freshTurns : turns.slice(-2)) {
        const imgs = Array.from(turn.querySelectorAll('img'));
        for (const img of imgs) {
          const s = img.currentSrc || img.src || '';
          if (!s || prevSet.has(s)) continue;
          const r = img.getBoundingClientRect();
          if (r.width >= 150 && r.height >= 150 && !s.includes('avatar') && !s.includes('favicon')) {
            foundImg = s;
          }
        }
      }

      // 2. Downloadable file card (Code-Interpreter / PNG card)
      let foundArtifact = '';
      for (const turn of freshTurns.length ? freshTurns : turns.slice(-2)) {
        const els = Array.from(turn.querySelectorAll('a, button, div[role="button"], span'));
        for (const el of els) {
          const txt = (el.innerText || '').trim();
          const m = txt.match(/([^\s\/\\]+\.(?:png|jpe?g|webp))/i);
          if (m && txt.length < 180) {
            foundArtifact = m[1];
            break;
          }
        }
      }

      const lastTurnText = freshTurns.length
        ? (freshTurns[freshTurns.length - 1].innerText || '').trim()
        : (turns.length ? (turns[turns.length - 1].innerText || '').trim() : '');

      return {
        isStreaming,
        freshCount: freshTurns.length,
        foundImg,
        foundArtifact,
        lastTurnText,
      };
    }, baseline);

    lastText = probe.lastTurnText || lastText;
    if (!expectImage) {
      if (!probe.isStreaming && probe.freshCount > 0 && probe.lastTurnText.length > 5) {
        calm += 1;
        if (calm >= 2) {
          return { ok: true, text: probe.lastTurnText };
        }
      } else {
        calm = 0;
      }
      continue;
    }

    if (!probe.isStreaming && (probe.foundImg || probe.foundArtifact)) {
      calm += 1;
      lastImgSrc = probe.foundImg || lastImgSrc;
      lastArtifactName = probe.foundArtifact || lastArtifactName;
      if (calm >= 2) {
        break;
      }
    } else {
      calm = 0;
    }
  }

  if (!expectImage) {
    return { ok: false, error: 'Timed out waiting for ChatGPT text response', text: lastText };
  }

  // Case 1: Inline generated image -> fetch inside page context as base64 so cookies/auth apply
  if (lastImgSrc) {
    const b64 = await page.evaluate(async (imgUrl) => {
      try {
        const resp = await fetch(imgUrl, { credentials: 'include' });
        if (!resp.ok) return null;
        const blob = await resp.blob();
        return await new Promise((res) => {
          const fr = new FileReader();
          fr.onloadend = () => res(String(fr.result || ''));
          fr.readAsDataURL(blob);
        });
      } catch (_) {
        return null;
      }
    }, lastImgSrc);

    if (b64 && b64.startsWith('data:image/')) {
      const m = b64.match(/^data:image\/[^;]+;base64,(.+)$/);
      if (m) {
        const buf = Buffer.from(m[1], 'base64');
        const storageUrl = await saveBufferToStorage(runId, outputName, buf);
        return { ok: true, storageUrl, text: lastText };
      }
    }
  }

  // Case 2: Downloadable PNG/JPG card -> hover & click Download via Playwright download event
  if (lastArtifactName) {
    try {
      const card = page.locator(`text=${lastArtifactName}`).last();
      await card.scrollIntoViewIfNeeded().catch(() => {});
      await card.hover().catch(() => {});
      const dlPromise = page.waitForEvent('download', { timeout: 15000 });
      // Click card or nearby download icon button
      const container = card.locator('xpath=ancestor::*[self::button or self::a or @role="button" or contains(@class,"rounded")][1]');
      const dlBtn = container.locator('button, a[download], svg').last();
      if (await dlBtn.isVisible().catch(() => false)) {
        await dlBtn.click({ force: true });
      } else {
        await card.click({ force: true });
      }
      const download = await dlPromise;
      const tmpFile = path.join('/tmp', `dl_${Date.now()}_${download.suggestedFilename() || outputName}`);
      await download.saveAs(tmpFile);
      const buf = fs.readFileSync(tmpFile);
      try { fs.unlinkSync(tmpFile); } catch (_) {}
      const storageUrl = await saveBufferToStorage(runId, outputName, buf);
      return { ok: true, storageUrl, text: lastText };
    } catch (e) {
      const shot = await savePageScreenshot(page, runId, `artifact_fail_${Date.now()}.png`);
      return { ok: false, error: `Artifact download failed (${lastArtifactName}): ${e.message}`, screenshotUrl: shot };
    }
  }

  const shot = await savePageScreenshot(page, runId, `timeout_${Date.now()}.png`);
  return { ok: false, error: 'Timed out waiting for generated image from ChatGPT', screenshotUrl: shot, text: lastText };
}

function handleInsiteRequest(req, res, url, parsedReqUrl) {
  if (!url.startsWith('/insite/')) return false;

  // GET/POST /insite/profiles
  if (url === '/insite/profiles' && (req.method === 'GET' || req.method === 'POST')) {
    (async () => {
      try {
        const keys = new Set(['default', 'profile_7', 'profile_15']);
        if (fs.existsSync(PROFILES_DIR)) {
          for (const entry of fs.readdirSync(PROFILES_DIR)) {
            if (entry.startsWith('insite_cookies_') && entry.endsWith('.json')) {
              keys.add(sanitizeKey(entry.slice('insite_cookies_'.length, -5)));
            } else if (entry.startsWith('insite_')) {
              keys.add(sanitizeKey(entry.slice('insite_'.length)));
            }
          }
        }
        for (const k of profileContexts.keys()) keys.add(sanitizeKey(k));
        const profiles = [];
        for (const k of keys) {
          profiles.push(await inspectProfileSession(k));
        }
        sendJson(res, 200, { success: true, profiles });
      } catch (e) {
        sendJson(res, 500, { success: false, error: e.message });
      }
    })();
    return true;
  }

  // POST /insite/profile/open
  if (url === '/insite/profile/open' && req.method === 'POST') {
    (async () => {
      try {
        const body = await readJsonBody(req);
        const profileKey = body.profileKey || 'Default';
        const tabsInput = Array.isArray(body.tabs) ? body.tabs : null;
        if (tabsInput && tabsInput.length > 0) {
          let activePage = null;
          for (let idx = 0; idx < tabsInput.length; idx++) {
            const t = tabsInput[idx] || {};
            const resTab = await getOrCreateTabPage(t.profileKey || profileKey, {
              tabId: t.tabId || t.id || '',
              targetUrl: t.url || 'https://www.facebook.com',
              openIfMissing: true,
              forceNavigate: Boolean(t.forceNavigate),
            });
            if (idx === 0 || t.active) activePage = resTab.page;
          }
          if (activePage) await activePage.bringToFront().catch(() => {});
          const info = await inspectProfileSession(profileKey);
          return sendJson(res, 200, {
            success: true,
            ok: true,
            url: activePage ? activePage.url() : '',
            title: activePage ? await activePage.title().catch(() => '') : '',
            profile: info,
          });
        }
        const targetUrl = body.url || 'https://www.facebook.com';
        const tabId = String(body.tabId || '').trim();
        const forceNavigate = body.forceNavigate !== undefined ? Boolean(body.forceNavigate) : !tabId;
        const { page } = await getOrCreateTabPage(profileKey, {
          tabId,
          targetUrl,
          openIfMissing: true,
          forceNavigate,
        });
        const info = await inspectProfileSession(profileKey);
        sendJson(res, 200, {
          success: true,
          ok: true,
          url: page.url(),
          title: await page.title().catch(() => ''),
          profile: info,
        });
      } catch (e) {
        sendJson(res, 500, { success: false, ok: false, error: e.message });
      }
    })();
    return true;
  }

  // POST /insite/profile/switch
  if (url === '/insite/profile/switch' && req.method === 'POST') {
    (async () => {
      try {
        const body = await readJsonBody(req);
        const profileKey = body.profileKey || 'Default';
        const tabId = String(body.tabId || '').trim();
        const targetUrl = String(body.url || '').trim();
        const { page } = await getOrCreateTabPage(profileKey, {
          tabId,
          targetUrl,
          openIfMissing: true,
          forceNavigate: false,
        });
        const info = await inspectProfileSession(profileKey);
        sendJson(res, 200, {
          success: true,
          ok: true,
          url: page.url(),
          title: await page.title().catch(() => ''),
          profile: info,
        });
      } catch (e) {
        sendJson(res, 500, { success: false, ok: false, error: e.message });
      }
    })();
    return true;
  }

  // POST /insite/profile/close-tab
  if (url === '/insite/profile/close-tab' && req.method === 'POST') {
    (async () => {
      try {
        const body = await readJsonBody(req);
        const tabId = String(body.tabId || '').trim();
        const entry = tabId ? tabPages.get(tabId) : null;
        if (entry) {
          tabPages.delete(tabId);
          if (entry.page && !entry.page.isClosed()) {
            await entry.page.close().catch(() => {});
          }
        }
        sendJson(res, 200, { success: true, ok: true, tabId });
      } catch (e) {
        sendJson(res, 500, { success: false, ok: false, error: e.message });
      }
    })();
    return true;
  }

  // POST /insite/profile/import-cookies
  if (url === '/insite/profile/import-cookies' && req.method === 'POST') {
    (async () => {
      try {
        const body = await readJsonBody(req);
        const profileKey = body.profileKey || 'Default';
        const cookies = Array.isArray(body.cookies) ? body.cookies : [];
        if (cookies.length === 0) {
          return sendJson(res, 400, { success: false, error: 'cookies array required' });
        }
        const ctx = await getOrLaunchProfileContext(profileKey);
        const normalized = normalizeCookiesList(cookies);
        const cleanKey = sanitizeKey(profileKey);
        const importedCount = await addCookiesResilient(ctx, normalized);
        try {
          fs.writeFileSync(getCookieBackupPath(cleanKey), JSON.stringify(normalized), 'utf8');
        } catch (_) {}
        const info = await inspectProfileSession(profileKey);
        sendJson(res, 200, { success: true, importedCount, profile: info });
      } catch (e) {
        sendJson(res, 500, { success: false, error: e.message });
      }
    })();
    return true;
  }

  // POST /insite/profile/rehydrate — Re-applies backed-up synced Chrome cookies (ChatGPT, TikTok, FB, Google) to the live VPS tab
  if (url === '/insite/profile/rehydrate' && req.method === 'POST') {
    (async () => {
      try {
        const body = await readJsonBody(req);
        const profileKey = body.profileKey || 'Default';
        const cleanKey = sanitizeKey(profileKey);
        const tabId = String(body.tabId || '').trim();
        const ctx = await getOrLaunchProfileContext(profileKey);
        let cookiesToApply = loadBackedUpCookies(cleanKey);
        if (cookiesToApply.length === 0) {
          const fbFallback = loadSyncedCookiesForProfile(cleanKey);
          if (fbFallback.length > 0) cookiesToApply = normalizeCookiesList(fbFallback);
        }
        if (cookiesToApply.length === 0) {
          const info = await inspectProfileSession(profileKey);
          return sendJson(res, 200, {
            success: false,
            ok: false,
            count: 0,
            error: `No synced cookies saved for ${cleanKey} on server yet. Sync this profile on Mac Chrome first.`,
            profile: info,
          });
        }
        const appliedCount = await addCookiesResilient(ctx, cookiesToApply);
        const liveEntry = (tabId && tabPages.get(tabId)) || null;
        const page = (liveEntry && !liveEntry.page.isClosed())
          ? liveEntry.page
          : (ctx.pages().find((p) => !p.isClosed()) || null);
        if (page && page.url() && page.url() !== 'about:blank') {
          await page.reload({ waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
        }
        const info = await inspectProfileSession(profileKey);
        sendJson(res, 200, {
          success: true,
          ok: true,
          count: appliedCount,
          url: page ? page.url() : '',
          profile: info,
        });
      } catch (e) {
        sendJson(res, 500, { success: false, ok: false, error: e.message });
      }
    })();
    return true;
  }

  // POST /insite/profile/export-fb-cookies
  if (url === '/insite/profile/export-fb-cookies' && req.method === 'POST') {
    (async () => {
      try {
        const body = await readJsonBody(req);
        const profileKey = body.profileKey || 'Default';
        const ctx = await getOrLaunchProfileContext(profileKey);
        const allCookies = await ctx.cookies([
          'https://www.facebook.com',
          'https://m.facebook.com',
          'https://www.messenger.com',
        ]).catch(() => []);
        const fbCookies = allCookies.filter((c) => {
          const dom = String(c?.domain || '').toLowerCase();
          return dom.includes('facebook.com') || dom.includes('messenger.com') || dom.includes('fbcdn.net');
        });
        const cUserCookie = fbCookies.find((c) => c?.name === 'c_user' && c?.value);
        const xsCookie = fbCookies.find((c) => c?.name === 'xs' && c?.value);
        const cUser = cUserCookie ? String(cUserCookie.value) : '';
        sendJson(res, 200, {
          success: true,
          ok: true,
          is_connected: Boolean(cUser && xsCookie),
          c_user: cUser,
          cookies: fbCookies,
        });
      } catch (e) {
        sendJson(res, 500, { success: false, ok: false, error: e.message });
      }
    })();
    return true;
  }

  // GET /insite/profile/screenshot
  if (url === '/insite/profile/screenshot' && req.method === 'GET') {
    (async () => {
      try {
        const profileKey = parsedReqUrl.searchParams.get('profileKey') || 'Default';
        const ctx = await getOrLaunchProfileContext(profileKey);
        const page = ctx.pages().find((p) => !p.isClosed()) || (await ctx.newPage());
        const buf = await page.screenshot({ type: 'png' });
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
        res.end(buf);
      } catch (e) {
        sendJson(res, 500, { success: false, error: e.message });
      }
    })();
    return true;
  }

  // GET /insite/profile/frame — Fast CDP JPEG stream for interactive Cloud Viewport (no noVNC)
  if (url === '/insite/profile/frame' && req.method === 'GET') {
    (async () => {
      try {
        const profileKey = parsedReqUrl.searchParams.get('profileKey') || 'Default';
        const tabId = String(parsedReqUrl.searchParams.get('tabId') || '').trim();
        const reqW = Number(parsedReqUrl.searchParams.get('width') || 0);
        const reqH = Number(parsedReqUrl.searchParams.get('height') || 0);
        const { ctx, page } = await getOrCreateTabPage(profileKey, {
          tabId,
          openIfMissing: true,
          forceNavigate: false,
        });
        if (reqW > 0 && reqH > 0) {
          const w = Math.max(480, Math.min(1600, Math.round(reqW)));
          const h = Math.max(360, Math.min(1400, Math.round(reqH)));
          await applyExactViewport(ctx, page, w, h);
        }
        const frame = await captureFastPageFrame(ctx, page);
        const title = await page.title().catch(() => '');
        sendJson(res, 200, {
          ok: true,
          screenshot: frame.screenshot,
          url: page.url(),
          title,
          width: frame.width,
          height: frame.height,
        });
      } catch (e) {
        sendJson(res, 500, { ok: false, error: e.message });
      }
    })();
    return true;
  }

  // POST /insite/profile/interact — Forwards touch tap/scroll, mouse click/wheel & keyboard input to Playwright page
  if (url === '/insite/profile/interact' && req.method === 'POST') {
    (async () => {
      try {
        const body = await readJsonBody(req);
        const profileKey = body.profileKey || 'Default';
        const tabId = String(body.tabId || '').trim();
        const type = String(body.type || '').toLowerCase();
        const { ctx, page } = await getOrCreateTabPage(profileKey, {
          tabId,
          openIfMissing: true,
          forceNavigate: false,
        });
        if (type === 'click') {
          await page.mouse.click(Number(body.x) || 0, Number(body.y) || 0).catch(() => {});
        } else if (type === 'wheel') {
          await page.mouse.wheel(Number(body.deltaX) || 0, Number(body.deltaY) || 0).catch(() => {});
        } else if (type === 'type' && typeof body.text === 'string') {
          await page.keyboard.insertText(body.text).catch(() => {});
        } else if (type === 'key' && body.key) {
          await page.keyboard.press(String(body.key)).catch(() => {});
        } else if (type === 'goto' && body.url) {
          let next = String(body.url).trim();
          if (!/^https?:\/\//i.test(next)) next = `https://${next}`;
          await page.goto(next, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        } else if (type === 'back') {
          await page.goBack({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
        } else if (type === 'forward') {
          await page.goForward({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
        } else if (type === 'reload') {
          await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        } else if (type === 'resize') {
          const w = Math.max(480, Math.min(1600, Math.round(Number(body.width) || 1080)));
          const h = Math.max(360, Math.min(1400, Math.round(Number(body.height) || 720)));
          await applyExactViewport(ctx, page, w, h);
        }
        const frame = await captureFastPageFrame(ctx, page).catch(() => ({ screenshot: '', width: 1080, height: 720 }));
        const title = await page.title().catch(() => '');
        sendJson(res, 200, {
          ok: true,
          screenshot: frame.screenshot,
          url: page.url(),
          title,
          width: frame.width,
          height: frame.height,
        });
      } catch (e) {
        sendJson(res, 500, { ok: false, error: e.message });
      }
    })();
    return true;
  }

  // POST /insite/profile/nav-action
  if (url === '/insite/profile/nav-action' && req.method === 'POST') {
    (async () => {
      try {
        const body = await readJsonBody(req);
        const profileKey = body.profileKey || 'Default';
        const tabId = String(body.tabId || '').trim();
        const type = String(body.type || '').toLowerCase();
        const targetUrl = String(body.url || '').trim();
        const { page } = await getOrCreateTabPage(profileKey, { tabId, openIfMissing: true, forceNavigate: false });
        if (type === 'back') await page.goBack({ timeout: 15000 }).catch(() => {});
        else if (type === 'forward') await page.goForward({ timeout: 15000 }).catch(() => {});
        else if (type === 'reload') await page.reload({ timeout: 30000 }).catch(() => {});
        else if (type === 'goto' && targetUrl) {
          const normalized = /^https?:\/\//i.test(targetUrl) ? targetUrl : `https://${targetUrl}`;
          await page.goto(normalized, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
        }
        const info = await inspectProfileSession(profileKey);
        sendJson(res, 200, { success: true, ok: true, url: page.url(), title: await page.title().catch(() => ''), profile: info });
      } catch (e) {
        sendJson(res, 500, { success: false, ok: false, error: e.message });
      }
    })();
    return true;
  }

  // POST /insite/profile/close
  if (url === '/insite/profile/close' && req.method === 'POST') {
    (async () => {
      try {
        const body = await readJsonBody(req);
        const cleanKey = sanitizeKey(body.profileKey || 'Default');
        const ctx = profileContexts.get(cleanKey);
        if (body.clearCookies) {
          try {
            const bp = getCookieBackupPath(cleanKey);
            if (fs.existsSync(bp)) fs.unlinkSync(bp);
          } catch (_) {}
        }
        if (ctx) {
          if (body.clearCookies) await ctx.clearCookies().catch(() => {});
          await ctx.close().catch(() => {});
          profileContexts.delete(cleanKey);
        }
        sendJson(res, 200, { success: true, profileKey: cleanKey });
      } catch (e) {
        sendJson(res, 500, { success: false, error: e.message });
      }
    })();
    return true;
  }

  // POST /insite/chatgpt/run-enhance
  if (url === '/insite/chatgpt/run-enhance' && req.method === 'POST') {
    (async () => {
      const workDir = `/tmp/insite-vps-${Date.now()}`;
      try {
        const body = await readJsonBody(req);
        const profileKey = body.profileKey || 'Profile 15';
        const runId = body.runId || `enhance_${Date.now()}`;
        const images = Array.isArray(body.images) ? body.images : [];
        const prompt = body.prompt || 'Enhance this real estate photo with natural balanced lighting and crisp clarity.';
        const tabUrls = Array.isArray(body.tabUrls) && body.tabUrls.length ? body.tabUrls : ['https://chatgpt.com'];
        const tabIds = Array.isArray(body.tabIds) ? body.tabIds : (body.tabId ? [body.tabId] : []);

        const filePaths = await materializeInputFiles(images, workDir, 'src');
        if (filePaths.length === 0) {
          return sendJson(res, 400, { success: false, error: 'No source images could be loaded' });
        }

        const results = [];
        const photosMap = {};
        const enhancedList = [];
        let ownTempPage = false;
        let page = null;
        if (tabIds.length > 0) {
          const bound = await getOrCreateTabPage(profileKey, { tabId: tabIds[0], targetUrl: tabUrls[0], openIfMissing: true });
          page = bound.page;
        } else {
          const bound = await getOrCreateTabPage(profileKey, { tabId: `enhance_${runId}`, targetUrl: tabUrls[0], openIfMissing: true });
          page = bound.page;
        }
        try {
          for (let i = 0; i < filePaths.length; i++) {
            const imgMeta = images[i];
            const posNum = Number(imgMeta?.original_position ?? imgMeta?.index ?? (i + 1));
            const origPos = Math.max(0, posNum - 1);
            const itemPrompt = imgMeta?.resolved_prompt || prompt;
            const tabUrl = tabUrls[i % tabUrls.length] || 'https://chatgpt.com';
            const assignedTabId = tabIds.length > 0 ? tabIds[i % tabIds.length] : `enhance_${runId}_${i % Math.max(1, tabUrls.length)}`;
            const tabRes = await getOrCreateTabPage(profileKey, { tabId: assignedTabId, targetUrl: tabUrl, openIfMissing: true });
            page = tabRes.page;
            await page.bringToFront().catch(() => {});
            const resItem = await runChatGptPromptOnPage(page, {
              tabUrl,
              filePaths: [filePaths[i]],
              prompt: itemPrompt,
              expectImage: true,
              runId,
              outputName: `enhanced_${posNum}_${Date.now()}.png`,
            });
            results.push({ index: posNum, ...resItem });
            if (resItem.ok && resItem.storageUrl) {
              photosMap[origPos] = resItem.storageUrl;
              enhancedList.push({
                position: posNum,
                url: resItem.storageUrl,
                backend_url: resItem.storageUrl,
              });
            }
            if (!resItem.ok && (resItem.errorCode === 'LOGIN_REQUIRED' || resItem.errorCode === 'CHALLENGE_REQUIRED')) {
              return sendJson(res, 200, {
                ok: false,
                success: false,
                errorCode: resItem.errorCode,
                error: resItem.error,
                screenshotUrl: resItem.screenshotUrl,
                photosMap,
                enhancedList,
                completed: Object.keys(photosMap).length,
                results,
              });
            }
          }
        } finally {
          if (ownTempPage && page) await page.close().catch(() => {});
        }

        const okCount = Object.keys(photosMap).length;
        sendJson(res, 200, {
          ok: okCount > 0,
          success: okCount > 0,
          completed: okCount,
          photosMap,
          enhancedList,
          images: results.filter((r) => r.ok).map((r) => r.storageUrl),
          results,
        });
      } catch (e) {
        sendJson(res, 500, { success: false, error: e.message });
      } finally {
        try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
      }
    })();
    return true;
  }

  // POST /insite/chatgpt/run-hero
  if (url === '/insite/chatgpt/run-hero' && req.method === 'POST') {
    (async () => {
      const workDir = `/tmp/insite-hero-${Date.now()}`;
      try {
        const body = await readJsonBody(req);
        const profileKey = body.profileKey || 'Profile 15';
        const runId = body.runId || `hero_${Date.now()}`;
        const tabUrls = Array.isArray(body.tabUrls) && body.tabUrls.length ? body.tabUrls : ['https://chatgpt.com'];
        const tabIds = Array.isArray(body.tabIds) ? body.tabIds : (body.tabId ? [body.tabId] : []);
        const referenceImage = body.referenceImage || '';
        const images = Array.isArray(body.images) ? body.images : [];
        const initialPrompt = body.initialPrompt || '';
        const skipTab1 = Boolean(body.skipTab1);
        const prefix = sanitizeKey(body.prefix || 'hero');

        let stage2Prompt = initialPrompt;
        if (!skipTab1 && initialPrompt && tabUrls.length >= 2) {
          const tab1Bound = await getOrCreateTabPage(profileKey, {
            tabId: tabIds[0] || `hero_${runId}_t1`,
            targetUrl: tabUrls[0],
            openIfMissing: true,
          });
          await tab1Bound.page.bringToFront().catch(() => {});
          const t1 = await runChatGptPromptOnPage(tab1Bound.page, {
            tabUrl: tabUrls[0],
            filePaths: [],
            prompt: initialPrompt,
            expectImage: false,
            timeoutMs: 90000,
            runId,
          });
          if (!t1.ok && (t1.errorCode === 'LOGIN_REQUIRED' || t1.errorCode === 'CHALLENGE_REQUIRED')) {
            return sendJson(res, 200, { success: false, errorCode: t1.errorCode, error: t1.error, screenshotUrl: t1.screenshotUrl });
          }
          if (t1.ok && t1.text) stage2Prompt = t1.text;
        }

        const inputItems = referenceImage ? [referenceImage, ...images] : images;
        const filePaths = await materializeInputFiles(inputItems, workDir, prefix);
        const targetTabUrl = tabUrls.length >= 2 ? tabUrls[1] : tabUrls[0];
        const targetTabId = tabIds.length >= 2 ? tabIds[1] : (tabIds[0] || `hero_${runId}_t2`);
        const tab2Bound = await getOrCreateTabPage(profileKey, {
          tabId: targetTabId,
          targetUrl: targetTabUrl,
          openIfMissing: true,
        });
        await tab2Bound.page.bringToFront().catch(() => {});
        const t2 = await runChatGptPromptOnPage(tab2Bound.page, {
          tabUrl: targetTabUrl,
          filePaths,
          prompt: stage2Prompt,
          expectImage: true,
          runId,
          outputName: `${prefix}_${Date.now()}.png`,
        });

        sendJson(res, 200, {
          ok: Boolean(t2.ok),
          success: Boolean(t2.ok),
          imageUrl: t2.storageUrl || '',
          downloaded_image_url: t2.storageUrl || '',
          downloaded_data_url: t2.storageUrl || '',
          filename: `${prefix}_${Date.now()}.png`,
          localPath: t2.storageUrl || '',
          errorCode: t2.errorCode || '',
          error: t2.error || '',
          screenshotUrl: t2.screenshotUrl || '',
          promptUsed: stage2Prompt,
        });
      } catch (e) {
        sendJson(res, 500, { success: false, error: e.message });
      } finally {
        try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
      }
    })();
    return true;
  }

  // POST /insite/facebook/publish (handles TikTok Studio, Meta Business Suite, Facebook Group & Marketplace)
  if (url === '/insite/facebook/publish' && req.method === 'POST') {
    (async () => {
      const workDir = `/tmp/insite-fb-${Date.now()}`;
      try {
        const body = await readJsonBody(req);
        const profileKey = body.profileKey || 'Default';
        const tabId = String(body.tabId || '').trim();
        const rawTargetUrl = String(body.targetUrl || '').trim();
        const runId = body.runId || `fb_${Date.now()}`;
        const title = String(body.title || '').trim();
        const description = String(body.description || '').trim();
        const hashtags = Array.isArray(body.hashtags) ? body.hashtags.map((h) => String(h || '').trim()).filter(Boolean) : [];
        const caption = String(body.caption || [description, hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')].filter(Boolean).join('\n\n'));
        const images = Array.isArray(body.images) ? body.images : [];
        const batchSize = Math.max(1, Math.min(35, Number(body.batchSize) || 5));
        const autoPublish = Boolean(body.autoPublish);
        const rawMode = String(body.mode || body.platform || 'group').toLowerCase();
        const listing = body.listing || {};
        const targetUrl = rawTargetUrl || (
          rawMode === 'tiktok'
            ? 'https://www.tiktok.com/tiktokstudio/upload'
            : rawMode === 'meta'
              ? 'https://business.facebook.com/latest/composer'
              : rawMode === 'marketplace'
                ? 'https://www.facebook.com/marketplace/create/rental'
                : 'https://www.facebook.com'
        );
        const effMode =
          rawMode === 'tiktok' || targetUrl.toLowerCase().includes('tiktok.com')
            ? 'tiktok'
            : rawMode === 'marketplace' || targetUrl.toLowerCase().includes('/marketplace')
              ? 'marketplace'
              : rawMode === 'meta' || targetUrl.toLowerCase().includes('business.facebook.com')
                ? 'meta'
                : 'group';

        const { page } = await getOrCreateTabPage(profileKey, {
          tabId,
          targetUrl,
          openIfMissing: true,
          forceNavigate: false,
        });
        await page.bringToFront().catch(() => {});

        const currentUrl = page.url() || '';
        const shouldNavigate =
          !currentUrl ||
          currentUrl === 'about:blank' ||
          (!body.reuseCurrentTab && !currentUrl.startsWith(targetUrl.split('?')[0].slice(0, 30)));
        if (shouldNavigate) {
          await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
          await page.waitForTimeout(2500);
        } else {
          await page.waitForTimeout(800);
        }

        // Handle TikTok / Meta / Facebook login wall clearly while keeping page open for user sign-in
        const isLoginWall = await page.evaluate((modeStr) => {
          const u = (location.href || '').toLowerCase();
          if (modeStr === 'tiktok') {
            return u.includes('/login') || Boolean(document.querySelector('a[href*="/login"], button[data-e2e="top-login-button"]'));
          }
          return u.includes('/login') || Boolean(document.querySelector('input[name="email"][type="text"], input#email'));
        }, effMode);
        if (isLoginWall) {
          const shot = await savePageScreenshot(page, runId, `login_${Date.now()}.png`);
          return sendJson(res, 200, {
            success: false,
            errorCode: 'LOGIN_REQUIRED',
            error: `Sign in inside the browser tab (${effMode}), then click Fill again.`,
            screenshotUrl: shot,
          });
        }

        const filePaths = await materializeInputFiles(images, workDir, effMode === 'tiktok' ? 'tt' : 'fb');

        if (effMode === 'tiktok') {
          if (!(page.url() || '').includes('/upload')) {
            const uploadUrl = targetUrl.includes('/upload') ? targetUrl : 'https://www.tiktok.com/tiktokstudio/upload';
            await page.goto(uploadUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
            await page.waitForTimeout(2200);
          }

          let attachedCount = 0;
          if (filePaths.length > 0) {
            const photosTab = page.locator('button:has-text("Photos"), div[role="tab"]:has-text("Photos"), span:has-text("Photos")').first();
            if (await photosTab.isVisible().catch(() => false)) {
              await photosTab.click().catch(() => {});
              await page.waitForTimeout(500);
            }
            for (let b = 0; b < filePaths.length; b += batchSize) {
              const batch = filePaths.slice(b, b + batchSize);
              let fileInp = page.locator('input[type="file"][accept*="image"]').first();
              if (!(await fileInp.count().catch(() => 0))) {
                fileInp = page.locator('input[type="file"]').first();
              }
              await fileInp.setInputFiles(batch).catch(() => {});
              attachedCount += batch.length;
              await page.waitForTimeout(Math.min(10000, 1800 + batch.length * 600));
            }
          }

          if (title) {
            const titleInp = page.locator('input[placeholder*="title" i], textarea[placeholder*="title" i]').first();
            if (await titleInp.isVisible().catch(() => false)) {
              await titleInp.fill(title.slice(0, 90)).catch(() => {});
              await page.waitForTimeout(250);
            }
          }

          let textFilled = false;
          const descEditor = page.locator('[contenteditable="true"]').first();
          if (await descEditor.isVisible().catch(() => false)) {
            await descEditor.click().catch(() => {});
            await page.waitForTimeout(150);
            if (description) {
              await page.keyboard.insertText(description);
            }
            if (hashtags.length > 0) {
              await page.keyboard.press('Enter');
              await page.keyboard.press('Enter');
              for (let hi = 0; hi < hashtags.length; hi++) {
                const tag = `#${hashtags[hi].replace(/^#+/, '')}`;
                if (hi > 0) await page.keyboard.type(' ');
                await page.keyboard.type(tag, { delay: 20 });
                await page.waitForTimeout(450);
                await page.keyboard.press('Enter');
                await page.waitForTimeout(200);
              }
            } else if (!description && caption) {
              await page.keyboard.insertText(caption);
            }
            textFilled = true;
          }

          if (autoPublish) {
            const postBtn = page.locator('button:has-text("Post"), button:has-text("Publish")').last();
            if (await postBtn.isVisible().catch(() => false)) {
              await postBtn.click().catch(() => {});
              await page.waitForTimeout(3500);
            }
          }

          const shot = await savePageScreenshot(page, runId, `tiktok_done_${Date.now()}.png`);
          return sendJson(res, 200, {
            success: Boolean(textFilled || attachedCount > 0),
            attachedCount,
            textFilled,
            published: autoPublish,
            url: page.url(),
            screenshotUrl: shot,
          });
        }

        if (effMode === 'meta') {
          let attachedCount = 0;
          if (filePaths.length > 0) {
            const fileInput = page.locator('[data-surface*="media"] input[type="file"], input[type="file"][accept*="image"], input[type="file"]').first();
            if (await fileInput.count().catch(() => 0)) {
              await fileInput.setInputFiles(filePaths.slice(0, 20)).catch(() => {});
              attachedCount = Math.min(filePaths.length, 20);
              await page.waitForTimeout(2500);
            }
          }
          let textFilled = false;
          const textbox = page.locator('[data-surface*="post_details"] [contenteditable="true"], div[role="textbox"][contenteditable="true"]').first();
          if (await textbox.isVisible().catch(() => false)) {
            await textbox.click().catch(() => {});
            await page.keyboard.insertText(caption);
            textFilled = true;
            await page.waitForTimeout(600);
          }
          if (autoPublish) {
            const pubBtn = page.locator('div[role="button"]:has-text("Publish"), button:has-text("Publish")').last();
            if (await pubBtn.isVisible().catch(() => false)) {
              await pubBtn.click().catch(() => {});
              await page.waitForTimeout(3500);
            }
          }
          const shot = await savePageScreenshot(page, runId, `meta_done_${Date.now()}.png`);
          return sendJson(res, 200, {
            success: Boolean(textFilled || attachedCount > 0),
            attachedCount,
            textFilled,
            published: autoPublish,
            url: page.url(),
            screenshotUrl: shot,
          });
        }

        if (effMode === 'marketplace') {
          if (filePaths.length > 0) {
            const fileInput = page.locator('input[type="file"][accept*="image"], input[type="file"]').first();
            await fileInput.setInputFiles(filePaths.slice(0, 20)).catch(() => {});
            await page.waitForTimeout(2500);
          }

          const fillByLabel = async (labels, val) => {
            if (!val) return;
            for (const lbl of labels) {
              const inp = page.locator(`label:has-text("${lbl}") input, label:has-text("${lbl}") textarea, input[aria-label*="${lbl}"], textarea[aria-label*="${lbl}"]`).first();
              if (await inp.isVisible().catch(() => false)) {
                await inp.click();
                await inp.fill(String(val));
                await page.waitForTimeout(250);
                return;
              }
            }
          };

          await fillByLabel(['Title'], listing.title);
          await fillByLabel(['Price'], listing.price);
          await fillByLabel(['Number of bedrooms', 'Bedrooms'], listing.bedrooms);
          await fillByLabel(['Number of bathrooms', 'Bathrooms'], listing.bathrooms);
          await fillByLabel(['Square meters', 'Square feet', 'Sqm'], listing.sqm);
          await fillByLabel(['Description'], caption || listing.description);

          const shot = await savePageScreenshot(page, runId, `fb_marketplace_filled_${Date.now()}.png`);
          if (autoPublish) {
            const nextBtn = page.locator('div[role="button"]:has-text("Next"), button:has-text("Next")').first();
            if (await nextBtn.isVisible().catch(() => false)) {
              await nextBtn.click();
              await page.waitForTimeout(2000);
            }
            const pubBtn = page.locator('div[role="button"]:has-text("Publish"), button:has-text("Publish")').first();
            if (await pubBtn.isVisible().catch(() => false)) {
              await pubBtn.click();
              await page.waitForTimeout(3000);
            }
          }
          const finalShot = await savePageScreenshot(page, runId, `fb_marketplace_done_${Date.now()}.png`);
          return sendJson(res, 200, { success: true, attachedCount: filePaths.length, published: autoPublish, url: page.url(), screenshotUrl: finalShot || shot });
        }

        // Standard Group / Page Composer fill
        const writeBtn = page.locator('div[role="button"]:has-text("Write something"), span:has-text("Write something"), div[role="button"]:has-text("What\'s on your mind")').first();
        if (await writeBtn.isVisible().catch(() => false)) {
          await writeBtn.click();
          await page.waitForTimeout(1500);
        }

        const dialog = page.locator('div[role="dialog"]').last();
        const scope = (await dialog.isVisible().catch(() => false)) ? dialog : page;

        if (filePaths.length > 0) {
          const fileInput = scope.locator('input[type="file"]').first();
          await fileInput.setInputFiles(filePaths.slice(0, 20)).catch(() => {});
          await page.waitForTimeout(2500);
        }

        const textbox = scope.locator('div[role="textbox"][contenteditable="true"]').first();
        if (await textbox.isVisible().catch(() => false)) {
          await textbox.click();
          await page.keyboard.insertText(caption);
          await page.waitForTimeout(800);
        }

        if (autoPublish) {
          const postBtn = scope.locator('div[role="button"][aria-label="Post"], div[role="button"]:has-text("Post")').last();
          if (await postBtn.isVisible().catch(() => false)) {
            await postBtn.click();
            await page.waitForTimeout(4000);
          }
        }

        const shot = await savePageScreenshot(page, runId, `fb_group_done_${Date.now()}.png`);
        sendJson(res, 200, { success: true, attachedCount: filePaths.length, published: autoPublish, url: page.url(), screenshotUrl: shot });
      } catch (e) {
        sendJson(res, 500, { success: false, error: e.message });
      } finally {
        try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
      }
    })();
    return true;
  }

  return false;
}

module.exports = { handleInsiteRequest };
