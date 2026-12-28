import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiUrl } from '../../services/apiClient';
import { useTheme } from '../../context/ThemeContext';
import type { ThemeMode, AccentColor } from '../../context/ThemeContext';
import { ConfirmActionModal } from '../../components/ui/ConfirmSafetyCheckbox';
import { BrowserPreviewModal } from '../../components/ui/BrowserPreviewModal';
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
  const [fbSessionLabel, setFbSessionLabel] = useState<string>('');
  const [isFbStatusLoading, setIsFbStatusLoading] = useState<boolean>(true);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [statusType, setStatusType] = useState<'success' | 'warning' | 'info'>('info');
  const [isLoading, setIsLoading] = useState(false);

  // Confirmation modal states
  const [showDisconnectConfirm, setShowDisconnectConfirm] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  useEffect(() => {
    let active = true;
    const checkFbStatus = async () => {
      try {
        const res = await fetch(apiUrl('/api/social/facebook/browser/status'));
        const data = await res.json();
        if (!active) return;
        if (data.is_connected !== undefined) {
          setIsFbConnected(Boolean(data.is_connected));
        }
        const label =
          data.session?.account_display_name ||
          (data.c_user ? `Facebook #${data.c_user}` : '');
        if (label) {
          setFbSessionLabel(label);
        }
      } catch (e) {
        // Fallback
      } finally {
        if (active) {
          setIsFbStatusLoading(false);
        }
      }
    };
    checkFbStatus();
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
    setStatusMessage('Verifying synced Facebook session...');
    try {
      const res = await fetch(apiUrl('/api/social/facebook/browser/test'), { method: 'POST' });
      const data = await res.json().catch(() => null);
      const connectedNow = Boolean(data?.is_connected ?? isFbConnected);
      setIsFbConnected(connectedNow);
      setIsLoading(false);
      if (connectedNow) {
        setStatusMessage('Connection Healthy! Synced Facebook Chrome session is active.');
        setStatusType('success');
      } else {
        setStatusMessage('No active Facebook session. Click "Sync Facebook from Chrome" to connect a Chrome profile.');
        setStatusType('warning');
      }
    } catch (e) {
      setIsLoading(false);
      setStatusMessage('Could not verify backend Facebook session.');
      setStatusType('warning');
    }
  };

  const handleConfirmDisconnect = async () => {
    setShowDisconnectConfirm(false);
    setIsLoading(true);
    try {
      await fetch(apiUrl('/api/social/facebook/browser/disconnect'), { method: 'POST' }).catch(() => {});
    } catch (e) {}
    setIsFbConnected(false);
    setFbSessionLabel('');
    setIsLoading(false);
    setStatusMessage('Facebook account session disconnected.');
    setStatusType('warning');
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
        borderRadius: isMobile ? 0 : '1rem',
        border: isMobile ? 'none' : '1px solid var(--border-color)',
        backgroundColor: isMobile ? 'transparent' : 'var(--bg-main)',
        overflow: isMobile ? 'visible' : 'hidden',
        boxSizing: 'border-box',
        boxShadow: isMobile ? 'none' : (isDark ? '0 12px 32px rgba(0, 0, 0, 0.35)' : 'var(--shadow-sm)'),
      }}
    >
      {/* Desktop Left Navigation Panel (macOS System Settings Sidebar) */}
      {!isMobile && (
        <aside
          className="ea-settings-aside"
          style={{
            width: '244px',
            flexShrink: 0,
            height: '100%',
            overflowY: 'auto',
            backgroundColor: 'var(--bg-secondary)',
            borderRight: '1px solid var(--border-color)',
            padding: '1.25rem 0.875rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
            boxSizing: 'border-box',
          }}
        >
          <div style={{ padding: '0 0.5rem' }}>
            <h2
              style={{
                fontSize: '1.0625rem',
                fontWeight: 700,
                color: 'var(--text-primary)',
                margin: 0,
                letterSpacing: '-0.02em',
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
              gap: '0.25rem',
            }}
          >
            {visibleSections.map((sec) => {
              const isActive = activeSection === sec.id;
              const activeBg = isDark ? 'rgba(10, 132, 255, 0.18)' : 'rgba(0, 122, 255, 0.12)';
              const activeTextColor = isDark ? '#60A5FA' : '#007AFF';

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
                    padding: '0.5rem 0.6875rem',
                    borderRadius: '0.625rem',
                    border: 'none',
                    backgroundColor: isActive ? activeBg : 'transparent',
                    color: isActive ? activeTextColor : 'var(--text-secondary)',
                    fontSize: '0.8125rem',
                    fontWeight: isActive ? 600 : 500,
                    cursor: 'pointer',
                    transition: 'background-color 0.15s ease, color 0.15s ease',
                    textAlign: 'left',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                  onMouseEnter={(e) => {
                    if (!isActive) {
                      e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.04)';
                      e.currentTarget.style.color = 'var(--text-primary)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isActive) {
                      e.currentTarget.style.backgroundColor = 'transparent';
                      e.currentTarget.style.color = 'var(--text-secondary)';
                    }
                  }}
                >
                  <span
                    style={{
                      width: '18px',
                      height: '18px',
                      fontSize: '0.95rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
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
                    ) : (
                      isFbConnected ? 'Connected' : 'Not Synced'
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
              <span style={{ fontSize: '1.05rem', display: 'flex', alignItems: 'center', color: isDark ? '#60A5FA' : '#007AFF' }}>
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
            {statusType === 'info' && <FiLink style={{ color: '#0A84FF', fontSize: '0.95rem', flexShrink: 0 }} />}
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
                          <span>{isFbConnected ? (fbSessionLabel || 'Chrome Synced Account') : 'No Active Session'}</span>
                          <span className={`ea-set-tag${isFbConnected ? ' is-ok' : ''}`}>
                            {isFbConnected ? 'Connected' : 'Not Synced'}
                          </span>
                        </div>
                        <span className="ea-set-row-sub">
                          {isFbConnected ? 'Persistent Chrome Sync' : 'Sync a Chrome profile to connect Facebook'}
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
                            <span>Re-Sync</span>
                          </button>
                          <button
                            type="button"
                            className="ea-set-pill-btn"
                            onClick={handleSwitchAccount}
                            disabled={isLoading}
                          >
                            <span>Switch Profile</span>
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
                            <span>Sync Chrome Profile</span>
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
                                  <span className="ea-app-preview-line" />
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
                                ? `0 0 0 2px ${isDark ? '#1C1C1E' : '#FFFFFF'}, 0 0 0 3.5px ${dotColor}`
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
                  <span className="ea-set-row-title" style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                    Backend API
                  </span>
                  <span className="ea-set-value">
                    <span className="ea-set-status-dot" />
                    Go · 8085
                  </span>
                </div>

                <div className="ea-set-row">
                  <span className="ea-set-row-title" style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                    Browser Engine
                  </span>
                  <span className="ea-set-value">
                    <span className="ea-set-status-dot" />
                    Chromium · Active
                  </span>
                </div>

                <div className="ea-set-row">
                  <span className="ea-set-row-title" style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                    Profiles Path
                  </span>
                  <span
                    className="ea-set-value"
                    style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '0.78125rem', color: 'var(--text-muted)' }}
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
    </div>
  );
};
