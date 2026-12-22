import React, { useEffect, useRef, useState } from 'react';
import { FiCornerDownLeft, FiDelete, FiX } from 'react-icons/fi';
import { apiUrl } from '../../services/apiClient';

interface CloudInteractiveViewportProps {
  profileKey?: string;
  tabId?: string;
  active?: boolean;
  onUrlChange?: (url: string, title?: string) => void;
  style?: React.CSSProperties;
}

export const CloudInteractiveViewport: React.FC<CloudInteractiveViewportProps> = ({
  profileKey = 'Default',
  tabId = '',
  active = true,
  onUrlChange,
  style,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [screenshot, setScreenshot] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>({
    width: 1080,
    height: 720,
  });
  const desiredDimsRef = useRef<{ width: number; height: number }>({ width: 1080, height: 720 });
  const lastInteractionRef = useRef<number>(0);
  const pendingWheelRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const wheelFlushingRef = useRef<boolean>(false);
  const touchStateRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);

  const [showKeyboardBar, setShowKeyboardBar] = useState<boolean>(false);
  const [mobileText, setMobileText] = useState<string>('');
  const mobileInputRef = useRef<HTMLInputElement | null>(null);
  const isTouchDevice =
    typeof window !== 'undefined' &&
    (('ontouchstart' in window) || window.innerWidth < 768);

  // Measure container and keep Playwright viewport aligned with our exact aspect ratio (zero black bars)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateDims = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 80 || rect.height < 80) return;
      const isNarrowMobile = rect.width < 560;
      const targetW = isNarrowMobile
        ? 760
        : Math.max(720, Math.min(1440, Math.round(rect.width)));
      const targetH = Math.max(
        420,
        Math.min(1360, Math.round(targetW * (rect.height / rect.width)))
      );
      desiredDimsRef.current = { width: targetW, height: targetH };
    };
    updateDims();
    const ro = new ResizeObserver(updateDims);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Poll fast CDP JPEG frames from browser-worker
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let timer: any = null;
    let failCount = 0;

    const tick = async () => {
      if (!alive) return;
      if (typeof document !== 'undefined' && document.hidden) {
        timer = setTimeout(tick, 800);
        return;
      }
      try {
        const { width, height } = desiredDimsRef.current;
        const qs = new URLSearchParams({
          profileKey: profileKey || 'Default',
          ...(tabId ? { tabId } : {}),
          width: String(width),
          height: String(height),
        });
        const resp = await fetch(apiUrl(`/api/browser-worker/insite/profile/frame?${qs.toString()}`));
        const data = await resp.json().catch(() => null);
        if (!alive) return;
        if (data?.ok && data.screenshot) {
          failCount = 0;
          setErrorMsg('');
          setScreenshot(data.screenshot);
          if (data.width && data.height) {
            setViewportDims({ width: Number(data.width), height: Number(data.height) });
          }
          if (data.url && onUrlChange) {
            onUrlChange(data.url, data.title);
          }
        } else {
          failCount += 1;
          if (failCount >= 3 && data?.error) setErrorMsg(String(data.error));
        }
      } catch (e: any) {
        failCount += 1;
        if (failCount >= 3) setErrorMsg(e?.message || 'Connecting to cloud browser...');
      }
      if (alive) {
        const recent = Date.now() - lastInteractionRef.current < 2200;
        timer = setTimeout(tick, recent ? 140 : 380);
      }
    };

    timer = setTimeout(tick, 40);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [active, profileKey, tabId]);

  const sendInteract = async (payload: Record<string, any>) => {
    lastInteractionRef.current = Date.now();
    try {
      const resp = await fetch(apiUrl('/api/browser-worker/insite/profile/interact'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileKey: profileKey || 'Default',
          tabId: tabId || '',
          ...payload,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (data?.ok && data.screenshot) {
        setScreenshot(data.screenshot);
        if (data.width && data.height) {
          setViewportDims({ width: Number(data.width), height: Number(data.height) });
        }
        if (data.url && onUrlChange) {
          onUrlChange(data.url, data.title);
        }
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
        await sendInteract({ type: 'wheel', deltaX: dx, deltaY: dy });
      }
    } finally {
      wheelFlushingRef.current = false;
    }
  };

  const mapPointToViewport = (clientX: number, clientY: number) => {
    const img = imgRef.current;
    if (!img) return null;
    const rect = img.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const relX = (clientX - rect.left) / rect.width;
    const relY = (clientY - rect.top) / rect.height;
    if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null;
    return {
      x: Math.round(relX * viewportDims.width),
      y: Math.round(relY * viewportDims.height),
    };
  };

  const handleMouseClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isTouchDevice && Date.now() - lastInteractionRef.current < 350 && touchStateRef.current === null) {
      // Avoid synthetic click after touch tap
      return;
    }
    const pt = mapPointToViewport(e.clientX, e.clientY);
    if (!pt) return;
    e.currentTarget.focus();
    void sendInteract({ type: 'click', x: pt.x, y: pt.y });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    pendingWheelRef.current.dx += e.deltaX * 1.25;
    pendingWheelRef.current.dy += e.deltaY * 1.25;
    void flushWheel();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      void sendInteract({ type: 'type', text: e.key });
    } else if (
      ['Enter', 'Backspace', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Delete'].includes(
        e.key
      )
    ) {
      e.preventDefault();
      void sendInteract({ type: 'key', key: e.key });
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStateRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      lastX: t.clientX,
      lastY: t.clientY,
      moved: false,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = touchStateRef.current;
    if (!st || e.touches.length !== 1) return;
    const t = e.touches[0];
    const totalMove = Math.hypot(t.clientX - st.startX, t.clientY - st.startY);
    if (totalMove > 7) {
      st.moved = true;
      const dx = (st.lastX - t.clientX) * 1.8;
      const dy = (st.lastY - t.clientY) * 1.8;
      st.lastX = t.clientX;
      st.lastY = t.clientY;
      pendingWheelRef.current.dx += dx;
      pendingWheelRef.current.dy += dy;
      void flushWheel();
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = touchStateRef.current;
    touchStateRef.current = null;
    if (!st || st.moved) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const pt = mapPointToViewport(t.clientX, t.clientY);
    if (pt) {
      void sendInteract({ type: 'click', x: pt.x, y: pt.y });
    }
  };

  const handleSubmitMobileText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mobileText) return;
    const val = mobileText;
    setMobileText('');
    void sendInteract({ type: 'type', text: val });
  };

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onClick={handleMouseClick}
      onWheel={handleWheel}
      onKeyDown={handleKeyDown}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        backgroundColor: '#0b0f17',
        overflow: 'hidden',
        outline: 'none',
        cursor: 'pointer',
        touchAction: 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        ...style,
      }}
    >
      {screenshot ? (
        <img
          ref={imgRef}
          src={screenshot}
          alt="Cloud Browser"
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
        <div
          style={{
            color: '#94A3B8',
            fontSize: '0.78rem',
            padding: '1rem',
            textAlign: 'center',
          }}
        >
          {errorMsg || 'Loading cloud browser page...'}
        </div>
      )}

      {/* Compact Keyboard Input Helper for Mobile Typing */}
      {isTouchDevice && !showKeyboardBar && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setShowKeyboardBar(true);
            setTimeout(() => mobileInputRef.current?.focus(), 60);
          }}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => {
            e.stopPropagation();
            e.preventDefault();
            setShowKeyboardBar(true);
            setTimeout(() => mobileInputRef.current?.focus(), 60);
          }}
          title="Type into active page field"
          style={{
            position: 'absolute',
            right: '10px',
            bottom: '10px',
            height: '32px',
            padding: '0 10px',
            borderRadius: '999px',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            backgroundColor: 'rgba(15, 23, 42, 0.85)',
            color: '#F8FAFC',
            fontSize: '0.72rem',
            fontWeight: 600,
            backdropFilter: 'blur(10px)',
            boxShadow: '0 4px 14px rgba(0, 0, 0, 0.4)',
            cursor: 'pointer',
            zIndex: 5,
          }}
        >
          ⌨ Type
        </button>
      )}

      {showKeyboardBar && (
        <form
          onSubmit={handleSubmitMobileText}
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            left: '8px',
            right: '8px',
            bottom: '8px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 8px',
            borderRadius: '10px',
            backgroundColor: 'rgba(15, 23, 42, 0.94)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)',
            zIndex: 6,
          }}
        >
          <input
            ref={mobileInputRef}
            type="text"
            value={mobileText}
            onChange={(e) => setMobileText(e.target.value)}
            placeholder="Type text to page..."
            style={{
              flex: 1,
              minWidth: 0,
              height: '30px',
              padding: '0 10px',
              borderRadius: '7px',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              color: '#FFFFFF',
              fontSize: '0.8125rem',
              outline: 'none',
            }}
          />
          <button
            type="submit"
            style={{
              height: '30px',
              padding: '0 10px',
              borderRadius: '7px',
              border: 'none',
              backgroundColor: '#2563EB',
              color: '#FFFFFF',
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Send
          </button>
          <button
            type="button"
            title="Press Enter"
            onClick={() => void sendInteract({ type: 'key', key: 'Enter' })}
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '7px',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              color: '#E2E8F0',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <FiCornerDownLeft size={13} />
          </button>
          <button
            type="button"
            title="Backspace"
            onClick={() => void sendInteract({ type: 'key', key: 'Backspace' })}
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '7px',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              color: '#E2E8F0',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <FiDelete size={13} />
          </button>
          <button
            type="button"
            title="Close keyboard bar"
            onClick={() => setShowKeyboardBar(false)}
            style={{
              width: '28px',
              height: '30px',
              borderRadius: '7px',
              border: 'none',
              backgroundColor: 'transparent',
              color: '#94A3B8',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <FiX size={14} />
          </button>
        </form>
      )}
    </div>
  );
};
