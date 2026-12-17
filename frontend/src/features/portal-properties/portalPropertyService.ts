import {
  findCustomAIModelById,
  resolveExternalModelCredentials,
} from '../ai-models/aiModelStorage';
import {
  getActiveDefaultCopywriterModel,
  isRunwareTextModelId,
} from '../facebook-import/aiModelUtils';

const API_HOST = 'http://localhost:8085';

export interface PortalProperty {
  id: number;
  slug: string;
  listing_code: string;
  title: string;
  condo_name: string;
  listing_type: 'rent' | 'sale';
  property_type: 'condo' | 'house' | 'townhouse' | 'penthouse' | 'land' | 'commercial';
  price: number;
  currency: string;
  bedrooms: number;
  bathrooms: number;
  size_sqm: number;
  floor: string;
  district: string;
  bts_mrt: string;
  address: string;
  pet_friendly: boolean;
  furnished: string;
  highlights: string[];
  description: string;
  ai_summary: string;
  images: string[];
  thumbnail_url: string;
  contact_line: string;
  contact_phone: string;
  contact_whatsapp: string;
  source_canvas_id: string;
  source_box_id: string;
  source_url: string;
  ai_model_used: string;
  status: 'published' | 'draft' | 'rented' | 'sold';
  view_count: number;
  inquiry_count: number;
  created_at: string;
  updated_at: string;
}

export interface PortalPropertyStats {
  total: number;
  published: number;
  draft: number;
  new_inquiries: number;
  raw_total?: number;
}

export interface PortalRawProperty {
  id: number;
  code: string;
  project: string;
  room_type: string;
  size: string;
  floor: string;
  price: string;
  bts_mrt: string;
  owner_agent: 'Owner' | 'Agent' | string;
  pet_allowed: 'Yes' | 'No' | string;
  from_source: string;
  contact_info: string;
  original_link: string;
  raw_text?: string;
  source_canvas_id?: string;
  source_box_id?: string;
  ai_model_used?: string;
  created_at: string;
  updated_at: string;
}

export interface ExtractedPortalRawProperty {
  code: string;
  project: string;
  room_type: string;
  size: string;
  floor: string;
  price: string;
  bts_mrt: string;
  owner_agent: string;
  pet_allowed: string;
  from_source: string;
  contact_info: string;
  original_link: string;
  ai_used?: boolean;
  model_used?: string;
}

export interface PortalInquiry {
  id: number;
  property_id: number;
  property_slug: string;
  property_title: string;
  name: string;
  contact: string;
  message: string;
  status: 'new' | 'contacted' | 'closed';
  created_at: string;
}

export interface ExtractedPortalProperty {
  title: string;
  condo_name: string;
  listing_type: 'rent' | 'sale';
  property_type: 'condo' | 'house' | 'townhouse' | 'penthouse' | 'land' | 'commercial';
  price: number;
  currency: string;
  bedrooms: number;
  bathrooms: number;
  size_sqm: number;
  floor: string;
  district: string;
  bts_mrt: string;
  address: string;
  pet_friendly: boolean;
  furnished: string;
  highlights: string[];
  description: string;
  ai_summary: string;
  ai_used?: boolean;
  model_used?: string;
}

export function resolvePortalImageUrl(rawUrl?: string): string {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('/storage/')) return `${API_HOST}${s}`;
  return s;
}

export function resolveAIProviderForPortal(model?: string, explicitProvider?: string): {
  model: string;
  provider: string;
  api_key?: string;
  base_url?: string;
} {
  const def = getActiveDefaultCopywriterModel();
  const chosenModel = String(model || def.model || 'gemini-flash-latest').trim();
  const extMatch = findCustomAIModelById(chosenModel, true);
  if (extMatch) {
    const creds = resolveExternalModelCredentials(chosenModel, extMatch.group.engine);
    return {
      model: chosenModel,
      provider: creds.provider || extMatch.group.engine,
      api_key: creds.apiKey,
      base_url: creds.baseUrl,
    };
  }
  let provider = String(explicitProvider || '').trim();
  if (!provider) {
    if (isRunwareTextModelId(chosenModel)) provider = 'runware_ai';
    else if (chosenModel.toLowerCase().startsWith('gpt-') || chosenModel.toLowerCase().startsWith('o1') || chosenModel.toLowerCase().startsWith('o3')) provider = 'openai';
    else if (chosenModel.toLowerCase().startsWith('gemini')) provider = 'google_ai';
    else provider = def.provider || 'google_ai';
  }
  const creds = resolveExternalModelCredentials(chosenModel, provider);
  return {
    model: chosenModel,
    provider: creds.provider || provider,
    api_key: creds.apiKey,
    base_url: creds.baseUrl,
  };
}

export async function extractPortalPropertyWithAI(params: {
  rawText: string;
  model?: string;
  provider?: string;
}): Promise<ExtractedPortalProperty> {
  const resolved = resolveAIProviderForPortal(params.model, params.provider);
  const res = await fetch(`${API_HOST}/api/portal-properties/extract`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      raw_text: params.rawText,
      model: resolved.model,
      provider: resolved.provider,
      api_key: resolved.api_key || '',
      base_url: resolved.base_url || '',
    }),
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to extract property data');
  }
  return data as ExtractedPortalProperty;
}

export async function listPortalProperties(params?: {
  status?: string;
  listing_type?: string;
  q?: string;
}): Promise<{ properties: PortalProperty[]; stats: PortalPropertyStats }> {
  const sp = new URLSearchParams();
  if (params?.status) sp.set('status', params.status);
  if (params?.listing_type) sp.set('listing_type', params.listing_type);
  if (params?.q) sp.set('q', params.q);
  const qs = sp.toString();
  const res = await fetch(`${API_HOST}/api/portal-properties${qs ? `?${qs}` : ''}`);
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to load properties');
  }
  return {
    properties: Array.isArray(data.properties) ? data.properties : [],
    stats: data.stats || { total: 0, published: 0, draft: 0, new_inquiries: 0 },
  };
}

export async function createPortalProperty(payload: Partial<PortalProperty>): Promise<PortalProperty> {
  const res = await fetch(`${API_HOST}/api/portal-properties`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to save property');
  }
  return data.property;
}

export async function updatePortalProperty(
  id: number,
  payload: Partial<PortalProperty> & { has_highlights?: boolean; has_images?: boolean }
): Promise<PortalProperty> {
  const res = await fetch(`${API_HOST}/api/portal-properties/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to update property');
  }
  return data.property;
}

export async function deletePortalProperty(id: number): Promise<void> {
  const res = await fetch(`${API_HOST}/api/portal-properties/${id}`, { method: 'DELETE' });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to delete property');
  }
}

export async function listPortalInquiries(): Promise<PortalInquiry[]> {
  const res = await fetch(`${API_HOST}/api/portal-properties/inquiries`);
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to load inquiries');
  }
  return Array.isArray(data.inquiries) ? data.inquiries : [];
}

export async function updatePortalInquiryStatus(
  id: number,
  status: 'new' | 'contacted' | 'closed'
): Promise<void> {
  const res = await fetch(`${API_HOST}/api/portal-properties/inquiries/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to update inquiry');
  }
}

export interface PortalAISettings {
  model: string;
  provider: string;
  base_url?: string;
  has_api_key?: boolean;
  updated_at?: string;
}

export async function getPortalAISettings(): Promise<PortalAISettings> {
  const res = await fetch(`${API_HOST}/api/portal-properties/ai-settings`);
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to load AI settings');
  }
  return {
    model: String(data.model || ''),
    provider: String(data.provider || ''),
    base_url: String(data.base_url || ''),
    has_api_key: Boolean(data.has_api_key),
    updated_at: data.updated_at,
  };
}

export async function updatePortalAISettings(
  model: string,
  explicitProvider?: string
): Promise<PortalAISettings> {
  const resolved = resolveAIProviderForPortal(model, explicitProvider);
  const res = await fetch(`${API_HOST}/api/portal-properties/ai-settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: resolved.model,
      provider: resolved.provider,
      api_key: resolved.api_key || '',
      base_url: resolved.base_url || '',
    }),
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to save AI settings');
  }
  return {
    model: String(data.model || resolved.model),
    provider: String(data.provider || resolved.provider),
    base_url: String(data.base_url || ''),
    has_api_key: Boolean(data.has_api_key),
    updated_at: data.updated_at,
  };
}

export async function extractPortalRawPropertyWithAI(params: {
  rawText: string;
  condoName?: string;
  sourceUrl?: string;
  sourceFrom?: string;
  listingCode?: string;
  model?: string;
  provider?: string;
}): Promise<ExtractedPortalRawProperty> {
  const resolved = resolveAIProviderForPortal(params.model, params.provider);
  const res = await fetch(`${API_HOST}/api/portal-properties/raw/extract`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      raw_text: params.rawText,
      condo_name: params.condoName || '',
      source_url: params.sourceUrl || '',
      source_from: params.sourceFrom || 'Facebook',
      listing_code: params.listingCode || '',
      model: resolved.model,
      provider: resolved.provider,
      api_key: resolved.api_key || '',
      base_url: resolved.base_url || '',
    }),
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to extract raw property data');
  }
  return data as ExtractedPortalRawProperty;
}

export async function listPortalRawProperties(params?: {
  owner_agent?: string;
  pet_allowed?: string;
  q?: string;
}): Promise<PortalRawProperty[]> {
  const sp = new URLSearchParams();
  if (params?.owner_agent) sp.set('owner_agent', params.owner_agent);
  if (params?.pet_allowed) sp.set('pet_allowed', params.pet_allowed);
  if (params?.q) sp.set('q', params.q);
  const qs = sp.toString();
  const res = await fetch(`${API_HOST}/api/portal-properties/raw${qs ? `?${qs}` : ''}`);
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to load raw data rows');
  }
  return Array.isArray(data.raw_properties) ? data.raw_properties : [];
}

export async function createPortalRawProperty(
  payload: Partial<PortalRawProperty>
): Promise<PortalRawProperty> {
  const res = await fetch(`${API_HOST}/api/portal-properties/raw`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to save raw property row');
  }
  return data.raw_property;
}

export async function updatePortalRawProperty(
  id: number,
  payload: Partial<PortalRawProperty>
): Promise<PortalRawProperty> {
  const res = await fetch(`${API_HOST}/api/portal-properties/raw/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to update raw property row');
  }
  return data.raw_property;
}

export async function deletePortalRawProperty(id: number): Promise<void> {
  const res = await fetch(`${API_HOST}/api/portal-properties/raw/${id}`, { method: 'DELETE' });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to delete raw property row');
  }
}
