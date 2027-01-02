# Ground Floor Scan Fidelity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the planner's Ground floor 3D match the Polycam scan: measured opening heights, deeper skirting with a picture rail, a real fireplace, and no lightwell block.

**Architecture:** Optional per-floor keys in `src/plan-data.json`, documented in one comment in `src/js/view3d.js`, are read by `floorGroup` and the existing parts (`parts/windows.js`, `parts/doors.js`, `parts/daylight.js`, `parts/skirting.js`), plus a new part `parts/fireplace.js`. Missing keys mean today's behaviour.

**Tech Stack:** Vanilla JS and three r147 inlined by `build.mjs`; tests in Playwright via `node tests/run.mjs`.

**Spec:** `docs/superpowers/specs/2027-01-02-ground-floor-scan-fidelity-design.md`

## Global Constraints
- The output `stratford-road-planner.html` is rebuilt with `node build.mjs` and committed with every source change.
- Floors without the new keys render exactly as today. Existing tests stay green, including render-perf; bounds are re-set only with measured counts.
- Walk collision and Go-to-room routes are unchanged. The leaf rule still holds: no leaf within the walker radius of any glide.
- No network, no new dependencies, and no scan files in the repo.
- Total HTML growth for this plan: about +15 KB or less over `41b29a5` (1,256,506 B).
- Scan material for measuring: `/tmp/claude-0/s/193498528197/scratchpad/scan-ug/raw/1_1_2027.glb`. Tools are in `/tmp/claude-0/s/193498528197/scratchpad/scan-tools/`: `fit-g.json` (plan→scan transform: `scan = Rot(th)·(plan/100) + [tx,ty]`), `pick.cjs`, `heads.cjs`, `overlay.cjs`, `slice.cjs`. The overlay with gap indices is `/tmp/claude-0/s/193498528197/scratchpad/scan-ug/views/overlay-g2.png`. Floor in the scan: y = -1.52.
- Commit trailer:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_01KKWFZgGRjMycGFkvuabdCh`

## Review Focus
1. A floor with none of the new keys: output is identical to today, with the same draw calls and the same meshes.
2. A head above the ceiling, or a sill above the head, in data: clamp and don't crash. The head is clamped to the ceiling minus 2 cm, and the sill to below the head.
3. Cutaway mode (walls at 1.1 m) with tall windows: no frame or glass above the cut. This is today's behaviour.
4. Daylight with tall windows: the spot and patch use the measured heights, and there is still no floor clipping (the existing brightness tests).
5. The French door span: if a walker can pass through it today, it still can.

---

### Task 1: Measured opening heights and the lightwell void

**Files:**
- Modify: `src/plan-data.json` (Ground, index 1, only)
- Modify: `src/js/view3d.js` (floorGroup lintels, sills and fixtures; add `gapHeight(fi, i)`)
- Modify: `src/js/parts/windows.js`, `src/js/parts/doors.js`, `src/js/parts/daylight.js`
- Test: `tests/real-scan.test.mjs` (new)

**Interfaces:**
- Produces: `gapHeight(fi, i) -> { sill: number, head: number }` in metres, clamped.
  - Defaults: window `{sill: 0.85, head: min(2.1, ceil)}`; a non-window `{sill: 0, head: min(2.1, ceil)}`.
  - Data key: `F.gapHeights = { "<gapIndex>": [sillCm, headCm] }`.
- Produces: `F.voidFixtures = [fixtureIndex, …]`. Those fixtures are skipped in 3D only.

- [ ] **Step 1: Write the failing tests** in `tests/real-scan.test.mjs`:
  - `gapHeightDefaults`: every gap on floors 0, 2, 3 and 4 returns today's defaults.
  - `bayWindowIsTall`: Ground gap 8 is `{sill: 0.55, head: 3.0}`. The built window's glass top (`windowInfo(1)` entry for gap 8, `y1`) is ≥ 2.9, and its bottom `y0` is ≤ 0.65.
  - `lintelFollowsHead`: probe rays up from floor level through each measured gap hit the lintel underside at head ± 0.02.
  - `lightwellNotExtruded`: no Ground mesh vertex is above 0.05 m inside fixture 1's footprint (plan cm `[30,1317 … 451,1520]`). The 2D plan's fixture rendering is unchanged (compare the plan SVG/canvas path count).
  - `walkUnchangedByHeights`: the walk grid and all Go-to-room glides on Ground are identical before and after. Compute them with `gapHeights` removed and present.
- [ ] **Step 2: Run** `node build.mjs && node tests/run.mjs "real-scan ›"`. Expect FAIL (`gapHeight` is undefined).
- [ ] **Step 3: Measure, then implement.**
  - Use the scan tools to measure sill and head for every Ground gap inside the scanned area. Reconcile the rear wall (gaps 1, 2, 12) with the French door, spanning plan x ≈ 165–307 with threshold 10 and glazed head 280. You may move or resize a rear gap's rectangle to match the scan, if walk routes stay identical (see the test). If they wouldn't, leave the rectangle and set only the heights.
  - Record the measurements in `gapHeights`, with a one-line note per entry in the commit message, not in JSON.
  - Implement `gapHeight` and use it in:
    - the floorGroup lintel and sill;
    - `windows.js` (`win_head`, `WIN_SILL` become per-opening);
    - `doors.js` (architrave head, and leaf height = head − 0.1, at most 2.0 m… use `min(head − 0.1, 2.4)`);
    - `daylight.js` (`DAY_SILL`/`DAY_HEAD` fallback).
  - Skip `voidFixtures` in the floorGroup fixture loop.
- [ ] **Step 4: Run** `node build.mjs && node tests/run.mjs "real-"` and `node tests/run.mjs "render-perf ›"` and `node tests/run.mjs "walk ›"`. Expect PASS.
- [ ] **Step 5: Commit** with the trailer.

### Task 2: Skirting height and picture rail per floor

**Files:**
- Modify: `src/plan-data.json` (Ground: `"skirting": 22, "pictureRail": 285`)
- Modify: `src/js/parts/skirting.js`
- Test: `tests/real-scan.test.mjs`

**Interfaces:**
- Consumes: `F.skirting` (cm, default 12), `F.pictureRail` (cm above floor; absent means none).
- Produces: the picture rail is a 3 × 2 cm moulding band, built from the same runs as the skirting (the wall faces at eye level), at `F.pictureRail`. It appears only while walking, like the cornice. It shares the skirting's material, so there is no new draw call.

- [ ] **Step 1: Write the failing tests:**
  - `groundSkirtingIs22`: a probe ray toward a Ground wall at 0.20 m hits the board's face (1.5 cm proud), and at 0.24 m hits the wall.
  - `otherFloorsSkirting12`: the same probe on floor 2 hits the wall at 0.14 m.
  - `pictureRailWhileWalking`: while walking on Ground, rays at 2.85 m toward four reception walls hit the rail (≥ 1.5 cm proud). In the overview, no rail mesh is present.
  - `noRailOnOtherFloors`.
- [ ] **Step 2: Run** `node build.mjs && node tests/run.mjs "real-scan ›"`. Expect FAIL.
- [ ] **Step 3: Implement.** Skirting height comes from `F.skirting`. The rail reuses the run and mitre code at a height, with the depth reduced, and doesn't break at windows whose head is below the rail: runs are split where an opening's head is above the rail height. Keep total new code small.
- [ ] **Step 4: Run** `node tests/run.mjs "real-"` and `node tests/run.mjs "render-perf ›"`. Expect PASS.
- [ ] **Step 5: Commit.**

### Task 3: Fireplace

**Files:**
- Create: `src/js/parts/fireplace.js`
- Modify: `src/plan-data.json` (Ground: `"fireplaces": [{ "fixture": 2, "w": 160, "h": 125, "insert": [90, 100], "hearth": [155, 42] }]`)
- Modify: `src/js/view3d.js`: skip extruding fixtures that a fireplace names.
- Test: `tests/real-scan.test.mjs`

**Interfaces:**
- Consumes: `F.fireplaces[]`.
  - The fixture's footprint gives the wall and its centre: the long axis along the wall, and the room side is the side inside an area.
  - Sizes are in cm, with the spec defaults.
- Produces: a `BUILDING_PARTS` entry, `fireplace`. It draws:
  - a stone surround: two pilasters and a frieze; the mantel shelf is 4 cm thick, projects 18 cm, and its top is at `h`;
  - a black insert recess;
  - a slate hearth, 2 cm high.
  - Colours: stone `#c9bea8`, insert `#1c1c1d`, hearth `#2b2e31`.
  - It shows in all modes. In cutaway, it's clipped at 1.1 m like walls.

- [ ] **Step 1: Write the failing tests:**
  - `fireplaceReplacesBox`: there is no 0.9 m flat-topped box at fixture 2.
  - `mantelAt125`: a ray down at the mantel centre hits y = 1.25 ± 0.02.
  - `hearthInFront`: a ray down 30 cm in front of the breast hits y ≤ 0.03 with the hearth material colour.
  - `insertIsDark`: a screenshot pixel at the insert centre in walk view is darker than 0.2 luminance.
  - `walkUnchangedByFireplace`: the walk grid is identical.
- [ ] **Step 2: Run.** Expect FAIL.
- [ ] **Step 3: Implement** in `parts/fireplace.js` (about 60 lines). It uses `ctx.mat` and `toWorldXZ`, and returns meshes for merging.
- [ ] **Step 4: Run** `node tests/run.mjs "real-"` and `node tests/run.mjs "render-perf ›"`. Re-set the bounds with measured counts if a new material adds a draw call. Expect PASS.
- [ ] **Step 5: Commit.**
