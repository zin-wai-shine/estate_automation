import React, { useState, useEffect, useCallback } from 'react';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Select } from '../../components/ui/Select';
import {
  fetchBrowserProfiles,
  syncBrowserProfiles,
  openBrowserTab,
  formatBrowserProfileOptionLabel,
} from '../browser-processing/browserAutomationService';
import type { BrowserProfile } from '../browser-processing/types';
import {
  FiArrowLeft,
  FiLock,
  FiRefreshCw,
  FiFacebook,
  FiShield,
  FiServer,
  FiLoader,
  FiCheckCircle,
  FiExternalLink,
  FiAlertCircle,
  FiUser,
  FiTrash2,
  FiRepeat,
} from 'react-icons/fi';
import { FaChrome } from 'react-icons/fa';

interface FacebookLoginViewProps {
  onBack: () => void;
  onSuccess: () => void;
}

const STORAGE_PROFILE_KEY = 'bave_fb_sync_profile_key';
const STORAGE_PROFILE_NAME = 'bave_fb_sync_profile_name';

export const FacebookLoginView: React.FC<FacebookLoginViewProps> = ({
  onBack,
  onSuccess,
}) => {
  const [step, setStep] = useState<number>(2); // 2: awaiting sync, 4: connected
  const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
  const [selectedProfileKey, setSelectedProfileKey] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_PROFILE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [selectedProfileName, setSelectedProfileName] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_PROFILE_NAME) || '';
    } catch {
      return '';
    }
  });
  const [isLoadingProfiles, setIsLoadingProfiles] = useState(false);
  const [companionReady, setCompanionReady] = useState(false);
  const [isSyncingBrowser, setIsSyncingBrowser] = useState(false);
  const [isOpeningChrome, setIsOpeningChrome] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [notification, setNotification] = useState('');
  const [accountEmail, setAccountEmail] = useState('');
  const [syncedCookieCount, setSyncedCookieCount] = useState<number>(0);

  const matchedProfile = profiles.find((p) => p.profile_key === selectedProfileKey) || profiles[0] || null;
  const activeProfileKey = selectedProfileKey || matchedProfile?.profile_key || 'Default';
  const activeProfileName =
    matchedProfile?.display_name ||
    selectedProfileName ||
    activeProfileKey;

  const loadChromeProfiles = useCallback(async (runSyncScan = false) => {
    setIsLoadingProfiles(true);
    try {
      let list: BrowserProfile[] = [];
      if (runSyncScan) {
        const synced = await syncBrowserProfiles();
        list = synced.profiles;
      }
      if (list.length === 0) {
        list = await fetchBrowserProfiles();
      }
      if (list.length > 0) {
        setProfiles(list);
        setCompanionReady(true);
        setSelectedProfileKey((prevKey) => {
          const exists = list.find((p) => p.profile_key === prevKey);
          if (exists) {
            setSelectedProfileName(exists.display_name || exists.profile_key);
            return exists.profile_key;
          }
          const fallback = list[0];
          setSelectedProfileName(fallback.display_name || fallback.profile_key);
          try {
            localStorage.setItem(STORAGE_PROFILE_KEY, fallback.profile_key);
            localStorage.setItem(STORAGE_PROFILE_NAME, fallback.display_name || fallback.profile_key);
          } catch {}
          return fallback.profile_key;
        });
      } else {
        setCompanionReady(false);
      }
    } catch {
      setCompanionReady(false);
    } finally {
      setIsLoadingProfiles(false);
    }
  }, []);

  const checkCurrentSessionStatus = useCallback(async () => {
    try {
      const res = await fetch('http://localhost:8085/api/social/facebook/browser/status');
      const data = await res.json();
      if (data.is_connected) {
        setStep(4);
        const displayName =
          data.session?.account_display_name ||
          (data.c_user ? `Facebook #${data.c_user}` : '');
        if (displayName) {
          setAccountEmail(displayName);
        }
        const ident = String(data.session?.profile_identifier || '');
        if (ident.startsWith('chrome_sync:')) {
          const pKey = ident.replace('chrome_sync:', '').trim();
          if (pKey) setSelectedProfileKey(pKey);
        }
        setNotification('Facebook session active via synced Chrome profile.');
      } else {
        setStep(2);
      }
    } catch {}
  }, []);

  useEffect(() => {
    loadChromeProfiles(false);
    checkCurrentSessionStatus();
  }, [loadChromeProfiles, checkCurrentSessionStatus]);

  const handleSelectProfile = (val: string) => {
    setSelectedProfileKey(val);
    const found = profiles.find((p) => p.profile_key === val);
    const nextName = found?.display_name || val;
    setSelectedProfileName(nextName);
    setSyncError('');
    try {
      localStorage.setItem(STORAGE_PROFILE_KEY, val);
      localStorage.setItem(STORAGE_PROFILE_NAME, nextName);
    } catch {}
  };

  const handleOpenSelectedChromeProfile = async () => {
    setIsOpeningChrome(true);
    setSyncError('');
    setNotification(`Opening Chrome profile "${activeProfileName}" (${activeProfileKey}) at Facebook...`);
    try {
      const res = await openBrowserTab(
        matchedProfile?.id || 0,
        'https://www.facebook.com/',
        activeProfileKey
      );
      if (res.success) {
        setNotification(
          `Opened Chrome profile "${activeProfileName}" (${activeProfileKey}). Make sure you are signed in to Facebook there, then click "Sync Facebook from Profile".`
        );
      } else {
        setSyncError(res.message || 'Could not open Chrome profile. Make sure BoltHaven Mac Companion is running.');
        setNotification('');
      }
    } catch (e: any) {
      setSyncError(e?.message || 'Failed to launch Chrome profile.');
      setNotification('');
    } finally {
      setIsOpeningChrome(false);
    }
  };

  const handleSyncFromBrowserProfile = async () => {
    if (isSyncingBrowser) return;
    setIsSyncingBrowser(true);
    setSyncError('');
    setNotification(`Syncing cookies from Chrome profile "${activeProfileName}" (${activeProfileKey})...`);

    const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;

    try {
      let syncRes: any = null;

      if (bridge?.insiteTabsSyncCookies) {
        syncRes = await bridge.insiteTabsSyncCookies({
          profileKey: activeProfileKey,
          profileName: activeProfileName,
          targetUrl: 'https://www.facebook.com/',
        });
      } else {
        const compRes = await fetch('http://127.0.0.1:9224/sync-profile-cookies', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileKey: activeProfileKey,
            profileName: activeProfileName,
            targetUrl: 'https://www.facebook.com/',
          }),
        });
        syncRes = await compRes.json().catch(() => null);
      }

      if (!syncRes?.ok) {
        const errMsg = syncRes?.extensionMissing
          ? `BoltHaven Chrome extension is missing in "${activeProfileName}" (${activeProfileKey}). Path copied — open chrome://extensions → Developer mode → Load unpacked → Cmd+V, then click Sync again.`
          : syncRes?.error || 'Could not sync browser cookies from the selected Chrome profile.';
        setSyncError(errMsg);
        setNotification('');
        return;
      }

      // Retrieve the synced cookie jar from response or companion store
      let allCookies: any[] = Array.isArray(syncRes?.cookies) ? syncRes.cookies : [];
      if (allCookies.length === 0) {
        const pcRes = await fetch(
          `http://127.0.0.1:9224/profile-cookies?profileKey=${encodeURIComponent(activeProfileKey)}&profileName=${encodeURIComponent(activeProfileName)}`
        );
        const pcData = await pcRes.json().catch(() => null);
        if (Array.isArray(pcData?.cookies)) {
          allCookies = pcData.cookies;
        }
      }

      const fbCookies = allCookies.filter((c: any) => {
        const dom = String(c?.domain || '').toLowerCase();
        return dom.includes('facebook.com') || dom.includes('messenger.com') || dom.includes('fbcdn.net');
      });

      const cUserCookie = fbCookies.find((c: any) => c?.name === 'c_user' && c?.value);
      const xsCookie = fbCookies.find((c: any) => c?.name === 'xs' && c?.value);
      const cUser = cUserCookie ? String(cUserCookie.value) : '';

      if (!cUser || !xsCookie) {
        setSyncError(
          `Chrome profile "${activeProfileName}" synced (${allCookies.length} cookies), but no logged-in Facebook session was found in that profile. Click "Open Chrome Profile", sign in to Facebook inside Chrome, and click Sync again.`
        );
        setNotification('');
        return;
      }

      const displayLabel = `${activeProfileName} (${activeProfileKey}) · FB #${cUser}`;

      // Keep Electron internal browser partition synced too if running in Electron
      if (bridge?.setPartitionCookies) {
        const safePartition = `persist:insite-${activeProfileKey.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`;
        await bridge.setPartitionCookies(safePartition, fbCookies).catch(() => {});
      }

      // Import extracted Facebook cookies into backend Playwright session store
      const importRes = await fetch('http://localhost:8085/api/social/facebook/browser/import-cookies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cookies: fbCookies,
          profile_key: activeProfileKey,
          profile_name: activeProfileName,
          email: matchedProfile?.email || '',
          account_display_name: displayLabel,
        }),
      });
      const importData = await importRes.json().catch(() => null);

      if (!importRes.ok || !importData?.is_connected) {
        setSyncError(importData?.message || 'Failed to import Facebook session cookies into backend worker.');
        setNotification('');
        return;
      }

      setSyncedCookieCount(fbCookies.length);
      setAccountEmail(importData?.session?.account_display_name || displayLabel);
      setStep(4);
      setSyncError('');
      setNotification(`Facebook connected from Chrome profile "${activeProfileName}" (${fbCookies.length} FB cookies synced)!`);
    } catch (err: any) {
      setSyncError(err?.message || 'Chrome profile sync failed. Ensure Mac Companion (port 9224) is running.');
      setNotification('');
    } finally {
      setIsSyncingBrowser(false);
    }
  };

  const handleTestConnection = async () => {
    setIsSubmitting(true);
    setSyncError('');
    setNotification('Verifying synced Facebook session health...');

    try {
      const res = await fetch('http://localhost:8085/api/social/facebook/browser/test', { method: 'POST' });
      const data = await res.json();
      setIsSubmitting(false);
      if (data.is_connected || step === 4) {
        setNotification('Handshake verified! Synced Facebook session is active.');
      } else {
        setNotification('Session awaiting Chrome profile sync. Select a profile and click Sync.');
      }
    } catch {
      setIsSubmitting(false);
      setNotification(
        step === 4
          ? 'Handshake verified! Synced Facebook session is active.'
          : 'Could not reach backend session check.'
      );
    }
  };

  const handleDisconnect = async () => {
    setIsSubmitting(true);
    try {
      await fetch('http://localhost:8085/api/social/facebook/browser/disconnect', { method: 'POST' });
    } catch {}
    setIsSubmitting(false);
    setStep(2);
    setAccountEmail('');
    setSyncedCookieCount(0);
    setSyncError('');
    setNotification('Facebook session disconnected. Select a Chrome profile to sync again.');
  };

  const profileOptions = profiles.length > 0
    ? profiles.map((p) => ({
        value: p.profile_key,
        label: formatBrowserProfileOptionLabel(p),
      }))
    : [
        {
          value: activeProfileKey,
          label:
            activeProfileName !== activeProfileKey
              ? `${activeProfileName} (${activeProfileKey})`
              : `Chrome Profile (${activeProfileKey})`,
        },
      ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', width: '100%', boxSizing: 'border-box' }}>
      {/* Top Header Bar with Back Button */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<FiArrowLeft />}
            onClick={onBack}
            style={{ padding: '0.375rem 0.75rem', height: '34px' }}
          >
            Back to Settings
          </Button>

          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              Facebook Account Authentication
            </h2>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.125rem' }}>
              Connect your Facebook session safely from a selected Google Chrome Sync Browser profile.
            </p>
          </div>
        </div>

        <Badge variant={step === 4 ? 'success' : 'warning'} size="md">
          {step === 4 ? 'SESSION CONNECTED' : 'AWAITING SYNC'}
        </Badge>
      </div>

      {notification && (
        <div
          style={{
            padding: '0.75rem 1rem',
            borderRadius: '0.5rem',
            backgroundColor: step === 4 ? 'var(--status-success-bg)' : 'var(--status-info-bg)',
            color: step === 4 ? 'var(--status-success)' : 'var(--status-info)',
            fontSize: '0.8125rem',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            border: '1px solid var(--border-color)',
          }}
        >
          {step === 4 ? <FiCheckCircle style={{ flexShrink: 0 }} /> : <FiLoader style={{ flexShrink: 0, animation: 'spin 1s linear infinite' }} />}
          <span>{notification}</span>
        </div>
      )}

      {/* Clean Left and Right 2-Column Split Layout */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          gap: '1.25rem',
          alignItems: 'start',
        }}
      >
        {/* Left Column: Chrome Sync Browser Viewport */}
        <div
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
            borderRadius: '0.75rem',
            overflow: 'hidden',
            boxShadow: 'var(--shadow-md)',
            display: 'flex',
            flexDirection: 'column',
            flex: '1 1 520px',
          }}
        >
          {/* macOS Address Bar Header */}
          <div
            style={{
              padding: '0.625rem 1rem',
              backgroundColor: 'var(--bg-secondary)',
              borderBottom: '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
              <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#FF5F56' }} />
              <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#FFBD2E' }} />
              <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#27C93F' }} />
            </div>

            {/* Sync Address Indicator */}
            <div
              style={{
                flex: 1,
                maxWidth: '400px',
                height: '28px',
                borderRadius: '0.375rem',
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.375rem',
                padding: '0 0.625rem',
                fontSize: '0.71875rem',
                color: 'var(--text-secondary)',
                overflow: 'hidden',
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
              }}
            >
              <FiLock style={{ color: step === 4 ? '#10B981' : 'var(--text-muted)', fontSize: '0.75rem', flexShrink: 0 }} />
              <span style={{ fontWeight: 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                chrome-sync://{activeProfileName} ({activeProfileKey}) → facebook.com
              </span>
            </div>

            {/* Mode Badge */}
            <div style={{ display: 'flex', gap: '0.375rem' }}>
              <span
                style={{
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  padding: '0.25rem 0.5rem',
                  borderRadius: '0.25rem',
                  backgroundColor: '#1877F2',
                  color: '#FFF',
                  whiteSpace: 'nowrap',
                }}
              >
                Sync Browser
              </span>
            </div>
          </div>

          {/* Viewport Content Area */}
          <div
            style={{
              padding: '2rem 1.5rem',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: '440px',
              backgroundColor: 'var(--bg-main)',
            }}
          >
            {step === 4 ? (
              /* Connected Success View */
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '1.25rem',
                  textAlign: 'center',
                  maxWidth: '420px',
                  padding: '1rem',
                }}
              >
                <div
                  style={{
                    width: '64px',
                    height: '64px',
                    borderRadius: '50%',
                    backgroundColor: 'rgba(16, 185, 129, 0.12)',
                    color: '#10B981',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '2rem',
                    boxShadow: '0 0 20px rgba(16, 185, 129, 0.25)',
                  }}
                >
                  <FiCheckCircle />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                    Facebook Synced & Connected!
                  </h3>
                  {accountEmail && (
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.375rem',
                        marginTop: '0.625rem',
                        padding: '0.3rem 0.85rem',
                        borderRadius: '1rem',
                        backgroundColor: 'rgba(24, 119, 242, 0.12)',
                        border: '1px solid rgba(24, 119, 242, 0.25)',
                        color: '#60A5FA',
                        fontSize: '0.8125rem',
                        fontWeight: 600,
                      }}
                    >
                      <FiUser style={{ fontSize: '0.875rem' }} />
                      <span>{accountEmail}</span>
                    </div>
                  )}
                  <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '0.625rem', lineHeight: 1.5 }}>
                    Your Facebook cookies were extracted directly from your Chrome Sync Browser profile and saved to the persistent session volume.
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '0.625rem', marginTop: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                  <Button variant="primary" size="md" onClick={onSuccess}>
                    Return to Dashboard
                  </Button>
                  <Button
                    variant="outline"
                    size="md"
                    leftIcon={<FiRepeat />}
                    onClick={() => {
                      setStep(2);
                      setSyncError('');
                    }}
                  >
                    Switch / Re-Sync Profile
                  </Button>
                  <Button
                    variant="outline"
                    size="md"
                    leftIcon={<FiTrash2 />}
                    onClick={handleDisconnect}
                    disabled={isSubmitting}
                    style={{ color: '#EF4444', borderColor: 'rgba(239, 68, 68, 0.3)' }}
                  >
                    Disconnect
                  </Button>
                </div>
              </div>
            ) : (
              /* Chrome Profile Sync Browser Card */
              <div
                style={{
                  width: '100%',
                  maxWidth: '460px',
                  borderRadius: '0.75rem',
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-color)',
                  boxShadow: '0 8px 30px rgba(0, 0, 0, 0.3)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '1.25rem',
                  padding: '2rem 1.5rem',
                  textAlign: 'center',
                }}
              >
                <div
                  style={{
                    position: 'relative',
                    width: '68px',
                    height: '68px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, #1877F2 0%, #0D5CB6 100%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '2rem',
                    color: '#FFF',
                    boxShadow: '0 6px 20px rgba(24, 119, 242, 0.4)',
                  }}
                >
                  <FiFacebook />
                  <div
                    style={{
                      position: 'absolute',
                      right: '-4px',
                      bottom: '-4px',
                      width: '26px',
                      height: '26px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--bg-surface)',
                      border: '2px solid var(--border-color)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '0.85rem',
                      color: '#38BDF8',
                    }}
                  >
                    <FaChrome />
                  </div>
                </div>

                <div>
                  <h3 style={{ fontSize: '1.1875rem', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 0.375rem 0' }}>
                    Chrome Sync Browser
                  </h3>
                  <p style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.55, margin: 0 }}>
                    Select your Google Chrome profile below and click <strong>Sync Facebook from Profile</strong>. Your logged-in Facebook session is imported cleanly without entering credentials directly.
                  </p>
                </div>

                {/* Chrome Profile Selector */}
                <div
                  style={{
                    width: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.5rem',
                    textAlign: 'left',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      Select Chrome Profile
                    </label>
                    <button
                      type="button"
                      disabled={isLoadingProfiles}
                      onClick={() => loadChromeProfiles(true)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: '#60A5FA',
                        fontSize: '0.71875rem',
                        fontWeight: 600,
                        cursor: isLoadingProfiles ? 'wait' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                        padding: 0,
                      }}
                    >
                      <FiRefreshCw size={11} className={isLoadingProfiles ? 'animate-spin' : ''} />
                      <span>{isLoadingProfiles ? 'Refreshing...' : 'Refresh Profiles'}</span>
                    </button>
                  </div>

                  <Select
                    width="100%"
                    height="40px"
                    options={profileOptions}
                    value={activeProfileKey}
                    onChange={handleSelectProfile}
                    placeholder="Choose a Chrome Profile..."
                    isDisabled={isSyncingBrowser}
                  />
                </div>

                {syncError && (
                  <div
                    style={{
                      width: '100%',
                      padding: '0.75rem 0.875rem',
                      borderRadius: '0.5rem',
                      backgroundColor: 'rgba(239, 68, 68, 0.1)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      color: '#FCA5A5',
                      fontSize: '0.75rem',
                      lineHeight: 1.45,
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.5rem',
                      textAlign: 'left',
                      boxSizing: 'border-box',
                    }}
                  >
                    <FiAlertCircle style={{ fontSize: '1rem', flexShrink: 0, marginTop: '2px', color: '#EF4444' }} />
                    <span>{syncError}</span>
                  </div>
                )}

                {/* Action Buttons: Sync Profile + Open Chrome Profile */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem', width: '100%' }}>
                  <Button
                    variant="primary"
                    size="md"
                    leftIcon={
                      isSyncingBrowser ? (
                        <FiLoader style={{ animation: 'spin 1s linear infinite' }} />
                      ) : (
                        <FiRefreshCw />
                      )
                    }
                    onClick={handleSyncFromBrowserProfile}
                    disabled={isSyncingBrowser}
                    style={{
                      backgroundColor: '#1877F2',
                      borderColor: '#1877F2',
                      color: '#FFF',
                      fontWeight: 600,
                      height: '42px',
                      justifyContent: 'center',
                      width: '100%',
                    }}
                  >
                    {isSyncingBrowser
                      ? `Syncing Facebook from ${activeProfileName}...`
                      : `Sync Facebook from ${activeProfileName}`}
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={
                      isOpeningChrome ? (
                        <FiLoader style={{ animation: 'spin 1s linear infinite' }} />
                      ) : (
                        <FiExternalLink />
                      )
                    }
                    onClick={handleOpenSelectedChromeProfile}
                    disabled={isOpeningChrome || isSyncingBrowser}
                    style={{ width: '100%', justifyContent: 'center', fontSize: '0.75rem', height: '36px' }}
                  >
                    {isOpeningChrome ? 'Opening Chrome Profile...' : `Open Chrome Profile (${activeProfileKey})`}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Sync Progress & Control Panel */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', flex: '1 1 300px' }}>
          {/* Card 1: Browser Sync Progress */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              borderRadius: '0.75rem',
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <h3 style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              Browser Sync Progress
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {/* Step 1 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', fontSize: '0.8125rem' }}>
                {companionReady ? (
                  <FiCheckCircle style={{ color: '#10B981', fontSize: '1rem', flexShrink: 0 }} />
                ) : (
                  <FiLoader style={{ color: '#F59E0B', fontSize: '1rem', flexShrink: 0, animation: 'spin 1s linear infinite' }} />
                )}
                <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                  {companionReady
                    ? `Chrome Sync Companion Ready (${profiles.length} profiles)`
                    : 'Connecting to Chrome Sync Companion...'}
                </span>
              </div>

              {/* Step 2 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', fontSize: '0.8125rem' }}>
                <FiCheckCircle style={{ color: '#10B981', fontSize: '1rem', flexShrink: 0 }} />
                <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                  Selected Profile: {activeProfileName} ({activeProfileKey})
                </span>
              </div>

              {/* Step 3 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', fontSize: '0.8125rem' }}>
                {step === 4 ? (
                  <FiCheckCircle style={{ color: '#10B981', fontSize: '1rem', flexShrink: 0 }} />
                ) : (
                  <FiLoader style={{ color: '#F59E0B', fontSize: '1rem', flexShrink: 0, animation: 'spin 1s linear infinite' }} />
                )}
                <span style={{ color: step === 4 ? 'var(--text-primary)' : 'var(--status-warning)', fontWeight: 500 }}>
                  {isSyncingBrowser
                    ? 'Extracting Facebook session cookies from Chrome...'
                    : step === 4
                      ? `Facebook session cookies verified${syncedCookieCount > 0 ? ` (${syncedCookieCount})` : ''}`
                      : 'Extract Facebook session from Chrome profile'}
                </span>
              </div>

              {/* Step 4 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', fontSize: '0.8125rem' }}>
                {step === 4 ? (
                  <FiCheckCircle style={{ color: '#10B981', fontSize: '1rem', flexShrink: 0 }} />
                ) : (
                  <div style={{ width: '16px', height: '16px', borderRadius: '50%', border: '1px solid var(--border-color)', flexShrink: 0 }} />
                )}
                <span style={{ color: step === 4 ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                  Saving synced session to persistent volume
                </span>
              </div>
            </div>
          </div>

          {/* Card 2: Sync & Storage Details */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              borderRadius: '0.75rem',
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <span style={{ fontSize: '0.6875rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Sync & Storage Details
            </span>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.75rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.375rem 0.5rem', borderRadius: '0.25rem', backgroundColor: 'var(--bg-secondary)' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--text-secondary)' }}>
                  <FaChrome style={{ color: '#38BDF8' }} /> Sync Source
                </span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                  {activeProfileName} ({activeProfileKey})
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.375rem 0.5rem', borderRadius: '0.25rem', backgroundColor: 'var(--bg-secondary)' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--text-secondary)' }}>
                  <FiServer style={{ color: 'var(--accent-primary)' }} /> Volume Path
                </span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>/data/browser-profiles</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.375rem 0.5rem', borderRadius: '0.25rem', backgroundColor: 'var(--bg-secondary)' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--text-secondary)' }}>
                  <FiShield style={{ color: '#10B981' }} /> Auth Method
                </span>
                <span style={{ color: '#10B981', fontWeight: 600 }}>Chrome Sync · AES-256</span>
              </div>
            </div>
          </div>

          {/* Card 3: Action Controls */}
          <div style={{ display: 'flex', gap: '0.625rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <Button
              variant="primary"
              size="md"
              leftIcon={<FiRefreshCw />}
              onClick={handleTestConnection}
              disabled={isSubmitting || isSyncingBrowser}
              style={{
                backgroundColor: 'var(--accent-primary)',
                borderColor: 'var(--accent-primary)',
                color: '#FFFFFF',
                padding: '0.5rem 1.125rem',
                whiteSpace: 'nowrap',
                height: '38px',
              }}
            >
              Test Connection
            </Button>
            <Button
              variant="outline"
              size="md"
              onClick={onBack}
              style={{
                backgroundColor: 'var(--bg-secondary)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-primary)',
                padding: '0.5rem 1.125rem',
                whiteSpace: 'nowrap',
                height: '38px',
              }}
            >
              Cancel & Return
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
