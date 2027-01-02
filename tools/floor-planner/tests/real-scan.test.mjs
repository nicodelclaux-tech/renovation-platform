// Ground floor from the Polycam scan (Task 1): measured opening heights and the lightwell void.
// gapHeight(fi, i) gives each gap's sill and head (m), from the floor's optional gapHeights
// ({ "<gap index>": [sill cm, head cm] }) or today's defaults (windows 0.85 / 2.1, others 0 / 2.1), the
// head clamped to 2 cm under the ceiling and the sill below the head. Lintels, sills, window frames and
// glass, door architraves and leaves and daylight follow it. voidFixtures are left out of the 3D only.
// Task 2: F.skirting (cm, default 12) sets the board's height; F.pictureRail (cm) adds a 3 × 2 cm rail
// there while walking, across openings whose head is under it.
import { open, assert, probeWalls, partMeshes } from './helpers.mjs';

/* In the page: every Building mesh of floor fi in the export scene (walls full height, at floor level
 * 0), for `fn(meshes, F)`; the export is disposed afterwards. */
const withBuilding = (page, fi, fn, arg) => page.evaluate(([fi, src, arg]) => {
  const V = planner.v3, root = V.exportScene(), fl = root.children[fi], b = fl.getObjectByName('Building');
  fl.position.y = 0; root.updateMatrixWorld(true);
  const meshes = []; b.traverse(o => { if (o.isMesh) meshes.push(o); });
  try { return new Function('return ' + src)()(meshes, planner.plan[fi], arg); }
  finally { V.disposeExport(root); }
}, [fi, fn.toString(), arg]);

// 1. Every gap on the floors with no scan data (0, 2, 3, 4) has today's heights.
export async function gapHeightDefaults() {
  const { page, errors } = await open();
  const bad = await page.evaluate(() => {
    const V = planner.v3, out = [];
    if (typeof V.gapHeight !== 'function') return ['gapHeight is not exposed'];
    for (const fi of [0, 2, 3, 4]) {
      const F = planner.plan[fi], head = Math.min(2.1, F.ceil / 100);
      if (F.gapHeights) out.push(`floor ${fi} has gapHeights`);
      F.gaps.forEach((g, i) => {
        const h = V.gapHeight(fi, i), want = { sill: g[4] ? 0.85 : 0, head };
        if (JSON.stringify(h) !== JSON.stringify(want)) out.push(`floor ${fi} gap ${i}: ${JSON.stringify(h)}`);
      });
    }
    return out;
  });
  assert.equal(bad.join('; '), '', 'default heights');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 1b. Data out of range is clamped: a head above the ceiling to 2 cm under it, a head under the sill up
//     to the sill + 0.3 m (and never under 0.3 m), the sill to [0, head - 0.15].
export async function gapHeightClamps() {
  const { page, errors } = await open();
  const r = await page.evaluate(() => {
    const V = planner.v3, F = planner.plan[1], saved = F.gapHeights;
    F.gapHeights = Object.assign({}, saved, { 8: [400, 500], 5: [250, 200], 7: [-20, 5] });
    try { return { a: V.gapHeight(1, 8), b: V.gapHeight(1, 5), c: V.gapHeight(1, 7) }; }
    finally { F.gapHeights = saved; }
  });
  assert(r.a && Math.abs(r.a.head - 3.28) < 1e-9 && r.a.sill < r.a.head, 'head clamped under the ceiling: ' + JSON.stringify(r.a));
  assert(r.b && r.b.head >= r.b.sill + 0.15 - 1e-9 && r.b.sill >= 0 && r.b.head <= 3.28 + 1e-9, 'sill under the head: ' + JSON.stringify(r.b));
  assert(Math.abs(r.b.head - 2.8) < 1e-9, 'a head under the sill rises to the sill + 0.3: ' + JSON.stringify(r.b));
  assert(r.c && r.c.head >= 0.3 - 1e-9 && r.c.sill === 0, 'a head of at least 0.3 m: ' + JSON.stringify(r.c));
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. The bay's centre window runs from 55 cm to 3.0 m, and its glass with it.
export async function bayWindowIsTall() {
  const { page, errors } = await open();
  const r = await page.evaluate(() => {
    const V = planner.v3; if (typeof V.gapHeight !== 'function') return null;
    const k = V.openings(1).filter(o => o.kind === 'window').findIndex(o => o.i === 8);
    return { h: V.gapHeight(1, 8), w: V.windowInfo(1)[k] };
  });
  assert(r, 'gapHeight is exposed');
  assert.equal(JSON.stringify(r.h), JSON.stringify({ sill: 0.55, head: 3 }), 'gap 8 heights');
  assert(r.w.y1 >= 2.9 && r.w.y0 <= 0.65, 'bay glass from ' + r.w.y0 + ' to ' + r.w.y1);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3. A ray up through each measured gap meets the lintel's underside at the measured head (2 cm);
//    where the head is at the ceiling there is no lintel below it.
export async function lintelFollowsHead() {
  const { page, errors } = await open();
  const ok = await page.evaluate(() => typeof planner.v3.gapHeight === 'function' && !!planner.plan[1].gapHeights);
  assert(ok, 'gapHeight and Ground gapHeights exist');
  const rays = await page.evaluate(() => {
    const V = planner.v3, F = planner.plan[1], wins = V.openings(1).filter(o => o.kind === 'window'), info = V.windowInfo(1);
    return Object.keys(F.gapHeights).map(Number).map(i => {
      const o = V.openings(1)[i], h = V.gapHeight(1, i);
      // windows: on the room half of the wall, clear of frame, bars and glass (they keep to the outer half)
      const w = o.kind === 'window' ? info[wins.indexOf(wins.find(q => q.i === i))] : null;
      const n = w ? w.normal : [0, 0];
      return { i, h, ceil: F.ceil / 100, x: o.x + n[0] * o.depth / 4, z: o.z + n[1] * o.depth / 4, y: w ? h.sill + 0.1 : 0.5 };
    });
  });
  assert(rays.length >= 4, 'measured gaps: ' + rays.length);
  const hits = await withBuilding(page, 1, (meshes, F, rays) => rays.map(r => {
    const hit = new THREE.Raycaster(new THREE.Vector3(r.x, r.y, r.z), new THREE.Vector3(0, 1, 0), 0, 10).intersectObjects(meshes, false)[0];
    return hit ? hit.point.y : null;
  }), rays);
  rays.forEach((r, k) => {
    const y = hits[k], where = `gap ${r.i} (head ${r.h.head})`;
    if (r.h.head >= r.ceil - 0.05) assert(y === null || y >= r.h.head - 0.02, `no lintel under the ceiling in ${where}: hit at ${y}`);
    else assert(y !== null && Math.abs(y - r.h.head) <= 0.02, `lintel underside at the head in ${where}: hit at ${y}`);
  });
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 4. The front lightwell (Ground fixture 1) is a void: nothing of the Ground building stands above
//    5 cm inside it (rays down, 2 cm in from its outline). The plan still draws it, and walks round it as before.
export async function lightwellNotExtruded() {
  const { page, errors } = await open();
  const high = await withBuilding(page, 1, (meshes, F) => {
    const p = F.fixtures[1], o = F.origin, out = [];
    const inside = (x, y) => { let r = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) r = !r; return r; };
    const edge = (x, y) => { let d = Infinity; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const ax = p[j], ay = p[j + 1], bx = p[i], by = p[i + 1], L = (bx - ax) ** 2 + (by - ay) ** 2, t = L ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L)) : 0; d = Math.min(d, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay))); } return d; };
    // rays down from just under the ceiling on a 10 cm grid
    const xs = p.filter((_, i) => !(i % 2)), ys = p.filter((_, i) => i % 2), top = F.ceil / 100 - 0.01;
    for (let x = Math.min(...xs) + 1; x < Math.max(...xs); x += 10) for (let y = Math.min(...ys) + 1; y < Math.max(...ys); y += 10) {
      if (!inside(x, y) || edge(x, y) <= 2) continue;
      const hit = new THREE.Raycaster(new THREE.Vector3((o[0] + x) / 100, top, (o[1] + y) / 100), new THREE.Vector3(0, -1, 0), 0, 10).intersectObjects(meshes, false)[0];
      if (hit && hit.point.y > 0.05) { out.push([Math.round(x), Math.round(y), +hit.point.y.toFixed(2)]); if (out.length > 5) return out; }
    }
    return out;
  });
  assert.equal(JSON.stringify(high), '[]', 'Ground building above 5 cm in the lightwell');
  const plan = await page.evaluate(() => {
    const F = planner.plan[1], svg = planner.floorSVG(1);
    return { n: (svg.match(/class="fix"/g) || []).length, want: F.fixtures.length, voids: F.voidFixtures, cell: planner.v3.cell(1, 60, 1400) };
  });
  assert.equal(JSON.stringify(plan.voids), '[1]', 'Ground voidFixtures');
  assert.equal(plan.n, plan.want, 'every fixture, the lightwell too, is drawn in the plan');
  assert.equal(plan.cell, 3, 'the lightwell is still joinery in the plan raster');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 5. The scan data changes nothing about walking: the Ground walk grid and every Go-to-room glide are
//    the same with gapHeights, voidFixtures and glazedSpans removed and present.
export async function walkUnchangedByHeights() {
  const { page, errors } = await open();
  const probe = () => page.evaluate(() => {
    const V = planner.v3, fi = 1, F = planner.plan[fi], wk = V.walkable(fi);
    let grid = '';
    for (let y = 0; y < F.h; y += 20) for (let x = 0; x < F.w; x += 20) grid += wk.canStand(x, y, V.WALK.radius) ? 1 : 0;
    const vps = V.roomList(fi).filter(r => !r.outdoor).map(r => [V.roomViewpoint(fi, r.i), r.poly]).filter(v => v[0]), routes = [];
    for (const [a] of vps) for (const [b, poly] of vps) if (a !== b) routes.push(V.walkRoute(wk, a, V.openStart(wk, b, poly) || b));
    return { grid, routes: JSON.stringify(routes), n: routes.filter(Boolean).length, has: !!(F.gapHeights && F.voidFixtures && F.glazedSpans) };
  });
  const present = await probe();
  assert(present.has, 'Ground has gapHeights, voidFixtures and glazedSpans');
  const KEYS = ['gapHeights', 'voidFixtures', 'glazedSpans'];
  await page.evaluate(KEYS => { const F = planner.plan[1]; window.__keys = {}; for (const k of KEYS) { window.__keys[k] = F[k]; delete F[k]; } }, KEYS);
  const removed = await probe();
  await page.evaluate(() => Object.assign(planner.plan[1], window.__keys));
  assert(present.n >= 1 && present.grid.includes('1'), 'glides found: ' + present.n);
  assert.equal(present.grid, removed.grid, 'walk grid');
  assert.equal(present.routes, removed.routes, 'glides');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 6. The rear French door is one glazed span: from the room, a ray at 1.5 m through its middle meets
//    glass, and one at 3.0 m the wall filling the hole over its head. The gaps it replaces draw
//    nothing of their own (real-daylight counts its light patch).
export async function frenchDoorSpan() {
  const { page, errors } = await open();
  const r = await page.evaluate(() => {
    const V = planner.v3; if (typeof V.glazedSpans !== 'function') return null;
    const s = V.glazedSpans(1)[0], g = V.glazedInfo(1)[0];
    return s && { s, g, replaced: [1, 12].map(i => V.gapReplaced(1, i)) };
  });
  assert(r, 'a Ground glazed span');
  assert.equal(JSON.stringify(r.replaced), '[true,true]', 'gaps 1 and 12 replaced');
  assert(Math.abs(r.s.sill - 0.1) < 1e-9 && Math.abs(r.s.head - 2.8) < 1e-9, 'threshold 10, head 280: ' + JSON.stringify(r.s));
  assert(r.g.normal[1] === 1, 'the span faces into the room (+z): ' + r.g.normal);
  // rays from 1 m inside the room, square on, at the span's middle (clear of the meeting rail and mullions)
  const hits = await withBuilding(page, 1, (meshes, F, s) => [1.5, 3.0].map(y => {
    const h = new THREE.Raycaster(new THREE.Vector3(s.x + 0.2, y, s.z + 1), new THREE.Vector3(0, 0, -1), 0, 2).intersectObjects(meshes, false)[0];
    return h && { z: h.point.z, glass: !!h.object.material.transparent };
  }), r.s);
  assert(hits[0] && hits[0].glass, 'glass at 1.5 m: ' + JSON.stringify(hits[0]));
  assert(hits[1] && !hits[1].glass && Math.abs(hits[1].z - (r.s.z + r.s.depth / 2)) < 0.01, 'the fill at 3.0 m on the wall line: ' + JSON.stringify(hits[1]));
  // the windows part draws nothing for the replaced gaps
  const own = await page.evaluate(() => {
    const V = planner.v3, part = V.parts.find(p => p.name === 'windows'), F = planner.plan[1], o = F.origin;
    const mat = () => new THREE.MeshStandardMaterial(), wallMats = [mat(), mat()];
    const ctx = { fi: 1, F, cutaway: false, walking: true, export: false, light: true, wallH: F.ceil / 100, wallMats, mat, toWorldXZ: (f, x, y) => [(o[0] + x) / 100, (o[1] + y) / 100] };
    const out = part.build(ctx), ops = out.map(m => m.userData.op);
    out.forEach(m => m.geometry.dispose());
    return { gaps: ops.filter(i => i === 1 || i === 12).length, span: ops.filter(i => i === 'span0').length };
  });
  assert.equal(own.gaps, 0, 'nothing drawn for gaps 1 and 12');
  assert(own.span >= 7, 'frame, mullions, rail and glass for the span: ' + own.span);
  assert.equal(errors.join('\n'), '', 'page errors');
}

/* Floor f in 3D with no furniture, walking or in the cutaway overview. */
async function show3d(f, walk) {
  const h = await open(), { page } = h;
  await page.click('[data-mode="3d"]'); await page.waitForTimeout(900);
  await page.evaluate(f => { planner.state.view.floor = f; planner.layout().items = []; planner.renderAll(); planner.v3.dirtyFurn = planner.v3.dirtyBuild = true; }, f);
  if (walk) { await page.click('#walkBtn'); await page.waitForTimeout(500); }
  await page.waitForFunction(() => !planner.v3.dirtyBuild && !planner.v3.dirtyFurn, null, { timeout: 6000 });
  return h;
}
/* Of the probed faces, those whose rays at the two heights stop `proud` m apart (±2 mm). */
const stepped = (faces, proud) => faces.filter(({ d }) => Math.abs(d[0] - d[1] - proud) < 0.002);

// 7. Ground's skirting is 22 cm: a ray at 20 cm meets the board's face 1.5 cm proud, one at 24 cm the wall.
export async function groundSkirtingIs22() {
  const { page, errors } = await show3d(1, true);
  const faces = await probeWalls(page, { f: 1, ys: [0.24, 0.2] }), on = stepped(faces, 0.015);
  assert.equal(await page.evaluate(() => planner.plan[1].skirting), 22, 'Ground skirting');
  assert(faces.length > 30 && on.length > faces.length * 0.8, `board at 20 cm, wall at 24 cm (${on.length} of ${faces.length})`);
  assert(on.every(({ d }) => Math.abs(d[0] - 0.3) < 0.002), 'at 24 cm the ray reaches the wall face');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 8. Floors without the key keep the 12 cm board: on floor 2 a ray at 14 cm reaches the wall.
export async function otherFloorsSkirting12() {
  const { page, errors } = await show3d(2, true);
  const faces = await probeWalls(page, { f: 2, ys: [0.14, 0.06] }), on = stepped(faces, 0.015);
  assert(faces.length > 30 && on.length > faces.length * 0.8, `board at 6 cm, wall at 14 cm (${on.length} of ${faces.length})`);
  assert(on.every(({ d }) => Math.abs(d[0] - 0.3) < 0.002), 'at 14 cm the ray reaches the wall face');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 9. Walking on Ground, rays at 2.85 m toward the reception's walls, all four ways, meet the picture rail
//    2 cm proud (the wall at 2.95 m). The overview and the export build no rail.
export async function pictureRailWhileWalking() {
  const { page, errors } = await show3d(1, true);
  assert.equal(await page.evaluate(() => planner.plan[1].pictureRail), 285, 'Ground picture rail');
  const faces = await probeWalls(page, { f: 1, ys: [2.95, 2.85], kind: 'living' }), on = stepped(faces, 0.02);
  const ways = new Set(on.map(({ dir }) => dir.join()));
  assert(on.length > faces.length * 0.6 && ways.size === 4, `rail on the reception walls (${on.length} of ${faces.length}, ${ways.size} ways)`);
  const top = async flags => Math.max(...(await partMeshes(page, flags))[1].meshes.flatMap(m => m.tris.flat().map(v => v[1])));
  const walkTop = await top({ walking: true });
  assert(Math.abs(walkTop - 286.5) < 0.01, 'the rail is 3 cm tall round 2.85 m: top at ' + walkTop);
  assert(Math.abs(await top({}) - 22) < 0.01, 'no rail in the overview');
  assert(Math.abs(await top({ export: true }) - 22) < 0.01, 'no rail in the export');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 10. No other floor has a rail: walking, the skirting part builds nothing over its 12 cm board.
export async function noRailOnOtherFloors() {
  const { page, errors } = await show3d(1, false);
  const floors = await partMeshes(page, { walking: true });
  for (const [fi, { meshes }] of floors.entries()) if (fi !== 1) {
    const top = Math.max(...meshes.flatMap(m => m.tris.flat().map(v => v[1])));
    assert(Math.abs(top - 12) < 0.01, `floor ${fi}: top of the skirting part at ${top} cm`);
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 11. The French door's threshold (10 cm) is under the board: the skirting breaks across the span's
//     width and its band is cut to the span, as at a door; walking, the rail breaks across the wall filling over its head.
export async function skirtingBreaksAtFrenchDoor() {
  const { page, errors } = await show3d(1, false);
  const s = await page.evaluate(() => planner.plan[1].glazedSpans[0]);
  for (const flags of [{}, { walking: true }]) {
    const [board, band] = (await partMeshes(page, flags))[1].meshes, bad = [];
    for (const m of [board, band]) for (const t of m.tris) for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8 - i; j++) {
      const v = [0, 1, 2].map(k => (t[0][k] * i + t[1][k] * j + t[2][k] * (8 - i - j)) / 8);
      const [x0, x1] = v[1] > 200 ? s.fill : [s.x0, s.x1];
      // the board nowhere in front of the span; the band (a floor shadow) not in its rectangle
      if (v[0] > x0 + 0.5 && v[0] < x1 - 0.5 && Math.abs(v[2] - s.y) < (m === board ? 15 : s.depth / 2 - 0.5)) bad.push(`${m.name} ${v.map(Math.round)}`);
    }
    assert(!bad.length, `${JSON.stringify(flags)}: ${bad.length} points across the span: ${[...new Set(bad)].slice(0, 8).join('; ')}`);
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

/* The Ground rail's fronts, walking: [[x, y], [x, y]] plan cm at their foot (283.5 cm), one per run, from
 * the front faces (upright, longer than 6 cm: not the ends, top or underside). */
const railFronts = async page => (await partMeshes(page, { walking: true }))[1].meshes[0].tris.flatMap(t => {
  const foot = t.filter(v => Math.abs(v[1] - 283.5) < 0.01), head = t.filter(v => Math.abs(v[1] - 286.5) < 0.01);
  return foot.length === 2 && head.length === 1 && Math.hypot(foot[0][0] - foot[1][0], foot[0][2] - foot[1][2]) > 6 ? [foot.map(v => [v[0], v[2]])] : [];
});

// 12. The rail is on the walls of living rooms only: every run fronts the reception, none the hall or
//     the bathroom (the scan has a dado rail in the hall, nothing in the bathroom); pictureRailWhileWalking
//     finds it on all four reception walls.
export async function railInLivingRoomsOnly() {
  const { page, errors } = await show3d(1, false);
  const fronts = await railFronts(page);
  assert(fronts.length > 10, 'rail runs: ' + fronts.length);
  const kinds = await page.evaluate(fronts => {
    const F = planner.plan[1], inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
    return fronts.map(([a, b]) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const out = [];
      for (const s of [1, -1]) for (const u of [5, 15]) { const ar = F.areas.find(ar => inPoly(m[0] + s * n[0] * u, m[1] + s * n[1] * u, ar.p)); if (ar) out.push(ar.k); }
      return [...new Set(out)].join('+') || 'none';
    });
  }, fronts);
  const bad = kinds.map((k, i) => [k, fronts[i].map(p => p.map(Math.round))]).filter(([k]) => k !== 'living');
  assert(!bad.length, `rail runs not fronting the reception: ${JSON.stringify(bad.slice(0, 10))}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 13. Along every rail run (3 cm clear of its ends, where corners are mitred), the rail's front is
//     2 ± 1 cm from the wall or lintel behind it: no wedge where a lintel is out of line with its wall.
export async function railProudOfItsWall() {
  const { page, errors } = await show3d(1, false);
  const fronts = await railFronts(page);
  const bad = await withBuilding(page, 1, (meshes, F, fronts) => {
    const o = F.origin, out = [];
    for (const [a, b] of fronts) {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      for (let t = 3; t <= L - 3; t += Math.max(1, (L - 6) / Math.ceil((L - 6) / 5))) {
        const x = a[0] + d[0] * t, y = a[1] + d[1] * t;
        const hits = [1, -1].map(s => new THREE.Raycaster(new THREE.Vector3((o[0] + x) / 100, 2.85, (o[1] + y) / 100), new THREE.Vector3(-d[1] * s, 0, d[0] * s), 0, 0.1).intersectObjects(meshes, false)[0]).filter(Boolean);
        const cm = hits.length ? Math.min(...hits.map(h => h.distance)) * 100 : null;
        if (cm === null || cm < 1 - 0.01 || cm > 3 + 0.01) out.push(`${Math.round(x)},${Math.round(y)}: ${cm === null ? 'no wall within 10 cm' : cm.toFixed(1) + ' cm'}`);
        if (L <= 6) break;
      }
    }
    return out;
  }, fronts);
  assert(fronts.length > 10 && !bad.length, `${bad.length} rail points off 2 ± 1 cm: ${bad.slice(0, 12).join('; ')}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// Task 3: the reception fireplace (Ground fixture 2, F.fireplaces) is a stone surround with a black
// insert and a slate hearth, in place of the 0.9 m joinery box. The fixture runs along plan y against
// the breast's face (plan x 72) and faces +x; centred at y 1039.5. The walk raster keeps the fixture.
const FP = { face: 72, y: 1039.5 };
/* The first Ground building hit of a ray down from 3.2 m at plan (x, y): { y, color } or null. */
const downAt = (page, pts) => withBuilding(page, 1, (meshes, F, pts) => pts.map(([x, y]) => {
  const o = F.origin, h = new THREE.Raycaster(new THREE.Vector3((o[0] + x) / 100, 3.2, (o[1] + y) / 100), new THREE.Vector3(0, -1, 0), 0, 4).intersectObjects(meshes, false)[0];
  return h ? { y: +h.point.y.toFixed(4), color: h.object.material.color.getHexString() } : null;
}), pts);

// 14. No flat top at 0.9 m over fixture 2 any more (rays down on a 3 cm grid inside it).
export async function fireplaceReplacesBox() {
  const { page, errors } = await open();
  const fp = await page.evaluate(() => planner.plan[1].fireplaces);
  assert(fp && fp[0] && fp[0].fixture === 2, 'Ground fireplaces names fixture 2: ' + JSON.stringify(fp));
  const pts = [];
  for (let x = 52; x < 80; x += 3) for (let y = 999; y < 1081; y += 3) pts.push([x, y]);
  const hits = await downAt(page, pts), box = hits.map((h, i) => h && Math.abs(h.y - 0.9) < 0.01 ? pts[i] : null).filter(Boolean);
  assert.equal(JSON.stringify(box.slice(0, 6)), '[]', 'a 0.9 m top over fixture 2');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 15. The mantel shelf's top is at 1.25 m: a ray down at its centre (9 cm out from the breast).
export async function mantelAt125() {
  const { page, errors } = await open();
  const [h] = await downAt(page, [[FP.face + 9, FP.y]]);
  assert(h && Math.abs(h.y - 1.25) <= 0.02 && h.color === 'c9bea8', 'mantel top: ' + JSON.stringify(h));
  // in the cutaway overview nothing of the part stands above the 1.1 m cut; full height it reaches 1.25 m
  const top = await page.evaluate(() => {
    const V = planner.v3, part = V.parts.find(p => p.name === 'fireplace'), F = planner.plan[1], o = F.origin;
    if (!part) return null;
    const mat = () => new THREE.MeshStandardMaterial(), wallMats = [mat(), mat()];
    return [true, false].map(cutaway => {
      const ctx = { fi: 1, F, cutaway, walking: false, export: false, light: true, wallH: cutaway ? 1.1 : F.ceil / 100, wallMats, mat, toWorldXZ: (f, x, y) => [(o[0] + x) / 100, (o[1] + y) / 100] };
      let y = -Infinity;
      for (const m of part.build(ctx)) {
        m.updateMatrix(); m.geometry.applyMatrix4(m.matrix); m.geometry.computeBoundingBox();
        // (full height, the wall filling the breast's recess over the insert runs up to the recess's head)
        if (cutaway || m.material !== wallMats[1]) y = Math.max(y, m.geometry.boundingBox.max.y);
        m.geometry.dispose();
      }
      return y;
    });
  });
  assert(top && top[0] <= 1.1 + 1e-6, 'cutaway: the fireplace clipped at 1.1 m, top at ' + top);
  assert(top && Math.abs(top[1] - 1.25) < 1e-6, 'full height: the surround top at 1.25 m: ' + top);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 16. The slate hearth: a ray down 30 cm in front of the breast stops at the hearth, ≤ 3 cm up.
export async function hearthInFront() {
  const { page, errors } = await open();
  const [h] = await downAt(page, [[FP.face + 30, FP.y]]);
  assert(h && h.y <= 0.03 && h.y > 0.005 && h.color === '2b2e31', 'hearth: ' + JSON.stringify(h));
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 17. Walking, facing the fireplace from 2.2 m, the pixel at the insert's centre is dark (luminance < 0.2).
export async function insertIsDark() {
  const { page, errors } = await show3d(1, true);
  const r = await page.evaluate(({ face, y }) => {
    const V = planner.v3, F = planner.plan[1], o = F.origin;
    V.wp = { x: face + 220, y }; V.yaw = Math.atan2(220, 0); V.pitch = -0.15; V.eye = 1.6; V.placeWalker();
    for (const h of V.lightingHooks) if (h.frame) h.frame(V);
    V.camera.updateMatrixWorld(); V.renderer.render(V.scene, V.camera);
    const el = V.renderer.domElement, W = el.width, H = el.height, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.drawImage(el, 0, 0);
    const p = new THREE.Vector3((o[0] + face + 6) / 100, 0.5, (o[1] + y) / 100).project(V.camera);
    const sx = Math.round((p.x + 1) / 2 * W), sy = Math.round((1 - p.y) / 2 * H), d = g.getImageData(sx, sy, 1, 1).data;
    const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return { sx, sy, W, H, rgb: [...d.slice(0, 3)], lum: 0.2126 * lin(d[0]) + 0.7152 * lin(d[1]) + 0.0722 * lin(d[2]) };
  }, FP);
  assert(r.sx > 0 && r.sx < r.W && r.sy > 0 && r.sy < r.H, 'insert on screen: ' + JSON.stringify(r));
  assert(r.lum < 0.2, 'insert luminance: ' + JSON.stringify(r));
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 18. The fireplace changes nothing about walking: the Ground walk grid is the same without it, and
//     fixture 2 is still joinery in the plan raster.
export async function walkUnchangedByFireplace() {
  const { page, errors } = await open();
  const grid = () => page.evaluate(() => {
    const V = planner.v3, F = planner.plan[1], wk = V.walkable(1);
    let s = ''; for (let y = 0; y < F.h; y += 10) for (let x = 0; x < F.w; x += 10) s += wk.canStand(x, y, V.WALK.radius) ? 1 : 0;
    return { s, cell: V.cell(1, 77, 1040), has: !!F.fireplaces };
  });
  const present = await grid();
  await page.evaluate(() => { const F = planner.plan[1]; window.__fp = F.fireplaces; delete F.fireplaces; });
  const removed = await grid();
  await page.evaluate(() => { planner.plan[1].fireplaces = window.__fp; });
  assert(present.has, 'Ground has fireplaces');
  assert.equal(present.cell, 3, 'fixture 2 is joinery in the plan raster');
  assert.equal(present.s, removed.s, 'walk grid');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 19. In the cutaway, the 1.1 m cut over the back of the surround is stone alone: a ray down at plan
//     x 73 over the fireplace's centre meets no other top (the recess's wall filling) at the cut.
export async function cutawayTopIsStone() {
  const { page, errors } = await open();
  const r = await page.evaluate(({ face, y }) => {
    const V = planner.v3, part = V.parts.find(p => p.name === 'fireplace'), F = planner.plan[1], o = F.origin;
    const mat = c => new THREE.MeshStandardMaterial({ color: c }), wallMats = [mat('#ff0000'), mat('#00ff00')];
    const ctx = { fi: 1, F, cutaway: true, walking: false, export: false, light: true, wallH: 1.1, wallMats, mat: c => mat(c), toWorldXZ: (f, x, y) => [(o[0] + x) / 100, (o[1] + y) / 100] };
    const meshes = part.build(ctx);
    meshes.forEach(m => m.updateMatrixWorld(true));
    const hits = new THREE.Raycaster(new THREE.Vector3((o[0] + face + 1) / 100, 3, (o[1] + y) / 100), new THREE.Vector3(0, -1, 0), 0, 4).intersectObjects(meshes, false);
    meshes.forEach(m => m.geometry.dispose());
    return hits.filter(h => Math.abs(h.point.y - 1.1) < 1e-4).map(h => [].concat(h.object.material)[h.face.materialIndex || 0].color.getHexString());
  }, FP);
  assert.equal(JSON.stringify(r), '["c9bea8"]', 'tops at the 1.1 m cut');
  assert.equal(errors.join('\n'), '', 'page errors');
}
