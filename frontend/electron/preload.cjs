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
});
