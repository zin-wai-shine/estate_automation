#!/usr/bin/env node

/**
 * BoltHavenProperty — Local macOS Browser Companion Service
 * 
 * Responsibilities:
 * 1. Safe Chrome profile discovery via ~/Library/Application Support/Google/Chrome/Local State
 * 2. Focus and launch specific Chrome profiles using macOS `open -a "Google Chrome" --args --profile-directory="..."`
 * 3. Monitor dedicated processing download directory (e.g. ~/Pictures/BoltHavenProperty/Processing or ~/Downloads)
 * 4. Image file validation (integrity, dimensions, SHA-256)
 * 5. Synchronize state with BoltHavenProperty Go API (http://localhost:8085)
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { exec, spawn, execFile, execSync } = require('child_process');

const PORT = process.env.COMPANION_PORT || 9224;
const BOLTHAVEN_API = process.env.BOLTHAVEN_API || 'http://localhost:8085';

// Default monitored directory on macOS
const defaultProcessingDir = path.join(os.homedir(), 'Pictures', 'BoltHavenProperty', 'Processing');
if (!fs.existsSync(defaultProcessingDir)) {
  try {
    fs.mkdirSync(defaultProcessingDir, { recursive: true });
  } catch (e) {}
}

// Dedicated canvas storage directory (persists even if user clears Downloads or drive)
const canvasCacheDir = path.join(defaultProcessingDir, 'canvas_cache');
if (!fs.existsSync(canvasCacheDir)) {
  try {
    fs.mkdirSync(canvasCacheDir, { recursive: true });
  } catch (e) {}
}

// Backend static upload directory for direct HTTP serving via Go backend (http://localhost:8085/storage/uploads/facebook-import/enhanced)
const backendStorageEnhancedDir = path.join(__dirname, '..', 'storage', 'uploads', 'facebook-import', 'enhanced');
if (!fs.existsSync(backendStorageEnhancedDir)) {
  try {
    fs.mkdirSync(backendStorageEnhancedDir, { recursive: true });
  } catch (e) {}
}

const CANVAS_ENHANCED_MANIFEST = path.join(defaultProcessingDir, '.canvas_enhanced_manifest.json');

function persistCanvasImage(sourceFilePath, fileName) {
  try {
    if (!sourceFilePath || !fs.existsSync(sourceFilePath)) return null;
    const safeName = path.basename(fileName || sourceFilePath);

    const sourceStat = fs.statSync(sourceFilePath);

    // 1. Copy to canvasCacheDir if missing, different size, or newer mtime
    const cachePath = path.join(canvasCacheDir, safeName);
    if (!fs.existsSync(cachePath) || fs.statSync(cachePath).size !== sourceStat.size || fs.statSync(cachePath).mtimeMs < sourceStat.mtimeMs) {
      try { fs.copyFileSync(sourceFilePath, cachePath); } catch (e) {}
    }

    // 2. Copy to defaultProcessingDir if missing, different size, or newer mtime
    const procPath = path.join(defaultProcessingDir, safeName);
    if (!fs.existsSync(procPath) || fs.statSync(procPath).size !== sourceStat.size || fs.statSync(procPath).mtimeMs < sourceStat.mtimeMs) {
      try { fs.copyFileSync(sourceFilePath, procPath); } catch (e) {}
    }

    // 3. Update manifest
    let manifest = {};
    try {
      if (fs.existsSync(CANVAS_ENHANCED_MANIFEST)) {
        manifest = JSON.parse(fs.readFileSync(CANVAS_ENHANCED_MANIFEST, 'utf8'));
      }
    } catch (e) {}

    const targetStat = fs.existsSync(cachePath) ? fs.statSync(cachePath) : fs.statSync(sourceFilePath);
    manifest[safeName] = {
      filename: safeName,
      size: targetStat.size,
      mtime: targetStat.mtimeMs,
      cached_at: new Date().toISOString(),
    };
    try {
      fs.writeFileSync(CANVAS_ENHANCED_MANIFEST, JSON.stringify(manifest, null, 2), 'utf8');
    } catch (e) {}

    return cachePath;
  } catch (e) {
    console.warn('[COMPANION] persistCanvasImage warning:', e.message);
    return null;
  }
}

const REFERENCE_IMAGE_CACHE_FILE = path.join(defaultProcessingDir, '.fb_hero_reference_image.json');

function loadPersistedReferenceImageFromDisk() {
  try {
    if (fs.existsSync(REFERENCE_IMAGE_CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(REFERENCE_IMAGE_CACHE_FILE, 'utf8'));
      if (parsed && typeof parsed.reference_image === 'string' && parsed.reference_image.length > 0) {
        return parsed.reference_image;
      }
    }
  } catch (e) {}
  return null;
}

function savePersistedReferenceImageToDisk(dataUrl, boxId) {
  try {
    fs.writeFileSync(
      REFERENCE_IMAGE_CACHE_FILE,
      JSON.stringify({
        reference_image: dataUrl || '',
        box_id: boxId || '',
        updated_at: new Date().toISOString(),
      }),
      'utf8'
    );
  } catch (e) {
    console.warn('[COMPANION] Could not persist reference image to disk:', e.message);
  }
}

function deletePersistedReferenceImageFromDisk() {
  try {
    if (fs.existsSync(REFERENCE_IMAGE_CACHE_FILE)) {
      fs.unlinkSync(REFERENCE_IMAGE_CACHE_FILE);
    }
  } catch (e) {}
}

// ── Persistent Memorized Tabs Store (Per Group & Profile) ─────────────────
const MEMORIZED_TABS_FILE = path.join(defaultProcessingDir, '.memorized_tabs_cache.json');
let memorizedTabsByGroup = {};

function loadMemorizedTabsFromDisk() {
  try {
    if (fs.existsSync(MEMORIZED_TABS_FILE)) {
      const data = JSON.parse(fs.readFileSync(MEMORIZED_TABS_FILE, 'utf8'));
      if (data && typeof data === 'object') {
        memorizedTabsByGroup = data;
        console.log('[COMPANION] 💾 Loaded memorized tabs from disk:', Object.keys(memorizedTabsByGroup).map((k) => `${k}(${memorizedTabsByGroup[k]?.length || 0})`).join(', '));
      }
    }
  } catch (e) {
    memorizedTabsByGroup = {};
  }
}

function saveMemorizedTabsToDisk() {
  try {
    fs.writeFileSync(MEMORIZED_TABS_FILE, JSON.stringify(memorizedTabsByGroup, null, 2), 'utf8');
  } catch (e) {}
}

loadMemorizedTabsFromDisk();

// ── Persistent Image Thread URLs Store (Maps Image Position -> ChatGPT Chat URL) ──
const IMAGE_THREADS_FILE = path.join(defaultProcessingDir, '.image_threads_cache.json');
let memorizedImageThreads = {};

function loadImageThreadsFromDisk() {
  try {
    if (fs.existsSync(IMAGE_THREADS_FILE)) {
      const data = JSON.parse(fs.readFileSync(IMAGE_THREADS_FILE, 'utf8'));
      if (data && typeof data === 'object') {
        memorizedImageThreads = data;
        console.log('[COMPANION] 📌 Loaded memorized image thread URLs:', Object.keys(memorizedImageThreads).length);
      }
    }
  } catch (e) {
    memorizedImageThreads = {};
  }
}

function saveImageThreadsToDisk() {
  try {
    fs.writeFileSync(IMAGE_THREADS_FILE, JSON.stringify(memorizedImageThreads, null, 2), 'utf8');
  } catch (e) {}
}

loadImageThreadsFromDisk();

let lastActiveListingCode = '';
let activeWatchDir = defaultProcessingDir;
let processedFiles = new Set();
let registeredProfiles = [];   // [{ profileKey, profileName, tabGroups, paired_at }]
let liveTabGroupsByKey = {};   // { 'Profile 14': [...groups] } — pushed by extension on each poll

// Automation engine state (shared across HTTP handlers)
let automationState = {
  is_running: false,
  property_id: null,
  total: 0,
  completed: 0,
  failed: 0,
  remaining: 0,
  started_at: null,
  updated_at: null,
};
let automationAlerts = []; // [{ tabId, slotIndex, position, error, status, message, timestamp }]

// Two-Stage Staging state (shared across HTTP handlers, scoped by group and node)
let twoStageStates = {}; // keyed by node_id and group_name
let twoStageState = {
  is_running: false,
  step: 'idle',
  extracted_prompt: '',
  condo_name: '',
  matched_folder: '',
  images_attached: 0,
  error: null,
  started_at: null,
  updated_at: null,
};

function getAllImageCandidateDirs() {
  const dirs = [
    path.join(os.homedir(), 'Downloads'),
    canvasCacheDir,
    defaultProcessingDir,
  ];
  return dirs.filter((d) => d && fs.existsSync(d));
}

function findImageFileOnDisk(filename) {
  if (!filename) return null;
  const safeName = path.basename(filename);
  const downloadsDir = path.join(os.homedir(), 'Downloads');
  // ~/Downloads is user's primary source of truth
  const dlPath = path.join(downloadsDir, safeName);
  if (fs.existsSync(dlPath)) {
    return { path: dlPath, name: safeName, dir: downloadsDir };
  }
  // Fall back to temporary canvas cache
  const cachePath = path.join(canvasCacheDir, safeName);
  if (fs.existsSync(cachePath)) {
    return { path: cachePath, name: safeName, dir: canvasCacheDir };
  }
  const procPath = path.join(defaultProcessingDir, safeName);
  if (fs.existsSync(procPath)) {
    return { path: procPath, name: safeName, dir: defaultProcessingDir };
  }
  return null;
}

// Pending commands queue for extension to pick up via /poll-command
let pendingAutomationCommands = [];

function pushPendingCommand(cmd) {
  if (cmd && (cmd.action === 'START_AUTOMATION' || cmd.action === 'START_TWO_STAGE_STAGING')) {
    // Only replace commands targeting the SAME profile AND the SAME group.
    // Different tab groups under the same profile (e.g. Enhance IMG + Facebook Hero IMG + BoltHaven Tiktok Hero IMG)
    // MUST coexist in queue so each runs in parallel!
    const targetProfile = normalizeProfileKey(cmd.payload?.profileKey || cmd.payload?.profile_key || '');
    const targetGroup = (cmd.payload?.groupName || cmd.payload?.group_name || '').toLowerCase().trim();
    const beforeCount = pendingAutomationCommands.length;
    pendingAutomationCommands = pendingAutomationCommands.filter((c) => {
      if (c.action !== cmd.action) return true;
      const existingProfile = normalizeProfileKey(c.payload?.profileKey || c.payload?.profile_key || '');
      const existingGroup = (c.payload?.groupName || c.payload?.group_name || '').toLowerCase().trim();
      if (targetProfile && existingProfile && targetProfile === existingProfile) {
        if (targetGroup && existingGroup) {
          return targetGroup !== existingGroup; // Keep commands for different groups!
        }
      }
      return false;
    });
    if (beforeCount !== pendingAutomationCommands.length) {
      console.log(`[COMPANION] ℹ️ Replaced previous pending ${cmd.action} for profile "${targetProfile}" group "${targetGroup}" with latest command.`);
    }
  }
  pendingAutomationCommands.push(cmd);
}

// 1. Read Chrome profiles directly from macOS Local State
function getLocalChromeProfiles() {
  const localStatePath = path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome', 'Local State');
  if (!fs.existsSync(localStatePath)) {
    return [];
  }

  try {
    const raw = fs.readFileSync(localStatePath, 'utf8');
    const data = JSON.parse(raw);
    const infoCache = data.profile && data.profile.info_cache ? data.profile.info_cache : {};
    const results = [];

    for (const [key, val] of Object.entries(infoCache)) {
      results.push({
        profile_key: key,
        display_name: val.name || key,
        email: val.user_name || '',
        avatar_icon: val.avatar_icon || '',
      });
    }
    return results;
  } catch (err) {
    console.error('[COMPANION] Error reading Chrome Local State:', err.message);
    return [];
  }
}

// 1.5. Scan real open tabs & groups from Chrome profile session files
function scanProfileGroups(profileKey, profileName) {
  const chromeDir = path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome');

  let resolvedKey = profileKey;
  if (!resolvedKey || !fs.existsSync(path.join(chromeDir, resolvedKey))) {
    const profiles = getLocalChromeProfiles();
    const match = profiles.find(
      (p) =>
        (profileName && p.display_name.toLowerCase() === profileName.toLowerCase()) ||
        (profileKey && p.profile_key.toLowerCase() === profileKey.toLowerCase())
    );
    if (match) {
      resolvedKey = match.profile_key;
    } else {
      resolvedKey = 'Profile 14';
    }
  }

  const profileDir = path.join(chromeDir, resolvedKey);
  const ldbDir = path.join(profileDir, 'Sync Data', 'LevelDB');

  const ldbColorMap = {
    0: '#94A3B8',
    1: '#94A3B8', // Grey (Facilities IMG)
    2: '#3B82F6', // Blue (Enhance IMG)
    3: '#EF4444', // Red (Tiktok - BH Hero)
    4: '#F59E0B', // Yellow (FB Hero)
    5: '#10B981', // Green (Tiktok Dot Hero)
    6: '#EC4899',
    7: '#8B5CF6',
    8: '#06B6D4',
  };

  const groups = new Map();
  const chatgptChats = [];
  const seenUrls = new Set();

  if (fs.existsSync(ldbDir)) {
    try {
      const files = fs.readdirSync(ldbDir).filter((f) => f.endsWith('.ldb') || f.endsWith('.log'));
      files.sort().reverse();

      for (const f of files) {
        try {
          const buf = fs.readFileSync(path.join(ldbDir, f));
          for (let i = 0; i < buf.length - 10; i++) {
            if (buf[i] === 0x12) {
              const len = buf[i + 1];
              if (len >= 3 && len <= 35 && i + 2 + len + 2 < buf.length) {
                if (buf[i + 2 + len] === 0x18) {
                  const colorCode = buf[i + 2 + len + 1];
                  const title = buf.subarray(i + 2, i + 2 + len).toString('utf8');
                  if (
                    /^[A-Za-z0-9\s\-_]+$/.test(title) &&
                    !title.startsWith('sync') &&
                    !title.startsWith('client') &&
                    title.toLowerCase() !== 'zin-wai-shine' &&
                    !groups.has(title.toLowerCase())
                  ) {
                    groups.set(title.toLowerCase(), {
                      name: title,
                      color: ldbColorMap[colorCode] || '#06B6D4',
                    });
                  }
                }
              }
            }
          }
        } catch (e) {}
      }

      for (const f of files) {
        try {
          const buf = fs.readFileSync(path.join(ldbDir, f));
          const s = buf.toString('latin1');
          const regex = /https:\/\/chatgpt\.com\/c\/([a-f0-9\-]{36})/g;
          let m;
          while ((m = regex.exec(s)) !== null) {
            const url = m[0];
            if (!seenUrls.has(url)) {
              seenUrls.add(url);
              const after = s.slice(m.index + url.length, m.index + url.length + 100);
              const titleM = after.match(/[\x12\x22]([\x03-\x50])([A-Za-z0-9\s\-_.?]+)/);
              const title = titleM ? titleM[2].trim() : 'ChatGPT Conversation';
              chatgptChats.push({ url, title, uuid: m[1] });
            }
          }
        } catch (e) {}
      }
    } catch (err) {
      console.warn(`[COMPANION] Error scanning LevelDB for ${resolvedKey}:`, err.message);
    }
  }

  // Exact 4 workers for Enhance IMG: 6ad49918, 6ad49924, 6ad4992a, 6ad4992b
  const enhanceTabs = chatgptChats.filter(
    (c) =>
      c.title.toLowerCase().includes('enhance interior') ||
      ['6ad49918-a4f0-83ec-acf5-efb0ef516adc', '6ad49924-7dd0-83ec-8205-768c67420600', '6ad4992a-66e8-83ec-9b11-c5e727e258d9', '6ad4992b-135c-83ec-b042-8c92220921d7'].includes(c.uuid)
  );

  if (resolvedKey === 'Profile 2') {
    const defaultEnhanceUuids = [
      { uuid: '6ad49918-a4f0-83ec-acf5-efb0ef516adc', title: 'Enhance Interior Photograph 1' },
      { uuid: '6ad49924-7dd0-83ec-8205-768c67420600', title: 'Enhance Interior Photograph 2' },
      { uuid: '6ad4992a-66e8-83ec-9b11-c5e727e258d9', title: 'Enhance Interior Photograph 3' },
      { uuid: '6ad4992b-135c-83ec-b042-8c92220921d7', title: 'Enhance Interior Photograph 4' },
    ];
    defaultEnhanceUuids.forEach((d) => {
      if (!enhanceTabs.some((t) => t.uuid === d.uuid)) {
        enhanceTabs.push({ url: `https://chatgpt.com/c/${d.uuid}`, title: d.title, uuid: d.uuid });
      }
    });
  } else {
    for (let i = 1; i <= 4; i++) {
      if (!enhanceTabs.some((t) => t.title && t.title.includes(`Worker #${i}`))) {
        enhanceTabs.push({ url: 'https://chatgpt.com/', title: `Enhance Image — Worker #${i}`, uuid: `worker-${i}` });
      }
    }
  }

  const facilitiesTabs = chatgptChats.filter(
    (c) =>
      (c.title.toLowerCase().includes('enhance property') || c.title.toLowerCase().includes('enhance real estate')) &&
      !enhanceTabs.some((e) => e.url === c.url)
  );

  const fbTabs = chatgptChats.filter(
    (c) =>
      c.title.toLowerCase().includes('facebook') ||
      c.title.toLowerCase().includes('create facebook') ||
      c.title.toLowerCase().includes('prompt analysis') ||
      c.uuid === '6ad49862-4bb0-83ec-969a-1a85cf694b6b' ||
      c.uuid === '6ad49a3b-f934-83ec-a7c3-ed5f0977c9f6'
  );

  const defaultFbUuids = [
    { uuid: '6ad49862-4bb0-83ec-969a-1a85cf694b6b', title: 'Prompt analysis' },
    { uuid: '6ad49a3b-f934-83ec-a7c3-ed5f0977c9f6', title: 'Create Facebook Advertisement' },
  ];
  defaultFbUuids.forEach((d) => {
    if (!fbTabs.some((t) => t.uuid === d.uuid)) {
      fbTabs.push({ url: `https://chatgpt.com/c/${d.uuid}`, title: d.title, uuid: d.uuid });
    }
  });

  const tiktokTabs = chatgptChats.filter(
    (c) =>
      c.title.toLowerCase().includes('advertisement') ||
      c.uuid === '6ad6c92c-1bf4-83ec-ae98-9568d0a39027' ||
      c.uuid === '6ad31074-980c-83ec-8403-c65811ad9d7c'
  );

  const tiktokDotTabs = chatgptChats.filter(
    (c) => c.uuid === '6ad310de-c0c8-83ec-8467-45bd13e3b137'
  );

  const result = [];
  const order = ['enhance img', 'fb hero', 'tiktok - bh hero', 'tiktok dot hero', 'facilities img'];
  const prettyNames = {
    'enhance img': 'Enhance IMG',
    'fb hero': 'FB Hero',
    'tiktok - bh hero': 'Tiktok - BH Hero',
    'tiktok dot hero': 'Tiktok Dot Hero',
    'facilities img': 'Facilities IMG',
  };

  for (const groupNameLower of order) {
    const grp = groups.get(groupNameLower) || {
      name: prettyNames[groupNameLower] || groupNameLower.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' '),
      color:
        groupNameLower.includes('enhance')
          ? '#3B82F6'
          : groupNameLower.includes('fb')
          ? '#F59E0B'
          : groupNameLower.includes('bh')
          ? '#EF4444'
          : groupNameLower.includes('dot')
          ? '#10B981'
          : '#94A3B8',
    };

    let mappedTabs = [];
    if (groupNameLower.includes('enhance')) {
      mappedTabs = enhanceTabs;
    } else if (groupNameLower.includes('fb')) {
      mappedTabs = fbTabs;
    } else if (groupNameLower.includes('bh hero') || (groupNameLower.includes('tiktok') && !groupNameLower.includes('dot'))) {
      mappedTabs = tiktokTabs;
    } else if (groupNameLower.includes('dot')) {
      mappedTabs = tiktokDotTabs;
    } else if (groupNameLower.includes('facilities')) {
      mappedTabs = facilitiesTabs;
    }

    result.push({
      id: 'grp-' + grp.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name: grp.name,
      color: grp.color,
      is_active: true,
      tabs_count: mappedTabs.length,
      tabs: mappedTabs.map((t, idx) => ({
        id: `tab-${grp.name.toLowerCase().slice(0, 3)}-${idx + 1}`,
        title: `${t.title.replace(/\d+$/, '').trim()} — Worker #${idx + 1}`,
        url: t.url,
        is_chatgpt: true,
      })),
    });
  }

  return result;
}

const CHROME_BINARY = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CHROME_USER_DATA_DIR = path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome');

function getRunningChromePid() {
  const lockPath = path.join(CHROME_USER_DATA_DIR, 'SingletonLock');
  try {
    const stat = fs.lstatSync(lockPath);
    if (stat.isSymbolicLink()) {
      const target = fs.readlinkSync(lockPath);
      const m = target.match(/-(\d+)$/);
      if (m) {
        const pid = parseInt(m[1], 10);
        try {
          process.kill(pid, 0);
          return pid;
        } catch (e) {
          // Stale link pointing to terminated process - clean up locks
          try {
            fs.unlinkSync(lockPath);
            fs.unlinkSync(path.join(CHROME_USER_DATA_DIR, 'SingletonSocket'));
            fs.unlinkSync(path.join(CHROME_USER_DATA_DIR, 'SingletonCookie'));
          } catch (delErr) {}
        }
      }
    }
  } catch (e) {}

  // Fallback: inspect running Google Chrome processes (excluding remote debugging test instances)
  try {
    const pgrep = execSync('pgrep -x "Google Chrome" 2>/dev/null', { encoding: 'utf8' }).trim();
    if (pgrep) {
      const pids = pgrep.split('\n').map((p) => parseInt(p.trim(), 10)).filter(Boolean);
      for (const p of pids) {
        try {
          const ps = execSync(`ps -p ${p} -o command= 2>/dev/null`, { encoding: 'utf8' });
          if (!ps.includes('remote-debugging-port')) {
            return p;
          }
        } catch (e) {}
      }
      return pids[pids.length - 1];
    }
  } catch (e) {}
  return null;
}

function isChromeRunning() {
  const pid = getRunningChromePid();
  if (pid) return true;
  try {
    const pgrep = execSync('pgrep -x "Google Chrome" 2>/dev/null', { encoding: 'utf8' }).trim();
    return Boolean(pgrep);
  } catch (e) {
    return false;
  }
}

function getChromeWindowCount() {
  try {
    const cnt = execSync("osascript -e 'tell application \"Google Chrome\" to count of windows' 2>/dev/null", {
      encoding: 'utf8',
      timeout: 1500,
    }).trim();
    return parseInt(cnt, 10) || 0;
  } catch (e) {
    return 0;
  }
}

function bringChromeToFront() {
  const pid = getRunningChromePid();
  if (pid) {
    exec(`swift -e 'import AppKit; NSRunningApplication(processIdentifier: ${pid})?.activate(options: .activateIgnoringOtherApps)' 2>/dev/null`, () => {});
  } else {
    execFile('osascript', ['-e', 'tell application "Google Chrome" to activate'], () => {});
  }
}

function hasOpenChatGPTWindow() {
  try {
    const res = execSync(`osascript -e '
      tell application "Google Chrome"
        repeat with w in windows
          repeat with t in tabs of w
            if (URL of t as text) contains "chatgpt.com" then return "YES"
          end repeat
        end repeat
        return "NO"
      end tell
    ' 2>/dev/null`, { encoding: 'utf8', timeout: 2000 }).trim();
    return res === 'YES';
  } catch (e) {
    return false;
  }
}

function focusChatGPTWindow() {
  try {
    execSync(`osascript -e '
      tell application "Google Chrome"
        activate
        repeat with w in windows
          repeat with t in tabs of w
            if (URL of t as text) contains "chatgpt.com" then
              set index of w to 1
              return "DONE"
            end if
          end repeat
        end repeat
      end tell
    ' 2>/dev/null`, { timeout: 2000 });
  } catch (e) {}
}

const openedProfiles = new Set();
const launchingProfileLock = {};
const lastPollTimeByProfile = {};

function isProfileLive(resolvedKey) {
  if (!resolvedKey) return false;
  const lastPoll = lastPollTimeByProfile[resolvedKey] || 0;
  // If the extension for this profile polled or paired within the last 5 seconds, it's open and active
  return (Date.now() - lastPoll) < 5000;
}

// Check if Chrome is currently running
function isChromeProfileOpen(profileKey, profileName) {
  return isChromeRunning();
}

function activateChromeProfile(profileKey, targetUrl = '') {
  const resolvedKey = normalizeProfileKey(profileKey);
  if (!resolvedKey) return;
  const now = Date.now();

  const chromeBinary = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const chromeRunning = isChromeRunning();

  // 1. If Chrome is already running and this profile is actively polling/paired:
  // It is ALREADY OPEN! NEVER spawn the CLI binary again, because that spawns duplicate windows/tabs!
  // Bring the ChatGPT window of Google Chrome to the front via AppleScript.
  if (chromeRunning && isProfileLive(resolvedKey)) {
    try {
      execSync(`osascript -e '
tell application "Google Chrome"
  set winList to every window
  repeat with w in winList
    set tabCount to count of tabs of w
    repeat with i from 1 to tabCount
      set t to tab i of w
      if URL of t contains "chatgpt.com" then
        set active tab index of w to i
        set index of w to 1
        activate
        return
      end if
    end repeat
  end repeat
  activate
end tell' 2>/dev/null`);
    } catch (e) {
      try {
        execSync(`osascript -e 'tell application "Google Chrome" to activate' 2>/dev/null`);
      } catch (err2) {}
    }
    return;
  }

  // 2. Debounce guard: do not re-launch the same profile within 4 seconds
  const lastLaunch = launchingProfileLock[resolvedKey] || 0;
  if (now - lastLaunch < 4000) {
    return;
  }
  launchingProfileLock[resolvedKey] = now;
  openedProfiles.add(resolvedKey);

  console.log(`[COMPANION] 🚀 Launching Chrome profile "${resolvedKey}" (window not active)...`);

  // When opening a profile window on macOS, pass exactly ONE initial URL ("https://chatgpt.com/")
  // so Chrome opens the window. (Passing no URLs causes macOS Chrome to ignore --profile-directory
  // when an existing session is running; passing multiple URLs forces macOS to open duplicate tabs).
  const initialUrl = 'https://chatgpt.com/';

  try {
    if (fs.existsSync(chromeBinary)) {
      const child = spawn(chromeBinary, [`--profile-directory=${resolvedKey}`, initialUrl], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
    } else {
      const child = spawn('open', ['-a', 'Google Chrome', '--args', `--profile-directory=${resolvedKey}`, initialUrl], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
    }
    setTimeout(() => {
      try {
        execSync(`osascript -e 'tell application "Google Chrome" to activate' 2>/dev/null`);
      } catch (e) {}
    }, 400);
  } catch (err) {
    console.warn('[COMPANION] Error launching Chrome profile:', err.message);
  }
}

// Backwards-compatible alias for any residual call
function activateChromeWindow(pid, fallbackUrl, matchQuery, profileKey) {
  activateChromeProfile(profileKey || 'Profile 2', fallbackUrl || '');
}

// 2. Focus / Open Chrome Profile on macOS
function normalizeProfileKey(profileKey, profileName, email) {
  if (!profileKey && !profileName && !email) {
    return '';
  }

  // Authoritative fast-path: Pro / Profile 2 / Profile 14 mappings
  const raw = String(profileKey || '').trim().toLowerCase();
  if (raw === 'pro' || raw === 'profile 2' || raw === 'profile2') {
    return 'Profile 2';
  }
  if (raw === 'profile 14' || raw === 'profile14' || raw === 'hsu') {
    return 'Profile 14';
  }

  const chromeDir = path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome');
  if (profileKey && fs.existsSync(path.join(chromeDir, profileKey))) {
    return profileKey;
  }
  const m = String(profileKey || profileName || '').match(/(Profile\s*\d+|Default)/i);
  if (m) {
    const key = m[1].replace(/\s+/, ' ');
    if (fs.existsSync(path.join(chromeDir, key))) return key;
  }
  const profiles = getLocalChromeProfiles();

  // High Priority: Match by email (notezinwai@gmail.com -> Profile 2, etc.)
  const targetEmail = (email || '').toLowerCase().trim();
  if (targetEmail) {
    const emailMatch = profiles.find((p) => p.email && p.email.toLowerCase().trim() === targetEmail);
    if (emailMatch) return emailMatch.profile_key;
  }

  // Known keyword matching for profiles configured in BoltHaven
  const combined = `${profileKey || ''} ${profileName || ''}`.toLowerCase();
  if (combined.includes('notezinwai') || combined.includes('note zin wai') || combined.includes('zin wai') || combined.includes('pro') || combined.includes('profile 2')) {
    const zinMatch = profiles.find((p) => (p.email || '').toLowerCase().includes('notezinwai') || p.profile_key === 'Profile 2');
    if (zinMatch) return zinMatch.profile_key;
    return 'Profile 2';
  }
  if (combined.includes('hsuyeenandar417') || (combined.includes('hsu') && !combined.includes('yee')) || combined.includes('profile 14') || combined.includes('pro 14')) {
    const hsuMatch = profiles.find((p) => p.profile_key === 'Profile 14' || (p.email || '').toLowerCase().includes('hsuyeenandar417'));
    if (hsuMatch) return hsuMatch.profile_key;
    return 'Profile 14';
  }

  const match = profiles.find(
    (p) =>
      (profileName && p.display_name.toLowerCase() === profileName.toLowerCase()) ||
      (profileKey && p.profile_key.toLowerCase() === profileKey.toLowerCase()) ||
      (profileKey && p.display_name.toLowerCase().includes(profileKey.toLowerCase())) ||
      (profileName && p.display_name.toLowerCase().includes(profileName.toLowerCase())) ||
      (profileName && profileName.toLowerCase().includes(p.display_name.toLowerCase()))
  );
  if (match) return match.profile_key;

  return profileKey || '';
}

let lastLaunchedProfile = '';
let lastLaunchTime = 0;

function launchChromeProfileOnce(resolvedKey, targetUrls = []) {
  const now = Date.now();
  const firstUrl = Array.isArray(targetUrls) ? targetUrls[0] : (targetUrls || '');
  if (lastLaunchedProfile === resolvedKey && (now - lastLaunchTime < 3000)) {
    activateChromeProfile(resolvedKey, firstUrl);
    return Promise.resolve(true);
  }
  lastLaunchedProfile = resolvedKey;
  lastLaunchTime = now;

  return new Promise((resolve) => {
    console.log(`[COMPANION] Launching/Focusing Chrome for profile "${resolvedKey}"...`);
    activateChromeProfile(resolvedKey, firstUrl);
    setTimeout(() => {
      resolve(true);
    }, 350);
  });
}

function focusChromeProfile(profileKey, targetUrl = '') {
  const resolvedKey = normalizeProfileKey(profileKey);
  console.log(`[COMPANION] Focusing Chrome profile: "${resolvedKey}" (target: "${targetUrl || ''}")`);
  activateChromeProfile(resolvedKey, targetUrl);
  return Promise.resolve(true);
}

function openChromeUrl(profileKey, targetURL) {
  return new Promise((resolve, reject) => {
    const resolvedKey = normalizeProfileKey(profileKey);
    const urls = Array.isArray(targetURL) ? targetURL : [targetURL || 'https://chatgpt.com/'];
    console.log(`[COMPANION] Opening URLs in profile "${resolvedKey}":`, urls);

    // Focus this profile directly with the target URL
    activateChromeProfile(resolvedKey, urls[0]);
    pushPendingCommand({
      action: 'OPEN_URL',
      payload: { url: urls[0], profileKey: resolvedKey },
      created_at: new Date().toISOString(),
    });
    return resolve(true);
  });
}

let lastFocusTabGroupTime = 0;
let lastFocusTabGroupKey = '';

function openOrFocusChromeTabs(profileKey, groupName, targetUrls) {
  const resolvedKey = normalizeProfileKey(profileKey);
  console.log(`[COMPANION] openOrFocusChromeTabs: profile="${resolvedKey}", group="${groupName}"`);
  if (isChromeProfileOpen(resolvedKey)) {
    activateChromeWindow(null, (Array.isArray(targetUrls) ? targetUrls[0] : targetUrls) || '', '', resolvedKey);
    return Promise.resolve(true);
  }
  return launchChromeProfileOnce(resolvedKey, targetUrls);
}

function focusChromeTabGroup(profileKey, groupName, tabId, defaultUrl, explicitTabUrls, force, tabMode = 'existing_tabs', workerCount = 4, reuseSessionTabs = true) {
  const resolvedKey = normalizeProfileKey(profileKey);
  const isHero = (groupName || '').toLowerCase().includes('hero');
  const count = Math.max(1, Math.min(8, parseInt(workerCount, 10) || (isHero ? 1 : 4)));
  const isNewTabsMode = tabMode === 'new_tabs' || tabMode === 'open_fresh';
  const now = Date.now();
  const cacheKey = `${resolvedKey}-${groupName}-${tabMode}-${count}`;
  const shouldSkipWindowLaunch = (!force && cacheKey === lastFocusTabGroupKey && (now - lastFocusTabGroupTime < 2500));
  lastFocusTabGroupTime = now;
  lastFocusTabGroupKey = cacheKey;

  return new Promise(async (resolve) => {
    console.log(`[COMPANION] Auto-focusing Chrome profile "${resolvedKey}" & Tab Group "${groupName}" (mode: ${tabMode}, workers: ${count})...`);

    // 1. Determine all distinct tab URLs for this group
    let groupTabUrls = [];
    let targetUrl = 'https://chatgpt.com/';

    if (isNewTabsMode) {
      // Open fresh clean ChatGPT tabs
      groupTabUrls = Array(count).fill('https://chatgpt.com/');
      targetUrl = 'https://chatgpt.com/';
    } else {
      if (Array.isArray(explicitTabUrls) && explicitTabUrls.length > 0) {
        // Filter out stale chat UUIDs from other profiles
        groupTabUrls = explicitTabUrls.filter((u) => {
          if (!u) return false;
          if (resolvedKey !== 'Profile 2' && (u.includes('6ad49918') || u.includes('6ad49924') || u.includes('6ad4992a') || u.includes('6ad4992b'))) {
            return false;
          }
          return true;
        });
      }

      if (groupTabUrls.length === 0 && reuseSessionTabs !== false) {
        const memTabs = memorizedTabsByGroup[(groupName || '').toLowerCase().trim()];
        if (Array.isArray(memTabs) && memTabs.length > 0) {
          groupTabUrls = memTabs.map((t) => t.url).filter(Boolean);
          console.log(`[COMPANION] 💾 Using ${groupTabUrls.length} memorized tab URLs for "${groupName}":`, groupTabUrls);
        }
      }

      if (groupTabUrls.length === 0) {
        // Check live data pushed by extension (most accurate)
        const liveGroups = liveTabGroupsByKey[resolvedKey] || [];
        const liveMatch = liveGroups.find((g) =>
          (g.title || g.name || '').toLowerCase().includes((groupName || 'enhance').toLowerCase())
        );
        if (liveMatch && Array.isArray(liveMatch.tabs) && liveMatch.tabs.length > 0) {
          groupTabUrls = liveMatch.tabs.map((t) => t.url).filter(Boolean);
          const found = tabId ? liveMatch.tabs.find((t) => String(t.id) === String(tabId)) : null;
          targetUrl = (found || liveMatch.tabs[0]).url || targetUrl;
          console.log(`[COMPANION] Using live extension data: ${liveMatch.tabs.length} tabs in "${groupName}"`);
        } else {
          // Fallback: scan LevelDB records
          try {
            const groups = scanProfileGroups(resolvedKey, '');
            const match = (groups || []).find((g) =>
              (g.name || '').toLowerCase().includes((groupName || 'enhance').toLowerCase())
            );
            if (match && match.tabs && match.tabs.length > 0) {
              groupTabUrls = match.tabs.map((t) => t.url).filter(Boolean);
              const found = tabId ? match.tabs.find((t) => t.id === tabId) : null;
              targetUrl = (found || match.tabs[0]).url || targetUrl;
            }
          } catch (e) {}
        }
      }

      // Ensure full count of tabs
      while (groupTabUrls.length < count) {
        groupTabUrls.push('https://chatgpt.com/');
      }
      if (groupTabUrls.length > count) {
        groupTabUrls = groupTabUrls.slice(0, count);
      }
      targetUrl = groupTabUrls[0] || 'https://chatgpt.com/';
    }

    // 2. Queue command for Chrome Extension to expand and focus all tabs in group
    pushPendingCommand({
      action: 'FOCUS_GROUP',
      payload: {
        groupName,
        tabId,
        profileKey: resolvedKey,
        targetUrl,
        groupTabUrls,
        tabMode,
        workerCount: count,
        reuseSessionTabs,
        memorizedTabs: memorizedTabsByGroup[(groupName || '').toLowerCase().trim()] || [],
      },
      created_at: new Date().toISOString(),
    });

    // 3. Activate window specifically for this profile with all worker tab URLs
    activateChromeProfile(resolvedKey, groupTabUrls);
    resolve(true);
  });
}

function verifyChromeTabsOpen(profileKey, groupName, expectedUrls = [], tabMode = 'existing_tabs', workerCount = 4) {
  return new Promise((resolve) => {
    const effectiveCount = Math.max(1, Math.min(8, parseInt(workerCount, 10) || 4));
    let targets = (expectedUrls || []).filter(Boolean);
    if (targets.length === 0) {
      targets = Array(effectiveCount).fill('https://chatgpt.com/');
    }
    targets = targets.slice(0, effectiveCount);

    const userPid = getRunningChromePid();
    let isChromeRunning = Boolean(userPid);
    if (!isChromeRunning) {
      try {
        const pgrep = execSync('pgrep -x "Google Chrome" 2>/dev/null', { encoding: 'utf8' }).trim();
        if (pgrep) isChromeRunning = true;
      } catch (e) {}
    }

    if (!isChromeRunning) {
      return resolve({
        verified: false,
        chrome_running: false,
        window_count: 0,
        matched_count: 0,
        total_expected: targets.length,
        message: 'Google Chrome is not running',
      });
    }

    // Check if Chrome has windows open
    let winCount = 0;
    try {
      const cnt = execSync(`osascript -e 'tell application "Google Chrome" to count windows' 2>/dev/null`, { encoding: 'utf8' }).trim();
      winCount = parseInt(cnt, 10) || 0;
    } catch (e) {}

    if (winCount === 0) {
      activateChromeProfile(profileKey);
    }

    // 1. First priority: Check live tab groups reported directly by Chrome Extension
    const normKey = normalizeProfileKey(profileKey);
    const liveGroups = liveTabGroupsByKey[profileKey] || liveTabGroupsByKey[normKey] || [];
    const liveMatch = liveGroups.find((g) =>
      (g.title || g.name || '').toLowerCase().includes((groupName || 'enhance').toLowerCase())
    );
    if (liveMatch && Array.isArray(liveMatch.tabs) && liveMatch.tabs.length > 0) {
      const liveUrls = liveMatch.tabs.map((t) => t.url).filter(Boolean);
      return resolve({
        verified: true,
        chrome_running: true,
        window_count: Math.max(1, winCount),
        matched_count: liveUrls.length,
        total_expected: targets.length,
        matched_urls: liveUrls,
        missing_urls: [],
        message: `Tab group "${groupName}" confirmed active with ${liveUrls.length} tabs`,
      });
    }

    const script = `
      tell application "Google Chrome"
        set winCount to count of windows
        if winCount = 0 then
          return "0||NO_WINDOWS"
        end if
        
        -- Collect all URLs from all windows
        set allUrls to {}
        repeat with w in windows
          repeat with t in tabs of w
            set end of allUrls to (URL of t as text)
          end repeat
        end repeat
        
        -- Return formatted list
        set AppleScript's text item delimiters to "||"
        set urlsStr to allUrls as text
        set AppleScript's text item delimiters to ""
        return (winCount as text) & "||" & urlsStr
      end tell
    `;

    execFile('osascript', ['-e', script], { timeout: 3500 }, async (err, stdout) => {
      let winCount = 0;
      let activeUrls = [];

      if (!err && stdout) {
        const parts = stdout.trim().split('||');
        winCount = parseInt(parts[0], 10) || 0;
        activeUrls = parts.slice(1).map((u) => u.trim());
      }

      if (tabMode === 'new_tabs') {
        const chatgptTabs = activeUrls.filter((u) => u.toLowerCase().includes('chatgpt.com'));
        const matchedCount = Math.min(chatgptTabs.length, effectiveCount);
        return resolve({
          verified: matchedCount >= 1,
          chrome_running: true,
          window_count: winCount,
          matched_count: matchedCount,
          total_expected: effectiveCount,
          matched_urls: chatgptTabs.slice(0, effectiveCount),
          missing_urls: [],
          message: `${matchedCount} ChatGPT worker tabs confirmed active`,
        });
      }

      const matchedUrls = [];
      const missingUrls = [];

      targets.forEach((tgt) => {
        const tgtLower = tgt.toLowerCase();
        const tgtUuid = tgtLower.match(/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/)?.[1];

        const isMatch = activeUrls.some((openUrl) => {
          const uLower = openUrl.toLowerCase();
          if (tgtUuid && uLower.includes(tgtUuid)) return true;
          if (uLower === tgtLower) return true;
          return false;
        });

        if (isMatch) {
          matchedUrls.push(tgt);
        } else {
          missingUrls.push(tgt);
        }
      });

      const isVerified = matchedUrls.length >= 1;

      resolve({
        verified: isVerified,
        chrome_running: true,
        window_count: winCount,
        matched_count: matchedUrls.length,
        total_expected: targets.length,
        matched_urls: matchedUrls,
        missing_urls: missingUrls,
        message: isVerified
          ? `Verified ${matchedUrls.length}/${targets.length} worker tabs open in Google Chrome`
          : `Waiting for Chrome tabs to finish loading (${matchedUrls.length}/${targets.length} ready)...`,
      });
    });
  });
}


// 3. Monitor download folder for completed images
function watchSingleDir(dirPath) {
  if (!fs.existsSync(dirPath)) return;
  console.log(`[COMPANION] Monitoring directory: ${dirPath}`);
  try {
    fs.watch(dirPath, (eventType, filename) => {
      if (!filename) return;

      const lower = filename.toLowerCase();
      if (
        lower.endsWith('.crdownload') ||
        lower.endsWith('.tmp') ||
        lower.startsWith('.') ||
        lower.endsWith('.part')
      ) {
        return; // Skip partial download files
      }

      if (
        !lower.endsWith('.png') &&
        !lower.endsWith('.jpg') &&
        !lower.endsWith('.jpeg') &&
        !lower.endsWith('.webp')
      ) {
        return;
      }

      const fullPath = path.join(dirPath, filename);
      if (processedFiles.has(fullPath)) return;

      // Verify file write stability (file size unchanging)
      setTimeout(() => {
        try {
          if (!fs.existsSync(fullPath)) return;
          const stat1 = fs.statSync(fullPath);
          if (stat1.size === 0) return;

          setTimeout(() => {
            try {
              if (!fs.existsSync(fullPath)) return;
              const stat2 = fs.statSync(fullPath);
              if (stat1.size !== stat2.size) return; // Still downloading

              // File complete!
              processedFiles.add(fullPath);
              handleDetectedDownload(fullPath, filename, stat2.size);
            } catch (e) {}
          }, 300);
        } catch (e) {}
      }, 200);
    });
  } catch (err) {
    console.warn(`[COMPANION] Could not watch directory ${dirPath}:`, err.message);
  }
}

function startDownloadWatcher() {
  watchSingleDir(activeWatchDir);
  const downloadsDir = path.join(os.homedir(), 'Downloads');
  if (downloadsDir !== activeWatchDir) {
    watchSingleDir(downloadsDir);
  }
}

function handleDetectedDownload(filePath, fileName, size) {
  try {
    const fileBuf = fs.readFileSync(filePath);
    const hash = crypto.createHash('sha256').update(fileBuf).digest('hex');
    console.log(`[COMPANION] Validated download: ${fileName} (${size} bytes, sha256: ${hash.slice(0, 12)})`);

    // If this is a Hero image download (or twoStageState is actively waiting for it), attach data URL so the workflow receives the local downloaded file
    const lowerName = fileName.toLowerCase();
    const isHeroDownload = lowerName.startsWith('fb_hero') || lowerName.includes('hero') || lowerName.includes('tiktok') || (twoStageState && twoStageState.is_running && twoStageState.step === 'downloading_image');
    if (isHeroDownload) {
      const ext = path.extname(fileName).toLowerCase().replace('.', '') || 'png';
      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
      const dataUrl = `data:${mime};base64,${fileBuf.toString('base64')}`;
      const imageUrl = `http://127.0.0.1:${PORT}/hero-downloaded-image?file=${encodeURIComponent(fileName)}&t=${Date.now()}`;
      
      const heroPayload = {
        downloaded_file: fileName,
        downloaded_file_path: filePath,
        downloaded_data_url: dataUrl,
        downloaded_image_url: imageUrl,
        result_url: imageUrl,
        is_running: false,
        step: 'completed',
        updated_at: new Date().toISOString(),
      };

      // Match and update all relevant entries in twoStageStates
      for (const [key, state] of Object.entries(twoStageStates)) {
        if (!state) continue;
        const stateGroup = (state.group_name || state.groupName || '').toLowerCase();
        const statePrefix = (state.prefix || '').toLowerCase();
        let matches = false;
        if (statePrefix && lowerName.startsWith(statePrefix)) matches = true;
        if (lowerName.startsWith('fb_hero') && (stateGroup.includes('facebook') || stateGroup.includes('fb') || !stateGroup)) matches = true;
        if (lowerName.includes('bolthaven') && lowerName.includes('tiktok') && stateGroup.includes('bolthaven')) matches = true;
        if (lowerName.includes('dot') && lowerName.includes('tiktok') && stateGroup.includes('dot')) matches = true;
        if (matches) {
          twoStageStates[key] = { ...state, ...heroPayload };
        }
      }

      twoStageState = {
        ...(twoStageState || {}),
        ...heroPayload,
      };
      console.log(`[COMPANION] 🎉 Hero image attached to states: ${fileName} -> ${imageUrl}`);
    }

    // Notify BoltHaven backend of newly downloaded file
    const postData = JSON.stringify({
      file_name: fileName,
      file_path: filePath,
      checksum: hash,
      size: size,
      detected_at: new Date().toISOString(),
    });

    const req = http.request(
      `${BOLTHAVEN_API}/api/browser/companion/sync`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
        },
      },
      (res) => {
        console.log(`[COMPANION] Synced with BoltHaven API: status ${res.statusCode}`);
      }
    );

    req.on('error', (e) => {
      console.warn(`[COMPANION] Warning: Could not sync with BoltHaven API (${e.message})`);
    });

    req.write(postData);
    req.end();
  } catch (err) {
    console.error('[COMPANION] Error processing download:', err);
  }
}

// 4. HTTP Service for BoltHaven Frontend & Chrome Extension Pairing
const DISPATCH_QUEUE_FILE = path.join(defaultProcessingDir, '.dispatch_queue.json');
const DISPATCH_IMAGES_DIR = path.join(defaultProcessingDir, '.dispatch_images');

function ensureDispatchImagesDir() {
  if (!fs.existsSync(DISPATCH_IMAGES_DIR)) {
    fs.mkdirSync(DISPATCH_IMAGES_DIR, { recursive: true });
  }
}

function externalizeDispatchImage(img, itemId, idx) {
  const rawDataUrl = (img.dataUrl && img.dataUrl.startsWith('data:image/'))
    ? img.dataUrl
    : ((img.url && img.url.startsWith('data:image/')) ? img.url : '');
  if (!rawDataUrl) return img;
  const match = rawDataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) return img;
  try {
    ensureDispatchImagesDir();
    const ext = match[1].replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '') || 'jpg';
    const safeId = String(itemId || 'post').replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `${safeId}_${idx}.${ext}`;
    const filePath = path.join(DISPATCH_IMAGES_DIR, filename);
    fs.writeFileSync(filePath, Buffer.from(match[2], 'base64'));
    const servedUrl = `http://127.0.0.1:9224/dispatch-image/${filename}?v=${Date.now()}`;
    return {
      ...img,
      url: servedUrl,
      localPath: filePath,
      dataUrl: '',
    };
  } catch (e) {
    console.warn('[COMPANION] Failed to externalize dispatch image:', e.message);
    return img;
  }
}

function loadDispatchQueue() {
  try {
    if (fs.existsSync(DISPATCH_QUEUE_FILE)) {
      const raw = fs.readFileSync(DISPATCH_QUEUE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      let changed = false;
      const migrated = parsed.map((item) => {
        if (!Array.isArray(item.images)) return item;
        const newImgs = item.images.map((img, idx) => {
          if ((img.url && img.url.startsWith('data:image/')) || (img.dataUrl && img.dataUrl.startsWith('data:image/'))) {
            changed = true;
            return externalizeDispatchImage(img, item.id, idx);
          }
          return img;
        });
        return { ...item, images: newImgs };
      });
      if (changed) {
        saveDispatchQueue(migrated);
      }
      return migrated;
    }
  } catch (e) {
    console.warn('[COMPANION] Failed to load dispatch queue:', e.message);
  }
  return [];
}

function saveDispatchQueue(queue) {
  try {
    fs.writeFileSync(DISPATCH_QUEUE_FILE, JSON.stringify(queue, null, 2), 'utf8');
  } catch (e) {
    console.warn('[COMPANION] Failed to save dispatch queue:', e.message);
  }
}

let dispatchQueue = loadDispatchQueue();

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    return res.end();
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);

  // Health and Status
  if (url.pathname === '/health' || url.pathname === '/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(
      JSON.stringify({
        status: 'online',
        service: 'BoltHaven Mac Browser Companion',
        version: '2.5.0',
        platform: os.platform(),
        watch_directory: activeWatchDir,
        monitored_exists: fs.existsSync(activeWatchDir),
        registered_profiles_count: registeredProfiles.length,
      })
    );
  }

  // ── Read-Only Condo Folder Image Scanner ───────────────────────────────────
  // Scans /Users/zinwaishine/Desktop/Condo Building with fuzzy matching
  // STRICT READ-ONLY: Never alters, renames, writes, or deletes any desktop files!
  const CONDO_BASE_DIR = path.join(os.homedir(), 'Desktop', 'Condo Building');

  const isTopLevelDirectory = (dirPath) => {
    if (!dirPath) return true;
    const p = path.resolve(dirPath);
    const home = path.resolve(os.homedir());
    const desktop = path.resolve(os.homedir(), 'Desktop');
    const condoBase = path.resolve(CONDO_BASE_DIR);
    const baseName = path.basename(p).toLowerCase();
    return p === home || p === desktop || p === condoBase || baseName === 'desktop' || baseName === 'condo building';
  };

  function normalizeCondoName(str) {
    if (!str) return '';
    return String(str)
      .split('\n')[0]
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/^(condo name|project name|condominium|project|ชื่อโครงการ|โครงการ|ให้เช่า|เช่า|ขาย|คอนโด|for rent|for sale|\(owner post\)|owner post)[\s:：\-–—]*/i, '')
      // Convert mathematical bold, italic, and sans-serif Unicode to standard ASCII
      .replace(/[\u{1D400}-\u{1D7FF}]/gu, (c) => {
        const code = c.codePointAt(0);
        if (code >= 0x1d400 && code <= 0x1d419) return String.fromCharCode(65 + code - 0x1d400);
        if (code >= 0x1d41a && code <= 0x1d433) return String.fromCharCode(97 + code - 0x1d41a);
        if (code >= 0x1d7ce && code <= 0x1d7d7) return String.fromCharCode(48 + code - 0x1d7ce);
        if (code >= 0x1d5d4 && code <= 0x1d5ed) return String.fromCharCode(65 + code - 0x1d5d4);
        if (code >= 0x1d5ee && code <= 0x1d607) return String.fromCharCode(97 + code - 0x1d5ee);
        return c;
      })
      .toLowerCase()
      .replace(/^(condo name|project name|condominium|project|ชื่อโครงการ|โครงการ|ให้เช่า|เช่า|ขาย|คอนโด|for rent|for sale|\(owner post\)|owner post)[\s:：\-–—]*/i, '')
      .replace(/[:\/_,\.\(\)\[\]"'`\*#•&+@!\-\u2010-\u2015\u2212]/g, ' ')
      .replace(/\bon\s+nut\b/g, 'onnut')
      .replace(/\bhuai\s+kh?wang\b/g, 'huaikhwang')
      .replace(/\blat\s+phrao\b/g, 'ladprao')
      .replace(/\bphrama\b/g, 'rama')
      .replace(/\bsrinagarindra\b/g, 'srinakarin')
      .replace(/\bhuamark\b/g, 'huamak')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function findCondoDirectory(query, customBaseDir) {
    let baseDir = (customBaseDir && fs.existsSync(customBaseDir)) ? customBaseDir : CONDO_BASE_DIR;
    if (isTopLevelDirectory(baseDir) && path.basename(baseDir).toLowerCase() === 'desktop') {
      baseDir = CONDO_BASE_DIR;
    }
    if (!fs.existsSync(baseDir)) return null;
    const dirs = fs.readdirSync(baseDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name.toLowerCase() !== 'desktop' && d.name.toLowerCase() !== 'condo building')
      .map((d) => d.name);

    const rawTrimmed = String(query || '').trim();
    if (!rawTrimmed || rawTrimmed.toLowerCase() === 'featured property listing' || rawTrimmed.toLowerCase() === 'not_found') {
      return null;
    }

    // 0. Direct exact folder name match
    const exactRaw = dirs.find((d) => d.trim().toLowerCase() === rawTrimmed.toLowerCase());
    if (exactRaw) return exactRaw;

    const normQ = normalizeCondoName(rawTrimmed);
    if (!normQ) return null;
    const compactQ = normQ.replace(/\s+/g, '');

    // 1. Exact normalized or compact match
    for (const d of dirs) {
      const nd = normalizeCondoName(d);
      if (nd === normQ || (compactQ.length >= 4 && nd.replace(/\s+/g, '') === compactQ)) {
        return d;
      }
    }

    // 2. Scored substring & token similarity match (picks the closest/most specific match)
    const qTokens = normQ.split(' ').filter((t) => t.length >= 2);
    let best = null;
    let bestScore = 0;

    for (const d of dirs) {
      const nd = normalizeCondoName(d);
      if (!nd) continue;
      const dTokens = nd.split(' ').filter((t) => t.length >= 2);
      let score = 0;

      // Full phrase containment bonus
      if (nd.includes(normQ) || normQ.includes(nd)) {
        score += 5;
      }

      // Token match scoring (exact token + prefix/substring token similarity)
      for (const qt of qTokens) {
        if (dTokens.includes(qt)) {
          score += 3;
        } else if (qt.length >= 3 && dTokens.some((dt) => dt.includes(qt) || qt.includes(dt))) {
          score += 1.5;
        }
      }

      // Penalize extra unmatched words slightly so specific matches win over generic ones
      const extraTokens = Math.abs(dTokens.length - qTokens.length);
      const finalScore = score - extraTokens * 0.15;

      if (finalScore > bestScore) {
        bestScore = finalScore;
        best = d;
      }
    }

    const minRequired = qTokens.length === 1 ? 2.5 : 3.5;
    return bestScore >= minRequired ? best : null;
  }

  function extractCondoImages123(folderPath) {
    if (!folderPath || !fs.existsSync(folderPath) || isTopLevelDirectory(folderPath)) {
      return [];
    }
    const entries = fs.readdirSync(folderPath, { withFileTypes: true });
    const allowedSubDirNames = new Set(['watermark', 'watermarked', 'crop', 'cropped', 'photos', 'hero', 'edit', 'edited']);
    const subDirs = entries
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && allowedSubDirNames.has(d.name.toLowerCase()))
      .map((d) => path.join(folderPath, d.name));

    const toImageEntry = (filePath, filename, num) => {
      const ext = path.extname(filename).toLowerCase().replace('.', '') || 'png';
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      const fileBuf = fs.readFileSync(filePath);
      const b64 = fileBuf.toString('base64');
      return {
        index: num,
        filename,
        mime_type: mime,
        full_path: filePath,
        size_bytes: fileBuf.length,
        data_url: `data:${mime};base64,${b64}`,
      };
    };

    const imagesBySlot = new Map();
    const usedPaths = new Set();

    // 1. Check root folder for 1.(png|jpg|jpeg|webp), 2.(...), 3.(...)
    [1, 2, 3].forEach((num) => {
      const match = entries.find(
        (f) => f.isFile() && new RegExp(`^0?${num}\\.(png|jpg|jpeg|webp)$`, 'i').test(f.name)
      );
      if (match) {
        const fp = path.join(folderPath, match.name);
        imagesBySlot.set(num, toImageEntry(fp, match.name, num));
        usedPaths.add(fp);
      }
    });

    // 2. If any slot 1, 2, 3 is missing in root, check immediate subfolders (e.g. watermark/) for 1.png, 2.png, 3.png
    if (imagesBySlot.size < 3 && subDirs.length > 0) {
      [1, 2, 3].forEach((num) => {
        if (imagesBySlot.has(num)) return;
        for (const sd of subDirs) {
          try {
            const subEntries = fs.readdirSync(sd, { withFileTypes: true });
            const match = subEntries.find(
              (f) => f.isFile() && new RegExp(`^0?${num}\\.(png|jpg|jpeg|webp)$`, 'i').test(f.name)
            );
            if (match) {
              const fp = path.join(sd, match.name);
              imagesBySlot.set(num, toImageEntry(fp, match.name, num));
              usedPaths.add(fp);
              break;
            }
          } catch (e) {}
        }
      });
    }

    // 3. Fallback: fill any remaining empty slots (1, 2, 3) from top image files in the condo folder
    if (imagesBySlot.size < 3) {
      const validRootImages = entries
        .filter((f) => f.isFile() && /\.(png|jpg|jpeg|webp)$/i.test(f.name) && !f.name.startsWith('.'))
        .map((f) => ({ name: f.name, fullPath: path.join(folderPath, f.name) }))
        .filter((f) => !usedPaths.has(f.fullPath));

      let fallbackIdx = 0;
      [1, 2, 3].forEach((num) => {
        if (!imagesBySlot.has(num) && fallbackIdx < validRootImages.length) {
          const picked = validRootImages[fallbackIdx++];
          imagesBySlot.set(num, toImageEntry(picked.fullPath, picked.name, num));
          usedPaths.add(picked.fullPath);
        }
      });
    }

    return [1, 2, 3].map((n) => imagesBySlot.get(n)).filter(Boolean);
  }

  // Native macOS folder chooser dialog via osascript
  if (url.pathname === '/choose-folder' && (req.method === 'POST' || req.method === 'GET')) {
    try {
      const defaultLoc = url.searchParams.get('default') || url.searchParams.get('folder') || CONDO_BASE_DIR;
      const validLoc = (defaultLoc && fs.existsSync(defaultLoc)) ? defaultLoc : CONDO_BASE_DIR;
      const appleScript = validLoc && fs.existsSync(validLoc)
        ? `try
             POSIX path of (choose folder default location POSIX file "${validLoc}" with prompt "Select Condo Folder")
           on error
             return ""
           end try`
        : `try
             POSIX path of (choose folder with prompt "Select Condo Folder")
           on error
             return ""
           end try`;
      execFile('osascript', ['-e', appleScript], (err, stdout) => {
        if (err) {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          return res.end(JSON.stringify({ status: 'cancelled', error: err.message }));
        }
        const selectedPath = (stdout || '').trim().replace(/\/$/, '');
        if (!selectedPath) {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          return res.end(JSON.stringify({ status: 'cancelled' }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
          status: 'success',
          selected_path: selectedPath,
          folder_path: selectedPath,
          folder_name: path.basename(selectedPath),
        }));
      });
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ status: 'error', message: e.message }));
    }
    return;
  }

  if (url.pathname === '/condo-images') {
    const handleCondoRequest = (condoName, customBaseDir, customFolderPath) => {
      try {
        let baseDir = CONDO_BASE_DIR;
        if (customBaseDir && fs.existsSync(customBaseDir)) {
          const customBaseResolved = path.resolve(customBaseDir);
          const baseName = path.basename(customBaseResolved).toLowerCase();
          if (baseName === 'condo building') {
            baseDir = customBaseResolved;
          } else if (baseName === 'desktop') {
            baseDir = CONDO_BASE_DIR;
          } else if (path.dirname(customBaseResolved).toLowerCase().endsWith('condo building')) {
            baseDir = path.dirname(customBaseResolved);
          } else if (!isTopLevelDirectory(customBaseResolved)) {
            baseDir = customBaseResolved;
          }
        }

        let folderPath = '';
        let matchedDir = '';

        if (customFolderPath && fs.existsSync(customFolderPath) && !isTopLevelDirectory(customFolderPath)) {
          folderPath = customFolderPath;
          matchedDir = path.basename(customFolderPath);
        } else if (
          customBaseDir &&
          fs.existsSync(customBaseDir) &&
          !isTopLevelDirectory(customBaseDir) &&
          condoName &&
          normalizeCondoName(path.basename(customBaseDir)) === normalizeCondoName(condoName)
        ) {
          // customBaseDir is itself the matched condo folder
          folderPath = customBaseDir;
          matchedDir = path.basename(customBaseDir);
        } else if (condoName && baseDir && fs.existsSync(path.join(baseDir, condoName))) {
          matchedDir = condoName;
          folderPath = path.join(baseDir, condoName);
        } else {
          matchedDir = findCondoDirectory(condoName, baseDir);
          if (!matchedDir && baseDir !== CONDO_BASE_DIR) {
            matchedDir = findCondoDirectory(condoName, CONDO_BASE_DIR);
          }
          if (matchedDir) {
            folderPath = path.join(baseDir, matchedDir);
          }
        }

        if (!matchedDir || !folderPath || isTopLevelDirectory(folderPath)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            status: 'error',
            message: `No matching condo directory found for "${condoName}" in ${baseDir}`,
            base_dir: CONDO_BASE_DIR,
          }));
        }

        const images = extractCondoImages123(folderPath);

        // Also extract all available image files in this condo folder (so user can pick/swap/replace any photos)
        let availableImages = [];
        try {
          const allEntries = fs.readdirSync(folderPath, { withFileTypes: true });
          // Natural alphanumeric sort so 1.png, 2.png, ... 10.png are ordered correctly
          const sortedEntries = allEntries
            .filter((f) => f.isFile() && /\.(png|jpg|jpeg|webp)$/i.test(f.name) && !f.name.startsWith('.'))
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

          availableImages = sortedEntries.map((f, i) => {
            const fp = path.join(folderPath, f.name);
            const ext = path.extname(f.name).toLowerCase().replace('.', '') || 'png';
            const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
            const fileUrl = `http://127.0.0.1:${PORT}/condo-image-file?path=${encodeURIComponent(fp)}`;
            return {
              id: `avail-${i + 1}`,
              index: i + 1,
              filename: f.name,
              mime_type: mime,
              full_path: fp,
              url: fileUrl,
              data_url: fileUrl,
            };
          });
        } catch (scanErr) {
          console.warn('[COMPANION] Error reading available images in folder:', scanErr);
        }

        const resolvedImages = availableImages.length > 0 ? availableImages : images;

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          status: 'success',
          condo_query: condoName || matchedDir,
          matched_folder: matchedDir,
          folder_path: folderPath,
          base_dir: CONDO_BASE_DIR,
          images_found: resolvedImages.length,
          images: resolvedImages,
          available_images: availableImages,
        }));
      } catch (err) {
        console.error('[COMPANION] Error reading condo images:', err);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'error', message: err.message }));
      }
    };

    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          handleCondoRequest(
            parsed.condo_name || parsed.condoName || parsed.title || '',
            parsed.base_dir || parsed.target_folder,
            parsed.folder_path || parsed.folderPath
          );
        } catch (e) {
          handleCondoRequest('');
        }
      });
      return;
    } else {
      const q = url.searchParams.get('condo_name') || url.searchParams.get('condoName') || url.searchParams.get('folder') || url.searchParams.get('folder_name') || url.searchParams.get('q') || '';
      const customBase = url.searchParams.get('base_dir') || url.searchParams.get('target_folder') || '';
      const customFolder = url.searchParams.get('folder_path') || url.searchParams.get('folderPath') || '';
      return handleCondoRequest(q, customBase, customFolder);
    }
  }

  // ── Serve Condo Image File Stream with HTTP Caching ──
  if ((url.pathname === '/condo-image-file' || url.pathname === '/condo-image') && (req.method === 'GET' || req.method === 'HEAD')) {
    const filePath = url.searchParams.get('path');
    if (filePath && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const stat = fs.statSync(filePath);
      const ext = path.extname(filePath).toLowerCase().replace('.', '') || 'png';
      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': stat.size,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=86400',
      });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(filePath).pipe(res);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify({ error: 'Condo image not found' }));
  }

  // Preview all indexed condo directories
  if ((url.pathname === '/scan-condos' || url.pathname === '/condo-folders') && (req.method === 'GET' || req.method === 'POST')) {
    const customBase = url.searchParams.get('base_dir') || url.searchParams.get('target_folder') || '';
    let baseDir = CONDO_BASE_DIR;
    if (customBase && fs.existsSync(customBase)) {
      const resolved = path.resolve(customBase);
      const bname = path.basename(resolved).toLowerCase();
      if (bname === 'condo building') {
        baseDir = resolved;
      } else if (bname === 'desktop') {
        baseDir = CONDO_BASE_DIR;
      } else if (!isTopLevelDirectory(resolved)) {
        baseDir = resolved;
      }
    }
    if (!fs.existsSync(baseDir)) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ status: 'success', total_condos: 0, folders: [], base_dir: CONDO_BASE_DIR }));
    }
    const dirs = fs.readdirSync(baseDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name.toLowerCase() !== 'desktop')
      .map((d) => d.name);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      status: 'success',
      total_condos: dirs.length,
      folders: dirs,
      base_dir: CONDO_BASE_DIR,
    }));
  }

  // ── Native macOS Folder Picker ──
  if (url.pathname === '/pick-folder') {
    try {
      const selected = execSync(
        `osascript -e 'POSIX path of (choose folder with prompt "Select Base Folder")'`,
        { encoding: 'utf8', timeout: 60000 }
      ).trim().replace(/\/+$/, '');
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ status: 'ok', path: selected }));
    } catch (e) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ status: 'cancelled' }));
    }
  }

  // ── Serve a local image file by full path ──
  if (url.pathname === '/local-image' && (req.method === 'GET' || req.method === 'HEAD')) {
    const filePath = url.searchParams.get('path') || '';
    const ext = path.extname(filePath).toLowerCase();
    const allowedExts = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic']);
    if (!filePath || !allowedExts.has(ext) || !fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ error: 'Image not found' }));
    }
    const mimeMap = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.heic': 'image/heic',
    };
    try {
      const stat = fs.statSync(filePath);
      res.writeHead(200, {
        'Content-Type': mimeMap[ext] || 'application/octet-stream',
        'Content-Length': stat.size,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache',
      });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(filePath).pipe(res);
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ error: e.message }));
    }
  }

  // ── List images from a folder matching folderName inside basePath ──
  if (url.pathname === '/list-folder-images') {
    const handleListFolder = (params) => {
      try {
        const basePath = String(params.basePath || CONDO_BASE_DIR || '').trim();
        const rawFolderName = String(params.folderName || '').trim();
        const rawSubPath = String(params.subPath || '').trim().replace(/^\/+|\/+$/g, '');
        const maxCount = Number(params.maxCount);
        const limit = !isNaN(maxCount) && maxCount > 0 ? maxCount : 0;

        if (!basePath || !fs.existsSync(basePath)) {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          return res.end(JSON.stringify({ status: 'not_found', error: 'Base path does not exist', basePath, images: [] }));
        }

        let targetDir = '';
        let matchedFolder = '';
        if (!rawFolderName) {
          targetDir = basePath;
          matchedFolder = path.basename(basePath);
        } else {
          const direct = path.join(basePath, rawFolderName);
          if (fs.existsSync(direct) && fs.statSync(direct).isDirectory()) {
            targetDir = direct;
            matchedFolder = rawFolderName;
          } else {
            const entries = fs.readdirSync(basePath, { withFileTypes: true }).filter((d) => d.isDirectory());
            const needle = rawFolderName.toLowerCase();
            const exactCI = entries.find((d) => d.name.toLowerCase() === needle);
            const partial = exactCI || entries.find((d) => d.name.toLowerCase().includes(needle) || needle.includes(d.name.toLowerCase()));
            if (partial) {
              targetDir = path.join(basePath, partial.name);
              matchedFolder = partial.name;
            }
          }
        }

        if (!targetDir || !fs.existsSync(targetDir)) {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          return res.end(JSON.stringify({ status: 'not_found', error: `No folder matching "${rawFolderName}"`, basePath, folderName: rawFolderName, images: [] }));
        }

        if (rawSubPath) {
          const directSub = path.join(targetDir, rawSubPath);
          if (fs.existsSync(directSub) && fs.statSync(directSub).isDirectory()) {
            targetDir = directSub;
            matchedFolder = `${matchedFolder}/${rawSubPath}`;
          } else {
            const subEntries = fs.readdirSync(targetDir, { withFileTypes: true }).filter((d) => d.isDirectory());
            const subNeedle = rawSubPath.toLowerCase();
            const subMatch =
              subEntries.find((d) => d.name.toLowerCase() === subNeedle) ||
              subEntries.find((d) => d.name.toLowerCase().includes(subNeedle));
            if (subMatch) {
              targetDir = path.join(targetDir, subMatch.name);
              matchedFolder = `${matchedFolder}/${subMatch.name}`;
            }
          }
        }

        const imageExts = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
        const allFiles = fs
          .readdirSync(targetDir, { withFileTypes: true })
          .filter((f) => f.isFile() && !f.name.startsWith('.') && imageExts.has(path.extname(f.name).toLowerCase()))
          .map((f) => f.name)
          .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

        const selectedFiles = limit > 0 ? allFiles.slice(0, limit) : allFiles;
        const images = selectedFiles.map((name) => {
          const fullPath = path.join(targetDir, name);
          let size = 0;
          try { size = fs.statSync(fullPath).size; } catch {}
          return {
            name,
            path: fullPath,
            size,
            url: `http://127.0.0.1:${PORT}/local-image?path=${encodeURIComponent(fullPath)}`,
          };
        });

        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
          status: 'ok',
          basePath,
          matchedFolder,
          folderPath: targetDir,
          totalFound: allFiles.length,
          images,
        }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ status: 'error', error: e.message, images: [] }));
      }
    };

    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        try {
          handleListFolder(JSON.parse(body || '{}'));
        } catch {
          handleListFolder({});
        }
      });
      return;
    }
    return handleListFolder({
      basePath: url.searchParams.get('basePath'),
      folderName: url.searchParams.get('folderName'),
      subPath: url.searchParams.get('subPath'),
      maxCount: url.searchParams.get('maxCount'),
    });
  }

  // ── Open Folder directly in macOS Finder ──
  if ((url.pathname === '/open-folder' || url.pathname === '/reveal-folder')) {
    const handleOpen = (targetPath) => {
      const folderToOpen = targetPath || CONDO_BASE_DIR;
      if (folderToOpen && fs.existsSync(folderToOpen)) {
        try {
          execSync(`open "${folderToOpen}" 2>/dev/null`);
          res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          return res.end(JSON.stringify({ status: 'ok', folder: folderToOpen }));
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          return res.end(JSON.stringify({ status: 'error', message: e.message }));
        }
      }
      res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ error: 'Folder not found', folder: folderToOpen }));
    };

    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          handleOpen(parsed.folder || parsed.path || url.searchParams.get('folder') || url.searchParams.get('path'));
        } catch (e) {
          handleOpen(url.searchParams.get('folder') || url.searchParams.get('path'));
        }
      });
      return;
    } else {
      return handleOpen(url.searchParams.get('folder') || url.searchParams.get('path'));
    }
  }

  // Discovered Chrome Profiles on macOS
  if (url.pathname === '/profiles') {
    const profiles = getLocalChromeProfiles();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'success', profiles }));
  }

  // Open / Focus Chrome Profile
  if (url.pathname === '/open-profile' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const profileKey = payload.profile_key || 'Default';
        await focusChromeProfile(profileKey, payload.url || 'https://chatgpt.com/');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'success', message: `Profile ${profileKey} focused` }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', message: e.message }));
      }
    });
    return;
  }

  // Open a specific URL inside the correct Chrome Profile on macOS
  if (url.pathname === '/open-url' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const profileKey = payload.profile_key || 'Default';
        const targetURL = payload.url || '';
        if (!targetURL) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ status: 'error', message: 'Missing url' }));
        }
        // Open the URL in the correct Chrome profile on macOS
        await openChromeUrl(profileKey, targetURL);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'success', message: `URL opened in profile ${profileKey}`, url: targetURL }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', message: e.message }));
      }
    });
    return;
  }

  // Focus Profile and Tab Group (called when workflow arrives at External Browser node)
  if (url.pathname === '/focus-tab-group' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const profileKey = payload.profile_key || (registeredProfiles[0]?.profileKey) || 'Pro';
        const groupName = payload.group_name || 'Enhance Image';
        const tabId = payload.tab_id || '';
        const groupTabUrls = payload.group_tab_urls || payload.groupTabUrls || [];
        const defaultUrl = payload.url || payload.default_url || (groupTabUrls[0] || 'https://chatgpt.com/');
        const force = !!payload.force;
        const tabMode = payload.tab_mode || 'existing_tabs';
        const isHero = (groupName || '').toLowerCase().includes('hero');
        const workerCount = parseInt(payload.worker_count, 10) || (isHero ? 1 : 4);
        const reuseSessionTabs = payload.reuse_session_tabs !== false;

        await focusChromeTabGroup(profileKey, groupName, tabId, defaultUrl, groupTabUrls, force, tabMode, workerCount, reuseSessionTabs);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          status: 'success',
          message: `Profile "${profileKey}" and Tab Group "${groupName}" focused`,
        }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', message: e.message }));
      }
    });
    return;
  }

  // Active Tab & Browser Readiness Verification (used during workflow execution)
  if (url.pathname === '/verify-tab-group') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', async () => {
        try {
          const payload = JSON.parse(body || '{}');
          const profileKey = payload.profile_key || payload.profileKey || (registeredProfiles[0]?.profileKey) || 'Pro';
          const groupName = payload.group_name || payload.groupName || 'Enhance Image';
          const expectedUrls = payload.group_tab_urls || payload.groupTabUrls || payload.expected_urls || [];
          const autoLaunch = !!payload.auto_launch;
          const tabMode = payload.tab_mode || 'existing_tabs';
          const workerCount = parseInt(payload.worker_count, 10) || 4;

          let checkResult = await verifyChromeTabsOpen(profileKey, groupName, expectedUrls, tabMode, workerCount);

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'success', ...checkResult }));
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'error', message: e.message }));
        }
      });
      return;
    } else {
      // GET request
      const profileKey = url.searchParams.get('profile_key') || (registeredProfiles[0]?.profileKey) || 'Pro';
      const groupName = url.searchParams.get('group_name') || 'Enhance Image';
      const rawUrls = url.searchParams.getAll('urls') || [];
      const expectedUrls = rawUrls.length > 0 ? rawUrls : (url.searchParams.get('urls') ? url.searchParams.get('urls').split(',') : []);

      verifyChromeTabsOpen(profileKey, groupName, expectedUrls).then((checkResult) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'success', ...checkResult }));
      }).catch((e) => {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', message: e.message }));
      });
      return;
    }
  }

function mergeTabGroups(scannedGroups, liveGroups) {
  const result = [];
  const liveMap = new Map();

  for (const lg of (liveGroups || [])) {
    const title = (lg.title || lg.name || '').trim().toLowerCase();
    if (title) {
      liveMap.set(title, lg);
    }
  }

  for (const sg of (scannedGroups || [])) {
    const sgKey = (sg.name || '').trim().toLowerCase();
    let matchedLive = null;
    for (const [key, lg] of liveMap.entries()) {
      if (key === sgKey || key.includes(sgKey) || sgKey.includes(key)) {
        matchedLive = lg;
        liveMap.delete(key);
        break;
      }
    }

    if (matchedLive && Array.isArray(matchedLive.tabs) && matchedLive.tabs.length > 0) {
      result.push({
        id: String(matchedLive.id || sg.id),
        name: matchedLive.title || matchedLive.name || sg.name,
        color: matchedLive.color || sg.color,
        is_active: true,
        tabs_count: matchedLive.tabs.length,
        tabs: matchedLive.tabs.map((t, idx) => ({
          id: String(t.id || `tab-${idx + 1}`),
          title: t.title || 'Tab',
          url: t.url || '',
          is_chatgpt: !!t.isChatGPT || (t.url || '').includes('chatgpt.com'),
        })),
      });
    } else {
      result.push(sg);
    }
  }

  // Any additional live groups detected in Chrome
  for (const [, lg] of liveMap.entries()) {
    result.push({
      id: String(lg.id || 'group'),
      name: lg.title || lg.name || 'Group',
      color: lg.color || '#06B6D4',
      is_active: true,
      tabs_count: Array.isArray(lg.tabs) ? lg.tabs.length : 0,
      tabs: (lg.tabs || []).map((t, idx) => ({
        id: String(t.id || `tab-${idx + 1}`),
        title: t.title || 'Tab',
        url: t.url || '',
        is_chatgpt: !!t.isChatGPT || (t.url || '').includes('chatgpt.com'),
      })),
    });
  }

  return result;
}

  // ── Memorized Tabs Endpoints ──────────────────────────────────────────
  if (url.pathname === '/memorized-tabs' && req.method === 'GET') {
    const rawGroupName = url.searchParams.get('group_name') || 'Enhance IMG';
    const groupKey = rawGroupName.toLowerCase().trim();
    const tabs = memorizedTabsByGroup[groupKey] || [];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'success', group_name: rawGroupName, tabs }));
  }

  if (url.pathname === '/report-memorized-tabs' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const rawGroupName = payload.groupName || payload.group_name || 'Enhance IMG';
        const groupKey = rawGroupName.toLowerCase().trim();
        const tabs = Array.isArray(payload.tabs) ? payload.tabs : [];
        if (tabs.length > 0) {
          memorizedTabsByGroup[groupKey] = tabs;
          saveMemorizedTabsToDisk();
          console.log(`[COMPANION] 💾 Memorized ${tabs.length} tabs for "${rawGroupName}":`, tabs.map((t) => t.url || t.id).join(', '));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'success', saved: tabs.length }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', message: e.message }));
      }
    });
    return;
  }

  if (url.pathname === '/clear-memorized-tabs' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const rawGroupName = payload.groupName || payload.group_name || 'Enhance IMG';
        const groupKey = rawGroupName.toLowerCase().trim();
        delete memorizedTabsByGroup[groupKey];
        saveMemorizedTabsToDisk();
        pushPendingCommand({
          action: 'CLEAR_MEMORIZED_TABS',
          payload: { groupName: rawGroupName },
          created_at: new Date().toISOString(),
        });
        console.log(`[COMPANION] ✕ Cleared memorized tabs for "${rawGroupName}"`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'success', cleared: true }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', message: e.message }));
      }
    });
    return;
  }

  // ── Memorize and Retrieve Image -> Chat Thread URL Mapping ──────────
  if (url.pathname === '/image-threads' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache',
    });
    return res.end(JSON.stringify({ status: 'success', threads: memorizedImageThreads }));
  }

  if (url.pathname === '/image-threads' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const pos = payload.position || payload.index;
        const threadUrl = payload.threadUrl || payload.url;
        if (pos && threadUrl) {
          memorizedImageThreads[String(pos)] = {
            position: Number(pos),
            threadUrl,
            filename: payload.filename || '',
            listingCode: payload.listingCode || '',
            updatedAt: new Date().toISOString(),
          };
          saveImageThreadsToDisk();
          console.log(`[COMPANION] 📌 Memorized Thread URL for Image #${pos}: ${threadUrl}`);
        }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ status: 'success', threads: memorizedImageThreads }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  if (url.pathname === '/clear-image-threads' && req.method === 'POST') {
    memorizedImageThreads = {};
    saveImageThreadsToDisk();
    console.log('[COMPANION] ✕ Cleared memorized image thread mappings');
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify({ status: 'success', cleared: true }));
  }

  // Query live tab groups for a profile (profile-specific read from Chrome saved data + live extension groups)
  if (url.pathname === '/profile-groups' && req.method === 'GET') {
    const rawProfileName = url.searchParams.get('profile_name') || '';
    const rawProfileKey = url.searchParams.get('profile_key') || '';
    const profileName = rawProfileName.toLowerCase();
    const profileKey = rawProfileKey.toLowerCase();

    // 1. Scan configured and saved tab groups for this profile
    const scannedGroups = scanProfileGroups(rawProfileKey, rawProfileName);

    // 2. Fetch live open tab groups pushed by extension
    let liveGroups = [];
    if (rawProfileKey && liveTabGroupsByKey[rawProfileKey]) {
      liveGroups = liveTabGroupsByKey[rawProfileKey];
    } else {
      const found = registeredProfiles.slice().reverse().find((p) => {
        const pKey = (p.profileKey || p.profile_key || '').toLowerCase();
        const pName = (p.profileName || p.profile_name || p.displayName || '').toLowerCase();
        return (profileKey && pKey === profileKey) || (profileName && pName.includes(profileName));
      });
      if (found && Array.isArray(found.tabGroups)) {
        liveGroups = found.tabGroups;
      }
    }

    // 3. Fallback to live binary only if no extension groups and no scanned groups
    if (liveGroups.length === 0 && scannedGroups.length === 0) {
      const liveBinary = path.join(__dirname, 'chrome_live_tabs');
      if (fs.existsSync(liveBinary)) {
        try {
          const stdout = require('child_process').execFileSync(liveBinary, { encoding: 'utf8', timeout: 3000 });
          const parsed = JSON.parse(stdout);
          if (parsed && Array.isArray(parsed.groups) && parsed.groups.length > 0) {
            liveGroups = parsed.groups;
          }
        } catch (err) {
          console.warn('[COMPANION] Live Chrome binary query fallback:', err.message);
        }
      }
    }

    // 4. Merge: Always retain ALL profile tab groups (Enhance IMG, FB Hero, etc.),
    // updating any currently open groups with live Chrome tab IDs, titles, and active URLs.
    const groups = mergeTabGroups(scannedGroups, liveGroups);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'success', groups }));
  }

  // Register or Pair Chrome Extension — stores live tab group data keyed by profileKey
  if (url.pathname === '/pair-extension' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const rawPKey = (payload.profileKey || payload.profile_key || '').trim();
        const pKey = normalizeProfileKey(rawPKey);
        if (pKey) {
          lastPollTimeByProfile[pKey] = Date.now();
        }
        const entry = {
          ...payload,
          profileKey: pKey || rawPKey,
          paired_at: new Date().toISOString(),
        };
        registeredProfiles.push(entry);
        // Also update fast-lookup map so focusChromeTabGroup can find live data instantly
        if (pKey && Array.isArray(payload.tabGroups) && payload.tabGroups.length > 0) {
          const prevLive = liveTabGroupsByKey[pKey] || [];
          const liveMap = new Map();
          for (const g of prevLive) {
            const key = (g.title || g.name || '').toLowerCase().trim();
            if (key) liveMap.set(key, g);
          }
          for (const g of payload.tabGroups) {
            const key = (g.title || g.name || '').toLowerCase().trim();
            if (key) liveMap.set(key, g);
          }
          liveTabGroupsByKey[pKey] = Array.from(liveMap.values());
          console.log(`[COMPANION] Live tab groups updated for "${pKey}":`, liveTabGroupsByKey[pKey].map((g) => `${g.title || g.name}(${Array.isArray(g.tabs)?g.tabs.length:0})`).join(', '));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'success', paired: true }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', message: e.message }));
      }
    });
    return;
  }

  // ── Automation Alert Report (from extension worker when a tab encounters error/stops) ─
  if (url.pathname === '/automation-alert' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const alert = JSON.parse(body || '{}');
        alert.timestamp = Date.now();
        automationAlerts.unshift(alert);
        if (automationAlerts.length > 20) automationAlerts.pop();
        console.log(`[COMPANION] 🚨 Automation Alert (Tab #${alert.slotIndex || alert.tabId}):`, alert.message || alert.error);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ status: 'ok' }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // ── Get Automation Alerts (polled by frontend) ───────────────────────────
  if (url.pathname === '/automation-alerts' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify({ status: 'success', alerts: automationAlerts }));
  }

  // ── Automation Progress Report (from extension background worker) ─────────
  if (url.pathname === '/automation-progress' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      try {
        const data = JSON.parse(body || '{}');
        automationState = { ...automationState, ...data, updated_at: new Date().toISOString() };
        console.log(`[COMPANION] Automation progress: completed=${data.completed} remaining=${data.remaining}`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
      } catch (e) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // ── Automation Complete Report (from extension) ───────────────────────────
  if (url.pathname === '/automation-complete' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      try {
        const data = JSON.parse(body || '{}');
        automationState = { ...automationState, ...data, is_running: false, updated_at: new Date().toISOString() };
        console.log(`[COMPANION] ✓ Automation COMPLETE — ${data.completed} done, ${data.failed} failed`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
      } catch (e) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // ── Get Automation State (polled by frontend / backend) ──────────────────
  if (url.pathname === '/automation-status' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify({ status: 'success', automation: automationState, alerts: automationAlerts }));
  }

  // ── Requeue Command (called by extension when it receives a command for a different profile) ─
  if (url.pathname === '/requeue-command' && req.method === 'POST') {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      try {
        const { action, payload } = JSON.parse(body);
        const targetProfile = payload?.profileKey || payload?.profile_key || 'unknown';
        console.log(`[COMPANION] Re-queuing command "${action}" for profile "${targetProfile}" (returned by wrong extension instance)`);
        pushPendingCommand({ action, payload, created_at: new Date().toISOString() });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'requeued' }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // ── Start Automation (called by BoltHaven Go backend → companion → extension) ─
  if (url.pathname === '/start-automation' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        // payload: { profile_key, tab_ids, jobs, property_id }

        let { profile_key, tab_ids, jobs, property_id, listing_code } = payload;
        const safeListingCode = listing_code || payload.listingCode || (payload.property_metadata && payload.property_metadata.listing_code) || '';
        if (safeListingCode) lastActiveListingCode = safeListingCode;
        const safeTabIds = (tab_ids && tab_ids.length > 0) ? tab_ids : [1, 2, 3, 4];

        automationState = {
          is_running: true,
          property_id,
          total: (jobs || []).length,
          completed: 0,
          failed: 0,
          remaining: (jobs || []).length,
          started_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        // Forward to Chrome extension via runtime messaging
        // We use chrome.runtime.sendMessage from a Node helper script since
        // the companion is a Node.js process. We spawn a small helper that loads
        // the NativeMessaging bridge. As a simpler approach that works without native
        // messaging setup, we expose a /relay-to-extension API endpoint that the
        // popup.html / background.js polls every few seconds via fetch.
        const resolvedProf = normalizeProfileKey(profile_key);
        let safeGroupTabUrls = payload.group_tab_urls || payload.groupTabUrls || [];
        if (Array.isArray(safeGroupTabUrls) && safeGroupTabUrls.length > 0) {
          safeGroupTabUrls = safeGroupTabUrls.filter((u) => {
            if (!u) return false;
            if (resolvedProf !== 'Profile 2' && (u.includes('6ad49918') || u.includes('6ad49924') || u.includes('6ad4992a') || u.includes('6ad4992b'))) {
              return false;
            }
            return true;
          });
        }
        if (!safeGroupTabUrls || safeGroupTabUrls.length === 0) {
          safeGroupTabUrls = [
            'https://chatgpt.com/',
            'https://chatgpt.com/',
            'https://chatgpt.com/',
            'https://chatgpt.com/',
          ];
        }

        const effectiveCount = payload.worker_count || payload.workerCount || safeTabIds.length || 4;
        while (safeGroupTabUrls.length < effectiveCount) {
          safeGroupTabUrls.push('https://chatgpt.com/');
        }

        // Store the pending command for the extension to pick up when it polls.
        pushPendingCommand({
          action: 'START_AUTOMATION',
          payload: {
            profileKey: resolvedProf,
            tabIds: safeTabIds,
            jobs: (jobs || []).map((j) => ({
              ...j,
              listing_code: j.listing_code || safeListingCode,
            })),
            listingCode: safeListingCode,
            propertyId: property_id,
            groupName: payload.group_name || payload.groupName || 'Enhance IMG',
            groupTabUrls: safeGroupTabUrls,
            tabMode: payload.tab_mode || payload.tabMode || 'existing_tabs',
            workerCount: effectiveCount,
            reuseSessionTabs: payload.reuse_session_tabs !== undefined ? payload.reuse_session_tabs : (payload.reuseSessionTabs !== undefined ? payload.reuseSessionTabs : true),
          },
          created_at: new Date().toISOString(),
        });

        // Bring Chrome window to front to trigger tab activation and extension wake-up
        activateChromeProfile(resolvedProf, safeGroupTabUrls);

        const jobCount = (jobs || []).length;
        console.log(`[COMPANION] Queued START_AUTOMATION for ${jobCount} jobs on ${safeTabIds.length} tabs (property: ${property_id})`);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          status: 'success',
          message: `Automation queued: ${jobCount} images on ${safeTabIds.length} tabs`,
          property_id,
        }));
      } catch (e) {
        console.error('[COMPANION] Error in /start-automation:', e.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // ── Save Generated Image Directly to Disk ──────────────────────────────────
  if (url.pathname === '/save-generated-image' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const imageUrl = payload.url || '';
        let filename = (payload.filename || `fb_hero_${Date.now()}.png`).replace(/[\/\\]/g, '_').trim();
        const incomingListingCode = (payload.listingCode || payload.listing_code || lastActiveListingCode || '').trim();
        if (incomingListingCode) lastActiveListingCode = incomingListingCode;
        if (incomingListingCode) {
          if (filename.match(/^enhanced_(\d+)_/i)) {
            const pos = filename.match(/^enhanced_(\d+)_/i)[1];
            filename = `${incomingListingCode}-${pos}.png`;
          } else if (!filename.toLowerCase().includes(incomingListingCode.toLowerCase())) {
            filename = `${incomingListingCode}_${filename}`;
          }
        }
        const condoName = payload.condo_name || '';

        if (!imageUrl) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Missing image url' }));
        }

        console.log(`[COMPANION] 📥 Direct save request for generated image: ${filename} (URL: ${imageUrl.slice(0, 80)}...)`);

        // Target directories: ~/Downloads and temporary Canvas Cache (do NOT save permanently into project repository)
        const downloadsDir = path.join(os.homedir(), 'Downloads');
        const downloadFilePath = path.join(downloadsDir, filename);
        const canvasCacheFilePath = path.join(canvasCacheDir, filename);

        let buffer = null;
        if (imageUrl.startsWith('data:')) {
          const base64Data = imageUrl.replace(/^data:image\/\w+;base64,/, '');
          buffer = Buffer.from(base64Data, 'base64');
        } else if (imageUrl.startsWith('http:') || imageUrl.startsWith('https:')) {
          buffer = await new Promise((resolve, reject) => {
            const https = require('https');
            const httpMod = imageUrl.startsWith('https:') ? https : http;
            httpMod.get(imageUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (resp) => {
              if (resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location) {
                httpMod.get(resp.headers.location, (redResp) => {
                  const chunks = [];
                  redResp.on('data', (c) => chunks.push(c));
                  redResp.on('end', () => resolve(Buffer.concat(chunks)));
                  redResp.on('error', reject);
                });
                return;
              }
              const chunks = [];
              resp.on('data', (c) => chunks.push(c));
              resp.on('end', () => resolve(Buffer.concat(chunks)));
              resp.on('error', reject);
            }).on('error', reject);
          }).catch((err) => {
            console.warn('[COMPANION] HTTP image buffer fetch warning:', err.message);
            return null;
          });
        }

        if (buffer && buffer.length > 0) {
          try { fs.writeFileSync(downloadFilePath, buffer); } catch (e) {}
          try { fs.writeFileSync(canvasCacheFilePath, buffer); } catch (e) {}
          persistCanvasImage(canvasCacheFilePath, filename);
          console.log(`[COMPANION] ✓ Saved generated image:\n  - ${downloadFilePath} (${buffer.length} bytes)\n  - ${canvasCacheFilePath}`);

          // ONLY update twoStageState if this is an actual Hero image download, NOT a normal Enhance photo!
          const isHeroDownload = filename.toLowerCase().startsWith('fb_hero') || filename.toLowerCase().includes('hero') || (twoStageState && twoStageState.is_running && twoStageState.step === 'downloading_image');
          if (isHeroDownload) {
            const actualFilePath = fs.existsSync(downloadFilePath) ? downloadFilePath : canvasCacheFilePath;
            const heroStateUpdate = {
              is_running: false,
              step: 'completed',
              result_url: imageUrl,
              downloaded_file: filename,
              downloaded_file_path: actualFilePath,
              listing_code: incomingListingCode,
              downloaded_image_url: `http://127.0.0.1:${PORT}/hero-downloaded-image?file=${encodeURIComponent(filename)}&t=${Date.now()}`,
              updated_at: new Date().toISOString(),
            };
            twoStageState = { ...twoStageState, ...heroStateUpdate };

            // Determine matching group name from filename prefix
            const fLow = filename.toLowerCase();
            let inferredGroup = 'Facebook Hero IMG';
            if (fLow.includes('bolthaven') && fLow.includes('tiktok')) inferredGroup = 'BoltHaven Tiktok Hero IMG';
            else if (fLow.includes('dot') && fLow.includes('tiktok')) inferredGroup = 'Dot Tiktok Hero IMG';
            else if (fLow.includes('tiktok')) inferredGroup = 'TikTok Hero';

            twoStageStates[inferredGroup] = { ...(twoStageStates[inferredGroup] || {}), ...heroStateUpdate };
            twoStageStates['Facebook Hero IMG'] = { ...(twoStageStates['Facebook Hero IMG'] || {}), ...heroStateUpdate };
            twoStageStates['FB Hero'] = { ...(twoStageStates['FB Hero'] || {}), ...heroStateUpdate };

            for (const [k, v] of Object.entries(twoStageStates)) {
              if (v && (v.group_name || v.groupName || '').toLowerCase().includes('hero')) {
                twoStageStates[k] = { ...v, ...heroStateUpdate };
              }
            }
            console.log(`[COMPANION] 🌟 Updated two-stage hero state for "${inferredGroup}": ${filename}`);
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            status: 'success',
            download_path: downloadFilePath,
            processing_path: canvasCacheFilePath,
            size: buffer.length,
          }));
        } else {
          throw new Error('Empty image buffer received');
        }
      } catch (err) {
        console.warn('[COMPANION] Error saving generated image directly:', err.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // ── Save to Folder (Downloads Directory) ──────────────────────────────────
  if (url.pathname === '/save-to-folder' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const folderName = (payload.folder_name || 'Photos').replace(/[\/\\?%*:|"<>]/g, '_').trim();
        const files = Array.isArray(payload.files) ? payload.files : [];
        const customDir = payload.target_directory;

        let baseDir = path.join(os.homedir(), 'Downloads');
        if (customDir && customDir !== '/Downloads' && customDir !== 'Downloads') {
          if (customDir.startsWith('~/')) {
            baseDir = path.join(os.homedir(), customDir.slice(2));
          } else if (path.isAbsolute(customDir)) {
            baseDir = customDir;
          } else {
            baseDir = path.join(os.homedir(), customDir);
          }
        }

        const targetDir = path.join(baseDir, folderName);
        if (!fs.existsSync(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
        }

        let savedCount = 0;
        const usedFilenames = new Set();
        for (const file of files) {
          const rawFilename = file.filename || `photo_${Date.now()}_${savedCount + 1}.jpg`;
          const filename = path.basename(rawFilename.replace(/[\/\\?%*:|"<>]/g, '_'));
          const filePath = path.join(targetDir, filename);
          const data = file.data || file.url || '';

          let buffer = null;
          if (data.startsWith('data:')) {
            const base64Data = data.includes(',') ? data.split(',')[1] : data;
            buffer = Buffer.from(base64Data, 'base64');
          } else if (data.startsWith('/storage/')) {
            const localCandidate = path.join(__dirname, '../..', data);
            if (fs.existsSync(localCandidate)) {
              try { buffer = fs.readFileSync(localCandidate); } catch (_) {}
            }
            if (!buffer) {
              const fullHttp = `http://localhost:8085${data}`;
              buffer = await new Promise((resolve) => {
                http.get(fullHttp, (resp) => {
                  const chunks = [];
                  resp.on('data', (c) => chunks.push(c));
                  resp.on('end', () => resolve(Buffer.concat(chunks)));
                  resp.on('error', () => resolve(null));
                }).on('error', () => resolve(null));
              });
            }
          } else if (data.startsWith('http://') || data.startsWith('https://')) {
            buffer = await new Promise((resolve) => {
              const httpMod = data.startsWith('https:') ? https : http;
              httpMod.get(data, (resp) => {
                if (resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location) {
                  const redMod = resp.headers.location.startsWith('https:') ? https : http;
                  redMod.get(resp.headers.location, (redResp) => {
                    const chunks = [];
                    redResp.on('data', (c) => chunks.push(c));
                    redResp.on('end', () => resolve(Buffer.concat(chunks)));
                    redResp.on('error', () => resolve(null));
                  }).on('error', () => resolve(null));
                  return;
                }
                const chunks = [];
                resp.on('data', (c) => chunks.push(c));
                resp.on('end', () => resolve(Buffer.concat(chunks)));
                resp.on('error', () => resolve(null));
              }).on('error', () => resolve(null));
            });
          }

          if (buffer && buffer.length > 0) {
            // Validate real image format from magic bytes so macOS Finder QuickLook can generate thumbnail previews
            let realExt = '';
            if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
              realExt = 'png';
            } else if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
              realExt = 'jpg';
            } else if (buffer.length >= 12 && buffer.toString('utf8', 0, 4) === 'RIFF' && buffer.toString('utf8', 8, 12) === 'WEBP') {
              realExt = 'webp';
            }

            let correctedFilename = filename;
            if (realExt) {
              if (/\.(png|jpe?g|webp|gif)$/i.test(correctedFilename)) {
                correctedFilename = correctedFilename.replace(/\.(png|jpe?g|webp|gif)$/i, `.${realExt}`);
              } else {
                correctedFilename += `.${realExt}`;
              }
            }

            if (usedFilenames.has(correctedFilename)) {
              const ext = path.extname(correctedFilename);
              const base = path.basename(correctedFilename, ext);
              correctedFilename = `${base}_${savedCount + 1}${ext}`;
            }
            usedFilenames.add(correctedFilename);

            const targetFilePath = path.join(targetDir, correctedFilename);
            fs.writeFileSync(targetFilePath, buffer);
            savedCount++;
          }
        }

        try {
          exec(`open "${targetDir}"`);
        } catch (_) {}

        console.log(`[COMPANION] 📁 Successfully saved ${savedCount} photos into: ${targetDir}`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, folder_path: targetDir, saved_count: savedCount }));
      } catch (err) {
        console.error('[COMPANION] Error in /save-to-folder:', err);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  // ── Stop Automation ─────────────────────────────────────────────────────────
  if ((url.pathname === '/stop-automation' || url.pathname === '/stop-two-stage' || url.pathname === '/two-stage-stop') && req.method === 'POST') {
    pendingAutomationCommands = [];
    automationState = {
      ...automationState,
      is_running: false,
      updated_at: new Date().toISOString(),
    };
    const stoppedAt = new Date().toISOString();
    twoStageState = {
      ...twoStageState,
      is_running: false,
      step: 'stopped',
      error: 'Stopped by user',
      updated_at: stoppedAt,
    };
    for (const key of Object.keys(twoStageStates)) {
      if (twoStageStates[key]) {
        twoStageStates[key] = {
          ...twoStageStates[key],
          is_running: false,
          step: 'stopped',
          error: 'Stopped by user',
          updated_at: stoppedAt,
        };
      }
    }
    // Broadcast STOP_AUTOMATION to EVERY known profile so all browser windows/extensions halt immediately!
    const activeProfiles = new Set([
      ...Object.keys(lastPollTimeByProfile),
      ...registeredProfiles.map((p) => p.profileKey),
      'Profile 2',
      'Profile 14',
      'Default',
    ]);
    for (const pKey of activeProfiles) {
      if (pKey) {
        pendingAutomationCommands.push({
          action: 'STOP_AUTOMATION',
          payload: { profileKey: pKey },
          created_at: new Date().toISOString(),
        });
      }
    }
    pendingAutomationCommands.push({ action: 'STOP_AUTOMATION', payload: {}, created_at: new Date().toISOString() });
    console.log('[COMPANION] Stop automation command broadcasted to all profiles (twoStageState stopped)');
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify({ status: 'ok' }));
  }

  // ── Recover Missing Downloads on Demand ───────────────────────────────────
  if (url.pathname === '/recover-missing-images' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const normalized = {
          ...payload,
          propertyId: payload.propertyId || payload.property_id || '',
          listingCode: (payload.listingCode || payload.listing_code || '').trim(),
          property_id: payload.propertyId || payload.property_id || '',
          listing_code: (payload.listingCode || payload.listing_code || '').trim(),
          targetPositions: payload.targetPositions || payload.target_positions || [],
        };
        if (normalized.listingCode) lastActiveListingCode = normalized.listingCode;
        pushPendingCommand({
          action: 'RECOVER_MISSING_IMAGES',
          payload: normalized,
          created_at: new Date().toISOString(),
        });
        console.log('[COMPANION] 🔄 Queued RECOVER_MISSING_IMAGES command for extension:', normalized);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ status: 'queued', payload: normalized }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // ── Inspect ChatGPT DOM ──────────────────────────────────────────────────
  if (url.pathname === '/last-inspect' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(global.lastInspectResult || { status: 'none' }));
  }

  if (url.pathname === '/inspect-chatgpt' && req.method === 'GET') {
    global.lastInspectResult = null;
    pushPendingCommand({ action: 'INSPECT_CHATGPT', payload: {}, created_at: new Date().toISOString() });
    console.log('[COMPANION] Inspect ChatGPT command queued');
    let attempts = 0;
    while (attempts < 60 && !global.lastInspectResult) {
      await new Promise((r) => setTimeout(r, 200));
      attempts++;
    }
    const result = global.lastInspectResult || { error: 'Timeout waiting for inspect result' };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(result));
  }

  if (url.pathname === '/test-attach' && req.method === 'GET') {
    global.lastInspectResult = null;
    pushPendingCommand({ action: 'TEST_ATTACH', payload: {}, created_at: new Date().toISOString() });
    console.log('[COMPANION] Test Attach command queued');
    let attempts = 0;
    while (attempts < 60 && !global.lastInspectResult) {
      await new Promise((r) => setTimeout(r, 200));
      attempts++;
    }
    const result = global.lastInspectResult || { error: 'Timeout waiting for test attach result' };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(result));
  }

  if (url.pathname === '/test-send' && req.method === 'GET') {
    global.lastInspectResult = null;
    pushPendingCommand({ action: 'TEST_SETUP_AND_SEND', payload: {}, created_at: new Date().toISOString() });
    console.log('[COMPANION] Test Setup & Send command queued');
    let attempts = 0;
    while (attempts < 100 && !global.lastInspectResult) {
      await new Promise((r) => setTimeout(r, 200));
      attempts++;
    }
    const result = global.lastInspectResult || { error: 'Timeout waiting for test setup & send result' };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(result));
  }

  if (url.pathname === '/download-active-chatgpt-image' && req.method === 'POST') {
    global.lastInspectResult = null;
    pushPendingCommand({ action: 'DOWNLOAD_CURRENT_TAB_IMAGE', payload: {}, created_at: new Date().toISOString() });
    console.log('[COMPANION] Download current tab image command queued');
    let attempts = 0;
    while (attempts < 60 && !global.lastInspectResult) {
      await new Promise((r) => setTimeout(r, 200));
      attempts++;
    }
    const result = global.lastInspectResult || { error: 'Timeout waiting for download result' };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(result));
  }

  if (url.pathname === '/report-inspect' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        global.lastInspectResult = JSON.parse(body || '{}');
      } catch (e) {
        global.lastInspectResult = { raw: body };
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
    });
    return;
  }

  function getGeminiApiKey() {
    if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
    if (process.env.GOOGLE_AI_API_KEY) return process.env.GOOGLE_AI_API_KEY;
    try {
      const envPath = path.join(__dirname, '..', '..', '.env');
      if (fs.existsSync(envPath)) {
        const content = fs.readFileSync(envPath, 'utf8');
        const m = content.match(/^(?:GEMINI_API_KEY|GOOGLE_AI_API_KEY)=(.*)$/m);
        if (m && m[1]) return m[1].trim();
      }
    } catch (_) {}
    return '';
  }

  // ── High-Speed Native Gemini AI Copywriter ──────────────────────────────────
  if (url.pathname === '/generate-ai' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const key = payload.apiKey || payload.api_key || getGeminiApiKey();
        let model = payload.model || 'gemini-flash-lite-latest';
        if (model.includes('gemini-2.5') || model.includes('gemini-2.0') || model.includes('gemini-1.5')) {
          model = 'gemini-flash-lite-latest';
        }
        let prompt = payload.prompt || payload.template_text || payload.custom_prompt || '';
        const rawContent = payload.rawContent || payload.raw_content || '';
        const listingCode = payload.listingCode || payload.listing_code || '';

        if (listingCode) {
          const placeholderRegex =
            /\[(?:NEW\s+)?(?:RANDOM\s+)?CODE\]|\[(?:NEW\s+)?(?:GENERATED\s+)?CODE\]|\[(?:LISTING|PROPERTY)\s*CODE\]|\[(?:LISTING\s*ID|REF|CODE_FORMAT)\]|\{(?:NEW\s+)?(?:RANDOM\s+)?CODE\}|\{(?:LISTING|PROPERTY)\s*CODE\}|\<(?:NEW\s+)?(?:RANDOM\s+)?CODE\>|\[(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)\]|\{(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)\}|<(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)>/gi;
          prompt = prompt.replace(placeholderRegex, listingCode);

          prompt = prompt.replace(
            /((?:•\s*)?(?:Property\s*Code|Listing\s*Code|Unit\s*Code|Code|Ref|Listing\s*ID):\s*)(?:\[[^\]\r\n]*\]|N\/A|null|none|\.{3}|—|-)/gi,
            `$1${listingCode}`
          );

          prompt = prompt.replace(
            /(?:Always\s+include\s+one\s+newly\s+generated\s+property\s+code\.?)/gi,
            `Always use the authorized property code "${listingCode}". Do not invent or generate a different code.`
          );

          if (/(?:Property\s*Code|Listing\s*Code|Listing\s*ID|\bCode\b)/i.test(prompt)) {
            prompt = `${prompt}\n\n[Property Code Requirement: The authorized unique code for this listing is "${listingCode}". Whenever "Property Code" or "Code" is output, strictly use "${listingCode}". Do not generate or invent a different code.]`;
          }
        }

        const fullPrompt = `${prompt}\n\n=== SOURCE PROPERTY CONTENT ===\n${rawContent}`;
        const isJSONRequest = prompt.includes('JSON') || prompt.includes('headers') || prompt.includes('spreadsheet') || prompt.includes('parseable');

        let initialModel = payload.model || 'gemini-flash-lite-latest';
        if (initialModel.includes('gemini-2.5') || initialModel.includes('gemini-2.0') || initialModel.includes('gemini-1.5') || initialModel.includes('pro')) {
          initialModel = 'gemini-flash-lite-latest';
        }

        const modelsToTry = [initialModel, 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite', 'gemini-flash-latest']
          .filter((m, i, arr) => Boolean(m) && arr.indexOf(m) === i);

        let generatedText = null;
        let lastError = null;

        for (const candidateModel of modelsToTry) {
          try {
            const geminiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${candidateModel}:generateContent?key=${key}`;
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 60000);

            const aiResp = await fetch(geminiEndpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ parts: [{ text: isJSONRequest ? `${prompt}\n\n=== CONTENT ===\n${rawContent}` : fullPrompt }] }],
                generationConfig: {
                  maxOutputTokens: 8192,
                  temperature: 0.2,
                },
              }),
              signal: controller.signal,
            });
            clearTimeout(timeout);

            const data = await aiResp.json();
            if (aiResp.ok && data.candidates && data.candidates[0]?.content?.parts?.[0]?.text) {
              generatedText = data.candidates[0].content.parts[0].text.trim();
              console.log(`[COMPANION] /generate-ai succeeded with model: ${candidateModel}`);
              break;
            } else {
              lastError = data.error?.message || `HTTP ${aiResp.status}`;
              console.warn(`[COMPANION] /generate-ai model ${candidateModel} failed: ${lastError}`);
            }
          } catch (modelErr) {
            lastError = modelErr.message;
            console.warn(`[COMPANION] /generate-ai model ${candidateModel} error: ${modelErr.message}`);
          }
        }

        if (generatedText) {
          if (listingCode) {
            const placeholderRegex =
              /\[(?:NEW\s+)?(?:RANDOM\s+)?CODE\]|\[(?:NEW\s+)?(?:GENERATED\s+)?CODE\]|\[(?:LISTING|PROPERTY)\s*CODE\]|\[(?:LISTING\s*ID|REF|CODE_FORMAT)\]|\{(?:NEW\s+)?(?:RANDOM\s+)?CODE\}|\{(?:LISTING|PROPERTY)\s*CODE\}|\<(?:NEW\s+)?(?:RANDOM\s+)?CODE\>|\[(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)\]|\{(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)\}|<(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)>/gi;
            generatedText = generatedText.replace(placeholderRegex, listingCode);

            const propertyCodeLineRegex = /((?:•\s*)?(?:Property\s*Code|Listing\s*Code|Unit\s*Code):\s*)([^\r\n]+)/gi;
            generatedText = generatedText.replace(propertyCodeLineRegex, (match, prefix) => {
              return `${prefix}${listingCode}`;
            });

            generatedText = generatedText.replace(/(?:Code|Listing\s*Code|Listing\s*ID|Ref):\s*\[?(?:N\/A|null|none|\.{3}|—|-)\]?/gi, `Code: ${listingCode}`);
          }
          res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          return res.end(JSON.stringify({ success: true, generated_content: generatedText }));
        }

        res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ success: false, error: lastError || 'AI generation failed' }));
      } catch (err) {
        console.warn('[COMPANION] /generate-ai fallback notice:', err.message);
        res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({
          success: false,
          error: err.message,
        }));
      }
    });
    return;
  }

  // ── Proxy Image (bypass CORS & referer blocks from CDNs) ───────────────────
  if (url.pathname === '/proxy-image' && req.method === 'GET') {
    const targetUrl = url.searchParams.get('url');
    if (!targetUrl) {
      res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ error: 'Missing url parameter' }));
    }
    try {
      const client = targetUrl.startsWith('https') ? https : http;
      const proxyReq = client.get(targetUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        }
      }, (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 200, {
          'Content-Type': proxyRes.headers['content-type'] || 'image/jpeg',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=86400',
        });
        proxyRes.pipe(res);
      });
      proxyReq.on('error', (err) => {
        res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: err.message }));
      });
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // ── Reload Extension ─────────────────────────────────────────────────────────
  if (url.pathname === '/reload-extension' && req.method === 'POST') {
    pushPendingCommand({ action: 'RELOAD_EXTENSION', payload: {}, created_at: new Date().toISOString() });
    console.log('[COMPANION] Reload extension command queued');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'ok', message: 'Reload queued' }));
  }

  // ── Persistent Reference Image Storage (GET / POST / DELETE) ───────────────
  if (url.pathname === '/reference-image') {
    if (req.method === 'GET') {
      const refImg = loadPersistedReferenceImageFromDisk();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ status: 'ok', reference_image: refImg || '' }));
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        try {
          const payload = JSON.parse(body || '{}');
          if (payload.reference_image) {
            savePersistedReferenceImageToDisk(payload.reference_image, payload.box_id || '');
            console.log(`[COMPANION] 🖼️ Saved persistent FB Hero Reference Image (${Math.round(payload.reference_image.length / 1024)} KB)`);
          } else {
            deletePersistedReferenceImageFromDisk();
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ status: 'ok' }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: err.message }));
        }
      });
      return;
    }
    if (req.method === 'DELETE') {
      deletePersistedReferenceImageFromDisk();
      console.log('[COMPANION] 🗑️ Cleared persistent FB Hero Reference Image');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ status: 'ok' }));
    }
  }

  // ── Recover Currently Generated Hero Image from Active Tab ──
  if (url.pathname === '/recover-hero-image' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const condoName = payload.condo_name || (twoStageState?.condo_name) || '';
        const groupName = payload.group_name || payload.groupName || 'Facebook Hero IMG';
        const listingCode = payload.listing_code || payload.listingCode || '';
        console.log(`[COMPANION] 🛟 Requesting on-demand download of currently generated Hero image for "${condoName}" (${groupName})...`);
        pushPendingCommand({
          action: 'RECOVER_HERO_IMAGE',
          payload: { condoName, groupName, listingCode },
          created_at: new Date().toISOString(),
        });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ status: 'ok', message: 'Recovery command queued' }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // ── Two-Stage / Direct Staging Automation (FB Hero) ──
  if (url.pathname === '/start-two-stage-staging' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const profileKey = payload.profile_key || (registeredProfiles[0]?.profileKey) || 'Pro';
        const groupName = payload.group_name || 'BG Hero Generate';
        const condoName = payload.condo_name || payload.title || '';
        const initialPrompt = payload.initial_prompt || payload.prompt || '';
        const useRef = payload.use_reference_image !== false;
        if (payload.reference_image && typeof payload.reference_image === 'string') {
          savePersistedReferenceImageToDisk(payload.reference_image, payload.box_id || '');
        }
        let referenceImage = useRef
          ? (payload.reference_image || loadPersistedReferenceImageFromDisk() || null)
          : null;
        if (referenceImage && typeof referenceImage === 'string' && !referenceImage.startsWith('data:') && !referenceImage.startsWith('http')) {
          if (fs.existsSync(referenceImage)) {
            try {
              const ext = path.extname(referenceImage).toLowerCase().replace('.', '') || 'png';
              const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
              const buf = fs.readFileSync(referenceImage);
              referenceImage = `data:${mime};base64,${buf.toString('base64')}`;
            } catch (e) {}
          }
        }
        const useCondoImgs = payload.use_condo_images !== false;
        const customBase = payload.target_folder || payload.base_dir;
        const baseDir = (customBase && fs.existsSync(customBase)) ? customBase : CONDO_BASE_DIR;
        const skipTab1 = !!payload.skip_tab1 || payload.staging_mode === 'direct_tab2' || payload.worker_count === 1;
        const tabMode = payload.tab_mode || payload.worker_tab_mode || 'existing_tabs';
        const workerCount = skipTab1 ? 1 : (parseInt(payload.worker_count, 10) || 2);
        const reuseSessionTabs = payload.reuse_session_tabs !== false;

        // Ensure the connected Chrome Profile is open and focused with the right tab count (1 for Direct, 2 for 2-Stage)
        const resolvedProfileKey = normalizeProfileKey(profileKey);
        activateChromeProfile(resolvedProfileKey, 'https://chatgpt.com/');

        // Helper to resolve an image object into a full base64 data URL from local disk
        const resolveImageToDataUrl = (img, fallbackIndex = 1) => {
          let localPath = img.full_path && fs.existsSync(img.full_path) ? img.full_path : null;
          const rawUrl = typeof img.url === 'string' ? img.url : (typeof img.data_url === 'string' ? img.data_url : '');

          // 1. Check if rawUrl is already a real file path on disk
          if (!localPath && rawUrl && rawUrl.startsWith('/') && fs.existsSync(rawUrl)) {
            localPath = rawUrl;
          }

          // 2. Check if rawUrl has path= query parameter (e.g. /condo-image-file?path=...)
          if (!localPath && rawUrl && rawUrl.includes('path=')) {
            try {
              const u = new URL(rawUrl.startsWith('http') ? rawUrl : `http://127.0.0.1:9224${rawUrl}`);
              const p = u.searchParams.get('path');
              if (p && fs.existsSync(p)) {
                localPath = p;
              }
            } catch (e) {}
          }

          // 3. Search candidate storage directories using file name
          if (!localPath) {
            let fname = '';
            if (rawUrl && rawUrl.includes('file=')) {
              try {
                const u = new URL(rawUrl.startsWith('http') ? rawUrl : `http://127.0.0.1:9224${rawUrl}`);
                fname = u.searchParams.get('file') || '';
              } catch (e) {}
            }
            if (!fname && rawUrl && (rawUrl.includes('/storage/uploads/') || rawUrl.includes('/facebook-import/'))) {
              fname = path.basename(rawUrl.split('?')[0]);
            }
            if (!fname && img.filename) {
              fname = path.basename(img.filename);
            }

            const candidateNames = [fname, img.filename].filter(Boolean);
            const downloadsDir = path.join(os.homedir(), 'Downloads');
            const searchDirs = [downloadsDir, defaultProcessingDir, backendStorageEnhancedDir, canvasCacheDir];

            for (const name of candidateNames) {
              if (localPath) break;
              for (const dir of searchDirs) {
                const candidate = path.join(dir, name);
                if (fs.existsSync(candidate)) {
                  localPath = candidate;
                  break;
                }
              }
            }
          }

          if (localPath && fs.existsSync(localPath) && (!img.data_url || !img.data_url.startsWith('data:'))) {
            try {
              const ext = path.extname(localPath).toLowerCase().replace('.', '') || 'png';
              const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
              const buf = fs.readFileSync(localPath);
              return {
                ...img,
                index: img.index || fallbackIndex,
                full_path: localPath,
                data_url: `data:${mime};base64,${buf.toString('base64')}`,
              };
            } catch (e) {
              console.warn('[COMPANION] Error reading image to base64:', e.message);
            }
          }

          return {
            ...img,
            index: img.index || fallbackIndex,
            full_path: localPath || img.full_path || '',
            data_url: img.data_url || img.url || '',
          };
        };

        // Read local condo images (Attach ALL selected images, not just 3!)
        let condoImages = Array.isArray(payload.condo_images) && payload.condo_images.length > 0
          ? payload.condo_images.map((img, i) => resolveImageToDataUrl(img, i + 1))
          : [];

        // Read enhanced / interior images if provided
        const rawEnhanced = Array.isArray(payload.enhanced_images)
          ? payload.enhanced_images
          : (Array.isArray(payload.enhancedImages) ? payload.enhancedImages : []);
        const enhancedImages = rawEnhanced.map((img, i) => resolveImageToDataUrl(img, i + 1));
        let matchedDir = payload.matched_folder || '';
        if (condoImages.length === 0 && useCondoImgs && condoName) {
          let activeBase = CONDO_BASE_DIR;
          if (customBase && fs.existsSync(customBase)) {
            const resBase = path.resolve(customBase);
            const bname = path.basename(resBase).toLowerCase();
            if (bname === 'condo building') activeBase = resBase;
            else if (bname === 'desktop') activeBase = CONDO_BASE_DIR;
            else if (!isTopLevelDirectory(resBase)) activeBase = resBase;
          }

          if (
            customBase &&
            fs.existsSync(customBase) &&
            !isTopLevelDirectory(customBase) &&
            normalizeCondoName(path.basename(customBase)) === normalizeCondoName(condoName)
          ) {
            matchedDir = path.basename(customBase);
            condoImages = extractCondoImages123(customBase).map((img) => ({
              index: img.index,
              filename: img.filename,
              data_url: img.data_url,
            }));
          } else {
            matchedDir = findCondoDirectory(condoName, activeBase);
            if (!matchedDir && activeBase !== CONDO_BASE_DIR) {
              matchedDir = findCondoDirectory(condoName, CONDO_BASE_DIR);
            }
            if (matchedDir) {
              const folderPath = path.join(activeBase, matchedDir);
              if (!isTopLevelDirectory(folderPath)) {
                condoImages = extractCondoImages123(folderPath).map((img) => ({
                  index: img.index,
                  filename: img.filename,
                  data_url: img.data_url,
                }));
              }
            }
          }
        }

        console.log(`[COMPANION] 🚀 Staging Command Prepared for "${condoName}":`);
        console.log(`  - Reference image present: ${!!referenceImage}`);
        console.log(`  - Condo images count: ${condoImages.length} (${condoImages.map((i) => i.filename || i.index).join(', ')})`);
        console.log(`  - Matched directory: ${matchedDir || 'none'}`);
        console.log(`  - Direct Staging (1 tab): ${skipTab1}`);

        const nodeId = payload.node_id || payload.nodeId || '';
        const prefix = payload.prefix || (groupName.toLowerCase().includes('tiktok') ? 'tiktok_hero' : 'fb_hero');
        const incomingListingCode = (payload.listing_code || payload.listingCode || lastActiveListingCode || '').trim();
        if (incomingListingCode) lastActiveListingCode = incomingListingCode;

        const initialStagingState = {
          is_running: true,
          step: 'starting',
          condo_name: condoName,
          matched_folder: matchedDir || 'not found',
          images_attached: (referenceImage ? 1 : 0) + condoImages.length + enhancedImages.length,
          extracted_prompt: '',
          result_url: '',
          downloaded_file: '',
          node_id: nodeId,
          group_name: groupName,
          prefix: prefix,
          listing_code: incomingListingCode,
          error: null,
          started_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        if (nodeId) twoStageStates[nodeId] = initialStagingState;
        if (groupName) twoStageStates[groupName] = initialStagingState;
        twoStageState = initialStagingState;

        pushPendingCommand({
          action: 'START_TWO_STAGE_STAGING',
          payload: {
            profileKey: resolvedProfileKey,
            groupName,
            nodeId,
            prefix,
            listingCode: incomingListingCode,
            initialPrompt,
            referenceImage, // 1st: manual reference image
            condoImages,    // 2nd: condo / group photos
            enhancedImages, // 3rd: interior/enhanced images
            condoName,
            matchedFolder: matchedDir,
            skipTab1,
            tabMode,
            workerCount,
            reuseSessionTabs,
          },
          created_at: new Date().toISOString(),
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          status: 'success',
          message: `${skipTab1 ? 'Direct (1-Tab)' : 'Two-stage (2-Tab)'} Hero generation initiated for "${condoName}" in group "${groupName}"`,
          matched_folder: matchedDir,
          images_count: (referenceImage ? 1 : 0) + condoImages.length + enhancedImages.length,
          reference_image_present: !!referenceImage,
          tabs_used: workerCount,
        }));
      } catch (e) {
        console.error('[COMPANION] Error starting two-stage staging:', e);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  if (url.pathname === '/two-stage-status') {
    if (req.method === 'DELETE') {
      const delNodeId = url.searchParams.get('node_id');
      const delGroup = url.searchParams.get('group');
      if (delNodeId) delete twoStageStates[delNodeId];
      if (delGroup) delete twoStageStates[delGroup];
      if (!delNodeId && !delGroup) {
        twoStageStates = {};
        twoStageState = null;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ status: 'cleared', state: null }));
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        try {
          const update = JSON.parse(body || '{}');
          const nodeId = update.node_id || update.nodeId;
          const groupName = update.group_name || update.groupName;
          const condoName = update.condo_name || update.condoName;

          // If downloaded_file is provided, resolve it across ALL image candidate directories
          const rawFile = update.downloaded_file;
          if (rawFile) {
            const safeName = path.basename(rawFile);
            const found = findImageFileOnDisk(safeName);
            if (found) {
              update.downloaded_file = safeName;
              update.downloaded_file_path = found.path;
              update.downloaded_image_url = `http://127.0.0.1:${PORT}/hero-downloaded-image?file=${encodeURIComponent(safeName)}&t=${Date.now()}`;
              if (!update.condo_name && !condoName) {
                const m = safeName.match(/^fb_hero_([A-Za-z0-9_]+)_[A-Za-z0-9]+_\d+\.png$/i);
                if (m) {
                  update.condo_name = m[1].replace(/_+/g, ' ').trim();
                }
              }
            }
          }

          const existingState = (nodeId && twoStageStates[nodeId]) || (groupName && twoStageStates[groupName]) || twoStageState || {};
          const mergedState = { ...existingState, ...update, updated_at: new Date().toISOString() };

          if (nodeId) twoStageStates[nodeId] = mergedState;
          if (groupName) twoStageStates[groupName] = mergedState;
          twoStageState = mergedState;

          res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          res.end(JSON.stringify({ status: 'ok', twoStageState: mergedState }));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      return;
    } else {
      // GET request
      const reqNodeId = url.searchParams.get('node_id');
      const reqGroup = url.searchParams.get('group');
      const reqCondo = (url.searchParams.get('condo') || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      const reqListingCode = (url.searchParams.get('listing_code') || '').trim().toLowerCase();

      let state = (reqNodeId && twoStageStates[reqNodeId]) || (reqGroup && twoStageStates[reqGroup]) || null;
      if (!state && reqGroup) {
        const gLow = reqGroup.toLowerCase();
        state = Object.values(twoStageStates).find((s) => (s?.group_name || s?.groupName || '').toLowerCase() === gLow);
      }
      if (!state && reqCondo) {
        state = Object.values(twoStageStates).find((s) => {
          const sCondo = (s?.condo_name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          return sCondo && (sCondo.includes(reqCondo) || reqCondo.includes(sCondo));
        });
      }
      if (!state) {
        state = twoStageState;
      }

      // If a listing_code was requested, STRICTLY verify state matches this listing code!
      if (state && reqListingCode) {
        const stateCode = (state.listing_code || '').toLowerCase();
        const stateFile = (state.downloaded_file || '').toLowerCase();
        if (!stateCode.includes(reqListingCode) && !stateFile.includes(reqListingCode)) {
          // Stale state from another listing - ignore!
          state = null;
        }
      }

      // If a specific group was requested, strictly ensure state belongs to that group!
      if (state && reqGroup) {
        const reqGLow = reqGroup.toLowerCase();
        const stateGLow = (state.group_name || state.groupName || '').toLowerCase();
        if (stateGLow && !stateGLow.includes(reqGLow) && !reqGLow.includes(stateGLow)) {
          state = null;
        }
      }

      // Verify if current state matches the requested condo
      const stateCondoSanitized = (state?.condo_name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const stateFileSanitized = (state?.downloaded_file || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const isRecentState = state && state.downloaded_file && (
        !state.updated_at || (Date.now() - new Date(state.updated_at).getTime() < 30 * 60 * 1000)
      );
      const condoMatches = !reqCondo ||
        (stateCondoSanitized && (stateCondoSanitized.includes(reqCondo) || reqCondo.includes(stateCondoSanitized))) ||
        (stateFileSanitized && stateFileSanitized.includes(reqCondo)) ||
        (isRecentState && (!reqGroup || (state.group_name || state.groupName || '').toLowerCase().includes(reqGroup.toLowerCase().split(' ')[0])));

      // Verify state.downloaded_file matches reqGroup modality/brand (prevent cross-brand mismatch when multiple hero nodes run)
      const matchesRequestedGroupFile = (fileName) => {
        if (!fileName) return false;
        const lower = fileName.toLowerCase();
        if (!reqGroup) return true;
        const gLow = reqGroup.toLowerCase();
        if ((gLow.includes('facebook') || gLow.includes('fb')) && !gLow.includes('tiktok')) {
          return lower.includes('fb_hero') && !lower.includes('tiktok');
        }
        if (gLow.includes('bolthaven') && gLow.includes('tiktok')) {
          return lower.includes('bolthaven') && lower.includes('tiktok') && !lower.includes('dot_');
        }
        if (gLow.includes('dot') && gLow.includes('tiktok')) {
          return lower.includes('dot') && lower.includes('tiktok') && !lower.includes('bolthaven');
        }
        return true;
      };

      // If state already has downloaded_file and matches, verify file ACTUALLY exists on disk in ~/Downloads or canvasCache!
      if (state && state.downloaded_file && condoMatches && matchesRequestedGroupFile(state.downloaded_file)) {
        const found = findImageFileOnDisk(state.downloaded_file);
        if (found) {
          state.downloaded_file_path = found.path;
          state.downloaded_image_url = `http://127.0.0.1:${PORT}/hero-downloaded-image?file=${encodeURIComponent(found.name)}`;
        } else {
          // Deleted by user from Downloads! Do not resurrect!
          state.downloaded_file = '';
          state.downloaded_file_path = '';
          state.downloaded_image_url = '';
        }
      }

      // If state does not match the requested condo/listing/group, or is missing downloaded_file, scan candidate dirs for matching hero image
      if (!condoMatches || !state?.downloaded_file || !matchesRequestedGroupFile(state.downloaded_file) || !findImageFileOnDisk(state.downloaded_file)) {
        const allCandidateDirs = getAllImageCandidateDirs();
        const candidateFiles = [];
        for (const dir of allCandidateDirs) {
          try {
            if (!fs.existsSync(dir)) continue;
            const files = fs.readdirSync(dir);
            for (const f of files) {
              const lower = f.toLowerCase();
              if (!lower.endsWith('.png') && !lower.endsWith('.jpg') && !lower.endsWith('.webp')) continue;
              if (lower.startsWith('.')) continue;

              // If listing code requested, file MUST contain the listing code!
              if (reqListingCode && !lower.includes(reqListingCode)) {
                continue;
              }

              let isTargetType = false;
              if (reqGroup) {
                const gLow = reqGroup.toLowerCase();
                if (gLow.includes('facebook') || gLow.includes('fb')) {
                  isTargetType = lower.includes('fb_hero');
                } else if (gLow.includes('bolthaven') && gLow.includes('tiktok')) {
                  isTargetType = lower.includes('bolthaven') && lower.includes('tiktok');
                } else if (gLow.includes('dot') && gLow.includes('tiktok')) {
                  isTargetType = lower.includes('dot') && lower.includes('tiktok');
                } else {
                  isTargetType = lower.includes('hero');
                }
              } else {
                isTargetType = lower.includes('fb_hero') || lower.includes('hero');
              }

              if (isTargetType) {
                const fullP = path.join(dir, f);
                const stat = fs.statSync(fullP);
                // Strictly exclude ancient files from previous days/sessions (max 2 hours old)
                if (Date.now() - stat.mtimeMs > 2 * 60 * 60 * 1000) continue;
                const sanitized = lower.replace(/[^a-z0-9]/g, '');
                const matchesCondo =
                  !reqCondo ||
                  sanitized.includes(reqCondo) ||
                  (reqCondo.length >= 12 && sanitized.includes(reqCondo.slice(0, 12))) ||
                  Boolean(reqListingCode && lower.includes(reqListingCode));
                if (matchesCondo) {
                  candidateFiles.push({ name: f, path: fullP, mtime: stat.mtimeMs });
                }
              }
            }
          } catch (e) {}
        }

        if (candidateFiles.length > 0) {
          candidateFiles.sort((a, b) => b.mtime - a.mtime);
          const best = candidateFiles[0];
          const m = best.name.match(/(?:fb_hero_|hero_)([A-Za-z0-9_]+)_[A-Za-z0-9]+_\d+\.png$/i);
          const extractedCondo = m ? m[1].replace(/_+/g, ' ').trim() : (state?.condo_name || reqCondo);
          state = {
            ...(state || {}),
            group_name: reqGroup || state?.group_name || '',
            listing_code: reqListingCode || state?.listing_code || '',
            condo_name: extractedCondo,
            downloaded_file: best.name,
            downloaded_file_path: best.path,
            downloaded_image_url: `http://127.0.0.1:${PORT}/hero-downloaded-image?file=${encodeURIComponent(best.name)}&t=${Date.now()}`,
            is_running: false,
            step: 'completed',
          };
          if (reqNodeId) twoStageStates[reqNodeId] = state;
          if (reqGroup) twoStageStates[reqGroup] = state;
          twoStageState = state;
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ status: 'success', state: state || null }));
    }
  }

  // ── Serve Downloaded Enhanced Image (Permanent Multi-Tier Storage) ──
  if (url.pathname === '/downloaded-image' && (req.method === 'GET' || req.method === 'HEAD')) {
    const rawFile = url.searchParams.get('file') || '';
    const safeName = path.basename(rawFile);
    const downloadsDir = path.join(os.homedir(), 'Downloads');

    // Check multiple persistent storage locations; prioritize the NEWEST copy on disk
    const candidatePaths = [
      safeName ? path.join(downloadsDir, safeName) : '',
      safeName ? path.join(defaultProcessingDir, safeName) : '',
      safeName ? path.join(canvasCacheDir, safeName) : '',
      safeName ? path.join(backendStorageEnhancedDir, safeName) : '',
    ].filter(Boolean);

    const existingCandidates = candidatePaths
      .filter((p) => fs.existsSync(p))
      .map((p) => ({ path: p, stat: fs.statSync(p) }))
      .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);

    let targetPath = existingCandidates.length > 0 ? existingCandidates[0].path : '';

    // If still not found, search inside all persistent directories for case-insensitive match
    if (!targetPath && safeName) {
      const matchInDir = (dir) => {
        try {
          if (!fs.existsSync(dir)) return null;
          const files = fs.readdirSync(dir);
          const found = files.find((f) => f.toLowerCase() === safeName.toLowerCase());
          return found ? path.join(dir, found) : null;
        } catch { return null; }
      };
      targetPath = matchInDir(downloadsDir) || matchInDir(defaultProcessingDir) || matchInDir(canvasCacheDir) || matchInDir(backendStorageEnhancedDir) || '';
    }

    if (!targetPath || !fs.existsSync(targetPath)) {
      res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ error: 'Image not found on disk' }));
    }

    // If the newest file is in Downloads or Processing, make sure persistent cache and backend are synced
    if (targetPath && (targetPath.includes('/Downloads/') || targetPath.includes('/Processing/'))) {
      persistCanvasImage(targetPath, safeName);
    }

    const stat = fs.statSync(targetPath);
    const ext = path.extname(targetPath).toLowerCase().replace('.', '') || 'png';
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': stat.size,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
      'Last-Modified': stat.mtime.toUTCString(),
      'ETag': `"${stat.size}-${Math.round(stat.mtimeMs)}"`,
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(targetPath).pipe(res);
    return;
  }

  // ── Clear Canvas Session & Automation State ──
  if (url.pathname === '/clear-canvas' && req.method === 'POST') {
    lastActiveListingCode = '';
    automationAlerts = [];
    automationState = {
      is_running: false,
      property_id: null,
      total: 0,
      completed: 0,
      failed: 0,
      remaining: 0,
      stopped_slots: [],
      updated_at: new Date().toISOString(),
    };
    twoStageStates = {};
    twoStageState = null;

    // Delete temporary cached result images from project storage and canvas cache!
    try {
      if (fs.existsSync(canvasCacheDir)) {
        const files = fs.readdirSync(canvasCacheDir);
        for (const f of files) {
          try { fs.unlinkSync(path.join(canvasCacheDir, f)); } catch (_) {}
        }
      }
      if (fs.existsSync(backendStorageEnhancedDir)) {
        const files = fs.readdirSync(backendStorageEnhancedDir);
        for (const f of files) {
          try { fs.unlinkSync(path.join(backendStorageEnhancedDir, f)); } catch (_) {}
        }
      }
    } catch (e) {
      console.warn('[COMPANION] Error clearing cached files on clear-canvas:', e.message);
    }
    console.log('[COMPANION] 🧹 Cleared active canvas session, reset states, and deleted temporary files from project storage.');
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify({ status: 'ok', cleared: true }));
  }

  // ── List All Downloaded Enhanced Images (Persistent Canvas Scan) ──
  if (url.pathname === '/enhanced-images' && req.method === 'GET') {
    try {
      const reqPropertyId = url.searchParams.get('property_id');
      const reqListingCode = (url.searchParams.get('listing_code') || '').trim();
      const downloadsDir = path.join(os.homedir(), 'Downloads');

      // Auto-persist: if any enhanced images are in ~/Downloads, immediately copy to temporary canvasCacheDir
      try {
        if (fs.existsSync(downloadsDir)) {
          const dlFiles = fs.readdirSync(downloadsDir);
          for (const f of dlFiles) {
            const lower = f.toLowerCase();
            if (!lower.endsWith('.png') && !lower.endsWith('.jpg') && !lower.endsWith('.jpeg') && !lower.endsWith('.webp')) continue;
            if (f.match(/^enhanced_(\d+)_/i) || f.match(/[-_](\d+)\.(?:png|jpg|jpeg|webp)$/i)) {
              persistCanvasImage(path.join(downloadsDir, f), f);
            }
          }
        }
      } catch (e) {}

      // Scan locations: downloadsDir (user source of truth), canvasCacheDir, defaultProcessingDir (do NOT use project repo directory)
      const dirsToScan = [downloadsDir, canvasCacheDir, defaultProcessingDir].filter((d) => fs.existsSync(d));
      
      // Step 1: Collect all candidate enhanced files with metadata
      const allCandidates = [];

      for (const dir of dirsToScan) {
        try {
          const files = fs.readdirSync(dir);
          for (const f of files) {
            const lower = f.toLowerCase();
            if (!lower.endsWith('.png') && !lower.endsWith('.jpg') && !lower.endsWith('.jpeg') && !lower.endsWith('.webp')) continue;
            // Exclude hero images completely from enhanced images list
            if (lower.startsWith('fb_hero') || lower.includes('hero')) continue;

            let pos = 0;
            let listingPrefix = '';
            const mEnhanced = f.match(/^enhanced_(\d+)_/i);
            const mPrefixCode = f.match(/^([A-Za-z0-9]+(?:-[A-Za-z0-9]+)+)[-_](\d+)\.(?:png|jpg|jpeg|webp)$/i);
            const mSimpleCode = f.match(/[-_](\d{1,2})\.(?:png|jpg|jpeg|webp)$/i);

            if (mEnhanced) {
              pos = parseInt(mEnhanced[1], 10);
            } else if (mPrefixCode) {
              listingPrefix = mPrefixCode[1];
              pos = parseInt(mPrefixCode[2], 10);
            } else if (mSimpleCode) {
              pos = parseInt(mSimpleCode[1], 10);
            } else {
              continue;
            }

            const fullPath = path.join(dir, f);
            const stat = fs.statSync(fullPath);
            allCandidates.push({
              filename: f,
              fullPath,
              stat,
              pos: pos > 0 ? pos : 1,
              listingPrefix,
            });
          }
        } catch (e) {}
      }

      // Step 2: Determine active listing filter:
      // STRICT SESSION ISOLATION:
      // If reqListingCode is requested, only match that listing code!
      // If no listing code requested, only use lastActiveListingCode if automation was active.
      let activeListingFilter = (reqListingCode || '').trim();
      if (!activeListingFilter && lastActiveListingCode && automationState.is_running) {
        activeListingFilter = lastActiveListingCode.trim();
      }

      // Sync with ~/Downloads:
      // If ~/Downloads currently holds files for activeListingFilter, ~/Downloads is the user source of truth!
      // If the user deleted any file from ~/Downloads, remove it from cache and backend storage so it is not resurrected!
      let dlListingFiles = [];
      if (activeListingFilter && fs.existsSync(downloadsDir)) {
        try {
          const allDl = fs.readdirSync(downloadsDir);
          dlListingFiles = allDl.filter((f) => {
            const lower = f.toLowerCase();
            return (
              (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.webp')) &&
              lower.includes(activeListingFilter.toLowerCase())
            );
          });

          if (dlListingFiles.length > 0) {
            const dlFileSet = new Set(dlListingFiles.map((f) => f.toLowerCase()));
            const cacheDirs = [backendStorageEnhancedDir, canvasCacheDir, defaultProcessingDir].filter((d) => fs.existsSync(d));
            for (const cDir of cacheDirs) {
              try {
                const cFiles = fs.readdirSync(cDir);
                for (const cf of cFiles) {
                  const cfLower = cf.toLowerCase();
                  if (cfLower.includes(activeListingFilter.toLowerCase())) {
                    if (!dlFileSet.has(cfLower)) {
                      // Deleted by user from ~/Downloads! Unlink from cache
                      try {
                        fs.unlinkSync(path.join(cDir, cf));
                        console.log(`[COMPANION] 🗑️ Cleaned up deleted enhanced image from cache: ${cf}`);
                      } catch (e) {}
                    }
                  }
                }
              } catch (e) {}
            }
          }
        } catch (e) {}
      }

      if (!activeListingFilter && !reqPropertyId) {
        // No listing code or property specified, and no active automation — return empty!
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache',
        });
        return res.end(JSON.stringify({
          status: 'success',
          count: 0,
          images: [],
        }));
      }

      const seenPositions = new Map(); // pos -> imgObj

      for (const item of allCandidates) {
        const { filename: f, fullPath, stat, pos, listingPrefix } = item;
        if (!fs.existsSync(fullPath)) continue;
        const lower = f.toLowerCase();

        if (activeListingFilter) {
          const filterLower = activeListingFilter.toLowerCase();
          // Must match the active listing code (either by prefix or containing string)
          if (listingPrefix) {
            if (listingPrefix.toLowerCase() !== filterLower) continue;
          } else if (!lower.includes(filterLower)) {
            if (!reqPropertyId || !lower.includes(reqPropertyId.toLowerCase())) continue;
          }

          // If ~/Downloads has files for this listing, but this file is NOT in Downloads, skip it!
          if (dlListingFiles.length > 0) {
            const isPresentInDownloads = dlListingFiles.some((dlf) => dlf.toLowerCase() === lower);
            if (!isPresentInDownloads) {
              continue;
            }
          }
        } else if (reqPropertyId && !f.includes(reqPropertyId)) {
          continue;
        }

        const imgObj = {
          filename: f,
          path: fullPath,
          full_path: fullPath,
          size: stat.size,
          size_bytes: stat.size,
          mtime: stat.mtimeMs,
          position: pos,
          url: `http://127.0.0.1:${PORT}/downloaded-image?file=${encodeURIComponent(f)}&t=${Math.round(stat.mtimeMs)}`,
          backend_url: `http://localhost:8085/storage/uploads/facebook-import/enhanced/${encodeURIComponent(f)}?t=${Math.round(stat.mtimeMs)}`,
        };

        const key = imgObj.position;
        const existing = seenPositions.get(key);
        // Prefer matching listing prefix over generic enhanced_X, or newer mtime
        if (!existing || (item.listingPrefix && !existing.listingPrefix) || stat.mtimeMs > existing.mtime) {
          seenPositions.set(key, imgObj);
        }
      }

      const sortedImages = Array.from(seenPositions.values()).sort((a, b) => a.position - b.position);
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache',
      });
      return res.end(JSON.stringify({
        status: 'success',
        count: sortedImages.length,
        images: sortedImages,
      }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ error: err.message, images: [] }));
    }
  }

  // ── Delete Specific Enhanced Image (called when user clicks trash icon on card) ──
  if ((url.pathname === '/delete-enhanced-image' || url.pathname === '/delete-image') && (req.method === 'POST' || req.method === 'DELETE')) {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const filename = payload.filename || url.searchParams.get('file') || '';
        const position = payload.position || url.searchParams.get('position');
        const listingCode = (payload.listingCode || payload.listing_code || url.searchParams.get('listing_code') || '').trim();

        const safeName = filename ? path.basename(filename) : '';
        const allDirs = [
          path.join(os.homedir(), 'Downloads'),
          backendStorageEnhancedDir,
          canvasCacheDir,
          defaultProcessingDir,
        ].filter((d) => fs.existsSync(d));

        let deletedCount = 0;
        for (const d of allDirs) {
          try {
            if (safeName) {
              const target = path.join(d, safeName);
              if (fs.existsSync(target)) {
                try {
                  fs.unlinkSync(target);
                  deletedCount++;
                } catch (e) {}
              }
            }
            if (listingCode && position) {
              const files = fs.readdirSync(d);
              for (const f of files) {
                if (f.toLowerCase().includes(listingCode.toLowerCase()) && f.match(new RegExp(`[-_]${position}\\.(?:png|jpg|jpeg|webp)$`, 'i'))) {
                  try {
                    fs.unlinkSync(path.join(d, f));
                    deletedCount++;
                  } catch (e) {}
                }
              }
            }
          } catch (e) {}
        }

        console.log(`[COMPANION] 🗑️ Explicitly deleted enhanced image ${safeName || `${listingCode}-${position}`} (${deletedCount} files removed)`);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ status: 'success', deleted: deletedCount }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // ── Clear Canvas Images (called when user explicitly resets/cleans canvas) ──
  if ((url.pathname === '/clear-canvas-images' || url.pathname === '/reset-canvas-images') && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        let reqListingCode = '';
        try {
          const parsed = JSON.parse(body || '{}');
          if (parsed.listing_code) reqListingCode = String(parsed.listing_code).trim();
        } catch (_) {}

        twoStageState = null;
        const codeToPurge = reqListingCode || lastActiveListingCode || '';
        lastActiveListingCode = '';
        automationState = {
          is_running: false,
          current_step: 'idle',
          total_steps: 0,
          completed: 0,
          failed: 0,
          message: 'Canvas cleared',
        };

        if (fs.existsSync(CANVAS_ENHANCED_MANIFEST)) {
          try { fs.unlinkSync(CANVAS_ENHANCED_MANIFEST); } catch (e) {}
        }
        if (fs.existsSync(REFERENCE_IMAGE_CACHE_FILE)) {
          try { fs.unlinkSync(REFERENCE_IMAGE_CACHE_FILE); } catch (e) {}
        }

        let deletedCount = 0;

        // 1. Clear canvasCacheDir completely
        if (fs.existsSync(canvasCacheDir)) {
          const files = fs.readdirSync(canvasCacheDir);
          for (const f of files) {
            try {
              fs.unlinkSync(path.join(canvasCacheDir, f));
              deletedCount++;
            } catch (e) {}
          }
        }

        // 2. Clear defaultProcessingDir images (enhanced and hero files, png/jpg/jpeg/webp)
        if (fs.existsSync(defaultProcessingDir)) {
          const files = fs.readdirSync(defaultProcessingDir);
          for (const f of files) {
            const lower = f.toLowerCase();
            if (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.webp')) {
              try {
                fs.unlinkSync(path.join(defaultProcessingDir, f));
                deletedCount++;
              } catch (e) {}
            }
          }
        }

        // 3. Clear backendStorageEnhancedDir completely
        if (fs.existsSync(backendStorageEnhancedDir)) {
          const files = fs.readdirSync(backendStorageEnhancedDir);
          for (const f of files) {
            try {
              fs.unlinkSync(path.join(backendStorageEnhancedDir, f));
              deletedCount++;
            } catch (e) {}
          }
        }

        // 4. If a specific listing_code was provided or recorded, also purge matching files from ~/Downloads
        const downloadsDir = path.join(os.homedir(), 'Downloads');
        if (codeToPurge && fs.existsSync(downloadsDir)) {
          try {
            const dlFiles = fs.readdirSync(downloadsDir);
            for (const f of dlFiles) {
              if (f.toLowerCase().includes(codeToPurge.toLowerCase())) {
                try {
                  fs.unlinkSync(path.join(downloadsDir, f));
                  deletedCount++;
                } catch (e) {}
              }
            }
          } catch (e) {}
        }

        console.log(`[COMPANION] 🧹 Cleared canvas images cache and storage upon user request (${deletedCount} files deleted, purged code: "${codeToPurge || 'none'}")`);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ status: 'success', message: 'Canvas images cache cleared', deleted: deletedCount }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // ── Serve Downloaded Hero Image ──
  if (url.pathname === '/hero-downloaded-image' && (req.method === 'GET' || req.method === 'HEAD')) {
    const rawFile = url.searchParams.get('file') || (twoStageState && twoStageState.downloaded_file) || '';
    const safeName = path.basename(rawFile);
    const downloadsDir = path.join(os.homedir(), 'Downloads');

    const heroCandidates = [
      safeName ? path.join(canvasCacheDir, safeName) : '',
      safeName ? path.join(backendStorageEnhancedDir, safeName) : '',
      safeName ? path.join(defaultProcessingDir, safeName) : '',
      safeName ? path.join(downloadsDir, safeName) : '',
    ].filter(Boolean);

    let targetPath = heroCandidates.find((p) => fs.existsSync(p)) || '';

    if (!targetPath) {
      for (const d of [canvasCacheDir, backendStorageEnhancedDir, defaultProcessingDir, downloadsDir]) {
        try {
          if (!fs.existsSync(d)) continue;
          const files = fs.readdirSync(d)
            .filter((f) => (f.toLowerCase().startsWith('fb_hero') || f.toLowerCase().includes('hero') || f.toLowerCase().includes('tiktok')) && (f.toLowerCase().endsWith('.png') || f.toLowerCase().endsWith('.jpg') || f.toLowerCase().endsWith('.webp')))
            .map((f) => ({ name: f, path: path.join(d, f), mtime: fs.statSync(path.join(d, f)).mtimeMs }))
            .sort((a, b) => b.mtime - a.mtime);
          if (files.length > 0) {
            targetPath = files[0].path;
            break;
          }
        } catch (e) {}
      }
    }

    if (!targetPath || !fs.existsSync(targetPath)) {
      res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify({ error: 'Hero image not found on disk' }));
    }

    const stat = fs.statSync(targetPath);
    const ext = path.extname(targetPath).toLowerCase().replace('.', '') || 'png';
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': stat.size,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(targetPath).pipe(res);
    return;
  }

  // ── Reveal Downloaded File in macOS Finder ──
  if (url.pathname === '/reveal-file' && (req.method === 'POST' || req.method === 'GET')) {
    const rawFile = url.searchParams.get('file') || (twoStageState && twoStageState.downloaded_file) || '';
    const safeName = path.basename(rawFile);
    const downloadsDir = path.join(os.homedir(), 'Downloads');
    let targetPath = safeName ? path.join(downloadsDir, safeName) : (twoStageState?.downloaded_file_path || '');
    if (!fs.existsSync(targetPath)) {
      targetPath = path.join(defaultProcessingDir, safeName);
    }
    if (!fs.existsSync(targetPath)) {
      try {
        const files = fs.readdirSync(downloadsDir)
          .filter((f) => f.toLowerCase().startsWith('fb_hero') && f.toLowerCase().endsWith('.png'))
          .map((f) => ({ name: f, path: path.join(downloadsDir, f), mtime: fs.statSync(path.join(downloadsDir, f)).mtimeMs }))
          .sort((a, b) => b.mtime - a.mtime);
        if (files.length > 0) {
          targetPath = files[0].path;
        }
      } catch (e) {}
    }

    if (fs.existsSync(targetPath)) {
      try {
        execSync(`open -R "${targetPath}" 2>/dev/null`);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        return res.end(JSON.stringify({ status: 'ok', file: targetPath }));
      } catch (e) {}
    }
    res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify({ error: 'File not found' }));
  }

  // ── Current Target Profile Query (called by extension to verify identity) ─
  if (url.pathname === '/current-profile' && req.method === 'GET') {
    // Return the most recently focused profile key — but DON'T fall back to a hardcoded profile.
    // Extensions should detect their own identity via email or chrome.storage; this is a last resort.
    const detectedKey = lastFocusTabGroupKey ? lastFocusTabGroupKey.split('-')[0].trim() : '';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      status: 'ok',
      profileKey: detectedKey || '', // Empty string — let the extension handle the unidentified case
    }));
  }

  // ── Poll for Pending Extension Command (called by the extension background on an interval) ─
  if (url.pathname === '/poll-command' && req.method === 'GET') {
    const rawClientKey = url.searchParams.get('profile_key') || '';
    const clientKey = rawClientKey ? normalizeProfileKey(rawClientKey) : '';

    if (clientKey) {
      lastPollTimeByProfile[clientKey] = Date.now();
    }

    if (pendingAutomationCommands.length > 0) {
      // Find a command targeted for this specific client profile, or untargeted command.
      // STRICT PROFILE ISOLATION:
      // If a command specifies a profileKey (START_AUTOMATION, START_TWO_STAGE_STAGING, FOCUS_GROUP, etc.),
      // it MUST ONLY be dispatched to the matching profile! Never dispatch Profile 2's commands to Profile 14 or vice versa!
      let cmdIndex = pendingAutomationCommands.findIndex((c) => {
        if (!c || !c.payload) return true;
        const targetRaw = c.payload.profileKey || c.payload.profile_key || '';
        // Untargeted commands (no profile specified) can go to any extension
        if (!targetRaw) return true;
        const targetKey = normalizeProfileKey(targetRaw);
        // If targetKey is specified, it MUST match this polling extension's clientKey
        return Boolean(clientKey && targetKey === clientKey);
      });

      if (cmdIndex !== -1) {
        const cmd = pendingAutomationCommands.splice(cmdIndex, 1)[0];
        console.log(`[COMPANION] Dispatched command "${cmd.action}" to client profile "${clientKey || 'any'}" (targeted: ${cmd.payload?.profileKey || 'all'})`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'command', command: cmd }));
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'idle' }));
  }

  // ── Materialize dispatch image URLs to local file paths (for CDP DOM.setFileInputFiles) ──
  if (url.pathname === '/dispatch-image/materialize' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const imgs = Array.isArray(payload.images) ? payload.images : [];
        ensureDispatchImagesDir();
        const paths = [];

        for (let i = 0; i < imgs.length; i++) {
          const img = imgs[i] || {};
          if (img.localPath && fs.existsSync(img.localPath)) {
            paths.push(img.localPath);
            continue;
          }
          const rawUrl = String(img.url || '');
          // Check if it's already a /dispatch-image/<filename> URL
          const localMatch = rawUrl.match(/\/dispatch-image\/([^?/#]+)/);
          if (localMatch) {
            const candidate = path.join(DISPATCH_IMAGES_DIR, path.basename(localMatch[1]));
            if (fs.existsSync(candidate)) {
              paths.push(candidate);
              continue;
            }
          }
          if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
            try {
              const resp = await fetch(rawUrl);
              if (resp.ok) {
                const buf = Buffer.from(await resp.arrayBuffer());
                const ct = resp.headers.get('content-type') || 'image/jpeg';
                const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
                const fname = `mat_${Date.now()}_${i}.${ext}`;
                const fpath = path.join(DISPATCH_IMAGES_DIR, fname);
                fs.writeFileSync(fpath, buf);
                paths.push(fpath);
              }
            } catch (_) {}
          }
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'ok', paths }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'error', message: err.message }));
      }
    });
    return;
  }

  // ── Serve Externalized Dispatch Images ─────────────────────────────────
  if (url.pathname.startsWith('/dispatch-image/') && req.method === 'GET') {
    const filename = path.basename(url.pathname.slice('/dispatch-image/'.length));
    const filePath = path.join(DISPATCH_IMAGES_DIR, filename);
    if (!filename || !fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Image not found' }));
    }
    const ext = path.extname(filename).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache' });
    return fs.createReadStream(filePath).pipe(res);
  }

  // ── Social Post Dispatch Queue (Extension Join & Autofill) ──────────────
  if (url.pathname === '/dispatch-post' && req.method === 'GET') {
    const rawProfileKey = url.searchParams.get('profile_key') || '';
    const boxId = url.searchParams.get('box_id') || '';
    const includeAll = url.searchParams.get('all') === '1';
    const includeDone = url.searchParams.get('include_done') === '1';
    const normProfile = rawProfileKey ? normalizeProfileKey(rawProfileKey) : '';

    const rawItems = (includeAll
      ? dispatchQueue
      : dispatchQueue.filter((item) => {
          if (boxId && item.boxId && item.boxId === boxId) return true;
          if (normProfile && item.profileKey && normalizeProfileKey(item.profileKey) === normProfile) return true;
          if (!item.profileKey && !item.boxId) return true;
          return false;
        })
    ).filter((item) => includeDone || item.status !== 'done');

    // Keep distinct batch items per boxId (keyed by batchItemId or id), while still collapsing duplicate single dispatches
    const seenKeys = new Set();
    const items = rawItems
      .filter((item) => {
        const key = item.batchItemId
          ? `batch:${item.boxId || ''}:${item.batchItemId}`
          : (item.boxId ? `box:${item.boxId}` : `id:${item.id}`);
        if (seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
      })
      .sort((a, b) => {
        const aHasIdx = typeof a.batchIndex === 'number';
        const bHasIdx = typeof b.batchIndex === 'number';
        if (aHasIdx && bHasIdx && a.batchIndex !== b.batchIndex) {
          return a.batchIndex - b.batchIndex;
        }
        return 0;
      });

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(
      JSON.stringify({
        status: 'ok',
        items,
        totalCount: items.length,
      })
    );
  }

  if (url.pathname === '/dispatch-post' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const id = payload.id || `dispatch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const normalizedImages = Array.isArray(payload.images)
          ? payload.images.map((img, idx) => {
              const baseObj = typeof img === 'string'
                ? { id: `img_${idx}`, name: `image_${idx + 1}.jpg`, url: img, selected: true }
                : {
                    id: img.id || `img_${idx}`,
                    name: img.name || img.filename || `image_${idx + 1}.jpg`,
                    url: img.url || img.dataUrl || '',
                    dataUrl: img.dataUrl || '',
                    selected: img.selected !== false,
                  };
              return externalizeDispatchImage(baseObj, id, idx);
            })
          : [];

        const item = {
          id,
          boxId: payload.boxId || '',
          boxLabel: payload.boxLabel || payload.sourceLabel || 'Joined Post',
          profileKey: payload.profileKey || '',
          platform: payload.platform || 'auto', // 'meta' | 'tiktok' | 'auto'
          title: payload.title || '',
          description: payload.description || '',
          hashtags: Array.isArray(payload.hashtags) ? payload.hashtags : [],
          images: normalizedImages,
          batchSize: Number(payload.batchSize) || 5,
          nextBatchStart: Number(payload.nextBatchStart) || 0,
          batchItemId: payload.batchItemId || '',
          batchIndex: typeof payload.batchIndex === 'number' ? payload.batchIndex : null,
          batchRunId: payload.batchRunId || '',
          sourceUrl: payload.sourceUrl || '',
          listingCode: payload.listingCode || '',
          status: payload.status || 'ready',
          createdAt: payload.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        dispatchQueue = dispatchQueue.filter((x) => {
          if (x.id === id) return false;
          if (payload.clearBoxQueue && item.boxId && x.boxId === item.boxId) return false;
          if (item.batchItemId) {
            // Preserve sibling batch items for the same boxId; replace matching batchItemId or stale non-batch entry
            if (item.boxId && x.boxId === item.boxId && (!x.batchItemId || x.batchItemId === item.batchItemId)) {
              return false;
            }
            return true;
          }
          if (item.boxId && x.boxId && x.boxId === item.boxId) return false;
          return true;
        });
        if (typeof item.batchIndex === 'number') {
          dispatchQueue.push(item);
        } else {
          dispatchQueue.unshift(item);
        }
        if (dispatchQueue.length > 200) {
          dispatchQueue = dispatchQueue.slice(-200);
        }
        saveDispatchQueue(dispatchQueue);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'ok', item, totalCount: dispatchQueue.length }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'error', message: err.message }));
      }
    });
    return;
  }

  if (url.pathname === '/dispatch-post/ack' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const idx = dispatchQueue.findIndex((x) => {
          if (payload.id && x.id === payload.id) return true;
          if (payload.boxId && payload.batchItemId && x.boxId === payload.boxId && x.batchItemId === payload.batchItemId) return true;
          return false;
        });
        if (idx !== -1) {
          if (typeof payload.nextBatchStart === 'number') {
            dispatchQueue[idx].nextBatchStart = payload.nextBatchStart;
          }
          if (payload.status) {
            dispatchQueue[idx].status = payload.status;
          }
          if (payload.status === 'done') {
            dispatchQueue[idx].publishedAt = new Date().toISOString();
          }
          dispatchQueue[idx].updatedAt = new Date().toISOString();
          saveDispatchQueue(dispatchQueue);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'ok', item: idx !== -1 ? dispatchQueue[idx] : null }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'error', message: err.message }));
      }
    });
    return;
  }

  if (url.pathname === '/dispatch-post' && req.method === 'DELETE') {
    const id = url.searchParams.get('id');
    const boxId = url.searchParams.get('box_id');
    const profileKey = url.searchParams.get('profile_key');
    if (id) {
      dispatchQueue = dispatchQueue.filter((x) => x.id !== id);
    } else if (boxId) {
      dispatchQueue = dispatchQueue.filter((x) => x.boxId !== boxId);
    } else if (profileKey) {
      const norm = normalizeProfileKey(profileKey);
      dispatchQueue = dispatchQueue.filter((x) => !x.profileKey || normalizeProfileKey(x.profileKey) !== norm);
    } else {
      dispatchQueue = [];
    }
    saveDispatchQueue(dispatchQueue);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'ok', totalCount: dispatchQueue.length }));
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Endpoint not found' }));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[COMPANION] BoltHaven macOS Browser Companion running at http://0.0.0.0:${PORT} (listening on 127.0.0.1 and host.docker.internal)`);
  startDownloadWatcher();
});
