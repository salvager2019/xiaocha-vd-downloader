const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  parse: (url) => ipcRenderer.invoke('parse', url),
  addTasks: (list) => ipcRenderer.invoke('add-tasks', list),
  taskAction: (id, action) => ipcRenderer.invoke('task-action', id, action),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('set-settings', patch),
  chooseDir: () => ipcRenderer.invoke('choose-dir'),
  paste: () => ipcRenderer.invoke('paste'),
  openSaveDir: () => ipcRenderer.invoke('open-save-dir'),
  coreVersion: () => ipcRenderer.invoke('core-version'),
  updateCore: () => ipcRenderer.invoke('update-core'),
  onTaskUpdate: (cb) => ipcRenderer.on('task-update', (_e, t) => cb(t)),
  onTaskRemove: (cb) => ipcRenderer.on('task-remove', (_e, id) => cb(id))
});
