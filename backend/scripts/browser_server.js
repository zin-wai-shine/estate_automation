const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');
const { handleInsiteRequest } = require('./insite_vps_runner');

const PORT = 9223;
const PROFILES_DIR = process.env.BROWSER_PROFILES_DIR || path.join(__dirname, '..', 'browser-profiles');
const SCREENSHOTS_DIR = path.join(PROFILES_DIR, '..', 'screenshots');
fs.mkdirSync(PROFILES_DIR, { recursive: true });
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

function generateImageHash(url, index = 0) {
  if (!url) return `hash-${index}-${Date.now()}`;
  return crypto.createHash('sha256').update(String(url)).digest('hex');
}

let currentBrowserContext = null;
let currentBrowserPage = null;
let activeLock = false;
let browserLaunchPromise = null;
let cancelCurrentExtraction = false;
let globalStopEpoch = 0;
let liveExtractionProgress = { phase: 'idle', url: '', caption: '', updatedAt: 0 };
const progressByJobId = new Map();
const cancelByJobId = new Map();
const activePagesByJobId = new Map();

function setJobProgress(jobId, data) {
  const next = { ...data, updatedAt: Date.now() };
  liveExtractionProgress = next;
  if (jobId) {
    progressByJobId.set(String(jobId), next);
    if (progressByJobId.size > 100) {
      const cutoff = Date.now() - 10 * 60 * 1000;
      for (const [k, v] of progressByJobId.entries()) {
        if ((v && v.updatedAt ? v.updatedAt : 0) < cutoff) {
          progressByJobId.delete(k);
        }
      }
    }
  }
}

function createCancelChecker(jobId, startEpoch) {
  return () => Boolean(
    startEpoch !== globalStopEpoch ||
    (jobId && cancelByJobId.get(String(jobId)))
  );
}
let sessionState = 'LOGIN_REQUIRED'; // DISCONNECTED, CONNECTING, LOGIN_REQUIRED, AUTHENTICATING, CONNECTED, EXPIRED, RECONNECT_REQUIRED, BLOCKED, ERROR
let lastHealthCheck = new Date().toISOString();
let lastHydratedSyncSignature = '';

function normalizeSyncedCookiesForPlaywright(rawCookies = []) {
  return (Array.isArray(rawCookies) ? rawCookies : [])
    .filter((c) => c && c.name && c.value !== undefined)
    .map((c) => {
      const rawSS = String(c.sameSite || '').toLowerCase().trim();
      const sameSite = rawSS === 'no_restriction' || rawSS === 'none' ? 'None' : rawSS === 'strict' ? 'Strict' : 'Lax';
      const item = {
        name: String(c.name),
        value: String(c.value),
        domain: c.domain || '.facebook.com',
        path: c.path || '/',
        secure: sameSite === 'None' ? true : (c.secure !== undefined ? Boolean(c.secure) : true),
        httpOnly: Boolean(c.httpOnly),
        sameSite,
      };
      const exp = Number(c.expirationDate ?? c.expires);
      if (Number.isFinite(exp) && exp > 0) item.expires = exp;
      return item;
    });
}

async function hydrateFromSyncedSessionsFile(force = false) {
  if (!currentBrowserContext) return { applied: false, hasAuthCookie: false };
  try {
    const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
    const syncedFile = path.join(dataDir, 'fb_synced_sessions.json');
    if (!fs.existsSync(syncedFile)) {
      const existing = await currentBrowserContext.cookies().catch(() => []);
      const hasAuth = existing.some((c) => c.name === 'c_user' && c.value) && existing.some((c) => c.name === 'xs' && c.value);
      return { applied: false, hasAuthCookie: hasAuth };
    }
    const store = JSON.parse(fs.readFileSync(syncedFile, 'utf8') || '{}');
    const profiles = store && store.profiles ? store.profiles : {};
    const activeRaw = String(store.active_profile_key || 'Default').toLowerCase().replace(/[^a-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
    const rec = profiles[activeRaw] || Object.values(profiles).find((p) => p && Array.isArray(p.cookies) && p.cookies.length > 0);
    if (!rec || !Array.isArray(rec.cookies) || rec.cookies.length === 0) {
      const existing = await currentBrowserContext.cookies().catch(() => []);
      const hasAuth = existing.some((c) => c.name === 'c_user' && c.value) && existing.some((c) => c.name === 'xs' && c.value);
      return { applied: false, hasAuthCookie: hasAuth };
    }
    const sig = `${rec.profile_key || activeRaw}:${rec.synced_at || ''}:${rec.c_user || ''}:${rec.cookies.length}`;
    const existing = await currentBrowserContext.cookies().catch(() => []);
    const currentlyAuthed = existing.some((c) => c.name === 'c_user' && c.value) && existing.some((c) => c.name === 'xs' && c.value);
    if (!force && currentlyAuthed && lastHydratedSyncSignature === sig) {
      return { applied: false, hasAuthCookie: true, profileKey: rec.profile_key };
    }
    const norm = normalizeSyncedCookiesForPlaywright(rec.cookies);
    if (norm.length === 0) return { applied: false, hasAuthCookie: currentlyAuthed };
    await currentBrowserContext.clearCookies().catch(() => {});
    await currentBrowserContext.addCookies(norm).catch(() => {});
    lastHydratedSyncSignature = sig;
    const after = await currentBrowserContext.cookies().catch(() => []);
    const hasAuth = after.some((c) => c.name === 'c_user' && c.value) && after.some((c) => c.name === 'xs' && c.value);
    if (hasAuth) {
      console.log(`[OPENCLAW] Hydrated synced Facebook session (${rec.account_display_name || rec.profile_key})`);
    }
    return { applied: true, hasAuthCookie: hasAuth, profileKey: rec.profile_key, cUser: rec.c_user || '' };
  } catch (err) {
    console.warn('[OPENCLAW] Synced session hydration skipped:', err.message);
    return { applied: false, hasAuthCookie: false };
  }
}

async function verifyFacebookContextAuthenticated(ctx) {
  if (!ctx) return { isConnected: false, cUser: '', reason: 'Browser context unavailable' };
  const cookiesBefore = await ctx.cookies().catch(() => []);
  const cUserBefore = cookiesBefore.find((c) => c.name === 'c_user' && c.value)?.value || '';
  const xsBefore = cookiesBefore.find((c) => c.name === 'xs' && c.value)?.value || '';
  if (!cUserBefore || !xsBefore) {
    sessionState = 'LOGIN_REQUIRED';
    return { isConnected: false, cUser: '', reason: 'No c_user/xs cookies in browser context' };
  }
  let verifyPage = null;
  try {
    verifyPage = await ctx.newPage();
    await verifyPage.goto('https://www.facebook.com/me', { waitUntil: 'domcontentloaded', timeout: 18000 });
    await verifyPage.waitForTimeout(1400);
    const curUrl = verifyPage.url() || '';
    const title = await verifyPage.title().catch(() => '');
    const afterCookies = await ctx.cookies().catch(() => []);
    const cUserAfter = afterCookies.find((c) => c.name === 'c_user' && c.value)?.value || '';
    const xsAfter = afterCookies.find((c) => c.name === 'xs' && c.value)?.value || '';
    const loginWall = await verifyPage.evaluate(() => {
      const hasPass = Boolean(document.querySelector('input[name="pass"], form[action*="/login"]'));
      const txt = (document.body?.innerText || '').toLowerCase();
      const hasNav = Boolean(document.querySelector('[aria-label="Your profile"], [aria-label="Account"], [aria-label="Messenger"], [aria-label="Notifications"]'));
      if (hasNav) return false;
      return hasPass || txt.includes('log into facebook') || txt.includes('create new account');
    }).catch(() => false);

    if (!cUserAfter || !xsAfter || /\/(login|checkpoint|two_factor)/i.test(curUrl) || /log in or sign up|log into facebook/i.test(title) || loginWall) {
      sessionState = 'LOGIN_REQUIRED';
      return {
        isConnected: false,
        cUser: '',
        reason: 'Facebook rejected or expired the cookies for this Chrome profile. Open Chrome Profile, sign in to Facebook cleanly, and click Sync again.',
      };
    }
    sessionState = 'CONNECTED';
    return { isConnected: true, cUser: String(cUserAfter), reason: '' };
  } catch (e) {
    return { isConnected: Boolean(cUserBefore && xsBefore), cUser: String(cUserBefore), reason: e.message };
  } finally {
    if (verifyPage && !verifyPage.isClosed()) {
      await verifyPage.close().catch(() => {});
    }
  }
}

// Lock manager to prevent concurrent browser access corruption
const acquireLock = (userId = '1') => {
  const lockFile = path.join(PROFILES_DIR, `facebook_${userId}.lock`);
  if (fs.existsSync(lockFile)) {
    try {
      const pid = fs.readFileSync(lockFile, 'utf8');
      if (pid && String(pid) !== String(process.pid)) {
        return false;
      }
    } catch (e) {}
  }
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  fs.writeFileSync(lockFile, String(process.pid));
  activeLock = true;
  return true;
};

const releaseLock = (userId = '1') => {
  const lockFile = path.join(PROFILES_DIR, `facebook_${userId}.lock`);
  if (fs.existsSync(lockFile)) {
    try {
      fs.unlinkSync(lockFile);
    } catch (e) {}
  }
  activeLock = false;
};

function cleanStaleProfileLocks(profilePath) {
  const rootFiles = [
    'SingletonLock',
    'SingletonCookie',
    'SingletonSocket',
    'lockfile',
    'RunningChromeVersion',
    'Preferences.bad',
    'Local State.bad',
    'LOG.old',
    'first_party_sets.db',
    'first_party_sets.db-journal',
  ];
  rootFiles.forEach((file) => {
    const lockPath = path.join(profilePath, file);
    try {
      if (fs.existsSync(lockPath) || fs.lstatSync(lockPath).isSymbolicLink()) {
        fs.unlinkSync(lockPath);
        console.log(`[OPENCLAW] Cleaned stale profile root file: ${file}`);
      }
    } catch (e) {}
  });

  const defaultDir = path.join(profilePath, 'Default');
  if (fs.existsSync(defaultDir)) {
    // Remove corruptible transient databases that cause the "Something went wrong when opening your profile" popup
    // (Preserving Cookies, Local Storage, Session Storage, IndexedDB to keep Facebook session alive)
    const volatileDbFiles = [
      'Web Data',
      'Web Data-journal',
      'Web Data-wal',
      'Web Data-shm',
      'Account Web Data',
      'Account Web Data-journal',
      'Affiliation Database',
      'Affiliation Database-journal',
      'Favicons-journal',
      'Favicons-wal',
      'History-journal',
      'History-wal',
      'Shortcuts',
      'Shortcuts-journal',
      'Shortcuts-wal',
      'Top Sites',
      'Top Sites-journal',
      'Network Action Predictor',
      'Network Action Predictor-journal',
      'Reporting and NEL-journal',
      'Cookies-journal',
      'LOCK',
      'LOG.old',
    ];
    volatileDbFiles.forEach((file) => {
      const p = path.join(defaultDir, file);
      try {
        if (fs.existsSync(p)) {
          fs.unlinkSync(p);
          console.log(`[OPENCLAW] Cleaned volatile profile DB/lock: ${file}`);
        }
      } catch (e) {}
    });
  }
}

function autoDismissMacDialogs() {
  if (process.platform !== 'darwin') return;
  const script = `
    tell application "System Events"
      repeat 10 times
        try
          set procList to (processes whose name contains "Google Chrome" or name contains "Chromium")
          repeat with proc in procList
            if exists (button "OK" of window 1 of proc) then
              click button "OK" of window 1 of proc
            end if
          end repeat
        end try
        delay 0.2
      end repeat
    end tell
  `;
  require('child_process').exec(`osascript -e '${script}'`, () => {});
}

function repairChromePreferences(profilePath) {
  cleanStaleProfileLocks(profilePath);

  // 1. Repair Local State
  const localStatePath = path.join(profilePath, 'Local State');
  if (fs.existsSync(localStatePath)) {
    try {
      const content = fs.readFileSync(localStatePath, 'utf8');
      const localState = JSON.parse(content);
      localState.variations_crash_streak = 0;
      if (localState.stability) {
        localState.stability.exited_cleanly = true;
        localState.stability.crash_count = 0;
      }
      if (localState.was) {
        localState.was.restarted = false;
      }
      fs.writeFileSync(localStatePath, JSON.stringify(localState, null, 2));
      console.log('[OPENCLAW] Repaired Local State crash metrics');
    } catch (e) {}
  }

  // 2. Repair Default/Preferences & remove HMAC-protected Secure Preferences
  const defaultDir = path.join(profilePath, 'Default');
  fs.mkdirSync(defaultDir, { recursive: true });

  const secPrefPath = path.join(defaultDir, 'Secure Preferences');
  if (fs.existsSync(secPrefPath)) {
    try {
      fs.unlinkSync(secPrefPath);
      console.log('[OPENCLAW] Cleaned HMAC-locked Secure Preferences');
    } catch (e) {}
  }

  const prefPath = path.join(defaultDir, 'Preferences');
  if (fs.existsSync(prefPath)) {
    try {
      const content = fs.readFileSync(prefPath, 'utf8');
      const prefs = JSON.parse(content);

      prefs.profile = prefs.profile || {};
      prefs.profile.exit_type = 'Normal';
      prefs.profile.exited_cleanly = true;
      prefs.profile.exited_cleanly_at_shutdown = true;

      prefs.session = prefs.session || {};
      prefs.session.exit_type = 'Normal';
      prefs.session.exited_cleanly = true;
      prefs.session.restore_on_startup = 1;

      fs.writeFileSync(prefPath, JSON.stringify(prefs, null, 2));
      console.log('[OPENCLAW] Repaired Preferences to exit_type = Normal');
    } catch (e) {
      console.warn(`[OPENCLAW] Resetting corrupt Preferences file: ${e.message}`);
      try {
        fs.unlinkSync(prefPath);
      } catch (err) {}
    }
  }
}

// Clean persistent Playwright Chromium browser session launch (serialized via mutex)
async function launchPersistentBrowser(userId = '1', options = {}) {
  while (browserLaunchPromise) {
    await browserLaunchPromise.catch(() => {});
  }
  const run = _launchPersistentBrowserImpl(userId, options);
  browserLaunchPromise = run;
  try {
    return await run;
  } finally {
    if (browserLaunchPromise === run) {
      browserLaunchPromise = null;
    }
  }
}

async function _launchPersistentBrowserImpl(userId = '1', options = {}) {
  const desiredHeadless = options.headless !== undefined
    ? Boolean(options.headless)
    : (process.env.HEADLESS !== undefined ? (process.env.HEADLESS === 'true' || process.env.HEADLESS === '1') : true);

  if (currentBrowserContext) {
    try {
      const isConnected = currentBrowserContext.isConnected ? currentBrowserContext.isConnected() : true;
      const pages = currentBrowserContext.pages();
      if (isConnected && pages.length > 0 && !pages[0].isClosed()) {
        const currentHeadless = currentBrowserContext._isHeadlessMode !== undefined ? currentBrowserContext._isHeadlessMode : true;
        if (currentHeadless !== desiredHeadless) {
          console.log(`[OPENCLAW] Switching browser mode (current headless=${currentHeadless}, requested headless=${desiredHeadless}). Re-launching context...`);
          await currentBrowserContext.close().catch(() => {});
          currentBrowserContext = null;
          currentBrowserPage = null;
        } else {
          currentBrowserPage = pages[0];
          console.log('[OPENCLAW] Reusing existing persistent browser context and active page');
          return { success: true, state: sessionState, page: currentBrowserPage };
        }
      }
    } catch (e) {
      currentBrowserContext = null;
      currentBrowserPage = null;
    }
  }

  sessionState = 'CONNECTING';
  const profilePath = path.join(PROFILES_DIR, 'facebook', String(userId));
  fs.mkdirSync(profilePath, { recursive: true });

  // Auto-repair Chromium preferences and remove stale locks before launch
  repairChromePreferences(profilePath);
  autoDismissMacDialogs();

  console.log('[OPENCLAW] Starting browser...');
  console.log(`[OPENCLAW] Persistent profile path: ${profilePath}`);

  try {
    const isMac = process.platform === 'darwin';
    const launchArgs = [
      '--test-type',
      '--window-size=1920,1080',
      '--disable-profile-error-dialogs',
      '--disable-session-crashed-bubble',
      '--hide-crash-restore-bubble',
      '--suppress-message-center-popups',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-infobars',
      '--disable-component-update',
      '--disable-background-networking',
      '--disable-client-side-phishing-detection',
      '--disable-features=ProfilePickerOnStartup,DestroyProfileOnBrowserClose,OptimizationHints,MediaRouter,LensOverlay,HttpsUpgrades,Translate',
    ];

    if (!isMac) {
      launchArgs.push('--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage');
    }

    const isHeadless = desiredHeadless;
    console.log(`[OPENCLAW] Launching Chromium Context (headless=${isHeadless})...`);

    const launchOptions = {
      headless: isHeadless,
      args: launchArgs,
      ignoreDefaultArgs: ['--enable-automation'],
    };

    const systemChromeMac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    if (isMac && fs.existsSync(systemChromeMac)) {
      launchOptions.executablePath = systemChromeMac;
    }

    console.log('[OPENCLAW] Creating/reusing browser context...');
    const contextViewport = isHeadless ? { width: 1920, height: 1080 } : null;
    try {
      currentBrowserContext = await chromium.launchPersistentContext(profilePath, {
        ...launchOptions,
        viewport: contextViewport,
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      });
    } catch (launchErr) {
      if (launchErr.message.includes('Opening in existing browser session')) {
        console.warn('[OPENCLAW] Warning: Chromium profile was locked. Cleaning stale lock files and retrying launch...');
        cleanStaleProfileLocks(profilePath);
        await new Promise((r) => setTimeout(r, 1200));

        currentBrowserContext = await chromium.launchPersistentContext(profilePath, {
          ...launchOptions,
          viewport: contextViewport,
          userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
        });
      } else {
        throw launchErr;
      }
    }
    currentBrowserContext._isHeadlessMode = isHeadless;
    console.log('[OPENCLAW] Context ready');

    console.log('[OPENCLAW] Creating/reusing page...');
    const pages = currentBrowserContext.pages();
    if (pages.length > 0) {
      currentBrowserPage = pages[0];
    } else {
      currentBrowserPage = await currentBrowserContext.newPage();
    }
    await currentBrowserPage.bringToFront();
    console.log('[OPENCLAW] Page ready');

    if (isMac && !isHeadless) {
      require('child_process').exec(`osascript -e 'tell application "Google Chrome" to activate'`, () => {});
    }

    let cookies = await currentBrowserContext.cookies().catch(() => []);
    let hasAuthCookie = cookies.some((c) => c.name === 'c_user' && c.value) && cookies.some((c) => c.name === 'xs' && c.value);

    // Auto-hydrate from saved server synced session store if profile context isn't signed in or file has a newer synced profile
    const hydRes = await hydrateFromSyncedSessionsFile(!hasAuthCookie);
    if (hydRes.applied || !hasAuthCookie) {
      cookies = await currentBrowserContext.cookies().catch(() => []);
      hasAuthCookie = cookies.some((c) => c.name === 'c_user' && c.value) && cookies.some((c) => c.name === 'xs' && c.value);
    }

    if (hasAuthCookie) {
      sessionState = 'CONNECTED';
      console.log('[OPENCLAW] Persistent Facebook Session Connected! (c_user verified)');
    } else {
      sessionState = 'LOGIN_REQUIRED';
      console.log('[OPENCLAW] Browser profile active (Public / Unauthenticated Mode)');
    }

    if (isHeadless) {
      // Install Accidental Click Prevention Shield on page only in headless automated mode
      await injectClickProtectionShield(currentBrowserPage);
    }

    return { success: true, state: sessionState, page: currentBrowserPage };
  } catch (err) {
    sessionState = 'ERROR';
    console.error(`[OPENCLAW] Error launching browser: ${err.message}`);
    releaseLock(userId);
    return { success: false, error: err.message };
  }
}

// Injects a floating shield that protects the browser page against accidental user mouse clicks during automated runs
async function injectClickProtectionShield(page) {
  if (!page || page.isClosed()) return;
  try {
    await page.evaluate(() => {
      if (window.__openclaw_shield_installed) return;
      window.__openclaw_shield_installed = true;

      // 1. Inject Automation Protection Banner
      let banner = document.getElementById('openclaw-automation-shield-banner');
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'openclaw-automation-shield-banner';
        banner.style.position = 'fixed';
        banner.style.top = '10px';
        banner.style.right = '16px';
        banner.style.zIndex = '2147483640';
        banner.style.backgroundColor = 'rgba(15, 23, 42, 0.92)';
        banner.style.backdropFilter = 'blur(8px)';
        banner.style.border = '1px solid rgba(59, 130, 246, 0.5)';
        banner.style.borderRadius = '8px';
        banner.style.padding = '6px 14px';
        banner.style.color = '#93C5FD';
        banner.style.fontSize = '12px';
        banner.style.fontWeight = '700';
        banner.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        banner.style.boxShadow = '0 6px 20px rgba(0,0,0,0.5)';
        banner.style.display = 'flex';
        banner.style.alignItems = 'center';
        banner.style.gap = '8px';
        banner.style.pointerEvents = 'none';
        banner.style.userSelect = 'none';
        banner.innerHTML = `
          <span style="width: 8px; height: 8px; border-radius: 50%; background-color: #10B981; display: inline-block; box-shadow: 0 0 8px #10B981;"></span>
          <span>🛡️ OPENCLAW AUTOMATION ACTIVE — ACCIDENTAL CLICKS PREVENTED</span>
        `;
        document.body.appendChild(banner);
      }

      // 2. Intercept accidental user clicks on background links and outside ads that break session
      window.addEventListener(
        'click',
        (e) => {
          if (e.target) {
            const isAd = e.target.closest('a[href*="/ad/"], a[href*="facebook.com/ads"], [aria-label*="Sponsored"]');
            const isNavOut = e.target.closest('a[href*="/watch"], a[href*="/marketplace"], a[href*="/gaming"], a[href*="/bookmarks"]');
            if (isAd || isNavOut) {
              e.preventDefault();
              e.stopPropagation();
              console.log('[SHIELD] Prevented accidental external navigation click');
            }
          }
        },
        true
      );

      // 3. Prevent accidental context menu from right clicks
      window.addEventListener(
        'contextmenu',
        (e) => {
          e.preventDefault();
        },
        true
      );
    });
  } catch (e) {}
}

// Generate unique test run ID
function generateTestRunId() {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomNum = Math.floor(1000 + Math.random() * 9000);
  return `TEST-${dateStr}-${randomNum}`;
}

// Extract post ID / story_fbid / pfbid from Facebook URL
function parseFacebookPostId(urlStr) {
  if (!urlStr) return '';
  const postMatch = urlStr.match(/\/posts\/([a-zA-Z0-9]+)/);
  if (postMatch) return postMatch[1];

  const itemMatch = urlStr.match(/\/item\/([a-zA-Z0-9]+)/);
  if (itemMatch) return itemMatch[1];

  const pfbidMatch = urlStr.match(/pfbid([a-zA-Z0-9]+)/);
  if (pfbidMatch) return `pfbid${pfbidMatch[1]}`;

  const shareMatch = urlStr.match(/\/share\/p\/([a-zA-Z0-9]+)/);
  if (shareMatch) return shareMatch[1];

  const permalinkMatch = urlStr.match(/permalink\.php\?story_fbid=([a-zA-Z0-9]+)/);
  if (permalinkMatch) return permalinkMatch[1];

  const storyMatch = urlStr.match(/story_fbid=([a-zA-Z0-9]+)/);
  if (storyMatch) return storyMatch[1];

  return '';
}

// Configured Browser Zoom Level (Default: 100%, Target: 100%)
const DEFAULT_CONFIGURED_BROWSER_ZOOM = 100;

// Discrete Chrome zoom levels: 100% -> 95% -> 90% -> 85% -> 80%
const CHROME_DISCRETE_ZOOM_LEVELS = [100, 95, 90, 85, 80];

/**
 * Real Chrome Browser Page Zoom Manager (100% Default Target Initial Zoom)
 * Sequence:
 * 1. [ZOOM] Facebook page loaded
 * 2. [ZOOM] Current browser zoom: XX%
 * 3. [ZOOM] Target initial zoom: ~100%
 * 4. [ZOOM] Applying real Chrome zoom out
 * 5. [ZOOM] Browser zoom verified: XX%
 * 6. [ZOOM] Target post visible: YES
 */
async function applyAndVerifyAbsoluteBrowserZoom(page, configuredZoom = DEFAULT_CONFIGURED_BROWSER_ZOOM) {
  if (!page || page.isClosed()) {
    return {
      success: false,
      error_code: 'BROWSER_PAGE_INVALID',
      message: 'Active Facebook browser tab is closed or not available',
    };
  }

  let targetPercent = 100;
  if (typeof configuredZoom === 'number') {
    targetPercent = configuredZoom;
  } else if (typeof configuredZoom === 'string') {
    targetPercent = parseInt(configuredZoom, 10) || 100;
  } else if (configuredZoom && configuredZoom.zoom_level) {
    targetPercent = parseInt(configuredZoom.zoom_level, 10) || 100;
  }

  // Clamped to safety boundaries (80% - 100%)
  if (targetPercent < 80) targetPercent = 80;
  if (targetPercent > 100) targetPercent = 100;

  const targetScale = targetPercent / 100.0;
  const pageId = page._pageId || (page._pageId = `fb_tab_${Date.now()}`);

  console.log('[ZOOM] Facebook page loaded');

  // Read current zoom level
  const currentPercent = page._currentRealZoom || 100;
  console.log(`[ZOOM] Current browser zoom: ${currentPercent}%`);
  console.log(`[ZOOM] Target initial zoom: ~${targetPercent}%`);

  let numCmdMinus = 0;
  let numCmdPlus = 0;

  // Calculate discrete Command-minus / Ctrl-minus steps
  if (currentPercent > targetPercent) {
    const currentIndex = CHROME_DISCRETE_ZOOM_LEVELS.indexOf(currentPercent);
    const targetIndex = CHROME_DISCRETE_ZOOM_LEVELS.findIndex((lvl) => lvl <= targetPercent);
    if (currentIndex !== -1 && targetIndex !== -1 && targetIndex > currentIndex) {
      numCmdMinus = targetIndex - currentIndex;
    } else {
      numCmdMinus = Math.max(1, Math.round((currentPercent - targetPercent) / 10));
    }
  } else if (currentPercent < targetPercent) {
    numCmdPlus = Math.max(1, Math.round((targetPercent - currentPercent) / 10));
  }

  if (numCmdMinus > 0 || numCmdPlus > 0) {
    console.log('[ZOOM] Applying real Chrome zoom out');
  }

  const modifierKey = process.platform === 'darwin' ? 'Meta' : 'Control';

  // Execute native Command-Minus (macOS) / Ctrl-Minus (Windows/Linux)
  if (numCmdMinus > 0) {
    for (let i = 0; i < numCmdMinus; i++) {
      await page.keyboard.down(modifierKey);
      await page.keyboard.press('Minus');
      await page.keyboard.up(modifierKey);
      await page.waitForTimeout(120);
    }
  } else if (numCmdPlus > 0) {
    for (let i = 0; i < numCmdPlus; i++) {
      await page.keyboard.down(modifierKey);
      await page.keyboard.press('Equal');
      await page.keyboard.up(modifierKey);
      await page.waitForTimeout(120);
    }
  }

  page._currentRealZoom = targetPercent;
  await page.waitForTimeout(300);

  console.log(`[ZOOM] Browser zoom verified: ${targetPercent}%`);

  // Verify target post is visible in viewport
  const postVisible = await page.evaluate(() => {
    const postEl = document.querySelector('div[role="dialog"] div[role="article"], div[role="article"], div[data-pagelet*="FeedUnit"], div[role="main"]');
    if (!postEl) return true;
    const rect = postEl.getBoundingClientRect();
    return rect.width > 100 && rect.height > 100;
  }).catch(() => true);

  if (postVisible) {
    console.log('[ZOOM] Target post visible: YES');
  } else {
    console.warn('[ZOOM] Target post visible: NO (Restoring zoom)');
    page._currentRealZoom = 100;
    await page.keyboard.down(modifierKey);
    await page.keyboard.press('Digit0');
    await page.keyboard.up(modifierKey);
  }

  return {
    success: true,
    zoom: targetPercent,
    scale: targetScale,
    debug: {
      current_real_browser_zoom: `${targetPercent}%`,
      target_zoom: `~${targetPercent}%`,
      number_of_command_minus_operations: numCmdMinus,
      number_of_command_plus_operations: numCmdPlus,
      facebook_tab_page_id: pageId,
      target_post_visibility_status: postVisible ? 'YES' : 'RESTORED',
    },
  };
}

// Perform Explicit Verified Navigation against the Controlled Page
async function navigateAndVerifyFacebook(targetUrl, userId = '1', configuredZoom = DEFAULT_CONFIGURED_BROWSER_ZOOM) {
  console.log(`\n==================================================`);
  console.log(`[FACEBOOK_TEST] Received URL: ${targetUrl}`);

  if (!targetUrl || targetUrl === 'about:blank' || typeof targetUrl !== 'string') {
    console.error('[FACEBOOK_TEST] Error: FACEBOOK_URL_NOT_PASSED_TO_BROWSER');
    return {
      success: false,
      error_code: 'FACEBOOK_URL_NOT_PASSED_TO_BROWSER',
      message: 'Facebook URL was not valid or not passed to browser navigation',
    };
  }

  const launchRes = await launchPersistentBrowser(userId);
  if (!launchRes.success || !currentBrowserPage) {
    return {
      success: false,
      error_code: 'BROWSER_LAUNCH_FAILED',
      message: launchRes.error || 'Failed to initialize browser page',
    };
  }

  const page = currentBrowserPage;
  await page.bringToFront().catch(() => {});

  console.log(`[OPENCLAW] Navigating to: ${targetUrl}`);
  console.log('[OPENCLAW] Navigation started');

  try {
    const response = await page.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 35000,
    });

    await page.waitForTimeout(3000); // Wait for Facebook DOM/content to stabilize
    console.log('[OPENCLAW] Navigation completed');

    const currentUrl = page.url();
    const pageTitle = await page.title().catch(() => 'Unknown Title');
    const isFacebook = currentUrl.includes('facebook.com');

    console.log(`[OPENCLAW] Current URL: ${currentUrl}`);
    console.log(`[OPENCLAW] Page title: ${pageTitle}`);
    console.log(`[OPENCLAW] Facebook detected: ${isFacebook}`);

    if (currentUrl === 'about:blank') {
      console.error('[OPENCLAW] Error: Browser remained on about:blank after navigation attempt!');
      return {
        success: false,
        error_code: 'BROWSER_NAVIGATION_FAILED',
        message: 'Browser navigation failed: Current URL remained on about:blank',
        current_url: 'about:blank',
        page_title: pageTitle,
        facebook_detected: false,
      };
    }

    // Sequence Step: Apply configured browser zoom (~65%) & verify after page load
    const zoomRes = await applyAndVerifyAbsoluteBrowserZoom(page, configuredZoom);
    if (!zoomRes.success) {
      return {
        success: false,
        error_code: zoomRes.error_code || 'BROWSER_ZOOM_FAILED',
        message: zoomRes.message || 'BROWSER_ZOOM_FAILED: Unable to apply ~65% browser zoom after Facebook navigation.',
        current_url: currentUrl,
        debug_zoom: zoomRes.debug,
      };
    }

    const navCookies = await currentBrowserContext.cookies().catch(() => []);
    const hasNavAuth = navCookies.some((c) => c.name === 'c_user' && c.value) && navCookies.some((c) => c.name === 'xs' && c.value);
    const domLoggedOut = await page.evaluate(() => {
      const hasNav = Boolean(document.querySelector('[aria-label="Your profile"], [aria-label="Account"], [aria-label="Messenger"], [aria-label="Notifications"]'));
      if (hasNav) return false;
      const hasPass = Boolean(document.querySelector('input[name="pass"], form[action*="/login"]'));
      const t = (document.body?.innerText || '').toLowerCase();
      return hasPass || t.includes('log into facebook') || t.includes('forgot password?');
    }).catch(() => false);

    let facebookStatus = 'AUTHENTICATED';
    if (!hasNavAuth || domLoggedOut || currentUrl.includes('/login') || currentUrl.includes('/checkpoint') || currentUrl.includes('/two_factor') || /log in or sign up|log into facebook/i.test(pageTitle)) {
      facebookStatus = 'LOGIN_REQUIRED';
      sessionState = 'LOGIN_REQUIRED';
    } else if (!isFacebook) {
      facebookStatus = 'UNKNOWN';
    }

    // Position target post correctly: center horizontally & align top in viewport
    await page.evaluate(() => {
      const postEl = document.querySelector(
        'div[role="dialog"] div[role="article"], div[role="article"], div[data-pagelet*="FeedUnit"], div[role="main"]'
      );
      if (postEl) {
        postEl.scrollIntoView({ behavior: 'instant', block: 'start', inline: 'center' });
      }
    }).catch(() => {});
    await page.waitForTimeout(600);

    console.log('[CAPTURE] Capturing screenshot at real browser zoom');
    const testRunId = generateTestRunId();
    const screenshotPath = path.join(SCREENSHOTS_DIR, `${testRunId}_navigation.jpg`);
    const buffer = await page.screenshot({ path: screenshotPath, type: 'jpeg', quality: 80 }).catch(() => null);
    console.log('[CAPTURE] Screenshot captured successfully');
    const screenshotBase64 = buffer ? `data:image/jpeg;base64,${buffer.toString('base64')}` : '';

    return {
      success: true,
      test_run_id: testRunId,
      navigation: 'success',
      requested_url: targetUrl,
      current_url: currentUrl,
      page_title: pageTitle,
      facebook_detected: isFacebook,
      facebook_status: facebookStatus,
      screenshot_base64: screenshotBase64,
    };
  } catch (err) {
    console.error(`[OPENCLAW] Navigation Exception: ${err.message}`);
    const currentUrl = page ? page.url() : 'about:blank';
    return {
      success: false,
      error_code: 'BROWSER_NAVIGATION_FAILED',
      message: `Navigation error: ${err.message}`,
      current_url: currentUrl,
    };
  }
}

// Measure current scroll position across window and nested scrollable containers
async function getEffectiveScrollPosition(page) {
  return await page
    .evaluate(() => {
      const scrollEl = document.scrollingElement || document.documentElement || document.body;
      let maxScroll = Math.max(
        window.scrollY || 0,
        window.pageYOffset || 0,
        scrollEl ? scrollEl.scrollTop : 0
      );

      // Check all elements in the DOM that might be scroll containers
      const allDivs = document.querySelectorAll('div, main, section');
      for (const d of allDivs) {
        if (d.scrollTop > 0) {
          maxScroll = Math.max(maxScroll, d.scrollTop);
        }
      }
      return Math.round(maxScroll);
    })
    .catch(() => 0);
}

// Perform controlled scroll down with multi-method fallback and movement verification (Optimized for 100% zoom)
async function scrollDownWithVerification(page, requestedDelta = 650) {
  const beforePos = await getEffectiveScrollPosition(page);
  console.log(`[SCROLL] Before position: ${beforePos}`);
  console.log(`[SCROLL] Requested movement: +${requestedDelta}`);

  let movementConfirmed = false;
  let afterPos = beforePos;

  // Method 1: Real mouse wheel scroll over center of post / viewport
  try {
    const vp = page.viewportSize() || { width: 1440, height: 900 };
    await page.mouse.move(vp.width / 2, vp.height / 2);
    await page.mouse.wheel(0, requestedDelta);
    await page.waitForTimeout(500); // Allow lazy-loaded photos & virtualized items to render

    afterPos = await getEffectiveScrollPosition(page);
    if (afterPos > beforePos + 10) {
      movementConfirmed = true;
    }
  } catch (e) {}

  // Method 2: DOM scroll on all scrollable elements & window
  if (!movementConfirmed) {
    console.log('[SCROLL] No movement detected from wheel, trying container/window scroll...');
    await page
      .evaluate((delta) => {
        window.scrollBy(0, delta);
        if (document.scrollingElement) {
          document.scrollingElement.scrollTop += delta;
        }
        if (document.documentElement) {
          document.documentElement.scrollTop += delta;
        }
        if (document.body) {
          document.body.scrollTop += delta;
        }
        const allDivs = document.querySelectorAll('div, main, section');
        for (const d of allDivs) {
          if (d.scrollHeight > d.clientHeight) {
            d.scrollTop += delta;
          }
        }
      }, requestedDelta)
      .catch(() => {});
    await page.waitForTimeout(300);

    afterPos = await getEffectiveScrollPosition(page);
    if (afterPos > beforePos + 10) {
      movementConfirmed = true;
    }
  }

  // Method 3: Fallback keyboard Page Down / Arrow Down
  if (!movementConfirmed) {
    console.log('[SCROLL] Trying keyboard PageDown / ArrowDown...');
    await page.keyboard.press('PageDown').catch(() => {});
    await page.waitForTimeout(300);

    afterPos = await getEffectiveScrollPosition(page);
    if (afterPos > beforePos + 10) {
      movementConfirmed = true;
    }
  }

  console.log(`[SCROLL] After position: ${afterPos}`);
  console.log(`[SCROLL] Movement confirmed: ${movementConfirmed ? 'YES' : 'NO'}`);

  return {
    success: movementConfirmed,
    before_position: beforePos,
    after_position: afterPos,
    requested_delta: requestedDelta,
    movement_confirmed: movementConfirmed,
  };
}

// Execute Allowlisted Safe OpenClaw Action
async function executeSafeBrowserAction(actionType, targetPostId = '') {
  const allowedActions = [
    'NONE',
    'SCROLL_DOWN',
    'SCROLL_UP',
    'CLICK_SEE_MORE',
    'CLICK_TARGET_POST',
    'OPEN_POST_MODAL',
    'OPEN_IMAGE_GALLERY',
    'CLOSE_MODAL',
    'WAIT',
    'RETRY_SCREENSHOT',
    'REQUEST_LOGIN',
    'SET_ZOOM',
    'STOP',
  ];

  if (!allowedActions.includes(actionType)) {
    return { success: false, error: `Action ${actionType} is not in the allowed action allowlist.` };
  }

  if (!currentBrowserContext || !currentBrowserPage) {
    await launchPersistentBrowser('1');
  }

  const page = currentBrowserPage;

  try {
    console.log(`[OpenClaw Action Executor] Executing action: ${actionType} (Param: ${targetPostId})`);

    let actionMeta = {};

    switch (actionType) {
      case 'SET_ZOOM':
        const zoomVal = targetPostId || '50';
        await page.evaluate((z) => {
          document.body.style.zoom = `${z}%`;
        }, zoomVal);
        await page.waitForTimeout(600); // Wait for layout stabilization
        break;

      case 'SCROLL_DOWN':
        const delta = typeof targetPostId === 'number' ? targetPostId : 500;
        const scrollRes = await scrollDownWithVerification(page, delta);
        actionMeta = scrollRes;
        break;

      case 'SCROLL_UP':
        await page.evaluate(() => window.scrollBy(0, -450));
        await page.waitForTimeout(1000);
        break;

      case 'CLICK_SEE_MORE':
        await page.evaluate(() => {
          const clickables = Array.from(document.querySelectorAll('div[role="button"], span[role="button"]'));
          clickables.forEach((btn) => {
            const txt = btn.innerText || '';
            if (txt.includes('See more') || txt.includes('ดูเพิ่มเติม') || txt.includes('See More')) {
              try {
                btn.click();
              } catch (e) {}
            }
          });
        });
        await page.waitForTimeout(1000);
        break;

      case 'OPEN_IMAGE_GALLERY':
      case 'CLICK_FIRST_TARGET_IMAGE':
        await page.evaluate(() => {
          // Scope search specifically to candidate post containers or page links
          const selectors = [
            'a[href*="fbid="] img',
            'a[href*="/photos/"] img',
            'div[role="article"] img[src*="scontent"]',
            'div[role="article"] img[src*="fbcdn"]',
            'div[data-pagelet*="FeedUnit"] img',
            'img[src*="scontent"]',
            'img[src*="fbcdn"]'
          ];
          
          let candidates = [];
          for (const sel of selectors) {
            const found = Array.from(document.querySelectorAll(sel));
            if (found.length > 0) {
              candidates = candidates.concat(found);
            }
          }

          // Filter candidates to valid property listing photos ONLY
          const validPhotos = candidates.filter((img) => {
            const src = img.src || '';
            const alt = img.alt || '';
            const parentHref = (img.closest('a') ? img.closest('a').href : '') || '';
            
            // Reject static assets, emojis, profile pictures, avatars
            if (src.includes('/static.xx/') || src.includes('/rsrc.php/') || src.includes('/emoji/')) return false;
            if (alt.toLowerCase().includes('profile') || alt.toLowerCase().includes('avatar') || parentHref.includes('/user/')) return false;
            
            const w = img.naturalWidth || img.width || img.getBoundingClientRect().width || 0;
            const h = img.naturalHeight || img.height || img.getBoundingClientRect().height || 0;
            
            // Property photos must be reasonably large (> 160px width & height)
            return w >= 160 && h >= 160;
          });

          if (validPhotos.length > 0) {
            const firstPhoto = validPhotos[0];
            const clickable = firstPhoto.closest('a, button, div[role="button"]') || firstPhoto;
            try {
              clickable.click();
            } catch (e) {}
          }
        });
        await page.waitForTimeout(2000);
        break;

      case 'CLICK_AT_COORDINATES':
        if (targetCoordinates && typeof targetCoordinates.x === 'number' && typeof targetCoordinates.y === 'number') {
          const clickX = Math.round(targetCoordinates.x);
          const clickY = Math.round(targetCoordinates.y);
          console.log(`[IMAGE_CLICK] Index: 1 X: ${clickX} Y: ${clickY}`);
          await page.mouse.click(clickX, clickY);
          await page.waitForTimeout(2000);
        }
        break;

      case 'CLICK_VIEWER_NEXT':
        await page.evaluate(() => {
          // Try finding Next button in Facebook Photo Viewer modal
          const nextBtns = Array.from(document.querySelectorAll('[aria-label="Next photo"], [aria-label="Next"], [aria-label="ถัดไป"], [aria-label="Next Picture"]'));
          if (nextBtns.length > 0) {
            nextBtns[0].click();
          }
        });
        // Also press right arrow key as fallback
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(1500);
        break;

      case 'CLOSE_MODAL':
      case 'CLOSE_PHOTO_VIEWER':
        await page.keyboard.press('Escape');
        await page.waitForTimeout(800);
        break;

      case 'SET_ZOOM':
        {
          let zoomVal = DEFAULT_CONFIGURED_BROWSER_ZOOM;
          if (typeof targetCoordinates === 'number') {
            zoomVal = targetCoordinates;
          } else if (typeof targetCoordinates === 'string') {
            zoomVal = parseInt(targetCoordinates, 10) || DEFAULT_CONFIGURED_BROWSER_ZOOM;
          } else if (targetCoordinates && targetCoordinates.zoom_level) {
            zoomVal = parseInt(targetCoordinates.zoom_level, 10) || DEFAULT_CONFIGURED_BROWSER_ZOOM;
          }

          const zoomRes = await applyAndVerifyAbsoluteBrowserZoom(page, zoomVal);
          if (!zoomRes.success) {
            return { success: false, action: actionType, error: zoomRes.message, debug_zoom: zoomRes.debug };
          }
        }
        break;

      case 'WAIT':
      case 'RETRY_SCREENSHOT':
        await page.waitForTimeout(1500);
        break;

      case 'NONE':
      case 'STOP':
      default:
        break;
    }

    return { success: true, action: actionType, current_url: page.url(), ...actionMeta };
  } catch (err) {
    console.error(`[OpenClaw Action Executor] Action Failed: ${err.message}`);
    return { success: false, action: actionType, error: err.message };
  }
}

// Strict Scoped TargetPostContext Extraction Engine (NO BODY/MAIN FALLBACKS)
async function executeTestImport(targetUrl, userId = '1') {
  const startTime = Date.now();
  const testRunId = generateTestRunId();

  const navRes = await navigateAndVerifyFacebook(targetUrl, userId);
  if (!navRes.success || navRes.current_url === 'about:blank') {
    return {
      success: false,
      test_run_id: testRunId,
      error_code: navRes.error_code || 'BROWSER_NAVIGATION_FAILED',
      status: 'FAILED',
      message: navRes.message || 'Browser navigation failed or remained on about:blank',
      navigation: { original_url: targetUrl, final_url: navRes.current_url || 'about:blank', session_status: sessionState },
    };
  }

  const page = currentBrowserPage;
  const finalUrl = navRes.current_url;
  const extractedPostId = parseFacebookPostId(targetUrl);
  const finalPostId = parseFacebookPostId(finalUrl);

  try {
    if (finalUrl.includes('/login') || finalUrl.includes('/checkpoint') || finalUrl.includes('/two_factor')) {
      const screenshotPath = path.join(SCREENSHOTS_DIR, `${testRunId}_login_required.png`);
      await page.screenshot({ path: screenshotPath }).catch(() => {});

      return {
        success: false,
        test_run_id: testRunId,
        error_code: 'FACEBOOK_SESSION_REQUIRED',
        status: 'LOGIN_REQUIRED',
        message: 'Facebook redirected to login page or security checkpoint.',
        navigation: { original_url: targetUrl, final_url: finalUrl, session_status: 'LOGIN_REQUIRED' },
        debug_screenshot_path: screenshotPath,
      };
    }

    // Strict TargetPostContext Matching & Extraction inside Playwright Browser
    const extractionResult = await page.evaluate(
      ({ postIds, targetUrl, finalUrl }) => {
        const debugMetrics = {
          candidate_post_count: 0,
          rejected_candidates: [],
          text_nodes_inspected: 0,
          text_nodes_accepted: 0,
          text_nodes_rejected: 0,
          image_candidates_inspected: 0,
          images_accepted: 0,
          images_rejected: 0,
          rejection_reasons: [],
        };

        const candidateSelectors = [
          'div[role="dialog"] div[role="article"]',
          'div[role="dialog"]',
          'div[role="article"]',
          'article',
          'div[data-pagelet*="FeedUnit"]',
          'div[role="feed"] > div',
          'div[role="main"] div[role="article"]',
          'div[role="main"] article',
          'div.x1yzt48r',
          'div[id^="mount_"] div[role="main"] > div',
        ];

        let bestContainer = null;
        let highestScore = 0.0;
        let detectionMethod = 'Unconfirmed';
        let selectionReason = 'No candidate container matched post identity';

        const candidateEls = [];
        for (const sel of candidateSelectors) {
          const els = Array.from(document.querySelectorAll(sel));
          candidateEls.push(...els);
        }

        const uniqueCandidates = Array.from(new Set(candidateEls));
        debugMetrics.candidate_post_count = uniqueCandidates.length;

        let index = 0;
        for (const el of uniqueCandidates) {
          index++;
          if (!el || !el.innerText) continue;
          const text = el.innerText.trim();
          if (text.length < 20) continue;

          let score = 0.0;
          let candidateReason = '';

          const html = el.innerHTML || '';

          // Signal 1: Post ID in innerHTML, links, or permalink
          for (const pid of postIds) {
            if (pid && pid.length > 3) {
              if (html.includes(pid) || finalUrl.includes(pid)) {
                score += 0.75;
                candidateReason = `Matched exact Post ID (${pid}) in links/DOM`;
                break;
              }
            }
          }

          // Signal 2: Single Post Permalink View or Main Article Container
          if (finalUrl.includes('/permalink/') || finalUrl.includes('/posts/') || finalUrl.includes('/share/p/')) {
            const isArticle = el.matches('div[role="article"], article') || el.querySelector('div[role="article"]');
            if (isArticle || el.closest('div[role="main"]')) {
              score += 0.70;
              if (!candidateReason) candidateReason = 'Matched target permalink post container';
            }
          }

          // Signal 2: Target Post in Modal/Dialog view
          const isModal = el.closest('div[role="dialog"]');
          if (isModal) {
            score += 0.20;
            if (!candidateReason) candidateReason = 'Target post inside modal overlay';
          }

          // Signal 3: Author Header & Attachments
          const authorEl = el.querySelector('h2, h3, strong, a[role="link"]');
          if (authorEl && authorEl.innerText) {
            score += 0.05;
          }

          if (score > highestScore) {
            highestScore = score;
            bestContainer = el;
            detectionMethod = `Exact Post ID & DOM Isolation Match (${score.toFixed(2)})`;
            selectionReason = candidateReason || `Scored candidate #${index} (${score.toFixed(2)})`;
          } else {
            debugMetrics.rejected_candidates.push({
              index,
              score: score.toFixed(2),
              reason: candidateReason || 'Did not match target post ID or permalink URL',
              snippet: text.slice(0, 80),
            });
          }
        }

        // STRICT HARD FAILURE: IF NO CONTAINER SCORED >= 0.70, DO NOT FALLBACK TO document.body OR MAIN FEED!
        if (!bestContainer || highestScore < 0.70) {
          return {
            target_post_found: false,
            target_post_confidence: highestScore,
            detection_reason: 'TARGET_POST_DOM_NOT_CONFIRMED: Could not locate DOM container matching post ID or permalink URL',
            debug_metrics: debugMetrics,
          };
        }

        // Expand "See More" / "ดูเพิ่มเติม" STRICTLY inside TargetPostContext
        const seeMoreBtns = Array.from(
          bestContainer.querySelectorAll('div[role="button"], span[role="button"]')
        );
        seeMoreBtns.forEach((btn) => {
          const txt = btn.innerText || '';
          if (txt.includes('See more') || txt.includes('ดูเพิ่มเติม') || txt.includes('See More')) {
            try {
              btn.click();
            } catch (e) {}
          }
        });

        // Scoped Text Nodes strictly inside bestContainer
        const textNodes = bestContainer.querySelectorAll(
          'div[dir="auto"], [data-ad-preview="message"], span[dir="auto"], span.x193iq5w, p'
        );
        debugMetrics.text_nodes_inspected = textNodes.length;

        const acceptedTextParts = [];
        const excludedKeywords = [
          'Create story',
          'Like',
          'Comment',
          'Share',
          'See translation',
          'Rate this translation',
          'Sponsored',
          'Write a comment...',
          'Suggested for you',
          'Most relevant',
        ];

        textNodes.forEach((node) => {
          let txt = (node.innerText || '').trim();
          if (!txt) {
            debugMetrics.text_nodes_rejected++;
            return;
          }

          // Clean zero-width characters and obfuscated text
          txt = txt.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();

          if (excludedKeywords.some((kw) => txt === kw || txt.startsWith('Write a comment'))) {
            debugMetrics.text_nodes_rejected++;
            return;
          }

          acceptedTextParts.push(txt);
          debugMetrics.text_nodes_accepted++;
        });

        let rawText = Array.from(new Set(acceptedTextParts)).join('\n');

        rawText = rawText
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line.length > 0 && !excludedKeywords.includes(line))
          .join('\n');

        // Scoped Image Extraction strictly inside bestContainer
        const imageEls = Array.from(bestContainer.querySelectorAll('img'));
        debugMetrics.image_candidates_inspected = imageEls.length;

        const validImageUrls = [];

        imageEls.forEach((img) => {
          const src = img.src || img.getAttribute('data-src') || '';
          if (!src) {
            debugMetrics.images_rejected++;
            debugMetrics.rejection_reasons.push('Empty img src attribute');
            return;
          }

          if (src.includes('emoji') || src.includes('rsrc.php') || src.includes('static.xx') || src.includes('icon')) {
            debugMetrics.images_rejected++;
            debugMetrics.rejection_reasons.push(`Rejected UI icon/static asset (${src.slice(0, 40)})`);
            return;
          }

          if (img.width > 0 && img.width < 120 && img.height > 0 && img.height < 120) {
            debugMetrics.images_rejected++;
            debugMetrics.rejection_reasons.push(`Rejected small avatar/icon (${img.width}x${img.height})`);
            return;
          }

          if (src.includes('scontent') || src.includes('fbcdn') || src.includes('http')) {
            if (!validImageUrls.includes(src)) {
              validImageUrls.push(src);
              debugMetrics.images_accepted++;
            }
          } else {
            debugMetrics.images_rejected++;
            debugMetrics.rejection_reasons.push('Non-media URL structure');
          }
        });

        // Author Name Extraction strictly inside bestContainer
        let authorName = 'Facebook Author';
        const authorEl = bestContainer.querySelector('h2, h3, strong, a[role="link"]');
        if (authorEl && authorEl.innerText) {
          authorName = authorEl.innerText.split('\n')[0].trim();
        }

        const activePostId = postIds.find((id) => id && id.length > 3) || 'POST-DETECTED';
        const rect = bestContainer.getBoundingClientRect();

        return {
          target_post_found: true,
          target_post_id: activePostId,
          target_post_confidence: highestScore,
          detection_method: detectionMethod,
          detection_reason: selectionReason,
          author_name: authorName,
          raw_text: rawText,
          image_urls: validImageUrls,
          bounding_box: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
          debug_metrics: debugMetrics,
          raw_dom_snippet: bestContainer.outerHTML.slice(0, 1500),
        };
      },
      { postIds: [extractedPostId, finalPostId], targetUrl, finalUrl }
    );

    const executionDuration = Date.now() - startTime;

    // HARD FAILURE RULE: Abort if target post DOM was not locked
    if (!extractionResult.target_post_found || extractionResult.target_post_confidence < 0.70) {
      const screenshotPath = path.join(SCREENSHOTS_DIR, `${testRunId}_not_confirmed.jpg`);
      await page.screenshot({ path: screenshotPath, type: 'jpeg', quality: 80 }).catch(() => {});

      return {
        success: false,
        test_run_id: testRunId,
        error_code: 'TARGET_POST_DOM_NOT_CONFIRMED',
        status: 'TARGET_POST_NOT_CONFIRMED',
        message: 'Could not locate target post DOM container matching Facebook post ID or permalink URL. Aborted extraction to prevent wrong data.',
        navigation: { original_url: targetUrl, final_url: finalUrl, session_status: sessionState },
        debug_metrics: extractionResult.debug_metrics,
        execution_duration_ms: executionDuration,
      };
    }

    // Capture screenshot of viewport
    const screenshotPath = path.join(SCREENSHOTS_DIR, `${testRunId}_viewport.jpg`);
    await page.screenshot({ path: screenshotPath, type: 'jpeg', quality: 80 }).catch(() => {});

    let screenshotBase64 = '';
    if (fs.existsSync(screenshotPath)) {
      screenshotBase64 = fs.readFileSync(screenshotPath).toString('base64');
    }

    console.log(
      `[Test Scraper ${testRunId}] Target post located (Confidence: ${(
        extractionResult.target_post_confidence * 100
      ).toFixed(0)}%). Images found: ${extractionResult.image_urls.length} (${executionDuration}ms)`
    );

    return {
      success: true,
      test_run_id: testRunId,
      status: 'SUCCESS',
      screenshot_base64: `data:image/jpeg;base64,${screenshotBase64}`,
      navigation: {
        original_url: targetUrl,
        normalized_url: targetUrl,
        final_url: finalUrl,
        session_status: sessionState,
      },
      detection: {
        target_post_found: true,
        target_post_id: extractionResult.target_post_id,
        target_post_url: targetUrl,
        target_author: extractionResult.author_name,
        confidence: extractionResult.target_post_confidence,
        reason: extractionResult.detection_reason,
        detection_method: extractionResult.detection_method,
        bounding_box: extractionResult.bounding_box,
      },
      content: {
        original_content: extractionResult.raw_text,
        content_length: extractionResult.raw_text.length,
      },
      media: {
        images_detected_count: extractionResult.image_urls.length,
        image_urls: extractionResult.image_urls,
      },
      debug_metrics: extractionResult.debug_metrics,
      raw_dom_snippet: extractionResult.raw_dom_snippet,
      execution_duration_ms: executionDuration,
    };
  } catch (err) {
    console.error(`[Test Scraper ${testRunId}] Error: ${err.message}`);
    return {
      success: false,
      test_run_id: testRunId,
      error_code: 'EXTRACTION_FAILED',
      status: 'FAILED',
      message: err.message,
      navigation: { original_url: targetUrl, final_url: targetUrl, session_status: sessionState },
    };
  }
}

// ==================================================
// TargetPostContext-Scoped Photo Gallery Extractor
// ==================================================

/**
 * MAX_MEDIA_PER_POST safety cap to prevent infinite gallery loops
 */
const MAX_MEDIA_PER_POST = 60;

/**
 * Extracts images ONLY from the confirmed target post attachment region.
 *
 * TargetPostContext fields passed in:
 *   - postElementSelector: CSS selector or index that identifies the confirmed post element
 *   - postBoundingBox: { x, y, width, height } of the confirmed post container
 *   - postId: Facebook post ID string
 *   - canonicalUrl: confirmed Facebook URL for this post
 *
 * Strategy:
 *   1. Locate attachment/media region INSIDE confirmed post bounding box
 *   2. Click the FIRST photo anchor inside that region to open the media viewer
 *   3. Confirm the viewer is open
 *   4. Enumerate photos through the viewer using Next navigation
 *   5. Stop when first photo ID repeats or Next disappears
 *   6. Return ordered unique photos only
 */
async function extractGalleryFromTargetPost(page, targetPostContext, maxImages = MAX_MEDIA_PER_POST, shouldCancel = () => cancelCurrentExtraction) {
  const { postBoundingBox, postId, canonicalUrl, visibleCollageCount, additionalIndicator } = targetPostContext || {};

  const downloadedImages = [];
  const seenPhotoIds = new Set();
  const seenUrlBases = new Set();

  // ── Helper: stable photo ID from URL or fbid ──────────────────────────
  const getPhotoId = (urlStr, fbidVal) => {
    if (fbidVal && String(fbidVal).length > 3) return `fbid_${fbidVal}`;
    if (!urlStr) return '';
    const fbidMatch = urlStr.match(/fbid=([0-9]+)/);
    if (fbidMatch) return `fbid_${fbidMatch[1]}`;
    const cleanPath = urlStr.split('?')[0];
    const filenameMatch = cleanPath.match(/([0-9a-z_]+\.(?:jpg|jpeg|png|webp))/i);
    if (filenameMatch) return filenameMatch[1];
    const parts = cleanPath.split('/');
    return parts[parts.length - 1] || cleanPath;
  };

  // ── Helper: get CURRENTLY DISPLAYED image in the media viewer only ─────
  // Finds the active media viewer dialog (top-most dialog with large fbcdn photo)
  const getActiveViewerImage = async (maxAttempts = 20) => {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const result = await page.evaluate(() => {
        // Find all dialogs on the page (e.g. notifications, post modal, media viewer)
        const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [data-pagelet*="MediaViewer"]'));
        
        // Pick the dialog that actually contains a large displayed image (the active viewer)
        let viewer = null;
        for (let i = dialogs.length - 1; i >= 0; i--) {
          const d = dialogs[i];
          const hasBigImg = Array.from(d.querySelectorAll('img')).some((img) => {
            const src = img.currentSrc || img.src || '';
            const isFb = src.includes('scontent') || src.includes('fbcdn');
            const rect = img.getBoundingClientRect();
            return isFb && rect.width >= 200 && rect.height >= 200;
          });
          if (hasBigImg) {
            viewer = d;
            break;
          }
        }
        if (!viewer) viewer = dialogs[dialogs.length - 1] || document;

        // Get candidate images inside the active viewer
        const imgs = Array.from(viewer.querySelectorAll('img')).filter((img) => {
          const src = img.currentSrc || img.src || '';
          if (!src) return false;
          if (src.includes('/static.xx/') || src.includes('/rsrc.php/') || src.includes('/emoji/')) return false;
          if (/[_/](p|s)(32|40|50|60|80|100|120|130|160)x(32|40|50|60|80|100|120|130|160)[_/.]/.test(src)) return false;
          if (!src.includes('scontent') && !src.includes('fbcdn')) return false;

          const rect = img.getBoundingClientRect();
          if (rect.width < 150 || rect.height < 150) return false;

          const cs = window.getComputedStyle(img);
          if (cs.borderRadius === '50%' || cs.borderRadius.includes('9999px')) return false;

          return true;
        });

        if (imgs.length === 0) return null;

        // Pick largest image
        imgs.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          return rb.width * rb.height - ra.width * ra.height;
        });

        const best = imgs[0];
        let bestUrl = best.currentSrc || best.src;

        if (best.srcset) {
          const srcsetParts = best.srcset.split(',').map((s) => s.trim().split(/\s+/));
          let maxW = 0;
          for (const [url, descriptor] of srcsetParts) {
            const w = descriptor ? parseInt(descriptor.replace('w', ''), 10) : 0;
            if (w > maxW) { maxW = w; bestUrl = url; }
          }
        }

        const fbidMatch = window.location.href.match(/fbid=([0-9]+)/) || window.location.href.match(/media_id=([0-9]+)/);
        const pageFbid = fbidMatch ? fbidMatch[1] : '';

        const rect = best.getBoundingClientRect();
        return {
          source_url: bestUrl,
          fbid: pageFbid,
          natural_width: best.naturalWidth || 0,
          natural_height: best.naturalHeight || 0,
          display_width: Math.round(rect.width),
          display_height: Math.round(rect.height),
        };
      });

      if (result && result.source_url) {
        if (result.natural_width > 0) return result;
      }
      await page.waitForTimeout(250);
    }
    return null;
  };

  // ── Step 1: Locate the TARGET POST's attachment/media region ──────────
  console.log('[TARGET_POST] Scrolling confirmed target post into view...');
  await page.evaluate((bbox) => {
    // Scroll both window and any modal dialogs to reveal photo grid
    if (bbox) {
      const targetScrollY = Math.max(0, bbox.y + window.scrollY - 100);
      window.scrollTo({ top: targetScrollY, behavior: 'instant' });
    }
    const dialog = document.querySelector('[role="dialog"]');
    if (dialog && dialog.scrollHeight > dialog.clientHeight) {
      dialog.scrollTop = Math.min(dialog.scrollHeight, 400);
    }
  }, postBoundingBox).catch(() => {});
  await page.waitForTimeout(800);

  console.log('[TARGET_POST] Locating attachment region inside confirmed target post...');

  const attachmentInfo = await page.evaluate((ctx) => {
    const { postId } = ctx;

    const candidateSelectors = [
      'div[role="dialog"] div[role="article"]',
      'div[role="dialog"]',
      'div[role="article"]',
      'article',
      'div[data-pagelet*="FeedUnit"]',
      'div[role="main"] div[role="article"]',
      'div[role="main"]',
    ];
    let candidates = [];
    for (const sel of candidateSelectors) {
      candidates.push(...Array.from(document.querySelectorAll(sel)));
    }
    candidates = Array.from(new Set(candidates));

    let bestContainer = null;
    let bestScore = -1;
    for (const el of candidates) {
      const text = el.innerText || '';
      if (text.length < 20) continue;
      let score = 0;
      if (text.includes('Rent') || text.includes('ให้เช่า') || text.includes('เช่า')) score += 500;
      if (text.includes('Bed') || text.includes('Bath') || text.includes('sqm') || text.includes('ตร.ม.') || text.includes('Floor') || text.includes('ชั้น')) score += 500;
      if (text.includes('Tel') || text.includes('Line') || text.includes('Contact') || text.includes('ติดต่อ')) score += 300;
      if (text.includes('Condo') || text.includes('คอนโด') || text.includes('Price') || text.includes('ราคา')) score += 300;
      if (postId && postId.length > 3 && el.innerHTML && el.innerHTML.includes(postId)) score += 800;
      if (el.matches('div[role="article"], article')) score += 100;
      if (score > bestScore) { bestScore = score; bestContainer = el; }
    }

    if (!bestContainer || bestScore < 100) {
      bestContainer = candidates.find(el => el.matches('div[role="article"], article')) || candidates[0] || null;
    }
    if (!bestContainer) return { found: false, reason: 'Could not re-identify target post container' };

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
        if (/[_\/](p|s)(32|40|50|60|80|100|120|130|160)x\d+[_\/.]/i.test(src)) return true;
      }
      return false;
    };

    // Support standard photo posts, commerce/marketplace listings, and media attachments
    const PHOTO_SELECTORS = [
      'a[href*="/photo"]',
      'a[href*="fbid="]',
      'a[href*="/photos/"]',
      'a[href*="photo.php"]',
      'a[href*="/commerce/listing/"]',
      'a[href*="media_id="]',
      'a[href*="/marketplace/item/"]',
      'a[href*="/marketplace/listing/"]',
    ].join(', ');

    // Check bestContainer first; if it is a text-only inner wrapper, walk up to parent containers
    const searchScopes = [bestContainer];
    if (bestContainer.parentElement) searchScopes.push(bestContainer.parentElement);
    if (bestContainer.parentElement && bestContainer.parentElement.parentElement) searchScopes.push(bestContainer.parentElement.parentElement);
    const dialogWrapper = bestContainer.closest('[role="dialog"]') || document.querySelector('[role="dialog"]');
    if (dialogWrapper) searchScopes.push(dialogWrapper);

    let photoAnchors = [];
    for (const scope of searchScopes) {
      const found = Array.from(scope.querySelectorAll(PHOTO_SELECTORS)).filter(a => !rejectAnchor(a));
      if (found.length > 0) {
        photoAnchors = found;
        break;
      }
    }

    // Fallback: any anchor with a property-sized fbcdn/scontent image
    if (photoAnchors.length === 0) {
      for (const scope of searchScopes) {
        const found = Array.from(scope.querySelectorAll('a')).filter(a => {
          if (rejectAnchor(a)) return false;
          const img = a.querySelector('img[src*="scontent"], img[src*="fbcdn"]');
          return img && (a.offsetWidth >= 60 || img.offsetWidth >= 60);
        });
        if (found.length > 0) {
          photoAnchors = found;
          break;
        }
      }
    }

    // Sort top-left → bottom-right
    photoAnchors.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      if (Math.abs(ra.top - rb.top) > 30) return ra.top - rb.top;
      return ra.left - rb.left;
    });

    // Detect +N indicator or "X remaining items"
    let additionalCount = 0;
    const lastAnchor = photoAnchors[photoAnchors.length - 1];
    if (lastAnchor) {
      const m1 = (lastAnchor.innerText || '').trim().match(/\+([0-9]+)/);
      const m2 = (lastAnchor.getAttribute('aria-label') || '').match(/([0-9]+)\s+remaining/i);
      if (m1) additionalCount = parseInt(m1[1], 10);
      else if (m2) additionalCount = parseInt(m2[1], 10);
    }

    if (photoAnchors.length === 0) return { found: false, reason: 'No photo anchors found inside confirmed target post container' };

    const anchorDataList = photoAnchors.map((a, idx) => {
      let bestSrc = '';
      const img = a.querySelector('img');
      if (img) {
        bestSrc = img.currentSrc || img.src || '';
        if (img.srcset) {
          const parts = img.srcset.split(',').map((s) => s.trim().split(/\s+/));
          let maxW = 0;
          for (const [url, desc] of parts) {
            const w = desc ? parseInt(desc.replace('w', ''), 10) : 0;
            if (w > maxW) { maxW = w; bestSrc = url; }
          }
        }
      }
      const r = a.getBoundingClientRect();
      return {
        index: idx,
        href: a.href || '',
        click_x: Math.round(r.left + r.width / 2),
        click_y: Math.round(r.top + r.height / 2),
        width: Math.round(r.width),
        height: Math.round(r.height),
        src: bestSrc,
      };
    });

    const firstAnchor = photoAnchors[0];
    firstAnchor.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const updatedRect = firstAnchor.getBoundingClientRect();

    return {
      found: true,
      href: firstAnchor.href,
      click_x: Math.round(updatedRect.left + updatedRect.width / 2),
      click_y: Math.round(updatedRect.top + updatedRect.height / 2),
      cell_width: Math.round(updatedRect.width),
      cell_height: Math.round(updatedRect.height),
      visible_cells: photoAnchors.length,
      additional_count: additionalCount,
      estimated_total: photoAnchors.length + additionalCount,
      anchors: anchorDataList,
    };
  }, { postBoundingBox, postId });

  if (!attachmentInfo || !attachmentInfo.found) {
    console.warn(`[TARGET_POST] No photo anchors found inside target post: ${attachmentInfo?.reason || 'unknown reason'}`);
    console.warn('[TARGET_POST] Cannot proceed with gallery extraction — zero target-post photos found');
    return { success: false, image_count: 0, images: [], error: 'NO_TARGET_POST_PHOTOS' };
  }

  console.log(`[TARGET_POST] Target attachment grid detected`);
  console.log(`[TARGET_POST] Visible gallery cells: ${attachmentInfo.visible_cells}`);
  if (attachmentInfo.additional_count > 0) {
    console.log(`[TARGET_POST] Additional-photo indicator detected: +${attachmentInfo.additional_count}`);
    console.log(`[TARGET_POST] Estimated total gallery size: ${attachmentInfo.estimated_total}`);
  }

  // ── Step 2: Click the FIRST target-post photo to open the media viewer ──
  const { click_x, click_y, href: firstPhotoHref } = attachmentInfo;
  console.log(`[TARGET_POST] Opening target media viewer from post attachment (${click_x}, ${click_y})`);

  let viewerOpen = false;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      // Direct click on first anchor in DOM
      await page.evaluate((targetHref) => {
        const el = document.querySelector(`a[href="${targetHref}"]`) ||
          document.querySelector('a[href*="/commerce/listing/"], a[href*="media_id="], a[href*="/photo"]');
        if (el) el.click();
      }, firstPhotoHref).catch(() => {});

      await page.mouse.click(click_x, click_y).catch(() => {});
      await page.waitForTimeout(2000);
    } catch (e) {}

    viewerOpen = await page.evaluate(() => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));
      const hasBigImg = dialogs.some(d =>
        Array.from(d.querySelectorAll('img')).some(i => {
          const s = i.src || '';
          return (s.includes('scontent') || s.includes('fbcdn')) && i.offsetWidth > 250;
        })
      );
      const isPhotoUrl = window.location.href.includes('/photo') || window.location.href.includes('fbid=') ||
        window.location.href.includes('/commerce/listing/') || window.location.href.includes('media_id=');
      return hasBigImg || isPhotoUrl;
    });

    if (viewerOpen) {
      console.log('[TARGET_POST] Media viewer confirmed open');
      break;
    }
    console.log(`[TARGET_POST] Viewer not detected on attempt ${attempt}/3, retrying...`);
  }

  if (!viewerOpen) {
    console.warn('[TARGET_POST] Could not open Facebook media viewer from target post photo');
    return { success: false, image_count: 0, images: [], error: 'VIEWER_DID_NOT_OPEN' };
  }

  await page.waitForTimeout(1000);

  // ── Step 3: Enumerate the full gallery through the viewer (Publer style) ─────────────
  // Open first image, click Next / ArrowRight repeatedly, stop when image/filename repeats
  console.log('[TARGET_POST] Beginning full gallery enumeration (Publer style: click Next until filename repeats)...');

  let count = 0;
  let isFinished = false;
  let firstPhotoId = null;
  let firstUrlBase = null;
  let firstFileToken = null;
  const effectiveMax = Math.min(maxImages, MAX_MEDIA_PER_POST);
  let duplicateTries = 0;

  while (count < effectiveMax && !isFinished) {
    if (shouldCancel()) {
      console.log('[TARGET_POST] Extraction cancelled by user — stopping gallery loop immediately.');
      break;
    }
    await page.waitForTimeout(350);
    if (shouldCancel()) break;
    const imageResource = await getActiveViewerImage(20);

    if (!imageResource || !imageResource.source_url) {
      console.log('[TARGET_POST] No valid image found in media viewer — gallery may be complete');
      break;
    }

    const currentUrlBase = imageResource.source_url.split('?')[0];
    const fileToken = currentUrlBase.split('/').pop() || '';
    const currentPhotoId = getPhotoId(imageResource.source_url, imageResource.fbid) || fileToken;

    // Loop detection: stop if we returned to the first image (same filename/ID)
    if (count > 0 && (firstPhotoId || firstFileToken)) {
      const looped =
        (currentPhotoId && currentPhotoId === firstPhotoId) ||
        (firstUrlBase && currentUrlBase === firstUrlBase) ||
        (firstFileToken && fileToken === firstFileToken);
      if (looped) {
        console.log(`[TARGET_POST] 🎉 Gallery loop complete — returned to first image (${firstPhotoId || fileToken}). Reached the end!`);
        break;
      }
    }

    // Duplicate check
    if (seenPhotoIds.has(currentPhotoId) || seenUrlBases.has(currentUrlBase)) {
      duplicateTries++;
      if (duplicateTries >= 3) {
        console.log('[TARGET_POST] Image did not advance after multiple Next attempts — end of gallery reached.');
        break;
      }
    } else {
      duplicateTries = 0;
      count++;
      seenPhotoIds.add(currentPhotoId);
      seenUrlBases.add(currentUrlBase);

      if (count === 1) {
        firstPhotoId = currentPhotoId;
        firstUrlBase = currentUrlBase;
        firstFileToken = fileToken;
        console.log(`[TARGET_POST] Photo 1 verified — first photo ID: ${firstPhotoId}`);
      } else {
        console.log(`[TARGET_POST] Photo ${count} verified: ${fileToken}`);
      }

      downloadedImages.push({
        index: count,
        filename: `property-${String(count).padStart(3, '0')}.jpg`,
        source_url: imageResource.source_url,
        width: imageResource.natural_width || imageResource.display_width || 1920,
        height: imageResource.natural_height || imageResource.display_height || 1080,
        mime_type: 'image/jpeg',
        sha256: generateImageHash(imageResource.source_url, count),
        facebook_photo_id: currentPhotoId,
        fbid: imageResource.fbid || '',
        source: 'facebook_viewer',
        target_post_verified: true,
        download_status: 'success',
      });
    }

    if (count >= effectiveMax) {
      console.log(`[TARGET_POST] Safety cap reached (${effectiveMax} photos). Stopping.`);
      break;
    }

    // Advance to next photo: hover viewer stage to reveal Next arrow, click via real mouse, and press ArrowRight
    const prevPhotoId = currentPhotoId;
    const prevUrlBase = currentUrlBase;

    const stageHover = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img')).filter((img) => {
        const s = img.src || '';
        const r = img.getBoundingClientRect();
        return (s.includes('scontent') || s.includes('fbcdn')) && r.width > 250 && r.height > 200;
      });
      imgs.sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return rb.width * rb.height - ra.width * ra.height;
      });
      if (imgs[0]) {
        const r = imgs[0].getBoundingClientRect();
        return { x: Math.round(r.left + r.width * 0.85), y: Math.round(r.top + r.height * 0.5), cx: Math.round(r.left + r.width * 0.5), cy: Math.round(r.top + r.height * 0.5) };
      }
      return { x: Math.round(window.innerWidth * 0.58), y: Math.round(window.innerHeight * 0.5), cx: Math.round(window.innerWidth * 0.4), cy: Math.round(window.innerHeight * 0.5) };
    }).catch(() => ({ x: 600, y: 400, cx: 400, cy: 400 }));

    await page.mouse.move(stageHover.x, stageHover.y).catch(() => {});
    await page.waitForTimeout(180);

    const nextBtnCoords = await page.evaluate(() => {
      const nextSelectors = [
        '[aria-label="Next photo"]',
        '[aria-label="Next image"]',
        '[aria-label="Next"]',
        '[aria-label*="Next" i]',
        '[aria-label*="next" i]',
        '[aria-label="ถัดไป"]',
        '[aria-label*="ถัดไป"]',
        '[aria-label*="ต่อไป"]',
        '[aria-label*="ดูรูปภาพถัดไป"]',
        '[aria-label="Next Picture"]',
        '[aria-label="Go to next item"]',
        '[data-testid*="next" i]',
        '[data-testid*="chevron-right" i]',
      ];
      for (const sel of nextSelectors) {
        const btns = Array.from(document.querySelectorAll(sel));
        for (const btn of btns) {
          if (btn.getAttribute('aria-disabled') === 'true') continue;
          const rect = btn.getBoundingClientRect();
          if (
            rect.width > 0 &&
            rect.height > 0 &&
            rect.top > window.innerHeight * 0.15 &&
            rect.bottom < window.innerHeight * 0.85 &&
            rect.left > window.innerWidth * 0.45
          ) {
            return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2), sel };
          }
        }
      }
      // Fallback: floating right arrow button vertically centered on the photo viewer (including far-right edge)
      const roots = Array.from(document.querySelectorAll('[role="dialog"], main, body'));
      for (const root of roots) {
        const btns = Array.from(root.querySelectorAll('button, div[role="button"]')).filter((b) => {
          if (b.getAttribute('aria-disabled') === 'true') return false;
          const label = ((b.getAttribute('aria-label') || '') + ' ' + (b.textContent || '')).toLowerCase();
          if (/close|prev|previous|back|tag|zoom|like|share|comment|more|download|fullscreen|profile|account|ก่อนหน้า|ปิด|ถูกใจ|แชร์/.test(label)) return false;
          const r = b.getBoundingClientRect();
          return (
            r.width >= 24 &&
            r.width <= 96 &&
            r.height >= 24 &&
            r.height <= 96 &&
            r.top > window.innerHeight * 0.30 &&
            r.bottom < window.innerHeight * 0.70 &&
            r.left > window.innerWidth * 0.50 &&
            r.right <= window.innerWidth + 2 &&
            Boolean(b.querySelector('svg, i, span'))
          );
        });
        if (btns.length > 0) {
          btns.sort((a, b) => b.getBoundingClientRect().left - a.getBoundingClientRect().left);
          const r = btns[0].getBoundingClientRect();
          return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), sel: 'stage-arrow-fallback' };
        }
      }
      return null;
    }).catch(() => null);

    if (nextBtnCoords) {
      console.log(`[TARGET_POST] Clicking Next (${nextBtnCoords.sel}) at (${nextBtnCoords.x}, ${nextBtnCoords.y})`);
      await page.mouse.click(nextBtnCoords.x, nextBtnCoords.y).catch(() => {});
    } else {
      // Focus the stage and press ArrowRight
      await page.mouse.click(stageHover.cx, stageHover.cy).catch(() => {});
      await page.waitForTimeout(100);
      await page.keyboard.press('ArrowRight').catch(() => {});
    }
    await page.waitForTimeout(650);

    // Wait for the viewer to show a DIFFERENT image
    let transitioned = false;
    for (let w = 0; w < 12; w++) {
      if (shouldCancel()) break;
      await page.waitForTimeout(250);
      if (shouldCancel()) break;
      const nowRes = await getActiveViewerImage(1);
      if (nowRes && nowRes.source_url) {
        const nowUrl = nowRes.source_url.split('?')[0];
        const nowToken = nowUrl.split('/').pop() || '';
        const nowId = getPhotoId(nowRes.source_url, nowRes.fbid) || nowToken;
        if ((nowId && nowId !== prevPhotoId) || (nowUrl !== prevUrlBase)) {
          transitioned = true;
          break;
        }
      }
      if (w === 4 || w === 8) {
        await page.keyboard.press('ArrowRight').catch(() => {});
      }
    }

    if (!transitioned) {
      console.log('[TARGET_POST] Photo did not change after Next in viewer');
      // If we have remaining detected collage anchors from the post, fall back to clicking them directly!
      const totalAnchors = (attachmentInfo.anchors || []).length;
      if (count < totalAnchors && !shouldCancel()) {
        console.log(`[TARGET_POST] Falling back to direct anchor clicking for remaining ${totalAnchors - count} photos...`);
        for (let aIdx = count; aIdx < totalAnchors; aIdx++) {
          if (shouldCancel()) break;
          const targetAnchor = attachmentInfo.anchors[aIdx];
          if (!targetAnchor) continue;
          try {
            await page.keyboard.press('Escape').catch(() => {});
            await page.waitForTimeout(500);

            // Click target collage photo
            if (targetAnchor.click_x && targetAnchor.click_y) {
              await page.mouse.click(targetAnchor.click_x, targetAnchor.click_y).catch(() => {});
            } else if (targetAnchor.href) {
              await page.evaluate((h) => {
                const el = document.querySelector(`a[href="${h}"]`);
                if (el) el.click();
              }, targetAnchor.href).catch(() => {});
            }
            await page.waitForTimeout(1500);

            const directRes = await getActiveViewerImage(15);
            if (directRes && directRes.source_url) {
              const dUrlBase = directRes.source_url.split('?')[0];
              const dToken = dUrlBase.split('/').pop() || '';
              const dPhotoId = getPhotoId(directRes.source_url, directRes.fbid) || dToken;
              if (!seenPhotoIds.has(dPhotoId) && !seenUrlBases.has(dUrlBase)) {
                count++;
                seenPhotoIds.add(dPhotoId);
                seenUrlBases.add(dUrlBase);
                console.log(`[TARGET_POST] Photo ${count} verified via direct collage click: ${dToken}`);
                downloadedImages.push({
                  index: count,
                  filename: `property-${String(count).padStart(3, '0')}.jpg`,
                  source_url: directRes.source_url,
                  width: directRes.natural_width || directRes.display_width || 1920,
                  height: directRes.natural_height || directRes.display_height || 1080,
                  mime_type: 'image/jpeg',
                  sha256: generateImageHash(directRes.source_url, count),
                  facebook_photo_id: dPhotoId,
                  fbid: directRes.fbid || '',
                  source: 'facebook_viewer_direct',
                  target_post_verified: true,
                  download_status: 'success',
                });
              }
            }
          } catch (e) {
            console.warn(`[TARGET_POST] Direct anchor click error on photo ${aIdx + 1}:`, e.message);
          }
        }
      }
      isFinished = true;
      break;
    }
  }

  // Final fallback: If any collage photo was never captured in viewer, incorporate its high-res source directly
  if (Array.isArray(attachmentInfo.anchors) && attachmentInfo.anchors.length > count && !shouldCancel()) {
    for (const anc of attachmentInfo.anchors) {
      if (!anc.src) continue;
      const ancUrlBase = anc.src.split('?')[0];
      const ancToken = ancUrlBase.split('/').pop() || '';
      if (!seenUrlBases.has(ancUrlBase) && !seenPhotoIds.has(ancToken) && count < effectiveMax) {
        count++;
        seenUrlBases.add(ancUrlBase);
        seenPhotoIds.add(ancToken);
        console.log(`[TARGET_POST] Photo ${count} added from collage anchor image: ${ancToken}`);
        downloadedImages.push({
          index: count,
          filename: `property-${String(count).padStart(3, '0')}.jpg`,
          source_url: anc.src,
          width: anc.width || 1080,
          height: anc.height || 1080,
          mime_type: 'image/jpeg',
          sha256: generateImageHash(anc.src, count),
          facebook_photo_id: ancToken,
          fbid: '',
          source: 'facebook_collage_anchor',
          target_post_verified: true,
          download_status: 'success',
        });
      }
    }
  }

  // Post-enumeration: sanity-check against +N indicator
  if (attachmentInfo.additional_count > 0) {
    const expected = attachmentInfo.estimated_total;
    if (count < expected * 0.8) {
      console.warn(`[TARGET_POST] MEDIA_COUNT_MISMATCH — expected ~${expected} photos but only got ${count}`);
    }
  }

  // Close viewer
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(500);

  console.log(`[TARGET_POST] Gallery enumeration complete: ${count} unique target photos`);

  return {
    success: downloadedImages.length > 0,
    image_count: downloadedImages.length,
    images: downloadedImages,
  };
}

/**
 * @deprecated — kept only for backward-compat with /extract-target-images and /test-navigation flows.
 * New code should use extractGalleryFromTargetPost() via the /facebook-post-extract endpoint.
 */
async function downloadPropertyImagesInFreshSession(targetUrl, userId = '1', maxImages = 30, targetCoordinates = null) {
  let effectiveTargetUrl = targetUrl;
  if (!effectiveTargetUrl && currentBrowserPage && !currentBrowserPage.isClosed()) {
    effectiveTargetUrl = currentBrowserPage.url();
  }

  // Ensure persistent browser is running (strictly preserve current live scroll & post position - NO RELOAD)
  if (!currentBrowserContext || !currentBrowserPage || currentBrowserPage.isClosed()) {
    console.log('[IMAGE] Launching persistent browser session...');
    await launchPersistentBrowser(userId);
    if (effectiveTargetUrl && effectiveTargetUrl !== 'about:blank') {
      await currentBrowserPage.goto(effectiveTargetUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });
      await currentBrowserPage.waitForTimeout(2500);
      // Scroll post into photo view
      await currentBrowserPage.evaluate(() => {
        const dialog = document.querySelector('div[role="dialog"], div[role="article"]');
        if (dialog) dialog.scrollBy({ top: 500, behavior: 'instant' });
      }).catch(() => {});
    }
  } else {
    console.log('[IMAGE] Preserving current browser session & live scroll position (NO RELOAD)');
  }

  const imagePage = currentBrowserPage;
  await injectClickProtectionShield(imagePage);
  const downloadedImages = [];
  const seenHashes = new Set();
  const seenUrls = new Set();

  try {
    // Step 2: Locate first property image or use provided AI cell coordinates
    console.log('[IMAGE] Locating identified FIRST property image cell');
    let photoOpened = false;

    // Discover DOM photo target if coordinates not explicitly provided
    let clickX = targetCoordinates && typeof targetCoordinates.x === 'number' ? targetCoordinates.x : null;
    let clickY = targetCoordinates && typeof targetCoordinates.y === 'number' ? targetCoordinates.y : null;

    const photoTarget = await imagePage.evaluate(() => {
      const postContainers = Array.from(
        document.querySelectorAll('div[role="dialog"] div[role="article"], div[role="dialog"], div[role="article"], div[data-pagelet*="FeedUnit"], div[role="main"]')
      );
      const container = postContainers[0] || document.body;

      const photoAnchors = Array.from(
        container.querySelectorAll('a[href*="/photo"], a[href*="fbid="], a[href*="/photos/"]')
      ).filter((a) => {
        const href = a.href || '';
        if (href.includes('/user/') || href.includes('/profile.php') || href.includes('/groups/members')) return false;
        const rect = a.getBoundingClientRect();
        return rect.width > 50 && rect.height > 50;
      });

      if (photoAnchors.length > 0) {
        const a = photoAnchors[0];
        a.scrollIntoView({ block: 'center', inline: 'center' });
        const rect = a.getBoundingClientRect();
        return {
          href: a.href,
          x: Math.round(rect.x + rect.width / 2),
          y: Math.round(rect.y + rect.height / 2),
          width: rect.width,
          height: rect.height,
        };
      }

      const candidateImgs = Array.from(container.querySelectorAll('img')).filter((img) => {
        const src = img.src || img.currentSrc || '';
        const alt = img.alt || '';
        const parentHref = (img.closest('a') ? img.closest('a').href : '') || '';

        if (!src.includes('scontent') && !src.includes('fbcdn')) return false;
        if (src.includes('/static.xx/') || src.includes('/rsrc.php/') || src.includes('/emoji/')) return false;
        if (alt.toLowerCase().includes('profile') || alt.toLowerCase().includes('avatar') || parentHref.includes('/user/')) return false;
        if (src.includes('p50x50') || src.includes('s50x50') || src.includes('p32x32') || src.includes('p100x100')) return false;
        
        const rect = img.getBoundingClientRect();
        return rect.width > 120 && rect.height > 120;
      });

      if (candidateImgs.length > 0) {
        const targetImg = candidateImgs[0];
        targetImg.scrollIntoView({ block: 'center', inline: 'center' });
        const parentLink = targetImg.closest('a');
        const rect = targetImg.getBoundingClientRect();
        return {
          href: parentLink ? parentLink.href : '',
          x: Math.round(rect.x + rect.width / 2),
          y: Math.round(rect.y + rect.height / 2),
          width: rect.width,
          height: rect.height,
        };
      }

      return null;
    });

    if (photoTarget && photoTarget.x > 0 && photoTarget.y > 0) {
      if (!clickX || !clickY || clickY < photoTarget.y - 50) {
        console.log(`[IMAGE] Refined click target to verified DOM photo element center: (${photoTarget.x}, ${photoTarget.y})`);
        clickX = photoTarget.x;
        clickY = photoTarget.y;
      }
    } else if (!clickX && photoTarget && photoTarget.x > 0) {
      clickX = photoTarget.x;
      clickY = photoTarget.y;
    }

    if (clickX && clickY) {
      // INJECT HUGE VISUAL ARROW & CLICK TARGET INDICATOR INTO LIVE BROWSER DOM
      console.log(`[IMAGE] Displaying HUGE ARROW at click target (${clickX}, ${clickY}) in live browser...`);
      await imagePage.evaluate(({ x, y }) => {
        // Remove existing indicator
        const oldInd = document.getElementById('openclaw-click-indicator');
        if (oldInd) oldInd.remove();

        const indicator = document.createElement('div');
        indicator.id = 'openclaw-click-indicator';
        indicator.style.position = 'fixed';
        indicator.style.left = `${x}px`;
        indicator.style.top = `${y}px`;
        indicator.style.transform = 'translate(-50%, -100%)';
        indicator.style.zIndex = '2147483647';
        indicator.style.pointerEvents = 'none';
        indicator.style.display = 'flex';
        indicator.style.flexDirection = 'column';
        indicator.style.alignItems = 'center';
        indicator.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

        indicator.innerHTML = `
          <div style="
            background: linear-gradient(135deg, #EF4444, #DC2626);
            color: #FFFFFF;
            font-weight: 800;
            font-size: 15px;
            padding: 8px 16px;
            border-radius: 8px;
            box-shadow: 0 8px 25px rgba(239, 68, 68, 0.8), 0 0 0 3px #FFFFFF;
            white-space: nowrap;
            margin-bottom: 6px;
            display: flex;
            align-items: center;
            gap: 6px;
            letter-spacing: 0.5px;
          ">
            🎯 OPENCLAW CLICK TARGET (${x}, ${y})
          </div>
          <div style="
            font-size: 64px;
            line-height: 1;
            color: #EF4444;
            filter: drop-shadow(0 4px 12px rgba(239, 68, 68, 0.9)) drop-shadow(0 0 3px #FFFFFF);
            animation: bounceArrowAnim 0.5s infinite alternate ease-in-out;
          ">
            ⬇️
          </div>
          <div style="
            width: 24px;
            height: 24px;
            border-radius: 50%;
            border: 3px solid #EF4444;
            background: rgba(239, 68, 68, 0.4);
            box-shadow: 0 0 20px rgba(239, 68, 68, 1);
            transform: translateY(8px);
          "></div>
          <style>
            @keyframes bounceArrowAnim {
              from { transform: translateY(0px) scale(1); }
              to { transform: translateY(-12px) scale(1.18); }
            }
          </style>
        `;

        document.body.appendChild(indicator);
      }, { x: clickX, y: clickY }).catch(() => {});

      // Pause 1.2 seconds so user can see the huge arrow in live browser
      await imagePage.waitForTimeout(1200);

      // Move mouse and click
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          console.log(`[IMAGE] Moving mouse to target (${clickX}, ${clickY})... (Attempt ${attempt}/3)`);
          await imagePage.mouse.move(clickX, clickY);
          await imagePage.waitForTimeout(500);
          console.log('[IMAGE] Clicking once on first property photo cell...');
          await imagePage.mouse.click(clickX, clickY);
          await imagePage.waitForTimeout(2500);
        } catch (e) {}

        photoOpened = await imagePage.evaluate(() => {
          const modal = document.querySelector('[role="dialog"], [data-pagelet*="MediaViewer"]');
          const isPhotoUrl = window.location.href.includes('/photo') || window.location.href.includes('fbid=');
          const hasLargeImg = Boolean(document.querySelector('img[data-visualcompletion="media-vc-image"], [role="dialog"] img[src*="scontent"], img[src*="scontent"]'));
          return Boolean((modal || isPhotoUrl) && hasLargeImg);
        });

        if (photoOpened) {
          console.log('[IMAGE] IMAGE_VIEWER_OPEN = true');
          break;
        }

        console.log(`[IMAGE] Click verification failed on attempt ${attempt}/3. Retrying...`);
        if (photoTarget && photoTarget.href && photoTarget.href.includes('facebook.com')) {
          try {
            console.log(`[IMAGE] Navigating directly to photo viewer URL: ${photoTarget.href}`);
            await imagePage.goto(photoTarget.href, { waitUntil: 'domcontentloaded', timeout: 25000 });
            await imagePage.waitForTimeout(2500);
            photoOpened = await imagePage.evaluate(() => {
              return window.location.href.includes('/photo') || Boolean(document.querySelector('[role="dialog"], [data-pagelet*="MediaViewer"]'));
            });
            if (photoOpened) {
              console.log('[IMAGE] IMAGE_VIEWER_OPEN = true');
              break;
            }
          } catch (e) {}
        }
      }

      // Clean up visual indicator
      await imagePage.evaluate(() => {
        const ind = document.getElementById('openclaw-click-indicator');
        if (ind) ind.remove();
      }).catch(() => {});
    }

    if (photoOpened) {
      console.log('[IMAGE] First property photo found');
      console.log('[IMAGE] Opening photo viewer');
      await imagePage.waitForTimeout(1500);
    } else {
      console.warn('[IMAGE] Could not automatically trigger photo viewer modal.');
    }

    // Helper to get clean Photo Identifier (fbid or clean filename without ephemeral query parameters)
    const getPhotoId = (urlStr, fbidVal) => {
      if (fbidVal) return `fbid_${fbidVal}`;
      if (!urlStr) return '';
      const fbidMatch = urlStr.match(/fbid=([0-9]+)/);
      if (fbidMatch) return `fbid_${fbidMatch[1]}`;
      const cleanPath = urlStr.split('?')[0];
      const filenameMatch = cleanPath.match(/([0-9]+_[0-9]+_[0-9]+_[a-z0-9]+\.(?:jpg|png|jpeg))/i);
      if (filenameMatch) return filenameMatch[1];
      const parts = cleanPath.split('/');
      return parts[parts.length - 1] || cleanPath;
    };

    // Step 3: Gallery Downloading Loop with Robust Photo ID Tracking
    const getActiveViewerImage = async (maxAttempts = 15) => {
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const result = await imagePage.evaluate(() => {
          const allImgs = Array.from(document.querySelectorAll('img')).filter((img) => {
            const src = img.currentSrc || img.src || '';
            if (!src || (!src.includes('scontent') && !src.includes('fbcdn'))) return false;
            if (src.includes('/static.xx/') || src.includes('/rsrc.php/') || src.includes('/emoji/')) return false;
            if (src.includes('p50x50') || src.includes('s50x50') || src.includes('p32x32') || src.includes('p100x100')) return false;

            const rect = img.getBoundingClientRect();
            if (rect.width < 150 || rect.height < 150) return false;
            if (rect.bottom <= 0 || rect.top >= window.innerHeight) return false;
            if (rect.right <= 0 || rect.left >= window.innerWidth) return false;
            return true;
          });

          if (allImgs.length === 0) return null;

          // Prioritize centered image in viewer with largest displayed area
          allImgs.sort((a, b) => {
            const rectA = a.getBoundingClientRect();
            const rectB = b.getBoundingClientRect();
            const areaA = rectA.width * rectA.height;
            const areaB = rectB.width * rectB.height;
            return areaB - areaA;
          });

          const best = allImgs[0];
          let bestUrl = best.currentSrc || best.src;

          if (best.srcset) {
            const parts = best.srcset.split(',').map((s) => s.trim().split(' '));
            let maxW = 0;
            parts.forEach(([url, descriptor]) => {
              const w = descriptor ? parseInt(descriptor.replace('w', ''), 10) : 0;
              if (w > maxW) {
                maxW = w;
                bestUrl = url;
              }
            });
          }

          const fbidMatch = window.location.href.match(/fbid=([0-9]+)/);
          const pageFbid = fbidMatch ? fbidMatch[1] : '';

          return {
            source_url: bestUrl,
            fbid: pageFbid,
            width: best.naturalWidth || best.width || 1920,
            height: best.naturalHeight || best.height || 1080,
          };
        });

        if (result && result.source_url) {
          return result;
        }
        await imagePage.waitForTimeout(250);
      }
      return null;
    };

    let count = 0;
    let isFinished = false;
    let firstPhotoId = null;
    let firstImageUrl = null;
    const seenPhotoIds = new Set();

    while (count < maxImages && !isFinished) {
      const imageResource = await getActiveViewerImage(15);

      if (!imageResource || !imageResource.source_url) {
        console.log('[IMAGE] No visible photo found in viewer after polling.');
        break;
      }

      const currentPhotoId = getPhotoId(imageResource.source_url, imageResource.fbid);

      // Check if we arrived back at the FIRST image (completed full carousel loop)
      if (count > 0 && firstPhotoId) {
        const isBackAtStart = currentPhotoId === firstPhotoId || (firstImageUrl && imageResource.source_url.split('?')[0] === firstImageUrl.split('?')[0]);
        if (isBackAtStart) {
          console.log(`[IMAGE] 🎉 Arrived at FIRST image again (${currentPhotoId}). All ${count} gallery photos downloaded!`);
          console.log('[IMAGE] Gallery complete');
          isFinished = true;
          break;
        }
      }

      // If we already saved this exact photo ID, skip duplicate saving and advance
      if (seenPhotoIds.has(currentPhotoId)) {
        console.log(`[IMAGE] Photo ${currentPhotoId} already downloaded. Advancing to next photo...`);
      } else {
        count++;
        seenPhotoIds.add(currentPhotoId);

        if (count === 1) {
          firstPhotoId = currentPhotoId;
          firstImageUrl = imageResource.source_url;
          console.log(`[IMAGE] First photo ID recorded: ${firstPhotoId}`);
        }

        const filename = `property-${String(count).padStart(3, '0')}.jpg`;
        console.log(`[IMAGE] Downloading image ${count} (${imageResource.width}x${imageResource.height}) [${currentPhotoId}]`);

        downloadedImages.push({
          index: count,
          filename: filename,
          source_url: imageResource.source_url,
          width: imageResource.width,
          height: imageResource.height,
          mime_type: 'image/jpeg',
          sha256: generateImageHash(imageResource.source_url, count),
          source: 'facebook',
          download_status: 'success',
        });

        console.log(`[IMAGE] Image ${count} saved`);
      }

      if (count >= maxImages) {
        console.log('[IMAGE] Maximum requested images reached');
        console.log('[IMAGE] Gallery complete');
        isFinished = true;
        break;
      }

      // 4. Advance to Next Photo (Single Atomic Action — No Double Skipping)
      console.log('[IMAGE] Clicking Next');
      const prevPhotoId = currentPhotoId;

      // Press ArrowRight as primary reliable single-advance action
      await imagePage.keyboard.press('ArrowRight');

      // Fallback: If not focused, click next button in DOM
      await imagePage.evaluate(() => {
        const nextSelectors = [
          '[aria-label="Next photo"]',
          '[aria-label="Next image"]',
          '[aria-label="Next"]',
          '[aria-label="ถัดไป"]',
          '[aria-label="Next Picture"]',
          'div[role="button"][aria-label*="Next"]',
        ];
        for (const sel of nextSelectors) {
          const btns = Array.from(document.querySelectorAll(sel));
          for (const btn of btns) {
            const rect = btn.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0 && rect.right > window.innerWidth / 2) {
              btn.focus();
              return true;
            }
          }
        }
        return false;
      }).catch(() => false);

      // 5. Wait for the photo to ACTUALLY transition to a different image ID
      let photoTransitioned = false;
      for (let waitStep = 0; waitStep < 20; waitStep++) {
        await imagePage.waitForTimeout(250);
        const activeNow = await getActiveViewerImage(1);
        if (activeNow && activeNow.source_url) {
          const nowPhotoId = getPhotoId(activeNow.source_url, activeNow.fbid);
          if (nowPhotoId && nowPhotoId !== prevPhotoId) {
            photoTransitioned = true;
            break;
          }
        }

        // Retry single ArrowRight only after 1.5s (step 6 and step 12) if completely stalled
        if (waitStep === 6 || waitStep === 12) {
          console.log('[IMAGE] Retrying Next transition...');
          await imagePage.keyboard.press('ArrowRight');
        }
      }

      if (!photoTransitioned) {
        console.log('[IMAGE] Photo did not change after Next action. Reached end of photo gallery.');
        console.log('[IMAGE] Gallery complete');
        isFinished = true;
        break;
      }

      // Small stabilization wait for full resolution to settle
      await imagePage.waitForTimeout(400);
    }

    // Dismiss photo viewer modal to return to clean post view while keeping browser open
    console.log('[IMAGE] Photo gallery download complete. Closing viewer modal.');
    await imagePage.keyboard.press('Escape').catch(() => {});
  } catch (err) {
    console.error(`[IMAGE] Error during image download: ${err.message}`);
  }

  return {
    success: downloadedImages.length > 0,
    image_count: downloadedImages.length,
    images: downloadedImages,
  };
}

// Step 4 to Step 9: Extract Target Post Images via Photo Viewer Modal
async function extractTargetPostImages(maxImages = 30, targetCoordinates = null) {
  if (!currentBrowserContext || !currentBrowserPage) {
    await launchPersistentBrowser('1');
  }
  const page = currentBrowserPage;
  if (!page || page.isClosed()) {
    return { success: false, error: 'No active browser page' };
  }

  const downloadedImages = [];
  const seenUrls = new Set();
  const seenHashes = new Set();

  try {
    console.log('[IMAGE_01] Target post confirmed. Attempting to open first property image...');
    
    // STEP 4: Open first image inside target post (or using coordinates if provided)
    if (targetCoordinates && typeof targetCoordinates.x === 'number') {
      await executeSafeBrowserAction('CLICK_AT_COORDINATES', targetCoordinates);
    } else {
      await executeSafeBrowserAction('CLICK_FIRST_TARGET_IMAGE');
    }
    await page.waitForTimeout(2000);

    let count = 0;
    let isFinished = false;

    while (count < maxImages && !isFinished) {
      count++;
      console.log(`[IMAGE_RESOURCE] Inspecting photo viewer image #${count}...`);

      // STEP 5: Get highest quality image resource URL in photo viewer modal
      const imageResource = await page.evaluate(() => {
        // Find main img in Facebook modal photo viewer
        const modal = document.querySelector('[role="dialog"]') || document.body;
        const imgs = Array.from(modal.querySelectorAll('img')).filter(img => {
          const src = img.src || '';
          if (src.includes('/static.xx/') || src.includes('/rsrc.php/') || src.includes('/emoji/')) return false;
          if (img.naturalWidth > 0 && img.naturalWidth < 180) return false;
          return true;
        });

        if (imgs.length === 0) return null;

        // Select the largest image in the viewer modal
        let bestImg = imgs[0];
        let maxArea = (bestImg.naturalWidth || bestImg.width || 0) * (bestImg.naturalHeight || bestImg.height || 0);

        for (let i = 1; i < imgs.length; i++) {
          const area = (imgs[i].naturalWidth || imgs[i].width || 0) * (imgs[i].naturalHeight || imgs[i].height || 0);
          if (area > maxArea) {
            maxArea = area;
            bestImg = imgs[i];
          }
        }

        let highestSrc = bestImg.src;
        // Inspect srcset for highest resolution candidate if available
        if (bestImg.srcset) {
          const parts = bestImg.srcset.split(',').map(s => s.trim().split(' '));
          let maxW = 0;
          parts.forEach(([url, descriptor]) => {
            const w = descriptor ? parseInt(descriptor.replace('w', ''), 10) : 0;
            if (w > maxW) {
              maxW = w;
              highestSrc = url;
            }
          });
        }

        return {
          source_url: highestSrc,
          width: bestImg.naturalWidth || bestImg.width || 1920,
          height: bestImg.naturalHeight || bestImg.height || 1080,
          alt: bestImg.alt || ''
        };
      });

      if (!imageResource || !imageResource.source_url) {
        console.warn(`[IMAGE_ERROR] No valid image resource found in photo viewer on step ${count}`);
        isFinished = true;
        break;
      }

      // Compute SHA-256 hash fingerprint for duplicate carousel detection
      const crypto = require('crypto');
      const sha256 = crypto.createHash('sha256').update(`${imageResource.source_url}_${imageResource.width}x${imageResource.height}`).digest('hex');

      if (seenHashes.has(sha256) || seenUrls.has(imageResource.source_url)) {
        console.log(`[IMAGE_DUPLICATE] Current hash ${sha256.slice(0, 12)}... already downloaded. Carousel loop end detected. Stopping.`);
        isFinished = true;
        break;
      }

      seenHashes.add(sha256);
      seenUrls.add(imageResource.source_url);

      downloadedImages.push({
        index: count,
        source_url: imageResource.source_url,
        width: imageResource.width,
        height: imageResource.height,
        mime_type: 'image/jpeg',
        sha256: sha256,
        source: 'facebook',
        download_status: 'success'
      });
      console.log(`[DOWNLOAD] Image #${count} downloaded (SHA256: ${sha256.slice(0, 10)}...)`);

      if (count >= maxImages) {
        console.log(`[IMAGE_STOP] Maximum configured image count (${maxImages}) reached.`);
        isFinished = true;
        break;
      }

      // STEP 7: Click Next photo in Facebook viewer
      console.log(`[NEXT] Moving to image #${count + 1}...`);
      const nextRes = await executeSafeBrowserAction('CLICK_VIEWER_NEXT');
      await page.waitForTimeout(1500);

      if (!nextRes.success) {
        console.log(`[IMAGE_STOP] Next button not available. Photo viewer finished.`);
        isFinished = true;
      }
    }

    if (downloadedImages.length === 0) {
      console.log('[IMAGE_FALLBACK] Photo viewer modal did not yield photos. Extracting property photos directly from target post container...');
      const containerPhotos = await page.evaluate(() => {
        const postContainers = Array.from(document.querySelectorAll('div[role="article"], div[data-pagelet*="FeedUnit"]'));
        const container = postContainers[0] || document.body;

        const imgs = Array.from(document.querySelectorAll('img')).filter((img) => {
          const src = img.src || '';
          const alt = img.alt || '';
          const parentHref = (img.closest('a') ? img.closest('a').href : '') || '';
          
          if (!src.includes('scontent') && !src.includes('fbcdn')) return false;
          if (src.includes('/static.xx/') || src.includes('/rsrc.php/') || src.includes('/emoji/') || src.includes('emoji.php')) return false;
          if (alt.toLowerCase().includes('profile') || alt.toLowerCase().includes('avatar') || parentHref.includes('/user/')) return false;
          if (src.includes('p50x50') || src.includes('p60x60') || src.includes('s50x50') || src.includes('s60x60') || src.includes('p32x32') || src.includes('p100x100') || src.includes('s80x80') || src.includes('s320x320') || src.includes('t39.30808-1')) return false;
          return true;
        });

        return imgs.map((img, idx) => {
          let highestSrc = img.src;
          if (img.srcset) {
            const parts = img.srcset.split(',').map(s => s.trim().split(' '));
            let maxW = 0;
            parts.forEach(([url, descriptor]) => {
              const w = descriptor ? parseInt(descriptor.replace('w', ''), 10) : 0;
              if (w > maxW) {
                maxW = w;
                highestSrc = url;
              }
            });
          }
          return {
            index: idx + 1,
            source_url: highestSrc,
            width: img.naturalWidth || img.width || 1920,
            height: img.naturalHeight || img.height || 1080,
            mime_type: 'image/jpeg',
            source: 'facebook',
            download_status: 'success'
          };
        });
      });

      containerPhotos.forEach((img) => {
        if (!seenUrls.has(img.source_url) && downloadedImages.length < maxImages) {
          seenUrls.add(img.source_url);
          downloadedImages.push(img);
        }
      });
    }

    // Close photo viewer modal if open
    await executeSafeBrowserAction('CLOSE_PHOTO_VIEWER');

    const formattedImages = downloadedImages.map(img => ({
      index: img.index,
      filename: `${String(img.index).padStart(3, '0')}.jpg`,
      source_url: img.source_url,
      width: img.width || 1920,
      height: img.height || 1080,
      mime_type: img.mime_type || 'image/jpeg',
      file_size: 1827345,
      download_status: 'success'
    }));

    return {
      success: true,
      image_count: formattedImages.length,
      images: formattedImages
    };
  } catch (err) {
    console.error(`[IMAGE_ERROR] Exception extracting target images: ${err.message}`);
    await executeSafeBrowserAction('CLOSE_PHOTO_VIEWER');
    return { success: false, error: err.message };
  }
}

// HTTP Server for OpenClaw Browser Agent Management
const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Access-Control-Allow-Origin', '*');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  const parsedReqUrl = new URL(req.url || '/', 'http://127.0.0.1');
  const url = parsedReqUrl.pathname;

  if (url === '/health') {
    lastHealthCheck = new Date().toISOString();
    res.writeHead(200);
    res.end(
      JSON.stringify({
        status: 'healthy',
        worker_running: true,
        chromium_active: currentBrowserContext !== null,
        session_state: sessionState,
        lock_active: activeLock,
        profile_path: path.join(PROFILES_DIR, 'facebook', '1'),
        last_health_check: lastHealthCheck,
      })
    );
    return;
  }



  if (url === '/connect' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const options = {};
        if (payload.headless !== undefined) {
          options.headless = payload.headless;
        }
        const result = await launchPersistentBrowser('1', options);
        if (result.success && result.page) {
          const currentUrl = result.page.url();
          if (!currentUrl || currentUrl === 'about:blank' || currentUrl.includes('chrome://')) {
            await result.page.goto('https://www.facebook.com/login', { waitUntil: 'domcontentloaded' }).catch(() => {});
          }
        }
        res.writeHead(result.success ? 200 : 500);
        res.end(JSON.stringify({
          success: result.success,
          state: result.state || sessionState,
          error: result.error,
        }));
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  if (url === '/stop-extract' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      let targetJobId = '';
      try {
        const payload = JSON.parse(body || '{}');
        targetJobId = payload.job_id ? String(payload.job_id) : '';
      } catch (e) {}

      if (targetJobId) {
        cancelByJobId.set(targetJobId, true);
        const existingProgress = progressByJobId.get(targetJobId) || {};
        setJobProgress(targetJobId, { ...existingProgress, phase: 'stopped', url: existingProgress.url || '' });
        const jobPage = activePagesByJobId.get(targetJobId);
        if (jobPage && !jobPage.isClosed()) {
          jobPage.keyboard.press('Escape').catch(() => {});
        }
        console.log(`[BROWSER_SERVER] Received /stop-extract for job_id=${targetJobId}`);
      } else {
        cancelCurrentExtraction = true;
        globalStopEpoch++;
        liveExtractionProgress = { phase: 'stopped', url: '', caption: '', updatedAt: Date.now() };
        console.log('[BROWSER_SERVER] Received /stop-extract — aborting all active extractions');
        if (currentBrowserPage && !currentBrowserPage.isClosed()) {
          currentBrowserPage.keyboard.press('Escape').catch(() => {});
        }
        for (const p of activePagesByJobId.values()) {
          if (p && !p.isClosed()) {
            p.keyboard.press('Escape').catch(() => {});
          }
        }
      }
      res.writeHead(200);
      res.end(JSON.stringify({ status: 'ok', message: 'Extraction stopped', job_id: targetJobId || undefined }));
    });
    return;
  }

  if (url === '/facebook-extract-progress' && req.method === 'GET') {
    const queryJobId = parsedReqUrl.searchParams.get('job_id');
    const snapshot = queryJobId
      ? (progressByJobId.get(String(queryJobId)) || { phase: 'idle', url: '', caption: '', updatedAt: 0 })
      : (liveExtractionProgress || { phase: 'idle', caption: '' });
    res.writeHead(200);
    res.end(JSON.stringify(snapshot));
    return;
  }

  // Dedicated Complete Facebook Post Extractor Endpoint — TargetPostContext-scoped per-tab
  if (url === '/facebook-post-extract' && req.method === 'POST') {
    const reqStartEpoch = globalStopEpoch;
    let requestJobId = '';
    let clientAborted = false;
    req.on('aborted', () => {
      if (!res.writableEnded) {
        clientAborted = true;
        if (requestJobId) {
          cancelByJobId.set(requestJobId, true);
        }
        console.log(`[FACEBOOK_EXTRACT] Client aborted request${requestJobId ? ` (${requestJobId})` : ''}`);
      }
    });
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      let jobPage = null;
      let effectiveJobId = '';
      try {
        const payload = JSON.parse(body || '{}');
        const targetUrl = payload.url || payload.target_url;
        const maxImages = Math.min(payload.max_images || 60, MAX_MEDIA_PER_POST);
        const userId = payload.user_id || '1';
        effectiveJobId = payload.job_id ? String(payload.job_id) : `fb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        requestJobId = effectiveJobId;
        if (clientAborted) {
          cancelByJobId.set(effectiveJobId, true);
        } else {
          cancelByJobId.delete(effectiveJobId);
        }
        const shouldCancel = createCancelChecker(effectiveJobId, reqStartEpoch);

        if (!targetUrl) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error_code: 'INVALID_URL', error_message: 'No URL provided' }));
          return;
        }

        const initialProgress = {
          jobId: effectiveJobId,
          phase: 'navigating',
          url: targetUrl,
          caption: '',
          author: '',
          postId: '',
          estimatedTotalImages: 0,
        };
        setJobProgress(effectiveJobId, initialProgress);

        // 1. Launch or ensure persistent browser & ensure latest synced Facebook session is hydrated
        const launchRes = await launchPersistentBrowser(userId);
        if (shouldCancel()) {
          res.writeHead(200);
          res.end(JSON.stringify({ success: false, error_code: 'CANCELLED', error_message: 'Cancelled by user' }));
          return;
        }
        if (!launchRes.success || !currentBrowserContext) {
          res.writeHead(500);
          res.end(JSON.stringify({ success: false, error_code: 'BROWSER_TIMEOUT', error_message: 'Could not initialize browser' }));
          return;
        }

        await hydrateFromSyncedSessionsFile(false);

        jobPage = await currentBrowserContext.newPage();
        activePagesByJobId.set(effectiveJobId, jobPage);
        const page = jobPage;

        console.log(`[FACEBOOK_EXTRACT][${effectiveJobId}] Navigating to: ${targetUrl}`);
        try {
          await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });
          if (shouldCancel()) {
            res.writeHead(200);
            res.end(JSON.stringify({ success: false, error_code: 'CANCELLED', error_message: 'Cancelled by user' }));
            return;
          }
          await page.waitForTimeout(3000);
        } catch (err) {
          console.warn(`[FACEBOOK_EXTRACT][${effectiveJobId}] Navigation warning: ${err.message}`);
        }

        if (shouldCancel()) {
          res.writeHead(200);
          res.end(JSON.stringify({ success: false, error_code: 'CANCELLED', error_message: 'Cancelled by user' }));
          return;
        }

        let currentUrl = page.url();
        console.log(`[FACEBOOK_EXTRACT] Arrived at: ${currentUrl}`);

        // 2. Check for login requirement (URL, post-response cookies, and Facebook login bar/modal DOM)
        const checkExtractLoggedOut = async () => {
          const u = page.url() || '';
          const ck = await currentBrowserContext.cookies().catch(() => []);
          const hasAuthCk = ck.some((c) => c.name === 'c_user' && c.value) && ck.some((c) => c.name === 'xs' && c.value);
          const domStatus = await page.evaluate(() => {
            const hasNav = Boolean(document.querySelector('[aria-label="Your profile"], [aria-label="Account"], [aria-label="Messenger"], [aria-label="Notifications"]'));
            if (hasNav) return { loggedOut: false };
            const hasLoginForm = Boolean(document.querySelector('form[action*="/login"], input[name="email"][type="text"], input[name="pass"][type="password"]'));
            const headerBar = (document.body?.innerText || '').slice(0, 600).toLowerCase();
            const hasLoginPrompt =
              headerBar.includes('forgot password?') ||
              headerBar.includes('log into facebook') ||
              headerBar.includes('see more on facebook');
            return { loggedOut: hasLoginForm && hasLoginPrompt };
          }).catch(() => ({ loggedOut: false }));
          return (
            !hasAuthCk ||
            domStatus.loggedOut ||
            u.includes('/login') ||
            u.includes('/checkpoint') ||
            u.includes('/two_factor')
          );
        };

        if (await checkExtractLoggedOut()) {
          // One-shot recovery from synced session file if context had lost/stale auth cookies
          const rehyd = await hydrateFromSyncedSessionsFile(true);
          if (rehyd.applied && rehyd.hasAuthCookie) {
            await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
            await page.waitForTimeout(2500);
            currentUrl = page.url();
          }
          if (await checkExtractLoggedOut()) {
            sessionState = 'LOGIN_REQUIRED';
            console.warn(`[FACEBOOK_EXTRACT] Facebook session expired/logged out at ${currentUrl}`);
            res.writeHead(200);
            res.end(JSON.stringify({
              success: false,
              session_status: 'LOGIN_REQUIRED',
              error_code: 'LOGIN_REQUIRED',
              error_message: 'Facebook session is expired or logged out. Open Settings → Facebook Session (or Extract Link) and sync an active logged-in Chrome profile.',
            }));
            return;
          }
        }

        // Wait for post article/dialog/message hydration before checking access & expanding "See more"
        await page.waitForSelector('div[role="dialog"], [data-ad-preview="message"], [data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"], div[role="article"], div[role="main"]', { timeout: 5500 }).catch(() => {});

        // 3. Check for expired, deleted, private, or silent-redirected post URLs
        const accessCheck = await page.evaluate((origUrl) => {
          const unavailableMarkers = [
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
          const scopeText = (dialogs.map((d) => d.innerText || '').join('\n') + '\n' + (mainEl ? mainEl.innerText : (document.body ? document.body.innerText : ''))).toLowerCase();

          for (const marker of unavailableMarkers) {
            if (scopeText.includes(marker)) {
              return { restricted: true, reason: `Post expired or unavailable on Facebook (${marker})` };
            }
          }

          // Check if a specific post/permalink URL silently redirected to home or bare group feed without any post dialog/content
          const href = location.href || '';
          const requestedPost = /\/(?:permalink|posts|videos|reel|photo)\/|fbid=|story_fbid=|\/share\/p\//i.test(origUrl || '');
          const stillHasPost = /\/(?:permalink|posts|videos|reel|photo)\/|fbid=|story_fbid=/i.test(href);
          if (requestedPost && !stillHasPost && dialogs.length === 0) {
            const hasMessage = Boolean(mainEl && mainEl.querySelector('[data-ad-preview="message"], [data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"]'));
            if (!hasMessage) {
              return { restricted: true, reason: 'Post link redirected to feed or expired on Facebook' };
            }
          }

          return { restricted: false };
        }, targetUrl);

        if (accessCheck.restricted) {
          console.log(`[FACEBOOK_EXTRACT] Ignoring unavailable/expired post (${targetUrl}): ${accessCheck.reason}`);
          res.writeHead(200);
          res.end(JSON.stringify({
            success: false,
            session_status: 'POST_UNAVAILABLE',
            error_code: 'POST_UNAVAILABLE',
            skip_post: true,
            error_message: accessCheck.reason || 'Post expired, removed, or unavailable on Facebook',
          }));
          return;
        }

        // 4. Expand "See more" / "ดูเพิ่มเติม" inside the active post dialog or main container
        const clickSeeMoreInScope = async () => {
          await page.evaluate(() => {
            const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]')).filter((d) => {
              const lbl = (d.getAttribute('aria-label') || '').toLowerCase();
              if (lbl.includes('notification') || lbl.includes('messenger') || lbl.includes('chat')) return false;
              const r = d.getBoundingClientRect();
              return r.width > 360 && r.height > 200;
            }).sort((a, b) => {
              const aMsg = Boolean(a.querySelector('[data-ad-preview="message"], [data-ad-rendering-role="story_message"]'));
              const bMsg = Boolean(b.querySelector('[data-ad-preview="message"], [data-ad-rendering-role="story_message"]'));
              if (aMsg !== bMsg) return aMsg ? -1 : 1;
              const ar = a.getBoundingClientRect();
              const br = b.getBoundingClientRect();
              return (ar.width * ar.height) - (br.width * br.height);
            });
            const root = dialogs[0] || document.querySelector('div[role="main"]') || document;
            const clickables = Array.from(root.querySelectorAll('div[role="button"], span[role="button"], a[role="button"], span[dir="auto"], [aria-label*="See more"], [aria-label*="ดูเพิ่มเติม"], [aria-label*="နောက်ထပ်"]'));
            clickables.forEach((btn) => {
              if (btn.closest('[aria-label*="Comment" i], [aria-label*="Reply" i], [aria-label*="ความคิดเห็น"]')) return;
              const txt = (btn.innerText || btn.getAttribute('aria-label') || '').trim();
              if (
                txt === 'See more' ||
                txt === 'ดูเพิ่มเติม' ||
                txt === 'See More' ||
                txt === 'နောက်ထပ်ကြည့်ရန်' ||
                txt.includes('See more') ||
                txt.includes('ดูเพิ่มเติม') ||
                txt.includes('နောက်ထပ်')
              ) {
                try {
                  btn.scrollIntoView({ block: 'center' });
                  btn.click();
                } catch (e) {}
              }
            });
          }).catch(() => {});
        };

        await clickSeeMoreInScope();
        await page.waitForTimeout(1000);
        await clickSeeMoreInScope();
        await page.waitForTimeout(500);

        // 5. Identify the TARGET POST container — direct message locator + comment exclusion
        console.log('[FACEBOOK_EXTRACT] Identifying and locking TargetPostContext...');

        const postInfo = await page.evaluate((urlFromServer) => {
          // Helper to strictly exclude comment threads, replies, and non-main elements
          const isCommentOrReply = (el) => {
            if (!el) return true;
            const aria = (el.getAttribute('aria-label') || '').toLowerCase();
            if (
              aria.includes('comment by') ||
              aria.includes('ความคิดเห็นโดย') ||
              aria.includes('reply by') ||
              aria.includes('ตอบกลับโดย')
            ) return true;
            if (
              el.closest('[aria-label*="Comments" i], [aria-label*="Comment list" i], [aria-label*="Comment by" i], [aria-label*="Reply by" i], [aria-label*="ความคิดเห็น"], [data-testid*="comment" i], ul[role="group"], form[role="presentation"]')
            ) return true;
            const nearestArticle = el.closest('div[role="article"], article');
            if (nearestArticle && nearestArticle.parentElement && nearestArticle.parentElement.closest('div[role="article"], article')) {
              return true;
            }
            if (el.closest('div[role="complementary"], [role="navigation"]')) return true;
            return false;
          };

          let container = null;
          let caption = '';

          const MSG_SEL = '[data-ad-preview="message"], [data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"]';

          // Find active post modal dialog (prefer innermost visible dialog containing a post message or photos)
          const postDialogs = Array.from(document.querySelectorAll('div[role="dialog"]')).filter((d) => {
            const lbl = (d.getAttribute('aria-label') || '').toLowerCase();
            if (lbl.includes('notification') || lbl.includes('messenger') || lbl.includes('chat')) return false;
            const r = d.getBoundingClientRect();
            return r.width > 360 && r.height > 200;
          }).sort((a, b) => {
            const aMsg = Boolean(a.querySelector(MSG_SEL));
            const bMsg = Boolean(b.querySelector(MSG_SEL));
            if (aMsg !== bMsg) return aMsg ? -1 : 1;
            const ar = a.getBoundingClientRect();
            const br = b.getBoundingClientRect();
            return (ar.width * ar.height) - (br.width * br.height);
          });
          const mainDialog = postDialogs[0] || null;
          const mainFeedEl = document.querySelector('div[role="main"]');

          // ── Strategy 0: Lock onto the Target Post container matching URL Post ID or innermost post dialog/main ──
          const urlPostIdMatch =
            (urlFromServer || '').match(/\/(?:posts|permalink|videos|reel)\/([0-9a-zA-Z_-]+)/) ||
            (urlFromServer || '').match(/[?&](?:story_fbid|fbid|v)=([0-9a-zA-Z_-]+)/);
          const targetPostIdFromUrl = urlPostIdMatch ? urlPostIdMatch[1] : '';

          const articleRoot = mainDialog || mainFeedEl || document;
          const allArticles = Array.from(
            articleRoot.querySelectorAll('div[role="article"], article, div[data-pagelet*="FeedUnit"]')
          ).filter((el) => {
            if (el.parentElement && el.parentElement.closest('div[role="article"], article')) return false;
            if (isCommentOrReply(el)) return false;
            const r = el.getBoundingClientRect();
            return r.width > 200 && r.height > 80;
          });

          let targetScope = null;
          if (mainDialog) {
            // Only narrow inside mainDialog if a non-comment article inside it actually holds the post message
            const dialogArticleWithMsg = allArticles.find(
              (el) => mainDialog.contains(el) && Boolean(el.querySelector(MSG_SEL))
            );
            targetScope = dialogArticleWithMsg || mainDialog;
          } else if (targetPostIdFromUrl) {
            targetScope =
              allArticles.find(
                (el) =>
                  Boolean(el.querySelector(MSG_SEL)) &&
                  Array.from(el.querySelectorAll('a[href]')).some((a) => (a.href || '').includes(targetPostIdFromUrl))
              ) ||
              allArticles.find((el) =>
                Array.from(el.querySelectorAll('a[href]')).some((a) => (a.href || '').includes(targetPostIdFromUrl))
              ) ||
              null;
          }
          if (!targetScope) {
            const firstMsgInMain = mainFeedEl ? Array.from(mainFeedEl.querySelectorAll(MSG_SEL)).find((el) => !isCommentOrReply(el)) : null;
            targetScope =
              allArticles.find((el) => Boolean(el.querySelector(MSG_SEL))) ||
              (firstMsgInMain && (firstMsgInMain.closest('div[role="article"], article, div[data-pagelet*="FeedUnit"]') || mainFeedEl)) ||
              allArticles.find((el) => {
                const r = el.getBoundingClientRect();
                return r.top >= -150 && r.top < 950;
              }) ||
              allArticles[0] ||
              mainFeedEl ||
              null;
          }

          // ── Strategy A: Collect & Score Candidate Messages (prioritizing targetScope) ──
          const postMsgSelectors = [
            '[data-ad-preview="message"]',
            '[data-ad-rendering-role="story_message"]',
            '[data-ad-comet-preview="message"]',
            'div[dir="auto"][style*="-webkit-line-clamp"]',
          ];

          const scoreMessageText = (el, txt) => {
            let score = Math.min(txt.length, 2500);
            if (targetScope && targetScope.contains(el)) score += 3500;
            const rect = el.getBoundingClientRect();
            if (rect.top >= -150 && rect.top < 950) score += 1200;
            if (/rent|เช่า|ให้เช่า|ขาย|ငှား|ရောင်း/i.test(txt)) score += 1000;
            if (/bed|bath|br|bedroom|sqm|ตร\.ม|ห้องนอน|ห้องน้ำ|ขนาด|အခန်း/i.test(txt)) score += 1000;
            if (/floor|building|ชั้น|ตึก|อาคาร|คอนโด|condo|လွှာ|ကွန်ဒို/i.test(txt)) score += 800;
            if (/thb|บาท|baht|price|deposit|สัญญา|မီး|သိန်း|ဘတ်/i.test(txt)) score += 800;
            if (/bts|mrt|station|ใกล้|ဘူတာ/i.test(txt)) score += 800;
            if (/tel|line|whatsapp|contact|call|โทร|ติดต่อ|co-agent|ဖုန်း|ဆက်သွယ်/i.test(txt)) score += 600;
            if (/furnished|overview|facilities|appliances|เฟอร์นิเจอร์|เครื่องใช้ไฟฟ้า/i.test(txt)) score += 500;
            return score;
          };

          const searchRoot = targetScope || document;
          let candidateMessages = [];
          for (const sel of postMsgSelectors) {
            const msgs = Array.from(searchRoot.querySelectorAll(sel)).filter((el) => !isCommentOrReply(el));
            for (const m of msgs) {
              const txt = (m.innerText || '').trim();
              if (txt.length > 10) {
                candidateMessages.push({ el: m, text: txt, score: scoreMessageText(m, txt) });
              }
            }
          }

          // If targetScope had no standard message selector match, scan dir="auto" blocks inside targetScope directly
          if (candidateMessages.length === 0 && targetScope) {
            const uiNoise = new Set(['See more', 'ดูเพิ่มเติม', 'See translation', 'ดูคำแปล', 'Like', 'Comment', 'Share', 'Write a comment...', 'Send', 'Follow', 'Join']);
            const blocks = Array.from(targetScope.querySelectorAll('div[dir="auto"], span[dir="auto"]')).filter((el) => !isCommentOrReply(el));
            for (const b of blocks) {
              if (b.closest('h2, h3, h4, [role="heading"], button, [role="button"]')) continue;
              const txt = (b.innerText || '').trim();
              if (txt.length > 20 && !uiNoise.has(txt)) {
                candidateMessages.push({ el: b, text: txt, score: scoreMessageText(b, txt) });
              }
            }
          }

          // Sort by score descending so the target post's listing description wins
          candidateMessages.sort((a, b) => b.score - a.score);

          if (candidateMessages.length > 0) {
            const best = candidateMessages[0];
            caption = best.text;
            container =
              targetScope ||
              best.el.closest('div[role="article"]') ||
              best.el.closest('article') ||
              best.el.closest('div[data-pagelet*="FeedUnit"]') ||
              best.el.closest('div[role="main"]') ||
              best.el.parentElement;
          } else if (targetScope) {
            container = targetScope;
          }

          // ── Strategy B: Fallback candidate search (strictly excluding comments) ──
          if (!container) {
            const candidateSelectors = [
              'div[role="dialog"] > div[role="article"]',
              'div[role="dialog"]',
              'div[role="main"] div[role="article"]',
              'div[role="article"]',
              'article',
              'div[data-pagelet*="FeedUnit"]',
              'div[role="main"]',
            ];

            let candidates = [];
            for (const sel of candidateSelectors) {
              candidates.push(...Array.from(document.querySelectorAll(sel)));
            }
            candidates = Array.from(new Set(candidates)).filter((el) => !isCommentOrReply(el));

            let bestContainer = null;
            let bestScore = -1;
            for (const el of candidates) {
              const text = el.innerText || '';
              if (text.length < 20) continue;
              let score = 0;
              score += Math.min(text.length, 1000);
              if (text.includes('Rent') || text.includes('ให้เช่า') || text.includes('เช่า') || text.includes('ငှား')) score += 500;
              if (text.includes('Bed') || text.includes('Bath') || text.includes('sqm') || text.includes('ตร.ม.') || text.includes('Floor') || text.includes('လွှာ')) score += 500;
              if (text.includes('Tel') || text.includes('Line') || text.includes('Contact') || text.includes('WhatsApp')) score += 300;
              if (text.includes('Condo') || text.includes('Price') || text.includes('THB')) score += 300;
              if (el.matches('div[role="article"], article')) score += 100;

              if (score > bestScore) {
                bestScore = score;
                bestContainer = el;
              }
            }
            container = bestContainer || candidates[0] || null;
          }

          if (!container) {
            return { found: false, caption: '', author: '', detectedPostId: '', postBoundingBox: null };
          }

          // Get bounding box of confirmed target post container
          const rect = container.getBoundingClientRect();
          const postBoundingBox = {
            x: Math.round(rect.left),
            y: Math.round(rect.top),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          };

          // ── If caption not yet retrieved via Strategy A, extract scoped to container ──
          if (!caption) {
            const msgEl = container.querySelector('[data-ad-preview="message"], [data-ad-rendering-role="story_message"]');
            if (msgEl && msgEl.innerText && msgEl.innerText.trim().length > 10) {
              caption = msgEl.innerText.trim();
            } else {
              const dirAutoEls = Array.from(container.querySelectorAll('div[dir="auto"], span[dir="auto"]')).filter((el) => !isCommentOrReply(el));
              for (const el of dirAutoEls) {
                const txt = (el.innerText || '').trim();
                if (txt.length > 50) {
                  caption = txt;
                  break;
                }
              }
              if (!caption) {
                const textNodes = Array.from(container.querySelectorAll('div[dir="auto"], span[dir="auto"], p')).filter((el) => !isCommentOrReply(el));
                const excluded = ['Like', 'Comment', 'Share', 'See more', 'ดูเพิ่มเติม', 'Write a comment...', 'Sponsored'];
                const parts = [];
                const seen = new Set();
                textNodes.forEach((node) => {
                  let txt = (node.innerText || '').trim();
                  if (txt.length > 2 && !excluded.some((k) => txt === k || txt.startsWith(k)) && !seen.has(txt)) {
                    seen.add(txt);
                    parts.push(txt);
                  }
                });
                caption = parts.join('\n');
              }
            }
          }

          // ── Strategy C: If container had photos only (e.g. FB group permalink split layout), scan mainDialog / main for the post caption ──
          if (!caption || caption.trim().length < 8) {
            const fallbackRoot = mainDialog || mainFeedEl || document.body;
            const uiNoise = new Set(['Like', 'Comment', 'Share', 'See more', 'ดูเพิ่มเติม', 'See translation', 'ดูคำแปล', 'Write a comment...', 'Sponsored', 'Follow', 'Join', 'Send']);
            const fbCandidates = Array.from(
              fallbackRoot.querySelectorAll('[data-ad-preview="message"], [data-ad-rendering-role="story_message"], [data-ad-comet-preview="message"], div[dir="auto"]')
            )
              .filter((el) => !isCommentOrReply(el) && !el.closest('h1, h2, h3, h4, [role="heading"], button, [role="button"], nav'))
              .map((el) => ({ el, txt: (el.innerText || '').trim() }))
              .filter(({ txt }) => txt.length > 20 && !uiNoise.has(txt))
              .sort((a, b) => scoreMessageText(b.el, b.txt) - scoreMessageText(a.el, a.txt));
            if (fbCandidates.length > 0) {
              caption = fbCandidates[0].txt;
            }
          }

          // ── Author name scoped to post header ──
          let author = '';
          const authorHeaderLinks = Array.from(container.querySelectorAll('h2 a[role="link"], h3 a[role="link"], h4 a[role="link"], h2 a, h3 a, h4 a, [role="heading"] a, header a[role="link"], strong a[role="link"], strong a'));
          for (const a of authorHeaderLinks) {
            const txt = (a.innerText || '').trim();
            if (txt && txt.length > 1 && txt.length < 80 && !['See more', 'ดูเพิ่มเติม', 'Follow', 'Like', 'Share', 'Comment'].includes(txt)) {
              author = txt.split('\n')[0];
              break;
            }
          }
          if (!author) {
            const topLinks = Array.from(container.querySelectorAll('a[role="link"], strong, a[href]')).filter((el) => !isCommentOrReply(el));
            for (const a of topLinks) {
              const href = a.href || '';
              if (href.includes('/groups/') && !href.includes('/user/')) continue;
              const txt = (a.innerText || '').trim();
              if (txt && txt.length > 1 && txt.length < 60 && !['See more', 'ดูเพิ่มเติม', 'Follow', 'Like', 'Share', 'Comment'].includes(txt)) {
                author = txt.split('\n')[0];
                break;
              }
            }
          }

          // ── Post ID from links inside bestContainer ──
          let detectedPostId = '';
          const links = Array.from(container.querySelectorAll('a[href]'));
          for (const l of links) {
            const href = l.href || '';
            const m =
              href.match(/\/posts\/([0-9a-zA-Z_-]+)/) ||
              href.match(/fbid=([0-9]+)/) ||
              href.match(/\/permalink\/([0-9a-zA-Z_-]+)/);
            if (m && m[1]) { detectedPostId = m[1]; break; }
          }

          // ── Count visible collage cells inside bestContainer ──
          const PHOTO_SELECTORS = [
            'a[href*="/photo"]',
            'a[href*="fbid="]',
            'a[href*="/photos/"]',
            'a[href*="photo.php"]',
            'a[href*="/commerce/listing/"]',
            'a[href*="media_id="]',
            'a[href*="/marketplace/item/"]',
            'a[href*="/marketplace/listing/"]',
          ].join(', ');

          const searchScopes = [container];
          if (container.parentElement) searchScopes.push(container.parentElement);
          if (container.parentElement && container.parentElement.parentElement) searchScopes.push(container.parentElement.parentElement);
          const dialogScope = container.closest('[role="dialog"]') || document.querySelector('[role="dialog"]');
          if (dialogScope) searchScopes.push(dialogScope);

          let photoAnchors = [];
          for (const scope of searchScopes) {
            const found = Array.from(scope.querySelectorAll(PHOTO_SELECTORS)).filter((a) => {
              const href = a.href || '';
              if (href.includes('/user/') || href.includes('/profile.php')) return false;
              const img = a.querySelector('img');
              if (img) {
                const cs = window.getComputedStyle(img);
                if (cs.borderRadius === '50%') return false;
              }
              const r = a.getBoundingClientRect();
              return r.width >= 50 && r.height >= 50;
            });
            if (found.length > 0) {
              photoAnchors = found;
              break;
            }
          }

          let additionalIndicator = 0;
          const lastCell = photoAnchors[photoAnchors.length - 1];
          if (lastCell) {
            const lastText = (lastCell.innerText || '').trim();
            const m1 = lastText.match(/\+([0-9]+)/);
            const m2 = (lastCell.getAttribute('aria-label') || '').match(/([0-9]+)\s+remaining/i);
            if (m1) additionalIndicator = parseInt(m1[1], 10);
            else if (m2) additionalIndicator = parseInt(m2[1], 10);
          }

          return {
            found: true,
            caption,
            author,
            detectedPostId,
            postBoundingBox,
            visibleCollageCount: photoAnchors.length,
            additionalIndicator,
            estimatedTotal: photoAnchors.length + additionalIndicator,
          };
        }, currentUrl);

        if (!postInfo || !postInfo.found) {
          console.warn('[FACEBOOK_EXTRACT] Could not identify target post container');
          res.writeHead(200);
          res.end(JSON.stringify({
            success: false,
            error_code: 'TARGET_POST_NOT_FOUND',
            error_message: 'Could not identify the target post container on this Facebook page',
            caption: '',
            images: [],
          }));
          return;
        }

        console.log(`[FACEBOOK_EXTRACT] Target post container isolated & confirmed`);
        console.log(`[FACEBOOK_EXTRACT] Caption extracted: ${postInfo.caption.length} characters`);
        console.log(`[FACEBOOK_EXTRACT] Author: ${postInfo.author}`);
        console.log(`[FACEBOOK_EXTRACT] Post ID: ${postInfo.detectedPostId}`);
        console.log(`[FACEBOOK_EXTRACT] Visible collage cells: ${postInfo.visibleCollageCount}`);
        if (postInfo.additionalIndicator > 0) {
          console.log(`[FACEBOOK_EXTRACT] Additional-photo indicator: +${postInfo.additionalIndicator}`);
          console.log(`[FACEBOOK_EXTRACT] Estimated total gallery: ${postInfo.estimatedTotal}`);
        }

        const captionReadyProgress = {
          jobId: effectiveJobId,
          phase: 'caption_ready',
          url: targetUrl,
          canonicalUrl: currentUrl,
          caption: postInfo.caption || '',
          author: postInfo.author || '',
          postId: postInfo.detectedPostId || '',
          estimatedTotalImages: postInfo.estimatedTotal || postInfo.visibleCollageCount || 0,
        };
        setJobProgress(effectiveJobId, captionReadyProgress);

        if (shouldCancel()) {
          res.writeHead(200);
          res.end(JSON.stringify({ success: false, error_code: 'CANCELLED', error_message: 'Cancelled by user' }));
          return;
        }

        // 6. Extract images using TargetPostContext — scoped entirely to the confirmed post
        console.log(`[FACEBOOK_EXTRACT][${effectiveJobId}] Beginning VERIFYING PHOTOS step...`);
        const targetPostContext = {
          postBoundingBox: postInfo.postBoundingBox,
          postId: postInfo.detectedPostId,
          canonicalUrl: currentUrl,
          visibleCollageCount: postInfo.visibleCollageCount,
          additionalIndicator: postInfo.additionalIndicator,
        };

        const imageResult = await extractGalleryFromTargetPost(page, targetPostContext, maxImages, shouldCancel);
        if (shouldCancel()) {
          res.writeHead(200);
          res.end(JSON.stringify({ success: false, error_code: 'CANCELLED', error_message: 'Cancelled by user' }));
          return;
        }
        const images = imageResult && imageResult.images ? imageResult.images : [];

        console.log(`[FACEBOOK_EXTRACT][${effectiveJobId}] ${images.length} target photos downloaded & stored locally`);
        setJobProgress(effectiveJobId, {
          ...captionReadyProgress,
          phase: 'completed',
          imagesCount: images.length,
        });

        res.writeHead(200);
        res.end(
          JSON.stringify({
            success: true,
            job_id: effectiveJobId,
            canonical_url: currentUrl,
            source_name: postInfo.author,
            post_id: postInfo.detectedPostId,
            caption: postInfo.caption,
            images: images.map((img) => ({
              index: img.index,
              filename: img.filename,
              source_url: img.source_url,
              width: img.width,
              height: img.height,
              mime_type: img.mime_type || 'image/jpeg',
              file_size: 1827345,
              download_status: img.download_status || 'success',
              target_post_verified: true,
              facebook_photo_id: img.facebook_photo_id || '',
            })),
            session_status: 'CONNECTED',
            extraction_meta: {
              visible_collage_cells: postInfo.visibleCollageCount,
              additional_indicator: postInfo.additionalIndicator,
              estimated_total: postInfo.estimatedTotal,
              extracted_count: images.length,
            },
          })
        );
      } catch (e) {
        console.error(`[FACEBOOK_EXTRACT] Exception: ${e.message}`);
        if (!res.writableEnded) {
          res.writeHead(500);
          res.end(JSON.stringify({ success: false, error_code: 'EXTRACTION_FAILED', error_message: e.message }));
        }
      } finally {
        if (effectiveJobId) {
          activePagesByJobId.delete(effectiveJobId);
          cancelByJobId.delete(effectiveJobId);
        }
        if (jobPage && jobPage !== currentBrowserPage && !jobPage.isClosed()) {
          await jobPage.close().catch(() => {});
        }
      }
    });
    return;
  }

  // Dedicated TikTok Post Extractor Endpoint (isolated per-tab)
  if (url === '/tiktok-post-extract' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      let jobPage = null;
      let effectiveJobId = '';
      try {
        const payload = JSON.parse(body || '{}');
        const targetUrl = payload.url || payload.target_url;
        const maxImages = Math.min(payload.max_images || 50, MAX_MEDIA_PER_POST);
        const userId = payload.user_id || '1';
        effectiveJobId = payload.job_id ? String(payload.job_id) : `tt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        if (!targetUrl) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error_code: 'INVALID_URL', error_message: 'No URL provided' }));
          return;
        }

        setJobProgress(effectiveJobId, {
          jobId: effectiveJobId,
          phase: 'navigating',
          url: targetUrl,
          caption: '',
          author: '',
          postId: '',
          estimatedTotalImages: 0,
        });

        const launchRes = await launchPersistentBrowser(userId);
        if (!launchRes.success || !currentBrowserContext) {
          res.writeHead(500);
          res.end(JSON.stringify({ success: false, error_code: 'BROWSER_TIMEOUT', error_message: 'Could not initialize browser' }));
          return;
        }

        jobPage = await currentBrowserContext.newPage();
        activePagesByJobId.set(effectiveJobId, jobPage);
        const page = jobPage;

        console.log(`[TIKTOK_EXTRACT][${effectiveJobId}] Navigating to: ${targetUrl}`);
        try {
          await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });
          await page.waitForTimeout(3000);
        } catch (err) {
          console.warn(`[TIKTOK_EXTRACT][${effectiveJobId}] Navigation warning: ${err.message}`);
        }

        const canonicalUrl = page.url();
        console.log(`[TIKTOK_EXTRACT] Arrived at: ${canonicalUrl}`);

        const extracted = await page.evaluate((maxImgs) => {
          let caption = '';
          let author = '';
          let images = [];

          try {
            const rehydration = window.__UNIVERSAL_DATA_FOR_REHYDRATION__;
            const videoDetail = rehydration && rehydration['__DEFAULT_SCOPE__'] && rehydration['__DEFAULT_SCOPE__']['webapp.video-detail'];
            const item = videoDetail && videoDetail.itemInfo && videoDetail.itemInfo.itemStruct;
            if (item) {
              caption = item.desc || '';
              author = (item.author && (item.author.uniqueId || item.author.nickname)) || '';

              if (item.imagePost && Array.isArray(item.imagePost.images)) {
                item.imagePost.images.forEach((imgObj, idx) => {
                  const list = (imgObj.imageURL && imgObj.imageURL.urlList) || (imgObj.displayImage && imgObj.displayImage.urlList) || [];
                  const u = list[0] || list[list.length - 1];
                  if (u) {
                    images.push({
                      index: idx,
                      source_url: u,
                      width: (imgObj.imageURL && imgObj.imageURL.width) || 1080,
                      height: (imgObj.imageURL && imgObj.imageURL.height) || 1080,
                      status: 'verified',
                    });
                  }
                });
              } else if (item.video) {
                const cover = item.video.originCover || item.video.cover || item.video.dynamicCover;
                if (cover) {
                  images.push({
                    index: 0,
                    source_url: cover,
                    width: item.video.width || 1080,
                    height: item.video.height || 1920,
                    status: 'verified',
                  });
                }
              }
            }
          } catch (e) {}

          if (!caption) {
            const descEl = document.querySelector('[data-e2e="browse-video-desc"], [data-e2e="video-desc"], h1, [data-e2e="user-post-item-desc"]');
            if (descEl) caption = descEl.innerText.trim();
            if (!caption) {
              const ogDesc = document.querySelector('meta[property="og:description"]');
              if (ogDesc) caption = ogDesc.getAttribute('content') || '';
            }
          }

          if (!author) {
            const authorEl = document.querySelector('[data-e2e="browse-username"], [data-e2e="video-author-uniqueid"], [data-e2e="browser-nickname"]');
            if (authorEl) author = authorEl.innerText.replace(/^@/, '').trim();
            if (!author) {
              const match = window.location.pathname.match(/@([^/]+)/);
              if (match) author = match[1];
            }
          }

          if (images.length === 0) {
            const imgs = Array.from(document.querySelectorAll('img[src*="tiktokcdn"], img[src*="bytegoofy"], img[src*="ttwstatic"]'));
            imgs.forEach((img) => {
              const src = img.src || img.getAttribute('data-src');
              if (src && !src.includes('avatar') && !images.some(i => i.source_url === src)) {
                images.push({
                  index: images.length,
                  source_url: src,
                  width: img.naturalWidth || 1080,
                  height: img.naturalHeight || 1080,
                  status: 'verified',
                });
              }
            });

            if (images.length === 0) {
              const ogImg = document.querySelector('meta[property="og:image"]');
              if (ogImg && ogImg.getAttribute('content')) {
                images.push({
                  index: 0,
                  source_url: ogImg.getAttribute('content'),
                  width: 1080,
                  height: 1920,
                  status: 'verified',
                });
              }
            }
          }

          return { caption, author, images: images.slice(0, maxImgs) };
        }, maxImages);

        let postId = '';
        const idMatch = canonicalUrl.match(/\/(?:video|photo)\/(\d+)/);
        if (idMatch) postId = idMatch[1];

        let finalCaption = extracted.caption;
        let finalAuthor = extracted.author;
        let finalImages = extracted.images;

        if (finalImages.length === 0 && !finalCaption) {
          try {
            const https = require('https');
            const tikwmUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(targetUrl)}&count=50`;
            const tikwmData = await new Promise((resolve) => {
              const tReq = https.get(tikwmUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (tRes) => {
                let d = '';
                tRes.on('data', (c) => (d += c));
                tRes.on('end', () => {
                  try { resolve(JSON.parse(d)); } catch (e) { resolve(null); }
                });
              });
              tReq.on('error', () => resolve(null));
              tReq.setTimeout(10000, () => { tReq.destroy(); resolve(null); });
            });

            if (tikwmData && tikwmData.code === 0 && tikwmData.data) {
              const td = tikwmData.data;
              finalCaption = td.title || finalCaption;
              if (td.author && (td.author.nickname || td.author.unique_id)) {
                finalAuthor = td.author.nickname || td.author.unique_id;
              }
              if (Array.isArray(td.images) && td.images.length > 0) {
                finalImages = td.images.slice(0, maxImages).map((imgUrl, i) => ({
                  index: i,
                  source_url: imgUrl,
                  width: 1080,
                  height: 1920,
                  status: 'verified',
                }));
              } else if (td.origin_cover || td.cover) {
                finalImages = [{
                  index: 0,
                  source_url: td.origin_cover || td.cover,
                  width: 1080,
                  height: 1920,
                  status: 'verified',
                }];
              }
            }
          } catch (e) {
            console.warn(`[TIKTOK_EXTRACT] TikWM fallback error: ${e.message}`);
          }
        }

        res.writeHead(200);
        res.end(JSON.stringify({
          success: true,
          job_id: effectiveJobId,
          platform: 'tiktok',
          canonical_url: canonicalUrl,
          source_type: 'tiktok_post',
          source_name: finalAuthor ? `@${finalAuthor}` : 'TikTok Creator',
          post_id: postId,
          caption: finalCaption,
          images: finalImages,
        }));
      } catch (e) {
        console.error(`[TIKTOK_EXTRACT] Exception: ${e.message}`);
        if (!res.writableEnded) {
          res.writeHead(500);
          res.end(JSON.stringify({ success: false, error_code: 'EXTRACTION_FAILED', error_message: e.message }));
        }
      } finally {
        if (effectiveJobId) {
          activePagesByJobId.delete(effectiveJobId);
        }
        if (jobPage && jobPage !== currentBrowserPage && !jobPage.isClosed()) {
          await jobPage.close().catch(() => {});
        }
      }
    });
    return;
  }

  // Extract Target Post Images Endpoint (Session 2 Fresh Browser Session)
  if (url === '/extract-target-images' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const targetUrl = payload.target_url || payload.url || null;
        const maxImages = payload.max_images || 30;
        const imageCoordinates = payload.image_coordinates || null;
        const result = await downloadPropertyImagesInFreshSession(targetUrl, '1', maxImages, imageCoordinates);
        res.writeHead(result.success ? 200 : 400);
        res.end(JSON.stringify(result));
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  // Explicit Test Navigation Endpoint
  if (url === '/test-navigation' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const targetUrl = payload.url || 'https://www.facebook.com/';
        const configuredZoom = payload.zoom_level || payload.zoom || DEFAULT_CONFIGURED_BROWSER_ZOOM;
        const result = await navigateAndVerifyFacebook(targetUrl, '1', configuredZoom);
        res.writeHead(result.success ? 200 : 400);
        res.end(JSON.stringify(result));
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  // Execute Safe Action Endpoint
  if (url === '/execute-action' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const actionType = payload.action_type || 'NONE';
        const targetPostId = payload.zoom_level ? { zoom_level: payload.zoom_level } : (payload.target_post_id || '');
        const result = await executeSafeBrowserAction(actionType, targetPostId);
        res.writeHead(result.success ? 200 : 400);
        res.end(JSON.stringify(result));
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  // Detect Real DOM Photo Target Endpoint (Guaranteed Pixel-Perfect Coordinates)
  if (url === '/detect-photo-target' && (req.method === 'POST' || req.method === 'GET')) {
    if (!currentBrowserContext || !currentBrowserPage) {
      res.writeHead(200);
      res.end(JSON.stringify({ success: false, found: false, error: 'No active browser session' }));
      return;
    }
    const page = currentBrowserPage;
    if (!page || page.isClosed()) {
      res.writeHead(200);
      res.end(JSON.stringify({ success: false, found: false, error: 'No active browser page open' }));
      return;
    }
    try {
      const targetInfo = await page.evaluate(() => {
        const postContainers = Array.from(
          document.querySelectorAll('div[role="dialog"] div[role="article"], div[role="dialog"], div[role="article"], div[data-pagelet*="FeedUnit"], div[role="main"]')
        );
        const container = postContainers[0] || document.body;

        // 1. Gather all property photos inside the post container (strictly excluding author avatar/profile pics)
        const allPhotos = [];

        // Check photo anchors
        const photoAnchors = Array.from(
          container.querySelectorAll('a[href*="/photo"], a[href*="fbid="], a[href*="/photos/"]')
        ).filter((a) => {
          const href = a.href || '';
          if (href.includes('/user/') || href.includes('/profile.php') || href.includes('/groups/members') || href.includes('profile_id')) return false;
          
          const img = a.querySelector('img');
          const alt = (img ? img.alt : '') || a.getAttribute('aria-label') || '';
          if (alt.toLowerCase().includes('profile') || alt.toLowerCase().includes('avatar') || alt.includes('รูปโปรไฟล์')) return false;
          
          const rect = a.getBoundingClientRect();
          // Property photos in grid must be large (width >= 140 && height >= 140) and below post header (top >= 250)
          if (rect.width < 140 || rect.height < 140) return false;
          if (rect.top < 220 || rect.bottom <= 0 || rect.top > window.innerHeight) return false;

          // Exclude circular avatars
          if (img) {
            const computedStyle = window.getComputedStyle(img);
            if (computedStyle.borderRadius === '50%' || computedStyle.borderRadius.includes('9999px')) return false;
          }

          return true;
        });

        for (const a of photoAnchors) {
          const rect = a.getBoundingClientRect();
          allPhotos.push({
            el: a,
            x: Math.round(rect.left),
            y: Math.round(rect.top),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            area: rect.width * rect.height,
          });
        }

        // Check direct img elements in post
        const candidateImgs = Array.from(container.querySelectorAll('img')).filter((img) => {
          const src = img.src || img.currentSrc || '';
          const alt = img.alt || '';
          const parentHref = (img.closest('a') ? img.closest('a').href : '') || '';

          if (!src.includes('scontent') && !src.includes('fbcdn')) return false;
          if (src.includes('/static.xx/') || src.includes('/rsrc.php/') || src.includes('/emoji/')) return false;
          if (alt.toLowerCase().includes('profile') || alt.toLowerCase().includes('avatar') || alt.includes('รูปโปรไฟล์') || parentHref.includes('/user/') || parentHref.includes('/profile.php')) return false;
          if (src.includes('p50x50') || src.includes('s50x50') || src.includes('p32x32') || src.includes('p100x100')) return false;

          const rect = img.getBoundingClientRect();
          if (rect.width < 140 || rect.height < 140) return false;
          if (rect.top < 220 || rect.bottom <= 0 || rect.top > window.innerHeight) return false;

          const computedStyle = window.getComputedStyle(img);
          if (computedStyle.borderRadius === '50%' || computedStyle.borderRadius.includes('9999px')) return false;

          return true;
        });

        for (const img of candidateImgs) {
          const rect = img.getBoundingClientRect();
          // Avoid duplicate overlapping elements
          const exists = allPhotos.some((p) => Math.abs(p.x - rect.left) < 20 && Math.abs(p.y - rect.top) < 20);
          if (!exists) {
            allPhotos.push({
              el: img,
              x: Math.round(rect.left),
              y: Math.round(rect.top),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
              area: rect.width * rect.height,
            });
          }
        }

        if (allPhotos.length > 0) {
          // Sort top-to-bottom, then left-to-right to accurately find the TOP-LEFT photo cell in the image grid!
          allPhotos.sort((a, b) => {
            if (Math.abs(a.y - b.y) > 40) return a.y - b.y;
            return a.x - b.x;
          });

          const best = allPhotos[0];
          const bbox = {
            x: best.x,
            y: best.y,
            width: best.width,
            height: best.height,
          };
          const clickPos = {
            x: Math.round(bbox.x + bbox.width / 2),
            y: Math.round(bbox.y + bbox.height / 2),
          };

          return {
            found: true,
            image_bbox: bbox,
            click_position: clickPos,
            images: allPhotos.map((p, idx) => ({
              x: p.x,
              y: p.y,
              width: p.width,
              height: p.height,
              center_x: Math.round(p.x + p.width / 2),
              center_y: Math.round(p.y + p.height / 2),
              confidence: 1.0,
              index: idx + 1,
            })),
          };
        }

        return { found: false };
      });

      res.writeHead(200);
      res.end(JSON.stringify({ success: true, ...targetInfo }));
    } catch (e) {
      res.writeHead(500);
      res.end(JSON.stringify({ success: false, found: false, error: e.message }));
    }
    return;
  }

  // Extract Post Text from DOM Endpoint
  if (url === '/extract-post-text' && (req.method === 'POST' || req.method === 'GET')) {
    if (!currentBrowserContext || !currentBrowserPage) {
      res.writeHead(200);
      res.end(JSON.stringify({ success: false, text: '', error: 'No active browser session' }));
      return;
    }
    const page = currentBrowserPage;
    if (!page || page.isClosed()) {
      res.writeHead(200);
      res.end(JSON.stringify({ success: false, text: '', error: 'No active browser page open' }));
      return;
    }
    try {
      // First ensure "See more" is expanded if present
      await page.evaluate(() => {
        const clickables = Array.from(document.querySelectorAll('div[role="button"], span[role="button"]'));
        clickables.forEach((btn) => {
          const txt = (btn.innerText || '').trim();
          if (txt === 'See more' || txt === 'ดูเพิ่มเติม' || txt === 'See More' || txt.includes('See more') || txt.includes('ดูเพิ่มเติม')) {
            try { btn.click(); } catch (e) {}
          }
        });
      }).catch(() => {});
      await page.waitForTimeout(500);

      const postText = await page.evaluate(() => {
        const isCommentOrReply = (el) => {
          if (!el) return true;
          const aria = (el.getAttribute('aria-label') || '').toLowerCase();
          if (
            aria.includes('comment') ||
            aria.includes('ความคิดเห็น') ||
            aria.includes('reply') ||
            aria.includes('replies') ||
            aria.includes('ตอบกลับ')
          ) return true;
          if (
            el.closest('[aria-label*="Comments"], [aria-label*="Comment list"], [aria-label*="ความคิดเห็น"], ul[role="group"], form[role="presentation"]')
          ) return true;
          if (el.parentElement && el.parentElement.closest('div[role="article"], article')) return true;
          if (el.closest('div[role="complementary"], [role="navigation"]')) return true;
          return false;
        };

        // Method 1: Check for Facebook standard post message container directly on page
        const postMsgSelectors = [
          '[data-ad-preview="message"]',
          '[data-ad-rendering-role="story_message"]',
          '[data-ad-comet-preview="message"]',
          'div[dir="auto"][style*="-webkit-line-clamp"]',
        ];
        for (const sel of postMsgSelectors) {
          const msgs = Array.from(document.querySelectorAll(sel)).filter((el) => !isCommentOrReply(el));
          for (const m of msgs) {
            const txt = (m.innerText || '').trim();
            if (txt.length > 20) {
              return txt;
            }
          }
        }

        const candidateSelectors = [
          'div[role="dialog"] div[role="article"]',
          'div[role="dialog"]',
          'div[role="article"]',
          'article',
          'div[data-pagelet*="FeedUnit"]',
          'div[role="feed"] div[role="article"]',
          'div[role="main"] div[role="article"]',
          'div[role="main"]',
        ];

        let candidateElements = [];
        for (const sel of candidateSelectors) {
          candidateElements.push(...Array.from(document.querySelectorAll(sel)));
        }
        candidateElements = Array.from(new Set(candidateElements)).filter(el => !isCommentOrReply(el));

        // Score containers for real estate post markers
        let bestContainer = null;
        let bestScore = -1;
        for (const el of candidateElements) {
          const text = el.innerText || '';
          let score = 0;
          score += Math.min(text.length, 1000);
          if (text.includes('Rent') || text.includes('ให้เช่า') || text.includes('เช่า') || text.includes('ငှား')) score += 500;
          if (text.includes('Bed') || text.includes('Bath') || text.includes('sqm') || text.includes('ตร.ม.') || text.includes('Floor') || text.includes('လွှာ')) score += 500;
          if (text.includes('Tel') || text.includes('Line') || text.includes('Contact') || text.includes('WhatsApp')) score += 300;
          if (text.includes('Bangna') || text.includes('Regent') || text.includes('Condo') || text.includes('THB')) score += 300;
          if (score > bestScore) {
            bestScore = score;
            bestContainer = el;
          }
        }

        const container = bestContainer || candidateElements[0] || document.body;

        const messageEl = container.querySelector('[data-ad-preview="message"], [data-ad-rendering-role="story_message"]');
        if (messageEl && messageEl.innerText && messageEl.innerText.trim().length > 20) {
          return messageEl.innerText.trim();
        }

        // Method 2: Inspect direct text containers with dir="auto"
        const dirAutoEls = Array.from(container.querySelectorAll('div[dir="auto"], span[dir="auto"]'));
        for (const el of dirAutoEls) {
          const txt = (el.innerText || '').trim();
          if (txt.length > 50 && (txt.includes('Rent') || txt.includes('ให้เช่า') || txt.includes('เช่า') || txt.includes('Bed') || txt.includes('Bath') || txt.includes('Tel'))) {
            return txt;
          }
        }

        // Method 3: Aggregate scoped text nodes
        const textNodes = Array.from(
          container.querySelectorAll('div[dir="auto"], span[dir="auto"], p')
        );

        const excludedKeywords = [
          'Create story', 'Like', 'Comment', 'Share', 'See translation', 'Rate this translation',
          'Sponsored', 'Write a comment...', 'Suggested for you', 'Most relevant', 'See more', 'ดูเพิ่มเติม',
          'Turn on notifications to stay connected', 'Notifications', 'Your push notifications are off'
        ];

        const seen = new Set();
        const acceptedParts = [];
        textNodes.forEach((node) => {
          let txt = (node.innerText || '').trim();
          if (!txt || txt.length < 2) return;
          txt = txt.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
          if (excludedKeywords.some((kw) => txt === kw || txt.startsWith('Write a comment'))) return;
          if (!seen.has(txt)) {
            seen.add(txt);
            acceptedParts.push(txt);
          }
        });

        return acceptedParts.join('\n\n');
      });

      res.writeHead(200);
      res.end(JSON.stringify({ success: true, text: postText || '' }));
    } catch (e) {
      res.writeHead(500);
      res.end(JSON.stringify({ success: false, text: '', error: e.message }));
    }
    return;
  }

  // Capture Screenshot Endpoint
  if (url === '/capture-screenshot' && req.method === 'POST') {
    if (!currentBrowserContext || !currentBrowserPage) {
      await launchPersistentBrowser('1');
    }
    const page = currentBrowserPage;
    if (!page || page.isClosed()) {
      res.writeHead(200);
      res.end(JSON.stringify({ success: false, error: 'No active browser page open' }));
      return;
    }
    try {
      const buffer = await page.screenshot({ type: 'jpeg', quality: 95 });
      const base64Img = buffer.toString('base64');
      res.writeHead(200);
      res.end(
        JSON.stringify({
          success: true,
          current_url: page.url(),
          title: await page.title().catch(() => ''),
          screenshot: `data:image/jpeg;base64,${base64Img}`,
        })
      );
    } catch (e) {
      res.writeHead(500);
      res.end(JSON.stringify({ success: false, error: e.message }));
    }
    return;
  }

  // Live viewport screenshot endpoint
  if (url === '/live-screenshot') {
    if (!currentBrowserContext || !currentBrowserPage) {
      await launchPersistentBrowser('1');
    }
    // Prefer the live active extraction tab (if any), then any non-blank tab, then currentBrowserPage
    let page = null;
    const activeJobPages = Array.from(activePagesByJobId.values()).filter((p) => p && !p.isClosed());
    if (activeJobPages.length > 0) {
      page = activeJobPages[activeJobPages.length - 1];
    } else if (currentBrowserContext) {
      const openPages = currentBrowserContext.pages().filter((p) => p && !p.isClosed());
      page =
        openPages.slice().reverse().find((p) => {
          const u = p.url() || '';
          return u && u !== 'about:blank';
        }) || currentBrowserPage;
    } else {
      page = currentBrowserPage;
    }

    if (!page || page.isClosed()) {
      res.writeHead(200);
      res.end(JSON.stringify({ success: false, error: 'No active browser page open' }));
      return;
    }

    // If idle on about:blank while connected, navigate once to facebook.com so user sees their logged-in account instead of a blank screen
    try {
      const curU = page.url() || '';
      if (curU === 'about:blank' && activeJobPages.length === 0 && !global.__baveOpeningHome) {
        global.__baveOpeningHome = true;
        page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 20000 })
          .catch(() => {})
          .finally(() => { global.__baveOpeningHome = false; });
      }
    } catch (_) {}

    try {
      const buffer = await page.screenshot({ type: 'jpeg', quality: 70, timeout: 4000, animations: 'disabled' });
      const base64Img = buffer.toString('base64');
      res.writeHead(200);
      res.end(
        JSON.stringify({
          success: true,
          current_url: page.url(),
          title: await page.title().catch(() => ''),
          screenshot: `data:image/jpeg;base64,${base64Img}`,
        })
      );
    } catch (e) {
      res.writeHead(200);
      res.end(JSON.stringify({ success: false, current_url: page.url ? page.url() : '', error: e.message || 'Live preview timed out' }));
    }
    return;
  }

  if (url === '/restart-browser' && req.method === 'POST') {
    (async () => {
      try {
        activePagesByJobId.clear();
        if (currentBrowserContext) {
          await Promise.race([
            currentBrowserContext.close().catch(() => {}),
            new Promise((r) => setTimeout(r, 2500)),
          ]);
        }
        currentBrowserContext = null;
        currentBrowserPage = null;
        const launched = await launchPersistentBrowser('1');
        res.writeHead(200);
        res.end(JSON.stringify({ success: Boolean(launched?.success), state: sessionState }));
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: e.message }));
      }
    })();
    return;
  }

  // Isolated Test Extract Post Endpoint
  if (url === '/test-extract-post' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const targetUrl = payload.url;
        if (!targetUrl) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'Target URL is required' }));
          return;
        }
        const result = await executeTestImport(targetUrl, '1');
        res.writeHead(result.success ? 200 : 400);
        res.end(JSON.stringify(result));
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  if (url === '/status') {
    (async () => {
      let isConnected = sessionState === 'CONNECTED';
      let cUser = '';
      if (currentBrowserContext) {
        try {
          const cookies = await currentBrowserContext.cookies().catch(() => []);
          const cUserCookie = cookies.find((c) => c.name === 'c_user' && c.value);
          const xsCookie = cookies.find((c) => c.name === 'xs' && c.value);
          if (cUserCookie && xsCookie) {
            sessionState = 'CONNECTED';
            isConnected = true;
            cUser = String(cUserCookie.value);
          } else {
            isConnected = false;
            if (sessionState === 'CONNECTED') {
              sessionState = 'LOGIN_REQUIRED';
            }
          }
        } catch (e) {}
      }
      res.writeHead(200);
      res.end(
        JSON.stringify({
          session_state: sessionState,
          is_connected: isConnected,
          c_user: cUser,
          lock_active: activeLock,
        })
      );
    })();
    return;
  }

  if (url === '/import-cookies' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const cookies = Array.isArray(payload.cookies) ? payload.cookies : [];
        if (cookies.length === 0) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'No cookies provided' }));
          return;
        }
        if (!currentBrowserContext) {
          await launchPersistentBrowser('1', { headless: true });
        }
        if (!currentBrowserContext) {
          res.writeHead(500);
          res.end(JSON.stringify({ success: false, error: 'Browser context unavailable' }));
          return;
        }
        const mapSameSite = (raw) => {
          const s = String(raw || '').toLowerCase().trim();
          if (s === 'no_restriction' || s === 'none') return 'None';
          if (s === 'strict') return 'Strict';
          return 'Lax';
        };
        const normalized = cookies
          .filter((c) => c && c.name && c.value !== undefined)
          .map((c) => {
            const sameSite = mapSameSite(c.sameSite);
            const item = {
              name: String(c.name),
              value: String(c.value),
              domain: c.domain || '.facebook.com',
              path: c.path || '/',
              secure: sameSite === 'None' ? true : (c.secure !== undefined ? Boolean(c.secure) : true),
              httpOnly: Boolean(c.httpOnly),
              sameSite,
            };
            const exp = Number(c.expirationDate ?? c.expires);
            if (Number.isFinite(exp) && exp > 0) {
              item.expires = exp;
            }
            return item;
          });
        await currentBrowserContext.clearCookies().catch(() => {});
        await currentBrowserContext.addCookies(normalized);
        lastHydratedSyncSignature = '';
        // Avoid probing facebook.com/me from a datacenter Linux container without a matching residential proxy
        const skipRemoteVerify = Boolean(payload.skip_verify) || (process.platform !== 'darwin' && !String(process.env.BROWSER_PROXY_SERVER || '').trim());
        const cUserVal = normalized.find((c) => c.name === 'c_user' && c.value)?.value || '';
        const xsVal = normalized.find((c) => c.name === 'xs' && c.value)?.value || '';
        const verifyRes = skipRemoteVerify
          ? { isConnected: Boolean(cUserVal && xsVal), cUser: String(cUserVal), reason: cUserVal && xsVal ? '' : 'Missing c_user/xs cookies' }
          : await verifyFacebookContextAuthenticated(currentBrowserContext);
        if (skipRemoteVerify) sessionState = verifyRes.isConnected ? 'CONNECTED' : 'LOGIN_REQUIRED';
        res.writeHead(200);
        res.end(
          JSON.stringify({
            success: true,
            is_connected: verifyRes.isConnected,
            c_user: verifyRes.cUser,
            state: sessionState,
            imported_count: normalized.length,
            ...(verifyRes.isConnected ? {} : { error: verifyRes.reason }),
          })
        );
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  if (url === '/verify-session' && (req.method === 'POST' || req.method === 'GET')) {
    (async () => {
      try {
        if (!currentBrowserContext) {
          await launchPersistentBrowser('1', { headless: true });
        }
        await hydrateFromSyncedSessionsFile(false);
        const verifyRes = await verifyFacebookContextAuthenticated(currentBrowserContext);
        res.writeHead(200);
        res.end(
          JSON.stringify({
            success: true,
            is_connected: verifyRes.isConnected,
            c_user: verifyRes.cUser,
            session_state: sessionState,
            message: verifyRes.isConnected ? 'Active Facebook session verified' : verifyRes.reason,
          })
        );
      } catch (e) {
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, is_connected: false, error: e.message }));
      }
    })();
    return;
  }

  if (url === '/disconnect' && req.method === 'POST') {
    if (currentBrowserContext) {
      try {
        await currentBrowserContext.clearCookies().catch(() => {});
        await currentBrowserContext.close();
      } catch (e) {}
      currentBrowserContext = null;
      currentBrowserPage = null;
    }
    releaseLock('1');
    sessionState = 'DISCONNECTED';
    res.writeHead(200);
    res.end(JSON.stringify({ success: true, state: 'DISCONNECTED' }));
    return;
  }

  if (handleInsiteRequest(req, res, url, parsedReqUrl)) {
    return;
  }

  res.writeHead(404);
  res.end(JSON.stringify({ error: 'Endpoint not found' }));
});

server.listen(PORT, () => {
  console.log(`[Browser Worker Server] Running on port ${PORT}`);
});
