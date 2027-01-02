// Ground floor from the Polycam scan (Task 1): measured opening heights and the lightwell void.
// gapHeight(fi, i) gives each gap's sill and head (m), from the floor's optional gapHeights
// ({ "<gap index>": [sill cm, head cm] }) or today's defaults (windows 0.85 / 2.1, others 0 / 2.1), the
// head clamped to 2 cm under the ceiling and the sill below the head. Lintels, sills, window frames and
// glass, door architraves and leaves and daylight follow it. voidFixtures are left out of the 3D only.
// Task 2: F.skirting (cm, default 12) sets the board's height; F.pictureRail (cm) adds a 3 × 2 cm rail
// there while walking, across openings whose head is under it.
import { open, assert, probeWalls, partMeshes, floorHashes } from './helpers.mjs';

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
        // (full height, the wall filling the breast's recess over the insert runs up to the ceiling)
        if (cutaway || ![].concat(m.material).includes(wallMats[1])) y = Math.max(y, m.geometry.boundingBox.max.y);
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

// Ground floor finishing, Task 1 (trim clean-up): no cornice where there is no lintel, the chimney
// breast flush above the mantel, no coplanar tops at the cutaway's cut, and the trim joins.

/* The Ground cornice's wall line while walking (its profile's [0, 8 cm] point, where it meets the wall):
 * one { p, q, n } per quad, plan cm, n the unit normal out into the room. */
const corniceLine = page => page.evaluate(() => {
  const V = planner.v3, F = planner.plan[1], o = F.origin, part = V.parts.find(p => p.name === 'ceilings'), trim = new THREE.MeshStandardMaterial();
  const ctx = { fi: 1, F, cutaway: false, walking: true, export: false, light: true, wallH: F.ceil / 100, wallMats: [trim, trim], mat: () => trim, toWorldXZ: (f, x, y) => [(o[0] + x) / 100, (o[1] + y) / 100] };
  const meshes = part.build(ctx), a = meshes[1].geometry.attributes.position, H = F.ceil - 8, out = [];
  for (let i = 0; i < a.count; i += 3) {
    const t = [0, 1, 2].map(k => [a.getX(i + k) * 100 - o[0], a.getY(i + k) * 100, a.getZ(i + k) * 100 - o[1]]);
    const wall = t.filter(v => Math.abs(v[1] - H) < 0.01), next = t.find(v => Math.abs(v[1] - (H + 1.5)) < 0.01);
    if (wall.length !== 2 || !next || Math.hypot(wall[0][0] - wall[1][0], wall[0][2] - wall[1][2]) < 0.5) continue;
    // out from the wall line toward the profile's next point (1.5 cm out)
    const d = [wall[1][0] - wall[0][0], wall[1][2] - wall[0][2]], L = Math.hypot(...d), n = [-d[1] / L, d[0] / L];
    const s = Math.sign((next[0] - wall[0][0]) * n[0] + (next[2] - wall[0][2]) * n[1]);
    out.push({ p: [wall[0][0], wall[0][2]], q: [wall[1][0], wall[1][2]], n: [n[0] * s, n[1] * s] });
  }
  meshes.forEach(m => m.geometry.dispose());
  return out;
});

/* Whether plan point v is on the cornice's wall line (within 0.3 cm of one of its quads' wall edges). */
const covered = (line, v) => line.some(({ p, q }) => {
  const d = [q[0] - p[0], q[1] - p[1]], L2 = d[0] ** 2 + d[1] ** 2, t = Math.max(0, Math.min(1, ((v[0] - p[0]) * d[0] + (v[1] - p[1]) * d[1]) / L2));
  return Math.hypot(p[0] + d[0] * t - v[0], p[1] + d[1] * t - v[1]) < 0.3;
});

// 20b. The cornice turns the bay's main corners: the short wall faces (421, 1302)–(421, 1309) on ring 3 and
//      (101, 1302)–(101, 1310) on ring 7, whose next edge is buried in the bay wall, keep their cornice (no
//      dark slot between the room's cornice and the bay wall's).
export async function corniceTurnsBayCorners() {
  const { page, errors } = await open();
  const line = await corniceLine(page), bare = [];
  for (const [x, y0, y1] of [[421, 1302, 1309], [101, 1302, 1310]]) for (let y = y0; y <= y1; y += 0.5) if (!covered(line, [x, y])) bare.push(`${x},${y}`);
  assert(!bare.length, `${bare.length} points of the bay corners without cornice: ${bare.slice(0, 10).join('; ')}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 20. No cornice runs round an opening that has no lintel: sampled every 2 cm, no point of the cornice's
//     wall line lies on gaps 2, 3, 4 or 7 (head at the ceiling), their wall faces included (0.25 cm
//     either side), away from their jambs (12 cm along: the cornice may return into a jamb's reveal);
//     and every point of the wall line has a wall, lintel or span filling within 1.5 cm behind it just
//     under the cornice (so nothing of the old rings over gaps 1 and 12, which the glazed span replaces,
//     is left floating).
//     (Not the brief's "gap plus 10 cm" across the wall: the real cornice runs on wall faces a few cm off
//     the traced openings, at y 304 by gap 2 and y 333 by gaps 3 and 4. A lintel's cornice would lie on
//     the opening's own faces, which the narrow band catches.)
export async function noCorniceOverHeadlessGaps() {
  const { page, errors } = await open();
  const line = await corniceLine(page), gaps = await page.evaluate(() => planner.plan[1].gaps);
  assert(line.length > 50, 'cornice quads: ' + line.length);
  const inside = [];
  for (const gi of [2, 3, 4, 7]) {
    const [gx, gy, gw, gh] = gaps[gi], alongX = gw >= gh, ax = alongX ? 12 : -0.25, ay = alongX ? -0.25 : 12;
    for (const { p, q } of line) {
      const k = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 2));
      for (let j = 0; j <= k; j++) {
        const v = [p[0] + (q[0] - p[0]) * j / k, p[1] + (q[1] - p[1]) * j / k];
        if (v[0] > gx + ax && v[0] < gx + gw - ax && v[1] > gy + ay && v[1] < gy + gh - ay) inside.push(`gap ${gi}: ${v.map(Math.round)}`);
      }
    }
  }
  assert(!inside.length, `${inside.length} cornice points over headless openings: ${[...new Set(inside)].slice(0, 8).join('; ')}`);
  const loose = await withBuilding(page, 1, (meshes, F, line) => {
    const o = F.origin, out = [];
    for (const { p, q, n } of line) for (const f of [0.2, 0.5, 0.8]) {
      const x = p[0] + (q[0] - p[0]) * f + n[0], y = p[1] + (q[1] - p[1]) * f + n[1];
      const h = new THREE.Raycaster(new THREE.Vector3((o[0] + x) / 100, (F.ceil - 9) / 100, (o[1] + y) / 100), new THREE.Vector3(-n[0], 0, -n[1]), 0, 0.025).intersectObjects(meshes, false)[0];
      if (!h || h.distance > 0.015) out.push(`${Math.round(x)},${Math.round(y)}`);
    }
    return out;
  }, line);
  assert(!loose.length, `${loose.length} cornice points with nothing behind them: ${[...new Set(loose)].slice(0, 12).join('; ')}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 21. The chimney breast is flush above the mantel: rays in -x at 1.5, 2.2 and 3.0 m along y 965–1115
//     (the recess, y 1010–1069, and the breast either side of it) first meet a surface at plan x 72 ± 0.5.
//     (The brief's y 1020–1060 alone is flush even before: the lintel and the old fill were both at 74.)
export async function breastFlushAboveMantel() {
  const { page, errors } = await open();
  const bad = await withBuilding(page, 1, meshes => {
    const o = planner.plan[1].origin, out = [];
    for (const yh of [1.5, 2.2, 3.0]) for (let y = 965; y <= 1115; y += 5) {
      const h = new THREE.Raycaster(new THREE.Vector3((o[0] + 150) / 100, yh, (o[1] + y) / 100), new THREE.Vector3(-1, 0, 0), 0, 2).intersectObjects(meshes, false)[0];
      const x = h ? h.point.x * 100 - o[0] : null;
      if (x === null || Math.abs(x - 72) > 0.5) out.push(`${yh} m, y ${y}: ${x === null ? 'no hit' : x.toFixed(2)}`);
    }
    return out;
  });
  assert(!bad.length, `${bad.length} rays off the breast face: ${bad.slice(0, 10).join('; ')}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 22. In the cutaway overview, rays down on a 2 cm grid over the surround's footprint (x 45.5–91.5,
//     y 956.5–1122.5: either side of the breast face, the 1 cm strip behind it and the slot at y ≈ 1010.5)
//     never meet two materials at the same height: no z-fighting tops at the 1.1 m cut.
export async function cutawayFireplaceNoCoplanar() {
  const { page, errors } = await show3d(1, false);
  const r = await page.evaluate(() => {
    const V = planner.v3, F = planner.plan[1], o = F.origin, y0 = V.floorElev(1), meshes = [];
    V.building.updateMatrixWorld(true); V.building.traverse(m => { if (m.isMesh) meshes.push(m); });
    const out = [];
    let tops = 0;
    for (let x = 45.5; x <= 91.5; x += 2) for (let y = 956.5; y <= 1122.5; y += 2) {
      const hits = new THREE.Raycaster(new THREE.Vector3((o[0] + x) / 100, y0 + 3, (o[1] + y) / 100), new THREE.Vector3(0, -1, 0), 0, 4).intersectObjects(meshes, false);
      const mats = hits.map(h => ({ y: h.point.y, m: [].concat(h.object.material)[h.face.materialIndex || 0].uuid }));
      if (mats.some(h => Math.abs(h.y - y0 - 1.1) < 1e-4)) tops++;
      for (let i = 0; i < mats.length; i++) for (let j = i + 1; j < mats.length; j++) if (Math.abs(mats[i].y - mats[j].y) < 2e-4 && mats[i].m !== mats[j].m) out.push(`${x},${y} at ${(mats[i].y - y0).toFixed(3)}`);
    }
    return { cutaway: V.cutaway && !V.walk, tops, out: [...new Set(out)] };
  });
  assert(r.cutaway && r.tops > 500, 'cutaway tops probed: ' + JSON.stringify([r.cutaway, r.tops]));
  assert(!r.out.length, `${r.out.length} coplanar tops: ${r.out.slice(0, 10).join('; ')}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 23. Walking, the rail on the fireplace wall's alcove (plan y 1122–1294) is one front at x ≈ 45, with no
//     break over 1 cm (the wall has no openings now: its two doors, never in the house, are gone), and
//     no other rail front runs there.
export async function railContinuousOnFireplaceWall() {
  const { page, errors } = await show3d(1, false);
  const fronts = (await railFronts(page)).filter(([a, b]) => Math.max(a[0], b[0]) < 70 && Math.abs(a[0] - b[0]) < 0.5 && Math.min(a[1], b[1]) < 1294 && Math.max(a[1], b[1]) > 1122);
  const off = fronts.filter(([a]) => Math.abs(a[0] - 45) > 0.5);
  assert(!off.length, 'rail fronts off the wall: ' + JSON.stringify(off.map(f => f.map(p => p.map(Math.round)))));
  const spans = fronts.map(([a, b]) => [Math.min(a[1], b[1]), Math.max(a[1], b[1])]).sort((p, q) => p[0] - q[0]);
  let reach = 1124, breaks = [];
  for (const [s, t] of spans) { if (s - reach > 1) breaks.push([reach, s].map(Math.round)); reach = Math.max(reach, t); }
  if (reach < 1291) breaks.push([Math.round(reach), 1291]);
  assert(spans.length && !breaks.length, `rail breaks on y 1124–1291: ${JSON.stringify(breaks)} (${spans.length} fronts)`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 23b. No stub of picture rail (a chain under 5 cm at its front): none at the French door's east reveal
//      (x 320–324, y 304–307) nor at x 43–45, y 334–336.
export async function noPictureRailStubs() {
  const { page, errors } = await open();
  const meshes = (await partMeshes(page, { walking: true }))[1].meshes, rail = meshes[0].tris.filter(t => t.some(v => v[1] > 280));
  assert(rail.length > 100, 'picture rail triangles: ' + rail.length);
  for (const [x0, x1, y0, y1] of [[319, 325, 303, 308], [42, 46, 333, 337]]) {
    const n = rail.filter(t => t.some(v => v[0] > x0 && v[0] < x1 && v[2] > y0 && v[2] < y1)).length;
    assert.equal(n, 0, `picture rail triangles at x ${x0}–${x1}, y ${y0}–${y1}`);
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 24. Where two runs of skirting or rail meet end to end (parallel fronts, ends within 1 cm), their fronts
//     are in line (< 1 mm apart): no steps where a run meets a lintel or the breast.
export async function noTrimSteps() {
  const { page, errors } = await show3d(1, false);
  const [board] = (await partMeshes(page, { walking: true }))[1].meshes;
  const steps = [];
  for (const [name, y0, y1] of [['rail', 283.5, 286.5], ['skirting', 0, 22]]) {
    const segs = [];
    for (const t of board.tris) {
      const foot = t.filter(v => Math.abs(v[1] - y0) < 0.01), head = t.filter(v => Math.abs(v[1] - y1) < 0.01);
      if (foot.length !== 2 || head.length !== 1) continue;
      const p = [foot[0][0], foot[0][2]], q = [foot[1][0], foot[1][2]], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      // fronts only: longer than a board's depth (not its ends)
      if (L > 2.05) segs.push({ p, q, d: [(q[0] - p[0]) / L, (q[1] - p[1]) / L] });
    }
    for (const A of segs) for (const B of segs) {
      if (A === B || Math.abs(A.d[0] * B.d[0] + A.d[1] * B.d[1]) < 0.999) continue;
      const n = [-A.d[1], A.d[0]], off = Math.abs((B.p[0] - A.p[0]) * n[0] + (B.p[1] - A.p[1]) * n[1]);
      if (off < 0.1 || off > 3) continue;
      for (const e of [A.p, A.q]) for (const f of [B.p, B.q]) if (Math.abs((f[0] - e[0]) * A.d[0] + (f[1] - e[1]) * A.d[1]) < 1) steps.push(`${name} ${e.map(Math.round)}: ${off.toFixed(2)} cm`);
    }
  }
  assert(!steps.length, `${steps.length} steps: ${[...new Set(steps)].slice(0, 10).join('; ')}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// Ground floor finishing, Task 2: the bay's angled sides (F.bayWalls) are walls with a window in each.

/* Each Ground bay wall from the data: centre line a → b (plan cm), unit d along it, n out of the room
 * (away from the floor's living area), and the window's middle (t cm along). */
const bays = page => page.evaluate(() => {
  const F = planner.plan[1];
  return (F.bayWalls || []).map(w => {
    const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), d = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L], [i0, i1] = [].concat(w.inset, w.inset);
    let n = [-d[1], d[0]];
    const t = (i0 + L - i1) / 2, m = [w.a[0] + d[0] * t, w.a[1] + d[1] * t];
    if (planner.v3.cell(1, m[0] - n[0] * 30, m[1] - n[1] * 30) !== 2) n = [-n[0], -n[1]];
    return { w, L, d, n, m };
  });
});

// 25. From 40 cm inside the room, a ray out square across each diagonal at 0.3 m meets wall (opaque,
//     within 2 cm of the room face) and one at 1.5 m (10 cm off the window's middle: its upright) glass.
export async function bayDiagonalsSolid() {
  const { page, errors } = await open();
  const B = await bays(page);
  assert.equal(B.length, 2, 'Ground bayWalls');
  const hits = await withBuilding(page, 1, (meshes, F, B) => B.flatMap(({ w, d, n, m }) => [0.3, 1.5].map(y => {
    const o = F.origin, x = m[0] - n[0] * 40 + d[0] * 10, z = m[1] - n[1] * 40 + d[1] * 10;
    const h = new THREE.Raycaster(new THREE.Vector3((o[0] + x) / 100, y, (o[1] + z) / 100), new THREE.Vector3(n[0], 0, n[1]), 0, 1).intersectObjects(meshes, false)[0];
    return h && { at: +(h.distance * 100 - 40 + w.t / 2).toFixed(1), glass: !!h.object.material.transparent };
  })), B);
  B.forEach((_, k) => {
    const [low, high] = hits.slice(2 * k, 2 * k + 2);
    assert(low && !low.glass && Math.abs(low.at) < 2, `bay wall ${k} at 0.3 m: ${JSON.stringify(low)}`);
    assert(high && high.glass, `bay wall ${k} glass at 1.5 m: ${JSON.stringify(high)}`);
  });
  // its glass (the daylight's window list) faces into the room, from 0.6 m to 2.95 m
  const info = await page.evaluate(() => planner.v3.bayInfo(1));
  info.forEach((w, k) => assert(w.normal[0] * -B[k].n[0] + w.normal[1] * -B[k].n[1] > 0.999 && Math.abs(w.y0 - 0.6) < 1e-6 && Math.abs(w.y1 - 2.95) < 1e-6, `bay glass ${k}: ${JSON.stringify(w)}`));
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 26. A walker stepping out across each diagonal (from 40 cm inside to 40 cm outside, at the window and
//     near each end) is stopped, and cannot stand on the wall line.
export async function bayDiagonalsBlockWalk() {
  const { page, errors } = await open();
  const B = await bays(page);
  assert.equal(B.length, 2, 'Ground bayWalls');
  const r = await page.evaluate(B => {
    const V = planner.v3, wk = V.walkable(1), out = [];
    for (const { w, L, d, n } of B) for (const t of [20, L / 2, L - 20]) {
      const p = [w.a[0] + d[0] * t, w.a[1] + d[1] * t], at = s => ({ x: p[0] + n[0] * s, y: p[1] + n[1] * s });
      let q = at(-40);
      for (let k = 0; k < 40; k++) q = wk.move(q, { x: q.x + n[0] * 2, y: q.y + n[1] * 2 }, 0);
      out.push({ t: Math.round(t), past: (q.x - p[0]) * n[0] + (q.y - p[1]) * n[1], stand: wk.canStand(p[0], p[1], 0) });
    }
    return out;
  }, B);
  for (const s of r) assert(s.past < 0 && !s.stand, 'walked through the bay wall: ' + JSON.stringify(s));
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 27. Go-to-room still reaches the front reception (Ground area 0) from every other room, and every
//     glide is the one it was before the bay walls (they are removed and put back).
export async function goToFrontReceptionStillWorks() {
  const { page, errors } = await open();
  const probe = () => page.evaluate(() => {
    const V = planner.v3, wk = V.walkable(1), rooms = V.roomList(1).filter(r => !r.outdoor);
    const vps = rooms.map(r => [V.roomViewpoint(1, r.i), r.poly, r.i]).filter(v => v[0]), routes = [];
    const front = vps.find(v => planner.plan[1].labels[v[2]].area === 0);
    let toFront = 0;
    for (const [a] of vps) for (const [b, poly] of vps) if (a !== b) {
      const r = V.walkRoute(wk, a, V.openStart(wk, b, poly) || b);
      routes.push(r); if (front && b === front[0] && r) toFront++;
    }
    return { routes: JSON.stringify(routes), toFront, others: vps.length - 1, has: !!planner.plan[1].bayWalls };
  });
  const present = await probe();
  await page.evaluate(() => { const F = planner.plan[1]; window.__bay = F.bayWalls; delete F.bayWalls; });
  const removed = await probe();
  await page.evaluate(() => { planner.plan[1].bayWalls = window.__bay; });
  assert(present.has, 'Ground has bayWalls');
  assert(present.others >= 1 && present.toFront === present.others, `routes to the front reception: ${present.toFront} of ${present.others}`);
  assert.equal(present.routes, removed.routes, 'glides');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 28. Floors 0, 2, 3 and 4 are untouched by the Ground work: their wall rings are the plan's own, with no
//     bayWalls, and their meshes hash as they did before it (7d688ed, the spec and plan commit), in the
//     export, the 3D overview and walking. Re-take the hashes only for a change meant for those floors.
const GOLDEN = {
  export: [24228100, 507431811, 952403845, 628206838],
  overview: [239343642, 203124859, 263436496, 59733806],
  walk: [624768877, 32085260, 313015954, 390152856],
};
export async function otherFloorsIdentical() {
  const { page, errors } = await open();
  const own = await page.evaluate(() => [0, 2, 3, 4].map(fi => planner.v3.wallRings(fi) === planner.plan[fi].walls && !planner.plan[fi].bayWalls));
  assert.equal(JSON.stringify(own), '[true,true,true,true]', 'own wall rings, no bayWalls');
  const got = await floorHashes(page, [0, 2, 3, 4]);
  for (const mode of Object.keys(GOLDEN)) assert.equal(JSON.stringify(got[mode]), JSON.stringify(GOLDEN[mode]), mode + ' hashes of floors 0, 2, 3, 4');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 29. The bay piers: no slot between the west pier and the bay's centre window (rays square into it at
//     plan x 207 meet the wall face at y 1403), and each diagonal's room face ends on its pier (its corner
//     within 0.5 cm of a pier ring or inside one: no end face left proud of the pier).
export async function bayPiersClosed() {
  const { page, errors } = await open();
  const slot = await withBuilding(page, 1, (meshes, F) => [0.3, 1.5, 3.1].map(y => {
    const o = F.origin, h = new THREE.Raycaster(new THREE.Vector3((o[0] + 207) / 100, y, (o[1] + 1380) / 100), new THREE.Vector3(0, 0, 1), 0, 1).intersectObjects(meshes, false)[0];
    return h && +(h.point.z * 100 - o[1]).toFixed(1);
  }));
  assert(slot.every(z => z !== null && Math.abs(z - 1403) < 0.5), 'the wall at the west pier slot (x 207) meets a ray at y ' + JSON.stringify(slot));
  const B = await bays(page);
  const far = await page.evaluate(B => B.map(({ w, L, d, n }) => {
    // the room face's end at b: t/2 from the centre line, into the room (away from n)
    const p = [w.b[0] - n[0] * w.t / 2, w.b[1] - n[1] * w.t / 2], F = planner.plan[1];
    let best = Infinity;
    for (const g of F.walls) for (const r of g) {
      let c = false;
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        if ((r[i + 1] > p[1]) !== (r[j + 1] > p[1]) && p[0] < (r[j] - r[i]) * (p[1] - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
        const ex = r[j] - r[i], ey = r[j + 1] - r[i + 1], u = Math.max(0, Math.min(1, ((p[0] - r[i]) * ex + (p[1] - r[i + 1]) * ey) / (ex * ex + ey * ey)));
        best = Math.min(best, Math.hypot(p[0] - r[i] - ex * u, p[1] - r[i + 1] - ey * u));
      }
      if (c) best = 0;
    }
    return [p.map(v => +v.toFixed(2)), +best.toFixed(2)];
  }), B);
  for (const [p, dist] of far) assert(dist <= 0.5, `a diagonal's room face ends ${dist} cm off its pier at ${p}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 30. In the cutaway, the top of each diagonal's jamb (2 cm past its window, at the 1.1 m cut) is the
//     walls' cut ink, not their face white.
export async function bayJambTopIsInk() {
  const h = await show3d(1, false), { page, errors } = h;
  const r = await page.evaluate(() => {
    const V = planner.v3, o = planner.plan[1].origin; V.building.updateMatrixWorld(true);
    return V.bayWalls(1).wins.map(({ jamb: q }) => {
      const L = Math.hypot(q[2] - q[0], q[3] - q[1]), u = 2 / L, x = (q[0] + q[6]) / 2 + (q[2] - q[0]) * u, y = (q[1] + q[7]) / 2 + (q[3] - q[1]) * u;
      const hit = new THREE.Raycaster(new THREE.Vector3((o[0] + x) / 100, V.floorElev(1) + 2, (o[1] + y) / 100), new THREE.Vector3(0, -1, 0), 0, 3).intersectObject(V.building, true)[0];
      return hit && { y: +(hit.point.y - V.floorElev(1)).toFixed(4), color: [].concat(hit.object.material)[0].color.getHexString() };
    });
  });
  assert(r.length === 2 && r.every(h => h && Math.abs(h.y - 1.1) < 0.002 && h.color !== 'efebe4'), 'jamb tops: ' + JSON.stringify(r));
  assert.equal(errors.join('\n'), '', 'page errors');
}

// Ground floor finishing, Task 3: a dado rail in the hall (F.dadoRail, cm: the picture rail's 3 × 2 cm
// shape and material, on walls bordering 'hall' areas, while walking) and the reception downstand
// (F.downstands, [[x1, y1, x2, y2, soffit cm]]: a beam from the soffit to the ceiling, not in the cutaway).
// The scan: the hall's rail is centred at 1.14 m; the beam between the rooms' nibs has its soffit at 2.92 m.
const DADO = 114, BEAM = [110, 800, 363, 829, 292];

/* The Ground dado's fronts, walking: [[x, y], [x, y]] plan cm at their foot, as railFronts. */
const dadoFronts = async (page, flags = { walking: true }) => (await partMeshes(page, flags))[1].meshes[0].tris.flatMap(t => {
  const foot = t.filter(v => Math.abs(v[1] - (DADO - 1.5)) < 0.01), head = t.filter(v => Math.abs(v[1] - (DADO + 1.5)) < 0.01);
  return foot.length === 2 && head.length === 1 && Math.hypot(foot[0][0] - foot[1][0], foot[0][2] - foot[1][2]) > 6 ? [foot.map(v => [v[0], v[2]])] : [];
});

// 31. Walking, the dado's fronts are on the hall's walls (both sides, north and south of the hall
//     opening, gap 7) and on no other room's; the overview, the export and other floors have none.
export async function dadoInHallOnly() {
  const { page, errors } = await show3d(1, false);
  assert.equal(await page.evaluate(() => planner.plan[1].dadoRail), DADO, 'Ground dadoRail');
  const fronts = await dadoFronts(page);
  const kinds = await page.evaluate(fronts => {
    const F = planner.plan[1], inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
    return fronts.map(([a, b]) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], out = [];
      for (const s of [1, -1]) for (const u of [5, 15]) { const ar = F.areas.find(ar => inPoly(m[0] + s * n[0] * u, m[1] + s * n[1] * u, ar.p)); if (ar) out.push(ar.k); }
      return [...new Set(out)].join('+') || 'none';
    });
  }, fronts);
  // (a return under 10 cm round a wall's end may front the seam between the traced areas)
  const short = f => Math.hypot(f[1][0] - f[0][0], f[1][1] - f[0][1]) < 10;
  const bad = kinds.map((k, i) => [k, fronts[i].map(p => p.map(Math.round))]).filter(([k, f]) => k !== 'hall' && !(k === 'none' && short(f)));
  assert(fronts.length >= 4 && !bad.length, `${fronts.length} dado runs; not fronting the hall: ${JSON.stringify(bad.slice(0, 10))}`);
  // along the hall's long walls, either side of the hall opening (over 1.5 m of each: x 426 and 598 north
  // of it, 485 and 603 south)
  const on = (x, lo, hi) => fronts.some(f => f.every(p => Math.abs(p[0] - x) < 1 && p[1] >= lo && p[1] <= hi) && Math.abs(f[1][1] - f[0][1]) > 150);
  for (const [x, lo, hi] of [[426, 470, 914], [598, 470, 914], [485, 952, 1300], [603, 952, 1300]]) assert(on(x, lo, hi), `a dado run at x ${x}, y ${lo}–${hi}`);
  for (const flags of [{}, { export: true }]) assert.equal((await dadoFronts(page, flags)).length, 0, 'no dado with ' + JSON.stringify(flags));
  const floors = await partMeshes(page, { walking: true });
  for (const [fi, { meshes }] of floors.entries()) if (fi !== 1) assert(!meshes.some(m => m.tris.some(t => t.some(v => Math.abs(v[1] - (DADO - 1.5)) < 0.01))), `floor ${fi} has a dado`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 32. The dado breaks at every doorway: no point of its front (every 2 cm along a run) is inside a
//     door gap's rectangle (grown 3 cm square to the run, shrunk 0.5 cm along it), so it never crosses
//     the hall opening (gap 7) or the bathroom door (gap 5).
export async function dadoBreaksAtDoors() {
  const { page, errors } = await show3d(1, false);
  const fronts = await dadoFronts(page), gaps = await page.evaluate(() => planner.plan[1].gaps);
  const bad = [];
  for (const [a, b] of fronts) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), alongX = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
    for (let t = 0; t <= L; t += 2) {
      const x = a[0] + (b[0] - a[0]) * t / L, y = a[1] + (b[1] - a[1]) * t / L;
      gaps.forEach(([gx, gy, gw, gh, win], i) => {
        if (win) return;
        const [ex, ey] = alongX ? [-0.5, 3] : [3, -0.5];
        if (x > gx - ex && x < gx + gw + ex && y > gy - ey && y < gy + gh + ey) bad.push(`gap ${i} at ${Math.round(x)},${Math.round(y)}`);
      });
    }
  }
  assert(fronts.length && !bad.length, `${bad.length} dado points in doorways: ${[...new Set(bad)].slice(0, 10).join('; ')}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

/* The first Ground building hit of a ray up from 1.5 m at plan (x, y) in the 3D view: height (m) or null. */
const upAt = (page, x, y) => page.evaluate(([x, y]) => {
  const V = planner.v3, o = planner.plan[1].origin; V.building.updateMatrixWorld(true);
  const h = new THREE.Raycaster(new THREE.Vector3((o[0] + x) / 100, V.floorElev(1) + 1.5, (o[1] + y) / 100), new THREE.Vector3(0, 1, 0), 0, 5).intersectObject(V.building, true)[0];
  return h ? +(h.point.y - V.floorElev(1)).toFixed(4) : null;
}, [x, y]);

// 33. Walking, a ray up in the middle of the opening between the reception rooms meets the downstand's
//     soffit at 2.92 m (the ceiling, 3.3 m, either side of it), and so do rays 2 cm in from each nib (the
//     beam runs right up to them); the cornice runs along both its faces, its wall line covering y 800 and
//     y 829 from nib to nib (x 110–363); the cutaway overview has no beam.
export async function downstandSoffit() {
  const h = await show3d(1, true), { page, errors } = h;
  assert.equal(JSON.stringify(await page.evaluate(() => planner.plan[1].downstands)), JSON.stringify([BEAM]), 'Ground downstands');
  const cx = (BEAM[0] + BEAM[2]) / 2, cy = (BEAM[1] + BEAM[3]) / 2;
  const at = await upAt(page, cx, cy), before = await upAt(page, cx, BEAM[1] - 20), after = await upAt(page, cx, BEAM[3] + 20);
  assert(at !== null && Math.abs(at - BEAM[4] / 100) < 0.002, 'soffit at ' + at);
  assert(Math.abs(before - 3.3) < 0.01 && Math.abs(after - 3.3) < 0.01, `the ceiling either side: ${before}, ${after}`);
  for (const x of [BEAM[0] + 2, BEAM[2] - 2]) for (const y of [BEAM[1] + 3, cy, BEAM[3] - 3]) {
    const u = await upAt(page, x, y);
    assert(u !== null && Math.abs(u - BEAM[4] / 100) < 0.002, `soffit by the nib at ${x},${y}: ${u}`);
  }
  const line = await corniceLine(page);
  for (const y of [BEAM[1], BEAM[3]]) {
    const bare = [];
    for (let x = BEAM[0] + 0.5; x < BEAM[2]; x += 1) if (!covered(line, [x, y])) bare.push(Math.round(x));
    assert(!bare.length, `cornice on the beam's face at y ${y} missing at x ${bare.slice(0, 10)}`);
  }
  await page.click('#walkBtn'); await page.waitForTimeout(300);
  await page.waitForFunction(() => !planner.v3.dirtyBuild, null, { timeout: 6000 });
  assert.equal(await page.evaluate(() => planner.v3.cutaway && !planner.v3.walk), true, 'cutaway overview');
  assert.equal(await upAt(page, cx, cy), null, 'no beam in the cutaway');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 34. The dado and the downstand change nothing about walking: the walk grid and every Go-to-room glide
//     are the same with dadoRail and downstands removed and present.
export async function walkUnchangedByDownstand() {
  const { page, errors } = await open();
  const probe = () => page.evaluate(() => {
    const V = planner.v3, fi = 1, F = planner.plan[fi], wk = V.walkable(fi);
    let grid = '';
    for (let y = 0; y < F.h; y += 10) for (let x = 0; x < F.w; x += 10) grid += wk.canStand(x, y, V.WALK.radius) ? 1 : 0;
    const vps = V.roomList(fi).filter(r => !r.outdoor).map(r => [V.roomViewpoint(fi, r.i), r.poly]).filter(v => v[0]), routes = [];
    for (const [a] of vps) for (const [b, poly] of vps) if (a !== b) routes.push(V.walkRoute(wk, a, V.openStart(wk, b, poly) || b));
    return { grid, routes: JSON.stringify(routes), n: routes.filter(Boolean).length, has: !!(F.dadoRail && F.downstands) };
  });
  const present = await probe();
  assert(present.has, 'Ground has dadoRail and downstands');
  await page.evaluate(() => { const F = planner.plan[1]; window.__keys = { dadoRail: F.dadoRail, downstands: F.downstands }; delete F.dadoRail; delete F.downstands; });
  const removed = await probe();
  await page.evaluate(() => Object.assign(planner.plan[1], window.__keys));
  assert(present.n >= 1 && present.grid.includes('1'), 'glides found: ' + present.n);
  assert.equal(present.grid, removed.grid, 'walk grid');
  assert.equal(present.routes, removed.routes, 'glides');
  assert.equal(errors.join('\n'), '', 'page errors');
}
