// Drives the real app (Electron + Playwright) against a copy of the project: import, template, edit, link, export.
// npm i --no-save playwright && node test/ui.js [screenshot dir]
const { _electron: electron } = require("playwright");
const fs = require("fs"), path = require("path"), os = require("os");
const hb = require("../hyperborea");
(async () => {
  const shots = process.argv[2] || path.join(__dirname, "shots"); fs.mkdirSync(shots, { recursive: true });
  const src = hb.guessProject(__dirname);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rd-ui-"));
  const copy = (rel) => fs.cpSync(path.join(src, rel), path.join(tmp, rel), { recursive: true });
  copy(fs.readdirSync(src).find((f) => f.endsWith(".hbproject")));
  for (const rel of ["Config", "Content/assets/data/Research", "Content/assets/data/Colony_Management", "Content/assets/ue/Ui/Uis/Icons"]) copy(rel);
  const app = await electron.launch({ executablePath: require("electron"), args: [path.resolve(__dirname, ".."), "--user-data-dir=" + path.join(tmp, "_ud")] });
  const w = await app.firstWindow(); const errs = [];
  w.on("pageerror", (e) => errs.push(e.message)); w.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await w.setViewportSize({ width: 1600, height: 900 }).catch(() => {});
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 950));
  await w.waitForTimeout(800);
  await w.evaluate(async (p) => { localStorage.clear(); RD.UI.project = p; await RD.rescan(false); }, tmp);
  const shot = async (n) => { await w.waitForTimeout(250); await w.screenshot({ path: path.join(shots, n + ".png") }); };

  // Import the game's tree.
  await w.click("[data-act=import]");
  await w.click("#modal [data-tree]");
  await w.waitForTimeout(400);
  console.log("imported:", await w.evaluate(() => [RD.P.techs.length, RD.P.direction, RD.UI.sector, document.querySelector("#probBar").textContent]));
  await shot("1_imported");
  // Switch to left-to-right like the mockup and auto-layout.
  await w.click("#dir [data-dir=LR]"); await w.keyboard.press("l"); await w.keyboard.press("f");
  await shot("2_layout_lr");

  // Civic: a branch from the template.
  // (the game's tree may have its own sectors: add one then)
  if (!(await w.locator("#sectors [data-sector=Civic]").count())) {
    await w.click("#sectors [data-act=addSector]"); await w.fill("#modal [data-k=name]", "Civic"); await w.click("#modal [data-m=ok]");
  }
  await w.click("#sectors [data-sector=Civic]");
  await w.click("#empty [data-act=branchTemplate]");
  await w.fill("#modal [data-k=branch]", "Administration");
  await w.fill("#modal [data-k=tierNames]", "Clerical Offices, Census Bureau, Registry Halls");
  await w.fill("#modal [data-k=stepName]", "Bureaucratic Doctrine");
  await w.fill("#modal [data-k=specs]", "Governance\nArchives\nPropaganda");
  await w.fill("#modal [data-k=endName]", "Tier 5");
  await w.click("#modal [data-m=ok]");
  await w.waitForTimeout(300);
  // Edit one: name, cost, a modifier.
  await shot("3a_after_template");
  console.log("after template:", await w.evaluate(() => [RD.P.techs.length, RD.UI.sector, RD.UI.sel.size, document.querySelector("#modalBack").className, document.querySelector("#toast").textContent]));
  const node = w.locator(".node", { hasText: "Census Bureau" });
  await node.click();
  await w.waitForSelector("#fName", { timeout: 4000 }).catch(async () => { await shot("3b_fail"); console.log("insp:", await w.evaluate(() => [RD.UI.sel.size, document.querySelector("#insp").textContent.slice(0, 200)])); });
  await w.fill("#fName", "Census Bureau II"); await w.press("#fName", "Tab");
  await w.fill("#insp [data-f=cost]", "120"); await w.press("#insp [data-f=cost]", "Tab");
  await w.click("[data-iact=addMod]");
  await w.selectOption("#insp [data-mod='0'] [data-f=TargetResource]", { index: 1 });
  // Modifiers v2: a second row by type, a demand cut; the header shows the resolved key and effect live.
  await w.click("[data-iact=addMod]");
  await w.selectOption("#insp [data-mod='1'] [data-f=TypePick]", "global_$Resource$_demand");
  await w.selectOption("#insp [data-mod='1'] [data-f=TargetResource]", { index: 2 });
  await w.fill("#insp [data-mod='1'] [data-f=Value]", "-0.05"); await w.press("#insp [data-mod='1'] [data-f=Value]", "Tab");
  // Any type: one the game doesn't evaluate yet, a yes/no permission, and a custom key.
  await w.click("[data-iact=addMod]");
  await w.selectOption("#insp [data-mod='2'] [data-f=TypePick]", "global_stability");
  await w.fill("#insp [data-mod='2'] [data-f=Value]", "5"); await w.press("#insp [data-mod='2'] [data-f=Value]", "Tab");
  await w.click("[data-iact=addMod]");
  await w.selectOption("#insp [data-mod='3'] [data-f=TypePick]", "allow_colony_charter");
  await w.click("[data-iact=addMod]");
  await w.selectOption("#insp [data-mod='4'] [data-f=TypePick]", "__custom");
  await w.fill("#insp [data-mod='4'] [data-f=Type]", "global_derelict_salvage_yield"); await w.press("#insp [data-mod='4'] [data-f=Type]", "Tab");
  await w.waitForTimeout(100);
  console.log("mod headers:", JSON.stringify(await w.evaluate(() => [...document.querySelectorAll("#insp .modkey")].map((e) => e.textContent))));
  console.log("mod channels:", await w.evaluate(() => RD.P.techs.find((t) => t.name === "Census Bureau II").mods.map((m) => m.Channel)));
  await shot("3_civic_template_inspector");
  // Link by dragging the entry tech's handle onto the branch end, then undo it.
  const from = w.locator(".node", { hasText: "Administration" }).first(), to = w.locator(".node", { hasText: "Tier 5" });
  await from.hover(); const pb = await from.locator(".port").boundingBox(), tb = await to.boundingBox();
  await w.mouse.move(pb.x + 6, pb.y + 6); await w.mouse.down(); await w.mouse.move(tb.x + 40, tb.y + 20, { steps: 8 }); await w.mouse.up();
  console.log("end prereqs after link:", await w.evaluate(() => RD.P.techs.find((t) => t.name === "Tier 5").prereqs.length));
  await w.keyboard.press("Control+z");
  console.log("after undo:", await w.evaluate(() => RD.P.techs.find((t) => t.name === "Tier 5").prereqs.length));
  // Drag a node.
  const nb = await node.boundingBox();
  await w.mouse.move(nb.x + 60, nb.y + 25); await w.mouse.down(); await w.mouse.move(nb.x + 60, nb.y + 125, { steps: 6 }); await w.mouse.up();
  console.log("moved:", await w.evaluate(() => { const t = RD.P.techs.find((t) => t.name === "Census Bureau II"); return [t.x, t.y]; }));
  await w.keyboard.press("Control+z");

  // Export.
  await w.click("[data-act=export]");
  await w.waitForTimeout(400);
  await shot("4_export_dialog");
  await w.click("#modal [data-m=ok]");
  await w.waitForTimeout(500);
  await shot("5_exported");
  const tree = hb.readHbdata(path.join(tmp, "Content/assets/data/Research/DA_TechTree_Default.hbdata")).data;
  const settings = fs.readFileSync(path.join(tmp, "Config/Settings/DE.DEGameModeSettings.json"), "utf8");
  console.log("tree on disk:", tree.Techs.length, "techs; settings:", settings.trim().replace(/\s+/g, " "));
  const census = tree.Techs.map((f) => hb.readHbdata(path.join(tmp, "Content/assets", f)).data).find((d) => d.Name === "Census Bureau II");
  console.log("census tech:", JSON.stringify(census));
  await w.click("#modal [data-m=ok]");
  // Re-import: designer data comes back.
  await w.click("[data-act=import]"); await w.click("#modal [data-tree]");
  if (await w.locator("#modal [data-m=ok]").count()) await w.click("#modal [data-m=ok]"); // discard prompt
  await w.waitForTimeout(400);
  console.log("reimported:", await w.evaluate(() => [RD.P.techs.length, RD.P.direction, RD.P.techs.filter((t) => t.kind === "spec").length]));
  await w.click("#sectors [data-sector=Civic]"); await shot("6_reimported_civic");
  console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : "no page errors");
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
