/**
 * AI Model Credentials & Generation History Storage
 */
import { apiUrl } from '../../services/apiClient';

export interface AIHistoryEntry {
  id: string;
  timestamp: number;
  provider: 'google_ai' | 'runware_ai' | 'openai' | 'laozhang_ai' | string;
  model: string;
  taskType: 'text' | 'image' | 'upscale' | 'format';
  prompt: string;
  inputPreview?: string;
  outputPreview: string;
  outputUrl?: string;
  status: 'success' | 'failed';
  durationMs?: number;
  sourceWorkflow?: string;
}

export interface AIProviderConfig {
  id: string;
  name: string;
  provider: 'runware_ai' | 'google_ai' | 'openai' | 'laozhang_ai' | 'custom';
  apiKey: string;
  status: 'active' | 'warning' | 'error' | 'unconfigured';
  statusMessage?: string;
  balance?: string;
  keyName?: string;
  isPrimary?: boolean;
  enabled?: boolean;
}

const STORAGE_KEY_AI_HISTORY = 'estate_ai_generation_history_v1';
const STORAGE_KEY_AI_PROVIDERS = 'estate_ai_provider_keys_v1';

export const INITIAL_AI_PROVIDERS: AIProviderConfig[] = [
  {
    id: 'prov-runware',
    name: 'Runware AI',
    provider: 'runware_ai',
    apiKey: '',
    keyName: 'Format Masion',
    status: 'active',
    statusMessage: 'Authenticated & Ready (Text LLM + Image Generation & Retouching)',
    balance: '$19.81',
    isPrimary: true,
    enabled: true,
  },
  {
    id: 'prov-google',
    name: 'Google AI (Gemini)',
    provider: 'google_ai',
    apiKey: '',
    keyName: 'Primary Gemini API',
    status: 'warning',
    statusMessage: 'Free-tier quota limited (.env) — enable only with active Gemini quota/key',
    balance: 'Limited Quota',
    isPrimary: false,
    enabled: false,
  },
  {
    id: 'prov-openai',
    name: 'OpenAI (ChatGPT)',
    provider: 'openai',
    apiKey: '',
    keyName: 'OpenAI Dev Key',
    status: 'warning',
    statusMessage: 'Out of credits: Add billing credits at platform.openai.com/billing',
    balance: '$0.00',
    isPrimary: false,
    enabled: false,
  },
  {
    id: 'prov-laozhang',
    name: 'LaoZhang AI Relay',
    provider: 'laozhang_ai',
    apiKey: '',
    keyName: 'LaoZhang Relay API',
    status: 'warning',
    statusMessage: 'Insufficient quota (用户配额不足)',
    balance: '0 Quota',
    isPrimary: false,
    enabled: false,
  },
];

const INITIAL_HISTORY_SEED: AIHistoryEntry[] = [
  {
    id: 'hist-1',
    timestamp: Date.now() - 1000 * 60 * 12,
    provider: 'google_ai',
    model: 'gemini-flash-latest',
    taskType: 'text',
    prompt: 'Convert the raw property data below into a professional Facebook rental post for Myanmar customers in Bangkok.',
    inputPreview: 'Regent Home Bangna, 25th Floor, 28 Sq.m. 1 Bedroom, 11,000 THB, near BTS Bangna',
    outputPreview: '11,000 THB နဲ့ BTS Bangna ဘူတာအနီး Regent Home Bangna မှာ 25th Floor က 28 Sq.m. ကျယ်ဝန်းတဲ့ 1 Bedroom အခန်းသန့်လေး ငှားဖို့ရှိပါတယ်ရှင့်။\n\nRegent Home Bangna | 1 Bedroom | 28 Sq.m. | 25th Floor, Building D | 11,000 THB\n\n𝗣𝗿𝗼𝗽𝗲𝗿𝘁𝘆 𝗢𝘃𝗲𝗿𝘃𝗶𝗲𝘄\n• 1 Bedroom | 1 Bathroom\n• Size: 28 Sq.m.\n• Building D | 25th Floor\n• Fully Furnished & Ready to Move In\n\n🔴 𝗦𝗲𝗿𝘃𝗶𝗰𝗲 𝗙𝗲𝗲 လုံးဝမရှိပါဘူးရှင့် 🔴\n\n#RegentHomeBangna #BangnaCondo #RentCondoBangkok',
    status: 'success',
    durationMs: 780,
    sourceWorkflow: 'Workflow #1',
  },
  {
    id: 'hist-2',
    timestamp: Date.now() - 1000 * 60 * 35,
    provider: 'runware_ai',
    model: 'runware:101@1',
    taskType: 'image',
    prompt: 'Real estate interior luxury enhancement, clean architectural lighting, 8k resolution detail',
    inputPreview: 'Living Room HD Photo (1920x1080)',
    outputPreview: 'Enhanced high-dynamic-range photo with balanced ambient lighting and noise reduction.',
    outputUrl: 'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=800&q=80',
    status: 'success',
    durationMs: 1120,
    sourceWorkflow: 'Workflow #1',
  },
  {
    id: 'hist-3',
    timestamp: Date.now() - 1000 * 60 * 60 * 2,
    provider: 'google_ai',
    model: 'gemini-1.5-pro',
    taskType: 'text',
    prompt: 'Thai & English dual rental listing pitch with urgent CTA',
    inputPreview: 'Ashton Asoke, 35 sqm 1-bed, 35k THB/mo, near BTS Asok',
    outputPreview: 'Ashton Asoke - Ultra Luxury 1-Bedroom for Rent!\n35 Sq.m. on high floor with panoramic skyline views.\nOnly 35,000 THB/month. Steps from BTS Asok & MRT Sukhumvit.',
    status: 'success',
    durationMs: 1450,
    sourceWorkflow: 'Condo Rental Preset',
  },
];

export const getAIHistory = (): AIHistoryEntry[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_AI_HISTORY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY_AI_HISTORY, JSON.stringify(INITIAL_HISTORY_SEED));
      return INITIAL_HISTORY_SEED;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('Failed to load AI history:', err);
    return INITIAL_HISTORY_SEED;
  }
};

export const addAIHistoryEntry = (
  entry: Omit<AIHistoryEntry, 'id' | 'timestamp'>
): AIHistoryEntry => {
  const current = getAIHistory();
  const newEntry: AIHistoryEntry = {
    ...entry,
    id: `hist-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    timestamp: Date.now(),
  };
  const updated = [newEntry, ...current].slice(0, 100);
  try {
    localStorage.setItem(STORAGE_KEY_AI_HISTORY, JSON.stringify(updated));
    window.dispatchEvent(new Event('estate_ai_history_updated'));
    scheduleAIModelsConfigSync();
  } catch (err) {
    console.warn('Failed to save AI history:', err);
  }
  return newEntry;
};

export const deleteAIHistoryEntry = (id: string): void => {
  const current = getAIHistory();
  const updated = current.filter((item) => item.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY_AI_HISTORY, JSON.stringify(updated));
    window.dispatchEvent(new Event('estate_ai_history_updated'));
    scheduleAIModelsConfigSync();
  } catch (err) {
    console.warn('Failed to delete history item:', err);
  }
};

export const clearAIHistory = (): void => {
  try {
    localStorage.setItem(STORAGE_KEY_AI_HISTORY, JSON.stringify([]));
    window.dispatchEvent(new Event('estate_ai_history_updated'));
    scheduleAIModelsConfigSync();
  } catch (err) {
    console.warn('Failed to clear AI history:', err);
  }
};

export const getAIProviders = (): AIProviderConfig[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_AI_PROVIDERS);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY_AI_PROVIDERS, JSON.stringify(INITIAL_AI_PROVIDERS));
      return INITIAL_AI_PROVIDERS;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return INITIAL_AI_PROVIDERS;
    return parsed.map((p: AIProviderConfig) => {
      if (typeof p.enabled === 'boolean') return p;
      const inferredEnabled =
        p.provider === 'runware_ai' ||
        (Boolean(p.apiKey && p.apiKey.trim()) && p.status === 'active');
      return { ...p, enabled: inferredEnabled };
    });
  } catch (err) {
    console.warn('Failed to load AI providers:', err);
    return INITIAL_AI_PROVIDERS;
  }
};

export const isAIProviderActive = (providerName?: string): boolean => {
  const norm = String(providerName || '').toLowerCase().trim();
  if (!norm) return false;
  const provs = getAIProviders();
  const match = provs.find((p) => p.provider === norm);
  if (!match) return false;
  return match.enabled !== undefined ? Boolean(match.enabled) : match.status === 'active';
};

export const saveAIProvider = (provider: AIProviderConfig): void => {
  const current = getAIProviders();
  const existingIdx = current.findIndex((p) => p.id === provider.id || p.provider === provider.provider);
  let updated: AIProviderConfig[];
  if (existingIdx >= 0) {
    updated = [...current];
    updated[existingIdx] = { ...updated[existingIdx], ...provider };
  } else {
    updated = [...current, provider];
  }
  try {
    localStorage.setItem(STORAGE_KEY_AI_PROVIDERS, JSON.stringify(updated));
    window.dispatchEvent(new Event('estate_ai_providers_updated'));
    scheduleAIModelsConfigSync();
  } catch (err) {
    console.warn('Failed to save AI provider:', err);
  }
};

// ─── Dynamic Custom Runware Models & Routing Persistence ─────────────────────

export type RunwareModelPurpose = 'text' | 'enhance' | 'upscale' | 'hero' | 'all';
export type RunwareModelTaskType = 'auto' | 'textInference' | 'imageInference' | 'upscale';

export interface CustomRunwareModel {
  id: string;
  name: string;
  purpose: RunwareModelPurpose;
  taskType: RunwareModelTaskType;
  active?: boolean;
  createdAt: number;
}

export interface ModelRoutingPrefs {
  copywriterProvider?: string;
  copywriterModel: string;
  imageEnhanceModel: string;
  heroModel: string;
}

export const RUNWARE_TEXT_LLM_CATALOG: Array<{ id: string; name: string }> = [
  { id: 'google-gemini-3-5-flash', name: 'Runware · Gemini 3.5 Flash' },
  { id: 'google-gemini-3-1-flash-lite', name: 'Runware · Gemini 3.1 Flash Lite' },
  { id: 'google-gemini-3-flash', name: 'Runware · Gemini 3 Flash' },
  { id: 'openai-gpt-5-4-mini', name: 'Runware · GPT-5.4 Mini' },
  { id: 'openai-gpt-5-4', name: 'Runware · GPT-5.4' },
  { id: 'anthropic-claude-sonnet-4-6', name: 'Runware · Claude Sonnet 4.6' },
  { id: 'deepseek-v4-flash', name: 'Runware · DeepSeek V4 Flash' },
  { id: 'minimax-m3', name: 'Runware · MiniMax M3' },
];

const STORAGE_KEY_CUSTOM_RUNWARE_MODELS = 'bave_custom_runware_models_v1';
const STORAGE_KEY_MODEL_ROUTING = 'bave_model_routing_v1';
const CUSTOM_RUNWARE_MODELS_EVENT = 'bave_custom_runware_models_updated';
const MODEL_ROUTING_UPDATED_EVENT = 'bave_model_routing_updated';

const DEFAULT_CUSTOM_RUNWARE_MODELS: CustomRunwareModel[] = [
  {
    id: 'topazlabs:wonder@3.5',
    name: 'Topaz Labs Wonder 3.5',
    purpose: 'upscale',
    taskType: 'upscale',
    createdAt: 1700000000000,
  },
];

export const getCustomRunwareModels = (): CustomRunwareModel[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CUSTOM_RUNWARE_MODELS);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY_CUSTOM_RUNWARE_MODELS, JSON.stringify(DEFAULT_CUSTOM_RUNWARE_MODELS));
      return DEFAULT_CUSTOM_RUNWARE_MODELS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_CUSTOM_RUNWARE_MODELS;
  } catch {
    return DEFAULT_CUSTOM_RUNWARE_MODELS;
  }
};

export const addCustomRunwareModel = (model: Omit<CustomRunwareModel, 'createdAt'>): CustomRunwareModel[] => {
  const cleanId = model.id.trim();
  const cleanName = model.name.trim() || cleanId;
  if (!cleanId) return getCustomRunwareModels();
  const current = getCustomRunwareModels();
  const filtered = current.filter((m) => m.id.toLowerCase() !== cleanId.toLowerCase());
  const next: CustomRunwareModel[] = [
    ...filtered,
    {
      id: cleanId,
      name: cleanName,
      purpose: model.purpose || 'all',
      taskType: model.taskType || 'auto',
      active: model.active !== false,
      createdAt: Date.now(),
    },
  ];
  try {
    localStorage.setItem(STORAGE_KEY_CUSTOM_RUNWARE_MODELS, JSON.stringify(next));
    window.dispatchEvent(new Event(CUSTOM_RUNWARE_MODELS_EVENT));
    scheduleAIModelsConfigSync();
  } catch (err) {
    console.warn('Failed to save custom Runware model:', err);
  }
  return next;
};

export const toggleCustomRunwareModelActive = (id: string, active?: boolean): CustomRunwareModel[] => {
  const next = getCustomRunwareModels().map((m) => {
    if (m.id.toLowerCase() !== id.toLowerCase()) return m;
    const nextActive = typeof active === 'boolean' ? active : m.active === false;
    return { ...m, active: nextActive };
  });
  try {
    localStorage.setItem(STORAGE_KEY_CUSTOM_RUNWARE_MODELS, JSON.stringify(next));
    window.dispatchEvent(new Event(CUSTOM_RUNWARE_MODELS_EVENT));
    scheduleAIModelsConfigSync();
  } catch (err) {
    console.warn('Failed to toggle custom Runware model:', err);
  }
  return next;
};

export const removeCustomRunwareModel = (id: string): CustomRunwareModel[] => {
  const next = getCustomRunwareModels().filter((m) => m.id.toLowerCase() !== id.toLowerCase());
  try {
    localStorage.setItem(STORAGE_KEY_CUSTOM_RUNWARE_MODELS, JSON.stringify(next));
    window.dispatchEvent(new Event(CUSTOM_RUNWARE_MODELS_EVENT));
    scheduleAIModelsConfigSync();
  } catch (err) {
    console.warn('Failed to remove custom Runware model:', err);
  }
  return next;
};

export const subscribeCustomRunwareModels = (listener: () => void): (() => void) => {
  const handler = () => listener();
  window.addEventListener(CUSTOM_RUNWARE_MODELS_EVENT, handler);
  window.addEventListener(CUSTOM_AI_GROUPS_EVENT, handler);
  window.addEventListener('estate_ai_providers_updated', handler);
  window.addEventListener(MODEL_ROUTING_UPDATED_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(CUSTOM_RUNWARE_MODELS_EVENT, handler);
    window.removeEventListener(CUSTOM_AI_GROUPS_EVENT, handler);
    window.removeEventListener('estate_ai_providers_updated', handler);
    window.removeEventListener(MODEL_ROUTING_UPDATED_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
};

// ─── Strict Text LLM vs Image Generation Model Classification ──────────────────

const EXPLICIT_IMAGE_MODEL_MARKERS = [
  'gpt-image',
  'gpt-4o-image',
  'dall-e',
  'imagen',
  'flux',
  'sdxl',
  'stable-diffusion',
  'midjourney',
  'recraft',
  'ideogram',
  'seedream',
  'nano-banana',
  'nanobanana',
  'kolors',
  'cogview',
  'qwen-image',
  'sora_image',
  'sora-image',
  'grok-2-image',
  'grok-imagine',
  'wanx',
  'hidream',
  'topazlabs:',
  'runware:',
  'civitai:',
  'bfl:',
  '-image',
  'image-generation',
  'image-edit',
];

const TEXT_OR_VISION_LLM_PREFIXES = [
  'claude-',
  'anthropic',
  'deepseek-',
  'llama-',
  'meta-llama',
  'mistral',
  'mixtral',
  'moonshot',
  'kimi-',
  'glm-',
  'zai-glm',
  'o1',
  'o3',
  'o4',
  'gpt-3',
  'gpt-5',
  'gpt-6',
  'openai-gpt-',
  'google-gemini-',
  'google-gemma-',
];

/**
 * Returns true ONLY for explicit image generation / image-to-image editing models.
 * Vision-capable Text LLMs (like claude-opus-4-8, gpt-4o, gpt-6.2-astra, gemini-2.5-flash)
 * accept image input but CANNOT generate or edit images, so this returns false for them.
 */
export const isExplicitImageGenerationModelId = (modelId?: string): boolean => {
  const low = String(modelId || '').trim().toLowerCase();
  if (!low) return false;
  if (low === 'upscale' || low === 'watermark' || low === 'chatgpt_browser') {
    return low === 'upscale';
  }
  // Never misclassify Claude/Anthropic or standard GPT-5/6/O-series reasoning text models as image generators
  if (low.startsWith('claude-') || low.includes('claude')) return false;
  if (/^(o[134](-|$)|gpt-3|gpt-5|gpt-6|deepseek|llama|mistral|mixtral)/.test(low)) return false;
  if (low.startsWith('gpt-4') && !low.includes('gpt-4o-image') && !low.includes('gpt-image')) return false;

  return EXPLICIT_IMAGE_MODEL_MARKERS.some((marker) => low.includes(marker));
};

/**
 * Returns true for Text / Multimodal-Input LLMs that understand text & images as input
 * but do NOT generate or edit output images on /images/edits.
 */
export const isTextOnlyOrVisionLLMId = (modelId?: string): boolean => {
  const low = String(modelId || '').trim().toLowerCase();
  if (!low) return false;
  if (isExplicitImageGenerationModelId(low)) return false;
  if (TEXT_OR_VISION_LLM_PREFIXES.some((pfx) => low.startsWith(pfx) || low.includes(pfx))) return true;
  if (low.startsWith('gpt-4')) return true;
  if (low.startsWith('gemini-') || low.startsWith('gemma-')) return true;
  if (low.startsWith('qwen') && !low.includes('image')) return true;
  if (low.startsWith('grok') && !low.includes('image') && !low.includes('imagine')) return true;
  if (RUNWARE_TEXT_LLM_CATALOG.some((m) => m.id.toLowerCase() === low)) return true;
  return false;
};

/**
 * Returns true when an external custom group child model is a genuine Image Generation model
 * (never allows Text LLMs like claude-opus-4-8 into image editing dropdowns).
 */
export const isExternalChildImageCapable = (child: { id: string; purpose?: RunwareModelPurpose }): boolean => {
  if (isTextOnlyOrVisionLLMId(child.id)) return false;
  if (isExplicitImageGenerationModelId(child.id)) return true;
  return child.purpose === 'all' || child.purpose === 'enhance' || child.purpose === 'upscale' || child.purpose === 'hero';
};

// ─── Dynamic Custom Non-Runware AI Models (Main Title -> Child Models) ───────

export type ExternalAIEngine = 'google_ai' | 'openai' | 'laozhang_ai' | 'custom_openai';

export interface InspectedAIModel {
  id: string;
  name: string;
  purpose: RunwareModelPurpose;
  owned_by?: string;
}

export interface AIKeyQuotaInfo {
  name?: string;
  key_prefix?: string;
  enabled?: boolean;
  created_at?: string;
  expires_at?: string;
  quota_limit?: number;
  quota_used?: number;
  used_today?: number;
  effective_rpm?: number;
  effective_tpm?: number;
  total_requests?: number;
  status_flags?: {
    expired?: boolean;
    quota_exhausted?: boolean;
  };
  conversion?: {
    models?: Array<{
      slug: string;
      name?: string;
      input_price_per_1m?: number;
    }>;
  };
  checkedAt: number;
}

export interface CustomAIModelChild {
  id: string;
  name: string;
  purpose: RunwareModelPurpose;
  active?: boolean;
  createdAt: number;
}

export interface CustomAIModelGroup {
  id: string;
  title: string;
  engine: ExternalAIEngine;
  baseUrl?: string;
  apiKey?: string;
  active?: boolean;
  models: CustomAIModelChild[];
  discoveredModels?: InspectedAIModel[];
  quotaInfo?: AIKeyQuotaInfo;
  createdAt: number;
}

const STORAGE_KEY_CUSTOM_AI_GROUPS = 'bave_custom_external_ai_groups_v1';
const CUSTOM_AI_GROUPS_EVENT = 'bave_custom_external_ai_groups_updated';

export const getCustomAIModelGroups = (): CustomAIModelGroup[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CUSTOM_AI_GROUPS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const persistCustomAIModelGroups = (next: CustomAIModelGroup[]): CustomAIModelGroup[] => {
  try {
    localStorage.setItem(STORAGE_KEY_CUSTOM_AI_GROUPS, JSON.stringify(next));
    window.dispatchEvent(new Event(CUSTOM_AI_GROUPS_EVENT));
    scheduleAIModelsConfigSync();
  } catch (err) {
    console.warn('Failed to save custom non-Runware AI groups:', err);
  }
  return next;
};

export const addCustomAIModelGroup = (input: {
  title: string;
  engine: ExternalAIEngine;
  baseUrl?: string;
  apiKey?: string;
  models?: Omit<CustomAIModelChild, 'createdAt'>[];
  discoveredModels?: InspectedAIModel[];
  quotaInfo?: AIKeyQuotaInfo;
}): CustomAIModelGroup[] => {
  const cleanTitle = input.title.trim();
  if (!cleanTitle) return getCustomAIModelGroups();
  const current = getCustomAIModelGroups();
  const nextGroup: CustomAIModelGroup = {
    id: `extgrp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    engine: input.engine || 'openai',
    baseUrl: input.baseUrl?.trim() || undefined,
    apiKey: input.apiKey?.trim() || undefined,
    active: true,
    models: (input.models || []).map((m) => ({
      ...m,
      active: m.active !== false,
      createdAt: Date.now(),
    })),
    ...(input.discoveredModels ? { discoveredModels: input.discoveredModels } : {}),
    ...(input.quotaInfo ? { quotaInfo: input.quotaInfo } : {}),
    createdAt: Date.now(),
  };
  return persistCustomAIModelGroups([...current, nextGroup]);
};

export const addMultipleChildrenToCustomAIGroup = (
  groupId: string,
  children: Array<{ id: string; name?: string; purpose?: RunwareModelPurpose }>
): CustomAIModelGroup[] => {
  const cleanItems = children
    .map((c) => ({
      id: c.id.trim(),
      name: (c.name || '').trim() || c.id.trim(),
      purpose: c.purpose || 'text',
    }))
    .filter((c) => Boolean(c.id));
  if (cleanItems.length === 0) return getCustomAIModelGroups();

  const next = getCustomAIModelGroups().map((g) => {
    if (g.id !== groupId) return g;
    const existingMap = new Map<string, CustomAIModelChild>();
    for (const m of g.models || []) {
      existingMap.set(m.id.toLowerCase(), m);
    }
    for (const c of cleanItems) {
      const prev = existingMap.get(c.id.toLowerCase());
      existingMap.set(c.id.toLowerCase(), {
        id: c.id,
        name: c.name,
        purpose: c.purpose,
        active: prev ? prev.active !== false : true,
        createdAt: prev ? prev.createdAt : Date.now(),
      });
    }
    return { ...g, models: Array.from(existingMap.values()) };
  });
  return persistCustomAIModelGroups(next);
};

export interface InspectAIKeyResponse {
  success: boolean;
  normalized_base?: string;
  origin?: string;
  models?: InspectedAIModel[];
  quota?: Omit<AIKeyQuotaInfo, 'checkedAt'> | null;
  model_fetch_note?: string;
  error?: string;
}

export const inspectAIKeyToken = async (params: {
  engine: ExternalAIEngine;
  baseUrl?: string;
  apiKey: string;
}): Promise<InspectAIKeyResponse> => {
  const endpoints = ['/api/facebook-import/inspect-ai-key', 'http://localhost:8085/api/facebook-import/inspect-ai-key'];
  let lastErr = 'Unable to reach backend inspect-ai-key endpoint';
  for (const ep of endpoints) {
    try {
      const resp = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          engine: params.engine,
          base_url: params.baseUrl || '',
          api_key: params.apiKey,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.success) {
        return data as InspectAIKeyResponse;
      }
      if (data?.error) {
        lastErr = data.error;
      } else if (data?.message) {
        lastErr = data.message;
      } else {
        lastErr = `HTTP ${resp.status}`;
      }
      // If backend replied with an explicit API validation error (400/401), stop retrying fallback endpoint
      if (resp.status >= 400 && resp.status < 500) {
        return { success: false, error: lastErr };
      }
    } catch (err: any) {
      lastErr = err?.message || lastErr;
    }
  }
  return { success: false, error: lastErr };
};

export const updateCustomAIModelGroup = (
  groupId: string,
  patch: Partial<Omit<CustomAIModelGroup, 'id' | 'createdAt'>>
): CustomAIModelGroup[] => {
  const next = getCustomAIModelGroups().map((g) => (g.id === groupId ? { ...g, ...patch } : g));
  return persistCustomAIModelGroups(next);
};

export const removeCustomAIModelGroup = (groupId: string): CustomAIModelGroup[] => {
  const next = getCustomAIModelGroups().filter((g) => g.id !== groupId);
  return persistCustomAIModelGroups(next);
};

export const addChildToCustomAIGroup = (
  groupId: string,
  child: { id: string; name?: string; purpose?: RunwareModelPurpose }
): CustomAIModelGroup[] => {
  const cleanId = child.id.trim();
  if (!cleanId) return getCustomAIModelGroups();
  const cleanName = (child.name || '').trim() || cleanId;
  const next = getCustomAIModelGroups().map((g) => {
    if (g.id !== groupId) return g;
    const filtered = (g.models || []).filter((m) => m.id.toLowerCase() !== cleanId.toLowerCase());
    return {
      ...g,
      models: [
        ...filtered,
        {
          id: cleanId,
          name: cleanName,
          purpose: child.purpose || 'text',
          active: true,
          createdAt: Date.now(),
        },
      ],
    };
  });
  return persistCustomAIModelGroups(next);
};

export const toggleChildInCustomAIGroup = (
  groupId: string,
  modelId: string,
  active?: boolean
): CustomAIModelGroup[] => {
  const next = getCustomAIModelGroups().map((g) => {
    if (g.id !== groupId) return g;
    return {
      ...g,
      models: (g.models || []).map((m) => {
        if (m.id.toLowerCase() !== modelId.toLowerCase()) return m;
        const nextActive = typeof active === 'boolean' ? active : m.active === false;
        return { ...m, active: nextActive };
      }),
    };
  });
  return persistCustomAIModelGroups(next);
};

export const updateChildPurposeInCustomAIGroup = (
  groupId: string,
  modelId: string,
  purpose: RunwareModelPurpose
): CustomAIModelGroup[] => {
  const next = getCustomAIModelGroups().map((g) => {
    if (g.id !== groupId) return g;
    return {
      ...g,
      models: (g.models || []).map((m) =>
        m.id.toLowerCase() === modelId.toLowerCase() ? { ...m, purpose } : m
      ),
    };
  });
  return persistCustomAIModelGroups(next);
};

export const removeChildFromCustomAIGroup = (
  groupId: string,
  modelId: string
): CustomAIModelGroup[] => {
  const next = getCustomAIModelGroups().map((g) => {
    if (g.id !== groupId) return g;
    return {
      ...g,
      models: (g.models || []).filter((m) => m.id.toLowerCase() !== modelId.toLowerCase()),
    };
  });
  return persistCustomAIModelGroups(next);
};

export const findCustomAIModelById = (
  modelId?: string,
  requireActive: boolean = true
): { group: CustomAIModelGroup; model: CustomAIModelChild } | null => {
  const low = String(modelId || '').trim().toLowerCase();
  if (!low) return null;
  for (const g of getCustomAIModelGroups()) {
    if (requireActive && g.active === false) continue;
    const found = (g.models || []).find(
      (m) => m.id.toLowerCase() === low && (!requireActive || m.active !== false)
    );
    if (found) return { group: g, model: found };
    const foundDiscovered = (g.discoveredModels || []).find(
      (dm) => dm.id.toLowerCase() === low
    );
    if (foundDiscovered) {
      return {
        group: g,
        model: {
          id: foundDiscovered.id,
          name: foundDiscovered.name || foundDiscovered.id,
          purpose: foundDiscovered.purpose || 'text',
          active: true,
          createdAt: g.createdAt,
        },
      };
    }
  }
  return null;
};

export const findCustomAIGroupById = (
  groupId?: string,
  requireActive: boolean = true
): CustomAIModelGroup | null => {
  const clean = String(groupId || '').trim();
  if (!clean) return null;
  const grp = getCustomAIModelGroups().find((g) => g.id === clean);
  if (!grp) return null;
  if (requireActive && grp.active === false) return null;
  return grp;
};

export const getCustomExternalImageModelsForGroup = (grp: CustomAIModelGroup): CustomAIModelChild[] => {
  const result: CustomAIModelChild[] = [];
  const seen = new Set<string>();
  const disabledSet = new Set(
    (grp.models || []).filter((m) => m.active === false).map((m) => m.id.toLowerCase())
  );

  for (const m of grp.models || []) {
    if (m.active === false || !isExternalChildImageCapable(m)) continue;
    const k = m.id.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      result.push(m);
    }
  }
  for (const dm of grp.discoveredModels || []) {
    const k = dm.id.toLowerCase();
    if (disabledSet.has(k) || seen.has(k)) continue;
    if (!isExternalChildImageCapable({ id: dm.id, purpose: dm.purpose })) continue;
    seen.add(k);
    result.push({
      id: dm.id,
      name: dm.name || dm.id,
      purpose: dm.purpose || 'all',
      active: true,
      createdAt: grp.createdAt,
    });
  }
  return result;
};

export const resolveExternalModelCredentials = (
  modelId?: string,
  provider?: string,
  providerGroupId?: string
): { provider: string; apiKey?: string; baseUrl?: string; group?: CustomAIModelGroup } => {
  const rawModel = String(modelId || '').trim();
  const explicitGrpId = rawModel.startsWith('extgroup:') ? rawModel.slice('extgroup:'.length) : providerGroupId;
  if (explicitGrpId) {
    const explicitGrp = findCustomAIGroupById(explicitGrpId, true);
    if (explicitGrp) {
      const engine = explicitGrp.engine;
      const provConfig = getAIProviders().find((p) => p.provider === engine);
      return {
        provider: engine,
        apiKey: explicitGrp.apiKey?.trim() || provConfig?.apiKey?.trim() || undefined,
        baseUrl: explicitGrp.baseUrl?.trim() || undefined,
        group: explicitGrp,
      };
    }
  }

  const extMatch = findCustomAIModelById(rawModel, true);
  if (extMatch) {
    const engine = extMatch.group.engine;
    const provConfig = getAIProviders().find((p) => p.provider === engine);
    return {
      provider: engine,
      apiKey: extMatch.group.apiKey?.trim() || provConfig?.apiKey?.trim() || undefined,
      baseUrl: extMatch.group.baseUrl?.trim() || undefined,
      group: extMatch.group,
    };
  }
  const cleanProv = String(provider || '').trim();
  const provConfig = getAIProviders().find((p) => p.provider === cleanProv);
  return {
    provider: cleanProv,
    apiKey: provConfig?.apiKey?.trim() || undefined,
  };
};

/**
 * Collects active configured image-generation fallback targets across Custom External AI groups
 * and active Runware AI so image enhancement can fall back cleanly when a primary image model fails
 * or when a user only had a Text LLM selected.
 */
export const getFallbackImageModelTargets = (
  excludeModel?: string,
  excludeBaseUrl?: string
): Array<{ provider: string; model: string; api_key?: string; base_url?: string }> => {
  const targets: Array<{ provider: string; model: string; api_key?: string; base_url?: string }> = [];
  const seen = new Set<string>();
  const exModel = String(excludeModel || '').trim().toLowerCase();
  const exBase = String(excludeBaseUrl || '').trim().toLowerCase();

  for (const grp of getCustomAIModelGroups()) {
    if (grp.active === false) continue;
    const creds = getAIProviders().find((p) => p.provider === grp.engine);
    const apiKey = grp.apiKey?.trim() || creds?.apiKey?.trim() || undefined;
    const baseUrl = grp.baseUrl?.trim() || undefined;
    for (const m of grp.models || []) {
      if (m.active === false || !isExternalChildImageCapable(m)) continue;
      const key = `${grp.engine}|${m.id.toLowerCase()}|${(baseUrl || '').toLowerCase()}`;
      if (m.id.toLowerCase() === exModel && (baseUrl || '').toLowerCase() === exBase) continue;
      if (!seen.has(key)) {
        seen.add(key);
        targets.push({ provider: grp.engine, model: m.id, api_key: apiKey, base_url: baseUrl });
      }
    }
  }

  if (isAIProviderActive('runware_ai')) {
    const rwKey = getAIProviders().find((p) => p.provider === 'runware_ai')?.apiKey?.trim() || undefined;
    for (const rwModel of ['runware:101@1', 'runware:100@1']) {
      if (rwModel === exModel) continue;
      const k = `runware_ai|${rwModel}`;
      if (!seen.has(k)) {
        seen.add(k);
        targets.push({ provider: 'runware_ai', model: rwModel, api_key: rwKey });
      }
    }
  }

  return targets;
};

export interface CheckImageModelsResult {
  success: boolean;
  normalized_base?: string;
  image_models: InspectedAIModel[];
  text_models: InspectedAIModel[];
  total_models: number;
  error?: string;
}

export const checkProviderImageModels = async (params: {
  engine: ExternalAIEngine;
  apiKey: string;
  baseUrl?: string;
}): Promise<CheckImageModelsResult> => {
  const res = await fetch('http://localhost:8085/api/facebook-import/check-image-models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      engine: params.engine,
      api_key: params.apiKey.trim(),
      base_url: params.baseUrl?.trim() || '',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    return {
      success: false,
      image_models: [],
      text_models: [],
      total_models: 0,
      error: data.error || data.message || `HTTP ${res.status}`,
    };
  }
  return {
    success: true,
    normalized_base: data.normalized_base,
    image_models: Array.isArray(data.image_models) ? data.image_models : [],
    text_models: Array.isArray(data.text_models) ? data.text_models : [],
    total_models: Number(data.total_models || 0),
  };
};

/**
 * Builds the /enhance-image payload cleanly:
 * - Resolves API key / base_url for the selected model's provider
 * - Resolves optional Prompt/Instruction Text LLM credentials (or promotes a selected Text LLM)
 * - Supplies active fallback image models across enabled providers
 */
export const buildEnhanceImageRequestPayload = (params: {
  box?: {
    provider?: string;
    providerGroupId?: string;
    model?: string;
    promptLlmProvider?: string;
    promptLlmModel?: string;
    allowImageFallback?: boolean;
    title?: string;
    templateId?: string;
    strength?: number;
  };
  provider?: string;
  model?: string;
  image_url: string;
  image_urls?: string[];
  prompt_id?: string;
  prompt_name?: string;
  prompt_instructions: string;
  strength?: number;
}) => {
  const rawProvider = params.provider || params.box?.provider || 'runware_ai';
  const rawModel = params.model || params.box?.model || 'runware:101@1';
  const resolvedCreds = resolveExternalModelCredentials(rawModel, rawProvider, params.box?.providerGroupId);
  const provider = resolvedCreds.provider || rawProvider;
  const normalizedModel = rawModel.startsWith('extgroup:') ? '__auto_provider__' : rawModel;

  let promptLlmModel = params.box?.promptLlmModel?.trim() || '';
  let promptLlmProvider = params.box?.promptLlmProvider?.trim() || '';
  if (!promptLlmModel && isTextOnlyOrVisionLLMId(normalizedModel)) {
    promptLlmModel = normalizedModel;
    promptLlmProvider = provider;
  }
  const promptCreds = promptLlmModel
    ? resolveExternalModelCredentials(promptLlmModel, promptLlmProvider)
    : { provider: '' };

  const shouldIncludeFallbacks =
    params.box?.allowImageFallback !== undefined
      ? params.box.allowImageFallback
      : !params.box?.providerGroupId;
  const fallbackImageModels = shouldIncludeFallbacks
    ? getFallbackImageModelTargets(normalizedModel, resolvedCreds.baseUrl)
    : [];

  return {
    image_url: params.image_url,
    ...(params.image_urls && params.image_urls.length > 0 ? { image_urls: params.image_urls } : {}),
    provider,
    model: normalizedModel,
    ...(resolvedCreds.apiKey ? { api_key: resolvedCreds.apiKey } : {}),
    ...(resolvedCreds.baseUrl ? { base_url: resolvedCreds.baseUrl } : {}),
    ...(promptLlmModel
      ? {
          prompt_llm_provider: promptCreds.provider || promptLlmProvider,
          prompt_llm_model: promptLlmModel,
          ...(promptCreds.apiKey ? { prompt_llm_api_key: promptCreds.apiKey } : {}),
          ...(promptCreds.baseUrl ? { prompt_llm_base_url: promptCreds.baseUrl } : {}),
        }
      : {}),
    ...(fallbackImageModels.length > 0 ? { fallback_image_models: fallbackImageModels } : {}),
    ...(params.prompt_id ? { prompt_id: params.prompt_id } : {}),
    prompt_name: params.prompt_name || params.box?.title || 'Image Enhancement',
    prompt_instructions: params.prompt_instructions,
    strength: params.strength ?? params.box?.strength ?? 0.25,
  };
};

export const getModelRoutingPrefs = (): ModelRoutingPrefs => {
  const runwareActive = isAIProviderActive('runware_ai');
  const googleActive = isAIProviderActive('google_ai');
  const defaults: ModelRoutingPrefs = {
    copywriterProvider: runwareActive && !googleActive ? 'runware_ai' : 'google_ai',
    copywriterModel: runwareActive && !googleActive ? 'google-gemini-3-5-flash' : 'gemini-flash-latest',
    imageEnhanceModel: 'runware:100@1',
    heroModel: 'chatgpt_browser',
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MODEL_ROUTING);
    if (!raw) return defaults;
    const parsed = { ...defaults, ...JSON.parse(raw) };
    // Auto-switch legacy unconfigured Gemini routing to Runware when only Runware is active
    if (runwareActive && !googleActive && !parsed.copywriterProvider) {
      const mLow = String(parsed.copywriterModel || '').toLowerCase();
      if (!mLow || mLow === 'gemini-flash-latest' || mLow === 'gemini-1.5-flash' || mLow === 'gemini-1.5-pro') {
        parsed.copywriterProvider = 'runware_ai';
        parsed.copywriterModel = 'google-gemini-3-5-flash';
      }
    }
    return parsed;
  } catch {
    return defaults;
  }
};

export const saveModelRoutingPrefs = (prefs: Partial<ModelRoutingPrefs>): ModelRoutingPrefs => {
  const next = { ...getModelRoutingPrefs(), ...prefs };
  try {
    localStorage.setItem(STORAGE_KEY_MODEL_ROUTING, JSON.stringify(next));
    window.dispatchEvent(new Event(MODEL_ROUTING_UPDATED_EVENT));
    scheduleAIModelsConfigSync();
  } catch (err) {
    console.warn('Failed to save model routing prefs:', err);
  }
  return next;
};

// ─── Server Sync (Mac Browser / Electron <-> VPS / Phone) ──────────────────

let aiSyncTimer: ReturnType<typeof setTimeout> | null = null;
let aiSyncPendingImmediate = false;
let isApplyingServerAISync = false;
let initialServerSyncPromise: Promise<void> | null = null;

function buildAIModelsConfigPayload() {
  return {
    providers: getAIProviders(),
    custom_runware_models: getCustomRunwareModels(),
    custom_external_groups: getCustomAIModelGroups(),
    routing: getModelRoutingPrefs(),
    history: getAIHistory().slice(0, 100),
  };
}

function hasCustomLocalAIConfig(): boolean {
  try {
    const provRaw = localStorage.getItem(STORAGE_KEY_AI_PROVIDERS);
    if (provRaw) {
      const provs = JSON.parse(provRaw);
      if (Array.isArray(provs) && provs.some((p: any) => (p?.apiKey && String(p.apiKey).trim()) || p?.provider === 'google_ai' && p?.enabled === true)) {
        return true;
      }
    }
    const groupsRaw = localStorage.getItem(STORAGE_KEY_CUSTOM_AI_GROUPS);
    if (groupsRaw) {
      const groups = JSON.parse(groupsRaw);
      if (Array.isArray(groups) && groups.length > 0) return true;
    }
    const rwRaw = localStorage.getItem(STORAGE_KEY_CUSTOM_RUNWARE_MODELS);
    if (rwRaw) {
      const rw = JSON.parse(rwRaw);
      if (Array.isArray(rw) && (rw.length > 1 || (rw.length === 1 && rw[0]?.id !== 'topazlabs:wonder@3.5'))) return true;
    }
    if (localStorage.getItem(STORAGE_KEY_MODEL_ROUTING)) {
      return true;
    }
  } catch {}
  return false;
}

export async function pushAIModelsConfigToServer(): Promise<void> {
  if (isApplyingServerAISync || typeof window === 'undefined') return;
  try {
    await fetch(apiUrl('/api/ai-models/config'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildAIModelsConfigPayload()),
    });
  } catch (err) {
    console.warn('Failed to push AI models config to server:', err);
  }
}

export function scheduleAIModelsConfigSync(delayMs = 2500): void {
  if (isApplyingServerAISync || typeof window === 'undefined') return;
  if (delayMs <= 500) aiSyncPendingImmediate = true;
  if (aiSyncTimer) clearTimeout(aiSyncTimer);
  const wait = aiSyncPendingImmediate ? Math.min(delayMs, 400) : delayMs;
  aiSyncTimer = setTimeout(() => {
    aiSyncTimer = null;
    aiSyncPendingImmediate = false;
    void pushAIModelsConfigToServer();
  }, wait);
}

export function syncAIModelsConfigFromServer(force = false): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (!force && initialServerSyncPromise) return initialServerSyncPromise;

  const run = async () => {
    try {
      const res = await fetch(apiUrl('/api/ai-models/config'));
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (!data) return;

      if (data.has_saved_config) {
        isApplyingServerAISync = true;
        try {
          if (Array.isArray(data.providers) && data.providers.length > 0) {
            localStorage.setItem(STORAGE_KEY_AI_PROVIDERS, JSON.stringify(data.providers));
            window.dispatchEvent(new Event('estate_ai_providers_updated'));
          }
          if (Array.isArray(data.custom_runware_models)) {
            localStorage.setItem(STORAGE_KEY_CUSTOM_RUNWARE_MODELS, JSON.stringify(data.custom_runware_models));
            window.dispatchEvent(new Event(CUSTOM_RUNWARE_MODELS_EVENT));
          }
          if (Array.isArray(data.custom_external_groups)) {
            localStorage.setItem(STORAGE_KEY_CUSTOM_AI_GROUPS, JSON.stringify(data.custom_external_groups));
            window.dispatchEvent(new Event(CUSTOM_AI_GROUPS_EVENT));
          }
          if (data.routing && typeof data.routing === 'object') {
            localStorage.setItem(STORAGE_KEY_MODEL_ROUTING, JSON.stringify(data.routing));
            window.dispatchEvent(new Event(MODEL_ROUTING_UPDATED_EVENT));
          }
          if (Array.isArray(data.history)) {
            localStorage.setItem(STORAGE_KEY_AI_HISTORY, JSON.stringify(data.history));
            window.dispatchEvent(new Event('estate_ai_history_updated'));
          }
        } finally {
          isApplyingServerAISync = false;
        }
      } else if (hasCustomLocalAIConfig()) {
        // First-time bootstrap: upload existing local Mac browser AI models & credentials to server
        await pushAIModelsConfigToServer();
      }
    } catch (err) {
      console.warn('AI models server sync skipped:', err);
    }
  };

  initialServerSyncPromise = run();
  return initialServerSyncPromise;
}
