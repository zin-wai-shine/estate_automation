import React, { useEffect, useRef, useState } from 'react';
import {
  FiCheckCircle,
  FiHash,
  FiImage,
  FiRefreshCw,
  FiSave,
} from 'react-icons/fi';
import { LuBuilding2 } from 'react-icons/lu';
import { HiSparkles } from 'react-icons/hi2';
import { Select } from '../../components/ui/Select';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import type { GroupPostSourceOption } from './GroupPostSidebox';
import {
  getActiveTextAIModelGroups,
  getActiveDefaultCopywriterModel,
} from './aiModelUtils';
import {
  extractPortalPropertyWithAI,
  createPortalProperty,
  extractPortalRawPropertyWithAI,
  createPortalRawProperty,
  resolveAIProviderForPortal,
} from '../portal-properties/portalPropertyService';

export function buildPropertySourceSignature(text: string, model: string): string {
  const clean = String(text || '').trim();
  if (!clean) return '';
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = (hash * 31 + clean.charCodeAt(i)) | 0;
  }
  return `${String(model || '').trim()}::${clean.length}::${hash}`;
}

export function resolvePropertyListPayload(
  box: any,
  joinedSources: GroupPostSourceOption[]
) {
  const chosenTextIds: string[] = Array.isArray(box?.propertyListTextSourceIds)
    ? box.propertyListTextSourceIds
    : [];
  const chosenImgIds: string[] = Array.isArray(box?.propertyListImageSourceIds)
    ? box.propertyListImageSourceIds
    : [];

  // Strictly only show & use nodes directly connected via wire into this receiver box
  const availableText = (joinedSources || [])
    .filter((s) => !s.isImageNode && s.id !== 'get-images')
    .filter((s, idx, arr) => arr.findIndex((x) => x.id === s.id) === idx);

  const selectedTexts =
    chosenTextIds.length > 0
      ? availableText.filter((s) => chosenTextIds.includes(s.id))
      : availableText;

  const combinedText = selectedTexts
    .map((s) => (s.text || '').trim())
    .filter(Boolean)
    .join('\n\n');

  const availableImgSources = (joinedSources || [])
    .filter(
      (s) => s.id === 'get-images' || s.isImageNode || (Array.isArray(s.images) && s.images.length > 0)
    )
    .filter((s, idx, arr) => arr.findIndex((x) => x.id === s.id) === idx);
  const selectedImgSources =
    chosenImgIds.length > 0
      ? availableImgSources.filter((s) => chosenImgIds.includes(s.id))
      : availableImgSources;

  const images: string[] = [];
  const seen = new Set<string>();
  for (const src of selectedImgSources) {
    for (const im of src.images || []) {
      const s = String(im || '').trim();
      if (s && !seen.has(s)) {
        seen.add(s);
        images.push(s);
      }
    }
  }

  return {
    availableText,
    availableImgSources,
    combinedText,
    images,
  };
}

interface PropertyListSideboxProps {
  box: any;
  isDark: boolean;
  joinedSources: GroupPostSourceOption[];
  sourceUrl?: string;
  sourceFrom?: string;
  fallbackCondo?: string;
  listingCode?: string;
  codeFormat?: string;
  onRegenerateListingCode?: () => string;
  onUpdateBox: (patch: Record<string, any>) => void;
  onToggleEnabled: () => void;
}

/**
 * Left settings panel for the Properties List receiver node (Node Status, Auto-Save toggle,
 * Extraction AI Model, Save Status, and wired source toggles).
 */
export const PropertyListSettingsSidebox: React.FC<PropertyListSideboxProps> = ({
  box,
  isDark,
  joinedSources,
  listingCode = '',
  onRegenerateListingCode,
  onUpdateBox,
  onToggleEnabled,
}) => {
  const isEnabled = box.enabled !== false;
  const isAutoSave = box.autoRun !== false && box.propertyAutoSaveOnRun !== false;
  const useGeneratedCode = box.useGeneratedCode !== false;
  const saveTarget: 'properties' | 'raw' | 'both' =
    box.propertySaveTarget === 'raw' || box.propertySaveTarget === 'both'
      ? box.propertySaveTarget
      : 'properties';
  const defModel = getActiveDefaultCopywriterModel();
  const activeModel = String(box.propertyListAiModel || box.model || defModel.model || 'gemini-flash-latest');
  const modelGroups = getActiveTextAIModelGroups();

  const { availableText, availableImgSources, images } = resolvePropertyListPayload(
    box,
    joinedSources
  );

  const selectedTextIds: string[] = Array.isArray(box.propertyListTextSourceIds)
    ? box.propertyListTextSourceIds
    : [];
  const selectedImgIds: string[] = Array.isArray(box.propertyListImageSourceIds)
    ? box.propertyListImageSourceIds
    : [];

  const handleToggleTextSource = (id: string) => {
    const next = selectedTextIds.includes(id)
      ? selectedTextIds.filter((x) => x !== id)
      : [...selectedTextIds, id];
    onUpdateBox({ propertyListTextSourceIds: next });
  };

  const handleToggleImgSource = (id: string) => {
    const next = selectedImgIds.includes(id)
      ? selectedImgIds.filter((x) => x !== id)
      : [...selectedImgIds, id];
    onUpdateBox({ propertyListImageSourceIds: next });
  };

  const borderCol = isDark ? 'rgba(255,255,255,0.1)' : '#CBD5E1';
  const cardBg = isDark ? '#1D1F22' : '#F8FAFC';
  const textPrimary = isDark ? '#F0F6FC' : '#0F172A';
  const textMuted = isDark ? '#8B949E' : '#64748B';

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: isDark ? '#25282B' : '#FFFFFF',
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      {/* Header matching Marketplace & LINE Share Settings */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.55rem',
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
            backgroundColor: isDark ? 'rgba(16,185,129,0.15)' : 'rgba(16,185,129,0.1)',
            color: '#10B981',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <LuBuilding2 size={15} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.84375rem', fontWeight: 700, color: textPrimary }}>
            Properties List Settings
          </div>
          <div style={{ fontSize: '0.6875rem', color: textMuted }}>
            Configure extraction AI &amp; auto-save behavior
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div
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
        {/* Node Status Toggle */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            paddingBottom: '12px',
            borderBottom: `1px solid ${borderCol}`,
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: textPrimary }}>
              Node Status
            </div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: textMuted, marginTop: '2px' }}>
              {isEnabled ? 'Active in workflow' : 'Bypassed during workflow run'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: isEnabled ? '#10B981' : textMuted }}>
              {isEnabled ? 'Active' : 'Disabled'}
            </span>
            <ToggleSwitch checked={isEnabled} onChange={onToggleEnabled} activeColor="#10B981" size="md" />
          </div>
        </div>

        {/* Auto-Save to List Toggle */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            paddingBottom: '12px',
            borderBottom: `1px solid ${borderCol}`,
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: textPrimary }}>
              Auto-Save to List
            </div>
            <div style={{ fontSize: '0.6875rem', color: textMuted, marginTop: '2px', lineHeight: 1.35 }}>
              {isAutoSave
                ? 'Automatically extracts & saves listing when workflow runs'
                : 'Manual mode — extract & save manually from the panel'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: isAutoSave ? '#10B981' : textMuted, whiteSpace: 'nowrap' }}>
              {isAutoSave ? 'Auto-Save' : 'Manual'}
            </span>
            <ToggleSwitch
              checked={isAutoSave}
              onChange={(val) => onUpdateBox({ autoRun: val, propertyAutoSaveOnRun: val })}
              activeColor="#10B981"
              size="md"
            />
          </div>
        </div>

        {/* Extraction AI Model Selector */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.45rem',
            paddingBottom: '12px',
            borderBottom: `1px solid ${borderCol}`,
          }}
        >
          <label
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              color: textPrimary,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <HiSparkles size={13} color="#A855F7" /> Extraction AI Model
          </label>
          <Select
            width="100%"
            height="36px"
            options={modelGroups.map((g) => ({
              label: g.label,
              options: g.options.map((o) => ({ value: o.value, label: o.label })),
            }))}
            value={activeModel}
            onChange={(val) => {
              const matched = resolveAIProviderForPortal(val);
              onUpdateBox({
                propertyListAiModel: val,
                propertyListAiProvider: matched.provider,
                model: val,
                provider: matched.provider,
              });
            }}
          />
          <span style={{ fontSize: '0.675rem', color: textMuted, lineHeight: 1.35 }}>
            Extracts condo name, price, size, bedrooms, BTS/MRT, district, and summary from wired text.
          </span>
        </div>

        {/* Save Destination Selector */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.45rem',
            paddingBottom: '12px',
            borderBottom: `1px solid ${borderCol}`,
          }}
        >
          <label style={{ fontSize: '0.75rem', fontWeight: 600, color: textPrimary }}>
            Save Destination
          </label>
          <Select
            width="100%"
            height="36px"
            isSearchable={false}
            options={[
              { value: 'properties', label: 'Properties List (Full Detail + Photos)' },
              { value: 'raw', label: 'Raw Data Table (12 Columns)' },
              { value: 'both', label: 'Both Lists (Properties + Raw Data)' },
            ]}
            value={saveTarget}
            onChange={(val) => onUpdateBox({ propertySaveTarget: val })}
          />
          <span style={{ fontSize: '0.675rem', color: textMuted, lineHeight: 1.35 }}>
            {saveTarget === 'raw'
              ? 'Saves structured 12-column row (Code, Project, Price, BTS/MRT, From, Link) into Raw Data table.'
              : saveTarget === 'both'
                ? 'Saves full listing + photos to Inventory AND saves 12-column row to Raw Data table.'
                : 'Saves full property details and photos to Inventory (Public Site).'}
          </span>
        </div>

        {/* Default Listing Visibility (applies when saving to Properties List) */}
        {(saveTarget === 'properties' || saveTarget === 'both') && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.45rem',
              paddingBottom: '12px',
              borderBottom: `1px solid ${borderCol}`,
            }}
          >
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: textPrimary }}>
              Default Save Status
            </label>
            <Select
              width="100%"
              height="36px"
              isSearchable={false}
              options={[
                { value: 'published', label: 'Save as Published (Live on Public Site)' },
                { value: 'draft', label: 'Save as Draft (Hidden until published)' },
              ]}
              value={box.propertySaveStatus || 'published'}
              onChange={(val) => onUpdateBox({ propertySaveStatus: val })}
            />
          </div>
        )}

        {/* Use Generated Listing Code (syncs with Google Sheet & Workflow Listing Code Generator) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0.625rem 0.75rem',
            borderRadius: '0.5rem',
            border: `1px solid ${borderCol}`,
            backgroundColor: cardBg,
          }}
        >
          <div style={{ flex: 1, paddingRight: '0.625rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <FiHash size={13} style={{ color: '#3B82F6' }} />
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: textPrimary }}>
                <span className="ea-desktop-only">Use Generated Listing Code</span>
                <span className="ea-mobile-only">Listing Code</span>
              </span>
            </div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.625rem', color: textMuted, marginTop: '2px', lineHeight: 1.35 }}>
              Auto-fill dynamic code in the "Code" field and sync with workflow listing code.
            </div>
            {useGeneratedCode && Boolean(box.rawCode || box.propertyListingCode || listingCode) && (
              <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    fontSize: '0.6875rem',
                    fontWeight: 700,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                    color: '#10B981',
                    backgroundColor: 'rgba(16,185,129,0.1)',
                    border: '1px solid rgba(16,185,129,0.25)',
                    padding: '1px 6px',
                    borderRadius: '4px',
                  }}
                >
                  {String(box.rawCode || box.propertyListingCode || listingCode || '').trim()}
                </span>
              </div>
            )}
          </div>
          <ToggleSwitch
            checked={useGeneratedCode}
            onChange={(val) => {
              const fallback = String(box.rawCode || box.propertyListingCode || listingCode || '').trim();
              onUpdateBox({
                useGeneratedCode: val,
                ...(val && fallback ? { rawCode: fallback, propertyListingCode: fallback } : {}),
              });
            }}
            activeColor="#3B82F6"
            size="sm"
          />
        </div>

        {/* Wired Text Sources */}
        <div
          style={{
            padding: '0.7rem 0.8rem',
            borderRadius: '8px',
            backgroundColor: cardBg,
            border: `1px solid ${borderCol}`,
            display: 'flex',
            flexDirection: 'column',
            gap: '0.45rem',
          }}
        >
          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: textPrimary }}>
            Connected Text Sources ({availableText.length})
          </span>
          {availableText.length === 0 ? (
            <span style={{ fontSize: '0.6875rem', color: textMuted, lineHeight: 1.35 }}>
              Wire Get Content, Format Preset, or AI Model into this box.
            </span>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              {availableText.map((s) => {
                const checked = selectedTextIds.length === 0 || selectedTextIds.includes(s.id);
                return (
                  <label
                    key={s.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '0.72rem',
                      color: textPrimary,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleTextSource(s.id)}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.title}
                    </span>
                    <span style={{ color: textMuted, marginLeft: 'auto', fontSize: '0.65rem', flexShrink: 0 }}>
                      {(s.text || '').length} chars
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          <div style={{ borderTop: `1px solid ${borderCol}`, margin: '0.25rem 0' }} />

          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: textPrimary }}>
            Connected Images ({images.length} ready)
          </span>
          {availableImgSources.length === 0 ? (
            <span style={{ fontSize: '0.6875rem', color: textMuted, lineHeight: 1.35 }}>
              Wire Watermark, Crop &amp; Cut, Enhance, or Get Images into this box.
            </span>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              {availableImgSources.map((s) => {
                const checked = selectedImgIds.length === 0 || selectedImgIds.includes(s.id);
                return (
                  <label
                    key={s.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '0.72rem',
                      color: textPrimary,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleImgSource(s.id)}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.title}
                    </span>
                    <span style={{ color: textMuted, marginLeft: 'auto', fontSize: '0.65rem', flexShrink: 0 }}>
                      {(s.images || []).length} photos
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * Main right-side payload & preparation panel for the Properties List receiver node.
 */
export const PropertyListSidebox: React.FC<PropertyListSideboxProps> = ({
  box,
  isDark,
  joinedSources,
  sourceUrl = '',
  sourceFrom = '',
  fallbackCondo = '',
  listingCode = '',
  onRegenerateListingCode,
  onUpdateBox,
}) => {
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [bothPreviewTab, setBothPreviewTab] = useState<'properties' | 'raw'>('properties');
  const extractActionRef = useRef<() => void>(() => {});
  const saveActionRef = useRef<() => void>(() => {});

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('ea_plist_status', {
        detail: { boxId: box?.id, isExtracting, isSaving },
      })
    );
  }, [box?.id, isExtracting, isSaving]);

  useEffect(() => {
    const onExtractEvt = (e: Event) => {
      const detail = (e as CustomEvent<{ boxId?: string }>).detail;
      if (!detail?.boxId || detail.boxId === box?.id) {
        extractActionRef.current();
      }
    };
    const onSaveEvt = (e: Event) => {
      const detail = (e as CustomEvent<{ boxId?: string }>).detail;
      if (!detail?.boxId || detail.boxId === box?.id) {
        saveActionRef.current();
      }
    };
    window.addEventListener('ea_plist_extract', onExtractEvt);
    window.addEventListener('ea_plist_save', onSaveEvt);
    return () => {
      window.removeEventListener('ea_plist_extract', onExtractEvt);
      window.removeEventListener('ea_plist_save', onSaveEvt);
    };
  }, [box?.id]);
  const useGeneratedCode = box.useGeneratedCode !== false;
  const activeCodeValue = String(
    box.rawCode !== undefined
      ? box.rawCode
      : box.propertyListingCode !== undefined
        ? box.propertyListingCode
        : useGeneratedCode
          ? (listingCode || '')
          : ''
  ).trim();

  const borderCol = isDark ? 'rgba(255,255,255,0.1)' : '#CBD5E1';
  const cardBg = isDark ? '#25282B' : '#F1F5F9';
  const panelBg = isDark ? '#1D1F22' : '#F8FAFC';
  const inputBg = isDark ? '#141619' : '#FFFFFF';
  const textPri = isDark ? '#F1F5F9' : '#0F172A';
  const textMuted = isDark ? '#94A3B8' : '#64748B';

  const defModel = getActiveDefaultCopywriterModel();
  const activeModel = String(box.propertyListAiModel || box.model || defModel.model || 'gemini-flash-latest');
  const activeProvider = String(box.propertyListAiProvider || box.provider || defModel.provider || '');
  const isAutoSave = box.autoRun !== false && box.propertyAutoSaveOnRun !== false;
  const saveTarget: 'properties' | 'raw' | 'both' =
    box.propertySaveTarget === 'raw' || box.propertySaveTarget === 'both'
      ? box.propertySaveTarget
      : 'properties';

  const { availableText, availableImgSources, combinedText, images } = resolvePropertyListPayload(
    box,
    joinedSources
  );

  const sourceSig = buildPropertySourceSignature(combinedText, activeModel);
  const autoExtractInFlightRef = useRef<string>('');
  const prevRunListingCodeRef = useRef<string>(String(listingCode || '').trim());

  useEffect(() => {
    const nextRunCode = String(listingCode || '').trim();
    if (!useGeneratedCode || !nextRunCode) {
      prevRunListingCodeRef.current = nextRunCode;
      return;
    }
    const storedCode = String(box.rawCode || box.propertyListingCode || '').trim();
    if (!storedCode || storedCode === prevRunListingCodeRef.current) {
      if (storedCode !== nextRunCode) {
        onUpdateBox({ rawCode: nextRunCode, propertyListingCode: nextRunCode });
      }
    }
    prevRunListingCodeRef.current = nextRunCode;
  }, [listingCode, useGeneratedCode]);

  const handleExtractAI = async (opts?: { forceProp?: boolean; forceRaw?: boolean }) => {
    if (!combinedText.trim()) {
      setStatusMsg({ ok: false, text: 'Connect or run a text source first so AI has listing content to read.' });
      return;
    }
    const wantProp = opts?.forceProp ?? (saveTarget === 'properties' || saveTarget === 'both');
    const wantRaw = opts?.forceRaw ?? (saveTarget === 'raw' || saveTarget === 'both');
    if (!wantProp && !wantRaw) return;

    setIsExtracting(true);
    setStatusMsg({ ok: true, text: `Auto-extracting fields with ${activeModel}...` });
    try {
      const nextPatch: Record<string, any> = {};
      let modelLabel = activeModel;
      let aiUsedAny = false;

      if (wantProp) {
        const extracted = await extractPortalPropertyWithAI({
          rawText: combinedText,
          model: activeModel,
          provider: activeProvider,
        });
        Object.assign(nextPatch, {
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
          propertyListingCode: useGeneratedCode
            ? String(box.rawCode || box.propertyListingCode || listingCode || '').trim()
            : String(box.rawCode || box.propertyListingCode || '').trim(),
          propertyExtractedSourceSig: sourceSig,
        });
        modelLabel = extracted.model_used || modelLabel;
        aiUsedAny = Boolean(extracted.ai_used);
      }

      if (wantRaw) {
        const preferredCode = useGeneratedCode
          ? String(box.rawCode || box.propertyListingCode || listingCode || '').trim()
          : String(box.rawCode || box.propertyListingCode || '').trim();
        const rawExtracted = await extractPortalRawPropertyWithAI({
          rawText: combinedText,
          condoName: String(nextPatch.propertyCondoName || box.propertyCondoName || fallbackCondo || '').trim(),
          sourceUrl: String(box.rawOriginalLink || sourceUrl || '').trim(),
          sourceFrom: String(box.rawFromSource || sourceFrom || 'Facebook').trim(),
          listingCode: preferredCode,
          model: activeModel,
          provider: activeProvider,
        });
        const resolvedRawCode = useGeneratedCode
          ? (preferredCode || rawExtracted.code || '')
          : preferredCode;
        Object.assign(nextPatch, {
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
          rawOriginalLink: rawExtracted.original_link || sourceUrl || '',
          rawExtractedSourceSig: sourceSig,
        });
        modelLabel = rawExtracted.model_used || modelLabel;
        aiUsedAny = aiUsedAny || Boolean(rawExtracted.ai_used);
      }

      onUpdateBox(nextPatch);
      setStatusMsg({
        ok: true,
        text: aiUsedAny
          ? `Extracted fields via ${modelLabel}`
          : 'Extracted fields via fallback parser',
      });
    } catch (err: any) {
      setStatusMsg({ ok: false, text: err?.message || 'AI extraction failed' });
    } finally {
      setIsExtracting(false);
    }
  };

  useEffect(() => {
    if (!sourceSig || isExtracting || isSaving) return;
    const needProp =
      (saveTarget === 'properties' || saveTarget === 'both') &&
      box.propertyExtractedSourceSig !== sourceSig;
    const needRaw =
      (saveTarget === 'raw' || saveTarget === 'both') &&
      box.rawExtractedSourceSig !== sourceSig;
    if (!needProp && !needRaw) return;

    const attemptKey = `${box.id}:${saveTarget}:${sourceSig}:${needProp ? 1 : 0}${needRaw ? 1 : 0}`;
    if (autoExtractInFlightRef.current === attemptKey) return;
    autoExtractInFlightRef.current = attemptKey;

    handleExtractAI({ forceProp: needProp, forceRaw: needRaw });
  }, [box.id, sourceSig, saveTarget, box.propertyExtractedSourceSig, box.rawExtractedSourceSig, isExtracting, isSaving]);

  const handleSaveToProperties = async () => {
    setIsSaving(true);
    setStatusMsg({
      ok: true,
      text:
        saveTarget === 'raw'
          ? 'Saving row to Raw Data Table...'
          : saveTarget === 'both'
            ? 'Saving to Properties List & Raw Data Table...'
            : 'Saving property & images to Properties List...',
    });
    try {
      const resolvedAi = resolveAIProviderForPortal(activeModel, activeProvider);
      const savedLabels: string[] = [];
      let effectiveSaveCode = activeCodeValue;
      if (useGeneratedCode && !effectiveSaveCode && onRegenerateListingCode) {
        effectiveSaveCode = onRegenerateListingCode();
      }
      const patchUpdate: Record<string, any> = {
        propertyLastSavedAt: new Date().toISOString(),
        ...(effectiveSaveCode ? { rawCode: effectiveSaveCode, propertyListingCode: effectiveSaveCode } : {}),
      };

      if (saveTarget === 'properties' || saveTarget === 'both') {
        let title = String(box.propertyTitle || '').trim();
        let condoName = String(box.propertyCondoName || fallbackCondo || '').trim();
        let listingType = (box.propertyListingType === 'sale' ? 'sale' : 'rent') as 'rent' | 'sale';
        let propType = (box.propertyType || 'condo') as any;
        let price = Number(box.propertyPrice || 0);
        let bedrooms = Number(box.propertyBedrooms ?? 1);
        let bathrooms = Number(box.propertyBathrooms || 1);
        let sizeSqm = Number(box.propertySqm || 0);
        let floor = String(box.propertyFloor || '');
        let district = String(box.propertyDistrict || '');
        let btsMrt = String(box.propertyBtsMrt || '');
        let petFriendly = Boolean(box.propertyPetFriendly);
        let description = String(box.propertyDescription || '').trim();
        let aiSummary = String(box.propertyAISummary || '').trim();
        let highlights = String(box.propertyHighlights || '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean);

        if (!title && combinedText.trim()) {
          const extracted = await extractPortalPropertyWithAI({
            rawText: combinedText,
            model: resolvedAi.model,
            provider: resolvedAi.provider,
          });
          title = extracted.title || title;
          condoName = extracted.condo_name || condoName;
          listingType = extracted.listing_type || listingType;
          propType = extracted.property_type || propType;
          if (!price && extracted.price) price = extracted.price;
          bedrooms = extracted.bedrooms ?? bedrooms;
          bathrooms = extracted.bathrooms || bathrooms;
          if (!sizeSqm && extracted.size_sqm) sizeSqm = extracted.size_sqm;
          floor = floor || extracted.floor || '';
          district = district || extracted.district || '';
          btsMrt = btsMrt || extracted.bts_mrt || '';
          petFriendly = petFriendly || Boolean(extracted.pet_friendly);
          if (!description) description = extracted.description || combinedText;
          if (!aiSummary) aiSummary = extracted.ai_summary || '';
          if (highlights.length === 0 && Array.isArray(extracted.highlights)) {
            highlights = extracted.highlights;
          }
        }

        const saved = await createPortalProperty({
          listing_code: effectiveSaveCode || undefined,
          title: title || condoName || 'Bangkok Residential Property',
          condo_name: condoName,
          listing_type: listingType,
          property_type: propType,
          price,
          bedrooms,
          bathrooms,
          size_sqm: sizeSqm,
          floor,
          district,
          bts_mrt: btsMrt,
          pet_friendly: petFriendly,
          highlights,
          description: description || combinedText,
          ai_summary: aiSummary,
          images,
          contact_line: String(box.propertyContactLine || ''),
          contact_phone: String(box.propertyContactPhone || ''),
          source_box_id: box.id,
          source_url: sourceUrl || '',
          ai_model_used: resolvedAi.model,
          status: box.propertySaveStatus === 'draft' ? 'draft' : 'published',
        });

        patchUpdate.propertyLastSavedId = saved.id;
        patchUpdate.propertyLastSavedSlug = saved.slug;
        patchUpdate.propertyTitle = saved.title;
        savedLabels.push(`Properties List ("${saved.title}")`);
      }

      if (saveTarget === 'raw' || saveTarget === 'both') {
        let rawCode = effectiveSaveCode;
        let rawProject = String(box.rawProject || '').trim();
        let rawRoomType = String(box.rawRoomType || '').trim();
        let rawSize = String(box.rawSize || '').trim();
        let rawFloor = String(box.rawFloor || '').trim();
        let rawPrice = String(box.rawPrice || '').trim();
        let rawBtsMrt = String(box.rawBtsMrt || '').trim();
        let rawOwnerAgent = String(box.rawOwnerAgent || '').trim();
        let rawPetAllowed = String(box.rawPetAllowed || '').trim();
        let rawFromSource = String(box.rawFromSource || sourceFrom || 'Facebook').trim();
        let rawContactInfo = String(box.rawContactInfo || '').trim();
        let rawOriginalLink = String(box.rawOriginalLink || sourceUrl || '').trim();

        if (!rawProject && combinedText.trim()) {
          const ex = await extractPortalRawPropertyWithAI({
            rawText: combinedText,
            condoName: String(box.propertyCondoName || fallbackCondo || '').trim(),
            sourceUrl: rawOriginalLink,
            sourceFrom: rawFromSource,
            listingCode: rawCode,
            model: resolvedAi.model,
            provider: resolvedAi.provider,
          });
          rawCode = rawCode || ex.code || '';
          rawProject = ex.project || rawProject;
          rawRoomType = rawRoomType || ex.room_type || '';
          rawSize = rawSize || ex.size || '';
          rawFloor = rawFloor || ex.floor || '';
          rawPrice = rawPrice || ex.price || '';
          rawBtsMrt = rawBtsMrt || ex.bts_mrt || '';
          rawOwnerAgent = rawOwnerAgent || ex.owner_agent || 'Agent';
          rawPetAllowed = rawPetAllowed || ex.pet_allowed || 'No';
          rawFromSource = rawFromSource || ex.from_source || 'Facebook';
          rawContactInfo = rawContactInfo || ex.contact_info || '';
          rawOriginalLink = rawOriginalLink || ex.original_link || '';
        }

        const savedRaw = await createPortalRawProperty({
          code: rawCode,
          project: rawProject || String(box.propertyCondoName || fallbackCondo || 'Untitled Property'),
          room_type: rawRoomType,
          size: rawSize,
          floor: rawFloor,
          price: rawPrice,
          bts_mrt: rawBtsMrt,
          owner_agent: rawOwnerAgent || 'Agent',
          pet_allowed: rawPetAllowed || 'No',
          from_source: rawFromSource || 'Facebook',
          contact_info: rawContactInfo,
          original_link: rawOriginalLink,
          raw_text: combinedText,
          source_box_id: box.id,
          ai_model_used: resolvedAi.model,
        });

        patchUpdate.rawLastSavedId = savedRaw.id;
        patchUpdate.rawProject = savedRaw.project;
        savedLabels.push(`Raw Data ("${savedRaw.project || savedRaw.code || `#${savedRaw.id}`}")`);
      }

      onUpdateBox(patchUpdate);
      window.dispatchEvent(new CustomEvent('bave_portal_property_saved', { detail: patchUpdate }));
      setStatusMsg({
        ok: true,
        text: `Saved to ${savedLabels.join(' & ')}`,
      });
    } catch (err: any) {
      setStatusMsg({ ok: false, text: err?.message || 'Save failed' });
    } finally {
      setIsSaving(false);
    }
  };

  extractActionRef.current = () => {
    handleExtractAI();
  };
  saveActionRef.current = () => {
    handleSaveToProperties();
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    height: '32px',
    padding: '0 0.55rem',
    borderRadius: '6px',
    border: `1px solid ${borderCol}`,
    backgroundColor: inputBg,
    color: textPri,
    fontSize: '0.74rem',
    outline: 'none',
    boxSizing: 'border-box',
  };

  const labelStyle: React.CSSProperties = {
    fontSize: '0.65rem',
    fontWeight: 600,
    color: textMuted,
    letterSpacing: '0.01em',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  };

  const fieldWrapStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: '3px',
    minWidth: 0,
  };

  const connectedCount = availableText.length + availableImgSources.length;
  const targetLabel =
    saveTarget === 'raw' ? 'Raw Data (12 Cols)' : saveTarget === 'both' ? 'Properties + Raw' : 'Properties + Photos';
  const showPropertiesPreview = saveTarget === 'properties' || (saveTarget === 'both' && bothPreviewTab === 'properties');
  const showRawPreview = saveTarget === 'raw' || (saveTarget === 'both' && bothPreviewTab === 'raw');

  return (
    <div className="ea-plist-root" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', width: '100%' }}>
      {/* Joined Inputs & Compact Target/Model Summary */}
      <div
        className="ea-plist-summary-card"
        style={{
          paddingBottom: '0.75rem',
          borderBottom: `1px solid ${borderCol}`,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.5rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
          <span className="ea-plist-section-title" style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted, whiteSpace: 'nowrap' }}>
            Joined Inputs ({connectedCount})
          </span>
          <span
            className={`ea-plist-status-pill ${isAutoSave ? 'is-green' : ''}`}
            style={{
              fontSize: '0.6875rem',
              fontWeight: 600,
              padding: '0.15rem 0.5rem',
              borderRadius: '5px',
              backgroundColor: isAutoSave ? 'rgba(16,185,129,0.12)' : cardBg,
              color: isAutoSave ? '#10B981' : textMuted,
              border: `1px solid ${isAutoSave ? 'rgba(16,185,129,0.28)' : borderCol}`,
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {isAutoSave ? 'Auto-Save' : 'Manual'}
          </span>
        </div>

        {joinedSources.length === 0 ? (
          <div style={{ fontSize: '0.74rem', color: textMuted, fontStyle: 'italic' }}>
            Wire Get Content, Format Preset, AI Model, or Image nodes into this box.
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
            {joinedSources.map((s) => (
              <span
                key={s.id}
                className="ea-plist-source-chip"
                style={{
                  fontSize: '0.71rem',
                  fontWeight: 500,
                  padding: '0.2rem 0.5rem',
                  borderRadius: '6px',
                  backgroundColor: cardBg,
                  color: textPri,
                  border: `1px solid ${borderCol}`,
                  whiteSpace: 'nowrap',
                }}
              >
                {s.title}
              </span>
            ))}
          </div>
        )}

        {/* Clean 2-column config summary bar (never wraps onto broken lines) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
            gap: '0.45rem',
            paddingTop: '0.15rem',
          }}
        >
          <div
            className="ea-plist-meta-box"
            style={{
              padding: '0.35rem 0.55rem',
              borderRadius: '6px',
              backgroundColor: panelBg,
              border: `1px solid ${borderCol}`,
              minWidth: 0,
            }}
          >
            <div className="ea-plist-meta-label" style={{ fontSize: '0.625rem', color: textMuted, fontWeight: 600 }}>Save Target</div>
            <div
              className="ea-plist-meta-value"
              title={targetLabel}
              style={{
                fontSize: '0.72rem',
                fontWeight: 600,
                color: saveTarget === 'raw' ? '#38BDF8' : saveTarget === 'both' ? '#A855F7' : '#10B981',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {targetLabel}
            </div>
          </div>
          <div
            className="ea-plist-meta-box"
            style={{
              padding: '0.35rem 0.55rem',
              borderRadius: '6px',
              backgroundColor: panelBg,
              border: `1px solid ${borderCol}`,
              minWidth: 0,
            }}
          >
            <div className="ea-plist-meta-label" style={{ fontSize: '0.625rem', color: textMuted, fontWeight: 600 }}>AI Model</div>
            <div
              className="ea-plist-meta-value"
              title={activeModel}
              style={{
                fontSize: '0.72rem',
                fontWeight: 600,
                color: textPri,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {activeModel}
            </div>
          </div>
        </div>
      </div>

      {/* Extract + Save Actions (Desktop inline; moved to Apple footer on mobile) */}
      <div className="ea-plist-inline-actions" style={{ display: 'flex', gap: '0.5rem' }}>
        <button
          type="button"
          onClick={() => handleExtractAI()}
          disabled={isExtracting || isSaving}
          style={{
            flex: 1,
            height: '36px',
            borderRadius: '8px',
            border: `1px solid ${borderCol}`,
            backgroundColor: inputBg,
            color: textPri,
            fontSize: '0.74rem',
            fontWeight: 600,
            cursor: isExtracting ? 'wait' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            whiteSpace: 'nowrap',
          }}
        >
          <FiRefreshCw size={12} className={isExtracting ? 'animate-spin' : ''} />
          <span>{isExtracting ? 'Extracting...' : 'Re-Extract AI'}</span>
        </button>

        <button
          type="button"
          onClick={handleSaveToProperties}
          disabled={isSaving || isExtracting}
          style={{
            flex: 1,
            height: '36px',
            borderRadius: '8px',
            border: 'none',
            backgroundColor: '#10B981',
            color: '#FFFFFF',
            fontSize: '0.74rem',
            fontWeight: 600,
            cursor: isSaving ? 'wait' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            whiteSpace: 'nowrap',
          }}
        >
          <FiSave size={12} />
          <span>{isSaving ? 'Saving...' : 'Save to List'}</span>
        </button>
      </div>

      {statusMsg && (
        <div
          className="ea-plist-status-banner"
          style={{
            padding: '0.5rem 0.7rem',
            borderRadius: '8px',
            backgroundColor: statusMsg.ok ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
            color: statusMsg.ok ? '#10B981' : '#F87171',
            fontSize: '0.71rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <FiCheckCircle size={12} style={{ flexShrink: 0 }} />
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Clean Preview Switcher when saving to Both Lists */}
      {saveTarget === 'both' && (
        <div
          className="ea-plist-preview-tabs"
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '4px',
            padding: '3px',
            borderRadius: '8px',
            backgroundColor: panelBg,
            border: `1px solid ${borderCol}`,
          }}
        >
          {[
            { id: 'properties' as const, label: 'Properties + Photos' },
            { id: 'raw' as const, label: 'Raw Data (12 Cols)' },
          ].map((tab) => {
            const active = bothPreviewTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-active={active ? 'true' : 'false'}
                onClick={() => setBothPreviewTab(tab.id)}
                style={{
                  height: '28px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: active ? cardBg : 'transparent',
                  color: active ? textPri : textMuted,
                  fontSize: '0.71rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Prepared Raw Data Preview (12 Sheet-Format Columns) */}
      {showRawPreview && (
        <div
          className="ea-plist-form-card"
          style={{
            padding: '0.75rem 0.875rem',
            borderRadius: '10px',
            backgroundColor: panelBg,
            border: `1px solid ${borderCol}`,
            display: 'flex',
            flexDirection: 'column',
            gap: '0.55rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: textPri }}>
              Prepared Raw Data (12 Columns)
            </span>
            <span style={{ fontSize: '0.68rem', color: textMuted }}>
              {combinedText.length} chars
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '0.5rem' }}>
            <div style={fieldWrapStyle}>
              <span style={labelStyle}>Code</span>
              <input
                value={activeCodeValue}
                readOnly
                placeholder={useGeneratedCode ? (listingCode || 'Auto-generated code') : 'Disabled'}
                style={{
                  ...inputStyle,
                  opacity: 0.85,
                  cursor: 'default',
                }}
              />
            </div>
            <div style={fieldWrapStyle}>
              <span style={labelStyle}>Project</span>
              <input
                value={box.rawProject || ''}
                onChange={(e) => onUpdateBox({ rawProject: e.target.value })}
                placeholder="Condo / Project"
                style={inputStyle}
              />
            </div>
            <div style={fieldWrapStyle}>
              <span style={labelStyle}>Room Type</span>
              <input
                value={box.rawRoomType || ''}
                onChange={(e) => onUpdateBox({ rawRoomType: e.target.value })}
                placeholder="1 Bed"
                style={inputStyle}
              />
            </div>
            <div style={fieldWrapStyle}>
              <span style={labelStyle}>Size (sqm)</span>
              <input
                value={box.rawSize || ''}
                onChange={(e) => onUpdateBox({ rawSize: e.target.value })}
                placeholder="30"
                style={inputStyle}
              />
            </div>
            <div style={fieldWrapStyle}>
              <span style={labelStyle}>Floor</span>
              <input
                value={box.rawFloor || ''}
                onChange={(e) => onUpdateBox({ rawFloor: e.target.value })}
                placeholder="16"
                style={inputStyle}
              />
            </div>
            <div style={fieldWrapStyle}>
              <span style={labelStyle}>Price</span>
              <input
                value={box.rawPrice || ''}
                onChange={(e) => onUpdateBox({ rawPrice: e.target.value })}
                placeholder="9,000"
                style={inputStyle}
              />
            </div>
            <div style={fieldWrapStyle}>
              <span style={labelStyle}>BTS / MRT</span>
              <input
                value={box.rawBtsMrt || ''}
                onChange={(e) => onUpdateBox({ rawBtsMrt: e.target.value })}
                placeholder="BTS Chang Erawan"
                style={inputStyle}
              />
            </div>
            <div style={fieldWrapStyle}>
              <span style={labelStyle}>Owner / Agent</span>
              <Select
                width="100%"
                height="32px"
                isSearchable={false}
                options={[
                  { value: 'Agent', label: 'Agent' },
                  { value: 'Owner', label: 'Owner' },
                ]}
                value={box.rawOwnerAgent || 'Agent'}
                onChange={(val) => onUpdateBox({ rawOwnerAgent: val })}
              />
            </div>
            <div style={fieldWrapStyle}>
              <span style={labelStyle}>Pet Allowed</span>
              <Select
                width="100%"
                height="32px"
                isSearchable={false}
                options={[
                  { value: 'No', label: 'No' },
                  { value: 'Yes', label: 'Yes' },
                ]}
                value={box.rawPetAllowed || 'No'}
                onChange={(val) => onUpdateBox({ rawPetAllowed: val })}
              />
            </div>
            <div style={fieldWrapStyle}>
              <span style={labelStyle}>From</span>
              <input
                value={box.rawFromSource ?? sourceFrom ?? 'Facebook'}
                onChange={(e) => onUpdateBox({ rawFromSource: e.target.value })}
                placeholder="Facebook"
                style={inputStyle}
              />
            </div>
          </div>

          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Contact Info</span>
            <input
              value={box.rawContactInfo || ''}
              onChange={(e) => onUpdateBox({ rawContactInfo: e.target.value })}
              placeholder="Line ID, Phone, Contact Name"
              style={inputStyle}
            />
          </div>
          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Original Link</span>
            <input
              value={box.rawOriginalLink ?? sourceUrl ?? ''}
              onChange={(e) => onUpdateBox({ rawOriginalLink: e.target.value })}
              placeholder="https://www.facebook.com/..."
              style={inputStyle}
            />
          </div>
        </div>
      )}

      {/* Structured Property Preview / Override Inputs */}
      {showPropertiesPreview && (
      <>
      <div
        className="ea-plist-form-card"
        style={{
          padding: '0.75rem 0.875rem',
          borderRadius: '10px',
          backgroundColor: panelBg,
          border: `1px solid ${borderCol}`,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.55rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: textPri }}>
            Prepared Property Data
          </span>
          <span style={{ fontSize: '0.68rem', color: textMuted }}>
            {combinedText.length} chars · {images.length} photos
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)', gap: '0.5rem' }}>
          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Listing Title</span>
            <input
              value={box.propertyTitle || ''}
              onChange={(e) => onUpdateBox({ propertyTitle: e.target.value })}
              placeholder="Listing title"
              style={inputStyle}
            />
          </div>
          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Code</span>
            <input
              value={activeCodeValue}
              readOnly
              placeholder={useGeneratedCode ? (listingCode || 'Auto-generated code') : 'Disabled'}
              style={{
                ...inputStyle,
                opacity: 0.85,
                cursor: 'default',
              }}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '0.5rem' }}>
          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Condo / Project</span>
            <input
              value={box.propertyCondoName || ''}
              onChange={(e) => onUpdateBox({ propertyCondoName: e.target.value })}
              placeholder="Condo / Project"
              style={inputStyle}
            />
          </div>
          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Visibility</span>
            <Select
              width="100%"
              height="32px"
              isSearchable={false}
              options={[
                { value: 'published', label: 'Save as Published' },
                { value: 'draft', label: 'Save as Draft' },
              ]}
              value={box.propertySaveStatus || 'published'}
              onChange={(val) => onUpdateBox({ propertySaveStatus: val })}
            />
          </div>

          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Listing Type</span>
            <Select
              width="100%"
              height="32px"
              isSearchable={false}
              options={[
                { value: 'rent', label: 'For Rent' },
                { value: 'sale', label: 'For Sale' },
              ]}
              value={box.propertyListingType || 'rent'}
              onChange={(val) => onUpdateBox({ propertyListingType: val })}
            />
          </div>

          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Property Type</span>
            <Select
              width="100%"
              height="32px"
              isSearchable={false}
              options={[
                { value: 'condo', label: 'Condo' },
                { value: 'house', label: 'House' },
                { value: 'townhouse', label: 'Townhouse' },
                { value: 'penthouse', label: 'Penthouse' },
              ]}
              value={box.propertyType || 'condo'}
              onChange={(val) => onUpdateBox({ propertyType: val })}
            />
          </div>

          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Price (THB)</span>
            <input
              type="text"
              inputMode="numeric"
              value={box.propertyPrice || ''}
              onChange={(e) => onUpdateBox({ propertyPrice: e.target.value.replace(/[^\d.]/g, '') })}
              placeholder="9000"
              style={inputStyle}
            />
          </div>
          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Size (sqm)</span>
            <input
              type="text"
              inputMode="decimal"
              value={box.propertySqm || ''}
              onChange={(e) => onUpdateBox({ propertySqm: e.target.value.replace(/[^\d.]/g, '') })}
              placeholder="30"
              style={inputStyle}
            />
          </div>
          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Bedrooms</span>
            <input
              type="text"
              inputMode="numeric"
              value={box.propertyBedrooms ?? '1'}
              onChange={(e) => onUpdateBox({ propertyBedrooms: e.target.value.replace(/[^\d]/g, '') })}
              placeholder="1"
              style={inputStyle}
            />
          </div>
          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Bathrooms</span>
            <input
              type="text"
              inputMode="numeric"
              value={box.propertyBathrooms ?? '1'}
              onChange={(e) => onUpdateBox({ propertyBathrooms: e.target.value.replace(/[^\d]/g, '') })}
              placeholder="1"
              style={inputStyle}
            />
          </div>
          <div style={fieldWrapStyle}>
            <span style={labelStyle}>BTS / MRT</span>
            <input
              value={box.propertyBtsMrt || ''}
              onChange={(e) => onUpdateBox({ propertyBtsMrt: e.target.value })}
              placeholder="BTS Asok"
              style={inputStyle}
            />
          </div>
          <div style={fieldWrapStyle}>
            <span style={labelStyle}>District</span>
            <input
              value={box.propertyDistrict || ''}
              onChange={(e) => onUpdateBox({ propertyDistrict: e.target.value })}
              placeholder="District"
              style={inputStyle}
            />
          </div>
          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Contact LINE ID</span>
            <input
              value={box.propertyContactLine || ''}
              onChange={(e) => onUpdateBox({ propertyContactLine: e.target.value })}
              placeholder="@lineid"
              style={inputStyle}
            />
          </div>
          <div style={fieldWrapStyle}>
            <span style={labelStyle}>Contact Phone</span>
            <input
              value={box.propertyContactPhone || ''}
              onChange={(e) => onUpdateBox({ propertyContactPhone: e.target.value })}
              placeholder="08X-XXX-XXXX"
              style={inputStyle}
            />
          </div>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.72rem', color: textPri, cursor: 'pointer', paddingTop: '2px' }}>
          <input
            type="checkbox"
            checked={Boolean(box.propertyPetFriendly)}
            onChange={(e) => onUpdateBox({ propertyPetFriendly: e.target.checked })}
          />
          <span>Pet Friendly</span>
        </label>

        <div style={fieldWrapStyle}>
          <span style={labelStyle}>Description</span>
          <textarea
            rows={3}
            value={box.propertyDescription || ''}
            onChange={(e) => onUpdateBox({ propertyDescription: e.target.value })}
            placeholder="Clean property description (optional — auto-filled when extracted)"
            style={{
              width: '100%',
              padding: '0.45rem 0.55rem',
              borderRadius: '6px',
              border: `1px solid ${borderCol}`,
              backgroundColor: inputBg,
              color: textPri,
              fontSize: '0.73rem',
              resize: 'vertical',
              boxSizing: 'border-box',
            }}
          />
        </div>
      </div>

      {/* Connected Photos Strip */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
        <div style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted }}>
          Photos to Save ({images.length})
        </div>
        {images.length > 0 ? (
          <div
            style={{
              padding: '0.5rem',
              borderRadius: '8px',
              backgroundColor: panelBg,
              border: `1px solid ${borderCol}`,
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: '0.35rem',
            }}
          >
            {images.slice(0, 12).map((imgUrl, idx) => (
              <div
                key={`${imgUrl}-${idx}`}
                style={{
                  aspectRatio: '1 / 1',
                  borderRadius: '5px',
                  overflow: 'hidden',
                  border: `1px solid ${borderCol}`,
                  backgroundColor: inputBg,
                }}
              >
                <img
                  src={imgUrl}
                  alt={`Property photo ${idx + 1}`}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              </div>
            ))}
          </div>
        ) : (
          <div
            style={{
              padding: '0.75rem',
              borderRadius: '8px',
              border: `1px dashed ${borderCol}`,
              color: textMuted,
              fontSize: '0.72rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
            }}
          >
            <FiImage size={13} />
            <span>No photos connected yet.</span>
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
};
