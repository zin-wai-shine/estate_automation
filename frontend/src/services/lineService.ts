import { apiUrl } from './apiClient';

export interface LineProfile {
  id: number;
  profile_key: string;
  profile_name: string;
  official_account: string;
  provider_name: string;
  group_id: string;
  token_hint: string;
  has_token: boolean;
  token_source: 'profile' | 'env' | 'none';
  is_default: boolean;
  last_test_status: string;
  last_test_message: string;
  last_tested_at?: string;
  bot_display_name: string;
  bot_basic_id: string;
  created_at: string;
  updated_at: string;
}

export interface LineEnvInfo {
  has_env_token: boolean;
  env_token_hint: string;
  env_group_id: string;
}

export interface LineSendLog {
  id: number;
  profile_id: number;
  profile_key: string;
  profile_name: string;
  node_id: string;
  node_title: string;
  target_group_id: string;
  message_count: number;
  text_preview: string;
  image_urls: string[];
  http_status: number;
  status: 'success' | 'error';
  error_message: string;
  line_request_id: string;
  raw_response: string;
  created_at: string;
}

export type LineLinkMode = 'none' | 'append_text' | 'flex_card' | 'template_button';

export interface LinePushRequest {
  profile_id?: number;
  profile_key?: string;
  node_id?: string;
  node_title?: string;
  override_group_id?: string;
  override_channel_access_token?: string;
  text?: string;
  images?: string[];
  link_url?: string;
  link_label?: string;
  link_mode?: LineLinkMode;
  include_text?: boolean;
  include_images?: boolean;
  validate_reachability?: boolean;
}

export interface LinePushResult {
  success: boolean;
  http_status: number;
  line_request_id?: string;
  profile_id?: number;
  profile_key?: string;
  profile_name?: string;
  token_source?: string;
  target_group_id: string;
  message_count: number;
  link_url?: string;
  link_mode?: string;
  resolved_image_urls?: string[];
  dropped_image_count?: number;
  error?: string;
  line_error_details?: string;
  raw_response?: string;
  timestamp: string;
}

export interface LineTestResult {
  success: boolean;
  http_status: number;
  profile_name: string;
  token_source: string;
  token_hint: string;
  target_group_id: string;
  bot_display_name?: string;
  bot_basic_id?: string;
  bot_picture_url?: string;
  group_name?: string;
  group_verified: boolean;
  group_verify_note?: string;
  error?: string;
  push_test_result?: LinePushResult;
  timestamp: string;
}

function authHeaders(json = true): Record<string, string> {
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('estate_token') || '' : '';
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data?.message === 'Invalid or expired token') {
    throw new Error('Unauthorized: please sign out and sign back in to obtain an active API session.');
  }
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `HTTP ${res.status}`);
  }
  return data as T;
}

export async function listLineProfiles(): Promise<{ profiles: LineProfile[]; env: LineEnvInfo }> {
  const res = await fetch(apiUrl('/api/line/profiles'), { headers: authHeaders(false) });
  return parseJsonOrThrow(res);
}

export async function createLineProfile(input: {
  profile_name: string;
  official_account?: string;
  provider_name?: string;
  group_id: string;
  channel_access_token?: string;
  is_default?: boolean;
}): Promise<{ success: boolean; profile: LineProfile }> {
  const res = await fetch(apiUrl('/api/line/profiles'), {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export async function updateLineProfile(
  id: number,
  input: {
    profile_name?: string;
    official_account?: string;
    provider_name?: string;
    group_id?: string;
    channel_access_token?: string;
    is_default?: boolean;
  }
): Promise<{ success: boolean; profile: LineProfile }> {
  const res = await fetch(apiUrl(`/api/line/profiles/${id}`), {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export async function setDefaultLineProfile(id: number): Promise<{ success: boolean; profile: LineProfile }> {
  const res = await fetch(apiUrl(`/api/line/profiles/${id}/default`), {
    method: 'POST',
    headers: authHeaders(false),
  });
  return parseJsonOrThrow(res);
}

export async function deleteLineProfile(id: number): Promise<{ success: boolean }> {
  const res = await fetch(apiUrl(`/api/line/profiles/${id}`), {
    method: 'DELETE',
    headers: authHeaders(false),
  });
  return parseJsonOrThrow(res);
}

export async function testLineConnection(req: {
  profile_id?: number;
  profile_key?: string;
  override_group_id?: string;
  override_channel_access_token?: string;
  send_test_message?: boolean;
  test_text?: string;
  test_image_url?: string;
  test_link_url?: string;
  test_link_mode?: LineLinkMode;
}): Promise<LineTestResult> {
  const res = await fetch(apiUrl('/api/line/test'), {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(req),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data?.message === 'Invalid or expired token') {
    throw new Error('Unauthorized: please sign out and sign back in to obtain an active API session.');
  }
  if (!res.ok && !data?.error) {
    throw new Error(data?.message || `HTTP ${res.status}`);
  }
  return data as LineTestResult;
}

export async function pushToLine(req: LinePushRequest): Promise<LinePushResult> {
  const res = await fetch(apiUrl('/api/line/push'), {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(req),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data?.message === 'Invalid or expired token') {
    throw new Error('Unauthorized: please sign out and sign back in to obtain an active API session.');
  }
  if (!res.ok && data?.success === undefined) {
    throw new Error(data?.error || data?.message || `HTTP ${res.status}`);
  }
  return data as LinePushResult;
}

export async function uploadLineMediaFile(file: File, validateReachability = false): Promise<{ success: boolean; url: string }> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(apiUrl(`/api/line/media/upload?validate=${validateReachability ? 'true' : 'false'}`), {
    method: 'POST',
    headers: authHeaders(false),
    body: form,
  });
  return parseJsonOrThrow(res);
}

export async function listLineLogs(nodeId?: string, limit = 20): Promise<{ logs: LineSendLog[] }> {
  const q = new URLSearchParams();
  if (nodeId) q.set('node_id', nodeId);
  q.set('limit', String(limit));
  const res = await fetch(apiUrl(`/api/line/logs?${q.toString()}`), {
    headers: authHeaders(false),
  });
  return parseJsonOrThrow(res);
}

/**
 * Converts browser blob: URLs or non-JPEG/PNG data URIs (e.g. WebP / SVG canvas exports)
 * into clean JPEG/PNG data URIs so the Go backend can host and serve them to LINE.
 */
export async function prepareImageForLinePayload(rawUrl: string): Promise<string> {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  const needsCanvasConversion =
    trimmed.startsWith('blob:') ||
    (trimmed.startsWith('data:image/') && !/^data:image\/(jpeg|jpg|png);base64,/i.test(trimmed));

  if (!needsCanvasConversion) {
    return trimmed;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width || 1080;
        canvas.height = img.naturalHeight || img.height || 1080;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(trimmed);
          return;
        }
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/jpeg', 0.92));
      } catch {
        resolve(trimmed);
      }
    };
    img.onerror = () => resolve(trimmed);
    img.src = trimmed;
  });
}
