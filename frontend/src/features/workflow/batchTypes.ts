import type { LinePushResult } from '../../services/lineService';

export type BatchItemStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
export type BatchExtensionStatus = 'idle' | 'queued' | 'done';

export interface RemovedGetImageEntry {
  image: any;
  originalIndex: number;
  removedAt: number;
  watermarkedUrl?: string;
  enhancedUrl?: string;
}

export interface BatchLinkItem {
  id: string;
  index: number;
  url: string;
  platform: 'facebook' | 'tiktok' | 'unknown';
  status: BatchItemStatus;
  phaseLabel?: string;
  error?: string;
  listingCode?: string;
  projectName?: string;
  rawCaption: string;
  extractedImages: any[];
  removedExtractedImages?: RemovedGetImageEntry[];
  propertyData: any;
  aiGeneratedOutputs: Record<string, string>;
  aiGeneratedCopy: string;
  watermarkedPhotos: Record<number, string>;
  enhancedPhotos: Record<number, string>;
  lineLastResults: Record<string, LinePushResult>;
  executionState?: any;
  extensionStatus: BatchExtensionStatus;
  extensionDispatchIds: string[];
  updatedAt: number;
}

/**
 * Splits a multi-line or whitespace-delimited URL input into unique trimmed links.
 */
export function parseBatchUrlLines(rawInput: string): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  const lines = String(rawInput || '')
    .split(/[\r\n\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const line of lines) {
    if (!/^https?:\/\//i.test(line)) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    urls.push(line);
  }
  return urls;
}

/**
 * Extracts a short human-friendly badge label for a social link tab.
 */
export function formatBatchItemShortTitle(item: Pick<BatchLinkItem, 'index' | 'projectName' | 'listingCode' | 'url' | 'platform'>): string {
  const num = `#${item.index + 1}`;
  if (item.projectName && item.projectName.trim()) {
    const clean = item.projectName.trim();
    return `${num} ${clean.length > 18 ? clean.slice(0, 17) + '…' : clean}`;
  }
  if (item.listingCode && item.listingCode.trim()) {
    return `${num} ${item.listingCode.trim()}`;
  }
  const plat = item.platform === 'tiktok' ? 'TT' : item.platform === 'facebook' ? 'FB' : 'Link';
  try {
    const parsed = new URL(item.url);
    const tail = parsed.pathname.split('/').filter(Boolean).pop() || '';
    if (tail) {
      return `${num} ${plat} · ${tail.slice(0, 10)}`;
    }
  } catch {
    // ignore URL parse error
  }
  return `${num} ${plat}`;
}

const BATCH_IDB_NAME = 'bolthaven_batch_runs_v1';
const BATCH_IDB_VERSION = 2;
const BATCH_IDB_STORE = 'batch_states';
const WORKFLOW_RUN_IDB_STORE = 'workflow_runs';

function openBatchDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB unavailable'));
    }
    const req = window.indexedDB.open(BATCH_IDB_NAME, BATCH_IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BATCH_IDB_STORE)) {
        db.createObjectStore(BATCH_IDB_STORE);
      }
      if (!db.objectStoreNames.contains(WORKFLOW_RUN_IDB_STORE)) {
        db.createObjectStore(WORKFLOW_RUN_IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export async function saveWorkflowRunToIndexedDB(
  formatId: string,
  runData: Record<string, any>
): Promise<void> {
  if (!formatId || !runData) return;
  try {
    const db = await openBatchDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(WORKFLOW_RUN_IDB_STORE, 'readwrite');
      tx.objectStore(WORKFLOW_RUN_IDB_STORE).put({ ...runData, updatedAt: Date.now() }, formatId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage errors
  }
}

export async function loadWorkflowRunFromIndexedDB(
  formatId: string
): Promise<Record<string, any> | null> {
  if (!formatId) return null;
  try {
    const db = await openBatchDB();
    const res = await new Promise<Record<string, any> | null>((resolve, reject) => {
      const tx = db.transaction(WORKFLOW_RUN_IDB_STORE, 'readonly');
      const req = tx.objectStore(WORKFLOW_RUN_IDB_STORE).get(formatId);
      req.onsuccess = () => resolve((req.result as any) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function clearWorkflowRunFromIndexedDB(formatId: string): Promise<void> {
  if (!formatId) return;
  try {
    const db = await openBatchDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(WORKFLOW_RUN_IDB_STORE, 'readwrite');
      tx.objectStore(WORKFLOW_RUN_IDB_STORE).delete(formatId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function saveBatchStateToIndexedDB(
  formatId: string,
  items: BatchLinkItem[],
  activeItemId: string | null
): Promise<void> {
  if (!formatId) return;
  try {
    const db = await openBatchDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BATCH_IDB_STORE, 'readwrite');
      tx.objectStore(BATCH_IDB_STORE).put({ items, activeItemId, updatedAt: Date.now() }, formatId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage errors
  }
}

export async function loadBatchStateFromIndexedDB(
  formatId: string
): Promise<{ items: BatchLinkItem[]; activeItemId: string | null } | null> {
  if (!formatId) return null;
  try {
    const db = await openBatchDB();
    const res = await new Promise<{ items: BatchLinkItem[]; activeItemId: string | null } | null>((resolve, reject) => {
      const tx = db.transaction(BATCH_IDB_STORE, 'readonly');
      const req = tx.objectStore(BATCH_IDB_STORE).get(formatId);
      req.onsuccess = () => resolve((req.result as any) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function clearBatchStateFromIndexedDB(formatId: string): Promise<void> {
  if (!formatId) return;
  try {
    const db = await openBatchDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BATCH_IDB_STORE, 'readwrite');
      tx.objectStore(BATCH_IDB_STORE).delete(formatId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
