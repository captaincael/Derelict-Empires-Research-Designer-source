# Derelict Empires Research Designer (source, v0.9)

Desktop editor for the research tree / tech canvas of *Derelict Empires*. It exports straight into the
Hyperborea project as the game's own data assets. Electron app; the editor itself is plain HTML/CSS/JS with no
build step, like the Cartographer.

## Run from source

    npm install
    npm start

## Build the Windows .exe

    npm run build-win

The portable app goes to `dist/Derelict Empires Research Designer-win32-x64/`.

    npm run release                                 (that, zipped)
    npm run release -- --publish --notes notes.md   (and published on GitHub, where the Tool Manager installs it from:
                                                     bump the version in package.json, commit and push first)

## Using it

- **Sectors**: tabs along the top (keys 1-9), one research tab each in game, in the same order. A new tree starts with
  Economic, Civic and Military; **+** adds a sector, double-click a tab to rename it, right-click it to move it left or
  right or delete it (with its techs and branches; one undo step). The tree inspector (nothing selected) lists them
  too. Names are free text; the game compares them ignoring case, and "None" isn't allowed. Each sector has branches
  (left panel).
- **+ Branch** builds the chain from the Economic sector chart: entry → general tiers → step → specialisations
  → branch end, with costs that grow per tier. Everything stays editable afterwards.
- **Canvas**: double-click to add a tech. Drag a node's ● handle onto another tech to make it a prerequisite.
  Click a link and press Del (or right-click it) to remove it. Drag on empty space to box-select. Right/middle
  drag or Space+drag pans, the wheel zooms. **L** auto-lays out the selection (or the sector), **F** frames it,
  and → / ↓ switches between left-to-right and top-to-bottom.
- **Levels**: set *Levels* above 1 and the tech is researched one level at a time in game (Lv 1/6 .. 6/6). Each level
  has its own RP cost (*Fill* grows them from level 1 by a factor), and each modifier has a value per level: the
  **total** at that level, not what the level adds. The game raises the modifier it granted at level 1 to each new
  level's total. Example: +0.05 metals output at level 1 up to +0.5 at level 6: set L1 0.05 and L6 0.5, then **Even
  steps** (0.05, 0.14, 0.23, 0.32, 0.41, 0.5). A new leveled modifier starts with each level adding the level-1 value.
  The node shows the RP for all levels (835 ×6). Prerequisites only need level 1.
- **Choices** (as in Volksgeist Lab's focus trees):
  - **Mutually exclusive**: press **M** (or the *✕ Exclusive* button) and click two techs; or select several and
    right-click, *Make mutually exclusive*; or use the inspector's *Mutually exclusive with*. Drawn as a red ✕ line.
    Once either is researched in game, the other is locked for good (shown red, "Ruled out by a choice").
  - **Prerequisite groups**: each group is *Requires* (one tech) or *Any one of* (several), and every group must be
    met. *+ or…* on a group adds an alternative (a *Requires* group becomes *Any one of*); ↑ on a chip takes it back out.
    One-of links are drawn dotted purple. Dragging a link makes a plain *Requires*.
  - **Required level**: a prerequisite that has levels gets a *Lv* picker on its chip: the level it must reach
    (default 1). The link is labelled *Lv 2* etc. Exported as PrerequisiteLevels / AnyOfPrerequisiteLevels.
  - The branch template's *Specialisations are mutually exclusive* option sets both up: exclusive specialisations,
    and a branch end that needs any one of them. Validation flags a tech that requires two mutually exclusive techs.
- **Inspector**: name, TechId, description, sector, branch, cost, icon (a project PNG, or upload one), the
  prerequisites, and granted modifiers. It also lists the buildings whose building-tree node lists this TechId in
  RequiredTechs.
- **Unlocks buildings**: tick it in the inspector's *Buildings* section and add the buildings (from the project's
  scan, by category) that researching the tech lets the faction build. In game, a building any tech in the faction's
  tree lists can't be built or upgraded to until one of those techs is researched (level 1 is enough); buildings no
  tech lists aren't gated. The node's subtitle shows "builds …". Unticking keeps the list in the `.detree` but exports
  none. Exported as UnlocksBuildings. Validation warns when it's ticked with no buildings and notes a building several
  techs unlock (any one of them will do).
- **Modifiers (Modifiers v2)**: grant any modifier type. Pick one from the catalogue (Economy, Colony, Research,
  Territory, Ships, Army, Diplomacy, Government) or choose **Custom key…** and type your own (`lowercase_snake`, with
  `$Resource$` for a per-resource type). Each row shows the key it resolves to (`global_metals_output`), its effect
  (+10%, +5, yes; green when good) and whether the game evaluates it today (● in game) or carries it by name
  (○ by name). Percent types take 0.10 = +10%, flat types an amount, permissions yes/no. A tech is a Technology
  source, so the channel isn't chosen: everything goes into Technology, and older files with another channel are
  flagged and exported into Technology.
- **Problems bar** (bottom): duplicate or missing TechIds, prerequisite loops, overlapping nodes, modifiers with
  no target or resource. Export is blocked while there are errors.
- Ctrl+Z / Ctrl+Y undo and redo. Ctrl+S saves a `.detree` (JSON). The last session is restored on launch.

## Export to game

**Export to game** finds the Hyperborea project next to the tool (or asks for it) and writes, under
`Content/assets`:

| File | What |
|---|---|
| `data/Research/Techs/DA_Tech_<TechId>.hbdata` | one `DE::Tech` per tech (`Source/Derelict_Empires/Research/Tech.h`); prerequisites are the other techs' files; a tech with levels has `MaxLevel`, `LevelCosts` and per-modifier `LevelValues` (others don't, and the game reads them as 1 level); the canvas position goes in `TreeX`, `TreeY`; each granted modifier carries its `Type` key, and types the game doesn't evaluate yet have `Target` None |
| `data/Research/DA_TechTree_Default.hbdata` | the `DE::TechTree` listing them and its `Sectors` in tab order (path and tree `Id` can be changed) |
| `data/Research/DA_TechTree_Default.detree` | the designer's own data (kinds, tiers, branch order, uploaded icons), so importing restores everything; the game ignores it |
| `data/Research/Icons/*.png` | uploaded icons |

Optionally it sets `FactionTechTree` in `Config/Settings/DE.DEGameModeSettings.json` so every faction uses the
tree. It never overwrites a file that isn't a tech or a tech tree. A tech keeps its file when renamed. Tech files
that the tree no longer uses are listed, and are deleted (with their `.hbid`) only if you tick the box. New
files get their `.hbid` the next time the Hyperborea editor scans the project.

**Import from game** loads any tech tree in the project, including files from before the game owned the types
(`DEData::DE_TechTreeAsset` / `DE_TechDataAsset`, with `TechId`, `DisplayName`, `GrantedModifiers` and
`TreeLayoutPosition`); exporting writes them as `DE::TechTree` / `DE::Tech`. Without a `.detree` beside it, kinds and tiers
are worked out from the graph and the layout direction from the positions. A tree that lists no `Sectors` (made
before v0.4) gets Economic, Civic and Military, plus any other sector its techs name.

*Kind* and *tier* exist only in the designer (colours and subtitles). The game reads Id (the TechId), Name,
Description, Icon, Sector, Branch, Cost, Prerequisites, Modifiers and TreeX / TreeY, and the tree's
Sectors; AnyOfPrerequisites (+ AnyOfPrerequisiteGroups), the required levels and MutuallyExclusive only when a tech uses them (they need the game
build with `Research/Research.h`: `prerequisitesMet`, `exclusiveChoiceMade`). Custom sectors need the game build that reads `Sector` as a name (`Research/Research.h`: `treeSectors`).

## Layout

| File | What it does |
|---|---|
| `main.js` | Electron main process: window, file dialogs, unsaved-changes prompt |
| `hyperborea.js` | Project side: scan (trees, resources, icons, building tech needs), import and export |
| `preload.js` | Safe bridge (`window.native`) between the page and the main process |
| `app/js/model.js` | Project model, `.detree` format, game asset conversion, validation, auto-layout, branch template |
| `app/js/app.js` | Controller: canvas, inspector, branches, problems, dialogs |
| `test/export.js` | Round trip against a temporary copy of the project (`npm test`) |
| `test/ui.js` | Drives the real app with Playwright (`npm i --no-save playwright`, then `node test/ui.js`) |
| `test/make_icon.js` | Draws `icon.png` / `icon.ico` |
