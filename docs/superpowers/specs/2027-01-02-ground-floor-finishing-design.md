# Ground floor finishing: design

## Intent
The Ground floor now follows the owner's Polycam scan, but the final review left a list of small faults. The owner asked for them to be fixed ("Fix those small faults please"). The goal is that walking round the Ground floor shows nothing that looks broken, and nothing that is plainly missing compared with the scan.

## Goals
1. **Cornice stubs.** No cornice runs around openings that have no lintel: an opening whose head is within 5 cm of the ceiling, or one a glazed span replaces. The short 8 cm trim pieces above the French door go.
2. **Mantel strip.** The chimney breast above the mantel is flush. Gap 13 (the breast recess) gets no lintel box 2 cm proud, and the fireplace's fill is flush with the breast face up to the ceiling. The picture rail still crosses the breast cleanly.
3. **Cutaway flicker.** No coplanar tops between the fireplace stone and the wall at the 1.1 m cut, anywhere along the surround. This includes the 0.9 cm strip either side of the recess and the slot at y ≈ 1010.5.
4. **Rail and skirting joins.**
   - The rail has no 8 cm break at plan y 1208–1216.
   - There are no 0.5 cm steps where a run meets a lintel.
   - There are no stub ends at gap 6 or at the bay piers.
5. **Bay angled sides.** The front bay's two diagonals are solid, with a window in each. The sill and head are measured from the scan, expected to be near the centre sash (0.55 / 3.0). Today they render open to the garden.
6. **Hall dado rail.** A dado rail at the scan's measured height (about 1 m) runs along hall walls while walking, using the same trim pipeline and material as the skirting and picture rail.
7. **Reception downstand.** A beam drops from the ceiling to the scan's measured soffit (about 2.92 m). It spans the opening between the front and rear reception rooms, between the two wall nibs at plan y ≈ 798–832.

## Approach
Extend the per-floor-key approach already used: new optional keys, documented in the one comment in `view3d.js`. The bay diagonals are the exception. They need geometry, and the choice between 3D-only and real walls is made below.

## Constraints
- Floors without the new keys render exactly as today. Floors 0, 2, 3 and 4 must have identical mesh hashes.
- Existing tests stay green. Draw-call bounds are re-set only with measured counts.
- Go-to-room routes are unchanged. Walk collision is unchanged except for the bay diagonals, which are now solid so the walker may no longer pass through them, and the two recorded changes below (the fireplace-wall doors, the west bay pier).
- No network, no new dependencies, and no scan files in the repo.
- HTML growth is +12 KB or less over 1,269,444 B. (The first text said about +8 KB; the controller raised the budget to +12 KB during review, once the bay walls, piers and downstand were measured.)

## Decisions (controller's calls)
- **Bay diagonals.** Use a 3D-only key, `bayWalls`: a list of segments, each with a thickness, a sill and a head, so the window and its frame are built by the windows part. Walk blocks these segments too. The 2D plan drawing is unchanged.
- **Dado rail.** Use the `dadoRail` key (cm). It applies to `hall` areas only.
- **Downstand.** Use `downstands: [[x1, y1, x2, y2, soffitCm]]`. It is 3D only and sits above head height, so walk is unaffected.

## Added by the owner
- Remove Ground gaps 14 and 15, the fireplace-wall doors, which don't exist in the real house. Gap 16 becomes 14. This is a 2D and walk change: the 2D plan no longer draws the two doors, and walk now meets a solid wall along the fireplace wall (only there).

## Changes recorded during execution
- **West bay pier, 2 cm.** Wall ring 1 (the west pier) is extended to x 208, so that it meets the centre window's gap and closes a 2 cm slot that was open full height. This is a 2D and walk change: the plan's wall moves by 2 cm there, and the walk raster with it. The 3D change is the closed slot.

## Out of scope
- Other floors, finishes and colours.
