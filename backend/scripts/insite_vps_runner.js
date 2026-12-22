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
  return (Array.isArray(cookies) ? cookies : [])
    .filter((c) => c && c.name && c.value !== undefined)
    .map((c) => {
      const rawSS = String(c.sameSite || '').toLowerCase();
      const sameSite = rawSS === 'no_restriction' || rawSS === 'none' ? 'None' : rawSS === 'strict' ? 'Strict' : 'Lax';
      const out = {
        name: String(c.name),
        value: String(c.value),
        domain: c.domain || '.facebook.com',
        path: c.path || '/',
        secure: sameSite === 'None' ? true : c.secure !== false,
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
      '--window-size=1366,860',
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
      viewport: { width: 1366, height: 860 },
      args: launchArgs,
      ignoreDefaultArgs: ['--enable-automation'],
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    };
    const proxy = getProxyConfig();
    if (proxy) opts.proxy = proxy;

    const ctx = await chromium.launchPersistentContext(profilePath, opts);
    // Auto-hydrate saved Mac-synced Facebook cookies if this VPS Playwright profile doesn't have c_user+xs yet
    try {
      const curCookies = await ctx.cookies(['https://www.facebook.com']).catch(() => []);
      const hasFBAuth = curCookies.some((c) => c.name === 'c_user' && c.value) && curCookies.some((c) => c.name === 'xs' && c.value);
      if (!hasFBAuth) {
        const savedCookies = loadSyncedCookiesForProfile(cleanKey);
        if (savedCookies.length > 0) {
          await ctx.addCookies(normalizeCookiesList(savedCookies)).catch(() => {});
        }
      }
    } catch (_) {}
    ctx.on('close', () => {
      profileContexts.delete(cleanKey);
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

async function getProfilePage(profileKey, targetUrl) {
  const ctx = await getOrLaunchProfileContext(profileKey);
  const pages = ctx.pages();
  let page = pages.find((pg) => !pg.isClosed()) || null;
  if (!page) {
    page = await ctx.newPage();
  }
  await page.bringToFront().catch(() => {});
  if (targetUrl) {
    const cur = page.url() || '';
    if (!cur || cur === 'about:blank' || !cur.startsWith(targetUrl.split('?')[0].slice(0, 28))) {
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    }
  }
  return { ctx, page };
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
  if (ctx) {
    try {
      const cookies = await ctx.cookies();
      const hasCUser = cookies.some((c) => c.domain.includes('facebook.com') && c.name === 'c_user' && c.value);
      const hasXs = cookies.some((c) => c.domain.includes('facebook.com') && c.name === 'xs' && c.value);
      fbConnected = hasCUser && hasXs;
      chatgptConnected = cookies.some(
        (c) => (c.domain.includes('chatgpt.com') || c.domain.includes('openai.com')) &&
               (c.name.includes('session-token') || c.name === 'oai-did') && c.value
      );
      const livePage = ctx.pages().find((p) => !p.isClosed());
      activeUrl = livePage ? livePage.url() : '';
    } catch (_) {}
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
        const keys = new Set(['Default', 'Profile 7', 'Profile 15']);
        if (fs.existsSync(PROFILES_DIR)) {
          for (const entry of fs.readdirSync(PROFILES_DIR)) {
            if (entry.startsWith('insite_')) {
              keys.add(entry.slice('insite_'.length));
            }
          }
        }
        for (const k of profileContexts.keys()) keys.add(k);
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
        const targetUrl = body.url || 'https://www.facebook.com';
        const { page } = await getProfilePage(profileKey, targetUrl);
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
        const info = await inspectProfileSession(profileKey);
        sendJson(res, 200, { success: true, profile: info });
      } catch (e) {
        sendJson(res, 500, { success: false, error: e.message });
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
        const normalized = cookies
          .filter((c) => c && c.name && c.value !== undefined)
          .map((c) => {
            const rawSS = String(c.sameSite || '').toLowerCase();
            const sameSite = rawSS === 'no_restriction' || rawSS === 'none' ? 'None' : rawSS === 'strict' ? 'Strict' : 'Lax';
            const out = {
              name: String(c.name),
              value: String(c.value),
              domain: c.domain || '.facebook.com',
              path: c.path || '/',
              secure: sameSite === 'None' ? true : c.secure !== false,
              httpOnly: Boolean(c.httpOnly),
              sameSite,
            };
            const exp = Number(c.expirationDate ?? c.expires);
            if (Number.isFinite(exp) && exp > 0) out.expires = exp;
            return out;
          });
        await ctx.addCookies(normalized);
        const info = await inspectProfileSession(profileKey);
        sendJson(res, 200, { success: true, importedCount: normalized.length, profile: info });
      } catch (e) {
        sendJson(res, 500, { success: false, error: e.message });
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

  // POST /insite/profile/nav-action
  if (url === '/insite/profile/nav-action' && req.method === 'POST') {
    (async () => {
      try {
        const body = await readJsonBody(req);
        const profileKey = body.profileKey || 'Default';
        const type = String(body.type || '').toLowerCase();
        const targetUrl = String(body.url || '').trim();
        const { page } = await getProfilePage(profileKey);
        if (type === 'back') await page.goBack({ timeout: 15000 }).catch(() => {});
        else if (type === 'forward') await page.goForward({ timeout: 15000 }).catch(() => {});
        else if (type === 'reload') await page.reload({ timeout: 30000 }).catch(() => {});
        else if (type === 'goto' && targetUrl) {
          await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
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
        if (ctx) {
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

        const filePaths = await materializeInputFiles(images, workDir, 'src');
        if (filePaths.length === 0) {
          return sendJson(res, 400, { success: false, error: 'No source images could be loaded' });
        }

        const ctx = await getOrLaunchProfileContext(profileKey);
        const results = [];
        const photosMap = {};
        const enhancedList = [];
        const page = await ctx.newPage();
        try {
          for (let i = 0; i < filePaths.length; i++) {
            const imgMeta = images[i];
            const posNum = Number(imgMeta?.original_position ?? imgMeta?.index ?? (i + 1));
            const origPos = Math.max(0, posNum - 1);
            const itemPrompt = imgMeta?.resolved_prompt || prompt;
            const tabUrl = tabUrls[i % tabUrls.length] || 'https://chatgpt.com';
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
          await page.close().catch(() => {});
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
        const referenceImage = body.referenceImage || '';
        const images = Array.isArray(body.images) ? body.images : [];
        const initialPrompt = body.initialPrompt || '';
        const skipTab1 = Boolean(body.skipTab1);
        const prefix = sanitizeKey(body.prefix || 'hero');

        const ctx = await getOrLaunchProfileContext(profileKey);
        const page = await ctx.newPage();
        try {
          let stage2Prompt = initialPrompt;
          if (!skipTab1 && initialPrompt && tabUrls.length >= 2) {
            const t1 = await runChatGptPromptOnPage(page, {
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
          const t2 = await runChatGptPromptOnPage(page, {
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
        } finally {
          await page.close().catch(() => {});
        }
      } catch (e) {
        sendJson(res, 500, { success: false, error: e.message });
      } finally {
        try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
      }
    })();
    return true;
  }

  // POST /insite/facebook/publish
  if (url === '/insite/facebook/publish' && req.method === 'POST') {
    (async () => {
      const workDir = `/tmp/insite-fb-${Date.now()}`;
      try {
        const body = await readJsonBody(req);
        const profileKey = body.profileKey || 'Default';
        const targetUrl = body.targetUrl || 'https://www.facebook.com';
        const runId = body.runId || `fb_${Date.now()}`;
        const caption = String(body.caption || '');
        const images = Array.isArray(body.images) ? body.images : [];
        const autoPublish = Boolean(body.autoPublish);
        const mode = body.mode || 'group'; // 'group' | 'marketplace'
        const listing = body.listing || {};

        const { page } = await getProfilePage(profileKey, targetUrl);
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(3000);

        const isLoginWall = await page.evaluate(() => {
          const u = location.href;
          return u.includes('/login') || Boolean(document.querySelector('input[name="email"][type="text"], input#email'));
        });
        if (isLoginWall) {
          const shot = await savePageScreenshot(page, runId, `fb_login_${Date.now()}.png`);
          return sendJson(res, 200, {
            success: false,
            errorCode: 'LOGIN_REQUIRED',
            error: 'Facebook login required on VPS profile. Open Remote Browser (/vnc/) to log in once.',
            screenshotUrl: shot,
          });
        }

        const filePaths = await materializeInputFiles(images, workDir, 'fb');

        if (mode === 'marketplace') {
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
          return sendJson(res, 200, { success: true, published: autoPublish, screenshotUrl: finalShot || shot });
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
        sendJson(res, 200, { success: true, published: autoPublish, screenshotUrl: shot });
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
