// Round trip against a copy of the real project: import the game's tech tree, edit it, export, import again.
// node test/export.js [project dir]   (default: the project next to the tool)
const fs = require("fs"), path = require("path"), os = require("os"), vm = require("vm"), assert = require("assert");
const hb = require("../hyperborea");
const ctx = { window: {}, console }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../app/js/model.js"), "utf8"), ctx);
const M = ctx.window.Model;

const src = hb.resolveProject(process.argv[2]) || hb.guessProject(__dirname);
assert(src, "no Hyperborea project found");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rd-test-"));
const copy = (rel) => fs.cpSync(path.join(src, rel), path.join(tmp, rel), { recursive: true });
copy(fs.readdirSync(src).find((f) => f.endsWith(".hbproject")));
for (const rel of ["Config", "Content/assets/data/Research", "Content/assets/data/Colony_Management"]) if (fs.existsSync(path.join(src, rel))) copy(rel);
fs.mkdirSync(path.join(tmp, "Content/assets/ui"), { recursive: true });
console.log("project copy:", tmp);

const s = hb.scan(tmp);
assert(!s.error, s.error);
console.log("scan:", s.trees.length, "trees,", s.resources.length, "resources,", Object.keys(s.buildingNeeds).length, "tech ids needed by buildings; faction tree:", s.factionTree || "(unset)");
const res = hb.importTree(tmp, s.trees[0].file);
assert(!res.error, res.error);
const P = M.fromGame(res);
const kinds = {}; P.techs.forEach((t) => (kinds[t.kind] = (kinds[t.kind] || 0) + 1));
console.log("imported:", P.techs.length, "techs; branches:", P.branches.map((b) => b.id).join(", "), "; kinds:", JSON.stringify(kinds));
assert.strictEqual(P.techs.length, res.techs.length);
const before = new Map(res.techs.map((t) => [t.file, t.data]));

// Edit: rename a tech (its file must stay), add a branch from the template, a modifier and an uploaded icon.
const t0 = P.techs[0];
const ownMods = t0.mods.length; // the project's own modifiers on it, before the test's
t0.name = "Renamed"; t0.techId = "Renamed_Tech";
t0.mods.push(Object.assign(M.newMod(), { TargetResource: s.resources[0].path, Value: 0.15 }));
// Modifiers v2: type keys resolve from the resource, and a tech always grants into the Technology channel.
assert.strictEqual(M.modKey({ Type: "global_$Resource$_output", TargetResource: "data/x/DA_Resource_IndustrialWater.hbdata" }), "global_industrial_water_output");
assert.strictEqual(M.modKey({ Type: "global_$Resource$_demand" }, "Rare Ores"), "global_rare_ores_demand");
const eff = M.modEffect({ Type: "global_$Resource$_demand", Value: -0.05 }); // less input is good
assert.strictEqual(eff.text, "-5%"); assert.strictEqual(eff.good, true);
// Operating costs: credit upkeep is evaluated by the game by its key (Target None); +10% upkeep is bad, -10% good.
const upkeep = M.newMod(); M.setModType(upkeep, "global_upkeep_cost"); upkeep.Value = 0.1;
assert.strictEqual(upkeep.Target, "None"); assert(M.isLive(upkeep), "upkeep evaluated in game"); assert(M.isLive(M.newMod()));
assert.strictEqual(M.modEffect(upkeep).good, false); assert.strictEqual(M.modEffect(upkeep, -0.1).good, true);
assert(!M.isLive({ Type: "global_stability" }));
// Building scope: the scan lists the project's buildings with their category; output, demand and upkeep can target a
// category or one building, and other types export no TargetBuilding.
const farms = s.buildings.filter((b) => b.category === "Food");
assert(farms.length > 0, "farms scanned"); assert(s.buildings.some((b) => b.category === "Mining"));
assert(M.buildingScoped(upkeep) && M.buildingScoped(M.newMod()) && !M.buildingScoped({ Type: "global_stability" }));
upkeep.TargetBuilding = "Food";
assert.strictEqual(M.buildingScopeLabel(upkeep), "Farming (Food) buildings");
assert.strictEqual(M.buildingScopeLabel({ TargetBuilding: farms[0].path }, s.buildings), farms[0].name);
assert.strictEqual(M.buildingScopeLabel({}), "all buildings");
// Older rows (no Type) take it from the target; a legacy channel is flagged and exported as Technology.
const legacy = M.loadMod({ Target: "BuildSpeed", Channel: "Government", Value: 0.05 });
assert.strictEqual(legacy.Type, "global_build_speed");
t0.mods.push(legacy);
assert(M.validate(P).some((p) => p.level === "info" && /Government channel/.test(p.msg)), "legacy channel flagged");
// Any type: catalogue types the game doesn't evaluate yet, booleans and custom keys export with Target None and their key.
const stab = M.newMod(); M.setModType(stab, "global_stability"); stab.Value = 5;
const charter = M.newMod(); M.setModType(charter, "allow_colony_charter");
const custom = M.newMod(); M.setModType(custom, "global_$Resource$_salvage_yield"); custom.TargetResource = s.resources[1].path;
assert.strictEqual(M.modEffect(stab).text, "+5"); assert.strictEqual(M.modEffect(charter).text, "yes"); assert(M.modType(custom).custom);
t0.mods.push(stab, charter, custom);
assert(M.validate(P).some((p) => /global_stability is carried by name/.test(p.msg)), "not-yet-evaluated type noted");
const badKey = M.newMod(); M.setModType(badKey, "Global Thing"); t0.mods.push(badKey);
assert(M.validate(P).some((p) => p.level === "warn" && /snake_case/.test(p.msg)), "bad key warned"); t0.mods.pop();
stab.TargetBuilding = "Food"; // not building-scoped: dropped on export
const scopedOut = Object.assign(M.newMod(), { TargetResource: s.resources[0].path, TargetBuilding: "Mining" });
const g = M.toGame(P).find((x) => x.key === t0.key).data.Modifiers;
t0.mods.push(scopedOut);
const g2 = M.toGame(P).find((x) => x.key === t0.key).data.Modifiers;
assert.strictEqual(g2[g2.length - 1].TargetBuilding, "Mining"); t0.mods.pop();
assert(g.every((m) => m.Channel === "Technology"), "exported into Technology");
g.splice(0, ownMods);
assert.deepStrictEqual(g.map((m) => [m.Type, m.Target]).map(String), [["global_$Resource$_output", "ResourceOutput"], ["global_build_speed", "BuildSpeed"],
  ["global_stability", "None"], ["allow_colony_charter", "None"], ["global_$Resource$_salvage_yield", "None"]].map(String));
assert.strictEqual(g[2].TargetBuilding, ""); assert.strictEqual(g[0].TargetBuilding, "");
assert.strictEqual(g[2].TargetResource, ""); assert.strictEqual(g[3].Value, 1); assert.strictEqual(g[4].TargetResource, s.resources[1].path);
// The project's second sector (Civic in UE's tree) gets the template, then is renamed Society.
const second = P.sectors[1];
const made = M.addBranchTemplate(P, { sector: second, branch: "Administration", entryName: "", generalTiers: 2, tierNames: ["Clerks"], step: true, stepName: "", specs: ["Bureaus", "Archives"], end: true, endName: "", baseCost: 40, growth: 1.5 });
console.log("template made:", made.map((t) => `${t.techId}(${t.kind},${t.cost})`).join(" "));
// Sectors: the project's tree's own (at least two); add one, rename one, reorder.
const start = [...P.sectors];
assert(start.length >= 2, "the project's tree has at least two sectors");
const expSectors = start.map((x) => (x === second ? "Society" : x)).concat("Psionics");
[expSectors[expSectors.length - 2], expSectors[expSectors.length - 1]] = [expSectors[expSectors.length - 1], expSectors[expSectors.length - 2]];
assert(/already/.test(M.sectorNameProblem(P, second.toLowerCase())) && M.sectorNameProblem(P, "None") && M.sectorNameProblem(P, " ") && !M.sectorNameProblem(P, second.toUpperCase(), second));
M.addSector(P, "Psionics");
const psi = M.addBranchTemplate(P, { sector: "Psionics", branch: "Minds", entryName: "", generalTiers: 1, tierNames: [], step: false, stepName: "", specs: [], end: false, endName: "", baseCost: 30, growth: 1.5 });
M.renameSector(P, second, "Society");
M.moveSector(P, "Psionics", -1);
assert.deepStrictEqual([...P.sectors], expSectors);
const eqv = (a, b) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
// Levels: 1/6 .. 6/6, +0.05 output at level 1 up to +0.5 at level 6 (totals; the game raises the modifier each level).
const lvl = psi[psi.length - 1];
const out5 = M.newMod(); out5.TargetResource = s.resources[0].path; out5.Value = 0.05; lvl.mods.push(out5);
M.setLevels(lvl, 6);
eqv(out5.LevelValues, [0.05, 0.1, 0.15, 0.2, 0.25, 0.3]); // default: each level adds the first's value
out5.LevelValues[5] = 0.5; out5.LevelValues = M.evenSteps(out5.LevelValues);
eqv(out5.LevelValues, [0.05, 0.14, 0.23, 0.32, 0.41, 0.5]);
lvl.levelCosts = M.growCosts(40, 1.5, 6);
eqv(lvl.levelCosts, [40, 60, 90, 135, 205, 305]);
assert.strictEqual(M.totalCost(lvl), 835);
const lg = M.toGame(P).find((x) => x.key === lvl.key).data;
assert.strictEqual(lg.MaxLevel, 6); assert.strictEqual(lg.Cost, 40); eqv(lg.LevelCosts, lvl.levelCosts);
eqv(lg.Modifiers[0].LevelValues, out5.LevelValues); assert.strictEqual(lg.Modifiers[0].Value, 0.05);
// Back to one level: no level data, the level-1 values stay.
const one = M.clone(lvl); M.setLevels(one, 1);
assert.strictEqual(one.cost, 40); eqv(one.levelCosts, []); assert.strictEqual(one.mods[0].Value, 0.05); eqv(one.mods[0].LevelValues, []);
assert(M.toGame(P).filter((x) => P.techs.find((t) => t.key === x.key).levels === 1).every((x) => !("MaxLevel" in x.data) && x.data.Modifiers.every((m) => !("LevelValues" in m))), "no level data unless it has levels");
assert(made.every((t) => t.sector === "Society") && P.branches.some((b) => b.sector === "Society" && b.id === "Administration"));
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
P.icons["My Icon.png"] = "data:image/png;base64," + png; made[0].icon = M.UPLOAD + "My Icon.png";
// Drop one tech from the old tree: its file shows as stale.
const dropped = P.techs.find((t) => t.kind === "spec" && t.file);
P.techs = P.techs.filter((t) => t !== dropped); P.techs.forEach((t) => (t.prereqs = t.prereqs.filter((k) => k !== dropped.key)));
// Unlocks buildings: on, the tech's file lists them; off, they're kept in the designer but not exported.
const builds = made[1], keptOff = made[2];
builds.unlocksBuildings = true;
assert(M.validate(P).some((p) => p.level === "warn" && /unlock buildings but lists none/.test(p.msg)), "empty list warned");
builds.buildings.push(farms[0].path);
keptOff.buildings.push(farms[0].path);
eqv(M.toGame(P).find((x) => x.key === builds.key).data.UnlocksBuildings, [farms[0].path]);
assert(!("UnlocksBuildings" in M.toGame(P).find((x) => x.key === keptOff.key).data), "off: not exported");
// (The project's own techs that already unlock buildings keep their lists.)
const hadList = (x) => ((before.get(P.techs.find((t) => t.key === x.key).file) || {}).UnlocksBuildings || []).length > 0;
assert(M.toGame(P).filter((x) => x.key !== builds.key && !hadList(x)).every((x) => !("UnlocksBuildings" in x.data)), "no list unless it unlocks some");
assert.strictEqual(M.buildingName(farms[0].path, s.buildings), farms[0].name);
const probs = M.validate(P).filter((p) => p.level === "error");
assert.strictEqual(probs.length, 0, JSON.stringify(probs));

const o = { project: tmp, treeFile: P.treeFile, treeId: P.treeId, techDir: P.techDir, sectors: P.sectors, techs: M.toGame(P), icons: M.usedIcons(P), sourceName: "test.detree" };
const dry = hb.exportTree({ ...o, dryRun: true });
assert(dry.ok, dry.error);
assert.deepStrictEqual(dry.stale, [dropped.file]);
for (const t of P.techs) t.file = dry.files[t.key];
const out = hb.exportTree({ ...o, techs: M.toGame(P), designer: M.serialize(P), setFactionTree: true, deleteStale: true });
assert(out.ok, out.error);
console.log("written:", out.written.length, "deleted:", out.deleted, "settings:", out.settings);
assert.strictEqual(t0.file, res.techs.find((x) => x.data.Id === before.get(t0.file).Id).file, "renamed tech keeps its file");
assert(!fs.existsSync(path.join(tmp, "Content/assets", dropped.file)), "stale file deleted");
assert(fs.existsSync(path.join(tmp, "Content/assets/data/Research/Icons/My_Icon.png")), "icon exported");
const settings = JSON.parse(fs.readFileSync(path.join(tmp, "Config/Settings/DE.DEGameModeSettings.json"), "utf8"));
assert.strictEqual(settings.FactionTechTree, P.treeFile);

// What the game reads back.
const tree = hb.readHbdata(path.join(tmp, "Content/assets", P.treeFile));
assert.strictEqual(tree.type, "DE::TechTree");
assert.strictEqual(tree.data.Techs.length, P.techs.length);
assert.deepStrictEqual(tree.data.Sectors, expSectors);
assert.strictEqual(hb.readHbdata(path.join(tmp, "Content/assets", psi[0].file)).data.Sector, "Psionics");
for (const f of tree.data.Techs) {
  const t = hb.readHbdata(path.join(tmp, "Content/assets", f));
  assert.strictEqual(t.type, "DE::Tech", f);
  for (const k of ["Id", "Name", "Description", "Icon", "Sector", "Branch", "Cost", "Prerequisites", "Modifiers", "TreeX", "TreeY"]) assert(k in t.data, f + " lacks " + k);
  for (const p of t.data.Prerequisites) assert(tree.data.Techs.includes(p), `${f}: prerequisite ${p} not in the tree`);
}
// Untouched techs come back the same apart from the header (data identical).
let same = 0;
for (const [file, data] of before) {
  if (file === t0.file || file === dropped.file) continue;
  const now = hb.readHbdata(path.join(tmp, "Content/assets", file)).data;
  if (data.Prerequisites.some((p) => p === dropped.file)) continue;
  // Its sector renamed (the test renames the second sector to Society): that's the only change.
  assert.deepStrictEqual(now, data.Sector === second ? { ...data, Sector: "Society" } : data, file + " changed"); same++;
}
console.log("unchanged techs identical:", same);
const sample = path.join(tmp, "Content/assets", made[made.length - 1].file);
console.log("--- " + made[made.length - 1].file + "\n" + fs.readFileSync(sample, "utf8"));

// Import again: the designer data restores kinds and tiers exactly.
const again = M.fromGame(hb.importTree(tmp, P.treeFile));
assert.strictEqual(again.techs.length, P.techs.length);
for (const t of again.techs) { const o2 = P.techs.find((x) => x.file === t.file); assert.strictEqual(t.kind, o2.kind); assert.strictEqual(t.tier, o2.tier); assert.deepStrictEqual(t.prereqs.length, o2.prereqs.length); }
assert(again.icons["My Icon.png"]);
assert.deepStrictEqual([...again.sectors], expSectors);
assert.strictEqual(again.techs.filter((t) => t.sector === "Psionics").length, psi.length);
const lvlBack = again.techs.find((t) => t.file === lvl.file);
assert.strictEqual(lvlBack.levels, 6); eqv(lvlBack.levelCosts, lvl.levelCosts); eqv(lvlBack.mods[0].LevelValues, out5.LevelValues);
eqv(hb.readHbdata(path.join(tmp, "Content/assets", builds.file)).data.UnlocksBuildings, [farms[0].path]);
const bBack = again.techs.find((t) => t.file === builds.file), offBack = again.techs.find((t) => t.file === keptOff.file);
assert(bBack.unlocksBuildings); eqv(bBack.buildings, [farms[0].path]);
assert(!offBack.unlocksBuildings && !offBack.buildings.length, "off: not in the game's file");
const lvlDisk = hb.readHbdata(path.join(tmp, "Content/assets", lvl.file)).data;
assert.strictEqual(lvlDisk.MaxLevel, 6); eqv(lvlDisk.Modifiers[0].LevelValues, out5.LevelValues);
// A tree whose techs name a sector it doesn't list: the sector is added after the listed ones; case follows the list.
const odd = M.normalize({ format: "de-research", sectors: ["Alpha"], techs: [{ key: "a", sector: "alpha" }, { key: "b", sector: "Beta" }, { key: "c", sector: "None" }] });
assert.deepStrictEqual([...odd.sectors], ["Alpha", "Beta", "Economic"]); assert.strictEqual(odd.techs[0].sector, "Alpha");
// Never overwrite something that isn't a tech tree.
const bad = hb.exportTree({ ...o, treeFile: "data/Colony_Management/Resources/DA_Resource_Food.hbdata" });
assert(bad.error && /not a tech tree/.test(bad.error));
assert.throws(() => hb.exportTree({ ...o, treeFile: "../../../evil.hbdata" }), /Not a path in Content\/assets/);
console.log("ALL OK");
fs.rmSync(tmp, { recursive: true, force: true });
