import { useEffect, useState } from 'react';
import { apiUrl } from '../services/apiClient';

const BASE_VNC_QUERY = 'autoconnect=true&resize=scale&path=vnc/websockify';

let cachedPassword: string | null = null;
let inflightPromise: Promise<string> | null = null;

function buildVncSrc(password: string): string {
  if (!password) {
    return `/vnc/vnc.html?${BASE_VNC_QUERY}`;
  }
  return `/vnc/vnc.html?${BASE_VNC_QUERY}&password=${encodeURIComponent(password)}`;
}

async function fetchVncPassword(): Promise<string> {
  if (cachedPassword !== null) return cachedPassword;
  if (inflightPromise) return inflightPromise;

  inflightPromise = (async () => {
    try {
      const token = typeof localStorage !== 'undefined' ? localStorage.getItem('estate_token') || '' : '';
      const resp = await fetch(apiUrl('/api/mobile/vnc-config'), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => null);
        const pw = typeof data?.password === 'string' ? data.password : '';
        cachedPassword = pw;
        return pw;
      }
    } catch {
      // Fallback to passwordless VNC path (e.g. local docker dev)
    } finally {
      inflightPromise = null;
    }
    return '';
  })();

  return inflightPromise;
}

/**
 * Measures CSS env(safe-area-inset-top / bottom) in pixels (returns 0 on desktop).
 */
export function getSafeAreaInsets(): { top: number; bottom: number } {
  if (typeof window === 'undefined' || !document?.body) return { top: 0, bottom: 0 };
  try {
    const el = document.createElement('div');
    el.style.cssText =
      'position:fixed;left:0;top:0;width:0;height:0;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);pointer-events:none;visibility:hidden;';
    document.body.appendChild(el);
    const cs = window.getComputedStyle(el);
    const top = Math.max(0, Math.round(parseFloat(cs.paddingTop) || 0));
    const bottom = Math.max(0, Math.round(parseFloat(cs.paddingBottom) || 0));
    el.remove();
    return { top, bottom };
  } catch {
    return { top: 0, bottom: 0 };
  }
}

/**
 * Resolves the authenticated noVNC embed URL so embedded cloud browser iframes
 * connect automatically without showing a "Password is required" prompt.
 */
export function useVncEmbedUrl(enabled: boolean): string | null {
  const [src, setSrc] = useState<string | null>(() =>
    enabled && cachedPassword !== null ? buildVncSrc(cachedPassword) : null
  );

  useEffect(() => {
    if (!enabled) return;
    if (cachedPassword !== null) {
      setSrc(buildVncSrc(cachedPassword));
      return;
    }
    let cancelled = false;
    fetchVncPassword().then((pw) => {
      if (!cancelled) {
        setSrc(buildVncSrc(pw));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return src;
}
