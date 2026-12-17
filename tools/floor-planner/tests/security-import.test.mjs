// Escaping of untrusted data, the import dialog, custom-piece merging, CSV and download robustness.
import { writeFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open, assert } from './helpers.mjs';

const PAY = '"><img src=x onerror="window.__xss=(window.__xss||0)+1">';
const item = (id, extra = {}) => ({ id, ref: 'armchair', f: 1, x: 600, y: 600, w: 80, d: 85, h: 80, rot: 0, color: '#8a8f86', status: 'buy', price: '', link: '', notes: '', locked: false, ...extra });
const project = (over = {}, layout = {}) => ({
  version: 2, name: 'Imported', custom: [], active: 'LX',
  layouts: [{ id: 'LX', name: 'Imported layout', items: [item('i1')], notes: [], measures: [], ...layout }],
  settings: { walls: {}, floorFinish: 'oak' }, ...over,
});
const toCode = p => 'SRP0.' + Buffer.from(JSON.stringify(p)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const tmpFile = (p, name = 'p.json') => { const f = join(mkdtempSync(join(tmpdir(), 'planner-')), name); writeFileSync(f, JSON.stringify(p)); return f; };
const toasts = page => page.$$eval('#toasts .toast', ts => ts.map(t => t.textContent));
const layoutNames = page => page.evaluate(() => planner.state.project.layouts.map(l => l.name));

// Payloads in every field: text fields survive validation as strings, ids/colours get repaired.
const hostile = () => project({ name: PAY }, {
  name: PAY,
  items: [
    item('i1', { name: PAY, notes: PAY, link: PAY }),
    item('bad' + PAY, { color: '#fff' + PAY, status: PAY, price: PAY }),
  ],
  notes: [{ id: 'n' + PAY, f: 1, x: 500, y: 500, kind: PAY, text: PAY }],
  measures: [{ id: 'm' + PAY, f: 1, x1: 100, y1: 100, x2: 300, y2: 300 }],
});

const toastsGone = page => page.waitForSelector('#toasts .toast', { state: 'detached' });

async function expectInert(page) {
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__xss), undefined, 'payload did not execute');
  assert.equal(await page.evaluate(() => document.querySelectorAll('img[src="x"]').length), 0, 'no injected <img> in the DOM');
}

export async function shareCodePayloadsStayInert() {
  const { page, errors } = await open();
  await page.click('#exportBtn'); await page.click('[data-ex="paste"]');
  await page.fill('#codeIn', toCode(hostile())); await page.click('#codeGo');
  await page.waitForTimeout(300);
  assert((await layoutNames(page)).some(n => n.includes('Imported') || n.includes(PAY)), 'layout imported');
  // show every panel that renders the imported data
  await page.keyboard.press('2');
  await page.evaluate(() => { const l = planner.layout(); planner.state.sel.clear(); planner.state.sel.add(l.items[0].id); planner.renderAll(); });
  await toastsGone(page);
  await page.dispatchEvent('#listBtn', 'click'); await page.waitForTimeout(200); await page.keyboard.press('Escape');
  await page.dispatchEvent('#layoutBtn', 'click'); await page.waitForTimeout(100);
  await expectInert(page);
  const text = await page.evaluate(() => document.body.innerText);
  assert(text.includes(PAY), 'payload is rendered as literal text somewhere');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function fileImportPayloadsStayInert() {
  const { page, errors } = await open();
  await page.setInputFiles('#fileIn', tmpFile(hostile()));
  await page.waitForSelector('[data-choice="add"]');
  await page.click('[data-choice="replace"]');
  await page.waitForTimeout(200);
  await page.keyboard.press('2');
  await page.evaluate(() => { const l = planner.layout(); planner.state.sel.clear(); planner.state.sel.add(l.items[0].id); planner.renderAll(); });
  await toastsGone(page);
  await page.dispatchEvent('#listBtn', 'click'); await page.waitForTimeout(200); await page.keyboard.press('Escape');
  await expectInert(page);
  // ids and colours were repaired, so nothing unsafe is stored
  const bad = await page.evaluate(() => planner.layout().items.filter(i => !/^[\w:.-]+$/.test(i.id) || !/^#[0-9a-f]{6}$/i.test(i.color || '')).length);
  assert.equal(bad, 0, 'item ids and colours are safe after import');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function escapingHoldsEvenIfValidationIsBypassed() {
  const { page, errors } = await open();
  await page.evaluate(PAY => { planner.state.view.underlayOpacity = PAY; planner.state.view.underlay = true; }, PAY);
  await page.keyboard.press('2');
  await page.evaluate(PAY => {
    const S = planner.state, l = planner.layout(), it = l.items.find(i => i.f === 1) || l.items[0];
    it.id = 'x' + PAY; it.color = '#fff' + PAY; it.status = PAY; it.h = PAY; it.w = '80' + PAY; it.d = '85' + PAY; it.locked = false;
    l.notes.push({ id: 'n' + PAY, f: 1, x: 100, y: 100, kind: PAY, text: PAY });
    l.measures.push({ id: 'm' + PAY, f: 1, x1: 1, y1: 1, x2: 50 + PAY, y2: 90 });
    S.project.layouts.push({ id: 'L' + PAY, name: PAY, items: [], notes: [], measures: [] });
    S.sel.clear(); S.sel.add(it.id);
    planner.renderAll();
  }, PAY);
  await toastsGone(page);
  await page.dispatchEvent('#listBtn', 'click'); await page.waitForTimeout(200); await page.keyboard.press('Escape');
  await page.dispatchEvent('#layoutBtn', 'click'); await page.waitForTimeout(100);
  await expectInert(page);
  const sinks = await page.evaluate(() => document.querySelectorAll('#lyItems [data-id], #lyNotes [data-note], #lyDims [data-measure]').length);
  assert(sinks > 0, 'hostile entries were rendered');
  assert.equal(errors.filter(e => !/NaN|attribute/.test(e)).join('\n'), '', 'page errors');
}

export async function escapeOnImportDialogChangesNothing() {
  const { page } = await open();
  const before = await page.evaluate(() => JSON.stringify(planner.state.project));
  for (const how of ['Escape', 'close', 'scrim', 'cancel']) {
    await page.setInputFiles('#fileIn', tmpFile(project()));
    await page.waitForSelector('[data-choice="add"]');
    const labels = await page.$$eval('#modalBody button', bs => bs.map(b => b.textContent.trim()));
    assert.equal(labels.join('|'), 'Cancel|Add as new layouts|Replace my project', 'three explicit choices');
    if (how === 'Escape') await page.keyboard.press('Escape');
    else if (how === 'close') await page.click('#modalClose');
    else if (how === 'scrim') await page.mouse.click(5, 5);
    else await page.click('#modalBody [data-m="0"]');
    await page.waitForTimeout(150);
    assert(await page.evaluate(() => document.getElementById('modal').hidden), `dialog closed via ${how}`);
    assert.equal(await page.evaluate(() => JSON.stringify(planner.state.project)), before, `project unchanged after ${how}`);
  }
}

export async function addAsNewLayoutsKeepsBothCustomDefinitions() {
  const { page, errors } = await open();
  await page.evaluate(() => { planner.state.project.custom.push({ id: 'c:clash', name: 'Local chest', cat: 'other', shape: 'cabinet', w: 100, d: 50, h: 75, color: '#b9b3a6', extra: {}, own: false, custom: true }); });
  const incoming = project({ custom: [{ id: 'c:clash', name: 'Incoming chest', cat: 'other', shape: 'cabinet', w: 60, d: 40, h: 50, color: '#aa5533', extra: {} }] },
    { items: [item('i1', { ref: 'c:clash', w: 60, d: 40, h: 50 })] });
  await page.setInputFiles('#fileIn', tmpFile(incoming));
  await page.click('[data-choice="add"]'); await page.waitForTimeout(200);
  const r = await page.evaluate(() => {
    const P = planner.state.project, l = planner.layout();
    return { custom: P.custom.map(c => [c.id, c.name]), ref: l.items[0].ref, layouts: P.layouts.length };
  });
  assert.equal(r.custom.length, 2, 'both definitions kept: ' + JSON.stringify(r.custom));
  const local = r.custom.find(c => c[1] === 'Local chest'), inc = r.custom.find(c => c[1] === 'Incoming chest');
  assert.equal(local[0], 'c:clash', 'local id unchanged');
  assert(inc && inc[0] !== 'c:clash' && inc[0].startsWith('c:'), 'incoming got a new c: id');
  assert.equal(r.ref, inc[0], 'imported item points at the new definition');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function csvNeutralisesFormulasButKeepsNumbers() {
  const { page, errors } = await open();
  await page.evaluate(() => { const it = planner.layout().items[0]; it.name = '=SUM(1)'; it.notes = '@cmd'; it.link = '-1+1'; it.price = 120; });
  await page.click('#exportBtn');
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('[data-ex="csv"]')]);
  const csv = readFileSync(await d.path(), 'utf8');
  assert(csv.includes("'=SUM(1)"), 'name prefixed with apostrophe');
  assert(!/(^|,)=SUM/m.test(csv), 'no bare formula cell');
  assert(csv.includes("'@cmd") && csv.includes("'-1+1"), 'notes and link prefixed');
  const row = csv.split('\r\n').find(r => r.includes("'=SUM(1)"));
  assert(/,120,/.test(row), 'price stays numeric: ' + row);
  assert(/,\d+,\d+,\d+,/.test(row), 'size columns stay numeric: ' + row);
  assert.equal(errors.join('\n'), '', 'page errors');
}

const mock = code => `window.claude = { use: async n => n === 'downloads' ? { save: async r => { ${code} } } : null };`;

export async function downloadsUseClaudeNamespace() {
  const { page, errors } = await open({ initScript: mock(`(window.__saved ||= []).push(r.filename); return { status: 'saved' };`) });
  let downloads = 0; page.on('download', () => downloads++);
  await page.click('#exportBtn'); await page.click('[data-ex="png"]');
  await page.waitForFunction(() => window.__saved && window.__saved.length, null, { timeout: 15000 });
  assert(/\.png$/.test(await page.evaluate(() => window.__saved[0])), 'save called with a png filename');
  await page.waitForTimeout(500);
  assert.equal(downloads, 0, 'no <a download> fallback');
  assert.equal(errors.join('\n'), '', 'page errors');
}

async function rejectedWith(code, expectToast) {
  const { page } = await open({ initScript: mock(`(window.__calls = (window.__calls || 0) + 1); throw { code: ${JSON.stringify(code)} };`) });
  let downloads = 0; page.on('download', () => downloads++);
  await page.click('#exportBtn'); await page.click('[data-ex="png"]');
  await page.waitForFunction(() => window.__calls, null, { timeout: 15000 });
  await page.waitForTimeout(800);
  assert.equal(downloads, 0, `${code}: no <a download> fallback`);
  if (expectToast) assert((await toasts(page)).some(t => expectToast.test(t)), `${code}: toast shown: ` + (await toasts(page)).join(' | '));
}
export async function declinedDownloadDoesNotFallBack() { await rejectedWith('declined', /cancel/i); }
export async function rateLimitedDownloadDoesNotFallBack() { await rejectedWith('rate_limited', /try again/i); }
export async function hostUnavailableSaysSo() { await rejectedWith('host_unavailable', /Open the planner in a browser on a computer to save files/); }
export async function otherDownloadErrorsToastAndStop() { await rejectedWith('too_large', /Couldn't save the file/); }

export async function glbRejectedExtensionFallsBackToZip() {
  const { page } = await open({ initScript: mock(`(window.__names ||= []).push(r.filename); if (/\\.glb$/.test(r.filename)) throw { code: 'rejected_extension' }; return { status: 'saved' };`) });
  await page.click('[data-mode="3d"]'); await page.waitForTimeout(1500);
  await page.click('#exportBtn'); await page.click('[data-ex="glb"]');
  await page.waitForFunction(() => window.__names && window.__names.some(n => /\.zip$/.test(n)), null, { timeout: 15000 });
}

export async function storedViewSettingsAreSanitised() {
  const { page, errors } = await open({ storage: { 'stratford-planner-v2:view': JSON.stringify({ underlayOpacity: PAY, grid: PAY, dims: false, floor: 99, evil: 1 }) } });
  const v = await page.evaluate(() => ({ o: planner.state.view.underlayOpacity, g: planner.state.view.grid, d: planner.state.view.dims, e: planner.state.view.evil }));
  assert.equal(v.o, 0.45, 'bad opacity ignored'); assert.equal(v.g, true, 'bad boolean ignored'); assert.equal(v.d, false, 'valid boolean kept'); assert.equal(v.e, undefined, 'unknown key ignored');
  await expectInert(page);
  assert.equal(errors.join('\n'), '', 'page errors');
}
