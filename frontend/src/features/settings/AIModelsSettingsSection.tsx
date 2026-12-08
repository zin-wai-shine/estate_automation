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
  getModelRoutingPrefs,
  saveModelRoutingPrefs,
  RUNWARE_TEXT_LLM_CATALOG,
  type AIProviderConfig,
  type AIHistoryEntry,
  type CustomRunwareModel,
  type RunwareModelPurpose,
  type RunwareModelTaskType,
} from '../ai-models/aiModelStorage';

export const AIModelsSettingsSection: React.FC = () => {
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

  useEffect(() => {
    setProviders(getAIProviders());
    setHistory(getAIHistory());
    const unsub = subscribeCustomRunwareModels(() => {
      setCustomModels(getCustomRunwareModels());
      setProviders(getAIProviders());
      setCopywriterModel(getModelRoutingPrefs().copywriterModel);
    });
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
                const isRw =
                  RUNWARE_TEXT_LLM_CATALOG.some((m) => m.id === val) ||
                  customModels.some((m) => m.id === val && (m.purpose === 'text' || m.purpose === 'all'));
                setCopywriterModel(val);
                saveModelRoutingPrefs({
                  copywriterModel: val,
                  copywriterProvider: isRw ? 'runware_ai' : 'google_ai',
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
                gridTemplateColumns: 'minmax(180px, 1.2fr) minmax(160px, 1fr) 170px auto',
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
                  width="170px"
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
