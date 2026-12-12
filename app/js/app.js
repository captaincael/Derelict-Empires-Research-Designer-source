// Application controller: canvas, inspector, branches, problems, files, Hyperborea import/export.
"use strict";
const M = window.Model;
const NATIVE = window.native || null;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const W = M.NODE_W, H = M.NODE_H;

let P = M.newProject();
const UI = {
  sector: "Economic", sel: new Set(), selEdge: null, branch: "", view: { x: 80, y: 90, z: 1 },
  filePath: null, dirty: false, project: null, scan: null, images: new Map(), filter: "", probOpen: false,
  mutexMode: false, mutexFrom: null, // the Exclusive tool (M): click two techs
};
const undo = [], redo = [];

// ---------------------------------------------------------------- history & persistence
function snapshot() { return M.serialize(P); }
function pushUndo(before) { undo.push(before); if (undo.length > 200) undo.shift(); redo.length = 0; }
function change(fn, opts) {
  const before = snapshot();
  const r = fn();
  if (snapshot() !== before) { pushUndo(before); markDirty(); }
  renderAll(opts);
  return r;
}
function restore(text) {
  P = M.parse(text);
  const keys = new Set(P.techs.map((t) => t.key));
  UI.sel = new Set([...UI.sel].filter((k) => keys.has(k)));
  UI.selEdge = null;
  markDirty(); renderAll();
}
function doUndo() { if (!undo.length) return; redo.push(snapshot()); restore(undo.pop()); }
function doRedo() { if (!redo.length) return; undo.push(snapshot()); restore(redo.pop()); }
function markDirty(d = true) { UI.dirty = d; NATIVE && NATIVE.setDirty(d); renderTitle(); queueAutosave(); }
let autosaveT = 0;
function queueAutosave() {
  clearTimeout(autosaveT);
  autosaveT = setTimeout(() => { try { localStorage.setItem("session", JSON.stringify({ P: snapshot(), filePath: UI.filePath, dirty: UI.dirty, sector: UI.sector, view: UI.view })); } catch (e) { /* full */ } }, 400);
}
function renderTitle() {
  const name = UI.filePath ? UI.filePath.split(/[\\/]/).pop() : "Untitled.detree";
  $("#docname").textContent = (UI.dirty ? "● " : "") + name;
  NATIVE && NATIVE.setTitle(`${name}${UI.dirty ? " *" : ""} - Derelict Empires Research Designer`);
}

// ---------------------------------------------------------------- helpers
const inSector = () => P.techs.filter((t) => t.sector === UI.sector);
const tech = (k) => P.techs.find((t) => t.key === k);
const kindColor = (t) => (M.KINDS[t.kind] || M.KINDS.general).color;
function subtitle(t) {
  const lv = t.levels > 1 ? ` · ${t.levels} levels` : "";
  return baseSubtitle(t) + lv;
}
function baseSubtitle(t) {
  const own = M.exportedBuildings(t);
  if (own.length) return "builds " + own.map((b) => M.buildingName(b, UI.scan && UI.scan.buildings)).join(", ");
  const needs = UI.scan && UI.scan.buildingNeeds[(t.techId || "").toLowerCase()];
  if (needs && needs.length) return "unlocks " + needs.join(", ");
  switch (t.kind) {
    case "entry": return "sector entry";
    case "step": return `step · unlocks tier ${t.tier + 1}`;
    case "spec": return `tier ${t.tier} · specialisation`;
    case "end": return `tier ${t.tier} · branch end`;
    default: return `tier ${t.tier} · general`;
  }
}
function matches(t) {
  const f = UI.filter.trim().toLowerCase();
  return !f || [t.name, t.techId, t.branch, t.desc].some((s) => String(s || "").toLowerCase().includes(f));
}
function snap(v) { const g = P.grid || 10; return Math.round(v / g) * g; }
function toast(msg, bad) {
  const el = $("#toast"); el.textContent = msg; el.className = bad ? "bad" : ""; clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.add("hidden"), 3200);
}
function imageFor(icon) {
  if (!icon) return null;
  if (icon.startsWith(M.UPLOAD)) return P.icons[icon.slice(M.UPLOAD.length)] || null;
  if (UI.images.has(icon)) return UI.images.get(icon);
  if (NATIVE && UI.project) {
    UI.images.set(icon, null);
    NATIVE.hbImage(UI.project, icon).then((d) => { if (typeof d === "string") { UI.images.set(icon, d); renderCanvas(); renderInspector(); } });
  }
  return null;
}

// ---------------------------------------------------------------- rendering
function renderAll(opts) {
  if (!P.sectors.includes(UI.sector)) UI.sector = P.sectors[0];
  renderSectors(); renderBranches(); renderCanvas(); if (!(opts && opts.keepInspector)) renderInspector(); renderProblems(); renderTitle();
  $$("[data-act=undo]").forEach((b) => (b.disabled = !undo.length));
  $$("[data-act=redo]").forEach((b) => (b.disabled = !redo.length));
}
function renderSectors() {
  $("#sectors").innerHTML = P.sectors.map((s, i) => `<button data-sector="${esc(s)}" class="${s === UI.sector ? "on" : ""}" title="${esc(s)} sector${i < 9 ? ` (${i + 1})` : ""}\nDouble-click to rename, right-click for more">${esc(s)}<span class="n">${P.techs.filter((t) => t.sector === s).length}</span></button>`).join("") +
    `<button data-act="addSector" class="add" title="Add a sector">+</button>`;
  $$("#dir button").forEach((b) => b.classList.toggle("on", b.dataset.dir === P.direction));
}
function renderBranches() {
  const list = P.branches.filter((b) => b.sector === UI.sector);
  const loose = inSector().filter((t) => !t.branch).length;
  let h = list.map((b) => {
    const n = inSector().filter((t) => t.branch.toLowerCase() === b.id.toLowerCase()).length;
    return `<div class="branch ${UI.branch === b.id ? "on" : ""}" data-branch="${esc(b.id)}"><span class="nm">${esc(b.id)}</span><span class="ct">${n}</span>` +
      `<button class="bt" data-bact="up" title="Move up">▲</button><button class="bt" data-bact="down" title="Move down">▼</button>` +
      `<button class="bt" data-bact="rename" title="Rename">✎</button><button class="bt" data-bact="delete" title="Delete">✕</button></div>`;
  }).join("");
  if (loose) h += `<div class="branch" data-branch=""><span class="nm" style="font-style:italic">(no branch)</span><span class="ct">${loose}</span></div>`;
  if (!h) h = `<div class="hint">No branches in the ${UI.sector} sector.</div>`;
  $("#branches").innerHTML = h;
  $("#legend").innerHTML = Object.values(M.KINDS).map((k) => `<div><i style="background:${k.color}"></i>${k.label}</div>`).join("");
}
function applyView() {
  $("#world").style.transform = `translate(${UI.view.x}px,${UI.view.y}px) scale(${UI.view.z})`;
  $("#zoom").textContent = Math.round(UI.view.z * 100) + "%";
}
function ports(p, t) {
  if (P.direction === "TB") return [p.x + W / 2, p.y + H, t.x + W / 2, t.y];
  return [p.x + W, p.y + H / 2, t.x, t.y + H / 2];
}
function curve(x1, y1, x2, y2) {
  if (P.direction === "TB") { const d = Math.max(30, Math.abs(y2 - y1) / 2); return `M${x1},${y1} C${x1},${y1 + d} ${x2},${y2 - d} ${x2},${y2}`; }
  const d = Math.max(30, Math.abs(x2 - x1) / 2); return `M${x1},${y1} C${x1 + d},${y1} ${x2 - d},${y2} ${x2},${y2}`;
}
function renderCanvas() {
  const techs = inSector();
  $("#canvasWrap").classList.toggle("LR", P.direction !== "TB");
  $("#canvasWrap").classList.toggle("TB", P.direction === "TB");
  $("#empty").classList.toggle("hidden", techs.length > 0);
  const errKeys = new Set(M.validate(P).filter((p) => p.level === "error").flatMap((p) => p.keys));
  const byKey = M.byKey(P);
  $("#nodes").innerHTML = techs.map((t) => {
    const img = imageFor(t.icon);
    const ext = t.prereqs.map((k) => byKey.get(k)).filter((p) => p && p.sector !== t.sector);
    return `<div class="node ${UI.sel.has(t.key) ? "sel" : ""} ${UI.mutexFrom === t.key ? "mfrom" : ""} ${matches(t) ? "" : "dim"} ${errKeys.has(t.key) ? "bad" : ""}" data-key="${t.key}" ` +
      `style="left:${t.x}px;top:${t.y}px;--k:${kindColor(t)}" title="${esc(t.techId)}${t.desc ? "\n" + esc(t.desc) : ""}">` +
      (t.icon ? `<div class="ic" style="background-image:url('${img || ""}')"></div>` : "") +
      `<div class="tx"><div class="t">${esc(t.name || t.techId || "(unnamed)")}</div><div class="s">${esc(subtitle(t))}</div></div>` +
      `<div class="cost" title="${t.levels > 1 ? esc("RP for all levels: " + t.levelCosts.join(" + ")) : "RP"}">${t.levels > 1 ? `${M.totalCost(t)}<small> ×${t.levels}</small>` : esc(t.cost)}</div><div class="port" title="Drag onto another tech: it then requires this one"></div>` +
      (xmut(t).length ? `<div class="xg" title="${esc("Mutually exclusive with (other sectors): " + xmut(t).map((x) => x.sector + ": " + x.name).join(", "))}">✕ ${xmut(t).length} elsewhere</div>` : "") +
      (ext.length ? `<div class="ext" title="${esc(ext.map((p) => p.sector + ": " + p.name).join("\n"))}">needs ${ext.length} from ${esc([...new Set(ext.map((p) => p.sector))].join("/"))}</div>` : "") +
      `</div>`;
  }).join("");
  renderEdges(); renderLanes(); applyView();
}
// A tech's mutually exclusive techs in other sectors (the canvas can't draw those lines).
const xmut = (t) => t.mutex.map(tech).filter((x) => x && x.sector !== t.sector);
function renderEdges() {
  const techs = inSector(), byKey = M.byKey(P);
  let h = "";
  for (const t of techs) for (const k of t.prereqs) {
    const p = byKey.get(k);
    if (!p || p.sector !== t.sector) continue;
    const [x1, y1, x2, y2] = ports(p, t), d = curve(x1, y1, x2, y2), id = `${k}>${t.key}`;
    const cls = (UI.selEdge === id ? " sel" : "") + (UI.sel.has(k) || UI.sel.has(t.key) ? " hl" : "") + (p.branch !== t.branch ? " cross" : "") + (M.inOrGroup(t, k) ? " any" : "");
    h += `<path class="hit" data-edge="${id}" d="${d}"/><path class="e${cls}" data-edge="${id}" d="${d}" marker-end="url(#arrow)"/>`;
    const lv = M.prereqLevel(P, t, k); // a level above 1 is labelled at the arrow
    if (lv > 1) h += P.direction === "TB" ? `<text class="lvt" x="${x2 + 6}" y="${y2 - 8}">Lv ${lv}</text>` : `<text class="lvt" x="${x2 - 8}" y="${y2 - 6}" text-anchor="end">Lv ${lv}</text>`;
  }
  // Mutually exclusive: a red line between the two, ✕ in the middle (as in Volksgeist Lab's focus trees).
  for (const t of techs) for (const k of t.mutex) {
    const o = byKey.get(k);
    if (!o || o.sector !== t.sector || k < t.key) continue;
    const ax = t.x + W / 2, ay = t.y + H / 2, bx = o.x + W / 2, by = o.y + H / 2, dx = bx - ax, dy = by - ay;
    const s = Math.min(dx ? (W / 2 + 6) / Math.abs(dx) : 1, dy ? (H / 2 + 6) / Math.abs(dy) : 1, 0.49);
    const d = `M${ax + dx * s},${ay + dy * s} L${bx - dx * s},${by - dy * s}`, id = `x:${t.key}|${k}`;
    const cls = (UI.selEdge === id ? " sel" : "") + (UI.sel.has(k) || UI.sel.has(t.key) ? " hl" : "");
    h += `<path class="hit" data-edge="${id}" d="${d}"/><path class="mx${cls}" data-edge="${id}" d="${d}"/><text class="mxt" x="${(ax + bx) / 2}" y="${(ay + by) / 2 + 5}">✕</text>`;
  }
  $("#edgeG").innerHTML = h;
}
function renderLanes() {
  let h = "";
  const groups = new Map();
  for (const t of inSector()) if (t.branch) (groups.get(t.branch.toLowerCase()) || groups.set(t.branch.toLowerCase(), { name: t.branch, ts: [] }).get(t.branch.toLowerCase())).ts.push(t);
  for (const { name, ts } of groups.values()) {
    const x0 = Math.min(...ts.map((t) => t.x)) - 18, y0 = Math.min(...ts.map((t) => t.y)) - 34;
    const x1 = Math.max(...ts.map((t) => t.x)) + W + 18, y1 = Math.max(...ts.map((t) => t.y)) + H + 22;
    h += `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="10"/><text x="${x0 + 10}" y="${y0 + 19}">${esc(name.toUpperCase())}</text>`;
  }
  $("#lanes").innerHTML = h;
}
function renderProblems() {
  const probs = M.validate(P);
  const e = probs.filter((p) => p.level === "error").length, w = probs.filter((p) => p.level === "warn").length, i = probs.length - e - w;
  $("#probBar").innerHTML = probs.length
    ? `<span class="e">${e} error${e === 1 ? "" : "s"}</span><span class="w">${w} warning${w === 1 ? "" : "s"}</span><span>${i} note${i === 1 ? "" : "s"}</span><span style="flex:1"></span><span>${UI.probOpen ? "▾ hide" : "▴ show"}</span>`
    : `<span class="ok">✓ No problems</span><span style="flex:1"></span><span>${P.techs.length} techs</span>`;
  $("#probList").classList.toggle("hidden", !UI.probOpen || !probs.length);
  $("#probList").innerHTML = probs.map((p, i) => `<div class="${p.level}" data-prob="${i}">${esc(p.msg)}</div>`).join("");
  renderProblems.list = probs;
}

// ---------------------------------------------------------------- inspector
function field(label, k, value, attrs = "") { return `<label><span>${label}</span><input data-f="${k}" value="${esc(value)}" ${attrs}></label>`; }
function selectHtml(k, value, options, attrs = "") {
  return `<select data-f="${k}" ${attrs}>${options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(l)}</option>`; }).join("")}</select>`;
}
// Modifiers v2: pick any type — the catalogue (grouped; ● = evaluated by the game today) or a custom key — and see the
// key it resolves to and its effect.
function modTypeSelect(m) {
  const t = M.modType(m);
  return `<select data-f="TypePick" data-m>` + (m.Type ? "" : `<option value="" selected>(pick a modifier type)</option>`) +
    M.MOD_GROUPS.map((g) => `<optgroup label="${g}">` + M.MOD_TYPES.filter((x) => x.group === g).map((x) =>
      `<option value="${esc(x.key)}" ${x.key === m.Type ? "selected" : ""}>${x.live ? "● " : ""}${esc(x.label)} — ${esc(x.key)}</option>`).join("") + `</optgroup>`).join("") +
    `<optgroup label="Other"><option value="__custom" ${m.Type && t.custom ? "selected" : ""}>Custom key…</option></optgroup></select>`;
}
// "Unlocks buildings": researching the tech lets the faction build these. A building any tech lists is locked in game
// until one of them is researched. Also lists the building-tree nodes that name the TechId (RequiredTechIds).
function buildingsHtml(t, needs) {
  const bs = UI.scan ? UI.scan.buildings || [] : [];
  const listed = new Set(t.buildings.map((b) => b.toLowerCase()));
  const others = (b) => P.techs.filter((x) => x !== t && M.exportedBuildings(x).some((y) => y.toLowerCase() === b.toLowerCase()));
  const chipFor = (b) => { const o = others(b);
    return `<span class="chip" style="--k:#c9a24a" title="${esc(b)}"><b>${esc(M.buildingName(b, bs))}</b>${o.length ? ` <small>(also ${o.map((x) => esc(x.name)).join(", ")})</small>` : ""}<button data-rmbuilding="${esc(b)}" title="Remove">✕</button></span>`; };
  const options = M.BUILDING_CATEGORIES.map(([k, l]) => { const xs = bs.filter((b) => b.category === k && !listed.has(b.path.toLowerCase()));
    return xs.length ? `<optgroup label="${esc(l)}">${xs.map((b) => `<option value="${esc(b.path)}">${esc(b.name)}</option>`).join("")}</optgroup>` : ""; }).join("");
  return `<h3>Buildings</h3>` +
    `<label class="check"><input type="checkbox" id="unlocksBuildings" ${t.unlocksBuildings ? "checked" : ""}> Unlocks buildings</label>` +
    (t.unlocksBuildings
      ? `<div class="chips">${t.buildings.map(chipFor).join("") || '<span class="note">None yet: pick the buildings it lets the faction build.</span>'}</div>` +
        (bs.length ? `<select id="addBuilding"><option value="">+ Add a building…</option>${options}</select>` : `<p class="note">Pick a project (the scan lists its buildings) to add some.</p>`) +
        `<p class="note">These can't be built (or upgraded to) until a tech that unlocks them is researched; level 1 is enough.</p>`
      : (t.buildings.length ? `<p class="note">Off: ${t.buildings.map((b) => esc(M.buildingName(b, bs))).join(", ")} kept, but not exported.</p>` : "")) +
    (needs.length ? `<p class="note">Building-tree nodes that require its TechId: ${needs.map(esc).join(", ")} (RequiredTechIds).</p>` : "");
}
// Which buildings a building-scoped modifier (output, input demand, credit upkeep) applies to: all, a category or one.
function buildingSelect(m) {
  const bs = UI.scan ? UI.scan.buildings || [] : [], tb = m.TargetBuilding || "";
  const opt = (v, l) => `<option value="${esc(v)}" ${v === tb ? "selected" : ""}>${esc(l)}</option>`;
  const known = !tb || M.BUILDING_CATEGORIES.some(([k]) => k === tb) || bs.some((b) => b.path === tb);
  return `<select data-f="TargetBuilding" data-m>` + opt("", "All buildings") +
    `<optgroup label="Building category">${M.BUILDING_CATEGORIES.map(([k, l]) => opt(k, l)).join("")}</optgroup>` +
    M.BUILDING_CATEGORIES.map(([k, l]) => { const xs = bs.filter((b) => b.category === k);
      return xs.length ? `<optgroup label="${esc(l)} building">${xs.map((b) => opt(b.path, b.name)).join("")}</optgroup>` : ""; }).join("") +
    (known ? "" : opt(tb, tb)) + `</select>`;
}
function modHeader(m, res, t) {
  const r = res.find((x) => x.path === m.TargetResource);
  const key = M.modKey(m, r && r.name);
  const lv = t && t.levels > 1, eff = M.modEffect(m, lv ? m.LevelValues[0] : m.Value), last = lv && M.modEffect(m, m.LevelValues[t.levels - 1]);
  const where = M.buildingScoped(m) && m.TargetBuilding ? ` <small>on ${esc(M.buildingScopeLabel(m, UI.scan && UI.scan.buildings))}</small>` : "";
  return `<div class="modkey"><code>${esc(key || "no type")}</code><b class="${eff.good ? "good" : "bad"}">${eff.text}${lv ? ` → ${last.text}` : ""}</b>${where}` +
    `<small title="${M.isLive(m) ? "Evaluated by the game's modifier pipeline" : "Exported by name; the game doesn't evaluate it yet"}">${M.isLive(m) ? "● in game" : "○ by name"}</small></div>`;
}
function modValueRow(m, i, t) {
  const kind = M.modType(m).kind;
  if (t.levels > 1 && kind !== "bool") {
    const pct = kind === "pct";
    return `<div class="lvhead"><span>Total at each level (cumulative${pct ? "; 0.10 = +10%" : ""})</span><button class="mini" data-evenmod="${i}" title="A straight line from level 1 to level ${t.levels}">Even steps</button></div>` +
      `<div class="levels">${m.LevelValues.map((v, j) => `<label><span>L${j + 1}</span><input data-f="LV" data-i="${j}" data-m type="number" step="${pct ? 0.01 : 1}" value="${v}"></label>`).join("")}</div>` +
      `<div class="row"><label><span>Duration (0 = permanent)</span><input data-f="Duration" data-m type="number" min="0" value="${m.Duration}"></label><button class="mini danger" data-rmmod="${i}" title="Remove" style="align-self:flex-end">✕</button></div>`;
  }
  const value = kind === "bool"
    ? `<label><span>Granted</span>${selectHtml("Value", +m.Value ? 1 : 0, [[1, "yes"], [0, "no"]], "data-m")}</label>`
    : `<label><span>${kind === "pct" ? "Value (0.10 = +10%)" : kind === "scaled" ? "Value per PAI level" : "Amount"}</span><input data-f="Value" data-m type="number" step="${kind === "pct" ? 0.01 : 1}" value="${m.Value}"></label>`;
  return `<div class="row">${value}<label><span>Duration (0 = permanent)</span><input data-f="Duration" data-m type="number" min="0" value="${m.Duration}"></label><button class="mini danger" data-rmmod="${i}" title="Remove" style="align-self:flex-end">✕</button></div>`;
}
function branchOptions(sector) { return [["", "(none)"], ...P.branches.filter((b) => b.sector === sector).map((b) => b.id), ["__new", "New branch…"]]; }
function renderInspector() {
  const el = $("#insp");
  if (UI.selEdge) {
    const [a, b] = UI.selEdge.split(">").map(tech);
    el.innerHTML = `<h3>Link</h3><p class="note"><b>${esc(b.name)}</b> requires <b>${esc(a.name)}</b>.</p><button class="danger" data-iact="delEdge">Remove link</button>`;
    return;
  }
  const sel = [...UI.sel].map(tech).filter(Boolean);
  if (sel.length === 1) return inspectTech(el, sel[0]);
  if (sel.length > 1) return inspectMany(el, sel);
  inspectTree(el);
}
function inspectTree(el) {
  const rows = P.sectors.map((s) => { const ts = P.techs.filter((t) => t.sector === s); return `<div class="stat">${esc(s)}<b>${ts.length} techs · ${ts.reduce((a, t) => a + M.totalCost(t), 0)} RP</b></div>`; }).join("");
  const sectorRows = P.sectors.map((s, i) => `<div class="branch ${s === UI.sector ? "on" : ""}" data-srow="${esc(s)}"><span class="nm">${esc(s)}</span><span class="ct">${P.techs.filter((t) => t.sector === s).length}</span>` +
    `<button class="bt" data-sact="left" title="Move up (tab to the left)" ${i ? "" : "disabled"}>▲</button><button class="bt" data-sact="right" title="Move down (tab to the right)" ${i < P.sectors.length - 1 ? "" : "disabled"}>▼</button>` +
    `<button class="bt" data-sact="rename" title="Rename">✎</button><button class="bt" data-sact="delete" title="Delete" ${P.sectors.length > 1 ? "" : "disabled"}>✕</button></div>`).join("");
  const proj = UI.project ? esc(UI.project) : "<i>none found</i>";
  el.innerHTML = `<h3>Tech tree</h3>` +
    field("Tree id (TreeId)", "treeId", P.treeId) +
    field("Tree asset (under Content/assets)", "treeFile", P.treeFile) +
    field("Folder for tech assets", "techDir", P.techDir) +
    `<div class="row"><label><span>Grid snap</span>${selectHtml("grid", P.grid, [5, 10, 20, 40])}</label><label><span>Layout</span>${selectHtml("direction", P.direction, [["LR", "Left → right"], ["TB", "Top → bottom"]])}</label></div>` +
    `<h3>Sectors <button class="mini" data-act="addSector">+ Sector</button></h3><p class="note">One research tab each in game, in this order.</p><div id="sectorList">${sectorRows}</div>` +
    `<h3>Totals</h3>${rows}<div class="stat">All<b>${P.techs.length} techs · ${P.techs.reduce((a, t) => a + M.totalCost(t), 0)} RP</b></div>` +
    `<h3>Hyperborea project</h3><p class="note" style="word-break:break-all">${proj}</p>` +
    (UI.scan ? `<p class="note">${UI.scan.trees.length} tech tree(s), ${UI.scan.resources.length} resources, ${UI.scan.icons.length} PNG icons.<br>Factions use: ${esc(UI.scan.factionTree || "no tree (FactionTechTree unset)")}</p>` : "") +
    `<button data-iact="pickProject">Change project…</button> <button data-iact="rescan" ${UI.project ? "" : "disabled"}>Rescan</button>` +
    `<p class="note" style="margin-top:14px">Select a tech to edit it. Shift-click or drag a box to select several.</p>`;
}
function inspectTech(el, t) {
  const byKey = M.byKey(P);
  // A prerequisite with levels: pick the level it must reach.
  const lvPick = (x) => x.levels > 1 ? `<select class="lv" data-prelv="${x.key}" title="Level of ${esc(x.name)} required">${Array.from({ length: x.levels }, (_, i) => `<option value="${i + 1}" ${M.prereqLevel(P, t, x.key) === i + 1 ? "selected" : ""}>Lv ${i + 1}</option>`).join("")}</select>` : "";
  const chip = (x, rm, rmAttr = "rmpre", up = false) => `<span class="chip" style="--k:${kindColor(x)}" data-goto="${x.key}"><b>${esc(x.name || x.techId)}</b>${x.sector !== t.sector ? ` <small>(${x.sector})</small>` : ""}` +
    (rmAttr === "rmpre" && rm ? lvPick(x) : "") +
    (up ? `<button data-mkreq="${x.key}" title="Take it out of “Any one of”: required on its own">↑</button>` : "") +
    (rm ? `<button data-${rmAttr}="${x.key}" title="Remove">✕</button>` : "") + `</span>`;
  const techOptions = (xs) => P.sectors.map((s) => { const ys = xs.filter((x) => x.sector === s); return ys.length ? `<optgroup label="${esc(s)}">${ys.map((x) => `<option value="${x.key}">${esc(x.name || x.techId)}${x.branch ? " · " + esc(x.branch) : ""}</option>`).join("")}</optgroup>` : ""; }).join("");
  const deps = M.dependents(P, t.key);
  const addable = P.techs.filter((x) => x.key !== t.key && !t.prereqs.includes(x.key) && !M.wouldCycle(P, t.key, x.key));
  // Prerequisite groups, as in Volksgeist Lab: "Requires" (one tech) or "Any one of" (several); every group must be met.
  const groupsHtml = M.prereqGroups(t).map((g) => `<div class="pgroup ${g.any ? "any" : ""}"><div class="hd"><span>${g.any ? "Any one of" : "Requires"}</span>` +
`</div><div class="chips">${g.keys.map((k) => byKey.get(k)).filter(Boolean).map((x) => chip(x, true, "rmpre", g.any)).join("")}</div>` +
    `<select data-addalt="${g.keys[0]}"><option value="">+ or…</option>${techOptions(addable)}</select></div>`).join("");
  const mutexOpts = P.techs.filter((x) => x.key !== t.key && !t.mutex.includes(x.key));
  const needs = UI.scan ? UI.scan.buildingNeeds[(t.techId || "").toLowerCase()] || [] : [];
  const res = UI.scan ? UI.scan.resources : [];
  const img = imageFor(t.icon);
  const dupe = P.techs.some((x) => x.key !== t.key && x.techId && x.techId.toLowerCase() === (t.techId || "").toLowerCase());
  el.innerHTML = `<h3>Tech <span><button class="mini" data-iact="dup" title="Ctrl+D">Duplicate</button> <button class="mini danger" data-iact="del">Delete</button></span></h3>` +
    field("Display name", "name", t.name, 'id="fName"') +
    `<label><span>TechId ${dupe ? '<b class="err">— already used</b>' : ""} <a href="#" data-iact="idFromName" style="color:var(--accent);float:right">from name</a></span><input data-f="techId" value="${esc(t.techId)}"></label>` +
    `<label><span>Description</span><textarea data-f="desc" rows="3">${esc(t.desc)}</textarea></label>` +
    `<div class="row"><label><span>Sector</span>${selectHtml("sector", t.sector, P.sectors)}</label><label><span>Branch</span>${selectHtml("branch", t.branch, branchOptions(t.sector))}</label></div>` +
    `<div class="row"><label><span>Kind (designer only)</span>${selectHtml("kind", t.kind, Object.entries(M.KINDS).map(([k, v]) => [k, v.label]))}</label><label><span>Tier (designer only)</span><input data-f="tier" type="number" min="0" value="${t.tier}"></label></div>` +
    `<div class="row"><label><span>Levels (1 = ordinary tech)</span><input data-f="levels" type="number" min="1" max="${M.MAX_LEVELS}" value="${t.levels}"></label>` +
    (t.levels > 1 ? "" : `<label><span>Cost (RP frozen on unlock)</span><input data-f="cost" type="number" min="0" step="5" value="${t.cost}"></label>`) +
    `<label><span>Position</span><input value="${Math.round(t.x)}, ${Math.round(t.y)}" disabled></label></div>` +
    (t.levels > 1 ? `<div class="lvhead"><span>RP per level (frozen when researched) · all ${t.levels}: ${M.totalCost(t)} RP</span></div>` +
      `<div class="levels">${t.levelCosts.map((c, j) => `<label><span>L${j + 1}</span><input data-f="lc" data-i="${j}" type="number" min="0" step="5" value="${c}"></label>`).join("")}</div>` +
      `<div class="row"><label><span>Fill from level 1</span><input id="lcFirst" type="number" min="0" step="5" value="${t.levelCosts[0]}"></label><label><span>× per level</span><input id="lcGrow" type="number" step="0.05" value="1.25"></label><button data-iact="growCosts" style="align-self:flex-end">Fill</button></div>` +
      `<p class="note">Researched one level at a time in game (Lv 2/${t.levels}); each level's modifier values are totals, so level ${t.levels} gives its own value, not the sum.</p>` : "") +
    `<h3>Icon</h3><div class="iconPick"><div class="ic" style="background-image:url('${img || ""}')"></div><div class="nm">${esc(t.icon ? M.gameIcon(t.icon) : "No icon")}</div>` +
    `<button class="mini" data-iact="icon">Choose…</button>${t.icon ? '<button class="mini" data-iact="noIcon">✕</button>' : ""}</div>` +
    `<h3>Prerequisites <span class="note" style="margin:0;text-transform:none;letter-spacing:0">every group must be met</span></h3>` +
    (groupsHtml || '<p class="note">None: available from the start.</p>') +
    `<select id="addPre"><option value="">+ Add a required tech…</option>${techOptions(addable)}</select>` +
    `<h3>Mutually exclusive with</h3>` +
    `<div class="chips">${t.mutex.map((k) => byKey.get(k)).filter(Boolean).map((x) => chip(x, true, "rmmutex")).join("") || '<span class="note">None. Unlocking either of two mutually exclusive techs locks the other for good.</span>'}</div>` +
    `<select id="addMutex"><option value="">+ Add a tech it excludes…</option>${techOptions(mutexOpts)}</select>` +
    `<h3>Required by</h3><div class="chips">${deps.map((x) => chip(x, false)).join("") || '<span class="note">Nothing yet.</span>'}</div>` +
    `<h3>Granted modifiers <button class="mini" data-iact="addMod">+ Modifier</button></h3>` +
    (t.mods.length ? "" : `<p class="note">None. Unlocking adds these to the faction's modifiers (source: the TechId).</p>`) +
    (t.mods.length ? `<p class="note">Any modifier type can be granted. A tech is a Technology source, so it grants into the <b>Technology</b> channel. ● types are evaluated by the game today; ○ types are exported by name for systems that don't read them yet.</p>` : "") +
    t.mods.map((m, i) => `<div class="mod" data-mod="${i}">` +
      modHeader(m, res, t) +
      `<div class="row"><label><span>Modifier type</span>${modTypeSelect(m)}</label></div>` +
      (M.modType(m).custom ? `<div class="row"><label><span>Key (lowercase_snake; $Resource$ for a per-resource type)</span><input data-f="Type" data-m value="${esc(m.Type)}" placeholder="global_my_modifier"></label></div>` : "") +
      (M.needsResource(m)
        ? `<div class="row"><label><span>Resource</span>${res.length ? selectHtml("TargetResource", m.TargetResource, [["", "(pick a resource)"], ...res.map((r) => [r.path, r.name]), ...(m.TargetResource && !res.some((r) => r.path === m.TargetResource) ? [[m.TargetResource, m.TargetResource]] : [])], "data-m") : `<input data-f="TargetResource" data-m value="${esc(m.TargetResource)}" placeholder="data/Colony_Management/Resources/DA_Resource_….hbdata">`}</label></div>` : "") +
      (M.buildingScoped(m) ? `<div class="row"><label><span>Applies to</span>${buildingSelect(m)}</label></div>` : "") +
      modValueRow(m, i, t) +
      `</div>`).join("") +
    buildingsHtml(t, needs) +
    (t.file ? `<p class="note" style="margin-top:12px">Exported as ${esc(t.file)}</p>` : "");
}
function inspectMany(el, sel) {
  const same = (k) => sel.every((t) => t[k] === sel[0][k]) ? sel[0][k] : "";
  el.innerHTML = `<h3>${sel.length} techs selected <button class="mini danger" data-iact="del">Delete</button></h3>` +
    `<div class="row"><label><span>Sector</span>${selectHtml("sector", same("sector"), [["", "(mixed)"], ...P.sectors])}</label>` +
    `<label><span>Branch</span>${selectHtml("branch", same("branch"), [["", same("branch") === "" && sel.every((t) => !t.branch) ? "(none)" : "(mixed)"], ...P.branches.filter((b) => b.sector === UI.sector).map((b) => b.id), ["__new", "New branch…"]])}</label></div>` +
    `<div class="row"><label><span>Kind</span>${selectHtml("kind", same("kind"), [["", "(mixed)"], ...Object.entries(M.KINDS).map(([k, v]) => [k, v.label])])}</label>` +
    `<label><span>Cost</span><input data-f="cost" type="number" min="0" placeholder="(mixed)" value="${same("cost")}"></label></div>` +
    `<div class="row"><label><span>Scale costs by</span><input id="costMul" type="number" step="0.05" value="1.25"></label><button data-iact="mulCost" style="align-self:flex-end">Apply</button></div>` +
    `<h3>Arrange</h3><div class="row" style="flex-wrap:wrap"><button data-iact="alignL">Align left</button><button data-iact="alignT">Align top</button>` +
    `<button data-iact="distH">Spread across</button><button data-iact="distV">Spread down</button><button data-iact="layoutSel">Auto-layout</button></div>` +
    `<h3>Chain</h3><p class="note">Link them in order of position: each requires the one before.</p><button data-iact="chain">Chain selection</button>`;
}

// Inspector edits: text fields update live (one undo step per edit), selects at once.
let fieldBefore = null;
$("#insp").addEventListener("focusin", (e) => { if (e.target.matches("input,textarea")) fieldBefore = snapshot(); });
$("#insp").addEventListener("input", (e) => { if (e.target.matches("input[data-f],textarea[data-f]")) { applyField(e.target, true); renderCanvas(); } });
$("#insp").addEventListener("change", async (e) => {
  const t = e.target;
  if (t.id === "addPre") {
    if (t.value) change(() => { const x = tech([...UI.sel][0]); if (!M.wouldCycle(P, x.key, t.value)) x.prereqs.push(t.value); });
    return;
  }
  if (t.dataset.addalt) {
    if (t.value) change(() => { const x = tech([...UI.sel][0]); if (!M.wouldCycle(P, x.key, t.value)) M.addAlternative(x, t.dataset.addalt, t.value); });
    return;
  }
  if (t.dataset.prelv) { change(() => M.setPrereqLevel(tech([...UI.sel][0]), t.dataset.prelv, +t.value)); return; }
  if (t.id === "unlocksBuildings") { change(() => (tech([...UI.sel][0]).unlocksBuildings = t.checked)); return; }
  if (t.id === "addBuilding") { if (t.value) change(() => { const x = tech([...UI.sel][0]); if (!x.buildings.some((b) => b.toLowerCase() === t.value.toLowerCase())) x.buildings.push(t.value); }); return; }
  if (t.id === "addMutex") { if (t.value) change(() => M.setMutex(P, [...UI.sel][0], t.value, true)); return; }
  if (!t.dataset.f) return;
  if (t.tagName === "SELECT") {
    if (t.dataset.f === "branch" && t.value === "__new") {
      const r = await ask("New branch", [{ k: "name", label: "Branch name", value: "" }]);
      if (!r || !r.name.trim()) return renderInspector();
      const sector = tech([...UI.sel][0]).sector;
      change(() => { M.ensureBranch(P, sector, r.name.trim()); for (const k of UI.sel) tech(k).branch = r.name.trim(); });
      return;
    }
    const before = snapshot(); applyField(t, false);
    if (snapshot() !== before) { pushUndo(before); markDirty(); }
    renderAll();
  } else {
    applyField(t, false);
    if (fieldBefore && fieldBefore !== snapshot()) { pushUndo(fieldBefore); markDirty(); }
    fieldBefore = snapshot();
    renderAll({ keepInspector: true });
  }
});
function applyField(el, live) {
  const k = el.dataset.f, v = el.value;
  if ("m" in el.dataset) {
    const t = tech([...UI.sel][0]), m = t.mods[+el.closest("[data-mod]").dataset.mod];
    const kindBefore = M.modType(m).kind;
    if (k === "TypePick") M.setModType(m, v === "__custom" ? (M.modType(m).custom && m.Type ? m.Type : "global_custom_modifier") : v);
    else if (k === "Type") { M.setModType(m, live ? v : v.trim()); if (!live) setTimeout(renderInspector); } // a $Resource$ key adds the resource row
    else if (k === "LV") { m.LevelValues[+el.dataset.i] = +v || 0; if (+el.dataset.i === 0) m.Value = +v || 0; }
    else m[k] = k === "Value" ? +v || 0 : k === "Duration" ? Math.max(0, Math.round(+v || 0)) : v;
    m.Channel = M.TECH_CHANNEL; // Modifiers v2: the source (a tech) picks the channel
    if (t.levels > 1 && M.modType(m).kind !== kindBefore) { if (M.modType(m).kind === "bool" || kindBefore === "bool") m.LevelValues = []; M.fixLevels(t); setTimeout(renderInspector); }
    else if (t.levels > 1 && k === "Value") m.LevelValues[0] = m.Value; // a bool's yes/no
    const h = el.closest("[data-mod]").querySelector(".modkey"); // refresh the key/effect line, not the inputs
    if (h) h.outerHTML = modHeader(m, UI.scan ? UI.scan.resources : [], t);
    return;
  }
  const sel = [...UI.sel].map(tech).filter(Boolean);
  if (!sel.length || UI.selEdge) {
    if (k === "grid") P.grid = +v; else if (k === "direction") P.direction = v; else P[k] = v;
    return;
  }
  for (const t of sel) {
    if (sel.length > 1 && v === "") continue; // "(mixed)"
    if (k === "levels") { if (!live) { M.setLevels(t, +v || 1); setTimeout(renderInspector); } }
    else if (k === "lc") { const i = +el.dataset.i; t.levelCosts[i] = Math.max(0, Math.round(+v || 0)); if (i === 0) t.cost = t.levelCosts[0]; }
    else if (k === "cost") { t.cost = Math.max(0, Math.round(+v || 0)); if (t.levels > 1) t.levelCosts[0] = t.cost; }
    else if (k === "tier") t.tier = Math.max(0, Math.round(+v || 0));
    else if (k === "techId") t.techId = live ? v : v.trim();
    else if (k === "sector") { if (t.sector !== v) { t.sector = v; if (t.branch) M.ensureBranch(P, v, t.branch); } }
    else if (k === "branch") { t.branch = v; if (v) M.ensureBranch(P, t.sector, v); }
    else t[k] = v;
  }
  if (k === "sector" && sel.length) UI.sector = sel[0].sector;
}
$("#insp").addEventListener("click", async (e) => {
  if (e.target.closest("select")) return; // a chip's level picker: not a click on the chip
  const g = e.target.closest("[data-goto]");
  if (e.target.dataset.mkreq) { const k = e.target.dataset.mkreq; change(() => M.makeRequired(tech([...UI.sel][0]), k)); return; }
  if (e.target.dataset.rmbuilding) { const b = e.target.dataset.rmbuilding; change(() => { const t = tech([...UI.sel][0]); t.buildings = t.buildings.filter((x) => x !== b); }); return; }
  if (e.target.dataset.rmmutex) { const k = e.target.dataset.rmmutex; change(() => M.setMutex(P, [...UI.sel][0], k, false)); return; }
  if (e.target.dataset.rmpre) { const k = e.target.dataset.rmpre; change(() => { const t = tech([...UI.sel][0]); t.prereqs = t.prereqs.filter((x) => x !== k); }); return; }
  if (e.target.dataset.rmmod) { const i = +e.target.dataset.rmmod; change(() => tech([...UI.sel][0]).mods.splice(i, 1)); return; }
  if (e.target.dataset.evenmod) { const m = tech([...UI.sel][0]).mods[+e.target.dataset.evenmod]; change(() => { m.LevelValues = M.evenSteps(m.LevelValues); m.Value = m.LevelValues[0]; }); return; }
  if (g) { const t = tech(g.dataset.goto); if (t) { UI.sector = t.sector; select([t.key]); centreOn(t); } return; }
  const a = e.target.dataset.iact; if (!a) return;
  e.preventDefault();
  const sel = [...UI.sel].map(tech).filter(Boolean);
  switch (a) {
    case "delEdge": removeEdge(UI.selEdge); break;
    case "del": deleteSelection(); break;
    case "dup": duplicateSelection(); break;
    case "idFromName": change(() => { const t = sel[0]; t.techId = M.uniqueId(P, M.idFrom(t.name), t.key); }); break;
    case "addMod": change(() => { sel[0].mods.push(M.newMod()); M.fixLevels(sel[0]); }); break;
    case "growCosts": change(() => { const t = sel[0]; t.levelCosts = M.growCosts($("#lcFirst").value, $("#lcGrow").value, t.levels); t.cost = t.levelCosts[0]; }); break;
    case "icon": chooseIcon(sel); break;
    case "noIcon": change(() => sel.forEach((t) => (t.icon = ""))); break;
    case "pickProject": pickProject(); break;
    case "rescan": rescan(true); break;
    case "mulCost": { const f = +$("#costMul").value || 1; change(() => sel.forEach((t) => { t.cost = Math.round(t.cost * f / 5) * 5; t.levelCosts = t.levelCosts.map((c) => Math.round(c * f / 5) * 5); M.fixLevels(t); })); break; }
    case "alignL": change(() => { const x = Math.min(...sel.map((t) => t.x)); sel.forEach((t) => (t.x = x)); }); break;
    case "alignT": change(() => { const y = Math.min(...sel.map((t) => t.y)); sel.forEach((t) => (t.y = y)); }); break;
    case "distH": case "distV": change(() => {
      const ax = a === "distH" ? "x" : "y", s = [...sel].sort((p, q) => p[ax] - q[ax]), lo = s[0][ax], hi = s[s.length - 1][ax];
      const step = Math.max(hi - lo, (s.length - 1) * (ax === "x" ? W + 20 : H + 20)) / (s.length - 1);
      s.forEach((t, i) => (t[ax] = snap(lo + i * step)));
    }); break;
    case "layoutSel": change(() => M.autoLayout(P, UI.sector, new Set(sel.map((t) => t.key)))); break;
    case "chain": change(() => {
      const ax = P.direction === "TB" ? "y" : "x", s = [...sel].sort((p, q) => p[ax] - q[ax] || p[ax === "x" ? "y" : "x"] - q[ax === "x" ? "y" : "x"]);
      for (let i = 1; i < s.length; i++) if (!s[i].prereqs.includes(s[i - 1].key) && !M.wouldCycle(P, s[i].key, s[i - 1].key)) s[i].prereqs.push(s[i - 1].key);
    }); break;
  }
});

// ---------------------------------------------------------------- canvas interaction
const wrap = $("#canvasWrap");
function toWorld(cx, cy) { const r = wrap.getBoundingClientRect(); return { x: (cx - r.left - UI.view.x) / UI.view.z, y: (cy - r.top - UI.view.y) / UI.view.z }; }
function select(keys, add) {
  if (!add) UI.sel = new Set();
  for (const k of keys) UI.sel.add(k);
  UI.selEdge = null;
  renderAll();
}
function centreOn(t) {
  const r = wrap.getBoundingClientRect();
  UI.view.x = r.width / 2 - (t.x + W / 2) * UI.view.z; UI.view.y = r.height / 2 - (t.y + H / 2) * UI.view.z;
  renderAll();
}
function frame(techs) {
  techs = techs || inSector();
  const r = wrap.getBoundingClientRect();
  if (!techs.length) { UI.view = { x: 80, y: 90, z: 1 }; applyView(); return; }
  const x0 = Math.min(...techs.map((t) => t.x)) - 40, y0 = Math.min(...techs.map((t) => t.y)) - 60;
  const x1 = Math.max(...techs.map((t) => t.x)) + W + 40, y1 = Math.max(...techs.map((t) => t.y)) + H + 40;
  const z = Math.max(0.2, Math.min(1.25, (r.width - 40) / (x1 - x0), (r.height - 80) / (y1 - y0)));
  UI.view = { z, x: (r.width - (x1 - x0) * z) / 2 - x0 * z, y: 50 + (r.height - 50 - (y1 - y0) * z) / 2 - y0 * z };
  applyView();
}
let drag = null, spaceDown = false;
wrap.addEventListener("mousedown", (e) => {
  hideCtx();
  if (e.target.closest("#canvasTools,#empty button")) return;
  const node = e.target.closest(".node"), port = e.target.closest(".port"), edge = e.target.closest("[data-edge]");
  const w = toWorld(e.clientX, e.clientY);
  if (e.button === 1 || (e.button === 0 && spaceDown) || (e.button === 2 && !node && !edge)) {
    drag = { mode: "pan", sx: e.clientX, sy: e.clientY, vx: UI.view.x, vy: UI.view.y, moved: false };
    wrap.classList.add("panning"); e.preventDefault(); return;
  }
  if (e.button !== 0) return;
  if (port && node) { drag = { mode: "link", from: node.dataset.key }; e.preventDefault(); return; }
  if (node && UI.mutexMode) { mutexClick(node.dataset.key); e.preventDefault(); return; }
  if (node) {
    const k = node.dataset.key;
    if (e.shiftKey || e.ctrlKey) { UI.sel.has(k) ? UI.sel.delete(k) : UI.sel.add(k); UI.selEdge = null; renderAll(); return; }
    // Already in a multi-selection: a drag moves them all, a plain click selects just this one.
    const only = UI.sel.has(k) && UI.sel.size > 1 ? k : null;
    if (!UI.sel.has(k)) select([k]);
    drag = { mode: "move", sx: w.x, sy: w.y, before: snapshot(), only, start: new Map([...UI.sel].map((k2) => { const t = tech(k2); return [k2, [t.x, t.y]]; })), moved: false };
    e.preventDefault(); return;
  }
  if (edge) { UI.sel = new Set(); UI.selEdge = edge.dataset.edge; renderAll(); return; }
  drag = { mode: "box", sx: e.clientX, sy: e.clientY, wx: w.x, wy: w.y, add: e.shiftKey || e.ctrlKey, base: new Set(UI.sel) };
});
window.addEventListener("mousemove", (e) => {
  if (!drag) return;
  if (drag.mode === "pan") {
    UI.view.x = drag.vx + e.clientX - drag.sx; UI.view.y = drag.vy + e.clientY - drag.sy;
    drag.moved = drag.moved || Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 3;
    applyView(); return;
  }
  const w = toWorld(e.clientX, e.clientY);
  if (drag.mode === "move") {
    const dx = w.x - drag.sx, dy = w.y - drag.sy;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 3 / UI.view.z) return;
    drag.moved = true;
    for (const [k, [x, y]] of drag.start) {
      const t = tech(k); t.x = snap(x + dx); t.y = snap(y + dy);
      const el = $(`.node[data-key="${k}"]`); if (el) { el.style.left = t.x + "px"; el.style.top = t.y + "px"; }
    }
    renderEdges(); renderLanes();
  } else if (drag.mode === "link") {
    const f = tech(drag.from), over = document.elementFromPoint(e.clientX, e.clientY);
    const to = over && over.closest(".node");
    let x2 = w.x, y2 = w.y;
    if (to && to.dataset.key !== drag.from) { const t = tech(to.dataset.key); [, , x2, y2] = ports(f, t); }
    const [x1, y1] = ports(f, { x: 0, y: 0 });
    $("#ghost").setAttribute("d", curve(x1, y1, x2, y2));
  } else if (drag.mode === "box") {
    const r = wrap.getBoundingClientRect(), m = $("#marquee");
    const x = Math.min(e.clientX, drag.sx) - r.left, y = Math.min(e.clientY, drag.sy) - r.top;
    m.classList.remove("hidden"); Object.assign(m.style, { left: x + "px", top: y + "px", width: Math.abs(e.clientX - drag.sx) + "px", height: Math.abs(e.clientY - drag.sy) + "px" });
    const x0 = Math.min(w.x, drag.wx), x1 = Math.max(w.x, drag.wx), y0 = Math.min(w.y, drag.wy), y1 = Math.max(w.y, drag.wy);
    UI.sel = new Set(drag.base);
    for (const t of inSector()) if (t.x < x1 && t.x + W > x0 && t.y < y1 && t.y + H > y0) UI.sel.add(t.key);
    $$(".node").forEach((n) => n.classList.toggle("sel", UI.sel.has(n.dataset.key)));
  }
});
window.addEventListener("mouseup", (e) => {
  if (!drag) return;
  const d = drag; drag = null;
  wrap.classList.remove("panning");
  // A right-button pan that moved shouldn't open the menu; a plain right click should.
  if (d.mode === "pan") { if (e.button === 2 && d.moved) suppressCtx = true; queueAutosave(); return; }
  if (d.mode === "move") { if (d.moved) { pushUndo(d.before); markDirty(); renderAll(); } else if (d.only) select([d.only]); return; }
  if (d.mode === "link") {
    $("#ghost").setAttribute("d", "");
    const over = document.elementFromPoint(e.clientX, e.clientY), to = over && over.closest(".node");
    if (to && to.dataset.key !== d.from) addLink(d.from, to.dataset.key);
    return;
  }
  if (d.mode === "box") {
    $("#marquee").classList.add("hidden");
    if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) < 4 && !d.add) { UI.sel = new Set(); UI.selEdge = null; }
    renderAll();
  }
});
let suppressCtx = false;
wrap.addEventListener("wheel", (e) => {
  e.preventDefault();
  const r = wrap.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
  const z = Math.max(0.15, Math.min(2.5, UI.view.z * Math.pow(1.0015, -e.deltaY)));
  UI.view.x = cx - (cx - UI.view.x) * (z / UI.view.z); UI.view.y = cy - (cy - UI.view.y) * (z / UI.view.z); UI.view.z = z;
  applyView(); queueAutosave();
}, { passive: false });
wrap.addEventListener("dblclick", (e) => {
  if (e.target.closest("#canvasTools,#empty button")) return;
  const node = e.target.closest(".node");
  if (node) { select([node.dataset.key]); const f = $("#fName"); f && (f.focus(), f.select()); return; }
  const w = toWorld(e.clientX, e.clientY);
  addTechAt(w.x - W / 2, w.y - H / 2);
});
function laneAt(x, y) {
  for (const t of inSector()) if (t.branch && Math.abs(t.y + H / 2 - y) < 200 && Math.abs(t.x + W / 2 - x) < 600) return t.branch;
  return "";
}
function addTechAt(x, y, over) {
  let made;
  change(() => {
    const branch = (over && over.branch) ?? (UI.branch || laneAt(x + W / 2, y + H / 2));
    made = M.newTech(Object.assign({ sector: UI.sector, branch, x: snap(x), y: snap(y) }, over || {}));
    made.techId = M.uniqueId(P, M.idFrom((branch ? branch + "_" : "") + made.name));
    if (branch) M.ensureBranch(P, UI.sector, branch);
    P.techs.push(made);
    UI.sel = new Set([made.key]); UI.selEdge = null;
  });
  const f = $("#fName"); f && (f.focus(), f.select());
  return made;
}
// The Exclusive tool (M), as in Volksgeist Lab: click two techs that exclude each other.
function setMutexMode(on) {
  UI.mutexMode = on; UI.mutexFrom = null;
  $("[data-act=mutexMode]") && $("[data-act=mutexMode]").classList.toggle("on", on);
  wrap.classList.toggle("mutexing", on);
  if (on) toast("Exclusive: click the first of two techs that exclude each other. Esc to cancel.");
  renderCanvas();
}
function mutexClick(k) {
  if (!UI.mutexFrom) { UI.mutexFrom = k; toast("Now click the tech it excludes."); renderCanvas(); return; }
  const a = UI.mutexFrom; UI.mutexFrom = null;
  if (a === k) { renderCanvas(); return; }
  if (tech(a).mutex.includes(k)) { toast("They already exclude each other."); renderCanvas(); return; }
  change(() => M.setMutex(P, a, k, true));
  toast(`"${tech(a).name}" and "${tech(k).name}" now exclude each other.`);
}
function addLink(fromKey, toKey) {
  const to = tech(toKey);
  if (to.prereqs.includes(fromKey)) return toast("Already linked.");
  if (M.wouldCycle(P, toKey, fromKey)) return toast("That would make a loop: the first tech already needs the second.", true);
  change(() => to.prereqs.push(fromKey));
}
function removeEdge(id) {
  if (id.startsWith("x:")) { const [a, b] = id.slice(2).split("|"); change(() => { M.setMutex(P, a, b, false); UI.selEdge = null; }); return; }
  const [a, b] = id.split(">");
  change(() => { const t = tech(b); if (t) t.prereqs = t.prereqs.filter((k) => k !== a); UI.selEdge = null; });
}
function deleteSelection() {
  if (UI.selEdge) return removeEdge(UI.selEdge);
  if (!UI.sel.size) return;
  change(() => { removeTechs(UI.sel); UI.sel = new Set(); });
}
// Removes techs, keeping the chain: a removed tech's dependents inherit its prerequisites.
function removeTechs(gone) {
  for (const t of P.techs) {
    if (gone.has(t.key)) continue;
    const out = [];
    const add = (k) => { if (gone.has(k)) tech(k).prereqs.forEach(add); else if (!out.includes(k) && k !== t.key) out.push(k); };
    t.prereqs.forEach(add);
    t.prereqs = out;
    t.mutex = t.mutex.filter((k) => !gone.has(k));
    M.tidyGroups(t);
  }
  P.techs = P.techs.filter((t) => !gone.has(t.key));
}
function duplicateSelection() {
  if (!UI.sel.size) return;
  change(() => {
    const map = new Map(), made = [];
    for (const k of UI.sel) {
      const t = tech(k), c = M.clone(t);
      c.key = M.newTech().key; c.file = ""; c.x += P.direction === "TB" ? W + 20 : 0; c.y += P.direction === "TB" ? 0 : H + 20;
      c.name = t.name + " copy"; c.techId = M.uniqueId(P, t.techId + "_Copy");
      map.set(k, c.key); made.push(c); P.techs.push(c);
    }
    for (const c of made) {
      c.prereqs = c.prereqs.map((k) => map.get(k) || k);
      c.orGroup = Object.fromEntries(Object.entries(c.orGroup).map(([k, g]) => [map.get(k) || k, g]));
      c.preLevel = Object.fromEntries(Object.entries(c.preLevel || {}).map(([k, l]) => [map.get(k) || k, l]));
      c.mutex = c.mutex.map((k) => map.get(k) || k); // copies exclude each other where the originals did
      for (const k of c.mutex) { const o = tech(k); if (o && !o.mutex.includes(c.key)) o.mutex.push(c.key); }
    }
    UI.sel = new Set(made.map((c) => c.key));
  });
}

// ---------------------------------------------------------------- context menu
function showCtx(x, y, items) {
  const el = $("#ctx");
  el.innerHTML = items.map((it, i) => it === "-" ? "<hr>" : `<button data-ci="${i}">${esc(it[0])}</button>`).join("");
  el.classList.remove("hidden");
  const r = el.getBoundingClientRect();
  el.style.left = Math.min(x, innerWidth - r.width - 6) + "px"; el.style.top = Math.min(y, innerHeight - r.height - 6) + "px";
  el.onclick = (e) => { const b = e.target.closest("[data-ci]"); if (b) { hideCtx(); items[+b.dataset.ci][1](); } };
}
function hideCtx() { $("#ctx").classList.add("hidden"); }
wrap.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (suppressCtx) { suppressCtx = false; return; }
  const node = e.target.closest(".node"), edge = e.target.closest("[data-edge]"), w = toWorld(e.clientX, e.clientY);
  if (edge) {
    const id = edge.dataset.edge;
    if (id.startsWith("x:")) return showCtx(e.clientX, e.clientY, [["Remove mutual exclusion", () => removeEdge(id)]]);
    const [a, b] = id.split(">"), to = tech(b);
    return showCtx(e.clientX, e.clientY, [
      ...(to && M.inOrGroup(to, a) ? [["Take out of “Any one of” (required)", () => change(() => M.makeRequired(to, a))]] : []),
      ["Remove link", () => removeEdge(id)]]);
  }
  if (node) {
    const t = tech(node.dataset.key);
    if (!UI.sel.has(t.key)) select([t.key]);
    const LR = P.direction !== "TB";
    return showCtx(e.clientX, e.clientY, [
      ["Add follow-up tech", () => { const n = addTechAt(t.x + (LR ? W + 34 : 0), t.y + (LR ? 0 : H + 46), { branch: t.branch, tier: t.tier + 1, cost: Math.round(t.cost * 1.5 / 5) * 5 }); change(() => n.prereqs.push(t.key)); }],
      ["Add prerequisite tech", () => { const n = addTechAt(t.x - (LR ? W + 34 : 0), t.y - (LR ? 0 : H + 46), { branch: t.branch, tier: Math.max(0, t.tier - 1) }); change(() => t.prereqs.push(n.key)); }],
      ["Duplicate", duplicateSelection],
      ...(UI.sel.size > 1 ? [["Make mutually exclusive", () => change(() => M.makeExclusive(P, [...UI.sel]))]] : [["Exclusive with… (M)", () => { setMutexMode(true); UI.mutexFrom = t.key; renderCanvas(); toast("Now click the tech it excludes."); }]]), "-",
      ...Object.entries(M.KINDS).map(([k, v]) => [`Kind: ${v.label}${t.kind === k ? "  ✓" : ""}`, () => change(() => UI.sel.forEach((s) => (tech(s).kind = k)))]), "-",
      ["Select its branch", () => select(inSector().filter((x) => x.branch === t.branch).map((x) => x.key))],
      ["Delete", deleteSelection],
    ]);
  }
  showCtx(e.clientX, e.clientY, [
    ["Add tech here", () => addTechAt(w.x - W / 2, w.y - H / 2)],
    ["New branch from template…", branchTemplate],
    ["Auto-layout sector", () => change(() => M.autoLayout(P, UI.sector))],
    ["Frame all", () => frame()],
  ]);
});
document.addEventListener("mousedown", (e) => { if (!e.target.closest("#ctx")) hideCtx(); });

// ---------------------------------------------------------------- sectors
function showSector(name) { UI.sector = name; UI.sel = new Set(); UI.selEdge = null; UI.branch = ""; renderAll(); frame(); }
async function addSector() {
  const r = await ask("New sector", [{ k: "name", label: "Sector name (a research tab in game)", value: "" }], "Add sector");
  if (!r) return;
  const bad = M.sectorNameProblem(P, r.name);
  if (bad) return toast(bad, true);
  let made;
  change(() => { made = M.addSector(P, r.name); });
  showSector(made);
}
async function renameSector(name) {
  const r = await ask("Rename sector", [{ k: "name", label: "Sector name (each tech's Sector)", value: name }], "Rename");
  if (!r || r.name.trim() === name) return;
  const bad = M.sectorNameProblem(P, r.name, name);
  if (bad) return toast(bad, true);
  change(() => { M.renameSector(P, name, r.name); if (UI.sector === name) UI.sector = r.name.trim(); });
}
function moveSector(name, by) { change(() => M.moveSector(P, name, by)); }
async function deleteSector(name) {
  if (P.sectors.length <= 1) return toast("A tree needs at least one sector.", true);
  const ts = P.techs.filter((t) => t.sector === name);
  const others = ts.length ? P.techs.filter((t) => t.sector !== name && t.prereqs.some((k) => ts.some((x) => x.key === k))).length : 0;
  if (!(await confirmBox("Delete sector", `Delete the ${name} sector` + (ts.length ? `, its ${ts.length} tech${ts.length === 1 ? "" : "s"} and its branches?` +
      (others ? ` ${others} tech${others === 1 ? "" : "s"} in other sectors need${others === 1 ? "s" : ""} them and will take their prerequisites instead.` : "") : "?"), "Delete"))) return;
  change(() => {
    removeTechs(new Set(ts.map((t) => t.key)));
    M.removeSector(P, name);
    UI.sel = new Set(); UI.selEdge = null; UI.branch = "";
    if (UI.sector === name) UI.sector = P.sectors[0];
  });
  frame();
}
function sectorMenu(x, y, name) {
  const i = P.sectors.indexOf(name);
  showCtx(x, y, [
    ["Rename…", () => renameSector(name)],
    ...(i > 0 ? [["Move left", () => moveSector(name, -1)]] : []),
    ...(i < P.sectors.length - 1 ? [["Move right", () => moveSector(name, 1)]] : []),
    ["Add a sector…", addSector], "-",
    ["Delete…", () => deleteSector(name)],
  ]);
}
$("#sectors").addEventListener("dblclick", (e) => { const b = e.target.closest("[data-sector]"); if (b) renameSector(b.dataset.sector); });
$("#sectors").addEventListener("contextmenu", (e) => {
  e.preventDefault();
  const b = e.target.closest("[data-sector]");
  if (b) sectorMenu(e.clientX, e.clientY, b.dataset.sector); else showCtx(e.clientX, e.clientY, [["Add a sector…", addSector]]);
});
// The tree inspector's sector list.
$("#insp").addEventListener("click", (e) => {
  const row = e.target.closest("[data-srow]"); if (!row) return;
  const name = row.dataset.srow, act = e.target.dataset.sact;
  e.stopPropagation();
  if (act === "left") moveSector(name, -1);
  else if (act === "right") moveSector(name, 1);
  else if (act === "rename") renameSector(name);
  else if (act === "delete") deleteSector(name);
  else if (name !== UI.sector) showSector(name);
});

// ---------------------------------------------------------------- branches panel
$("#branches").addEventListener("click", async (e) => {
  const row = e.target.closest("[data-branch]"); if (!row) return;
  const id = row.dataset.branch, act = e.target.dataset.bact;
  const list = P.branches.filter((b) => b.sector === UI.sector), b = list.find((x) => x.id === id);
  if (act === "up" || act === "down") {
    return change(() => {
      const i = P.branches.indexOf(b), j = list[list.indexOf(b) + (act === "up" ? -1 : 1)];
      if (!j) return; const jj = P.branches.indexOf(j); P.branches[i] = j; P.branches[jj] = b;
    });
  }
  if (act === "rename") {
    const r = await ask("Rename branch", [{ k: "name", label: "Branch name (each tech's Branch)", value: b.id }]);
    if (!r || !r.name.trim() || r.name.trim() === b.id) return;
    const n = r.name.trim();
    if (list.some((x) => x !== b && x.id.toLowerCase() === n.toLowerCase())) return toast("There's already a branch called " + n, true);
    return change(() => { for (const t of inSector()) if (t.branch === b.id) t.branch = n; b.id = n; if (UI.branch === id) UI.branch = n; });
  }
  if (act === "delete") {
    const ts = inSector().filter((t) => t.branch === b.id);
    if (ts.length && !(await confirmBox("Delete branch", `Delete the ${b.id} branch and its ${ts.length} tech${ts.length === 1 ? "" : "s"}?`, "Delete"))) return;
    UI.sel = new Set(ts.map((t) => t.key)); deleteSelection();
    return change(() => { P.branches = P.branches.filter((x) => x !== b); if (UI.branch === id) UI.branch = ""; });
  }
  UI.branch = UI.branch === id && id ? "" : id;
  const ts = inSector().filter((t) => t.branch === id);
  select(ts.map((t) => t.key));
  if (ts.length) frame(ts);
});

// ---------------------------------------------------------------- modals
function modal(html) { $("#modal").innerHTML = html; $("#modalBack").classList.remove("hidden"); const f = $("#modal input,#modal select,#modal textarea"); f && f.focus(); }
function closeModal() { $("#modalBack").classList.add("hidden"); $("#modal").innerHTML = ""; }
function ask(title, fields, okLabel = "OK") {
  return new Promise((res) => {
    modal(`<h3>${esc(title)}</h3>${fields.map((f) => `<label><span>${esc(f.label)}</span><input data-k="${f.k}" value="${esc(f.value)}"></label>`).join("")}` +
      `<div class="btns"><button data-m="cancel">Cancel</button><button class="primary" data-m="ok">${esc(okLabel)}</button></div>`);
    const done = (ok) => { const v = {}; $$("#modal [data-k]").forEach((i) => (v[i.dataset.k] = i.value)); closeModal(); res(ok ? v : null); };
    $("#modal").onclick = (e) => { if (e.target.dataset.m) done(e.target.dataset.m === "ok"); };
    $("#modal").onkeydown = (e) => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); };
  });
}
function confirmBox(title, msg, okLabel = "OK") {
  return new Promise((res) => {
    modal(`<h3>${esc(title)}</h3><p class="note">${esc(msg)}</p><div class="btns"><button data-m="cancel">Cancel</button><button class="primary" data-m="ok">${esc(okLabel)}</button></div>`);
    $("#modal").onclick = (e) => { if (e.target.dataset.m) { closeModal(); res(e.target.dataset.m === "ok"); } };
    $("#modal").onkeydown = (e) => { if (e.key === "Escape") { closeModal(); res(false); } };
  });
}
function branchTemplate() {
  modal(`<h3>New branch</h3><p class="note">Builds the chain from the Economic sector chart: entry → general tiers → step → specialisations → branch end. Everything stays editable.</p>` +
    `<div class="row"><label><span>Sector</span><select data-k="sector">${P.sectors.map((s) => `<option value="${esc(s)}" ${s === UI.sector ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label><label><span>Branch name</span><input data-k="branch" placeholder="Refinery"></label></div>` +
    `<label><span>Entry tech name (blank: the branch name)</span><input data-k="entryName"></label>` +
    `<div class="row"><label><span>General tiers</span><input data-k="generalTiers" type="number" min="0" max="12" value="3"></label><label style="flex:3"><span>Their names, comma separated (optional)</span><input data-k="tierNames" placeholder="Furnace Works, Refining Mills, Foundry Yards"></label></div>` +
    `<div class="row"><label class="check" style="flex:0 0 auto"><input type="checkbox" data-k="step" checked> Step</label><label style="flex:3"><span>Step name</span><input data-k="stepName" placeholder="Metallurgy"></label></div>` +
    `<label><span>Specialisations, one per line</span><textarea data-k="specs" rows="3">Specialisation A\nSpecialisation B\nSpecialisation C</textarea></label>` +
    `<label class="check"><input type="checkbox" data-k="exclusiveSpecs"> Specialisations are mutually exclusive, and the branch end needs any one of them</label>` +
    `<div class="row"><label class="check" style="flex:0 0 auto"><input type="checkbox" data-k="end" checked> Branch end</label><label style="flex:3"><span>End name</span><input data-k="endName" placeholder="Tier 5"></label></div>` +
    `<div class="row"><label><span>First tier cost (RP)</span><input data-k="baseCost" type="number" value="50"></label><label><span>Cost growth per tier</span><input data-k="growth" type="number" step="0.05" value="1.5"></label></div>` +
    `<div class="btns"><button data-m="cancel">Cancel</button><button class="primary" data-m="ok">Create branch</button></div>`);
  $("#modal").onclick = (e) => {
    const m = e.target.dataset.m; if (!m) return;
    if (m === "cancel") return closeModal();
    const v = {}; $$("#modal [data-k]").forEach((i) => (v[i.dataset.k] = i.type === "checkbox" ? i.checked : i.value));
    if (!v.branch.trim()) return toast("Give the branch a name.", true);
    if (P.branches.some((b) => b.sector === v.sector && b.id.toLowerCase() === v.branch.trim().toLowerCase())) return toast("That branch already exists in " + v.sector + ".", true);
    closeModal();
    UI.sector = v.sector;
    let made;
    change(() => {
      made = M.addBranchTemplate(P, { ...v, generalTiers: Math.max(0, Math.min(12, +v.generalTiers || 0)), tierNames: v.tierNames.split(",").map((s) => s.trim()).filter(Boolean), specs: v.specs.split("\n") });
      UI.sel = new Set(made.map((t) => t.key)); UI.branch = v.branch.trim();
    });
    frame(inSector());
  };
}
function chooseIcon(sel) {
  const icons = (UI.scan && UI.scan.icons) || [];
  const up = Object.keys(P.icons);
  const tile = (val, label, src) => `<button data-icon="${esc(val)}" title="${esc(label)}"><i style="background-image:url('${src || ""}')"></i>${esc(label.split("/").pop())}</button>`;
  modal(`<h3>Icon</h3><p class="note">Uploaded PNGs are exported to data/Research/Icons. Project icons are used where they are.</p>` +
    `<div style="display:flex;gap:8px;margin-bottom:8px"><button data-up="1" ${NATIVE ? "" : "disabled"}>Upload PNG…</button><input id="iconFilter" placeholder="Filter project icons…" style="flex:1"></div>` +
    (up.length ? `<div class="note">Uploaded</div><div class="icons">${up.map((n) => tile(M.UPLOAD + n, n, P.icons[n])).join("")}</div>` : "") +
    `<div class="note" style="margin-top:6px">Project (${icons.length})</div><div class="icons" id="projIcons"></div>` +
    `<div class="btns"><button data-m="cancel">Close</button></div>`);
  const fill = () => {
    const f = $("#iconFilter").value.toLowerCase();
    const list = icons.filter((r) => r.toLowerCase().includes(f)).slice(0, 120);
    $("#projIcons").innerHTML = list.map((r) => tile(r, r, imageFor(r))).join("") || '<span class="note">No PNGs found (set the Hyperborea project).</span>';
  };
  fill();
  $("#iconFilter").oninput = fill;
  $("#modal").onclick = async (e) => {
    if (e.target.dataset.m) return closeModal();
    if (e.target.closest("[data-up]")) {
      const files = await NATIVE.pickPng(); if (!files.length) return;
      change(() => { for (const f of files) P.icons[f.name] = "data:image/png;base64," + f.base64; sel.forEach((t) => (t.icon = M.UPLOAD + files[0].name)); });
      return closeModal();
    }
    const b = e.target.closest("[data-icon]");
    if (b) { change(() => sel.forEach((t) => (t.icon = b.dataset.icon))); closeModal(); }
  };
  // Project icons load lazily; refresh the grid as they arrive.
  let n = 0; const iv = setInterval(() => { if ($("#projIcons")) fill(); if (++n > 8 || !$("#projIcons")) clearInterval(iv); }, 400);
}
function help() {
  const k = [["Double-click canvas", "Add a tech"], ["Drag ● handle onto a tech", "That tech requires this one"], ["Click a link, Del", "Remove it (or right-click it)"], ["M, then click two techs", "Make them mutually exclusive (red ✕ line)"],
    ["Inspector “+ or…”", "Make a prerequisite “Any one of” several techs"],
    ["Drag empty canvas", "Box select (Shift adds)"], ["Right/middle drag, Space+drag", "Pan"], ["Wheel", "Zoom"], ["N", "New tech"], ["Del", "Delete selection"],
    ["Ctrl+D", "Duplicate"], ["Ctrl+A", "Select the sector"], ["L", "Auto-layout selection / sector"], ["F", "Frame all"], ["Arrows", "Nudge (Shift: ×5)"],
    ["1 … 9", "Switch to that sector tab"], ["Double-click a sector tab", "Rename it (right-click: move, delete)"], ["Ctrl+Z / Ctrl+Y", "Undo / redo"], ["Ctrl+S, Ctrl+Shift+S, Ctrl+O", "Save, save as, open"], ["Ctrl+E", "Export to game"]];
  modal(`<h3>Shortcuts</h3><table>${k.map(([a, b]) => `<tr><td><kbd>${esc(a)}</kbd></td><td>${esc(b)}</td></tr>`).join("")}</table>` +
    `<p class="note" style="margin-top:10px">Kind and tier are the designer's own (colours and subtitles); the game reads TechId, name, description, icon, sector, branch, cost, prerequisites, modifiers and the position.</p>` +
    `<div class="btns"><button class="primary" data-m="ok">Close</button></div>`);
  $("#modal").onclick = (e) => { if (e.target.dataset.m) closeModal(); };
}

// ---------------------------------------------------------------- files
async function confirmDiscard() { return !UI.dirty || confirmBox("Unsaved changes", "Discard the changes to this tree?", "Discard"); }
async function save(as) {
  const data = snapshot();
  if (!NATIVE) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([data], { type: "application/json" })); a.download = "tree.detree"; a.click(); markDirty(false); return; }
  const p = await NATIVE.saveFile({ path: as ? null : UI.filePath, defaultName: (P.treeId || "Research") + ".detree", data, filters: [{ name: "Research Designer tree", extensions: ["detree"] }] });
  if (!p) return;
  UI.filePath = p; markDirty(false); toast("Saved " + p.split(/[\\/]/).pop());
}
async function open() {
  if (!(await confirmDiscard())) return;
  if (!NATIVE) return;
  const r = await NATIVE.openFile({ filters: [{ name: "Research Designer tree", extensions: ["detree"] }] });
  if (!r) return;
  try { load(M.parse(r.text), r.path); } catch (err) { toast("Couldn't open it: " + err.message, true); }
}
function load(project, filePath) {
  P = project; UI.filePath = filePath || null; UI.sel = new Set(); UI.selEdge = null; UI.branch = "";
  undo.length = 0; redo.length = 0;
  UI.sector = P.sectors.find((s) => P.techs.some((t) => t.sector === s)) || P.sectors[0];
  markDirty(!filePath); renderAll(); frame();
}
async function newTree() { if (await confirmDiscard()) { load(M.newProject(), null); markDirty(false); } }

// ---------------------------------------------------------------- Hyperborea
async function pickProject() {
  if (!NATIVE) return toast("Hyperborea export needs the desktop app.", true);
  const r = await NATIVE.hbPick(); if (!r) return;
  if (r.error) return toast(r.error, true);
  UI.project = r; localStorage.setItem("hbProject", r); await rescan(true);
}
async function rescan(say) {
  if (!NATIVE || !UI.project) return;
  const s = await NATIVE.hbScan(UI.project);
  if (s.error) { UI.scan = null; if (say) toast(s.error, true); }
  else { UI.scan = s; UI.images.clear(); if (say) toast(`Project ${s.project}: ${s.trees.length} tech tree(s) found.`); }
  renderAll();
}
async function needProject() {
  if (!NATIVE) { toast("Hyperborea import/export needs the desktop app.", true); return false; }
  if (!UI.project) await pickProject();
  if (UI.project && !UI.scan) await rescan(false);
  return !!(UI.project && UI.scan);
}
async function importDialog() {
  if (!(await needProject())) return;
  await rescan(false);
  const s = UI.scan;
  modal(`<h3>Import from game</h3><p class="note">Project: ${esc(s.dir)} <button class="mini" data-m="change">Change…</button></p>` +
    (s.trees.length ? `<div class="pick">${s.trees.map((t) => `<button data-tree="${esc(t.file)}"><b>${esc(t.treeId || "(no id)")}</b> · ${t.count} techs<br><small style="color:var(--dim)">${esc(t.file)}${t.file === s.factionTree ? " · factions use this" : ""}</small></button>`).join("")}</div>`
      : `<p class="note">No DE_TechTreeAsset in this project yet. Design one and use Export to game.</p>`) +
    `<div class="btns"><button data-m="cancel">Cancel</button></div>`);
  $("#modal").onclick = async (e) => {
    if (e.target.dataset.m === "cancel") return closeModal();
    if (e.target.dataset.m === "change") { closeModal(); await pickProject(); return importDialog(); }
    const b = e.target.closest("[data-tree]"); if (!b) return;
    closeModal();
    if (!(await confirmDiscard())) return;
    const res = await NATIVE.hbImport(UI.project, b.dataset.tree);
    if (res.error) return toast(res.error, true);
    const p = M.fromGame(res);
    if (!res.designer) {
      // No designer data: guess the direction from where prerequisites sit, and lay out techs with no positions.
      let dx = 0, dy = 0; const m = M.byKey(p);
      for (const t of p.techs) for (const k of t.prereqs) { const q = m.get(k); if (q) { dx += Math.abs(t.x - q.x); dy += Math.abs(t.y - q.y); } }
      p.direction = dy > dx ? "TB" : "LR";
      for (const s2 of p.sectors) { const ts = p.techs.filter((t) => t.sector === s2); if (ts.length && ts.every((t) => !t.x && !t.y)) M.autoLayout(p, s2); }
    }
    load(p, null);
    toast(`Imported ${p.techs.length} techs from ${res.treeFile}` + (res.missing.length ? ` (${res.missing.length} missing file(s) skipped)` : ""), !!res.missing.length);
  };
}
async function exportDialog() {
  if (!(await needProject())) return;
  await rescan(false);
  const probs = M.validate(P), errors = probs.filter((p) => p.level === "error");
  const run = (dryRun, extra) => NATIVE.hbExport(Object.assign({
    project: UI.project, treeFile: P.treeFile, treeId: P.treeId, techDir: P.techDir, sectors: P.sectors, techs: M.toGame(P), icons: M.usedIcons(P), dryRun,
    sourceName: UI.filePath ? UI.filePath.split(/[\\/]/).pop() : "an unsaved tree",
  }, extra || {}));
  const dry = await run(true);
  const s = UI.scan, isNew = P.techs.filter((t) => !t.file).length;
  const factionDefault = !s.factionTree || s.factionTree.toLowerCase() === P.treeFile.toLowerCase();
  modal(`<h3>Export to game</h3><p class="note">Project: ${esc(s.dir)} <button class="mini" data-m="change">Change…</button></p>` +
    `<div class="row"><label><span>Tree asset</span><input data-k="treeFile" value="${esc(P.treeFile)}"></label><label style="flex:0 0 140px"><span>TreeId</span><input data-k="treeId" value="${esc(P.treeId)}"></label></div>` +
    `<label><span>Folder for tech assets</span><input data-k="techDir" value="${esc(P.techDir)}"></label>` +
    (dry.error ? `<p class="note err">${esc(dry.error)}</p>` : `<p class="note">Writes ${P.techs.length} tech asset(s) (${isNew} new) and the tree. Techs keep their files when renamed.</p>`) +
    (dry.stale && dry.stale.length ? `<div class="box"><b>The tree no longer uses ${dry.stale.length} file(s):</b>${dry.stale.map((f) => `<div>${esc(f)}</div>`).join("")}</div>` +
      `<label class="check"><input type="checkbox" data-k="deleteStale"> Delete those files (and their .hbid)</label>` : "") +
    `<label class="check"><input type="checkbox" data-k="setFactionTree" ${factionDefault ? "checked" : ""}> Every faction uses this tree <span class="note">(FactionTechTree in Config/Settings/DE.DEGameModeSettings.json; now: ${esc(s.factionTree || "unset")})</span></label>` +
    (errors.length ? `<div class="box"><b class="err">${errors.length} error(s) would break the tree in game:</b>${errors.map((p) => `<div>${esc(p.msg)}</div>`).join("")}</div>` : "") +
    `<div class="btns"><button data-m="cancel">Cancel</button><button class="primary" data-m="ok" ${errors.length || dry.error ? "disabled" : ""}>Export</button></div>`);
  $("#modal").onclick = async (e) => {
    const m = e.target.dataset.m; if (!m) return;
    if (m === "cancel") return closeModal();
    if (m === "change") { closeModal(); await pickProject(); return exportDialog(); }
    const v = {}; $$("#modal [data-k]").forEach((i) => (v[i.dataset.k] = i.type === "checkbox" ? i.checked : i.value.trim()));
    // Settings typed here become the tree's.
    const before = snapshot();
    P.treeFile = v.treeFile; P.treeId = v.treeId; P.techDir = v.techDir;
    const plan = await run(true);
    if (plan.error) { P = M.parse(before); return toast(plan.error, true); }
    // Record each tech's file first, so the exported .detree knows them.
    for (const t of P.techs) t.file = plan.files[t.key] || t.file;
    const res = await run(false, { deleteStale: !!v.deleteStale, setFactionTree: !!v.setFactionTree, designer: snapshot() });
    if (res.error) { P = M.parse(before); renderAll(); return toast(res.error, true); }
    if (snapshot() !== before) { pushUndo(before); markDirty(); }
    closeModal(); await rescan(false); renderAll();
    modal(`<h3>Exported</h3><p class="note">${res.written.length} file(s) written under Content/assets${res.deleted.length ? `, ${res.deleted.length} deleted` : ""}${res.settings ? `; ${esc(res.settings)} now points factions at this tree` : ""}.</p>` +
      `<div class="box">${res.written.map((f) => `<div>${esc(f)}</div>`).join("")}${res.deleted.map((f) => `<div style="color:#ff9d9a">deleted ${esc(f)}</div>`).join("")}</div>` +
      (res.stale.length ? `<p class="note">${res.stale.length} old tech file(s) were left in place.</p>` : "") +
      `<p class="note">Open or refocus the project in Hyperborea: new assets get their .hbid when the editor scans them. In game, the Research tab (de_research) shows the tree.</p>` +
      `<div class="btns"><button data-m="show">Show in folder</button><button class="primary" data-m="ok">Done</button></div>`);
    $("#modal").onclick = (e2) => { if (e2.target.dataset.m === "show") NATIVE.showItem(res.treePath); if (e2.target.dataset.m) closeModal(); };
  };
}

// ---------------------------------------------------------------- toolbar & keys
document.addEventListener("click", (e) => {
  const s = e.target.closest("[data-sector]"); if (s) { if (s.dataset.sector !== UI.sector) showSector(s.dataset.sector); return; }
  const d = e.target.closest("[data-dir]"); if (d) { change(() => { P.direction = d.dataset.dir; }); return; }
  if (e.target.closest("#probBar")) { UI.probOpen = !UI.probOpen; renderProblems(); return; }
  const pr = e.target.closest("[data-prob]");
  if (pr) { const p = renderProblems.list[+pr.dataset.prob]; const t = p && tech(p.keys[0]); if (t) { UI.sector = t.sector; select(p.keys.filter((k) => tech(k).sector === t.sector)); centreOn(t); } return; }
  const b = e.target.closest("[data-act]"); if (!b || b.disabled) return;
  ({
    new: newTree, open, save: () => save(false), saveas: () => save(true), undo: doUndo, redo: doRedo, import: importDialog, export: exportDialog, help,
    branchTemplate, addSector, frame: () => frame(), addTech: () => { const r = wrap.getBoundingClientRect(), w = toWorld(r.left + r.width / 2, r.top + r.height / 2); addTechAt(w.x - W / 2, w.y - H / 2); },
    layout: () => change(() => M.autoLayout(P, UI.sector, UI.sel.size > 1 ? new Set(UI.sel) : null)),
    mutexMode: () => setMutexMode(!UI.mutexMode),
  }[b.dataset.act] || (() => {}))();
});
$("#filter").addEventListener("input", (e) => { UI.filter = e.target.value; renderCanvas(); });
document.addEventListener("keydown", (e) => {
  if (!$("#modalBack").classList.contains("hidden")) { if (e.key === "Escape") closeModal(); return; }
  const typing = e.target.matches("input,textarea,select");
  const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (ctrl && k === "s") { e.preventDefault(); return save(e.shiftKey); }
  if (ctrl && k === "o") { e.preventDefault(); return open(); }
  if (ctrl && k === "e") { e.preventDefault(); return exportDialog(); }
  if (typing) { if (e.key === "Escape") e.target.blur(); return; }
  if (ctrl && k === "z") { e.preventDefault(); return e.shiftKey ? doRedo() : doUndo(); }
  if (ctrl && k === "y") { e.preventDefault(); return doRedo(); }
  if (ctrl && k === "a") { e.preventDefault(); return select(inSector().map((t) => t.key)); }
  if (ctrl && k === "d") { e.preventDefault(); return duplicateSelection(); }
  if (ctrl) return;
  if (e.key === " ") { spaceDown = true; e.preventDefault(); return; }
  if (e.key === "Delete" || e.key === "Backspace") return deleteSelection();
  if (e.key === "Escape") { hideCtx(); if (UI.mutexMode) return setMutexMode(false); UI.sel = new Set(); UI.selEdge = null; return renderAll(); }
  if (k === "m") return setMutexMode(!UI.mutexMode);
  if (k === "n") return $("[data-act=addTech]").click();
  if (k === "l") return change(() => M.autoLayout(P, UI.sector, UI.sel.size > 1 ? new Set(UI.sel) : null));
  if (k === "f") return frame();
  if (e.key === "?") return help();
  if (/^[1-9]$/.test(e.key) && P.sectors[+e.key - 1]) { showSector(P.sectors[+e.key - 1]); return; }
  const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
  if (arrows && UI.sel.size) { e.preventDefault(); const g = (P.grid || 10) * (e.shiftKey ? 5 : 1); change(() => UI.sel.forEach((s) => { const t = tech(s); t.x += arrows[0] * g; t.y += arrows[1] * g; }), { keepInspector: true }); }
});
document.addEventListener("keyup", (e) => { if (e.key === " ") spaceDown = false; });
window.addEventListener("resize", applyView);

// ---------------------------------------------------------------- start
(async function start() {
  try {
    const s = JSON.parse(localStorage.getItem("session") || "null");
    if (s && s.P) { P = M.parse(s.P); UI.filePath = s.filePath || null; UI.sector = s.sector || UI.sector; if (s.view) UI.view = s.view; UI.dirty = !!s.dirty; NATIVE && NATIVE.setDirty(UI.dirty); }
  } catch (e) { P = M.newProject(); }
  renderAll();
  if (!localStorage.getItem("session")) frame();
  if (NATIVE) {
    UI.project = localStorage.getItem("hbProject") || (await NATIVE.hbGuess());
    if (UI.project) await rescan(false);
  }
})();
// For the DevTools console and tests.
window.RD = { UI, get P() { return P; }, rescan, M };
