// Building-parts seam (3D realism plan, Task 0): the registry the six lanes build on. Parts in
// BUILDING_PARTS get a context per floor build (walking, cutaway, export), openings(fi) classifies
// the plan's wall gaps by the door rule, and FURNITURE_OVERRIDES replaces a shape's builder.
import { open, assert } from './helpers.mjs';

const settle = (page, ms = 400) => page.waitForTimeout(ms);
/* Wait until the 3D loop has rebuilt what was marked dirty. */
const rebuilt = page => page.waitForFunction(() => !planner.v3.dirtyBuild && !planner.v3.dirtyFurn, null, { timeout: 6000 });

// 1. A registered part is called once per shown floor with the right context: not walking and
//    cutaway in the overview; walking with full-height walls; export from exportScene.
export async function partsReceiveContext() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  await page.evaluate(() => {
    window.__calls = [];
    planner.v3.parts.push({ name: 'test-probe', build(ctx) {
      window.__calls.push({ fi: ctx.fi, walking: ctx.walking, cutaway: ctx.cutaway, export: ctx.export, light: ctx.light, wallH: ctx.wallH,
        hasF: ctx.F === planner.plan[ctx.fi], wallMats: Array.isArray(ctx.wallMats) && ctx.wallMats.length === 2, fns: typeof ctx.mat === 'function' && typeof ctx.toWorldXZ === 'function' });
      return [];
    } });
    planner.v3.dirtyBuild = true; planner.v3.needRender = true;
  });
  await rebuilt(page);
  let calls = await page.evaluate(() => window.__calls);
  const floor = await page.evaluate(() => planner.state.view.floor);
  assert.equal(calls.length, 1, 'one call for the one shown floor');
  const c = calls[0];
  assert.equal(c.fi, floor, 'called for the shown floor');
  assert.equal(c.walking, false, 'not walking');
  assert.equal(c.cutaway, true, 'overview is cut away');
  assert.equal(c.export, false, 'not an export');
  assert.equal(c.wallH, 1.1, 'cut walls are 1.1 m');
  assert(c.hasF && c.wallMats && c.fns, 'context carries F, wallMats, mat and toWorldXZ: ' + JSON.stringify(c));

  // entering walk rebuilds the building (ceilings come and go with it)
  await page.evaluate(() => { window.__calls = []; });
  await page.click('#walkBtn'); await settle(page, 500);
  await rebuilt(page);
  calls = await page.evaluate(() => window.__calls);
  assert.equal(calls.length, 1, 'walking rebuilds the building once');
  assert.equal(calls[0].walking, true, 'walking');
  assert.equal(calls[0].cutaway, false, 'full-height walls while walking');
  const ceil = await page.evaluate(f => planner.plan[f].ceil / 100, floor);
  assert(Math.abs(calls[0].wallH - ceil) < 1e-9, 'walls are full height while walking');

  // leaving walk rebuilds again
  await page.evaluate(() => { window.__calls = []; });
  await page.click('#walkBtn'); await settle(page, 500);
  await rebuilt(page);
  calls = await page.evaluate(() => window.__calls);
  assert(calls.length === 1 && calls[0].walking === false && calls[0].cutaway === true, 'leaving walk rebuilds the cutaway: ' + JSON.stringify(calls));

  // the export builds every floor, never walking, always light
  const ex = await page.evaluate(() => { window.__calls = []; const g = planner.v3.exportScene(); planner.v3.disposeExport(g); return window.__calls; });
  const n = await page.evaluate(() => planner.plan.length);
  assert.equal(ex.length, n, 'export calls the part for every floor');
  assert(ex.every(x => x.export === true && x.walking === false && x.cutaway === false && x.light === true), 'export context: ' + JSON.stringify(ex));
  // also while walking, the export is not walking
  await page.click('#walkBtn'); await settle(page, 500);
  const exw = await page.evaluate(() => { window.__calls = []; const g = planner.v3.exportScene(); planner.v3.disposeExport(g); return window.__calls; });
  assert(exw.length === n && exw.every(x => x.export && !x.walking), 'export while walking is not walking');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. openings() classifies the ground floor's gaps by the door rule, in world metres.
export async function openingsClassify() {
  const { page, errors } = await open();
  const r = await page.evaluate(() => {
    const V = planner.v3, ops = V.openings(1), F = planner.plan[1];
    return { ops, gaps: F.gaps, same: V.openings(1) === ops, origin: F.origin };
  });
  const { ops, gaps } = r;
  assert.equal(ops.length, gaps.length, 'one opening per gap');
  const kinds = k => ops.filter(o => o.kind === k);
  for (const k of ['window', 'door', 'wide']) assert(kinds(k).length >= 1, `at least one ${k}`);
  assert(kinds('narrow').every(o => o.clear < 60), 'narrow: clear < 60');
  assert(kinds('door').every(o => o.clear >= 60 && o.clear <= 100), 'door: 60 ≤ clear ≤ 100');
  assert(kinds('wide').every(o => o.clear > 100), 'wide: clear > 100');
  assert.equal(kinds('window').length, gaps.filter(g => g[4] === 1).length, 'windows are the gaps with win === 1');
  assert(r.same, 'cached per floor');
  // geometry: centre in world metres, along the longer side, width/depth in metres, clear in cm
  for (const o of ops) {
    const [x, y, w, h] = gaps[o.i];
    assert(Math.abs(o.x - (r.origin[0] + x + w / 2) / 100) < 1e-9 && Math.abs(o.z - (r.origin[1] + y + h / 2) / 100) < 1e-9, 'centre in world metres');
    assert.equal(o.clear, Math.max(w, h), 'clear is the larger side in cm');
    assert.equal(o.along, w >= h ? 'x' : 'z', 'along the longer side');
    assert(Math.abs(o.width - Math.max(w, h) / 100) < 1e-9 && Math.abs(o.depth - Math.min(w, h) / 100) < 1e-9, 'width and depth in metres');
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3. A furniture override replaces the shape's builder.
export async function overrideWins() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  await page.evaluate(() => {
    planner.v3.furnitureOverrides.sofa = (g, w, d) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.5, d), new THREE.MeshBasicMaterial());
      m.name = 'override-sofa'; g.add(m);
    };
    planner.v3.dirtyFurn = true; planner.v3.needRender = true;
  });
  await rebuilt(page);
  const found = await page.evaluate(() => { let n = 0; planner.v3.furniture.traverse(o => { if (o.name === 'override-sofa') n++; }); return n; });
  assert(found >= 1, `the override's mesh is in the furniture (found ${found})`);
  // the override's material was made outside the cache: dispose it with the test
  await page.evaluate(() => { delete planner.v3.furnitureOverrides.sofa; planner.v3.furniture.traverse(o => { if (o.name === 'override-sofa') o.material.dispose(); }); planner.v3.dirtyFurn = true; });
  assert.equal(errors.join('\n'), '', 'page errors');
}
