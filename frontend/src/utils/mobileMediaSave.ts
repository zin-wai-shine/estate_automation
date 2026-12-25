/**
 * Cross-device image saving utility.
 * On mobile / iOS Home Screen PWA, invokes navigator.share({ files }) so iOS/Android
 * presents "Save Image" / "Save N Images" directly to the Photos library.
 * On desktop (or when Web Share file sharing is unavailable), triggers direct blob downloads.
 */

export interface SaveImageItem {
  url: string;
  filename: string;
}

export type SaveImagesResult = 'shared' | 'downloaded' | 'cancelled';

/** Decode a data: URL into a Blob synchronously so iOS transient activation is preserved. */
export function dataUrlToBlob(url: string): Blob {
  const commaIdx = url.indexOf(',');
  const header = commaIdx >= 0 ? url.slice(0, commaIdx) : '';
  const body = commaIdx >= 0 ? url.slice(commaIdx + 1) : '';
  const mimeType = header.match(/:(.*?);/)?.[1] || 'image/jpeg';

  if (header.includes(';base64')) {
    const binaryStr = atob(body);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }

  const decoded = decodeURIComponent(body);
  return new Blob([decoded], { type: mimeType });
}

/** Fetch an image URL (data:, blob:, /storage, or http) into a Blob. */
export async function fetchImageBlob(url: string): Promise<Blob> {
  if (url.startsWith('data:')) {
    return dataUrlToBlob(url);
  }
  const isLocal =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
  const fullUrl = url.startsWith('/storage') ? (isLocal ? `http://localhost:8085${url}` : url) : url;
  const response = await fetch(fullUrl, { mode: 'cors' });
  return await response.blob();
}

function resolveMimeType(blob: Blob, filename: string): string {
  if (blob.type && blob.type.startsWith('image/')) {
    return blob.type;
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function isMobileTouchDevice(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isMobileViewport =
    window.innerWidth <= 768 && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
  return isIOS || isAndroid || isMobileViewport;
}

function triggerAnchorDownload(href: string, filename: string, targetBlank = false): void {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  if (targetBlank) a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * Save one or more images directly to Photos on mobile (via Web Share files sheet)
 * or download them directly on desktop / non-share environments.
 */
export async function saveImagesForDevice(items: SaveImageItem[]): Promise<SaveImagesResult> {
  if (!items || items.length === 0) return 'cancelled';

  const canAttemptShare =
    isMobileTouchDevice() &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function';

  // Convert data: URLs synchronously so navigator.share keeps the user gesture token on iOS WebKit
  const allDataUrls = items.every((item) => item.url.startsWith('data:'));

  let blobs: Blob[] | null = null;
  if (allDataUrls) {
    try {
      blobs = items.map((item) => dataUrlToBlob(item.url));
    } catch {
      blobs = null;
    }
  } else {
    try {
      blobs = await Promise.all(items.map((item) => fetchImageBlob(item.url)));
    } catch {
      blobs = null;
    }
  }

  if (canAttemptShare && blobs && blobs.length > 0) {
    const files = blobs.map((blob, idx) => {
      const filename = items[idx].filename || `photo-${idx + 1}.jpg`;
      return new File([blob], filename, { type: resolveMimeType(blob, filename) });
    });

    const shareSupported =
      typeof navigator.canShare !== 'function' || navigator.canShare({ files });

    if (shareSupported) {
      try {
        await navigator.share({ files });
        return 'shared';
      } catch (err: any) {
        // User explicitly dismissed the native share sheet
        if (err && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Fall through to direct download on NotAllowedError / unsupported share target
      }
    }
  }

  for (let i = 0; i < items.length; i++) {
    const { url, filename } = items[i];
    const blob = blobs?.[i];
    if (blob) {
      const blobUrl = URL.createObjectURL(blob);
      triggerAnchorDownload(blobUrl, filename);
      setTimeout(() => {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // ignore
        }
      }, 30000);
    } else {
      triggerAnchorDownload(url, filename, true);
    }
    if (i < items.length - 1) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  return 'downloaded';
}
