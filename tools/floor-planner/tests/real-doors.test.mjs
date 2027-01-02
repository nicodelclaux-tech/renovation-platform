// Doors (3D realism plan, Task 3): door openings (60–100 cm clear) get a leaf open at about 85° and
// architraves on both faces, wide openings (over 100 cm) architraves only, narrow ones nothing. Leaves
// are visual only (collision is computed from the plan), stand outside the opening, and are left out
// of the cutaway, where the architraves stop at the cut. The GLB export has them.
import { open, assert } from './helpers.mjs';

const settle = (page, ms = 400) => page.waitForTimeout(ms);
const rebuilt = page => page.waitForFunction(() => !planner.v3.dirtyBuild && !planner.v3.dirtyFurn, null, { timeout: 8000 });

/* In the page: the doors part's meshes for every floor, built directly (so before merging, with their
 * userData), as plain data; `cutaway` builds with walls cut at 1.1 m. Geometry is disposed. */
const doorParts = (page, cutaway = false) => page.evaluate(cutaway => {
  const V = planner.v3, part = V.parts.find(p => p.name === 'doors');
  if (!part) return null;
  const wallMats = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
  const mat = () => new THREE.MeshStandardMaterial();
  const toWorldXZ = (f, x, y) => { const o = planner.plan[f].origin; return [(o[0] + x) / 100, (o[1] + y) / 100]; };
  const out = planner.plan.map((F, fi) => {
    const ctx = { fi, F, cutaway, walking: !cutaway, export: false, light: true, wallH: cutaway ? 1.1 : F.ceil / 100, wallMats, mat, toWorldXZ };
    return part.build(ctx).map(m => {
      m.updateMatrix();
      const g = m.geometry, p = g.parameters, pos = g.attributes.position, v = new THREE.Vector3(), pts = [];
      for (let k = 0; k < pos.count; k++) { v.fromBufferAttribute(pos, k).applyMatrix4(m.matrix); pts.push([v.x, v.y, v.z]); }
      // the box's long horizontal axis in world (X, Z)
      const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(m.quaternion);
      const r = { ...m.userData.door, size: [p.width, p.height, p.depth], pts, axis: [ax.x, ax.z], trim: m.material === wallMats[1] };
      g.dispose(); if (m.material !== wallMats[1]) m.material.dispose();
      return r;
    });
  });
  wallMats.forEach(m => m.dispose());
  // whether a walker (walls only) can stand in the middle of each gap
  const standable = planner.plan.map((F, fi) => { const wk = V.walkable(fi); return F.gaps.map(([x, y, w, h]) => wk.canStand(x + w / 2, y + h / 2, V.WALK.radius, false)); });
  // per gap and face (+1, -1 across the wall): whether, at either end of the gap where a jamb goes, the
  // raster has wall on the centre line that ends on that face within 25 cm past the gap (not a crossing wall)
  const wallFace = planner.plan.map((F, fi) => F.gaps.map(([x, y, w, h]) => {
    const alongX = w >= h, hw = Math.max(w, h) / 2, hd = Math.min(w, h) / 2, cx = x + w / 2, cy = y + h / 2;
    const at = (a, b) => alongX ? [cx + a, cy + b] : [cx + b, cy + a], wall = (a, b) => V.cell(fi, ...at(a, b)) === 4;
    const ok = (e, s) => { const a = e * (hw + 3.5); if (!wall(a, 0)) return false; for (let b = 0; b <= hd + 25; b += 0.5) if (!wall(a, s * b)) return true; return false; };
    return { 1: ok(1, 1) || ok(-1, 1), '-1': ok(1, -1) || ok(-1, -1) };
  }));
  return { floors: out, ops: planner.plan.map((_, fi) => V.openings(fi)), standable, wallFace };
}, cutaway);

// 1. Every door opening has a leaf (at most one goes without, every way of hanging it meeting a glide)
//    and architraves on both faces, every wide one architraves on both faces and no leaf; narrow
//    openings and windows get nothing.
export async function doorsByWidth() {
  const { page, errors } = await open();
  const r = await doorParts(page);
  assert(r, 'a building part named "doors" is registered');
  let doors = 0, wides = 0;
  const bare = [];
  r.floors.forEach((parts, fi) => {
    for (const o of r.ops[fi]) {
      const mine = parts.filter(p => p.i === o.i), leaves = mine.filter(p => p.role === 'leaf'), arch = mine.filter(p => p.role === 'architrave');
      // a face counts when it has a jamb (heads alone do not); a face is excused when the raster has no
      // wall face there beside the opening (a plan gap drawn off its wall, or a crossing wall)
      const jambFaces = new Set(arch.filter(p => p.piece === 'jamb' && p.size[1] > 0.5).map(p => p.face));
      const wf = r.wallFace[fi][o.i], faceOk = s => jambFaces.has(s) || !wf[s];
      const where = `floor ${fi} gap ${o.i} (${o.kind}, ${o.clear} cm)`;
      // a head only over jambs drawn on its face
      for (const h of arch.filter(p => p.piece === 'head')) assert(jambFaces.has(h.face), `no head without jambs in ${where}`);
      if (o.kind === 'door') {
        doors++;
        // a plan gap drawn beside its wall, with no room for a leaf, is one no walker can stand in; a
        // door whose every way of hanging meets a glide (3b) has none either
        assert(leaves.length <= 1, `at most one leaf in ${where}`);
        if (!leaves.length && r.standable[fi][o.i]) bare.push(where);
        assert(faceOk(1) && faceOk(-1), `jambs on both faces of ${where}`);
      } else if (o.kind === 'wide') {
        wides++;
        assert.equal(leaves.length, 0, `no leaf in ${where}`);
        assert(faceOk(1) && faceOk(-1), `jambs on both faces of ${where}`);
      } else assert.equal(mine.length, 0, `nothing in ${where}`);
    }
    // architraves are 7 cm wide (jambs across, heads along) and in the trim material
    for (const p of parts.filter(p => p.role === 'architrave')) {
      assert(p.trim, 'architraves use the trim material');
      assert(Math.abs(p.size[1] > 0.5 ? p.size[0] - 0.07 : p.size[1] - 0.07) < 1e-6, 'architrave 7 cm: ' + JSON.stringify(p.size));
    }
  });
  assert(doors >= 10 && wides >= 3, `doors and wide openings found (${doors}, ${wides})`);
  assert(bare.length <= 1, `doors without a leaf for the glides: ${bare.join(', ')}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 1b. Each jamb sits on the real wall face: its back is within about 1 cm of the first cell past the
//     rastered wall, probing out from the jamb's middle across the wall.
export async function jambsOnWallFace() {
  const { page, errors } = await open();
  const r = await doorParts(page);
  let n = 0;
  for (let fi = 0; fi < r.floors.length; fi++) {
    const jambs = r.floors[fi].filter(p => p.piece === 'jamb');
    const res = await page.evaluate(([fi, jambs, ops]) => {
      const F = planner.plan[fi], o0 = F.origin;
      return jambs.map(p => {
        const o = ops.find(o => o.i === p.i), [gx, gy, gw, gh] = F.gaps[o.i], cx = gx + gw / 2, cy = gy + gh / 2;
        const xs = p.pts.map(q => q[0] * 100 - o0[0]), ys = p.pts.map(q => q[2] * 100 - o0[1]);
        const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
        // distance of the jamb's back (the side nearer the wall's centre line) from that line, cm
        const across = o.along === 'x' ? ys.map(y => (y - cy) * p.face) : xs.map(x => (x - cx) * p.face), back = Math.min(...across);
        // the first non-wall cell, stepping out from the centre line at the jamb's middle
        let b = 0; while (b < 60 && planner.v3.cell(fi, o.along === 'x' ? mx : cx + p.face * (b + 0.25), o.along === 'x' ? cy + p.face * (b + 0.25) : my) === 4) b += 0.5;
        return { i: p.i, face: p.face, e: p.e, back, wall: b };
      });
    }, [fi, jambs, r.ops[fi]]);
    for (const j of res) { n++; assert(Math.abs(j.back - j.wall) <= 1.01, `floor ${fi} gap ${j.i} face ${j.face} end ${j.e}: jamb back at ${j.back.toFixed(1)} cm, wall face at ${j.wall} cm`); }
  }
  assert(n >= 50, `jambs found (${n})`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 1c. Each head piece sits on the face beneath it along its length: its back is within about 1 cm of
//     the raster's wall face beside the opening, and of the lintel's face over it (the gap's half-depth,
//     or the rastered wall's face where that is thicker), sampled every 2 cm; the 3 cm at a piece's
//     ends may cover a sliver of another face. Where two touching pieces step by more than 2 cm, a
//     return covers the step.
export async function headsOnWallFace() {
  const { page, errors } = await open();
  const r = await doorParts(page);
  let n = 0;
  for (let fi = 0; fi < r.floors.length; fi++) {
    const heads = r.floors[fi].filter(p => p.piece === 'head'), returns = r.floors[fi].filter(p => p.piece === 'return');
    for (const p of heads) assert(p.size[0] >= 0.03 - 1e-9 || !r.floors[fi].some(q => q !== p && q.piece === 'head' && q.i === p.i && q.face === p.face), `floor ${fi} gap ${p.i}: no head sliver under 3 cm (${(p.size[0] * 100).toFixed(1)} cm)`);
    const bad = await page.evaluate(([fi, heads, ops]) => {
      const F = planner.plan[fi], o0 = F.origin, out = [];
      for (const p of heads) {
        const o = ops.find(o => o.i === p.i), [gx, gy, gw, gh] = F.gaps[o.i], cx = gx + gw / 2, cy = gy + gh / 2, hd = o.depth * 50, hw = o.clear / 2;
        const ax = o.along === 'x', xs = p.pts.map(q => q[0] * 100 - o0[0]), ys = p.pts.map(q => q[2] * 100 - o0[1]);
        const along = ax ? xs.map(x => x - cx) : ys.map(y => y - cy), across = ax ? ys.map(y => (y - cy) * p.face) : xs.map(x => (x - cx) * p.face);
        const back = Math.min(...across), u0 = Math.min(...along), u1 = Math.max(...along);
        const cellAt = (a, b) => planner.v3.cell(fi, ax ? cx + a : cx + p.face * b, ax ? cy + p.face * b : cy + a);
        for (let a = u0 + 3; a <= u1 - 3; a += 2) {
          let face = hd;
          if (cellAt(a, 0) === 4) { face = 0; while (face < 60 && cellAt(a, face + 0.25) === 4) face += 0.5; }
          if (Math.abs(a) <= hw) face = Math.max(face, hd);
          if (Math.abs(back - face) > 1.01) { out.push(`gap ${p.i} face ${p.face} at ${a.toFixed(1)}: back ${back.toFixed(1)}, face ${face}`); break; }
        }
      }
      return out;
    }, [fi, heads, r.ops[fi]]);
    n += heads.length;
    assert.equal(bad.length, 0, `floor ${fi}: heads off the wall: ${bad.join('; ')}`);
    // steps over 2 cm between touching pieces of one head have a return there
    const o0 = await page.evaluate(fi => planner.plan[fi].origin, fi);
    const span = (p, o) => { const k = o.along === 'x' ? 0 : 2, m = o.along === 'x' ? 2 : 0, c = o.along === 'x' ? o.x : o.z, d = o.along === 'x' ? o.z : o.x;
      const u = p.pts.map(q => (q[k] - c) * 100), v = p.pts.map(q => (q[m] - d) * 100 * p.face);
      return { u0: Math.min(...u), u1: Math.max(...u), back: Math.min(...v) }; };
    for (const o of r.ops[fi]) for (const face of [1, -1]) {
      const hs = heads.filter(p => p.i === o.i && p.face === face).map(p => span(p, o)).sort((p, q) => p.u0 - q.u0);
      const rs = returns.filter(p => p.i === o.i && p.face === face).map(p => span(p, o));
      for (let k = 1; k < hs.length; k++) {
        const p = hs[k - 1], q = hs[k];
        if (Math.abs(p.u1 - q.u0) > 0.01 || Math.abs(p.back - q.back) <= 2.05) continue;
        assert(rs.some(x => x.u0 <= p.u1 + 0.01 && x.u1 >= p.u1 - 0.01 && x.u1 - x.u0 <= 2.01), `floor ${fi} gap ${o.i} face ${face}: a return at the step at ${p.u1.toFixed(1)} cm`);
      }
    }
    assert(o0, 'origin');
  }
  assert(n >= 30, `heads found (${n})`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. Each leaf is 4 cm thick, about 2.0 m tall and at 80–90° to its opening, standing outside the
//    opening's clear rectangle and not through a wall.
export async function leafOpenAgainstWall() {
  const { page, errors } = await open();
  const r = await doorParts(page);
  let n = 0;
  for (let fi = 0; fi < r.floors.length; fi++) {
    for (const p of r.floors[fi].filter(p => p.role === 'leaf')) {
      n++;
      const o = r.ops[fi].find(o => o.i === p.i), where = `floor ${fi} gap ${o.i}`;
      assert(Math.abs(p.size[2] - 0.04) < 1e-9, `leaf 4 cm thick in ${where}`);
      assert(Math.abs(p.size[1] - 2.0) <= 0.05, `leaf about 2.0 m tall in ${where}: ${p.size[1]}`);
      const along = o.along === 'x' ? [1, 0] : [0, 1];
      const deg = Math.acos(Math.min(1, Math.abs(p.axis[0] * along[0] + p.axis[1] * along[1]))) * 180 / Math.PI;
      assert(deg >= 80 && deg <= 90, `leaf at 80–90° to the opening in ${where}: ${deg.toFixed(1)}°`);
      // footprint outside the clear rectangle: every corner is past a wall face
      const across = o.along === 'x' ? 2 : 0, c = o.along === 'x' ? o.z : o.x;
      for (const q of p.pts) assert(Math.abs(q[across] - c) >= o.depth / 2 - 1e-9, `leaf outside the opening in ${where}`);
      assert(Math.min(...p.pts.map(q => q[1])) >= 0, `leaf above the floor in ${where}`);
    }
    // not through a wall or joinery: every point along the leaf's centre is floor or doorway
    const bad = await page.evaluate(([fi, leaves]) => {
      const o = planner.plan[fi].origin, out = [];
      for (const p of leaves) {
        const xs = p.pts.map(q => q[0] * 100 - o[0]), ys = p.pts.map(q => q[2] * 100 - o[1]);
        const cx = xs.reduce((a, b) => a + b) / xs.length, cy = ys.reduce((a, b) => a + b) / ys.length;
        for (let t = -0.45; t <= 0.45; t += 0.05) { const x = cx + p.axis[0] * t * p.size[0] * 100, y = cy + p.axis[1] * t * p.size[0] * 100; if (planner.v3.cell(fi, x, y) >= 3) { out.push(p.i); break; } }
      }
      return out;
    }, [fi, r.floors[fi].filter(p => p.role === 'leaf')]);
    assert.equal(bad.length, 0, `floor ${fi}: leaves through a wall in gaps ${bad.join(', ')}`);
  }
  assert(n >= 17, `leaves found (${n})`);   // 19 until the fireplace wall's two doors (never in the house) went
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3. Leaves never block walking: on every floor, with the leaves in the scene, standing in the centre of
//    every door opening and a route through it are exactly as without the doors part, walkable()
//    answers the same around it, and no route through a door crosses its leaf.
export async function leavesClearOfRoutes() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  const r = await doorParts(page);
  const probe = () => page.evaluate(() => {
    const V = planner.v3, out = [];
    planner.plan.forEach((F, fi) => {
      const wk = V.walkable(fi);
      for (const o of V.openings(fi)) {
        if (o.kind !== 'door') continue;
        const [gx, gy, gw, gh] = F.gaps[o.i], cx = gx + gw / 2, cy = gy + gh / 2, n = o.along === 'x' ? [0, 1] : [1, 0];
        const a = { x: cx - n[0] * 60, y: cy - n[1] * 60 }, b = { x: cx + n[0] * 60, y: cy + n[1] * 60 };
        const from = V.nearestStand(wk, a), to = V.nearestStand(wk, b);
        const route = from && to ? V.walkRoute(wk, from, to) : null;
        // a sample of where one can stand around the opening
        const grid = [];
        for (let dx = -90; dx <= 90; dx += 10) for (let dy = -90; dy <= 90; dy += 10) grid.push(wk.canStand(cx + dx, cy + dy, V.WALK.radius) ? 1 : 0);
        out.push({ fi, i: o.i, centre: wk.canStand(cx, cy, V.WALK.radius), route, grid: grid.join('') });
      }
    });
    return out;
  });
  // without the doors part, then with it, walking on this floor (so leaves are in the scene)
  await page.evaluate(() => { const P = planner.v3.parts; window.__doors = P.splice(P.findIndex(p => p.name === 'doors'), 1)[0]; });
  const before = await probe();
  await page.evaluate(() => { planner.v3.parts.push(window.__doors); });
  await page.click('#walkBtn'); await settle(page, 500); await rebuilt(page);
  const leafInScene = await page.evaluate(() => { let n = 0; planner.v3.building.traverse(o => { if (o.isMesh && o.material.name === 'Door leaf') n++; }); return n; });
  assert(leafInScene >= 1, 'leaves are in the scene while walking');
  const after = await probe();
  assert.equal(after.length, before.length, 'same doors');
  for (let k = 0; k < after.length; k++) {
    const A = after[k], Bf = before[k], where = `floor ${A.fi} gap ${A.i}`;
    // (a few plan gaps sit beside their wall or behind sanitaryware: no one could stand there before either)
    assert.equal(A.centre, Bf.centre, `standing in the centre of ${where} is as before`);
    assert.equal(A.grid, Bf.grid, `walkable() unchanged around ${where}`);
    assert.equal(!!A.route, !!Bf.route, `a route through ${where} exists as before`);
    assert.equal(JSON.stringify(A.route), JSON.stringify(Bf.route), `the route through ${where} is unchanged`);
    if (!A.route) continue;
    // the route keeps off its door's leaf (the leaf's footprint, in plan cm)
    const leaf = r.floors[A.fi].find(p => p.role === 'leaf' && p.i === A.i);
    if (!leaf) continue;
    const origin = await page.evaluate(fi => planner.plan[fi].origin, A.fi);
    const poly = leaf.pts.map(q => [q[0] * 100 - origin[0], q[2] * 100 - origin[1]]);
    const xs = poly.map(q => q[0]), ys = poly.map(q => q[1]);
    const lx = [Math.min(...xs), Math.max(...xs)], ly = [Math.min(...ys), Math.max(...ys)];
    // the leaf's axis-aligned box, shrunk by 1 cm (it is within 5° of axis-aligned)
    const inLeaf = (x, y) => x > lx[0] + 1 && x < lx[1] - 1 && y > ly[0] + 1 && y < ly[1] - 1;
    for (let s = 1; s < A.route.length; s++) {
      const p = A.route[s - 1], q = A.route[s], steps = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 2);
      for (let t = 0; t <= steps; t++) { const x = p.x + (q.x - p.x) * t / steps, y = p.y + (q.y - p.y) * t / steps; assert(!inLeaf(x, y), `the route through ${where} crosses its leaf at (${x.toFixed(0)}, ${y.toFixed(0)})`); }
    }
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 4. In cutaway there are no leaves (built directly or in the overview scene) and architraves stop at
//    or below the 1.1 m cut.
export async function cutawayDoors() {
  const { page, errors } = await open();
  const r = await doorParts(page, true);
  let arch = 0;
  for (const parts of r.floors) {
    assert.equal(parts.filter(p => p.role === 'leaf').length, 0, 'no leaves in cutaway');
    for (const p of parts) { arch++; assert(Math.max(...p.pts.map(q => q[1])) <= 1.1 + 1e-6, "architraves stop at 1.1 m"); }
  }
  assert(arch > 0, 'architraves in cutaway');
  await page.click('[data-mode="3d"]'); await settle(page, 900); await rebuilt(page);
  const s = await page.evaluate(() => {
    let leaves = 0; const V = planner.v3;
    V.building.traverse(o => { if (o.isMesh && o.material.name === 'Door leaf') leaves++; });
    return { leaves, cutaway: V.cutaway && !V.walk };
  });
  assert(s.cutaway, 'overview is cut away');
  assert.equal(s.leaves, 0, 'no leaf in the cutaway overview');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 5. The GLB export scene has the leaves, and the exported model names their material.
export async function doorsInExport() {
  const { page, errors } = await open();
  const r = await page.evaluate(() => new Promise((done, fail) => {
    const V = planner.v3, root = V.exportScene();
    const perFloor = root.children.map(fl => { let n = 0; fl.traverse(o => { if (o.isMesh && o.material.name === 'Door leaf') n++; }); return n; });
    const withDoors = planner.plan.map((_, fi) => V.openings(fi).some(o => o.kind === 'door'));
    new THREE.GLTFExporter().parse(root, gltf => { V.disposeExport(root); done({ perFloor, withDoors, mats: (gltf.materials || []).map(m => m.name) }); }, e => { V.disposeExport(root); fail(String(e)); }, { binary: false });
  }));
  r.withDoors.forEach((has, fi) => { if (has) assert(r.perFloor[fi] >= 1, `floor ${fi} exports its leaves`); });
  assert(r.mats.includes('Door leaf'), 'the GLB has the door leaf material: ' + r.mats.join(', '));
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3b. No "go to room" glide crosses a leaf: on every floor, the route from each indoor room's
//     viewpoint to every other's (as walkToRoom glides it) keeps the walker's radius clear of every
//     leaf's footprint (sampled every 1 cm; the leaf is the box the doors part builds).
export async function leavesClearOfGlides() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  const r = await page.evaluate(() => {
    const V = planner.v3, part = V.parts.find(p => p.name === 'doors'), R = V.WALK.radius, bad = [];
    const wallMats = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()], mat = () => new THREE.MeshStandardMaterial();
    let routes = 0, leaves = 0;
    planner.plan.forEach((F, fi) => {
      planner.state.view.floor = fi;
      const o = F.origin, toWorldXZ = (f, x, y) => [(o[0] + x) / 100, (o[1] + y) / 100];
      const ctx = { fi, F, cutaway: false, walking: true, export: false, light: true, wallH: F.ceil / 100, wallMats, mat, toWorldXZ };
      const ls = part.build(ctx).filter(m => m.userData.door.role === 'leaf').map(m => { m.updateMatrix(); return { i: m.userData.door.i, inv: m.matrix.clone().invert(), p: m.geometry.parameters }; });
      leaves += ls.length;
      const v = new THREE.Vector3();
      // distance (cm) from plan point (x, y) to a leaf's footprint
      const dist = (L, x, y) => { v.set((o[0] + x) / 100, 1, (o[1] + y) / 100).applyMatrix4(L.inv); return 100 * Math.hypot(Math.max(Math.abs(v.x) - L.p.width / 2, 0), Math.max(Math.abs(v.z) - L.p.depth / 2, 0)); };
      const wk = V.floorWalk(fi);
      const vps = V.roomList(fi).filter(rm => !rm.outdoor).map(rm => ({ rm, vp: V.roomViewpoint(fi, rm.i) })).filter(x => x.vp);
      for (const A of vps) for (const B of vps) {
        if (A === B) continue;
        const route = V.walkRoute(wk, A.vp, V.openStart(wk, B.vp, B.rm.poly) || B.vp);
        if (!route) continue;
        routes++;
        let worst = null;
        for (let s = 1; s < route.length; s++) {
          const p = route[s - 1], q = route[s], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y)));
          for (let t = 0; t <= n; t++) for (const L of ls) { const d = dist(L, p.x + (q.x - p.x) * t / n, p.y + (q.y - p.y) * t / n); if (!worst || d < worst.d) worst = { d, i: L.i }; }
        }
        if (worst && worst.d < R - 0.5) bad.push(`floor ${fi} ${A.rm.name} → ${B.rm.name}: ${worst.d.toFixed(0)} cm from the leaf of gap ${worst.i}`);
      }
    });
    wallMats.forEach(m => m.dispose());
    return { bad, routes, leaves };
  });
  assert(r.routes >= 20, `glides found (${r.routes})`);
  assert(r.leaves >= 10, `leaves found (${r.leaves})`);
  assert.equal(r.bad.length, 0, `${r.bad.length} of ${r.routes} glides within the walker's radius of a leaf: ${r.bad.join("; ")}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}
