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
} from 'react-icons/fi';
import { FaChrome } from 'react-icons/fa';

export interface InsiteTabInfo {
  id: string;
  index: number;
  title: string;
  url: string;
  isLoading: boolean;
  status: string;
}

export interface InsiteMultiTabSessionState {
  profileKey: string;
  profileName: string;
  groupName?: string;
  tabUrls: string[];
  workerCount?: number;
  minimized?: boolean;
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
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const urlFocusedRef = useRef(false);
  const mountedRef = useRef(true);

  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  const hasNative = Boolean(bridge?.insiteTabsOpen);
  const topChromeHeight = 82;

  const getNativeBounds = (p: { x: number; y: number }, s: { width: number; height: number }) => ({
    x: Math.round(p.x + 1),
    y: Math.round(p.y + topChromeHeight),
    width: Math.max(240, Math.round(s.width - 2)),
    height: Math.max(180, Math.round(s.height - topChromeHeight - 17)),
  });

  // Listen to live multi-tab state events from Electron main process
  useEffect(() => {
    if (!hasNative || !bridge?.onInsiteTabsStateChanged) return;
    const unsub = bridge.onInsiteTabsStateChanged((state: any) => {
      if (Array.isArray(state?.tabs)) setTabs(state.tabs);
      if (state?.activeTabId !== undefined) setActiveTabId(state.activeTabId);
      const act = Array.isArray(state?.tabs)
        ? state.tabs.find((t: InsiteTabInfo) => t.id === state.activeTabId)
        : null;
      if (act?.url && !urlFocusedRef.current) {
        setUrlInput(act.url);
      }
    });
    return () => {
      unsub?.();
    };
  }, [hasNative]);

  // Open/attach tabs pool whenever session params change
  useEffect(() => {
    setIsMinimized(Boolean(session.minimized));
    if (!hasNative) return;
    let cancelled = false;
    (async () => {
      try {
        await bridge.insiteTabsOpen({
          profileKey: session.profileKey,
          profileName: session.profileName,
          groupName: session.groupName || '',
          tabUrls: session.tabUrls,
          workerCount: session.workerCount || session.tabUrls.length || 1,
          bounds: getNativeBounds(pos, size),
          visible: !Boolean(session.minimized),
        });
        if (cancelled || !mountedRef.current) {
          await bridge?.insiteTabsSetVisible?.(false).catch?.(() => {});
        }
      } catch (e: any) {
        if (!cancelled) setNotice(e?.message || 'Could not open Insite browser tabs');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, hasNative]);

  // Keep native WebContentsView bounds & visibility synced with overlay state
  useEffect(() => {
    if (!hasNative || !mountedRef.current) return;
    bridge.insiteTabsSetVisible?.(!isMinimized).catch?.(() => {});
    if (!isMinimized) {
      bridge.insiteTabsSetBounds?.(getNativeBounds(pos, size)).catch?.(() => {});
    }
  }, [pos.x, pos.y, size.width, size.height, isMinimized, hasNative]);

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

  const bgFrame = isDark ? '#14171C' : '#F8FAFC';
  const bgStrip = isDark ? '#1C2026' : '#E2E8F0';
  const borderCol = isDark ? 'rgba(255,255,255,0.12)' : '#CBD5E1';
  const textPrimary = isDark ? '#F1F5F9' : '#0F172A';
  const textMuted = isDark ? '#94A3B8' : '#64748B';

  if (isMinimized) {
    return (
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          right: '22px',
          bottom: '22px',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          gap: '0.6rem',
          padding: '0.55rem 0.85rem',
          borderRadius: '999px',
          backgroundColor: 'rgba(17, 24, 39, 0.94)',
          border: '1px solid rgba(14, 165, 233, 0.45)',
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.45)',
          backdropFilter: 'blur(12px)',
          color: '#F8FAFC',
        }}
      >
        <FaChrome size={15} style={{ color: '#38BDF8' }} />
        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 700 }}>
            Insite · {session.profileName || session.profileKey}
          </span>
          <span style={{ fontSize: '0.625rem', color: '#94A3B8' }}>
            {statusMessage || `${tabs.length} active tab${tabs.length === 1 ? '' : 's'} running`}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setIsMinimized(false)}
          style={{
            height: '26px',
            padding: '0 0.65rem',
            borderRadius: '999px',
            border: '1px solid rgba(56, 189, 248, 0.4)',
            backgroundColor: 'rgba(14, 165, 233, 0.18)',
            color: '#38BDF8',
            fontSize: '0.6875rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Show Tabs
        </button>
        <button
          type="button"
          onClick={handleCloseAll}
          title="Close Insite Browser"
          style={{
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            border: 'none',
            backgroundColor: 'rgba(239,68,68,0.16)',
            color: '#F87171',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <FiX size={13} />
        </button>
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
      {/* Row 1: Draggable Chrome-style Multi-Tab Strip */}
      <div
        onMouseDown={handleDragStart}
        style={{
          height: '40px',
          backgroundColor: bgStrip,
          borderBottom: `1px solid ${borderCol}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 0.55rem',
          gap: '0.45rem',
          cursor: isMaximized ? 'default' : 'grab',
          userSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0, flex: 1, overflowX: 'auto' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              padding: '0.2rem 0.55rem',
              borderRadius: '999px',
              backgroundColor: 'rgba(14, 165, 233, 0.16)',
              color: '#38BDF8',
              fontSize: '0.6875rem',
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            <FaChrome size={12} />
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
                  height: '29px',
                  maxWidth: '170px',
                  minWidth: '92px',
                  padding: '0 0.45rem 0 0.55rem',
                  borderRadius: '7px',
                  backgroundColor: active ? bgFrame : 'transparent',
                  border: active ? `1px solid ${borderCol}` : '1px solid transparent',
                  color: active ? textPrimary : textMuted,
                  fontSize: '0.7rem',
                  fontWeight: active ? 600 : 500,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {tab.status === 'done' ? (
                  <FiCheckCircle size={11} style={{ color: '#10B981', flexShrink: 0 }} />
                ) : tab.status === 'error' ? (
                  <FiAlertCircle size={11} style={{ color: '#EF4444', flexShrink: 0 }} />
                ) : (
                  <span
                    style={{
                      width: '7px',
                      height: '7px',
                      borderRadius: '50%',
                      backgroundColor: tab.isLoading || tab.status === 'running' ? '#38BDF8' : '#64748B',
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
                      padding: 0,
                      display: 'inline-flex',
                      cursor: 'pointer',
                    }}
                  >
                    <FiX size={11} />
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
              border: `1px solid ${borderCol}`,
              backgroundColor: 'transparent',
              color: textPrimary,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <FiPlus size={13} />
          </button>
        </div>

        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0 }}
        >
          <button
            type="button"
            onClick={() => setIsMinimized(true)}
            title="Minimize to Background"
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '6px',
              border: `1px solid ${borderCol}`,
              backgroundColor: 'transparent',
              color: textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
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
              border: `1px solid ${borderCol}`,
              backgroundColor: 'transparent',
              color: textMuted,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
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
              border: '1px solid rgba(239,68,68,0.35)',
              backgroundColor: 'rgba(239,68,68,0.12)',
              color: '#F87171',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <FiX size={13} />
          </button>
        </div>
      </div>

      {/* Row 2: Navigation & Session Bar */}
      <div
        style={{
          height: '42px',
          backgroundColor: bgFrame,
          borderBottom: `1px solid ${borderCol}`,
          display: 'flex',
          alignItems: 'center',
          gap: '0.4rem',
          padding: '0 0.65rem',
        }}
      >
        <button
          type="button"
          onClick={() => bridge?.insiteTabsNav?.({ type: 'back' })}
          title="Back"
          style={{
            width: '26px',
            height: '26px',
            borderRadius: '6px',
            border: `1px solid ${borderCol}`,
            backgroundColor: 'transparent',
            color: textPrimary,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <FiArrowLeft size={13} />
        </button>
        <button
          type="button"
          onClick={() => bridge?.insiteTabsNav?.({ type: 'forward' })}
          title="Forward"
          style={{
            width: '26px',
            height: '26px',
            borderRadius: '6px',
            border: `1px solid ${borderCol}`,
            backgroundColor: 'transparent',
            color: textPrimary,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <FiArrowRight size={13} />
        </button>
        <button
          type="button"
          onClick={() => bridge?.insiteTabsNav?.({ type: 'reload' })}
          title="Reload Tab"
          style={{
            width: '26px',
            height: '26px',
            borderRadius: '6px',
            border: `1px solid ${borderCol}`,
            backgroundColor: 'transparent',
            color: textPrimary,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <FiRefreshCw size={12} />
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            bridge?.insiteTabsNav?.({ type: 'goto', url: urlInput });
          }}
          style={{ flex: 1, minWidth: 0 }}
        >
          <input
            type="text"
            value={urlInput}
            onFocus={() => { urlFocusedRef.current = true; }}
            onBlur={() => { urlFocusedRef.current = false; }}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://chatgpt.com/"
            style={{
              width: '100%',
              height: '28px',
              padding: '0 0.6rem',
              borderRadius: '6px',
              border: `1px solid ${borderCol}`,
              backgroundColor: bgStrip,
              color: textPrimary,
              fontSize: '0.75rem',
              fontFamily: 'monospace',
              outline: 'none',
            }}
          />
        </form>

        {(statusMessage || notice) && (
          <span
            style={{
              fontSize: '0.6875rem',
              fontWeight: 600,
              color: '#38BDF8',
              maxWidth: '210px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {statusMessage || notice}
          </span>
        )}

        <button
          type="button"
          disabled={isSyncing}
          onClick={async () => {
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
                setNotice(`Synced ${res.count} cookies ✓`);
                setTimeout(() => setNotice(''), 3000);
              } else if (res?.extensionMissing) {
                setNotice('Chrome opened — enable BoltHaven extension & click Sync again');
                setTimeout(() => setNotice(''), 6000);
              } else {
                setNotice(res?.error || 'Log in inside Chrome window, then click Sync');
                setTimeout(() => setNotice(''), 4500);
              }
            } finally {
              setIsSyncing(false);
            }
          }}
          title="Open Chrome profile once, auto-sync cookies & apply to Insite"
          style={{
            height: '26px',
            padding: '0 0.55rem',
            borderRadius: '6px',
            border: `1px solid ${borderCol}`,
            backgroundColor: isSyncing ? 'rgba(14, 165, 233, 0.28)' : 'rgba(14, 165, 233, 0.12)',
            color: '#38BDF8',
            fontSize: '0.6875rem',
            fontWeight: 600,
            cursor: isSyncing ? 'wait' : 'pointer',
            opacity: isSyncing ? 0.8 : 1,
            flexShrink: 0,
          }}
        >
          {isSyncing ? 'Syncing...' : 'Sync Cookies'}
        </button>

        <button
          type="button"
          onClick={async () => {
            if (!window.confirm('Clear cookies & login session for this Insite Profile?')) return;
            await bridge?.insiteTabsClearSession?.(session.profileKey);
            setNotice('Session cleared');
          }}
          title="Clear Profile Session"
          style={{
            width: '26px',
            height: '26px',
            borderRadius: '6px',
            border: '1px solid rgba(239,68,68,0.35)',
            backgroundColor: 'transparent',
            color: '#F87171',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <FiLogOut size={12} />
        </button>
      </div>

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
    </div>
  );
};
