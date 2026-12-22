import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FiArrowLeft, FiArrowRight, FiX } from 'react-icons/fi';
import { LayoutGroup, motion } from 'framer-motion';
import { LazyImage } from './LazyImage';
import { resolveMediaUrl } from '../../services/apiClient';

export interface OrderableImageItem {
  key: string | number;
  url: string;
  fallbackUrl?: string;
  label?: string;
  originalNumber: number;
  originalIndex: number;
}

interface ImageOrderModalProps {
  isOpen: boolean;
  isDark?: boolean;
  title?: string;
  subtitle?: string;
  images: OrderableImageItem[];
  onClose: () => void;
  onSave: (reordered: OrderableImageItem[]) => void;
}

interface DraftOrderItem extends OrderableImageItem {
  _stableId: string;
  _initialSlot: number;
}

interface ActiveDragOverlay {
  item: DraftOrderItem;
  index: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

interface DragSession {
  mode: 'mouse' | 'touch';
  active: boolean;
  stableId: string;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  timerId: number | null;
  dirty: boolean;
}

export const ImageOrderModal: React.FC<ImageOrderModalProps> = ({
  isOpen,
  isDark = true,
  title = 'Adjust Images Order',
  subtitle = 'Drag photos to reorder. Updates all connected downstream nodes.',
  images,
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState<DraftOrderItem[]>([]);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverlay, setDragOverlay] = useState<ActiveDragOverlay | null>(null);

  const draftRef = useRef<DraftOrderItem[]>(draft);
  draftRef.current = draft;

  const gridRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const sessionRef = useRef<DragSession | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const wasOpenRef = useRef(false);
  const uidCounterRef = useRef(1);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (!isOpen) {
      setDraggingId(null);
      setDragOverlay(null);
      return;
    }

    if (sessionRef.current?.active) return;

    const current = draftRef.current;
    const sameOrderUrls =
      !justOpened &&
      current.length === images.length &&
      current.every((item, idx) => item.url === images[idx]?.url);

    if (sameOrderUrls) {
      // Parent re-rendered after onSave with re-indexed originalIndex/originalNumber/key:
      // update metadata in place WITHOUT changing _stableId so Framer Motion never re-animates after drop!
      const refreshed = current.map((item, idx) => ({
        ...images[idx],
        _stableId: item._stableId,
        _initialSlot: item._initialSlot,
      }));
      draftRef.current = refreshed;
      setDraft(refreshed);
      return;
    }

    // Also handle matched multiset reorder from external update or fresh open
    const initialized: DraftOrderItem[] = images.map((item, idx) => ({
      ...item,
      _stableId: `order-card-${uidCounterRef.current++}`,
      _initialSlot: idx,
    }));
    draftRef.current = initialized;
    setDraft(initialized);
    setDraggingId(null);
    setDragOverlay(null);
  }, [isOpen, images]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey)) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, onClose]);

  const stopAutoScroll = useCallback(() => {
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
  }, []);

  const hitTestAndReorder = useCallback((clientX: number, clientY: number) => {
    const sess = sessionRef.current;
    const gridEl = gridRef.current;
    if (!sess || !sess.active || !gridEl) return;

    const gridRect = gridEl.getBoundingClientRect();
    const xInGrid = clientX - gridRect.left + gridEl.scrollLeft;
    const yInGrid = clientY - gridRect.top + gridEl.scrollTop;

    const current = draftRef.current;
    const fromIdx = current.findIndex((it) => it._stableId === sess.stableId);
    if (fromIdx === -1) return;

    let targetIdx: number | null = null;
    for (let i = 0; i < current.length; i++) {
      const el = cardRefs.current.get(current[i]._stableId);
      if (!el) continue;
      const left = el.offsetLeft;
      const top = el.offsetTop;
      const right = left + el.offsetWidth;
      const bottom = top + el.offsetHeight;
      if (xInGrid >= left && xInGrid <= right && yInGrid >= top && yInGrid <= bottom) {
        targetIdx = i;
        break;
      }
    }

    let finalIdx = fromIdx;
    if (targetIdx !== null && targetIdx !== fromIdx) {
      const next = [...current];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(targetIdx, 0, moved);
      draftRef.current = next;
      sess.dirty = true;
      setDraft(next);
      finalIdx = targetIdx;
    }

    const activeItem = draftRef.current[finalIdx];
    if (activeItem) {
      setDragOverlay({
        item: activeItem,
        index: finalIdx,
        left: clientX - sess.offsetX,
        top: clientY - sess.offsetY,
        width: sess.width,
        height: sess.height,
      });
    }
  }, []);

  const activateSession = useCallback((sess: DragSession) => {
    if (sess.active) return;
    sess.active = true;
    if (sess.timerId !== null) {
      window.clearTimeout(sess.timerId);
      sess.timerId = null;
    }
    const idx = draftRef.current.findIndex((it) => it._stableId === sess.stableId);
    const item = idx >= 0 ? draftRef.current[idx] : null;
    if (!item) {
      sessionRef.current = null;
      return;
    }
    if (sess.mode === 'touch' && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(10);
      } catch {
        // Ignore vibration permission errors
      }
    }
    setDraggingId(sess.stableId);
    setDragOverlay({
      item,
      index: idx,
      left: sess.clientX - sess.offsetX,
      top: sess.clientY - sess.offsetY,
      width: sess.width,
      height: sess.height,
    });
  }, []);

  const endDragSession = useCallback((commit: boolean) => {
    stopAutoScroll();
    const sess = sessionRef.current;
    if (!sess) return;
    if (sess.timerId !== null) {
      window.clearTimeout(sess.timerId);
      sess.timerId = null;
    }
    const wasActiveAndDirty = sess.active && sess.dirty;
    sessionRef.current = null;
    setDraggingId(null);
    setDragOverlay(null);
    if (commit && wasActiveAndDirty) {
      onSaveRef.current(draftRef.current);
    }
  }, [stopAutoScroll]);

  const scheduleAutoScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    const step = () => {
      const sess = sessionRef.current;
      const gridEl = gridRef.current;
      if (!sess || !sess.active || !gridEl) {
        scrollRafRef.current = null;
        return;
      }
      const rect = gridEl.getBoundingClientRect();
      let delta = 0;
      const edgeTop = rect.top + 68;
      const edgeBottom = rect.bottom - 88;
      if (sess.clientY < edgeTop && gridEl.scrollTop > 0) {
        delta = -Math.min(12, Math.max(3, Math.round((edgeTop - sess.clientY) / 5)));
      } else if (sess.clientY > edgeBottom && gridEl.scrollTop < gridEl.scrollHeight - gridEl.clientHeight) {
        delta = Math.min(12, Math.max(3, Math.round((sess.clientY - edgeBottom) / 5)));
      }
      if (delta !== 0) {
        gridEl.scrollTop += delta;
        hitTestAndReorder(sess.clientX, sess.clientY);
        scrollRafRef.current = requestAnimationFrame(step);
      } else {
        scrollRafRef.current = null;
      }
    };
    scrollRafRef.current = requestAnimationFrame(step);
  }, [hitTestAndReorder]);

  useEffect(() => {
    if (!isOpen) {
      endDragSession(false);
      return;
    }

    const onPointerMove = (e: PointerEvent) => {
      const sess = sessionRef.current;
      if (!sess || sess.mode !== 'mouse') return;
      sess.clientX = e.clientX;
      sess.clientY = e.clientY;
      if (!sess.active) {
        if (Math.hypot(e.clientX - sess.startX, e.clientY - sess.startY) >= 5) {
          activateSession(sess);
        } else {
          return;
        }
      }
      e.preventDefault();
      hitTestAndReorder(e.clientX, e.clientY);
      scheduleAutoScroll();
    };

    const onPointerUp = () => {
      const sess = sessionRef.current;
      if (!sess || sess.mode !== 'mouse') return;
      endDragSession(true);
    };

    const onTouchMove = (e: TouchEvent) => {
      const sess = sessionRef.current;
      if (!sess || sess.mode !== 'touch' || e.touches.length === 0) return;
      const t = e.touches[0];
      sess.clientX = t.clientX;
      sess.clientY = t.clientY;
      if (!sess.active) {
        if (Math.hypot(t.clientX - sess.startX, t.clientY - sess.startY) > 8) {
          endDragSession(false);
        }
        return;
      }
      e.preventDefault();
      hitTestAndReorder(t.clientX, t.clientY);
      scheduleAutoScroll();
    };

    const onTouchEnd = () => {
      const sess = sessionRef.current;
      if (!sess || sess.mode !== 'touch') return;
      endDragSession(true);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchEnd);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [isOpen, activateSession, endDragSession, hitTestAndReorder, scheduleAutoScroll]);

  if (!isOpen || typeof document === 'undefined') return null;

  const moveDraft = (from: number, to: number) => {
    const current = draftRef.current;
    if (to < 0 || to >= current.length || from === to) return;
    const next = [...current];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    draftRef.current = next;
    setDraft(next);
    onSave(next);
  };

  const beginMouseSession = (e: React.PointerEvent<HTMLDivElement>, stableId: string) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    sessionRef.current = {
      mode: 'mouse',
      active: false,
      stableId,
      startX: e.clientX,
      startY: e.clientY,
      clientX: e.clientX,
      clientY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      timerId: null,
      dirty: false,
    };
  };

  const beginTouchSession = (e: React.TouchEvent<HTMLDivElement>, stableId: string) => {
    if (e.touches.length !== 1) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const t = e.touches[0];
    const rect = e.currentTarget.getBoundingClientRect();
    if (sessionRef.current?.timerId) {
      window.clearTimeout(sessionRef.current.timerId);
    }
    const sess: DragSession = {
      mode: 'touch',
      active: false,
      stableId,
      startX: t.clientX,
      startY: t.clientY,
      clientX: t.clientX,
      clientY: t.clientY,
      offsetX: t.clientX - rect.left,
      offsetY: t.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      timerId: null,
      dirty: false,
    };
    sess.timerId = window.setTimeout(() => {
      if (sessionRef.current === sess) {
        activateSession(sess);
      }
    }, 140);
    sessionRef.current = sess;
  };

  return createPortal(
    <div
      className="ea-order-overlay"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 999999,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        className="ea-order-sheet"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '760px',
          maxHeight: '88vh',
          backgroundColor: isDark ? '#181A1D' : '#FFFFFF',
          borderRadius: '12px',
          border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #E2E8F0',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.65)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          className="ea-order-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            flexShrink: 0,
            borderBottom: isDark ? '1px solid rgba(255, 255, 255, 0.06)' : '1px solid #E2E8F0',
          }}
        >
          <div>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: isDark ? '#F0F6FC' : '#0F172A' }}>
              <span className="ea-desktop-only">{title} ({draft.length})</span>
              <span className="ea-mobile-only">Reorder Photos ({draft.length})</span>
            </div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.68rem', color: isDark ? '#8B949E' : '#64748B' }}>
              {subtitle}
            </div>
          </div>
          <button
            type="button"
            className="ea-order-close-btn"
            onClick={onClose}
            aria-label="Close"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: 'transparent',
              color: isDark ? '#8B949E' : '#64748B',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <FiX size={16} />
          </button>
        </div>

        {/* Scrollable Draggable Grid with live Framer Motion slot animations */}
        <div
          ref={gridRef}
          className={`ea-order-grid${draggingId !== null ? ' is-reordering' : ''}`}
          style={{
            position: 'relative',
            flex: 1,
            minHeight: 0,
            padding: '16px 18px',
            overflowY: 'auto',
            display: 'grid',
            gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
            gridAutoRows: 'max-content',
            alignContent: 'start',
            gap: '10px',
          }}
        >
          <LayoutGroup id="ea-order-grid-layout">
            {draft.map((img, idx) => {
              const isDragged = draggingId === img._stableId;
              return (
                <motion.div
                  key={img._stableId}
                  ref={(el) => {
                    if (el) cardRefs.current.set(img._stableId, el);
                    else cardRefs.current.delete(img._stableId);
                  }}
                  layout="position"
                  transition={{ type: 'spring', stiffness: 520, damping: 36, mass: 0.75 }}
                  className={`ea-order-card${isDragged ? ' is-drag-placeholder' : ''}`}
                  data-order-index={idx}
                  draggable={false}
                  onPointerDown={(e) => beginMouseSession(e, img._stableId)}
                  onTouchStart={(e) => beginTouchSession(e, img._stableId)}
                  onContextMenu={(e) => e.preventDefault()}
                  style={{
                    position: 'relative',
                    borderRadius: '8px',
                    overflow: 'hidden',
                    border: isDragged
                      ? '2px dashed #3B82F6'
                      : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                    backgroundColor: isDark ? '#25282B' : '#F8FAFC',
                    cursor: isDragged ? 'grabbing' : 'grab',
                    userSelect: 'none',
                    WebkitUserSelect: 'none',
                    WebkitTouchCallout: 'none',
                    opacity: isDragged ? 0.24 : 1,
                    transition: 'opacity 0.14s ease',
                  }}
                >
                  <div className="ea-order-thumb" style={{ width: '100%', height: '148px', position: 'relative', backgroundColor: '#181A1D', overflow: 'hidden' }}>
                    <LazyImage
                      src={resolveMediaUrl(img.url)}
                      fallbackSrc={img.fallbackUrl ? resolveMediaUrl(img.fallbackUrl) : undefined}
                      alt={img.label || `Photo #${img.originalNumber}`}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }}
                    />
                    {/* New slot badge */}
                    <span
                      className="ea-order-pos-badge"
                      style={{
                        position: 'absolute',
                        top: '4px',
                        left: '4px',
                        padding: '1px 5px',
                        borderRadius: '4px',
                        backgroundColor: '#2563EB',
                        color: '#FFFFFF',
                        fontSize: '0.6rem',
                        fontWeight: 700,
                      }}
                    >
                      <span className="ea-desktop-only">Pos {idx + 1}</span>
                      <span className="ea-mobile-only">#{idx + 1}</span>
                    </span>
                    {/* Original file number badge */}
                    <span
                      className="ea-mobile-hide-hint"
                      style={{
                        position: 'absolute',
                        top: '4px',
                        right: '4px',
                        padding: '1px 5px',
                        borderRadius: '4px',
                        backgroundColor: 'rgba(0,0,0,0.72)',
                        color: '#E2E8F0',
                        fontSize: '0.58rem',
                        fontWeight: 600,
                      }}
                    >
                      #{img.originalNumber}
                    </span>
                  </div>
                  <div
                    className="ea-order-card-controls"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '3px 5px',
                      gap: '2px',
                    }}
                  >
                    <button
                      type="button"
                      disabled={idx === 0}
                      aria-label={`Move photo ${idx + 1} left`}
                      onClick={(e) => {
                        e.stopPropagation();
                        moveDraft(idx, idx - 1);
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: idx === 0 ? 'var(--text-muted)' : (isDark ? '#E2E8F0' : '#334155'),
                        opacity: idx === 0 ? 0.3 : 0.9,
                        cursor: idx === 0 ? 'default' : 'pointer',
                        fontSize: '0.68rem',
                        padding: '0 3px',
                      }}
                    >
                      <span className="ea-desktop-only">←</span>
                      <FiArrowLeft size={15} className="ea-mobile-only" />
                    </button>
                    <span
                      className="ea-mobile-hide-hint"
                      style={{
                        fontSize: '0.56rem',
                        color: isDark ? '#8B949E' : '#64748B',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {img.label || `Photo #${img.originalNumber}`}
                    </span>
                    <button
                      type="button"
                      disabled={idx === draft.length - 1}
                      aria-label={`Move photo ${idx + 1} right`}
                      onClick={(e) => {
                        e.stopPropagation();
                        moveDraft(idx, idx + 1);
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: idx === draft.length - 1 ? 'var(--text-muted)' : (isDark ? '#E2E8F0' : '#334155'),
                        opacity: idx === draft.length - 1 ? 0.3 : 0.9,
                        cursor: idx === draft.length - 1 ? 'default' : 'pointer',
                        fontSize: '0.68rem',
                        padding: '0 3px',
                      }}
                    >
                      <span className="ea-desktop-only">→</span>
                      <FiArrowRight size={15} className="ea-mobile-only" />
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </LayoutGroup>
        </div>

        {/* Footer */}
        <div
          className="ea-order-footer"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 16px',
            borderTop: isDark ? '1px solid rgba(255, 255, 255, 0.06)' : '1px solid #E2E8F0',
            gap: '8px',
          }}
        >
          <button
            type="button"
            className="ea-order-reset-btn"
            onClick={() => {
              const resetList = [...draft].sort((a, b) => a._initialSlot - b._initialSlot);
              draftRef.current = resetList;
              setDraft(resetList);
              onSave(resetList);
            }}
            style={{
              height: '32px',
              padding: '0 12px',
              borderRadius: '6px',
              border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1',
              backgroundColor: 'transparent',
              color: isDark ? '#8B949E' : '#64748B',
              fontSize: '0.72rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <span className="ea-desktop-only">Reset Original</span>
            <span className="ea-mobile-only">Reset</span>
          </button>
          <span className="ea-mobile-hide-hint" style={{ fontSize: '0.68rem', color: isDark ? '#6E7681' : '#94A3B8' }}>
            Changes are saved automatically
          </span>
          <button
            type="button"
            className="ea-mobile-only ea-order-done-btn"
            onClick={onClose}
          >
            Done
          </button>
        </div>
      </div>

      {/* Floating lifted drag preview following finger/cursor */}
      {dragOverlay && createPortal(
        <div
          className="ea-order-drag-ghost"
          style={{
            position: 'fixed',
            left: `${dragOverlay.left}px`,
            top: `${dragOverlay.top}px`,
            width: `${dragOverlay.width}px`,
            height: `${dragOverlay.height}px`,
            zIndex: 9999999,
            pointerEvents: 'none',
            transform: 'scale(1.05)',
            borderRadius: '14px',
            overflow: 'hidden',
            boxShadow: '0 18px 42px rgba(0, 0, 0, 0.55)',
            border: '2px solid rgba(255, 255, 255, 0.85)',
            backgroundColor: isDark ? '#2C2C2E' : '#FFFFFF',
          }}
        >
          <img
            src={resolveMediaUrl(dragOverlay.item.url)}
            alt={dragOverlay.item.label || `Photo #${dragOverlay.item.originalNumber}`}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
          <span
            className="ea-order-pos-badge"
            style={{
              position: 'absolute',
              top: '8px',
              left: '8px',
              padding: '3px 9px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(10, 132, 255, 0.92)',
              color: '#FFFFFF',
              fontSize: '0.75rem',
              fontWeight: 700,
            }}
          >
            #{dragOverlay.index + 1}
          </span>
        </div>,
        document.body
      )}
    </div>,
    document.body
  );
};
