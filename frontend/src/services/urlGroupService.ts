import { apiUrl } from './apiClient';

export interface UrlGroupItem {
  id: number;
  serial: string;
  raw_text: string;
  urls_json?: string;
  url_count: number;
  created_at: string;
  updated_at: string;
}

export async function fetchUrlGroups(): Promise<UrlGroupItem[]> {
  const res = await fetch(apiUrl('/api/url-groups'));
  if (!res.ok) {
    throw new Error('Failed to fetch URL groups');
  }
  const json = await res.json();
  return json.data || [];
}

export async function createUrlGroup(rawText: string): Promise<UrlGroupItem> {
  const res = await fetch(apiUrl('/api/url-groups'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw_text: rawText }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to save URL group');
  }

  const json = await res.json();
  return json.data;
}

export async function deleteUrlGroup(id: number): Promise<void> {
  const res = await fetch(apiUrl(`/api/url-groups/${id}`), {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error('Failed to delete URL group');
  }
}

export async function clearAllUrlGroups(): Promise<void> {
  const res = await fetch(apiUrl('/api/url-groups'), {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error('Failed to clear URL groups');
  }
}

export interface GroupLinkItem {
  id: number;
  name: string;
  category: string;
  url: string;
  created_at: string;
  updated_at: string;
}

export interface GroupLinkIdentity {
  groupId: string;
  key: string;
  normalizedUrl: string;
}

/**
 * Extracts a canonical Facebook Group ID (when present) and normalized lookup key
 * so variant URLs (www/m/web, trailing slashes, ?ref=share, /posts/...) match the same Group ID.
 */
export function extractGroupLinkIdentity(rawUrl: string): GroupLinkIdentity {
  const clean = (rawUrl || '').trim();
  if (!clean) return { groupId: '', key: '', normalizedUrl: '' };
  const normalizedUrl = (/^https?:\/\//i.test(clean) ? clean : `https://${clean}`).replace(/\/+$/, '');
  const groupMatch = normalizedUrl.match(/\/groups\/([^/?#]+)/i);
  if (groupMatch && groupMatch[1]) {
    const groupId = groupMatch[1].trim();
    return {
      groupId,
      key: `fb_group:${groupId.toLowerCase()}`,
      normalizedUrl,
    };
  }
  const bareNumeric = clean.match(/^\d{6,}$/);
  if (bareNumeric) {
    return {
      groupId: clean,
      key: `fb_group:${clean}`,
      normalizedUrl: `https://www.facebook.com/groups/${clean}`,
    };
  }
  try {
    const u = new URL(normalizedUrl);
    const host = u.hostname.replace(/^(www\.|m\.|mbasic\.|web\.)/i, '').toLowerCase();
    const path = u.pathname.replace(/\/+$/, '').toLowerCase();
    return { groupId: '', key: `url:${host}${path}`, normalizedUrl };
  } catch {
    return { groupId: '', key: `url:${normalizedUrl.toLowerCase()}`, normalizedUrl };
  }
}

/**
 * Splits glued ("https://ahttps://b"), newline, comma, semicolon, or whitespace-delimited URLs
 * WITHOUT deduplicating so callers can detect duplicate Group IDs in pasted input.
 */
export function splitAllGroupUrlsRaw(text: string): string[] {
  if (!text || !text.trim()) return [];
  const separated = text.replace(/([^\s])(https?:\/\/)/gi, '$1\n$2');
  const rawTokens = separated.match(/https?:\/\/[^\s,;]+/gi)
    || separated.split(/[\r\n,;\s]+/).map((s) => s.trim()).filter(Boolean);

  const out: string[] = [];
  for (const token of rawTokens) {
    const clean = token.trim();
    if (!clean) continue;
    const normalized = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    out.push(normalized);
  }
  return out;
}

/**
 * Splits glued ("https://ahttps://b"), newline, comma, semicolon, or whitespace-delimited URLs
 * into normalized unique URLs (by canonical Group ID) while preserving input order.
 */
export function parseMultipleGroupUrls(text: string): string[] {
  const tokens = splitAllGroupUrlsRaw(text);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const normalized of tokens) {
    const { key } = extractGroupLinkIdentity(normalized);
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(normalized);
    }
  }
  return out;
}

export async function fetchGroupLinks(): Promise<GroupLinkItem[]> {
  const res = await fetch(apiUrl('/api/group-links'));
  if (!res.ok) {
    throw new Error('Failed to fetch saved group links');
  }
  const json = await res.json();
  return json.data || [];
}

export async function resolveGroupLinkNames(urls: string[]): Promise<Record<string, string>> {
  if (!Array.isArray(urls) || urls.length === 0) return {};
  const res = await fetch(apiUrl('/api/group-links/resolve-names'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ urls }),
  });
  if (!res.ok) return {};
  const json = await res.json().catch(() => ({}));
  return json.names || {};
}

export async function createGroupLinks(payload: {
  raw_text?: string;
  urls?: string[];
  items?: Array<{ url: string; name?: string }>;
  name?: string;
  category?: string;
}): Promise<{ created: GroupLinkItem[]; skipped: number; data: GroupLinkItem[] }> {
  const res = await fetch(apiUrl('/api/group-links'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to save group links');
  }
  return await res.json();
}

export async function updateGroupLink(
  id: number,
  payload: { name?: string; category?: string; url?: string }
): Promise<GroupLinkItem> {
  const res = await fetch(apiUrl(`/api/group-links/${id}`), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to update group link');
  }
  const json = await res.json();
  return json.data;
}

export async function deleteGroupLink(id: number): Promise<void> {
  const res = await fetch(apiUrl(`/api/group-links/${id}`), {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error('Failed to delete group link');
  }
}

export async function bulkDeleteGroupLinks(ids: number[]): Promise<void> {
  const res = await fetch(apiUrl('/api/group-links/bulk-delete'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) {
    throw new Error('Failed to delete selected group links');
  }
}

export async function clearAllGroupLinks(): Promise<void> {
  const res = await fetch(apiUrl('/api/group-links'), {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error('Failed to clear group links');
  }
}
