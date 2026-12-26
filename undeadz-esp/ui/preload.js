const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('undeadz', {
  launchInjector: () => ipcRenderer.invoke('launch-injector'),
  chooseMinecraftDir: () => ipcRenderer.invoke('choose-mc-dir'),
});
