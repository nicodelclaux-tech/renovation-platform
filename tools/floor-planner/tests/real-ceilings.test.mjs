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

// The ceiling is lit by the room's light, with only a small glow of its own: with the lights out it goes
// dark (an exposure change can't tell the two apart: it scales a glow just as much).
export async function ceilingIsLit() {
  const { page, errors } = await open3d();
  await toggleWalk(page);
  const r = await page.evaluate(() => {
    const V = planner.v3, f = planner.state.view.floor, F = planner.plan[f], L = F.labels.find(l => l.dims && l.k !== 'outdoor' && l.area >= 0);
    V.wp = { x: L.x, y: L.y }; V.pitch = 1.2; V.placeWalker();
    const gl = V.renderer.domElement, c = document.createElement('canvas'); c.width = gl.width; c.height = gl.height;
    const g = c.getContext('2d');
    const luma = () => {
      V.renderer.render(V.scene, V.camera); g.drawImage(gl, 0, 0);
      const p = g.getImageData(c.width / 2 | 0, c.height / 2 | 0, 1, 1).data;
      return 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
    };
    const lit = luma(), env = V.scene.environment, sun = V.sun.intensity;
    V.scene.environment = null; V.sun.intensity = 0;
    const unlit = luma();
    V.scene.environment = env; V.sun.intensity = sun; V.needRender = true;
    return { lit, unlit };
  });
  assert(r.lit > 140 && r.lit < 200, 'a calm ceiling, a little below the walls: ' + JSON.stringify(r));
  assert(r.unlit < r.lit * 0.45, 'mostly lit by the room, not by itself: ' + JSON.stringify(r));
  assert.equal(errors.join('\n'), '', 'page errors');
}

// An outdoor area walled in on every side (a courtyard) is still open to the sky. The plan has none, so
// one of the top floor's rooms is turned into one before its ceiling is first built.
export async function noCeilingOverCourtyard() {
  const { page, errors } = await open3d();
  await helpers(page);
  await page.evaluate(() => {
    planner.plan[4].areas.find(a => a.k === 'bath').k = 'outdoor';
    planner.state.view.floor = 4; planner.v3.dirtyBuild = true; planner.v3.needRender = true;
  });
  await rebuilt(page);
  await toggleWalk(page);
  const r = await page.evaluate(() => {
    const F = planner.plan[4], l = F.labels.find(l => l.k === 'bath');
    const up = (x, y) => upRay((F.origin[0] + x) / 100, 1.6, (F.origin[1] + y) / 100);
    const bed = F.labels.find(l => l.k === 'bed');
    return { floor: planner.state.view.floor, courtyard: up(l.x, l.y), room: up(bed.x, bed.y) };
  });
  assert.equal(r.floor, 4, 'top floor');
  assert(r.room !== null, 'the bedroom keeps its ceiling');
  assert.equal(r.courtyard, null, 'open sky over the courtyard');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// A cornice run shorter than 10 cm on its own (the end of a thin lintel or mullion, a stray step of the
// tracing) is left out; one linking two kept runs (the end of a thin wall, a jog) stays, so the crown has
// no notches and its corners stay mitred.
export async function noCorniceStubs() {
  const { page, errors } = await open3d();
  await toggleWalk(page);
  const n = await page.evaluate(() => planner.plan.length);
  let links = 0;
  for (let f = 0; f < n; f++) {
    await page.evaluate(f => { planner.state.view.floor = f; planner.v3.dirtyBuild = true; planner.v3.needRender = true; }, f);
    await rebuilt(page);
    const r = await page.evaluate(() => {
      const F = planner.plan[planner.state.view.floor], low = F.ceil / 100 - 0.08;
      const lows = [];
      planner.v3.building.traverse(o => {
        const p = o.isMesh && o.geometry.attributes.position; if (!p) return;
        // the cornice's lowest edges lie along the wall face, 8 cm under the ceiling
        for (let i = 0; i < p.count; i += 3) for (const [a, b] of [[i, i + 1], [i + 1, i + 2], [i + 2, i]]) {
          if (Math.abs(p.getY(a) - low) > 1e-4 || Math.abs(p.getY(b) - low) > 1e-4) continue;
          const L = Math.hypot(p.getX(a) - p.getX(b), p.getZ(a) - p.getZ(b));
          if (L > 0.001) lows.push({ a: [p.getX(a), p.getZ(a)], b: [p.getX(b), p.getZ(b)], L });
        }
      });
      // a short run's two ends must each meet another run's end
      const meets = (e, q) => lows.some(o => o !== e && [o.a, o.b].some(v => Math.hypot(v[0] - q[0], v[1] - q[1]) < 1e-3));
      const short = lows.filter(e => e.L < 0.095), stubs = short.filter(e => !meets(e, e.a) || !meets(e, e.b));
      return { edges: lows.length, links: short.length, stubs: stubs.map(e => +e.L.toFixed(3)) };
    });
    assert(r.edges > 10, `floor ${f}: cornice edges found: ${r.edges}`);
    assert.equal(r.stubs.length, 0, `floor ${f}: cornice stubs ${r.stubs.slice(0, 8)}`);
    links += r.links;
  }
  // the short links are there (42 across the floors: thin-wall ends and jogs)
  assert(links >= 20, `short runs linking kept runs: ${links}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}
