// Editing behaviour: spent library cards, live list totals, double-click rotate, price clamp,
// locked pieces kept on delete, lock label, palette, empty notes, project name, 3D add placement,
// library focus and capped fit-issue text.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { open, assert, STORE_KEY } from './helpers.mjs';

const item = (id, extra = {}) => ({ id, ref: 'armchair', f: 1, x: 600, y: 600, w: 80, d: 85, h: 80, rot: 0, color: '#8a8f86', status: 'consider', price: '', link: '', notes: '', locked: false, ...extra });
const seed = items => ({
  [STORE_KEY]: JSON.stringify({
    version: 2, name: 'Editing test', custom: [], active: 'L1',
    layouts: [{ id: 'L1', name: 'Test layout', items, notes: [], measures: [] }],
    settings: { walls: {}, floorFinish: 'oak' },
  }),
});
const two = () => seed([item('iA', { x: 500, y: 500 }), item('iB', { x: 800, y: 500 })]);
const openWith = async storage => { const h = await open({ storage }); await h.page.keyboard.press('2'); await h.page.waitForTimeout(150); return h; };
const toScreen = (page, x, y) => page.evaluate(([x, y]) => {
  const r = document.getElementById('plan').getBoundingClientRect(), c = planner.cam;
  return { x: r.left + (x - c.x) * c.s, y: r.top + (y - c.y) * c.s };
}, [x, y]);
const itemPoint = (page, id) => page.evaluate(id => {
  const it = planner.layout().items.find(i => i.id === id), r = document.getElementById('plan').getBoundingClientRect(), c = planner.cam;
  return { x: r.left + (it.x - c.x) * c.s, y: r.top + (it.y - c.y) * c.s };
}, id);
const getItem = (page, id) => page.evaluate(id => JSON.parse(JSON.stringify(planner.layout().items.find(i => i.id === id) || null)), id);
const count = page => page.evaluate(() => planner.layout().items.length);

// 1. A "0 left" card is clickable and still looks spent.
export async function spentCardsAreClickable() {
  const { page, errors } = await open();
  const card = page.locator('#libList .card:has(.qty.zero)').first();
  assert(await card.count(), 'default project has a spent card');
  assert.equal(await card.evaluate(c => c.classList.contains('spent')), true, 'class is spent');
  assert.equal(await card.evaluate(c => getComputedStyle(c).pointerEvents), 'auto', 'receives pointer events');
  assert(+await card.locator('.cname').evaluate(e => { let o = 1; for (let n = e; n; n = n.parentElement) o *= +getComputedStyle(n).opacity; return o; }) >= 0.8, 'text not faded');
  const before = await count(page);
  await card.click();
  assert.equal(await count(page), before + 1, 'click added a piece');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. List & budget totals follow status and price edits inside the dialog.
export async function listTotalsUpdateLive() {
  const { page, errors } = await openWith(two());
  await page.click('#listBtn');
  await page.fill('[data-lpr="iA"]', '200');
  await page.keyboard.press('Tab');
  assert.equal(await page.textContent('#kConsider'), '£200', 'considering total');
  await page.selectOption('[data-lst="iA"]', 'buy');
  assert.equal(await page.textContent('#kBuy'), '£200', 'to buy total');
  assert.equal(await page.textContent('#kConsider'), '£0', 'considering emptied');
  await page.fill('[data-lpr="iA"]', '-30');
  await page.keyboard.press('Tab');
  assert.equal(await page.textContent('#kBuy'), '£0', 'negative price clamps to zero');
  assert.equal(await page.inputValue('[data-lpr="iA"]'), '0', 'field shows the clamped price');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3. Double-click rotates a piece; on empty canvas it fits the view.
export async function doubleClickRotates() {
  const { page, errors } = await openWith(two());
  const p = await itemPoint(page, 'iA');
  await page.mouse.dblclick(p.x, p.y);
  assert.equal((await getItem(page, 'iA')).rot, 90, 'rotated 90°');
  assert.equal((await getItem(page, 'iB')).rot, 0, 'other piece untouched');
  await page.mouse.dblclick(p.x, p.y);
  assert.equal((await getItem(page, 'iA')).rot, 180, 'rotated again');
  await page.click('#zoomIn'); await page.click('#zoomIn');
  const s0 = await page.evaluate(() => planner.cam.s);
  const box = await page.locator('#plan').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  assert((await page.evaluate(() => planner.cam.s)) !== s0, 'view refitted on empty canvas');
  assert.equal((await getItem(page, 'iA')).rot, 180, 'empty double-click rotates nothing');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 4. Negative or empty prices are clamped in the inspector.
export async function priceIsClamped() {
  const { page } = await openWith(two());
  const p = await itemPoint(page, 'iA');
  await page.mouse.click(p.x, p.y);
  await page.fill('#fPrice', '-45');
  await page.keyboard.press('Enter');
  assert.equal(String((await getItem(page, 'iA')).price), '0', 'negative becomes 0');
  await page.fill('#fPrice', '');
  await page.keyboard.press('Enter');
  assert.equal(String((await getItem(page, 'iA')).price), '', 'empty stays empty');
  await page.fill('#fPrice', '12.5');
  await page.keyboard.press('Enter');
  assert.equal(String((await getItem(page, 'iA')).price), '12.5', 'valid price kept');
}

// 5. Locked pieces survive Delete, Backspace and Remove; the others go.
export async function lockedPiecesAreKept() {
  const { page, errors } = await openWith(seed([item('iA', { x: 500, y: 500, locked: true }), item('iB', { x: 800, y: 500 }), item('iC', { x: 1100, y: 500, locked: true })]));
  const click = async id => { const p = await itemPoint(page, id); await page.mouse.click(p.x, p.y); };
  await click('iA');
  await page.keyboard.press('Delete');
  assert.equal(await count(page), 3, 'Delete keeps the locked piece');
  assert((await page.textContent('#toasts')).includes('Locked pieces were kept – unlock them to delete'), 'toast shown');
  await page.keyboard.press('Backspace');
  assert.equal(await count(page), 3, 'Backspace keeps it too');
  await page.click('#inspector [data-act="del"]');
  assert.equal(await count(page), 3, 'Remove keeps it too');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  const ids = await page.evaluate(() => planner.layout().items.map(i => i.id).join());
  assert.equal(ids, 'iA,iC', 'multi-select deletes only the unlocked piece');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 6. The multi-select lock button reads "Unlock all" once everything is locked.
export async function multiLockLabel() {
  const { page } = await openWith(two());
  await page.keyboard.press('Control+a');
  assert.equal(await page.textContent('#inspector [data-act="lock"]'), 'Lock all', 'starts as Lock all');
  await page.click('#inspector [data-act="lock"]');
  assert.equal(await page.textContent('#inspector [data-act="lock"]'), 'Unlock all', 'now Unlock all');
  await page.click('#inspector [data-act="lock"]');
  assert.equal(await page.textContent('#inspector [data-act="lock"]'), 'Lock all', 'and back');
}

// 7. The palette duplicates the layout, and an exact name outranks a fuzzy one.
export async function paletteDuplicatesAndRanks() {
  const { page, errors } = await openWith(two());
  await page.keyboard.press('Control+k');
  await page.keyboard.type('duplicate this layout');
  await page.keyboard.press('Enter');
  const r = await page.evaluate(() => ({ n: planner.state.project.layouts.length, name: planner.layout().name, items: planner.layout().items.length }));
  assert.equal(r.n, 2, 'a second layout exists');
  assert.equal(r.name, 'Test layout (copy)', 'the copy is active');
  assert.equal(r.items, 2, 'with the same pieces');

  await page.evaluate(() => {
    for (const name of ['Chair xl', 'Chair']) planner.state.project.custom.push({ id: 'c:' + name, name, cat: 'seating', shape: 'cabinet', w: 50, d: 50, h: 50, color: '#999999', extra: {}, own: false, custom: true });
  });
  await page.keyboard.press('Control+k');
  await page.keyboard.type('add chair');
  assert.equal(await page.textContent('#palList li.on span'), 'Add Chair', 'exact match first');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 8. An empty note vanishes when deselected and leaves no undo step.
export async function emptyNotesAreDropped() {
  const { page, errors } = await openWith(two());
  const notes = () => page.evaluate(() => planner.layout().notes.length);
  const place = async (x, y) => { await page.keyboard.press('n'); const p = await toScreen(page, x, y); await page.mouse.click(p.x, p.y); };
  await place(650, 900);
  assert.equal(await notes(), 1, 'note added');
  const e = await toScreen(page, 1000, 900);
  await page.mouse.click(e.x, e.y);
  assert.equal(await notes(), 0, 'empty note removed on deselect');
  assert.equal(await page.isDisabled('#undoBtn'), true, 'no undo step left behind');

  await place(650, 900);
  await page.keyboard.type('Radiator');
  await page.mouse.click(e.x, e.y);
  assert.equal(await notes(), 1, 'a note with text stays');

  // emptied afterwards: dropped, and undo still returns to the state before the text edit
  const pin = await toScreen(page, 650, 900);
  await page.mouse.click(pin.x, pin.y);
  await page.fill('#noteText', '');
  await page.mouse.click(e.x, e.y);
  assert.equal(await notes(), 0, 'cleared note removed');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 9. Enter in the project name commits one undo step and leaves the field.
export async function projectNameEnterCommits() {
  const { page } = await openWith(two());
  await page.click('#projName');
  await page.fill('#projName', 'My flat');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), '', 'field blurred');
  assert.equal(await page.evaluate(() => planner.state.project.name), 'My flat', 'name committed');
  assert.equal(await page.getAttribute('#undoBtn', 'title'), 'Undo rename project (Ctrl/⌘ Z)', 'one rename step');
  await page.click('#undoBtn');
  assert.equal(await page.evaluate(() => planner.state.project.name), 'Editing test', 'one undo reverts it');
  assert.equal(await page.isDisabled('#undoBtn'), true, 'nothing else to undo');
}

// 10. Adding while the plan is hidden drops the piece in the biggest indoor room.
export async function addIn3dUsesLargestRoom() {
  const { page, errors } = await openWith(seed([]));
  const here = dirname(fileURLToPath(import.meta.url));
  const plan = JSON.parse(readFileSync(join(here, '..', 'src', 'plan-data.json'), 'utf8'))[1];
  const area = p => { let a = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } return Math.abs(a) / 2; };
  const rooms = plan.labels.filter(l => l.k !== 'outdoor' && l.area >= 0).sort((a, b) => area(plan.areas[b.area].p) - area(plan.areas[a.area].p));
  await page.click('[data-mode="3d"]');
  await page.waitForTimeout(300);
  await page.click('#libList .card');
  const it = await page.evaluate(() => planner.layout().items[0]);
  assert.equal(Math.round(it.x), rooms[0].x, 'x at the largest room');
  assert.equal(Math.round(it.y), rooms[0].y, 'y at the largest room');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 11. A keyboard-added library card keeps focus after the list re-renders.
export async function libraryKeepsFocus() {
  const { page } = await open();
  const ref = await page.evaluate(() => { const c = document.querySelectorAll('#libList .card')[2]; c.focus(); return c.dataset.ref; });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.ref), ref, 'same card still focused');
  assert.equal(await count(page) > 0, true, 'pieces added');
}

// 12. Overlap lists are capped at three names plus "+N more".
export async function overlapTextIsCapped() {
  const names = ['A', 'B', 'C', 'D', 'E'];
  const { page } = await openWith(seed([item('iA', { name: 'Zed' }), ...names.map((n, i) => item('i' + n, { name: 'Chair ' + n }))]));
  const text = await page.evaluate(() => planner.fitIssues(planner.layout().items[0]).map(i => i.t).join('|'));
  assert(text.includes('Chair D, Chair E'), 'issue data keeps every name (exports): ' + text);
  await page.evaluate(() => {   // move the stack to a spot with no wall or joinery issue
    const items = planner.layout().items, probe = { ...items[0], id: 'probe', name: 'p' };
    outer: for (let y = 300; y < 1600; y += 40) for (let x = 200; x < 700; x += 40) {
      Object.assign(probe, { x, y });
      if (!planner.fitIssues(probe, []).length) { for (const it of items) { it.x = x; it.y = y; } break outer; }
    }
    planner.state.sel = new Set(['iA']); planner.renderAll();
  });
  assert((await page.textContent('#inspector .issues')).includes('+2 more'), 'inspector shows the cap');
  assert(!(await page.textContent('#inspector .issues')).includes('Chair D'), 'fourth name hidden');
  assert((await page.textContent('#inspector .issues')).includes('Overlaps Chair A, Chair B, Chair C +2 more'), 'capped wording');
  await page.click('#listBtn');
  const row = await page.textContent('#modalBody tr:has([data-lst="iA"])');
  assert(row.includes('+2 more') && !row.includes('Chair D'), 'list dialog capped: ' + row);
}

// 13. An empty note abandoned inside another edit (add piece) leaves no undo step of its own.
export async function emptyNoteDroppedInsideAnotherEdit() {
  const { page, errors } = await openWith(two());
  await page.keyboard.press('n');
  const p = await toScreen(page, 650, 900);
  await page.mouse.click(p.x, p.y);
  assert.equal(await page.evaluate(() => planner.layout().notes.length), 1, 'note pinned');
  await page.click('#libList .card');   // first click blurs the note and adds the piece
  assert.equal(await count(page), 3, 'piece added on the first click');
  assert.equal(await page.evaluate(() => planner.layout().notes.length), 0, 'empty note dropped');
  await page.click('#undoBtn');
  assert.equal(await count(page), 2, 'one undo removes the piece');
  assert.equal(await page.evaluate(() => planner.layout().notes.length), 0, 'the empty note does not come back');
  assert.equal(await page.isDisabled('#undoBtn'), true, 'no leftover "add note" step');
  await page.click('#redoBtn');
  assert.equal(await page.evaluate(() => planner.layout().notes.length), 0, 'redo keeps it gone');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 14. A press that dragged the piece does not count towards a double-click rotate.
export async function dragThenPressDoesNotRotate() {
  const { page } = await openWith(two());
  const p = await itemPoint(page, 'iA');
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + 40, p.y + 30, { steps: 5 }); await page.mouse.up();
  const q = await itemPoint(page, 'iA');
  await page.mouse.click(q.x, q.y);
  assert.equal((await getItem(page, 'iA')).rot, 0, 'not rotated');
}
