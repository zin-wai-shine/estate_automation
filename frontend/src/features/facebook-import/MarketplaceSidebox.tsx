import React, { useEffect, useState } from 'react';
import {
  FiAlertTriangle,
  FiArrowDown,
  FiArrowUp,
  FiCheckCircle,
  FiExternalLink,
  FiFlag,
  FiPlay,
  FiRefreshCw,
  FiSend,
  FiShield,
  FiTag,
  FiUser,
} from 'react-icons/fi';
import { PublishedPostUrlCard } from './PublishedPostUrlCard';
import { HiSparkles } from 'react-icons/hi2';
import { Select } from '../../components/ui/Select';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import type { FbManagedPage, GroupPostSourceOption, OtherConnectedFbAccount } from './GroupPostSidebox';
import { EditableDescriptionBox, resolveEndDescriptionOverride } from './EditableDescriptionBox';
import {
  fetchBrowserProfiles,
  type BrowserProfile,
} from '../browser-processing/browserAutomationService';
import { SyncedBrowserProfileControl } from '../browser-processing/SyncedBrowserProfileControl';
import {
  BROWSER_SYNC_CONFIG_EVENT,
  fetchGlobalBrowserSyncConfig,
  resolveEffectiveNodeProfile,
  useBrowserSyncDisabled,
  type GlobalBrowserSyncConfig,
} from '../../services/browserSyncService';
import {
  getActiveTextAIModelGroups,
  getActiveDefaultCopywriterModel,
  isRunwareTextModelId,
} from './aiModelUtils';
import {
  findCustomAIModelById,
  resolveExternalModelCredentials,
} from '../ai-models/aiModelStorage';

export interface MarketplaceExtractedFields {
  listingType: 'Rent' | 'For Sale';
  propertyType: 'Apartment' | 'House' | 'Townhouse';
  bedrooms: string;
  bathrooms: string;
  price: string;
  location: string;
  sqm: string;
}

/**
 * Extracts Facebook Marketplace property form fields from Thai/English/Burmese listing copy.
 */
export function extractMarketplaceFieldsFromText(
  text: string,
  fallbackCondo: string = ''
): MarketplaceExtractedFields {
  const raw = String(text || '');
  const lower = raw.toLowerCase();

  // 1. Rent vs For Sale
  const isSale =
    /\bfor\s+sale\b|ขายคอนโด|ขายบ้าน|ขายด่วน|price\s*:\s*[\d,.]+\s*(mb|million|ล้าน)/i.test(raw) &&
    !/\bfor\s+rent\b|ให้เช่า|เช่าคอนโด|\/month|ต่อเดือน/i.test(raw);
  const listingType: 'Rent' | 'For Sale' = isSale ? 'For Sale' : 'Rent';

  // 2. Property type (Apartment | House | Townhouse)
  let propertyType: 'Apartment' | 'House' | 'Townhouse' = 'Apartment';
  if (/townhouse|townhome|ทาวน์โฮม|ทาวน์เฮ้าส์/i.test(raw)) {
    propertyType = 'Townhouse';
  } else if (/\bhouse\b|villa|single house|บ้านเดี่ยว|วิลล่า/i.test(raw)) {
    propertyType = 'House';
  }

  // 3. Bedrooms
  let bedrooms = '1';
  const bedMatch = raw.match(/(\d+)\s*(?:bed(?:room)?s?|br\b|ห้องนอน)/i);
  if (bedMatch) {
    bedrooms = bedMatch[1];
  } else if (/\bstudio\b|สตูดิโอ/i.test(lower)) {
    bedrooms = '1';
  }

  // 4. Bathrooms
  let bathrooms = '1';
  const bathMatch = raw.match(/(\d+)\s*(?:bath(?:room)?s?|ba\b|ห้องน้ำ)/i);
  if (bathMatch) {
    bathrooms = bathMatch[1];
  }

  // 5. Price
  let price = '';
  const thbMatch =
    raw.match(/(?:฿|THB|ราคา|ค่าเช่า|rent|price)?\s*([\d,]{4,9})\s*(?:thb|baht|บาท|\/month|\/เดือน)/i) ||
    raw.match(/(?:฿|THB)\s*([\d,]{4,9})/i);
  if (thbMatch) {
    price = thbMatch[1].replace(/,/g, '');
  } else {
    const mbMatch = raw.match(/([\d.]+)\s*(?:mb|ล้าน)/i);
    if (mbMatch) {
      const n = Math.round(parseFloat(mbMatch[1]) * 1_000_000);
      if (!isNaN(n) && n > 0) price = String(n);
    }
  }

  // 6. Square meters (whole integer only, strip any decimal portion e.g. 30.12 -> 30)
  let sqm = '';
  const sqmMatch = raw.match(/(\d+)(?:\.\d+)?\s*(?:sq\.?\s*m\.?|sqm|ตร\.?\s*ม\.?|ตารางเมตร)/i);
  if (sqmMatch) {
    sqm = sqmMatch[1];
  }

  // 7. Location hint
  let location = fallbackCondo.trim();
  const btsMatch = raw.match(/\b((?:BTS|MRT|ARL)\s+[A-Za-z0-9\s-]{2,28})/i);
  if (!location && btsMatch) {
    location = btsMatch[1].trim();
  }
  if (!location) {
    location = 'Bangkok, Thailand';
  }

  return {
    listingType,
    propertyType,
    bedrooms,
    bathrooms,
    price,
    location,
    sqm,
  };
}

export function resolveMarketplaceAIProvider(model?: string, explicitProvider?: string): string {
  const m = String(model || '').trim();
  if (m) {
    const extMatch = findCustomAIModelById(m, true);
    if (extMatch) return extMatch.group.engine;
    if (isRunwareTextModelId(m)) return 'runware_ai';
    if (m.toLowerCase().startsWith('gpt-') || m.toLowerCase().startsWith('o1') || m.toLowerCase().startsWith('o3')) return 'openai';
    if (m.toLowerCase().startsWith('gemini-')) return 'google_ai';
  }
  if (explicitProvider) return explicitProvider;
  return getActiveDefaultCopywriterModel().provider || 'google_ai';
}

export function resolveMarketplaceFieldSourceText(
  box: any,
  joinedSources: GroupPostSourceOption[],
  allTextDataSources: GroupPostSourceOption[] = [],
  combinedDescriptionFallback: string = ''
): string {
  const chosenId = String(box?.marketplaceFieldDataSourceId || 'auto').trim();
  if (chosenId && chosenId !== 'auto') {
    const found =
      joinedSources.find((s) => s.id === chosenId) ||
      allTextDataSources.find((s) => s.id === chosenId);
    if (found?.text?.trim()) return found.text.trim();
  }
  if (combinedDescriptionFallback.trim()) return combinedDescriptionFallback.trim();
  const merged = [...joinedSources, ...allTextDataSources]
    .filter((s) => s.id !== 'get-images' && Boolean(s.text?.trim()))
    .filter((s, idx, arr) => arr.findIndex((x) => x.id === s.id) === idx)
    .map((s) => s.text.trim())
    .join('\n\n');
  return merged;
}

/**
 * Calls the assigned AI text model to extract structured Facebook Marketplace property fields from source copy.
 */
export async function extractMarketplaceFieldsWithAI(
  text: string,
  opts?: { model?: string; provider?: string; fallbackCondo?: string }
): Promise<MarketplaceExtractedFields & { aiUsed: boolean }> {
  const fallbackCondo = String(opts?.fallbackCondo || '').trim();
  const regexFallback = extractMarketplaceFieldsFromText(text, fallbackCondo);
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    return { ...regexFallback, aiUsed: false };
  }

  const def = getActiveDefaultCopywriterModel();
  const model = String(opts?.model || def.model || 'gemini-flash-lite-latest').trim();
  const rawProvider = resolveMarketplaceAIProvider(model, opts?.provider || def.provider);
  const creds = resolveExternalModelCredentials(model, rawProvider);
  const provider = creds.provider || rawProvider;

  const instructionPrompt = [
    'Extract Facebook Marketplace real estate property details from the listing text below.',
    'Return ONLY a raw JSON object (no markdown fences, no commentary) with these exact keys:',
    '{',
    '  "listingType": "Rent" or "For Sale",',
    '  "propertyType": "Apartment" or "House" or "Townhouse",',
    '  "bedrooms": "numeric count string e.g. 1 (use 1 for studio)",',
    '  "bathrooms": "numeric count string e.g. 1",',
    '  "sqm": "numeric square meters string e.g. 32, or empty string if unknown",',
    '  "price": "digits only THB amount e.g. 15000 (convert 15k -> 15000, 4.5MB / 4.5 ล้าน -> 4500000), or empty string if unknown",',
    '  "location": "condo/project name + district/city in Thailand e.g. Ideo Mobi Sukhumvit, Bangkok"',
    '}',
  ].join('\n');

  const payload = {
    provider,
    model,
    template_name: 'Marketplace Property Field Extractor',
    template_text: instructionPrompt,
    raw_content: cleanText,
    custom_prompt: instructionPrompt,
    ...(creds.apiKey ? { api_key: creds.apiKey } : {}),
    ...(creds.baseUrl ? { base_url: creds.baseUrl } : {}),
  };

  const endpoints =
    provider === 'openai' || provider === 'laozhang_ai' || provider === 'custom_openai'
      ? ['/api/facebook-import/generate-ai', 'http://localhost:8085/api/facebook-import/generate-ai']
      : [
          'http://localhost:9224/generate-ai',
          '/api/facebook-import/generate-ai',
          'http://localhost:8085/api/facebook-import/generate-ai',
        ];

  for (const ep of endpoints) {
    try {
      const resp = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json().catch(() => null);
      const rawOut = typeof data?.generated_content === 'string' ? data.generated_content.trim() : '';
      if (!resp.ok || !data?.success || !rawOut) continue;

      const jsonText = rawOut
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const firstBrace = jsonText.indexOf('{');
      const lastBrace = jsonText.lastIndexOf('}');
      const slice = firstBrace >= 0 && lastBrace > firstBrace ? jsonText.slice(firstBrace, lastBrace + 1) : jsonText;
      const parsed = JSON.parse(slice);

      const rawListing = String(parsed?.listingType || '').trim();
      const listingType: 'Rent' | 'For Sale' = /sale/i.test(rawListing)
        ? 'For Sale'
        : /rent/i.test(rawListing)
          ? 'Rent'
          : regexFallback.listingType;

      const rawProp = String(parsed?.propertyType || '').trim();
      const propertyType: 'Apartment' | 'House' | 'Townhouse' = /townhouse/i.test(rawProp)
        ? 'Townhouse'
        : /house|villa/i.test(rawProp)
          ? 'House'
          : /apartment|condo/i.test(rawProp)
            ? 'Apartment'
            : regexFallback.propertyType;

      const cleanDigits = (v: any, allowDecimal = false) => {
        const s = String(v ?? '').trim();
        if (!s) return '';
        const m = s.match(allowDecimal ? /\d+(?:\.\d+)?/ : /\d+/);
        return m ? m[0] : '';
      };

      const bedrooms = cleanDigits(parsed?.bedrooms) || regexFallback.bedrooms || '1';
      const bathrooms = cleanDigits(parsed?.bathrooms) || regexFallback.bathrooms || '1';
      const sqm = cleanDigits(parsed?.sqm, false) || regexFallback.sqm;
      const price = cleanDigits(String(parsed?.price ?? '').replace(/,/g, '')) || regexFallback.price;
      const rawLoc = String(parsed?.location || '').replace(/^["']|["']$/g, '').trim();
      const location = rawLoc || regexFallback.location || 'Bangkok, Thailand';

      return {
        listingType,
        propertyType,
        bedrooms,
        bathrooms,
        sqm,
        price,
        location,
        aiUsed: true,
      };
    } catch (_) {
      // Try next endpoint
    }
  }

  return { ...regexFallback, aiUsed: false };
}

export function resolveMarketplacePayload(
  box: any,
  joinedSources: GroupPostSourceOption[],
  fallbackCondo: string = ''
) {
  const validTextSources = joinedSources.filter(
    (s) => s.id !== 'get-images' && !s.isImageNode && (!Array.isArray(s.images) || s.images.length === 0 || Boolean((s.text || '').trim()))
  );

  const defaultDescIds = [...validTextSources]
    .sort((a, b) => {
      const aHash = /(hash|#)/i.test(String(a.title || '')) ? 1 : 0;
      const bHash = /(hash|#)/i.test(String(b.title || '')) ? 1 : 0;
      return aHash - bHash;
    })
    .map((s) => s.id);

  let selectedDescSourceIds: string[];
  if (Array.isArray(box.marketplaceDescSourceIds)) {
    selectedDescSourceIds = box.marketplaceDescSourceIds.filter((id: string) =>
      validTextSources.some((s) => s.id === id)
    );
  } else if (box.marketplaceDescSourceId === '__none__') {
    selectedDescSourceIds = [];
  } else if (box.marketplaceDescSourceId) {
    selectedDescSourceIds = [box.marketplaceDescSourceId];
  } else {
    selectedDescSourceIds = defaultDescIds;
  }

  const selectedImgSourceIds: string[] = Array.isArray(box.marketplaceImageSourceIds)
    ? box.marketplaceImageSourceIds
    : joinedSources.filter((s) => s.id === 'get-images' || s.isImageNode || (Array.isArray(s.images) && s.images.length > 0)).map((s) => s.id);

  const selectedDescParts: string[] = [];
  selectedDescSourceIds.forEach((sid) => {
    const t = joinedSources.find((s) => s.id === sid)?.text?.trim();
    if (t) selectedDescParts.push(t);
  });
  const baseDescriptionText = selectedDescParts.join('\n\n');
  const {
    effectiveDescription: combinedDescription,
    isEdited: isDescriptionEdited,
  } = resolveEndDescriptionOverride(box, baseDescriptionText);

  const orderedImageEntries: Array<{ url: string; sourceTitle: string }> = [];
  selectedImgSourceIds.forEach((sid) => {
    const src = joinedSources.find((s) => s.id === sid);
    if (src && Array.isArray(src.images)) {
      src.images.forEach((img) => {
        if (img) orderedImageEntries.push({ url: img, sourceTitle: src.title });
      });
    }
  });
  const orderedImages = Array.from(new Set(orderedImageEntries.map((e) => e.url))).slice(0, 50);

  const autoExtracted = extractMarketplaceFieldsFromText(combinedDescription, fallbackCondo);
  const useAutoExtract = box.marketplaceAutoExtract !== false;

  const listingType: 'Rent' | 'For Sale' =
    box.marketplaceListingType === 'For Sale' || box.marketplaceListingType === 'Rent'
      ? box.marketplaceListingType
      : autoExtracted.listingType;

  const propertyType: 'Apartment' | 'House' | 'Townhouse' =
    box.marketplacePropertyType === 'House' ||
    box.marketplacePropertyType === 'Townhouse' ||
    box.marketplacePropertyType === 'Apartment'
      ? box.marketplacePropertyType
      : autoExtracted.propertyType;

  const bedrooms = String(box.marketplaceBedrooms || (useAutoExtract ? autoExtracted.bedrooms : '') || '1').trim();
  const bathrooms = String(box.marketplaceBathrooms || (useAutoExtract ? autoExtracted.bathrooms : '') || '1').trim();
  const price = String(box.marketplacePrice || (useAutoExtract ? autoExtracted.price : '') || '').trim();
  const location = String(box.marketplaceLocation || (useAutoExtract ? autoExtracted.location : '') || 'Bangkok, Thailand').trim();
  const rawSqm = String(box.marketplaceSqm || (useAutoExtract ? autoExtracted.sqm : '') || '').trim();
  const sqmMatch = rawSqm.match(/\d+/);
  const sqm = rawSqm ? (sqmMatch ? sqmMatch[0] : rawSqm.split('.')[0].trim()) : '';

  return {
    selectedDescSourceIds,
    selectedImgSourceIds,
    combinedDescription,
    baseDescriptionText,
    isDescriptionEdited,
    orderedImageEntries,
    orderedImages,
    listingType,
    propertyType,
    bedrooms,
    bathrooms,
    price,
    location,
    sqm,
  };
}

interface MarketplaceSharedProps {
  box: any;
  isDark: boolean;
  joinedSources: GroupPostSourceOption[];
  allTextDataSources?: GroupPostSourceOption[];
  otherConnectedFbAccounts?: OtherConnectedFbAccount[];
  fallbackCondo?: string;
  onUpdateBox: (patch: Record<string, any>) => void;
  onToggleEnabled?: () => void;
  onRunMarketplace?: (autoFill?: boolean) => void;
}

export const MarketplaceSettingsSidebox: React.FC<MarketplaceSharedProps> = ({
  box,
  isDark,
  joinedSources,
  allTextDataSources = [],
  fallbackCondo = '',
  onUpdateBox,
  onToggleEnabled,
  onRunMarketplace,
}) => {
  const [profilesList, setProfilesList] = useState<BrowserProfile[]>([]);
  const [isRefreshingProfiles, setIsRefreshingProfiles] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{ ok: boolean; msg: string } | null>(
    box.marketplaceSyncMessage
      ? { ok: true, msg: String(box.marketplaceSyncMessage) }
      : null
  );
  const [isAiFilling, setIsAiFilling] = useState(false);
  const [aiFillMsg, setAiFillMsg] = useState('');
  const [isLoadingPages, setIsLoadingPages] = useState(false);
  const [identityMsg, setIdentityMsg] = useState('');
  const [isManualPageOpen, setIsManualPageOpen] = useState(false);
  const [manualPageName, setManualPageName] = useState('');
  const [manualPageIdOrUrl, setManualPageIdOrUrl] = useState('');

  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  const isEnabled = box.enabled !== false;
  const isAutoRun = box.autoRun !== false && box.marketplaceAutoRunOnWorkflow !== false;
  const targetUrl = String(box.marketplaceUrl || 'https://www.facebook.com/marketplace');
  const isGroupUrl = /facebook\.com\/groups\//i.test(targetUrl);
  const postAsType: 'account' | 'page' = box.marketplacePostAsType === 'page' ? 'page' : 'account';
  const selectedPageId = String(box.marketplacePageId || '');
  const selectedPageName = String(box.marketplacePageName || '');
  const managedPages: FbManagedPage[] = Array.isArray(box.marketplacePages) ? box.marketplacePages : [];
  const autoNext = box.marketplaceAutoNext !== false;
  const autoPublish = Boolean(box.marketplaceAutoPublish);
  const autoExtract = box.marketplaceAutoExtract !== false;
  const resolvedPreview = resolveMarketplacePayload(box, joinedSources, fallbackCondo);

  const activeAiModelGroups = getActiveTextAIModelGroups();
  const defaultCopyModel = getActiveDefaultCopywriterModel();
  const selectedAiModel = String(box.marketplaceAiModel || defaultCopyModel.model || 'gemini-flash-lite-latest');
  const selectedAiProvider = resolveMarketplaceAIProvider(selectedAiModel, box.marketplaceAiProvider);
  const selectedFieldDataSourceId = String(box.marketplaceFieldDataSourceId || 'auto');

  const mergedDataSourceCandidates: GroupPostSourceOption[] = [
    ...joinedSources.filter((s) => s.id !== 'get-images'),
    ...allTextDataSources.filter((s) => s.id !== 'get-images' && !joinedSources.some((j) => j.id === s.id)),
  ];

  const dataSourceOptions = [
    { value: 'auto', label: 'Auto (Connected Description Sources)' },
    ...mergedDataSourceCandidates.map((s) => {
      const len = String(s.text || '').trim().length;
      return {
        value: s.id,
        label: len > 0 ? `${s.title} (${len} chars)` : `${s.title} (Run needed for text)`,
      };
    }),
  ];

  const handleAiFillInputs = async () => {
    const sourceText = resolveMarketplaceFieldSourceText(
      box,
      joinedSources,
      allTextDataSources,
      resolvedPreview.combinedDescription
    );
    if (!sourceText.trim()) {
      setAiFillMsg('Selected source has no text yet — run the workflow or pick another source.');
      return;
    }
    setIsAiFilling(true);
    setAiFillMsg(`Extracting fields using ${selectedAiModel}...`);
    try {
      const extracted = await extractMarketplaceFieldsWithAI(sourceText, {
        model: selectedAiModel,
        provider: selectedAiProvider,
        fallbackCondo,
      });
      onUpdateBox({
        marketplaceListingType: extracted.listingType,
        marketplacePropertyType: extracted.propertyType,
        marketplaceBedrooms: extracted.bedrooms,
        marketplaceBathrooms: extracted.bathrooms,
        marketplaceSqm: extracted.sqm,
        marketplacePrice: extracted.price,
        marketplaceLocation: extracted.location,
        marketplaceAiModel: selectedAiModel,
        marketplaceAiProvider: selectedAiProvider,
      });
      setAiFillMsg(
        extracted.aiUsed
          ? `✨ AI filled all listing inputs via ${selectedAiModel} ✓`
          : 'Extracted fields via fallback parser (AI returned empty) ✓'
      );
    } catch (err: any) {
      setAiFillMsg(err?.message || 'AI extraction failed.');
    } finally {
      setIsAiFilling(false);
    }
  };

  const textSources = joinedSources.filter(
    (s) => s.id !== 'get-images' && !s.isImageNode && (!Array.isArray(s.images) || s.images.length === 0 || Boolean((s.text || '').trim()))
  );
  const imageSources = joinedSources.filter(
    (s) => s.id === 'get-images' || s.isImageNode || (Array.isArray(s.images) && s.images.length > 0)
  );
  const { selectedDescSourceIds, selectedImgSourceIds } = resolveMarketplacePayload(box, joinedSources, fallbackCondo);

  const [globalSyncConfig, setGlobalSyncConfig] = useState<GlobalBrowserSyncConfig>({
    defaultProfileKey: '',
    defaultProfileName: '',
    activeFbProfileKey: '',
    syncedProfiles: [],
  });

  const loadProfiles = async () => {
    setIsRefreshingProfiles(true);
    try {
      const { config: syncCfg, profiles: list } = await fetchGlobalBrowserSyncConfig();
      setGlobalSyncConfig(syncCfg);
      if (Array.isArray(list) && list.length > 0) {
        setProfilesList(list);
      }
    } catch (_) {
    } finally {
      setIsRefreshingProfiles(false);
    }
  };

  useEffect(() => {
    loadProfiles();
    const onSyncChanged = (e: Event) => {
      const detail = (e as CustomEvent<GlobalBrowserSyncConfig>).detail;
      if (detail) setGlobalSyncConfig(detail);
    };
    window.addEventListener(BROWSER_SYNC_CONFIG_EVENT, onSyncChanged);
    return () => window.removeEventListener(BROWSER_SYNC_CONFIG_EVENT, onSyncChanged);
  }, [box.id]);

  const resolvedProfile = resolveEffectiveNodeProfile({
    sourceMode: box.marketplaceProfileSource,
    existingProfileKey: box.marketplaceExistingProfileKey,
    existingProfileName: box.marketplaceExistingProfileName,
    currentProfileKey: box.marketplaceProfileKey,
    currentProfileName: box.marketplaceProfileName,
    defaultProfileKey: globalSyncConfig.defaultProfileKey,
    defaultProfileName: globalSyncConfig.defaultProfileName,
    profilesList,
    syncedProfiles: globalSyncConfig.syncedProfiles,
    fallbackProfileKey: 'Profile 14',
  });
  const activeProfileKey = resolvedProfile.profileKey;
  const activeProfileName = resolvedProfile.profileName;

  const handleFetchManagedPages = async (silent = false) => {
    if (isLoadingPages) return;
    if (!bridge?.marketplaceGetPages) {
      if (!silent) setIdentityMsg('Restart Desktop app to load Page discovery bridge.');
      return;
    }
    setIsLoadingPages(true);
    if (!silent) setIdentityMsg('Checking managed Facebook Pages with permission...');
    try {
      const res = await bridge.marketplaceGetPages({
        boxId: box.id,
        profileKey: activeProfileKey,
        profileName: activeProfileName,
      });
      if (res?.ok) {
        const fetched: FbManagedPage[] = Array.isArray(res.pages) ? res.pages : [];
        const patch: Record<string, any> = {
          marketplacePages: fetched,
        };
        if (res.accountName) patch.marketplaceFbAccountName = String(res.accountName);
        if (fetched.length > 0 && !selectedPageName && !selectedPageId && postAsType === 'page') {
          patch.marketplacePageId = fetched[0].id || '';
          patch.marketplacePageName = fetched[0].name;
          patch.marketplacePageUrl = fetched[0].url || '';
        }
        onUpdateBox(patch);
        if (!silent) {
          setIdentityMsg(
            fetched.length > 0
              ? `Loaded ${fetched.length} managed Page${fetched.length === 1 ? '' : 's'}.`
              : 'No managed Pages detected automatically — you can add a Page manually below.'
          );
        }
      } else if (!silent) {
        setIdentityMsg(res?.error || 'Could not load Pages — click Sync Session first.');
      }
    } catch (e: any) {
      if (!silent) setIdentityMsg(e?.message || 'Failed to load Pages');
    } finally {
      setIsLoadingPages(false);
    }
  };

  const handleSelectPostAsType = async (nextType: 'account' | 'page') => {
    onUpdateBox({ marketplacePostAsType: nextType });
    setIdentityMsg('');
    try {
      if (bridge?.marketplaceSwitchIdentity) {
        await bridge.marketplaceSwitchIdentity({
          boxId: box.id,
          profileKey: activeProfileKey,
          postAsType: nextType,
          pageId: nextType === 'page' ? selectedPageId : '',
          pageName: nextType === 'page' ? selectedPageName : '',
        });
      }
    } catch (_) {}
    if (nextType === 'page' && managedPages.length === 0) {
      handleFetchManagedPages();
    }
  };

  const handleSelectManagedPage = async (pageKey: string) => {
    const found = managedPages.find((p) => (p.id || p.name) === pageKey);
    if (!found) return;
    onUpdateBox({
      marketplacePostAsType: 'page',
      marketplacePageId: found.id || '',
      marketplacePageName: found.name,
      marketplacePageUrl: found.url || '',
    });
    setIdentityMsg(`Posting identity set to Page: ${found.name}`);
    try {
      if (bridge?.marketplaceSwitchIdentity) {
        await bridge.marketplaceSwitchIdentity({
          boxId: box.id,
          profileKey: activeProfileKey,
          postAsType: 'page',
          pageId: found.id || '',
          pageName: found.name,
        });
      }
    } catch (_) {}
  };

  const handleAddManualPage = async () => {
    const rawName = manualPageName.trim();
    const rawIdOrUrl = manualPageIdOrUrl.trim();
    if (!rawName && !rawIdOrUrl) return;
    let extractedId = '';
    let pageUrl = '';
    if (/^\d{6,22}$/.test(rawIdOrUrl)) {
      extractedId = rawIdOrUrl;
      pageUrl = `https://www.facebook.com/profile.php?id=${extractedId}`;
    } else if (rawIdOrUrl) {
      pageUrl = rawIdOrUrl.startsWith('http') ? rawIdOrUrl : `https://www.facebook.com/${rawIdOrUrl.replace(/^\/+/, '')}`;
      const m = pageUrl.match(/[?&]id=(\d{6,22})|\/(\d{6,22})(?:\/|$|\?)/);
      if (m) extractedId = m[1] || m[2] || '';
    }
    const newPage: FbManagedPage = {
      id: extractedId || rawName,
      name: rawName || `Page ${extractedId}`,
      url: pageUrl,
      source: 'manual',
    };
    const nextPages = [...managedPages.filter((p) => (p.id || p.name) !== (newPage.id || newPage.name)), newPage];
    onUpdateBox({
      marketplacePages: nextPages,
      marketplacePostAsType: 'page',
      marketplacePageId: newPage.id,
      marketplacePageName: newPage.name,
      marketplacePageUrl: newPage.url || '',
    });
    setManualPageName('');
    setManualPageIdOrUrl('');
    setIsManualPageOpen(false);
    setIdentityMsg(`Added & assigned Page: ${newPage.name}`);
    try {
      if (bridge?.marketplaceSwitchIdentity && /^\d{6,22}$/.test(newPage.id)) {
        await bridge.marketplaceSwitchIdentity({
          boxId: box.id,
          profileKey: activeProfileKey,
          postAsType: 'page',
          pageId: newPage.id,
          pageName: newPage.name,
        });
      }
    } catch (_) {}
  };

  const checkSyncedFbAuth = async (profKey: string, profName: string) => {
    if (!bridge?.marketplaceGetStatus) return;
    try {
      const res = await bridge.marketplaceGetStatus(box.id, profKey);
      if (res?.connected) {
        onUpdateBox({
          marketplaceFbConnected: true,
          marketplaceFbUserId: String(res.cUser || ''),
          marketplaceFbAccountName: profName,
        });
      }
    } catch (_) {}
  };

  useEffect(() => {
    if (activeProfileKey) {
      checkSyncedFbAuth(activeProfileKey, activeProfileName);
    }
  }, [box.id, activeProfileKey]);

  const handleSyncBrowserSession = async () => {
    if (!bridge?.insiteFbOpenLogin && !bridge?.marketplaceOpenLogin) {
      setSyncStatus({
        ok: false,
        msg: bridge?.isElectron
          ? 'Please restart Electron Desktop app to load In-App Facebook bridge'
          : 'Electron Desktop required',
      });
      return;
    }
    setIsSyncing(true);
    setSyncStatus({ ok: true, msg: 'Opening native In-App Facebook sign-in...' });
    try {
      const res = bridge.insiteFbOpenLogin
        ? await bridge.insiteFbOpenLogin({ profileKey: activeProfileKey, profileName: activeProfileName })
        : await bridge.marketplaceOpenLogin(box.id);
      if (res?.connected) {
        const fbUserId = String(res.cUser || '');
        const msg = `Signed in natively (${activeProfileName}${fbUserId ? ` · FB #${fbUserId}` : ''}) ✓`;
        setSyncStatus({ ok: true, msg });
        onUpdateBox({
          marketplaceProfileKey: activeProfileKey,
          marketplaceProfileName: activeProfileName,
          marketplaceSyncMessage: msg,
          marketplaceFbAccountName: activeProfileName,
          marketplaceFbConnected: true,
          ...(fbUserId ? { marketplaceFbUserId: fbUserId } : {}),
        });
        await checkSyncedFbAuth(activeProfileKey, activeProfileName);
      } else if (res?.closed) {
        setSyncStatus({ ok: false, msg: 'Sign-in window closed before completing Facebook login.' });
      } else {
        setSyncStatus({ ok: false, msg: res?.error || 'Could not complete Facebook login in-app.' });
      }
    } catch (err: any) {
      setSyncStatus({ ok: false, msg: err?.message || 'In-App Facebook login error' });
    } finally {
      setIsSyncing(false);
    }
  };

  const toggleDescSource = (srcId: string) => {
    const exists = selectedDescSourceIds.includes(srcId);
    const next = exists ? selectedDescSourceIds.filter((x) => x !== srcId) : [...selectedDescSourceIds, srcId];
    onUpdateBox({
      marketplaceDescSourceIds: next,
      marketplaceDescSourceId: next.length === 0 ? '__none__' : next[0],
    });
  };

  const toggleImageSource = (srcId: string) => {
    const exists = selectedImgSourceIds.includes(srcId);
    const next = exists ? selectedImgSourceIds.filter((x) => x !== srcId) : [...selectedImgSourceIds, srcId];
    onUpdateBox({ marketplaceImageSourceIds: next });
  };

  const moveImageSource = (idx: number, dir: -1 | 1) => {
    const next = [...selectedImgSourceIds];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= next.length) return;
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    onUpdateBox({ marketplaceImageSourceIds: next });
  };

  const borderCol = isDark ? 'rgba(255,255,255,0.1)' : '#CBD5E1';
  const cardBg = isDark ? '#1D1F22' : '#F8FAFC';
  const textPrimary = isDark ? '#F0F6FC' : '#0F172A';
  const textMuted = isDark ? '#8B949E' : '#64748B';
  const inputStyle: React.CSSProperties = {
    width: '100%',
    height: '36px',
    padding: '0 0.7rem',
    borderRadius: '8px',
    border: `1px solid ${borderCol}`,
    backgroundColor: isDark ? '#141619' : '#FFFFFF',
    color: textPrimary,
    fontSize: '0.78125rem',
    boxSizing: 'border-box',
    outline: 'none',
  };

  return (
    <div
      className="ea-mps-settings-shell"
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        backgroundColor: isDark ? '#25282B' : '#FFFFFF',
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      {/* Header matching Group Post Settings */}
      <div
        className="ea-mps-settings-header"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          padding: '0 1.125rem',
          height: '62px',
          minHeight: '62px',
          maxHeight: '62px',
          boxSizing: 'border-box',
          borderBottom: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #E2E8F0',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: '28px',
            height: '28px',
            borderRadius: '7px',
            backgroundColor: isDark ? 'rgba(24,119,242,0.15)' : 'rgba(24,119,242,0.1)',
            color: '#1877F2',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <FiTag size={15} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.84375rem', fontWeight: 700, color: textPrimary }}>
            Marketplace Settings
          </div>
          <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: textMuted }}>
            Configure Facebook Marketplace property automation
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div
        className="ea-mps-settings-body"
        style={{
          flex: 1,
          overflowY: 'auto',
          overflowX: 'hidden',
          padding: '1rem 1.125rem 2rem 1.125rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
          boxSizing: 'border-box',
        }}
      >
        {/* Node Status & Auto-Run Card */}
        <div className="ea-mps-card ea-mps-status-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {/* Node Status Toggle */}
        <div className="ea-mps-status-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', paddingBottom: '12px', borderBottom: `1px solid ${borderCol}` }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: textPrimary }}>Node Status</div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: textMuted, marginTop: '2px' }}>
              {isEnabled ? 'Active in workflow' : 'Bypassed during workflow run'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: isEnabled ? '#10B981' : textMuted }}>
              {isEnabled ? 'Active' : 'Disabled'}
            </span>
            <ToggleSwitch checked={isEnabled} onChange={() => onToggleEnabled?.()} activeColor="#10B981" size="md" />
          </div>
        </div>

        {/* Auto-Run Toggle */}
        <div className="ea-mps-autorun-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', paddingBottom: '12px', borderBottom: `1px solid ${borderCol}` }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: textPrimary }}>
              <span className="ea-desktop-only">Auto-Run on Workflow</span>
              <span className="ea-mobile-only">Auto-Run</span>
            </div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: textMuted, marginTop: '2px', lineHeight: 1.35 }}>
              {isAutoRun ? 'Opens & fills Marketplace automatically on run' : 'Manual mode — click Open & Fill button when ready'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: isAutoRun ? '#10B981' : textMuted, whiteSpace: 'nowrap' }}>
              {isAutoRun ? 'Auto-Run' : 'Manual'}
            </span>
            <ToggleSwitch
              checked={isAutoRun}
              onChange={(checked) => onUpdateBox({ autoRun: checked, marketplaceAutoRunOnWorkflow: checked })}
              activeColor="#10B981"
              size="md"
            />
          </div>
        </div>
        </div>

      {/* Browser Profile (Settings Existing Synced vs Current Process) */}
      <div className="ea-mps-card ea-mps-profile-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
        <SyncedBrowserProfileControl
          title="Browser Profile"
          disabledOnCloud={Boolean(globalSyncConfig.browserSyncDisabled)}
          sourceMode={box.marketplaceProfileSource}
          existingProfileKey={box.marketplaceExistingProfileKey}
          existingProfileName={box.marketplaceExistingProfileName}
          currentProfileKey={box.marketplaceProfileKey}
          currentProfileName={box.marketplaceProfileName}
          defaultProfileKey={globalSyncConfig.defaultProfileKey}
          defaultProfileName={globalSyncConfig.defaultProfileName}
          profilesList={profilesList}
          syncedProfiles={globalSyncConfig.syncedProfiles}
          isDark={isDark}
          isSyncing={isSyncing}
          isRefreshing={isRefreshingProfiles}
          syncFeedback={syncStatus}
          onChangeSourceMode={(mode) => {
            onUpdateBox({ marketplaceProfileSource: mode });
          }}
          onSelectExistingProfile={(val, name) => {
            onUpdateBox({
              marketplaceProfileSource: 'existing',
              marketplaceExistingProfileKey: val,
              marketplaceExistingProfileName: name,
            });
            const effectiveKey = val === '__default__' ? (globalSyncConfig.defaultProfileKey || activeProfileKey) : val;
            checkSyncedFbAuth(effectiveKey, name || effectiveKey);
          }}
          onSelectCurrentProfile={(val, name) => {
            onUpdateBox({
              marketplaceProfileSource: 'current',
              marketplaceProfileKey: val,
              marketplaceProfileName: name,
            });
            checkSyncedFbAuth(val, name);
          }}
          onRefreshProfiles={loadProfiles}
          onSyncCurrentProfile={handleSyncBrowserSession}
          onOpenProfile={() => onRunMarketplace?.(false)}
          openButtonLabel="Open Browser"
          syncButtonLabel="Sync Session"
        />
      </div>

      {/* Marketplace / Buy & Sell Group URL */}
      <div className="ea-mps-card ea-mps-url-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <label style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted }}>
            Marketplace / Group URL
          </label>
          {isGroupUrl && (
            <span
              style={{
                fontSize: '0.625rem',
                fontWeight: 600,
                padding: '1px 6px',
                borderRadius: '4px',
                backgroundColor: isDark ? 'rgba(59,130,246,0.16)' : '#DBEAFE',
                color: isDark ? '#93C5FD' : '#1D4ED8',
              }}
            >
              Buy &amp; Sell Group Flow
            </span>
          )}
        </div>
        <input
          type="text"
          value={targetUrl}
          onChange={(e) => onUpdateBox({ marketplaceUrl: e.target.value })}
          placeholder="https://www.facebook.com/marketplace or .../groups/..."
          style={inputStyle}
        />
        <span className="ea-mobile-hide-hint" style={{ fontSize: '0.65rem', color: textMuted }}>
          {isGroupUrl
            ? 'Runs Group Buy & Sell flow: Sell Something -> Property for sale or rent -> fills photos and fields step by step.'
            : 'Opens this URL (Marketplace, /marketplace/create/rental, or a Buy & Sell Group URL) and runs the step-by-step listing flow.'}
        </span>

        {/* Group Buy & Sell Identity Selector: Post as Direct Account or Managed Facebook Page */}
        {isGroupUrl && (
          <div
            style={{
              marginTop: '0.35rem',
              paddingTop: '0.7rem',
              borderTop: `1px solid ${borderCol}`,
              display: 'flex',
              flexDirection: 'column',
              gap: '0.6rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 600, color: textMuted }}>
                Post As Identity
              </span>
              <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: '#60A5FA' }}>
                {postAsType === 'page'
                  ? (selectedPageName ? `Page · ${selectedPageName}` : 'Select a Page')
                  : `Direct · ${activeProfileName}`}
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '4px',
                padding: '3px',
                borderRadius: '8px',
                backgroundColor: isDark ? '#141619' : '#E2E8F0',
                border: `1px solid ${borderCol}`,
              }}
            >
              <button
                type="button"
                onClick={() => handleSelectPostAsType('account')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.35rem',
                  height: '30px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: postAsType === 'account'
                    ? (isDark ? 'var(--accent-primary)' : '#FFFFFF')
                    : 'transparent',
                  color: postAsType === 'account'
                    ? (isDark ? '#FFFFFF' : 'var(--accent-primary)')
                    : textMuted,
                  fontSize: '0.71875rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: postAsType === 'account' ? '0 1px 3px rgba(0,0,0,0.2)' : 'none',
                  transition: 'all 0.15s ease',
                }}
              >
                <FiUser size={11} />
                <span>Direct Account</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectPostAsType('page')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.35rem',
                  height: '30px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: postAsType === 'page'
                    ? (isDark ? 'var(--accent-primary)' : '#FFFFFF')
                    : 'transparent',
                  color: postAsType === 'page'
                    ? (isDark ? '#FFFFFF' : 'var(--accent-primary)')
                    : textMuted,
                  fontSize: '0.71875rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: postAsType === 'page' ? '0 1px 3px rgba(0,0,0,0.2)' : 'none',
                  transition: 'all 0.15s ease',
                }}
              >
                <FiFlag size={11} />
                <span>Select Page {managedPages.length > 0 ? `(${managedPages.length})` : ''}</span>
              </button>
            </div>

            {postAsType === 'page' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Select
                      options={managedPages.map((p) => ({
                        value: p.id || p.name,
                        label: p.id && p.id !== p.name ? `${p.name} (${p.id})` : p.name,
                      }))}
                      value={selectedPageId || selectedPageName}
                      onChange={handleSelectManagedPage}
                      placeholder={isLoadingPages ? 'Loading Pages...' : managedPages.length === 0 ? 'Click refresh or add Page' : 'Choose managed Page...'}
                      height="34px"
                      isSearchable={managedPages.length > 5}
                      isDisabled={isLoadingPages}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleFetchManagedPages(false)}
                    disabled={isLoadingPages}
                    title="Fetch Facebook Pages this account can manage"
                    style={{
                      height: '34px',
                      width: '34px',
                      borderRadius: '7px',
                      border: `1px solid ${borderCol}`,
                      backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#FFFFFF',
                      color: textMuted,
                      cursor: isLoadingPages ? 'wait' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      opacity: isLoadingPages ? 0.6 : 1,
                    }}
                  >
                    <FiRefreshCw size={13} className={isLoadingPages ? 'animate-spin' : ''} />
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <button
                    type="button"
                    onClick={() => setIsManualPageOpen((v) => !v)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      padding: '2px 0',
                      fontSize: '0.6875rem',
                      fontWeight: 600,
                      color: '#60A5FA',
                      cursor: 'pointer',
                    }}
                  >
                    {isManualPageOpen ? 'Hide Manual Page Input' : '+ Add Page Manually (Name / ID)'}
                  </button>
                </div>

                {isManualPageOpen && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', padding: '0.6rem', borderRadius: '8px', backgroundColor: isDark ? '#141619' : '#F8FAFC', border: `1px solid ${borderCol}` }}>
                    <input
                      type="text"
                      value={manualPageName}
                      onChange={(e) => setManualPageName(e.target.value)}
                      placeholder="Page Name (exact match on Facebook)"
                      style={{
                        height: '32px',
                        padding: '0 0.6rem',
                        borderRadius: '6px',
                        border: `1px solid ${borderCol}`,
                        backgroundColor: isDark ? '#1B1E22' : '#FFFFFF',
                        color: textPrimary,
                        fontSize: '0.75rem',
                        outline: 'none',
                      }}
                    />
                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                      <input
                        type="text"
                        value={manualPageIdOrUrl}
                        onChange={(e) => setManualPageIdOrUrl(e.target.value)}
                        placeholder="Optional Page ID or URL"
                        style={{
                          flex: 1,
                          height: '32px',
                          padding: '0 0.6rem',
                          borderRadius: '6px',
                          border: `1px solid ${borderCol}`,
                          backgroundColor: isDark ? '#1B1E22' : '#FFFFFF',
                          color: textPrimary,
                          fontSize: '0.75rem',
                          outline: 'none',
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleAddManualPage}
                        style={{
                          height: '32px',
                          padding: '0 0.75rem',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: 'var(--accent-primary)',
                          color: '#FFFFFF',
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Use Page
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {identityMsg && <div style={{ fontSize: '0.6875rem', color: '#60A5FA' }}>{identityMsg}</div>}
          </div>
        )}
      </div>

      {/* Marketplace Listing Form Configuration */}
      <div className="ea-mps-card ea-mps-fields-card" style={{ padding: '0.75rem', borderRadius: '10px', border: `1px solid ${borderCol}`, backgroundColor: cardBg, display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: textPrimary }}>Home Listing Fields</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '0.6875rem', color: textMuted }}>AI Auto-Fill</span>
            <ToggleSwitch checked={autoExtract} onChange={(val) => onUpdateBox({ marketplaceAutoExtract: val })} activeColor="#1877F2" size="sm" />
          </div>
        </div>

        {/* AI Model + Data Source assignment for auto-filling fields */}
        <div
          className="ea-mps-ai-card"
          style={{
            padding: '0.55rem 0.65rem',
            borderRadius: '8px',
            border: `1px solid ${isDark ? 'rgba(59,130,246,0.28)' : '#BFDBFE'}`,
            backgroundColor: isDark ? 'rgba(59,130,246,0.08)' : '#EFF6FF',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
          }}
        >
          <div className="ea-mps-ai-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '0.45rem' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 }}>
              <label style={{ fontSize: '0.65rem', fontWeight: 600, color: textMuted }}>AI Model</label>
              <Select
                options={activeAiModelGroups}
                value={selectedAiModel}
                onChange={(val) =>
                  onUpdateBox({
                    marketplaceAiModel: val,
                    marketplaceAiProvider: resolveMarketplaceAIProvider(val),
                  })
                }
                height="32px"
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 }}>
              <label style={{ fontSize: '0.65rem', fontWeight: 600, color: textMuted }}>
                <span className="ea-desktop-only">Data Source (Get From)</span>
                <span className="ea-mobile-only">Data Source</span>
              </label>
              <Select
                options={dataSourceOptions}
                value={selectedFieldDataSourceId}
                onChange={(val) => onUpdateBox({ marketplaceFieldDataSourceId: val })}
                height="32px"
              />
            </div>
          </div>

          <button
            type="button"
            className="ea-mps-ai-btn"
            disabled={isAiFilling}
            onClick={handleAiFillInputs}
            style={{
              height: '32px',
              padding: '0 10px',
              borderRadius: '7px',
              border: 'none',
              backgroundColor: isAiFilling ? '#64748B' : '#2563EB',
              color: '#FFFFFF',
              fontSize: '0.72rem',
              fontWeight: 600,
              cursor: isAiFilling ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <HiSparkles size={13} />
            <span>{isAiFilling ? 'Extracting...' : 'Fill Listing Inputs with AI'}</span>
          </button>

          {aiFillMsg && (
            <div style={{ fontSize: '0.66rem', fontWeight: 500, color: aiFillMsg.includes('✓') ? '#38BDF8' : '#F59E0B' }}>
              {aiFillMsg}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '4px' }}>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: textPrimary }}>
              <span className="ea-desktop-only">Auto-Click Next</span>
              <span className="ea-mobile-only">Auto Next</span>
            </div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.65rem', color: textMuted }}>Advance from details to Publish step after filling</div>
          </div>
          <ToggleSwitch checked={autoNext} onChange={(val) => onUpdateBox({ marketplaceAutoNext: val })} activeColor="#10B981" size="sm" />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: textPrimary }}>
              <span className="ea-desktop-only">Auto-Publish Listing</span>
              <span className="ea-mobile-only">Auto-Publish</span>
            </div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.65rem', color: textMuted }}>Click Publish automatically after Next (off = review first)</div>
          </div>
          <ToggleSwitch checked={autoPublish} onChange={(val) => onUpdateBox({ marketplaceAutoPublish: val })} activeColor="#10B981" size="sm" />
        </div>

        {/* Meta Account Safety & Step Pacing */}
        <div
          className="ea-mps-safe-card"
          style={{
            marginTop: '4px',
            padding: '0.55rem 0.65rem',
            borderRadius: '8px',
            border: `1px solid ${box.marketplaceSafeMode !== false ? 'rgba(16,185,129,0.28)' : borderCol}`,
            backgroundColor: box.marketplaceSafeMode !== false ? 'rgba(16,185,129,0.07)' : 'transparent',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.45rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
              <FiShield size={13} color={box.marketplaceSafeMode !== false ? '#10B981' : textMuted} />
              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 600, color: textPrimary }}>
                  <span className="ea-desktop-only">Safe Step Mode (Meta Protection)</span>
                  <span className="ea-mobile-only">Safe Mode</span>
                </div>
                <div className="ea-mobile-hide-hint" style={{ fontSize: '0.625rem', color: textMuted }}>Human delays, photo upload wait &amp; stops on Meta errors</div>
              </div>
            </div>
            <ToggleSwitch
              checked={box.marketplaceSafeMode !== false}
              onChange={(val) => onUpdateBox({ marketplaceSafeMode: val })}
              activeColor="#10B981"
              size="sm"
            />
          </div>

          {box.marketplaceSafeMode !== false && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span className="ea-mobile-hide-hint" style={{ fontSize: '0.675rem', color: textMuted }}>Step Pacing</span>
              <div className="ea-mps-safe-seg" style={{ display: 'flex', gap: '4px' }}>
                {[
                  { id: 'safe', label: 'Safe Normal' },
                  { id: 'slow', label: 'Extra Careful' },
                ].map((opt) => {
                  const active = (box.marketplaceSafetyPace || 'safe') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`ea-seg-btn${active ? ' is-active' : ''}`}
                      onClick={() => onUpdateBox({ marketplaceSafetyPace: opt.id })}
                      style={{
                        padding: '3px 8px',
                        borderRadius: '6px',
                        fontSize: '0.66rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        border: active ? '1px solid #10B981' : `1px solid ${borderCol}`,
                        backgroundColor: active ? 'rgba(16,185,129,0.16)' : cardBg,
                        color: active ? '#10B981' : textMuted,
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Description Source Multi-Select */}
      <div className="ea-mps-card ea-mps-source-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <label style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted }}>Description Source</label>
          <span style={{ fontSize: '0.6875rem', color: textMuted }}>{selectedDescSourceIds.length} selected</span>
        </div>
        <div className="ea-mps-source-pills" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
          <button
            type="button"
            className={selectedDescSourceIds.length === 0 ? 'is-active' : undefined}
            onClick={() => onUpdateBox({ marketplaceDescSourceIds: [], marketplaceDescSourceId: '__none__' })}
            style={{
              padding: '5px 10px',
              borderRadius: '7px',
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: 'pointer',
              border: selectedDescSourceIds.length === 0 ? '1px solid #3B82F6' : `1px solid ${borderCol}`,
              backgroundColor: selectedDescSourceIds.length === 0 ? (isDark ? '#2A2D32' : '#EFF6FF') : cardBg,
              color: selectedDescSourceIds.length === 0 ? (isDark ? '#ECEEF0' : '#2563EB') : textMuted,
            }}
          >
            None
          </button>
          {textSources.map((src, i) => {
            const active = selectedDescSourceIds.includes(src.id);
            return (
              <button
                key={src.id}
                type="button"
                className={active ? 'is-active' : undefined}
                onClick={() => toggleDescSource(src.id)}
                style={{
                  padding: '5px 10px',
                  borderRadius: '7px',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: active ? '1px solid #3B82F6' : `1px solid ${borderCol}`,
                  backgroundColor: active ? (isDark ? '#2A2D32' : '#EFF6FF') : cardBg,
                  color: active ? (isDark ? '#ECEEF0' : '#2563EB') : textMuted,
                }}
              >
                #{i + 1} {src.title}
              </button>
            );
          })}
        </div>
      </div>

      {/* Images Attached Source + Ordering */}
      <div className="ea-mps-card ea-mps-source-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <label style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted }}>Images Attached Source</label>
          <span style={{ fontSize: '0.6875rem', color: textMuted }}>{selectedImgSourceIds.length} selected</span>
        </div>
        <div className="ea-mps-source-pills" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
          <button
            type="button"
            className={selectedImgSourceIds.length === 0 ? 'is-active' : undefined}
            onClick={() => onUpdateBox({ marketplaceImageSourceIds: [] })}
            style={{
              padding: '5px 10px',
              borderRadius: '7px',
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: 'pointer',
              border: selectedImgSourceIds.length === 0 ? '1px solid #3B82F6' : `1px solid ${borderCol}`,
              backgroundColor: selectedImgSourceIds.length === 0 ? (isDark ? '#2A2D32' : '#EFF6FF') : cardBg,
              color: selectedImgSourceIds.length === 0 ? (isDark ? '#ECEEF0' : '#2563EB') : textMuted,
            }}
          >
            None
          </button>
          {imageSources.map((src, i) => {
            const active = selectedImgSourceIds.includes(src.id);
            return (
              <button
                key={src.id}
                type="button"
                className={active ? 'is-active' : undefined}
                onClick={() => toggleImageSource(src.id)}
                style={{
                  padding: '5px 10px',
                  borderRadius: '7px',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: active ? '1px solid #3B82F6' : `1px solid ${borderCol}`,
                  backgroundColor: active ? (isDark ? '#2A2D32' : '#EFF6FF') : cardBg,
                  color: active ? (isDark ? '#ECEEF0' : '#2563EB') : textMuted,
                }}
              >
                #{i + 1} {src.title}
              </button>
            );
          })}
        </div>
        {selectedImgSourceIds.length > 1 && (
          <div className="ea-mps-order-list" style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px' }}>
            {selectedImgSourceIds.map((sid, idx) => {
              const src = joinedSources.find((s) => s.id === sid);
              if (!src) return null;
              return (
                <div
                  key={sid}
                  className="ea-mps-order-row"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '5px 8px',
                    borderRadius: '7px',
                    border: `1px solid ${borderCol}`,
                    backgroundColor: cardBg,
                    fontSize: '0.75rem',
                    color: textPrimary,
                  }}
                >
                  <span>#{idx + 1} {src.title}</span>
                  <div className="ea-mps-order-arrows" style={{ display: 'flex', gap: '4px' }}>
                    <button type="button" onClick={() => moveImageSource(idx, -1)} style={{ padding: '3px', borderRadius: '4px', border: `1px solid ${borderCol}`, background: 'transparent', color: textMuted, cursor: 'pointer' }}>
                      <FiArrowUp size={11} />
                    </button>
                    <button type="button" onClick={() => moveImageSource(idx, 1)} style={{ padding: '3px', borderRadius: '4px', border: `1px solid ${borderCol}`, background: 'transparent', color: textMuted, cursor: 'pointer' }}>
                      <FiArrowDown size={11} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </div>

      {/* Mobile-Only Floating Blur Footer for Marketplace Settings */}
      {!globalSyncConfig.browserSyncDisabled && (
        <div className="ea-mobile-only ea-mps-mobile-footer">
          <button
            type="button"
            className="ea-mps-footer-secondary"
            disabled={isSyncing}
            onClick={handleSyncBrowserSession}
          >
            <FiRefreshCw size={15} className={isSyncing ? 'animate-spin' : ''} />
            <span>{isSyncing ? 'Syncing...' : 'Sync Session'}</span>
          </button>
          <button
            type="button"
            className="ea-mps-footer-primary"
            onClick={() => onRunMarketplace?.(false)}
          >
            <FiExternalLink size={15} />
            <span>Open Browser</span>
          </button>
        </div>
      )}
    </div>
  );
};

export const MarketplacePayloadPanel: React.FC<MarketplaceSharedProps> = ({
  box,
  isDark,
  joinedSources,
  fallbackCondo = '',
  onUpdateBox,
  onRunMarketplace,
}) => {
  const {
    combinedDescription,
    baseDescriptionText,
    isDescriptionEdited,
    orderedImageEntries,
    listingType,
    propertyType,
    bedrooms,
    bathrooms,
    price,
    location,
    sqm,
  } = resolveMarketplacePayload(box, joinedSources, fallbackCondo);

  const isExtAutoRun = box.autoRun !== false && box.marketplaceAutoRunOnWorkflow !== false;
  const isCloudSyncDisabled = useBrowserSyncDisabled();
  const borderCol = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(60, 60, 67, 0.09)';
  const rowDivider = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(60, 60, 67, 0.08)';
  const cardBg = isDark ? '#252528' : '#FFFFFF';
  const pillBg = isDark ? 'rgba(120, 120, 128, 0.2)' : 'rgba(120, 120, 128, 0.1)';
  const pillBorder = isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.12)';
  const textPrimary = isDark ? '#F5F5F7' : '#1C1C1E';
  const textMuted = isDark ? 'rgba(235, 235, 245, 0.6)' : 'rgba(60, 60, 67, 0.68)';

  return (
    <div className="ea-mp-payload-shell" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      {/* Joined Inputs */}
      <div
        className="ea-mp-card ea-mp-joined-card"
        style={{
          padding: '12px 14px',
          borderRadius: '14px',
          backgroundColor: cardBg,
          border: `1px solid ${borderCol}`,
        }}
      >
        <div style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted, marginBottom: '0.55rem', letterSpacing: '-0.01em' }}>
          Joined Inputs ({joinedSources.length})
        </div>
        {joinedSources.length === 0 ? (
          <div style={{ fontSize: '0.75rem', color: textMuted, opacity: 0.8 }}>
            Connect Content / AI Format and Image nodes to this FB Marketplace box.
          </div>
        ) : (
          <div className="ea-mp-joined-pills" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {joinedSources.map((s) => (
              <span
                key={s.id}
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 500,
                  padding: '4px 11px',
                  borderRadius: '9999px',
                  backgroundColor: pillBg,
                  color: textPrimary,
                  border: pillBorder,
                }}
              >
                {s.title}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Listing Details Preview (Apple Inset Grouped Card) */}
      <div
        className="ea-mp-card ea-mp-details-card"
        style={{
          padding: '12px 14px',
          borderRadius: '14px',
          backgroundColor: cardBg,
          border: `1px solid ${borderCol}`,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            paddingBottom: '9px',
            marginBottom: '4px',
            borderBottom: `1px solid ${rowDivider}`,
          }}
        >
          <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: textPrimary, letterSpacing: '-0.01em' }}>
            <span className="ea-desktop-only">Listing Details Preview</span>
            <span className="ea-mobile-only">Listing Details</span>
          </span>
          <span
            style={{
              fontSize: '0.6875rem',
              fontWeight: 600,
              padding: '2px 9px',
              borderRadius: '9999px',
              backgroundColor: isCloudSyncDisabled
                ? pillBg
                : (box.marketplaceProfileKey || box.marketplaceFbConnected)
                  ? (isDark ? 'rgba(10, 132, 255, 0.16)' : 'rgba(0, 122, 255, 0.1)')
                  : 'rgba(255, 214, 10, 0.14)',
              color: isCloudSyncDisabled
                ? textMuted
                : (box.marketplaceProfileKey || box.marketplaceFbConnected)
                  ? (isDark ? '#5AC8FA' : '#007AFF')
                  : (isDark ? '#FFD60A' : '#B25000'),
            }}
          >
            {isCloudSyncDisabled
              ? 'Disabled on Cloud VPS'
              : /facebook\.com\/groups\//i.test(String(box.marketplaceUrl || '')) && box.marketplacePostAsType === 'page' && box.marketplacePageName
                ? `Page · ${box.marketplacePageName}`
                : box.marketplaceProfileName
                  ? `Chrome · ${box.marketplaceProfileName}`
                  : box.marketplaceProfileKey
                    ? `Chrome · ${box.marketplaceProfileKey}`
                    : box.marketplaceFbConnected
                      ? `FB · ${box.marketplaceFbAccountName || box.marketplaceFbUserId || 'Connected'}`
                      : 'Select & Sync Profile'}
          </span>
        </div>
        {[
          { label: 'Home for sale or rent', value: listingType },
          { label: 'Property / Rental type', value: propertyType },
          { label: 'Bedrooms', value: bedrooms || '1' },
          { label: 'Bathrooms', value: bathrooms || '1' },
          { label: 'Square meters', value: sqm ? `${sqm} m²` : '—' },
          {
            label: 'Price',
            value: price
              ? `${/^\d+$/.test(price) ? Number(price).toLocaleString() : price} THB`
              : '—',
          },
          { label: 'Location', value: location || '—' },
        ].map((row, idx, arr) => (
          <div
            key={row.label}
            style={{
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'space-between',
              gap: '1rem',
              padding: '7px 0',
              borderBottom: idx < arr.length - 1 ? `1px solid ${rowDivider}` : 'none',
            }}
          >
            <span style={{ fontSize: '0.75rem', color: textMuted, flexShrink: 0 }}>{row.label}</span>
            <span
              style={{
                fontSize: '0.78125rem',
                fontWeight: 500,
                color: row.value === '—' ? textMuted : textPrimary,
                textAlign: 'right',
                wordBreak: 'break-word',
              }}
            >
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {/* Description Preview / Edit */}
      <EditableDescriptionBox
        boxId={box.id}
        baseDescription={baseDescriptionText}
        effectiveDescription={combinedDescription}
        isEdited={isDescriptionEdited}
        isDark={isDark}
        label="Property Description"
        emptyPlaceholder="No description yet — run workflow or connect text source."
        minHeight={120}
        maxHeight={180}
        onUpdateBox={onUpdateBox}
      />

      {/* Photos Grid Card */}
      <div
        className="ea-mp-card ea-mp-photos-card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.55rem',
          padding: '12px 14px',
          borderRadius: '14px',
          backgroundColor: cardBg,
          border: `1px solid ${borderCol}`,
        }}
      >
        <div style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted }}>
          Photos ({Math.min(orderedImageEntries.length, 50)} / 50 max)
        </div>
        {orderedImageEntries.length > 0 ? (
          <div className="ea-mp-photos-scroll" style={{ maxHeight: '240px', overflowY: 'auto' }}>
            <div className="ea-mp-photos-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}>
              {orderedImageEntries.slice(0, 50).map((entry, idx) => (
                <div
                  key={`${entry.url}-${idx}`}
                  className="ea-mp-photo-tile"
                  style={{
                    position: 'relative',
                    aspectRatio: '1 / 1',
                    borderRadius: '10px',
                    overflow: 'hidden',
                    border: `0.5px solid ${borderCol}`,
                    backgroundColor: isDark ? '#1C1C1E' : '#E5E5EA',
                  }}
                >
                  <img src={entry.url} alt={`#${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                  <span
                    className="ea-mp-photo-idx"
                    style={{
                      position: 'absolute',
                      left: '5px',
                      bottom: '5px',
                      fontSize: '0.625rem',
                      fontWeight: 600,
                      padding: '1px 6px',
                      borderRadius: '9999px',
                      backgroundColor: 'rgba(0, 0, 0, 0.68)',
                      backdropFilter: 'blur(6px)',
                      color: '#FFF',
                    }}
                  >
                    #{idx + 1}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div
            style={{
              padding: '12px',
              borderRadius: '10px',
              backgroundColor: isDark ? 'rgba(118, 118, 128, 0.1)' : '#F5F5F7',
              fontSize: '0.75rem',
              color: textMuted,
              textAlign: 'center',
            }}
          >
            No images attached yet.
          </div>
        )}
      </div>

      {/* Auto-Run Compact Switch Bar */}
      <div
        className="ea-mp-card ea-mp-autorun-card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 10px 8px 14px',
          borderRadius: '9999px',
          backgroundColor: isExtAutoRun
            ? (isDark ? 'rgba(48, 209, 88, 0.12)' : 'rgba(52, 199, 89, 0.1)')
            : pillBg,
          border: isExtAutoRun ? '0.5px solid rgba(48, 209, 88, 0.28)' : pillBorder,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
          <span
            style={{
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              backgroundColor: isExtAutoRun ? (isDark ? '#30D158' : '#1F9D45') : textMuted,
            }}
          />
          <span className="ea-desktop-only" style={{ fontSize: '0.75rem', fontWeight: 600, color: isExtAutoRun ? (isDark ? '#30D158' : '#1F9D45') : textMuted }}>
            {isExtAutoRun ? 'Auto-Run: Active (Auto-opens & fills on workflow run)' : 'Auto-Run: Off (Manual click)'}
          </span>
          <span className="ea-mobile-only" style={{ fontSize: '0.8125rem', fontWeight: 600, color: isExtAutoRun ? '#10B981' : '#F5F5F7' }}>
            {isExtAutoRun ? 'Auto-Run: Active' : 'Auto-Run: Manual'}
          </span>
        </div>
        <ToggleSwitch
          checked={isExtAutoRun}
          onChange={(checked) => onUpdateBox({ autoRun: checked, marketplaceAutoRunOnWorkflow: checked })}
          activeColor="#30D158"
          size="sm"
        />
      </div>

      {box.marketplaceLastStatus && (() => {
        const isErr = /could not|error|failed|stopped|blocked|checkpoint|warning/i.test(String(box.marketplaceLastStatus));
        return (
          <div style={{ fontSize: '0.75rem', fontWeight: 600, color: isErr ? (isDark ? '#FF6961' : '#D70015') : (isDark ? '#30D158' : '#1F9D45'), display: 'flex', alignItems: 'center', gap: '6px' }}>
            {isErr ? <FiAlertTriangle size={13} /> : <FiCheckCircle size={13} />}
            <span>{box.marketplaceLastStatus}</span>
          </div>
        );
      })()}

      <PublishedPostUrlCard
        url={String(box.publishedPostUrl || '')}
        history={Array.isArray(box.publishedPostUrls) ? box.publishedPostUrls : []}
        title="Published Listing URL"
        isDark={isDark}
      />

      {/* Action Buttons (Desktop inline; mobile uses pinned footer) */}
      {isCloudSyncDisabled ? (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: '14px',
            backgroundColor: cardBg,
            border: `1px solid ${borderCol}`,
            fontSize: '0.75rem',
            color: textMuted,
            lineHeight: 1.45,
          }}
        >
          Browser sync and remote browser automation are disabled on Cloud VPS. Use your local Mac desktop app to Open &amp; Fill Marketplace.
        </div>
      ) : (
        <div className="ea-desktop-only" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="ea-mp-secondary-btn"
            onClick={() => onRunMarketplace?.(false)}
            style={{
              height: '38px',
              padding: '0 15px',
              borderRadius: '9999px',
              border: pillBorder,
              backgroundColor: pillBg,
              color: textPrimary,
              fontSize: '0.78125rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <FiExternalLink size={13} />
            <span>Open Marketplace URL</span>
          </button>

          <button
            type="button"
            className="ea-mp-primary-btn"
            onClick={() => onRunMarketplace?.(true)}
            style={{
              flex: 1,
              height: '38px',
              padding: '0 18px',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: isDark ? '#0A84FF' : '#007AFF',
              color: '#FFFFFF',
              fontSize: '0.8125rem',
              fontWeight: 600,
              boxShadow: '0 1px 4px rgba(10, 132, 255, 0.28)',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <FiPlay size={13} />
            <span>Open &amp; Fill Marketplace</span>
          </button>
        </div>
      )}
    </div>
  );
};
