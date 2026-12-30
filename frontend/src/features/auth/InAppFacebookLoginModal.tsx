import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { FiRefreshCw, FiX, FiCheckCircle, FiLock } from 'react-icons/fi';

export interface InAppFbOverlayResult {
  connected: boolean;
  cUser: string;
  closed?: boolean;
  error?: string;
}

interface InAppFacebookLoginModalProps {
  isOpen: boolean;
  profileKey: string;
  profileName: string;
  onComplete: (result: InAppFbOverlayResult) => void;
}

/**
 * Embedded WebContentsView sign-in modal inside the main Bave Electron window.
 * Keeps Facebook authentication inside the active window (safe in macOS Full Screen).
 */
export const InAppFacebookLoginModal: React.FC<InAppFacebookLoginModalProps> = ({
  isOpen,
  profileKey,
  profileName,
  onComplete,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const completedRef = useRef(false);
  const activeSessionIdRef = useRef<number | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const [currentUrl, setCurrentUrl] = useState('https://www.facebook.com/');
  const [isLoading, setIsLoading] = useState(true);
  const [connectedUser, setConnectedUser] = useState('');
  const [loadError, setLoadError] = useState('');
  const [isClosing, setIsClosing] = useState(false);

  const measureBounds = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width < 100 || rect.height < 100) return null;
    return {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
  }, []);

  const syncBounds = useCallback(() => {
    const bridge = (window as any).electronInsiteBridge;
    if (!bridge?.insiteFbOverlaySetBounds) return;
    const b = measureBounds();
    if (b) {
      bridge.insiteFbOverlaySetBounds(b).catch(() => {});
    }
  }, [measureBounds]);

  const finishModal = useCallback(async (override?: Partial<InAppFbOverlayResult>) => {
    if (completedRef.current) return;
    completedRef.current = true;
    setIsClosing(true);
    const bridge = (window as any).electronInsiteBridge;
    let res: any = null;
    try {
      if (bridge?.insiteFbOverlayClose) {
        res = await bridge.insiteFbOverlayClose();
      }
    } catch (_) {}
    onCompleteRef.current({
      connected: Boolean(override?.connected ?? res?.connected),
      cUser: String(override?.cUser ?? res?.cUser ?? ''),
      closed: Boolean(override?.closed ?? true),
      error: override?.error,
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const bridge = (window as any).electronInsiteBridge;
    if (!bridge?.insiteFbOverlayOpen) {
      onCompleteRef.current({
        connected: false,
        cUser: '',
        error: 'Embedded sign-in overlay is unavailable.',
      });
      return;
    }

    completedRef.current = false;
    activeSessionIdRef.current = null;
    setIsClosing(false);
    setLoadError('');
    setConnectedUser('');
    setIsLoading(true);
    setCurrentUrl('https://www.facebook.com/');

    let unsub: (() => void) | null = null;
    let rafId = 0;
    let resizeObs: ResizeObserver | null = null;
    let disposed = false;

    if (typeof bridge.onInsiteFbOverlayEvent === 'function') {
      unsub = bridge.onInsiteFbOverlayEvent((ev: any) => {
        if (disposed || completedRef.current) return;
        if (activeSessionIdRef.current && ev?.sessionId && ev.sessionId !== activeSessionIdRef.current) {
          return;
        }
        if (ev?.type === 'state') {
          if (typeof ev.url === 'string' && ev.url) setCurrentUrl(ev.url);
          if (typeof ev.loading === 'boolean') setIsLoading(ev.loading);
          if (typeof ev.error === 'string') setLoadError(ev.error);
          if (ev.connected && ev.cUser) setConnectedUser(String(ev.cUser));
        } else if (ev?.type === 'connected') {
          finishModal({
            connected: true,
            cUser: String(ev.cUser || ''),
            closed: false,
          });
        }
      });
    }

    const startOverlay = async () => {
      await new Promise((r) => {
        rafId = requestAnimationFrame(() => requestAnimationFrame(() => r(null)));
      });
      if (disposed || completedRef.current) return;
      const bounds = measureBounds() || { x: 120, y: 120, width: 840, height: 600 };
      try {
        const opened = await bridge.insiteFbOverlayOpen({
          profileKey,
          profileName,
          bounds,
        });
        if (disposed) {
          bridge.insiteFbOverlayClose?.().catch(() => {});
          return;
        }
        if (!opened?.ok) {
          finishModal({
            connected: false,
            cUser: '',
            error: opened?.error || 'Could not start Facebook overlay.',
          });
          return;
        }
        activeSessionIdRef.current = opened.sessionId || null;
        syncBounds();
      } catch (e: any) {
        if (!disposed) {
          finishModal({
            connected: false,
            cUser: '',
            error: e?.message || 'Failed to launch Facebook sign-in.',
          });
        }
      }
    };

    startOverlay();

    if (viewportRef.current && typeof ResizeObserver !== 'undefined') {
      resizeObs = new ResizeObserver(() => syncBounds());
      resizeObs.observe(viewportRef.current);
    }
    window.addEventListener('resize', syncBounds);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        finishModal({ closed: true });
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObs?.disconnect();
      window.removeEventListener('resize', syncBounds);
      window.removeEventListener('keydown', onKeyDown);
      unsub?.();
      if (!completedRef.current) {
        bridge.insiteFbOverlayClose?.().catch(() => {});
      }
    };
  }, [isOpen, profileKey, profileName, finishModal, measureBounds, syncBounds]);

  if (!isOpen || typeof document === 'undefined') return null;

  const displayHost = (() => {
    try {
      return new URL(currentUrl).hostname || 'www.facebook.com';
    } catch {
      return 'www.facebook.com';
    }
  })();

  return createPortal(
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 100020,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '980px',
          height: '84vh',
          minHeight: '480px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          backgroundColor: 'var(--bg-secondary)',
          border: '1px solid var(--border-color)',
          borderRadius: '18px',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.48)',
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            padding: '12px 16px',
            flexShrink: 0,
            borderBottom: '1px solid var(--border-color)',
            backgroundColor: 'var(--bg-primary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '28px',
                height: '28px',
                borderRadius: '9999px',
                flexShrink: 0,
                backgroundColor: '#1877F2',
                color: '#FFFFFF',
                fontWeight: 700,
                fontSize: '0.9375rem',
              }}
            >
              f
            </span>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: '0.875rem',
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Facebook Sign In · {profileName}
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '0.6875rem',
                  color: 'var(--text-muted)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                <FiLock size={10} style={{ flexShrink: 0 }} />
                <span>{displayHost}</span>
                {isLoading && <span>· Loading...</span>}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            {connectedUser && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 10px',
                  borderRadius: '9999px',
                  fontSize: '0.75rem',
                  fontWeight: 500,
                  backgroundColor: 'rgba(16, 185, 129, 0.14)',
                  color: '#10B981',
                  border: '1px solid rgba(16, 185, 129, 0.28)',
                }}
              >
                <FiCheckCircle size={12} />
                FB #{connectedUser}
              </span>
            )}

            <button
              type="button"
              onClick={() => (window as any).electronInsiteBridge?.insiteFbOverlayReload?.()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '9999px',
                fontSize: '0.75rem',
                fontWeight: 500,
                backgroundColor: 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
                cursor: 'pointer',
              }}
              title="Reload Facebook"
            >
              <FiRefreshCw size={12} />
              Reload
            </button>

            <button
              type="button"
              disabled={isClosing}
              onClick={() => finishModal({ closed: true })}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '9999px',
                fontSize: '0.75rem',
                fontWeight: 600,
                backgroundColor: connectedUser ? '#0A84FF' : 'var(--bg-secondary)',
                color: connectedUser ? '#FFFFFF' : 'var(--text-primary)',
                border: connectedUser ? '1px solid #0A84FF' : '1px solid var(--border-color)',
                cursor: 'pointer',
              }}
            >
              {connectedUser ? (
                <>
                  <FiCheckCircle size={12} />
                  Done
                </>
              ) : (
                <>
                  <FiX size={13} />
                  Close
                </>
              )}
            </button>
          </div>
        </div>

        {/* Optional Load Warning Banner */}
        {loadError && (
          <div
            style={{
              padding: '6px 16px',
              fontSize: '0.75rem',
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: 'rgba(239, 68, 68, 0.12)',
              color: '#F87171',
              borderBottom: '1px solid rgba(239, 68, 68, 0.25)',
            }}
          >
            <span>Load issue: {loadError}</span>
          </div>
        )}

        {/* Native WebContentsView Mount Surface */}
        <div
          ref={viewportRef}
          style={{
            flex: 1,
            width: '100%',
            minHeight: '240px',
            position: 'relative',
            backgroundColor: '#ffffff',
          }}
        />
      </div>
    </div>,
    document.body
  );
};
