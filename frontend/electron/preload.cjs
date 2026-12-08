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
  groupViewAction: (payload) =>
    ipcRenderer.invoke('group-view:action', payload),
  groupViewClose: () =>
    ipcRenderer.invoke('group-view:close'),
  groupViewFillCurrent: (payload) =>
    ipcRenderer.invoke('group-view:fill-current', payload),
  groupViewCheckDialog: () =>
    ipcRenderer.invoke('group-view:check-dialog'),
  groupViewClickPost: () =>
    ipcRenderer.invoke('group-view:click-post'),
  onGroupViewUrlChanged: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('group-view:url-changed', handler);
    return () => ipcRenderer.removeListener('group-view:url-changed', handler);
  },

  // ── In-App Multi-Tab Insite Browser & Smart Tab Automation ──────────────
  insiteTabsOpen: (payload) =>
    ipcRenderer.invoke('insite-tabs:open', payload),
  insiteTabsSwitch: (tabId) =>
    ipcRenderer.invoke('insite-tabs:switch-tab', { tabId }),
  insiteTabsNew: (payload) =>
    ipcRenderer.invoke('insite-tabs:new-tab', payload),
  insiteTabsCloseTab: (tabId) =>
    ipcRenderer.invoke('insite-tabs:close-tab', { tabId }),
  insiteTabsNav: (payload) =>
    ipcRenderer.invoke('insite-tabs:nav', payload),
  insiteTabsSetBounds: (bounds) =>
    ipcRenderer.invoke('insite-tabs:set-bounds', bounds),
  insiteTabsSetVisible: (visible) =>
    ipcRenderer.invoke('insite-tabs:set-visible', { visible }),
  insiteTabsCloseAll: () =>
    ipcRenderer.invoke('insite-tabs:close-all'),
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
  insiteTabsStop: () =>
    ipcRenderer.invoke('insite-tabs:stop'),
  insiteTabsGetState: () =>
    ipcRenderer.invoke('insite-tabs:get-state'),
  insiteTabsClearOutputs: () =>
    ipcRenderer.invoke('insite-tabs:clear-outputs'),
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
