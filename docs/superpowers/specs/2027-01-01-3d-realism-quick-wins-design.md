# 3D realism quick wins — design

## Intent
The owner finds the planner's 3D view "boxy and unrealistic". They want six quick wins that make the Stratford Road model read as a believable, tidy model of the real house. It should feel especially real while walking through it. It stays a simple single-file planner: no photo renders and no finish options. Walls, floors and furniture keep one fixed look. A video of the house will follow, but these six wins need nothing from it.

## What exists today
All 3D code is in `tools/floor-planner/src/js/view3d.js` (three.js r147, vendored).
- `floorGroup(fi, cutaway)` extrudes wall polygons from `PLAN[f].walls` to `wallH`. For every wall opening it adds a lintel above 2.1 m, and for windows a solid block up to 0.85 m plus one pale glass pane 1.25 m tall. Openings come from `PLAN[f].gaps` as `[x, y, w, h, win]` in plan cm at about 1.6 cm/px, with `win` 1 for a window and 0 for a door.
- `mergeByMaterial` then merges the floor into one mesh per material and shadow flag.
- There are no ceilings, door frames, door leaves, skirting or cornices. Doors are bare holes.
- Furniture is built by `BUILD[kind]` from `B` (box) and `Cy` (cylinder) primitives, as individual groups that can be selected and dragged. Tones come from `neutral3d`/`tone3d`.
- Lighting is RoomEnvironment via PMREM plus one warm directional `sun` with PCF soft shadows, ACES tone mapping, and `shadowMap.autoUpdate = false`. Only the building casts shadows. Contact-shadow blobs sit under furniture.
- Rendering happens on demand, with pixel ratio 1 while moving. `tests/render-perf.test.mjs` caps building draw calls at 16 in the ground-floor overview and 20 while walking. It measured 11.
- Walk mode forces full-height walls (no cutaway). Each floor's real ceiling height is `PLAN[f].ceil` in cm, from 250 to 330.

## Goals (the six wins)
1. **Ceilings while walking.** While walking, each floor gets a ceiling at `PLAN[f].ceil` with a simple cornice along the wall tops. The overview, House scope and cutaway stay open from above: no ceiling there.
2. **Proper windows.** Each window opening gets:
   - a frame, a window board (sill) inside, and glazing bars;
   - glass recessed in the wall depth, so the reveal reads;
   - the solid wall below the window, as now.

   All windows stay one style, because no per-window data exists yet.
3. **Doors.** Each door opening gets architraves (door-frame trim) on both faces and a door leaf standing open at about 80–90° against the wall. The leaf stays within the opening's width and never blocks a walk route. Door leaves never collide with the walker: walking collision is computed from the plan, so it is unchanged.
4. **Skirting and wall edges.** A skirting board runs along wall faces at floor level, broken at door openings. Wall–floor junctions get a subtle darker edge (a thin strip or ambient-occlusion-like band), to take away the cardboard look.
5. **Softer furniture.** The common pieces are rebuilt with rounded or bevelled forms, cushions and thinner legs, at the same footprint and height: sofas and chaise, armchairs, beds, dining and coffee tables, chairs and benches. Selection, dragging, the selection box, contact shadows, tones and GLB export keep working.
6. **Lighting.** Daylight comes in through the windows while walking, so rooms are brighter on the window side (for example a soft area or spot light per window, or a faked light patch on the floor). Contact shading in corners stays cheap. The look stays calm and neutral.

## Non-goals
- Photo textures.
- Per-window or per-door styles, and measured sill or head heights. These wait for the video and the owner's measurements.
- Fireplaces, radiators and built-ins.
- Stair geometry.
- Walking up stairs.
- Finish or colour options.
- Phone layout.

## Anti-goals (failure even if it "works")
- Walking or orbiting becomes noticeably slower, or the app stops rendering only on demand.
- The single HTML file grows by more than about 60 KB.
- A ceiling hides the rooms in the overview.
- A door leaf or frame blocks a doorway visually where the walker can pass.
- Plan/3D sync breaks, or selection, dragging or exports break.
- Walking, collision or keyboard behaviour regresses.
- Any runtime network request.

## Constraints
- Keep the single-file vanilla JS build. three.js stays r147; port code, don't import new libraries.
- Edit `src/`, rebuild with `node build.mjs`, and commit the rebuilt `stratford-road-planner.html`.
- All existing tests stay green. Never skip or weaken a test. New behaviour gets Playwright tests.
- Static building parts are merged by material through `mergeByMaterial`. Reuse the existing wall, trim and glass materials where possible. New materials total six or fewer.
- The draw-call bound may be raised once, at integration, to the measured value plus headroom. It must still fail at the pre-T7 39 calls.
- Dispose every new geometry, material and texture, including across floor switches and walk toggles.

## Approaches considered
- **A. Six lanes in parallel on separate files, behind a small seam (chosen).** One serial seam task first adds:
  - a building-parts registry that `floorGroup` calls, with `(fi, ctx)` returning meshes to merge;
  - a furniture-builder override map;
  - a lighting hook;
  - per-lane source files in `build.mjs`.

  Then six lanes run at once, each in its own git worktree with its own implementer and reviewer, each touching mainly its own new file. The controller merges them one by one, rebuilds and runs the suite. An integration task resolves conflicts and resets the draw-call bound. This matches the owner's request for six lanes, and conflicts stay small because the shared files change only at the seam.
- **B. Six lanes editing view3d.js directly in parallel.** Rejected: every lane would edit `floorGroup` and `BUILD`, so merges would conflict heavily and integration would redo much of the work.
- **C. One lane, six tasks in sequence.** This is the safest path, but it ignores the owner's explicit ask for six parallel lanes and takes about six times as long.

## Decided by the owner
- Do all six wins, with subagents, in six lanes, and work until finished.
- Approval is delegated to reviewer subagents: a builder-check reviewer approves this design, and task reviewers approve each lane.

## Left to the builder (controller calls, marked)
- *Call:* daylight belongs to the lighting lane (6). The window lane (2) only builds geometry, and exposes each window's centre, size and normal for lane 6.
- *Call:* the cornice belongs to the ceiling lane (1). Skirting and edge shading belong to lane 4.
- *Call:* frame, skirting and architrave colours are a warm off-white trim that already exists (`wallMats[1]`) or one new trim material. Door leaves use a neutral painted tone.
- *Call:* sizes. Frame 5 cm, glazing bars 2.5 cm, skirting 12 cm tall and 1.5 cm deep, architrave 7 cm, cornice about 8 × 8 cm, door leaf 4 cm thick.
- The exact light technique for daylight is lane 6's choice, within the performance anti-goal.

## Builder-check answers (controller calls, under the owner's delegated approval)
- *Call:* which door openings get a door, by the opening's clear width (the larger of w and h in `gaps`):
  - **under 60 cm:** no leaf and no architrave (cupboards, hatches, noise). It stays a plain opening, and skirting breaks there as at any opening.
  - **60–100 cm:** one hinged leaf standing open at about 85°, plus architraves on both faces.
  - **over 100 cm:** architraves only and no leaf. These read as archways, double or garden doors.
  - External doors get no special treatment.
- *Call:* GLB export includes window frames, doors, skirting and the softer furniture. It leaves out ceilings, cornices and daylight lights, so the model stays open from above. The seam passes `ctx = { fi, cutaway, walking, export }` to every building part.
- *Call:* windows, doors and skirting also show in the overview's cutaway, trimmed to the cut height:
  - no glass and no door leaves in the cutaway;
  - window frames and architraves stop at the cut;
  - skirting always shows.

  Both draw-call bounds (overview and walking) may be re-set once, at integration, to the measured value plus about 30% headroom. The test must still fail against 39 building calls.
- *Call:* landing. Lanes branch from `claude/optimistic-euler-jeamkw` after the seam task. The controller merges each lane into that branch, and integration ends with the full suite green and the rebuilt HTML committed. Then the controller pushes and opens a draft PR. It does not merge to main: the owner's earlier "merge when ready" covered PR #2 only.
