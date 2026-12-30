import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  FiArrowLeft,
  FiArrowRight,
  FiRefreshCw,
  FiPlus,
  FiX,
  FiMaximize2,
  FiMinimize2,
  FiMinus,
  FiLogOut,
  FiCheckCircle,
  FiAlertCircle,
  FiSettings,
  FiLock,
  FiGlobe,
} from 'react-icons/fi';
import { ConfirmActionModal } from '../../components/ui/ConfirmSafetyCheckbox';
import {
  useCanvasesDrawerOpen,
  clipNativeBoundsAroundCanvasesDrawer,
} from '../workflow/WorkflowCanvasListDrawer';
import { getSafeAreaInsets } from '../../utils/vncUrl';
import { CloudInteractiveViewport } from '../../components/ui/CloudInteractiveViewport';

export interface InsiteTabInfo {
  id: string;
  index: number;
  title: string;
  url: string;
  profileKey?: string;
  profileName?: string;
  partition?: string;
  boxId?: string;
  boxLabel?: string;
  platform?: string;
  groupName?: string;
  statusMessage?: string;
  isLoading: boolean;
  status: string;
}

export interface InsiteSocialAutofillPayload {
  boxId?: string;
  boxLabel?: string;
  profileKey?: string;
  profileName?: string;
  batchItemId?: string;
  dispatchId?: string;
  platform?: 'auto' | 'meta' | 'tiktok' | 'facebook_group' | 'marketplace';
  title?: string;
  description?: string;
  hashtags?: string[];
  imageUrls?: string[];
  batchSize?: number;
  fillMode?: 'auto' | 'manual';
  autoPublish?: boolean;
  targetUrl?: string;
  managedByCaller?: boolean;
  batchIndex?: number;
  batchTotal?: number;
  queueMode?: 'enqueue' | 'replace';
  keepOpenOnPublish?: boolean;
  cookies?: any[];
  marketplacePayload?: {
    listingType: 'Rent' | 'For Sale';
    propertyType: 'Apartment' | 'House' | 'Townhouse';
    bedrooms: string;
    bathrooms: string;
    price: string;
    location: string;
    description: string;
    sqm: string;
    imageUrls: string[];
    autoNext: boolean;
    autoPublish: boolean;
    safeMode?: boolean;
    safetyPace?: 'safe' | 'slow';
  };
}

export interface InsiteMultiTabSessionState {
  profileKey: string;
  profileName: string;
  groupName?: string;
  boxId?: string;
  boxLabel?: string;
  managedByCaller?: boolean;
  tabUrls: string[];
  workerCount?: number;
  minimized?: boolean;
  forceExpand?: boolean;
  socialAutofill?: InsiteSocialAutofillPayload | null;
  socialAutofillByBox?: Record<string, InsiteSocialAutofillPayload>;
  updateNonce?: number;
}

const visibleInsiteOverlayIds = new Set<symbol>();

interface InsiteMultiTabOverlayProps {
  session: InsiteMultiTabSessionState;
  isDark: boolean;
  formatId?: string;
  isCanvasVisible?: boolean;
  statusMessage?: string;
  socialQueueByBox?: Record<string, { items: InsiteSocialAutofillPayload[]; activeIndex: number }>;
  onAdvanceSocialQueue?: (boxKey: string) => void;
  onMinimizedChange?: (minimized: boolean) => void;
  onClose: () => void;
}

export const InsiteMultiTabOverlay: React.FC<InsiteMultiTabOverlayProps> = ({
  session,
  isDark,
  formatId = '',
  isCanvasVisible = true,
  statusMessage = '',
  socialQueueByBox,
  onAdvanceSocialQueue,
  onMinimizedChange,
  onClose,
}) => {
  const getInitialBounds = () => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 820;
    if (vw < 768) {
      const sa = getSafeAreaInsets();
      const topY = Math.max(10, sa.top + 6);
      const bottomPad = Math.max(10, sa.bottom + 6);
      const w = Math.max(300, vw - 16);
      // Clean portrait height showing full vertical page cleanly while leaving canvas nodes visible below
      const fittedH = Math.max(460, Math.round(vh * 0.68));
      return {
        x: 8,
        y: topY,
        width: w,
        height: Math.min(fittedH, Math.max(360, vh - topY - bottomPad)),
      };
    }
    const width = Math.min(1160, Math.max(580, vw - 110));
    const height = Math.min(760, Math.max(420, vh - 110));
    return {
      x: Math.max(32, Math.round((vw - width) / 2)),
      y: Math.max(32, Math.round((vh - height) / 2)),
      width,
      height,
    };
  };

  const isMobileView = typeof window !== 'undefined' && window.innerWidth < 768;

  const initialBounds = getInitialBounds();
  const [pos, setPos] = useState({ x: initialBounds.x, y: initialBounds.y });
  const [size, setSize] = useState({ width: initialBounds.width, height: initialBounds.height });
  const [isMaximized, setIsMaximized] = useState(false);
  const [isMinimized, setIsMinimized] = useState(Boolean(session.minimized));
  const isMinimizedRef = useRef<boolean>(Boolean(session.minimized));
  isMinimizedRef.current = isMinimized;
  const savedBoundsRef = useRef(initialBounds);

  const [tabs, setTabs] = useState<InsiteTabInfo[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState<string>(session.tabUrls?.[0] || 'https://chatgpt.com/');
  const [notice, setNotice] = useState<string>('');
  const [syncBanner, setSyncBanner] = useState<string>('');
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isUrlFocused, setIsUrlFocused] = useState<boolean>(false);
  const [showFallbackMenu, setShowFallbackMenu] = useState<boolean>(false);
  const [socialFillBusyByBox, setSocialFillBusyByBox] = useState<Record<string, boolean>>({});
  const [socialBatchCursorByBox, setSocialBatchCursorByBox] = useState<Record<string, number>>({});
  const [marketplaceStageByBox, setMarketplaceStageByBox] = useState<Record<string, 'idle' | 'filled' | 'ready_publish' | 'published' | 'error'>>({});
  const [isMinHovered, setIsMinHovered] = useState(false);
  const [isCollapsingToMin, setIsCollapsingToMin] = useState(false);
  const [openAnimKey, setOpenAnimKey] = useState(0);
  const revealTimerRef = useRef<any>(null);
  const collapseTimerRef = useRef<any>(null);
  const isOpeningTransitionRef = useRef(false);
  const settingsBtnRef = useRef<HTMLButtonElement | null>(null);
  const urlFocusedRef = useRef(false);
  const mountedRef = useRef(true);
  const overlayInstanceIdRef = useRef<symbol>(Symbol('insite-overlay'));
  const isCanvasVisibleRef = useRef<boolean>(isCanvasVisible);
  isCanvasVisibleRef.current = isCanvasVisible;
  const lastSentVisRef = useRef<boolean | null>(null);
  const lastSentBoundsKeyRef = useRef<string>('');

  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  const hasNative = Boolean(bridge?.insiteTabsOpen);
  const canvasesDrawerOpen = useCanvasesDrawerOpen();
  const activeTabForChrome = tabs.find((t) => t.id === activeTabId) || tabs[0] || null;
  const hasMobileActionBar = Boolean(
    isMobileView &&
      (activeTabForChrome?.statusMessage ||
        statusMessage ||
        notice ||
        session.socialAutofill ||
        (activeTabForChrome?.boxId && session.socialAutofillByBox?.[activeTabForChrome.boxId]))
  );
  const row1Height = isMobileView ? 42 : 40;
  const row2Height = 44;
  const row3Height = hasMobileActionBar ? 38 : 0;
  const bannerHeight = syncBanner ? 36 : 0;
  const bottomGripHeight = isMaximized ? 1 : isMobileView ? 18 : 14;
  const topChromeHeight = 1 + row1Height + row2Height + row3Height + bannerHeight;

  const getNativeBounds = (p: { x: number; y: number }, s: { width: number; height: number }) => ({
    x: Math.round(p.x + 1),
    y: Math.round(p.y + topChromeHeight),
    width: Math.max(240, Math.round(s.width - 2)),
    height: Math.max(180, Math.round(s.height - topChromeHeight - bottomGripHeight)),
  });

  const getClippedNativeLayout = (p: { x: number; y: number }, s: { width: number; height: number }, drawerOpen = canvasesDrawerOpen) =>
    clipNativeBoundsAroundCanvasesDrawer(getNativeBounds(p, s), drawerOpen, 240);

  const applyScopedState = (state: any) => {
    if (!state) return;
    const rawTabs: InsiteTabInfo[] = Array.isArray(state?.tabs) ? state.tabs : [];
    const hasTaggedTabs = rawTabs.some((t: any) => Boolean(t?.canvasId));
    const scopedTabs =
      formatId && hasTaggedTabs
        ? rawTabs.filter((t: any) => String(t?.canvasId || '') === String(formatId))
        : rawTabs;
    if (Array.isArray(state?.tabs)) setTabs(scopedTabs);
    const preferredTabId =
      (formatId && state?.activeTabIdByCanvas?.[formatId]) ||
      state?.activeTabId;
    const resolvedActive =
      scopedTabs.find((t) => t.id === preferredTabId)?.id ||
      scopedTabs[0]?.id ||
      null;
    if (state?.activeTabId !== undefined) setActiveTabId(resolvedActive);
    const act = scopedTabs.find((t: InsiteTabInfo) => t.id === resolvedActive) || null;
    if (act?.url && !urlFocusedRef.current) {
      setUrlInput(act.url);
    }
  };

  // Listen to live multi-tab state events from Electron main process
  useEffect(() => {
    if (!hasNative || !bridge?.onInsiteTabsStateChanged) return;
    const unsub = bridge.onInsiteTabsStateChanged(applyScopedState);
    bridge.insiteTabsGetState?.().then?.((state: any) => {
      if (mountedRef.current && state) applyScopedState(state);
    }).catch?.(() => {});
    return () => {
      unsub?.();
    };
  }, [hasNative, formatId]);

  // Open/attach tabs pool whenever session params change (never closes sibling profiles/boxes)
  useEffect(() => {
    const nextMin = session.forceExpand
      ? false
      : session.minimized !== undefined
        ? Boolean(session.minimized)
        : isMinimizedRef.current;
    isMinimizedRef.current = nextMin;
    setIsMinimized(nextMin);
    if (!hasNative) return;
    let cancelled = false;
    (async () => {
      try {
        if (!session.managedByCaller && !session.socialAutofill?.managedByCaller) {
          const sa = session.socialAutofill;
          await bridge.insiteTabsOpen({
            profileKey: session.profileKey,
            profileName: session.profileName,
            groupName: session.groupName || '',
            boxId: sa?.boxId || session.boxId || '',
            boxLabel: sa?.boxLabel || session.boxLabel || '',
            canvasId: formatId || '',
            platform: sa?.platform || '',
            tabUrls: session.tabUrls,
            workerCount: session.workerCount || session.tabUrls.length || 1,
            preserveExistingTabs: Boolean(
              session.groupName === 'social-autofill' ||
                session.boxId ||
                Object.keys(session.socialAutofillByBox || {}).length > 0
            ),
            bounds: getClippedNativeLayout(pos, size).bounds,
            visible: isCanvasVisibleRef.current
              ? (!nextMin && !getClippedNativeLayout(pos, size).hiddenByDrawer)
              : visibleInsiteOverlayIds.size > 0,
          });
        }
        if (!cancelled && mountedRef.current) {
          const state = await bridge?.insiteTabsGetState?.().catch?.(() => null);
          if (!cancelled && mountedRef.current && state) {
            applyScopedState(state);
          }
          if (isCanvasVisibleRef.current) {
            const clippedLayout = getClippedNativeLayout(pos, size);
            const curMin = isMinimizedRef.current;
            const nextVis = !curMin && !clippedLayout.hiddenByDrawer;
            if (lastSentVisRef.current !== nextVis) {
              lastSentVisRef.current = nextVis;
              await bridge?.insiteTabsSetVisible?.({
                visible: nextVis,
                minimized: curMin,
                ...(formatId ? { canvasId: formatId } : {}),
              }).catch?.(() => {});
            }
            if (nextVis) {
              const b = clippedLayout.bounds;
              const bKey = `${b.x},${b.y},${b.width},${b.height}`;
              if (lastSentBoundsKeyRef.current !== bKey) {
                lastSentBoundsKeyRef.current = bKey;
                await bridge?.insiteTabsSetBounds?.({ ...b, ...(formatId ? { canvasId: formatId } : {}) }).catch?.(() => {});
              }
            }
          }
        }
      } catch (e: any) {
        if (!cancelled) setNotice(e?.message || 'Could not open Insite browser tabs');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, hasNative]);

  // Keep Fill pill & batch cursor synced with live parallel social_autofill progress events per box
  useEffect(() => {
    if (!hasNative || !bridge?.onInsiteTabsProgress) return;
    const unsub = bridge.onInsiteTabsProgress((p: any) => {
      if (!mountedRef.current || p?.kind !== 'social_autofill') return;
      const key = String(p?.boxId || p?.tabId || '_default');
      if (p?.marketplaceStage) {
        setMarketplaceStageByBox((prev) => ({ ...prev, [key]: p.marketplaceStage }));
      }
      if (p?.step === 'uploading_media' || p?.step === 'filling' || p?.step === 'filling_text' || p?.step === 'publishing') {
        setSocialFillBusyByBox((prev) => ({ ...prev, [key]: true }));
        if (typeof p.current === 'number' && p.current > 0) {
          setSocialBatchCursorByBox((prev) => ({ ...prev, [key]: p.current }));
        }
        if (p?.message) setNotice(String(p.message));
      } else if (p?.step === 'filled' || p?.step === 'published' || p?.step === 'ready') {
        setSocialFillBusyByBox((prev) => ({ ...prev, [key]: false }));
        if (typeof p.attachedCount === 'number' && p.attachedCount > 0) {
          setSocialBatchCursorByBox((prev) => ({ ...prev, [key]: Math.max(prev[key] || 0, p.attachedCount) }));
        }
        if (p?.message) setNotice(String(p.message));
      } else if (p?.step === 'error') {
        setSocialFillBusyByBox((prev) => ({ ...prev, [key]: false }));
        if (p?.message) setNotice(String(p.message));
      }
    });
    return () => {
      unsub?.();
    };
  }, [hasNative]);

  // Keep native WebContentsView bounds & visibility synced with overlay state & canvas visibility
  // When switching away (isCanvasVisible === false), hide the native view visually without closing background tabs
  const unmountHideTimerRef = useRef<any>(null);
  useEffect(() => {
    mountedRef.current = true;
    const instanceId = overlayInstanceIdRef.current;
    if (unmountHideTimerRef.current) {
      clearTimeout(unmountHideTimerRef.current);
      unmountHideTimerRef.current = null;
    }

    if (!isCanvasVisible) {
      visibleInsiteOverlayIds.delete(instanceId);
      lastSentVisRef.current = null;
      lastSentBoundsKeyRef.current = '';
      if (hasNative) {
        unmountHideTimerRef.current = setTimeout(() => {
          if (visibleInsiteOverlayIds.size === 0) {
            bridge?.insiteTabsSetVisible?.(false, formatId || undefined).catch?.(() => {});
          }
        }, 16);
      }
      return () => {
        if (unmountHideTimerRef.current) {
          clearTimeout(unmountHideTimerRef.current);
          unmountHideTimerRef.current = null;
        }
      };
    }

    visibleInsiteOverlayIds.add(instanceId);
    if (!hasNative) return;
    const clippedLayout = getClippedNativeLayout(pos, size, canvasesDrawerOpen);
    const nextVis = !isMinimized && !clippedLayout.hiddenByDrawer;
    if (nextVis) {
      const b = clippedLayout.bounds;
      const bKey = `${b.x},${b.y},${b.width},${b.height}`;
      if (lastSentBoundsKeyRef.current !== bKey) {
        lastSentBoundsKeyRef.current = bKey;
        bridge.insiteTabsSetBounds?.({ ...b, ...(formatId ? { canvasId: formatId } : {}) }).catch?.(() => {});
      }
    }
    if (nextVis && isOpeningTransitionRef.current) return;
    if (lastSentVisRef.current !== nextVis) {
      lastSentVisRef.current = nextVis;
      bridge.insiteTabsSetVisible?.({
        visible: nextVis,
        minimized: isMinimized,
        ...(formatId ? { canvasId: formatId } : {}),
      }).catch?.(() => {});
    }
  }, [pos.x, pos.y, size.width, size.height, isMinimized, hasNative, topChromeHeight, bottomGripHeight, canvasesDrawerOpen, isCanvasVisible]);

  // Hide native view on unmount only if no sibling canvas overlay is visible
  useEffect(() => {
    mountedRef.current = true;
    const instanceId = overlayInstanceIdRef.current;
    return () => {
      mountedRef.current = false;
      visibleInsiteOverlayIds.delete(instanceId);
      lastSentVisRef.current = null;
      lastSentBoundsKeyRef.current = '';
      unmountHideTimerRef.current = setTimeout(() => {
        if (!mountedRef.current && visibleInsiteOverlayIds.size === 0) {
          bridge?.insiteTabsSetVisible?.(false, formatId || undefined).catch?.(() => {});
        }
      }, 60);
    };
  }, []);

  const handleCloseAll = async () => {
    await bridge?.insiteTabsCloseAll?.(formatId ? { canvasId: formatId } : undefined).catch?.(() => {});
    onClose();
  };

  const handleDragStart = (e: React.MouseEvent) => {
    if (isMaximized) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...pos };
    const onMove = (ev: MouseEvent) => {
      setPos({
        x: Math.max(8, Math.min(window.innerWidth - 260, orig.x + (ev.clientX - startX))),
        y: Math.max(8, Math.min(window.innerHeight - 140, orig.y + (ev.clientY - startY))),
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleTouchDragStart = (e: React.TouchEvent) => {
    if (isMaximized || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const startX = touch.clientX;
    const startY = touch.clientY;
    const orig = { ...pos };
    const sa = getSafeAreaInsets();
    const minY = Math.max(8, sa.top + 4);
    const onMove = (ev: TouchEvent) => {
      if (ev.touches.length !== 1) return;
      const t = ev.touches[0];
      setPos({
        x: Math.max(4, Math.min(window.innerWidth - 220, orig.x + (t.clientX - startX))),
        y: Math.max(minY, Math.min(window.innerHeight - 140, orig.y + (t.clientY - startY))),
      });
    };
    const onUp = () => {
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onUp);
      window.removeEventListener('touchcancel', onUp);
    };
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onUp);
    window.addEventListener('touchcancel', onUp);
  };

  const handleResizeStart = (e: React.MouseEvent) => {
    if (isMaximized) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...size };
    const minW = isMobileView ? 280 : 520;
    const minH = isMobileView ? 280 : 340;
    const onMove = (ev: MouseEvent) => {
      setSize({
        width: Math.max(minW, Math.min(window.innerWidth - pos.x - 12, orig.width + (ev.clientX - startX))),
        height: Math.max(minH, Math.min(window.innerHeight - pos.y - 12, orig.height + (ev.clientY - startY))),
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleTouchResizeStart = (e: React.TouchEvent) => {
    if (isMaximized || e.touches.length !== 1) return;
    e.stopPropagation();
    const touch = e.touches[0];
    const startX = touch.clientX;
    const startY = touch.clientY;
    const orig = { ...size };
    const sa = getSafeAreaInsets();
    const bottomPad = Math.max(8, sa.bottom + 4);
    const onMove = (ev: TouchEvent) => {
      if (ev.touches.length !== 1) return;
      const t = ev.touches[0];
      setSize({
        width: Math.max(280, Math.min(window.innerWidth - pos.x - 6, orig.width + (t.clientX - startX))),
        height: Math.max(280, Math.min(window.innerHeight - pos.y - bottomPad, orig.height + (t.clientY - startY))),
      });
    };
    const onUp = () => {
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onUp);
      window.removeEventListener('touchcancel', onUp);
    };
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onUp);
    window.addEventListener('touchcancel', onUp);
  };

  const handleToggleMaximize = () => {
    if (isMaximized) {
      setPos({ x: savedBoundsRef.current.x, y: savedBoundsRef.current.y });
      setSize({ width: savedBoundsRef.current.width, height: savedBoundsRef.current.height });
      setIsMaximized(false);
    } else {
      savedBoundsRef.current = { ...pos, ...size };
      if (window.innerWidth < 768) {
        const sa = getSafeAreaInsets();
        const topY = Math.max(4, sa.top + 4);
        const bottomPad = Math.max(4, sa.bottom + 4);
        setPos({ x: 4, y: topY });
        setSize({
          width: Math.max(300, window.innerWidth - 8),
          height: Math.max(340, window.innerHeight - topY - bottomPad),
        });
      } else {
        setPos({ x: 16, y: 16 });
        setSize({
          width: Math.max(640, window.innerWidth - 32),
          height: Math.max(460, window.innerHeight - 32),
        });
      }
      setIsMaximized(true);
    }
  };

  const bgFrame = isDark ? '#1C1C1E' : '#FFFFFF';
  const bgStrip = isDark ? '#151517' : '#F2F2F7';
  const bgInput = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.05)';
  const bgElevated = isDark ? '#2C2C2E' : '#FFFFFF';
  const borderCol = isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)';
  const borderHairline = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.06)';
  const textPrimary = isDark ? '#F5F5F7' : '#1D1D1F';
  const textMuted = isDark ? '#8E8E93' : '#6E6E73';
  const hoverBg = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)';
  const appleBlue = isDark ? '#0A84FF' : '#007AFF';
  const appleGreen = isDark ? '#30D158' : '#34C759';
  const appleRed = isDark ? '#FF453A' : '#FF3B30';
  const appleFont = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, sans-serif';

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0] || null;
  const activeProfileKey = activeTab?.profileKey || session.profileKey;
  const activeProfileName = activeTab?.profileName || activeTab?.profileKey || session.profileName || session.profileKey;
  const activeSocialAutofill =
    (activeTab?.boxId && session.socialAutofillByBox?.[activeTab.boxId]) ||
    (activeProfileKey &&
      Object.values(session.socialAutofillByBox || {}).find(
        (s) => s.profileKey === activeProfileKey && (!activeTab?.platform || s.platform === activeTab.platform || s.platform === 'auto')
      )) ||
    session.socialAutofill ||
    null;
  const activeBoxKey = String(activeSocialAutofill?.boxId || activeTab?.boxId || activeTab?.id || '_default');
  const activeQueueEntry =
    socialQueueByBox?.[activeBoxKey] ||
    (activeTab?.boxId ? socialQueueByBox?.[activeTab.boxId] : undefined) ||
    (activeSocialAutofill?.boxId ? socialQueueByBox?.[activeSocialAutofill.boxId] : undefined) ||
    null;
  const queueBoxKey =
    (socialQueueByBox?.[activeBoxKey] && activeBoxKey) ||
    (activeTab?.boxId && socialQueueByBox?.[activeTab.boxId] && activeTab.boxId) ||
    (activeSocialAutofill?.boxId && socialQueueByBox?.[activeSocialAutofill.boxId] && activeSocialAutofill.boxId) ||
    activeBoxKey;
  const queueItems = activeQueueEntry?.items || (activeSocialAutofill ? [activeSocialAutofill] : []);
  const queueActiveIndex = activeQueueEntry ? activeQueueEntry.activeIndex : 0;
  const hasNextQueueItem = Boolean(activeQueueEntry && queueActiveIndex + 1 < queueItems.length);
  const totalQueueCount = Math.max(queueItems.length, Number(activeSocialAutofill?.batchTotal || 0) || 0);
  const socialFillBusy = Boolean(socialFillBusyByBox[activeBoxKey]);
  const socialBatchCursor = Number(socialBatchCursorByBox[activeBoxKey] || 0);
  const marketplaceStage = marketplaceStageByBox[activeBoxKey] || 'idle';
  const activeDispatchKey = String(activeSocialAutofill?.dispatchId || activeSocialAutofill?.batchItemId || '');
  useEffect(() => {
    if (!activeDispatchKey) return;
    setSocialBatchCursorByBox((prev) => (prev[activeBoxKey] ? { ...prev, [activeBoxKey]: 0 } : prev));
    setMarketplaceStageByBox((prev) =>
      prev[activeBoxKey] && prev[activeBoxKey] !== 'idle' ? { ...prev, [activeBoxKey]: 'idle' } : prev
    );
  }, [activeBoxKey, activeDispatchKey]);
  const isMarketplaceTab = Boolean(
    activeTab?.platform === 'marketplace' ||
      activeSocialAutofill?.platform === 'marketplace' ||
      (activeSocialAutofill?.marketplacePayload && (urlInput || '').toLowerCase().includes('/marketplace'))
  );

  const uniqueProfileNames = Array.from(new Set(tabs.map((t) => t.profileName || t.profileKey).filter(Boolean)));
  const runningTabCount = tabs.filter((t) => t.status === 'running' || t.isLoading).length;
  const doneTabCount = tabs.filter((t) => t.status === 'done').length;

  const handleSyncCookies = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setNotice(bridge?.isCloudBridge ? 'Syncing server cookies...' : 'Opening Chrome & syncing...');
    try {
      const currentUrl =
        activeTab?.url ||
        urlInput ||
        session.tabUrls?.[0] ||
        'https://chatgpt.com/';
      const res = await bridge?.insiteTabsSyncCookies?.({
        profileKey: activeProfileKey,
        profileName: activeProfileName,
        targetUrl: currentUrl,
      });
      if (res?.ok) {
        setSyncBanner('');
        setNotice(`Synced ${res.count ?? 0} cookies ✓`);
        setTimeout(() => setNotice(''), 3000);
      } else if (res?.extensionMissing && !bridge?.isCloudBridge) {
        setNotice('Extension needed in Chrome');
        setSyncBanner(
          res?.error ||
            'Extension missing in this Chrome profile. Path copied — in Chrome open chrome://extensions → Developer mode → Load unpacked → Cmd+V → Retry Sync.'
        );
        setTimeout(() => setNotice(''), 4500);
      } else {
        setNotice('Sync failed');
        setSyncBanner(res?.error || 'Log in inside Chrome window, then click Retry Sync');
        setTimeout(() => setNotice(''), 4500);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const [showClearSessionConfirm, setShowClearSessionConfirm] = useState(false);

  const handleClearSession = () => {
    setShowClearSessionConfirm(true);
  };

  const handleConfirmClearSession = async () => {
    setShowClearSessionConfirm(false);
    await bridge?.insiteTabsClearSession?.(activeProfileKey);
    setNotice('Session cleared');
    setTimeout(() => setNotice(''), 3000);
  };

  const handleOpenSettingsMenu = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (bridge?.isElectron && bridge?.insiteTabsShowSettingsMenu) {
      const rect = e.currentTarget.getBoundingClientRect();
      const res = await bridge.insiteTabsShowSettingsMenu({
        x: Math.round(rect.right - 190),
        y: Math.round(rect.bottom + 6),
        profileName: activeProfileName,
        isSyncing,
      });
      if (res?.action === 'sync') handleSyncCookies();
      else if (res?.action === 'logout') handleClearSession();
    } else {
      setShowFallbackMenu((prev) => !prev);
    }
  };

  const handleSetMinimized = (nextMin: boolean) => {
    if (revealTimerRef.current) {
      clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    if (collapseTimerRef.current) {
      clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }

    if (nextMin) {
      isOpeningTransitionRef.current = false;
      isMinimizedRef.current = true;
      onMinimizedChange?.(true);
      if (hasNative) {
        lastSentVisRef.current = false;
        bridge.insiteTabsSetVisible?.({
          visible: false,
          minimized: true,
          ...(formatId ? { canvasId: formatId } : {}),
        }).catch?.(() => {});
      }
      setIsCollapsingToMin(true);
      collapseTimerRef.current = setTimeout(() => {
        collapseTimerRef.current = null;
        if (!mountedRef.current) return;
        setIsCollapsingToMin(false);
        setIsMinimized(true);
      }, 145);
      return;
    }

    setIsCollapsingToMin(false);
    isOpeningTransitionRef.current = true;
    isMinimizedRef.current = false;
    setOpenAnimKey((k) => k + 1);
    setIsMinimized(false);
    onMinimizedChange?.(false);

    if (hasNative) {
      const clippedLayout = getClippedNativeLayout(pos, size, canvasesDrawerOpen);
      const b = clippedLayout.bounds;
      const bKey = `${b.x},${b.y},${b.width},${b.height}`;
      lastSentBoundsKeyRef.current = bKey;
      bridge.insiteTabsSetBounds?.({ ...b, ...(formatId ? { canvasId: formatId } : {}) }).catch?.(() => {});

      const shouldShow = isCanvasVisibleRef.current && !clippedLayout.hiddenByDrawer;
      revealTimerRef.current = setTimeout(() => {
        revealTimerRef.current = null;
        isOpeningTransitionRef.current = false;
        if (!mountedRef.current || isMinimizedRef.current) return;
        lastSentVisRef.current = shouldShow;
        bridge.insiteTabsSetVisible?.({
          visible: shouldShow,
          minimized: false,
          ...(formatId ? { canvasId: formatId } : {}),
        }).catch?.(() => {});
      }, 190);
    } else {
      isOpeningTransitionRef.current = false;
    }
  };

  useEffect(() => {
    return () => {
      if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
      if (collapseTimerRef.current) clearTimeout(collapseTimerRef.current);
    };
  }, []);

  if (isMinimized) {
    const anyTabActive = runningTabCount > 0;
    const totalCount = Math.max(1, tabs.length);
    const activeStatusText = activeTab?.statusMessage || statusMessage || notice || `${totalCount} ${totalCount === 1 ? 'tab' : 'tabs'} ready`;
    const statusTooltip = anyTabActive
      ? `${activeProfileName} · ${runningTabCount} working (${totalCount} ${totalCount === 1 ? 'tab' : 'tabs'}) — ${activeStatusText}`
      : `${activeProfileName} · ${totalCount} ${totalCount === 1 ? 'tab' : 'tabs'} — Click to open browser`;
    const badgeBg = anyTabActive ? appleBlue : doneTabCount > 0 ? appleGreen : isDark ? '#48484A' : '#8E8E93';

    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.72 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => setIsMinHovered(true)}
        onMouseLeave={() => setIsMinHovered(false)}
        style={{
          position: 'fixed',
          left: isMobileView ? '14px' : (canvasesDrawerOpen ? '276px' : '18px'),
          bottom: isMobileView ? 'calc(18px + env(safe-area-inset-bottom, 0px))' : '50px',
          zIndex: 9999,
          display: isCanvasVisible ? 'inline-flex' : 'none',
          alignItems: 'center',
          justifyContent: 'center',
          userSelect: 'none',
          fontFamily: appleFont,
          transition: 'left 0.18s ease',
        }}
      >
        <button
          type="button"
          onClick={() => handleSetMinimized(false)}
          title={statusTooltip}
          style={{
            position: 'relative',
            width: '44px',
            height: '44px',
            borderRadius: '50%',
            border: `1px solid ${
              anyTabActive
                ? 'rgba(10, 132, 255, 0.45)'
                : isDark
                  ? 'rgba(255, 255, 255, 0.16)'
                  : 'rgba(0, 0, 0, 0.1)'
            }`,
            backgroundColor: isDark ? 'rgba(28, 28, 30, 0.88)' : 'rgba(255, 255, 255, 0.9)',
            boxShadow: isDark
              ? '0 12px 30px rgba(0, 0, 0, 0.55), 0 0 0 0.5px rgba(255,255,255,0.06) inset'
              : '0 10px 24px rgba(0, 0, 0, 0.14)',
            backdropFilter: 'blur(20px) saturate(180%)',
            WebkitBackdropFilter: 'blur(20px) saturate(180%)',
            color: textPrimary,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            padding: 0,
            transform: isMinHovered ? 'scale(1.06)' : 'scale(1)',
            transition: 'transform 0.16s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.16s ease, background-color 0.16s ease',
          }}
        >
          <FiGlobe size={18} style={{ color: anyTabActive ? appleBlue : textPrimary }} />

          <span
            style={{
              position: 'absolute',
              top: '-4px',
              right: '-4px',
              minWidth: '19px',
              height: '19px',
              padding: totalCount >= 10 ? '0 5px' : '0',
              borderRadius: '999px',
              backgroundColor: badgeBg,
              border: `1.5px solid ${isDark ? '#1C1C1E' : '#FFFFFF'}`,
              color: '#FFFFFF',
              fontSize: '0.6875rem',
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1,
              letterSpacing: '-0.01em',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxSizing: 'border-box',
              boxShadow: '0 2px 6px rgba(0, 0, 0, 0.3)',
            }}
          >
            {totalCount}
          </span>
        </button>

        {isMinHovered && (
          <button
            type="button"
            onClick={handleCloseAll}
            title="Close Insite Browser"
            style={{
              position: 'absolute',
              top: '-4px',
              left: '-4px',
              width: '18px',
              height: '18px',
              borderRadius: '50%',
              border: `1px solid ${isDark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(0, 0, 0, 0.1)'}`,
              backgroundColor: bgElevated,
              color: textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
              boxShadow: '0 2px 6px rgba(0, 0, 0, 0.25)',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = appleRed;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = textMuted;
            }}
          >
            <FiX size={10} />
          </button>
        )}
      </motion.div>
    );
  }

  return (
    <motion.div
      key={`insite-shell-${openAnimKey}`}
      initial={openAnimKey > 0 ? { opacity: 0, scale: 0.9, x: -36, y: 40 } : false}
      animate={
        isCollapsingToMin
          ? { opacity: 0, scale: 0.88, x: -36, y: 40 }
          : { opacity: 1, scale: 1, x: 0, y: 0 }
      }
      transition={{ duration: isCollapsingToMin ? 0.14 : 0.21, ease: [0.16, 1, 0.3, 1] }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${size.width}px`,
        height: `${size.height}px`,
        zIndex: 9999,
        borderRadius: isMaximized ? '12px' : '16px',
        backgroundColor: bgFrame,
        border: `1px solid ${borderCol}`,
        boxShadow: isDark
          ? '0 28px 72px rgba(0, 0, 0, 0.68), 0 0 0 0.5px rgba(255, 255, 255, 0.06) inset'
          : '0 24px 60px rgba(0, 0, 0, 0.18)',
        overflow: 'hidden',
        display: isCanvasVisible ? 'flex' : 'none',
        flexDirection: 'column',
        transformOrigin: 'bottom left',
        fontFamily: appleFont,
        pointerEvents: isCollapsingToMin ? 'none' : 'auto',
      }}
    >
      {/* Row 1: macOS Unified Floating Tab Strip */}
      <div
        onMouseDown={handleDragStart}
        onTouchStart={handleTouchDragStart}
        style={{
          height: `${row1Height}px`,
          backgroundColor: bgStrip,
          borderBottom: `1px solid ${borderHairline}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 10px',
          gap: '8px',
          cursor: isMaximized ? 'default' : 'grab',
          userSelect: 'none',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1, overflowX: 'auto', height: '100%' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              height: '26px',
              padding: '0 10px',
              borderRadius: '999px',
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.045)',
              border: `1px solid ${borderHairline}`,
              color: textPrimary,
              fontSize: '11.5px',
              fontWeight: 600,
              letterSpacing: '-0.01em',
              flexShrink: 0,
            }}
            title={uniqueProfileNames.join(', ')}
          >
            <FiGlobe size={11.5} style={{ color: runningTabCount > 0 ? appleBlue : appleGreen }} />
            <span>
              {uniqueProfileNames.length > 1
                ? `${uniqueProfileNames.length} Profiles`
                : activeProfileName}
            </span>
          </span>

          {tabs.map((tab) => {
            const active = tab.id === activeTabId;
            const tabProfile = tab.profileName || tab.profileKey;
            const tabLabel = tab.boxLabel
              ? (tabProfile ? `${tabProfile} · ${tab.boxLabel}` : tab.boxLabel)
              : (uniqueProfileNames.length > 1 && tabProfile
                  ? `${tabProfile} · ${tab.title || `Tab ${tab.index}`}`
                  : (tab.title || `Tab ${tab.index}`));
            return (
              <div
                key={tab.id}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => bridge?.insiteTabsSwitch?.(tab.id)}
                title={`${tabProfile ? `${tabProfile} · ` : ''}${tab.boxLabel || tab.title}\n${tab.statusMessage || tab.url}`}
                style={{
                  height: '28px',
                  maxWidth: '228px',
                  minWidth: '112px',
                  padding: '0 6px 0 10px',
                  borderRadius: '8px',
                  backgroundColor: active ? bgElevated : 'transparent',
                  border: active ? `1px solid ${borderCol}` : '1px solid transparent',
                  boxShadow: active
                    ? (isDark ? '0 1px 4px rgba(0, 0, 0, 0.28)' : '0 1px 3px rgba(0, 0, 0, 0.08)')
                    : 'none',
                  color: active ? textPrimary : textMuted,
                  fontSize: '12px',
                  fontWeight: active ? 600 : 500,
                  letterSpacing: '-0.01em',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                  flexShrink: 0,
                  transition: 'background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease',
                }}
                onMouseEnter={(e) => {
                  if (!active) e.currentTarget.style.backgroundColor = hoverBg;
                }}
                onMouseLeave={(e) => {
                  if (!active) e.currentTarget.style.backgroundColor = 'transparent';
                }}
              >
                {tab.status === 'done' ? (
                  <FiCheckCircle size={11} style={{ color: appleGreen, flexShrink: 0 }} />
                ) : tab.status === 'error' ? (
                  <FiAlertCircle size={11} style={{ color: appleRed, flexShrink: 0 }} />
                ) : (
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor:
                        tab.isLoading || tab.status === 'running'
                          ? appleBlue
                          : active
                            ? appleGreen
                            : textMuted,
                      flexShrink: 0,
                    }}
                  />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                  {tabLabel}
                </span>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      bridge?.insiteTabsCloseTab?.(tab.id);
                    }}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: textMuted,
                      width: '16px',
                      height: '16px',
                      borderRadius: '999px',
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      transition: 'background-color 0.12s ease, color 0.12s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = hoverBg;
                      e.currentTarget.style.color = textPrimary;
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'transparent';
                      e.currentTarget.style.color = textMuted;
                    }}
                  >
                    <FiX size={10} />
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => bridge?.insiteTabsNew?.({ url: 'https://chatgpt.com/', profileKey: activeProfileKey, profileName: activeProfileName, ...(formatId ? { canvasId: formatId } : {}) })}
            title={`New Tab (${activeProfileName})`}
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '7px',
              border: 'none',
              backgroundColor: 'transparent',
              color: textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
              transition: 'background-color 0.15s ease, color 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = hoverBg;
              e.currentTarget.style.color = textPrimary;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = textMuted;
            }}
          >
            <FiPlus size={13.5} />
          </button>
        </div>

        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{ display: 'flex', alignItems: 'center', gap: '3px', height: '100%', flexShrink: 0 }}
        >
          <button
            type="button"
            onClick={() => handleSetMinimized(true)}
            title="Minimize to Background"
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '7px',
              border: 'none',
              backgroundColor: 'transparent',
              color: textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, color 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = hoverBg;
              e.currentTarget.style.color = textPrimary;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = textMuted;
            }}
          >
            <FiMinus size={13} />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            title={isMaximized ? 'Restore' : 'Maximize'}
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '7px',
              border: 'none',
              backgroundColor: 'transparent',
              color: textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, color 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = hoverBg;
              e.currentTarget.style.color = textPrimary;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = textMuted;
            }}
          >
            {isMaximized ? <FiMinimize2 size={12} /> : <FiMaximize2 size={12} />}
          </button>
          <button
            type="button"
            onClick={handleCloseAll}
            title="Close Browser"
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '7px',
              border: 'none',
              backgroundColor: 'transparent',
              color: textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, color 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 69, 58, 0.18)' : 'rgba(255, 59, 48, 0.12)';
              e.currentTarget.style.color = appleRed;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = textMuted;
            }}
          >
            <FiX size={13.5} />
          </button>
        </div>
      </div>

      {/* Row 2: Apple Safari Unified Omnibox & Actions */}
      <div
        style={{
          height: `${row2Height}px`,
          backgroundColor: bgFrame,
          borderBottom: `1px solid ${borderHairline}`,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '0 10px',
          position: 'relative',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => bridge?.insiteTabsNav?.({ type: 'back' })}
            title="Back"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'transparent',
              color: textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, color 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = hoverBg;
              e.currentTarget.style.color = textPrimary;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = textMuted;
            }}
          >
            <FiArrowLeft size={13.5} />
          </button>
          <button
            type="button"
            onClick={() => bridge?.insiteTabsNav?.({ type: 'forward' })}
            title="Forward"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'transparent',
              color: textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, color 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = hoverBg;
              e.currentTarget.style.color = textPrimary;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = textMuted;
            }}
          >
            <FiArrowRight size={13.5} />
          </button>
          <button
            type="button"
            onClick={() => bridge?.insiteTabsNav?.({ type: 'reload' })}
            title="Reload Tab"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'transparent',
              color: textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, color 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = hoverBg;
              e.currentTarget.style.color = textPrimary;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = textMuted;
            }}
          >
            <FiRefreshCw size={12.5} />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            bridge?.insiteTabsNav?.({ type: 'goto', url: urlInput });
          }}
          style={{
            flex: 1,
            minWidth: 0,
            height: '30px',
            borderRadius: '9px',
            border: `1px solid ${isUrlFocused ? 'rgba(10, 132, 255, 0.55)' : borderHairline}`,
            backgroundColor: bgInput,
            display: 'flex',
            alignItems: 'center',
            gap: '7px',
            padding: '0 10px',
            transition: 'border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease',
            boxShadow: isUrlFocused ? '0 0 0 2.5px rgba(10, 132, 255, 0.18)' : 'none',
          }}
        >
          {urlInput.startsWith('https://') ? (
            <FiLock size={11} style={{ color: appleGreen, flexShrink: 0, opacity: 0.9 }} />
          ) : (
            <FiGlobe size={11} style={{ color: textMuted, flexShrink: 0 }} />
          )}
          <input
            type="text"
            value={urlInput}
            onFocus={() => {
              urlFocusedRef.current = true;
              setIsUrlFocused(true);
            }}
            onBlur={() => {
              urlFocusedRef.current = false;
              setIsUrlFocused(false);
            }}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://chatgpt.com/"
            style={{
              width: '100%',
              height: '100%',
              border: 'none',
              backgroundColor: 'transparent',
              color: textPrimary,
              fontSize: '12.5px',
              letterSpacing: '-0.005em',
              outline: 'none',
            }}
          />
        </form>

        {(activeTab?.statusMessage || statusMessage || notice) && !isMobileView && (
          <span
            title={activeTab?.statusMessage || statusMessage || notice}
            style={{
              height: '26px',
              fontSize: '11.5px',
              fontWeight: 500,
              letterSpacing: '-0.01em',
              color: isDark ? '#D1D1D6' : '#3A3A3C',
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.045)',
              border: `1px solid ${borderHairline}`,
              padding: '0 10px',
              borderRadius: '999px',
              maxWidth: '220px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <span
              style={{
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                backgroundColor:
                  activeTab?.status === 'done'
                    ? appleGreen
                    : activeTab?.status === 'error'
                      ? appleRed
                      : runningTabCount > 0
                        ? appleBlue
                        : appleGreen,
                flexShrink: 0,
              }}
            />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {activeTab?.statusMessage || statusMessage || notice}
            </span>
          </span>
        )}

        {activeSocialAutofill && !isMobileView && isMarketplaceTab && activeSocialAutofill.marketplacePayload ? (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
            <button
              type="button"
              disabled={socialFillBusy}
              onClick={async () => {
                const sa = activeSocialAutofill;
                if (!sa?.marketplacePayload) return;
                if (!bridge?.insiteTabsMarketplaceAutofill) {
                  setNotice('Quit (Cmd+Q) and reopen Desktop app to load Marketplace fill bridge.');
                  return;
                }
                const fillBoxKey = String(sa.boxId || activeTab?.boxId || activeTab?.id || '_default');
                setSocialFillBusyByBox((prev) => ({ ...prev, [fillBoxKey]: true }));
                setNotice('Running Marketplace steps...');
                try {
                  const res = await bridge.insiteTabsMarketplaceAutofill({
                    profileKey: sa.profileKey || activeProfileKey,
                    profileName: sa.profileName || activeProfileName,
                    boxId: sa.boxId || activeTab?.boxId || '',
                    boxLabel: sa.boxLabel || activeTab?.boxLabel || 'FB Marketplace',
                    ...(formatId ? { canvasId: formatId } : {}),
                    targetUrl: sa.targetUrl || urlInput,
                    cookies: sa.cookies,
                    autoFill: true,
                    fillOnly: true,
                    marketplacePayload: sa.marketplacePayload,
                  });
                  if (res?.ok) {
                    const nextStage = res.status === 'published' ? 'published' : res.status === 'ready_publish' ? 'ready_publish' : 'filled';
                    setMarketplaceStageByBox((prev) => ({ ...prev, [fillBoxKey]: nextStage }));
                    setNotice(
                      res.status === 'published'
                        ? `Published (${res.attachedCount || 0} photos) ✓`
                        : res.status === 'ready_publish'
                          ? `Ready to Publish (${res.attachedCount || 0} photos) ✓`
                          : `Filled (${res.attachedCount || 0} photos) ✓`
                    );
                  } else {
                    setMarketplaceStageByBox((prev) => ({ ...prev, [fillBoxKey]: 'error' }));
                    setNotice(res?.error || 'Marketplace fill failed');
                  }
                } catch (err: any) {
                  setMarketplaceStageByBox((prev) => ({ ...prev, [fillBoxKey]: 'error' }));
                  setNotice(err?.message || 'Marketplace fill error');
                } finally {
                  setSocialFillBusyByBox((prev) => ({ ...prev, [fillBoxKey]: false }));
                }
              }}
              title="Run or re-fill Marketplace fields in the active tab"
              style={{
                height: '28px',
                padding: '0 0.7rem',
                borderRadius: '999px',
                border: '1px solid rgba(59, 130, 246, 0.45)',
                backgroundColor: socialFillBusy ? 'rgba(59, 130, 246, 0.28)' : 'rgba(59, 130, 246, 0.16)',
                color: isDark ? '#93C5FD' : '#1D4ED8',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: socialFillBusy ? 'wait' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                flexShrink: 0,
              }}
            >
              <span>
                {socialFillBusy
                  ? 'Filling...'
                  : marketplaceStage === 'filled' || marketplaceStage === 'ready_publish'
                    ? 'Re-Fill'
                    : activeSocialAutofill?.boxLabel
                      ? `Fill · ${activeSocialAutofill.boxLabel}`
                      : 'Fill Marketplace'}
              </span>
            </button>
            <button
              type="button"
              disabled={socialFillBusy || marketplaceStage === 'published'}
              onClick={async () => {
                if (!bridge?.insiteTabsMarketplacePublish) return;
                const res = await bridge.insiteTabsMarketplacePublish({
                  boxId: activeSocialAutofill.boxId || activeTab?.boxId || '',
                  tabId: activeTab?.id || '',
                  ...(formatId ? { canvasId: formatId } : {}),
                });
                if (res?.ok) {
                  setMarketplaceStageByBox((prev) => ({ ...prev, [activeBoxKey]: 'published' }));
                  setNotice('Published listing ✓');
                } else {
                  setNotice(res?.error || 'Publish button not visible yet — click Next first');
                }
              }}
              title="Click Publish on Marketplace listing"
              style={{
                height: '28px',
                padding: '0 0.7rem',
                borderRadius: '999px',
                border: `1px solid ${marketplaceStage === 'ready_publish' || marketplaceStage === 'published' ? 'rgba(16, 185, 129, 0.5)' : borderCol}`,
                backgroundColor:
                  marketplaceStage === 'ready_publish' || marketplaceStage === 'published'
                    ? 'rgba(16, 185, 129, 0.18)'
                    : isDark
                      ? 'rgba(255, 255, 255, 0.06)'
                      : '#F1F5F9',
                color:
                  marketplaceStage === 'ready_publish' || marketplaceStage === 'published'
                    ? (isDark ? '#6EE7B7' : '#047857')
                    : textPrimary,
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: socialFillBusy || marketplaceStage === 'published' ? 'default' : 'pointer',
                opacity: marketplaceStage === 'published' ? 0.75 : 1,
                flexShrink: 0,
              }}
            >
              {marketplaceStage === 'published' ? 'Published ✓' : 'Publish'}
            </button>
          </div>
        ) : activeSocialAutofill && !isMobileView && (
          <button
            type="button"
            disabled={socialFillBusy}
            onClick={async () => {
              const sa = activeSocialAutofill;
              if (!sa || !bridge?.insiteTabsSocialAutofill) return;
              const fillProfKey = sa.profileKey || activeProfileKey;
              const fillProfName = sa.profileName || activeProfileName;
              const fillBoxKey = String(sa.boxId || activeTab?.boxId || activeTab?.id || '_default');
              const allImgs = Array.from(new Set((Array.isArray(sa.imageUrls) ? sa.imageUrls : []).filter(Boolean)));
              const batchSize = Math.max(1, Number(sa.batchSize) || 5);
              const isTikTokTarget =
                sa.platform === 'tiktok' ||
                (urlInput || '').toLowerCase().includes('tiktok.com');
              const curCursor = Number(socialBatchCursorByBox[fillBoxKey] || 0);
              const start = isTikTokTarget && curCursor > 0 && curCursor < allImgs.length
                ? curCursor
                : 0;
              const remainingImgs = isTikTokTarget ? allImgs.slice(start) : allImgs;
              setSocialFillBusyByBox((prev) => ({ ...prev, [fillBoxKey]: true }));
              setNotice(
                isTikTokTarget && remainingImgs.length > batchSize
                  ? `Uploading ${remainingImgs.length} photos in batches of ${batchSize}...`
                  : 'Filling post...'
              );
              try {
                const res = await bridge.insiteTabsSocialAutofill({
                  profileKey: fillProfKey,
                  profileName: fillProfName,
                  targetUrl: sa.targetUrl || urlInput,
                  platform: sa.platform || 'auto',
                  title: sa.title || '',
                  description: sa.description || '',
                  hashtags: sa.hashtags || [],
                  imageUrls: remainingImgs,
                  batchSize,
                  uploadMode: 'serial',
                  boxId: sa.boxId || '',
                  boxLabel: sa.boxLabel || '',
                  ...(formatId ? { canvasId: formatId } : {}),
                  batchItemId: sa.batchItemId || '',
                  dispatchId: sa.dispatchId || '',
                  autoFill: true,
                  autoPublish: Boolean(sa.autoPublish),
                  keepOpenOnPublish: Boolean(hasNextQueueItem || sa.keepOpenOnPublish),
                  reuseCurrentTab: true,
                });
                if (res?.ok) {
                  const uploadedNow = Number(res?.attachedCount || remainingImgs.length);
                  const totalDone = Math.min(allImgs.length, start + uploadedNow);
                  setSocialBatchCursorByBox((prev) => ({
                    ...prev,
                    [fillBoxKey]: totalDone >= allImgs.length ? allImgs.length : totalDone,
                  }));
                  setNotice(
                    isTikTokTarget && allImgs.length > 0
                      ? `Filled (${totalDone}/${allImgs.length} photos) ✓`
                      : 'Filled ✓'
                  );
                } else {
                  setNotice(res?.error || 'Fill failed');
                }
              } catch (err: any) {
                setNotice(err?.message || 'Fill error');
              } finally {
                setSocialFillBusyByBox((prev) => ({ ...prev, [fillBoxKey]: false }));
              }
            }}
            title="Autofill staged post into the active Internal Browser tab"
            style={{
              height: '28px',
              padding: '0 0.7rem',
              borderRadius: '999px',
              border: '1px solid rgba(59, 130, 246, 0.45)',
              backgroundColor: socialFillBusy ? 'rgba(59, 130, 246, 0.28)' : 'rgba(59, 130, 246, 0.16)',
              color: isDark ? '#93C5FD' : '#1D4ED8',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: socialFillBusy ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              flexShrink: 0,
            }}
          >
            <span>
              {(() => {
                const sa = activeSocialAutofill;
                const total = sa?.imageUrls?.length || 0;
                const isTik = sa?.platform === 'tiktok' || (urlInput || '').toLowerCase().includes('tiktok.com');
                if (socialFillBusy) {
                  return isTik && total > 0 && socialBatchCursor > 0
                    ? `Uploading (${Math.min(socialBatchCursor, total)}/${total})...`
                    : 'Filling...';
                }
                if (isTik && total > 0) {
                  if (socialBatchCursor >= total) return `Filled (${total}/${total}) ✓`;
                  if (socialBatchCursor > 0) return `Fill Remaining (${socialBatchCursor + 1}-${total}/${total})`;
                  return `Fill All (${total})`;
                }
                return sa?.boxLabel ? `Fill · ${sa.boxLabel}` : 'Fill Post';
              })()}
            </span>
          </button>
        )}

        {activeSocialAutofill && !isMobileView && onAdvanceSocialQueue && (!isMarketplaceTab || queueItems.length > 1) && (
          <button
            type="button"
            disabled={!hasNextQueueItem || socialFillBusy}
            onClick={() => onAdvanceSocialQueue(queueBoxKey)}
            title={
              hasNextQueueItem
                ? `Continue to next post (${queueActiveIndex + 2}/${totalQueueCount})`
                : totalQueueCount > 1 && queueActiveIndex + 1 < totalQueueCount
                  ? `Waiting for remaining posts (${queueItems.length}/${totalQueueCount} ready)...`
                  : totalQueueCount > 1
                    ? `All ${totalQueueCount} queued posts reached`
                    : 'No additional posts queued'
            }
            style={{
              height: '28px',
              padding: '0 0.7rem',
              borderRadius: '999px',
              border: hasNextQueueItem
                ? '1px solid rgba(16, 185, 129, 0.5)'
                : `1px solid ${borderCol}`,
              backgroundColor: hasNextQueueItem
                ? 'rgba(16, 185, 129, 0.18)'
                : isDark
                  ? 'rgba(255, 255, 255, 0.04)'
                  : '#F1F5F9',
              color: hasNextQueueItem
                ? (isDark ? '#6EE7B7' : '#047857')
                : textMuted,
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: hasNextQueueItem && !socialFillBusy ? 'pointer' : 'default',
              opacity: hasNextQueueItem ? 1 : 0.6,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              flexShrink: 0,
              whiteSpace: 'nowrap',
            }}
          >
            <span>
              {hasNextQueueItem
                ? `Next (${queueActiveIndex + 2}/${totalQueueCount})`
                : totalQueueCount > 1 && queueActiveIndex + 1 < totalQueueCount
                  ? `Wait (${queueItems.length}/${totalQueueCount})`
                  : totalQueueCount > 1
                    ? `Done (${totalQueueCount}/${totalQueueCount})`
                    : 'Next'}
            </span>
            {hasNextQueueItem && <FiArrowRight size={12} />}
          </button>
        )}

        <div style={{ position: 'relative', flexShrink: 0 }}>
          <button
            ref={settingsBtnRef}
            type="button"
            onClick={handleOpenSettingsMenu}
            title={isSyncing ? 'Syncing cookies...' : 'Browser Settings (Sync Cookies & Sign Out)'}
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: isSyncing ? 'rgba(10, 132, 255, 0.16)' : 'transparent',
              color: isSyncing ? appleBlue : textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, color 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = hoverBg;
              e.currentTarget.style.color = textPrimary;
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = isSyncing ? 'rgba(10, 132, 255, 0.16)' : 'transparent';
              e.currentTarget.style.color = isSyncing ? appleBlue : textMuted;
            }}
          >
            <FiSettings size={14} className={isSyncing ? 'animate-spin' : ''} />
          </button>

          {showFallbackMenu && (!bridge?.isElectron || !bridge?.insiteTabsShowSettingsMenu) && (
            <div
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                top: '36px',
                right: 0,
                width: '220px',
                borderRadius: '12px',
                backgroundColor: isDark ? 'rgba(44, 44, 46, 0.94)' : 'rgba(255, 255, 255, 0.96)',
                backdropFilter: 'blur(24px) saturate(180%)',
                WebkitBackdropFilter: 'blur(24px) saturate(180%)',
                border: `1px solid ${borderCol}`,
                boxShadow: isDark
                  ? '0 16px 40px rgba(0, 0, 0, 0.56)'
                  : '0 14px 34px rgba(0, 0, 0, 0.14)',
                padding: '6px',
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
                zIndex: 10000,
              }}
            >
              <div
                style={{
                  padding: '5px 10px 7px',
                  fontSize: '11px',
                  fontWeight: 600,
                  color: textMuted,
                  borderBottom: `1px solid ${borderHairline}`,
                  marginBottom: '4px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                Profile · {activeProfileName}
              </div>
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => {
                  setShowFallbackMenu(false);
                  void handleSyncCookies();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: appleBlue,
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'background-color 0.12s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = hoverBg;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = 'transparent';
                }}
              >
                <FiRefreshCw size={13} />
                <span>{isSyncing ? 'Syncing...' : 'Sync Cookies'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowFallbackMenu(false);
                  handleClearSession();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: appleRed,
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'background-color 0.12s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = hoverBg;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = 'transparent';
                }}
              >
                <FiLogOut size={13} />
                <span>Sign Out / Clear Session</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Row 3: Readable Status + Social Action Controls */}
      {isMobileView && (activeTab?.statusMessage || statusMessage || notice || activeSocialAutofill) && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            height: '38px',
            backgroundColor: bgStrip,
            borderBottom: `1px solid ${borderHairline}`,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '0 10px',
            overflowX: 'auto',
            flexShrink: 0,
          }}
        >
          {(activeTab?.statusMessage || statusMessage || notice) && (
            <span
              title={activeTab?.statusMessage || statusMessage || notice}
              style={{
                fontSize: '0.7rem',
                fontWeight: 600,
                color: isDark ? '#CBD5E1' : '#334155',
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9',
                border: `1px solid ${borderCol}`,
                padding: '0.2rem 0.55rem',
                borderRadius: '999px',
                flex: 1,
                minWidth: '90px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
              }}
            >
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  backgroundColor:
                    activeTab?.status === 'done'
                      ? '#10B981'
                      : activeTab?.status === 'error'
                        ? '#EF4444'
                        : runningTabCount > 0
                          ? '#38BDF8'
                          : '#10B981',
                  flexShrink: 0,
                }}
              />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {activeTab?.statusMessage || statusMessage || notice}
              </span>
            </span>
          )}

          {activeSocialAutofill && isMarketplaceTab && activeSocialAutofill.marketplacePayload ? (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
              <button
                type="button"
                disabled={socialFillBusy}
                onClick={async () => {
                  const sa = activeSocialAutofill;
                  if (!sa?.marketplacePayload || !bridge?.insiteTabsMarketplaceAutofill) return;
                  const fillBoxKey = String(sa.boxId || activeTab?.boxId || activeTab?.id || '_default');
                  setSocialFillBusyByBox((prev) => ({ ...prev, [fillBoxKey]: true }));
                  setNotice('Running Marketplace steps...');
                  try {
                    const res = await bridge.insiteTabsMarketplaceAutofill({
                      profileKey: sa.profileKey || activeProfileKey,
                      profileName: sa.profileName || activeProfileName,
                      boxId: sa.boxId || activeTab?.boxId || '',
                      boxLabel: sa.boxLabel || activeTab?.boxLabel || 'FB Marketplace',
                      ...(formatId ? { canvasId: formatId } : {}),
                      targetUrl: sa.targetUrl || urlInput,
                      cookies: sa.cookies,
                      autoFill: true,
                      fillOnly: true,
                      marketplacePayload: sa.marketplacePayload,
                    });
                    if (res?.ok) {
                      const nextStage = res.status === 'published' ? 'published' : res.status === 'ready_publish' ? 'ready_publish' : 'filled';
                      setMarketplaceStageByBox((prev) => ({ ...prev, [fillBoxKey]: nextStage }));
                      setNotice(
                        res.status === 'published'
                          ? `Published (${res.attachedCount || 0} photos) ✓`
                          : `Filled (${res.attachedCount || 0} photos) ✓`
                      );
                    } else {
                      setMarketplaceStageByBox((prev) => ({ ...prev, [fillBoxKey]: 'error' }));
                      setNotice(res?.error || 'Marketplace fill failed');
                    }
                  } finally {
                    setSocialFillBusyByBox((prev) => ({ ...prev, [fillBoxKey]: false }));
                  }
                }}
                style={{
                  height: '28px',
                  padding: '0 0.7rem',
                  borderRadius: '999px',
                  border: '1px solid rgba(59, 130, 246, 0.45)',
                  backgroundColor: 'rgba(59, 130, 246, 0.18)',
                  color: '#93C5FD',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  cursor: socialFillBusy ? 'wait' : 'pointer',
                  flexShrink: 0,
                }}
              >
                {socialFillBusy ? 'Filling...' : marketplaceStage === 'filled' ? 'Re-Fill' : 'Fill Marketplace'}
              </button>
              <button
                type="button"
                disabled={socialFillBusy || marketplaceStage === 'published'}
                onClick={async () => {
                  if (!bridge?.insiteTabsMarketplacePublish) return;
                  const res = await bridge.insiteTabsMarketplacePublish({
                    boxId: activeSocialAutofill.boxId || activeTab?.boxId || '',
                    tabId: activeTab?.id || '',
                    ...(formatId ? { canvasId: formatId } : {}),
                  });
                  if (res?.ok) {
                    setMarketplaceStageByBox((prev) => ({ ...prev, [activeBoxKey]: 'published' }));
                    setNotice('Published listing ✓');
                  } else {
                    setNotice(res?.error || 'Publish failed');
                  }
                }}
                style={{
                  height: '28px',
                  padding: '0 0.7rem',
                  borderRadius: '999px',
                  border: `1px solid ${borderCol}`,
                  backgroundColor: 'rgba(16, 185, 129, 0.18)',
                  color: '#6EE7B7',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {marketplaceStage === 'published' ? 'Published ✓' : 'Publish'}
              </button>
            </div>
          ) : activeSocialAutofill && (
            <button
              type="button"
              disabled={socialFillBusy}
              onClick={async () => {
                const sa = activeSocialAutofill;
                if (!sa || !bridge?.insiteTabsSocialAutofill) return;
                const fillProfKey = sa.profileKey || activeProfileKey;
                const fillProfName = sa.profileName || activeProfileName;
                const fillBoxKey = String(sa.boxId || activeTab?.boxId || activeTab?.id || '_default');
                const allImgs = Array.from(new Set((Array.isArray(sa.imageUrls) ? sa.imageUrls : []).filter(Boolean)));
                const batchSize = Math.max(1, Number(sa.batchSize) || 5);
                const isTikTokTarget =
                  sa.platform === 'tiktok' ||
                  (urlInput || '').toLowerCase().includes('tiktok.com');
                setSocialFillBusyByBox((prev) => ({ ...prev, [fillBoxKey]: true }));
                setNotice('Filling post...');
                try {
                  const res = await bridge.insiteTabsSocialAutofill({
                    profileKey: fillProfKey,
                    profileName: fillProfName,
                    targetUrl: sa.targetUrl || urlInput,
                    platform: sa.platform || 'auto',
                    title: sa.title || '',
                    description: sa.description || '',
                    hashtags: sa.hashtags || [],
                    imageUrls: allImgs,
                    batchSize,
                    uploadMode: 'serial',
                    boxId: sa.boxId || '',
                    boxLabel: sa.boxLabel || '',
                    ...(formatId ? { canvasId: formatId } : {}),
                    batchItemId: sa.batchItemId || '',
                    dispatchId: sa.dispatchId || '',
                    autoFill: true,
                    autoPublish: Boolean(sa.autoPublish),
                    keepOpenOnPublish: Boolean(hasNextQueueItem || sa.keepOpenOnPublish),
                    reuseCurrentTab: true,
                  });
                  if (res?.ok) {
                    const uploadedNow = Number(res?.attachedCount || allImgs.length);
                    setNotice(
                      isTikTokTarget && allImgs.length > 0
                        ? `Filled (${uploadedNow}/${allImgs.length} photos) ✓`
                        : 'Filled ✓'
                    );
                  } else {
                    setNotice(res?.error || 'Fill failed');
                  }
                } finally {
                  setSocialFillBusyByBox((prev) => ({ ...prev, [fillBoxKey]: false }));
                }
              }}
              style={{
                height: '28px',
                padding: '0 0.7rem',
                borderRadius: '999px',
                border: '1px solid rgba(59, 130, 246, 0.45)',
                backgroundColor: 'rgba(59, 130, 246, 0.18)',
                color: isDark ? '#93C5FD' : '#1D4ED8',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: socialFillBusy ? 'wait' : 'pointer',
                flexShrink: 0,
              }}
            >
              {socialFillBusy
                ? 'Filling...'
                : activeSocialAutofill?.imageUrls?.length
                  ? `Fill All (${activeSocialAutofill.imageUrls.length})`
                  : activeSocialAutofill?.boxLabel
                    ? `Fill · ${activeSocialAutofill.boxLabel}`
                    : 'Fill Post'}
            </button>
          )}

          {activeSocialAutofill && onAdvanceSocialQueue && (!isMarketplaceTab || queueItems.length > 1) && (
            <button
              type="button"
              disabled={!hasNextQueueItem || socialFillBusy}
              onClick={() => onAdvanceSocialQueue(queueBoxKey)}
              style={{
                height: '28px',
                padding: '0 0.7rem',
                borderRadius: '999px',
                border: hasNextQueueItem ? '1px solid rgba(16, 185, 129, 0.5)' : `1px solid ${borderCol}`,
                backgroundColor: hasNextQueueItem ? 'rgba(16, 185, 129, 0.18)' : 'rgba(255, 255, 255, 0.04)',
                color: hasNextQueueItem ? '#6EE7B7' : textMuted,
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: hasNextQueueItem && !socialFillBusy ? 'pointer' : 'default',
                flexShrink: 0,
              }}
            >
              {hasNextQueueItem ? `Next (${queueActiveIndex + 2}/${totalQueueCount})` : 'Next'}
            </button>
          )}
        </div>
      )}

      {syncBanner && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            height: '36px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '0 12px',
            backgroundColor: isDark ? 'rgba(255, 159, 10, 0.14)' : '#FFF7ED',
            borderBottom: `1px solid ${borderHairline}`,
            color: isDark ? '#FFD60A' : '#9A3412',
            fontSize: '11.5px',
            flexShrink: 0,
          }}
        >
          <FiAlertCircle size={13} style={{ flexShrink: 0, color: '#FF9F0A' }} />
          <span
            title={syncBanner}
            style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}
          >
            {syncBanner}
          </span>
          <button
            type="button"
            disabled={isSyncing}
            onClick={handleSyncCookies}
            style={{
              height: '22px',
              padding: '0 10px',
              borderRadius: '999px',
              border: 'none',
              backgroundColor: '#FF9F0A',
              color: '#FFFFFF',
              fontSize: '11px',
              fontWeight: 600,
              cursor: isSyncing ? 'wait' : 'pointer',
              flexShrink: 0,
            }}
          >
            {isSyncing ? 'Syncing...' : 'Retry Sync'}
          </button>
          <button
            type="button"
            onClick={() => setSyncBanner('')}
            title="Dismiss"
            style={{
              width: '20px',
              height: '20px',
              borderRadius: '999px',
              border: 'none',
              backgroundColor: 'transparent',
              color: isDark ? '#FFD60A' : '#9A3412',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <FiX size={12} />
          </button>
        </div>
      )}

      {/* Native WebContentsView or VPS noVNC sits in this viewport area */}
      <div
        style={{
          flex: 1,
          backgroundColor: isDark ? '#000000' : '#F9F9FB',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: textMuted,
          fontSize: '13px',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {bridge?.isCloudBridge ? (
          <CloudInteractiveViewport
            profileKey={activeProfileKey}
            tabId={activeTab?.id || ''}
            active={!isMinimized && isCanvasVisible}
            onUrlChange={(nextUrl, nextTitle) => {
              if (!urlFocusedRef.current && nextUrl) setUrlInput(nextUrl);
              if (activeTab?.id) {
                setTabs((prev) =>
                  prev.map((t) =>
                    t.id === activeTab.id
                      ? { ...t, url: nextUrl || t.url, ...(nextTitle ? { title: nextTitle } : {}) }
                      : t
                  )
                );
              }
            }}
          />
        ) : !hasNative ? (
          'Insite Multi-Tab Browser requires the BoltHaven Electron Desktop App.'
        ) : (
          'Loading Insite tab viewport...'
        )}
      </div>

      {/* Subtle Bottom Resize Handle Strip */}
      {!isMaximized && (
        <div
          onMouseDown={handleResizeStart}
          onTouchStart={handleTouchResizeStart}
          title="Drag corner to resize"
          style={{
            height: `${bottomGripHeight}px`,
            backgroundColor: bgStrip,
            borderTop: `1px solid ${borderHairline}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'nwse-resize',
            flexShrink: 0,
          }}
        >
          <span
            style={{
              width: '32px',
              height: '3px',
              borderRadius: '999px',
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.14)',
            }}
          />
        </div>
      )}

      <ConfirmActionModal
        isOpen={showClearSessionConfirm}
        onClose={() => setShowClearSessionConfirm(false)}
        onConfirm={() => void handleConfirmClearSession()}
        title="Clear Insite Profile Session"
        message="Clear cookies & login session for this Insite Profile?"
        confirmLabel="Confirm Clear Session"
      />
    </motion.div>
  );
};
