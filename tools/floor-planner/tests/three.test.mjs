// Task 7: 3D view quality — colour management, framing, exports, scope naming, dark background.
import { readFileSync } from 'node:fs';
import { open, assert } from './helpers.mjs';

const settle = (page, ms = 400) => page.waitForTimeout(ms);

/** Largest |NDC| of the 8 corners of the shown bounding box, seen from the live camera. */
const ndcExtent = page => page.evaluate(() => {
  const V = planner.v3, b = V.shownBox();
  V.camera.updateMatrixWorld();
  let x = 0, y = 0;
  for (const cx of [b.min.x, b.max.x]) for (const cy of [b.min.y, b.max.y]) for (const cz of [b.min.z, b.max.z]) {
    const p = new THREE.Vector3(cx, cy, cz).project(V.camera);
    x = Math.max(x, Math.abs(p.x)); y = Math.max(y, Math.abs(p.y));
  }
  return { x, y };
});
const assertFramed = async (page, what) => {
  const e = await ndcExtent(page);
  assert(e.x <= 1 && e.y <= 1, `${what}: shown box inside the view (NDC extent ${e.x.toFixed(2)}, ${e.y.toFixed(2)})`);
  assert(Math.max(e.x, e.y) > 0.7, `${what}: framed tightly, not tiny (NDC extent ${e.x.toFixed(2)}, ${e.y.toFixed(2)})`);
};
const reset = async page => { await page.click('#frameBtn'); await settle(page, 300); };

/** Mean RGB of a 7×7 patch of the 3D canvas around a world point. */
const pixelAt = (page, world) => page.evaluate(w => {
  const V = planner.v3, el = V.renderer.domElement;
  V.renderer.render(V.scene, V.camera);
  const p = new THREE.Vector3(w[0], w[1], w[2]).project(V.camera);
  const px = Math.round((p.x + 1) / 2 * el.width), py = Math.round((1 - p.y) / 2 * el.height);
  const c = document.createElement('canvas'); c.width = el.width; c.height = el.height;
  const g = c.getContext('2d'); g.drawImage(el, 0, 0);
  const d = g.getImageData(px - 3, py - 3, 7, 7).data, sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
  return sum.map(v => Math.round(v / 49));
}, world);

// 1. Furniture is drawn in neutral tones: a piece's base colour snaps by lightness to one of the warm
//    neutrals, and a flat-lit top face renders close to that tone (sRGB), not washed out.
export async function colourMatchesSwatch() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 800);
  const seat = await page.evaluate(() => {
    const L = planner.layout();
    L.items = [{ id: 'sofa-t', ref: 'sofa3', f: 1, x: 270, y: 1000, w: 215, d: 95, rot: 0, status: 'consider' }];
    planner.renderAll(); planner.v3.dirtyFurn = true;
    return true;
  });
  assert(seat, 'sofa placed');
  await settle(page, 300);
  // look straight down on the sofa from 4 m above its seat
  const pt = await page.evaluate(() => {
    const V = planner.v3, g = V.furniture.children.find(g => g.userData.id === 'sofa-t');
    const seatTop = g.localToWorld(new THREE.Vector3(0, 0.44, 0.06));
    V.controls.target.copy(seatTop); V.camera.position.set(seatTop.x, seatTop.y + 4, seatTop.z + 0.01);
    V.controls.update(); V.needRender = true;
    return seatTop.toArray();
  });
  await settle(page, 300);
  const rgb = await pixelAt(page, pt);
  // the material under that point: the seat cushion, in the sofa's tone lightened (BUILD.sofa)
  const tone = await page.evaluate(w => {
    const V = planner.v3, ray = new THREE.Raycaster(new THREE.Vector3(w[0], w[1] + 3, w[2]), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObjects(V.furniture.children, true)[0];
    return { hex: hit.object.material.color.getHexString(), band: V.tone3d('#8a949c') };
  }, pt);
  assert.equal(tone.band, '#9d8f80', 'the grey-blue 3-seat sofa takes the mid taupe tone');
  const w = [0, 2, 4].map(i => parseInt(tone.hex.slice(i, i + 2), 16)), diff = rgb.map((v, k) => Math.abs(v - w[k]));
  assert(Math.max(...diff) <= 25, `sofa seat top ${rgb.join(',')} within 25 of its tone ${w.join(',')}`);
  assert(Math.max(...rgb) - Math.min(...rgb) <= 30, `sofa seat is a neutral, not a hue: ${rgb.join(',')}`);
  assert.equal(await page.evaluate(() => THREE.ColorManagement.legacyMode), false, 'colour management on');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. Reset frames everything shown, whatever the pane's aspect: Split, 3D on every floor, House at full spread.
export async function resetFramesShownBox() {
  const { page, errors } = await open();
  await page.click('[data-mode="split"]'); await settle(page, 900);
  await assertFramed(page, 'Split on first show');
  await reset(page); await assertFramed(page, 'Split after Reset');
  await page.click('[data-mode="3d"]'); await settle(page, 600);
  for (const k of ['1', '2', '3', '4', '5']) {
    await page.keyboard.press(k); await settle(page, 300);
    await reset(page); await assertFramed(page, `3D floor ${k} after Reset`);
  }
  await page.click('[data-scope="house"]'); await settle(page);
  await page.evaluate(() => { const r = document.getElementById('explode'); r.value = r.max; r.dispatchEvent(new Event('input', { bubbles: true })); });
  await settle(page);
  await assertFramed(page, 'House, Spread at max, without Reset');
  await reset(page); await assertFramed(page, 'House, Spread at max, after Reset');
  await page.click('[data-mode="split"]'); await settle(page, 900);
  await reset(page); await assertFramed(page, 'House, Spread at max, Split after Reset');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. Scope, floor and resize re-frame until the user orbits; after an orbit the camera is left alone.
export async function autoFrameStopsAfterOrbit() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  await page.keyboard.press('5'); await settle(page);
  await assertFramed(page, 'floor change re-frames');
  await page.click('[data-scope="house"]'); await settle(page);
  await assertFramed(page, 'scope change re-frames');
  await page.setViewportSize({ width: 1000, height: 900 }); await settle(page, 700);
  await assertFramed(page, 'resize re-frames');
  // orbit by dragging empty background near the bottom-right corner of the canvas
  const box = await page.evaluate(() => { const r = planner.v3.renderer.domElement.getBoundingClientRect(); return { x: r.right - 120, y: r.bottom - 20 }; });
  await page.mouse.move(box.x, box.y); await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y - 5, { steps: 6 }); await page.mouse.up(); await settle(page, 1200);
  assert.equal(await page.evaluate(() => planner.v3.userOrbited), true, 'the drag orbited');
  const cam = () => page.evaluate(() => planner.v3.camera.position.toArray().map(v => v.toFixed(3)).join());
  // let orbit damping come to rest (software GL can be slow)
  for (let i = 0, last = ''; i < 40; i++) { const c = await cam(); if (c === last) break; last = c; await settle(page, 300); }
  const before = await cam();
  await page.keyboard.press('3'); await settle(page);
  const moved = async () => { const a = before.split(',').map(Number), b = (await cam()).split(',').map(Number); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); };
  assert(await moved() < 0.05, 'floor change after an orbit leaves the camera alone, moved ' + (await moved()).toFixed(3));
  await reset(page);
  assert(await moved() > 0.3, 'Reset still frames');
  await assertFramed(page, 'after Reset');
  await page.keyboard.press('5'); await settle(page);
  await assertFramed(page, 'auto-framing resumes after Reset');
  assert.equal(errors.join('\n'), '', 'page errors');
}

const download = async (page, id) => {
  await page.click('#exportBtn');
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click(`[data-ex="${id}"]`)]);
  return { name: d.suggestedFilename(), buf: readFileSync(await d.path()) };
};

// 3. The 3D snapshot is 1920×1080 and leaves the mode and renderer as they were.
export async function snapshotKeepsMode() {
  const { page, errors } = await open();
  await page.click('[data-mode="2d"]'); await settle(page, 300);
  assert.equal(await page.evaluate(() => planner.state.view.mode), '2d', 'in Plan');
  const shot = await download(page, 'shot');
  assert(/\.png$/.test(shot.name), 'png file: ' + shot.name);
  assert.equal(shot.buf.readUInt32BE(16) + '×' + shot.buf.readUInt32BE(20), '1920×1080', 'snapshot size');
  await settle(page, 300);
  assert.equal(await page.evaluate(() => planner.state.view.mode), '2d', 'still in Plan');
  assert.equal(await page.evaluate(() => document.getElementById('pane3d').hidden && !document.getElementById('stage').classList.contains('split')), true, '3D pane still hidden');
  // from 3D mode the on-screen canvas keeps its size
  await page.click('[data-mode="3d"]'); await settle(page, 800);
  const size = () => page.evaluate(() => { const c = planner.v3.renderer.domElement; return [c.width, c.height, c.clientWidth, c.clientHeight].join(); });
  const s0 = await size();
  const shot2 = await download(page, 'shot');
  assert.equal(shot2.buf.readUInt32BE(16) + '×' + shot2.buf.readUInt32BE(20), '1920×1080', 'snapshot size from 3D');
  assert.equal(await size(), s0, 'renderer size restored');
  assert.equal(await page.evaluate(() => planner.state.view.mode), '3d', 'still in 3D');
  assert.equal(errors.join('\n'), '', 'page errors');
}

/** Parse a GLB: returns its JSON chunk. */
function glbJson(buf) {
  assert.equal(buf.toString('latin1', 0, 4), 'glTF', 'GLB magic');
  const len = buf.readUInt32LE(12);
  return JSON.parse(buf.toString('utf8', 20, 20 + len));
}

// 3. The GLB holds every floor, with furniture from more than one, and leaves the scene as it was.
export async function glbHasAllFloors() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 800);
  const state = () => page.evaluate(() => { const V = planner.v3; return [planner.state.view.mode, V.scope, V.cutaway, V.building.children.length, V.furniture.children.length].join(); });
  const s0 = await state();
  const { name, buf } = await download(page, 'glb');
  assert(/\.glb$/.test(name), 'glb file: ' + name);
  const j = glbJson(buf);
  const hasMesh = i => { const n = j.nodes[i]; return n.mesh !== undefined || (n.children || []).some(hasMesh); };
  const floors = j.nodes.filter(n => / floor$/.test(n.name || ''));
  assert.equal(floors.length, 5, 'five floor nodes: ' + floors.map(n => n.name).join());
  assert(floors.every(n => (n.children || []).some(hasMesh)), 'every floor has meshes');
  const furn = floors.filter(n => (n.children || []).some(i => j.nodes[i].name === 'Furniture' && hasMesh(i)));
  assert(furn.length > 1, 'furniture from more than one floor: ' + furn.map(n => n.name).join());
  // walls full height even though Cutaway is on, floors at their real elevations
  const h = await page.evaluate(() => { const g = planner.v3.exportScene(); const b = new THREE.Box3().setFromObject(g); planner.v3.disposeExport(g); return b.max.y - b.min.y; });
  assert(h > 14.5, 'whole house stacked with full-height walls, height ' + h.toFixed(2));
  await settle(page, 300);
  assert.equal(await state(), s0, 'visible scene and mode unchanged');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 4. The House toggle says what it shows.
export async function scopeLabelIsAccurate() {
  const { page } = await open();
  assert.equal((await page.textContent('[data-scope="house"]')).trim(), 'Up to this floor', 'scope label');
}

// 5. Cache clears dispose what they drop: materials, rug textures, the selection box.
export async function resourcesAreDisposed() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 800);
  // count dispose events on everything cached now
  await page.evaluate(() => {
    window.__disposed = 0;
    const V = planner.v3, seen = new Set();
    V.scene.traverse(o => { for (const m of [].concat(o.material || [])) if (!seen.has(m)) { seen.add(m); m.addEventListener('dispose', () => window.__disposed++); } });
  });
  await page.evaluate(() => document.documentElement.dataset.theme = 'dark'); await settle(page);
  const afterTheme = await page.evaluate(() => window.__disposed);
  assert(afterTheme > 5, 'theme switch disposes cached materials: ' + afterTheme);
  // rug cache stays bounded while a rug is resized repeatedly
  const rugs = await page.evaluate(async () => {
    const L = planner.layout();
    L.items.push({ id: 'rug-t', ref: L.items.find(i => /rug/.test(i.ref))?.ref || 'rug', f: planner.state.view.floor, x: 270, y: 900, w: 200, d: 140, rot: 0, status: 'consider' });
    const it = L.items[L.items.length - 1];
    for (let i = 0; i < 12; i++) { it.w = 200 + i * 5; planner.renderAll(); planner.v3.dirtyFurn = true; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); }
    return planner.v3.rugCacheSize();
  });
  const inUse = await page.evaluate(() => { const s = new Set(); planner.v3.furniture.traverse(o => { if (o.material && o.material.userData.ready) s.add(o.material); }); return s.size; });
  assert(rugs <= inUse, `rug cache holds only rugs in use (${rugs} cached, ${inUse} rug materials shown)`);
  // selection box helper is disposed when replaced
  const sel = await page.evaluate(async () => {
    const V = planner.v3, ids = planner.floorItems().map(i => i.id);
    planner.state.sel = new Set([ids[0]]); planner.renderAll(); V.dirtyFurn = true;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const box = V.selBox; let geo = 0, mat = 0;
    box.geometry.addEventListener('dispose', () => geo++); box.material.addEventListener('dispose', () => mat++);
    planner.state.sel = new Set([ids[1]]); planner.renderAll(); V.dirtyFurn = true;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    return [geo, mat].join();
  });
  assert.equal(sel, '1,1', 'old selection box geometry and material disposed');
  // undo/redo path (afterHistory) disposes too
  await page.evaluate(() => { window.__disposed = 0; const seen = new Set(); planner.v3.scene.traverse(o => { for (const m of [].concat(o.material || [])) if (!seen.has(m)) { seen.add(m); m.addEventListener('dispose', () => window.__disposed++); } }); });
  await page.fill('#projName', 'Renamed'); await page.press('#projName', 'Enter');
  await page.evaluate(() => { window.__disposed = 0; const seen = new Set(); planner.v3.scene.traverse(o => { for (const m of [].concat(o.material || [])) if (!seen.has(m)) { seen.add(m); m.addEventListener('dispose', () => window.__disposed++); } }); });
  await page.click('#undoBtn'); await settle(page, 300);
  assert(await page.evaluate(() => window.__disposed) > 5, 'undo disposes cached materials');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 6. In dark mode the 3D background is the dark stage colour, and it follows a live theme switch.
export async function darkBackground() {
  const { page, errors } = await open({ colorScheme: 'dark' });
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  const corner = () => page.evaluate(() => {
    const V = planner.v3, el = V.renderer.domElement; V.renderer.render(V.scene, V.camera);
    const c = document.createElement('canvas'); c.width = el.width; c.height = el.height;
    const g = c.getContext('2d'); g.drawImage(el, 0, 0);
    // a few points along the edges, away from the toolbar; take the most common colour
    const pts = [[el.width - 4, el.height - 4], [el.width - 4, el.height / 2], [el.width / 2, el.height - 4], [4, el.height - 4]];
    return pts.map(([x, y]) => [...g.getImageData(x | 0, y | 0, 1, 1).data].slice(0, 3).join());
  });
  const near = (s, want) => s.split(',').every((v, k) => Math.abs(+v - want[k]) <= 3);
  const dark = await corner();
  assert(dark.filter(s => near(s, [0x1a, 0x17, 0x14])).length >= 3, 'dark background #1a1714 at the edges: ' + dark.join(' | '));
  await page.evaluate(() => document.documentElement.dataset.theme = 'light'); await settle(page);
  const light = await corner();
  assert(light.filter(s => near(s, [0xe9, 0xe6, 0xdf])).length >= 3, 'light background #e9e6df after a theme switch: ' + light.join(' | '));
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 7. Go to room walks from inside the chosen room at 1.6 m eye height, on every floor; the menu gives
//    up focus after a choice, so WASD then walks.
export async function goToRoomStandsInRoom() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 800);
  const inside = (x, y, p) => { let r = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) r = !r; return r; };
  let checked = 0;
  for (let f = 0; f < 5; f++) {
    await page.keyboard.press('Escape');
    await page.keyboard.press(String(f + 1)); await settle(page, 300);
    const rooms = await page.evaluate(() => [...document.querySelectorAll('#roomGo option')].filter(o => o.value).map(o => ({ v: o.value, name: o.textContent })));
    assert(rooms.length >= 2, `floor ${f + 1} lists its rooms: ${rooms.map(r => r.name).join()}`);
    for (const r of rooms) {
      await page.selectOption('#roomGo', r.v); await settle(page, 150);
      const s = await page.evaluate(li => {
        const V = planner.v3, f = planner.state.view.floor, c = V.camera.position, o = planner.plan[f].origin;
        return { walk: V.walk, x: c.x * 100 - o[0], y: c.z * 100 - o[1], eye: c.y - V.floorElev(f), poly: V.roomList(f).find(x => x.i === +li).poly,
          focus: document.activeElement.id, value: document.getElementById('roomGo').value };
      }, r.v);
      assert(s.walk, `${r.name}: walking`);
      assert(Math.abs(s.eye - 1.6) < 0.001, `${r.name}: eye at 1.6 m, got ${s.eye.toFixed(3)}`);
      assert(inside(s.x, s.y, s.poly), `${r.name} (floor ${f + 1}): camera at ${s.x.toFixed(0)}, ${s.y.toFixed(0)} cm is inside the room`);
      assert(s.focus !== 'roomGo' && s.value === '', `${r.name}: menu blurred and reset (focus ${s.focus}, value "${s.value}")`);
      checked++;
    }
  }
  // outside spaces come after the indoor rooms
  await page.keyboard.press('Escape'); await page.keyboard.press('2'); await settle(page, 300);
  const order = await page.evaluate(() => [...document.querySelectorAll('#roomGo option')].filter(o => o.value).map(o => (o.parentElement.tagName === 'OPTGROUP' ? 'out:' : 'in:') + o.textContent));
  assert.equal(order.join(), 'in:Reception room,in:Hall,out:Terrace,out:Off-street parking', 'ground floor menu: indoor first; the void is left out');
  // the walker gets the keys after a choice
  await page.selectOption('#roomGo', { label: 'Reception room' }); await settle(page, 200);
  const at = () => page.evaluate(() => planner.v3.camera.position.toArray());
  const a = await at();
  await page.keyboard.down('w'); await settle(page, 1000); await page.keyboard.up('w');
  const b = await at();
  // (software GL renders few frames a second, and a frame's step is capped, so the distance is small)
  assert(Math.hypot(a[0] - b[0], a[2] - b[2]) > 0.1, 'W walks after choosing a room');
  assert(checked >= 15, 'rooms checked: ' + checked);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 8. Furniture is drawn in warm neutrals, not catalogue hues: a cream piece stays light and a walnut
//    one dark, no material is yellow, and every non-rug piece has a contact shadow sized to it.
export async function furnitureTonesAreNeutral() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 800);
  const r = await page.evaluate(() => {
    const V = planner.v3, bad = [], hsl = {}, rgb = new THREE.Color();
    const cream = V.tone3d('#e6dccb'), walnut = V.tone3d('#5b4636');
    V.furniture.traverse(o => {
      if (!o.isMesh || o.userData.contact) return;
      for (const m of [].concat(o.material)) {
        if (m.map) continue; // rugs: their muted drawing
        // warm neutral: near-grey, or a low-chroma colour with a warm (red-orange to amber) hue;
        // yellow (hue ≥ 42°) and every other hue fail. Plant foliage is one fixed muted sage.
        const hex = '#' + m.color.getHexString(), c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
        const chroma = Math.max(...c) - Math.min(...c); m.color.getHSL(hsl);
        const foliage = chroma <= 30 && hsl.h > 0.2 && hsl.h < 0.3;
        if (!foliage && chroma > 12 && !(chroma <= 45 && hsl.h * 360 >= 15 && hsl.h * 360 < 42)) bad.push(hex);
      }
    });
    const pieces = V.furniture.children, it = id => planner.layout().items.find(i => i.id === id);
    const noBlob = pieces.filter(g => !V.isRug(it(g.userData.id)) && !g.children.some(c => c.userData.contact)).map(g => it(g.userData.id).ref);
    // blobs are sized to the footprint (a quarter larger, plus a 12 cm soft edge)
    const sized = pieces.filter(g => !V.isRug(it(g.userData.id))).every(g => { const b = g.children.find(c => c.userData.contact).geometry.parameters, i = it(g.userData.id); return Math.abs(b.width - (i.w / 100 * 1.25 + 0.12)) < 1e-6 && Math.abs(b.height - (i.d / 100 * 1.25 + 0.12)) < 1e-6; });
    // short hex literals in the piece builders read as their long form
    const shortHex = ['#ddd', '#888', '#555'].map(c => V.neutral3d(c) === V.neutral3d(c.replace(/\w/g, d => d + d)) ? '' : c).join('');
    return { bad: [...new Set(bad)], cream, walnut, n: pieces.length, noBlob, sized, shortHex, ddd: V.neutral3d('#ddd') };
  });
  assert(r.n > 3, 'pieces shown: ' + r.n);
  assert.equal(r.bad.join(), '', 'every furniture material is a warm neutral');
  assert.equal(r.cream, '#efe9df', 'a cream colour takes the warm off-white');
  assert.equal(r.walnut, '#5e4b3d', 'a walnut colour takes the dark walnut');
  assert.equal(r.noBlob.join(), '', 'every non-rug piece has a contact shadow');
  assert(r.sized, 'contact shadows sized to their footprints');
  assert.equal(r.shortHex, '', '3-digit hex colours map like their 6-digit form');
  assert(parseInt(r.ddd.slice(1, 3), 16) > 200, '#ddd stays light on the ramp: ' + r.ddd);
  // a furniture rebuild disposes the old blobs' geometry; a theme switch disposes the shared blob material
  const disposed = await page.evaluate(async () => {
    const V = planner.v3, blobs = []; V.furniture.traverse(o => { if (o.userData.contact) blobs.push(o); });
    let geo = 0, mat = 0;
    blobs.forEach(b => b.geometry.addEventListener('dispose', () => geo++));
    blobs[0].material.addEventListener('dispose', () => mat++);
    V.dirtyFurn = true; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const afterRebuild = geo;
    document.documentElement.dataset.theme = 'dark'; await new Promise(r => setTimeout(r, 300));
    return { blobs: blobs.length, afterRebuild, mat };
  });
  assert.equal(disposed.afterRebuild, disposed.blobs, 'old contact shadow geometry disposed on rebuild');
  assert.equal(disposed.mat, 1, 'contact shadow material disposed with the material cache');
  assert.equal(errors.join('\n'), '', 'page errors');
}
