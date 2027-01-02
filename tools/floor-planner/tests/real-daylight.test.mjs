// Daylight while walking (3D realism plan, Task 6): a soft light patch on the floor inside every
// window and up to four shadowless lights at the nearest windows, only while walking on that floor.
// The overview and the export get no added lights, and an idle walk view renders nothing.
import { open, assert } from './helpers.mjs';

const settle = (page, ms = 400) => page.waitForTimeout(ms);
const rebuilt = page => page.waitForFunction(() => !planner.v3.dirtyBuild && !planner.v3.dirtyFurn, null, { timeout: 6000 });
/* Lights in the scene that the app did not start with (the sun is the only one it makes). */
const addedLights = page => page.evaluate(() => {
  const out = []; planner.v3.scene.traverse(o => { if (o.isLight && o !== planner.v3.sun) out.push({ type: o.type, name: o.name, cast: o.castShadow }); });
  return out;
});
async function walking(page) {
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  await page.click('#walkBtn'); await settle(page, 500); await rebuilt(page);
}

// 1. In a fixed walk view up the ground floor's reception room towards its front window, the floor
//    within 1 m of a window is at least 10% brighter than the floor 3 m or more from every window,
//    and no more than 2% of the visible floor is near-white.
export async function brighterByWindows() {
  const { page, errors } = await open();
  assert.equal(await page.evaluate(() => planner.state.view.floor), 1, 'ground floor');
  await walking(page);
  const r = await page.evaluate(() => {
    const V = planner.v3, f = 1, F = planner.plan[f], o = F.origin;
    const room = F.areas.find(a => a.k === 'living').p;
    V.wp = { x: 200, y: 950 }; V.yaw = 0; V.pitch = -0.3; V.eye = 1.6; V.placeWalker();
    V.camera.updateMatrixWorld();
    V.renderer.render(V.scene, V.camera);
    const el = V.renderer.domElement, W = el.width, H = el.height;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.drawImage(el, 0, 0); const px = g.getImageData(0, 0, W, H).data;
    // windows as floor segments along their long side (plan cm)
    const wins = F.gaps.filter(w => w[4]).map(([x, y, w, h]) => w >= h ? [x, y + h / 2, x + w, y + h / 2] : [x + w / 2, y, x + w / 2, y + h]);
    const segDist = (x, y, [ax, ay, bx, by]) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - ax - t * dx, y - ay - t * dy); };
    const inPoly = (x, y, f) => { let c = false; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) if ((f[i + 1] > y) !== (f[j + 1] > y) && x < (f[j] - f[i]) * (y - f[i + 1]) / (f[j + 1] - f[i + 1]) + f[i]) c = !c; return c; };
    const ray = new THREE.Raycaster(), near = [], far = [], all = [];
    // every indoor floor area of the ground floor; near / far classes only in the reception room
    const indoor = F.areas.filter(a => a.k !== 'outdoor').map(a => a.p), pts = indoor.flat();
    const xs = pts.filter((_, i) => i % 2 === 0), ys = pts.filter((_, i) => i % 2);
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += 8) for (let x = Math.min(...xs); x <= Math.max(...xs); x += 8) {
      if (!indoor.some(a => inPoly(x, y, a))) continue;
      const d = Math.min(...wins.map(s => segDist(x, y, s)));
      const cls = !inPoly(x, y, room) ? null : d <= 100 ? near : d >= 300 ? far : null;
      const p = new THREE.Vector3((o[0] + x) / 100, 0, (o[1] + y) / 100), s = p.clone().project(V.camera);
      if (Math.abs(s.x) > 0.98 || Math.abs(s.y) > 0.98 || s.z > 1) continue;
      // only floor the camera sees (no piece, rug or wall in the way)
      const dir = p.clone().sub(V.camera.position), dist = dir.length();
      ray.set(V.camera.position, dir.normalize());
      const hit = ray.intersectObjects([V.building, V.furniture], true).find(h => !h.object.userData.contact);
      if (!hit || Math.abs(hit.distance - dist) > 0.05) continue;
      const sx = Math.round((s.x + 1) / 2 * W), sy = Math.round((1 - s.y) / 2 * H), k = (sy * W + sx) * 4;
      const l = 0.2126 * px[k] + 0.7152 * px[k + 1] + 0.0722 * px[k + 2];
      all.push(l); if (cls) cls.push(l);
    }
    const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
    return { near: mean(near), far: mean(far), nNear: near.length, nFar: far.length, nAll: all.length, blown: all.filter(v => v >= 250).length / all.length };
  });
  assert(r.nNear >= 30 && r.nFar >= 30, 'enough visible floor samples: ' + JSON.stringify(r));
  assert(r.near >= r.far * 1.1, `floor by the window is ≥ 10% brighter: ${JSON.stringify(r)}`);
  // calm daylight: no visible floor is blown out to white
  assert(r.blown <= 0.02, `≤ 2% of the visible floor is near-white (luma ≥ 250): ${JSON.stringify(r)}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 1b. The patch alone (spot lights hidden) is brightest at the window and fades into the room: it adds
//     more light 20 cm from the rear glazing's wall face (the French door span that replaces gap 1)
//     than 180 cm out, along the span's middle.
export async function patchFadesIntoRoom() {
  const { page, errors } = await open();
  await walking(page);
  const r = await page.evaluate(() => {
    const V = planner.v3, F = planner.plan[1], o = F.origin;
    V.wp = { x: 220, y: 700 }; V.yaw = 0; V.pitch = -0.35; V.eye = 1.6; V.placeWalker();
    V.scene.traverse(x => { if (x.isSpotLight) x.visible = false; });
    let patch = null; V.building.traverse(x => { if (x.material && x.material.name === 'day_patch') patch = x; });
    const sp = F.glazedSpans[0], px = (sp.x0 + sp.x1) / 2, face = sp.y + sp.depth / 2;   // the span's middle and inner wall face (plan cm)
    const lumaAt = ys => {
      V.camera.updateMatrixWorld(); V.renderer.render(V.scene, V.camera);
      const el = V.renderer.domElement, c = document.createElement('canvas'); c.width = el.width; c.height = el.height;
      const g = c.getContext('2d'); g.drawImage(el, 0, 0);
      return ys.map(y => {
        const s = new THREE.Vector3((o[0] + px) / 100, 0, (o[1] + face + y) / 100).project(V.camera);
        const d = g.getImageData(Math.round((s.x + 1) / 2 * el.width), Math.round((1 - s.y) / 2 * el.height), 1, 1).data;
        return 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2];
      });
    };
    const on = lumaAt([20, 180]); patch.visible = false; const off = lumaAt([20, 180]); patch.visible = true;
    V.scene.traverse(x => { if (x.isSpotLight) x.visible = true; }); V.needRender = true;
    return { span: sp, replaced: V.gapReplaced(1, 1), added20: on[0] - off[0], added180: on[1] - off[1] };
  });
  assert(r.replaced && r.span.x0 < 173 && r.span.x1 > 125, 'the span replaces gap 1: ' + JSON.stringify(r.span));
  assert(r.added20 > 5, `the patch lights the floor by the window: ${JSON.stringify(r)}`);
  assert(r.added20 > r.added180, `the patch is brighter at 20 cm than at 180 cm: ${JSON.stringify(r)}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. The overview (before and after a walk) and the export add no lights and no light patches, and
//    leaving the walk puts the exposure back.
export async function noDaylightOutsideWalk() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  const before = await page.evaluate(() => ({ exposure: planner.v3.renderer.toneMappingExposure, sun: planner.v3.sun.color.getHex() }));
  assert.equal((await addedLights(page)).length, 0, 'overview: no added lights');
  const patches = () => page.evaluate(() => { let n = 0; planner.v3.building.traverse(o => { if (o.material && o.material.name === 'day_patch') n++; }); return n; });
  assert.equal(await patches(), 0, 'overview: no light patches');
  await page.click('#walkBtn'); await settle(page, 500); await rebuilt(page);
  assert((await addedLights(page)).length >= 1, 'walking: daylight lights are there');
  assert((await patches()) >= 1, 'walking: light patches are there');
  // the export, taken while walking, has none
  const ex = await page.evaluate(() => {
    const g = planner.v3.exportScene(); let lights = 0, patch = 0;
    g.traverse(o => { if (o.isLight) lights++; if (o.material && o.material.name === 'day_patch') patch++; });
    planner.v3.disposeExport(g); return { lights, patch };
  });
  assert(ex.lights === 0 && ex.patch === 0, 'export: no lights or patches ' + JSON.stringify(ex));
  await page.click('#walkBtn'); await settle(page, 500); await rebuilt(page);
  assert.equal((await addedLights(page)).length, 0, 'overview after walking: no added lights');
  assert.equal(await patches(), 0, 'overview after walking: no light patches');
  const after = await page.evaluate(() => ({ exposure: planner.v3.renderer.toneMappingExposure, sun: planner.v3.sun.color.getHex() }));
  assert(after.exposure === before.exposure && after.sun === before.sun, `exposure and sun are put back: ${JSON.stringify({ before, after })}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3. At most four added lights while walking, on every floor, none casting shadows.
export async function lightBudget() {
  const { page, errors } = await open();
  await walking(page);
  const n = await page.evaluate(() => planner.plan.length);
  let most = 0;
  for (let f = 0; f < n; f++) {
    await page.evaluate(f => { planner.state.view.floor = f; planner.renderAll(); planner.v3.dirtyBuild = true; planner.v3.needRender = true; }, f);
    await rebuilt(page);
    const L = await addedLights(page);
    assert(L.length <= 4, `floor ${f}: ≤ 4 added lights, got ${L.length}`);
    assert(L.every(l => !l.cast), `floor ${f}: no added light casts shadows`);
    most = Math.max(most, L.length);
  }
  assert(most >= 1, 'some floor has daylight lights');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 4. Once the walker stands still (and once walking ends), 30 frames pass without a render.
export async function idleStaysIdleWithDaylight() {
  const { page, errors } = await open();
  await walking(page);
  const idleRenders = () => page.evaluate(() => new Promise(res => {
    const r = planner.v3.renderer, orig = r.render; let n = 0, frames = 0;
    r.render = function (...a) { n++; return orig.apply(this, a); };
    const tick = () => { if (++frames >= 30) { r.render = orig; res(n); } else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }));
  // walk a little (the lights re-aim), then stand still
  await page.evaluate(() => { const V = planner.v3; V.wp = { x: V.wp.x, y: V.wp.y + 120 }; V.placeWalker(); });
  await settle(page, 600);
  assert.equal(await idleRenders(), 0, 'walking, standing still: no renders');
  await page.click('#walkBtn'); await settle(page, 800); await rebuilt(page); await settle(page, 400);
  assert.equal(await idleRenders(), 0, 'after walking: no renders');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 5. Every floor with an exterior window gets a light patch per exterior window while walking, the
//    lower ground included; internal windows (between two rooms: first floor gap 6, third floor gap 2)
//    let no daylight in. A glazed span (the Ground French door) counts as one window.
export async function patchesOnEveryFloor() {
  const { page, errors } = await open();
  await walking(page);
  const INTERNAL = { 2: [6], 4: [2] };
  const n = await page.evaluate(() => planner.plan.length);
  for (let f = 0; f < n; f++) {
    await page.evaluate(f => { planner.state.view.floor = f; planner.renderAll(); planner.v3.dirtyBuild = true; planner.v3.needRender = true; }, f);
    await rebuilt(page);
    const r = await page.evaluate(f => {
      let verts = 0; planner.v3.building.traverse(o => { if (o.material && o.material.name === 'day_patch') verts += o.geometry.attributes.position.count; });
      // windows a glazed span replaces are lit as the span, which gets a patch of its own; so does
      // each bay wall's window (F.bayWalls)
      const wins = planner.plan[f].gaps.map((g, i) => [g, i]).filter(([g, i]) => g[4] === 1 && !planner.v3.gapReplaced(f, i)).map(([, i]) => i);
      return { patches: verts / 12, wins, spans: planner.v3.glazedSpans(f).length + (planner.plan[f].bayWalls || []).length };   // a patch is 4 triangles (both windings)
    }, f);
    const exterior = r.wins.filter(i => !(INTERNAL[f] || []).includes(i)).length + r.spans;
    assert(exterior >= 1, `floor ${f} has an exterior window`);
    assert.equal(r.patches, exterior, `floor ${f}: one patch per exterior window`);
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 6. Daylight never blows a floor out to white, on any finish: on every floor, walk views facing its
//    windows (after the spot lights re-aim to the walker) have ≤ 2% near-white floor (luma ≥ 250).
//    The third-floor bathroom's near-white tiles by window [469, 11, 74, 22] are included explicitly.
export async function noClippedFloorAnyFloor() {
  const { page, errors } = await open();
  await walking(page);
  const n = await page.evaluate(() => planner.plan.length);
  const EXTRA = { 4: [[506, 102, -1.0], [506, 180, -0.6], [470, 180, -0.6]] };
  for (let f = 0; f < n; f++) {
    await page.evaluate(f => { planner.state.view.floor = f; planner.renderAll(); planner.v3.dirtyBuild = true; planner.v3.needRender = true; }, f);
    await rebuilt(page);
    const r = await page.evaluate(([f, extra]) => {
      const V = planner.v3, F = planner.plan[f], o = F.origin;
      const inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
      const inArea = (x, y) => F.areas.some(a => inPoly(x, y, a.p));
      const indoors = (x, y) => F.areas.some(a => a.k !== 'outdoor' && inPoly(x, y, a.p));
      // views: 120 cm from each window (either way across it, or along it for a gap drawn on the
      // wall's end), facing it; indoor spots first, else any floor area (a lightwell)
      const views = [];
      for (const [gx, gy, gw, gh, win] of F.gaps) {
        if (!win) continue;
        const cx = gx + gw / 2, cy = gy + gh / 2, spots = [[cx, cy + 120], [cx, cy - 120], [cx + 120, cy], [cx - 120, cy]];
        const pick = spots.filter(([x, y]) => indoors(x, y)).length ? spots.filter(([x, y]) => indoors(x, y)) : spots.filter(([x, y]) => inArea(x, y));
        for (const [x, y] of pick) views.push([x, y, -0.7, cx, cy]);
      }
      for (const [x, y, pitch] of extra) { const g = F.gaps.find(g => g[0] === 469 && g[1] === 11); views.push([x, y, pitch, g[0] + g[2] / 2, g[1] + g[3] / 2]); }
      const ray = new THREE.Raycaster(), res = [];
      for (const [x, y, pitch, wx, wy] of views) {
        V.wp = { x, y }; V.yaw = Math.atan2(-(wx - x), -(wy - y)); V.pitch = pitch; V.eye = 1.6; V.placeWalker();
        for (const h of V.lightingHooks) if (h.frame) h.frame(V);   // the lights re-aim to this spot
        V.camera.updateMatrixWorld(); V.renderer.render(V.scene, V.camera);
        const el = V.renderer.domElement, W = el.width, H = el.height, c = document.createElement('canvas'); c.width = W; c.height = H;
        const g = c.getContext('2d'); g.drawImage(el, 0, 0); const px = g.getImageData(0, 0, W, H).data;
        let m = 0, b = 0;
        for (let sy = 6; sy < H; sy += 16) for (let sx = 6; sx < W; sx += 16) {
          ray.setFromCamera({ x: sx / W * 2 - 1, y: 1 - sy / H * 2 }, V.camera);
          const hit = ray.intersectObjects([V.building, V.furniture], true).find(h => !h.object.userData.contact && h.object.material.name !== 'day_patch');
          if (!hit || Math.abs(hit.point.y) > 0.03) continue;
          const k = (sy * W + sx) * 4; m++; if (0.2126 * px[k] + 0.7152 * px[k + 1] + 0.0722 * px[k + 2] >= 250) b++;
        }
        if (m >= 50) res.push({ x, y, pitch, floor: m, blown: b / m });
      }
      return res;
    }, [f, EXTRA[f] || []]);
    assert(r.length >= 1, `floor ${f}: at least one walk view facing a window`);
    for (const v of r) assert(v.blown <= 0.02, `floor ${f}: ≤ 2% near-white floor facing a window: ${JSON.stringify(v)}`);
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 7. A floor patch stops at the first wall along its normal: on every floor, the centre line of each
//    patch, from the window's face to (1 cm short of) its far edge, crosses no wall cell once it has
//    reached the floor.
export async function patchesStopAtWalls() {
  const { page, errors } = await open();
  await walking(page);
  const bad = await page.evaluate(() => {
    const V = planner.v3, part = V.parts.find(p => p.name === 'daylight'), out = [];
    const mat = () => new THREE.MeshStandardMaterial(), wallMats = [mat(), mat()];
    let n = 0;
    planner.plan.forEach((F, fi) => {
      planner.state.view.floor = fi;
      const o = F.origin, toWorldXZ = (f, x, y) => [(o[0] + x) / 100, (o[1] + y) / 100];
      const ctx = { fi, F, cutaway: false, walking: true, export: false, light: true, wallH: F.ceil / 100, wallMats, mat, toWorldXZ };
      for (const m of part.build(ctx).filter(m => m.isMesh)) {
        n++;
        const p = m.geometry.attributes.position, at = k => [p.getX(k) * 100 - o[0], p.getZ(k) * 100 - o[1]];
        const [a0, a1, b1, b0] = [0, 1, 2, 3].map(at), a = [(a0[0] + a1[0]) / 2, (a0[1] + a1[1]) / 2], b = [(b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        let floor = false;
        for (let d = 0; d < len - 1; d += 2) {
          const c = V.cell(fi, a[0] + (b[0] - a[0]) * d / len, a[1] + (b[1] - a[1]) * d / len);
          if (c !== 4) floor = true;
          else if (floor) { out.push(`floor ${fi}: a patch from (${a.map(Math.round)}) runs through a wall ${Math.round(d)} cm out (of ${Math.round(len)})`); break; }
        }
        m.geometry.dispose();
      }
    });
    wallMats.forEach(m => m.dispose());
    return n ? out : ['no patches'];
  });
  assert.equal(bad.length, 0, `${bad.length} patches through a wall: ${bad.join('; ')}`);
  assert.equal(errors.join('\n'), '', 'page errors');
}
