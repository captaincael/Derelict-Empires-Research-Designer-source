// Choices: exclusive groups and one-of prerequisites, from the model through export to what the game reads back.
// node test/choices.js [project dir]   (default: the project next to the tool)
const fs = require("fs"), path = require("path"), os = require("os"), vm = require("vm"), assert = require("assert");
const hb = require("../hyperborea");
const ctx = { window: {}, console }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../app/js/model.js"), "utf8"), ctx);
const M = ctx.window.Model;
// Arrays from the model's context have another realm's prototype: compare as JSON.
const eqv = (a, b) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

const src = hb.resolveProject(process.argv[2]) || hb.guessProject(__dirname);
assert(src, "no Hyperborea project found");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rd-choices-"));
fs.cpSync(path.join(src, fs.readdirSync(src).find((f) => f.endsWith(".hbproject"))), path.join(tmp, fs.readdirSync(src).find((f) => f.endsWith(".hbproject"))));
fs.mkdirSync(path.join(tmp, "Content/assets/data/Research"), { recursive: true });
fs.mkdirSync(path.join(tmp, "Config/Settings"), { recursive: true });

// The branch template's choice: mutually exclusive specialisations, and an end that needs any one of them.
const P = M.newProject();
const made = M.addBranchTemplate(P, { sector: "Economic", branch: "Refinery", entryName: "", generalTiers: 1, tierNames: [], step: true, stepName: "",
  specs: ["Smelting", "Plating", "Alloys"], exclusiveSpecs: true, end: true, endName: "", baseCost: 40, growth: 1.5 });
const specs = made.filter((t) => t.kind === "spec"), end = made.find((t) => t.kind === "end"), step = made.find((t) => t.kind === "step");
const keysOf = (ts) => ts.map((t) => t.key).sort();
assert.strictEqual(specs.length, 3);
for (const a of specs) eqv([...a.mutex].sort(), keysOf(specs.filter((b) => b !== a))); // each excludes the other two
eqv(M.prereqGroups(end).map((g) => [g.any, [...g.keys].sort()]), [[true, keysOf(specs)]]);
assert.strictEqual(M.validate(P).filter((p) => p.level === "error").length, 0, JSON.stringify(M.validate(P)));
const plain = M.addBranchTemplate(P, { sector: "Military", branch: "Guns", entryName: "", generalTiers: 0, tierNames: [], step: false, stepName: "",
  specs: ["A", "B"], end: true, endName: "", baseCost: 40, growth: 1.5 });
assert(plain.every((t) => !t.mutex.length && !Object.keys(t.orGroup).length));

// Groups, as in Volksgeist: a required prerequisite becomes "Any one of" when an alternative is added; two groups.
const gEnd = plain.find((t) => t.kind === "end"), [ga, gb] = plain.filter((t) => t.kind === "spec");
eqv(M.prereqGroups(gEnd).map((g) => g.any), [false, false]); // requires A, requires B
M.addAlternative(gEnd, ga.key, specs[0].key); // (A or Smelting), B
eqv(M.prereqGroups(gEnd).map((g) => [g.any, g.keys.length]), [[true, 2], [false, 1]]);
M.addAlternative(gEnd, gb.key, specs[1].key); // (A or Smelting), (B or Plating)
const sp = M.prereqSplit(gEnd);
eqv(sp.all, []); eqv(sp.groups.map((g) => [...g].sort()), [[ga.key, specs[0].key].sort(), [gb.key, specs[1].key].sort()]);
M.makeRequired(gEnd, specs[1].key); // its group is left with B alone: plain required again
eqv(M.prereqSplit(gEnd).all, [gb.key, specs[1].key]); assert.strictEqual(M.prereqSplit(gEnd).groups.length, 1);

// Validation: requiring two mutually exclusive techs can never be met; a one-of group of them is fine.
M.makeRequired(end, specs[0].key); M.makeRequired(end, specs[1].key); M.makeRequired(end, specs[2].key);
assert(M.validate(P).some((p) => p.level === "error" && /mutually exclusive/.test(p.msg)), "requiring two exclusive techs is an error");
M.addAlternative(end, specs[0].key, specs[1].key); M.addAlternative(end, specs[0].key, specs[2].key);
assert.strictEqual(M.validate(P).filter((p) => p.level === "error").length, 0);
// Mutual exclusion is kept both ways; normalize repairs a one-sided link.
M.setMutex(P, step.key, ga.key, true); assert(step.mutex.includes(ga.key) && ga.mutex.includes(step.key));
M.setMutex(P, step.key, ga.key, false); assert(!step.mutex.includes(ga.key) && !ga.mutex.includes(step.key));
const one = M.parse(JSON.stringify(Object.assign(M.clone(P), { techs: P.techs.map((t) => t.key === step.key ? Object.assign(M.clone(t), { mutex: [ga.key] }) : t) })));
assert(one.techs.find((t) => t.key === ga.key).mutex.includes(step.key), "one-sided link repaired");
// A v0.7 file: exclusive groups and one-of (anyPre) prerequisites convert.
const old = M.parse(JSON.stringify({ format: "de-research", version: 1, techs: [
  { key: "a", techId: "A", name: "A" }, { key: "b", techId: "B", name: "B", exclusive: "X" }, { key: "c", techId: "C", name: "C", exclusive: "x" },
  { key: "d", techId: "D", name: "D", prereqs: ["a", "b", "c"], anyPre: ["b", "c"] }] }));
const ob = old.techs.find((t) => t.key === "b"), od = old.techs.find((t) => t.key === "d");
eqv(ob.mutex, ["c"]); eqv(M.prereqSplit(od).all, ["a"]); eqv(M.prereqSplit(od).groups, [["b", "c"]]);
assert(!("exclusive" in ob) && !("anyPre" in od));

// Export: Prerequisites the required ones, AnyOfPrerequisites(+Groups) the one-of ones, MutuallyExclusive the links.
const g = M.toGame(P), ge = g.find((x) => x.key === gEnd.key);
eqv(ge.prereqKeys, [gb.key, specs[1].key]); eqv(ge.anyPrereqKeys, [ga.key, specs[0].key]); eqv(ge.anyPrereqGroups, [0, 0]);
const o = { project: tmp, treeFile: P.treeFile, treeId: P.treeId, techDir: P.techDir, sectors: P.sectors, techs: g, icons: {}, sourceName: "choices.detree" };
const dry = hb.exportTree({ ...o, dryRun: true }); assert(dry.ok, dry.error);
for (const t of P.techs) t.file = dry.files[t.key];
const out = hb.exportTree({ ...o, techs: M.toGame(P), designer: M.serialize(P) }); assert(out.ok, out.error);
const read = (t) => hb.readHbdata(path.join(tmp, "Content/assets", t.file)).data;
const endDisk = read(end);
eqv(endDisk.Prerequisites, []);
eqv([...endDisk.AnyOfPrerequisites].sort(), specs.map((t) => t.file).sort());
assert(!("AnyOfPrerequisiteGroups" in endDisk), "one group: no group numbers written");
eqv([...read(specs[0]).MutuallyExclusive].sort(), [specs[1].file, specs[2].file].sort());
eqv(read(specs[0]).Prerequisites, [step.file]);
assert(!("AnyOfPrerequisites" in read(step)) && !("MutuallyExclusive" in read(step)) && !("ExclusiveGroup" in read(step)), "unused fields not written");
// Two groups: group numbers written.
const gDisk = read(gEnd);
eqv(gDisk.AnyOfPrerequisites, [ga.file, specs[0].file]); assert(!("AnyOfPrerequisiteGroups" in gDisk));
M.addAlternative(gEnd, gb.key, specs[2].key);
const two = M.toGame(P).find((x) => x.key === gEnd.key);
eqv(two.anyPrereqGroups, [0, 0, 1, 1]);

// Required levels: a prerequisite with levels can be required at a higher level (only written when above 1).
step.levels = 3; M.fixLevels(step);
M.setPrereqLevel(specs[0], step.key, 2);
assert.strictEqual(M.prereqLevel(P, specs[0], step.key), 2);
M.setPrereqLevel(specs[1], step.key, 9); // more than it has: warned, exported as its last level
assert(M.validate(P).some((p) => p.level === "warn" && /level 9/.test(p.msg)));
eqv(M.toGame(P).find((x) => x.key === specs[1].key).prereqLevels, [3]);
M.setPrereqLevel(specs[1], step.key, 1); assert(!(step.key in specs[1].preLevel), "level 1 isn't stored");
M.addAlternative(gEnd, ga.key, step.key); M.setPrereqLevel(gEnd, step.key, 3);
const lvOut = hb.exportTree({ ...o, techs: M.toGame(P), designer: M.serialize(P) }); assert(lvOut.ok, lvOut.error);
eqv(read(specs[0]).PrerequisiteLevels, [2]);
assert(!("PrerequisiteLevels" in read(specs[2])), "no levels above 1: not written");
const gl = read(gEnd);
eqv(gl.AnyOfPrerequisiteLevels, gl.AnyOfPrerequisites.map((f) => (f === step.file ? 3 : 1)));

// Import again from the game files alone: the groups and links come back.
const back = M.fromGame(hb.importTree(tmp, P.treeFile));
const endBack = back.techs.find((t) => t.file === end.file);
eqv(M.prereqGroups(endBack).map((x) => [x.any, x.keys.length]), [[true, 3]]);
eqv(back.techs.find((t) => t.file === specs[1].file).mutex.length, 2);
const gBack = back.techs.find((t) => t.file === gEnd.file);
eqv(M.prereqGroups(gBack).map((x) => [x.any, x.keys.length]), [[false, 1], [true, 3], [true, 2]]); // required ones first; (A or Smelting or the step), (B or C)
assert.strictEqual(M.prereqLevel(back, back.techs.find((t) => t.file === specs[0].file), back.techs.find((t) => t.file === step.file).key), 2);
assert.strictEqual(M.prereqLevel(back, back.techs.find((t) => t.file === gEnd.file), back.techs.find((t) => t.file === step.file).key), 3);
console.log("CHOICES OK");
fs.rmSync(tmp, { recursive: true, force: true });
