import React from 'react';
import { FiExternalLink, FiRefreshCw, FiSettings } from 'react-icons/fi';
import { Select } from '../../components/ui/Select';
import type { BrowserProfile } from './types';
import {
  buildProfileSelectOptions,
  resolveEffectiveNodeProfile,
  useBrowserSyncDisabled,
  type BrowserProfileSourceMode,
  type SyncedSocialProfileSummary,
} from '../../services/browserSyncService';

interface SyncedBrowserProfileControlProps {
  title?: string;
  sourceMode?: BrowserProfileSourceMode;
  existingProfileKey?: string;
  existingProfileName?: string;
  currentProfileKey?: string;
  currentProfileName?: string;
  defaultProfileKey?: string;
  defaultProfileName?: string;
  profilesList: BrowserProfile[];
  syncedProfiles?: SyncedSocialProfileSummary[];
  fallbackProfileKey?: string;
  isDark?: boolean;
  isSyncing?: boolean;
  isRefreshing?: boolean;
  syncFeedback?: { ok: boolean; msg: string } | null;
  onChangeSourceMode: (mode: BrowserProfileSourceMode) => void;
  onSelectExistingProfile: (profileKey: string, profileName: string) => void;
  onSelectCurrentProfile: (profileKey: string, profileName: string) => void;
  onRefreshProfiles: () => void;
  onSyncCurrentProfile?: () => void;
  onOpenProfile?: (resolvedKey: string, resolvedName: string) => void;
  openButtonLabel?: string;
  syncButtonLabel?: string;
  onOpenSettings?: () => void;
  disabledOnCloud?: boolean;
}

export const SyncedBrowserProfileControl: React.FC<SyncedBrowserProfileControlProps> = ({
  title = 'Browser Profile',
  sourceMode,
  existingProfileKey,
  existingProfileName,
  currentProfileKey,
  currentProfileName,
  defaultProfileKey = '',
  defaultProfileName = '',
  profilesList,
  syncedProfiles = [],
  fallbackProfileKey = 'Profile 14',
  isDark = true,
  isSyncing = false,
  isRefreshing = false,
  syncFeedback = null,
  onChangeSourceMode,
  onSelectExistingProfile,
  onSelectCurrentProfile,
  onRefreshProfiles,
  onSyncCurrentProfile,
  onOpenProfile,
  openButtonLabel = 'Open',
  syncButtonLabel = 'Sync',
  onOpenSettings,
  disabledOnCloud,
}) => {
  const hookDisabled = useBrowserSyncDisabled();
  const isDisabledOnCloud = Boolean(disabledOnCloud ?? hookDisabled);

  const resolved = resolveEffectiveNodeProfile({
    sourceMode,
    existingProfileKey,
    existingProfileName,
    currentProfileKey,
    currentProfileName,
    defaultProfileKey,
    defaultProfileName,
    profilesList,
    syncedProfiles,
    fallbackProfileKey,
  });

  const baseOptions = buildProfileSelectOptions(profilesList, syncedProfiles);
  const currentOptions =
    baseOptions.length > 0
      ? baseOptions
      : [
          {
            value: resolved.profileKey,
            label:
              resolved.profileName !== resolved.profileKey
                ? `${resolved.profileName} (${resolved.profileKey})`
                : `Chrome Profile (${resolved.profileKey})`,
          },
        ];

  const defaultMatchedProfile = profilesList.find((p) => p.profile_key === defaultProfileKey);
  const defaultMatchedSynced = syncedProfiles.find((s) => s.profile_key === defaultProfileKey);
  const defaultDisplayName =
    (defaultProfileName &&
    defaultProfileKey &&
    defaultProfileName.toLowerCase() !== defaultProfileKey.toLowerCase()
      ? defaultProfileName
      : '') ||
    defaultMatchedProfile?.display_name ||
    defaultMatchedSynced?.profile_name ||
    defaultProfileName ||
    defaultProfileKey ||
    resolved.profileName;

  const defaultSummarySub = defaultProfileKey
    ? defaultDisplayName.toLowerCase() !== defaultProfileKey.toLowerCase()
      ? `${defaultProfileKey}${defaultMatchedSynced?.c_user ? ` · FB #${defaultMatchedSynced.c_user}` : ''}`
      : `${defaultProfileKey}${defaultMatchedSynced?.c_user ? ` · FB #${defaultMatchedSynced.c_user}` : ''}`
    : undefined;

  const existingOptions = [
    {
      value: '__default__',
      label:
        defaultProfileKey &&
        defaultDisplayName &&
        defaultDisplayName.toLowerCase() !== defaultProfileKey.toLowerCase()
          ? `Settings Default · ${defaultDisplayName}`
          : `Settings Default (${defaultDisplayName})`,
      subLabel: defaultSummarySub,
      badge: defaultMatchedSynced ? 'Synced' : 'Default',
      badgeTone: (defaultMatchedSynced ? 'green' : 'blue') as 'green' | 'blue',
    },
    ...baseOptions,
  ];

  const handleOpenSettingsClick = () => {
    if (onOpenSettings) {
      onOpenSettings();
      return;
    }
    window.location.href = '/settings?tab=browser_sync';
  };

  const textMuted = isDark ? '#9BA1A8' : '#64748B';
  const cardBorder = isDark ? 'rgba(255, 255, 255, 0.1)' : '#CBD5E1';

  if (isDisabledOnCloud) {
    return (
      <div
        className="ea-sync-profile-control"
        style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}
      >
        <div
          className="ea-sync-profile-header"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted }}>
              {title}
            </label>
            <span
              style={{
                fontSize: '0.625rem',
                fontWeight: 600,
                padding: '2px 7px',
                borderRadius: '999px',
                backgroundColor: isDark ? 'rgba(118, 118, 128, 0.24)' : '#E2E8F0',
                color: isDark ? 'rgba(235, 235, 245, 0.78)' : '#475569',
                whiteSpace: 'nowrap',
              }}
            >
              Disabled on Cloud VPS
            </span>
          </div>
        </div>
        <div
          style={{
            padding: '0.65rem 0.75rem',
            borderRadius: '8px',
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC',
            border: `1px solid ${cardBorder}`,
            fontSize: '0.72rem',
            lineHeight: 1.45,
            color: textMuted,
          }}
        >
          Browser sync and remote browser workers are turned off on this server. Open your local Mac desktop app to use synced Chrome profiles.
        </div>
      </div>
    );
  }

  return (
    <div
      className="ea-sync-profile-control"
      style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
    >
      {/* Header Row */}
      <div
        className="ea-sync-profile-header"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
          <label style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted }}>
            {title}
          </label>
          <span
            className={`ea-sync-profile-badge ${resolved.isSynced ? 'is-synced' : ''}`}
            style={{
              fontSize: '0.625rem',
              fontWeight: 600,
              padding: '2px 7px',
              borderRadius: '999px',
              backgroundColor: resolved.isSynced
                ? 'rgba(16, 185, 129, 0.14)'
                : isDark
                  ? 'rgba(255, 255, 255, 0.06)'
                  : '#E2E8F0',
              color: resolved.isSynced ? '#10B981' : textMuted,
              whiteSpace: 'nowrap',
            }}
          >
            {resolved.mode === 'existing'
              ? resolved.isSynced
                ? 'Synced'
                : 'Settings'
              : resolved.isSynced
                ? 'Synced'
                : 'Custom'}
          </span>
        </div>

        <button
          type="button"
          className="ea-sync-profile-settings-btn"
          onClick={handleOpenSettingsClick}
          title="Configure Browser Sync profiles in Settings"
          style={{
            border: 'none',
            background: 'transparent',
            color: isDark ? '#60A5FA' : '#007AFF',
            fontSize: '0.6875rem',
            fontWeight: 600,
            cursor: 'pointer',
            padding: 0,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            whiteSpace: 'nowrap',
          }}
        >
          <FiSettings size={11} />
          <span>Settings</span>
        </button>
      </div>

      {/* Mode Switcher: Existing Synced vs Current Process */}
      <div
        className="ea-ext-mode-seg ea-sync-profile-seg"
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '4px',
          padding: '3px',
          borderRadius: '9px',
          backgroundColor: isDark ? '#111315' : '#E2E8F0',
          border: isDark ? '1px solid rgba(255, 255, 255, 0.07)' : '1px solid #CBD5E1',
        }}
      >
        {(
          [
            { id: 'existing', label: 'Existing Synced' },
            { id: 'current', label: 'Current Process' },
          ] as const
        ).map((opt) => {
          const isActive = resolved.mode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              className={`ea-seg-btn${isActive ? ' is-active' : ''}`}
              onClick={() => onChangeSourceMode(opt.id)}
              style={{
                height: '29px',
                borderRadius: '6px',
                border: isActive
                  ? isDark
                    ? '1px solid rgba(255, 255, 255, 0.14)'
                    : '1px solid #CBD5E1'
                  : '1px solid transparent',
                backgroundColor: isActive ? (isDark ? '#26292E' : '#FFFFFF') : 'transparent',
                color: isActive ? (isDark ? '#F8FAFC' : '#0F172A') : isDark ? '#8B929A' : '#64748B',
                fontSize: '0.72rem',
                fontWeight: 600,
                cursor: 'pointer',
                outline: 'none',
                transition: 'background-color 0.15s ease, color 0.15s ease',
                boxShadow: isActive ? '0 1px 2px rgba(0, 0, 0, 0.18)' : 'none',
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {resolved.mode === 'existing' ? (
        /* Existing Synced Profile Mode — Clean reuse without duplicate sync controls */
        <div className="ea-sync-profile-row" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Select
              width="100%"
              options={existingOptions}
              value={existingProfileKey || '__default__'}
              onChange={(val) => {
                if (val === '__default__') {
                  onSelectExistingProfile('__default__', defaultProfileName || defaultProfileKey);
                  return;
                }
                const matched = profilesList.find((p) => p.profile_key === val);
                const syncedMatch = syncedProfiles.find((s) => s.profile_key === val);
                onSelectExistingProfile(
                  val,
                  matched?.display_name || syncedMatch?.profile_name || val
                );
              }}
              height="38px"
            />
          </div>

          {onOpenProfile && (
            <button
              type="button"
              className="ea-desktop-only"
              title="Open selected synced profile"
              onClick={() => onOpenProfile(resolved.profileKey, resolved.profileName)}
              style={{
                height: '38px',
                padding: '0 0.75rem',
                borderRadius: '8px',
                border: isDark ? '1px solid rgba(56, 189, 248, 0.35)' : '1px solid #93C5FD',
                backgroundColor: isDark ? 'rgba(56, 189, 248, 0.14)' : '#EFF6FF',
                color: isDark ? '#7DD3FC' : '#1D4ED8',
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                flexShrink: 0,
              }}
            >
              <FiExternalLink size={12} />
              <span>{openButtonLabel}</span>
            </button>
          )}
        </div>
      ) : (
        /* Current Process Override Mode — Per-node profile + dedicated Sync/Open */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Select
                width="100%"
                options={currentOptions}
                value={resolved.profileKey}
                onChange={(val) => {
                  const matched = profilesList.find((p) => p.profile_key === val);
                  const syncedMatch = syncedProfiles.find((s) => s.profile_key === val);
                  onSelectCurrentProfile(
                    val,
                    matched?.display_name || syncedMatch?.profile_name || val
                  );
                }}
                height="38px"
              />
            </div>

            <button
              type="button"
              className="ea-sync-profile-refresh-btn"
              disabled={isRefreshing}
              onClick={onRefreshProfiles}
              title="Refresh profile list"
              style={{
                height: '38px',
                padding: '0 0.65rem',
                borderRadius: '8px',
                border: `1px solid ${cardBorder}`,
                backgroundColor: isDark ? '#25282D' : '#FFFFFF',
                color: isDark ? '#E2E8F0' : '#0F172A',
                fontSize: '0.72rem',
                fontWeight: 600,
                cursor: isRefreshing ? 'wait' : 'pointer',
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                flexShrink: 0,
              }}
            >
              <FiRefreshCw size={12} className={isRefreshing ? 'animate-spin' : ''} />
            </button>
          </div>

          <div className="ea-desktop-only" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            {onSyncCurrentProfile && (
              <button
                type="button"
                disabled={isSyncing}
                onClick={onSyncCurrentProfile}
                style={{
                  flex: 1,
                  height: '36px',
                  padding: '0 0.75rem',
                  borderRadius: '8px',
                  border: `1px solid ${cardBorder}`,
                  backgroundColor: isDark ? '#25282D' : '#FFFFFF',
                  color: isDark ? '#E2E8F0' : '#0F172A',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: isSyncing ? 'wait' : 'pointer',
                  whiteSpace: 'nowrap',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <FiRefreshCw size={12} className={isSyncing ? 'animate-spin' : ''} />
                <span>{isSyncing ? 'Syncing...' : syncButtonLabel}</span>
              </button>
            )}

            {onOpenProfile && (
              <button
                type="button"
                title="Open selected profile in browser"
                onClick={() => onOpenProfile(resolved.profileKey, resolved.profileName)}
                style={{
                  flex: 1,
                  height: '36px',
                  padding: '0 0.75rem',
                  borderRadius: '8px',
                  border: isDark ? '1px solid rgba(56, 189, 248, 0.35)' : '1px solid #93C5FD',
                  backgroundColor: isDark ? 'rgba(56, 189, 248, 0.14)' : '#EFF6FF',
                  color: isDark ? '#7DD3FC' : '#1D4ED8',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <FiExternalLink size={12} />
                <span>{openButtonLabel}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {syncFeedback && (
        <div
          style={{
            fontSize: '0.72rem',
            fontWeight: 600,
            color: syncFeedback.ok ? '#10B981' : '#F87171',
            paddingTop: '2px',
          }}
        >
          {syncFeedback.msg}
        </div>
      )}
    </div>
  );
};
