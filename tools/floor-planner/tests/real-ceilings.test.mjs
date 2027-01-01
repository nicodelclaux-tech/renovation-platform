// Ceilings and cornices (3D realism plan, Task 1): only while walking, over indoor areas only, with a
// small chamfered cornice along the wall tops; never in the overview or the GLB export.
import { open, assert } from './helpers.mjs';

const settle = (page, ms = 400) => page.waitForTimeout(ms);
const rebuilt = page => page.waitForFunction(() => !planner.v3.dirtyBuild && !planner.v3.dirtyFurn, null, { timeout: 6000 });
const toggleWalk = async page => { await page.click('#walkBtn'); await settle(page, 500); await rebuilt(page); };
const open3d = async () => { const h = await open(); await h.page.click('[data-mode="3d"]'); await settle(h.page, 900); return h; };

/* In-page helpers: upRay(x, y, z, root) is the height of the first thing straight above a world point
 * (null: open sky); roomPoint() is the world XZ of the shown floor's main room label. */
const helpers = page => page.evaluate(() => {
  window.upRay = (x, y, z, root = planner.v3.building) => {
    root.updateMatrixWorld(true);
    const h = new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(0, 1, 0)).intersectObject(root, true)[0];
    return h ? h.point.y : null;
  };
  window.roomPoint = () => {
    const F = planner.plan[planner.state.view.floor], L = F.labels.find(l => l.dims && l.k !== 'outdoor' && l.area >= 0);
    return [(F.origin[0] + L.x) / 100, (F.origin[1] + L.y) / 100];
  };
  /* Wall faces round the main room, found by level rays below the cornice: hit point and normal. */
  window.wallFaces = (root, base) => {
    const ceil = planner.plan[planner.state.view.floor].ceil / 100, [x, z] = window.roomPoint(), out = [];
    root.updateMatrixWorld(true);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const o = new THREE.Vector3(x, base + ceil - 0.2, z);
      const h = new THREE.Raycaster(o, new THREE.Vector3(dx, 0, dz)).intersectObject(root, true)[0];
      if (h) out.push({ x: h.point.x, z: h.point.z, nx: -dx, nz: -dz });
    }
    return out;
  };
});

export async function ceilingOnlyWhileWalking() {
  const { page, errors } = await open3d();
  await helpers(page);
  const overview = () => page.evaluate(() => { const [x, z] = roomPoint(); return upRay(x, 1.6, z); });
  assert.equal(await overview(), null, 'overview: nothing over the room');
  await toggleWalk(page);
  const r = await page.evaluate(() => {
    const V = planner.v3, f = planner.state.view.floor, F = planner.plan[f], [x, z] = roomPoint();
    V.wp = { x: x * 100 - F.origin[0], y: z * 100 - F.origin[1] }; V.placeWalker();
    const p = V.camera.position;
    return { hit: upRay(p.x, p.y, p.z), ceil: F.ceil / 100 };
  });
  assert(r.hit !== null && Math.abs(r.hit - r.ceil) <= 0.02, 'walking: ceiling straight above at ceil: ' + JSON.stringify(r));
  await toggleWalk(page);
  assert.equal(await overview(), null, 'after walking the ceiling is gone');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function ceilingNotInExport() {
  const { page, errors } = await open3d();
  await helpers(page);
  await toggleWalk(page);
  const r = await page.evaluate(() => {
    const V = planner.v3, f = planner.state.view.floor, g = V.exportScene();
    g.updateMatrixWorld(true);
    // the export stacks every floor (the next slab sits on this ceiling height): ray only this floor's group
    const floor = g.getObjectByName(planner.plan[f].name + ' floor'), ceil = planner.plan[f].ceil / 100, elev = floor.position.y;
    const [x, z] = roomPoint(), within = (y, e) => y !== null && y <= e + ceil + 0.02;
    const faces = wallFaces(floor, elev);
    const out = { faces: faces.length, middle: within(upRay(x, elev + 1.6, z, floor), elev),
      cornice: faces.filter(w => within(upRay(w.x + w.nx * 0.04, elev + ceil - 0.2, w.z + w.nz * 0.04, floor), elev)).length };
    V.disposeExport(g);
    return out;
  });
  assert(r.faces >= 3, 'wall faces found in the export: ' + r.faces);
  assert.equal(r.middle, false, 'no ceiling in the export');
  assert.equal(r.cornice, 0, 'no cornice in the export');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function cornicePresent() {
  const { page, errors } = await open3d();
  await helpers(page);
  await toggleWalk(page);
  const r = await page.evaluate(() => {
    const ceil = planner.plan[planner.state.view.floor].ceil / 100;
    return { ceil, hits: wallFaces(planner.v3.building, 0).map(w => [0.04, 0.15].map(d => upRay(w.x + w.nx * d, ceil - 0.2, w.z + w.nz * d))) };
  });
  assert(r.hits.length >= 3, 'wall faces round the room: ' + r.hits.length);
  for (const [near, far] of r.hits) {
    // 4 cm out from the face is under the cornice's slope; 15 cm out is past it, on the ceiling
    assert(near !== null && near >= r.ceil - 0.1 && near <= r.ceil - 0.02, `cornice under the ceiling by the wall: ${near} (ceil ${r.ceil})`);
    assert(far !== null && far >= r.ceil - 0.1 && far <= r.ceil + 0.001, `above 15 cm out: ${far} (ceil ${r.ceil})`);
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function noCeilingOverOutdoor() {
  const { page, errors } = await open3d();
  await helpers(page);
  await toggleWalk(page);
  const n = await page.evaluate(() => planner.plan.length);
  let outdoor = 0, voids = 0;
  for (let f = 0; f < n; f++) {
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.evaluate(f => { planner.state.view.floor = f; planner.v3.dirtyBuild = true; planner.v3.needRender = true; }, f);
    await rebuilt(page);
    const r = await page.evaluate(() => {
      const F = planner.plan[planner.state.view.floor], ceil = F.ceil / 100;
      const inside = (x, y, p) => { let r = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) r = !r; return r; };
      const indoor = (x, y) => F.areas.some(a => a.k !== 'outdoor' && inside(x, y, a.p));
      // a lintel or wall may stand over a point (a hit from below it); a ceiling is a hit at ceil
      const covered = (x, y) => { const h = upRay((F.origin[0] + x) / 100, ceil - 0.2, (F.origin[1] + y) / 100); return h !== null && Math.abs(h - ceil) < 0.02; };
      const blocked = (x, y) => F.gaps.some(([gx, gy, w, h]) => x >= gx - 10 && x <= gx + w + 10 && y >= gy - 10 && y <= gy + h + 10);
      const out = { outdoor: 0, voids: 0, bad: [] };
      // a grid over every outdoor area, clear of indoor areas and openings
      for (const a of F.areas.filter(a => a.k === 'outdoor'))
        for (let x = 5; x < F.w; x += 40) for (let y = 5; y < F.h; y += 40) {
          if (!inside(x, y, a.p) || indoor(x, y) || blocked(x, y)) continue;
          out.outdoor++; if (covered(x, y)) out.bad.push(['outdoor', x, y]);
        }
      // (the lower ground's shower room has no area either, but its label sits on the basin, indoors)
      for (const l of F.labels) if (l.area < 0 && l.n !== 'Shower room' && !indoor(l.x, l.y)) { out.voids++; if (covered(l.x, l.y)) out.bad.push([l.n, l.x, l.y]); }
      return out;
    });
    assert.equal(JSON.stringify(r.bad), '[]', `floor ${f}: ceiling over outdoor or void`);
    outdoor += r.outdoor; voids += r.voids;
  }
  assert(outdoor >= 20 && voids >= 1, `sampled outdoor ${outdoor}, voids ${voids}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// The traced areas stop at the fitted joinery (wardrobes, kitchen runs, baths): the ceiling runs on over it.
export async function ceilingOverJoinery() {
  const { page, errors } = await open3d();
  await helpers(page);
  await toggleWalk(page);
  const n = await page.evaluate(() => planner.plan.length);
  let sampled = 0;
  for (let f = 0; f < n; f++) {
    await page.evaluate(f => { planner.state.view.floor = f; planner.v3.dirtyBuild = true; planner.v3.needRender = true; }, f);
    await rebuilt(page);
    const r = await page.evaluate(() => {
      const F = planner.plan[planner.state.view.floor], ceil = F.ceil / 100;
      const inside = (x, y, p) => { let r = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) r = !r; return r; };
      const out = { n: 0, open: [] };
      for (const p of F.fixtures) {
        const xs = p.filter((_, i) => !(i % 2)), ys = p.filter((_, i) => i % 2);
        // joinery of the house: not the lightwell (a void) and not on a terrace or in the garden
        if (F.labels.some(l => l.area < 0 && l.n === 'Void' && inside(l.x, l.y, p))) continue;
        for (let x = Math.min(...xs) + 2; x < Math.max(...xs); x += 15) for (let y = Math.min(...ys) + 2; y < Math.max(...ys); y += 15) {
          if (!inside(x, y, p) || F.areas.some(a => a.k === 'outdoor' && inside(x, y, a.p))) continue;
          // thin frames outside a terrace door are not indoors
          if (Math.max(...xs) - Math.min(...xs) < 10 || Math.max(...ys) - Math.min(...ys) < 10) continue;
          out.n++;
          if (upRay((F.origin[0] + x) / 100, 1.6, (F.origin[1] + y) / 100) === null) out.open.push([x, y]);
        }
      }
      return out;
    });
    assert.equal(r.open.length, 0, `floor ${f}: open sky over joinery at ${JSON.stringify(r.open.slice(0, 8))}`);
    sampled += r.n;
  }
  assert(sampled > 200, 'joinery points sampled: ' + sampled);
  assert.equal(errors.join('\n'), '', 'page errors');
}
