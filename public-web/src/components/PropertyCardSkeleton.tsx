import React from 'react';

interface PropertyCardSkeletonProps {
  compact?: boolean;
}

/**
 * Shimmer skeleton placeholder matching borderless PropertyCard geometry.
 */
export const PropertyCardSkeleton: React.FC<PropertyCardSkeletonProps> = ({ compact = false }) => {
  return (
    <div
      aria-hidden="true"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        backgroundColor: 'transparent',
        width: compact ? '252px' : '100%',
        minWidth: compact ? '252px' : undefined,
        maxWidth: compact ? '252px' : undefined,
        height: '100%',
        flexShrink: compact ? 0 : undefined,
      }}
    >
      {/* Rounded photo frame */}
      <div
        className="skeleton-shimmer"
        style={{
          aspectRatio: '20 / 19',
          width: '100%',
          borderRadius: '14px',
        }}
      />

      {/* 4 clean text rows */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '0 2px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <div className="skeleton-shimmer" style={{ width: '68%', height: '15px', borderRadius: '4px' }} />
          <div className="skeleton-shimmer" style={{ width: '20%', height: '13px', borderRadius: '4px' }} />
        </div>
        <div className="skeleton-shimmer" style={{ width: '56%', height: '13px', borderRadius: '4px' }} />
        <div className="skeleton-shimmer" style={{ width: '48%', height: '13px', borderRadius: '4px' }} />
        <div className="skeleton-shimmer" style={{ width: '44%', height: '15px', borderRadius: '4px', marginTop: '2px' }} />
      </div>
    </div>
  );
};
