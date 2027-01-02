# Ground floor from the Polycam scan — design

**Status:** approved by the owner ("Yes do the ground floor first", 2027-01-02) after the four changes below were proposed.

## Why
The owner scanned the Ground floor (planner floor index 1, id `g`) with Polycam LiDAR. The plan's walls already match the scan to a few cm, and its 3.30 m ceiling is exact. But the 3D view still looks squat and generic, because every opening uses stock 2.1 m heads, the skirting is thin, the fireplace is a 0.9 m box, and the front lightwell renders as a solid block. This pass makes the Ground floor look like the real rooms. Other floors follow the same way as their scans arrive, so per-floor data must be optional, with today's defaults when it's missing.

## Goals (Ground floor only)
1. **Opening heights per opening.** A floor may list measured sill/head heights per gap. Lintels, sill walls, window frames and glass, door architraves and leaves, and the daylight patches all follow the measured values. Gaps without data keep today's 0.85 m / 2.1 m.
2. **Skirting and picture rail per floor.** A floor may set its skirting height and a picture-rail height. Ground: skirting 22 cm, picture rail at 2.85 m. Other floors keep the 12 cm board and no rail.
3. **Fireplace.** The Ground-floor reception fireplace is drawn as a stone surround with a black insert and a slate hearth, replacing the 0.9 m joinery box that sits there today.
4. **Lightwell.** The front lightwell outline (Ground fixture index 1) is no longer extruded in 3D. The 2D plan is unchanged.

## Measurements (from the scan; plan cm coordinates, the plan's own frame)
Fit of plan to scan: rotation 181.2°, residual a few cm on inner wall faces. Heights are above finished floor.
- **Ceiling:** 330 (already in the plan).
- **Bay centre window** (gap 8, `[208,1403,109,22,1]`): sill 55, head 300. The sashes run almost to the ceiling, with full-height folding shutters and panelling below.
- **Rear French door** with glazed side panels: glazed opening spanning plan x ≈ 165–307 on the rear-room rear wall (y ≈ 300), threshold 10, glazed head 280. The plan's current rear-wall gaps (indices 1, 2 and 12) don't match it; reconcile them against the scan.
- **Other rear-wall windows measured:** gap 1 head ≈ 284 / sill ≈ 84; gap 12 head ≈ 292 / sill ≈ 59. Both may be parts of the French door; verify before using.
- **Opening between the two reception rooms:** about 2.3 m wide, head 292 (the plan has no wall there). No change this pass.
- **Fireplace** (centred at plan y ≈ 1050 on the wall face at x ≈ 51, facing +x, the room side):
  - chimney breast about 2.1 m wide (plan y ≈ 944–1158); the plan's breast is narrower, so leave the walls as they are;
  - surround about 160 wide, mantel shelf top at 125;
  - black insert about 90 wide × 100 high;
  - slate hearth about 155 wide × 42 deep.
  - Existing fixture index 2 (`[75,997…80,1082]`) marks it.
- **Skirting:** deep moulded, about 22 cm (estimated from scan images; the mesh is too soft to measure exactly).
- **Picture rail:** about 285 (estimated).
- **Finishes seen:** white walls, honey oak boards, white four-panel doors. Finishes are out of scope.

## Approaches
- **(a) Optional per-floor data keys read by the existing parts (chosen).** For example `gapHeights`, `skirting`, `pictureRail`, `fireplaces` and `voidFixtures` in plan-data.json. Missing keys mean today's behaviour, so other floors are untouched and scans drop in as data.
- **(b) Widen the gap tuples to `[x,y,w,h,win,sill,head]`.** Rejected: every consumer destructures the tuples, and the file's shape would silently change for all floors.
- **(c) Import scan meshes into the planner.** Rejected: the file size (13.8 MB per floor), privacy (the owner asked for the house to stay private), and it's against the single-file tool.

## Constraints
- Single HTML file; no network requests and no new dependencies. Scan files never enter the repo; only derived numbers do.
- Walk collision and Go-to-room routes stay as they are today (re-check the door-leaf rule: leaves never in a route).
- Draw-call bounds (render-perf) may be re-set, with measurements, if a new material is needed. Idle stays idle.
- HTML growth for this pass: about +15 KB or less.
- Laptop only. No colour or finish options. Leave the lightwell's 2D drawing alone.

## Left to the builder
- Data key names and shapes, as long as they are optional and documented in one comment.
- Fireplace geometry detail, within the measured sizes.
- How the French door is represented: a glazed opening with its threshold and head. If today's walk can pass through that span, it must stay passable.

## Not this pass
- Angled bay side windows: the plan has solid diagonal walls there; cutting angled openings needs new wall geometry.
- The downstand over the reception opening.
- Picture-rail and skirting values for other floors.
- Finishes.
