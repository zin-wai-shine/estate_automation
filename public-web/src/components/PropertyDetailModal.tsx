import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  Share2,
  Check,
  MapPin,
  BedDouble,
  Bath,
  Maximize2,
  Layers,
  Building2,
  Phone,
  MessageCircle,
  Send,
  Expand,
} from 'lucide-react';
import type { PublicProperty } from '../types';
import { formatPropertyPrice, resolveImageSrc, submitPropertyInquiry } from '../api';
import { useBodyScrollLock } from '../useBodyScrollLock';

interface PropertyDetailModalProps {
  property: PublicProperty | null;
  isSaved: boolean;
  onToggleSave: (property: PublicProperty) => void;
  onClose: () => void;
}

export const PropertyDetailModal: React.FC<PropertyDetailModalProps> = ({
  property,
  isSaved,
  onToggleSave,
  onClose,
}) => {
  const [photoIdx, setPhotoIdx] = useState(0);
  const [prevPhotoIdx, setPrevPhotoIdx] = useState<number | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const thumbRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const didSwipeRef = useRef(false);
  const wheelLockUntilRef = useRef(0);

  // Quick inquiry form
  const [inqName, setInqName] = useState('');
  const [inqContact, setInqContact] = useState('');
  const [inqMessage, setInqMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [inqFeedback, setInqFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  useBodyScrollLock(Boolean(property));

  useEffect(() => {
    setPhotoIdx(0);
    setPrevPhotoIdx(null);
    setLightboxOpen(false);
    setInqFeedback(null);
    setInqMessage('');
  }, [property?.id]);

  const images = (property?.images && property.images.length > 0
    ? property.images
    : property?.thumbnail_url
      ? [property.thumbnail_url]
      : []
  )
    .map(resolveImageSrc)
    .filter(Boolean);

  const goToPhoto = (nextIndex: number) => {
    if (images.length === 0) return;
    const bounded = ((nextIndex % images.length) + images.length) % images.length;
    if (bounded === photoIdx) return;
    setPrevPhotoIdx(photoIdx);
    setPhotoIdx(bounded);
    thumbRefs.current[bounded]?.scrollIntoView({
      block: 'nearest',
      inline: 'center',
      behavior: 'smooth',
    });
  };

  // Preload adjacent images silently so switching in place is instant with zero flicker
  useEffect(() => {
    if (images.length <= 1) return;
    const prevUrl = images[(photoIdx - 1 + images.length) % images.length];
    const nextUrl = images[(photoIdx + 1) % images.length];
    [prevUrl, nextUrl].forEach((url) => {
      if (!url) return;
      const pre = new Image();
      pre.src = url;
    });
  }, [photoIdx, images]);

  const handleSwipeStart = (x: number, y: number) => {
    pointerStartRef.current = { x, y };
    didSwipeRef.current = false;
  };

  const handleSwipeEnd = (x: number, y: number) => {
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (!start || images.length <= 1) return;
    const dx = x - start.x;
    const dy = y - start.y;
    if (Math.abs(dx) >= 34 && Math.abs(dx) > Math.abs(dy)) {
      didSwipeRef.current = true;
      goToPhoto(dx < 0 ? photoIdx + 1 : photoIdx - 1);
    }
  };

  const handleHorizontalWheelStep = (e: React.WheelEvent) => {
    if (images.length <= 1) return;
    if (Math.abs(e.deltaX) > 20 && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      e.preventDefault();
      const now = Date.now();
      if (now < wheelLockUntilRef.current) return;
      wheelLockUntilRef.current = now + 320;
      goToPhoto(e.deltaX > 0 ? photoIdx + 1 : photoIdx - 1);
    }
  };

  useEffect(() => {
    if (!property) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxOpen) setLightboxOpen(false);
        else onClose();
      }
      if (e.key === 'ArrowRight' && images.length > 1) {
        goToPhoto(photoIdx + 1);
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        goToPhoto(photoIdx - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [property, lightboxOpen, onClose, photoIdx, images.length]);

  if (!property) return null;

  const activeImg = images[photoIdx] || images[0] || '';
  const prevImg = prevPhotoIdx !== null ? images[prevPhotoIdx] || '' : '';
  const visibleDots = Math.min(5, images.length);
  const activeDot = images.length <= 5
    ? photoIdx
    : Math.min(4, Math.floor((photoIdx / Math.max(1, images.length - 1)) * 4));
  const cleanCondo =
    property.condo_name && !property.condo_name.trim().startsWith('#')
      ? property.condo_name.trim()
      : '';

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}?property=${encodeURIComponent(property.slug)}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: property.title,
          text: `${property.title} — ${formatPropertyPrice(property)}`,
          url: shareUrl,
        });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {}
  };

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inqName.trim() || !inqContact.trim()) return;
    setIsSending(true);
    setInqFeedback(null);
    try {
      const res = await submitPropertyInquiry({
        property_id: property.id,
        property_slug: property.slug,
        name: inqName.trim(),
        contact: inqContact.trim(),
        message: inqMessage.trim() || `Interested in ${property.title}`,
      });
      setInqFeedback({ ok: true, msg: res.message });
      setInqName('');
      setInqContact('');
      setInqMessage('');
    } catch (err: any) {
      setInqFeedback({ ok: false, msg: err?.message || 'Could not send request' });
    } finally {
      setIsSending(false);
    }
  };

  const isMobileViewport = typeof window !== 'undefined' && window.innerWidth <= 768;

  return (
    <>
      <div
        className="animate-fade"
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 80,
          backgroundColor: 'rgba(0, 0, 0, 0.38)',
          display: 'flex',
          alignItems: isMobileViewport ? 'flex-end' : 'center',
          justifyContent: 'center',
          padding: isMobileViewport ? '0' : '20px',
        }}
      >
        <div
          className={isMobileViewport ? 'animate-sheet' : 'animate-pop'}
          onClick={(e) => e.stopPropagation()}
          style={{
            width: '100%',
            maxWidth: '860px',
            maxHeight: isMobileViewport ? '92vh' : '88vh',
            backgroundColor: 'var(--bg-card)',
            borderRadius: isMobileViewport ? '16px 16px 0 0' : '14px',
            border: '1px solid var(--hairline-strong)',
            boxShadow: 'var(--shadow-modal)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Top Bar */}
          <div
            style={{
              padding: '14px 18px',
              borderBottom: '1px solid var(--hairline)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <span
                style={{
                  padding: '4px 10px',
                  borderRadius: '999px',
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                {property.listing_type === 'sale' ? 'For Sale' : 'For Rent'}
              </span>
              {property.listing_code && (
                <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>
                  {property.listing_code}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                onClick={handleShare}
                style={{
                  height: '34px',
                  padding: '0 12px',
                  borderRadius: '999px',
                  border: '1px solid var(--hairline)',
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-primary)',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                }}
              >
                {copiedLink ? <Check size={14} style={{ color: 'var(--green)' }} /> : <Share2 size={14} />}
                <span>{copiedLink ? 'Copied' : 'Share'}</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleSave(property)}
                style={{
                  height: '32px',
                  padding: '0 11px',
                  borderRadius: '8px',
                  border: '1px solid var(--hairline)',
                  backgroundColor: isSaved ? 'var(--accent)' : 'var(--bg-card)',
                  color: isSaved ? 'var(--accent-fg)' : 'var(--text-primary)',
                  fontSize: '12px',
                  fontWeight: 500,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  cursor: 'pointer',
                }}
              >
                <Bookmark size={14} fill={isSaved ? '#FFFFFF' : 'none'} />
                <span>{isSaved ? 'Saved' : 'Save'}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                style={{
                  width: '34px',
                  height: '34px',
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
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div style={{ overflowY: 'auto', overscrollBehavior: 'contain', padding: '18px 20px 26px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Photo Carousel */}
            {images.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div
                  onTouchStart={(e) => {
                    const t = e.touches[0];
                    if (t) handleSwipeStart(t.clientX, t.clientY);
                  }}
                  onTouchEnd={(e) => {
                    const t = e.changedTouches[0];
                    if (t) handleSwipeEnd(t.clientX, t.clientY);
                  }}
                  onPointerDown={(e) => {
                    if (e.pointerType === 'mouse') handleSwipeStart(e.clientX, e.clientY);
                  }}
                  onPointerUp={(e) => {
                    if (e.pointerType === 'mouse') handleSwipeEnd(e.clientX, e.clientY);
                  }}
                  onWheel={handleHorizontalWheelStep}
                  onClick={() => {
                    if (didSwipeRef.current) {
                      didSwipeRef.current = false;
                      return;
                    }
                    setLightboxOpen(true);
                  }}
                  style={{
                    position: 'relative',
                    aspectRatio: isMobileViewport ? '4 / 3' : '16 / 9',
                    maxHeight: '420px',
                    borderRadius: '18px',
                    backgroundColor: 'var(--bg-subtle)',
                    overflow: 'hidden',
                    cursor: 'zoom-in',
                    touchAction: 'pan-y',
                    userSelect: 'none',
                  }}
                >
                  {/* In-place Two-Layer Smooth Dissolve (zero panning blur or flash) */}
                  {prevImg && prevImg !== activeImg && (
                    <img
                      src={prevImg}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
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
                    key={`hero-${photoIdx}-${activeImg}`}
                    src={activeImg}
                    alt={`${property.title} photo ${photoIdx + 1}`}
                    draggable={false}
                    className={prevImg ? 'animate-photo-fade' : undefined}
                    style={{
                      position: 'relative',
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      display: 'block',
                    }}
                  />

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxOpen(true);
                    }}
                    aria-label="Expand photo"
                    style={{
                      position: 'absolute',
                      top: '12px',
                      right: '12px',
                      width: '34px',
                      height: '34px',
                      borderRadius: '999px',
                      border: '1px solid rgba(255,255,255,0.2)',
                      backgroundColor: 'rgba(15, 15, 18, 0.56)',
                      backdropFilter: 'blur(12px)',
                      color: '#FFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <Expand size={15} />
                  </button>

                  {images.length > 1 && (
                    <>
                      <button
                        type="button"
                        aria-label="Previous photo"
                        onClick={(e) => {
                          e.stopPropagation();
                          goToPhoto(photoIdx - 1);
                        }}
                        style={{
                          position: 'absolute',
                          left: '12px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          width: '36px',
                          height: '36px',
                          borderRadius: '999px',
                          border: '1px solid rgba(255,255,255,0.22)',
                          backgroundColor: 'rgba(15,15,18,0.6)',
                          backdropFilter: 'blur(12px)',
                          color: '#FFF',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <ChevronLeft size={18} />
                      </button>
                      <button
                        type="button"
                        aria-label="Next photo"
                        onClick={(e) => {
                          e.stopPropagation();
                          goToPhoto(photoIdx + 1);
                        }}
                        style={{
                          position: 'absolute',
                          right: '12px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          width: '36px',
                          height: '36px',
                          borderRadius: '999px',
                          border: '1px solid rgba(255,255,255,0.22)',
                          backgroundColor: 'rgba(15,15,18,0.6)',
                          backdropFilter: 'blur(12px)',
                          color: '#FFF',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <ChevronRight size={18} />
                      </button>

                      {/* Bottom Centered Pill Pagination Dots */}
                      <div
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          bottom: '14px',
                          left: '50%',
                          transform: 'translateX(-50%)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '5px 9px',
                          borderRadius: '999px',
                          backgroundColor: 'rgba(15, 15, 18, 0.42)',
                          backdropFilter: 'blur(8px)',
                          pointerEvents: 'none',
                        }}
                      >
                        {Array.from({ length: visibleDots }).map((_, dotIdx) => (
                          <span
                            key={dotIdx}
                            style={{
                              width: dotIdx === activeDot ? '16px' : '6px',
                              height: '6px',
                              borderRadius: '999px',
                              backgroundColor: dotIdx === activeDot ? '#FFFFFF' : 'rgba(255, 255, 255, 0.55)',
                              transition: 'width 0.18s ease, background-color 0.18s ease',
                            }}
                          />
                        ))}
                      </div>

                      <span
                        className="tabular-nums"
                        style={{
                          position: 'absolute',
                          bottom: '12px',
                          right: '12px',
                          padding: '4px 10px',
                          borderRadius: '999px',
                          backgroundColor: 'rgba(15,15,18,0.68)',
                          color: '#FFF',
                          fontSize: '12px',
                          fontWeight: 600,
                        }}
                      >
                        {photoIdx + 1} / {images.length}
                      </span>
                    </>
                  )}
                </div>

                {images.length > 1 && (
                  <div className="no-scrollbar" style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '2px' }}>
                    {images.map((im, idx) => (
                      <button
                        key={`${im}-${idx}`}
                        ref={(el) => {
                          thumbRefs.current[idx] = el;
                        }}
                        type="button"
                        onClick={() => goToPhoto(idx)}
                        style={{
                          width: '74px',
                          height: '52px',
                          borderRadius: '10px',
                          padding: 0,
                          overflow: 'hidden',
                          border: idx === photoIdx ? '2px solid var(--accent)' : '1px solid var(--hairline)',
                          opacity: idx === photoIdx ? 1 : 0.65,
                          cursor: 'pointer',
                          flexShrink: 0,
                          background: 'none',
                        }}
                      >
                        <img src={im} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Main Info + Contact Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
                gap: '20px',
                alignItems: 'start',
              }}
            >
              {/* Left: Title, Price, Specs, Description */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <div
                    className="tabular-nums"
                    style={{
                      fontSize: '27px',
                      fontWeight: 700,
                      letterSpacing: '-0.02em',
                      lineHeight: 1.2,
                      color: 'var(--text-primary)',
                    }}
                  >
                    {formatPropertyPrice(property)}
                  </div>
                  <h2
                    style={{
                      margin: '6px 0 0',
                      fontSize: '21px',
                      fontWeight: 600,
                      letterSpacing: '-0.015em',
                      lineHeight: 1.38,
                      color: 'var(--text-primary)',
                    }}
                  >
                    {property.title}
                  </h2>
                  {(cleanCondo || property.bts_mrt || property.district) && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        marginTop: '8px',
                        fontSize: '14.5px',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <MapPin size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                      <span>
                        {[cleanCondo, property.bts_mrt, property.district].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx).join(' · ')}
                      </span>
                    </div>
                  )}
                </div>

                {/* Spec Grid */}
                <div
                  className="tabular-nums"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: '10px',
                  }}
                >
                  {[
                    { icon: BedDouble, label: 'Bedrooms', value: property.bedrooms === 0 ? 'Studio' : String(property.bedrooms) },
                    { icon: Bath, label: 'Bathrooms', value: String(property.bathrooms || 1) },
                    { icon: Maximize2, label: 'Living Area', value: property.size_sqm > 0 ? `${property.size_sqm} sqm` : 'Unspecified' },
                    { icon: Layers, label: 'Floor', value: property.floor || 'Unspecified' },
                    { icon: Building2, label: 'Type', value: property.property_type || 'Condo' },
                    { icon: Check, label: 'Pets', value: property.pet_friendly ? 'Allowed' : 'Ask Agent' },
                  ].map((spec) => {
                    const Icon = spec.icon;
                    return (
                      <div
                        key={spec.label}
                        style={{
                          padding: '10px 12px',
                          borderRadius: '14px',
                          backgroundColor: 'var(--bg-card)',
                          border: '1px solid var(--hairline)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                        }}
                      >
                        <Icon size={16} strokeWidth={1.75} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                        <div>
                          <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>{spec.label}</div>
                          <div style={{ fontSize: '14.5px', color: 'var(--text-primary)', fontWeight: 600, textTransform: 'capitalize' }}>
                            {spec.value}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Highlights */}
                {property.highlights && property.highlights.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {property.highlights.map((tag, i) => (
                      <span
                        key={`${tag}-${i}`}
                        style={{
                          padding: '5px 11px',
                          borderRadius: '999px',
                          backgroundColor: 'var(--bg-card)',
                          border: '1px solid var(--hairline)',
                          fontSize: '12px',
                          fontWeight: 500,
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                {/* Description */}
                {property.description && (
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: '16px',
                      backgroundColor: 'var(--bg-card)',
                      border: '1px solid var(--hairline)',
                    }}
                  >
                    <h4 style={{ margin: '0 0 10px', fontSize: '15px', fontWeight: 600, letterSpacing: '-0.005em', color: 'var(--text-primary)' }}>
                      About This Property
                    </h4>
                    <p
                      style={{
                        margin: 0,
                        fontSize: '15px',
                        lineHeight: 1.75,
                        letterSpacing: '0.004em',
                        color: 'var(--text-body)',
                        whiteSpace: 'pre-line',
                      }}
                    >
                      {property.description}
                    </p>
                  </div>
                )}
              </div>

              {/* Right: Contact & Request Viewing Card */}
              <div
                style={{
                  padding: '18px',
                  borderRadius: '20px',
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--hairline)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}
              >
                <div>
                  <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    Request Viewing or More Info
                  </h4>
                  <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                    Leave your LINE ID or phone number and our advisor will send floor details and schedule a visit.
                  </p>
                </div>

                {(property.contact_line || property.contact_phone) && (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {property.contact_line && (
                      <a
                        href={
                          property.contact_line.startsWith('http')
                            ? property.contact_line
                            : `https://line.me/R/ti/p/~${encodeURIComponent(property.contact_line.replace(/^@/, ''))}`
                        }
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          flex: 1,
                          height: '38px',
                          borderRadius: '12px',
                          backgroundColor: '#06C755',
                          color: '#FFF',
                          fontSize: '13px',
                          fontWeight: 600,
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                        }}
                      >
                        <MessageCircle size={15} />
                        <span>LINE {property.contact_line}</span>
                      </a>
                    )}
                    {property.contact_phone && (
                      <a
                        href={`tel:${property.contact_phone}`}
                        style={{
                          flex: 1,
                          height: '38px',
                          borderRadius: '12px',
                          border: '1px solid var(--hairline)',
                          backgroundColor: 'var(--bg-subtle)',
                          color: 'var(--text-primary)',
                          fontSize: '13px',
                          fontWeight: 600,
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                        }}
                      >
                        <Phone size={14} />
                        <span>Call</span>
                      </a>
                    )}
                  </div>
                )}

                <form onSubmit={handleInquirySubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <input
                    required
                    value={inqName}
                    onChange={(e) => setInqName(e.target.value)}
                    placeholder="Your name"
                    style={{
                      width: '100%',
                      height: '40px',
                      padding: '0 12px',
                      borderRadius: '12px',
                      border: '1px solid var(--hairline)',
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--text-primary)',
                      fontSize: '13.5px',
                      outline: 'none',
                    }}
                  />
                  <input
                    required
                    value={inqContact}
                    onChange={(e) => setInqContact(e.target.value)}
                    placeholder="Phone, LINE ID, or email"
                    style={{
                      width: '100%',
                      height: '40px',
                      padding: '0 12px',
                      borderRadius: '12px',
                      border: '1px solid var(--hairline)',
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--text-primary)',
                      fontSize: '13.5px',
                      outline: 'none',
                    }}
                  />
                  <textarea
                    rows={3}
                    value={inqMessage}
                    onChange={(e) => setInqMessage(e.target.value)}
                    placeholder="Preferred move-in date or questions (optional)"
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '12px',
                      border: '1px solid var(--hairline)',
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--text-primary)',
                      fontSize: '13.5px',
                      outline: 'none',
                      resize: 'vertical',
                    }}
                  />

                  <button
                    type="submit"
                    disabled={isSending}
                    style={{
                      height: '38px',
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-fg)',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: isSending ? 'wait' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                    }}
                  >
                    <Send size={14} />
                    <span>{isSending ? 'Submitting...' : 'Send Inquiry'}</span>
                  </button>
                </form>

                {inqFeedback && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '12px',
                      backgroundColor: inqFeedback.ok ? 'var(--green-soft)' : 'rgba(239, 68, 68, 0.14)',
                      color: inqFeedback.ok ? 'var(--green)' : '#EF4444',
                      fontSize: '12.5px',
                      fontWeight: 600,
                    }}
                  >
                    {inqFeedback.msg}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Fullscreen Swipeable Lightbox */}
      {lightboxOpen && activeImg && (
        <div
          onClick={() => setLightboxOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 110,
            backgroundColor: 'rgba(0,0,0,0.94)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <button
            type="button"
            aria-label="Close fullscreen gallery"
            onClick={() => setLightboxOpen(false)}
            style={{
              position: 'absolute',
              top: '20px',
              right: '20px',
              zIndex: 5,
              width: '40px',
              height: '40px',
              borderRadius: '999px',
              border: '1px solid rgba(255,255,255,0.2)',
              backgroundColor: 'rgba(255,255,255,0.12)',
              color: '#FFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={20} />
          </button>

          <div
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (t) handleSwipeStart(t.clientX, t.clientY);
            }}
            onTouchEnd={(e) => {
              const t = e.changedTouches[0];
              if (t) handleSwipeEnd(t.clientX, t.clientY);
            }}
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse') handleSwipeStart(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              if (e.pointerType === 'mouse') handleSwipeEnd(e.clientX, e.clientY);
            }}
            onWheel={handleHorizontalWheelStep}
            style={{
              position: 'relative',
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '24px 56px',
              boxSizing: 'border-box',
              touchAction: 'pan-y',
              userSelect: 'none',
            }}
          >
            {prevImg && prevImg !== activeImg && (
              <img
                src={prevImg}
                alt=""
                aria-hidden="true"
                draggable={false}
                style={{
                  position: 'absolute',
                  maxWidth: 'calc(100% - 112px)',
                  maxHeight: '86vh',
                  objectFit: 'contain',
                  borderRadius: '10px',
                }}
              />
            )}
            <img
              key={`lb-${photoIdx}-${activeImg}`}
              src={activeImg}
              alt={`${property.title} photo ${photoIdx + 1}`}
              draggable={false}
              className={prevImg ? 'animate-photo-fade' : undefined}
              style={{
                position: 'relative',
                maxWidth: '100%',
                maxHeight: '86vh',
                objectFit: 'contain',
                borderRadius: '10px',
              }}
            />
          </div>

          {images.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous photo"
                onClick={(e) => {
                  e.stopPropagation();
                  goToPhoto(photoIdx - 1);
                }}
                style={{
                  position: 'absolute',
                  left: '16px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: '42px',
                  height: '42px',
                  borderRadius: '999px',
                  border: '1px solid rgba(255,255,255,0.22)',
                  backgroundColor: 'rgba(15,15,18,0.68)',
                  color: '#FFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <ChevronLeft size={20} />
              </button>
              <button
                type="button"
                aria-label="Next photo"
                onClick={(e) => {
                  e.stopPropagation();
                  goToPhoto(photoIdx + 1);
                }}
                style={{
                  position: 'absolute',
                  right: '16px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: '42px',
                  height: '42px',
                  borderRadius: '999px',
                  border: '1px solid rgba(255,255,255,0.22)',
                  backgroundColor: 'rgba(15,15,18,0.68)',
                  color: '#FFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <ChevronRight size={20} />
              </button>
              <div
                style={{
                  position: 'absolute',
                  bottom: '22px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    borderRadius: '999px',
                    backgroundColor: 'rgba(15,15,18,0.68)',
                  }}
                >
                  {Array.from({ length: visibleDots }).map((_, dotIdx) => (
                    <span
                      key={dotIdx}
                      style={{
                        width: dotIdx === activeDot ? '16px' : '6px',
                        height: '6px',
                        borderRadius: '999px',
                        backgroundColor: dotIdx === activeDot ? '#FFFFFF' : 'rgba(255, 255, 255, 0.5)',
                        transition: 'width 0.18s ease',
                      }}
                    />
                  ))}
                </div>
                <span
                  className="tabular-nums"
                  style={{
                    padding: '5px 11px',
                    borderRadius: '999px',
                    backgroundColor: 'rgba(15,15,18,0.68)',
                    color: '#FFF',
                    fontSize: '12.5px',
                    fontWeight: 600,
                  }}
                >
                  {photoIdx + 1} / {images.length}
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
};
