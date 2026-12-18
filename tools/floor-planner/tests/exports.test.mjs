// Export layout: room labels above furniture, scale bar clear of the footnote, PDF schedule
// continuation pages, unique pattern ids in print, footer wording.
import { open, assert, STORE_KEY } from './helpers.mjs';

const item = (id, extra = {}) => ({ id, ref: 'armchair', f: 1, x: 600, y: 600, w: 80, d: 85, h: 80, rot: 0, color: '#8a8f86', status: 'consider', price: '', link: '', notes: '', locked: false, ...extra });
const seed = (items, notes = []) => ({
  [STORE_KEY]: JSON.stringify({
    version: 2, name: 'Export test', custom: [], active: 'L1',
    layouts: [{ id: 'L1', name: 'Test layout', items, notes, measures: [] }],
    settings: { walls: {}, floorFinish: 'oak' },
  }),
});
const AGENT = "Redrawn from the letting agent's plan (not to scale)";

export async function roomLabelsAboveFurniture() {
  const { page, errors } = await open({ storage: seed([item('a'), item('b', { x: 900 })]) });
  const svg = await page.evaluate(() => planner.floorSVG(1));
  const lastItem = svg.lastIndexOf('class="item"'), firstLabel = svg.indexOf('class="rl"');
  assert(lastItem > 0 && firstLabel > lastItem, 'room labels come after every item');
  assert(/class="rl"[^>]*stroke:#/.test(svg), 'room labels have a halo');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function scaleBarClearOfFootnote() {
  const { page, errors } = await open({ storage: seed([item('a')]) });
  const res = await page.evaluate(() => {
    const out = [];
    for (let f = 0; f < planner.plan.length; f++) {
      const host = document.createElement('div'); host.innerHTML = planner.floorSVG(f); document.body.append(host);
      const svg = host.firstChild, vb = svg.viewBox.baseVal;
      const bar = svg.querySelector('.scalebar').getBBox();
      const notes = [...svg.querySelectorAll('.footnote')].map(n => n.getBBox());
      const hit = notes.some(n => bar.x < n.x + n.width && n.x < bar.x + bar.width && bar.y < n.y + n.height && n.y < bar.y + bar.height);
      const inside = [bar, ...notes].every(b => b.x >= vb.x && b.x + b.width <= vb.x + vb.width && b.y + b.height <= vb.y + vb.height);
      out.push({ f, hit, inside });
      host.remove();
    }
    return out;
  });
  for (const r of res) { assert(!r.hit, `floor ${r.f}: scale bar overlaps footnote`); assert(r.inside, `floor ${r.f}: title block inside the drawing`); }
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function footerWording() {
  const { page, errors } = await open({ storage: seed([item('a')]) });
  const texts = await page.evaluate(() => { const h = document.createElement('div'); h.innerHTML = planner.floorSVG(1); return [...h.querySelectorAll('.footnote')].map(n => n.textContent); });
  assert(texts.includes(AGENT), 'SVG title block wording: ' + texts.join(' | '));
  assert(!texts.some(t => t.includes('not to scale,')), 'old wording gone');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function pdfScheduleContinues() {
  const items = Array.from({ length: 60 }, (_, i) => item('p' + i, { name: 'Piece number ' + (i + 1), x: 200 + (i % 10) * 90, y: 300 + Math.floor(i / 10) * 90 }));
  const notes = Array.from({ length: 4 }, (_, i) => ({ id: 'n' + i, f: 1, x: 300 + i * 50, y: 300, text: 'Note text ' + (i + 1), kind: 'note' }));
  const { page, errors } = await open({ storage: seed(items, notes) });
  await page.evaluate(() => planner.exportPDF());
  await page.waitForFunction(() => planner.pdfPages.length > 0, null, { timeout: 30000 });
  const pages = await page.evaluate(() => planner.pdfPages);
  const ground = pages.filter(p => p.title.startsWith('Ground floor'));
  assert(ground.length >= 2, 'ground floor spills to a continuation page');
  assert(ground.some(p => p.title === 'Ground floor (continued)'), 'continuation page titled');
  const rows = ground.flatMap(p => p.rows);
  for (let i = 1; i <= 60; i++) assert(rows.includes('Piece number ' + i), 'piece ' + i + ' is on a page');
  assert.equal(rows.length, 60, 'no piece repeated');
  assert.equal(ground.flatMap(p => p.notes).sort().join(), '1,2,3,4', 'all notes present');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function printUsesUniqueDefs() {
  const { page, errors } = await open({ storage: seed([item('a'), item('z', { ref: 'rug', f: 1 })]) });
  const res = await page.evaluate(() => {
    const host = document.createElement('div'); host.innerHTML = planner.printSheetHtml(); document.body.append(host);
    const svgs = [...host.querySelectorAll('svg')], seen = new Set(), out = { svgs: svgs.length, dup: [], dangling: [], refs: 0 };
    for (const svg of svgs) {
      const ids = [...svg.querySelectorAll('[id]')].map(e => e.id);
      for (const id of ids) { if (seen.has(id)) out.dup.push(id); seen.add(id); }
      const html = svg.outerHTML;
      for (const m of html.matchAll(/url\(#([^)]+)\)/g)) { out.refs++; if (!ids.includes(m[1])) out.dangling.push(m[1]); }
    }
    host.remove(); return out;
  });
  assert(res.svgs >= 5 && res.refs > 0, 'print has plans with pattern fills');
  assert.equal(res.dup.join(), '', 'no duplicate ids across floors');
  assert.equal(res.dangling.join(), '', 'every url(#…) resolves inside its own SVG');
  assert.equal(errors.join('\n'), '', 'page errors');
}
