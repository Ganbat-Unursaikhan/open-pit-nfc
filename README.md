# Open Pit Project · NFC 3D web app

Interactive companion to the 3D-printed model of an open-pit coal mine (course "Open-pit mining technology", independent work 1 and 2). Hold a phone to one of the four NFC pads on the printed model and that pad's own page opens (`tag.html`): the process on the 3D model with its machines working, its technological schematic in 3D, then the team's calculations (tootsoo) with formulas, inputs, units and results, and links to the other three tags. The whole-mine app (`index.html`) shows every process on one model.

On screen the printed mine comes to life like the team's presentation model: dump trucks drive the printed roads, excavators load them, the dragline casts spoil and dozers push at the dump crest. The printed shape itself is never changed. Machines are drawn about twice their real size so they can be seen; the dragline is drawn at its real size so it fits on its printed pad.

Two ways to play with it:

- **Tap a machine** (truck, shovel, backhoe, dragline, dozer, drill, light tower or pole). A card says what it is, what it is doing right now (for example "Waiting in line at the excavator") and its numbers from the workbook, with a button to its stop. Trucks can be followed with the camera.
- **Try it** (top bar) has three sliders: time of day (the lights come on at dusk), number of dump trucks and truck speed. The trucks on screen change at once, and the trip time, fleet output and cost per m³ are worked out again with the formulas of the Dump truck selection sheet (DUMP SONGOLT, cells L59–L65). With the workbook's own inputs the app gets the workbook's own results; `tools/build_data.py` checks this every time it runs.

**Mining schematics in 3D** (`design.html`) walks through the six technological schematics (технологийн схем) of the team's AutoCAD drawing `il uurhai/tootsoo/op ashig.dwg`, one chapter per schematic: the digging and loading face passport (CAT 6040 + CAT 785C), dragline stripping with re-handling (CAT 8200), haul road lanes and width, sight distance over a crest, dumping on the internal dump, and the motor grader's work pattern. The camera is tied to the scroll position: first the section A-A stands in front of the model, then the plan lies on the ground seen from above, then the machines work in 3D on it. Between two cards the camera glides as far as the page has been scrolled and eases after it, the cards rise into focus, and between chapters the scene dips to the paper colour. Every model is built from the sheet's own lines (both are drawn at true size in millimetres), and each sheet opens full screen as a sharp, zoomable drawing. The stops link to their sheets, and `/open-pit-nfc/design`, `/open-pit-nfc/schematics` or `?tag=schematics` opens the walk-through.

- **Live site:** `https://ganbat-unursaikhan.github.io/open-pit-nfc/`
- **Schematics walk-through:** `https://ganbat-unursaikhan.github.io/open-pit-nfc/design.html` (one chapter per sheet: `#face`, `#dragline`, `#lanes`, `#sight`, `#dump`, `#grader`)
- **Tag links and deployment steps:** [NFC_LINKS.md](NFC_LINKS.md)

## Game

The mining game (three mini-games, controller or keyboard) is in [`game/`](game/):
https://ganbat-unursaikhan.github.io/open-pit-nfc/game/ ([PS5 browser check](https://ganbat-unursaikhan.github.io/open-pit-nfc/game/ps5-check.html)).

## What is in it

| Path | What it is |
|---|---|
| `index.html` | The page. Loads `app/app.js`, `app/app.css`, the model and the data. |
| `design.html` | The design walk-through. Loads `app/design.js`, `app/design.css`, `data/design.json` and the sheets. |
| `design/sheets/*.svg` | The six drawing sheets of `op ashig.dwg` as web drawings (metres; the two Excel tables pasted into the face sheet are redrawn from their embedded workbooks). |
| `data/design.json` | Per sheet: titles, regions and the geometry (sections, plan lines, routes, machine places) the 3D chapters are built from. |
| `app/app.js` | Built JavaScript (Three.js + app code, one file). Rebuild with `npm run build` after changing `src/`. |
| `app/app.css` | Styles. Mobile first; side panel on screens 900 px and wider. |
| `model/open-pit.glb` | The print model (143,720 triangles) in real metres, coloured like the print, split into 17 named zones. 430 KB (meshopt compressed). |
| `data/nodes.json` | All content: one entry per stop with its tag ID, pin position, camera view, zone (mesh) names, English text and every calculation with its workbook cell. |
| `data/scene.json` | Where the moving machines, truck lanes, light towers, lamp wires and LED frame sit, measured on the print STL. |
| `img/` | Team drawings (from the presentation), icons, social preview. |
| `tag.html` | One page per NFC tag (`tag.html?tag=dig-load` and so on): the model, the tag's schematic(s) borrowed from `design.html`, the calculations. Built from `src/tagpage.js` into `app/tagpage.js`. |
| `404.html` | Sends `/open-pit-nfc/<tag>` to the tag's page for the four NFC tags, else to `/open-pit-nfc/?tag=<tag>`. |
| `src/` | App source: `main.js` (routing, pins, sheet, Try-it panel, machine cards), `viewer.js` (3D, tapping, following), `world.js` (machines, lights, time of day), `ui.js` (cards), `router.js`, `format.js`; `design.js` (the schematics walk-through) and `machines.js` (its machines at true size); `tagpage.js` (the NFC tag pages). |
| `tools/build_data.py` | Rebuilds `data/nodes.json` from the workbook and re-checks every formula. |
| `tools/build_model.py` | Rebuilds `model/open-pit.glb` from the print STL. |
| `tools/build_scene.py` | Rebuilds `data/scene.json` from the print STL: truck lanes on the printed roads (clear of the light poles), machine and light positions. |
| `tools/build_design.py` | Rebuilds `design/sheets/*.svg` and `data/design.json` from `op ashig.dwg` (reads it with `tools/dwg_to_json.mjs`; draws it with `tools/dwg2svg.py`). |

## Stops and deep links

| ID | Opens | NFC |
|---|---|---|
| `overview` | Whole mine: plan, annual volumes, total cost | – |
| `dig-load` | Digging and loading (CAT 6040, CAT 6030) | Tag 1 |
| `dragline` | Dragline stripping (CAT 8200) | Tag 2 |
| `haulage` | Truck haulage (CAT 785C) | Tag 3 |
| `dumping` | Internal dump (CAT D10) | Tag 4 |
| `coal-seams` | Coal seams and rock | Stop A |
| `central-ramp` | Central ramp | Stop B |
| `road-upkeep` | Road maintenance (CAT 16M) | Stop C |
| `lighting` | Mine lighting | Stop D |

Open a stop with `?tag=<id>` (what the tags use) or `#<id>`. Aliases such as `?tag=2` or `?tag=nfc-2` also work. For the four NFC tags these addresses open the tag's own page (`tag.html`); add `&all=1` to open the stop in the whole-mine app instead (its own links carry `all=1`, and its Copy link button gives the tag's address). Tapping a pin, a zone on the model or a pad on the 3D rail opens the same stop and updates the address, so any view can be shared.

## English and Mongolian

Every page opens in English and has an **МН** button at the top (**EN** to go back). The choice is remembered on that phone or computer. `?lang=mn` in any address opens it in Mongolian (for example `?tag=dragline&lang=mn`), and `?lang=en` in English; the NFC tags keep their English-first links.

- Stop texts and calculations: `tools/build_mn.py` writes `data/nodes.mn.json` from `data/nodes.json` and the translations in `tools/mn/*.json` (`{"English": "Монгол"}`). `tools/build_data.py` runs it after every rebuild and lists any text still without a translation; that text stays in English on the site until a line is added. Units are converted there too (m → м, m³/h → м³/цаг, ₮ after the number).
- Buttons, page text and the schematics walk-through: `src/mn-ui.json`, used by `t()` and `translateDom()` in `src/i18n.js`. Run `npm run build` after editing it.
- Terms follow the team's workbook (dahij zasav alf.xlsx), the schematic sheets of op ashig.dwg (паспорт, дахин шидэлттэй схем, аюулыг харах зай) and Mongolia's open-pit safety rules: bench = **догол**, interburden and overburden = **хөрс**, internal dump = **дотоод овоолго**, rehandling = **дахин шидэлт**, the dragline's platform = **тавцан**, cut = **орл**, face = **мөргөцөг**, bucket = **утгуур**, safety bund = **хамгаалалтын далан**. The "From the team's presentation" lists quote the presentation's own Mongolian.

## How the content is built

All numbers come from `il uurhai/tootsoo/dahij zasav alf.xlsx`. `tools/build_data.py` reads each input cell and each result cell, recomputes the result from the English formula, and stops if they differ. In the app every such card is marked **checked** and shows the sheet and cell of every value. When the team edits the workbook:

```bash
cd ~/Documents/GitHub/open-pit-nfc
pip3 install openpyxl          # once
python3 tools/build_data.py ~/Documents/3d.model.op.project/"il uurhai/tootsoo/dahij zasav alf.xlsx"
```

This rewrites `data/nodes.json`. Commit and push it (GitHub Desktop: **Commit to main**, then **Push origin**), and the live site updates about a minute later. Without a path, both build scripts look for `il uurhai/` next to the site folder, which only works when the site folder sits inside `3d.model.op.project/`.

If a formula in the workbook changes, the build names the calculation that no longer matches; update its formula text and check in `tools/build_data.py`.

The model: `tools/build_model.py` reads `il uurhai/3d.export/OpenPit_3D_Model_1-12500_OnePiece.stl`, colours each triangle with the material just under it (the rule used for the print), finds the 30 light poles, the roads, the ramp, the dump and the spoil, and writes one mesh per zone. Coordinates: `x = (X − 101.602) × 12.5`, `y = (Z − 14.0) × 12.5`, `z = −(Y − 74.983) × 12.5` (X, Y, Z in print millimetres; result in metres, ground level y = 0).

```bash
pip3 install numpy
python3 tools/build_model.py ~/Documents/3d.model.op.project/"il uurhai/3d.export/OpenPit_3D_Model_1-12500_OnePiece.stl"
# needs Node.js for the gltfpack compression step
python3 tools/build_scene.py ~/Documents/3d.model.op.project/"il uurhai/3d.export/OpenPit_3D_Model_1-12500_OnePiece.stl"
```

The moving machines: `tools/build_scene.py` makes a ground-height grid from the same STL and places every truck lane on the printed roads, checking that each lane stays on the road level and clear of the printed light poles (on the narrow ramps both directions share one lane). `src/world.js` builds the machines in the shapes used by the presentation model and animates them; on phones the machine shadows refresh every third frame, and visitors who ask their device for reduced motion see the machines standing still until they press Play in the Try-it panel. Truck timing follows the workbook: on screen each truck loads, hauls and dumps in the same proportions as the sheet's times, about 15 times faster than real life, and one excavator loads one truck at a time, so lines form when there are more trucks than it can keep busy.

The schematics walk-through: `tools/dwg_to_json.mjs` opens the DWG with LibreDWG (the `@mlightcad/libredwg-web` WebAssembly package, a build tool only, nothing of it is on the site), and `tools/build_design.py` draws each sheet frame as SVG and pulls out the lines the 3D chapters use: the face's toe and crest, the bund, the trucks' routes and places, the road and dump sections, the grader's passes, the sight-distance profiles and the dragline's section. When the drawing changes:

```bash
npm install                    # once: esbuild, three and the DWG reader
pip3 install olefile openpyxl  # once: for the two tables pasted into the face sheet
python3 tools/build_design.py ~/Documents/3d.model.op.project/"il uurhai/tootsoo/op ashig.dwg"
npm run build
```

If a sheet's lines move a lot, check its chapter in `src/design.js`: the camera views and a few hand-placed points (such as where the dump trucks turn) are set there.

## Change the app code

```bash
npm install
npm run build                  # writes app/app.js, app/design.js and app/tagpage.js
npm run serve                  # http://localhost:8080
```

Open the site from a local server, not by double-clicking `index.html` (browsers block loading the model from `file://`).

## Browser support

Any browser with WebGL 2: iPhone and iPad on iOS 15 or newer, Android Chrome, desktop Chrome, Edge, Firefox and Safari. Without WebGL the cards and calculations still work.
