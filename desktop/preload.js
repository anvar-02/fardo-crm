const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("fardoDesktop", {
  getConfig: () => ipcRenderer.invoke("config:get"),
  setServerUrl: (url) => ipcRenderer.invoke("config:set-server-url", url),
});