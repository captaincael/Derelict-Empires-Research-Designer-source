// The designer's project model, its save format (.detree), conversion to and from the game's tech assets,
// validation, auto-layout and the branch template.
"use strict";

// Sectors are the project's own, named and ordered (P.sectors): the research screen shows a tab for each, in this
// order. A new project starts with these three; older game trees that list none use them too.
const DEFAULT_SECTORS = ["Economic", "Civic", "Military"];
const KINDS = {
  entry:   { label: "Sector entry",   color: "#2fae74" },
  general: { label: "General line",   color: "#3d86f0" },
  step:    { label: "Step",           color: "#5aa2ff" },
  spec:    { label: "Specialisation", color: "#d9920f" },
  end:     { label: "Branch end",     color: "#e5605f" },
};
const MOD_TARGETS = ["None", "ResourceOutput", "ResourceDemand", "PAIGrowth", "GrowthCeiling", "LabourPoints", "AssemblyThroughput", "BuildSpeed"];
const MOD_CHANNELS = ["None", "Society", "Hazard", "Trait", "Supply", "Event", "Other", "Technology", "Government", "Minister"];
const RESOURCE_TARGETS = new Set(["ResourceOutput", "ResourceDemand"]);

// Modifiers v2 (rev 4): an author picks a named modifier type (Type) and a value; the source picks the channel. A tech
// is a Technology source, so it grants into the Technology channel. Any type can be granted: the catalogue below or a
// custom key. Types the game evaluates today carry their EModTarget; the rest export with Target None and their Type
// key, so the game keeps them (by name, for Lua/events and future systems) without feeding them into a channel.
// kind: pct (0.10 = +10%), flat (+2), bool (1 = granted), scaled (per unit of ScaleBy). color: whether more is good.
const TECH_CHANNEL = "Technology";
const RES = "$Resource$";
const MOD_TYPES = [
  // In the game's pipeline now.
  // building: can be limited to a building category or one building (TargetBuilding).
  { key: "global_$Resource$_output",   target: "ResourceOutput",     label: "Resource output",            group: "Economy", building: true },
  // Operating costs: negative is cheaper (-0.10 = 10% less), positive dearer.
  { key: "global_$Resource$_demand",   target: "ResourceDemand",     label: "Operating cost: resource input", group: "Economy", color: "bad", building: true },
  { key: "global_upkeep_cost",         label: "Operating cost: credit upkeep", group: "Economy", color: "bad", live: true, building: true },
  { key: "global_assembly_throughput", target: "AssemblyThroughput", label: "Assembly throughput",        group: "Economy" },
  { key: "global_build_speed",         target: "BuildSpeed",         label: "Build speed",                group: "Colony" },
  { key: "global_pai_growth",          target: "PAIGrowth",          label: "PAI growth",                 group: "Colony" },
  { key: "global_growth_ceiling",      target: "GrowthCeiling",      label: "Growth ceiling",             group: "Colony" },
  { key: "global_labour_points",       target: "LabourPoints",       label: "Labour points",              group: "Colony" },
  // Modifiers v2 catalogue: carried by key until their systems read them.
  { key: "global_building_cost",       label: "Building cost",              group: "Economy", color: "bad" },
  { key: "global_stockpile_capacity",  label: "Stockpile capacity",         group: "Economy" },
  { key: "global_$Resource$_extraction_speed", label: "Deposit extraction speed", group: "Economy" },
  { key: "can_extract_$Resource$",     label: "Can extract resource",       group: "Economy", kind: "bool" },
  { key: "ban_exports_of_$Resource$",  label: "Ban exports of resource",    group: "Economy", kind: "bool", color: "neutral" },
  { key: "ban_imports_of_$Resource$",  label: "Ban imports of resource",    group: "Economy", kind: "bool", color: "neutral" },
  { key: "global_stability",           label: "Stability",                  group: "Colony",  kind: "flat" },
  { key: "global_stability_modifier",  label: "Stability %",                group: "Colony" },
  { key: "global_influence",           label: "Influence",                  group: "Colony",  kind: "flat" },
  { key: "global_influence_scaled",    label: "Influence per PAI level",    group: "Colony",  kind: "scaled" },
  { key: "global_unrest",              label: "Unrest",                     group: "Colony",  kind: "flat", color: "bad" },
  { key: "global_research_speed",      label: "Research speed",             group: "Research" },
  { key: "global_research_points",     label: "Research points",            group: "Research", kind: "flat" },
  { key: "global_research_ceiling",    label: "Research ceiling",           group: "Research", kind: "flat" },
  { key: "global_reverse_engineering_speed", label: "Reverse engineering speed", group: "Research" },
  { key: "global_tech_cost",           label: "Tech cost",                  group: "Research", color: "bad" },
  { key: "global_claim_range",         label: "Claim range",                group: "Territory", kind: "flat" },
  { key: "global_claim_cost",          label: "Claim cost",                 group: "Territory", color: "bad" },
  { key: "global_political_influence_modifier", label: "Political influence %", group: "Territory" },
  { key: "global_integration_speed",   label: "Colony integration speed",   group: "Territory" },
  { key: "global_colony_ship_cost",    label: "Colony ship cost",           group: "Territory", color: "bad" },
  { key: "global_immigration",         label: "Immigration",                group: "Colony" },
  { key: "allow_colony_charter",       label: "Allow colony charters",      group: "Territory", kind: "bool" },
  { key: "fleet_top_speed",            label: "Fleet top speed",            group: "Ships" },
  { key: "fleet_maintenance_cost",     label: "Fleet maintenance cost",     group: "Ships", color: "bad" },
  { key: "global_fuel_per_light_year", label: "Fuel per light year",        group: "Ships", color: "bad" },
  { key: "global_ship_build_speed",    label: "Ship build speed",           group: "Ships" },
  { key: "ship_hull_integrity",        label: "Hull integrity",             group: "Ships" },
  { key: "ship_armor_rating",          label: "Armor rating",               group: "Ships" },
  { key: "ship_flux_capacity",         label: "Flux capacity",              group: "Ships" },
  { key: "ship_flux_dissipation",      label: "Flux dissipation",           group: "Ships" },
  { key: "ship_cargo_capacity",        label: "Cargo capacity",             group: "Ships" },
  { key: "ship_recovery_rate",         label: "Recovery rate",              group: "Ships" },
  { key: "allow_orbital_shipyard",     label: "Allow orbital shipyards",    group: "Ships", kind: "bool" },
  { key: "max_shipyard_level",         label: "Max shipyard level",         group: "Ships", kind: "flat" },
  { key: "army_strength_damage",       label: "Army strength damage",       group: "Army" },
  { key: "army_organization_damage",   label: "Army organization damage",   group: "Army" },
  { key: "army_maintenance_cost",      label: "Army maintenance cost",      group: "Army", color: "bad" },
  { key: "global_envoy_slots",         label: "Envoy slots",                group: "Diplomacy", kind: "flat" },
  { key: "allowed_alliance",           label: "Allow alliances",            group: "Diplomacy", kind: "bool" },
  { key: "minister_slots",             label: "Minister slots",             group: "Government", kind: "flat" },
].map((t) => Object.assign({ kind: "pct", color: "good", target: "None", live: t.target && t.target !== "None" }, t));
const MOD_GROUPS = [...new Set(MOD_TYPES.map((t) => t.group))];
const modTypeByKey = (key) => MOD_TYPES.find((t) => t.key === key) || null;
const modTypeByTarget = (target) => MOD_TYPES.find((t) => t.target === target && t.target !== "None") || null;
// A row's catalogue entry, or for a custom key a guess from its name (EU5 conventions).
function modType(m) {
  const t = modTypeByKey(m.Type);
  if (t) return t;
  const k = String(m.Type || "");
  return { key: k, target: "None", custom: true, label: "Custom", group: "Custom",
    kind: /^(allow|allowed|can|ban|enable|disallow)_|_blocked$|_allowed$/.test(k) ? "bool" : /_scaled$/.test(k) ? "scaled" : "pct",
    color: /_cost$|_cost_modifier$|_decay$|_unrest$|^ban_/.test(k) ? "bad" : "good" };
}
const needsResource = (m) => String(m.Type || "").includes(RES);
// The game's building categories, as TargetBuilding names them (Food is the Farming folder's buildings).
const BUILDING_CATEGORIES = [["Food", "Farming (Food)"], ["Mining", "Mining"], ["Industry", "Industry (light and heavy)"],
  ["Military", "Military"], ["Civic", "Civic"], ["Spaceport", "Spaceport"]];
const buildingScoped = (m) => !!modType(m).building;
// "All buildings", "Farming (Food) buildings" or the building's name (buildings: the scan's list, if known).
function buildingScopeLabel(m, buildings) {
  const tb = m.TargetBuilding || "";
  if (!tb) return "all buildings";
  const c = BUILDING_CATEGORIES.find(([k]) => k.toLowerCase() === tb.toLowerCase());
  if (c) return `${c[1]} buildings`;
  const b = (buildings || []).find((x) => x.path === tb);
  return b ? b.name : tb.split("/").pop().replace(/\.hbdata$/i, "");
}
// Evaluated by the game today: by its EModTarget, or by its Type key (live without a target, e.g. global_upkeep_cost).
const isLive = (m) => !!modType(m).live;
// "Industrial Water" or ".../DA_Resource_IndustrialWater.hbdata" -> "industrial_water".
const snake = (s) => String(s || "").replace(/\.hbdata$/i, "").split("/").pop().replace(/^DA_Resource_/i, "")
  .replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
// The key a row resolves to, e.g. global_metals_output. resourceName: the display name, if known.
function modKey(m, resourceName) {
  const k = String(m.Type || "");
  return k.includes(RES) ? k.replace(RES, snake(resourceName || m.TargetResource) || "<resource>") : k;
}
// What it does, in words, and whether that's good (green) for the faction.
function modEffect(m, value) {
  const v = +(value ?? m.Value) || 0, t = modType(m);
  if (t.kind === "bool") return { text: v ? "yes" : "no", good: t.color === "neutral" || !!v === (t.color !== "bad") };
  const n = t.kind === "pct" ? `${Math.round(v * 1000) / 10}%` : `${Math.round(v * 100) / 100}`;
  return { text: (v >= 0 ? "+" : "") + n + (t.kind === "scaled" ? " each" : ""), good: t.color === "neutral" || (t.color === "bad" ? v <= 0 : v >= 0) };
}
// Older files and game assets without a Type: take it from the target.
function fillType(m) {
  if (!m.Type) { const t = modTypeByTarget(m.Target); m.Type = t ? t.key : ""; }
  return m;
}
const NODE_W = 150, NODE_H = 52;

let _uid = 0;
const uid = () => "t" + Date.now().toString(36) + (++_uid).toString(36);
const clone = (o) => JSON.parse(JSON.stringify(o));

function newProject() {
  return {
    format: "de-research", version: 1,
    treeId: "Default", treeFile: "data/Research/DA_TechTree_Default.hbdata", techDir: "data/Research/Techs",
    direction: "LR", grid: 10,
    sectors: [...DEFAULT_SECTORS], branches: [], techs: [], icons: {},
  };
}

function newTech(over) {
  return Object.assign({
    key: uid(), techId: "", name: "New tech", desc: "", icon: "", sector: "Economic", branch: "", cost: 50,
    levels: 1, levelCosts: [], // levels > 1: researched level by level, levelCosts[i] = RP of level i + 1
    tier: 0, kind: "general", prereqs: [], mods: [], x: 0, y: 0, file: "",
    // Prerequisites in groups, as in a Volksgeist focus tree: orGroup maps a prerequisite (a key in prereqs) to its
    // one-of group (1, 2...): the tech needs every prerequisite not in a group, and at least one of each group.
    // mutex: the techs it's mutually exclusive with (kept both ways): once either is unlocked, the other is locked.
    // preLevel: for a prerequisite with levels, the level it must reach (2+; missing: level 1).
    orGroup: {}, mutex: [], preLevel: {},
    // unlocksBuildings: researching it lets the faction build `buildings` (building asset paths). A building any tech
    // lists is locked in game until one of them is researched. Off keeps the list but exports none.
    unlocksBuildings: false, buildings: [],
  }, over || {});
}
// LevelValues: for a tech with levels, the modifier's total at each level (cumulative), [0] = level 1.
const newMod = () => ({ Type: "global_$Resource$_output", Target: "ResourceOutput", TargetResource: "", TargetBuilding: "", Channel: "Technology", Value: 0.1, SourceID: "", Duration: 0, LevelValues: [] });
// A row from a .detree or a game asset: defaults, and a Type taken from the target when it has none.
const loadMod = (m) => fillType(Object.assign(newMod(), { Type: "" }, m));
// Set a row's type; the game's Target follows from it.
function setModType(m, key) {
  m.Type = String(key || "").trim();
  m.Target = modType(m).target;
  if (!needsResource(m)) m.TargetResource = "";
  if (modType(m).kind === "bool") m.Value = +m.Value ? 1 : 0;
}

// ---- Levels: a tech researched 1/N .. N/N; each level freezes its own cost and sets its modifiers to that level's
// total (the game raises the modifier it granted at level 1, so the values are cumulative, not added per level). ----
const MAX_LEVELS = 20;
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
// Next entry of a series: keep the last step (or repeat the only value).
const extend = (arr, n, first, decimals) => {
  const out = arr.slice(0, n);
  if (!out.length) out.push(first);
  while (out.length < n) { const k = out.length; out.push(round(out[k - 1] + (k > 1 ? out[k - 1] - out[k - 2] : 0), decimals)); }
  return out;
};
// Arrays sized to the tech's levels; a tech without levels has none (its cost and Values are the whole story).
function fixLevels(t) {
  t.levels = Math.max(1, Math.min(MAX_LEVELS, Math.round(+t.levels || 1)));
  if (t.levels === 1) {
    if (t.levelCosts.length) t.cost = t.levelCosts[0];
    t.levelCosts = [];
    for (const m of t.mods) { if (m.LevelValues && m.LevelValues.length) m.Value = m.LevelValues[0]; m.LevelValues = []; }
    return t;
  }
  t.levelCosts = extend(t.levelCosts.map((c) => Math.max(0, Math.round(+c || 0))), t.levels, Math.max(0, Math.round(+t.cost || 0)), 0);
  t.cost = t.levelCosts[0];
  for (const m of t.mods) {
    // A new leveled modifier: each level adds the level-1 value (0.05, 0.10 ...) until set otherwise.
    const vs = (m.LevelValues || []).map((v) => +v || 0);
    const kind = modType(m).kind;
    m.LevelValues = kind === "bool" ? Array(t.levels).fill(+m.Value ? 1 : 0)
      : vs.length >= 2 || vs.length >= t.levels ? extend(vs, t.levels, +m.Value || 0, 4) : extend([+m.Value || 0, round(2 * (+m.Value || 0), 4)], t.levels, 0, 4);
    m.Value = m.LevelValues[0];
  }
  return t;
}
function setLevels(t, n) { t.levels = n; return fixLevels(t); }
// Straight line from the first entry to the last (e.g. +0.05 at level 1 to +0.5 at level 6: steps of 0.09).
function evenSteps(arr, decimals = 4) {
  const n = arr.length; if (n < 3) return arr.slice();
  const a = +arr[0] || 0, b = +arr[n - 1] || 0;
  return arr.map((_, i) => round(a + (b - a) * i / (n - 1), decimals));
}
// Level costs from the first, each `factor` times the last (rounded to 5).
function growCosts(first, factor, n) { const out = []; let c = +first || 0; for (let i = 0; i < n; i++) { out.push(Math.max(0, Math.round(c / 5) * 5)); c *= +factor || 1; } return out; }
const levelCost = (t, level) => (t.levels > 1 ? t.levelCosts[level - 1] : undefined) ?? t.cost;
const totalCost = (t) => t.levels > 1 ? t.levelCosts.reduce((a, c) => a + (+c || 0), 0) : +t.cost || 0;

// A TechId from a name: letters, digits and _ only.
const idFrom = (s) => String(s || "").normalize("NFKD").replace(/[^\w]+/g, "_").replace(/^_+|_+$/g, "") || "Tech";
function uniqueId(P, base, exceptKey) {
  const taken = new Set(P.techs.filter((t) => t.key !== exceptKey).map((t) => t.techId.toLowerCase()));
  let id = base, i = 2;
  while (taken.has(id.toLowerCase())) id = base + "_" + i++;
  return id;
}

function ensureBranch(P, sector, name) {
  if (!name) return null;
  let b = P.branches.find((b) => b.sector === sector && b.id.toLowerCase() === name.toLowerCase());
  if (!b) { b = { id: name, sector }; P.branches.push(b); }
  return b;
}

// ---- Sectors ----
// The game compares sector names ignoring case, and reads "None" (or no name) as Economic.
const sameSector = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase();
// Why `name` can't be a sector name (or "" if it can); `except`: the sector being renamed.
function sectorNameProblem(P, name, except) {
  const n = String(name || "").trim();
  if (!n) return "Give the sector a name.";
  if (/^none$/i.test(n)) return "\"None\" means no sector in game.";
  if (P.sectors.some((s) => s !== except && sameSector(s, n))) return `There's already a sector called ${n}.`;
  return "";
}
function addSector(P, name) { P.sectors.push(String(name).trim()); return P.sectors[P.sectors.length - 1]; }
function renameSector(P, from, to) {
  const i = P.sectors.indexOf(from);
  if (i < 0) return;
  P.sectors[i] = to = String(to).trim();
  for (const t of P.techs) if (t.sector === from) t.sector = to;
  for (const b of P.branches) if (b.sector === from) b.sector = to;
}
function moveSector(P, name, by) {
  const i = P.sectors.indexOf(name), j = i + by;
  if (i < 0 || j < 0 || j >= P.sectors.length) return;
  [P.sectors[i], P.sectors[j]] = [P.sectors[j], P.sectors[i]];
}
// Removes the sector and its branches; its techs must be gone already (the app deletes them, keeping chains).
function removeSector(P, name) {
  P.sectors = P.sectors.filter((s) => s !== name);
  P.branches = P.branches.filter((b) => b.sector !== name);
}

// Fill in anything an older or hand-made file lacks.
function normalize(P) {
  const d = newProject();
  for (const k of Object.keys(d)) if (P[k] === undefined) P[k] = d[k];
  P.techs = (P.techs || []).map((t) => fixLevels(Object.assign(newTech(), t, { prereqs: [...(t.prereqs || [])], orGroup: Object.assign({}, t.orGroup), mutex: [...(t.mutex || [])], preLevel: Object.assign({}, t.preLevel), buildings: [...new Set(t.buildings || [])], unlocksBuildings: !!t.unlocksBuildings, levelCosts: [...(t.levelCosts || [])], mods: (t.mods || []).map(loadMod) })));
  // Sectors: the list (one spelling per name), then any a tech or branch names; at least one.
  const list = [];
  const canon = (s) => {
    s = String(s ?? "").trim();
    if (!s || /^none$/i.test(s)) return null;
    return list.find((x) => sameSector(x, s)) || (list.push(s), s);
  };
  (Array.isArray(P.sectors) && P.sectors.length ? P.sectors : DEFAULT_SECTORS).forEach(canon);
  for (const t of P.techs) t.sector = canon(t.sector) || canon("Economic");
  P.branches = (P.branches || []).map((b) => Object.assign({}, b, { sector: canon(b.sector) || list[0] }));
  P.sectors = list;
  const keys = new Set(P.techs.map((t) => t.key));
  for (const t of P.techs) t.prereqs = t.prereqs.filter((k) => keys.has(k) && k !== t.key);
  // v0.7 files: one-of prerequisites (anyPre) are group 1; an exclusive group becomes links between its techs.
  for (const t of P.techs) if (Array.isArray(t.anyPre)) { for (const k of t.anyPre) if (!t.orGroup[k]) t.orGroup[k] = 1; delete t.anyPre; }
  for (const t of P.techs) if (t.exclusive) {
    for (const o of P.techs) if (o !== t && o.exclusive && o.exclusive.trim().toLowerCase() === t.exclusive.trim().toLowerCase()) t.mutex.push(o.key);
  }
  for (const t of P.techs) delete t.exclusive;
  for (const t of P.techs) { t.mutex = t.mutex.filter((k, i, a) => keys.has(k) && k !== t.key && a.indexOf(k) === i); tidyGroups(t); }
  for (const t of P.techs) for (const k of t.mutex) { const o = P.techs.find((x) => x.key === k); if (!o.mutex.includes(t.key)) o.mutex.push(t.key); }
  for (const t of P.techs) if (t.branch) ensureBranch(P, t.sector, t.branch);
  return P;
}

function serialize(P) { return JSON.stringify(P, null, 1); }
function parse(text) {
  const P = JSON.parse(text);
  if (P.format !== "de-research") throw new Error("Not a Research Designer file.");
  return normalize(P);
}

// ---- Graph helpers ----
const byKey = (P) => new Map(P.techs.map((t) => [t.key, t]));
// ---- Prerequisite groups and mutual exclusion (as in Volksgeist Lab's focus trees) ----
// Drops group entries for keys no longer prerequisites, and groups left with one tech (that one is just required).
function tidyGroups(t) {
  t.orGroup = t.orGroup || {}; t.preLevel = t.preLevel || {};
  for (const k of Object.keys(t.preLevel)) if (!t.prereqs.includes(k) || !(+t.preLevel[k] > 1)) delete t.preLevel[k];
  for (const k of Object.keys(t.orGroup)) if (!t.prereqs.includes(k) || !(+t.orGroup[k] > 0)) delete t.orGroup[k];
  const size = {};
  for (const k of Object.keys(t.orGroup)) size[t.orGroup[k]] = (size[t.orGroup[k]] || 0) + 1;
  for (const k of Object.keys(t.orGroup)) if (size[t.orGroup[k]] < 2) delete t.orGroup[k];
  return t;
}
// The groups in order: [{any: false, keys: [k]}] for each required prerequisite, [{any: true, id, keys}] for each one-of group.
function prereqGroups(t) {
  tidyGroups(t);
  const out = [], byId = new Map();
  for (const k of t.prereqs) {
    const g = t.orGroup[k];
    if (!g) { out.push({ any: false, keys: [k] }); continue; }
    if (!byId.has(g)) { const x = { any: true, id: g, keys: [] }; byId.set(g, x); out.push(x); }
    byId.get(g).keys.push(k);
  }
  return out;
}
// As the game has them: every one of `all`, and at least one of each of `groups`.
function prereqSplit(t) {
  const gs = prereqGroups(t);
  return { all: gs.filter((g) => !g.any).map((g) => g.keys[0]), groups: gs.filter((g) => g.any).map((g) => g.keys) };
}
// Add newKey as an alternative to the group `inGroupKey` is in ("Any one of"). A required one becomes a new group.
function addAlternative(t, inGroupKey, newKey) {
  if (!t.prereqs.includes(inGroupKey) || newKey === t.key) return;
  if (!t.prereqs.includes(newKey)) t.prereqs.push(newKey);
  let g = t.orGroup[inGroupKey];
  if (!g) { g = Math.max(0, ...Object.values(t.orGroup)) + 1; t.orGroup[inGroupKey] = g; }
  t.orGroup[newKey] = g;
}
// Take a prerequisite out of its one-of group: it's required on its own again.
function makeRequired(t, key) { delete t.orGroup[key]; tidyGroups(t); }
// The level of prerequisite `key` that t needs (1 unless set; never more than the prerequisite has).
function prereqLevel(P, t, key) {
  const p = P.techs.find((x) => x.key === key);
  return Math.max(1, Math.min(+(t.preLevel || {})[key] || 1, p ? p.levels : 1));
}
function setPrereqLevel(t, key, level) {
  t.preLevel = t.preLevel || {};
  if (+level > 1 && t.prereqs.includes(key)) t.preLevel[key] = Math.round(+level); else delete t.preLevel[key];
}
const inOrGroup = (t, key) => !!(t.orGroup && t.orGroup[key] && prereqGroups(t).some((g) => g.any && g.keys.includes(key)));
// Mutual exclusion, both ways.
function setMutex(P, a, b, on) {
  const ta = P.techs.find((t) => t.key === a), tb = P.techs.find((t) => t.key === b);
  if (!ta || !tb || a === b) return;
  ta.mutex = ta.mutex.filter((k) => k !== b); tb.mutex = tb.mutex.filter((k) => k !== a);
  if (on) { ta.mutex.push(b); tb.mutex.push(a); }
}
// Every pair of these techs mutually exclusive.
function makeExclusive(P, keys) { for (const a of keys) for (const b of keys) if (a < b) setMutex(P, a, b, true); }
function dependents(P, key) { return P.techs.filter((t) => t.prereqs.includes(key)); }
// Would key gain `pre` as a prerequisite make a loop (pre already depends on key)?
function wouldCycle(P, key, pre) {
  if (key === pre) return true;
  const m = byKey(P), seen = new Set(), stack = [pre];
  while (stack.length) {
    const k = stack.pop();
    if (k === key) return true;
    if (seen.has(k)) continue; seen.add(k);
    const t = m.get(k); if (t) stack.push(...t.prereqs);
  }
  return false;
}
// Longest path from a root, within the given techs.
function depths(techs) {
  const m = new Map(techs.map((t) => [t.key, t])), memo = new Map();
  const d = (t, guard) => {
    if (memo.has(t.key)) return memo.get(t.key);
    if (guard.has(t.key)) return 0;
    guard.add(t.key);
    let v = 0;
    for (const p of t.prereqs) { const pt = m.get(p); if (pt) v = Math.max(v, d(pt, guard) + 1); }
    guard.delete(t.key); memo.set(t.key, v); return v;
  };
  for (const t of techs) d(t, new Set());
  return memo;
}

// Kinds and tiers for techs that came from the game (which has neither): roots are sector entries, a tech that
// two or more follow is a step, siblings of a step are specialisations, and what joins them is the branch end.
function inferKinds(P) {
  const dep = new Map(P.techs.map((t) => [t.key, 0]));
  for (const t of P.techs) for (const p of t.prereqs) dep.set(p, (dep.get(p) || 0) + 1);
  const dp = depths(P.techs);
  for (const t of P.techs) {
    const n = dep.get(t.key) || 0;
    const parentFans = t.prereqs.length === 1 && (dep.get(t.prereqs[0]) || 0) >= 2;
    t.kind = !t.prereqs.length ? "entry" : t.prereqs.length >= 2 && !n ? "end" : parentFans ? "spec" : n >= 2 ? "step" : "general";
    t.tier = t.kind === "entry" ? 0 : dp.get(t.key) || 0;
  }
}

// ---- Game assets ----
function fromGame(res) {
  const P = newProject();
  P.treeFile = res.treeFile; P.treeId = res.treeId || "Default";
  // The tree's sector tabs; a tree from before they were listed: the designer's own list, or the default three.
  const D0 = res.designer && res.designer.format === "de-research" ? res.designer : null;
  P.sectors = (res.sectors && res.sectors.length ? res.sectors : D0 && D0.sectors && D0.sectors.length ? D0.sectors : DEFAULT_SECTORS).slice();
  const dirs = res.techs.map((t) => t.file.split("/").slice(0, -1).join("/"));
  if (dirs.length) P.techDir = dirs.sort((a, b) => dirs.filter((x) => x === b).length - dirs.filter((x) => x === a).length)[0];
  const keyOfFile = new Map();
  for (const { file, data } of res.techs) {
    const t = newTech({
      // DE::Tech, or a file from before (TechId, DisplayName, GrantedModifiers, TreeLayoutPosition).
      techId: data.Id || data.TechId || file.split("/").pop().replace(/\.hbdata$/, ""), name: data.Name ?? data.DisplayName ?? "", desc: data.Description || "",
      icon: data.Icon || "", sector: typeof data.Sector === "string" && data.Sector ? data.Sector : DEFAULT_SECTORS[data.Sector] || "Economic",
      branch: data.Branch || "", cost: data.Cost ?? 50, file, levels: data.MaxLevel || 1, levelCosts: [...(data.LevelCosts || [])],
      x: data.TreeX ?? (data.TreeLayoutPosition || {}).X ?? 0, y: data.TreeY ?? (data.TreeLayoutPosition || {}).Y ?? 0,
      mods: (data.Modifiers || data.GrantedModifiers || []).map(loadMod),
      buildings: [...(data.UnlocksBuildings || [])], unlocksBuildings: !!(data.UnlocksBuildings || []).length,
    });
    t._pre = data.Prerequisites || []; t._any = data.AnyOfPrerequisites || []; t._anyG = data.AnyOfPrerequisiteGroups || [];
    t._preL = data.PrerequisiteLevels || []; t._anyL = data.AnyOfPrerequisiteLevels || []; t._mx = data.MutuallyExclusive || [];
    keyOfFile.set(file.toLowerCase(), t.key);
    P.techs.push(t);
  }
  for (const t of P.techs) {
    const keys = (fs) => fs.map((f) => keyOfFile.get(String(f).toLowerCase())).filter(Boolean);
    t.prereqs = [...new Set(keys(t._pre))];
    t._pre.forEach((f, i) => { const k = keyOfFile.get(String(f).toLowerCase()); if (k && +t._preL[i] > 1) t.preLevel[k] = +t._preL[i]; });
    t._any.forEach((f, i) => { const k = keyOfFile.get(String(f).toLowerCase()); if (!k) return; if (!t.prereqs.includes(k)) t.prereqs.push(k); t.orGroup[k] = (+t._anyG[i] || 0) + 1; if (+t._anyL[i] > 1) t.preLevel[k] = +t._anyL[i]; });
    t.mutex = keys(t._mx);
    delete t._pre; delete t._any; delete t._anyG; delete t._mx; delete t._preL; delete t._anyL;
  }
  normalize(P);
  inferKinds(P);
  // The designer's own data from the last export: kinds, tiers, branch order, uploaded icons, settings.
  const D = res.designer;
  if (D && D.format === "de-research") {
    const old = new Map((D.techs || []).map((t) => [String(t.file || "").toLowerCase(), t]));
    for (const t of P.techs) { const o = old.get(t.file.toLowerCase()); if (o) { t.kind = o.kind || t.kind; t.tier = o.tier ?? t.tier; } }
    P.icons = D.icons || {}; P.direction = D.direction || P.direction; P.grid = D.grid || P.grid;
    const order = (D.branches || []).map((b) => b.sector + "/" + b.id.toLowerCase());
    P.branches.sort((a, b) => ((order.indexOf(a.sector + "/" + a.id.toLowerCase()) + 1) || 1e9) - ((order.indexOf(b.sector + "/" + b.id.toLowerCase()) + 1) || 1e9));
  }
  return P;
}

const UPLOAD = "upload:";
// The game's Icon value for a tech: uploaded icons are exported to data/Research/Icons.
function gameIcon(icon) {
  if (!icon) return "";
  if (icon.startsWith(UPLOAD)) return "data/Research/Icons/" + icon.slice(UPLOAD.length).replace(/\.png$/i, "").replace(/[^\w\-]+/g, "_") + ".png";
  return icon;
}
function toGame(P) {
  return P.techs.map((t) => ({
    key: t.key, file: t.file || "", prereqKeys: prereqSplit(t).all, anyPrereqKeys: prereqSplit(t).groups.flat(),
    anyPrereqGroups: prereqSplit(t).groups.flatMap((g, i) => g.map(() => i)), mutexKeys: t.mutex,
    prereqLevels: prereqSplit(t).all.map((k) => prereqLevel(P, t, k)), anyPrereqLevels: prereqSplit(t).groups.flat().map((k) => prereqLevel(P, t, k)),
    data: {
      Id: t.techId, Name: t.name, Description: t.desc, Icon: gameIcon(t.icon), Sector: t.sector, Branch: t.branch,
      Cost: Math.round(+levelCost(t, 1) || 0), Prerequisites: [],
      // Modifiers v2: a tech is a Technology source, whatever an older file said.
      Modifiers: t.mods.map((m) => ({ Target: modType(m).target, TargetResource: needsResource(m) ? m.TargetResource : "", Channel: TECH_CHANNEL,
        Value: t.levels > 1 ? +m.LevelValues[0] || 0 : +m.Value || 0, SourceID: m.SourceID || "", Duration: Math.round(+m.Duration || 0), Type: m.Type,
        TargetBuilding: buildingScoped(m) ? m.TargetBuilding || "" : "",
        ...(t.levels > 1 ? { LevelValues: m.LevelValues.map((v) => +v || 0) } : {}) })),
      // Levels only when it has them: an ordinary tech's file stays as it was (the game defaults to 1 level).
      ...(t.levels > 1 ? { MaxLevel: t.levels, LevelCosts: t.levelCosts.map((c) => Math.round(+c || 0)) } : {}),
      // Buildings only when it unlocks some: other files stay as they were.
      ...(exportedBuildings(t).length ? { UnlocksBuildings: exportedBuildings(t) } : {}),
      TreeX: Math.round(t.x), TreeY: Math.round(t.y),
      // AnyOfPrerequisites(+Groups) and MutuallyExclusive are filled in from the keys on export, only when used.
    },
  }));
}
// The buildings a tech's file lists: none while "Unlocks buildings" is off.
const exportedBuildings = (t) => t.unlocksBuildings ? [...new Set(t.buildings || [])] : [];
// "Agrogrid" for a building path (buildings: the scan's list, if known).
function buildingName(pathOf, buildings) {
  const b = (buildings || []).find((x) => x.path.toLowerCase() === String(pathOf).toLowerCase());
  return b ? b.name : String(pathOf).split("/").pop().replace(/\.hbdata$/i, "").replace(/^DA_Building_/, "").replace(/_/g, " ");
}
function usedIcons(P) {
  const out = {};
  for (const t of P.techs) if (t.icon.startsWith(UPLOAD)) { const n = t.icon.slice(UPLOAD.length); if (P.icons[n]) out[n] = P.icons[n].replace(/^data:[^,]*,/, ""); }
  return out;
}

// ---- Validation: what would break or confuse the tree in game ----
function validate(P) {
  const out = [];
  const add = (level, msg, keys) => out.push({ level, msg, keys: keys || [] });
  const ids = new Map();
  for (const t of P.techs) {
    const label = t.name || t.techId || "(unnamed)";
    if (!t.techId) add("error", `"${label}" has no TechId.`, [t.key]);
    else if (!/^\w+$/.test(t.techId)) add("warn", `TechId "${t.techId}" has characters other than letters, digits and _.`, [t.key]);
    if (t.techId) { const k = t.techId.toLowerCase(); (ids.get(k) || ids.set(k, []).get(k)).push(t.key); }
    if (!t.name) add("warn", `${t.techId || "A tech"} has no display name.`, [t.key]);
    if (!t.branch) add("warn", `"${label}" has no branch: the research screen groups techs by branch.`, [t.key]);
    if (!(+t.cost >= 0)) add("error", `"${label}" has a negative cost.`, [t.key]);
    if (t.levels > 1) {
      if (t.levelCosts.some((c) => !(+c >= 0))) add("error", `"${label}" has a negative level cost.`, [t.key]);
      t.mods.forEach((md, i) => {
        const vs = md.LevelValues || [];
        const k = vs.findIndex((v, j) => j && Math.abs(+v) < Math.abs(+vs[j - 1]));
        if (k > 0 && modType(md).kind !== "bool") add("info", `"${label}": modifier ${i + 1} is smaller at level ${k + 1} than at level ${k} (values are each level's total, not what it adds).`, [t.key]);
      });
    }
    if (t.unlocksBuildings && !exportedBuildings(t).length) add("warn", `"${label}" is set to unlock buildings but lists none.`, [t.key]);
    const m = byKey(P);
    for (const p of t.prereqs) { const pt = m.get(p); if (pt && pt.sector !== t.sector) add("info", `"${label}" needs "${pt.name}" from the ${pt.sector} sector.`, [t.key, p]); }
    t.mods.forEach((md, i) => {
      if (!md.Type) add("warn", `"${label}": modifier ${i + 1} has no modifier type.`, [t.key]);
      else {
        if (!/^[a-z0-9_]*(\$Resource\$[a-z0-9_]*)?$/.test(md.Type)) add("warn", `"${label}": modifier key "${md.Type}" should be lowercase snake_case (letters, digits, _ and $Resource$).`, [t.key]);
        if (needsResource(md) && !md.TargetResource) add("warn", `"${label}": modifier ${i + 1} (${md.Type}) has no resource.`, [t.key]);
        if (!isLive(md)) add("info", `"${label}": ${modKey(md)} is carried by name; the game doesn't evaluate it yet.`, [t.key]);
      }
      if (!+md.Value) add("info", `"${label}": modifier ${i + 1} has a value of 0.`, [t.key]);
      if (md.Channel && md.Channel !== TECH_CHANNEL) add("info", `"${label}": modifier ${i + 1} was in the ${md.Channel} channel; techs grant into Technology, and export writes it there.`, [t.key]);
      if (+md.Duration > 0) add("info", `"${label}": modifier ${i + 1} expires after ${md.Duration} months, although the tech stays unlocked.`, [t.key]);
    });
  }
  // Mutual exclusion: a tech that requires two techs that exclude each other, or one it excludes, can never be unlocked.
  const km = byKey(P);
  for (const t of P.techs) {
    const label = t.name || t.techId || "(unnamed)", { all, groups } = prereqSplit(t);
    const req = all.map((k) => km.get(k)).filter(Boolean);
    for (let i = 0; i < req.length; i++) for (let j = i + 1; j < req.length; j++)
      if (req[i].mutex.includes(req[j].key)) add("error", `"${label}" requires both "${req[i].name}" and "${req[j].name}", which are mutually exclusive: it can never be unlocked. Make them "Any one of".`, [t.key, req[i].key, req[j].key]);
    for (const p of req) if (t.mutex.includes(p.key)) add("error", `"${label}" requires "${p.name}", which it's mutually exclusive with: it can never be unlocked.`, [t.key, p.key]);
    for (const k of Object.keys(t.preLevel || {})) {
      const p = km.get(k);
      if (p && +t.preLevel[k] > p.levels) add("warn", `"${label}" needs "${p.name}" at level ${t.preLevel[k]}, but it only has ${p.levels}: export uses level ${p.levels}.`, [t.key, k]);
    }
    for (const g of groups) {
      const opts = g.map((k) => km.get(k)).filter(Boolean);
      if (opts.length && opts.every((o) => t.mutex.includes(o.key) || req.some((r) => r.mutex.includes(o.key))))
        add("error", `"${label}": every option of its "Any one of" (${opts.map((o) => o.name).join(" or ")}) is ruled out by what it requires or excludes.`, [t.key, ...opts.map((o) => o.key)]);
    }
  }
  // A building several techs unlock: any one of them is enough in game.
  const unlockers = new Map();
  for (const t of P.techs) for (const b of exportedBuildings(t)) (unlockers.get(b.toLowerCase()) || unlockers.set(b.toLowerCase(), []).get(b.toLowerCase())).push(t);
  for (const [b, ts] of unlockers) if (ts.length > 1) add("info", `${buildingName(b)} is unlocked by any of ${ts.map((t) => `"${t.name}"`).join(", ")}.`, ts.map((t) => t.key));
  for (const [, keys] of ids) if (keys.length > 1) add("error", `TechId "${byKey(P).get(keys[0]).techId}" is used ${keys.length} times (ids ignore case in game).`, keys);
  // Loops: a tech that (indirectly) needs itself can never be unlocked.
  const m = byKey(P), state = new Map(), loops = new Set();
  const visit = (k, stack) => {
    if (state.get(k) === 2) return; if (state.get(k) === 1) { stack.slice(stack.indexOf(k)).forEach((x) => loops.add(x)); return; }
    state.set(k, 1); stack.push(k);
    for (const p of (m.get(k) || { prereqs: [] }).prereqs) visit(p, stack);
    stack.pop(); state.set(k, 2);
  };
  for (const t of P.techs) visit(t.key, []);
  if (loops.size) add("error", `Prerequisite loop: ${[...loops].map((k) => m.get(k).name).join(" → ")}.`, [...loops]);
  // Overlaps in the same sector.
  for (let i = 0; i < P.techs.length; i++) for (let j = i + 1; j < P.techs.length; j++) {
    const a = P.techs[i], b = P.techs[j];
    if (a.sector === b.sector && Math.abs(a.x - b.x) < NODE_W - 4 && Math.abs(a.y - b.y) < NODE_H - 4) add("warn", `"${a.name}" and "${b.name}" overlap.`, [a.key, b.key]);
  }
  return out;
}

// ---- Layout ----
// Lays out the techs of each branch as a layered graph (columns by depth for LR, rows for TB), branches stacked
// one after another, in branch order, starting at the origin.
function autoLayout(P, sector, onlyKeys) {
  const LR = P.direction !== "TB";
  // along: the direction prerequisites point (columns for LR); across: siblings side by side.
  const alongStep = LR ? NODE_W + 34 : NODE_H + 46, acrossStep = LR ? NODE_H + 22 : NODE_W + 26;
  const nodeAcross = LR ? NODE_H : NODE_W, laneGap = LR ? 90 : 120;
  const pick = (t) => t.sector === sector && (!onlyKeys || onlyKeys.has(t.key));
  const techs = P.techs.filter(pick);
  if (!techs.length) return;
  const branchOrder = P.branches.filter((b) => b.sector === sector).map((b) => b.id);
  const groups = new Map();
  for (const t of techs) { const b = t.branch || ""; (groups.get(b) || groups.set(b, []).get(b)).push(t); }
  const names = [...groups.keys()].sort((a, b) => ((branchOrder.indexOf(a) + 1) || 1e9) - ((branchOrder.indexOf(b) + 1) || 1e9));
  // Start where the techs being laid out are now, so laying out one branch doesn't throw it across the canvas.
  const x0 = Math.min(...techs.map((t) => t.x)), y0 = Math.min(...techs.map((t) => t.y));
  let laneStart = LR ? y0 : x0;
  for (const name of names) {
    const g = groups.get(name), d = depths(g), layers = [];
    for (const t of g) (layers[d.get(t.key)] ||= []).push(t);
    // Order each layer by its prerequisites' places (barycentre), keeping the old order when tied.
    const place = new Map();
    let span = 0;
    layers.forEach((layer, li) => {
      if (!layer) return;
      layer.sort((a, b) => {
        const bc = (t) => { const ps = t.prereqs.filter((p) => place.has(p)); return ps.length ? ps.reduce((s, p) => s + place.get(p), 0) / ps.length : (LR ? t.y : t.x) / 1000; };
        return bc(a) - bc(b);
      });
      layer.forEach((t, i) => place.set(t.key, i - (layer.length - 1) / 2));
      span = Math.max(span, layer.length);
    });
    layers.forEach((layer, li) => layer && layer.forEach((t) => {
      const along = li * alongStep, across = laneStart + (place.get(t.key) + (span - 1) / 2) * acrossStep;
      if (LR) { t.x = x0 + along; t.y = across; } else { t.y = y0 + along; t.x = across; }
    }));
    laneStart += (span - 1) * acrossStep + nodeAcross + laneGap;
  }
  snapAll(P, techs);
}
function snapAll(P, techs) { const g = P.grid || 10; for (const t of techs) { t.x = Math.round(t.x / g) * g; t.y = Math.round(t.y / g) * g; } }

// ---- Branch template: entry → general tiers → step → specialisations → end (the Economic sector chart) ----
function addBranchTemplate(P, o) {
  const LR = P.direction !== "TB";
  const colGap = NODE_W + 34, rowGap = NODE_H + 22;
  const sector = o.sector, branch = o.branch.trim();
  ensureBranch(P, sector, branch);
  // Below (LR) or right of (TB) what the sector already has.
  const inSector = P.techs.filter((t) => t.sector === sector);
  const specs = o.specs.filter((s) => s.trim());
  const span = Math.max(1, specs.length);
  const base = inSector.length ? (LR ? Math.max(...inSector.map((t) => t.y)) + NODE_H + 90 : Math.max(...inSector.map((t) => t.x)) + NODE_W + 120) : 0;
  const mid = base + ((span - 1) / 2) * (LR ? rowGap : colGap);
  const at = (layer, off) => LR ? { x: layer * colGap, y: mid + off * rowGap } : { x: mid + off * colGap, y: layer * (NODE_H + 46) };
  const stem = idFrom(branch);
  let cost = +o.baseCost || 50; const grow = +o.growth || 1.5;
  const made = [];
  const mk = (over, layer, off) => { const t = newTech(Object.assign({ sector, branch }, over, at(layer, off))); t.techId = uniqueId(P, t.techId); P.techs.push(t); made.push(t); return t; };
  let layer = 0;
  let prev = mk({ name: o.entryName || branch, techId: stem, kind: "entry", tier: 0, cost: 0 }, layer++, 0);
  for (let i = 1; i <= o.generalTiers; i++) {
    prev = mk({ name: o.tierNames[i - 1] || `${branch} ${i}`, techId: `${stem}_T${i}`, kind: "general", tier: i, cost: Math.round(cost), prereqs: [prev.key] }, layer++, 0);
    cost *= grow;
  }
  const tier = o.generalTiers + 1;
  if (o.step) { prev = mk({ name: o.stepName || `${branch} Doctrine`, techId: `${stem}_Step`, kind: "step", tier: tier - 1, cost: Math.round(cost), prereqs: [prev.key] }, layer++, 0); cost *= grow; }
  // A choice: the specialisations exclude each other, and the end needs any one of them.
  const choice = !!o.exclusiveSpecs && specs.length > 1;
  const specTechs = specs.map((s, i) => mk({ name: s, techId: `${stem}_${idFrom(s)}`, kind: "spec", tier, cost: Math.round(cost), prereqs: [prev.key] }, layer, i - (specs.length - 1) / 2));
  if (choice) makeExclusive(P, specTechs.map((t) => t.key));
  if (specTechs.length) { layer++; cost *= grow; }
  if (o.end) mk({ name: o.endName || `${branch} Mastery`, techId: `${stem}_End`, kind: "end", tier: tier + 1, cost: Math.round(cost), prereqs: specTechs.length ? specTechs.map((t) => t.key) : [prev.key], orGroup: choice ? Object.fromEntries(specTechs.map((t) => [t.key, 1])) : {} }, layer, 0);
  snapAll(P, made);
  return made;
}

window.Model = { MAX_LEVELS, fixLevels, setLevels, evenSteps, growCosts, levelCost, totalCost, DEFAULT_SECTORS, sameSector, sectorNameProblem, addSector, renameSector, moveSector, removeSector, KINDS, MOD_TARGETS, MOD_CHANNELS, RESOURCE_TARGETS, TECH_CHANNEL, MOD_TYPES, MOD_GROUPS, modType, modTypeByKey, modKey, modEffect, needsResource, isLive, BUILDING_CATEGORIES, buildingScoped, exportedBuildings, buildingName, buildingScopeLabel, setModType, loadMod, NODE_W, NODE_H, UPLOAD,
  newProject, newTech, newMod, idFrom, uniqueId, ensureBranch, normalize, serialize, parse, clone,
  byKey, tidyGroups, prereqGroups, prereqSplit, addAlternative, makeRequired, inOrGroup, prereqLevel, setPrereqLevel, setMutex, makeExclusive, dependents, wouldCycle, depths, inferKinds, fromGame, toGame, usedIcons, gameIcon, validate, autoLayout, snapAll, addBranchTemplate };
