// Rendering efficiency (plan Task 7): the building is a handful of draw calls, pixel ratio 1 while the
// camera moves and full resolution (one sharpening render) once still, the shadow map redrawn only
// when the building changes or every 3 m walked, no rendering when idle, and no needless work per
// pointer move (placement of a hidden card, selection-box recompute, walking-grid rebuilds).
import { open, assert } from './helpers.mjs';

const settle = (page, ms = 400) => page.waitForTimeout(ms);
const frames = (page, n = 2) => page.evaluate(n => new Promise(r => { const f = k => k ? requestAnimationFrame(() => f(k - 1)) : r(); f(n); }), n);
const ratio = page => page.evaluate(() => planner.v3.renderer.getPixelRatio());
/* Wait (software GL draws a few frames a second at ratio 2) until the renderer is back at ratio 2. */
const sharpened = page => page.waitForFunction(() => planner.v3.renderer.getPixelRatio() === 2, null, { timeout: 6000 }).then(() => true, () => false);

/* Record the pixel ratio of every 3D render from now on in window.__renders. */
const recordRenders = page => page.evaluate(() => {
  const r = planner.v3.renderer;
  if (!r.__recording) { const render = r.render; r.render = function (...a) { window.__renders.push(this.getPixelRatio()); return render.apply(this, a); }; r.__recording = true; }
  window.__renders = [];
});
/* With the mouse button down at `from`, move the pointer by (dx, dy) over 800 ms, one step every frame.
 * (Playwright's mouse moves arrive a frame or more apart, and software GL frames at ratio 2 take
 * longer than the 200 ms still time; these pointer moves go to the 3D canvas from inside the page.) */
const dragEachFrame = (page, from, dx, dy) => page.evaluate(([from, dx, dy]) => new Promise(done => {
  const el = planner.v3.renderer.domElement, t0 = performance.now();
  const step = () => {
    const u = Math.min(1, (performance.now() - t0) / 800);
    el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: from.x + dx * u, clientY: from.y + dy * u }));
    if (u < 1) requestAnimationFrame(step); else done();
  };
  requestAnimationFrame(step);
}), [from, dx, dy]);
/* Screen point over an unlocked piece in the 3D view (a ray there hits that piece first), or null. */
const pieceOnScreen = page => page.evaluate(() => {
  const V = planner.v3, el = V.renderer.domElement, r = el.getBoundingClientRect(), ray = new THREE.Raycaster();
  V.camera.updateMatrixWorld();
  for (const g of V.furniture.children) {
    const it = planner.layout().items.find(i => i.id === g.userData.id); if (it.locked) continue;
    const p = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3()).project(V.camera);
    ray.setFromCamera(new THREE.Vector2(p.x, p.y), V.camera);
    const h = ray.intersectObjects(V.furniture.children, true).find(h => !h.object.userData.contact);
    let o = h && h.object; while (o && !o.userData.id) o = o.parent;
    if (o === g) return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height, id: it.id };
  }
  return null;
});

/* Draw calls of the building alone (furniture hidden) after one render of the current view. */
const buildingCalls = page => page.evaluate(() => {
  const V = planner.v3, r = V.renderer;
  V.furniture.visible = false; r.render(V.scene, V.camera);
  const calls = r.info.render.calls;
  V.furniture.visible = true; V.needRender = true;
  return calls;
});

// Measured: 39 building draw calls on the ground-floor overview before merging, 12 after. With the
// 3D realism parts (windows, doors, skirting, ceilings, daylight): 13 in the overview and 18 walking.
// The Ground fireplace's stone, insert and slate add three: 17 in the overview (14 before it), 18
// walking from the start as tested here (the fireplace out of view). The overview bound is 19, the
// measured 17 plus two; the walking bound is 18 plus about 30%. Both are well short of the unmerged 39.
const BUILDING_CALLS_MAX = 19, WALK_CALLS_MAX = 23;

// 1. The default ground-floor overview draws the building in a handful of calls; walls and floors are
//    still there to pick (a click on the floor hits the floor mesh at floor level).
export async function buildingIsAFewDrawCalls() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  assert.equal(await page.evaluate(() => planner.state.view.floor), 1, 'ground floor');
  const calls = await buildingCalls(page);
  assert(calls <= BUILDING_CALLS_MAX, `building draw calls ${calls} ≤ ${BUILDING_CALLS_MAX}`);
  // walking shows full-height walls, lintels and glazing: still a handful
  await page.click('#walkBtn'); await settle(page, 500);
  const walkCalls = await buildingCalls(page);
  assert(walkCalls <= WALK_CALLS_MAX, `walking: building draw calls ${walkCalls} ≤ ${WALK_CALLS_MAX}`);
  // a downward ray through a room hits the merged floor at floor level
  const hit = await page.evaluate(() => {
    const V = planner.v3, f = planner.state.view.floor, L = planner.plan[f].labels.find(l => l.dims), o = planner.plan[f].origin;
    const ray = new THREE.Raycaster(new THREE.Vector3((o[0] + L.x) / 100, 5, (o[1] + L.y) / 100), new THREE.Vector3(0, -1, 0));
    const h = ray.intersectObject(V.building, true)[0];
    return h && { y: h.point.y, merged: !!h.object.userData.merged };
  });
  assert(hit && Math.abs(hit.y) < 0.01, 'a ray down through the main room hits the floor at level 0: ' + JSON.stringify(hit));
  assert(hit.merged, 'the floor hit is a merged building mesh');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. Pixel ratio 1 while walking (keys), looking round and dragging a piece; min(devicePixelRatio, 2)
//    after 200 ms still, with one sharpening render and then no rendering while idle.
export async function pixelRatioFollowsMotion() {
  const { page, errors } = await open({ device: { deviceScaleFactor: 2 } });
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  assert.equal(await ratio(page), 2, 'full resolution when still');
  await page.click('#walkBtn');
  assert(await sharpened(page), 'full resolution once the walk has started');
  await settle(page, 600);
  // every render from the first motion on, in order: 1s while moving, then exactly one 2 (the
  // sharpening render) and nothing after it (idle)
  const gesture = async (what, move, end) => {
    await recordRenders(page);
    await move(); await end();
    assert(await sharpened(page), `${what}: pixel ratio restored once still`);
    await settle(page, 800);
    // (a press that selects a piece renders that before anything moves)
    const all = await page.evaluate(() => window.__renders), rs = all.slice(Math.max(0, all.indexOf(1)));
    assert(rs.length >= 2 && rs[0] === 1 && rs[rs.length - 1] === 2 && rs.indexOf(2) === rs.length - 1, `${what}: renders at ${all.join()} (ratio 1 while moving, one sharpening render, then idle)`);
    assert.equal(await page.evaluate(() => { const el = planner.v3.renderer.domElement; return el.width / el.clientWidth; }), 2, `${what}: the canvas is back at full resolution`);
  };
  await gesture('walking on the keys', async () => { await page.keyboard.down('d'); await settle(page, 800); }, () => page.keyboard.up('d'));
  const mid = await page.evaluate(() => { const r = planner.v3.renderer.domElement.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.move(mid.x, mid.y);
  await gesture('looking round', async () => { await page.mouse.down(); await dragEachFrame(page, mid, 60, 0); }, () => page.mouse.up());
  // dragging a piece on the floor (walk off)
  await page.click('#walkBtn'); await settle(page, 900);
  const at = await pieceOnScreen(page);
  assert(at, 'a piece to drag in 3D');
  await page.mouse.move(at.x, at.y);
  await gesture('dragging a piece', async () => { await page.mouse.down(); await dragEachFrame(page, at, 40, 15); }, () => page.mouse.up());
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3. The shadow map is not redrawn every frame: only when the building changes, and every 3 m walked.
export async function shadowMapUpdatesOnlyWhenNeeded() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  await page.evaluate(() => {
    const sm = planner.v3.renderer.shadowMap, render = sm.render;
    window.__shadowDraws = 0;
    sm.render = function (...a) { if (this.enabled && (this.autoUpdate || this.needsUpdate)) window.__shadowDraws++; return render.apply(this, a); };
  });
  const draws = () => page.evaluate(() => window.__shadowDraws);
  assert.equal(await page.evaluate(() => planner.v3.renderer.shadowMap.autoUpdate), false, 'shadow map autoUpdate off');
  // orbiting re-renders the view but not the shadow map
  await page.evaluate(() => { const V = planner.v3; V.camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.3); V.controls.update(); V.needRender = true; });
  await settle(page, 400);
  assert.equal(await draws(), 0, 'no shadow redraw for a camera move');
  // a building change (Cutaway off) redraws it once
  await page.click('#cutawayBtn'); await settle(page, 500);
  assert.equal(await draws(), 1, 'one shadow redraw after the building changed');
  // walking: one redraw per 3 m walked, none for turning
  await page.click('#walkBtn'); await settle(page, 600);
  const start = await draws();
  const walked = await page.evaluate(async () => {
    const V = planner.v3, next = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const counts = [];
    for (let i = 1; i <= 14; i++) { V.wp = { x: V.wp.x + (i % 2 ? 50 : -50), y: V.wp.y }; V.placeWalker(); await next(); counts.push(window.__shadowDraws); }
    for (let i = 0; i < 4; i++) { V.yaw += 0.5; V.placeWalker(); await next(); }
    counts.push(window.__shadowDraws);
    return counts;
  });
  const by = k => walked[k - 1] - start;
  assert.equal(by(5), 0, 'no redraw before 3 m walked: ' + walked.join());
  assert.equal(by(6), 1, 'a redraw at 3 m walked: ' + walked.join());
  assert.equal(by(12), 2, 'another at 6 m: ' + walked.join());
  assert.equal(walked[14] - start, 2, 'turning does not redraw: ' + walked.join());
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 4. Dragging a piece in 3D moves its selection box with it without recomputing bounding boxes.
export async function dragDoesNotRecomputeBounds() {
  const { page, errors } = await open();
  await page.click('[data-mode="3d"]'); await settle(page, 900);
  const at = await pieceOnScreen(page);
  assert(at, 'a piece to drag in 3D');
  await page.mouse.move(at.x, at.y); await page.mouse.down(); await frames(page);
  await page.mouse.move(at.x + 4, at.y + 2); await frames(page);
  await page.evaluate(() => {
    window.__bounds = 0;
    const c = THREE.BufferGeometry.prototype.computeBoundingBox;
    THREE.BufferGeometry.prototype.computeBoundingBox = function () { window.__bounds++; return c.call(this); };
  });
  const box0 = await page.evaluate(() => planner.v3.selBox.box.getCenter(new THREE.Vector3()).toArray());
  await page.mouse.move(at.x + 60, at.y + 20, { steps: 8 }); await frames(page);
  const r = await page.evaluate(id => {
    const V = planner.v3, g = V.furniture.children.find(g => g.userData.id === id);
    const want = new THREE.Box3(); g.updateWorldMatrix(true, true);
    g.traverse(o => { if (o.isMesh && !o.userData.contact) want.union(new THREE.Box3().setFromObject(o)); });
    const have = V.selBox.box;
    return { bounds: window.__bounds, off: Math.max(have.min.distanceTo(want.min), have.max.distanceTo(want.max)), c: have.getCenter(new THREE.Vector3()).toArray() };
  }, at.id);
  await page.mouse.up();
  assert.equal(r.bounds, 0, 'no bounding boxes recomputed while dragging');
  assert(Math.hypot(r.c[0] - box0[0], r.c[2] - box0[2]) > 0.05, 'the selection box moved with the piece');
  assert(r.off < 1e-4, 'the selection box still fits the piece: off by ' + r.off);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 5. The walking grid is built once per floor and layout state, not per frame, and it follows edits.
export async function walkableIsCached() {
  const { page, errors } = await open();
  await page.click('#walkBtn'); await settle(page, 600);
  const r = await page.evaluate(async () => {
    const V = planner.v3, f = planner.state.view.floor, next = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const a = V.floorWalk(f), same = V.floorWalk(f) === a;
    // a solid piece moved onto a clear spot: the cached grid sees it after the edit
    const it = planner.floorItems().find(i => !i.locked && !V.isRug(i) && i.h !== 0);
    const spot = { x: V.wp.x, y: V.wp.y };
    const before = a.canStand(spot.x, spot.y, 28);
    it.x = spot.x; it.y = spot.y; planner.renderAll(); await next();
    const b = V.floorWalk(f);
    return { same, before, after: b.canStand(spot.x, spot.y, 28), fresh: b !== a };
  });
  assert(r.same, 'the same walking grid while nothing changes');
  assert(r.before, 'the walker stands clear before the edit');
  assert(r.fresh && !r.after, 'an edit drops the cached grid, and the moved piece now blocks');
  await page.keyboard.press('Escape'); await page.keyboard.press('3'); await settle(page, 300);
  const other = await page.evaluate(() => planner.v3.floorWalk(planner.state.view.floor).w === planner.plan[planner.state.view.floor].w);
  assert(other, 'a floor change gives that floor\'s grid');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 6. While the selection card is out of the way (a piece being dragged on the plan), it is not placed.
export async function hiddenCardIsNotPlaced() {
  const { page, errors } = await open();
  await page.click('[data-mode="2d"]'); await settle(page, 500);
  const at = await page.evaluate(() => {
    const it = planner.floorItems().find(i => !i.locked && !planner.v3.isRug(i)), r = document.getElementById('plan').getBoundingClientRect(), c = planner.cam;
    return { x: r.left + (it.x - c.x) * c.s, y: r.top + (it.y - c.y) * c.s };
  });
  await page.mouse.move(at.x, at.y); await page.mouse.down();
  await page.mouse.move(at.x + 10, at.y + 4, { steps: 2 });
  assert(await page.evaluate(() => document.getElementById('inspector').classList.contains('busy')), 'card is out of the way while dragging');
  await page.evaluate(() => {
    window.__placements = 0;
    const q = Element.prototype.querySelectorAll;
    Element.prototype.querySelectorAll = function (s) { if (s === '[data-card-avoid]') window.__placements++; return q.call(this, s); };
  });
  await page.mouse.move(at.x + 60, at.y + 20, { steps: 6 });
  const n = await page.evaluate(() => window.__placements);
  await page.mouse.up(); await settle(page, 200);
  assert.equal(n, 0, 'no card placement while it is hidden');
  const card = await page.evaluate(() => { const c = document.getElementById('inspector'); return { busy: c.classList.contains('busy'), hidden: c.hidden, left: c.style.left }; });
  assert(!card.busy && !card.hidden && card.left, 'the card is back (and placed) after the drop: ' + JSON.stringify(card));
  assert.equal(errors.join('\n'), '', 'page errors');
}
