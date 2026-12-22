import React, { useEffect, useRef, useState } from 'react';
import { FiCheck, FiRotateCcw, FiScissors, FiX } from 'react-icons/fi';
import { isLocalClientHost, resolveMediaUrl } from '../../services/apiClient';

export interface CropRectNorm {
  x: number;
  y: number;
  w: number;
  h: number;
}

type AspectPresetId = 'free' | '1:1' | '4:5' | '4:3' | '16:9';

const ASPECT_PRESETS: Array<{ id: AspectPresetId; label: string; ratio: number | null }> = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

type DragHandle =
  | 'move'
  | 'draw'
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w';

interface GetImageCropOverlayProps {
  imageUrl: string;
  sourceUrl?: string;
  imageIndex: number;
  onCancel: () => void;
  onSaveCroppedCopy: (result: {
    url: string;
    storedUrl: string;
    width: number;
    height: number;
  }) => Promise<void> | void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeToProxyOrSameOrigin(rawUrl: string): string[] {
  const s = String(rawUrl || '').trim();
  if (!s) return [];
  if (s.startsWith('data:') || s.startsWith('blob:')) return [s];
  const candidates: string[] = [];
  const resolved = resolveMediaUrl(s);
  if (resolved) candidates.push(resolved);
  if (s !== resolved) candidates.push(s);
  if (!s.includes('/proxy-image') && (s.startsWith('http://') || s.startsWith('https://')) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/i.test(s)) {
    if (isLocalClientHost()) {
      candidates.push(`http://127.0.0.1:9224/proxy-image?url=${encodeURIComponent(s)}`);
    }
    candidates.push(`/api/facebook-import/proxy-image?url=${encodeURIComponent(s)}`);
  }
  return Array.from(new Set(candidates));
}

/**
 * Interactive Crop & Extract editor overlay inside the Get Images lightbox.
 * Preserves the original image untouched and outputs a brand-new cropped image.
 */
export const GetImageCropOverlay: React.FC<GetImageCropOverlayProps> = ({
  imageUrl,
  sourceUrl,
  imageIndex,
  onCancel,
  onSaveCroppedCopy,
}) => {
  const [safeObjectUrl, setSafeObjectUrl] = useState<string>('');
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [loadError, setLoadError] = useState<string>('');
  const [isLoadingImg, setIsLoadingImg] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [aspectId, setAspectId] = useState<AspectPresetId>('free');
  const [crop, setCrop] = useState<CropRectNorm>({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStateRef = useRef<{
    handle: DragHandle;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startCrop: CropRectNorm;
    drawOriginX: number;
    drawOriginY: number;
  } | null>(null);
  const [isInteracting, setIsInteracting] = useState(false);

  // Fetch into local blob URL so canvas extraction never taints
  useEffect(() => {
    let active = true;
    let createdBlobUrl: string | null = null;
    setIsLoadingImg(true);
    setLoadError('');

    const loadSafe = async () => {
      const candidates = [
        ...normalizeToProxyOrSameOrigin(imageUrl),
        ...(sourceUrl && sourceUrl !== imageUrl ? normalizeToProxyOrSameOrigin(sourceUrl) : []),
      ];

      for (const candidate of candidates) {
        if (candidate.startsWith('data:') || candidate.startsWith('blob:')) {
          if (active) {
            setSafeObjectUrl(candidate);
            setIsLoadingImg(false);
          }
          return;
        }
        try {
          const resp = await fetch(candidate, { cache: 'no-store' });
          if (!resp.ok) continue;
          const blob = await resp.blob();
          if (!blob || blob.size === 0) continue;
          createdBlobUrl = URL.createObjectURL(blob);
          if (active) {
            setSafeObjectUrl(createdBlobUrl);
            setIsLoadingImg(false);
          }
          return;
        } catch {
          // Try next candidate
        }
      }

      if (active) {
        setSafeObjectUrl(imageUrl);
        setIsLoadingImg(false);
      }
    };

    loadSafe();

    return () => {
      active = false;
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [imageUrl, sourceUrl]);

  const applyAspectPreset = (presetId: AspectPresetId) => {
    setAspectId(presetId);
    const preset = ASPECT_PRESETS.find((p) => p.id === presetId);
    if (!preset?.ratio || naturalSize.w <= 0 || naturalSize.h <= 0) return;

    const imgAspect = naturalSize.w / naturalSize.h;
    const targetNormRatio = preset.ratio / imgAspect; // w_norm / h_norm

    let w = crop.w;
    let h = w / targetNormRatio;
    if (h > 0.9) {
      h = 0.9;
      w = h * targetNormRatio;
    }
    if (w > 0.9) {
      w = 0.9;
      h = w / targetNormRatio;
    }
    const cx = crop.x + crop.w / 2;
    const cy = crop.y + crop.h / 2;
    const nx = clamp(cx - w / 2, 0, 1 - w);
    const ny = clamp(cy - h / 2, 0, 1 - h);
    setCrop({ x: nx, y: ny, w, h });
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      const stage = stageRef.current;
      if (!ds || !stage) return;
      if (e.pointerId !== ds.pointerId) return;
      if (e.cancelable) e.preventDefault();
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dxNorm = (e.clientX - ds.startClientX) / rect.width;
      const dyNorm = (e.clientY - ds.startClientY) / rect.height;
      const minSize = 0.05;
      const activeRatio = ASPECT_PRESETS.find((p) => p.id === aspectId)?.ratio ?? null;
      const imgAspect = naturalSize.w > 0 && naturalSize.h > 0 ? naturalSize.w / naturalSize.h : 1;
      const targetNormRatio = activeRatio ? activeRatio / imgAspect : null;

      if (ds.handle === 'move') {
        const nx = clamp(ds.startCrop.x + dxNorm, 0, 1 - ds.startCrop.w);
        const ny = clamp(ds.startCrop.y + dyNorm, 0, 1 - ds.startCrop.h);
        setCrop({ ...ds.startCrop, x: nx, y: ny });
        return;
      }

      if (ds.handle === 'draw') {
        const curX = clamp((e.clientX - rect.left) / rect.width, 0, 1);
        const curY = clamp((e.clientY - rect.top) / rect.height, 0, 1);
        let x = Math.min(ds.drawOriginX, curX);
        let y = Math.min(ds.drawOriginY, curY);
        let w = Math.max(minSize, Math.abs(curX - ds.drawOriginX));
        let h = Math.max(minSize, Math.abs(curY - ds.drawOriginY));
        if (targetNormRatio) {
          h = w / targetNormRatio;
          if (y + h > 1) {
            h = 1 - y;
            w = h * targetNormRatio;
          }
          if (x + w > 1) {
            w = 1 - x;
            h = w / targetNormRatio;
          }
        }
        setCrop({ x, y, w: clamp(w, minSize, 1 - x), h: clamp(h, minSize, 1 - y) });
        return;
      }

      let { x, y, w, h } = ds.startCrop;
      const right = x + w;
      const bottom = y + h;

      if (ds.handle.includes('w')) {
        x = clamp(ds.startCrop.x + dxNorm, 0, right - minSize);
        w = right - x;
      }
      if (ds.handle.includes('e')) {
        w = clamp(ds.startCrop.w + dxNorm, minSize, 1 - x);
      }
      if (ds.handle.includes('n')) {
        y = clamp(ds.startCrop.y + dyNorm, 0, bottom - minSize);
        h = bottom - y;
      }
      if (ds.handle.includes('s')) {
        h = clamp(ds.startCrop.h + dyNorm, minSize, 1 - y);
      }

      if (targetNormRatio) {
        if (ds.handle === 'n' || ds.handle === 's') {
          w = h * targetNormRatio;
          if (x + w > 1) {
            w = 1 - x;
            h = w / targetNormRatio;
          }
        } else {
          h = w / targetNormRatio;
          if (y + h > 1) {
            h = 1 - y;
            w = h * targetNormRatio;
          }
        }
      }

      setCrop({ x, y, w, h });
    };

    const onUp = () => {
      if (dragStateRef.current) {
        dragStateRef.current = null;
        setIsInteracting(false);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [aspectId, naturalSize.w, naturalSize.h]);

  const startHandleDrag = (handle: DragHandle, e: React.PointerEvent) => {
    // On touch screens, prevent tapping/slipping outside the crop box from wiping out the selection
    if (handle === 'draw' && e.pointerType === 'touch') {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    try { window.getSelection()?.removeAllRanges(); } catch {}
    const stage = stageRef.current;
    const rect = stage?.getBoundingClientRect();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
    dragStateRef.current = {
      handle,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCrop: crop,
      drawOriginX: rect ? clamp((e.clientX - rect.left) / rect.width, 0, 1) : 0,
      drawOriginY: rect ? clamp((e.clientY - rect.top) / rect.height, 0, 1) : 0,
    };
    setIsInteracting(true);
  };

  const outW = naturalSize.w > 0 ? Math.max(1, Math.round(naturalSize.w * crop.w)) : 0;
  const outH = naturalSize.h > 0 ? Math.max(1, Math.round(naturalSize.h * crop.h)) : 0;

  const handleConfirmExtract = async () => {
    const imgEl = imgRef.current;
    if (!imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight || isSaving) return;

    setIsSaving(true);
    setLoadError('');
    try {
      const sx = Math.max(0, Math.round(imgEl.naturalWidth * crop.x));
      const sy = Math.max(0, Math.round(imgEl.naturalHeight * crop.y));
      const sw = Math.max(16, Math.min(imgEl.naturalWidth - sx, Math.round(imgEl.naturalWidth * crop.w)));
      const sh = Math.max(16, Math.min(imgEl.naturalHeight - sy, Math.round(imgEl.naturalHeight * crop.h)));

      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(imgEl, sx, sy, sw, sh, 0, 0, sw, sh);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.94)
      );
      if (!blob) throw new Error('Could not encode cropped image');

      let finalUrl = '';
      let storedUrl = '';
      const uploadTargets = ['/api/facebook-import/upload-photos', 'http://localhost:8085/api/facebook-import/upload-photos'];
      for (const uploadEndpoint of uploadTargets) {
        try {
          const fd = new FormData();
          fd.append('photos', blob, `cropped-photo-${imageIndex + 1}-${Date.now()}.jpg`);
          const upRes = await fetch(uploadEndpoint, {
            method: 'POST',
            body: fd,
          });
          const upData = await upRes.json().catch(() => null);
          if (upRes.ok && upData?.success && Array.isArray(upData.images) && upData.images[0]) {
            const uploaded = upData.images[0];
            const rawPath = String(uploaded.stored_url || uploaded.source_url || '');
            if (rawPath) {
              storedUrl = rawPath;
              finalUrl = rawPath.startsWith('/storage') ? `http://localhost:8085${rawPath}` : rawPath;
              break;
            }
          }
        } catch {
          // Try next endpoint / fallback below
        }
      }

      if (!finalUrl) {
        finalUrl = canvas.toDataURL('image/jpeg', 0.92);
        storedUrl = finalUrl;
      }

      await onSaveCroppedCopy({
        url: finalUrl,
        storedUrl,
        width: sw,
        height: sh,
      });
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to crop image (cross-origin protection).');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSize = 11;
  const handles: Array<{ id: DragHandle; posStyle: React.CSSProperties; cursor: string }> = [
    { id: 'nw', cursor: 'nwse-resize', posStyle: { top: '0%', left: '0%' } },
    { id: 'n', cursor: 'ns-resize', posStyle: { top: '0%', left: '50%' } },
    { id: 'ne', cursor: 'nesw-resize', posStyle: { top: '0%', left: '100%' } },
    { id: 'e', cursor: 'ew-resize', posStyle: { top: '50%', left: '100%' } },
    { id: 'se', cursor: 'nwse-resize', posStyle: { top: '100%', left: '100%' } },
    { id: 's', cursor: 'ns-resize', posStyle: { top: '100%', left: '50%' } },
    { id: 'sw', cursor: 'nesw-resize', posStyle: { top: '100%', left: '0%' } },
    { id: 'w', cursor: 'ew-resize', posStyle: { top: '50%', left: '0%' } },
  ];

  return (
    <div
      className="ea-crop-overlay"
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 30,
        backgroundColor: 'rgba(8, 10, 14, 0.96)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '18px 24px 22px',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
        touchAction: 'none',
      }}
    >
      {/* Top Bar */}
      <div
        className="ea-crop-topbar"
        style={{
          width: '100%',
          maxWidth: '960px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
          <div
            className="ea-crop-topbar-icon"
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              color: '#F4F4F5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <FiScissors size={15} />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '0.875rem', fontWeight: 700, color: '#F8FAFC', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <span className="ea-desktop-only">Crop &amp; Cut New Image (Photo #{imageIndex + 1})</span>
              <span className="ea-mobile-only">Crop Photo #{imageIndex + 1}</span>
            </div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
              Drag box or handles to cut the area you want — original photo #{imageIndex + 1} stays unchanged.
            </div>
          </div>
        </div>

        <button
          type="button"
          className="ea-crop-cancel-btn"
          onClick={onCancel}
          style={{
            height: '34px',
            padding: '0 12px',
            borderRadius: '8px',
            border: '1px solid rgba(255,255,255,0.16)',
            backgroundColor: 'rgba(255,255,255,0.08)',
            color: '#F1F5F9',
            fontSize: '0.75rem',
            fontWeight: 600,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            flexShrink: 0,
          }}
        >
          <FiX size={14} />
          <span>Cancel</span>
        </button>
      </div>

      {/* Center Stage */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '12px 0',
        }}
      >
        {isLoadingImg ? (
          <div style={{ color: '#94A3B8', fontSize: '0.85rem' }}>Preparing image editor...</div>
        ) : (
          <div
            ref={stageRef}
            className="ea-crop-stage"
            onPointerDown={(e) => startHandleDrag('draw', e)}
            style={{
              position: 'relative',
              display: 'inline-block',
              maxWidth: '84vw',
              maxHeight: '66vh',
              overflow: 'hidden',
              borderRadius: '10px',
              boxShadow: '0 20px 60px rgba(0, 0, 0, 0.8)',
              cursor: 'crosshair',
              touchAction: 'none',
            }}
          >
            <img
              ref={imgRef}
              src={safeObjectUrl || resolveMediaUrl(imageUrl)}
              alt={`Crop preview #${imageIndex + 1}`}
              crossOrigin="anonymous"
              draggable={false}
              onLoad={(e) => {
                const el = e.currentTarget;
                setNaturalSize({ w: el.naturalWidth, h: el.naturalHeight });
              }}
              style={{
                display: 'block',
                maxWidth: '84vw',
                maxHeight: '66vh',
                objectFit: 'contain',
                pointerEvents: 'none',
              }}
            />

            {/* Interactive Crop Window with outer dim mask */}
            <div
              onPointerDown={(e) => startHandleDrag('move', e)}
              style={{
                position: 'absolute',
                left: `${crop.x * 100}%`,
                top: `${crop.y * 100}%`,
                width: `${crop.w * 100}%`,
                height: `${crop.h * 100}%`,
                boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.64)',
                border: '1.5px solid #FFFFFF',
                boxSizing: 'border-box',
                cursor: 'move',
                touchAction: 'none',
              }}
            >
              {/* Rule of thirds guides */}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  opacity: isInteracting ? 0.7 : 0.35,
                  transition: 'opacity 0.15s ease',
                  backgroundImage:
                    'linear-gradient(to right, rgba(255,255,255,0.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.45) 1px, transparent 1px)',
                  backgroundSize: '33.333% 33.333%',
                }}
              />

              {/* 8 Resize Handles with 40x40 invisible touch hit zones so pressing one side never misses into 'move' */}
              {handles.map((h) => (
                <div
                  key={h.id}
                  onPointerDown={(e) => startHandleDrag(h.id, e)}
                  style={{
                    position: 'absolute',
                    width: '40px',
                    height: '40px',
                    transform: 'translate(-50%, -50%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: h.cursor,
                    touchAction: 'none',
                    zIndex: 6,
                    ...h.posStyle,
                  }}
                >
                  <div
                    className="ea-crop-handle-dot"
                    style={{
                      width: `${handleSize}px`,
                      height: `${handleSize}px`,
                      borderRadius: '3px',
                      backgroundColor: '#FFFFFF',
                      border: '1.5px solid #0F172A',
                      boxShadow: '0 1px 4px rgba(0,0,0,0.45)',
                      pointerEvents: 'none',
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {loadError && (
        <div style={{ color: '#F87171', fontSize: '0.78rem', marginBottom: '8px', fontWeight: 600 }}>
          {loadError}
        </div>
      )}

      {/* Bottom Action & Ratio Controls (Clean Site Monochrome Pill) */}
      <div
        className="ea-crop-bottom-bar"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexWrap: 'wrap',
          gap: '8px',
          backgroundColor: 'rgba(24, 25, 28, 0.94)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          borderRadius: '24px',
          padding: '6px 10px 6px 12px',
          backdropFilter: 'blur(12px)',
          boxShadow: '0 8px 32px rgba(0, 0, 0, 0.6)',
        }}
      >
        <div
          className="ea-crop-presets-group"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '2px',
            backgroundColor: 'rgba(255, 255, 255, 0.06)',
            padding: '2px',
            borderRadius: '16px',
          }}
        >
          {ASPECT_PRESETS.map((p) => {
            const active = aspectId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => applyAspectPreset(p.id)}
                style={{
                  height: '26px',
                  padding: '0 10px',
                  borderRadius: '14px',
                  border: 'none',
                  backgroundColor: active ? '#F4F4F5' : 'transparent',
                  color: active ? '#111113' : '#A1A1AA',
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'background-color 0.15s ease, color 0.15s ease',
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="ea-crop-divider" style={{ width: '1px', height: '18px', backgroundColor: 'rgba(255,255,255,0.14)' }} />

        {outW > 0 && outH > 0 && (
          <span className="ea-crop-dims" style={{ fontSize: '0.72rem', color: '#A1A1AA', fontVariantNumeric: 'tabular-nums' }}>
            {outW} × {outH} px
          </span>
        )}

        <button
          type="button"
          className="ea-mobile-only ea-crop-mobile-cancel-btn"
          onClick={onCancel}
        >
          Cancel
        </button>

        <button
          type="button"
          className="ea-crop-reset-btn"
          onClick={() => {
            setAspectId('free');
            setCrop({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
          }}
          style={{
            height: '28px',
            padding: '0 10px',
            borderRadius: '16px',
            border: '1px solid rgba(255,255,255,0.12)',
            backgroundColor: 'transparent',
            color: '#E4E4E7',
            fontSize: '0.72rem',
            fontWeight: 500,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.1)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
        >
          <FiRotateCcw size={12} />
          <span>Reset</span>
        </button>

        <button
          type="button"
          className="ea-crop-save-btn"
          disabled={isSaving || isLoadingImg || naturalSize.w === 0}
          onClick={handleConfirmExtract}
          style={{
            height: '28px',
            padding: '0 12px',
            borderRadius: '16px',
            border: 'none',
            backgroundColor: '#FFFFFF',
            color: '#111113',
            fontSize: '0.72rem',
            fontWeight: 600,
            cursor: isSaving ? 'wait' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            transition: 'opacity 0.15s ease',
          }}
          onMouseEnter={(e) => { if (!isSaving) e.currentTarget.style.backgroundColor = '#E4E4E7'; }}
          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = '#FFFFFF'; }}
        >
          <FiCheck size={13} />
          <span className="ea-desktop-only">{isSaving ? 'Saving...' : 'Save Crop'}</span>
          <span className="ea-mobile-only">{isSaving ? 'Saving...' : 'Save'}</span>
        </button>
      </div>
    </div>
  );
};
