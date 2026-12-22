import React, { useEffect, useRef, useState } from 'react';
import { FiImage } from 'react-icons/fi';

// In-memory cache of URLs that have already finished loading/decoding.
// Keeps the set bounded to avoid unbounded memory growth across long sessions.
const MAX_CACHE_SIZE = 600;
const loadedImageCache = new Set<string>();

function markImageLoaded(src: string) {
  if (!src) return;
  if (loadedImageCache.size >= MAX_CACHE_SIZE) {
    const first = loadedImageCache.values().next().value;
    if (first !== undefined) loadedImageCache.delete(first);
  }
  loadedImageCache.add(src);
}

function isInstantSrc(src?: string): boolean {
  if (!src) return false;
  return src.startsWith('data:') || src.startsWith('blob:') || loadedImageCache.has(src);
}

// Lightweight FIFO concurrency queue so large remote photo grids (20-50+ images)
// don't saturate network or main-thread image decoding all at once.
const MAX_CONCURRENT_LOADS = 4;
let activeLoads = 0;
const pendingQueue: Array<() => void> = [];

function enqueueImageLoad(startFn: () => void): () => void {
  let cancelled = false;
  const run = () => {
    if (cancelled) return;
    activeLoads += 1;
    startFn();
  };

  if (activeLoads < MAX_CONCURRENT_LOADS) {
    run();
  } else {
    pendingQueue.push(run);
  }

  return () => {
    cancelled = true;
    const idx = pendingQueue.indexOf(run);
    if (idx !== -1) pendingQueue.splice(idx, 1);
  };
}

function releaseImageSlot() {
  activeLoads = Math.max(0, activeLoads - 1);
  while (activeLoads < MAX_CONCURRENT_LOADS && pendingQueue.length > 0) {
    const next = pendingQueue.shift();
    if (next) next();
  }
}

export interface LazyImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src?: string;
  fallbackSrc?: string;
  wrapperStyle?: React.CSSProperties;
  showSkeleton?: boolean;
}

export const LazyImage: React.FC<LazyImageProps> = React.memo(({
  src = '',
  fallbackSrc,
  alt = '',
  style,
  wrapperStyle,
  className,
  showSkeleton = true,
  onError,
  onLoad,
  ...rest
}) => {
  const initialInstant = isInstantSrc(src);
  const [inView, setInView] = useState<boolean>(initialInstant);
  const [canLoad, setCanLoad] = useState<boolean>(initialInstant);
  const [isLoaded, setIsLoaded] = useState<boolean>(initialInstant);
  const [hasError, setHasError] = useState<boolean>(false);
  const [currentSrc, setCurrentSrc] = useState<string>(src);
  const containerRef = useRef<HTMLDivElement>(null);
  const slotActiveRef = useRef<boolean>(false);
  const canLoadRef = useRef<boolean>(initialInstant);
  const prevSrcRef = useRef<string>(src);

  // Only reset loading state if src actually changed to a new uncached URL
  useEffect(() => {
    if (prevSrcRef.current === src) return;
    prevSrcRef.current = src;
    setHasError(false);
    setCurrentSrc(src);
    if (isInstantSrc(src)) {
      canLoadRef.current = true;
      setInView(true);
      setCanLoad(true);
      setIsLoaded(true);
    } else {
      canLoadRef.current = false;
      setIsLoaded(false);
      setCanLoad(false);
    }
  }, [src]);

  // Observe visibility with generous rootMargin so scrolling feels instant
  useEffect(() => {
    if (inView) return;
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '180px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [inView]);

  // Acquire a concurrency slot once visible (only for non-instant network URLs)
  useEffect(() => {
    if (!inView || !currentSrc || canLoadRef.current || isInstantSrc(currentSrc)) {
      if (inView && currentSrc && !canLoadRef.current && isInstantSrc(currentSrc)) {
        canLoadRef.current = true;
        setCanLoad(true);
      }
      return;
    }
    const cancelQueue = enqueueImageLoad(() => {
      slotActiveRef.current = true;
      canLoadRef.current = true;
      setCanLoad(true);
    });
    return () => {
      cancelQueue();
      if (slotActiveRef.current) {
        slotActiveRef.current = false;
        releaseImageSlot();
      }
    };
  }, [inView, currentSrc]);

  const finishSlot = () => {
    if (slotActiveRef.current) {
      slotActiveRef.current = false;
      releaseImageSlot();
    }
  };

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        ...wrapperStyle,
      }}
    >
      {showSkeleton && !isLoaded && (
        <div
          className="ea-img-skeleton"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
          }}
        />
      )}
      {hasError ? (
        <div
          aria-label={alt}
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'rgba(142, 142, 147, 0.72)',
          }}
        >
          <FiImage size={24} />
        </div>
      ) : canLoad && currentSrc && (
        <img
          src={currentSrc}
          alt={alt}
          loading="lazy"
          decoding="async"
          className={className}
          onLoad={(e) => {
            if (src) markImageLoaded(src);
            markImageLoaded(currentSrc);
            setIsLoaded(true);
            finishSlot();
            onLoad?.(e);
          }}
          onError={(e) => {
            if (fallbackSrc && currentSrc !== fallbackSrc) {
              setCurrentSrc(fallbackSrc);
              return;
            }
            if (src) markImageLoaded(src);
            setHasError(true);
            setIsLoaded(true);
            finishSlot();
            onError?.(e);
          }}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
            opacity: isLoaded ? 1 : 0,
            transition: initialInstant ? 'none' : 'opacity 0.16s ease-out',
            ...style,
          }}
          {...rest}
        />
      )}
    </div>
  );
});

LazyImage.displayName = 'LazyImage';
