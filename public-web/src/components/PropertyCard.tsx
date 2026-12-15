import React, { useState } from 'react';
import { Bookmark, Building2, ChevronLeft, ChevronRight } from 'lucide-react';
import type { PublicProperty } from '../types';
import { resolveImageSrc } from '../api';

interface PropertyCardProps {
  property: PublicProperty;
  isSaved: boolean;
  onToggleSave: (property: PublicProperty, e: React.MouseEvent) => void;
  onSelect: (property: PublicProperty) => void;
  compact?: boolean;
}

/**
 * Borderless Airbnb-inspired property card: rounded photo frame with overlay badge, save button,
 * subtle carousel dots, and 4 clean typography rows directly on the canvas.
 */
export const PropertyCard: React.FC<PropertyCardProps> = ({
  property,
  isSaved,
  onToggleSave,
  onSelect,
  compact = false,
}) => {
  const photos = React.useMemo(() => {
    const rawList = Array.isArray(property.images) && property.images.length > 0
      ? property.images
      : property.thumbnail_url
        ? [property.thumbnail_url]
        : [];
    return rawList.map((u) => resolveImageSrc(u)).filter(Boolean);
  }, [property.images, property.thumbnail_url]);

  const [photoIdx, setPhotoIdx] = useState(0);
  const [prevPhotoIdx, setPrevPhotoIdx] = useState<number | null>(null);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [hovered, setHovered] = useState(false);

  const activePhoto = photos[photoIdx] || photos[0] || '';
  const prevPhoto = prevPhotoIdx !== null ? photos[prevPhotoIdx] || '' : '';
  const visibleDots = Math.min(5, photos.length);
  const activeDot = photos.length <= 5
    ? photoIdx
    : Math.min(4, Math.floor((photoIdx / Math.max(1, photos.length - 1)) * 4));

  const cardTitle = React.useMemo(() => {
    const rawCondo = String(property.condo_name || '').trim();
    if (rawCondo && !rawCondo.startsWith('#')) {
      return rawCondo;
    }
    const rawTitle = String(property.title || '').trim();
    const firstSegment = rawTitle.split('|')[0]?.trim() || rawTitle;
    const atMatch = firstSegment.match(/\b(?:at|in)\s+(.+)$/i);
    if (atMatch && atMatch[1]?.trim()) {
      return atMatch[1].trim();
    }
    return firstSegment || 'Bangkok Property';
  }, [property.condo_name, property.title]);

  const locationText = [property.bts_mrt, property.district]
    .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
    .join(' · ');

  const specParts = [
    property.bedrooms === 0 ? 'Studio' : `${property.bedrooms} bed`,
    `${property.bathrooms || 1} bath`,
    property.size_sqm > 0 ? `${property.size_sqm} sqm` : '',
  ].filter(Boolean);

  const formattedNum =
    property.price && property.price > 0
      ? `${property.currency === 'THB' || !property.currency ? '฿' : `${property.currency} `}${Number(property.price).toLocaleString()}`
      : 'Price on request';

  return (
    <article
      onClick={() => onSelect(property)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        cursor: 'pointer',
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
      {/* Rounded Photo Frame */}
      <div
        style={{
          position: 'relative',
          aspectRatio: '20 / 19',
          width: '100%',
          borderRadius: '14px',
          backgroundColor: 'var(--bg-subtle)',
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        {activePhoto ? (
          <>
            {!imgLoaded && (
              <div
                className="skeleton-shimmer"
                style={{ position: 'absolute', inset: 0 }}
                aria-hidden="true"
              />
            )}
            {prevPhoto && prevPhoto !== activePhoto && (
              <img
                src={prevPhoto}
                alt=""
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
            )}
            <img
              key={activePhoto}
              src={activePhoto}
              alt={property.title}
              loading="lazy"
              decoding="async"
              onLoad={() => setImgLoaded(true)}
              onError={() => setImgLoaded(true)}
              className={prevPhoto ? 'animate-photo-fade' : undefined}
              style={{
                position: 'relative',
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                display: 'block',
                opacity: imgLoaded ? 1 : 0,
                transform: hovered ? 'scale(1.02)' : 'scale(1)',
                transition: 'opacity 0.24s ease, transform 0.3s ease',
              }}
            />
          </>
        ) : (
          <div
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-muted)',
            }}
          >
            <Building2 size={28} strokeWidth={1.5} />
          </div>
        )}

        {/* Top-Left Minimal Frosted Badge */}
        <div
          style={{
            position: 'absolute',
            top: '12px',
            left: '12px',
            display: 'flex',
            gap: '6px',
          }}
        >
          <span
            style={{
              padding: '4px 10px',
              borderRadius: '999px',
              backgroundColor: 'rgba(20, 20, 24, 0.72)',
              backdropFilter: 'blur(8px)',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 600,
              letterSpacing: '-0.005em',
            }}
          >
            {property.listing_type === 'sale' ? 'For Sale' : 'For Rent'}
          </span>
          {property.pet_friendly && (
            <span
              style={{
                padding: '4px 10px',
                borderRadius: '999px',
                backgroundColor: 'rgba(5, 150, 105, 0.86)',
                backdropFilter: 'blur(8px)',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 600,
              }}
            >
              Pet Friendly
            </span>
          )}
        </div>

        {/* Top-Right Save Icon */}
        <button
          type="button"
          aria-label={isSaved ? 'Remove from saved' : 'Save property'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSave(property, e);
          }}
          style={{
            position: 'absolute',
            top: '10px',
            right: '10px',
            width: '32px',
            height: '32px',
            borderRadius: '999px',
            border: 'none',
            backgroundColor: isSaved ? 'rgba(24, 24, 27, 0.85)' : 'rgba(20, 20, 24, 0.38)',
            backdropFilter: 'blur(6px)',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            transition: 'transform 0.14s ease, background-color 0.15s ease',
          }}
        >
          <Bookmark size={15} fill={isSaved ? '#FFFFFF' : 'none'} strokeWidth={2} />
        </button>

        {/* Subtle Hover Photo Navigation */}
        {photos.length > 1 && hovered && (
          <>
            <button
              type="button"
              aria-label="Previous photo"
              onClick={(e) => {
                e.stopPropagation();
                setPrevPhotoIdx(photoIdx);
                setPhotoIdx((i) => (i - 1 + photos.length) % photos.length);
              }}
              style={{
                position: 'absolute',
                left: '9px',
                top: '50%',
                transform: 'translateY(-50%)',
                width: '28px',
                height: '28px',
                borderRadius: '999px',
                border: '1px solid rgba(255,255,255,0.22)',
                backgroundColor: 'rgba(20, 20, 24, 0.68)',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              aria-label="Next photo"
              onClick={(e) => {
                e.stopPropagation();
                setPrevPhotoIdx(photoIdx);
                setPhotoIdx((i) => (i + 1) % photos.length);
              }}
              style={{
                position: 'absolute',
                right: '9px',
                top: '50%',
                transform: 'translateY(-50%)',
                width: '28px',
                height: '28px',
                borderRadius: '999px',
                border: '1px solid rgba(255,255,255,0.22)',
                backgroundColor: 'rgba(20, 20, 24, 0.68)',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ChevronRight size={15} />
            </button>
          </>
        )}

        {/* Bottom Centered Carousel Dots */}
        {photos.length > 1 && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              bottom: '10px',
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              pointerEvents: 'none',
            }}
          >
            {Array.from({ length: visibleDots }).map((_, dotIdx) => (
              <span
                key={dotIdx}
                style={{
                  width: dotIdx === activeDot ? '12px' : '5px',
                  height: '5px',
                  borderRadius: '999px',
                  backgroundColor: dotIdx === activeDot ? '#FFFFFF' : 'rgba(255, 255, 255, 0.55)',
                  transition: 'width 0.18s ease, background-color 0.18s ease',
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Borderless Text Stack directly on Canvas */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '3px',
          padding: '0 2px',
          flex: 1,
        }}
      >
        {/* Row 1: Condo / Project Name + Property Type */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <h3
            style={{
              margin: 0,
              fontSize: '15px',
              fontWeight: 600,
              lineHeight: 1.35,
              color: 'var(--text-primary)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              flex: 1,
            }}
          >
            {cardTitle}
          </h3>
          <span
            style={{
              fontSize: '13.5px',
              fontWeight: 500,
              color: 'var(--text-secondary)',
              textTransform: 'capitalize',
              flexShrink: 0,
              lineHeight: 1.45,
            }}
          >
            {property.property_type || 'Condo'}
          </span>
        </div>

        {/* Row 2: Location / BTS / Condo */}
        <div
          style={{
            fontSize: '14px',
            lineHeight: 1.4,
            color: 'var(--text-secondary)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            minHeight: '20px',
          }}
        >
          {locationText || 'Bangkok'}
        </div>

        {/* Row 3: Clean Specs */}
        <div
          className="tabular-nums"
          style={{
            fontSize: '14px',
            lineHeight: 1.4,
            color: 'var(--text-secondary)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {specParts.join(' · ')}
        </div>

        {/* Row 4: Price Line */}
        <div
          className="tabular-nums"
          style={{
            marginTop: '4px',
            fontSize: '15.5px',
            lineHeight: 1.35,
            color: 'var(--text-primary)',
            display: 'flex',
            alignItems: 'baseline',
            gap: '5px',
          }}
        >
          <span style={{ fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: '3px' }}>
            {formattedNum}
          </span>
          {property.price > 0 && (
            <span style={{ fontSize: '14.5px', fontWeight: 400, color: 'var(--text-secondary)' }}>
              {property.listing_type === 'rent' ? 'per month' : 'total'}
            </span>
          )}
        </div>
      </div>
    </article>
  );
};
