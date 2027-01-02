# Ground floor finishing: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the faults left after the Ground floor scan pass: cornice stubs, the mantel strip, the cutaway flicker and the rail joins. Add the bay's angled sides, a hall dado rail and the reception downstand.

**Architecture:** Optional per-floor plan-data keys, read by the parts in `tools/floor-planner/src/js/parts/` and by `view3d.js` `floorGroup`. All keys are documented in the one comment in `view3d.js`.

**Tech Stack:** Vanilla JS and three r147, concatenated by `build.mjs` into `stratford-road-planner.html`. Tests use Playwright through `node tests/run.mjs`.

**Spec:** docs/superpowers/specs/2027-01-02-ground-floor-finishing-design.md

## Global Constraints
- "Floors without the new keys render exactly as today." Floors 0, 2, 3 and 4 must have identical mesh hashes.
- Existing tests stay green. Draw-call bounds are re-set only with measured counts.
- Go-to-room routes are unchanged. Walk collision is unchanged, except that the bay diagonals now block, and for the two changes recorded below.
- No network, no new dependencies, and no scan files in the repo.
- HTML growth is +12 KB or less over 1,269,444 B. (Raised from about +8 KB by the controller's ruling during review.)
- Rebuild with `node build.mjs`, and commit the HTML together with its sources.
- Parts are concatenated into one block scope. Keep helpers block-scoped: no function declarations at a part's top level.

## Changes recorded during execution
- **The owner removed the fireplace-wall doors** (Ground gaps 14 and 15; gap 16 becomes 14). This is a 2D and walk change: the 2D plan no longer draws them, and walk meets a solid wall along the fireplace wall.
- **West bay pier, 2 cm** (Task 2's fix round). Wall ring 1 is extended to x 208, closing the 2 cm full-height slot by the centre window. This is a 2D and walk change: the plan's wall, and the walk raster, move by 2 cm there.
- **Budget.** The HTML budget is +12 KB over 1,269,444 B (was about +8 KB).

## Review Focus
- The cornice around gap 7 (head 330, the hall opening) and around gaps 2, 3 and 4 is gone, with nothing left floating. The cornice along the plain walls is intact.
- The picture rail still runs unbroken across the chimney breast after the breast is made flush.
- Walking into the bay: the walker stops at the diagonals, and Go-to-room still reaches the front reception.
- The dado rail breaks at doors and does not run across the hall opening (gap 7).
- The downstand doesn't collide with the cornice, or with the picture rail at 2.85 m. The soffit (about 2.92 m) is above the rail, so the rail passes under it.

---

### Task 1: Trim clean-up
**Files:**
- Modify: `src/js/parts/ceilings.js` (`ceil_runs`)
- Modify: `src/js/view3d.js` (the lintel for a gap that a fireplace recess covers)
- Modify: `src/js/parts/fireplace.js` (the back-face march and the flush fill)
- Modify: `src/js/parts/skirting.js` (joins)
- Test: `tests/real-scan.test.mjs`

**Steps:**
- [ ] **Failing tests:**
  - `noCorniceOverHeadlessGaps`: no cornice vertices within gaps 2, 3, 4, 7 or 12 plus 10 cm, on Ground while walking.
  - `breastFlushAboveMantel`: a ray toward the breast at heights 1.5, 2.2 and 3.0 m, along y 1020–1060, hits its first wall surface within 0.5 cm of the same x.
  - `cutawayFireplaceNoCoplanar`: downward rays at 1.1 m over the surround's footprint on a 2 cm grid never meet two materials at the same height.
  - `railContinuousOnFireplaceWall`: the rail has no gap over 1 cm at plan y 1122–1294 on x ≈ 45, apart from real door openings.
  - `noTrimSteps`: at each join the rail's and skirting's faces differ by less than 0.1 cm.
- [ ] **Implement:**
  - `ceil_runs` leaves out gaps whose head is within 5 cm of the ceiling, and gaps that `gapReplaced` reports.
  - `floorGroup` skips the lintel for a gap whose rectangle a fireplace's frame covers. The fireplace fills the recess flush with the breast face up to the ceiling; in cutaway it stops at u = 0.
  - Refine the fireplace's `back` to the exact wall face: bisect after the 1 cm march.
  - Fix the skirting and rail joins.
- [ ] Run real-scan, real-ceilings, real-skirting, real-integration, render-perf and walk. Each should report all passing.
- [ ] Rebuild and commit.

### Task 2: Bay angled sides
**Files:**
- Modify: `src/plan-data.json` (Ground `bayWalls`)
- Modify: `src/js/view3d.js` (key docs; build the wall segments with lintel and sill around their window)
- Modify: `src/js/parts/windows.js` (frame and glass for the segment windows)
- Modify: `src/js/parts/daylight.js` if its window list drives the patches; follow the `glazedInfo` pattern.
- Modify: `src/js/walk.js` or its collision raster, so the segments block.
- Test: `tests/real-scan.test.mjs`

**Values:** measure from the scan with the scan tools. The segments run from the main walls' bay corners to the piers: roughly (101,1314)→(189,1400) and (502,1314)→(341,1408). Check these against wall rings 0, 1, 3 and 7, and against the living area's polygon. The window sill and head come from the scan's side sashes, expected to be near 0.55 / 3.0.

**Steps:**
- [ ] **Failing tests:**
  - `bayDiagonalsSolid`: a horizontal ray outward across each diagonal at 0.3 m hits a wall, and at 1.5 m hits glass.
  - `bayDiagonalsBlockWalk`: a walker stepping outward across the diagonal is stopped.
  - `goToFrontReceptionStillWorks`.
  - `otherFloorsIdentical` (mesh hashes).
- [ ] **Implement** the `bayWalls` key: `[{a:[x,y], b:[x,y], t:cm, sill:cm, head:cm, inset:cm}]`, where `inset` is the window margin from each end.
- [ ] Run real-scan, real-windows, real-daylight, walk, real-integration and render-perf. Rebuild and commit.

### Task 3: Hall dado rail and reception downstand
**Files:**
- Modify: `src/plan-data.json` (Ground `dadoRail`, `downstands`)
- Modify: `src/js/parts/skirting.js` (dado runs over `hall` areas, sharing the rail's shape and material)
- Modify: `src/js/view3d.js` (docs; build the downstand while walking and in the overview. It is above 1.1 m, so it is absent in cutaway.)
- Modify: `src/js/parts/ceilings.js` if the cornice should return around the downstand. If that is cheap, run the cornice along both downstand faces; otherwise stop it at the beam.
- Test: `tests/real-scan.test.mjs`

**Values:** measure the dado height and the downstand soffit from the scan: the hall views, and `section-x` / `section-z`. Expected values are about 100 cm and about 292 cm. The downstand spans x 110–363 across y ≈ 800–829, between the wall nibs on rings 7 and 6; confirm this against the rings.

**Steps:**
- [ ] **Failing tests:**
  - `dadoInHallOnly`: rail vertices at the dado height exist along hall walls and nowhere else.
  - `dadoBreaksAtDoors`.
  - `downstandSoffit`: a ray upward at the opening's centre hits at the measured soffit height while walking.
  - `walkUnchangedByDownstand`.
- [ ] **Implement.**
- [ ] Run real-scan, real-skirting, real-ceilings, walk, render-perf and real-integration. Rebuild and commit.
