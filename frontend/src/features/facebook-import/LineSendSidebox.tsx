import React, { useState } from 'react';
import {
  FiCheck,
  FiCheckCircle,
  FiEdit2,
  FiEye,
  FiEyeOff,
  FiKey,
  FiLink,
  FiPlus,
  FiRefreshCw,
  FiShield,
  FiStar,
  FiTrash2,
  FiUsers,
  FiX,
} from 'react-icons/fi';
import { SiLine } from 'react-icons/si';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { Select } from '../../components/ui/Select';
import { ConfirmActionModal } from '../../components/ui/ConfirmSafetyCheckbox';
import {
  createLineProfile,
  deleteLineProfile,
  setDefaultLineProfile,
  updateLineProfile,
  type LineEnvInfo,
  type LineLinkMode,
  type LineProfile,
  type LineTestResult,
} from '../../services/lineService';
import { getJoinedLineNodeOptions, validateLineLinkUrl } from './lineSendUtils';

export interface LineSendSideboxProps {
  isDark: boolean;
  boxConfig: any;
  workflowConfig: any;
  onUpdateBoxConfig: (updated: Record<string, any>) => void;
  onToggleEnabled: () => void;
  profiles: LineProfile[];
  envInfo: LineEnvInfo | null;
  profilesLoading: boolean;
  onReloadProfiles: () => Promise<void>;
  transientOverrideToken: string;
  onChangeTransientOverrideToken: (val: string) => void;
  onTestConnection: () => Promise<void>;
  isTestingConnection: boolean;
  lastTestResult: LineTestResult | null;
}

export const LineSendSidebox: React.FC<LineSendSideboxProps> = ({
  isDark,
  boxConfig,
  workflowConfig,
  onUpdateBoxConfig,
  onToggleEnabled,
  profiles,
  envInfo,
  profilesLoading,
  onReloadProfiles,
  transientOverrideToken,
  onChangeTransientOverrideToken,
  onTestConnection,
  isTestingConnection,
  lastTestResult,
}) => {
  const [formMode, setFormMode] = useState<'none' | 'create' | 'edit'>('none');
  const [editingProfileId, setEditingProfileId] = useState<number | null>(null);
  const [profileName, setProfileName] = useState('');
  const [officialAccount, setOfficialAccount] = useState('');
  const [providerName, setProviderName] = useState('');
  const [groupId, setGroupId] = useState('');
  const [channelAccessToken, setChannelAccessToken] = useState('');
  const [showFormToken, setShowFormToken] = useState(false);
  const [showOverrideToken, setShowOverrideToken] = useState(false);
  const [setAsDefault, setSetAsDefault] = useState(true);
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedProfileId = Number(boxConfig.lineProfileId || 0);
  const activeProfile =
    (selectedProfileId > 0 ? profiles.find((p) => p.id === selectedProfileId) : null) ||
    profiles.find((p) => p.is_default) ||
    profiles[0] ||
    null;

  const nodeOptions = getJoinedLineNodeOptions(boxConfig, workflowConfig);
  const textOpts = nodeOptions.filter((o) => o.isText);
  const imgOpts = nodeOptions.filter((o) => o.isImage);
  const labelById = new Map(nodeOptions.map((o) => [o.value, o.label]));

  const currentTextIds: string[] = Array.isArray(boxConfig.lineTextSourceIds)
    ? boxConfig.lineTextSourceIds.filter((id: string) => textOpts.some((o) => o.value === id))
    : boxConfig.lineTextSourceId && boxConfig.lineTextSourceId !== 'auto' && boxConfig.lineTextSourceId !== 'none'
    ? [boxConfig.lineTextSourceId].filter((id) => textOpts.some((o) => o.value === id))
    : [];
  const isTextAuto = (!boxConfig.lineTextSourceId || boxConfig.lineTextSourceId === 'auto') && currentTextIds.length === 0;
  const isTextNone = boxConfig.lineTextSourceId === 'none' && currentTextIds.length === 0;

  const currentImageIds: string[] = Array.isArray(boxConfig.lineImageSourceIds)
    ? boxConfig.lineImageSourceIds.filter((id: string) => imgOpts.some((o) => o.value === id))
    : boxConfig.lineImageSourceId && boxConfig.lineImageSourceId !== 'auto' && boxConfig.lineImageSourceId !== 'none'
    ? [boxConfig.lineImageSourceId].filter((id) => imgOpts.some((o) => o.value === id))
    : [];
  const isImgAuto = (!boxConfig.lineImageSourceId || boxConfig.lineImageSourceId === 'auto') && currentImageIds.length === 0;
  const isImgNone = boxConfig.lineImageSourceId === 'none' && currentImageIds.length === 0;

  const inputStyle: React.CSSProperties = {
    width: '100%',
    height: '40px',
    padding: '0 0.875rem',
    borderRadius: '8px',
    border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1',
    backgroundColor: isDark ? '#1D1F22' : '#FFFFFF',
    color: isDark ? '#ECEEF0' : 'var(--text-primary)',
    fontSize: '0.84375rem',
    boxSizing: 'border-box',
  };

  const secondaryButtonStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '5px',
    height: '32px',
    padding: '0 11px',
    borderRadius: '7px',
    border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1',
    backgroundColor: isDark ? '#25282B' : '#FFFFFF',
    color: isDark ? '#ECEEF0' : 'var(--text-primary)',
    fontSize: '0.75rem',
    fontWeight: 500,
    cursor: 'pointer',
  };

  const openCreateForm = () => {
    setFormMode('create');
    setEditingProfileId(null);
    setProfileName('');
    setOfficialAccount('');
    setProviderName('');
    setGroupId(envInfo?.env_group_id || 'C77eb31e448df16b9ff58e2f433c4fe25');
    setChannelAccessToken('');
    setSetAsDefault(false);
    setFormError(null);
    setShowFormToken(false);
  };

  const openEditForm = (prof: LineProfile) => {
    setFormMode('edit');
    setEditingProfileId(prof.id);
    setProfileName(prof.profile_name || '');
    setOfficialAccount(prof.official_account || '');
    setProviderName(prof.provider_name || '');
    setGroupId(prof.group_id || '');
    setChannelAccessToken('');
    setSetAsDefault(prof.is_default);
    setFormError(null);
    setShowFormToken(false);
  };

  const handleSaveProfileForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSaving(true);
    try {
      if (formMode === 'create') {
        const res = await createLineProfile({
          profile_name: profileName.trim(),
          official_account: officialAccount.trim(),
          provider_name: providerName.trim(),
          group_id: groupId.trim(),
          channel_access_token: channelAccessToken.trim() || undefined,
          is_default: setAsDefault,
        });
        await onReloadProfiles();
        onUpdateBoxConfig({
          lineProfileId: res.profile.id,
          lineProfileKey: res.profile.profile_key,
        });
      } else if (formMode === 'edit' && editingProfileId) {
        const res = await updateLineProfile(editingProfileId, {
          profile_name: profileName.trim(),
          official_account: officialAccount.trim(),
          provider_name: providerName.trim(),
          group_id: groupId.trim(),
          channel_access_token: channelAccessToken.trim() || undefined,
          is_default: setAsDefault,
        });
        await onReloadProfiles();
        onUpdateBoxConfig({
          lineProfileId: res.profile.id,
          lineProfileKey: res.profile.profile_key,
        });
      }
      setFormMode('none');
      setChannelAccessToken('');
    } catch (err: any) {
      setFormError(err?.message || 'Failed saving LINE profile');
    } finally {
      setFormSaving(false);
    }
  };

  const [showDeleteProfileConfirm, setShowDeleteProfileConfirm] = useState(false);

  const handleDeleteSelectedProfile = () => {
    if (!activeProfile) return;
    setShowDeleteProfileConfirm(true);
  };

  const handleConfirmDeleteProfile = async () => {
    setShowDeleteProfileConfirm(false);
    if (!activeProfile) return;
    try {
      await deleteLineProfile(activeProfile.id);
      if (selectedProfileId === activeProfile.id) {
        onUpdateBoxConfig({ lineProfileId: undefined, lineProfileKey: undefined });
      }
      await onReloadProfiles();
    } catch (err: any) {
      setFormError(err?.message || 'Failed deleting profile');
    }
  };

  const getChipStyle = (isSelected: boolean): React.CSSProperties => ({
    padding: '6px 12px',
    borderRadius: '7px',
    fontSize: '0.78125rem',
    fontWeight: isSelected ? 600 : 500,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    border: isSelected
      ? (isDark ? '1px solid rgba(255, 255, 255, 0.18)' : '1px solid rgba(59, 130, 246, 0.55)')
      : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
    backgroundColor: isSelected
      ? (isDark ? '#2A2D32' : '#EFF6FF')
      : (isDark ? '#1D1F22' : '#FFFFFF'),
    color: isSelected
      ? (isDark ? '#ECEEF0' : 'var(--accent-primary)')
      : (isDark ? '#9BA1A8' : 'var(--text-primary)'),
    transition: 'all 0.15s ease',
  });

  const renderSourceSelector = (
    title: string,
    opts: Array<{ value: string; label: string }>,
    selectedIds: string[],
    isAuto: boolean,
    isNone: boolean,
    arrayKey: 'lineTextSourceIds' | 'lineImageSourceIds',
    singleKey: 'lineTextSourceId' | 'lineImageSourceId'
  ) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: isDark ? '#9BA1A8' : 'var(--text-muted)' }}>
          {title}
        </label>
        <span style={{ fontSize: '0.72rem', color: isDark ? '#7D828A' : 'var(--text-muted)' }}>
          {isAuto ? `Auto (${opts.length})` : isNone ? 'None' : `${selectedIds.length} selected`}
        </span>
      </div>

      {opts.length === 0 ? (
        <div style={{ fontSize: '0.78125rem', color: isDark ? '#7D828A' : 'var(--text-muted)', fontStyle: 'italic' }}>
          No connected {title.toLowerCase()} yet. Wire an upstream node into this box.
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
            <button
              type="button"
              onClick={() => onUpdateBoxConfig({ [arrayKey]: [], [singleKey]: 'auto' })}
              style={getChipStyle(isAuto)}
            >
              Auto (All)
            </button>

            <button
              type="button"
              onClick={() => onUpdateBoxConfig({ [arrayKey]: [], [singleKey]: 'none' })}
              style={getChipStyle(isNone)}
            >
              None
            </button>

            {opts.map((opt) => {
              const idx = selectedIds.indexOf(opt.value);
              const isSel = idx !== -1;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    const next = isSel
                      ? selectedIds.filter((id) => id !== opt.value)
                      : [...selectedIds, opt.value];
                    onUpdateBoxConfig({
                      [arrayKey]: next,
                      [singleKey]: next.length > 0 ? next[0] : 'none',
                    });
                  }}
                  style={getChipStyle(isSel)}
                >
                  {isSel && (
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: isDark ? '#ECEEF0' : 'var(--accent-primary)' }}>
                      #{idx + 1}
                    </span>
                  )}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {selectedIds.length > 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
              {selectedIds.map((sid, idx) => (
                <div
                  key={sid}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    border: isDark ? '1px solid rgba(255,255,255,0.1)' : '1px solid #E2E8F0',
                    backgroundColor: isDark ? '#1D1F22' : '#F8FAFC',
                    fontSize: '0.8125rem',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}>
                    #{idx + 1} {labelById.get(sid) || sid}
                  </span>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => {
                        const copy = [...selectedIds];
                        [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                        onUpdateBoxConfig({ [arrayKey]: copy, [singleKey]: copy[0] });
                      }}
                      style={{ fontSize: '0.7rem', padding: '2px 7px', borderRadius: '4px', border: '1px solid var(--border-color)', background: 'transparent', color: idx === 0 ? 'var(--text-muted)' : 'var(--text-primary)', cursor: idx === 0 ? 'default' : 'pointer' }}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={idx === selectedIds.length - 1}
                      onClick={() => {
                        const copy = [...selectedIds];
                        [copy[idx], copy[idx + 1]] = [copy[idx + 1], copy[idx]];
                        onUpdateBoxConfig({ [arrayKey]: copy, [singleKey]: copy[0] });
                      }}
                      style={{ fontSize: '0.7rem', padding: '2px 7px', borderRadius: '4px', border: '1px solid var(--border-color)', background: 'transparent', color: idx === selectedIds.length - 1 ? 'var(--text-muted)' : 'var(--text-primary)', cursor: idx === selectedIds.length - 1 ? 'default' : 'pointer' }}
                    >
                      ↓
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );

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
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          padding: '0 1.125rem',
          height: '62px',
          minHeight: '62px',
          maxHeight: '62px',
          boxSizing: 'border-box',
          backgroundColor: isDark ? '#25282B' : '#FFFFFF',
          borderBottom: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #E2E8F0',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: '28px',
            height: '28px',
            borderRadius: '7px',
            backgroundColor: 'rgba(6, 199, 85, 0.14)',
            color: '#06C755',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <SiLine size={14} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '0.9375rem', fontWeight: 700, color: isDark ? '#ECEEF0' : 'var(--text-primary)' }}>
            LINE Send Settings
          </div>
          <div style={{ fontSize: '0.72rem', color: isDark ? '#7D828A' : 'var(--text-muted)', marginTop: '1px' }}>
            Account profiles, group switching &amp; input sources
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '1.125rem 1.25rem 3rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '1.125rem' }}>
        {/* Node Status */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: '12px',
            borderBottom: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid var(--border-color)',
          }}
        >
          <div>
            <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>Node Status</div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              {boxConfig.enabled !== false ? 'Executing during workflow run' : 'Node is bypassed (will skip during workflow run)'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: boxConfig.enabled !== false ? '#10B981' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  backgroundColor: boxConfig.enabled !== false ? '#10B981' : '#6B7280',
                }}
              />
              <span>{boxConfig.enabled !== false ? 'Active' : 'Disabled'}</span>
            </span>
            <ToggleSwitch checked={boxConfig.enabled !== false} onChange={onToggleEnabled} activeColor="#10B981" size="md" />
          </div>
        </div>

        {/* Profile Selector */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: isDark ? '#9BA1A8' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <FiUsers size={12} />
              <span>LINE Account / Group Profile</span>
            </label>
            <button
              type="button"
              onClick={openCreateForm}
              style={secondaryButtonStyle}
            >
              <FiPlus size={12} />
              <span>New Account</span>
            </button>
          </div>

          <Select
            options={[
              { value: '0', label: activeProfile ? `Active Default (${activeProfile.profile_name})` : 'Active Default (Env Fallback)' },
              ...profiles.map((p) => ({
                value: String(p.id),
                label: `${p.profile_name}${p.is_default ? ' [Default]' : ''} · ${p.group_id.slice(0, 10)}...`,
              })),
            ]}
            value={String(selectedProfileId || 0)}
            onChange={(val) => {
              const idNum = Number(val);
              const picked = profiles.find((p) => p.id === idNum);
              onUpdateBoxConfig({
                lineProfileId: idNum > 0 ? idNum : undefined,
                lineProfileKey: picked?.profile_key || undefined,
              });
            }}
            height="40px"
          />

          {/* Selected / Active Profile Card */}
          {activeProfile && (
            <div
              style={{
                padding: '0.75rem 0.85rem',
                borderRadius: '8px',
                border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #E2E8F0',
                backgroundColor: isDark ? '#1D1F22' : '#F8FAFC',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem',
                fontSize: '0.75rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                  {activeProfile.profile_name}
                </span>
                <span
                  style={{
                    fontSize: '0.6875rem',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: '5px',
                    backgroundColor: isDark ? '#25282B' : '#FFFFFF',
                    border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1',
                    color: isDark ? '#B4B8BE' : '#475569',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                  }}
                >
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: activeProfile.has_token ? '#10B981' : '#EF4444',
                    }}
                  />
                  <span>
                    {activeProfile.token_source === 'profile'
                      ? `Encrypted (${activeProfile.token_hint})`
                      : activeProfile.token_source === 'env'
                      ? `Env (${activeProfile.token_hint})`
                      : 'No Token'}
                  </span>
                </span>
              </div>
              <div style={{ color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                Group ID: <code style={{ color: 'var(--text-secondary)' }}>{activeProfile.group_id}</code>
              </div>
              {activeProfile.provider_name && (
                <div style={{ color: 'var(--text-muted)' }}>
                  Provider: <span style={{ color: 'var(--text-secondary)' }}>{activeProfile.provider_name}</span>
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
                <button
                  type="button"
                  onClick={onTestConnection}
                  disabled={isTestingConnection || profilesLoading}
                  style={{
                    ...secondaryButtonStyle,
                    cursor: isTestingConnection ? 'wait' : 'pointer',
                  }}
                >
                  <FiRefreshCw size={12} className={isTestingConnection ? 'spin' : undefined} />
                  <span>{isTestingConnection ? 'Verifying...' : 'Verify Token & Group'}</span>
                </button>

                {!activeProfile.is_default && (
                  <button
                    type="button"
                    onClick={async () => {
                      await setDefaultLineProfile(activeProfile.id);
                      await onReloadProfiles();
                    }}
                    style={secondaryButtonStyle}
                  >
                    <FiStar size={12} />
                    <span>Set Default</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => openEditForm(activeProfile)}
                  style={secondaryButtonStyle}
                >
                  <FiEdit2 size={12} />
                  <span>Edit</span>
                </button>

                {profiles.length > 1 && (
                  <button
                    type="button"
                    onClick={handleDeleteSelectedProfile}
                    style={{
                      ...secondaryButtonStyle,
                      color: '#EF4444',
                      border: '1px solid rgba(239, 68, 68, 0.25)',
                    }}
                    title="Delete profile"
                  >
                    <FiTrash2 size={12} />
                  </button>
                )}
              </div>

              {lastTestResult && (
                <div
                  style={{
                    marginTop: '4px',
                    padding: '7px 9px',
                    borderRadius: '6px',
                    backgroundColor: lastTestResult.success ? 'var(--status-success-bg)' : 'var(--status-danger-bg)',
                    color: lastTestResult.success ? 'var(--status-success)' : 'var(--status-danger)',
                    fontSize: '0.72rem',
                    lineHeight: 1.4,
                  }}
                >
                  {lastTestResult.success ? (
                    <>
                      <FiCheckCircle size={12} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                      Bot: <strong>{lastTestResult.bot_display_name || 'OK'}</strong> ({lastTestResult.bot_basic_id || 'verified'})
                      {lastTestResult.group_name ? ` · Group: ${lastTestResult.group_name}` : ''}
                      {lastTestResult.group_verify_note ? ` — ${lastTestResult.group_verify_note}` : ''}
                    </>
                  ) : (
                    <span>{lastTestResult.error}</span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Create / Edit LINE Profile Form */}
          {formMode !== 'none' && (
            <form
              onSubmit={handleSaveProfileForm}
              style={{
                padding: '0.85rem',
                borderRadius: '8px',
                border: isDark ? '1px solid rgba(255, 255, 255, 0.14)' : '1px solid #CBD5E1',
                backgroundColor: isDark ? '#1D1F22' : '#F8FAFC',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.6rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {formMode === 'create' ? 'Add New LINE Profile' : 'Edit LINE Profile'}
                </span>
                <button
                  type="button"
                  onClick={() => setFormMode('none')}
                  style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
                >
                  <FiX size={15} />
                </button>
              </div>

              <input
                type="text"
                placeholder="Profile Name (e.g. Shine @471dxvfa)"
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                required
                style={inputStyle}
              />

              <input
                type="text"
                placeholder="Target Group ID (e.g. C77eb31e448df16b9ff58e2f433c4fe25)"
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                required
                style={inputStyle}
              />

              <div style={{ position: 'relative' }}>
                <input
                  type={showFormToken ? 'text' : 'password'}
                  placeholder={formMode === 'edit' ? 'Leave blank to keep encrypted token' : 'Channel Access Token (stored AES-256 encrypted)'}
                  value={channelAccessToken}
                  onChange={(e) => setChannelAccessToken(e.target.value)}
                  autoComplete="new-password"
                  style={{ ...inputStyle, paddingRight: '2.4rem' }}
                />
                <button
                  type="button"
                  onClick={() => setShowFormToken((v) => !v)}
                  style={{
                    position: 'absolute',
                    right: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                  }}
                >
                  {showFormToken ? <FiEyeOff size={14} /> : <FiEye size={14} />}
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <input
                  type="text"
                  placeholder="Official Account"
                  value={officialAccount}
                  onChange={(e) => setOfficialAccount(e.target.value)}
                  style={inputStyle}
                />
                <input
                  type="text"
                  placeholder="Provider"
                  value={providerName}
                  onChange={(e) => setProviderName(e.target.value)}
                  style={inputStyle}
                />
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '0.78125rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <input type="checkbox" checked={setAsDefault} onChange={(e) => setSetAsDefault(e.target.checked)} />
                <span>Set as active default profile</span>
              </label>

              {formError && <div style={{ fontSize: '0.75rem', color: 'var(--status-danger)' }}>{formError}</div>}

              <button
                type="submit"
                disabled={formSaving}
                style={{
                  height: '38px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: '#06C755',
                  color: '#FFFFFF',
                  fontSize: '0.84375rem',
                  fontWeight: 600,
                  cursor: formSaving ? 'wait' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  opacity: formSaving ? 0.7 : 1,
                }}
              >
                <FiCheck size={14} />
                <span>{formSaving ? 'Encrypting & Saving...' : 'Save & Use Profile'}</span>
              </button>
            </form>
          )}
        </div>

        {/* Per-Box Overrides */}
        <div
          style={{
            paddingTop: '0.85rem',
            borderTop: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #F1F5F9',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.65rem',
          }}
        >
          <div style={{ fontSize: '0.78125rem', fontWeight: 600, color: isDark ? '#9BA1A8' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '5px' }}>
            <FiKey size={12} />
            <span>Per-Box Group / Token Overrides</span>
          </div>

          <input
            type="text"
            value={boxConfig.lineOverrideGroupId || ''}
            onChange={(e) => onUpdateBoxConfig({ lineOverrideGroupId: e.target.value })}
            placeholder="Override Target Group ID (e.g. C...) — optional"
            style={inputStyle}
          />

          <div style={{ position: 'relative' }}>
            <input
              type={showOverrideToken ? 'text' : 'password'}
              value={transientOverrideToken}
              onChange={(e) => onChangeTransientOverrideToken(e.target.value)}
              placeholder="Per-run Token Override (session memory only)"
              autoComplete="new-password"
              style={{ ...inputStyle, paddingRight: '2.4rem' }}
            />
            <button
              type="button"
              onClick={() => setShowOverrideToken((v) => !v)}
              style={{
                position: 'absolute',
                right: '10px',
                top: '50%',
                transform: 'translateY(-50%)',
                border: 'none',
                background: 'transparent',
                color: 'var(--text-muted)',
                cursor: 'pointer',
              }}
            >
              {showOverrideToken ? <FiEyeOff size={14} /> : <FiEye size={14} />}
            </button>
          </div>
          <div style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <FiShield size={11} />
            <span>Session overrides stay in memory and are never saved in workflow JSON.</span>
          </div>
        </div>

        {/* Message Mode & Auto-Send */}
        <div
          style={{
            paddingTop: '0.85rem',
            borderTop: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #F1F5F9',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.65rem',
          }}
        >
          <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: isDark ? '#9BA1A8' : 'var(--text-muted)' }}>
            Message Delivery Mode
          </label>
          <Select
            options={[
              { value: 'text_and_images', label: 'Text + Images (up to 5 msgs total)' },
              { value: 'text_only', label: 'Text Only' },
              { value: 'images_only', label: 'Images Only (up to 5 images)' },
            ]}
            value={boxConfig.lineMessageMode || 'text_and_images'}
            onChange={(val) => onUpdateBoxConfig({ lineMessageMode: val })}
            height="40px"
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
            <div>
              <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                Auto-Send on Workflow Run
              </div>
              <div style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                Push automatically after upstream nodes finish
              </div>
            </div>
            <ToggleSwitch
              checked={boxConfig.lineAutoSend !== false}
              onChange={() => onUpdateBoxConfig({ lineAutoSend: boxConfig.lineAutoSend === false })}
              activeColor="#10B981"
              size="md"
            />
          </div>
        </div>

        {/* Link / Full Album URL & Card Mode */}
        <div
          style={{
            paddingTop: '0.85rem',
            borderTop: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #F1F5F9',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.65rem',
          }}
        >
          <div style={{ fontSize: '0.78125rem', fontWeight: 600, color: isDark ? '#9BA1A8' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '5px' }}>
            <FiLink size={12} />
            <span>Link / Full Album URL (Optional)</span>
          </div>

          <input
            type="url"
            value={boxConfig.lineLinkUrl || ''}
            onChange={(e) => onUpdateBoxConfig({ lineLinkUrl: e.target.value })}
            placeholder="https://... (Full photos, Google Drive, Canva, listing)"
            style={inputStyle}
          />

          {(() => {
            const rawUrl = String(boxConfig.lineLinkUrl || '').trim();
            const curMode: LineLinkMode =
              boxConfig.lineLinkMode === 'none' ||
              boxConfig.lineLinkMode === 'append_text' ||
              boxConfig.lineLinkMode === 'flex_card' ||
              boxConfig.lineLinkMode === 'template_button'
                ? boxConfig.lineLinkMode
                : rawUrl
                ? 'append_text'
                : 'none';
            const check = rawUrl && curMode !== 'none' ? validateLineLinkUrl(rawUrl, curMode) : { valid: true };
            if (!check.valid && check.error) {
              return (
                <div style={{ fontSize: '0.7rem', color: 'var(--status-danger)' }}>
                  {check.error}
                </div>
              );
            }
            return null;
          })()}

          <Select
            options={[
              { value: 'append_text', label: 'Include link in text message' },
              { value: 'flex_card', label: 'Link Card (Flex URI button message)' },
              { value: 'template_button', label: 'Template Button (LINE Buttons URI card)' },
              { value: 'none', label: 'Disabled (ignore URL field above)' },
            ]}
            value={
              boxConfig.lineLinkMode === 'none' ||
              boxConfig.lineLinkMode === 'append_text' ||
              boxConfig.lineLinkMode === 'flex_card' ||
              boxConfig.lineLinkMode === 'template_button'
                ? boxConfig.lineLinkMode
                : boxConfig.lineLinkUrl?.trim()
                ? 'append_text'
                : 'append_text'
            }
            onChange={(val) => onUpdateBoxConfig({ lineLinkMode: val as LineLinkMode })}
            height="40px"
          />

          <input
            type="text"
            value={boxConfig.lineLinkLabel || ''}
            onChange={(e) => onUpdateBoxConfig({ lineLinkLabel: e.target.value })}
            placeholder={
              boxConfig.lineLinkMode === 'flex_card' || boxConfig.lineLinkMode === 'template_button'
                ? 'Button label (default: View Full Album)'
                : 'Text label (default: Full Photos / Details:)'
            }
            style={inputStyle}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.7rem', fontWeight: 600, color: isDark ? '#9BA1A8' : 'var(--text-muted)' }}>
              Upstream Link Fallback Source
            </span>
            <Select
              options={[
                { value: 'manual', label: 'Manual Link Input Only' },
                { value: 'trigger', label: 'Trigger Source URL (when manual is empty)' },
                ...nodeOptions.map((o) => ({
                  value: o.value,
                  label: `Extract URL from ${o.label}`,
                })),
              ]}
              value={boxConfig.lineLinkSourceId || 'manual'}
              onChange={(val) => onUpdateBoxConfig({ lineLinkSourceId: val })}
              height="40px"
            />
          </div>
        </div>

        {/* Upstream Source Pickers */}
        <div
          style={{
            paddingTop: '0.85rem',
            borderTop: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #F1F5F9',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.95rem',
          }}
        >
          {renderSourceSelector(
            'Text Sources',
            textOpts,
            currentTextIds,
            isTextAuto,
            isTextNone,
            'lineTextSourceIds',
            'lineTextSourceId'
          )}

          {renderSourceSelector(
            'Image / Asset Sources',
            imgOpts,
            currentImageIds,
            isImgAuto,
            isImgNone,
            'lineImageSourceIds',
            'lineImageSourceId'
          )}
        </div>
      </div>

      <ConfirmActionModal
        isOpen={showDeleteProfileConfirm}
        onClose={() => setShowDeleteProfileConfirm(false)}
        onConfirm={() => void handleConfirmDeleteProfile()}
        title="Delete LINE Profile"
        message={
          activeProfile ? (
            <>
              Are you sure you want to delete LINE profile <strong>"{activeProfile.profile_name}"</strong>?
            </>
          ) : null
        }
        confirmLabel="Confirm Delete"
      />
    </div>
  );
};
