const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronInsiteBridge', {
  isElectron: true,
  setPartitionCookies: (partition, cookies) =>
    ipcRenderer.invoke('insite:set-partition-cookies', { partition, cookies }),
  clearPartitionCookies: (partition) =>
    ipcRenderer.invoke('insite:clear-partition-cookies', { partition }),
  groupPostOpenLogin: (boxId) =>
    ipcRenderer.invoke('group-post:open-login', { boxId }),
  groupPostGetStatus: (boxId) =>
    ipcRenderer.invoke('group-post:get-status', { boxId }),
  groupPostGetPages: (boxId) =>
    ipcRenderer.invoke('group-post:get-pages', { boxId }),
  groupPostGetCookies: (boxId) =>
    ipcRenderer.invoke('group-post:get-cookies', { boxId }),
  groupPostSetCookies: (boxId, cookies) =>
    ipcRenderer.invoke('group-post:set-cookies', { boxId, cookies }),
  groupPostSwitchIdentity: (payload) =>
    ipcRenderer.invoke('group-post:switch-identity', payload),
  groupPostLogout: (boxId) =>
    ipcRenderer.invoke('group-post:logout', { boxId }),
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
  onGroupViewUrlChanged: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('group-view:url-changed', handler);
    return () => ipcRenderer.removeListener('group-view:url-changed', handler);
  },
  onGroupViewState: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('group-view:state', handler);
    return () => ipcRenderer.removeListener('group-view:state', handler);
  },
  onGroupViewWindowFocused: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('group-view:window-focused', handler);
    return () => ipcRenderer.removeListener('group-view:window-focused', handler);
  },
  syncGroupMemberCounts: (payload) =>
    ipcRenderer.invoke('group-links:sync-member-counts', payload),
  stopGroupMemberSync: () =>
    ipcRenderer.invoke('group-links:stop-member-sync'),
  onGroupMemberSyncProgress: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('group-links:member-sync-progress', handler);
    return () => ipcRenderer.removeListener('group-links:member-sync-progress', handler);
  },
  onGroupMemberCountUpdated: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('group-links:member-count-updated', handler);
    return () => ipcRenderer.removeListener('group-links:member-count-updated', handler);
  },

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
  onMarketplaceViewUrlChanged: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('marketplace-view:url-changed', handler);
    return () => ipcRenderer.removeListener('marketplace-view:url-changed', handler);
  },
  onMarketplaceViewProgress: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('marketplace-view:progress', handler);
    return () => ipcRenderer.removeListener('marketplace-view:progress', handler);
  },
  onMarketplaceViewStateChanged: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('marketplace-view:state-changed', handler);
    return () => ipcRenderer.removeListener('marketplace-view:state-changed', handler);
  },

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
  onInsiteTabsStateChanged: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('insite-tabs:state-changed', handler);
    return () => ipcRenderer.removeListener('insite-tabs:state-changed', handler);
  },
  onInsiteTabsProgress: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('insite-tabs:progress', handler);
    return () => ipcRenderer.removeListener('insite-tabs:progress', handler);
  },
});
