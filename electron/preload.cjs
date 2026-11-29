const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('exileForgeDesktop', {
  isElectron: true,
  platform: process.platform,
  selectBuildsFolder: () => ipcRenderer.invoke('exileforge:select-builds-folder'),
});
