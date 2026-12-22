import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FiScissors, FiX } from 'react-icons/fi';
import { LayoutGroup, motion } from 'framer-motion';
import { LazyImage } from '../../components/ui/LazyImage';
import { apiUrl, isLocalClientHost } from '../../services/apiClient';

interface DraggableImageItem {
  finalUrl?: string;
  stored_url?: string;
  source_url?: string;
  facebook_photo_id?: string | number;
  [key: string]: any;
}

interface DraftTile {
  raw: DraggableImageItem;
  _stableId: string;
  _signature: string;
}

interface ActiveTileDragOverlay {
  item: DraftTile;
  index: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

interface TileDragSession {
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

interface DraggableGetImagesGridProps {
  images: DraggableImageItem[];
  isDark: boolean;
  canReorder: boolean;
  onReorder?: (reordered: DraggableImageItem[]) => void;
  onOpenLightbox: (index: number) => void;
  onCropImage: (index: number) => void;
  onRemoveImage: (index: number) => void;
}

function getItemSignature(img: DraggableImageItem, fallbackOccurrence: number): string {
  return String(img.facebook_photo_id || img.finalUrl || img.stored_url || img.source_url || `idx-${fallbackOccurrence}`);
}

function getFallbackUrl(img: DraggableImageItem): string | undefined {
  if (img.stored_url && String(img.stored_url).startsWith('/storage')) {
    return apiUrl(String(img.stored_url));
  }
  if (img.source_url && !img.source_url.startsWith('data:') && !img.source_url.startsWith('blob:')) {
    return isLocalClientHost()
      ? `http://127.0.0.1:9224/proxy-image?url=${encodeURIComponent(img.source_url)}`
      : apiUrl(`/api/facebook-import/proxy-image?url=${encodeURIComponent(img.source_url)}`);
  }
  return undefined;
}

function findScrollableAncestor(el: HTMLElement | null): HTMLElement | null {
  let curr: HTMLElement | null = el;
  while (curr && curr !== document.body) {
    const st = getComputedStyle(curr);
    if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && curr.scrollHeight > curr.clientHeight + 2) {
      return curr;
    }
    curr = curr.parentElement;
  }
  return null;
}

export const DraggableGetImagesGrid: React.FC<DraggableGetImagesGridProps> = ({
  images,
  isDark,
  canReorder,
  onReorder,
  onOpenLightbox,
  onCropImage,
  onRemoveImage,
}) => {
  const [draft, setDraft] = useState<DraftTile[]>([]);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverlay, setDragOverlay] = useState<ActiveTileDragOverlay | null>(null);

  const draftRef = useRef<DraftTile[]>(draft);
  draftRef.current = draft;

  const gridRef = useRef<HTMLDivElement | null>(null);
  const tileRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const sessionRef = useRef<TileDragSession | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const uidCounterRef = useRef(1);

  // Preserve stable React keys when parent array reorders or re-indexes
  useEffect(() => {
    if (sessionRef.current?.active) return;

    const current = draftRef.current;
    const pool = new Map<string, DraftTile[]>();
    current.forEach((tile) => {
      const list = pool.get(tile._signature) || [];
      list.push(tile);
      pool.set(tile._signature, list);
    });

    const nextTiles: DraftTile[] = images.map((img, i) => {
      const sig = getItemSignature(img, i);
      const bucket = pool.get(sig);
      if (bucket && bucket.length > 0) {
        const reused = bucket.shift()!;
        return {
          raw: img,
          _stableId: reused._stableId,
          _signature: sig,
        };
      }
      return {
        raw: img,
        _stableId: `get-img-tile-${uidCounterRef.current++}`,
        _signature: sig,
      };
    });

    draftRef.current = nextTiles;
    setDraft(nextTiles);
  }, [images]);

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
      const el = tileRefs.current.get(current[i]._stableId);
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

    const activeTile = draftRef.current[finalIdx];
    if (activeTile) {
      setDragOverlay({
        item: activeTile,
        index: finalIdx,
        left: clientX - sess.offsetX,
        top: clientY - sess.offsetY,
        width: sess.width,
        height: sess.height,
      });
    }
  }, []);

  const activateSession = useCallback((sess: TileDragSession) => {
    if (sess.active) return;
    sess.active = true;
    if (sess.timerId !== null) {
      window.clearTimeout(sess.timerId);
      sess.timerId = null;
    }
    const idx = draftRef.current.findIndex((it) => it._stableId === sess.stableId);
    const tile = idx >= 0 ? draftRef.current[idx] : null;
    if (!tile) {
      sessionRef.current = null;
      return;
    }
    if (sess.mode === 'touch' && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(10);
      } catch {
        // Ignore vibration permission error
      }
    }
    setDraggingId(sess.stableId);
    setDragOverlay({
      item: tile,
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
    const wasActive = sess.active;
    const wasDirty = sess.dirty;
    sessionRef.current = null;
    setDraggingId(null);
    setDragOverlay(null);
    if (wasActive) {
      suppressClickUntilRef.current = performance.now() + 260;
    }
    if (commit && wasActive && wasDirty) {
      onReorderRef.current?.(draftRef.current.map((t) => t.raw));
    }
  }, [stopAutoScroll]);

  const scheduleAutoScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    const step = () => {
      const sess = sessionRef.current;
      const scrollEl = findScrollableAncestor(gridRef.current);
      if (!sess || !sess.active || !scrollEl) {
        scrollRafRef.current = null;
        return;
      }
      const rect = scrollEl.getBoundingClientRect();
      let delta = 0;
      const edgeTop = rect.top + 76;
      const edgeBottom = rect.bottom - 92;
      if (sess.clientY < edgeTop && scrollEl.scrollTop > 0) {
        delta = -Math.min(12, Math.max(3, Math.round((edgeTop - sess.clientY) / 5)));
      } else if (sess.clientY > edgeBottom && scrollEl.scrollTop < scrollEl.scrollHeight - scrollEl.clientHeight) {
        delta = Math.min(12, Math.max(3, Math.round((sess.clientY - edgeBottom) / 5)));
      }
      if (delta !== 0) {
        scrollEl.scrollTop += delta;
        hitTestAndReorder(sess.clientX, sess.clientY);
        scrollRafRef.current = requestAnimationFrame(step);
      } else {
        scrollRafRef.current = null;
      }
    };
    scrollRafRef.current = requestAnimationFrame(step);
  }, [hitTestAndReorder]);

  useEffect(() => {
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
      stopAutoScroll();
    };
  }, [activateSession, endDragSession, hitTestAndReorder, scheduleAutoScroll, stopAutoScroll]);

  const beginMouseSession = (e: React.PointerEvent<HTMLDivElement>, stableId: string) => {
    if (!canReorder || e.pointerType !== 'mouse' || e.button !== 0) return;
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
    if (!canReorder || e.touches.length !== 1) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const t = e.touches[0];
    const rect = e.currentTarget.getBoundingClientRect();
    if (sessionRef.current?.timerId) {
      window.clearTimeout(sessionRef.current.timerId);
    }
    const sess: TileDragSession = {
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
    }, 150);
    sessionRef.current = sess;
  };

  return (
    <>
      <div
        ref={gridRef}
        className={`ea-get-images-grid${draggingId !== null ? ' is-reordering' : ''}`}
        style={{
          position: 'relative',
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gridAutoRows: 'max-content',
          gap: '8px',
          maxHeight: '360px',
          overflowY: 'auto',
          padding: '10px',
        }}
      >
        <LayoutGroup id="ea-get-images-grid-layout">
          {draft.map((tile, i) => {
            const img = tile.raw;
            const isDragged = draggingId === tile._stableId;
            return (
              <motion.div
                key={tile._stableId}
                ref={(el) => {
                  if (el) tileRefs.current.set(tile._stableId, el);
                  else tileRefs.current.delete(tile._stableId);
                }}
                layout="position"
                transition={{ type: 'spring', stiffness: 520, damping: 36, mass: 0.75 }}
                className={`ea-get-images-tile${isDragged ? ' is-drag-placeholder' : ''}`}
                data-tile-index={i}
                draggable={false}
                onPointerDown={(e) => beginMouseSession(e, tile._stableId)}
                onTouchStart={(e) => beginTouchSession(e, tile._stableId)}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => {
                  if (performance.now() < suppressClickUntilRef.current) return;
                  onOpenLightbox(i);
                }}
                style={{
                  position: 'relative',
                  width: '100%',
                  paddingTop: '100%',
                  borderRadius: '6px',
                  overflow: 'hidden',
                  cursor: canReorder ? (isDragged ? 'grabbing' : 'grab') : 'pointer',
                  backgroundColor: isDark ? '#181A1D' : '#F1F5F9',
                  border: isDragged
                    ? '2px dashed #326EE6'
                    : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #E2E8F0'),
                  opacity: isDragged ? 0.24 : 1,
                  transition: 'border-color 0.15s ease, opacity 0.14s ease',
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                  WebkitTouchCallout: 'none',
                }}
              >
                <div style={{ position: 'absolute', inset: 0 }}>
                  <LazyImage
                    src={img.finalUrl || ''}
                    fallbackSrc={getFallbackUrl(img)}
                    alt={`Photo ${i + 1}`}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      display: 'block',
                      pointerEvents: 'none',
                    }}
                  />
                  <div
                    className="ea-get-images-idx"
                    style={{
                      position: 'absolute',
                      bottom: '4px',
                      left: '4px',
                      fontSize: '0.5625rem',
                      fontWeight: 600,
                      padding: '1px 5px',
                      borderRadius: '4px',
                      backgroundColor: 'rgba(0, 0, 0, 0.65)',
                      backdropFilter: 'blur(4px)',
                      color: '#FFFFFF',
                      lineHeight: 1.3,
                      pointerEvents: 'none',
                    }}
                  >
                    #{i + 1}
                  </div>
                  {canReorder && (
                    <button
                      type="button"
                      className="ea-get-images-corner-btn"
                      draggable={false}
                      title={`Crop & cut new photo from #${i + 1}`}
                      aria-label={`Crop photo #${i + 1}`}
                      onMouseDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        onCropImage(i);
                      }}
                      style={{
                        position: 'absolute',
                        top: '4px',
                        left: '4px',
                        width: '20px',
                        height: '20px',
                        borderRadius: '999px',
                        border: '1px solid rgba(255, 255, 255, 0.25)',
                        backgroundColor: 'rgba(15, 23, 42, 0.75)',
                        backdropFilter: 'blur(4px)',
                        color: '#FFFFFF',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 0,
                        cursor: 'pointer',
                        transition: 'background-color 0.15s ease, border-color 0.15s ease',
                        zIndex: 2,
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.92)';
                        e.currentTarget.style.color = '#111113';
                        e.currentTarget.style.borderColor = '#FFFFFF';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'rgba(15, 23, 42, 0.75)';
                        e.currentTarget.style.color = '#FFFFFF';
                        e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.25)';
                      }}
                    >
                      <FiScissors size={10} />
                    </button>
                  )}
                  {canReorder && (
                    <button
                      type="button"
                      className="ea-get-images-corner-btn"
                      draggable={false}
                      title={`Remove photo #${i + 1} (won't pass to next nodes)`}
                      aria-label={`Remove photo #${i + 1}`}
                      onMouseDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        onRemoveImage(i);
                      }}
                      style={{
                        position: 'absolute',
                        top: '4px',
                        right: '4px',
                        width: '20px',
                        height: '20px',
                        borderRadius: '999px',
                        border: '1px solid rgba(255, 255, 255, 0.25)',
                        backgroundColor: 'rgba(15, 23, 42, 0.75)',
                        backdropFilter: 'blur(4px)',
                        color: '#FFFFFF',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 0,
                        cursor: 'pointer',
                        transition: 'background-color 0.15s ease, border-color 0.15s ease',
                        zIndex: 2,
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = '#EF4444';
                        e.currentTarget.style.borderColor = '#FCA5A5';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'rgba(15, 23, 42, 0.75)';
                        e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.25)';
                      }}
                    >
                      <FiX size={11} />
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </LayoutGroup>
      </div>

      {/* Floating full-card lifted preview following finger/cursor */}
      {dragOverlay && typeof document !== 'undefined' && createPortal(
        <div
          className="ea-get-images-drag-ghost"
          style={{
            position: 'fixed',
            left: `${dragOverlay.left}px`,
            top: `${dragOverlay.top}px`,
            width: `${dragOverlay.width}px`,
            height: `${dragOverlay.height}px`,
            zIndex: 9999999,
            pointerEvents: 'none',
            transform: 'scale(1.06)',
            borderRadius: '14px',
            overflow: 'hidden',
            boxShadow: '0 20px 44px rgba(0, 0, 0, 0.56)',
            border: '2px solid rgba(255, 255, 255, 0.85)',
            backgroundColor: isDark ? '#2C2C2E' : '#FFFFFF',
          }}
        >
          <img
            src={dragOverlay.item.raw.finalUrl || getFallbackUrl(dragOverlay.item.raw) || ''}
            alt={`Photo ${dragOverlay.index + 1}`}
            referrerPolicy="no-referrer"
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
          <span
            style={{
              position: 'absolute',
              bottom: '8px',
              left: '8px',
              padding: '2px 8px',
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
    </>
  );
};
