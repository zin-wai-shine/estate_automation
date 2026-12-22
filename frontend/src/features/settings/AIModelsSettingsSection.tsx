import React, { useState, useEffect } from 'react';
import {
  FiCpu,
  FiEye,
  FiEyeOff,
  FiKey,
  FiClock,
  FiSliders,
  FiTrash2,
  FiZap,
  FiShield,
  FiCheckCircle,
  FiCheck,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiAlertCircle,
} from 'react-icons/fi';
import { SiGooglegemini } from 'react-icons/si';
import { TbBrandOpenai } from 'react-icons/tb';
import { Select } from '../../components/ui/Select';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { ConfirmActionModal } from '../../components/ui/ConfirmSafetyCheckbox';
import {
  getAIProviders,
  saveAIProvider,
  isAIProviderActive,
  getAIHistory,
  clearAIHistory,
  getCustomRunwareModels,
  addCustomRunwareModel,
  toggleCustomRunwareModelActive,
  removeCustomRunwareModel,
  subscribeCustomRunwareModels,
  getCustomAIModelGroups,
  addCustomAIModelGroup,
  addMultipleChildrenToCustomAIGroup,
  updateCustomAIModelGroup,
  removeCustomAIModelGroup,
  addChildToCustomAIGroup,
  toggleChildInCustomAIGroup,
  updateChildPurposeInCustomAIGroup,
  removeChildFromCustomAIGroup,
  findCustomAIModelById,
  getCustomExternalImageModelsForGroup,
  syncAIModelsConfigFromServer,
  isExternalChildImageCapable,
  isTextOnlyOrVisionLLMId,
  isExplicitImageGenerationModelId,
  inspectAIKeyToken,
  getModelRoutingPrefs,
  saveModelRoutingPrefs,
  RUNWARE_TEXT_LLM_CATALOG,
  type AIProviderConfig,
  type AIHistoryEntry,
  type AIKeyQuotaInfo,
  type CustomRunwareModel,
  type CustomAIModelGroup,
  type ExternalAIEngine,
  type InspectedAIModel,
  type RunwareModelPurpose,
  type RunwareModelTaskType,
} from '../ai-models/aiModelStorage';

const formatCompactNumber = (num?: number): string => {
  if (typeof num !== 'number' || !Number.isFinite(num)) return '0';
  const abs = Math.abs(num);
  if (abs >= 1e9) return `${(num / 1e9).toFixed(abs >= 1e10 ? 0 : 1)}B`;
  if (abs >= 1e6) return `${(num / 1e6).toFixed(abs >= 1e7 ? 0 : 1)}M`;
  if (abs >= 1e3) return `${(num / 1e3).toFixed(abs >= 1e4 ? 0 : 1)}K`;
  return String(Math.round(num));
};

const formatRemainingCountdown = (expiresAt?: string): { daysText: string; dateText: string } => {
  if (!expiresAt) return { daysText: 'No Expiry', dateText: 'Never' };
  const ts = Date.parse(expiresAt);
  if (Number.isNaN(ts)) return { daysText: '-', dateText: expiresAt };
  const diffMs = ts - Date.now();
  const days = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
  const dateText = new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  return {
    daysText: diffMs <= 0 ? 'Expired' : `${days} ${days === 1 ? 'day' : 'days'} left`,
    dateText,
  };
};

export const AIModelsSettingsSection: React.FC = () => {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );
  const [activeSubTab, setActiveSubTab] = useState<'credentials' | 'routing' | 'history'>('credentials');
  const [providers, setProviders] = useState<AIProviderConfig[]>([]);
  const [history, setHistory] = useState<AIHistoryEntry[]>([]);
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [tempKeyValues, setTempKeyValues] = useState<Record<string, string>>({});
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  // Model Routing Preferences (persisted)
  const [copywriterModel, setCopywriterModel] = useState<string>(() => getModelRoutingPrefs().copywriterModel);
  const [imageEnhanceModel, setImageEnhanceModel] = useState<string>(() => getModelRoutingPrefs().imageEnhanceModel);
  const [heroModel, setHeroModel] = useState<string>(() => getModelRoutingPrefs().heroModel);

  // Dynamic Custom Runware Models
  const [customModels, setCustomModels] = useState<CustomRunwareModel[]>(() => getCustomRunwareModels());
  const [newModelId, setNewModelId] = useState<string>('');
  const [newModelName, setNewModelName] = useState<string>('');
  const [newModelPurpose, setNewModelPurpose] = useState<RunwareModelPurpose>('all');
  const [newModelTaskType, setNewModelTaskType] = useState<RunwareModelTaskType>('auto');

  // Dynamic Custom Non-Runware AI Model Groups (Main Title -> Child Models)
  const [extGroups, setExtGroups] = useState<CustomAIModelGroup[]>(() => getCustomAIModelGroups());
  const [newGroupTitle, setNewGroupTitle] = useState<string>('');
  const [newGroupEngine, setNewGroupEngine] = useState<ExternalAIEngine>('openai');
  const [newGroupBaseUrl, setNewGroupBaseUrl] = useState<string>('');
  const [newGroupApiKey, setNewGroupApiKey] = useState<string>('');
  const [childDrafts, setChildDrafts] = useState<Record<string, { id: string; name: string; purpose: RunwareModelPurpose }>>({});
  const [isCheckingNewToken, setIsCheckingNewToken] = useState<boolean>(false);
  const [newTokenError, setNewTokenError] = useState<string | null>(null);
  const [newTokenPreview, setNewTokenPreview] = useState<{
    models: InspectedAIModel[];
    quota?: AIKeyQuotaInfo;
    normalizedBase?: string;
  } | null>(null);
  const [groupCheckingMap, setGroupCheckingMap] = useState<Record<string, boolean>>({});
  const [groupErrorMap, setGroupErrorMap] = useState<Record<string, string | null>>({});
  const [groupPickerOpenMap, setGroupPickerOpenMap] = useState<Record<string, boolean>>({});
  const [groupModelSearchMap, setGroupModelSearchMap] = useState<Record<string, string>>({});
  const [groupQuotaRefSlugMap, setGroupQuotaRefSlugMap] = useState<Record<string, string>>({});

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    setProviders(getAIProviders());
    setHistory(getAIHistory());
    const unsub = subscribeCustomRunwareModels(() => {
      setCustomModels(getCustomRunwareModels());
      setExtGroups(getCustomAIModelGroups());
      setProviders(getAIProviders());
      setHistory(getAIHistory());
      const prefs = getModelRoutingPrefs();
      setCopywriterModel(prefs.copywriterModel);
      setImageEnhanceModel(prefs.imageEnhanceModel);
      setHeroModel(prefs.heroModel);
    });
    void syncAIModelsConfigFromServer(true);
    return unsub;
  }, []);

  const showToast = (msg: string) => {
    setSavedFeedback(msg);
    setTimeout(() => setSavedFeedback(null), 2500);
  };

  const handleAddCustomModel = (e: React.FormEvent) => {
    e.preventDefault();
    const id = newModelId.trim();
    if (!id) return;
    const name = newModelName.trim() || id;
    const updated = addCustomRunwareModel({
      id,
      name,
      purpose: newModelPurpose,
      taskType: newModelTaskType,
    });
    setCustomModels(updated);
    setNewModelId('');
    setNewModelName('');
    showToast(`Added Runware model "${name}" (${id})`);
  };

  const handleRemoveCustomModel = (id: string) => {
    const updated = removeCustomRunwareModel(id);
    setCustomModels(updated);
    showToast(`Removed Runware model "${id}"`);
  };

  const handleCheckNewToken = async () => {
    const key = newGroupApiKey.trim();
    if (!key) {
      setNewTokenError('Enter an API Key / Token first to load models & quota.');
      return;
    }
    setIsCheckingNewToken(true);
    setNewTokenError(null);
    const res = await inspectAIKeyToken({
      engine: newGroupEngine,
      baseUrl: newGroupEngine === 'custom_openai' ? newGroupBaseUrl.trim() : undefined,
      apiKey: key,
    });
    setIsCheckingNewToken(false);
    if (!res.success) {
      setNewTokenError(res.error || 'Token check failed.');
      setNewTokenPreview(null);
      return;
    }
    const quotaObj: AIKeyQuotaInfo | undefined = res.quota
      ? { ...res.quota, checkedAt: Date.now() }
      : undefined;
    const loadedModels = res.models || [];
    setNewTokenPreview({
      models: loadedModels,
      quota: quotaObj,
      normalizedBase: res.normalized_base,
    });
    if (!newGroupTitle.trim()) {
      if (quotaObj?.name) {
        setNewGroupTitle(quotaObj.name);
      } else if (res.origin) {
        try {
          setNewGroupTitle(new URL(res.origin).hostname.replace(/^api\./, '').toUpperCase());
        } catch {}
      }
    }
    showToast(`Token verified: ${loadedModels.length} models loaded`);
  };

  const handleAddExternalGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = newGroupApiKey.trim();
    const rawBase = newGroupEngine === 'custom_openai' ? newGroupBaseUrl.trim() : undefined;
    let title = newGroupTitle.trim();

    let previewModels = newTokenPreview?.models;
    let previewQuota = newTokenPreview?.quota;
    let resolvedBase = newTokenPreview?.normalizedBase || rawBase;

    // If user pasted an API key without clicking Check first, auto-inspect on submit!
    if (key && !newTokenPreview) {
      setIsCheckingNewToken(true);
      setNewTokenError(null);
      const res = await inspectAIKeyToken({
        engine: newGroupEngine,
        baseUrl: rawBase,
        apiKey: key,
      });
      setIsCheckingNewToken(false);
      if (res.success) {
        previewModels = res.models || [];
        previewQuota = res.quota ? { ...res.quota, checkedAt: Date.now() } : undefined;
        resolvedBase = res.normalized_base || rawBase;
        if (!title && previewQuota?.name) {
          title = previewQuota.name;
        }
      } else if (!title) {
        setNewTokenError(res.error || 'Token check failed.');
        return;
      }
    }

    if (!title) return;

    const autoAddedChildren =
      previewModels && previewModels.length > 0 && previewModels.length <= 8
        ? previewModels.map((m) => ({
            id: m.id,
            name: m.name || m.id,
            purpose: m.purpose || ('text' as RunwareModelPurpose),
            active: true,
          }))
        : [];

    const updated = addCustomAIModelGroup({
      title,
      engine: newGroupEngine,
      baseUrl: resolvedBase,
      apiKey: key || undefined,
      models: autoAddedChildren,
      discoveredModels: previewModels,
      quotaInfo: previewQuota,
    });
    const createdGroup = updated[updated.length - 1];
    if (createdGroup && previewModels && previewModels.length > 8) {
      setGroupPickerOpenMap((prev) => ({ ...prev, [createdGroup.id]: true }));
    }
    setExtGroups(updated);
    setNewGroupTitle('');
    setNewGroupBaseUrl('');
    setNewGroupApiKey('');
    setNewTokenPreview(null);
    setNewTokenError(null);
    showToast(
      previewModels && previewModels.length > 0
        ? `Added "${title}" (${previewModels.length} models loaded from token)`
        : `Added AI main title "${title}"`
    );
  };

  const handleSyncGroupToken = async (group: CustomAIModelGroup) => {
    const key = group.apiKey?.trim() || providers.find((p) => p.provider === group.engine)?.apiKey?.trim() || '';
    if (!key) {
      setGroupErrorMap((prev) => ({ ...prev, [group.id]: 'No API key set on this Main Title or API Keys tab.' }));
      return;
    }
    setGroupCheckingMap((prev) => ({ ...prev, [group.id]: true }));
    setGroupErrorMap((prev) => ({ ...prev, [group.id]: null }));
    const res = await inspectAIKeyToken({
      engine: group.engine,
      baseUrl: group.baseUrl,
      apiKey: key,
    });
    setGroupCheckingMap((prev) => ({ ...prev, [group.id]: false }));
    if (!res.success) {
      setGroupErrorMap((prev) => ({ ...prev, [group.id]: res.error || 'Failed to check token.' }));
      return;
    }
    const loadedModels = res.models || [];
    const quotaObj: AIKeyQuotaInfo | undefined = res.quota
      ? { ...res.quota, checkedAt: Date.now() }
      : undefined;

    let updated = updateCustomAIModelGroup(group.id, {
      ...(res.normalized_base && group.engine === 'custom_openai' ? { baseUrl: res.normalized_base } : {}),
      discoveredModels: loadedModels,
      ...(quotaObj ? { quotaInfo: quotaObj } : {}),
    });
    if ((group.models || []).length === 0 && loadedModels.length > 0 && loadedModels.length <= 8) {
      updated = addMultipleChildrenToCustomAIGroup(group.id, loadedModels);
    } else if (loadedModels.length > 0) {
      setGroupPickerOpenMap((prev) => ({ ...prev, [group.id]: true }));
    }
    setExtGroups(updated);
    showToast(`Synced ${group.title}: ${loadedModels.length} models & quota updated`);
  };

  const handleAddExternalChild = (e: React.FormEvent, groupId: string, groupTitle: string) => {
    e.preventDefault();
    const draft = childDrafts[groupId] || { id: '', name: '', purpose: 'text' };
    const cleanId = draft.id.trim();
    if (!cleanId) return;
    const cleanName = draft.name.trim() || cleanId;
    const updated = addChildToCustomAIGroup(groupId, {
      id: cleanId,
      name: cleanName,
      purpose: draft.purpose || 'text',
    });
    setExtGroups(updated);
    setChildDrafts((prev) => ({
      ...prev,
      [groupId]: { id: '', name: '', purpose: draft.purpose || 'text' },
    }));
    showToast(`Added "${cleanName}" under ${groupTitle}`);
  };

  const toggleShowKey = (id: string) => {
    setShowKeys((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleStartEdit = (prov: AIProviderConfig) => {
    setEditingKeyId(prov.id);
    setTempKeyValues((prev) => ({ ...prev, [prov.id]: prov.apiKey || '' }));
  };

  const handleToggleProviderActive = (prov: AIProviderConfig, val: boolean) => {
    const updated: AIProviderConfig = {
      ...prov,
      enabled: val,
      status: val ? 'active' : 'warning',
    };
    saveAIProvider(updated);
    setProviders(getAIProviders());
    showToast(`${prov.name} ${val ? 'enabled' : 'disabled'} for workflow models`);
  };

  const handleSaveKey = (prov: AIProviderConfig) => {
    const val = tempKeyValues[prov.id] !== undefined ? tempKeyValues[prov.id].trim() : prov.apiKey;
    const updated: AIProviderConfig = {
      ...prov,
      apiKey: val,
      status: (val ? 'active' : 'warning') as 'active' | 'warning',
      statusMessage: val ? 'Configured & Active' : 'API Key Required',
    };
    saveAIProvider(updated);
    setProviders(getAIProviders());
    setEditingKeyId(null);
    setSavedFeedback(`Saved ${prov.name} API Key`);
    setTimeout(() => setSavedFeedback(null), 2500);
  };

  const [showClearLogsModal, setShowClearLogsModal] = useState(false);

  const handleClearLogs = () => {
    setShowClearLogsModal(true);
  };

  const handleConfirmClearLogs = () => {
    clearAIHistory();
    setHistory([]);
    setShowClearLogsModal(false);
  };

  return (
    <div
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-color)',
        borderRadius: '0.875rem',
        overflow: 'hidden',
        boxShadow: 'var(--shadow-sm)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Clean Card Header */}
      <div
        style={{
          padding: '1.125rem 1.375rem',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '1rem',
          backgroundColor: 'var(--bg-secondary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '0.5rem',
              backgroundColor: 'rgba(59, 130, 246, 0.15)',
              border: '1px solid rgba(59, 130, 246, 0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--accent-primary, #3B82F6)',
              fontSize: '1.25rem',
              flexShrink: 0,
            }}
          >
            <FiCpu />
          </div>
          <div>
            <h3 style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              AI Models & Provider Setup
            </h3>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Configure provider credentials, workflow node routing, and execution telemetry
            </span>
          </div>
        </div>

        {/* Segment Switcher */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '2px',
            padding: '3px',
            borderRadius: '0.5rem',
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
          }}
        >
          <button
            type="button"
            onClick={() => setActiveSubTab('credentials')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.375rem',
              height: '36px',
              padding: '0 0.875rem',
              borderRadius: '0.5rem',
              border: 'none',
              backgroundColor: activeSubTab === 'credentials' ? 'var(--accent-primary, #3B82F6)' : 'transparent',
              color: activeSubTab === 'credentials' ? '#FFFFFF' : 'var(--text-secondary)',
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.12s ease',
            }}
          >
            <FiKey size={13} />
            <span>API Keys</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('routing')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.375rem',
              height: '36px',
              padding: '0 0.875rem',
              borderRadius: '0.5rem',
              border: 'none',
              backgroundColor: activeSubTab === 'routing' ? 'var(--accent-primary, #3B82F6)' : 'transparent',
              color: activeSubTab === 'routing' ? '#FFFFFF' : 'var(--text-secondary)',
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.12s ease',
            }}
          >
            <FiSliders size={13} />
            <span>Model Routing</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('history')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.375rem',
              height: '36px',
              padding: '0 0.875rem',
              borderRadius: '0.5rem',
              border: 'none',
              backgroundColor: activeSubTab === 'history' ? 'var(--accent-primary, #3B82F6)' : 'transparent',
              color: activeSubTab === 'history' ? '#FFFFFF' : 'var(--text-secondary)',
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.12s ease',
            }}
          >
            <FiClock size={13} />
            <span>Execution Logs</span>
          </button>
        </div>
      </div>

      {savedFeedback && (
        <div
          style={{
            padding: '0.5rem 1.375rem',
            backgroundColor: 'rgba(16, 185, 129, 0.1)',
            borderBottom: '1px solid rgba(16, 185, 129, 0.2)',
            color: '#10B981',
            fontSize: '0.75rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
          }}
        >
          <FiCheckCircle size={14} />
          <span>{savedFeedback}</span>
        </div>
      )}

      {/* Sub-Tab 1: API Keys & Credentials */}
      {activeSubTab === 'credentials' && (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {/* Row 1: Google Gemini AI */}
          {(() => {
            const gemini = providers.find((p) => p.provider === 'google_ai') || {
              id: 'prov-google',
              name: 'Google AI (Gemini)',
              provider: 'google_ai',
              apiKey: '',
              status: 'active',
            };
            const isEditing = editingKeyId === gemini.id;
            const isVisible = showKeys[gemini.id];
            const currentVal = isEditing ? (tempKeyValues[gemini.id] ?? gemini.apiKey) : gemini.apiKey;
            const hasKey = Boolean(gemini.apiKey && gemini.apiKey.trim().length > 0);
            const isGeminiEnabled = gemini.enabled !== undefined ? Boolean(gemini.enabled) : hasKey;

            return (
              <div
                style={{
                  padding: '1.25rem 1.375rem',
                  borderBottom: '1px solid var(--border-color)',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: '1.25rem',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: '1 1 300px', minWidth: '240px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                    <SiGooglegemini style={{ color: '#8B5CF6', fontSize: '1.1rem' }} />
                    <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                      Google Gemini AI
                    </span>
                    <span
                      style={{
                        fontSize: '0.6875rem',
                        fontWeight: 600,
                        padding: '1px 8px',
                        borderRadius: '999px',
                        backgroundColor: isGeminiEnabled ? 'rgba(16, 185, 129, 0.12)' : 'rgba(234, 179, 8, 0.12)',
                        color: isGeminiEnabled ? '#10B981' : '#EAB308',
                      }}
                    >
                      ● {isGeminiEnabled ? (hasKey ? 'Active' : 'Active (.env)') : 'Disabled'}
                    </span>
                  </div>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.4 }}>
                    Powers automated dual-language listing copywriting, condo name extraction, and SEO formatting.
                  </p>
                </div>

                <div style={{ flex: '1 1 340px', maxWidth: '480px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
                    <ToggleSwitch
                      checked={isGeminiEnabled}
                      onChange={(val) => handleToggleProviderActive(gemini as AIProviderConfig, val)}
                      size="sm"
                      activeColor="#10B981"
                    />
                    <div style={{ position: 'relative', flex: 1 }}>
                      <input
                        type={isVisible ? 'text' : 'password'}
                        disabled={!isEditing}
                        value={currentVal || (isEditing ? '' : '••••••••••••••••••••••••••••••••')}
                        onChange={(e) => setTempKeyValues((prev) => ({ ...prev, [gemini.id]: e.target.value }))}
                        placeholder="AIzaSy... (Gemini API Key)"
                        style={{
                          width: '100%',
                          padding: '0.45rem 2.25rem 0.45rem 0.75rem',
                          borderRadius: '0.375rem',
                          border: isEditing ? '1px solid var(--accent-primary, #3B82F6)' : '1px solid var(--border-color)',
                          backgroundColor: isEditing ? 'var(--bg-surface)' : 'var(--bg-secondary)',
                          color: 'var(--text-primary)',
                          fontSize: '0.8125rem',
                          fontFamily: 'monospace',
                          boxSizing: 'border-box',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => toggleShowKey(gemini.id)}
                        style={{
                          position: 'absolute',
                          right: '8px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          color: 'var(--text-muted)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          padding: 0,
                        }}
                      >
                        {isVisible ? <FiEyeOff size={14} /> : <FiEye size={14} />}
                      </button>
                    </div>

                    {isEditing ? (
                      <button
                        type="button"
                        onClick={() => handleSaveKey(gemini as AIProviderConfig)}
                        style={{
                          height: '36px',
                          padding: '0 1rem',
                          borderRadius: '0.5rem',
                          backgroundColor: 'var(--accent-primary, #3B82F6)',
                          color: '#FFFFFF',
                          border: 'none',
                          fontSize: '0.8125rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                        }}
                      >
                        <FiCheck size={13} />
                        <span>Save</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleStartEdit(gemini as AIProviderConfig)}
                        style={{
                          height: '36px',
                          padding: '0 1rem',
                          borderRadius: '0.5rem',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          border: '1px solid var(--border-color)',
                          fontSize: '0.8125rem',
                          fontWeight: 500,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        Edit
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Row 2: Runware AI */}
          {(() => {
            const runware = providers.find((p) => p.provider === 'runware_ai') || {
              id: 'prov-runware',
              name: 'Runware AI',
              provider: 'runware_ai',
              apiKey: '',
              status: 'active',
            };
            const isEditing = editingKeyId === runware.id;
            const isVisible = showKeys[runware.id];
            const currentVal = isEditing ? (tempKeyValues[runware.id] ?? runware.apiKey) : runware.apiKey;
            const isRunwareEnabled = runware.enabled !== undefined ? Boolean(runware.enabled) : true;

            return (
              <div
                style={{
                  padding: '1.25rem 1.375rem',
                  borderBottom: '1px solid var(--border-color)',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: '1.25rem',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: '1 1 300px', minWidth: '240px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                    <FiZap style={{ color: '#10B981', fontSize: '1.1rem' }} />
                    <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                      Runware AI GPU
                    </span>
                    <span
                      style={{
                        fontSize: '0.6875rem',
                        fontWeight: 600,
                        padding: '1px 8px',
                        borderRadius: '999px',
                        backgroundColor: isRunwareEnabled ? 'rgba(16, 185, 129, 0.12)' : 'rgba(148, 163, 184, 0.15)',
                        color: isRunwareEnabled ? '#10B981' : 'var(--text-muted)',
                      }}
                    >
                      ● {isRunwareEnabled ? `Active (${(runware as AIProviderConfig).balance || '$19.81'} Balance)` : 'Disabled'}
                    </span>
                  </div>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.4 }}>
                    Accelerated GPU infrastructure for Text/LLM Copywriting, SDXL Realism, FLUX.1 staging, and upscaling.
                  </p>
                </div>

                <div style={{ flex: '1 1 340px', maxWidth: '480px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
                    <ToggleSwitch
                      checked={isRunwareEnabled}
                      onChange={(val) => handleToggleProviderActive(runware as AIProviderConfig, val)}
                      size="sm"
                      activeColor="#10B981"
                    />
                    <div style={{ position: 'relative', flex: 1 }}>
                      <input
                        type={isVisible ? 'text' : 'password'}
                        disabled={!isEditing}
                        value={currentVal || (isEditing ? '' : '••••••••••••••••••••••••••••••••')}
                        onChange={(e) => setTempKeyValues((prev) => ({ ...prev, [runware.id]: e.target.value }))}
                        placeholder="Runware API Key"
                        style={{
                          width: '100%',
                          padding: '0.45rem 2.25rem 0.45rem 0.75rem',
                          borderRadius: '0.375rem',
                          border: isEditing ? '1px solid var(--accent-primary, #3B82F6)' : '1px solid var(--border-color)',
                          backgroundColor: isEditing ? 'var(--bg-surface)' : 'var(--bg-secondary)',
                          color: 'var(--text-primary)',
                          fontSize: '0.8125rem',
                          fontFamily: 'monospace',
                          boxSizing: 'border-box',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => toggleShowKey(runware.id)}
                        style={{
                          position: 'absolute',
                          right: '8px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          color: 'var(--text-muted)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          padding: 0,
                        }}
                      >
                        {isVisible ? <FiEyeOff size={14} /> : <FiEye size={14} />}
                      </button>
                    </div>

                    {isEditing ? (
                      <button
                        type="button"
                        onClick={() => handleSaveKey(runware as AIProviderConfig)}
                        style={{
                          height: '36px',
                          padding: '0 1rem',
                          borderRadius: '0.5rem',
                          backgroundColor: 'var(--accent-primary, #3B82F6)',
                          color: '#FFFFFF',
                          border: 'none',
                          fontSize: '0.8125rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                        }}
                      >
                        <FiCheck size={13} />
                        <span>Save</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleStartEdit(runware as AIProviderConfig)}
                        style={{
                          height: '36px',
                          padding: '0 1rem',
                          borderRadius: '0.5rem',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          border: '1px solid var(--border-color)',
                          fontSize: '0.8125rem',
                          fontWeight: 500,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        Edit
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Row 3: OpenAI ChatGPT */}
          <div
            style={{
              padding: '1.25rem 1.375rem',
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: '1.25rem',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: '1 1 300px', minWidth: '240px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                <TbBrandOpenai style={{ color: '#10A37F', fontSize: '1.15rem' }} />
                <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  OpenAI ChatGPT (Browser Agent)
                </span>
                <span
                  style={{
                    fontSize: '0.6875rem',
                    fontWeight: 600,
                    padding: '1px 8px',
                    borderRadius: '999px',
                    backgroundColor: 'rgba(16, 185, 129, 0.12)',
                    color: '#10B981',
                  }}
                >
                  ● Active Session
                </span>
              </div>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.4 }}>
                Directly connected via BoltHaven Chrome Profile Companion. Runs ChatGPT Plus/Pro worker tabs with zero API billing costs.
              </p>
            </div>

            <div style={{ flex: '1 1 340px', maxWidth: '440px', display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  fontSize: '0.75rem',
                  color: 'var(--text-secondary)',
                  padding: '0.45rem 0.875rem',
                  borderRadius: '0.375rem',
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <FiShield style={{ color: '#10B981' }} />
                <span>Managed by Mac Companion (Port 9224)</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tab 2: Model Routing Preferences */}
      {activeSubTab === 'routing' && (
        <div style={{ padding: '1.25rem 1.375rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Setting 1: Copywriting */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingBottom: '1rem',
              borderBottom: '1px solid var(--border-color)',
              flexWrap: 'wrap',
              gap: '0.75rem',
            }}
          >
            <div>
              <strong style={{ fontSize: '0.8125rem', color: 'var(--text-primary)', display: 'block' }}>
                Facebook Listing Copywriter & Translation
              </strong>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Assigned to General AI Processor node for Facebook post description generation
              </span>
            </div>
            <Select
              width="310px"
              height="36px"
              value={copywriterModel}
              onChange={(val) => {
                const extMatch = findCustomAIModelById(val, true);
                const isRw =
                  !extMatch &&
                  (RUNWARE_TEXT_LLM_CATALOG.some((m) => m.id === val) ||
                    customModels.some((m) => m.id === val && (m.purpose === 'text' || m.purpose === 'all')));
                setCopywriterModel(val);
                saveModelRoutingPrefs({
                  copywriterModel: val,
                  copywriterProvider: extMatch ? extMatch.group.engine : isRw ? 'runware_ai' : val.startsWith('gpt-') ? 'openai' : 'google_ai',
                });
                showToast('Copywriter model routing saved');
              }}
              options={[
                ...(isAIProviderActive('runware_ai')
                  ? [
                      ...(customModels.some((m) => m.active !== false && m.purpose === 'text')
                        ? [
                            {
                              label: 'Custom Runware Text Models (Active)',
                              options: customModels
                                .filter((m) => m.active !== false && m.purpose === 'text')
                                .map((m) => ({ value: m.id, label: `${m.name} (${m.id})` })),
                            },
                          ]
                        : []),
                      {
                        label: 'Runware AI Text Models (Active Credit)',
                        options: RUNWARE_TEXT_LLM_CATALOG.map((m) => ({
                          value: m.id,
                          label: m.name,
                        })),
                      },
                    ]
                  : []),
                ...extGroups
                  .filter((g) => g.active !== false && (g.models || []).some((m) => m.active !== false && (m.purpose === 'text' || m.purpose === 'all')))
                  .map((g) => ({
                    label: g.title,
                    options: (g.models || [])
                      .filter((m) => m.active !== false && (m.purpose === 'text' || m.purpose === 'all'))
                      .map((m) => ({ value: m.id, label: m.name === m.id ? m.id : `${m.name} (${m.id})` })),
                  })),
                ...(isAIProviderActive('google_ai')
                  ? [
                      {
                        label: 'Google Gemini Direct',
                        options: [
                          { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
                          { value: 'gemini-flash-latest', label: 'Gemini Flash (Ultra Fast)' },
                          { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash' },
                          { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro (Deep Reasoning)' },
                        ],
                      },
                    ]
                  : []),
              ]}
            />
          </div>

          {/* Setting 2: Image Staging & Retouching */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingBottom: '1rem',
              borderBottom: '1px solid var(--border-color)',
              flexWrap: 'wrap',
              gap: '0.75rem',
            }}
          >
            <div>
              <strong style={{ fontSize: '0.8125rem', color: 'var(--text-primary)', display: 'block' }}>
                Image Staging & Enhancement Model
              </strong>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Default model assigned to automated photo enhancement steps
              </span>
            </div>
            <Select
              width="310px"
              height="36px"
              value={imageEnhanceModel}
              onChange={(val) => {
                setImageEnhanceModel(val);
                saveModelRoutingPrefs({ imageEnhanceModel: val });
                showToast('Image enhancement model routing saved');
              }}
              options={[
                {
                  label: 'Built-in Models',
                  options: [
                    { value: 'runware:100@1', label: 'SDXL Realism (Runware - ~1.4s)' },
                    { value: 'runware:101@1', label: 'FLUX.1 Schnell (Runware - ~0.8s)' },
                    { value: 'runware:102@1', label: 'FLUX.1 Dev (Runware - ~2.2s)' },
                    { value: 'runware:upscale', label: 'Runware Upscale & Restore (2x)' },
                  ],
                },
                ...(customModels.some((m) => m.active !== false && (m.purpose === 'enhance' || m.purpose === 'upscale' || m.purpose === 'all'))
                  ? [
                      {
                        label: 'Custom Runware Models',
                        options: customModels
                          .filter((m) => m.active !== false && (m.purpose === 'enhance' || m.purpose === 'upscale' || m.purpose === 'all'))
                          .map((m) => ({ value: m.id, label: `${m.name} (${m.id})` })),
                      },
                    ]
                  : []),
                ...extGroups
                  .filter((g) => g.active !== false)
                  .map((g) => ({
                    label: `${g.title} (Parent Provider)`,
                    options: [
                      { value: `extgroup:${g.id}`, label: `Auto — Check ${g.title} Image Models` },
                      ...getCustomExternalImageModelsForGroup(g).map((m) => ({
                        value: m.id,
                        label: m.name === m.id ? m.id : `${m.name} (${m.id})`,
                      })),
                    ],
                  })),
              ]}
            />
          </div>

          {/* Setting 3: Hero Image Generator */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.75rem',
            }}
          >
            <div>
              <strong style={{ fontSize: '0.8125rem', color: 'var(--text-primary)', display: 'block' }}>
                Facebook Hero Image Generator
              </strong>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Default generator used for composite condo hero cards
              </span>
            </div>
            <Select
              width="310px"
              height="36px"
              value={heroModel}
              onChange={(val) => {
                setHeroModel(val);
                saveModelRoutingPrefs({ heroModel: val });
                showToast('Hero image generator routing saved');
              }}
              options={[
                {
                  label: 'Built-in Generators',
                  options: [
                    { value: 'chatgpt_browser', label: 'ChatGPT Pro (Chrome Browser Agent)' },
                    { value: 'runware:101@1', label: 'FLUX.1 Schnell (Runware)' },
                    { value: 'runware:100@1', label: 'SDXL Realism (Runware)' },
                  ],
                },
                ...(customModels.some((m) => m.active !== false && (m.purpose === 'hero' || m.purpose === 'all'))
                  ? [
                      {
                        label: 'Custom Runware Models',
                        options: customModels
                          .filter((m) => m.active !== false && (m.purpose === 'hero' || m.purpose === 'all'))
                          .map((m) => ({ value: m.id, label: `${m.name} (${m.id})` })),
                      },
                    ]
                  : []),
                ...extGroups
                  .filter((g) => g.active !== false)
                  .map((g) => ({
                    label: `${g.title} (Parent Provider)`,
                    options: [
                      { value: `extgroup:${g.id}`, label: `Auto — Check ${g.title} Image Models` },
                      ...getCustomExternalImageModelsForGroup(g)
                        .filter((m) => m.purpose === 'hero' || m.purpose === 'all')
                        .map((m) => ({
                          value: m.id,
                          label: m.name === m.id ? m.id : `${m.name} (${m.id})`,
                        })),
                    ],
                  })),
              ]}
            />
          </div>

          {/* Dynamic Custom Runware Models Card */}
          <div
            style={{
              marginTop: '0.25rem',
              padding: '1.125rem',
              borderRadius: '0.75rem',
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <strong style={{ fontSize: '0.84375rem', color: 'var(--text-primary)' }}>
                    Custom Runware AI Models
                  </strong>
                  <span
                    style={{
                      fontSize: '0.6875rem',
                      fontWeight: 600,
                      padding: '0.125rem 0.5rem',
                      borderRadius: '9999px',
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {customModels.length} Added
                  </span>
                </div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.2rem' }}>
                  Add any Runware AIR Model ID (e.g. <code style={{ fontSize: '0.72rem' }}>google-gemini-3-5-flash</code> for Text/LLM or <code style={{ fontSize: '0.72rem' }}>topazlabs:wonder@3.5</code> for Image) to make it selectable across workflows.
                </span>
              </div>
            </div>

            <form
              onSubmit={handleAddCustomModel}
              style={{
                display: 'grid',
                gridTemplateColumns: isMobile ? '1fr' : 'minmax(180px, 1.2fr) minmax(160px, 1fr) 170px auto',
                gap: '0.625rem',
                alignItems: 'end',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Runware Model ID
                </label>
                <input
                  type="text"
                  placeholder="google-gemini-3-5-flash or topazlabs:wonder@3.5"
                  value={newModelId}
                  onChange={(e) => setNewModelId(e.target.value)}
                  style={{
                    height: '36px',
                    padding: '0 0.75rem',
                    borderRadius: '0.5rem',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '0.8125rem',
                    fontFamily: 'monospace',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Display Name
                </label>
                <input
                  type="text"
                  placeholder="Runware Gemini 3.5 Flash"
                  value={newModelName}
                  onChange={(e) => setNewModelName(e.target.value)}
                  style={{
                    height: '36px',
                    padding: '0 0.75rem',
                    borderRadius: '0.5rem',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '0.8125rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Purpose
                </label>
                <Select
                  width={isMobile ? '100%' : '170px'}
                  height="36px"
                  isSearchable={false}
                  value={newModelPurpose}
                  onChange={(val) => {
                    const p = val as RunwareModelPurpose;
                    setNewModelPurpose(p);
                    setNewModelTaskType(p === 'upscale' ? 'upscale' : p === 'text' ? 'textInference' : 'auto');
                  }}
                  options={[
                    { value: 'text', label: 'Text / Prompt AI (LLM)' },
                    { value: 'all', label: 'All Image Tasks' },
                    { value: 'enhance', label: 'Image Enhance' },
                    { value: 'upscale', label: 'Upscale & Restore' },
                    { value: 'hero', label: 'Hero Image Gen' },
                  ]}
                />
              </div>

              <button
                type="submit"
                disabled={!newModelId.trim()}
                style={{
                  height: '36px',
                  padding: '0 1rem',
                  borderRadius: '0.5rem',
                  border: newModelId.trim() ? '1px solid var(--accent-primary, #3B82F6)' : '1px solid var(--border-color)',
                  backgroundColor: newModelId.trim() ? 'var(--accent-primary, #3B82F6)' : 'var(--bg-surface)',
                  color: newModelId.trim() ? '#FFFFFF' : 'var(--text-muted)',
                  fontSize: '0.8125rem',
                  fontWeight: 600,
                  cursor: newModelId.trim() ? 'pointer' : 'not-allowed',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  whiteSpace: 'nowrap',
                }}
              >
                <FiPlus size={14} />
                <span>Add Model</span>
              </button>
            </form>

            {customModels.length > 0 && (
              <div
                style={{
                  borderRadius: '0.5rem',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-surface)',
                  overflow: 'hidden',
                }}
              >
                {customModels.map((m, idx) => (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.75rem',
                      padding: '0.625rem 0.875rem',
                      borderBottom: idx < customModels.length - 1 ? '1px solid var(--border-color)' : 'none',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexWrap: 'wrap', minWidth: 0 }}>
                      <FiZap size={13} style={{ color: '#10B981', flexShrink: 0 }} />
                      <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {m.name}
                      </span>
                      <code
                        style={{
                          fontSize: '0.75rem',
                          padding: '0.125rem 0.45rem',
                          borderRadius: '0.3125rem',
                          backgroundColor: 'var(--bg-secondary)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {m.id}
                      </code>
                      <span
                        style={{
                          fontSize: '0.6875rem',
                          fontWeight: 600,
                          padding: '0.125rem 0.5rem',
                          borderRadius: '9999px',
                          backgroundColor: 'var(--accent-primary-alpha)',
                          color: 'var(--accent-primary)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.03em',
                        }}
                      >
                        {m.purpose === 'all' ? 'All Image' : m.purpose === 'text' ? 'Text LLM' : m.purpose}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexShrink: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: m.active !== false ? '#10B981' : 'var(--text-muted)' }}>
                          {m.active !== false ? 'Active' : 'Off'}
                        </span>
                        <ToggleSwitch
                          checked={m.active !== false}
                          onChange={(val) => {
                            const updated = toggleCustomRunwareModelActive(m.id, val);
                            setCustomModels(updated);
                            showToast(`${m.name} ${val ? 'enabled' : 'disabled'}`);
                          }}
                          size="sm"
                          activeColor="#10B981"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomModel(m.id)}
                        title={`Remove ${m.name}`}
                        style={{
                          height: '32px',
                          padding: '0 0.75rem',
                          borderRadius: '0.5rem',
                          border: '1px solid var(--border-color)',
                          backgroundColor: 'var(--bg-secondary)',
                          color: 'var(--text-secondary)',
                          fontSize: '0.75rem',
                          fontWeight: 500,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          flexShrink: 0,
                        }}
                      >
                        <FiTrash2 size={13} />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Dynamic Custom Non-Runware AI Models (Main Title -> Child Models) */}
          <div
            style={{
              padding: '1.125rem',
              borderRadius: '0.75rem',
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <strong style={{ fontSize: '0.84375rem', color: 'var(--text-primary)' }}>
                    Custom External AI Models (Non-Runware)
                  </strong>
                  <span
                    style={{
                      fontSize: '0.6875rem',
                      fontWeight: 600,
                      padding: '0.125rem 0.5rem',
                      borderRadius: '9999px',
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {extGroups.length} Main {extGroups.length === 1 ? 'Title' : 'Titles'} · {extGroups.reduce((sum, g) => sum + (g.models?.length || 0), 0)} Models
                  </span>
                </div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.2rem' }}>
                  Add any non-Runware provider Main Title (e.g. OpenAI, Google Gemini, Anthropic Claude, OpenRouter) and organize child AI models under it.
                </span>
              </div>
            </div>

            {/* Form to create a new Main Title group */}
            <form
              onSubmit={handleAddExternalGroup}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.625rem',
              }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isMobile ? '1fr' : 'minmax(200px, 1.3fr) 200px auto',
                  gap: '0.625rem',
                  alignItems: 'end',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Main Title (Provider / Group Name)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. OpenAI Direct, Google Gemini, Claude API..."
                    value={newGroupTitle}
                    onChange={(e) => setNewGroupTitle(e.target.value)}
                    style={{
                      height: '36px',
                      padding: '0 0.75rem',
                      borderRadius: '0.5rem',
                      border: '1px solid var(--border-color)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '0.8125rem',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    API Engine
                  </label>
                  <Select
                    width={isMobile ? '100%' : '200px'}
                    height="36px"
                    isSearchable={false}
                    value={newGroupEngine}
                    onChange={(val) => setNewGroupEngine(val as ExternalAIEngine)}
                    options={[
                      { value: 'openai', label: 'OpenAI API' },
                      { value: 'google_ai', label: 'Google Gemini API' },
                      { value: 'laozhang_ai', label: 'LaoZhang AI Relay' },
                      { value: 'custom_openai', label: 'Custom OpenAI-Compatible' },
                    ]}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <button
                    type="button"
                    disabled={!newGroupApiKey.trim() || isCheckingNewToken}
                    onClick={handleCheckNewToken}
                    style={{
                      height: '36px',
                      padding: '0 0.875rem',
                      borderRadius: '0.5rem',
                      border: '1px solid var(--border-color)',
                      backgroundColor: 'var(--bg-surface)',
                      color: newGroupApiKey.trim() ? 'var(--text-primary)' : 'var(--text-muted)',
                      fontSize: '0.78125rem',
                      fontWeight: 600,
                      cursor: newGroupApiKey.trim() && !isCheckingNewToken ? 'pointer' : 'not-allowed',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <FiRefreshCw size={13} />
                    <span>{isCheckingNewToken ? 'Checking...' : 'Check Token'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={(!newGroupTitle.trim() && !newGroupApiKey.trim()) || isCheckingNewToken}
                    style={{
                      height: '36px',
                      padding: '0 1rem',
                      borderRadius: '0.5rem',
                      border: (newGroupTitle.trim() || newGroupApiKey.trim()) ? '1px solid var(--accent-primary, #3B82F6)' : '1px solid var(--border-color)',
                      backgroundColor: (newGroupTitle.trim() || newGroupApiKey.trim()) ? 'var(--accent-primary, #3B82F6)' : 'var(--bg-surface)',
                      color: (newGroupTitle.trim() || newGroupApiKey.trim()) ? '#FFFFFF' : 'var(--text-muted)',
                      fontSize: '0.8125rem',
                      fontWeight: 600,
                      cursor: (newGroupTitle.trim() || newGroupApiKey.trim()) && !isCheckingNewToken ? 'pointer' : 'not-allowed',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.375rem',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <FiPlus size={14} />
                    <span>Add Main Title</span>
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isMobile ? '1fr' : (newGroupEngine === 'custom_openai' ? 'minmax(200px, 1.1fr) minmax(180px, 1fr)' : '1fr'),
                  gap: '0.625rem',
                }}
              >
                {newGroupEngine === 'custom_openai' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                      <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Base URL (or paste /key URL)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setNewGroupBaseUrl('https://api.xpiki.com');
                          if (!newGroupTitle.trim()) setNewGroupTitle('XPIKI AI');
                        }}
                        style={{
                          border: '1px solid var(--border-color)',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--accent-primary)',
                          borderRadius: '9999px',
                          padding: '1px 8px',
                          fontSize: '0.65rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Use XPIKI (api.xpiki.com)
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="https://api.xpiki.com or https://openrouter.ai/api/v1"
                      value={newGroupBaseUrl}
                      onChange={(e) => {
                        setNewGroupBaseUrl(e.target.value);
                        setNewTokenPreview(null);
                      }}
                      style={{
                        height: '34px',
                        padding: '0 0.75rem',
                        borderRadius: '0.5rem',
                        border: '1px solid var(--border-color)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                        fontSize: '0.78125rem',
                        fontFamily: 'monospace',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    API Key / Token (Optional — auto-loads models &amp; quota)
                  </label>
                  <input
                    type="password"
                    placeholder="sk-... / AIza..."
                    value={newGroupApiKey}
                    onChange={(e) => {
                      setNewGroupApiKey(e.target.value);
                      setNewTokenPreview(null);
                    }}
                    style={{
                      height: '34px',
                      padding: '0 0.75rem',
                      borderRadius: '0.5rem',
                      border: '1px solid var(--border-color)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '0.78125rem',
                      fontFamily: 'monospace',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              {newTokenError && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    padding: '0.5rem 0.75rem',
                    borderRadius: '0.5rem',
                    backgroundColor: 'rgba(239, 68, 68, 0.1)',
                    border: '1px solid rgba(239, 68, 68, 0.25)',
                    color: '#EF4444',
                    fontSize: '0.75rem',
                  }}
                >
                  <FiAlertCircle size={13} />
                  <span>{newTokenError}</span>
                </div>
              )}

              {newTokenPreview && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '0.5rem',
                    backgroundColor: 'rgba(16, 185, 129, 0.1)',
                    border: '1px solid rgba(16, 185, 129, 0.25)',
                    color: '#10B981',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <FiCheckCircle size={14} />
                    <span>
                      Token Verified • {newTokenPreview.models.length} models loaded
                      {newTokenPreview.quota?.quota_limit !== undefined
                        ? ` • ${formatCompactNumber(Math.max(0, (newTokenPreview.quota.quota_limit || 0) - (newTokenPreview.quota.quota_used || 0)))} / ${formatCompactNumber(newTokenPreview.quota.quota_limit)} quota left`
                        : ''}
                      {newTokenPreview.quota?.expires_at
                        ? ` • ${formatRemainingCountdown(newTokenPreview.quota.expires_at).daysText}`
                        : ''}
                    </span>
                  </div>
                  <span style={{ fontSize: '0.7rem', opacity: 0.85 }}>Click "Add Main Title" to save &amp; select child models</span>
                </div>
              )}
            </form>

            {/* List of Main Title Groups and their Child AI Models */}
            {extGroups.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {extGroups.map((group) => {
                  const draft = childDrafts[group.id] || { id: '', name: '', purpose: 'text' as RunwareModelPurpose };
                  const engineLabel =
                    group.engine === 'google_ai'
                      ? 'GOOGLE GEMINI'
                      : group.engine === 'openai'
                      ? 'OPENAI'
                      : group.engine === 'laozhang_ai'
                      ? 'LAOZHANG RELAY'
                      : 'CUSTOM API';

                  return (
                    <div
                      key={group.id}
                      style={{
                        borderRadius: '0.625rem',
                        border: '1px solid var(--border-color)',
                        backgroundColor: 'var(--bg-surface)',
                        overflow: 'hidden',
                      }}
                    >
                      {/* Main Title Group Header */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.75rem',
                          padding: '0.75rem 0.875rem',
                          backgroundColor: 'var(--bg-secondary)',
                          borderBottom: '1px solid var(--border-color)',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', minWidth: 0 }}>
                          <FiCpu size={14} style={{ color: 'var(--accent-primary, #3B82F6)', flexShrink: 0 }} />
                          <strong style={{ fontSize: '0.84375rem', color: 'var(--text-primary)' }}>
                            {group.title}
                          </strong>
                          <span
                            style={{
                              fontSize: '0.65rem',
                              fontWeight: 700,
                              padding: '0.125rem 0.45rem',
                              borderRadius: '9999px',
                              backgroundColor: 'var(--accent-primary-alpha)',
                              color: 'var(--accent-primary)',
                              letterSpacing: '0.03em',
                            }}
                          >
                            {engineLabel}
                          </span>
                          {group.baseUrl && (
                            <code
                              style={{
                                fontSize: '0.6875rem',
                                padding: '0.1rem 0.4rem',
                                borderRadius: '0.25rem',
                                backgroundColor: 'var(--bg-surface)',
                                border: '1px solid var(--border-color)',
                                color: 'var(--text-muted)',
                              }}
                            >
                              {group.baseUrl}
                            </code>
                          )}
                          {group.apiKey && (
                            <span
                              style={{
                                fontSize: '0.65rem',
                                fontWeight: 600,
                                padding: '0.1rem 0.45rem',
                                borderRadius: '9999px',
                                backgroundColor: 'rgba(16, 185, 129, 0.12)',
                                color: '#10B981',
                              }}
                            >
                              Key Configured
                            </span>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
                          <button
                            type="button"
                            disabled={Boolean(groupCheckingMap[group.id])}
                            onClick={() => handleSyncGroupToken(group)}
                            title="Check token quota, expiry & auto-load available models"
                            style={{
                              height: '30px',
                              padding: '0 0.65rem',
                              borderRadius: '0.45rem',
                              border: '1px solid var(--border-color)',
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--accent-primary)',
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              cursor: groupCheckingMap[group.id] ? 'wait' : 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.3rem',
                            }}
                          >
                            <FiRefreshCw size={11} />
                            <span>{groupCheckingMap[group.id] ? 'Checking...' : 'Check Token & Models'}</span>
                          </button>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: group.active !== false ? '#10B981' : 'var(--text-muted)' }}>
                              {group.active !== false ? 'Active' : 'Off'}
                            </span>
                            <ToggleSwitch
                              checked={group.active !== false}
                              onChange={(val) => {
                                const updated = updateCustomAIModelGroup(group.id, { active: val });
                                setExtGroups(updated);
                                showToast(`${group.title} ${val ? 'enabled' : 'disabled'}`);
                              }}
                              size="sm"
                              activeColor="#10B981"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const updated = removeCustomAIModelGroup(group.id);
                              setExtGroups(updated);
                              showToast(`Removed main title "${group.title}"`);
                            }}
                            style={{
                              height: '30px',
                              padding: '0 0.65rem',
                              borderRadius: '0.45rem',
                              border: '1px solid var(--border-color)',
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--text-secondary)',
                              fontSize: '0.75rem',
                              fontWeight: 500,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.3rem',
                            }}
                          >
                            <FiTrash2 size={12} />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>

                      {/* Token Quota Telemetry + Discovered Models Picker */}
                      {(() => {
                        const q = group.quotaInfo;
                        const discovered = group.discoveredModels || [];
                        const checkErr = groupErrorMap[group.id];
                        const isPickerOpen = Boolean(groupPickerOpenMap[group.id]);
                        const searchQ = (groupModelSearchMap[group.id] || '').trim().toLowerCase();
                        const existingChildSet = new Set((group.models || []).map((c) => c.id.toLowerCase()));
                        const filteredDiscovered = searchQ
                          ? discovered.filter(
                              (dm) =>
                                dm.id.toLowerCase().includes(searchQ) ||
                                (dm.name && dm.name.toLowerCase().includes(searchQ))
                            )
                          : discovered;

                        const pricedModels = (q?.conversion?.models || []).filter(
                          (m) => typeof m.input_price_per_1m === 'number' && m.input_price_per_1m > 0
                        );
                        const selectedRefSlug = groupQuotaRefSlugMap[group.id] || pricedModels[0]?.slug || '';
                        const activePriced = pricedModels.find((m) => m.slug === selectedRefSlug) || pricedModels[0];
                        const hasQuotaLimit = typeof q?.quota_limit === 'number' && q.quota_limit > 0;
                        const usedRaw = q?.quota_used || 0;
                        const limitRaw = q?.quota_limit || 0;
                        const remainRaw = Math.max(0, limitRaw - usedRaw);
                        const usedPct = hasQuotaLimit ? Math.min(100, Math.round((usedRaw / limitRaw) * 100)) : 0;
                        const priceFactor = activePriced?.input_price_per_1m ? 1e6 / activePriced.input_price_per_1m : 0;
                        const displayUsed = priceFactor > 0 ? usedRaw * priceFactor : usedRaw;
                        const displayLimit = priceFactor > 0 ? limitRaw * priceFactor : limitRaw;
                        const displayRemain = priceFactor > 0 ? remainRaw * priceFactor : remainRaw;
                        const unitLabel = priceFactor > 0 ? 'tokens' : 'credits';
                        const countdown = formatRemainingCountdown(q?.expires_at);

                        if (!q && discovered.length === 0 && !checkErr) return null;

                        return (
                          <div style={{ padding: '0.65rem 0.875rem', borderBottom: '1px solid var(--border-color)', backgroundColor: 'rgba(59, 130, 246, 0.03)', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                            {checkErr && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.72rem', color: '#EF4444' }}>
                                <FiAlertCircle size={12} />
                                <span>{checkErr}</span>
                              </div>
                            )}

                            {q && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', padding: '0.6rem 0.75rem', borderRadius: '0.5rem', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary)' }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                    <span style={{ fontSize: '0.6875rem', fontWeight: 700, padding: '1px 7px', borderRadius: '9999px', backgroundColor: q.enabled !== false && !q.status_flags?.expired ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)', color: q.enabled !== false && !q.status_flags?.expired ? '#10B981' : '#EF4444' }}>
                                      ● {q.status_flags?.quota_exhausted ? 'Quota Exhausted' : q.status_flags?.expired ? 'Expired' : q.enabled !== false ? 'Enabled' : 'Disabled'}
                                    </span>
                                    {pricedModels.length > 0 && (
                                      <select
                                        value={selectedRefSlug}
                                        onChange={(e) => setGroupQuotaRefSlugMap((prev) => ({ ...prev, [group.id]: e.target.value }))}
                                        style={{
                                          height: '24px',
                                          padding: '0 6px',
                                          borderRadius: '4px',
                                          border: '1px solid var(--border-color)',
                                          backgroundColor: 'var(--bg-surface)',
                                          color: 'var(--text-primary)',
                                          fontSize: '0.7rem',
                                          fontFamily: 'monospace',
                                        }}
                                      >
                                        {pricedModels.map((pm) => (
                                          <option key={pm.slug} value={pm.slug}>
                                            {pm.slug}
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                    <span style={{ fontSize: '0.78125rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                      {hasQuotaLimit
                                        ? `${formatCompactNumber(displayUsed)} / ${formatCompactNumber(displayLimit)} ${unitLabel} (${formatCompactNumber(displayRemain)} left)`
                                        : 'Unlimited Quota'}
                                    </span>
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                                    {typeof q.total_requests === 'number' && <span>Requests: <strong style={{ color: 'var(--text-primary)' }}>{q.total_requests}</strong></span>}
                                    {typeof q.used_today === 'number' && <span>Today: <strong style={{ color: 'var(--text-primary)' }}>{formatCompactNumber(priceFactor > 0 ? q.used_today * priceFactor : q.used_today)}</strong></span>}
                                    <span>Countdown: <strong style={{ color: countdown.daysText === 'Expired' ? '#EF4444' : '#10B981' }}>{countdown.daysText}</strong></span>
                                    {q.expires_at && <span>Expires: {countdown.dateText}</span>}
                                    {typeof q.effective_rpm === 'number' && <span>RPM {q.effective_rpm}</span>}
                                    {typeof q.effective_tpm === 'number' && <span>TPM {formatCompactNumber(q.effective_tpm)}</span>}
                                  </div>
                                </div>

                                {hasQuotaLimit && (
                                  <div style={{ width: '100%', height: '5px', borderRadius: '999px', backgroundColor: 'var(--bg-surface)', overflow: 'hidden' }}>
                                    <div style={{ width: `${usedPct}%`, height: '100%', backgroundColor: usedPct >= 90 ? '#EF4444' : '#3B82F6', transition: 'width 0.2s ease' }} />
                                  </div>
                                )}
                              </div>
                            )}

                            {discovered.length > 0 && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                                  {(() => {
                                    const imgCount = discovered.filter((d) => isExternalChildImageCapable({ id: d.id, purpose: d.purpose })).length;
                                    const txtCount = discovered.length - imgCount;
                                    return (
                                      <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                                        Loaded from Token: {discovered.length} models ({imgCount} Image Gen · {txtCount} Text LLM)
                                      </span>
                                    );
                                  })()}
                                  <button
                                    type="button"
                                    onClick={() => setGroupPickerOpenMap((prev) => ({ ...prev, [group.id]: !prev[group.id] }))}
                                    style={{
                                      height: '24px',
                                      padding: '0 0.6rem',
                                      borderRadius: '0.375rem',
                                      border: '1px solid var(--border-color)',
                                      backgroundColor: 'var(--bg-secondary)',
                                      color: 'var(--accent-primary)',
                                      fontSize: '0.7rem',
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {isPickerOpen ? 'Hide Loaded Models' : 'Browse & Add Loaded Models'}
                                  </button>
                                </div>

                                {isPickerOpen && (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', padding: '0.55rem', borderRadius: '0.5rem', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary)' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                      <div style={{ position: 'relative', flex: 1, minWidth: '180px' }}>
                                        <FiSearch size={12} style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                                        <input
                                          type="text"
                                          placeholder={`Filter ${discovered.length} models (e.g. gpt-6.1, claude, gemini)...`}
                                          value={groupModelSearchMap[group.id] || ''}
                                          onChange={(e) => setGroupModelSearchMap((prev) => ({ ...prev, [group.id]: e.target.value }))}
                                          style={{
                                            width: '100%',
                                            height: '30px',
                                            padding: '0 0.625rem 0 1.75rem',
                                            borderRadius: '0.4rem',
                                            border: '1px solid var(--border-color)',
                                            backgroundColor: 'var(--bg-surface)',
                                            color: 'var(--text-primary)',
                                            fontSize: '0.75rem',
                                            outline: 'none',
                                            boxSizing: 'border-box',
                                          }}
                                        />
                                      </div>
                                      <button
                                        type="button"
                                        disabled={filteredDiscovered.length === 0 || filteredDiscovered.length > 25}
                                        onClick={() => {
                                          const toAdd = filteredDiscovered.slice(0, 25);
                                          const updated = addMultipleChildrenToCustomAIGroup(group.id, toAdd);
                                          setExtGroups(updated);
                                          showToast(`Added ${toAdd.length} models under ${group.title}`);
                                        }}
                                        title={filteredDiscovered.length > 25 ? 'Filter to <= 25 models to bulk-add' : 'Add all visible models as children'}
                                        style={{
                                          height: '30px',
                                          padding: '0 0.65rem',
                                          borderRadius: '0.4rem',
                                          border: '1px solid var(--border-color)',
                                          backgroundColor: 'var(--bg-surface)',
                                          color: filteredDiscovered.length > 0 && filteredDiscovered.length <= 25 ? 'var(--accent-primary)' : 'var(--text-muted)',
                                          fontSize: '0.7rem',
                                          fontWeight: 600,
                                          cursor: filteredDiscovered.length > 0 && filteredDiscovered.length <= 25 ? 'pointer' : 'not-allowed',
                                          whiteSpace: 'nowrap',
                                        }}
                                      >
                                        + Add Filtered ({filteredDiscovered.length}{filteredDiscovered.length > 25 ? ' — narrow search ≤25' : ''})
                                      </button>
                                    </div>

                                    <div style={{ maxHeight: '190px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                      {filteredDiscovered.slice(0, 80).map((dm) => {
                                        const isAdded = existingChildSet.has(dm.id.toLowerCase());
                                        return (
                                          <div
                                            key={dm.id}
                                            style={{
                                              display: 'flex',
                                              alignItems: 'center',
                                              justifyContent: 'space-between',
                                              gap: '0.5rem',
                                              padding: '0.35rem 0.55rem',
                                              borderRadius: '0.375rem',
                                              backgroundColor: 'var(--bg-surface)',
                                              border: '1px solid var(--border-color)',
                                            }}
                                          >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0, flexWrap: 'wrap' }}>
                                              <code style={{ fontSize: '0.74rem', color: 'var(--text-primary)', fontWeight: 600 }}>{dm.id}</code>
                                              {dm.name && dm.name !== dm.id && (
                                                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{dm.name}</span>
                                              )}
                                              <span style={{ fontSize: '0.6rem', fontWeight: 700, padding: '1px 5px', borderRadius: '999px', backgroundColor: isExternalChildImageCapable({ id: dm.id, purpose: dm.purpose }) ? 'rgba(16, 185, 129, 0.14)' : 'var(--accent-primary-alpha)', color: isExternalChildImageCapable({ id: dm.id, purpose: dm.purpose }) ? '#10B981' : 'var(--accent-primary)', textTransform: 'uppercase' }}>
                                                {isExternalChildImageCapable({ id: dm.id, purpose: dm.purpose }) ? 'IMAGE GEN' : 'TEXT LLM'}
                                              </span>
                                            </div>
                                            <button
                                              type="button"
                                              disabled={isAdded}
                                              onClick={() => {
                                                const updated = addChildToCustomAIGroup(group.id, {
                                                  id: dm.id,
                                                  name: dm.name || dm.id,
                                                  purpose: dm.purpose,
                                                });
                                                setExtGroups(updated);
                                                showToast(`Added "${dm.id}" under ${group.title}`);
                                              }}
                                              style={{
                                                height: '24px',
                                                padding: '0 0.55rem',
                                                borderRadius: '0.35rem',
                                                border: isAdded ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid var(--border-color)',
                                                backgroundColor: isAdded ? 'rgba(16, 185, 129, 0.12)' : 'var(--bg-secondary)',
                                                color: isAdded ? '#10B981' : 'var(--text-primary)',
                                                fontSize: '0.6875rem',
                                                fontWeight: 600,
                                                cursor: isAdded ? 'default' : 'pointer',
                                                flexShrink: 0,
                                              }}
                                            >
                                              {isAdded ? '✓ Added' : '+ Add'}
                                            </button>
                                          </div>
                                        );
                                      })}
                                      {filteredDiscovered.length > 80 && (
                                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', padding: '0.25rem 0.4rem' }}>
                                          Showing first 80 of {filteredDiscovered.length} models — type in Search above to narrow down.
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Child AI Models inside this Main Title */}
                      <div style={{ padding: '0.75rem 0.875rem 0.875rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
                        <form
                          onSubmit={(e) => handleAddExternalChild(e, group.id, group.title)}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: isMobile ? '1fr' : 'minmax(160px, 1.2fr) minmax(150px, 1fr) 170px auto',
                            gap: '0.5rem',
                            alignItems: 'end',
                          }}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                            <label style={{ fontSize: '0.625rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                              Child Model ID
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. gpt-4.1, gemini-2.5-pro"
                              value={draft.id}
                              onChange={(e) =>
                                setChildDrafts((prev) => ({
                                  ...prev,
                                  [group.id]: { ...draft, id: e.target.value },
                                }))
                              }
                              style={{
                                height: '32px',
                                padding: '0 0.625rem',
                                borderRadius: '0.45rem',
                                border: '1px solid var(--border-color)',
                                backgroundColor: 'var(--bg-secondary)',
                                color: 'var(--text-primary)',
                                fontSize: '0.78125rem',
                                fontFamily: 'monospace',
                                outline: 'none',
                                boxSizing: 'border-box',
                              }}
                            />
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                            <label style={{ fontSize: '0.625rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                              Child Display Title
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. GPT-4.1 Flagship"
                              value={draft.name}
                              onChange={(e) =>
                                setChildDrafts((prev) => ({
                                  ...prev,
                                  [group.id]: { ...draft, name: e.target.value },
                                }))
                              }
                              style={{
                                height: '32px',
                                padding: '0 0.625rem',
                                borderRadius: '0.45rem',
                                border: '1px solid var(--border-color)',
                                backgroundColor: 'var(--bg-secondary)',
                                color: 'var(--text-primary)',
                                fontSize: '0.78125rem',
                                outline: 'none',
                                boxSizing: 'border-box',
                              }}
                            />
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                            <label style={{ fontSize: '0.625rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                              Purpose
                            </label>
                            <Select
                              width={isMobile ? '100%' : '170px'}
                              height="32px"
                              isSearchable={false}
                              value={draft.purpose}
                              onChange={(val) =>
                                setChildDrafts((prev) => ({
                                  ...prev,
                                  [group.id]: { ...draft, purpose: val as RunwareModelPurpose },
                                }))
                              }
                              options={[
                                { value: 'text', label: 'Text / Prompt AI (LLM)' },
                                { value: 'all', label: 'All Image Tasks' },
                                { value: 'enhance', label: 'Image Enhance' },
                                { value: 'upscale', label: 'Upscale & Restore' },
                                { value: 'hero', label: 'Hero Image Gen' },
                              ]}
                            />
                          </div>

                          <button
                            type="submit"
                            disabled={!draft.id.trim()}
                            style={{
                              height: '32px',
                              padding: '0 0.875rem',
                              borderRadius: '0.45rem',
                              border: draft.id.trim() ? '1px solid var(--accent-primary, #3B82F6)' : '1px solid var(--border-color)',
                              backgroundColor: draft.id.trim() ? 'var(--accent-primary, #3B82F6)' : 'var(--bg-secondary)',
                              color: draft.id.trim() ? '#FFFFFF' : 'var(--text-muted)',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              cursor: draft.id.trim() ? 'pointer' : 'not-allowed',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.3rem',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <FiPlus size={13} />
                            <span>Add Child</span>
                          </button>
                        </form>

                        {(group.models || []).length === 0 ? (
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', padding: '0.25rem 0', fontStyle: 'italic' }}>
                            No child AI models added under "{group.title}" yet. Add one above.
                          </div>
                        ) : (
                          <div
                            style={{
                              borderRadius: '0.45rem',
                              border: '1px solid var(--border-color)',
                              backgroundColor: 'var(--bg-secondary)',
                              overflow: 'hidden',
                            }}
                          >
                            {(group.models || []).map((child, cIdx) => (
                              <div
                                key={child.id}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '0.75rem',
                                  padding: '0.5rem 0.75rem',
                                  borderBottom: cIdx < (group.models?.length || 0) - 1 ? '1px solid var(--border-color)' : 'none',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', minWidth: 0 }}>
                                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700 }}>↳</span>
                                  <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    {child.name}
                                  </span>
                                  <code
                                    style={{
                                      fontSize: '0.72rem',
                                      padding: '0.1rem 0.4rem',
                                      borderRadius: '0.25rem',
                                      backgroundColor: 'var(--bg-surface)',
                                      border: '1px solid var(--border-color)',
                                      color: 'var(--text-secondary)',
                                    }}
                                  >
                                    {child.id}
                                  </code>
                                  <button
                                    type="button"
                                    title={isTextOnlyOrVisionLLMId(child.id) ? 'Text/Vision LLM — used only for copywriting & prompt refinement (cannot generate pixels)' : 'Click to switch model purpose (All Image / Enhance / Hero / Upscale / Text LLM)'}
                                    onClick={() => {
                                      if (isTextOnlyOrVisionLLMId(child.id)) {
                                        if (child.purpose !== 'text') {
                                          const fixed = updateChildPurposeInCustomAIGroup(group.id, child.id, 'text');
                                          setExtGroups(fixed);
                                        }
                                        showToast(`"${child.id}" is a Text/Vision LLM and cannot edit images directly — keep as Text LLM for prompt generation.`);
                                        return;
                                      }
                                      const cycle: RunwareModelPurpose[] = ['all', 'enhance', 'hero', 'upscale', 'text'];
                                      const idx = cycle.indexOf(child.purpose);
                                      const nextPurpose = cycle[(idx + 1) % cycle.length];
                                      const updated = updateChildPurposeInCustomAIGroup(group.id, child.id, nextPurpose);
                                      setExtGroups(updated);
                                      showToast(`${child.name} set to ${nextPurpose === 'all' ? 'All Image' : nextPurpose === 'text' ? 'Text LLM' : nextPurpose}`);
                                    }}
                                    style={{
                                      fontSize: '0.65rem',
                                      fontWeight: 600,
                                      padding: '0.1rem 0.45rem',
                                      borderRadius: '9999px',
                                      border: 'none',
                                      cursor: 'pointer',
                                      backgroundColor: (child.purpose === 'text' || isTextOnlyOrVisionLLMId(child.id)) ? 'var(--accent-primary-alpha)' : 'rgba(16, 185, 129, 0.14)',
                                      color: (child.purpose === 'text' || isTextOnlyOrVisionLLMId(child.id)) ? 'var(--accent-primary)' : '#10B981',
                                      textTransform: 'uppercase',
                                    }}
                                  >
                                    {(isTextOnlyOrVisionLLMId(child.id) && !isExplicitImageGenerationModelId(child.id)) ? 'Text LLM' : (child.purpose === 'all' ? 'All Image' : child.purpose === 'text' ? 'Text LLM' : child.purpose)}
                                  </button>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
                                  <ToggleSwitch
                                    checked={child.active !== false}
                                    onChange={(val) => {
                                      const updated = toggleChildInCustomAIGroup(group.id, child.id, val);
                                      setExtGroups(updated);
                                      showToast(`${child.name} ${val ? 'enabled' : 'disabled'}`);
                                    }}
                                    size="sm"
                                    activeColor="#10B981"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const updated = removeChildFromCustomAIGroup(group.id, child.id);
                                      setExtGroups(updated);
                                      showToast(`Removed "${child.name}" from ${group.title}`);
                                    }}
                                    style={{
                                      height: '28px',
                                      padding: '0 0.6rem',
                                      borderRadius: '0.4rem',
                                      border: '1px solid var(--border-color)',
                                      backgroundColor: 'var(--bg-surface)',
                                      color: 'var(--text-secondary)',
                                      fontSize: '0.72rem',
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '0.25rem',
                                    }}
                                  >
                                    <FiTrash2 size={11} />
                                    <span>Remove</span>
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-Tab 3: Execution History & Logs */}
      {activeSubTab === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div
            style={{
              padding: '0.75rem 1.375rem',
              borderBottom: '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: 'var(--bg-secondary)',
            }}
          >
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              Recent AI Generation Logs ({history.length} entries)
            </span>
            {history.length > 0 && (
              <button
                type="button"
                onClick={handleClearLogs}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#EF4444',
                  fontSize: '0.75rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  padding: '2px 6px',
                  borderRadius: '4px',
                }}
              >
                <FiTrash2 size={12} />
                <span>Clear Logs</span>
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
              No recent AI generations logged yet.
            </div>
          ) : (
            <div style={{ maxHeight: '340px', overflowY: 'auto' }}>
              {history.map((item) => (
                <div
                  key={item.id}
                  style={{
                    padding: '0.75rem 1.375rem',
                    borderBottom: '1px solid var(--border-color)',
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: '1rem',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.2rem' }}>
                      <span
                        style={{
                          fontSize: '0.6875rem',
                          fontWeight: 600,
                          padding: '1px 6px',
                          borderRadius: '4px',
                          backgroundColor: item.status === 'success' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                          color: item.status === 'success' ? '#10B981' : '#EF4444',
                        }}
                      >
                        {item.status === 'success' ? '✓ OK' : '✕ Error'}
                      </span>
                      <strong style={{ fontSize: '0.8125rem', color: 'var(--text-primary)' }}>
                        {item.model}
                      </strong>
                      {item.durationMs && (
                        <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                          • {item.durationMs}ms
                        </span>
                      )}
                    </div>
                    <p
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--text-muted)',
                        margin: 0,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        maxWidth: '650px',
                      }}
                    >
                      {item.outputPreview || item.prompt}
                    </p>
                  </div>
                  <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                    {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <ConfirmActionModal
        isOpen={showClearLogsModal}
        onClose={() => setShowClearLogsModal(false)}
        onConfirm={handleConfirmClearLogs}
        title="Clear AI Execution Logs"
        message="Are you sure you want to clear all AI execution logs?"
        confirmLabel="Confirm Clear Logs"
      />
    </div>
  );
};
