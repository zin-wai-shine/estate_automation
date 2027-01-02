import React, { useEffect, useState } from 'react';
import {
  FiPlus,
  FiTrash2,
  FiArrowUp,
  FiArrowDown,
  FiPlay,
  FiRefreshCw,
  FiLogOut,
  FiExternalLink,
  FiCheckCircle,
  FiAlertCircle,
  FiSend,
  FiMonitor,
  FiCopy,
  FiCheck,
  FiSquare,
  FiList,
  FiSearch,
  FiUser,
  FiFlag,
  FiLayers,
} from 'react-icons/fi';
import { FaFacebook } from 'react-icons/fa';
import { CustomDropdown } from '../../components/ui/CustomDropdown';
import { EditableDescriptionBox, resolveEndDescriptionOverride } from './EditableDescriptionBox';
import { Select } from '../../components/ui/Select';
import {
  type BrowserProfile,
} from '../browser-processing/browserAutomationService';
import { SyncedBrowserProfileControl } from '../browser-processing/SyncedBrowserProfileControl';
import {
  BROWSER_SYNC_CONFIG_EVENT,
  fetchGlobalBrowserSyncConfig,
  resolveEffectiveNodeProfile,
  type GlobalBrowserSyncConfig,
} from '../../services/browserSyncService';
import {
  fetchGroupLinks,
  formatGroupMemberCount,
  parseMultipleGroupUrls,
  resolveGroupLinkNames,
  sortGroupUrlsBySavedOrder,
  type GroupLinkItem,
} from '../../services/urlGroupService';

export interface FbManagedPage {
  id: string;
  name: string;
  url?: string;
  avatar?: string;
  source?: string;
}

export interface OtherConnectedFbAccount {
  boxId: string;
  boxTitle: string;
  cUser: string;
  accountName?: string;
  pages?: FbManagedPage[];
}

export interface OtherGroupPostBoxInfo {
  boxId: string;
  boxTitle: string;
  groupUrls: string[];
}

export interface GroupPostSourceOption {
  id: string;
  title: string;
  text?: string;
  images?: string[];
  isImageNode?: boolean;
}

interface GroupPostSharedProps {
  box: any;
  isDark: boolean;
  joinedSources: GroupPostSourceOption[];
  otherConnectedFbAccounts?: OtherConnectedFbAccount[];
  otherGroupPostBoxes?: OtherGroupPostBoxInfo[];
  onUnselectFromOtherBoxes?: (sourceBoxIds: string[], urlsToRemove: string[]) => void;
  onUpdateBox: (patch: Record<string, any>) => void;
  onToggleEnabled?: () => void;
  onOpenGroupInCanvas?: (url: string, title: string) => void;
  onRunGroupPost?: () => void;
  onRunAllGroupPosts?: () => void;
  allEnabledGroupBoxesCount?: number;
}

export function computeGroupPostRunKey(description: string, imageUrls: string[]): string {
  const base = `${String(description || '').trim().slice(0, 240)}|${Array.isArray(imageUrls) ? imageUrls.length : 0}|${String(imageUrls?.[0] || '').slice(0, 120)}`;
  let h = 2166136261;
  for (let i = 0; i < base.length; i++) {
    h ^= base.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `run_${(h >>> 0).toString(36)}`;
}

export function getMemorizedPostedGroups(box: any, runKey: string): string[] {
  const boxId = String(box?.id || 'default');
  const set = new Set<string>();
  if (box?.groupPostedRunKey === runKey && Array.isArray(box?.groupPostedUrls)) {
    for (const u of box.groupPostedUrls) if (u) set.add(String(u));
  }
  try {
    const raw = localStorage.getItem(`bave_gp_posted_${boxId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.runKey === runKey && Array.isArray(parsed?.urls)) {
        for (const u of parsed.urls) if (u) set.add(String(u));
      }
    }
  } catch (_) {}
  return Array.from(set);
}

export function saveMemorizedPostedGroups(
  boxId: string,
  runKey: string,
  urls: string[],
  onUpdateBox?: (patch: Record<string, any>) => void
) {
  const unique = Array.from(new Set(urls.filter(Boolean)));
  try {
    localStorage.setItem(`bave_gp_posted_${boxId}`, JSON.stringify({ runKey, urls: unique, updatedAt: Date.now() }));
  } catch (_) {}
  onUpdateBox?.({ groupPostedRunKey: runKey, groupPostedUrls: unique });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bave_group_posted_updated', { detail: { boxId, runKey, urls: unique } }));
  }
}

export function resolveGroupPostPayload(box: any, joinedSources: GroupPostSourceOption[]) {
  const validTextSources = joinedSources.filter(
    (s) => s.id !== 'get-images' && (!Array.isArray(s.images) || s.images.length === 0 || Boolean((s.text || '').trim()))
  );

  // Default order: non-hashtag content sources first, hashtag sources (like "Get Hash #") after
  const defaultDescIds = [...validTextSources]
    .sort((a, b) => {
      const aHash = /(hash|#)/i.test(String(a.title || '')) ? 1 : 0;
      const bHash = /(hash|#)/i.test(String(b.title || '')) ? 1 : 0;
      return aHash - bHash;
    })
    .map((s) => s.id);

  let selectedDescSourceIds: string[];
  if (Array.isArray(box.groupDescSourceIds)) {
    selectedDescSourceIds = box.groupDescSourceIds.filter((id: string) =>
      joinedSources.some((s) => s.id === id)
    );
  } else if (box.groupDescSourceId === '__none__') {
    selectedDescSourceIds = [];
  } else if (box.groupDescSourceId) {
    selectedDescSourceIds = [box.groupDescSourceId];
  } else {
    selectedDescSourceIds = defaultDescIds;
  }

  const selectedImgSourceIds: string[] = Array.isArray(box.groupImageSourceIds)
    ? box.groupImageSourceIds
    : joinedSources.filter((s) => Array.isArray(s.images) && s.images.length > 0).map((s) => s.id);

  const selectedDescParts: string[] = [];
  selectedDescSourceIds.forEach((sid) => {
    const t = joinedSources.find((s) => s.id === sid)?.text?.trim();
    if (t) selectedDescParts.push(t);
  });
  const baseDescriptionText = selectedDescParts.join('\n\n');
  const {
    effectiveDescription: combinedDescription,
    isEdited: isDescriptionEdited,
  } = resolveEndDescriptionOverride(box, baseDescriptionText);
  const selectedDescText = combinedDescription;

  const orderedImageEntries: Array<{ url: string; sourceTitle: string }> = [];
  selectedImgSourceIds.forEach((sid) => {
    const src = joinedSources.find((s) => s.id === sid);
    if (src && Array.isArray(src.images)) {
      src.images.forEach((img) => {
        if (img && !orderedImageEntries.some((e) => e.url === img)) {
          orderedImageEntries.push({ url: img, sourceTitle: src.title });
        }
      });
    }
  });

  return {
    selectedDescSourceIds,
    selectedImgSourceIds,
    selectedDescText,
    combinedDescription,
    baseDescriptionText,
    isDescriptionEdited,
    orderedImageEntries,
    orderedImages: orderedImageEntries.map((e) => e.url),
  };
}

export const GroupPostSettingsPanel: React.FC<GroupPostSharedProps> = ({
  box,
  isDark,
  joinedSources,
  otherConnectedFbAccounts = [],
  otherGroupPostBoxes = [],
  onUnselectFromOtherBoxes,
  onUpdateBox,
  onToggleEnabled,
  onOpenGroupInCanvas,
}) => {
  const [groupUrlInput, setGroupUrlInput] = useState('');
  const [fbStatus, setFbStatus] = useState<{ connected: boolean; cUser: string }>({
    connected: Boolean(box.groupFbConnected),
    cUser: String(box.groupFbUserId || ''),
  });
  const [profilesList, setProfilesList] = useState<BrowserProfile[]>([]);
  const [globalSyncConfig, setGlobalSyncConfig] = useState<GlobalBrowserSyncConfig>({
    defaultProfileKey: '',
    defaultProfileName: '',
    activeFbProfileKey: '',
    syncedProfiles: [],
  });
  const [isRefreshingProfiles, setIsRefreshingProfiles] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{ ok: boolean; msg: string } | null>(() =>
    box.groupSyncMessage ? { ok: true, msg: String(box.groupSyncMessage) } : null
  );
  const [loginMsg, setLoginMsg] = useState('');
  const [isLoadingPages, setIsLoadingPages] = useState(false);
  const [isManualPageOpen, setIsManualPageOpen] = useState(false);
  const [manualPageName, setManualPageName] = useState('');
  const [manualPageIdOrUrl, setManualPageIdOrUrl] = useState('');
  const [copiedUrls, setCopiedUrls] = useState(false);
  const [postedSyncTick, setPostedSyncTick] = useState(0);
  const [savedGroupLinks, setSavedGroupLinks] = useState<GroupLinkItem[]>([]);
  const [isSavedPickerOpen, setIsSavedPickerOpen] = useState(false);
  const [savedPickerSearch, setSavedPickerSearch] = useState('');
  const [savedPickerCategory, setSavedPickerCategory] = useState('ALL');
  const [savedPickerUnselectedSource, setSavedPickerUnselectedSource] = useState<string>('ALL_SAVED');
  const [unselectFromOtherOnPick, setUnselectFromOtherOnPick] = useState(false);
  const [loadingSavedGroups, setLoadingSavedGroups] = useState(false);

  const [resolvedDirectNames, setResolvedDirectNames] = useState<Record<string, string>>({});
  const attemptedDirectUrlsRef = React.useRef<Set<string>>(new Set());

  const syncBoxGroupUrlsWithSavedOrder = (saved: GroupLinkItem[]) => {
    const currentUrls = Array.isArray(box.groupUrls) ? box.groupUrls : [];
    if (currentUrls.length <= 1 || !saved.some((g) => (g.sort_order || 0) > 0)) return;
    const sorted = sortGroupUrlsBySavedOrder(currentUrls, saved);
    const changed = sorted.some((u, i) => u !== currentUrls[i]);
    if (changed) {
      onUpdateBox({ groupUrls: sorted });
    }
  };

  const loadSavedGroups = async () => {
    setLoadingSavedGroups(true);
    try {
      const data = await fetchGroupLinks();
      setSavedGroupLinks(data);
      syncBoxGroupUrlsWithSavedOrder(data);
    } catch (_) {
    } finally {
      setLoadingSavedGroups(false);
    }
  };

  useEffect(() => {
    loadSavedGroups();
    const handleGroupLinksUpdated = (ev: Event) => {
      const nextData = (ev as CustomEvent)?.detail;
      if (Array.isArray(nextData)) {
        setSavedGroupLinks(nextData);
        syncBoxGroupUrlsWithSavedOrder(nextData);
      } else {
        loadSavedGroups();
      }
    };
    window.addEventListener('ea:group-links-updated', handleGroupLinksUpdated);
    const unsub = (window as any)?.electronInsiteBridge?.onGroupMemberCountUpdated?.((payload: any) => {
      const updatedRows: GroupLinkItem[] = Array.isArray(payload?.data) ? payload.data : [];
      if (updatedRows.length > 0) {
        const byId = new Map(updatedRows.map((u) => [u.id, u]));
        setSavedGroupLinks((prev) => prev.map((row) => byId.get(row.id) || row));
      } else {
        loadSavedGroups();
      }
    });
    return () => {
      window.removeEventListener('ea:group-links-updated', handleGroupLinksUpdated);
      unsub?.();
    };
  }, []);

  useEffect(() => {
    const urls = Array.isArray(box.groupUrls) ? box.groupUrls : [];
    const unresolved = urls.filter((u) => {
      const normKey = u.trim().replace(/\/+$/, '').toLowerCase();
      if (!normKey || attemptedDirectUrlsRef.current.has(normKey)) return false;
      const savedMatch = savedGroupLinks.find((g) => g.url.trim().replace(/\/+$/, '').toLowerCase() === normKey);
      const savedName = (savedMatch?.name || '').trim();
      const hasRealSaved = Boolean(savedName && !/^Group\s*[·#]/i.test(savedName));
      return !hasRealSaved && !resolvedDirectNames[normKey];
    });
    if (unresolved.length === 0) return;

    unresolved.forEach((u) => attemptedDirectUrlsRef.current.add(u.trim().replace(/\/+$/, '').toLowerCase()));
    let cancelled = false;
    resolveGroupLinkNames(unresolved)
      .then((names) => {
        if (cancelled || !names) return;
        const nextEntries: Record<string, string> = {};
        for (const [rawU, resolvedTitle] of Object.entries(names)) {
          const cleanTitle = (resolvedTitle || '').trim();
          if (cleanTitle && !/^Group\s*[·#]/i.test(cleanTitle)) {
            nextEntries[rawU.trim().replace(/\/+$/, '').toLowerCase()] = cleanTitle;
          }
        }
        if (Object.keys(nextEntries).length > 0) {
          setResolvedDirectNames((prev) => ({ ...prev, ...nextEntries }));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [box.groupUrls, savedGroupLinks]);

  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  const processMode: 'direct_isolated' | 'extension' = box.groupProcessMode || 'direct_isolated';
  const groupUrls: string[] = Array.isArray(box.groupUrls) ? box.groupUrls : [];
  const autoPublish: boolean = Boolean(box.groupAutoPublish);
  const isEnabled = box.enabled !== false;
  const postAsType: 'account' | 'page' = box.groupFbPostAsType === 'page' ? 'page' : 'account';
  const selectedPageId = String(box.groupFbPageId || '');
  const selectedPageName = String(box.groupFbPageName || '');
  const managedPages: FbManagedPage[] = Array.isArray(box.groupFbPages) ? box.groupFbPages : [];
  const accountName = String(box.groupFbAccountName || '');
  const resolvedProfile = resolveEffectiveNodeProfile({
    sourceMode: box.groupProfileSource,
    existingProfileKey: box.groupExistingProfileKey,
    existingProfileName: box.groupExistingProfileName,
    currentProfileKey: box.groupProfileKey,
    currentProfileName: box.groupProfileName,
    defaultProfileKey: globalSyncConfig.defaultProfileKey,
    defaultProfileName: globalSyncConfig.defaultProfileName,
    profilesList,
    syncedProfiles: globalSyncConfig.syncedProfiles,
    fallbackProfileKey: 'Profile 14',
  });
  const activeProfileKey = resolvedProfile.profileKey;
  const activeProfileName = resolvedProfile.profileName;

  const loadProfiles = async () => {
    setIsRefreshingProfiles(true);
    try {
      const { config: syncCfg, profiles: list } = await fetchGlobalBrowserSyncConfig();
      setGlobalSyncConfig(syncCfg);
      if (Array.isArray(list) && list.length > 0) {
        setProfilesList(list);
      }
    } catch (_) {
    } finally {
      setIsRefreshingProfiles(false);
    }
  };

  useEffect(() => {
    const onSyncChanged = (e: Event) => {
      const detail = (e as CustomEvent<GlobalBrowserSyncConfig>).detail;
      if (detail) setGlobalSyncConfig(detail);
    };
    window.addEventListener(BROWSER_SYNC_CONFIG_EVENT, onSyncChanged);
    return () => window.removeEventListener(BROWSER_SYNC_CONFIG_EVENT, onSyncChanged);
  }, []);

  const textSources = joinedSources.filter(
    (s) => s.id !== 'get-images' && (!Array.isArray(s.images) || s.images.length === 0 || Boolean((s.text || '').trim()))
  );
  const imageSources = joinedSources.filter(
    (s) => s.id === 'get-images' || (Array.isArray(s.images) && s.images.length > 0)
  );
  const { selectedDescSourceIds, selectedImgSourceIds, combinedDescription, orderedImages } = resolveGroupPostPayload(box, joinedSources);
  const currentRunKey = computeGroupPostRunKey(combinedDescription, orderedImages);
  const postedUrls = React.useMemo(
    () => getMemorizedPostedGroups(box, currentRunKey),
    [box, currentRunKey, postedSyncTick]
  );

  useEffect(() => {
    const onUpdated = (e: any) => {
      if (!e?.detail?.boxId || e.detail.boxId === box.id) {
        setPostedSyncTick((t) => t + 1);
      }
    };
    window.addEventListener('bave_group_posted_updated', onUpdated);
    return () => window.removeEventListener('bave_group_posted_updated', onUpdated);
  }, [box.id]);

  const toggleGroupPosted = (groupUrl: string) => {
    const next = postedUrls.includes(groupUrl)
      ? postedUrls.filter((u) => u !== groupUrl)
      : [...postedUrls, groupUrl];
    saveMemorizedPostedGroups(box.id, currentRunKey, next, onUpdateBox);
  };

  const refreshLoginStatus = async () => {
    try {
      const res = bridge?.groupPostGetStatus
        ? await bridge.groupPostGetStatus(box.id, activeProfileKey)
        : await fetch(`http://127.0.0.1:9224/group-post/status?boxId=${encodeURIComponent(box.id)}`).then((r) => r.json());
      const next = { connected: Boolean(res?.connected), cUser: String(res?.cUser || '') };
      setFbStatus(next);
      onUpdateBox({ groupFbConnected: next.connected, groupFbUserId: next.cUser });
    } catch (_) {}
  };

  useEffect(() => {
    loadProfiles();
    refreshLoginStatus();
  }, [box.id, activeProfileKey]);

  const handleFetchManagedPages = async (silent = false) => {
    if (isLoadingPages) return;
    setIsLoadingPages(true);
    if (!silent) setLoginMsg('Checking managed Facebook Pages with permission...');
    try {
      let res: any = null;
      if (bridge?.groupPostGetPages) {
        try {
          res = await bridge.groupPostGetPages(box.id, activeProfileKey);
        } catch (_) {
          res = null;
        }
      }
      if (!res || !res.ok) {
        const compRes = await fetch(`http://127.0.0.1:9224/group-post/pages?boxId=${encodeURIComponent(box.id)}`)
          .then((r) => r.json())
          .catch(() => null);
        if (compRes?.ok || !res) res = compRes;
      }
      if (res?.ok) {
        const fetched: FbManagedPage[] = Array.isArray(res.pages) ? res.pages : [];
        const patch: Record<string, any> = {
          groupFbPages: fetched,
        };
        if (res.accountName) patch.groupFbAccountName = String(res.accountName);
        if (fetched.length > 0 && !selectedPageName && !selectedPageId && postAsType === 'page') {
          patch.groupFbPageId = fetched[0].id || '';
          patch.groupFbPageName = fetched[0].name;
          patch.groupFbPageUrl = fetched[0].url || '';
        }
        onUpdateBox(patch);
        if (!silent) {
          setLoginMsg(
            fetched.length > 0
              ? `Loaded ${fetched.length} managed Page${fetched.length === 1 ? '' : 's'}.`
              : 'No managed Pages detected automatically — you can add a Page manually below.'
          );
        }
      } else if (!silent) {
        setLoginMsg(res?.error || 'Could not load Pages');
      }
    } catch (e: any) {
      if (!silent) setLoginMsg(e?.message || 'Failed to load Pages');
    } finally {
      setIsLoadingPages(false);
    }
  };

  const handleSelectPostAsType = async (nextType: 'account' | 'page') => {
    onUpdateBox({ groupFbPostAsType: nextType });
    try {
      if (bridge?.groupPostSwitchIdentity) {
        await bridge.groupPostSwitchIdentity({
          boxId: box.id,
          profileKey: activeProfileKey,
          postAsType: nextType,
          pageId: nextType === 'page' ? selectedPageId : '',
          pageName: nextType === 'page' ? selectedPageName : '',
        });
      }
    } catch (_) {}
    if (nextType === 'page' && managedPages.length === 0) {
      handleFetchManagedPages();
    }
  };

  const handleSelectManagedPage = async (pageKey: string) => {
    const found = managedPages.find((p) => (p.id || p.name) === pageKey);
    if (!found) return;
    onUpdateBox({
      groupFbPostAsType: 'page',
      groupFbPageId: found.id || '',
      groupFbPageName: found.name,
      groupFbPageUrl: found.url || '',
    });
    setLoginMsg(`Posting identity set to Page: ${found.name}`);
    try {
      if (bridge?.groupPostSwitchIdentity) {
        await bridge.groupPostSwitchIdentity({
          boxId: box.id,
          profileKey: activeProfileKey,
          postAsType: 'page',
          pageId: found.id || '',
          pageName: found.name,
        });
      }
    } catch (_) {}
  };

  const handleAddManualPage = async () => {
    const rawName = manualPageName.trim();
    const rawIdOrUrl = manualPageIdOrUrl.trim();
    if (!rawName && !rawIdOrUrl) return;
    let extractedId = '';
    let pageUrl = '';
    if (/^\d{6,22}$/.test(rawIdOrUrl)) {
      extractedId = rawIdOrUrl;
      pageUrl = `https://www.facebook.com/profile.php?id=${extractedId}`;
    } else if (rawIdOrUrl) {
      pageUrl = rawIdOrUrl.startsWith('http') ? rawIdOrUrl : `https://www.facebook.com/${rawIdOrUrl.replace(/^\/+/, '')}`;
      const m = pageUrl.match(/[?&]id=(\d{6,22})|\/(\d{6,22})(?:\/|$|\?)/);
      if (m) extractedId = m[1] || m[2] || '';
    }
    const newPage: FbManagedPage = {
      id: extractedId || rawName,
      name: rawName || `Page ${extractedId}`,
      url: pageUrl,
      source: 'manual',
    };
    const nextPages = [...managedPages.filter((p) => (p.id || p.name) !== (newPage.id || newPage.name)), newPage];
    onUpdateBox({
      groupFbPages: nextPages,
      groupFbPostAsType: 'page',
      groupFbPageId: newPage.id,
      groupFbPageName: newPage.name,
      groupFbPageUrl: newPage.url || '',
    });
    setManualPageName('');
    setManualPageIdOrUrl('');
    setIsManualPageOpen(false);
    setLoginMsg(`Added & assigned Page: ${newPage.name}`);
    try {
      if (bridge?.groupPostSwitchIdentity && /^\d{6,22}$/.test(newPage.id)) {
        await bridge.groupPostSwitchIdentity({
          boxId: box.id,
          profileKey: activeProfileKey,
          postAsType: 'page',
          pageId: newPage.id,
          pageName: newPage.name,
        });
      }
    } catch (_) {}
  };

  const handleReuseConnectedAccount = async (sourceBoxId: string) => {
    const source = otherConnectedFbAccounts.find((a) => a.boxId === sourceBoxId);
    if (!source) return;
    setIsSyncing(true);
    setLoginMsg(`Linking Facebook session from "${source.boxTitle}"...`);
    try {
      let ok = false;
      let missingIpcHandler = false;
      let cUser = source.cUser;
      let accName = source.accountName || '';
      let pages = Array.isArray(source.pages) ? source.pages : [];

      if (bridge?.groupPostGetCookies && bridge?.groupPostSetCookies) {
        try {
          const cookieRes = await bridge.groupPostGetCookies(source.boxId);
          if (cookieRes?.ok && Array.isArray(cookieRes.cookies) && cookieRes.cookies.length > 0) {
            const setRes = await bridge.groupPostSetCookies(box.id, cookieRes.cookies);
            if (setRes?.connected) {
              ok = true;
              cUser = String(setRes.cUser || source.cUser);
            }
          }
        } catch (ipcErr: any) {
          if (String(ipcErr?.message || '').includes('No handler registered')) {
            missingIpcHandler = true;
          }
        }
      }
      if (!ok) {
        const compRes = await fetch('http://127.0.0.1:9224/group-post/clone-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sourceBoxId: source.boxId, targetBoxId: box.id }),
        }).then((r) => r.json()).catch(() => null);
        if (compRes?.ok && compRes.connected) {
          ok = true;
          cUser = String(compRes.cUser || cUser);
          if (compRes.accountName) accName = String(compRes.accountName);
          if (Array.isArray(compRes.pages) && compRes.pages.length > 0) pages = compRes.pages;
          if (bridge?.groupPostSetCookies) {
            try {
              const cData = await fetch(`http://127.0.0.1:9224/group-post/cookies?boxId=${encodeURIComponent(box.id)}`).then((r) => r.json()).catch(() => null);
              if (Array.isArray(cData?.cookies) && cData.cookies.length > 0) {
                await bridge.groupPostSetCookies(box.id, cData.cookies).catch(() => {});
              }
            } catch (_) {}
          }
        }
      }

      if (ok) {
        setFbStatus({ connected: true, cUser });
        onUpdateBox({
          groupFbConnected: true,
          groupFbUserId: cUser,
          groupFbAccountName: accName,
          groupFbPages: pages,
          groupFbPostAsType: pages.length > 0 ? 'page' : 'account',
          groupFbPageId: pages[0]?.id || '',
          groupFbPageName: pages[0]?.name || '',
          groupFbPageUrl: pages[0]?.url || '',
        });
        setLoginMsg(`Connected (${accName || cUser}) — choose Direct Account or a Page.`);
        if (pages.length === 0) {
          setTimeout(() => handleFetchManagedPages(true), 250);
        }
      } else {
        setLoginMsg(
          missingIpcHandler
            ? 'Please quit (Cmd+Q) and reopen BoltHaven Desktop so updated Page handlers load.'
            : 'Could not reuse session cookies — use Login Facebook instead.'
        );
      }
    } catch (e: any) {
      setLoginMsg(e?.message || 'Failed to reuse session');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSyncBrowserSession = async () => {
    if (!bridge?.insiteFbOpenLogin && !bridge?.groupPostOpenLogin) {
      setSyncStatus({
        ok: false,
        msg: bridge?.isElectron
          ? 'Please restart Electron Desktop app to load In-App Facebook bridge'
          : 'Electron Desktop required',
      });
      return;
    }
    setIsSyncing(true);
    setSyncStatus({ ok: true, msg: 'Opening native In-App Facebook sign-in...' });
    setLoginMsg('');
    try {
      const res = bridge.insiteFbOpenLogin
        ? await bridge.insiteFbOpenLogin({ profileKey: activeProfileKey, profileName: activeProfileName })
        : await bridge.groupPostOpenLogin(box.id);
      const connectedNow = Boolean(res?.connected);
      const fbUserId = String(res?.cUser || '');
      if (connectedNow) {
        const msg = `Signed in natively (${activeProfileName}${fbUserId ? ` · FB #${fbUserId}` : ''}) ✓`;
        setSyncStatus({ ok: true, msg });
        setFbStatus({ connected: true, cUser: fbUserId });
        onUpdateBox({
          groupProfileKey: activeProfileKey,
          groupProfileName: activeProfileName,
          groupSyncMessage: msg,
          groupFbAccountName: activeProfileName,
          groupFbConnected: true,
          ...(fbUserId ? { groupFbUserId: fbUserId } : {}),
        });
        await refreshLoginStatus();
        setTimeout(() => handleFetchManagedPages(true), 250);
      } else if (res?.closed) {
        setSyncStatus({ ok: false, msg: 'Sign-in window closed before completing Facebook login.' });
      } else {
        setSyncStatus({ ok: false, msg: res?.error || 'Could not complete Facebook login in-app.' });
      }
    } catch (err: any) {
      setSyncStatus({ ok: false, msg: err?.message || 'In-App login error' });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleOpenAccountBrowser = () => {
    if (onOpenGroupInCanvas) {
      onOpenGroupInCanvas(
        'https://www.facebook.com/me',
        activeProfileName || accountName || fbStatus.cUser || 'Facebook Account'
      );
      return;
    }
    setLoginMsg('Opening Facebook account in browser...');
    fetch('http://127.0.0.1:9224/group-post/open-external', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ boxId: box.id, url: 'https://www.facebook.com/me' }),
    })
      .then((r) => r.json())
      .then((res) => {
        if (res?.ok) {
          setLoginMsg('');
        } else {
          setLoginMsg(res?.error || 'Could not open browser for this Facebook account.');
        }
      })
      .catch((e: any) => {
        setLoginMsg(e?.message || 'Failed to open browser.');
      });
  };

  const handleLogoutIsolated = async () => {
    try {
      if (bridge?.groupPostLogout) {
        await bridge.groupPostLogout(box.id, activeProfileKey);
      } else {
        await fetch('http://127.0.0.1:9224/group-post/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ boxId: box.id }),
        });
      }
    } catch (_) {}
    setFbStatus({ connected: false, cUser: '' });
    setSyncStatus(null);
    onUpdateBox({
      groupFbConnected: false,
      groupFbUserId: '',
      groupFbAccountName: '',
      groupSyncMessage: '',
      groupFbPages: [],
      groupFbPostAsType: 'account',
      groupFbPageId: '',
      groupFbPageName: '',
      groupFbPageUrl: '',
    });
    setLoginMsg('Disconnected.');
  };

  const handleCopyAllGroupUrls = async () => {
    if (groupUrls.length === 0) return;
    const text = groupUrls.join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
    }
    setCopiedUrls(true);
    setTimeout(() => setCopiedUrls(false), 1600);
  };

  const handleAddGroupUrl = () => {
    const parts = parseMultipleGroupUrls(groupUrlInput);
    if (parts.length === 0) return;
    const normKey = (u: string) => u.trim().replace(/\/+$/, '').toLowerCase();
    const existingKeys = new Set(groupUrls.map(normKey));
    const next = [...groupUrls];
    let changed = false;
    for (const url of parts) {
      if (!existingKeys.has(normKey(url))) {
        existingKeys.add(normKey(url));
        next.push(url);
        changed = true;
      }
    }
    if (changed) {
      onUpdateBox({ groupUrls: sortGroupUrlsBySavedOrder(next, savedGroupLinks) });
    }
    setGroupUrlInput('');
  };

  const normGroupKey = (u: string): string => {
    const raw = String(u || '').trim();
    if (!raw) return '';
    const m = raw.match(/facebook\.com\/groups\/([^/?#]+)/i);
    if (m && m[1]) return `fb_group:${m[1].toLowerCase()}`;
    return raw.replace(/\/+$/, '').toLowerCase();
  };

  const otherBoxesWithGroups = React.useMemo(() => {
    const withUrls = (otherGroupPostBoxes || []).filter((ob) => Array.isArray(ob.groupUrls) && ob.groupUrls.length > 0);
    const titleCounts: Record<string, number> = {};
    withUrls.forEach((ob) => {
      const t = ob.boxTitle || 'Group Post';
      titleCounts[t] = (titleCounts[t] || 0) + 1;
    });
    const seenCounts: Record<string, number> = {};
    return withUrls.map((ob) => {
      const baseTitle = ob.boxTitle || 'Group Post';
      let displayTitle = baseTitle;
      if (titleCounts[baseTitle] > 1) {
        seenCounts[baseTitle] = (seenCounts[baseTitle] || 0) + 1;
        displayTitle = `${baseTitle} #${seenCounts[baseTitle]}`;
      }
      const keySet = new Set(ob.groupUrls.map(normGroupKey).filter(Boolean));
      return { ...ob, displayTitle, keySet };
    });
  }, [otherGroupPostBoxes]);

  const savedCategories = React.useMemo(() => {
    const cats = new Set<string>();
    savedGroupLinks.forEach((g) => {
      if (g.category && g.category.trim()) cats.add(g.category.trim());
    });
    return ['ALL', ...Array.from(cats)];
  }, [savedGroupLinks]);

  const activeExcludeKeySet = React.useMemo(() => {
    if (savedPickerUnselectedSource === 'ALL_SAVED') return null;
    if (savedPickerUnselectedSource === 'ALL_OTHER_BOXES') {
      const union = new Set<string>();
      otherBoxesWithGroups.forEach((ob) => ob.keySet.forEach((k) => union.add(k)));
      return union;
    }
    const matchBox = otherBoxesWithGroups.find((ob) => ob.boxId === savedPickerUnselectedSource);
    return matchBox ? matchBox.keySet : null;
  }, [savedPickerUnselectedSource, otherBoxesWithGroups]);

  const filteredSavedGroups = React.useMemo(() => {
    const q = savedPickerSearch.trim().toLowerCase();
    return savedGroupLinks.filter((g) => {
      if (savedPickerCategory !== 'ALL' && (g.category || 'General') !== savedPickerCategory) return false;
      if (activeExcludeKeySet && activeExcludeKeySet.has(normGroupKey(g.url))) return false;
      if (!q) return true;
      return (
        (g.name || '').toLowerCase().includes(q) ||
        (g.category || '').toLowerCase().includes(q) ||
        (g.url || '').toLowerCase().includes(q)
      );
    });
  }, [savedGroupLinks, savedPickerSearch, savedPickerCategory, activeExcludeKeySet]);

  const isSavedUrlActive = (url: string) => {
    const key = normGroupKey(url);
    return groupUrls.some((u) => normGroupKey(u) === key);
  };

  const getBoxesContainingGroupUrl = (url: string) => {
    const key = normGroupKey(url);
    return otherBoxesWithGroups.filter((ob) => ob.keySet.has(key));
  };

  const toggleSavedGroupUrl = (url: string) => {
    const key = normGroupKey(url);
    const exists = groupUrls.some((u) => normGroupKey(u) === key);
    const rawNext = exists
      ? groupUrls.filter((u) => normGroupKey(u) !== key)
      : [...groupUrls, url];
    const next = sortGroupUrlsBySavedOrder(rawNext, savedGroupLinks);
    onUpdateBox({ groupUrls: next });
    if (!exists && unselectFromOtherOnPick && onUnselectFromOtherBoxes) {
      const targetBoxIds =
        savedPickerUnselectedSource !== 'ALL_SAVED' && savedPickerUnselectedSource !== 'ALL_OTHER_BOXES'
          ? [savedPickerUnselectedSource]
          : otherBoxesWithGroups.map((ob) => ob.boxId);
      if (targetBoxIds.length > 0) {
        onUnselectFromOtherBoxes(targetBoxIds, [url]);
      }
    }
  };

  const addAllFilteredSavedGroups = () => {
    if (filteredSavedGroups.length === 0) return;
    const existingKeys = new Set(groupUrls.map(normGroupKey));
    const next = [...groupUrls];
    const newlyAdded: string[] = [];
    let changed = false;
    for (const item of filteredSavedGroups) {
      const k = normGroupKey(item.url);
      if (!existingKeys.has(k)) {
        existingKeys.add(k);
        next.push(item.url);
        newlyAdded.push(item.url);
        changed = true;
      }
    }
    if (changed) {
      onUpdateBox({ groupUrls: sortGroupUrlsBySavedOrder(next, savedGroupLinks) });
      if (unselectFromOtherOnPick && onUnselectFromOtherBoxes && newlyAdded.length > 0) {
        const targetBoxIds =
          savedPickerUnselectedSource !== 'ALL_SAVED' && savedPickerUnselectedSource !== 'ALL_OTHER_BOXES'
            ? [savedPickerUnselectedSource]
            : otherBoxesWithGroups.map((ob) => ob.boxId);
        if (targetBoxIds.length > 0) {
          onUnselectFromOtherBoxes(targetBoxIds, newlyAdded);
        }
      }
    }
  };

  const handleSortDestinationsBySerial = () => {
    if (groupUrls.length <= 1 || savedGroupLinks.length === 0) return;
    const sorted = sortGroupUrlsBySavedOrder(groupUrls, savedGroupLinks);
    if (sorted.some((u, i) => u !== groupUrls[i])) {
      onUpdateBox({ groupUrls: sorted });
    }
  };

  const moveDescSource = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= selectedDescSourceIds.length) return;
    const next = [...selectedDescSourceIds];
    [next[idx], next[target]] = [next[target], next[idx]];
    onUpdateBox({ groupDescSourceIds: next });
  };

  const toggleDescSource = (id: string) => {
    const exists = selectedDescSourceIds.includes(id);
    const next = exists ? selectedDescSourceIds.filter((x) => x !== id) : [...selectedDescSourceIds, id];
    onUpdateBox({ groupDescSourceIds: next });
  };

  const moveImageSource = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= selectedImgSourceIds.length) return;
    const next = [...selectedImgSourceIds];
    [next[idx], next[target]] = [next[target], next[idx]];
    onUpdateBox({ groupImageSourceIds: next });
  };

  const toggleImageSource = (id: string) => {
    const exists = selectedImgSourceIds.includes(id);
    const next = exists ? selectedImgSourceIds.filter((x) => x !== id) : [...selectedImgSourceIds, id];
    onUpdateBox({ groupImageSourceIds: next });
  };

  const borderCol = isDark ? 'rgba(255,255,255,0.1)' : '#CBD5E1';
  const cardBg = isDark ? '#1E2124' : '#F8FAFC';
  const textPrimary = isDark ? '#F0F6FC' : '#0F172A';
  const textMuted = isDark ? '#8B949E' : '#64748B';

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
      {/* Header matching Extension Autofill Settings */}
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
          borderBottom: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #E2E8F0',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: '28px',
            height: '28px',
            borderRadius: '7px',
            backgroundColor: isDark ? 'rgba(24,119,242,0.15)' : 'rgba(24,119,242,0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#1877F2',
          }}
        >
          <FaFacebook size={15} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.84375rem', fontWeight: 700, color: textPrimary }}>
            Group Post Settings
          </div>
          <div style={{ fontSize: '0.6875rem', color: textMuted }}>
            Configure Facebook group dispatch
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '1rem 1.125rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
        }}
      >
        {/* Node Status */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: '0.75rem',
            borderBottom: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #E2E8F0',
          }}
        >
          <div>
            <div style={{ fontSize: '0.78125rem', fontWeight: 600, color: textPrimary }}>Node Status</div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: textMuted }}>Executing during workflow run</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={isEnabled}
            onClick={onToggleEnabled}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: isEnabled ? '#10B981' : textMuted }}>
              {isEnabled ? '• Active' : 'Paused'}
            </span>
            <div
              className="ea-apple-switch-track"
              data-checked={isEnabled ? 'true' : 'false'}
              style={{
                width: '36px',
                height: '20px',
                borderRadius: '999px',
                backgroundColor: isEnabled ? '#10B981' : '#4B5563',
                padding: '2px',
                display: 'flex',
                justifyContent: isEnabled ? 'flex-end' : 'flex-start',
              }}
            >
              <div className="ea-apple-switch-knob" style={{ width: '16px', height: '16px', borderRadius: '50%', backgroundColor: '#FFFFFF' }} />
            </div>
          </button>
        </div>

        {/* Target Process Mode */}
        <CustomDropdown
          label="Target Platform / Process"
          value={processMode}
          onChange={(val) => onUpdateBox({ groupProcessMode: val })}
          options={[
            {
              value: 'direct_isolated',
              label: 'Direct Site (Isolated FB Browser + Multi-Group)',
            },
            {
              value: 'extension',
              label: 'Chrome Extension (Active FB Group Tab)',
            },
          ]}
        />

        {/* Browser Profile (Settings Existing Synced vs Current Process) */}
        {processMode === 'direct_isolated' && (
          <div
            style={{
              padding: '0.9rem',
              borderRadius: '10px',
              border: `1px solid ${borderCol}`,
              backgroundColor: cardBg,
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            }}
          >
            <SyncedBrowserProfileControl
              title="Browser Profile"
              sourceMode={box.groupProfileSource}
              existingProfileKey={box.groupExistingProfileKey}
              existingProfileName={box.groupExistingProfileName}
              currentProfileKey={box.groupProfileKey}
              currentProfileName={box.groupProfileName}
              defaultProfileKey={globalSyncConfig.defaultProfileKey}
              defaultProfileName={globalSyncConfig.defaultProfileName}
              profilesList={profilesList}
              syncedProfiles={globalSyncConfig.syncedProfiles}
              isDark={isDark}
              isSyncing={isSyncing}
              isRefreshing={isRefreshingProfiles}
              syncFeedback={syncStatus}
              onChangeSourceMode={(mode) => {
                onUpdateBox({ groupProfileSource: mode });
              }}
              onSelectExistingProfile={async (val, name) => {
                const targetKey = val === '__default__' ? (globalSyncConfig.defaultProfileKey || activeProfileKey) : val;
                const targetName = val === '__default__' ? (globalSyncConfig.defaultProfileName || targetKey) : name;
                onUpdateBox({
                  groupProfileSource: 'existing',
                  groupExistingProfileKey: val,
                  groupExistingProfileName: targetName,
                });
                try {
                  const st = await bridge?.insiteFbGetStatus?.(targetKey);
                  if (st?.connected) {
                    const cUser = String(st.cUser || '');
                    setFbStatus({ connected: true, cUser });
                    setSyncStatus({ ok: true, msg: `Using ${targetName} (FB #${cUser})` });
                    onUpdateBox({
                      groupProfileSource: 'existing',
                      groupExistingProfileKey: val,
                      groupExistingProfileName: targetName,
                      groupSyncMessage: `Connected natively (${targetName})`,
                      groupFbAccountName: targetName,
                      groupFbConnected: true,
                      ...(cUser ? { groupFbUserId: cUser } : {}),
                    });
                    setTimeout(() => handleFetchManagedPages(true), 250);
                  } else {
                    setFbStatus({ connected: false, cUser: '' });
                    setSyncStatus({ ok: false, msg: `Sign in In-App for "${targetName}" to connect Facebook` });
                  }
                } catch (_) {}
              }}
              onSelectCurrentProfile={async (val, name) => {
                onUpdateBox({
                  groupProfileSource: 'current',
                  groupProfileKey: val,
                  groupProfileName: name,
                });
                try {
                  const st = await bridge?.insiteFbGetStatus?.(val);
                  if (st?.connected) {
                    const cUser = String(st.cUser || '');
                    setFbStatus({ connected: true, cUser });
                    setSyncStatus({ ok: true, msg: `Switched to ${name} (FB #${cUser})` });
                    onUpdateBox({
                      groupProfileSource: 'current',
                      groupProfileKey: val,
                      groupProfileName: name,
                      groupSyncMessage: `Connected natively (${name})`,
                      groupFbAccountName: name,
                      groupFbConnected: true,
                      ...(cUser ? { groupFbUserId: cUser } : {}),
                      groupFbPostAsType: 'account',
                      groupFbPageId: '',
                      groupFbPageName: '',
                      groupFbPageUrl: '',
                      groupFbPages: [],
                    });
                    setTimeout(() => handleFetchManagedPages(true), 250);
                    return;
                  }
                } catch (_) {}
                if (bridge?.groupPostLogout) {
                  await bridge.groupPostLogout(box.id).catch(() => {});
                }
                setFbStatus({ connected: false, cUser: '' });
                setSyncStatus(null);
                onUpdateBox({
                  groupProfileSource: 'current',
                  groupProfileKey: val,
                  groupProfileName: name,
                  groupSyncMessage: '',
                  groupFbConnected: false,
                  groupFbUserId: '',
                  groupFbAccountName: '',
                  groupFbPostAsType: 'account',
                  groupFbPageId: '',
                  groupFbPageName: '',
                  groupFbPageUrl: '',
                  groupFbPages: [],
                });
              }}
              onRefreshProfiles={loadProfiles}
              onSyncCurrentProfile={handleSyncBrowserSession}
              onOpenProfile={handleOpenAccountBrowser}
              openButtonLabel="Open Browser"
              syncButtonLabel="Sync Session"
            />
            {fbStatus.connected && (
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={handleLogoutIsolated}
                  title="Clear synced session for this node"
                  style={{
                    height: '28px',
                    padding: '0 0.65rem',
                    borderRadius: '6px',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    backgroundColor: 'rgba(239, 68, 68, 0.1)',
                    color: '#EF4444',
                    fontSize: '0.6875rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <FiLogOut size={11} />
                  <span>Disconnect Node Session</span>
                </button>
              </div>
            )}

            {/* Reuse Connected FB Account from another Group Post node (for multi-node Page assignments) */}
            {!fbStatus.connected && otherConnectedFbAccounts.length > 0 && (
              <div
                style={{
                  paddingTop: '0.65rem',
                  borderTop: `1px solid ${borderCol}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.4rem',
                }}
              >
                <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: textMuted }}>
                  Or assign from existing connected FB account:
                </span>
                <Select
                  options={otherConnectedFbAccounts.map((acc) => ({
                    value: acc.boxId,
                    label: `${acc.accountName || acc.cUser} (from ${acc.boxTitle})`,
                  }))}
                  value=""
                  onChange={handleReuseConnectedAccount}
                  placeholder="Choose connected FB account..."
                  height="34px"
                />
              </div>
            )}

            {/* Post Identity Choice: Use Personal FB Account Directly OR Select Permitted Facebook Page */}
            {fbStatus.connected && (
              <div
                style={{
                  paddingTop: '0.7rem',
                  borderTop: `1px solid ${borderCol}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.6rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 600, color: textMuted }}>
                    Post As Identity
                  </span>
                  <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: '#60A5FA' }}>
                    {postAsType === 'page'
                      ? (selectedPageName ? `Page · ${selectedPageName}` : 'Select a Page')
                      : `Direct · ${accountName || fbStatus.cUser}`}
                  </span>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '4px',
                    padding: '3px',
                    borderRadius: '8px',
                    backgroundColor: isDark ? '#141619' : '#E2E8F0',
                    border: `1px solid ${borderCol}`,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectPostAsType('account')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.35rem',
                      height: '30px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: postAsType === 'account'
                        ? (isDark ? 'var(--accent-primary)' : '#FFFFFF')
                        : 'transparent',
                      color: postAsType === 'account'
                        ? (isDark ? '#FFFFFF' : 'var(--accent-primary)')
                        : textMuted,
                      fontSize: '0.71875rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      boxShadow: postAsType === 'account' ? '0 1px 3px rgba(0,0,0,0.2)' : 'none',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <FiUser size={11} />
                    <span>Direct Account</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectPostAsType('page')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.35rem',
                      height: '30px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: postAsType === 'page'
                        ? (isDark ? 'var(--accent-primary)' : '#FFFFFF')
                        : 'transparent',
                      color: postAsType === 'page'
                        ? (isDark ? '#FFFFFF' : 'var(--accent-primary)')
                        : textMuted,
                      fontSize: '0.71875rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      boxShadow: postAsType === 'page' ? '0 1px 3px rgba(0,0,0,0.2)' : 'none',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <FiFlag size={11} />
                    <span>Select Page {managedPages.length > 0 ? `(${managedPages.length})` : ''}</span>
                  </button>
                </div>

                {postAsType === 'page' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Select
                          options={managedPages.map((p) => ({
                            value: p.id || p.name,
                            label: p.id && p.id !== p.name ? `${p.name} (${p.id})` : p.name,
                          }))}
                          value={selectedPageId || selectedPageName}
                          onChange={handleSelectManagedPage}
                          placeholder={isLoadingPages ? 'Loading Pages...' : managedPages.length === 0 ? 'Click refresh or add Page' : 'Choose managed Page...'}
                          height="34px"
                          isSearchable={managedPages.length > 5}
                          isDisabled={isLoadingPages}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleFetchManagedPages(false)}
                        disabled={isLoadingPages}
                        title="Fetch Facebook Pages this account can manage"
                        style={{
                          height: '34px',
                          width: '34px',
                          borderRadius: '7px',
                          border: `1px solid ${borderCol}`,
                          backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#FFFFFF',
                          color: textMuted,
                          cursor: isLoadingPages ? 'wait' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          opacity: isLoadingPages ? 0.6 : 1,
                        }}
                      >
                        <FiRefreshCw size={13} />
                      </button>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <button
                        type="button"
                        onClick={() => setIsManualPageOpen((v) => !v)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: '2px 0',
                          fontSize: '0.6875rem',
                          fontWeight: 600,
                          color: '#60A5FA',
                          cursor: 'pointer',
                        }}
                      >
                        {isManualPageOpen ? 'Hide Manual Page Input' : '+ Add Page Manually (Name / ID)'}
                      </button>
                    </div>

                    {isManualPageOpen && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', padding: '0.6rem', borderRadius: '8px', backgroundColor: isDark ? '#141619' : '#F8FAFC', border: `1px solid ${borderCol}` }}>
                        <input
                          type="text"
                          value={manualPageName}
                          onChange={(e) => setManualPageName(e.target.value)}
                          placeholder="Page Name (exact match on Facebook)"
                          style={{
                            height: '32px',
                            padding: '0 0.6rem',
                            borderRadius: '6px',
                            border: `1px solid ${borderCol}`,
                            backgroundColor: isDark ? '#1B1E22' : '#FFFFFF',
                            color: textPrimary,
                            fontSize: '0.75rem',
                            outline: 'none',
                          }}
                        />
                        <div style={{ display: 'flex', gap: '0.4rem' }}>
                          <input
                            type="text"
                            value={manualPageIdOrUrl}
                            onChange={(e) => setManualPageIdOrUrl(e.target.value)}
                            placeholder="Optional Page ID or URL"
                            style={{
                              flex: 1,
                              height: '32px',
                              padding: '0 0.6rem',
                              borderRadius: '6px',
                              border: `1px solid ${borderCol}`,
                              backgroundColor: isDark ? '#1B1E22' : '#FFFFFF',
                              color: textPrimary,
                              fontSize: '0.75rem',
                              outline: 'none',
                            }}
                          />
                          <button
                            type="button"
                            onClick={handleAddManualPage}
                            style={{
                              height: '32px',
                              padding: '0 0.75rem',
                              borderRadius: '6px',
                              border: 'none',
                              backgroundColor: 'var(--accent-primary)',
                              color: '#FFFFFF',
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Use Page
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {loginMsg && <div style={{ fontSize: '0.6875rem', color: '#60A5FA' }}>{loginMsg}</div>}
          </div>
        )}

        {/* Group URLs */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
            padding: '0.9rem',
            borderRadius: '10px',
            border: `1px solid ${borderCol}`,
            backgroundColor: cardBg,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: textPrimary, whiteSpace: 'nowrap' }}>
                  Group Destinations
                </span>
                <span
                  style={{
                    fontSize: '0.6875rem',
                    fontWeight: 700,
                    padding: '0.12rem 0.5rem',
                    borderRadius: '999px',
                    backgroundColor: groupUrls.length > 0 ? 'rgba(50, 110, 230, 0.16)' : (isDark ? 'rgba(255,255,255,0.06)' : '#E2E8F0'),
                    color: groupUrls.length > 0 ? '#60A5FA' : textMuted,
                    flexShrink: 0,
                  }}
                >
                  {groupUrls.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !isSavedPickerOpen;
                  setIsSavedPickerOpen(next);
                  if (next) loadSavedGroups();
                }}
                title="Select saved Facebook group links from General URL"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  height: '28px',
                  padding: '0 0.65rem',
                  borderRadius: '7px',
                  border: isSavedPickerOpen
                    ? '1px solid var(--accent-primary)'
                    : `1px solid ${borderCol}`,
                  backgroundColor: isSavedPickerOpen ? 'var(--accent-primary)' : (isDark ? 'rgba(255,255,255,0.04)' : '#FFFFFF'),
                  color: isSavedPickerOpen ? '#FFFFFF' : textPrimary,
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <FiList size={12} />
                <span>Saved ({savedGroupLinks.length})</span>
              </button>
            </div>
            {groupUrls.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <div>
                  {postedUrls.filter((u) => groupUrls.includes(u)).length > 0 && (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        fontSize: '0.625rem',
                        fontWeight: 600,
                        padding: '0.15rem 0.5rem',
                        borderRadius: '999px',
                        backgroundColor: 'rgba(16, 185, 129, 0.14)',
                        color: '#10B981',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {postedUrls.filter((u) => groupUrls.includes(u)).length}/{groupUrls.length} Done
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                  {postedUrls.filter((u) => groupUrls.includes(u)).length > 0 && (
                    <button
                      type="button"
                      onClick={() => saveMemorizedPostedGroups(box.id, currentRunKey, [], onUpdateBox)}
                      title="Reset posted progress for this listing"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        height: '24px',
                        padding: '0 0.5rem',
                        borderRadius: '9999px',
                        border: 'none',
                        backgroundColor: 'rgba(255, 159, 10, 0.14)',
                        color: '#FF9F0A',
                        fontSize: '0.6875rem',
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                      }}
                    >
                      Reset
                    </button>
                  )}
                  {groupUrls.length > 1 && savedGroupLinks.length > 0 && (
                    <button
                      type="button"
                      onClick={handleSortDestinationsBySerial}
                      title="Order selected groups by Saved Serial order"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        height: '26px',
                        padding: '0 10px',
                        borderRadius: '9999px',
                        border: 'none',
                        backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
                        color: textMuted,
                        fontSize: '0.6875rem',
                        fontWeight: 500,
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                      }}
                    >
                      By Serial
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyAllGroupUrls}
                    title="Copy all group URLs"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      height: '26px',
                      padding: '0 10px',
                      borderRadius: '9999px',
                      border: 'none',
                      backgroundColor: copiedUrls ? 'rgba(48, 209, 88, 0.14)' : (isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)'),
                      color: copiedUrls ? '#30D158' : textMuted,
                      fontSize: '0.6875rem',
                      fontWeight: 500,
                      whiteSpace: 'nowrap',
                      cursor: 'pointer',
                    }}
                  >
                    {copiedUrls ? <FiCheck size={11} /> : <FiCopy size={11} />}
                    <span>{copiedUrls ? 'Copied' : 'Copy'}</span>
                  </button>
                  {groupUrls.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onUpdateBox({ groupUrls: [] })}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        height: '26px',
                        padding: '0 10px',
                        borderRadius: '9999px',
                        border: 'none',
                        backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
                        color: textMuted,
                        fontSize: '0.6875rem',
                        fontWeight: 500,
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                      }}
                    >
                      Clear all
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {isSavedPickerOpen && (
            <div
              style={{
                padding: '12px',
                borderRadius: '16px',
                border: 'none',
                backgroundColor: isDark ? 'rgba(118, 118, 128, 0.12)' : 'rgba(118, 118, 128, 0.06)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 600, letterSpacing: '-0.01em', color: textPrimary, whiteSpace: 'nowrap' }}>
                  Select from General URL
                </span>
                {filteredSavedGroups.length > 0 && (
                  <button
                    type="button"
                    onClick={addAllFilteredSavedGroups}
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      border: 'none',
                      borderRadius: '9999px',
                      color: '#FFFFFF',
                      fontSize: '0.6875rem',
                      fontWeight: 600,
                      height: '26px',
                      padding: '0 11px',
                      whiteSpace: 'nowrap',
                      cursor: 'pointer',
                    }}
                  >
                    + Add All ({filteredSavedGroups.length})
                  </button>
                )}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '0 12px',
                  height: '36px',
                  borderRadius: '9999px',
                  border: 'none',
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.07)' : '#FFFFFF',
                }}
              >
                <FiSearch size={13} style={{ color: textMuted, flexShrink: 0 }} />
                <input
                  type="text"
                  value={savedPickerSearch}
                  onChange={(e) => setSavedPickerSearch(e.target.value)}
                  placeholder="Filter saved groups..."
                  style={{
                    flex: 1,
                    border: 'none',
                    background: 'transparent',
                    color: textPrimary,
                    fontSize: '0.78rem',
                    outline: 'none',
                  }}
                />
              </div>

              {otherBoxesWithGroups.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    padding: '2px 0',
                    border: 'none',
                    backgroundColor: 'transparent',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ fontSize: '0.6875rem', fontWeight: 500, color: textMuted }}>
                      Select Unselected From
                    </span>
                    {savedPickerUnselectedSource !== 'ALL_SAVED' && (
                      <button
                        type="button"
                        onClick={() => setSavedPickerUnselectedSource('ALL_SAVED')}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--accent-primary)',
                          fontSize: '0.6875rem',
                          fontWeight: 500,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        Show All
                      </button>
                    )}
                  </div>
                  <Select
                    height="34px"
                    value={savedPickerUnselectedSource}
                    onChange={(val) => setSavedPickerUnselectedSource(val || 'ALL_SAVED')}
                    options={[
                      { value: 'ALL_SAVED', label: `All Saved Groups (${savedGroupLinks.length})` },
                      {
                        value: 'ALL_OTHER_BOXES',
                        label: `Unselected in All Other Boxes (${
                          savedGroupLinks.filter(
                            (g) => !otherBoxesWithGroups.some((ob) => ob.keySet.has(normGroupKey(g.url)))
                          ).length
                        } left)`,
                      },
                      ...otherBoxesWithGroups.map((ob) => {
                        const leftCount = savedGroupLinks.filter((g) => !ob.keySet.has(normGroupKey(g.url))).length;
                        return {
                          value: ob.boxId,
                          label: `Unselected from ${ob.displayTitle} (${ob.groupUrls.length} used · ${leftCount} left)`,
                        };
                      }),
                    ]}
                  />
                  {onUnselectFromOtherBoxes && (
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '7px',
                        fontSize: '0.6875rem',
                        color: textMuted,
                        cursor: 'pointer',
                        userSelect: 'none',
                        paddingTop: '2px',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={unselectFromOtherOnPick}
                        onChange={(e) => setUnselectFromOtherOnPick(e.target.checked)}
                        style={{ accentColor: 'var(--accent-primary)', cursor: 'pointer' }}
                      />
                      <span>Also unselect from other box when selected here</span>
                    </label>
                  )}
                </div>
              )}

              {savedCategories.length > 1 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {savedCategories.map((cat) => {
                    const active = savedPickerCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSavedPickerCategory(cat)}
                        style={{
                          height: '26px',
                          padding: '0 11px',
                          borderRadius: '9999px',
                          border: 'none',
                          backgroundColor: active ? 'var(--accent-primary)' : (isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)'),
                          color: active ? '#FFFFFF' : textMuted,
                          fontSize: '0.6875rem',
                          fontWeight: active ? 600 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {cat === 'ALL' ? 'All' : cat}
                      </button>
                    );
                  })}
                </div>
              )}

              <div
                style={{
                  maxHeight: '210px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  borderRadius: '14px',
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#FFFFFF',
                  scrollbarWidth: 'thin',
                }}
              >
                {loadingSavedGroups ? (
                  <div style={{ fontSize: '0.75rem', color: textMuted, textAlign: 'center', padding: '14px' }}>
                    Loading saved groups...
                  </div>
                ) : filteredSavedGroups.length === 0 ? (
                  <div style={{ fontSize: '0.75rem', color: textMuted, textAlign: 'center', padding: '14px' }}>
                    {savedGroupLinks.length === 0
                      ? 'No saved groups yet — add them in General URL -> Group Links.'
                      : 'No matching saved groups.'}
                  </div>
                ) : (
                  filteredSavedGroups.map((g, idx) => {
                    const selected = isSavedUrlActive(g.url);
                    const origIdx = savedGroupLinks.findIndex((x) => x.id === g.id);
                    const serialLabel = String((origIdx >= 0 ? origIdx : idx) + 1).padStart(2, '0');
                    const usedInBoxes = getBoxesContainingGroupUrl(g.url);
                    const isLastRow = idx === filteredSavedGroups.length - 1;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        title={
                          usedInBoxes.length > 0
                            ? `${g.url}\nAlready in: ${usedInBoxes.map((b) => b.displayTitle).join(', ')}`
                            : g.url
                        }
                        onClick={() => toggleSavedGroupUrl(g.url)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: '0',
                          border: 'none',
                          borderBottom: isLastRow
                            ? 'none'
                            : isDark
                              ? '0.5px solid rgba(255, 255, 255, 0.07)'
                              : '0.5px solid rgba(60, 60, 67, 0.08)',
                          backgroundColor: selected
                            ? 'var(--accent-primary-alpha)'
                            : 'transparent',
                          color: textPrimary,
                          textAlign: 'left',
                          cursor: 'pointer',
                          transition: 'background-color 0.14s ease',
                        }}
                      >
                        <div
                          style={{
                            width: '18px',
                            height: '18px',
                            borderRadius: '9999px',
                            backgroundColor: selected ? 'var(--accent-primary)' : 'transparent',
                            border: selected ? 'none' : (isDark ? '1.5px solid rgba(235,235,245,0.28)' : '1.5px solid rgba(60,60,67,0.25)'),
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#FFFFFF',
                            flexShrink: 0,
                          }}
                        >
                          {selected && <FiCheck size={10} strokeWidth={3} />}
                        </div>
                        <span
                          style={{
                            minWidth: '24px',
                            height: '20px',
                            padding: '0 6px',
                            borderRadius: '9999px',
                            backgroundColor: selected
                              ? 'var(--accent-primary-alpha)'
                              : (isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)'),
                            color: selected ? 'var(--accent-primary)' : textMuted,
                            fontSize: '0.65625rem',
                            fontWeight: 600,
                            fontVariantNumeric: 'tabular-nums',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {serialLabel}
                        </span>
                        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <span
                            style={{
                              fontSize: '0.78rem',
                              fontWeight: 500,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {g.name}
                          </span>
                          {(usedInBoxes.length > 0 || formatGroupMemberCount(g.member_count, g.member_count_num)) && (
                            <span
                              style={{
                                fontSize: '0.625rem',
                                color: textMuted,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {[
                                formatGroupMemberCount(g.member_count, g.member_count_num)
                                  ? `${formatGroupMemberCount(g.member_count, g.member_count_num)} members`
                                  : '',
                                usedInBoxes.length > 0
                                  ? `In: ${usedInBoxes.map((b) => b.displayTitle).join(', ')}`
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              height: '40px',
              padding: '0 5px 0 12px',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: isDark ? 'rgba(118, 118, 128, 0.14)' : 'rgba(118, 118, 128, 0.08)',
              boxSizing: 'border-box',
            }}
          >
            <FaFacebook size={14} style={{ color: '#1877F2', flexShrink: 0, opacity: 0.9 }} />
            <input
              type="text"
              value={groupUrlInput}
              onChange={(e) => setGroupUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddGroupUrl();
                }
              }}
              placeholder="Paste 1 or many group URL(s)..."
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: '0.78rem',
                padding: '0 4px',
                border: 'none',
                backgroundColor: 'transparent',
                color: textPrimary,
                outline: 'none',
              }}
            />
            <button
              type="button"
              onClick={handleAddGroupUrl}
              disabled={!groupUrlInput.trim()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                height: '30px',
                padding: '0 12px',
                borderRadius: '9999px',
                border: 'none',
                backgroundColor: groupUrlInput.trim()
                  ? 'var(--accent-primary)'
                  : (isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'),
                color: groupUrlInput.trim() ? '#FFFFFF' : textMuted,
                fontSize: '0.72rem',
                fontWeight: 600,
                cursor: groupUrlInput.trim() ? 'pointer' : 'not-allowed',
                transition: 'background-color 0.15s ease',
              }}
            >
              <FiPlus size={12} />
              Add
            </button>
          </div>

          {groupUrls.length === 0 ? (
            <div
              style={{
                fontSize: '0.75rem',
                color: textMuted,
                textAlign: 'center',
                padding: '16px 12px',
                borderRadius: '14px',
                backgroundColor: isDark ? 'rgba(118, 118, 128, 0.08)' : 'rgba(118, 118, 128, 0.05)',
                border: 'none',
              }}
            >
              No groups added yet. Paste a Facebook group link above.
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                maxHeight: '220px',
                overflowY: 'auto',
                borderRadius: '14px',
                backgroundColor: isDark ? 'rgba(118, 118, 128, 0.12)' : '#FFFFFF',
                scrollbarWidth: 'thin',
              }}
            >
              {groupUrls.map((u, idx) => {
                const normKey = normGroupKey(u);
                const rawNormKey = u.trim().replace(/\/+$/, '').toLowerCase();
                const savedIdx = savedGroupLinks.findIndex((g) => normGroupKey(g.url) === normKey);
                const savedMatch = savedIdx >= 0 ? savedGroupLinks[savedIdx] : undefined;
                const savedSerialLabel = savedIdx >= 0 ? `#${String(savedIdx + 1).padStart(2, '0')}` : '';
                const savedTitle = (savedMatch?.name || '').trim();
                const resolvedTitle = (savedTitle && !/^Group\s*[·#]/i.test(savedTitle) ? savedTitle : '') || resolvedDirectNames[rawNormKey] || resolvedDirectNames[normKey] || savedTitle;
                const slugMatch = u.match(/facebook\.com\/groups\/([^/?#]+)/i);
                const shortTitle = resolvedTitle || (slugMatch ? `Group · ${slugMatch[1]}` : `Facebook Group #${idx + 1}`);
                const memberDisplay = formatGroupMemberCount(savedMatch?.member_count, savedMatch?.member_count_num);
                const subMetaText = [savedSerialLabel, memberDisplay ? `${memberDisplay} members` : ''].filter(Boolean).join(' · ');
                const isDone = postedUrls.includes(u);
                const isLastDest = idx === groupUrls.length - 1;
                return (
                  <div
                    key={u}
                    title={u}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '9px 12px',
                      backgroundColor: isDone ? 'rgba(48, 209, 88, 0.08)' : 'transparent',
                      border: 'none',
                      borderBottom: isLastDest
                        ? 'none'
                        : isDark
                          ? '0.5px solid rgba(255, 255, 255, 0.07)'
                          : '0.5px solid rgba(60, 60, 67, 0.08)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroupPosted(u)}
                      title={isDone ? 'Posted for this listing (click to mark undone)' : 'Click to mark as posted'}
                      style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '9999px',
                        border: 'none',
                        backgroundColor: isDone ? 'rgba(48, 209, 88, 0.18)' : (isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.06)'),
                        color: isDone ? '#30D158' : textPrimary,
                        fontSize: '0.6875rem',
                        fontWeight: 600,
                        fontVariantNumeric: 'tabular-nums',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      {isDone ? <FiCheck size={12} strokeWidth={2.8} /> : idx + 1}
                    </button>
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <span
                        style={{
                          fontSize: '0.78rem',
                          fontWeight: 500,
                          color: textPrimary,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {shortTitle}
                      </span>
                      {subMetaText && (
                        <span
                          style={{
                            fontSize: '0.65625rem',
                            color: textMuted,
                            fontVariantNumeric: 'tabular-nums',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {subMetaText}
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
                      <button
                        type="button"
                        title="Open in site (floating canvas browser)"
                        onClick={() => {
                          if (onOpenGroupInCanvas) {
                            onOpenGroupInCanvas(u, shortTitle);
                          }
                        }}
                        style={{
                          width: '28px',
                          height: '28px',
                          borderRadius: '9999px',
                          border: 'none',
                          backgroundColor: 'transparent',
                          color: textMuted,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          transition: 'all 0.14s ease',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = 'var(--accent-primary-alpha)';
                          e.currentTarget.style.color = 'var(--accent-primary)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = 'transparent';
                          e.currentTarget.style.color = textMuted;
                        }}
                      >
                        <FiMonitor size={13} />
                      </button>
                      <button
                        type="button"
                        title="Open in external Chrome window (using this connected account)"
                        onClick={() => {
                          fetch('http://127.0.0.1:9224/group-post/open-external', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ boxId: box.id, url: u }),
                          }).catch(() => {});
                        }}
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: 'transparent',
                          color: textMuted,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          transition: 'all 0.15s ease',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = 'rgba(50, 110, 230, 0.14)';
                          e.currentTarget.style.color = '#60A5FA';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = 'transparent';
                          e.currentTarget.style.color = textMuted;
                        }}
                      >
                        <FiExternalLink size={12} />
                      </button>
                      <button
                        type="button"
                        title="Remove group"
                        onClick={() => onUpdateBox({ groupUrls: groupUrls.filter((x) => x !== u) })}
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: 'transparent',
                          color: textMuted,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          transition: 'all 0.15s ease',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.12)';
                          e.currentTarget.style.color = '#F87171';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = 'transparent';
                          e.currentTarget.style.color = textMuted;
                        }}
                      >
                        <FiTrash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Description Source (Multi-Select & Reorderable) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: isDark ? '#9BA1A8' : 'var(--text-muted)' }}>Description Source</span>
            <span style={{ fontSize: '0.72rem', color: isDark ? '#7D828A' : 'var(--text-muted)' }}>
              {selectedDescSourceIds.length === 0 ? 'None' : `${selectedDescSourceIds.length} selected`}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => onUpdateBox({ groupDescSourceIds: [] })}
              style={{
                padding: '6px 12px',
                borderRadius: '7px',
                fontSize: '0.78125rem',
                fontWeight: 600,
                cursor: 'pointer',
                border: selectedDescSourceIds.length === 0
                  ? (isDark ? '1px solid rgba(255, 255, 255, 0.18)' : '1px solid #3B82F6')
                  : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                backgroundColor: selectedDescSourceIds.length === 0
                  ? (isDark ? '#2A2D32' : '#EFF6FF')
                  : (isDark ? '#1D1F22' : '#F8FAFC'),
                color: selectedDescSourceIds.length === 0 ? (isDark ? '#ECEEF0' : '#2563EB') : (isDark ? '#7D828A' : 'var(--text-secondary)'),
              }}
            >
              None
            </button>
            {textSources.map((src) => {
              const orderIdx = selectedDescSourceIds.indexOf(src.id);
              const active = orderIdx !== -1;
              return (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => toggleDescSource(src.id)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '7px',
                    fontSize: '0.78125rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: active
                      ? (isDark ? '1px solid rgba(255, 255, 255, 0.18)' : '1px solid #3B82F6')
                      : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                    backgroundColor: active
                      ? (isDark ? '#2A2D32' : '#EFF6FF')
                      : (isDark ? '#1D1F22' : '#F8FAFC'),
                    color: active ? (isDark ? '#ECEEF0' : '#2563EB') : (isDark ? '#7D828A' : 'var(--text-secondary)'),
                  }}
                >
                  {active ? `#${orderIdx + 1} ` : ''}{src.title}
                </button>
              );
            })}
          </div>
          {selectedDescSourceIds.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.15rem' }}>
              <span style={{ fontSize: '0.6875rem', color: textMuted }}>Drag handle or arrows to adjust order:</span>
              {selectedDescSourceIds.map((sid, idx) => {
                const src = textSources.find((s) => s.id === sid) || joinedSources.find((s) => s.id === sid);
                return (
                  <div
                    key={sid}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', String(idx));
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const fromIdx = Number(e.dataTransfer.getData('text/plain'));
                      if (Number.isNaN(fromIdx) || fromIdx === idx) return;
                      const next = [...selectedDescSourceIds];
                      const [moved] = next.splice(fromIdx, 1);
                      next.splice(idx, 0, moved);
                      onUpdateBox({ groupDescSourceIds: next });
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.45rem 0.6rem',
                      borderRadius: '8px',
                      border: `1px solid ${borderCol}`,
                      backgroundColor: cardBg,
                      fontSize: '0.75rem',
                      color: textPrimary,
                      cursor: 'grab',
                    }}
                  >
                    <span style={{ color: textMuted, fontSize: '0.75rem', letterSpacing: '1px' }}>⋮⋮</span>
                    <span
                      style={{
                        fontSize: '0.6875rem',
                        fontWeight: 700,
                        padding: '0.12rem 0.4rem',
                        borderRadius: '5px',
                        backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                        color: textPrimary,
                      }}
                    >
                      #{idx + 1}
                    </span>
                    <span style={{ flex: 1, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {src?.title || sid}
                    </span>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveDescSource(idx, -1)}
                      style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: '5px',
                        border: `1px solid ${borderCol}`,
                        background: 'transparent',
                        color: idx === 0 ? textMuted : textPrimary,
                        opacity: idx === 0 ? 0.4 : 1,
                        cursor: idx === 0 ? 'default' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <FiArrowUp size={11} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === selectedDescSourceIds.length - 1}
                      onClick={() => moveDescSource(idx, 1)}
                      style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: '5px',
                        border: `1px solid ${borderCol}`,
                        background: 'transparent',
                        color: idx === selectedDescSourceIds.length - 1 ? textMuted : textPrimary,
                        opacity: idx === selectedDescSourceIds.length - 1 ? 0.4 : 1,
                        cursor: idx === selectedDescSourceIds.length - 1 ? 'default' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <FiArrowDown size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Images Attached Source */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: isDark ? '#9BA1A8' : 'var(--text-muted)' }}>Images Attached Source</span>
            <span style={{ fontSize: '0.72rem', color: isDark ? '#7D828A' : 'var(--text-muted)' }}>
              {selectedImgSourceIds.length === 0 ? 'None' : `${selectedImgSourceIds.length} selected`}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => onUpdateBox({ groupImageSourceIds: [] })}
              style={{
                padding: '6px 12px',
                borderRadius: '7px',
                fontSize: '0.78125rem',
                fontWeight: 600,
                cursor: 'pointer',
                border: selectedImgSourceIds.length === 0
                  ? (isDark ? '1px solid rgba(255, 255, 255, 0.18)' : '1px solid #3B82F6')
                  : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                backgroundColor: selectedImgSourceIds.length === 0
                  ? (isDark ? '#2A2D32' : '#EFF6FF')
                  : (isDark ? '#1D1F22' : '#F8FAFC'),
                color: selectedImgSourceIds.length === 0 ? (isDark ? '#ECEEF0' : '#2563EB') : (isDark ? '#7D828A' : 'var(--text-secondary)'),
              }}
            >
              None
            </button>
            {imageSources.map((src, i) => {
              const active = selectedImgSourceIds.includes(src.id);
              return (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => toggleImageSource(src.id)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '7px',
                    fontSize: '0.78125rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: active
                      ? (isDark ? '1px solid rgba(255, 255, 255, 0.18)' : '1px solid #3B82F6')
                      : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                    backgroundColor: active
                      ? (isDark ? '#2A2D32' : '#EFF6FF')
                      : (isDark ? '#1D1F22' : '#F8FAFC'),
                    color: active ? (isDark ? '#ECEEF0' : '#2563EB') : (isDark ? '#7D828A' : 'var(--text-secondary)'),
                  }}
                >
                  #{i + 1} {src.title}
                </button>
              );
            })}
          </div>
          {selectedImgSourceIds.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.2rem' }}>
              <div style={{ fontSize: '0.72rem', color: isDark ? '#7D828A' : 'var(--text-muted)' }}>Drag handle or arrows to adjust order:</div>
              {selectedImgSourceIds.map((sid, idx) => {
                const src = joinedSources.find((s) => s.id === sid);
                if (!src) return null;
                return (
                  <div
                    key={sid}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.45rem 0.65rem',
                      borderRadius: '8px',
                      backgroundColor: isDark ? '#1D1F22' : '#F8FAFC',
                      border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1',
                      fontSize: '0.78125rem',
                      color: isDark ? '#ECEEF0' : '#0F172A',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                      <span style={{ color: isDark ? '#586069' : '#94A3B8', letterSpacing: '1px', fontSize: '0.75rem' }}>⋮⋮</span>
                      <span>#{idx + 1} {src.title}</span>
                    </span>
                    <div style={{ display: 'flex', gap: '0.25rem' }}>
                      <button
                        type="button"
                        onClick={() => moveImageSource(idx, -1)}
                        style={{
                          padding: '3px 5px',
                          borderRadius: '5px',
                          border: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #CBD5E1',
                          backgroundColor: isDark ? '#25282B' : '#FFFFFF',
                          color: isDark ? '#9BA1A8' : '#64748B',
                          cursor: 'pointer',
                          display: 'flex',
                        }}
                      >
                        <FiArrowUp size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveImageSource(idx, 1)}
                        style={{
                          padding: '3px 5px',
                          borderRadius: '5px',
                          border: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #CBD5E1',
                          backgroundColor: isDark ? '#25282B' : '#FFFFFF',
                          color: isDark ? '#9BA1A8' : '#64748B',
                          cursor: 'pointer',
                          display: 'flex',
                        }}
                      >
                        <FiArrowDown size={11} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Auto-click Post Switch Row */}
        {processMode === 'direct_isolated' && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
              padding: '0.65rem 0.75rem',
              borderRadius: '8px',
              border: `1px solid ${borderCol}`,
              backgroundColor: cardBg,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.78125rem', fontWeight: 600, color: textPrimary }}>
                <span className="ea-desktop-only">Auto-Publish to Groups</span>
                <span className="ea-mobile-only">Auto-Publish</span>
              </div>
              <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: textMuted }}>
                Automatically click Post after filling photos &amp; caption
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoPublish}
              onClick={() => onUpdateBox({ groupAutoPublish: !autoPublish })}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                padding: 0,
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  color: autoPublish ? '#10B981' : textMuted,
                }}
              >
                {autoPublish ? 'Auto' : 'Manual'}
              </span>
              <div
                className="ea-apple-switch-track"
                data-checked={autoPublish ? 'true' : 'false'}
                style={{
                  width: '36px',
                  height: '20px',
                  borderRadius: '999px',
                  backgroundColor: autoPublish ? '#10B981' : (isDark ? '#374151' : '#CBD5E1'),
                  padding: '2px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: autoPublish ? 'flex-end' : 'flex-start',
                  transition: 'background-color 0.18s ease',
                }}
              >
                <div
                  className="ea-apple-switch-knob"
                  style={{
                    width: '16px',
                    height: '16px',
                    borderRadius: '50%',
                    backgroundColor: '#FFFFFF',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.3)',
                  }}
                />
              </div>
            </button>
          </div>
        )}

        {/* Auto-Run on Workflow Toggle */}
        {processMode !== 'extension' && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
              padding: '0.65rem 0.75rem',
              borderRadius: '9px',
              backgroundColor: cardBg,
              border: `1px solid ${borderCol}`,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.78125rem', fontWeight: 600, color: textPrimary }}>
                <span className="ea-desktop-only">Auto-Run on Workflow</span>
                <span className="ea-mobile-only">Auto-Run</span>
              </div>
              <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: textMuted }}>
                Automatically launch into Multi-Tab Group Browser when workflow finishes
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(box.autoRun && box.groupAutoRunOnWorkflow !== false)}
              onClick={() => {
                const cur = Boolean(box.autoRun && box.groupAutoRunOnWorkflow !== false);
                onUpdateBox({ autoRun: !cur, groupAutoRunOnWorkflow: !cur });
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                padding: 0,
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  color: box.autoRun && box.groupAutoRunOnWorkflow !== false ? '#10B981' : textMuted,
                }}
              >
                {box.autoRun && box.groupAutoRunOnWorkflow !== false ? 'Auto' : 'Manual'}
              </span>
              <div
                className="ea-apple-switch-track"
                data-checked={box.autoRun && box.groupAutoRunOnWorkflow !== false ? 'true' : 'false'}
                style={{
                  width: '36px',
                  height: '20px',
                  borderRadius: '999px',
                  backgroundColor: box.autoRun && box.groupAutoRunOnWorkflow !== false ? '#10B981' : (isDark ? '#374151' : '#CBD5E1'),
                  padding: '2px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: box.autoRun && box.groupAutoRunOnWorkflow !== false ? 'flex-end' : 'flex-start',
                  transition: 'background-color 0.18s ease',
                }}
              >
                <div
                  className="ea-apple-switch-knob"
                  style={{
                    width: '16px',
                    height: '16px',
                    borderRadius: '50%',
                    backgroundColor: '#FFFFFF',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.3)',
                  }}
                />
              </div>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export const GroupPostPayloadPanel: React.FC<GroupPostSharedProps> = ({
  box,
  isDark,
  joinedSources,
  onUpdateBox,
  onRunGroupPost,
  onRunAllGroupPosts,
  allEnabledGroupBoxesCount = 0,
}) => {
  const [isRunning, setIsRunning] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [postedSyncTick, setPostedSyncTick] = useState(0);
  const [runResults, setRunResults] = useState<Array<{ url: string; status: string; error?: string }>>(
    Array.isArray(box.groupLastResults) ? box.groupLastResults : []
  );

  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  const processMode: 'direct_isolated' | 'extension' = box.groupProcessMode || 'direct_isolated';
  const groupUrls: string[] = Array.isArray(box.groupUrls) ? box.groupUrls : [];
  const autoPublish: boolean = Boolean(box.groupAutoPublish);

  const {
    selectedDescText,
    combinedDescription,
    baseDescriptionText,
    isDescriptionEdited,
    orderedImageEntries,
    orderedImages,
  } = resolveGroupPostPayload(box, joinedSources);
  const currentRunKey = computeGroupPostRunKey(combinedDescription, orderedImages);
  const postedUrls = React.useMemo(
    () => getMemorizedPostedGroups(box, currentRunKey),
    [box, currentRunKey, postedSyncTick]
  );
  const postedInListCount = postedUrls.filter((u) => groupUrls.includes(u)).length;
  const remainingUrls = groupUrls.filter((u) => !postedUrls.includes(u));

  useEffect(() => {
    const onUpdated = (e: any) => {
      if (!e?.detail?.boxId || e.detail.boxId === box.id) {
        setPostedSyncTick((t) => t + 1);
      }
    };
    window.addEventListener('bave_group_posted_updated', onUpdated);
    return () => window.removeEventListener('bave_group_posted_updated', onUpdated);
  }, [box.id]);

  const dedupeResults = (arr: Array<{ url: string; status: string; error?: string }>) => {
    const map = new Map<string, { url: string; status: string; error?: string }>();
    for (const r of arr) {
      if (r && r.url) map.set(r.url, r);
    }
    return Array.from(map.values());
  };

  // Poll companion live serial run status on mount and while running
  useEffect(() => {
    if (bridge?.groupViewOpen) return;
    let active = true;
    let timer: any = null;
    let wasRunning = isRunning;

    const pollStatus = async () => {
      try {
        const res = await fetch(`http://127.0.0.1:9224/group-post/run-status?boxId=${encodeURIComponent(box.id)}`);
        const st = await res.json();
        if (!active || !st?.ok) return;
        const list = Array.isArray(st.results) ? dedupeResults(st.results) : [];
        if (list.length > 0) {
          setRunResults(list);
          // Immediately memorize every posted group so page refresh never restarts from Group 1!
          const newlyPosted = list.filter((r) => r.status === 'posted').map((r) => r.url);
          if (newlyPosted.length > 0) {
            const currentMem = getMemorizedPostedGroups(box, currentRunKey);
            const hasNew = newlyPosted.some((u) => !currentMem.includes(u));
            if (hasNew) {
              saveMemorizedPostedGroups(box.id, currentRunKey, [...currentMem, ...newlyPosted], onUpdateBox);
            }
          }
        }
        if (st.running) {
          wasRunning = true;
          setIsRunning(true);
          if (st.message) setStatusMsg(st.message);
          timer = setTimeout(pollStatus, 900);
        } else {
          if (wasRunning) {
            wasRunning = false;
            setIsRunning(false);
            if (st.message) setStatusMsg(st.message);
            if (list.length > 0) onUpdateBox({ groupLastResults: list });
          }
        }
      } catch (_) {
        if (active && wasRunning) {
          timer = setTimeout(pollStatus, 1500);
        }
      }
    };

    pollStatus();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [box.id, isRunning, currentRunKey]);

  const handleStopGroupPost = async () => {
    try {
      setStatusMsg('Stopping Group Post...');
      await fetch('http://127.0.0.1:9224/group-post/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boxId: box.id }),
      });
    } catch (_) {}
    setIsRunning(false);
    setStatusMsg('Stopped by user.');
  };

  const handleRunGroupPost = async () => {
    if (processMode === 'extension') {
      setIsRunning(true);
      setStatusMsg('Pushing Group Post payload to Chrome Extension...');
      try {
        await fetch('http://127.0.0.1:9224/social-dispatch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            boxId: box.id,
            title: box.title || 'Group Post',
            platform: 'facebook_group',
            description: combinedDescription,
            images: orderedImages,
            groupUrls,
          }),
        });
        setStatusMsg('Pushed to Extension! Open a Facebook Group tab and click Fill Active Page.');
      } catch (e: any) {
        setStatusMsg(e?.message || 'Failed to push to companion (:9224)');
      }
      setIsRunning(false);
      return;
    }

    if (groupUrls.length === 0) {
      setStatusMsg('Add at least one Group URL in Group Post Settings.');
      return;
    }

    if (onRunGroupPost && bridge?.groupViewOpen) {
      onRunGroupPost();
      return;
    }

    const targetUrls = remainingUrls.length > 0 ? remainingUrls : groupUrls;
    if (remainingUrls.length === 0 && postedInListCount > 0) {
      saveMemorizedPostedGroups(box.id, currentRunKey, [], onUpdateBox);
    }

    setIsRunning(true);
    setRunResults([]);
    setStatusMsg(
      postedInListCount > 0 && remainingUrls.length > 0
        ? `Resuming ${remainingUrls.length} remaining group(s) (skipping ${postedInListCount} already posted)...`
        : `Starting serial run for ${targetUrls.length} group(s)...`
    );
    try {
      const res = await fetch('http://127.0.0.1:9224/group-post/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          boxId: box.id,
          groupUrls: targetUrls,
          description: combinedDescription,
          imageUrls: orderedImages,
          autoPublish,
          postAsType: box.groupFbPostAsType === 'page' ? 'page' : 'account',
          pageId: String(box.groupFbPageId || ''),
          pageName: String(box.groupFbPageName || ''),
        }),
      }).then((r) => r.json());
      if (!res?.ok) {
        setStatusMsg(res?.error || 'Group Post failed to start.');
        setIsRunning(false);
      }
    } catch (e: any) {
      setStatusMsg(e?.message || 'Group Post failed.');
      setIsRunning(false);
    }
  };

  const borderCol = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(60, 60, 67, 0.09)';
  const rowDivider = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(60, 60, 67, 0.08)';
  const cardBg = isDark ? '#252528' : '#FFFFFF';
  const pillBg = isDark ? 'rgba(120, 120, 128, 0.2)' : 'rgba(120, 120, 128, 0.1)';
  const pillBorder = isDark ? '0.5px solid rgba(255, 255, 255, 0.1)' : '0.5px solid rgba(60, 60, 67, 0.12)';
  const textPrimary = isDark ? '#F5F5F7' : '#1C1C1E';
  const textMuted = isDark ? 'rgba(235, 235, 245, 0.6)' : 'rgba(60, 60, 67, 0.68)';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      {/* Joined Inputs Card */}
      <div
        className="ea-gp-card"
        style={{
          padding: '12px 14px',
          borderRadius: '14px',
          backgroundColor: cardBg,
          border: `1px solid ${borderCol}`,
        }}
      >
        <div style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted, marginBottom: '0.55rem', letterSpacing: '-0.01em' }}>
          Joined Inputs ({joinedSources.length})
        </div>
        {joinedSources.length === 0 ? (
          <div style={{ fontSize: '0.75rem', color: textMuted, opacity: 0.8 }}>
            No boxes joined yet. Connect Content, Format, or Image nodes to this box.
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {joinedSources.map((s) => (
              <span
                key={s.id}
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 500,
                  padding: '4px 11px',
                  borderRadius: '9999px',
                  backgroundColor: pillBg,
                  color: textPrimary,
                  border: pillBorder,
                }}
              >
                {s.title}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Group Post Payload Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.5rem',
          padding: '2px 2px 0',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
          <span style={{ fontSize: '0.875rem', fontWeight: 600, color: textPrimary, letterSpacing: '-0.015em' }}>
            Group Post Payload
          </span>
          {box.groupFbConnected && (
            <span
              style={{
                fontSize: '0.71875rem',
                fontWeight: 600,
                color: box.groupFbPostAsType === 'page' && box.groupFbPageName
                  ? (isDark ? '#5AC8FA' : '#007AFF')
                  : (isDark ? '#30D158' : '#1F9D45'),
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {box.groupFbPostAsType === 'page' && box.groupFbPageName
                ? `Posting as Page: ${box.groupFbPageName}`
                : `Posting as Account: ${box.groupFbAccountName || box.groupFbUserId}`}
            </span>
          )}
        </div>
        <span
          style={{
            fontSize: '0.71875rem',
            fontWeight: 600,
            padding: '3px 10px',
            borderRadius: '9999px',
            backgroundColor: pillBg,
            color: textMuted,
            border: pillBorder,
            flexShrink: 0,
          }}
        >
          {processMode === 'extension' ? 'Extension' : `${groupUrls.length} Groups`}
        </span>
      </div>

      {/* Description Box (View / Edit Switch) */}
      <EditableDescriptionBox
        boxId={box.id}
        baseDescription={baseDescriptionText}
        effectiveDescription={selectedDescText}
        isEdited={isDescriptionEdited}
        isDark={isDark}
        label="Description"
        onUpdateBox={onUpdateBox}
      />

      {/* Images Grid Card */}
      <div
        className="ea-gp-card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.55rem',
          padding: '12px 14px',
          borderRadius: '14px',
          border: `1px solid ${borderCol}`,
          backgroundColor: cardBg,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted }}>
            Images ({orderedImageEntries.length})
          </span>
        </div>
        {orderedImageEntries.length > 0 ? (
          <div style={{ maxHeight: '300px', overflowY: 'auto' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}>
              {orderedImageEntries.map((entry, idx) => (
                <div
                  key={`${entry.url}-${idx}`}
                  style={{
                    position: 'relative',
                    aspectRatio: '1 / 1',
                    borderRadius: '10px',
                    overflow: 'hidden',
                    border: `0.5px solid ${borderCol}`,
                    backgroundColor: isDark ? '#1C1C1E' : '#E5E5EA',
                  }}
                >
                  <img src={entry.url} alt={`#${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                  <span
                    style={{
                      position: 'absolute',
                      left: '5px',
                      bottom: '5px',
                      fontSize: '0.625rem',
                      fontWeight: 600,
                      padding: '1px 6px',
                      borderRadius: '9999px',
                      backgroundColor: 'rgba(0, 0, 0, 0.68)',
                      backdropFilter: 'blur(6px)',
                      color: '#FFFFFF',
                    }}
                  >
                    #{idx + 1}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div
            style={{
              padding: '12px',
              borderRadius: '10px',
              backgroundColor: isDark ? 'rgba(118, 118, 128, 0.1)' : '#F5F5F7',
              fontSize: '0.75rem',
              color: textMuted,
              textAlign: 'center',
            }}
          >
            No images attached yet.
          </div>
        )}
      </div>

      {/* Group Run Status (Inset Grouped List) */}
      {runResults.length > 0 && (
        <div
          className="ea-gp-card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            maxHeight: '164px',
            overflowY: 'auto',
            borderRadius: '14px',
            backgroundColor: cardBg,
            border: `1px solid ${borderCol}`,
          }}
        >
          {dedupeResults(runResults).map((r, rIdx, rArr) => (
            <div
              key={r.url}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                fontSize: '0.72rem',
                padding: '8px 14px',
                borderBottom: rIdx < rArr.length - 1 ? `1px solid ${rowDivider}` : 'none',
              }}
            >
              <span style={{ color: textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                {r.url}
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  color: r.status === 'error'
                    ? (isDark ? '#FF453A' : '#FF3B30')
                    : r.status === 'skipped'
                    ? (isDark ? '#FFD60A' : '#B25000')
                    : (isDark ? '#30D158' : '#1F9D45'),
                  fontWeight: 600,
                  flexShrink: 0,
                }}
              >
                {r.status === 'error' ? <FiAlertCircle size={11} /> : <FiCheckCircle size={11} />}
                {r.status}
              </span>
            </div>
          ))}
        </div>
      )}

      {statusMsg && (
        <div
          style={{
            fontSize: '0.72rem',
            color: isRunning ? (isDark ? '#FFD60A' : '#B25000') : (isDark ? '#5AC8FA' : '#007AFF'),
            padding: '9px 12px',
            borderRadius: '12px',
            backgroundColor: isRunning
              ? 'rgba(255, 214, 10, 0.12)'
              : (isDark ? 'rgba(10, 132, 255, 0.12)' : 'rgba(0, 122, 255, 0.08)'),
            fontWeight: 600,
          }}
        >
          {statusMsg}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {isRunning ? (
          <button
            type="button"
            className="ea-gp-danger-btn"
            onClick={handleStopGroupPost}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '7px',
              height: '40px',
              padding: '0 18px',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: isDark ? '#FF453A' : '#FF3B30',
              color: '#FFFFFF',
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <FiSquare size={13} />
            Stop Group Post
          </button>
        ) : (
          <button
            type="button"
            className="ea-gp-primary-btn"
            onClick={handleRunGroupPost}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '7px',
              height: '40px',
              padding: '0 18px',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: isDark ? '#0A84FF' : '#007AFF',
              color: '#FFFFFF',
              fontSize: '0.8125rem',
              fontWeight: 600,
              boxShadow: '0 1px 4px rgba(10, 132, 255, 0.28)',
              cursor: 'pointer',
            }}
          >
            <FiPlay size={13} />
            {postedInListCount > 0 && remainingUrls.length > 0
              ? `Resume Group Post (${remainingUrls.length} Left · ${postedInListCount} Done)`
              : postedInListCount > 0 && remainingUrls.length === 0 && groupUrls.length > 0
                ? `All ${groupUrls.length} Posted ✓ — Run Again`
                : `Run Group Post (${groupUrls.length} Groups)`}
          </button>
        )}

        {!isRunning && processMode !== 'extension' && allEnabledGroupBoxesCount > 1 && onRunAllGroupPosts && (
          <button
            type="button"
            className="ea-gp-secondary-btn"
            onClick={onRunAllGroupPosts}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '7px',
              height: '38px',
              padding: '0 16px',
              borderRadius: '9999px',
              border: pillBorder,
              backgroundColor: pillBg,
              color: textPrimary,
              fontSize: '0.78125rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <FiLayers size={13} />
            Run All {allEnabledGroupBoxesCount} FB Groups Together (Parallel Tabs)
          </button>
        )}
      </div>
    </div>
  );
};
