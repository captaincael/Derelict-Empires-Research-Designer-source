// Electron main process: Derelict Empires Research Designer
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const hb = require("./hyperborea");

let win, dirty = false;
function create() {
  win = new BrowserWindow({
    width: 1600, height: 950, minWidth: 1000, minHeight: 640,
    backgroundColor: "#141414", title: "Derelict Empires Research Designer",
    icon: path.join(__dirname, "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false },
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "Window", submenu: [{ role: "reload", accelerator: "F5" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "togglefullscreen" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "quit" }] },
  ]));
  win.loadFile(path.join(__dirname, "app", "index.html"));
  win.on("close", (e) => {
    if (!dirty) return;
    const r = dialog.showMessageBoxSync(win, { type: "question", buttons: ["Quit without saving", "Cancel"], defaultId: 1, cancelId: 1, title: "Unsaved changes", message: "You have unsaved changes. Quit anyway?" });
    if (r === 1) e.preventDefault();
  });
  win.webContents.on("will-prevent-unload", (e) => e.preventDefault());
}
function refocus() { if (win && !win.isDestroyed()) { win.focus(); win.webContents.focus(); } }
const guard = (fn) => async (_e, ...a) => { try { return await fn(...a); } catch (err) { return { error: err.message }; } };

ipcMain.handle("saveFile", async (_e, o) => {
  let p = o.path;
  if (!p) {
    const r = await dialog.showSaveDialog(win, { defaultPath: o.defaultName, filters: o.filters || [] });
    refocus();
    if (r.canceled || !r.filePath) return null;
    p = r.filePath;
  }
  fs.writeFileSync(p, o.data, "utf8");
  return p;
});
ipcMain.handle("openFile", async (_e, o) => {
  const r = await dialog.showOpenDialog(win, { properties: ["openFile"], filters: o.filters || [] });
  refocus();
  if (r.canceled || !r.filePaths.length) return null;
  const p = r.filePaths[0];
  return { path: p, name: path.basename(p), text: fs.readFileSync(p, "utf8") };
});
ipcMain.handle("pickPng", async () => {
  const r = await dialog.showOpenDialog(win, { properties: ["openFile", "multiSelections"], filters: [{ name: "PNG image", extensions: ["png"] }] });
  refocus();
  if (r.canceled) return [];
  return r.filePaths.map((p) => ({ name: path.basename(p), base64: fs.readFileSync(p).toString("base64") }));
});
// Installed by the Tool Manager the designer isn't near the game, but it's started in the Derelict Empires folder.
ipcMain.handle("hbGuess", () => hb.guessProject(__dirname) || hb.guessProject(process.cwd()));
ipcMain.handle("hbPick", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Hyperborea project folder (with the .hbproject file)", properties: ["openDirectory"] });
  refocus();
  if (r.canceled || !r.filePaths.length) return null;
  return hb.resolveProject(r.filePaths[0]) || { error: "No Hyperborea project there (a folder with a .hbproject file and a Content folder)." };
});
ipcMain.handle("hbScan", guard((dir) => hb.scan(dir)));
ipcMain.handle("hbImport", guard((dir, tree) => hb.importTree(dir, tree)));
ipcMain.handle("hbExport", guard((o) => hb.exportTree(o)));
ipcMain.handle("hbImage", guard((dir, rel) => hb.imageData(dir, rel)));
ipcMain.on("showItem", (_e, p) => { if (p && fs.existsSync(p)) shell.showItemInFolder(p); });
ipcMain.on("setDirty", (_e, d) => { dirty = !!d; });
ipcMain.on("setTitle", (_e, t) => { if (win) win.setTitle(t); });
app.whenReady().then(create);
app.on("window-all-closed", () => app.quit());
