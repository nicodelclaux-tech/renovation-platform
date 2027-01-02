// Integration of the 3D realism lanes (plan Task 7): ceilings and cornices, windows, doors, skirting,
// softer furniture and daylight together — no leaks across floor switches, walk and cutaway toggles;
// the GLB has the trim but no ceilings or lights; all parts at once while walking; a 3D snapshot taken
// while walking is the overview; glass behind the glazing bars; bunk beds built by the softer bed.
import { readFileSync } from 'node:fs';
import { open, assert } from './helpers.mjs';

const settle = (page, ms = 400) => page.waitForTimeout(ms);
const rebuilt = page => page.waitForFunction(() => !planner.v3.dirtyBuild && !planner.v3.dirtyFurn, null, { timeout: 8000 });
const click = async (page, sel) => { await page.click(sel); await settle(page, 300); await rebuilt(page); };
const open3d = async () => { const h = await open(); await h.page.click('[data-mode="3d"]'); await settle(h.page, 900); return h; };
const download = async (page, id) => {
  await page.click('#exportBtn');
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click(`[data-ex="${id}"]`)]);
  return { name: d.suggestedFilename(), buf: readFileSync(await d.path()) };
};

/* In-page: what of each part a building root holds (the merged floor meshes are in floor coordinates):
 * ceilings (faces down, level, at a floor's ceiling height), window frames ('win-frame'), door leaves
 * ('Door leaf'), skirting (the board's level top, at skirtOf() m: 12 cm by default), daylight patches ('day_patch'), spot
 * lights and lights of any kind. */
const PARTS_IN = `(root, ceilOf, skirtOf = () => 0.12) => {
  const n = { ceiling: 0, frame: 0, leaf: 0, skirting: 0, patch: 0, spot: 0, light: 0 };
  root.traverse(o => {
    if (o.isLight) { n.light++; if (o.name === 'day_spot') n.spot++; }
    if (!o.isMesh) return;
    const name = o.material.name;
    if (name === 'win-frame') n.frame++;
    if (name === 'Door leaf') n.leaf++;
    if (name === 'day_patch') n.patch++;
    const H = ceilOf(o), p = o.geometry.attributes.position, nm = o.geometry.attributes.normal;
    for (let i = 0; i + 2 < p.count; i += 3) {
      const y = p.getY(i), level = Math.abs(p.getY(i + 1) - y) < 1e-4 && Math.abs(p.getY(i + 2) - y) < 1e-4;
      if (!level) continue;
      if (H && Math.abs(y - H) < 1e-3 && nm && nm.getY(i) < -0.99) { n.ceiling++; break; }
      if (Math.abs(y - skirtOf()) < 1e-4 && nm && nm.getY(i) > 0.99) n.skirting++;
    }
  });
  return n;
}`;

// 1. Four rounds of six floor switches, walking on and off and the cutaway off and on: the renderer's
//    geometries and textures are the same after every round as after the first.
export async function memoryFlatWithNewParts() {
  const { page, errors } = await open3d();
  const floors = await page.evaluate(() => planner.plan.length);
  const round = async () => {
    for (let k = 1; k <= 6; k++) await click(page, `#floors [data-floor="${(1 + k) % floors}"]`);
    await click(page, '#walkBtn'); await click(page, '#walkBtn');
    await click(page, '#cutawayBtn'); await click(page, '#cutawayBtn');
    await settle(page, 300);
    return page.evaluate(() => ({ ...planner.v3.renderer.info.memory }));
  };
  const first = await round();
  assert(first.geometries > 0, 'geometries counted: ' + JSON.stringify(first));
  for (let r = 2; r <= 4; r++) assert.equal(JSON.stringify(await round()), JSON.stringify(first), `round ${r}: geometries and textures`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. The GLB (exported while walking, with daylight and ceilings on screen) has window frames, door
//    leaves and skirting on every floor with them, and no ceiling, daylight patch or light.
export async function glbHasTrimNotCeilings() {
  const { page, errors } = await open3d();
  await click(page, '#walkBtn');
  const scene = await page.evaluate(src => {
    const V = planner.v3, parts = eval(src), root = V.exportScene();
    root.updateMatrixWorld(true);
    const out = root.children.map((fl, fi) => {
      const F = planner.plan[fi];
      return { ...parts(fl, () => F.ceil / 100, () => (F.skirting || 12) / 100), windows: V.openings(fi).some(o => o.kind === 'window'), doors: V.openings(fi).some(o => o.kind === 'door') };
    });
    V.disposeExport(root);
    return out;
  }, PARTS_IN);
  scene.forEach((n, fi) => {
    if (n.windows) assert(n.frame > 0, `floor ${fi}: window frames exported`);
    if (n.doors) assert(n.leaf > 0, `floor ${fi}: door leaves exported`);
    assert(n.skirting > 10, `floor ${fi}: skirting exported (${n.skirting} board tops)`);
    assert.equal(n.ceiling, 0, `floor ${fi}: no ceiling exported`);
    assert.equal(n.patch + n.light, 0, `floor ${fi}: no daylight exported`);
  });
  const { buf } = await download(page, 'glb');
  assert.equal(buf.toString('latin1', 0, 4), 'glTF', 'GLB magic');
  const j = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12))), mats = (j.materials || []).map(m => m.name);
  for (const m of ['win-frame', 'Door leaf']) assert(mats.includes(m), `the GLB has the ${m} material: ${mats.join(', ')}`);
  assert(!mats.includes('day_patch'), 'no daylight patch material in the GLB');
  assert(!(j.extensionsUsed || []).includes('KHR_lights_punctual') && !(j.nodes || []).some(n => n.extensions && n.extensions.KHR_lights_punctual), 'no lights in the GLB');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3. Walking on the ground floor: the ceiling, window frames, door leaves, skirting, daylight patches
//    and their spot lights are all there at once, and the view renders without errors.
export async function allPartsTogether() {
  const { page, errors } = await open3d();
  await click(page, '#walkBtn');
  const n = await page.evaluate(src => {
    const V = planner.v3, parts = eval(src), F = planner.plan[planner.state.view.floor];
    V.building.updateMatrixWorld(true);
    V.renderer.render(V.scene, V.camera);
    return { floor: planner.state.view.floor, walk: V.walk, ...parts(V.building, () => F.ceil / 100, () => (F.skirting || 12) / 100) };
  }, PARTS_IN);
  assert(n.walk && n.floor === 1, 'walking on the ground floor');
  for (const k of ['ceiling', 'frame', 'leaf', 'patch', 'spot']) assert(n[k] > 0, `${k} present: ${JSON.stringify(n)}`);
  assert(n.skirting > 10, `skirting present: ${JSON.stringify(n)}`);
  await settle(page, 500);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 4. A 3D snapshot taken while walking renders the overview: no ceiling, daylight or walking exposure
//    in the picture; walking, its ceiling, daylight and exposure are back afterwards.
export async function snapshotWhileWalkingIsTheOverview() {
  const { page, errors } = await open3d();
  const overviewExposure = await page.evaluate(() => planner.v3.renderer.toneMappingExposure);
  await click(page, '#walkBtn');
  const state = src => page.evaluate(src => {
    const V = planner.v3, parts = eval(src), F = planner.plan[planner.state.view.floor];
    return { walk: V.walk, exposure: V.renderer.toneMappingExposure, ...parts(V.building, () => F.ceil / 100) };
  }, src);
  const before = await state(PARTS_IN);
  assert(before.ceiling > 0 && before.patch > 0 && before.spot > 0, 'walking shows ceiling and daylight: ' + JSON.stringify(before));
  // what the scene holds at the snapshot's render (the 1920 × 1080 one)
  await page.evaluate(src => {
    const V = planner.v3, r = V.renderer, parts = eval(src), render = r.render;
    window.__shot = null;
    r.render = function (scene, cam) {
      if (this.getSize(new THREE.Vector2()).x === 1920 && !window.__shot) {
        const F = planner.plan[planner.state.view.floor];
        window.__shot = { exposure: this.toneMappingExposure, ...parts(V.building, () => F.ceil / 100) };
      }
      return render.call(this, scene, cam);
    };
  }, PARTS_IN);
  const { name, buf } = await download(page, 'shot');
  assert(/-3d\.png$/.test(name) && buf.toString('latin1', 1, 4) === 'PNG', 'a PNG: ' + name);
  const shot = await page.evaluate(() => window.__shot);
  assert(shot, 'the snapshot rendered');
  assert.equal(shot.ceiling, 0, 'no ceiling in the snapshot');
  assert.equal(shot.patch + shot.spot, 0, 'no daylight in the snapshot');
  assert(Math.abs(shot.exposure - overviewExposure) < 1e-6, `overview exposure in the snapshot (${shot.exposure} vs ${overviewExposure})`);
  await settle(page, 300);
  const after = await state(PARTS_IN);
  assert(after.walk, 'still walking');
  for (const k of ['ceiling', 'patch', 'spot']) assert.equal(after[k], before[k], `${k} back after the snapshot`);
  assert(Math.abs(after.exposure - before.exposure) < 1e-6, 'walking exposure back');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 5. On every window of every floor the glass's outer face is at least 2 mm behind the glazing bars'
//    (no flicker where both would sit on a thin wall's outer face) and the glass stays inside the wall.
export async function glassBehindBars() {
  const { page, errors } = await open3d();
  await page.evaluate(() => {
    planner.v3.parts.push({ name: 'ctx-probe', build(ctx) { window.__ctx = ctx; return []; } });
    planner.v3.dirtyBuild = true; planner.v3.needRender = true;
  });
  await rebuilt(page);
  const r = await page.evaluate(() => {
    const V = planner.v3, c = window.__ctx, part = V.parts.find(p => p.name === 'windows'), bad = [];
    V.parts.splice(V.parts.findIndex(p => p.name === 'ctx-probe'), 1);
    let windows = 0, thin = 0;
    planner.plan.forEach((F, fi) => {
      const out = part.build(Object.assign({}, c, { fi, F, cutaway: false, wallH: F.ceil / 100, walking: true }));
      // every window (with its windowInfo entry) a glazed span does not replace, and the glazed spans
      const ops = V.openings(fi), info = V.windowInfo(fi), glazed = V.glazedInfo(fi);
      const win = ops.filter(o => o.kind === 'window').map((o, k) => [o, info[k]]).filter(([o]) => !V.gapReplaced(fi, o.i))
        .concat(V.glazedSpans(fi).map((o, k) => [o, glazed[k]]));
      win.forEach(([o, w]) => {
        windows++; if (o.depth < 0.1) thin++;
        const a = o.along === 'x' ? 'z' : 'x', s = w.normal[a === 'x' ? 0 : 1];
        // distance toward the outside from the wall mid-line of a mesh's outer and inner faces
        const faces = role => out.filter(m => m.userData.op === o.i && m.userData.win === role).map(m => {
          const b = new THREE.Box3().setFromObject(m), lo = (b.min[a] - o[a]) * -s, hi = (b.max[a] - o[a]) * -s;
          return { outer: Math.max(lo, hi), inner: Math.min(lo, hi) };
        });
        const glass = faces('glass'), bars = faces('bar');
        if (glass.length !== 1 || !bars.length) { bad.push(`floor ${fi} gap ${o.i}: ${glass.length} glass, ${bars.length} bars`); return; }
        const g = glass[0], barOuter = Math.max(...bars.map(b => b.outer));
        if (barOuter - g.outer < 0.002 - 1e-6) bad.push(`floor ${fi} gap ${o.i}: glass ${((barOuter - g.outer) * 1000).toFixed(1)} mm behind the bars`);
        if (g.outer > o.depth / 2 + 1e-6 || g.inner < -o.depth / 2 - 1e-6) bad.push(`floor ${fi} gap ${o.i}: glass outside the wall`);
      });
      for (const m of out) m.geometry.dispose();
    });
    return { bad, windows, thin };
  });
  assert(r.windows > 20 && r.thin > 0, `windows checked: ${r.windows}, on thin walls: ${r.thin}`);
  assert.equal(r.bad.join('\n'), '', 'glass behind the bars, inside the wall');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 6. A bunk bed's two beds are the softer bed (rounded mattress, duvet and pillows).
export async function bunkIsSofter() {
  const { page, errors } = await open3d();
  await page.evaluate(() => {
    const L = planner.layout(), f = planner.state.view.floor;
    L.items.push({ id: 'bunk-t', ref: 'bunk', f, x: 300, y: 400, w: 97, d: 200, h: 160, rot: 0, link: '', notes: '', locked: false, status: 'consider' });
    planner.renderAll(); planner.v3.dirtyFurn = true; planner.v3.needRender = true;
  });
  await rebuilt(page);
  const names = await page.evaluate(() => {
    const g = planner.v3.furniture.children.find(g => g.userData.id === 'bunk-t'), n = {};
    g.traverse(o => { if (o.isMesh && o.name) n[o.name] = (n[o.name] || 0) + 1; });
    return n;
  });
  assert.equal(names.furn_bed_mattress, 2, 'two softer mattresses: ' + JSON.stringify(names));
  assert.equal(names.furn_bed_duvet, 2, 'two duvets');
  assert.equal(errors.join('\n'), '', 'page errors');
}
