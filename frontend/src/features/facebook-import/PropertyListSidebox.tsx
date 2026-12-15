import React, { useState } from 'react';
import {
  FiCheckCircle,
  FiHome,
  FiImage,
  FiRefreshCw,
  FiSave,
} from 'react-icons/fi';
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
  resolveAIProviderForPortal,
} from '../portal-properties/portalPropertyService';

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
  onUpdateBox,
  onToggleEnabled,
}) => {
  const isEnabled = box.enabled !== false;
  const isAutoSave = box.autoRun !== false && box.propertyAutoSaveOnRun !== false;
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
          <FiHome size={15} />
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
            <div style={{ fontSize: '0.6875rem', color: textMuted, marginTop: '2px' }}>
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

        {/* Default Listing Visibility */}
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
  onUpdateBox,
}) => {
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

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

  const { availableText, availableImgSources, combinedText, images } = resolvePropertyListPayload(
    box,
    joinedSources
  );

  const handleExtractAI = async () => {
    if (!combinedText.trim()) {
      setStatusMsg({ ok: false, text: 'Connect or run a text source first so AI has listing content to read.' });
      return;
    }
    setIsExtracting(true);
    setStatusMsg({ ok: true, text: `Extracting structured property fields with ${activeModel}...` });
    try {
      const extracted = await extractPortalPropertyWithAI({
        rawText: combinedText,
        model: activeModel,
        provider: activeProvider,
      });
      onUpdateBox({
        propertyTitle: extracted.title || box.propertyTitle || '',
        propertyCondoName: extracted.condo_name || box.propertyCondoName || '',
        propertyListingType: extracted.listing_type || 'rent',
        propertyType: extracted.property_type || 'condo',
        propertyPrice: String(extracted.price || ''),
        propertyBedrooms: String(extracted.bedrooms ?? 1),
        propertyBathrooms: String(extracted.bathrooms ?? 1),
        propertySqm: String(extracted.size_sqm || ''),
        propertyFloor: extracted.floor || '',
        propertyDistrict: extracted.district || '',
        propertyBtsMrt: extracted.bts_mrt || '',
        propertyPetFriendly: Boolean(extracted.pet_friendly),
        propertyHighlights: Array.isArray(extracted.highlights) ? extracted.highlights.join(', ') : '',
        propertyDescription: extracted.description || combinedText,
        propertyAISummary: extracted.ai_summary || '',
      });
      setStatusMsg({
        ok: true,
        text: extracted.ai_used
          ? `Extracted fields via ${extracted.model_used || activeModel}`
          : 'Extracted fields via fallback parser',
      });
    } catch (err: any) {
      setStatusMsg({ ok: false, text: err?.message || 'AI extraction failed' });
    } finally {
      setIsExtracting(false);
    }
  };

  const handleSaveToProperties = async () => {
    setIsSaving(true);
    setStatusMsg({ ok: true, text: 'Saving property & images to Properties List...' });
    try {
      const resolvedAi = resolveAIProviderForPortal(activeModel, activeProvider);
      let title = String(box.propertyTitle || '').trim();
      let condoName = String(box.propertyCondoName || '').trim();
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
        ai_model_used: resolvedAi.model,
        status: box.propertySaveStatus === 'draft' ? 'draft' : 'published',
      });

      onUpdateBox({
        propertyLastSavedId: saved.id,
        propertyLastSavedSlug: saved.slug,
        propertyLastSavedAt: new Date().toISOString(),
        propertyTitle: saved.title,
      });
      window.dispatchEvent(new CustomEvent('bave_portal_property_saved', { detail: saved }));
      setStatusMsg({
        ok: true,
        text: `Saved "${saved.title}" (${saved.status}) to Properties List`,
      });
    } catch (err: any) {
      setStatusMsg({ ok: false, text: err?.message || 'Save failed' });
    } finally {
      setIsSaving(false);
    }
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

  const connectedCount = availableText.length + availableImgSources.length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', width: '100%' }}>
      {/* Joined Inputs & Active Mode Summary (matches Marketplace & LINE Share panels) */}
      <div style={{ paddingBottom: '0.75rem', borderBottom: `1px solid ${borderCol}` }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.45rem', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted }}>
            Joined Inputs ({connectedCount})
          </span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            <span
              style={{
                fontSize: '0.6875rem',
                fontWeight: 600,
                padding: '0.15rem 0.45rem',
                borderRadius: '5px',
                backgroundColor: cardBg,
                color: textMuted,
                border: `1px solid ${borderCol}`,
              }}
            >
              {activeModel}
            </span>
            <span
              style={{
                fontSize: '0.6875rem',
                fontWeight: 600,
                padding: '0.15rem 0.45rem',
                borderRadius: '5px',
                backgroundColor: isAutoSave ? 'rgba(16,185,129,0.12)' : cardBg,
                color: isAutoSave ? '#10B981' : textMuted,
                border: `1px solid ${isAutoSave ? 'rgba(16,185,129,0.28)' : borderCol}`,
              }}
            >
              {isAutoSave ? 'Auto-Save' : 'Manual'}
            </span>
          </div>
        </div>

        {joinedSources.length === 0 ? (
          <div style={{ fontSize: '0.75rem', color: textMuted, fontStyle: 'italic' }}>
            Wire Get Content, Format Preset, AI Model, or Image nodes into this box.
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
            {joinedSources.map((s) => (
              <span
                key={s.id}
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 500,
                  padding: '0.25rem 0.55rem',
                  borderRadius: '6px',
                  backgroundColor: cardBg,
                  color: textPri,
                  border: `1px solid ${borderCol}`,
                }}
              >
                {s.title}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Extract + Save Actions */}
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button
          type="button"
          onClick={handleExtractAI}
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
          }}
        >
          <FiRefreshCw size={12} className={isExtracting ? 'animate-spin' : ''} />
          <span>{isExtracting ? 'Extracting...' : 'Extract with AI'}</span>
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
          }}
        >
          <FiSave size={12} />
          <span>{isSaving ? 'Saving...' : 'Save to List'}</span>
        </button>
      </div>

      {statusMsg && (
        <div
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

      {/* Structured Property Preview / Override Inputs */}
      <div
        style={{
          padding: '0.75rem 0.875rem',
          borderRadius: '10px',
          backgroundColor: panelBg,
          border: `1px solid ${borderCol}`,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.5rem',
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

        <input
          value={box.propertyTitle || ''}
          onChange={(e) => onUpdateBox({ propertyTitle: e.target.value })}
          placeholder="Listing title"
          style={inputStyle}
        />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.45rem' }}>
          <input
            value={box.propertyCondoName || ''}
            onChange={(e) => onUpdateBox({ propertyCondoName: e.target.value })}
            placeholder="Condo / Project"
            style={inputStyle}
          />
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

          <input
            type="number"
            value={box.propertyPrice || ''}
            onChange={(e) => onUpdateBox({ propertyPrice: e.target.value })}
            placeholder="Price (THB)"
            style={inputStyle}
          />
          <input
            type="number"
            value={box.propertySqm || ''}
            onChange={(e) => onUpdateBox({ propertySqm: e.target.value })}
            placeholder="Size (sqm)"
            style={inputStyle}
          />
          <input
            type="number"
            value={box.propertyBedrooms ?? '1'}
            onChange={(e) => onUpdateBox({ propertyBedrooms: e.target.value })}
            placeholder="Bedrooms"
            style={inputStyle}
          />
          <input
            type="number"
            value={box.propertyBathrooms ?? '1'}
            onChange={(e) => onUpdateBox({ propertyBathrooms: e.target.value })}
            placeholder="Bathrooms"
            style={inputStyle}
          />
          <input
            value={box.propertyBtsMrt || ''}
            onChange={(e) => onUpdateBox({ propertyBtsMrt: e.target.value })}
            placeholder="BTS / MRT (e.g. BTS Asok)"
            style={inputStyle}
          />
          <input
            value={box.propertyDistrict || ''}
            onChange={(e) => onUpdateBox({ propertyDistrict: e.target.value })}
            placeholder="District"
            style={inputStyle}
          />
          <input
            value={box.propertyContactLine || ''}
            onChange={(e) => onUpdateBox({ propertyContactLine: e.target.value })}
            placeholder="Contact LINE ID"
            style={inputStyle}
          />
          <input
            value={box.propertyContactPhone || ''}
            onChange={(e) => onUpdateBox({ propertyContactPhone: e.target.value })}
            placeholder="Contact Phone"
            style={inputStyle}
          />
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.72rem', color: textPri, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={Boolean(box.propertyPetFriendly)}
            onChange={(e) => onUpdateBox({ propertyPetFriendly: e.target.checked })}
          />
          <span>Pet Friendly</span>
        </label>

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
    </div>
  );
};
