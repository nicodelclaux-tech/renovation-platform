// Undo/redo and inspector correctness: edits land on the right piece, first clicks register,
// note edits and wall colours are undoable, nudges survive a quick undo, selection is pruned,
// cancelled gestures roll back, and 3D clicks on another floor switch floors properly.
import { open, assert, STORE_KEY } from './helpers.mjs';

const item = (id, extra = {}) => ({ id, ref: 'armchair', f: 1, x: 600, y: 600, w: 80, d: 85, h: 80, rot: 0, color: '#8a8f86', status: 'consider', price: '', link: '', notes: '', locked: false, ...extra });
const seeded = () => ({
  [STORE_KEY]: JSON.stringify({
    version: 2, name: 'Undo test', custom: [], active: 'L1',
    layouts: [{ id: 'L1', name: 'Test layout', items: [item('iA', { x: 500, y: 500 }), item('iB', { x: 800, y: 500 })], notes: [], measures: [] }],
    settings: { walls: {}, floorFinish: 'oak' },
  }),
});
const openSeeded = async () => { const h = await open({ storage: seeded() }); await h.page.keyboard.press('2'); await h.page.waitForTimeout(150); return h; };

/* Screen point of a plan coordinate (cm) on the current floor. */
const toScreen = (page, x, y) => page.evaluate(([x, y]) => {
  const r = document.getElementById('plan').getBoundingClientRect(), c = planner.cam;
  return { x: r.left + (x - c.x) * c.s, y: r.top + (y - c.y) * c.s };
}, [x, y]);
const itemPoint = (page, id) => page.evaluate(id => {
  const it = planner.layout().items.find(i => i.id === id), r = document.getElementById('plan').getBoundingClientRect(), c = planner.cam;
  return { x: r.left + (it.x - c.x) * c.s, y: r.top + (it.y - c.y) * c.s };
}, id);
const clickItem = async (page, id) => { const p = await itemPoint(page, id); await page.mouse.click(p.x, p.y); };
const projectPoint = (page, id) => page.evaluate(id => {
  const V3 = planner.v3, r = V3.renderer.domElement.getBoundingClientRect();
  const g = V3.furniture.children.find(g => g.userData.id === id);
  const c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3()).project(V3.camera);
  return { x: r.left + (c.x + 1) / 2 * r.width, y: r.top + (1 - c.y) / 2 * r.height };
}, id);
const getItem = (page, id) => page.evaluate(id => JSON.parse(JSON.stringify(planner.layout().items.find(i => i.id === id) || null)), id);
const undoTitle = page => page.getAttribute('#undoBtn', 'title');

// 1. A field edit followed by a click on another piece lands on the first piece.
export async function inspectorEditStaysOnItsPiece() {
  const { page, errors } = await openSeeded();
  await clickItem(page, 'iA');
  assert.equal(await page.evaluate(() => [...planner.state.sel].join()), 'iA', 'A selected');
  assert.equal(await page.getAttribute('#inspector', 'data-target'), 'iA', 'inspector bound to A');
  await page.fill('#fPrice', '450');
  await clickItem(page, 'iB');
  assert.equal(String((await getItem(page, 'iA')).price), '450', 'price went to A');
  assert.equal(String((await getItem(page, 'iB')).price), '', 'B untouched');
  assert.equal(await page.evaluate(() => [...planner.state.sel].join()), 'iB', 'B now selected');

  // a rename typed into the panel, then a click on empty canvas
  await clickItem(page, 'iA');
  await page.fill('#fName', 'Reading chair');
  const empty = await toScreen(page, 650, 800);
  await page.mouse.click(empty.x, empty.y);
  assert.equal((await getItem(page, 'iA')).name, 'Reading chair', 'rename went to A');
  assert.equal((await getItem(page, 'iB')).name, undefined, 'B not renamed');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. The first click on an inspector button after editing a field registers.
export async function firstClickAfterFieldEditRegisters() {
  const { page, errors } = await openSeeded();
  await clickItem(page, 'iA');
  const btn = await page.$('#inspector [data-status="buy"]');
  await page.fill('#fPrice', '300');
  await page.click('#inspector [data-status="buy"]');
  const a = await getItem(page, 'iA');
  assert.equal(String(a.price), '300', 'price set');
  assert.equal(a.status, 'buy', 'status set by the first click');
  assert(await btn.evaluate(b => b.isConnected), 'status button kept, not rebuilt');
  assert.equal(await page.getAttribute('#inspector [data-status="buy"]', 'aria-pressed'), 'true', 'button state toggled');

  await page.fill('#fNotes', 'Check delivery');
  await page.click('#inspector [data-act="lock"]');
  assert.equal((await getItem(page, 'iA')).locked, true, 'lock by the first click');
  assert.equal(await page.textContent('#inspector [data-act="lock"]'), 'Unlock', 'lock label updated');

  // note text, then a kind button
  await page.keyboard.press('Escape'); await page.keyboard.press('n');
  const p = await toScreen(page, 650, 800);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.type('Radiator');
  await page.click('#inspector [data-kind="compromise"]');
  const n = await page.evaluate(() => planner.layout().notes.slice(-1)[0]);
  assert.equal(n.text, 'Radiator', 'note text kept');
  assert.equal(n.kind, 'compromise', 'kind set by the first click');

  // values still refresh in place after an undo
  await page.click('#undoBtn'); // kind
  await page.click('#undoBtn'); // note text
  await page.click('#undoBtn'); // add note
  await clickItem(page, 'iA');
  await page.click('#undoBtn'); // lock
  await page.click('#undoBtn'); // notes
  assert.equal(await page.inputValue('#fNotes'), '', 'notes field refreshed after undo');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3. Typing a note's text is one "Edit note" undo step.
export async function noteTextIsOneUndoStep() {
  const { page, errors } = await openSeeded();
  const n0 = await page.evaluate(() => planner.layout().notes.length);
  await page.keyboard.press('n');
  const p = await toScreen(page, 650, 800);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.type('Check radiator');
  await page.locator('#noteText').blur();
  assert.equal(await undoTitle(page), 'Undo edit note (Ctrl/⌘ Z)', 'one edit-note step on top');
  await page.keyboard.press('Control+z');
  const notes = await page.evaluate(() => planner.layout().notes.map(n => n.text));
  assert.equal(notes.length, n0 + 1, 'note still there after one undo');
  assert.equal(notes[notes.length - 1], '', 'text undone');
  assert.equal(await undoTitle(page), 'Undo add note (Ctrl/⌘ Z)', 'next step is add note');
  await page.keyboard.press('Control+Shift+z');
  assert.equal(await page.evaluate(() => planner.layout().notes.slice(-1)[0].text), 'Check radiator', 'redo restores text');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 4. A nudge followed by Ctrl+Z inside 400 ms undoes only the nudge; redo stays available.
export async function quickUndoAfterNudgeUndoesOnlyTheNudge() {
  const { page, errors } = await openSeeded();
  await clickItem(page, 'iA');
  await page.keyboard.press('r');
  const before = await getItem(page, 'iA');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+z');
  const after = await getItem(page, 'iA');
  assert.equal(after.x, before.x, 'nudge undone');
  assert.equal(after.rot, before.rot, 'rotation kept');
  assert.equal(await page.isDisabled('#redoBtn'), false, 'redo available');
  await page.waitForTimeout(600);
  assert.equal(await page.isDisabled('#redoBtn'), false, 'redo still available after the nudge timer');
  assert.equal(await undoTitle(page), 'Undo rotate (Ctrl/⌘ Z)', 'no fake nudge entry');
  await page.keyboard.press('Control+Shift+z');
  assert.equal((await getItem(page, 'iA')).x, before.x + 2, 'redo re-applies the nudge');

  // a nudge followed at once by another edit is its own step
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('r');
  assert.equal(await undoTitle(page), 'Undo rotate (Ctrl/⌘ Z)', 'rotate on top');
  await page.keyboard.press('Control+z');
  const y = (await getItem(page, 'iA')).y;
  assert.equal(y, before.y + 1, 'undoing the rotate keeps the nudge');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 5. Undo prunes a stale comparison and selections on other floors.
export async function undoPrunesCompareAndOffFloorSelection() {
  const { page, errors } = await openSeeded();
  await page.click('#layoutBtn'); await page.click('[data-lact="dup"]');
  assert.equal(await page.evaluate(() => planner.state.view.compare), 'L1', 'comparing with the original');
  await page.click('#undoBtn');
  assert.equal(await page.evaluate(() => planner.state.project.active), 'L1', 'back on L1');
  assert.equal(await page.evaluate(() => planner.state.view.compare), null, 'comparison cleared');

  await clickItem(page, 'iA');
  await page.selectOption('#fFloor', '2');
  assert.equal(await page.evaluate(() => planner.state.view.floor), 2, 'followed the piece');
  assert.equal(await page.evaluate(() => [...planner.state.sel].join()), 'iA', 'piece selected on its new floor');
  await page.click('#undoBtn');
  assert.equal((await getItem(page, 'iA')).f, 1, 'piece back on ground');
  assert.equal(await page.evaluate(() => planner.state.sel.size), 0, 'off-floor selection dropped');
  assert.equal(await page.getAttribute('#inspector', 'data-panel'), 'floor', 'floor panel shown');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 6. A second pointer cancels a rotate (restored, no undo entry); a tiny note drag snaps back.
export async function cancelledGesturesRollBack() {
  const { page, context, errors } = await openSeeded();
  await clickItem(page, 'iA');
  const a0 = await getItem(page, 'iA');
  const before = await undoTitle(page);
  const h = await page.evaluate(() => { const r = document.querySelector('#lyUI [data-h="rot"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const cdp = await context.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
  await touch('touchStart', [[h.x, h.y]]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [[h.x + i * 20, h.y + i * 15]]);
  assert((await getItem(page, 'iA')).rot !== a0.rot, 'rotate in progress');
  await touch('touchStart', [[h.x + 120, h.y + 90], [h.x - 100, h.y + 200]]);
  await touch('touchMove', [[h.x + 125, h.y + 90], [h.x - 110, h.y + 210]]);
  await touch('touchEnd', []);
  await page.waitForTimeout(100);
  assert.equal((await getItem(page, 'iA')).rot, a0.rot, 'rotation restored');
  assert.equal(await undoTitle(page), before, 'no undo entry');

  // a resize cancelled the same way
  await clickItem(page, 'iA');
  const r = await page.evaluate(() => { const r = document.querySelector('#lyUI [data-h="r"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await touch('touchStart', [[r.x, r.y]]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [[r.x + i * 12, r.y]]);
  assert((await getItem(page, 'iA')).w !== a0.w, 'resize in progress');
  await touch('touchStart', [[r.x + 60, r.y], [r.x - 150, r.y + 150]]);
  await touch('touchEnd', []);
  await page.waitForTimeout(100);
  const a1 = await getItem(page, 'iA');
  assert.equal(JSON.stringify([a1.w, a1.x, a1.y, a1.measured]), JSON.stringify([a0.w, a0.x, a0.y, a0.measured]), 'size restored');
  assert.equal(await undoTitle(page), before, 'still no undo entry');

  // a note nudged by less than 3 px stays put
  await page.keyboard.press('n');
  const p = await toScreen(page, 650, 800);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Escape');
  const n0 = await page.evaluate(() => ({ ...planner.layout().notes.slice(-1)[0] }));
  const pin = await page.evaluate(id => { const r = document.querySelector(`[data-note="${id}"] path`).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 3 }; }, n0.id);
  await page.mouse.move(pin.x, pin.y); await page.mouse.down();
  await page.mouse.move(pin.x + 2, pin.y + 2, { steps: 2 });
  const mid = await page.evaluate(() => ({ ...planner.layout().notes.slice(-1)[0] }));
  assert(mid.x !== n0.x && mid.y !== n0.y, 'the 2.8 px drag did shift the note while held');
  await page.mouse.up();
  const n1 = await page.evaluate(() => ({ ...planner.layout().notes.slice(-1)[0] }));
  assert.equal(JSON.stringify([n1.x, n1.y]), JSON.stringify([n0.x, n0.y]), 'note position unchanged');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 7. A wall colour change is undoable and the 3D walls repaint.
export async function wallColourIsUndoable() {
  const { page, errors } = await openSeeded();
  await page.click('[data-mode="3d"]'); await page.waitForTimeout(800);
  const c0 = await page.evaluate(() => planner.state.project.settings.walls.g);
  await page.dispatchEvent('#wallColor', 'pointerdown');
  await page.focus('#wallColor');
  await page.evaluate(() => { const w = document.getElementById('wallColor'); w.value = '#aa2200'; w.dispatchEvent(new Event('input', { bubbles: true })); w.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => planner.state.project.settings.walls.g), '#aa2200', 'colour applied');
  assert.equal(await undoTitle(page), 'Undo wall colour (Ctrl/⌘ Z)', 'one wall colour step');
  const wallHex = () => page.evaluate(() => {
    const out = new Set();
    planner.v3.building.traverse(o => { if (Array.isArray(o.material) && o.material.length === 2) out.add('#' + o.material[1].color.getHexString()); });
    return [...out];
  });
  assert((await wallHex()).includes('#aa2200'), 'walls painted');
  await page.click('#undoBtn'); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => planner.state.project.settings.walls.g), c0, 'colour undone');
  assert.equal(await page.inputValue('#wallColor'), c0, 'picker shows the restored colour');
  const hex = await wallHex();
  assert(!hex.includes('#aa2200'), 'walls repainted after undo: ' + hex.join());
  await page.click('#redoBtn'); await page.waitForTimeout(300);
  assert((await wallHex()).includes('#aa2200'), 'walls repainted after redo');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 8. In house scope a 3D click on a piece on another floor switches floor and rebuilds the walls.
export async function houseScopeClickSwitchesFloor() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await page.waitForTimeout(800);
  await page.click('[data-scope="house"]'); await page.waitForTimeout(400);
  await page.keyboard.press('3'); await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => planner.v3.building.children.length), 3, 'three floors built');
  // find a lower-floor piece whose centre is not hidden behind other furniture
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
  assert(target, 'found a visible piece on a lower floor');
  await page.mouse.click(target.x, target.y);
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => planner.state.view.floor), target.f, 'view floor follows the piece');
  assert.equal(await page.evaluate(() => [...planner.state.sel].join()), target.id, 'piece selected');
  assert.equal(await page.evaluate(() => planner.v3.building.children.length), target.f + 1, 'building rebuilt for the new floor');
  const wall = await page.evaluate(() => planner.state.project.settings.walls[['lg', 'g', 'f1', 'f2', 'f3'][planner.state.view.floor]]);
  assert.equal(await page.inputValue('#wallColor'), wall, 'wall colour picker follows the floor');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 1 (3D half). A field edit followed by a click on another piece in 3D lands on the first piece.
export async function inspectorEditCommitsBefore3dClick() {
  const { page, errors } = await openSeeded();
  await page.click('[data-mode="split"]'); await page.waitForTimeout(1000);
  // put both pieces in the middle of the reception room so they are in the 3D view
  await page.evaluate(() => {
    const t = [...document.querySelectorAll('#plan text')].find(t => t.textContent === 'Reception room').getBoundingClientRect();
    const r = document.getElementById('plan').getBoundingClientRect(), c = planner.cam;
    const x = c.x + (t.left + t.width / 2 - r.left) / c.s, y = c.y + (t.top - r.top) / c.s;
    const [a, b] = planner.layout().items; a.x = Math.round(x - 120); a.y = Math.round(y); b.x = Math.round(x + 120); b.y = Math.round(y);
    planner.renderAll();
  });
  await page.waitForTimeout(500);
  await clickItem(page, 'iA');
  await page.fill('#fPrice', '450');
  const b = await projectPoint(page, 'iB');
  await page.mouse.click(b.x, b.y); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => [...planner.state.sel].join()), 'iB', 'B selected in 3D');
  assert.equal(String((await getItem(page, 'iA')).price), '450', 'price committed to A');
  assert.equal(String((await getItem(page, 'iB')).price), '', 'B untouched');

  // edit B's price, then drag B itself in 3D: the edit commits first, the drag is its own step
  await page.fill('#fPrice', '120');
  const b0 = await getItem(page, 'iB'), q = await projectPoint(page, 'iB');
  await page.mouse.move(q.x, q.y); await page.mouse.down();
  await page.mouse.move(q.x + 40, q.y + 25, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(200);
  const b1 = await getItem(page, 'iB');
  assert.equal(String(b1.price), '120', 'price committed to B');
  assert(b1.x !== b0.x || b1.y !== b0.y, 'B dragged in 3D');
  assert.equal(await undoTitle(page), 'Undo move (Ctrl/⌘ Z)', 'drag recorded as its own step');
  await page.click('#undoBtn');
  const b2 = await getItem(page, 'iB');
  assert.equal(JSON.stringify([b2.x, b2.y, String(b2.price)]), JSON.stringify([b0.x, b0.y, '120']), 'undo reverts only the drag');
  assert.equal(await undoTitle(page), 'Undo set price (Ctrl/⌘ Z)', 'then the price');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3 + 7. Pressing the wall colour picker while typing a note keeps the note's undo step.
export async function noteEditSurvivesPressOnWallColour() {
  const { page, errors } = await openSeeded();
  await page.click('[data-mode="split"]'); await page.waitForTimeout(800);
  await page.keyboard.press('n');
  const p = await toScreen(page, 650, 800);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.type('check radiator');
  const w = await page.evaluate(() => { const b = document.getElementById('wallColor').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  await page.mouse.move(w.x, w.y); await page.mouse.down(); await page.waitForTimeout(100);
  await page.keyboard.press('Escape'); await page.mouse.up(); await page.waitForTimeout(200);
  assert.equal(await undoTitle(page), 'Undo edit note (Ctrl/⌘ Z)', 'edit note step recorded');
  await page.click('#undoBtn');
  assert.equal(await page.evaluate(() => planner.layout().notes.slice(-1)[0].text), '', 'undo clears the text');
  assert.equal(await undoTitle(page), 'Undo add note (Ctrl/⌘ Z)', 'then add note');
  assert.equal(errors.join('\n'), '', 'page errors');
}
