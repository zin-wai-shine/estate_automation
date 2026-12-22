/**
 * Centralized API configuration for BoltHavenProperties.
 * Ensures that API and media requests stay on the same HTTPS origin when accessed
 * through app.bolthavenproperty.com, preventing mixed-content errors.
 */

export function isLocalClientHost(): boolean {
  if (typeof window === 'undefined') return false;
  const { hostname, protocol } = window.location;
  const isElectron = Boolean((window as any).electronInsiteBridge?.isElectron) || protocol === 'file:';
  return isElectron || hostname === 'localhost' || hostname === '127.0.0.1';
}

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const { hostname, port, protocol } = window.location;
    // Electron desktop or local Vite dev server (5173 / 5174) talks directly to local Go API
    if (
      protocol === 'file:' ||
      Boolean((window as any).electronInsiteBridge?.isElectron) ||
      ((hostname === 'localhost' || hostname === '127.0.0.1') && (port === '5173' || port === '5174'))
    ) {
      return 'http://localhost:8085';
    }
    // When accessed through Nginx reverse proxy or https://mobile.bolthavenproperty.com:
    return '';
  }
  return '';
}

export function apiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return `${base}${cleanPath}`;
}

export function resolveMediaUrl(path: string): string {
  if (!path) return '';
  const trimmed = path.trim();
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('file:')
  ) {
    return trimmed;
  }
  if (!isLocalClientHost() && /^https?:\/\/(localhost|127\.0\.0\.1):8085\//i.test(trimmed)) {
    return trimmed.replace(/^https?:\/\/(localhost|127\.0\.0\.1):8085/i, '');
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  const cleanPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const base = getApiBaseUrl();
  return `${base}${cleanPath}`;
}

/**
 * Rewrites legacy hardcoded http://localhost:8085/... fetch requests to same-origin
 * relative URLs when running on a remote host (e.g. phone or mobile.bolthavenproperty.com).
 */
export function installRemoteFetchInterceptor(): void {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  if (isLocalClientHost()) return;
  const origFetch = window.fetch.bind(window);
  if ((origFetch as any).__remoteRewritten) return;

  const wrappedFetch: typeof window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const rewriteUrl = (u: string): string => {
      if (/^https?:\/\/(localhost|127\.0\.0\.1):8085(\/|$)/i.test(u)) {
        return u.replace(/^https?:\/\/(localhost|127\.0\.0\.1):8085/i, '') || '/';
      }
      if (/^https?:\/\/(localhost|127\.0\.0\.1):9223(\/|$)/i.test(u)) {
        return u.replace(/^https?:\/\/(localhost|127\.0\.0\.1):9223/i, '/api/browser-worker') || '/api/browser-worker';
      }
      return u;
    };

    if (typeof input === 'string') {
      return origFetch(rewriteUrl(input), init);
    }
    if (input instanceof URL) {
      const next = rewriteUrl(input.toString());
      return origFetch(next, init);
    }
    if (input instanceof Request) {
      const nextUrl = rewriteUrl(input.url);
      if (nextUrl !== input.url) {
        return origFetch(new Request(nextUrl, input), init);
      }
    }
    return origFetch(input, init);
  };
  (wrappedFetch as any).__remoteRewritten = true;
  window.fetch = wrappedFetch;
}
