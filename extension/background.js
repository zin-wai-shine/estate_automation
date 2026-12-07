/**
 * BoltHaven Browser Companion — Background Service Worker
 *
 * Responsibilities:
 *  1. Tab group / tab discovery for the current Chrome profile
 *  2. Tab focusing on demand
 *  3. Multi-tab image processing orchestrator:
 *     - Receives a PROCESS_QUEUE message with a list of jobs & target tab IDs
 *     - Sends up to N jobs concurrently across the assigned ChatGPT tabs
 *     - Waits for each tab to complete or time-out
 *     - Marks each job complete via the backend API
 *     - Automatically advances to the next pending job when a tab finishes
 */

const COMPANION_URL = 'http://127.0.0.1:9224';
const BOLTHAVEN_URL = 'http://localhost:8085';
const sessionDownloadedFilenames = new Set();
const imageThreadMapping = new Map(); // pos -> { threadUrl, position, filename, listingCode, updatedAt }
let downloadSerialLock = Promise.resolve();

async function memorizeImageThread(position, threadUrl, filename = '', listingCode = '') {
  if (!position || !threadUrl) return;
  const pos = Number(position);
  imageThreadMapping.set(pos, {
    position: pos,
    threadUrl,
    filename,
    listingCode,
    updatedAt: new Date().toISOString(),
  });
  console.log(`[BOLTHAVEN EXT] 📌 Memorized Thread URL for Image #${pos}: ${threadUrl}`);

  // Also notify Node companion so it's persisted to disk
  fetch(`${COMPANION_URL}/image-threads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      position: pos,
      threadUrl,
      filename,
      listingCode,
    }),
  }).catch(() => {});
}

async function handleSerializedDownload(request) {
  // Acquire serial lock so downloads across all tabs happen in order
  const prevLock = downloadSerialLock;
  let release;
  downloadSerialLock = new Promise((resolve) => { release = resolve; });
  await prevLock;

  try {
    const rawFilename = request.filename || `enhanced_${Date.now()}.png`;
    const cleanFilename = rawFilename.replace(/[\/\\]/g, '_').trim();
    let targetUrl = request.url;

    console.log(`[BOLTHAVEN EXT] ⬇️ Serialized download processing for: ${cleanFilename}`);

    // If targetUrl is an HTTP(S) URL (like files.oaiusercontent.com), convert to base64 via extension background fetch!
    if (targetUrl && (targetUrl.startsWith('http:') || targetUrl.startsWith('https:'))) {
      try {
        console.log(`[BOLTHAVEN EXT] 📥 Fetching image data with extension host permissions: ${targetUrl.slice(0, 80)}...`);
        const resp = await fetch(targetUrl);
        if (resp.ok) {
          const ab = await resp.arrayBuffer();
          const bytes = new Uint8Array(ab);
          let binary = '';
          const chunkSize = 8192;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
          }
          const base64 = btoa(binary);
          const mime = resp.headers.get('content-type') || 'image/png';
          targetUrl = `data:${mime};base64,${base64}`;
          console.log(`[BOLTHAVEN EXT] ✓ Converted to data URL (${Math.round(targetUrl.length / 1024)} KB)`);
        }
      } catch (fetchErr) {
        console.warn('[BOLTHAVEN EXT] Direct background fetch note:', fetchErr.message);
      }
    }

    // Tier A: Save to Node Companion directly! (Guarantees immediate disk write to ~/Downloads, Processing, .canvas_cache, backend storage)
    let companionSaved = false;
    try {
      const compResp = await fetch(`${COMPANION_URL}/save-generated-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl, filename: cleanFilename }),
      });
      if (compResp.ok) {
        companionSaved = true;
        console.log(`[BOLTHAVEN EXT] ✓ Node Companion wrote ${cleanFilename} to disk directly!`);
      }
    } catch (compErr) {
      console.warn('[BOLTHAVEN EXT] Companion save warning:', compErr.message);
    }

    // Tier B: Fallback ONLY if Node Companion is completely unreachable
    let downloadId = null;
    if (!companionSaved) {
      try {
        downloadId = await new Promise((resolve) => {
          chrome.downloads.download(
            {
              url: targetUrl,
              filename: cleanFilename,
              saveAs: false,
              conflictAction: 'overwrite',
            },
            (id) => {
              if (chrome.runtime.lastError) {
                console.log('[BOLTHAVEN EXT] chrome.downloads note:', chrome.runtime.lastError.message);
                resolve(null);
              } else {
                resolve(id);
              }
            }
          );
        });
      } catch (dlErr) {
        console.warn('[BOLTHAVEN EXT] chrome.downloads fallback error:', dlErr.message);
      }
    }

    // Memorize the thread URL for this position if provided
    if (request.position && request.threadUrl) {
      memorizeImageThread(request.position, request.threadUrl, cleanFilename, request.listingCode);
    }

    // Settle delay between serial downloads
    await delay(500);

    return { success: Boolean(companionSaved || downloadId), filename: cleanFilename, downloadId, companionSaved };
  } finally {
    release();
  }
}

async function recoverMissingDownloads(payload = {}) {
  console.log('[BOLTHAVEN EXT] 🔄 Running Serial Recovery for Missing Downloads...');
  const propertyId = payload.propertyId || payload.property_id || '';
  const listingCode = (payload.listingCode || payload.listing_code || automation.listingCode || (automation.originalJobs?.[0]?.listing_code) || '').trim();
  const targetPositions = payload.targetPositions || payload.target_positions;

  // 1. Fetch currently downloaded enhanced images from companion
  let downloadedImages = [];
  try {
    const res = await fetch(`${COMPANION_URL}/enhanced-images?property_id=${encodeURIComponent(propertyId || '')}&listing_code=${encodeURIComponent(listingCode || '')}`);
    if (res.ok) {
      const data = await res.json();
      downloadedImages = data.images || [];
    }
  } catch (e) {}

  const downloadedPositions = new Set(downloadedImages.map((img) => img.position));

  // Determine expected positions
  let expectedPositions = targetPositions;
  if (!expectedPositions || expectedPositions.length === 0) {
    if (automation.originalJobs && automation.originalJobs.length > 0) {
      expectedPositions = automation.originalJobs.map((j) => j.original_position || j.index || 1);
    } else {
      try {
        const thRes = await fetch(`${COMPANION_URL}/image-threads`);
        if (thRes.ok) {
          const thData = await thRes.json();
          expectedPositions = Object.keys(thData.threads || {}).map(Number);
        }
      } catch (e) {}
    }
  }

  if (!expectedPositions || expectedPositions.length === 0) {
    return { success: true, missing: [], recovered: 0 };
  }

  const missingPositions = expectedPositions.filter((pos) => !downloadedPositions.has(pos)).sort((a, b) => a - b);

  if (missingPositions.length === 0) {
    console.log('[BOLTHAVEN EXT] ✓ All images are downloaded! No missing images.');
    return { success: true, missing: [], recovered: 0 };
  }

  console.log(`[BOLTHAVEN EXT] 🔍 Detected ${missingPositions.length} missing image(s): [${missingPositions.join(', ')}] (Listing: "${listingCode}")`);

  // 2. Fetch memorized threads from companion
  let threads = {};
  try {
    const thRes = await fetch(`${COMPANION_URL}/image-threads`);
    if (thRes.ok) {
      const thData = await thRes.json();
      threads = thData.threads || {};
    }
  } catch (e) {}

  let recoveredCount = 0;
  const stillMissing = [];

  for (const pos of missingPositions) {
    const threadInfo = threads[String(pos)] || imageThreadMapping.get(pos);
    const threadUrl = threadInfo?.threadUrl;

    console.log(`[BOLTHAVEN EXT] Checking missing Image #${pos}... (Thread: ${threadUrl || 'unknown'})`);

    const candidateTabIds = [];
    const allTabs = await chrome.tabs.query({});

    // STRICT THREAD MATCHING ONLY:
    // Only query a tab if that tab's URL matches the EXACT chat thread where Image #pos was generated!
    // NEVER query random other tabs in the group, because doing so steals another photo (e.g. Photo #4)
    // and wrongly renames it as Photo #pos (e.g. Photo #1)!
    if (threadUrl && (threadUrl.includes('chatgpt.com') || threadUrl.includes('chat.openai.com'))) {
      const cleanThreadBase = threadUrl.split('?')[0];
      const matchingTab = allTabs.find((t) => {
        const u = t.url || '';
        return u === threadUrl || (cleanThreadBase && u.includes(cleanThreadBase));
      });

      if (matchingTab) {
        candidateTabIds.push(matchingTab.id);
      } else {
        try {
          console.log(`[BOLTHAVEN EXT] Opening exact memorized thread tab for Image #${pos}: ${threadUrl}`);
          const newTab = await chrome.tabs.create({ url: threadUrl, active: false });
          candidateTabIds.push(newTab.id);
          await delay(3500);
        } catch (e) {
          console.warn(`[BOLTHAVEN EXT] Error opening memorized thread for Image #${pos}:`, e.message);
        }
      }
    }

    let downloaded = false;
    const effectiveFilename = threadInfo?.filename || (listingCode ? `${listingCode}-${pos}.png` : `enhanced_${pos}_${Date.now()}.png`);

    for (const cTabId of candidateTabIds) {
      try {
        await ensureContentScriptInjected(cTabId);
        await delay(300);

        // Ask the tab to find and download the enhanced image on screen!
        const dlRes = await new Promise((resolve) => {
          chrome.tabs.sendMessage(cTabId, {
            action: 'DOWNLOAD_CURRENT_ENHANCED_IMAGE',
            position: pos,
            listingCode: listingCode,
            filename: effectiveFilename,
          }, (res) => {
            if (chrome.runtime.lastError) resolve({ success: false, error: chrome.runtime.lastError.message });
            else resolve(res || { success: false });
          });
        });

        if (dlRes && dlRes.success) {
          downloaded = true;
          recoveredCount++;
          console.log(`[BOLTHAVEN EXT] ✓ Successfully recovered & downloaded Image #${pos} from tab ${cTabId}!`);
          break; // Stop querying other tabs once downloaded
        } else {
          console.log(`[BOLTHAVEN EXT] Tab ${cTabId} had no ready enhanced image for #${pos}:`, dlRes?.error);
        }
      } catch (tabErr) {
        console.warn(`[BOLTHAVEN EXT] Candidate tab ${cTabId} error for #${pos}:`, tabErr.message);
      }
    }

    if (!downloaded) {
      stillMissing.push(pos);
    }
  }

  notifyProgress();

  // If some images could not be downloaded from open tabs and explicitly requested to re-generate:
  if (stillMissing.length > 0 && payload.autoWorkMissing === true && automation.originalJobs && automation.originalJobs.length > 0) {
    const missingJobs = automation.originalJobs.filter((j) => {
      const p = j.original_position || j.index || 1;
      return stillMissing.includes(p);
    });
    if (missingJobs.length > 0) {
      console.log(`[BOLTHAVEN EXT] 🔁 Auto-queueing and running ${missingJobs.length} missing jobs: [${stillMissing.join(', ')}]...`);
      setTimeout(async () => {
        await startAutomation({
          ...(automation.lastPayload || {}),
          jobs: missingJobs,
          propertyId: payload.propertyId || automation.propertyId,
          listingCode: payload.listingCode || automation.listingCode,
          autoWorkMissing: false, // Guard against infinite loop
        });
      }, 1200);
    }
  }

  return { success: true, missing: stillMissing, recovered: recoveredCount };
}

// ─── Tab-group discovery ────────────────────────────────────────────────────

async function getTabGroupsWithTabs() {
  try {
    const groups = await chrome.tabGroups.query({});
    const tabs = await chrome.tabs.query({});

    const result = groups.map((g) => {
      const groupTabs = tabs
        .filter((t) => t.groupId === g.id)
        .map((t) => ({
          id: t.id,
          title: t.title || 'Untitled',
          url: t.url || '',
          favIconUrl: t.favIconUrl || '',
          isChatGPT: (t.url || '').includes('chatgpt.com'),
        }));

      return {
        id: g.id,
        title: g.title || 'Untitled Group',
        color: g.color || 'grey',
        collapsed: g.collapsed,
        tabs: groupTabs,
        tabsCount: groupTabs.length,
      };
    });

    // Enrich with memorized groups (Enhance IMG, FB Hero, TikTok Hero, etc.)
    try {
      const stored = await chrome.storage.local.get([MEMORIZED_TABS_STORAGE_KEY]);
      const map = stored[MEMORIZED_TABS_STORAGE_KEY] || {};
      for (const [key, memTabs] of Object.entries(map)) {
        if (!Array.isArray(memTabs) || memTabs.length === 0) continue;
        let groupTitle = key;
        if (key === 'enhance img') groupTitle = 'Enhance IMG';
        else if (key === 'fb hero') groupTitle = 'FB Hero';
        else {
          groupTitle = key.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
        }
        const exists = result.find((g) => (g.title || '').toLowerCase() === groupTitle.toLowerCase());
        if (!exists) {
          result.push({
            id: `mem-${key}`,
            title: groupTitle,
            color: getGroupColor(groupTitle),
            collapsed: false,
            is_memorized: true,
            tabsCount: memTabs.length,
            tabs: memTabs.map((m) => {
              const liveT = tabs.find((t) => t.id === m.id);
              return {
                id: m.id,
                title: (liveT && liveT.title) || m.title || `Worker Tab #${m.index || 1}`,
                url: (liveT && (liveT.url || liveT.pendingUrl)) || m.url || '',
                favIconUrl: liveT?.favIconUrl || '',
                isChatGPT: true,
                is_alive: Boolean(liveT),
              };
            }),
          });
        } else if (exists.tabs.length === 0) {
          exists.tabs = memTabs.map((m) => {
            const liveT = tabs.find((t) => t.id === m.id);
            return {
              id: m.id,
              title: (liveT && liveT.title) || m.title || `Worker Tab #${m.index || 1}`,
              url: (liveT && (liveT.url || liveT.pendingUrl)) || m.url || '',
              favIconUrl: liveT?.favIconUrl || '',
              isChatGPT: true,
              is_alive: Boolean(liveT),
            };
          });
          exists.tabsCount = exists.tabs.length;
        }
      }
    } catch (e) {}

    // Fallback: If tabs are ungrouped and no memorized groups yet, provide live ChatGPT tabs
    const chatGPTTabs = tabs.filter((t) => (t.url || '').includes('chatgpt.com'));
    if (result.length === 0 && chatGPTTabs.length > 0) {
      result.push({
        id: 'virtual-enhance',
        title: 'Enhance IMG',
        color: 'blue',
        collapsed: false,
        tabs: chatGPTTabs.slice(0, 4).map((t, idx) => ({
          id: t.id,
          title: t.title || `ChatGPT Worker #${idx + 1}`,
          url: t.url || '',
          favIconUrl: t.favIconUrl || '',
          isChatGPT: true,
          is_alive: true,
        })),
        tabsCount: Math.min(4, chatGPTTabs.length),
      });
    }

    return result;
  } catch (err) {
    console.warn('[BOLTHAVEN EXT] Warning discovering tab groups:', err.message);
    return [];
  }
}

// ─── Tab focusing ────────────────────────────────────────────────────────────

async function focusTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab) return false;
    await chrome.tabs.update(tabId, { active: true });
    if (tab.windowId) {
      await chrome.windows.update(tab.windowId, { focused: true });
    }
    return true;
  } catch (e) {
    console.warn('[BOLTHAVEN EXT] Warning focusing tab:', e.message);
    return false;
  }
}

// ─── Automation Engine ───────────────────────────────────────────────────────

/**
 * State for the running automation session.
 * Only one session runs at a time (per extension install = per Chrome profile).
 */
const automation = {
  isRunning: false,
  tabSlots: [],      // [{ tabId, busy: bool }]
  queue: [],         // pending job objects
  completedCount: 0,
  failedCount: 0,
  propertyId: null,
  onComplete: null,  // optional callback
};

let automationSessionId = 0;
let twoStageAborted = false;

// Group-scoped sessions and abort flags for multi-group parallel execution
const groupSessions = new Map();
const groupAborted = new Map();

function startGroupSession(groupKey = 'Enhance IMG') {
  const normKey = (groupKey || 'Enhance IMG').trim();
  const next = (groupSessions.get(normKey) || 0) + 1;
  groupSessions.set(normKey, next);
  groupAborted.set(normKey, false);
  automationSessionId = next;
  return next;
}

function getGroupSession(groupKey = 'Enhance IMG') {
  const normKey = (groupKey || 'Enhance IMG').trim();
  return groupSessions.get(normKey) || 0;
}

function isGroupSessionStopped(groupKey = 'Enhance IMG', sessionId) {
  const normKey = (groupKey || 'Enhance IMG').trim();
  if (groupAborted.get(normKey) === true) return true;
  const current = groupSessions.get(normKey);
  return current !== undefined && sessionId !== current;
}

async function stopGroupAutomation(groupKey = null) {
  if (groupKey) {
    const normKey = groupKey.trim();
    groupAborted.set(normKey, true);
    groupSessions.set(normKey, (groupSessions.get(normKey) || 0) + 1);
    if (automation.isRunning && (automation.groupName || 'Enhance IMG').trim() === normKey) {
      automation.isRunning = false;
      automation.queue = [];
      if (Array.isArray(automation.tabSlots)) {
        for (const slot of automation.tabSlots) {
          if (slot?.tabId) {
            chrome.tabs.sendMessage(slot.tabId, { action: 'STOP_TAB_JOB' }, () => {}).catch(() => {});
          }
        }
      }
    }
  } else {
    for (const key of groupSessions.keys()) {
      groupAborted.set(key, true);
      groupSessions.set(key, (groupSessions.get(key) || 0) + 1);
    }
    twoStageAborted = true;
    automation.isRunning = false;
    automation.queue = [];
    setupMutex = Promise.resolve();

    for (const [jobId, resolver] of pendingJobGenerations.entries()) {
      try { resolver({ success: false, error: 'Automation stopped by user' }); } catch (e) {}
    }
    pendingJobGenerations.clear();

    for (const [heroJobId, resolver] of pendingHeroGenerations.entries()) {
      try { resolver({ success: false, error: 'Automation stopped by user' }); } catch (e) {}
    }
    pendingHeroGenerations.clear();

    const allTabs = await chrome.tabs.query({}).catch(() => []);
    for (const t of allTabs) {
      if (t && t.id && (t.url || '').includes('chatgpt.com')) {
        chrome.tabs.sendMessage(t.id, { action: 'STOP_TAB_JOB' }, () => {}).catch(() => {});
      }
    }
  }
}

async function stopAllExtensionAutomation() {
  await stopGroupAutomation(null);
}

/** Send a job to a specific ChatGPT tab via the content script. */
function dispatchJobToTab(tabId, job) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, { action: 'PROCESS_TAB_JOB', job }, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ success: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(response || { success: false, error: 'No response from content script' });
      }
    });
  });
}

/** Ping a tab to see if the content script is alive. */
function pingTab(tabId) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, { action: 'PING_TAB' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        resolve(false);
      } else {
        resolve(true);
      }
    });
  });
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Wait until a tab has status === 'complete' (page finished loading) */
function waitForTabComplete(tabId, maxWaitMs = 25000) {
  return new Promise((resolve) => {
    const deadline = Date.now() + maxWaitMs;

    async function check() {
      try {
        const tab = await chrome.tabs.get(tabId);
        if (tab && tab.status === 'complete') {
          return resolve(true);
        }
      } catch (e) {
        return resolve(false);
      }
      if (Date.now() >= deadline) {
        return resolve(true);
      }
      setTimeout(check, 600);
    }

    check();
  });
}

/** Ensure a tab has the content script injected. Returns immediately if already alive. */
async function ensureContentScriptInjected(tabId) {
  // 1. Quick test: already alive?
  if (await pingTab(tabId)) return true;

  // Check if tab is stuck on Envoy / upstream gateway error
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const text = (document.body?.innerText || '').toLowerCase();
        return text.includes('upstream connect error') || text.includes('remote connection failure');
      },
    });
    if (results?.[0]?.result) {
      console.warn(`[BOLTHAVEN EXT] Tab ${tabId} has ChatGPT upstream connection error. Auto-reloading...`);
      await chrome.tabs.reload(tabId);
      await delay(2000);
    }
  } catch (e) {}

  // 2. Try immediate injection
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
    await delay(150);
    if (await pingTab(tabId)) return true;
  } catch (e) {}

  // 3. Tab might still be loading initial page, poll for up to 4s
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    await delay(300);
    if (await pingTab(tabId)) return true;
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content.js'],
      });
      await delay(150);
      if (await pingTab(tabId)) return true;
    } catch (e) {}
  }
  return false;
}

/**
 * Report a completed job to the BoltHaven backend.
 * This moves the job from READY_FOR_USER → COMPLETED.
 */
async function reportJobComplete(jobId, resultUrl) {
  try {
    const filename = `enhanced_${jobId}.png`;
    const localCompanionUrl = `http://127.0.0.1:9224/downloaded-image?file=${encodeURIComponent(filename)}`;
    const effectiveUrl = resultUrl && !resultUrl.startsWith('blob:') ? resultUrl : localCompanionUrl;
    await fetch(`${BOLTHAVEN_URL}/api/browser/jobs/${jobId}/complete-from-tab`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        result_url: effectiveUrl,
        completed_via: 'chatgpt_tab_automation',
      }),
    });
    console.log('[BOLTHAVEN EXT] Reported job complete:', jobId, '->', effectiveUrl);
  } catch (e) {
    console.warn('[BOLTHAVEN EXT] Failed to report job complete:', e.message);
  }
}

/**
 * Report a failed job to the backend.
 */
async function reportJobFailed(jobId, reason) {
  try {
    await fetch(`${BOLTHAVEN_URL}/api/browser/jobs/${jobId}/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
  } catch (e) {
    console.warn('[BOLTHAVEN EXT] Failed to report job failure:', e.message);
  }
}

// ─── Setup Phase Mutex ────────────────────────────────────────────────────────
// Ensures that only ONE tab is in the active focus + attach + send phase at a time (~3 seconds).
// As soon as that tab's image is sent and leaving composer, the lock is released so the
// next tab gets full focus. All tabs then generate concurrently in parallel!
let setupMutex = Promise.resolve();

function acquireAttachmentMutex(timeoutMs = 18000) {
  let release;
  let timer;
  const newLock = new Promise((resolve) => {
    release = () => {
      clearTimeout(timer);
      resolve();
    };
    timer = setTimeout(() => {
      console.warn('[BOLTHAVEN EXT] Attachment mutex auto-released after timeout');
      resolve();
    }, timeoutMs);
  });
  const prevLock = setupMutex;
  setupMutex = newLock;
  return prevLock.then(() => release);
}

// ─── Concurrent Job Generation Map ───────────────────────────────────────────
const pendingJobGenerations = new Map();

function waitForJobGeneration(jobId, timeoutMs = 360000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingJobGenerations.delete(jobId);
      resolve({ success: false, error: `Generation timed out after ${Math.round(timeoutMs / 1000)}s` });
    }, timeoutMs);

    pendingJobGenerations.set(jobId, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
  });
}

// ─── Concurrent Hero Generation Map (FB Hero) ───────────────────────────────────
const pendingHeroGenerations = new Map();

function waitForHeroGeneration(heroJobId, timeoutMs = 360000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingHeroGenerations.delete(heroJobId);
      resolve({ success: false, error: `Hero image generation timed out after ${Math.round(timeoutMs / 1000)}s` });
    }, timeoutMs);

    pendingHeroGenerations.set(heroJobId, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
  });
}

/** Pre-fetch an image from local backend or remote URL and convert to Base64 data URL */
async function fetchJobImageDataUrl(job) {
  if (!job) return null;
  if (job.image_data_url && typeof job.image_data_url === 'string' && job.image_data_url.startsWith('data:')) {
    return job.image_data_url;
  }
  const primary = job.source_file_path || job.source_file_url || '';
  const fallback = job.source_file_url || job.source_file_path || '';
  if (primary && typeof primary === 'string' && primary.startsWith('data:')) return primary;
  if (fallback && typeof fallback === 'string' && fallback.startsWith('data:')) return fallback;

  const candidates = [];

  if (primary && primary.includes('/storage/')) {
    candidates.push(primary.startsWith('/') ? `${BOLTHAVEN_URL}${primary}` : primary);
    const fname = primary.split('/').pop();
    if (fname) candidates.push(`${COMPANION_URL}/downloaded-image?file=${encodeURIComponent(fname)}`);
  }
  if (fallback && fallback.includes('/storage/')) {
    candidates.push(fallback.startsWith('/') ? `${BOLTHAVEN_URL}${fallback}` : fallback);
  }
  if (primary && !candidates.includes(primary)) {
    candidates.push(primary.startsWith('/') ? `${BOLTHAVEN_URL}${primary}` : primary);
  }
  if (fallback && !candidates.includes(fallback)) {
    candidates.push(fallback.startsWith('/') ? `${BOLTHAVEN_URL}${fallback}` : fallback);
  }

  for (const rawUrl of candidates) {
    if (rawUrl.startsWith('data:')) return rawUrl;
    try {
      console.log(`[BOLTHAVEN EXT] Pre-fetching image #${job.original_position || 1} for tab:`, rawUrl);
      const r = await fetch(rawUrl);
      if (!r.ok) continue;
      const arrayBuffer = await r.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      let binary = '';
      const chunkSize = 8192;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
      }
      const base64 = btoa(binary);
      const mimeType = r.headers.get('content-type') || (rawUrl.endsWith('.png') ? 'image/png' : 'image/jpeg');
      return `data:${mimeType};base64,${base64}`;
    } catch (e) {
      console.warn(`[BOLTHAVEN EXT] Pre-fetch candidate failed (${rawUrl}):`, e.message);
    }
  }
  return null;
}

/**
 * Completely reset a worker tab to a fresh https://chatgpt.com/ state.
 * Eradicates all leftover text, images, and attachments from previous runs.
 */
async function resetTabChatCleanly(tabId) {
  try {
    await chrome.tabs.update(tabId, { url: 'https://chatgpt.com/' });
    await waitForTabComplete(tabId, 15000);
    await delay(800);
    await ensureContentScriptInjected(tabId);
  } catch (e) {}
}

/**
 * Process one job on a given tab slot.
 * When done (success or fail), automatically picks the next pending job
 * from the shared queue and processes it on the same slot.
 */
async function reportAutomationAlert(alertObj) {
  try {
    await fetch(`${COMPANION_URL}/automation-alert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(alertObj),
    }).catch(() => {});
  } catch (e) {}
}

async function processSlot(slotIndex, sessionId, initialJob = null, groupKey = 'Enhance IMG') {
  const slot = automation.tabSlots[slotIndex];
  if (!slot) return;

  let nextJob = initialJob;

  while (automation.isRunning && !isGroupSessionStopped(groupKey, sessionId)) {
    const job = nextJob || automation.queue.shift();
    nextJob = null; // only use initialJob on first iteration
    if (!job) break;
    slot.busy = true;
    slot.currentJob = job;

    console.log(
      `[BOLTHAVEN EXT] Tab ${slot.tabId} → waiting for setup lock for Image #${job.original_position}...`
    );

    // 1. SEQUENTIAL SETUP & SEND (exclusive focus on this tab for ~3 seconds)
    const releaseLock = await acquireAttachmentMutex();
    try {
      if (!automation.isRunning || isGroupSessionStopped(groupKey, sessionId)) {
        slot.busy = false;
        slot.currentJob = null;
        return;
      }

      console.log(`[BOLTHAVEN EXT] Tab ${slot.tabId} → acquired setup lock! Focusing tab for Image #${job.original_position}...`);

      await focusTab(slot.tabId);
      await delay(400);

      await ensureContentScriptInjected(slot.tabId);
      if (!automation.isRunning || isGroupSessionStopped(groupKey, sessionId)) {
        slot.busy = false;
        slot.currentJob = null;
        return;
      }

      // Pre-fetch image Base64 data URL in background script so tab has zero CORS/mixed-content restrictions!
      let jobWithData = { ...job };
      try {
        const dataUrl = await fetchJobImageDataUrl(job);
        if (dataUrl) {
          jobWithData.image_data_url = dataUrl;
          console.log(`[BOLTHAVEN EXT] Image #${job.original_position || 1} pre-fetched successfully (${Math.round(dataUrl.length / 1024)} KB data URL)`);
        }
      } catch (imgErr) {
        console.log(`[BOLTHAVEN EXT] Pre-fetch image notice for Image #${job.original_position}:`, imgErr.message);
      }

      // Send SETUP_AND_SEND_JOB to the tab
      let setupRes = await new Promise((resolve) => {
        chrome.tabs.sendMessage(slot.tabId, { action: 'SETUP_AND_SEND_JOB', job: jobWithData }, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ success: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(res || { success: false, error: 'No response from tab setup' });
          }
        });
      });

      if (!setupRes || !setupRes.success) {
        throw new Error(setupRes?.error || 'Failed to setup and send image in ChatGPT tab');
      }

      console.log(`[BOLTHAVEN EXT] Tab ${slot.tabId} → Image #${job.original_position} sent! Releasing setup lock for next tab.`);
    } catch (setupErr) {
      console.warn(`[BOLTHAVEN EXT] ⚠️ Tab ${slot.tabId} setup error:`, setupErr.message);
      automation.failedCount++;
      await reportJobFailed(job.job_id, setupErr.message);

      // Alert the frontend immediately and STOP this failing tab so remaining tabs continue smoothly!
      await reportAutomationAlert({
        tabId: slot.tabId,
        slotIndex: slotIndex + 1,
        position: job.original_position || 1,
        error: setupErr.message,
        status: 'tab_failed',
        groupName: groupKey,
        message: `⚠️ Tab #${slotIndex + 1} stopped: Image #${job.original_position || 1} setup failed (${setupErr.message}). Other tabs will continue remaining images.`
      });

      slot.stopped = true;
      slot.busy = false;
      slot.currentJob = null;
      notifyProgress();
      break; // Exit slot loop!
    } finally {
      // RELEASE THE LOCK IMMEDIATELY SO NEXT TAB GETS FULL ATTENTION!
      releaseLock();
    }

    // 2. PARALLEL GENERATION & DOWNLOAD (happens in background while other tabs setup)
    console.log(`[BOLTHAVEN EXT] Tab ${slot.tabId} → generating Image #${job.original_position} in background...`);
    try {
      const genResult = await waitForJobGeneration(job.job_id, 360000);
      if (genResult && genResult.success) {
        automation.completedCount++;
        await reportJobComplete(job.job_id, genResult.result_url || '');
        console.log(`[BOLTHAVEN EXT] ✓ Job ${job.job_id} (Image #${job.original_position}) completed on tab ${slot.tabId}`);
        notifyProgress();
      } else {
        throw new Error(genResult?.error || 'Generation failed or timed out');
      }
    } catch (genErr) {
      automation.failedCount++;
      await reportJobFailed(job.job_id, genErr.message);
      console.warn(`[BOLTHAVEN EXT] ✗ Job ${job.job_id} failed on tab ${slot.tabId}:`, genErr.message);

      // Alert the frontend immediately and STOP this failing tab so remaining tabs continue smoothly!
      await reportAutomationAlert({
        tabId: slot.tabId,
        slotIndex: slotIndex + 1,
        position: job.original_position || 1,
        error: genErr.message,
        status: 'tab_failed',
        groupName: groupKey,
        message: `⚠️ Tab #${slotIndex + 1} stopped: Image #${job.original_position || 1} could not be downloaded (${genErr.message}). Other tabs will continue remaining images.`
      });

      slot.stopped = true;
      slot.busy = false;
      slot.currentJob = null;
      notifyProgress();
      break; // Exit slot loop!
    }

    slot.busy = false;
    slot.currentJob = null;

    // Stay in this chat thread so the next queue item continues in the existing conversation smoothly!
    // No reloading or navigating to New Chat!
    await delay(1500);
  }

  // Check if all slots have finished
  checkAndFinishAutomation(sessionId);
}

function checkAndFinishAutomation(sessionId) {
  const allDone = automation.tabSlots.every((s) => !s.busy) && automation.queue.length === 0;
  if (allDone && automation.isRunning && (sessionId === undefined || sessionId === automationSessionId)) {
    finishAutomation();
  }
}

function notifyProgress() {
  const total = automation.completedCount + automation.failedCount + automation.queue.length;
  const isAllDone = automation.queue.length === 0 && automation.tabSlots.every((s) => !s.busy);

  // Notify the companion service so the frontend can poll queue status
  fetch(`${COMPANION_URL}/automation-progress`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      property_id: automation.propertyId,
      completed: automation.completedCount,
      failed: automation.failedCount,
      remaining: automation.queue.length,
      total: total,
      is_running: !isAllDone,
    }),
  }).catch(() => {});

  if (isAllDone && automation.isRunning) {
    finishAutomation();
  }
}

function finishAutomation() {
  console.log(
    `[BOLTHAVEN EXT] Automation complete! ✓ ${automation.completedCount} done, ✗ ${automation.failedCount} failed`
  );
  automation.isRunning = false;

  // Notify companion
  fetch(`${COMPANION_URL}/automation-complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      property_id: automation.propertyId,
      completed: automation.completedCount,
      failed: automation.failedCount,
      is_running: false,
    }),
  }).catch(() => {});

  // Auto-recovery pass: if any jobs were not downloaded, attempt serial download recovery from memorized thread tabs!
  const expectedTotal = automation.originalJobs ? automation.originalJobs.length : 0;
  if (expectedTotal > 0 && automation.completedCount < expectedTotal) {
    console.log(`[BOLTHAVEN EXT] ⚠️ Expected ${expectedTotal} photos but completed ${automation.completedCount}. Triggering automatic missing download recovery...`);
    setTimeout(() => {
      recoverMissingDownloads({
        propertyId: automation.propertyId,
        listingCode: automation.listingCode,
        targetPositions: automation.originalJobs.map((j) => j.original_position || j.index || 1),
      }).catch((e) => console.warn('[BOLTHAVEN EXT] Auto-recovery note:', e.message));
    }, 2000);
  }
}

const ENHANCE_CHATGPT_DEFAULT_URLS = [
  'https://chatgpt.com/',
  'https://chatgpt.com/',
  'https://chatgpt.com/',
  'https://chatgpt.com/',
];

// Global lock to prevent concurrent calls to ensureTabGroupOpen from racing and creating duplicate tab groups
let isEnsuringGroupOpen = null;

// Remembers active worker tabs opened during this browser session
// Worker tabs are remembered PER GROUP NAME (so "FB Hero" and "Enhance IMG" never share tabs) and are
// persisted in chrome.storage.local, because the MV3 service worker is killed when idle and loses memory.
// Groups are NOT created in Chrome: these are normal tabs that the site simply remembers.
const SESSION_TABS_STORAGE_KEY = 'bolthavenSessionTabsByGroup';
const MEMORIZED_TABS_STORAGE_KEY = 'bolthavenMemorizedTabsV2';
const FRESH_CHAT_URL = 'https://chatgpt.com/';

function sessionKeyFor(groupName) {
  return String(groupName || 'default').toLowerCase().trim();
}

async function loadMemorizedTabs(groupName) {
  try {
    const stored = await chrome.storage.local.get([MEMORIZED_TABS_STORAGE_KEY]);
    const map = stored[MEMORIZED_TABS_STORAGE_KEY] || {};
    const key = sessionKeyFor(groupName);
    let list = map[key];
    if (Array.isArray(list) && list.length > 0) return list;

    for (const [k, v] of Object.entries(map)) {
      if (Array.isArray(v) && v.length > 0) {
        if (k.includes('facebook') && key.includes('facebook')) return v;
        if (k.includes('fb') && (key.includes('fb') || key.includes('facebook'))) return v;
      }
    }

    // Fallback: fetch persisted memorized tabs from Node Companion on disk
    const res = await fetch(`${COMPANION_URL}/memorized-tabs?group_name=${encodeURIComponent(groupName)}`).catch(() => null);
    if (res && res.ok) {
      const data = await res.json().catch(() => null);
      if (Array.isArray(data?.tabs) && data.tabs.length > 0) {
        return data.tabs;
      }
    }

    // Also try with "Facebook Hero IMG" if groupName had abbreviation
    if (groupName.toLowerCase().includes('facebook') || groupName.toLowerCase().includes('fb')) {
      const fbRes = await fetch(`${COMPANION_URL}/memorized-tabs?group_name=Facebook%20Hero%20IMG`).catch(() => null);
      if (fbRes && fbRes.ok) {
        const fbData = await fbRes.json().catch(() => null);
        if (Array.isArray(fbData?.tabs) && fbData.tabs.length > 0) {
          return fbData.tabs;
        }
      }
    }
    return [];
  } catch (e) {
    return [];
  }
}

async function saveMemorizedTabs(groupName, tabs) {
  try {
    const stored = await chrome.storage.local.get([MEMORIZED_TABS_STORAGE_KEY]);
    const map = stored[MEMORIZED_TABS_STORAGE_KEY] || {};
    map[sessionKeyFor(groupName)] = tabs;
    await chrome.storage.local.set({ [MEMORIZED_TABS_STORAGE_KEY]: map });
  } catch (e) {}
}

async function reportMemorizedTabsToCompanion(groupName, tabs) {
  try {
    const { profileKey, profileName } = await getExtensionProfile().catch(() => ({}));
    await fetch(`${COMPANION_URL}/report-memorized-tabs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        groupName,
        profileKey,
        profileName,
        tabs,
      }),
    }).catch(() => {});
  } catch (e) {}
}

async function clearMemorizedTabsForGroup(groupName) {
  try {
    const stored = await chrome.storage.local.get([MEMORIZED_TABS_STORAGE_KEY]);
    const map = stored[MEMORIZED_TABS_STORAGE_KEY] || {};
    delete map[sessionKeyFor(groupName)];
    await chrome.storage.local.set({ [MEMORIZED_TABS_STORAGE_KEY]: map });
  } catch (e) {}
}

async function loadSessionTabs(groupName) {
  try {
    const stored = await chrome.storage.local.get([SESSION_TABS_STORAGE_KEY]);
    const map = stored[SESSION_TABS_STORAGE_KEY] || {};
    const ids = map[sessionKeyFor(groupName)];
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'number') : [];
  } catch (e) {
    return [];
  }
}

async function saveSessionTabs(groupName, tabIds) {
  try {
    const stored = await chrome.storage.local.get([SESSION_TABS_STORAGE_KEY]);
    const map = stored[SESSION_TABS_STORAGE_KEY] || {};
    map[sessionKeyFor(groupName)] = tabIds;
    await chrome.storage.local.set({ [SESSION_TABS_STORAGE_KEY]: map });
  } catch (e) {}
}

async function loadAliveSessionTabs(groupName) {
  const remembered = await loadSessionTabs(groupName);
  if (remembered.length === 0) return [];
  const allTabs = await chrome.tabs.query({});
  const alive = new Set(allTabs.map((t) => t.id));
  return remembered.filter((id) => alive.has(id));
}

// Return set of tab IDs reserved by OTHER groups so branches never steal each other's tabs
async function getAllReservedTabIds(excludeGroupName) {
  try {
    const stored = await chrome.storage.local.get([SESSION_TABS_STORAGE_KEY]);
    const map = stored[SESSION_TABS_STORAGE_KEY] || {};
    const currentKey = sessionKeyFor(excludeGroupName);
    const reserved = new Set();
    const allTabs = await chrome.tabs.query({});
    const aliveIds = new Set(allTabs.map((t) => t.id));

    for (const [key, ids] of Object.entries(map)) {
      if (key !== currentKey && Array.isArray(ids)) {
        for (const id of ids) {
          if (aliveIds.has(id)) {
            reserved.add(id);
          }
        }
      }
    }

    // Also reserve tabs tracked under memorized tabs map
    const memStored = await chrome.storage.local.get([MEMORIZED_TABS_STORAGE_KEY]);
    const memMap = memStored[MEMORIZED_TABS_STORAGE_KEY] || {};
    const normExclude = (excludeGroupName || '').toLowerCase().trim();
    for (const [key, list] of Object.entries(memMap)) {
      if (key !== normExclude && Array.isArray(list)) {
        for (const item of list) {
          if (item && item.id && aliveIds.has(item.id)) {
            reserved.add(item.id);
          }
        }
      }
    }
    return reserved;
  } catch (e) {
    return new Set();
  }
}

// Clean up closed tabs immediately
chrome.tabs.onRemoved.addListener(async (closedTabId) => {
  try {
    const stored = await chrome.storage.local.get([SESSION_TABS_STORAGE_KEY]);
    const map = stored[SESSION_TABS_STORAGE_KEY] || {};
    let changed = false;
    for (const [key, ids] of Object.entries(map)) {
      if (Array.isArray(ids) && ids.includes(closedTabId)) {
        map[key] = ids.filter((id) => id !== closedTabId);
        changed = true;
      }
    }
    if (changed) {
      await chrome.storage.local.set({ [SESSION_TABS_STORAGE_KEY]: map });
    }
  } catch (e) {}
});

function getConversationKey(rawUrl) {
  if (!rawUrl) return '';
  const match = String(rawUrl).match(/\/c\/([a-zA-Z0-9\-]+)/i);
  if (match) return `c:${match[1].toLowerCase()}`;
  try {
    const parsed = new URL(rawUrl);
    return (parsed.origin + parsed.pathname).toLowerCase().replace(/\/+$/, '');
  } catch {
    return String(rawUrl).toLowerCase().split('?')[0].split('#')[0].replace(/\/+$/, '');
  }
}

function getTabKey(tab) {
  if (!tab) return '';
  return getConversationKey(tab.url || tab.pendingUrl || '');
}

const isEnsuringGroupOpenByGroup = {};
const lastEnsuredResultByGroup = {};
const lastEnsuredTimeByGroup = {};

async function ensureTabGroupOpen(groupName, customUrls, tabMode = 'existing_tabs', workerCount = 4, reuseSessionTabs = true) {
  const key = sessionKeyFor(groupName);
  const now = Date.now();

  // 1. Debounce cache: if ensureTabGroupOpen succeeded within the last 2500ms, reuse those alive tabs
  if (lastEnsuredResultByGroup[key] && (now - (lastEnsuredTimeByGroup[key] || 0) < 2500)) {
    const cachedIds = lastEnsuredResultByGroup[key];
    try {
      const allTabs = await chrome.tabs.query({});
      const liveSet = new Set(allTabs.map((t) => t.id));
      const stillAlive = cachedIds.filter((id) => liveSet.has(id));
      if (stillAlive.length > 0 && stillAlive.length === cachedIds.length) {
        console.log(`[BOLTHAVEN EXT] ⚡ Reusing recently ensured tab IDs for "${key}" (cached):`, stillAlive);
        return stillAlive;
      }
    } catch (e) {}
  }

  if (isEnsuringGroupOpenByGroup[key]) {
    console.log(`[BOLTHAVEN EXT] ensureTabGroupOpen is already executing for "${key}", reusing pending promise...`);
    return isEnsuringGroupOpenByGroup[key];
  }
  isEnsuringGroupOpenByGroup[key] = (async () => {
    try {
      const result = await _ensureTabGroupOpenInternal(groupName, customUrls, tabMode, workerCount, reuseSessionTabs);
      lastEnsuredResultByGroup[key] = result;
      lastEnsuredTimeByGroup[key] = Date.now();
      return result;
    } finally {
      delete isEnsuringGroupOpenByGroup[key];
    }
  })();
  return isEnsuringGroupOpenByGroup[key];
}

function getGroupColor(name) {
  const n = (name || '').toLowerCase();
  if (n.includes('enhance')) return 'green';
  if (n.includes('facebook') || n.includes('fb')) return 'blue';
  if (n.includes('bolthaven') && n.includes('tiktok')) return 'purple';
  if (n.includes('dot') && n.includes('tiktok')) return 'pink';
  if (n.includes('tiktok')) return 'cyan';
  return 'orange';
}

async function _ensureTabGroupOpenInternal(groupName, customUrls, tabMode = 'existing_tabs', workerCount = 4, reuseSessionTabs = true) {
  const isHero = (groupName || '').toLowerCase().includes('hero');
  const parsedWorkers = parseInt(workerCount, 10);
  const count = !isNaN(parsedWorkers) && parsedWorkers > 0
    ? Math.min(8, parsedWorkers)
    : (isHero ? 1 : 4);
  const resolvedName = (groupName || (isHero ? 'FB Hero' : 'Enhance IMG')).trim();
  const isFreshTabs = tabMode === 'new_tabs' || tabMode === 'fresh_tabs' || tabMode === 'open_fresh';

  console.log(`[BOLTHAVEN EXT] 🎯 Ensuring dedicated worker tabs for "${resolvedName}" (count: ${count}, tabMode: ${tabMode || 'existing_tabs'}, reuseSession: ${reuseSessionTabs})`);

  let allTabs = await chrome.tabs.query({});
  let allGroups = [];
  try {
    allGroups = await chrome.tabGroups.query({});
  } catch (e) {}

  // 1. Locate any existing Chrome Tab Group matching this group name
  const existingGroup = allGroups.find(
    (g) => (g.title || '').trim().toLowerCase() === resolvedName.toLowerCase()
  );

  let finalTabIds = [];

  // Identify tabs reserved by OTHER tab groups/branches (off-limits for resolvedName)
  const reservedByOtherGroups = await getAllReservedTabIds(resolvedName);
  // Also, any tab already assigned to a DIFFERENT Chrome tab group is strictly off-limits!
  allTabs.forEach((t) => {
    if (t.groupId && t.groupId !== -1 && (!existingGroup || t.groupId !== existingGroup.id)) {
      reservedByOtherGroups.add(t.id);
    }
  });

  if (isFreshTabs) {
    // ── CASE A: OPEN FRESH TABS ──
    // The user explicitly requested fresh clean tabs for this pipeline.
    console.log(`[BOLTHAVEN EXT] 🆕 Open Fresh Tabs requested for "${resolvedName}". Opening ${count} fresh tab(s)...`);
    for (let i = 0; i < count; i++) {
      const targetUrl = (customUrls && customUrls[i]) || 'https://chatgpt.com/';
      try {
        const createdTab = await chrome.tabs.create({ url: targetUrl, active: false });
        finalTabIds.push(createdTab.id);
      } catch (e) {
        console.warn('[BOLTHAVEN EXT] Error creating fresh tab:', e.message);
      }
    }
    // If the group had old tabs, close them so only the fresh tabs remain
    if (existingGroup) {
      const oldGroupTabs = allTabs.filter((t) => t.groupId === existingGroup.id);
      oldGroupTabs.forEach((ot) => chrome.tabs.remove(ot.id).catch(() => {}));
    }
  } else {
    // ── CASE B: EXISTING / REUSE TABS ──
    // 1. First priority: Tabs already in THIS Chrome tab group!
    if (existingGroup) {
      const tabsInThisGroup = allTabs.filter((t) => t.groupId === existingGroup.id && !finalTabIds.includes(t.id));
      for (const t of tabsInThisGroup.slice(0, count)) {
        finalTabIds.push(t.id);
      }
      if (finalTabIds.length > 0) {
        console.log(`[BOLTHAVEN EXT] ✓ Found ${finalTabIds.length} tab(s) already in Chrome tab group "${resolvedName}" (id: ${existingGroup.id})`);
      }
    }

    // 2. Second priority: Memorized chat links for THIS group
    if (finalTabIds.length < count && reuseSessionTabs !== false) {
      const memorizedList = await loadMemorizedTabs(resolvedName);
      if (memorizedList.length > 0) {
        for (let i = 0; i < Math.min(count, memorizedList.length); i++) {
          if (finalTabIds.length >= count) break;
          const mem = memorizedList[i];
          if (!mem || !mem.url) continue;

          let aliveTab = allTabs.find((t) => t.id === mem.id && !reservedByOtherGroups.has(t.id) && !finalTabIds.includes(t.id));
          if (!aliveTab) {
            aliveTab = allTabs.find((t) => {
              const u = t.url || t.pendingUrl || '';
              return u && (u === mem.url || (mem.url.includes('/c/') && u.includes(mem.url.split('?')[0]))) && !reservedByOtherGroups.has(t.id) && !finalTabIds.includes(t.id);
            });
          }
          if (aliveTab) {
            finalTabIds.push(aliveTab.id);
          } else {
            try {
              const createdTab = await chrome.tabs.create({ url: mem.url, active: false });
              finalTabIds.push(createdTab.id);
            } catch (e) {}
          }
        }
      }
    }

    // 3. Third priority: Alive session tab IDs
    if (finalTabIds.length < count) {
      const myAliveSessionTabs = await loadAliveSessionTabs(resolvedName);
      for (const tid of myAliveSessionTabs) {
        if (!finalTabIds.includes(tid) && !reservedByOtherGroups.has(tid) && finalTabIds.length < count) {
          finalTabIds.push(tid);
        }
      }
    }

    // 4. Fourth priority: If this pipeline STILL does not have its own tab(s), open FRESH new tab(s)!
    // "for this taps pipeline that must be have their own for each if that new or create new that fresh tap fix it"
    while (finalTabIds.length < count) {
      try {
        const idx = finalTabIds.length;
        const targetUrl = (customUrls && customUrls[idx]) || 'https://chatgpt.com/';
        const createdTab = await chrome.tabs.create({ url: targetUrl, active: false });
        finalTabIds.push(createdTab.id);
        console.log(`[BOLTHAVEN EXT] 🚀 Opened dedicated fresh tab [Tab #${idx + 1}] for "${resolvedName}" (id: ${createdTab.id})`);
      } catch (e) {
        break;
      }
    }
  }

  finalTabIds = finalTabIds.slice(0, count);

  // 5. User explicitly requested PURE TABS without creating Chrome native tab groups (no group chips/labels in tab bar)
  // Ensure that all worker tabs are pure, normal, un-grouped tabs!
  try {
    const tabsToUngroup = [];
    for (const tid of finalTabIds) {
      const tObj = await chrome.tabs.get(tid).catch(() => null);
      if (tObj && tObj.groupId && tObj.groupId !== -1) {
        tabsToUngroup.push(tid);
      }
    }
    // Also if there was an existingGroup in Chrome matching this name, disband it into pure tabs
    if (existingGroup) {
      const gTabs = allTabs.filter((t) => t.groupId === existingGroup.id);
      gTabs.forEach((gt) => {
        if (!tabsToUngroup.includes(gt.id)) tabsToUngroup.push(gt.id);
      });
    }
    if (tabsToUngroup.length > 0) {
      await chrome.tabs.ungroup(tabsToUngroup).catch(() => {});
      console.log(`[BOLTHAVEN EXT] 🫧 Disbanded tab group: restored ${tabsToUngroup.length} tab(s) to pure tabs for "${resolvedName}"`);
    }
  } catch (e) {
    console.warn('[BOLTHAVEN EXT] Tab ungrouping notice:', e.message);
  }

  // Focus the first tab in the group
  if (finalTabIds.length > 0) {
    await focusTab(finalTabIds[0]);
  }

  await saveSessionTabs(resolvedName, finalTabIds);

  // Capture current URLs & titles of finalTabIds
  const liveMemorizedTabs = [];
  for (let i = 0; i < finalTabIds.length; i++) {
    const tid = finalTabIds[i];
    const tObj = await chrome.tabs.get(tid).catch(() => null);
    liveMemorizedTabs.push({
      id: tid,
      url: (tObj && (tObj.url || tObj.pendingUrl)) || (customUrls && customUrls[i]) || 'https://chatgpt.com/',
      title: (tObj && tObj.title) || `ChatGPT Worker #${i + 1}`,
      index: i + 1,
      groupName: resolvedName,
      updatedAt: new Date().toISOString(),
    });
  }
  await saveMemorizedTabs(resolvedName, liveMemorizedTabs);
  reportMemorizedTabsToCompanion(resolvedName, liveMemorizedTabs);

  console.log(`[BOLTHAVEN EXT] ✓ Ready: ${finalTabIds.length} tab(s) confirmed for "${resolvedName}":`, finalTabIds);
  return finalTabIds;
}

/**
 * Start the multi-tab processing automation session.
 *
 * @param {object} payload
 *   - tabIds: number[]          — Chrome tab IDs in the "Enhance IMG" group assigned as workers
 *   - jobs: object[]            — array of ImageProcessingJob objects from the backend queue
 *   - propertyId: string        — property being processed
 */
async function startAutomation(payload) {
  let { tabIds, jobs, propertyId, groupName, groupTabUrls, tabMode, workerCount, reuseSessionTabs } = payload || {};
  const groupKey = (groupName || 'Enhance IMG').trim();
  const maxWorkers = Math.max(1, Math.min(8, parseInt(workerCount, 10) || 4));

  if (automation.isRunning && (automation.groupName || 'Enhance IMG').trim() === groupKey) {
    console.log(`[BOLTHAVEN EXT] Automation was already marked running for "${groupKey}". Resetting previous session...`);
    await stopGroupAutomation(groupKey);
    await delay(300);
  }

  const mySessionId = startGroupSession(groupKey);
  automation.groupName = groupKey;

  // 1. Immediately ensure the worker tabs are open, organized in Tab Group, and focused
  console.log(`[BOLTHAVEN EXT] Ensuring Tab Group "${groupKey}" is active...`);
  const ensuredTabIds = await ensureTabGroupOpen(groupKey, groupTabUrls, tabMode, maxWorkers, reuseSessionTabs).catch(() => []);
  if (isGroupSessionStopped(groupKey, mySessionId)) {
    return { success: false, error: 'Automation cancelled by user' };
  }

  // Ensure activeTabIds contains strictly unique tab IDs, up to maxWorkers
  let activeTabIds = Array.from(new Set(Array.isArray(ensuredTabIds) ? ensuredTabIds : [])).slice(0, maxWorkers);

  // If not enough tabs returned by ensureTabGroupOpen, find available ChatGPT tabs in Chrome
  if (activeTabIds.length < maxWorkers) {
    const allTabs = await chrome.tabs.query({});
    const chatGPTTabs = allTabs.filter((t) => (t.url || '').includes('chatgpt.com'));
    for (const t of chatGPTTabs) {
      if (!activeTabIds.includes(t.id)) {
        activeTabIds.push(t.id);
        if (activeTabIds.length >= maxWorkers) break;
      }
    }
  }

  // If STILL not enough tabs, open fresh tabs immediately so activeTabIds has exactly maxWorkers unique tabs!
  while (activeTabIds.length < maxWorkers) {
    const idx = activeTabIds.length;
    console.log(`[BOLTHAVEN EXT] Opening fresh ChatGPT worker tab #${idx + 1} of ${maxWorkers}...`);
    try {
      const created = await chrome.tabs.create({ url: 'https://chatgpt.com/', active: false });
      activeTabIds.push(created.id);
      await delay(300);
    } catch (e) {
      console.warn('[BOLTHAVEN EXT] Error creating fresh worker tab:', e.message);
      break;
    }
  }

  activeTabIds = Array.from(new Set(activeTabIds)).slice(0, maxWorkers);
  console.log(`[BOLTHAVEN EXT] 🚀 Bound ${activeTabIds.length} distinct worker tabs: [${activeTabIds.join(', ')}]`);

  // Ensure content scripts are active on all worker tabs in parallel (fast, no blocking sequential loops)
  await Promise.all(activeTabIds.map((tid) => ensureContentScriptInjected(tid)));

  // 2. If jobs not passed or empty, fetch pending jobs from the backend queue
  if ((!jobs || jobs.length === 0) && propertyId) {
    try {
      const qRes = await fetch(`${BOLTHAVEN_URL}/api/browser/queue?property_id=${encodeURIComponent(propertyId)}`);
      if (qRes.ok) {
        const qData = await qRes.json();
        const rawJobs = qData.queue || qData.jobs || [];
        jobs = rawJobs.filter((j) => {
          const s = String(j.status || '').toUpperCase();
          return s === 'PENDING' || s === 'READY_FOR_USER' || s === 'CANCELLED' || s === 'FAILED' || s === 'PROCESSING_CHROME';
        });
      }
    } catch (fetchErr) {
      console.warn('[BOLTHAVEN EXT] Could not fetch queue from backend:', fetchErr);
    }
  }

  if (isGroupSessionStopped(groupKey, mySessionId)) {
    return { success: false, error: 'Automation cancelled by user' };
  }

  if (!jobs || jobs.length === 0) {
    return { success: false, error: 'No pending jobs found for this property' };
  }

  const sessionListingCode = payload.listingCode || payload.listing_code || '';

  // Strictly deduplicate jobs by original_position so each image is enhanced EXACTLY ONCE!
  const seenPositions = new Set();
  const uniqueJobs = [];
  const sortedRaw = [...jobs].sort((a, b) => {
    const posA = a.original_position || a.index || 0;
    const posB = b.original_position || b.index || 0;
    return posA - posB;
  });

  for (const j of sortedRaw) {
    const pos = j.original_position || j.index || (uniqueJobs.length + 1);
    if (!seenPositions.has(pos)) {
      seenPositions.add(pos);
      uniqueJobs.push({
        ...j,
        original_position: pos,
        listing_code: j.listing_code || sessionListingCode || '',
      });
    }
  }

  jobs = uniqueJobs;

  console.log(
    `[BOLTHAVEN EXT] Starting automation: ${jobs.length} unique images (positions: ${jobs.map((j) => '#' + j.original_position).join(', ')}) distributed across ${activeTabIds.length} tabs`
  );

  // Initialise automation state
  automation.isRunning = true;
  automation.propertyId = propertyId;
  automation.listingCode = sessionListingCode;
  automation.originalJobs = [...jobs];
  automation.lastPayload = payload;
  sessionDownloadedFilenames.clear(); // Clear deduplication cache for fresh run
  // Queue holds remaining jobs after assigning the initial jobs to the slots
  automation.queue = jobs.slice(activeTabIds.length);
  automation.completedCount = 0;
  automation.failedCount = 0;
  automation.tabSlots = activeTabIds.map((tabId) => ({ tabId, busy: false, currentJob: null }));

  console.log(`[BOLTHAVEN EXT] Starting ${automation.tabSlots.length} tab slots with queue mutex...`);

  // Start all tab slots: acquireAttachmentMutex inside processSlot guarantees
  // each tab performs setup & send one-by-one in sequence without conflict!
  for (let i = 0; i < automation.tabSlots.length; i++) {
    if (!automation.isRunning || isGroupSessionStopped(groupKey, mySessionId)) break;
    const initialJob = jobs[i];
    if (!initialJob) break;
    processSlot(i, mySessionId, initialJob, groupKey).catch((err) => {
      console.warn(`[BOLTHAVEN EXT] Slot ${i} error:`, err?.message || err);
    });
  }

  return { success: true, message: `Automation started: ${jobs.length} jobs on ${activeTabIds.length} tabs` };
}

// ─── Message Router ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // Click Send button in MAIN world context (bypasses Chrome isolated world limitations for React events)
  if (request.action === 'CLICK_SEND_MAIN_WORLD') {
    const tabId = sender.tab?.id;
    if (tabId) {
      chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: () => {
          const pm = document.querySelector('#prompt-textarea, .ProseMirror, textarea');
          const form = pm?.closest('form') || document.querySelector('form');
          const composerText = pm ? (pm.innerText || pm.textContent || pm.value || '').trim() : '';

          const isStop = (el) => {
            if (!el) return false;
            const aria = (el.getAttribute('aria-label') || '').toLowerCase();
            const tid = (el.getAttribute('data-testid') || '').toLowerCase();
            return aria.includes('stop') || tid.includes('stop') || Boolean(el.querySelector('svg rect, svg square'));
          };
          const isAudio = (el) => {
            if (!el) return false;
            const aria = (el.getAttribute('aria-label') || '').toLowerCase();
            const tid = (el.getAttribute('data-testid') || '').toLowerCase();
            const idAttr = (el.getAttribute('id') || '').toLowerCase();
            const title = (el.getAttribute('title') || '').toLowerCase();
            const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
            const svgTitle = (el.querySelector('svg title')?.textContent || '').toLowerCase();
            const svgAria = (el.querySelector('svg')?.getAttribute('aria-label') || '').toLowerCase();
            const parentAria = (el.parentElement?.getAttribute('aria-label') || el.parentElement?.getAttribute('title') || '').toLowerCase();
            const kws = ['speech', 'voice', 'mic', 'dictat', 'audio', 'record', 'sound', 'listen', 'waveform', 'speak', 'talk', 'mute', 'unmute', 'transcrib'];
            if (kws.some((k) => aria.includes(k) || tid.includes(k) || idAttr.includes(k) || title.includes(k) || cls.includes(k) || svgTitle.includes(k) || svgAria.includes(k) || parentAria.includes(k))) {
              return true;
            }
            return Boolean(el.closest('[data-testid*="speech" i], [data-testid*="voice" i], [data-testid*="dictat" i], [aria-label*="voice" i], [aria-label*="mic" i], [aria-label*="dictat" i]'));
          };

          // If generation already started or stop button is visible, do nothing
          const scope = form || document;
          if (scope.querySelector('button[data-testid="stop-button"], button[aria-label*="Stop generating" i], button[aria-label*="Stop streaming" i]')) {
            return { clicked: false, reason: 'already generating' };
          }

          // Priority 1: Query explicit submit/send button inside composer form
          const explicitSelectors = [
            'button#composer-submit-button',
            'button[data-testid="send-button"]',
            'button[data-testid="composer-send-button"]',
            'button[data-testid*="send" i]',
            'button[data-testid*="submit" i]',
            'button[aria-label="Send prompt"]',
            'button[aria-label="Send message"]',
            'button[aria-label="Send"]',
            'button[aria-label*="Send" i]',
            'button[type="submit"]',
          ];
          let explicit = null;
          for (const sel of explicitSelectors) {
            const candidate = form?.querySelector(sel) || document.querySelector(sel);
            if (candidate && !isStop(candidate) && !isAudio(candidate)) {
              explicit = candidate;
              break;
            }
          }

          let btn = null;
          if (explicit) {
            // If explicit Send button exists but is disabled (e.g. uploads pending), NEVER fall back to rightmost button!
            if (explicit.disabled || explicit.getAttribute('aria-disabled') === 'true') {
              return { clicked: false, reason: 'send-button disabled' };
            }
            btn = explicit;
          } else if (composerText.length > 0) {
            const btns = Array.from(scope.querySelectorAll('button:not(:disabled)')).filter((b) => {
              if (b.disabled || b.getAttribute('aria-disabled') === 'true' || isStop(b) || isAudio(b)) return false;
              const aria = (b.getAttribute('aria-label') || '').toLowerCase();
              const tid = (b.getAttribute('data-testid') || '').toLowerCase();
              const text = (b.innerText || b.textContent || '').trim();
              if (text.length > 0) return false;
              if (aria.includes('attach') || aria.includes('plus') || aria.includes('model') || aria.includes('search') || aria.includes('reason') || aria.includes('canvas') || aria.includes('tool')) return false;
              if (tid.includes('attach') || tid.includes('plus')) return false;
              const r = b.getBoundingClientRect();
              if (r.width > 60 || r.height > 60 || r.width < 18 || r.height < 18) return false;
              return Boolean(b.querySelector('svg'));
            });
            if (btns.length > 0) {
              btns.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
              btn = btns[0];
            }
          }

          if (btn && !btn.disabled && !isAudio(btn) && !isStop(btn)) {
            btn.focus();
            btn.click();
            try {
              const svg = btn.querySelector('svg');
              if (svg) svg.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            } catch (e) {}

            try {
              const rect = btn.getBoundingClientRect();
              const cx = rect.left + rect.width / 2;
              const cy = rect.top + rect.height / 2;
              btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0 }));
              btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0 }));
              btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0 }));
              btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0 }));
              btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0 }));
            } catch (e) {}

            if (form && typeof form.requestSubmit === 'function') {
              try { form.requestSubmit(btn); } catch (e) {
                try { form.requestSubmit(); } catch (e2) {}
              }
            }
            return { clicked: true };
          }

          // Only dispatch Enter key if no Send button was clicked and there is actual text in the composer
          if (pm && composerText.length > 0) {
            pm.focus();
            const kOpts = {
              key: 'Enter', code: 'Enter', keyCode: 13, which: 13, charCode: 13,
              bubbles: true, cancelable: true, composed: true, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false
            };
            pm.dispatchEvent(new KeyboardEvent('keydown', kOpts));
            pm.dispatchEvent(new KeyboardEvent('keypress', kOpts));
            pm.dispatchEvent(new KeyboardEvent('keyup', kOpts));
          }
          return { clicked: false };
        },
      }).then(() => sendResponse({ success: true })).catch((e) => sendResponse({ success: false, error: e.message }));
      return true;
    }
  }

  // Insert Prompt text in MAIN world context (directly interacts with ProseMirror document transaction)
  if (request.action === 'INSERT_PROMPT_MAIN_WORLD') {
    const tabId = sender.tab?.id;
    const textToInsert = request.text || '';
    if (tabId && textToInsert) {
      chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: (text) => {
          const pm = document.querySelector('.ProseMirror, #prompt-textarea, textarea');
          if (!pm) return { ok: false, reason: 'no pm' };
          pm.focus();

          if (pm.tagName === 'TEXTAREA') {
            pm.value = text;
            pm.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
            pm.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
            return { ok: true, method: 'textarea' };
          }

          // Target ONLY the paragraph inside pm, NEVER the entire pm container (which holds the attachment!)
          let targetP = pm.querySelector('p');
          if (!targetP) {
            targetP = document.createElement('p');
            pm.appendChild(targetP);
          }

          // METHOD A: document.execCommand insertText on targetP ONLY (preserves attachments outside <p>!)
          try {
            const sel = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(targetP);
            sel.removeAllRanges();
            sel.addRange(range);
            document.execCommand('delete', false, null);
            const ok = document.execCommand('insertText', false, text);
            if (ok && pm.textContent && pm.textContent.trim().length > 3) {
              pm.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
              return { ok: true, method: 'execCommand' };
            }
          } catch (e) {}

          // METHOD B: ProseMirror __prosemirror_state access (direct state mutation via PM API)
          try {
            const pmStateKey = Object.keys(pm).find(k => k.startsWith('__prosemirror') || k === 'pmViewDesc');
            if (pmStateKey) {
              const view = pm[pmStateKey]?.node ? pm[pmStateKey] : null;
              if (view && view.dispatch && view.state) {
                const tr = view.state.tr.insertText(text);
                view.dispatch(tr);
                return { ok: true, method: 'prosemirror_view' };
              }
            }
          } catch (e) {}

          // METHOD C: React fiber / synthetic event on the underlying contenteditable
          try {
            const reactFiberKey = Object.keys(pm).find(k => k.startsWith('__reactFiber') || k.startsWith('__reactInternals'));
            if (reactFiberKey) {
              let fiber = pm[reactFiberKey];
              while (fiber) {
                if (fiber.stateNode && fiber.stateNode.dispatch && fiber.stateNode.state) {
                  const view = fiber.stateNode;
                  const tr = view.state.tr.insertText(text);
                  view.dispatch(tr);
                  return { ok: true, method: 'fiber_pm_view' };
                }
                fiber = fiber.return;
              }
            }
          } catch (e) {}

          // METHOD D: Clipboard paste simulation on targetP ONLY (preserves attachments outside targetP!)
          try {
            targetP.focus();
            const sel2 = window.getSelection();
            const range2 = document.createRange();
            range2.selectNodeContents(targetP);
            sel2.removeAllRanges();
            sel2.addRange(range2);

            const dt = new DataTransfer();
            dt.setData('text/plain', text);
            const pasteEvent = new ClipboardEvent('paste', {
              bubbles: true,
              cancelable: true,
              composed: true,
            });
            Object.defineProperty(pasteEvent, 'clipboardData', { value: dt });
            targetP.dispatchEvent(pasteEvent);

            if (pm.textContent && pm.textContent.trim().length > 3) {
              return { ok: true, method: 'clipboard_paste' };
            }
          } catch (e) {}

          // METHOD E: Set targetP textContent ONLY (NEVER overwrite pm.innerHTML which destroys image attachments!)
          try {
            targetP.classList.remove('placeholder');
            targetP.removeAttribute('data-placeholder');
            targetP.textContent = text;
            targetP.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: text }));
            pm.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
            pm.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
            return { ok: pm.textContent.trim().length > 3, method: 'targetP_textContent' };
          } catch (e) {}

          return { ok: false, reason: 'all methods failed' };
        },
        args: [textToInsert],
      }).then((res) => sendResponse({ success: res?.[0]?.result?.ok ?? false, detail: res?.[0]?.result }))
        .catch((e) => sendResponse({ success: false, error: e.message }));
      return true;
    }
  }

  // Attach image(s) in MAIN world context (handles single and multi-image attachments cleanly)
  if (request.action === 'ATTACH_IMAGE_MAIN_WORLD' || request.action === 'ATTACH_IMAGES_MAIN_WORLD') {
    const tabId = sender.tab?.id || request.tabId;
    const items = request.action === 'ATTACH_IMAGES_MAIN_WORLD'
      ? (Array.isArray(request.images) ? request.images : [])
      : (request.dataUrl ? [{ dataUrl: request.dataUrl, filename: request.filename }] : []);

    if (!tabId || items.length === 0) {
      sendResponse({ success: false, error: 'No tabId or images provided' });
      return true;
    }

    chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: async (imagesList) => {
        try {
          const files = [];
          for (const item of imagesList) {
            const dUrl = item.dataUrl || '';
            const fName = item.filename || 'image.jpg';
            const parts = dUrl.split(',');
            if (parts.length < 2) continue;
            const mime = parts[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
            const bin = atob(parts[1]);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            const blob = new Blob([bytes], { type: mime });
            files.push(new File([blob], fName, { type: mime }));
          }

          if (files.length === 0) return { ok: false, error: 'No valid files decoded' };

          const dt = new DataTransfer();
          files.forEach((f) => dt.items.add(f));

          // 1. Locate file input in DOM and set files
          let fileInputs = Array.from(document.querySelectorAll('input[type="file"]'));
          let fileInput = fileInputs.find((i) => (i.accept || '').includes('image')) ||
                          fileInputs[fileInputs.length - 1] ||
                          fileInputs[0];

          if (!fileInput) {
            const attachBtn = (
              document.querySelector('button[data-testid="attach-button"]') ||
              document.querySelector('button[aria-label*="Attach" i]') ||
              document.querySelector('button[aria-label*="Add files" i]') ||
              document.querySelector('button[aria-label*="Add content" i]') ||
              document.querySelector('button[data-testid*="attach" i]')
            );
            if (attachBtn) {
              attachBtn.click();
              await new Promise((r) => setTimeout(r, 200));
              const menuItems = Array.from(document.querySelectorAll('[role="menuitem"], [role="menu"] button, div[class*="popover"] button'));
              const uploadItem = menuItems.find((el) => {
                const t = (el.textContent || '').toLowerCase();
                return t.includes('upload') || t.includes('computer') || t.includes('photo') || t.includes('file');
              });
              if (uploadItem) {
                uploadItem.click();
                await new Promise((r) => setTimeout(r, 200));
              }

              fileInputs = Array.from(document.querySelectorAll('input[type="file"]'));
              fileInput = fileInputs.find((i) => (i.accept || '').includes('image')) ||
                          fileInputs[fileInputs.length - 1] ||
                          fileInputs[0];
            }
          }

          let attachedViaInput = false;
          if (fileInput) {
            fileInput.multiple = true;
            try {
              const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files')?.set;
              if (nativeSetter) {
                nativeSetter.call(fileInput, dt.files);
              } else {
                fileInput.files = dt.files;
              }
            } catch (e) {
              fileInput.files = dt.files;
            }
            if (fileInput._valueTracker) fileInput._valueTracker.setValue('');

            try {
              const reactPropsKey = Object.keys(fileInput).find((k) => k.startsWith('__reactProps$') || k.startsWith('__reactEventHandlers$'));
              if (reactPropsKey && fileInput[reactPropsKey]?.onChange) {
                fileInput[reactPropsKey].onChange({ target: fileInput, currentTarget: fileInput });
              }
            } catch (e) {}

            fileInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
            fileInput.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
            attachedViaInput = true;
          }

          // 2. Synthetic Drag & Drop on composer target
          const pm = document.querySelector('#prompt-textarea, .ProseMirror, textarea') || document.querySelector('form');
          if (pm) {
            pm.focus();
            try {
              const dragEnter = new DragEvent('dragenter', { bubbles: true, cancelable: true, composed: true, dataTransfer: dt });
              const dragOver = new DragEvent('dragover', { bubbles: true, cancelable: true, composed: true, dataTransfer: dt });
              const dropEv = new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, dataTransfer: dt });
              pm.dispatchEvent(dragEnter);
              pm.dispatchEvent(dragOver);
              pm.dispatchEvent(dropEv);
            } catch (e) {}

            // 3. Synthetic Clipboard Paste
            try {
              const pasteEv = new ClipboardEvent('paste', {
                bubbles: true,
                cancelable: true,
                composed: true,
                clipboardData: dt,
              });
              pm.dispatchEvent(pasteEv);
            } catch (e) {}
          }

          // Close popover
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));

          return { ok: true, count: files.length, attachedViaInput };
        } catch (e) {
          return { ok: false, error: e.message };
        }
      },
      args: [items],
    }).then((res) => sendResponse({ success: res?.[0]?.result?.ok ?? false, detail: res?.[0]?.result }))
      .catch((e) => sendResponse({ success: false, error: e.message }));
    return true;
  }
  // Robust serialized image download handler
  if (request.action === 'DOWNLOAD_IMAGE' || request.action === 'DOWNLOAD_IMAGE_SERIAL') {
    handleSerializedDownload(request)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  // Memorize thread URL mapped to image number
  if (request.action === 'MEMORIZE_IMAGE_THREAD') {
    memorizeImageThread(request.position, request.threadUrl, request.filename, request.listingCode);
    sendResponse({ success: true });
    return true;
  }

  // Recover missing downloads on demand
  if (request.action === 'RECOVER_MISSING_IMAGES') {
    recoverMissingDownloads(request.payload || {})
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  // Fetch image as base64 to avoid CSP/Mixed content restrictions on ChatGPT page
  if (request.action === 'FETCH_IMAGE_BASE64') {
    const fetchAsDataUrl = async () => {
      const primary = request.url || '';
      const fallback = request.fallbackUrl || '';

      if (primary && typeof primary === 'string' && primary.startsWith('data:')) return primary;
      if (fallback && typeof fallback === 'string' && fallback.startsWith('data:')) return fallback;

      const candidates = [];
      if (primary && primary.includes('/storage/')) {
        candidates.push(primary.startsWith('/') ? `${BOLTHAVEN_URL}${primary}` : primary);
        const fname = primary.split('/').pop();
        if (fname) candidates.push(`${COMPANION_URL}/downloaded-image?file=${encodeURIComponent(fname)}`);
      }
      if (fallback && fallback.includes('/storage/')) {
        candidates.push(fallback.startsWith('/') ? `${BOLTHAVEN_URL}${fallback}` : fallback);
      }
      if (primary && !candidates.includes(primary)) {
        candidates.push(primary.startsWith('/') ? `${BOLTHAVEN_URL}${primary}` : primary);
      }
      if (fallback && !candidates.includes(fallback)) {
        candidates.push(fallback.startsWith('/') ? `${BOLTHAVEN_URL}${fallback}` : fallback);
      }

      let lastError = null;
      for (const rawUrl of candidates) {
        if (rawUrl.startsWith('data:')) return rawUrl;
        try {
          console.log('[BOLTHAVEN] Fetching image for base64 conversion:', rawUrl);
          const r = await fetch(rawUrl);
          if (!r.ok) continue;
          const arrayBuffer = await r.arrayBuffer();
          const bytes = new Uint8Array(arrayBuffer);
          let binary = '';
          const chunkSize = 8192;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            const chunk = bytes.subarray(i, i + chunkSize);
            binary += String.fromCharCode.apply(null, chunk);
          }
          const base64 = btoa(binary);
          const mimeType = r.headers.get('content-type') || (rawUrl.endsWith('.png') ? 'image/png' : 'image/jpeg');
          return `data:${mimeType};base64,${base64}`;
        } catch (err) {
          console.warn('[BOLTHAVEN] Candidate image fetch failed:', rawUrl, err.message);
          lastError = err;
        }
      }
      throw lastError || new Error('No valid image candidate could be fetched');
    };

    fetchAsDataUrl()
      .then((dataUrl) => sendResponse({ success: true, dataUrl }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true; // async
  }

  // Existing handlers
  if (request.action === 'GET_GROUPS') {
    getTabGroupsWithTabs().then((groups) => sendResponse({ groups }));
    return true;
  }

  if (request.action === 'FOCUS_TAB') {
    focusTab(request.tabId).then((success) => sendResponse({ success }));
    return true;
  }

  if (request.action === 'SYNC_NOW') {
    syncProfileCookiesNow({})
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  // ── Start multi-tab automation ──────────────────────────────────────
  if (request.action === 'START_AUTOMATION') {
    startAutomation(request.payload)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  // ── Stop running automation ─────────────────────────────────────────
  if (request.action === 'STOP_AUTOMATION') {
    const grp = request.groupName || request.payload?.groupName;
    if (grp) {
      stopGroupAutomation(grp).then(() => {
        sendResponse({ success: true, message: `Automation stopped for group "${grp}"` });
      });
    } else {
      stopAllExtensionAutomation().then(() => {
        sendResponse({ success: true, message: 'Automation stopped' });
      });
    }
    return true;
  }

  // ── Wake up and poll on content script keep-alive ping ───────────────
  if (request.action === 'WAKE_UP_AND_POLL') {
    pollCompanion();
    sendResponse({ awake: true });
    return true;
  }

  // ── Get automation status ───────────────────────────────────────────
  if (request.action === 'GET_AUTOMATION_STATUS') {
    sendResponse({
      isRunning: automation.isRunning,
      completed: automation.completedCount,
      failed: automation.failedCount,
      remaining: automation.queue.length,
      propertyId: automation.propertyId,
    });
    return true;
  }

  // ── Notify job generation complete/failed from content script ──────
  if (request.action === 'JOB_GENERATION_COMPLETE' || request.action === 'JOB_GENERATION_FAILED') {
    const resolver = pendingJobGenerations.get(request.jobId);
    if (resolver) {
      pendingJobGenerations.delete(request.jobId);
      resolver({
        success: request.action === 'JOB_GENERATION_COMPLETE',
        result_url: request.result_url || '',
        error: request.error || '',
      });
    }
    sendResponse({ ok: true });
    return true;
  }

  // ── Notify Hero generation complete/failed from content script (FB Hero) ──
  if (request.action === 'HERO_GENERATION_COMPLETE' || request.action === 'HERO_GENERATION_FAILED') {
    const resolver = pendingHeroGenerations.get(request.heroJobId);
    if (resolver) {
      pendingHeroGenerations.delete(request.heroJobId);
      resolver({
        success: request.action === 'HERO_GENERATION_COMPLETE',
        result_url: request.result_url || '',
        filename: request.filename || '',
        imagesAttached: request.imagesAttached || 0,
        error: request.error || '',
      });
    }

    if (request.action === 'HERO_GENERATION_COMPLETE') {
      fetch(`${COMPANION_URL}/two-stage-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_running: false,
          step: 'completed',
          result_url: request.result_url || '',
          downloaded_file: request.filename || '',
          node_id: request.nodeId || '',
          nodeId: request.nodeId || '',
          group_name: request.groupName || 'Facebook Hero IMG',
          groupName: request.groupName || 'Facebook Hero IMG',
          prefix: request.prefix || 'fb_hero',
          condo_name: request.condoName || '',
          message: `✓ Hero Image generated and downloaded (${request.filename || 'fb_hero.png'})!`,
        }),
      }).catch(() => {});
    }

    if (request.action === 'HERO_GENERATION_FAILED') {
      fetch(`${COMPANION_URL}/two-stage-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_running: false,
          step: 'failed',
          error: request.error || 'Hero generation failed',
          node_id: request.nodeId || '',
          nodeId: request.nodeId || '',
          group_name: request.groupName || 'Facebook Hero IMG',
          groupName: request.groupName || 'Facebook Hero IMG',
          message: `⚠️ Hero generation failed: ${request.error || 'Unknown error'}`,
        }),
      }).catch(() => {});
    }

    sendResponse({ ok: true });
    return true;
  }

  // ── Notify attachment phase complete for this job ──────────────────
  if (request.action === 'ATTACHMENT_PHASE_COMPLETE') {
    const resolver = pendingAttachmentResolvers.get(request.jobId);
    if (resolver) {
      pendingAttachmentResolvers.delete(request.jobId);
      resolver();
    }
    sendResponse({ ok: true });
    return true;
  }

  // ── Forward Stage 2 live progress (generating / downloading image) ──
  if (request.action === 'STAGE2_PROGRESS') {
    fetch(`${COMPANION_URL}/two-stage-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        is_running: true,
        step: request.step || 'stage2_running',
        images_attached: request.images_attached,
        result_url: request.result_url || '',
        message: request.message || 'Processing in ChatGPT...',
      }),
    }).catch(() => {});
    sendResponse({ ok: true });
    return true;
  }
});

// ─── Keep-Alive & Wake-up Listeners ──────────────────────────────────────────
// Content scripts from any open ChatGPT tab automatically connect and send pings
// to keep this service worker alive continuously without needing user interaction.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'bolthaven-worker-keepalive') {
    pollCompanion();
  }
});

// Chrome alarms heartbeat (fires every ~6-10 seconds to wake up service worker)
try {
  chrome.alarms.create('companion_poll_heartbeat', { periodInMinutes: 0.1 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'companion_poll_heartbeat') {
      pollCompanion();
    }
  });
} catch (e) {}

const handledSyncBridgeRequests = new Set();

// Browser tab and window events wake up the service worker and update memorized URLs
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (tab.url && tab.url.startsWith(`${COMPANION_URL}/sync-bridge`)) {
    try {
      const u = new URL(tab.url);
      const reqId = (u.searchParams.get('requestId') || '').trim();
      const bKey = (u.searchParams.get('profileKey') || '').trim();
      const bName = (u.searchParams.get('profileName') || '').trim();
      const bTarget = (u.searchParams.get('targetUrl') || '').trim();
      const dedupeKey = reqId || `${bKey}:${tabId}`;
      if (!handledSyncBridgeRequests.has(dedupeKey)) {
        handledSyncBridgeRequests.add(dedupeKey);
        if (bKey) {
          const cur = await getExtensionProfile().catch(() => ({}));
          if (!cur.profileKey || !cur.email) {
            await chrome.storage.local.set({
              profileKey: bKey,
              ...(bName ? { profileName: bName } : {}),
            }).catch(() => {});
          }
        }
        await syncProfileCookiesNow({
          profileKey: bKey,
          profileName: bName,
          requestId: reqId,
          targetUrl: bTarget,
        });
      }
    } catch (_) {}
  }
  if (tab.url && tab.url.includes('chatgpt.com')) {
    pollCompanion();

    // Check if this tab is one of our memorized tabs and its URL/title has updated
    try {
      const stored = await chrome.storage.local.get([MEMORIZED_TABS_STORAGE_KEY]);
      const map = stored[MEMORIZED_TABS_STORAGE_KEY] || {};
      let changedGroup = null;

      for (const [groupKey, list] of Object.entries(map)) {
        if (!Array.isArray(list)) continue;
        const target = list.find((t) => t.id === tabId);
        if (target) {
          const freshUrl = tab.url || changeInfo.url || target.url;
          const freshTitle = tab.title || changeInfo.title || target.title;
          if (freshUrl !== target.url || (freshTitle && freshTitle !== target.title)) {
            target.url = freshUrl;
            target.title = freshTitle;
            target.updatedAt = new Date().toISOString();
            changedGroup = target.groupName || groupKey;
          }
        }
      }

      if (changedGroup) {
        await chrome.storage.local.set({ [MEMORIZED_TABS_STORAGE_KEY]: map });
        const list = map[sessionKeyFor(changedGroup)];
        if (Array.isArray(list)) {
          reportMemorizedTabsToCompanion(changedGroup, list);
        }
      }
    } catch (e) {}
  }
});

chrome.tabs.onActivated.addListener(() => {
  pollCompanion();
});

chrome.tabs.onCreated.addListener(() => {
  pollCompanion();
});

chrome.windows.onCreated.addListener(() => {
  pollCompanion();
});

chrome.runtime.onStartup?.addListener?.(() => {
  pollCompanion();
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId !== chrome.windows.WINDOW_ID_NONE) {
    pollCompanion();
  }
});

// ── Two-Stage / Direct Staging Orchestration (FB Hero) ──
async function executeTwoStageStaging(payload) {
  const {
    profileKey,
    groupName,
    initialPrompt,
    referenceImage,
    condoImages,
    enhancedImages,
    condoName,
    skipTab1,
    tabMode,
    reuseSessionTabs,
    workerCount: reqWorkerCount,
  } = payload || {};
  const listingCode = (payload?.listingCode || payload?.listing_code || '').trim();
  const resolvedRefImg = referenceImage || payload?.reference_image || '';
  const resolvedCondoImgs = condoImages || payload?.condo_images || [];
  const resolvedEnhancedImgs = Array.isArray(enhancedImages)
    ? enhancedImages
    : (Array.isArray(payload?.enhanced_images) ? payload.enhanced_images : []);
  const resolvedPrompt = (initialPrompt || payload?.initial_prompt || payload?.extractedPrompt || '').trim();
  const resolvedCondoName = condoName || payload?.condo_name || '';
  const groupKey = (groupName || 'FB Hero').trim();
  const isDirectMode = Boolean(skipTab1 || payload?.skip_tab1) || reqWorkerCount === 1 || payload?.worker_count === 1;
  const requiredTabCount = isDirectMode ? 1 : Math.max(1, parseInt(reqWorkerCount || payload?.worker_count, 10) || 2);
  const mySessionId = startGroupSession(groupKey);
  const isTwoStageStopped = () => isGroupSessionStopped(groupKey, mySessionId);

  console.log(
    `[BOLTHAVEN EXT] 🚀 Starting ${isDirectMode ? 'Direct 1-Tab' : '2-Stage (2-Tab)'} Hero Generation for "${resolvedCondoName}" in group "${groupKey}" (tabMode: ${tabMode || 'existing_tabs'}, tabs: ${requiredTabCount})...`
  );

  await fetch(`${COMPANION_URL}/two-stage-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      is_running: true,
      step: 'locating_tab_group',
      node_id: payload?.nodeId,
      group_name: groupKey,
      condo_name: resolvedCondoName,
      prefix: payload?.prefix,
      message: `Opening connected browser & ${requiredTabCount === 1 ? '1 worker tab' : `${requiredTabCount} worker tabs`} in [${groupKey}]...`,
    }),
  }).catch(() => {});

  if (isTwoStageStopped()) return;

  // 1. Ensure the required number of tabs (1 for Direct, 2 for 2-Stage) are open and focused (regular tabs, no groups)
  const ensuredTabIds = await ensureTabGroupOpen(
    groupKey,
    Array.from({ length: requiredTabCount }, () => 'https://chatgpt.com/'),
    tabMode || 'existing_tabs',
    requiredTabCount,
    reuseSessionTabs !== false
  ).catch(() => []);

  if (isTwoStageStopped()) return;

  let tabs = [];
  if (Array.isArray(ensuredTabIds) && ensuredTabIds.length > 0) {
    for (const id of ensuredTabIds.slice(0, requiredTabCount)) {
      const t = await chrome.tabs.get(id).catch(() => null);
      if (t) tabs.push(t);
    }
  }
  if (tabs.length === 0) {
    const allTabs = await chrome.tabs.query({});
    const reserved = await getAllReservedTabIds(groupKey);
    const freeTabs = allTabs.filter((t) => (t.url || '').includes('chatgpt.com') && !reserved.has(t.id));
    tabs = freeTabs.slice(0, requiredTabCount);
  }

  // Ensure we have enough tabs open (1 for Direct mode, 2 for 2-Stage mode)
  while (tabs.length < requiredTabCount) {
    const created = await chrome.tabs.create({ url: 'https://chatgpt.com/', active: false });
    tabs.push(created);
  }

  tabs = tabs.slice(0, requiredTabCount);

  if (isTwoStageStopped()) return;

  // In Direct Mode (skipTab1 === true), ONLY 1 tab is used (tabs[0])!
  // In 2-Stage Mode (skipTab1 === false), Tab 1 generates prompt and Tab 2 generates image.
  const tab1 = tabs[0];
  const tab2 = isDirectMode ? tabs[0] : (tabs[1] || tabs[0]);

  let extractedPrompt = initialPrompt;

  // 3. Step 1: Generate prompt in Tab 1 unless Direct Mode (skipTab1) is active
  if (isDirectMode) {
    const totalAttachCount = (resolvedRefImg ? 1 : 0) + resolvedCondoImgs.length + resolvedEnhancedImgs.length;
    console.log(`[BOLTHAVEN EXT] ⚡ Direct Mode (1 Tab): Using prompt directly in Tab 1 (id: ${tab2.id}, attaching ${totalAttachCount} images)`);
    await fetch(`${COMPANION_URL}/two-stage-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        step: 'stage1_completed',
        node_id: payload?.nodeId,
        group_name: groupKey,
        condo_name: resolvedCondoName,
        prefix: payload?.prefix,
        extracted_prompt: initialPrompt,
        message: `Direct Mode (1 Tab): Prompt ready, attaching ${totalAttachCount} images...`,
      }),
    }).catch(() => {});
  } else {
    if (isTwoStageStopped()) return;
    console.log('[BOLTHAVEN EXT] Focusing Tab 1:', tab1.id, tab1.title);
    await focusTab(tab1.id);
    await ensureContentScriptInjected(tab1.id);
    await delay(500);
    if (isTwoStageStopped()) return;

    await fetch(`${COMPANION_URL}/two-stage-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        step: 'stage1_running',
        node_id: payload?.nodeId,
        group_name: groupKey,
        condo_name: resolvedCondoName,
        prefix: payload?.prefix,
        message: 'Generating and extracting prompt in Tab 1...',
      }),
    }).catch(() => {});

    const stage1Response = await new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(tab1.id, {
        action: 'EXTRACT_STAGE1_PROMPT',
        prompt: initialPrompt,
      }, (res) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!res || !res.success) return reject(new Error(res?.error || 'Failed to extract prompt from Tab 1'));
        resolve(res);
      });
    });

    if (isTwoStageStopped()) return;

    extractedPrompt = stage1Response.extractedPrompt || '';
    console.log('[BOLTHAVEN EXT] ✓ Stage 1 prompt extracted, length:', extractedPrompt.length);

    await fetch(`${COMPANION_URL}/two-stage-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        step: 'stage1_completed',
        node_id: payload?.nodeId,
        group_name: groupKey,
        condo_name: resolvedCondoName,
        prefix: payload?.prefix,
        extracted_prompt: extractedPrompt,
        message: 'Tab 1 prompt extracted! Switching to Tab 2...',
      }),
    }).catch(() => {});
  }

  if (isTwoStageStopped()) return;

  // 4. Step 2: Acquire attachment mutex for safe exclusive composer focus & file attachment, dispatch, and release!
  console.log('[BOLTHAVEN EXT] Waiting for attachment lock for Hero generation tab:', tab2.id);
  const releaseLock = await acquireAttachmentMutex();
  const heroJobId = `hero_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  let stage2Response = null;
  let lastSendError = null;

  try {
    if (isTwoStageStopped()) return;
    console.log('[BOLTHAVEN EXT] Acquired attachment lock! Focusing generation tab:', tab2.id, tab2.title);
    await focusTab(tab2.id);
    await ensureContentScriptInjected(tab2.id);
    await delay(400);
    if (isTwoStageStopped()) return;

    const totalAttachCount = (resolvedRefImg ? 1 : 0) + resolvedCondoImgs.length + resolvedEnhancedImgs.length;
    await fetch(`${COMPANION_URL}/two-stage-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        step: 'stage2_running',
        node_id: payload?.nodeId,
        group_name: groupKey,
        condo_name: resolvedCondoName,
        prefix: payload?.prefix,
        message: `Attaching ${resolvedRefImg ? 'Reference Image (1st) + ' : ''}${resolvedCondoImgs.length + resolvedEnhancedImgs.length} property/enhanced photos, and pasting prompt...`,
      }),
    }).catch(() => {});

    for (let attempt = 1; attempt <= 2; attempt++) {
      if (isTwoStageStopped()) {
        console.log('[BOLTHAVEN EXT] Hero generation aborted by user before dispatch');
        return;
      }
      try {
        await ensureContentScriptInjected(tab2.id);
        stage2Response = await new Promise((resolve, reject) => {
          chrome.tabs.sendMessage(tab2.id, {
            action: 'EXECUTE_STAGE2_STAGING',
            heroJobId,
            extractedPrompt: extractedPrompt || resolvedPrompt,
            referenceImage: resolvedRefImg, // 1st: manual reference image
            condoImages: resolvedCondoImgs, // 2nd: 1.png, 2.png, 3.png
            enhancedImages: resolvedEnhancedImgs, // 3rd: interior/enhanced images
            condoName: resolvedCondoName,
            prefix: payload.prefix,
            groupName: groupKey,
            nodeId: payload.nodeId,
            listingCode,
          }, (res) => {
            if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
            if (!res || !res.success) return reject(new Error(res?.error || 'Failed to submit Hero staging to ChatGPT'));
            resolve(res);
          });
        });
        if (stage2Response) break;
      } catch (err) {
        lastSendError = err;
        if (isTwoStageStopped()) {
          console.log('[BOLTHAVEN EXT] Hero generation aborted by user during Stage 2');
          return;
        }
        console.warn(`[BOLTHAVEN EXT] Attempt ${attempt} to dispatch EXECUTE_STAGE2_STAGING failed:`, err.message);
        await delay(1000);
      }
    }
  } finally {
    // Release the attachment lock immediately so other worker tabs and groups can attach and send!
    releaseLock();
  }

  if (!stage2Response) {
    throw lastSendError || new Error('Could not establish connection to ChatGPT tab');
  }

  if (isTwoStageStopped()) return;

  console.log('[BOLTHAVEN EXT] ✓ Hero Staging submitted to ChatGPT tab. Awaiting AI generation & download (heroJobId:', heroJobId, ')...');

  // Wait for content script to detect finished Hero image, trigger download, and notify background
  const heroGenResult = await waitForHeroGeneration(heroJobId, 360000);
  if (!heroGenResult || !heroGenResult.success) {
    throw new Error(heroGenResult?.error || 'ChatGPT Hero image generation timed out or failed');
  }

  if (isTwoStageStopped()) return;

  console.log('[BOLTHAVEN EXT] ✓ Hero Image generated & downloaded!', heroGenResult);
  await fetch(`${COMPANION_URL}/two-stage-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      is_running: false,
      step: 'completed',
      node_id: payload?.nodeId,
      group_name: groupKey,
      condo_name: resolvedCondoName,
      listing_code: listingCode,
      prefix: payload?.prefix,
      extracted_prompt: extractedPrompt,
      images_attached: heroGenResult.imagesAttached || stage2Response?.imagesAttached || 4,
      result_url: heroGenResult.result_url || '',
      downloaded_file: heroGenResult.filename || '',
      message: `✓ Hero Image generated and downloaded (${heroGenResult.filename || 'fb_hero.png'})!`,
    }),
  }).catch(() => {});
}

// ─── Companion Polling Loop ──────────────────────────────────────────────────
// Poll the companion service every 2 seconds for pending automation commands.
// This bridges Node.js companion → Chrome extension without native messaging setup.

let isPollingCompanion = false;
let pollCycleCount = 0;

async function captureOriginStorageForUrl(targetUrl) {
  if (!targetUrl) return null;
  let targetOrigin = '';
  let targetHost = '';
  try {
    const u = new URL(targetUrl);
    targetOrigin = u.origin;
    targetHost = u.hostname;
  } catch {
    return null;
  }
  if (!targetOrigin || !targetHost) return null;

  try {
    const allTabs = await chrome.tabs.query({});
    let tab = allTabs.find((t) => {
      try {
        return t.url && new URL(t.url).hostname === targetHost;
      } catch {
        return false;
      }
    });
    if (tab && tab.status === 'loading') {
      const waitStart = Date.now();
      while (Date.now() - waitStart < 3000) {
        await new Promise((r) => setTimeout(r, 250));
        const updated = await chrome.tabs.get(tab.id).catch(() => null);
        if (!updated || updated.status !== 'loading') {
          tab = updated || tab;
          break;
        }
      }
    }
    if (!tab || !tab.id) return null;
    const res = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const out = {};
        let totalBytes = 0;
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k) continue;
          const v = localStorage.getItem(k);
          if (typeof v !== 'string') continue;
          if (totalBytes + k.length + v.length > 180000) break;
          out[k] = v;
          totalBytes += k.length + v.length;
        }
        return out;
      },
    }).catch(() => null);
    const kv = res && res[0] ? res[0].result : null;
    if (kv && Object.keys(kv).length > 0) {
      return { origin: targetOrigin, localStorage: kv };
    }
  } catch (_) {}
  return null;
}

async function syncProfileCookiesNow(opts = {}) {
  const { targetUrl = '', requestId = '', profileKey: hintKey = '', profileName: hintName = '' } = opts || {};
  const extProf = await getExtensionProfile();
  const profileKey = hintKey || extProf.profileKey || extProf.profileName || '';
  const profileName = extProf.profileName || hintName || profileKey || 'Current Profile';
  const email = extProf.email || '';

  const groups = await getTabGroupsWithTabs().catch(() => []);
  await fetch(`${COMPANION_URL}/pair-extension`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profileName, profileKey, email, tabGroups: groups }),
  }).catch(() => {});

  let originStorage = targetUrl ? await captureOriginStorageForUrl(targetUrl).catch(() => null) : null;
  if (!originStorage && (!targetUrl || !targetUrl.includes('chatgpt.com'))) {
    originStorage = await captureOriginStorageForUrl('https://chatgpt.com/').catch(() => null);
  }
  let allCookies = [];
  if (chrome.cookies?.getAll) {
    allCookies = await chrome.cookies.getAll({}).catch(() => []);
  }

  await fetch(`${COMPANION_URL}/profile-cookies`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      profileKey,
      profileName,
      email,
      cookies: allCookies,
      originStorage,
      targetUrl,
      requestId,
    }),
  });

  return { success: true, count: groups.length, cookieCount: allCookies.length };
}

async function getExtensionProfile() {
  // 1. Check Chrome signed-in email cleanly (exact known aliases only — never substring-match "zin"/"hsu")
  let detectedEmail = '';
  const stored = await chrome.storage.local.get(['profileName', 'profileKey', 'email', 'userExplicit']);
  try {
    const userInfo = await new Promise((resolve) => {
      if (chrome.identity && chrome.identity.getProfileUserInfo) {
        chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' }, (u) => resolve(u));
      } else {
        resolve(null);
      }
    });
    if (userInfo && userInfo.email) {
      const email = userInfo.email.toLowerCase().trim();
      detectedEmail = email;
      if (email === 'hsuyeenandar417@gmail.com') {
        await chrome.storage.local.set({ profileName: 'Hsu (Profile 14)', profileKey: 'Profile 14', email, userExplicit: true });
        return { profileName: 'Hsu', profileKey: 'Profile 14', email };
      } else if (email === 'notezinwai@gmail.com') {
        await chrome.storage.local.set({ profileName: 'Note Zin Wai (Profile 2)', profileKey: 'Profile 2', email, userExplicit: true });
        return { profileName: 'Note Zin Wai', profileKey: 'Profile 2', email };
      }
      // Heal any profileKey previously poisoned by the old "zin"/"hsu" substring check
      const prevEmail = String(stored.email || '').toLowerCase().trim();
      const poisonedByOldMatch =
        (stored.profileKey === 'Profile 2' && email !== 'notezinwai@gmail.com') ||
        (stored.profileKey === 'Profile 14' && email !== 'hsuyeenandar417@gmail.com') ||
        (prevEmail && prevEmail !== email);
      if (poisonedByOldMatch) {
        await chrome.storage.local.set({ email, profileKey: '', profileName: '' });
        return { profileName: email, profileKey: '', email };
      }
      await chrome.storage.local.set({ email });
    }
  } catch (e) {}

  // 2. User selection from popup (or companion-resolved stored key)
  if (stored.profileKey) {
    return {
      profileName: stored.profileName || stored.profileKey,
      profileKey: stored.profileKey,
      email: detectedEmail || stored.email || '',
    };
  }

  return {
    profileName: detectedEmail || stored.profileName || 'Active Chrome Profile',
    profileKey: '',
    email: detectedEmail || stored.email || '',
  };
}

async function pollCompanion() {
  if (isPollingCompanion) return;
  isPollingCompanion = true;
  try {
    const { profileKey, profileName, email } = await getExtensionProfile();

    // Every 5th cycle (~4s), push live tab group data to companion so counts stay accurate
    pollCycleCount++;
    if (pollCycleCount % 5 === 0) {
      try {
        const groups = await getTabGroupsWithTabs();
        if (groups && groups.length > 0) {
          fetch(`${COMPANION_URL}/pair-extension`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ profileName, profileKey, email, tabGroups: groups }),
          }).catch(() => {});
        }
      } catch (e) {}
    }

    const resp = await fetch(`${COMPANION_URL}/poll-command?profile_key=${encodeURIComponent(profileKey)}&email=${encodeURIComponent(email || '')}&ext_v=1.0.8`, { signal: AbortSignal.timeout(3000) });
    if (!resp.ok) return;
    const data = await resp.json();
    if (data.resolvedProfileKey && (!profileKey || (email && data.resolvedProfileKey !== profileKey))) {
      chrome.storage.local.set({ profileKey: data.resolvedProfileKey }).catch(() => {});
    }
    if (data.status === 'command' && data.command) {
      const { action, payload } = data.command;
      console.log('[BOLTHAVEN EXT] Received command from companion:', action, payload?.groupName || '');

      // Universal profile guard:
      // If this command is targeted to a specific profile, verify it matches this extension instance.
      // If there is a mismatch, REJECT it immediately and re-queue so the intended profile extension can pick it up!
      const normKey = (k) => {
        const s = (k || '').trim().replace(/\s+/g, '').toLowerCase();
        if (s === 'pro' || s === 'profile2') return 'profile2';
        if (s === 'hsu' || s === 'profile14') return 'profile14';
        return s;
      };
      const cmdTargetProfile = normKey(payload?.profileKey || payload?.profile_key || '');
      const resolvedExtKey = data.resolvedProfileKey || profileKey || '';
      const myProfileKey = normKey(resolvedExtKey);
      if (cmdTargetProfile && myProfileKey && cmdTargetProfile !== myProfileKey) {
        console.warn(`[BOLTHAVEN EXT] ⚠️ Rejecting command "${action}" targeted at "${payload?.profileKey}" — this extension is "${profileKey}". Re-queuing...`);
        fetch(`${COMPANION_URL}/requeue-command`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, payload }),
        }).catch(() => {});
        setTimeout(pollCompanion, 150);
        return;
      }

      if (action === 'RELOAD_EXTENSION') {
        console.log('[BOLTHAVEN EXT] Reloading extension via companion command...');
        chrome.runtime.reload();
        return;
      } else if (action === 'INSPECT_CHATGPT') {
        const focusedTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const allTabs = await chrome.tabs.query({});
        const chatTab = (focusedTabs.length > 0 && (focusedTabs[0].url || '').includes('chatgpt.com'))
          ? focusedTabs[0]
          : (allTabs.find((t) => t.active && (t.url || '').includes('chatgpt.com')) || allTabs.find((t) => (t.url || '').includes('chatgpt.com')));
        if (chatTab) {
          let mainWorldInfo = null;
          try {
            const results = await chrome.scripting.executeScript({
              target: { tabId: chatTab.id },
              world: 'MAIN',
              func: (shouldClick) => {
                const pm = document.querySelector('.ProseMirror, #prompt-textarea, textarea');
                let insertStatus = 'none';
                if (pm && shouldClick) {
                  pm.focus();
                  // Try document.execCommand('insertText')
                  const testText = 'Hello Test Prompt from Antigravity';
                  const sel = window.getSelection();
                  const range = document.createRange();
                  range.selectNodeContents(pm);
                  sel.removeAllRanges();
                  sel.addRange(range);
                  const success = document.execCommand('insertText', false, testText);
                  insertStatus = `execCommand insertText: ${success}, text: ${pm.textContent}`;
                }

                const allBtns = Array.from(document.querySelectorAll('button')).map(b => ({
                  aria: b.getAttribute('aria-label'),
                  testid: b.getAttribute('data-testid'),
                  tag: b.tagName,
                  disabled: b.disabled,
                  ariaDisabled: b.getAttribute('aria-disabled'),
                  text: (b.innerText || b.textContent || '').trim().slice(0, 20),
                  rect: {
                    x: Math.round(b.getBoundingClientRect().x),
                    y: Math.round(b.getBoundingClientRect().y),
                    w: Math.round(b.getBoundingClientRect().width),
                    h: Math.round(b.getBoundingClientRect().height),
                  },
                  svg: Boolean(b.querySelector('svg')),
                  svgPath: b.querySelector('svg path')?.getAttribute('d')?.slice(0, 40) || '',
                }));

                const explicit = (
                  document.querySelector('button[data-testid="send-button"]') ||
                  document.querySelector('button[data-testid="composer-send-button"]') ||
                  document.querySelector('button[aria-label="Send prompt"]') ||
                  document.querySelector('button[aria-label="Send message"]') ||
                  document.querySelector('button[aria-label="Send"]')
                );
                let btn = explicit;
                if (!btn) {
                  // Find circular button near the bottom right of prompt textarea
                  const promptEl = document.querySelector('.ProseMirror, #prompt-textarea');
                  const pRect = promptEl?.getBoundingClientRect();
                  const candidates = Array.from(document.querySelectorAll('button')).filter(b => {
                    if (b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
                    const aria = (b.getAttribute('aria-label') || '').toLowerCase();
                    if (aria.includes('stop') || aria.includes('editor') || aria.includes('attach') || aria.includes('mic') || aria.includes('voice') || aria.includes('model') || aria.includes('files') || aria.includes('projects')) return false;
                    const r = b.getBoundingClientRect();
                    if (r.width < 20 || r.width > 55 || r.height < 20 || r.height > 55) return false;
                    if (pRect && r.bottom < pRect.top) return false;
                    return Boolean(b.querySelector('svg'));
                  });
                  if (candidates.length > 0) {
                    candidates.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
                    btn = candidates[0];
                  }
                }

                return {
                  hasBtn: Boolean(btn),
                  btnDisabled: btn?.disabled,
                  btnAria: btn?.getAttribute('aria-label'),
                  btnTestId: btn?.getAttribute('data-testid'),
                  btnOuter: btn?.outerHTML?.slice(0, 150),
                  allBtns: allBtns.filter(b => b.svg || b.aria),
                  pmKeys,
                  pmTag: pm?.tagName,
                  insertStatus,
                };
              },
              args: [Boolean(payload?.tryClick)],
            });
            mainWorldInfo = results?.[0]?.result;
          } catch (e) {
            mainWorldInfo = { error: e.message };
          }

          await ensureContentScriptInjected(chatTab.id);
          chrome.tabs.sendMessage(chatTab.id, { action: 'INSPECT_CHATGPT', tryClick: payload?.tryClick }, (resp) => {
            const err = chrome.runtime.lastError?.message;
            fetch(`${COMPANION_URL}/report-inspect`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...(resp || {}), mainWorldInfo, tabId: chatTab.id, lastError: err }),
            }).catch(() => {});
          });
        } else {
          fetch(`${COMPANION_URL}/report-inspect`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ error: 'No chatgpt.com tab found in this Chrome profile' }),
          }).catch(() => {});
        }
      } else if (action === 'TEST_ATTACH') {
        const focusedTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const allTabs = await chrome.tabs.query({});
        const chatTab = (focusedTabs.length > 0 && (focusedTabs[0].url || '').includes('chatgpt.com'))
          ? focusedTabs[0]
          : (allTabs.find((t) => t.active && (t.url || '').includes('chatgpt.com')) || allTabs.find((t) => (t.url || '').includes('chatgpt.com')));
        if (chatTab) {
          await ensureContentScriptInjected(chatTab.id);
          chrome.tabs.sendMessage(chatTab.id, { action: 'TEST_ATTACH' }, (resp) => {
            const err = chrome.runtime.lastError?.message;
            fetch(`${COMPANION_URL}/report-inspect`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(resp || { error: err || 'No response from tab' }),
            }).catch(() => {});
          });
        } else {
          fetch(`${COMPANION_URL}/report-inspect`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ error: 'No chatgpt.com tab found in this Chrome profile' }),
          }).catch(() => {});
        }
      } else if (action === 'TEST_SETUP_AND_SEND') {
        const focusedTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const allTabs = await chrome.tabs.query({});
        const chatTab = (focusedTabs.length > 0 && (focusedTabs[0].url || '').includes('chatgpt.com'))
          ? focusedTabs[0]
          : (allTabs.find((t) => t.active && (t.url || '').includes('chatgpt.com')) || allTabs.find((t) => (t.url || '').includes('chatgpt.com')));
        if (chatTab) {
          await ensureContentScriptInjected(chatTab.id);
          const sampleJob = {
            job_id: 'test-job-001',
            original_position: 1,
            source_file_path: '/storage/uploads/facebook-import/FB-20261029-182451-0004/image_001.jpg',
            resolved_prompt: 'Edit the attached original interior photograph into ONE clean, detailed, professional architectural real-estate image.',
          };
          chrome.tabs.sendMessage(chatTab.id, { action: 'SETUP_AND_SEND_JOB', job: sampleJob }, (resp) => {
            const err = chrome.runtime.lastError?.message;
            fetch(`${COMPANION_URL}/report-inspect`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(resp || { error: err || 'No response from tab' }),
            }).catch(() => {});
          });
        } else {
          fetch(`${COMPANION_URL}/report-inspect`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ error: 'No chatgpt.com tab found in this Chrome profile' }),
          }).catch(() => {});
        }
      } else if (action === 'DOWNLOAD_CURRENT_TAB_IMAGE') {
        const focusedTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const allTabs = await chrome.tabs.query({});
        const chatTab = (focusedTabs.length > 0 && (focusedTabs[0].url || '').includes('chatgpt.com'))
          ? focusedTabs[0]
          : (allTabs.find((t) => t.active && (t.url || '').includes('chatgpt.com')) || allTabs.find((t) => (t.url || '').includes('chatgpt.com')));
        if (chatTab) {
          await ensureContentScriptInjected(chatTab.id);
          const listingCode = payload?.listingCode || automation.listingCode || '';
          const pos = payload?.position || 1;
          const fileName = payload?.filename || (listingCode ? `${listingCode}-${pos}.png` : `enhanced_${pos}_${Date.now()}.png`);
          chrome.tabs.sendMessage(chatTab.id, {
            action: 'DOWNLOAD_CURRENT_ENHANCED_IMAGE',
            position: pos,
            listingCode,
            filename: fileName,
          }, (resp) => {
            const err = chrome.runtime.lastError?.message;
            fetch(`${COMPANION_URL}/report-inspect`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(resp || { error: err || 'No response from tab' }),
            }).catch(() => {});
          });
        } else {
          fetch(`${COMPANION_URL}/report-inspect`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ error: 'No chatgpt.com tab found in this Chrome profile' }),
          }).catch(() => {});
        }
      } else if (action === 'START_AUTOMATION') {
        startAutomation(payload)
          .then((result) => console.log('[BOLTHAVEN EXT] Automation start:', result))
          .catch((err) => console.warn('[BOLTHAVEN EXT] Automation start error:', err));
      } else if (action === 'START_TWO_STAGE_STAGING') {
        executeTwoStageStaging(payload).catch((err) => {
          if (twoStageAborted) return;
          console.warn('[BOLTHAVEN EXT] Two-stage staging warning:', err.message);
          fetch(`${COMPANION_URL}/two-stage-status`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ is_running: false, step: 'error', error: err.message }),
          }).catch(() => {});
        });
      } else if (action === 'RECOVER_HERO_IMAGE') {
        const { condoName, groupName, listingCode } = payload || {};
        const targetGroup = groupName || 'Facebook Hero IMG';
        console.log(`[BOLTHAVEN EXT] 🛟 Recovering Hero image strictly for group "${targetGroup}"...`);
        (async () => {
          try {
            const memTabs = await loadMemorizedTabs(targetGroup);
            const heroTabIds = memTabs.map((t) => t.id).filter(Boolean);
            if (heroTabIds.length > 0) {
              // Generation tab is the last tab in the group (Tab 2 in 2-stage mode, Tab 1 in 1-stage mode)
              const genTabId = heroTabIds[heroTabIds.length - 1];
              await ensureContentScriptInjected(genTabId);
              chrome.tabs.sendMessage(genTabId, {
                action: 'DOWNLOAD_CURRENT_HERO_IMAGE',
                condoName,
                groupName: targetGroup,
                listingCode,
              }, (resp) => {
                if (chrome.runtime.lastError) {}
                if (resp && resp.success) {
                  console.log(`[BOLTHAVEN EXT] ✓ Recovered Hero image strictly from tab ${genTabId}:`, resp.filename);
                }
              });
            } else {
              console.warn(`[BOLTHAVEN EXT] No memorized tabs found for group "${targetGroup}". Aborting recovery to avoid cross-tab pollution.`);
            }
          } catch (e) {
            console.warn('[BOLTHAVEN EXT] Recovery error:', e.message);
          }
        })();
      } else if (action === 'CLEAR_MEMORIZED_TABS') {
        const { groupName } = payload || {};
        if (groupName) {
          await clearMemorizedTabsForGroup(groupName);
          console.log(`[BOLTHAVEN EXT] ✕ Cleared memorized tabs for "${groupName}"`);
        }
      } else if (action === 'STOP_AUTOMATION') {
        const grp = payload?.groupName || payload?.group_name;
        if (grp) {
          await stopGroupAutomation(grp);
          console.log(`[BOLTHAVEN EXT] Automation stopped for group "${grp}"`);
        } else {
          await stopAllExtensionAutomation();
          console.log('[BOLTHAVEN EXT] Automation stopped by companion: all tabs aborted');
        }
      } else if (action === 'FOCUS_GROUP') {
        const { groupName, tabId, groupTabUrls, tabMode, workerCount, reuseSessionTabs } = payload || {};
        console.log('[BOLTHAVEN EXT] Direct tab group focus request:', groupName, tabId, tabMode, workerCount);
        if (tabId && !isNaN(Number(tabId))) {
          focusTab(Number(tabId));
        } else if (groupName) {
          ensureTabGroupOpen(groupName, groupTabUrls, tabMode, workerCount, reuseSessionTabs).catch((err) => {
            console.warn('[BOLTHAVEN EXT] Error ensuring tab group open:', err);
          });
        }
      } else if (action === 'RECOVER_MISSING_IMAGES') {
        recoverMissingDownloads(payload || {})
          .then((res) => console.log('[BOLTHAVEN EXT] Recover missing images result:', res))
          .catch((err) => console.warn('[BOLTHAVEN EXT] Recover missing images error:', err));
      } else if (action === 'SYNC_PROFILE_COOKIES') {
        syncProfileCookiesNow(payload || {})
          .then((res) => console.log('[BOLTHAVEN EXT] ✓ Auto-synced profile cookies:', res.cookieCount, payload?.profileKey || ''))
          .catch((err) => console.warn('[BOLTHAVEN EXT] Auto cookie sync error:', err));
      } else if (action === 'OPEN_URL') {
        const { url } = payload || {};
        if (url) {
          chrome.tabs.create({ url, active: true });
        }
      }
      // If we received and processed a command, poll again quickly for any queued commands
      setTimeout(pollCompanion, 100);
    }
  } catch (e) {
    // Companion may not be running yet — silently ignore
  } finally {
    isPollingCompanion = false;
  }
}

// Automatically ungroup any existing Chrome Tab Groups so the user has pure tabs
async function disbandAllExistingGroups() {
  try {
    const tabs = await chrome.tabs.query({});
    const groupedTabIds = tabs.filter((t) => t.groupId && t.groupId !== -1).map((t) => t.id);
    if (groupedTabIds.length > 0) {
      await chrome.tabs.ungroup(groupedTabIds).catch(() => {});
      console.log(`[BOLTHAVEN EXT] 🫧 Disbanded ${groupedTabIds.length} tab(s) into pure tabs`);
    }
  } catch (e) {}
}
disbandAllExistingGroups();

// Proactively ungroup any newly grouped tabs so user ALWAYS has 100% pure tabs
if (chrome.tabGroups && chrome.tabGroups.onCreated) {
  chrome.tabGroups.onCreated.addListener(async (group) => {
    try {
      const gTabs = await chrome.tabs.query({ groupId: group.id });
      if (gTabs.length > 0) {
        await chrome.tabs.ungroup(gTabs.map((t) => t.id)).catch(() => {});
        console.log(`[BOLTHAVEN EXT] 🫧 Auto-disbanded Chrome tab group "${group.title || group.id}" into pure tabs`);
      }
    } catch (e) {}
  });
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.groupId && changeInfo.groupId !== -1) {
    try {
      await chrome.tabs.ungroup(tabId).catch(() => {});
    } catch (e) {}
  }
});

// Poll every 500ms for swift reaction
setInterval(pollCompanion, 500);

// ── Social Post Dispatch & Autofill Handlers ──────────────────────────────────
async function fetchUrlAsDataUrl(rawUrl) {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('data:')) return rawUrl;
  const resp = await fetch(rawUrl);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} fetching ${rawUrl}`);
  const buffer = await resp.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  const mime = resp.headers.get('content-type') || 'image/jpeg';
  return `data:${mime};base64,${btoa(binary)}`;
}

async function ensureSocialScriptInjected(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['social_autofill.js'],
    });
  } catch (e) {
    console.warn('[BOLTHAVEN EXT] Could not inject social_autofill.js:', e.message);
  }
}

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.action === 'SYNC_DISPATCH') {
    (async () => {
      try {
        const stored = await chrome.storage.local.get(['profileKey', 'assignedBoxId']);
        const profileKey = request.profileKey ?? stored.profileKey ?? '';
        const boxId = request.boxId ?? stored.assignedBoxId ?? '';
        const params = new URLSearchParams();
        if (profileKey) params.set('profile_key', profileKey);
        if (boxId) params.set('box_id', boxId);
        // Default to fetching all staged boxes so the popup Box Selector dropdown can list every available box
        if (request.all !== false) params.set('all', '1');

        const resp = await fetch(`${COMPANION_URL}/dispatch-post?${params.toString()}`);
        const data = await resp.json();
        const rawItems = Array.isArray(data.items) ? data.items : [];
        const items = rawItems.map((item) => ({
          ...item,
          images: Array.isArray(item.images)
            ? item.images.map((img) => {
                let resolvedUrl = img.url || '';
                if (resolvedUrl.startsWith('/api/') || resolvedUrl.startsWith('/uploads/')) {
                  resolvedUrl = `http://localhost:8080${resolvedUrl}`;
                } else if (resolvedUrl.startsWith('/Users/') || resolvedUrl.startsWith('/tmp/')) {
                  resolvedUrl = `${COMPANION_URL}/local-image?path=${encodeURIComponent(resolvedUrl)}`;
                }
                return { ...img, url: resolvedUrl };
              })
            : [],
        }));
        try {
          await chrome.storage.local.set({ bolthavenDispatchItems: items });
        } catch (storageErr) {
          console.warn('[BOLTHAVEN EXT] Storage cache skipped:', storageErr.message);
        }
        sendResponse({ success: true, items, totalCount: data.totalCount || items.length });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.action === 'FILL_ACTIVE_TAB') {
    (async () => {
      try {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!activeTab || !activeTab.id) {
          return sendResponse({ success: false, error: 'No active browser tab found.' });
        }

        const payload = { ...(request.payload || {}) };
        const rawImages = Array.isArray(payload.images) ? payload.images : [];
        const dispatchId = payload.dispatchId ? String(payload.dispatchId) : '';
        const boxId = payload.boxId ? String(payload.boxId) : '';
        const batchItemId = payload.batchItemId ? String(payload.batchItemId) : '';
        if (!globalThis.__bolthavenFillAborted) {
          globalThis.__bolthavenFillAborted = new Set();
        }
        globalThis.__bolthavenFillAborted.delete(activeTab.id);
        await chrome.storage.local.set({
          bolthavenFillingState: {
            active: true,
            tabId: activeTab.id,
            label: rawImages.length > 0 ? `Filling ${rawImages.length} photo(s)...` : 'Filling text...',
            dispatchId,
            startedAt: Date.now(),
          },
        }).catch(() => {});
        const armTabPublishWatcher = async () => {
          if (!dispatchId) return;
          try {
            const storedMap = (await chrome.storage.local.get(['bolthavenTabDispatchMap'])).bolthavenTabDispatchMap || {};
            storedMap[String(activeTab.id)] = {
              dispatchId,
              boxId,
              batchItemId,
              title: payload.title || '',
              composerUrl: (activeTab.url || '').includes('business.facebook.com/latest/composer')
                ? activeTab.url
                : '',
              armedAt: Date.now(),
            };
            await chrome.storage.local.set({ bolthavenTabDispatchMap: storedMap });
          } catch (_) {}
          await ensureSocialScriptInjected(activeTab.id);
          await chrome.tabs.sendMessage(activeTab.id, {
            action: 'BOLTHAVEN_ARM_PUBLISH_WATCHER',
            dispatchId,
            boxId,
            batchItemId,
            title: payload.title || '',
          }).catch(() => {});
        };
        const tabUrl = (activeTab.url || '').toLowerCase();
        const isFacebookGroupTab =
          payload.platform === 'facebook_group' ||
          (tabUrl.includes('facebook.com') && tabUrl.includes('/groups/'));
        const isMetaTab =
          !isFacebookGroupTab &&
          (payload.platform === 'meta' ||
            tabUrl.includes('business.facebook.com') ||
            tabUrl.includes('facebook.com'));

        if (isFacebookGroupTab) {
          try {
            await chrome.windows.update(activeTab.windowId, { focused: true });
            await chrome.tabs.update(activeTab.id, { active: true });
            await delay(300);
          } catch (_) {}

          const fullText = (payload.description || '').trim();
          let localPaths = [];
          if (rawImages.length > 0) {
            try {
              const matResp = await fetch(`${COMPANION_URL}/dispatch-image/materialize`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ images: rawImages }),
              });
              const matData = await matResp.json();
              if (matData && Array.isArray(matData.paths)) {
                localPaths = matData.paths;
              }
            } catch (e) {
              console.warn('[BOLTHAVEN EXT] Group image materialize failed:', e.message);
            }
          }

          if (!globalThis.__bolthavenMetaFillLock) {
            globalThis.__bolthavenMetaFillLock = new Set();
          }
          if (globalThis.__bolthavenMetaFillLock.has(activeTab.id)) {
            return sendResponse({ success: false, error: 'Fill already in progress on this tab' });
          }
          globalThis.__bolthavenMetaFillLock.add(activeTab.id);

          const target = { tabId: activeTab.id };
          const cdp = (method, params = {}) => chrome.debugger.sendCommand(target, method, params);
          const evalPage = async (expression) => {
            const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
            return r?.result?.value;
          };

          let attachedCount = 0;
          let textFilled = false;
          let debugNote = '';

          try {
            await chrome.debugger.attach(target, '1.3');
            await cdp('DOM.enable');

            // 1. Ensure Facebook Group "Create post" dialog is open
            const dialogOpened = await evalPage(`(async () => {
              const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
              const findDialog = () =>
                Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
                  const t = (d.innerText || '').toLowerCase();
                  return t.includes('create post') || Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]'));
                }) || null;

              let dlg = findDialog();
              if (dlg) return true;

              const triggerEl = Array.from(document.querySelectorAll('div[role="button"], button, span')).find((el) => {
                const t = (el.textContent || '').trim().toLowerCase();
                return t === 'write something...' || t.startsWith('write something') || t.includes('create a public post');
              });
              const btn = triggerEl?.closest('[role="button"], button') || triggerEl;
              if (btn) {
                btn.scrollIntoView({ block: 'center' });
                btn.click();
              }

              const start = Date.now();
              while (Date.now() - start < 5500) {
                if (findDialog()) return true;
                await sleep(180);
              }
              return Boolean(findDialog());
            })()`);

            if (!dialogOpened) {
              debugNote = 'Create post dialog did not open';
            } else {
              // 2. Attach images via native CDP DOM.setFileInputFiles inside the Create post dialog
              if (localPaths.length > 0 && !globalThis.__bolthavenFillAborted?.has(activeTab.id)) {
                const markDialogFileInput = async () => {
                  return await evalPage(`(async () => {
                    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
                    const findDialog = () =>
                      Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
                        const t = (d.innerText || '').toLowerCase();
                        return t.includes('create post') || Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]'));
                      }) || null;
                    const dlg = findDialog();
                    if (!dlg) return false;

                    const pickInput = () => {
                      const list = Array.from(dlg.querySelectorAll('input[type="file"]'));
                      return list.find((i) => (i.accept || '').includes('image')) || list[list.length - 1] || null;
                    };

                    let fi = pickInput();
                    if (!fi) {
                      const photoBtn = Array.from(dlg.querySelectorAll('[role="button"], button')).find((el) => {
                        const a = (el.getAttribute('aria-label') || '').toLowerCase();
                        return a.includes('photo/video') || a.includes('photo') || a.includes('image');
                      });
                      if (photoBtn) {
                        photoBtn.click();
                        const t0 = Date.now();
                        while (Date.now() - t0 < 2800) {
                          fi = pickInput();
                          if (fi) break;
                          await sleep(150);
                        }
                      }
                    }
                    if (!fi) return false;
                    document.querySelectorAll('[data-bolthaven-group-file]').forEach((el) => el.removeAttribute('data-bolthaven-group-file'));
                    fi.setAttribute('data-bolthaven-group-file', '1');
                    return true;
                  })()`);
                };

                const inputReady = await markDialogFileInput();
                if (inputReady) {
                  const uploadOrder = payload.uploadOrder || 'one_by_one';
                  if (uploadOrder === 'all_at_once') {
                    const doc = await cdp('DOM.getDocument', { depth: -1 });
                    const q = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[data-bolthaven-group-file="1"]' });
                    if (q?.nodeId) {
                      await cdp('DOM.setFileInputFiles', { nodeId: q.nodeId, files: localPaths });
                      attachedCount = localPaths.length;
                      await delay(800);
                    }
                  } else {
                    for (let i = 0; i < localPaths.length; i++) {
                      if (globalThis.__bolthavenFillAborted?.has(activeTab.id)) break;
                      await chrome.storage.local.set({
                        bolthavenFillingState: {
                          active: true,
                          tabId: activeTab.id,
                          label: `Uploading photo ${i + 1}/${localPaths.length}...`,
                          dispatchId,
                          startedAt: Date.now(),
                        },
                      }).catch(() => {});
                      await markDialogFileInput();
                      const doc = await cdp('DOM.getDocument', { depth: -1 });
                      const q = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[data-bolthaven-group-file="1"]' });
                      if (q?.nodeId) {
                        await cdp('DOM.setFileInputFiles', { nodeId: q.nodeId, files: [localPaths[i]] });
                        attachedCount++;
                        await delay(550);
                      }
                    }
                  }
                } else {
                  debugNote = 'Could not locate photo input inside Create post dialog';
                }
              }

              // 3. Fill caption via native CDP Input.insertText so Facebook Lexical stays 100% synced
              if (fullText && !globalThis.__bolthavenFillAborted?.has(activeTab.id)) {
                await chrome.storage.local.set({
                  bolthavenFillingState: {
                    active: true,
                    tabId: activeTab.id,
                    label: 'Filling group caption...',
                    dispatchId,
                    startedAt: Date.now(),
                  },
                }).catch(() => {});

                const boxCoords = await evalPage(`(() => {
                  const dlg = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => {
                    const t = (d.innerText || '').toLowerCase();
                    return t.includes('create post') || Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]'));
                  });
                  if (!dlg) return null;
                  const ed = dlg.querySelector('div[role="textbox"][contenteditable="true"]') || dlg.querySelector('[contenteditable="true"]');
                  if (!ed) return null;
                  ed.scrollIntoView({ block: 'center' });
                  ed.focus();
                  const r = ed.getBoundingClientRect();
                  return { x: Math.round(r.left + Math.min(40, r.width / 2)), y: Math.round(r.top + Math.min(24, r.height / 2)) };
                })()`);

                if (boxCoords) {
                  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: boxCoords.x, y: boxCoords.y, button: 'left', clickCount: 1 });
                  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: boxCoords.x, y: boxCoords.y, button: 'left', clickCount: 1 });
                  await delay(120);
                  // Select all & clear any leftover draft text
                  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 4 });
                  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 4 });
                  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
                  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
                  await delay(100);

                  const splitBodyAndHashtags = (txt) => {
                    const allLines = String(txt || '').split(/\r?\n/);
                    const hashtags = [];
                    const seen = new Set();
                    const isTag = (tok) => /^#[\p{L}\p{M}\p{N}_]+$/u.test(tok) && /\p{L}/u.test(tok);
                    const keptLines = [];
                    for (const line of allLines) {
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

                  const { body: bodyText, hashtags } = splitBodyAndHashtags(fullText);
                  if (bodyText) {
                    const lines = bodyText.split('\n');
                    for (let li = 0; li < lines.length; li++) {
                      if (lines[li]) {
                        await cdp('Input.insertText', { text: lines[li] });
                      }
                      if (li < lines.length - 1) {
                        await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                      }
                    }
                    await delay(200);
                  }

                  if (hashtags.length > 0 && !globalThis.__bolthavenFillAborted?.has(activeTab.id)) {
                    if (bodyText) {
                      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                      await delay(100);
                      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                      await delay(140);
                    }
                    for (let hIdx = 0; hIdx < hashtags.length; hIdx++) {
                      if (globalThis.__bolthavenFillAborted?.has(activeTab.id)) break;
                      const tag = hashtags[hIdx];
                      await cdp('Input.insertText', { text: tag });
                      const optionRect = await evalPage(`(async () => {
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
                      })()`);
                      if (optionRect) {
                        await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                        await delay(300);
                        const stillOpen = await evalPage(`(() => Array.from(
                          document.querySelectorAll('[role="listbox"] [role="option"], ul[role="listbox"] li, div[role="listbox"] div[role="option"]')
                        ).some((el) => {
                          const r = el.getBoundingClientRect();
                          return r.width > 40 && r.height > 16;
                        }))()`);
                        if (stillOpen) {
                          await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: optionRect.x, y: optionRect.y, button: 'left', clickCount: 1 });
                          await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: optionRect.x, y: optionRect.y, button: 'left', clickCount: 1 });
                          await delay(300);
                        }
                      } else {
                        await delay(150);
                      }
                      if (hIdx < hashtags.length - 1) {
                        await cdp('Input.insertText', { text: ' ' });
                        await delay(160);
                      }
                    }
                  }
                  await delay(200);
                  const typedLen = await evalPage(`(() => {
                    const dlg = Array.from(document.querySelectorAll('div[role="dialog"]')).find((d) => Boolean(d.querySelector('div[role="textbox"][contenteditable="true"]')));
                    const ed = dlg?.querySelector('div[role="textbox"][contenteditable="true"]');
                    return (ed?.innerText || '').trim().length;
                  })()`);
                  textFilled = Number(typedLen || 0) >= Math.min(8, fullText.length);
                }
              }
            }
          } catch (err) {
            debugNote = err?.message || 'Facebook Group fill error';
          } finally {
            await chrome.debugger.detach(target).catch(() => {});
            globalThis.__bolthavenMetaFillLock.delete(activeTab.id);
            await chrome.storage.local.remove('bolthavenFillingState').catch(() => {});
          }

          const overallOk = (localPaths.length === 0 || attachedCount > 0) && (!fullText || textFilled);
          await chrome.scripting.executeScript({
            target: { tabId: activeTab.id },
            func: (msg, ok) => {
              const old = document.getElementById('bolthaven-autofill-toast');
              if (old) old.remove();
              const t = document.createElement('div');
              t.id = 'bolthaven-autofill-toast';
              t.style.cssText = `position:fixed;bottom:20px;right:20px;z-index:2147483647;background:${ok ? '#064E3B' : '#7F1D1D'};color:#F8FAFC;border:1px solid ${ok ? '#10B981' : '#EF4444'};border-radius:10px;padding:10px 14px;font-family:-apple-system,sans-serif;font-size:12px;font-weight:600;box-shadow:0 10px 25px rgba(0,0,0,0.45);pointer-events:none;`;
              t.textContent = `BoltHaven: ${msg}`;
              document.body.appendChild(t);
              setTimeout(() => t.remove(), 4500);
            },
            args: [
              overallOk
                ? `Filled FB Group (${attachedCount}/${localPaths.length} photos${textFilled ? ' + caption' : ''})`
                : `Group fill issue (${debugNote || 'verify post dialog'})`,
              overallOk,
            ],
          }).catch(() => {});

          if (!overallOk) {
            return sendResponse({ success: false, error: `Facebook Group fill failed (${debugNote || 'verification failed'})` });
          }
          await armTabPublishWatcher();
          return sendResponse({ success: true, platform: 'facebook_group', attachedCount, textFilled, dispatchId });
        }

        if (isMetaTab) {
          // Give the Meta tab real Chrome focus and wait for popup close to settle
          try {
            await chrome.windows.update(activeTab.windowId, { focused: true });
            await chrome.tabs.update(activeTab.id, { active: true });
            await delay(350);
          } catch (_) {}

          const fullText = (payload.description || '').trim();
          let localPaths = [];
          if (rawImages.length > 0) {
            try {
              const matResp = await fetch(`${COMPANION_URL}/dispatch-image/materialize`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ images: rawImages }),
              });
              const matData = await matResp.json();
              if (matData && Array.isArray(matData.paths)) {
                localPaths = matData.paths;
              }
            } catch (e) {
              console.warn('[BOLTHAVEN EXT] Materialize failed:', e.message);
            }
          }

          const target = { tabId: activeTab.id };
          if (globalThis.__bolthavenMetaFillLock && globalThis.__bolthavenMetaFillLock.has(activeTab.id)) {
            return sendResponse({ success: false, error: 'Meta fill already in progress on this tab' });
          }
          if (!globalThis.__bolthavenMetaFillLock) {
            globalThis.__bolthavenMetaFillLock = new Set();
          }
          globalThis.__bolthavenMetaFillLock.add(activeTab.id);
          const cdp = (method, params = {}) => chrome.debugger.sendCommand(target, method, params);
          const cdpClick = async (x, y) => {
            await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
            await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
            await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
          };
          const evalPage = async (expression) => {
            const r = await cdp('Runtime.evaluate', { expression, returnByValue: true });
            return r?.result?.value;
          };

          let attachedCount = 0;
          let textFilled = false;
          let debugNote = '';
          let domDiagSummary = null;

          await chrome.debugger.detach(target).catch(() => {});
          await chrome.debugger.attach(target, '1.3');
          try {
            await cdp('Page.enable');
            await cdp('DOM.enable');

            // Helper: Collect DOM diagnostics & find best Meta Post Text editor (main doc + accessible iframes + shadow roots)
            const detectMetaTextEditor = async () => {
              return await evalPage(`(() => {
                const collectRoots = () => {
                  const roots = [{ doc: document, frameOffsetX: 0, frameOffsetY: 0, frameLabel: "main" }];
                  const walkShadow = (rootNode, ox, oy, label) => {
                    try {
                      for (const el of rootNode.querySelectorAll("*")) {
                        if (el.shadowRoot) {
                          roots.push({ doc: el.shadowRoot, frameOffsetX: ox, frameOffsetY: oy, frameLabel: label + ">shadow" });
                          walkShadow(el.shadowRoot, ox, oy, label + ">shadow");
                        }
                      }
                    } catch (_) {}
                  };
                  walkShadow(document, 0, 0, "main");
                  const iframes = Array.from(document.querySelectorAll("iframe"));
                  iframes.forEach((ifr, idx) => {
                    try {
                      const idoc = ifr.contentDocument;
                      if (idoc) {
                        const ir = ifr.getBoundingClientRect();
                        roots.push({ doc: idoc, frameOffsetX: ir.left, frameOffsetY: ir.top, frameLabel: "iframe#" + idx });
                        walkShadow(idoc, ir.left, ir.top, "iframe#" + idx);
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
                  const pushEl = (el) => {
                    if (el && !seen.has(el)) {
                      seen.add(el);
                      els.push(el);
                    }
                  };
                  doc.querySelectorAll('[contenteditable], [role="textbox"], textarea, input[type="text"], [data-lexical-editor], [data-slate-editor]').forEach(pushEl);
                  try {
                    doc.querySelectorAll("div, span, p").forEach((el) => {
                      if (el.isContentEditable) pushEl(el);
                    });
                  } catch (_) {}

                  for (const el of els) {
                    const rect = el.getBoundingClientRect();
                    const style = window.getComputedStyle(el);
                    const isHidden =
                      rect.width < 10 ||
                      rect.height < 10 ||
                      style.display === "none" ||
                      style.visibility === "hidden" ||
                      style.opacity === "0" ||
                      Boolean(el.closest('[aria-hidden="true"]'));

                    const ariaLabel = el.getAttribute("aria-label") || "";
                    const placeholder = el.getAttribute("placeholder") || el.getAttribute("data-placeholder") || el.getAttribute("aria-placeholder") || "";
                    const role = el.getAttribute("role") || "";
                    const ce = el.getAttribute("contenteditable");
                    const insidePostDetails = Boolean(el.closest('[data-surface*="lib:bizweb_create_post:post_details"]'));
                    const insideComposer = Boolean(
                      el.closest('[data-pagelet="BusinessComposerLayoutContainer"]') ||
                      el.closest('[data-surface*="bizweb_create_post:left_panel"]')
                    );
                    const insidePreview = Boolean(el.closest('[data-surface*="preview"]'));
                    const isGrammarly = el.tagName === "GRAMMARLY-EXTENSION" || Boolean(el.closest("grammarly-extension"));

                    diag.push({
                      frame: frameLabel,
                      tag: el.tagName,
                      role,
                      ce,
                      isCE: Boolean(el.isContentEditable),
                      lexical: el.hasAttribute("data-lexical-editor"),
                      slate: el.hasAttribute("data-slate-editor"),
                      draft: el.classList.contains("notranslate"),
                      w: Math.round(rect.width),
                      h: Math.round(rect.height),
                      hidden: isHidden,
                      insidePostDetails,
                      insideComposer,
                      insidePreview,
                      ariaLabel: ariaLabel.slice(0, 40),
                      placeholder: placeholder.slice(0, 40),
                    });

                    if (isHidden || insidePreview || isGrammarly) continue;
                    if (role === "combobox" || el.type === "search") continue;
                    if (rect.width < 100 || rect.height < 12) continue;

                    const isEditable = el.isContentEditable || ce === "true" || ce === "" || el.tagName === "TEXTAREA" || role === "textbox";
                    if (!isEditable) continue;

                    let score = 0;
                    if (insidePostDetails) score += 60;
                    if (insideComposer) score += 30;
                    if (el.classList.contains("notranslate") || el.classList.contains("_5rpu")) score += 25;
                    if (el.querySelector && el.querySelector('[data-contents="true"]')) score += 25;
                    if (el.hasAttribute("data-lexical-editor") || el.hasAttribute("data-slate-editor")) score += 20;
                    if (role === "textbox") score += 15;
                    if (rect.width >= 200) score += 15;
                    const labelHint = (ariaLabel + " " + placeholder).toLowerCase();
                    if (/search|collaborator|username|page url|comment|link/.test(labelHint)) score -= 80;
                    if (el.tagName === "INPUT") score -= 40;

                    if (score > 0 || insideComposer) {
                      scored.push({ el, score, rect, frameOffsetX, frameOffsetY, frameLabel });
                    }
                  }
                }

                scored.sort((a, b) => b.score - a.score);
                const best = scored[0] || null;
                if (!best) {
                  return { found: false, diag: diag.slice(0, 20), iframeCount: document.querySelectorAll("iframe").length };
                }

                best.el.scrollIntoView({ block: "center" });
                const r = best.el.getBoundingClientRect();
                return {
                  found: true,
                  score: best.score,
                  frame: best.frameLabel,
                  tag: best.el.tagName,
                  isTextarea: best.el.tagName === "TEXTAREA",
                  x: best.frameOffsetX + r.left + Math.min(40, r.width / 2),
                  y: best.frameOffsetY + r.top + Math.min(12, r.height / 2),
                  hasText: (best.el.innerText || best.el.textContent || best.el.value || "").trim().length > 0,
                  diag: diag.slice(0, 15),
                };
              })()`);
            };

            // 1. Fill Text FIRST (clean focus, before any media popover opens)
            if (fullText) {
              let editorInfo = await detectMetaTextEditor();

              if (!editorInfo || !editorInfo.found) {
                await evalPage(`(() => {
                  const pd = document.querySelector('[data-surface*="lib:bizweb_create_post:post_details"]') || document;
                  const trigger = Array.from(pd.querySelectorAll('div[role="button"], button, span')).find(n => /^text$|^write a post/i.test((n.textContent || "").trim()));
                  if (trigger) (trigger.closest('[role="button"], button') || trigger).click();
                })()`);
                await delay(350);
                editorInfo = await detectMetaTextEditor();
              }

              domDiagSummary = editorInfo?.diag || [];
              console.log('[BOLTHAVEN META DIAG]', JSON.stringify({
                found: Boolean(editorInfo?.found),
                score: editorInfo?.score,
                frame: editorInfo?.frame,
                tag: editorInfo?.tag,
                iframeCount: editorInfo?.iframeCount,
                diagCount: domDiagSummary.length,
                diag: domDiagSummary,
              }));

              if (editorInfo && editorInfo.found) {
                await cdpClick(editorInfo.x, editorInfo.y);
                await delay(100);

                if (editorInfo.hasText) {
                  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 4, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
                  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 4, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
                  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
                  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
                  await delay(60);
                }

                const lines = fullText.split('\n');
                for (let li = 0; li < lines.length; li++) {
                  if (lines[li]) {
                    await cdp('Input.insertText', { text: lines[li] });
                  }
                  if (li < lines.length - 1) {
                    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                  }
                }
                await delay(250);

                const nonEmptyLines = fullText.split('\n').map((l) => l.trim()).filter(Boolean);
                const firstLine = (nonEmptyLines[0] || '').slice(0, 20);
                const lastLine = (nonEmptyLines[nonEmptyLines.length - 1] || '').slice(0, 20);
                const expectedLen = fullText.replace(/\s+/g, '').length;

                textFilled = await evalPage(`(() => {
                  const composerRoot =
                    document.querySelector('[data-pagelet="BusinessComposerLayoutContainer"]') ||
                    document.querySelector('[data-surface*="bizweb_create_post:left_panel"]') ||
                    document;
                  const surface = composerRoot.querySelector('[data-surface*="lib:bizweb_create_post:post_details"]') || composerRoot;
                  const ed =
                    surface.querySelector('div.notranslate._5rpu[contenteditable="true"]') ||
                    surface.querySelector('div.notranslate[contenteditable="true"]') ||
                    surface.querySelector('div[data-lexical-editor="true"][contenteditable="true"]') ||
                    surface.querySelector('[contenteditable="true"][role="textbox"]') ||
                    surface.querySelector('textarea');
                  if (!ed) return false;
                  const raw = (ed.innerText || ed.textContent || ed.value || '');
                  const compactLen = raw.replace(/\\s+/g, '').length;
                  const hasFirst = ${JSON.stringify(firstLine)} ? raw.includes(${JSON.stringify(firstLine)}) : true;
                  const hasLast = ${JSON.stringify(lastLine)} ? raw.includes(${JSON.stringify(lastLine)}) : true;
                  const hasLen = ${expectedLen} > 0 ? compactLen >= Math.floor(${expectedLen} * 0.85) : true;
                  return hasFirst && hasLast && hasLen;
                })()`);
                if (!textFilled) debugNote += 'text-not-verified ';
              } else {
                debugNote += `no-editor(cands=${domDiagSummary.length},iframes=${editorInfo?.iframeCount ?? 0}) `;
              }
            }

            // 2. Continue to Media Upload ONLY if text succeeded (or no text was requested)
            const textOkToContinue = !fullText || textFilled;
            if (textOkToContinue && localPaths.length > 0) {
              await cdp('Page.setInterceptFileChooserDialog', { enabled: true });

              let chooserParams = null;
              const onDebuggerEvent = (source, method, params) => {
                if (source.tabId === activeTab.id && method === 'Page.fileChooserOpened') {
                  chooserParams = {
                    mode: params?.mode || '',
                    frameId: params?.frameId || '',
                    backendNodeId: params?.backendNodeId || 0,
                  };
                  console.log('[BOLTHAVEN CDP] Page.fileChooserOpened:', JSON.stringify(chooserParams));
                }
              };
              chrome.debugger.onEvent.addListener(onDebuggerEvent);

              const countMediaThumbnails = () => evalPage(`(() => {
                const mediaSurf = document.querySelector('[data-surface*="lib:bizweb_create_post:media"]');
                const root = mediaSurf || document.querySelector('[data-surface*="bizweb_create_post:left_panel"]') || document;
                const mediaEls = root.querySelectorAll('img, video, [style*="background-image"]').length;
                const progressEls = root.querySelectorAll('[role="progressbar"], [aria-busy="true"]').length;
                return { mediaEls, progressEls };
              })()`);

              const waitForMediaThumbnails = async (beforeCount, timeoutMs = 20000, maxProgressTimeoutMs = 45000) => {
                const start = Date.now();
                let sawProgress = false;
                while (true) {
                  const elapsed = Date.now() - start;
                  const snap = await countMediaThumbnails();
                  if (snap.progressEls > 0) sawProgress = true;
                  if (snap.mediaEls > beforeCount) {
                    return { afterCount: snap.mediaEls, sawProgress };
                  }
                  const activeLimit = sawProgress ? maxProgressTimeoutMs : timeoutMs;
                  if (elapsed >= activeLimit) break;
                  await delay(300);
                }
                const finalSnap = await countMediaThumbnails();
                return { afterCount: finalSnap.mediaEls, sawProgress: sawProgress || finalSnap.progressEls > 0 };
              };

              let mediaStrategy = 'none';
              let filesAssigned = false;
              let uploadedSuccessCount = 0;
              const beforeSnap = await countMediaThumbnails();
              const beforeMediaCount = beforeSnap.mediaEls;

              const findMountedMediaInput = async () => {
                const res = await cdp('Runtime.evaluate', {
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
                return res?.result?.objectId || null;
              };

              const assignFileToObjectId = async (objId, filesList) => {
                const fileArr = Array.isArray(filesList) ? filesList : [filesList];
                // DOM.setFileInputFiles natively dispatches input/change events in Chromium;
                // dispatching synthetic events afterward can cause Meta's listener to upload twice.
                await cdp('DOM.setFileInputFiles', {
                  objectId: objId,
                  files: fileArr,
                });
              };

              const uploadFilesToMeta = async (filesList, idx) => {
                const fileArr = Array.isArray(filesList) ? filesList : [filesList];
                chooserParams = null;
                let assignedThis = false;
                let strategyThis = 'none';

                // Strategy A: Direct <input type="file"> inside active Media surface
                const directObjId = await findMountedMediaInput();
                if (directObjId) {
                  strategyThis = idx === 0 ? 'direct-media-input' : 'direct-media-input-next';
                  await assignFileToObjectId(directObjId, fileArr);
                  assignedThis = true;
                } else {
                  // Strategy B: Click Add photo/video button, then handle fileChooser, mounted input, or upload menu
                  const addBtnInfo = await evalPage(`(() => {
                    const composer =
                      document.querySelector('[data-pagelet="BusinessComposerLayoutContainer"]') ||
                      document.querySelector('[data-surface*="bizweb_create_post:left_panel"]') ||
                      document;
                    const mediaSurf = composer.querySelector('[data-surface*="lib:bizweb_create_post:media"]') || composer;
                    const candidates = Array.from(mediaSurf.querySelectorAll('div[role="button"], button, span'));
                    const el =
                      candidates.find(n => /^add photo\\/video$|^add photos$/i.test((n.textContent || '').trim())) ||
                      candidates.find(n => /add photo\\/video|add photo/i.test((n.textContent || '').trim()));
                    const btn = el ? (el.closest('[role="button"], button') || el) : null;
                    if (!btn) return null;
                    btn.scrollIntoView({ block: 'center', behavior: 'instant' });
                    const r = btn.getBoundingClientRect();
                    if (r.width <= 0 || r.height <= 0) return null;

                    const existingTexts = Array.from(document.querySelectorAll('[role="menuitem"], [role="menu"] [role="button"], [role="dialog"] [role="button"], div[role="button"], button'))
                      .map(n => (n.textContent || '').trim())
                      .filter(Boolean);

                    return {
                      x: r.left + r.width / 2,
                      y: r.top + r.height / 2,
                      beforeInputCount: document.querySelectorAll('input[type="file"]').length,
                      existingTexts: Array.from(new Set(existingTexts)),
                    };
                  })()`);

                  if (!addBtnInfo) {
                    debugNote += `no-add-btn(#${idx + 1}) `;
                    return { assigned: false, strategy: 'no-add-btn' };
                  }

                  await delay(80);
                  await cdpClick(addBtnInfo.x, addBtnInfo.y);
                  await delay(150);

                  const pollStart = Date.now();
                  let uploadActionCoords = null;
                  let mountedInputObjId = null;

                  while (Date.now() - pollStart < 2500) {
                    if (chooserParams && chooserParams.backendNodeId) {
                      strategyThis = `file-chooser-opened(${chooserParams.mode || 'select'})`;
                      break;
                    }

                    const mountedCheck = await cdp('Runtime.evaluate', {
                      expression: `(() => {
                        const s = document.querySelector('[data-surface*="lib:bizweb_create_post:media"]');
                        if (s) { const inp = s.querySelector('input[type="file"]'); if (inp && inp.isConnected) return inp; }
                        const all = Array.from(document.querySelectorAll('input[type="file"]'));
                        if (all.length > ${addBtnInfo.beforeInputCount}) {
                          const newer = all.find(el => (el.getAttribute('accept') || '').toLowerCase().includes('image')) || all[all.length - 1];
                          if (newer) return newer;
                        }
                        return null;
                      })()`,
                      returnByValue: false,
                    }).catch(() => null);

                    if (mountedCheck?.result?.objectId) {
                      mountedInputObjId = mountedCheck.result.objectId;
                      strategyThis = 'mounted-file-input';
                      break;
                    }

                    uploadActionCoords = await evalPage(`(() => {
                      const prevSet = new Set(${JSON.stringify(addBtnInfo.existingTexts || [])});
                      const nodes = Array.from(document.querySelectorAll('[role="menuitem"], [role="option"], div[role="button"], button, a[role="button"]'));
                      const scored = [];

                      for (const n of nodes) {
                        const r = n.getBoundingClientRect();
                        if (r.width <= 0 || r.height <= 0) continue;
                        if (n.closest('[aria-hidden="true"]')) continue;
                        const label = (n.getAttribute('aria-label') || n.textContent || '').trim();
                        if (!label || label.length > 80) continue;
                        const lower = label.toLowerCase();

                        if (/video|reel|template|story|cancel|close|help|learn|settings|publish|boost|finish later/.test(lower)) continue;

                        const isNew = !prevSet.has(label);
                        const inOverlay = Boolean(n.closest('[role="menu"], [role="dialog"], [role="listbox"], [data-visualcompletion]'));
                        const dist = Math.hypot((r.left + r.width / 2) - ${addBtnInfo.x}, (r.top + r.height / 2) - ${addBtnInfo.y});
                        // Never click the Add photo/video trigger button itself again
                        if (dist < 12) continue;
                        if (!isNew && !inOverlay) continue;

                        let score = 0;
                        if (/^(add photo|add photos|upload from desktop|upload photo|upload photos|from computer|from device)$/i.test(label)) score += 70;
                        else if (/(upload from desktop|upload photo|from computer|from device|select from computer|choose file|add photo)/i.test(lower)) score += 40;
                        else if (isNew && inOverlay && /photo|image|upload/i.test(lower)) score += 30;
                        else continue;

                        if (isNew) score += 25;
                        if (inOverlay) score += 20;
                        if (dist < 320) score += 15;

                        scored.push({ x: r.left + r.width / 2, y: r.top + r.height / 2, label, score, isNew, inOverlay });
                      }

                      scored.sort((a, b) => b.score - a.score);
                      const best = scored[0] || null;
                      if (!best) return null;
                      // Ensure menu item is visible inside viewport before clicking
                      const bestNode = nodes.find(n => {
                        const r = n.getBoundingClientRect();
                        return Math.abs((r.left + r.width / 2) - best.x) < 2 && Math.abs((r.top + r.height / 2) - best.y) < 2;
                      });
                      if (bestNode) {
                        bestNode.scrollIntoView({ block: 'nearest', behavior: 'instant' });
                        const r2 = bestNode.getBoundingClientRect();
                        return { ...best, x: r2.left + r2.width / 2, y: r2.top + r2.height / 2 };
                      }
                      return best;
                    })()`);

                    if (uploadActionCoords) {
                      strategyThis = `menu-click(${uploadActionCoords.label})`;
                      break;
                    }

                    await delay(150);
                  }

                  if (mountedInputObjId) {
                    await assignFileToObjectId(mountedInputObjId, fileArr);
                    assignedThis = true;
                  } else if (uploadActionCoords && !chooserParams) {
                    await cdpClick(uploadActionCoords.x, uploadActionCoords.y);

                    const waitStart = Date.now();
                    while (Date.now() - waitStart < 2500) {
                      if (chooserParams && chooserParams.backendNodeId) break;
                      const postClickInput = await cdp('Runtime.evaluate', {
                        expression: `(() => {
                          const s = document.querySelector('[data-surface*="lib:bizweb_create_post:media"]');
                          if (s) { const inp = s.querySelector('input[type="file"]'); if (inp && inp.isConnected) return inp; }
                          const menuInp = document.querySelector('[role="menu"] input[type="file"], [role="dialog"] input[type="file"]');
                          if (menuInp) return menuInp;
                          const all = Array.from(document.querySelectorAll('input[type="file"]'));
                          return all.find(el => (el.getAttribute('accept') || '').toLowerCase().includes('image') && el.multiple) || null;
                        })()`,
                        returnByValue: false,
                      }).catch(() => null);
                      if (postClickInput?.result?.objectId) {
                        mountedInputObjId = postClickInput.result.objectId;
                        strategyThis = 'post-menu-file-input';
                        await assignFileToObjectId(mountedInputObjId, fileArr);
                        assignedThis = true;
                        break;
                      }
                      await delay(150);
                    }
                  }

                  if (!assignedThis && chooserParams && chooserParams.backendNodeId) {
                    strategyThis = `file-chooser-opened(${chooserParams.mode || 'select'})`;
                    await cdp('DOM.setFileInputFiles', {
                      backendNodeId: chooserParams.backendNodeId,
                      files: fileArr,
                    });
                    assignedThis = true;
                  } else if (!assignedThis) {
                    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
                    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
                    await delay(150);
                    debugNote += uploadActionCoords ? `file-chooser-timeout(${uploadActionCoords.label}) ` : `no-upload-control(#${idx + 1}) `;
                  }
                }

                return { assigned: assignedThis, strategy: strategyThis };
              };

              const metaUploadMode = payload.uploadMode === 'parallel' ? 'parallel' : 'serial';
              try {
                if (metaUploadMode === 'parallel') {
                  if (!globalThis.__bolthavenFillAborted?.has(activeTab.id)) {
                    let stepRes = await uploadFilesToMeta(localPaths, 0);
                    for (let retry = 0; retry < 2 && !stepRes.assigned; retry++) {
                      if (globalThis.__bolthavenFillAborted?.has(activeTab.id)) break;
                      await delay(800);
                      stepRes = await uploadFilesToMeta(localPaths, 0);
                    }
                    mediaStrategy = `${stepRes.strategy}-parallel`;
                    if (stepRes.assigned) {
                      filesAssigned = true;
                      const renderSnap = await waitForMediaThumbnails(beforeMediaCount, 18000, 35000);
                      if (renderSnap.afterCount > beforeMediaCount || renderSnap.sawProgress) {
                        uploadedSuccessCount = Math.max(renderSnap.afterCount - beforeMediaCount, localPaths.length);
                      }
                    }
                  }
                } else {
                  for (let idx = 0; idx < localPaths.length; idx++) {
                    if (globalThis.__bolthavenFillAborted?.has(activeTab.id)) break;
                    const singleFile = localPaths[idx];
                    // Wait briefly if Meta still has an active upload progress bar from the previous photo
                    if (idx > 0) {
                      const busyStart = Date.now();
                      while (Date.now() - busyStart < 8000) {
                        if (globalThis.__bolthavenFillAborted?.has(activeTab.id)) break;
                        const snap = await countMediaThumbnails();
                        if (snap.progressEls === 0) break;
                        await delay(250);
                      }
                    }
                    if (globalThis.__bolthavenFillAborted?.has(activeTab.id)) break;
                    const curSnap = await countMediaThumbnails();
                    const countBeforeThis = curSnap.mediaEls;

                    let stepRes = await uploadFilesToMeta([singleFile], idx);
                    for (let retry = 0; retry < 2 && !stepRes.assigned; retry++) {
                      if (globalThis.__bolthavenFillAborted?.has(activeTab.id)) break;
                      await delay(800);
                      stepRes = await uploadFilesToMeta([singleFile], idx);
                    }
                    if (idx === 0) mediaStrategy = `${stepRes.strategy}-serial`;
                    if (!stepRes.assigned) {
                      break;
                    }
                    filesAssigned = true;

                    const renderSnap = await waitForMediaThumbnails(countBeforeThis, 15000, 30000);
                    if (renderSnap.afterCount > countBeforeThis || renderSnap.sawProgress) {
                      uploadedSuccessCount++;
                    }
                    if (idx < localPaths.length - 1) {
                      await delay(220);
                    }
                  }
                }

                // Wait for Meta to settle final thumbnails
                let afterMediaCount = beforeMediaCount;
                let sawProgress = false;
                if (filesAssigned) {
                  const resSnap = await waitForMediaThumbnails(beforeMediaCount, 5000, 15000);
                  afterMediaCount = resSnap.afterCount;
                  sawProgress = resSnap.sawProgress;
                  if (uploadedSuccessCount > 0) {
                    attachedCount = uploadedSuccessCount;
                  } else if (afterMediaCount > beforeMediaCount || sawProgress) {
                    attachedCount = localPaths.length;
                  } else {
                    debugNote += `media-not-rendered(${mediaStrategy}) `;
                  }
                }

                const mediaDiag = await evalPage(`(() => ({
                  inputs: Array.from(document.querySelectorAll('input[type="file"]')).map(el => ({
                    accept: el.getAttribute('accept') || '',
                    multiple: Boolean(el.multiple),
                    inMedia: Boolean(el.closest('[data-surface*="lib:bizweb_create_post:media"]')),
                  })),
                }))()`);
                console.log('[BOLTHAVEN MEDIA DIAG]', JSON.stringify({
                  requested: localPaths.length,
                  mediaStrategy,
                  filesAssigned,
                  beforeMediaCount,
                  afterMediaCount,
                  sawProgress,
                  attachedCount,
                  inputs: mediaDiag?.inputs || [],
                }));
              } finally {
                chrome.debugger.onEvent.removeListener(onDebuggerEvent);
                await cdp('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => {});
              }
            }
          } finally {
            globalThis.__bolthavenMetaFillLock?.delete(activeTab.id);
            await chrome.debugger.detach(target).catch(() => {});
          }

          if (domDiagSummary) {
            chrome.storage.local.set({ lastMetaDomDiag: domDiagSummary }).catch(() => {});
          }

          const captionFailed = Boolean(fullText) && !textFilled;
          const mediaFailed = localPaths.length > 0 && attachedCount === 0;
          const overallOk = !captionFailed && !mediaFailed && Boolean(attachedCount || textFilled);

          await chrome.scripting.executeScript({
            target: { tabId: activeTab.id },
            func: (msg, ok) => {
              const ex = document.getElementById('bolthaven-autofill-toast');
              if (ex) ex.remove();
              const t = document.createElement('div');
              t.id = 'bolthaven-autofill-toast';
              t.style.cssText = `position:fixed;bottom:20px;right:20px;z-index:2147483647;background:${ok ? '#064E3B' : '#7F1D1D'};color:#F8FAFC;border:1px solid ${ok ? '#10B981' : '#EF4444'};border-radius:10px;padding:10px 14px;font-family:-apple-system,sans-serif;font-size:12px;font-weight:600;box-shadow:0 10px 25px rgba(0,0,0,0.45);pointer-events:none;`;
              t.textContent = `BoltHaven: ${msg}`;
              document.body.appendChild(t);
              setTimeout(() => t.remove(), 4500);
            },
            args: [
              overallOk
                ? `Filled Meta (${attachedCount}/${localPaths.length} photos${textFilled ? ' + caption' : ''}${attachedCount < localPaths.length && debugNote.trim() ? ` — ${debugNote.trim()}` : ''})`
                : `Fill failed (${debugNote.trim() || 'caption verification failed'})`,
              overallOk,
            ],
          }).catch(() => {});

          if (!overallOk) {
            return sendResponse({ success: false, error: `Meta fill failed (${debugNote.trim() || 'verification failed'})` });
          }
          await armTabPublishWatcher();
          return sendResponse({ success: true, platform: 'meta', attachedCount, textFilled, dispatchId });
        }

        await ensureSocialScriptInjected(activeTab.id);
        await chrome.tabs.sendMessage(activeTab.id, { action: 'BOLTHAVEN_CLEAR_STAGED_IMAGES' }).catch(() => {});

        // Stage each image individually to avoid Chrome's sendMessage IPC size limit
        let stagedCount = 0;
        for (let i = 0; i < rawImages.length; i++) {
          const img = rawImages[i];
          let dataUrl = img.dataUrl || '';
          if (!dataUrl && img.url) {
            try {
              dataUrl = await fetchUrlAsDataUrl(img.url);
            } catch (e) {
              console.warn('[BOLTHAVEN EXT] Image fetch skipped:', img.url, e.message);
            }
          }
          if (dataUrl) {
            await chrome.tabs.sendMessage(activeTab.id, {
              action: 'BOLTHAVEN_STAGE_IMAGE',
              index: i,
              name: img.name || `photo_${i + 1}.jpg`,
              dataUrl,
            });
            stagedCount++;
          }
        }

        delete payload.images;
        payload.useStagedImages = stagedCount > 0;
        payload.stagedCount = stagedCount;

        const result = await chrome.tabs.sendMessage(activeTab.id, {
          action: 'BOLTHAVEN_SOCIAL_FILL',
          payload,
        });

        // For TikTok Studio, insert Description & #Hashtags via CDP Input.insertText
        // so Draft.js/Lexical EditorState stays 100% synced with the DOM (allowing normal manual editing/deletion).
        const tiktokDesc = (payload.description || '').trim();
        const tiktokHashtags = Array.isArray(payload.hashtags) ? payload.hashtags.filter(Boolean) : [];
        if (tabUrl.includes('tiktok.com') && !result?.skipTextFill && (tiktokDesc || tiktokHashtags.length > 0)) {
          const target = { tabId: activeTab.id };
          if (globalThis.__bolthavenMetaFillLock && globalThis.__bolthavenMetaFillLock.has(activeTab.id)) {
            return sendResponse({ success: false, error: 'Meta fill already in progress on this tab' });
          }
          if (!globalThis.__bolthavenMetaFillLock) {
            globalThis.__bolthavenMetaFillLock = new Set();
          }
          globalThis.__bolthavenMetaFillLock.add(activeTab.id);
          const cdp = (method, params = {}) => chrome.debugger.sendCommand(target, method, params);
          const evalPage = async (expression) => {
            const r = await cdp('Runtime.evaluate', { expression, returnByValue: true });
            return r?.result?.value;
          };
          try {
            await chrome.debugger.attach(target, '1.3');
            const coords = await evalPage(`(() => {
              const titleInput =
                document.querySelector('input[placeholder*="title" i]') ||
                document.querySelector('textarea[placeholder*="title" i]');
              const editors = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter((el) => {
                if (titleInput && (el === titleInput || el.contains(titleInput) || titleInput.contains(el))) return false;
                const r = el.getBoundingClientRect();
                return r.width > 120 && r.height >= 16;
              });
              const descEditor =
                editors.find((el) => {
                  const ct = (el.closest('div[class*="editor" i], div[class*="caption" i], div[class*="desc" i]')?.textContent || el.parentElement?.textContent || '').toLowerCase();
                  const aria = (el.getAttribute('aria-label') || el.getAttribute('data-placeholder') || '').toLowerCase();
                  return ct.includes('writing a long description') || aria.includes('description') || ct.includes('hashtags');
                }) ||
                editors.sort((a, b) => {
                  const ra = a.getBoundingClientRect();
                  const rb = b.getBoundingClientRect();
                  return rb.width * rb.height - ra.width * ra.height;
                })[0] ||
                null;
              if (!descEditor) return null;
              descEditor.scrollIntoView({ block: 'center' });
              const rect = descEditor.getBoundingClientRect();
              return { x: Math.round(rect.left + Math.min(rect.width * 0.25, 80)), y: Math.round(rect.top + Math.min(rect.height * 0.5, 24)) };
            })()`);

            if (coords) {
              await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: coords.x, y: coords.y });
              await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: coords.x, y: coords.y, button: 'left', clickCount: 1 });
              await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: coords.x, y: coords.y, button: 'left', clickCount: 1 });
              await delay(120);

              // Select all and clear existing editor content cleanly
              const isMac = navigator.userAgent.toLowerCase().includes('mac');
              await cdp('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: isMac ? 4 : 2, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
              await cdp('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: isMac ? 4 : 2, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
              await delay(60);
              await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
              await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
              await delay(100);

              if (tiktokDesc) {
                const lines = tiktokDesc.split(/\r?\n/);
                for (let li = 0; li < lines.length; li++) {
                  if (lines[li]) {
                    await cdp('Input.insertText', { text: lines[li] });
                  }
                  if (li < lines.length - 1) {
                    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                  }
                }
              }

              if (tiktokHashtags.length > 0) {
                await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });

                for (let hi = 0; hi < tiktokHashtags.length; hi++) {
                  const rawTag = tiktokHashtags[hi];
                  const cleanTag = rawTag.replace(/^#+/, '').trim();
                  if (!cleanTag) continue;
                  const tag = `#${cleanTag}`;
                  const tagLower = cleanTag.toLowerCase();

                  // Ensure editor stays focused and has a separating space before the next hashtag
                  if (hi > 0) {
                    const needsSpace = await evalPage(`(() => {
                      const titleInput =
                        document.querySelector('input[placeholder*="title" i]') ||
                        document.querySelector('textarea[placeholder*="title" i]');
                      let el = document.activeElement;
                      if (!el || el.getAttribute('contenteditable') !== 'true' || (titleInput && (el === titleInput || titleInput.contains(el)))) {
                        const editors = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter((e) => {
                          if (titleInput && (e === titleInput || e.contains(titleInput) || titleInput.contains(e))) return false;
                          const r = e.getBoundingClientRect();
                          return r.width > 120 && r.height >= 16;
                        });
                        el = editors[0] || null;
                        if (el) {
                          el.focus();
                          const range = document.createRange();
                          range.selectNodeContents(el);
                          range.collapse(false);
                          const sel = window.getSelection();
                          sel.removeAllRanges();
                          sel.addRange(range);
                        }
                      }
                      const t = el ? (el.innerText || el.textContent || '') : '';
                      return t.length > 0 && !/\\s$/.test(t);
                    })()`);
                    if (needsSpace) {
                      await cdp('Input.insertText', { text: ' ' });
                      await delay(80);
                    }
                  }

                  await cdp('Input.insertText', { text: tag });

                  // Wait for TikTok's hashtag suggestion dropdown to appear for this tag, then press Enter to select the first suggestion
                  let dropdownReady = false;
                  const popStart = Date.now();
                  while (Date.now() - popStart < 1800) {
                    dropdownReady = await evalPage(`(() => {
                      const needle = ${JSON.stringify('#' + tagLower)};
                      const opt = document.querySelector('[class*="hashtag" i] [role="option"], [class*="mention" i] [role="option"], [role="listbox"] [role="option"]');
                      if (opt && !opt.closest('[class*="history" i]')) {
                        const r = opt.getBoundingClientRect();
                        if (r.width > 40 && r.height > 16) return true;
                      }
                      // Fallback: detect any visible suggestion row outside the editor/history showing "#tagName"
                      const rows = document.querySelectorAll('div, li, span');
                      for (const el of rows) {
                        if (el.closest('[contenteditable="true"]') || el.closest('[class*="history" i]')) continue;
                        if (el.children.length > 4) continue;
                        const txt = (el.innerText || '').trim().toLowerCase();
                        if (!txt.startsWith(needle)) continue;
                        const r = el.getBoundingClientRect();
                        if (r.width > 80 && r.height >= 20 && r.height <= 90) return true;
                      }
                      return false;
                    })()`);
                    if (dropdownReady) break;
                    await delay(100);
                  }

                  if (dropdownReady) {
                    await delay(100);
                    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                    await delay(220);
                  } else {
                    await cdp('Input.insertText', { text: ' ' });
                    await delay(100);
                  }
                }
              } else {
                // Add trailing # at the end if no hashtags were supplied
                await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                await cdp('Input.insertText', { text: '#' });
              }
            }
          } catch (cdpErr) {
            console.warn('[BOLTHAVEN EXT] TikTok CDP description failed:', cdpErr.message);
          } finally {
            globalThis.__bolthavenMetaFillLock?.delete(activeTab.id);
            await chrome.debugger.detach(target).catch(() => {});
          }
        }

        if (globalThis.__bolthavenFillAborted?.has(activeTab.id)) {
          return sendResponse({ success: false, error: 'Stopped by user' });
        }
        if (!result || result.success !== false) {
          await armTabPublishWatcher();
        }
        sendResponse(result || { success: true });
      } catch (err) {
        const msg = globalThis.__bolthavenFillAborted?.has?.((await chrome.tabs.query({ active: true, currentWindow: true }))?.[0]?.id)
          ? 'Stopped by user'
          : err.message;
        sendResponse({ success: false, error: msg });
      } finally {
        await chrome.storage.local.remove('bolthavenFillingState').catch(() => {});
      }
    })();
    return true;
  }

  if (request.action === 'STOP_FILL_ACTIVE_TAB') {
    (async () => {
      try {
        const stored = await chrome.storage.local.get(['bolthavenFillingState']);
        let targetTabId = stored.bolthavenFillingState?.tabId;
        if (!targetTabId) {
          const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
          targetTabId = activeTab?.id;
        }
        if (targetTabId) {
          if (!globalThis.__bolthavenFillAborted) {
            globalThis.__bolthavenFillAborted = new Set();
          }
          globalThis.__bolthavenFillAborted.add(targetTabId);
          globalThis.__bolthavenMetaFillLock?.delete(targetTabId);
          await chrome.debugger.detach({ tabId: targetTabId }).catch(() => {});
        }
        await chrome.storage.local.remove('bolthavenFillingState').catch(() => {});
        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.action === 'MARK_DISPATCH_DONE') {
    (async () => {
      try {
        const dispatchId = request.dispatchId ? String(request.dispatchId) : '';
        const boxId = request.boxId ? String(request.boxId) : '';
        const batchItemId = request.batchItemId ? String(request.batchItemId) : '';
        if (!dispatchId && !(boxId && batchItemId)) {
          return sendResponse({ success: false, error: 'Missing dispatchId' });
        }

        await fetch(`${COMPANION_URL}/dispatch-post/ack`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: dispatchId,
            boxId,
            batchItemId,
            status: 'done',
          }),
        });

        let returnComposerUrl = '';
        let returnTabId = _sender?.tab?.id || null;
        try {
          const stored = await chrome.storage.local.get(['bolthavenDispatchItems', 'bolthavenTabDispatchMap']);
          if (returnTabId && stored.bolthavenTabDispatchMap?.[String(returnTabId)]?.composerUrl) {
            returnComposerUrl = stored.bolthavenTabDispatchMap[String(returnTabId)].composerUrl;
          }
          const nextItems = Array.isArray(stored.bolthavenDispatchItems)
            ? stored.bolthavenDispatchItems.filter((item) => {
                if (dispatchId && item.id === dispatchId) return false;
                if (boxId && batchItemId && item.boxId === boxId && item.batchItemId === batchItemId) return false;
                return true;
              })
            : [];
          const nextTabMap = { ...(stored.bolthavenTabDispatchMap || {}) };
          for (const [tId, meta] of Object.entries(nextTabMap)) {
            if (meta && ((dispatchId && meta.dispatchId === dispatchId) || (_sender?.tab?.id && String(_sender.tab.id) === tId))) {
              delete nextTabMap[tId];
            }
          }
          await chrome.storage.local.set({
            bolthavenDispatchItems: nextItems,
            bolthavenTabDispatchMap: nextTabMap,
          });
        } catch (_) {}

        if (returnTabId && returnComposerUrl && request.via?.startsWith('publish_click:')) {
          if (!globalThis.__bolthavenPendingReturnTabs) {
            globalThis.__bolthavenPendingReturnTabs = new Map();
          }
          globalThis.__bolthavenPendingReturnTabs.set(returnTabId, returnComposerUrl);
          const onTabRedirect = (updatedTabId, changeInfo) => {
            if (updatedTabId !== returnTabId) return;
            const nextUrl = changeInfo.url || '';
            if (nextUrl && nextUrl.includes('business.facebook.com') && !nextUrl.includes('/latest/composer')) {
              const targetComposer = globalThis.__bolthavenPendingReturnTabs.get(returnTabId);
              globalThis.__bolthavenPendingReturnTabs.delete(returnTabId);
              chrome.tabs.onUpdated.removeListener(onTabRedirect);
              if (targetComposer) {
                chrome.tabs.update(returnTabId, { url: targetComposer }).catch(() => {});
              }
            }
          };
          chrome.tabs.onUpdated.addListener(onTabRedirect);
          setTimeout(() => {
            globalThis.__bolthavenPendingReturnTabs?.delete(returnTabId);
            chrome.tabs.onUpdated.removeListener(onTabRedirect);
          }, 25000);
        }

        sendResponse({ success: true, dispatchId });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.action === 'RETURN_TO_COMPOSER') {
    (async () => {
      const tabId = _sender?.tab?.id;
      const targetComposer = tabId ? globalThis.__bolthavenPendingReturnTabs?.get(tabId) : null;
      if (tabId && targetComposer) {
        globalThis.__bolthavenPendingReturnTabs.delete(tabId);
        await chrome.tabs.update(tabId, { url: targetComposer }).catch(() => {});
      }
      sendResponse({ success: Boolean(targetComposer) });
    })();
    return true;
  }

  if (request.action === 'PULL_FROM_SITE') {
    (async () => {
      try {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!activeTab || !activeTab.id) {
          return sendResponse({ success: false, error: 'No active browser tab found.' });
        }
        await ensureSocialScriptInjected(activeTab.id);
        const result = await chrome.tabs.sendMessage(activeTab.id, {
          action: 'BOLTHAVEN_PULL_FROM_SITE',
        });
        sendResponse(result || { success: false, error: 'No data found on page.' });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }
});

