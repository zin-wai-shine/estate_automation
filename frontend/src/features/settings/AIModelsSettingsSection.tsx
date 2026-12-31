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
  const [showAddRunwareForm, setShowAddRunwareForm] = useState<boolean>(false);
  const [showAddExtGroupForm, setShowAddExtGroupForm] = useState<boolean>(false);
  const [openChildFormMap, setOpenChildFormMap] = useState<Record<string, boolean>>({});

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
    <div className="ea-set-stack is-wide">
      {/* Segmented Sub-Tab Switcher (Apple macOS/iOS Style) */}
      <div className="ea-set-section-head">
        <div className="ea-set-seg is-full-mobile">
          <button
            type="button"
            className={`ea-set-seg-btn${activeSubTab === 'credentials' ? ' is-active' : ''}`}
            onClick={() => setActiveSubTab('credentials')}
          >
            <FiKey size={13} />
            <span>API Keys</span>
          </button>

          <button
            type="button"
            className={`ea-set-seg-btn${activeSubTab === 'routing' ? ' is-active' : ''}`}
            onClick={() => setActiveSubTab('routing')}
          >
            <FiSliders size={13} />
            <span>Routing</span>
          </button>

          <button
            type="button"
            className={`ea-set-seg-btn${activeSubTab === 'history' ? ' is-active' : ''}`}
            onClick={() => setActiveSubTab('history')}
          >
            <FiClock size={13} />
            <span>Logs</span>
          </button>
        </div>
      </div>

      {savedFeedback && (
        <div className="ea-set-banner">
          <FiCheckCircle size={14} style={{ color: '#30D158', flexShrink: 0 }} />
          <span style={{ color: 'var(--text-secondary)' }}>{savedFeedback}</span>
        </div>
      )}

      {/* Sub-Tab 1: API Keys & Credentials */}
      {activeSubTab === 'credentials' && (
        <section className="ea-set-section">
          <div className="ea-set-section-head">
            <span className="ea-set-label">Providers</span>
          </div>

          <div className="ea-set-card">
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
                <div className="ea-set-row is-wrap-mobile">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: '1 1 220px', minWidth: 0 }}>
                    <div className="ea-set-avatar">
                      <SiGooglegemini size={16} />
                      {isGeminiEnabled && (
                        <span className="ea-set-dot" style={{ backgroundColor: '#30D158' }} />
                      )}
                    </div>
                    <div className="ea-set-row-main">
                      <div className="ea-set-row-title">
                        <span>Google Gemini</span>
                        {isGeminiEnabled && (
                          <span className="ea-set-tag is-ok">
                            {hasKey ? 'Active' : '.env'}
                          </span>
                        )}
                      </div>
                      <span className="ea-set-row-sub">
                        {isGeminiEnabled ? 'Listing copywriting & extraction' : 'Disabled'}
                      </span>
                    </div>
                  </div>

                  <div
                    className="ea-set-row-right-mobile-full"
                    style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flex: '1 1 300px', maxWidth: isMobile ? '100%' : '420px' }}
                  >
                    <ToggleSwitch
                      checked={isGeminiEnabled}
                      onChange={(val) => handleToggleProviderActive(gemini as AIProviderConfig, val)}
                      size="sm"
                      activeColor="#30D158"
                    />
                    <div style={{ position: 'relative', flex: 1 }}>
                      <input
                        type={isVisible ? 'text' : 'password'}
                        disabled={!isEditing}
                        value={currentVal || (isEditing ? '' : '••••••••••••')}
                        onChange={(e) => setTempKeyValues((prev) => ({ ...prev, [gemini.id]: e.target.value }))}
                        placeholder="AIzaSy... (Gemini API Key)"
                        className="ea-set-input"
                        style={{
                          paddingRight: '2.35rem',
                          fontFamily: 'monospace',
                          textOverflow: 'ellipsis',
                          overflow: 'hidden',
                          opacity: isEditing ? 1 : 0.78,
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => toggleShowKey(gemini.id)}
                        style={{
                          position: 'absolute',
                          right: '10px',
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
                        className="ea-set-pill-btn is-primary"
                      >
                        <FiCheck size={13} />
                        <span>Save</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleStartEdit(gemini as AIProviderConfig)}
                        className="ea-set-pill-btn"
                      >
                        Edit
                      </button>
                    )}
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
                <div className="ea-set-row is-wrap-mobile">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: '1 1 220px', minWidth: 0 }}>
                    <div className="ea-set-avatar">
                      <FiZap size={16} />
                      {isRunwareEnabled && (
                        <span className="ea-set-dot" style={{ backgroundColor: '#30D158' }} />
                      )}
                    </div>
                    <div className="ea-set-row-main">
                      <div className="ea-set-row-title">
                        <span>Runware GPU</span>
                        {isRunwareEnabled && (
                          <span className="ea-set-tag is-ok">
                            {(runware as AIProviderConfig).balance || '$19.81'}
                          </span>
                        )}
                      </div>
                      <span className="ea-set-row-sub">
                        {isRunwareEnabled ? 'Text LLM, FLUX & SDXL GPU' : 'Disabled'}
                      </span>
                    </div>
                  </div>

                  <div
                    className="ea-set-row-right-mobile-full"
                    style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flex: '1 1 300px', maxWidth: isMobile ? '100%' : '420px' }}
                  >
                    <ToggleSwitch
                      checked={isRunwareEnabled}
                      onChange={(val) => handleToggleProviderActive(runware as AIProviderConfig, val)}
                      size="sm"
                      activeColor="#30D158"
                    />
                    <div style={{ position: 'relative', flex: 1 }}>
                      <input
                        type={isVisible ? 'text' : 'password'}
                        disabled={!isEditing}
                        value={currentVal || (isEditing ? '' : '••••••••••••')}
                        onChange={(e) => setTempKeyValues((prev) => ({ ...prev, [runware.id]: e.target.value }))}
                        placeholder="Runware API Key"
                        className="ea-set-input"
                        style={{
                          paddingRight: '2.35rem',
                          fontFamily: 'monospace',
                          textOverflow: 'ellipsis',
                          overflow: 'hidden',
                          opacity: isEditing ? 1 : 0.78,
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => toggleShowKey(runware.id)}
                        style={{
                          position: 'absolute',
                          right: '10px',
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
                        className="ea-set-pill-btn is-primary"
                      >
                        <FiCheck size={13} />
                        <span>Save</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleStartEdit(runware as AIProviderConfig)}
                        className="ea-set-pill-btn"
                      >
                        Edit
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Row 3: OpenAI ChatGPT */}
            <div className="ea-set-row is-wrap-mobile">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: '1 1 220px', minWidth: 0 }}>
                <div className="ea-set-avatar">
                  <TbBrandOpenai size={17} />
                  <span className="ea-set-dot" style={{ backgroundColor: '#30D158' }} />
                </div>
                <div className="ea-set-row-main">
                  <div className="ea-set-row-title">
                    <span>ChatGPT Browser</span>
                    <span className="ea-set-tag is-ok">Active</span>
                  </div>
                  <span className="ea-set-row-sub">
                    Chrome Profile Companion
                  </span>
                </div>
              </div>

              <span className="ea-set-value" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                <FiShield size={13} />
                Port 9224
              </span>
            </div>
          </div>
        </section>
      )}

      {/* Sub-Tab 2: Model Routing Preferences */}
      {activeSubTab === 'routing' && (
        <div className="ea-set-stack is-wide">
          <section className="ea-set-section">
            <div className="ea-set-section-head">
              <span className="ea-set-label">Model Routing</span>
            </div>

            <div className="ea-set-card">
              {/* Setting 1: Copywriting */}
              <div className="ea-set-row is-wrap-mobile">
                <div className="ea-set-row-main">
                  <div className="ea-set-row-title">
                    <span>Copywriter & Translation</span>
                  </div>
                  <span className="ea-set-row-sub">
                    Listing description & formatting
                  </span>
                </div>
                <Select
                  width={isMobile ? '100%' : '290px'}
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
              <div className="ea-set-row is-wrap-mobile">
                <div className="ea-set-row-main">
                  <div className="ea-set-row-title">
                    <span>Image Enhancement</span>
                  </div>
                  <span className="ea-set-row-sub">
                    Photo staging & upscaling
                  </span>
                </div>
                <Select
                  width={isMobile ? '100%' : '290px'}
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
              <div className="ea-set-row is-wrap-mobile">
                <div className="ea-set-row-main">
                  <div className="ea-set-row-title">
                    <span>Hero Image Generator</span>
                  </div>
                  <span className="ea-set-row-sub">
                    Composite condo hero cards
                  </span>
                </div>
                <Select
                  width={isMobile ? '100%' : '290px'}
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
            </div>
          </section>

          {/* Dynamic Custom Runware Models */}
          <section className="ea-set-section">
            <div className="ea-set-section-head">
              <span className="ea-set-label">Custom Runware Models · {customModels.length}</span>
              <button
                type="button"
                className="ea-set-pill-btn"
                onClick={() => setShowAddRunwareForm((v) => !v)}
                style={{ height: '28px', padding: '0 11px', fontSize: '0.72rem' }}
              >
                <FiPlus size={12} />
                <span>{showAddRunwareForm ? 'Done' : 'Add'}</span>
              </button>
            </div>

            <div className="ea-set-card">
              {(showAddRunwareForm || customModels.length === 0) && (
                <form
                  onSubmit={(e) => {
                    handleAddCustomModel(e);
                    setShowAddRunwareForm(false);
                  }}
                  style={{
                    padding: '0.95rem 1.05rem',
                    display: 'grid',
                    gridTemplateColumns: isMobile ? '1fr' : 'minmax(170px, 1.2fr) minmax(150px, 1fr) 170px auto',
                    gap: '0.6rem',
                    alignItems: 'end',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                      Model ID
                    </label>
                    <input
                      type="text"
                      placeholder="google-gemini-3-5-flash"
                      value={newModelId}
                      onChange={(e) => setNewModelId(e.target.value)}
                      className="ea-set-input"
                      style={{ fontFamily: 'monospace' }}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                      Name
                    </label>
                    <input
                      type="text"
                      placeholder="Gemini 3.5 Flash"
                      value={newModelName}
                      onChange={(e) => setNewModelName(e.target.value)}
                      className="ea-set-input"
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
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
                    className="ea-set-pill-btn is-primary"
                    style={{ height: '36px' }}
                  >
                    <FiPlus size={14} />
                    <span>Add Model</span>
                  </button>
                </form>
              )}

              {customModels.length > 0 && (
                <div className={(showAddRunwareForm || customModels.length === 0) ? 'ea-set-divider' : undefined}>
                  {customModels.map((m) => (
                    <div key={m.id} className="ea-set-row">
                      <div className="ea-set-row-main">
                        <div className="ea-set-row-title">
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name}</span>
                          <span className="ea-set-tag">
                            {m.purpose === 'all' ? 'All Image' : m.purpose === 'text' ? 'Text LLM' : m.purpose}
                          </span>
                        </div>
                        {m.name !== m.id && (
                          <span className="ea-set-row-sub" style={{ fontFamily: 'monospace' }}>
                            {m.id}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0 }}>
                        <ToggleSwitch
                          checked={m.active !== false}
                          onChange={(val) => {
                            const updated = toggleCustomRunwareModelActive(m.id, val);
                            setCustomModels(updated);
                            showToast(`${m.name} ${val ? 'enabled' : 'disabled'}`);
                          }}
                          size="sm"
                          activeColor="#30D158"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomModel(m.id)}
                          title={`Remove ${m.name}`}
                          className="ea-set-icon-btn is-danger"
                        >
                          <FiTrash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Dynamic Custom Non-Runware AI Models (Main Title -> Child Models) */}
          <section className="ea-set-section">
            <div className="ea-set-section-head">
              <span className="ea-set-label">
                External Providers · {extGroups.length}
              </span>
              <button
                type="button"
                className="ea-set-pill-btn"
                onClick={() => setShowAddExtGroupForm((v) => !v)}
                style={{ height: '28px', padding: '0 11px', fontSize: '0.72rem' }}
              >
                <FiPlus size={12} />
                <span>{showAddExtGroupForm ? 'Done' : 'Add'}</span>
              </button>
            </div>

            {(showAddExtGroupForm || extGroups.length === 0) && (
              <div className="ea-set-card">
                <form
                  onSubmit={(e) => {
                    handleAddExternalGroup(e);
                    setShowAddExtGroupForm(false);
                  }}
                  style={{
                    padding: '0.95rem 1.05rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.7rem',
                  }}
                >
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isMobile ? '1fr' : 'minmax(200px, 1.3fr) 200px',
                      gap: '0.625rem',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                      <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                        Provider Title
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. OpenAI Direct, Claude API..."
                        value={newGroupTitle}
                        onChange={(e) => setNewGroupTitle(e.target.value)}
                        className="ea-set-input"
                      />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                      <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                        Engine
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
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isMobile ? '1fr' : (newGroupEngine === 'custom_openai' ? 'minmax(200px, 1.1fr) minmax(180px, 1fr)' : '1fr'),
                      gap: '0.625rem',
                    }}
                  >
                    {newGroupEngine === 'custom_openai' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                          <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                            Base URL
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setNewGroupBaseUrl('https://api.xpiki.com');
                              if (!newGroupTitle.trim()) setNewGroupTitle('XPIKI AI');
                            }}
                            className="ea-set-pill-btn"
                            style={{ height: '22px', padding: '0 8px', fontSize: '0.65rem' }}
                          >
                            Use XPIKI
                          </button>
                        </div>
                        <input
                          type="text"
                          placeholder="https://api.xpiki.com"
                          value={newGroupBaseUrl}
                          onChange={(e) => {
                            setNewGroupBaseUrl(e.target.value);
                            setNewTokenPreview(null);
                          }}
                          className="ea-set-input"
                          style={{ fontFamily: 'monospace' }}
                        />
                      </div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                      <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                        API Key (Optional)
                      </label>
                      <input
                        type="password"
                        placeholder="sk-... / AIza..."
                        value={newGroupApiKey}
                        onChange={(e) => {
                          setNewGroupApiKey(e.target.value);
                          setNewTokenPreview(null);
                        }}
                        className="ea-set-input"
                        style={{ fontFamily: 'monospace' }}
                      />
                    </div>
                  </div>

                  {newTokenError && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.75rem', color: '#FF453A' }}>
                      <FiAlertCircle size={13} />
                      <span>{newTokenError}</span>
                    </div>
                  )}

                  {newTokenPreview && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.75rem', color: '#30D158', fontWeight: 600 }}>
                      <FiCheckCircle size={14} />
                      <span>
                        Verified · {newTokenPreview.models.length} models loaded
                        {newTokenPreview.quota?.expires_at ? ` · ${formatRemainingCountdown(newTokenPreview.quota.expires_at).daysText}` : ''}
                      </span>
                    </div>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      disabled={!newGroupApiKey.trim() || isCheckingNewToken}
                      onClick={handleCheckNewToken}
                      className="ea-set-pill-btn"
                    >
                      <FiRefreshCw size={12} />
                      <span>{isCheckingNewToken ? 'Checking...' : 'Check Token'}</span>
                    </button>

                    <button
                      type="submit"
                      disabled={(!newGroupTitle.trim() && !newGroupApiKey.trim()) || isCheckingNewToken}
                      className="ea-set-pill-btn is-primary"
                    >
                      <FiPlus size={13} />
                      <span>Add Provider</span>
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* List of External Provider Cards */}
            {extGroups.map((group) => {
              const draft = childDrafts[group.id] || { id: '', name: '', purpose: 'text' as RunwareModelPurpose };
              const engineLabel =
                group.engine === 'google_ai'
                  ? 'Gemini'
                  : group.engine === 'openai'
                  ? 'OpenAI'
                  : group.engine === 'laozhang_ai'
                  ? 'Relay'
                  : 'Custom API';
              const isChildFormOpen = Boolean(openChildFormMap[group.id]);

              return (
                <div key={group.id} className="ea-set-card">
                  {/* Main Provider Row */}
                  <div className="ea-set-row is-wrap-mobile">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: '1 1 200px', minWidth: 0 }}>
                      <div className="ea-set-avatar">
                        <FiCpu size={16} />
                        {group.active !== false && (
                          <span className="ea-set-dot" style={{ backgroundColor: '#30D158' }} />
                        )}
                      </div>
                      <div className="ea-set-row-main">
                        <div className="ea-set-row-title">
                          <span>{group.title}</span>
                          <span className="ea-set-tag">{engineLabel}</span>
                        </div>
                        <span className="ea-set-row-sub" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {group.baseUrl ? group.baseUrl.replace(/^https?:\/\//, '') : (group.apiKey ? 'Key Configured' : 'No Key')}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
                      <ToggleSwitch
                        checked={group.active !== false}
                        onChange={(val) => {
                          const updated = updateCustomAIModelGroup(group.id, { active: val });
                          setExtGroups(updated);
                          showToast(`${group.title} ${val ? 'enabled' : 'disabled'}`);
                        }}
                        size="sm"
                        activeColor="#30D158"
                      />
                      <button
                        type="button"
                        disabled={Boolean(groupCheckingMap[group.id])}
                        onClick={() => handleSyncGroupToken(group)}
                        className="ea-set-pill-btn"
                        style={{ height: '30px', padding: '0 11px', fontSize: '0.72rem' }}
                      >
                        <FiRefreshCw size={11} />
                        <span>{groupCheckingMap[group.id] ? 'Syncing...' : 'Sync Token'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const updated = removeCustomAIModelGroup(group.id);
                          setExtGroups(updated);
                          showToast(`Removed "${group.title}"`);
                        }}
                        title={`Remove ${group.title}`}
                        className="ea-set-icon-btn is-danger"
                      >
                        <FiTrash2 size={13} />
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
                    const isExpired = Boolean(q?.status_flags?.expired);
                    const isDisabled = q?.enabled === false;
                    const isExhausted = hasQuotaLimit && remainRaw <= 0;
                    const isWarning = hasQuotaLimit && !isExhausted && usedPct >= 80;
                    const statusColor = (isDisabled || isExpired || isExhausted || usedPct >= 95)
                      ? '#FF453A'
                      : isWarning
                      ? '#FF9F0A'
                      : '#30D158';
                    const statusBadgeBg = (isDisabled || isExpired || isExhausted || usedPct >= 95)
                      ? 'rgba(255, 69, 58, 0.14)'
                      : isWarning
                      ? 'rgba(255, 159, 10, 0.14)'
                      : 'rgba(48, 209, 88, 0.14)';
                    const statusBadgeText = isDisabled
                      ? 'Disabled'
                      : isExpired
                      ? 'Expired'
                      : isExhausted
                      ? 'Exhausted'
                      : hasQuotaLimit
                      ? `${formatCompactNumber(displayRemain)} left`
                      : 'Active';
                    const metaParts = [
                      countdown.daysText,
                      q?.expires_at ? `Expires ${countdown.dateText}` : '',
                      typeof q?.effective_rpm === 'number' ? `${q.effective_rpm} RPM` : '',
                      typeof q?.effective_tpm === 'number' ? `${formatCompactNumber(q.effective_tpm)} TPM` : '',
                    ].filter(Boolean);

                    if (!q && discovered.length === 0 && !checkErr) return null;

                    return (
                      <div className="ea-set-divider" style={{ padding: '0.85rem 1.05rem', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                        {checkErr && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.75rem', color: '#FF453A', padding: '0.5rem 0.7rem', borderRadius: '10px', backgroundColor: 'rgba(255, 69, 58, 0.1)', border: '0.5px solid rgba(255, 69, 58, 0.22)' }}>
                            <FiAlertCircle size={13} style={{ flexShrink: 0 }} />
                            <span>{checkErr}</span>
                          </div>
                        )}

                        {q && (
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.65rem',
                              padding: '0.85rem 0.95rem',
                              borderRadius: '12px',
                              backgroundColor: 'rgba(118, 118, 128, 0.09)',
                              border: '0.5px solid rgba(120, 120, 128, 0.16)',
                            }}
                          >
                            {/* Top Quota Header Row */}
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.6rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', minWidth: 0 }}>
                                <span
                                  className="ea-set-status-dot"
                                  style={{ backgroundColor: statusColor, flexShrink: 0 }}
                                />
                                {hasQuotaLimit ? (
                                  <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.01em' }}>
                                    {formatCompactNumber(displayUsed)}
                                    <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>
                                      {' '}/ {formatCompactNumber(displayLimit)} {unitLabel}
                                    </span>
                                  </span>
                                ) : (
                                  <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    Unlimited Quota
                                  </span>
                                )}
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    height: '20px',
                                    padding: '0 8px',
                                    borderRadius: '9999px',
                                    backgroundColor: statusBadgeBg,
                                    color: statusColor,
                                    fontSize: '0.6875rem',
                                    fontWeight: 600,
                                    letterSpacing: '-0.005em',
                                    fontVariantNumeric: 'tabular-nums',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {statusBadgeText}
                                </span>
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0 }}>
                                {hasQuotaLimit && (
                                  <span
                                    style={{
                                      fontSize: '0.75rem',
                                      fontWeight: 600,
                                      color: statusColor,
                                      fontVariantNumeric: 'tabular-nums',
                                    }}
                                  >
                                    {usedPct}%
                                  </span>
                                )}
                                {pricedModels.length > 0 && (() => {
                                  const gptOpts = pricedModels.filter((pm) => /^gpt|^o[0-9]|openai/i.test(pm.slug)).map((pm) => ({ value: pm.slug, label: pm.slug }));
                                  const claudeOpts = pricedModels.filter((pm) => /claude|anthropic/i.test(pm.slug)).map((pm) => ({ value: pm.slug, label: pm.slug }));
                                  const otherOpts = pricedModels
                                    .filter((pm) => !/^gpt|^o[0-9]|openai|claude|anthropic/i.test(pm.slug))
                                    .map((pm) => ({ value: pm.slug, label: pm.slug }));
                                  const groupedOptions = [
                                    ...(gptOpts.length > 0 ? [{ label: 'GPT', options: gptOpts }] : []),
                                    ...(claudeOpts.length > 0 ? [{ label: 'Claude', options: claudeOpts }] : []),
                                    ...(otherOpts.length > 0 ? [{ label: 'Other', options: otherOpts }] : []),
                                  ];
                                  return (
                                    <Select
                                      className="ea-quota-model-select"
                                      width="168px"
                                      height="28px"
                                      isSearchable={pricedModels.length > 6}
                                      value={selectedRefSlug}
                                      onChange={(val) => {
                                        if (val) {
                                          setGroupQuotaRefSlugMap((prev) => ({ ...prev, [group.id]: val }));
                                        }
                                      }}
                                      options={groupedOptions.length > 1 ? groupedOptions : pricedModels.map((pm) => ({ value: pm.slug, label: pm.slug }))}
                                    />
                                  );
                                })()}
                              </div>
                            </div>

                            {/* Progress Bar */}
                            {hasQuotaLimit && (
                              <div
                                style={{
                                  width: '100%',
                                  height: '6px',
                                  borderRadius: '9999px',
                                  backgroundColor: 'rgba(120, 120, 128, 0.22)',
                                  overflow: 'hidden',
                                }}
                              >
                                <div
                                  style={{
                                    width: `${usedPct}%`,
                                    height: '100%',
                                    borderRadius: '9999px',
                                    backgroundColor: statusColor,
                                    transition: 'width 0.3s cubic-bezier(0.32, 0.72, 0, 1), background-color 0.2s ease',
                                  }}
                                />
                              </div>
                            )}

                            {/* Balanced Metadata Row */}
                            {metaParts.length > 0 && (
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '0.45rem',
                                  flexWrap: 'wrap',
                                  fontSize: '0.71875rem',
                                  color: 'var(--text-muted)',
                                  fontVariantNumeric: 'tabular-nums',
                                  lineHeight: 1.4,
                                }}
                              >
                                {metaParts.map((part, idx) => (
                                  <React.Fragment key={part}>
                                    {idx > 0 && (
                                      <span aria-hidden="true" style={{ opacity: 0.45 }}>·</span>
                                    )}
                                    <span>{part}</span>
                                  </React.Fragment>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {discovered.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                {discovered.length} models loaded from token
                              </span>
                              <button
                                type="button"
                                onClick={() => setGroupPickerOpenMap((prev) => ({ ...prev, [group.id]: !prev[group.id] }))}
                                className="ea-set-pill-btn"
                                style={{ height: '28px', padding: '0 11px', fontSize: '0.72rem' }}
                              >
                                {isPickerOpen ? 'Hide Models' : 'Browse Models'}
                              </button>
                            </div>

                            {isPickerOpen && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', paddingTop: '0.35rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                  <div style={{ position: 'relative', flex: 1, minWidth: '180px' }}>
                                    <FiSearch size={12} style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                                    <input
                                      type="text"
                                      placeholder={`Filter ${discovered.length} models...`}
                                      value={groupModelSearchMap[group.id] || ''}
                                      onChange={(e) => setGroupModelSearchMap((prev) => ({ ...prev, [group.id]: e.target.value }))}
                                      className="ea-set-input"
                                      style={{ height: '32px', paddingLeft: '2rem', fontSize: '0.78125rem' }}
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
                                    className="ea-set-pill-btn"
                                    style={{ height: '32px', padding: '0 11px', fontSize: '0.72rem' }}
                                  >
                                    + Add ({filteredDiscovered.length}{filteredDiscovered.length > 25 ? ' · narrow ≤25' : ''})
                                  </button>
                                </div>

                                <div style={{ maxHeight: '190px', overflowY: 'auto' }}>
                                  {filteredDiscovered.slice(0, 80).map((dm, dIdx) => {
                                    const isAdded = existingChildSet.has(dm.id.toLowerCase());
                                    return (
                                      <div
                                        key={dm.id}
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'space-between',
                                          gap: '0.5rem',
                                          padding: '0.5rem 0',
                                          borderTop: dIdx > 0 ? '0.5px solid rgba(84, 84, 88, 0.35)' : 'none',
                                        }}
                                      >
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0, flexWrap: 'wrap' }}>
                                          <span style={{ fontSize: '0.78125rem', color: 'var(--text-primary)', fontWeight: 500, fontFamily: 'monospace' }}>{dm.id}</span>
                                          <span className="ea-set-tag">
                                            {isExternalChildImageCapable({ id: dm.id, purpose: dm.purpose }) ? 'Image' : 'Text'}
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
                                          className={`ea-set-pill-btn${isAdded ? '' : ' is-primary'}`}
                                          style={{ height: '26px', padding: '0 10px', fontSize: '0.7rem' }}
                                        >
                                          {isAdded ? 'Added' : 'Add'}
                                        </button>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Child Models Sub-section */}
                  <div className="ea-set-divider">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0.7rem 1.05rem',
                      }}
                    >
                      <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                        Models · {(group.models || []).length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setOpenChildFormMap((prev) => ({ ...prev, [group.id]: !prev[group.id] }))}
                        className="ea-set-pill-btn"
                        style={{ height: '26px', padding: '0 10px', fontSize: '0.7rem' }}
                      >
                        <FiPlus size={11} />
                        <span>{isChildFormOpen ? 'Done' : 'Add Model'}</span>
                      </button>
                    </div>

                    {isChildFormOpen && (
                      <form
                        onSubmit={(e) => {
                          handleAddExternalChild(e, group.id, group.title);
                          setOpenChildFormMap((prev) => ({ ...prev, [group.id]: false }));
                        }}
                        className="ea-set-divider"
                        style={{
                          padding: '0.8rem 1.05rem',
                          display: 'grid',
                          gridTemplateColumns: isMobile ? '1fr' : 'minmax(160px, 1.2fr) minmax(150px, 1fr) 170px auto',
                          gap: '0.55rem',
                          alignItems: 'end',
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                          <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                            Model ID
                          </label>
                          <input
                            type="text"
                            placeholder="e.g. gpt-4.1"
                            value={draft.id}
                            onChange={(e) =>
                              setChildDrafts((prev) => ({
                                ...prev,
                                [group.id]: { ...draft, id: e.target.value },
                              }))
                            }
                            className="ea-set-input"
                            style={{ fontFamily: 'monospace' }}
                          />
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                          <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                            Title
                          </label>
                          <input
                            type="text"
                            placeholder="e.g. GPT-4.1"
                            value={draft.name}
                            onChange={(e) =>
                              setChildDrafts((prev) => ({
                                ...prev,
                                [group.id]: { ...draft, name: e.target.value },
                              }))
                            }
                            className="ea-set-input"
                          />
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                          <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                            Purpose
                          </label>
                          <Select
                            width={isMobile ? '100%' : '170px'}
                            height="36px"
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
                          className="ea-set-pill-btn is-primary"
                          style={{ height: '36px' }}
                        >
                          <FiPlus size={13} />
                          <span>Add</span>
                        </button>
                      </form>
                    )}

                    {(group.models || []).length === 0 ? (
                      <div style={{ padding: '0 1.05rem 0.9rem', fontSize: '0.78125rem', color: 'var(--text-muted)' }}>
                        No models added yet.
                      </div>
                    ) : (
                      <div className="ea-set-divider">
                        {(group.models || []).map((child) => (
                          <div key={child.id} className="ea-set-row">
                            <div className="ea-set-row-main">
                              <div className="ea-set-row-title">
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{child.name}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isTextOnlyOrVisionLLMId(child.id)) {
                                      if (child.purpose !== 'text') {
                                        const fixed = updateChildPurposeInCustomAIGroup(group.id, child.id, 'text');
                                        setExtGroups(fixed);
                                      }
                                      showToast(`"${child.id}" is a Text/Vision LLM and stays as Text LLM.`);
                                      return;
                                    }
                                    const cycle: RunwareModelPurpose[] = ['all', 'enhance', 'hero', 'upscale', 'text'];
                                    const idx = cycle.indexOf(child.purpose);
                                    const nextPurpose = cycle[(idx + 1) % cycle.length];
                                    const updated = updateChildPurposeInCustomAIGroup(group.id, child.id, nextPurpose);
                                    setExtGroups(updated);
                                    showToast(`${child.name} set to ${nextPurpose === 'all' ? 'All Image' : nextPurpose === 'text' ? 'Text LLM' : nextPurpose}`);
                                  }}
                                  className="ea-set-tag"
                                  style={{ border: 'none', cursor: 'pointer' }}
                                >
                                  {(isTextOnlyOrVisionLLMId(child.id) && !isExplicitImageGenerationModelId(child.id)) ? 'Text LLM' : (child.purpose === 'all' ? 'All Image' : child.purpose === 'text' ? 'Text LLM' : child.purpose)}
                                </button>
                              </div>
                              {child.name !== child.id && (
                                <span className="ea-set-row-sub" style={{ fontFamily: 'monospace' }}>
                                  {child.id}
                                </span>
                              )}
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0 }}>
                              <ToggleSwitch
                                checked={child.active !== false}
                                onChange={(val) => {
                                  const updated = toggleChildInCustomAIGroup(group.id, child.id, val);
                                  setExtGroups(updated);
                                  showToast(`${child.name} ${val ? 'enabled' : 'disabled'}`);
                                }}
                                size="sm"
                                activeColor="#30D158"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = removeChildFromCustomAIGroup(group.id, child.id);
                                  setExtGroups(updated);
                                  showToast(`Removed "${child.name}" from ${group.title}`);
                                }}
                                title={`Remove ${child.name}`}
                                className="ea-set-icon-btn is-danger"
                              >
                                <FiTrash2 size={13} />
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
          </section>
        </div>
      )}

      {/* Sub-Tab 3: Execution History & Logs */}
      {activeSubTab === 'history' && (
        <section className="ea-set-section">
          <div className="ea-set-section-head">
            <span className="ea-set-label">Execution Logs · {history.length}</span>
            {history.length > 0 && (
              <button
                type="button"
                onClick={handleClearLogs}
                className="ea-set-pill-btn is-danger"
                style={{ height: '26px', padding: '0 10px', fontSize: '0.71875rem' }}
              >
                <FiTrash2 size={11} />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div className="ea-set-card">
            {history.length === 0 ? (
              <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84375rem' }}>
                No execution logs yet.
              </div>
            ) : (
              <div style={{ maxHeight: '420px', overflowY: 'auto' }}>
                {history.map((item, idx) => (
                  <div
                    key={item.id}
                    className="ea-set-row"
                    style={{
                      alignItems: 'flex-start',
                      borderTop: idx > 0 ? '0.5px solid rgba(84, 84, 88, 0.45)' : undefined,
                    }}
                  >
                    <div className="ea-set-row-main">
                      <div className="ea-set-row-title">
                        <span
                          className="ea-set-status-dot"
                          style={{ backgroundColor: item.status === 'success' ? '#30D158' : '#FF453A' }}
                        />
                        <span>{item.model}</span>
                        {item.durationMs && (
                          <span style={{ fontSize: '0.71875rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                            {item.durationMs}ms
                          </span>
                        )}
                      </div>
                      <span
                        className="ea-set-row-sub"
                        style={{
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          maxWidth: '620px',
                        }}
                      >
                        {item.outputPreview || item.prompt}
                      </span>
                    </div>
                    <span style={{ fontSize: '0.71875rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                      {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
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
