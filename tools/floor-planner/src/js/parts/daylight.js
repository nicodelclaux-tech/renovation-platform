// parts/daylight.js — Lane 6: daylight (LIGHTING_HOOKS); registers into the seam in view3d.js.
/* Daylight while walking, on the walker's floor only (the overview and the export are unchanged):
 *  - a soft warm light patch on the floor inside every window (one screen-blended canvas-gradient
 *    material, merged with the building: one draw call);
 *  - up to DAY_CFG.lights shadowless spot lights, moved to the windows nearest the walker when the
 *    walker has moved DAY_CFG.reaim m (the hook returns true only then, so idle stays idle);
 *  - a slight exposure lift and a warmer sun, put back on the rebuild after walking ends. */
const DAY_CFG = {
  lights: 4, reaim: 0.5,
  patch: { len: 2.4, margin: 0.2, spread: 0.7, lift: 0.004, opacity: 0.3, color: 0xfff0d8 },
  spot: { color: 0xfff1de, intensity: 3.4, distance: 4, angle: 1.2, penumbra: 1, decay: 1, reach: 1.2 },
  exposure: 1.05, sun: 0xffecd6,
};

/* What lies on side s (+1 / −1 along the wall's normal axis) of window opening o: indoor and outdoor
 * area hits of probes across the glass width (−40 %…+40 %) at 10, 30 and 60 cm beyond the wall face,
 * in plan cm. The same probes as the windows lane's win_side. */
function day_probe(fi, o, s) {
  const F = PLAN[fi], [ox, oy] = F.origin, cx = o.x * 100 - ox, cy = o.z * 100 - oy, acrossX = o.along === 'z';
  let inn = 0, out = 0;
  for (const d of [10, 30, 60]) for (let t = -0.4; t <= 0.4001; t += 0.2) {
    const a = o.depth * 50 + d, b = t * o.clear, [x, y] = acrossX ? [cx + s * a, cy + b] : [cx + b, cy + s * a];
    const ar = F.areas.find(ar => pointInPoly(x, y, ar.p));
    if (ar) { if (ar.k === 'outdoor') out++; else inn++; }
  }
  return { inn, out };
}
/* The side of opening o that is the room (+1 / −1): more indoor than outdoor probe hits, and on a
 * tie the side facing the floor's content-box centre. */
function day_side(fi, o, p, m) {
  const d = (p.inn - p.out) - (m.inn - m.out);
  if (d) return d > 0 ? 1 : -1;
  const F = PLAN[fi], e = contentBox(F), [ox, oy] = F.origin;
  const mid = o.along === 'z' ? e[0] + e[2] / 2 - (o.x * 100 - ox) : e[1] + e[3] / 2 - (o.z * 100 - oy);
  return mid >= 0 ? 1 : -1;
}
/* The exterior windows of floor fi, as { x, z, y0, y1, width, normal: [nx, nz], face: [x, z] }
 * (world m; normal into the room; face is the wall's inner face at the window's centre, where its
 * floor patch starts). Positions, heights and normals come from windowInfo(fi) (the windows lane)
 * when it is there, otherwise from openings(fi). Internal windows (indoor on both sides, no outdoor)
 * let no daylight in and are left out, whichever the source. Windows a glazed span replaces are left out
 * too, and the spans and bay windows (glazedInfo, bayInfo: the windows lane) are added after the windows. Cached per floor. */
const DAY_WINS = new Map();
function day_windows(fi) {
  if (DAY_WINS.has(fi)) return DAY_WINS.get(fi);
  const ops = openings(fi).filter(o => o.kind === 'window');
  const info = typeof windowInfo === 'function' ? windowInfo(fi) : null;   // in the order of the window openings
  const out = [];
  ops.forEach((o, k) => {
    const p = day_probe(fi, o, 1), m = day_probe(fi, o, -1);
    if (p.inn && m.inn && !p.out && !m.out) return;   // an internal window
    if (gapReplaced(fi, o.i)) return;   // drawn (and lit) as part of a glazed span
    let w = info && info[k];
    // without the windows lane: the opening's sill and head (gapHeight) bound the glass
    if (!w) { const s = day_side(fi, o, p, m), h = gapHeight(fi, o.i); w = { x: o.x, z: o.z, y0: h.sill, y1: h.head, width: o.width, normal: o.along === 'z' ? [s, 0] : [0, s] }; }
    const [nx, nz] = w.normal;
    out.push(Object.assign({}, w, { face: [o.x + nx * o.depth / 2, o.z + nz * o.depth / 2] }));
  });
  if (typeof glazedInfo === 'function') for (const w of glazedInfo(fi).concat(bayInfo(fi))) out.push(Object.assign({}, w));
  DAY_WINS.set(fi, out);
  return out;
}

/* The patch material: a warm gradient, brightest at the wall and soft at the sides, screened over
 * the floor. Made once and kept in MATS (clearMats disposes it and its texture). */
function day_patchMaterial() {
  const key = 'day-patch';
  if (MATS.has(key)) return MATS.get(key);
  const N = 64, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N);
  const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N, v = (j + 0.5) / N;   // v: 0 at the window, 1 into the room
    const a = smooth(Math.min(u, 1 - u) / 0.45) * Math.pow(1 - v, 2) * smooth(v / 0.05);
    const k = (j * N + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.flipY = false;   // canvas row 0 is uv v = 0, the window end
  const m = new THREE.MeshBasicMaterial({ map: t, color: DAY_CFG.patch.color, transparent: true, opacity: DAY_CFG.patch.opacity, premultipliedAlpha: true,
    // screen blending (dst + src·(1 − dst)): it brightens a dark floor most and can never push a
    // bright one past white, whatever the finish
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneMinusDstColorFactor, blendDst: THREE.OneFactor,
    depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.name = 'day_patch';
  MATS.set(key, m);
  return m;
}
/* One floor patch for window w on floor fi: a quad widening as it reaches into the room, uv v = 0 at
 * the wall; cut short (fade and spread with it) at the first wall cell along its centre line past the
 * floor, so it stays in its room. */
function day_patch(w, fi) {
  const [nx, nz] = w.normal, tx = -nz, tz = nx, P = DAY_CFG.patch, [ox, oy] = PLAN[fi].origin;
  const [x0, z0] = w.face;
  let len = P.len, floor = false;
  for (let d = 0; d < len; d += 0.02) { const wall = cell(fi, (x0 + nx * d) * 100 - ox, (z0 + nz * d) * 100 - oy) === 4; if (!wall) floor = true; else if (floor) len = d; }
  const v = len / P.len, h0 = w.width / 2 + P.margin, h1 = h0 + (P.spread - P.margin) * v, x1 = x0 + nx * len, z1 = z0 + nz * len, y = P.lift;
  const pos = [x0 - tx * h0, y, z0 - tz * h0, x0 + tx * h0, y, z0 + tz * h0, x1 + tx * h1, y, z1 + tz * h1, x1 - tx * h1, y, z1 - tz * h1];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, v, 0, v], 2));
  // both windings, so the quad faces up whichever way the normal turns it
  geo.setIndex([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]);
  const m = new THREE.Mesh(geo, day_patchMaterial());
  m.castShadow = m.receiveShadow = false;
  return m;
}

/* The walker's lights: which floor they light and where the walker was when they were aimed. */
const DAY_STATE = { lights: [], fi: -1, at: null };
/* Aim the lights at the windows nearest the walker; true when any light moved. */
function day_aim() {
  const L = DAY_STATE.lights; if (!L.length || !V3.wp) return false;
  const fi = DAY_STATE.fi, [X, Z] = toWorldXZ(fi, V3.wp.x, V3.wp.y);
  const near = day_windows(fi).map(w => [w, Math.hypot(w.x - X, w.z - Z)]).sort((a, b) => a[1] - b[1]).slice(0, L.length);
  let changed = false;
  L.forEach((s, i) => {
    const w = near[i][0];
    if (s.userData.dayWin === w) return;
    const [nx, nz] = w.normal, y = (w.y0 + w.y1) / 2, r = DAY_CFG.spot.reach;
    s.position.set(w.x + nx * 0.15, y, w.z + nz * 0.15);
    s.target.position.set(w.x + nx * r, 0, w.z + nz * r);
    s.userData.dayWin = w; changed = true;
  });
  DAY_STATE.at = [X, Z];
  return changed;
}

/* The exposure and sun colour before the walk's tweak, put back when walking ends. */
let day_saved = null;
function day_tone(walking) {
  if (!V3.renderer || !V3.sun) return;
  if (walking) {
    if (!day_saved) day_saved = { exposure: V3.renderer.toneMappingExposure, sun: V3.sun.color.getHex() };
    V3.renderer.toneMappingExposure = day_saved.exposure * DAY_CFG.exposure; V3.sun.color.setHex(DAY_CFG.sun);
  } else if (day_saved) {
    V3.renderer.toneMappingExposure = day_saved.exposure; V3.sun.color.setHex(day_saved.sun); day_saved = null;
  }
}

BUILDING_PARTS.push({ name: 'daylight', build(ctx) {
  if (ctx.export) return [];
  if (!ctx.walking) { day_tone(false); DAY_STATE.lights = []; return []; }
  if (ctx.fi !== S.view.floor) return [];
  day_tone(true);
  const wins = day_windows(ctx.fi), out = wins.map(w => day_patch(w, ctx.fi));
  // the spot lights (and their targets, which need to be in the scene) in one unmerged group
  const n = Math.min(DAY_CFG.lights, wins.length), grp = new THREE.Group(); grp.name = 'day_lights';
  const sp = DAY_CFG.spot, lights = [];
  for (let i = 0; i < n; i++) {
    const s = new THREE.SpotLight(sp.color, sp.intensity, sp.distance, sp.angle, sp.penumbra, sp.decay);
    s.name = 'day_spot'; s.castShadow = false;
    grp.add(s, s.target); lights.push(s);
  }
  Object.assign(DAY_STATE, { lights, fi: ctx.fi, at: null });
  day_aim();
  if (n) out.push(grp);
  return out;
} });
LIGHTING_HOOKS.push({ name: 'daylight', frame(V) {
  if (!DAY_STATE.lights.length || !V.wp || DAY_STATE.fi !== S.view.floor) return false;
  const [X, Z] = toWorldXZ(DAY_STATE.fi, V.wp.x, V.wp.y), a = DAY_STATE.at;
  if (a && Math.hypot(X - a[0], Z - a[1]) < DAY_CFG.reaim) return false;
  return day_aim();
} });
