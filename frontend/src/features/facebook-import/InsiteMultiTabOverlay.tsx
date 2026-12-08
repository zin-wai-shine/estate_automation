import React, { useEffect, useRef, useState } from 'react';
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
import { FaChrome } from 'react-icons/fa';
import { ConfirmActionModal } from '../../components/ui/ConfirmSafetyCheckbox';

export interface InsiteTabInfo {
  id: string;
  index: number;
  title: string;
  url: string;
  isLoading: boolean;
  status: string;
}

export interface InsiteSocialAutofillPayload {
  boxId?: string;
  boxLabel?: string;
  batchItemId?: string;
  dispatchId?: string;
  platform?: 'auto' | 'meta' | 'tiktok' | 'facebook_group';
  title?: string;
  description?: string;
  hashtags?: string[];
  imageUrls?: string[];
  batchSize?: number;
  fillMode?: 'auto' | 'manual';
  autoPublish?: boolean;
  targetUrl?: string;
  managedByCaller?: boolean;
}

export interface InsiteMultiTabSessionState {
  profileKey: string;
  profileName: string;
  groupName?: string;
  tabUrls: string[];
  workerCount?: number;
  minimized?: boolean;
  socialAutofill?: InsiteSocialAutofillPayload | null;
}

interface InsiteMultiTabOverlayProps {
  session: InsiteMultiTabSessionState;
  isDark: boolean;
  statusMessage?: string;
  onClose: () => void;
}

export const InsiteMultiTabOverlay: React.FC<InsiteMultiTabOverlayProps> = ({
  session,
  isDark,
  statusMessage = '',
  onClose,
}) => {
  const getInitialBounds = () => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 820;
    const width = Math.min(1160, Math.max(580, vw - 110));
    const height = Math.min(760, Math.max(420, vh - 110));
    return {
      x: Math.max(32, Math.round((vw - width) / 2)),
      y: Math.max(32, Math.round((vh - height) / 2)),
      width,
      height,
    };
  };

  const initialBounds = getInitialBounds();
  const [pos, setPos] = useState({ x: initialBounds.x, y: initialBounds.y });
  const [size, setSize] = useState({ width: initialBounds.width, height: initialBounds.height });
  const [isMaximized, setIsMaximized] = useState(false);
  const [isMinimized, setIsMinimized] = useState(Boolean(session.minimized));
  const savedBoundsRef = useRef(initialBounds);

  const [tabs, setTabs] = useState<InsiteTabInfo[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState<string>(session.tabUrls?.[0] || 'https://chatgpt.com/');
  const [notice, setNotice] = useState<string>('');
  const [syncBanner, setSyncBanner] = useState<string>('');
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isUrlFocused, setIsUrlFocused] = useState<boolean>(false);
  const [showFallbackMenu, setShowFallbackMenu] = useState<boolean>(false);
  const [socialFillBusy, setSocialFillBusy] = useState<boolean>(false);
  const [socialBatchCursor, setSocialBatchCursor] = useState<number>(0);
  const settingsBtnRef = useRef<HTMLButtonElement | null>(null);
  const urlFocusedRef = useRef(false);
  const mountedRef = useRef(true);

  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  const hasNative = Boolean(bridge?.insiteTabsOpen);
  const topChromeHeight = syncBanner ? 118 : 82;

  const getNativeBounds = (p: { x: number; y: number }, s: { width: number; height: number }) => ({
    x: Math.round(p.x + 1),
    y: Math.round(p.y + topChromeHeight),
    width: Math.max(240, Math.round(s.width - 2)),
    height: Math.max(180, Math.round(s.height - topChromeHeight - 17)),
  });

  // Listen to live multi-tab state events from Electron main process
  useEffect(() => {
    if (!hasNative || !bridge?.onInsiteTabsStateChanged) return;
    const applyState = (state: any) => {
      if (Array.isArray(state?.tabs)) setTabs(state.tabs);
      if (state?.activeTabId !== undefined) setActiveTabId(state.activeTabId);
      const act = Array.isArray(state?.tabs)
        ? state.tabs.find((t: InsiteTabInfo) => t.id === state.activeTabId)
        : null;
      if (act?.url && !urlFocusedRef.current) {
        setUrlInput(act.url);
      }
    };
    const unsub = bridge.onInsiteTabsStateChanged(applyState);
    bridge.insiteTabsGetState?.().then?.((state: any) => {
      if (mountedRef.current && state) applyState(state);
    }).catch?.(() => {});
    return () => {
      unsub?.();
    };
  }, [hasNative]);

  // Open/attach tabs pool whenever session params change
  useEffect(() => {
    setIsMinimized(Boolean(session.minimized));
    setSocialBatchCursor(0);
    if (!hasNative) return;
    let cancelled = false;
    (async () => {
      try {
        if (!session.socialAutofill?.managedByCaller) {
          await bridge.insiteTabsOpen({
            profileKey: session.profileKey,
            profileName: session.profileName,
            groupName: session.groupName || '',
            tabUrls: session.tabUrls,
            workerCount: session.workerCount || session.tabUrls.length || 1,
            bounds: getNativeBounds(pos, size),
            visible: !Boolean(session.minimized),
          });
        }
        if (!cancelled && mountedRef.current) {
          const state = await bridge?.insiteTabsGetState?.().catch?.(() => null);
          if (!cancelled && mountedRef.current && state) {
            if (Array.isArray(state.tabs)) setTabs(state.tabs);
            if (state.activeTabId !== undefined) setActiveTabId(state.activeTabId);
            const act = Array.isArray(state.tabs)
              ? state.tabs.find((t: InsiteTabInfo) => t.id === state.activeTabId)
              : null;
            if (act?.url && !urlFocusedRef.current) {
              setUrlInput(act.url);
            }
          }
          await bridge?.insiteTabsSetVisible?.(!Boolean(session.minimized)).catch?.(() => {});
          if (!Boolean(session.minimized)) {
            await bridge?.insiteTabsSetBounds?.(getNativeBounds(pos, size)).catch?.(() => {});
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

  // Keep Fill pill & batch cursor synced with live social_autofill progress events
  useEffect(() => {
    if (!hasNative || !bridge?.onInsiteTabsProgress) return;
    const unsub = bridge.onInsiteTabsProgress((p: any) => {
      if (!mountedRef.current || p?.kind !== 'social_autofill') return;
      if (p?.step === 'uploading_media' || p?.step === 'filling' || p?.step === 'filling_text') {
        setSocialFillBusy(true);
        if (typeof p.current === 'number' && p.current > 0) {
          setSocialBatchCursor(p.current);
        }
        if (p?.message) setNotice(String(p.message));
      } else if (p?.step === 'filled' || p?.step === 'published') {
        setSocialFillBusy(false);
        if (typeof p.attachedCount === 'number' && p.attachedCount > 0) {
          setSocialBatchCursor((prev) => Math.max(prev, p.attachedCount));
        }
        if (p?.message) setNotice(String(p.message));
      } else if (p?.step === 'error') {
        setSocialFillBusy(false);
        if (p?.message) setNotice(String(p.message));
      }
    });
    return () => {
      unsub?.();
    };
  }, [hasNative]);

  // Keep native WebContentsView bounds & visibility synced with overlay state
  useEffect(() => {
    if (!hasNative || !mountedRef.current) return;
    bridge.insiteTabsSetVisible?.(!isMinimized).catch?.(() => {});
    if (!isMinimized) {
      bridge.insiteTabsSetBounds?.(getNativeBounds(pos, size)).catch?.(() => {});
    }
  }, [pos.x, pos.y, size.width, size.height, isMinimized, hasNative, syncBanner]);

  // Hide native view on unmount (do NOT kill running background tabs if closed only via minimize, only closeAll on explicit Close)
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      bridge?.insiteTabsSetVisible?.(false).catch?.(() => {});
    };
  }, []);

  const handleCloseAll = async () => {
    await bridge?.insiteTabsCloseAll?.().catch?.(() => {});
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

  const handleResizeStart = (e: React.MouseEvent) => {
    if (isMaximized) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...size };
    const onMove = (ev: MouseEvent) => {
      setSize({
        width: Math.max(520, Math.min(window.innerWidth - pos.x - 12, orig.width + (ev.clientX - startX))),
        height: Math.max(340, Math.min(window.innerHeight - pos.y - 12, orig.height + (ev.clientY - startY))),
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleToggleMaximize = () => {
    if (isMaximized) {
      setPos({ x: savedBoundsRef.current.x, y: savedBoundsRef.current.y });
      setSize({ width: savedBoundsRef.current.width, height: savedBoundsRef.current.height });
      setIsMaximized(false);
    } else {
      savedBoundsRef.current = { ...pos, ...size };
      setPos({ x: 16, y: 16 });
      setSize({
        width: Math.max(640, window.innerWidth - 32),
        height: Math.max(460, window.innerHeight - 32),
      });
      setIsMaximized(true);
    }
  };

  const bgFrame = isDark ? '#161B22' : '#FFFFFF';
  const bgStrip = isDark ? '#0D1117' : '#E2E8F0';
  const bgInput = isDark ? '#0D1117' : '#F1F5F9';
  const borderCol = isDark ? 'rgba(255,255,255,0.08)' : '#CBD5E1';
  const textPrimary = isDark ? '#E6EDF3' : '#0F172A';
  const textMuted = isDark ? '#8B949E' : '#64748B';
  const hoverBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)';

  const handleSyncCookies = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setNotice('Opening Chrome & syncing...');
    try {
      const currentUrl =
        tabs.find((t) => t.id === activeTabId)?.url ||
        urlInput ||
        session.tabUrls?.[0] ||
        'https://chatgpt.com/';
      const res = await bridge?.insiteTabsSyncCookies?.({
        profileKey: session.profileKey,
        profileName: session.profileName,
        targetUrl: currentUrl,
      });
      if (res?.ok) {
        setSyncBanner('');
        setNotice(`Synced ${res.count} cookies ✓`);
        setTimeout(() => setNotice(''), 3000);
      } else if (res?.extensionMissing) {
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
    await bridge?.insiteTabsClearSession?.(session.profileKey);
    setNotice('Session cleared');
    setTimeout(() => setNotice(''), 3000);
  };

  const handleOpenSettingsMenu = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (bridge?.insiteTabsShowSettingsMenu) {
      const rect = e.currentTarget.getBoundingClientRect();
      const res = await bridge.insiteTabsShowSettingsMenu({
        x: Math.round(rect.right - 190),
        y: Math.round(rect.bottom + 6),
        profileName: session.profileName || session.profileKey,
        isSyncing,
      });
      if (res?.action === 'sync') handleSyncCookies();
      else if (res?.action === 'logout') handleClearSession();
    } else {
      setShowFallbackMenu((prev) => !prev);
    }
  };

  if (isMinimized) {
    const anyTabActive = tabs.some((t) => t.isLoading || t.status === 'running');
    return (
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          left: '50%',
          bottom: '18px',
          transform: 'translateX(-50%)',
          zIndex: 9999,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.65rem',
          padding: '0.45rem 0.5rem 0.45rem 0.65rem',
          borderRadius: '999px',
          backgroundColor: isDark ? 'rgba(22, 27, 34, 0.94)' : 'rgba(255, 255, 255, 0.95)',
          border: `1px solid ${borderCol}`,
          boxShadow: isDark
            ? '0 14px 36px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.04) inset'
            : '0 12px 32px rgba(15, 23, 42, 0.14)',
          backdropFilter: 'blur(16px)',
          color: textPrimary,
          maxWidth: 'calc(100vw - 32px)',
          userSelect: 'none',
        }}
      >
          <div
            style={{
              position: 'relative',
              width: '28px',
              height: '28px',
              borderRadius: '999px',
              backgroundColor: 'rgba(249, 115, 22, 0.14)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <FaChrome size={13} style={{ color: '#F97316' }} />
            <span
              style={{
                position: 'absolute',
                right: '-1px',
                bottom: '-1px',
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                backgroundColor: anyTabActive ? '#F97316' : '#10B981',
                border: `2px solid ${isDark ? '#161B22' : '#FFFFFF'}`,
              }}
            />
          </div>

        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.25, minWidth: 0 }}>
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              color: textPrimary,
              whiteSpace: 'nowrap',
            }}
          >
            {session.profileName || session.profileKey}
          </span>
          <span
            style={{
              fontSize: '0.6875rem',
              color: textMuted,
              maxWidth: '240px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {statusMessage || `${tabs.length} ${tabs.length === 1 ? 'tab' : 'tabs'} ready`}
          </span>
        </div>

        <div
          style={{
            width: '1px',
            height: '18px',
            backgroundColor: borderCol,
            flexShrink: 0,
          }}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setIsMinimized(false)}
            style={{
              height: '28px',
              padding: '0 0.8rem',
              borderRadius: '999px',
              border: 'none',
              backgroundColor: isDark ? 'rgba(249, 115, 22, 0.16)' : '#F97316',
              color: isDark ? '#FB923C' : '#FFFFFF',
              fontSize: '0.71875rem',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, transform 0.12s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = isDark ? 'rgba(249, 115, 22, 0.25)' : '#EA580C';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = isDark ? 'rgba(249, 115, 22, 0.16)' : '#F97316';
            }}
          >
            Show Tabs
          </button>
          <button
            type="button"
            onClick={handleCloseAll}
            title="Close Insite Browser"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '999px',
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
              e.currentTarget.style.backgroundColor = 'rgba(239,68,68,0.16)';
              e.currentTarget.style.color = '#F87171';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = textMuted;
            }}
          >
            <FiX size={13} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${size.width}px`,
        height: `${size.height}px`,
        zIndex: 9999,
        borderRadius: '12px',
        backgroundColor: bgFrame,
        border: `1px solid ${borderCol}`,
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Row 1: Clean Attached-Tab Strip */}
      <div
        onMouseDown={handleDragStart}
        style={{
          height: '38px',
          backgroundColor: bgStrip,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          padding: '0 0.5rem 0 0.6rem',
          gap: '0.45rem',
          cursor: isMaximized ? 'default' : 'grab',
          userSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', minWidth: 0, flex: 1, overflowX: 'auto', height: '100%' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.32rem',
              height: '24px',
              padding: '0 0.55rem',
              marginRight: '0.2rem',
              borderRadius: '999px',
              backgroundColor: 'rgba(249, 115, 22, 0.14)',
              color: '#FB923C',
              fontSize: '0.6875rem',
              fontWeight: 600,
              flexShrink: 0,
            }}
          >
            <FaChrome size={11} />
            <span>{session.profileName || session.profileKey}</span>
          </span>

          {tabs.map((tab) => {
            const active = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => bridge?.insiteTabsSwitch?.(tab.id)}
                title={`${tab.title}\n${tab.url}`}
                style={{
                  alignSelf: 'flex-end',
                  height: '31px',
                  maxWidth: '175px',
                  minWidth: '96px',
                  padding: '0 0.5rem 0 0.65rem',
                  borderRadius: '8px 8px 0 0',
                  backgroundColor: active ? bgFrame : 'transparent',
                  color: active ? textPrimary : textMuted,
                  fontSize: '0.72rem',
                  fontWeight: active ? 600 : 500,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  cursor: 'pointer',
                  flexShrink: 0,
                  transition: 'background-color 0.15s ease, color 0.15s ease',
                }}
                onMouseEnter={(e) => {
                  if (!active) e.currentTarget.style.backgroundColor = hoverBg;
                }}
                onMouseLeave={(e) => {
                  if (!active) e.currentTarget.style.backgroundColor = 'transparent';
                }}
              >
                {tab.status === 'done' ? (
                  <FiCheckCircle size={11} style={{ color: '#10B981', flexShrink: 0 }} />
                ) : tab.status === 'error' ? (
                  <FiAlertCircle size={11} style={{ color: '#EF4444', flexShrink: 0 }} />
                ) : (
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: tab.isLoading || tab.status === 'running' ? '#38BDF8' : active ? '#10B981' : '#64748B',
                      flexShrink: 0,
                    }}
                  />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                  {tab.title || `Tab ${tab.index}`}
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
                      borderRadius: '4px',
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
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
            onClick={() => bridge?.insiteTabsNew?.({ url: 'https://chatgpt.com/' })}
            title="New Tab"
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: 'transparent',
              color: textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
              marginLeft: '0.1rem',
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
            <FiPlus size={13} />
          </button>
        </div>

        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', height: '100%', flexShrink: 0 }}
        >
          <button
            type="button"
            onClick={() => setIsMinimized(true)}
            title="Minimize to Background"
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '6px',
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
              borderRadius: '6px',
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
              borderRadius: '6px',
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
              e.currentTarget.style.backgroundColor = 'rgba(239,68,68,0.18)';
              e.currentTarget.style.color = '#F87171';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = textMuted;
            }}
          >
            <FiX size={13} />
          </button>
        </div>
      </div>

      {/* Row 2: Clean Omnibox & Settings Gear */}
      <div
        style={{
          height: '44px',
          backgroundColor: bgFrame,
          borderBottom: `1px solid ${borderCol}`,
          display: 'flex',
          alignItems: 'center',
          gap: '0.35rem',
          padding: '0 0.6rem',
          position: 'relative',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.15rem', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => bridge?.insiteTabsNav?.({ type: 'back' })}
            title="Back"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '999px',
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
            <FiArrowLeft size={13} />
          </button>
          <button
            type="button"
            onClick={() => bridge?.insiteTabsNav?.({ type: 'forward' })}
            title="Forward"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '999px',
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
            <FiArrowRight size={13} />
          </button>
          <button
            type="button"
            onClick={() => bridge?.insiteTabsNav?.({ type: 'reload' })}
            title="Reload Tab"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '999px',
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
            <FiRefreshCw size={12} />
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
            height: '29px',
            borderRadius: '999px',
            border: `1px solid ${isUrlFocused ? 'rgba(249, 115, 22, 0.55)' : borderCol}`,
            backgroundColor: bgInput,
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem',
            padding: '0 0.75rem',
            transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
            boxShadow: isUrlFocused ? '0 0 0 2px rgba(249, 115, 22, 0.14)' : 'none',
          }}
        >
          {urlInput.startsWith('https://') ? (
            <FiLock size={11} style={{ color: '#10B981', flexShrink: 0, opacity: 0.85 }} />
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
              fontSize: '0.75rem',
              outline: 'none',
            }}
          />
        </form>

        {(statusMessage || notice) && (
          <span
            style={{
              fontSize: '0.6875rem',
              fontWeight: 600,
              color: '#FB923C',
              backgroundColor: 'rgba(249, 115, 22, 0.12)',
              padding: '0.2rem 0.55rem',
              borderRadius: '999px',
              maxWidth: '210px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {statusMessage || notice}
          </span>
        )}

        {session.socialAutofill && (
          <button
            type="button"
            disabled={socialFillBusy}
            onClick={async () => {
              const sa = session.socialAutofill;
              if (!sa || !bridge?.insiteTabsSocialAutofill) return;
              const allImgs = Array.from(new Set((Array.isArray(sa.imageUrls) ? sa.imageUrls : []).filter(Boolean)));
              const batchSize = Math.max(1, Number(sa.batchSize) || 5);
              const isTikTokTarget =
                sa.platform === 'tiktok' ||
                (urlInput || '').toLowerCase().includes('tiktok.com');
              const start = isTikTokTarget && socialBatchCursor > 0 && socialBatchCursor < allImgs.length
                ? socialBatchCursor
                : 0;
              const remainingImgs = isTikTokTarget ? allImgs.slice(start) : allImgs;
              setSocialFillBusy(true);
              setNotice(
                isTikTokTarget && remainingImgs.length > batchSize
                  ? `Uploading ${remainingImgs.length} photos in batches of ${batchSize}...`
                  : 'Filling post...'
              );
              try {
                const res = await bridge.insiteTabsSocialAutofill({
                  profileKey: session.profileKey,
                  profileName: session.profileName,
                  targetUrl: sa.targetUrl || urlInput,
                  platform: sa.platform || 'auto',
                  title: sa.title || '',
                  description: sa.description || '',
                  hashtags: sa.hashtags || [],
                  imageUrls: remainingImgs,
                  batchSize,
                  uploadMode: 'serial',
                  boxId: sa.boxId || '',
                  batchItemId: sa.batchItemId || '',
                  dispatchId: sa.dispatchId || '',
                  autoFill: true,
                  autoPublish: Boolean(sa.autoPublish),
                  reuseCurrentTab: true,
                });
                if (res?.ok) {
                  const uploadedNow = Number(res?.attachedCount || remainingImgs.length);
                  const totalDone = Math.min(allImgs.length, start + uploadedNow);
                  setSocialBatchCursor(totalDone >= allImgs.length ? allImgs.length : totalDone);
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
                setSocialFillBusy(false);
              }
            }}
            title="Autofill staged post into the active Internal Browser tab"
            style={{
              height: '28px',
              padding: '0 0.7rem',
              borderRadius: '999px',
              border: '1px solid rgba(59, 130, 246, 0.45)',
              backgroundColor: socialFillBusy ? 'rgba(59, 130, 246, 0.28)' : 'rgba(59, 130, 246, 0.16)',
              color: '#93C5FD',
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
                const sa = session.socialAutofill;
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

        <div style={{ position: 'relative', flexShrink: 0 }}>
          <button
            ref={settingsBtnRef}
            type="button"
            onClick={handleOpenSettingsMenu}
            title={isSyncing ? 'Syncing cookies...' : 'Browser Settings (Sync Cookies & Sign Out)'}
            style={{
              width: '29px',
              height: '29px',
              borderRadius: '999px',
              border: 'none',
              backgroundColor: isSyncing ? 'rgba(249, 115, 22, 0.16)' : 'transparent',
              color: isSyncing ? '#FB923C' : textMuted,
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
              e.currentTarget.style.backgroundColor = isSyncing ? 'rgba(249, 115, 22, 0.16)' : 'transparent';
              e.currentTarget.style.color = isSyncing ? '#FB923C' : textMuted;
            }}
          >
            <FiSettings size={14} className={isSyncing ? 'animate-spin' : ''} />
          </button>

          {showFallbackMenu && !bridge?.insiteTabsShowSettingsMenu && (
            <div
              style={{
                position: 'absolute',
                top: '34px',
                right: 0,
                width: '205px',
                borderRadius: '10px',
                backgroundColor: bgFrame,
                border: `1px solid ${borderCol}`,
                boxShadow: '0 12px 32px rgba(0, 0, 0, 0.45)',
                padding: '0.35rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.2rem',
                zIndex: 10000,
              }}
            >
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => {
                  setShowFallbackMenu(false);
                  handleSyncCookies();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  padding: '0.45rem 0.6rem',
                  borderRadius: '7px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: '#38BDF8',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <FiRefreshCw size={12} />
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
                  gap: '0.5rem',
                  padding: '0.45rem 0.6rem',
                  borderRadius: '7px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: '#F87171',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <FiLogOut size={12} />
                <span>Sign Out / Clear Session</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {syncBanner && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            height: '36px',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0 0.75rem',
            backgroundColor: isDark ? 'rgba(249, 115, 22, 0.14)' : '#FFF7ED',
            borderBottom: `1px solid ${borderCol}`,
            color: isDark ? '#FDBA74' : '#9A3412',
            fontSize: '0.72rem',
            flexShrink: 0,
          }}
        >
          <FiAlertCircle size={13} style={{ flexShrink: 0, color: '#F97316' }} />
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
              padding: '0 0.55rem',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: '#F97316',
              color: '#FFFFFF',
              fontSize: '0.6875rem',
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
              borderRadius: '5px',
              border: 'none',
              backgroundColor: 'transparent',
              color: isDark ? '#FDBA74' : '#9A3412',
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

      {/* Native WebContentsView sits in this viewport area */}
      <div
        style={{
          flex: 1,
          backgroundColor: '#0b0f17',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: textMuted,
          fontSize: '0.8125rem',
        }}
      >
        {!hasNative ? 'Insite Multi-Tab Browser requires the BoltHaven Electron Desktop App.' : 'Loading Insite tab viewport...'}
      </div>

      {/* Bottom Corner Resize Handle Strip */}
      {!isMaximized && (
        <div
          onMouseDown={handleResizeStart}
          title="Drag corner to resize"
          style={{
            height: '16px',
            backgroundColor: bgStrip,
            borderTop: `1px solid ${borderCol}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            padding: '0 8px',
            cursor: 'nwse-resize',
            fontSize: '0.625rem',
            color: textMuted,
          }}
        >
          ⋮⋮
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
    </div>
  );
};
