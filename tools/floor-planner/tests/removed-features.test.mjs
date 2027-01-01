// Features dropped from the planner (wall and piece colours, item status, price and budget, the list
// view and CSV, layout compare, print): older saves that carry their fields still load, and nothing
// in the interface refers to them.
import { open, assert, STORE_KEY } from './helpers.mjs';

const OLD_PIECE = '#ff00aa', OLD_WALL = '#aa2200';
const item = (id, extra = {}) => ({ id, ref: 'armchair', f: 1, x: 600, y: 600, w: 80, d: 85, h: 80, rot: 0, link: '', notes: '', locked: false, ...extra });
const oldSave = (items, settings) => JSON.stringify({
  version: 2, name: 'Old save', custom: [], active: 'L1',
  layouts: [{ id: 'L1', name: 'Test layout', items, notes: [], measures: [] }],
  settings,
});
const toasts = page => page.$$eval('#toasts .toast', ts => ts.map(t => t.textContent));

export async function oldSaveWithRemovedFieldsLoadsCleanly() {
  const seeded = oldSave([item('iA', { color: OLD_PIECE, status: 'buy', price: 120 }), item('iB', { x: 900, color: OLD_PIECE, status: 'owned', price: '' })],
    { walls: { g: OLD_WALL }, floorFinish: 'oak' });
  const { page, errors } = await open({ storage: { [STORE_KEY]: seeded } });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => planner.layout().items.length), 2, 'pieces loaded');
  assert(!(await toasts(page)).some(t => /repaired|backup/i.test(t)), 'no repair toast: ' + (await toasts(page)).join(' | '));
  assert.equal(await page.evaluate(k => localStorage.getItem(k), STORE_KEY), seeded, 'stored save not rewritten');
  // what the old save recorded is carried along, not thrown away
  const kept = await page.evaluate(() => { const p = planner.state.project, i = p.layouts[0].items[0]; return [i.color, i.status, i.price, p.settings.walls.g]; });
  assert.equal(kept.join(), [OLD_PIECE, 'buy', 120, OLD_WALL].join(), 'old values kept');
  // but none of the colours is used: pieces take their catalogue colour, walls the standard one
  assert(!(await page.evaluate(() => planner.floorSVG(1) + document.getElementById('plan').outerHTML)).includes(OLD_PIECE), 'old piece colour not drawn');
  await page.click('[data-mode="3d"]'); await page.waitForTimeout(800);
  const cols = await page.evaluate(() => { const out = []; planner.v3.scene.traverse(o => { for (const m of [].concat(o.material || [])) if (m.color) out.push('#' + m.color.getHexString()); }); return out; });
  assert(cols.length > 0 && !cols.includes(OLD_PIECE) && !cols.includes(OLD_WALL), 'old colours not used in 3D');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function junkInRemovedFieldsIsNotCountedAsDamage() {
  const seeded = oldSave([item('iA', { color: 'red', status: 'nope', price: -4 })], { walls: { g: 5, lg: 'x' }, floorFinish: 7 });
  const { page, errors } = await open({ storage: { [STORE_KEY]: seeded } });
  await page.waitForTimeout(500);
  assert(!(await toasts(page)).some(t => /repaired|backup/i.test(t)), 'no repair toast: ' + (await toasts(page)).join(' | '));
  const kept = await page.evaluate(() => { const i = planner.layout().items[0]; return ['color', 'status', 'price'].filter(k => k in i).concat('settings' in planner.state.project ? ['settings'] : []); });
  assert.equal(kept.join(), '', 'invalid values left out');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function newPiecesCarryNoRemovedFields() {
  const { page } = await open();
  await page.click('#libList .card');
  const keys = await page.evaluate(() => { const i = planner.selectedItems()[0]; return ['color', 'status', 'price'].filter(k => k in i).concat('settings' in planner.state.project ? ['settings'] : []); });
  assert.equal(keys.join(), '', 'no colour, status, price or settings');
}

export async function interfaceHasNoRemovedControls() {
  const { page, errors } = await open();
  const gone = ['#wallColor', '#listBtn', '#printSheet', '#lyGhost', '#fPrice', '#fColor', '#cC', '[data-status]', '[data-color]', '[data-compare]', '[data-ex="csv"]', '[data-ex="print"]', '[data-more="list"]'];
  const banned = /budget|price|to spend|finish\b|swatch|wall colour|considering|to buy|comparison|as outlines|\bCSV\b|\bprint\b|£/i;
  const check = async where => {
    const found = await page.evaluate(s => s.filter(q => document.querySelector(q)), gone);
    assert.equal(found.join(), '', `${where}: removed controls`);
    const text = await page.evaluate(() => [document.getElementById('app').innerText, document.getElementById('modal').hidden ? '' : document.getElementById('modal').innerText, ...[...document.querySelectorAll('.menu:not([hidden])')].map(m => m.innerText)].join('\n'));
    assert(!banned.test(text), `${where}: removed feature mentioned: ${(banned.exec(text) || [])[0]}`);
  };
  await check('floor panel');
  await page.click('#libList .card'); await check('piece inspector');
  await page.keyboard.press('Control+a'); await check('multi-selection');
  await page.click('#layoutBtn'); await page.click('[data-lact="dup"]');
  await page.click('#layoutBtn'); await check('layouts menu'); await page.keyboard.press('Escape');
  await page.click('#exportBtn'); await check('export dialog'); await page.keyboard.press('Escape');
  await page.click('#helpBtn'); await check('help'); await page.keyboard.press('Escape');
  await page.click('#customBtn'); await check('custom piece dialog'); await page.keyboard.press('Escape');
  for (const q of ['budget', 'list &', 'csv', 'print', 'compare']) {
    await page.keyboard.press('Control+k'); await page.keyboard.type(q);
    assert.equal(await page.textContent('#palList'), 'No match', `palette has nothing for "${q}"`);
    await page.keyboard.press('Escape');
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function pdfScheduleHasNoStatusOrPrice() {
  const seeded = oldSave([item('iA', { name: 'Old chair', status: 'buy', price: 120 })], {});
  const { page, errors } = await open({
    storage: { [STORE_KEY]: seeded },
    initScript: () => { window.__drawn = []; const f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { window.__drawn.push(String(t)); return f.call(this, t, ...a); }; },
  });
  await page.evaluate(() => planner.exportPDF());
  await page.waitForFunction(() => planner.pdfPages.length > 0, null, { timeout: 30000 });
  const drawn = await page.evaluate(() => window.__drawn);
  assert(drawn.includes('Old chair') && drawn.some(t => t.startsWith('80 × 85 cm')), 'schedule drawn');
  assert(!drawn.some(t => /£|To buy|Owned|Considering/.test(t)), 'no status or price: ' + drawn.filter(t => /£|To buy|Owned|Considering/.test(t)).join(' | '));
  assert.equal(errors.join('\n'), '', 'page errors');
}
