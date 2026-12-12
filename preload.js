const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("native", {
  saveFile: (o) => ipcRenderer.invoke("saveFile", o),
  openFile: (o) => ipcRenderer.invoke("openFile", o),
  pickPng: () => ipcRenderer.invoke("pickPng"),
  setDirty: (d) => ipcRenderer.send("setDirty", d),
  setTitle: (t) => ipcRenderer.send("setTitle", t),
  hbGuess: () => ipcRenderer.invoke("hbGuess"),
  hbPick: () => ipcRenderer.invoke("hbPick"),
  hbScan: (dir) => ipcRenderer.invoke("hbScan", dir),
  hbImport: (dir, tree) => ipcRenderer.invoke("hbImport", dir, tree),
  hbExport: (o) => ipcRenderer.invoke("hbExport", o),
  hbImage: (dir, rel) => ipcRenderer.invoke("hbImage", dir, rel),
  showItem: (p) => ipcRenderer.send("showItem", p),
});
