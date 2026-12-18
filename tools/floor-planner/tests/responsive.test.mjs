// Responsive layout: the header never overlaps from 320 to 1440 px, every feature is reachable on a
// phone, touch targets are big enough, the plan fits clear of its floating chrome, toasts stay
// off open dialogs, library badges stay on one line and plan labels never overprint each other.
import { open, assert, devices } from './helpers.mjs';

const WIDTHS = [320, 390, 560, 768, 1024, 1100, 1180, 1280, 1440];
const LONG_NAME = 'Long layout name '.repeat(12).slice(0, 200);

/* Boxes of the visible header controls (buttons and the project name), in page pixels. */
const headerBoxes = page => page.evaluate(() => {
  const top = document.querySelector('header.top').getBoundingClientRect();
  const els = [...document.querySelectorAll('header.top button, header.top input')]
    .filter(e => e.getClientRects().length && !e.closest('.menu') && e.checkVisibility({ visibilityProperty: true }));
  const name = e => e.id || (e.dataset.floor != null ? 'floor' + e.dataset.floor : e.dataset.mode ? 'mode-' + e.dataset.mode : e.textContent.trim());
  return { vw: innerWidth, vh: innerHeight, top: { t: top.top, b: top.bottom }, boxes: els.map(e => { const r = e.getBoundingClientRect(); return { id: name(e), l: r.left, r: r.right, t: r.top, b: r.bottom }; }) };
});
const hit = (a, b, tol = 0.5) => a.l < b.r - tol && b.l < a.r - tol && a.t < b.b - tol && b.t < a.b - tol;

async function headerMatrix(layoutName) {
  const { page, errors } = await open({ viewport: { width: 1440, height: 900 } });
  if (layoutName) await page.evaluate(n => { planner.layout().name = n; planner.renderAll(); }, layoutName);
  const problems = [];
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.waitForTimeout(80);
    const { vw, top, boxes } = await headerBoxes(page);
    for (const b of boxes) if (b.l < -0.5 || b.r > vw + 0.5 || b.t < top.t - 0.5 || b.b > top.b + 0.5) problems.push(`${w}: ${b.id} outside`);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (hit(boxes[i], boxes[j])) problems.push(`${w}: ${boxes[i].id} overlaps ${boxes[j].id}`);
    assert(boxes.some(b => b.id === 'floor4') && boxes.some(b => b.id === 'mode-3d'), `${w}: floors and modes shown`);
  }
  assert.equal(problems.join('; '), '', 'header controls overlap or leave the viewport');
  assert.equal(errors.join('\n'), '', 'page errors');
}
export async function headerNeverOverlaps() { await headerMatrix(null); }
export async function headerNeverOverlapsWithLongLayoutName() { await headerMatrix(LONG_NAME); }

export async function compactHeaderUsesShortLabels() {
  const { page, errors } = await open({ viewport: { width: 1100, height: 800 } });
  const st = await page.evaluate(() => ({
    floors: [...document.querySelectorAll('#floors button')].map(b => b.innerText.trim()).join(','),
    floorNames: [...document.querySelectorAll('#floors button')].map(b => b.getAttribute('aria-label')).join(','),
    listText: document.getElementById('listBtn').innerText.trim(),
    listName: document.getElementById('listBtn').getAttribute('aria-label'),
  }));
  assert.equal(st.floors, 'LG,G,1,2,3', 'short floor codes');
  assert.equal(st.floorNames, 'Lower ground floor,Ground floor,First floor,Second floor,Third floor', 'full floor names kept as labels');
  assert.equal(st.listText, '', 'List & budget is icon-only');
  assert.equal(st.listName, 'List & budget', 'List & budget keeps its name');
  // a long layout name is cut with an ellipsis inside the layout button
  await page.evaluate(n => { planner.layout().name = n; planner.renderAll(); }, LONG_NAME);
  const ln = await page.evaluate(() => { const s = document.getElementById('layoutName'), cs = getComputedStyle(s); return { shown: !!s.getClientRects().length, cut: s.scrollWidth > s.clientWidth, ell: cs.textOverflow, w: s.getBoundingClientRect().width }; });
  assert(ln.shown && ln.cut && ln.ell === 'ellipsis' && ln.w <= 140, 'layout name truncated with an ellipsis: ' + JSON.stringify(ln));
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function layoutNameShownOnTabletWidths() {
  const { page, errors } = await open({ viewport: { width: 768, height: 1024 } });
  await page.evaluate(n => { planner.layout().name = n; planner.renderAll(); }, LONG_NAME);
  for (const w of [640, 768]) {
    await page.setViewportSize({ width: w, height: 1024 }); await page.waitForTimeout(80);
    const ln = await page.evaluate(() => { const s = document.getElementById('layoutName'), r = s.getBoundingClientRect(); return { w: r.width, cut: s.scrollWidth > s.clientWidth, ell: getComputedStyle(s).textOverflow }; });
    assert(ln.w >= 40 && ln.cut && ln.ell === 'ellipsis', `${w}: layout name shown and ellipsised ${JSON.stringify(ln)}`);
    const { vw, top, boxes } = await headerBoxes(page);
    const bad = [];
    for (const b of boxes) if (b.l < -0.5 || b.r > vw + 0.5 || b.t < top.t - 0.5 || b.b > top.b + 0.5) bad.push(b.id + ' outside');
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (hit(boxes[i], boxes[j])) bad.push(boxes[i].id + ' overlaps ' + boxes[j].id);
    assert.equal(bad.join('; '), '', `${w}: header overlaps`);
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

/* The floors and the Plan/3D switch can be tapped: their centres hit the buttons themselves. */
const tappable = page => page.evaluate(() => [...document.querySelectorAll('#floors button, .modes button')].filter(b => b.getClientRects().length).map(b => {
  const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { id: b.dataset.floor ?? b.dataset.mode, ok: !!e && b.contains(e) && r.left >= 0 && r.right <= innerWidth };
}));

export async function phoneReachesEveryFeature() {
  const { page, errors } = await open({ viewport: { width: 390, height: 844 }, device: devices['iPhone 13'] });
  // 375 and 390: iPhone mini/SE and iPhone 13 widths; at 320 the row scrolls (see the header matrix)
  for (const w of [390, 375]) {
    await page.setViewportSize({ width: w, height: 844 });
    await page.waitForTimeout(80);
    const t = await tappable(page);
    assert.equal(t.filter(x => !x.ok).map(x => x.id).join(), '', `${w}: floor and mode buttons tappable`);
    assert.equal(t.map(x => x.id).join(), '0,1,2,3,4,2d,3d', `${w}: all floors plus Plan and 3D shown`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.tap('#floors [data-floor="4"]');
  assert.equal(await page.evaluate(() => planner.state.view.floor), 4, 'tapped the third floor');
  const more = async item => { await page.tap('#moreBtn'); await page.waitForSelector('#moreMenu:not([hidden])'); await page.tap(`#moreMenu ${item}`); await page.waitForTimeout(150); };
  const title = () => page.evaluate(() => !document.getElementById('modal').hidden && document.getElementById('modalTitle').textContent);
  await more('[data-more="list"]');
  assert.equal(await title(), 'List & budget', 'List & budget opens from the More menu');
  await page.tap('#modalClose');
  await more('[data-more="palette"]');
  assert.equal(await page.evaluate(() => document.getElementById('modal').classList.contains('palette')), true, 'palette opens');
  await page.keyboard.press('Escape');
  await more('[data-more="help"]');
  assert.equal(await title(), 'Shortcuts and tips', 'help opens');
  await page.tap('#modalClose');
  const n0 = await page.evaluate(() => planner.state.project.layouts.length);
  await more('[data-lact="dup"]');
  assert.equal(await page.evaluate(() => planner.state.project.layouts.length), n0 + 1, 'layout duplicated from the More menu');
  await more('[data-compare=""]');
  assert.equal(await page.evaluate(() => planner.state.view.compare), null, 'comparison hidden');
  await more('[data-compare]:not([data-compare=""])');
  assert(await page.evaluate(() => !!planner.state.view.compare), 'comparison shown');
  await more('[data-more="rename"]');
  await page.fill('#pval', 'Our house');
  await page.tap('#modal button[type=submit]');
  assert.equal(await page.evaluate(() => planner.state.project.name), 'Our house', 'project renamed from the More menu');
  await more('[data-more="split"]');
  assert.equal(await page.evaluate(() => planner.state.view.mode), 'split', 'Split from the More menu');
  await more('[data-more="split"]');
  assert.equal(await page.evaluate(() => planner.state.view.mode), '2d', 'Split again goes back to Plan');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function moreMenuKeyboard() {
  const { page, errors } = await open({ viewport: { width: 768, height: 1024 } });
  await page.focus('#moreBtn'); await page.keyboard.press('Enter');
  const act = () => page.evaluate(() => document.activeElement.dataset.more || document.activeElement.id);
  assert.equal(await page.getAttribute('#moreBtn', 'aria-expanded'), 'true', 'expanded');
  assert.equal(await act(), 'rename', 'focus on the first item');
  await page.keyboard.press('ArrowDown'); assert.equal(await act(), 'split', 'ArrowDown');
  await page.keyboard.press('End'); const last = await act();
  await page.keyboard.press('Home'); assert.equal(await act(), 'rename', 'Home');
  await page.keyboard.press('ArrowUp'); assert.equal(await act(), last, 'ArrowUp wraps to the end');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.getElementById('moreMenu').hidden), true, 'Escape closes');
  assert.equal(await act(), 'moreBtn', 'focus back on the button');
  // the phone-only entries stay out of the menu while their buttons are in the header
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('#moreMenu [data-more="list"], #moreMenu [data-lact]')].some(b => b.getClientRects().length)), false, 'no duplicates of header buttons');
  await page.mouse.click(300, 600);
  assert.equal(await page.evaluate(() => document.getElementById('moreMenu').hidden), true, 'a press outside closes');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function touchTargetsOnIphone() {
  const { page, errors } = await open({ device: devices['iPhone 13'] });
  assert(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), 'coarse pointer');
  const small = sel => page.evaluate(s => [...document.querySelectorAll(s)].filter(b => b.getClientRects().length && b.checkVisibility()).map(b => { const r = b.getBoundingClientRect(); return { id: b.id || b.dataset.floor || b.dataset.mode || b.dataset.tool || b.dataset.toggle || b.textContent.trim().slice(0, 12), w: Math.round(r.width), h: Math.round(r.height) }; }).filter(x => x.w < 44 || x.h < 44), sel);
  const main = 'header.top button, .toolbar button, .zoom button, #warnBtn';
  assert.equal(JSON.stringify(await small(main)), '[]', 'header, plan toolbar, zoom and status controls are 44 px');
  await page.tap('#moreBtn');
  assert.equal(JSON.stringify(await small('#moreMenu [role=menuitem]')), '[]', 'More menu items are 44 px');
  await page.keyboard.press('Escape');
  await page.tap('#toggleLeft'); await page.waitForTimeout(300);
  assert.equal(JSON.stringify(await small('#leftPanel .dhead button, #leftPanel .ptabs button')), '[]', 'drawer close and tabs are 44 px');
  const chips = await page.evaluate(() => [...document.querySelectorAll('#libChips .chip')].map(c => {
    const r = c.getBoundingClientRect(), x = r.left + r.width / 2;
    const at = y => { const e = document.elementFromPoint(x, y); return !!e && c.contains(e); };
    // the hit area reaches 44 px: 4 px beyond the 36 px chip at the top and the bottom
    return { n: c.textContent, h: Math.round(r.height), hit: at(r.top - 3.5) && at(r.bottom + 3.5) };
  }));
  assert.equal(chips.filter(c => c.h < 36 || !c.hit).map(c => JSON.stringify(c)).join(), '', 'chips are 36 px with 44 px hit areas');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function scrollersShowEdgeFades() {
  const { page, errors } = await open({ device: devices['iPhone 13'] });
  const fade = sel => page.evaluate(s => { const e = document.querySelector(s); return { s: e.classList.contains('fade-s'), e: e.classList.contains('fade-e'), mask: getComputedStyle(e).webkitMaskImage || getComputedStyle(e).maskImage, after: getComputedStyle(e, '::after').backgroundImage }; }, sel);
  let f = await fade('#planTools');
  assert(!f.s && f.e && /gradient/.test(f.mask), 'toolbar fades at the end only: ' + JSON.stringify(f));
  await page.evaluate(() => { const t = document.getElementById('planTools'); t.scrollLeft = t.scrollWidth; });
  await page.waitForTimeout(100);
  f = await fade('#planTools');
  assert(f.s && !f.e, 'scrolled to the end: fades at the start only ' + JSON.stringify(f));
  await page.tap('#moreBtn'); await page.waitForTimeout(100);
  const over = await page.evaluate(() => { const m = document.getElementById('moreMenu'); return m.scrollHeight > m.clientHeight + 1; });
  f = await fade('#moreMenu');
  assert.equal(f.e, over, 'More menu fades at the bottom when it overflows');
  if (over) assert(/gradient/.test(f.after), 'bottom fade drawn: ' + f.after);
  assert.equal(f.s, false, 'no fade at the top before scrolling');
  if (over) {
    await page.evaluate(() => { const m = document.getElementById('moreMenu'); m.scrollTop = m.scrollHeight; });
    await page.waitForTimeout(100);
    f = await fade('#moreMenu');
    assert(f.s && !f.e, 'More menu scrolled to the end ' + JSON.stringify(f));
  }
  // a header row that fits has no fade
  assert.equal(JSON.stringify(await fade('.views')).includes('"s":false,"e":false'), true, 'floors row fits: no fade');
  assert.equal(errors.join('\n'), '', 'page errors');
}

/* Boxes of the floor's drawing and of the plan pane's floating chrome at the current camera. */
const fitState = page => page.evaluate(() => {
  const F = planner.state.view.floor, cam = planner.cam, svg = document.getElementById('plan').getBoundingClientRect();
  const PL = planner.plan[F];
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const add = p => { for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); } };
  for (const g of PL.walls) for (const r of g) add(r);
  for (const a of PL.areas) add(a.p);
  const sx = x => svg.left + (x - cam.x) * cam.s, sy = y => svg.top + (y - cam.y) * cam.s;
  const floor = { l: sx(x0), r: sx(x1), t: sy(y0), b: sy(y1) };
  const chrome = [...document.querySelectorAll('#planPane > .float > *')].filter(e => e.getClientRects().length && e.checkVisibility()).map(e => {
    const r = e.getBoundingClientRect(); return { id: e.id || e.className.baseVal || e.className, l: r.left, r: r.right, t: r.top, b: r.bottom };
  }).filter(b => b.r > svg.left && b.l < svg.right && b.r - b.l > 0);
  return { floor, chrome, svg: { l: svg.left, r: svg.right, t: svg.top, b: svg.bottom } };
});
async function fitClear(page, label) {
  for (const f of [0, 1, 2, 3, 4]) {
    await page.evaluate(f => { document.querySelector(`#floors [data-floor="${f}"]`).click(); }, f);
    await page.evaluate(() => document.getElementById('zoomFit').click());
    await page.waitForTimeout(60);
    const { floor, chrome, svg } = await fitState(page);
    const under = chrome.filter(c => hit(c, floor)).map(c => c.id);
    assert.equal(under.join(), '', `${label} floor ${f}: floor drawn under the chrome`);
    assert(floor.l >= svg.l - 0.5 && floor.r <= svg.r + 0.5 && floor.t >= svg.t - 0.5 && floor.b <= svg.b + 0.5, `${label} floor ${f}: floor inside the pane`);
  }
}
export async function fitAvoidsFloatingChrome() {
  for (const [w, h, mode] of [[1440, 900, '2d'], [1024, 768, '2d'], [1440, 900, 'split'], [390, 844, '2d'], [768, 1024, '2d']]) {
    const { page, errors } = await open({ viewport: { width: w, height: h } });
    if (mode === 'split') { await page.evaluate(() => document.querySelector('[data-mode="split"]').click()); await page.waitForTimeout(300); }
    await fitClear(page, `${w}×${h} ${mode}`);
    assert.equal(errors.join('\n'), '', 'page errors');
  }
}

export async function fitWithManyFloatsStaysClear() {
  // more chrome than the exhaustive search covers: the greedy fallback still keeps the floor clear
  const { page, errors } = await open({ viewport: { width: 1440, height: 900 } });
  await page.evaluate(() => {
    const pane = document.getElementById('planPane');
    for (const [l, t] of [[12, 300], [600, 12], [420, 700]]) {
      const f = document.createElement('div'); f.className = 'float'; f.style.cssText = `left:${l}px;top:${t}px`;
      f.innerHTML = '<div style="width:90px;height:60px;background:#f00"></div>'; pane.append(f);
    }
  });
  await page.setViewportSize({ width: 1441, height: 900 }); await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => document.querySelectorAll('#planPane > .float').length), 6, 'six floats');
  await fitClear(page, '6 floats');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function minimapAndToolbarAdapt() {
  const { page, errors } = await open({ viewport: { width: 1440, height: 900 } });
  const mm = () => page.evaluate(() => !!document.getElementById('minimap').getClientRects().length);
  assert.equal(await mm(), true, 'minimap shown at 1440×900');
  await page.setViewportSize({ width: 1180, height: 900 }); await page.waitForTimeout(80);
  assert.equal(await mm(), false, 'minimap hidden at 1180 wide');
  await page.setViewportSize({ width: 1440, height: 680 }); await page.waitForTimeout(80);
  assert.equal(await mm(), false, 'minimap hidden when the stage is under 600 px tall');
  await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(80);
  await page.click('[data-mode="split"]'); await page.waitForTimeout(300);
  const tb = await page.evaluate(() => {
    const kids = [...document.querySelectorAll('#planPane .toolbar > *')].filter(e => e.getClientRects().length);
    const tops = new Set(kids.map(e => Math.round(e.getBoundingClientRect().top)));
    const g = document.querySelector('[data-toggle="grid"]');
    return { rows: tops.size, icon: !!g.querySelector('svg').getClientRects().length, name: g.textContent.trim(), title: g.title };
  });
  assert.equal(tb.rows, 1, 'split toolbar stays on one row');
  assert(tb.icon && tb.name === 'Grid' && /Grid/.test(tb.title), 'toggles collapse to icons and keep their names and tooltips');
  assert.equal(errors.join('\n'), '', 'page errors');
}

/* Screen boxes of every plan label; pairs that overlap by more than a pixel each way. */
const labelOverlaps = page => page.evaluate(() => {
  const ts = [...document.querySelectorAll('#lyLabels text')].map(t => { const r = t.getBoundingClientRect(); return { t: t.textContent, l: r.left, r: r.right, top: r.top, b: r.bottom }; });
  const out = [];
  for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
    const a = ts[i], b = ts[j];
    if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.top, b.top) > 1) out.push(a.t + ' ~ ' + b.t);
  }
  return { n: ts.length, out };
});
export async function planLabelsNeverOverlap() {
  for (const [w, h] of [[1440, 900], [1024, 768]]) {
    const { page, errors } = await open({ viewport: { width: w, height: h } });
    await page.keyboard.press('2'); await page.keyboard.press('0'); await page.waitForTimeout(100);
    const r = await labelOverlaps(page);
    assert(r.n > 4, 'labels drawn');
    assert.equal(r.out.join('; '), '', `${w}: overlapping plan labels on the ground floor at fit`);
    // note pins sit on top; no room label is left underneath one
    const under = await page.evaluate(() => {
      const pins = [...document.querySelectorAll('#lyNotes .pin')].map(p => p.getBoundingClientRect());
      const out = [];
      for (const t of document.querySelectorAll('#lyLabels .rl, #lyLabels .rs')) {
        const a = t.getBoundingClientRect();
        for (const b of pins) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(t.textContent);
      }
      return { pins: pins.length, out };
    });
    assert(under.pins >= 2, 'note pins drawn');
    assert.equal(under.out.join('; '), '', `${w}: room labels under note pins`);
    if (w !== 1440) { assert.equal(errors.join('\n'), '', 'page errors'); continue; }
    // a piece whose label is hidden shows it on hover and on selection
    const hidden = await page.evaluate(() => {
      const shown = new Set([...document.querySelectorAll('#lyLabels [data-for]')].map(t => t.dataset.for));
      const svg = document.getElementById('plan').getBoundingClientRect();
      const at = i => ({ id: i.id, x: svg.left + (i.x - planner.cam.x) * planner.cam.s, y: svg.top + (i.y - planner.cam.y) * planner.cam.s });
      // a piece with a hidden label whose centre is not under a note pin or another piece
      const it = planner.floorItems().find(i => {
        if (shown.has(i.id) || /rug/i.test(i.ref) || Math.min(i.w, i.d) * planner.cam.s < 26) return false;
        const p = at(i), e = document.elementFromPoint(p.x, p.y), g = e && e.closest('[data-id]');
        return g && g.dataset.id === i.id;
      });
      return it ? at(it) : null;
    });
    assert(hidden, 'some item label is hidden by collision avoidance');
    const labelled = () => page.evaluate(id => !!document.querySelector(`#lyLabels [data-for="${id}"]`), hidden.id);
    // mouse moves are delivered with the next frame
    await page.mouse.move(hidden.x, hidden.y); await page.waitForTimeout(100);
    assert.equal(await labelled(), true, 'hovered piece shows its label');
    await page.mouse.move(5, 5); await page.waitForTimeout(100);
    assert.equal(await labelled(), false, 'label hidden again after hover');
    await page.evaluate(id => { planner.state.sel = new Set([id]); planner.renderAll(); }, hidden.id);
    assert.equal(await labelled(), true, 'selected piece shows its label');
    assert.equal(errors.join('\n'), '', 'page errors');
  }
}

const modalAndToasts = page => page.evaluate(() => {
  const m = document.getElementById('modal').getBoundingClientRect();
  return { m: { l: m.left, r: m.right, t: m.top, b: m.bottom }, toasts: [...document.querySelectorAll('.toast')].map(t => { const r = t.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }) };
});
export async function toastsStayOffDialogs() {
  for (const [w, h] of [[1440, 900], [1280, 720], [390, 844]]) {
    const { page, errors } = await open({ viewport: { width: w, height: h } });
    // a toast shown just before a dialog opens
    await page.evaluate(() => planner.toast('Undid add armchair'));
    await page.evaluate(() => document.getElementById('listBtn').click());
    let s = await modalAndToasts(page);
    assert(s.toasts.length >= 1, 'toast shown');
    assert(s.toasts.every(t => !hit(t, s.m) && t.t >= 0), `${w}: toast clear of the List dialog ${JSON.stringify(s)}`);
    await page.keyboard.press('Escape');
    // a toast raised while a tall dialog is open
    await page.evaluate(() => document.getElementById('helpBtn').click());
    await page.evaluate(() => { planner.toast('Code copied'); planner.toast('Second message'); });
    s = await modalAndToasts(page);
    assert(s.toasts.length >= 1 && s.toasts.every(t => !hit(t, s.m) && t.t >= 0), `${w}: toasts clear of the Help dialog ${JSON.stringify(s)}`);
    // the dialog or the window changes size: the toasts follow
    await page.setViewportSize({ width: w, height: h - 120 }); await page.waitForTimeout(150);
    s = await modalAndToasts(page);
    assert(s.toasts.length >= 1 && s.toasts.every(t => !hit(t, s.m) && t.t >= 0), `${w}: toasts clear after a resize ${JSON.stringify(s)}`);
    await page.evaluate(() => { document.getElementById('modalBody').style.height = '40px'; });
    await page.waitForTimeout(150);
    s = await modalAndToasts(page);
    const gapAbove = Math.min(...s.toasts.map(t => s.m.t - t.b));
    assert(s.toasts.every(t => !hit(t, s.m)) && gapAbove < 40, `${w}: toasts follow a dialog that shrinks ${JSON.stringify(s)}`);
    await page.evaluate(() => { document.getElementById('modalBody').style.height = ''; });
    await page.keyboard.press('Escape');
    const back = await page.evaluate(() => getComputedStyle(document.getElementById('toasts')).top);
    assert.equal(await page.evaluate(() => document.getElementById('toasts').style.top), '', 'toasts return to the bottom when the dialog closes: ' + back);
    assert.equal(errors.join('\n'), '', 'page errors');
  }
}

export async function libraryBadgesStayOnOneLine() {
  const { page, errors } = await open({ viewport: { width: 1180, height: 900 } });
  const r = await page.evaluate(() => ({
    panel: Math.round(document.getElementById('leftPanel').getBoundingClientRect().width),
    badges: [...document.querySelectorAll('#libList .badge')].map(b => ({ t: b.textContent, title: b.title, lines: Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight || 16)), cut: b.scrollWidth > b.clientWidth + 0.5, h: b.getBoundingClientRect().height })),
  }));
  assert.equal(r.panel, 260, 'panel is 260 px');
  assert(r.badges.length > 5, 'badges listed');
  const bad = r.badges.filter(b => b.h > 22 || b.cut || !b.title);
  assert.equal(bad.map(b => JSON.stringify(b)).join(), '', 'badges on one line, uncut, with the full text in the title');
  assert.equal(errors.join('\n'), '', 'page errors');
}
