import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FiArrowLeft,
  FiArrowRight,
  FiRefreshCw,
  FiSearch,
  FiX,
  FiMaximize2,
  FiMinimize2,
  FiPlus,
  FiCheckCircle,
  FiAlertCircle,
  FiPause,
  FiPlay,
  FiSend,
  FiZap,
  FiSkipForward,
  FiRotateCcw,
} from 'react-icons/fi';
import {
  useCanvasesDrawerOpen,
  clipNativeBoundsAroundCanvasesDrawer,
} from '../workflow/WorkflowCanvasListDrawer';
import { CloudInteractiveViewport } from '../../components/ui/CloudInteractiveViewport';
import { Select } from '../../components/ui/Select';

export interface GroupPostRunQueue {
  urls: string[];
  description: string;
  imageUrls: string[];
  autoPublish: boolean;
  postAsType?: 'account' | 'page';
  pageId?: string;
  pageName?: string;
  onAutoPublishChange?: (next: boolean) => void;
  onResultsChange?: (results: Array<{ url: string; status: string; error?: string }>) => void;
}

export interface GroupBoxRunJob {
  boxId: string;
  title: string;
  accountLabel?: string;
  profileKey?: string;
  profileName?: string;
  postAsType?: 'account' | 'page';
  pageId?: string;
  pageName?: string;
  urls: string[];
  groupTitles?: Record<string, string>;
  description: string;
  imageUrls: string[];
  autoPublish: boolean;
  nonce?: number;
  onAutoPublishChange?: (next: boolean) => void;
  onResultsChange?: (results: Array<{ url: string; status: string; error?: string }>) => void;
}

export interface GroupFloatingBrowserState {
  windowId?: string;
  zIndex?: number;
  initialPos?: { x: number; y: number };
  boxId: string;
  url: string;
  title?: string;
  accountLabel?: string;
  profileKey?: string;
  profileName?: string;
  postAsType?: 'account' | 'page';
  pageId?: string;
  pageName?: string;
  runQueue?: GroupPostRunQueue;
  jobs?: GroupBoxRunJob[];
  parallelTabs?: number;
}

interface NativeGroupTab {
  id: string;
  windowId?: string;
  canvasId?: string;
  boxId: string;
  boxTitle?: string;
  accountLabel?: string;
  url: string;
  groupTitle?: string;
  status: string;
  statusMessage?: string;
  attachedCount?: number;
}

type TaskStatus = 'pending' | 'opening' | 'filling' | 'waiting_manual' | 'auto_posting' | 'posted' | 'skipped' | 'error';

interface GroupQueueTask {
  key: string;
  boxId: string;
  boxTitle: string;
  accountLabel?: string;
  profileKey?: string;
  profileName?: string;
  postAsType: 'account' | 'page';
  pageId: string;
  pageName: string;
  url: string;
  groupTitle: string;
  description: string;
  imageUrls: string[];
  status: TaskStatus;
  tabId?: string;
  attemptId?: number;
  error?: string;
  nonce: number;
  autoRetryCount?: number;
  lastAutoRetryAt?: number;
  onAutoPublishChange?: (next: boolean) => void;
  onResultsChange?: (results: Array<{ url: string; status: string; error?: string }>) => void;
}

interface GroupFloatingBrowserOverlayProps {
  session: GroupFloatingBrowserState;
  isDark: boolean;
  formatId?: string;
  isCanvasVisible?: boolean;
  zIndex?: number;
  isFocused?: boolean;
  isOccluded?: boolean;
  onFocus?: () => void;
  onRectChange?: (windowId: string, rect: { x: number; y: number; width: number; height: number }) => void;
  onClose: () => void;
}

const PARALLEL_TABS_STORAGE_KEY = 'bave_group_parallel_tabs';

const loadSavedParallelTabs = (): number => {
  try {
    const raw = Number(localStorage.getItem(PARALLEL_TABS_STORAGE_KEY) || '3');
    if (Number.isFinite(raw) && raw >= 1 && raw <= 6) return Math.round(raw);
  } catch (_) { }
  return 3;
};

const shortUrlLabel = (url: string, fallback = 'Group'): string => {
  const m = String(url || '').match(/facebook\.com\/groups\/([^/?#]+)/i);
  if (m && m[1]) return m[1];
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '');
  } catch (_) {
    return fallback;
  }
};

export const GroupFloatingBrowserOverlay: React.FC<GroupFloatingBrowserOverlayProps> = ({
  session,
  isDark,
  formatId = '',
  isCanvasVisible = true,
  zIndex = 9900,
  isFocused = true,
  isOccluded = false,
  onFocus,
  onRectChange,
  onClose,
}) => {
  const scopeWindowId = session.windowId || formatId || session.boxId || 'default';

  const getFittedBounds = () => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 820;
    if (vw < 768) {
      return {
        x: 8,
        y: 12,
        width: Math.max(300, vw - 16),
        height: Math.max(360, vh - 24),
      };
    }
    const width = Math.min(1060, Math.max(560, vw - 140));
    const height = Math.min(760, Math.max(420, vh - 120));
    const defaultX = Math.max(24, Math.round((vw - width) / 2));
    const defaultY = Math.max(24, Math.round((vh - height) / 2));
    const x = session.initialPos
      ? Math.max(16, Math.min(vw - 260, session.initialPos.x))
      : defaultX;
    const y = session.initialPos
      ? Math.max(16, Math.min(vh - 180, session.initialPos.y))
      : defaultY;
    return { x, y, width, height };
  };

  const initialBounds = getFittedBounds();
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: initialBounds.x, y: initialBounds.y });
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: initialBounds.width,
    height: initialBounds.height,
  });
  const [nativeSnapshot, setNativeSnapshot] = useState<string>('');
  const [isMaximized, setIsMaximized] = useState(false);
  const savedBoundsRef = useRef<{ x: number; y: number; width: number; height: number }>(initialBounds);
  const [urlInput, setUrlInput] = useState(session.url || 'https://www.facebook.com/');
  const [screenshot, setScreenshot] = useState<string>('');
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>({
    width: Math.round(initialBounds.width),
    height: Math.max(300, Math.round(initialBounds.height - 44)),
  });
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const imgRef = useRef<HTMLImageElement | null>(null);
  const urlFocusedRef = useRef(false);
  const pendingWheelRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const wheelFlushingRef = useRef(false);
  const lastInteractionRef = useRef<number>(0);

  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  const hasNativeView = Boolean(bridge?.groupViewOpen);
  const canvasesDrawerOpen = useCanvasesDrawerOpen();

  // Normalize single runQueue or multi-group jobs[] into a unified list of jobs
  const effectiveJobs: GroupBoxRunJob[] = useMemo(() => {
    if (Array.isArray(session.jobs) && session.jobs.length > 0) {
      return session.jobs;
    }
    if (session.runQueue && session.runQueue.urls.length > 0) {
      return [
        {
          boxId: session.boxId,
          title: session.title || 'Group Post',
          accountLabel: session.accountLabel,
          profileKey: session.profileKey,
          profileName: session.profileName,
          postAsType: session.postAsType || session.runQueue.postAsType || 'account',
          pageId: session.pageId || session.runQueue.pageId || '',
          pageName: session.pageName || session.runQueue.pageName || '',
          urls: session.runQueue.urls,
          description: session.runQueue.description,
          imageUrls: session.runQueue.imageUrls,
          autoPublish: session.runQueue.autoPublish,
          nonce: 1,
          onAutoPublishChange: session.runQueue.onAutoPublishChange,
          onResultsChange: session.runQueue.onResultsChange,
        },
      ];
    }
    return [];
  }, [session.jobs, session.runQueue, session.boxId, session.title, session.accountLabel, session.profileKey, session.profileName, session.postAsType, session.pageId, session.pageName]);

  const hasQueue = effectiveJobs.length > 0;

  // Native Electron multi-tab state (scoped strictly to this canvas formatId)
  const [nativeTabs, setNativeTabs] = useState<NativeGroupTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('');
  const activeTabIdRef = useRef<string>('');
  activeTabIdRef.current = activeTabId;

  const [parallelTabs, setParallelTabs] = useState<number>(() => session.parallelTabs || loadSavedParallelTabs());
  const parallelTabsRef = useRef<number>(parallelTabs);
  parallelTabsRef.current = parallelTabs;

  const [isPaused, setIsPaused] = useState(false);
  const isPausedRef = useRef(false);
  isPausedRef.current = isPaused;

  const [autoPostMode, setAutoPostMode] = useState<boolean>(() =>
    effectiveJobs.length > 0 ? effectiveJobs.some((j) => Boolean(j.autoPublish)) : Boolean(session.runQueue?.autoPublish)
  );
  const autoPostModeRef = useRef<boolean>(autoPostMode);
  autoPostModeRef.current = autoPostMode;

  const [selectedJobBoxId, setSelectedJobBoxId] = useState<string>('');

  // Multi-group + Multi-tab queue task store
  const tasksRef = useRef<GroupQueueTask[]>([]);
  const [taskVersion, setTaskVersion] = useState(0);
  const bumpTasks = () => setTaskVersion((v) => v + 1);

  const resultsByBoxRef = useRef<Record<string, Array<{ url: string; status: string; error?: string }>>>({});
  const cookiesByBoxRef = useRef<Record<string, any[]>>({});
  const unmountedRef = useRef(false);
  const rrCursorRef = useRef(0);
  const pumpScheduledRef = useRef(false);
  const pumpRunnerRef = useRef<() => void>(() => { });
  // Worker slots that finished posting and can be reused in-place (preserving exact 1x/2x/Nx tab count)
  const recyclableTabsRef = useRef<Array<{ tabId: string; boxId: string }>>([]);
  const taskAttemptSeqRef = useRef(0);
  const isPumpingRef = useRef(false);
  const rePumpPendingRef = useRef(false);
  const consecutiveErrorsRef = useRef<number>(0);
  const [autoPauseReason, setAutoPauseReason] = useState<string>('');

  const showTabStrip = hasNativeView && (nativeTabs.length > 0 || hasQueue);
  const topChromeHeight = 42 + (showTabStrip ? 34 : 0) + (hasQueue ? 42 : 0) + 1;

  const getNativeBounds = (p: { x: number; y: number }, s: { width: number; height: number }) => ({
    x: Math.round(p.x + 1),
    y: Math.round(p.y + topChromeHeight),
    width: Math.max(200, Math.round(s.width - 2)),
    height: Math.max(160, Math.round(s.height - topChromeHeight - 17)),
  });

  const applyScopedNativeState = (state: any) => {
    if (!state) return;
    const rawTabs: NativeGroupTab[] = Array.isArray(state.tabs) ? state.tabs : [];
    const hasWindowTagged = rawTabs.some((t) => Boolean(t?.windowId));
    const scopedTabs = rawTabs.filter((t) => {
      if (session.windowId) {
        return String(t?.windowId || '') === String(scopeWindowId);
      }
      if (t?.windowId) return String(t.windowId) === String(scopeWindowId);
      if (hasWindowTagged) return false;
      return !formatId || !t?.canvasId || String(t.canvasId) === String(formatId);
    });
    setNativeTabs(scopedTabs);

    const winActive = session.windowId
      ? state?.activeTabIdByWindow?.[scopeWindowId] || ''
      : state?.activeTabIdByWindow?.[scopeWindowId] ||
      (formatId ? state?.activeTabIdByCanvas?.[formatId] : '') ||
      state.activeTabId ||
      '';
    const resolvedActive = scopedTabs.some((t) => t.id === winActive)
      ? winActive
      : scopedTabs[0]?.id || '';
    setActiveTabId(resolvedActive);

    const activeTabObj = scopedTabs.find((t) => t.id === resolvedActive);
    if (activeTabObj?.url && !urlFocusedRef.current) {
      setUrlInput(activeTabObj.url);
    }
    if (scopedTabs.length > 0) {
      setIsLoading(false);
    }
  };

  // Record a group URL's completion/result and immediately notify that box's callback (so Sidebox + localStorage update live)
  const recordTaskResult = (task: GroupQueueTask, status: string, error?: string) => {
    const prevList = resultsByBoxRef.current[task.boxId] || [];
    const nextList = [
      ...prevList.filter((r) => r.url !== task.url),
      { url: task.url, status, ...(error ? { error } : {}) },
    ];
    resultsByBoxRef.current[task.boxId] = nextList;
    try {
      task.onResultsChange?.(nextList);
    } catch (_) { }
  };

  const fetchCookiesForBox = async (boxId: string, profileKeyOverride = ''): Promise<any[]> => {
    const resolvedKey = String(profileKeyOverride || session.profileKey || '').trim();
    const cacheKey = `${boxId}::${resolvedKey}`;
    if (cookiesByBoxRef.current[cacheKey]) return cookiesByBoxRef.current[cacheKey];
    try {
      if (bridge?.groupPostGetCookies) {
        const nativeRes = await bridge.groupPostGetCookies(boxId, resolvedKey || undefined).catch(() => null);
        if (nativeRes?.ok && Array.isArray(nativeRes.cookies) && nativeRes.cookies.length > 0) {
          cookiesByBoxRef.current[cacheKey] = nativeRes.cookies;
          return nativeRes.cookies;
        }
      }
      const cRes = await fetch(`http://127.0.0.1:9224/group-post/cookies?boxId=${encodeURIComponent(boxId)}`);
      const cData = await cRes.json();
      const list = Array.isArray(cData?.cookies) ? cData.cookies : [];
      cookiesByBoxRef.current[cacheKey] = list;
      return list;
    } catch (_) {
      return [];
    }
  };

  const schedulePump = () => {
    if (pumpScheduledRef.current || unmountedRef.current) return;
    pumpScheduledRef.current = true;
    queueMicrotask(() => {
      pumpScheduledRef.current = false;
      if (!unmountedRef.current) pumpRunnerRef.current();
    });
  };

  // Subscribe to native multi-tab Group Browser state & URL changes
  useEffect(() => {
    unmountedRef.current = false;
    if (!hasNativeView) return;
    let unsubUrl: (() => void) | null = null;
    let unsubState: (() => void) | null = null;

    bridge.groupViewGetState?.().then(applyScopedNativeState).catch?.(() => { });

    if (bridge?.onGroupViewState) {
      unsubState = bridge.onGroupViewState((st: any) => applyScopedNativeState(st));
    }
    if (bridge?.onGroupViewUrlChanged) {
      unsubUrl = bridge.onGroupViewUrlChanged((d: any) => {
        if (d?.windowId && String(d.windowId) !== String(scopeWindowId)) return;
        if (d?.canvasId && formatId && String(d.canvasId) !== String(formatId)) return;
        if (d?.tabId && activeTabIdRef.current && d.tabId !== activeTabIdRef.current) return;
        if (d?.url && !urlFocusedRef.current) setUrlInput(d.url);
      });
    }
    return () => {
      unmountedRef.current = true;
      if (unsubUrl) unsubUrl();
      if (unsubState) unsubState();
      bridge.groupViewClose?.({ windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) }).catch?.(() => { });
    };
  }, [hasNativeView, formatId, scopeWindowId]);

  // Sync incoming jobs[] / runQueue into tasksRef cleanly (preserving already posted/active tasks and appending new boxes!)
  useEffect(() => {
    if (!hasQueue) return;

    const activeBoxIds = new Set(effectiveJobs.map((j) => j.boxId));
    const existingByKey = new Map<string, GroupQueueTask>();
    for (const t of tasksRef.current) {
      if (activeBoxIds.has(t.boxId)) {
        existingByKey.set(t.key, t);
      }
    }

    const nextTasks: GroupQueueTask[] = [];
    for (const job of effectiveJobs) {
      const incomingNonce = Number(job.nonce || 1);
      for (const rawUrl of job.urls) {
        const cleanUrl = String(rawUrl || '').trim();
        if (!cleanUrl) continue;
        const key = `${job.boxId}::${cleanUrl}`;
        const prev = existingByKey.get(key);
        if (prev) {
          if (incomingNonce > prev.nonce) {
            delete cookiesByBoxRef.current[job.boxId];
          }
          // If this box was explicitly re-triggered with a newer nonce and previously errored/posted, reset if not currently running
          const canReset =
            incomingNonce > prev.nonce &&
            (prev.status === 'error' || prev.status === 'posted');
          nextTasks.push({
            ...prev,
            boxTitle: job.title || prev.boxTitle,
            accountLabel: job.accountLabel || prev.accountLabel,
            profileKey: job.profileKey || prev.profileKey,
            profileName: job.profileName || prev.profileName,
            postAsType: job.postAsType || prev.postAsType,
            pageId: job.pageId || prev.pageId,
            pageName: job.pageName || prev.pageName,
            groupTitle: job.groupTitles?.[cleanUrl] || prev.groupTitle || shortUrlLabel(cleanUrl),
            description: job.description,
            imageUrls: job.imageUrls,
            nonce: incomingNonce,
            onAutoPublishChange: job.onAutoPublishChange,
            onResultsChange: job.onResultsChange,
            ...(canReset ? { status: 'pending' as TaskStatus, error: undefined, tabId: undefined } : {}),
          });
        } else {
          nextTasks.push({
            key,
            boxId: job.boxId,
            boxTitle: job.title || 'Group Post',
            accountLabel: job.accountLabel,
            profileKey: job.profileKey,
            profileName: job.profileName,
            postAsType: job.postAsType || 'account',
            pageId: job.pageId || '',
            pageName: job.pageName || '',
            url: cleanUrl,
            groupTitle: job.groupTitles?.[cleanUrl] || shortUrlLabel(cleanUrl),
            description: job.description,
            imageUrls: job.imageUrls,
            status: 'pending',
            nonce: incomingNonce,
            onAutoPublishChange: job.onAutoPublishChange,
            onResultsChange: job.onResultsChange,
          });
        }
      }
    }

    tasksRef.current = nextTasks;
    bumpTasks();
    if (hasNativeView) {
      schedulePump();
    }
  }, [effectiveJobs, hasQueue, hasNativeView]);

  const queueRecyclableTab = (tabId: string | undefined, boxId: string) => {
    if (!tabId) return;
    const stillBusy = tasksRef.current.some(
      (t) =>
        t.tabId === tabId &&
        (t.status === 'opening' || t.status === 'filling' || t.status === 'auto_posting' || t.status === 'waiting_manual')
    );
    if (stillBusy) return;
    if (!recyclableTabsRef.current.some((r) => r.tabId === tabId)) {
      recyclableTabsRef.current.push({ tabId, boxId });
    }
  };

  // Execute one group task inside a specific Chromium tab slot (`reuseTab` keeps 1x in 1 tab, 2x in 2 tabs!)
  const runTaskInNativeTab = async (
    task: GroupQueueTask,
    reuseTab?: { tabId: string; boxId: string } | null,
    shouldActivate = false
  ) => {
    if (unmountedRef.current || !bridge?.groupViewOpen) return;

    const myAttemptId = ++taskAttemptSeqRef.current;
    task.attemptId = myAttemptId;
    const isStaleAttempt = () =>
      unmountedRef.current || task.attemptId !== myAttemptId || task.status === 'skipped';

    const cookies = await fetchCookiesForBox(task.boxId, task.profileKey || session.profileKey || '');
    if (isStaleAttempt()) return;

    // If recycling a tab from a DIFFERENT boxId (different isolated FB partition), close that old tab first so total open tabs never exceeds N
    let targetTabIdToReuse = '';
    if (reuseTab?.tabId) {
      if (reuseTab.boxId === task.boxId) {
        targetTabIdToReuse = reuseTab.tabId;
      } else {
        await bridge?.groupViewCloseTab?.({ tabId: reuseTab.tabId, windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) }).catch?.(() => { });
        if (isStaleAttempt()) return;
      }
    }

    const clipped = isCanvasVisible
      ? clipNativeBoundsAroundCanvasesDrawer(getNativeBounds(pos, size), canvasesDrawerOpen, 200).bounds
      : { x: -10000, y: -10000, width: 200, height: 160 };

    try {
      const openRes = await bridge.groupViewOpen({
        tabId: targetTabIdToReuse || undefined,
        newTab: !targetTabIdToReuse,
        activate: shouldActivate,
        windowId: scopeWindowId,
        canvasId: formatId || undefined,
        boxId: task.boxId,
        boxTitle: task.boxTitle,
        accountLabel: task.accountLabel || '',
        profileKey: task.profileKey || session.profileKey || '',
        profileName: task.profileName || session.profileName || '',
        groupTitle: task.groupTitle || shortUrlLabel(task.url),
        url: task.url,
        bounds: clipped,
        cookies,
        postAsType: task.postAsType,
        pageId: task.pageId,
        pageName: task.pageName,
      });

      if (isStaleAttempt()) return;
      if (!openRes?.ok || !openRes.tabId) {
        task.status = 'error';
        task.error = openRes?.error || 'Could not open group tab';
        recordTaskResult(task, 'error', task.error);
        consecutiveErrorsRef.current += 1;
        if (consecutiveErrorsRef.current >= 2 && autoPostModeRef.current) {
          setIsPaused(true);
          isPausedRef.current = true;
          setAutoPauseReason('Paused after consecutive errors — check tab & click Next or Retry Failed');
        }
        bumpTasks();
        schedulePump();
        return;
      }

      task.tabId = openRes.tabId;
      task.status = 'filling';
      bumpTasks();
      bridge.groupViewGetState?.().then(applyScopedNativeState).catch?.(() => { });

      if (!bridge?.groupViewFillCurrent) {
        consecutiveErrorsRef.current = 0;
        task.status = 'waiting_manual';
        bumpTasks();
        return;
      }

      const fillRes = await bridge.groupViewFillCurrent({
        tabId: task.tabId,
        windowId: scopeWindowId,
        canvasId: formatId || undefined,
        boxId: task.boxId,
        description: task.description,
        imageUrls: task.imageUrls,
        autoPublish: autoPostModeRef.current,
        postAsType: task.postAsType,
        pageId: task.pageId,
        pageName: task.pageName,
      });

      if (isStaleAttempt()) return;
      if (fillRes?.status === 'cancelled') return;

      const isMissingCreatePost =
        fillRes?.status === 'skipped' ||
        fillRes?.reason === 'no_create_post' ||
        /create post|no create|requires joining|posting unavailable/i.test(String(fillRes?.error || ''));

      if (isMissingCreatePost) {
        task.status = 'skipped';
        task.error = fillRes?.error || 'No Create Post box in this group — skipped';
        recordTaskResult(task, 'skipped', task.error);
        consecutiveErrorsRef.current = 0;
        setAutoPauseReason('');
        if (tasksRef.current.some((t) => t.status === 'pending') && task.tabId && !isPausedRef.current) {
          queueRecyclableTab(task.tabId, task.boxId);
        }
        bumpTasks();
        schedulePump();
        return;
      }

      if (!fillRes?.ok || fillRes?.status === 'error') {
        task.status = 'error';
        task.error = fillRes?.error || 'Autofill failed';
        recordTaskResult(task, 'error', task.error);
        consecutiveErrorsRef.current += 1;
        if (consecutiveErrorsRef.current >= 2 && autoPostModeRef.current) {
          setIsPaused(true);
          isPausedRef.current = true;
          setAutoPauseReason(task.error || 'Paused after errors — check group page or click Next');
        } else if (tasksRef.current.some((t) => t.status === 'pending') && task.tabId && !isPausedRef.current) {
          queueRecyclableTab(task.tabId, task.boxId);
        }
        bumpTasks();
        schedulePump();
        return;
      }

      consecutiveErrorsRef.current = 0;
      setAutoPauseReason('');

      if (fillRes.status === 'posted') {
        task.status = 'posted';
        recordTaskResult(task, 'posted');
        bumpTasks();
        // Recycle THIS EXACT TAB into the next pending group (1x stays in Tab 1; 2x keeps Slot 1 -> Group 3, Slot 2 -> Group 4)
        const finishedTid = task.tabId;
        const finishedBid = task.boxId;
        setTimeout(() => {
          if (unmountedRef.current || !finishedTid) return;
          const hasMore = tasksRef.current.some((t) => t.status === 'pending');
          const activeNow = tasksRef.current.filter(
            (t) =>
              t.status === 'opening' ||
              t.status === 'filling' ||
              t.status === 'auto_posting' ||
              t.status === 'waiting_manual'
          ).length;
          if (hasMore && !isPausedRef.current && activeNow + recyclableTabsRef.current.length < parallelTabsRef.current) {
            queueRecyclableTab(finishedTid, finishedBid);
            schedulePump();
          }
        }, 700);
        return;
      }

      task.status = 'waiting_manual';
      recordTaskResult(task, 'ready');
      bumpTasks();
    } catch (err: any) {
      if (isStaleAttempt()) return;
      task.status = 'error';
      task.error = err?.message || 'Group run failed';
      recordTaskResult(task, 'error', task.error);
      consecutiveErrorsRef.current += 1;
      if (consecutiveErrorsRef.current >= 2 && autoPostModeRef.current) {
        setIsPaused(true);
        isPausedRef.current = true;
        setAutoPauseReason(task.error || 'Paused after error');
      } else if (task.tabId && !isPausedRef.current) {
        queueRecyclableTab(task.tabId, task.boxId);
      }
      bumpTasks();
      schedulePump();
    }
  };

  // Smart Slot-Strict Multi-Tab & Multi-Group Pump:
  // 1x Tab -> strictly 1 worker tab sequential (Group 1 -> next Group 2 -> next Group 3 in same tab)
  // 2x Tabs -> strictly 2 worker tabs parallel (Tab 1 -> 1st, 3rd, 5th...; Tab 2 -> 2nd, 4th, 6th...)
  const pumpScheduler = async () => {
    if (unmountedRef.current || !hasNativeView || !hasQueue || isPausedRef.current) return;
    if (isPumpingRef.current) {
      rePumpPendingRef.current = true;
      return;
    }
    isPumpingRef.current = true;
    try {
      const all = tasksRef.current;
      const activeCount = all.filter(
        (t) =>
          t.status === 'opening' ||
          t.status === 'filling' ||
          t.status === 'auto_posting' ||
          t.status === 'waiting_manual'
      ).length;

      const maxParallel = Math.max(1, Math.min(6, parallelTabsRef.current));
      const slotsFree = maxParallel - activeCount;
      if (slotsFree <= 0) return;

      const pending = all.filter((t) => t.status === 'pending');
      if (pending.length === 0) return;

      // Pick up to `slotsFree` pending tasks (round-robin across boxes if multiple FB Group boxes run together)
      const distinctBoxIds: string[] = [];
      for (const j of effectiveJobs) {
        if (pending.some((t) => t.boxId === j.boxId) && !distinctBoxIds.includes(j.boxId)) {
          distinctBoxIds.push(j.boxId);
        }
      }

      const picked: GroupQueueTask[] = [];
      const pickedKeys = new Set<string>();
      if (distinctBoxIds.length > 0) {
        let guard = 0;
        while (picked.length < slotsFree && guard < pending.length + distinctBoxIds.length * 2) {
          const boxId = distinctBoxIds[rrCursorRef.current % distinctBoxIds.length];
          rrCursorRef.current += 1;
          guard += 1;
          const candidate = pending.find((t) => t.boxId === boxId && !pickedKeys.has(t.key));
          if (candidate) {
            picked.push(candidate);
            pickedKeys.add(candidate.key);
          }
        }
      }

      if (picked.length === 0) return;

      const latestState = await bridge?.groupViewGetState?.().catch(() => null);
      if (unmountedRef.current) return;

      const liveNativeTabs: NativeGroupTab[] = Array.isArray(latestState?.tabs)
        ? latestState.tabs.filter((t: any) =>
          t?.windowId
            ? String(t.windowId) === String(scopeWindowId)
            : !formatId || !t?.canvasId || t.canvasId === formatId
        )
        : nativeTabs;
      const liveTabIdSet = new Set(liveNativeTabs.map((t) => t.id));
      recyclableTabsRef.current = recyclableTabsRef.current.filter((rt) => liveTabIdSet.has(rt.tabId));

      const busyTabIds = new Set(
        all
          .filter((t) => t.tabId && (t.status === 'opening' || t.status === 'filling' || t.status === 'auto_posting' || t.status === 'waiting_manual'))
          .map((t) => t.tabId!)
      );
      const hasOpeningWithoutTabId = all.some((t) => t.status === 'opening' && !t.tabId);

      // Only reuse explicit recyclable tabs or tabs that are clearly done/idle (never steal an opening tab mid-load!)
      const poolOfReusable: Array<{ tabId: string; boxId: string }> = [...recyclableTabsRef.current];
      for (const nt of liveNativeTabs) {
        const isTerminal = nt.status === 'posted' || nt.status === 'error' || nt.status === 'skipped' || nt.status === 'idle';
        if (!busyTabIds.has(nt.id) && (isTerminal || !hasOpeningWithoutTabId) && !poolOfReusable.some((r) => r.tabId === nt.id)) {
          poolOfReusable.push({ tabId: nt.id, boxId: nt.boxId });
        }
      }
      recyclableTabsRef.current = [];

      const hasActiveTabVisible = Boolean(liveNativeTabs.find((t) => t.id === (latestState?.activeTabIdByWindow?.[scopeWindowId] || latestState?.activeTabId || activeTabIdRef.current)));

      for (let i = 0; i < picked.length; i++) {
        const task = picked[i];
        task.status = 'opening';

        // Prefer reusing a tab with the SAME boxId first, else reuse any available slot tab
        let reuseIdx = poolOfReusable.findIndex((r) => r.boxId === task.boxId);
        if (reuseIdx === -1 && poolOfReusable.length > 0) {
          reuseIdx = 0;
        }
        const reuseTab = reuseIdx >= 0 ? poolOfReusable.splice(reuseIdx, 1)[0] : null;
        const activateThis = (!hasActiveTabVisible && i === 0) || Boolean(reuseTab && reuseTab.tabId === activeTabIdRef.current);
        void runTaskInNativeTab(task, reuseTab, activateThis);
      }

      // Put any leftover unused slot tabs back (never auto-close tabs while any opening task hasn't received its tabId yet)
      for (const leftover of poolOfReusable) {
        if (busyTabIds.size + picked.length + recyclableTabsRef.current.length < maxParallel) {
          recyclableTabsRef.current.push(leftover);
        } else if (!hasOpeningWithoutTabId && (leftover.tabId !== activeTabIdRef.current || maxParallel === 1)) {
          bridge?.groupViewCloseTab?.({ tabId: leftover.tabId, windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) }).catch?.(() => { });
        }
      }
      bumpTasks();
    } finally {
      isPumpingRef.current = false;
      if (rePumpPendingRef.current) {
        rePumpPendingRef.current = false;
        schedulePump();
      }
    }
  };
  pumpRunnerRef.current = pumpScheduler;

  // Trigger pump whenever parallelTabs or pause toggles
  useEffect(() => {
    if (hasNativeView && hasQueue && !isPaused) {
      schedulePump();
    }
  }, [parallelTabs, isPaused, hasNativeView, hasQueue]);

  // Fast batch poller for ALL Manual Post tabs (`waiting_manual`): detects user clicking Post in ANY tab
  useEffect(() => {
    if (!hasNativeView || !hasQueue) return;
    const waitingTasks = tasksRef.current.filter((t) => t.status === 'waiting_manual' && t.tabId);
    if (waitingTasks.length === 0) return;

    let active = true;
    const timer = setInterval(async () => {
      if (!active) return;
      const currentWaiting = tasksRef.current.filter((t) => t.status === 'waiting_manual' && t.tabId);
      if (currentWaiting.length === 0) return;
      const tabIds = currentWaiting.map((t) => t.tabId!);
      try {
        const res = await bridge?.groupViewCheckAllDialogs?.({ tabIds });
        if (!active || !res?.ok || !res.results) return;
        let changed = false;
        for (const task of currentWaiting) {
          const st = res.results[task.tabId!];
          if (st?.ok && st.dialogOpen === false) {
            task.status = 'posted';
            recordTaskResult(task, 'posted');
            changed = true;
            if (task.tabId) {
              const tid = task.tabId;
              const bid = task.boxId;
              consecutiveErrorsRef.current = 0;
              setTimeout(() => {
                if (unmountedRef.current) return;
                const hasMore = tasksRef.current.some((x) => x.status === 'pending');
                if (hasMore && !isPausedRef.current) {
                  queueRecyclableTab(tid, bid);
                  schedulePump();
                }
              }, 700);
            }
          } else if (
            autoPostModeRef.current &&
            !isPausedRef.current &&
            st?.ok &&
            st.dialogOpen &&
            st.postButtonEnabled &&
            (task.autoRetryCount || 0) < 2 &&
            Date.now() - (task.lastAutoRetryAt || 0) >= 5000 &&
            bridge?.groupViewClickPost
          ) {
            task.autoRetryCount = (task.autoRetryCount || 0) + 1;
            task.lastAutoRetryAt = Date.now();
            task.status = 'auto_posting';
            changed = true;
            void bridge
              .groupViewClickPost({ tabId: task.tabId, windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) })
              .then((clickRes: any) => {
                if (unmountedRef.current || task.status === 'skipped') return;
                if (clickRes?.status === 'posted') {
                  task.status = 'posted';
                  recordTaskResult(task, 'posted');
                  consecutiveErrorsRef.current = 0;
                  const tid = task.tabId;
                  const bid = task.boxId;
                  setTimeout(() => {
                    if (unmountedRef.current || !tid) return;
                    const hasMore = tasksRef.current.some((x) => x.status === 'pending');
                    if (hasMore && !isPausedRef.current) {
                      queueRecyclableTab(tid, bid);
                      schedulePump();
                    }
                  }, 700);
                } else {
                  task.status = 'waiting_manual';
                }
                bumpTasks();
              })
              .catch(() => {
                if (!unmountedRef.current && task.status === 'auto_posting') {
                  task.status = 'waiting_manual';
                  bumpTasks();
                }
              });
          }
        }
        if (changed) {
          bumpTasks();
          // If user just posted the currently viewed tab manually, focus the next ready tab smoothly!
          const activeTask = tasksRef.current.find((t) => t.tabId === activeTabIdRef.current);
          if (activeTask && activeTask.status === 'posted') {
            const nextReady = tasksRef.current.find((t) => t.status === 'waiting_manual' && t.tabId);
            if (nextReady?.tabId) {
              bridge?.groupViewSwitchTab?.({ tabId: nextReady.tabId, windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) }).catch?.(() => { });
            }
          }
        }
      } catch (_) { }
    }, 1300);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [hasNativeView, hasQueue, taskVersion, formatId]);

  // Standalone single-URL open fallback (no queue: "Open in site" on a single group)
  useEffect(() => {
    if (hasQueue || !hasNativeView || !session.url) return;
    let cancelled = false;
    setIsLoading(true);
    setErrorMsg('');
    setUrlInput(session.url);
    (async () => {
      const cookies = await fetchCookiesForBox(session.boxId, session.profileKey || '');
      if (cancelled) return;
      const clipped = isCanvasVisible
        ? clipNativeBoundsAroundCanvasesDrawer(getNativeBounds(pos, size), canvasesDrawerOpen, 200).bounds
        : { x: -10000, y: -10000, width: 200, height: 160 };
      const res = await bridge.groupViewOpen({
        windowId: scopeWindowId,
        canvasId: formatId || undefined,
        boxId: session.boxId,
        boxTitle: session.title || 'FB Group',
        accountLabel: session.accountLabel || '',
        profileKey: session.profileKey || '',
        profileName: session.profileName || '',
        url: session.url,
        bounds: clipped,
        cookies,
        postAsType: session.postAsType || 'account',
        pageId: session.pageId || '',
        pageName: session.pageName || '',
        newTab: false,
        activate: true,
      });
      if (!cancelled) {
        setIsLoading(false);
        if (!res?.ok) setErrorMsg(res?.error || 'Could not open browser tab');
        else bridge.groupViewGetState?.().then(applyScopedNativeState).catch?.(() => { });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hasQueue, hasNativeView, session.boxId, session.url, formatId]);

  // HTTP fallback (non-Electron web preview)
  useEffect(() => {
    if (hasNativeView) return;
    let active = true;
    let timer: any = null;
    (async () => {
      try {
        const res = await fetch('http://127.0.0.1:9224/group-post/interactive/open', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            boxId: session.boxId,
            url: session.url,
            width: Math.max(480, Math.round(size.width)),
            height: Math.max(320, Math.round(size.height - topChromeHeight)),
            postAsType: session.postAsType || 'account',
            pageId: session.pageId || '',
            pageName: session.pageName || '',
          }),
        });
        const data = await res.json();
        if (active) {
          if (!data?.ok) setErrorMsg(data?.error || 'Could not start browser session');
          else {
            if (data.width && data.height) setViewportDims({ width: data.width, height: data.height });
            if (data.url) setUrlInput(data.url);
          }
          setIsLoading(false);
        }
      } catch (e: any) {
        if (active) {
          setErrorMsg(e?.message || 'Companion service (:9224) unreachable');
          setIsLoading(false);
        }
      }
    })();

    const tick = async () => {
      if (!active) return;
      try {
        const res = await fetch(`http://127.0.0.1:9224/group-post/interactive/frame?boxId=${encodeURIComponent(session.boxId)}`);
        const data = await res.json();
        if (active && data?.ok && data.screenshot) {
          setScreenshot(data.screenshot);
          if (data.width && data.height) setViewportDims({ width: data.width, height: data.height });
          if (data.url && !urlFocusedRef.current) setUrlInput(data.url);
          setIsLoading(false);
        }
      } catch (_) { }
      if (active) {
        const recent = Date.now() - lastInteractionRef.current < 2000;
        timer = setTimeout(tick, recent ? 110 : 320);
      }
    };
    timer = setTimeout(tick, 350);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [hasNativeView, session.boxId, session.url]);

  // Report outer window rect upward so Canvas computes layer occlusion accurately
  useEffect(() => {
    onRectChange?.(scopeWindowId, { x: pos.x, y: pos.y, width: size.width, height: size.height });
  }, [scopeWindowId, pos.x, pos.y, size.width, size.height]);

  // Keep native WebContentsView bounds, layer zIndex, occlusion, & visibility synced smoothly
  useEffect(() => {
    if (!hasNativeView) return;
    const clipped = isCanvasVisible
      ? clipNativeBoundsAroundCanvasesDrawer(getNativeBounds(pos, size), canvasesDrawerOpen, 200)
      : { bounds: { x: -10000, y: -10000, width: Math.max(800, size.width), height: Math.max(520, size.height - topChromeHeight) } };
    if (bridge.groupViewUpdateWindow) {
      bridge.groupViewUpdateWindow({
        windowId: scopeWindowId,
        canvasId: formatId || undefined,
        bounds: clipped.bounds,
        visible: isCanvasVisible,
        occluded: Boolean(isOccluded),
        zIndex: zIndex ?? 9900,
      }).catch?.(() => { });
      return;
    }
    if (!isCanvasVisible || isOccluded) {
      bridge.groupViewSetVisible?.(false, formatId || undefined, scopeWindowId).catch?.(() => { });
      return;
    }
    bridge.groupViewSetBounds?.({ ...clipped.bounds, windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) }).catch?.(() => { });
    bridge.groupViewSetVisible?.(true, formatId || undefined, scopeWindowId).catch?.(() => { });
  }, [pos.x, pos.y, size.width, size.height, hasNativeView, topChromeHeight, canvasesDrawerOpen, isCanvasVisible, isOccluded, zIndex, formatId, scopeWindowId]);

  // Periodically snapshot the active tab so occluded background windows also stay visually up-to-date in real time
  useEffect(() => {
    if (!hasNativeView || !bridge?.groupViewCaptureSnapshot || !isCanvasVisible || nativeTabs.length === 0) return;
    let cancelled = false;
    const captureOnce = async () => {
      try {
        const res = await bridge.groupViewCaptureSnapshot({
          windowId: scopeWindowId,
          tabId: activeTabIdRef.current || undefined,
          ...(formatId ? { canvasId: formatId } : {}),
        });
        if (!cancelled && res?.ok && res.dataUrl) {
          setNativeSnapshot(res.dataUrl);
        }
      } catch (_) { }
    };
    const initTimer = setTimeout(captureOnce, isOccluded ? 900 : 450);
    const interval = setInterval(captureOnce, isOccluded ? 2200 : 1400);
    return () => {
      cancelled = true;
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, [hasNativeView, isCanvasVisible, isOccluded, activeTabId, taskVersion, nativeTabs.length, scopeWindowId, formatId]);

  const sendAction = async (payload: Record<string, any>) => {
    lastInteractionRef.current = Date.now();
    if (hasNativeView && ['back', 'forward', 'reload', 'goto'].includes(payload.type)) {
      try {
        const res = await bridge.groupViewAction({
          ...payload,
          windowId: scopeWindowId,
          tabId: activeTabIdRef.current || undefined,
          ...(formatId ? { canvasId: formatId } : {}),
        });
        if (res?.url && !urlFocusedRef.current) setUrlInput(res.url);
      } catch (_) { }
      return;
    }
    try {
      const res = await fetch('http://127.0.0.1:9224/group-post/interactive/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boxId: session.boxId, ...payload }),
      });
      const data = await res.json();
      if (data?.screenshot) setScreenshot(data.screenshot);
      if (data?.url && !urlFocusedRef.current) setUrlInput(data.url);
    } catch (_) { }
  };

  const flushWheel = async () => {
    if (wheelFlushingRef.current) return;
    wheelFlushingRef.current = true;
    try {
      while (Math.abs(pendingWheelRef.current.dx) > 0 || Math.abs(pendingWheelRef.current.dy) > 0) {
        const dx = Math.round(pendingWheelRef.current.dx);
        const dy = Math.round(pendingWheelRef.current.dy);
        pendingWheelRef.current = { dx: 0, dy: 0 };
        await sendAction({ type: 'wheel', deltaX: dx, deltaY: dy });
      }
    } finally {
      wheelFlushingRef.current = false;
    }
  };

  const handleToggleAutoPost = async () => {
    const next = !autoPostMode;
    setAutoPostMode(next);
    autoPostModeRef.current = next;
    for (const j of effectiveJobs) {
      j.onAutoPublishChange?.(next);
    }
    if (next) {
      void handlePostAllReady();
    }
  };

  const handlePostAllReady = async () => {
    if (!hasNativeView || !bridge?.groupViewClickPost) return;
    const readyTasks = tasksRef.current.filter((t) => t.status === 'waiting_manual' && t.tabId);
    if (readyTasks.length === 0) return;

    await Promise.all(
      readyTasks.map(async (task) => {
        task.status = 'auto_posting';
        bumpTasks();
        try {
          const res = await bridge.groupViewClickPost({ tabId: task.tabId, windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) });
          if (res?.status === 'posted') {
            task.status = 'posted';
            recordTaskResult(task, 'posted');
            if (task.tabId) {
              const tid = task.tabId;
              const bid = task.boxId;
              setTimeout(() => {
                if (unmountedRef.current) return;
                if (tasksRef.current.some((x) => x.status === 'pending') && !isPausedRef.current) {
                  queueRecyclableTab(tid, bid);
                  schedulePump();
                }
              }, 800);
            }
          } else if (res?.status === 'error') {
            task.status = 'error';
            task.error = res?.error || 'Post failed';
            recordTaskResult(task, 'error', task.error);
          } else {
            task.status = 'waiting_manual';
          }
        } catch (err: any) {
          task.status = 'error';
          task.error = err?.message || 'Post failed';
          recordTaskResult(task, 'error', task.error);
        }
        bumpTasks();
      })
    );
    schedulePump();
  };

  const handleRefillActiveTab = () => {
    const activeTab = nativeTabs.find((t) => t.id === activeTabId);
    if (!activeTab) return;
    const matchTask = tasksRef.current.find((t) => t.tabId === activeTab.id || (t.boxId === activeTab.boxId && t.url === activeTab.url));
    if (!matchTask) return;
    consecutiveErrorsRef.current = 0;
    setAutoPauseReason('');
    matchTask.attemptId = ++taskAttemptSeqRef.current;
    matchTask.status = 'filling';
    bumpTasks();
    void runTaskInNativeTab(matchTask, { tabId: activeTab.id, boxId: activeTab.boxId }, true);
  };

  // Next Group inside the active tab (for 1x sequential stepping OR skipping/advancing any slot in 2x..Nx)
  const handleNextGroup = () => {
    const activeTab = nativeTabs.find((t) => t.id === activeTabId) || nativeTabs[0];
    let preferredBoxId = '';

    // Cancel ALL in-flight/waiting tasks bound to this tab (and any pre-tabId opening task in 1x mode)
    for (const t of tasksRef.current) {
      const boundToActiveTab = activeTab && t.tabId === activeTab.id;
      const orphanOpeningInSingleSlot = !t.tabId && t.status === 'opening' && parallelTabsRef.current <= 1;
      if (boundToActiveTab || orphanOpeningInSingleSlot) {
        if (!preferredBoxId && t.boxId) preferredBoxId = t.boxId;
        if (
          t.status === 'waiting_manual' ||
          t.status === 'opening' ||
          t.status === 'filling' ||
          t.status === 'auto_posting' ||
          t.status === 'error'
        ) {
          t.attemptId = ++taskAttemptSeqRef.current;
          t.status = t.status === 'error' ? 'error' : 'skipped';
          t.tabId = undefined;
        }
      }
    }

    // Prefer next pending task from the same box first, else next pending across queue
    const nextPending =
      (preferredBoxId ? tasksRef.current.find((t) => t.status === 'pending' && t.boxId === preferredBoxId) : null) ||
      tasksRef.current.find((t) => t.status === 'pending');

    if (nextPending) {
      consecutiveErrorsRef.current = 0;
      setAutoPauseReason('');
      setIsPaused(false);
      isPausedRef.current = false;
      nextPending.status = 'opening';
      if (activeTab) {
        recyclableTabsRef.current = recyclableTabsRef.current.filter((r) => r.tabId !== activeTab.id);
        bumpTasks();
        void runTaskInNativeTab(nextPending, { tabId: activeTab.id, boxId: activeTab.boxId }, true);
      } else {
        bumpTasks();
        void runTaskInNativeTab(nextPending, null, true);
      }
      return;
    }

    // No pending tasks left -> focus next waiting_manual tab if any
    const nextReady = tasksRef.current.find((t) => t.status === 'waiting_manual' && t.tabId && t.tabId !== activeTab?.id);
    if (nextReady?.tabId) {
      bridge?.groupViewSwitchTab?.({ tabId: nextReady.tabId, windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) }).catch?.(() => { });
    }
    bumpTasks();
  };

  const handleRetryFailed = () => {
    let resetCount = 0;
    for (const t of tasksRef.current) {
      if (t.status === 'error' || t.status === 'skipped') {
        t.status = 'pending';
        t.error = undefined;
        t.tabId = undefined;
        resetCount += 1;
      }
    }
    if (resetCount > 0) {
      consecutiveErrorsRef.current = 0;
      setAutoPauseReason('');
      setIsPaused(false);
      isPausedRef.current = false;
      bumpTasks();
      schedulePump();
    }
  };

  const handleOpenNewBlankTab = async () => {
    if (!hasNativeView || !bridge?.groupViewOpen) return;
    const activeTab = nativeTabs.find((t) => t.id === activeTabId);
    const targetBoxId = activeTab?.boxId || session.boxId;
    const matchJob = effectiveJobs.find((j) => j.boxId === targetBoxId);
    const cookies = await fetchCookiesForBox(targetBoxId, matchJob?.profileKey || session.profileKey || '');
    const clipped = isCanvasVisible
      ? clipNativeBoundsAroundCanvasesDrawer(getNativeBounds(pos, size), canvasesDrawerOpen, 200).bounds
      : { x: -10000, y: -10000, width: 200, height: 160 };
    await bridge.groupViewOpen({
      newTab: true,
      activate: true,
      windowId: scopeWindowId,
      canvasId: formatId || undefined,
      boxId: targetBoxId,
      boxTitle: activeTab?.boxTitle || session.title || 'Facebook',
      accountLabel: activeTab?.accountLabel || session.accountLabel || '',
      profileKey: matchJob?.profileKey || session.profileKey || '',
      profileName: matchJob?.profileName || session.profileName || '',
      groupTitle: 'New Tab',
      url: 'https://www.facebook.com/',
      bounds: clipped,
      cookies,
      postAsType: session.postAsType || 'account',
      pageId: session.pageId || '',
      pageName: session.pageName || '',
    });
    bridge.groupViewGetState?.().then(applyScopedNativeState).catch?.(() => { });
  };

  const handleClearDoneTabs = async () => {
    if (!hasNativeView || !bridge?.groupViewCloseTab) return;
    const doneTabs = nativeTabs.filter((t) => {
      const task = tasksRef.current.find((k) => k.tabId === t.id);
      return t.status === 'posted' || task?.status === 'posted';
    });
    for (const dt of doneTabs) {
      recyclableTabsRef.current = recyclableTabsRef.current.filter((r) => r.tabId !== dt.id);
      await bridge.groupViewCloseTab({ tabId: dt.id, windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) }).catch(() => { });
    }
  };

  const handleClose = () => {
    if (hasNativeView) {
      bridge.groupViewClose?.({ windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) }).catch?.(() => { });
    } else {
      fetch('http://127.0.0.1:9224/group-post/interactive/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boxId: session.boxId }),
      }).catch(() => { });
    }
    onClose();
  };

  const getOverlayPointerXY = (e: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => {
    if ('touches' in e) {
      const t = e.touches[0] || e.changedTouches[0];
      return t ? { x: t.clientX, y: t.clientY } : null;
    }
    return { x: e.clientX, y: e.clientY };
  };

  const handleStartDrag = (e: React.MouseEvent | React.TouchEvent) => {
    if ((e.target as HTMLElement).closest('input, button, select')) return;
    const pt = getOverlayPointerXY(e);
    if (!pt) return;
    if (!('touches' in e)) e.preventDefault();
    e.stopPropagation();
    const startX = pt.x;
    const startY = pt.y;
    const origX = pos.x;
    const origY = pos.y;
    const isMob = window.innerWidth < 768;
    const onMove = (ev: MouseEvent | TouchEvent) => {
      if ('touches' in ev && ev.cancelable) ev.preventDefault();
      const cur = getOverlayPointerXY(ev);
      if (!cur) return;
      const maxX = isMob ? Math.max(8, window.innerWidth - size.width - 8) : Math.max(12, window.innerWidth - 200);
      const nextX = Math.max(isMob ? 8 : 12, Math.min(maxX, origX + (cur.x - startX)));
      const nextY = Math.max(12, Math.min(window.innerHeight - (isMob ? 64 : 100), origY + (cur.y - startY)));
      setPos({ x: nextX, y: nextY });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onUp);
      window.removeEventListener('touchcancel', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onUp);
    window.addEventListener('touchcancel', onUp);
  };

  const handleStartResize = (e: React.MouseEvent | React.TouchEvent) => {
    const pt = getOverlayPointerXY(e);
    if (!pt) return;
    if (!('touches' in e)) e.preventDefault();
    e.stopPropagation();
    const startX = pt.x;
    const startY = pt.y;
    const origW = size.width;
    const origH = size.height;
    let latestW = origW;
    let latestH = origH;
    const isMob = window.innerWidth < 768;
    const minW = isMob ? 260 : 520;
    const minH = isMob ? 220 : 360;

    const onMove = (ev: MouseEvent | TouchEvent) => {
      if ('touches' in ev && ev.cancelable) ev.preventDefault();
      const cur = getOverlayPointerXY(ev);
      if (!cur) return;
      const margin = isMob ? 8 : 16;
      latestW = Math.max(minW, Math.min(window.innerWidth - pos.x - margin, origW + (cur.x - startX)));
      latestH = Math.max(minH, Math.min(window.innerHeight - pos.y - margin, origH + (cur.y - startY)));
      setSize({ width: latestW, height: latestH });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onUp);
      window.removeEventListener('touchcancel', onUp);
      sendAction({ type: 'resize', width: Math.round(latestW), height: Math.max(200, Math.round(latestH - 44)) });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onUp);
    window.addEventListener('touchcancel', onUp);
  };

  const handleViewportClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const img = imgRef.current;
    if (!img) return;
    const rect = img.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return;
    const x = Math.round(relX * viewportDims.width);
    const y = Math.round(relY * viewportDims.height);
    e.currentTarget.focus();
    sendAction({ type: 'click', x, y });
  };

  const handleViewportWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    pendingWheelRef.current.dx += e.deltaX * 1.35;
    pendingWheelRef.current.dy += e.deltaY * 1.35;
    flushWheel();
  };

  const handleViewportKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (urlFocusedRef.current) return;
    e.stopPropagation();
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      sendAction({ type: 'type', text: e.key });
    } else if (['Enter', 'Backspace', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Delete'].includes(e.key)) {
      e.preventDefault();
      sendAction({ type: 'key', key: e.key });
    }
  };

  // Compute live summary metrics from tasksRef (recomputed when taskVersion or nativeTabs changes)
  const summary = useMemo(() => {
    const all = tasksRef.current;
    const posted = all.filter((t) => t.status === 'posted').length;
    const skipped = all.filter((t) => t.status === 'skipped').length;
    const errors = all.filter((t) => t.status === 'error').length;
    const waiting = all.filter((t) => t.status === 'waiting_manual').length;
    const running = all.filter((t) => t.status === 'opening' || t.status === 'filling' || t.status === 'auto_posting').length;
    const pending = all.filter((t) => t.status === 'pending').length;
    const total = all.length;
    const allFinished = total > 0 && posted + skipped + errors === total;
    const allDoneClean = total > 0 && posted === total;

    const perJob = effectiveJobs.map((j) => {
      const jt = all.filter((t) => t.boxId === j.boxId);
      const jPosted = jt.filter((t) => t.status === 'posted').length;
      const jRunning = jt.some((t) => t.status === 'opening' || t.status === 'filling' || t.status === 'auto_posting');
      const jWaiting = jt.filter((t) => t.status === 'waiting_manual').length;
      return {
        boxId: j.boxId,
        title: j.title,
        posted: jPosted,
        total: jt.length,
        running: jRunning,
        waiting: jWaiting,
      };
    });

    return { posted, skipped, errors, waiting, running, pending, total, allDone: allDoneClean, allFinished, perJob };
  }, [taskVersion, effectiveJobs]);

  const activeNativeTab = nativeTabs.find((t) => t.id === activeTabId) || null;
  const activeAccountDisplay = activeNativeTab?.accountLabel || session.accountLabel || '';
  const visibleTabs = selectedJobBoxId ? nativeTabs.filter((t) => t.boxId === selectedJobBoxId) : nativeTabs;
  const doneTabsCount = nativeTabs.filter((t) => {
    const task = tasksRef.current.find((k) => k.tabId === t.id);
    return t.status === 'posted' || task?.status === 'posted';
  }).length;

  return (
    <div
      onMouseDownCapture={() => onFocus?.()}
      onMouseDown={(e) => {
        e.stopPropagation();
        onFocus?.();
      }}
      onTouchStart={(e) => {
        e.stopPropagation();
        onFocus?.();
      }}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${size.width}px`,
        height: `${size.height}px`,
        borderRadius: '18px',
        backgroundColor: isDark ? '#161618' : '#FFFFFF',
        border: isFocused
          ? isDark
            ? '0.5px solid rgba(255, 255, 255, 0.18)'
            : '0.5px solid rgba(60, 60, 67, 0.22)'
          : isDark
            ? '0.5px solid rgba(255, 255, 255, 0.09)'
            : '0.5px solid rgba(60, 60, 67, 0.12)',
        boxShadow: isFocused
          ? isDark
            ? '0 28px 72px rgba(0, 0, 0, 0.72), 0 0 0 0.5px rgba(255, 255, 255, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.08)'
            : '0 28px 72px rgba(15, 23, 42, 0.22), 0 6px 20px rgba(15, 23, 42, 0.08)'
          : isDark
            ? '0 14px 38px rgba(0, 0, 0, 0.48)'
            : '0 14px 38px rgba(15, 23, 42, 0.12)',
        zIndex,
        display: isCanvasVisible ? 'flex' : 'none',
        flexDirection: 'column',
        overflow: 'hidden',
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", Roboto, sans-serif',
      }}
    >
      {/* Row 1: Calm macOS Safari Draggable Chrome */}
      <div
        onMouseDown={handleStartDrag}
        onTouchStart={handleStartDrag}
        style={{
          height: '42px',
          minHeight: '42px',
          padding: '0 14px',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          backgroundColor: isDark ? (isFocused ? '#1C1C1E' : '#18181A') : isFocused ? '#F8F9FA' : '#F1F3F5',
          borderBottom: isDark ? '0.5px solid rgba(255, 255, 255, 0.06)' : '0.5px solid rgba(60, 60, 67, 0.09)',
          cursor: 'grab',
          touchAction: 'none',
          userSelect: 'none',
          opacity: isFocused ? 1 : 0.9,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
          <button
            type="button"
            title="Back"
            onClick={() => sendAction({ type: 'back' })}
            style={{ width: '26px', height: '26px', borderRadius: '9999px', background: 'transparent', border: 'none', color: isDark ? 'rgba(235,235,245,0.52)' : '#64748B', cursor: 'pointer', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', transition: 'background-color 0.14s ease, color 0.14s ease' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'; e.currentTarget.style.color = isDark ? '#FFFFFF' : '#0F172A'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = isDark ? 'rgba(235,235,245,0.52)' : '#64748B'; }}
          >
            <FiArrowLeft size={13} />
          </button>
          <button
            type="button"
            title="Forward"
            onClick={() => sendAction({ type: 'forward' })}
            style={{ width: '26px', height: '26px', borderRadius: '9999px', background: 'transparent', border: 'none', color: isDark ? 'rgba(235,235,245,0.52)' : '#64748B', cursor: 'pointer', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', transition: 'background-color 0.14s ease, color 0.14s ease' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'; e.currentTarget.style.color = isDark ? '#FFFFFF' : '#0F172A'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = isDark ? 'rgba(235,235,245,0.52)' : '#64748B'; }}
          >
            <FiArrowRight size={13} />
          </button>
          <button
            type="button"
            title="Reload active tab"
            onClick={() => sendAction({ type: 'reload' })}
            style={{ width: '26px', height: '26px', borderRadius: '9999px', background: 'transparent', border: 'none', color: isDark ? 'rgba(235,235,245,0.52)' : '#64748B', cursor: 'pointer', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', transition: 'background-color 0.14s ease, color 0.14s ease' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'; e.currentTarget.style.color = isDark ? '#FFFFFF' : '#0F172A'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = isDark ? 'rgba(235,235,245,0.52)' : '#64748B'; }}
          >
            <FiRefreshCw size={12} />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendAction({ type: 'goto', url: urlInput });
          }}
          style={{
            flex: 1,
            height: '28px',
            display: 'flex',
            alignItems: 'center',
            gap: '7px',
            padding: '0 12px',
            borderRadius: '9999px',
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)',
            border: 'none',
            minWidth: 0,
          }}
        >
          <FiSearch size={12} style={{ color: isDark ? 'rgba(235,235,245,0.36)' : '#94A3B8', flexShrink: 0 }} />
          <input
            type="text"
            value={urlInput}
            onFocus={() => { urlFocusedRef.current = true; }}
            onBlur={() => { urlFocusedRef.current = false; }}
            onChange={(e) => setUrlInput(e.target.value)}
            style={{
              flex: 1,
              minWidth: 0,
              background: 'transparent',
              border: 'none',
              color: isDark ? 'rgba(245, 245, 247, 0.78)' : '#334155',
              fontSize: '0.73rem',
              letterSpacing: '-0.005em',
              outline: 'none',
            }}
          />
        </form>

        {activeAccountDisplay && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              height: '26px',
              fontSize: '0.6875rem',
              fontWeight: 500,
              letterSpacing: '-0.008em',
              padding: '0 8px',
              borderRadius: '9999px',
              backgroundColor: 'transparent',
              border: 'none',
              color: isDark ? 'rgba(235, 235, 245, 0.68)' : '#475569',
              whiteSpace: 'nowrap',
              maxWidth: '164px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              flexShrink: 0,
            }}
            title={activeAccountDisplay}
          >
            <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: '#30D158', flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{activeAccountDisplay}</span>
          </span>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
          <button
            type="button"
            title={isMaximized ? 'Restore fitted size' : 'Fit full screen'}
            onClick={() => {
              if (!isMaximized) {
                savedBoundsRef.current = { x: pos.x, y: pos.y, width: size.width, height: size.height };
                const vw = window.innerWidth;
                const vh = window.innerHeight;
                const nextW = Math.max(560, vw - 32);
                const nextH = Math.max(420, vh - 32);
                setPos({ x: 16, y: 16 });
                setSize({ width: nextW, height: nextH });
                setIsMaximized(true);
                sendAction({ type: 'resize', width: Math.round(nextW), height: Math.max(300, Math.round(nextH - topChromeHeight)) });
              } else {
                const prev = savedBoundsRef.current || getFittedBounds();
                setPos({ x: prev.x, y: prev.y });
                setSize({ width: prev.width, height: prev.height });
                setIsMaximized(false);
                sendAction({ type: 'resize', width: Math.round(prev.width), height: Math.max(300, Math.round(prev.height - topChromeHeight)) });
              }
            }}
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '9999px',
              background: 'transparent',
              border: 'none',
              color: isDark ? 'rgba(235,235,245,0.52)' : '#64748B',
              cursor: 'pointer',
              padding: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background-color 0.14s ease, color 0.14s ease',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.07)'; e.currentTarget.style.color = isDark ? '#FFFFFF' : '#0F172A'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = isDark ? 'rgba(235,235,245,0.52)' : '#64748B'; }}
          >
            {isMaximized ? <FiMinimize2 size={13} /> : <FiMaximize2 size={13} />}
          </button>

          <button
            type="button"
            title="Close Group Browser"
            onClick={handleClose}
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '9999px',
              background: 'transparent',
              border: 'none',
              color: isDark ? 'rgba(235,235,245,0.52)' : '#64748B',
              cursor: 'pointer',
              padding: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background-color 0.14s ease, color 0.14s ease',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255, 69, 58, 0.16)'; e.currentTarget.style.color = '#FF453A'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = isDark ? 'rgba(235,235,245,0.52)' : '#64748B'; }}
          >
            <FiX size={14} />
          </button>
        </div>
      </div>

      {/* Row 2: Calm Flat Tab Strip */}
      {showTabStrip && (
        <div
          style={{
            height: '34px',
            minHeight: '34px',
            padding: '0 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            backgroundColor: isDark ? '#18181A' : '#F1F3F5',
            borderBottom: isDark ? '0.5px solid rgba(255, 255, 255, 0.05)' : '0.5px solid rgba(60, 60, 67, 0.08)',
            overflowX: 'auto',
            overflowY: 'hidden',
            scrollbarWidth: 'none',
          }}
        >
          {visibleTabs.map((t) => {
            const isActive = t.id === activeTabId;
            const taskMatch = tasksRef.current.find((k) => k.tabId === t.id);
            const st = taskMatch?.status || t.status || 'idle';
            const dotColor =
              st === 'posted' || st === 'done'
                ? '#30D158'
                : st === 'error'
                  ? '#FF453A'
                  : st === 'opening' || st === 'filling' || st === 'auto_posting'
                    ? '#FF9F0A'
                    : isDark ? 'rgba(235,235,245,0.32)' : '#94A3B8';
            const prefix = effectiveJobs.length > 1 && t.boxTitle ? `${t.boxTitle.replace(/\s*Group\s*Post\s*/i, '').trim() || t.boxTitle} · ` : '';
            const label = `${prefix}${t.groupTitle || shortUrlLabel(t.url, 'Facebook')}`;

            return (
              <div
                key={t.id}
                onClick={() => {
                  bridge?.groupViewSwitchTab?.({ tabId: t.id, windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) }).catch?.(() => { });
                }}
                title={`${t.boxTitle ? `[${t.boxTitle}] ` : ''}${t.statusMessage || t.url}`}
                style={{
                  height: '24px',
                  maxWidth: '220px',
                  padding: '0 6px 0 9px',
                  borderRadius: '9999px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  flexShrink: 0,
                  cursor: 'pointer',
                  backgroundColor: isActive
                    ? isDark
                      ? 'rgba(255, 255, 255, 0.09)'
                      : '#FFFFFF'
                    : 'transparent',
                  boxShadow: isActive && !isDark ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                  border: 'none',
                  color: isActive ? (isDark ? 'rgba(255,255,255,0.92)' : '#1C1C1E') : (isDark ? 'rgba(235,235,245,0.48)' : '#64748B'),
                  fontSize: '0.7rem',
                  fontWeight: isActive ? 500 : 400,
                  letterSpacing: '-0.008em',
                  transition: 'background-color 0.14s ease, color 0.14s ease',
                }}
              >
                <span
                  style={{
                    width: '5px',
                    height: '5px',
                    borderRadius: '50%',
                    backgroundColor: dotColor,
                    flexShrink: 0,
                  }}
                />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
                <button
                  type="button"
                  title="Close tab"
                  onClick={(e) => {
                    e.stopPropagation();
                    recyclableTabsRef.current = recyclableTabsRef.current.filter((r) => r.tabId !== t.id);
                    bridge?.groupViewCloseTab?.({ tabId: t.id, windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) }).catch?.(() => { });
                  }}
                  style={{
                    width: '16px',
                    height: '16px',
                    borderRadius: '9999px',
                    background: 'transparent',
                    border: 'none',
                    color: isDark ? 'rgba(235,235,245,0.38)' : '#94A3B8',
                    cursor: 'pointer',
                    padding: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = isDark ? '#FFFFFF' : '#0F172A'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = isDark ? 'rgba(235,235,245,0.38)' : '#94A3B8'; }}
                >
                  <FiX size={10} />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            title="Open new tab with active FB account"
            onClick={handleOpenNewBlankTab}
            style={{
              width: '22px',
              height: '22px',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: 'transparent',
              color: isDark ? 'rgba(235,235,245,0.48)' : '#64748B',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              transition: 'background-color 0.14s ease, color 0.14s ease',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'; e.currentTarget.style.color = isDark ? '#FFFFFF' : '#0F172A'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = isDark ? 'rgba(235,235,245,0.48)' : '#64748B'; }}
          >
            <FiPlus size={12} />
          </button>

          {doneTabsCount > 0 && (
            <button
              type="button"
              onClick={handleClearDoneTabs}
              title="Close posted tabs"
              style={{
                height: '22px',
                padding: '0 8px',
                borderRadius: '9999px',
                border: 'none',
                backgroundColor: 'transparent',
                color: isDark ? 'rgba(235, 235, 245, 0.56)' : '#64748B',
                fontSize: '0.675rem',
                fontWeight: 500,
                letterSpacing: '-0.008em',
                cursor: 'pointer',
                flexShrink: 0,
                marginLeft: 'auto',
                transition: 'color 0.14s ease',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = isDark ? '#FFFFFF' : '#0F172A'; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = isDark ? 'rgba(235, 235, 245, 0.56)' : '#64748B'; }}
            >
              Clear Done ({doneTabsCount})
            </button>
          )}
        </div>
      )}

      {/* Row 3: Minimal Monochrome Automation Bar */}
      {hasQueue && (
        <div
          style={{
            position: 'relative',
            height: '42px',
            minHeight: '42px',
            padding: '0 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            backgroundColor: isDark ? '#1C1C1E' : '#F8FAFC',
            borderBottom: isDark ? '0.5px solid rgba(255, 255, 255, 0.06)' : '0.5px solid rgba(60, 60, 67, 0.09)',
            fontSize: '0.72rem',
          }}
        >
          {/* Quiet hairline progress track along bottom edge */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: '1.5px',
              backgroundColor: 'transparent',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${summary.total > 0 ? Math.min(100, Math.round((summary.posted / summary.total) * 100)) : 0}%`,
                backgroundColor: summary.allDone ? '#30D158' : (isDark ? 'rgba(255, 255, 255, 0.36)' : 'rgba(15, 23, 42, 0.35)'),
                transition: 'width 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1, overflowX: 'auto', scrollbarWidth: 'none' }}>
            <span
              style={{
                fontSize: '0.75rem',
                fontWeight: 600,
                fontVariantNumeric: 'tabular-nums',
                color: summary.allDone ? '#30D158' : (isDark ? 'rgba(255, 255, 255, 0.9)' : '#1C1C1E'),
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {summary.posted}/{summary.total}
            </span>

            {summary.perJob.length > 1 &&
              summary.perJob.map((pj) => {
                const activeFilter = selectedJobBoxId === pj.boxId;
                return (
                  <button
                    key={pj.boxId}
                    type="button"
                    onClick={() => setSelectedJobBoxId((cur) => (cur === pj.boxId ? '' : pj.boxId))}
                    title={`${pj.title}: ${pj.posted}/${pj.total} posted (click to filter tabs)`}
                    style={{
                      height: '24px',
                      padding: '0 0.5rem',
                      borderRadius: '6px',
                      border: activeFilter
                        ? isDark
                          ? '1px solid rgba(255, 255, 255, 0.35)'
                          : '1px solid #0F172A'
                        : isDark
                          ? '1px solid rgba(255,255,255,0.09)'
                          : '1px solid #CBD5E1',
                      backgroundColor: activeFilter
                        ? isDark
                          ? 'rgba(255,255,255,0.1)'
                          : '#E2E8F0'
                        : 'transparent',
                      color: activeFilter
                        ? isDark
                          ? '#FFFFFF'
                          : '#0F172A'
                        : isDark
                          ? '#A1A1AA'
                          : '#475569',
                      fontSize: '0.6875rem',
                      fontWeight: 500,
                      fontVariantNumeric: 'tabular-nums',
                      whiteSpace: 'nowrap',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {pj.title.replace(/\s*Group\s*Post\s*/i, ' ').trim() || pj.title} ({pj.posted}/{pj.total})
                  </button>
                );
              })}

            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                color:
                  summary.allDone
                    ? '#30D158'
                    : summary.errors > 0 && summary.running === 0
                      ? '#FF453A'
                      : isDark
                        ? 'rgba(235, 235, 245, 0.5)'
                        : '#64748B',
                fontSize: '0.6875rem',
                fontWeight: 400,
                whiteSpace: 'nowrap',
              }}
            >
              <span>
                {summary.allDone
                  ? `All ${summary.posted} posted`
                  : autoPauseReason
                    ? autoPauseReason
                    : summary.allFinished
                      ? `${summary.errors} failed${summary.skipped ? ` · ${summary.skipped} skipped` : ''}`
                      : isPaused
                        ? `Paused · ${summary.pending} left`
                        : summary.running > 0
                          ? `Filling ${summary.running} · ${summary.pending} left`
                          : summary.waiting > 0
                            ? `${summary.waiting} ready${summary.pending > 0 ? ` · ${summary.pending} left` : ''}`
                            : `${summary.pending} queued`}
              </span>
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            {/* Clean non-truncated Tab Concurrency Selector */}
            <div title="Parallel worker tabs (1x = sequential)">
              <Select
                width="68px"
                height="26px"
                isSearchable={false}
                value={String(parallelTabs)}
                onChange={(rawVal) => {
                  const val = Number(rawVal) || 3;
                  setParallelTabs(val);
                  parallelTabsRef.current = val;
                  try {
                    localStorage.setItem(PARALLEL_TABS_STORAGE_KEY, String(val));
                  } catch (_) { }
                  if (nativeTabs.length > val && bridge?.groupViewCloseTab) {
                    const keepIds = new Set<string>();
                    if (activeTabId) keepIds.add(activeTabId);
                    for (const nt of nativeTabs) {
                      if (keepIds.size >= val) break;
                      keepIds.add(nt.id);
                    }
                    for (const nt of nativeTabs) {
                      if (!keepIds.has(nt.id)) {
                        const ntTask = tasksRef.current.find((t) => t.tabId === nt.id);
                        if (!ntTask || (ntTask.status !== 'opening' && ntTask.status !== 'filling' && ntTask.status !== 'auto_posting')) {
                          recyclableTabsRef.current = recyclableTabsRef.current.filter((r) => r.tabId !== nt.id);
                          bridge.groupViewCloseTab({ tabId: nt.id, windowId: scopeWindowId, ...(formatId ? { canvasId: formatId } : {}) }).catch(() => { });
                        }
                      }
                    }
                  }
                }}
                options={[1, 2, 3, 4, 5, 6].map((n) => ({
                  value: String(n),
                  label: `${n}x`,
                }))}
              />
            </div>

            {/* Minimal Auto / Manual Switch (no outer box) */}
            <button
              type="button"
              role="switch"
              aria-checked={autoPostMode}
              className="ea-apple-switch-pill-btn"
              onClick={handleToggleAutoPost}
              title={autoPostMode ? 'Auto Post is ON' : 'Manual Post mode'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                height: '26px',
                padding: '0 2px',
                borderRadius: '9999px',
                border: 'none',
                backgroundColor: 'transparent',
                color: isDark ? 'rgba(235, 235, 245, 0.78)' : '#334155',
                fontSize: '0.6875rem',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              <span>{autoPostMode ? 'Auto' : 'Manual'}</span>
              <div
                className="ea-apple-switch-track ea-apple-switch-track--xs"
                data-checked={autoPostMode ? 'true' : 'false'}
                style={{
                  width: '28px',
                  height: '16px',
                  borderRadius: '9999px',
                  backgroundColor: autoPostMode ? '#30D158' : isDark ? 'rgba(120, 120, 128, 0.42)' : 'rgba(120, 120, 128, 0.24)',
                  padding: '2px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: autoPostMode ? 'flex-end' : 'flex-start',
                  transition: 'background-color 0.16s ease',
                  boxSizing: 'border-box',
                }}
              >
                <div className="ea-apple-switch-knob" style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: '#FFFFFF', boxShadow: '0 1px 2px rgba(0,0,0,0.2)' }} />
              </div>
            </button>

            <span style={{ width: '1px', height: '14px', backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)' }} aria-hidden="true" />

            {summary.waiting > 0 && (
              <button
                type="button"
                onClick={handlePostAllReady}
                title="Publish all ready/filled tabs simultaneously"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  height: '26px',
                  padding: '0 11px',
                  borderRadius: '9999px',
                  border: 'none',
                  backgroundColor: '#30D158',
                  color: '#052E16',
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <span>Post ({summary.waiting})</span>
              </button>
            )}

            {activeNativeTab && (
              <button
                type="button"
                onClick={handleRefillActiveTab}
                title="Re-run fill on the currently focused tab"
                style={{
                  height: '26px',
                  padding: '0 8px',
                  borderRadius: '9999px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: isDark ? 'rgba(235, 235, 245, 0.72)' : '#475569',
                  fontSize: '0.6875rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                  transition: 'background-color 0.14s ease, color 0.14s ease',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'; e.currentTarget.style.color = isDark ? '#FFFFFF' : '#0F172A'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = isDark ? 'rgba(235, 235, 245, 0.72)' : '#475569'; }}
              >
                Refill
              </button>
            )}

            {(summary.errors > 0 || summary.skipped > 0) && (
              <button
                type="button"
                onClick={handleRetryFailed}
                title="Re-queue failed or skipped groups"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  height: '26px',
                  padding: '0 9px',
                  borderRadius: '9999px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: isDark ? '#FFB340' : '#B45309',
                  fontSize: '0.6875rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                  transition: 'background-color 0.14s ease',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255, 159, 10, 0.14)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
              >
                <FiRotateCcw size={10} />
                <span>Retry ({summary.errors + summary.skipped})</span>
              </button>
            )}

            {(summary.pending > 0 || summary.waiting > 1) && (
              <button
                type="button"
                onClick={handleNextGroup}
                title="Open & fill the next group in the active tab"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  height: '26px',
                  padding: '0 8px',
                  borderRadius: '9999px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: isDark ? 'rgba(235, 235, 245, 0.72)' : '#475569',
                  fontSize: '0.6875rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                  transition: 'background-color 0.14s ease, color 0.14s ease',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'; e.currentTarget.style.color = isDark ? '#FFFFFF' : '#0F172A'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = isDark ? 'rgba(235, 235, 245, 0.72)' : '#475569'; }}
              >
                <span>Next</span>
                <FiSkipForward size={11} />
              </button>
            )}

            {!summary.allFinished && (
              <button
                type="button"
                onClick={() => {
                  setIsPaused((p) => {
                    const next = !p;
                    if (!next) {
                      consecutiveErrorsRef.current = 0;
                      setAutoPauseReason('');
                    }
                    return next;
                  });
                }}
                title={isPaused ? 'Resume opening remaining group tabs' : 'Pause opening new group tabs'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  height: '26px',
                  padding: '0 11px',
                  borderRadius: '9999px',
                  border: 'none',
                  backgroundColor: isPaused
                    ? (isDark ? '#F5F5F7' : '#1C1C1E')
                    : (isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.06)'),
                  color: isPaused
                    ? (isDark ? '#111113' : '#FFFFFF')
                    : (isDark ? '#F5F5F7' : '#1C1C1E'),
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'background-color 0.14s ease',
                }}
              >
                {isPaused ? <FiPlay size={10} /> : <FiPause size={10} />}
                <span>{isPaused ? 'Resume' : 'Pause'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Interactive Live Browser Viewport */}
      <div
        tabIndex={0}
        onClick={!bridge?.isCloudBridge ? handleViewportClick : undefined}
        onWheel={!bridge?.isCloudBridge ? handleViewportWheel : undefined}
        onKeyDown={!bridge?.isCloudBridge ? handleViewportKeyDown : undefined}
        style={{
          flex: 1,
          position: 'relative',
          backgroundColor: '#0B0F17',
          overflow: 'hidden',
          outline: 'none',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {hasNativeView ? (
          isOccluded && nativeSnapshot ? (
            <div
              onClick={() => onFocus?.()}
              style={{
                position: 'relative',
                width: '100%',
                height: '100%',
                overflow: 'hidden',
                cursor: 'pointer',
              }}
            >
              <img
                src={nativeSnapshot}
                alt={activeNativeTab?.groupTitle || session.title || 'Group Browser Preview'}
                draggable={false}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  objectPosition: 'top left',
                  opacity: 0.72,
                  userSelect: 'none',
                  display: 'block',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'rgba(11, 15, 23, 0.25)',
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'flex-start',
                  padding: '12px 14px',
                }}
              >
                <span
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    color: '#E2E8F0',
                    backgroundColor: 'rgba(18, 22, 29, 0.88)',
                    border: '1px solid rgba(255,255,255,0.14)',
                    padding: '4px 10px',
                    borderRadius: '6px',
                  }}
                >
                  {activeNativeTab?.statusMessage || (summary.running > 0 ? 'Running in background — click to focus' : 'Click window to bring to front')}
                </span>
              </div>
            </div>
          ) : isOccluded ? (
            <div
              onClick={() => onFocus?.()}
              style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                color: '#94A3B8',
                fontSize: '0.75rem',
                cursor: 'pointer',
              }}
            >
              <span style={{ fontWeight: 600, color: '#E2E8F0' }}>
                {session.title || activeNativeTab?.boxTitle || 'Group Browser'}
              </span>
              <span>
                {activeNativeTab?.statusMessage || 'Running behind active window — click to focus'}
              </span>
            </div>
          ) : bridge?.isCloudBridge && !isOccluded ? (
            <CloudInteractiveViewport
              profileKey={activeNativeTab?.id ? session.profileKey : (session.profileKey || 'Default')}
              active={!isOccluded && isCanvasVisible}
              onUrlChange={(nextUrl) => {
                if (!urlFocusedRef.current && nextUrl) setUrlInput(nextUrl);
              }}
            />
          ) : (
            <div style={{ color: errorMsg ? '#F87171' : '#64748B', fontSize: '0.75rem', padding: '1rem', textAlign: 'center' }}>
              {errorMsg || (isLoading ? 'Launching parallel group tabs...' : '')}
            </div>
          )
        ) : screenshot ? (
          <img
            ref={imgRef}
            src={screenshot}
            alt="Interactive Group Browser"
            draggable={false}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'fill',
              display: 'block',
              userSelect: 'none',
            }}
          />
        ) : (
          <div style={{ color: errorMsg ? '#F87171' : '#8B949E', fontSize: '0.8125rem', padding: '1rem', textAlign: 'center' }}>
            {errorMsg || (isLoading ? 'Opening connected Facebook account browser...' : 'Loading page...')}
          </div>
        )}

        {/* Bottom-right resize handle */}
        <div
          onMouseDown={handleStartResize}
          onTouchStart={handleStartResize}
          title="Drag to resize"
          style={{
            position: 'absolute',
            right: '4px',
            bottom: '4px',
            width: '28px',
            height: '28px',
            cursor: 'nwse-resize',
            touchAction: 'none',
            zIndex: 20,
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'flex-end',
          }}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M11 3L3 11M11 7L7 11" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
      </div>
    </div>
  );
};
