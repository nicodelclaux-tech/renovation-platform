// Windows (3D realism plan, Task 2): every window opening gets a painted frame (5 cm) with glazing
// bars (2.5 cm), glass set back toward the outside of the wall, and a window board inside at the
// sill (0.85 m, or the floor's measured gapHeights). The windows part owns the glass (floorGroup no
// longer draws a flat pane); in the cutaway there is no glass and the frames stop at the 1.1 m cut. windowInfo(fi) gives the daylight
// lane each glass rectangle and its into-the-room normal.
import { open, assert } from './helpers.mjs';

const settle = (page, ms = 400) => page.waitForTimeout(ms);
const rebuilt = page => page.waitForFunction(() => !planner.v3.dirtyBuild && !planner.v3.dirtyFurn, null, { timeout: 6000 });

/* Open the 3D view and capture the building-part context of the shown floor (the ground floor). */
async function withCtx() {
  const h = await open();
  const { page } = h;
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  await page.evaluate(() => {
    planner.v3.parts.push({ name: 'ctx-probe', build(ctx) { window.__ctx = ctx; return []; } });
    planner.v3.dirtyBuild = true; planner.v3.needRender = true;
  });
  await rebuilt(page);
  await page.evaluate(() => { const V = planner.v3; V.parts.splice(V.parts.findIndex(p => p.name === 'ctx-probe'), 1); });
  return h;
}
/* The windows part's raw output for the captured floor, with full walls or cut away: each mesh's
 * role (userData.win), material name and world box; geometry is disposed afterwards. */
const partOutput = (page, cutaway) => page.evaluate(cut => {
  const V = planner.v3, c = window.__ctx, F = c.F;
  const ctx = Object.assign({}, c, { cutaway: cut, wallH: cut ? 1.1 : F.ceil / 100, walking: !cut });
  const part = V.parts.find(p => p.name === 'windows');
  const out = part.build(ctx);
  const res = out.map(m => {
    m.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(m);
    return { role: m.userData.win, op: m.userData.op, mat: m.material.name, transparent: !!m.material.transparent, min: b.min.toArray(), max: b.max.toArray() };
  });
  for (const m of out) m.geometry.dispose();
  // (windows a glazed span replaces draw nothing of their own)
  return { res, ops: V.openings(c.fi).filter(o => o.kind === 'window' && !V.gapReplaced(c.fi, o.i)), fi: c.fi };
}, cutaway);

// 1. Full walls: every window has frame pieces along all four glass edges and at least one bar.
export async function windowsHaveFrames() {
  const { page, errors } = await withCtx();
  const { res, ops, fi } = await partOutput(page, false);
  assert.equal(fi, 1, 'the ground floor is shown');
  assert(ops.length >= 1, 'the ground floor has windows');
  const near = (a, b) => Math.abs(a - b) <= 0.05 + 1e-6;
  for (const o of ops) {
    const mine = res.filter(r => r.op === o.i);
    const glass = mine.filter(r => r.role === 'glass'), frame = mine.filter(r => r.role === 'frame'), bars = mine.filter(r => r.role === 'bar');
    assert.equal(glass.length, 1, `one glass pane in window ${o.i}`);
    assert(frame.length >= 4, `window ${o.i} has frame pieces (${frame.length})`);
    assert(bars.length >= 1, `window ${o.i} has a glazing bar`);
    const g = glass[0], u = o.along === 'x' ? 0 : 2;
    const edges = { left: [u, g.min[u]], right: [u, g.max[u]], bottom: [1, g.min[1]], top: [1, g.max[1]] };
    for (const [name, [ax, v]] of Object.entries(edges)) {
      // a frame piece whose nearer face on that axis lies within 5 cm of the glass edge, and overlaps the edge
      const hit = frame.some(f => (near(f.min[ax], v) || near(f.max[ax], v) || (f.min[ax] <= v && f.max[ax] >= v)));
      assert(hit, `window ${o.i}: frame within 5 cm of the glass ${name} edge`);
    }
    // frame 5 cm, bars 2.5 cm (their smaller in-plane size)
    const inPlane = r => Math.min(r.max[u] - r.min[u], r.max[1] - r.min[1]);
    assert(frame.every(f => Math.abs(inPlane(f) - 0.05) < 1e-3), `window ${o.i}: frame pieces are 5 cm`);
    assert(bars.every(b => Math.abs(inPlane(b) - 0.025) < 1e-3), `window ${o.i}: bars are 2.5 cm`);
    assert(frame.concat(bars).every(f => f.mat === 'win-frame'), 'frames and bars share the frame material');
  }
  // the merged building carries the frame material and the glass while walls are full height
  await page.click('#cutawayBtn'); await settle(page, 300); await rebuilt(page);
  const mats = await page.evaluate(() => { const s = new Set(); planner.v3.building.traverse(o => { if (o.isMesh) s.add(o.material.name || (o.material.transparent ? 'glass' : '')); }); return [...s]; });
  assert(mats.includes('win-frame') && mats.includes('glass'), 'the building has frames and glass: ' + mats.join());
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. The glass sits at least 3 cm from the wall mid-line, toward the outside.
export async function glassRecessed() {
  const { page, errors } = await withCtx();
  const { res, ops } = await partOutput(page, false);
  const info = await page.evaluate(() => planner.v3.windowInfo(1));
  for (const o of ops) {
    const g = res.find(r => r.op === o.i && r.role === 'glass');
    const w = info.find(w => Math.hypot(w.x - o.x, w.z - o.z) < o.depth + 0.1);
    assert(w, `windowInfo has window ${o.i}`);
    const cx = (g.min[0] + g.max[0]) / 2, cz = (g.min[2] + g.max[2]) / 2;
    const off = (cx - o.x) * w.normal[0] + (cz - o.z) * w.normal[1];
    assert(off <= -0.03 + 1e-6, `window ${o.i}: glass ${(-off * 100).toFixed(1)} cm toward the outside`);
    // and still inside the wall's depth
    assert(-off < o.depth / 2, `window ${o.i}: glass inside the wall`);
  }
  // on every floor, frames and bars stay within the wall's depth (±depth/2 across the mid-line)
  const outside = await page.evaluate(() => {
    const V = planner.v3, c = window.__ctx, part = V.parts.find(p => p.name === 'windows'), bad = [];
    planner.plan.forEach((F, fi) => {
      const out = part.build(Object.assign({}, c, { fi, F, cutaway: false, wallH: F.ceil / 100, walking: true }));
      const ops = V.openings(fi);
      for (const m of out) {
        if (m.userData.win !== 'frame' && m.userData.win !== 'bar') continue;
        // a bay window's (F.bayWalls) across its wall's local z, through the turn
        const bw = V.bayWalls(fi).wins.find(w => w.i === m.userData.op);
        if (bw) {
          m.updateMatrixWorld(true);
          const p = m.geometry.attributes.position, v = new THREE.Vector3(), s = Math.sin(bw.phi), c = Math.cos(bw.phi);
          for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
            const a = (v.x - bw.x) * s + (v.z - bw.z) * c;
            if (Math.abs(a) > bw.depth / 2 + 1e-6) { bad.push(`floor ${fi} ${bw.i} ${m.userData.win}: ${(a * 100).toFixed(1)} cm, wall ±${(bw.depth * 50).toFixed(1)}`); break; }
          }
          continue;
        }
        // a window's pieces carry its gap index, a glazed span's its span id
        const o = typeof m.userData.op === 'number' ? ops[m.userData.op] : V.glazedSpans(fi).find(s => s.i === m.userData.op), b = new THREE.Box3().setFromObject(m), a = o.along === 'x' ? 'z' : 'x';
        const lo = b.min[a] - o[a], hi = b.max[a] - o[a];
        if (lo < -o.depth / 2 - 1e-6 || hi > o.depth / 2 + 1e-6) bad.push(`floor ${fi} gap ${o.i} ${m.userData.win}: ${(lo * 100).toFixed(1)}..${(hi * 100).toFixed(1)} cm, wall ±${(o.depth * 50).toFixed(1)}`);
      }
      for (const m of out) m.geometry.dispose();
    });
    return [...new Set(bad)];
  });
  assert.equal(outside.length, 0, 'frames and bars past the wall faces: ' + outside.join('; '));
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3. A window board projects 2–6 cm into the room at the window's sill (gapHeight: 0.85 m unless measured).
export async function windowBoard() {
  const { page, errors } = await withCtx();
  const { res, ops } = await partOutput(page, false);
  const info = await page.evaluate(() => planner.v3.windowInfo(1));
  const sills = await page.evaluate(() => planner.plan[1].gaps.map((_, i) => planner.v3.gapHeight(1, i).sill));
  for (const o of ops) {
    const b = res.find(r => r.op === o.i && r.role === 'board');
    assert(b, `window ${o.i} has a board`);
    const w = info.find(w => Math.hypot(w.x - o.x, w.z - o.z) < o.depth + 0.1);
    const [nx, nz] = w.normal;
    // the board's furthest reach into the room, past the room face of the wall
    const reach = (nx ? (nx > 0 ? b.max[0] - o.x : o.x - b.min[0]) : (nz > 0 ? b.max[2] - o.z : o.z - b.min[2])) - o.depth / 2;
    assert(reach >= 0.02 - 1e-6 && reach <= 0.06 + 1e-6, `window ${o.i}: board projects ${(reach * 100).toFixed(1)} cm`);
    const sill = sills[o.i];
    assert(b.max[1] >= sill - 0.01 && b.max[1] <= sill + 0.03, `window ${o.i}: board top at the ${sill} m sill (${b.max[1].toFixed(3)} m)`);
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 4. Cutaway: no glass, and every frame part stops at the 1.1 m cut (the overview scene too).
export async function cutawayWindows() {
  const { page, errors } = await withCtx();
  const { res } = await partOutput(page, true);
  assert(!res.some(r => r.role === 'glass' || r.transparent), 'no glass in the cutaway part output');
  assert(res.some(r => r.role === 'frame'), 'frames still show below the cut');
  assert(res.every(r => r.max[1] <= 1.1 + 1e-6), 'every window part stops at 1.1 m: ' + Math.max(...res.map(r => r.max[1])));
  const scene = await page.evaluate(() => {
    let glass = 0, top = 0;
    planner.v3.building.traverse(o => {
      if (!o.isMesh) return;
      if (o.material.transparent && o.material.opacity < 0.5) glass++;
      if (o.material.name === 'win-frame') { o.geometry.computeBoundingBox(); top = Math.max(top, o.geometry.boundingBox.max.y); }
    });
    return { glass, top };
  });
  assert.equal(scene.glass, 0, 'no glass in the cut-away overview');
  assert(scene.top > 0 && scene.top <= 1.1 + 1e-6, `overview frames stop at the cut (${scene.top})`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 5. windowInfo(1): one entry per window opening, each normal pointing into an indoor area.
export async function windowInfoMatches() {
  const { page, errors } = await open();
  const r = await page.evaluate(() => {
    const V = planner.v3, F = planner.plan[1], info = V.windowInfo(1), ops = V.openings(1).filter(o => o.kind === 'window'), hs = ops.map(o => V.gapHeight(1, o.i));
    const pip = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    const kindAt = (wx, wz) => { const x = wx * 100 - F.origin[0], y = wz * 100 - F.origin[1]; const a = F.areas.find(a => pip(x, y, a.p)); return a ? a.k : null; };
    return {
      n: info.length, ops: ops.length, same: V.windowInfo(1) === info,
      each: info.map((w, k) => {
        // 30 cm into the room, sampled across the glass width
        const t = [-w.normal[1], w.normal[0]], kinds = [];
        for (let s = -0.4; s <= 0.4001; s += 0.2) kinds.push(kindAt(w.x + w.normal[0] * 0.3 + t[0] * s * w.width, w.z + w.normal[1] * 0.3 + t[1] * s * w.width));
        return { w, kinds, h: hs[k] };
      }),
    };
  });
  assert.equal(r.n, r.ops, 'one windowInfo entry per window opening');
  for (const { w, kinds, h } of r.each) {
    assert(Math.abs(Math.hypot(...w.normal) - 1) < 1e-9 && (w.normal[0] === 0 || w.normal[1] === 0), 'unit, axis-aligned normal: ' + JSON.stringify(w.normal));
    // the glass sits inside its opening's sill and head
    assert(w.y1 > w.y0 && w.y0 >= h.sill && w.y1 <= h.head + 1e-9 && w.width > 0, 'glass rectangle: ' + JSON.stringify(w));
    assert(kinds.some(k => k && k !== 'outdoor'), `normal ${w.normal} points into an indoor area: ${kinds}`);
  }
  // the wide window's room is on its −z side, the terrace window's on its +z side
  const front = r.each.find(e => e.w.width > 0.9), side = r.each.find(e => Math.abs(e.w.z - ((-1296 + 298) / 100)) < 0.1);
  assert(front && front.w.normal[1] === -1, 'the wide window faces into the reception room (−z)');
  assert(side && side.w.normal[1] === 1, 'the terrace window faces into the room (+z)');
  assert(r.same, 'cached per floor');
  assert.equal(errors.join('\n'), '', 'page errors');
}
