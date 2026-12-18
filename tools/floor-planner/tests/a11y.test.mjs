// Keyboard and screen-reader accessibility: focus order, shortcuts that leave controls alone,
// the focusable plan, modal focus management, the layout menu, drawers and text contrast.
import { open, assert } from './helpers.mjs';

const active = page => page.evaluate(() => {
  const a = document.activeElement;
  return a.id || (a.dataset && (a.dataset.floor != null ? 'floor' + a.dataset.floor : a.dataset.ex || a.dataset.layout || a.dataset.lact)) || a.tagName;
});
const inModal = page => page.evaluate(() => document.getElementById('modal').contains(document.activeElement));

export async function tabMovesThroughHeader() {
  const { page, errors } = await open();
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true, 'starts on body');
  await page.keyboard.press('Tab');
  assert.equal(await active(page), 'projName', 'first Tab reaches the first header control');
  const seen = ['projName'];
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Tab'); seen.push(await active(page)); }
  assert.equal(seen.join(), 'projName,floor0,floor1,floor2,floor3', 'Tab walks on through the header');
  assert.equal(await page.evaluate(() => planner.state.view.mode), '2d', 'Tab does not change the view');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await active(page), 'floor2', 'Shift+Tab goes back');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function spaceActivatesFocusedButton() {
  const { page, errors } = await open();
  const g0 = await page.evaluate(() => planner.state.view.grid);
  await page.focus('[data-toggle="grid"]');
  await page.keyboard.press('Space');
  assert.equal(await page.evaluate(() => planner.state.view.grid), !g0, 'Space on Grid toggles the grid');
  assert.equal(await page.getAttribute('[data-toggle="grid"]', 'aria-pressed'), String(!g0), 'aria-pressed follows');
  // on a plain button the arrows and Delete still act on the selection
  const id = await page.evaluate(() => { const it = planner.floorItems()[0]; planner.state.sel = new Set([it.id]); planner.renderAll(); return it.id; });
  const xOf = () => page.evaluate(id => { const it = planner.layout().items.find(i => i.id === id); return it ? it.x : null; }, id);
  const x0 = await xOf();
  await page.focus('[data-toggle="grid"]');
  await page.keyboard.press('ArrowRight');
  assert.equal(await xOf(), x0 + 1, 'ArrowRight on a button nudges the piece');
  // on a tab and a menu item the arrows belong to the control
  await page.focus('[data-lib="mine"]');
  await page.keyboard.press('ArrowDown');
  assert.equal(await xOf(), x0 + 1, 'ArrowDown on a tab does not nudge');
  await page.click('#layoutBtn');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown');
  assert.equal(await xOf(), x0 + 1, 'arrows on a menu item do not nudge');
  await page.keyboard.press('Escape');
  await page.focus('[data-toggle="grid"]');
  await page.keyboard.press('Delete');
  assert.equal(await xOf(), null, 'Delete on a button removes the piece');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function backtickCyclesMode() {
  const { page, errors } = await open();
  const mode = () => page.evaluate(() => planner.state.view.mode);
  await page.keyboard.press('Backquote'); assert.equal(await mode(), 'split', 'plan → split');
  await page.keyboard.press('Backquote'); assert.equal(await mode(), '3d', 'split → 3D');
  await page.keyboard.press('Backquote'); assert.equal(await mode(), '2d', '3D → plan');
  await page.click('#helpBtn');
  const help = await page.textContent('#modalBody');
  assert(help.includes('`') && !help.includes('Tab cycles'), 'help lists the backtick');
  assert(help.includes('[') && help.includes(']'), 'help lists [ and ]');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function planIsFocusableAndCyclesPieces() {
  const { page, errors } = await open();
  assert.equal(await page.getAttribute('#plan', 'tabindex'), '0', 'plan is in the tab order');
  await page.focus('#plan');
  const outline = await page.evaluate(() => getComputedStyle(document.getElementById('plan')).outlineStyle);
  assert(outline !== 'none', 'visible focus outline on the plan');
  const ids = await page.evaluate(() => planner.floorItems().map(i => i.id));
  const sel = () => page.evaluate(() => [...planner.state.sel].join());
  await page.keyboard.press(']'); assert.equal(await sel(), ids[0], '] selects the first piece');
  await page.keyboard.press(']'); assert.equal(await sel(), ids[1], '] selects the next piece');
  await page.keyboard.press('['); assert.equal(await sel(), ids[0], '[ goes back');
  await page.keyboard.press('['); assert.equal(await sel(), ids[ids.length - 1], '[ wraps round');
  await page.keyboard.press(']'); assert.equal(await sel(), ids[0], '] wraps round');
  const pos = () => page.evaluate(() => { const it = planner.selectedItems()[0]; return [it.x, it.y]; });
  const p0 = await pos();
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown');
  assert.equal(JSON.stringify(await pos()), JSON.stringify([p0[0] + 1, p0[1] + 1]), 'arrows nudge with the plan focused');
  await page.keyboard.press('Delete');
  assert.equal(await page.evaluate(() => planner.floorItems().length), ids.length - 1, 'Delete on the plan removes the piece');
  await page.keyboard.press('Tab');
  assert(await page.evaluate(() => document.activeElement !== document.getElementById('plan')), 'Tab leaves the plan');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function exportDialogTrapsAndRestoresFocus() {
  const { page, errors } = await open();
  await page.focus('#exportBtn');
  await page.keyboard.press('Enter');
  assert.equal(await page.isVisible('#modal'), true, 'dialog open');
  assert.equal(await active(page), 'pdf', 'first control focused');
  assert.equal(await page.evaluate(() => document.getElementById('app').inert), true, 'app is inert');
  for (let i = 0; i < 20; i++) { await page.keyboard.press('Tab'); assert(await inModal(page), 'Tab stays in the dialog (' + i + ')'); }
  for (let i = 0; i < 20; i++) { await page.keyboard.press('Shift+Tab'); assert(await inModal(page), 'Shift+Tab stays in the dialog (' + i + ')'); }
  // wrap: from the close button (first) back to the last card and forward again
  await page.focus('#modalClose');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await active(page), 'reset', 'Shift+Tab wraps to the last control');
  await page.keyboard.press('Tab');
  assert.equal(await active(page), 'modalClose', 'Tab wraps to the first control');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#modal'), false, 'dialog closed');
  assert.equal(await active(page), 'exportBtn', 'focus back on the opener');
  assert.equal(await page.evaluate(() => document.getElementById('app').inert), false, 'app no longer inert');
  // the help dialog has no controls in its body: the dialog itself takes focus
  await page.focus('#helpBtn'); await page.keyboard.press('Enter');
  assert.equal(await active(page), 'modal', 'dialog itself focused');
  await page.click('#modalClose');
  assert.equal(await active(page), 'helpBtn', 'focus back on the help button');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function layoutMenuKeyboard() {
  const { page, errors } = await open();
  const id = await page.evaluate(() => { const it = planner.floorItems()[0]; planner.state.sel = new Set([it.id]); planner.renderAll(); return it.id; });
  await page.focus('#layoutBtn');
  await page.keyboard.press('Enter');
  assert.equal(await page.isVisible('#layoutMenu'), true, 'menu open');
  assert.equal(await page.getAttribute('#layoutBtn', 'aria-expanded'), 'true', 'expanded');
  const items = await page.evaluate(() => [...document.querySelectorAll('#layoutMenu [role=menuitem]')].map(b => b.dataset.layout || b.dataset.lact || 'c:' + b.dataset.compare));
  const cur = () => page.evaluate(() => { const b = document.activeElement; return b.dataset.layout || b.dataset.lact || 'c:' + b.dataset.compare; });
  assert.equal(await cur(), items[0], 'focus on the first item');
  await page.keyboard.press('ArrowDown'); assert.equal(await cur(), items[1], 'ArrowDown');
  await page.keyboard.press('ArrowUp'); assert.equal(await cur(), items[0], 'ArrowUp');
  await page.keyboard.press('ArrowUp'); assert.equal(await cur(), items[items.length - 1], 'ArrowUp wraps');
  await page.keyboard.press('Home'); assert.equal(await cur(), items[0], 'Home');
  await page.keyboard.press('End'); assert.equal(await cur(), items[items.length - 1], 'End');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#layoutMenu'), false, 'Escape closes the menu');
  assert.equal(await page.getAttribute('#layoutBtn', 'aria-expanded'), 'false', 'collapsed');
  assert.equal(await active(page), 'layoutBtn', 'focus back on the button');
  assert.equal(await page.evaluate(() => [...planner.state.sel].join()), id, 'selection kept');
  await page.click('#layoutBtn');
  assert.equal(await page.isVisible('#layoutMenu'), true, 'menu open again');
  await page.mouse.click(700, 500);
  assert.equal(await page.isVisible('#layoutMenu'), false, 'outside click closes it');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function drawersCloseWithEscapeScrimAndButton() {
  const { page, errors } = await open({ viewport: { width: 768, height: 1024 } });
  const state = () => page.evaluate(() => ({ left: document.getElementById('app').classList.contains('show-left'), right: document.getElementById('app').classList.contains('show-right'), scrim: !document.getElementById('scrim').hidden, el: document.getElementById('toggleLeft').getAttribute('aria-expanded'), er: document.getElementById('toggleRight').getAttribute('aria-expanded') }));
  assert.equal(JSON.stringify(await state()), JSON.stringify({ left: false, right: false, scrim: false, el: 'false', er: 'false' }), 'closed at start');
  await page.click('#toggleLeft');
  assert.equal(JSON.stringify(await state()), JSON.stringify({ left: true, right: false, scrim: true, el: 'true', er: 'false' }), 'library open with scrim');
  await page.keyboard.press('Escape');
  assert.equal(JSON.stringify(await state()), JSON.stringify({ left: false, right: false, scrim: false, el: 'false', er: 'false' }), 'Escape closes it');
  assert.equal(await active(page), 'toggleLeft', 'focus back on the toggle');
  await page.click('#toggleRight');
  assert.equal(JSON.stringify(await state()), JSON.stringify({ left: false, right: true, scrim: true, el: 'false', er: 'true' }), 'details open with scrim');
  await page.mouse.click(120, 500);   // on the scrim, clear of the right-hand drawer
  assert.equal(JSON.stringify(await state()), JSON.stringify({ left: false, right: false, scrim: false, el: 'false', er: 'false' }), 'scrim tap closes it');
  await page.click('#toggleLeft');
  assert.equal(await page.isVisible('#leftPanel [data-close-drawer]'), true, 'close button visible');
  await page.click('#leftPanel [data-close-drawer]');
  assert.equal((await state()).left, false, 'close button closes it');
  await page.click('#toggleRight');
  await page.click('#rightPanel [data-close-drawer]');
  assert.equal((await state()).right, false, 'details close button closes it');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function libraryTabsUseArrowKeys() {
  const { page, errors } = await open();
  const tabs = () => page.evaluate(() => [...document.querySelectorAll('[data-lib]')].map(b => `${b.dataset.lib}:${b.getAttribute('aria-selected')}:${b.tabIndex}`).join());
  assert.equal(await tabs(), 'mine:true:0,catalogue:false:-1', 'roving tabindex at start');
  await page.focus('[data-lib="mine"]');
  await page.keyboard.press('ArrowRight');
  assert.equal(await tabs(), 'mine:false:-1,catalogue:true:0', 'ArrowRight activates the next tab');
  assert.equal(await active(page), 'BUTTON', 'focus on a tab');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.lib), 'catalogue', 'focus moved with it');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.lib), 'mine', 'wraps round');
  await page.keyboard.press('End');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.lib), 'catalogue', 'End');
  await page.keyboard.press('Home');
  assert.equal(await tabs(), 'mine:true:0,catalogue:false:-1', 'Home activates the first tab');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.evaluate(() => document.querySelector('[data-lib="catalogue"]').getAttribute('aria-selected')), 'true', 'ArrowLeft wraps to the last tab');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function mouseAddThenArrowsNudge() {
  const { page, errors } = await open();
  await page.click('[data-lib="catalogue"]');
  await page.click('.card[data-ref="armchair"]');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.ref), 'armchair', 'focus stays on the card');
  const x0 = await page.evaluate(() => planner.selectedItems()[0].x);
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => planner.selectedItems()[0].x), x0 + 1, 'arrow nudges the new piece');
  const n = await page.evaluate(() => planner.floorItems().length);
  await page.keyboard.press('Delete');
  assert.equal(await page.evaluate(() => planner.floorItems().length), n - 1, 'Delete removes it');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function drawerSearchEscapeAndOpenerFallback() {
  const { page, errors } = await open({ viewport: { width: 768, height: 1024 } });
  await page.click('#toggleLeft');
  await page.click('#libSearch');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.getElementById('app').classList.contains('show-left')), false, 'one Escape leaves the field and closes the drawer');
  assert.equal(await active(page), 'toggleLeft', 'focus on the toggle');
  // the opener sits in a drawer that closed while the dialog was open
  await page.click('#toggleLeft');
  await page.click('#customBtn');
  await page.evaluate(() => document.getElementById('app').classList.remove('show-left'));
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.getElementById('leftPanel').inert), true, 'drawer closed and inert');
  assert.equal(await active(page), 'toggleLeft', 'focus falls back to the drawer toggle');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function landmarksAndPressedStates() {
  const { page, errors } = await open();
  assert.equal(await page.evaluate(() => { const h = document.querySelector('h1'); return h && h.textContent; }), await page.evaluate(() => planner.state.project.name), 'h1 carries the project name');
  assert.equal(await page.getAttribute('#minimap', 'role'), 'img', 'minimap role');
  const chips = () => page.evaluate(() => [...document.querySelectorAll('#libChips .chip')].map(c => c.getAttribute('aria-pressed')).join());
  assert.equal(await chips(), 'true,false,false,false', 'All pressed');
  await page.click('#libChips [data-chip="rugs"]');
  assert.equal(await chips(), 'false,false,false,true', 'Rugs pressed');
  assert.equal(errors.join('\n'), '', 'page errors');
}

/* WCAG contrast of each element's text against the background actually behind it: background
 * colours are composited up the ancestors, and opacity on the element or an ancestor fades the text. */
const MEASURE = () => {
  const parse = s => { const p = s.match(/[\d.]+/g).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const over = (top, bot) => { const a = top[3]; return [0, 1, 2].map(i => top[i] * a + bot[i] * (1 - a)).concat(1); };
  const lum = c => { const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = el => {
    const layers = []; let op = 1;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n); op *= +cs.opacity;
      const bg = parse(cs.backgroundColor); if (bg[3] > 0) layers.push(bg);
      if (bg[3] >= 1) break;
    }
    let bg = [255, 255, 255, 1]; for (const l of layers.reverse()) bg = over(l, bg);
    const fg = parse(getComputedStyle(el).color); fg[3] *= op;
    const L1 = lum(over(fg, bg)), L2 = lum(bg);
    return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
  };
  // a note of every kind on this floor, so every number chip is listed
  const l = planner.layout();
  if (!l.notes.some(n => n.f === planner.state.view.floor && n.kind === 'note')) l.notes.push({ id: 'nA11y', f: planner.state.view.floor, x: 300, y: 300, kind: 'note', text: 'Contrast check' });
  planner.state.sel.clear(); planner.state.selNote = null; planner.renderAll();
  // prefer a badge on a placed (spent) card, the faintest case; cards show short text with the full text as the title
  const badge = t => { const all = [...document.querySelectorAll('.card .badge')].filter(b => (b.title || b.textContent) === t); return all.find(b => b.closest('.spent')) || all[0]; };
  const pick = {
    '"0 left" pill': document.querySelector('.card.spent .qty.zero'),
    'Estimated from photo badge': badge('Estimated from photo'),
    'From order badge': badge('From order'),
    'Receipt, axes unclear badge': badge('Receipt, axes unclear'),
    'Manufacturer spec badge': badge('Manufacturer spec'),
    'Partly confirmed badge': badge('Partly confirmed'),
    'Placeholder size badge': badge('Placeholder size'),
    'size on a placed card': document.querySelector('.card.spent .cmeta'),
    'title of a placed card': document.querySelector('.card.spent .cname'),
    'inactive floor label': document.querySelector('#floors button[aria-pressed=false] small'),
    'hint': document.querySelector('.pfoot .hint'),
    'section caption': document.querySelector('#inspector h3'),
    'note chip keep': document.querySelector('.notecard .kind-keep'),
    'note chip compromise': document.querySelector('.notecard .kind-compromise'),
    'note chip unplaced': document.querySelector('.notecard .kind-unplaced'),
    'note chip note': document.querySelector('.notecard .kind-note'),
  };
  return Object.entries(pick).map(([k, el]) => [k, el ? +ratio(el).toFixed(2) : null]);
};

async function contrastIn(colorScheme) {
  const { page, errors } = await open({ colorScheme });
  const rows = await page.evaluate(MEASURE);
  const bad = rows.filter(([, r]) => r == null || r < 4.5);
  assert.equal(bad.map(([k, r]) => `${k} ${r}`).join('; '), '', `${colorScheme} contrast below 4.5:1 (or element missing)`);
  assert.equal(errors.join('\n'), '', 'page errors');
}
export async function contrastLight() { await contrastIn('light'); }
export async function contrastDark() { await contrastIn('dark'); }
