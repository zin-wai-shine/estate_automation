import React, { useState, useEffect, useCallback } from 'react';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Select } from '../../components/ui/Select';
import { apiUrl, isLocalClientHost } from '../../services/apiClient';
import {
  getAllInAppFacebookStatuses,
  getInAppFacebookStatus,
  openInAppFacebookLogin,
  logoutInAppFacebook,
} from '../../services/browserSyncService';
import {
  fetchBrowserProfiles,
  syncBrowserProfiles,
  openBrowserTab,
  formatBrowserProfileOptionLabel,
} from '../browser-processing/browserAutomationService';
import type { BrowserProfile } from '../browser-processing/types';
import { InAppFacebookLoginModal, type InAppFbOverlayResult } from './InAppFacebookLoginModal';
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
import { CloudInteractiveViewport } from '../../components/ui/CloudInteractiveViewport';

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
  const [isBrowserSyncDisabled, setIsBrowserSyncDisabled] = useState<boolean>(false);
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
  const [syncedProfiles, setSyncedProfiles] = useState<Array<{ profile_key: string; profile_name?: string; c_user?: string; account_display_name?: string; cookie_count?: number }>>([]);
  const [nativeFbByProfile, setNativeFbByProfile] = useState<Record<string, { connected: boolean; cUser: string }>>({});
  const [showCloudVnc, setShowCloudVnc] = useState<boolean>(false);
  const [fbOverlayTarget, setFbOverlayTarget] = useState<{ profileKey: string; profileName: string } | null>(null);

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
        const allMap = await getAllInAppFacebookStatuses(list.map((p) => p.profile_key));
        if (allMap) {
          const compact: Record<string, { connected: boolean; cUser: string }> = {};
          for (const [k, v] of Object.entries(allMap)) {
            compact[k] = { connected: Boolean(v?.connected), cUser: String(v?.cUser || '') };
          }
          setNativeFbByProfile(compact);
        }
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
      const res = await fetch(apiUrl('/api/social/facebook/browser/status'));
      const data = await res.json();
      if (data.browser_sync_disabled) {
        setIsBrowserSyncDisabled(true);
        setStep(2);
        return;
      }
      setIsBrowserSyncDisabled(false);
      const nativeStatus = await getInAppFacebookStatus(selectedProfileKey);
      if (nativeStatus?.ok) {
        setNativeFbByProfile((prev) => ({
          ...prev,
          [selectedProfileKey || 'Default']: { connected: Boolean(nativeStatus.connected), cUser: String(nativeStatus.cUser || '') },
        }));
        if (nativeStatus.connected) {
          setStep(4);
          setAccountEmail(`In-App Session (${selectedProfileName || selectedProfileKey || 'Default'}) · FB #${nativeStatus.cUser}`);
          setNotification('Native In-App Facebook session active (isolated on your Mac).');
        } else {
          setStep(2);
          setAccountEmail('');
        }
        return;
      }
      if (Array.isArray(data.synced_profiles)) {
        setSyncedProfiles(data.synced_profiles);
      }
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

  const handleSelectProfile = async (val: string) => {
    setSelectedProfileKey(val);
    const found = profiles.find((p) => p.profile_key === val);
    const nextName = found?.display_name || val;
    setSelectedProfileName(nextName);
    setSyncError('');
    try {
      localStorage.setItem(STORAGE_PROFILE_KEY, val);
      localStorage.setItem(STORAGE_PROFILE_NAME, nextName);
    } catch {}
    const nativeStatus = await getInAppFacebookStatus(val);
    if (nativeStatus?.ok) {
      setNativeFbByProfile((prev) => ({
        ...prev,
        [val]: { connected: Boolean(nativeStatus.connected), cUser: String(nativeStatus.cUser || '') },
      }));
      if (nativeStatus.connected) {
        setStep(4);
        setAccountEmail(`In-App Session (${nextName}) · FB #${nativeStatus.cUser}`);
        setNotification(`Active In-App account "${nextName}" (FB #${nativeStatus.cUser}).`);
      } else {
        setStep(2);
        setAccountEmail('');
      }
    }
  };

  const handleOpenSelectedChromeProfile = async () => {
    setIsOpeningChrome(true);
    setSyncError('');
    setNotification(`Opening Chrome profile "${activeProfileName}" (${activeProfileKey}) at Facebook...`);
    try {
      if (!isLocalClientHost()) {
        // Remote / Mobile browser: launch profile in VPS Cloud Browser and stream live noVNC viewport
        const cloudRes = await fetch(apiUrl('/api/mobile/worker/exec'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: '/insite/profile/open',
            payload: { profileKey: activeProfileKey, url: 'https://www.facebook.com/' },
          }),
        });
        const cloudData = await cloudRes.json().catch(() => null);
        if (cloudRes.ok && cloudData?.success !== false) {
          setShowCloudVnc(true);
          setNotification(
            `Opened "${activeProfileName}" in Cloud Browser below. Sign in to Facebook if needed, then tap "Sync Facebook from ${activeProfileName}".`
          );
        } else {
          setSyncError(cloudData?.error || 'Could not open profile in Cloud VPS Browser.');
          setNotification('');
        }
        return;
      }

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

  const handleFbOverlayComplete = (res: InAppFbOverlayResult) => {
    const target = fbOverlayTarget;
    setFbOverlayTarget(null);
    setIsSyncingBrowser(false);
    if (!target) return;
    if (res.connected && res.cUser) {
      setNativeFbByProfile((prev) => ({
        ...prev,
        [target.profileKey]: { connected: true, cUser: String(res.cUser || '') },
      }));
      setAccountEmail(`In-App Session (${target.profileName}) · FB #${res.cUser}`);
      setSyncedCookieCount(0);
      setShowCloudVnc(false);
      setStep(4);
      setSyncError('');
      setNotification(`Facebook connected natively inside Bave for "${target.profileName}" (FB #${res.cUser})!`);
    } else if (res.error) {
      setSyncError(res.error);
      setNotification('');
    } else {
      setNotification('');
    }
  };

  const handleSyncFromBrowserProfile = async () => {
    if (isSyncingBrowser) return;
    setIsSyncingBrowser(true);
    setSyncError('');
    setNotification(`Opening native In-App Facebook sign-in for "${activeProfileName}" (${activeProfileKey})...`);

    const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;

    if (bridge?.isElectron && bridge?.insiteFbOverlayOpen) {
      setFbOverlayTarget({ profileKey: activeProfileKey, profileName: activeProfileName });
      return;
    }

    try {
      // Fallback Child BrowserWindow path when overlay IPC is unavailable
      if (bridge?.isElectron && bridge?.insiteFbOpenLogin) {
        const res = await openInAppFacebookLogin(activeProfileKey, activeProfileName);
        if (res?.connected && res.cUser) {
          setNativeFbByProfile((prev) => ({
            ...prev,
            [activeProfileKey]: { connected: true, cUser: String(res.cUser || '') },
          }));
          setAccountEmail(`In-App Session (${activeProfileName}) · FB #${res.cUser}`);
          setSyncedCookieCount(0);
          setShowCloudVnc(false);
          setStep(4);
          setSyncError('');
          setNotification(`Facebook connected natively inside Bave for "${activeProfileName}" (FB #${res.cUser})!`);
        } else if (!(res as any)?.closed) {
          setSyncError(res?.error || 'Could not complete Facebook login in-app.');
          setNotification('');
        } else {
          setNotification('');
        }
        return;
      }

      let syncRes: any = null;
      let fbCookies: any[] = [];

      if (!isLocalClientHost()) {
        // Remote / Mobile path:
        // 1. Check if this profile already has a Mac-synced session saved on the server!
        const switchRes = await fetch(apiUrl('/api/social/facebook/browser/switch-synced'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profile_key: activeProfileKey }),
        }).catch(() => null);
        const switchData = await switchRes?.json().catch(() => null);
        if (switchRes?.ok && switchData?.is_connected) {
          if (Array.isArray(switchData.synced_profiles)) {
            setSyncedProfiles(switchData.synced_profiles);
          }
          setSyncedCookieCount(Number(switchData.imported_count || 0));
          setAccountEmail(switchData?.session?.account_display_name || `${activeProfileName} (${activeProfileKey})`);
          setShowCloudVnc(false);
          setStep(4);
          setSyncError('');
          setNotification(`Connected "${activeProfileName}" using your synced account on the server!`);
          return;
        }

        // 2. Inspect VPS Cloud Browser Playwright profile cookies
        const vpsRes = await fetch(apiUrl('/api/mobile/worker/exec'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: '/insite/profile/export-fb-cookies',
            payload: { profileKey: activeProfileKey },
          }),
        });
        const vpsData = await vpsRes.json().catch(() => null);
        if (vpsRes.ok && vpsData?.is_connected && Array.isArray(vpsData?.cookies)) {
          fbCookies = vpsData.cookies;
        }

        // Optional desktop fallback if viewing remote domain on Mac Chrome with local Companion running
        const isMobileUA = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
        if (fbCookies.length === 0 && !isMobileUA) {
          try {
            const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timer = ctrl ? setTimeout(() => ctrl.abort(), 1800) : null;
            const compRes = await fetch('http://127.0.0.1:9224/sync-profile-cookies', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                profileKey: activeProfileKey,
                profileName: activeProfileName,
                targetUrl: 'https://www.facebook.com/',
              }),
              signal: ctrl?.signal,
            }).catch(() => null);
            if (timer) clearTimeout(timer);
            const compData = await compRes?.json().catch(() => null);
            if (compData?.ok && Array.isArray(compData?.cookies)) {
              fbCookies = compData.cookies.filter((c: any) => {
                const dom = String(c?.domain || '').toLowerCase();
                return dom.includes('facebook.com') || dom.includes('messenger.com') || dom.includes('fbcdn.net');
              });
              // Persist those Mac cookies up into the VPS profile too
              if (fbCookies.length > 0) {
                await fetch(apiUrl('/api/mobile/worker/exec'), {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    endpoint: '/insite/profile/import-cookies',
                    payload: { profileKey: activeProfileKey, cookies: fbCookies },
                  }),
                }).catch(() => {});
              }
            }
          } catch {}
        }

        if (fbCookies.length === 0 || !fbCookies.some((c: any) => c?.name === 'c_user' && c?.value) || !fbCookies.some((c: any) => c?.name === 'xs' && c?.value)) {
          // Automatically open Facebook in live VPS Cloud Browser so user can sign in from phone
          setShowCloudVnc(true);
          setSyncError(
            `Profile "${activeProfileName}" is not logged in to Facebook on the VPS yet. Sign in inside the live Cloud Browser below, then tap "Sync Facebook from ${activeProfileName}".`
          );
          setNotification('');
          fetch(apiUrl('/api/mobile/worker/exec'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              endpoint: '/insite/profile/open',
              payload: { profileKey: activeProfileKey, url: 'https://www.facebook.com/' },
            }),
          }).catch(() => {});
          return;
        }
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

        if (!syncRes?.ok) {
          const errMsg = syncRes?.extensionMissing
            ? `BoltHaven Chrome extension is missing in "${activeProfileName}" (${activeProfileKey}). Path copied — open chrome://extensions → Developer mode → Load unpacked → Cmd+V, then click Sync again.`
            : syncRes?.error || 'Could not sync browser cookies from the selected Chrome profile.';
          setSyncError(errMsg);
          setNotification('');
          return;
        }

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
        fbCookies = allCookies.filter((c: any) => {
          const dom = String(c?.domain || '').toLowerCase();
          return dom.includes('facebook.com') || dom.includes('messenger.com') || dom.includes('fbcdn.net');
        });
      }

      const cUserCookie = fbCookies.find((c: any) => c?.name === 'c_user' && c?.value);
      const xsCookie = fbCookies.find((c: any) => c?.name === 'xs' && c?.value);
      const cUser = cUserCookie ? String(cUserCookie.value) : '';

      if (!cUser || !xsCookie) {
        setSyncError(
          `Chrome profile "${activeProfileName}" does not have an active Facebook login yet. Click "Open Chrome Profile", sign in to Facebook inside Chrome, and click Sync again.`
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
      const importRes = await fetch(apiUrl('/api/social/facebook/browser/import-cookies'), {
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
      if (Array.isArray(importData?.synced_profiles)) {
        setSyncedProfiles(importData.synced_profiles);
      }
      setShowCloudVnc(false);
      setStep(4);
      setSyncError('');
      setNotification(`Facebook connected from Chrome profile "${activeProfileName}" (${fbCookies.length} FB cookies synced)!`);
    } catch (err: any) {
      setSyncError(err?.message || 'Chrome profile sync failed. Ensure Mac Companion or Cloud Browser is available.');
      setNotification('');
    } finally {
      setIsSyncingBrowser(false);
    }
  };

  const handleTestConnection = async () => {
    setIsSubmitting(true);
    setSyncError('');
    setNotification('Checking native In-App Facebook session...');

    try {
      const nativeStatus = await getInAppFacebookStatus(activeProfileKey);
      if (nativeStatus?.ok) {
        setIsSubmitting(false);
        if (nativeStatus.connected) {
          setAccountEmail(`In-App Session (${activeProfileName}) · FB #${nativeStatus.cUser}`);
          setStep(4);
          setNotification(`Verified! Native In-App Facebook session is active (FB #${nativeStatus.cUser}).`);
        } else {
          setStep(2);
          setNotification('Not signed in yet. Click "Sign In to Facebook In-App" to connect inside Bave.');
        }
        return;
      }
      const res = await fetch(apiUrl('/api/social/facebook/browser/status'));
      const data = await res.json();
      setIsSubmitting(false);
      if (data.is_connected || step === 4) {
        setNotification('Facebook session is active.');
      } else {
        setNotification('Open Bave Desktop to sign in natively In-App.');
      }
    } catch {
      setIsSubmitting(false);
      setNotification(
        step === 4
          ? 'Facebook session is active.'
          : 'Could not reach session check.'
      );
    }
  };

  const handleDisconnect = async () => {
    setIsSubmitting(true);
    try {
      await logoutInAppFacebook(activeProfileKey);
      await fetch(apiUrl('/api/social/facebook/browser/disconnect'), { method: 'POST' });
    } catch {}
    setNativeFbByProfile((prev) => ({
      ...prev,
      [activeProfileKey]: { connected: false, cUser: '' },
    }));
    setIsSubmitting(false);
    setStep(2);
    setAccountEmail('');
    setSyncedCookieCount(0);
    setSyncError('');
    setNotification(`Disconnected In-App Facebook session for "${activeProfileName}".`);
  };

  const profileOptions = profiles.length > 0
    ? profiles.map((p) => {
        const st = nativeFbByProfile[p.profile_key];
        const base = formatBrowserProfileOptionLabel(p);
        return {
          value: p.profile_key,
          label: st?.connected ? `${base} · FB #${st.cUser}` : base,
        };
      })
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

        <Badge variant={isBrowserSyncDisabled ? 'default' : step === 4 ? 'success' : 'warning'} size="md">
          {isBrowserSyncDisabled ? 'DISABLED ON VPS' : step === 4 ? 'SESSION CONNECTED' : 'AWAITING SYNC'}
        </Badge>
      </div>

      {isBrowserSyncDisabled ? (
        <div
          style={{
            padding: '1.25rem',
            borderRadius: '0.875rem',
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            <FiFacebook style={{ color: '#1877F2' }} />
            <span>Disabled on Cloud VPS</span>
          </div>
          <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Facebook Browser Sync and remote Chrome sessions are turned off on this cloud VPS to protect your account. Your local Mac browser profiles and sessions remain untouched.
          </p>
        </div>
      ) : (
        <>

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
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))',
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

                  {Object.entries(nativeFbByProfile).some(([, v]) => v.connected) ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.25rem' }}>
                      <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: '#10B981' }}>
                        Signed-In In-App Facebook Accounts ({Object.values(nativeFbByProfile).filter((v) => v.connected).length}):
                      </span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                        {profiles
                          .filter((p) => nativeFbByProfile[p.profile_key]?.connected)
                          .map((p) => {
                            const st = nativeFbByProfile[p.profile_key];
                            const isCur = p.profile_key.toLowerCase() === activeProfileKey.toLowerCase();
                            return (
                              <button
                                key={p.profile_key}
                                type="button"
                                onClick={() => void handleSelectProfile(p.profile_key)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.35rem',
                                  padding: '0.3rem 0.6rem',
                                  borderRadius: '999px',
                                  fontSize: '0.72rem',
                                  fontWeight: 600,
                                  border: isCur ? '1px solid #10B981' : '1px solid rgba(16, 185, 129, 0.35)',
                                  backgroundColor: isCur ? 'rgba(16, 185, 129, 0.16)' : 'rgba(16, 185, 129, 0.07)',
                                  color: '#34D399',
                                  cursor: 'pointer',
                                }}
                              >
                                <FiCheckCircle size={12} />
                                <span>{p.display_name || p.profile_key} · FB #{st.cUser}</span>
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  ) : syncedProfiles.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.25rem' }}>
                      <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: '#10B981' }}>
                        Already Synced on Server (Ready on Phone &amp; Desktop):
                      </span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                        {syncedProfiles.map((sp) => {
                          const isCur = sp.profile_key.toLowerCase() === activeProfileKey.toLowerCase();
                          return (
                            <button
                              key={sp.profile_key}
                              type="button"
                              disabled={isSyncingBrowser}
                              onClick={async () => {
                                handleSelectProfile(sp.profile_key);
                                setIsSyncingBrowser(true);
                                setSyncError('');
                                try {
                                  const r = await fetch(apiUrl('/api/social/facebook/browser/switch-synced'), {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ profile_key: sp.profile_key }),
                                  });
                                  const d = await r.json().catch(() => null);
                                  if (r.ok && d?.is_connected) {
                                    setSyncedCookieCount(Number(d.imported_count || sp.cookie_count || 0));
                                    setAccountEmail(d?.session?.account_display_name || sp.account_display_name || sp.profile_key);
                                    setShowCloudVnc(false);
                                    setStep(4);
                                    setNotification(`Activated synced account "${sp.profile_name || sp.profile_key}" without re-syncing!`);
                                  } else {
                                    setSyncError(d?.message || 'Could not activate saved session.');
                                  }
                                } finally {
                                  setIsSyncingBrowser(false);
                                }
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.35rem',
                                padding: '0.3rem 0.6rem',
                                borderRadius: '999px',
                                fontSize: '0.72rem',
                                fontWeight: 600,
                                border: isCur ? '1px solid #10B981' : '1px solid rgba(16, 185, 129, 0.35)',
                                backgroundColor: isCur ? 'rgba(16, 185, 129, 0.16)' : 'rgba(16, 185, 129, 0.07)',
                                color: '#34D399',
                                cursor: 'pointer',
                              }}
                            >
                              <FiCheckCircle size={12} />
                              <span>{sp.account_display_name || sp.profile_name || sp.profile_key}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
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
                      ? `Waiting for In-App Sign In (${activeProfileName})...`
                      : `Sign In to Facebook In-App (${activeProfileName})`}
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

                {showCloudVnc && !isLocalClientHost() && (
                  <div
                    style={{
                      width: '100%',
                      marginTop: '0.5rem',
                      borderRadius: '0.625rem',
                      overflow: 'hidden',
                      border: '1px solid var(--border-color)',
                      backgroundColor: '#0B0F17',
                      textAlign: 'left',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0.5rem 0.75rem',
                        backgroundColor: 'var(--bg-secondary)',
                        borderBottom: '1px solid var(--border-color)',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                      }}
                    >
                      <span>Live Cloud Browser ({activeProfileKey})</span>
                      <button
                        type="button"
                        onClick={() => setShowCloudVnc(false)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--text-muted)',
                          fontSize: '0.75rem',
                          cursor: 'pointer',
                        }}
                      >
                        Hide
                      </button>
                    </div>
                    <CloudInteractiveViewport
                      profileKey={activeProfileKey}
                      active={showCloudVnc}
                      style={{ height: '380px' }}
                    />
                  </div>
                )}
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
      </>
      )}

      {fbOverlayTarget && (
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
