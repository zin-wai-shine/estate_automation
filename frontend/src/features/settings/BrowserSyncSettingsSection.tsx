import React, { useEffect, useState } from 'react';
import {
  FiCheck,
  FiExternalLink,
  FiGlobe,
  FiPlus,
  FiRefreshCw,
  FiStar,
  FiX,
} from 'react-icons/fi';
import { useTheme } from '../../context/ThemeContext';
import {
  registerBrowserProfile,
  syncBrowserProfiles,
} from '../browser-processing/browserAutomationService';
import type { BrowserProfile } from '../browser-processing/types';
import {
  fetchGlobalBrowserSyncConfig,
  openProfileUnified,
  saveGlobalDefaultBrowserProfile,
  syncProfileSessionUnified,
  type GlobalBrowserSyncConfig,
  type SyncedSocialProfileSummary,
} from '../../services/browserSyncService';

interface BrowserSyncSettingsSectionProps {
  onStatusBanner?: (msg: string, type: 'success' | 'warning' | 'info') => void;
}

export const BrowserSyncSettingsSection: React.FC<BrowserSyncSettingsSectionProps> = ({
  onStatusBanner,
}) => {
  const { actualTheme } = useTheme();
  const isDark = actualTheme === 'dark';

  const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
  const [syncConfig, setSyncConfig] = useState<GlobalBrowserSyncConfig>({
    defaultProfileKey: '',
    defaultProfileName: '',
    activeFbProfileKey: '',
    syncedProfiles: [],
  });
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'synced'>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newProfileKey, setNewProfileKey] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [feedbackByKey, setFeedbackByKey] = useState<Record<string, { ok: boolean; msg: string }>>({});

  const loadState = async () => {
    setLoading(true);
    try {
      const { config, profiles: list } = await fetchGlobalBrowserSyncConfig();
      setSyncConfig(config);
      setProfiles(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadState();
  }, []);

  const handleScanChrome = async () => {
    setScanning(true);
    try {
      const res = await syncBrowserProfiles();
      if (res.profiles.length > 0) {
        setProfiles(res.profiles);
      } else {
        await loadState();
      }
      onStatusBanner?.(
        res.addedCount > 0
          ? `Discovered ${res.addedCount} Chrome profile(s).`
          : `Refreshed ${res.profiles.length} Chrome profiles.`,
        'success'
      );
    } catch {
      onStatusBanner?.('Could not scan Mac Chrome profiles.', 'warning');
    } finally {
      setScanning(false);
    }
  };

  const handleAddManualProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = newProfileKey.trim();
    const name = newDisplayName.trim() || key;
    if (!key) return;
    setBusyKey('__add__');
    try {
      const created = await registerBrowserProfile(key, name, newEmail.trim());
      if (created) {
        setNewDisplayName('');
        setNewProfileKey('');
        setNewEmail('');
        setShowAddForm(false);
        await loadState();
        onStatusBanner?.(`Added "${name}" (${key}).`, 'success');
      } else {
        onStatusBanner?.('Failed to add profile.', 'warning');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleSetDefault = async (profileKey: string, profileName: string) => {
    setBusyKey(`default:${profileKey}`);
    try {
      const res = await saveGlobalDefaultBrowserProfile(profileKey, profileName);
      setSyncConfig(res.config);
      onStatusBanner?.(
        res.ok
          ? `Default profile set to ${profileName}.`
          : res.message || 'Could not update default profile.',
        res.ok ? 'success' : 'warning'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleSyncProfile = async (profile: {
    profileKey: string;
    profileName: string;
    email?: string;
  }) => {
    setBusyKey(`sync:${profile.profileKey}`);
    setFeedbackByKey((prev) => ({
      ...prev,
      [profile.profileKey]: { ok: true, msg: 'Syncing session...' },
    }));
    try {
      const res = await syncProfileSessionUnified({
        profileKey: profile.profileKey,
        profileName: profile.profileName,
        email: profile.email,
      });
      setFeedbackByKey((prev) => ({
        ...prev,
        [profile.profileKey]: { ok: res.ok, msg: res.msg },
      }));
      if (res.ok) {
        await loadState();
        onStatusBanner?.(res.msg, 'success');
      } else {
        onStatusBanner?.(res.msg, 'warning');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpenProfile = async (profileId: number | undefined, profileKey: string) => {
    setBusyKey(`open:${profileKey}`);
    try {
      const res = await openProfileUnified({
        profileId,
        profileKey,
        targetUrl: 'https://www.facebook.com/',
      });
      setFeedbackByKey((prev) => ({
        ...prev,
        [profileKey]: { ok: res.ok, msg: res.msg },
      }));
    } finally {
      setBusyKey(null);
    }
  };

  // Merge registered Chrome profiles with any server-synced sessions
  const mergedRows: Array<{
    id?: number;
    profileKey: string;
    displayName: string;
    email: string;
    syncedMeta?: SyncedSocialProfileSummary;
  }> = [];
  const seenKeys = new Set<string>();

  for (const p of profiles) {
    if (!p?.profile_key || seenKeys.has(p.profile_key)) continue;
    seenKeys.add(p.profile_key);
    const syncedMeta = syncConfig.syncedProfiles.find((s) => s.profile_key === p.profile_key);
    mergedRows.push({
      id: p.id,
      profileKey: p.profile_key,
      displayName: p.display_name || p.profile_key,
      email: p.email || '',
      syncedMeta,
    });
  }

  for (const s of syncConfig.syncedProfiles) {
    if (!s?.profile_key || seenKeys.has(s.profile_key)) continue;
    seenKeys.add(s.profile_key);
    mergedRows.push({
      profileKey: s.profile_key,
      displayName: s.profile_name || s.profile_key,
      email: '',
      syncedMeta: s,
    });
  }

  mergedRows.sort((a, b) => {
    const aDef = a.profileKey === syncConfig.defaultProfileKey ? 1 : 0;
    const bDef = b.profileKey === syncConfig.defaultProfileKey ? 1 : 0;
    if (aDef !== bDef) return bDef - aDef;
    const aSync = a.syncedMeta ? 1 : 0;
    const bSync = b.syncedMeta ? 1 : 0;
    if (aSync !== bSync) return bSync - aSync;
    return a.displayName.localeCompare(b.displayName);
  });

  const defaultRow = mergedRows.find((r) => r.profileKey === syncConfig.defaultProfileKey);
  const syncedCount = mergedRows.filter((r) => Boolean(r.syncedMeta)).length;
  const visibleRows =
    filterMode === 'synced' ? mergedRows.filter((r) => Boolean(r.syncedMeta)) : mergedRows;

  const groupBg = isDark ? '#1C1C1E' : '#FFFFFF';
  const hairline = isDark ? 'rgba(84, 84, 88, 0.45)' : 'rgba(60, 60, 67, 0.14)';
  const subtlePillBg = isDark ? 'rgba(118, 118, 128, 0.24)' : 'rgba(118, 118, 128, 0.12)';
  const appleBlue = isDark ? '#0A84FF' : '#007AFF';
  const appleGreen = isDark ? '#30D158' : '#248A3D';

  const defaultSubText = defaultRow?.syncedMeta?.c_user
    ? `${defaultRow.profileKey} · FB #${defaultRow.syncedMeta.c_user}`
    : defaultRow?.email || syncConfig.defaultProfileKey || 'Tap Set Default on any profile';

  const isInitialLoading = loading && mergedRows.length === 0;

  if (!loading && syncConfig.browserSyncDisabled) {
    return (
      <div className="ea-bsync-root">
        <div className="ea-bsync-section">
          <div className="ea-bsync-section-label">Browser Sync</div>
          <div
            className="ea-bsync-group-card"
            style={{
              backgroundColor: groupBg,
              border: isDark ? '0.5px solid rgba(255, 255, 255, 0.08)' : '0.5px solid rgba(60, 60, 67, 0.12)',
            }}
          >
            <div className="ea-bsync-default-row">
              <div
                className="ea-bsync-avatar is-primary"
                style={{
                  backgroundColor: isDark ? 'rgba(118, 118, 128, 0.24)' : 'rgba(118, 118, 128, 0.12)',
                  color: isDark ? 'rgba(235, 235, 245, 0.8)' : '#3C3C43',
                }}
              >
                <FiGlobe size={18} />
              </div>
              <div className="ea-bsync-row-main">
                <div className="ea-bsync-row-title-line">
                  <strong>Disabled on Cloud VPS</strong>
                  <span
                    className="ea-bsync-tag"
                    style={{
                      backgroundColor: subtlePillBg,
                      color: isDark ? 'rgba(235, 235, 245, 0.78)' : '#3C3C43',
                    }}
                  >
                    Removed
                  </span>
                </div>
                <div className="ea-bsync-row-sub" style={{ whiteSpace: 'normal', lineHeight: 1.45, marginTop: '2px' }}>
                  Browser sync and remote browser workers are removed on this cloud VPS to keep your Facebook account safe. Your local Mac browser profiles and sessions remain untouched.
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ea-bsync-root">
      {/* Section 1: Default Profile + Quick Actions */}
      <div className="ea-bsync-section">
        <div className="ea-bsync-section-label">Default Profile</div>
        <div
          className="ea-bsync-group-card"
          style={{
            backgroundColor: groupBg,
            border: isDark ? '0.5px solid rgba(255, 255, 255, 0.08)' : '0.5px solid rgba(60, 60, 67, 0.12)',
          }}
        >
          {isInitialLoading ? (
            <div className="ea-bsync-skel-wrap" aria-busy="true" aria-label="Loading default profile">
              <div className="ea-bsync-default-row">
                <span className="ea-skeleton ea-bsync-skel-avatar" />
                <div className="ea-bsync-row-main" style={{ gap: '6px' }}>
                  <div className="ea-bsync-row-title-line">
                    <span className="ea-skeleton" style={{ width: '96px', height: '14px', borderRadius: '9999px' }} />
                    <span className="ea-skeleton-muted" style={{ width: '54px', height: '16px', borderRadius: '9999px' }} />
                    <span className="ea-skeleton-muted" style={{ width: '50px', height: '16px', borderRadius: '9999px' }} />
                  </div>
                  <span className="ea-skeleton-muted" style={{ width: '168px', height: '12px', borderRadius: '9999px' }} />
                </div>
              </div>
              <div className="ea-bsync-actions-strip" style={{ borderTop: `0.5px solid ${hairline}` }}>
                <span className="ea-skeleton ea-bsync-skel-pill" style={{ width: '122px' }} />
                <span className="ea-skeleton ea-bsync-skel-pill" style={{ width: '112px' }} />
                <span className="ea-skeleton-muted ea-bsync-skel-circle" />
              </div>
            </div>
          ) : (
            <>
              <div className="ea-bsync-default-row">
                <div
                  className="ea-bsync-avatar is-primary"
                  style={{
                    backgroundColor: isDark ? 'rgba(10, 132, 255, 0.18)' : 'rgba(0, 122, 255, 0.12)',
                    color: appleBlue,
                  }}
                >
                  <FiGlobe size={18} />
                </div>

                <div className="ea-bsync-row-main">
                  <div className="ea-bsync-row-title-line">
                    <strong>
                      {defaultRow?.displayName || syncConfig.defaultProfileName || syncConfig.defaultProfileKey || 'Not Set'}
                    </strong>
                    {syncConfig.defaultProfileKey && (
                      <span
                        className="ea-bsync-tag"
                        style={{
                          backgroundColor: subtlePillBg,
                          color: isDark ? 'rgba(235, 235, 245, 0.78)' : '#3C3C43',
                        }}
                      >
                        {syncConfig.defaultProfileKey}
                      </span>
                    )}
                    {defaultRow?.syncedMeta && (
                      <span
                        className="ea-bsync-tag is-green"
                        style={{
                          backgroundColor: isDark ? 'rgba(48, 209, 88, 0.16)' : 'rgba(52, 199, 89, 0.14)',
                          color: appleGreen,
                        }}
                      >
                        Synced
                      </span>
                    )}
                  </div>
                  <div className="ea-bsync-row-sub">{defaultSubText}</div>
                </div>
              </div>

              <div
                className="ea-bsync-actions-strip"
                style={{ borderTop: `0.5px solid ${hairline}` }}
              >
                <button
                  type="button"
                  className="ea-bsync-pill-btn"
                  onClick={handleScanChrome}
                  disabled={scanning}
                  style={{
                    backgroundColor: subtlePillBg,
                    color: isDark ? '#F5F5F7' : '#1C1C1E',
                  }}
                >
                  <FiRefreshCw size={13} className={scanning ? 'animate-spin' : ''} />
                  <span>{scanning ? 'Scanning...' : 'Scan Chrome'}</span>
                </button>

                <button
                  type="button"
                  className="ea-bsync-pill-btn"
                  onClick={() => setShowAddForm((v) => !v)}
                  style={{
                    backgroundColor: showAddForm
                      ? isDark
                        ? 'rgba(10, 132, 255, 0.2)'
                        : 'rgba(0, 122, 255, 0.14)'
                      : subtlePillBg,
                    color: showAddForm ? appleBlue : isDark ? '#F5F5F7' : '#1C1C1E',
                  }}
                >
                  {showAddForm ? <FiX size={13} /> : <FiPlus size={13} />}
                  <span>{showAddForm ? 'Close' : 'Add Profile'}</span>
                </button>

                <button
                  type="button"
                  className="ea-bsync-icon-btn"
                  onClick={loadState}
                  disabled={loading}
                  title="Refresh profiles"
                  aria-label="Refresh profiles"
                  style={{
                    backgroundColor: subtlePillBg,
                    color: isDark ? 'rgba(235, 235, 245, 0.78)' : '#3C3C43',
                  }}
                >
                  <FiRefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                </button>
              </div>
            </>
          )}

          {showAddForm && (
            <form
              onSubmit={handleAddManualProfile}
              className="ea-bsync-add-form"
              style={{ borderTop: `0.5px solid ${hairline}` }}
            >
              <div className="ea-bsync-add-fields">
                <input
                  type="text"
                  required
                  placeholder="Display Name (e.g. Work)"
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  className="ea-bsync-input"
                  style={{
                    backgroundColor: isDark ? '#2C2C2E' : '#F2F2F7',
                    color: isDark ? '#F5F5F7' : '#1C1C1E',
                  }}
                />
                <input
                  type="text"
                  required
                  placeholder="Profile Key (e.g. Profile 8)"
                  value={newProfileKey}
                  onChange={(e) => setNewProfileKey(e.target.value)}
                  className="ea-bsync-input"
                  style={{
                    backgroundColor: isDark ? '#2C2C2E' : '#F2F2F7',
                    color: isDark ? '#F5F5F7' : '#1C1C1E',
                  }}
                />
                <input
                  type="text"
                  placeholder="Email (Optional)"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="ea-bsync-input"
                  style={{
                    backgroundColor: isDark ? '#2C2C2E' : '#F2F2F7',
                    color: isDark ? '#F5F5F7' : '#1C1C1E',
                  }}
                />
              </div>
              <button
                type="submit"
                className="ea-bsync-pill-btn is-primary"
                disabled={busyKey === '__add__'}
                style={{
                  backgroundColor: appleBlue,
                  color: '#FFFFFF',
                  alignSelf: 'flex-end',
                }}
              >
                {busyKey === '__add__' ? 'Saving...' : 'Save Profile'}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Section 2: Profiles List */}
      <div className="ea-bsync-section">
        <div className="ea-bsync-section-head">
          <div className="ea-bsync-section-label">
            {isInitialLoading ? 'Profiles' : `Profiles · ${visibleRows.length}`}
          </div>
          {syncedCount > 0 && (
            <div
              className="ea-bsync-filter-seg"
              style={{
                backgroundColor: isDark ? 'rgba(118, 118, 128, 0.24)' : 'rgba(118, 118, 128, 0.14)',
              }}
            >
              {(
                [
                  { id: 'all', label: `All (${mergedRows.length})` },
                  { id: 'synced', label: `Synced (${syncedCount})` },
                ] as const
              ).map((tab) => {
                const active = filterMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    className={active ? 'is-active' : ''}
                    onClick={() => setFilterMode(tab.id)}
                    style={{
                      backgroundColor: active
                        ? isDark
                          ? '#3A3A3C'
                          : '#FFFFFF'
                        : 'transparent',
                      color: active
                        ? isDark
                          ? '#FFFFFF'
                          : '#1C1C1E'
                        : isDark
                          ? 'rgba(235, 235, 245, 0.65)'
                          : 'rgba(60, 60, 67, 0.72)',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div
          className="ea-bsync-group-card"
          style={{
            backgroundColor: groupBg,
            border: isDark ? '0.5px solid rgba(255, 255, 255, 0.08)' : '0.5px solid rgba(60, 60, 67, 0.12)',
          }}
        >
          {isInitialLoading ? (
            <div aria-busy="true" aria-label="Loading profiles">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="ea-bsync-profile-row"
                  style={{ borderTop: idx > 0 ? `0.5px solid ${hairline}` : 'none' }}
                >
                  <div className="ea-bsync-row-top">
                    <span className="ea-skeleton ea-bsync-skel-avatar" />
                    <div className="ea-bsync-row-main" style={{ gap: '6px' }}>
                      <div className="ea-bsync-row-title-line">
                        <span
                          className="ea-skeleton"
                          style={{ width: idx === 0 ? '72px' : idx === 1 ? '88px' : '104px', height: '14px', borderRadius: '9999px' }}
                        />
                        {idx < 2 && (
                          <span
                            className="ea-skeleton-muted"
                            style={{ width: '50px', height: '16px', borderRadius: '9999px' }}
                          />
                        )}
                      </div>
                      <span
                        className="ea-skeleton-muted"
                        style={{ width: idx % 2 === 0 ? '176px' : '152px', height: '12px', borderRadius: '9999px' }}
                      />
                    </div>
                    <div className="ea-bsync-row-actions">
                      <span className="ea-skeleton-muted ea-bsync-skel-pill" style={{ width: '92px' }} />
                      <span className="ea-skeleton ea-bsync-skel-pill" style={{ width: '82px' }} />
                      <span className="ea-skeleton-muted ea-bsync-skel-circle" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="ea-bsync-empty">No profiles found. Tap Scan Chrome above.</div>
          ) : (
            visibleRows.map((row, idx) => {
              const isDefault = row.profileKey === syncConfig.defaultProfileKey;
              const isSynced = Boolean(row.syncedMeta);
              const fbState = feedbackByKey[row.profileKey];
              const isSyncingThis = busyKey === `sync:${row.profileKey}`;
              const isSettingDefault = busyKey === `default:${row.profileKey}`;
              const isOpening = busyKey === `open:${row.profileKey}`;
              const initials = row.displayName.trim().slice(0, 1).toUpperCase() || 'P';

              const subParts: string[] = [];
              if (row.profileKey.toLowerCase() !== row.displayName.toLowerCase()) {
                subParts.push(row.profileKey);
              }
              if (row.syncedMeta?.c_user) {
                subParts.push(`FB #${row.syncedMeta.c_user}`);
              } else if (row.email) {
                subParts.push(row.email);
              }

              return (
                <div
                  key={row.profileKey}
                  className="ea-bsync-profile-row"
                  style={{
                    borderTop: idx > 0 ? `0.5px solid ${hairline}` : 'none',
                  }}
                >
                  <div className="ea-bsync-row-top">
                    <div
                      className="ea-bsync-avatar"
                      style={{
                        backgroundColor: isDefault
                          ? isDark
                            ? 'rgba(10, 132, 255, 0.18)'
                            : 'rgba(0, 122, 255, 0.12)'
                          : subtlePillBg,
                        color: isDefault ? appleBlue : isDark ? '#F5F5F7' : '#1C1C1E',
                      }}
                    >
                      <span>{initials}</span>
                      {isSynced && (
                        <span
                          className="ea-bsync-online-dot"
                          style={{
                            backgroundColor: appleGreen,
                            borderColor: groupBg,
                          }}
                        />
                      )}
                    </div>

                    <div className="ea-bsync-row-main">
                      <div className="ea-bsync-row-title-line">
                        <strong>{row.displayName}</strong>
                        {isDefault && (
                          <span
                            className="ea-bsync-tag is-blue"
                            style={{
                              backgroundColor: isDark ? 'rgba(10, 132, 255, 0.18)' : 'rgba(0, 122, 255, 0.12)',
                              color: appleBlue,
                            }}
                          >
                            Default
                          </span>
                        )}
                        {isSynced && (
                          <span
                            className="ea-bsync-tag is-green"
                            style={{
                              backgroundColor: isDark ? 'rgba(48, 209, 88, 0.16)' : 'rgba(52, 199, 89, 0.14)',
                              color: appleGreen,
                            }}
                          >
                            Synced
                          </span>
                        )}
                      </div>
                      <div className="ea-bsync-row-sub">
                        {subParts.join(' · ') || row.profileKey}
                      </div>
                    </div>

                    <div className="ea-bsync-row-actions">
                      <button
                        type="button"
                        className="ea-bsync-pill-btn is-compact"
                        disabled={isDefault || isSettingDefault}
                        onClick={() => handleSetDefault(row.profileKey, row.displayName)}
                        title={isDefault ? 'Default profile' : 'Set as default profile'}
                        style={{
                          backgroundColor: isDefault
                            ? isDark
                              ? 'rgba(10, 132, 255, 0.16)'
                              : 'rgba(0, 122, 255, 0.1)'
                            : subtlePillBg,
                          color: isDefault ? appleBlue : isDark ? 'rgba(235, 235, 245, 0.85)' : '#1C1C1E',
                        }}
                      >
                        {isDefault ? <FiCheck size={12} /> : <FiStar size={12} />}
                        <span>{isDefault ? 'Default' : isSettingDefault ? 'Saving...' : 'Set Default'}</span>
                      </button>

                      <button
                        type="button"
                        className="ea-bsync-pill-btn is-compact is-primary"
                        disabled={isSyncingThis}
                        onClick={() =>
                          handleSyncProfile({
                            profileKey: row.profileKey,
                            profileName: row.displayName,
                            email: row.email,
                          })
                        }
                        style={{
                          backgroundColor: appleBlue,
                          color: '#FFFFFF',
                        }}
                      >
                        <FiRefreshCw size={12} className={isSyncingThis ? 'animate-spin' : ''} />
                        <span>{isSyncingThis ? 'Syncing...' : isSynced ? 'Re-Sync' : 'Sync'}</span>
                      </button>

                      <button
                        type="button"
                        className="ea-bsync-icon-btn"
                        disabled={isOpening}
                        onClick={() => handleOpenProfile(row.id, row.profileKey)}
                        title="Open profile"
                        aria-label={`Open ${row.displayName}`}
                        style={{
                          backgroundColor: subtlePillBg,
                          color: isDark ? 'rgba(235, 235, 245, 0.82)' : '#3C3C43',
                        }}
                      >
                        <FiExternalLink size={13} />
                      </button>
                    </div>
                  </div>

                  {fbState && (
                    <div
                      className="ea-bsync-feedback"
                      style={{ color: fbState.ok ? appleGreen : '#FF9F0A' }}
                    >
                      {fbState.msg}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
