// Loading, repair and persistence of stored projects.
import { open as openPage, openCardMore, assert, STORE_KEY } from './helpers.mjs';

/* Every toast shown since the page started, in order. A toast is on screen for 2.6 s, and a load-time
 * one is already about 1.5 s old by the time a test can look (the page boots, then open() and the
 * test's own wait), so under load it could be gone before it was read. */
const RECORD_TOASTS = () => {
  window.__toasts = [];
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('toast')) window.__toasts.push(n.textContent); })
    .observe(document, { childList: true, subtree: true });
};
const open = (o = {}) => openPage({ ...o, initScript: RECORD_TOASTS });

const item = (id, extra = {}) => ({ id, ref: 'armchair', f: 1, x: 600, y: 600, w: 80, d: 85, h: 80, rot: 0, color: '#8a8f86', status: 'buy', price: '', link: '', notes: '', locked: false, ...extra });
const project = (over = {}, layout = {}) => JSON.stringify({
  version: 2, name: 'MY PROJECT', custom: [], active: 'L1',
  layouts: [{ id: 'L1', name: 'Test layout', items: [item('i1'), item('i2', { x: 900 })], notes: [], measures: [], ...layout }],
  settings: { walls: { g: '#efebe4' }, floorFinish: 'oak' }, ...over,
});
const toasts = page => page.evaluate(() => window.__toasts);
const stored = page => page.evaluate(k => localStorage.getItem(k), STORE_KEY);

export async function damagedItemIsRepairedAndNameKept() {
  const p = JSON.parse(project());
  p.layouts[0].items[1].w = null;
  const { page, errors } = await open({ storage: { [STORE_KEY]: JSON.stringify(p) } });
  assert.equal(await page.evaluate(() => planner.state.project.name), 'MY PROJECT', 'project name kept');
  const items = await page.evaluate(() => planner.layout().items.map(i => ({ id: i.id, w: i.w })));
  assert(items.some(i => i.id === 'i1'), 'healthy item kept');
  const bad = items.find(i => i.id === 'i2');
  assert(!bad || (Number.isFinite(bad.w) && bad.w >= 1), 'damaged item repaired or dropped');
  assert((await toasts(page)).some(t => t === 'Some damaged entries were repaired (1)'), 'repair toast: ' + (await toasts(page)).join(' | '));
  await page.waitForTimeout(500);
  assert.equal(JSON.parse(await stored(page)).name, 'MY PROJECT', 'repaired project saved over the damaged one');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function unparseableStoreIsBackedUp() {
  const junk = '{"version":2,"name":"MY PROJECT", oops';
  const { page, errors } = await open({ storage: { [STORE_KEY]: junk } });
  await page.waitForTimeout(500);
  const backups = await page.evaluate(k => Object.keys(localStorage).filter(x => x.startsWith(k + ':corrupt-')).map(x => localStorage.getItem(x)), STORE_KEY);
  assert.equal(backups.length, 1, 'one backup key');
  assert.equal(backups[0], junk, 'backup holds the original string');
  assert((await toasts(page)).some(t => /backup/i.test(t)), 'backup toast');
  assert(await page.evaluate(() => planner.layout().items.length > 0), 'default project started');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function notesAsStringStillLoads() {
  const { page, errors } = await open({ storage: { [STORE_KEY]: project({}, { notes: 'not an array', measures: { a: 1 } }) } });
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => planner.state.project.name), 'MY PROJECT', 'project kept');
  assert.equal(await page.evaluate(() => JSON.stringify([planner.layout().notes, planner.layout().measures])), '[[],[]]', 'notes and measures reset to []');
  assert.equal(await page.evaluate(() => document.querySelectorAll('#lyItems > *').length), 2, 'items rendered');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function hugeCoordinateIsClamped() {
  const p = JSON.parse(project()); p.layouts[0].items[0].x = 1e308;
  const { page, errors } = await open({ storage: { [STORE_KEY]: JSON.stringify(p) } });
  await page.waitForTimeout(300);
  const x = await page.evaluate(() => planner.layout().items.find(i => i.id === 'i1').x);
  assert(x <= 10000, 'x clamped, got ' + x);
  assert.equal(await page.evaluate(() => document.querySelectorAll('#lyItems > *').length), 2, 'items rendered');
  await page.click('[data-mode="3d"]'); await page.waitForTimeout(800);
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function deleteAllThenImmediateReloadPersists() {
  const { page, errors } = await open();
  await page.waitForTimeout(400);
  await page.keyboard.press('2');
  assert(await page.evaluate(() => planner.floorItems().length > 0), 'floor has items');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.reload();
  await page.waitForFunction(() => !!window.planner);
  assert.equal(await page.evaluate(() => planner.floorItems(1).length), 0, 'no items after reload');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function xssPayloadsInIdsAndColoursNeverRun() {
  const pay = '"><img src=x onerror="window.__xss=1">';
  const p = JSON.parse(project({ active: 'L1' + pay }, { id: 'L1' + pay }));
  p.layouts[0].items[0].id = 'i1' + pay;
  p.layouts[0].items[1].color = '#fff' + pay;
  p.layouts[0].notes = [{ id: 'n1' + pay, f: 1, x: 500, y: 500, kind: 'note' + pay, text: 'hi' }];
  p.layouts[0].measures = [{ id: 'm1' + pay, f: 1, x1: 100, y1: 100, x2: 400, y2: 100 }];
  p.layouts.push({ id: 'L2' + pay, name: 'Other', items: [item('i9', { color: 'red' + pay })], notes: [], measures: [] });
  const { page, errors } = await open({ storage: { [STORE_KEY]: JSON.stringify(p) } });
  await page.keyboard.press('2');
  await page.click('#layoutBtn'); await page.waitForTimeout(300);
  await page.click('[data-mode="3d"]'); await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => typeof window.__xss), 'undefined', 'no payload ran after load');
  await page.reload(); await page.waitForFunction(() => !!window.planner);
  await page.click('#layoutBtn'); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => typeof window.__xss), 'undefined', 'no payload ran after reload');
  const proj = await page.evaluate(() => planner.state.project);
  const ok = /^[A-Za-z0-9_:.-]{1,64}$/;
  assert(ok.test(proj.active) && proj.layouts.every(l => ok.test(l.id) && l.items.every(i => ok.test(i.id) && (i.color === undefined || /^#[0-9a-fA-F]{6}$/.test(i.color))) && l.notes.every(n => ok.test(n.id) && n.kind === 'note') && l.measures.every(m => ok.test(m.id))), 'ids and colours are clean');
  assert.equal(proj.layouts.length, 2, 'both layouts kept');
  assert.equal(proj.layouts[0].notes.length, 1, 'note kept with a new id');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function cleanSaveIsNotRewrittenOnBoot() {
  const seeded = project();
  const { page, errors } = await open({ storage: { [STORE_KEY]: seeded } });
  await page.waitForTimeout(600);
  assert.equal(await stored(page), seeded, 'stored string untouched by boot');
  assert(!(await toasts(page)).some(t => /repaired|backup/i.test(t)), 'no repair toast');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function appSavedProjectReloadsWithoutRepairs() {
  const { page, errors } = await open();
  // a custom piece placed on the plan, plus notes typed into the inspector, must survive a save/load cycle cleanly
  await page.keyboard.press('Control+k'); await page.keyboard.type('custom piece'); await page.keyboard.press('Enter');
  await page.fill('#cName', 'Chest'); await page.click('#cform [type="submit"]');
  await openCardMore(page);
  await page.fill('#fNotes', 'Oak'); await page.locator('#fNotes').dispatchEvent('change');
  await page.waitForTimeout(500);
  const before = await page.evaluate(() => JSON.stringify(planner.state.project));
  await page.reload(); await page.waitForFunction(() => !!window.planner);
  await page.waitForTimeout(300);
  assert(!(await toasts(page)).some(t => /repaired|backup/i.test(t)), 'no repair toast: ' + (await toasts(page)).join(' | '));
  const after = await page.evaluate(() => planner.state.project);
  assert.equal(after.custom.length, 1, 'custom piece kept');
  assert(after.layouts[0].items.some(i => i.ref === after.custom[0].id), 'placed custom piece kept');
  assert.equal(JSON.parse(before).layouts[0].items.length, after.layouts[0].items.length, 'same item count');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function importedFileIsRepairedAndCustomRefsRemapped() {
  const p = JSON.parse(project());
  p.custom = [{ id: 'bad id!', name: 'Chest', cat: 'storage', shape: 'cabinet', w: 90, d: 45, h: 80, color: '#123456' }];
  p.layouts[0].items[0].ref = 'bad id!';
  p.layouts[0].notes = 'oops';
  // two repairs: the custom id and the notes; the remapped ref is not damage
  const { page, errors } = await open();
  await page.setInputFiles('#fileIn', { name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(p)) });
  await page.click('#modal [data-choice="add"]'); // add alongside
  await page.waitForTimeout(300);
  const res = await page.evaluate(() => ({ custom: planner.state.project.custom, l: planner.layout() }));
  assert.equal(res.custom.length, 1, 'custom piece imported');
  assert(/^[A-Za-z0-9_:.-]{1,64}$/.test(res.custom[0].id), 'custom id re-issued');
  assert.equal(res.l.items.find(i => i.x === 600).ref, res.custom[0].id, 'item ref follows the new custom id');
  assert((await toasts(page)).some(t => t === 'Some damaged entries were repaired (2)'), 'repair toast: ' + (await toasts(page)).join(' | '));
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function shareCodeRoundTrips() {
  const { page, errors } = await open();
  await page.click('#exportBtn'); await page.click('[data-ex="share"]');
  const code = await page.inputValue('#codeOut');
  await page.click('#modalClose');
  const n = await page.evaluate(() => planner.state.project.layouts.length);
  await page.click('#exportBtn'); await page.click('[data-ex="paste"]');
  await page.fill('#codeIn', code); await page.click('#codeGo');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => planner.state.project.layouts.length), n + 1, 'layout added from code');
  assert(!(await toasts(page)).some(t => /repaired|could not/i.test(t)), 'clean import: ' + (await toasts(page)).join(' | '));
  assert.equal(errors.join('\n'), '', 'page errors');
}
