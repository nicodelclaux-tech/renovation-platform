// End-to-end smoke: boot, library, drag, rotate, undo/redo, measure, note, palette, exports.
import { open, assert } from './helpers.mjs';

const planRect = page => page.evaluate(() => { const r = document.getElementById('plan').getBoundingClientRect(); return { x: r.left, y: r.top }; });

export async function bootsWithoutErrors() {
  const { page, errors } = await open();
  await page.waitForTimeout(500);
  assert(await page.evaluate(() => planner.layout().items.length > 0), 'default layout has items');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function editingFlow() {
  const { page, errors } = await open();
  await page.keyboard.press('2');
  await page.click('[data-lib="catalogue"]');
  await page.fill('#libSearch', 'armchair');
  const n0 = await page.evaluate(() => planner.floorItems().length);
  await page.click('.card[data-ref="armchair"]');
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => planner.floorItems().length), n0 + 1, 'item added');
  assert.equal(await page.evaluate(() => planner.state.sel.size), 1, 'new item selected');

  // drag
  const box = await page.evaluate(() => { const it = planner.selectedItems()[0]; const r = document.getElementById('plan').getBoundingClientRect(); return { x: r.left + (it.x - planner.cam.x) * planner.cam.s, y: r.top + (it.y - planner.cam.y) * planner.cam.s, ix: it.x, iy: it.y }; });
  await page.mouse.move(box.x, box.y); await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 40, { steps: 8 }); await page.mouse.up();
  const moved = await page.evaluate(() => { const it = planner.selectedItems()[0]; return [it.x, it.y]; });
  assert(moved[0] !== box.ix || moved[1] !== box.iy, 'item moved by drag');

  // rotate, undo twice, redo once
  const rot0 = await page.evaluate(() => planner.selectedItems()[0].rot);
  await page.keyboard.press('r');
  const rot1 = await page.evaluate(() => planner.selectedItems()[0].rot);
  assert(rot1 !== rot0, 'R rotates');
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  assert.equal(JSON.stringify(await page.evaluate(() => { const it = planner.selectedItems()[0]; return [it.x, it.y, it.rot]; })), JSON.stringify([box.ix, box.iy, rot0]), 'two undos restore position and rotation');
  await page.keyboard.press('Control+Shift+z');
  assert.equal(JSON.stringify(await page.evaluate(() => { const it = planner.selectedItems()[0]; return [it.x, it.y]; })), JSON.stringify(moved), 'redo re-applies the move');

  // measure
  const r = await planRect(page);
  const m0 = await page.evaluate(() => planner.layout().measures.length);
  await page.keyboard.press('m');
  await page.mouse.move(r.x + 500, r.y + 300); await page.mouse.down();
  await page.mouse.move(r.x + 500, r.y + 600, { steps: 5 }); await page.mouse.up();
  assert.equal(await page.evaluate(() => planner.layout().measures.length), m0 + 1, 'measure added');

  // note with typed text
  await page.keyboard.press('Escape'); await page.keyboard.press('n');
  await page.mouse.click(r.x + 450, r.y + 500);
  await page.keyboard.type('Check radiator here');
  await page.locator('#noteText').blur();
  assert.equal(await page.evaluate(() => planner.layout().notes.filter(n => n.f === 1).map(n => n.text).slice(-1)[0]), 'Check radiator here', 'note text');

  // palette toggles grid
  const g0 = await page.evaluate(() => planner.state.view.grid);
  await page.keyboard.press('Control+k'); await page.keyboard.type('grid'); await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => planner.state.view.grid), !g0, 'palette toggled grid');
  assert.equal(errors.join('\n'), '', 'page errors');
}

export async function everyExportDownloads() {
  const { page, errors } = await open();
  const dl = async id => {
    await page.click('#exportBtn');
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click(`[data-ex="${id}"]`)]);
    const path = await d.path();
    assert(path && d.suggestedFilename(), `${id} produced a download`);
    const { statSync } = await import('node:fs');
    assert(statSync(path).size > 0, `${id} download is not empty`);
  };
  for (const id of ['png', 'svg', 'csv', 'json', 'pdf']) await dl(id);
  await page.click('[data-mode="3d"]'); await page.waitForTimeout(1500);
  await dl('glb'); await dl('shot');
  assert.equal(errors.join('\n'), '', 'page errors');
}
