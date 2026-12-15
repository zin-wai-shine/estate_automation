import type { SelectGroup } from '../../components/ui/Select';
import {
  findCustomAIModelById,
  getCustomAIModelGroups,
  getCustomRunwareModels,
  getModelRoutingPrefs,
  isAIProviderActive,
  isExplicitImageGenerationModelId,
  isTextOnlyOrVisionLLMId,
  RUNWARE_TEXT_LLM_CATALOG,
} from '../ai-models/aiModelStorage';

const RUNWARE_LLM_PREFIXES = [
  'google-gemini-',
  'google-gemma-',
  'openai-gpt-',
  'anthropic-claude-',
  'deepseek-',
  'minimax-',
  'zai-glm-',
  'xai-grok-',
  'moonshotai-',
  'qwen',
];

export const isRunwareTextModelId = (model?: string): boolean => {
  const low = String(model || '').trim().toLowerCase();
  if (!low) return false;
  if (findCustomAIModelById(low)) return false;
  if (RUNWARE_TEXT_LLM_CATALOG.some((m) => m.id.toLowerCase() === low)) return true;
  if (getCustomRunwareModels().some((m) => m.id.toLowerCase() === low && m.purpose === 'text')) return true;
  return RUNWARE_LLM_PREFIXES.some((pfx) => low.startsWith(pfx));
};

/**
 * Returns ONLY currently active & selected text AI model groups (respects Settings -> API Keys active toggles,
 * Custom Runware Text Models, and Model Routing selection).
 */
export const getActiveTextAIModelGroups = (): SelectGroup[] => {
  const groups: SelectGroup[] = [];
  const runwareActive = isAIProviderActive('runware_ai');
  const googleActive = isAIProviderActive('google_ai');
  const openaiActive = isAIProviderActive('openai');
  const routing = getModelRoutingPrefs();

  if (runwareActive) {
    const customTextModels = getCustomRunwareModels().filter(
      (m) => m.active !== false && (m.purpose === 'text' || (m.purpose === 'all' && isRunwareTextModelId(m.id)))
    );
    const seen = new Set<string>();
    const rwOptions: Array<{ value: string; label: string }> = [];

    const routingLow = String(routing.copywriterModel || '').toLowerCase();
    const isRoutingRunware = routing.copywriterProvider === 'runware_ai' || isRunwareTextModelId(routing.copywriterModel);

    // 1. Add user-defined active Custom Runware Text Models first
    for (const cm of customTextModels) {
      const k = cm.id.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        const suffix = isRoutingRunware && k === routingLow ? ' (Active Default)' : '';
        rwOptions.push({ value: cm.id, label: `${cm.name} (${cm.id})${suffix}` });
      }
    }

    // 2. If a custom/routed Runware model isn't in RUNWARE_TEXT_LLM_CATALOG, include it explicitly
    if (isRoutingRunware && routing.copywriterModel && !seen.has(routingLow)) {
      const cat = RUNWARE_TEXT_LLM_CATALOG.find((r) => r.id.toLowerCase() === routingLow);
      seen.add(routingLow);
      rwOptions.push({
        value: routing.copywriterModel,
        label: cat ? `${cat.name} (Active Default)` : `Runware · ${routing.copywriterModel} (Active Default)`,
      });
    }

    // 3. Always include all Runware AI Text Models configured in Settings -> Model Routing
    for (const item of RUNWARE_TEXT_LLM_CATALOG) {
      const k = item.id.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        rwOptions.push({ value: item.id, label: item.name });
      }
    }

    if (rwOptions.length > 0) {
      groups.push({ label: 'Runware AI (Active Credit)', options: rwOptions });
    }
  }

  if (googleActive) {
    groups.push({
      label: 'Google Gemini',
      options: [
        { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash (Latest Fast)' },
        { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Ultra Fast & Precise)' },
        { value: 'gemini-flash-latest', label: 'Gemini Flash Latest' },
        { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro (Deep Reasoning)' },
        { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash (Balanced)' },
        { value: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash (Next Gen)' },
      ],
    });
  }

  if (openaiActive) {
    groups.push({
      label: 'OpenAI',
      options: [
        { value: 'gpt-4o', label: 'GPT-4o (High Precision)' },
        { value: 'gpt-4o-mini', label: 'GPT-4o-mini (Lightweight & Fast)' },
      ],
    });
  }

  for (const extGroup of getCustomAIModelGroups()) {
    if (extGroup.active === false) continue;
    const childOpts = (extGroup.models || [])
      .filter((m) => m.active !== false && (isTextOnlyOrVisionLLMId(m.id) || (m.purpose === 'text' && !isExplicitImageGenerationModelId(m.id))))
      .map((m) => ({
        value: m.id,
        label: m.name === m.id ? m.id : `${m.name} (${m.id})`,
      }));
    if (childOpts.length > 0) {
      groups.push({
        label: extGroup.title,
        options: childOpts,
      });
    }
  }

  if (groups.length === 0) {
    groups.push({
      label: 'Runware AI',
      options: RUNWARE_TEXT_LLM_CATALOG.map((m) => ({ value: m.id, label: m.name })),
    });
  }

  return groups;
};

export const getActiveDefaultCopywriterModel = (): { provider: string; model: string } => {
  const routing = getModelRoutingPrefs();
  const extRoutingMatch = findCustomAIModelById(routing.copywriterModel, true);
  if (extRoutingMatch) {
    return { provider: extRoutingMatch.group.engine, model: extRoutingMatch.model.id };
  }
  if (isAIProviderActive('runware_ai') && (routing.copywriterProvider === 'runware_ai' || !isAIProviderActive('google_ai'))) {
    const activeCustomText = getCustomRunwareModels().find(
      (m) => m.active !== false && (m.purpose === 'text' || (m.purpose === 'all' && isRunwareTextModelId(m.id)))
    );
    const chosen =
      (routing.copywriterProvider === 'runware_ai' || isRunwareTextModelId(routing.copywriterModel)) && routing.copywriterModel
        ? routing.copywriterModel
        : activeCustomText?.id || 'google-gemini-3-5-flash';
    return { provider: 'runware_ai', model: chosen };
  }
  if (isAIProviderActive('google_ai')) {
    return { provider: 'google_ai', model: routing.copywriterModel || 'gemini-3.5-flash' };
  }
  if (isAIProviderActive('openai')) {
    return { provider: 'openai', model: 'gpt-4o' };
  }
  return { provider: 'runware_ai', model: 'google-gemini-3-5-flash' };
};

export const CONTENT_AI_MODEL_OPTIONS = [
  // Google Gemini Models (Active & Verified with Available Credits)
  { value: 'google_ai|gemini-flash-latest', label: 'Google · Gemini Flash (Fast & Active)' },
  { value: 'google_ai|gemini-1.5-flash', label: 'Google · Gemini 1.5 Flash (Balanced)' },
  { value: 'google_ai|gemini-1.5-pro', label: 'Google · Gemini 1.5 Pro (Deep Reasoning)' },
  { value: 'google_ai|gemini-2.0-flash', label: 'Google · Gemini 2.0 Flash (Next Gen)' },
  { value: 'google_ai|gemini-2.5-flash', label: 'Google · Gemini 2.5 Flash (Ultra Fast)' },
  { value: 'google_ai|gemini-pro-latest', label: 'Google · Gemini Pro (High Precision)' },
];

export const AI_ENGINE_MODEL_GROUPS: SelectGroup[] = [
  {
    label: 'Google Gemini',
    options: [
      { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash (Latest Fast)' },
      { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Ultra Fast & Precise)' },
      { value: 'gemini-flash-latest', label: 'Gemini Flash Latest' },
      { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro (Deep Reasoning)' },
      { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash (Balanced)' },
      { value: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash (Next Gen)' },
    ],
  },
  {
    label: 'OpenAI',
    options: [
      { value: 'gpt-4o', label: 'GPT-4o (High Precision)' },
      { value: 'gpt-4o-mini', label: 'GPT-4o-mini (Lightweight & Fast)' },
    ],
  },
];

/**
 * Utility helper to get clean display names for AI providers and models.
 */
export const getAIModelDisplayName = (provider?: string, model?: string): string => {
  if (provider === 'watermark' || model === 'watermark') {
    return 'Watermark Stamp';
  }
  if (model) {
    const extMatch = findCustomAIModelById(model, false);
    if (extMatch) return extMatch.model.name;
    const rwLlmMatch = RUNWARE_TEXT_LLM_CATALOG.find((m) => m.id.toLowerCase() === model.toLowerCase());
    if (rwLlmMatch) return rwLlmMatch.name;
    const customMatch = getCustomRunwareModels().find((m) => m.id.toLowerCase() === model.toLowerCase());
    if (customMatch) return customMatch.name;
  }
  if (provider === 'runware_ai' && isRunwareTextModelId(model)) {
    return model || 'Runware LLM';
  }
  if (
    !isRunwareTextModelId(model) && (
    provider === 'runware_ai' ||
    model?.startsWith('runware:') ||
    model?.startsWith('civitai:') ||
    model?.startsWith('topazlabs:') ||
    model?.startsWith('google:nano-banana') ||
    model?.includes('nano-banana') ||
    model?.includes('nanobanana') ||
    model?.includes(':')
  )) {
    if (model === 'runware:upscale') return 'Runware Upscale & Restore';
    if (model === 'topazlabs:wonder@3.5') return 'Topaz Labs Wonder 3.5';
    if (model?.startsWith('topazlabs:')) return `Topaz ${model.replace('topazlabs:', '')}`;
    if (model === 'google:nano-banana@2.1' || model === 'runware:nano-banana' || model === 'nano-banana') return 'Nano Banana 2.1';
    if (model === 'google:nano-banana@2-lite') return 'Nano Banana 2 Lite';
    if (model === 'google:nano-banana@2') return 'Nano Banana 2';
    if (model === 'runware:101@1') return 'FLUX.1 Schnell';
    if (model === 'runware:100@1') return 'SDXL Realism';
    if (model === 'civitai:133005@782002') return 'Juggernaut XL';
    if (model === 'runware:102@1') return 'FLUX.1 Dev';
    return model
      ? model.replace('runware:', '').replace('civitai:', '').replace('google:', '')
      : 'Runware AI';
  }
  if (provider === 'laozhang_ai') {
    if (model?.includes('claude-3-7-sonnet') || model?.includes('claude-3.7-sonnet')) return 'Claude 3.7 Sonnet';
    if (model?.includes('claude-3-5-sonnet') || model?.includes('claude-3.5-sonnet')) return 'Claude 3.5 Sonnet';
    if (model?.includes('claude-3-5-haiku') || model?.includes('claude-3.5-haiku')) return 'Claude 3.5 Haiku';
    if (model === 'deepseek-v3') return 'DeepSeek V3';
    if (model === 'deepseek-r1') return 'DeepSeek R1';
    if (model === 'gpt-4.1') return 'GPT-4.1';
    if (model === 'gpt-4o-mini') return 'GPT-4o-mini';
    if (model === 'gpt-4o') return 'GPT-4o';
    return model || 'LaoZhang AI';
  }
  if (provider === 'google_ai' || model?.includes('gemini') || model?.includes('gemma')) {
    if (model === 'gemini-3-flash-preview') return 'Gemini 3 Flash Preview';
    if (model === 'gemini-3.5-flash') return 'Gemini 3.5 Flash';
    if (model === 'gemini-3.5-flash-lite') return 'Gemini 3.5 Flash Lite';
    if (model?.startsWith('gemma-4')) return 'Gemma 4';
    if (model?.includes('flash-lite')) return 'Gemini Flash Lite';
    if (model?.includes('flash-latest')) return 'Gemini Flash Latest';
    if (model?.includes('2.5')) return 'Gemini 2.5 Flash';
    if (model?.includes('2.0') || model?.includes('2-flash')) return 'Gemini 2.0 Flash';
    if (model?.includes('1.5') && model?.includes('flash')) return 'Gemini 1.5 Flash';
    if (model?.includes('1.5') && model?.includes('pro')) return 'Gemini 1.5 Pro';
    if (model?.includes('flash')) return 'Gemini Flash';
    if (model?.includes('pro')) return 'Gemini Pro';
    return model || 'Gemini';
  }
  if (model === 'gpt-4o') return 'GPT-4o';
  if (model === 'gpt-4o-mini') return 'GPT-4o-mini';
  if (model === 'gpt-4.1') return 'GPT-4.1';
  if (model === 'gpt-4-turbo') return 'GPT-4 Turbo';
  if (model === 'o3-mini') return 'o3-mini';
  if (model === 'o1') return 'o1';
  if (model === 'deepseek-v3') return 'DeepSeek V3';
  if (model === 'deepseek-r1') return 'DeepSeek R1';
  if (model === 'gpt-image-2.5-sunburst') return 'Image 2.5 Sunburst';
  if (model === 'gpt-image-2.5-flare') return 'Image 2.5 Flare';
  return model || 'GPT-4o';
};

/**
 * Checks if a given model or provider is an Image model (for photo editing & enhancement).
 */
export const isImageModel = (model?: string, provider?: string): boolean => {
  if (!model && !provider) return false;
  if (isRunwareTextModelId(model)) return false;
  if (provider === 'watermark' || model === 'watermark') return true;
  if (provider === 'runware_ai' || provider === 'runware') return true;
  if (
    model?.startsWith('runware:') ||
    model?.startsWith('civitai:') ||
    model?.startsWith('topazlabs:') ||
    model?.startsWith('google:nano-banana') ||
    model?.includes('banana') ||
    model?.includes(':')
  ) {
    return true;
  }
  if (model?.includes('image-2.5') || model?.includes('flux') || model?.includes('sdxl') || model?.includes('juggernaut')) return true;
  return false;
};

export const isCollectImagesBox = (box?: any): boolean => {
  if (!box) return false;
  return box.processType === 'collect_images';
};

/**
 * Determines whether an AI Box is specifically a Watermark node.
 */
/**
 * Determines whether a box is an n8n Automation Engine integration node.
 */
export const isN8NAIBox = (
  box?: { id?: string; provider?: string; processType?: string; title?: string }
): boolean => {
  if (!box) return false;
  return (
    box.provider === 'n8n' ||
    box.processType === 'n8n_automation' ||
    Boolean(box.id?.includes('n8n'))
  );
};

/**
 * Determines whether a box is a Browser Extension Autofill & Dispatch node.
 */
export const isExtensionAutofillBox = (
  box?: { id?: string; provider?: string; processType?: string; title?: string; extensionBoxId?: string }
): boolean => {
  if (!box) return false;
  return (
    box.provider === 'extension_autofill' ||
    box.processType === 'extension_autofill' ||
    Boolean(box.id?.includes('extension-autofill')) ||
    Boolean(box.extensionBoxId)
  );
};

/**
 * Determines whether a box is a LINE Messaging API Push Send node.
 */
export const isLineSendBox = (
  box?: { id?: string; provider?: string; processType?: string; title?: string }
): boolean => {
  if (!box) return false;
  if (isLineQuickShareBox(box)) return false;
  return (
    box.provider === 'line_send' ||
    box.provider === 'line' ||
    box.processType === 'line_send' ||
    Boolean(box.id?.includes('line-send')) ||
    Boolean(box.id?.includes('line_send'))
  );
};

export const isLineQuickShareBox = (
  box?: { id?: string; provider?: string; processType?: string }
): boolean => {
  if (!box) return false;
  return (
    box.processType === 'line_quick_share' ||
    box.provider === 'line_quick_share' ||
    Boolean(box.id?.startsWith('ai-box-line-share-'))
  );
};

/**
 * Determines whether a box is a Folder Images loader node.
 */
export const isFolderImagesBox = (
  box?: { id?: string; provider?: string; processType?: string; title?: string }
): boolean => {
  if (!box) return false;
  return (
    box.provider === 'folder_images' ||
    box.processType === 'folder_images' ||
    Boolean(box.id?.includes('folder-images'))
  );
};

/**
 * Determines whether a box is a Google Sheet integration node.
 */
export const isGoogleSheetBox = (
  box?: { id?: string; provider?: string; processType?: string; title?: string }
): boolean => {
  if (!box) return false;
  if (box.processType === 'text_format') return false;
  return (
    box.provider === 'google_sheet' ||
    box.processType === 'google_sheet' ||
    Boolean(box.id?.includes('google-sheet')) ||
    Boolean(box.id?.includes('google_sheet')) ||
    Boolean(box.title?.toLowerCase().includes('google sheet'))
  );
};

/**
 * Determines whether a workflow box is an External Browser image processing node.
 */
export const isInsiteExternalBrowserMainBox = (
  box?: { id?: string; processType?: string }
): boolean => {
  if (!box) return false;
  return box.processType === 'insite_external_browser' || Boolean(box.id?.startsWith('ai-box-insite-main-'));
};

export const isInsiteProfileBox = (
  box?: { id?: string; processType?: string }
): boolean => {
  if (!box) return false;
  return box.processType === 'insite_profile' || Boolean(box.id?.startsWith('ai-box-insite-profile-'));
};

export const isInsiteTabGroupBox = (
  box?: { id?: string; processType?: string }
): boolean => {
  if (!box) return false;
  return box.processType === 'insite_tab_group' || Boolean(box.id?.startsWith('ai-box-insite-tabgroup-'));
};

export const isInsiteExternalBrowserChildBox = (
  box?: { id?: string; processType?: string }
): boolean => {
  if (!box) return false;
  return box.processType === 'insite_browser_window' || Boolean(box.id?.startsWith('ai-box-insite-win-'));
};

export const isInsiteExternalBrowserBox = (
  box?: { id?: string; processType?: string }
): boolean =>
  isInsiteExternalBrowserMainBox(box) ||
  isInsiteProfileBox(box) ||
  isInsiteTabGroupBox(box) ||
  isInsiteExternalBrowserChildBox(box);

/**
 * Determines whether a workflow box is an External Browser image processing node.
 */
export const isChromeTabGroupAIBox = (
  box?: { id?: string; processType?: string }
): boolean => {
  if (!box) return false;
  if (isInsiteExternalBrowserBox(box)) return false;
  return (
    box.processType === 'chrome_tab_group' ||
    Boolean(box.id?.includes('tabgroup')) ||
    Boolean(box.id?.includes('tab-group'))
  );
};

export const isChromeProfileAIBox = (
  box?: { id?: string; processType?: string }
): boolean => {
  if (!box) return false;
  if (isInsiteExternalBrowserBox(box)) return false;
  if (isChromeTabGroupAIBox(box)) return false;
  return (
    box.processType === 'chrome_profile' ||
    Boolean(box.id?.includes('chrome-')) ||
    Boolean(box.id?.includes('profile'))
  );
};

export const isGroupPostBox = (
  box?: { id?: string; processType?: string }
): boolean => {
  if (!box) return false;
  return box.processType === 'group_post' || Boolean(box.id?.startsWith('ai-box-group-post-'));
};

export const isMarketplaceBox = (
  box?: { id?: string; processType?: string }
): boolean => {
  if (!box) return false;
  return box.processType === 'marketplace_post' || Boolean(box.id?.startsWith('ai-box-marketplace-'));
};

export const isPropertyListBox = (
  box?: { id?: string; processType?: string }
): boolean => {
  if (!box) return false;
  return box.processType === 'property_list_save' || Boolean(box.id?.startsWith('ai-box-property-list-'));
};

export const isExternalBrowserAIBox = (
  box?: { id?: string; provider?: string; processType?: string; title?: string }
): boolean => {
  if (!box) return false;
  if (isInsiteExternalBrowserBox(box) || isGroupPostBox(box) || isMarketplaceBox(box) || isPropertyListBox(box)) return false;
  if (isChromeProfileAIBox(box) || isChromeTabGroupAIBox(box)) return false;
  if (box.processType === 'chrome_profile' || box.processType === 'chrome_tab_group') return false;
  return (
    box.processType === 'external_browser' ||
    Boolean(box.id?.includes('external-browser')) ||
    Boolean(box.title?.toLowerCase().includes('external browser')) ||
    (box.provider === 'external_browser' && !box.id?.includes('chrome') && !box.id?.includes('tabgroup'))
  );
};

export const isCropStudioBox = (
  box?: { id?: string; provider?: string; processType?: string; title?: string }
): boolean => {
  if (!box) return false;
  if (isChromeProfileAIBox(box) || isChromeTabGroupAIBox(box)) return false;
  if (isN8NAIBox(box) || isExternalBrowserAIBox(box) || isInsiteExternalBrowserBox(box) || isGroupPostBox(box) || isMarketplaceBox(box) || isPropertyListBox(box) || isGoogleSheetBox(box) || isExtensionAutofillBox(box) || isLineSendBox(box) || isLineQuickShareBox(box) || isFolderImagesBox(box)) return false;
  return (
    box.processType === 'crop_studio' ||
    box.processType === 'photo_crop' ||
    Boolean(box.id?.includes('crop-studio')) ||
    Boolean(box.id?.includes('photo-crop-main')) ||
    (box.title?.toLowerCase().includes('photo format & crop') && box.processType !== 'watermark') ||
    box.title === 'Photo Format & Crop' ||
    box.title === 'Crop Studio'
  );
};

export const isWatermarkAIBox = (
  box?: { id?: string; provider?: string; model?: string; processType?: string; title?: string; cropFormatId?: string; watermarkPresetId?: string; subtitle?: string }
): boolean => {
  if (!box) return false;
  if (isChromeProfileAIBox(box) || isChromeTabGroupAIBox(box)) return false;
  if (isN8NAIBox(box) || isExternalBrowserAIBox(box) || isInsiteExternalBrowserBox(box) || isGroupPostBox(box) || isMarketplaceBox(box) || isPropertyListBox(box) || isGoogleSheetBox(box) || isExtensionAutofillBox(box) || isLineSendBox(box) || isLineQuickShareBox(box) || isFolderImagesBox(box)) return false;
  if (box.processType === 'text_format' || box.processType === 'text_ai') return false;
  if (isCropStudioBox(box)) return false;
  return (
    box.processType === 'watermark' ||
    box.provider === 'watermark' ||
    Boolean(box.id?.includes('watermark')) ||
    Boolean(box.cropFormatId) ||
    Boolean(box.watermarkPresetId) ||
    Boolean(box.subtitle?.includes('×'))
  );
};

/**
 * Determines whether an AI Box is specifically a Text Format Preset node (holding prompt template).
 */
export const isTextFormatAIBox = (
  box?: { id?: string; provider?: string; model?: string; processType?: string; title?: string; cropFormatId?: string; watermarkPresetId?: string; subtitle?: string; templateId?: string; templateText?: string }
): boolean => {
  if (!box) return false;
  if (isChromeProfileAIBox(box) || isChromeTabGroupAIBox(box)) return false;
  if (isN8NAIBox(box) || isExternalBrowserAIBox(box) || isInsiteExternalBrowserBox(box) || isGroupPostBox(box) || isMarketplaceBox(box) || isPropertyListBox(box) || isGoogleSheetBox(box) || isExtensionAutofillBox(box) || isLineSendBox(box) || isLineQuickShareBox(box) || isFolderImagesBox(box)) return false;
  if (isCropStudioBox(box) || isWatermarkAIBox(box)) return false;
  if (Boolean(box.cropFormatId) || Boolean(box.watermarkPresetId)) return false;
  if (box.processType === 'text_format' || box.subtitle === 'Format Preset') return true;
  if (box.processType === 'image_enhance' || box.processType === 'watermark' || box.provider === 'watermark') return false;
  if (box.provider === 'runware_ai' && !isRunwareTextModelId(box.model)) return false;
  if (box.title?.toLowerCase().startsWith('format:') || box.title?.toLowerCase().startsWith('ai format')) return true;
  // Specific prompt template boxes (e.g. BoltHaven-FB Hero Prompt, Get Condo Name, etc.) are prompt format presets
  if (
    Boolean(box.templateId && box.templateId !== '' && box.templateId !== 'custom') &&
    box.title !== 'AI Model' &&
    box.title !== 'AI Processor' &&
    box.title !== 'Prompt Generator' &&
    box.subtitle !== 'AI Processor'
  ) {
    return true;
  }
  return false;
};

/**
 * Determines whether an AI Box is a Text AI Model Selector node.
 */
export const isTextAIBox = (
  box?: { id?: string; provider?: string; model?: string; processType?: string; title?: string; cropFormatId?: string; watermarkPresetId?: string; subtitle?: string; templateId?: string; templateText?: string },
  connections: { fromNodeId: string; toNodeId: string }[] = []
): boolean => {
  if (!box) return false;
  if (isCropStudioBox(box)) return false;
  if (isChromeProfileAIBox(box) || isChromeTabGroupAIBox(box)) return false;
  if (isN8NAIBox(box) || isExternalBrowserAIBox(box) || isInsiteExternalBrowserBox(box) || isGroupPostBox(box) || isMarketplaceBox(box) || isPropertyListBox(box) || isGoogleSheetBox(box) || isExtensionAutofillBox(box) || isLineSendBox(box) || isLineQuickShareBox(box) || isFolderImagesBox(box)) return false;
  if (isWatermarkAIBox(box)) return false;
  if (isCollectImagesBox(box)) return false;
  if (isTextFormatAIBox(box)) return false;
  if (isImageAIBox(box, connections)) return false;
  return true;
};

/**
 * Finds a connected parent Text AI Processor ("AI Model") box whose `applyModelToChildren` switch is ON.
 * When found, child boxes lock their own model dropdown and inherit the parent's model.
 */
export const findConnectedParentModelOverrideBox = <
  T extends {
    id?: string;
    provider?: string;
    model?: string;
    processType?: string;
    title?: string;
    subtitle?: string;
    templateId?: string;
    templateText?: string;
    cropFormatId?: string;
    watermarkPresetId?: string;
    applyModelToChildren?: boolean;
  },
>(
  childBox: T | undefined,
  aiBoxes: T[] = [],
  connections: { fromNodeId: string; toNodeId: string }[] = []
): T | undefined => {
  if (!childBox?.id || !connections.length) return undefined;
  if (isTextAIBox(childBox, connections)) return undefined;
  return aiBoxes.find(
    (p) =>
      Boolean(p?.id) &&
      p.id !== childBox.id &&
      Boolean(p.applyModelToChildren) &&
      (isTextAIBox(p, connections) || p.processType === 'text_ai') &&
      connections.some(
        (c) => (c.fromNodeId === p.id && c.toNodeId === childBox.id) || (c.toNodeId === p.id && c.fromNodeId === childBox.id)
      )
  );
};

/**
 * Resolves the effective text AI provider and model string from a box (respecting active defaults).
 */
export const resolveBoxModelSelection = (box?: { provider?: string; model?: string }): { provider: string; model: string } => {
  const fallback = getActiveDefaultCopywriterModel();
  const rawModel = String(box?.model || '').trim();
  if (!rawModel) {
    return {
      provider: box?.provider && isAIProviderActive(box.provider) ? box.provider : fallback.provider,
      model: fallback.model,
    };
  }
  const extMatch = findCustomAIModelById(rawModel, true);
  if (extMatch) {
    return { provider: extMatch.group.engine, model: rawModel };
  }
  let provider =
    box?.provider ||
    (isRunwareTextModelId(rawModel) ? 'runware_ai' : rawModel.startsWith('gpt-') ? 'openai' : 'google_ai');
  if (isRunwareTextModelId(rawModel)) {
    provider = 'runware_ai';
  }
  if (!isAIProviderActive(provider)) {
    return fallback;
  }
  return { provider, model: rawModel };
};

/**
 * Determines whether a workflow AI Box is designated for Image Enhancement & Editing
 * rather than Text/Copy generation (includes both enhance & watermark in the image branch).
 */
export const isImageAIBox = (
  box: { id?: string; provider?: string; model?: string; processType?: string },
  connections: { fromNodeId: string; toNodeId: string }[] = []
): boolean => {
  if (!box) return false;
  if (isCollectImagesBox(box)) return true;
  if (isCropStudioBox(box)) return true;
  if (isChromeProfileAIBox(box) || isChromeTabGroupAIBox(box)) return false;
  if (isInsiteExternalBrowserBox(box) || isGroupPostBox(box) || isMarketplaceBox(box) || isPropertyListBox(box)) return false;
  if (isN8NAIBox(box) || isGoogleSheetBox(box) || isMarketplaceBox(box) || isPropertyListBox(box) || isExtensionAutofillBox(box) || isLineSendBox(box) || isLineQuickShareBox(box) || isFolderImagesBox(box)) return false;
  if (isExternalBrowserAIBox(box)) return true;
  if (isWatermarkAIBox(box)) return true;
  // If connected from 'get-content', it is guaranteed to be a Content / Copywriting node
  if (box.id && connections.some((c) => c.fromNodeId === 'get-content' && c.toNodeId === box.id)) {
    return false;
  }
  // If connected from 'get-images'
  if (box.id && connections.some((c) => c.fromNodeId === 'get-images' && c.toNodeId === box.id)) {
    return true;
  }
  // If process type is explicitly image
  if (box.processType === 'image_enhance' || box.processType === 'image_edit' || box.processType === 'watermark') {
    return true;
  }
  // If the model itself is an image model
  if (isImageModel(box.model, box.provider)) {
    return true;
  }
  return false;
};

/**
 * Specifically checks if an AI box is an Image Enhancer (not a watermark node).
 */
export const isEnhanceAIBox = (
  box: { id?: string; provider?: string; model?: string; processType?: string },
  connections: { fromNodeId: string; toNodeId: string }[] = []
): boolean => {
  if (
    !box ||
    isCropStudioBox(box) ||
    isChromeProfileAIBox(box) ||
    isChromeTabGroupAIBox(box) ||
    isWatermarkAIBox(box) ||
    isExtensionAutofillBox(box) ||
    isLineSendBox(box) ||
    isLineQuickShareBox(box) ||
    isExternalBrowserAIBox(box) ||
    isInsiteExternalBrowserBox(box) ||
    isGroupPostBox(box) ||
    isMarketplaceBox(box) ||
    isPropertyListBox(box) ||
    isFolderImagesBox(box) ||
    isGoogleSheetBox(box)
  ) {
    return false;
  }
  return isImageAIBox(box, connections);
};

/**
 * Checks if an AI box is connected to the workflow graph.
 * If connections exist in the workflow, an AI box is only connected if it has
 * at least one wire attached (incoming or outgoing).
 */
export const isAIBoxConnected = (
  box: { id?: string },
  connections?: { fromNodeId: string; toNodeId: string }[]
): boolean => {
  if (!box || !box.id) return false;
  if (!connections || connections.length === 0) return true;
  return connections.some((c) => c.fromNodeId === box.id || c.toNodeId === box.id);
};

/**
 * Checks whether an AI Box is an active connected Content / Copywriting node.
 * Unconnected nodes and image/watermark nodes are excluded.
 */
export const isContentConnectedAIBox = (
  box: { id?: string; provider?: string; model?: string; processType?: string },
  connections: { fromNodeId: string; toNodeId: string }[] = []
): boolean => {
  if (!box || !box.id) return false;
  if (isWatermarkAIBox(box)) return false;
  if (isImageAIBox(box, connections)) return false;
  return isAIBoxConnected(box, connections);
};


/**
 * Checks whether an AI Box is an active connected Image Enhancement node.
 * Unconnected nodes are excluded.
 */
export const isImageConnectedAIBox = (
  box: { id?: string; provider?: string; model?: string; processType?: string },
  connections: { fromNodeId: string; toNodeId: string }[] = []
): boolean => {
  if (!box || !box.id) return false;
  if (connections.length > 0 && !connections.some((c) => c.fromNodeId === box.id || c.toNodeId === box.id)) {
    return false;
  }
  return isImageAIBox(box, connections);
};

/**
 * Determines whether a prompt template is designed for Image Enhancement & Vision
 * rather than Text/Copy generation.
 */
export const isImagePrompt = (p: { category?: string; name?: string; templateText?: string }): boolean => {
  if (!p) return false;
  const cat = (p.category || '').toLowerCase();
  const name = (p.name || '').toLowerCase();
  if (cat.includes('image') || cat.includes('enhance') || cat.includes('photo') || cat.includes('vision') || cat.includes('staging')) return true;
  if (name.includes('image') || name.includes('enhance') || name.includes('photo') || name.includes('staging')) return true;
  return false;
};
