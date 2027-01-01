// Split-first layout: plan and 3D side by side from the first visit, a draggable divider between
// them (pointer and keyboard, clamped, remembered), the inspector as a card beside the selection,
// and the Floor info drawer.
import { open, assert, STORE_KEY } from './helpers.mjs';

const VIEW = STORE_KEY + ':view';
const rect = (page, sel) => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }, sel);
const split = page => page.evaluate(() => planner.state.view.split);
const storedView = page => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}'), VIEW);
const overlap = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
/* Screen box of the selection (pieces' corners) on the plan. */
const selBox = page => page.evaluate(() => {
  const r = document.getElementById('plan').getBoundingClientRect(), c = planner.cam, xs = [], ys = [];
  for (const it of planner.selectedItems()) {
    const a = it.rot * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const lx = x * it.w / 2, ly = y * it.d / 2;
      xs.push(r.left + (it.x + lx * cs - ly * sn - c.x) * c.s); ys.push(r.top + (it.y + lx * sn + ly * cs - c.y) * c.s);
    }
  }
  return { l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) };
});
const inside = (a, b, tol = 0.5) => a.l >= b.l - tol && a.t >= b.t - tol && a.r <= b.r + tol && a.b <= b.b + tol;
/* The card is shown, inside the plan pane and clear of the selected pieces. */
async function cardBeside(page, label) {
  const card = await rect(page, '#inspector'), pane = await rect(page, '#planPane'), sel = await selBox(page);
  assert(await page.isVisible('#inspector'), `${label}: card shown`);
  assert(inside(card, pane), `${label}: card inside the plan pane ${JSON.stringify({ card, pane })}`);
  assert.equal(overlap(card, sel), 0, `${label}: card clear of the piece ${JSON.stringify({ card, sel })}`);
  return card;
}
const selectBig = page => page.evaluate(() => {
  const it = planner.floorItems().find(i => /sofa/.test(i.ref)) || planner.floorItems()[0];
  planner.state.sel = new Set([it.id]); planner.renderAll(); return it.id;
});

// Acceptance: at 1280×800 a first visit opens in Split, each pane at least 450 px wide with the library open.
export async function opensInSplitWithRoomForBothPanes() {
  for (const [width, height] of [[1280, 800], [1440, 900], [1024, 700]]) {
    const { page, errors } = await open({ viewport: { width, height } });
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => planner.state.view.mode), 'split', `${width}: opens in Split`);
    const lib = await rect(page, '#leftPanel'), plan = await rect(page, '#planPane'), p3 = await rect(page, '#pane3d');
    assert(lib.w >= 250 && lib.l >= 0 && await page.isVisible('#libList'), `${width}: library open`);
    if (width === 1280) assert(plan.w >= 450 && p3.w >= 450, `1280: both panes ≥ 450 px (${plan.w}, ${p3.w})`);
    assert(Math.abs(plan.w - p3.w) <= 1, `${width}: 50/50 (${plan.w}, ${p3.w})`);
    const canvas = await page.evaluate(() => planner.v3.renderer.domElement.clientWidth);
    assert(Math.abs(canvas - p3.w) <= 1, `${width}: 3D canvas fills its pane (${canvas}, ${p3.w})`);
    assert.equal(await page.getAttribute('#divider', 'aria-valuenow'), '50', `${width}: divider at 50`);
    assert.equal(errors.join('\n'), '', 'page errors');
  }
}

// A saved view choice wins over the Split default; narrow screens still open in Plan.
export async function savedModeWinsAndNarrowOpensInPlan() {
  let h = await open({ storage: { [VIEW]: JSON.stringify({ mode: '2d' }) }, viewport: { width: 1280, height: 800 } });
  assert.equal(await h.page.evaluate(() => planner.state.view.mode), '2d', 'saved Plan wins');
  assert.equal(await h.page.evaluate(() => document.getElementById('pane3d').hidden && document.getElementById('divider').hidden), true, '3D pane and divider hidden');
  await h.page.click('[data-mode="3d"]');
  assert.equal((await storedView(h.page)).mode, '3d', 'a mode choice is saved');
  assert.equal(h.errors.join('\n'), '', 'page errors');
  h = await open({ viewport: { width: 800, height: 900 } });
  assert.equal(await h.page.evaluate(() => planner.state.view.mode), '2d', 'narrow first visit opens in Plan');
  assert.equal(h.errors.join('\n'), '', 'page errors');
}

// Stored ratios are clamped to 25–75%; other junk is ignored.
export async function storedViewIsClamped() {
  for (const [raw, want, mode] of [[{ split: 5, mode: 'evil' }, 0.75, 'split'], [{ split: -1, mode: '3d' }, 0.25, '3d'], [{ split: '0.4' }, 0.5, 'split'], [{ split: 0.6 }, 0.6, 'split']]) {
    const { page, errors } = await open({ storage: { [VIEW]: JSON.stringify(raw) }, viewport: { width: 1280, height: 800 } });
    assert.equal(await split(page), want, `${JSON.stringify(raw)} → split`);
    assert.equal(await page.evaluate(() => planner.state.view.mode), mode, `${JSON.stringify(raw)} → mode`);
    assert.equal(errors.join('\n'), '', 'page errors');
  }
}

// Dragging the divider resizes both panes (3D renderer included), clamps at 25/75%, is remembered,
// and a double-click puts it back at 50%.
export async function dividerDragsClampsPersistsAndResets() {
  const { page, errors } = await open({ viewport: { width: 1280, height: 800 } });
  await page.waitForTimeout(300);
  const stage = await rect(page, '#stage'), d = await rect(page, '#divider');
  const y = d.t + d.h / 2;
  await page.mouse.move(d.l + 0.5, y); await page.mouse.down();
  await page.mouse.move(stage.l + stage.w * 0.35, y, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(300);
  assert(Math.abs(await split(page) - 0.35) < 0.01, `dragged to 35% (${await split(page)})`);
  const plan = await rect(page, '#planPane'), p3 = await rect(page, '#pane3d');
  assert(Math.abs(plan.w - (stage.w - 1) * 0.35) < 3, `plan pane follows (${plan.w})`);
  const canvas = await page.evaluate(() => planner.v3.renderer.domElement.clientWidth);
  assert(Math.abs(canvas - p3.w) <= 1, `3D renderer resized (${canvas}, ${p3.w})`);
  assert.equal(await page.evaluate(() => { const r = document.getElementById('plan').getBoundingClientRect(); return Math.round(r.width); }), Math.round(plan.w), 'plan drawing resized');
  assert(Math.abs((await storedView(page)).split - 0.35) < 0.01, 'ratio saved');
  // past the ends
  const d2 = await rect(page, '#divider');
  await page.mouse.move(d2.l + 0.5, y); await page.mouse.down();
  await page.mouse.move(stage.l + 5, y, { steps: 5 }); await page.mouse.up();
  assert.equal(await split(page), 0.25, 'clamped at 25%');
  const d3 = await rect(page, '#divider');
  await page.mouse.move(d3.l + 0.5, y); await page.mouse.down();
  await page.mouse.move(stage.r - 5, y, { steps: 5 }); await page.mouse.up();
  assert.equal(await split(page), 0.75, 'clamped at 75%');
  await page.reload(); await page.waitForFunction(() => !!window.planner);
  assert.equal(await split(page), 0.75, 'remembered after a reload');
  assert(Math.abs((await rect(page, '#planPane')).w - (stage.w - 1) * 0.75) < 3, 'and applied');
  const d4 = await rect(page, '#divider');
  await page.mouse.dblclick(d4.l + 0.5, y);
  assert.equal(await split(page), 0.5, 'double-click resets to 50%');
  assert.equal((await storedView(page)).split, 0.5, 'reset saved');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// The divider is a focusable separator: arrows (Shift for 10%), Home and End; the arrows do not
// nudge the selected piece and aria-valuenow follows.
export async function dividerKeyboard() {
  const { page, errors } = await open({ viewport: { width: 1280, height: 800 } });
  const id = await selectBig(page);
  const x0 = await page.evaluate(id => planner.layout().items.find(i => i.id === id).x, id);
  assert.equal(await page.getAttribute('#divider', 'role'), 'separator', 'role');
  assert.equal(await page.getAttribute('#divider', 'aria-orientation'), 'vertical', 'orientation');
  await page.focus('#divider');
  const now = () => page.getAttribute('#divider', 'aria-valuenow');
  await page.keyboard.press('ArrowLeft'); assert.equal(await split(page), 0.48, 'ArrowLeft −2%'); assert.equal(await now(), '48', 'valuenow 48');
  await page.keyboard.press('Shift+ArrowRight'); assert.equal(await split(page), 0.58, 'Shift+ArrowRight +10%');
  await page.keyboard.press('Home'); assert.equal(await split(page), 0.25, 'Home'); assert.equal(await now(), '25', 'valuenow 25');
  await page.keyboard.press('ArrowLeft'); assert.equal(await split(page), 0.25, 'stays at 25%');
  await page.keyboard.press('End'); assert.equal(await split(page), 0.75, 'End');
  await page.keyboard.press('Space');
  assert.equal(await page.evaluate(() => document.getElementById('plan').classList.contains('panning')), false, 'Space on the divider does not start panning');
  assert.equal(await page.evaluate(id => planner.layout().items.find(i => i.id === id).x, id), x0, 'piece not nudged');
  assert.equal((await storedView(page)).split, 0.75, 'saved');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// The inspector card sits beside the selected piece inside the plan pane, follows pans, zooms,
// window and divider changes, steps aside while the piece is dragged, and edits show in 3D at once.
export async function inspectorCardFollowsTheSelection() {
  const { page, errors } = await open({ viewport: { width: 1280, height: 800 } });
  await page.waitForTimeout(300);
  assert.equal(await page.isVisible('#inspector'), false, 'no card with nothing selected');
  const id = await selectBig(page);
  await page.waitForTimeout(100);
  const c0 = await cardBeside(page, 'selected');
  for (const k of ['name', 'W/D/H', 'rotation', 'actions', 'source']) {
    const ok = await page.evaluate(k => {
      const q = s => document.querySelector('#inspector ' + s);
      return { name: !!q('#fName'), 'W/D/H': !!(q('#fW') && q('#fD') && q('#fH')), rotation: !!(q('#fRot') && q('[data-act="rotR"]')), actions: !!(q('[data-act="dup"]') && q('[data-act="del"]')), source: !!q('.isrc .badge') }[k];
    }, k);
    assert(ok, `card shows ${k}`);
  }
  // pan (trackpad scroll), zoom and a window resize: still beside the piece, inside the pane
  const plan = await rect(page, '#plan');
  await page.mouse.move(plan.l + plan.w / 2, plan.t + plan.h / 2);
  await page.mouse.wheel(60, 30); await page.waitForTimeout(100);
  const c1 = await cardBeside(page, 'after a pan');
  assert(c1.l !== c0.l || c1.t !== c0.t, 'card moved with the pan');
  await page.click('#zoomIn'); await page.waitForTimeout(100);
  await cardBeside(page, 'after zooming in');
  await page.click('#zoomOut'); await page.click('#zoomOut'); await page.waitForTimeout(100);
  await cardBeside(page, 'after zooming out');
  await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(300);
  await cardBeside(page, 'after a window resize');
  await page.focus('#divider'); await page.keyboard.press('Shift+ArrowLeft'); await page.waitForTimeout(300);
  await cardBeside(page, 'after moving the divider');
  // live sync: a new width in the card reaches the 3D piece straight away
  const size3d = () => page.evaluate(id => { const g = planner.v3.furniture.children.find(g => g.userData.id === id); const s = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3()); return Math.max(s.x, s.z); }, id);
  const before = await size3d();
  const w0 = await page.evaluate(id => planner.layout().items.find(i => i.id === id).w, id);
  await page.fill('#fW', String(w0 + 60)); await page.press('#fW', 'Enter');
  await page.waitForTimeout(250);
  assert(await size3d() > before + 0.4, `3D piece widened (${before} → ${await size3d()})`);
  // dragging the piece: the card steps aside, and comes back beside it on release
  const sb = await selBox(page), cx = (sb.l + sb.r) / 2, cy = (sb.t + sb.b) / 2;
  await page.mouse.move(cx, cy); await page.mouse.down();
  await page.mouse.move(cx + 30, cy + 20, { steps: 5 });
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('inspector')).visibility), 'hidden', 'hidden mid-drag');
  await page.mouse.up(); await page.waitForTimeout(100);
  await cardBeside(page, 'after the drag');
  // a note gets the card too; Escape clears the selection and hides it
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#inspector'), false, 'hidden once nothing is selected');
  assert.equal(await page.getAttribute('#inspector', 'data-panel'), 'floor', 'panel resets');
  // in 3D-only view the card docks inside the 3D pane
  await selectBig(page);
  await page.click('[data-mode="3d"]'); await page.waitForTimeout(500);
  assert(inside(await rect(page, '#inspector'), await rect(page, '#pane3d')), 'card inside the 3D pane in 3D view');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// Floor info opens from the header: summary, rooms with sizes, ceiling height, fit issues and
// pinned notes; Escape, the scrim and its close button shut it; picking a note selects it.
export async function floorInfoDrawer() {
  const { page, errors } = await open({ viewport: { width: 1280, height: 800 } });
  const shown = () => page.evaluate(() => document.getElementById('app').classList.contains('show-right'));
  assert.equal(await shown(), false, 'closed at start');
  assert.equal(await page.evaluate(() => document.getElementById('rightPanel').inert), true, 'closed drawer is inert');
  await page.click('#toggleRight'); await page.waitForTimeout(300);
  assert.equal(await shown(), true, 'opens from the header');
  assert.equal(await page.getAttribute('#toggleRight', 'aria-expanded'), 'true', 'aria-expanded');
  const d = await rect(page, '#rightPanel');
  assert(d.l >= 0 && d.r <= 1280.5 && d.w >= 300, `drawer on screen ${JSON.stringify(d)}`);
  const text = await page.textContent('#floorInfo');
  for (const s of ['pieces', 'fit issues', 'Rooms', 'Reception room', '10.96 × 4.26 m', 'Ceiling height', 'Pinned notes']) assert(text.includes(s), `drawer lists “${s}”`);
  assert(await page.locator('#floorInfo .notecard').count() >= 1, 'notes listed');
  await page.keyboard.press('Escape');
  assert.equal(await shown(), false, 'Escape closes it');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'toggleRight', 'focus back on the button');
  await page.click('#toggleRight'); await page.waitForTimeout(250);
  await page.mouse.click(500, 400);   // the scrim, clear of the drawer
  assert.equal(await shown(), false, 'the scrim closes it');
  await page.click('#toggleRight'); await page.waitForTimeout(250);
  await page.click('#rightPanel [data-close-drawer]');
  assert.equal(await shown(), false, 'the close button closes it');
  await page.click('#warnBtn'); await page.waitForTimeout(250);
  assert.equal(await shown(), true, 'the fit-issue count in the status bar opens it');
  const nid = await page.getAttribute('#floorInfo .notecard', 'data-note-pick');
  await page.click('#floorInfo .notecard');
  assert.equal(await shown(), false, 'picking a note closes the drawer');
  assert.equal(await page.evaluate(() => planner.state.selNote), nid, 'note selected');
  assert.equal(await page.getAttribute('#inspector', 'data-panel'), 'note', 'its card shown');
  assert(await page.isVisible('#noteText'), 'note text editable in the card');
  assert.equal(errors.join('\n'), '', 'page errors');
}
