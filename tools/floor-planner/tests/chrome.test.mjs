// Quieter chrome: no yellow anywhere in the header, toolbars, panels or status bar (light and dark);
// plan tools and toggles are a segmented control (white, ink when pressed); Export is a neutral button;
// library cards sit in two columns and mark only unconfirmed sizes, with one dot.
import { open, assert } from './helpers.mjs';

/* Every colour the chrome paints with (text, background, border, outline), as [label, css] pairs,
 * flagged when it is a yellow or amber: hue 35–65°, saturated and not dark. */
const YELLOWS = () => {
  const hsl = css => {
    const m = css.match(/[\d.]+/g); if (!m) return null;
    const [r, g, b, a = 1] = m.map(Number); if (a === 0) return null;
    const R = r / 255, G = g / 255, B = b / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return { h: 0, s: 0, l };
    const s = d / (1 - Math.abs(2 * l - 1));
    let h = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
    h = (h * 60 + 360) % 360;
    return { h, s, l };
  };
  const out = [];
  for (const root of document.querySelectorAll('.top, #planTools, #pane3d .toolbar, .navbox, #leftPanel, .status')) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (el.closest('svg.plan, .thumb')) continue;   // drawings, not chrome
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      for (const p of ['color', 'backgroundColor', 'borderTopColor', 'fill']) {
        const c = hsl(cs[p]);
        if (c && c.h >= 35 && c.h <= 65 && c.s > 0.55 && c.l > 0.35) out.push(`${el.id || el.getAttribute('class') || el.tagName} ${p} ${cs[p]}`);
      }
    }
  }
  return out;
};

async function noYellow(colorScheme) {
  const { page, errors } = await open({ colorScheme });
  await page.click('[data-mode="split"]');
  await page.waitForTimeout(300);
  // a pressed tool besides Select, so more active states are on screen
  await page.click('[data-tool="measure"]');
  const found = await page.evaluate(YELLOWS);
  assert.equal(found.join('\n'), '', `${colorScheme}: yellow chrome`);
  assert.equal(errors.join('\n'), '', 'page errors');
}
export async function noYellowChromeLight() { await noYellow('light'); }
export async function noYellowChromeDark() { await noYellow('dark'); }

export async function toolsAndTogglesAreQuietSegments() {
  const { page, errors } = await open();
  const r = await page.evaluate(() => {
    const st = el => { const cs = getComputedStyle(el); return { bg: cs.backgroundColor, fg: cs.color }; };
    const probe = document.createElement('i'); probe.style.color = 'var(--ink)'; document.body.append(probe);
    const inkRgb = getComputedStyle(probe).color; probe.style.color = 'var(--panel)';
    const panelRgb = getComputedStyle(probe).color; probe.remove();
    const on = [...document.querySelectorAll('[data-toggle][aria-pressed=true], [data-tool][aria-pressed=true]')].map(st);
    const off = [...document.querySelectorAll('[data-toggle][aria-pressed=false], [data-tool][aria-pressed=false]')].map(b => st(b.closest('.seg')).bg);
    return { inkRgb, panelRgb, on, off, exportBg: st(document.getElementById('exportBtn')).bg, exportPrimary: document.getElementById('exportBtn').classList.contains('primary') };
  });
  assert(r.on.length >= 2 && r.on.every(s => s.bg === r.inkRgb), `pressed tools and toggles are ink-filled ${JSON.stringify(r.on)}`);
  assert(r.off.length >= 2 && r.off.every(bg => bg === r.panelRgb), `the segmented controls are white behind unpressed buttons ${JSON.stringify(r.off)}`);
  assert(!r.exportPrimary && r.exportBg === r.panelRgb, `Export is a neutral button (${r.exportBg})`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function libraryCardsSitInTwoColumns() {
  for (const width of [1440, 1180, 1024]) {
    const { page, errors } = await open({ viewport: { width, height: 800 } });
    for (const tab of ['mine', 'catalogue']) {
      await page.click(`[data-lib="${tab}"]`);
      const r = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('#libList .card')];
        const lefts = new Set(cards.map(c => Math.round(c.getBoundingClientRect().left)));
        const meta = cards.map(c => c.querySelector('.cmeta')).filter(m => m.scrollWidth > m.clientWidth + 0.5 || m.getBoundingClientRect().height > 20);
        const thumbs = cards.map(c => { const t = c.querySelector('.thumb').getBoundingClientRect(), v = c.querySelector('.thumb svg').getBoundingClientRect(); return { n: c.dataset.ref, in: v.top >= t.top - 0.5 && v.bottom <= t.bottom + 0.5 && v.left >= t.left - 0.5 && v.right <= t.right + 0.5 }; }).filter(x => !x.in).map(x => x.n);
        const names = cards.map(c => c.querySelector('.cname')).filter(n => n.scrollWidth > n.clientWidth + 0.5 || n.scrollHeight > n.clientHeight + 1);
        return { n: cards.length, cols: lefts.size, thumbs, meta: meta.map(m => m.textContent), names: names.map(n => n.textContent) };
      });
      assert(r.n > 4, `${width} ${tab}: cards listed`);
      assert.equal(r.cols, 2, `${width} ${tab}: two columns`);
      assert.equal(r.meta.join(), '', `${width} ${tab}: sizes on one line, uncut`);
      assert.equal(r.names.join(), '', `${width} ${tab}: names wrap, uncut`);
      assert.equal(r.thumbs.join(), '', `${width} ${tab}: thumbnail drawings fit inside their box, unclipped`);
    }
    assert.equal(errors.join('\n'), '', 'page errors');
  }
}

export async function onlyUnconfirmedSizesGetADot() {
  const { page, errors } = await open();
  const card = ref => page.evaluate(r => {
    const c = document.querySelector(`#libList .card[data-ref="${r}"]`);
    const dot = c && c.querySelector('.srcdot');
    return c && { dot: dot ? dot.title : null, label: c.getAttribute('aria-label'), text: c.innerText, badge: !!c.querySelector('.badge') };
  }, ref);
  const cases = [
    ['my:sofa', 'Estimated from photo'], ['my:console', 'Partly confirmed'],
    ['my:desk', 'Receipt, axes unclear'], ['my:stool', 'Placeholder size'],
    ['my:coffee', null], ['my:ikea', null],
  ];
  for (const [ref, wording] of cases) {
    const c = await card(ref);
    assert(c, `${ref} card listed`);
    assert(!c.badge, `${ref}: no per-card badge`);
    if (wording) {
      assert.equal(c.dot, `Size: ${wording}`, `${ref}: dot with the source as its tooltip`);
      assert(c.label.includes(`size ${wording.toLowerCase()}`), `${ref}: source in the accessible name (${c.label})`);
    } else {
      assert.equal(c.dot, null, `${ref}: confirmed size, no dot`);
      assert(!/size /.test(c.label), `${ref}: no source in the name (${c.label})`);
    }
    assert(/\d+ × \d+ cm/.test(c.text) && /\d+ left/.test(c.text), `${ref}: size and the "left" count shown`);
  }
  await page.click('[data-lib="catalogue"]');
  const generic = await page.evaluate(() => [...document.querySelectorAll('#libList .card')].filter(c => c.querySelector('.srcdot')).length);
  assert.equal(generic, 0, 'catalogue pieces get no dot');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function noNetworkRequestsOnLoad() {
  const external = [];
  const { page, errors } = await open({ initScript: () => {} });
  page.on('request', r => { if (!/^(file|data|blob|about):/.test(r.url())) external.push(r.url()); });
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-mode="split"]');
  await page.waitForTimeout(800);
  assert.equal(external.join('\n'), '', 'requests to non-file URLs');
  const links = await page.evaluate(() => [...document.querySelectorAll('link[href], script[src], img[src]')].map(e => e.href || e.src).filter(u => !/^(file|data|blob):/.test(u)));
  assert.equal(links.join('\n'), '', 'external resources in the markup');
  assert.equal(errors.join('\n'), '', 'page errors');
}
