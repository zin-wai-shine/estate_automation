import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiUrl } from '../../services/apiClient';
import {
  fetchGlobalBrowserSyncConfig,
  getAllInAppFacebookStatuses,
  getInAppFacebookStatus,
  logoutInAppFacebook,
  openInAppFacebookLogin,
  saveGlobalDefaultBrowserProfile,
} from '../../services/browserSyncService';
import { registerBrowserProfile } from '../browser-processing/browserAutomationService';
import { useTheme } from '../../context/ThemeContext';
import type { ThemeMode, AccentColor } from '../../context/ThemeContext';
import { ConfirmActionModal } from '../../components/ui/ConfirmSafetyCheckbox';
import { BrowserPreviewModal } from '../../components/ui/BrowserPreviewModal';
import { InAppFacebookLoginModal, type InAppFbOverlayResult } from '../auth/InAppFacebookLoginModal';
import { AIModelsSettingsSection } from './AIModelsSettingsSection';
import { BrowserSyncSettingsSection } from './BrowserSyncSettingsSection';
import { CanvasShortcutsManager } from '../workflow/CanvasShortcutsManager';
import { FaKeyboard } from 'react-icons/fa';
import {
  FiLogOut,
  FiRefreshCw,
  FiGlobe,
  FiFacebook,
  FiCheck,
  FiAlertTriangle,
  FiLink,
  FiCpu,
  FiSliders,
  FiTrash2,
  FiUser,
  FiChevronRight,
  FiPlus,
  FiStar,
} from 'react-icons/fi';

interface SettingsViewProps {
  onNavigateToFacebookLogin?: () => void;
  initialSection?: SettingsSection;
}

type SettingsSection = 'facebook' | 'browser_sync' | 'strategy' | 'shortcuts' | 'profile' | 'system' | 'ai_models';

export const SettingsView: React.FC<SettingsViewProps> = ({
  onNavigateToFacebookLogin = () => {},
  initialSection,
}) => {
  const { user, logout } = useAuth();
  const { theme, setTheme, actualTheme, accentColor, setAccentColor } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const validTabs: SettingsSection[] = ['facebook', 'browser_sync', 'strategy', 'shortcuts', 'profile', 'system', 'ai_models'];
  const [activeSection, setActiveSection] = useState<SettingsSection>(() => {
    if (initialSection) return initialSection;
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab') as SettingsSection;
    if (tab && validTabs.includes(tab)) {
      return tab;
    }
    return 'facebook';
  });
  const [mobileShowMenu, setMobileShowMenu] = useState<boolean>(() => {
    if (initialSection) return false;
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab') as SettingsSection;
    return !(tab && validTabs.includes(tab) && tab !== 'shortcuts');
  });

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
      setMobileShowMenu(false);
      return;
    }
    const params = new URLSearchParams(location.search);
    const tab = params.get('tab') as SettingsSection;
    if (tab && validTabs.includes(tab)) {
      if (isMobile && tab === 'shortcuts') {
        setActiveSection('facebook');
        setMobileShowMenu(true);
      } else {
        setActiveSection(tab);
        setMobileShowMenu(false);
      }
    } else {
      setMobileShowMenu(true);
    }
  }, [location.pathname, location.search, initialSection, isMobile]);
  const [importStrategy, setImportStrategy] = useState('AUTO_WITH_MANUAL_FALLBACK');
  const [isBrowserModalOpen, setIsBrowserModalOpen] = useState(false);
  const [isFbConnected, setIsFbConnected] = useState<boolean>(false);
  const [isBrowserSyncDisabled, setIsBrowserSyncDisabled] = useState<boolean>(false);
  const [fbSessionLabel, setFbSessionLabel] = useState<string>('');
  const [isFbStatusLoading, setIsFbStatusLoading] = useState<boolean>(true);
  const [fbAccountRows, setFbAccountRows] = useState<
    Array<{
      profileKey: string;
      profileName: string;
      email?: string;
      connected: boolean;
      cUser: string;
      isDefault: boolean;
    }>
  >([]);
  const [busyFbKey, setBusyFbKey] = useState<string | null>(null);
  const [disconnectTargetKey, setDisconnectTargetKey] = useState<string | null>(null);
  const [showAddFbAccount, setShowAddFbAccount] = useState<boolean>(false);
  const [newFbAccountName, setNewFbAccountName] = useState<string>('');
  const [isSavingNewFb, setIsSavingNewFb] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [statusType, setStatusType] = useState<'success' | 'warning' | 'info'>('info');
  const [isLoading, setIsLoading] = useState(false);

  // Confirmation modal states
  const [showDisconnectConfirm, setShowDisconnectConfirm] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [fbOverlayTarget, setFbOverlayTarget] = useState<{ profileKey: string; profileName: string } | null>(null);

  useEffect(() => {
    if (activeSection !== 'facebook' && fbOverlayTarget) {
      setFbOverlayTarget(null);
      setBusyFbKey(null);
    }
  }, [activeSection, fbOverlayTarget]);

  const refreshAllFbAccounts = async (activeCheck?: () => boolean) => {
    try {
      const [res, syncBundle] = await Promise.all([
        fetch(apiUrl('/api/social/facebook/browser/status')),
        fetchGlobalBrowserSyncConfig().catch(() => null),
      ]);
      const data = await res.json().catch(() => ({}));
      if (activeCheck && !activeCheck()) return;
      const syncDisabled = Boolean(data.browser_sync_disabled || syncBundle?.config?.browserSyncDisabled);
      setIsBrowserSyncDisabled(syncDisabled);
      if (syncDisabled) {
        setIsFbConnected(false);
        setFbSessionLabel('');
        setFbAccountRows([]);
        return;
      }

      const profiles = syncBundle?.profiles || [];
      const defaultKey = syncBundle?.config?.defaultProfileKey || profiles[0]?.profile_key || 'Default';
      const keys = Array.from(
        new Set([defaultKey, ...profiles.map((p) => p.profile_key)].filter(Boolean))
      );
      const nativeMap = await getAllInAppFacebookStatuses(keys);
      if (activeCheck && !activeCheck()) return;

      if (nativeMap) {
        const rows = keys.map((pk) => {
          const matched = profiles.find((p) => p.profile_key === pk);
          const st = nativeMap[pk];
          return {
            profileKey: pk,
            profileName: matched?.display_name || pk,
            email: matched?.email || '',
            connected: Boolean(st?.connected),
            cUser: String(st?.cUser || ''),
            isDefault: pk.toLowerCase() === defaultKey.toLowerCase(),
          };
        });
        setFbAccountRows(rows);
        const connectedRows = rows.filter((r) => r.connected);
        setIsFbConnected(connectedRows.length > 0);
        if (connectedRows.length === 1) {
          setFbSessionLabel(`${connectedRows[0].profileName} · FB #${connectedRows[0].cUser}`);
        } else if (connectedRows.length > 1) {
          setFbSessionLabel(`${connectedRows.length} Accounts Connected`);
        } else {
          setFbSessionLabel('');
        }
      } else {
        const nativeStatus = await getInAppFacebookStatus();
        if (nativeStatus?.ok) {
          setIsFbConnected(Boolean(nativeStatus.connected));
          setFbSessionLabel(nativeStatus.connected ? `In-App Session · FB #${nativeStatus.cUser}` : '');
        } else {
          if (data.is_connected !== undefined) {
            setIsFbConnected(Boolean(data.is_connected));
          }
          const label =
            data.session?.account_display_name ||
            (data.c_user ? `Facebook #${data.c_user}` : '');
          if (label) {
            setFbSessionLabel(label);
          }
        }
      }
    } catch {
      // Fallback
    } finally {
      if (!activeCheck || activeCheck()) {
        setIsFbStatusLoading(false);
      }
    }
  };

  useEffect(() => {
    let active = true;
    void refreshAllFbAccounts(() => active);
    return () => {
      active = false;
    };
  }, []);

  const importStrategies: { value: string; label: string; sub: string }[] = [
    { value: 'AUTO_WITH_MANUAL_FALLBACK', label: 'Auto Import', sub: 'Meta API first, then Browser Worker fallback' },
    { value: 'OFFICIAL_API_FIRST', label: 'Meta Graph API', sub: 'Official endpoints for connected Meta pages' },
    { value: 'BROWSER_WHEN_AVAILABLE', label: 'Browser Worker', sub: 'Use synced Playwright browser session' },
    { value: 'MANUAL_ONLY', label: 'Manual Entry', sub: 'Direct manual upload only' },
  ];

  const handleFacebookLogin = () => {
    setStatusMessage('Opening Chrome Profile Sync setup...');
    if (onNavigateToFacebookLogin) {
      onNavigateToFacebookLogin();
    }
  };

  const handleSwitchAccount = () => {
    setStatusMessage('Select a Chrome profile to sync a different Facebook account...');
    if (onNavigateToFacebookLogin) {
      onNavigateToFacebookLogin();
    }
  };

  const handleTestConnection = async () => {
    setIsLoading(true);
    setStatusMessage('Checking native In-App Facebook session...');
    try {
      const nativeStatus = await getInAppFacebookStatus();
      if (nativeStatus?.ok) {
        setIsFbConnected(Boolean(nativeStatus.connected));
        setIsLoading(false);
        if (nativeStatus.connected) {
          setFbSessionLabel(`In-App Session · FB #${nativeStatus.cUser}`);
          setStatusMessage(`Connection Healthy! Native In-App Facebook session active (FB #${nativeStatus.cUser}).`);
          setStatusType('success');
        } else {
          setFbSessionLabel('');
          setStatusMessage('No native In-App Facebook login yet. Click "Sign In In-App" to connect safely.');
          setStatusType('warning');
        }
        return;
      }
      const res = await fetch(apiUrl('/api/social/facebook/browser/status'));
      const data = await res.json().catch(() => null);
      const connectedNow = Boolean(data?.is_connected ?? isFbConnected);
      setIsFbConnected(connectedNow);
      setIsLoading(false);
      if (connectedNow) {
        setStatusMessage('Facebook session is active.');
        setStatusType('success');
      } else {
        setStatusMessage('No active Facebook session. Open Bave Desktop to sign in natively.');
        setStatusType('warning');
      }
    } catch (e) {
      setIsLoading(false);
      setStatusMessage('Could not verify Facebook session.');
      setStatusType('warning');
    }
  };

  const handleConfirmDisconnect = async () => {
    const targetKey = disconnectTargetKey || undefined;
    setShowDisconnectConfirm(false);
    setDisconnectTargetKey(null);
    setIsLoading(true);
    try {
      await logoutInAppFacebook(targetKey);
      if (!targetKey) {
        await fetch(apiUrl('/api/social/facebook/browser/disconnect'), { method: 'POST' }).catch(() => {});
      }
    } catch (e) {}
    await refreshAllFbAccounts();
    setIsLoading(false);
    setStatusMessage(
      targetKey
        ? `Disconnected Facebook session for "${targetKey}".`
        : 'Facebook account session disconnected.'
    );
    setStatusType('warning');
  };

  const handleSignInAccountRow = async (profileKey: string, profileName: string) => {
    const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
    if (bridge?.isElectron && bridge?.insiteFbOverlayOpen) {
      setBusyFbKey(profileKey);
      setStatusMessage(`Opening native In-App Facebook sign-in for "${profileName}"...`);
      setStatusType('info');
      setFbOverlayTarget({ profileKey, profileName });
      return;
    }

    setBusyFbKey(profileKey);
    setStatusMessage(`Opening native In-App Facebook sign-in for "${profileName}"...`);
    setStatusType('info');
    try {
      const res = await openInAppFacebookLogin(profileKey, profileName);
      if (res?.connected) {
        await refreshAllFbAccounts();
        setStatusMessage(`Connected "${profileName}" natively inside Bave (FB #${res.cUser}).`);
        setStatusType('success');
      } else if (!(res as any)?.closed) {
        setStatusMessage(res?.error || `Could not sign in "${profileName}" in-app.`);
        setStatusType('warning');
      } else {
        setStatusMessage('');
      }
    } finally {
      setBusyFbKey(null);
    }
  };

  const handleFbOverlayComplete = async (res: InAppFbOverlayResult) => {
    const target = fbOverlayTarget;
    setFbOverlayTarget(null);
    setBusyFbKey(null);
    if (!target) return;
    if (res.connected) {
      await refreshAllFbAccounts();
      setStatusMessage(`Connected "${target.profileName}" natively inside Bave (FB #${res.cUser}).`);
      setStatusType('success');
    } else if (res.error) {
      setStatusMessage(res.error);
      setStatusType('warning');
    } else {
      await refreshAllFbAccounts();
      setStatusMessage('');
    }
  };

  const handleSetDefaultFbAccount = async (profileKey: string, profileName: string) => {
    setBusyFbKey(profileKey);
    try {
      await saveGlobalDefaultBrowserProfile(profileKey, profileName);
      await refreshAllFbAccounts();
      setStatusMessage(`"${profileName}" set as default Facebook account.`);
      setStatusType('success');
    } finally {
      setBusyFbKey(null);
    }
  };

  const handleCreateFbAccountSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFbAccountName.trim();
    if (!name || isSavingNewFb) return;
    setIsSavingNewFb(true);
    try {
      const key = `fb_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || Date.now()}`;
      const created = await registerBrowserProfile(key, name);
      if (created) {
        setNewFbAccountName('');
        setShowAddFbAccount(false);
        await refreshAllFbAccounts();
        setStatusMessage(`Added Facebook slot "${name}". Click Sign In to connect this account.`);
        setStatusType('success');
      } else {
        setStatusMessage('Could not create Facebook account slot.');
        setStatusType('warning');
      }
    } finally {
      setIsSavingNewFb(false);
    }
  };

  const handleConfirmLogout = () => {
    setShowLogoutConfirm(false);
    logout();
  };

  const sections: { id: SettingsSection; label: string; icon: React.ReactNode }[] = [
    {
      id: 'facebook',
      label: 'Facebook Session',
      icon: <FiFacebook />,
    },
    {
      id: 'browser_sync',
      label: 'Browser Sync',
      icon: <FiGlobe />,
    },
    {
      id: 'strategy',
      label: 'Import Strategy',
      icon: <FiSliders />,
    },
    {
      id: 'profile',
      label: 'Admin Account',
      icon: <FiUser />,
    },
    {
      id: 'system',
      label: 'Appearance & Health',
      icon: <FiCpu />,
    },
    {
      id: 'ai_models',
      label: 'AI Models & History',
      icon: <FiCpu />,
    },
    {
      id: 'shortcuts',
      label: 'Canvas Shortcuts',
      icon: <FaKeyboard />,
    },
  ];

  const visibleSections = isMobile ? sections.filter((s) => s.id !== 'shortcuts') : sections;
  const isDark = actualTheme === 'dark';
  const activeMeta = visibleSections.find((s) => s.id === activeSection) || visibleSections[0];

  const handleOpenMobileSection = (secId: SettingsSection) => {
    setActiveSection(secId);
    setMobileShowMenu(false);
    setStatusMessage('');
    navigate(`/settings?tab=${secId}`);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const activeStrategyLabel =
    importStrategies.find((s) => s.value === importStrategy)?.label || 'Auto Import';
  const activeThemeLabel =
    theme === 'dark' ? 'Slate' : theme === 'charcoal' ? 'Charcoal' : theme === 'light' ? 'Light' : 'Auto';

  return (
    <div
      className={`ea-settings-shell${isMobile ? ' is-mobile' : ''}`}
      style={{
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        width: '100%',
        height: isMobile ? 'auto' : 'calc(100vh - 96px)',
        minHeight: isMobile ? 'calc(100vh - 88px)' : '520px',
        margin: 0,
        borderRadius: isMobile ? 0 : '18px',
        border: isMobile ? 'none' : '0.5px solid var(--border-color)',
        backgroundColor: isMobile ? 'transparent' : 'var(--bg-main)',
        overflow: isMobile ? 'visible' : 'hidden',
        boxSizing: 'border-box',
        boxShadow: isMobile ? 'none' : (isDark ? '0 14px 36px rgba(0, 0, 0, 0.36)' : 'var(--shadow-sm)'),
      }}
    >
      {/* Desktop Left Navigation Panel (macOS System Settings Grouped Sidebar) */}
      {!isMobile && (
        <aside
          className="ea-settings-aside"
          style={{
            width: '256px',
            flexShrink: 0,
            height: '100%',
            overflowY: 'auto',
            backgroundColor: 'var(--bg-secondary)',
            borderRight: '0.5px solid var(--border-color)',
            padding: '1.25rem 0.875rem 1.5rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.15rem',
            boxSizing: 'border-box',
          }}
        >
          <div style={{ padding: '0 0.5rem' }}>
            <h2
              style={{
                fontSize: '1.125rem',
                fontWeight: 700,
                color: 'var(--text-primary)',
                margin: 0,
                letterSpacing: '-0.024em',
              }}
            >
              Settings
            </h2>
          </div>

          <nav
            className="no-scrollbar ea-settings-nav"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '1.35rem',
            }}
          >
            {[
              {
                title: 'Connections',
                ids: ['facebook', 'browser_sync', 'strategy'] as SettingsSection[],
              },
              {
                title: 'Account',
                ids: ['profile'] as SettingsSection[],
              },
              {
                title: 'System & AI',
                ids: ['system', 'ai_models', 'shortcuts'] as SettingsSection[],
              },
            ].map((group) => {
              const groupItems = group.ids
                .map((id) => visibleSections.find((s) => s.id === id))
                .filter((s): s is (typeof visibleSections)[number] => Boolean(s));
              if (groupItems.length === 0) return null;

              return (
                <div
                  key={group.title}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.25rem',
                  }}
                >
                  <span
                    style={{
                      fontSize: '0.6875rem',
                      fontWeight: 600,
                      color: 'var(--text-muted)',
                      padding: '0 0.625rem 0.25rem',
                      letterSpacing: '0.015em',
                    }}
                  >
                    {group.title}
                  </span>

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.2rem',
                    }}
                  >
                    {groupItems.map((sec) => {
                      const isActive = activeSection === sec.id;
                      const activeBg = isDark ? 'var(--accent-primary)' : 'var(--accent-primary-alpha)';
                      const activeTextColor = isDark ? '#FFFFFF' : 'var(--accent-primary)';
                      const iconColor = isActive
                        ? (isDark ? '#FFFFFF' : 'var(--accent-primary)')
                        : 'var(--text-secondary)';

                      return (
                        <button
                          key={sec.id}
                          type="button"
                          data-settings-tab={sec.id}
                          className={`ea-settings-nav-btn${isActive ? ' is-active' : ''}`}
                          onClick={() => setActiveSection(sec.id)}
                          style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.625rem',
                            padding: '0.525rem 0.75rem',
                            borderRadius: '10px',
                            border: 'none',
                            backgroundColor: isActive ? activeBg : 'transparent',
                            color: isActive ? activeTextColor : 'var(--text-primary)',
                            fontSize: '0.8125rem',
                            fontWeight: 500,
                            letterSpacing: '-0.01em',
                            cursor: 'pointer',
                            transition: 'background-color 0.2s cubic-bezier(0.32, 0.72, 0, 1), color 0.18s ease',
                            textAlign: 'left',
                            boxSizing: 'border-box',
                            outline: 'none',
                          }}
                          onMouseEnter={(e) => {
                            if (!isActive) {
                              e.currentTarget.style.backgroundColor = isDark
                                ? 'rgba(255, 255, 255, 0.06)'
                                : 'rgba(0, 0, 0, 0.045)';
                            }
                          }}
                          onMouseLeave={(e) => {
                            if (!isActive) {
                              e.currentTarget.style.backgroundColor = 'transparent';
                            }
                          }}
                        >
                          <span
                            style={{
                              color: iconColor,
                              fontSize: '0.975rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                              transition: 'color 0.15s ease',
                            }}
                          >
                            {sec.icon}
                          </span>
                          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {sec.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>
        </aside>
      )}

      {/* Mobile View 1: Apple iOS Settings List Menu */}
      {isMobile && mobileShowMenu ? (
        <div className="ea-settings-content ea-mob-view-enter" style={{ padding: '0.65rem 0.85rem 2.5rem', width: '100%', boxSizing: 'border-box' }}>
          <div className="ea-set-stack">
            {/* Account Summary Row */}
            <section className="ea-set-section">
              <div className="ea-set-card">
                <button
                  type="button"
                  className="ea-mob-menu-row"
                  onClick={() => handleOpenMobileSection('profile')}
                >
                  <div className="ea-set-avatar" style={{ width: '44px', height: '44px', fontSize: '1.05rem' }}>
                    {user?.name?.[0]?.toUpperCase() || 'P'}
                  </div>
                  <div className="ea-set-row-main">
                    <span style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>
                      {user?.name || 'Platform Administrator'}
                    </span>
                    <span className="ea-set-row-sub">
                      {user?.email || 'admin@estate.com'}
                    </span>
                  </div>
                  <FiChevronRight className="ea-mob-chevron" />
                </button>
              </div>
            </section>

            {/* Connections Group */}
            <section className="ea-set-section">
              <div className="ea-set-section-head">
                <span className="ea-set-label">Connections</span>
              </div>
              <div className="ea-set-card">
                <button
                  type="button"
                  className="ea-mob-menu-row"
                  onClick={() => handleOpenMobileSection('facebook')}
                >
                  <span className="ea-mob-menu-icon is-blue">
                    <FiFacebook />
                  </span>
                  <span className="ea-mob-menu-title">Facebook Session</span>
                  <span className="ea-mob-menu-meta">
                    {isFbStatusLoading ? (
                      <span
                        className="ea-skeleton"
                        style={{ display: 'inline-block', width: '62px', height: '14px', borderRadius: '9999px', verticalAlign: 'middle' }}
                        aria-hidden="true"
                      />
                    ) : isBrowserSyncDisabled ? (
                      'Disabled'
                    ) : (
                      fbAccountRows.filter((r) => r.connected).length > 1
                        ? `${fbAccountRows.filter((r) => r.connected).length} Connected`
                        : isFbConnected
                          ? 'Connected'
                          : 'Not Signed In'
                    )}
                  </span>
                  <FiChevronRight className="ea-mob-chevron" />
                </button>

                <button
                  type="button"
                  className="ea-mob-menu-row"
                  onClick={() => handleOpenMobileSection('browser_sync')}
                >
                  <span className="ea-mob-menu-icon">
                    <FiGlobe />
                  </span>
                  <span className="ea-mob-menu-title">Browser Sync</span>
                  <FiChevronRight className="ea-mob-chevron" />
                </button>
              </div>
            </section>

            {/* Workflow & AI Group */}
            <section className="ea-set-section">
              <div className="ea-set-section-head">
                <span className="ea-set-label">Workflow &amp; AI</span>
              </div>
              <div className="ea-set-card">
                <button
                  type="button"
                  className="ea-mob-menu-row"
                  onClick={() => handleOpenMobileSection('strategy')}
                >
                  <span className="ea-mob-menu-icon">
                    <FiSliders />
                  </span>
                  <span className="ea-mob-menu-title">Import Strategy</span>
                  <span className="ea-mob-menu-meta">{activeStrategyLabel}</span>
                  <FiChevronRight className="ea-mob-chevron" />
                </button>

                <button
                  type="button"
                  className="ea-mob-menu-row"
                  onClick={() => handleOpenMobileSection('ai_models')}
                >
                  <span className="ea-mob-menu-icon">
                    <FiCpu />
                  </span>
                  <span className="ea-mob-menu-title">AI Models &amp; History</span>
                  <FiChevronRight className="ea-mob-chevron" />
                </button>
              </div>
            </section>

            {/* Preferences Group */}
            <section className="ea-set-section">
              <div className="ea-set-section-head">
                <span className="ea-set-label">Preferences</span>
              </div>
              <div className="ea-set-card">
                <button
                  type="button"
                  className="ea-mob-menu-row"
                  onClick={() => handleOpenMobileSection('system')}
                >
                  <span className="ea-mob-menu-icon">
                    <FiCpu />
                  </span>
                  <span className="ea-mob-menu-title">Appearance &amp; Health</span>
                  <span className="ea-mob-menu-meta">{activeThemeLabel}</span>
                  <FiChevronRight className="ea-mob-chevron" />
                </button>
              </div>
            </section>
          </div>
        </div>
      ) : (
      /* Right Result / Content Panel (Desktop Detail Pane + Mobile Subpage with Back Button) */
      <div
        className={`ea-settings-content${isMobile ? ' ea-mob-view-enter' : ''}`}
        style={{
          flex: 1,
          minWidth: 0,
          height: isMobile ? 'auto' : '100%',
          overflowY: isMobile ? 'visible' : (activeSection === 'shortcuts' ? 'hidden' : 'auto'),
          backgroundColor: isMobile ? 'transparent' : 'var(--bg-main)',
          padding: isMobile ? '0.65rem 0.75rem 2.25rem' : '1.375rem 1.75rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
          boxSizing: 'border-box',
        }}
      >

        {/* Active Section Header (Desktop only) */}
        {!isMobile && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingBottom: '0.75rem',
              borderBottom: '1px solid var(--border-color)',
              flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
              <span style={{ fontSize: '1.05rem', display: 'flex', alignItems: 'center', color: 'var(--accent-primary)' }}>
                {activeMeta.icon}
              </span>
              <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0, letterSpacing: '-0.015em' }}>
                {activeMeta.label}
              </h3>
            </div>
          </div>
        )}

        {/* Alert Notification Banner */}
        {statusMessage && (
          <div className="ea-set-banner">
            {statusType === 'success' && <FiCheck style={{ color: '#30D158', fontSize: '0.95rem', flexShrink: 0 }} />}
            {statusType === 'warning' && <FiAlertTriangle style={{ color: '#FF9F0A', fontSize: '0.95rem', flexShrink: 0 }} />}
            {statusType === 'info' && <FiLink style={{ color: 'var(--accent-primary)', fontSize: '0.95rem', flexShrink: 0 }} />}
            <span style={{ color: 'var(--text-secondary)' }}>{statusMessage}</span>
          </div>
        )}

        {/* Section 1: Facebook Session */}
        {activeSection === 'facebook' && (
          <div className="ea-set-stack">
            <section className="ea-set-section">
              <div className="ea-set-section-head">
                <span className="ea-set-label">Facebook Session</span>
              </div>

              {isFbStatusLoading ? (
                <div aria-busy="true" aria-label="Loading Facebook session">
                  <div className="ea-set-card">
                    <div className="ea-set-row">
                      <span
                        className="ea-skeleton"
                        style={{ width: '40px', height: '40px', borderRadius: '9999px', flexShrink: 0 }}
                      />

                      <div className="ea-set-row-main" style={{ gap: '6px' }}>
                        <div className="ea-set-row-title">
                          <span className="ea-skeleton" style={{ width: '154px', height: '15px', borderRadius: '9999px' }} />
                          <span className="ea-skeleton-muted" style={{ width: '68px', height: '18px', borderRadius: '9999px' }} />
                        </div>
                        <span className="ea-skeleton-muted" style={{ width: '132px', height: '12px', borderRadius: '9999px' }} />
                      </div>
                    </div>

                    <div className="ea-set-actions-grid ea-set-divider">
                      <span className="ea-skeleton ea-set-skel-pill" />
                      <span className="ea-skeleton-muted ea-set-skel-pill" />
                      <span className="ea-skeleton-muted ea-set-skel-pill" />
                    </div>
                  </div>

                  <div className="ea-set-card" style={{ marginTop: '0.75rem' }}>
                    <div className="ea-set-skel-danger-row">
                      <span className="ea-skeleton-muted" style={{ width: '136px', height: '13px', borderRadius: '9999px' }} />
                    </div>
                  </div>
                </div>
              ) : isBrowserSyncDisabled ? (
                <div className="ea-set-card">
                  <div className="ea-set-row">
                    <div className="ea-set-avatar is-accent">
                      <FiFacebook />
                    </div>
                    <div className="ea-set-row-main">
                      <div className="ea-set-row-title">
                        <span>Disabled on Cloud VPS</span>
                        <span className="ea-set-tag">Removed</span>
                      </div>
                      <span className="ea-set-row-sub">
                        Browser sync and remote Facebook sessions are turned off on this server. Local Mac data stays untouched on your desktop.
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {fbAccountRows.length > 0 ? (
                    <>
                      <div className="ea-set-card">
                        <div className="ea-set-row">
                          <div className="ea-set-avatar is-accent">
                            <FiFacebook />
                            {isFbConnected && (
                              <span
                                className="ea-set-dot"
                                style={{ backgroundColor: isDark ? '#30D158' : '#34C759' }}
                              />
                            )}
                          </div>
                          <div className="ea-set-row-main">
                            <div className="ea-set-row-title">
                              <span>
                                {fbAccountRows.filter((r) => r.connected).length > 0
                                  ? `${fbAccountRows.filter((r) => r.connected).length} of ${fbAccountRows.length} Connected`
                                  : 'Multi-Account In-App Sessions'}
                              </span>
                              <span className={`ea-set-tag${isFbConnected ? ' is-ok' : ''}`}>
                                {isFbConnected ? 'Active' : 'Ready'}
                              </span>
                            </div>
                            <span className="ea-set-row-sub">
                              Each profile keeps its own isolated In-App Facebook login simultaneously on your Mac.
                            </span>
                          </div>
                        </div>

                        <div className="ea-set-actions-grid ea-set-divider">
                          <button
                            type="button"
                            className="ea-set-pill-btn is-primary"
                            onClick={() => setShowAddFbAccount((v) => !v)}
                          >
                            <FiPlus size={12} />
                            <span>{showAddFbAccount ? 'Close' : 'Add Account'}</span>
                          </button>
                          <button
                            type="button"
                            className="ea-set-pill-btn"
                            onClick={() => refreshAllFbAccounts()}
                            disabled={isLoading}
                          >
                            <FiRefreshCw size={12} />
                            <span>Refresh</span>
                          </button>
                          <button
                            type="button"
                            className="ea-set-pill-btn"
                            onClick={handleFacebookLogin}
                          >
                            <span>Full View</span>
                          </button>
                        </div>
                      </div>

                      {showAddFbAccount && (
                        <form className="ea-set-card" style={{ marginTop: '0.75rem', padding: '0.85rem 1rem', display: 'flex', gap: '8px', alignItems: 'center' }} onSubmit={handleCreateFbAccountSlot}>
                          <input
                            type="text"
                            placeholder="New account label (e.g. Listing Agent 2)"
                            value={newFbAccountName}
                            onChange={(e) => setNewFbAccountName(e.target.value)}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              height: '36px',
                              padding: '0 10px',
                              borderRadius: '8px',
                              border: '1px solid var(--border-color)',
                              backgroundColor: 'var(--bg-main)',
                              color: 'var(--text-primary)',
                              fontSize: '0.8125rem',
                            }}
                          />
                          <button
                            type="submit"
                            className="ea-set-pill-btn is-primary"
                            disabled={isSavingNewFb || !newFbAccountName.trim()}
                            style={{ height: '36px' }}
                          >
                            <span>{isSavingNewFb ? 'Adding...' : 'Create'}</span>
                          </button>
                        </form>
                      )}

                      <div className="ea-set-section-head" style={{ marginTop: '0.9rem' }}>
                        <span className="ea-set-label">Accounts ({fbAccountRows.length})</span>
                      </div>
                      <div className="ea-set-card">
                        {fbAccountRows.map((acc) => {
                          const isBusy = busyFbKey === acc.profileKey;
                          return (
                            <div key={acc.profileKey} className="ea-set-row" style={{ flexWrap: 'wrap', gap: '0.65rem' }}>
                              <div className="ea-set-row-main" style={{ minWidth: '170px' }}>
                                <div className="ea-set-row-title" style={{ flexWrap: 'wrap', gap: '6px' }}>
                                  <span>{acc.profileName}</span>
                                  <span className={`ea-set-tag${acc.connected ? ' is-ok' : ''}`}>
                                    {acc.connected ? `FB #${acc.cUser}` : 'Not Signed In'}
                                  </span>
                                  {acc.isDefault && (
                                    <span className="ea-set-tag" style={{ color: 'var(--accent-primary)' }}>
                                      Default
                                    </span>
                                  )}
                                </div>
                                <span className="ea-set-row-sub">
                                  {acc.email ? `${acc.profileKey} · ${acc.email}` : acc.profileKey}
                                </span>
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                {!acc.isDefault && (
                                  <button
                                    type="button"
                                    className="ea-set-pill-btn"
                                    disabled={isBusy}
                                    onClick={() => handleSetDefaultFbAccount(acc.profileKey, acc.profileName)}
                                    title="Use as Settings Default account"
                                  >
                                    <FiStar size={11} />
                                    <span>Default</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className={`ea-set-pill-btn${acc.connected ? '' : ' is-primary'}`}
                                  disabled={isBusy}
                                  onClick={() => handleSignInAccountRow(acc.profileKey, acc.profileName)}
                                >
                                  <FiRefreshCw size={11} className={isBusy ? 'animate-spin' : ''} />
                                  <span>{isBusy ? 'Opening...' : acc.connected ? 'Re-Auth' : 'Sign In'}</span>
                                </button>
                                {acc.connected && (
                                  <button
                                    type="button"
                                    className="ea-set-pill-btn"
                                    disabled={isBusy}
                                    style={{ color: '#EF4444' }}
                                    onClick={() => {
                                      setDisconnectTargetKey(acc.profileKey);
                                      setShowDisconnectConfirm(true);
                                    }}
                                  >
                                    <FiTrash2 size={11} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="ea-set-card">
                        <div className="ea-set-row">
                          <div className="ea-set-avatar is-accent">
                            <FiFacebook />
                            {isFbConnected && (
                              <span
                                className="ea-set-dot"
                                style={{ backgroundColor: isDark ? '#30D158' : '#34C759' }}
                              />
                            )}
                          </div>

                          <div className="ea-set-row-main">
                            <div className="ea-set-row-title">
                              <span>{isFbConnected ? (fbSessionLabel || 'In-App Session') : 'No Active Session'}</span>
                              <span className={`ea-set-tag${isFbConnected ? ' is-ok' : ''}`}>
                                {isFbConnected ? 'Connected' : 'Not Signed In'}
                              </span>
                            </div>
                            <span className="ea-set-row-sub">
                              {isFbConnected ? 'Native In-App Session (Trusted Mac Partition)' : 'Sign in once directly inside Bave In-App'}
                            </span>
                          </div>
                        </div>

                        <div className="ea-set-actions-grid ea-set-divider">
                          {isFbConnected ? (
                            <>
                              <button
                                type="button"
                                className="ea-set-pill-btn is-primary"
                                onClick={handleFacebookLogin}
                                disabled={isLoading}
                              >
                                <FiRefreshCw size={12} />
                                <span>Manage Accounts</span>
                              </button>
                              <button
                                type="button"
                                className="ea-set-pill-btn"
                                onClick={handleTestConnection}
                                disabled={isLoading}
                              >
                                <span>Test</span>
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="ea-set-pill-btn is-primary"
                                onClick={handleFacebookLogin}
                                disabled={isLoading}
                              >
                                <FiRefreshCw size={12} />
                                <span>Sign In In-App</span>
                              </button>
                              <button
                                type="button"
                                className="ea-set-pill-btn"
                                onClick={() => isMobile ? handleOpenMobileSection('browser_sync') : setActiveSection('browser_sync')}
                              >
                                <FiGlobe size={12} />
                                <span>Browser Sync</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {isFbConnected && (
                        <div className="ea-set-card" style={{ marginTop: '0.75rem' }}>
                          <button
                            type="button"
                            className="ea-set-danger-row"
                            onClick={() => setShowDisconnectConfirm(true)}
                          >
                            <FiTrash2 size={14} />
                            <span>Disconnect Session</span>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </section>
          </div>
        )}

        {/* Section 1b: Central Browser Sync */}
        {activeSection === 'browser_sync' && (
          <BrowserSyncSettingsSection
            onStatusBanner={(msg, type) => {
              setStatusMessage(msg);
              setStatusType(type);
            }}
          />
        )}

        {/* Section 2: Import Strategy */}
        {activeSection === 'strategy' && (
          <div className="ea-set-stack">
            <section className="ea-set-section">
              <div className="ea-set-section-head">
                <span className="ea-set-label">Import Provider Strategy</span>
              </div>

              <div className="ea-set-card">
                {importStrategies.map((opt) => {
                  const isSelected = importStrategy === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className="ea-set-row is-clickable"
                      onClick={() => setImportStrategy(opt.value)}
                    >
                      <div className="ea-set-row-main">
                        <div className="ea-set-row-title">
                          <span>{opt.label}</span>
                        </div>
                        <span className="ea-set-row-sub">{opt.sub}</span>
                      </div>
                      <span className="ea-set-check-slot">
                        {isSelected ? <FiCheck /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>

              <p className="ea-set-caption">
                Auto Import tries Meta Graph API first, then falls back to the synced browser session.
              </p>
            </section>
          </div>
        )}

        {/* Section 3: Admin Account */}
        {activeSection === 'profile' && (
          <div className="ea-set-stack">
            <section className="ea-set-section">
              <div className="ea-set-section-head">
                <span className="ea-set-label">Account</span>
              </div>

              <div className="ea-set-card">
                <div className="ea-set-row">
                  <div className="ea-set-avatar">
                    {user?.name?.[0]?.toUpperCase() || 'P'}
                  </div>
                  <div className="ea-set-row-main">
                    <div className="ea-set-row-title">
                      <span>{user?.name || 'Platform Administrator'}</span>
                      <span className="ea-set-tag">{user?.role || 'Admin'}</span>
                    </div>
                    <span className="ea-set-row-sub">{user?.email || 'admin@estate.com'}</span>
                  </div>
                </div>
              </div>
            </section>

            <section className="ea-set-section">
              <div className="ea-set-card">
                <button
                  type="button"
                  className="ea-set-danger-row"
                  onClick={() => setShowLogoutConfirm(true)}
                >
                  <FiLogOut size={14} />
                  <span>Log Out Session</span>
                </button>
              </div>
            </section>
          </div>
        )}

        {/* Section 4: Appearance & System Diagnostics */}
        {activeSection === 'system' && (
          <div className="ea-set-stack">
            <section className="ea-set-section">
              <div className="ea-set-section-head">
                <span className="ea-set-label">Appearance</span>
              </div>

              <div className="ea-set-card">
                {/* Visual Apple Theme Preview Cards */}
                <div className="ea-app-theme-block">
                  <div className="ea-app-theme-head">
                    <span className="ea-set-row-title">Theme</span>
                    <span className="ea-app-theme-active-name">
                      {theme === 'dark' ? 'Slate' : theme === 'charcoal' ? 'Charcoal' : theme === 'light' ? 'Light' : 'Auto'}
                    </span>
                  </div>

                  <div className="ea-app-theme-grid">
                    {(
                      [
                        { id: 'dark', label: 'Slate', kind: 'slate' },
                        { id: 'charcoal', label: 'Charcoal', kind: 'charcoal' },
                        { id: 'light', label: 'Light', kind: 'light' },
                        { id: 'system', label: 'Auto', kind: 'auto' },
                      ] as { id: ThemeMode; label: string; kind: string }[]
                    ).map((item) => {
                      const isSelected = theme === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setTheme(item.id)}
                          aria-pressed={isSelected}
                          className={`ea-app-theme-item${isSelected ? ' is-active' : ''}`}
                        >
                          <span className={`ea-app-preview is-${item.kind}`} aria-hidden="true">
                            {item.kind === 'auto' ? (
                              <>
                                <span className="ea-app-preview-half is-left">
                                  <span className="ea-app-preview-bar" />
                                  <span className="ea-app-preview-card" />
                                </span>
                                <span className="ea-app-preview-half is-right">
                                  <span className="ea-app-preview-bar" />
                                  <span className="ea-app-preview-card" />
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="ea-app-preview-sidebar">
                                  <span className="ea-app-preview-dots">
                                    <i />
                                    <i />
                                    <i />
                                  </span>
                                  <span className="ea-app-preview-line is-accent" />
                                  <span className="ea-app-preview-line is-short" />
                                </span>
                                <span className="ea-app-preview-main">
                                  <span className="ea-app-preview-card" />
                                  <span className="ea-app-preview-card is-sm" />
                                </span>
                              </>
                            )}
                          </span>
                          <span className="ea-app-theme-caption">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Native macOS-style Circular Accent Swatches */}
                <div className="ea-set-row ea-set-divider">
                  <span className="ea-set-row-title">Accent</span>
                  <div className="ea-app-swatches">
                    {(['blue', 'orange'] as AccentColor[]).map((colorMode) => {
                      const isSelected = accentColor === colorMode;
                      const dotColor = colorMode === 'blue' ? '#0A84FF' : '#FF6B2C';
                      const label = colorMode === 'blue' ? 'Blue' : 'Orange';
                      return (
                        <button
                          key={colorMode}
                          type="button"
                          onClick={() => setAccentColor(colorMode)}
                          aria-pressed={isSelected}
                          className={`ea-app-swatch-btn${isSelected ? ' is-active' : ''}`}
                        >
                          <span
                            className="ea-app-swatch-dot"
                            style={{
                              backgroundColor: dotColor,
                              boxShadow: isSelected
                                ? `0 0 0 2px var(--bg-surface), 0 0 0 3.75px ${dotColor}`
                                : 'none',
                            }}
                          >
                            {isSelected && <span className="ea-app-swatch-core" />}
                          </span>
                          <span className="ea-app-swatch-label">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            <section className="ea-set-section">
              <div className="ea-set-section-head">
                <span className="ea-set-label">System</span>
              </div>

              <div className="ea-set-card">
                <div className="ea-set-row">
                  <span className="ea-set-row-title" style={{ fontSize: '0.84375rem', fontWeight: 500 }}>
                    Backend API
                  </span>
                  <span
                    className="ea-set-value"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '3px 10px',
                      borderRadius: '9999px',
                      backgroundColor: 'var(--status-success-bg)',
                      color: 'var(--status-success)',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                    }}
                  >
                    <span className="ea-set-status-dot" style={{ margin: 0 }} />
                    Go · 8085
                  </span>
                </div>

                <div className="ea-set-row">
                  <span className="ea-set-row-title" style={{ fontSize: '0.84375rem', fontWeight: 500 }}>
                    Browser Engine
                  </span>
                  <span
                    className="ea-set-value"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '3px 10px',
                      borderRadius: '9999px',
                      backgroundColor: 'var(--status-success-bg)',
                      color: 'var(--status-success)',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                    }}
                  >
                    <span className="ea-set-status-dot" style={{ margin: 0 }} />
                    Chromium · Active
                  </span>
                </div>

                <div className="ea-set-row">
                  <span className="ea-set-row-title" style={{ fontSize: '0.84375rem', fontWeight: 500 }}>
                    Profiles Path
                  </span>
                  <span
                    className="ea-set-value"
                    style={{
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      fontSize: '0.75rem',
                      color: 'var(--text-secondary)',
                      padding: '3px 10px',
                      borderRadius: '7px',
                      backgroundColor: isDark ? 'rgba(120, 120, 128, 0.16)' : 'rgba(120, 120, 128, 0.1)',
                      border: '0.5px solid var(--border-color)',
                    }}
                  >
                    /browser-profiles
                  </span>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* Section 5: AI Models & History */}
        {activeSection === 'ai_models' && (
          <div style={{ width: '100%' }}>
            <AIModelsSettingsSection />
          </div>
        )}

        {/* Section 6: Canvas Shortcuts (Desktop only) */}
        {activeSection === 'shortcuts' && !isMobile && (
          <div style={{ width: '100%', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <CanvasShortcutsManager isDark={isDark} />
          </div>
        )}
      </div>
      )}

      {/* Disconnect Facebook Confirmation Popup */}
      <ConfirmActionModal
        isOpen={showDisconnectConfirm}
        onClose={() => setShowDisconnectConfirm(false)}
        onConfirm={handleConfirmDisconnect}
        title="Disconnect Facebook?"
        message="Automatic post extractions and page sync will pause until you re-sync a Chrome profile."
        confirmLabel="Disconnect"
        checkboxLabel="Disconnect this Facebook session"
        icon={<FiTrash2 size={18} />}
      />

      {/* Logout Session Confirmation Popup */}
      <ConfirmActionModal
        isOpen={showLogoutConfirm}
        onClose={() => setShowLogoutConfirm(false)}
        onConfirm={handleConfirmLogout}
        title="Log Out?"
        message="You will be signed out of your administrator account on this device."
        confirmLabel="Log Out"
        checkboxLabel="Sign out of this session"
        icon={<FiLogOut size={18} />}
      />

      {/* Persistent Facebook Live Browser Preview Modal */}
      <BrowserPreviewModal
        isOpen={isBrowserModalOpen}
        onClose={() => setIsBrowserModalOpen(false)}
        onSessionConnected={() => {
          setIsFbConnected(true);
          setStatusMessage('Facebook browser session active & persisted!');
          setStatusType('success');
        }}
      />

      {/* Embedded In-App Facebook Sign-In Overlay Modal */}
      {fbOverlayTarget && activeSection === 'facebook' && (
        <InAppFacebookLoginModal
          isOpen={true}
          profileKey={fbOverlayTarget.profileKey}
          profileName={fbOverlayTarget.profileName}
          onComplete={handleFbOverlayComplete}
        />
      )}
    </div>
  );
};
