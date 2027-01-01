# 3D Realism Quick Wins Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the planner's 3D view read as a believable model of the house with six wins: ceilings while walking, proper windows, doors, skirting and wall edges, softer furniture, and daylight.

**Architecture:** One serial seam task adds a small registry that `floorGroup`, `pieceGroup` and the lighting read from, plus one stub source file per lane. Six lanes then run in parallel in their own git worktrees, each editing mainly its own file and its own test file. An integration task merges them, re-sets the draw-call bounds and runs the full suite.

**Tech Stack:** Vanilla JS concatenated by `tools/floor-planner/build.mjs`; three.js r147 (vendored); Playwright tests via `node tests/run.mjs`.

**Spec:** `docs/superpowers/specs/2027-01-01-3d-realism-quick-wins-design.md`

## Global Constraints

- The app stays a single-file vanilla JS build. three.js stays r147: port code, don't import new libraries. No runtime network requests.
- Edit `tools/floor-planner/src/`, rebuild with `node build.mjs`, and commit the rebuilt `stratford-road-planner.html`. The tree must be clean after a rebuild.
- All existing tests stay green. Never skip, weaken or delete a test. New behaviour gets Playwright tests in the lane's own test file.
- Static building parts go through `mergeByMaterial`:
  - reuse `wallMats[1]` (#efebe4 trim/wall face) and the existing glass material where possible;
  - new materials across all lanes total ≤ 6;
  - each lane adds at most 1 material, or 2 for lane 6.
- Every new geometry, material and texture is disposed, including across floor switches and walk toggles. Use `mat()`/`MATS` so `clearMats` covers materials; geometry goes through `disposeGroup`.
- Rendering stays on demand: nothing may set `V3.needRender` every frame while idle.
- The built HTML may grow by at most about 60 KB in total, about 10 KB per lane.
- Sizes, verbatim from the spec:
  - frame 5 cm, glazing bars 2.5 cm;
  - skirting 12 cm tall and 1.5 cm deep;
  - architrave 7 cm;
  - cornice about 8 × 8 cm;
  - door leaf 4 cm thick, open at about 85°.
- Door rule by clear width (the larger of gap w and h):
  - under 60 cm: nothing;
  - 60–100 cm: leaf plus architraves;
  - over 100 cm: architraves only.
- GLB export includes frames, doors, skirting and the softer furniture. It leaves out ceilings, cornices and daylight.
- Cutaway (walls cut at 1.1 m): no glass and no door leaves; frames and architraves stop at 1.1 m; skirting shows.
- Lanes must not edit `tests/render-perf.test.mjs`. If a lane pushes building draw calls past 16 (overview) or 20 (walking), it reports the measured count; integration re-sets the bounds once.
- Commit trailer, exactly:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01KKWFZgGRjMycGFkvuabdCh
  ```
  No model identifiers anywhere else.
- Subagents never push.

## Review Focus

1. **Floor switch, walk toggle and cutaway toggle repeated many times.** `renderer.info.memory` geometries and textures return to the same counts; no leak from new parts. (Task 7 test `memoryFlatWithNewParts`.)
2. **Walking through every 60–100 cm doorway.** The door leaf never sits in the walker's path, and click-to-walk routes are unchanged, because collision stays computed from the plan. (Task 3 test `leavesClearOfRoutes`.)
3. **Overview in cutaway.** No ceiling, glass or door leaf is visible above 1.1 m, so the rooms can still be seen from above. (Tasks 1–3 cutaway tests.)
4. **GLB export after the new parts.** It still produces a valid model with the new trim, no ceilings and no lights. (Task 7 test `glbHasTrimNotCeilings`.)
5. **Idle after walking stops.** No continuous rendering from daylight or lights. (Task 6 test `idleStaysIdleWithDaylight`.)

---

### Task 0: Seam (serial, before the lanes)

**Files:**
- Modify: `tools/floor-planner/src/js/view3d.js`, `tools/floor-planner/build.mjs`
- Create stubs: `tools/floor-planner/src/js/parts/ceilings.js`, `windows.js`, `doors.js`, `skirting.js`, `furniture.js`, `daylight.js`. Each is a one-line comment only.
- Test: `tools/floor-planner/tests/parts-seam.test.mjs`

**Interfaces (Produces):**
- `const BUILDING_PARTS = []`: entries `{ name: string, build(ctx) → THREE.Object3D[] }`. `floorGroup` calls every entry after walls and openings. Returned Meshes are merged by `mergeByMaterial`; non-Mesh objects (lights, groups of lights) are added unmerged to the floor group.
- `ctx = { fi, F, cutaway: bool, walking: bool, export: bool, light: bool, wallH: metres, wallMats, mat, toWorldXZ }`:
  - `walking` is `V3.walk && !export`;
  - `export` is true only from `exportScene`.
- `openings(fi) → Array<{ i, kind: 'window'|'door'|'wide'|'narrow', x, z, along: 'x'|'z', width, depth, clear }>`. Values are world metres at floor level. `clear` is the clear width in cm. `kind` follows the door rule (a window is always 'window'). It is pure and cached per `fi`.
- `const FURNITURE_OVERRIDES = {}`: `pieceGroup` uses `FURNITURE_OVERRIDES[shape]` before `BUILD[shape]`, with the same signature `(g, w, d, h, color, extra, it)`.
- `const LIGHTING_HOOKS = []`: entries `{ name, frame?(V3) → bool }`. They are called from `loop3d` only while `V3.walk`; a true return means a render is needed.
- `buildBuilding()` is marked dirty whenever `setWalk` toggles, so ceilings appear and disappear.
- `build.mjs` concatenates `parts/*.js` right after `view3d.js`, in the order listed above.
- `V3.openings = openings` and `V3.parts = BUILDING_PARTS`, for tests.

- [ ] **Step 1: Write failing tests** in `parts-seam.test.mjs`:
  - `partsReceiveContext`: push a test part through `page.evaluate`, rebuild, and assert it was called once per shown floor with `walking === false`. Then enter walk and assert it was called with `walking === true` and `cutaway === false`. Then call `planner.v3.exportScene()` (or the GLB path) and assert a call with `export === true`.
  - `openingsClassify`: assert ground-floor `openings(1)` has ≥ 1 of each kind among window, door and wide. Every `narrow` has `clear < 60`, every `door` has 60 ≤ clear ≤ 100, and every `wide` has `clear > 100`. The windows count equals the count of gaps with `win === 1`.
  - `overrideWins`: set `FURNITURE_OVERRIDES.sofa` to a builder that adds one named mesh, rebuild furniture, and assert that mesh exists.
- [ ] **Step 2:** `node tests/run.mjs parts-seam`. Expected: FAIL (`BUILDING_PARTS` undefined).
- [ ] **Step 3:** Implement the interfaces above. This is a no-op for visuals: with the registry empty, the scene is byte-for-byte identical in triangle count and draw calls.
- [ ] **Step 4:** `node tests/run.mjs parts-seam`, then `node tests/run.mjs`. Expected: all PASS, with building calls unchanged at 11.
- [ ] **Step 5:** Rebuild and commit "Add the building-parts seam for the 3D realism lanes".

---

### Task 1 (lane): Ceilings and cornice — `parts/ceilings.js`, `tests/real-ceilings.test.mjs`

**Interfaces:** Consumes `BUILDING_PARTS`, `ctx`. Produces part `ceilings`.

- [ ] **Step 1: Failing tests:**
  - `ceilingOnlyWhileWalking`: the ground-floor overview has no ceiling mesh. After walk starts, a raycast straight up from the walker's eye, at room centre, hits geometry at `PLAN[f].ceil / 100 ± 0.02` m. After walk ends, the ceiling is gone.
  - `ceilingNotInExport`: with walk on, the exported scene has no ceiling or cornice.
  - `cornicePresent`: while walking, the ray up from 0.15 m inside a wall face hits cornice geometry between ceil − 0.10 and ceil m.
  - `noCeilingOverOutdoor`: no ceiling over areas of kind 'outdoor', nor over labels with no area (voids).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Build the part:
  - only when `ctx.walking`;
  - ceiling shape = the floor's indoor `areas` polygons at `ceil`, facing down, in a matte warm white. It may reuse `wallMats[1]`;
  - cornice = a small chamfered profile run along the wall faces at the top (about 8 × 8 cm).
- [ ] **Step 4:** Run the lane tests, then the full suite. Expected: PASS. Report the building draw calls while walking.
- [ ] **Step 5:** Commit.

### Task 2 (lane): Windows — `parts/windows.js`, `tests/real-windows.test.mjs`

**Interfaces:** Consumes `openings(fi)` (kind 'window'). Produces part `windows`, plus `windowInfo(fi) → Array<{ x, z, y0, y1, width, normal: [nx, nz] }>`, the glass rectangle in world metres pointing into the room, for Task 6.

- [ ] **Step 1: Failing tests:**
  - `windowsHaveFrames`: on the ground floor with full walls, every window opening has frame geometry within 5 cm of its four glass edges and ≥ 1 glazing bar.
  - `glassRecessed`: the glass plane is offset from the wall mid-line by ≥ 3 cm toward the outside.
  - `windowBoard`: a board projects 2–6 cm into the room at the sill height of 0.85 m.
  - `cutawayWindows`: in cutaway, no glass, and frame parts stop at ≤ 1.1 m.
  - `windowInfoMatches`: `windowInfo(1).length` equals the count of window openings, and each normal points into an indoor area.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Build it. Remove the old flat glass pane from `floorGroup`; the new part owns the glass. Keep the solid wall below the window and the lintel. Frame 5 cm and bars 2.5 cm, in trim (`wallMats[1]`) or one new frame material.
- [ ] **Step 4:** Run the lane tests plus `node tests/run.mjs three`, then the full suite. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 3 (lane): Doors — `parts/doors.js`, `tests/real-doors.test.mjs`

**Interfaces:** Consumes `openings(fi)` (kinds 'door' and 'wide'). Produces part `doors`.

- [ ] **Step 1: Failing tests:**
  - `doorsByWidth`: every 'door' opening has a leaf and architraves on both faces, and every 'wide' opening has architraves and no leaf. 'narrow' openings have neither.
  - `leafOpenAgainstWall`: each leaf is 4 cm thick, about 2.0 m tall, and at 80–90° to the opening. Its footprint lies outside the opening's clear rectangle.
  - `leavesClearOfRoutes`: on every floor, for every 'door' opening, the opening centre is walkable (`canStand`) and a route through it exists when one existed before. Collision and `walkable()` are unchanged by leaves.
  - `cutawayDoors`: in cutaway there are no leaves, and architraves stop at ≤ 1.1 m.
  - `doorsInExport`: the GLB export scene contains leaves.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Build it:
  - hinge at the opening end that leaves the leaf against the longer free wall run, with the room side chosen as the side with more open floor;
  - architrave 7 cm, in trim;
  - leaf in one neutral painted tone (one new material).
- [ ] **Step 4:** Run the lane tests plus `node tests/run.mjs walk`, then the full suite. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 4 (lane): Skirting and wall edges — `parts/skirting.js`, `tests/real-skirting.test.mjs`

**Interfaces:** Consumes `ctx`, `openings(fi)`. Produces part `skirting`.

- [ ] **Step 1: Failing tests:**
  - `skirtingAlongWalls`: a ray horizontal at 6 cm height, 30 cm inside a ground-floor room, aimed at a wall, hits skirting 1.5 cm proud of the wall face. At 20 cm height it hits the wall.
  - `skirtingBreaksAtOpenings`: no skirting geometry inside any opening's clear rectangle.
  - `edgeBand`: a darker band (luminance at least 8% below the wall face, measured by reading rendered pixels) shows at the wall–floor junction in a fixed walk view.
  - `skirtingInCutawayAndExport`: skirting is present in cutaway and in the export scene.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Build it:
  - skirting as thin boxes along the wall faces bordering indoor areas, 12 × 1.5 cm, in trim;
  - the edge band is a thin floor-level strip with a vertex-colour or small canvas gradient, at most 1 new material, not a post-process.
- [ ] **Step 4:** Run the lane tests, then the full suite. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 5 (lane): Softer furniture — `parts/furniture.js`, `tests/real-furniture.test.mjs`

**Interfaces:** Consumes `FURNITURE_OVERRIDES`, `B`, `Cy`, `tone3d`, `neutral3d`. Produces overrides for these shapes: sofa, chaise sofa, armchair, bed, dining table, coffee table, chair, bench. Use their keys in `BUILD`.

- [ ] **Step 1: Failing tests:**
  - `sameFootprint`: for each overridden shape, the placed piece's `Box3` is within 1 cm of its w × d × h.
  - `softerForms`: each overridden shape has ≥ 1 mesh with rounded geometry (triangle count above a plain box, and vertices not all at box corners), and legs thinner than 6 cm where the shape has legs.
  - `stillSelectableDraggable`: select and drag a sofa in 3D. The selection box fits the piece and the contact shadow follows it.
  - `glbHasFurniture`: the export contains the overridden pieces.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Build rounded boxes with a small local helper (a rounded `ExtrudeGeometry` with bevel, or a subdivided box), plus cushions and thinner legs. Keep tones via `tone3d`, and keep triangles under about 3k per piece.
- [ ] **Step 4:** Run the lane tests plus `node tests/run.mjs three`, then the full suite. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 6 (lane): Daylight and lighting — `parts/daylight.js`, `tests/real-daylight.test.mjs`

**Interfaces:** Consumes `BUILDING_PARTS` (non-Mesh returns), `LIGHTING_HOOKS`, and `windowInfo(fi)` from Task 2. It runs in parallel, so it computes its own fallback from `openings(fi)` kind 'window' when `windowInfo` is undefined, with the same fields. Produces part `daylight`.

- [ ] **Step 1: Failing tests:**
  - `brighterByWindows`: in a fixed walk view of a ground-floor room, the mean floor luminance within 1 m of a window is ≥ 10% above the floor ≥ 3 m from any window.
  - `noDaylightOutsideWalk`: the overview and the export have no added lights.
  - `lightBudget`: ≤ 4 added real lights in the scene at once, while walking.
  - `idleStaysIdleWithDaylight`: after walking stops, 30 frames pass with no render.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Build it, in this order of preference:
  - a faked light patch on the floor (an additive soft quad, or a canvas gradient) per window on the current floor;
  - up to 4 `RectAreaLight`- or `SpotLight`-style soft lights for the nearest windows, no shadows;
  - a slight warm tone and exposure tweak while walking.
  
  Keep the overview's look unchanged.
- [ ] **Step 4:** Run the lane tests, then the full suite. Expected: PASS.
- [ ] **Step 5:** Commit.

---

### Task 7: Integration (serial, after all lanes merge)

**Files:** Modify `tests/render-perf.test.mjs` (bounds only), plus conflict resolution anywhere. Test: `tests/real-integration.test.mjs`.

- [ ] **Step 1: Failing tests:**
  - `memoryFlatWithNewParts`: 4 rounds of (6 floor switches, walk on/off, cutaway on/off) leave `renderer.info.memory` geometries and textures equal to round 1.
  - `glbHasTrimNotCeilings`: the GLB contains frames, leaves and skirting, and no ceiling or light.
  - `allPartsTogether`: while walking on the ground floor, the ceiling, window frames, door leaves, skirting and daylight patches all exist, with no page errors.
- [ ] **Step 2:** Run. Expected: FAIL only where the integration has a gap.
- [ ] **Step 3:** Measure building draw calls (overview and walking). Set `BUILDING_CALLS_MAX` to the overview measurement plus about 30%, and the walking bound to its measurement plus about 30%. Both must still fail against 39. Record before and after numbers. Fix any interaction bugs between lanes, for example windows' `windowInfo` replacing daylight's fallback.
- [ ] **Step 4:** `node build.mjs && git diff --exit-code`, then `node tests/run.mjs`. Expected: all PASS, tree clean, HTML growth ≤ about 60 KB. Take screenshots at 1440×900 of the overview and of walk views in two rooms.
- [ ] **Step 5:** Commit "Integrate the 3D realism lanes".
