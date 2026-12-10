import { apiUrl } from '../../services/apiClient';
import type { LineLinkMode } from '../../services/lineService';
import { resolveEndDescriptionOverride } from './EditableDescriptionBox';
import {
  isChromeProfileAIBox,
  isChromeTabGroupAIBox,
  isCollectImagesBox,
  isCropStudioBox,
  isEnhanceAIBox,
  isExtensionAutofillBox,
  isExternalBrowserAIBox,
  isFolderImagesBox,
  isGoogleSheetBox,
  isImageAIBox,
  isLineSendBox,
  isN8NAIBox,
  isTextFormatAIBox,
  isWatermarkAIBox,
} from './aiModelUtils';

export type LineMessageMode = 'text_and_images' | 'text_only' | 'images_only';

export interface JoinedLineNodeOption {
  value: string;
  label: string;
  isImage: boolean;
  isText: boolean;
}

export interface ResolvedLineImageEntry {
  url: string;
  sourceLabel: string;
  isHttpsReady: boolean;
  isCanvaRef: boolean;
  needsServerHosting: boolean;
}

export interface ResolvedLinePayload {
  joinedConnections: Array<{ id?: string; fromNodeId: string; toNodeId: string }>;
  nodeOptions: JoinedLineNodeOption[];
  selectedTextIds: string[];
  selectedImageIds: string[];
  includeText: boolean;
  includeImages: boolean;
  mode: LineMessageMode;
  resolvedText: string;
  baseResolvedText: string;
  isDescriptionEdited: boolean;
  effectivePreviewText: string;
  resolvedLinkUrl: string;
  linkLabel: string;
  linkMode: LineLinkMode;
  linkValidationError?: string;
  hasLinkCardMessage: boolean;
  resolvedImages: ResolvedLineImageEntry[];
  pushImages: ResolvedLineImageEntry[];
  droppedImageCount: number;
  plannedMessageCount: number;
}

export function isNodeImageCapableForLine(nodeId: string, config: any): boolean {
  if (nodeId === 'get-images') return true;
  if ((config?.combineBoxes || []).some((cb: any) => cb.id === nodeId)) return true;
  const box = (config?.aiBoxes || []).find((x: any) => x.id === nodeId);
  if (!box) return false;
  return Boolean(
    isWatermarkAIBox(box) ||
      isCropStudioBox(box) ||
      isEnhanceAIBox(box) ||
      isCollectImagesBox(box) ||
      isImageAIBox(box, config?.connections || []) ||
      isFolderImagesBox(box) ||
      isChromeTabGroupAIBox(box) ||
      isChromeProfileAIBox(box) ||
      isExternalBrowserAIBox(box)
  );
}

export function getJoinedLineNodeOptions(box: any, config: any): JoinedLineNodeOption[] {
  if (!box || !config) return [];
  const isSrcEnabled = (id: string) => {
    if (id === 'get-content') return config.getContent?.enabled !== false;
    if (id === 'get-images') return config.getImages?.enabled !== false;
    const ai = (config.aiBoxes || []).find((b: any) => b.id === id);
    if (ai) return ai.enabled !== false;
    const comb = (config.combineBoxes || []).find((b: any) => b.id === id);
    if (comb) return comb.enabled !== false;
    return true;
  };

  const joinedConns = (config.connections || []).filter(
    (c: any) => c.toNodeId === box.id && isSrcEnabled(c.fromNodeId)
  );

  return joinedConns.map((c: any) => {
    const aiSrc = (config.aiBoxes || []).find((b: any) => b.id === c.fromNodeId);
    const combSrc = (config.combineBoxes || []).find((b: any) => b.id === c.fromNodeId);
    const isImg = isNodeImageCapableForLine(c.fromNodeId, config);
    const isTxt =
      c.fromNodeId === 'get-content' ||
      Boolean(combSrc) ||
      Boolean(aiSrc && !isImg && !isLineSendBox(aiSrc) && !isExtensionAutofillBox(aiSrc) && !isGoogleSheetBox(aiSrc) && !isN8NAIBox(aiSrc));

    const label =
      aiSrc?.title ||
      combSrc?.title ||
      (c.fromNodeId === 'get-content'
        ? 'Get Content'
        : c.fromNodeId === 'get-images'
        ? 'Get Images'
        : c.fromNodeId);

    return {
      value: c.fromNodeId,
      label,
      isImage: isImg,
      isText: isTxt || Boolean(aiSrc && isTextFormatAIBox(aiSrc)),
    };
  });
}

function getEffectiveSourceIds(
  box: any,
  arrayKey: 'lineTextSourceIds' | 'lineImageSourceIds',
  singleKey: 'lineTextSourceId' | 'lineImageSourceId',
  availableOptions: JoinedLineNodeOption[],
  kind: 'text' | 'image'
): string[] {
  const validSet = new Set(
    availableOptions.filter((o) => (kind === 'image' ? o.isImage : o.isText)).map((o) => o.value)
  );
  const explicitArr = Array.isArray(box?.[arrayKey])
    ? (box[arrayKey] as string[]).filter((id) => validSet.has(id))
    : null;
  const single = box?.[singleKey];

  if (single === 'none' && (!explicitArr || explicitArr.length === 0)) {
    return [];
  }
  if (explicitArr && explicitArr.length > 0) {
    return explicitArr;
  }
  if (single && single !== 'auto' && single !== 'none' && validSet.has(single)) {
    return [single];
  }
  // Auto mode (never set or set to 'auto'): include all joined matching nodes
  if (!single || single === 'auto') {
    return availableOptions
      .filter((o) => (kind === 'image' ? o.isImage : o.isText))
      .map((o) => o.value);
  }
  return [];
}

function classifyImageUrlForLine(url: string, sourceLabel: string): ResolvedLineImageEntry {
  const trimmed = String(url || '').trim();
  const lower = trimmed.toLowerCase();
  const isCanvaRef = lower.includes('canva.com') || lower.includes('canva.site');
  const isHttpsReady =
    lower.startsWith('https://') &&
    !isCanvaRef &&
    !lower.includes('localhost') &&
    !lower.includes('127.0.0.1') &&
    !lower.includes('fbcdn.net') &&
    !lower.includes('fbsbx.com');
  return {
    url: trimmed,
    sourceLabel,
    isHttpsReady,
    isCanvaRef,
    needsServerHosting: !isHttpsReady,
  };
}

function normalizeImageDisplayOrFetchUrl(u?: string): string {
  const raw = String(u || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/storage/') || raw.startsWith('/api/')) {
    return apiUrl(raw);
  }
  return raw;
}

export function validateLineLinkUrl(
  rawUrl: string,
  linkMode: LineLinkMode
): { valid: boolean; normalized: string; error?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: trimmed, error: 'Enter a valid URL starting with https:// or http://' };
  }
  const proto = parsed.protocol.toLowerCase();
  const isCard = linkMode === 'flex_card' || linkMode === 'template_button';
  if (isCard && proto !== 'https:') {
    return { valid: false, normalized: trimmed, error: 'Link card / URI button requires a valid https:// URL' };
  }
  if (proto !== 'https:' && proto !== 'http:') {
    return { valid: false, normalized: trimmed, error: 'Link URL must start with https:// or http://' };
  }
  if (!parsed.hostname) {
    return { valid: false, normalized: trimmed, error: 'Link URL must include a valid host name' };
  }
  if (trimmed.length > 1000) {
    return { valid: false, normalized: trimmed, error: 'Link URL exceeds LINE 1000-character URI limit' };
  }
  return { valid: true, normalized: trimmed };
}

export function extractFirstHttpUrlFromText(text?: string): string {
  const raw = String(text || '');
  const match = raw.match(/https?:\/\/[^\s<>"')\]]+/i);
  return match ? match[0].replace(/[.,;!?]+$/, '') : '';
}

export function formatLineTextWithLink(baseText: string, linkUrl: string, linkLabel: string): string {
  const base = String(baseText || '').trim();
  const cleanUrl = String(linkUrl || '').trim();
  if (!cleanUrl || base.includes(cleanUrl)) {
    return base;
  }
  const lbl = String(linkLabel || '').trim() || 'Full Photos / Details:';
  const formattedLine = lbl.endsWith(':') ? `${lbl} ${cleanUrl}` : `${lbl}: ${cleanUrl}`;
  return base ? `${base}\n\n${formattedLine}` : formattedLine;
}

export function resolveLinePayloadForBox(params: {
  box: any;
  config: any;
  aiGeneratedOutputs?: Record<string, string>;
  rawContent?: string;
  primaryCopy?: string;
  triggerSourceUrl?: string;
  images?: any[];
  enhancedPhotos?: Record<number, string>;
  watermarkedPhotos?: Record<number, string>;
  heroImage?: { url?: string } | null;
  folderImagesMap?: Record<string, { images?: Array<{ url?: string }> }>;
  combineMediaAssets?: Array<{ formatId?: string; formatTitle?: string; url?: string }>;
}): ResolvedLinePayload {
  const {
    box,
    config,
    aiGeneratedOutputs = {},
    rawContent = '',
    primaryCopy = '',
    triggerSourceUrl = '',
    images = [],
    enhancedPhotos = {},
    watermarkedPhotos = {},
    heroImage,
    folderImagesMap = {},
    combineMediaAssets = [],
  } = params;

  const isSrcEnabled = (id: string) => {
    if (id === 'get-content') return config?.getContent?.enabled !== false;
    if (id === 'get-images') return config?.getImages?.enabled !== false;
    const ai = (config?.aiBoxes || []).find((b: any) => b.id === id);
    if (ai) return ai.enabled !== false;
    const comb = (config?.combineBoxes || []).find((b: any) => b.id === id);
    if (comb) return comb.enabled !== false;
    return true;
  };

  const joinedConnections = (config?.connections || []).filter(
    (c: any) => c.toNodeId === box?.id && isSrcEnabled(c.fromNodeId)
  );
  const nodeOptions = getJoinedLineNodeOptions(box, config);
  const selectedTextIds = getEffectiveSourceIds(box, 'lineTextSourceIds', 'lineTextSourceId', nodeOptions, 'text');
  const selectedImageIds = getEffectiveSourceIds(box, 'lineImageSourceIds', 'lineImageSourceId', nodeOptions, 'image');

  const mode: LineMessageMode =
    box?.lineMessageMode === 'text_only' || box?.lineMessageMode === 'images_only'
      ? box.lineMessageMode
      : 'text_and_images';

  const includeText = mode !== 'images_only' && box?.lineIncludeText !== false;
  const includeImages = mode !== 'text_only' && box?.lineIncludeImages !== false;

  // 1. Resolve text parts in chosen order
  let resolvedText = '';
  if (includeText) {
    const manualCustom = typeof box?.lineCustomText === 'string' && box.lineCustomText.trim() ? box.lineCustomText.trim() : '';
    const textParts = selectedTextIds
      .map((id) => aiGeneratedOutputs[id] || (id === 'get-content' ? rawContent : ''))
      .map((t) => String(t || '').trim())
      .filter(Boolean);

    if (textParts.length > 0) {
      resolvedText = textParts.join('\n\n');
    } else if (manualCustom) {
      resolvedText = manualCustom;
    } else if (!box?.lineTextSourceId || box.lineTextSourceId === 'auto') {
      // Also inspect CombineBox upstream text sources if wired from a CombineBox without direct output key
      const combineUpstreamTextParts: string[] = [];
      for (const tid of selectedTextIds) {
        const comb = (config?.combineBoxes || []).find((cb: any) => cb.id === tid);
        if (comb) {
          const cbConns = (config?.connections || []).filter((c: any) => c.toNodeId === comb.id).map((c: any) => c.fromNodeId);
          for (const cid of cbConns) {
            const ct = aiGeneratedOutputs[cid] || (cid === 'get-content' ? rawContent : '');
            if (ct && ct.trim()) combineUpstreamTextParts.push(ct.trim());
          }
        }
      }
      if (combineUpstreamTextParts.length > 0) {
        resolvedText = combineUpstreamTextParts.join('\n\n');
      } else if (joinedConnections.length > 0 && (primaryCopy || rawContent)) {
        resolvedText = (primaryCopy || rawContent || '').trim();
      }
    }
    if (manualCustom && textParts.length > 0 && box?.lineAppendCustomText) {
      resolvedText = `${resolvedText}\n\n${manualCustom}`;
    }
  }
  const baseResolvedText = resolvedText;
  const lineOverride = resolveEndDescriptionOverride(box, baseResolvedText);
  resolvedText = lineOverride.effectiveDescription;

  // 2. Resolve image assets from connected upstream nodes + extra/Canva images on box
  const rawEntries: Array<{ url: string; sourceLabel: string }> = [];
  const labelById = new Map(nodeOptions.map((o) => [o.value, o.label]));

  if (includeImages) {
    const pushUniqueUrl = (u: string | undefined, sourceLabel: string) => {
      const normalized = normalizeImageDisplayOrFetchUrl(u);
      if (!normalized) return;
      if (!rawEntries.some((e) => e.url === normalized)) {
        rawEntries.push({ url: normalized, sourceLabel });
      }
    };

    for (const tid of selectedImageIds) {
      const srcLabel = labelById.get(tid) || tid;

      const directAssets = combineMediaAssets.filter((a) => a.formatId === tid && a.url);
      if (directAssets.length > 0) {
        directAssets.forEach((a) => pushUniqueUrl(a.url, a.formatTitle || srcLabel));
        continue;
      }

      const combineNode = (config?.combineBoxes || []).find((cb: any) => cb.id === tid);
      if (combineNode) {
        const cbConns = (config?.connections || []).filter((c: any) => c.toNodeId === combineNode.id).map((c: any) => c.fromNodeId);
        const cbAssets = combineMediaAssets.filter((a) => cbConns.includes(a.formatId || '') && a.url);
        if (cbAssets.length > 0) {
          cbAssets.forEach((a) => pushUniqueUrl(a.url, a.formatTitle || srcLabel));
          continue;
        }
        // Fallback to watermarked/enhanced/images in CombineBox
        const wmVals = Object.values(watermarkedPhotos || {}).filter(Boolean);
        if (wmVals.length > 0) {
          wmVals.forEach((u) => pushUniqueUrl(String(u), srcLabel));
          continue;
        }
      }

      const b = (config?.aiBoxes || []).find((x: any) => x.id === tid);
      if (b && isFolderImagesBox(b)) {
        (folderImagesMap[tid]?.images || []).forEach((fImg) => pushUniqueUrl(fImg?.url, srcLabel));
        continue;
      }

      if (b && isChromeTabGroupAIBox(b)) {
        const titleLower = String(b.title || b.browserGroupName || '').toLowerCase();
        const isHeroTab =
          b.tabGroupMode === 'generate' ||
          b.processKind === 'generate_image' ||
          titleLower.includes('hero') ||
          titleLower.includes('generate');
        let tabUrls: string[] = [];
        if (isHeroTab) {
          try {
            const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(`bolthaven_hero_image_${b.id}`) : null;
            if (raw) {
              const parsed = JSON.parse(raw);
              if (parsed?.url) tabUrls = [String(parsed.url)];
            }
          } catch {}
          if (tabUrls.length === 0 && heroImage?.url) tabUrls = [String(heroImage.url)];
        } else {
          tabUrls = Object.values(enhancedPhotos || {}).filter(Boolean).map(String);
        }
        tabUrls.forEach((u) => pushUniqueUrl(u, srcLabel));
        continue;
      }

      if (b && isCollectImagesBox(b)) {
        const colAssets = combineMediaAssets.filter((a) => a.formatId === b.id && a.url);
        if (colAssets.length > 0) {
          colAssets.forEach((a) => pushUniqueUrl(a.url, srcLabel));
          continue;
        }
      }

      if (b && (isWatermarkAIBox(b) || isCropStudioBox(b))) {
        const directUp = (config?.connections || []).filter((c: any) => c.toNodeId === b.id).map((c: any) => c.fromNodeId);
        const cropParents = directUp.filter((pid: string) => isCropStudioBox((config?.aiBoxes || []).find((x: any) => x.id === pid)));
        const cropParentUp = (config?.connections || []).filter((c: any) => cropParents.includes(c.toNodeId)).map((c: any) => c.fromNodeId);
        const allUpIds = Array.from(new Set([...directUp, ...cropParentUp]));
        const upFolderIds = allUpIds.filter((fid) => isFolderImagesBox((config?.aiBoxes || []).find((x: any) => x.id === fid)));
        if (upFolderIds.length > 0) {
          upFolderIds.forEach((fid) => {
            (folderImagesMap[fid]?.images || []).forEach((fImg) => pushUniqueUrl(fImg?.url, srcLabel));
          });
          continue;
        }
        const isHeroCut =
          b.imageSource === 'generate' ||
          (b.title || '').toLowerCase().includes('hero') ||
          (b.cropFormatId || '').toLowerCase() === 'format-grid-2split';
        if (isHeroCut && heroImage?.url) {
          pushUniqueUrl(String(heroImage.url), srcLabel);
          continue;
        }
        const wmVals = Object.values(watermarkedPhotos || {}).filter(Boolean);
        if (wmVals.length > 0) {
          wmVals.forEach((u) => pushUniqueUrl(String(u), srcLabel));
          continue;
        }
      }

      if (b && (isEnhanceAIBox(b, config?.connections || []) || isExternalBrowserAIBox(b) || isImageAIBox(b, config?.connections || []))) {
        const enhVals = Object.values(enhancedPhotos || {}).filter(Boolean);
        if (enhVals.length > 0) {
          enhVals.forEach((u) => pushUniqueUrl(String(u), srcLabel));
          continue;
        }
        if (images.length > 0) {
          images.forEach((img) => pushUniqueUrl(img.stored_url || img.source_url || img.url, srcLabel));
          continue;
        }
      }

      if (tid === 'get-images') {
        images.forEach((img) => pushUniqueUrl(img.stored_url || img.source_url || img.url, srcLabel));
      }
    }

    // Also include any manually attached / Canva-exported images stored on the LINE Send node itself
    const extras: Array<{ url?: string; label?: string }> = Array.isArray(box?.lineExtraImages) ? box.lineExtraImages : [];
    extras.forEach((item, idx) => {
      if (item?.url) {
        pushUniqueUrl(item.url, item.label || `Attached / Canva #${idx + 1}`);
      }
    });
  }

  // 2b. Resolve optional Link / Album URL (manual input on box or selected upstream link source)
  const manualLinkUrl = typeof box?.lineLinkUrl === 'string' ? box.lineLinkUrl.trim() : '';
  const linkSourceId = typeof box?.lineLinkSourceId === 'string' ? box.lineLinkSourceId : 'manual';
  let candidateLinkUrl = manualLinkUrl;
  if (!candidateLinkUrl && linkSourceId && linkSourceId !== 'manual' && linkSourceId !== 'none') {
    if (linkSourceId === 'trigger') {
      candidateLinkUrl = String(triggerSourceUrl || config?.trigger?.rawUrl || '').trim();
    } else if (linkSourceId === 'get-content') {
      candidateLinkUrl = extractFirstHttpUrlFromText(rawContent);
    } else {
      candidateLinkUrl = extractFirstHttpUrlFromText(aiGeneratedOutputs[linkSourceId] || '');
    }
  }

  const rawLinkMode = box?.lineLinkMode;
  const linkMode: LineLinkMode =
    rawLinkMode === 'none' || rawLinkMode === 'append_text' || rawLinkMode === 'flex_card' || rawLinkMode === 'template_button'
      ? rawLinkMode
      : candidateLinkUrl
      ? 'append_text'
      : 'none';
  const linkLabel =
    typeof box?.lineLinkLabel === 'string' && box.lineLinkLabel.trim()
      ? box.lineLinkLabel.trim()
      : linkMode === 'flex_card' || linkMode === 'template_button'
      ? 'View Full Album'
      : 'Full Photos / Details:';

  const linkCheck =
    linkMode !== 'none' && candidateLinkUrl
      ? validateLineLinkUrl(candidateLinkUrl, linkMode)
      : { valid: true, normalized: '' };
  const resolvedLinkUrl = linkMode !== 'none' ? linkCheck.normalized : '';
  const linkValidationError = linkMode !== 'none' && candidateLinkUrl && !linkCheck.valid ? linkCheck.error : undefined;

  const effectivePreviewText =
    resolvedLinkUrl && !linkValidationError && linkMode === 'append_text'
      ? formatLineTextWithLink(includeText ? resolvedText : '', resolvedLinkUrl, linkLabel)
      : includeText
      ? resolvedText
      : '';
  const hasLinkCardMessage = Boolean(
    resolvedLinkUrl && !linkValidationError && (linkMode === 'flex_card' || linkMode === 'template_button')
  );

  const resolvedImages = rawEntries.map((e) => classifyImageUrlForLine(e.url, e.sourceLabel));
  const hasTextMsg = effectivePreviewText.trim().length > 0 ? 1 : 0;
  const reservedNonImageSlots = hasTextMsg + (hasLinkCardMessage ? 1 : 0);
  const maxImagesInSinglePush = includeImages ? Math.max(0, 5 - reservedNonImageSlots) : 0;
  const pushImages = resolvedImages.slice(0, maxImagesInSinglePush);
  const droppedImageCount = includeImages ? Math.max(0, resolvedImages.length - pushImages.length) : 0;
  const plannedMessageCount = reservedNonImageSlots + pushImages.length;

  return {
    joinedConnections,
    nodeOptions,
    selectedTextIds,
    selectedImageIds,
    includeText,
    includeImages,
    mode,
    resolvedText,
    baseResolvedText,
    isDescriptionEdited: lineOverride.isEdited,
    effectivePreviewText,
    resolvedLinkUrl,
    linkLabel,
    linkMode,
    linkValidationError,
    hasLinkCardMessage,
    resolvedImages,
    pushImages,
    droppedImageCount,
    plannedMessageCount,
  };
}
