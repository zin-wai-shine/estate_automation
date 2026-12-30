const GLOBAL_REF_KEY = 'bolthaven_ref_img_global_fb_hero';
const DELETED_FLAG_KEY = 'bolthaven_ref_img_explicitly_deleted';
const IDB_NAME = 'BoltHavenReferenceImageDB';
const IDB_STORE = 'reference_images';
const COMPANION_URL = 'http://127.0.0.1:9224/reference-image';

const memoryCache: Record<string, string> = {};

function getBoxKey(boxId?: string): string {
  return boxId ? `bolthaven_ref_img_${boxId}` : GLOBAL_REF_KEY;
}

function getBoxDeletedKey(boxId?: string): string {
  return boxId ? `bolthaven_ref_img_deleted_${boxId}` : DELETED_FLAG_KEY;
}

export function isReferenceImageExplicitlyDeleted(boxId?: string): boolean {
  try {
    return localStorage.getItem(getBoxDeletedKey(boxId)) === 'true';
  } catch {
    return false;
  }
}

function setExplicitlyDeleted(deleted: boolean, boxId?: string): void {
  try {
    const key = getBoxDeletedKey(boxId);
    if (deleted) {
      localStorage.setItem(key, 'true');
    } else {
      localStorage.removeItem(key);
    }
  } catch { }
}

function openRefImageDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet(key: string): Promise<string> {
  const db = await openRefImageDB();
  if (!db) return '';
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : '');
      req.onerror = () => resolve('');
    } catch {
      resolve('');
    }
  });
}

async function idbSet(key: string, value: string): Promise<void> {
  const db = await openRefImageDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openRefImageDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Compress large data URLs so they comfortably fit in localStorage (<300KB)
 * and workflow JSON payloads while maintaining sharp visual layout quality.
 */
export async function optimizeReferenceImageDataUrl(dataUrl: string): Promise<string> {
  if (!dataUrl || typeof window === 'undefined') return dataUrl || '';
  // If already compact (< 350KB), keep as-is
  if (dataUrl.length < 350 * 1024) {
    return dataUrl;
  }

  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 1600;
          let width = img.naturalWidth || img.width || 1080;
          let height = img.naturalHeight || img.height || 1350;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(dataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', 0.88);
          resolve(compressed && compressed.length < dataUrl.length ? compressed : dataUrl);
        } catch {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    } catch {
      resolve(dataUrl);
    }
  });
}

/**
 * Synchronously retrieve the persisted Reference Image for a specific node from memory or localStorage.
 */
export function getPersistedReferenceImage(boxId?: string): string {
  if (isReferenceImageExplicitlyDeleted(boxId)) {
    return '';
  }
  const boxKey = getBoxKey(boxId);
  if (memoryCache[boxKey]) return memoryCache[boxKey];

  try {
    const val = localStorage.getItem(boxKey);
    if (val) {
      memoryCache[boxKey] = val;
      return val;
    }
  } catch { }
  return '';
}

/**
 * Asynchronously retrieve the persisted Reference Image for a specific node from memory,
 * localStorage, IndexedDB, or macOS Companion disk storage.
 */
export async function loadPersistedReferenceImageAsync(boxId?: string): Promise<string> {
  if (isReferenceImageExplicitlyDeleted(boxId)) {
    return '';
  }

  const syncVal = getPersistedReferenceImage(boxId);
  if (syncVal) return syncVal;

  const boxKey = getBoxKey(boxId);

  // Check IndexedDB strictly for this boxKey
  const idbVal = await idbGet(boxKey);
  if (idbVal) {
    memoryCache[boxKey] = idbVal;
    try {
      localStorage.setItem(boxKey, idbVal);
    } catch { }
    return idbVal;
  }

  // Check macOS Companion disk cache scoped strictly by box_id when boxId is provided
  try {
    const url = boxId ? `${COMPANION_URL}?box_id=${encodeURIComponent(boxId)}` : COMPANION_URL;
    const resp = await fetch(url);
    if (resp.ok) {
      const data = await resp.json();
      const matchesBox = !boxId || data?.box_id === boxId;
      if (matchesBox && data && typeof data.reference_image === 'string' && data.reference_image.length > 0) {
        const img = data.reference_image;
        memoryCache[boxKey] = img;
        try {
          localStorage.setItem(boxKey, img);
        } catch { }
        await idbSet(boxKey, img);
        return img;
      }
    }
  } catch { }

  return '';
}

/**
 * Save a newly uploaded Reference Image strictly for this node across memory,
 * localStorage, IndexedDB, and macOS Companion disk storage until changed or removed.
 */
export async function savePersistedReferenceImage(rawDataUrl: string, boxId?: string): Promise<string> {
  if (!rawDataUrl) return '';
  setExplicitlyDeleted(false, boxId);

  const optimized = rawDataUrl.startsWith('data:')
    ? await optimizeReferenceImageDataUrl(rawDataUrl)
    : rawDataUrl;
  const boxKey = getBoxKey(boxId);

  memoryCache[boxKey] = optimized;

  try {
    localStorage.setItem(boxKey, optimized);
  } catch (e) {
    console.warn('localStorage quota warning while saving referenceImage (falling back to IndexedDB + Companion):', e);
  }

  await idbSet(boxKey, optimized);

  try {
    await fetch(COMPANION_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reference_image: optimized,
        box_id: boxId || '',
      }),
    });
  } catch { }

  return optimized;
}

/**
 * Explicitly remove the Reference Image for this specific node when the user clicks "Remove".
 */
export async function clearPersistedReferenceImage(boxId?: string): Promise<void> {
  setExplicitlyDeleted(true, boxId);

  const boxKey = getBoxKey(boxId);
  delete memoryCache[boxKey];

  try {
    localStorage.removeItem(boxKey);
    if (!boxId) {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith('bolthaven_ref_img_') && !k.startsWith('bolthaven_ref_img_deleted_') && k !== DELETED_FLAG_KEY) {
          localStorage.removeItem(k);
        }
      }
    }
  } catch { }

  await idbDelete(boxKey);

  try {
    const url = boxId ? `${COMPANION_URL}?box_id=${encodeURIComponent(boxId)}` : COMPANION_URL;
    await fetch(url, {
      method: 'DELETE',
    });
  } catch { }
}

const GROUP_REF_PREFIX = 'bolthaven_group_ref_';
const GROUP_REF_DELETED_PREFIX = 'bolthaven_group_ref_deleted_';

/**
 * Persist a group's reference image in localStorage + IndexedDB so it survives
 * Clear Canvas and page reloads until the user explicitly deletes it.
 */
export async function saveGroupReferenceImage(groupId: string, rawDataUrl: string): Promise<string> {
  if (!groupId || !rawDataUrl) return '';
  const storageKey = `${GROUP_REF_PREFIX}${groupId}`;
  const deletedKey = `${GROUP_REF_DELETED_PREFIX}${groupId}`;

  const optimized = rawDataUrl.startsWith('data:')
    ? await optimizeReferenceImageDataUrl(rawDataUrl)
    : rawDataUrl;

  memoryCache[storageKey] = optimized;
  try {
    localStorage.removeItem(deletedKey);
    localStorage.setItem(storageKey, optimized);
  } catch { }

  await idbSet(storageKey, optimized);
  return optimized;
}

/**
 * Load a persisted group reference image (returns '' if explicitly deleted).
 */
export async function loadGroupReferenceImage(groupId: string): Promise<string> {
  if (!groupId) return '';
  const storageKey = `${GROUP_REF_PREFIX}${groupId}`;
  const deletedKey = `${GROUP_REF_DELETED_PREFIX}${groupId}`;

  try {
    if (localStorage.getItem(deletedKey) === 'true') return '';
  } catch { }

  if (memoryCache[storageKey]) return memoryCache[storageKey];

  try {
    const lsVal = localStorage.getItem(storageKey);
    if (lsVal) {
      memoryCache[storageKey] = lsVal;
      return lsVal;
    }
  } catch { }

  const idbVal = await idbGet(storageKey);
  if (idbVal) {
    memoryCache[storageKey] = idbVal;
    try {
      localStorage.setItem(storageKey, idbVal);
    } catch { }
    return idbVal;
  }

  return '';
}

/**
 * Explicitly delete a group's persisted reference image when the user removes it.
 */
export async function deleteGroupReferenceImage(groupId: string): Promise<void> {
  if (!groupId) return;
  const storageKey = `${GROUP_REF_PREFIX}${groupId}`;
  const deletedKey = `${GROUP_REF_DELETED_PREFIX}${groupId}`;

  delete memoryCache[storageKey];
  try {
    localStorage.setItem(deletedKey, 'true');
    localStorage.removeItem(storageKey);
  } catch { }

  await idbDelete(storageKey);
}

