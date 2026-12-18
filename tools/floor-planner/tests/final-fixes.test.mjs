// Final review fixes: input limits match the loader (I-1), exported room labels clear the note
// pins (I-2), and the minor fixes (3D re-frame mid-drag, wall colour after Open/Reset, note edit
// kept before a library drop, redo of an empty note, theme-free GLB, menus behind dialogs,
// snapshot restore when rendering fails).
import { open, assert, STORE_KEY } from './helpers.mjs';

const item = (id, extra = {}) => ({ id, ref: 'armchair', f: 1, x: 600, y: 600, w: 80, d: 85, h: 80, rot: 0, color: '#8a8f86', status: 'consider', price: '', link: '', notes: '', locked: false, ...extra });
const project = (extra = {}) => ({
  version: 2, name: 'Final test', custom: [], active: 'L1',
  layouts: [{ id: 'L1', name: 'Test layout', items: [item('iA', { x: 500, y: 500 })], notes: [], measures: [] }],
  settings: { walls: {}, floorFinish: 'oak' }, ...extra,
});
const seed = p => ({ [STORE_KEY]: JSON.stringify(p) });
const toasts = page => page.$$eval('#toasts .toast', ts => ts.map(t => t.textContent));
const noRepair = async (page, what) => { const t = await toasts(page); assert(!t.some(x => /repaired|backup/i.test(x)), `${what}: no repair toast (${t.join(' | ')})`); };
const undoTitle = page => page.getAttribute('#undoBtn', 'title');
const toScreen = (page, x, y) => page.evaluate(([x, y]) => {
  const r = document.getElementById('plan').getBoundingClientRect(), c = planner.cam;
  return { x: r.left + (x - c.x) * c.s, y: r.top + (y - c.y) * c.s };
}, [x, y]);
// "Reload": once the debounced save has written the current project, open that saved text in a fresh
// browser (a same-page reload can race Chromium's asynchronous localStorage commit).
const reload = async page => {
  const saved = await page.waitForFunction(k => { const t = localStorage.getItem(k); return t === JSON.stringify(planner.state.project) && t; }, STORE_KEY, { timeout: 5000 }).then(h => h.jsonValue());
  const h = await open({ storage: { [STORE_KEY]: saved } });
  await h.page.waitForTimeout(300);
  return h.page;
};

// I-1. A note longer than the loader's cap is cut at input time and reloads unchanged, with no repair.
export async function longNoteCappedAtInput() {
  let { page, errors } = await open({ storage: seed(project()) });
  await page.keyboard.press('2'); await page.keyboard.press('n');
  const p = await toScreen(page, 650, 800);
  await page.mouse.click(p.x, p.y);
  await page.locator('#noteText').focus();
  await page.keyboard.insertText('x'.repeat(2500));
  assert.equal(await page.evaluate(() => document.getElementById('noteText').value.length), 2000, 'textarea capped at 2000');
  await page.locator('#noteText').blur();
  const saved = await page.evaluate(() => planner.layout().notes.slice(-1)[0].text);
  assert.equal(saved.length, 2000, 'note text stored capped');
  // item notes and link carry the same limit
  assert.equal(await page.evaluate(() => { planner.state.sel = new Set(['iA']); planner.state.selNote = null; planner.renderAll(); return [document.getElementById('fNotes').maxLength, document.getElementById('fLink').maxLength, document.getElementById('fName').maxLength, document.getElementById('projName').maxLength].join(); }), '2000,2000,200,200', 'notes/link 2000, names 200');
  page = await reload(page);
  assert.equal(await page.evaluate(() => planner.layout().notes.slice(-1)[0].text), saved, 'same text after reload');
  await noRepair(page, 'reload');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// I-1. Inspector X/Y are clamped to the loader's range, so a far-off value is not "repaired" on reload.
export async function inspectorXYClamped() {
  let { page, errors } = await open({ storage: seed(project()) });
  await page.keyboard.press('2');
  await page.evaluate(() => { planner.state.sel = new Set(['iA']); planner.renderAll(); });
  await page.fill('#fX', '20000'); await page.press('#fX', 'Enter');
  await page.fill('#fY', '-9000'); await page.press('#fY', 'Enter');
  const it = await page.evaluate(() => { const i = planner.layout().items.find(i => i.id === 'iA'); return [i.x, i.y]; });
  assert.equal(it.join(), '10000,-5000', 'X/Y clamped');
  page = await reload(page);
  await noRepair(page, 'reload');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// I-1. A 200-character layout name stays within 200 when duplicated or imported, and reloads clean.
export async function longLayoutNameSuffixesFit() {
  const long = 'L'.repeat(200);
  const p = project(); p.layouts[0].name = long;
  let { page, errors } = await open({ storage: seed(p) });
  await page.click('#layoutBtn'); await page.click('[data-lact="dup"]');
  await page.setInputFiles('#fileIn', { name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(p)) });
  await page.click('[data-choice="add"]');
  const names = await page.evaluate(() => planner.state.project.layouts.map(l => l.name));
  assert.equal(names.length, 3, 'duplicate and import added layouts');
  assert(names.every(n => n.length <= 200), 'names within 200: ' + names.map(n => n.length).join());
  assert(names[1].endsWith(' (copy)') && names[2].endsWith(' (imported)'), 'suffixes kept');
  page = await reload(page);
  await noRepair(page, 'reload');
  const after = await page.evaluate(() => planner.state.project.layouts.map(l => l.name));
  assert(after.join('|') === names.join('|'), 'names unchanged after reload: ' + JSON.stringify(after.map(n => [n.length, n.slice(-12)])));
  assert.equal(errors.join('\n'), '', 'page errors');
}

/* Boxes (in the SVG's user units) of the exported room labels, item labels and pins of floor f. */
const exportBoxes = (page, f) => page.evaluate(f => {
  const host = document.createElement('div'); host.innerHTML = planner.floorSVG(f); document.body.append(host);
  const box = el => { const b = el.getBBox(); const m = el.getCTM(), s = el.ownerSVGElement.getCTM().inverse().multiply(m); const p = new DOMPoint(b.x, b.y).matrixTransform(s), q = new DOMPoint(b.x + b.width, b.y + b.height).matrixTransform(s); return [p.x, p.y, q.x, q.y]; };
  const out = { rooms: [...host.querySelectorAll('.roomlabels text')].map(t => ({ t: t.textContent, b: box(t) })), items: [...host.querySelectorAll('text.il')].map(t => ({ t: t.textContent, b: box(t) })), pins: [...host.querySelectorAll('g')].filter(g => /^M0 0C-9/.test((g.firstElementChild || {}).getAttribute?.('d') || '')).map(box) };
  host.remove();
  return out;
}, f);
const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

// I-2 (and minor 8). On the default ground floor no exported room label sits on a pin, and no
// item label sits under a room label or a pin.
export async function exportedRoomLabelsClearPins() {
  const { page, errors } = await open();
  await page.evaluate(() => document.fonts.ready);
  const { rooms, items, pins } = await exportBoxes(page, 1);
  assert(pins.length > 0, 'default ground floor has pins');
  for (const r of rooms) for (const p of pins) assert(!hit(r.b, p), `room label "${r.t}" overlaps a pin`);
  for (const i of items) {
    for (const r of rooms) assert(!hit(i.b, r.b), `item label "${i.t}" under room label "${r.t}"`);
    for (const p of pins) assert(!hit(i.b, p), `item label "${i.t}" under a pin`);
  }
  assert(rooms.some(r => r.t.startsWith('10.96 × 4.26 m')), 'reception size still drawn');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// Minor 1. Clicking a lower-floor piece in "Up to this floor" starts a drag without the camera re-framing.
export async function noReframeMidDrag() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await page.waitForTimeout(800);
  await page.click('[data-scope="house"]'); await page.waitForTimeout(400);
  await page.keyboard.press('3'); await page.waitForTimeout(600);
  const target = await page.evaluate(() => {
    const V3 = planner.v3, el = V3.renderer.domElement, r = el.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    for (const g of V3.furniture.children) {
      const it = planner.layout().items.find(i => i.id === g.userData.id);
      if (!it || it.f >= planner.state.view.floor || it.locked) continue;
      const c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3()).project(V3.camera);
      if (Math.abs(c.x) > 0.9 || Math.abs(c.y) > 0.9) continue;
      ray.setFromCamera(new THREE.Vector2(c.x, c.y), V3.camera);
      let o = (ray.intersectObjects(V3.furniture.children, true)[0] || {}).object;
      while (o && !o.userData.id) o = o.parent;
      if (o && o.userData.id === it.id) return { id: it.id, f: it.f, x: r.left + (c.x + 1) / 2 * r.width, y: r.top + (1 - c.y) / 2 * r.height };
    }
    return null;
  });
  assert(target, 'found a visible unlocked piece on a lower floor');
  const camPos = () => page.evaluate(() => planner.v3.camera.position.toArray().map(v => v.toFixed(4)).join());
  const before = await camPos();
  await page.mouse.move(target.x, target.y); await page.mouse.down();
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => planner.state.view.floor), target.f, 'floor switched');
  assert(await page.evaluate(() => !!planner.v3.drag), 'drag in progress');
  assert.equal(await camPos(), before, 'camera unchanged while dragging');
  await page.mouse.up(); await page.waitForTimeout(400);
  assert(await camPos() !== before, 'camera re-frames after the release');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// Minor 2. The wall-colour picker follows Open project (replace) and Reset.
export async function wallColourAfterOpenAndReset() {
  const { page, errors } = await open({ storage: seed(project()) });
  await page.keyboard.press('2');
  const other = project({ settings: { walls: { g: '#123456' }, floorFinish: 'oak' } });
  await page.setInputFiles('#fileIn', { name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(other)) });
  await page.click('[data-choice="replace"]');
  assert.equal(await page.inputValue('#wallColor'), '#123456', 'picker shows the opened project\'s colour');
  await page.click('#exportBtn'); await page.click('[data-ex="reset"]'); await page.click('[data-m="1"]');
  const def = await page.evaluate(() => planner.state.project.settings.walls.g);
  assert(def !== '#123456', 'reset replaced the colour');
  assert.equal(await page.inputValue('#wallColor'), def, 'picker shows the reset colour');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// Minor 3. Dropping a library piece while the note box has focus keeps the note edit as its own step.
export async function libraryDropKeepsNoteStep() {
  const { page, errors } = await open({ storage: seed(project()) });
  await page.keyboard.press('2'); await page.keyboard.press('n');
  const p = await toScreen(page, 650, 800);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.type('Check the radiator');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'noteText', 'note box focused');
  await page.evaluate(([x, y]) => {
    const dt = new DataTransfer(); dt.setData('text/x-ref', 'armchair');
    document.getElementById('plan').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
  }, [p.x + 200, p.y]);
  assert.equal(await page.evaluate(() => planner.layout().items.length), 2, 'piece added');
  await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(() => planner.layout().items.length), 1, 'undo removes the piece');
  assert.equal(await undoTitle(page), 'Undo edit note (Ctrl/⌘ Z)', 'note edit is the next step');
  assert.equal(await page.evaluate(() => planner.layout().notes.slice(-1)[0].text), 'Check the radiator', 'text kept');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// Minor 4. Redo of "Add note" brings the empty note back selected, so leaving it drops it again.
export async function redoneEmptyNoteIsCleanedUp() {
  const { page, errors } = await open({ storage: seed(project()) });
  await page.keyboard.press('2'); await page.keyboard.press('n');
  const p = await toScreen(page, 650, 800);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.type('Temporary');
  await page.locator('#noteText').blur();
  await page.keyboard.press('Escape');
  const empty = await toScreen(page, 300, 300);
  await page.mouse.click(empty.x, empty.y);
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(() => planner.layout().notes.length), 0, 'note undone');
  await page.keyboard.press('Control+Shift+z');
  const st = await page.evaluate(() => ({ n: planner.layout().notes.map(n => n.text), sel: planner.state.selNote, id: (planner.layout().notes[0] || {}).id }));
  assert.equal(st.n.join('|'), '', 'empty note restored');
  assert.equal(st.sel, st.id, 'restored empty note is selected');
  await page.mouse.click(empty.x, empty.y);
  assert.equal(await page.evaluate(() => planner.layout().notes.length), 0, 'empty note dropped once left');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// Minor 5. The GLB's wall tops use the light palette whatever the UI theme.
export async function glbWallTopsIgnoreTheme() {
  const { page, errors } = await open({ colorScheme: 'dark' });
  const cols = await page.evaluate(() => {
    const g = planner.v3.exportScene(), out = new Set();
    g.traverse(o => { for (const m of [].concat(o.material || [])) if (m.color) out.add(m.color.getHexString()); });
    planner.v3.disposeExport(g);
    return [...out];
  });
  assert(cols.includes('2b2f34'), 'light wall-top colour used: ' + cols.join());
  assert(!cols.includes('3a4048'), 'dark wall-top colour not used');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// Minor 7. A menu left open closes when Ctrl+K or ? opens a dialog.
export async function menusCloseWhenDialogOpens() {
  const { page, errors } = await open();
  await page.click('#layoutBtn');
  assert.equal(await page.evaluate(() => document.getElementById('layoutMenu').hidden), false, 'layout menu open');
  await page.keyboard.press('Control+k');
  assert.equal(await page.evaluate(() => !document.getElementById('modal').hidden), true, 'palette open');
  assert.equal(await page.evaluate(() => document.getElementById('layoutMenu').hidden), true, 'layout menu closed');
  await page.keyboard.press('Escape');
  await page.click('#layoutBtn');
  await page.keyboard.press('?');
  assert.equal(await page.evaluate(() => !document.getElementById('modal').hidden), true, 'shortcuts open');
  assert.equal(await page.evaluate(() => document.getElementById('layoutMenu').hidden), true, 'layout menu closed by ?');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.getElementById('layoutMenu').hidden), true, 'still closed after the dialog');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// Triage T7. If rendering the 3D snapshot throws, the renderer size and selection box are restored.
export async function snapshotRestoresOnRenderError() {
  const { page } = await open();
  await page.click('[data-mode="3d"]'); await page.waitForTimeout(800);
  await page.evaluate(() => { planner.state.sel = new Set([planner.floorItems()[0].id]); planner.renderAll(); });
  await page.waitForTimeout(300);
  const state = () => page.evaluate(() => { const r = planner.v3.renderer, c = r.domElement; return [c.width, c.height, r.getPixelRatio(), planner.v3.selBox ? planner.v3.selBox.visible : 'none'].join(); });
  const s0 = await state();
  await page.evaluate(() => {
    const r = planner.v3.renderer, orig = r.render;
    r.render = function (scene, cam) { if (cam !== planner.v3.camera) throw new Error('render failed'); return orig.call(this, scene, cam); };
  });
  await page.click('#exportBtn'); await page.click('[data-ex="shot"]');
  await page.waitForTimeout(600);
  assert.equal(await state(), s0, 'renderer and selection box restored');
}
