# 19 Stratford Road · Furniture planner

A single-file furniture planner for the house. Open
`stratford-road-planner.html` in any browser. It works offline: everything,
three.js included, is inside the file. Work is saved in the browser.

## What it does

- **Floor plans.** Lower ground to third floor are redrawn as vector plans from
  the agent's drawing, about 1.6 cm per pixel. Switch on **Original** to compare
  against the source.
- **Editor.**
  - Drag, rotate (R, or any angle), resize, multi-select and marquee.
  - Align and distribute.
  - Snaps to a 5 cm grid, to walls and to other pieces.
  - Undo and redo.
  - Fit checks against walls and fixtures, with clearance zones.
  - Live distances, a measure tool and pinned notes.
- **Library.** About 90 generic pieces in 12 categories, plus *My furniture*
  (the 42 owned items, 15 of them sized from photos, with how many are left to place) and custom pieces.
- **Views.** Plan, Split and 3D; the backtick key (`` ` ``) cycles through them.
  Floors are 1 – 5 or PgUp / PgDn; press ? for every shortcut.
- **3D.** *This floor*, or *Up to this floor* (every floor from the lower ground
  up to the one you are on, stacked like a dollhouse), with:
  - colours that match the swatches and the plan;
  - a camera that frames what is shown, whatever the pane's shape;
  - cutaway walls;
  - an "exploded" spread between floors;
  - wall colour;
  - walk-through (WASD, drag to look);
  - drag pieces on the floor.
- **Planning.**
  - Layout versions: duplicate, compare, rename.
  - Item status and price.
  - A list and budget view.
  - A command palette (⌘K / Ctrl K).
- **Phones and tablets.** The header compacts below 1180 px; at 980 px and
  below the library and details become drawers, and the floors and views get
  their own row. Anything the header has no room for (renaming the project,
  Split, the command palette and, on phones, layouts, the list and help) is in
  the **⋯ More** menu. Touch targets are at least 44 px.
- **Export.** PNG, SVG, PDF (A3, with schedule and notes), CSV, JSON project,
  3D snapshot (1920 × 1080), GLB model of every floor with full-height walls, print, and a share code that can be pasted into
  another copy.

## Building

```sh
node build.mjs          # writes stratford-road-planner.html
node tests/run.mjs      # Playwright regression tests against the built file
node tests/run.mjs pdf  # only the tests whose "file › name" contains "pdf"
```

`src/` holds the shell (`index.html`), `styles.css`, `plan-data.json`, the
greyscale underlays and the JS modules. `build.mjs` inlines the CSS, the data,
`vendor/` (three.js r147 plus OrbitControls and GLTFExporter, MIT) and the app
code into one HTML file.

`scripts/vectorize.py` regenerates `src/plan-data.json` and `src/underlay/`
from `assets/agent-plan.gif`. It needs Python with `opencv-python`, `numpy`
and `Pillow`.

## Caveats

- The agent's plan is marked "not to scale". Check key walls, doors and
  radiators in person before buying.
- Ceiling heights other than the ground floor are estimates. The floor panel
  shows each floor's height (marked "est." where estimated); they cannot be
  edited in the planner.
- Inside Claude, a GLB download arrives as a `.zip` when the host does not
  allow that file type.
