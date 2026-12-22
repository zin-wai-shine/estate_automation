import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { apiUrl } from '../../services/apiClient';
import { useTheme } from '../../context/ThemeContext';
import type { ThemeMode, AccentColor } from '../../context/ThemeContext';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { ConfirmSafetyCheckbox } from '../../components/ui/ConfirmSafetyCheckbox';
import { CustomDropdown } from '../../components/ui/CustomDropdown';
import type { DropdownOption } from '../../components/ui/CustomDropdown';
import { BrowserPreviewModal } from '../../components/ui/BrowserPreviewModal';
import { AIModelsSettingsSection } from './AIModelsSettingsSection';
import { CanvasShortcutsManager } from '../workflow/CanvasShortcutsManager';
import { FaKeyboard } from 'react-icons/fa';
import {
  FiMoon,
  FiSun,
  FiMonitor,
  FiLogOut,
  FiRefreshCw,
  FiRepeat,
  FiZap,
  FiFileText,
  FiGlobe,
  FiEdit3,
  FiFacebook,
  FiCheck,
  FiAlertTriangle,
  FiLink,
  FiCpu,
  FiServer,
  FiSliders,
  FiTrash2,
  FiShield,
  FiUser,
} from 'react-icons/fi';

interface SettingsViewProps {
  onNavigateToFacebookLogin?: () => void;
  initialSection?: SettingsSection;
}

type SettingsSection = 'facebook' | 'strategy' | 'shortcuts' | 'profile' | 'system' | 'ai_models';

export const SettingsView: React.FC<SettingsViewProps> = ({
  onNavigateToFacebookLogin = () => {},
  initialSection,
}) => {
  const { user, logout } = useAuth();
  const { theme, setTheme, actualTheme, accentColor, setAccentColor } = useTheme();
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const [activeSection, setActiveSection] = useState<SettingsSection>(() => {
    if (initialSection) return initialSection;
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab') as SettingsSection;
    if (tab && ['facebook', 'strategy', 'shortcuts', 'profile', 'system', 'ai_models'].includes(tab)) {
      return tab;
    }
    return 'facebook';
  });
  const [importStrategy, setImportStrategy] = useState('AUTO_WITH_MANUAL_FALLBACK');
  const [isBrowserModalOpen, setIsBrowserModalOpen] = useState(false);
  const [isFbConnected, setIsFbConnected] = useState<boolean>(false);
  const [fbSessionLabel, setFbSessionLabel] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [statusType, setStatusType] = useState<'success' | 'warning' | 'info'>('info');
  const [isLoading, setIsLoading] = useState(false);

  // Confirmation modal states
  const [showDisconnectConfirm, setShowDisconnectConfirm] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [disconnectConfirmChecked, setDisconnectConfirmChecked] = useState(false);
  const [logoutConfirmChecked, setLogoutConfirmChecked] = useState(false);
  useEffect(() => {
    setDisconnectConfirmChecked(false);
  }, [showDisconnectConfirm]);
  useEffect(() => {
    setLogoutConfirmChecked(false);
  }, [showLogoutConfirm]);

  useEffect(() => {
    const checkFbStatus = async () => {
      try {
        const res = await fetch(apiUrl('/api/social/facebook/browser/status'));
        const data = await res.json();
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
      }
    };
    checkFbStatus();
  }, []);

  const importStrategyOptions: DropdownOption[] = [
    { value: 'AUTO_WITH_MANUAL_FALLBACK', label: 'Auto Import (Meta API → Browser Agent)', badge: 'Recommended', icon: <FiZap style={{ color: '#F59E0B' }} /> },
    { value: 'OFFICIAL_API_FIRST', label: 'Official Meta Graph API Only', badge: 'Meta Pages', icon: <FiFileText style={{ color: 'var(--accent-primary)' }} /> },
    { value: 'BROWSER_WHEN_AVAILABLE', label: 'Browser Agent Worker Session', badge: 'Playwright', icon: <FiGlobe style={{ color: '#10B981' }} /> },
    { value: 'MANUAL_ONLY', label: 'Manual Fallback Entry', badge: 'Direct Upload', icon: <FiEdit3 style={{ color: '#A855F7' }} /> },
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

  const isDark = actualTheme === 'dark';
  const activeMeta = sections.find((s) => s.id === activeSection) || sections[0];

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        width: '100%',
        height: isMobile ? 'auto' : 'calc(100vh - 96px)',
        minHeight: isMobile ? 'calc(100vh - 88px)' : '520px',
        margin: 0,
        borderRadius: '0.875rem',
        border: '1px solid var(--border-color)',
        backgroundColor: 'var(--bg-main)',
        overflow: isMobile ? 'visible' : 'hidden',
        boxSizing: 'border-box',
        boxShadow: isDark ? '0 12px 32px rgba(0, 0, 0, 0.35)' : 'var(--shadow-sm)',
      }}
    >
      {/* Left Navigation Panel (Lighter Charcoal Surface) */}
      <aside
        style={{
          width: isMobile ? '100%' : '256px',
          flexShrink: 0,
          height: isMobile ? 'auto' : '100%',
          overflowY: isMobile ? 'visible' : 'auto',
          backgroundColor: 'var(--bg-secondary)',
          borderRight: isMobile ? 'none' : '1px solid var(--border-color)',
          borderBottom: isMobile ? '1px solid var(--border-color)' : 'none',
          padding: isMobile ? '0.875rem 0.75rem' : '1.375rem 0.875rem',
          display: 'flex',
          flexDirection: 'column',
          gap: isMobile ? '0.75rem' : '1.25rem',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ padding: isMobile ? '0 0.125rem' : '0 0.5rem' }}>
          <span
            style={{
              display: 'inline-block',
              fontSize: '0.625rem',
              fontWeight: 700,
              padding: '0.18rem 0.5rem',
              borderRadius: '0.3125rem',
              backgroundColor: 'var(--accent-primary-alpha)',
              color: 'var(--accent-primary)',
              textTransform: 'uppercase',
              letterSpacing: '0.07em',
              marginBottom: isMobile ? '0.35rem' : '0.5rem',
            }}
          >
            System Configuration
          </span>
          <h2
            style={{
              fontSize: isMobile ? '0.95rem' : '1.0625rem',
              fontWeight: 700,
              color: 'var(--text-primary)',
              margin: 0,
              letterSpacing: '-0.01em',
            }}
          >
            Settings & Preferences
          </h2>
          {!isMobile && (
            <p
              style={{
                fontSize: '0.75rem',
                color: 'var(--text-muted)',
                margin: '0.25rem 0 0 0',
                lineHeight: 1.4,
              }}
            >
              Integrations, AI routing, and workspace controls.
            </p>
          )}
        </div>

        <nav
          className="no-scrollbar"
          style={{
            display: 'flex',
            flexDirection: isMobile ? 'row' : 'column',
            gap: isMobile ? '0.375rem' : '0.25rem',
            overflowX: isMobile ? 'auto' : undefined,
            paddingBottom: isMobile ? '0.125rem' : undefined,
          }}
        >
          {sections.map((sec) => {
            const isActive = activeSection === sec.id;
            const activeBg = isDark ? 'var(--accent-primary)' : 'var(--accent-primary-alpha)';
            const activeBorder = isDark ? '1px solid var(--accent-primary)' : '1px solid var(--accent-primary)';
            const activeTextColor = isDark ? '#FFFFFF' : 'var(--accent-primary)';

            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                style={{
                  width: isMobile ? 'auto' : '100%',
                  flexShrink: isMobile ? 0 : undefined,
                  display: 'flex',
                  alignItems: 'center',
                  gap: isMobile ? '0.45rem' : '0.625rem',
                  padding: isMobile ? '0.45rem 0.75rem' : '0.5rem 0.625rem',
                  borderRadius: '0.625rem',
                  border: isActive ? activeBorder : '1px solid transparent',
                  backgroundColor: isActive ? activeBg : 'transparent',
                  color: isActive ? activeTextColor : 'var(--text-secondary)',
                  fontSize: '0.8125rem',
                  fontWeight: isActive ? 600 : 500,
                  cursor: 'pointer',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease',
                  textAlign: 'left',
                  boxSizing: 'border-box',
                  outline: 'none',
                }}
                onMouseEnter={(e) => {
                  if (!isActive) {
                    e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.04)';
                    e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.07)';
                    e.currentTarget.style.color = 'var(--text-primary)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isActive) {
                    e.currentTarget.style.backgroundColor = 'transparent';
                    e.currentTarget.style.borderColor = 'transparent';
                    e.currentTarget.style.color = 'var(--text-secondary)';
                  }
                }}
              >
                <span
                  style={{
                    width: '20px',
                    height: '20px',
                    fontSize: '1.05rem',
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

      {/* Right Result / Content Panel (Deeper Charcoal Surface) */}
      <div
        style={{
          flex: 1,
          minWidth: 0,
          height: isMobile ? 'auto' : '100%',
          overflowY: isMobile ? 'visible' : (activeSection === 'shortcuts' ? 'hidden' : 'auto'),
          backgroundColor: 'var(--bg-main)',
          padding: isMobile ? '1rem' : '1.375rem 1.75rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.125rem',
          boxSizing: 'border-box',
        }}
      >
        {/* Active Section Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: '0.875rem',
            borderBottom: '1px solid var(--border-color)',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <span style={{ fontSize: '1.125rem', display: 'flex', alignItems: 'center' }}>{activeMeta.icon}</span>
            <h3 style={{ fontSize: '1.0625rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              {activeMeta.label}
            </h3>
          </div>
        </div>

        {/* Alert Notification Banner */}
        {statusMessage && (
          <div
            style={{
              padding: '0.875rem 1.125rem',
              borderRadius: '0.625rem',
              backgroundColor:
                statusType === 'success'
                  ? 'var(--status-success-bg)'
                  : statusType === 'warning'
                  ? 'var(--status-warning-bg)'
                  : 'var(--status-info-bg)',
              color:
                statusType === 'success'
                  ? 'var(--status-success)'
                  : statusType === 'warning'
                  ? 'var(--status-warning)'
                  : 'var(--status-info)',
              fontSize: '0.8125rem',
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              gap: '0.625rem',
              border: '1px solid var(--border-color)',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            {statusType === 'success' && <FiCheck style={{ fontSize: '1rem', flexShrink: 0 }} />}
            {statusType === 'warning' && <FiAlertTriangle style={{ fontSize: '1rem', flexShrink: 0 }} />}
            {statusType === 'info' && <FiLink style={{ fontSize: '1rem', flexShrink: 0 }} />}
            <span>{statusMessage}</span>
          </div>
        )}
        {/* Section 1: Facebook Session */}
        {activeSection === 'facebook' && (
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              borderRadius: '0.875rem',
              overflow: 'hidden',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            {/* Card Header */}
            <div
              style={{
                padding: '1.125rem 1.375rem',
                borderBottom: '1px solid var(--border-color)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: 'var(--bg-secondary)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '0.5rem',
                    backgroundColor: '#1877F2',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#FFFFFF',
                    fontSize: '1.25rem',
                    flexShrink: 0,
                  }}
                >
                  <FiFacebook />
                </div>
                <div>
                  <h3 style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                    Facebook Account & Session Status
                  </h3>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    Chrome Sync Browser & Persistent Facebook Session
                  </span>
                </div>
              </div>

              <Badge variant={isFbConnected ? 'success' : 'warning'} size="md">
                {isFbConnected ? 'CONNECTED' : 'NOT SYNCED'}
              </Badge>
            </div>

            {/* Card Content Body */}
            <div style={{ padding: '1.375rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {isFbConnected ? (
                /* Connected View */
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  <div
                    style={{
                      padding: '1rem 1.125rem',
                      borderRadius: '0.625rem',
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '0.75rem',
                    }}
                  >
                    <div>
                      <h4 style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
                        {fbSessionLabel || 'Chrome Synced Facebook Session'}
                      </h4>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.125rem', display: 'block' }}>
                        Source: Chrome Sync Browser • Persistent Volume Active
                      </span>
                    </div>
                    <Badge variant="success" size="sm">Synced Session</Badge>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: '0.625rem',
                    }}
                  >
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<FiRefreshCw />}
                      onClick={handleFacebookLogin}
                      disabled={isLoading}
                      style={{ height: '36px', padding: '0 1rem', borderRadius: '0.5rem', fontSize: '0.8125rem' }}
                    >
                      Re-Sync Chrome Profile
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<FiRepeat />}
                      onClick={handleSwitchAccount}
                      disabled={isLoading}
                      style={{ height: '36px', padding: '0 1rem', borderRadius: '0.5rem', fontSize: '0.8125rem' }}
                    >
                      Switch Profile
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<FiRefreshCw />}
                      onClick={handleTestConnection}
                      disabled={isLoading}
                      style={{ height: '36px', padding: '0 1rem', borderRadius: '0.5rem', fontSize: '0.8125rem' }}
                    >
                      Test Connection
                    </Button>
                    <Button
                      variant="danger-outline"
                      size="sm"
                      leftIcon={<FiTrash2 />}
                      onClick={() => setShowDisconnectConfirm(true)}
                      style={{ height: '36px', padding: '0 1rem', borderRadius: '0.5rem', fontSize: '0.8125rem' }}
                    >
                      Disconnect
                    </Button>
                  </div>
                </div>
              ) : (
                /* Not Synced View */
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  <p style={{ fontSize: '0.84375rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
                    Select a Google Chrome profile and sync your logged-in Facebook session safely through the Sync Browser companion instead of logging in directly.
                  </p>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<FiRefreshCw />}
                      onClick={handleFacebookLogin}
                      disabled={isLoading}
                      style={{ height: '38px', fontSize: '0.8125rem', padding: '0 1.25rem' }}
                    >
                      Sync Facebook from Chrome Profile
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Section 2: Import Strategy */}
        {activeSection === 'strategy' && (
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              borderRadius: '0.875rem',
              padding: '1.375rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1.125rem',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '0.5rem', backgroundColor: 'var(--accent-primary-alpha)', color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <FiSliders style={{ fontSize: '1.125rem' }} />
              </div>
              <div>
                <h3 style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                  Import Provider Strategy
                </h3>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Configure automatic extraction pipeline precedence
                </span>
              </div>
            </div>

            <CustomDropdown
              label="Strategy Mode"
              options={importStrategyOptions}
              value={importStrategy}
              onChange={setImportStrategy}
            />

            <div
              style={{
                padding: '0.875rem 1rem',
                borderRadius: '0.5rem',
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                fontSize: '0.78125rem',
                color: 'var(--text-muted)',
                lineHeight: 1.5,
              }}
            >
              <strong style={{ color: 'var(--text-primary)' }}>Strategy Note:</strong> Auto Import dynamically attempts official Meta API endpoints first, then seamlessly falls back to Playwright headless session workers for private group posts.
            </div>
          </div>
        )}

        {/* Section 3: Admin Account */}
        {activeSection === 'profile' && (
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              borderRadius: '0.875rem',
              padding: '1.375rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1.25rem',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <span style={{ fontSize: '0.6875rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Administrator Profile & Credentials
            </span>

            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '1rem', borderRadius: '0.625rem', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
              <div
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, var(--accent-primary) 0%, #059669 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#FFFFFF',
                  fontSize: '1.25rem',
                  fontWeight: 700,
                  boxShadow: '0 2px 8px rgba(37, 99, 235, 0.25)',
                  flexShrink: 0,
                }}
              >
                {user?.name?.[0] || 'P'}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <h4 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                    {user?.name || 'Platform Admin'}
                  </h4>
                  <Badge variant="info" size="sm">{user?.role || 'Admin'}</Badge>
                </div>
                <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', margin: '0.25rem 0 0 0' }}>
                  {user?.email || 'admin@estate.com'}
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
              <Button
                variant="danger-outline"
                size="sm"
                leftIcon={<FiLogOut />}
                onClick={() => setShowLogoutConfirm(true)}
                style={{ height: '36px', borderRadius: '0.5rem', fontSize: '0.8125rem', padding: '0 1rem' }}
              >
                Log Out Session
              </Button>
            </div>
          </div>
        )}

        {/* Section 4: Appearance & System Diagnostics */}
        {activeSection === 'system' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {/* Appearance Mode Card */}
            <div
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-color)',
                borderRadius: '0.875rem',
                padding: '1.375rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '1.125rem',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              <span style={{ fontSize: '0.6875rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Appearance Theme Mode
              </span>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '1.25rem'
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile ? 'repeat(2, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))',
                    padding: '0.25rem',
                    borderRadius: '0.625rem',
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    gap: '0.25rem',
                    maxWidth: '580px',
                  }}
                >
                {(
                  [
                    { id: 'dark', label: 'Dark Slate', left: '#161B22', right: '#0D1117', border: '#30363D' },
                    { id: 'charcoal', label: 'Dark Charcoal', left: '#202124', right: '#17181B', border: '#2C2E33' },
                    { id: 'light', label: 'Light', left: '#F8FAFC', right: '#FFFFFF', border: '#CBD5E1' },
                    { id: 'system', label: 'System', left: '#161B22', right: '#FFFFFF', border: '#475569' },
                  ] as { id: ThemeMode; label: string; left: string; right: string; border: string }[]
                ).map((item) => {
                  const isSelected = theme === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTheme(item.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.5rem',
                        padding: '0 0.75rem',
                        height: '36px',
                        borderRadius: '0.5rem',
                        border: isSelected ? '1px solid var(--accent-primary)' : '1px solid transparent',
                        backgroundColor: isSelected ? 'var(--accent-primary)' : 'transparent',
                        color: isSelected ? '#FFFFFF' : 'var(--text-secondary)',
                        fontSize: '0.8125rem',
                        fontWeight: isSelected ? 600 : 500,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <span
                        style={{
                          width: '14px',
                          height: '14px',
                          borderRadius: '4px',
                          border: `1px solid ${isSelected ? 'rgba(255,255,255,0.45)' : item.border}`,
                          background: `linear-gradient(90deg, ${item.left} 50%, ${item.right} 50%)`,
                          flexShrink: 0,
                        }}
                      />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
                </div>

                {/* Accent Color Picker */}
                <div style={{ marginTop: '0.5rem' }}>
                  <span style={{ fontSize: '0.6875rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', display: 'block', marginBottom: '0.75rem' }}>
                    Accent Color
                  </span>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, 1fr)',
                      padding: '0.25rem',
                      borderRadius: '0.625rem',
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      gap: '0.25rem',
                      maxWidth: '420px',
                    }}
                  >
                    {(['blue', 'orange'] as AccentColor[]).map((colorMode) => {
                      const isSelected = accentColor === colorMode;
                      const displayColor = colorMode === 'blue' ? '#3B82F6' : '#fd5404';
                      return (
                        <button
                          key={colorMode}
                          type="button"
                          onClick={() => setAccentColor(colorMode)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.5rem',
                            padding: '0 0.75rem',
                            height: '36px',
                            borderRadius: '0.5rem',
                            border: isSelected ? '1px solid var(--accent-primary)' : '1px solid transparent',
                            backgroundColor: isSelected ? 'var(--accent-primary)' : 'transparent',
                            color: isSelected ? '#FFFFFF' : 'var(--text-secondary)',
                            fontSize: '0.8125rem',
                            fontWeight: isSelected ? 600 : 500,
                            cursor: 'pointer',
                            textTransform: 'capitalize',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <span
                            style={{
                              width: '12px',
                              height: '12px',
                              borderRadius: '50%',
                              backgroundColor: isSelected ? '#FFFFFF' : displayColor,
                              border: isSelected ? '2px solid rgba(255,255,255,0.5)' : 'none',
                            }}
                          />
                          <span>{colorMode}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Diagnostics Card */}
            <div
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-color)',
                borderRadius: '0.875rem',
                padding: '1.375rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '1rem',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              <span style={{ fontSize: '0.6875rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Browser Worker Diagnostics & Infrastructure
              </span>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem', fontSize: '0.78125rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.625rem 0.875rem', borderRadius: '0.375rem', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
                    <FiServer style={{ color: 'var(--accent-primary)' }} /> Backend API Service (Go)
                  </span>
                  <span style={{ color: 'var(--status-success)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--status-success)' }} />
                    Port 8085
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.625rem 0.875rem', borderRadius: '0.375rem', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
                    <FiCpu style={{ color: '#F59E0B' }} /> Playwright Chromium Engine
                  </span>
                  <span style={{ color: 'var(--status-success)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--status-success)' }} />
                    Active Worker
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.625rem 0.875rem', borderRadius: '0.375rem', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
                    <FiShield style={{ color: 'var(--accent-primary)' }} /> Profile Directory Path
                  </span>
                  <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontFamily: 'monospace', fontSize: '0.71875rem' }}>
                    /browser-profiles
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Section 5: AI Models & History */}
        {activeSection === 'ai_models' && (
          <div style={{ width: '100%' }}>
            <AIModelsSettingsSection />
          </div>
        )}

        {/* Section 6: Canvas Shortcuts */}
        {activeSection === 'shortcuts' && (
          <div style={{ width: '100%', flex: 1, minHeight: isMobile ? '460px' : 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <CanvasShortcutsManager isDark={isDark} />
          </div>
        )}
      </div>

      {/* Disconnect Facebook Confirmation Modal */}
      <Modal
        isOpen={showDisconnectConfirm}
        onClose={() => setShowDisconnectConfirm(false)}
        title="Disconnect Facebook Session?"
        maxWidth="420px"
        closeOnOverlayClick={true}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.875rem', padding: '0.875rem', borderRadius: '0.5rem', backgroundColor: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
            <FiAlertTriangle style={{ color: '#EF4444', fontSize: '1.375rem', flexShrink: 0, marginTop: '0.125rem' }} />
            <p style={{ fontSize: '0.8125rem', color: 'var(--text-primary)', margin: 0, lineHeight: 1.5 }}>
              Are you sure you want to disconnect your persistent Facebook browser session? Automatic post extractions and page sync will be paused until re-authenticated.
            </p>
          </div>

          <ConfirmSafetyCheckbox
            checked={disconnectConfirmChecked}
            onChange={setDisconnectConfirmChecked}
            label="I understand this will disconnect the Facebook session"
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.625rem' }}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDisconnectConfirmChecked(false);
                setShowDisconnectConfirm(false);
              }}
              style={{ height: '36px', padding: '0 1rem' }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              leftIcon={<FiTrash2 />}
              disabled={!disconnectConfirmChecked}
              onClick={() => {
                if (!disconnectConfirmChecked) return;
                setDisconnectConfirmChecked(false);
                handleConfirmDisconnect();
              }}
              style={{
                height: '36px',
                padding: '0 1rem',
                opacity: disconnectConfirmChecked ? 1 : 0.45,
                cursor: disconnectConfirmChecked ? 'pointer' : 'not-allowed',
              }}
            >
              Disconnect
            </Button>
          </div>
        </div>
      </Modal>

      {/* Logout Session Confirmation Modal */}
      <Modal
        isOpen={showLogoutConfirm}
        onClose={() => {
          setLogoutConfirmChecked(false);
          setShowLogoutConfirm(false);
        }}
        title="Confirm Log Out?"
        maxWidth="420px"
        closeOnOverlayClick={true}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.875rem', padding: '0.875rem', borderRadius: '0.5rem', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
            <FiLogOut style={{ color: 'var(--accent-primary)', fontSize: '1.375rem', flexShrink: 0, marginTop: '0.125rem' }} />
            <p style={{ fontSize: '0.8125rem', color: 'var(--text-primary)', margin: 0, lineHeight: 1.5 }}>
              Are you sure you want to log out of your administrator account session?
            </p>
          </div>

          <ConfirmSafetyCheckbox
            checked={logoutConfirmChecked}
            onChange={setLogoutConfirmChecked}
            label="I confirm I want to log out of this session"
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.625rem' }}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setLogoutConfirmChecked(false);
                setShowLogoutConfirm(false);
              }}
              style={{ height: '36px', padding: '0 1rem' }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              leftIcon={<FiLogOut />}
              disabled={!logoutConfirmChecked}
              onClick={() => {
                if (!logoutConfirmChecked) return;
                setLogoutConfirmChecked(false);
                handleConfirmLogout();
              }}
              style={{
                height: '36px',
                padding: '0 1rem',
                opacity: logoutConfirmChecked ? 1 : 0.45,
                cursor: logoutConfirmChecked ? 'pointer' : 'not-allowed',
              }}
            >
              Log Out
            </Button>
          </div>
        </div>
      </Modal>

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
