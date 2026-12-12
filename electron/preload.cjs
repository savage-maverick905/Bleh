const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('oblivion', {
  getDrives: () => ipcRenderer.invoke('drives:list'),
  refreshDrives: () => ipcRenderer.invoke('drives:refresh'),
  pickAndAddFolder: (categoryOverride) => ipcRenderer.invoke('folders:pickAndAdd', categoryOverride),
  getWatchedFolders: () => ipcRenderer.invoke('folders:list'),
  removeWatchedFolder: (folderId) => ipcRenderer.invoke('folders:remove', folderId),
  rescanAll: () => ipcRenderer.invoke('library:rescan'),

  getLibrarySnapshot: () => ipcRenderer.invoke('library:snapshot'),
  getCollectionItems: (collectionId) => ipcRenderer.invoke('library:collectionItems', collectionId),
  markAllSeen: () => ipcRenderer.invoke('library:markAllSeen'),

  getStreamInfo: (mediaItemId) => ipcRenderer.invoke('player:getStreamInfo', mediaItemId),
  saveProgress: (payload) => ipcRenderer.invoke('player:saveProgress', payload),
  removeFromContinue: (mediaItemId) => ipcRenderer.invoke('player:removeFromContinue', mediaItemId),
  launchExternalPlayer: (mediaItemId) => ipcRenderer.invoke('player:launchExternal', mediaItemId),

  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),

  toggleFullscreen: () => ipcRenderer.invoke('window:toggleFullscreen'),

  onDrivesUpdated: (cb) => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('drives:updated', listener);
    return () => ipcRenderer.removeListener('drives:updated', listener);
  },
  onLibraryUpdated: (cb) => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('library:updated', listener);
    return () => ipcRenderer.removeListener('library:updated', listener);
  },
});
