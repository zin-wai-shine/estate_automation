import React, { useEffect, useRef, useState } from 'react';
import { FiArrowLeft, FiArrowRight, FiRefreshCw, FiSearch, FiX, FiMaximize2, FiMinimize2, FiSkipForward, FiCheckCircle, FiAlertCircle } from 'react-icons/fi';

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

export interface GroupFloatingBrowserState {
  boxId: string;
  url: string;
  title?: string;
  accountLabel?: string;
  postAsType?: 'account' | 'page';
  pageId?: string;
  pageName?: string;
  runQueue?: GroupPostRunQueue;
}

interface GroupFloatingBrowserOverlayProps {
  session: GroupFloatingBrowserState;
  isDark: boolean;
  onClose: () => void;
}

export const GroupFloatingBrowserOverlay: React.FC<GroupFloatingBrowserOverlayProps> = ({
  session,
  isDark,
  onClose,
}) => {
  const getFittedBounds = () => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 820;
    const width = Math.min(1120, Math.max(520, vw - 96));
    const height = Math.min(760, Math.max(400, vh - 96));
    const x = Math.max(24, Math.round((vw - width) / 2));
    const y = Math.max(24, Math.round((vh - height) / 2));
    return { x, y, width, height };
  };

  const initialBounds = getFittedBounds();
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: initialBounds.x, y: initialBounds.y });
  const [size, setSize] = useState<{ width: number; height: number }>({ width: initialBounds.width, height: initialBounds.height });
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

  const runQueue = session.runQueue;
  const hasQueue = Boolean(runQueue && runQueue.urls.length > 0);
  const [queueIdx, setQueueIdx] = useState(0);
  const [autoPostMode, setAutoPostMode] = useState<boolean>(Boolean(runQueue?.autoPublish));
  const autoPostModeRef = useRef<boolean>(Boolean(runQueue?.autoPublish));
  const [queueStage, setQueueStage] = useState<'idle' | 'opening' | 'filling' | 'waiting_manual' | 'auto_posting' | 'posted' | 'error' | 'done'>(
    hasQueue ? 'opening' : 'idle'
  );
  const [queueMsg, setQueueMsg] = useState<string>('');
  const queueResultsRef = useRef<Array<{ url: string; status: string; error?: string }>>([]);
  const syncedBoxCookiesRef = useRef<string | null>(null);
  const [refillNonce, setRefillNonce] = useState(0);

  const activeTargetUrl = hasQueue
    ? (runQueue!.urls[Math.min(queueIdx, runQueue!.urls.length - 1)] || session.url)
    : session.url;

  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  const hasNativeView = Boolean(bridge?.groupViewOpen);
  const topChromeHeight = hasQueue ? 86 : 45;

  const getNativeBounds = (p: { x: number; y: number }, s: { width: number; height: number }) => ({
    x: Math.round(p.x + 1),
    y: Math.round(p.y + topChromeHeight),
    width: Math.max(200, Math.round(s.width - 2)),
    height: Math.max(160, Math.round(s.height - topChromeHeight - 17)), // leave 16px bottom strip for smooth corner resize handle
  });

  const recordGroupResult = (url: string, status: string, error?: string) => {
    const next = [...queueResultsRef.current.filter((r) => r.url !== url), { url, status, ...(error ? { error } : {}) }];
    queueResultsRef.current = next;
    runQueue?.onResultsChange?.(next);
  };

  const sendAction = async (payload: Record<string, any>) => {
    lastInteractionRef.current = Date.now();
    if (hasNativeView && ['back', 'forward', 'reload', 'goto'].includes(payload.type)) {
      try {
        const res = await bridge.groupViewAction(payload);
        if (res?.url && !urlFocusedRef.current) setUrlInput(res.url);
      } catch (_) {}
      return;
    }
    try {
      const res = await fetch('http://127.0.0.1:9224/group-post/interactive/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boxId: session.boxId, ...payload }),
      });
      const data = await res.json();
      if (data?.screenshot) {
        setScreenshot(data.screenshot);
      }
      if (data?.url && !urlFocusedRef.current) {
        setUrlInput(data.url);
      }
    } catch (_) {}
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

  // Close native view only on unmount
  useEffect(() => {
    if (!hasNativeView) return;
    let unsubUrl: (() => void) | null = null;
    if (bridge?.onGroupViewUrlChanged) {
      unsubUrl = bridge.onGroupViewUrlChanged((d: any) => {
        if (d?.url && !urlFocusedRef.current) setUrlInput(d.url);
      });
    }
    return () => {
      if (unsubUrl) unsubUrl();
      bridge.groupViewClose?.().catch?.(() => {});
    };
  }, [hasNativeView]);

  // Open/navigate the interactive browser (and run 1-by-1 autofill if runQueue is active)
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setErrorMsg('');
    setUrlInput(activeTargetUrl);

    if (hasNativeView) {
      (async () => {
        let cookies: any[] = [];
        if (syncedBoxCookiesRef.current !== session.boxId) {
          try {
            const cRes = await fetch(`http://127.0.0.1:9224/group-post/cookies?boxId=${encodeURIComponent(session.boxId)}`);
            const cData = await cRes.json();
            if (Array.isArray(cData?.cookies)) cookies = cData.cookies;
          } catch (_) {}
          syncedBoxCookiesRef.current = session.boxId;
        }

        if (cancelled) return;
        if (hasQueue) {
          setQueueStage('opening');
          setQueueMsg(`Opening Group ${queueIdx + 1}/${runQueue!.urls.length}...`);
        }

        try {
          const res = await bridge.groupViewOpen({
            boxId: session.boxId,
            url: activeTargetUrl,
            bounds: getNativeBounds(pos, size),
            cookies,
            postAsType: session.postAsType || runQueue?.postAsType || 'account',
            pageId: session.pageId || runQueue?.pageId || '',
            pageName: session.pageName || runQueue?.pageName || '',
          });
          if (cancelled) return;
          if (!res?.ok) {
            setErrorMsg(res?.error || 'Could not open native browser view');
            setIsLoading(false);
            if (hasQueue) {
              setQueueStage('error');
              setQueueMsg(res?.error || 'Failed to open group page');
            }
            return;
          }
          setIsLoading(false);

          if (hasQueue && bridge?.groupViewFillCurrent) {
            const imgCount = runQueue!.imageUrls.length;
            setQueueStage('filling');
            setQueueMsg(
              imgCount > 0
                ? `Attaching ${imgCount} image${imgCount === 1 ? '' : 's'} & content...`
                : 'Filling post content...'
            );

            const fillRes = await bridge.groupViewFillCurrent({
              description: runQueue!.description,
              imageUrls: runQueue!.imageUrls,
              autoPublish: autoPostModeRef.current,
              postAsType: session.postAsType || runQueue?.postAsType || 'account',
              pageId: session.pageId || runQueue?.pageId || '',
              pageName: session.pageName || runQueue?.pageName || '',
            });
            if (cancelled) return;

            if (!fillRes?.ok || fillRes?.status === 'error') {
              recordGroupResult(activeTargetUrl, 'error', fillRes?.error || 'Autofill failed');
              setQueueStage('error');
              setQueueMsg(fillRes?.error || 'Could not fill post dialog');
              return;
            }

            if (fillRes.status === 'posted') {
              recordGroupResult(activeTargetUrl, 'posted');
              if (queueIdx + 1 < runQueue!.urls.length) {
                setQueueStage('posted');
                setQueueMsg('Posted ✓ — moving to next group...');
                setTimeout(() => {
                  if (!cancelled) setQueueIdx((idx) => idx + 1);
                }, 1800);
              } else {
                setQueueStage('done');
                setQueueMsg(`Completed all ${runQueue!.urls.length} group(s) ✓`);
              }
            } else {
              recordGroupResult(activeTargetUrl, 'ready');
              setQueueStage('waiting_manual');
              setQueueMsg('Images & content ready — click Post in Facebook');
            }
          }
        } catch (err: any) {
          if (cancelled) return;
          setIsLoading(false);
          const msg = err?.message || 'Autofill interrupted';
          if (hasQueue) {
            recordGroupResult(activeTargetUrl, 'error', msg);
            setQueueStage('error');
            setQueueMsg(msg);
          } else {
            setErrorMsg(msg);
          }
        }
      })();

      return () => {
        cancelled = true;
      };
    }

    (async () => {
      try {
        const res = await fetch('http://127.0.0.1:9224/group-post/interactive/open', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            boxId: session.boxId,
            url: activeTargetUrl,
            width: Math.max(480, Math.round(size.width)),
            height: Math.max(320, Math.round(size.height - topChromeHeight)),
            postAsType: session.postAsType || runQueue?.postAsType || 'account',
            pageId: session.pageId || runQueue?.pageId || '',
            pageName: session.pageName || runQueue?.pageName || '',
          }),
        });
        const data = await res.json();
        if (!cancelled) {
          if (!data?.ok) {
            setErrorMsg(data?.error || 'Could not start interactive browser session');
          } else {
            if (data.width && data.height) setViewportDims({ width: data.width, height: data.height });
            if (data.url) setUrlInput(data.url);
          }
          setIsLoading(false);
        }
      } catch (e: any) {
        if (!cancelled) {
          setErrorMsg(e?.message || 'Companion service (:9224) unreachable');
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [session.boxId, activeTargetUrl, hasNativeView, hasQueue, queueIdx, refillNonce]);

  // Manual mode watcher: detect when user clicks Post and Facebook closes the Create Post dialog -> advance smoothly to next group
  useEffect(() => {
    if (!hasNativeView || !hasQueue || queueStage !== 'waiting_manual' || !bridge?.groupViewCheckDialog) return;
    let active = true;
    let timer: any = null;

    const poll = async () => {
      if (!active) return;
      try {
        const st = await bridge.groupViewCheckDialog();
        if (!active) return;
        if (st?.ok && st.dialogOpen === false) {
          recordGroupResult(activeTargetUrl, 'posted');
          if (queueIdx + 1 < runQueue!.urls.length) {
            setQueueStage('posted');
            setQueueMsg('Posted ✓ — moving to next group...');
            setTimeout(() => {
              if (active) setQueueIdx((idx) => idx + 1);
            }, 1500);
          } else {
            setQueueStage('done');
            setQueueMsg(`Completed all ${runQueue!.urls.length} group(s) ✓`);
          }
          return;
        }
      } catch (_) {}
      if (active) timer = setTimeout(poll, 1200);
    };

    timer = setTimeout(poll, 1500);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [hasNativeView, hasQueue, queueStage, queueIdx, activeTargetUrl]);

  const handleToggleAutoPost = async () => {
    const next = !autoPostMode;
    setAutoPostMode(next);
    autoPostModeRef.current = next;
    runQueue?.onAutoPublishChange?.(next);

    // If user switched Manual -> Auto while current group is already filled and waiting, click Post right away!
    if (next && queueStage === 'waiting_manual' && hasNativeView && bridge?.groupViewClickPost) {
      setQueueStage('auto_posting');
      setQueueMsg('Auto-posting current group...');
      const res = await bridge.groupViewClickPost();
      if (res?.status === 'posted') {
        recordGroupResult(activeTargetUrl, 'posted');
        if (hasQueue && queueIdx + 1 < runQueue!.urls.length) {
          setQueueStage('posted');
          setQueueMsg('Posted ✓ — moving to next group...');
          setTimeout(() => setQueueIdx((idx) => idx + 1), 1600);
        } else {
          setQueueStage('done');
          setQueueMsg(`Completed all ${runQueue!.urls.length} group(s) ✓`);
        }
      } else {
        setQueueStage('waiting_manual');
        setQueueMsg(res?.error || 'Post button not ready — click Post manually');
      }
    }
  };

  // Keep native Electron WebContentsView bounds synced smoothly during drag/resize/maximize
  useEffect(() => {
    if (!hasNativeView) return;
    bridge.groupViewSetBounds?.(getNativeBounds(pos, size));
  }, [pos.x, pos.y, size.width, size.height, hasNativeView, topChromeHeight]);

  // Poll live frames while open (HTTP fallback only — native Electron WebContentsView renders at native 60-120 FPS!)
  useEffect(() => {
    if (hasNativeView) return;
    let active = true;
    let timer: any = null;

    const tick = async () => {
      if (!active) return;
      try {
        const res = await fetch(
          `http://127.0.0.1:9224/group-post/interactive/frame?boxId=${encodeURIComponent(session.boxId)}`
        );
        const data = await res.json();
        if (active && data?.ok && data.screenshot) {
          setScreenshot(data.screenshot);
          if (data.width && data.height) setViewportDims({ width: data.width, height: data.height });
          if (data.url && !urlFocusedRef.current) setUrlInput(data.url);
          setIsLoading(false);
        }
      } catch (_) {}
      if (active) {
        const recentlyInteracted = Date.now() - lastInteractionRef.current < 2000;
        timer = setTimeout(tick, recentlyInteracted ? 110 : 320);
      }
    };

    timer = setTimeout(tick, 350);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [session.boxId]);

  const handleClose = () => {
    if (hasNativeView) {
      bridge.groupViewClose?.().catch?.(() => {});
    } else {
      fetch('http://127.0.0.1:9224/group-post/interactive/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boxId: session.boxId }),
      }).catch(() => {});
    }
    onClose();
  };

  const handleStartDrag = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('input, button')) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = pos.x;
    const origY = pos.y;
    const onMove = (ev: MouseEvent) => {
      const nextX = Math.max(12, Math.min(window.innerWidth - 200, origX + (ev.clientX - startX)));
      const nextY = Math.max(12, Math.min(window.innerHeight - 100, origY + (ev.clientY - startY)));
      setPos({ x: nextX, y: nextY });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = size.width;
    const origH = size.height;
    let latestW = origW;
    let latestH = origH;

    const onMove = (ev: MouseEvent) => {
      latestW = Math.max(460, Math.min(window.innerWidth - pos.x - 16, origW + (ev.clientX - startX)));
      latestH = Math.max(320, Math.min(window.innerHeight - pos.y - 16, origH + (ev.clientY - startY)));
      setSize({ width: latestW, height: latestH });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      sendAction({ type: 'resize', width: Math.round(latestW), height: Math.max(260, Math.round(latestH - 44)) });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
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
        borderRadius: '12px',
        backgroundColor: isDark ? '#181B20' : '#FFFFFF',
        border: isDark ? '1px solid rgba(255,255,255,0.14)' : '1px solid #CBD5E1',
        boxShadow: '0 22px 60px rgba(0, 0, 0, 0.55)',
        zIndex: 9990,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Sleek Draggable Top Bar matching the Live Browser Box */}
      <div
        onMouseDown={handleStartDrag}
        style={{
          height: '44px',
          minHeight: '44px',
          padding: '0 0.75rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          backgroundColor: isDark ? '#1F2328' : '#F1F5F9',
          borderBottom: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #E2E8F0',
          cursor: 'grab',
          userSelect: 'none',
        }}
      >
        <span
          style={{
            width: '9px',
            height: '9px',
            borderRadius: '50%',
            backgroundColor: errorMsg ? '#EF4444' : '#10B981',
            flexShrink: 0,
          }}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
          <button
            type="button"
            title="Back"
            onClick={() => sendAction({ type: 'back' })}
            style={{ background: 'transparent', border: 'none', color: '#9BA1A8', cursor: 'pointer', padding: '4px', display: 'flex' }}
          >
            <FiArrowLeft size={13} />
          </button>
          <button
            type="button"
            title="Forward"
            onClick={() => sendAction({ type: 'forward' })}
            style={{ background: 'transparent', border: 'none', color: '#9BA1A8', cursor: 'pointer', padding: '4px', display: 'flex' }}
          >
            <FiArrowRight size={13} />
          </button>
          <button
            type="button"
            title="Reload"
            onClick={() => sendAction({ type: 'reload' })}
            style={{ background: 'transparent', border: 'none', color: '#9BA1A8', cursor: 'pointer', padding: '4px', display: 'flex' }}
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
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.25rem 0.55rem',
            borderRadius: '6px',
            backgroundColor: isDark ? '#14171A' : '#FFFFFF',
            border: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #CBD5E1',
          }}
        >
          <FiSearch size={12} style={{ color: '#8B949E', flexShrink: 0 }} />
          <input
            type="text"
            value={urlInput}
            onFocus={() => { urlFocusedRef.current = true; }}
            onBlur={() => { urlFocusedRef.current = false; }}
            onChange={(e) => setUrlInput(e.target.value)}
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              color: isDark ? '#E6EDF3' : '#0F172A',
              fontSize: '0.75rem',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              outline: 'none',
            }}
          />
        </form>

        {session.accountLabel && (
          <span
            style={{
              fontSize: '0.625rem',
              fontWeight: 600,
              padding: '0.18rem 0.45rem',
              borderRadius: '999px',
              backgroundColor: 'rgba(16, 185, 129, 0.14)',
              color: '#10B981',
              whiteSpace: 'nowrap',
            }}
          >
            {session.accountLabel}
          </span>
        )}

        <button
          type="button"
          title={isMaximized ? 'Restore fitted size' : 'Fit full screen'}
          onClick={() => {
            if (!isMaximized) {
              savedBoundsRef.current = { x: pos.x, y: pos.y, width: size.width, height: size.height };
              const vw = window.innerWidth;
              const vh = window.innerHeight;
              const nextW = Math.max(520, vw - 32);
              const nextH = Math.max(400, vh - 32);
              setPos({ x: 16, y: 16 });
              setSize({ width: nextW, height: nextH });
              setIsMaximized(true);
              sendAction({ type: 'resize', width: Math.round(nextW), height: Math.max(300, Math.round(nextH - 44)) });
            } else {
              const prev = savedBoundsRef.current || getFittedBounds();
              setPos({ x: prev.x, y: prev.y });
              setSize({ width: prev.width, height: prev.height });
              setIsMaximized(false);
              sendAction({ type: 'resize', width: Math.round(prev.width), height: Math.max(300, Math.round(prev.height - 44)) });
            }
          }}
          style={{
            background: 'transparent',
            border: 'none',
            color: '#9BA1A8',
            cursor: 'pointer',
            padding: '4px',
            display: 'flex',
          }}
        >
          {isMaximized ? <FiMinimize2 size={14} /> : <FiMaximize2 size={14} />}
        </button>

        <button
          type="button"
          title="Close browser"
          onClick={handleClose}
          style={{
            background: 'transparent',
            border: 'none',
            color: '#9BA1A8',
            cursor: 'pointer',
            padding: '4px',
            display: 'flex',
          }}
        >
          <FiX size={16} />
        </button>
      </div>

      {/* 1-by-1 Group Post Queue Bar (Manual / Auto Post Switch + Next Group) */}
      {hasQueue && runQueue && (
        <div
          style={{
            height: '41px',
            minHeight: '41px',
            padding: '0 0.75rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.6rem',
            backgroundColor: isDark ? '#16191E' : '#F8FAFC',
            borderBottom: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #E2E8F0',
            fontSize: '0.72rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: 1 }}>
            <span
              style={{
                padding: '0.16rem 0.5rem',
                borderRadius: '999px',
                backgroundColor: 'rgba(24, 119, 242, 0.16)',
                color: '#38BDF8',
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
            >
              Group {Math.min(queueIdx + 1, runQueue.urls.length)} / {runQueue.urls.length}
            </span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                color:
                  queueStage === 'error'
                    ? '#F87171'
                    : queueStage === 'done' || queueStage === 'posted'
                      ? '#10B981'
                      : queueStage === 'waiting_manual'
                        ? '#F59E0B'
                        : isDark
                          ? '#CBD5E1'
                          : '#334155',
                fontWeight: 600,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {queueStage === 'error' && <FiAlertCircle size={13} style={{ flexShrink: 0 }} />}
              {(queueStage === 'done' || queueStage === 'posted') && <FiCheckCircle size={13} style={{ flexShrink: 0 }} />}
              {queueMsg || 'Preparing...'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
            {/* Manual / Auto Post Live Toggle */}
            <button
              type="button"
              onClick={handleToggleAutoPost}
              title={autoPostMode ? 'Auto Post is ON — clicks Post automatically' : 'Manual Post — you click Post yourself'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.2rem 0.45rem',
                borderRadius: '999px',
                border: isDark ? '1px solid rgba(255,255,255,0.12)' : '1px solid #CBD5E1',
                backgroundColor: autoPostMode ? 'rgba(16, 185, 129, 0.14)' : 'rgba(255, 255, 255, 0.04)',
                color: autoPostMode ? '#10B981' : isDark ? '#E2E8F0' : '#334155',
                fontSize: '0.6875rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <span>{autoPostMode ? 'Auto Post' : 'Manual Post'}</span>
              <div
                style={{
                  width: '28px',
                  height: '15px',
                  borderRadius: '999px',
                  backgroundColor: autoPostMode ? '#10B981' : '#4B5563',
                  padding: '2px',
                  display: 'flex',
                  justifyContent: autoPostMode ? 'flex-end' : 'flex-start',
                }}
              >
                <div style={{ width: '11px', height: '11px', borderRadius: '50%', backgroundColor: '#FFFFFF' }} />
              </div>
            </button>

            {/* Refill button */}
            {queueStage !== 'opening' && queueStage !== 'filling' && queueStage !== 'done' && (
              <button
                type="button"
                onClick={() => setRefillNonce((n) => n + 1)}
                style={{
                  padding: '0.24rem 0.55rem',
                  borderRadius: '6px',
                  border: isDark ? '1px solid rgba(255,255,255,0.12)' : '1px solid #CBD5E1',
                  backgroundColor: 'transparent',
                  color: isDark ? '#CBD5E1' : '#334155',
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Refill
              </button>
            )}

            {/* Next Group button */}
            {queueIdx + 1 < runQueue.urls.length && queueStage !== 'done' && (
              <button
                type="button"
                onClick={() => setQueueIdx((idx) => idx + 1)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  padding: '0.26rem 0.65rem',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: '#1877F2',
                  color: '#FFFFFF',
                  fontSize: '0.6875rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <span>Next Group</span>
                <FiSkipForward size={12} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Interactive Live Browser Viewport */}
      <div
        tabIndex={0}
        onClick={handleViewportClick}
        onWheel={handleViewportWheel}
        onKeyDown={handleViewportKeyDown}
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
          <div style={{ color: errorMsg ? '#F87171' : '#64748B', fontSize: '0.75rem', padding: '1rem', textAlign: 'center' }}>
            {errorMsg || (isLoading ? 'Loading native Chromium view...' : '')}
          </div>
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
          title="Drag to resize"
          style={{
            position: 'absolute',
            right: '4px',
            bottom: '4px',
            width: '18px',
            height: '18px',
            cursor: 'nwse-resize',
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
