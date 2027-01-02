// Shared helpers for the Playwright regression tests (see run.mjs for the conventions).
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

export const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'stratford-road-planner.html');
export const URL = pathToFileURL(FILE).href;
export const STORE_KEY = 'stratford-planner-v2';

// require() (unlike import) honours NODE_PATH, where the preinstalled playwright lives.
const { chromium, devices } = createRequire(import.meta.url)('playwright');
export { devices };
const opened = new Set();

/**
 * Launch Chromium with a fresh context and load the built planner.
 *   viewport     {width, height}; defaults to 1440×900
 *   storage      {key: string} written to localStorage once, before the first load (not on reloads)
 *   initScript   function or source string run before every page script (on every load)
 *   colorScheme  'light' | 'dark'
 *   device       optional Playwright device descriptor (e.g. devices['iPhone 13']): its user agent,
 *                touch, mobile flag and pixel ratio are used; an explicit viewport still wins
 * Returns {browser, context, page, errors}. `errors` collects page errors and console errors
 * (messages containing "GPU stall" are ignored).
 */
export async function open({ viewport, storage, initScript, colorScheme, device } = {}) {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const h = { browser };
  opened.add(h);
  const vp = viewport || (device && device.viewport) || { width: 1440, height: 900 };
  const context = await browser.newContext({ deviceScaleFactor: 1, ...(device || {}), viewport: vp, acceptDownloads: true, ...(colorScheme ? { colorScheme } : {}) });
  if (storage) {
    await context.addInitScript(entries => {
      if (sessionStorage.getItem('__test-seeded')) return;
      sessionStorage.setItem('__test-seeded', '1');
      for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
    }, storage);
  }
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('GPU stall')) errors.push('console: ' + m.text()); });
  await page.goto(URL);
  await page.waitForFunction(() => !!window.planner, null, { timeout: 15000 });
  return Object.assign(h, { context, page, errors });
}

/** Close one handle from open(), or every browser still open when called without arguments. */
export async function close(h) {
  const list = h ? [h] : [...opened];
  for (const x of list) { opened.delete(x); await x.browser.close().catch(() => {}); }
}

/** assert(cond, msg); assert.equal(actual, expected, msg) uses strict equality. */
export function assert(cond, msg = 'assertion failed') { if (!cond) throw new Error(msg); }
assert.equal = (actual, expected, msg = 'values differ') => {
  if (actual !== expected) throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};

/** Open the "More" section of the piece card (position, floor, clear space, link, notes, lock). */
export async function openCardMore(page) {
  const b = page.locator('#inspector [data-act="more"]');
  if (await b.getAttribute('aria-expanded') !== 'true') await b.click();
}

/** Screen point of the plan point (x, y) in cm, or the nearest one to it where a click reaches the
 *  bare plan: not the inspector card or other chrome floating over it, and not a piece, note,
 *  measurement or handle. Null when there is none within 15 m. */
export const clearPlanPoint = (page, x, y) => page.evaluate(([x, y]) => {
  const r = document.getElementById('plan').getBoundingClientRect(), c = planner.cam;
  for (let d = 0; d <= 1500; d += 20) for (let a = 0; a < 16; a++) {
    const t = a / 16 * 2 * Math.PI, sx = r.left + (x + Math.cos(t) * d - c.x) * c.s, sy = r.top + (y + Math.sin(t) * d - c.y) * c.s;
    if (sx < r.left + 2 || sx > r.right - 2 || sy < r.top + 2 || sy > r.bottom - 2) continue;
    const e = document.elementFromPoint(sx, sy);
    if (e && e.closest('#plan') && !e.closest('[data-id], [data-note], [data-measure], [data-h]')) return { x: sx, y: sy };
    if (!d) break;
  }
  return null;
}, [x, y]);

/** Level rays at wall faces of floor f (real-skirting, real-scan): from a grid over its rooms (only
 *  those of kind `kind`, if given), the first face 30 cm or more ahead, square on, found by a ray at
 *  `ref` m with wall 2 cm behind it (not joinery); then rays from 30 cm in front of that face at each
 *  height in `ys` (m above the floor). One { dir: [dx, dz], d: [distance per height] } per face with
 *  every ray hitting. root 'export' probes the export scene. */
export const probeWalls = (page, { f, ys, ref = 0.5, root = 'view', kind = null }) => page.evaluate(([f, ys, ref, root, kind]) => {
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
  for (const a of planner.plan[f].areas.filter(a => a.k !== 'outdoor' && (!kind || a.k === kind))) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < a.p.length; i += 2) { x0 = Math.min(x0, a.p[i]); x1 = Math.max(x1, a.p[i]); z0 = Math.min(z0, a.p[i + 1]); z1 = Math.max(z1, a.p[i + 1]); }
    for (let x = x0 + 40; x < x1 - 40; x += 37) for (let z = z0 + 40; z < z1 - 40; z += 37) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const cast = (y, back) => {
        const from = new THREE.Vector3((o[0] + x) / 100, y0 + y, (o[1] + z) / 100), dir = new THREE.Vector3(dx, 0, dz);
        const h = new THREE.Raycaster(from.addScaledVector(dir, back), dir, 0, 20).intersectObject(target, true)[0];
        return h && { d: h.distance, n: h.face.normal.clone().transformDirection(h.object.matrixWorld).dot(dir), p: h.point };
      };
      const far = cast(ref, 0);
      if (!far || far.d < 0.4 || far.n > -0.999) continue;
      // walls only, not joinery: 2 cm behind the face is inside a wall polygon
      const px = far.p.x * 100 - o[0] + dx * 2, pz = far.p.z * 100 - o[1] + dz * 2;
      if (!planner.plan[f].walls.some(g => g.filter(ring => inPoly(px, pz, ring)).length % 2)) continue;
      const d = ys.map(y => cast(y, far.d - 0.3));
      if (d.every(Boolean)) found.push({ dir: [dx, dz], d: d.map(h => h.d) });
    }
  }
  if (ex) V.disposeExport(ex);
  return found;
}, [f, ys, ref, root, kind]);

/** What the skirting part builds for every floor with ctx `flags` (walking, export…): each mesh's
 *  name, whether it is in the trim material, and its triangles in plan cm (y up, cm). */
export const partMeshes = (page, flags = {}) => page.evaluate(flags => planner.plan.map((F, fi) => {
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

/** A hash of floor fi's meshes: in the export scene (mode 'export') or the 3D view's building as it is
 *  now ('view'). It folds in each mesh's name, material names, vertex and index counts and its vertices'
 *  world positions to the millimetre. */
export const meshHash = (page, mode, fi) => page.evaluate(([mode, fi]) => {
  const V = planner.v3, ex = mode === 'export' && V.exportScene(), root = ex ? ex.children[fi] : V.building, v = new THREE.Vector3();
  let h = 0; const mix = n => { h = (h * 31 + n) % 1e9; };
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (const c of o.name + ':' + [].concat(o.material).map(m => m.name).join('|')) mix(c.charCodeAt(0));
    mix(p.count); mix(o.geometry.index ? o.geometry.index.count : 0);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); mix(Math.round(v.x * 1e3) * 7 + Math.round(v.y * 1e3) * 13 + Math.round(v.z * 1e3) * 17); }
  });
  if (ex) V.disposeExport(ex);
  return h;
}, [mode, fi]);

/** meshHash of each floor in `floors` for the export, the 3D overview and walking:
 *  { export: [..], overview: [..], walk: [..] } in the order of `floors`. Leaves the page walking. */
export async function floorHashes(page, floors) {
  const out = { export: [], overview: [], walk: [] };
  for (const f of floors) out.export.push(await meshHash(page, 'export', f));
  await page.click('[data-mode="3d"]'); await page.waitForTimeout(900);
  for (const mode of ['overview', 'walk']) {
    if (mode === 'walk') { await page.click('#walkBtn'); await page.waitForTimeout(500); }
    for (const f of floors) {
      await page.evaluate(f => { planner.state.view.floor = f; planner.v3.dirtyBuild = true; planner.v3.needRender = true; }, f);
      await page.waitForFunction(() => !planner.v3.dirtyBuild, null, { timeout: 6000 });
      out[mode].push(await meshHash(page, 'view', f));
    }
  }
  return out;
}
