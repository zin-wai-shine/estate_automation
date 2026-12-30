/**
 * Per-canvas storage and custom event isolation helpers.
 * Keys and browser events are scoped by `formatId` so running, extracting,
 * or clearing in one canvas (including duplicated canvases sharing node IDs)
 * never overwrites or clears another canvas's saved images, text, or outputs.
 */

export const normalizeCanvasFormatKey = (formatId?: string | null): string => {
  const trimmed = String(formatId || '').trim();
  return trimmed || 'default';
};

export const isDefaultCanvasFormat = (formatId?: string | null): boolean =>
  normalizeCanvasFormatKey(formatId) === 'default';

export const getScopedListingCodeKey = (formatId?: string | null): string =>
  `bolthaven_active_session_listing_code_${normalizeCanvasFormatKey(formatId)}`;

export const getScopedHeroImageKey = (formatId: string | null | undefined, nodeId: string): string =>
  `bolthaven_hero_image_${normalizeCanvasFormatKey(formatId)}_${nodeId}`;

export const getScopedLastHeroKey = (formatId?: string | null): string =>
  `bolthaven_last_hero_image_${normalizeCanvasFormatKey(formatId)}`;

export const getScopedFolderMapKey = (formatId?: string | null): string =>
  `bolthaven_folder_images_map_${normalizeCanvasFormatKey(formatId)}`;

export const getScopedEnhancedFmtKey = (formatId?: string | null): string =>
  `bolthaven_canvas_enhanced_fmt_${normalizeCanvasFormatKey(formatId)}`;

export const getScopedEnhancedCodeKey = (formatId: string | null | undefined, code: string): string =>
  `bolthaven_canvas_enhanced_${normalizeCanvasFormatKey(formatId)}_${code}`;

export const getScopedFbSessionKey = (formatId?: string | null): string =>
  `estate_facebook_import_session_v1_${normalizeCanvasFormatKey(formatId)}`;

export const getScopedHeroPrefix = (formatId?: string | null): string =>
  `bolthaven_hero_image_${normalizeCanvasFormatKey(formatId)}_`;

export const getScopedEnhancedCodePrefix = (formatId?: string | null): string =>
  `bolthaven_canvas_enhanced_${normalizeCanvasFormatKey(formatId)}_`;

export const matchesFormatEvent = (event: Event, formatId?: string | null): boolean => {
  const detailFmt = (event as CustomEvent)?.detail?.formatId;
  if (!detailFmt) return true;
  if (!formatId) return true;
  return String(detailFmt).trim() === String(formatId).trim();
};

export const readScopedHeroImage = <T = any>(
  formatId: string | null | undefined,
  nodeId: string,
): T | null => {
  if (typeof localStorage === 'undefined' || !nodeId) return null;
  try {
    const scopedRaw = localStorage.getItem(getScopedHeroImageKey(formatId, nodeId));
    if (scopedRaw) return JSON.parse(scopedRaw) as T;
    // Legacy unscoped fallback only for the default/unscoped canvas so duplicated canvases stay isolated
    if (isDefaultCanvasFormat(formatId)) {
      const legacyRaw = localStorage.getItem(`bolthaven_hero_image_${nodeId}`);
      if (legacyRaw) return JSON.parse(legacyRaw) as T;
    }
  } catch {
    // ignore parse/storage errors
  }
  return null;
};

export const readScopedHeroImageRaw = (
  formatId: string | null | undefined,
  nodeId: string,
): string | null => {
  if (typeof localStorage === 'undefined' || !nodeId) return null;
  try {
    const scopedRaw = localStorage.getItem(getScopedHeroImageKey(formatId, nodeId));
    if (scopedRaw) return scopedRaw;
    if (isDefaultCanvasFormat(formatId)) {
      return localStorage.getItem(`bolthaven_hero_image_${nodeId}`);
    }
  } catch {
    // ignore
  }
  return null;
};

export const writeScopedHeroImage = (
  formatId: string | null | undefined,
  nodeId: string,
  payload: unknown,
): void => {
  if (typeof localStorage === 'undefined' || !nodeId) return;
  try {
    const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
    localStorage.setItem(getScopedHeroImageKey(formatId, nodeId), serialized);
    localStorage.setItem(getScopedLastHeroKey(formatId), serialized);
    if (isDefaultCanvasFormat(formatId)) {
      localStorage.setItem(`bolthaven_hero_image_${nodeId}`, serialized);
      localStorage.setItem('bolthaven_last_hero_image', serialized);
    }
  } catch {
    // ignore storage quota errors
  }
};

export const readScopedLastHeroImage = <T = any>(formatId?: string | null): T | null => {
  if (typeof localStorage === 'undefined') return null;
  try {
    const scopedRaw = localStorage.getItem(getScopedLastHeroKey(formatId));
    if (scopedRaw) return JSON.parse(scopedRaw) as T;
    if (isDefaultCanvasFormat(formatId)) {
      const legacyRaw = localStorage.getItem('bolthaven_last_hero_image');
      if (legacyRaw) return JSON.parse(legacyRaw) as T;
    }
  } catch {
    // ignore
  }
  return null;
};

export const readScopedListingCode = (formatId?: string | null): string => {
  if (typeof localStorage === 'undefined') return '';
  try {
    const scoped = String(localStorage.getItem(getScopedListingCodeKey(formatId)) || '').trim();
    if (scoped) return scoped;
    if (isDefaultCanvasFormat(formatId)) {
      return String(
        localStorage.getItem('bolthaven_active_session_listing_code') ||
          localStorage.getItem('bolthaven_active_listing_code') ||
          '',
      ).trim();
    }
  } catch {
    // ignore
  }
  return '';
};

export const writeScopedListingCode = (formatId: string | null | undefined, code: string): void => {
  if (typeof localStorage === 'undefined') return;
  try {
    const clean = String(code || '').trim();
    if (clean) {
      localStorage.setItem(getScopedListingCodeKey(formatId), clean);
      if (isDefaultCanvasFormat(formatId)) {
        localStorage.setItem('bolthaven_active_session_listing_code', clean);
        localStorage.setItem('bolthaven_active_listing_code', clean);
      }
    } else {
      localStorage.removeItem(getScopedListingCodeKey(formatId));
      if (isDefaultCanvasFormat(formatId)) {
        localStorage.removeItem('bolthaven_active_session_listing_code');
        localStorage.removeItem('bolthaven_active_listing_code');
      }
    }
  } catch {
    // ignore
  }
};

export const dispatchScopedHeroUpdated = (
  formatId: string | null | undefined,
  detail: Record<string, any> = {},
): void => {
  if (typeof window === 'undefined') return;
  const payload = { ...detail, formatId: formatId || detail.formatId || undefined };
  window.dispatchEvent(new CustomEvent('ea_hero_image_updated', { detail: payload }));
  window.dispatchEvent(new CustomEvent('bolthaven_hero_image_updated', { detail: payload }));
};

export const clearScopedCanvasKeys = (formatId?: string | null): void => {
  if (typeof localStorage === 'undefined') return;
  const fmtKey = normalizeCanvasFormatKey(formatId);
  try {
    localStorage.removeItem(getScopedListingCodeKey(formatId));
    localStorage.removeItem(getScopedLastHeroKey(formatId));
    localStorage.removeItem(getScopedFolderMapKey(formatId));
    localStorage.removeItem(getScopedEnhancedFmtKey(formatId));
    localStorage.removeItem(getScopedFbSessionKey(formatId));
    localStorage.removeItem(`ea_preview_sample_code_${fmtKey}`);
    localStorage.removeItem(`ea_locally_completed_nodes_${fmtKey}`);
    localStorage.removeItem(`bolthaven_format_uploads_${fmtKey}`);

    const heroPrefix = getScopedHeroPrefix(formatId);
    const enhancedPrefix = getScopedEnhancedCodePrefix(formatId);
    const cropPrefix = `ea_crop_studio_images_${fmtKey}`;
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (
        k.startsWith(heroPrefix) ||
        k.startsWith(enhancedPrefix) ||
        k.startsWith(cropPrefix)
      ) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));

    if (isDefaultCanvasFormat(formatId)) {
      localStorage.removeItem('bolthaven_active_session_listing_code');
      localStorage.removeItem('bolthaven_active_listing_code');
      localStorage.removeItem('bolthaven_last_hero_image');
      localStorage.removeItem('bolthaven_folder_images_map');
      localStorage.removeItem('estate_facebook_import_session_v1');
    }
  } catch {
    // ignore
  }
};
