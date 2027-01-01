// Owned pieces added from the December photo set: each one appears in "Mine", places on the plan, and draws in 3D.
import { open, assert } from './helpers.mjs';

const NEW = ['my:moonconsole', 'my:slabconsole', 'my:trestle', 'my:boxshelf', 'my:roundtable', 'my:tubchair',
  'my:lounge', 'my:taupesofa', 'my:nest', 'my:plaster', 'my:magrack', 'my:pouffe', 'my:sagebench',
  'my:roundrug', 'my:ebike'];

export async function photoPiecesPlaceAndRender() {
  const { page, errors } = await open();
  await page.keyboard.press('2');
  await page.click('[data-lib="mine"]');
  for (const ref of NEW) {
    const card = page.locator(`.card[data-ref="${ref}"]`);
    assert.equal(await card.count(), 1, `${ref} card in Mine`);
    assert.equal(await card.locator('.srcdot').getAttribute('title'), 'Size: Estimated from photo', `${ref} marked as estimated`);
    const n0 = await page.evaluate(() => planner.floorItems().length);
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => planner.floorItems().length), n0 + 1, `${ref} added to the plan`);
  }
  await page.click('[data-mode="3d"]');
  await page.waitForTimeout(900);
  const drawn = await page.evaluate(() => planner.v3.scene.children.length > 0);
  assert(drawn, '3D scene built');
  assert.equal(errors.length, 0, `no page errors: ${errors.join(" | ")}`);
}

