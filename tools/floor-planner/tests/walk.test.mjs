// Walking (Task 6): collision with walls and solid pieces, drag to look, click to walk along a route,
// the plan's walker marker (live, draggable, turnable), room names as targets, keys and fields,
// full-height walls while walking, and floor changes while walking.
import { open, assert, openCardMore } from './helpers.mjs';

const settle = (page, ms = 400) => page.waitForTimeout(ms);
const R = 28;   // body radius, cm

/* Start walking in Split view (the default layout) on floor f. */
async function walking(f = 1) {
  const h = await open();
  const { page } = h;
  if (f !== 1) await page.keyboard.press(String(f + 1));
  await page.click('#walkBtn'); await settle(page, 500);
  assert(await page.evaluate(() => planner.v3.walk), 'walking');
  return h;
}
const state = page => page.evaluate(() => { const V = planner.v3; return { x: V.wp.x, y: V.wp.y, yaw: V.yaw, pitch: V.pitch, eye: V.eye, glide: !!V.glide }; });
/* Stand at plan (x, y) looking along yaw. */
const pose = (page, x, y, yaw, pitch = 0) => page.evaluate(([x, y, yaw, pitch]) => {
  const V = planner.v3; V.wp = { x, y }; V.yaw = yaw; V.pitch = pitch; V.placeWalker();
}, [x, y, yaw, pitch]);
/* Sample the walker's plan position every frame until the glide ends (or `ms` pass). */
const followGlide = (page, ms = 7000) => page.evaluate(ms => new Promise(res => {
  const V = planner.v3, pts = [], t0 = performance.now();
  const tick = () => { pts.push({ ...V.wp }); if (!V.glide || performance.now() - t0 > ms) res({ pts, done: !V.glide }); else requestAnimationFrame(tick); };
  tick();
}), ms);
/* The sampled points (a path) that are closer than 15 cm to a wall, window or joinery, or whose step
 * from the previous point crosses one (the walker squeezes through narrow doorways with 16 cm). */
const allClear = (page, pts) => page.evaluate(pts => {
  const f = planner.state.view.floor, wk = planner.v3.walkable(f);
  return pts.filter((p, i) => {
    if (!wk.canStand(p.x, p.y, 15, false)) return true;
    const q = pts[i - 1]; if (!q) return false;
    const n = Math.ceil(Math.hypot(p.x - q.x, p.y - q.y) / 2);
    for (let k = 1; k < n; k++) if (!wk.canStand(q.x + (p.x - q.x) * k / n, q.y + (p.y - q.y) * k / n, 0, false)) return true;
    return false;
  });
}, pts);
const pointInPoly = (x, y, p) => { let r = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) r = !r; return r; };
/* Screen point of a plan point on the plan pane. */
const planScreen = (page, x, y) => page.evaluate(([x, y]) => { const r = document.getElementById('plan').getBoundingClientRect(), c = planner.cam; return { x: r.left + (x - c.x) * c.s, y: r.top + (y - c.y) * c.s }; }, [x, y]);
/* Screen point of a world point on the 3D canvas, or null when behind the camera / off screen. */
const viewScreen = (page, w) => page.evaluate(w => {
  const V = planner.v3, el = V.renderer.domElement, r = el.getBoundingClientRect();
  V.camera.updateMatrixWorld();
  const p = new THREE.Vector3(...w).project(V.camera);
  if (p.z > 1 || Math.abs(p.x) > 0.95 || Math.abs(p.y) > 0.95) return null;
  return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
}, w);
const planToWorld = (page, x, y, up = 0) => page.evaluate(([x, y, up]) => { const f = planner.state.view.floor, o = planner.plan[f].origin; return [(o[0] + x) / 100, planner.v3.floorElev(f) + up, (o[1] + y) / 100]; }, [x, y, up]);

// 1. Walls block: walking straight at a wall stops a body radius short of it, then slides along it;
//    the walker never ends inside a wall. W/S and the arrows move, ← → turn, Q/E change eye height.
export async function wallsBlockWalking() {
  const { page, errors } = await walking();
  // a spot near the start squarely facing a wall 0.8–2.5 m ahead, the body clear all the way (no piece beside
  // the way) and no door opening there
  const probe = await page.evaluate(() => {
    const V = planner.v3, f = planner.state.view.floor, wk = V.walkable(f), s = V.wp;
    for (let ring = 0; ring < 400; ring += 20) for (let j = 0; j < Math.max(1, ring / 5); j++) {
      const b = j / Math.max(1, ring / 5) * Math.PI * 2, p = { x: s.x + Math.cos(b) * ring, y: s.y + Math.sin(b) * ring };
      if (!wk.canStand(p.x, p.y, 28)) continue;
      // along an axis, so sliding along the wall (axis by axis) adds nothing in that direction
      for (let i = 0; i < 4; i++) {
        const a = i / 4 * Math.PI * 2, dx = Math.round(Math.cos(a)), dy = Math.round(Math.sin(a));
        let d = 0; while (d < 250 && wk.canStand(p.x + dx * d, p.y + dy * d, 0, false)) d += 1;
        if (d >= 250 || d < 80) continue;
        let ok = true; for (let t = 0; t < d - 32; t += 5) if (!wk.canStand(p.x + dx * t, p.y + dy * t, 28)) ok = false;
        // a plain wall: nothing passable 40 cm either side of the hit point
        for (const side of [-40, 40]) if (wk.canStand(p.x + dx * (d + 20) - dy * side, p.y + dy * (d + 20) + dx * side, 0, false)) ok = false;
        // and no door gap within 80 cm of where it should stop (doorways let the walker squeeze)
        const hx = p.x + dx * (d - 28), hy = p.y + dy * (d - 28);
        if (planner.plan[f].gaps.some(([x, y, w, h]) => Math.hypot(Math.max(x - hx, 0, hx - x - w), Math.max(y - hy, 0, hy - y - h)) < 80)) ok = false;
        if (ok) return { p, d, a, yaw: Math.atan2(-dx, -dy) };
      }
    }
    return null;
  });
  assert(probe, 'a wall ahead of a spot near the start');
  const s0 = probe.p;
  await pose(page, s0.x, s0.y, probe.yaw);
  await page.locator('#view3d').focus();
  await page.keyboard.down('w'); await settle(page, 3500); await page.keyboard.up('w'); await settle(page, 400);
  const s1 = await state(page);
  const along = (s1.x - s0.x) * Math.cos(probe.a) + (s1.y - s0.y) * Math.sin(probe.a);
  assert(along > probe.d - R - 30, `walked up to the wall: ${along.toFixed(0)} of ${probe.d} cm`);
  assert(along < probe.d - R + 2, `stopped a body radius short of the wall: ${along.toFixed(0)} cm, wall at ${probe.d} cm`);
  assert(await page.evaluate(p => planner.v3.walkable(planner.state.view.floor).canStand(p.x, p.y, 28), s1), 'where the walker fits');
  // backwards, turning and eye height
  await page.keyboard.down('s'); await settle(page, 600); await page.keyboard.up('s'); await settle(page, 300);
  const s2 = await state(page);
  assert((s2.x - s1.x) * Math.cos(probe.a) + (s2.y - s1.y) * Math.sin(probe.a) < -5, 'S walks back');
  await page.keyboard.down('ArrowLeft'); await settle(page, 600); await page.keyboard.up('ArrowLeft'); await settle(page, 300);
  const s3 = await state(page);
  assert(s3.yaw - s2.yaw > 0.2, `← turns left: ${(s3.yaw - s2.yaw).toFixed(2)} rad`);
  await page.keyboard.down('e'); await settle(page, 800); await page.keyboard.up('e'); await settle(page, 300);
  const s4 = await state(page);
  assert(s4.eye > 1.65 && s4.eye <= 2.2, `E lifts the eye: ${s4.eye.toFixed(2)} m`);
  const cam = await page.evaluate(() => planner.v3.camera.position.y - planner.v3.floorElev(planner.state.view.floor));
  assert(Math.abs(cam - s4.eye) < 1e-6, 'the camera is at the eye height');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2. Solid pieces block and rugs do not; a walker moved into a piece can walk out of it.
export async function piecesBlockRugsDoNot() {
  const { page, errors } = await walking();
  const r = await page.evaluate(() => {
    const V = planner.v3, f = planner.state.view.floor, wk = V.walkable(f), items = planner.floorItems(f);
    const rug = items.find(i => V.isRug(i)), sofa = items.find(i => /sofa/i.test(i.name || i.ref));
    return { sofa: !!sofa && wk.canStand(sofa.x, sofa.y, 28), sofaNoPieces: !!sofa && wk.canStand(sofa.x, sofa.y, 0, false),
      // somewhere on the rug, clear of the pieces standing on it, the walker fits
      rug: !!rug, rugFree: !!rug && (() => {
        const a = rug.rot * Math.PI / 180;
        for (let u = -0.45; u <= 0.45; u += 0.05) for (let v = -0.45; v <= 0.45; v += 0.05) {
          const lx = u * rug.w, ly = v * rug.d;
          if (wk.canStand(rug.x + lx * Math.cos(a) - ly * Math.sin(a), rug.y + lx * Math.sin(a) + ly * Math.cos(a), 28)) return true;
        }
        return false;
      })(),
      escape: !!sofa && (() => { const to = wk.move({ x: sofa.x, y: sofa.y }, { x: sofa.x + 3, y: sofa.y }, 28); return to.x !== sofa.x; })() };
  });
  assert(!r.sofa, 'a sofa blocks');
  assert(r.sofaNoPieces, '(the sofa stands on open floor)');
  assert(r.rug && r.rugFree, 'a rug does not block');
  assert(r.escape, 'a walker inside a piece may walk out of it');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 2b. Only door openings let the walker squeeze through: a 40 cm gap between two solid pieces in
//     open floor blocks (keys and routes go round), while the narrow splayed doorway from the
//     reception room to the hall stays passable.
export async function gapBetweenPiecesBlocks() {
  const { page, errors } = await walking();
  // an empty ground floor but for two 1.2 m cabinets side by side, 40 cm apart
  await page.evaluate(() => {
    const L = planner.layout(), f = planner.state.view.floor;
    L.items = L.items.filter(i => i.f !== f);
    for (const x of [160, 320]) L.items.push({ id: 'gap' + x, ref: 'box', f, x, y: 1030, w: 120, d: 60, h: 90, rot: 0 });
  });
  const r = await page.evaluate(() => {
    const V = planner.v3, f = planner.state.view.floor, wk = V.walkable(f);
    const path = V.walkRoute(wk, { x: 240, y: 920 }, { x: 240, y: 1150 });
    let through = 0;
    if (path) for (let i = 1; i < path.length; i++) for (let k = 0; k <= 40; k++) {
      const p = path[i - 1], q = path[i], x = p.x + (q.x - p.x) * k / 40, y = p.y + (q.y - p.y) * k / 40;
      if (x > 220 && x < 260 && y > 1000 && y < 1060) through++;
    }
    return { solid: planner.layout().items.filter(i => i.id.startsWith('gap')).length, mid: wk.canStand(240, 1030, 28), sides: wk.canStand(240, 920, 28) && wk.canStand(240, 1150, 28), path: !!path, through };
  });
  assert(r.sides, '(both ends are open floor)');
  assert(!r.mid, 'the walker does not fit in the gap between the pieces');
  assert(r.path && r.through === 0, `the route goes round the pieces, not between them (${r.through} points in the gap)`);
  // walking straight at the gap stops in front of it
  await pose(page, 240, 930, Math.PI);
  await page.locator('#view3d').focus();
  await page.keyboard.down('w'); await settle(page, 2500); await page.keyboard.up('w'); await settle(page, 300);
  const s = await state(page);
  // (it may come up until the pieces' corners, 20 cm either side, are a body radius away)
  assert(s.y < 1000 - Math.sqrt(28 * 28 - 20 * 20) + 1 && s.y > 940, `W stops in front of the gap: y ${s.y.toFixed(0)}`);
  // the doorway to the hall (about 61 cm across its splay, narrower than the body) is passable
  const hall = await page.evaluate(() => {
    const V = planner.v3, f = planner.state.view.floor, li = planner.plan[f].labels.findIndex(l => l.n === 'Hall');
    return !!V.walkRoute(V.walkable(f), { x: 240, y: 920 }, V.roomViewpoint(f, li));
  });
  assert(hall, 'the narrow doorway to the hall stays passable');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 3. Drag to look: 0.0035 rad per pixel, pitch limited to ±1.3; the walker stays put.
export async function dragToLook() {
  const { page, errors } = await walking();
  const box = await page.locator('#view3d canvas').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const a = await state(page);
  await page.mouse.move(cx, cy); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(cx + i * 10, cy + i * 4);
  await page.mouse.up(); await settle(page, 200);
  const b = await state(page);
  assert(Math.abs((a.yaw - b.yaw) - 100 * 0.0035) < 0.01, `yaw turned right by 0.35 rad: ${(a.yaw - b.yaw).toFixed(3)}`);
  assert(Math.abs((a.pitch - b.pitch) - 40 * 0.0035) < 0.01, `pitch down by 0.14 rad: ${(a.pitch - b.pitch).toFixed(3)}`);
  assert(Math.hypot(b.x - a.x, b.y - a.y) < 0.01 && !b.glide, 'a drag does not walk');
  await page.mouse.move(cx, cy - 200); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(cx, cy - 200 + i * 80);
  await page.mouse.up();
  assert(Math.abs((await state(page)).pitch + 1.3) < 1e-9, 'pitch stops at -1.3');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 4. Click to walk in 3D: a click (≤ 4 px) on the floor glides there, facing the way it goes, and
//    ends at the clicked point; a click on a piece selects it instead; a key stops a glide.
export async function clickToWalk() {
  const { page, errors } = await walking();
  // look slightly down along the longest open line from the start
  const s0 = await state(page);
  const tgt = await page.evaluate(() => {
    const V = planner.v3, f = planner.state.view.floor, wk = V.walkable(f), p = V.wp, dx = -Math.sin(V.yaw), dy = -Math.cos(V.yaw);
    let d = 60; while (d < 400 && wk.canStand(p.x + dx * (d + 5), p.y + dy * (d + 5), 28)) d += 5;
    return { x: p.x + dx * d * 0.6, y: p.y + dy * d * 0.6, pitch: -Math.atan(V.eye * 100 / (d * 0.6)) };
  });
  await pose(page, s0.x, s0.y, s0.yaw, tgt.pitch); await settle(page, 200);
  const at = await viewScreen(page, await planToWorld(page, tgt.x, tgt.y));
  assert(at, 'target on screen');
  await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x + 2, at.y + 1); await page.mouse.up();
  const g = await followGlide(page);
  assert(g.done, 'the glide ends');
  const end = g.pts[g.pts.length - 1];
  assert(Math.hypot(end.x - tgt.x, end.y - tgt.y) < 10, `ends at the clicked point: ${end.x.toFixed(0)},${end.y.toFixed(0)} vs ${tgt.x.toFixed(0)},${tgt.y.toFixed(0)}`);
  assert(g.pts.length > 3, 'glided over several frames');
  assert.equal((await allClear(page, g.pts)).length, 0, 'clear of walls all the way');
  // a key cancels a glide at once
  await pose(page, s0.x, s0.y, s0.yaw, tgt.pitch); await settle(page, 200);
  await page.mouse.click(at.x, at.y); await settle(page, 150);
  assert((await state(page)).glide, 'gliding again');
  await page.keyboard.press('x');
  assert(!(await state(page)).glide, 'a key stops the glide');
  // a click on a solid piece selects it and does not walk
  const piece = await page.evaluate(() => {
    const V = planner.v3, f = planner.state.view.floor, wk = V.walkable(f);
    return planner.floorItems(f).filter(i => !V.isRug(i) && i.w > 60).map(i => ({ id: i.id, x: i.x, y: i.y, h: (i.h || 40) / 100 }))[0];
  });
  // stand 1.5 m from it (wherever the walker fits) and look at it
  const stand = await page.evaluate(p => {
    const V = planner.v3, wk = V.walkable(planner.state.view.floor);
    for (let d = 120; d < 300; d += 10) for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d; if (wk.canStand(x, y, 28)) return { x, y, yaw: Math.atan2(-(p.x - x), -(p.y - y)) }; }
    return null;
  }, piece);
  assert(stand, 'a place to stand near the piece');
  await pose(page, stand.x, stand.y, stand.yaw, -0.6); await settle(page, 200);
  const ps = await viewScreen(page, await planToWorld(page, piece.x, piece.y, piece.h * 0.6));
  await page.mouse.click(ps.x, ps.y); await settle(page, 300);
  const sel = await page.evaluate(() => [...planner.state.sel]);
  assert.equal(sel.join(), piece.id, 'the clicked piece is selected');
  assert(!(await state(page)).glide, 'and the walker stays');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 5. Routes go round walls, through doorways: clicking a room's name on the plan while walking
//    glides to that room along a route that never crosses a wall, though the straight line does.
export async function routeNeverCrossesWall() {
  const { page, errors } = await walking();
  const hall = await page.evaluate(() => { const f = planner.state.view.floor, li = planner.plan[f].labels.findIndex(l => l.n === 'Hall'); return { li, vp: planner.v3.roomViewpoint(f, li), poly: planner.v3.roomList(f).find(r => r.i === li).poly }; });
  const s0 = await state(page);
  const straight = await page.evaluate(([a, b]) => {
    const wk = planner.v3.walkable(planner.state.view.floor);
    for (let k = 0; k <= 100; k++) if (!wk.canStand(a.x + (b.x - a.x) * k / 100, a.y + (b.y - a.y) * k / 100, 0, false)) return true;
    return false;
  }, [s0, hall.vp]);
  assert(straight, 'a wall lies between the start and the hall');
  const el = page.locator(`#lyLabels [data-room="${hall.li}"]`);
  await el.click();
  const g = await followGlide(page);
  assert(g.done, 'the glide ends');
  const end = g.pts[g.pts.length - 1];
  const step = Math.max(...g.pts.slice(1).map((p, i) => Math.hypot(p.x - g.pts[i].x, p.y - g.pts[i].y)));
  assert(g.pts.length > 5 && step < 80, `it glides there, no jump (${g.pts.length} samples, longest step ${step.toFixed(0)} cm)`);
  assert(pointInPoly(end.x, end.y, hall.poly), `ends in the hall: ${end.x.toFixed(0)}, ${end.y.toFixed(0)}`);
  assert(Math.hypot(end.x - hall.vp.x, end.y - hall.vp.y) < 46, 'at its viewpoint');
  assert.equal((await allClear(page, g.pts)).length, 0, 'no sample of the glide is in or at a wall');
  assert(Math.abs(Math.sin(((await state(page)).yaw - hall.vp.yaw) / 2)) < 0.02, 'turned to the viewpoint\'s view');
  // the route itself keeps the clearance between its points too
  const gap = await page.evaluate(([a, b]) => {
    const V = planner.v3, wk = V.walkable(planner.state.view.floor), path = V.walkRoute(wk, a, b);
    // every 5 cm along it the walker fits (by its own rule, pieces included)
    let bad = 0; for (let i = 1; i < path.length; i++) { const p = path[i - 1], q = path[i], n = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 5); for (let k = 0; k <= n; k++) if (!wk.canStand(p.x + (q.x - p.x) * k / n, p.y + (q.y - p.y) * k / n, 28)) bad++; }
    return { bad, n: path.length };
  }, [s0, hall.vp]);
  assert(gap.n > 2 && gap.bad === 0, `route bends round the wall and stays clear (${gap.n} points, ${gap.bad} bad)`);
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 6. The plan marker follows the walker live; dragging its dot moves the walker (and camera) to a
//    clear spot, a drop on a wall lands clear of it; dragging the rim handle turns the walker.
export async function walkerMarker() {
  const { page, errors } = await walking();
  const marker = () => page.evaluate(() => { const g = document.querySelector('#lyWalk .walker'); return g && { t: g.getAttribute('transform'), avoid: g.hasAttribute('data-card-avoid') }; });
  const m0 = await marker(), s0 = await state(page);
  assert(m0 && m0.avoid, 'marker shown while walking, avoided by the card');
  assert(m0.t.startsWith(`translate(${Math.round(s0.x * 10) / 10} ${Math.round(s0.y * 10) / 10})`), 'marker at the walker: ' + m0.t);
  await page.locator('#view3d').focus();
  await page.keyboard.down('ArrowLeft'); await page.keyboard.down('w'); await settle(page, 700); await page.keyboard.up('w'); await page.keyboard.up('ArrowLeft'); await settle(page, 400);
  // read in one go (the turn may still be easing out); the marker writes its angle as a number to
  // 2 decimals, so -58.60° is "rotate(-58.6)"
  const [m1, s1] = await page.evaluate(() => [document.querySelector('#lyWalk .walker').getAttribute('transform'), { ...planner.v3.wp, yaw: planner.v3.yaw }]);
  assert(Math.hypot(s1.x - s0.x, s1.y - s0.y) > 5, 'walked');
  assert.equal(m1, `translate(${Math.round(s1.x * 10) / 10} ${Math.round(s1.y * 10) / 10}) rotate(${Number((-s1.yaw * 180 / Math.PI).toFixed(2))})`, 'marker follows position and heading');
  // drag the dot into the hall
  const hall = await page.evaluate(() => { const f = planner.state.view.floor, li = planner.plan[f].labels.findIndex(l => l.n === 'Hall'); return planner.v3.roomViewpoint(f, li); });
  const from = await planScreen(page, s1.x, s1.y), to = await planScreen(page, hall.x, hall.y);
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (to.x - from.x) * i / 8, from.y + (to.y - from.y) * i / 8);
  await page.mouse.up(); await settle(page, 200);
  const s2 = await state(page);
  assert(Math.hypot(s2.x - hall.x, s2.y - hall.y) < 3, `walker dropped in the hall: ${s2.x.toFixed(0)}, ${s2.y.toFixed(0)}`);
  const cam = await page.evaluate(() => { const V = planner.v3, f = planner.state.view.floor, o = planner.plan[f].origin; return { x: V.camera.position.x * 100 - o[0], y: V.camera.position.z * 100 - o[1] }; });
  assert(Math.hypot(cam.x - s2.x, cam.y - s2.y) < 0.01, 'the 3D camera moved with it');
  // a drop on a wall lands where the walker fits
  const wall = await page.evaluate(p => {
    const wk = planner.v3.walkable(planner.state.view.floor);
    for (let d = 30; d < 300; d += 2) for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d; if (!wk.canStand(x, y, 0, false)) { for (let e = 2; e < 40; e += 2) if (wk.canStand(x + Math.cos(a) * e, y + Math.sin(a) * e, 0, false)) return null; return { x, y }; } }
    return null;
  }, s2);
  if (wall) {
    const a = await planScreen(page, s2.x, s2.y), b = await planScreen(page, wall.x, wall.y);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2); await page.mouse.move(b.x, b.y); await page.mouse.up();
    const s3 = await state(page);
    assert(await page.evaluate(p => planner.v3.walkable(planner.state.view.floor).canStand(p.x, p.y, 28), s3), `a drop on a wall lands where the walker fits: ${s3.x.toFixed(0)}, ${s3.y.toFixed(0)}`);
  }
  // the rim handle turns the walker to face the pointer
  const s4 = await state(page);
  const rim = await page.evaluate(() => { const r = document.querySelector('#lyWalk [data-walker="turn"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const c = await planScreen(page, s4.x, s4.y);
  await page.mouse.move(rim.x, rim.y); await page.mouse.down(); await page.mouse.move(c.x + 60, c.y + 2); await page.mouse.move(c.x + 80, c.y); await page.mouse.up();
  const s5 = await state(page);
  assert(Math.abs(Math.sin((s5.yaw - Math.atan2(-1, 0)) / 2)) < 0.02, `faces east (plan +x) after turning: yaw ${s5.yaw.toFixed(2)}`);
  assert(Math.hypot(s5.x - s4.x, s5.y - s4.y) < 0.01, 'turning does not move');
  // the plan keeps the pointer while a marker drag leaves it: turning goes on over the 3D pane, and
  // the release there ends the drag
  const planR = await page.evaluate(() => { const r = document.getElementById('plan').getBoundingClientRect(); return { r: r.right, b: r.bottom }; });
  const rim2 = await page.evaluate(() => { const r = document.querySelector('#lyWalk [data-walker="turn"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const out = { x: planR.r + 150, y: c.y + (planR.r + 150 - c.x) };   // south-east of the walker, beyond the plan
  assert(out.y < planR.b + 200, '(a point south-east of the walker on screen)');
  await page.mouse.move(rim2.x, rim2.y); await page.mouse.down();
  await page.mouse.move(c.x + 60, c.y + 30); await page.mouse.move(planR.r + 20, c.y + (planR.r + 20 - c.x)); await page.mouse.move(out.x, out.y);
  const outside = await page.evaluate(([x, y]) => !document.getElementById('plan').contains(document.elementFromPoint(x, y)), [out.x, out.y]);
  assert(outside, 'the pointer is off the plan');
  const s6 = await state(page);
  assert(Math.abs(Math.sin((s6.yaw - Math.atan2(-1, -1)) / 2)) < 0.02, `turned on to face south-east off the plan: yaw ${s6.yaw.toFixed(2)}`);
  await page.mouse.up();
  await page.mouse.move(c.x, c.y - 100); await settle(page, 100);
  assert.equal((await state(page)).yaw, s6.yaw, 'the release off the plan ended the drag');
  // the same for the dot: dragged off the plan it stays where it last fitted, and lets go there
  const d0 = await planScreen(page, s6.x, s6.y);
  await page.mouse.move(d0.x, d0.y); await page.mouse.down();
  await page.mouse.move(d0.x + 5, d0.y + 5); await page.mouse.move(out.x, out.y);
  const s7 = await state(page);
  await page.mouse.up();
  await page.mouse.move(d0.x - 40, d0.y); await settle(page, 100);
  const s8 = await state(page);
  assert(Math.hypot(s8.x - s7.x, s8.y - s7.y) < 0.01, 'the dot let go off the plan');
  assert(await page.evaluate(p => planner.v3.walkable(planner.state.view.floor).canStand(p.x, p.y, 28), s8), 'where the walker fits');
  // gone when the walk ends
  await page.keyboard.press('Escape'); await settle(page, 200);
  assert.equal(await marker(), null, 'no marker after the walk');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 7. Keys go to a focused field, not the walker; after a select change (it blurs) WASD walks again.
export async function keysIgnoredInFields() {
  const { page, errors } = await walking();
  const s0 = await state(page);
  await page.click('#libSearch');
  await page.keyboard.down('w'); await settle(page, 600); await page.keyboard.up('w');
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('d');
  const s1 = await state(page);
  assert(Math.hypot(s1.x - s0.x, s1.y - s0.y) < 0.01 && s1.yaw === s0.yaw, 'no walking while typing');
  const typed = await page.inputValue('#libSearch');
  assert(typed.includes('w') && typed.includes('d'), 'the field got the keys: ' + typed);
  assert(await page.evaluate(() => planner.v3.walk), 'still walking');
  await page.fill('#libSearch', '');
  // a focused select keeps the keys: the card's Move to floor (no option starts with W A D Q E,
  // so the keys neither walk nor change it)
  const sofa = await page.evaluate(() => { const i = planner.floorItems().find(i => /sofa/.test(i.ref)); return { id: i.id, x: i.x, y: i.y, f: i.f }; });
  const sp = await planScreen(page, sofa.x, sofa.y);
  await page.mouse.click(sp.x, sp.y); await settle(page, 200);
  assert.equal((await page.evaluate(() => [...planner.state.sel])).join(), sofa.id, 'the sofa is selected');
  await openCardMore(page);
  await page.focus('#fFloor');
  const s2a = await state(page);
  for (const k of ['w', 'a', 'd', 'q', 'e']) { await page.keyboard.down(k); await settle(page, 150); await page.keyboard.up(k); }
  await settle(page, 300);
  const s2 = await state(page);
  assert(Math.hypot(s2.x - s2a.x, s2.y - s2a.y) < 0.01 && s2.yaw === s2a.yaw && s2.eye === s2a.eye, 'no walking while a select is focused');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'fFloor', 'the select kept focus');
  assert.equal(await page.evaluate(id => planner.layout().items.find(i => i.id === id).f, sofa.id), sofa.f, 'and its value');
  // after a change the select gives up focus itself (the empty choice walks nowhere, so nothing
  // else moves the focus)
  await page.focus('#roomGo');
  await page.selectOption('#roomGo', ''); await settle(page, 200);
  assert(await page.evaluate(() => document.activeElement.id !== 'roomGo'), 'the select is blurred after a change');
  // and after a choice of room, W walks
  await page.selectOption('#roomGo', { label: 'Hall' }); await settle(page, 300);
  const a = await state(page);
  await page.keyboard.down('w'); await settle(page, 800); await page.keyboard.up('w'); await settle(page, 300);
  const b = await state(page);
  assert(Math.hypot(b.x - a.x, b.y - a.y) > 10, 'W walks after using the select');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 8. Walking shows full-height walls even with Cutaway on; the cutaway comes back after. A floor
//    change while walking goes on walking from the new floor's main room (never the garden).
export async function fullWallsAndFloorChange() {
  const { page, errors } = await open();
  await settle(page, 600);
  const top = () => page.evaluate(() => { const V = planner.v3; V.dirtyBuild = true; return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(new THREE.Box3().setFromObject(V.building).max.y)))); });
  const ceil = await page.evaluate(() => planner.plan[planner.state.view.floor].ceil / 100);
  assert(Math.abs(await top() - 1.1) < 0.01, 'cutaway walls at 1.1 m before walking');
  await page.click('#walkBtn'); await settle(page, 400);
  assert(Math.abs(await top() - ceil) < 0.01, `full-height walls (${ceil} m) while walking`);
  await page.keyboard.press('Escape'); await settle(page, 400);
  assert(Math.abs(await top() - 1.1) < 0.01, 'cutaway back after the walk');
  await page.click('#walkBtn'); await settle(page, 400);
  await page.click('#floors [data-floor="0"]'); await settle(page, 600);
  const s = await page.evaluate(() => {
    const V = planner.v3, f = planner.state.view.floor, F = planner.plan[f], cam = V.camera.position, o = F.origin;
    const room = V.roomList(f).find(r => pointInPoly(V.wp.x, V.wp.y, r.poly));
    function pointInPoly(x, y, p) { let r = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) r = !r; return r; }
    return { f, walk: V.walk, room: room && room.name, outdoor: room && room.outdoor, cam: [cam.x * 100 - o[0], cam.z * 100 - o[1]], wp: V.wp, marker: !!document.querySelector('#lyWalk .walker') };
  });
  assert(s.f === 0 && s.walk, 'still walking on the lower ground floor');
  assert(s.room && !s.outdoor, `in an indoor room, not the garden: ${s.room}`);
  assert(Math.hypot(s.cam[0] - s.wp.x, s.cam[1] - s.wp.y) < 0.01 && s.marker, 'camera and marker on the new floor');
  assert(Math.abs(await top() - 2.6) < 0.01, 'full-height walls on the new floor');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 9. Go to room: the arrows and type-ahead only browse the menu (the browser fires change for them),
//    so every room can be reached by keyboard; Enter or a pick walks there and gives up the focus.
export async function goToRoomByKeyboard() {
  const { page, errors } = await walking();
  const rooms = await page.evaluate(() => [...document.querySelectorAll('#roomGo option')].filter(o => o.value).map(o => ({ v: o.value, name: o.textContent })));
  assert(rooms.length >= 3, 'three rooms or more on the floor');
  const poly = v => page.evaluate(v => planner.v3.roomList(planner.state.view.floor).find(r => r.i === +v).poly, v);
  await pose(page, 330, 988, 0); await settle(page, 100);
  const s0 = await state(page);
  await page.focus('#roomGo');
  await page.keyboard.press('ArrowDown'); await settle(page, 150);
  await page.keyboard.press('ArrowDown'); await settle(page, 150);
  const mid = await page.evaluate(() => ({ focus: document.activeElement.id, value: document.getElementById('roomGo').value }));
  const s1 = await state(page);
  assert(Math.hypot(s1.x - s0.x, s1.y - s0.y) < 0.01, 'browsing with the arrows does not walk');
  assert.equal(mid.focus, 'roomGo', 'the menu keeps the focus while browsing');
  assert.equal(mid.value, rooms[1].v, `two presses reach the 2nd room (${rooms[1].name})`);
  await page.keyboard.press('ArrowDown'); await settle(page, 150);
  assert.equal(await page.inputValue('#roomGo'), rooms[2].v, 'and a third the 3rd');
  // Enter walks there and releases the focus
  await page.keyboard.press('Enter'); await settle(page, 300);
  const s2 = await state(page);
  assert(pointInPoly(s2.x, s2.y, await poly(rooms[2].v)), `Enter walks to ${rooms[2].name}: ${s2.x.toFixed(0)}, ${s2.y.toFixed(0)}`);
  assert(await page.evaluate(() => document.activeElement.id !== 'roomGo' && document.getElementById('roomGo').value === ''), 'menu blurred and reset after Enter');
  // a letter on the focused menu never teleports (type-ahead picks a room starting with it)
  await pose(page, 330, 988, 0); await settle(page, 100);
  const s3 = await state(page);
  await page.focus('#roomGo');
  for (const k of ['h', 'r', 't', 'o', 'w', 'a', 's', 'd', 'q', 'e']) { await page.keyboard.press(k); await settle(page, 60); }
  await settle(page, 200);
  const s4 = await state(page);
  assert(Math.hypot(s4.x - s3.x, s4.y - s3.y) < 0.01 && s4.eye === s3.eye, 'letters on the menu never walk');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'roomGo', 'the menu keeps the focus');
  // a pick (what a mouse choice fires) walks there and releases the focus
  await page.selectOption('#roomGo', rooms[1].v); await settle(page, 300);
  const s5 = await state(page);
  assert(pointInPoly(s5.x, s5.y, await poly(rooms[1].v)), `a pick walks to ${rooms[1].name}: ${s5.x.toFixed(0)}, ${s5.y.toFixed(0)}`);
  assert(await page.evaluate(() => document.activeElement.id !== 'roomGo'), 'menu blurred after a pick');
  // browsing and leaving without a choice puts the menu back to its prompt
  await page.focus('#roomGo'); await page.keyboard.press('ArrowDown'); await page.locator('#view3d').focus(); await settle(page, 100);
  assert.equal(await page.inputValue('#roomGo'), '', 'menu back to its prompt after leaving it');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 10. In Plan-only view a walk can still end (Esc) and room names still move the walker.
export async function walkInPlanOnly() {
  const { page, errors } = await walking();
  await page.click('[data-mode="2d"]'); await settle(page, 300);
  assert(await page.evaluate(() => !planner.v3.visible && planner.v3.walk), 'Plan only, still walking');
  const hall = await page.evaluate(() => { const f = planner.state.view.floor, li = planner.plan[f].labels.findIndex(l => l.n === 'Hall'); return { li, poly: planner.v3.roomList(f).find(r => r.i === li).poly }; });
  await page.locator(`#lyLabels [data-room="${hall.li}"]`).click();
  await settle(page, 1000);
  const s = await page.evaluate(() => { const g = document.querySelector('#lyWalk .walker'); return { wp: { ...planner.v3.wp }, t: g && g.getAttribute('transform'), glide: !!planner.v3.glide }; });
  assert(pointInPoly(s.wp.x, s.wp.y, hall.poly), `the walker is in the hall within a second: ${s.wp.x.toFixed(0)}, ${s.wp.y.toFixed(0)} (gliding: ${s.glide})`);
  assert(s.t && s.t.startsWith(`translate(${Math.round(s.wp.x * 10) / 10} ${Math.round(s.wp.y * 10) / 10})`), 'the marker moved with it: ' + s.t);
  await page.locator('#plan').focus().catch(() => {});
  await page.keyboard.press('Escape'); await settle(page, 200);
  assert.equal(await page.evaluate(() => planner.v3.walk), false, 'Esc ends the walk in Plan only');
  assert.equal(await page.evaluate(() => !!document.querySelector('#lyWalk .walker')), false, 'and the marker goes');
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 11. While walking, Space on a focused button acts on it (the Walk button turns the walk off) and the
//     arrows on the library tabs move between tabs, not the walker.
export async function controlsKeepTheirKeysWhileWalking() {
  const { page, errors } = await walking();
  await page.focus('#walkBtn');
  await page.keyboard.press(' '); await settle(page, 300);
  assert.equal(await page.evaluate(() => planner.v3.walk), false, 'Space on the Walk button ends the walk');
  await page.keyboard.press(' '); await settle(page, 400);
  assert.equal(await page.evaluate(() => planner.v3.walk), true, 'and starts it again');
  const s0 = await state(page);
  const tab = page.locator('[data-lib]').first();
  if (await tab.isVisible()) {
    await tab.focus();
    await page.keyboard.down('ArrowUp'); await settle(page, 400); await page.keyboard.up('ArrowUp');
    await page.keyboard.press('ArrowRight'); await settle(page, 300);
    const s1 = await state(page);
    assert(Math.hypot(s1.x - s0.x, s1.y - s0.y) < 0.01 && s1.yaw === s0.yaw, 'arrows on a tab do not walk');
    assert(await page.evaluate(() => document.activeElement.matches('[data-lib]') && document.activeElement !== document.querySelector('[data-lib]')), 'ArrowRight moved to the next tab');
  }
  assert.equal(errors.join('\n'), '', 'page errors');
}

// 12. The walker marker and the Distance legend use the --measure token; in dark mode it keeps 3:1
//     against the dark plan.
export async function walkerColourFollowsTheme() {
  for (const colorScheme of ['light', 'dark']) {
    const { page, errors, browser } = await open({ colorScheme });
    await page.click('#walkBtn'); await settle(page, 500);
    const r = await page.evaluate(() => {
      const probe = document.createElement('i'); probe.style.color = 'var(--measure)'; document.body.append(probe);
      const measure = getComputedStyle(probe).color; probe.remove();
      const q = s => getComputedStyle(document.querySelector(s));
      const legend = [...document.querySelectorAll('#legend i')].map(i => i.getAttribute('style') || '');
      return { measure, dot: q('#lyWalk .wdot').fill, rim: q('#lyWalk .wrim').stroke, cone: q('#lyWalk .wcone').stroke, turn: q('#lyWalk .wturn').stroke, legend, bg: getComputedStyle(document.body).backgroundColor };
    });
    for (const k of ['dot', 'rim', 'cone', 'turn']) assert.equal(r[k], r.measure, `${colorScheme}: walker ${k} uses --measure`);
    assert(r.legend.some(s => s.includes('var(--measure)')), `${colorScheme}: the Distance legend swatch uses --measure`);
    const lum = c => { const v = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(x => { x = x / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const plan = colorScheme === 'dark' ? ['rgb(23,21,18)', 'rgb(33,29,25)'] : ['rgb(243,238,230)', 'rgb(251,248,243)'];
    for (const bg of plan) { const a = lum(r.measure), b = lum(bg), cr = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); assert(cr >= 3, `${colorScheme}: walker ${r.measure} on ${bg} is ${cr.toFixed(2)}:1`); }
    assert.equal(errors.join('\n'), '', 'page errors');
    await browser.close();
  }
}

// 13. The shortcut help says what PgUp / PgDn do while walking (eye height, not floors).
export async function walkShortcutsDocumented() {
  const { page, errors } = await open();
  await page.keyboard.press('?'); await settle(page, 200);
  const txt = (await page.evaluate(() => [...document.querySelectorAll('#modal .kbd > div')].map(d => d.textContent.replace(/\s+/g, ' ')))).join('\n');
  assert(/Floors[^\n]*PgUp[^\n]*not while walking/i.test(txt), 'shortcuts: floors on PgUp/PgDn except while walking');
  assert(/Walk[^\n]*Q E[^\n]*PgUp PgDn[^\n]*eye height/i.test(txt), 'shortcuts: Q E and PgUp PgDn change eye height while walking');
  const help = await page.evaluate(() => document.getElementById('walkHelp').textContent);
  assert(/PgUp/.test(help), 'walk help mentions PgUp / PgDn: ' + help);
  const { readFileSync } = await import('node:fs');
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert(/PgUp \/ PgDn[^.]*while walking[^.]*eye height/i.test(readme.replace(/\s+/g, ' ')), 'README explains PgUp / PgDn while walking');
  assert.equal(errors.join('\n'), '', 'page errors');
}
