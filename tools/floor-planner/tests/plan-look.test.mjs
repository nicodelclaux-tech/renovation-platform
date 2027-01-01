// The plan's look (reference palette): warm paper, warm room fill, dark walls; every piece drawn as a
// neutral line drawing (rugs keep a faint tint of their colour); selection in the accent; no yellow
// or amber anywhere in the plan or its exports; exports always light.
import { open, assert } from './helpers.mjs';

const hex = rgb => '#' + rgb.match(/\d+/g).slice(0, 3).map(v => (+v).toString(16).padStart(2, '0')).join('');

/* Computed fill and stroke of each piece's outline and of its inner parts, by kind of piece. */
const PIECES = () => {
  const hex = rgb => '#' + rgb.match(/\d+/g).slice(0, 3).map(v => (+v).toString(16).padStart(2, '0')).join('');
  const out = { piece: [], rug: [], detailFills: new Set() };
  for (const g of document.querySelectorAll('#lyItems .item')) {
    const body = g.querySelector('.ib');
    const kind = body.classList.contains('rug') ? 'rug' : body.classList.contains('zone') ? 'zone' : 'piece';
    const cs = getComputedStyle(body.querySelector('.ol'));
    if (kind === 'piece') {
      out.piece.push({ ref: g.dataset.id, fill: hex(cs.fill), stroke: hex(cs.stroke) });
      for (const e of body.querySelectorAll('rect,circle,ellipse,path')) { const c = getComputedStyle(e); if (c.fill !== 'none') out.detailFills.add(hex(c.fill)); }
    }
    if (kind === 'rug') out.rug.push({ fillOpacity: +cs.fillOpacity, stroke: cs.stroke });
  }
  out.detailFills = [...out.detailFills];
  return out;
};

/* Yellow or amber (hue 35–65°, saturated, not dark) in any fill or stroke drawn in the plan SVG. */
const PLAN_YELLOWS = () => {
  const hsl = css => {
    const m = css && css.match(/[\d.]+/g); if (!m || m.length < 3) return null;
    const [r, g, b, a = 1] = m.map(Number); if (a === 0) return null;
    const R = r / 255, G = g / 255, B = b / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return { h: 0, s: 0, l };
    const s = d / (1 - Math.abs(2 * l - 1));
    let h = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
    return { h: (h * 60 + 360) % 360, s, l };
  };
  const out = [];
  for (const el of document.querySelectorAll('#plan *')) {
    const cs = getComputedStyle(el);
    for (const p of ['fill', 'stroke', 'stopColor']) {
      const c = hsl(cs[p]);
      if (c && c.h >= 35 && c.h <= 65 && c.s > 0.55 && c.l > 0.35) out.push(`${el.tagName}.${el.getAttribute('class') || ''} ${p} ${cs[p]}`);
    }
  }
  return out;
};
/* Hex colours in an exported SVG string that are yellow or amber. */
const yellowHexes = svg => [...new Set(svg.match(/#[0-9a-f]{6}\b/gi) || [])].filter(h => {
  const n = parseInt(h.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; if (!d) return false;
  const s = d / (1 - Math.abs(2 * l - 1));
  let hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh = (hh * 60 + 360) % 360;
  return hh >= 35 && hh <= 65 && s > 0.55 && l > 0.35;
});

/* A seeded keep-clear zone and a note of every kind on the ground floor, so every colour is drawn. */
async function seedEverything(page) {
  await page.evaluate(() => {
    const l = planner.layout(), f = planner.state.view.floor;
    l.items.push({ id: 'zLook', ref: 'zone', f, x: 300, y: 300, w: 100, d: 100, h: 1, rot: 0, link: '', notes: '', locked: false });
    for (const kind of ['keep', 'compromise', 'unplaced', 'note']) l.notes.push({ id: 'n' + kind, f, x: 200 + l.notes.length * 30, y: 200, kind, text: kind });
    planner.renderAll();
  });
}

async function lookIn(colorScheme, want) {
  const { page, errors } = await open({ colorScheme });
  await page.keyboard.press('2'); await page.keyboard.press('0'); await page.waitForTimeout(150);
  await seedEverything(page);
  const r = await page.evaluate(PIECES);
  assert(r.piece.length > 4 && r.rug.length >= 1, `pieces and rugs drawn (${r.piece.length}, ${r.rug.length})`);
  const off = r.piece.filter(p => p.fill !== want.fill || p.stroke !== want.stroke);
  assert.equal(off.map(p => `${p.ref} ${p.fill}/${p.stroke}`).join('; '), '', `${colorScheme}: every piece outline is ${want.fill} with a ${want.stroke} stroke`);
  assert.equal(r.detailFills.join(), want.fill, `${colorScheme}: inner parts share the neutral fill`);
  assert(r.rug.every(g => g.fillOpacity > 0 && g.fillOpacity <= 0.25), `${colorScheme}: rugs only tinted: ${JSON.stringify(r.rug)}`);
  const base = await page.evaluate(() => {
    const hex = rgb => '#' + rgb.match(/\d+/g).slice(0, 3).map(v => (+v).toString(16).padStart(2, '0')).join('');
    return { paper: hex(getComputedStyle(document.querySelector('#lyBase .paper')).fill), walls: hex(getComputedStyle(document.querySelector('#lyBase .walls')).fill) };
  });
  assert.equal(base.paper, want.paper, `${colorScheme}: plan background`);
  assert.equal(base.walls, want.walls, `${colorScheme}: walls`);
  assert.equal((await page.evaluate(PLAN_YELLOWS)).join('; '), '', `${colorScheme}: no yellow or amber in the plan`);
  assert.equal(errors.join('\n'), '', 'page errors');
  return page;
}

export async function planLooksLight() {
  await lookIn('light', { fill: '#f7f3ec', stroke: '#3b332c', paper: '#f3eee6', walls: '#2f2924' });
}
export async function planLooksDark() {
  await lookIn('dark', { fill: '#3a332c', stroke: '#d9cfc2', paper: '#171512', walls: '#e6ddd0' });
}

export async function selectionAndHoverUseTheAccent() {
  const { page, errors } = await open({ colorScheme: 'light' });
  await page.keyboard.press('2'); await page.keyboard.press('0'); await page.waitForTimeout(150);
  // a piece with a clearance rule (a sofa or a bed) that is clear in front, selected
  const id = await page.evaluate(() => {
    const it = planner.floorItems().find(i => /sofa|bed|wardrobe|chest|desk/i.test(i.ref));
    planner.state.sel = new Set([it.id]); planner.renderAll(); return it.id;
  });
  const sel = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('#lyUI .selbox'));
    return { stroke: cs.stroke, fill: cs.fill, fillOpacity: +cs.fillOpacity, clear: [...document.querySelectorAll('#lyClear rect')].map(r => getComputedStyle(r).strokeDasharray) };
  });
  assert.equal(hex(sel.stroke), '#9b5a3c', 'selection stroke is the accent');
  assert(hex(sel.fill) === '#9b5a3c' && sel.fillOpacity > 0 && sel.fillOpacity <= 0.15, `soft accent fill: ${JSON.stringify(sel)}`);
  assert(sel.clear.length >= 1 && sel.clear.every(d => d && d !== 'none'), `dashed clearance footprint: ${JSON.stringify(sel.clear)}`);
  // hovering another piece outlines it quietly, not in the accent
  const other = await page.evaluate(sid => {
    const svg = document.getElementById('plan').getBoundingClientRect();
    const it = planner.floorItems().find(i => i.id !== sid && !/rug/i.test(i.ref) && Math.min(i.w, i.d) * planner.cam.s > 20 && (() => {
      const x = svg.left + (i.x - planner.cam.x) * planner.cam.s, y = svg.top + (i.y - planner.cam.y) * planner.cam.s;
      const e = document.elementFromPoint(x, y), g = e && e.closest('[data-id]'); return g && g.dataset.id === i.id;
    })());
    return { x: svg.left + (it.x - planner.cam.x) * planner.cam.s, y: svg.top + (it.y - planner.cam.y) * planner.cam.s };
  }, id);
  await page.mouse.move(other.x, other.y); await page.waitForTimeout(120);
  const hov = await page.evaluate(() => { const e = document.querySelector('#lyUI .hoverbox'); if (!e) return null; const cs = getComputedStyle(e); return { stroke: cs.stroke, width: parseFloat(cs.strokeWidth), pe: cs.pointerEvents }; });
  assert(hov, 'hovered piece is outlined');
  assert(hex(hov.stroke) !== '#9b5a3c' && hov.width <= 1.5 && hov.pe === 'none', `hover outline is subtle: ${JSON.stringify(hov)}`);
  await page.mouse.move(5, 5); await page.waitForTimeout(120);
  assert.equal(await page.evaluate(() => !!document.querySelector('#lyUI .hoverbox')), false, 'outline gone after hover');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function exportsUseTheLightLookWithoutYellow() {
  const { page, errors } = await open({ colorScheme: 'dark' });
  await seedEverything(page);
  // a measure, so its label is drawn too
  await page.evaluate(() => { const l = planner.layout(); l.measures.push({ id: 'mLook', f: planner.state.view.floor, x1: 100, y1: 100, x2: 400, y2: 100 }); planner.renderAll(); });
  const svg = await page.evaluate(() => planner.floorSVG(planner.state.view.floor));
  for (const c of ['#f3eee6', '#fbf8f3', '#2f2924', '#f7f3ec', '#3b332c']) assert(svg.toLowerCase().includes(c), `export uses ${c}`);
  assert(!/#171512|#e6ddd0/i.test(svg), 'export does not use the dark plan colours');
  assert.equal(yellowHexes(svg).join(), '', 'no yellow or amber in the exported SVG');
  // the exported drawing, rendered: pieces neutral, rugs tinted
  const r = await page.evaluate(s => {
    const host = document.createElement('div'); host.innerHTML = s; document.body.append(host);
    const hex = rgb => '#' + rgb.match(/\d+/g).slice(0, 3).map(v => (+v).toString(16).padStart(2, '0')).join('');
    const out = [];
    for (const e of host.querySelectorAll('.ib.piece .ol')) { const cs = getComputedStyle(e); out.push((e.tagName === 'line' ? 'line' : hex(cs.fill)) + '/' + hex(cs.stroke)); }
    host.remove(); return [...new Set(out)];
  }, svg);
  assert.equal(r.filter(x => x !== 'line/#3b332c').join(), '#f7f3ec/#3b332c', 'exported pieces are neutral line drawings');
  // nothing painted on the PDF pages is yellow or amber (the header bar, text, rules, the schedule's
  // swatches), and the swatches are the neutral piece fill and outline, not catalogue colours
  const painted = await page.evaluate(async () => {
    const seen = new Set(), sw = new Set(), P = CanvasRenderingContext2D.prototype, fr = P.fillRect, ft = P.fillText, sr = P.strokeRect;
    P.fillRect = function (x, y, w, h) { seen.add(this.fillStyle); if (w === 16 && h === 16) sw.add('fill ' + this.fillStyle); return fr.apply(this, arguments); };
    P.strokeRect = function (x, y, w, h) { if (w === 16 && h === 16) sw.add('stroke ' + this.strokeStyle); return sr.apply(this, arguments); };
    P.fillText = function () { seen.add(this.fillStyle); return ft.apply(this, arguments); };
    await planner.exportPDF();
    P.fillRect = fr; P.fillText = ft; P.strokeRect = sr;
    return { seen: [...seen], swatches: [...sw].sort() };
  });
  assert(painted.seen.length > 3, 'PDF pages painted');
  assert.equal(painted.seen.filter(c => yellowHexes(String(c)).length).join(), '', 'no yellow or amber painted on the PDF pages');
  assert.equal(painted.swatches.join(), 'fill #f7f3ec,stroke #3b332c', 'schedule swatches are the neutral piece fill and outline');
  assert.equal(errors.join('\n'), '', 'page errors');
}

/* One piece of every catalogue shape (line-only ones included: folding screen, coat stand, office
 * chair, bike), placed in a row on the current floor. */
async function placeEveryShape(page) {
  return page.evaluate(() => {
    const refs = ['bbq', 'arclamp', 'accent', 'bath', 'bedDouble', 'bedbench', 'bike', 'bookcase', 'bunk', 'box', 'car', 'dchair', 'chaise',
      'coatstand', 'console', 'deskCorner', 'cot', 'desk', 'fireplace', 'floorlamp', 'lounger', 'tvunit', 'floorMirror', 'nightstand',
      'officeChair', 'ottoman', 'parasol', 'piano', 'plantL', 'radiator', 'laundry', 'hide', 'coffeeRound', 'rugL', 'screen', 'corner',
      'loveseat', 'barstool', 'coffee', 'trolleyK', 'tv', 'tallCabinet', 'zone'];
    const l = planner.layout(), f = planner.state.view.floor;
    l.items = l.items.filter(i => i.f !== f);
    refs.forEach((ref, n) => l.items.push({ id: 'sh' + n, ref, f, x: 150 + (n % 8) * 260, y: 150 + Math.floor(n / 8) * 300, w: 120, d: 80, h: 80, rot: 0, link: '', notes: '', locked: false }));
    planner.renderAll();
    return refs;
  });
}
/* For each drawn piece: its kind, how many silhouette (.ol) parts it has and the distinct strokes of those. */
const OUTLINES = root => [...root.querySelectorAll('.item, .ib')].filter(g => g.classList.contains('ib')).map(b => {
  const hex = rgb => rgb === 'none' ? 'none' : '#' + rgb.match(/\d+/g).slice(0, 3).map(v => (+v).toString(16).padStart(2, '0')).join('');
  const ol = [...b.querySelectorAll('.ol')];
  return { id: (b.closest('[data-id]') || b.parentElement).getAttribute('data-id'), kind: [...b.classList].find(c => c !== 'ib'), n: ol.length,
    strokes: [...new Set(ol.map(e => hex(getComputedStyle(e).stroke)))], widths: ol.map(e => parseFloat(getComputedStyle(e).strokeWidth)) };
});

export async function everyShapeHasADarkSilhouette() {
  for (const scheme of [['light', '#3b332c', '#9b5a3c'], ['dark', '#d9cfc2', '#d08a68']]) {
    const [colorScheme, line, accent] = scheme;
    const { page, errors } = await open({ colorScheme });
    const refs = await placeEveryShape(page);
    const rows = await page.evaluate(`(${OUTLINES})(document.getElementById('lyItems'))`);
    assert.equal(rows.length, refs.length, 'every shape drawn');
    const bad = rows.filter(r => r.n < 1 || r.strokes.join() !== (r.kind === 'zone' ? accent : line) || r.widths.some(w => w < 0.9));
    assert.equal(bad.map(r => `${refs[+r.id.slice(2)]} ${JSON.stringify(r)}`).join('; '), '', `${colorScheme}: every piece has a ${line} silhouette at least 1 px wide`);
    if (colorScheme === 'light') {
      // the export draws the same silhouettes (always light)
      const ex = await page.evaluate(o => { const host = document.createElement('div'); host.innerHTML = planner.floorSVG(planner.state.view.floor); document.body.append(host); const r = eval(`(${o})`)(host); host.remove(); return r; }, OUTLINES.toString());
      const exBad = ex.filter(r => r.n < 1 || r.strokes.join() !== (r.kind === 'zone' ? accent : line));
      assert(ex.length === refs.length && !exBad.length, `export silhouettes: ${JSON.stringify(exBad)}`);
    }
    assert.equal(errors.join('\n'), '', 'page errors');
  }
}
