import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FiX } from 'react-icons/fi';
import { LazyImage } from './LazyImage';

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

export const ImageOrderModal: React.FC<ImageOrderModalProps> = ({
  isOpen,
  isDark = true,
  title = 'Adjust Images Order',
  subtitle = 'Drag photos to reorder. Updates all connected downstream nodes.',
  images,
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState<OrderableImageItem[]>(images);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(images);
      setDragIdx(null);
    }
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
  }, [isOpen, draft, onClose, onSave]);

  if (!isOpen || typeof document === 'undefined') return null;

  const moveDraft = (from: number, to: number) => {
    if (to < 0 || to >= draft.length || from === to) return;
    const next = [...draft];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setDraft(next);
    onSave(next);
  };

  return createPortal(
    <div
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
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '840px',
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
              {title} ({draft.length})
            </div>
            <div style={{ fontSize: '0.68rem', color: isDark ? '#8B949E' : '#64748B' }}>
              {subtitle}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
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

        {/* Scrollable 4-col Draggable Grid (prevents row squishing on 20+ photos) */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            padding: '16px 18px',
            overflowY: 'auto',
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gridAutoRows: 'max-content',
            alignContent: 'start',
            gap: '12px',
          }}
        >
          {draft.map((img, idx) => (
            <div
              key={img.key}
              draggable
              onDragStart={() => setDragIdx(idx)}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIdx !== null && dragIdx !== idx) {
                  moveDraft(dragIdx, idx);
                }
                setDragIdx(null);
              }}
              onDragEnd={() => setDragIdx(null)}
              style={{
                position: 'relative',
                borderRadius: '8px',
                overflow: 'hidden',
                border: dragIdx === idx
                  ? '2px solid #3B82F6'
                  : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                backgroundColor: isDark ? '#25282B' : '#F8FAFC',
                cursor: 'grab',
                userSelect: 'none',
                opacity: dragIdx === idx ? 0.6 : 1,
              }}
            >
              <div style={{ width: '100%', aspectRatio: '4 / 3', position: 'relative', backgroundColor: '#181A1D', overflow: 'hidden' }}>
                <LazyImage
                  src={img.url}
                  fallbackSrc={img.fallbackUrl}
                  alt={img.label || `Photo #${img.originalNumber}`}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }}
                />
                {/* New slot badge */}
                <span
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
                  Pos {idx + 1}
                </span>
                {/* Original file number badge */}
                <span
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
                  onClick={() => moveDraft(idx, idx - 1)}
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
                  ←
                </button>
                <span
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
                  onClick={() => moveDraft(idx, idx + 1)}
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
                  →
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div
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
            onClick={() => {
              const resetList = [...draft].sort((a, b) => a.originalNumber - b.originalNumber);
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
            Reset Original
          </button>
          <span style={{ fontSize: '0.68rem', color: isDark ? '#6E7681' : '#94A3B8' }}>
            Changes are saved automatically
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
};
