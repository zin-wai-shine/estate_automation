import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  buildWorkflowCanvasRoute,
  decryptWorkflowGroupId,
  decryptWorkflowId,
} from '../../utils/routeCrypto';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { ConfirmSafetyCheckbox, ConfirmActionModal } from '../../components/ui/ConfirmSafetyCheckbox';
import { ImageOrderModal } from '../../components/ui/ImageOrderModal';
import { showMacNotification } from '../../components/ui/MacNotification';
import { WorkflowListSkeleton, WorkflowCanvasSkeleton } from '../../components/ui/Skeleton';
import {
  CANVAS_SHORTCUTS_UPDATED_EVENT,
  formatShortcutKey,
  isEditableEventTarget,
  loadCanvasShortcuts,
  matchesShortcutEvent,
  type CanvasShortcutItem,
} from './canvasShortcuts';
import {
  FacebookWorkflowCanvas,
  DEFAULT_FB_WORKFLOW_CONFIG,
  DEFAULT_GOOGLE_SHEET_PROMPT,
  loadAvailablePromptTemplates,
  applyPersistedNodeEnabledToConfig,
  stripLargeBase64FromWorkflowConfig,
  generateUniqueListingCode,
  type FacebookWorkflowConfig,
  type FacebookWorkflowCanvasRef,
  type WorkflowExecutionState,
} from '../facebook-import/FacebookWorkflowCanvas';
import { saveRemainingPost, checkSocialPlatform } from '../remaining-posts/remainingPostsStorage';
import { saveAutoPostItem } from '../autopost/autoPostStorage';
import {
  clearScopedCanvasKeys,
  dispatchScopedHeroUpdated,
  getScopedEnhancedCodePrefix,
  getScopedEnhancedFmtKey,
  getScopedFbSessionKey,
  getScopedFolderMapKey,
  getScopedHeroImageKey,
  getScopedHeroPrefix,
  getScopedLastHeroKey,
  isDefaultCanvasFormat,
  matchesFormatEvent,
  normalizeCanvasFormatKey,
  readScopedHeroImage,
  readScopedLastHeroImage,
  readScopedListingCode,
  writeScopedHeroImage,
  writeScopedListingCode,
} from './canvasIsolationStorage';
import { addAIHistoryEntry, isAIProviderActive, findCustomAIModelById, resolveExternalModelCredentials, buildEnhanceImageRequestPayload } from '../ai-models/aiModelStorage';
import {
  INITIAL_DEFAULT_FORMATS,
  getSavedWorkflowFormats,
  getInMemoryWorkflowFormats,
  setInMemoryWorkflowFormats,
  getLastWorkflowBackendTimestamp,
  setLastWorkflowBackendTimestamp,
  hasCachedWorkflowFormats,
  isCompactWorkflowCache,
  setCachedWorkflowFormatsLocal,
  saveWorkflowFormatsList,
  getActiveWorkflowFormatId,
  setActiveWorkflowFormatId,
  getPinnedWorkflowFormatId,
  setPinnedWorkflowFormatId,
  restoreDefaultWorkflowFormats,
  ensureIsolatedWorkflowConfig,
  ensureFormatsAreIsolated,
  isDefaultSeedWorkflowList,
  getSavedWorkflowGroups,
  saveWorkflowGroups,
  type WorkflowFormat,
  type WorkflowGroup,
} from './workflowFormats';
import { isWatermarkAIBox, isCropStudioBox, isEnhanceAIBox, isCollectImagesBox, isTextFormatAIBox, isTextAIBox, findConnectedParentModelOverrideBox, resolveBoxModelSelection, isN8NAIBox, isExtensionAutofillBox, isLineSendBox, isLineQuickShareBox, isFolderImagesBox, isGroupPostBox, isMarketplaceBox, isPropertyListBox, isExternalBrowserAIBox, isInsiteExternalBrowserMainBox, isInsiteProfileBox, isInsiteTabGroupBox, isChromeProfileAIBox, isChromeTabGroupAIBox, isGoogleSheetBox, getActiveDefaultCopywriterModel, isRunwareTextModelId } from '../facebook-import/aiModelUtils';
import {
  fetchGlobalBrowserSyncConfig,
  getAllInAppFacebookStatuses,
} from '../../services/browserSyncService';
import type { GroupPostSourceOption } from '../facebook-import/GroupPostSidebox';
import {
  extractMarketplaceFieldsWithAI,
  resolveMarketplaceFieldSourceText,
  resolveMarketplacePayload,
} from '../facebook-import/MarketplaceSidebox';
import { resolvePropertyListPayload, buildPropertySourceSignature } from '../facebook-import/PropertyListSidebox';
import {
  createPortalProperty,
  extractPortalPropertyWithAI,
  createPortalRawProperty,
  extractPortalRawPropertyWithAI,
  resolveAIProviderForPortal,
} from '../portal-properties/portalPropertyService';
import { pushToLine, prepareImageForLinePayload, type LinePushResult } from '../../services/lineService';
import { resolveEndDescriptionOverride } from '../facebook-import/EditableDescriptionBox';
import { resolveLinePayloadForBox } from '../facebook-import/lineSendUtils';
import { resolveAttachedPhotosFromSteps, resolveDynamicFolderStepsPhotos } from '../browser-processing/AttachmentGroupsManager';
import { runN8NWorkflow } from '../../services/n8nService';
import { createBatchImageQueue, startImageQueue, focusBrowserTabGroup, openBrowserProfile, fetchTabGroups, fetchMemorizedTabs, fetchEnhancedDownloadedImages, waitForBrowserTabsReady, startAutomation, stopAutomation, getAutomationStatus, fetchImageQueue } from '../browser-processing/browserAutomationService';
import { resolvePromptForBrowserNode, getPersistedPromptKey } from '../browser-processing/browserPromptUtils';
import { getPersistedReferenceImage, loadPersistedReferenceImageAsync, clearPersistedReferenceImage } from '../browser-processing/referenceImageStorage';
import { extractCleanCondoNameFromAiText } from '../browser-processing/FBHeroSettingsSidebox';
import { getSavedCropFormats, formatImageWithCropFormat, type CropStudioFormat } from '../watermark/cropFormats';
import { loadActiveWatermarkConfig } from '../autopost/watermarkStorage';
import { WorkflowBundleModal } from './WorkflowBundleModal';
import { BatchLinksFloatingBar } from './BatchLinksFloatingBar';
import { WorkflowCanvasListDrawer, type CanvasSessionStatus } from './WorkflowCanvasListDrawer';
import { MobileWorkflowActionSheet } from './MobileWorkflowActionSheet';
import {
  parseBatchUrlLines,
  saveBatchStateToIndexedDB,
  loadBatchStateFromIndexedDB,
  clearBatchStateFromIndexedDB,
  saveWorkflowRunToIndexedDB,
  loadWorkflowRunFromIndexedDB,
  clearWorkflowRunFromIndexedDB,
  type BatchLinkItem,
  type RemovedGetImageEntry,
} from './batchTypes';
import {
  FiPlus,
  FiSave,
  FiDownload,
  FiUpload,
  FiMoreVertical,
  FiMoreHorizontal,
  FiCopy,
  FiTrash2,
  FiCheck,
  FiArrowRight,
  FiCheckCircle,
  FiMaximize2,
  FiCrosshair,
  FiLayers,
  FiRotateCcw,
  FiPlay,
  FiLink,
  FiSliders,
  FiArrowLeft,
  FiAlertTriangle,
  FiSquare,
  FiEdit2,
  FiEdit3,
  FiImage,
  FiUploadCloud,
  FiX,
  FiFolder,
  FiFolderPlus,
  FiChevronRight,
  FiList,
} from 'react-icons/fi';
import { FaFacebook, FaTiktok } from 'react-icons/fa';
import { HiSparkles } from 'react-icons/hi2';
import { BsPinAngle, BsPinAngleFill } from 'react-icons/bs';
import { GoWorkflow } from 'react-icons/go';
import { useTheme } from '../../context/ThemeContext';

function injectListingCodeIntoPrompt(
  prompt: string,
  listingCode: string,
  useGeneratedCode: boolean = true
): string {
  if (!useGeneratedCode || !listingCode || !prompt) return prompt;

  let updatedPrompt = prompt;

  // 1. Replace explicit bracket/brace placeholders case-insensitively
  // e.g. [NEW RANDOM CODE], [RANDOM CODE], [CODE], [PROPERTY CODE], [LISTING CODE], [NEW CODE], [GENERATED CODE], etc.
  const placeholderRegex =
    /\[(?:NEW\s+)?(?:RANDOM\s+)?CODE\]|\[(?:NEW\s+)?(?:GENERATED\s+)?CODE\]|\[(?:LISTING|PROPERTY)\s*CODE\]|\[(?:LISTING\s*ID|REF|CODE_FORMAT)\]|\{(?:NEW\s+)?(?:RANDOM\s+)?CODE\}|\{(?:LISTING|PROPERTY)\s*CODE\}|\<(?:NEW\s+)?(?:RANDOM\s+)?CODE\>|\[(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)\]|\{(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)\}|<(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)>/gi;
  updatedPrompt = updatedPrompt.replace(placeholderRegex, listingCode);

  // 2. Replace lines like "Property Code: [NEW RANDOM CODE]" or "Property Code: [N/A]" or "Code: N/A"
  updatedPrompt = updatedPrompt.replace(
    /((?:•\s*)?(?:Property\s*Code|Listing\s*Code|Unit\s*Code|Code|Ref|Listing\s*ID):\s*)(?:\[[^\]\r\n]*\]|N\/A|null|none|\.{3}|—|-)/gi,
    `$1${listingCode}`
  );

  // 3. Replace generator instructions like "Always include one newly generated property code."
  updatedPrompt = updatedPrompt.replace(
    /(?:Always\s+include\s+one\s+newly\s+generated\s+property\s+code\.?)/gi,
    `Always use the authorized property code "${listingCode}". Do not invent or generate a different code.`
  );

  // 4. If prompt mentions Property Code or Code, instruct the AI to strictly use the general code
  if (/(?:Property\s*Code|Listing\s*Code|Listing\s*ID|\bCode\b)/i.test(updatedPrompt)) {
    updatedPrompt = `${updatedPrompt}\n\n[Property Code Requirement: The authorized unique code for this listing is "${listingCode}". Whenever "Property Code" or "Code" is output, strictly use "${listingCode}". Do not generate or invent a different code.]`;
  }

  return updatedPrompt;
}

function resolveExtensionImagesWithSources(
  box: any,
  cfg: any,
  inIds: string[],
  fallbackImages: string[],
  formatId?: string
): string[] {
  const srcIds: string[] = Array.isArray(box?.extensionImageSourceIds)
    ? box.extensionImageSourceIds.filter((id: string) => inIds.includes(id))
    : box?.extensionImageSourceId && box.extensionImageSourceId !== 'none' && box.extensionImageSourceId !== 'auto' && inIds.includes(box.extensionImageSourceId)
      ? [box.extensionImageSourceId]
      : [];
  if (srcIds.length === 0) return fallbackImages;

  const collected: string[] = [];
  let addedFallback = false;
  for (const tid of srcIds) {
    const nb = (cfg?.aiBoxes || []).find((b: any) => b.id === tid);
    const isTabGrp = nb && (isInsiteTabGroupBox(nb) || isChromeTabGroupAIBox(nb) || nb.processType === 'insite_tab_group' || nb.processType === 'chrome_tab_group');
    if (isTabGrp) {
      const titleLower = String(nb?.title || nb?.browserGroupName || '').toLowerCase();
      const isHero = nb?.tabGroupMode === 'generate' || nb?.processKind === 'generate_image' || titleLower.includes('hero') || titleLower.includes('generate');
      if (isHero) {
        const parsed = readScopedHeroImage(formatId, nb.id);
        if (parsed?.url) {
          collected.push(String(parsed.url));
          continue;
        }
      }
    }
    if (!addedFallback) {
      collected.push(...fallbackImages);
      addedFallback = true;
    }
  }
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const item of collected.length > 0 ? collected : fallbackImages) {
    const raw = String(item || '').trim();
    if (!raw) continue;
    const key = raw.startsWith('data:')
      ? `data:${raw.length}:${raw.slice(0, 64)}:${raw.slice(-64)}`
      : raw.replace(/([?&])(_cb|t)=\d+(&?)/g, (_m, p1, _p2, p3) => (p3 ? p1 : '')).replace(/[?&]$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(raw);
  }
  return deduped;
}

function buildMarketplaceJoinedSources(
  box: any,
  cfg: any,
  outMap: Record<string, any>,
  rawCaption: string,
  fallbackImages: string[],
  formatId?: string
): GroupPostSourceOption[] {
  const conns = (cfg?.connections || []).filter((c: any) => c.toNodeId === box.id);
  const seen = new Set<string>();
  const sources: GroupPostSourceOption[] = [];
  for (const c of conns) {
    const srcId = String(c.fromNodeId || '');
    if (!srcId || seen.has(srcId)) continue;
    seen.add(srcId);
    if (srcId === 'get-content') {
      sources.push({ id: srcId, title: 'Get Content', text: String(rawCaption || ''), images: [] });
      continue;
    }
    if (srcId === 'get-images') {
      sources.push({ id: srcId, title: 'Get Images', text: '', images: fallbackImages, isImageNode: true });
      continue;
    }
    const srcBox = (cfg?.aiBoxes || []).find((b: any) => b.id === srcId);
    const titleLow = String(srcBox?.title || srcBox?.browserGroupName || '').toLowerCase();
    const isImgProducer = Boolean(
      srcBox &&
        (isWatermarkAIBox(srcBox) ||
          isCropStudioBox(srcBox) ||
          isEnhanceAIBox(srcBox) ||
          isCollectImagesBox(srcBox) ||
          isInsiteTabGroupBox(srcBox) ||
          isChromeTabGroupAIBox(srcBox) ||
          isInsiteExternalBrowserMainBox(srcBox) ||
          isExternalBrowserAIBox(srcBox) ||
          titleLow.includes('enhance') ||
          srcBox.processType === 'image_enhance')
    );
    const rawOut = outMap?.[srcId];
    const outText = isImgProducer
      ? ''
      : typeof rawOut === 'string'
        ? rawOut
        : String(rawOut?.text || rawOut?.content || rawOut?.caption || '');
    let outImgs: string[] = Array.isArray(rawOut?.images)
      ? rawOut.images
      : Array.isArray(rawOut)
        ? rawOut
        : rawOut?.imageUrl
          ? [rawOut.imageUrl]
          : [];
    if (outImgs.length === 0) {
      const parsed = readScopedHeroImage(formatId, srcId);
      if (parsed?.url) outImgs = [String(parsed.url)];
    }
    if (outImgs.length === 0 && (isImgProducer || !outText)) {
      outImgs = fallbackImages;
    }
    sources.push({
      id: srcId,
      title: srcBox?.title || srcId,
      text: outText,
      images: outImgs.filter(Boolean),
      isImageNode: isImgProducer,
    });
  }
  return sources;
}

function collectAllCanvasTextSources(
  cfg: any,
  outMap: Record<string, any>,
  rawCaption: string
): GroupPostSourceOption[] {
  const list: GroupPostSourceOption[] = [
    { id: 'get-content', title: 'Get Content', text: String(rawCaption || ''), images: [] },
  ];
  for (const b of cfg?.aiBoxes || []) {
    const rawOut = outMap?.[b.id];
    const outText =
      typeof rawOut === 'string'
        ? rawOut
        : String(rawOut?.text || rawOut?.content || rawOut?.caption || '');
    if (outText.trim()) {
      list.push({ id: b.id, title: b.title || b.id, text: outText, images: [] });
    }
  }
  return list;
}

async function runMarketplaceBoxStep(
  box: any,
  cfg: any,
  outMap: Record<string, any>,
  rawCaption: string,
  primaryCopy: string,
  mpImages: string[],
  projName: string,
  autoRunOpenBrowser: boolean,
  formatId?: string
): Promise<Record<string, any>> {
  const joinedSources = buildMarketplaceJoinedSources(
    box,
    cfg,
    outMap,
    primaryCopy || rawCaption || '',
    mpImages,
    formatId
  );
  const allTextSources = collectAllCanvasTextSources(cfg, outMap, rawCaption);
  const payloadPreview = resolveMarketplacePayload(box, joinedSources, projName || '');

  let aiExtractedFields: Record<string, any> | undefined;
  if (box.marketplaceAutoExtract !== false) {
    const sourceText = resolveMarketplaceFieldSourceText(
      box,
      joinedSources,
      allTextSources,
      payloadPreview.combinedDescription || primaryCopy || rawCaption || ''
    );
    if (sourceText.trim()) {
      const extracted = await extractMarketplaceFieldsWithAI(sourceText, {
        model: box.marketplaceAiModel,
        provider: box.marketplaceAiProvider,
        fallbackCondo: projName || '',
      });
      aiExtractedFields = {
        ...(box.marketplaceListingType === 'Rent' || box.marketplaceListingType === 'For Sale'
          ? {}
          : { marketplaceListingType: extracted.listingType }),
        ...(box.marketplacePropertyType === 'Apartment' ||
        box.marketplacePropertyType === 'House' ||
        box.marketplacePropertyType === 'Townhouse'
          ? {}
          : { marketplacePropertyType: extracted.propertyType }),
        marketplaceBedrooms: extracted.bedrooms,
        marketplaceBathrooms: extracted.bathrooms,
        marketplaceSqm: extracted.sqm,
        marketplacePrice: extracted.price,
        marketplaceLocation: extracted.location,
      };
    }
  }

  window.dispatchEvent(
    new CustomEvent('bave_run_marketplace_box', {
      detail: {
        boxId: box.id,
        ...(formatId ? { formatId } : {}),
        autoFill: autoRunOpenBrowser,
        onlyUpdateFields: !autoRunOpenBrowser,
        joinedSources,
        aiExtractedFields,
        fallbackCondo: projName || '',
      },
    })
  );

  return aiExtractedFields || {};
}

async function runPropertyListBoxStep(
  box: any,
  cfg: any,
  outMap: Record<string, any>,
  rawCaption: string,
  primaryCopy: string,
  plImages: string[],
  projName: string,
  sourceUrl: string,
  autoSave: boolean,
  formatId?: string,
  listingCode?: string
): Promise<any> {
  const joinedSources = buildMarketplaceJoinedSources(
    box,
    cfg,
    outMap,
    primaryCopy || rawCaption || '',
    plImages,
    formatId
  );
  const { combinedText, images } = resolvePropertyListPayload(box, joinedSources);
  const chosenModel = String(box.propertyListAiModel || box.model || '').trim();
  const chosenProvider = String(box.propertyListAiProvider || box.provider || '').trim();
  const resolvedAi = resolveAIProviderForPortal(chosenModel, chosenProvider);
  const saveTarget: 'properties' | 'raw' | 'both' =
    box.propertySaveTarget === 'raw' || box.propertySaveTarget === 'both'
      ? box.propertySaveTarget
      : 'properties';
  const sourceFrom = String((cfg as any)?.getContent?.sourceFrom || box.rawFromSource || '').trim() || 'Facebook';
  const useGeneratedCode = (box as any).useGeneratedCode !== false;
  const codePattern = String((box as any).codeFormat || (cfg as any)?.codeFormat || 'AAA-######-AA');
  const effectiveCode = useGeneratedCode
    ? String(listingCode || box.rawCode || box.propertyListingCode || generateUniqueListingCode(codePattern)).trim()
    : String(box.rawCode || box.propertyListingCode || '').trim();
  const effectiveLink = String(box.rawOriginalLink || sourceUrl || '').trim();

  let extracted: any = null;
  let rawExtracted: any = null;

  if (combinedText.trim() && (saveTarget === 'properties' || saveTarget === 'both')) {
    extracted = await extractPortalPropertyWithAI({
      rawText: combinedText,
      model: resolvedAi.model,
      provider: resolvedAi.provider,
    }).catch(() => null);
  }

  if (combinedText.trim() && (saveTarget === 'raw' || saveTarget === 'both')) {
    rawExtracted = await extractPortalRawPropertyWithAI({
      rawText: combinedText,
      condoName: String(box.propertyCondoName || extracted?.condo_name || projName || '').trim(),
      sourceUrl: effectiveLink,
      sourceFrom,
      listingCode: effectiveCode,
      model: resolvedAi.model,
      provider: resolvedAi.provider,
    }).catch(() => null);
  }

  const sourceSig = buildPropertySourceSignature(combinedText, resolvedAi.model);
  const extractedPatch: Record<string, any> = {};
  if (useGeneratedCode && effectiveCode) {
    extractedPatch.rawCode = effectiveCode;
    extractedPatch.propertyListingCode = effectiveCode;
  }
  if (extracted) {
    Object.assign(extractedPatch, {
      propertyTitle: extracted.title || '',
      propertyCondoName: extracted.condo_name || '',
      propertyListingType: extracted.listing_type || 'rent',
      propertyType: extracted.property_type || 'condo',
      propertyPrice: extracted.price ? String(extracted.price) : '',
      propertyBedrooms: String(extracted.bedrooms ?? 1),
      propertyBathrooms: String(extracted.bathrooms ?? 1),
      propertySqm: extracted.size_sqm ? String(extracted.size_sqm) : '',
      propertyFloor: extracted.floor || '',
      propertyDistrict: extracted.district || '',
      propertyBtsMrt: extracted.bts_mrt || '',
      propertyPetFriendly: Boolean(extracted.pet_friendly),
      propertyHighlights: Array.isArray(extracted.highlights) ? extracted.highlights.join(', ') : '',
      propertyDescription: extracted.description || combinedText,
      propertyAISummary: extracted.ai_summary || '',
      propertyExtractedSourceSig: sourceSig,
    });
  }
  if (rawExtracted) {
    const resolvedRawCode = useGeneratedCode
      ? (effectiveCode || rawExtracted.code || '')
      : effectiveCode;
    Object.assign(extractedPatch, {
      rawCode: resolvedRawCode,
      propertyListingCode: resolvedRawCode,
      rawProject: rawExtracted.project || '',
      rawRoomType: rawExtracted.room_type || '',
      rawSize: rawExtracted.size || '',
      rawFloor: rawExtracted.floor || '',
      rawPrice: rawExtracted.price || '',
      rawBtsMrt: rawExtracted.bts_mrt || '',
      rawOwnerAgent: rawExtracted.owner_agent || 'Agent',
      rawPetAllowed: rawExtracted.pet_allowed || 'No',
      rawFromSource: rawExtracted.from_source || sourceFrom || 'Facebook',
      rawContactInfo: rawExtracted.contact_info || '',
      rawOriginalLink: rawExtracted.original_link || effectiveLink || '',
      rawExtractedSourceSig: sourceSig,
    });
  }

  if (Object.keys(extractedPatch).length > 0) {
    try {
      window.dispatchEvent(new CustomEvent('bave_property_list_extracted', { detail: { boxId: box.id, patch: extractedPatch } }));
    } catch {}
  }

  if (!autoSave) {
    return extracted || rawExtracted;
  }

  let savedProp: any = null;
  let savedRaw: any = null;

  if (saveTarget === 'properties' || saveTarget === 'both') {
    savedProp = await createPortalProperty({
      listing_code: (useGeneratedCode ? (effectiveCode || rawExtracted?.code || '') : effectiveCode) || undefined,
      title: String(box.propertyTitle || extracted?.title || projName || 'Bangkok Residential Property').trim(),
      condo_name: String(box.propertyCondoName || extracted?.condo_name || projName || '').trim(),
      listing_type: (box.propertyListingType === 'sale' ? 'sale' : extracted?.listing_type || 'rent') as 'rent' | 'sale',
      property_type: (box.propertyType || extracted?.property_type || 'condo') as any,
      price: Number(box.propertyPrice || extracted?.price || 0),
      bedrooms: Number(box.propertyBedrooms ?? extracted?.bedrooms ?? 1),
      bathrooms: Number(box.propertyBathrooms || extracted?.bathrooms || 1),
      size_sqm: Number(box.propertySqm || extracted?.size_sqm || 0),
      floor: String(box.propertyFloor || extracted?.floor || ''),
      district: String(box.propertyDistrict || extracted?.district || ''),
      bts_mrt: String(box.propertyBtsMrt || extracted?.bts_mrt || ''),
      pet_friendly: Boolean(box.propertyPetFriendly || extracted?.pet_friendly),
      highlights: String(box.propertyHighlights || '').trim()
        ? String(box.propertyHighlights).split(',').map((s) => s.trim()).filter(Boolean)
        : Array.isArray(extracted?.highlights)
          ? extracted.highlights
          : [],
      description: String(box.propertyDescription || extracted?.description || combinedText).trim(),
      ai_summary: String(box.propertyAISummary || extracted?.ai_summary || '').trim(),
      images,
      contact_line: String(box.propertyContactLine || ''),
      contact_phone: String(box.propertyContactPhone || ''),
      source_canvas_id: formatId || '',
      source_box_id: box.id,
      source_url: effectiveLink,
      ai_model_used: resolvedAi.model,
      status: box.propertySaveStatus === 'draft' ? 'draft' : 'published',
    });
  }

  if (saveTarget === 'raw' || saveTarget === 'both') {
    savedRaw = await createPortalRawProperty({
      code: (useGeneratedCode ? (effectiveCode || rawExtracted?.code || '') : effectiveCode).trim(),
      project: String(box.rawProject || rawExtracted?.project || projName || 'Untitled Property').trim(),
      room_type: String(box.rawRoomType || rawExtracted?.room_type || '').trim(),
      size: String(box.rawSize || rawExtracted?.size || '').trim(),
      floor: String(box.rawFloor || rawExtracted?.floor || '').trim(),
      price: String(box.rawPrice || rawExtracted?.price || '').trim(),
      bts_mrt: String(box.rawBtsMrt || rawExtracted?.bts_mrt || '').trim(),
      owner_agent: String(box.rawOwnerAgent || rawExtracted?.owner_agent || 'Agent').trim(),
      pet_allowed: String(box.rawPetAllowed || rawExtracted?.pet_allowed || 'No').trim(),
      from_source: String(box.rawFromSource || rawExtracted?.from_source || sourceFrom || 'Facebook').trim(),
      contact_info: String(box.rawContactInfo || rawExtracted?.contact_info || '').trim(),
      original_link: String(box.rawOriginalLink || rawExtracted?.original_link || effectiveLink || '').trim(),
      raw_text: combinedText,
      source_canvas_id: formatId || '',
      source_box_id: box.id,
      ai_model_used: resolvedAi.model,
    });
  }

  const detail = savedProp || savedRaw;
  try {
    window.dispatchEvent(new CustomEvent('bave_portal_property_saved', { detail }));
  } catch {}
  return {
    ...(detail || {}),
    title: savedProp?.title || savedRaw?.project || 'Raw Row',
  };
}

async function dispatchInternalSocialAutofill(
  box: any,
  params: {
    platform: string;
    title: string;
    description: string;
    hashtags?: string[];
    imageUrls: string[];
    batchItemId?: string;
    batchIndex?: number;
    batchTotal?: number;
    queueMode?: 'enqueue' | 'replace';
    dispatchId?: string;
    formatId?: string;
  }
): Promise<boolean> {
  const plat = (params.platform || 'auto') as 'auto' | 'meta' | 'tiktok' | 'facebook_group';
  const defaultUrl =
    plat === 'tiktok'
      ? 'https://www.tiktok.com/tiktokstudio/upload'
      : plat === 'facebook_group'
        ? 'https://www.facebook.com/'
        : 'https://business.facebook.com/latest/composer';
  const targetUrl = String(box?.extensionInternalUrl || '').trim() || defaultUrl;
  const profileKey = String(box?.extensionInternalProfileKey || box?.extensionProfileKey || 'Profile 14').trim() || 'Profile 14';
  const profileName = String(box?.extensionInternalProfileName || profileKey).trim() || profileKey;
  const fillMode: 'auto' | 'manual' = box?.extensionInternalFillMode === 'auto' ? 'auto' : 'manual';
  const batchSize = Math.max(1, Number(box?.extensionBatchSize) || 5);
  const cleanTitle = plat === 'meta' || plat === 'facebook_group' ? '' : String(params.title || '').slice(0, 90);
  const cleanHashtags = plat === 'meta' || plat === 'facebook_group' ? [] : (params.hashtags || []).filter(Boolean);
  const allImgs = Array.from(new Set((params.imageUrls || []).filter(Boolean)));
  const boxId = String(box?.extensionBoxId || box?.id || '');
  const batchItemId = String(params.batchItemId || '');
  const dispatchId = String(params.dispatchId || (batchItemId ? `ext_${box?.id}_${batchItemId}` : `ext_${box?.id}`));
  const isQueueEnqueue = params.queueMode === 'enqueue' && Boolean(batchItemId);
  const keepOpenOnPublish = Boolean(
    isQueueEnqueue && (params.batchTotal || 0) > 1 && ((params.batchIndex ?? 0) + 1 < (params.batchTotal || 0))
  );

  try {
    window.dispatchEvent(
      new CustomEvent('bave_open_insite_tabs', {
        detail: {
          ...(params.formatId ? { formatId: params.formatId } : {}),
          profileKey,
          profileName,
          groupName: 'social-autofill',
          tabUrls: [targetUrl],
          workerCount: 1,
          minimized: false,
          queueMode: isQueueEnqueue ? 'enqueue' : 'replace',
          socialAutofill: {
            boxId,
            boxLabel: box?.title || 'Internal Autofill',
            batchItemId,
            batchIndex: typeof params.batchIndex === 'number' ? params.batchIndex : undefined,
            batchTotal: typeof params.batchTotal === 'number' ? params.batchTotal : undefined,
            queueMode: isQueueEnqueue ? 'enqueue' : 'replace',
            keepOpenOnPublish,
            dispatchId,
            platform: plat,
            title: cleanTitle,
            description: params.description || '',
            hashtags: cleanHashtags,
            imageUrls: allImgs,
            batchSize,
            fillMode,
            autoPublish: Boolean(box?.extensionInternalAutoPublish),
            targetUrl,
            managedByCaller: true,
          },
        },
      })
    );
  } catch (_) {}

  if (isQueueEnqueue) {
    return true;
  }

  const bridge = (window as any).electronInsiteBridge;
  if (!bridge?.insiteTabsSocialAutofill) {
    return false;
  }

  const res = await bridge.insiteTabsSocialAutofill({
    profileKey,
    profileName,
    targetUrl,
    platform: plat,
    title: cleanTitle,
    description: params.description || '',
    hashtags: cleanHashtags,
    imageUrls: allImgs,
    batchSize,
    uploadMode: 'serial',
    boxId,
    boxLabel: box?.title || 'Internal Autofill',
    ...(params.formatId ? { canvasId: params.formatId } : {}),
    batchItemId,
    dispatchId,
    autoFill: fillMode === 'auto',
    autoPublish: Boolean(box?.extensionInternalAutoPublish),
    openOnly: fillMode !== 'auto',
    reuseCurrentTab: true,
  }).catch(() => null);

  return Boolean(res?.ok);
}

function applyListingCodeToGeneratedText(
  text: string,
  listingCode: string,
  useGeneratedCode: boolean = true
): string {
  if (!useGeneratedCode || !listingCode || !text) return text;
  let res = text;

  // 1. Replace leftover bracket placeholders
  const placeholderRegex =
    /\[(?:NEW\s+)?(?:RANDOM\s+)?CODE\]|\[(?:NEW\s+)?(?:GENERATED\s+)?CODE\]|\[(?:LISTING|PROPERTY)\s*CODE\]|\[(?:LISTING\s*ID|REF|CODE_FORMAT)\]|\{(?:NEW\s+)?(?:RANDOM\s+)?CODE\}|\{(?:LISTING|PROPERTY)\s*CODE\}|\<(?:NEW\s+)?(?:RANDOM\s+)?CODE\>|\[(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)\]|\{(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)\}|<(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)>/gi;
  res = res.replace(placeholderRegex, listingCode);

  // 2. If the AI generated "Property Code: XYZ" or "• Property Code: ABC", enforce the general code!
  const propertyCodeLineRegex = /((?:•\s*)?(?:Property\s*Code|Listing\s*Code|Unit\s*Code):\s*)([^\r\n]+)/gi;
  res = res.replace(propertyCodeLineRegex, (_, prefix) => {
    return `${prefix}${listingCode}`;
  });

  // 3. Leftover patterns like "Code: [N/A]"
  res = res.replace(/(?:Code|Listing\s*Code|Listing\s*ID|Ref):\s*\[?(?:N\/A|null|none|\.{3}|—|-)\]?/gi, `Code: ${listingCode}`);

  return res;
}

async function checkExistingHeroDownload(params: {
  nodeId?: string;
  groupName?: string;
  condoName?: string;
  listingCode?: string;
  signal?: AbortSignal;
}): Promise<{ url: string; fileName: string; condoName: string } | null> {
  try {
    const q = new URLSearchParams();
    if (params.nodeId) q.set('node_id', params.nodeId);
    if (params.groupName) q.set('group', params.groupName);
    if (params.condoName) q.set('condo', params.condoName);
    if (params.listingCode) q.set('listing_code', params.listingCode);
    const resp = await fetch(`http://127.0.0.1:9224/two-stage-status?${q.toString()}`, {
      signal: params.signal,
    });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    const st = data?.state;
    const file = String(st?.downloaded_file || '').trim();
    const imgUrl = String(st?.downloaded_image_url || st?.downloaded_data_url || '').trim();
    if (!file || !imgUrl) return null;
    const fLow = file.toLowerCase();
    if (!fLow.includes('hero')) return null;
    if (params.listingCode && !fLow.includes(params.listingCode.trim().toLowerCase())) {
      return null;
    }
    const gLow = String(params.groupName || '').toLowerCase();
    if ((gLow.includes('facebook') || gLow.includes('fb')) && !gLow.includes('tiktok')) {
      if (!fLow.includes('fb_hero') || fLow.includes('tiktok')) return null;
    } else if (gLow.includes('tiktok')) {
      if (!fLow.includes('tiktok')) return null;
      if (gLow.includes('bolt') && fLow.includes('dot_')) return null;
      if (gLow.includes('dot') && (fLow.includes('bolthaven') || fLow.includes('bolt_') || !fLow.includes('dot'))) return null;
    }
    return { url: imgUrl, fileName: file, condoName: String(st?.condo_name || params.condoName || '') };
  } catch {
    return null;
  }
}

async function filterMissingEnhanceImages<T extends { original_position: number }>(
  rawImgs: T[],
  propertyId?: string,
  listingCode?: string
): Promise<{ existingPhotosMap: Record<number, string>; missingImgs: T[] }> {
  const existingPhotosMap: Record<number, string> = {};
  const existingPositions = new Set<number>();
  try {
    const list = await fetchEnhancedDownloadedImages(propertyId, listingCode);
    if (Array.isArray(list) && list.length > 0) {
      for (const item of list) {
        const pos = Number(item?.position || 0);
        const itemUrl = String(item?.url || item?.backend_url || '').trim();
        if (pos > 0 && itemUrl) {
          existingPositions.add(pos);
          existingPhotosMap[pos - 1] = itemUrl;
        }
      }
    }
  } catch {}
  const missingImgs = rawImgs.filter((im) => !existingPositions.has(im.original_position));
  return { existingPhotosMap, missingImgs };
}

function getConnectedChildFormatBoxes(cfg: FacebookWorkflowConfig, aiBoxId: string): any[] {
  const conns = cfg.connections || [];
  return (cfg.aiBoxes || []).filter((b: any) => {
    if (!b || b.id === aiBoxId || b.enabled === false) return false;
    if (!isTextFormatAIBox(b)) return false;
    return conns.some(
      (c: any) => (c.fromNodeId === aiBoxId && c.toNodeId === b.id) || (c.toNodeId === aiBoxId && c.fromNodeId === b.id)
    );
  });
}

function resolveBoxPromptAndModel(
  box: any,
  cfg: FacebookWorkflowConfig,
  isTextFormat: boolean
): { aiProvider: string; aiModel: string; promptToUse: string; effectiveCustomPrompt: string } {
  const conns = cfg.connections || [];
  const overrideParentBox = findConnectedParentModelOverrideBox(box, cfg.aiBoxes, conns);
  const parentAiBox =
    overrideParentBox ||
    (isTextFormat
      ? (cfg.aiBoxes || []).find(
          (p: any) =>
            p &&
            p.id !== box.id &&
            !isTextFormatAIBox(p) &&
            (isTextAIBox(p, conns) || p.processType === 'text_ai') &&
            conns.some((c: any) => (c.fromNodeId === p.id && c.toNodeId === box.id) || (c.toNodeId === p.id && c.fromNodeId === box.id))
        )
      : undefined);

  const modelSourceBox = overrideParentBox || box;
  let aiProvider =
    modelSourceBox.provider ||
    (isRunwareTextModelId(modelSourceBox.model) ? 'runware_ai' : '') ||
    (modelSourceBox.model?.startsWith('gpt-') ? 'openai' : '') ||
    parentAiBox?.provider ||
    'google_ai';
  let aiModel =
    modelSourceBox.model ||
    parentAiBox?.model ||
    (aiProvider === 'openai' ? 'gpt-4o' : aiProvider === 'runware_ai' ? 'google-gemini-3-5-flash' : 'gemini-flash-lite-latest');

  const extMatch = findCustomAIModelById(aiModel, true);
  if (extMatch) {
    aiProvider = extMatch.group.engine;
  } else {
    if (isRunwareTextModelId(aiModel)) {
      aiProvider = 'runware_ai';
    }
    if (!isAIProviderActive(aiProvider)) {
      const activeFallback = getActiveDefaultCopywriterModel();
      aiProvider = activeFallback.provider;
      aiModel = activeFallback.model;
    }
  }

  let promptToUse = '';
  let effectiveCustomPrompt = '';

  if (box.templateId === 'custom') {
    promptToUse = (box.customPrompt || '').trim() || (box.templateText || '').trim();
  } else {
    const savedTemplates = loadAvailablePromptTemplates();
    const matchedTemplate =
      (box.templateId ? savedTemplates.find((p) => String(p.id) === String(box.templateId)) : undefined) ||
      (!box.templateText && box.title ? savedTemplates.find((p) => p.name === box.title) : undefined);
    const otherBoxMatch = box.templateId
      ? (cfg.aiBoxes || []).find((b: any) => b.id !== box.id && b.templateId === box.templateId && b.templateText)
      : undefined;
    promptToUse =
      (box.templateText || '').trim() ||
      (matchedTemplate?.templateText || '').trim() ||
      (otherBoxMatch?.templateText || '').trim();
    effectiveCustomPrompt = (box.customPrompt || '').trim();
  }

  if (!promptToUse && !effectiveCustomPrompt) {
    promptToUse = isTextFormat
      ? `Format this real estate listing according to the ${box.title || 'preset'} style. Maintain all property details, price, contact numbers, and formatting clean and attractive.`
      : 'Generate a high-converting Facebook real estate rental listing copy. Highlight investment yield, BTS access, floor, and rental price.';
  }

  return { aiProvider, aiModel, promptToUse, effectiveCustomPrompt };
}

// Smooth parallel AI request limiter + retry with backoff (prevents 429/rate-limit spikes when many AI boxes run in parallel)
const AI_MAX_CONCURRENT = 3;
let aiActiveCount = 0;
const aiWaitQueue: Array<() => void> = [];

const acquireAISlot = (signal?: AbortSignal): Promise<void> => {
  if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  if (aiActiveCount < AI_MAX_CONCURRENT) {
    aiActiveCount += 1;
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      const idx = aiWaitQueue.indexOf(grant);
      if (idx !== -1) aiWaitQueue.splice(idx, 1);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const grant = () => {
      signal?.removeEventListener('abort', onAbort);
      aiActiveCount += 1;
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    aiWaitQueue.push(grant);
  });
};

const releaseAISlot = () => {
  aiActiveCount = Math.max(0, aiActiveCount - 1);
  const next = aiWaitQueue.shift();
  if (next) {
    setTimeout(next, 120);
  }
};

const sleepWithAbort = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

let lastAIGenerationError = '';

async function requestAIGeneration(
  payload: Record<string, any>,
  signal?: AbortSignal,
  onSlotAcquired?: () => void
): Promise<string> {
  const initialProvider = String(payload.provider || 'google_ai').toLowerCase().trim();
  const resolvedModel = payload.model || (initialProvider === 'openai' ? 'gpt-4o' : 'gemini-flash-lite-latest');
  const creds = resolveExternalModelCredentials(resolvedModel, initialProvider);
  const provider = String(creds.provider || initialProvider).toLowerCase().trim();
  const cleanPayload: Record<string, any> = {
    ...payload,
    provider,
    model: resolvedModel,
    ...(creds.apiKey && !payload.api_key ? { api_key: creds.apiKey } : {}),
    ...(creds.baseUrl && !payload.base_url ? { base_url: creds.baseUrl } : {}),
  };
  lastAIGenerationError = '';

  const isSlowStreamingProvider =
    provider === 'openai' || provider === 'laozhang_ai' || provider === 'custom_openai';
  const requestTimeoutMs = isSlowStreamingProvider ? 95000 : 60000;
  const isFileProtocol = typeof window !== 'undefined' && window.location.protocol === 'file:';
  const endpoints = isSlowStreamingProvider
    ? isFileProtocol
      ? ['http://localhost:8085/api/facebook-import/generate-ai']
      : ['/api/facebook-import/generate-ai']
    : isFileProtocol
      ? ['http://localhost:9224/generate-ai', 'http://localhost:8085/api/facebook-import/generate-ai']
      : ['http://localhost:9224/generate-ai', '/api/facebook-import/generate-ai'];

  await acquireAISlot(signal);
  try {
    onSlotAcquired?.();
    const backoffDelays = [0, 800];
    for (let attempt = 0; attempt < backoffDelays.length; attempt++) {
      if (signal?.aborted) return '';
      if (backoffDelays[attempt] > 0) {
        await sleepWithAbort(backoffDelays[attempt], signal);
      }

      for (const ep of endpoints) {
        if (signal?.aborted) return '';
        try {
          const reqSignal =
            typeof (AbortSignal as any).any === 'function'
              ? (AbortSignal as any).any([...(signal ? [signal] : []), AbortSignal.timeout(requestTimeoutMs)])
              : (signal || AbortSignal.timeout(requestTimeoutMs));
          const resp = await fetch(ep, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(cleanPayload),
            signal: reqSignal,
          });
          const data = await resp.json().catch(() => null);
          if (resp.ok && data?.success && data.generated_content && typeof data.generated_content === 'string') {
            lastAIGenerationError = '';
            return data.generated_content.trim();
          }
          const errDetail = data?.error || data?.message;
          if (errDetail && typeof errDetail === 'string') {
            lastAIGenerationError = errDetail;
            if (/no credits|insufficient credits|minimum balance|quota exceeded|upstream_quota_exhausted|quota_exhausted|insufficient_quota|billing|invalid api key|context deadline exceeded|client\.timeout/i.test(errDetail)) {
              return '';
            }
          }
          // Backend responded (not unreachable) — avoid hitting duplicate fallback alias in the same attempt.
          break;
        } catch (err: any) {
          const isTimeout = err?.name === 'TimeoutError' || /timed? out/i.test(String(err?.message || ''));
          if (err?.name === 'AbortError' || signal?.aborted) return '';
          if (isTimeout) {
            lastAIGenerationError = `AI request timed out after ${Math.round(requestTimeoutMs / 1000)}s`;
            return '';
          }
        }
      }
    }
    return '';
  } finally {
    releaseAISlot();
  }
}

const getWorkflowRunStorageKey = (formatId?: string) => `ea_workflow_execution_data_${formatId || 'default'}`;

// In-memory cache preserves full run data (including large images) across route navigation
let cachedWorkflowRunMemory: Record<string, any> = {};

const collectHeroImagesSnapshot = (formatId?: string): Record<string, any> => {
  if (typeof localStorage === 'undefined') return {};
  const map: Record<string, any> = {};
  const heroPrefix = getScopedHeroPrefix(formatId);
  try {
    const last = readScopedLastHeroImage(formatId);
    if (last) map.__last__ = last;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(heroPrefix)) {
        const raw = localStorage.getItem(k);
        if (raw) map[k] = JSON.parse(raw);
      }
    }
  } catch {}
  return map;
};

const restoreHeroImagesSnapshot = (snapshot?: Record<string, any>, formatId?: string) => {
  if (typeof localStorage === 'undefined' || !snapshot || typeof snapshot !== 'object') return;
  let restoredAny = false;
  const scopedLastKey = getScopedLastHeroKey(formatId);
  const heroPrefix = getScopedHeroPrefix(formatId);
  try {
    for (const [k, v] of Object.entries(snapshot)) {
      if (!v || typeof v !== 'object' || !v.url) continue;
      if (k === '__last__') {
        if (!localStorage.getItem(scopedLastKey)) {
          localStorage.setItem(scopedLastKey, JSON.stringify(v));
          restoredAny = true;
        }
      } else if (k.startsWith(heroPrefix)) {
        if (!localStorage.getItem(k)) {
          localStorage.setItem(k, JSON.stringify(v));
          restoredAny = true;
        }
      } else if (k.startsWith('bolthaven_hero_image_') && !k.includes('fmt_')) {
        // Migrate legacy key without touching other canvases
        const legacyNodeId = k.slice('bolthaven_hero_image_'.length);
        const targetScopedKey = getScopedHeroImageKey(formatId, legacyNodeId);
        if (legacyNodeId && !localStorage.getItem(targetScopedKey)) {
          localStorage.setItem(targetScopedKey, JSON.stringify(v));
          restoredAny = true;
        }
      }
    }
    if (restoredAny) {
      dispatchScopedHeroUpdated(formatId, {});
    }
  } catch {}
};

const stripLargeDataUrlsFromRunData = (obj: any) => {
  const cleanMap = (m: Record<string, any> | undefined) => {
    if (!m || typeof m !== 'object') return {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(m)) {
      if (typeof v === 'string' && v.startsWith('data:') && v.length > 80000) continue;
      out[k] = v;
    }
    return out;
  };
  const cleanHeroMap = (hm: Record<string, any> | undefined) => {
    if (!hm || typeof hm !== 'object') return {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(hm)) {
      if (!v || typeof v !== 'object') continue;
      if (typeof v.url === 'string' && v.url.startsWith('data:') && v.url.length > 80000) continue;
      out[k] = v;
    }
    return out;
  };
  return {
    ...obj,
    extractedImages: Array.isArray(obj.extractedImages)
      ? obj.extractedImages.map((im: any) => ({
          ...im,
          dataUrl: typeof im?.dataUrl === 'string' && im.dataUrl.length > 80000 ? undefined : im?.dataUrl,
          url: typeof im?.url === 'string' && im.url.startsWith('data:') && im.url.length > 80000 ? '' : im?.url,
        }))
      : [],
    watermarkedPhotos: cleanMap(obj.watermarkedPhotos),
    enhancedPhotos: cleanMap(obj.enhancedPhotos),
    heroImagesMap: cleanHeroMap(obj.heroImagesMap),
    batchItems: Array.isArray(obj.batchItems)
      ? obj.batchItems.slice(0, 40).map((it: any) => ({
          ...it,
          extractedImages: Array.isArray(it?.extractedImages)
            ? it.extractedImages.map((im: any) => ({
                ...im,
                dataUrl: typeof im?.dataUrl === 'string' && im.dataUrl.length > 80000 ? undefined : im?.dataUrl,
                url: typeof im?.url === 'string' && im.url.startsWith('data:') && im.url.length > 80000 ? '' : im?.url,
              }))
            : [],
          watermarkedPhotos: cleanMap(it?.watermarkedPhotos),
          enhancedPhotos: cleanMap(it?.enhancedPhotos),
        }))
      : [],
  };
};

const getSavedWorkflowRunData = (formatId?: string) => {
  if (typeof window === 'undefined') return null;
  const targetId = formatId || resolveCurrentFormatId();
  if (!targetId) return null;
  if (cachedWorkflowRunMemory[targetId]) return cachedWorkflowRunMemory[targetId];
  try {
    const raw = localStorage.getItem(getWorkflowRunStorageKey(targetId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return null;
};

const resolveCurrentFormatId = () => {
  try {
    const sp = new URLSearchParams(window.location.search);
    return sp.get('id') || sp.get('format') || getActiveWorkflowFormatId() || 'default';
  } catch {
    return 'default';
  }
};

interface WorkflowCanvasSessionProps {
  format: WorkflowFormat;
  isVisible: boolean;
  isMobileView: boolean;
  isFormatActive: boolean;
  isDark: boolean;
  otherRunningCount: number;
  runningCountBadge: number;
  runShortcutLabel: string;
  clearShortcutLabel: string;
  resetLayoutShortcutLabel: string;
  backShortcutLabel: string;
  canvasListShortcutLabel: string;
  runModalRequestId: number;
  stopRequestId: number;
  onUpdateFormatConfig: (formatId: string, newConfig: FacebookWorkflowConfig, nameOverride?: string) => void;
  onSaveFormat: (format: WorkflowFormat, name: string, desc: string) => void;
  onActivateFormat: (formatId: string, name: string, desc: string) => void;
  onStatusChange: (status: CanvasSessionStatus) => void;
  onBackToList: () => void;
  onToggleListDrawer: () => void;
  onOpenExportBundle: (format: WorkflowFormat, currentName: string) => void;
  onOpenImportBundle: (format: WorkflowFormat) => void;
  onUseInFacebookImport: (formatId: string) => void;
}

const WorkflowCanvasSession: React.FC<WorkflowCanvasSessionProps> = ({
  format,
  isVisible,
  isMobileView,
  isFormatActive,
  isDark,
  otherRunningCount,
  runningCountBadge,
  runShortcutLabel,
  clearShortcutLabel,
  resetLayoutShortcutLabel,
  backShortcutLabel,
  canvasListShortcutLabel,
  runModalRequestId,
  stopRequestId,
  onUpdateFormatConfig,
  onSaveFormat,
  onActivateFormat,
  onStatusChange,
  onBackToList,
  onToggleListDrawer,
  onOpenExportBundle,
  onOpenImportBundle,
  onUseInFacebookImport,
}) => {
  const canvasRef = useRef<FacebookWorkflowCanvasRef>(null);
  const editingFormat = format;
  const editingFormatRef = useRef<WorkflowFormat>(format);
  editingFormatRef.current = format;
  const isVisibleRef = useRef<boolean>(isVisible);
  isVisibleRef.current = isVisible;
  const otherRunningCountRef = useRef<number>(otherRunningCount);
  otherRunningCountRef.current = otherRunningCount;

  const [modalFormatName, setModalFormatName] = useState<string>(() => format.name || '');
  const [modalFormatDesc, setModalFormatDesc] = useState<string>(() => format.description || '');
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    setModalFormatName(format.name || '');
    setModalFormatDesc(format.description || '');
  }, [format.id, format.name, format.description]);

  // Auto Save state (default: true)
  const [autoSave, setAutoSave] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('ea_workflow_auto_save');
      return stored !== null ? stored === 'true' : true;
    } catch {
      return true;
    }
  });

  const handleToggleAutoSave = (enabled: boolean) => {
    setAutoSave(enabled);
    try {
      localStorage.setItem('ea_workflow_auto_save', String(enabled));
    } catch {}
  };

  const [isGeneralSettingsOpen, setIsGeneralSettingsOpen] = useState(false);
  const [isMobileFabOpen, setIsMobileFabOpen] = useState(false);
  const mobileFabRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isMobileFabOpen) return;
    const handleOutside = (e: Event) => {
      if (mobileFabRef.current && !mobileFabRef.current.contains(e.target as Node)) {
        setIsMobileFabOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isMobileFabOpen]);

  useEffect(() => {
    if (!isVisible) setIsMobileFabOpen(false);
  }, [isVisible]);
  const [showManualImagesOrderModal, setShowManualImagesOrderModal] = useState(false);
  const [undoStack, setUndoStack] = useState<FacebookWorkflowConfig[]>([]);
  const [isRunModalOpen, setIsRunModalOpen] = useState(false);
  const [runLinkMode, setRunLinkMode] = useState<'single' | 'batch'>('single');
  const [batchUrlsInput, setBatchUrlsInput] = useState<string>('');
  const [batchItems, setBatchItems] = useState<BatchLinkItem[]>(() => {
    const saved = getSavedWorkflowRunData(format.id);
    if (Array.isArray(saved?.batchItems)) {
      return saved.batchItems.map((it: BatchLinkItem) =>
        it.status === 'running' ? { ...it, status: 'failed' as const, error: it.error || 'Interrupted' } : it
      );
    }
    return [];
  });
  const batchItemsRef = useRef<BatchLinkItem[]>(batchItems);
  batchItemsRef.current = batchItems;
  const [activeBatchItemId, setActiveBatchItemId] = useState<string | null>(() => {
    const saved = getSavedWorkflowRunData(format.id);
    if (Array.isArray(saved?.batchItems) && saved.batchItems.length > 0) {
      if (saved.activeBatchItemId && saved.batchItems.some((it: BatchLinkItem) => it.id === saved.activeBatchItemId)) {
        return saved.activeBatchItemId;
      }
      return saved.batchItems[0]?.id || null;
    }
    return null;
  });
  const activeBatchItemIdRef = useRef<string | null>(null);
  activeBatchItemIdRef.current = activeBatchItemId;
  const [manualDraftText, setManualDraftText] = useState('');
  const manualDraftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isRunModalOpen) return;
    const handleRunModalOrderKey = (e: KeyboardEvent) => {
      if (isEditableEventTarget(e)) return;
      const orderItem = loadCanvasShortcuts().find((s) => s.id === 'open_image_order');
      if (!matchesShortcutEvent(e, orderItem || 'j')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (
        editingFormat?.config?.trigger?.sourceMode === 'manual' &&
        (editingFormat?.config?.trigger?.manualImages?.length || 0) > 1
      ) {
        setShowManualImagesOrderModal((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleRunModalOrderKey, true);
    return () => window.removeEventListener('keydown', handleRunModalOrderKey, true);
  }, [
    isRunModalOpen,
    editingFormat?.config?.trigger?.sourceMode,
    editingFormat?.config?.trigger?.manualImages?.length,
  ]);

  useEffect(() => {
    if (isRunModalOpen) {
      setManualDraftText(editingFormat?.config?.trigger?.manualContent || '');
    }
    return () => {
      if (manualDraftTimerRef.current) {
        clearTimeout(manualDraftTimerRef.current);
        manualDraftTimerRef.current = null;
      }
    };
  }, [isRunModalOpen]);

  const flushManualDraftText = (textVal: string) => {
    if (manualDraftTimerRef.current) {
      clearTimeout(manualDraftTimerRef.current);
      manualDraftTimerRef.current = null;
    }
    if (!editingFormat?.config) return;
    if ((editingFormat.config.trigger?.manualContent || '') === textVal) return;
    handleCanvasConfigChange({
      ...editingFormat.config,
      trigger: {
        ...editingFormat.config.trigger,
        manualContent: textVal,
      },
    });
  };

  const [runFacebookUrl, setRunFacebookUrl] = useState<string>(() => {
    const saved = getSavedWorkflowRunData(format.id);
    return saved?.runFacebookUrl || '';
  });

  const [executionState, setExecutionState] = useState<WorkflowExecutionState | undefined>(() => {
    const saved = getSavedWorkflowRunData(format.id);
    if (saved?.executionState) {
      return {
        ...saved.executionState,
        isRunning: false,
        activeNodeIds: [],
      };
    }
    return undefined;
  });
  const [extractedContent, setExtractedContent] = useState<string>(() => {
    const saved = getSavedWorkflowRunData(format.id);
    return saved?.extractedContent || '';
  });
  const [extractedImages, setExtractedImages] = useState<
    Array<{
      index: number;
      facebook_photo_id?: string;
      source_url: string;
      stored_url?: string;
      filename?: string;
      width?: number;
      height?: number;
      status?: string;
    }>
  >(() => {
    const saved = getSavedWorkflowRunData(format.id);
    if (Array.isArray(saved?.extractedImages) && saved.extractedImages.length > 0) {
      return saved.extractedImages;
    }
    return [];
  });
  const [removedExtractedImages, setRemovedExtractedImages] = useState<RemovedGetImageEntry[]>(() => {
    const saved = getSavedWorkflowRunData(format.id);
    return Array.isArray((saved as any)?.removedExtractedImages) ? (saved as any).removedExtractedImages : [];
  });
  const [watermarkedPhotos, setWatermarkedPhotos] = useState<Record<number, string>>(() => {
    const saved = getSavedWorkflowRunData(format.id);
    return saved?.watermarkedPhotos || {};
  });
  const [enhancedPhotos, setEnhancedPhotos] = useState<Record<number, string>>(() => {
    const saved = getSavedWorkflowRunData(format.id);
    return saved?.enhancedPhotos || {};
  });
  const [lineLastResults, setLineLastResults] = useState<Record<string, LinePushResult>>({});
  const [heroPersistTick, setHeroPersistTick] = useState<number>(0);
  useEffect(() => {
    const bumpHero = (e: Event) => {
      if (!matchesFormatEvent(e, format.id)) return;
      setHeroPersistTick((t) => t + 1);
    };
    window.addEventListener('ea_hero_image_updated', bumpHero);
    window.addEventListener('bolthaven_hero_image_updated', bumpHero);
    return () => {
      window.removeEventListener('ea_hero_image_updated', bumpHero);
      window.removeEventListener('bolthaven_hero_image_updated', bumpHero);
    };
  }, [format.id]);
  const [aiGeneratedOutputs, setAiGeneratedOutputs] = useState<Record<string, string>>(() => {
    const saved = getSavedWorkflowRunData(format.id);
    return saved?.aiGeneratedOutputs || {};
  });
  const [aiGeneratedCopy, setAiGeneratedCopy] = useState<string>(() => {
    const saved = getSavedWorkflowRunData(format.id);
    return saved?.aiGeneratedCopy || '';
  });
  const [projectName, setProjectName] = useState<string>(() => {
    const saved = getSavedWorkflowRunData(format.id);
    if (saved?.projectName) return saved.projectName;
    if (saved?.propertyData?.project_name) return saved.propertyData.project_name;
    return '';
  });
  const [propertyData, setPropertyData] = useState<any>(() => {
    const saved = getSavedWorkflowRunData(format.id);
    return saved?.propertyData || null;
  });
  const [isRunningWorkflow, setIsRunningWorkflow] = useState<boolean>(false);
  const [showClearConfirmModal, setShowClearConfirmModal] = useState<boolean>(false);
  const [clearConfirmChecked, setClearConfirmChecked] = useState<boolean>(false);
  useEffect(() => {
    setClearConfirmChecked(false);
  }, [showClearConfirmModal]);

  const closeTopSessionModalRef = useRef<() => boolean>(() => false);
  const closeBottomSessionPanelRef = useRef<() => boolean>(() => false);
  closeTopSessionModalRef.current = () => {
    if (showClearConfirmModal) {
      setShowClearConfirmModal(false);
      return true;
    }
    if (showManualImagesOrderModal) {
      setShowManualImagesOrderModal(false);
      return true;
    }
    if (isRunModalOpen) {
      setIsRunModalOpen(false);
      return true;
    }
    return false;
  };
  closeBottomSessionPanelRef.current = () => {
    if (isGeneralSettingsOpen) {
      setIsGeneralSettingsOpen(false);
      return true;
    }
    return false;
  };

  useEffect(() => {
    const handleClosePanels = () => {
      if (!isVisibleRef.current && !isRunModalOpen) return;
      if (closeTopSessionModalRef.current()) return;
      closeBottomSessionPanelRef.current();
    };
    const handleGlobalCloseCapture = (e: KeyboardEvent) => {
      if ((!isVisibleRef.current && !isRunModalOpen) || isEditableEventTarget(e)) return;
      const shortcutsList = loadCanvasShortcuts();
      const closeAllItem = shortcutsList.find((s) => s.id === 'close_all_panels');
      if (matchesShortcutEvent(e, closeAllItem || 'mod+shift+x')) {
        if (closeTopSessionModalRef.current()) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }
    };
    const handleGlobalCloseKeyDown = (e: KeyboardEvent) => {
      if ((!isVisibleRef.current && !isRunModalOpen) || isEditableEventTarget(e)) return;
      const shortcutsList = loadCanvasShortcuts();
      const closeAllItem = shortcutsList.find((s) => s.id === 'close_all_panels');
      if (matchesShortcutEvent(e, closeAllItem || 'mod+shift+x')) {
        if (closeBottomSessionPanelRef.current()) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }
    };
    window.addEventListener('ea_close_active_panels', handleClosePanels);
    window.addEventListener('keydown', handleGlobalCloseCapture, true);
    window.addEventListener('keydown', handleGlobalCloseKeyDown);
    return () => {
      window.removeEventListener('ea_close_active_panels', handleClosePanels);
      window.removeEventListener('keydown', handleGlobalCloseCapture, true);
      window.removeEventListener('keydown', handleGlobalCloseKeyDown);
    };
  }, [isRunModalOpen]);

  const isCancelledRef = useRef<boolean>(false);
  const runIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const isRunStopped = (myRunId?: number) => {
    if (isCancelledRef.current) return true;
    if (myRunId !== undefined && runIdRef.current !== myRunId) return true;
    if (abortControllerRef.current?.signal.aborted) return true;
    return false;
  };

  const cancellableDelay = (ms: number, myRunId?: number) =>
    new Promise<void>((resolve) => {
      if (isRunStopped(myRunId)) {
        resolve();
        return;
      }
      const sig = abortControllerRef.current?.signal;
      const timer = setTimeout(() => {
        resolve();
      }, ms);
      if (sig) {
        sig.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      }
    });

  const safeSetExecutionState = (
    myRunId: number,
    updater:
      | WorkflowExecutionState
      | undefined
      | ((prev: WorkflowExecutionState | undefined) => WorkflowExecutionState | undefined)
  ) => {
    if (isRunStopped(myRunId)) return;
    setExecutionState((prev) => {
      if (isRunStopped(myRunId)) return undefined;
      return typeof updater === 'function' ? updater(prev) : updater;
    });
  };

  const workflowContextRef = useRef<{
    rawCaption: string;
    imageList: any[];
    propData: any;
    projName: string;
    localWatermarkedMap: Record<number, string>;
    generatedOutputsMap: Record<string, string>;
    primaryCopy: string;
    targetUrl: string;
    listingCode: string;
  }>({
    rawCaption: extractedContent || '',
    imageList: extractedImages || [],
    propData: propertyData || null,
    projName: projectName || '',
    localWatermarkedMap: watermarkedPhotos || {},
    generatedOutputsMap: aiGeneratedOutputs || {},
    primaryCopy: aiGeneratedCopy || '',
    targetUrl: runFacebookUrl || '',
    listingCode: executionState?.listingCode || '',
  });

  const updateBatchItemById = (
    itemId: string,
    updater: (prev: BatchLinkItem) => BatchLinkItem
  ) => {
    const nextList = batchItemsRef.current.map((it) => (it.id === itemId ? updater(it) : it));
    batchItemsRef.current = nextList;
    setBatchItems(nextList);
  };

  const loadBatchItemIntoCanvas = (item: BatchLinkItem) => {
    setRunFacebookUrl(item.url || '');
    setExtractedContent(item.rawCaption || '');
    setExtractedImages(Array.isArray(item.extractedImages) ? item.extractedImages : []);
    setRemovedExtractedImages(Array.isArray(item.removedExtractedImages) ? item.removedExtractedImages : []);
    setPropertyData(item.propertyData || null);
    setProjectName(item.projectName || '');
    setAiGeneratedOutputs(item.aiGeneratedOutputs || {});
    setAiGeneratedCopy(item.aiGeneratedCopy || '');
    setWatermarkedPhotos(item.watermarkedPhotos || {});
    setEnhancedPhotos(item.enhancedPhotos || {});
    setLineLastResults(item.lineLastResults || {});
    setExecutionState(item.executionState || undefined);
    if (workflowContextRef.current) {
      workflowContextRef.current.rawCaption = item.rawCaption || '';
      workflowContextRef.current.imageList = Array.isArray(item.extractedImages) ? item.extractedImages : [];
      workflowContextRef.current.propData = item.propertyData || null;
      workflowContextRef.current.projName = item.projectName || '';
      workflowContextRef.current.generatedOutputsMap = { ...(item.aiGeneratedOutputs || {}) };
      workflowContextRef.current.localWatermarkedMap = { ...(item.watermarkedPhotos || {}) };
      workflowContextRef.current.primaryCopy = item.aiGeneratedCopy || '';
      workflowContextRef.current.targetUrl = item.url || '';
      workflowContextRef.current.listingCode = item.listingCode || '';
    }
  };

  const handleSelectBatchItem = (itemId: string) => {
    const prevId = activeBatchItemIdRef.current;
    if (prevId && prevId !== itemId) {
      updateBatchItemById(prevId, (prev) => ({
        ...prev,
        rawCaption: extractedContent,
        extractedImages,
        removedExtractedImages,
        propertyData,
        projectName,
        aiGeneratedOutputs,
        aiGeneratedCopy,
        watermarkedPhotos,
        enhancedPhotos,
        lineLastResults,
        executionState,
        updatedAt: Date.now(),
      }));
    }
    const target = batchItemsRef.current.find((it) => it.id === itemId);
    if (!target) return;
    activeBatchItemIdRef.current = itemId;
    setActiveBatchItemId(itemId);
    loadBatchItemIntoCanvas(target);
  };

  // Listen for Internal (Insite) Browser publish tracking events matching Chrome Extension batch status
  useEffect(() => {
    const bridge = (window as any).electronInsiteBridge;
    if (!bridge?.onInsiteTabsProgress) return;
    const unsub = bridge.onInsiteTabsProgress((p: any) => {
      if (p?.kind !== 'social_autofill' || p?.step !== 'published') return;
      const doneItemId = String(p?.batchItemId || '');
      const doneDispId = String(p?.dispatchId || '');
      if (!doneItemId && !doneDispId) return;
      let changed = false;
      const nextList = batchItemsRef.current.map((item) => {
        if (item.extensionStatus === 'done') return item;
        const match =
          (doneItemId && item.id === doneItemId) ||
          (doneDispId && item.extensionDispatchIds.includes(doneDispId));
        if (!match) return item;
        changed = true;
        return { ...item, extensionStatus: 'done' as const, updatedAt: Date.now() };
      });
      if (changed) {
        batchItemsRef.current = nextList;
        setBatchItems(nextList);
      }
    });
    const onInsiteActiveItem = (e: any) => {
      const nextItemId = String(e?.detail?.batchItemId || '');
      if (!nextItemId || activeBatchItemIdRef.current === nextItemId) return;
      const target = batchItemsRef.current.find((it) => it.id === nextItemId);
      if (!target) return;
      activeBatchItemIdRef.current = nextItemId;
      setActiveBatchItemId(nextItemId);
      loadBatchItemIntoCanvas(target);
    };
    window.addEventListener('bave_insite_active_item', onInsiteActiveItem);
    return () => {
      unsub?.();
      window.removeEventListener('bave_insite_active_item', onInsiteActiveItem);
    };
  }, []);

  // Poll Mac Companion for Extension publish completion ('done') while queued batch items exist
  useEffect(() => {
    if ((!isVisible && !isRunningWorkflow) || batchItems.length === 0) return;
    const hasQueued = batchItems.some(
      (it) => it.extensionStatus === 'queued' && it.extensionDispatchIds.length > 0
    );
    if (!hasQueued) return;

    let cancelled = false;
    const checkCompanionStatus = async () => {
      try {
        const res = await fetch('http://127.0.0.1:9224/dispatch-post?all=1&include_done=1');
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const remoteItems: any[] = Array.isArray(data?.items) ? data.items : [];
        if (remoteItems.length === 0 || cancelled) return;

        const statusById = new Map<string, string>();
        const doneBatchItemIds = new Set<string>();
        remoteItems.forEach((ri) => {
          const st = String(ri?.status || 'ready');
          if (ri?.id) statusById.set(String(ri.id), st);
          if (ri?.batchItemId && st === 'done') doneBatchItemIds.add(String(ri.batchItemId));
        });

        let changed = false;
        const nextList = batchItemsRef.current.map((item) => {
          if (item.extensionStatus === 'done') return item;
          const anyDone =
            doneBatchItemIds.has(item.id) ||
            item.extensionDispatchIds.some((dId) => statusById.get(dId) === 'done');
          if (!anyDone) return item;
          changed = true;
          return { ...item, extensionStatus: 'done' as const, updatedAt: Date.now() };
        });

        if (changed && !cancelled) {
          const prevActiveId = activeBatchItemIdRef.current;
          const prevActiveJustFinished =
            prevActiveId &&
            nextList.some((it) => it.id === prevActiveId && it.extensionStatus === 'done');
          batchItemsRef.current = nextList;
          setBatchItems(nextList);

          if (prevActiveJustFinished) {
            const nextPending =
              nextList.find((it) => it.extensionStatus !== 'done' && it.status === 'completed') ||
              nextList.find((it) => it.extensionStatus !== 'done');
            if (nextPending && nextPending.id !== prevActiveId) {
              activeBatchItemIdRef.current = nextPending.id;
              setActiveBatchItemId(nextPending.id);
              loadBatchItemIntoCanvas(nextPending);
            }
          }
        }
      } catch {
        // Companion might not be running; ignore quietly
      }
    };

    checkCompanionStatus();
    const timer = setInterval(checkCompanionStatus, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isVisible, isRunningWorkflow, batchItems]);

  const isStoppingWorkflowRef = useRef(false);

  // Stop THIS canvas workflow execution without disrupting other running canvases
  const handleStopWorkflow = (options?: { skipAutomationStop?: boolean }) => {
    if (isStoppingWorkflowRef.current) return;
    isStoppingWorkflowRef.current = true;
    try {
      runIdRef.current += 1;
      isCancelledRef.current = true;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      setIsRunningWorkflow(false);
      setExecutionState((prev) =>
        prev
          ? { ...prev, isRunning: false, activeNodeIds: [], currentStepMessage: '⏹ Workflow stopped' }
          : undefined
      );

      // Targeted Electron Insite Browser tab stop for THIS workflow's nodes
      try {
        const bridge = (window as any).electronInsiteBridge;
        if (bridge?.insiteFbExtractStop && otherRunningCountRef.current === 0) {
          bridge.insiteFbExtractStop().catch?.(() => {});
        }
        if (bridge?.insiteTabsStop) {
          if (otherRunningCountRef.current === 0) {
            bridge.insiteTabsStop({ canvasId: editingFormatRef.current?.id || format.id }).catch?.(() => {});
          } else {
            const insiteBoxes = (editingFormatRef.current?.config?.aiBoxes || []).filter(
              (b: any) =>
                isInsiteExternalBrowserMainBox(b) ||
                isInsiteProfileBox(b) ||
                isInsiteTabGroupBox(b) ||
                b.type === 'social_post' ||
                b.type === 'marketplace'
            );
            insiteBoxes.forEach((b: any) => {
              bridge.insiteTabsStop({ nodeId: b.id, canvasId: editingFormatRef.current?.id || format.id }).catch?.(() => {});
            });
          }
        }
      } catch {}

      if (!options?.skipAutomationStop && otherRunningCountRef.current === 0) {
        stopAutomation().catch((e) => console.warn('Failed to stop automation:', e));
      }
    } finally {
      setTimeout(() => {
        isStoppingWorkflowRef.current = false;
      }, 50);
    }
  };

  // Report live execution status to Coordinator so Left List Drawer & Cards always stay live
  useEffect(() => {
    const enabledNodesCount =
      (format.config?.trigger?.enabled ? 1 : 0) +
      (format.config?.getContent?.enabled ? 1 : 0) +
      (format.config?.getImages?.enabled ? 1 : 0) +
      (format.config?.aiBoxes || []).filter((b: any) => b?.enabled !== false).length;

    onStatusChange({
      formatId: format.id,
      isRunning: isRunningWorkflow,
      hasError: Boolean(executionState?.hasError),
      completedCount: executionState?.completedNodeIds?.length || 0,
      failedCount: executionState?.failedNodeIds?.length || 0,
      totalCount: enabledNodesCount,
      currentStepMessage:
        executionState?.currentStepMessage ||
        (isRunningWorkflow ? 'Running workflow...' : undefined),
      updatedAt: Date.now(),
    });
  }, [
    format.id,
    format.config,
    isRunningWorkflow,
    executionState?.hasError,
    executionState?.completedNodeIds?.length,
    executionState?.failedNodeIds?.length,
    executionState?.currentStepMessage,
  ]);

  // Trigger Run Modal when requested from Left List Drawer
  const lastRunReqRef = useRef<number>(runModalRequestId);
  useEffect(() => {
    if (runModalRequestId > 0 && runModalRequestId !== lastRunReqRef.current) {
      lastRunReqRef.current = runModalRequestId;
      setIsRunModalOpen(true);
    }
  }, [runModalRequestId]);

  // Trigger Stop when requested from Left List Drawer or Parent Leave Confirm
  const lastStopReqRef = useRef<number>(stopRequestId);
  useEffect(() => {
    if (stopRequestId > 0 && stopRequestId !== lastStopReqRef.current) {
      lastStopReqRef.current = stopRequestId;
      handleStopWorkflow();
    }
  }, [stopRequestId]);

  // Stop active workflow / step runs whenever node-level Stop dispatches ea_workflow_stop_all for this workflow
  useEffect(() => {
    const onStopAllEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ formatId?: string }>)?.detail;
      if (detail?.formatId) {
        if (detail.formatId !== format.id) return;
      } else if (!isVisibleRef.current) {
        return;
      }
      handleStopWorkflow({ skipAutomationStop: true });
    };
    window.addEventListener('ea_workflow_stop_all', onStopAllEvent);
    return () => window.removeEventListener('ea_workflow_stop_all', onStopAllEvent);
  }, [format.id]);

  const [idbHydratedFormatId, setIdbHydratedFormatId] = useState<string | null>(() =>
    cachedWorkflowRunMemory[format.id] ? format.id : null
  );

  // Restore full un-compacted run state & batch items from IndexedDB once on session mount
  useEffect(() => {
    let cancelled = false;
    const targetId = format.id;
    loadWorkflowRunFromIndexedDB(targetId).then((idbRun) => {
      if (cancelled) return;
      if (!idbRun) {
        setIdbHydratedFormatId(targetId);
        return;
      }
      cachedWorkflowRunMemory[targetId] = { ...(cachedWorkflowRunMemory[targetId] || {}), ...idbRun };
      if (idbRun.executionState) {
        setExecutionState((prev) => prev || { ...idbRun.executionState, isRunning: false, activeNodeIds: [] });
      }
      if (typeof idbRun.runFacebookUrl === 'string' && idbRun.runFacebookUrl) {
        setRunFacebookUrl((prev) => prev || idbRun.runFacebookUrl);
      }
      if (typeof idbRun.extractedContent === 'string' && idbRun.extractedContent) {
        setExtractedContent((prev) => prev || idbRun.extractedContent);
        if (workflowContextRef.current && !workflowContextRef.current.rawCaption) {
          workflowContextRef.current.rawCaption = idbRun.extractedContent;
        }
      }
      if (typeof idbRun.aiGeneratedCopy === 'string' && idbRun.aiGeneratedCopy) {
        setAiGeneratedCopy((prev) => prev || idbRun.aiGeneratedCopy);
      }
      if (typeof idbRun.projectName === 'string' && idbRun.projectName) {
        setProjectName((prev) => prev || idbRun.projectName);
      }
      if (idbRun.propertyData) {
        setPropertyData((prev: any) => prev || idbRun.propertyData);
      }
      if (Array.isArray(idbRun.extractedImages) && idbRun.extractedImages.length > 0) {
        setExtractedImages((prev) => {
          if (!prev || prev.length === 0) return idbRun.extractedImages;
          const prevMissingData = prev.some((p: any) => !p?.url && !p?.dataUrl && !p?.stored_url);
          const idbHasMoreData = idbRun.extractedImages.some((p: any) => Boolean(p?.dataUrl || p?.url));
          if (prevMissingData && idbHasMoreData) return idbRun.extractedImages;
          return idbRun.extractedImages.length > prev.length ? idbRun.extractedImages : prev;
        });
        if (workflowContextRef.current && workflowContextRef.current.imageList.length === 0) {
          workflowContextRef.current.imageList = idbRun.extractedImages;
        }
      }
      if (Array.isArray((idbRun as any).removedExtractedImages) && (idbRun as any).removedExtractedImages.length > 0) {
        setRemovedExtractedImages((prev) => (prev.length > 0 ? prev : (idbRun as any).removedExtractedImages));
      }
      if (idbRun.watermarkedPhotos && Object.keys(idbRun.watermarkedPhotos).length > 0) {
        setWatermarkedPhotos((prev) => ({ ...idbRun.watermarkedPhotos, ...prev }));
      }
      if (idbRun.enhancedPhotos && Object.keys(idbRun.enhancedPhotos).length > 0) {
        setEnhancedPhotos((prev) => ({ ...idbRun.enhancedPhotos, ...prev }));
      }
      if (idbRun.aiGeneratedOutputs && Object.keys(idbRun.aiGeneratedOutputs).length > 0) {
        setAiGeneratedOutputs((prev) => ({ ...idbRun.aiGeneratedOutputs, ...prev }));
      }
      if (idbRun.heroImagesMap) {
        restoreHeroImagesSnapshot(idbRun.heroImagesMap, targetId);
      }
      setIdbHydratedFormatId(targetId);
    }).catch(() => {
      if (!cancelled) setIdbHydratedFormatId(targetId);
    });
    loadBatchStateFromIndexedDB(targetId).then((idbData) => {
      if (cancelled || !idbData || !Array.isArray(idbData.items) || idbData.items.length === 0) return;
      const normalized = idbData.items.map((it: BatchLinkItem) =>
        it.status === 'running' ? { ...it, status: 'failed' as const, error: it.error || 'Interrupted' } : it
      );
      batchItemsRef.current = normalized;
      setBatchItems(normalized);
      const targetActive =
        idbData.activeItemId && normalized.some((it) => it.id === idbData.activeItemId)
          ? idbData.activeItemId
          : normalized[0]?.id || null;
      activeBatchItemIdRef.current = targetActive;
      setActiveBatchItemId(targetActive);
    });
    return () => {
      cancelled = true;
    };
  }, [format.id]);

  // Persist batchItems to IndexedDB whenever they update
  useEffect(() => {
    if (!format.id || batchItems.length === 0) return;
    saveBatchStateToIndexedDB(format.id, batchItems, activeBatchItemId);
  }, [format.id, batchItems, activeBatchItemId]);

  const runPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRunPersistRef = useRef<{ formatId: string; toSave: any; writeSession: boolean; sessionPayload?: any } | null>(null);
  const lastRunLocalCacheRef = useRef<string>('');
  const lastSessionLocalCacheRef = useRef<string>('');

  const flushRunPersistenceNow = () => {
    if (runPersistTimerRef.current) {
      clearTimeout(runPersistTimerRef.current);
      runPersistTimerRef.current = null;
    }
    const pending = pendingRunPersistRef.current;
    pendingRunPersistRef.current = null;
    if (!pending) return;

    const { formatId: targetFormatId, toSave, writeSession, sessionPayload } = pending;
    try {
      saveWorkflowRunToIndexedDB(targetFormatId, toSave);
      // Always strip large base64/data URLs before writing to Chromium localStorage so LevelDB Chrome_IOThread never saturates;
      // full data remains safely in IndexedDB + cachedWorkflowRunMemory.
      const compactStr = JSON.stringify(stripLargeDataUrlsFromRunData(toSave));
      if (compactStr !== lastRunLocalCacheRef.current) {
        lastRunLocalCacheRef.current = compactStr;
        localStorage.setItem(getWorkflowRunStorageKey(targetFormatId), compactStr);
      }
    } catch { }

    if (writeSession && sessionPayload) {
      try {
        const scopedSessionKey = getScopedFbSessionKey(targetFormatId);
        const existingRaw = localStorage.getItem(scopedSessionKey);
        const parsed = existingRaw ? JSON.parse(existingRaw) : {};
        const compactSessionImgs = (
          sessionPayload.extractedImages.length > 0 ? sessionPayload.extractedImages : parsed.images || []
        ).map((im: any) => ({
          ...im,
          dataUrl: typeof im?.dataUrl === 'string' && im.dataUrl.length > 80000 ? undefined : im?.dataUrl,
          url: typeof im?.url === 'string' && im.url.startsWith('data:') && im.url.length > 80000 ? '' : im?.url,
        }));
        const nextSessionStr = JSON.stringify({
          ...parsed,
          url: sessionPayload.runFacebookUrl || parsed.url || '',
          caption: sessionPayload.extractedContent || parsed.caption || '',
          images: compactSessionImgs,
          aiGeneratedOutputs:
            Object.keys(sessionPayload.aiGeneratedOutputs).length > 0
              ? sessionPayload.aiGeneratedOutputs
              : parsed.aiGeneratedOutputs || {},
          aiGeneratedCopy: sessionPayload.aiGeneratedCopy || parsed.aiGeneratedCopy || '',
          propertyData: sessionPayload.propertyData || parsed.propertyData || { project_name: sessionPayload.projectName },
        });
        if (nextSessionStr !== lastSessionLocalCacheRef.current) {
          lastSessionLocalCacheRef.current = nextSessionStr;
          localStorage.setItem(scopedSessionKey, nextSessionStr);
        }
      } catch { }
    }
  };

  useEffect(() => {
    return () => {
      flushRunPersistenceNow();
    };
  }, []);

  // Automatically persist workflow run data for THIS canvas formatId (debounced + stripped for localStorage safety)
  useEffect(() => {
    const targetFormatId = format.id;
    if (!targetFormatId) return;
    // Wait until IndexedDB restore settles before overwriting IDB with localStorage fallback
    if (idbHydratedFormatId !== targetFormatId && !executionState?.isRunning) return;

    const heroSnapshot = collectHeroImagesSnapshot(targetFormatId);
    const hasData =
      Boolean(executionState && (executionState.completedNodeIds?.length || 0) > 0) ||
      extractedImages.length > 0 ||
      Boolean(extractedContent && extractedContent.trim().length > 0) ||
      Object.keys(aiGeneratedOutputs).length > 0 ||
      Object.keys(watermarkedPhotos).length > 0 ||
      Object.keys(enhancedPhotos).length > 0 ||
      Object.keys(heroSnapshot).length > 0 ||
      Boolean(runFacebookUrl && runFacebookUrl.trim().length > 0);

    if (!hasData) return;

    try {
      const toSave = {
        executionState: executionState
          ? {
              ...executionState,
              isRunning: false,
              activeNodeIds: [],
            }
          : undefined,
        runFacebookUrl: runFacebookUrl || '',
        extractedContent,
        extractedImages,
        removedExtractedImages,
        watermarkedPhotos,
        enhancedPhotos,
        heroImagesMap: heroSnapshot,
        aiGeneratedOutputs,
        aiGeneratedCopy,
        projectName,
        propertyData,
        batchItems,
        activeBatchItemId,
        timestamp: Date.now(),
      };
      cachedWorkflowRunMemory[targetFormatId] = toSave;
      pendingRunPersistRef.current = {
        formatId: targetFormatId,
        toSave,
        writeSession: Boolean(isVisible),
        sessionPayload: isVisible
          ? {
              runFacebookUrl,
              extractedContent,
              extractedImages,
              aiGeneratedOutputs,
              aiGeneratedCopy,
              propertyData,
              projectName,
            }
          : undefined,
      };
      if (runPersistTimerRef.current) {
        clearTimeout(runPersistTimerRef.current);
      }
      const delayMs = executionState?.isRunning ? 1200 : 250;
      runPersistTimerRef.current = setTimeout(() => {
        flushRunPersistenceNow();
      }, delayMs);
    } catch (err) {
      console.warn('Failed to persist workflow execution data:', err);
    }
  }, [
    format.id,
    idbHydratedFormatId,
    isVisible,
    executionState,
    runFacebookUrl,
    extractedContent,
    extractedImages,
    removedExtractedImages,
    watermarkedPhotos,
    enhancedPhotos,
    aiGeneratedOutputs,
    aiGeneratedCopy,
    projectName,
    propertyData,
    batchItems,
    activeBatchItemId,
    heroPersistTick,
  ]);

  // Cleanup active run if this session unmounts
  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      isCancelledRef.current = true;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      try {
        const bridge = (window as any).electronInsiteBridge;
        if (bridge?.insiteFbExtractStop && otherRunningCountRef.current === 0) {
          bridge.insiteFbExtractStop().catch?.(() => {});
        }
      } catch {}
    };
  }, []);

  // Clear all extracted data and execution results on demand ONLY when user clicks Clear
  const handleClearRunData = () => {
    if (isRunningWorkflow) {
      handleStopWorkflow();
    }
    setExecutionState(undefined);
    setRunFacebookUrl('');
    setExtractedContent('');
    setExtractedImages([]);
    setRemovedExtractedImages([]);
    setWatermarkedPhotos({});
    setEnhancedPhotos({});
    setAiGeneratedOutputs({});
    setAiGeneratedCopy('');
    setProjectName('');
    setPropertyData(null);
    setLineLastResults({});
    batchItemsRef.current = [];
    setBatchItems([]);
    activeBatchItemIdRef.current = null;
    setActiveBatchItemId(null);
    const clearFormatId = format.id;
    clearBatchStateFromIndexedDB(clearFormatId);
    clearWorkflowRunFromIndexedDB(clearFormatId);
    const oldListingCode = workflowContextRef.current?.listingCode || readScopedListingCode(clearFormatId);
    if (workflowContextRef.current) {
      workflowContextRef.current.rawCaption = '';
      workflowContextRef.current.imageList = [];
      workflowContextRef.current.listingCode = '';
      workflowContextRef.current.localWatermarkedMap = {};
    }
    if (editingFormat?.config) {
      handleCanvasConfigChange({
        ...editingFormat.config,
        trigger: {
          ...editingFormat.config.trigger,
          manualContent: '',
          manualImages: [],
          rawUrl: '',
          extractedPost: undefined,
        },
        getContent: {
          ...editingFormat.config.getContent,
          manualContent: '',
          ...(editingFormat.config.trigger?.sourceMode !== 'manual' ? { mode: 'extracted' as const } : {}),
        },
        aiBoxes: (editingFormat.config.aiBoxes || []).map((b) => ({
          ...b,
          uploadedImages: [],
          imageSource: b.imageSource === 'upload' ? undefined : b.imageSource,
          selectedImageIndices: undefined,
          enhancedImagesOrder: undefined,
          browserCondoName: '',
          browserMatchedFolder: '',
          browserCondoImagesCount: 0,
          condoImages: [],
          condoPhotos: [],
          outputCopy: '',
          lastResult: undefined,
          generatedImages: [],
          error: undefined,
          condoNameAiBoxId: undefined,
        })),
      });
    }
    delete cachedWorkflowRunMemory[clearFormatId];
    try {
      localStorage.removeItem(getWorkflowRunStorageKey(clearFormatId));
    } catch {}
    clearScopedCanvasKeys(clearFormatId);
    try {
      fetch('http://127.0.0.1:9224/clear-canvas-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listing_code: oldListingCode }),
      }).catch(() => {});
    } catch {}
    window.dispatchEvent(new CustomEvent('ea_workflow_cleared', { detail: { formatId: clearFormatId, scope: 'all' } }));
  };

  const handleClearManualData = (type: 'all' | 'content' | 'images' = 'all') => {
    if (type === 'all') {
      handleClearRunData();
      return;
    }
    if (type === 'content') {
      setExtractedContent('');
      if (workflowContextRef.current) workflowContextRef.current.rawCaption = '';
      setExecutionState((prev) => {
        if (!prev) return undefined;
        const nextCompleted = (prev.completedNodeIds || []).filter((id) => id !== 'get-content');
        return {
          ...prev,
          completedNodeIds: nextCompleted,
        };
      });
      if (editingFormat?.config?.trigger) {
        handleCanvasConfigChange({
          ...editingFormat.config,
          trigger: {
            ...editingFormat.config.trigger,
            manualContent: '',
          },
          getContent: {
            ...editingFormat.config.getContent,
            manualContent: '',
            ...(editingFormat.config.trigger?.sourceMode !== 'manual' ? { mode: 'extracted' as const } : {}),
          },
        });
      }
    } else if (type === 'images') {
      setExtractedImages([]);
      setRemovedExtractedImages([]);
      setWatermarkedPhotos({});
      setEnhancedPhotos({});
      if (workflowContextRef.current) {
        workflowContextRef.current.imageList = [];
        workflowContextRef.current.localWatermarkedMap = {};
      }
      try {
        fetch('http://127.0.0.1:9224/clear-canvas-images', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ listing_code: workflowContextRef.current?.listingCode || '' }),
        }).catch(() => {});
      } catch {}
      setExecutionState((prev) => {
        if (!prev) return undefined;
        const nextCompleted = (prev.completedNodeIds || []).filter((id) => id !== 'get-images' && id !== 'trigger');
        return {
          ...prev,
          completedNodeIds: nextCompleted,
        };
      });
      if (editingFormat?.config) {
        handleCanvasConfigChange({
          ...editingFormat.config,
          trigger: {
            ...editingFormat.config.trigger,
            manualImages: [],
          },
          aiBoxes: (editingFormat.config.aiBoxes || []).map((b) => ({
            ...b,
            uploadedImages: [],
            imageSource: b.imageSource === 'upload' ? undefined : b.imageSource,
            selectedImageIndices: undefined,
            enhancedImagesOrder: undefined,
          })),
        });
      }
      const clearFmtKey = normalizeCanvasFormatKey(editingFormat.id);
      const scopedEnhFmt = getScopedEnhancedFmtKey(editingFormat.id);
      const scopedEnhPrefix = getScopedEnhancedCodePrefix(editingFormat.id);
      localStorage.removeItem(`bolthaven_format_uploads_${clearFmtKey}`);
      localStorage.removeItem(scopedEnhFmt);
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && (k.startsWith(scopedEnhPrefix) || k.startsWith(`bolthaven_format_uploads_${clearFmtKey}_`))) {
          localStorage.removeItem(k);
        }
      }
      window.dispatchEvent(new CustomEvent('ea_workflow_cleared', { detail: { formatId: editingFormat.id, scope: 'images' } }));
    }
  };

  // Update canvas config via Parent Coordinator
  const handleCanvasConfigChange = (newConfig: FacebookWorkflowConfig, targetFormatId?: string) => {
    const activeTargetId = targetFormatId || format.id;
    if (JSON.stringify(editingFormatRef.current.config) !== JSON.stringify(newConfig)) {
      setUndoStack((prev) => [...prev.slice(-30), editingFormatRef.current.config]);
    }
    onUpdateFormatConfig(activeTargetId, newConfig, modalFormatName.trim() || undefined);
  };

  // Undo last canvas change
  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previousConfig = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, prev.length - 1));
    onUpdateFormatConfig(format.id, previousConfig);
  };

  // Keyboard shortcut for Undo (Cmd+Z or Ctrl+Z) when THIS canvas is visible
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isVisible || isEditableEventTarget(e)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isVisible, undoStack, format]);

  const executeSingleLineSendBox = async (
    box: any,
    options?: {
      cfg?: FacebookWorkflowConfig;
      rawCaption?: string;
      imageList?: any[];
      localWatermarkedMap?: Record<number, string>;
      generatedOutputsMap?: Record<string, string>;
      primaryCopy?: string;
      isTest?: boolean;
      transientToken?: string;
      overrideGroupId?: string;
      resolvedPayloadOverride?: ReturnType<typeof resolveLinePayloadForBox>;
      enhancedPhotosOverride?: Record<number, string>;
      targetUrlOverride?: string;
      onLineResult?: (boxId: string, res: LinePushResult) => void;
      onExecutionStateUpdate?: (
        updater:
          | WorkflowExecutionState
          | undefined
          | ((prev: WorkflowExecutionState | undefined) => WorkflowExecutionState | undefined)
      ) => void;
    }
  ): Promise<LinePushResult> => {
    const activeCfg = options?.cfg || editingFormat?.config;
    const ctx = workflowContextRef.current;
    const emitExecState = options?.onExecutionStateUpdate || setExecutionState;
    const emitLineRes = options?.onLineResult || ((bId: string, r: LinePushResult) => {
      setLineLastResults((prev) => ({ ...prev, [bId]: r }));
    });
    const folderByFmt = (typeof window !== 'undefined' && (window as any).__eaFolderImagesByFormat) || {};
    const folderMap = (folderByFmt[editingFormat.id] || (!editingFormat.id && (window as any).__eaFolderImagesMap) || {}) as Record<string, any>;
    const lastHero = readScopedLastHeroImage<{ url?: string }>(editingFormat.id);

    const payload =
      options?.resolvedPayloadOverride ||
      resolveLinePayloadForBox({
        box,
        config: activeCfg,
        formatId: editingFormat.id,
        aiGeneratedOutputs: options?.generatedOutputsMap || aiGeneratedOutputs || ctx?.generatedOutputsMap || {},
        rawContent: options?.rawCaption ?? extractedContent ?? ctx?.rawCaption ?? '',
        primaryCopy: options?.primaryCopy ?? aiGeneratedCopy ?? ctx?.primaryCopy ?? '',
        triggerSourceUrl: options?.targetUrlOverride || (activeCfg?.trigger as any)?.rawUrl || (ctx as any)?.targetUrl || '',
        images: options?.imageList ?? extractedImages ?? ctx?.imageList ?? [],
        enhancedPhotos: options?.enhancedPhotosOverride ?? enhancedPhotos,
        watermarkedPhotos: options?.localWatermarkedMap || watermarkedPhotos || ctx?.localWatermarkedMap || {},
        heroImage: lastHero,
        folderImagesMap: folderMap,
      });

    emitExecState((prev) => {
      const nextErrors = { ...(prev?.nodeErrors || {}) };
      delete nextErrors[box.id];
      return {
        ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
        activeNodeIds: Array.from(new Set([...(prev?.activeNodeIds || []), box.id])),
        failedNodeIds: (prev?.failedNodeIds || []).filter((id) => id !== box.id),
        nodeErrors: nextErrors,
        currentStepMessage: `Sending message to LINE [${box.title || 'LINE Send'}]...`,
      };
    });

    const preparedImgs = await Promise.all(
      payload.pushImages.map((img) => prepareImageForLinePayload(img.url))
    );

    const effectiveText =
      options?.isTest && !payload.resolvedText
        ? `BoltHaven LINE Test Message (${box.title || 'LINE Send'})`
        : payload.resolvedText;

    const res = await pushToLine({
      profile_id: Number(box.lineProfileId || 0) || undefined,
      profile_key: box.lineProfileKey || undefined,
      node_id: box.id,
      node_title: box.title || 'LINE Send',
      override_group_id: (options?.overrideGroupId || box.lineOverrideGroupId || '').trim() || undefined,
      override_channel_access_token: options?.transientToken?.trim() || undefined,
      text: effectiveText,
      images: preparedImgs.filter(Boolean),
      link_url: payload.resolvedLinkUrl || undefined,
      link_label: payload.resolvedLinkUrl ? payload.linkLabel : undefined,
      link_mode: payload.resolvedLinkUrl ? payload.linkMode : undefined,
      include_text: options?.isTest ? true : payload.includeText,
      include_images: payload.includeImages,
    });

    emitLineRes(box.id, res);

    if (res.success) {
      emitExecState((prev) => {
        const nextErrors = { ...(prev?.nodeErrors || {}) };
        delete nextErrors[box.id];
        return {
          ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
          activeNodeIds: (prev?.activeNodeIds || []).filter((id) => id !== box.id),
          completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), box.id])),
          failedNodeIds: (prev?.failedNodeIds || []).filter((id) => id !== box.id),
          nodeErrors: nextErrors,
          hasError: false,
          currentStepMessage: `✓ LINE Send [${box.title || 'LINE Send'}] delivered ${res.message_count} message(s) (HTTP ${res.http_status})`,
        };
      });
    } else {
      const errMsg = res.error || `LINE Push API returned HTTP ${res.http_status}`;
      emitExecState((prev) => ({
        ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
        activeNodeIds: (prev?.activeNodeIds || []).filter((id) => id !== box.id),
        failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), box.id])),
        nodeErrors: { ...(prev?.nodeErrors || {}), [box.id]: errMsg },
        hasError: true,
        currentStepMessage: `✗ LINE Send failed [${box.title || 'LINE Send'}]: ${errMsg}`,
      }));
    }
    return res;
  };

  // Downstream execution helper for Phases 4, 5, and 6 (shared by initial run and resume)
  const executeDownstreamWorkflow = async ({
    cfg,
    rawCaption,
    imageList,
    propData,
    projName,
    localWatermarkedMap,
    generatedOutputsMap,
    primaryCopy: initialPrimaryCopy,
    targetUrl,
    myRunId,
    signal,
    batchItemId,
    batchIndex,
    listingCode,
    enhancedPhotosMap,
    onExecutionStateUpdate,
    onLineResult,
    onAiCopy,
    onBatchExtensionQueued,
  }: {
    cfg: FacebookWorkflowConfig;
    rawCaption: string;
    imageList: any[];
    propData: any;
    projName: string;
    localWatermarkedMap: Record<number, string>;
    generatedOutputsMap: Record<string, string>;
    primaryCopy: string;
    targetUrl: string;
    myRunId?: number;
    signal?: AbortSignal;
    batchItemId?: string;
    batchIndex?: number;
    listingCode?: string;
    enhancedPhotosMap?: Record<number, string>;
    onExecutionStateUpdate?: (
      updater:
        | WorkflowExecutionState
        | undefined
        | ((prev: WorkflowExecutionState | undefined) => WorkflowExecutionState | undefined)
    ) => void;
    onLineResult?: (boxId: string, res: LinePushResult) => void;
    onAiCopy?: (text: string) => void;
    onBatchExtensionQueued?: (dispatchId: string) => void;
  }) => {
    const activeRunId = myRunId ?? runIdRef.current;
    const delay = (ms: number) => cancellableDelay(ms, activeRunId);
    let primaryCopy = initialPrimaryCopy;
    const emitDownstreamState = (
      updater:
        | WorkflowExecutionState
        | undefined
        | ((prev: WorkflowExecutionState | undefined) => WorkflowExecutionState | undefined)
    ) => {
      if (isRunStopped(activeRunId)) return;
      if (onExecutionStateUpdate) {
        onExecutionStateUpdate(updater);
      } else {
        safeSetExecutionState(activeRunId, updater);
      }
    };
    const emitCopyValue = onAiCopy || setAiGeneratedCopy;

    if (isRunStopped(activeRunId)) return;

    // Phase 4: Combine Boxes (Merge Parallel Branches)
    const activeCombineBoxes = (cfg.combineBoxes || []).filter((cb) => cb && cb.enabled !== false);
    const combinedOutputsMap: Record<string, { text: string; images: string[] }> = {};

    for (const cb of activeCombineBoxes) {
      if (isRunStopped(activeRunId)) return;

      emitDownstreamState((prev) => ({
        ...prev!,
        activeNodeIds: [cb.id],
        currentStepMessage: `⚡ Merging content & formatted images in [${cb.title || 'Combine Box'}]...`,
        stepIndex: 5,
      }));
      await delay(500);
      if (isRunStopped(activeRunId)) return;

      const inConns = (cfg.connections || []).filter((c) => c.toNodeId === cb.id);
      const inFromIds = inConns.map((c) => c.fromNodeId);

      // Find incoming text from connected nodes
      let cbText = '';
      for (const fromId of inFromIds) {
        if (generatedOutputsMap[fromId]) {
          cbText = generatedOutputsMap[fromId];
          break;
        }
      }
      if (!cbText) {
        cbText = inFromIds.includes('get-content') ? rawCaption : (primaryCopy || rawCaption);
      }

      // Find incoming images from connected nodes
      const cbImages = imageList
        .map((img: any, idx: number) => localWatermarkedMap[idx] || img.stored_url || img.source_url)
        .filter(Boolean);

      combinedOutputsMap[cb.id] = { text: cbText, images: cbImages };
      primaryCopy = cbText;
      emitCopyValue(cbText);

      // Push joined payload to Companion Dispatch Queue for Chrome Extension Autofill
      const firstLineTitle = (cbText || '').split('\n').map((l) => l.trim()).find(Boolean) || projName || 'Joined Post';
      const dispatchId = batchItemId ? `workflow_${cb.id}_${batchItemId}` : `workflow_${cb.id}`;
      fetch('http://127.0.0.1:9224/dispatch-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: dispatchId,
          boxId: cb.id,
          boxLabel: cb.title || 'Combine Box',
          profileKey: (cb as any).profileKey || '',
          platform: (cb as any).platform || 'auto',
          title: firstLineTitle.slice(0, 90),
          description: cbText,
          images: cbImages.map((u: string, i: number) => ({
            id: `${cb.id}_img_${i}`,
            name: `photo_${i + 1}.jpg`,
            url: u,
            selected: true,
          })),
          batchSize: 5,
          ...(batchItemId ? { batchItemId, batchIndex, sourceUrl: targetUrl, listingCode: listingCode || '' } : {}),
        }),
      }).catch(() => {});
      if (batchItemId) {
        onBatchExtensionQueued?.(dispatchId);
      }

      emitDownstreamState((prev) => ({
        ...prev!,
        completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), cb.id])),
        activeNodeIds: [],
        currentStepMessage: `✓ [${cb.title || 'Combine Box'}] merged ${inConns.length || 2} inputs successfully!`,
      }));
      await delay(300);
      if (isRunStopped(activeRunId)) return;
    }

    // Phase 4b: Execute enabled LINE Send nodes after Content, Image & Combine branches settle
    const lineFailedMessages: string[] = [];
    const activeLineBoxes = (cfg.aiBoxes || []).filter(
      (b: any) => b && isLineSendBox(b) && b.enabled !== false && b.lineAutoSend !== false
    );
    for (const lineBox of activeLineBoxes) {
      if (isRunStopped(activeRunId)) return;
      const hasWiringOrContent =
        (cfg.connections || []).some((c) => c.toNodeId === lineBox.id) ||
        Boolean((lineBox as any).lineCustomText?.trim()) ||
        Boolean((lineBox as any).lineLinkUrl?.trim()) ||
        Boolean(Array.isArray((lineBox as any).lineExtraImages) && (lineBox as any).lineExtraImages.length > 0);
      if (!hasWiringOrContent) continue;

      try {
        const res = await executeSingleLineSendBox(lineBox, {
          cfg,
          rawCaption,
          imageList,
          localWatermarkedMap,
          generatedOutputsMap,
          primaryCopy,
          enhancedPhotosOverride: enhancedPhotosMap,
          targetUrlOverride: targetUrl,
          onLineResult,
          onExecutionStateUpdate: onExecutionStateUpdate ? emitDownstreamState : undefined,
        });
        if (!res.success) {
          lineFailedMessages.push(`${lineBox.title || 'LINE Send'}: ${res.error || `HTTP ${res.http_status}`}`);
        }
      } catch (lineErr: any) {
        console.warn('LINE Send downstream step error:', lineErr);
        const errMsg = lineErr?.message || 'LINE Push failed';
        lineFailedMessages.push(`${lineBox.title || 'LINE Send'}: ${errMsg}`);
        emitDownstreamState((prev) => ({
          ...prev!,
          failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), lineBox.id])),
          nodeErrors: { ...(prev?.nodeErrors || {}), [lineBox.id]: errMsg },
          hasError: true,
        }));
      }
      await delay(250);
      if (isRunStopped(activeRunId)) return;
    }

    // Mark enabled LINE Share / Group Post passive receivers as ready (they compile upstream payload without AI)
    const activeLineShareBoxes = (cfg.aiBoxes || []).filter(
      (b: any) => b && (isLineQuickShareBox(b) || isGroupPostBox(b)) && b.enabled !== false
    );
    if (activeLineShareBoxes.length > 0) {
      const shareIds = activeLineShareBoxes.map((b: any) => b.id);
      emitDownstreamState((prev) => ({
        ...prev!,
        activeNodeIds: (prev?.activeNodeIds || []).filter((id) => !shareIds.includes(id)),
        completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), ...shareIds])),
        failedNodeIds: (prev?.failedNodeIds || []).filter((id) => !shareIds.includes(id)),
      }));
    }

    // Phase 5: Post Output (Compile Assets)
    if (cfg.outputNode?.enabled !== false) {
      if (isRunStopped(activeRunId)) return;
      emitDownstreamState((prev) => ({
        ...prev!,
        activeNodeIds: ['output'],
        currentStepMessage: '⚡ Compiling Final Content & Media package for dispatch...',
        stepIndex: 5,
      }));
      await delay(500);
      if (isRunStopped(activeRunId)) return;

      emitDownstreamState((prev) => ({
        ...prev!,
        completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), 'output'])),
        activeNodeIds: [],
        currentStepMessage: '✓ Final Content & Images compiled successfully!',
      }));
      await delay(300);
      if (isRunStopped(activeRunId)) return;
    }

    // Phase 6: Destinations (Direct Social Channels & Remaining Posts Database)
    const allDestinations = (cfg.destinations && cfg.destinations.length > 0)
      ? cfg.destinations
      : [cfg.destination || { id: 'destination', storeInDatabase: true, postToSocialMedia: false }];

    const connDestIds = new Set(
      (cfg.connections || [])
        .filter((c) => allDestinations.some((d) => d.id === c.toNodeId))
        .map((c) => c.toNodeId)
    );

    const activeDestList = allDestinations.filter((d) => {
      if (d.enabled === false) return false;
      if (connDestIds.size > 0) {
        return connDestIds.has(d.id);
      }
      return true;
    });

    const targetDestinations = activeDestList.length > 0 ? activeDestList : allDestinations.filter((d) => d.enabled !== false);
    const destIds = targetDestinations.map((d) => d.id || 'destination');

    const socialDestinations = targetDestinations.filter(
      (d) => (d.postToSocialMedia ?? (d.targetMode !== 'remaining_posts'))
    );
    const dbDestinations = targetDestinations.filter(
      (d) => (d.storeInDatabase ?? (d.targetMode !== 'social_media'))
    );

    if (isRunStopped(activeRunId)) return;

    emitDownstreamState((prev) => ({
      ...prev!,
      activeNodeIds: destIds,
      currentStepMessage: '🚀 Delivering to destinations in background (Social Post & Remaining Posts Database)...',
      stepIndex: 6,
    }));
    await delay(350);
    if (isRunStopped(activeRunId)) return;

    let anyFacebookPosted = false;
    let lastFbPostId = '';
    let lastFbPermalink = '';

    // 1. Process Direct Social Media Posting
    for (const socialDest of socialDestinations) {
      if (isRunStopped(activeRunId)) return;

      const targetPageId = socialDest.accountId || socialDest.selectedPageId || socialDest.selectedPageIds?.[0] || '1546086342286604';
      const destTitle = socialDest.accountName || socialDest.title || 'Facebook Page';

      // If this is a platform hub routing node that connects to a specific page account node,
      // pass through and let the downstream page account node execute the actual post.
      const isHubWithChildren = (cfg.connections || []).some(
        (c) => c.fromNodeId === socialDest.id && allDestinations.some((d) => d.id === c.toNodeId)
      );
      if (isHubWithChildren) {
        emitDownstreamState((prev) => ({
          ...prev!,
          completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), socialDest.id])),
          activeNodeIds: [],
          currentStepMessage: `✓ [${destTitle}] routed to connected Facebook Page.`,
        }));
        await delay(200);
        if (isRunStopped(activeRunId)) return;
        continue;
      }

      const isSchedule = (socialDest as any).publishMode === 'schedule';
      const scheduledIso = (socialDest as any).scheduledAt
        ? new Date((socialDest as any).scheduledAt).toISOString()
        : new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

      safeSetExecutionState(activeRunId, (prev) => ({
        ...prev!,
        activeNodeIds: [socialDest.id],
        currentStepMessage: isSchedule
          ? `⏰ Scheduling Facebook post for [${destTitle}] at ${new Date(scheduledIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}...`
          : `🚀 Auto-posting directly to Facebook [${destTitle}] in background...`,
        stepIndex: 6,
      }));

      const projectName = projName || propData?.project_name || '';

      // Get the specific text and images feeding into this destination (directly or through a hub node)
      const destInConns = (cfg.connections || []).filter((c) => c.toNodeId === socialDest.id);
      let upstreamId = destInConns[0]?.fromNodeId;

      // If upstream is a parent destination hub, trace back to the hub's incoming connection (e.g. Combine Box)
      if (upstreamId && !combinedOutputsMap[upstreamId] && !generatedOutputsMap[upstreamId]) {
        const hubInConn = (cfg.connections || []).find((c) => c.toNodeId === upstreamId);
        if (hubInConn) {
          upstreamId = hubInConn.fromNodeId;
        }
      }

      const caption =
        socialDest.includeContent !== false
          ? ((upstreamId && combinedOutputsMap[upstreamId]?.text) ||
             (upstreamId && generatedOutputsMap[upstreamId]) ||
             primaryCopy ||
             rawCaption)
          : '';

      const hashtags = socialDest.includeHashtags !== false
        ? ((socialDest as any).defaultHashtags || '')
        : '';

      const imageUrls =
        socialDest.includeImages !== false
          ? ((upstreamId && combinedOutputsMap[upstreamId]?.images) ||
             imageList
               .map((img: any, idx: number) => localWatermarkedMap[idx] || img.stored_url || img.source_url)
               .filter(Boolean))
          : [];

      let publishedSuccess = false;
      let errorMsg = '';

      try {
        if (isSchedule) {
          const schedPayload = {
            page_id: targetPageId,
            headline: '',
            caption: caption.trim(),
            hashtags: hashtags.trim(),
            image_urls: imageUrls,
            scheduled_at: scheduledIso,
          };

          const res = await fetch('http://localhost:8085/api/facebook/schedule', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(schedPayload),
            signal,
          });
          if (isRunStopped(activeRunId)) return;

          const data = await res.json().catch(() => ({}));
          if (isRunStopped(activeRunId)) return;
          if (res.ok && data.status === 'success') {
            publishedSuccess = true;
            anyFacebookPosted = true;
            lastFbPostId = String(data.post_id || '');

            saveAutoPostItem({
              id: `autopost_${Date.now()}_${socialDest.id}`,
              projectName,
              listingType: (propData?.listing_type as any) || 'RENT',
              price: propData?.price || '',
              specs: propData ? [
                propData.bedrooms ? `${propData.bedrooms} Bed` : '',
                propData.bathrooms ? `${propData.bathrooms} Bath` : '',
                propData.size_sqm ? `${propData.size_sqm} sqm` : '',
              ].filter(Boolean).join(' · ') : '',
              images: [],
              originalUrl: targetUrl,
              facebook: {
                enabled: true,
                pageId: targetPageId,
                pageName: destTitle,
                headline: '',
                caption,
                cta: 'Contact for viewing',
                hashtags,
              },
              instagram: { enabled: false, accountId: '', accountName: '', caption: '', firstCommentHashtags: '', locationTag: '' },
              tiktok: { enabled: false, accountId: '', accountName: '', hook: '', caption: '', sound: '', privacy: 'public', allowComments: true, allowDuet: true },
              scheduleType: 'SCHEDULED',
              status: 'SCHEDULED',
              scheduledAt: scheduledIso,
              createdAt: Date.now(),
              platformResults: {
                facebook: {
                  status: 'scheduled',
                  postId: String(data.post_id || ''),
                  timestamp: Date.now(),
                  pageId: targetPageId,
                  pageName: destTitle,
                },
                instagram: { status: 'skipped' },
                tiktok: { status: 'skipped' },
              },
            });
          } else {
            errorMsg = data.message || `Meta Graph API returned status ${res.status}`;
          }
        } else {
          const fbPayload = {
            page_id: targetPageId,
            headline: '',
            caption: caption.trim(),
            hashtags: hashtags.trim(),
            image_urls: imageUrls,
            force: true,
            original_url: targetUrl,
          };

          const res = await fetch('http://localhost:8085/api/facebook/publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(fbPayload),
            signal,
          });
          if (isRunStopped(activeRunId)) return;

          const data = await res.json().catch(() => ({}));
          if (isRunStopped(activeRunId)) return;
          if (res.ok && data.status === 'success') {
            publishedSuccess = true;
            anyFacebookPosted = true;
            lastFbPostId = data.facebook_post_id;
            lastFbPermalink = data.permalink_url;

            saveAutoPostItem({
              id: `autopost_${Date.now()}_${socialDest.id}`,
              projectName,
              listingType: (propData?.listing_type as any) || 'RENT',
              price: propData?.price || '',
              specs: propData ? [
                propData.bedrooms ? `${propData.bedrooms} Bed` : '',
                propData.bathrooms ? `${propData.bathrooms} Bath` : '',
                propData.size_sqm ? `${propData.size_sqm} sqm` : '',
              ].filter(Boolean).join(' · ') : '',
              images: [],
              originalUrl: targetUrl,
              facebook: {
                enabled: true,
                pageId: targetPageId,
                pageName: destTitle,
                headline: '',
                caption,
                cta: 'Contact for viewing',
                hashtags,
              },
              instagram: { enabled: false, accountId: '', accountName: '', caption: '', firstCommentHashtags: '', locationTag: '' },
              tiktok: { enabled: false, accountId: '', accountName: '', hook: '', caption: '', sound: '', privacy: 'public', allowComments: true, allowDuet: true },
              scheduleType: 'NOW',
              status: 'PUBLISHED',
              createdAt: Date.now(),
              platformResults: {
                facebook: {
                  status: 'success',
                  postId: data.facebook_post_id,
                  postUrl: data.permalink_url,
                  timestamp: Date.now(),
                  pageId: targetPageId,
                  pageName: destTitle,
                },
                instagram: { status: 'skipped' },
                tiktok: { status: 'skipped' },
              },
            });
          } else {
            errorMsg = data.message || `Meta Graph API returned status ${res.status}`;
          }
        }
      } catch (err: any) {
        if (isRunStopped(activeRunId)) return;
        errorMsg = err.message || 'Network error publishing to Facebook';
      }

      if (isRunStopped(activeRunId)) return;

      if (!publishedSuccess) {
        emitDownstreamState((prev) => ({
          ...prev!,
          isRunning: false,
          hasError: true,
          failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), socialDest.id])),
          activeNodeIds: [socialDest.id],
          currentStepMessage: `❌ Failed to publish to Facebook [${destTitle}]: ${errorMsg}`,
        }));
        return;
      }

      emitDownstreamState((prev) => ({
        ...prev!,
        completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), socialDest.id])),
        activeNodeIds: [],
        currentStepMessage: isSchedule
          ? `✓ Scheduled Facebook post for [${destTitle}] at ${new Date(scheduledIso).toLocaleString()}!`
          : `✓ Published to Facebook [${destTitle}] (Post ID: ${lastFbPostId})!`,
      }));

      await delay(400);
      if (isRunStopped(activeRunId)) return;
    }

    // 2. Process Remaining Posts Database Storage
    for (const dbDest of dbDestinations) {
      if (isRunStopped(activeRunId)) return;

      emitDownstreamState((prev) => ({
        ...prev!,
        activeNodeIds: [dbDest.id],
        currentStepMessage: `💾 Storing in [${dbDest.title || 'Remaining Posts Database'}]...`,
      }));

      const destInConns = (cfg.connections || []).filter((c) => c.toNodeId === dbDest.id);
      const upstreamId = destInConns[0]?.fromNodeId;
      const dbCaption =
        (upstreamId && combinedOutputsMap[upstreamId]?.text) ||
        (upstreamId && generatedOutputsMap[upstreamId]) ||
        primaryCopy ||
        rawCaption;

      try {
        const isTikTok = checkSocialPlatform(targetUrl) === 'tiktok';
        saveRemainingPost({
          facebook_url: targetUrl,
          platform: isTikTok ? 'tiktok' : 'facebook',
          socialMediaType: isTikTok ? 'tiktok' : 'facebook',
          projectName: projName || propData?.project_name || (isTikTok ? `TikTok Post #${lastFbPostId || Date.now()}` : `Facebook Post #${lastFbPostId || Date.now()}`),
          source: {
            platform: isTikTok ? 'tiktok' : 'facebook',
            original_url: targetUrl,
            canonical_url: targetUrl,
            source_type: isTikTok ? 'tiktok_post' : 'facebook_post',
            source_name: isTikTok ? 'TikTok Link' : 'Facebook Link',
            post_id: lastFbPostId || `post_${Date.now()}`,
            created_time: new Date().toISOString(),
            extraction_method: 'browser',
          },
          caption: dbCaption,
          languages: ['th', 'en'],
          propertyData: {
            project_name: propData?.project_name || projName || '',
            listing_type: propData?.listing_type || 'RENT',
            price: String(propData?.price || ''),
            currency: propData?.currency || 'THB',
            bedrooms: String(propData?.bedrooms || ''),
            bathrooms: String(propData?.bathrooms || ''),
            size_sqm: String(propData?.size_sqm || ''),
            floor: String(propData?.floor || ''),
            building: propData?.building || '',
            unit_number: propData?.unit_number || '',
            furnished: propData?.furnished || '',
            nearest_transit: propData?.nearest_transit || '',
            location: propData?.location || '',
            move_in_status: propData?.move_in_status || '',
            contact_name: propData?.contact_name || '',
            contact_phone: propData?.contact_phone || '',
            contact_line: propData?.contact_line || '',
          },
          originalImages: imageList.map((img: any, i: number) => ({
            index: img.index ?? i,
            source_url: img.source_url || '',
            stored_url: img.stored_url || '',
            status: img.status || 'verified',
            width: img.width || 800,
            height: img.height || 600,
          })),
          enhancedPhotos: {},
          watermarkedPhotos: localWatermarkedMap,
          aiGeneratedOutputs: generatedOutputsMap,
          aiGeneratedCopy: dbCaption,
          workflowFormatName: editingFormat?.name || 'Workflow',
          autoProcessed: true,
        });

        emitDownstreamState((prev) => ({
          ...prev!,
          completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), dbDest.id])),
          activeNodeIds: [],
          currentStepMessage: `✓ Saved in [${dbDest.title || 'Remaining Posts Database'}]!`,
        }));
      } catch (dbErr) {
        console.error('Failed to save to Remaining Posts storage:', dbErr);
      }

      await delay(300);
      if (isRunStopped(activeRunId)) return;
    }

    if (isRunStopped(activeRunId)) return;

    // Final Completion (only mark nodes that were actually enabled and executed as completed)
    emitDownstreamState((prev) => {
      const hadError = Boolean(prev?.hasError || lineFailedMessages.length > 0 || (prev?.failedNodeIds && prev.failedNodeIds.length > 0));
      return {
        ...prev!,
        isRunning: false,
        isComplete: true,
        hasError: hadError,
        activeNodeIds: [],
        completedNodeIds: Array.from(
          new Set([
            ...(prev?.completedNodeIds || ['trigger']),
            ...activeCombineBoxes.map((cb) => cb.id),
            ...destIds,
          ])
        ),
        currentStepMessage: hadError
          ? lineFailedMessages.length > 0
            ? `⚠️ Workflow finished with LINE error(s): ${lineFailedMessages.join(' | ')}`
            : prev?.failedNodeIds?.includes('get-content')
              ? '⚠️ No text content found in listing. Skipping content branch steps.'
              : `⚠️ Workflow finished with step error(s): ${prev?.currentStepMessage || 'Check failed nodes'}`
          : anyFacebookPosted
          ? `✓ Workflow completed! "${projName || 'Listing'}" auto-posted directly to Facebook & delivered to all destinations.`
          : `✓ Workflow completed! "${projName || 'Listing'}" delivered to all destinations.`,
        stepIndex: 6,
        totalSteps: 6,
      };
    });
  };

  // Run Workflow directly on this Canvas screen smoothly (supports single link or batch worker mode)
  const executeCanvasWorkflow = async (
    targetUrl: string,
    options?: {
      startFromNodeId?: string;
      batchItemId?: string;
      batchIndex?: number;
      keepRunAlive?: boolean;
    }
  ): Promise<boolean> => {
    if (!editingFormat) return false;
    const cfg = editingFormat.config;
    const batchItemId = options?.batchItemId || '';
    const keepRunAlive = Boolean(options?.keepRunAlive);

    let myRunId = runIdRef.current;
    let controller = abortControllerRef.current;
    if (!keepRunAlive || !controller || controller.signal.aborted) {
      // Cancel previous standalone run and start a fresh run ID + AbortController
      runIdRef.current += 1;
      myRunId = runIdRef.current;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      controller = new AbortController();
      abortControllerRef.current = controller;
    }
    const signal = controller.signal;

    if (!keepRunAlive) {
      setIsRunningWorkflow(true);
      isCancelledRef.current = false;
      (window as any).__isWorkflowProcessing = true;
    }

    const delay = (ms: number) => cancellableDelay(ms, myRunId);

    const isFromGetContent = options?.startFromNodeId === 'get-content';
    const isFromGetImages = options?.startFromNodeId === 'get-images';
    const isFromStep = Boolean(options?.startFromNodeId);
    const existingBatchItem = batchItemId
      ? batchItemsRef.current.find((it) => it.id === batchItemId)
      : undefined;

    const isActiveView = () => !batchItemId || activeBatchItemIdRef.current === batchItemId;
    const itemMirror: {
      rawCaption: string;
      extractedImages: any[];
      propertyData: any;
      projectName: string;
      aiGeneratedOutputs: Record<string, string>;
      aiGeneratedCopy: string;
      watermarkedPhotos: Record<number, string>;
      enhancedPhotos: Record<number, string>;
      lineLastResults: Record<string, LinePushResult>;
      executionState: WorkflowExecutionState | undefined;
      listingCode: string;
      extensionDispatchIds: string[];
      extensionStatus: 'idle' | 'queued' | 'done';
      terminalFailed: boolean;
      terminalError: string;
    } = {
      rawCaption: existingBatchItem?.rawCaption || '',
      extractedImages: existingBatchItem?.extractedImages || [],
      propertyData: existingBatchItem?.propertyData || null,
      projectName: existingBatchItem?.projectName || '',
      aiGeneratedOutputs: { ...(existingBatchItem?.aiGeneratedOutputs || {}) },
      aiGeneratedCopy: existingBatchItem?.aiGeneratedCopy || '',
      watermarkedPhotos: { ...(existingBatchItem?.watermarkedPhotos || {}) },
      enhancedPhotos: { ...(existingBatchItem?.enhancedPhotos || {}) },
      lineLastResults: { ...(existingBatchItem?.lineLastResults || {}) },
      executionState: existingBatchItem?.executionState,
      listingCode: existingBatchItem?.listingCode || '',
      extensionDispatchIds: [...(existingBatchItem?.extensionDispatchIds || [])],
      extensionStatus: existingBatchItem?.extensionStatus || 'idle',
      terminalFailed: false,
      terminalError: '',
    };

    const commitBatchPatch = (patch: Partial<BatchLinkItem>) => {
      if (!batchItemId) return;
      updateBatchItemById(batchItemId, (prev) => ({
        ...prev,
        ...patch,
        updatedAt: Date.now(),
      }));
    };

    const scopedSetExecutionState = (
      updater:
        | WorkflowExecutionState
        | undefined
        | ((prev: WorkflowExecutionState | undefined) => WorkflowExecutionState | undefined)
    ) => {
      if (isRunStopped(myRunId)) return;
      if (batchItemId) {
        const nextExec =
          typeof updater === 'function' ? updater(itemMirror.executionState) : updater;
        itemMirror.executionState = nextExec;
        const patch: Partial<BatchLinkItem> = {
          executionState: nextExec,
          phaseLabel: nextExec?.currentStepMessage,
        };
        if (nextExec?.hasError && nextExec?.currentStepMessage) {
          patch.error = nextExec.currentStepMessage;
        }
        commitBatchPatch(patch);
        if (isActiveView()) {
          safeSetExecutionState(myRunId, nextExec);
        }
      } else {
        safeSetExecutionState(myRunId, updater);
      }
    };

    const emitContent = (val: string) => {
      itemMirror.rawCaption = val;
      if (batchItemId) commitBatchPatch({ rawCaption: val });
      if (isActiveView()) setExtractedContent(val);
    };
    const emitImages = (val: any[]) => {
      itemMirror.extractedImages = val;
      if (batchItemId) commitBatchPatch({ extractedImages: val, removedExtractedImages: [] });
      if (isActiveView()) {
        setExtractedImages(val);
        setRemovedExtractedImages([]);
      }
    };
    const emitProjName = (val: string) => {
      itemMirror.projectName = val;
      if (batchItemId) commitBatchPatch({ projectName: val });
      if (isActiveView()) setProjectName(val);
    };
    const emitPropData = (val: any) => {
      itemMirror.propertyData = val;
      if (batchItemId) commitBatchPatch({ propertyData: val });
      if (isActiveView()) setPropertyData(val);
    };
    const emitAiOutputs = (
      updater: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>)
    ) => {
      const next =
        typeof updater === 'function' ? updater(itemMirror.aiGeneratedOutputs) : updater;
      itemMirror.aiGeneratedOutputs = next;
      if (batchItemId) commitBatchPatch({ aiGeneratedOutputs: next });
      if (isActiveView()) setAiGeneratedOutputs(next);
    };
    const emitAiCopy = (val: string) => {
      itemMirror.aiGeneratedCopy = val;
      if (batchItemId) commitBatchPatch({ aiGeneratedCopy: val });
      if (isActiveView()) setAiGeneratedCopy(val);
    };
    const emitWatermarked = (
      updater: Record<number, string> | ((prev: Record<number, string>) => Record<number, string>)
    ) => {
      const next =
        typeof updater === 'function' ? updater(itemMirror.watermarkedPhotos) : updater;
      itemMirror.watermarkedPhotos = next;
      if (batchItemId) commitBatchPatch({ watermarkedPhotos: next });
      if (isActiveView()) setWatermarkedPhotos(next);
    };
    const emitEnhanced = (
      updater: Record<number, string> | ((prev: Record<number, string>) => Record<number, string>)
    ) => {
      const next =
        typeof updater === 'function' ? updater(itemMirror.enhancedPhotos) : updater;
      itemMirror.enhancedPhotos = next;
      if (batchItemId) commitBatchPatch({ enhancedPhotos: next });
      if (isActiveView()) setEnhancedPhotos(next);
    };
    const emitLineResult = (boxId: string, res: LinePushResult) => {
      itemMirror.lineLastResults = { ...itemMirror.lineLastResults, [boxId]: res };
      if (batchItemId) commitBatchPatch({ lineLastResults: itemMirror.lineLastResults });
      if (isActiveView()) {
        setLineLastResults((prev) => ({ ...prev, [boxId]: res }));
      }
    };
    const emitExtensionQueued = (dispatchId: string) => {
      if (!batchItemId) return;
      if (!itemMirror.extensionDispatchIds.includes(dispatchId)) {
        itemMirror.extensionDispatchIds = [...itemMirror.extensionDispatchIds, dispatchId];
      }
      itemMirror.extensionStatus = 'queued';
      commitBatchPatch({
        extensionDispatchIds: itemMirror.extensionDispatchIds,
        extensionStatus: 'queued',
      });
    };

    const markItemFailed = (errMessage: string) => {
      itemMirror.terminalFailed = true;
      itemMirror.terminalError = errMessage;
      if (batchItemId) {
        commitBatchPatch({ status: 'failed', error: errMessage });
      }
    };

    const markItemSkipped = (reason: string) => {
      itemMirror.terminalFailed = false;
      itemMirror.terminalError = reason;
      if (batchItemId) {
        commitBatchPatch({ status: 'skipped', phaseLabel: 'Ignored · Expired', error: reason });
      }
    };

    try {
      if (batchItemId) {
        commitBatchPatch({
          status: 'running',
          error: undefined,
          phaseLabel: isFromStep ? 'Re-running AI & downstream outputs...' : 'Starting extraction...',
        });
      }

      if (!isFromStep) {
        // Reset previous run outputs when starting fresh from beginning
        emitContent('');
        emitImages([]);
        emitWatermarked({});
        emitEnhanced({});
        emitAiOutputs({});
        emitAiCopy('');
        emitProjName('');
        emitPropData(null);
      } else if (isFromGetContent) {
        // When running from Get Content, keep photos and watermarked images, reset content AI outputs
        emitAiOutputs({});
        emitAiCopy('');
      } else if (isFromGetImages) {
        // When running from Get Images, keep extracted text, reset image outputs
        emitWatermarked({});
        emitEnhanced({});
      }

      const isManualTrigger = cfg.trigger?.sourceMode === 'manual';
      let platformLabel = 'Facebook';

      if (!isManualTrigger) {
        const platform = checkSocialPlatform(targetUrl);
        if (platform === 'unknown' && !isFromStep) {
          const invalidMsg = '❌ Invalid URL. Please provide a valid Facebook or TikTok post link.';
          scopedSetExecutionState({
            isRunning: false,
            isComplete: false,
            hasError: true,
            activeNodeIds: [],
            completedNodeIds: [],
            failedNodeIds: ['trigger'],
            errorMessage: invalidMsg,
            currentStepMessage: invalidMsg,
            stepIndex: 1,
            totalSteps: 6,
          });
          markItemFailed(invalidMsg);
          if (!keepRunAlive) {
            setIsRunningWorkflow(false);
            (window as any).__isWorkflowProcessing = false;
          }
          return false;
        }
        platformLabel = platform === 'tiktok' ? 'TikTok' : 'Facebook';
      } else {
        platformLabel = 'Manual Input';
      }

      const contentEnabled = cfg.getContent?.enabled !== false;
      const imagesEnabled = cfg.getImages?.enabled !== false;

      // Initialize workflow listing code - ALWAYS GENERATE NEW CODE WHEN RUNNING FROM START
      const codeFormatPattern = (cfg as any)?.codeFormat || 'AAA-######-AA';
      let sessionListingCode = '';
      if (isFromStep) {
        sessionListingCode =
          existingBatchItem?.listingCode ||
          (!batchItemId ? workflowContextRef.current?.listingCode : '') ||
          '';
        if (!sessionListingCode && !batchItemId) {
          sessionListingCode = readScopedListingCode(editingFormat.id);
        }
      }
      if (!sessionListingCode) {
        sessionListingCode = generateUniqueListingCode(codeFormatPattern);
        if (!batchItemId) {
          writeScopedListingCode(editingFormat.id, sessionListingCode);
        }
      }
      itemMirror.listingCode = sessionListingCode;
      if (batchItemId) {
        commitBatchPatch({ listingCode: sessionListingCode });
      }
      if (isActiveView() && workflowContextRef.current) {
        workflowContextRef.current.listingCode = sessionListingCode;
      }
      const initialRunListingCode = sessionListingCode;

      if (!isFromStep) {
        // Phase 1: Trigger (Extract Link or Manual Input)
        scopedSetExecutionState({
          isRunning: true,
          isComplete: false,
          hasError: false,
          activeNodeIds: ['trigger'],
          completedNodeIds: [],
          failedNodeIds: [],
          currentStepMessage: isManualTrigger
            ? 'Loading manual content & photos into workflow...'
            : `Resolving ${platformLabel} post link and isolating listing...`,
          stepIndex: 1,
          totalSteps: 6,
          listingCode: initialRunListingCode,
        });
      } else {
        // Running directly from a specific step
        scopedSetExecutionState({
          isRunning: true,
          isComplete: false,
          hasError: false,
          activeNodeIds: [isFromGetContent ? 'get-content' : 'get-images'],
          completedNodeIds: ['trigger'],
          failedNodeIds: [],
          currentStepMessage: isFromGetContent
            ? '⚡ Running workflow starting from Get Content...'
            : '⚡ Running workflow starting from Get Images...',
          stepIndex: 2,
          totalSteps: 6,
          listingCode: initialRunListingCode,
        });
      }

      let rawCaption = '';
      let imageList: any[] = [];
      let propData: any = null;
      let projName = '';
      let extractFinished = false;
      let extractFailed = false;
      let extractUnavailableReason = '';
      const extractStartTime = Date.now();

      if (isFromGetContent) {
        if (batchItemId && existingBatchItem) {
          rawCaption = existingBatchItem.rawCaption || '';
          imageList = Array.isArray(existingBatchItem.extractedImages) ? existingBatchItem.extractedImages : [];
          propData = existingBatchItem.propertyData || null;
          projName = existingBatchItem.projectName || '';
        } else {
          if (cfg.getContent?.mode === 'manual' || cfg.trigger?.sourceMode === 'manual') {
            rawCaption = (cfg.getContent?.mode === 'manual' && cfg.getContent?.manualContent !== undefined)
              ? cfg.getContent.manualContent
              : (cfg.trigger?.manualContent || '');
          } else {
            rawCaption = (cfg.getContent?.manualContent || extractedContent || workflowContextRef.current?.rawCaption || '').trim();
          }
          if (!rawCaption) {
            const savedData = getSavedWorkflowRunData(resolveCurrentFormatId());
            if (savedData?.extractedContent) rawCaption = savedData.extractedContent.trim();
            if (!rawCaption) {
              try {
                const scopedKey = getScopedFbSessionKey(resolveCurrentFormatId());
                const fbSession = localStorage.getItem(scopedKey) || (isDefaultCanvasFormat(resolveCurrentFormatId()) ? localStorage.getItem('estate_facebook_import_session_v1') : null);
                if (fbSession) {
                  const parsed = JSON.parse(fbSession);
                  if (parsed?.caption) rawCaption = String(parsed.caption).trim();
                }
              } catch {}
            }
          }
          imageList = extractedImages.length > 0
            ? extractedImages
            : (workflowContextRef.current?.imageList || (cfg.trigger?.manualImages || []).map((img, idx) => ({
                index: idx,
                facebook_photo_id: `manual-photo-${idx + 1}`,
                source_url: img.url,
                stored_url: img.url,
                filename: img.filename || `Photo #${idx + 1}`,
                status: 'verified',
              })));
          if (!imageList || imageList.length === 0) {
            const savedData = getSavedWorkflowRunData(resolveCurrentFormatId());
            if (Array.isArray(savedData?.extractedImages) && savedData.extractedImages.length > 0) {
              imageList = savedData.extractedImages;
            }
          }
          propData = workflowContextRef.current?.propData || propertyData;
          projName = projectName || workflowContextRef.current?.projName || '';
        }
        emitContent(rawCaption);
        if (imageList && imageList.length > 0) {
          emitImages(imageList);
        }
        if (!projName && rawCaption) {
          const lines = rawCaption.split('\n').map((l) => l.trim()).filter(Boolean);
          if (lines.length > 0) {
            projName = lines[0].slice(0, 50);
            emitProjName(projName);
          }
        }
        extractFinished = true;
      } else if (isFromGetImages) {
        if (batchItemId && existingBatchItem) {
          rawCaption = existingBatchItem.rawCaption || '';
          imageList = Array.isArray(existingBatchItem.extractedImages) ? existingBatchItem.extractedImages : [];
          propData = existingBatchItem.propertyData || null;
          projName = existingBatchItem.projectName || '';
        } else {
          rawCaption = (cfg.getContent?.mode === 'manual' && cfg.getContent?.manualContent !== undefined)
            ? cfg.getContent.manualContent
            : (extractedContent || workflowContextRef.current?.rawCaption || cfg.trigger?.manualContent || '');
          if (!rawCaption) {
            const savedData = getSavedWorkflowRunData(resolveCurrentFormatId());
            if (savedData?.extractedContent) rawCaption = savedData.extractedContent.trim();
          }
          imageList = extractedImages.length > 0
            ? extractedImages
            : (workflowContextRef.current?.imageList || (cfg.trigger?.manualImages || []).map((img, idx) => ({
                index: idx,
                facebook_photo_id: `manual-photo-${idx + 1}`,
                source_url: img.url,
                stored_url: img.url,
                filename: img.filename || `Photo #${idx + 1}`,
                status: 'verified',
              })));
          if (!imageList || imageList.length === 0) {
            const savedData = getSavedWorkflowRunData(resolveCurrentFormatId());
            if (Array.isArray(savedData?.extractedImages) && savedData.extractedImages.length > 0) {
              imageList = savedData.extractedImages;
            }
          }
          propData = workflowContextRef.current?.propData || propertyData;
          projName = projectName || workflowContextRef.current?.projName || '';
        }
        if (imageList && imageList.length > 0) {
          emitImages(imageList);
        }
        extractFinished = true;
      } else if (isManualTrigger) {
        rawCaption = cfg.trigger?.manualContent || '';
        imageList = (cfg.trigger?.manualImages || []).map((img, idx) => ({
          index: idx,
          facebook_photo_id: `manual-photo-${idx + 1}`,
          source_url: img.url,
          stored_url: img.url,
          filename: img.filename || `Photo #${idx + 1}`,
          status: 'verified',
        }));
        if (!rawCaption && extractedContent) rawCaption = extractedContent;
        if (imageList.length === 0 && extractedImages.length > 0) imageList = extractedImages;

        const lines = rawCaption.split('\n').map((l) => l.trim()).filter(Boolean);
        projName = lines[0]?.slice(0, 50) || 'Manual Property Listing';
        propData = {
          id: `PROP-MANUAL-${Date.now()}`,
          project_name: projName,
          title: projName,
          raw_caption: rawCaption,
          images: imageList,
        };
        emitProjName(projName);
        emitPropData(propData);
        emitContent(rawCaption);
        emitImages(imageList);
        extractFinished = true;
      }

      // Helper to update active/completed nodes for a branch without overwriting parallel branches
      const updateBranchNodes = (
        removeActiveIds: string[],
        addActiveIds: string[],
        addCompletedIds: string[],
        message?: string,
        extra?: Partial<WorkflowExecutionState>
      ) => {
        scopedSetExecutionState((prev) => {
          const nextCompleted = Array.from(
            new Set([...(prev?.completedNodeIds || []), ...addCompletedIds])
          );
          const nextActive = Array.from(
            new Set([
              ...(prev?.activeNodeIds || []).filter(
                (id) => !removeActiveIds.includes(id) && !nextCompleted.includes(id)
              ),
              ...addActiveIds,
            ])
          );
          return {
            ...prev!,
            completedNodeIds: nextCompleted,
            activeNodeIds: nextActive,
            listingCode: localCtx.listingCode || initialRunListingCode || prev?.listingCode,
            ...(message ? { currentStepMessage: message } : {}),
            ...(extra || {}),
          };
        });
      };

      // Isolated local workflow context for this worker run
      const localCtx = {
        rawCaption,
        imageList,
        propData,
        projName,
        localWatermarkedMap: {} as Record<number, string>,
        generatedOutputsMap: {} as Record<string, string>,
        primaryCopy: '',
        targetUrl: isManualTrigger ? 'manual://input' : targetUrl,
        listingCode: initialRunListingCode,
      };
      const syncLocalCtxToGlobal = () => {
        if (isActiveView()) {
          workflowContextRef.current = { ...localCtx };
        }
      };
      syncLocalCtxToGlobal();

      const generatedOutputsMap: Record<string, string> = localCtx.generatedOutputsMap;
      const localWatermarkedMap: Record<number, string> = localCtx.localWatermarkedMap;
      let primaryCopy = '';
      let branchFatalError = false;
      const clientJobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const electronBridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
      const isFacebookExtractUrl =
        !/tiktok\.com/i.test(targetUrl) &&
        /(?:facebook\.com|fb\.com|fb\.watch|m\.facebook\.com)/i.test(targetUrl);
      const useInAppElectronExtract = Boolean(
        isFacebookExtractUrl && electronBridge?.insiteFbExtractPost
      );

      const resolveInAppTriggerProfileKey = async (): Promise<string> => {
        const explicitKey = String((cfg.trigger as any)?.triggerProfileKey || '').trim();
        try {
          const syncBundle = await fetchGlobalBrowserSyncConfig().catch(() => null);
          const defaultKey = String(syncBundle?.config?.defaultProfileKey || '').trim();
          const candidateKeys = Array.from(
            new Set(
              [
                explicitKey,
                defaultKey,
                ...((syncBundle?.profiles || []).map((p) => p.profile_key)),
                'default',
              ].filter(Boolean)
            )
          );
          if (candidateKeys.length > 0) {
            const statusMap = await getAllInAppFacebookStatuses(candidateKeys).catch(() => null);
            if (statusMap) {
              if (explicitKey && statusMap[explicitKey]?.connected && statusMap[explicitKey]?.cUser) {
                return explicitKey;
              }
              if (explicitKey && statusMap[explicitKey]?.connected) {
                return explicitKey;
              }
              if (defaultKey && statusMap[defaultKey]?.connected && statusMap[defaultKey]?.cUser) {
                return defaultKey;
              }
              const firstSignedIn = candidateKeys.find((k) => statusMap[k]?.connected && statusMap[k]?.cUser);
              if (firstSignedIn) return firstSignedIn;
            }
          }
          if (explicitKey) return explicitKey;
          if (defaultKey) return defaultKey;
          if (syncBundle?.profiles?.[0]?.profile_key) return syncBundle.profiles[0].profile_key;
        } catch {}
        return explicitKey || 'default';
      };

      // Start full extraction request in background (native In-App Electron session for Facebook, backend worker otherwise)
      const extractFetchPromise = (isManualTrigger || isFromStep)
        ? Promise.resolve(null)
        : (async () => {
        try {
          let extractResp: Response;
          if (useInAppElectronExtract) {
            const profileKey = await resolveInAppTriggerProfileKey();
            if (isRunStopped(myRunId)) return null;
            const nativeRes = await electronBridge.insiteFbExtractPost({
              url: targetUrl,
              profileKey,
              jobId: clientJobId,
              maxImages: 25,
            });
            if (isRunStopped(myRunId)) return null;
            if (!nativeRes?.ok) {
              const errCode = String(nativeRes?.error_code || '').toUpperCase();
              const errMsg = String(nativeRes?.error_message || 'In-App Facebook extraction failed');
              if (errCode === 'LOGIN_REQUIRED') {
                extractFailed = true;
                branchFatalError = true;
                scopedSetExecutionState((prev) => ({
                  ...prev!,
                  isRunning: false,
                  hasError: true,
                  activeNodeIds: [],
                  failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), 'trigger'])),
                  nodeErrors: { ...(prev?.nodeErrors || {}), trigger: errMsg },
                  currentStepMessage: `🔒 ${errMsg}`,
                }));
                return null;
              }
              if (
                ['POST_UNAVAILABLE', 'ACCESS_RESTRICTED', 'POST_NOT_FOUND', 'POST_REMOVED', 'TARGET_POST_NOT_FOUND'].includes(errCode) ||
                /expired|not available|broken|removed|not found/i.test(errMsg)
              ) {
                extractUnavailableReason = errMsg || 'Post expired or unavailable on Facebook (ignored)';
                return null;
              }
              extractFailed = true;
              return null;
            }

            extractResp = await fetch('/api/facebook-import/ingest-client', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                url: targetUrl,
                canonical_url: nativeRes.canonical_url || targetUrl,
                caption: nativeRes.caption || '',
                author: nativeRes.author || '',
                post_id: nativeRes.post_id || '',
                images: Array.isArray(nativeRes.images) ? nativeRes.images : [],
                job_id: clientJobId,
              }),
              signal,
            });
          } else {
            extractResp = await fetch('/api/facebook-import/extract', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                url: targetUrl,
                job_id: clientJobId,
                preferred_method: 'browser',
                max_images: 25,
              }),
              signal,
            });
          }

          if (isRunStopped(myRunId)) return null;

          if (extractResp.ok) {
            const extractData = await extractResp.json();
            if (isRunStopped(myRunId)) return null;
            if (extractData.success && extractData.result) {
              const res = extractData.result;
              if (res.caption?.original) {
                rawCaption = res.caption.original;
              }
              imageList = (res.images || []).map((img: any, idx: number) => ({
                index: idx,
                facebook_photo_id: img.facebook_photo_id,
                source_url: img.source_url,
                stored_url: img.stored_url,
                status: img.status || 'verified',
                width: img.width,
                height: img.height,
              }));
              propData = res.property || null;
              projName = propData?.project_name || '';
              emitProjName(projName);
              emitPropData(propData);
              localCtx.propData = propData;
              localCtx.projName = projName;
              localCtx.imageList = imageList;
              if (cfg.getContent?.mode === 'manual' && cfg.getContent?.manualContent !== undefined) {
                rawCaption = cfg.getContent.manualContent;
              }
              if (rawCaption) {
                localCtx.rawCaption = rawCaption;
              }
              syncLocalCtxToGlobal();
              return res;
            }
            const errCode = String(extractData?.job?.error_code || extractData?.error_code || '').toUpperCase();
            const errMsg = String(extractData?.job?.error_message || extractData?.error_message || '');
            if (
              ['POST_UNAVAILABLE', 'ACCESS_RESTRICTED', 'POST_NOT_FOUND', 'POST_REMOVED', 'TARGET_POST_NOT_FOUND'].includes(errCode) ||
              /expired|not available|broken|removed|not found/i.test(errMsg)
            ) {
              extractUnavailableReason = errMsg || 'Post expired or unavailable on Facebook (ignored)';
            }
          }
          extractFailed = true;
          return null;
        } catch (err: any) {
          if (!isRunStopped(myRunId)) {
            console.warn('Backend live extract call threw:', err);
            const rawMsg = String(err?.message || err || '');
            if (rawMsg.includes('No handler registered')) {
              const restartMsg = 'Bave Desktop needs a full Quit (Cmd+Q) and reopen once so the updated In-App Facebook extractor loads.';
              branchFatalError = true;
              scopedSetExecutionState((prev) => ({
                ...prev!,
                isRunning: false,
                hasError: true,
                activeNodeIds: [],
                failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), 'trigger'])),
                nodeErrors: { ...(prev?.nodeErrors || {}), trigger: restartMsg },
                currentStepMessage: `🔄 ${restartMsg}`,
              }));
            }
          }
          extractFailed = true;
          return null;
        } finally {
          extractFinished = true;
        }
      })();

      if (!isFromStep) {
        // Step 1: Brief Trigger link resolution before fanning out to Get Content & Get Images in parallel
        await delay(900);
        if (isRunStopped(myRunId)) return false;

        const initialParallelBranches = [
          ...(contentEnabled ? ['get-content'] : []),
          ...(imagesEnabled ? ['get-images'] : []),
        ];
        updateBranchNodes(
          ['trigger'],
          initialParallelBranches,
          ['trigger'],
          contentEnabled && imagesEnabled
            ? 'Extracting post content & downloading high-resolution photos in parallel...'
            : contentEnabled
            ? 'Extracting post content, description & property attributes...'
            : 'Extracting & downloading high-resolution property photos...',
          { stepIndex: 2 }
        );
      } else {
        // Mark trigger completed immediately when running from step
        scopedSetExecutionState((prev) => ({
          ...prev!,
          completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), 'trigger'])),
        }));
      }

      // Helper to resolve caption as soon as browser_server.js or Electron In-App extractor captures post caption
      const waitForCaptionReady = async (): Promise<string> => {
        if (isManualTrigger || isFromStep) {
          return rawCaption;
        }
        while (!extractFinished && !isRunStopped(myRunId)) {
          try {
            let prog: any = null;
            if (useInAppElectronExtract && electronBridge?.insiteFbExtractProgress) {
              prog = await electronBridge.insiteFbExtractProgress({ jobId: clientJobId }).catch(() => null);
            } else {
              let progResp = await fetch(
                `/api/facebook-import/progress?job_id=${encodeURIComponent(clientJobId)}`,
                { signal }
              ).catch(() => null);
              if (!progResp || !progResp.ok) {
                progResp = await fetch(
                  `http://localhost:9223/facebook-extract-progress?job_id=${encodeURIComponent(clientJobId)}`,
                  { signal }
                ).catch(() => null);
              }
              if (progResp && progResp.ok) {
                prog = await progResp.json();
              }
            }
            if (
              prog &&
              (prog.phase === 'caption_ready' || prog.phase === 'completed') &&
              prog.updatedAt >= extractStartTime - 2000 &&
              prog.caption &&
              prog.caption.trim().length > 0
            ) {
              rawCaption = prog.caption;
              localCtx.rawCaption = rawCaption;
              syncLocalCtxToGlobal();
              return rawCaption;
            }
          } catch {}
          await delay(850);
        }
        await extractFetchPromise;
        return rawCaption;
      };

      // Partition AI boxes into Content Branch vs Images Branch so they execute in parallel
      // Terminal delivery nodes (LINE Send / LINE Share) and passive Folder loaders never trigger AI generation
      const topLevelAiBoxes = (cfg.aiBoxes || []).filter(
        (box) =>
          !isChromeProfileAIBox(box) &&
          !isChromeTabGroupAIBox(box) &&
          !isInsiteProfileBox(box) &&
          !isInsiteTabGroupBox(box) &&
          !isLineSendBox(box) &&
          !isLineQuickShareBox(box) &&
          !isGroupPostBox(box) &&
          !isFolderImagesBox(box)
      );

      const isImageBranchBox = (box: any): boolean => {
        if (isTextFormatAIBox(box) || box.processType === 'text_ai' || box.processType === 'text_format' || isRunwareTextModelId(box.model)) {
          return false;
        }
        if (
          isWatermarkAIBox(box) ||
          isCropStudioBox(box) ||
          isExternalBrowserAIBox(box) ||
          isInsiteExternalBrowserMainBox(box) ||
          box.processType === 'image_enhance' ||
          box.processType === 'image_upscale' ||
          box.provider === 'runware_ai'
        ) {
          return true;
        }
        const inConns = (cfg.connections || []).filter((c) => c.toNodeId === box.id);
        return inConns.some((c) => c.fromNodeId === 'get-images');
      };

      const contentBranchBoxes = topLevelAiBoxes.filter((b) => !isImageBranchBox(b));
      const imageBranchBoxes = topLevelAiBoxes.filter((b) => isImageBranchBox(b));

      // Group branch boxes into dependency waves so independent parallel nodes execute concurrently at the same time
      const buildExecutionWaves = (boxes: any[]): any[][] => {
        const boxIds = new Set(boxes.map((b) => b.id));
        const conns = cfg.connections || [];

        // For each box, find which OTHER boxes in this branch it directly depends on (incoming wires)
        const depsMap = new Map<string, Set<string>>();
        boxes.forEach((b) => {
          const directUpstream = conns
            .filter((c) => c.toNodeId === b.id && boxIds.has(c.fromNodeId))
            .map((c) => c.fromNodeId);
          depsMap.set(b.id, new Set(directUpstream));
        });

        // Format presets attached vertically to AI processor are independent parallel templates.
        // They format extracted raw listing content concurrently, and never block each other or the central AI processor.
        boxes.forEach((b) => {
          if (isTextFormatAIBox(b)) {
            const bDeps = depsMap.get(b.id);
            if (bDeps) {
              boxes.forEach((other) => {
                if (other.id !== b.id && (isTextAIBox(other, conns) || isTextFormatAIBox(other) || other.id.includes('ai-box-content-main'))) {
                  bDeps.delete(other.id);
                }
              });
            }
          } else if (isTextAIBox(b, conns) || b.id.includes('ai-box-content-main')) {
            const bDeps = depsMap.get(b.id);
            if (bDeps) {
              boxes.forEach((other) => {
                if (other.id !== b.id && isTextFormatAIBox(other)) {
                  bDeps.delete(other.id);
                }
              });
            }
          }
        });

        // Break mutual 2-node cycles gracefully (e.g. if A -> B and B -> A)
        boxes.forEach((b1) => {
          const b1Deps = depsMap.get(b1.id);
          if (!b1Deps) return;
          boxes.forEach((b2) => {
            if (b1.id === b2.id) return;
            const b2Deps = depsMap.get(b2.id);
            if (b1Deps.has(b2.id) && b2Deps?.has(b1.id)) {
              if (b2.id.includes('ai-box-content-main') || isTextAIBox(b2, conns)) {
                b1Deps.delete(b2.id);
              } else {
                b2Deps.delete(b1.id);
              }
            }
          });
        });

        const waves: any[][] = [];
        const completedIds = new Set<string>();
        let remainingBoxes = [...boxes];

        while (remainingBoxes.length > 0) {
          // Current wave: any box whose dependencies in this branch are all completed
          let currentWave = remainingBoxes.filter((b) => {
            const deps = depsMap.get(b.id) || new Set();
            return Array.from(deps).every((dId) => completedIds.has(dId));
          });

          // Safeguard against circular dependencies: pick the box with fewest unfulfilled dependencies
          if (currentWave.length === 0) {
            remainingBoxes.sort((a, b) => {
              const aDeps = Array.from(depsMap.get(a.id) || []).filter((d) => !completedIds.has(d)).length;
              const bDeps = Array.from(depsMap.get(b.id) || []).filter((d) => !completedIds.has(d)).length;
              return aDeps - bDeps;
            });
            currentWave = [remainingBoxes[0]];
          }

          waves.push(currentWave);
          currentWave.forEach((b) => completedIds.add(b.id));
          remainingBoxes = remainingBoxes.filter((b) => !completedIds.has(b.id));
        }

        return waves;
      };

      // Execute a single AI / Automation / Image box (safe for concurrent parallel branch execution)
      const executeSingleAIBox = async (box: any): Promise<boolean> => {
        if (isRunStopped(myRunId) || branchFatalError) return false;

        const isWatermark = isWatermarkAIBox(box);
        const isCropStudio = isCropStudioBox(box);
        const isTextFormat = isTextFormatAIBox(box);
        const isN8N = isN8NAIBox(box);
        const isExtensionAutofill = isExtensionAutofillBox(box);
        const isMarketplace = isMarketplaceBox(box);
        const isPropertyList = isPropertyListBox(box);
        const isGoogleSheet = isGoogleSheetBox(box);
        const isExternalBrowser = isExternalBrowserAIBox(box);
        const isInsiteBrowser = isInsiteExternalBrowserMainBox(box);
        const executedProfileIds: string[] = [];
        const executedTabGroupIds: string[] = [];

        // External Browser / Insite Browser is active only if the node itself is enabled AND at least one ENABLED
        // profile has at least one ENABLED tab group. Disabled profiles are simply skipped.
        let hasRunnableBrowserTarget = true;
        if (isExternalBrowser || isInsiteBrowser) {
          const areBoxesConnectedPre = (idA: string, idB: string) =>
            (cfg.connections || []).some(
              (c: any) => (c.fromNodeId === idA && c.toNodeId === idB) || (c.fromNodeId === idB && c.toNodeId === idA)
            );
          const isTabGroupBox = (b: any) => isInsiteBrowser
            ? (isInsiteTabGroupBox(b) || (b as any).processType === 'insite_tab_group')
            : (isChromeTabGroupAIBox(b) || (b as any).processType === 'chrome_tab_group');
          const isProfileBox = (b: any) => isInsiteBrowser
            ? (isInsiteProfileBox(b) || (b as any).processType === 'insite_profile')
            : (isChromeProfileAIBox(b) || (b as any).processType === 'chrome_profile');
          const enabledProfilesPre = (cfg.aiBoxes || []).filter(
            (b: any) =>
              areBoxesConnectedPre(box.id, b.id) &&
              isProfileBox(b) &&
              b.enabled !== false
          );
          hasRunnableBrowserTarget =
            enabledProfilesPre.length === 0 ||
            enabledProfilesPre.some((pb: any) =>
              (cfg.aiBoxes || []).some(
                (b: any) =>
                  (areBoxesConnectedPre(pb.id, b.id) || areBoxesConnectedPre(box.id, b.id)) &&
                  isTabGroupBox(b) &&
                  b.enabled !== false
              )
            );
        }

        const isBoxDirectlyEnabled = box.enabled !== false;
        const isEnhance =
          (isEnhanceAIBox(box, cfg.connections) || isCollectImagesBox(box)) &&
          !isWatermark &&
          !isCropStudio &&
          !isExternalBrowser &&
          !isInsiteBrowser &&
          !isInsiteProfileBox(box) &&
          !isInsiteTabGroupBox(box) &&
          !isChromeProfileAIBox(box) &&
          !isChromeTabGroupAIBox(box);
        const isStepActive = (isExternalBrowser || isInsiteBrowser)
          ? (isBoxDirectlyEnabled && hasRunnableBrowserTarget)
          : isBoxDirectlyEnabled;

        if (!isStepActive) {
          // Step is disabled: skip completely without showing loading or done badges
          return true;
        }

        if (isEnhance && !isCollectImagesBox(box) && (box as any).autoRun === false) {
          // Auto Run is OFF: leave node idle without fake green completion; user can run it manually
          return true;
        }

        const isQueuedTextAIBox =
          !isCropStudio &&
          !isWatermark &&
          !isExternalBrowser &&
          !isInsiteBrowser &&
          !isEnhance &&
          !isN8N &&
          !isExtensionAutofill &&
          !isMarketplace &&
          !isPropertyList &&
          !isGoogleSheet &&
          !isGroupPostBox(box) &&
          !isLineQuickShareBox(box) &&
          !isFolderImagesBox(box);

        if (!isQueuedTextAIBox) {
          updateBranchNodes(
            [],
            [box.id],
            [],
            isCropStudio
              ? `✂️ Processing Studio crop formats [${box.title || 'Photo Format & Crop'}]...`
              : isWatermark
              ? `✂️ Applying photo crop & frame preset [${box.title || 'Format'}]...`
              : isExternalBrowser
              ? `🌐 Coordinating External Browser & Image Queue [${box.title || 'External Browser'}]...`
              : isEnhance
              ? `🎨 Enhancing photos with [${box.title || 'Image Enhancer'}] (${box.model || 'runware:101@1'})...`
              : isN8N
              ? `🔄 Executing n8n Automation Engine [${box.title || 'n8n Workflow'}]...`
              : isExtensionAutofill
              ? `⚡ Pushing joined payload to Extension [${(box as any).extensionBoxId || box.title || 'Box'}]...`
              : isGoogleSheet
              ? `📊 Appending row to Google Sheet [${box.title || 'Google Sheet'}]...`
              : `⚡ Generating AI copy with [${box.title || 'AI Model'}] (${box.model || 'Gemini 2.5 Flash'})...`,
            { stepIndex: 4 }
          );
        }

        if (isEnhance) {
          try {
            await handleRegenerateBoxOutput(box.id);
            updateBranchNodes(
              [box.id],
              [],
              [box.id],
              `✓ Enhanced photos with [${box.title || 'Image Enhancer'}]`
            );
            return true;
          } catch (enhErr: any) {
            const errMsg = enhErr?.message || `Failed enhancing photos in [${box.title || 'Image Enhancer'}]`;
            scopedSetExecutionState((prev) => ({
              ...prev!,
              activeNodeIds: (prev?.activeNodeIds || []).filter((id) => id !== box.id),
              failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), box.id])),
              nodeErrors: { ...(prev?.nodeErrors || {}), [box.id]: errMsg },
              hasError: true,
              errorMessage: errMsg,
              currentStepMessage: `❌ ${errMsg}`,
            }));
            return false;
          }
        }

        if (isExtensionAutofill) {
          const isExtAutoRun = (box as any).autoRun !== false && (box as any).extensionAutoRunOnWorkflow !== false;
          if (!isExtAutoRun) {
            updateBranchNodes(
              [],
              [],
              [],
              `⏸️ [${(box as any).extensionBoxId || box.title || 'Extension'}] Auto-Run is Off (Manual click). Ready.`
            );
            return true;
          }
          const inConns = (cfg.connections || []).filter((c: any) => c.toNodeId === box.id);
          const inIds = inConns.map((c: any) => c.fromNodeId);
          const extPlatform = (box as any).extensionPlatform || 'auto';
          const descSrcId = (box as any).extensionDescriptionSourceId || 'auto';
          const descSrcList: string[] = Array.isArray((box as any).extensionDescriptionSources)
            ? (box as any).extensionDescriptionSources.filter((id: string) => inIds.includes(id))
            : (descSrcId !== 'auto' && inIds.includes(descSrcId) ? [descSrcId] : []);
          const titleSrcId = (box as any).extensionTitleSourceId || 'auto';

          let extText = '';
          if (descSrcList.length > 0) {
            extText = descSrcList
              .map((id) => generatedOutputsMap[id] || '')
              .map((t) => t.trim())
              .filter(Boolean)
              .join('\n\n');
          } else {
            for (const fid of inIds) {
              if (generatedOutputsMap[fid]) {
                extText = generatedOutputsMap[fid];
                break;
              }
            }
          }
          if (!extText) {
            extText = primaryCopy || rawCaption || '';
          }
          extText = resolveEndDescriptionOverride(box, extText).effectiveDescription;

          const extImages = imageList
            .map((img: any, idx: number) => localWatermarkedMap[idx] || img.stored_url || img.source_url)
            .filter(Boolean);

          let firstLineTitle = '';
          if (extPlatform !== 'meta') {
            if (titleSrcId !== 'auto' && generatedOutputsMap[titleSrcId]) {
              firstLineTitle = generatedOutputsMap[titleSrcId].split('\n').map((l) => l.trim()).find(Boolean) || '';
            } else {
              firstLineTitle = (extText || '').split('\n').map((l) => l.trim()).find(Boolean) || projName || 'Joined Post';
            }
          }

          const extDispatchId = batchItemId ? `ext_${box.id}_${batchItemId}` : `ext_${box.id}`;
          if ((box as any).extensionBrowserMode === 'internal') {
            const hSrcId = (box as any).extensionHashtagsSourceId || 'auto';
            const hSrcList: string[] = Array.isArray((box as any).extensionHashtagsSourceIds)
              ? (box as any).extensionHashtagsSourceIds.filter((id: string) => inIds.includes(id))
              : (hSrcId !== 'auto' && inIds.includes(hSrcId) ? [hSrcId] : []);
            const hRaw = hSrcList.map((id) => generatedOutputsMap[id] || '').filter(Boolean).join(' ');
            const parsedTags = Array.from(new Set((hRaw.match(/#[A-Za-z0-9_\u0E00-\u0E7F]+/g) || []).map((t) => t.trim())));
            const resolvedInternalImgs = resolveExtensionImagesWithSources(box, cfg, inIds, extImages, editingFormat.id);
            await dispatchInternalSocialAutofill(box, {
              platform: extPlatform,
              title: firstLineTitle.slice(0, 90),
              description: extText,
              hashtags: parsedTags,
              imageUrls: resolvedInternalImgs,
              batchItemId: batchItemId || '',
              batchIndex: typeof options?.batchIndex === 'number' ? options.batchIndex : undefined,
              batchTotal: batchItemId ? batchItemsRef.current.length || undefined : undefined,
              queueMode: batchItemId && batchItemsRef.current.length > 1 ? 'enqueue' : 'replace',
              dispatchId: extDispatchId,
              formatId: editingFormat.id,
            });
            if (batchItemId) emitExtensionQueued(extDispatchId);
            updateBranchNodes([], [], [box.id], `✓ ${(box as any).extensionInternalFillMode === 'auto' ? 'Filled' : 'Opened'} in Internal Browser [${(box as any).extensionBoxId || box.title}]`);
            return true;
          }

          await fetch('http://127.0.0.1:9224/dispatch-post', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: extDispatchId,
              boxId: (box as any).extensionBoxId || box.id,
              boxLabel: box.title || 'Extension Autofill',
              profileKey: (box as any).extensionProfileKey || '',
              platform: extPlatform,
              title: extPlatform === 'meta' ? '' : firstLineTitle.slice(0, 90),
              description: extText,
              images: extImages.map((u: string, i: number) => ({
                id: `${box.id}_img_${i}`,
                name: `photo_${i + 1}.jpg`,
                url: u,
                selected: true,
              })),
              batchSize: Number((box as any).extensionBatchSize) || 5,
              ...(batchItemId
                ? {
                    batchItemId,
                    batchIndex: options?.batchIndex,
                    sourceUrl: targetUrl,
                    listingCode: localCtx.listingCode || initialRunListingCode || '',
                  }
                : {}),
            }),
          }).catch(() => {});
          emitExtensionQueued(extDispatchId);

          updateBranchNodes([], [], [box.id], `✓ Pushed to Extension [${(box as any).extensionBoxId || box.title}]`);
          return true;
        }

        if (isGroupPostBox(box) || isLineQuickShareBox(box) || isFolderImagesBox(box)) {
          if (isGroupPostBox(box) && (box as any).autoRun === true && (box as any).groupAutoRunOnWorkflow !== false) {
            window.dispatchEvent(
              new CustomEvent('bave_run_group_post_box', {
                detail: { boxId: box.id, formatId: editingFormat.id },
              })
            );
          }
          updateBranchNodes([], [], [box.id], `✓ [${box.title || 'Group Post'}] payload ready`);
          return true;
        }

        if (isMarketplace) {
          const isMpAutoRun = (box as any).autoRun !== false && (box as any).marketplaceAutoRunOnWorkflow !== false;
          const mpImages = imageList
            .map((img: any, idx: number) => localWatermarkedMap[idx] || img.stored_url || img.source_url)
            .filter(Boolean);
          await runMarketplaceBoxStep(
            box,
            cfg,
            generatedOutputsMap,
            rawCaption || '',
            primaryCopy || '',
            mpImages,
            projName || '',
            isMpAutoRun,
            editingFormat.id
          );
          updateBranchNodes(
            [],
            [],
            isMpAutoRun ? [box.id] : [],
            isMpAutoRun
              ? `🏷️ AI filled fields & opening FB Marketplace [${box.title || 'FB Marketplace'}]...`
              : `⏸️ [${box.title || 'FB Marketplace'}] AI filled fields · Auto-Run is Off (Manual click).`
          );
          return true;
        }

        if (isPropertyList) {
          const isPlAutoSave = (box as any).autoRun !== false && (box as any).propertyAutoSaveOnRun !== false;
          const plImages = imageList
            .map((img: any, idx: number) => localWatermarkedMap[idx] || img.stored_url || img.source_url)
            .filter(Boolean);
          const savedProp = await runPropertyListBoxStep(
            box,
            cfg,
            generatedOutputsMap,
            rawCaption || '',
            primaryCopy || '',
            plImages,
            projName || '',
            targetUrl || '',
            isPlAutoSave,
            editingFormat.id,
            localCtx.listingCode || initialRunListingCode || ''
          );
          updateBranchNodes(
            [],
            [],
            isPlAutoSave ? [box.id] : [],
            isPlAutoSave
              ? `Saved "${savedProp?.title || 'Property'}" to Properties List`
              : `[${box.title || 'Properties List'}] AI extracted fields (Auto-Save Off)`
          );
          return true;
        }

        if (isWatermark || isCropStudio) {
          if (!imageList || imageList.length === 0) {
            console.warn(`Skipping watermark box [${box.title}] because imageList is empty`);
            return true;
          }
          const savedFormats = getSavedCropFormats();
          const targetBoxes = isCropStudio
            ? (() => {
                const children = (cfg.aiBoxes || []).filter(
                  (b: any) =>
                    isWatermarkAIBox(b) &&
                    (cfg.connections || []).some(
                      (c: any) => (c.fromNodeId === box.id && c.toNodeId === b.id) || (c.toNodeId === box.id && c.fromNodeId === b.id)
                    )
                );
                return children.length > 0 ? children : [box];
              })()
            : [box];

          for (const currentTargetBox of targetBoxes) {
            if (isRunStopped(myRunId) || branchFatalError) return false;
            const baseFormat =
              savedFormats.find((f) => f.id === currentTargetBox.cropFormatId || f.id === currentTargetBox.templateId || f.id === currentTargetBox.watermarkPresetId) ||
              savedFormats.find((f) => currentTargetBox.templateText && f.name.toLowerCase() === currentTargetBox.templateText.toLowerCase()) ||
              savedFormats.find((f) => currentTargetBox.title && f.name && currentTargetBox.title.toLowerCase().includes(f.name.toLowerCase())) ||
              ((currentTargetBox.title?.toLowerCase().includes('fb') || currentTargetBox.templateText?.toLowerCase().includes('fb'))
                ? savedFormats.find((f) => f.name.toLowerCase().includes('fb'))
                : null) ||
              savedFormats[0];

            const activeWk = typeof window !== 'undefined' ? loadActiveWatermarkConfig() : null;
            const targetFormat: CropStudioFormat = {
              ...baseFormat,
              targetWidth: currentTargetBox.targetWidth || baseFormat?.targetWidth || 1080,
              targetHeight: currentTargetBox.targetHeight || baseFormat?.targetHeight || 1350,
              aspect: currentTargetBox.aspect || baseFormat?.aspect || '4:5',
              fitMode: (currentTargetBox.fitMode || baseFormat?.fitMode || 'cover') as any,
              focusPosition: (currentTargetBox.focusPosition || baseFormat?.focusPosition || 'center') as any,
              cropZoom: currentTargetBox.cropZoom || baseFormat?.cropZoom || 1,
              watermarkConfig:
                currentTargetBox.watermarkConfig ||
                baseFormat?.watermarkConfig ||
                (activeWk?.config?.enabled ? activeWk.config : undefined),
            };

            const isUpstreamEnhance = (cfg.connections || []).some((c: any) => {
              if (c.toNodeId === box.id || c.toNodeId === currentTargetBox.id) {
                const upBox = (cfg.aiBoxes || []).find((b) => b.id === c.fromNodeId);
                return upBox && (isExternalBrowserAIBox(upBox) || upBox.processType === 'image_enhance' || upBox.title?.toLowerCase().includes('enhance') || upBox.browserGroupName?.toLowerCase().includes('enhance'));
              }
              return false;
            }) || currentTargetBox.imageSource === 'enhance' || box.imageSource === 'enhance';

            const activeEnhanced = { ...(enhancedPhotos || {}), ...localWatermarkedMap };
            const hasEnhanced = Object.keys(activeEnhanced).length > 0;
            const imagesToFormat: Array<{ index: number; url: string }> = [];

            if (isUpstreamEnhance || currentTargetBox.imageSource === 'enhance' || box.imageSource === 'enhance') {
              if (hasEnhanced) {
                // Strictly crop and format ONLY the actual enhanced result images
                for (let i = 0; i < imageList.length; i++) {
                  const img = imageList[i];
                  const enhUrl = activeEnhanced[img.index] || activeEnhanced[i] || activeEnhanced[i + 1] || activeEnhanced[img.index + 1];
                  if (enhUrl) {
                    imagesToFormat.push({ index: img.index ?? i, url: enhUrl });
                  }
                }
              } else {
                console.log(`[Workflow] Skipping watermark/format [${currentTargetBox.title || currentTargetBox.id}] because upstream Enhance IMG has not produced photos.`);
              }
            } else if (currentTargetBox.imageSource === 'generate') {
              const parsedHero = readScopedLastHeroImage<{ url?: string }>(editingFormat.id);
              const heroUrl = parsedHero?.url ? String(parsedHero.url) : '';

              if (heroUrl) {
                imagesToFormat.push({ index: 0, url: heroUrl });
              }
            } else {
              for (let i = 0; i < imageList.length; i++) {
                const img = imageList[i];
                const rawUrl = img.stored_url
                  ? (img.stored_url.startsWith('http') ? img.stored_url : `http://localhost:8085${img.stored_url}`)
                  : img.source_url;
                if (rawUrl) imagesToFormat.push({ index: img.index ?? i, url: rawUrl });
              }
            }

            let finalImagesToFormat = imagesToFormat;
            if (Array.isArray(currentTargetBox.selectedImageIndices) && currentTargetBox.selectedImageIndices.length > 0) {
              const selectedSet = new Set(currentTargetBox.selectedImageIndices);
              const matched = imagesToFormat.filter((item, idx) => selectedSet.has(item.index + 1) || selectedSet.has(item.index) || selectedSet.has(idx + 1));
              if (matched.length > 0) {
                finalImagesToFormat = matched;
              }
            }

            if (finalImagesToFormat.length > 0) {
              for (const item of finalImagesToFormat) {
                if (isRunStopped(myRunId) || branchFatalError) return false;
                try {
                  const formattedDataUrl = await formatImageWithCropFormat(item.url, targetFormat);
                  if (isRunStopped(myRunId) || branchFatalError) return false;
                  localWatermarkedMap[item.index] = formattedDataUrl;
                } catch (err) {
                  console.warn('Failed to format image with crop format', err);
                  localWatermarkedMap[item.index] = item.url;
                }
              }
            }
          }

          if (isRunStopped(myRunId) || branchFatalError) return false;
          emitWatermarked((prev) => ({ ...prev, ...localWatermarkedMap }));
          localCtx.localWatermarkedMap = { ...localCtx.localWatermarkedMap, ...localWatermarkedMap };
          syncLocalCtxToGlobal();
          await delay(400);
          if (isRunStopped(myRunId) || branchFatalError) return false;
        } else if (isN8N) {
          // Resolve upstream text / property for this n8n automation node
          const inConns = (cfg.connections || []).filter((c) => c.toNodeId === box.id);
          const upstreamBoxId = inConns[0]?.fromNodeId;
          const upstreamText =
            (upstreamBoxId && generatedOutputsMap[upstreamBoxId]) ||
            (upstreamBoxId === 'get-content' ? rawCaption : '') ||
            primaryCopy ||
            rawCaption;

          const webhookPath = (box as any).n8nWebhookPath || 'property-content-processing';
          const workflowId = (box as any).n8nWorkflowId || 'Dtjq2OPmO1SqiXm4';
          let n8nCopyText = '';

          try {
            const runRes = await runN8NWorkflow(workflowId, webhookPath, {
              execution_id: `corr-${Date.now()}`,
              source: 'BoltHavenProperty',
              event: 'property.process',
              property: {
                id: (propData as any)?.id || 'listing-01',
                project_name: projName || (propData as any)?.project_name || 'Featured Property Listing',
                bedrooms: (propData as any)?.bedrooms || 1,
                area_sqm: (propData as any)?.area_sqm || (propData as any)?.sizeSqm || 35,
                monthly_rent_thb: (propData as any)?.monthly_rent_thb || (propData as any)?.rentPrice || 35000,
                caption: upstreamText || rawCaption,
                images: imageList.map((img) => img.stored_url || img.source_url),
              },
            });
            if (isRunStopped(myRunId) || branchFatalError) return false;

            const respObj = runRes.webhook_response as Record<string, any>;
            if (respObj) {
              n8nCopyText = respObj.formatted_summary || respObj.summary || (typeof respObj === 'string' ? respObj : JSON.stringify(respObj, null, 2));
            }
          } catch (err: any) {
            if (isRunStopped(myRunId) || branchFatalError) return false;
            console.warn('n8n automation step error:', err);
            if (!(box as any).n8nContinueOnFailure) {
              branchFatalError = true;
              const n8nErrMsg = `❌ n8n Automation failed for [${box.title || 'n8n Node'}]: ${err.message || 'Workflow execution error'}.`;
              scopedSetExecutionState((prev) => ({
                ...prev!,
                isRunning: false,
                hasError: true,
                activeNodeIds: [box.id],
                failedNodeIds: [box.id],
                currentStepMessage: n8nErrMsg,
              }));
              markItemFailed(n8nErrMsg);
              if (!keepRunAlive) {
                setIsRunningWorkflow(false);
                (window as any).__isWorkflowProcessing = false;
                canvasRef.current?.openNodeDrawer(box.id);
              }
              return false;
            }
          }

          if (isRunStopped(myRunId) || branchFatalError) return false;
          const finalText = n8nCopyText || upstreamText;
          generatedOutputsMap[box.id] = finalText;
          if (!primaryCopy) primaryCopy = finalText;
          emitAiOutputs((prev) => ({ ...prev, [box.id]: finalText }));
          syncLocalCtxToGlobal();
          await delay(400);
          if (isRunStopped(myRunId) || branchFatalError) return false;
        } else if (isGoogleSheet) {
          // Resolve post link from workflow context or targetUrl (from second image: Run Workflow dialog)
          let postLink =
            targetUrl ||
            localCtx.targetUrl ||
            (!batchItemId ? runFacebookUrl : '') ||
            (cfg.trigger?.monitoredPageName && /^https?:\/\//i.test(cfg.trigger.monitoredPageName)
              ? cfg.trigger.monitoredPageName
              : '') ||
            (cfg.trigger?.manualContent && /^https?:\/\//i.test(cfg.trigger.manualContent.trim())
              ? cfg.trigger.manualContent.trim().split(/\s+/)[0]
              : '') ||
            (propData as any)?.source_url ||
            (propData as any)?.url ||
            '';
          if (postLink === 'manual://input') {
            postLink = (cfg.trigger?.monitoredPageName && /^https?:\/\//i.test(cfg.trigger.monitoredPageName) ? cfg.trigger.monitoredPageName : '') || (propData as any)?.source_url || '';
          }

          // Resolve property details from Get Content or upstream nodes
          const inConns = (cfg.connections || []).filter((c) => c.toNodeId === box.id);
          const upstreamBoxId = inConns[0]?.fromNodeId;
          let upstreamText =
            (upstreamBoxId && upstreamBoxId !== 'get-content' && generatedOutputsMap[upstreamBoxId]) ||
            rawCaption ||
            localCtx.rawCaption ||
            (!batchItemId ? extractedContent : '') ||
            primaryCopy ||
            (propData as any)?.raw_caption ||
            (propData as any)?.description ||
            '';

          let rawSheetUrl = (box as any).googleSpreadsheetUrl || 'https://docs.google.com/spreadsheets/d/1lzY57D5ers2Xs6cvbV-skeqGSAK_jijbQJZt8Hn8udY/edit?gid=0#gid=0';
          if (rawSheetUrl.includes('https://') && rawSheetUrl.lastIndexOf('https://') > 0) {
            rawSheetUrl = rawSheetUrl.substring(rawSheetUrl.lastIndexOf('https://'));
          }
          const sheetName = (box as any).googleSheetName || '';
          let sheetHeaders = (box as any).googleSheetHeaders || [];
          if (!sheetHeaders || sheetHeaders.length === 0) {
            sheetHeaders = [
              'Code',
              'Project',
              'Room Type',
              'Size',
              'Floor',
              'Price',
              'BTS/MRT',
              'Owner/Agent',
              'Contact Info',
              'Original Link',
            ];
          }
          const customPrompt = (box as any).googleSheetAiPrompt || box.customPrompt || '';
          const condoProjectName = projName || localCtx.projName || (propData as any)?.project_name || 'Featured Property Listing';
          const promptTemplate =
            box.templateText ||
            box.customPrompt ||
            (box as any).googleSheetAiPrompt ||
            DEFAULT_GOOGLE_SHEET_PROMPT;

          const overrideParentGs = findConnectedParentModelOverrideBox(box, cfg.aiBoxes, cfg.connections);
          const resolvedGsModel = overrideParentGs ? resolveBoxModelSelection(overrideParentGs) : null;
          try {
            const syncRes = await fetch('/api/google-sheets/sync', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                spreadsheet_url: rawSheetUrl,
                sheet_name: sheetName,
                headers: sheetHeaders,
                content: upstreamText,
                condo_name: condoProjectName,
                images: imageList.map((img) => img.stored_url || img.source_url),
                post_url: postLink,
                source_url: postLink,
                link: postLink,
                custom_instructions: customPrompt,
                model: resolvedGsModel?.model || box.model || 'gemini-1.5-flash',
                provider: resolvedGsModel?.provider || box.provider || 'google_ai',
                prompt_template: promptTemplate,
                credentials_json: (box as any).googleServiceAccountJson || '',
                code_format: (box as any).codeFormat || (cfg as any)?.codeFormat || 'AAA-######-AA',
                auto_generate_code: (box as any).autoGenerateCode !== undefined ? (box as any).autoGenerateCode : ((cfg as any)?.autoGenerateCode !== undefined ? (cfg as any).autoGenerateCode : true),
                listing_code: (box as any).useGeneratedCode !== false ? (localCtx.listingCode || initialRunListingCode) : '',
                source_from: (cfg as any)?.getContent?.sourceFrom?.trim() || 'Facebook',
              }),
            });

            const syncData = await syncRes.json();
            if (!syncRes.ok || !syncData.success) {
              throw new Error(syncData.error || 'Failed to sync with Google Sheets');
            }

            const formattedResult = JSON.stringify(syncData.mapped_data, null, 2);
            generatedOutputsMap[box.id] = formattedResult;
            if (!primaryCopy) primaryCopy = formattedResult;
            emitAiOutputs((prev) => ({ ...prev, [box.id]: formattedResult }));
            localCtx.generatedOutputsMap[box.id] = formattedResult;
            syncLocalCtxToGlobal();
          } catch (err: any) {
            if (isRunStopped(myRunId) || branchFatalError) return false;
            console.warn('Google Sheet step error:', err);
            const sheetErrMsg = err.message || 'Google Sheet sync failed';
            scopedSetExecutionState((prev) => ({
              ...prev!,
              hasError: true,
              activeNodeIds: (prev?.activeNodeIds || []).filter((id) => id !== box.id),
              failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), box.id])),
              nodeErrors: {
                ...(prev?.nodeErrors || {}),
                [box.id]: `Google Sheet Sync failed: ${sheetErrMsg}`,
              },
              currentStepMessage: `❌ Google Sheet Sync failed for [${box.title || 'Google Sheet'}]: ${sheetErrMsg}.`,
            }));
            markItemFailed(`Google Sheet Sync failed: ${sheetErrMsg}`);
            if (!keepRunAlive) {
              canvasRef.current?.openNodeDrawer(box.id);
            }
            return false;
          }

          if (isRunStopped(myRunId) || branchFatalError) return false;
          await delay(400);
          if (isRunStopped(myRunId) || branchFatalError) return false;
        } else if (isExternalBrowser) {
          if (!imageList || imageList.length === 0) {
            console.warn(`Skipping External Browser [${box.title}] because imageList is empty`);
            return true;
          }
          // Collect ALL enabled chrome_profile nodes wired to this External Browser node.
          // Each enabled profile runs in PARALLEL (like parallel AI Model nodes); disabled profiles are skipped.
          const propIdBase = (propData as any)?.id || `PROP-${Date.now()}`;
          const propName = projName || (propData as any)?.project_name || 'Featured Property Listing';

          const areBoxesConnected = (idA: string, idB: string) => {
            return (cfg.connections || []).some(
              (c: any) => (c.fromNodeId === idA && c.toNodeId === idB) || (c.fromNodeId === idB && c.toNodeId === idA)
            );
          };

          let enabledProfiles: any[] = (cfg.aiBoxes || []).filter(
            (b: any) =>
              areBoxesConnected(box.id, b.id) &&
              (isChromeProfileAIBox(b) || (b as any).processType === 'chrome_profile') &&
              b.enabled !== false
          );
          if (enabledProfiles.length === 0 && isChromeProfileAIBox(box) && box.enabled !== false) {
            enabledProfiles = [box];
          }

          const runBrowserTarget = async (
            connectedProfileBox: any,
            connectedTabGroupBox: any,
            propId: string
          ): Promise<boolean> => {
            const isTabGroupEnabled = connectedTabGroupBox ? connectedTabGroupBox.enabled !== false : true;
            const groupName = connectedTabGroupBox?.browserGroupName || connectedTabGroupBox?.title || (box as any).browserGroupName || 'Enhance IMG';
            const tabGroupNodeId: string = connectedTabGroupBox?.id || box.id;

            if (!isTabGroupEnabled) {
              console.log(
                `[Workflow] Tab Group [${groupName}] is disabled. Skipping.`
              );
              updateBranchNodes(
                [],
                [tabGroupNodeId],
                [],
                `⏸️ [${groupName}] is disabled. Skipped.`
              );
              await delay(200);
              return true;
            }

            const isTabGroupAutoRun = connectedTabGroupBox
              ? (connectedTabGroupBox.autoRun === true || (connectedTabGroupBox as any).enableAutoRun === true)
              : (box.autoRun === true || (box as any).enableAutoRun === true);
            const isBoxAutoRun = box ? box.autoRun !== false && (box as any).enableAutoRun !== false : true;
            const isProfileAutoRun = connectedProfileBox
              ? connectedProfileBox.autoRun !== false && (connectedProfileBox as any).enableAutoRun !== false
              : true;

            if (!isTabGroupAutoRun || !isBoxAutoRun || !isProfileAutoRun) {
              console.log(
                `[Workflow] Tab Group [${groupName}] Auto-Run is OFF (tabGroupAutoRun=${isTabGroupAutoRun}, boxAutoRun=${isBoxAutoRun}, profileAutoRun=${isProfileAutoRun}). Skipping browser execution during automated workflow run.`
              );
              updateBranchNodes(
                [tabGroupNodeId],
                [],
                [],
                `⏸️ [${groupName}] Auto-Run is Off (Manual click). Skipped.`
              );
              await delay(200);
              return true;
            }

            const profId = connectedProfileBox?.browserProfileId || (box as any).browserProfileId;
            const profKey = connectedProfileBox?.browserProfileKey || connectedProfileBox?.browserProfileName || (box as any).browserProfileKey || '';
            const profName = connectedProfileBox?.title || connectedProfileBox?.browserProfileName || '';

            const targetTabId = (connectedTabGroupBox as any)?.browserTabId || (box as any).browserTabId || (box as any).browserPromptTabId || (box as any).browserGenerateTabId || '';

            if (connectedTabGroupBox?.id) executedTabGroupIds.push(connectedTabGroupBox.id);
            if (connectedProfileBox?.id) executedProfileIds.push(connectedProfileBox.id);

            // ── Step 1: External Browser Node ──
            updateBranchNodes(
              [],
              [box.id],
              [],
              `🌐 Connecting to External Browser Engine [${box.title || 'External Browser'}]...`,
              { stepIndex: 4, propertyId: propId }
            );
            await delay(450);
            if (isRunStopped(myRunId) || branchFatalError) return false;

            // ── Step 2: Chrome Profile Node ──
            if (connectedProfileBox) {
              updateBranchNodes(
                [box.id],
                [connectedProfileBox.id],
                [box.id],
                `👤 Connecting to Chrome Profile [${profName}]...`
              );
              try {
                await openBrowserProfile(profId, profKey);
              } catch (pErr) {
                console.warn('Profile open warning:', pErr);
              }
              if (isRunStopped(myRunId) || branchFatalError) return false;
              await delay(600);
              if (isRunStopped(myRunId) || branchFatalError) return false;
            }

            // ── Step 3: Chrome Tab Group Node ──
            updateBranchNodes(
              [box.id, ...(connectedProfileBox ? [connectedProfileBox.id] : [])],
              [tabGroupNodeId],
              [box.id, ...(connectedProfileBox ? [connectedProfileBox.id] : [])],
              `📂 Opening Tab Group [${groupName}]...`
            );

            let targetUrls = connectedTabGroupBox?.browserGroupTabUrls ||
              ((connectedTabGroupBox as any)?._liveGroupTabs || []).map((t: any) => t.url).filter(Boolean) ||
              (box as any).browserGroupTabUrls;

            if (!targetUrls || targetUrls.length === 0) {
              try {
                const fetched = await fetchTabGroups(profId, profKey, profName);
                if (isRunStopped(myRunId) || branchFatalError) return false;
                const m = fetched.find((g) => g.name.toLowerCase() === groupName.toLowerCase());
                if (m && m.tabs && m.tabs.length > 0) {
                  targetUrls = m.tabs.map((t) => t.url).filter(Boolean);
                }
              } catch (e) {}
            }
            if (isRunStopped(myRunId) || branchFatalError) return false;

            if (!targetUrls || targetUrls.length === 0) {
              targetUrls = [
                'https://chatgpt.com/',
                'https://chatgpt.com/',
                'https://chatgpt.com/',
                'https://chatgpt.com/',
              ];
            }

            const isStagingGroup = groupName.toLowerCase().includes('hero') || groupName.toLowerCase().includes('stage');
            const isEnhanceGroup = groupName.toLowerCase().includes('enhance') || !isStagingGroup;
            const isDirectStagingGroup =
              (connectedTabGroupBox as any)?.stagingMode === 'direct_tab2' ||
              (connectedTabGroupBox as any)?.skipTab1 === true ||
              (box as any).stagingMode === 'direct_tab2' ||
              (box as any).skipTab1 === true ||
              (connectedTabGroupBox as any)?.workerTabCount === 1 ||
              (box as any).workerTabCount === 1;

            const tabMode = ((connectedTabGroupBox as any)?.workerTabMode || (connectedTabGroupBox as any)?.boxConfig?.workerTabMode || (box as any).workerTabMode || 'existing_tabs') as 'existing_tabs' | 'new_tabs';
            const explicitBoxCount = (connectedTabGroupBox as any)?.workerTabCount || (connectedTabGroupBox as any)?.boxConfig?.workerTabCount || (box as any).workerTabCount;
            const workerCount = (
              explicitBoxCount != null
                ? Math.max(1, parseInt(explicitBoxCount, 10))
                : (isStagingGroup ? (isDirectStagingGroup ? 1 : 2) : 4)
            ) as number;
            const reuseSession = ((connectedTabGroupBox as any)?.reuseSessionTabs ?? (connectedTabGroupBox as any)?.boxConfig?.reuseSessionTabs ?? (box as any).reuseSessionTabs ?? true) as boolean;

            if (targetUrls && targetUrls.length > workerCount) {
              targetUrls = targetUrls.slice(0, workerCount);
            }

            try {
              if (isRunStopped(myRunId) || branchFatalError) return false;
              await focusBrowserTabGroup({
                profileId: profId,
                profileKey: profKey,
                groupName: groupName,
                tabId: targetTabId,
                groupTabUrls: targetUrls,
                url: targetUrls?.[0],
                tabMode: tabMode,
                workerCount: workerCount,
                reuseSessionTabs: reuseSession,
                force: true,
              });
              if (isRunStopped(myRunId) || branchFatalError) return false;

              // Actively verify and wait until Chrome and selected tab group are verified open in browser
              const readyResult = await waitForBrowserTabsReady({
                profileKey: profKey,
                groupName: groupName,
                expectedUrls: targetUrls,
                tabMode: tabMode,
                workerCount: workerCount,
                maxWaitMs: 3000,
                shouldCancel: () => isRunStopped(myRunId) || branchFatalError,
                signal,
                onProgress: (msg) => {
                  updateBranchNodes([], [tabGroupNodeId], [], msg);
                },
              });
              if (isRunStopped(myRunId) || branchFatalError) return false;

              if (readyResult.verified) {
                updateBranchNodes(
                  [],
                  [tabGroupNodeId],
                  [],
                  `✓ Tab Group [${groupName}] (${workerCount} ${workerCount === 1 ? 'Tab' : 'Tabs'}) confirmed active in browser [${profName}]!`
                );
                await delay(500);
                if (isRunStopped(myRunId) || branchFatalError) return false;
              }
            } catch (openErr) {
              if (isRunStopped(myRunId) || branchFatalError) return false;
              console.warn('Could not auto-open Chrome profile and tab group:', openErr);
            }

            if (isRunStopped(myRunId) || branchFatalError) return false;

            const runEnhance = isEnhanceGroup && imageList.length > 0 && isTabGroupEnabled;
            const runStaging = isStagingGroup && isTabGroupEnabled;

            if (isEnhanceGroup && imageList.length === 0 && isTabGroupEnabled) {
              updateBranchNodes(
                [],
                [tabGroupNodeId],
                [],
                `⚠️ [${groupName}] Tab group open in Chrome. (0 photos to enhance)`
              );
              await delay(800);
              if (isRunStopped(myRunId) || branchFatalError) return false;
            }

            // ── PHASE 1: PHOTO ENHANCEMENT ACROSS 4 TABS (Enhance IMG) ──
            if (runEnhance) {
              if (isRunStopped(myRunId) || branchFatalError) return false;

              // Filter effective images to enhance based on Tab Group configuration
              let targetImages = imageList;
              const tabGroupImgSourceMode =
                connectedTabGroupBox?.imageSourceMode || (box as any).imageSourceMode || 'all';
              const tabGroupSelectedIndices: number[] =
                connectedTabGroupBox?.selectedImageIndices || (box as any).selectedImageIndices || [];

              if (tabGroupImgSourceMode === 'hero_only') {
                targetImages = imageList.slice(0, 1);
              } else if (
                (tabGroupImgSourceMode === 'selected' ||
                  (tabGroupSelectedIndices.length > 0 && tabGroupSelectedIndices.length < imageList.length)) &&
                tabGroupSelectedIndices.length > 0
              ) {
                targetImages = imageList.filter((_img, i) =>
                  tabGroupSelectedIndices.includes(i + 1)
                );
                if (targetImages.length === 0) {
                  targetImages = imageList.slice(0, 1);
                }
              }

              const totalImages = targetImages.length;
              const extPhotosMap: Record<number, string> = {};
              targetImages.forEach((img, idx) => {
                const origPos = imageList.indexOf(img);
                const pos = origPos >= 0 ? origPos : idx;
                extPhotosMap[pos] = img.stored_url || img.source_url;
              });

              const enhancePrompt = resolvePromptForBrowserNode(box, {
                title: propName,
                width: (box as any).outputWidth || (box as any).targetWidth || 1080,
                height: (box as any).outputHeight || (box as any).targetHeight || 1350,
              });

              const rawImgs = targetImages.map((img, i) => {
                const origPos = imageList.indexOf(img);
                const pos = origPos >= 0 ? origPos : i;
                return {
                  index: i + 1,
                  original_position: pos + 1,
                  source_url: img.source_url || img.stored_url,
                  stored_url: img.stored_url || img.source_url,
                  local_path: (img as any).local_path || '',
                  sha256: (img as any).sha256 || '',
                  width: (box as any).outputWidth || (box as any).targetWidth || 1080,
                  height: (box as any).outputHeight || (box as any).targetHeight || 1350,
                  resolved_prompt: enhancePrompt,
                };
              });

              const { existingPhotosMap, missingImgs } = await filterMissingEnhanceImages(
                rawImgs,
                propId,
                localCtx.listingCode || initialRunListingCode
              );
              if (Object.keys(existingPhotosMap).length > 0) {
                Object.assign(extPhotosMap, existingPhotosMap);
                emitEnhanced((prev) => ({ ...prev, ...extPhotosMap }));
                localCtx.localWatermarkedMap = { ...localCtx.localWatermarkedMap, ...extPhotosMap };
                syncLocalCtxToGlobal();
              }

              if (missingImgs.length === 0 && rawImgs.length > 0) {
                updateBranchNodes(
                  [tabGroupNodeId],
                  [],
                  [tabGroupNodeId, ...(connectedProfileBox?.id ? [connectedProfileBox.id] : []), box.id],
                  `✓ Already downloaded: all ${rawImgs.length} enhanced photos ready [${groupName}]`
                );
              } else {
              const targetBatchImgs = missingImgs.length > 0 ? missingImgs : rawImgs;
              const targetBatchTotal = targetBatchImgs.length;
              const queuePayload = {
                property_id: propId,
                property_name: propName,
                prompt_template_text: enhancePrompt,
                prompt_template_id: (box as any).browserPromptTemplateKey || getPersistedPromptKey() || 'photo_retouch',
                images: targetBatchImgs,
                processing_mode: (box as any).browserProcessingMode || 'chrome_assisted',
                lane_id: (box as any).browserLaneKey || 'lane-1',
                output_width: (box as any).outputWidth || (box as any).targetWidth || 1080,
                output_height: (box as any).outputHeight || (box as any).targetHeight || 1350,
                strict_preservation_active: (box as any).strictPreservationActive !== false,
                property_metadata: {
                  listing_code: localCtx.listingCode || initialRunListingCode,
                },
              };

              try {
                await createBatchImageQueue(queuePayload);
                if (isRunStopped(myRunId) || branchFatalError) {
                  await stopAutomation().catch(() => {});
                  return false;
                }
                await startImageQueue(propId);
              } catch (e) {
                console.warn('External browser queue start notice:', e);
              }
              if (isRunStopped(myRunId) || branchFatalError) {
                await stopAutomation().catch(() => {});
                return false;
              }

              updateBranchNodes(
                [],
                [box.id],
                [],
                `⚡ Phase 1: Distributing ${totalImages} images across ${workerCount} ChatGPT tabs [${groupName}]...`
              );

              try {
                await startAutomation({
                  property_id: propId,
                  listing_code: localCtx.listingCode || initialRunListingCode,
                  profile_key: profKey,
                  group_name: groupName,
                  tab_ids: Array.from({ length: workerCount }, (_, i) => i + 1),
                  tab_mode: tabMode,
                  worker_count: workerCount,
                  reuse_session_tabs: reuseSession,
                });
              } catch (autoErr) {
                console.warn('Automation start error:', autoErr);
              }
              if (isRunStopped(myRunId) || branchFatalError) {
                await stopAutomation().catch(() => {});
                return false;
              }

              let pollAttempts = 0;
              const maxPollAttempts = 150;
              let isDone = false;

              while (!isDone && pollAttempts < maxPollAttempts) {
                if (isRunStopped(myRunId) || branchFatalError) {
                  await stopAutomation().catch(() => {});
                  return false;
                }
                pollAttempts++;
                await delay(2000);
                if (isRunStopped(myRunId) || branchFatalError) {
                  await stopAutomation().catch(() => {});
                  return false;
                }

                try {
                  const queueJobs = await fetchImageQueue(propId);
                  if (isRunStopped(myRunId) || branchFatalError) {
                    await stopAutomation().catch(() => {});
                    return false;
                  }
                  const status = await getAutomationStatus();
                  if (isRunStopped(myRunId) || branchFatalError) {
                    await stopAutomation().catch(() => {});
                    return false;
                  }

                  let completedCount = 0;
                  if (queueJobs && queueJobs.length > 0) {
                    queueJobs.forEach((job) => {
                      const isJobDone = job.status === 'COMPLETED' || (job.status as string) === 'completed' || (job as any).is_completed;
                      const resUrl = job.output_file_url || (job as any).result_file_url;
                      if (isJobDone && resUrl) {
                        completedCount++;
                        const pos = (job.original_position || 1) - 1;
                        extPhotosMap[pos] = resUrl;
                      }
                    });
                  }

                  if (status && status.completed !== undefined) {
                    completedCount = Math.max(completedCount, status.completed);
                  }

                  emitEnhanced((prev) => ({ ...prev, ...extPhotosMap }));
                  localCtx.localWatermarkedMap = { ...localCtx.localWatermarkedMap, ...extPhotosMap };
                  syncLocalCtxToGlobal();

                  updateBranchNodes(
                    [box.id],
                    [tabGroupNodeId],
                    [],
                    `⚡ Phase 1: Enhancing images across 4 ChatGPT tabs: ${completedCount}/${totalImages} completed...`
                  );

                  if (completedCount >= targetBatchTotal || (status && !status.is_running && (status.completed || 0) >= targetBatchTotal)) {
                    isDone = true;
                    break;
                  }
                } catch (pollErr) {
                  console.warn('Enhancement status check warning:', pollErr);
                }
              }

              if (isRunStopped(myRunId) || branchFatalError) {
                await stopAutomation().catch(() => {});
                return false;
              }

              updateBranchNodes(
                [tabGroupNodeId],
                [],
                [tabGroupNodeId, ...(connectedProfileBox?.id ? [connectedProfileBox.id] : []), box.id],
                `✓ Phase 1 complete: All ${totalImages} images enhanced and downloaded!`
              );
              await delay(600);
              if (isRunStopped(myRunId) || branchFatalError) return false;

              emitEnhanced((prev) => ({ ...prev, ...extPhotosMap }));
              localCtx.localWatermarkedMap = { ...localCtx.localWatermarkedMap, ...extPhotosMap };
              syncLocalCtxToGlobal();
              }
            }

            // ── PHASE 2: STAGING & AD CREATION (2 TABS e.g. FB Hero) ──
            if (runStaging) {
              if (isRunStopped(myRunId) || branchFatalError) return false;
              const stagingBox: any = connectedTabGroupBox || box;
              const stagingGroupTarget = stagingBox.stagingGroupName || (box as any).stagingGroupName || groupName || 'FB Hero';

              // Resolve Condo Name AI Box (wait briefly if parallel Content branch is still generating it)
              const targetCondoAiBoxId =
                stagingBox.condoNameAiBoxId ||
                (box as any).condoNameAiBoxId ||
                contentBranchBoxes.find(
                  (b: any) =>
                    b.enabled !== false &&
                    (b.title?.toLowerCase().includes('condo') || b.title?.toLowerCase().includes('name'))
                )?.id;

              if (targetCondoAiBoxId && contentEnabled) {
                const condoBoxObj = contentBranchBoxes.find((b: any) => b.id === targetCondoAiBoxId);
                if (condoBoxObj && condoBoxObj.enabled !== false) {
                  let waitCondoTicks = 0;
                  while (!generatedOutputsMap[targetCondoAiBoxId] && waitCondoTicks < 40 && !branchFatalError && !isRunStopped(myRunId)) {
                    await delay(400);
                    waitCondoTicks++;
                  }
                }
              }

              const aiExtractedCondo =
                targetCondoAiBoxId && generatedOutputsMap[targetCondoAiBoxId]
                  ? extractCleanCondoNameFromAiText(generatedOutputsMap[targetCondoAiBoxId])
                  : '';

              const effectiveCondoName =
                aiExtractedCondo ||
                stagingBox.browserCondoName ||
                (box as any).browserCondoName ||
                propName;

              // Also resolve upstream AI prompt if promptSourceMode is upstream_ai
              const targetPromptAiId =
                stagingBox.selectedUpstreamAiId ||
                (box as any).selectedUpstreamAiId ||
                contentBranchBoxes.find((b: any) => b.title?.toLowerCase().includes('hero') || b.title?.toLowerCase().includes('prompt'))?.id;

              if (targetPromptAiId && contentEnabled) {
                const promptBoxObj = contentBranchBoxes.find((b: any) => b.id === targetPromptAiId);
                if (promptBoxObj && promptBoxObj.enabled !== false) {
                  let waitPromptTicks = 0;
                  while (!generatedOutputsMap[targetPromptAiId] && waitPromptTicks < 40 && !branchFatalError && !isRunStopped(myRunId)) {
                    await delay(400);
                    waitPromptTicks++;
                  }
                } else if (promptBoxObj && !generatedOutputsMap[targetPromptAiId] && (rawCaption || primaryCopy)) {
                  // If the linked AI Generator Node (e.g. FB Hero Prompt) is selected in Direct Mode but disabled on canvas, generate its prompt on the fly so Direct Mode has the real property prompt!
                  try {
                    const resolvedDirect = resolveBoxPromptAndModel(promptBoxObj, cfg, isTextFormatAIBox(promptBoxObj));
                    const generatedPrompt = await requestAIGeneration({
                      provider: resolvedDirect.aiProvider,
                      model: resolvedDirect.aiModel,
                      template_id: promptBoxObj.templateId || '',
                      template_name: promptBoxObj.title || 'FB Hero Prompt',
                      template_text: resolvedDirect.promptToUse || promptBoxObj.templateText || '',
                      raw_content: rawCaption || primaryCopy,
                      custom_prompt: resolvedDirect.effectiveCustomPrompt || promptBoxObj.customPrompt || '',
                    }, signal);
                    if (generatedPrompt) {
                      generatedOutputsMap[targetPromptAiId] = generatedPrompt;
                      localCtx.generatedOutputsMap[targetPromptAiId] = generatedPrompt;
                      emitAiOutputs((prev) => ({ ...prev, [targetPromptAiId]: generatedPrompt }));
                      syncLocalCtxToGlobal();
                    }
                  } catch {}
                }
              }

              const initialPrompt =
                (targetPromptAiId && generatedOutputsMap[targetPromptAiId]) ||
                resolvePromptForBrowserNode(stagingBox, {
                  title: effectiveCondoName,
                  width: stagingBox.outputWidth || (box as any).outputWidth || (box as any).targetWidth || 1080,
                  height: stagingBox.outputHeight || (box as any).outputHeight || (box as any).targetHeight || 1350,
                });
              const useRefImg = stagingBox.useReferenceImage !== false && (box as any).useReferenceImage !== false;
              const resolvedRefImage = useRefImg
                ? (stagingBox.referenceImage ||
                   (box as any).referenceImage ||
                   getPersistedReferenceImage(connectedTabGroupBox?.id) ||
                   (await loadPersistedReferenceImageAsync(connectedTabGroupBox?.id)) ||
                   null)
                : null;

              const isTikTokTarget = (stagingGroupTarget || '').toLowerCase().includes('tiktok') || (stagingBox.title || '').toLowerCase().includes('tiktok');
              const isBoltHavenTarget = (stagingGroupTarget || '').toLowerCase().includes('bolt') || (stagingBox.title || '').toLowerCase().includes('bolt');
              const isDotTarget = (stagingGroupTarget || '').toLowerCase().includes('dot') || (stagingBox.title || '').toLowerCase().includes('dot');
              const calculatedHeroPrefix = isTikTokTarget ? (isBoltHavenTarget ? 'bolthaven_tiktok_hero' : (isDotTarget ? 'dot_tiktok_hero' : 'tiktok_hero')) : 'fb_hero';

              const existingHero = await checkExistingHeroDownload({
                nodeId: tabGroupNodeId,
                groupName: stagingGroupTarget,
                condoName: effectiveCondoName,
                listingCode: localCtx.listingCode || initialRunListingCode,
                signal,
              });
              if (existingHero?.url) {
                try {
                  const nodeHeroPayload = {
                    url: existingHero.url,
                    fileName: existingHero.fileName,
                    condoName: existingHero.condoName || projName,
                    nodeId: tabGroupNodeId,
                    groupName: stagingGroupTarget,
                    formatId: editingFormat.id,
                    timestamp: Date.now(),
                  };
                  if (!isTikTokTarget) {
                    writeScopedHeroImage(editingFormat.id, tabGroupNodeId, nodeHeroPayload);
                  } else {
                    localStorage.setItem(getScopedHeroImageKey(editingFormat.id, tabGroupNodeId), JSON.stringify(nodeHeroPayload));
                  }
                  dispatchScopedHeroUpdated(editingFormat.id, nodeHeroPayload);
                } catch {}
                updateBranchNodes(
                  [tabGroupNodeId],
                  [],
                  [tabGroupNodeId, ...(connectedProfileBox?.id ? [connectedProfileBox.id] : []), box.id],
                  `✓ Hero image already downloaded in [${stagingGroupTarget}]!`
                );
              } else {
              updateBranchNodes(
                [],
                [tabGroupNodeId],
                [],
                isDirectStagingGroup
                  ? `🚀 Direct Mode (1 Tab): Opening browser & attaching images (${effectiveCondoName}) + Prompt in [${stagingGroupTarget}]...`
                  : `🚀 2-Stage Mode (2 Tabs): Pasting & generating prompt for ${effectiveCondoName} in [${stagingGroupTarget}]...`
              );

              try {
                await fetch('http://127.0.0.1:9224/start-two-stage-staging', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    profile_key: profKey,
                    group_name: stagingGroupTarget,
                    node_id: stagingBox.id,
                    prefix: calculatedHeroPrefix,
                    condo_name: effectiveCondoName,
                    initial_prompt: initialPrompt,
                    reference_image: resolvedRefImage,
                    condo_images: stagingBox.condoImages || [],
                    enhanced_images: (stagingBox as any).enhancedImages || [],
                    target_folder: stagingBox.targetFolder || (box as any).targetFolder || localStorage.getItem('bolthaven_condo_target_folder') || '',
                    use_condo_images: stagingBox.useCondoImages !== false && (box as any).useCondoImages !== false,
                    use_reference_image: useRefImg,
                    skip_tab1: isDirectStagingGroup,
                    tab_mode: tabMode,
                    worker_count: isDirectStagingGroup ? 1 : 2,
                    reuse_session_tabs: reuseSession,
                  }),
                  signal,
                });
                if (isRunStopped(myRunId) || branchFatalError) {
                  await stopAutomation().catch(() => {});
                  return false;
                }

                let twoStageDone = false;
                let attempts = 0;
                while (!twoStageDone && attempts < 180) {
                  if (isRunStopped(myRunId) || branchFatalError) {
                    await stopAutomation().catch(() => {});
                    return false;
                  }
                  attempts++;
                  await delay(2000);
                  if (isRunStopped(myRunId) || branchFatalError) {
                    await stopAutomation().catch(() => {});
                    return false;
                  }
                  try {
                    const pollParams = new URLSearchParams();
                    if (tabGroupNodeId) pollParams.set('node_id', tabGroupNodeId);
                    if (stagingGroupTarget) pollParams.set('group', stagingGroupTarget);
                    if (effectiveCondoName) pollParams.set('condo', effectiveCondoName);
                    const st = await fetch(`http://127.0.0.1:9224/two-stage-status?${pollParams.toString()}`, { signal }).then((r) => r.json());
                    if (isRunStopped(myRunId) || branchFatalError) {
                      await stopAutomation().catch(() => {});
                      return false;
                    }
                    if (st && st.state) {
                      if (st.state.step === 'stopped') {
                        return false;
                      } else if (st.state.step === 'stage1_running') {
                        updateBranchNodes([], [tabGroupNodeId], [], `⏳ Tab 1: Generating & extracting prompt copy...`);
                      } else if (st.state.step === 'stage1_completed') {
                        updateBranchNodes(
                          [],
                          [tabGroupNodeId],
                          [],
                          isDirectStagingGroup
                            ? `⚡ Direct Mode (1 Tab): Prompt ready, attaching images...`
                            : `✓ Tab 1 prompt extracted! Switching to Tab 2...`
                        );
                      } else if (st.state.step === 'stage2_running') {
                        updateBranchNodes([], [tabGroupNodeId], [], st.state.message || `🖼️ Attaching images & Prompt...`);
                      } else if (st.state.step === 'generating_image') {
                        updateBranchNodes([], [tabGroupNodeId], [], st.state.message || `🎨 Generating Hero Image in ChatGPT...`);
                      } else if (st.state.step === 'downloading_image') {
                        updateBranchNodes([], [tabGroupNodeId], [], st.state.message || `⬇️ Downloading generated Hero Image...`);
                      } else if (st.state.step === 'completed') {
                        twoStageDone = true;
                        const heroResultUrl = st.state.downloaded_image_url || st.state.downloaded_data_url || st.state.result_url;
                        if (heroResultUrl) {
                          try {
                            const nodeHeroPayload = {
                              url: heroResultUrl,
                              fileName: st.state.downloaded_file || '',
                              filePath: st.state.downloaded_file_path || '',
                              condoName: st.state.condo_name || projName,
                              createdAt: new Date().toISOString(),
                              nodeId: tabGroupNodeId,
                              groupName: stagingGroupTarget,
                              formatId: editingFormat.id,
                              timestamp: Date.now(),
                            };
                            if (!isTikTokTarget) {
                              writeScopedHeroImage(editingFormat.id, tabGroupNodeId, nodeHeroPayload);
                            } else {
                              localStorage.setItem(getScopedHeroImageKey(editingFormat.id, tabGroupNodeId), JSON.stringify(nodeHeroPayload));
                            }
                            dispatchScopedHeroUpdated(editingFormat.id, nodeHeroPayload);
                          } catch (e) {}
                        }
                        updateBranchNodes(
                          [tabGroupNodeId],
                          [],
                          [tabGroupNodeId, ...(connectedProfileBox?.id ? [connectedProfileBox.id] : []), box.id],
                          `✓ Complete: Hero Image generated & downloaded in [${stagingGroupTarget}]!`
                        );
                      } else if (st.state.step === 'error') {
                        break;
                      }
                    }
                  } catch (e) {
                    if (isRunStopped(myRunId) || branchFatalError) return false;
                  }
                }
              } catch (twoStageErr: any) {
                if (isRunStopped(myRunId) || branchFatalError) return false;
                console.warn('Two-stage staging execution error:', twoStageErr);
              }
              }
            }
            return true;
          };

          // Run every enabled profile in parallel; inside one profile, run its enabled tab groups in order.
          const profileResults = await Promise.all(
            enabledProfiles.map(async (profileBox: any, pIdx: number) => {
              const profileTabGroups: any[] = (cfg.aiBoxes || []).filter(
                (b: any) =>
                  areBoxesConnected(profileBox.id, b.id) &&
                  (isChromeTabGroupAIBox(b) || (b as any).processType === 'chrome_tab_group') &&
                  b.enabled !== false
              );
              const targets: any[] = profileTabGroups.length > 0
                ? profileTabGroups
                : (cfg.aiBoxes || []).filter(
                    (b: any) =>
                      areBoxesConnected(box.id, b.id) &&
                      (isChromeTabGroupAIBox(b) || (b as any).processType === 'chrome_tab_group') &&
                      b.enabled !== false
                  );
              if (targets.length === 0) return true;
              // Unique queue id per profile so parallel profiles never share one image queue
              const profilePropId = enabledProfiles.length > 1 ? `${propIdBase}-p${pIdx + 1}` : propIdBase;
              for (const tg of targets) {
                if (isRunStopped(myRunId) || branchFatalError) return false;
                const ok = await runBrowserTarget(profileBox, tg, profilePropId);
                if (!ok) return false;
              }
              return true;
            })
          );
          if (profileResults.some((r) => !r)) return false;
        } else if (isInsiteBrowser) {
          // ── INSITE IN-APP MULTI-TAB BROWSER EXECUTION (Zero External Chrome Windows) ──
          const insiteBridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
          if (!insiteBridge?.insiteTabsRunEnhance || !insiteBridge?.insiteTabsRunHero) {
            updateBranchNodes(
              [],
              [box.id],
              [],
              `⚠️ Insite Browser [${box.title || 'Insite'}] requires BoltHaven Electron Desktop App.`
            );
            return false;
          }

          const propName = projName || (propData as any)?.project_name || 'Featured Property Listing';
          const areBoxesConnected = (idA: string, idB: string) =>
            (cfg.connections || []).some(
              (c: any) => (c.fromNodeId === idA && c.toNodeId === idB) || (c.fromNodeId === idB && c.toNodeId === idA)
            );

          const enabledInsiteProfiles: any[] = (cfg.aiBoxes || []).filter(
            (b: any) =>
              areBoxesConnected(box.id, b.id) &&
              (isInsiteProfileBox(b) || (b as any).processType === 'insite_profile' || (b as any).processType === 'chrome_profile') &&
              b.enabled !== false
          );
          if (enabledInsiteProfiles.length === 0) {
            return true;
          }

          const runInsiteTarget = async (connectedProfileBox: any, connectedTabGroupBox: any): Promise<boolean> => {
            const isTabGroupEnabled = connectedTabGroupBox ? connectedTabGroupBox.enabled !== false : true;
            const groupName = connectedTabGroupBox?.browserGroupName || connectedTabGroupBox?.title || 'Enhance IMG';
            const tabGroupNodeId: string = connectedTabGroupBox?.id || box.id;

            if (!isTabGroupEnabled) {
              updateBranchNodes([], [tabGroupNodeId], [], `⏸️ [${groupName}] is disabled. Skipped.`);
              return true;
            }

            const isTabGroupAutoRun = connectedTabGroupBox
              ? (connectedTabGroupBox.autoRun === true || (connectedTabGroupBox as any).enableAutoRun === true)
              : (box.autoRun === true || (box as any).enableAutoRun === true);
            const isBoxAutoRun = box.autoRun !== false && (box as any).enableAutoRun !== false;
            const isProfileAutoRun = connectedProfileBox
              ? connectedProfileBox.autoRun !== false && (connectedProfileBox as any).enableAutoRun !== false
              : true;
            if (!isTabGroupAutoRun || !isBoxAutoRun || !isProfileAutoRun) {
              updateBranchNodes([tabGroupNodeId], [], [], `⏸️ [${groupName}] Auto-Run is Off (Manual click). Skipped.`);
              return true;
            }

            const profKey = connectedProfileBox?.browserProfileKey || connectedProfileBox?.browserProfileName || 'default';
            const profName = connectedProfileBox?.title || connectedProfileBox?.browserProfileName || profKey;
            if (connectedTabGroupBox?.id) executedTabGroupIds.push(connectedTabGroupBox.id);
            if (connectedProfileBox?.id) executedProfileIds.push(connectedProfileBox.id);

            const isStagingGroup = groupName.toLowerCase().includes('hero') || groupName.toLowerCase().includes('stage') || (connectedTabGroupBox as any)?.tabGroupMode === 'generate';
            const isEnhanceGroup = !isStagingGroup;
            const isDirectStagingGroup =
              (connectedTabGroupBox as any)?.stagingMode === 'direct_tab2' ||
              (connectedTabGroupBox as any)?.skipTab1 === true ||
              (connectedTabGroupBox as any)?.workerTabCount === 1;
            const workerCount = Number((connectedTabGroupBox as any)?.workerTabCount || (isStagingGroup ? (isDirectStagingGroup ? 1 : 2) : 4));
            const autoDeleteChat = Boolean((connectedTabGroupBox as any)?.autoNewChatAndDelete);
            const reuseTabs = !autoDeleteChat && (connectedTabGroupBox as any)?.reuseSessionTabs !== false && (connectedTabGroupBox as any)?.workerTabMode !== 'new_tabs';
            let targetUrls: string[] = [];
            if (reuseTabs) {
              try {
                const memTabs = await fetchMemorizedTabs(groupName, profKey);
                if (Array.isArray(memTabs) && memTabs.length > 0) {
                  targetUrls = memTabs.map((t) => t.url).filter(Boolean);
                }
              } catch {}
            }
            if (targetUrls.length === 0) {
              targetUrls = (connectedTabGroupBox?.browserGroupTabUrls || []).filter(Boolean);
            }
            if (targetUrls.length === 0 || !reuseTabs) targetUrls = Array(workerCount).fill('https://chatgpt.com/');
            else if (targetUrls.length > workerCount) targetUrls = targetUrls.slice(0, workerCount);
            while (targetUrls.length < workerCount) targetUrls.push('https://chatgpt.com/');

            if (isEnhanceGroup && imageList.length > 0) {
              let targetImages = imageList;
              const imgMode = connectedTabGroupBox?.imageSourceMode || 'all';
              const selIndices: number[] = connectedTabGroupBox?.selectedImageIndices || [];
              if (imgMode === 'hero_only') targetImages = imageList.slice(0, 1);
              else if (selIndices.length > 0 && selIndices.length < imageList.length) {
                targetImages = imageList.filter((_img, i) => selIndices.includes(i + 1));
                if (targetImages.length === 0) targetImages = imageList.slice(0, 1);
              }
              const enhancePrompt = resolvePromptForBrowserNode(connectedTabGroupBox || box, {
                title: propName,
                width: (connectedTabGroupBox as any)?.outputWidth || 1080,
                height: (connectedTabGroupBox as any)?.outputHeight || 1350,
              });
              const rawImgs = targetImages.map((img, i) => ({
                index: i + 1,
                original_position: (imageList.indexOf(img) >= 0 ? imageList.indexOf(img) : i) + 1,
                url: img.stored_url || img.source_url,
                source_url: img.source_url || img.stored_url,
                stored_url: img.stored_url || img.source_url,
                resolved_prompt: enhancePrompt,
              }));
              const activeCode = localCtx.listingCode || initialRunListingCode;
              const { existingPhotosMap, missingImgs } = await filterMissingEnhanceImages(rawImgs, propId, activeCode);
              if (Object.keys(existingPhotosMap).length > 0) {
                emitEnhanced((prev) => ({ ...prev, ...existingPhotosMap }));
                localCtx.localWatermarkedMap = { ...localCtx.localWatermarkedMap, ...existingPhotosMap };
                syncLocalCtxToGlobal();
              }
              if (missingImgs.length === 0) {
                updateBranchNodes(
                  [tabGroupNodeId],
                  [],
                  [tabGroupNodeId, connectedProfileBox.id, box.id],
                  `✓ All ${rawImgs.length} enhanced photos already downloaded [${groupName}]`
                );
                return true;
              }
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('bave_open_insite_tabs', {
                  detail: {
                    formatId: editingFormat.id,
                    profileKey: profKey,
                    profileName: profName,
                    groupName,
                    boxId: tabGroupNodeId,
                    boxLabel: connectedTabGroupBox?.title || groupName,
                    managedByCaller: true,
                    tabUrls: targetUrls,
                    workerCount,
                    minimized: false,
                  },
                }));
              }
              updateBranchNodes(
                [],
                [box.id, connectedProfileBox.id, tabGroupNodeId],
                [],
                `🌐 Running [${groupName}] inside Insite Browser (${workerCount} tabs)...`
              );
              const res = await insiteBridge.insiteTabsRunEnhance({
                profileKey: profKey,
                profileName: profName,
                groupName,
                nodeId: tabGroupNodeId,
                boxId: tabGroupNodeId,
                boxLabel: connectedTabGroupBox?.title || groupName,
                canvasId: editingFormat.id,
                tabUrls: targetUrls,
                workerCount,
                images: missingImgs,
                prompt: enhancePrompt,
                listingCode: activeCode,
                reuseSessionTabs: reuseTabs,
                autoDeleteChat,
              });
              if (isRunStopped(myRunId) || branchFatalError) return false;
              if (res?.photosMap && Object.keys(res.photosMap).length > 0) {
                emitEnhanced((prev) => ({ ...prev, ...res.photosMap }));
                localCtx.localWatermarkedMap = { ...localCtx.localWatermarkedMap, ...res.photosMap };
                syncLocalCtxToGlobal();
              }
              if (autoDeleteChat && res?.ok && res?.allTabsClosed && typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('bave_close_insite_tabs', { detail: { formatId: editingFormat.id } }));
              }
              if (!res?.ok && !res?.photosMap) {
                setExecutionState((prev) => ({
                  ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
                  activeNodeIds: (prev?.activeNodeIds || []).filter((x) => x !== tabGroupNodeId),
                  failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), tabGroupNodeId])),
                  hasError: true,
                  currentStepMessage: `❌ Insite Enhance failed [${groupName}]: ${res?.error || 'Download failed'}`,
                }));
                return false;
              }
              updateBranchNodes(
                [tabGroupNodeId],
                [],
                [tabGroupNodeId, connectedProfileBox.id, box.id],
                `✓ Insite Enhance complete (${res?.completed || 0}/${missingImgs.length}) [${groupName}]`
              );
            } else if (isStagingGroup) {
              const targetCondoAiBoxId = (connectedTabGroupBox as any)?.condoNameAiBoxId;
              const aiExtractedCondo = targetCondoAiBoxId && generatedOutputsMap[targetCondoAiBoxId]
                ? extractCleanCondoNameFromAiText(generatedOutputsMap[targetCondoAiBoxId])
                : '';
              const effectiveCondoName = aiExtractedCondo || (connectedTabGroupBox as any)?.browserCondoName || propName;
              const activeCode = localCtx.listingCode || initialRunListingCode;
              const existingHero = await checkExistingHeroDownload({
                nodeId: tabGroupNodeId,
                groupName,
                condoName: effectiveCondoName,
                listingCode: activeCode,
                signal,
              });
              if (existingHero?.url) {
                try {
                  const isTkGroup = (groupName || '').toLowerCase().includes('tiktok');
                  const nodeHeroPayload = {
                    url: existingHero.url,
                    fileName: existingHero.fileName,
                    condoName: existingHero.condoName || effectiveCondoName,
                    nodeId: tabGroupNodeId,
                    groupName,
                    formatId: editingFormat.id,
                    timestamp: Date.now(),
                  };
                  if (!isTkGroup) {
                    writeScopedHeroImage(editingFormat.id, tabGroupNodeId, nodeHeroPayload);
                  } else {
                    localStorage.setItem(getScopedHeroImageKey(editingFormat.id, tabGroupNodeId), JSON.stringify(nodeHeroPayload));
                  }
                  dispatchScopedHeroUpdated(editingFormat.id, nodeHeroPayload);
                } catch {}
                updateBranchNodes(
                  [tabGroupNodeId],
                  [],
                  [tabGroupNodeId, connectedProfileBox.id, box.id],
                  `✓ Hero image already downloaded inside Insite [${groupName}]!`
                );
                return true;
              }
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('bave_open_insite_tabs', {
                  detail: {
                    formatId: editingFormat.id,
                    profileKey: profKey,
                    profileName: profName,
                    groupName,
                    boxId: tabGroupNodeId,
                    boxLabel: connectedTabGroupBox?.title || groupName,
                    managedByCaller: true,
                    tabUrls: targetUrls,
                    workerCount,
                    minimized: false,
                  },
                }));
              }
              updateBranchNodes(
                [],
                [box.id, connectedProfileBox.id, tabGroupNodeId],
                [],
                `🌐 Running [${groupName}] inside Insite Browser (${workerCount} tabs)...`
              );
              const targetPromptAiId = (connectedTabGroupBox as any)?.selectedUpstreamAiId;
              const initialPrompt =
                (targetPromptAiId && generatedOutputsMap[targetPromptAiId]) ||
                resolvePromptForBrowserNode(connectedTabGroupBox || box, {
                  title: effectiveCondoName,
                  width: (connectedTabGroupBox as any)?.outputWidth || 1080,
                  height: (connectedTabGroupBox as any)?.outputHeight || 1350,
                });
              const useRefImg = (connectedTabGroupBox as any)?.useReferenceImage !== false;
              const resolvedRefImage = useRefImg
                ? ((connectedTabGroupBox as any)?.referenceImage || getPersistedReferenceImage(connectedTabGroupBox?.id) || (await loadPersistedReferenceImageAsync(connectedTabGroupBox?.id)) || '')
                : '';
              const isTikTokTarget = (groupName || '').toLowerCase().includes('tiktok');
              const isBoltHavenTarget = (groupName || '').toLowerCase().includes('bolt');
              const isDotTarget = (groupName || '').toLowerCase().includes('dot');
              const calculatedHeroPrefix = isTikTokTarget ? (isBoltHavenTarget ? 'bolthaven_tiktok_hero' : (isDotTarget ? 'dot_tiktok_hero' : 'tiktok_hero')) : 'fb_hero';

              const textOutputsForLookup: Record<string, string> = {
                ...generatedOutputsMap,
                'get-content': rawCaption || localCtx.rawCaption || '',
              };
              const dynamicSteps = Array.isArray((connectedTabGroupBox as any)?.imageAttachmentSteps)
                ? (connectedTabGroupBox as any).imageAttachmentSteps
                : [];
              const hasDynamicFolderLookup = dynamicSteps.some(
                (st: any) => st?.enabled !== false && st?.sourceType === 'folder' && st?.folderLookupSourceId && st.folderLookupSourceId !== 'manual'
              );
              const dynamicFolderImgs = (connectedTabGroupBox as any)?.useCondoImages !== false && hasDynamicFolderLookup
                ? await resolveDynamicFolderStepsPhotos(dynamicSteps, textOutputsForLookup, effectiveCondoName)
                : [];
              const condoImgs = (Array.isArray((connectedTabGroupBox as any)?.condoImages) ? (connectedTabGroupBox as any).condoImages : [])
                .map((im: any) => (typeof im === 'string' ? im : (im?.url || im?.data_url || '')))
                .filter(Boolean);
              const fallbackImgs = dynamicFolderImgs.length > 0
                ? dynamicFolderImgs
                : (condoImgs.length > 0 ? condoImgs : imageList.slice(0, 4).map((im) => im.stored_url || im.source_url).filter(Boolean));

              const heroRes = await insiteBridge.insiteTabsRunHero({
                profileKey: profKey,
                profileName: profName,
                groupName,
                nodeId: tabGroupNodeId,
                boxId: tabGroupNodeId,
                boxLabel: connectedTabGroupBox?.title || groupName,
                canvasId: editingFormat.id,
                tabUrls: targetUrls,
                skipTab1: isDirectStagingGroup,
                condoName: effectiveCondoName,
                initialPrompt,
                referenceImage: resolvedRefImage,
                images: fallbackImgs,
                prefix: calculatedHeroPrefix,
                listingCode: activeCode,
                reuseSessionTabs: reuseTabs,
                autoDeleteChat,
              });
              if (isRunStopped(myRunId) || branchFatalError) return false;
              const heroResultUrl = heroRes?.downloaded_image_url || heroRes?.downloaded_data_url;
              if (heroResultUrl) {
                try {
                  const nodeHeroPayload = {
                    url: heroResultUrl,
                    fileName: heroRes?.filename || '',
                    condoName: effectiveCondoName,
                    createdAt: new Date().toISOString(),
                    nodeId: tabGroupNodeId,
                    groupName,
                    formatId: editingFormat.id,
                    timestamp: Date.now(),
                  };
                  if (!isTikTokTarget) {
                    writeScopedHeroImage(editingFormat.id, tabGroupNodeId, nodeHeroPayload);
                  } else {
                    localStorage.setItem(getScopedHeroImageKey(editingFormat.id, tabGroupNodeId), JSON.stringify(nodeHeroPayload));
                  }
                  dispatchScopedHeroUpdated(editingFormat.id, nodeHeroPayload);
                } catch {}
              }
              if (autoDeleteChat && heroRes?.ok && heroRes?.allTabsClosed && typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('bave_close_insite_tabs', { detail: { formatId: editingFormat.id } }));
              }
              if (!heroRes?.ok || !heroResultUrl) {
                setExecutionState((prev) => ({
                  ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
                  activeNodeIds: (prev?.activeNodeIds || []).filter((x) => x !== tabGroupNodeId),
                  failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), tabGroupNodeId])),
                  hasError: true,
                  currentStepMessage: `❌ Insite Hero failed [${groupName}]: ${heroRes?.error || 'Image was not downloaded'}`,
                }));
                return false;
              }
              updateBranchNodes(
                [tabGroupNodeId],
                [],
                [tabGroupNodeId, connectedProfileBox.id, box.id],
                `✓ Complete: Hero Image generated inside Insite [${groupName}]!`
              );
            }
            return true;
          };

          // Cap concurrent profile/tab-group Insite Browser initializations to avoid spawning dozens of heavy WebContentsViews simultaneously
          const flatInsitePairs: Array<{ prof: any; tg: any }> = [];
          for (const profileBox of enabledInsiteProfiles) {
            const targets = (cfg.aiBoxes || []).filter(
              (b: any) =>
                areBoxesConnected(profileBox.id, b.id) &&
                (isInsiteTabGroupBox(b) || isChromeTabGroupAIBox(b) || (b as any).processType === 'insite_tab_group' || (b as any).processType === 'chrome_tab_group') &&
                b.enabled !== false
            );
            targets.forEach((tg: any) => flatInsitePairs.push({ prof: profileBox, tg }));
          }
          const insitePairConcurrency = Math.min(2, Math.max(1, flatInsitePairs.length));
          let insiteCursor = 0;
          const profileAllOk = new Map<string, boolean>();
          enabledInsiteProfiles.forEach((p: any) => profileAllOk.set(p.id, true));
          const runInsitePairWorker = async () => {
            while (insiteCursor < flatInsitePairs.length) {
              if (isRunStopped(myRunId) || branchFatalError) {
                return false;
              }
              const idx = insiteCursor++;
              const pair = flatInsitePairs[idx];
              if (!pair) break;
              const ok = await runInsiteTarget(pair.prof, pair.tg);
              if (!ok) {
                profileAllOk.set(pair.prof.id, false);
                return false;
              }
            }
            return true;
          };
          const insiteResults = await Promise.all(
            Array.from({ length: insitePairConcurrency }, () => runInsitePairWorker())
          );
          enabledInsiteProfiles.forEach((profileBox: any) => {
            if (profileAllOk.get(profileBox.id)) {
              updateBranchNodes([profileBox.id], [], [profileBox.id]);
            }
          });
          if (insiteResults.every(Boolean)) {
            updateBranchNodes([box.id], [], [box.id]);
          }
          if (insiteResults.some((r) => !r)) return false;
        } else {
          // Resolve upstream text for this text AI or format node
          const inConns = (cfg.connections || []).filter((c) => c.toNodeId === box.id);
          const upstreamParts: string[] = [];
          for (const conn of inConns) {
            const out = generatedOutputsMap[conn.fromNodeId] || (conn.fromNodeId === 'get-content' ? rawCaption : '');
            if (out && out.trim().length > 0) {
              upstreamParts.push(out);
            }
          }

          const rawListingFacts = (rawCaption || localCtx.rawCaption || (!batchItemId ? extractedContent : '') || '').trim();

          // For format presets, prompt templates, and condo extractors:
          // ALWAYS guarantee they receive the complete raw listing facts so all property details, price, floor, and amenities are preserved!
          const isFormatOrPromptBox =
            isTextFormat ||
            box.processType === 'text_format' ||
            !!box.templateId ||
            (box.title && /format|prompt|content|condo/i.test(box.title));

          let upstreamText = '';
          if (isFormatOrPromptBox) {
            upstreamText = rawListingFacts || upstreamParts.filter(Boolean).join('\n\n') || primaryCopy || '';
          } else {
            upstreamText =
              upstreamParts.filter(Boolean).join('\n\n') ||
              rawListingFacts ||
              primaryCopy ||
              '';
          }

          if (!upstreamText || upstreamText.trim().length === 0) {
            console.warn(`Skipping AI generation for [${box.title}] because upstream text is empty`);
            return true;
          }

          let copyText = '';
          let {
            aiProvider,
            aiModel,
            promptToUse,
            effectiveCustomPrompt,
          } = resolveBoxPromptAndModel(box, cfg, isTextFormat);

          const shouldUseCode = (box as any).useGeneratedCode !== false;
          const currentRunListingCode = localCtx.listingCode || initialRunListingCode;

          if (shouldUseCode && currentRunListingCode) {
            promptToUse = injectListingCodeIntoPrompt(promptToUse, currentRunListingCode, true);
            if (effectiveCustomPrompt) {
              effectiveCustomPrompt = injectListingCodeIntoPrompt(effectiveCustomPrompt, currentRunListingCode, true);
            }
          }

          const aiStart = Date.now();
          try {
            copyText = await requestAIGeneration(
              {
                provider: aiProvider,
                model: aiModel,
                template_id: box.templateId || '',
                template_name: box.title || 'Dynamic Real Estate Copywriter',
                template_text: promptToUse,
                raw_content: upstreamText,
                custom_prompt: effectiveCustomPrompt,
                listing_code: shouldUseCode ? currentRunListingCode : '',
              },
              signal,
              () => {
                updateBranchNodes(
                  [],
                  [box.id],
                  [],
                  `✨ ${isTextFormat ? 'Formatting' : 'Generating'} [${box.title || 'AI'}]...`
                );
              }
            );
          } catch (err) {
            if (isRunStopped(myRunId) || branchFatalError) return false;
            console.warn('AI API call threw:', err);
          }

          if (isRunStopped(myRunId) || branchFatalError) return false;

          if (shouldUseCode && currentRunListingCode && copyText) {
            copyText = applyListingCodeToGeneratedText(copyText, currentRunListingCode, true);
          }

          addAIHistoryEntry({
            provider: aiProvider,
            model: aiModel,
            taskType: 'text',
            prompt: box.title || 'AI Box',
            inputPreview: String(upstreamText || '').slice(0, 200),
            outputPreview: copyText || 'Generation failed',
            status: copyText ? 'success' : 'failed',
            durationMs: Date.now() - aiStart,
            sourceWorkflow: 'Create Workflow',
          });

          // If formatting failed or returned empty: stop downstream content steps,
          // but do NOT abort an in-flight Facebook extraction (so extracted photos still save to Get Images).
          if (!copyText || copyText.trim().length === 0) {
            branchFatalError = true;
            const aiErrMsg = lastAIGenerationError
              ? `❌ AI generation failed for [${box.title || 'Formatted Content'}]: ${lastAIGenerationError}`
              : `❌ AI generation failed for [${box.title || 'Formatted Content'}]. Please write/fix content or re-generate to continue.`;
            scopedSetExecutionState((prev) => ({
              ...prev!,
              isRunning: false,
              hasError: true,
              activeNodeIds: [box.id],
              failedNodeIds: [box.id],
              currentStepMessage: aiErrMsg,
            }));
            markItemFailed(aiErrMsg);
            if (!keepRunAlive) {
              setIsRunningWorkflow(false);
              (window as any).__isWorkflowProcessing = false;
              // Automatically open this node's drawer so user can inspect and fix directly
              canvasRef.current?.openNodeDrawer(box.id);
            }
            return false;
          }

          generatedOutputsMap[box.id] = copyText;
          localCtx.generatedOutputsMap[box.id] = copyText;
          const isCondoNameBox =
            box.title?.toLowerCase().includes('condo') ||
            box.title?.toLowerCase().includes('project name');
          if (isCondoNameBox) {
            const cleanedCondo = extractCleanCondoNameFromAiText(copyText);
            if (cleanedCondo) {
              projName = cleanedCondo;
              localCtx.projName = cleanedCondo;
              emitProjName(cleanedCondo);
            }
          } else if (!primaryCopy || isTextFormat) {
            primaryCopy = copyText;
            localCtx.primaryCopy = copyText;
          }
          emitAiOutputs((prev) => ({ ...prev, [box.id]: copyText }));
          if (!isCondoNameBox) {
            emitAiCopy(copyText);
          }
          syncLocalCtxToGlobal();
          await delay(500);
          if (isRunStopped(myRunId) || branchFatalError) return false;
        }

        if (isRunStopped(myRunId) || branchFatalError) return false;

        const completedBranchIds = [
          box.id,
          ...((isExternalBrowser || isInsiteBrowser) ? [...executedTabGroupIds, ...executedProfileIds] : []),
        ];

        updateBranchNodes(
          completedBranchIds,
          [],
          completedBranchIds,
          `✓ [${box.title || 'Node'}] executed successfully!`
        );
        await delay(250);
        if (isRunStopped(myRunId) || branchFatalError) return false;
        return true;
      };

      const runContentBranch = async () => {
        if (!contentEnabled) return;
        const captionText = await waitForCaptionReady();
        if (isRunStopped(myRunId) || branchFatalError) return;

        const cleanCaption = (captionText || '').trim();
        if (!cleanCaption) {
          if (extractUnavailableReason) {
            return;
          }
          // If extracted content is empty, STOP content branch and do not execute next steps
          updateBranchNodes(
            ['get-content'],
            [],
            [],
            '⚠️ No text content found in listing. Skipping content branch steps.',
            { failedNodeIds: ['get-content'] }
          );
          return;
        }

        rawCaption = cleanCaption;
        localCtx.rawCaption = cleanCaption;
        emitContent(cleanCaption);
        syncLocalCtxToGlobal();

        const hasEnabledContentBox = contentBranchBoxes.some((b) => b.enabled !== false);
        updateBranchNodes(
          ['get-content'],
          [],
          ['get-content'],
          hasEnabledContentBox
            ? '✓ Content extracted — continuing Content branch in parallel...'
            : '✓ Post content extracted!',
          { stepIndex: 3 }
        );

        const contentWaves = buildExecutionWaves(contentBranchBoxes);
        for (const wave of contentWaves) {
          if (isRunStopped(myRunId) || branchFatalError) return;
          if (wave.length > 1) {
            const nonQueuedIds = wave
              .filter(
                (b) =>
                  !isTextFormatAIBox(b) &&
                  (isWatermarkAIBox(b) ||
                    isCropStudioBox(b) ||
                    isN8NAIBox(b) ||
                    isExtensionAutofillBox(b) ||
                    isMarketplaceBox(b) ||
                    isPropertyListBox(b) ||
                    isGoogleSheetBox(b) ||
                    isExternalBrowserAIBox(b) ||
                    isInsiteExternalBrowserMainBox(b) ||
                    isGroupPostBox(b) ||
                    isLineQuickShareBox(b) ||
                    isFolderImagesBox(b))
              )
              .map((b) => b.id);
            updateBranchNodes(
              [],
              nonQueuedIds,
              [],
              `⚡ Executing ${wave.length} AI presets (up to ${AI_MAX_CONCURRENT} at a time)...`
            );
          }
          const results = await Promise.all(wave.map((box) => executeSingleAIBox(box)));
          if (results.some((ok) => !ok) || branchFatalError) return;
        }
      };

      const runImagesBranch = async () => {
        await extractFetchPromise;
        if (isRunStopped(myRunId)) return;
        if (!imagesEnabled) return;

        if (!imageList || imageList.length === 0) {
          if (extractUnavailableReason || branchFatalError) {
            return;
          }
          // If extracted images are empty, STOP image branch and do not execute next steps
          updateBranchNodes(
            ['get-images'],
            [],
            [],
            '⚠️ No photos found in listing. Skipping image branch steps.',
            { failedNodeIds: ['get-images'] }
          );
          return;
        }

        // Always persist & show extracted photos even if a parallel Content AI step errored
        emitImages(imageList);
        localCtx.imageList = imageList;
        syncLocalCtxToGlobal();

        if (branchFatalError) {
          scopedSetExecutionState((prev) => ({
            ...prev!,
            activeNodeIds: (prev?.activeNodeIds || []).filter((id) => id !== 'get-images'),
            completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), 'get-images'])),
            failedNodeIds: (prev?.failedNodeIds || []).filter((id) => id !== 'get-images'),
          }));
          return;
        }

        updateBranchNodes(
          ['get-images'],
          [],
          ['get-images'],
          `✓ ${imageList.length} photos extracted & downloaded!`,
          { stepIndex: 3 }
        );

        const imageWaves = buildExecutionWaves(imageBranchBoxes);
        for (const wave of imageWaves) {
          if (isRunStopped(myRunId) || branchFatalError) return;
          if (wave.length > 1) {
            updateBranchNodes(
              [],
              wave.map((b) => b.id),
              [],
              `⚡ Executing ${wave.length} image format steps in parallel...`
            );
          }
          const results = await Promise.all(wave.map((box) => executeSingleAIBox(box)));
          if (results.some((ok) => !ok) || branchFatalError) return;
        }
      };

      if (isFromGetContent) {
        updateBranchNodes([], ['get-content'], ['get-content', 'trigger'], `⚡ Executing content format presets with updated text (${rawCaption.length} chars)...`, { stepIndex: 3 });
        await runContentBranch();
      } else if (isFromGetImages) {
        updateBranchNodes([], ['get-images'], ['get-images', 'trigger'], `⚡ Executing image format steps...`, { stepIndex: 3 });
        await runImagesBranch();
      } else {
        await Promise.all([runContentBranch(), runImagesBranch()]);
      }
      if (isRunStopped(myRunId) || branchFatalError) {
        if (isRunStopped(myRunId) && useInAppElectronExtract && !extractFinished && electronBridge?.insiteFbExtractStop) {
          electronBridge.insiteFbExtractStop().catch?.(() => {});
        }
        if (batchItemId && !itemMirror.terminalFailed) {
          markItemFailed(isRunStopped(myRunId) ? 'Stopped by user' : 'Workflow step failed');
        }
        if (!keepRunAlive) {
          setIsRunningWorkflow(false);
          (window as any).__isWorkflowProcessing = false;
        }
        return false;
      }

      // Ensure full extract response metadata (propData, projName) has settled
      await extractFetchPromise;
      if (extractUnavailableReason && (!rawCaption || !rawCaption.trim()) && (!imageList || imageList.length === 0)) {
        const ignoreMsg = `Post expired or unavailable — ignored (${targetUrl})`;
        scopedSetExecutionState((prev) => ({
          ...prev!,
          isRunning: false,
          isComplete: true,
          hasError: false,
          activeNodeIds: [],
          failedNodeIds: [],
          currentStepMessage: `⏭️ ${ignoreMsg}`,
        }));
        markItemSkipped(extractUnavailableReason);
        if (!keepRunAlive) {
          setIsRunningWorkflow(false);
          (window as any).__isWorkflowProcessing = false;
        }
        return false;
      }
      if (isRunStopped(myRunId) || branchFatalError) {
        if (isRunStopped(myRunId) && useInAppElectronExtract && !extractFinished && electronBridge?.insiteFbExtractStop) {
          electronBridge.insiteFbExtractStop().catch?.(() => {});
        }
        if (batchItemId && !itemMirror.terminalFailed) {
          markItemFailed(isRunStopped(myRunId) ? 'Stopped by user' : 'Workflow step failed');
        }
        if (!keepRunAlive) {
          setIsRunningWorkflow(false);
          (window as any).__isWorkflowProcessing = false;
        }
        return false;
      }

      const hasContent = Boolean(rawCaption && rawCaption.trim().length > 0);
      const hasImages = Boolean(imageList && imageList.length > 0);

      // If BOTH content and images are empty: complete stop!
      if (!hasContent && !hasImages) {
        const emptyErrMsg = !isFromStep
          ? '❌ Extraction failed: No content or images could be retrieved from the listing link. Please verify the URL or enter details manually.'
          : '❌ No content or images available to process. Please run workflow with a listing link or enter content first.';
        scopedSetExecutionState((prev) => ({
          ...prev!,
          isRunning: false,
          hasError: true,
          activeNodeIds: [],
          completedNodeIds: (prev?.completedNodeIds || []).filter((id) => id !== 'trigger' && id !== 'get-content' && id !== 'get-images'),
          failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), ...(!isFromStep ? ['trigger'] : []), 'get-content', 'get-images'])),
          currentStepMessage: emptyErrMsg,
        }));
        markItemFailed(emptyErrMsg);
        if (!keepRunAlive) {
          setIsRunningWorkflow(false);
          (window as any).__isWorkflowProcessing = false;
        }
        return false;
      }

      // Execute downstream: Combine Boxes, Output, Destinations
      await executeDownstreamWorkflow({
        cfg,
        rawCaption,
        imageList,
        propData,
        projName,
        localWatermarkedMap,
        generatedOutputsMap,
        primaryCopy,
        targetUrl,
        myRunId,
        signal,
        batchItemId: batchItemId || undefined,
        batchIndex: options?.batchIndex,
        listingCode: initialRunListingCode,
        enhancedPhotosMap: itemMirror.enhancedPhotos,
        onExecutionStateUpdate: batchItemId ? scopedSetExecutionState : undefined,
        onLineResult: batchItemId ? emitLineResult : undefined,
        onAiCopy: batchItemId ? emitAiCopy : undefined,
        onBatchExtensionQueued: batchItemId ? emitExtensionQueued : undefined,
      });

      if (batchItemId && !itemMirror.terminalFailed) {
        const execFailed = Boolean(itemMirror.executionState?.hasError);
        commitBatchPatch({
          status: execFailed ? 'failed' : 'completed',
          error: execFailed ? itemMirror.executionState?.currentStepMessage : undefined,
          phaseLabel: itemMirror.executionState?.currentStepMessage || 'Completed',
        });
      }
      return !itemMirror.terminalFailed && !isRunStopped(myRunId);
    } finally {
      if (batchItemId && !itemMirror.terminalFailed && isRunStopped(myRunId)) {
        const cur = batchItemsRef.current.find((it) => it.id === batchItemId);
        if (cur?.status === 'running') {
          commitBatchPatch({ status: 'failed', error: 'Stopped by user' });
        }
      }
      if (!keepRunAlive && runIdRef.current === myRunId) {
        setIsRunningWorkflow(false);
        (window as any).__isWorkflowProcessing = false;
        (window as any).__workflowConfirmLeave = null;
      }
    }
  };

  // Run multiple listing URLs through a bounded concurrency=2 worker pool
  const executeBatchWorkflow = async (urls: string[], rerunOnlyIds?: Set<string>) => {
    if (!editingFormat || urls.length === 0) return;

    runIdRef.current += 1;
    const batchRunId = runIdRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsRunningWorkflow(true);
    isCancelledRef.current = false;
    (window as any).__isWorkflowProcessing = true;

    let workingItems: BatchLinkItem[] = [];
    if (rerunOnlyIds && rerunOnlyIds.size > 0) {
      workingItems = batchItemsRef.current.map((it) =>
        rerunOnlyIds.has(it.id)
          ? { ...it, status: 'pending' as const, error: undefined, phaseLabel: 'Queued for retry...' }
          : it
      );
      batchItemsRef.current = workingItems;
      setBatchItems(workingItems);
    } else {
      // Clear stale queued dispatches for Extension/Combine boxes in Companion before queueing new batch
      const extBoxIds = [
        ...(editingFormat.config.aiBoxes || [])
          .filter((b: any) => isExtensionAutofillBox(b))
          .flatMap((b: any) => [b.extensionBoxId, b.id]),
        ...(editingFormat.config.combineBoxes || []).map((cb: any) => cb.id),
      ].filter(Boolean);
      try {
        window.dispatchEvent(new CustomEvent('bave_clear_insite_queue', { detail: { formatId: editingFormat.id, boxIds: extBoxIds } }));
      } catch {}
      await Promise.all(
        extBoxIds.map((bId) =>
          fetch(`http://127.0.0.1:9224/dispatch-post?box_id=${encodeURIComponent(bId)}`, {
            method: 'DELETE',
          }).catch(() => {})
        )
      );

      const now = Date.now();
      workingItems = urls.map((url, idx) => ({
        id: `batch_${now}_${idx}`,
        index: idx,
        url,
        platform: checkSocialPlatform(url),
        status: 'pending',
        phaseLabel: 'Queued...',
        rawCaption: '',
        extractedImages: [],
        propertyData: null,
        aiGeneratedOutputs: {},
        aiGeneratedCopy: '',
        watermarkedPhotos: {},
        enhancedPhotos: {},
        lineLastResults: {},
        extensionStatus: 'idle',
        extensionDispatchIds: [],
        updatedAt: now,
      }));
      batchItemsRef.current = workingItems;
      setBatchItems(workingItems);
      if (workingItems[0]) {
        activeBatchItemIdRef.current = workingItems[0].id;
        setActiveBatchItemId(workingItems[0].id);
        loadBatchItemIntoCanvas(workingItems[0]);
      }
    }

    const queueIndices = workingItems
      .map((it, idx) => ({ it, idx }))
      .filter(({ it }) => !rerunOnlyIds || rerunOnlyIds.has(it.id))
      .map(({ idx }) => idx);

    let cursor = 0;
    // Keep desktop Electron workflow concurrency bounded so parallel Insite/extractor Chromium sessions don't exhaust 16GB RAM
    const isElectronDesktop = typeof window !== 'undefined' && Boolean((window as any).electronInsiteBridge?.isElectron);
    const MAX_CONCURRENCY = Math.min(isElectronDesktop ? 2 : 5, queueIndices.length);

    try {
      const runWorker = async (workerSlot: number) => {
        if (workerSlot > 0) {
          await cancellableDelay(250 * workerSlot, batchRunId);
        }
        while (cursor < queueIndices.length && !isRunStopped(batchRunId)) {
          const queuePos = cursor++;
          const targetIdx = queueIndices[queuePos];
          const item = workingItems[targetIdx];
          if (!item) break;
          await executeCanvasWorkflow(item.url, {
            batchItemId: item.id,
            batchIndex: item.index,
            keepRunAlive: true,
          });
          if (!isRunStopped(batchRunId)) {
            await cancellableDelay(350, batchRunId);
          }
        }
      };

      await Promise.all(Array.from({ length: MAX_CONCURRENCY }, (_, slot) => runWorker(slot)));
    } finally {
      if (runIdRef.current === batchRunId) {
        setIsRunningWorkflow(false);
        (window as any).__isWorkflowProcessing = false;
        (window as any).__workflowConfirmLeave = null;
      }
    }
  };

  const handleRerunBatchItem = async (itemId: string, mode: 'full' | 'ai' = 'full') => {
    const target = batchItemsRef.current.find((it) => it.id === itemId);
    if (!target || isRunningWorkflow) return;
    handleSelectBatchItem(itemId);
    await executeCanvasWorkflow(target.url, {
      batchItemId: target.id,
      batchIndex: target.index,
      startFromNodeId: mode === 'ai' ? 'get-content' : undefined,
    });
  };

  const handleRetryFailedBatchItems = async () => {
    const failedIds = new Set(
      batchItemsRef.current.filter((it) => it.status === 'failed').map((it) => it.id)
    );
    if (failedIds.size === 0 || isRunningWorkflow) return;
    await executeBatchWorkflow(
      batchItemsRef.current.map((it) => it.url),
      failedIds
    );
  };

  // Update box output directly from drawer textarea
  const handleUpdateBoxOutput = (boxId: string, outputText: string) => {
    setAiGeneratedOutputs((prev) => ({ ...prev, [boxId]: outputText }));
    setAiGeneratedCopy(outputText);
    if (workflowContextRef.current) {
      workflowContextRef.current.generatedOutputsMap[boxId] = outputText;
      workflowContextRef.current.primaryCopy = outputText;
    }
    if (activeBatchItemIdRef.current) {
      updateBatchItemById(activeBatchItemIdRef.current, (prev) => ({
        ...prev,
        aiGeneratedOutputs: { ...prev.aiGeneratedOutputs, [boxId]: outputText },
        aiGeneratedCopy: outputText,
        updatedAt: Date.now(),
      }));
    }
    if (outputText.trim().length > 0) {
      setExecutionState((prev) => {
        if (!prev) return prev;
        const nextFailed = (prev.failedNodeIds || []).filter((id) => id !== boxId);
        return {
          ...prev,
          failedNodeIds: nextFailed,
          hasError: nextFailed.length > 0,
          currentStepMessage: `✓ Formatted content updated for [${boxId}]`,
        };
      });
    }
  };

  // Re-generate copy with AI for a specific box
  const handleRegenerateBoxOutput = async (boxId: string, itemOverride?: BatchLinkItem, signalOverride?: AbortSignal): Promise<string | void> => {
    if (!editingFormat?.config) return;
    const cfg = editingFormat.config;
    const box = cfg.aiBoxes?.find((b) => b.id === boxId);
    if (!box) return;

    const isTargetActive = !itemOverride || itemOverride.id === activeBatchItemIdRef.current;
    const ctx = itemOverride ? undefined : workflowContextRef.current;
    const savedRun = !itemOverride ? getSavedWorkflowRunData(resolveCurrentFormatId()) : null;
    const srcContent = itemOverride
      ? (itemOverride.rawCaption || '')
      : (extractedContent || ctx?.rawCaption || savedRun?.extractedContent || '');
    const srcImages = itemOverride ? (itemOverride.extractedImages || []) : (extractedImages.length > 0 ? extractedImages : (ctx?.imageList || []));
    const srcAiOutputs = itemOverride ? (itemOverride.aiGeneratedOutputs || {}) : aiGeneratedOutputs;
    const srcAiCopy = itemOverride ? (itemOverride.aiGeneratedCopy || '') : (aiGeneratedCopy || ctx?.primaryCopy || '');
    const srcEnhanced = itemOverride ? (itemOverride.enhancedPhotos || {}) : enhancedPhotos;
    const srcWatermarked = itemOverride ? (itemOverride.watermarkedPhotos || {}) : watermarkedPhotos;
    const srcPropData = itemOverride ? itemOverride.propertyData : propertyData;
    const srcProjName = itemOverride ? (itemOverride.projectName || '') : (projectName || ctx?.projName || '');
    const srcUrl = itemOverride ? (itemOverride.url || '') : (ctx?.targetUrl || runFacebookUrl || '');

    const persistBoxOutput = (outText: string, extra?: { enhanceMap?: Record<number, string>; setPrimaryCopy?: boolean; completed?: boolean }) => {
      const targetBatchId = itemOverride?.id || activeBatchItemIdRef.current;
      if (targetBatchId) {
        updateBatchItemById(targetBatchId, (prev) => ({
          ...prev,
          aiGeneratedOutputs: { ...prev.aiGeneratedOutputs, [boxId]: outText },
          ...(extra?.enhanceMap ? { enhancedPhotos: { ...prev.enhancedPhotos, ...extra.enhanceMap } } : {}),
          ...(extra?.setPrimaryCopy ? { aiGeneratedCopy: outText } : {}),
          ...(extra?.completed && prev.executionState
            ? {
                executionState: {
                  ...prev.executionState,
                  completedNodeIds: Array.from(new Set([...(prev.executionState.completedNodeIds || []), boxId])),
                  failedNodeIds: (prev.executionState.failedNodeIds || []).filter((id: string) => id !== boxId),
                },
              }
            : {}),
          updatedAt: Date.now(),
        }));
      }
      if (isTargetActive) {
        setAiGeneratedOutputs((prev) => ({ ...prev, [boxId]: outText }));
        if (extra?.setPrimaryCopy) setAiGeneratedCopy(outText);
        if (extra?.enhanceMap) {
          setEnhancedPhotos((prev) => ({ ...prev, ...extra.enhanceMap }));
        }
        if (workflowContextRef.current) {
          workflowContextRef.current.generatedOutputsMap[boxId] = outText;
          if (extra?.setPrimaryCopy) workflowContextRef.current.primaryCopy = outText;
        }
      }
    };

    const isTextFormatNode = isTextFormatAIBox(box);
    const isFormatOrPromptBox =
      isTextFormatNode ||
      box.processType === 'text_format' ||
      Boolean(box.templateId && box.templateId !== '') ||
      Boolean(box.title && /format|prompt|content|condo/i.test(box.title));

    const inConns = (cfg.connections || []).filter((c) => c.toNodeId === box.id);
    const upstreamParts: string[] = [];
    for (const c of inConns) {
      if (c.fromNodeId === 'get-content') {
        if (srcContent) upstreamParts.push(srcContent);
      } else {
        const text = srcAiOutputs[c.fromNodeId] || ctx?.generatedOutputsMap[c.fromNodeId];
        if (text) upstreamParts.push(text);
      }
    }

    let upstreamText = isFormatOrPromptBox
      ? (srcContent.trim() || upstreamParts.filter(Boolean).join('\n\n') || srcAiCopy || '')
      : (upstreamParts.filter(Boolean).join('\n\n') || srcContent.trim() || srcAiCopy || '');

    if (!upstreamText || upstreamText.trim().length === 0) {
      upstreamText = 'Featured Bangkok Condo for Rent. High-floor modern unit, luxury furniture and appliances, excellent BTS transit access, monthly rental available.';
    }

    const shouldUseCode = (box as any).useGeneratedCode !== false;
    let sessionCode = itemOverride ? (itemOverride.listingCode || '') : (workflowContextRef.current?.listingCode || '');
    if (!sessionCode && !itemOverride) {
      sessionCode = readScopedListingCode(editingFormat.id);
    }
    if (!sessionCode) {
      sessionCode = generateUniqueListingCode((box as any).codeFormat || (cfg as any)?.codeFormat || 'AAA-######-AA');
      if (itemOverride) {
        updateBatchItemById(itemOverride.id, (prev) => ({ ...prev, listingCode: sessionCode, updatedAt: Date.now() }));
      } else {
        writeScopedListingCode(editingFormat.id, sessionCode);
      }
    }
    const activeListingCode = sessionCode;
    if (isTargetActive && workflowContextRef.current) {
      workflowContextRef.current.listingCode = activeListingCode;
    }

    if ((isEnhanceAIBox(box, cfg.connections) || isCollectImagesBox(box)) && !isWatermarkAIBox(box) && !isCropStudioBox(box) && !isExternalBrowserAIBox(box) && !isChromeTabGroupAIBox(box) && !isInsiteExternalBrowserMainBox(box) && !isInsiteProfileBox(box) && !isInsiteTabGroupBox(box)) {
      if (isCollectImagesBox(box)) {
        const boxCfg: any = box;
        const propImgs = srcImages.map((img: any, i: number) => ({
          url: img.stored_url
            ? (img.stored_url.startsWith('http') || img.stored_url.startsWith('data:')
                ? img.stored_url
                : `http://localhost:8085${img.stored_url}`)
            : (img.url || img.source_url),
          index: i + 1,
          filename: img.filename || `Photo #${i + 1}`,
        }));
        const enhImgs = Object.entries(srcEnhanced || {}).map(([k, u], i) => ({
          url: String(u),
          index: Number(k) || i + 1,
          filename: `Enhanced #${i + 1}`,
        }));
        const steps = Array.isArray(boxCfg.attachmentSteps) ? boxCfg.attachmentSteps : [];
        const useCondo = boxCfg.useCondoImages ?? true;
        const connectedSources = inConns.map((c) => {
          const fromId = c.fromNodeId;
          if (fromId === 'get-images') {
            return {
              id: 'get-images',
              title: 'Get Images (All Media)',
              nodeType: 'get-images' as const,
              images: propImgs,
              count: propImgs.length,
              description: `${propImgs.length} listing photos`,
            };
          }
          const srcBox = (cfg.aiBoxes || []).find((b) => b.id === fromId);
          let outImgs: Array<{ url: string; index?: number; filename?: string }> = [];
          const rawOut = srcAiOutputs[fromId] || ctx?.generatedOutputsMap?.[fromId];
          if (rawOut && typeof rawOut === 'string' && rawOut.startsWith('{')) {
            try {
              const parsed = JSON.parse(rawOut);
              if (parsed?.__type === 'enhanced_images' && parsed.images) {
                outImgs = Object.entries(parsed.images).map(([k, u], i) => ({
                  url: String(u),
                  index: Number(k) || i + 1,
                  filename: `${srcBox?.title || 'Output'} #${i + 1}`,
                }));
              }
            } catch {}
          }
          if (outImgs.length === 0) {
            const folderMapImgs = (window as any).__eaFolderImagesMap?.[fromId]?.images;
            if (Array.isArray(folderMapImgs) && folderMapImgs.length > 0) {
              outImgs = folderMapImgs.map((img: any, i: number) => ({
                url: img.url || img.data_url || '',
                index: i + 1,
                filename: img.name || img.filename || `Folder #${i + 1}`,
              })).filter((x: any) => x.url);
            } else if (srcBox && Array.isArray((srcBox as any).condoImages)) {
              outImgs = (srcBox as any).condoImages.map((img: any, i: number) => ({
                url: typeof img === 'string' ? img : (img?.url || img?.data_url || img?.full_path || ''),
                index: i + 1,
                filename: img?.filename || `Folder #${i + 1}`,
              })).filter((x: any) => x.url);
            }
          }
          return {
            id: fromId,
            title: srcBox?.title || 'Connected Node',
            nodeType: 'enhance' as const,
            images: outImgs,
            count: outImgs.length,
            description: `${outImgs.length} output photos`,
          };
        });
        const groupPhotos = useCondo
          ? resolveAttachedPhotosFromSteps(steps, connectedSources, propImgs, enhImgs, projectName || ctx?.projName || '', true)
          : [];
        const finalInputs = groupPhotos;
        if (finalInputs.length === 0) {
          throw new Error('No collected photos found. Attach at least one photo group in Extra Settings first.');
        }

        const imagesMap: Record<number, string> = {};
        finalInputs.forEach((p, idx) => {
          if (p.url) imagesMap[idx + 1] = p.url;
        });
        const serialized = JSON.stringify({ __type: 'enhanced_images', images: imagesMap });
        setAiGeneratedOutputs((prev) => ({ ...prev, [box.id]: serialized }));
        if (workflowContextRef.current) {
          workflowContextRef.current.generatedOutputsMap[box.id] = serialized;
        }
        return serialized;
      }
      // Check if connected upstream node is Collect Images or another Image Enhancer with its own images
      let upstreamEnhancedImgs: any[] | null = null;
      for (const c of inConns) {
        const upBox = (cfg.aiBoxes || []).find((b) => b.id === c.fromNodeId);
        if (upBox && isCollectImagesBox(upBox)) {
          const collectCfg: any = upBox;
          const cSteps = Array.isArray(collectCfg.attachmentSteps) ? collectCfg.attachmentSteps : [];
          const cUseCondo = collectCfg.useCondoImages ?? true;
          const cInConns = (cfg.connections || []).filter((cc) => cc.toNodeId === upBox.id);
          const cPropImgs = srcImages.map((img: any, i: number) => ({
            url: img.stored_url
              ? (img.stored_url.startsWith('http') || img.stored_url.startsWith('data:')
                  ? img.stored_url
                  : `http://localhost:8085${img.stored_url}`)
              : (img.url || img.source_url),
            index: i + 1,
            filename: img.filename || `Photo #${i + 1}`,
          }));
          const cEnhImgs = Object.entries(srcEnhanced || {}).map(([k, u], i) => ({
            url: String(u),
            index: Number(k) || i + 1,
            filename: `Enhanced #${i + 1}`,
          }));
          const cSources = cInConns.map((cc) => {
            const fromId = cc.fromNodeId;
            if (fromId === 'get-images') {
              return { id: 'get-images', title: 'Get Images (All Media)', nodeType: 'get-images' as const, images: cPropImgs, count: cPropImgs.length, description: `${cPropImgs.length} listing photos` };
            }
            const srcBox = (cfg.aiBoxes || []).find((b) => b.id === fromId);
            let outImgs: Array<{ url: string; index?: number; filename?: string }> = [];
            const rawOut = srcAiOutputs[fromId] || ctx?.generatedOutputsMap?.[fromId];
            if (rawOut && typeof rawOut === 'string' && rawOut.startsWith('{')) {
              try {
                const parsed = JSON.parse(rawOut);
                if (parsed?.__type === 'enhanced_images' && parsed.images) {
                  outImgs = Object.entries(parsed.images).map(([k, u], i) => ({ url: String(u), index: Number(k) || i + 1, filename: `${srcBox?.title || 'Output'} #${i + 1}` }));
                }
              } catch {}
            }
            if (outImgs.length === 0) {
              const folderMapImgs = (window as any).__eaFolderImagesMap?.[fromId]?.images;
              if (Array.isArray(folderMapImgs) && folderMapImgs.length > 0) {
                outImgs = folderMapImgs.map((img: any, i: number) => ({ url: img.url || img.data_url || '', index: i + 1, filename: img.name || img.filename || `Folder #${i + 1}` })).filter((x: any) => x.url);
              }
            }
            return { id: fromId, title: srcBox?.title || 'Connected Node', nodeType: 'enhance' as const, images: outImgs, count: outImgs.length, description: `${outImgs.length} output photos` };
          });
          const cPhotos = cUseCondo
            ? resolveAttachedPhotosFromSteps(cSteps, cSources, cPropImgs, cEnhImgs, srcProjName || '', true)
            : [];
          upstreamEnhancedImgs = cPhotos.map((p: any, idx: number) => ({
            index: idx + 1,
            stored_url: p.url,
            source_url: p.url,
          }));
          break;
        }
        const upRaw = srcAiOutputs[c.fromNodeId] || ctx?.generatedOutputsMap?.[c.fromNodeId];
        if (upRaw && upRaw.startsWith('{')) {
          try {
            const parsed = JSON.parse(upRaw);
            if (parsed?.__type === 'enhanced_images' && parsed.images) {
              const entries = Object.entries(parsed.images);
              if (entries.length > 0) {
                upstreamEnhancedImgs = entries.map(([k, u], idx) => ({
                  index: Number(k) || idx + 1,
                  stored_url: String(u),
                  source_url: String(u),
                }));
                break;
              }
            }
          } catch {}
        }
      }

      const manualImgs = (cfg.trigger?.manualImages || []).map((m: any, i: number) => ({
        index: i + 1,
        stored_url: m.url,
        source_url: m.url,
      }));
      const isManualMode = cfg.trigger?.sourceMode === 'manual';

      const rawImgs =
        upstreamEnhancedImgs ||
        (isManualMode && manualImgs.length > 0 ? manualImgs : null) ||
        (srcImages && srcImages.length > 0 ? srcImages : null) ||
        (manualImgs.length > 0 ? manualImgs : null);

      if (!rawImgs || rawImgs.length === 0) {
        throw new Error('No input photos found. Connect Get Images or add photos first.');
      }

      const promptId = box.templateId && box.templateId !== 'custom' ? box.templateId : undefined;
      let resolvedPromptText = (box.customPrompt || '').trim() || (box.templateText || '').trim();
      if ((box as any).promptSourceMode === 'workflow') {
        const connectedTextNode = inConns
          .map((c) => c.fromNodeId)
          .find((id) => {
            if (id === 'get-content') return true;
            const b = (cfg.aiBoxes || []).find((x) => x.id === id);
            return b && (isTextAIBox(b, cfg.connections) || isTextFormatAIBox(b));
          });
        const savedPromptId = (box as any).connectedPromptNodeId || '';
        const isSavedConnected =
          savedPromptId &&
          (savedPromptId === 'get-content' || inConns.some((c) => c.fromNodeId === savedPromptId));
        const promptNodeId = (isSavedConnected ? savedPromptId : '') || connectedTextNode || '';
        if (promptNodeId === 'get-content') {
          const gcText = srcContent.trim();
          if (gcText) resolvedPromptText = gcText;
        } else if (promptNodeId) {
          const wfOut = (
            srcAiOutputs[promptNodeId] ||
            ctx?.generatedOutputsMap?.[promptNodeId] ||
            ''
          ).trim();
          const wfBox = (cfg.aiBoxes || []).find((x) => x.id === promptNodeId);
          const wfFallback = (wfBox?.customPrompt || wfBox?.templateText || '').trim();
          if (wfOut) {
            resolvedPromptText = wfOut;
          } else if (wfFallback) {
            resolvedPromptText = wfFallback;
          }
        }
      }
      const ratioHint = (box as any).outputAspectRatio && (box as any).outputAspectRatio !== 'auto'
        ? ` Output aspect ratio ${(box as any).outputAspectRatio}.`
        : '';
      const prompt = (resolvedPromptText || 'Real estate interior luxury enhancement, warm lighting, high detail, remove noise') + ratioHint;
      const strength = typeof (box as any).strength === 'number' ? (box as any).strength : 0.25;

      // Clear any stale output on this specific image-enhancer box before running
      if (isTargetActive) {
        setAiGeneratedOutputs((prev) => {
          if (!prev[box.id]) return prev;
          const copy = { ...prev };
          delete copy[box.id];
          return copy;
        });
      }

      const enhanceMode: 'single' | 'multi' = (box as any).enhanceMode === 'multi' ? 'multi' : 'single';
      const enhancedUrls: string[] = [];
      const nodeResultMap: Record<number, string> = {};

      if (enhanceMode === 'multi') {
        const allRawUrls = rawImgs
          .map((img: any) =>
            img.stored_url
              ? (img.stored_url.startsWith('http') || img.stored_url.startsWith('data:')
                  ? img.stored_url
                  : `http://localhost:8085${img.stored_url}`)
              : img.source_url
          )
          .filter(Boolean);

        if (allRawUrls.length === 0) {
          throw new Error('No valid input image URLs found for multi-image generation.');
        }

        const res = await fetch('/api/facebook-import/enhance-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            buildEnhanceImageRequestPayload({
              box,
              image_url: allRawUrls[0],
              image_urls: allRawUrls,
              prompt_id: promptId,
              prompt_name: box.title || 'Image Enhancer',
              prompt_instructions: prompt,
              strength,
            })
          ),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.status !== 'success' || !data.enhanced_url) {
          throw new Error(data.message || data.error || 'Failed to generate image from multiple inputs');
        }
        enhancedUrls[0] = data.enhanced_url;
        nodeResultMap[1] = data.enhanced_url;
        const serialized = JSON.stringify({ __type: 'enhanced_images', images: { 1: data.enhanced_url } });
        persistBoxOutput(serialized, { enhanceMap: { 1: data.enhanced_url }, completed: true });
        return serialized;
      }

      await Promise.all(
        rawImgs.map(async (img: any, i: number) => {
          const imgKey = i + 1;
          const rawUrl = img.stored_url
            ? (img.stored_url.startsWith('http') || img.stored_url.startsWith('data:')
                ? img.stored_url
                : `http://localhost:8085${img.stored_url}`)
            : img.source_url;

          if (!rawUrl) return;

          const res = await fetch('/api/facebook-import/enhance-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(
              buildEnhanceImageRequestPayload({
                box,
                image_url: rawUrl,
                prompt_id: promptId,
                prompt_name: box.title || 'Image Enhancer',
                prompt_instructions: prompt,
                strength,
              })
            ),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.status !== 'success' || !data.enhanced_url) {
            throw new Error(data.message || data.error || `Failed to enhance image #${imgKey}`);
          }
          enhancedUrls[i] = data.enhanced_url;
          nodeResultMap[imgKey] = data.enhanced_url;
          const serialized = JSON.stringify({ __type: 'enhanced_images', images: { ...nodeResultMap } });
          persistBoxOutput(serialized, { enhanceMap: { [imgKey]: data.enhanced_url }, completed: true });
        })
      );
      return JSON.stringify({ __type: 'enhanced_images', images: nodeResultMap });
    }

    if (isGoogleSheetBox(box)) {
      let postLink =
        srcUrl ||
        (cfg.trigger?.monitoredPageName && /^https?:\/\//i.test(cfg.trigger.monitoredPageName)
          ? cfg.trigger.monitoredPageName
          : '') ||
        (srcPropData as any)?.source_url ||
        (srcPropData as any)?.url ||
        '';
      if (postLink === 'manual://input') {
        postLink = (cfg.trigger?.monitoredPageName && /^https?:\/\//i.test(cfg.trigger.monitoredPageName) ? cfg.trigger.monitoredPageName : '') || (srcPropData as any)?.source_url || '';
      }

      let rawSheetUrl = (box as any).googleSpreadsheetUrl || 'https://docs.google.com/spreadsheets/d/1lzY57D5ers2Xs6cvbV-skeqGSAK_jijbQJZt8Hn8udY/edit?gid=0#gid=0';
      if (rawSheetUrl.includes('https://') && rawSheetUrl.lastIndexOf('https://') > 0) {
        rawSheetUrl = rawSheetUrl.substring(rawSheetUrl.lastIndexOf('https://'));
      }
      const sheetName = (box as any).googleSheetName || '';
      let sheetHeaders = (box as any).googleSheetHeaders || [];
      if (!sheetHeaders || sheetHeaders.length === 0) {
        sheetHeaders = [
          'Code',
          'Project',
          'Room Type',
          'Size',
          'Floor',
          'Price',
          'BTS/MRT',
          'Owner/Agent',
          'Contact Info',
          'Original Link',
        ];
      }
      const customPrompt = (box as any).googleSheetAiPrompt || box.customPrompt || '';
      const condoProjectName = srcProjName || (srcPropData as any)?.project_name || 'Featured Property Listing';

      const overrideParentGsRegen = findConnectedParentModelOverrideBox(box, cfg.aiBoxes, cfg.connections);
      const resolvedGsModelRegen = overrideParentGsRegen ? resolveBoxModelSelection(overrideParentGsRegen) : null;
      try {
        const syncRes = await fetch('/api/google-sheets/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: signalOverride || abortControllerRef.current?.signal,
          body: JSON.stringify({
            spreadsheet_url: rawSheetUrl,
            sheet_name: sheetName,
            headers: sheetHeaders,
            content: upstreamText,
            condo_name: condoProjectName,
            images: srcImages.map((img: any) => img.stored_url || img.source_url),
            post_url: postLink,
            source_url: postLink,
            link: postLink,
            custom_instructions: customPrompt,
            model: resolvedGsModelRegen?.model || box.model || 'gemini-1.5-flash',
            provider: resolvedGsModelRegen?.provider || box.provider || 'google_ai',
            prompt_template: box.templateText || box.customPrompt || (box as any).googleSheetAiPrompt || DEFAULT_GOOGLE_SHEET_PROMPT,
            credentials_json: (box as any).googleServiceAccountJson || '',
            code_format: (box as any).codeFormat || (cfg as any)?.codeFormat || 'AAA-######-AA',
            auto_generate_code: (box as any).autoGenerateCode !== undefined ? (box as any).autoGenerateCode : ((cfg as any)?.autoGenerateCode !== undefined ? (cfg as any).autoGenerateCode : true),
            listing_code: shouldUseCode ? activeListingCode : '',
            source_from: (cfg as any)?.getContent?.sourceFrom?.trim() || 'Facebook',
          }),
        });

        const syncData = await syncRes.json();
        if (!syncRes.ok || !syncData.success) {
          throw new Error(syncData.error || 'Failed to sync with Google Sheets');
        }

        const formattedResult = JSON.stringify(syncData.mapped_data, null, 2);
        persistBoxOutput(formattedResult, { setPrimaryCopy: isTargetActive && !workflowContextRef.current?.primaryCopy, completed: true });
        if (isTargetActive) {
          setExecutionState((prev) => {
            const base = prev || {
              isRunning: false,
              isComplete: false,
              hasError: false,
              activeNodeIds: [],
              completedNodeIds: [],
              failedNodeIds: [],
              stepIndex: 4,
              totalSteps: 6,
            };
            const nextFailed = (base.failedNodeIds || []).filter((id) => id !== boxId);
            return {
              ...base,
              failedNodeIds: nextFailed,
              hasError: nextFailed.length > 0,
              completedNodeIds: Array.from(new Set([...(base.completedNodeIds || []), boxId])),
              currentStepMessage: `✓ Row added to Google Sheet [${box.title || 'Google Sheet'}] successfully!`,
            };
          });
        }
        return formattedResult;
      } catch (err: any) {
        console.warn('Google Sheet re-generate sync failed:', err);
        if (isTargetActive) {
          setExecutionState((prev) => {
            const base = prev || {
              isRunning: false,
              isComplete: false,
              hasError: false,
              activeNodeIds: [],
              completedNodeIds: [],
              failedNodeIds: [],
              stepIndex: 4,
              totalSteps: 6,
            };
            return {
              ...base,
              isRunning: false,
              hasError: true,
              activeNodeIds: (base.activeNodeIds || []).filter((id) => id !== boxId),
              failedNodeIds: Array.from(new Set([...(base.failedNodeIds || []), boxId])),
              currentStepMessage: `❌ Google Sheet Sync failed: ${err.message || 'Sync error'}.`,
            };
          });
        }
        throw err;
      }
    }

    if (isLineQuickShareBox(box) || isGroupPostBox(box) || isFolderImagesBox(box)) {
      return '';
    }

    if (isLineSendBox(box)) {
      const targetBatchId = itemOverride?.id || activeBatchItemIdRef.current;
      const res = await executeSingleLineSendBox(box, {
        cfg,
        rawCaption: srcContent,
        imageList: srcImages,
        localWatermarkedMap: srcWatermarked,
        generatedOutputsMap: srcAiOutputs,
        primaryCopy: srcAiCopy,
        enhancedPhotosOverride: srcEnhanced,
        targetUrlOverride: srcUrl,
        ...(itemOverride
          ? {
              onExecutionStateUpdate: isTargetActive ? undefined : () => {},
              onLineResult: (bId, lRes) => {
                if (isTargetActive) {
                  setLineLastResults((prev) => ({ ...prev, [bId]: lRes }));
                }
                if (targetBatchId) {
                  updateBatchItemById(targetBatchId, (prev) => ({
                    ...prev,
                    lineLastResults: { ...prev.lineLastResults, [bId]: lRes },
                    updatedAt: Date.now(),
                  }));
                }
              },
            }
          : {}),
      });
      if (!res.success) {
        throw new Error(res.error || `LINE Push failed (HTTP ${res.http_status})`);
      }
      return JSON.stringify(res, null, 2);
    }

    const isTextFormat = isTextFormatAIBox(box);
    let {
      aiProvider,
      aiModel,
      promptToUse,
      effectiveCustomPrompt,
    } = resolveBoxPromptAndModel(box, cfg, isTextFormat);

    if (shouldUseCode && activeListingCode) {
      promptToUse = injectListingCodeIntoPrompt(promptToUse, activeListingCode, true);
      if (effectiveCustomPrompt) {
        effectiveCustomPrompt = injectListingCodeIntoPrompt(effectiveCustomPrompt, activeListingCode, true);
      }
    }

    const activeSignal = signalOverride || abortControllerRef.current?.signal;
    try {
      let generated = await requestAIGeneration({
        provider: aiProvider,
        model: aiModel,
        template_id: box.templateId || '',
        template_name: box.title || 'Dynamic Real Estate Copywriter',
        template_text: promptToUse,
        raw_content: upstreamText,
        custom_prompt: effectiveCustomPrompt,
        listing_code: shouldUseCode ? activeListingCode : '',
      }, activeSignal);

      if (!generated || generated.trim().length === 0) {
        throw new Error(
          lastAIGenerationError ||
            `AI generation failed for [${box.title || 'Node'}] using ${aiModel}. Check AI model & API credits/quota.`
        );
      }

      if (shouldUseCode && activeListingCode && generated) {
        generated = applyListingCodeToGeneratedText(generated, activeListingCode, true);
      }

      if (generated) {
        const isCondoNameBox =
          Boolean(box.title?.toLowerCase().includes('condo')) ||
          Boolean(box.title?.toLowerCase().includes('project name'));
        if (isCondoNameBox && isTargetActive) {
          const cleanedCondo = extractCleanCondoNameFromAiText(generated);
          if (cleanedCondo) {
            setProjectName(cleanedCondo);
            if (workflowContextRef.current) workflowContextRef.current.projName = cleanedCondo;
          }
        }
        persistBoxOutput(generated, {
          setPrimaryCopy: !isCondoNameBox && (!isTextFormat || !srcAiCopy),
          completed: true,
        });
        if (isTargetActive) {
          setExecutionState((prev) => {
            const base = prev || { completedNodeIds: [], failedNodeIds: [], hasError: false, isRunning: false, activeNodeIds: [] };
            const nextFailed = (base.failedNodeIds || []).filter((id) => id !== boxId);
            return {
              ...base,
              failedNodeIds: nextFailed,
              hasError: nextFailed.length > 0,
              completedNodeIds: Array.from(new Set([...(base.completedNodeIds || []), boxId])),
              currentStepMessage: `✓ Re-generated copy for [${box.title || 'Node'}] successfully!`,
            };
          });
        }
        return generated;
      }
    } catch (err: any) {
      const isAborted = err?.name === 'AbortError' || activeSignal?.aborted || isCancelledRef.current;
      if (isAborted) {
        throw err;
      }
      const errMsg = err?.message || `AI generation failed for [${box.title || 'Node'}]`;
      console.warn('Re-generate AI API call threw:', err);
      if (isTargetActive) {
        setExecutionState((prev) => {
          const base = prev || { completedNodeIds: [], failedNodeIds: [], hasError: false, isRunning: false, activeNodeIds: [] };
          return {
            ...base,
            failedNodeIds: Array.from(new Set([...(base.failedNodeIds || []), boxId])),
            nodeErrors: { ...(base.nodeErrors || {}), [boxId]: errMsg },
            hasError: true,
            errorMessage: errMsg,
            currentStepMessage: `❌ ${errMsg}`,
          };
        });
      }
      throw err;
    }
  };

  // Revert / Delete row previously added to Google Sheet
  const handleRevertGoogleSheetRow = async (boxId: string): Promise<boolean> => {
    if (!editingFormat?.config) return false;
    const cfg = editingFormat.config;
    const box = cfg.aiBoxes?.find((b) => b.id === boxId);
    if (!box) return false;

    let rawSheetUrl = (box as any).googleSpreadsheetUrl || 'https://docs.google.com/spreadsheets/d/1lzY57D5ers2Xs6cvbV-skeqGSAK_jijbQJZt8Hn8udY/edit?gid=0#gid=0';
    if (rawSheetUrl.includes('https://') && rawSheetUrl.lastIndexOf('https://') > 0) {
      rawSheetUrl = rawSheetUrl.substring(rawSheetUrl.lastIndexOf('https://'));
    }
    const sheetName = (box as any).googleSheetName || '';
    const ctx = workflowContextRef.current;

    let listingCode = ctx?.listingCode || '';
    const outputJson = aiGeneratedOutputs[boxId] || (box as any).outputCopy || '';
    if (outputJson) {
      try {
        const parsed = JSON.parse(outputJson);
        if (parsed.Code) listingCode = parsed.Code;
      } catch {}
    }

    const delRes = await fetch('/api/google-sheets/delete-row', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spreadsheet_url: rawSheetUrl,
        sheet_name: sheetName,
        listing_code: listingCode,
        credentials_json: (box as any).googleServiceAccountJson || '',
      }),
    });

    const delData = await delRes.json();
    if (!delRes.ok || !delData.success) {
      throw new Error(delData.error || 'Failed to revert row from Google Sheet');
    }

    // Clear output for this box
    setAiGeneratedOutputs((prev) => {
      const next = { ...prev };
      delete next[boxId];
      return next;
    });
    if (workflowContextRef.current) {
      delete workflowContextRef.current.generatedOutputsMap[boxId];
    }

    // Reset node execution state: remove boxId from completedNodeIds so green checkmark clears!
    setExecutionState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        completedNodeIds: (prev.completedNodeIds || []).filter((id) => id !== boxId),
        activeNodeIds: (prev.activeNodeIds || []).filter((id) => id !== boxId),
        failedNodeIds: (prev.failedNodeIds || []).filter((id) => id !== boxId),
        currentStepMessage: `✓ Row successfully reversed and deleted from Google Sheet [${box.title || 'Google Sheet'}]!`,
      };
    });

    return true;
  };

  // Continue workflow execution from a previously stopped or fixed step
  const handleContinueWorkflow = async (fromBoxId?: string) => {
    if (!editingFormat?.config || isRunningWorkflow) return;
    const cfg = editingFormat.config;
    const ctx = workflowContextRef.current;
    const targetBoxId = fromBoxId || executionState?.failedNodeIds?.[0] || cfg.aiBoxes?.[0]?.id;
    if (!targetBoxId) return;

    const currentCopy = aiGeneratedOutputs[targetBoxId] || ctx.generatedOutputsMap[targetBoxId] || aiGeneratedCopy;
    if (!currentCopy || currentCopy.trim().length === 0) {
      alert('Please enter or generate formatted content before continuing.');
      return;
    }

    ctx.generatedOutputsMap[targetBoxId] = currentCopy;
    if (!ctx.primaryCopy) ctx.primaryCopy = currentCopy;
    setAiGeneratedCopy(currentCopy);

    runIdRef.current += 1;
    const myRunId = runIdRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const signal = controller.signal;

    setIsRunningWorkflow(true);
    isCancelledRef.current = false;
    (window as any).__isWorkflowProcessing = true;

    const updatedFailed = (executionState?.failedNodeIds || []).filter((id) => id !== targetBoxId);
    const updatedCompleted = Array.from(new Set([...(executionState?.completedNodeIds || []), targetBoxId]));

    safeSetExecutionState(myRunId, (prev) => ({
      ...prev!,
      isRunning: true,
      hasError: updatedFailed.length > 0,
      failedNodeIds: updatedFailed,
      completedNodeIds: updatedCompleted,
      activeNodeIds: [],
      currentStepMessage: `▶ Resuming workflow from [${cfg.aiBoxes.find((b) => b.id === targetBoxId)?.title || 'Node'}]...`,
    }));

    const delay = (ms: number) => cancellableDelay(ms, myRunId);

    try {
      const targetIdx = cfg.aiBoxes.findIndex((b) => b.id === targetBoxId);
      const remainingAiBoxes = targetIdx >= 0 ? cfg.aiBoxes.slice(targetIdx + 1) : [];

      for (const nextBox of remainingAiBoxes) {
        if (isRunStopped(myRunId)) return;
        if (!nextBox.enabled || updatedCompleted.includes(nextBox.id)) continue;
        const isWatermark = isWatermarkAIBox(nextBox);
        const isCropStudio = isCropStudioBox(nextBox);
        const isTextFormat = isTextFormatAIBox(nextBox);
        const isExtensionAutofill = isExtensionAutofillBox(nextBox);
        const isMarketplace = isMarketplaceBox(nextBox);
        const isPropertyList = isPropertyListBox(nextBox);

        safeSetExecutionState(myRunId, (prev) => ({
          ...prev!,
          activeNodeIds: [nextBox.id],
          currentStepMessage: isCropStudio
            ? `✂️ Processing Studio crop formats [${nextBox.title || 'Photo Format & Crop'}]...`
            : isWatermark
            ? `✂️ Applying photo crop & frame preset [${nextBox.title || 'Format'}]...`
            : isMarketplace
            ? `🏷️ Opening FB Marketplace [${nextBox.title || 'FB Marketplace'}]...`
            : isExtensionAutofill
            ? `🔌 Pushing joined data to Extension [${(nextBox as any).extensionBoxId || nextBox.title || 'Extension Autofill'}]...`
            : isTextFormat
            ? `📝 Formatting AI copy with [${nextBox.title || 'Format Preset'}]...`
            : `⚡ Generating AI copy with [${nextBox.title || 'AI Model'}]...`,
        }));

        if (isGroupPostBox(nextBox) || isLineQuickShareBox(nextBox) || isFolderImagesBox(nextBox)) {
          if (isGroupPostBox(nextBox) && (nextBox as any).autoRun === true && (nextBox as any).groupAutoRunOnWorkflow !== false) {
            window.dispatchEvent(
              new CustomEvent('bave_run_group_post_box', {
                detail: { boxId: nextBox.id, formatId: editingFormat.id },
              })
            );
          }
          if (!updatedCompleted.includes(nextBox.id)) updatedCompleted.push(nextBox.id);
          safeSetExecutionState(myRunId, (prev) => ({
            ...prev!,
            completedNodeIds: [...updatedCompleted],
            activeNodeIds: [],
            currentStepMessage: `✓ [${nextBox.title || 'Group Post'}] payload ready`,
          }));
          continue;
        }

        if (isMarketplace) {
          const isMpAutoRun = (nextBox as any).autoRun !== false && (nextBox as any).marketplaceAutoRunOnWorkflow !== false;
          const mpImages = (ctx.imageList || [])
            .map((img: any, idx: number) => ctx.localWatermarkedMap?.[idx] || img.stored_url || img.source_url)
            .filter(Boolean);
          await runMarketplaceBoxStep(
            nextBox,
            cfg,
            ctx.generatedOutputsMap || {},
            ctx.rawCaption || '',
            ctx.primaryCopy || '',
            mpImages,
            ctx.projName || '',
            isMpAutoRun,
            editingFormat.id
          );
          if (isMpAutoRun && !updatedCompleted.includes(nextBox.id)) updatedCompleted.push(nextBox.id);
          safeSetExecutionState(myRunId, (prev) => ({
            ...prev!,
            completedNodeIds: [...updatedCompleted],
            activeNodeIds: [],
            currentStepMessage: isMpAutoRun
              ? `🏷️ AI filled fields & opening FB Marketplace [${nextBox.title || 'FB Marketplace'}]...`
              : `⏸️ [${nextBox.title || 'FB Marketplace'}] AI filled fields · Auto-Run is Off (Manual click).`,
          }));
          continue;
        }

        if (isPropertyList) {
          const isPlAutoSave = (nextBox as any).autoRun !== false && (nextBox as any).propertyAutoSaveOnRun !== false;
          const plImages = (ctx.imageList || [])
            .map((img: any, idx: number) => ctx.localWatermarkedMap?.[idx] || img.stored_url || img.source_url)
            .filter(Boolean);
          const savedProp = await runPropertyListBoxStep(
            nextBox,
            cfg,
            ctx.generatedOutputsMap || {},
            ctx.rawCaption || '',
            ctx.primaryCopy || '',
            plImages,
            ctx.projName || '',
            (ctx as any).sourceUrl || (ctx as any).url || '',
            isPlAutoSave,
            editingFormat.id,
            (ctx as any).listingCode || workflowContextRef.current?.listingCode || ''
          );
          if (isPlAutoSave && !updatedCompleted.includes(nextBox.id)) updatedCompleted.push(nextBox.id);
          safeSetExecutionState(myRunId, (prev) => ({
            ...prev!,
            completedNodeIds: [...updatedCompleted],
            activeNodeIds: [],
            currentStepMessage: isPlAutoSave
              ? `Saved "${savedProp?.title || 'Property'}" to Properties List`
              : `[${nextBox.title || 'Properties List'}] AI extracted fields (Auto-Save Off)`,
          }));
          continue;
        }

        if (isExtensionAutofill) {
          const isExtAutoRun = (nextBox as any).autoRun !== false && (nextBox as any).extensionAutoRunOnWorkflow !== false;
          if (!isExtAutoRun) {
            safeSetExecutionState(myRunId, (prev) => ({
              ...prev!,
              activeNodeIds: [],
              currentStepMessage: `⏸️ [${(nextBox as any).extensionBoxId || nextBox.title || 'Extension'}] Auto-Run is Off (Manual click). Ready.`,
            }));
            continue;
          }
          const inConns = (cfg.connections || []).filter((c: any) => c.toNodeId === nextBox.id);
          const inIds = inConns.map((c: any) => c.fromNodeId);
          const extPlatform = (nextBox as any).extensionPlatform || 'auto';
          const descSrcId = (nextBox as any).extensionDescriptionSourceId || 'auto';
          const descSrcList: string[] = Array.isArray((nextBox as any).extensionDescriptionSources)
            ? (nextBox as any).extensionDescriptionSources.filter((id: string) => inIds.includes(id))
            : (descSrcId !== 'auto' && inIds.includes(descSrcId) ? [descSrcId] : []);
          const titleSrcId = (nextBox as any).extensionTitleSourceId || 'auto';
          const outMap = ctx.generatedOutputsMap || {};

          let extText = '';
          if (descSrcList.length > 0) {
            extText = descSrcList
              .map((id) => outMap[id] || '')
              .map((t) => t.trim())
              .filter(Boolean)
              .join('\n\n');
          } else {
            for (const fid of inIds) {
              if (outMap[fid]) {
                extText = outMap[fid];
                break;
              }
            }
          }
          if (!extText) {
            extText = ctx.primaryCopy || ctx.rawCaption || '';
          }
          extText = resolveEndDescriptionOverride(nextBox, extText).effectiveDescription;

          const extImages = (ctx.imageList || [])
            .map((img: any, idx: number) => ctx.localWatermarkedMap?.[idx] || img.stored_url || img.source_url)
            .filter(Boolean);

          let firstLineTitle = '';
          if (extPlatform !== 'meta') {
            if (titleSrcId !== 'auto' && outMap[titleSrcId]) {
              firstLineTitle = outMap[titleSrcId].split('\n').map((l: string) => l.trim()).find(Boolean) || '';
            } else {
              firstLineTitle = (extText || '').split('\n').map((l: string) => l.trim()).find(Boolean) || ctx.projName || 'Joined Post';
            }
          }

          const contBatchItem = activeBatchItemIdRef.current
            ? batchItemsRef.current.find((it) => it.id === activeBatchItemIdRef.current)
            : undefined;
          if ((nextBox as any).extensionBrowserMode === 'internal') {
            const hSrcId = (nextBox as any).extensionHashtagsSourceId || 'auto';
            const hSrcList: string[] = Array.isArray((nextBox as any).extensionHashtagsSourceIds)
              ? (nextBox as any).extensionHashtagsSourceIds.filter((id: string) => inIds.includes(id))
              : (hSrcId !== 'auto' && inIds.includes(hSrcId) ? [hSrcId] : []);
            const hRaw = hSrcList.map((id) => outMap[id] || '').filter(Boolean).join(' ');
            const parsedTags = Array.from(new Set((hRaw.match(/#[A-Za-z0-9_\u0E00-\u0E7F]+/g) || []).map((t) => t.trim())));
            const resolvedInternalImgs = resolveExtensionImagesWithSources(nextBox, cfg, inIds, extImages, editingFormat.id);
            await dispatchInternalSocialAutofill(nextBox, {
              platform: extPlatform,
              title: firstLineTitle.slice(0, 90),
              description: extText,
              hashtags: parsedTags,
              imageUrls: resolvedInternalImgs,
              batchItemId: contBatchItem?.id || '',
              batchIndex: contBatchItem?.index,
              batchTotal: contBatchItem ? batchItemsRef.current.length || undefined : undefined,
              queueMode: contBatchItem && batchItemsRef.current.length > 1 ? 'enqueue' : 'replace',
              dispatchId: contBatchItem ? `ext_${nextBox.id}_${contBatchItem.id}` : `ext_${nextBox.id}`,
              formatId: editingFormat.id,
            });
            if (!updatedCompleted.includes(nextBox.id)) updatedCompleted.push(nextBox.id);
            safeSetExecutionState(myRunId, (prev) => ({
              ...prev!,
              completedNodeIds: [...updatedCompleted],
              activeNodeIds: [],
              currentStepMessage: `✓ ${(nextBox as any).extensionInternalFillMode === 'auto' ? 'Filled' : 'Opened'} in Internal Browser [${(nextBox as any).extensionBoxId || nextBox.title}]`,
            }));
            continue;
          }

          await fetch('http://127.0.0.1:9224/dispatch-post', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: contBatchItem ? `ext_${nextBox.id}_${contBatchItem.id}` : `ext_${nextBox.id}`,
              boxId: (nextBox as any).extensionBoxId || nextBox.id,
              boxLabel: nextBox.title || 'Extension Autofill',
              profileKey: (nextBox as any).extensionProfileKey || '',
              platform: extPlatform,
              title: extPlatform === 'meta' ? '' : firstLineTitle.slice(0, 90),
              description: extText,
              images: extImages.map((u: string, i: number) => ({
                id: `${nextBox.id}_img_${i}`,
                name: `photo_${i + 1}.jpg`,
                url: u,
                selected: true,
              })),
              batchSize: Number((nextBox as any).extensionBatchSize) || 5,
              ...(contBatchItem
                ? {
                    batchItemId: contBatchItem.id,
                    batchIndex: contBatchItem.index,
                    listingCode: contBatchItem.listingCode || '',
                    sourceUrl: contBatchItem.url || '',
                  }
                : {}),
            }),
          }).catch(() => {});

          if (!updatedCompleted.includes(nextBox.id)) updatedCompleted.push(nextBox.id);
          safeSetExecutionState(myRunId, (prev) => ({
            ...prev!,
            completedNodeIds: [...updatedCompleted],
            activeNodeIds: [],
            currentStepMessage: `✓ Pushed to Extension [${(nextBox as any).extensionBoxId || nextBox.title}]`,
          }));
          continue;
        }

        if (isWatermark || isCropStudio) {
          if (!ctx.imageList || ctx.imageList.length === 0) {
            console.warn(`Skipping watermark box [${nextBox.title}] because imageList is empty`);
            return;
          }
          const savedFormats = getSavedCropFormats();
          const baseFormat =
            savedFormats.find((f) => f.id === nextBox.cropFormatId || f.id === nextBox.templateId || f.id === nextBox.watermarkPresetId) ||
            savedFormats.find((f) => nextBox.templateText && f.name.toLowerCase() === nextBox.templateText.toLowerCase()) ||
            savedFormats.find((f) => nextBox.title && f.name && nextBox.title.toLowerCase().includes(f.name.toLowerCase())) ||
            ((nextBox.title?.toLowerCase().includes('fb') || nextBox.templateText?.toLowerCase().includes('fb'))
              ? savedFormats.find((f) => f.name.toLowerCase().includes('fb'))
              : null) ||
            savedFormats[0];

          const activeWk = typeof window !== 'undefined' ? loadActiveWatermarkConfig() : null;
          const targetFormat: CropStudioFormat = {
            ...baseFormat,
            targetWidth: nextBox.targetWidth || baseFormat?.targetWidth || 1080,
            targetHeight: nextBox.targetHeight || baseFormat?.targetHeight || 1350,
            aspect: nextBox.aspect || baseFormat?.aspect || '4:5',
            fitMode: (nextBox.fitMode || baseFormat?.fitMode || 'cover') as any,
            focusPosition: (nextBox.focusPosition || baseFormat?.focusPosition || 'center') as any,
            cropZoom: nextBox.cropZoom || baseFormat?.cropZoom || 1,
            watermarkConfig:
              nextBox.watermarkConfig ||
              baseFormat?.watermarkConfig ||
              (activeWk?.config?.enabled ? activeWk.config : undefined),
          };

          const isUpstreamEnhance = (cfg.connections || []).some((c: any) => {
            if (c.toNodeId === nextBox.id) {
              const upBox = (cfg.aiBoxes || []).find((b) => b.id === c.fromNodeId);
              return upBox && (isExternalBrowserAIBox(upBox) || upBox.processType === 'image_enhance' || upBox.title?.toLowerCase().includes('enhance') || upBox.browserGroupName?.toLowerCase().includes('enhance'));
            }
            return false;
          }) || nextBox.imageSource === 'enhance';

          const activeEnhanced = { ...(enhancedPhotos || {}), ...ctx.localWatermarkedMap };
          const hasEnhanced = Object.keys(activeEnhanced).length > 0;
          const imagesToFormat: Array<{ index: number; url: string }> = [];

          if (isUpstreamEnhance || nextBox.imageSource === 'enhance') {
            if (hasEnhanced) {
              for (let i = 0; i < ctx.imageList.length; i++) {
                const img = ctx.imageList[i];
                const enhUrl = activeEnhanced[img.index] || activeEnhanced[i] || activeEnhanced[i + 1] || activeEnhanced[img.index + 1];
                if (enhUrl) {
                  imagesToFormat.push({ index: img.index ?? i, url: enhUrl });
                }
              }
            } else {
              for (let i = 0; i < ctx.imageList.length; i++) {
                const img = ctx.imageList[i];
                const rawUrl = img.stored_url
                  ? (img.stored_url.startsWith('http') ? img.stored_url : `http://localhost:8085${img.stored_url}`)
                  : img.source_url;
                if (rawUrl) imagesToFormat.push({ index: img.index ?? i, url: rawUrl });
              }
            }
          } else {
            for (let i = 0; i < ctx.imageList.length; i++) {
              const img = ctx.imageList[i];
              const rawUrl = img.stored_url
                ? (img.stored_url.startsWith('http') ? img.stored_url : `http://localhost:8085${img.stored_url}`)
                : img.source_url;
              if (rawUrl) imagesToFormat.push({ index: img.index ?? i, url: rawUrl });
            }
          }

          let finalImagesToFormat = imagesToFormat;
          if (Array.isArray(nextBox.selectedImageIndices) && nextBox.selectedImageIndices.length > 0) {
            const selectedSet = new Set(nextBox.selectedImageIndices);
            const matched = imagesToFormat.filter((item, idx) => selectedSet.has(item.index + 1) || selectedSet.has(item.index) || selectedSet.has(idx + 1));
            if (matched.length > 0) {
              finalImagesToFormat = matched;
            }
          }

          for (const item of finalImagesToFormat) {
            if (isRunStopped(myRunId)) return;
            try {
              const formattedDataUrl = await formatImageWithCropFormat(item.url, targetFormat);
              if (isRunStopped(myRunId)) return;
              ctx.localWatermarkedMap[item.index] = formattedDataUrl;
            } catch (err) {
              ctx.localWatermarkedMap[item.index] = item.url;
            }
          }
          if (isRunStopped(myRunId)) return;
          setWatermarkedPhotos((prev) => ({ ...prev, ...ctx.localWatermarkedMap }));
          await delay(400);
          if (isRunStopped(myRunId)) return;
        } else {
          const inConns = (cfg.connections || []).filter((c) => c.toNodeId === nextBox.id);
          const upstreamBoxId = inConns[0]?.fromNodeId;
          const upstreamText =
            (upstreamBoxId && ctx.generatedOutputsMap[upstreamBoxId]) ||
            (upstreamBoxId === 'get-content' ? ctx.rawCaption : '') ||
            ctx.primaryCopy ||
            ctx.rawCaption;

          let nextCopy = '';
          const resolvedNext = resolveBoxPromptAndModel(nextBox, cfg, isTextFormat);
          try {
            nextCopy = await requestAIGeneration({
              provider: resolvedNext.aiProvider,
              model: resolvedNext.aiModel,
              template_id: nextBox.templateId || '',
              template_name: nextBox.title || 'Dynamic Real Estate Copywriter',
              template_text: resolvedNext.promptToUse || nextBox.templateText || '',
              raw_content: upstreamText,
              custom_prompt:
                resolvedNext.effectiveCustomPrompt ||
                nextBox.customPrompt ||
                (isTextFormat
                  ? `Format this real estate listing according to the ${nextBox.title || 'preset'} style. Maintain all property details, price, contact numbers, and formatting clean and attractive.`
                  : ''),
            }, signal);
          } catch (err) {
            if (isRunStopped(myRunId)) return;
            console.warn('Next AI step threw:', err);
          }

          if (isRunStopped(myRunId)) return;

          if (!nextCopy || nextCopy.trim().length === 0) {
            nextCopy = upstreamText;
          }

          if (!nextCopy || nextCopy.trim().length === 0) {
            safeSetExecutionState(myRunId, (prev) => ({
              ...prev!,
              isRunning: false,
              hasError: true,
              activeNodeIds: [nextBox.id],
              failedNodeIds: [nextBox.id],
              currentStepMessage: `❌ AI generation failed for [${nextBox.title || 'Formatted Content'}]. Please write/fix content or re-generate to continue.`,
            }));
            setIsRunningWorkflow(false);
            (window as any).__isWorkflowProcessing = false;
            canvasRef.current?.openNodeDrawer(nextBox.id);
            return;
          }

          ctx.generatedOutputsMap[nextBox.id] = nextCopy;
          if (!ctx.primaryCopy || isTextFormat) ctx.primaryCopy = nextCopy;
          setAiGeneratedOutputs((prev) => ({ ...prev, [nextBox.id]: nextCopy }));
          setAiGeneratedCopy(nextCopy);
          safeSetExecutionState(myRunId, (prev) => ({
            ...prev!,
            completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), nextBox.id])),
            activeNodeIds: [],
          }));
          await delay(300);
          if (isRunStopped(myRunId)) return;
        }
      }

      if (isRunStopped(myRunId)) return;

      await executeDownstreamWorkflow({
        cfg,
        rawCaption: ctx.rawCaption || extractedContent,
        imageList: ctx.imageList.length > 0 ? ctx.imageList : extractedImages,
        propData: ctx.propData || propertyData,
        projName: ctx.projName || projectName,
        localWatermarkedMap: { ...watermarkedPhotos, ...ctx.localWatermarkedMap },
        generatedOutputsMap: { ...aiGeneratedOutputs, ...ctx.generatedOutputsMap },
        primaryCopy: ctx.primaryCopy || aiGeneratedCopy,
        targetUrl: ctx.targetUrl || runFacebookUrl,
        myRunId,
        signal,
      });
    } finally {
      if (runIdRef.current === myRunId) {
        setIsRunningWorkflow(false);
        (window as any).__isWorkflowProcessing = false;
        (window as any).__workflowConfirmLeave = null;
      }
    }
  };

  // Run ONLY this specific node / step (supports 'current' link or 'all' extracted links in batch)
  const handleRunFromStep = async (nodeId: string, options?: { scope?: 'current' | 'all' }) => {
    if (!editingFormat?.config) return;
    const cfg = editingFormat.config;
    const scope = options?.scope === 'all' ? 'all' : 'current';

    // When running a step across ALL batch links: sync active item first, then process every non-skipped link
    if (scope === 'all' && batchItemsRef.current.length > 1) {
      const prevActiveId = activeBatchItemIdRef.current;
      if (prevActiveId) {
        updateBatchItemById(prevActiveId, (prev) => ({
          ...prev,
          rawCaption: extractedContent,
          extractedImages,
          propertyData,
          projectName,
          aiGeneratedOutputs,
          aiGeneratedCopy,
          watermarkedPhotos,
          enhancedPhotos,
          lineLastResults,
          executionState,
          updatedAt: Date.now(),
        }));
      }

      const runnableItems = batchItemsRef.current.filter((it) => it.status !== 'skipped');
      if (runnableItems.length === 0) return;

      if (nodeId === 'trigger') {
        await executeBatchWorkflow(
          runnableItems.map((it) => it.url),
          new Set(runnableItems.map((it) => it.id))
        );
        return;
      }

      runIdRef.current += 1;
      const batchStepRunId = runIdRef.current;
      setIsRunningWorkflow(true);
      isCancelledRef.current = false;
      (window as any).__isWorkflowProcessing = true;

      const targetBox = cfg.aiBoxes?.find((b) => b.id === nodeId);
      const stepLabel = nodeId === 'get-content'
        ? 'Get Content Branch'
        : nodeId === 'get-images'
          ? 'Get Images Branch'
          : (targetBox?.title || 'Step');

      setExecutionState((prev) => {
        const nextErrors = { ...(prev?.nodeErrors || {}) };
        delete nextErrors[nodeId];
        return {
          ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
          isRunning: true,
          activeNodeIds: Array.from(new Set([...(prev?.activeNodeIds || []), nodeId])),
          completedNodeIds: (prev?.completedNodeIds || []).filter((id) => id !== nodeId),
          failedNodeIds: (prev?.failedNodeIds || []).filter((id) => id !== nodeId),
          nodeErrors: nextErrors,
          currentStepMessage: `Running [${stepLabel}] across all ${runnableItems.length} links (0/${runnableItems.length})...`,
        };
      });

      let doneCount = 0;
      let errCount = 0;
      let cursor = 0;
      const isOrderedBox = Boolean(targetBox && (isGoogleSheetBox(targetBox) || isLineSendBox(targetBox) || isExtensionAutofillBox(targetBox) || isMarketplaceBox(targetBox) || isPropertyListBox(targetBox)));
      const concurrency = isOrderedBox ? 1 : Math.min(4, runnableItems.length);
      if (targetBox && isExtensionAutofillBox(targetBox) && (targetBox as any).extensionBrowserMode === 'internal' && runnableItems.length > 1) {
        try {
          window.dispatchEvent(
            new CustomEvent('bave_clear_insite_queue', {
              detail: { formatId: editingFormat.id, boxIds: [(targetBox as any).extensionBoxId, targetBox.id].filter(Boolean) },
            })
          );
        } catch {}
      }

      const runForItem = async (item: BatchLinkItem) => {
        if (isRunStopped(batchStepRunId)) return;
        if (nodeId === 'get-content' || nodeId === 'get-images') {
          await executeCanvasWorkflow(item.url, {
            batchItemId: item.id,
            batchIndex: item.index,
            startFromNodeId: nodeId,
            keepRunAlive: true,
          });
          return;
        }
        if (!targetBox) return;

        if (isMarketplaceBox(targetBox)) {
          const mpImages = (item.extractedImages || [])
            .map((img: any, idx: number) => item.watermarkedPhotos?.[idx] || img.stored_url || img.source_url)
            .filter(Boolean);
          await runMarketplaceBoxStep(
            targetBox,
            cfg,
            item.aiGeneratedOutputs || {},
            item.rawCaption || '',
            item.aiGeneratedCopy || '',
            mpImages,
            item.title || '',
            true,
            editingFormat.id
          );
          return;
        }

        if (isPropertyListBox(targetBox)) {
          const plImages = (item.extractedImages || [])
            .map((img: any, idx: number) => item.watermarkedPhotos?.[idx] || img.stored_url || img.source_url)
            .filter(Boolean);
          await runPropertyListBoxStep(
            targetBox,
            cfg,
            item.aiGeneratedOutputs || {},
            item.rawCaption || '',
            item.aiGeneratedCopy || '',
            plImages,
            item.title || '',
            item.url || '',
            true,
            editingFormat.id,
            item.listingCode || ''
          );
          return;
        }

        if (isExtensionAutofillBox(targetBox)) {
          const inConns = (cfg.connections || []).filter((c: any) => c.toNodeId === targetBox.id);
          const inIds = inConns.map((c: any) => c.fromNodeId);
          const extPlatform = (targetBox as any).extensionPlatform || 'auto';
          const descSrcId = (targetBox as any).extensionDescriptionSourceId || 'auto';
          const descSrcList: string[] = Array.isArray((targetBox as any).extensionDescriptionSources)
            ? (targetBox as any).extensionDescriptionSources.filter((id: string) => inIds.includes(id))
            : (descSrcId !== 'auto' && inIds.includes(descSrcId) ? [descSrcId] : []);
          const titleSrcId = (targetBox as any).extensionTitleSourceId || 'auto';

          let extText = descSrcList.length > 0
            ? descSrcList.map((id) => item.aiGeneratedOutputs?.[id] || '').map((t) => t.trim()).filter(Boolean).join('\n\n')
            : (inIds.map((fid) => item.aiGeneratedOutputs?.[fid]).find(Boolean) || '');
          if (!extText) extText = item.aiGeneratedCopy || item.rawCaption || '';
          extText = resolveEndDescriptionOverride(targetBox, extText).effectiveDescription;

          const extImages = (item.extractedImages || [])
            .map((img: any, idx: number) => item.watermarkedPhotos?.[idx] || img.stored_url || img.source_url)
            .filter(Boolean);
          const firstLineTitle = extPlatform === 'meta'
            ? ''
            : ((titleSrcId !== 'auto' && item.aiGeneratedOutputs?.[titleSrcId]
                ? item.aiGeneratedOutputs[titleSrcId]
                : extText).split('\n').map((l) => l.trim()).find(Boolean) || item.projectName || 'Joined Post');

          const extDispatchId = `ext_${targetBox.id}_${item.id}`;
          if ((targetBox as any).extensionBrowserMode === 'internal') {
            const hSrcId = (targetBox as any).extensionHashtagsSourceId || 'auto';
            const hSrcList: string[] = Array.isArray((targetBox as any).extensionHashtagsSourceIds)
              ? (targetBox as any).extensionHashtagsSourceIds.filter((id: string) => inIds.includes(id))
              : (hSrcId !== 'auto' && inIds.includes(hSrcId) ? [hSrcId] : []);
            const hRaw = hSrcList.map((id) => item.aiGeneratedOutputs?.[id] || '').filter(Boolean).join(' ');
            const parsedTags = Array.from(new Set((hRaw.match(/#[A-Za-z0-9_\u0E00-\u0E7F]+/g) || []).map((t) => t.trim())));
            const resolvedInternalImgs = resolveExtensionImagesWithSources(targetBox, cfg, inIds, extImages, editingFormat.id);
            await dispatchInternalSocialAutofill(targetBox, {
              platform: extPlatform,
              title: firstLineTitle.slice(0, 90),
              description: extText,
              hashtags: parsedTags,
              imageUrls: resolvedInternalImgs,
              batchItemId: item.id,
              batchIndex: item.index,
              batchTotal: runnableItems.length,
              queueMode: runnableItems.length > 1 ? 'enqueue' : 'replace',
              dispatchId: extDispatchId,
              formatId: editingFormat.id,
            });
            updateBatchItemById(item.id, (prev) => ({
              ...prev,
              extensionStatus: 'queued',
              extensionDispatchIds: prev.extensionDispatchIds.includes(extDispatchId)
                ? prev.extensionDispatchIds
                : [...prev.extensionDispatchIds, extDispatchId],
              updatedAt: Date.now(),
            }));
            return;
          }

          await fetch('http://127.0.0.1:9224/dispatch-post', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: extDispatchId,
              boxId: (targetBox as any).extensionBoxId || targetBox.id,
              boxLabel: targetBox.title || 'Extension Autofill',
              profileKey: (targetBox as any).extensionProfileKey || '',
              platform: extPlatform,
              title: firstLineTitle.slice(0, 90),
              description: extText,
              images: extImages.map((u: string, i: number) => ({
                id: `${targetBox.id}_img_${i}`,
                name: `photo_${i + 1}.jpg`,
                url: u,
                selected: true,
              })),
              batchSize: Number((targetBox as any).extensionBatchSize) || 5,
              batchItemId: item.id,
              batchIndex: item.index,
              sourceUrl: item.url,
              listingCode: item.listingCode || '',
            }),
          });
          updateBatchItemById(item.id, (prev) => ({
            ...prev,
            extensionStatus: 'queued',
            extensionDispatchIds: prev.extensionDispatchIds.includes(extDispatchId)
              ? prev.extensionDispatchIds
              : [...prev.extensionDispatchIds, extDispatchId],
            updatedAt: Date.now(),
          }));
          return;
        }

        if (!isWatermarkAIBox(targetBox) && !isCropStudioBox(targetBox) && !isExternalBrowserAIBox(targetBox)) {
          const isMainTextAi = isTextAIBox(targetBox, cfg.connections) && !isTextFormatAIBox(targetBox);
          const childFormatBoxes = isMainTextAi ? getConnectedChildFormatBoxes(cfg, nodeId) : [];
          if (childFormatBoxes.length > 0) {
            await Promise.all([
              ...childFormatBoxes.map((ch) => handleRegenerateBoxOutput(ch.id, item)),
              handleRegenerateBoxOutput(nodeId, item),
            ]);
          } else {
            await handleRegenerateBoxOutput(nodeId, item);
          }
        }
      };

      try {
        await Promise.all(
          Array.from({ length: concurrency }, async () => {
            while (cursor < runnableItems.length && !isRunStopped(batchStepRunId)) {
              const item = runnableItems[cursor++];
              if (!item) break;
              try {
                await runForItem(item);
              } catch (err) {
                console.warn(`Batch step failed for link #${item.index + 1}:`, err);
                errCount += 1;
              } finally {
                doneCount += 1;
                setExecutionState((prev) => ({
                  ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
                  isRunning: true,
                  activeNodeIds: Array.from(new Set([...(prev?.activeNodeIds || []), nodeId])),
                  currentStepMessage: `Running [${stepLabel}] across ${runnableItems.length} links (${doneCount}/${runnableItems.length})...`,
                }));
              }
            }
          })
        );

        const wasStopped = isRunStopped(batchStepRunId);
        setExecutionState((prev) => {
          const remaining = (prev?.activeNodeIds || []).filter((id) => id !== nodeId);
          return {
            ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
            isRunning: remaining.length > 0,
            activeNodeIds: remaining,
            hasError: errCount > 0 && doneCount === errCount,
            completedNodeIds: wasStopped
              ? (prev?.completedNodeIds || [])
              : Array.from(new Set([...(prev?.completedNodeIds || []), nodeId])),
            currentStepMessage: wasStopped
              ? `⏹ Stopped [${stepLabel}] (${doneCount}/${runnableItems.length})`
              : `✓ Finished [${stepLabel}] for all ${runnableItems.length - errCount}/${runnableItems.length} links${errCount > 0 ? ` (${errCount} failed)` : ''}!`,
          };
        });
      } finally {
        if (runIdRef.current === batchStepRunId) {
          setIsRunningWorkflow(false);
          (window as any).__isWorkflowProcessing = false;
        }
      }
      return;
    }

    // 1. If clicking trigger:
    if (nodeId === 'trigger') {
      const isManual = cfg.trigger?.sourceMode === 'manual';
      if (isManual) {
        executeCanvasWorkflow('');
        return;
      }
      const url = (runFacebookUrl || workflowContextRef.current?.targetUrl || '').trim();
      if (url) {
        executeCanvasWorkflow(url);
      } else {
        setIsRunModalOpen(true);
      }
      return;
    }

    // 2. If running an AI Box (Format Preset, AI Model, Prompt Generator, Chrome Tab Group, etc.):
    const targetBox = cfg.aiBoxes?.find((b) => b.id === nodeId);
    if (targetBox) {
      // 2a-insite. Child Tab Group node single-step execution — run inside above connected parent Browser/Profile
      const parentConnectedProfile = (cfg.aiBoxes || []).find(
        (b: any) =>
          (cfg.connections || []).some(
            (c: any) => (c.fromNodeId === b.id && c.toNodeId === targetBox.id) || (c.fromNodeId === targetBox.id && c.toNodeId === b.id)
          ) &&
          (isInsiteProfileBox(b) || isChromeProfileAIBox(b) || (b as any).processType === 'insite_profile' || (b as any).processType === 'chrome_profile')
      );
      const grandparentBrowserBox = parentConnectedProfile
        ? (cfg.aiBoxes || []).find(
            (b: any) =>
              (cfg.connections || []).some((c: any) => c.fromNodeId === b.id && c.toNodeId === parentConnectedProfile.id) &&
              (isInsiteExternalBrowserMainBox(b) || isExternalBrowserAIBox(b))
          )
        : null;
      const shouldRunInsiteForTabGroup = parentConnectedProfile
        ? (grandparentBrowserBox
            ? isInsiteExternalBrowserMainBox(grandparentBrowserBox)
            : (isInsiteProfileBox(parentConnectedProfile) || (parentConnectedProfile as any).processType === 'insite_profile'))
        : (isInsiteTabGroupBox(targetBox) || (targetBox as any).processType === 'insite_tab_group');

      const insiteBridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;

      const executeSingleInsiteTabGroup = async (tgBox: any, parentProfBox: any) => {
        const tgId = tgBox.id;
        const profKey = (tgBox as any).browserProfileKey || parentProfBox?.browserProfileKey || parentProfBox?.browserProfileName || 'default';
        const profName = (tgBox as any).browserProfileName || parentProfBox?.browserProfileName || parentProfBox?.title || profKey;
        const groupName = tgBox.browserGroupName || tgBox.title || 'Enhance IMG';
        const imgs = extractedImages.length > 0 ? extractedImages : (workflowContextRef.current?.imageList || []);
        const isHeroTab =
          groupName.toLowerCase().includes('hero') ||
          groupName.toLowerCase().includes('stage') ||
          (tgBox.title || '').toLowerCase().includes('hero') ||
          (tgBox as any).tabGroupMode === 'generate' ||
          (tgBox as any).processKind === 'generate_image';
        const isDirect = (tgBox as any).stagingMode === 'direct_tab2' || (tgBox as any).skipTab1 === true || (tgBox as any).workerTabCount === 1;
        const workerCount = Number((tgBox as any).workerTabCount || (isHeroTab ? (isDirect ? 1 : 2) : 4));
        const autoDeleteChat = Boolean((tgBox as any).autoNewChatAndDelete);
        const reuseTabs = !autoDeleteChat && (tgBox as any).reuseSessionTabs !== false && (tgBox as any).workerTabMode !== 'new_tabs';
        let targetUrls: string[] = [];
        if (reuseTabs) {
          try {
            const memTabs = await fetchMemorizedTabs(groupName, profKey);
            if (Array.isArray(memTabs) && memTabs.length > 0) {
              targetUrls = memTabs.map((t) => t.url).filter(Boolean);
            }
          } catch {}
        }
        if (targetUrls.length === 0) {
          targetUrls = (tgBox.browserGroupTabUrls || []).filter(Boolean);
        }
        if (targetUrls.length === 0 || !reuseTabs) targetUrls = Array(workerCount).fill('https://chatgpt.com/');
        else targetUrls = targetUrls.slice(0, workerCount);
        while (targetUrls.length < workerCount) targetUrls.push('https://chatgpt.com/');

        if (!insiteBridge?.insiteTabsRunEnhance) {
          setExecutionState((prev) => ({
            ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
            isRunning: false,
            activeNodeIds: (prev?.activeNodeIds || []).filter((x) => x !== tgId),
            failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), tgId])),
            hasError: true,
            currentStepMessage: `⚠️ Insite Tab Automation requires BoltHaven Electron Desktop App.`,
          }));
          return;
        }

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bave_open_insite_tabs', {
            detail: {
              formatId: editingFormat.id,
              profileKey: profKey,
              profileName: profName,
              groupName,
              boxId: tgId,
              boxLabel: tgBox.title || groupName,
              managedByCaller: true,
              tabUrls: targetUrls,
              workerCount,
              minimized: false,
            },
          }));
        }

        setExecutionState((prev) => ({
          ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
          isRunning: true,
          activeNodeIds: Array.from(new Set([...(prev?.activeNodeIds || []), tgId])),
          failedNodeIds: (prev?.failedNodeIds || []).filter((x) => x !== tgId),
          currentStepMessage: `Executing Insite Tab Group [${groupName}] inside Insite Browser...`,
        }));

        try {
          const targetPromptAiId = (tgBox as any)?.selectedUpstreamAiId;
          const promptToUse =
            (targetPromptAiId && aiGeneratedOutputs[targetPromptAiId]) ||
            resolvePromptForBrowserNode(tgBox, {
              title: projectName || propertyData?.title || 'Featured Property Listing',
              width: (tgBox as any).outputWidth || 1080,
              height: (tgBox as any).outputHeight || 1350,
            });
          if (isHeroTab) {
            const heroLookupTexts: Record<string, string> = {
              ...aiGeneratedOutputs,
              'get-content': extractedContent || '',
            };
            const heroSteps = Array.isArray((tgBox as any)?.imageAttachmentSteps)
              ? (tgBox as any).imageAttachmentSteps
              : [];
            const hasLookup = heroSteps.some(
              (st: any) => st?.enabled !== false && st?.sourceType === 'folder' && st?.folderLookupSourceId && st.folderLookupSourceId !== 'manual'
            );
            const resolvedStepImgs = (tgBox as any)?.useCondoImages !== false && hasLookup
              ? await resolveDynamicFolderStepsPhotos(heroSteps, heroLookupTexts, (tgBox as any).browserCondoName || projectName || '')
              : [];
            const heroAttachImgs = resolvedStepImgs.length > 0
              ? resolvedStepImgs
              : imgs.slice(0, 4).map((im) => im.stored_url || im.source_url).filter(Boolean);
            const useRef = (tgBox as any).useReferenceImage !== false;
            const resolvedRef = useRef
              ? ((tgBox as any).referenceImage || getPersistedReferenceImage(tgId) || (await loadPersistedReferenceImageAsync(tgId)) || '')
              : '';
            const isTk = groupName.toLowerCase().includes('tiktok') || (tgBox.title || '').toLowerCase().includes('tiktok');
            const isBh = groupName.toLowerCase().includes('bolt') || (tgBox.title || '').toLowerCase().includes('bolt');
            const isDot = groupName.toLowerCase().includes('dot') || (tgBox.title || '').toLowerCase().includes('dot');
            const heroPrefix = isTk ? (isBh ? 'bolthaven_tiktok_hero' : (isDot ? 'dot_tiktok_hero' : 'tiktok_hero')) : 'fb_hero';
            const heroRes = await insiteBridge.insiteTabsRunHero({
              profileKey: profKey,
              profileName: profName,
              groupName,
              nodeId: tgId,
              boxId: tgId,
              boxLabel: tgBox.title || groupName,
              canvasId: editingFormat.id,
              tabUrls: targetUrls,
              skipTab1: isDirect,
              condoName: (tgBox as any).browserCondoName || projectName || '',
              initialPrompt: promptToUse,
              referenceImage: resolvedRef,
              images: heroAttachImgs,
              prefix: heroPrefix,
              listingCode: workflowContextRef.current?.listingCode || '',
              reuseSessionTabs: reuseTabs,
              autoDeleteChat,
            });
            const heroUrl = heroRes?.downloaded_image_url || heroRes?.downloaded_data_url;
            if (heroUrl && typeof window !== 'undefined') {
              const payloadObj = {
                url: heroUrl,
                fileName: heroRes?.filename || '',
                filePath: heroRes?.localPath || '',
                condoName: (tgBox as any).browserCondoName || projectName || '',
                nodeId: tgId,
                groupName,
                formatId: editingFormat.id,
                createdAt: new Date().toISOString(),
              };
              if (!groupName.toLowerCase().includes('tiktok')) {
                writeScopedHeroImage(editingFormat.id, tgId, payloadObj);
              } else {
                localStorage.setItem(getScopedHeroImageKey(editingFormat.id, tgId), JSON.stringify(payloadObj));
              }
              dispatchScopedHeroUpdated(editingFormat.id, payloadObj);
            }
            if (autoDeleteChat && heroRes?.ok && heroRes?.allTabsClosed && typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('bave_close_insite_tabs', { detail: { formatId: editingFormat.id } }));
            }
            if (!heroRes?.ok || !heroUrl) {
              throw new Error(heroRes?.error || 'Hero image was not downloaded inside Insite Browser');
            }
          } else {
            const enhanceRes = await insiteBridge.insiteTabsRunEnhance({
              profileKey: profKey,
              profileName: profName,
              groupName,
              nodeId: tgId,
              boxId: tgId,
              boxLabel: tgBox.title || groupName,
              canvasId: editingFormat.id,
              tabUrls: targetUrls,
              workerCount,
              images: imgs.map((im, i) => ({
                index: i + 1,
                original_position: i + 1,
                url: im.stored_url || im.source_url,
                source_url: im.source_url || im.stored_url,
                stored_url: im.stored_url || im.source_url,
                resolved_prompt: promptToUse,
              })),
              prompt: promptToUse,
              listingCode: workflowContextRef.current?.listingCode || '',
              reuseSessionTabs: reuseTabs,
              autoDeleteChat,
            });
            if (enhanceRes?.photosMap && Object.keys(enhanceRes.photosMap).length > 0) {
              setEnhancedPhotos((prev) => ({ ...prev, ...enhanceRes.photosMap }));
              if (workflowContextRef.current) {
                workflowContextRef.current.localWatermarkedMap = {
                  ...(workflowContextRef.current.localWatermarkedMap || {}),
                  ...enhanceRes.photosMap,
                };
              }
            }
            if (autoDeleteChat && enhanceRes?.ok && enhanceRes?.allTabsClosed && typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('bave_close_insite_tabs', { detail: { formatId: editingFormat.id } }));
            }
            if (!enhanceRes?.ok) {
              throw new Error(enhanceRes?.error || 'Enhance images could not be downloaded inside Insite Browser');
            }
          }
          setExecutionState((prev) => {
            const rem = (prev?.activeNodeIds || []).filter((x) => x !== tgId);
            return {
              ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
              isRunning: rem.length > 0,
              activeNodeIds: rem,
              completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), tgId])),
              currentStepMessage: `✓ Finished Insite Tab Group [${groupName}]`,
            };
          });
        } catch (err: any) {
          setExecutionState((prev) => {
            const rem = (prev?.activeNodeIds || []).filter((x) => x !== tgId);
            return {
              ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
              isRunning: rem.length > 0,
              activeNodeIds: rem,
              failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), tgId])),
              hasError: true,
              currentStepMessage: `❌ Failed Insite Tab Group [${groupName}]: ${err?.message || ''}`,
            };
          });
        }
      };

      const isAreConnected = (idA: string, idB: string) =>
        (cfg.connections || []).some(
          (c: any) => (c.fromNodeId === idA && c.toNodeId === idB) || (c.fromNodeId === idB && c.toNodeId === idA)
        );

      // 2a-insite-parent. Running an Insite Profile or Insite External Browser runs ALL enabled child Tab Groups in parallel
      if (isInsiteProfileBox(targetBox) || isInsiteExternalBrowserMainBox(targetBox)) {
        const profilesToRun = isInsiteProfileBox(targetBox)
          ? [targetBox]
          : (cfg.aiBoxes || []).filter(
              (b: any) => isAreConnected(targetBox.id, b.id) && (isInsiteProfileBox(b) || (b as any).processType === 'insite_profile') && b.enabled !== false
            );
        const childPairs: Array<{ tg: any; prof: any }> = [];
        profilesToRun.forEach((pBox: any) => {
          const children = (cfg.aiBoxes || []).filter(
            (b: any) =>
              isAreConnected(pBox.id, b.id) &&
              (isInsiteTabGroupBox(b) || isChromeTabGroupAIBox(b) || (b as any).processType === 'insite_tab_group' || (b as any).processType === 'chrome_tab_group') &&
              b.enabled !== false
          );
          children.forEach((tg: any) => childPairs.push({ tg, prof: pBox }));
        });
        if (childPairs.length > 0) {
          setExecutionState((prev) => ({
            ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
            isRunning: true,
            activeNodeIds: Array.from(new Set([...(prev?.activeNodeIds || []), targetBox.id])),
            currentStepMessage: `🚀 Running ${childPairs.length} Insite Tab Group(s) (max 2 concurrent)...`,
          }));
          const childPoolLimit = Math.min(2, childPairs.length);
          let childCursor = 0;
          await Promise.all(
            Array.from({ length: childPoolLimit }, async () => {
              while (childCursor < childPairs.length) {
                const pair = childPairs[childCursor++];
                if (!pair) break;
                await executeSingleInsiteTabGroup(pair.tg, pair.prof);
              }
            })
          );
          setExecutionState((prev) => {
            const rem = (prev?.activeNodeIds || []).filter((x) => x !== targetBox.id);
            return {
              ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
              isRunning: rem.length > 0,
              activeNodeIds: rem,
              completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), targetBox.id])),
              currentStepMessage: `✓ Finished ${childPairs.length} parallel Insite Tab Group(s)`,
            };
          });
          return;
        }
      }

      if (
        (isInsiteTabGroupBox(targetBox) || isChromeTabGroupAIBox(targetBox) || (targetBox as any).processType === 'insite_tab_group' || (targetBox as any).processType === 'chrome_tab_group') &&
        shouldRunInsiteForTabGroup
      ) {
        await executeSingleInsiteTabGroup(targetBox, parentConnectedProfile);
        return;
      }

      // 2a. Chrome Tab Group node execution
      if (isChromeTabGroupAIBox(targetBox) || (targetBox as any).processType === 'chrome_tab_group') {
        const areBoxesConnected = (idA: string, idB: string) =>
          (cfg.connections || []).some(
            (c: any) => (c.fromNodeId === idA && c.toNodeId === idB) || (c.fromNodeId === idB && c.toNodeId === idA)
          );
        const connectedProfile = (cfg.aiBoxes || []).find(
          (b: any) => areBoxesConnected(targetBox.id, b.id) && (isChromeProfileAIBox(b) || (b as any).processType === 'chrome_profile')
        );
        const profId = connectedProfile?.browserProfileId || (targetBox as any).browserProfileId;
        const profKey = connectedProfile?.browserProfileKey || connectedProfile?.browserProfileName || (targetBox as any).browserProfileKey || 'Profile 2';
        const groupName = targetBox.browserGroupName || targetBox.title || 'Enhance IMG';
        const propId = workflowContextRef.current?.propData?.id || propertyData?.id || `PROP-${Date.now()}`;
        const imgs = extractedImages.length > 0 ? extractedImages : (workflowContextRef.current?.imageList || []);

        if (imgs.length === 0 && !targetBox.title?.toLowerCase().includes('hero') && (targetBox as any).tabGroupMode !== 'generate') {
          setExecutionState((prev) => ({
            ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
            isRunning: false,
            activeNodeIds: [],
            failedNodeIds: [nodeId],
            hasError: true,
            currentStepMessage: `❌ No photos found to process for [${groupName}]. Please extract photos first.`,
          }));
          return;
        }

        setExecutionState((prev) => ({
          ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
          isRunning: true,
          activeNodeIds: [nodeId],
          currentStepMessage: `Executing Tab Group [${groupName}] across Chrome tabs...`,
        }));

        try {
          await openBrowserProfile(profId, profKey).catch(() => {});
          await focusBrowserTabGroup({
            profileId: profId,
            profileKey: profKey,
            groupName: groupName,
            groupTabUrls: targetBox.browserGroupTabUrls || [],
            tabMode: (targetBox as any).workerTabMode || 'existing_tabs',
            workerCount: (targetBox as any).workerTabCount || 4,
            reuseSessionTabs: (targetBox as any).reuseSessionTabs ?? true,
            force: true,
          }).catch(() => {});

          const promptToUse = resolvePromptForBrowserNode(targetBox, {
            title: projectName || propertyData?.title || 'Featured Property Listing',
            width: (targetBox as any).outputWidth || 1080,
            height: (targetBox as any).outputHeight || 1350,
          });

          const queueImgs = imgs.map((img, i) => ({
            index: i + 1,
            original_position: i + 1,
            source_url: img.source_url || img.stored_url,
            stored_url: img.stored_url || img.source_url,
            width: (targetBox as any).outputWidth || 1080,
            height: (targetBox as any).outputHeight || 1350,
            resolved_prompt: promptToUse,
          }));

          let createdJobs: any[] = [];
          if (queueImgs.length > 0) {
            createdJobs = await createBatchImageQueue({
              property_id: propId,
              property_name: projectName || propertyData?.title || 'Featured Property Listing',
              prompt_template_text: promptToUse,
              images: queueImgs,
              lane_id: 'lane-1',
              output_width: (targetBox as any).outputWidth || 1080,
              output_height: (targetBox as any).outputHeight || 1350,
            }).catch(() => []);
            await startImageQueue(propId).catch(() => {});
          }

          let stepListingCode = workflowContextRef.current?.listingCode || '';
          if (!stepListingCode) {
            stepListingCode = readScopedListingCode(editingFormat.id);
          }

          await startAutomation({
            property_id: propId,
            listing_code: stepListingCode,
            profile_key: profKey,
            group_name: groupName,
            group_tab_urls: targetBox.browserGroupTabUrls || [],
            tab_ids: [1, 2, 3, 4],
            tab_mode: (targetBox as any).workerTabMode || 'existing_tabs',
            worker_count: (targetBox as any).workerTabCount || 4,
            reuse_session_tabs: (targetBox as any).reuseSessionTabs ?? true,
            jobs: createdJobs.map((j) => ({ ...j, listing_code: stepListingCode || (j as any).listing_code })),
          });

          setExecutionState((prev) => ({
            ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
            isRunning: false,
            activeNodeIds: [],
            completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), nodeId])),
            currentStepMessage: `✓ Finished running Tab Group [${groupName}]`,
          }));
        } catch (err: any) {
          console.warn('Error running tab group step:', err);
          setExecutionState((prev) => ({
            ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
            isRunning: false,
            activeNodeIds: [],
            failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), nodeId])),
            hasError: true,
            currentStepMessage: `❌ Failed running Tab Group [${groupName}]`,
          }));
        }
        return;
      }

      // 2b-quick. LINE Share Quick Share / Group Post / Folder Images are passive payload collectors (never call AI)
      if (isLineQuickShareBox(targetBox) || isGroupPostBox(targetBox) || isFolderImagesBox(targetBox)) {
        setExecutionState((prev) => {
          const nextErrors = { ...(prev?.nodeErrors || {}) };
          delete nextErrors[nodeId];
          return {
            ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
            isRunning: false,
            activeNodeIds: (prev?.activeNodeIds || []).filter((id) => id !== nodeId),
            completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), nodeId])),
            failedNodeIds: (prev?.failedNodeIds || []).filter((id) => id !== nodeId),
            nodeErrors: nextErrors,
            currentStepMessage: `✓ [${targetBox.title || (isGroupPostBox(targetBox) ? 'Group Post' : 'LINE Share')}] payload ready`,
          };
        });
        return;
      }

      // 2b. Standalone LINE Send execution (do not trigger unrelated downstream destinations)
      if (isLineSendBox(targetBox)) {
        try {
          const res = await executeSingleLineSendBox(targetBox, { cfg });
          if (!res.success) {
            throw new Error(res.error || `LINE Push failed (HTTP ${res.http_status})`);
          }
        } catch (err: any) {
          const errMsg = err?.message || `Failed sending LINE message [${targetBox.title || 'LINE Send'}]`;
          setExecutionState((prev) => ({
            ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
            isRunning: false,
            activeNodeIds: (prev?.activeNodeIds || []).filter((id) => id !== nodeId),
            failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), nodeId])),
            nodeErrors: { ...(prev?.nodeErrors || {}), [nodeId]: errMsg },
            hasError: true,
            errorMessage: errMsg,
            currentStepMessage: `✗ ${errMsg}`,
          }));
        }
        return;
      }

      if (!abortControllerRef.current || abortControllerRef.current.signal.aborted) {
        abortControllerRef.current = new AbortController();
      }
      const stepAbortSignal = abortControllerRef.current.signal;
      const stepRunId = runIdRef.current;
      isCancelledRef.current = false;
      (window as any).__isWorkflowProcessing = true;

      const isMainTextAi = isTextAIBox(targetBox, cfg.connections) && !isTextFormatAIBox(targetBox);
      const childFormatBoxes = isMainTextAi ? getConnectedChildFormatBoxes(cfg, nodeId) : [];
      const runningStepIds = [nodeId, ...childFormatBoxes.map((ch) => ch.id)];
      const runningSet = new Set(runningStepIds);

      setExecutionState((prev) => {
        const nextErrors = { ...(prev?.nodeErrors || {}) };
        for (const sid of runningStepIds) delete nextErrors[sid];
        return {
          ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
          isRunning: true,
          activeNodeIds: Array.from(new Set([...(prev?.activeNodeIds || []), ...runningStepIds])),
          completedNodeIds: (prev?.completedNodeIds || []).filter((id) => !runningSet.has(id)),
          failedNodeIds: (prev?.failedNodeIds || []).filter((id) => !runningSet.has(id)),
          nodeErrors: nextErrors,
          currentStepMessage:
            childFormatBoxes.length > 0
              ? `Executing [${targetBox.title || 'AI Model'}] & ${childFormatBoxes.length} connected preset(s)...`
              : `Executing step [${targetBox.title || 'Node'}]...`,
        };
      });

      try {
        if (!isWatermarkAIBox(targetBox) && !isCropStudioBox(targetBox) && !isExternalBrowserAIBox(targetBox)) {
          if (childFormatBoxes.length > 0) {
            await Promise.all([
              ...childFormatBoxes.map((ch) => handleRegenerateBoxOutput(ch.id, undefined, stepAbortSignal)),
              handleRegenerateBoxOutput(nodeId, undefined, stepAbortSignal),
            ]);
          } else {
            await handleRegenerateBoxOutput(nodeId, undefined, stepAbortSignal);
          }
        }
        if (isRunStopped(stepRunId) || stepAbortSignal.aborted) return;
        const curBatchItem = activeBatchItemIdRef.current
          ? batchItemsRef.current.find((it) => it.id === activeBatchItemIdRef.current)
          : undefined;
        await executeDownstreamWorkflow({
          cfg,
          rawCaption: workflowContextRef.current?.rawCaption || extractedContent,
          imageList: workflowContextRef.current?.imageList || extractedImages,
          propData: workflowContextRef.current?.propData || propertyData,
          projName: workflowContextRef.current?.projName || projectName,
          localWatermarkedMap: { ...watermarkedPhotos, ...(workflowContextRef.current?.localWatermarkedMap || {}) },
          generatedOutputsMap: { ...aiGeneratedOutputs, ...(workflowContextRef.current?.generatedOutputsMap || {}) },
          primaryCopy: workflowContextRef.current?.primaryCopy || aiGeneratedCopy,
          targetUrl: workflowContextRef.current?.targetUrl || runFacebookUrl,
          myRunId: stepRunId,
          signal: stepAbortSignal,
          batchItemId: curBatchItem?.id,
          batchIndex: curBatchItem?.index,
          listingCode: workflowContextRef.current?.listingCode || curBatchItem?.listingCode,
          onBatchExtensionQueued: curBatchItem
            ? (dispatchId) => {
                updateBatchItemById(curBatchItem.id, (prev) => ({
                  ...prev,
                  extensionStatus: 'queued',
                  extensionDispatchIds: prev.extensionDispatchIds.includes(dispatchId)
                    ? prev.extensionDispatchIds
                    : [...prev.extensionDispatchIds, dispatchId],
                  updatedAt: Date.now(),
                }));
              }
            : undefined,
        });
        if (isRunStopped(stepRunId) || stepAbortSignal.aborted) return;
        setExecutionState((prev) => {
          const remaining = (prev?.activeNodeIds || []).filter((id) => !runningSet.has(id));
          const nextErrors = { ...(prev?.nodeErrors || {}) };
          for (const sid of runningStepIds) delete nextErrors[sid];
          return {
            ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
            isRunning: remaining.length > 0,
            activeNodeIds: remaining,
            failedNodeIds: (prev?.failedNodeIds || []).filter((id) => !runningSet.has(id)),
            nodeErrors: nextErrors,
            hasError: false,
            completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), ...runningStepIds])),
            currentStepMessage:
              childFormatBoxes.length > 0
                ? `✓ Finished [${targetBox.title || 'AI Model'}] & all ${childFormatBoxes.length} preset(s)`
                : `✓ Finished running step [${targetBox.title || 'Node'}]`,
          };
        });
      } catch (err: any) {
        if (isRunStopped(stepRunId) || stepAbortSignal.aborted || err?.name === 'AbortError') {
          setExecutionState((prev) => {
            const remaining = (prev?.activeNodeIds || []).filter((id) => !runningSet.has(id));
            return prev
              ? { ...prev, isRunning: remaining.length > 0, activeNodeIds: remaining, currentStepMessage: '⏹ Workflow stopped' }
              : prev;
          });
          return;
        }
        console.warn('Error running single step:', err);
        const errMsg = err?.message || `Failed running step [${targetBox.title || 'Node'}]`;
        setExecutionState((prev) => {
          const remaining = (prev?.activeNodeIds || []).filter((id) => !runningSet.has(id));
          return {
            ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
            isRunning: remaining.length > 0,
            activeNodeIds: remaining,
            failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), nodeId])),
            nodeErrors: { ...(prev?.nodeErrors || {}), [nodeId]: errMsg },
            hasError: true,
            errorMessage: errMsg,
            currentStepMessage: `❌ ${errMsg}`,
          };
        });
      } finally {
        if (runIdRef.current === stepRunId && isCancelledRef.current) {
          (window as any).__isWorkflowProcessing = false;
        }
      }
      return;
    }

    // 3. If get-content or get-images:
    if (nodeId === 'get-content' || nodeId === 'get-images') {
      const formatId = resolveCurrentFormatId();
      const saved = getSavedWorkflowRunData(formatId);
      const hasAnyData = Boolean(
        extractedContent ||
        (extractedImages && extractedImages.length > 0) ||
        saved?.extractedContent ||
        (saved?.extractedImages && saved.extractedImages.length > 0) ||
        workflowContextRef.current?.rawCaption ||
        (workflowContextRef.current?.imageList && workflowContextRef.current.imageList.length > 0)
      );

      if (!hasAnyData) {
        if (isRunningWorkflow) {
          setIsRunModalOpen(true);
          return;
        }
        const url = (runFacebookUrl || workflowContextRef.current?.targetUrl || saved?.runFacebookUrl || '').trim();
        if (url) {
          executeCanvasWorkflow(url);
          return;
        }
        setIsRunModalOpen(true);
        return;
      }

      if (isRunningWorkflow) {
        // Run this branch in parallel without aborting the currently active branch
        const rawCap = workflowContextRef.current?.rawCaption || extractedContent || saved?.extractedContent || '';
        const imgList = (workflowContextRef.current?.imageList && workflowContextRef.current.imageList.length > 0)
          ? workflowContextRef.current.imageList
          : (extractedImages && extractedImages.length > 0 ? extractedImages : (saved?.extractedImages || []));

        setExecutionState((prev) => ({
          ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
          isRunning: true,
          activeNodeIds: Array.from(new Set([...(prev?.activeNodeIds || []), nodeId])),
          currentStepMessage: nodeId === 'get-content'
            ? 'Running Get Content branch in parallel...'
            : 'Running Get Images branch in parallel...',
        }));

        try {
          if (nodeId === 'get-content') {
            const connectedAiIds = (cfg.connections || [])
              .filter((c: any) => c.fromNodeId === 'get-content')
              .map((c: any) => c.toNodeId);
            const targetBoxes = (cfg.aiBoxes || []).filter(
              (b) =>
                b.enabled !== false &&
                connectedAiIds.includes(b.id) &&
                !isWatermarkAIBox(b) &&
                !isCropStudioBox(b) &&
                !isExternalBrowserAIBox(b) &&
                !isInsiteExternalBrowserMainBox(b) &&
                !isInsiteProfileBox(b) &&
                !isInsiteTabGroupBox(b) &&
                !isChromeProfileAIBox(b) &&
                !isChromeTabGroupAIBox(b)
            );
            for (const box of targetBoxes) {
              const children = getConnectedChildFormatBoxes(cfg, box.id);
              if (children.length > 0) {
                await Promise.all([
                  ...children.map((ch) => handleRegenerateBoxOutput(ch.id)),
                  handleRegenerateBoxOutput(box.id),
                ]);
              } else {
                await handleRegenerateBoxOutput(box.id);
              }
            }
          }
          await executeDownstreamWorkflow({
            cfg,
            rawCaption: rawCap,
            imageList: imgList,
            propData: workflowContextRef.current?.propData || propertyData,
            projName: workflowContextRef.current?.projName || projectName,
            localWatermarkedMap: { ...watermarkedPhotos, ...(workflowContextRef.current?.localWatermarkedMap || {}) },
            generatedOutputsMap: { ...aiGeneratedOutputs, ...(workflowContextRef.current?.generatedOutputsMap || {}) },
            primaryCopy: workflowContextRef.current?.primaryCopy || aiGeneratedCopy,
            targetUrl: workflowContextRef.current?.targetUrl || runFacebookUrl,
          });
          setExecutionState((prev) => {
            const remaining = (prev?.activeNodeIds || []).filter((id) => id !== nodeId);
            return {
              ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
              isRunning: remaining.length > 0,
              activeNodeIds: remaining,
              completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), nodeId])),
              currentStepMessage: `✓ Finished parallel branch [${nodeId}]`,
            };
          });
        } catch (err) {
          console.warn('Error running parallel branch:', err);
          setExecutionState((prev) => {
            const remaining = (prev?.activeNodeIds || []).filter((id) => id !== nodeId);
            return {
              ...(prev || { completedNodeIds: [], failedNodeIds: [], hasError: false }),
              isRunning: remaining.length > 0,
              activeNodeIds: remaining,
              failedNodeIds: Array.from(new Set([...(prev?.failedNodeIds || []), nodeId])),
              hasError: true,
              currentStepMessage: `❌ Failed running parallel branch [${nodeId}]`,
            };
          });
        }
        return;
      }

      const curBatchItem = activeBatchItemIdRef.current
        ? batchItemsRef.current.find((it) => it.id === activeBatchItemIdRef.current)
        : undefined;
      await executeCanvasWorkflow(curBatchItem?.url || '', {
        startFromNodeId: nodeId,
        batchItemId: curBatchItem?.id,
        batchIndex: curBatchItem?.index,
      });
      return;
    }
  };

  // Run Workflow with Facebook Link, Batch Links, or Manual Input - Executes directly on Canvas!
  const handleConfirmRun = async () => {
    const isManual = editingFormat?.config?.trigger?.sourceMode === 'manual' || editingFormat?.config?.getContent?.mode === 'manual';
    if (!isManual && runLinkMode === 'batch') {
      const batchUrls = parseBatchUrlLines(batchUrlsInput).filter(
        (u) => checkSocialPlatform(u) !== 'unknown'
      );
      if (batchUrls.length === 0) return;
      onActivateFormat(
        editingFormat.id,
        modalFormatName.trim() || editingFormat.name,
        modalFormatDesc.trim() || editingFormat.description || ''
      );
      setIsRunModalOpen(false);
      await executeBatchWorkflow(batchUrls);
      return;
    }

    const url = runFacebookUrl.trim();
    if (!isManual && !url) return;
    onActivateFormat(
      editingFormat.id,
      modalFormatName.trim() || editingFormat.name,
      modalFormatDesc.trim() || editingFormat.description || ''
    );
    batchItemsRef.current = [];
    setBatchItems([]);
    activeBatchItemIdRef.current = null;
    setActiveBatchItemId(null);
    const clearFormatId = editingFormat.id;
    clearBatchStateFromIndexedDB(clearFormatId);
    clearWorkflowRunFromIndexedDB(clearFormatId);
    setIsRunModalOpen(false);
    await executeCanvasWorkflow(isManual ? '' : url);
  };

  // Save Format inside Modal
  const handleSaveModalFormat = () => {
    onSaveFormat(editingFormat, modalFormatName, modalFormatDesc);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2000);
  };

  return (
    <>
      <div
        aria-hidden={!isVisible}
        style={{
          flex: 1,
          width: '100%',
          height: '100%',
          minHeight: 0,
          display: isVisible ? 'flex' : 'none',
          flexDirection: 'column',
          backgroundColor: isDark ? 'var(--bg-main)' : '#F8FAFC',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            flex: 1,
            minHeight: 0,
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {isMobileView ? (() => {
            const glassCircleStyle: React.CSSProperties = {
              width: '44px',
              height: '44px',
              flexShrink: 0,
              borderRadius: '50%',
              backgroundColor: isDark ? 'rgba(30, 34, 42, 0.78)' : 'rgba(255, 255, 255, 0.88)',
              backdropFilter: 'blur(20px) saturate(180%)',
              WebkitBackdropFilter: 'blur(20px) saturate(180%)',
              border: isDark ? '1px solid rgba(255, 255, 255, 0.14)' : '1px solid rgba(15, 23, 42, 0.1)',
              boxShadow: isDark
                ? '0 4px 16px rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.12)'
                : '0 4px 14px rgba(15, 23, 42, 0.1)',
              color: isDark ? '#F0F6FC' : '#0F172A',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
            };

            const hasContinueReady =
              !isRunningWorkflow &&
              executionState?.hasError &&
              (executionState.failedNodeIds?.length || 0) > 0 &&
              !executionState.failedNodeIds?.includes('trigger');

            return (
              <>
                {/* Clean non-blurry status bar scrim on mobile canvas */}
                <div className="mobile-canvas-top-clean" aria-hidden="true" />

                {/* Mobile-only Top-Left: Single Apple HIG 44px Back Button */}
                <button
                  type="button"
                  className="mobile-canvas-topbar"
                  onClick={onBackToList}
                  aria-label="Back to workflows"
                  style={{
                    ...glassCircleStyle,
                    position: 'absolute',
                    top: 'calc(30px + env(safe-area-inset-top, 0px))',
                    left: 'max(16px, env(safe-area-inset-left, 0px))',
                    zIndex: 90,
                  }}
                >
                  <FiArrowLeft size={18} />
                </button>

                {/* Subtle read-only workflow title at bottom-left */}
                <div
                  style={{
                    position: 'absolute',
                    bottom: 'calc(32px + env(safe-area-inset-bottom, 0px))',
                    left: 'max(16px, env(safe-area-inset-left, 0px))',
                    right: 'max(80px, env(safe-area-inset-right, 0px))',
                    zIndex: 25,
                    pointerEvents: 'none',
                    userSelect: 'none',
                    opacity: 0.48,
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    letterSpacing: '0.01em',
                    color: isDark ? '#CBD5E1' : '#334155',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {modalFormatName || editingFormat?.name || 'Untitled Workflow'}
                </div>

                {/* Spread Apple Backdrop Scrim under expanded mobile canvas menu */}
                <div
                  className={`mobile-canvas-fab-backdrop${isMobileFabOpen ? ' is-open' : ''}`}
                  aria-hidden={!isMobileFabOpen}
                  onClick={() => setIsMobileFabOpen(false)}
                />

                {/* Mobile-only Bottom-Right Expandable Vertical Menu (Uniform 48px HIG circles, 12px gaps) */}
                <div
                  ref={mobileFabRef}
                  className="mobile-canvas-fab"
                  data-open={isMobileFabOpen ? 'true' : 'false'}
                  style={{
                    position: 'absolute',
                    bottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
                    right: 'max(16px, env(safe-area-inset-right, 0px))',
                    zIndex: 95,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '12px',
                    pointerEvents: 'none',
                  }}
                >
                  {/* Vertical Stack of Icon-Only Controls */}
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '12px',
                      opacity: isMobileFabOpen ? 1 : 0,
                      transform: isMobileFabOpen ? 'translateY(0) scale(1)' : 'translateY(14px) scale(0.88)',
                      pointerEvents: isMobileFabOpen ? 'auto' : 'none',
                      transition: 'opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1), transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)',
                    }}
                  >
                    {/* Clear Data (Icon only) */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileFabOpen(false);
                        setShowClearConfirmModal(true);
                      }}
                      aria-label="Clear Data"
                      style={{
                        ...glassCircleStyle,
                        border: isDark ? '1px solid rgba(255, 69, 58, 0.3)' : '1px solid rgba(220, 38, 38, 0.22)',
                        color: isDark ? '#FF6961' : '#DC2626',
                      }}
                    >
                      <FiTrash2 size={18} />
                    </button>

                    {/* Reset Layout (Icon only) */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileFabOpen(false);
                        canvasRef.current?.resetLayout();
                      }}
                      aria-label="Reset Layout"
                      style={glassCircleStyle}
                    >
                      <FiCrosshair size={18} />
                    </button>

                    {/* General Workflow Settings (Icon only) */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileFabOpen(false);
                        setIsGeneralSettingsOpen((prev) => !prev);
                      }}
                      aria-label="Workflow Settings"
                      style={{
                        ...glassCircleStyle,
                        backgroundColor: isGeneralSettingsOpen
                          ? '#0A84FF'
                          : glassCircleStyle.backgroundColor,
                        border: isGeneralSettingsOpen
                          ? '1px solid rgba(255, 255, 255, 0.24)'
                          : glassCircleStyle.border,
                        color: isGeneralSettingsOpen ? '#FFFFFF' : glassCircleStyle.color,
                      }}
                    >
                      <FiSliders size={18} />
                    </button>

                    {/* Canvases List Drawer (Icon only + count badge) */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileFabOpen(false);
                        onToggleListDrawer();
                      }}
                      aria-label="Canvases"
                      style={{
                        ...glassCircleStyle,
                        position: 'relative',
                        border: runningCountBadge > 0
                          ? '1px solid rgba(52, 211, 153, 0.5)'
                          : glassCircleStyle.border,
                        color: runningCountBadge > 0 ? '#34D399' : glassCircleStyle.color,
                      }}
                    >
                      <GoWorkflow size={18} />
                      {runningCountBadge > 0 && (
                        <span
                          style={{
                            position: 'absolute',
                            top: '-3px',
                            right: '-3px',
                            minWidth: '17px',
                            height: '17px',
                            padding: '0 4px',
                            borderRadius: '999px',
                            backgroundColor: '#10B981',
                            color: '#FFFFFF',
                            fontSize: '0.625rem',
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            border: `2px solid ${isDark ? '#0D1117' : '#FFFFFF'}`,
                            boxSizing: 'border-box',
                          }}
                        >
                          {runningCountBadge}
                        </span>
                      )}
                    </button>

                    {/* Run / Continue / Stop (Icon only, no text, clean Apple solid green/red without glow) */}
                    {isRunningWorkflow ? (
                      <button
                        type="button"
                        className="mobile-canvas-fab-stop"
                        onClick={() => {
                          setIsMobileFabOpen(false);
                          handleStopWorkflow();
                        }}
                        aria-label="Stop Workflow"
                        style={{
                          ...glassCircleStyle,
                          backgroundColor: '#FF453A',
                          border: 'none',
                          boxShadow: '0 8px 22px rgba(0, 0, 0, 0.4)',
                          color: '#FFFFFF',
                        }}
                      >
                        <FiSquare size={15} style={{ fill: '#FFFFFF', color: '#FFFFFF' }} />
                      </button>
                    ) : hasContinueReady ? (
                      <button
                        type="button"
                        className="mobile-canvas-fab-run"
                        onClick={() => {
                          setIsMobileFabOpen(false);
                          handleContinueWorkflow(executionState.failedNodeIds?.[0]);
                        }}
                        aria-label="Continue Workflow"
                        style={{
                          ...glassCircleStyle,
                          backgroundColor: '#0A84FF',
                          border: '0.5px solid rgba(255, 255, 255, 0.28)',
                          boxShadow: '0 8px 22px rgba(0, 0, 0, 0.42)',
                          color: '#FFFFFF',
                        }}
                      >
                        <FiPlay size={18} style={{ color: '#FFFFFF', strokeWidth: 2.2, marginLeft: '2px' }} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="mobile-canvas-fab-run"
                        onClick={() => {
                          setIsMobileFabOpen(false);
                          setIsRunModalOpen(true);
                        }}
                        aria-label="Run Workflow"
                        style={{
                          ...glassCircleStyle,
                          backgroundColor: '#0A84FF',
                          border: '0.5px solid rgba(255, 255, 255, 0.28)',
                          boxShadow: '0 8px 22px rgba(0, 0, 0, 0.42)',
                          color: '#FFFFFF',
                        }}
                      >
                        <FiPlay size={18} style={{ color: '#FFFFFF', strokeWidth: 2.2, marginLeft: '2px' }} />
                      </button>
                    )}
                  </div>

                  {/* Main Bottom-Right Trigger Button */}
                  <button
                    type="button"
                    className="mobile-canvas-fab-trigger"
                    onClick={() => setIsMobileFabOpen((prev) => !prev)}
                    aria-label={isMobileFabOpen ? 'Close Canvas Menu' : 'Open Canvas Menu'}
                    style={{
                      ...glassCircleStyle,
                      position: 'relative',
                      pointerEvents: 'auto',
                      backgroundColor: isMobileFabOpen
                        ? (isDark ? 'rgba(51, 65, 85, 0.92)' : 'rgba(226, 232, 240, 0.96)')
                        : glassCircleStyle.backgroundColor,
                      border: isMobileFabOpen
                        ? (isDark ? '1px solid rgba(255, 255, 255, 0.26)' : '1px solid rgba(15, 23, 42, 0.22)')
                        : glassCircleStyle.border,
                    }}
                  >
                    {isMobileFabOpen ? <FiX size={19} /> : <FiMoreHorizontal size={20} />}
                    {!isMobileFabOpen && (isRunningWorkflow || runningCountBadge > 0) && (
                      <span
                        style={{
                          position: 'absolute',
                          top: '1px',
                          right: '1px',
                          width: '10px',
                          height: '10px',
                          borderRadius: '50%',
                          backgroundColor: '#10B981',
                          border: `2px solid ${isDark ? '#0D1117' : '#FFFFFF'}`,
                        }}
                      />
                    )}
                  </button>
                </div>
              </>
            );
          })() : (
            <>
              {/* Floating Top-Left Controls: Circular Back Button & Canvas Runner List Button */}
          <div
            style={{
              position: 'absolute',
              top: 'calc(16px + env(safe-area-inset-top, 0px))',
              left: 'max(16px, env(safe-area-inset-left, 0px))',
              zIndex: 90,
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              pointerEvents: 'auto',
            }}
          >
            {/* Back Button (Circle) */}
            <button
              type="button"
              onClick={onBackToList}
              data-tooltip={backShortcutLabel ? `Back to workflows (${backShortcutLabel})` : 'Back to workflows'}
              data-tooltip-position="bottom"
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                backgroundColor: isDark ? 'rgba(30, 41, 59, 0.7)' : 'rgba(241, 245, 249, 0.85)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)',
                border: isDark ? '1px solid rgba(255, 255, 255, 0.12)' : '1px solid rgba(0, 0, 0, 0.12)',
                boxShadow: 'none',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = isDark ? 'rgba(51, 65, 85, 0.9)' : 'rgba(226, 232, 240, 0.95)';
                e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(0, 0, 0, 0.2)';
                e.currentTarget.style.color = 'var(--text-primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = isDark ? 'rgba(30, 41, 59, 0.7)' : 'rgba(241, 245, 249, 0.85)';
                e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.12)';
                e.currentTarget.style.color = 'var(--text-secondary)';
              }}
            >
              <FiArrowLeft size={16} />
            </button>

            {/* Left Canvas List Button (Circle + Live Running Count Badge) */}
            <button
              type="button"
              onClick={onToggleListDrawer}
              data-tooltip={
                runningCountBadge > 0
                  ? `Canvases (${runningCountBadge} running)${canvasListShortcutLabel ? ` (${canvasListShortcutLabel})` : ''}`
                  : canvasListShortcutLabel
                  ? `Canvases (${canvasListShortcutLabel})`
                  : 'Canvases'
              }
              data-tooltip-position="bottom"
              style={{
                position: 'relative',
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                backgroundColor: isDark ? 'rgba(30, 41, 59, 0.7)' : 'rgba(241, 245, 249, 0.85)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)',
                border: runningCountBadge > 0
                  ? '1px solid rgba(16, 185, 129, 0.5)'
                  : isDark
                  ? '1px solid rgba(255, 255, 255, 0.12)'
                  : '1px solid rgba(0, 0, 0, 0.12)',
                boxShadow: 'none',
                color: runningCountBadge > 0 ? '#10B981' : 'var(--text-secondary)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = isDark ? 'rgba(51, 65, 85, 0.9)' : 'rgba(226, 232, 240, 0.95)';
                e.currentTarget.style.borderColor = runningCountBadge > 0
                  ? 'rgba(16, 185, 129, 0.75)'
                  : isDark
                  ? 'rgba(255, 255, 255, 0.22)'
                  : 'rgba(0, 0, 0, 0.2)';
                if (runningCountBadge === 0) e.currentTarget.style.color = 'var(--text-primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = isDark ? 'rgba(30, 41, 59, 0.7)' : 'rgba(241, 245, 249, 0.85)';
                e.currentTarget.style.borderColor = runningCountBadge > 0
                  ? 'rgba(16, 185, 129, 0.5)'
                  : isDark
                  ? 'rgba(255, 255, 255, 0.12)'
                  : '1px solid rgba(0, 0, 0, 0.12)';
                e.currentTarget.style.color = runningCountBadge > 0 ? '#10B981' : 'var(--text-secondary)';
              }}
            >
              <GoWorkflow size={16} />
              {runningCountBadge > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: '-3px',
                    right: '-3px',
                    minWidth: '17px',
                    height: '17px',
                    padding: '0 4px',
                    borderRadius: '999px',
                    backgroundColor: '#10B981',
                    color: '#FFFFFF',
                    fontSize: '0.625rem',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    border: '2px solid var(--bg-main)',
                    boxSizing: 'border-box',
                  }}
                >
                  {runningCountBadge}
                </span>
              )}
            </button>
          </div>

          {/* Subtle read-only workflow name watermark at bottom-left corner */}
          <div
            style={{
              position: 'absolute',
              bottom: 'calc(18px + env(safe-area-inset-bottom, 0px))',
              left: 'max(18px, env(safe-area-inset-left, 0px))',
              zIndex: 25,
              pointerEvents: 'none',
              userSelect: 'none',
              opacity: 0.45,
              fontSize: '0.8125rem',
              fontWeight: 600,
              letterSpacing: '0.01em',
              color: isDark ? '#CBD5E1' : '#334155',
              whiteSpace: 'nowrap',
            }}
          >
            {modalFormatName || editingFormat?.name || 'Untitled Workflow'}
          </div>

          {/* Floating Top-Right Controls: Vertical Circular ("Cycle") Icon Buttons */}
          <div
            style={{
              position: 'absolute',
              top: 'calc(16px + env(safe-area-inset-top, 0px))',
              right: 'max(16px, env(safe-area-inset-right, 0px))',
              zIndex: 90,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '10px',
              pointerEvents: 'auto',
            }}
          >
            {/* 1. Run / Stop Circular Button */}
            {isRunningWorkflow ? (
              <button
                type="button"
                onClick={() => handleStopWorkflow()}
                data-tooltip="Stop"
                data-tooltip-position="left"
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: '#DC2626',
                  border: '1px solid #B91C1C',
                  color: '#FFFFFF',
                  boxShadow: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background-color 0.18s ease, border-color 0.18s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = '#B91C1C';
                  e.currentTarget.style.borderColor = '#991B1B';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = '#DC2626';
                  e.currentTarget.style.borderColor = '#B91C1C';
                }}
              >
                <FiSquare size={13} style={{ fill: '#FFFFFF', color: '#FFFFFF' }} />
              </button>
            ) : !isRunningWorkflow && executionState?.hasError && (executionState.failedNodeIds?.length || 0) > 0 && !executionState.failedNodeIds?.includes('trigger') ? (
              <button
                type="button"
                onClick={() => handleContinueWorkflow(executionState.failedNodeIds?.[0])}
                data-tooltip="Continue"
                data-tooltip-position="left"
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: '#059669',
                  border: '1px solid #047857',
                  color: '#FFFFFF',
                  boxShadow: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background-color 0.18s ease, border-color 0.18s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = '#047857';
                  e.currentTarget.style.borderColor = '#065F46';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = '#059669';
                  e.currentTarget.style.borderColor = '#047857';
                }}
              >
                <FiPlay size={15} style={{ fill: '#FFFFFF', color: '#FFFFFF', marginLeft: '2px' }} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setIsRunModalOpen(true);
                }}
                data-tooltip={`Run (${runShortcutLabel})`}
                data-tooltip-position="left"
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: isDark ? '#15803D' : '#16A34A',
                  border: isDark ? '1px solid #166534' : '1px solid #15803D',
                  color: '#FFFFFF',
                  boxShadow: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background-color 0.18s ease, border-color 0.18s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = isDark ? '#166534' : '#15803D';
                  e.currentTarget.style.borderColor = isDark ? '#14532D' : '#166534';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = isDark ? '#15803D' : '#16A34A';
                  e.currentTarget.style.borderColor = isDark ? '#166534' : '#15803D';
                }}
              >
                <FiPlay size={15} style={{ fill: '#FFFFFF', color: '#FFFFFF', marginLeft: '2px' }} />
              </button>
            )}

            {/* 2. Reset Layout Circular Button */}
            <button
              type="button"
              onClick={() => canvasRef.current?.resetLayout()}
              data-tooltip={`Reset Layout (${resetLayoutShortcutLabel})`}
              data-tooltip-position="left"
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                backgroundColor: isDark ? 'rgba(30, 41, 59, 0.7)' : 'rgba(241, 245, 249, 0.85)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)',
                border: isDark ? '1px solid rgba(255, 255, 255, 0.12)' : '1px solid rgba(0, 0, 0, 0.12)',
                boxShadow: 'none',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = isDark ? 'rgba(51, 65, 85, 0.9)' : 'rgba(226, 232, 240, 0.95)';
                e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(0, 0, 0, 0.2)';
                e.currentTarget.style.color = 'var(--text-primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = isDark ? 'rgba(30, 41, 59, 0.7)' : 'rgba(241, 245, 249, 0.85)';
                e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.12)';
                e.currentTarget.style.color = 'var(--text-secondary)';
              }}
            >
              <FiCrosshair size={16} />
            </button>

            {/* 3. Clear Data Circular Button */}
            <button
              type="button"
              onClick={() => setShowClearConfirmModal(true)}
              data-tooltip={`Clear Data (${clearShortcutLabel})`}
              data-tooltip-position="left"
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                backgroundColor: isDark ? 'rgba(30, 41, 59, 0.7)' : 'rgba(241, 245, 249, 0.85)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)',
                border: isDark ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid rgba(220, 38, 38, 0.25)',
                boxShadow: 'none',
                color: isDark ? '#F87171' : '#DC2626',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = isDark ? 'rgba(239, 68, 68, 0.22)' : 'rgba(254, 226, 226, 0.95)';
                e.currentTarget.style.borderColor = isDark ? 'rgba(239, 68, 68, 0.5)' : 'rgba(220, 38, 38, 0.45)';
                e.currentTarget.style.color = isDark ? '#FCA5A5' : '#B91C1C';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = isDark ? 'rgba(30, 41, 59, 0.7)' : 'rgba(241, 245, 249, 0.85)';
                e.currentTarget.style.borderColor = isDark ? 'rgba(239, 68, 68, 0.3)' : 'rgba(220, 38, 38, 0.25)';
                e.currentTarget.style.color = isDark ? '#F87171' : '#DC2626';
              }}
            >
              <FiTrash2 size={15} />
            </button>
          </div>
            </>
          )}

          <BatchLinksFloatingBar
            items={batchItems}
            activeItemId={activeBatchItemId}
            isRunningBatch={isRunningWorkflow}
            isDark={isDark}
            onSelectItem={handleSelectBatchItem}
            onRerunItem={handleRerunBatchItem}
            onRetryFailed={handleRetryFailedBatchItems}
            onClearBatch={() => {
              batchItemsRef.current = [];
              setBatchItems([]);
              activeBatchItemIdRef.current = null;
              setActiveBatchItemId(null);
            }}
          />

          <FacebookWorkflowCanvas
            key={editingFormat.id}
            formatId={editingFormat.id}
            isFormatActive={isFormatActive}
            isCanvasVisible={isVisible}
            ref={canvasRef}
            initialConfig={editingFormat.config}
            onConfigChange={(newCfg) => handleCanvasConfigChange(newCfg, editingFormat.id)}
            allowEditPrompt={true}
            onSaveFormat={handleSaveModalFormat}
            isSaveSuccess={saveSuccess}
            autoSave={autoSave}
            onToggleAutoSave={handleToggleAutoSave}
            onUndo={handleUndo}
            canUndo={undoStack.length > 0}
            onOpenExportBundle={() => onOpenExportBundle(editingFormat, modalFormatName || editingFormat.name)}
            onOpenImportBundle={() => onOpenImportBundle(editingFormat)}
            onUseInFacebookImport={() => onUseInFacebookImport(editingFormat.id)}
            isGeneralSettingsOpen={isGeneralSettingsOpen}
            onToggleGeneralSettings={setIsGeneralSettingsOpen}
            formatName={modalFormatName}
            executionState={executionState}
            sourceUrl={runFacebookUrl}
            batchTotalCount={batchItems.filter((it) => it.status !== 'skipped').length}
            activeBatchItem={(() => {
              if (!activeBatchItemId) return null;
              const it = batchItems.find((b) => b.id === activeBatchItemId);
              return it
                ? {
                    id: it.id,
                    index: it.index,
                    listingCode: it.listingCode,
                    sourceUrl: it.url,
                    extensionStatus: it.extensionStatus,
                  }
                : null;
            })()}
            rawContent={
              (editingFormat.config.getContent?.mode === 'manual' && editingFormat.config.getContent?.manualContent !== undefined)
                ? editingFormat.config.getContent.manualContent
                : (extractedContent || (editingFormat.config.trigger.sourceMode === 'manual' ? (editingFormat.config.trigger.manualContent || '') : ''))
            }
            images={
              extractedImages.length > 0
                ? extractedImages
                : (editingFormat.config.trigger.sourceMode === 'manual' && editingFormat.config.trigger.manualImages?.length)
                ? editingFormat.config.trigger.manualImages.map((img, idx) => ({
                    index: idx,
                    facebook_photo_id: `manual-photo-${idx + 1}`,
                    source_url: img.url,
                    stored_url: img.url,
                    filename: img.filename || `Photo #${idx + 1}`,
                    status: 'verified',
                  }))
                : []
            }
            onReorderImages={(reordered) => {
              const normalized = reordered.map((img, idx) => ({
                ...img,
                index: idx + 1,
              }));
              const hasManualGallery =
                editingFormat.config.trigger.sourceMode === 'manual' &&
                Boolean(editingFormat.config.trigger.manualImages?.length);
              if (hasManualGallery) {
                const reorderedManual = normalized.map((img, idx) => ({
                  url: img.stored_url || img.source_url || img.finalUrl || '',
                  filename: (img as any).filename || `Photo #${idx + 1}`,
                }));
                handleCanvasConfigChange({
                  ...editingFormat.config,
                  trigger: {
                    ...editingFormat.config.trigger,
                    manualImages: reorderedManual,
                  },
                }, editingFormat.id);
              }
              if (!hasManualGallery || extractedImages.length > 0) {
                setExtractedImages(normalized);
                if (workflowContextRef.current) {
                  workflowContextRef.current.imageList = normalized;
                }
                if (activeBatchItemIdRef.current) {
                  updateBatchItemById(activeBatchItemIdRef.current, (prev) => ({
                    ...prev,
                    extractedImages: normalized,
                    updatedAt: Date.now(),
                  }));
                }
              }
            }}
            watermarkedPhotos={watermarkedPhotos}
            onWatermarkedPhotosChange={(updater) => {
              setWatermarkedPhotos((prev) => {
                const next = typeof updater === 'function' ? updater(prev) : updater;
                if (workflowContextRef.current) {
                  workflowContextRef.current.localWatermarkedMap = next;
                }
                if (activeBatchItemIdRef.current) {
                  updateBatchItemById(activeBatchItemIdRef.current, (b) => ({
                    ...b,
                    watermarkedPhotos: next,
                    updatedAt: Date.now(),
                  }));
                }
                return next;
              });
            }}
            enhancedPhotos={enhancedPhotos}
            onEnhancedPhotosChange={(updater) => {
              setEnhancedPhotos((prev) => {
                const next = typeof updater === 'function' ? updater(prev) : updater;
                if (activeBatchItemIdRef.current) {
                  updateBatchItemById(activeBatchItemIdRef.current, (b) => ({
                    ...b,
                    enhancedPhotos: next,
                    updatedAt: Date.now(),
                  }));
                }
                return next;
              });
            }}
            removedImages={removedExtractedImages}
            onRemovedImagesChange={(updater) => {
              setRemovedExtractedImages((prev) => {
                const next = typeof updater === 'function' ? updater(prev) : updater;
                if (activeBatchItemIdRef.current) {
                  updateBatchItemById(activeBatchItemIdRef.current, (b) => ({
                    ...b,
                    removedExtractedImages: next,
                    updatedAt: Date.now(),
                  }));
                }
                return next;
              });
            }}
            aiGeneratedOutputs={aiGeneratedOutputs}
            aiGeneratedCopy={aiGeneratedCopy}
            projectName={projectName}
            onUpdateBoxOutput={handleUpdateBoxOutput}
            onRegenerateBoxOutput={handleRegenerateBoxOutput}
            onRevertGoogleSheetRow={handleRevertGoogleSheetRow}
            lineLastResults={lineLastResults}
            onSendLineNode={async (boxId, opts) => {
              const targetBox = editingFormat?.config?.aiBoxes?.find((b) => b.id === boxId);
              if (!targetBox || !editingFormat?.config) return;
              const curBatchId = activeBatchItemIdRef.current;
              return executeSingleLineSendBox(targetBox, {
                cfg: editingFormat.config,
                isTest: opts?.isTest,
                transientToken: opts?.transientToken,
                overrideGroupId: opts?.overrideGroupId,
                resolvedPayloadOverride: opts?.resolvedPayload,
                onLineResult: curBatchId
                  ? (bId, res) => {
                      setLineLastResults((prev) => ({ ...prev, [bId]: res }));
                      updateBatchItemById(curBatchId, (prev) => ({
                        ...prev,
                        lineLastResults: { ...prev.lineLastResults, [bId]: res },
                        updatedAt: Date.now(),
                      }));
                    }
                  : undefined,
              });
            }}
            onContinueWorkflow={handleContinueWorkflow}
            onRunFromStep={handleRunFromStep}
            onOpenRunModal={(mode) => {
              if (mode && editingFormat && editingFormat.config?.trigger?.sourceMode !== mode) {
                handleCanvasConfigChange({
                  ...editingFormat.config,
                  trigger: {
                    ...editingFormat.config.trigger,
                    sourceMode: mode,
                  },
                });
              }
              setIsRunModalOpen(true);
            }}
            onOpenClearModal={() => setShowClearConfirmModal(true)}
            onClearManualData={handleClearManualData}
          />
        </div>
      </div>
      {/* Run Workflow Facebook Link Prompt Modal */}
      {isRunModalOpen && (
        <Modal
          isOpen={isRunModalOpen}
          onClose={() => setIsRunModalOpen(false)}
          title={editingFormat?.config?.trigger?.sourceMode === 'manual' ? 'Run Manual Workflow' : 'Run Workflow'}
          maxWidth={editingFormat?.config?.trigger?.sourceMode === 'manual' ? '880px' : '490px'}
          dialogClassName="ea-run-workflow-modal"
        >
          {editingFormat?.config?.trigger?.sourceMode === 'manual' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Header Card — Apple grouped inset banner */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  padding: '0.75rem 0.875rem',
                  borderRadius: '14px',
                  backgroundColor: isDark ? '#252528' : '#F5F5F7',
                  border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(60, 60, 67, 0.09)',
                }}
              >
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    backgroundColor: isDark ? 'rgba(120, 120, 128, 0.18)' : 'rgba(120, 120, 128, 0.1)',
                    border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.1)',
                    color: isDark ? '#F5F5F7' : '#1C1C1E',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1rem',
                    flexShrink: 0,
                  }}
                >
                  <FiEdit3 />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <h4 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.015em' }}>
                      Run with Manual Input
                    </h4>
                    <span
                      style={{
                        fontSize: '0.6875rem',
                        fontWeight: 600,
                        padding: '3px 10px',
                        borderRadius: '9999px',
                        backgroundColor: isDark ? 'rgba(120, 120, 128, 0.22)' : 'rgba(120, 120, 128, 0.12)',
                        border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.1)',
                        color: isDark ? '#F5F5F7' : '#1C1C1E',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <FiEdit3 size={10} /> Manual
                    </span>
                  </div>
                  <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                    Enter property details and upload listing photos to run this workflow.
                  </p>
                </div>
              </div>

              {/* Two-Column Symmetrical Layout: Left Column (Textarea), Right Column (Images) */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '0.875rem',
                  alignItems: 'start',
                }}
              >
                {/* Left Column: Property Description / Content */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: '26px' }}>
                    <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)', letterSpacing: '-0.01em' }}>
                      Property Description / Content
                    </label>
                    <span
                      style={{
                        fontSize: '0.6875rem',
                        fontWeight: 600,
                        padding: '2px 9px',
                        borderRadius: '9999px',
                        backgroundColor: isDark ? 'rgba(120, 120, 128, 0.18)' : 'rgba(120, 120, 128, 0.1)',
                        color: isDark ? 'rgba(235, 235, 245, 0.78)' : 'rgba(60, 60, 67, 0.78)',
                      }}
                    >
                      {manualDraftText.length} chars
                    </span>
                  </div>
                  <textarea
                    value={manualDraftText}
                    onChange={(e) => {
                      const val = e.target.value;
                      setManualDraftText(val);
                      if (manualDraftTimerRef.current) {
                        clearTimeout(manualDraftTimerRef.current);
                      }
                      manualDraftTimerRef.current = setTimeout(() => {
                        flushManualDraftText(val);
                      }, 400);
                    }}
                    onBlur={() => flushManualDraftText(manualDraftText)}
                    placeholder="Paste or edit property description, room specs, rent price, location..."
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      height: '348px',
                      padding: '0.875rem',
                      borderRadius: '14px',
                      border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(60, 60, 67, 0.12)',
                      backgroundColor: isDark ? 'rgba(118, 118, 128, 0.12)' : '#F5F5F7',
                      color: 'var(--text-primary)',
                      fontSize: '0.8125rem',
                      lineHeight: 1.55,
                      resize: 'none',
                      outline: 'none',
                      fontFamily: 'inherit',
                      transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                    }}
                    onFocus={(e) => {
                      e.currentTarget.style.borderColor = isDark ? 'rgba(10, 132, 255, 0.75)' : '#007AFF';
                      e.currentTarget.style.boxShadow = isDark
                        ? '0 0 0 3px rgba(10, 132, 255, 0.16)'
                        : '0 0 0 3px rgba(0, 122, 255, 0.12)';
                    }}
                    onBlurCapture={(e) => {
                      e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(60, 60, 67, 0.12)';
                      e.currentTarget.style.boxShadow = 'none';
                    }}
                  />
                </div>

                {/* Right Column: Upload Listing Photos & Grid Container */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: '26px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <FiImage size={14} style={{ color: isDark ? 'rgba(235, 235, 245, 0.78)' : 'rgba(60, 60, 67, 0.78)' }} />
                      <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)', letterSpacing: '-0.01em' }}>
                        Listing Photos
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span
                        style={{
                          fontSize: '0.6875rem',
                          fontWeight: 600,
                          padding: '2px 9px',
                          borderRadius: '9999px',
                          backgroundColor:
                            (editingFormat.config.trigger.manualImages?.length || 0) > 0
                              ? (isDark ? 'rgba(48, 209, 88, 0.16)' : 'rgba(52, 199, 89, 0.14)')
                              : (isDark ? 'rgba(120, 120, 128, 0.18)' : 'rgba(120, 120, 128, 0.1)'),
                          color:
                            (editingFormat.config.trigger.manualImages?.length || 0) > 0
                              ? (isDark ? '#30D158' : '#1F9D45')
                              : (isDark ? 'rgba(235, 235, 245, 0.78)' : 'rgba(60, 60, 67, 0.78)'),
                        }}
                      >
                        {editingFormat.config.trigger.manualImages?.length || 0} Photos
                      </span>
                      {(editingFormat.config.trigger.manualImages?.length || 0) > 1 && (
                        <button
                          type="button"
                          onClick={() => setShowManualImagesOrderModal(true)}
                          title={`Adjust images order (${formatShortcutKey(loadCanvasShortcuts().find((s) => s.id === 'open_image_order')?.key || 'j')})`}
                          style={{
                            height: '24px',
                            padding: '0 10px',
                            fontSize: '0.6875rem',
                            fontWeight: 600,
                            borderRadius: '9999px',
                            border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.12)',
                            backgroundColor: isDark ? 'rgba(120, 120, 128, 0.2)' : 'rgba(120, 120, 128, 0.1)',
                            color: isDark ? '#F5F5F7' : '#1C1C1E',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                          }}
                        >
                          <span>⇅ Order</span>
                        </button>
                      )}
                      {(editingFormat.config.trigger.manualImages?.length || 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            handleCanvasConfigChange({
                              ...editingFormat.config,
                              trigger: {
                                ...editingFormat.config.trigger,
                                manualImages: [],
                              },
                            });
                          }}
                          title="Clear all photos"
                          style={{
                            height: '24px',
                            padding: '0 10px',
                            borderRadius: '9999px',
                            border: 'none',
                            backgroundColor: isDark ? 'rgba(255, 69, 58, 0.16)' : 'rgba(255, 59, 48, 0.12)',
                            color: isDark ? '#FF6961' : '#D70015',
                            fontSize: '0.6875rem',
                            cursor: 'pointer',
                            fontWeight: 600,
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Matching Height Container for Images Box */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const files = Array.from(e.dataTransfer.files || []).filter((f) => f.type.startsWith('image/'));
                      if (files.length === 0) return;
                      Promise.all(
                        files.map(
                          (file) =>
                            new Promise<{ url: string; filename: string; mime_type: string; size_bytes: number }>((resolve) => {
                              const reader = new FileReader();
                              reader.onload = (ev) => {
                                resolve({
                                  url: ev.target?.result as string,
                                  filename: file.name,
                                  mime_type: file.type || 'image/jpeg',
                                  size_bytes: file.size,
                                });
                              };
                              reader.readAsDataURL(file);
                            })
                        )
                      ).then((newImgs) => {
                        const existing = editingFormat.config.trigger.manualImages || [];
                        handleCanvasConfigChange({
                          ...editingFormat.config,
                          trigger: {
                            ...editingFormat.config.trigger,
                            manualImages: [...existing, ...newImgs],
                          },
                        });
                      });
                    }}
                    style={{
                      height: '348px',
                      boxSizing: 'border-box',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.65rem',
                      padding: '0.75rem',
                      borderRadius: '14px',
                      backgroundColor: isDark ? 'rgba(118, 118, 128, 0.12)' : '#F5F5F7',
                      border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(60, 60, 67, 0.12)',
                      overflow: 'hidden',
                    }}
                  >
                    {/* Hidden File Input for Modal */}
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      id={`manual-run-modal-images-input-${format.id}`}
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const files = e.target.files;
                        if (!files || files.length === 0) return;
                        const readPromises = Array.from(files).map((file) => {
                          return new Promise<{ url: string; filename: string; mime_type: string; size_bytes: number }>((resolve) => {
                            const reader = new FileReader();
                            reader.onload = (ev) => {
                              resolve({
                                url: ev.target?.result as string,
                                filename: file.name,
                                mime_type: file.type || 'image/jpeg',
                                size_bytes: file.size,
                              });
                            };
                            reader.readAsDataURL(file);
                          });
                        });
                        Promise.all(readPromises).then((newImgs) => {
                          const existing = editingFormat.config.trigger.manualImages || [];
                          handleCanvasConfigChange({
                            ...editingFormat.config,
                            trigger: {
                              ...editingFormat.config.trigger,
                              manualImages: [...existing, ...newImgs],
                            },
                          });
                          e.target.value = '';
                        });
                      }}
                    />

                    {(editingFormat.config.trigger.manualImages || []).length > 0 ? (
                      <>
                        {/* Compact Upload More Bar when photos already exist */}
                        <label
                          htmlFor={`manual-run-modal-images-input-${format.id}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '7px',
                            padding: '9px 12px',
                            borderRadius: '11px',
                            border: isDark ? '1.5px dashed rgba(255, 255, 255, 0.16)' : '1.5px dashed rgba(60, 60, 67, 0.2)',
                            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.035)' : '#FFFFFF',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                            flexShrink: 0,
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.borderColor = isDark ? 'rgba(10, 132, 255, 0.65)' : '#007AFF';
                            e.currentTarget.style.backgroundColor = isDark ? 'rgba(10, 132, 255, 0.1)' : 'rgba(0, 122, 255, 0.06)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(60, 60, 67, 0.2)';
                            e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.035)' : '#FFFFFF';
                          }}
                        >
                          <FiUploadCloud size={15} style={{ color: isDark ? '#0A84FF' : '#007AFF' }} />
                          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
                            Add More Photos
                          </span>
                          <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                            · JPG, PNG, WEBP
                          </span>
                        </label>

                        {/* Scrollable Photos Preview Grid with Clean Boundaries */}
                        <div
                          style={{
                            flex: 1,
                            minHeight: 0,
                            overflowY: 'auto',
                            display: 'grid',
                            gridTemplateColumns: 'repeat(4, 1fr)',
                            gridAutoRows: 'max-content',
                            gap: '8px',
                            paddingRight: '3px',
                            paddingBottom: '8px',
                          }}
                        >
                          {(editingFormat.config.trigger.manualImages || []).map((img, idx) => (
                            <div
                              key={idx}
                              style={{
                                position: 'relative',
                                borderRadius: '10px',
                                overflow: 'hidden',
                                aspectRatio: '1',
                                border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.12)',
                                backgroundColor: isDark ? '#1C1C1E' : '#E5E5EA',
                              }}
                            >
                              <img
                                src={img.url}
                                alt={img.filename || `Photo ${idx + 1}`}
                                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                              />
                              <span
                                style={{
                                  position: 'absolute',
                                  top: '5px',
                                  left: '5px',
                                  fontSize: '0.5625rem',
                                  fontWeight: 600,
                                  padding: '1px 6px',
                                  borderRadius: '9999px',
                                  backgroundColor: 'rgba(0, 0, 0, 0.68)',
                                  backdropFilter: 'blur(6px)',
                                  color: '#FFFFFF',
                                }}
                              >
                                #{idx + 1}
                              </span>
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  const updated = (editingFormat.config.trigger.manualImages || []).filter((_, i) => i !== idx);
                                  handleCanvasConfigChange({
                                    ...editingFormat.config,
                                    trigger: {
                                      ...editingFormat.config.trigger,
                                      manualImages: updated,
                                    },
                                  });
                                }}
                                title="Remove photo"
                                style={{
                                  position: 'absolute',
                                  top: '5px',
                                  right: '5px',
                                  width: '20px',
                                  height: '20px',
                                  borderRadius: '9999px',
                                  backgroundColor: 'rgba(0, 0, 0, 0.68)',
                                  backdropFilter: 'blur(6px)',
                                  color: '#FFFFFF',
                                  border: 'none',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  padding: 0,
                                }}
                              >
                                <FiX size={10} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      /* Unified Centered Apple Upload Dropzone */
                      <label
                        htmlFor={`manual-run-modal-images-input-${format.id}`}
                        style={{
                          flex: 1,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '10px',
                          padding: '1.5rem',
                          borderRadius: '11px',
                          border: isDark ? '1.5px dashed rgba(255, 255, 255, 0.14)' : '1.5px dashed rgba(60, 60, 67, 0.18)',
                          backgroundColor: isDark ? 'rgba(255, 255, 255, 0.025)' : '#FFFFFF',
                          textAlign: 'center',
                          cursor: 'pointer',
                          transition: 'border-color 0.15s ease, background-color 0.15s ease',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.borderColor = isDark ? 'rgba(10, 132, 255, 0.65)' : '#007AFF';
                          e.currentTarget.style.backgroundColor = isDark ? 'rgba(10, 132, 255, 0.08)' : 'rgba(0, 122, 255, 0.04)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(60, 60, 67, 0.18)';
                          e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.025)' : '#FFFFFF';
                        }}
                      >
                        <div
                          style={{
                            width: '48px',
                            height: '48px',
                            borderRadius: '14px',
                            backgroundColor: isDark ? 'rgba(10, 132, 255, 0.14)' : 'rgba(0, 122, 255, 0.1)',
                            border: isDark ? '0.5px solid rgba(10, 132, 255, 0.28)' : '0.5px solid rgba(0, 122, 255, 0.2)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: isDark ? '#0A84FF' : '#007AFF',
                          }}
                        >
                          <FiUploadCloud size={22} />
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          <span style={{ fontSize: '0.84375rem', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.015em' }}>
                            Upload Listing Photos
                          </span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                            Click to browse or drag and drop photos here
                          </span>
                        </div>
                        <div
                          style={{
                            marginTop: '2px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            height: '28px',
                            padding: '0 14px',
                            borderRadius: '9999px',
                            backgroundColor: isDark ? 'rgba(120, 120, 128, 0.22)' : 'rgba(120, 120, 128, 0.1)',
                            border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.12)',
                            color: isDark ? '#F5F5F7' : '#1C1C1E',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                          }}
                        >
                          Choose Photos
                        </div>
                        <span style={{ fontSize: '0.65625rem', color: 'var(--text-muted)', opacity: 0.78, letterSpacing: '0.02em' }}>
                          JPG, PNG, WEBP
                        </span>
                      </label>
                    )}
                  </div>
                </div>
              </div>

              {/* Modal footer buttons */}
              <ImageOrderModal
                isOpen={showManualImagesOrderModal}
                isDark={isDark}
                title="Adjust Listing Photos Order"
                subtitle="Drag photos to reorder. Updates all connected downstream nodes."
                images={(editingFormat.config.trigger.manualImages || []).map((img, i) => ({
                  key: `${img.filename || 'photo'}-${i}`,
                  url: img.url,
                  label: img.filename || `Photo #${i + 1}`,
                  originalNumber: i + 1,
                  originalIndex: i,
                }))}
                onClose={() => setShowManualImagesOrderModal(false)}
                onSave={(reordered) => {
                  const list = editingFormat.config.trigger.manualImages || [];
                  const nextImgs = reordered.map((item) => list[item.originalIndex]).filter(Boolean);
                  handleCanvasConfigChange({
                    ...editingFormat.config,
                    trigger: {
                      ...editingFormat.config.trigger,
                      manualImages: nextImgs,
                    },
                  });
                }}
              />
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  alignItems: 'center',
                  gap: '0.5rem',
                  paddingTop: '0.875rem',
                  borderTop: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(60, 60, 67, 0.1)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setIsRunModalOpen(false)}
                  style={{
                    height: '36px',
                    padding: '0 18px',
                    borderRadius: '9999px',
                    border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.12)',
                    backgroundColor: isDark ? 'rgba(120, 120, 128, 0.2)' : 'rgba(120, 120, 128, 0.1)',
                    color: isDark ? 'rgba(235, 235, 245, 0.88)' : '#1C1C1E',
                    fontSize: '0.8125rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    transition: 'background-color 0.15s ease',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    flushManualDraftText(manualDraftText);
                    handleConfirmRun();
                  }}
                  style={{
                    height: '36px',
                    padding: '0 20px',
                    borderRadius: '9999px',
                    border: 'none',
                    backgroundColor: isDark ? '#0A84FF' : '#007AFF',
                    color: '#FFFFFF',
                    fontSize: '0.8125rem',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    boxShadow: '0 1px 4px rgba(10, 132, 255, 0.28)',
                    cursor: 'pointer',
                    transition: 'background-color 0.15s ease',
                  }}
                >
                  <FiPlay size={12} style={{ fill: 'currentColor' }} />
                  <span>Run Workflow</span>
                </button>
              </div>
            </div>
          ) : (
            (() => {
              const isBatchMode = runLinkMode === 'batch';
              const parsedBatchUrls = isBatchMode ? parseBatchUrlLines(batchUrlsInput) : [];
              const supportedBatchUrls = parsedBatchUrls.filter((u) => checkSocialPlatform(u) !== 'unknown');
              const batchFbCount = supportedBatchUrls.filter((u) => checkSocialPlatform(u) === 'facebook').length;
              const batchTtCount = supportedBatchUrls.filter((u) => checkSocialPlatform(u) === 'tiktok').length;
              const detected = checkSocialPlatform(runFacebookUrl);
              const isTt = !isBatchMode && detected === 'tiktok';
              const isFb = !isBatchMode && detected === 'facebook';
              const hasUrl = isBatchMode ? supportedBatchUrls.length > 0 : Boolean(runFacebookUrl.trim());
              const accentColor = isTt ? '#FF375F' : isFb ? '#0A84FF' : (isDark ? '#0A84FF' : '#007AFF');
              const iconColor = isTt ? '#FF375F' : isFb ? '#0A84FF' : (isDark ? '#F5F5F7' : '#1C1C1E');

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {/* Header Card + Apple Pill Segmented Control */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      padding: '10px 12px',
                      borderRadius: '14px',
                      backgroundColor: isDark ? '#252528' : '#F5F5F7',
                      border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(60, 60, 67, 0.09)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <div
                        style={{
                          width: '34px',
                          height: '34px',
                          borderRadius: '10px',
                          backgroundColor: isDark ? 'rgba(120, 120, 128, 0.18)' : 'rgba(120, 120, 128, 0.1)',
                          border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.1)',
                          color: iconColor,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '0.95rem',
                          flexShrink: 0,
                          transition: 'color 0.15s ease',
                        }}
                      >
                        {isBatchMode ? <FiLayers /> : isTt ? <FaTiktok /> : isFb ? <FaFacebook /> : <FiLink />}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.015em' }}>
                            {isBatchMode
                              ? 'Batch Import'
                              : isTt
                              ? 'TikTok Import'
                              : isFb
                              ? 'Facebook Import'
                              : 'Social Link Import'}
                          </span>
                          {isBatchMode && supportedBatchUrls.length > 0 && (
                            <span
                              style={{
                                fontSize: '0.6875rem',
                                fontWeight: 600,
                                padding: '2px 8px',
                                borderRadius: '9999px',
                                backgroundColor: isDark ? 'rgba(10, 132, 255, 0.18)' : 'rgba(0, 122, 255, 0.12)',
                                color: isDark ? '#5AC8FA' : '#007AFF',
                              }}
                            >
                              {supportedBatchUrls.length}
                              {batchFbCount > 0 ? ` · ${batchFbCount} FB` : ''}
                              {batchTtCount > 0 ? ` · ${batchTtCount} TT` : ''}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '1px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {isBatchMode
                            ? 'One Facebook or TikTok URL per line'
                            : 'Facebook or TikTok listing URL'}
                        </div>
                      </div>
                    </div>

                    {/* Apple Segmented Pill Control */}
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '3px',
                        borderRadius: '9999px',
                        backgroundColor: isDark ? 'rgba(118, 118, 128, 0.22)' : 'rgba(118, 118, 128, 0.12)',
                        flexShrink: 0,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setRunLinkMode('single')}
                        style={{
                          height: '28px',
                          padding: '0 12px',
                          borderRadius: '9999px',
                          border: 'none',
                          backgroundColor: !isBatchMode
                            ? (isDark ? '#3A3A3C' : '#FFFFFF')
                            : 'transparent',
                          color: !isBatchMode
                            ? (isDark ? '#FFFFFF' : '#1C1C1E')
                            : (isDark ? 'rgba(235, 235, 245, 0.6)' : 'rgba(60, 60, 67, 0.68)'),
                          boxShadow: !isBatchMode
                            ? (isDark ? '0 1px 3px rgba(0, 0, 0, 0.35)' : '0 1px 3px rgba(0, 0, 0, 0.1)')
                            : 'none',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          letterSpacing: '-0.01em',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <FiLink size={11} />
                        <span>Single</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRunLinkMode('batch')}
                        style={{
                          height: '28px',
                          padding: '0 12px',
                          borderRadius: '9999px',
                          border: 'none',
                          backgroundColor: isBatchMode
                            ? (isDark ? '#3A3A3C' : '#FFFFFF')
                            : 'transparent',
                          color: isBatchMode
                            ? (isDark ? '#FFFFFF' : '#1C1C1E')
                            : (isDark ? 'rgba(235, 235, 245, 0.6)' : 'rgba(60, 60, 67, 0.68)'),
                          boxShadow: isBatchMode
                            ? (isDark ? '0 1px 3px rgba(0, 0, 0, 0.35)' : '0 1px 3px rgba(0, 0, 0, 0.1)')
                            : 'none',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          letterSpacing: '-0.01em',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <FiLayers size={11} />
                        <span>Batch</span>
                      </button>
                    </div>
                  </div>

                  {/* URL Input Section */}
                  {isBatchMode ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)', letterSpacing: '-0.01em' }}>
                          Post URLs <span style={{ color: isDark ? '#FF453A' : '#FF3B30' }}>*</span>
                        </label>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {batchUrlsInput.trim() ? (
                            <button
                              type="button"
                              onClick={() => setBatchUrlsInput('')}
                              style={{
                                height: '24px',
                                padding: '0 10px',
                                borderRadius: '9999px',
                                border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.12)',
                                backgroundColor: isDark ? 'rgba(120, 120, 128, 0.2)' : 'rgba(120, 120, 128, 0.1)',
                                color: isDark ? '#F5F5F7' : '#1C1C1E',
                                fontSize: '0.6875rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Clear
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const text = await navigator.clipboard.readText();
                                  if (text) setBatchUrlsInput(text.trim());
                                } catch {}
                              }}
                              style={{
                                height: '24px',
                                padding: '0 10px',
                                borderRadius: '9999px',
                                border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.12)',
                                backgroundColor: isDark ? 'rgba(120, 120, 128, 0.2)' : 'rgba(120, 120, 128, 0.1)',
                                color: isDark ? '#F5F5F7' : '#1C1C1E',
                                fontSize: '0.6875rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Paste
                            </button>
                          )}
                        </div>
                      </div>
                      <textarea
                        autoFocus
                        rows={4}
                        placeholder={'https://www.facebook.com/share/p/...\nhttps://www.tiktok.com/@.../video/...'}
                        value={batchUrlsInput}
                        onChange={(e) => setBatchUrlsInput(e.target.value)}
                        style={{
                          width: '100%',
                          minHeight: '104px',
                          maxHeight: '180px',
                          padding: '11px 13px',
                          borderRadius: '12px',
                          border: hasUrl
                            ? (isDark ? '1px solid rgba(10, 132, 255, 0.65)' : '1px solid #007AFF')
                            : isDark
                            ? '1px solid rgba(255, 255, 255, 0.08)'
                            : '1px solid rgba(60, 60, 67, 0.12)',
                          backgroundColor: isDark ? 'rgba(118, 118, 128, 0.14)' : '#F5F5F7',
                          color: isDark ? '#F5F5F7' : '#1C1C1E',
                          fontSize: '0.78125rem',
                          lineHeight: 1.55,
                          resize: 'vertical',
                          outline: 'none',
                          boxSizing: 'border-box',
                          fontFamily: 'inherit',
                        }}
                      />
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)', letterSpacing: '-0.01em' }}>
                          Post URL <span style={{ color: isDark ? '#FF453A' : '#FF3B30' }}>*</span>
                        </label>
                        <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                          Enter to run
                        </span>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          height: '42px',
                          padding: '0 6px 0 12px',
                          borderRadius: '12px',
                          border: hasUrl
                            ? (isDark ? '1px solid rgba(10, 132, 255, 0.65)' : '1px solid #007AFF')
                            : isDark
                            ? '1px solid rgba(255, 255, 255, 0.08)'
                            : '1px solid rgba(60, 60, 67, 0.12)',
                          backgroundColor: isDark ? 'rgba(118, 118, 128, 0.14)' : '#F5F5F7',
                          transition: 'border-color 0.15s ease',
                        }}
                      >
                        <FiLink size={14} style={{ color: hasUrl ? iconColor : 'var(--text-muted)', flexShrink: 0 }} />
                        <input
                          type="url"
                          autoFocus
                          placeholder="https://www.facebook.com/... or https://www.tiktok.com/..."
                          value={runFacebookUrl}
                          onChange={(e) => setRunFacebookUrl(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && hasUrl) {
                              e.preventDefault();
                              handleConfirmRun();
                            }
                          }}
                          style={{
                            border: 'none',
                            outline: 'none',
                            background: 'transparent',
                            color: isDark ? '#F5F5F7' : '#1C1C1E',
                            fontSize: '0.8125rem',
                            width: '100%',
                            minWidth: 0,
                          }}
                        />
                        {hasUrl ? (
                          <button
                            type="button"
                            onClick={() => setRunFacebookUrl('')}
                            title="Clear URL"
                            style={{
                              height: '28px',
                              padding: '0 11px',
                              borderRadius: '9999px',
                              border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.12)',
                              backgroundColor: isDark ? 'rgba(120, 120, 128, 0.22)' : '#FFFFFF',
                              color: isDark ? '#F5F5F7' : '#1C1C1E',
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                          >
                            Clear
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const text = await navigator.clipboard.readText();
                                if (text) setRunFacebookUrl(text.trim());
                              } catch {}
                            }}
                            title="Paste URL from clipboard"
                            style={{
                              height: '28px',
                              padding: '0 11px',
                              borderRadius: '9999px',
                              border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.12)',
                              backgroundColor: isDark ? 'rgba(120, 120, 128, 0.22)' : '#FFFFFF',
                              color: isDark ? '#F5F5F7' : '#1C1C1E',
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                          >
                            Paste
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Footer */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'flex-end',
                      alignItems: 'center',
                      gap: '0.5rem',
                      paddingTop: '0.875rem',
                      borderTop: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(60, 60, 67, 0.1)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setIsRunModalOpen(false)}
                      style={{
                        height: '36px',
                        padding: '0 18px',
                        borderRadius: '9999px',
                        border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.12)',
                        backgroundColor: isDark ? 'rgba(120, 120, 128, 0.2)' : 'rgba(120, 120, 128, 0.1)',
                        color: isDark ? 'rgba(235, 235, 245, 0.88)' : '#1C1C1E',
                        fontSize: '0.8125rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        transition: 'background-color 0.15s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = isDark ? 'rgba(120, 120, 128, 0.32)' : 'rgba(120, 120, 128, 0.18)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = isDark ? 'rgba(120, 120, 128, 0.2)' : 'rgba(120, 120, 128, 0.1)';
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        flushManualDraftText(manualDraftText);
                        handleConfirmRun();
                      }}
                      disabled={!hasUrl}
                      style={{
                        height: '36px',
                        padding: '0 20px',
                        borderRadius: '9999px',
                        border: 'none',
                        backgroundColor: hasUrl
                          ? accentColor
                          : (isDark ? 'rgba(120, 120, 128, 0.24)' : 'rgba(120, 120, 128, 0.14)'),
                        color: hasUrl
                          ? '#FFFFFF'
                          : (isDark ? 'rgba(235, 235, 245, 0.45)' : 'rgba(60, 60, 67, 0.38)'),
                        fontSize: '0.8125rem',
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '7px',
                        boxShadow: hasUrl ? '0 1px 4px rgba(10, 132, 255, 0.28)' : 'none',
                        cursor: !hasUrl ? 'not-allowed' : 'pointer',
                        transition: 'background-color 0.15s ease, color 0.15s ease',
                      }}
                    >
                      <FiPlay size={12} style={{ fill: 'currentColor' }} />
                      <span>
                        {isBatchMode
                          ? `Run Batch (${supportedBatchUrls.length} Link${supportedBatchUrls.length === 1 ? '' : 's'})`
                          : 'Run Workflow'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })()
          )}
        </Modal>
      )}

      {/* Clear Canvas Data & Results Confirmation Modal */}
      {showClearConfirmModal && (
        <Modal
          isOpen={showClearConfirmModal}
          onClose={() => setShowClearConfirmModal(false)}
          onConfirm={clearConfirmChecked ? () => {
            handleClearRunData();
            setShowClearConfirmModal(false);
            try {
              window.dispatchEvent(
                new CustomEvent('ea_show_mac_notification', {
                  detail: {
                    title: 'Canvas Data Cleared',
                    message: 'All extracted content, photos, and AI results have been cleared.',
                    type: 'danger',
                  },
                })
              );
            } catch { }
          } : undefined}
          title={
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  backgroundColor: isDark ? 'rgba(255, 69, 58, 0.15)' : 'rgba(255, 59, 48, 0.1)',
                  border: isDark ? '0.5px solid rgba(255, 69, 58, 0.28)' : '0.5px solid rgba(255, 59, 48, 0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: isDark ? '#FF453A' : '#FF3B30',
                  flexShrink: 0,
                }}
              >
                <FiTrash2 size={16} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span style={{ fontWeight: 600, fontSize: '0.9375rem', color: 'var(--text-primary)', letterSpacing: '-0.015em' }}>
                  Clear Canvas Data & Results
                </span>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  Reset node outputs while keeping workflow intact
                </span>
              </div>
            </div>
          }
          maxWidth="456px"
          dialogClassName="ea-run-workflow-modal"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
            <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Are you sure you want to clear all extracted post content, property photos, AI generated outputs, and execution results from the canvas? This will reset all nodes back to their ready state.
            </p>

            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.65rem',
                padding: '12px 14px',
                borderRadius: '14px',
                backgroundColor: isDark ? '#252528' : '#F5F5F7',
                border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(60, 60, 67, 0.09)',
              }}
            >
              <div
                style={{
                  width: '20px',
                  height: '20px',
                  borderRadius: '9999px',
                  backgroundColor: isDark ? 'rgba(48, 209, 88, 0.16)' : 'rgba(52, 199, 89, 0.14)',
                  border: isDark ? '0.5px solid rgba(48, 209, 88, 0.3)' : '0.5px solid rgba(52, 199, 89, 0.25)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: isDark ? '#30D158' : '#1F9D45',
                  flexShrink: 0,
                  marginTop: '1px',
                }}
              >
                <FiCheck size={11} strokeWidth={3} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
                  Workflow Preserved
                </span>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  Your workflow structure, prompt presets, browser profiles, and connections will remain untouched.
                </span>
              </div>
            </div>

            <ConfirmSafetyCheckbox
              checked={clearConfirmChecked}
              onChange={setClearConfirmChecked}
              label="I understand and confirm clearing all canvas data & outputs"
            />

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: '0.5rem',
                paddingTop: '0.875rem',
                borderTop: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(60, 60, 67, 0.1)',
              }}
            >
              <button
                type="button"
                onClick={() => setShowClearConfirmModal(false)}
                style={{
                  height: '36px',
                  padding: '0 18px',
                  borderRadius: '9999px',
                  fontSize: '0.8125rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  backgroundColor: isDark ? 'rgba(120, 120, 128, 0.2)' : 'rgba(120, 120, 128, 0.1)',
                  border: isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.12)',
                  color: isDark ? 'rgba(235, 235, 245, 0.88)' : '#1C1C1E',
                  transition: 'background-color 0.15s ease',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  outline: 'none',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = isDark ? 'rgba(120, 120, 128, 0.32)' : 'rgba(120, 120, 128, 0.18)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = isDark ? 'rgba(120, 120, 128, 0.2)' : 'rgba(120, 120, 128, 0.1)';
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ea-confirm-danger-btn"
                disabled={!clearConfirmChecked}
                onClick={() => {
                  if (!clearConfirmChecked) return;
                  handleClearRunData();
                  setShowClearConfirmModal(false);
                  try {
                    window.dispatchEvent(
                      new CustomEvent('ea_show_mac_notification', {
                        detail: {
                          title: 'Canvas Data Cleared',
                          message: 'All extracted content, photos, and AI results have been cleared.',
                          type: 'danger',
                        },
                      })
                    );
                  } catch { }
                }}
                style={{
                  height: '36px',
                  padding: '0 18px',
                  borderRadius: '9999px',
                  fontSize: '0.8125rem',
                  fontWeight: 600,
                  cursor: clearConfirmChecked ? 'pointer' : 'not-allowed',
                  backgroundColor: clearConfirmChecked
                    ? (isDark ? '#FF453A' : '#FF3B30')
                    : (isDark ? 'rgba(255, 69, 58, 0.22)' : 'rgba(255, 59, 48, 0.16)'),
                  border: 'none',
                  color: clearConfirmChecked
                    ? '#FFFFFF'
                    : (isDark ? 'rgba(255, 255, 255, 0.48)' : 'rgba(255, 59, 48, 0.55)'),
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  boxShadow: clearConfirmChecked ? '0 1px 4px rgba(255, 69, 58, 0.28)' : 'none',
                  transition: 'background-color 0.15s ease, color 0.15s ease',
                  outline: 'none',
                }}
              >
                <FiTrash2 size={13} />
                <span>Confirm Clear</span>
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
};

export const CreateWorkflowView: React.FC = () => {
  const { actualTheme } = useTheme();
  const isDark = actualTheme === 'dark';
  const navigate = useNavigate();
  const { workflowToken, groupToken } = useParams<{ workflowToken?: string; groupToken?: string }>();
  const [searchParams] = useSearchParams();
  const routeWorkflowId = useMemo(() => decryptWorkflowId(workflowToken), [workflowToken]);
  const routeGroupId = useMemo(() => decryptWorkflowGroupId(groupToken), [groupToken]);
  const hasInvalidWorkflowToken = Boolean(workflowToken && !routeWorkflowId);
  const hasInvalidGroupToken = Boolean(groupToken && !routeGroupId);

  const initialMountDataRef = useRef<{
    formats: WorkflowFormat[];
    activeId: string;
    isCanvasOpen: boolean;
    visibleFormatId: string | null;
    mountedSessionIds: string[];
    needsDeferredCacheRead: boolean;
  } | null>(null);
  if (initialMountDataRef.current === null) {
    // Only use instant in-memory formats on initial render so navigating to Workflows never freezes on localStorage JSON parsing
    const memList = getInMemoryWorkflowFormats();
    const list = memList || [];
    const activeId = getActiveWorkflowFormatId();
    let urlId: string | null = decryptWorkflowId(workflowToken);
    const urlGroupId: string | null = decryptWorkflowGroupId(groupToken);
    let canvasFlag = false;
    let savedOpen: string[] = [];
    try {
      const sp = new URLSearchParams(window.location.search);
      if (!urlId) urlId = sp.get('id') || sp.get('format');
      canvasFlag = sp.get('canvas') === 'true';
      const raw = localStorage.getItem('ea_open_workflow_canvas_ids');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const validSet = new Set(list.map((f) => f.id));
          savedOpen = parsed.filter(
            (id): id is string => typeof id === 'string' && (list.length === 0 || validSet.has(id))
          );
        }
      }
    } catch {}

    const groupMatch = urlGroupId ? list.find((f) => f.groupId === urlGroupId) : undefined;
    const canvasOpenOnInit = Boolean(urlId || urlGroupId || canvasFlag);
    const visId = urlId || groupMatch?.id || (list.find((f) => f.id === activeId) || list[0])?.id || activeId || null;
    const targetInitId = urlId || groupMatch?.id || activeId;
    const matched = list.find((f) => f.id === targetInitId) || list[0];
    const idToMount = matched?.id || targetInitId;
    if (canvasOpenOnInit && idToMount && !savedOpen.includes(idToMount)) {
      savedOpen = [...savedOpen, idToMount];
    }

    initialMountDataRef.current = {
      formats: list,
      activeId,
      isCanvasOpen: canvasOpenOnInit,
      visibleFormatId: visId,
      mountedSessionIds: savedOpen,
      needsDeferredCacheRead: memList === null,
    };
  }
  const initMount = initialMountDataRef.current;

  const [formats, setFormats] = useState<WorkflowFormat[]>(initMount.formats);
  const formatsRef = useRef<WorkflowFormat[]>(formats);
  formatsRef.current = formats;
  const [isLoadingFormats, setIsLoadingFormats] = useState<boolean>(
    () => initMount.formats.length === 0
  );
  const [loadFormatsError, setLoadFormatsError] = useState<string | null>(null);
  const [activeFormatId, setActiveId] = useState<string>(initMount.activeId);
  const [isCanvasOpen, setIsCanvasOpen] = useState<boolean>(initMount.isCanvasOpen);
  const [visibleFormatId, setVisibleFormatId] = useState<string | null>(initMount.visibleFormatId);
  const editingFormat = useMemo(
    () => (visibleFormatId ? formats.find((f) => f.id === visibleFormatId) : undefined) || formats[0] || null,
    [formats, visibleFormatId]
  );
  const [mountedSessionIds, setMountedSessionIds] = useState<string[]>(initMount.mountedSessionIds);
  const [allowBackgroundSessions, setAllowBackgroundSessions] = useState<boolean>(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setAllowBackgroundSessions(true));
    return () => cancelAnimationFrame(id);
  }, []);
  useEffect(() => {
    if (isLoadingFormats) return;
    try {
      localStorage.setItem('ea_open_workflow_canvas_ids', JSON.stringify(mountedSessionIds));
    } catch {}
  }, [mountedSessionIds, isLoadingFormats]);
  const [sessionStatuses, setSessionStatuses] = useState<Record<string, CanvasSessionStatus>>({});
  const [isListDrawerOpen, setIsListDrawerOpen] = useState(false);
  const [runModalRequestIds, setRunModalRequestIds] = useState<Record<string, number>>({});
  const [stopRequestIds, setStopRequestIds] = useState<Record<string, number>>({});

  const runningFormatIds = useMemo(
    () => new Set(Object.values(sessionStatuses).filter((s) => s.isRunning).map((s) => s.formatId)),
    [sessionStatuses]
  );
  const anySessionRunning = runningFormatIds.size > 0;
  const runningCountBadge = runningFormatIds.size;

  const [runShortcutLabel, setRunShortcutLabel] = useState<string>(() =>
    formatShortcutKey(loadCanvasShortcuts().find((s) => s.id === 'run_workflow')?.key || 'r')
  );
  const [clearShortcutLabel, setClearShortcutLabel] = useState<string>(() =>
    formatShortcutKey(loadCanvasShortcuts().find((s) => s.id === 'clear_data')?.key || 'mod+d')
  );
  const [resetLayoutShortcutLabel, setResetLayoutShortcutLabel] = useState<string>(() =>
    formatShortcutKey(loadCanvasShortcuts().find((s) => s.id === 'reset_layout')?.key || 'mod+l')
  );
  const [backShortcutLabel, setBackShortcutLabel] = useState<string>(() =>
    formatShortcutKey(loadCanvasShortcuts().find((s) => s.id === 'back_to_workflows')?.key || 'mod+shift+b')
  );
  const [canvasListShortcutLabel, setCanvasListShortcutLabel] = useState<string>(() =>
    formatShortcutKey(loadCanvasShortcuts().find((s) => s.id === 'toggle_canvas_list')?.key || 'l')
  );
  const handleBackClickRef = useRef<() => void>(() => {});
  const [showLeaveConfirmModal, setShowLeaveConfirmModal] = useState<boolean>(false);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<(() => void) | null>(null);
  const [deleteFormatTarget, setDeleteFormatTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleteFormatConfirmChecked, setDeleteFormatConfirmChecked] = useState<boolean>(false);
  const [showDeleteAllFormatsModal, setShowDeleteAllFormatsModal] = useState(false);
  const [bundleModalState, setBundleModalState] = useState<{
    open: boolean;
    tab: 'export' | 'import';
    targetFormat?: WorkflowFormat | null;
  }>({ open: false, tab: 'export', targetFormat: null });
  const [cardMenuFormatId, setCardMenuFormatId] = useState<string | null>(null);
  const [drawerActionSheetState, setDrawerActionSheetState] = useState<{
    formatId: string;
    inOpenGroup: boolean;
  } | null>(null);
  const [cardMenuPos, setCardMenuPos] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);
  const [cardMenuGroupSubmenuId, setCardMenuGroupSubmenuId] = useState<string | null>(null);
  const [cardMenuGroupSubmenuPos, setCardMenuGroupSubmenuPos] = useState<{
    left: number;
    top: number;
    maxHeight: number;
  } | null>(null);
  const [workflowGroups, setWorkflowGroups] = useState<WorkflowGroup[]>(() => getSavedWorkflowGroups());
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const [groupModalName, setGroupModalName] = useState('');
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renamingGroupName, setRenamingGroupName] = useState('');
  const [inlineRenamingId, setInlineRenamingId] = useState<string | null>(null);
  const [inlineRenamingName, setInlineRenamingName] = useState<string>('');
  const [headerTitleEl, setHeaderTitleEl] = useState<HTMLElement | null>(null);
  const [headerCenterEl, setHeaderCenterEl] = useState<HTMLElement | null>(null);
  const [headerActionEl, setHeaderActionEl] = useState<HTMLElement | null>(null);
  const [isMobileView, setIsMobileView] = useState<boolean>(
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobileView(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const b = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
    b?.marketplaceViewClose?.().catch?.(() => {});
    b?.groupViewClose?.().catch?.(() => {});
    return () => {
      const bridgeOnLeave = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
      bridgeOnLeave?.marketplaceViewClose?.().catch?.(() => {});
      bridgeOnLeave?.groupViewClose?.().catch?.(() => {});
    };
  }, []);

  useEffect(() => {
    const syncRunKey = (e: Event) => {
      const detail = (e as CustomEvent<CanvasShortcutItem[]>).detail;
      const list = Array.isArray(detail) ? detail : loadCanvasShortcuts();
      const runItem = list.find((s) => s.id === 'run_workflow');
      setRunShortcutLabel(formatShortcutKey(runItem?.key || 'r'));
      const clearItem = list.find((s) => s.id === 'clear_data');
      setClearShortcutLabel(formatShortcutKey(clearItem?.key || 'mod+d'));
      const resetItem = list.find((s) => s.id === 'reset_layout');
      setResetLayoutShortcutLabel(formatShortcutKey(resetItem?.key || 'mod+l'));
      const backItem = list.find((s) => s.id === 'back_to_workflows');
      setBackShortcutLabel(backItem?.key ? formatShortcutKey(backItem.key) : '');
      const listItem = list.find((s) => s.id === 'toggle_canvas_list');
      setCanvasListShortcutLabel(listItem?.key ? formatShortcutKey(listItem.key) : '');
    };
    window.addEventListener(CANVAS_SHORTCUTS_UPDATED_EVENT, syncRunKey);
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (isEditableEventTarget(e)) return;
      const shortcutsList = loadCanvasShortcuts();
      const canvasListItem = shortcutsList.find((s) => s.id === 'toggle_canvas_list');
      if (matchesShortcutEvent(e, canvasListItem || 'l')) {
        e.preventDefault();
        setIsListDrawerOpen((prev) => !prev);
        return;
      }
      const closeAllItem = shortcutsList.find((s) => s.id === 'close_all_panels');
      if (matchesShortcutEvent(e, closeAllItem || 'mod+shift+x')) {
        if (isListDrawerOpen) {
          setIsListDrawerOpen(false);
          e.preventDefault();
          return;
        }
        if (showLeaveConfirmModal) {
          setShowLeaveConfirmModal(false);
          e.preventDefault();
          return;
        }
        if (deleteFormatTarget) {
          setDeleteFormatTarget(null);
          e.preventDefault();
          return;
        }
        if (bundleModalState.open) {
          setBundleModalState((prev) => ({ ...prev, open: false }));
          e.preventDefault();
          return;
        }
      }
      const backItem = shortcutsList.find((s) => s.id === 'back_to_workflows');
      if (isCanvasOpen && matchesShortcutEvent(e, backItem || 'mod+shift+b')) {
        e.preventDefault();
        handleBackClickRef.current();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener(CANVAS_SHORTCUTS_UPDATED_EVENT, syncRunKey);
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [isCanvasOpen, isListDrawerOpen, showLeaveConfirmModal, deleteFormatTarget, bundleModalState.open]);

  const handleCreateGroupNamed = (rawName: string) => {
    const trimmed = String(rawName || '').trim();
    if (!trimmed) return undefined;
    const newGroup: WorkflowGroup = { id: `group-${Date.now()}`, name: trimmed, createdAt: Date.now() };
    const updated = [...workflowGroups, newGroup];
    setWorkflowGroups(updated);
    saveWorkflowGroups(updated);
    return newGroup;
  };

  const handleCreateGroup = () => {
    const trimmed = groupModalName.trim();
    if (!trimmed) return;
    handleCreateGroupNamed(trimmed);
    setGroupModalName('');
    setIsGroupModalOpen(false);
  };

  const handleRenameGroupDirect = (groupId: string, name: string) => {
    const trimmed = String(name || '').trim();
    if (!trimmed) return;
    const updated = workflowGroups.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g));
    setWorkflowGroups(updated);
    saveWorkflowGroups(updated);
  };

  const handleSaveGroupRename = (groupId: string) => {
    const trimmed = renamingGroupName.trim();
    if (!trimmed) {
      setRenamingGroupId(null);
      return;
    }
    const updated = workflowGroups.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g));
    setWorkflowGroups(updated);
    saveWorkflowGroups(updated);
    setRenamingGroupId(null);
  };

  const handleDeleteGroup = (groupId: string) => {
    const updatedGroups = workflowGroups.filter((g) => g.id !== groupId);
    setWorkflowGroups(updatedGroups);
    saveWorkflowGroups(updatedGroups);
    const updatedFormats = formats.map((f) => (f.groupId === groupId ? { ...f, groupId: undefined } : f));
    setFormats(updatedFormats);
    saveWorkflowFormatsList(updatedFormats);
  };

  const handleMoveFormatToGroup = (formatId: string, groupId?: string) => {
    const updatedFormats = formats.map((f) => (f.id === formatId ? { ...f, groupId } : f));
    setFormats(updatedFormats);
    saveWorkflowFormatsList(updatedFormats);
  };

  useEffect(() => {
    if (!cardMenuFormatId || isMobileView) {
      setCardMenuGroupSubmenuId(null);
      setCardMenuGroupSubmenuPos(null);
      return;
    }
    const closeMenu = () => {
      setCardMenuFormatId(null);
      setCardMenuPos(null);
      setCardMenuGroupSubmenuId(null);
      setCardMenuGroupSubmenuPos(null);
    };
    const handleScrollClose = (e: Event) => {
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest?.('[data-workflow-card-menu="true"]')) return;
      closeMenu();
    };
    window.addEventListener('click', closeMenu);
    window.addEventListener('resize', closeMenu);
    window.addEventListener('scroll', handleScrollClose, { capture: true, passive: true });
    return () => {
      window.removeEventListener('click', closeMenu);
      window.removeEventListener('resize', closeMenu);
      window.removeEventListener('scroll', handleScrollClose, { capture: true });
    };
  }, [cardMenuFormatId, isMobileView]);

  useEffect(() => {
    setHeaderTitleEl(document.getElementById('header-title-portal'));
    setHeaderCenterEl(document.getElementById('header-center-portal'));
    setHeaderActionEl(document.getElementById('header-action-portal'));

    const applyPersistedEnabledToFormats = (list: WorkflowFormat[]): WorkflowFormat[] => {
      const next = ensureFormatsAreIsolated(list).map((f) =>
        f && f.config ? { ...f, config: applyPersistedNodeEnabledToConfig(f.config, f.id) } : f
      );
      setInMemoryWorkflowFormats(next);
      return next;
    };

    const syncFromBackend = (force = false) => {
      setLoadFormatsError(null);
      fetch('/api/workflow/config')
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((data) => {
          if (
            !force &&
            data?.timestamp &&
            data.timestamp === getLastWorkflowBackendTimestamp() &&
            formatsRef.current.length > 0
          ) {
            setIsLoadingFormats(false);
            return;
          }
          if (data && Array.isArray(data.workflow_formats) && data.workflow_formats.length > 0) {
            try {
              const localRaw = localStorage.getItem('estate_saved_workflow_formats_v2');
              if (localRaw && !isCompactWorkflowCache()) {
                const localParsed = JSON.parse(localRaw);
                if (Array.isArray(localParsed) && !isDefaultSeedWorkflowList(localParsed)) {
                  if (localParsed.length > data.workflow_formats.length) {
                    setFormats(applyPersistedEnabledToFormats(localParsed));
                    setIsLoadingFormats(false);
                    saveWorkflowFormatsList(localParsed, true);
                    return;
                  }
                  const maxLocalUpdated = Math.max(...localParsed.map((f: any) => f.updatedAt || 0), 0);
                  if (data.timestamp && maxLocalUpdated > data.timestamp) {
                    setFormats(applyPersistedEnabledToFormats(localParsed));
                    setIsLoadingFormats(false);
                    saveWorkflowFormatsList(localParsed, true);
                    return;
                  }
                }
              }
            } catch {}

            const syncedFormats = applyPersistedEnabledToFormats(data.workflow_formats);
            if (data.timestamp) setLastWorkflowBackendTimestamp(data.timestamp);
            setFormats(syncedFormats);
            setIsLoadingFormats(false);
            setCachedWorkflowFormatsLocal(syncedFormats);
          } else if (data && (!data.workflow_formats || data.workflow_formats.length === 0)) {
            const rawLocal = localStorage.getItem('estate_saved_workflow_formats_v2');
            if (rawLocal === '[]') {
              setInMemoryWorkflowFormats([]);
              setFormats([]);
              setIsLoadingFormats(false);
              return;
            }
            const local = getSavedWorkflowFormats(true);
            setInMemoryWorkflowFormats(local);
            setFormats(local);
            setIsLoadingFormats(false);
            if (local.length > 0 && !isDefaultSeedWorkflowList(local)) {
              saveWorkflowFormatsList(local, true);
            } else if (local.length === 0) {
              setInMemoryWorkflowFormats(INITIAL_DEFAULT_FORMATS);
              setFormats(INITIAL_DEFAULT_FORMATS);
            }
          } else {
            setIsLoadingFormats(false);
          }
        })
        .catch(() => {
          setIsLoadingFormats(false);
          if (formatsRef.current.length === 0) {
            setLoadFormatsError('Failed to load workflows from server. Please check your connection and retry.');
          }
        });
    };

    let rafId: number | null = null;
    if (initMount.needsDeferredCacheRead) {
      rafId = requestAnimationFrame(() => {
        if (hasCachedWorkflowFormats()) {
          const cachedList = getSavedWorkflowFormats(false);
          if (cachedList.length > 0) {
            setFormats(cachedList);
            setIsLoadingFormats(false);
            setVisibleFormatId((prev) =>
              prev && cachedList.some((f) => f.id === prev) ? prev : cachedList[0].id
            );
          }
        }
        syncFromBackend(false);
      });
    } else {
      syncFromBackend(false);
    }

    const handleWfSync = () => syncFromBackend(true);
    window.addEventListener('ea_workflow_updated', handleWfSync);
    window.addEventListener('ea_crop_formats_updated', handleWfSync);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('ea_workflow_updated', handleWfSync);
      window.removeEventListener('ea_crop_formats_updated', handleWfSync);
    };
  }, []);

  // Global navigation & page unload guards when ANY workflow session is actively executing
  useEffect(() => {
    if (!anySessionRunning) {
      (window as any).__workflowConfirmLeave = null;
      (window as any).__isWorkflowProcessing = false;
      return;
    }

    (window as any).__isWorkflowProcessing = true;
    (window as any).__workflowConfirmLeave = (targetAction: () => void) => {
      setPendingLeaveAction(() => targetAction);
      setShowLeaveConfirmModal(true);
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      (window as any).__workflowConfirmLeave = null;
      (window as any).__isWorkflowProcessing = false;
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [anySessionRunning]);

  // Synchronize when encrypted route params, legacy query params, OR loaded formats change
  useEffect(() => {
    if (hasInvalidGroupToken || hasInvalidWorkflowToken) {
      setIsCanvasOpen(false);
      navigate('/create-workflow', { replace: true });
      return;
    }

    const legacyUrlId = searchParams.get('id') || searchParams.get('format');
    const canvasFlag = searchParams.get('canvas') === 'true';

    if (legacyUrlId) {
      const found = formats.find((f) => f.id === legacyUrlId);
      if (found) {
        navigate(buildWorkflowCanvasRoute(found.id), { replace: true });
      } else if (!isLoadingFormats && formats.length > 0) {
        const fallback = formats.find((f) => f.id === activeFormatId) || formats[0];
        navigate(fallback ? buildWorkflowCanvasRoute(fallback.id) : '/create-workflow', { replace: true });
      }
      return;
    }

    if (routeGroupId) {
      const groupList = formats.filter((f) => f.groupId === routeGroupId);
      if (!isLoadingFormats && formats.length > 0 && groupList.length === 0) {
        setIsCanvasOpen(false);
        navigate('/create-workflow', { replace: true });
        return;
      }
      if (groupList.length > 0) {
        setMountedSessionIds((prev) => {
          const next = [...prev];
          for (const f of groupList) {
            if (!next.includes(f.id)) next.push(f.id);
          }
          return next;
        });
      }
      const matchedInGroup =
        (routeWorkflowId ? groupList.find((f) => f.id === routeWorkflowId) || formats.find((f) => f.id === routeWorkflowId) : null) ||
        groupList[0];
      if (matchedInGroup) {
        setVisibleFormatId(matchedInGroup.id);
        setActiveId(matchedInGroup.id);
        setActiveWorkflowFormatId(matchedInGroup.id);
        setMountedSessionIds((prev) => (prev.includes(matchedInGroup.id) ? prev : [...prev, matchedInGroup.id]));
        if (!routeWorkflowId) {
          navigate(buildWorkflowCanvasRoute(matchedInGroup.id, routeGroupId), { replace: true });
        }
      }
      setIsCanvasOpen(true);
      window.dispatchEvent(new CustomEvent('ea_set_canvas_mode', { detail: { active: true } }));
      return;
    }

    if (routeWorkflowId) {
      const found = formats.find((f) => f.id === routeWorkflowId);
      if (found) {
        setVisibleFormatId(found.id);
        setActiveId(found.id);
        setActiveWorkflowFormatId(found.id);
        setMountedSessionIds((prev) => (prev.includes(found.id) ? prev : [...prev, found.id]));
        setIsCanvasOpen(true);
        window.dispatchEvent(new CustomEvent('ea_set_canvas_mode', { detail: { active: true } }));
      } else if (!isLoadingFormats && formats.length > 0) {
        setIsCanvasOpen(false);
        navigate('/create-workflow', { replace: true });
      } else {
        setVisibleFormatId(routeWorkflowId);
        setIsCanvasOpen(true);
      }
      return;
    }

    if (canvasFlag) {
      if (formats.length > 0) {
        const target =
          (visibleFormatId ? formats.find((f) => f.id === visibleFormatId) : undefined) ||
          formats.find((f) => f.id === activeFormatId) ||
          formats[0];
        if (target) {
          navigate(buildWorkflowCanvasRoute(target.id), { replace: true });
          return;
        }
      }
      setIsCanvasOpen(true);
      window.dispatchEvent(new CustomEvent('ea_set_canvas_mode', { detail: { active: true } }));
      return;
    }

    setIsCanvasOpen(false);
    try {
      localStorage.removeItem('ea_workflow_canvas_open');
    } catch {}
    window.dispatchEvent(new CustomEvent('ea_set_canvas_mode', { detail: { active: false } }));
  }, [
    workflowToken,
    groupToken,
    routeWorkflowId,
    routeGroupId,
    hasInvalidWorkflowToken,
    hasInvalidGroupToken,
    searchParams,
    formats,
    isLoadingFormats,
  ]);

  // Sync canvas mode with AppLayout & tell Electron which canvas owns the visible viewport
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('ea_set_canvas_mode', { detail: { active: isCanvasOpen } }));
    try {
      const bridge = (window as any).electronInsiteBridge;
      bridge?.insiteTabsSetFocusCanvas?.(isCanvasOpen && visibleFormatId ? visibleFormatId : '')?.catch?.(() => {});
    } catch {}
  }, [isCanvasOpen, visibleFormatId]);

  // Cleanup on route unmount
  useEffect(() => {
    return () => {
      (window as any).__isWorkflowProcessing = false;
      (window as any).__workflowConfirmLeave = null;
      window.dispatchEvent(new CustomEvent('ea_set_canvas_mode', { detail: { active: false } }));
    };
  }, []);

  const ensureSessionMounted = (formatId: string) => {
    setMountedSessionIds((prev) => (prev.includes(formatId) ? prev : [...prev, formatId]));
  };

  const handleOpenWorkflowGroup = (groupFormats: WorkflowFormat[], explicitGroupId?: string) => {
    const list = (Array.isArray(groupFormats) ? groupFormats : []).filter(Boolean);
    if (list.length === 0) return;
    setMountedSessionIds((prev) => {
      const next = [...prev];
      for (const f of list) {
        if (!next.includes(f.id)) next.push(f.id);
      }
      return next;
    });
    const target = list[0];
    const groupId = explicitGroupId || list.find((f) => f.groupId)?.groupId;
    setVisibleFormatId(target.id);
    setActiveId(target.id);
    setActiveWorkflowFormatId(target.id);
    setIsCanvasOpen(true);
    navigate(buildWorkflowCanvasRoute(target.id, groupId), { replace: false });
    window.dispatchEvent(new CustomEvent('ea_set_canvas_mode', { detail: { active: true } }));
  };

  // Switch / Open Canvas with encrypted route token (does NOT cancel other running canvases!)
  const handleOpenCanvas = (format: WorkflowFormat) => {
    ensureSessionMounted(format.id);
    setVisibleFormatId(format.id);
    setActiveId(format.id);
    setActiveWorkflowFormatId(format.id);
    setIsCanvasOpen(true);
    const activeGroup = routeGroupId && format.groupId === routeGroupId ? routeGroupId : undefined;
    navigate(buildWorkflowCanvasRoute(format.id, activeGroup), { replace: false });
    window.dispatchEvent(new CustomEvent('ea_set_canvas_mode', { detail: { active: true } }));
  };

  // Return to Workflow Formats grid while keeping all running canvases alive in background
  const handleCloseCanvas = () => {
    setIsCanvasOpen(false);
    try {
      localStorage.removeItem('ea_workflow_canvas_open');
    } catch {}
    window.dispatchEvent(new CustomEvent('ea_set_canvas_mode', { detail: { active: false } }));
    navigate('/create-workflow', { replace: false });
  };
  handleBackClickRef.current = handleCloseCanvas;

  const handleCloseCanvasSession = (formatId: string) => {
    const remaining = mountedSessionIds.filter((id) => id !== formatId);
    setMountedSessionIds(remaining);
    if (visibleFormatId === formatId) {
      const nextId = remaining[0];
      const nextFmt = nextId ? formats.find((f) => f.id === nextId) : null;
      if (nextFmt && isCanvasOpen) {
        handleOpenCanvas(nextFmt);
      } else {
        setVisibleFormatId(nextId || null);
        if (isCanvasOpen) {
          handleCloseCanvas();
        }
      }
    }
  };

  const handleStopCanvasFromDrawer = (formatId: string) => {
    setStopRequestIds((prev) => ({ ...prev, [formatId]: (prev[formatId] || 0) + 1 }));
  };

  const handleConfirmLeave = () => {
    setStopRequestIds((prev) => {
      const next = { ...prev };
      runningFormatIds.forEach((fid) => {
        next[fid] = (next[fid] || 0) + 1;
      });
      return next;
    });
    (window as any).__isWorkflowProcessing = false;
    (window as any).__workflowConfirmLeave = null;
    setShowLeaveConfirmModal(false);
    stopAutomation().catch((e) => console.warn('Failed to stop automation:', e));

    if (pendingLeaveAction) {
      const action = pendingLeaveAction;
      setPendingLeaveAction(null);
      action();
    } else {
      handleCloseCanvas();
    }
  };

  const handleCancelLeave = () => {
    setShowLeaveConfirmModal(false);
    setPendingLeaveAction(null);
  };

  const handleSessionStatusChange = (status: CanvasSessionStatus) => {
    setSessionStatuses((prev) => {
      const existing = prev[status.formatId];
      if (
        existing &&
        existing.isRunning === status.isRunning &&
        existing.hasError === status.hasError &&
        existing.completedCount === status.completedCount &&
        existing.failedCount === status.failedCount &&
        existing.totalCount === status.totalCount &&
        existing.currentStepMessage === status.currentStepMessage
      ) {
        return prev;
      }
      return { ...prev, [status.formatId]: status };
    });
  };

  const handleUpdateFormatConfig = (formatId: string, newConfig: FacebookWorkflowConfig, nameOverride?: string) => {
    setFormats((prevFormats) => {
      const updatedList = prevFormats.map((f) =>
        f.id === formatId
          ? {
              ...f,
              name: nameOverride || f.name,
              config: newConfig,
              updatedAt: Date.now(),
            }
          : f
      );
      saveWorkflowFormatsList(updatedList);
      return updatedList;
    });
  };

  const handleSaveFormatFromSession = (format: WorkflowFormat, name: string, desc: string) => {
    const updated: WorkflowFormat = {
      ...format,
      name: name.trim() || 'Untitled Workflow Format',
      description: desc.trim(),
      updatedAt: Date.now(),
    };
    setFormats((prevFormats) => {
      const updatedList = prevFormats.map((f) => (f.id === format.id ? updated : f));
      saveWorkflowFormatsList(updatedList, true);
      return updatedList;
    });
  };

  const handleActivateFormatFromSession = (formatId: string, name: string, desc: string) => {
    setFormats((prevFormats) => {
      const updatedList = prevFormats.map((f) =>
        f.id === formatId ? { ...f, name: name || f.name, description: desc || f.description, updatedAt: Date.now() } : f
      );
      saveWorkflowFormatsList(updatedList);
      return updatedList;
    });
    setActiveWorkflowFormatId(formatId);
    setActiveId(formatId);
  };

  const handleSaveInlineRename = (formatId: string) => {
    const trimmed = inlineRenamingName.trim();
    if (trimmed) {
      setFormats((prevFormats) => {
        const updatedList = prevFormats.map((f) =>
          f.id === formatId ? { ...f, name: trimmed, updatedAt: Date.now() } : f
        );
        saveWorkflowFormatsList(updatedList);
        return updatedList;
      });
    }
    setInlineRenamingId(null);
  };

  const handleRenameFormatDirect = (formatId: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setFormats((prevFormats) => {
      const updatedList = prevFormats.map((f) =>
        f.id === formatId ? { ...f, name: trimmed, updatedAt: Date.now() } : f
      );
      saveWorkflowFormatsList(updatedList);
      return updatedList;
    });
  };

  const handleCreateNewFormat = () => {
    const newId = `format-${Date.now()}`;
    const newFormat: WorkflowFormat = {
      id: newId,
      name: `Custom Workflow #${formats.length + 1}`,
      description: 'Custom Facebook import extraction with dynamic AI prompt generator',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      config: {
        ...DEFAULT_FB_WORKFLOW_CONFIG,
        trigger: { ...DEFAULT_FB_WORKFLOW_CONFIG.trigger, enabled: false, x: 80, y: 240 },
        getContent: { ...DEFAULT_FB_WORKFLOW_CONFIG.getContent, enabled: false },
        getImages: { ...DEFAULT_FB_WORKFLOW_CONFIG.getImages, enabled: false },
        destination: { ...DEFAULT_FB_WORKFLOW_CONFIG.destination, enabled: false },
        destinations: [],
        outputNode: { ...DEFAULT_FB_WORKFLOW_CONFIG.outputNode, enabled: false },
        aiBoxes: [],
        combineBoxes: [],
        connections: [],
        panOffset: { x: 0, y: 0 },
      },
    };
    const updatedList = [...formats, newFormat];
    setFormats(updatedList);
    saveWorkflowFormatsList(updatedList);
    handleOpenCanvas(newFormat);
  };

  const handleDuplicateFormat = (format: WorkflowFormat, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const newId = `format-${Date.now()}`;
    const isolatedConfig = ensureIsolatedWorkflowConfig(format.config, newId);
    const duplicated: WorkflowFormat = {
      ...format,
      id: newId,
      name: `${format.name} (Copy)`,
      isPinned: false,
      isDefault: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      config: isolatedConfig,
    };
    const updatedList = [...formats, duplicated];
    setFormats(updatedList);
    saveWorkflowFormatsList(updatedList, true);
  };

  const handleTogglePinFormat = (formatId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setFormats((prev) => {
      const nextPinned = !prev.find((f) => f.id === formatId)?.isPinned;
      const updated = prev.map((f) => (f.id === formatId ? { ...f, isPinned: nextPinned } : f));
      saveWorkflowFormatsList(updated, true);
      return updated;
    });
  };

  const handleDeleteFormat = (formatId: string, formatName: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setDeleteFormatTarget({ id: formatId, name: formatName });
  };

  const confirmDeleteFormat = () => {
    if (!deleteFormatTarget) return;
    const { id: formatId, name: formatName } = deleteFormatTarget;
    setDeleteFormatTarget(null);
    setStopRequestIds((prev) => ({ ...prev, [formatId]: (prev[formatId] || 0) + 1 }));
    setMountedSessionIds((prev) => prev.filter((id) => id !== formatId));

    const updatedList = formats.filter((f) => f.id !== formatId);
    setFormats(updatedList);
    saveWorkflowFormatsList(updatedList, true);

    if (activeFormatId === formatId) {
      const nextId = updatedList[0]?.id || '';
      setActiveId(nextId);
      setActiveWorkflowFormatId(nextId);
    }
    if (visibleFormatId === formatId) {
      setVisibleFormatId(updatedList[0]?.id || null);
      if (isCanvasOpen) handleCloseCanvas();
    }
    showMacNotification({
      title: 'Workflow Deleted',
      message: `"${formatName}" was removed from Workflow Formats.`,
      type: 'danger',
    });
  };

  const handleDeleteAllFormats = () => {
    if (formats.length === 0) return;
    setShowDeleteAllFormatsModal(true);
  };

  const confirmDeleteAllFormats = () => {
    setShowDeleteAllFormatsModal(false);
    setFormats([]);
    setMountedSessionIds([]);
    saveWorkflowFormatsList([], true);
    setActiveId('');
    setActiveWorkflowFormatId('');
    setVisibleFormatId(null);
    try {
      localStorage.removeItem('ea_workflow_deleted_boxes');
    } catch {}
    if (isCanvasOpen) handleCloseCanvas();
  };

  const handleRestoreDefaults = () => {
    const defaults = restoreDefaultWorkflowFormats();
    setFormats(defaults);
    setActiveId(defaults[0]?.id || '');
    if (!visibleFormatId || !defaults.some((d) => d.id === visibleFormatId)) {
      setVisibleFormatId(defaults[0]?.id || null);
    }
  };

  const handleSetActiveFormat = (formatId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setActiveId(formatId);
    setActiveWorkflowFormatId(formatId);
  };

  const handleUseInFacebookImport = (formatId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setActiveId(formatId);
    setActiveWorkflowFormatId(formatId);
    if (isCanvasOpen) {
      window.open('/facebook-import', '_blank');
    } else {
      navigate('/facebook-import');
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: isCanvasOpen ? 1 : 'initial',
        height: isCanvasOpen ? (isMobileView ? '100%' : '100vh') : (formats.length === 0 ? 'calc(100vh - 6rem)' : 'auto'),
        minHeight: isCanvasOpen ? (isMobileView ? '100%' : '100vh') : (formats.length === 0 ? '620px' : 'auto'),
        width: '100%',
        boxSizing: 'border-box',
        gap: !isCanvasOpen && formats.length > 0 ? '1.25rem' : 0,
        paddingBottom: !isCanvasOpen && formats.length > 0 ? (isMobileView ? '0.5rem' : '3rem') : 0,
        overflow: isCanvasOpen ? 'hidden' : 'visible',
      }}
    >
      {/* Portal action buttons into Top Navbar when workflows exist and canvas is not open */}
      {headerActionEl &&
        !isCanvasOpen &&
        formats.length > 0 &&
        createPortal(
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobileView ? '8px' : '8px' }}>
            {!isMobileView && (
              <>
                <button
                  type="button"
                  onClick={() => setIsListDrawerOpen(true)}
                  style={{
                    height: '32px',
                    padding: '0 12px',
                    borderRadius: '7px',
                    border: runningCountBadge > 0
                      ? '1px solid rgba(16, 185, 129, 0.45)'
                      : isDark
                      ? '1px solid var(--border-color)'
                      : '1px solid #CBD5E1',
                    backgroundColor: runningCountBadge > 0
                      ? isDark
                        ? 'rgba(16, 185, 129, 0.14)'
                        : 'rgba(16, 185, 129, 0.1)'
                      : isDark
                      ? 'var(--bg-surface)'
                      : '#FFFFFF',
                    color: runningCountBadge > 0 ? '#10B981' : 'var(--text-primary)',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <GoWorkflow size={13} />
                  <span>{runningCountBadge > 0 ? `Running (${runningCountBadge})` : 'Canvas List'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBundleModalState({ open: true, tab: 'import', targetFormat: null })}
                  style={{
                    height: '32px',
                    padding: '0 12px',
                    borderRadius: '7px',
                    border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                    backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <FiUpload size={13} /> Import Project
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGroupModalName('');
                    setIsGroupModalOpen(true);
                  }}
                  style={{
                    height: '32px',
                    padding: '0 12px',
                    borderRadius: '7px',
                    border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                    backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <FiFolderPlus size={13} /> New Group
                </button>
              </>
            )}
            <button
              type="button"
              className={isMobileView ? 'ea-mobile-header-pill-primary' : undefined}
              onClick={handleCreateNewFormat}
              style={{
                height: isMobileView ? '42px' : '32px',
                padding: isMobileView ? '0 15px' : '0 12px',
                borderRadius: isMobileView ? '9999px' : '7px',
                border: isMobileView ? 'none' : (isDark ? '1px solid var(--border-color)' : '1px solid #0F172A'),
                backgroundColor: isMobileView
                  ? (isDark ? '#FFFFFF' : '#111113')
                  : (isDark ? '#2D333B' : '#0F172A'),
                color: isMobileView
                  ? (isDark ? '#111113' : '#FFFFFF')
                  : '#FFFFFF',
                fontSize: isMobileView ? '0.9375rem' : '0.75rem',
                fontWeight: 600,
                letterSpacing: isMobileView ? '-0.015em' : 'normal',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: isMobileView ? '6px' : '5px',
                whiteSpace: 'nowrap',
              }}
            >
              <FiPlus size={isMobileView ? 18 : 13} /> {isMobileView ? 'New' : 'New Workflow'}
            </button>
          </div>,
          headerActionEl
        )}

      {/* Loading skeleton or error state while initial backend workflows load (never flash fake default workflows first) */}
      {isLoadingFormats && formats.length === 0 ? (
        isCanvasOpen ? (
          <WorkflowCanvasSkeleton />
        ) : (
          <div style={{ padding: isMobileView ? 0 : '0.25rem 0' }}>
            <WorkflowListSkeleton />
          </div>
        )
      ) : loadFormatsError && formats.length === 0 ? (
        <div
          style={{
            margin: '3rem auto',
            maxWidth: '420px',
            padding: '1.5rem',
            borderRadius: '12px',
            border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
            backgroundColor: isDark ? 'var(--bg-secondary)' : '#FFFFFF',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.75rem',
          }}
        >
          <FiAlertTriangle size={28} color="#F59E0B" />
          <div style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            Unable to load workflows
          </div>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {loadFormatsError}
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              height: '34px',
              padding: '0 14px',
              borderRadius: '8px',
              border: '1px solid var(--border-color)',
              backgroundColor: '#2563EB',
              color: '#FFFFFF',
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Reload Page
          </button>
        </div>
      ) : (
        <>
          {/* Active & Running Canvas Sessions only (idle background canvases unmount cleanly; cachedWorkflowRunMemory + IndexedDB preserve state) */}
          {(() => {
            const activeSessionList = allowBackgroundSessions
              ? mountedSessionIds.filter((id) => (isCanvasOpen && visibleFormatId === id) || runningFormatIds.has(id))
              : mountedSessionIds.filter((id) => isCanvasOpen && visibleFormatId === id);
            const sessionIdsToRender =
              isCanvasOpen && editingFormat && !activeSessionList.includes(editingFormat.id)
                ? [...activeSessionList, editingFormat.id]
                : activeSessionList;
            return sessionIdsToRender.map((sessId) => {
              const sessFormat = formats.find((f) => f.id === sessId);
              if (!sessFormat) return null;
              const isSessVisible = isCanvasOpen && visibleFormatId === sessFormat.id;
              const thisRunning = Boolean(sessionStatuses[sessId]?.isRunning);
              const otherRunningCount = Math.max(0, runningCountBadge - (thisRunning ? 1 : 0));
              return (
                <WorkflowCanvasSession
                  key={sessFormat.id}
                  format={sessFormat}
                  isVisible={isSessVisible}
                  isMobileView={isMobileView}
                  isFormatActive={activeFormatId === sessFormat.id}
                  isDark={isDark}
                  otherRunningCount={otherRunningCount}
                  runningCountBadge={runningCountBadge}
                  runShortcutLabel={runShortcutLabel}
                  clearShortcutLabel={clearShortcutLabel}
                  resetLayoutShortcutLabel={resetLayoutShortcutLabel}
                  backShortcutLabel={backShortcutLabel}
                  canvasListShortcutLabel={canvasListShortcutLabel}
                  runModalRequestId={runModalRequestIds[sessFormat.id] || 0}
                  stopRequestId={stopRequestIds[sessFormat.id] || 0}
                  onUpdateFormatConfig={handleUpdateFormatConfig}
                  onSaveFormat={handleSaveFormatFromSession}
                  onActivateFormat={handleActivateFormatFromSession}
                  onStatusChange={handleSessionStatusChange}
                  onBackToList={handleCloseCanvas}
                  onToggleListDrawer={() => setIsListDrawerOpen((prev) => !prev)}
                  onOpenExportBundle={(fmt) => setBundleModalState({ open: true, tab: 'export', targetFormat: fmt })}
                  onOpenImportBundle={() => setBundleModalState({ open: true, tab: 'import', targetFormat: sessFormat })}
                  onUseInFacebookImport={(fid) => handleUseInFacebookImport(fid)}
                />
              );
            });
          })()}

          {/* Workflow Formats List View (shown when no canvas is currently in view) */}
          {(!isCanvasOpen || !editingFormat) && (
        <>
          {/* Page Header: Shown when workflows exist on desktop */}
          {!isMobileView && formats.length > 0 && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
            paddingBottom: '0.25rem',
          }}
        >
          <div className="ea-workflows-list-header" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '8px',
                backgroundColor: isDark ? 'var(--bg-surface)' : '#F1F5F9',
                border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
                color: 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1rem',
                flexShrink: 0,
              }}
            >
              <GoWorkflow />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 style={{ fontSize: isMobileView ? '1rem' : '1.125rem', fontWeight: 600, margin: 0, color: 'var(--text-primary)', letterSpacing: '-0.01em', whiteSpace: 'nowrap' }}>
                  Workflow Formats
                </h2>
                <span
                  style={{
                    height: '26px',
                    padding: '0 10px',
                    borderRadius: '6px',
                    backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
                    border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
                    color: isDark ? '#E6EDF3' : '#0F172A',
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {formats.length} {formats.length === 1 ? 'Format' : 'Formats'}
                </span>
                {!isMobileView && (
                  <button
                    type="button"
                    onClick={() => setIsListDrawerOpen(true)}
                    title="Open Canvas Runner List"
                    style={{
                      height: '26px',
                      padding: '0 10px',
                      borderRadius: '6px',
                      backgroundColor: runningCountBadge > 0
                        ? 'rgba(16, 185, 129, 0.14)'
                        : isDark
                        ? 'var(--bg-surface)'
                        : '#FFFFFF',
                      border: runningCountBadge > 0
                        ? '1px solid rgba(16, 185, 129, 0.4)'
                        : isDark
                        ? '1px solid var(--border-color)'
                        : '1px solid #E2E8F0',
                      color: runningCountBadge > 0 ? '#10B981' : (isDark ? '#E6EDF3' : '#0F172A'),
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <GoWorkflow size={12} />
                    <span>{runningCountBadge > 0 ? `${runningCountBadge} Running` : 'Canvas List'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FULL-HEIGHT EMPTY STATE CANVAS: SQUARE BUTTON IN CENTER & SPREAD REDUCED DOTS */}
      {formats.length === 0 ? (
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            flex: 1,
            borderRadius: '0.75rem',
            border: '1px solid var(--border-color)',
            backgroundColor: 'var(--bg-secondary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            boxSizing: 'border-box',
          }}
        >
          {/* Spread Dot Canvas Pattern with Reduced Dot Size */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              maskImage: 'radial-gradient(ellipse 65% 65% at 50% 50%, black 25%, transparent 95%)',
              WebkitMaskImage: 'radial-gradient(ellipse 65% 65% at 50% 50%, black 25%, transparent 95%)',
            }}
          >
            <svg width="100%" height="100%">
              <defs>
                <pattern id="spread-canvas-dots" x="0" y="0" width="24" height="24" patternUnits="userSpaceOnUse">
                  <circle
                    cx="12"
                    cy="12"
                    r="0.9"
                    fill={isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(0, 0, 0, 0.22)'}
                  />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#spread-canvas-dots)" />
            </svg>
          </div>

          {/* Square Button in Center with Plus and Small Text Underneath */}
          <button
            type="button"
            onClick={handleCreateNewFormat}
            style={{
              position: 'relative',
              zIndex: 2,
              background: 'none',
              border: 'none',
              padding: 0,
              margin: 0,
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '0.625rem',
              outline: 'none',
              transition: 'transform 0.15s ease',
            }}
            onMouseEnter={(e) => {
              const box = e.currentTarget.querySelector('.square-step-box') as HTMLElement | null;
              if (box) {
                box.style.borderColor = 'var(--accent-primary)';
                box.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)';
                box.style.color = 'var(--accent-primary)';
              }
              e.currentTarget.style.transform = 'translateY(-2px)';
            }}
            onMouseLeave={(e) => {
              const box = e.currentTarget.querySelector('.square-step-box') as HTMLElement | null;
              if (box) {
                box.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.4)' : 'rgba(0, 0, 0, 0.3)';
                box.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.03)' : 'rgba(0, 0, 0, 0.02)';
                box.style.color = 'var(--text-secondary)';
              }
              e.currentTarget.style.transform = 'translateY(0)';
            }}
          >
            <div
              className="square-step-box"
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '0.75rem',
                border: isDark ? '2px dashed rgba(255, 255, 255, 0.4)' : '2px dashed rgba(0, 0, 0, 0.3)',
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : 'rgba(0, 0, 0, 0.02)',
                color: 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.15s ease',
                boxSizing: 'border-box',
              }}
            >
              <FiPlus style={{ fontSize: '26px', strokeWidth: 2 }} />
            </div>
            <span
              style={{
                fontSize: '0.8125rem',
                fontWeight: 600,
                color: 'var(--text-primary)',
                letterSpacing: '-0.01em',
              }}
            >
              Add first step...
            </span>
          </button>
        </div>
      ) : (() => {
        const pinnedFormats = formats.filter((f) => Boolean(f.isPinned));
        const unpinnedFormats = formats.filter((f) => !f.isPinned);

        const openCardMenu = (e: React.MouseEvent<HTMLButtonElement>, format: WorkflowFormat) => {
          e.stopPropagation();
          setCardMenuGroupSubmenuId(null);
          setCardMenuGroupSubmenuPos(null);
          if (cardMenuFormatId === format.id) {
            setCardMenuFormatId(null);
            setCardMenuPos(null);
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          const menuWidth = 172;
          const estHeight = 250;
          const spaceBelow = window.innerHeight - rect.bottom - 12;
          const spaceAbove = rect.top - 12;
          const openUp = spaceBelow < estHeight && spaceAbove > spaceBelow;
          const left = Math.min(window.innerWidth - menuWidth - 12, Math.max(12, rect.right - menuWidth));
          setCardMenuPos(
            openUp
              ? {
                  left,
                  bottom: Math.max(12, window.innerHeight - rect.top + 6),
                  maxHeight: Math.max(140, spaceAbove),
                }
              : {
                  left,
                  top: Math.max(12, rect.bottom + 6),
                  maxHeight: Math.max(140, spaceBelow),
                }
          );
          setCardMenuFormatId(format.id);
        };

        const renderCardMenuPortal = (format: WorkflowFormat, isPinned: boolean) => {
          if (cardMenuFormatId !== format.id) return null;
          if (isMobileView) {
            return (
              <MobileWorkflowActionSheet
                format={format}
                workflowGroups={workflowGroups}
                isDark={isDark}
                isPinned={isPinned}
                inOpenGroup={false}
                isActiveCanvas={activeFormatId === format.id}
                onClose={() => {
                  setCardMenuFormatId(null);
                  setCardMenuPos(null);
                }}
                onTogglePin={(id) => handleTogglePinFormat(id)}
                onExport={(fmt) => setBundleModalState({ open: true, tab: 'export', targetFormat: fmt })}
                onDuplicate={(fmt) => handleDuplicateFormat(fmt)}
                onRename={(id, name) => handleRenameFormatDirect(id, name)}
                onMoveToGroup={(id, grpId) => handleMoveFormatToGroup(id, grpId)}
                onCreateGroup={(name) => handleCreateGroupNamed(name)}
                onDelete={(fmt) => handleDeleteFormat(fmt.id, fmt.name)}
              />
            );
          }
          if (!cardMenuPos) return null;
          return createPortal(
            <>
              <div
                data-workflow-card-menu="true"
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'fixed',
                  left: `${cardMenuPos.left}px`,
                  ...(cardMenuPos.top !== undefined ? { top: `${cardMenuPos.top}px` } : {}),
                  ...(cardMenuPos.bottom !== undefined ? { bottom: `${cardMenuPos.bottom}px` } : {}),
                  minWidth: '166px',
                  maxHeight: `${cardMenuPos.maxHeight}px`,
                  overflowY: 'auto',
                  padding: '4px',
                  borderRadius: '8px',
                  backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
                  border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
                  boxShadow: isDark
                    ? '0 10px 25px -5px rgba(0, 0, 0, 0.5)'
                    : '0 10px 25px -5px rgba(15, 23, 42, 0.14)',
                  zIndex: 9999,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                }}
              >
                <div
                  style={{
                    padding: '3px 9px 2px',
                    fontSize: '0.6875rem',
                    fontWeight: 600,
                    color: isDark ? '#8B949E' : '#64748B',
                  }}
                >
                  Workflow
                </div>
                <button
                  type="button"
                  className="ea-soft-menu-item"
                  onClick={(e) => {
                    setCardMenuFormatId(null);
                    handleTogglePinFormat(format.id, e);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    width: '100%',
                    padding: '6px 9px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  {isPinned ? <BsPinAngleFill size={12} /> : <BsPinAngle size={12} />}
                  <span>{isPinned ? 'Unpin' : 'Pin to Top'}</span>
                </button>

                <button
                  type="button"
                  className="ea-soft-menu-item"
                  onClick={() => {
                    setCardMenuFormatId(null);
                    setBundleModalState({ open: true, tab: 'export', targetFormat: format });
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    width: '100%',
                    padding: '6px 9px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <FiDownload size={12} />
                  <span>Export</span>
                </button>

                <button
                  type="button"
                  className="ea-soft-menu-item"
                  onClick={(e) => {
                    setCardMenuFormatId(null);
                    handleDuplicateFormat(format, e);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    width: '100%',
                    padding: '6px 9px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <FiCopy size={12} />
                  <span>Duplicate</span>
                </button>

                <button
                  type="button"
                  className="ea-soft-menu-item"
                  onClick={() => {
                    setCardMenuFormatId(null);
                    setInlineRenamingId(format.id);
                    setInlineRenamingName(format.name);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    width: '100%',
                    padding: '6px 9px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <FiEdit2 size={12} />
                  <span>Rename</span>
                </button>

                <button
                  type="button"
                  className="ea-soft-menu-item"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (cardMenuGroupSubmenuId === format.id) {
                      setCardMenuGroupSubmenuId(null);
                      setCardMenuGroupSubmenuPos(null);
                      return;
                    }
                    const rect = e.currentTarget.getBoundingClientRect();
                    const submenuWidth = 185;
                    const estSubHeight = Math.min(340, workflowGroups.length * 32 + (format.groupId ? 32 : 0) + 74);
                    const spaceRight = window.innerWidth - rect.right - 12;
                    const left =
                      spaceRight >= submenuWidth
                        ? rect.right + 6
                        : Math.max(12, rect.left - submenuWidth - 6);
                    const top = Math.max(
                      12,
                      Math.min(rect.top - 4, window.innerHeight - estSubHeight - 12)
                    );
                    setCardMenuGroupSubmenuPos({
                      left,
                      top,
                      maxHeight: Math.max(140, window.innerHeight - top - 12),
                    });
                    setCardMenuGroupSubmenuId(format.id);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    width: '100%',
                    padding: '6px 9px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor:
                      cardMenuGroupSubmenuId === format.id
                        ? (isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9')
                        : 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <FiFolder size={12} />
                    <span>Group</span>
                  </span>
                  <FiChevronRight size={13} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                </button>

                <div
                  style={{
                    height: '1px',
                    margin: '3px 4px',
                    backgroundColor: isDark ? 'var(--border-color)' : '#E2E8F0',
                  }}
                />

                <div
                  style={{
                    padding: '2px 9px',
                    fontSize: '0.6875rem',
                    fontWeight: 600,
                    color: isDark ? '#8B949E' : '#64748B',
                  }}
                >
                  Danger
                </div>

                <button
                  type="button"
                  className="ea-soft-menu-item ea-soft-menu-item--danger"
                  onClick={(e) => {
                    setCardMenuFormatId(null);
                    setCardMenuPos(null);
                    handleDeleteFormat(format.id, format.name, e);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    width: '100%',
                    padding: '6px 9px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: '#F87171',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <FiTrash2 size={12} />
                  <span>Delete</span>
                </button>
              </div>

              {cardMenuGroupSubmenuId === format.id && cardMenuGroupSubmenuPos && (
                <div
                  data-workflow-card-menu="true"
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: 'fixed',
                    left: `${cardMenuGroupSubmenuPos.left}px`,
                    top: `${cardMenuGroupSubmenuPos.top}px`,
                    minWidth: '175px',
                    maxWidth: '220px',
                    maxHeight: `${cardMenuGroupSubmenuPos.maxHeight}px`,
                    overflowY: 'auto',
                    padding: '4px',
                    borderRadius: '8px',
                    backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
                    border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
                    boxShadow: isDark
                      ? '0 10px 25px -5px rgba(0, 0, 0, 0.5)'
                      : '0 10px 25px -5px rgba(15, 23, 42, 0.14)',
                    zIndex: 10000,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                  }}
                >
                  <div
                    style={{
                      padding: '3px 9px 2px',
                      fontSize: '0.6875rem',
                      fontWeight: 600,
                      color: isDark ? '#8B949E' : '#64748B',
                    }}
                  >
                    Move to Group
                  </div>

                  {workflowGroups.map((group) => {
                    const isInGroup = format.groupId === group.id;
                    return (
                      <button
                        key={group.id}
                        type="button"
                        className="ea-soft-menu-item"
                        onClick={() => {
                          setCardMenuGroupSubmenuId(null);
                          setCardMenuGroupSubmenuPos(null);
                          setCardMenuFormatId(null);
                          setCardMenuPos(null);
                          handleMoveFormatToGroup(format.id, isInGroup ? undefined : group.id);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          width: '100%',
                          padding: '6px 9px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: isInGroup ? (isDark ? 'rgba(56, 139, 253, 0.12)' : 'rgba(37, 99, 235, 0.08)') : 'transparent',
                          color: isInGroup ? (isDark ? '#79C0FF' : '#2563EB') : 'var(--text-primary)',
                          fontSize: '0.75rem',
                          fontWeight: 500,
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <FiFolder size={12} style={{ flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{group.name}</span>
                        </span>
                        {isInGroup && <FiCheck size={12} style={{ flexShrink: 0 }} />}
                      </button>
                    );
                  })}

                  <div
                    style={{
                      height: '1px',
                      margin: '5px 4px',
                      backgroundColor: isDark ? 'var(--border-color)' : '#E2E8F0',
                    }}
                  />

                  <button
                    type="button"
                    className="ea-soft-menu-item"
                    onClick={() => {
                      setCardMenuGroupSubmenuId(null);
                      setCardMenuGroupSubmenuPos(null);
                      setCardMenuFormatId(null);
                      setCardMenuPos(null);
                      setGroupModalName('');
                      setIsGroupModalOpen(true);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      width: '100%',
                      padding: '6px 9px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: 'transparent',
                      color: isDark ? '#8B949E' : '#64748B',
                      fontSize: '0.75rem',
                      fontWeight: 500,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <FiFolderPlus size={12} />
                    <span>New Group...</span>
                  </button>

                  {format.groupId && (
                    <>
                      <div
                        style={{
                          height: '1px',
                          margin: '7px 4px',
                          backgroundColor: isDark ? 'var(--border-color)' : '#E2E8F0',
                        }}
                      />

                      <button
                        type="button"
                        className="ea-soft-menu-item ea-soft-menu-item--danger"
                        onClick={() => {
                          setCardMenuGroupSubmenuId(null);
                          setCardMenuGroupSubmenuPos(null);
                          setCardMenuFormatId(null);
                          setCardMenuPos(null);
                          handleMoveFormatToGroup(format.id, undefined);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          width: '100%',
                          padding: '6px 9px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: 'transparent',
                          color: isDark ? '#F87171' : '#DC2626',
                          fontSize: '0.75rem',
                          fontWeight: 500,
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <FiX size={12} />
                        <span>Remove from Group</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </>,
            document.body
          );
        };

        const renderFormatsCollection = (list: WorkflowFormat[]) => (
          <div
            className="ea-workflows-collection"
            style={{
              display: 'grid',
              gridTemplateColumns: isMobileView ? '1fr' : 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))',
              gap: isMobileView ? '0.625rem' : '0.75rem',
            }}
          >
            {list.map(renderFormatCard)}
          </div>
        );

        const renderFormatCard = (format: WorkflowFormat) => {
          const isPinned = Boolean(format.isPinned);
          const cardStatus = sessionStatuses[format.id];
          const isFormatRunning = Boolean(cardStatus?.isRunning);

          return (
            <div
              key={format.id}
              className="ea-workflows-card"
              onClick={() => handleOpenCanvas(format)}
              style={{
                backgroundColor: isDark ? 'var(--bg-secondary)' : '#FFFFFF',
                border: isFormatRunning
                  ? '1px solid rgba(16, 185, 129, 0.45)'
                  : isDark
                  ? '1px solid var(--border-color)'
                  : '1px solid #E2E8F0',
                borderRadius: isMobileView ? '10px' : '9px',
                padding: isMobileView ? '0.65rem 0.85rem' : '0.7rem 0.85rem',
                minHeight: isMobileView ? '76px' : '96px',
                display: 'flex',
                flexDirection: 'column',
                cursor: 'pointer',
                transition: 'border-color 0.15s ease, background-color 0.15s ease',
                position: 'relative',
                zIndex: cardMenuFormatId === format.id ? 60 : undefined,
                boxShadow: 'none',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = isDark ? '#484F58' : '#CBD5E1';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = isDark ? 'var(--border-color)' : '#E2E8F0';
              }}
            >
              {/* Card Top: Title & Actions */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', position: 'relative', zIndex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flex: 1, minWidth: 0 }}>
                  <span className="ea-mobile-only ea-workflows-card-icon" aria-hidden="true">
                    <GoWorkflow size={18} />
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    {inlineRenamingId === format.id ? (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                      >
                        <input
                          type="text"
                          autoFocus
                          value={inlineRenamingName}
                          onChange={(e) => setInlineRenamingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveInlineRename(format.id);
                            if (e.key === 'Escape') setInlineRenamingId(null);
                          }}
                          onBlur={() => handleSaveInlineRename(format.id)}
                          style={{
                            fontSize: '0.84375rem',
                            fontWeight: 500,
                            color: 'var(--text-primary)',
                            backgroundColor: isDark ? 'var(--bg-secondary)' : '#FFFFFF',
                            border: '1px solid #3B82F6',
                            borderRadius: '4px',
                            padding: '2px 6px',
                            width: '100%',
                            outline: 'none',
                          }}
                        />
                      </div>
                    ) : (
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setInlineRenamingId(format.id);
                          setInlineRenamingName(format.name);
                        }}
                      >
                        <h3
                          title={format.name}
                          style={{
                            fontSize: '0.84375rem',
                            fontWeight: 500,
                            color: 'var(--text-primary)',
                            margin: 0,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {format.name}
                        </h3>
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0, position: 'relative' }}>
                  {isFormatRunning && (
                    <span
                      style={{
                        fontSize: '0.625rem',
                        fontWeight: 600,
                        padding: '2px 7px',
                        borderRadius: '999px',
                        backgroundColor: 'rgba(16, 185, 129, 0.14)',
                        color: '#10B981',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#10B981' }} />
                      Running
                    </span>
                  )}
                  {/* Three-Dot Vertical Menu Button */}
                  <button
                    type="button"
                    className="ea-workflows-card-menu-btn"
                    onClick={(e) => openCardMenu(e, format)}
                    title="Workflow actions"
                    style={{
                      padding: '4px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: 'transparent',
                      border: 'none',
                      outline: 'none',
                      color: cardMenuFormatId === format.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                      cursor: 'pointer',
                      transition: 'color 0.15s ease',
                    }}
                  >
                    <FiMoreVertical size={15} />
                  </button>

                  {renderCardMenuPortal(format, isPinned)}
                </div>
              </div>

              {/* Centered Large Icon Watermark */}
              <div
                aria-hidden="true"
                className="ea-workflows-card-watermark"
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0.2rem 0 0.05rem',
                  pointerEvents: 'none',
                }}
              >
                <GoWorkflow
                  size={isMobileView ? 30 : 38}
                  style={{
                    color: isDark ? '#E6EDF3' : '#334155',
                    opacity: isDark ? 0.12 : 0.1,
                  }}
                />
              </div>
            </div>
          );
        };

        const validGroupIds = new Set(workflowGroups.map((g) => g.id));
        const unpinnedUngroupedFormats = unpinnedFormats.filter((f) => !f.groupId || !validGroupIds.has(f.groupId));
        const hasNamedSectionsAbove = pinnedFormats.length > 0 || workflowGroups.length > 0;

        const renderSectionHeader = (
          icon: React.ReactNode,
          title: string,
          count: number,
          extra?: React.ReactNode
        ) => (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
              marginBottom: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
              <span style={{ color: isDark ? '#8B949E' : '#64748B', display: 'inline-flex', alignItems: 'center' }}>
                {icon}
              </span>
              <h3
                style={{
                  margin: 0,
                  fontSize: '0.8125rem',
                  fontWeight: 600,
                  color: isDark ? '#E6EDF3' : '#0F172A',
                  letterSpacing: '-0.01em',
                }}
              >
                {title}
              </h3>
              <span
                style={{
                  fontSize: '0.6875rem',
                  fontWeight: 500,
                  padding: '1px 7px',
                  borderRadius: '999px',
                  backgroundColor: isDark ? 'var(--bg-surface)' : '#F1F5F9',
                  border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
                  color: isDark ? '#8B949E' : '#64748B',
                }}
              >
                {count}
              </span>
            </div>
            {extra}
          </div>
        );

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: isMobileView ? '1.15rem' : '2rem' }}>
            {isMobileView && (
              <div className="ea-workflows-action-row" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setBundleModalState({ open: true, tab: 'import', targetFormat: null })}
                  style={{
                    height: '34px',
                    padding: '0 12px',
                    borderRadius: '8px',
                    border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                    backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <FiUpload size={13} /> Import Project
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGroupModalName('');
                    setIsGroupModalOpen(true);
                  }}
                  style={{
                    height: '34px',
                    padding: '0 12px',
                    borderRadius: '8px',
                    border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                    backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <FiFolderPlus size={13} /> New Group
                </button>
              </div>
            )}
            {/* Pinned Group */}
            {pinnedFormats.length > 0 && (
              <div>
                {renderSectionHeader(<BsPinAngleFill size={13} />, 'Pinned', pinnedFormats.length)}
                {renderFormatsCollection(pinnedFormats)}
              </div>
            )}

            {/* User-Created Groups */}
            {workflowGroups.map((group) => {
              const groupFormats = unpinnedFormats.filter((f) => f.groupId === group.id);
              const isRenamingThisGroup = renamingGroupId === group.id;

              return (
                <div key={group.id}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.75rem',
                      marginBottom: '0.75rem',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                      <span style={{ color: isDark ? '#8B949E' : '#64748B', display: 'inline-flex', alignItems: 'center' }}>
                        <FiFolder size={14} />
                      </span>
                      {isRenamingThisGroup ? (
                        <input
                          type="text"
                          autoFocus
                          value={renamingGroupName}
                          onChange={(e) => setRenamingGroupName(e.target.value)}
                          onBlur={() => handleSaveGroupRename(group.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveGroupRename(group.id);
                            if (e.key === 'Escape') setRenamingGroupId(null);
                          }}
                          style={{
                            height: '26px',
                            padding: '0 8px',
                            borderRadius: '6px',
                            border: isDark ? '1px solid #388BFD' : '1px solid #2563EB',
                            backgroundColor: isDark ? 'var(--bg-main)' : '#FFFFFF',
                            color: isDark ? '#E6EDF3' : '#0F172A',
                            fontSize: '0.8125rem',
                            fontWeight: 600,
                            outline: 'none',
                          }}
                        />
                      ) : (
                        <h3
                          style={{
                            margin: 0,
                            fontSize: '0.8125rem',
                            fontWeight: 600,
                            color: isDark ? '#E6EDF3' : '#0F172A',
                            letterSpacing: '-0.01em',
                          }}
                        >
                          {group.name}
                        </h3>
                      )}
                      <span
                        style={{
                          fontSize: '0.6875rem',
                          fontWeight: 500,
                          padding: '1px 7px',
                          borderRadius: '999px',
                          backgroundColor: isDark ? 'var(--bg-surface)' : '#F1F5F9',
                          border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
                          color: isDark ? '#8B949E' : '#64748B',
                        }}
                      >
                        {groupFormats.length}
                      </span>
                    </div>

                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                      {groupFormats.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleOpenWorkflowGroup(groupFormats, group.id)}
                          title={`Open all ${groupFormats.length} workflow(s) in ${group.name}`}
                          style={{
                            height: '26px',
                            padding: '0 10px',
                            borderRadius: '6px',
                            border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
                            backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
                            color: isDark ? '#E6EDF3' : '#0F172A',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          Open Group
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingGroupId(group.id);
                          setRenamingGroupName(group.name);
                        }}
                        title="Rename Group"
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '6px',
                          border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
                          backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
                          color: isDark ? '#8B949E' : '#64748B',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <FiEdit2 size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteGroup(group.id)}
                        title="Delete Group (keeps workflows)"
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '6px',
                          border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
                          backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
                          color: isDark ? '#8B949E' : '#64748B',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <FiTrash2 size={12} />
                      </button>
                    </div>
                  </div>

                  {groupFormats.length > 0 ? (
                    renderFormatsCollection(groupFormats)
                  ) : (
                    <div
                      style={{
                        padding: '1rem',
                        borderRadius: '10px',
                        border: isDark ? '1px dashed var(--border-color)' : '1px dashed #CBD5E1',
                        backgroundColor: isDark ? 'rgba(22, 27, 34, 0.5)' : '#F8FAFC',
                        color: isDark ? '#8B949E' : '#64748B',
                        fontSize: '0.75rem',
                      }}
                    >
                      No workflows in this group yet. Open any card&apos;s <strong style={{ color: isDark ? '#E6EDF3' : '#0F172A' }}>⋮</strong> menu and choose <strong style={{ color: isDark ? '#E6EDF3' : '#0F172A' }}>Move to Group</strong>.
                    </div>
                  )}
                </div>
              );
            })}

            {/* Under Row: Remaining Unpinned / Ungrouped Workflows */}
            {unpinnedUngroupedFormats.length > 0 && (
              <div>
                {renderSectionHeader(
                  <FiLayers size={13} />,
                  hasNamedSectionsAbove ? 'Other Workflows' : 'All Workflows',
                  unpinnedUngroupedFormats.length
                )}
                {renderFormatsCollection(unpinnedUngroupedFormats)}
              </div>
            )}
          </div>
        );
      })()}

        </>
      )}
        </>
      )}

      {/* Leave While Processing Confirmation Modal */}
      {showLeaveConfirmModal && (
        <Modal
          isOpen={showLeaveConfirmModal}
          onClose={handleCancelLeave}
          title="Workflow In Progress"
          maxWidth="460px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', padding: '0.25rem 0' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.875rem' }}>
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '10px',
                  backgroundColor: isDark ? 'rgba(234, 179, 8, 0.15)' : 'rgba(245, 158, 11, 0.12)',
                  color: isDark ? '#FACC15' : '#D97706',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.35rem',
                  flexShrink: 0,
                  border: isDark ? '1px solid rgba(234, 179, 8, 0.3)' : '1px solid rgba(245, 158, 11, 0.25)',
                }}
              >
                <FiAlertTriangle />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <h4 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  Leave while processing?
                </h4>
                <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  The workflow is currently running and processing listing data. If you leave now, the ongoing process will be cancelled and incomplete results will not be saved.
                </p>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: '0.75rem',
                paddingTop: '0.75rem',
                borderTop: '1px solid var(--border-color)',
              }}
            >
              <Button
                variant="outline"
                size="sm"
                onClick={handleCancelLeave}
                style={{ fontWeight: 600 }}
              >
                Stay on Page
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={handleConfirmLeave}
                style={{
                  backgroundColor: '#DC2626',
                  borderColor: '#DC2626',
                  color: '#FFFFFF',
                  fontWeight: 600,
                }}
              >
                Leave & Cancel Process
              </Button>
            </div>
          </div>
        </Modal>
      )}

      <WorkflowCanvasListDrawer
        isOpen={isListDrawerOpen}
        onClose={() => setIsListDrawerOpen(false)}
        formats={formats}
        workflowGroups={workflowGroups}
        openedFormatIds={mountedSessionIds}
        visibleFormatId={visibleFormatId}
        isCanvasOpen={isCanvasOpen}
        sessionStatuses={sessionStatuses}
        isDark={isDark}
        onSelectCanvas={handleOpenCanvas}
        onCloseCanvasSession={handleCloseCanvasSession}
        onStopCanvas={handleStopCanvasFromDrawer}
        onCreateGroup={handleCreateGroupNamed}
        onRenameGroup={handleRenameGroupDirect}
        onDeleteGroup={handleDeleteGroup}
        onMoveFormatToGroup={handleMoveFormatToGroup}
        onOpenGroup={handleOpenWorkflowGroup}
        onOpenMobileActionSheet={(fmt, opts) =>
          setDrawerActionSheetState({ formatId: fmt.id, inOpenGroup: opts.inOpenGroup })
        }
      />

      {drawerActionSheetState && (() => {
        const drawerTargetFormat = formats.find((f) => f.id === drawerActionSheetState.formatId) || null;
        return (
          <MobileWorkflowActionSheet
            format={drawerTargetFormat}
            workflowGroups={workflowGroups}
            isDark={isDark}
            isPinned={Boolean(drawerTargetFormat?.isPinned)}
            inOpenGroup={drawerActionSheetState.inOpenGroup}
            isActiveCanvas={Boolean(drawerTargetFormat && visibleFormatId === drawerTargetFormat.id && isCanvasOpen)}
            onClose={() => setDrawerActionSheetState(null)}
            onCloseFromOpen={(id) => handleCloseCanvasSession(id)}
            onTogglePin={(id) => handleTogglePinFormat(id)}
            onExport={(fmt) => {
              setIsListDrawerOpen(false);
              setBundleModalState({ open: true, tab: 'export', targetFormat: fmt });
            }}
            onDuplicate={(fmt) => handleDuplicateFormat(fmt)}
            onRename={(id, name) => handleRenameFormatDirect(id, name)}
            onMoveToGroup={(id, grpId) => handleMoveFormatToGroup(id, grpId)}
            onCreateGroup={(name) => handleCreateGroupNamed(name)}
            onDelete={(fmt) => handleDeleteFormat(fmt.id, fmt.name)}
          />
        );
      })()}

      <WorkflowBundleModal
        isOpen={bundleModalState.open}
        initialTab={bundleModalState.tab}
        isDark={isDark}
        workflowName={
          bundleModalState.targetFormat?.name ||
          (isCanvasOpen ? editingFormat?.name : '') ||
          'Workflow'
        }
        workflowDescription={
          bundleModalState.targetFormat?.description || editingFormat?.description
        }
        workflowConfig={
          bundleModalState.targetFormat?.config ||
          editingFormat?.config ||
          formats[0]?.config
        }
        onClose={() => setBundleModalState((prev) => ({ ...prev, open: false, targetFormat: null }))}
        onApplyWorkflow={(importedName, importedCfg, mode, importedDesc) => {
          const targetEdit = bundleModalState.targetFormat || editingFormat;
          if (mode === 'replace' && targetEdit) {
            const isolated = ensureIsolatedWorkflowConfig(importedCfg, targetEdit.id);
            handleUpdateFormatConfig(targetEdit.id, isolated);
            return;
          }

          const rawBase = (importedName || 'Imported Workflow').trim();
          const existingNames = new Set(formats.map((f) => (f.name || '').trim().toLowerCase()));
          let uniqueName = rawBase;
          if (existingNames.has(uniqueName.toLowerCase())) {
            let suffix = 1;
            while (existingNames.has(`${rawBase}-${suffix}`.toLowerCase())) {
              suffix += 1;
            }
            uniqueName = `${rawBase}-${suffix}`;
          }

          const newId = `format-import-${Date.now()}`;
          const isolated = ensureIsolatedWorkflowConfig(importedCfg, newId);
          const newFormat: WorkflowFormat = {
            id: newId,
            name: uniqueName,
            description: importedDesc || 'Imported workflow bundle',
            updatedAt: new Date().toISOString(),
            config: isolated,
          };
          const updatedList = [...formats, newFormat];
          setFormats(updatedList);
          saveWorkflowFormatsList(updatedList, true);
          if (isCanvasOpen) {
            handleOpenCanvas(newFormat);
          }
        }}
      />

      {/* Create Workflow Group Modal */}
      {isGroupModalOpen && (
        <Modal
          isOpen={isGroupModalOpen}
          onClose={() => setIsGroupModalOpen(false)}
          title="Create Workflow Group"
          maxWidth="420px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label style={{ fontSize: '0.75rem', fontWeight: 500, color: '#8B949E', display: 'block', marginBottom: '0.375rem' }}>
                Group Title
              </label>
              <input
                type="text"
                autoFocus
                placeholder="e.g. Facebook Rentals, TikTok Pipelines..."
                value={groupModalName}
                onChange={(e) => setGroupModalName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateGroup();
                }}
                style={{
                  width: '100%',
                  height: '36px',
                  padding: '0 0.75rem',
                  backgroundColor: isDark ? 'var(--bg-secondary)' : '#FFFFFF',
                  color: isDark ? '#E6EDF3' : '#0F172A',
                  border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                  borderRadius: '6px',
                  outline: 'none',
                  fontSize: '0.8125rem',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', paddingTop: '0.5rem', borderTop: isDark ? '1px solid var(--bg-surface-hover)' : '1px solid #E2E8F0' }}>
              <button
                type="button"
                onClick={() => setIsGroupModalOpen(false)}
                style={{
                  height: '32px',
                  padding: '0 0.75rem',
                  borderRadius: '6px',
                  backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
                  border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                  color: isDark ? '#E6EDF3' : '#0F172A',
                  fontSize: '0.75rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateGroup}
                disabled={!groupModalName.trim()}
                style={{
                  height: '32px',
                  padding: '0 0.875rem',
                  borderRadius: '6px',
                  backgroundColor: isDark ? 'var(--bg-surface-hover)' : '#0F172A',
                  border: isDark ? '1px solid var(--border-color)' : '1px solid #0F172A',
                  color: '#F0F6FC',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: groupModalName.trim() ? 'pointer' : 'not-allowed',
                  opacity: groupModalName.trim() ? 1 : 0.5,
                }}
              >
                Create Group
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Delete Workflow Format Confirmation Modal */}
      {deleteFormatTarget && (
        <Modal
          isOpen={!!deleteFormatTarget}
          onClose={() => {
            setDeleteFormatConfirmChecked(false);
            setDeleteFormatTarget(null);
          }}
          onConfirm={deleteFormatConfirmChecked ? () => {
            setDeleteFormatConfirmChecked(false);
            confirmDeleteFormat();
          } : undefined}
          title={
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', color: '#F87171' }}>
              <div
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(239, 68, 68, 0.14)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <FiAlertTriangle size={15} />
              </div>
              <span style={{ fontSize: '0.9375rem', fontWeight: 600 }}>Delete Workflow Format</span>
            </div>
          }
          maxWidth="430px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <p style={{ margin: 0, fontSize: '0.8125rem', color: isDark ? '#C9D1D9' : '#475569', lineHeight: 1.55 }}>
              Are you sure you want to delete{' '}
              <strong style={{ color: isDark ? '#F0F6FC' : '#0F172A', fontWeight: 600 }}>
                &ldquo;{deleteFormatTarget.name}&rdquo;
              </strong>
              ?
            </p>
            <div
              className="ea-delete-modal-alert"
              style={{
                padding: '0.625rem 0.75rem',
                backgroundColor: 'rgba(239, 68, 68, 0.08)',
                border: '1px solid rgba(239, 68, 68, 0.22)',
                borderRadius: '6px',
                fontSize: '0.75rem',
                color: '#F87171',
                lineHeight: 1.5,
              }}
            >
              This action cannot be undone and will permanently remove this workflow format.
            </div>
            <ConfirmSafetyCheckbox
              checked={deleteFormatConfirmChecked}
              onChange={setDeleteFormatConfirmChecked}
              label="I understand and want to permanently delete this workflow format"
            />
            <div
              className="ea-delete-modal-actions"
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '0.5rem',
                paddingTop: '0.75rem',
                borderTop: isDark ? '1px solid var(--bg-surface-hover)' : '1px solid #E2E8F0',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setDeleteFormatConfirmChecked(false);
                  setDeleteFormatTarget(null);
                }}
                style={{
                  height: '32px',
                  padding: '0 0.75rem',
                  borderRadius: '6px',
                  backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
                  border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                  color: isDark ? '#E6EDF3' : '#0F172A',
                  fontSize: '0.75rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!deleteFormatConfirmChecked}
                onClick={() => {
                  if (!deleteFormatConfirmChecked) return;
                  setDeleteFormatConfirmChecked(false);
                  confirmDeleteFormat();
                }}
                style={{
                  height: '32px',
                  padding: '0 0.875rem',
                  borderRadius: '6px',
                  backgroundColor: '#DC2626',
                  border: '1px solid rgba(220, 38, 38, 0.85)',
                  color: '#FFFFFF',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  cursor: deleteFormatConfirmChecked ? 'pointer' : 'not-allowed',
                  opacity: deleteFormatConfirmChecked ? 1 : 0.45,
                  transition: 'opacity 0.15s ease',
                }}
              >
                <FiTrash2 size={13} />
                <span>Delete</span>
              </button>
            </div>
          </div>
        </Modal>
      )}

      <ConfirmActionModal
        isOpen={showDeleteAllFormatsModal}
        onClose={() => setShowDeleteAllFormatsModal(false)}
        onConfirm={confirmDeleteAllFormats}
        title="Delete All Workflow Formats"
        message={`Are you sure you want to remove all ${formats.length} workflow format(s)? This will delete all sample and custom workflows.`}
        confirmLabel="Confirm Delete All"
      />
    </div>
  );
};
