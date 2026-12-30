import React, { useEffect, useRef, useState } from 'react';
import {
  FiAlertCircle,
  FiArrowLeft,
  FiArrowRight,
  FiCheckCircle,
  FiGlobe,
  FiMaximize2,
  FiMinimize2,
  FiMinus,
  FiPlay,
  FiRefreshCw,
  FiSend,
  FiX,
} from 'react-icons/fi';
import {
  useCanvasesDrawerOpen,
  clipNativeBoundsAroundCanvasesDrawer,
} from '../workflow/WorkflowCanvasListDrawer';
import { getSafeAreaInsets } from '../../utils/vncUrl';
import { CloudInteractiveViewport } from '../../components/ui/CloudInteractiveViewport';

export interface MarketplaceBrowserSession {
  boxId: string;
  url: string;
  title?: string;
  accountLabel?: string;
  profileKey?: string;
  profileName?: string;
  autoFillOnOpen?: boolean;
  runNonce?: number;
  payload: {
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
  onStatusUpdate?: (msg: string, completed?: boolean) => void;
}

interface MarketplaceBrowserOverlayProps {
  session?: MarketplaceBrowserSession;
  sessions?: MarketplaceBrowserSession[];
  activeBoxId?: string | null;
  onSelectBox?: (boxId: string) => void;
  onCloseBox?: (boxId: string) => void;
  isDark: boolean;
  onClose: () => void;
}

export const MarketplaceBrowserOverlay: React.FC<MarketplaceBrowserOverlayProps> = ({
  session,
  sessions: propSessions,
  activeBoxId: propActiveBoxId,
  onSelectBox,
  onCloseBox,
  isDark,
  onClose,
}) => {
  const sessionList: MarketplaceBrowserSession[] =
    Array.isArray(propSessions) && propSessions.length > 0
      ? propSessions
      : session
        ? [session]
        : [];
  const [localActiveBoxId, setLocalActiveBoxId] = useState<string>(
    propActiveBoxId || sessionList[0]?.boxId || ''
  );
  const activeBoxId = propActiveBoxId || localActiveBoxId || sessionList[0]?.boxId || '';
  const activeSession = sessionList.find((s) => s.boxId === activeBoxId) || sessionList[0];

  const getFittedBounds = () => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 820;
    if (vw < 768) {
      const sa = getSafeAreaInsets();
      const topY = Math.max(10, sa.top + 6);
      const bottomPad = Math.max(10, sa.bottom + 6);
      const w = Math.max(300, vw - 16);
      const fittedH = Math.max(440, Math.round(vh * 0.68));
      return {
        x: 8,
        y: topY,
        width: w,
        height: Math.min(fittedH, Math.max(340, vh - topY - bottomPad)),
      };
    }
    const width = Math.min(1160, Math.max(560, vw - 80));
    const height = Math.min(780, Math.max(440, vh - 80));
    return {
      x: Math.max(20, Math.round((vw - width) / 2)),
      y: Math.max(20, Math.round((vh - height) / 2)),
      width,
      height,
    };
  };

  const initialBounds = getFittedBounds();
  const [pos, setPos] = useState({ x: initialBounds.x, y: initialBounds.y });
  const [size, setSize] = useState({ width: initialBounds.width, height: initialBounds.height });
  const [isMaximized, setIsMaximized] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const savedBoundsRef = useRef(initialBounds);

  const [urlByBox, setUrlByBox] = useState<Record<string, string>>({});
  const [statusMsgByBox, setStatusMsgByBox] = useState<Record<string, string>>({});
  const [isFillingByBox, setIsFillingByBox] = useState<Record<string, boolean>>({});
  const [stageByBox, setStageByBox] = useState<Record<string, 'idle' | 'filled' | 'ready_publish' | 'published' | 'error'>>({});
  const urlFocusedRef = useRef(false);
  const mountedRef = useRef(true);
  const openedRunKeyByBoxRef = useRef<Record<string, string>>({});

  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  const usingFallbackViewRef = useRef(false);
  const topChromeHeight = 114;
  const canvasesDrawerOpen = useCanvasesDrawerOpen();
  const isMissingIpc = (err: any) =>
    /no handler registered/i.test(String(err?.message || err || ''));

  const getNativeBounds = (p: { x: number; y: number }, s: { width: number; height: number }) => ({
    x: Math.round(p.x + 1),
    y: Math.round(p.y + topChromeHeight),
    width: Math.max(240, Math.round(s.width - 2)),
    height: Math.max(200, Math.round(s.height - topChromeHeight - 17)),
  });

  const getClippedBounds = (p: { x: number; y: number }, s: { width: number; height: number }, drawerOpen = canvasesDrawerOpen) =>
    clipNativeBoundsAroundCanvasesDrawer(getNativeBounds(p, s), drawerOpen, 240);

  const urlInput = activeSession ? (urlByBox[activeSession.boxId] ?? activeSession.url ?? 'https://www.facebook.com/marketplace') : 'https://www.facebook.com/marketplace';
  const statusMsg = activeSession
    ? (statusMsgByBox[activeSession.boxId] ?? (activeSession.autoFillOnOpen ? 'Opening Marketplace & preparing step-by-step fill...' : 'Opened Marketplace URL'))
    : 'Ready';
  const isFilling = activeSession ? Boolean(isFillingByBox[activeSession.boxId]) : false;
  const stage = activeSession ? (stageByBox[activeSession.boxId] || 'idle') : 'idle';

  const runMarketplaceFill = async (targetSess?: MarketplaceBrowserSession) => {
    const sess = targetSess || activeSession;
    if (!sess) return;
    const bid = sess.boxId;
    if (!bridge?.marketplaceViewFillCurrent) {
      setStatusMsgByBox((prev) => ({ ...prev, [bid]: 'Electron Desktop app required for automated Marketplace fill.' }));
      setStageByBox((prev) => ({ ...prev, [bid]: 'error' }));
      return;
    }
    setIsFillingByBox((prev) => ({ ...prev, [bid]: true }));
    setStatusMsgByBox((prev) => ({ ...prev, [bid]: 'Running Marketplace steps: Create Listing -> Home -> Photos & Fields...' }));
    try {
      const res = await bridge.marketplaceViewFillCurrent({ ...sess.payload, boxId: bid });
      if (res?.ok) {
        const nextStage = res.status === 'published' ? 'published' : res.status === 'ready_publish' ? 'ready_publish' : 'filled';
        setStageByBox((prev) => ({ ...prev, [bid]: nextStage }));
        const msg =
          res.status === 'published'
            ? `Published Marketplace listing (${res.attachedCount || 0} photos) ✓`
            : res.status === 'ready_publish'
              ? `Filled (${res.attachedCount || 0} photos) & clicked Next — ready to Publish ✓`
              : `Filled Marketplace form (${res.attachedCount || 0} photos) ✓`;
        setStatusMsgByBox((prev) => ({ ...prev, [bid]: msg }));
        sess.onStatusUpdate?.(msg, true);
      } else {
        setStageByBox((prev) => ({ ...prev, [bid]: 'error' }));
        const errTxt = res?.error || 'Could not complete Marketplace fill steps.';
        setStatusMsgByBox((prev) => ({ ...prev, [bid]: errTxt }));
        sess.onStatusUpdate?.(errTxt, false);
      }
    } catch (err: any) {
      setStageByBox((prev) => ({ ...prev, [bid]: 'error' }));
      setStatusMsgByBox((prev) => ({
        ...prev,
        [bid]: isMissingIpc(err)
          ? 'Quit (Cmd+Q) and reopen BoltHaven Desktop once so the new Marketplace auto-fill handlers load.'
          : (err?.message || 'Marketplace fill error'),
      }));
    } finally {
      setIsFillingByBox((prev) => ({ ...prev, [bid]: false }));
    }
  };

  // Subscribe to URL & progress updates for ALL open Marketplace tabs in parallel
  useEffect(() => {
    mountedRef.current = true;
    const unsubUrl = bridge?.onMarketplaceViewUrlChanged?.((data: any) => {
      if (!data?.url) return;
      const bid = String(data.boxId || activeBoxId || '');
      if (bid && !urlFocusedRef.current) {
        setUrlByBox((prev) => ({ ...prev, [bid]: String(data.url) }));
      }
    });
    const unsubProgress = bridge?.onMarketplaceViewProgress?.((data: any) => {
      if (!data?.message) return;
      const bid = String(data.boxId || activeBoxId || '');
      if (bid) {
        setStatusMsgByBox((prev) => ({ ...prev, [bid]: String(data.message) }));
      }
    });
    const unsubFallbackUrl = bridge?.onGroupViewUrlChanged?.((data: any) => {
      if (usingFallbackViewRef.current && data?.url && !urlFocusedRef.current && activeBoxId) {
        setUrlByBox((prev) => ({ ...prev, [activeBoxId]: String(data.url) }));
      }
    });

    const closeOnUnload = () => {
      bridge?.marketplaceViewClose?.()?.catch?.(() => {});
      bridge?.groupViewClose?.()?.catch?.(() => {});
    };
    window.addEventListener('beforeunload', closeOnUnload);
    window.addEventListener('pagehide', closeOnUnload);

    return () => {
      mountedRef.current = false;
      window.removeEventListener('beforeunload', closeOnUnload);
      window.removeEventListener('pagehide', closeOnUnload);
      unsubUrl?.();
      unsubProgress?.();
      unsubFallbackUrl?.();
      if (usingFallbackViewRef.current) {
        bridge?.groupViewClose?.()?.catch?.(() => {});
      } else {
        bridge?.marketplaceViewClose?.()?.catch?.(() => {});
      }
    };
  }, []);

  // Open & launch any newly added or re-triggered Marketplace box in parallel without closing earlier ones
  useEffect(() => {
    sessionList.forEach((sess) => {
      const runKey = `${sess.boxId}::${sess.runNonce || 0}`;
      if (openedRunKeyByBoxRef.current[sess.boxId] === runKey) return;
      openedRunKeyByBoxRef.current[sess.boxId] = runKey;

      setUrlByBox((prev) => (prev[sess.boxId] ? prev : { ...prev, [sess.boxId]: sess.url || 'https://www.facebook.com/marketplace' }));
      setStatusMsgByBox((prev) => ({
        ...prev,
        [sess.boxId]: sess.autoFillOnOpen ? 'Opening Marketplace & preparing step-by-step fill...' : 'Opened Marketplace URL',
      }));
      setStageByBox((prev) => ({ ...prev, [sess.boxId]: 'idle' }));

      (async () => {
        if (!bridge?.marketplaceViewOpen && !bridge?.groupViewOpen) {
          setStatusMsgByBox((prev) => ({
            ...prev,
            [sess.boxId]: 'Electron Desktop app required for embedded FB Marketplace browser.',
          }));
          return;
        }
        let profileCookies: any[] = [];
        if (sess.profileKey) {
          try {
            const pcRes = await fetch(
              `http://127.0.0.1:9224/profile-cookies?profileKey=${encodeURIComponent(sess.profileKey)}&profileName=${encodeURIComponent(sess.profileName || '')}`
            );
            const pcData = await pcRes.json().catch(() => null);
            if (Array.isArray(pcData?.cookies) && pcData.cookies.length > 0) {
              profileCookies = pcData.cookies;
              await bridge?.setPartitionCookies?.(`persist:marketplace-${sess.boxId}`, profileCookies).catch?.(() => {});
            }
          } catch (_) {}
        }

        let res: any = null;
        if (bridge.marketplaceViewOpen) {
          try {
            res = await bridge.marketplaceViewOpen({
              boxId: sess.boxId,
              boxLabel: sess.title || 'FB Marketplace',
              url: sess.url || 'https://www.facebook.com/marketplace',
              bounds: getNativeBounds(pos, size),
              cookies: profileCookies.length > 0 ? profileCookies : undefined,
              profileKey: sess.profileKey || undefined,
              profileName: sess.profileName || undefined,
            });
            usingFallbackViewRef.current = false;
          } catch (err: any) {
            if (!isMissingIpc(err)) {
              setStageByBox((prev) => ({ ...prev, [sess.boxId]: 'error' }));
              setStatusMsgByBox((prev) => ({ ...prev, [sess.boxId]: err?.message || 'Failed to open Marketplace browser.' }));
              return;
            }
          }
        }
        if (!res && bridge.groupViewOpen) {
          usingFallbackViewRef.current = true;
          res = await bridge.groupViewOpen({
            boxId: sess.boxId,
            profileKey: sess.profileKey || '',
            profileName: sess.profileName || '',
            url: sess.url || 'https://www.facebook.com/marketplace',
            bounds: getNativeBounds(pos, size),
          }).catch(() => null);
        }
        if (!mountedRef.current) return;
        if (res?.url && !urlFocusedRef.current) {
          setUrlByBox((prev) => ({ ...prev, [sess.boxId]: String(res.url) }));
        }
        if (sess.autoFillOnOpen) {
          await new Promise((r) => setTimeout(r, 900));
          if (mountedRef.current) {
            await runMarketplaceFill(sess);
          }
        }
      })();
    });
  }, [sessionList]);

  useEffect(() => {
    if (!activeBoxId || usingFallbackViewRef.current) return;
    bridge?.marketplaceViewSwitch?.(activeBoxId)?.catch?.(() => {});
  }, [activeBoxId]);

  useEffect(() => {
    const clipped = getClippedBounds(pos, size, canvasesDrawerOpen);
    if (usingFallbackViewRef.current) {
      if (!clipped.hiddenByDrawer) {
        bridge?.groupViewSetBounds?.(clipped.bounds).catch?.(() => {});
      }
    } else {
      const nextVis = !isMinimized && !clipped.hiddenByDrawer;
      bridge?.marketplaceViewSetVisible?.(nextVis).catch?.(() => {});
      if (nextVis) {
        bridge?.marketplaceViewSetBounds?.(clipped.bounds).catch?.(() => {});
      }
    }
  }, [pos.x, pos.y, size.width, size.height, isMinimized, canvasesDrawerOpen]);

  const handleClose = () => {
    if (usingFallbackViewRef.current) {
      bridge?.groupViewClose?.().catch?.(() => {});
    } else {
      bridge?.marketplaceViewClose?.().catch?.(() => {});
    }
    onClose();
  };

  const handleCloseSingleTab = (boxId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    delete openedRunKeyByBoxRef.current[boxId];
    bridge?.marketplaceViewClose?.(boxId).catch?.(() => {});
    if (sessionList.length <= 1) {
      onClose();
      return;
    }
    if (onCloseBox) {
      onCloseBox(boxId);
    }
  };

  const handleSelectTab = (boxId: string) => {
    setLocalActiveBoxId(boxId);
    onSelectBox?.(boxId);
    bridge?.marketplaceViewSwitch?.(boxId).catch?.(() => {});
  };

  const handleDragStart = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isMaximized || (e.target as HTMLElement).closest('button, input')) return;
    e.preventDefault();
    const startX = e.clientX - pos.x;
    const startY = e.clientY - pos.y;
    const onMove = (ev: MouseEvent) => {
      setPos({
        x: Math.max(8, Math.min(window.innerWidth - 260, ev.clientX - startX)),
        y: Math.max(8, Math.min(window.innerHeight - 120, ev.clientY - startY)),
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleResizeStart = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = size.width;
    const startH = size.height;
    const onMove = (ev: MouseEvent) => {
      setSize({
        width: Math.max(480, Math.min(window.innerWidth - pos.x - 12, startW + (ev.clientX - startX))),
        height: Math.max(360, Math.min(window.innerHeight - pos.y - 12, startH + (ev.clientY - startY))),
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const bgMain = isDark ? '#0B0F17' : '#FFFFFF';
  const bgStrip = isDark ? '#0D1117' : '#E2E8F0';
  const bgBar = isDark ? '#161B22' : '#F8FAFC';
  const borderCol = isDark ? 'rgba(255,255,255,0.1)' : '#CBD5E1';
  const textPrimary = isDark ? '#F8FAFC' : '#0F172A';
  const textMuted = isDark ? '#94A3B8' : '#64748B';
  const hoverBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)';

  const fillingCount = sessionList.filter((s) => Boolean(isFillingByBox[s.boxId])).length;
  const completedCount = sessionList.filter((s) => ['filled', 'ready_publish', 'published'].includes(stageByBox[s.boxId] || '')).length;

  if (!activeSession) return null;

  if (isMinimized) {
    return (
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          right: '24px',
          bottom: '18px',
          zIndex: 99998,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.6rem',
          padding: '0.42rem 0.48rem 0.42rem 0.62rem',
          borderRadius: '999px',
          backgroundColor: isDark ? 'rgba(18, 22, 29, 0.94)' : 'rgba(255, 255, 255, 0.96)',
          border: isDark ? '1px solid rgba(255, 255, 255, 0.12)' : '1px solid #CBD5E1',
          boxShadow: isDark
            ? '0 14px 36px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.04) inset'
            : '0 12px 32px rgba(15, 23, 42, 0.14)',
          backdropFilter: 'blur(18px)',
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
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.07)' : '#F1F5F9',
            border: `1px solid ${isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0'}`,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <FiGlobe size={13} style={{ color: isDark ? '#CBD5E1' : '#334155' }} />
          <span
            style={{
              position: 'absolute',
              right: '-1px',
              bottom: '-1px',
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              backgroundColor: fillingCount > 0 ? '#38BDF8' : '#10B981',
              border: `2px solid ${isDark ? '#12161D' : '#FFFFFF'}`,
            }}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.25, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: textPrimary, whiteSpace: 'nowrap' }}>
              {sessionList.length > 1
                ? `Marketplace · ${sessionList.length} Profiles`
                : (activeSession.profileName || activeSession.title || 'FB Marketplace')}
            </span>
            {fillingCount > 0 ? (
              <span
                style={{
                  fontSize: '0.625rem',
                  fontWeight: 600,
                  padding: '1px 6px',
                  borderRadius: '999px',
                  backgroundColor: isDark ? 'rgba(56, 189, 248, 0.14)' : '#E0F2FE',
                  color: isDark ? '#7DD3FC' : '#0369A1',
                }}
              >
                {fillingCount} working
              </span>
            ) : completedCount > 0 && sessionList.length > 1 ? (
              <span
                style={{
                  fontSize: '0.625rem',
                  fontWeight: 600,
                  padding: '1px 6px',
                  borderRadius: '999px',
                  backgroundColor: isDark ? 'rgba(16, 185, 129, 0.14)' : '#DCFCE7',
                  color: isDark ? '#6EE7B7' : '#15803D',
                }}
              >
                {completedCount}/{sessionList.length} done
              </span>
            ) : null}
          </div>
          {sessionList.length > 1 ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginTop: '3px', overflowX: 'auto', maxWidth: '360px' }}>
              {sessionList.map((s) => {
                const st = stageByBox[s.boxId] || 'idle';
                const busy = Boolean(isFillingByBox[s.boxId]);
                const dotColor = busy ? '#38BDF8' : st === 'error' ? '#EF4444' : st !== 'idle' ? '#10B981' : '#64748B';
                return (
                  <button
                    key={s.boxId}
                    type="button"
                    onClick={() => {
                      handleSelectTab(s.boxId);
                      setIsMinimized(false);
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.28rem',
                      height: '18px',
                      padding: '0 0.45rem',
                      borderRadius: '999px',
                      border: `1px solid ${s.boxId === activeBoxId ? (isDark ? 'rgba(255,255,255,0.2)' : '#CBD5E1') : (isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0')}`,
                      backgroundColor: s.boxId === activeBoxId ? (isDark ? 'rgba(255,255,255,0.1)' : '#F1F5F9') : 'transparent',
                      color: s.boxId === activeBoxId ? textPrimary : textMuted,
                      fontSize: '0.625rem',
                      fontWeight: 500,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: dotColor, flexShrink: 0 }} />
                    <span>{s.profileName || s.title}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <span style={{ fontSize: '0.6875rem', color: textMuted, maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {statusMsg}
            </span>
          )}
        </div>

        <div style={{ width: '1px', height: '20px', backgroundColor: borderCol, flexShrink: 0 }} />

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setIsMinimized(false)}
            style={{
              height: '28px',
              padding: '0 0.8rem',
              borderRadius: '999px',
              border: `1px solid ${isDark ? 'rgba(255, 255, 255, 0.14)' : '#CBD5E1'}`,
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#F8FAFC',
              color: textPrimary,
              fontSize: '0.71875rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Show Browser
          </button>
          <button
            type="button"
            onClick={handleClose}
            title="Close Marketplace Browser"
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
      style={{
        position: 'fixed',
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${size.width}px`,
        height: `${size.height}px`,
        zIndex: 99998,
        backgroundColor: bgMain,
        border: `1px solid ${borderCol}`,
        borderRadius: isMaximized ? '0px' : '12px',
        boxShadow: '0 24px 60px rgba(0, 0, 0, 0.55)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Row 1: Multi-Profile Tab Strip */}
      <div
        onMouseDown={handleDragStart}
        style={{
          height: '36px',
          backgroundColor: bgStrip,
          borderBottom: `1px solid ${borderCol}`,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          padding: '0 8px',
          gap: '6px',
          cursor: isMaximized ? 'default' : 'move',
          userSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, flex: 1, overflowX: 'auto', height: '100%' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              height: '22px',
              padding: '0 8px',
              marginRight: '2px',
              borderRadius: '999px',
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#FFFFFF',
              border: `1px solid ${borderCol}`,
              color: textPrimary,
              fontSize: '0.6875rem',
              fontWeight: 600,
              flexShrink: 0,
            }}
          >
            <FiGlobe size={11} style={{ color: fillingCount > 0 ? '#38BDF8' : '#10B981' }} />
            <span>
              {sessionList.length > 1
                ? `${sessionList.length} Marketplace`
                : (activeSession.profileName || 'Marketplace')}
            </span>
          </span>

          {sessionList.map((sess) => {
            const isAct = sess.boxId === activeSession.boxId;
            const st = stageByBox[sess.boxId] || 'idle';
            const busy = Boolean(isFillingByBox[sess.boxId]);
            const label = sess.profileName && sess.title && sess.profileName !== sess.title
              ? `${sess.profileName} · ${sess.title}`
              : (sess.title || sess.profileName || 'FB Marketplace');
            return (
              <div
                key={sess.boxId}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => handleSelectTab(sess.boxId)}
                title={`${label}\n${statusMsgByBox[sess.boxId] || sess.url}`}
                style={{
                  alignSelf: 'flex-end',
                  height: '30px',
                  maxWidth: '230px',
                  minWidth: '110px',
                  padding: '0 6px 0 10px',
                  borderRadius: '8px 8px 0 0',
                  backgroundColor: isAct ? bgBar : 'transparent',
                  color: isAct ? textPrimary : textMuted,
                  fontSize: '0.72rem',
                  fontWeight: isAct ? 600 : 500,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {st === 'published' || st === 'ready_publish' || st === 'filled' ? (
                  <FiCheckCircle size={11} style={{ color: '#10B981', flexShrink: 0 }} />
                ) : st === 'error' ? (
                  <FiAlertCircle size={11} style={{ color: '#EF4444', flexShrink: 0 }} />
                ) : (
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: busy ? '#38BDF8' : isAct ? '#10B981' : '#64748B',
                      flexShrink: 0,
                    }}
                  />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                  {label}
                </span>
                {sessionList.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => handleCloseSingleTab(sess.boxId, e)}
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
                  >
                    <FiX size={10} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '2px', height: '100%', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setIsMinimized(true)}
            title="Minimize to Background"
            style={{ width: '26px', height: '26px', borderRadius: '6px', border: 'none', background: 'transparent', color: textMuted, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = hoverBg; e.currentTarget.style.color = textPrimary; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = textMuted; }}
          >
            <FiMinus size={13} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (!isMaximized) {
                savedBoundsRef.current = { ...pos, ...size };
                setPos({ x: 8, y: 8 });
                setSize({ width: window.innerWidth - 16, height: window.innerHeight - 16 });
                setIsMaximized(true);
              } else {
                setPos({ x: savedBoundsRef.current.x, y: savedBoundsRef.current.y });
                setSize({ width: savedBoundsRef.current.width, height: savedBoundsRef.current.height });
                setIsMaximized(false);
              }
            }}
            style={{ width: '26px', height: '26px', borderRadius: '6px', border: 'none', background: 'transparent', color: textMuted, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = hoverBg; e.currentTarget.style.color = textPrimary; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = textMuted; }}
          >
            {isMaximized ? <FiMinimize2 size={13} /> : <FiMaximize2 size={13} />}
          </button>
          <button
            type="button"
            onClick={handleClose}
            title="Close All Marketplace Tabs"
            style={{ width: '26px', height: '26px', borderRadius: '6px', border: 'none', background: 'transparent', color: textMuted, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(239,68,68,0.16)'; e.currentTarget.style.color = '#F87171'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = textMuted; }}
          >
            <FiX size={14} />
          </button>
        </div>
      </div>

      {/* Row 2: Navigation Header */}
      <div
        onMouseDown={handleDragStart}
        style={{
          height: '38px',
          backgroundColor: bgBar,
          borderBottom: `1px solid ${borderCol}`,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '0 10px',
          cursor: isMaximized ? 'default' : 'move',
          userSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <button type="button" onClick={() => (usingFallbackViewRef.current ? bridge?.groupViewAction : bridge?.marketplaceViewAction)?.({ boxId: activeSession.boxId, type: 'back' })?.catch?.(() => {})} style={{ width: '26px', height: '26px', borderRadius: '6px', border: 'none', background: 'transparent', color: textPrimary, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }} title="Back">
            <FiArrowLeft size={13} />
          </button>
          <button type="button" onClick={() => (usingFallbackViewRef.current ? bridge?.groupViewAction : bridge?.marketplaceViewAction)?.({ boxId: activeSession.boxId, type: 'forward' })?.catch?.(() => {})} style={{ width: '26px', height: '26px', borderRadius: '6px', border: 'none', background: 'transparent', color: textPrimary, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }} title="Forward">
            <FiArrowRight size={13} />
          </button>
          <button type="button" onClick={() => (usingFallbackViewRef.current ? bridge?.groupViewAction : bridge?.marketplaceViewAction)?.({ boxId: activeSession.boxId, type: 'reload' })?.catch?.(() => {})} style={{ width: '26px', height: '26px', borderRadius: '6px', border: 'none', background: 'transparent', color: textPrimary, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }} title="Reload">
            <FiRefreshCw size={12} />
          </button>
        </div>

        <input
          type="text"
          value={urlInput}
          onFocus={() => { urlFocusedRef.current = true; }}
          onBlur={() => { urlFocusedRef.current = false; }}
          onChange={(e) => setUrlByBox((prev) => ({ ...prev, [activeSession.boxId]: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const fn = usingFallbackViewRef.current ? bridge?.groupViewAction : bridge?.marketplaceViewAction;
              fn?.({ boxId: activeSession.boxId, type: 'goto', url: urlInput })?.catch?.(() => {});
            }
          }}
          style={{
            flex: 1,
            height: '26px',
            padding: '0 10px',
            borderRadius: '6px',
            border: `1px solid ${borderCol}`,
            backgroundColor: isDark ? '#0B0F17' : '#FFFFFF',
            color: textPrimary,
            fontSize: '0.75rem',
            outline: 'none',
          }}
        />

        {activeSession.accountLabel && (
          <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: textMuted, whiteSpace: 'nowrap' }}>
            {activeSession.accountLabel}
          </span>
        )}
      </div>

      {/* Row 3: Action Strip */}
      <div
        style={{
          height: '40px',
          backgroundColor: isDark ? '#111622' : '#F1F5F9',
          borderBottom: `1px solid ${borderCol}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          padding: '0 12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
          {stage === 'published' || stage === 'ready_publish' || stage === 'filled' ? (
            <FiCheckCircle size={13} color="#10B981" />
          ) : null}
          <span
            style={{
              fontSize: '0.72rem',
              fontWeight: 600,
              color: stage === 'error' ? '#F87171' : stage === 'idle' ? textMuted : '#10B981',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {statusMsg}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          <button
            type="button"
            disabled={isFilling}
            onClick={() => void runMarketplaceFill(activeSession)}
            style={{
              height: '28px',
              padding: '0 12px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: '#1877F2',
              color: '#FFFFFF',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: isFilling ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <FiPlay size={11} />
            <span>{isFilling ? 'Filling...' : 'Fill Marketplace Steps'}</span>
          </button>

          {stage === 'ready_publish' && (
            <button
              type="button"
              onClick={async () => {
                const res = await bridge?.marketplaceViewClickPublish?.(activeSession.boxId);
                if (res?.ok) {
                  setStageByBox((prev) => ({ ...prev, [activeSession.boxId]: 'published' }));
                  setStatusMsgByBox((prev) => ({ ...prev, [activeSession.boxId]: 'Clicked Publish on Marketplace ✓' }));
                  activeSession.onStatusUpdate?.('Published to FB Marketplace ✓', true);
                } else {
                  setStatusMsgByBox((prev) => ({ ...prev, [activeSession.boxId]: res?.error || 'Click Publish inside the browser window when ready.' }));
                }
              }}
              style={{
                height: '28px',
                padding: '0 12px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: '#10B981',
                color: '#FFFFFF',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <FiSend size={11} />
              <span>Publish Now</span>
            </button>
          )}
        </div>
      </div>

      {/* Native Embedded Browser Viewport Host or Cloud Interactive Browser */}
      <div style={{ flex: 1, backgroundColor: bgMain, position: 'relative', overflow: 'hidden' }}>
        {bridge?.isCloudBridge && (
          <CloudInteractiveViewport
            profileKey={activeSession?.profileKey || 'Default'}
            active={!isMinimized}
            onUrlChange={(nextUrl) => {
              if (!urlFocusedRef.current && nextUrl && activeSession?.boxId) {
                setUrlByBox((prev) => ({ ...prev, [activeSession.boxId]: nextUrl }));
              }
            }}
          />
        )}
      </div>

      {/* Resize Strip */}
      {!isMaximized && (
        <div
          onMouseDown={handleResizeStart}
          title="Drag to resize"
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
