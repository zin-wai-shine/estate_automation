const { contextBridge, ipcRenderer } = require('electron');

// Multiplex one ipcRenderer listener per channel so frequent React mounts/unmounts never leak listeners (MaxListenersExceededWarning)
const channelSubscribers = new Map();
const createChannelListener = (channel) => (cb) => {
  if (typeof cb !== 'function') return () => {};
  let subs = channelSubscribers.get(channel);
  if (!subs) {
    subs = new Set();
    channelSubscribers.set(channel, subs);
    ipcRenderer.on(channel, (_e, data) => {
      const active = channelSubscribers.get(channel);
      if (!active) return;
      for (const fn of Array.from(active)) {
        try { fn(data); } catch (_) { }
      }
    });
  }
  subs.add(cb);
  return () => {
    const active = channelSubscribers.get(channel);
    if (active) active.delete(cb);
  };
};

contextBridge.exposeInMainWorld('electronInsiteBridge', {
  isElectron: true,
  hasNativeTextContextMenu: true,
  setPartitionCookies: (partition, cookies) =>
    ipcRenderer.invoke('insite:set-partition-cookies', { partition, cookies }),
  clearPartitionCookies: (partition) =>
    ipcRenderer.invoke('insite:clear-partition-cookies', { partition }),
  groupPostOpenLogin: (boxId, profileKey) =>
    ipcRenderer.invoke('group-post:open-login', { boxId, ...(profileKey ? { profileKey } : {}) }),
  groupPostGetStatus: (boxId, profileKey) =>
    ipcRenderer.invoke('group-post:get-status', { boxId, ...(profileKey ? { profileKey } : {}) }),
  groupPostGetPages: (boxId, profileKey) =>
    ipcRenderer.invoke('group-post:get-pages', { boxId, ...(profileKey ? { profileKey } : {}) }),
  groupPostGetCookies: (boxId, profileKey) =>
    ipcRenderer.invoke('group-post:get-cookies', { boxId, ...(profileKey ? { profileKey } : {}) }),
  groupPostSetCookies: (boxId, cookies, profileKey) =>
    ipcRenderer.invoke('group-post:set-cookies', { boxId, cookies, ...(profileKey ? { profileKey } : {}) }),
  groupPostSwitchIdentity: (payload) =>
    ipcRenderer.invoke('group-post:switch-identity', payload),
  groupPostLogout: (boxId, profileKey) =>
    ipcRenderer.invoke('group-post:logout', { boxId, ...(profileKey ? { profileKey } : {}) }),
  groupPostRun: (payload) =>
    ipcRenderer.invoke('group-post:run', payload),
  groupViewOpen: (payload) =>
    ipcRenderer.invoke('group-view:open', payload),
  groupViewSetBounds: (bounds) =>
    ipcRenderer.invoke('group-view:set-bounds', bounds),
  groupViewSetVisible: (visible, canvasId, windowId) =>
    ipcRenderer.invoke('group-view:set-visible', { visible, canvasId, ...(windowId ? { windowId } : {}) }),
  groupViewUpdateWindow: (payload) =>
    ipcRenderer.invoke('group-view:update-window', payload || {}),
  groupViewCaptureSnapshot: (payload) =>
    ipcRenderer.invoke('group-view:capture-snapshot', payload || {}),
  groupViewSwitchTab: (payload) =>
    ipcRenderer.invoke('group-view:switch-tab', payload),
  groupViewCloseTab: (payload) =>
    ipcRenderer.invoke('group-view:close-tab', payload),
  groupViewGetState: () =>
    ipcRenderer.invoke('group-view:get-state'),
  groupViewAction: (payload) =>
    ipcRenderer.invoke('group-view:action', payload),
  groupViewClose: (payload) =>
    ipcRenderer.invoke('group-view:close', payload || {}),
  groupViewFillCurrent: (payload) =>
    ipcRenderer.invoke('group-view:fill-current', payload),
  groupViewCheckDialog: (payload) =>
    ipcRenderer.invoke('group-view:check-dialog', payload || {}),
  groupViewCheckAllDialogs: (payload) =>
    ipcRenderer.invoke('group-view:check-all-dialogs', payload || {}),
  groupViewClickPost: (payload) =>
    ipcRenderer.invoke('group-view:click-post', payload || {}),
  onGroupViewUrlChanged: createChannelListener('group-view:url-changed'),
  onGroupViewState: createChannelListener('group-view:state'),
  onGroupViewWindowFocused: createChannelListener('group-view:window-focused'),
  syncGroupMemberCounts: (payload) =>
    ipcRenderer.invoke('group-links:sync-member-counts', payload),
  stopGroupMemberSync: () =>
    ipcRenderer.invoke('group-links:stop-member-sync'),
  onGroupMemberSyncProgress: createChannelListener('group-links:member-sync-progress'),
  onGroupMemberCountUpdated: createChannelListener('group-links:member-count-updated'),

  // ── Isolated Facebook Marketplace Per-Node Login & Step-by-Step Browser Runner ──
  marketplaceOpenLogin: (boxId) =>
    ipcRenderer.invoke('marketplace-post:open-login', { boxId }),
  marketplaceGetStatus: (boxId, profileKey) =>
    ipcRenderer.invoke('marketplace-post:get-status', { boxId, profileKey }),
  marketplaceGetPages: (payload) =>
    ipcRenderer.invoke('marketplace-post:get-pages', payload),
  marketplaceSwitchIdentity: (payload) =>
    ipcRenderer.invoke('marketplace-post:switch-identity', payload),
  marketplaceGetCookies: (boxId) =>
    ipcRenderer.invoke('marketplace-post:get-cookies', { boxId }),
  marketplaceSetCookies: (boxId, cookies) =>
    ipcRenderer.invoke('marketplace-post:set-cookies', { boxId, cookies }),
  marketplaceLogout: (boxId) =>
    ipcRenderer.invoke('marketplace-post:logout', { boxId }),
  marketplaceViewOpen: (payload) =>
    ipcRenderer.invoke('marketplace-view:open', payload),
  marketplaceViewSetBounds: (bounds) =>
    ipcRenderer.invoke('marketplace-view:set-bounds', bounds),
  marketplaceViewAction: (payload) =>
    ipcRenderer.invoke('marketplace-view:action', payload),
  marketplaceViewClose: (boxId) =>
    ipcRenderer.invoke('marketplace-view:close', boxId ? { boxId } : {}),
  marketplaceViewSwitch: (boxId) =>
    ipcRenderer.invoke('marketplace-view:switch', { boxId }),
  marketplaceViewSetVisible: (visible) =>
    ipcRenderer.invoke('marketplace-view:set-visible', { visible }),
  marketplaceViewGetState: () =>
    ipcRenderer.invoke('marketplace-view:get-state'),
  marketplaceViewFillCurrent: (payload) =>
    ipcRenderer.invoke('marketplace-view:fill-current', payload),
  marketplaceViewClickPublish: (boxId) =>
    ipcRenderer.invoke('marketplace-view:click-publish', boxId ? { boxId } : {}),
  onMarketplaceViewUrlChanged: createChannelListener('marketplace-view:url-changed'),
  onMarketplaceViewProgress: createChannelListener('marketplace-view:progress'),
  onMarketplaceViewStateChanged: createChannelListener('marketplace-view:state-changed'),

  // ── In-App Multi-Tab Insite Browser & Smart Tab Automation ──────────────
  insiteTabsOpen: (payload) =>
    ipcRenderer.invoke('insite-tabs:open', payload),
  insiteTabsSwitch: (payloadOrTabId) =>
    ipcRenderer.invoke('insite-tabs:switch-tab', typeof payloadOrTabId === 'string' ? { tabId: payloadOrTabId } : (payloadOrTabId || {})),
  insiteTabsNew: (payload) =>
    ipcRenderer.invoke('insite-tabs:new-tab', payload),
  insiteTabsCloseTab: (tabId) =>
    ipcRenderer.invoke('insite-tabs:close-tab', { tabId }),
  insiteTabsNav: (payload) =>
    ipcRenderer.invoke('insite-tabs:nav', payload),
  insiteTabsSetBounds: (bounds) =>
    ipcRenderer.invoke('insite-tabs:set-bounds', bounds),
  insiteTabsSetFocusCanvas: (canvasId) =>
    ipcRenderer.invoke('insite-tabs:set-focus-canvas', { canvasId }),
  insiteTabsSetVisible: (visibleOrPayload, canvasId) =>
    ipcRenderer.invoke(
      'insite-tabs:set-visible',
      typeof visibleOrPayload === 'object' && visibleOrPayload !== null
        ? visibleOrPayload
        : { visible: Boolean(visibleOrPayload), ...(canvasId ? { canvasId } : {}) }
    ),
  insiteTabsCloseAll: (payload) =>
    ipcRenderer.invoke('insite-tabs:close-all', payload || {}),
  insiteTabsClearSession: (profileKey) =>
    ipcRenderer.invoke('insite-tabs:clear-session', { profileKey }),
  insiteTabsSyncCookies: (payload) =>
    ipcRenderer.invoke('insite-tabs:sync-cookies', payload),
  insiteFbGetStatus: (profileKey) =>
    ipcRenderer.invoke('insite-fb:get-status', { profileKey }),
  insiteFbGetAllStatuses: (profileKeys) =>
    ipcRenderer.invoke('insite-fb:get-all-statuses', { profileKeys }),
  insiteFbOpenLogin: (payload) =>
    ipcRenderer.invoke('insite-fb:open-login', payload || {}),
  insiteFbLogout: (profileKey) =>
    ipcRenderer.invoke('insite-fb:logout', { profileKey }),
  insiteFbOverlayOpen: (payload) =>
    ipcRenderer.invoke('insite-fb:overlay-open', payload || {}),
  insiteFbOverlaySetBounds: (bounds) =>
    ipcRenderer.invoke('insite-fb:overlay-set-bounds', bounds || {}),
  insiteFbOverlayReload: () =>
    ipcRenderer.invoke('insite-fb:overlay-reload'),
  insiteFbOverlayClose: () =>
    ipcRenderer.invoke('insite-fb:overlay-close'),
  onInsiteFbOverlayEvent: createChannelListener('insite-fb:overlay-event'),
  insiteFbExtractPost: (payload) =>
    ipcRenderer.invoke('insite-fb:extract-post', payload || {}),
  insiteFbExtractProgress: (payload) =>
    ipcRenderer.invoke('insite-fb:extract-progress', payload || {}),
  insiteFbExtractLiveScreenshot: (payload) =>
    ipcRenderer.invoke('insite-fb:extract-live-screenshot', payload || {}),
  insiteFbExtractNavigate: (payload) =>
    ipcRenderer.invoke('insite-fb:extract-navigate', payload || {}),
  insiteFbExtractRestart: (payload) =>
    ipcRenderer.invoke('insite-fb:extract-restart', payload || {}),
  insiteFbExtractPark: (payload) =>
    ipcRenderer.invoke('insite-fb:extract-park', payload || {}),
  insiteFbExtractStop: (payload) =>
    ipcRenderer.invoke('insite-fb:extract-stop', payload || {}),
  insiteTabsShowSettingsMenu: (payload) =>
    ipcRenderer.invoke('insite-tabs:show-settings-menu', payload),
  insiteTabsRunEnhance: (payload) =>
    ipcRenderer.invoke('insite-tabs:run-enhance', payload),
  insiteTabsRunHero: (payload) =>
    ipcRenderer.invoke('insite-tabs:run-hero', payload),
  insiteTabsSocialAutofill: (payload) =>
    ipcRenderer.invoke('insite-tabs:social-autofill', payload),
  insiteTabsMarketplaceAutofill: (payload) =>
    ipcRenderer.invoke('insite-tabs:marketplace-autofill', payload),
  insiteTabsMarketplacePublish: (payload) =>
    ipcRenderer.invoke('insite-tabs:marketplace-publish', payload),
  insiteTabsStop: (payload) =>
    ipcRenderer.invoke('insite-tabs:stop', payload || {}),
  insiteTabsGetState: () =>
    ipcRenderer.invoke('insite-tabs:get-state'),
  insiteTabsClearOutputs: () =>
    ipcRenderer.invoke('insite-tabs:clear-outputs'),
  insiteTabsReadOutputFile: (filename) =>
    ipcRenderer.invoke('insite-tabs:read-output-file', filename),
  onInsiteTabsStateChanged: createChannelListener('insite-tabs:state-changed'),
  onInsiteTabsProgress: createChannelListener('insite-tabs:progress'),
});
