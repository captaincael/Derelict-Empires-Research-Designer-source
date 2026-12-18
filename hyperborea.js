// Hyperborea project side (main process): read the project's tech trees, resources, icons and building tech
// requirements, import a tree, and export one.
//
// The game's research data (Source/Derelict_Empires/Research/Tech.h, Research/Research.cpp):
//   DE::Tech      {Id, Name, Description, Icon, Sector, Branch, Cost, Prerequisites[], Modifiers[], TreeX, TreeY}
//                 - one .hbdata per tech
//   DE::TechTree  {Id, Techs[], Sectors[]}  - the tree: the tech files it holds and its sector tabs, in order
// Files from before the game owned these types (DEData::DE_TechDataAsset / DE_TechTreeAsset: TechId, DisplayName,
// GrantedModifiers, TreeLayoutPosition{X,Y}, TreeId) still import; exporting writes the new types.
// Sectors are names (any; the game shows one research tab per sector).
// Asset references are paths relative to Content/assets ("data/Research/Techs/DA_Tech_X.hbdata"). A faction gets
// its tree from the DE Game Mode setting FactionTechTree (Config/Settings/DE.DEGameModeSettings.json).
//
// Besides the game's files, an export writes the designer's own project next to the tree (<tree>.detree: kinds,
// tiers, branch order, uploaded icons), so importing gives back exactly what was exported. The game ignores it.
// New .hbdata files get their .hbid when the Hyperborea editor next scans the project; existing .hbid files are
// left alone (tech files keep their names when a tech is renamed).
const fs = require("fs");
const path = require("path");

const TECH_TYPE = "DE::Tech";
const TREE_TYPE = "DE::TechTree";
const OLD_TECH_TYPE = "DEData::DE_TechDataAsset";
const OLD_TREE_TYPE = "DEData::DE_TechTreeAsset";
const isTech = (type) => type === TECH_TYPE || type === OLD_TECH_TYPE;
const isTree = (type) => type === TREE_TYPE || type === OLD_TREE_TYPE;
const treeId = (d) => d.Id ?? d.TreeId ?? "";
const SETTINGS_FILE = "DE.DEGameModeSettings.json"; // DE::DEGameModeSettings, under Config/Settings
const ICON_DIR = "data/Research/Icons";

function projectFileIn(dir) {
  try { return fs.readdirSync(dir).find((f) => f.toLowerCase().endsWith(".hbproject")) || null; } catch (e) { return null; }
}

// The project folder for a path the user picked: the folder itself, its parent (Content picked), or the folder of
// a picked .hbproject file.
function resolveProject(p) {
  if (!p) return null;
  let dir = p;
  try { if (fs.statSync(p).isFile()) dir = path.dirname(p); } catch (e) { return null; }
  for (const d of [dir, path.dirname(dir)]) if (projectFileIn(d) && fs.existsSync(path.join(d, "Content"))) return d;
  return null;
}

// A likely project next to the tool: <Derelict Empires>/Derelict_Empires_Hyperborea/*/ (the tool lives in
// <Derelict Empires>/Tools/<tool folder>[/resources/app]).
function guessProject(fromDir) {
  let d = fromDir;
  for (let i = 0; i < 6; i++) {
    const hb = path.join(d, "Derelict_Empires_Hyperborea");
    if (fs.existsSync(hb)) {
      for (const sub of fs.readdirSync(hb)) { const r = resolveProject(path.join(hb, sub)); if (r) return r; }
    }
    const up = path.dirname(d); if (up === d) break; d = up;
  }
  return null;
}

const assetsOf = (dir) => path.join(dir, "Content", "assets");
const toRel = (assets, abs) => path.relative(assets, abs).split(path.sep).join("/");
// A path under Content/assets: no absolute paths, no climbing out.
function assetPath(assets, rel) {
  const clean = String(rel || "").replace(/\\/g, "/").replace(/^\/+/, "");
  const abs = path.resolve(assets, clean);
  if (!clean || (abs !== assets && !abs.startsWith(assets + path.sep))) throw new Error("Not a path in Content/assets: " + rel);
  return abs;
}

function readHbdata(file) {
  const text = fs.readFileSync(file, "utf8");
  const type = (text.match(/^type\s*=\s*(\S+)/m) || [])[1] || "";
  const brace = text.indexOf("{");
  return { type, data: brace < 0 ? {} : JSON.parse(text.slice(brace)) };
}
function hbdataType(file) {
  try {
    const fd = fs.openSync(file, "r"); const buf = Buffer.alloc(1024); const n = fs.readSync(fd, buf, 0, 1024, 0); fs.closeSync(fd);
    return (buf.toString("utf8", 0, n).match(/^type\s*=\s*(\S+)/m) || [])[1] || "";
  } catch (e) { return ""; }
}
function walkFiles(dir, test, out = [], depth = 0) {
  if (depth > 12 || !fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, test, out, depth + 1); else if (test(e.name)) out.push(p);
  }
  return out;
}

function writeHbdata(abs, type, comment, data) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const short = type.replace(/^\w+::/, "");
  const text = `# Hyperborea data asset (${short}), ${comment}\n# Edit it in Derelict Empires Research Designer: exporting again overwrites it.\ntype = ${type}\n` +
    JSON.stringify(data, null, 2) + "\n";
  fs.writeFileSync(abs, text, "utf8");
}

function readSettings(dir) {
  const f = path.join(dir, "Config", "Settings", SETTINGS_FILE);
  try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return {}; }
}

// The game's buildings (DE::Building) carry their Category, the name a modifier's TargetBuilding uses. Older files had
// one type per category (and the building in Building_Data / Spaceport); those still scan.
const OLD_BUILDING_TYPES = {
  "DEData::Colony_Food_Building": "Food", "DEData::Colony_Mining_Building": "Mining", "DEData::Colony_Industry_Buildings": "Industry",
  "DEData::Colony_Military_Building": "Military", "DEData::Colony_Civic_Building": "Civic", "DEData::Colony_Spaceport_Statdataasset": "Spaceport",
};

// What the editor offers from the project: its tech trees, resources (for modifiers), PNG icons, which buildings
// need which tech ids, and the tree factions get.
function scan(projectDir) {
  const dir = resolveProject(projectDir);
  if (!dir) return { error: "No Hyperborea project there (a folder with a .hbproject file and a Content folder)." };
  const assets = assetsOf(dir);
  const hbdata = walkFiles(path.join(assets, "data"), (n) => n.toLowerCase().endsWith(".hbdata"));
  const trees = [], resources = [], buildings = [], buildingNeeds = {};
  for (const f of hbdata) {
    const type = hbdataType(f);
    try {
      if (isTree(type)) {
        const d = readHbdata(f).data;
        trees.push({ file: toRel(assets, f), treeId: treeId(d), count: (d.Techs || []).length });
      } else if (type === "DE::Resource" || type === "DEData::Resource_Dataasset") {
        const d = readHbdata(f).data, r = type === "DE::Resource" ? { name: d.Name, id: d.Id } : { name: (d.Resource || {}).Resource_Display_Name, id: (d.Resource || {}).GUID };
        resources.push({ path: toRel(assets, f), name: r.name || r.id || path.basename(f, ".hbdata") });
      } else if (type === "DE::Building" || OLD_BUILDING_TYPES[type]) {
        const d = readHbdata(f).data, b = type === "DE::Building" ? d : d.Building_Data || d.Spaceport || {};
        const file = path.basename(f, ".hbdata").replace(/^DA_Building_/, "").replace(/_/g, " ");
        // Several assets share a display name: show the file too when it differs.
        const name = b.Name || file;
        buildings.push({ path: toRel(assets, f), name: name.toLowerCase() === file.toLowerCase() ? name : `${name} (${file})`,
          category: type === "DE::Building" ? d.Category || "Industry" : OLD_BUILDING_TYPES[type] });
      } else if (type === "DE::BuildingTree" || type === "DEData::DE_BuildingTreeAsset") {
        for (const n of readHbdata(f).data.Nodes || []) {
          const b = (n.Building || n.BuildingAsset || "").split("/").pop().replace(/\.hbdata$/, "").replace(/^DA_Building_/, "");
          for (const id of n.RequiredTechs || n.RequiredTechIds || []) (buildingNeeds[id.toLowerCase()] ||= []).push(n.Id || n.NodeId || b);
        }
      }
    } catch (e) { /* unreadable: skip */ }
  }
  const icons = walkFiles(assets, (n) => n.toLowerCase().endsWith(".png")).map((f) => toRel(assets, f))
    .filter((r) => !/^(Meshes|Materials)\//i.test(r)).sort();
  resources.sort((a, b) => a.name.localeCompare(b.name));
  buildings.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  trees.sort((a, b) => a.file.localeCompare(b.file));
  return { dir, project: projectFileIn(dir).replace(/\.hbproject$/i, ""), trees, resources, buildings, icons, buildingNeeds,
    factionTree: readSettings(dir).FactionTechTree || "" };
}

// A tree and its techs as the game has them, plus the designer project exported with it (if any).
function importTree(projectDir, treeRel) {
  const dir = resolveProject(projectDir);
  if (!dir) return { error: "No Hyperborea project there." };
  const assets = assetsOf(dir);
  const treeAbs = assetPath(assets, treeRel);
  const tree = readHbdata(treeAbs);
  if (!isTree(tree.type)) return { error: `${treeRel} is not a tech tree (${tree.type || "no type"}).` };
  const techs = [], missing = [];
  for (const rel of tree.data.Techs || []) {
    try {
      const t = readHbdata(assetPath(assets, rel));
      if (!isTech(t.type)) { missing.push(rel); continue; }
      techs.push({ file: rel, data: t.data });
    } catch (e) { missing.push(rel); }
  }
  let designer = null;
  try { designer = JSON.parse(fs.readFileSync(treeAbs.replace(/\.hbdata$/i, "") + ".detree", "utf8")); } catch (e) { /* none */ }
  return { treeFile: toRel(assets, treeAbs), treeId: treeId(tree.data), sectors: tree.data.Sectors || [], techs, missing, designer };
}

const safeStem = (s) => String(s || "").replace(/[^\w\-]+/g, "_").replace(/^_+|_+$/g, "") || "Tech";

// o: { project, treeFile, treeId, techDir, sectors (names, in tab order), techs: [{key, file, data (without Prerequisites), prereqKeys, anyPrereqKeys, anyPrereqGroups, mutexKeys, prereqLevels, anyPrereqLevels}],
//      icons: {name: base64 PNG}, designer (the .detree text), setFactionTree, deleteStale, dryRun }
// Returns the files written, each tech's file (by key) and the tech files the old tree had that this one drops.
function exportTree(o) {
  const dir = resolveProject(o.project);
  if (!dir) return { error: "No Hyperborea project there (a folder with a .hbproject file and a Content folder)." };
  const assets = assetsOf(dir);
  if (!/\.hbdata$/i.test(o.treeFile || "")) return { error: "The tree file must be a .hbdata path, e.g. data/Research/DA_TechTree_Default.hbdata." };
  const treeAbs = assetPath(assets, o.treeFile);
  const techDir = String(o.techDir || "data/Research/Techs").replace(/\\/g, "/").replace(/\/+$/, "");
  assetPath(assets, techDir);

  // An existing tree file must be a tech tree: never overwrite some other asset.
  let oldTechs = [];
  if (fs.existsSync(treeAbs)) {
    const t = hbdataType(treeAbs);
    if (!isTree(t)) return { error: `${o.treeFile} exists and is not a tech tree (${t || "no type"}).` };
    try { oldTechs = readHbdata(treeAbs).data.Techs || []; } catch (e) { /* unreadable: nothing to compare */ }
  }

  // Files: a tech keeps its file; new ones get DA_Tech_<TechId>.hbdata, unique, and never another asset's file.
  const files = {}, used = new Set();
  for (const t of o.techs) if (t.file) { const k = t.file.toLowerCase(); if (!used.has(k)) { files[t.key] = t.file; used.add(k); } }
  for (const t of o.techs) {
    if (files[t.key]) continue;
    const stem = "DA_Tech_" + safeStem(t.data.Id);
    for (let i = 1; ; i++) {
      const rel = `${techDir}/${stem}${i > 1 ? "_" + i : ""}.hbdata`;
      const abs = assetPath(assets, rel);
      const ours = oldTechs.some((x) => x.toLowerCase() === rel.toLowerCase());
      if (!used.has(rel.toLowerCase()) && (!fs.existsSync(abs) || ours)) { files[t.key] = rel; used.add(rel.toLowerCase()); break; }
    }
  }
  for (const t of o.techs) {
    const abs = assetPath(assets, files[t.key]);
    if (fs.existsSync(abs)) { const ty = hbdataType(abs); if (!isTech(ty)) return { error: `${files[t.key]} exists and is not a tech (${ty || "no type"}).` }; }
  }
  const stale = oldTechs.filter((rel) => !used.has(rel.toLowerCase()));
  if (o.dryRun) return { ok: true, dryRun: true, files, stale };

  const written = [];
  // Uploaded icons go to data/Research/Icons/<name>.png.
  for (const [name, b64] of Object.entries(o.icons || {})) {
    const rel = `${ICON_DIR}/${safeStem(name.replace(/\.png$/i, ""))}.png`;
    const abs = assetPath(assets, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, Buffer.from(b64, "base64"));
    written.push(rel);
  }
  const from = o.sourceName ? `written by Research Designer from ${o.sourceName}` : "written by Research Designer";
  for (const t of o.techs) {
    const data = { ...t.data, Prerequisites: (t.prereqKeys || []).map((k) => files[k]).filter(Boolean) };
    // Required levels only when one is above 1 (parallel to Prerequisites / AnyOfPrerequisites).
    const preL = (t.prereqKeys || []).map((k, i) => [k, (t.prereqLevels || [])[i] || 1]).filter(([k]) => files[k]).map(([, l]) => l);
    if (preL.some((l) => l > 1)) data.PrerequisiteLevels = preL;
    // One-of groups and mutual exclusion only when used: other files stay as they were.
    const anyKeys = (t.anyPrereqKeys || []).filter((k) => files[k]);
    if (anyKeys.length) {
      data.AnyOfPrerequisites = anyKeys.map((k) => files[k]);
      const gs = anyKeys.map((k) => (t.anyPrereqGroups || [])[(t.anyPrereqKeys || []).indexOf(k)] || 0);
      if (gs.some((g) => g)) data.AnyOfPrerequisiteGroups = gs;
      const ls = anyKeys.map((k) => (t.anyPrereqLevels || [])[(t.anyPrereqKeys || []).indexOf(k)] || 1);
      if (ls.some((l) => l > 1)) data.AnyOfPrerequisiteLevels = ls;
    }
    const mx = (t.mutexKeys || []).map((k) => files[k]).filter(Boolean);
    if (mx.length) data.MutuallyExclusive = mx;
    writeHbdata(assetPath(assets, files[t.key]), TECH_TYPE, from + ".", data);
    written.push(files[t.key]);
  }
  writeHbdata(treeAbs, TREE_TYPE, from + ".", { Id: o.treeId || "", Techs: o.techs.map((t) => files[t.key]), Sectors: o.sectors || [] });
  written.push(toRel(assets, treeAbs));
  if (o.designer) {
    fs.writeFileSync(treeAbs.replace(/\.hbdata$/i, "") + ".detree", o.designer, "utf8");
    written.push(toRel(assets, treeAbs).replace(/\.hbdata$/i, "") + ".detree");
  }

  const deleted = [];
  if (o.deleteStale) {
    for (const rel of stale) {
      const abs = assetPath(assets, rel);
      if (!fs.existsSync(abs) || !isTech(hbdataType(abs))) continue;
      fs.unlinkSync(abs);
      if (fs.existsSync(abs + ".hbid")) fs.unlinkSync(abs + ".hbid");
      deleted.push(rel);
    }
  }

  let settings = null;
  if (o.setFactionTree) {
    const f = path.join(dir, "Config", "Settings", SETTINGS_FILE);
    const s = readSettings(dir);
    s.FactionTechTree = toRel(assets, treeAbs);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(s, null, 2) + "\n", "utf8");
    settings = path.relative(dir, f).split(path.sep).join("/");
  }
  return { ok: true, project: dir, files, written, stale: o.deleteStale ? [] : stale, deleted, settings, treePath: treeAbs };
}

// A PNG under Content/assets as a data URL (icons on the canvas).
function imageData(projectDir, rel) {
  const dir = resolveProject(projectDir);
  if (!dir) return null;
  const abs = assetPath(assetsOf(dir), rel);
  if (!fs.existsSync(abs)) return null;
  return "data:image/png;base64," + fs.readFileSync(abs).toString("base64");
}

module.exports = { resolveProject, guessProject, scan, importTree, exportTree, imageData, readHbdata, ICON_DIR };
