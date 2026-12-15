import React from 'react';
import { X, Bookmark, Trash2, Building2, ArrowUpRight } from 'lucide-react';
import type { PublicProperty } from '../types';
import { formatPropertyPrice, resolveImageSrc } from '../api';
import { useBodyScrollLock } from '../useBodyScrollLock';

interface SavedPropertiesModalProps {
  isOpen: boolean;
  savedProperties: PublicProperty[];
  onClose: () => void;
  onSelect: (property: PublicProperty) => void;
  onRemove: (id: number) => void;
}

export const SavedPropertiesModal: React.FC<SavedPropertiesModalProps> = ({
  isOpen,
  savedProperties,
  onClose,
  onSelect,
  onRemove,
}) => {
  useBodyScrollLock(isOpen);

  if (!isOpen) return null;

  return (
    <div
      className="animate-fade"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        backgroundColor: 'rgba(0, 0, 0, 0.38)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        className="animate-pop"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '440px',
          maxHeight: '80vh',
          backgroundColor: 'var(--bg-card)',
          borderRadius: '14px',
          border: '1px solid var(--hairline-strong)',
          boxShadow: 'var(--shadow-modal)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--hairline)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Bookmark size={17} style={{ color: 'var(--accent)' }} />
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, letterSpacing: '-0.02em' }}>
              Saved Properties ({savedProperties.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '999px',
              border: 'none',
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ padding: '14px 16px', overflowY: 'auto', overscrollBehavior: 'contain', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {savedProperties.length === 0 ? (
            <div style={{ padding: '40px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px' }}>
              No saved listings yet. Tap the bookmark icon on any property card to keep a shortlist here.
            </div>
          ) : (
            savedProperties.map((prop) => {
              const thumb = resolveImageSrc(prop.thumbnail_url || prop.images?.[0]);
              return (
                <div
                  key={prop.id}
                  onClick={() => {
                    onClose();
                    onSelect(prop);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '10px',
                    borderRadius: '16px',
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--hairline)',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      width: '72px',
                      height: '58px',
                      borderRadius: '10px',
                      backgroundColor: 'var(--bg-subtle)',
                      overflow: 'hidden',
                      flexShrink: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {thumb ? (
                      <img src={thumb} alt={prop.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <Building2 size={20} style={{ color: 'var(--text-muted)' }} />
                    )}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {prop.title}
                    </div>
                    <div className="tabular-nums" style={{ fontSize: '13px', fontWeight: 700, color: 'var(--accent)', marginTop: '2px' }}>
                      {formatPropertyPrice(prop)}
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {prop.bedrooms === 0 ? 'Studio' : `${prop.bedrooms} Bed`} · {prop.size_sqm ? `${prop.size_sqm} sqm` : prop.district}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemove(prop.id);
                      }}
                      title="Remove"
                      style={{
                        width: '30px',
                        height: '30px',
                        borderRadius: '999px',
                        border: 'none',
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--text-secondary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                    <ArrowUpRight size={15} style={{ color: 'var(--text-muted)' }} />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
