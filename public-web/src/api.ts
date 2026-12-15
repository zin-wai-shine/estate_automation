import type { PublicFacets, PublicProperty, PublicSearchFilters } from './types';

export function resolveImageSrc(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  return s;
}

export function formatPropertyPrice(p: Pick<PublicProperty, 'price' | 'currency' | 'listing_type'>): string {
  if (!p.price || p.price <= 0) return 'Price on request';
  const num = Number(p.price).toLocaleString();
  const cur = p.currency || 'THB';
  return p.listing_type === 'rent' ? `${cur} ${num}/mo` : `${cur} ${num}`;
}

export function formatShortPrice(price: number): string {
  if (!price || price <= 0) return 'Contact';
  if (price >= 1_000_000) {
    const m = price / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (price >= 1_000) {
    const k = price / 1_000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return String(price);
}

export function hasActiveFilters(f: PublicSearchFilters): boolean {
  return Boolean(
    f.q?.trim() ||
      f.listing_type ||
      f.property_type ||
      (f.min_price && f.min_price > 0) ||
      (f.max_price && f.max_price > 0) ||
      (f.bedrooms !== undefined && f.bedrooms !== null) ||
      (f.bathrooms !== undefined && f.bathrooms !== null) ||
      (f.min_sqm && f.min_sqm > 0) ||
      (f.max_sqm && f.max_sqm > 0) ||
      f.district?.trim() ||
      f.bts_mrt?.trim() ||
      f.pet_friendly === true
  );
}

export interface FilterChipItem {
  key: keyof PublicSearchFilters;
  label: string;
}

export function getFilterChips(f: PublicSearchFilters): FilterChipItem[] {
  const chips: FilterChipItem[] = [];
  if (f.listing_type === 'rent' || f.listing_type === 'sale') {
    chips.push({ key: 'listing_type', label: f.listing_type === 'sale' ? 'For Sale' : 'For Rent' });
  }
  if (f.property_type) {
    chips.push({
      key: 'property_type',
      label: f.property_type.charAt(0).toUpperCase() + f.property_type.slice(1),
    });
  }
  if (f.bedrooms !== undefined && f.bedrooms !== null) {
    chips.push({
      key: 'bedrooms',
      label: f.bedrooms === 0 ? 'Studio' : f.bedrooms >= 4 ? '4+ Beds' : `${f.bedrooms} Bed`,
    });
  }
  if (f.min_price && f.min_price > 0) {
    chips.push({ key: 'min_price', label: `Min ${formatShortPrice(f.min_price)} THB` });
  }
  if (f.max_price && f.max_price > 0) {
    chips.push({ key: 'max_price', label: `Up to ${formatShortPrice(f.max_price)} THB` });
  }
  if (f.bts_mrt) {
    chips.push({ key: 'bts_mrt', label: f.bts_mrt });
  }
  if (f.district) {
    chips.push({ key: 'district', label: f.district });
  }
  if (f.pet_friendly) {
    chips.push({ key: 'pet_friendly', label: 'Pet Friendly' });
  }
  if (f.min_sqm && f.min_sqm > 0) {
    chips.push({ key: 'min_sqm', label: `${f.min_sqm}+ sqm` });
  }
  if (f.q?.trim()) {
    chips.push({ key: 'q', label: `"${f.q.trim()}"` });
  }
  return chips;
}

export async function fetchPublicProperties(
  filters: PublicSearchFilters,
  page = 1,
  limit = 24
): Promise<{
  properties: PublicProperty[];
  total: number;
  facets: PublicFacets;
}> {
  const sp = new URLSearchParams();
  if (filters.q) sp.set('q', filters.q);
  if (filters.listing_type) sp.set('listing_type', filters.listing_type);
  if (filters.property_type) sp.set('property_type', filters.property_type);
  if (filters.min_price && filters.min_price > 0) sp.set('min_price', String(filters.min_price));
  if (filters.max_price && filters.max_price > 0) sp.set('max_price', String(filters.max_price));
  if (filters.bedrooms !== undefined && filters.bedrooms !== null) sp.set('bedrooms', String(filters.bedrooms));
  if (filters.bathrooms !== undefined && filters.bathrooms !== null) sp.set('bathrooms', String(filters.bathrooms));
  if (filters.min_sqm && filters.min_sqm > 0) sp.set('min_sqm', String(filters.min_sqm));
  if (filters.max_sqm && filters.max_sqm > 0) sp.set('max_sqm', String(filters.max_sqm));
  if (filters.district) sp.set('district', filters.district);
  if (filters.bts_mrt) sp.set('bts_mrt', filters.bts_mrt);
  if (filters.pet_friendly) sp.set('pet_friendly', 'true');
  if (filters.sort) sp.set('sort', filters.sort);
  sp.set('page', String(page));
  sp.set('limit', String(limit));

  const res = await fetch(`/api/public/properties?${sp.toString()}`);
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to load properties');
  }
  return {
    properties: Array.isArray(data.properties) ? data.properties : [],
    total: Number(data.total || 0),
    facets: data.facets || { districts: [], bts_stations: [], total_published: 0 },
  };
}

export async function fetchPublicPropertyBySlug(slug: string): Promise<PublicProperty | null> {
  const res = await fetch(`/api/public/properties/${encodeURIComponent(slug)}`);
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  return data?.property || null;
}

export async function searchWithAIChat(params: {
  message: string;
  activeFilters: PublicSearchFilters;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  reset?: boolean;
}): Promise<{
  reply: string;
  filters: PublicSearchFilters;
  properties: PublicProperty[];
  nearby_properties: PublicProperty[];
  total: number;
  ai_used: boolean;
  model_used: string;
}> {
  const res = await fetch('/api/public/chat-search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: params.message,
      active_filters: params.activeFilters,
      history: params.history || [],
      reset: Boolean(params.reset),
    }),
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Search failed');
  }
  return {
    reply: String(data.reply || ''),
    filters: data.filters || {},
    properties: Array.isArray(data.properties) ? data.properties : [],
    nearby_properties: Array.isArray(data.nearby_properties) ? data.nearby_properties : [],
    total: Number(data.total || 0),
    ai_used: Boolean(data.ai_used),
    model_used: String(data.model_used || ''),
  };
}

export async function submitPropertyInquiry(payload: {
  property_id: number;
  property_slug: string;
  name: string;
  contact: string;
  message: string;
}): Promise<{ success: boolean; message: string }> {
  const res = await fetch('/api/public/inquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Could not submit inquiry');
  }
  return { success: true, message: data.message || 'Inquiry submitted' };
}
