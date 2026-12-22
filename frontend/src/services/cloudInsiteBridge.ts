import { apiUrl, resolveMediaUrl } from './apiClient';

type Listener = (data: any) => void;

async function execWorker(endpoint: string, payload: Record<string, any> = {}, longRunning = false): Promise<any> {
  if (!longRunning && !endpoint.includes('chatgpt/run') && !endpoint.includes('facebook/publish')) {
    const resp = await fetch(apiUrl('/api/mobile/worker/exec'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint, payload }),
    });
    return resp.json();
  }

  // Long-running browser tasks run asynchronously on VPS and poll every 2s (avoids Cloudflare 100s timeout)
  const startResp = await fetch(apiUrl('/api/mobile/worker/jobs'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint, payload }),
  });
  const startData = await startResp.json();
  if (!startData?.ok || !startData?.jobId) {
    return { ok: false, success: false, error: startData?.error || 'Failed to start VPS browser job' };
  }

  const jobId = String(startData.jobId);
  const deadline = Date.now() + 15 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    const pollResp = await fetch(apiUrl(`/api/mobile/worker/jobs/${encodeURIComponent(jobId)}`));
    const pollData = await pollResp.json().catch(() => null);
    const job = pollData?.job;
    if (!job) continue;
    if (job.status === 'done') {
      return job.result || { ok: true };
    }
    if (job.status === 'error') {
      return { ok: false, success: false, error: job.error || 'VPS browser task failed' };
    }
  }
  return { ok: false, success: false, error: 'VPS browser job timed out' };
}

export function installCloudInsiteBridge(): void {
  if (typeof window === 'undefined') return;
  const existing = (window as any).electronInsiteBridge;
  if (existing && existing.isElectron) return;
  if (existing && existing.isCloudBridge) return;

  const insiteStateListeners = new Set<Listener>();
  const insiteProgressListeners = new Set<Listener>();
  const groupStateListeners = new Set<Listener>();
  const groupUrlListeners = new Set<Listener>();
  const groupFocusListeners = new Set<Listener>();
  const mpUrlListeners = new Set<Listener>();
  const mpProgressListeners = new Set<Listener>();
  const mpStateListeners = new Set<Listener>();
  const memberSyncProgressListeners = new Set<Listener>();
  const memberCountUpdatedListeners = new Set<Listener>();

  const emitAll = (set: Set<Listener>, payload: any) => {
    set.forEach((cb) => {
      try {
        cb(payload);
      } catch (e) {
        console.warn('[CloudInsiteBridge] listener error:', e);
      }
    });
  };

  let insiteState: {
    open: boolean;
    visible: boolean;
    activeTabId: string;
    activeTabIdByCanvas: Record<string, string>;
    activeCanvasId: string;
    tabs: any[];
    isRunning: boolean;
    runningNodeId: string;
    activeRunningNodeIds: string[];
    lastError: string;
  } = {
    open: false,
    visible: false,
    activeTabId: '',
    activeTabIdByCanvas: {},
    activeCanvasId: '',
    tabs: [],
    isRunning: false,
    runningNodeId: '',
    activeRunningNodeIds: [],
    lastError: '',
  };

  const emitInsiteState = () => {
    emitAll(insiteStateListeners, {
      ...insiteState,
      tabs: insiteState.tabs.map((t) => ({ ...t })),
      activeTabIdByCanvas: { ...insiteState.activeTabIdByCanvas },
      activeRunningNodeIds: [...insiteState.activeRunningNodeIds],
    });
  };

  let groupTabs: any[] = [];
  let groupTabSeq = 1;
  let mpSessions: Record<string, { url: string; profileKey: string; title?: string }> = {};

  const emitGroupState = () => {
    emitAll(groupStateListeners, {
      tabs: groupTabs.map((t) => ({ ...t })),
      open: groupTabs.length > 0,
    });
  };

  const activeProfileKeyFromTab = (tabId?: string, fallback = 'Default') => {
    const t = insiteState.tabs.find((x) => x.id === tabId) || insiteState.tabs.find((x) => x.id === insiteState.activeTabId) || insiteState.tabs[0];
    return t?.profileKey || fallback;
  };

  const bridge = {
    isElectron: false,
    isCloudBridge: true,

    // Partition cookies (handled cleanly via VPS persistent browser contexts)
    setPartitionCookies: async (partition: string, cookies: any[]) =>
      execWorker('/insite/profile/import-cookies', { profileKey: partition || 'Default', cookies }),
    clearPartitionCookies: async () => ({ ok: true }),

    // ── Multi-Tab Insite Browser ──
    insiteTabsGetState: async () => ({ ...insiteState }),

    insiteTabsOpen: async (payload: any = {}) => {
      const urls: string[] = Array.isArray(payload.tabUrls) && payload.tabUrls.length
        ? payload.tabUrls
        : [payload.url || 'https://chatgpt.com'];
      const canvasId = String(payload.canvasId || '');
      const boxId = String(payload.boxId || payload.nodeId || '');
      const profileKey = String(payload.profileKey || 'Default');
      const profileName = String(payload.profileName || profileKey);
      const groupName = String(payload.groupName || 'Insite');

      // Keep tabs scoped by box/canvas when preserveExistingTabs is set or append cleanly
      const kept = insiteState.tabs.filter((t) => (boxId ? t.boxId !== boxId : true));
      const created = urls.map((u, idx) => ({
        id: `cloud_tab_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        index: kept.length + idx,
        title: payload.boxLabel || groupName || 'Cloud Tab',
        url: u,
        profileKey,
        profileName,
        boxId,
        boxLabel: payload.boxLabel || groupName,
        canvasId,
        platform: payload.platform || 'chatgpt',
        groupName,
        isLoading: false,
        status: 'ready',
        statusMessage: 'Connected to VPS Browser',
      }));
      insiteState.tabs = [...kept, ...created];
      insiteState.open = true;
      insiteState.visible = payload.visible !== false;
      insiteState.activeCanvasId = canvasId || insiteState.activeCanvasId;
      if (created[0]) {
        insiteState.activeTabId = created[0].id;
        if (canvasId) insiteState.activeTabIdByCanvas[canvasId] = created[0].id;
        void execWorker('/insite/profile/open', { profileKey, url: created[0].url }).catch(() => {});
      }
      emitInsiteState();
      return { ok: true, tabs: insiteState.tabs };
    },

    insiteTabsSwitch: async (payloadOrTabId: any) => {
      const tabId = typeof payloadOrTabId === 'string' ? payloadOrTabId : String(payloadOrTabId?.tabId || '');
      const tab = insiteState.tabs.find((t) => t.id === tabId);
      if (tab) {
        insiteState.activeTabId = tab.id;
        if (tab.canvasId) insiteState.activeTabIdByCanvas[tab.canvasId] = tab.id;
        emitInsiteState();
        await execWorker('/insite/profile/open', { profileKey: tab.profileKey || 'Default', url: tab.url }).catch(() => {});
      }
      return { ok: true };
    },

    insiteTabsNew: async (payload: any = {}) => {
      const profileKey = String(payload.profileKey || activeProfileKeyFromTab());
      const url = String(payload.url || 'https://chatgpt.com');
      const newTab = {
        id: `cloud_tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        index: insiteState.tabs.length,
        title: 'New Cloud Tab',
        url,
        profileKey,
        profileName: payload.profileName || profileKey,
        canvasId: payload.canvasId || insiteState.activeCanvasId,
        isLoading: false,
        status: 'ready',
      };
      insiteState.tabs = [...insiteState.tabs, newTab];
      insiteState.activeTabId = newTab.id;
      insiteState.open = true;
      emitInsiteState();
      await execWorker('/insite/profile/open', { profileKey, url }).catch(() => {});
      return { ok: true, tab: newTab };
    },

    insiteTabsCloseTab: async ({ tabId }: { tabId?: string } = {}) => {
      insiteState.tabs = insiteState.tabs.filter((t) => t.id !== tabId);
      if (insiteState.activeTabId === tabId) {
        insiteState.activeTabId = insiteState.tabs[0]?.id || '';
      }
      if (insiteState.tabs.length === 0) insiteState.open = false;
      emitInsiteState();
      return { ok: true };
    },

    insiteTabsNav: async ({ tabId, action, url }: { tabId?: string; action?: string; url?: string } = {}) => {
      const tab = insiteState.tabs.find((t) => t.id === (tabId || insiteState.activeTabId));
      const profileKey = tab?.profileKey || 'Default';
      const navType = action === 'go' ? 'goto' : String(action || 'reload');
      const res = await execWorker('/insite/profile/nav-action', { profileKey, type: navType, url }).catch(() => null);
      if (tab && res?.url) {
        tab.url = res.url;
        if (res.title) tab.title = res.title;
        emitInsiteState();
      }
      return { ok: true, ...(res || {}) };
    },

    insiteTabsSetBounds: async () => ({ ok: true }),
    insiteTabsSetFocusCanvas: async ({ canvasId }: { canvasId?: string } = {}) => {
      if (canvasId) insiteState.activeCanvasId = canvasId;
      emitInsiteState();
      return { ok: true };
    },
    insiteTabsSetVisible: async (visibleOrPayload: any) => {
      const vis = typeof visibleOrPayload === 'object' ? Boolean(visibleOrPayload?.visible) : Boolean(visibleOrPayload);
      insiteState.visible = vis;
      emitInsiteState();
      return { ok: true };
    },
    insiteTabsCloseAll: async () => {
      insiteState.tabs = [];
      insiteState.open = false;
      insiteState.visible = false;
      insiteState.activeTabId = '';
      emitInsiteState();
      return { ok: true };
    },
    insiteTabsClearSession: async ({ profileKey }: { profileKey?: string } = {}) => {
      await execWorker('/insite/profile/close', { profileKey: profileKey || 'Default' }).catch(() => {});
      return { ok: true };
    },
    insiteTabsSyncCookies: async () => ({ ok: true, syncedCount: 0, message: 'Server browser keeps its own persistent VPS profile session.' }),
    insiteTabsShowSettingsMenu: async () => ({ ok: false }),
    insiteTabsStop: async () => {
      insiteState.isRunning = false;
      insiteState.activeRunningNodeIds = [];
      emitInsiteState();
      return { ok: true };
    },
    insiteTabsClearOutputs: async () => ({ ok: true }),
    insiteTabsReadOutputFile: async (filename: string) => ({
      ok: Boolean(filename),
      url: resolveMediaUrl(filename),
      dataUrl: resolveMediaUrl(filename),
    }),

    insiteTabsRunEnhance: async (payload: any = {}) => {
      const nodeId = String(payload.nodeId || payload.boxId || '');
      insiteState.isRunning = true;
      if (nodeId) insiteState.activeRunningNodeIds = Array.from(new Set([...insiteState.activeRunningNodeIds, nodeId]));
      insiteState.open = true;
      emitInsiteState();
      emitAll(insiteProgressListeners, {
        kind: 'enhance',
        nodeId,
        boxId: nodeId,
        canvasId: payload.canvasId || '',
        step: 'running',
        message: 'Running Enhance IMG in Cloud VPS Browser...',
      });
      try {
        const res = await execWorker('/insite/chatgpt/run-enhance', {
          profileKey: payload.profileKey || 'Profile 15',
          runId: payload.listingCode || `enhance_${Date.now()}`,
          tabUrls: payload.tabUrls,
          images: payload.images || [],
          prompt: payload.prompt || '',
        });
        const resolvedPhotosMap: Record<number, string> = {};
        if (res?.photosMap && typeof res.photosMap === 'object') {
          Object.entries(res.photosMap).forEach(([k, v]) => {
            resolvedPhotosMap[Number(k)] = resolveMediaUrl(String(v));
          });
        }
        emitAll(insiteProgressListeners, {
          kind: 'enhance',
          nodeId,
          boxId: nodeId,
          canvasId: payload.canvasId || '',
          step: res?.ok ? 'done' : 'error',
          photosMap: resolvedPhotosMap,
          message: res?.ok ? `Enhanced ${res?.completed || 0} photos in Cloud Browser ✓` : (res?.error || 'Enhance failed'),
        });
        return { ...res, photosMap: resolvedPhotosMap };
      } finally {
        insiteState.isRunning = false;
        insiteState.activeRunningNodeIds = insiteState.activeRunningNodeIds.filter((x) => x !== nodeId);
        emitInsiteState();
      }
    },

    insiteTabsRunHero: async (payload: any = {}) => {
      const nodeId = String(payload.nodeId || payload.boxId || '');
      insiteState.isRunning = true;
      if (nodeId) insiteState.activeRunningNodeIds = Array.from(new Set([...insiteState.activeRunningNodeIds, nodeId]));
      insiteState.open = true;
      emitInsiteState();
      emitAll(insiteProgressListeners, {
        kind: 'hero',
        nodeId,
        boxId: nodeId,
        canvasId: payload.canvasId || '',
        step: 'running',
        message: 'Generating Hero Image in Cloud VPS Browser...',
      });
      try {
        const res = await execWorker('/insite/chatgpt/run-hero', {
          profileKey: payload.profileKey || 'Profile 15',
          runId: payload.listingCode || `hero_${Date.now()}`,
          tabUrls: payload.tabUrls,
          skipTab1: Boolean(payload.skipTab1),
          initialPrompt: payload.initialPrompt || '',
          referenceImage: payload.referenceImage || '',
          images: payload.images || [],
          prefix: payload.prefix || 'hero',
        });
        const imgUrl = res?.downloaded_image_url ? resolveMediaUrl(res.downloaded_image_url) : '';
        emitAll(insiteProgressListeners, {
          kind: 'hero',
          nodeId,
          boxId: nodeId,
          canvasId: payload.canvasId || '',
          step: res?.ok ? 'done' : 'error',
          message: res?.ok ? 'Hero image generated ✓' : (res?.error || 'Hero generation failed'),
        });
        return {
          ...res,
          downloaded_image_url: imgUrl,
          downloaded_data_url: imgUrl,
        };
      } finally {
        insiteState.isRunning = false;
        insiteState.activeRunningNodeIds = insiteState.activeRunningNodeIds.filter((x) => x !== nodeId);
        emitInsiteState();
      }
    },

    insiteTabsSocialAutofill: async (payload: any = {}) => {
      const profileKey = String(payload.profileKey || 'Default');
      const targetUrl = String(payload.targetUrl || 'https://www.facebook.com');
      if (payload.openOnly) {
        await execWorker('/insite/profile/open', { profileKey, url: targetUrl });
        return { ok: true, status: 'opened', url: targetUrl };
      }
      const caption = [payload.title, payload.description, ...(Array.isArray(payload.hashtags) ? payload.hashtags : [])]
        .filter(Boolean)
        .join('\n\n');
      const res = await execWorker('/insite/facebook/publish', {
        profileKey,
        targetUrl,
        runId: payload.dispatchId || `social_${Date.now()}`,
        mode: payload.platform === 'marketplace' ? 'marketplace' : 'group',
        caption,
        images: payload.imageUrls || [],
        autoPublish: Boolean(payload.autoPublish),
      });
      return {
        ...res,
        ok: Boolean(res?.success),
        status: res?.published ? 'published' : 'filled',
      };
    },

    insiteTabsMarketplaceAutofill: async (payload: any = {}) => {
      const profileKey = String(payload.profileKey || 'Default');
      const targetUrl = String(payload.targetUrl || 'https://www.facebook.com/marketplace/create/rental');
      if (payload.autoFill === false) {
        await execWorker('/insite/profile/open', { profileKey, url: targetUrl });
        return { ok: true, status: 'opened', url: targetUrl };
      }
      const mp = payload.marketplacePayload || {};
      const res = await execWorker('/insite/facebook/publish', {
        profileKey,
        targetUrl,
        runId: `mp_${Date.now()}`,
        mode: 'marketplace',
        caption: mp.description || '',
        images: mp.imageUrls || [],
        autoPublish: Boolean(mp.autoPublish),
        listing: {
          price: mp.price,
          bedrooms: mp.bedrooms,
          bathrooms: mp.bathrooms,
          sqm: mp.sqm,
          location: mp.location,
          description: mp.description,
        },
      });
      return {
        ...res,
        ok: Boolean(res?.success),
        status: res?.published ? 'published' : 'filled',
      };
    },

    insiteTabsMarketplacePublish: async (payload: any = {}) => {
      const mp = payload.marketplacePayload || {};
      const res = await execWorker('/insite/facebook/publish', {
        profileKey: payload.profileKey || 'Default',
        targetUrl: payload.targetUrl || 'https://www.facebook.com/marketplace/create/rental',
        runId: `mp_pub_${Date.now()}`,
        mode: 'marketplace',
        caption: mp.description || '',
        images: mp.imageUrls || [],
        autoPublish: true,
        listing: mp,
      });
      return { ...res, ok: Boolean(res?.success) };
    },

    onInsiteTabsStateChanged: (cb: Listener) => {
      insiteStateListeners.add(cb);
      return () => insiteStateListeners.delete(cb);
    },
    onInsiteTabsProgress: (cb: Listener) => {
      insiteProgressListeners.add(cb);
      return () => insiteProgressListeners.delete(cb);
    },

    // ── Group Post & Floating Group View ──
    groupPostGetStatus: async () => {
      try {
        const resp = await fetch(apiUrl('/api/mobile/profiles'));
        const data = await resp.json();
        const def = Array.isArray(data.profiles) ? data.profiles.find((p: any) => p.fbConnected) || data.profiles[0] : null;
        return {
          ok: true,
          connected: Boolean(def?.fbConnected),
          accountName: def?.profileKey || 'VPS Facebook',
        };
      } catch {
        return { ok: true, connected: false };
      }
    },
    groupPostOpenLogin: async (boxId?: string) => {
      await execWorker('/insite/profile/open', { profileKey: boxId || 'Default', url: 'https://www.facebook.com' });
      return { ok: true };
    },
    groupPostGetPages: async () => ({ ok: true, pages: [] }),
    groupPostGetCookies: async () => ({ ok: true, cookies: [] }),
    groupPostSetCookies: async (boxId: string, cookies: any[]) =>
      execWorker('/insite/profile/import-cookies', { profileKey: boxId || 'Default', cookies }),
    groupPostSwitchIdentity: async () => ({ ok: true }),
    groupPostLogout: async () => ({ ok: true }),
    groupPostRun: async (payload: any = {}) =>
      execWorker('/insite/facebook/publish', { ...payload, mode: 'group' }),

    groupViewOpen: async (payload: any = {}) => {
      const boxId = String(payload.boxId || 'group');
      const tabId = `gtab_${groupTabSeq++}`;
      const profileKey = String(payload.profileKey || 'Default');
      const targetUrl = String(payload.url || 'https://www.facebook.com');
      const tab = {
        id: tabId,
        windowId: payload.windowId || boxId,
        canvasId: payload.canvasId || '',
        boxId,
        boxTitle: payload.boxTitle || 'Group Post',
        accountLabel: payload.accountLabel || profileKey,
        profileKey,
        url: targetUrl,
        groupTitle: payload.groupTitle || 'Facebook Group',
        status: 'ready',
        statusMessage: 'Connected to VPS Browser',
      };
      groupTabs = [...groupTabs.filter((t) => !(t.boxId === boxId && t.url === targetUrl)), tab];
      emitGroupState();
      emitAll(groupUrlListeners, { tabId, boxId, url: targetUrl, title: tab.groupTitle });
      await execWorker('/insite/profile/open', { profileKey, url: targetUrl }).catch(() => {});
      return { ok: true, tabId, url: targetUrl };
    },
    groupViewSetBounds: async () => ({ ok: true }),
    groupViewSetVisible: async () => ({ ok: true }),
    groupViewUpdateWindow: async () => ({ ok: true }),
    groupViewCaptureSnapshot: async () => ({ ok: false }),
    groupViewSwitchTab: async ({ tabId }: { tabId?: string } = {}) => {
      const t = groupTabs.find((x) => x.id === tabId);
      if (t) {
        await execWorker('/insite/profile/open', { profileKey: t.profileKey || 'Default', url: t.url }).catch(() => {});
        emitAll(groupUrlListeners, { tabId: t.id, boxId: t.boxId, url: t.url });
      }
      return { ok: true };
    },
    groupViewCloseTab: async ({ tabId }: { tabId?: string } = {}) => {
      groupTabs = groupTabs.filter((t) => t.id !== tabId);
      emitGroupState();
      return { ok: true };
    },
    groupViewGetState: async () => ({ tabs: groupTabs }),
    groupViewAction: async (payload: any = {}) => {
      const tab = groupTabs.find((t) => t.id === payload.tabId || t.boxId === payload.boxId);
      const profileKey = tab?.profileKey || 'Default';
      const navType = payload.type === 'navigate' || payload.type === 'go' ? 'goto' : String(payload.type || 'reload');
      const res = await execWorker('/insite/profile/nav-action', { profileKey, type: navType, url: payload.url }).catch(() => null);
      if (tab && res?.url) {
        tab.url = res.url;
        emitGroupState();
        emitAll(groupUrlListeners, { tabId: tab.id, boxId: tab.boxId, url: res.url });
      }
      return { ok: true, ...(res || {}) };
    },
    groupViewClose: async ({ boxId }: { boxId?: string } = {}) => {
      groupTabs = boxId ? groupTabs.filter((t) => t.boxId !== boxId) : [];
      emitGroupState();
      return { ok: true };
    },
    groupViewFillCurrent: async (payload: any = {}) => {
      const tab = groupTabs.find((t) => t.id === payload.tabId || t.boxId === payload.boxId);
      const profileKey = payload.profileKey || tab?.profileKey || 'Default';
      const targetUrl = payload.url || tab?.url || 'https://www.facebook.com';
      const res = await execWorker('/insite/facebook/publish', {
        profileKey,
        targetUrl,
        runId: `gfill_${Date.now()}`,
        mode: 'group',
        caption: payload.description || payload.caption || '',
        images: payload.imageUrls || [],
        autoPublish: Boolean(payload.autoPublish),
      });
      if (tab) {
        tab.status = res?.published ? 'posted' : res?.success ? 'waiting_manual' : 'error';
        tab.statusMessage = res?.success ? (res?.published ? 'Published ✓' : 'Filled — ready to post') : (res?.error || 'Check Remote Browser');
        emitGroupState();
      }
      return { ...res, ok: Boolean(res?.success) };
    },
    groupViewCheckDialog: async () => ({ ok: true, open: true }),
    groupViewCheckAllDialogs: async () => ({ ok: true, open: true }),
    groupViewClickPost: async (payload: any = {}) => {
      const tab = groupTabs.find((t) => t.id === payload.tabId || t.boxId === payload.boxId);
      const res = await execWorker('/insite/facebook/publish', {
        profileKey: payload.profileKey || tab?.profileKey || 'Default',
        targetUrl: payload.url || tab?.url || 'https://www.facebook.com',
        runId: `gpub_${Date.now()}`,
        mode: 'group',
        caption: payload.description || '',
        images: payload.imageUrls || [],
        autoPublish: true,
      });
      if (tab) {
        tab.status = res?.success ? 'posted' : 'error';
        emitGroupState();
      }
      return { ...res, ok: Boolean(res?.success) };
    },
    onGroupViewUrlChanged: (cb: Listener) => {
      groupUrlListeners.add(cb);
      return () => groupUrlListeners.delete(cb);
    },
    onGroupViewState: (cb: Listener) => {
      groupStateListeners.add(cb);
      return () => groupStateListeners.delete(cb);
    },
    onGroupViewWindowFocused: (cb: Listener) => {
      groupFocusListeners.add(cb);
      return () => groupFocusListeners.delete(cb);
    },
    syncGroupMemberCounts: async () => ({ ok: false, error: 'Member sync runs from desktop Electron' }),
    stopGroupMemberSync: async () => ({ ok: true }),
    onGroupMemberSyncProgress: (cb: Listener) => {
      memberSyncProgressListeners.add(cb);
      return () => memberSyncProgressListeners.delete(cb);
    },
    onGroupMemberCountUpdated: (cb: Listener) => {
      memberCountUpdatedListeners.add(cb);
      return () => memberCountUpdatedListeners.delete(cb);
    },

    // ── Marketplace View ──
    marketplaceOpenLogin: async (boxId?: string) => {
      await execWorker('/insite/profile/open', { profileKey: boxId || 'Default', url: 'https://www.facebook.com/marketplace' });
      return { ok: true };
    },
    marketplaceGetStatus: async () => ({ ok: true, connected: true }),
    marketplaceGetPages: async () => ({ ok: true, pages: [] }),
    marketplaceSwitchIdentity: async () => ({ ok: true }),
    marketplaceGetCookies: async () => ({ ok: true, cookies: [] }),
    marketplaceSetCookies: async (boxId: string, cookies: any[]) =>
      execWorker('/insite/profile/import-cookies', { profileKey: boxId || 'Default', cookies }),
    marketplaceLogout: async () => ({ ok: true }),
    marketplaceViewOpen: async (payload: any = {}) => {
      const boxId = String(payload.boxId || 'mp');
      const profileKey = String(payload.profileKey || 'Default');
      const url = String(payload.url || 'https://www.facebook.com/marketplace/create/rental');
      mpSessions[boxId] = { url, profileKey, title: payload.title };
      await execWorker('/insite/profile/open', { profileKey, url }).catch(() => {});
      emitAll(mpUrlListeners, { boxId, url });
      return { ok: true, url };
    },
    marketplaceViewSetBounds: async () => ({ ok: true }),
    marketplaceViewSetVisible: async () => ({ ok: true }),
    marketplaceViewSwitch: async ({ boxId }: { boxId?: string } = {}) => {
      const s = boxId ? mpSessions[boxId] : null;
      if (s) await execWorker('/insite/profile/open', { profileKey: s.profileKey, url: s.url }).catch(() => {});
      return { ok: true };
    },
    marketplaceViewClose: async ({ boxId }: { boxId?: string } = {}) => {
      if (boxId) delete mpSessions[boxId];
      else mpSessions = {};
      return { ok: true };
    },
    marketplaceViewGetState: async () => ({ sessions: mpSessions }),
    marketplaceViewAction: async (payload: any = {}) => {
      const s = payload.boxId ? mpSessions[payload.boxId] : null;
      const navType = payload.type === 'navigate' || payload.type === 'go' ? 'goto' : String(payload.type || 'reload');
      const res = await execWorker('/insite/profile/nav-action', { profileKey: s?.profileKey || 'Default', type: navType, url: payload.url }).catch(() => null);
      if (s && res?.url) {
        s.url = res.url;
        emitAll(mpUrlListeners, { boxId: payload.boxId, url: res.url });
      }
      return { ok: true, ...(res || {}) };
    },
    marketplaceViewFillCurrent: async (payload: any = {}) => {
      const boxId = String(payload.boxId || 'mp');
      const s = mpSessions[boxId];
      emitAll(mpProgressListeners, { boxId, message: 'Filling Marketplace listing in Cloud Browser...' });
      const res = await execWorker('/insite/facebook/publish', {
        profileKey: payload.profileKey || s?.profileKey || 'Default',
        targetUrl: payload.url || s?.url || 'https://www.facebook.com/marketplace/create/rental',
        runId: `mp_fill_${Date.now()}`,
        mode: 'marketplace',
        caption: payload.description || '',
        images: payload.imageUrls || [],
        autoPublish: Boolean(payload.autoPublish),
        listing: payload,
      });
      emitAll(mpProgressListeners, {
        boxId,
        completed: Boolean(res?.success),
        message: res?.success ? (res?.published ? 'Published to Marketplace ✓' : 'Filled Marketplace form ✓') : (res?.error || 'Check Remote Browser'),
      });
      return { ...res, ok: Boolean(res?.success) };
    },
    marketplaceViewClickPublish: async (boxIdOrPayload: any) => {
      const boxId = typeof boxIdOrPayload === 'string' ? boxIdOrPayload : boxIdOrPayload?.boxId;
      const s = boxId ? mpSessions[boxId] : null;
      const res = await execWorker('/insite/facebook/publish', {
        profileKey: s?.profileKey || 'Default',
        targetUrl: s?.url || 'https://www.facebook.com/marketplace/create/rental',
        runId: `mp_pub_${Date.now()}`,
        mode: 'marketplace',
        autoPublish: true,
      });
      return { ...res, ok: Boolean(res?.success) };
    },
    onMarketplaceViewUrlChanged: (cb: Listener) => {
      mpUrlListeners.add(cb);
      return () => mpUrlListeners.delete(cb);
    },
    onMarketplaceViewProgress: (cb: Listener) => {
      mpProgressListeners.add(cb);
      return () => mpProgressListeners.delete(cb);
    },
    onMarketplaceViewStateChanged: (cb: Listener) => {
      mpStateListeners.add(cb);
      return () => mpStateListeners.delete(cb);
    },
  };

  (window as any).electronInsiteBridge = bridge;
}
