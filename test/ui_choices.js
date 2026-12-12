// Drives the real app (Electron + Playwright): mutually exclusive techs (M tool, ✕ lines) and "Any one of" groups.
// node test/ui_choices.js [screenshot dir]
const { _electron: electron } = require("playwright");
const fs = require("fs"), path = require("path"), os = require("os");
(async () => {
  const shots = process.argv[2] || path.join(__dirname, "shots"); fs.mkdirSync(shots, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rd-uic-"));
  const app = await electron.launch({ executablePath: require("electron"), args: [path.resolve(__dirname, ".."), "--user-data-dir=" + path.join(tmp, "_ud")] });
  const w = await app.firstWindow(); const errs = [];
  w.on("pageerror", (e) => errs.push(e.message)); w.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 950));
  await w.waitForTimeout(800);
  await w.evaluate(() => { localStorage.clear(); });
  const shot = async (n) => { await w.waitForTimeout(300); await w.screenshot({ path: path.join(shots, n + ".png") }); };
  const fail = (m) => { console.error("FAIL:", m); process.exitCode = 1; };

  // A branch whose specialisations are mutually exclusive.
  await w.evaluate(() => RD.UI.sector = RD.P.sectors[0]);
  await w.click("[data-act=branchTemplate]").catch(async () => w.evaluate(() => document.querySelector("[data-act=branchTemplate]") || null));
  if (!(await w.$("#modal [data-k=branch]"))) await w.evaluate(() => { const b = document.createElement("button"); b.dataset.act = "branchTemplate"; document.body.append(b); b.click(); });
  await w.fill("#modal [data-k=branch]", "Refinery");
  await w.check("#modal [data-k=exclusiveSpecs]");
  await w.click("#modal [data-m=ok]");
  await w.keyboard.press("Escape"); await w.keyboard.press("f");
  const lines = await w.$$eval("#edges path.mx", (x) => x.length);
  if (lines !== 3) fail(`expected 3 exclusive lines between 3 specialisations, got ${lines}`);
  await shot("c1_exclusive_specs");

  // The end tech's inspector: one "Any one of" group with the three specialisations.
  const endKey = await w.evaluate(() => RD.P.techs.find((t) => t.kind === "end").key);
  await w.click(`.node[data-key="${endKey}"]`);
  const hds = await w.$$eval("#insp .pgroup .hd", (x) => x.map((e) => e.textContent));
  if (JSON.stringify(hds) !== JSON.stringify(["Any one of"])) fail("end groups: " + JSON.stringify(hds));
  await shot("c2_end_any_one_of");

  // M tool: the entry and a general tech exclude each other; then remove it from the inspector.
  const [k1, k2] = await w.evaluate(() => RD.P.techs.filter((t) => t.kind === "general" || t.kind === "entry").map((t) => t.key));
  await w.keyboard.press("m");
  await w.click(`.node[data-key="${k1}"]`); await w.click(`.node[data-key="${k2}"]`);
  const linked = await w.evaluate(([a, b]) => { const A = RD.P.techs.find((t) => t.key === a), B = RD.P.techs.find((t) => t.key === b); return A.mutex.includes(b) && B.mutex.includes(a); }, [k1, k2]);
  if (!linked) fail("M tool didn't link them both ways");
  await w.keyboard.press("Escape");
  await w.click(`.node[data-key="${k1}"]`);
  await w.click(`#insp [data-rmmutex="${k2}"]`);
  if (await w.evaluate(([a, b]) => RD.P.techs.find((t) => t.key === a).mutex.includes(b), [k1, k2])) fail("inspector didn't remove the exclusion");

  // "+ or…": the step requires the general tech; add the entry as an alternative -> "Any one of".
  const stepKey = await w.evaluate(() => RD.P.techs.find((t) => t.kind === "step").key);
  await w.click(`.node[data-key="${stepKey}"]`);
  const sel = await w.$("#insp select[data-addalt]");
  await sel.selectOption(k1);
  const g2 = await w.$$eval("#insp .pgroup .hd", (x) => x.map((e) => e.textContent));
  if (JSON.stringify(g2) !== JSON.stringify(["Any one of"])) fail("step groups after + or…: " + JSON.stringify(g2));
  const dotted = await w.$$eval("#edges path.e.any", (x) => x.length);
  if (dotted < 2) fail("one-of links not drawn dotted: " + dotted);
  await shot("c3_step_or_group");
  // Levels: give the step's general prerequisite (Refinery 3) three levels; the step (which requires it) picks level 2 from the chip.
  const genKey = await w.evaluate((s) => RD.P.techs.find((t) => t.key === s).prereqs.find((k) => RD.P.techs.find((x) => x.key === k).kind === "general"), stepKey);
  await w.click(`.node[data-key="${genKey}"]`);
  await w.fill("#insp [data-f=levels]", "3"); await w.press("#insp [data-f=levels]", "Tab");
  await w.click(`.node[data-key="${stepKey}"]`);
  const pick = await w.$(`#insp select[data-prelv]`);
  if (!pick) fail("no level picker on a prerequisite with levels");
  else {
    await pick.click(); await w.keyboard.press("Escape"); // clicking it mustn't jump to that tech
    if (await w.evaluate(() => [...RD.UI.sel][0]) !== stepKey) fail("clicking the level picker changed the selection");
    await pick.selectOption("2");
    const lv = await w.evaluate(([s, g]) => RD.M.prereqLevel(RD.P, RD.P.techs.find((t) => t.key === s), g), [stepKey, await w.evaluate(() => document.querySelector("#insp select[data-prelv]").dataset.prelv)]);
    if (lv !== 2) fail("level not set: " + lv);
    const label = await w.$$eval("#edges text.lvt", (x) => x.map((e) => e.textContent));
    if (!label.includes("Lv 2")) fail("no Lv 2 label on the link: " + JSON.stringify(label));
  }
  await shot("c4_prereq_level");
  const probs = await w.evaluate(() => document.querySelector("#probBar").textContent);
  console.log("problems bar:", probs);
  if (errs.length) fail("page errors: " + errs.join(" | "));
  await app.close();
  console.log(process.exitCode ? "UI CHOICES FAILED" : "UI CHOICES OK", "shots:", shots);
})().catch((e) => { console.error(e); process.exit(1); });
