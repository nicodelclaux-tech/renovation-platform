// Lane 4, skirting and wall edges (3D realism plan, Task 4): a 12 cm × 1.5 cm trim board along the
// wall faces and window sills that border indoor rooms, broken at door openings, and a soft dark edge
// band on the floor where wall meets floor (not exported).
import { open, assert } from './helpers.mjs';

const settle = (page, ms = 400) => page.waitForTimeout(ms);
const rebuilt = page => page.waitForFunction(() => !planner.v3.dirtyBuild && !planner.v3.dirtyFurn, null, { timeout: 6000 });
const GF = 1;

/* Ground floor with no furniture, walking (full-height walls) or in the cutaway overview. */
async function show(walk) {
  const h = await open();
  const { page } = h;
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  await page.evaluate(() => { planner.layout().items = []; planner.renderAll(); planner.v3.dirtyFurn = true; });
  if (walk) { await page.click('#walkBtn'); await settle(page, 500); }
  await rebuilt(page);
  return h;
}

/* Rays from 30 cm in front of ground-floor wall faces, level, at 6 cm and 20 cm: the first face
 * found that meets the description (the 20 cm ray hits a face 30 cm ahead, square on). */
const probeWalls = (page, root = 'view') => page.evaluate(([f, root]) => {
  const V = planner.v3;
  let target = V.building, y0 = V.floorElev(f), ex = null;
  if (root === 'export') {
    ex = V.exportScene(); ex.updateMatrixWorld(true);
    const fl = ex.children[f]; target = fl.getObjectByName('Building'); y0 = fl.position.y;
  } else target.updateMatrixWorld(true);
  const o = planner.plan[f].origin, found = [];
  const inPoly = (x, y, p) => {
    let c = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
    return c;
  };
  for (const a of planner.plan[f].areas.filter(a => a.k !== 'outdoor')) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < a.p.length; i += 2) { x0 = Math.min(x0, a.p[i]); x1 = Math.max(x1, a.p[i]); z0 = Math.min(z0, a.p[i + 1]); z1 = Math.max(z1, a.p[i + 1]); }
    for (let x = x0 + 40; x < x1 - 40; x += 37) for (let z = z0 + 40; z < z1 - 40; z += 37) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const cast = (y, back) => {
        const from = new THREE.Vector3((o[0] + x) / 100, y0 + y, (o[1] + z) / 100), dir = new THREE.Vector3(dx, 0, dz);
        const h = new THREE.Raycaster(from.addScaledVector(dir, back), dir, 0, 20).intersectObject(target, true)[0];
        return h && { d: h.distance, n: h.face.normal.clone().transformDirection(h.object.matrixWorld).dot(dir), p: h.point };
      };
      const far = cast(0.2, 0);
      if (!far || far.d < 0.4 || far.n > -0.999) continue;
      // walls only, not joinery: 2 cm behind the face is inside a wall polygon
      const px = far.p.x * 100 - o[0] + dx * 2, pz = far.p.z * 100 - o[1] + dz * 2;
      if (!planner.plan[f].walls.some(g => g.filter(ring => inPoly(px, pz, ring)).length % 2)) continue;
      const back = far.d - 0.3, high = cast(0.2, back), low = cast(0.06, back), above = cast(0.125, back), top = cast(0.115, back);
      if (high && low && above && top) found.push({ high: high.d, low: low.d, above: above.d, top: top.d });
    }
  }
  if (ex) V.disposeExport(ex);
  return found;
}, [GF, root]);

/* Faces with skirting: the low ray stops 1.5 cm short of where the high one does. */
const skirted = faces => faces.filter(r => Math.abs(r.high - r.low - 0.015) < 0.002);

// 1. A level ray at 6 cm hits skirting 1.5 cm proud of the wall face; at 20 cm it hits the wall.
export async function skirtingAlongWalls() {
  const { page, errors } = await show(true);
  const faces = await probeWalls(page);
  assert(faces.length > 30, `enough wall faces probed (${faces.length})`);
  const on = skirted(faces);
  assert(on.length > faces.length * 0.8, `most indoor wall faces have skirting (${on.length} of ${faces.length})`);
  assert(on.every(r => Math.abs(r.high - 0.3) < 0.002), 'at 20 cm the ray reaches the wall face');
  assert(on.every(r => Math.abs(r.top - r.low) < 0.002 && Math.abs(r.above - r.high) < 0.002), 'the board is 12 cm tall');
  assert.equal(errors.join('\n'), '', 'page errors');
}

/* What the skirting part builds for every floor: each mesh's name and its triangles in plan cm. */
const partMeshes = (page, flags = {}) => page.evaluate(flags => planner.plan.map((F, fi) => {
  const V = planner.v3, part = V.parts.find(p => p.name === 'skirting');
  const trim = new THREE.MeshStandardMaterial();
  const ctx = { fi, F, cutaway: false, walking: false, export: false, light: true, wallH: F.ceil / 100, wallMats: [trim, trim], mat: () => trim,
    toWorldXZ: (f, x, y) => [(planner.plan[f].origin[0] + x) / 100, (planner.plan[f].origin[1] + y) / 100], ...flags };
  const out = part.build(ctx).map(m => {
    const a = m.geometry.attributes.position, tris = [];
    for (let i = 0; i < a.count; i += 3) tris.push([0, 1, 2].map(k => [a.getX(i + k) * 100 - F.origin[0], a.getY(i + k) * 100, a.getZ(i + k) * 100 - F.origin[1]]));
    const r = { name: m.name, trim: m.material === trim, tris };
    m.geometry.dispose();
    return r;
  });
  trim.dispose();
  return { gaps: F.gaps, meshes: out };
}), flags);

// 2. No skirting (and no edge band) inside any door opening's clear rectangle, on any floor (windows
//    keep theirs: there is wall under them).
export async function skirtingBreaksAtOpenings() {
  const { page, errors } = await show(false);
  const floors = await partMeshes(page);
  for (const [fi, { gaps, meshes }] of floors.entries()) {
    assert.equal(meshes.map(m => m.name).join(), 'skirt_board,skirt_edge', `floor ${fi}: board and band`);
    assert(meshes[0].trim && meshes[0].tris.length > 50, `floor ${fi}: skirting in trim`);
    // the band runs wherever the board does: a point 5 cm out from each long board face is in it
    const inTri = (x, z, t) => { const s = [0, 1, 2].map(i => { const a = t[i], b = t[(i + 1) % 3]; return (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]); }); return s.every(v => v >= -1e-3) || s.every(v => v <= 1e-3); };
    let long = 0, banded = 0;
    for (const t of meshes[0].tris) {
      // the face fronting the room: upright, from the floor to the board's top
      const [a, b] = [t[0], t[1]], len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (len < 40 || t.every(v => Math.abs(v[1] - t[0][1]) < 0.01)) continue;
      const x = (a[0] + b[0]) / 2, z = (a[2] + b[2]) / 2, nx = -(b[2] - a[2]) / len, nz = (b[0] - a[0]) / len;
      long++;
      if ([1, -1].some(k => meshes[1].tris.some(u => inTri(x + k * nx * 5, z + k * nz * 5, u)))) banded++;
    }
    assert(long > 10 && banded === long, `floor ${fi}: the band beside every long board (${banded} of ${long})`);
    for (const m of meshes) for (const t of m.tris) {
      // sample the triangle: corners, edge points and inside
      for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12 - i; j++) {
        const x = (t[0][0] * i + t[1][0] * j + t[2][0] * (12 - i - j)) / 12, z = (t[0][2] * i + t[1][2] * j + t[2][2] * (12 - i - j)) / 12;
        const g = gaps.find(([gx, gy, gw, gh, win]) => !win && x > gx + 0.01 && x < gx + gw - 0.01 && z > gy + 0.01 && z < gy + gh - 0.01);
        assert(!g, `floor ${fi}: ${m.name} at ${x.toFixed(1)},${z.toFixed(1)} is inside the opening ${JSON.stringify(g)}`);
      }
    }
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3. In a walk view, the floor where it meets a wall is visibly darker than the wall face.
export async function edgeBand() {
  const { page, errors } = await show(true);
  const pts = await page.evaluate(f => {
    const V = planner.v3, o = planner.plan[f].origin, y0 = V.floorElev(f);
    V.building.updateMatrixWorld(true);
    const ray = (x, z, y, dx, dz) => {
      const dir = new THREE.Vector3(dx, 0, dz), h = new THREE.Raycaster(new THREE.Vector3(x, y0 + y, z), dir, 0, 20).intersectObject(V.building, true)[0];
      return h && { d: h.distance, p: h.point, n: h.face.normal.dot(dir) };
    };
    // from a room (the main room first, then the floor's other rooms: door leaves and architraves can
    // stand in the way of every probe from one room), the nearest square-on wall face at least 1.7 m
    // away with clear wall for 40 cm each side
    const labels = planner.plan[f].labels, rooms = [...labels.filter(l => l.dims), ...labels.filter(l => !l.dims)];
    for (const L of rooms) {
      const X = (o[0] + L.x) / 100, Z = (o[1] + L.y) / 100;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let s = -3; s <= 3; s += 0.25) {
        const ax = X + dz * s, az = Z + dx * s;
        const hs = [-0.4, 0, 0.4].map(k => ray(ax + dz * k, az + dx * k, 0.5, dx, dz));
        if (!hs.every(h => h && h.n < -0.999 && h.d > 1.7 && Math.abs(h.d - hs[1].d) < 0.005)) continue;
        // a wall with its board (not the wall under a window, which is an opening)
        if (![-0.4, 0, 0.4].every(k => { const h = ray(ax + dz * k, az + dx * k, 0.06, dx, dz); return h && Math.abs(hs[1].d - h.d - 0.015) < 0.002; })) continue;
        const w = hs[1].p, back = d => [w.x - dx * d, w.z - dz * d];
        // open floor in front of it, no joinery standing there
        const bare = d => { const [x, z] = back(d), h = new THREE.Raycaster(new THREE.Vector3(x, y0 + 1.5, z), new THREE.Vector3(0, -1, 0)).intersectObject(V.building, true)[0]; return h && h.point.y - y0 < 0.01; };
        if (![0.028, 0.45, 1, 1.5].every(bare)) continue;
        V.wp = { x: back(1.5)[0] * 100 - o[0], y: back(1.5)[1] * 100 - o[1] };
        V.yaw = Math.atan2(-dx, -dz); V.pitch = -0.7; V.eye = 1.6; V.placeWalker();
        const at = (d, y) => { const [x, z] = back(d); return [x, y0 + y, z]; };
        return { junction: at(0.028, 0.002), floor: at(0.45, 0.002), wall: at(0, 0.4), room: L.n };
      }
    }
    return null;
  }, GF);
  assert(pts, 'a wall to look at');
  await settle(page, 500);
  const lum = await page.evaluate(pts => {
    const V = planner.v3, el = V.renderer.domElement;
    V.renderer.render(V.scene, V.camera);
    const c = document.createElement('canvas'); c.width = el.width; c.height = el.height;
    const g = c.getContext('2d'); g.drawImage(el, 0, 0);
    return Object.fromEntries(Object.entries(pts).filter(([k]) => k !== 'room').map(([k, w]) => {
      const p = new THREE.Vector3(...w).project(V.camera);
      // a strip along the junction: wide, 3 px tall, so board texture and plank seams average out
      const d = g.getImageData(Math.round((p.x + 1) / 2 * el.width) - 20, Math.round((1 - p.y) / 2 * el.height) - 1, 41, 3).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      return [k, s / (d.length / 4)];
    }));
  }, pts);
  assert(lum.junction < lum.wall * 0.92, `${pts.room}: the junction (${lum.junction.toFixed(0)}) is at least 8% darker than the wall face (${lum.wall.toFixed(0)})`);
  assert(lum.junction < lum.floor * 0.92, `and than the floor away from the wall (${lum.floor.toFixed(0)})`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 4. Skirting shows in the cutaway overview and is in the export scene; the edge band is not exported.
export async function skirtingInCutawayAndExport() {
  const { page, errors } = await show(false);
  assert.equal(await page.evaluate(() => planner.v3.cutaway && !planner.v3.walk), true, 'cutaway overview');
  for (const root of ['view', 'export']) {
    const faces = await probeWalls(page, root), on = skirted(faces);
    assert(on.length > faces.length * 0.8 && on.length > 30, `${root}: skirting on the walls (${on.length} of ${faces.length})`);
  }
  const names = (await partMeshes(page, { export: true }))[GF].meshes.map(m => m.name);
  assert.equal(names.join(), 'skirt_board', 'no edge band in the export');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 5. The band's texture and material are made once: rebuilds do not add geometries or textures.
export async function skirtingDoesNotLeak() {
  const { page, errors } = await show(false);
  const toggle = async () => { await page.click('#walkBtn'); await settle(page, 300); await rebuilt(page); await settle(page, 300); };
  const memory = () => page.evaluate(() => ({ ...planner.v3.renderer.info.memory }));
  await toggle(); await toggle();
  const a = await memory();
  for (let i = 0; i < 4; i++) await toggle();
  assert.equal(JSON.stringify(await memory()), JSON.stringify(a), 'geometries and textures unchanged after repeated rebuilds');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 6. Under a window the board runs on: a level ray at 6 cm from inside the room toward the window
//    stops at a board standing in front of the sill.
export async function skirtingUnderWindows() {
  const { page, errors } = await show(true);
  const seen = await page.evaluate(f => {
    const V = planner.v3, F = planner.plan[f], o = F.origin, out = [];
    V.building.updateMatrixWorld(true);
      for (const [gx, gy, gw, gh, win] of F.gaps) {
        if (!win) continue;
        const alongX = gw >= gh;
        for (const sign of [-1, 1]) {
          const face = alongX ? gy + (sign > 0 ? gh : 0) : gx + (sign > 0 ? gw : 0);
          const mid = alongX ? gx + gw / 2 : gy + gh / 2;
          const x = alongX ? mid : face + sign * 30, z = alongX ? face + sign * 30 : mid;
          // from inside a room only
          if (!F.areas.some(a => a.k !== 'outdoor' && inPoly(x, z, a.p))) continue;
          const cast = y => {
            const dir = new THREE.Vector3(alongX ? 0 : -sign, 0, alongX ? -sign : 0);
            const h = new THREE.Raycaster(new THREE.Vector3((o[0] + x) / 100, V.floorElev(f) + y, (o[1] + z) / 100), dir).intersectObject(V.building, true)[0];
            return h && h.distance * 100;
          };
          out.push({ gap: [gx, gy, gw, gh], low: cast(0.06), high: cast(0.2) });
        }
      }
    return out;
    function inPoly(x, y, p) {
      let c = false;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
      return c;
    }
  }, GF);
  // where the sill itself is in reach (no joinery in front of it), the board is 0.5 to 3.5 cm proud
  const sills = seen.filter(s => Math.abs(s.high - 30) < 0.2);
  assert(sills.length > 0, 'a window sill seen from a room: ' + JSON.stringify(seen));
  assert(sills.every(s => s.high - s.low > 0.4 && s.high - s.low < 3.6), 'board below every window: ' + JSON.stringify(sills));
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 7. Nothing sticks out past a corner into the open: no board or band geometry lies more than 2 cm
//    into an outdoor area or out of the house. (Room polygons leave slivers uncovered, so "outside" is
//    the outdoor areas plus what a flood from the plan's edge reaches, stopped by walls, openings,
//    rooms and joinery.)
export async function skirtingStaysInRooms() {
  const { page, errors } = await show(false);
  const floors = await partMeshes(page);
  const bad = await page.evaluate(floors => floors.map(({ meshes }, fi) => {
    const F = planner.plan[fi], pts = [];
    for (const m of meshes) for (const t of m.tris) for (const v of t) pts.push([v[0], v[2], m.name]);
    // 1 px = 1 cm, with a margin all round
    const M = 100, W = Math.ceil(F.w + 2 * M), H = Math.ceil(F.h + 2 * M);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }); g.translate(M, M); g.fillStyle = '#000';
    // barriers are grown by 3 cm, closing the slivers left between traced walls and rooms
    g.strokeStyle = '#000'; g.lineWidth = 6; g.lineJoin = 'round';
    const path = (rings, grow) => { g.beginPath(); for (const r of rings) { for (let i = 0; i < r.length; i += 2) g[i ? 'lineTo' : 'moveTo'](r[i], r[i + 1]); g.closePath(); } g.fill('evenodd'); if (grow) g.stroke(); };
    for (const group of F.walls) path(group, true);
    for (const a of F.areas) if (a.k !== 'outdoor') path([a.p], true);
    for (const p of F.fixtures) path([p], true);
    for (const [x, y, w, h] of F.gaps) g.fillRect(x - 3, y - 3, w + 6, h + 6);
    const barrier = g.getImageData(0, 0, W, H).data, open = new Uint8Array(W * H), todo = [0];
    open[0] = 1;
    while (todo.length) {
      const i = todo.pop(), x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && !open[j] && barrier[j * 4 + 3] < 128) { open[j] = 1; todo.push(j); }
    }
    // outdoor areas count as open too, except where a wall, an opening or a room covers them
    g.clearRect(-M, -M, W, H);
    for (const a of F.areas) if (a.k === 'outdoor') path([a.p]);
    g.globalCompositeOperation = 'destination-out';
    for (const group of F.walls) path(group);
    for (const a of F.areas) if (a.k !== 'outdoor') path([a.p]);
    for (const [x, y, w, h] of F.gaps) g.fillRect(x, y, w, h);
    const out = g.getImageData(0, 0, W, H).data;
    for (let i = 0; i < W * H; i++) if (out[i * 4 + 3] > 127) open[i] = 1;
    const isOpen = (x, y) => open[Math.floor(y + M) * W + Math.floor(x + M)] === 1;
    const far = ([x, y]) => isOpen(x, y) && [...Array(16).keys()].every(k => isOpen(x + 2 * Math.cos(k * Math.PI / 8), y + 2 * Math.sin(k * Math.PI / 8)));
    return [...new Set(pts.filter(far).map(p => `${p[2]} ${p[0].toFixed(1)},${p[1].toFixed(1)}`))];
  }), floors);
  for (const [fi, out] of bad.entries()) assert(!out.length, `floor ${fi}: ${out.length} points out in the open: ${out.slice(0, 12).join('; ')}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 8. Where a side wall meets a window sill, its board and band reach the sill: no bare notch in the
//    corner. Each corner: floor, the corner in plan cm, the way along the side wall away from the
//    sill, and the way out of that wall into the room.
export async function skirtingInSillCorners() {
  const { page, errors } = await show(false);
  const floors = await partMeshes(page);
  const corners = [
    [2, 597, 282, 0, -1, -1, 0], [2, 597, 290, 0, 1, -1, 0], [2, 42, 256, 0, 1, 1, 0],
    [2, 258, 534, -1, 0, 0, 1], [2, 269, 534, 1, 0, 0, 1], [2, 411, 534, -1, 0, 0, 1], [2, 422, 534, 1, 0, 0, 1],
    [3, 587, 562, 0, -1, -1, 0], [4, 586, 390, 0, -1, -1, 0], [4, 586, 400, 0, 1, -1, 0],
  ];
  // distance in plan from a point to a triangle
  const dist = (x, z, t) => {
    const s = [0, 1, 2].map(i => { const a = t[i], b = t[(i + 1) % 3]; return (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]); });
    const area = (t[1][0] - t[0][0]) * (t[2][2] - t[0][2]) - (t[1][2] - t[0][2]) * (t[2][0] - t[0][0]);
    if (Math.abs(area) > 1e-3 && (s.every(v => v >= 0) || s.every(v => v <= 0))) return 0;
    return Math.min(...[0, 1, 2].map(i => {
      const a = t[i], b = t[(i + 1) % 3], dx = b[0] - a[0], dz = b[2] - a[2], L = dx * dx + dz * dz;
      const u = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / L)) : 0;
      return Math.hypot(x - a[0] - u * dx, z - a[2] - u * dz);
    }));
  };
  const bare = [];
  for (const [fi, x, y, ax, ay, nx, ny] of corners) {
    const [board, band] = floors[fi].meshes;
    for (let k = 0; k <= 10; k++) {
      const px = x + ax * k, py = y + ay * k;
      if (!board.tris.some(t => dist(px, py, t) <= 1)) bare.push(`floor ${fi} ${x},${y}: board at ${px},${py}`);
      if (!band.tris.some(t => dist(px + nx * 5, py + ny * 5, t) <= 1)) bare.push(`floor ${fi} ${x},${y}: band at ${px + nx * 5},${py + ny * 5}`);
    }
  }
  assert(!bare.length, `${bare.length} bare points: ${bare.slice(0, 40).join('; ')}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 9. The part's helpers stay in its block: none of them is a global (sloppy-mode block functions would be).
export async function skirtingKeepsToItsBlock() {
  const { page, errors } = await open();
  const leaked = await page.evaluate(() => ['runs', 'sillRuns', 'outsideOpenings', 'minusRect', 'quads', 'edgeMaterial', 'inGap'].filter(n => n in window));
  assert.equal(leaked.join(', '), '', 'no skirting helper on the global object');
  assert.equal(errors.join('\n'), '', 'page errors');
}
