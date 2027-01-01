// Softer furniture (3D realism plan, Task 5): sofas, chairs, beds, tables and benches are built from
// rounded boxes with cushions and thinner legs (parts/furniture.js, FURNITURE_OVERRIDES), keeping
// their footprint, selection box, contact shadow and GLB export.
import { readFileSync } from 'node:fs';
import { open, assert } from './helpers.mjs';

const settle = (page, ms = 400) => page.waitForTimeout(ms);
const frames = (page, n = 2) => page.evaluate(n => new Promise(r => { const f = k => k ? requestAnimationFrame(() => f(k - 1)) : r(); f(n); }), n);
const rebuilt = page => page.waitForFunction(() => !planner.v3.dirtyBuild && !planner.v3.dirtyFurn, null, { timeout: 6000 });

/* One catalogue piece per overridden shape (and the variants with their own build paths):
 * [ref, shape, w, d, h (cm), has legs]. */
const PIECES = [
  ['sofa3', 'sofa', 215, 95, 80, true],
  ['sofa4', 'sofa', 260, 100, 80, true],
  ['armchair', 'armchair', 85, 85, 85, true],
  ['wingchair', 'armchair', 80, 88, 105, true],
  ['corner', 'sectional', 280, 210, 80, true],
  ['chaise', 'chaise', 245, 160, 80, true],
  ['bedKing', 'bed', 160, 215, 110, true],
  ['toddler', 'bed', 77, 146, 70, true],
  ['dine6', 'table', 180, 90, 75, true],
  ['coffee', 'table', 120, 60, 42, true],
  ['dchair', 'chair', 46, 52, 85, true],
  ['my:dchair', 'chair', 55, 55, 80, true],
  ['dbench', 'bench', 140, 38, 45, true],
  ['bedbench', 'bench', 120, 40, 45, true],
  ['my:zbench', 'bench', 100, 36, 45, true],
];
const SHAPES = ['sofa', 'armchair', 'sectional', 'chaise', 'bed', 'table', 'chair', 'bench'];

/* Open 3D and put one of each PIECES entry on the shown floor, spread out, rotation 0. */
async function withPieces() {
  const h = await open();
  await h.page.click('[data-mode="3d"]'); await settle(h.page, 900);
  await h.page.evaluate(pieces => {
    const L = planner.layout(), f = planner.state.view.floor;
    pieces.forEach(([ref, , w, d, hh], i) => L.items.push({ id: 'furn-t' + i, ref, f, x: 200 + (i % 5) * 300, y: 300 + Math.floor(i / 5) * 300, w, d, h: hh, rot: 0, link: '', notes: '', locked: false, status: 'consider' }));
    planner.renderAll(); planner.v3.dirtyFurn = true; planner.v3.needRender = true;
  }, PIECES);
  await rebuilt(h.page);
  return h;
}

// 1. Every overridden shape is registered, and each placed piece fills its w × d × h to within 1 cm.
export async function sameFootprint() {
  const { page, errors } = await withPieces();
  const keys = await page.evaluate(() => Object.keys(planner.v3.furnitureOverrides));
  for (const s of SHAPES) assert(keys.includes(s), `override registered for ${s}: ${keys.join()}`);
  const r = await page.evaluate(n => {
    const V = planner.v3, out = [];
    for (let i = 0; i < n; i++) {
      const g = V.furniture.children.find(g => g.userData.id === 'furn-t' + i), b = new THREE.Box3();
      g.updateWorldMatrix(true, true);
      g.traverse(o => { if (o.isMesh && !o.userData.contact) b.union(new THREE.Box3().setFromObject(o)); });
      const s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
      out.push({ size: [s.x, s.z, s.y], off: [c.x - g.position.x, b.min.y - g.position.y, c.z - g.position.z] });
    }
    return out;
  }, PIECES.length);
  const bad = [];
  PIECES.forEach(([ref, , w, d, h], i) => {
    const { size, off } = r[i], want = [w / 100, d / 100, h / 100];
    if (size.some((v, k) => Math.abs(v - want[k]) > 0.01)) bad.push(`${ref} size ${size.map(v => v.toFixed(3))} ≠ ${want}`);
    if (Math.abs(off[0]) > 0.01 || Math.abs(off[2]) > 0.01 || Math.abs(off[1]) > 0.01) bad.push(`${ref} not centred on its footprint / floor: ${off.map(v => v.toFixed(3))}`);
  });
  assert.equal(bad.join('\n'), '', 'pieces fill their footprint');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. Each overridden shape has rounded parts (a vertex off every face of its bounding box, more
//    triangles than a box), legs under 6 cm thick, and stays under 3k triangles.
export async function softerForms() {
  const { page, errors } = await withPieces();
  const r = await page.evaluate(n => {
    const V = planner.v3, out = [];
    for (let i = 0; i < n; i++) {
      const g = V.furniture.children.find(g => g.userData.id === 'furn-t' + i);
      let tris = 0, rounded = 0, legs = 0, thick = 0;
      g.traverse(o => {
        if (!o.isMesh || o.userData.contact) return;
        const geo = o.geometry, p = geo.attributes.position, t = (geo.index ? geo.index.count : p.count) / 3;
        tris += t;
        if (!geo.boundingBox) geo.computeBoundingBox();
        const bb = geo.boundingBox, e = 1e-5;
        let off = false;
        for (let k = 0; k < p.count && !off; k++) {
          const v = [p.getX(k), p.getY(k), p.getZ(k)], lo = bb.min.toArray(), hi = bb.max.toArray();
          off = v.every((x, a) => x > lo[a] + e && x < hi[a] - e);
        }
        if (off && t > 12) rounded++;
        if (o.name === 'furn_leg') {
          legs++;
          const s = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
          thick = Math.max(thick, s.x, s.z);
        }
      });
      out.push({ tris, rounded, legs, thick });
    }
    return out;
  }, PIECES.length);
  const bad = [];
  PIECES.forEach(([ref, , , , , hasLegs], i) => {
    const x = r[i];
    if (x.rounded < 1) bad.push(`${ref}: no rounded mesh`);
    if (x.tris > 3000) bad.push(`${ref}: ${x.tris} triangles`);
    if (hasLegs && (x.legs < 1 || x.thick >= 0.06)) bad.push(`${ref}: legs ${x.legs}, thickest ${x.thick.toFixed(3)} m`);
  });
  assert.equal(bad.join('\n'), '', 'softer forms: ' + JSON.stringify(r));
  assert.equal(errors.join('\n'), '', 'page errors');
}

/* Screen point over a sofa-family piece (a ray there hits that piece first), or null. */
const sofaOnScreen = page => page.evaluate(() => {
  const V = planner.v3, el = V.renderer.domElement, r = el.getBoundingClientRect(), ray = new THREE.Raycaster();
  V.camera.updateMatrixWorld();
  for (const g of V.furniture.children) {
    const it = planner.layout().items.find(i => i.id === g.userData.id); if (it.locked) continue;
    let sofa = false; g.traverse(o => { if (/^furn_sofa_/.test(o.name)) sofa = true; }); if (!sofa) continue;
    const p = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3()).project(V.camera);
    ray.setFromCamera(new THREE.Vector2(p.x, p.y), V.camera);
    const h = ray.intersectObjects(V.furniture.children, true).find(h => !h.object.userData.contact);
    let o = h && h.object; while (o && !o.userData.id) o = o.parent;
    if (o === g) return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height, id: it.id };
  }
  return null;
});

// 3. A sofa can still be selected and dragged in 3D: the selection box fits it and its contact shadow
//    moves with it.
export async function stillSelectableDraggable() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  const at = await sofaOnScreen(page);
  assert(at, 'a sofa to drag in 3D');
  const where = id => page.evaluate(id => {
    const V = planner.v3, g = V.furniture.children.find(g => g.userData.id === id);
    g.updateWorldMatrix(true, true);
    const blob = g.children.find(c => c.userData.contact), bp = new THREE.Vector3().setFromMatrixPosition(blob.matrixWorld);
    const want = new THREE.Box3(); g.traverse(o => { if (o.isMesh && !o.userData.contact) want.union(new THREE.Box3().setFromObject(o)); });
    const have = V.selBox && V.selBox.box;
    return { sel: planner.state.sel.has(id), g: [g.position.x, g.position.z], blob: [bp.x, bp.z], fit: have ? Math.max(have.min.distanceTo(want.min), have.max.distanceTo(want.max)) : 1 };
  }, id);
  await page.mouse.move(at.x, at.y); await page.mouse.down(); await frames(page);
  await page.mouse.move(at.x + 4, at.y + 2); await frames(page);
  const a = await where(at.id);
  await page.mouse.move(at.x + 60, at.y + 20, { steps: 8 }); await frames(page);
  const b = await where(at.id);
  await page.mouse.up(); await frames(page);
  assert(a.sel && b.sel, 'the sofa is selected');
  assert(Math.hypot(b.g[0] - a.g[0], b.g[1] - a.g[1]) > 0.05, 'the sofa moved');
  assert(Math.hypot(b.blob[0] - b.g[0], b.blob[1] - b.g[1]) < 1e-6, 'the contact shadow follows the sofa');
  assert(b.fit < 1e-4, 'the selection box fits the sofa: off by ' + b.fit);
  assert.equal(errors.join('\n'), '', 'page errors');
}

const download = async (page, id) => {
  await page.click('#exportBtn');
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click(`[data-ex="${id}"]`)]);
  return { name: d.suggestedFilename(), buf: readFileSync(await d.path()) };
};
function glbJson(buf) {
  assert.equal(buf.toString('latin1', 0, 4), 'glTF', 'GLB magic');
  return JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)));
}

// 4. The GLB carries the softer pieces: sofa, bed, table, chair and bench parts, and thin legs.
export async function glbHasFurniture() {
  const { page, errors } = await withPieces();
  const { buf } = await download(page, 'glb');
  const j = glbJson(buf), names = j.nodes.filter(n => n.mesh !== undefined).map(n => n.name || '');
  for (const p of ['furn_sofa_', 'furn_bed_', 'furn_table_', 'furn_chair_', 'furn_bench_', 'furn_leg'])
    assert(names.some(n => n.startsWith(p)), `GLB has ${p}* meshes`);
  assert.equal(errors.join('\n'), '', 'page errors');
}
