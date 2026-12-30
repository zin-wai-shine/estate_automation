import { useEffect, useState } from 'react';
import { apiUrl, isLocalClientHost } from './apiClient';
import {
  fetchBrowserProfiles,
  formatBrowserProfileOptionLabel,
  openBrowserProfile,
  openBrowserTab,
} from '../features/browser-processing/browserAutomationService';
import type { BrowserProfile } from '../features/browser-processing/types';

export type BrowserProfileSourceMode = 'existing' | 'current';

export interface SyncedSocialProfileSummary {
  profile_key: string;
  profile_name: string;
  account_display_name: string;
  c_user: string;
  cookie_count?: number;
  synced_at?: string;
}

export interface GlobalBrowserSyncConfig {
  defaultProfileKey: string;
  defaultProfileName: string;
  activeFbProfileKey: string;
  syncedProfiles: SyncedSocialProfileSummary[];
  browserSyncDisabled?: boolean;
}

export const BROWSER_SYNC_CONFIG_EVENT = 'ea_browser_sync_config_changed';
export const BROWSER_SYNC_DISABLED_EVENT = 'ea_browser_sync_disabled_changed';
const CACHE_STORAGE_KEY = 'ea_default_browser_profile_v1';

let cachedBrowserSyncDisabled: boolean | null = null;
let pendingDisabledProbe: Promise<boolean> | null = null;

export function getCachedBrowserSyncDisabled(): boolean {
  return cachedBrowserSyncDisabled === true;
}

export function setCachedBrowserSyncDisabled(disabled: boolean): void {
  if (cachedBrowserSyncDisabled === disabled) return;
  cachedBrowserSyncDisabled = disabled;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BROWSER_SYNC_DISABLED_EVENT, { detail: disabled }));
  }
}

export async function probeBrowserSyncDisabled(): Promise<boolean> {
  if (cachedBrowserSyncDisabled !== null) return cachedBrowserSyncDisabled;
  if (!pendingDisabledProbe) {
    pendingDisabledProbe = fetch(apiUrl('/api/browser/sync-config'))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const disabled = Boolean(d?.browser_sync_disabled);
        setCachedBrowserSyncDisabled(disabled);
        return disabled;
      })
      .catch(() => false)
      .finally(() => {
        pendingDisabledProbe = null;
      });
  }
  return pendingDisabledProbe;
}

export function useBrowserSyncDisabled(): boolean {
  const [disabled, setDisabled] = useState<boolean>(() => getCachedBrowserSyncDisabled());

  useEffect(() => {
    let active = true;
    const onChanged = (e: Event) => {
      const val = Boolean((e as CustomEvent<boolean>).detail);
      if (active) setDisabled(val);
    };
    window.addEventListener(BROWSER_SYNC_DISABLED_EVENT, onChanged);
    if (cachedBrowserSyncDisabled === null) {
      void probeBrowserSyncDisabled().then((val) => {
        if (active) setDisabled(val);
      });
    } else {
      setDisabled(cachedBrowserSyncDisabled);
    }
    return () => {
      active = false;
      window.removeEventListener(BROWSER_SYNC_DISABLED_EVENT, onChanged);
    };
  }, []);

  return disabled;
}

const EMPTY_CONFIG: GlobalBrowserSyncConfig = {
  defaultProfileKey: '',
  defaultProfileName: '',
  activeFbProfileKey: '',
  syncedProfiles: [],
  browserSyncDisabled: false,
};

export function getCachedDefaultBrowserProfile(): { profileKey: string; profileName: string } {
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        profileKey: String(parsed?.profileKey || '').trim(),
        profileName: String(parsed?.profileName || '').trim(),
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return { profileKey: '', profileName: '' };
}

function writeCachedDefaultBrowserProfile(profileKey: string, profileName: string): void {
  try {
    localStorage.setItem(
      CACHE_STORAGE_KEY,
      JSON.stringify({
        profileKey: String(profileKey || '').trim(),
        profileName: String(profileName || '').trim(),
      })
    );
  } catch {
    // Ignore storage write errors
  }
}

let _syncBundleCache: {
  data: { config: GlobalBrowserSyncConfig; profiles: BrowserProfile[] };
  fetchedAt: number;
} | null = null;
let _syncBundleInFlight: Promise<{
  config: GlobalBrowserSyncConfig;
  profiles: BrowserProfile[];
}> | null = null;
const SYNC_BUNDLE_CACHE_TTL_MS = 10_000;

export function dispatchBrowserSyncChanged(config: GlobalBrowserSyncConfig): void {
  _syncBundleCache = null;
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(BROWSER_SYNC_CONFIG_EVENT, { detail: config }));
}

export async function fetchGlobalBrowserSyncConfig(force = false): Promise<{
  config: GlobalBrowserSyncConfig;
  profiles: BrowserProfile[];
}> {
  if (!force && _syncBundleCache && Date.now() - _syncBundleCache.fetchedAt < SYNC_BUNDLE_CACHE_TTL_MS) {
    return _syncBundleCache.data;
  }
  if (!force && _syncBundleInFlight) {
    return _syncBundleInFlight;
  }

  const req = (async () => {
    const [profilesRes, syncCfgRes] = await Promise.all([
      fetchBrowserProfiles().catch(() => [] as BrowserProfile[]),
      fetch(apiUrl('/api/browser/sync-config'))
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    if (syncCfgRes?.browser_sync_disabled) {
      setCachedBrowserSyncDisabled(true);
      const disabledResult = {
        config: {
          defaultProfileKey: '',
          defaultProfileName: '',
          activeFbProfileKey: '',
          syncedProfiles: [],
          browserSyncDisabled: true,
        },
        profiles: [],
      };
      _syncBundleCache = { data: disabledResult, fetchedAt: Date.now() };
      return disabledResult;
    }
    setCachedBrowserSyncDisabled(false);

    const cached = getCachedDefaultBrowserProfile();
    let defaultProfileKey = String(syncCfgRes?.default_profile_key || cached.profileKey || '').trim();
    let defaultProfileName = String(syncCfgRes?.default_profile_name || cached.profileName || '').trim();
    const activeFbProfileKey = String(syncCfgRes?.active_fb_profile_key || '').trim();
    const syncedProfiles: SyncedSocialProfileSummary[] = Array.isArray(syncCfgRes?.synced_profiles)
      ? syncCfgRes.synced_profiles
      : [];

    if (!defaultProfileKey && syncedProfiles.length > 0) {
      defaultProfileKey = syncedProfiles[0].profile_key;
      defaultProfileName = syncedProfiles[0].profile_name || syncedProfiles[0].profile_key;
    } else if (!defaultProfileKey && profilesRes.length > 0) {
      defaultProfileKey = profilesRes[0].profile_key;
      defaultProfileName = profilesRes[0].display_name || profilesRes[0].profile_key;
    }

    if (defaultProfileKey) {
      const matched = profilesRes.find((p) => p.profile_key === defaultProfileKey);
      const syncedMatch = syncedProfiles.find((s) => s.profile_key === defaultProfileKey);
      const richerName = matched?.display_name || syncedMatch?.profile_name || '';
      if (!defaultProfileName || defaultProfileName.toLowerCase() === defaultProfileKey.toLowerCase()) {
        defaultProfileName = richerName || defaultProfileName || defaultProfileKey;
      }
    }

    if (defaultProfileKey) {
      writeCachedDefaultBrowserProfile(defaultProfileKey, defaultProfileName || defaultProfileKey);
    }

    const result = {
      config: {
        defaultProfileKey,
        defaultProfileName: defaultProfileName || defaultProfileKey,
        activeFbProfileKey,
        syncedProfiles,
      },
      profiles: profilesRes,
    };
    _syncBundleCache = { data: result, fetchedAt: Date.now() };
    return result;
  })().finally(() => {
    if (_syncBundleInFlight === req) _syncBundleInFlight = null;
  });

  _syncBundleInFlight = req;
  return req;
}

export async function saveGlobalDefaultBrowserProfile(
  profileKey: string,
  profileName: string
): Promise<{ ok: boolean; config: GlobalBrowserSyncConfig; message?: string }> {
  const key = String(profileKey || '').trim();
  const name = String(profileName || key).trim();
  if (!key) {
    return { ok: false, config: EMPTY_CONFIG, message: 'Profile key is required' };
  }

  writeCachedDefaultBrowserProfile(key, name);

  let updatedOk = false;
  let message = '';
  try {
    const res = await fetch(apiUrl('/api/browser/sync-config'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        default_profile_key: key,
        default_profile_name: name,
      }),
    });
    const data = await res.json().catch(() => null);
    updatedOk = Boolean(res.ok && data?.status === 'success');
    if (!updatedOk) message = data?.message || 'Failed to save default profile';
  } catch (err: any) {
    message = err?.message || 'Could not reach backend sync-config';
  }

  const preCfg = await fetchGlobalBrowserSyncConfig().catch(() => null);
  const hasServerSynced = Boolean(
    preCfg?.config?.syncedProfiles?.some(
      (s) => s.profile_key.toLowerCase() === key.toLowerCase()
    )
  );
  if (hasServerSynced) {
    await fetch(apiUrl('/api/social/facebook/browser/switch-synced'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile_key: key }),
    }).catch(() => null);
  }

  const { config } = await fetchGlobalBrowserSyncConfig();
  const nextConfig: GlobalBrowserSyncConfig = {
    ...config,
    defaultProfileKey: config.defaultProfileKey || key,
    defaultProfileName: config.defaultProfileName || name,
  };
  dispatchBrowserSyncChanged(nextConfig);

  return { ok: updatedOk || Boolean(nextConfig.defaultProfileKey), config: nextConfig, message };
}

export interface SyncSessionParams {
  profileKey: string;
  profileName?: string;
  email?: string;
  targetUrl?: string;
}

export interface SyncSessionResult {
  ok: boolean;
  msg: string;
  cookieCount?: number;
  cUser?: string;
  accountName?: string;
  syncedProfiles?: SyncedSocialProfileSummary[];
  needsLoginInBrowser?: boolean;
}

export interface InAppFacebookStatus {
  ok: boolean;
  connected: boolean;
  cUser: string;
  iUser?: string;
  partition?: string;
  error?: string;
}

export async function getInAppFacebookStatus(profileKey?: string): Promise<InAppFacebookStatus | null> {
  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  if (!bridge?.insiteFbGetStatus) return null;
  try {
    return await bridge.insiteFbGetStatus(profileKey || getCachedDefaultBrowserProfile().profileKey || 'default');
  } catch {
    return null;
  }
}

export async function getAllInAppFacebookStatuses(
  profileKeys: string[]
): Promise<Record<string, InAppFacebookStatus> | null> {
  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  if (!bridge) return null;
  try {
    if (bridge.insiteFbGetAllStatuses) {
      const res = await bridge.insiteFbGetAllStatuses(profileKeys);
      if (res?.ok && res.accounts) return res.accounts;
    }
    if (bridge.insiteFbGetStatus) {
      const out: Record<string, InAppFacebookStatus> = {};
      for (const pk of profileKeys) {
        const st = await bridge.insiteFbGetStatus(pk).catch(() => null);
        if (st) out[pk] = st;
      }
      return out;
    }
  } catch {}
  return null;
}

export async function openInAppFacebookLogin(
  profileKey: string,
  profileName?: string
): Promise<InAppFacebookStatus> {
  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  if (!bridge?.insiteFbOpenLogin) {
    return { ok: false, connected: false, cUser: '', error: 'Bave Desktop app required for native In-App Facebook login.' };
  }
  return await bridge.insiteFbOpenLogin({
    profileKey: profileKey || 'default',
    profileName: profileName || profileKey || 'default',
  });
}

export async function logoutInAppFacebook(profileKey?: string): Promise<{ ok: boolean }> {
  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  if (!bridge?.insiteFbLogout) return { ok: false };
  return await bridge.insiteFbLogout(profileKey || getCachedDefaultBrowserProfile().profileKey || 'default');
}

/**
 * Syncs workflow browser cookies (ChatGPT, TikTok, etc.) across Electron Insite & local Mac Companion (:9224).
 * Facebook cookies are excluded so Facebook stays natively signed in inside Electron's own persistent partition.
 */
export async function syncProfileSessionUnified(
  params: SyncSessionParams
): Promise<SyncSessionResult> {
  const profileKey = String(params.profileKey || '').trim() || 'Default';
  const profileName = String(params.profileName || profileKey).trim();
  const rawTarget = String(params.targetUrl || 'https://chatgpt.com/').trim();
  const targetUrl = /facebook\.com/i.test(rawTarget) ? 'https://chatgpt.com/' : rawTarget;
  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;

  try {
    let allCookies: any[] = [];
    let electronSyncedCount = 0;

    if (bridge?.insiteTabsSyncCookies) {
      const res = await bridge.insiteTabsSyncCookies({
        profileKey,
        profileName,
        targetUrl,
      });
      if (!res?.ok) {
        return {
          ok: false,
          msg: res?.error || 'Could not sync cookies from Chrome profile in Electron',
        };
      }
      if (Array.isArray(res.cookies)) {
        allCookies = res.cookies;
      }
      electronSyncedCount = Number(res.count || 0);
      // Electron already completed the companion sync and applied cookies into its partition — do not trigger a duplicate Chrome sync popup!
      if (electronSyncedCount > 0 && allCookies.length === 0) {
        const { config } = await fetchGlobalBrowserSyncConfig(true);
        dispatchBrowserSyncChanged(config);
        return {
          ok: true,
          msg: `Synced ${electronSyncedCount} ChatGPT/TikTok workflow cookies (${profileName}) ✓`,
          cookieCount: electronSyncedCount,
        };
      }
    }

    if (allCookies.length === 0 && isLocalClientHost()) {
      const compRes = await fetch('http://127.0.0.1:9224/sync-profile-cookies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileKey,
          profileName,
          targetUrl,
        }),
      }).catch(() => null);
      const compData = await compRes?.json().catch(() => null);
      if (compData?.ok && Array.isArray(compData.cookies)) {
        allCookies = compData.cookies;
      } else if (!bridge?.insiteTabsSyncCookies && compData?.error) {
        return { ok: false, msg: compData.error };
      }

      if (allCookies.length === 0) {
        const pcRes = await fetch(
          `http://127.0.0.1:9224/profile-cookies?profileKey=${encodeURIComponent(profileKey)}&profileName=${encodeURIComponent(profileName)}`
        ).catch(() => null);
        const pcData = await pcRes?.json().catch(() => null);
        if (Array.isArray(pcData?.cookies)) {
          allCookies = pcData.cookies;
        }
      }
    }

    const workflowCookies = allCookies.filter((c: any) => {
      const dom = String(c?.domain || '').toLowerCase();
      return !dom.includes('facebook.com') && !dom.includes('messenger.com') && !dom.includes('fbcdn.net');
    });

    if (workflowCookies.length > 0) {
      const { config } = await fetchGlobalBrowserSyncConfig();
      dispatchBrowserSyncChanged(config);
      return {
        ok: true,
        msg: `Synced ${workflowCookies.length} ChatGPT/TikTok workflow cookies (${profileName}) ✓`,
        cookieCount: workflowCookies.length,
      };
    }

    return {
      ok: false,
      msg: `No ChatGPT or TikTok cookies found in "${profileName}" (${profileKey}).`,
    };
  } catch (err: any) {
    return {
      ok: false,
      msg: err?.message || 'Profile sync failed',
    };
  }
}

export async function openProfileUnified(params: {
  profileId?: number;
  profileKey: string;
  targetUrl?: string;
}): Promise<{ ok: boolean; msg: string }> {
  const profileKey = String(params.profileKey || 'Default').trim();
  const targetUrl = String(params.targetUrl || '').trim();
  if (!isLocalClientHost()) {
    try {
      const res = await fetch(apiUrl('/api/mobile/worker/exec'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: '/insite/profile/open',
          payload: { profileKey, url: targetUrl || 'https://www.facebook.com/' },
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success !== false) {
        return { ok: true, msg: `Opened "${profileKey}" in Cloud Browser` };
      }
      return { ok: false, msg: data?.error || 'Could not open profile in Cloud Browser' };
    } catch (err: any) {
      return { ok: false, msg: err?.message || 'Failed to open Cloud Browser profile' };
    }
  }

  if (targetUrl) {
    const res = await openBrowserTab(params.profileId || 0, targetUrl, profileKey);
    return { ok: res.success, msg: res.message || (res.success ? 'Opened profile tab' : 'Failed to open profile') };
  }
  const res = await openBrowserProfile(params.profileId || 0, profileKey);
  return { ok: res.success, msg: res.message || (res.success ? 'Opened Chrome profile' : 'Failed to open profile') };
}

export interface EffectiveProfileInput {
  sourceMode?: BrowserProfileSourceMode;
  existingProfileKey?: string;
  existingProfileName?: string;
  currentProfileKey?: string;
  currentProfileName?: string;
  defaultProfileKey?: string;
  defaultProfileName?: string;
  profilesList?: BrowserProfile[];
  syncedProfiles?: SyncedSocialProfileSummary[];
  fallbackProfileKey?: string;
}

/**
 * Resolves the effective profile key & display name for any workflow node, supporting
 * shared "Existing Synced Profile" (Settings default or picked synced profile) vs "Current Process" overrides.
 */
export function resolveEffectiveNodeProfile(input: EffectiveProfileInput): {
  mode: BrowserProfileSourceMode;
  profileKey: string;
  profileName: string;
  isUsingSettingsDefault: boolean;
  isSynced: boolean;
} {
  const {
    sourceMode,
    existingProfileKey,
    existingProfileName,
    currentProfileKey,
    currentProfileName,
    defaultProfileKey,
    defaultProfileName,
    profilesList = [],
    syncedProfiles = [],
    fallbackProfileKey = 'Profile 14',
  } = input;

  const hasExplicitCurrent = Boolean(String(currentProfileKey || '').trim());
  const effectiveMode: BrowserProfileSourceMode =
    sourceMode === 'current' || sourceMode === 'existing'
      ? sourceMode
      : hasExplicitCurrent
        ? 'current'
        : 'existing';

  const lookupName = (key: string, explicitName?: string): string => {
    const cleanExplicit = String(explicitName || '').trim();
    if (cleanExplicit && cleanExplicit !== key) return cleanExplicit;
    const matchedProf = profilesList.find((p) => p.profile_key === key);
    if (matchedProf?.display_name) return matchedProf.display_name;
    const matchedSync = syncedProfiles.find((s) => s.profile_key === key);
    if (matchedSync?.profile_name) return matchedSync.profile_name;
    return cleanExplicit || key;
  };

  if (effectiveMode === 'current') {
    const key =
      String(currentProfileKey || '').trim() ||
      String(defaultProfileKey || '').trim() ||
      profilesList[0]?.profile_key ||
      fallbackProfileKey;
    const name = lookupName(key, currentProfileName);
    const isSynced = syncedProfiles.some((s) => s.profile_key === key);
    return {
      mode: 'current',
      profileKey: key,
      profileName: name,
      isUsingSettingsDefault: false,
      isSynced,
    };
  }

  const pickedExisting = String(existingProfileKey || '').trim();
  const useDefault = !pickedExisting || pickedExisting === '__default__';
  const resolvedKey = useDefault
    ? String(defaultProfileKey || '').trim() ||
    syncedProfiles[0]?.profile_key ||
    profilesList[0]?.profile_key ||
    fallbackProfileKey
    : pickedExisting;
  const resolvedName = useDefault
    ? lookupName(resolvedKey, defaultProfileName)
    : lookupName(resolvedKey, existingProfileName);

  const isSynced = syncedProfiles.some((s) => s.profile_key === resolvedKey);

  return {
    mode: 'existing',
    profileKey: resolvedKey,
    profileName: resolvedName,
    isUsingSettingsDefault: useDefault,
    isSynced,
  };
}

export interface ProfileRichSelectOption {
  value: string;
  label: string;
  subLabel?: string;
  badge?: string;
  badgeTone?: 'green' | 'blue' | 'gray';
}

export function buildProfileSelectOptions(
  profilesList: BrowserProfile[],
  syncedProfiles: SyncedSocialProfileSummary[]
): ProfileRichSelectOption[] {
  const seen = new Set<string>();
  const opts: ProfileRichSelectOption[] = [];

  for (const p of profilesList) {
    if (!p?.profile_key || seen.has(p.profile_key)) continue;
    seen.add(p.profile_key);
    const synced = syncedProfiles.find((s) => s.profile_key === p.profile_key);
    const title = String(p.display_name || p.profile_key || '').trim();
    const email = String(p.email || '').trim();
    const subParts: string[] = [];
    if (p.profile_key && p.profile_key.toLowerCase() !== title.toLowerCase()) {
      subParts.push(p.profile_key);
    }
    if (email && email.toLowerCase() !== title.toLowerCase()) {
      subParts.push(email);
    }
    if (synced?.c_user && !email) {
      subParts.push(`FB #${synced.c_user}`);
    }
    opts.push({
      value: p.profile_key,
      label:
        p.profile_key.toLowerCase() !== title.toLowerCase()
          ? `${title} (${p.profile_key})`
          : formatBrowserProfileOptionLabel(p),
      subLabel: subParts.join(' · ') || p.profile_key,
      badge: synced ? 'Synced' : undefined,
      badgeTone: synced ? 'green' : undefined,
    });
  }

  for (const s of syncedProfiles) {
    if (!s?.profile_key || seen.has(s.profile_key)) continue;
    seen.add(s.profile_key);
    const title = String(s.profile_name || s.profile_key || '').trim();
    const base = s.profile_name && s.profile_name !== s.profile_key
      ? `${s.profile_name} (${s.profile_key})`
      : s.profile_key;
    opts.push({
      value: s.profile_key,
      label: base,
      subLabel: s.c_user ? `${s.profile_key} · FB #${s.c_user}` : s.profile_key,
      badge: 'Synced',
      badgeTone: 'green',
    });
  }

  return opts;
}
