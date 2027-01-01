// parts/daylight.js — Lane 6: daylight (LIGHTING_HOOKS); registers into the seam in view3d.js.
/* Daylight while walking, on the walker's floor only (the overview and the export are unchanged):
 *  - a soft warm light patch on the floor inside every window (one additive canvas-gradient
 *    material, merged with the building: one draw call);
 *  - up to DAY_CFG.lights shadowless spot lights, moved to the windows nearest the walker when the
 *    walker has moved DAY_CFG.reaim m (the hook returns true only then, so idle stays idle);
 *  - a slight exposure lift and a warmer sun, put back on the rebuild after walking ends. */
const DAY_CFG = {
  lights: 4, reaim: 0.5,
  patch: { len: 2.4, margin: 0.2, spread: 0.7, lift: 0.004, opacity: 0.5, color: 0xfff0d8 },
  spot: { color: 0xfff1de, intensity: 3.6, distance: 4, angle: 1.2, penumbra: 1, decay: 1, reach: 1.2 },
  exposure: 1.05, sun: 0xffecd6,
};
/* A window's sill top and head (m above the floor) when the windows lane's windowInfo is absent. */
const DAY_SILL = 0.85, DAY_HEAD = 2.1;

/* The windows of floor fi as { x, z, y0, y1, width, normal: [nx, nz] } (world m, normal into the
 * room): windowInfo(fi) from the windows lane when it is there, otherwise from openings(fi). */
function day_windows(fi) {
  if (typeof windowInfo === 'function') return windowInfo(fi);
  if (!day_windows.cache) day_windows.cache = new Map();
  if (day_windows.cache.has(fi)) return day_windows.cache.get(fi);
  const F = PLAN[fi], o = F.origin;
  const indoors = (X, Z) => F.areas.some(a => a.k !== 'outdoor' && pointInPoly(X * 100 - o[0], Z * 100 - o[1], a.p));
  const out = [];
  for (const w of openings(fi)) {
    if (w.kind !== 'window') continue;
    // the normal is across the wall (the gap's short side); it points to the side that is indoors
    const n = w.along === 'x' ? [0, 1] : [1, 0], d = w.depth / 2 + 0.3;
    const a = indoors(w.x + n[0] * d, w.z + n[1] * d), b = indoors(w.x - n[0] * d, w.z - n[1] * d);
    if (a === b) continue;   // indoors on both sides, or neither: no daylight falls through it
    out.push({ x: w.x, z: w.z, y0: DAY_SILL, y1: DAY_HEAD, width: w.width, depth: w.depth, normal: a ? n : [-n[0], -n[1]] });
  }
  day_windows.cache.set(fi, out);
  return out;
}

/* The patch material: a warm gradient, brightest at the wall and soft at the sides, added on top of
 * the floor. Made once and kept in MATS (clearMats disposes it and its texture). */
function day_patchMaterial() {
  const key = 'day-patch';
  if (MATS.has(key)) return MATS.get(key);
  const N = 64, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N);
  const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N, v = (j + 0.5) / N;   // v: 0 at the window, 1 into the room
    const a = smooth(Math.min(u, 1 - u) / 0.3) * Math.pow(1 - v, 1.3) * smooth(v / 0.04);
    const k = (j * N + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  const m = new THREE.MeshBasicMaterial({ map: t, color: DAY_CFG.patch.color, transparent: true, opacity: DAY_CFG.patch.opacity, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.name = 'day_patch';
  MATS.set(key, m);
  return m;
}
/* One floor patch for window w: a quad widening as it reaches into the room, uv v = 0 at the wall. */
function day_patch(w) {
  const [nx, nz] = w.normal, tx = -nz, tz = nx, P = DAY_CFG.patch;
  const x0 = w.x + nx * (w.depth || 0.2) / 2, z0 = w.z + nz * (w.depth || 0.2) / 2;
  const h0 = w.width / 2 + P.margin, h1 = w.width / 2 + P.spread, x1 = x0 + nx * P.len, z1 = z0 + nz * P.len, y = P.lift;
  const pos = [x0 - tx * h0, y, z0 - tz * h0, x0 + tx * h0, y, z0 + tz * h0, x1 + tx * h1, y, z1 + tz * h1, x1 - tx * h1, y, z1 - tz * h1];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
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
  const wins = day_windows(ctx.fi), out = wins.map(day_patch);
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
