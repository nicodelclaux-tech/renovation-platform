/* ---------------------------------------------------------------------------
 * 3D view (three.js r147, bundled). Metres in world space.
 * Plan (x, y) cm on floor F → world (X, Z) = ((origin + xy) / 100), Y up.
 * Furniture local frame: width on X, depth on Z, back at -Z.
 * Colours are authored in sRGB and lit in linear space, so a flat-lit face renders close to its colour.
 * Furniture is drawn in a few warm neutrals from the plan palette (see tone3d), not catalogue hues.
 * ------------------------------------------------------------------------- */

// must run before any THREE.Color or material is made
THREE.ColorManagement.legacyMode = false;

const V3 = {
  ready: false, visible: false, scope: 'floor', explode: 0, cutaway: true, walk: false,
  renderer: null, scene: null, camera: null, controls: null, building: null, furniture: null, selBox: null,
  dirtyBuild: true, dirtyFurn: true, needRender: true, keys: new Set(), yaw: 0, pitch: 0, lastT: 0, drag: null,
  // the walker: plan point (cm) on the current floor, eye height (m), eased key speeds, route glide
  wp: null, eye: 1.6, vel: null, glide: null, stillSince: 0, wasMoving: false,
  // the camera or a piece moved since the last frame (walker placed, piece dragged); distance walked (cm)
  // since the shadow map was drawn, from the last walker position
  moved: false, walked: 0, lastWp: null,
};
/* The shadow map is drawn when the building is rebuilt and again after this much walking (cm). */
const SHADOW_WALK = 300;
/* Soft image-based light (three's RoomEnvironment, vendored) plus one warm key light that casts the
 * building's shadows. Tuned so a flat-lit top face renders close to its sRGB colour. */
// (measured: the taupe sofa's seat top 176,163,146 against its tone 175,160,142)
const LIGHT = { sun: 0.6, exposure: 0.38 };
/* 3D backgrounds: the reference stage colour, and a warm dark one matching the dark tokens. */
const BG3D = { light: '#e9e6df', dark: '#1a1714' };
const ELEV = (() => { const e = []; let acc = 0; for (const F of PLAN) { e.push(acc); acc += F.ceil + 30; } return e.map(v => v / 100); })();
const SLAB = 0.3;

function floorElev(i) { return V3.scope === 'floor' ? 0 : ELEV[i] + i * V3.explode; }
function toWorldXZ(f, x, y) { const o = PLAN[f].origin; return [(o[0] + x) / 100, (o[1] + y) / 100]; }
function shapeFrom(flat, f) {
  const o = PLAN[f].origin, pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push(new THREE.Vector2((o[0] + flat[i]) / 100, -(o[1] + flat[i + 1]) / 100));
  return pts;
}

const MATS = new Map();
function mat(color, o = {}) {
  const key = color + JSON.stringify(o);
  if (!MATS.has(key)) MATS.set(key, new THREE.MeshStandardMaterial(Object.assign({ color: new THREE.Color(color), roughness: 0.82, metalness: 0 }, o)));
  return MATS.get(key);
}
function disposeMaterial(m) { if (m.map) m.map.dispose(); m.dispose(); }
/* Drop every cached material (theme, undo/redo); callers mark the scene for a rebuild. */
function clearMats() { for (const m of MATS.values()) disposeMaterial(m); MATS.clear(); }

/* ---------- furniture tones ----------
 * Furniture takes a warm neutral ramp derived from the plan palette instead of catalogue hues. A
 * piece's base colour snaps by lightness to one of five materials (tone3d), so a cream sofa stays
 * cream and a walnut console stays dark; every other part (cushions, legs, handles, books) is moved
 * onto the same ramp at its own lightness (neutral3d), which keeps the shading but drops the hue.
 * Rugs keep a muted version of their colour (muted3d); plant foliage is one fixed muted sage. */
const TONES = ['#1f1b18', '#3b332c', '#5e4b3d', '#9d8f80', '#cdbca5', '#efe9df', '#fbf8f3'].map(c => [c, luma(c)]);
const BANDS = TONES.slice(1, 6);   // ink, dark walnut, mid taupe, light oak, warm off-white
const FOLIAGE = '#8f977f';
/* Selection outline (the accent) and keep-clear zones (a muted terracotta). */
const SEL3D = { light: '#9b5a3c', dark: '#d08a68' }, ZONE3D = '#c98b6e';
const mix = (a, b, t) => { const A = hexToRgb(a), Bc = hexToRgb(b); return '#' + A.map((v, k) => Math.round(v + (Bc[k] - v) * t).toString(16).padStart(2, '0')).join(''); };
function tone3d(c) {
  const L = luma(c);
  return BANDS.reduce((best, b) => Math.abs(b[1] - L) < Math.abs(best[1] - L) ? b : best)[0];
}
function neutral3d(c) {
  const L = luma(c);
  if (L <= TONES[0][1]) return TONES[0][0];
  for (let i = 1; i < TONES.length; i++) if (L <= TONES[i][1]) return mix(TONES[i - 1][0], TONES[i][0], (L - TONES[i - 1][1]) / (TONES[i][1] - TONES[i - 1][1]));
  return TONES[TONES.length - 1][0];
}
function muted3d(c) { return mix(c, neutral3d(c), 0.6); }
/* A furniture material: any colour, moved onto the neutral ramp. */
const fmat = (c, o) => mat(neutral3d(c), o);

/* Procedural textures for floors. */
function canvasTex(draw, size = 256, rep = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  return t;
}
/* Light, quiet floors: pale oak boards, pale tiles and stone, a muted lawn. */
let FLOOR_MATS = null;
function floorMats() {
  if (FLOOR_MATS) return FLOOR_MATS;
  const oak = canvasTex((g, s) => {
    g.fillStyle = '#e2d5c2'; g.fillRect(0, 0, s, s);
    const rows = 8, h = s / rows;
    for (let r = 0; r < rows; r++) {
      const off = (r * 97) % s;
      for (let x = -off; x < s; x += s * 0.75) {
        const tone = 0.97 + ((r * 13 + x) % 7) / 140;
        g.fillStyle = `rgb(${226 * tone | 0},${213 * tone | 0},${194 * tone | 0})`; g.fillRect(x + 1, r * h + 1, s * 0.75 - 2, h - 2);
        g.strokeStyle = 'rgba(110,85,60,.06)'; for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(x, r * h + 3 + k * h / 7); g.bezierCurveTo(x + s * 0.2, r * h + k * h / 7, x + s * 0.5, r * h + 5 + k * h / 7, x + s * 0.75, r * h + 2 + k * h / 7); g.stroke(); }
      }
    }
  });
  oak.repeat.set(0.8, 0.8);
  const tile = canvasTex((g, s) => { g.fillStyle = '#eeebe5'; g.fillRect(0, 0, s, s); g.strokeStyle = '#d9d3c9'; g.lineWidth = 3; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * s / 4, 0); g.lineTo(i * s / 4, s); g.moveTo(0, i * s / 4); g.lineTo(s, i * s / 4); g.stroke(); } });
  tile.repeat.set(0.8, 0.8);
  const grass = canvasTex((g, s) => { g.fillStyle = '#c3c8ae'; g.fillRect(0, 0, s, s); for (let i = 0; i < 900; i++) { const v = Math.random() * 24 | 0; g.fillStyle = `rgba(${165 + v},${175 + v},${145 + v},.5)`; g.fillRect(Math.random() * s, Math.random() * s, 2, 4); } });
  const stone = canvasTex((g, s) => { g.fillStyle = '#ddd7cc'; g.fillRect(0, 0, s, s); g.strokeStyle = '#cac2b5'; g.lineWidth = 2; for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) g.strokeRect((c + (r % 2) * 0.5) * s / 2, r * s / 4, s / 2, s / 4); });
  FLOOR_MATS = {
    bed: new THREE.MeshStandardMaterial({ map: oak, roughness: 0.7 }), living: new THREE.MeshStandardMaterial({ map: oak, roughness: 0.7 }),
    kitchen: new THREE.MeshStandardMaterial({ map: tile, roughness: 0.5 }), bath: new THREE.MeshStandardMaterial({ map: tile, roughness: 0.4 }),
    hall: new THREE.MeshStandardMaterial({ map: stone, roughness: 0.8 }), outdoor: new THREE.MeshStandardMaterial({ map: grass, roughness: 1 }),
  };
  return FLOOR_MATS;
}

/* ---------- setup ---------- */
function init3d() {
  if (V3.ready) return;
  const host = $('view3d');
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  r.outputEncoding = THREE.sRGBEncoding; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = LIGHT.exposure;
  // only the building casts shadow-map shadows (furniture has contact shadows), so the map is
  // redrawn when the building is rebuilt, not every frame
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
  host.prepend(r.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 300);
  const controls = new THREE.OrbitControls(camera, r.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.09; controls.maxPolarAngle = Math.PI * 0.49; controls.minDistance = 1; controls.maxDistance = 80;
  // a camera change during a user gesture (drag, wheel, touch) stops automatic re-framing until the next frame3d()
  controls.addEventListener('start', () => { V3.gesture = true; });
  controls.addEventListener('end', () => { V3.gesture = false; });
  controls.addEventListener('change', () => { V3.needRender = true; if (V3.gesture) V3.userOrbited = true; });
  const pmrem = new THREE.PMREMGenerator(r), room = new THREE.RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  room.dispose(); pmrem.dispose();
  const sun = new THREE.DirectionalLight(0xfff6ea, LIGHT.sun);
  sun.position.set(9, 18, 7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 70 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
  scene.add(sun); scene.add(sun.target);
  // the ground only catches shadows, so around the house the background shows the theme's stage colour
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.16 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.31; ground.receiveShadow = true; scene.add(ground);
  Object.assign(V3, { renderer: r, scene, camera, controls, sun, ground, ready: true });
  V3.building = new THREE.Group(); V3.furniture = new THREE.Group(); scene.add(V3.building, V3.furniture);
  new ResizeObserver(resize3d).observe(host);
  setup3dPointer(r.domElement);
  applyTheme3d();
  requestAnimationFrame(loop3d);
}
function applyTheme3d() {
  if (!V3.ready) return;
  const dark = isDark();
  V3.scene.background = new THREE.Color(dark ? BG3D.dark : BG3D.light);
  V3.ground.material.opacity = dark ? 0.4 : 0.14;
  V3.needRender = true;
}
function resize3d() {
  const host = $('view3d'), w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
  V3.renderer.setSize(w, h); V3.camera.aspect = w / h; V3.camera.updateProjectionMatrix(); V3.needRender = true;
  autoFrame3d();
  placeCard();
}

function loop3d(t) {
  requestAnimationFrame(loop3d);
  if (!V3.visible) {
    // a glide (a room name clicked on the plan) goes on in Plan only: the marker moves, nothing renders
    if (V3.walk && V3.glide) walkStep(Math.min(0.1, (t - V3.lastT) / 1000));
    V3.lastT = t; return;
  }
  sync3d();
  // never mid-drag: the drag ray comes from this camera (the re-frame waits for the release)
  if (V3.wantFrame && !V3.walk && !V3.drag) frame3d();
  const dt = Math.min(0.1, (t - V3.lastT) / 1000); V3.lastT = t;
  let moving = false;
  if (V3.walk) moving = walkStep(dt);
  else {
    if (V3.controls.update()) { V3.needRender = true; moving = true; }
    const near = nearFor(V3.camera.position.distanceTo(V3.controls.target));
    if (Math.abs(near - V3.camera.near) > 0.005) { V3.camera.near = near; V3.camera.updateProjectionMatrix(); V3.needRender = true; }
  }
  if (V3.moved) { moving = true; V3.moved = false; }
  // lighting hooks (parts/daylight.js) run only while walking; true asks for a render
  if (V3.walk) for (const h of LIGHTING_HOOKS) if (h.frame && h.frame(V3)) V3.needRender = true;
  // the selection card keeps clear of the plan's walker marker once the walker stops
  if (!moving && V3.wasMoving && V3.walk) placeCard();
  V3.wasMoving = moving;
  // cheaper frames while the camera moves; full resolution once it has been still for 200 ms
  const ratio = Math.min(devicePixelRatio, 2);
  if (moving) { V3.stillSince = t; if (V3.renderer.getPixelRatio() !== 1) V3.renderer.setPixelRatio(1); }
  else if (t - V3.stillSince > 200 && V3.renderer.getPixelRatio() !== ratio) { V3.renderer.setPixelRatio(ratio); V3.needRender = true; }
  if (V3.needRender) { V3.renderer.render(V3.scene, V3.camera); V3.needRender = false; }
}

function floorsShown() { return V3.scope === 'house' ? PLAN.map((_, i) => i).filter(i => i <= S.view.floor) : [S.view.floor]; }

function sync3d() { if (V3.dirtyBuild) buildBuilding(); if (V3.dirtyFurn) buildFurniture(); }

/* Geometry is per mesh; materials are shared through the caches and disposed when those are cleared. */
function disposeGroup(g) { g.traverse(o => { if (o.geometry) o.geometry.dispose(); }); g.clear(); }

/* ---------- building parts: the seam the 3D realism lanes (src/js/parts/*.js) build on ----------
 * BUILDING_PARTS   { name, build(ctx) → THREE.Object3D[] }, called by floorGroup after the walls and
 *                  openings. Returned Meshes are merged by mergeByMaterial (so they need position,
 *                  normal and uv attributes; use mat()/MATS materials); any other object (a light, a
 *                  group) is added to the floor group unmerged.
 *   ctx = { fi, F, cutaway, walking, export, light, wallH (m), wallMats, mat, toWorldXZ }
 *         walking is V3.walk && !export; export is true only from exportScene.
 * FURNITURE_OVERRIDES[shape]   replaces BUILD[shape] in pieceGroup, same signature (g, w, d, h, color, extra, it).
 * LIGHTING_HOOKS   { name, frame?(V3) → bool }, called from loop3d only while walking; true → render. */
const BUILDING_PARTS = [];
const FURNITURE_OVERRIDES = {};
const LIGHTING_HOOKS = [];
/* The wall gaps of floor fi in world metres at floor level, classified by the door rule on the clear
 * width (the larger of the gap's w and h, cm): a window is always 'window'; otherwise under 60 cm
 * 'narrow', 60–100 cm 'door' (leaf and architraves), over 100 cm 'wide' (architraves only).
 * { i: gap index, kind, x, z: centre, along: 'x' | 'z' (the opening's long side), width, depth (m), clear (cm) }.
 * Pure; cached per floor (the plan never changes). */
const OPENINGS = new Map();
function openings(fi) {
  if (OPENINGS.has(fi)) return OPENINGS.get(fi);
  const out = PLAN[fi].gaps.map(([gx, gy, gw, gh, win], i) => {
    const [x, z] = toWorldXZ(fi, gx + gw / 2, gy + gh / 2), clear = Math.max(gw, gh);
    const kind = win ? 'window' : clear < 60 ? 'narrow' : clear <= 100 ? 'door' : 'wide';
    return { i, kind, x, z, along: gw >= gh ? 'x' : 'z', width: clear / 100, depth: Math.min(gw, gh) / 100, clear };
  });
  OPENINGS.set(fi, out);
  return out;
}

/* Optional per-floor scan data in plan-data.json (a floor without a key renders as before):
 *   gapHeights    { "<gap index>": [sill cm, head cm] }: a gap's measured sill and head above the floor.
 *   voidFixtures  [fixture index, …]: outlines that are voids (a lightwell): drawn in the plan, not in 3D.
 *   glazedSpans   [{ x0, x1, y, depth, sill, head, mullions: [x…], fill: [x0, x1], replaces: [gap…] }]:
 *                 a glazed screen (a French door and its side lights) across a wall hole, running along
 *                 plan x on the line y (plan cm; depth the frame's depth): frame, mullions and glass
 *                 from sill to head (cm), a threshold under it and a wall filling fill[0]…fill[1] from
 *                 the head to the ceiling (and from the floor where the fill runs past the frame). The gaps
 *                 it replaces draw nothing in 3D. 3D only: walking and the plan read F.gaps, so the walker
 *                 passes through the span as before.
 *   skirting      cm: the skirting board's height (default 12). Its presence also changes some cuts: a
 *                 window's reveal has no board, and a face square to an opening that runs on past it is
 *                 cut at the gap itself (parts/skirting.js).
 *   pictureRail   cm: a 3 × 2 cm rail centred this high on the walls of the floor's living rooms (areas
 *                 of kind 'living'), while walking, broken where an opening's head reaches it
 *                 (parts/skirting.js).
 *   dadoRail      cm: the same rail this high on the walls of 'hall' areas, while walking, broken at doors.
 *   downstands    [[x1, y1, x2, y2, soffit cm]] (plan cm): a beam over that rectangle from its soffit to the
 *                 ceiling, not in the cutaway (above its cut); the cornice runs along its faces. 3D only.
 *   fireplaces    [{ fixture, w, h, insert: [w, h], hearth: [w, d] }] (cm): that fixture is drawn as a
 *                 stone surround w wide (shelf top at h), insert and hearth (parts/fireplace.js); 3D only.
 *                 A gap in the breast (its centre in the fixture) is its recess: no lintel, filled flush
 *                 with the breast face up to the ceiling (fireplaceRecess).
 *   bayWalls      [{ a: [x, y], b: [x, y], t, sill, head, inset }] (cm): a wall t thick on the line a → b
 *                 (a bay's angled side), its window sill to head, inset (or [from a, from b]) from its ends.
 *                 3D and walking only (bayWalls); the plan is unchanged.
 * gapHeight(fi, i) → { sill, head } (m): the measured values, the head at least the sill + 0.3 and 0.3 m
 * and at most 2 cm under the ceiling, the sill clamped to [0, head − 0.15]; without data, a window
 * 0.85 / 2.1 m, anything else 0 / 2.1 m (the ceiling where that is lower). Lintels, sills, window frames
 * and glass, door architraves and leaves and the daylight all follow it. Pure. */
function gapHeight(fi, i) {
  const F = PLAN[fi], ceil = F.ceil / 100, m = F.gapHeights && F.gapHeights[i];
  if (!m) return { sill: F.gaps[i][4] ? 0.85 : 0, head: Math.min(2.1, ceil) };
  const s = Math.max(0, m[0] / 100), head = Math.min(Math.max(m[1] / 100, s + 0.3, 0.3), ceil - 0.02);
  return { sill: Math.max(0, Math.min(s, head - 0.15)), head };
}
/* Floor fi's glazed spans as openings in world metres (the shape of openings(fi), kind 'glazed', along
 * 'x'), with sill and head (m, the head 2 cm under the ceiling at most), mullions and fill as offsets
 * (m) along the span from its centre, and the gaps they replace. Pure; cached per floor. */
const SPANS = new Map();
function glazedSpans(fi) {
  if (SPANS.has(fi)) return SPANS.get(fi);
  const F = PLAN[fi], ceil = F.ceil / 100;
  const out = (F.glazedSpans || []).map((g, k) => {
    const cx = (g.x0 + g.x1) / 2, [x, z] = toWorldXZ(fi, cx, g.y), head = Math.min(g.head / 100, ceil - 0.02), fill = g.fill || [g.x0, g.x1];
    return { i: 'span' + k, kind: 'glazed', x, z, along: 'x', width: (g.x1 - g.x0) / 100, depth: g.depth / 100, clear: g.x1 - g.x0,
      sill: Math.max(0, Math.min(g.sill / 100, head - 0.15)), head, mullions: (g.mullions || []).map(m => (m - cx) / 100),
      fill: fill.map(m => (m - cx) / 100), replaces: g.replaces || [] };
  });
  SPANS.set(fi, out);
  return out;
}
/* Gap i of floor fi is replaced in 3D by a glazed span. */
const gapReplaced = (fi, i) => glazedSpans(fi).some(s => s.replaces.includes(i));
/* Floor fi's bay walls: wins, their windows (glazedSpans' shape, phi their rotation.y, s the room's side on
 * local z, jamb the wall beside the window at b), and walls, F.walls plus each bay wall's pieces [[quad]]
 * (plan cm) up to the window and from it (ring.win), which the walls, trim and cornice follow. Cached. */
const BAYS = new Map();
function bayWalls(fi) {
  if (BAYS.has(fi)) return BAYS.get(fi);
  const F = PLAN[fi], rings = [], wins = [];
  (F.bayWalls || []).forEach((w, k) => {
    const [ax, ay] = w.a, dx = w.b[0] - ax, dy = w.b[1] - ay, L = Math.hypot(dx, dy), h = w.t / 2, [i0, i1] = [].concat(w.inset, w.inset);
    const at = (t, v) => [ax + (dx * t - dy * v) / L, ay + (dy * t + dx * v) / L], quad = (t0, t1) => [[...at(t0, -h), ...at(t1, -h), ...at(t1, h), ...at(t0, h)]];
    const mid = (i0 + L - i1) / 2, [x, z] = toWorldXZ(fi, ...at(mid, 0)), head = Math.min(w.head / 100, F.ceil / 100 - 0.02);
    const b = { i: 'bay' + k, x, z, width: (L - i0 - i1) / 100, depth: w.t / 100, sill: Math.max(0, Math.min(w.sill / 100, head - 0.15)), head, phi: Math.atan2(-dy, dx),
      s: F.areas.some(a => a.k !== 'outdoor' && pointInPoly(...at(mid, 30), a.p)) ? 1 : -1, jamb: quad(L - i1, L)[0] };
    rings.push(quad(0, i0), Object.assign(quad(i0, L), { win: b })); wins.push(b);
  });
  const out = { wins, walls: rings.length ? F.walls.concat(rings) : F.walls };
  BAYS.set(fi, out);
  return out;
}
const wallRings = fi => bayWalls(fi).walls;
/* The frame of fireplace fixture p (a flat outline) on floor F: its long side is along the wall, the room
 * where an area is, the back the wall face (marched to from its front in 1 cm steps at both ends, then
 * bisected to the face; else its far side). k the axis along, c across, s the sign out into the room;
 * P(t, u) → plan [x, y], t cm along from its centre and u cm out from the back. Pure. */
function fireplaceFrame(F, p) {
  const xs = p.filter((_, i) => !(i % 2)), ys = p.filter((_, i) => i % 2), lo = [Math.min(...xs), Math.min(...ys)], hi = [Math.max(...xs), Math.max(...ys)];
  const k = hi[0] - lo[0] >= hi[1] - lo[1] ? 0 : 1, c = 1 - k, mid = (lo[k] + hi[k]) / 2, at = (a, b) => { const q = []; q[k] = a; q[c] = b; return q; };
  const inWall = q => F.walls.some(g => g.filter(r => pointInPoly(...q, r)).length % 2);
  const s = [5, 10, 20].some(d => F.areas.some(a => a.k !== 'outdoor' && pointInPoly(...at(mid, hi[c] + d), a.p))) ? 1 : -1;
  const front = s > 0 ? hi[c] : lo[c], far = s > 0 ? lo[c] : hi[c];
  let back = far;
  for (const e of [lo[k] + 3, hi[k] - 3]) for (let v = front; (v - far) * s >= 0; v -= s) {
    if (!inWall(at(e, v))) continue;
    let a = v, b = v + s;   // a in the wall, b in front of it
    if (v !== front) for (let n = 0; n < 24; n++) { const m = (a + b) / 2; if (inWall(at(e, m))) a = m; else b = m; }
    const face = v === front ? v : (a + b) / 2;
    if ((face - back) * s > 0) back = face;
    break;
  }
  return { k, c, mid, s, back, far: (far - back) * s, inWall, at, P: (t, u) => at(mid + t, back + s * u) };
}
/* Gap i of floor fi when it is the breast recess a fireplace fills (its centre in the fixture): the fill's
 * rectangle [x, y, w, h] plan cm, flush with the breast face, back to the insert's back (5 cm behind the
 * fixture or the gap, whichever is deeper) and along the face out to the wall either side (the tracing
 * leaves a slot of up to a few cm). Null for any other gap. floorGroup builds no lintel over it; the
 * fireplace part fills it, and the cornice and trim take it for the wall. Pure; cached per floor. */
const RECESSES = new Map();
function fireplaceRecess(fi, i) {
  if (!RECESSES.has(fi)) {
    const F = PLAN[fi], out = new Map();
    for (const d of F.fireplaces || []) {
      const p = F.fixtures[d.fixture];
      if (!p) continue;
      const fr = fireplaceFrame(F, p), { k, c, s } = fr;
      F.gaps.forEach(([gx, gy, gw, gh], gi) => {
        if (!pointInPoly(gx + gw / 2, gy + gh / 2, p)) return;
        const L = [gx, gy], H = [gx + gw, gy + gh], u0 = Math.min(Math.min(0, fr.far) - 5, ...[L, H].map(q => (q[c] - fr.back) * s));
        const lo = [], hi = [];
        lo[c] = Math.min(fr.back, fr.back + s * u0); hi[c] = Math.max(fr.back, fr.back + s * u0);
        // along the face, just behind it (the wall's end may slant away from the face), out to the wall
        // (half-cm steps, then bisected)
        const behind = fr.back - s * 0.02;
        for (const [q, end, dir] of [[lo, L[k], -1], [hi, H[k], 1]]) {
          let t = end, n = 0;
          while (n < 10 && !fr.inWall(fr.at(t + dir * 0.5, behind))) { t += dir * 0.5; n++; }
          if (n === 10) { q[k] = end; continue; }
          let a = t + dir * 0.5, b = t;   // a in the wall, b not
          for (let j = 0; j < 24; j++) { const m = (a + b) / 2; if (fr.inWall(fr.at(m, behind))) a = m; else b = m; }
          q[k] = (a + b) / 2;
        }
        out.set(gi, [lo[0], lo[1], hi[0] - lo[0], hi[1] - lo[1]]);
      });
    }
    RECESSES.set(fi, out);
  }
  return RECESSES.get(fi).get(i) || null;
}

/* ---------- building ---------- */
function buildBuilding() {
  V3.dirtyBuild = false;
  disposeGroup(V3.building);
  // walking at eye height sees full-height walls (cut walls would stop below the eye)
  for (const fi of floorsShown()) { const grp = floorGroup(fi, V3.cutaway && !V3.walk); grp.position.y = floorElev(fi); V3.building.add(grp); }
  // aim the sun at the building
  const b = new THREE.Box3().setFromObject(V3.building), c = b.getCenter(new THREE.Vector3());
  V3.sun.target.position.copy(c); V3.sun.position.set(c.x + 9, c.y + 18, c.z + 7);
  V3.renderer.shadowMap.needsUpdate = true; V3.walked = 0;
  V3.needRender = true;
}
/* One floor's slab, finishes, joinery, walls, openings and building parts, at floor level 0, merged into
 * one mesh per material (see mergeByMaterial). `light` ignores the UI theme (exports always use the light
 * palette); `exporting` is set by exportScene only. */
function floorGroup(fi, cutaway, light, exporting = false) {
  const FM = floorMats();
  const F = PLAN[fi], grp = new THREE.Group();
  const wallH = cutaway ? 1.1 : F.ceil / 100;
  // slab under the floor
  const ext = contentBox(F);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(ext[2] / 100 + 0.1, SLAB, ext[3] / 100 + 0.1), mat('#d8d2c8'));
  const [sx, sz] = toWorldXZ(fi, ext[0] + ext[2] / 2, ext[1] + ext[3] / 2);
  slab.position.set(sx, -SLAB / 2 - 0.002, sz); slab.receiveShadow = true; grp.add(slab);
  // floor finishes
  for (const a of F.areas) {
    const sh = new THREE.Shape(shapeFrom(a.p, fi));
    const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), FM[a.k] || FM.hall);
    m.rotation.x = -Math.PI / 2; m.position.y = 0.001; m.receiveShadow = true; grp.add(m);
  }
  // joinery: height depends on the room it sits in
  const skip = (F.voidFixtures || []).concat((F.fireplaces || []).map(f => f.fixture));
  for (const [k, p] of F.fixtures.entries()) {
    if (skip.includes(k)) continue;
    let cx = 0, cy = 0; for (let i = 0; i < p.length; i += 2) { cx += p[i]; cy += p[i + 1]; } cx /= p.length / 2; cy /= p.length / 2;
    const area = F.areas.find(a => pointInPoly(cx, cy, a.p));
    const kind = area ? area.k : 'hall';
    const h = kind === 'bed' ? 2.1 : kind === 'bath' ? 0.55 : kind === 'outdoor' ? 0.02 : 0.9;
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(shapeFrom(p, fi)), { depth: h, bevelEnabled: false });
    const m = new THREE.Mesh(g, [mat('#f4f2ee', { roughness: 0.5 }), mat(kind === 'bed' ? '#ece8e1' : '#f7f6f3', { roughness: 0.6 })]);
    m.rotation.x = -Math.PI / 2; m.castShadow = m.receiveShadow = true; grp.add(m);
  }
  // walls: warm light faces, the cut top in the plan's wall ink
  const wallMats = [mat(!light && isDark() ? '#4a4038' : '#2f2924', { roughness: 0.9 }), mat('#efebe4', { roughness: 0.92 })];
  for (const g of wallRings(fi)) {
    const sh = new THREE.Shape(shapeFrom(g[0], fi)), b = g.win;
    for (const hole of g.slice(1)) sh.holes.push(new THREE.Path(shapeFrom(hole, fi)));
    const wall = (y, h, ms = wallMats[1], s = sh) => { if (h < 0.005) return; const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }), ms); m.rotation.x = -Math.PI / 2; m.position.y = y; m.castShadow = m.receiveShadow = true; grp.add(m); };
    // a bay window's piece: under its sill, its jamb at b (its top the cut's ink in the cutaway), over its head
    if (!b) wall(0, wallH, wallMats);
    else { wall(0, Math.min(b.sill, wallH)); wall(b.sill, Math.min(b.head, wallH) - b.sill, wallMats, new THREE.Shape(shapeFrom(b.jamb, fi))); if (!cutaway) wall(b.head, F.ceil / 100 - b.head); }
  }
  // lintels and sills in wall openings (the windows part adds the frames and glass)
  F.gaps.forEach(([gx, gy, gw, gh, win], i) => {
    if (gapReplaced(fi, i)) return;
    const [cx, cz] = toWorldXZ(fi, gx + gw / 2, gy + gh / 2);
    const W = gw / 100, D = gh / 100, { sill: s, head } = gapHeight(fi, i), top = F.ceil / 100;
    // (none where the opening reaches the ceiling, nor over a breast recess the fireplace fills)
    if (!cutaway && top > head + 0.05 && !fireplaceRecess(fi, i)) { const l = new THREE.Mesh(new THREE.BoxGeometry(W, top - head, D), wallMats[1]); l.position.set(cx, head + (top - head) / 2, cz); l.castShadow = true; grp.add(l); }
    if (win && s > 0) {
      const sh = Math.min(s, wallH), sill = new THREE.Mesh(new THREE.BoxGeometry(W, sh, D), wallMats[1]); sill.position.set(cx, sh / 2, cz); grp.add(sill);
    }
  });
  // glazed spans: the wall filling the hole over the head, and the threshold (the windows part adds the glazing)
  for (const o of glazedSpans(fi)) {
    const top = F.ceil / 100, D = o.depth, [u0, u1] = o.fill;
    if (!cutaway && top > o.head + 0.005) { const l = new THREE.Mesh(new THREE.BoxGeometry(u1 - u0, top - o.head, D), wallMats[1]); l.position.set(o.x + (u0 + u1) / 2, (o.head + top) / 2, o.z); l.castShadow = true; grp.add(l); }
    if (o.sill > 0) { const sh = Math.min(o.sill, wallH), t = new THREE.Mesh(new THREE.BoxGeometry(o.width, sh, D), wallMats[1]); t.position.set(o.x, sh / 2, o.z); grp.add(t); }
    // the fill past the frame's ends (the reveal between frame and wall) is wall from the floor up
    const hw = o.width / 2, below = cutaway ? wallH : o.head;
    for (const [a0, a1] of [[u0, -hw], [hw, u1]]) if (a1 - a0 > 0.005) { const j = new THREE.Mesh(new THREE.BoxGeometry(a1 - a0, below, D), wallMats[1]); j.position.set(o.x + (a0 + a1) / 2, below / 2, o.z); j.castShadow = true; grp.add(j); }
  }
  // downstands: a beam from its soffit to the ceiling
  if (!cutaway) for (const [x, y, u, v, s] of F.downstands || []) {
    const top = F.ceil / 100, [cx, cz] = toWorldXZ(fi, (x + u) / 2, (y + v) / 2), d = new THREE.Mesh(new THREE.BoxGeometry((u - x) / 100, top - s / 100, (v - y) / 100), wallMats[1]);
    d.position.set(cx, (top + s / 100) / 2, cz); d.castShadow = true; grp.add(d);
  }
  // building parts: meshes merge with the rest, anything else (lights) is kept as it is
  const ctx = { fi, F, cutaway: !!cutaway, walking: V3.walk && !exporting, export: !!exporting, light: !!light, wallH, wallMats, mat, toWorldXZ };
  const loose = [];
  for (const part of BUILDING_PARTS) for (const o of part.build(ctx) || []) { if (o.isMesh) grp.add(o); else loose.push(o); }
  const out = mergeByMaterial(grp);
  for (const o of loose) out.add(o);
  return out;
}
/* The building is static, so a floor's meshes become one mesh per material and shadow setting: a
 * handful of draw calls instead of one or two per wall, area and fixture. Each mesh's transform is
 * baked into its vertices and each material group of a multi-material mesh goes to its material's
 * mesh; the source geometry is disposed. The merged meshes stay pickable (clicks on floors and walls). */
function mergeByMaterial(grp) {
  const buckets = new Map(), ATTRS = ['position', 'normal', 'uv'];
  for (const m of grp.children) {
    m.updateMatrix();
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
    const parts = g.groups.length ? g.groups : [{ start: 0, count: g.attributes.position.count, materialIndex: 0 }];
    for (const { start, count, materialIndex } of parts) {
      const material = Array.isArray(m.material) ? m.material[materialIndex] : m.material;
      const key = [material.uuid, m.castShadow, m.receiveShadow].join();
      if (!buckets.has(key)) buckets.set(key, { material, cast: m.castShadow, receive: m.receiveShadow, parts: [] });
      buckets.get(key).parts.push({ g, start, count });
    }
    m.geometry.dispose();
  }
  const out = new THREE.Group();
  for (const b of buckets.values()) {
    const n = b.parts.reduce((s, p) => s + p.count, 0), geo = new THREE.BufferGeometry();
    for (const a of ATTRS) {
      const size = b.parts[0].g.attributes[a].itemSize, arr = new Float32Array(n * size);
      let o = 0;
      for (const p of b.parts) { arr.set(p.g.attributes[a].array.subarray(p.start * size, (p.start + p.count) * size), o); o += p.count * size; }
      geo.setAttribute(a, new THREE.BufferAttribute(arr, size));
    }
    const mesh = new THREE.Mesh(geo, b.material);
    mesh.castShadow = b.cast; mesh.receiveShadow = b.receive; mesh.userData.merged = true;
    out.add(mesh);
  }
  for (const b of buckets.values()) for (const p of b.parts) p.g.dispose();
  return out;
}

/* ---------- furniture ---------- */
function B(g, w, h, d, color, x, y, z, o = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 0.005), Math.max(h, 0.005), Math.max(d, 0.005)), o.m || fmat(color, o.mo));
  m.position.set(x, y, z); if (o.rx) m.rotation.x = o.rx; if (o.ry) m.rotation.y = o.ry; if (o.rz) m.rotation.z = o.rz;
  m.receiveShadow = true; g.add(m); return m;
}
function Cy(g, rt, rb, h, color, x, y, z, o = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, o.seg || 28, 1, !!o.open), o.m || fmat(color, o.mo));
  m.position.set(x, y, z); if (o.sx) m.scale.x = o.sx; if (o.sz) m.scale.z = o.sz; if (o.rx) m.rotation.x = o.rx; if (o.rz) m.rotation.z = o.rz;
  m.receiveShadow = true; g.add(m); return m;
}
function legs(g, w, d, h, c, inset = 0.04, t = 0.04) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(g, t, h, t, c, sx * (w / 2 - inset), h / 2, sz * (d / 2 - inset));
}
const dk = c => shade(c, -0.25), lt = c => shade(c, 0.15);

const BUILD = {
  sofa(g, w, d, h, c, x) {
    const aw = Math.min(w * 0.1, 0.2, d * 0.24), bd = Math.min(0.24, d * 0.28), seatH = 0.42;
    B(g, w, 0.2, d, dk(c), 0, 0.14, 0); legs(g, w, d, 0.05, '#2a2420', 0.06);
    B(g, w, h - 0.05, bd, shade(c, -0.08), 0, 0.05 + (h - 0.05) / 2, -d / 2 + bd / 2);
    for (const s of [-1, 1]) B(g, aw, 0.62 - 0.05, d, shade(c, -0.04), s * (w / 2 - aw / 2), 0.05 + 0.285, 0);
    const n = (x && x.seats) || Math.max(1, Math.round((w - 2 * aw) / 0.65)), cw = (w - 2 * aw) / n;
    for (let i = 0; i < n; i++) {
      B(g, cw - 0.015, 0.16, d - bd - 0.02, lt(c), -w / 2 + aw + cw * (i + 0.5), seatH - 0.08 + 0.02, bd / 2);
      B(g, cw - 0.03, 0.42, 0.14, c, -w / 2 + aw + cw * (i + 0.5), seatH + 0.2, -d / 2 + bd + 0.05, { rx: -0.18 });
    }
  },
  armchair(g, w, d, h, c) { BUILD.sofa(g, w, d, h, c, { seats: 1 }); },
  sectional(g, w, d, h, c) {
    const t = Math.min(1.0, d * 0.48);
    const a = new THREE.Group(); BUILD.sofa(a, w - t, t, h, c, {}); a.position.set(-t / 2, 0, -d / 2 + t / 2); g.add(a);
    const b = new THREE.Group(); BUILD.sofa(b, d, t, h, c, { seats: 2 }); b.rotation.y = Math.PI / 2; b.position.set(w / 2 - t / 2, 0, 0); g.add(b);
  },
  chaise(g, w, d, h, c) {
    const sd = Math.min(0.95, d * 0.6), cw = Math.min(0.85, w * 0.36);
    const a = new THREE.Group(); BUILD.sofa(a, w, sd, h, c, { seats: 3 }); a.position.z = -d / 2 + sd / 2; g.add(a);
    B(g, cw, 0.36, d - sd + 0.05, lt(c), w / 2 - cw / 2, 0.22, -d / 2 + sd + (d - sd) / 2 - 0.03);
  },
  table(g, w, d, h, c, x) {
    const t = x && x.low ? 0.035 : 0.04;
    B(g, w, t, d, c, 0, h - t / 2, 0, { mo: { roughness: 0.55 } });
    const lc = dk(c);
    if (x && x.low) B(g, w - 0.12, 0.03, d - 0.12, lc, 0, 0.08, 0);
    legs(g, w, d, h - t, lc, 0.06, 0.05);
  },
  roundtable(g, w, d, h, c) {
    const r = w / 2, sz = d / w;
    Cy(g, r, r, 0.035, c, 0, h - 0.018, 0, { sz, mo: { roughness: 0.55 } });
    Cy(g, 0.04, 0.05, h - 0.04, dk(c), 0, (h - 0.04) / 2, 0);
    Cy(g, Math.min(r * 0.55, 0.28), Math.min(r * 0.6, 0.3), 0.03, dk(c), 0, 0.015, 0, { sz });
  },
  chair(g, w, d, h, c, x) {
    const sh = 0.46;
    legs(g, w, d, sh - 0.04, dk(c), 0.03, 0.03);
    B(g, w, 0.05, d, c, 0, sh - 0.025, 0);
    B(g, w, h - sh, 0.04, x && x.woven ? shade(c, -0.1) : c, 0, sh + (h - sh) / 2, -d / 2 + 0.03, { rx: -0.08 });
  },
  stool(g, w, d, h, c) {
    Cy(g, w / 2, w / 2 * 0.9, 0.06, c, 0, h - 0.03, 0);
    Cy(g, 0.025, 0.025, h - 0.06, '#555', 0, (h - 0.06) / 2, 0);
    Cy(g, w * 0.4, w * 0.42, 0.02, '#555', 0, 0.01, 0);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(w * 0.32, 0.01, 8, 24), fmat('#777')); ring.rotation.x = Math.PI / 2; ring.position.y = h * 0.35; g.add(ring);
  },
  bench(g, w, d, h, c, x) {
    if (x && x.soft) { B(g, w, h - 0.1, d, c, 0, 0.1 + (h - 0.1) / 2, 0); legs(g, w, d, 0.1, '#2a2420', 0.05, 0.035); return; }
    B(g, w, 0.04, d, (x && x.slats) || c, 0, h - 0.02, 0, { mo: { roughness: 0.6 } });
    legs(g, w, d, h - 0.04, dk(c), 0.05, 0.04);
  },
  cabinet(g, w, d, h, c, x) {
    B(g, w, h - 0.06, d, c, 0, 0.06 + (h - 0.06) / 2, 0, { mo: { roughness: 0.6 } });
    B(g, w - 0.04, 0.06, d - 0.04, dk(c), 0, 0.03, 0);
    if (x && x.planter) { for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(new THREE.IcosahedronGeometry(Math.min(d, 0.35) * 0.6, 1), mat(i % 2 ? FOLIAGE : shade(FOLIAGE, 0.12))); s.position.set(-w / 3 + i * w / 3, h + 0.12, 0); g.add(s); } return; }
    if (x && x.worktop) { B(g, w + 0.02, 0.03, d + 0.02, '#d7d3cc', 0, h + 0.015, 0, { mo: { roughness: 0.3 } }); return; }
    const n = x && x.drawers ? Math.max(3, Math.round(h / 0.22)) : 1, cols = Math.max(1, Math.round(w / 0.5));
    for (let i = 0; i < cols; i++) for (let j = 0; j < n; j++) {
      const fw = w / cols - 0.01, fh = (h - 0.07) / n - 0.01;
      B(g, fw, fh, 0.01, lt(c), -w / 2 + (i + 0.5) * w / cols, 0.065 + (j + 0.5) * (h - 0.07) / n, d / 2 + 0.004, { noShadow: true });
      B(g, Math.min(0.12, fw * 0.3), 0.012, 0.012, '#9b8a6a', -w / 2 + (i + 0.5) * w / cols, 0.065 + (j + 0.5) * (h - 0.07) / n + (n === 1 ? fh * 0.35 : 0), d / 2 + 0.014, { noShadow: true });
    }
  },
  wardrobe(g, w, d, h, c) {
    B(g, w, h, d, c, 0, h / 2, 0, { mo: { roughness: 0.6 } });
    const n = Math.max(2, Math.round(w / 0.5));
    for (let i = 1; i < n; i++) B(g, 0.006, h - 0.1, 0.01, dk(c), -w / 2 + i * w / n, h / 2, d / 2 + 0.004, { noShadow: true });
    for (let i = 0; i < n; i++) B(g, 0.015, 0.3, 0.02, '#8f8678', -w / 2 + (i + (i % 2 ? 0.1 : 0.9)) * w / n, h * 0.52, d / 2 + 0.015, { noShadow: true });
  },
  bookcase(g, w, d, h, c) {
    const t = 0.025;
    for (const s of [-1, 1]) B(g, t, h, d, c, s * (w / 2 - t / 2), h / 2, 0);
    B(g, w, t, d, c, 0, h - t / 2, 0); B(g, w, 0.06, d, c, 0, 0.03, 0); B(g, w, h, 0.01, shade(c, -0.15), 0, h / 2, -d / 2 + 0.005);
    const shelves = Math.max(2, Math.round(h / 0.36)), bays = Math.max(1, Math.round(w / 0.8));
    for (let b = 1; b < bays; b++) B(g, t, h, d, c, -w / 2 + b * w / bays, h / 2, 0);
    const cols = ['#8c4a3c', '#3e5a6e', '#c9a25e', '#5e7a52', '#7b5f86', '#d8d2c4', '#2f3d4c'];
    let k = 0;
    for (let i = 1; i <= shelves; i++) {
      const y = 0.06 + i * (h - 0.09) / shelves;
      if (i < shelves) B(g, w - 2 * t, t, d - 0.01, c, 0, y, 0);
      const y0 = 0.06 + (i - 1) * (h - 0.09) / shelves + t, sh = (h - 0.09) / shelves - t - 0.03;
      for (let b = 0; b < bays; b++) {
        let x = -w / 2 + b * w / bays + t + 0.01; const end = -w / 2 + (b + 1) * w / bays - t - 0.02;
        while (x < end - 0.04 && (k % 9) !== 8) { const bw = 0.02 + (k * 7 % 4) * 0.008, bh = sh * (0.7 + (k * 5 % 4) * 0.08); if (x + bw > end) break; B(g, bw, bh, d * 0.75, cols[k % cols.length], x + bw / 2, y0 + bh / 2, 0.01, { noShadow: true }); x += bw + 0.003; k++; }
        k++;
      }
    }
  },
  media(g, w, d, h, c) { B(g, w, h - 0.1, d, c, 0, 0.1 + (h - 0.1) / 2, 0, { mo: { roughness: 0.55 } }); legs(g, w, d, 0.1, '#2a2420', 0.06, 0.03); const n = Math.max(2, Math.round(w / 0.55)); for (let i = 1; i < n; i++) B(g, 0.006, h - 0.14, 0.01, dk(c), -w / 2 + i * w / n, 0.1 + (h - 0.1) / 2, d / 2 + 0.004, { noShadow: true }); },
  tv(g, w, d, h, c) { B(g, w * 0.35, 0.02, d * 0.8, '#333', 0, 0.01, 0); B(g, 0.05, h * 0.4, 0.05, '#333', 0, h * 0.2, 0); B(g, w, w * 0.57, 0.04, c, 0, h * 0.4 + w * 0.285, 0, { mo: { roughness: 0.2, metalness: 0.3 } }); },
  desk(g, w, d, h, c) {
    B(g, w, 0.035, d, c, 0, h - 0.018, 0, { mo: { roughness: 0.55 } });
    legs(g, w, d, h - 0.035, '#2b2b2b', 0.04, 0.035);
    B(g, w * 0.3, 0.2, 0.02, '#1f2226', -w * 0.05, h + 0.12, -d / 2 + 0.12); B(g, 0.03, 0.1, 0.02, '#1f2226', -w * 0.05, h + 0.05, -d / 2 + 0.12);
    B(g, w * 0.16, 0.02, d * 0.18, '#d9d9d9', 0, h + 0.01, 0.05);
  },
  cornerdesk(g, w, d, h, c) {
    const t = Math.min(0.7, w * 0.47, d * 0.47);
    B(g, w, 0.035, t, c, 0, h - 0.018, -d / 2 + t / 2); B(g, t, 0.035, d - t, c, -w / 2 + t / 2, h - 0.018, t / 2);
    for (const [x, z] of [[-w / 2 + 0.04, -d / 2 + 0.04], [w / 2 - 0.04, -d / 2 + 0.04], [w / 2 - 0.04, -d / 2 + t - 0.04], [-w / 2 + 0.04, d / 2 - 0.04], [-w / 2 + t - 0.04, d / 2 - 0.04]]) B(g, 0.035, h - 0.035, 0.035, '#2b2b2b', x, (h - 0.035) / 2, z);
  },
  officechair(g, w, d, h, c) {
    for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5; B(g, 0.32, 0.03, 0.04, '#333', Math.cos(a) * 0.16, 0.06, Math.sin(a) * 0.16, { ry: -a }); }
    Cy(g, 0.025, 0.025, 0.38, '#444', 0, 0.26, 0);
    B(g, w * 0.75, 0.08, d * 0.7, c, 0, 0.48, 0.02);
    B(g, w * 0.7, h - 0.55, 0.06, c, 0, 0.55 + (h - 0.55) / 2, -d * 0.32, { rx: -0.12 });
  },
  bed(g, w, d, h, c) {
    const fh = 0.32, mh = 0.22;
    B(g, w, fh - 0.06, d, c, 0, 0.06 + (fh - 0.06) / 2, 0); legs(g, w, d, 0.06, '#2a2420', 0.08, 0.05);
    B(g, w - 0.06, mh, d - 0.12, '#f3f1ec', 0, fh + mh / 2, 0.03);
    B(g, w, h, 0.08, shade(c, -0.08), 0, h / 2, -d / 2 + 0.04);
    const n = w > 1.1 ? 2 : 1, pw = (w - 0.2) / n;
    for (let i = 0; i < n; i++) B(g, pw - 0.06, 0.12, 0.34, '#ffffff', -w / 2 + 0.1 + pw * (i + 0.5), fh + mh + 0.06, -d / 2 + 0.3);
    B(g, w - 0.02, 0.06, d * 0.62, shade(c, 0.1), 0, fh + mh + 0.02, d / 2 - d * 0.31 - 0.04);
  },
  bunk(g, w, d, h, c) {
    for (const y of [0, 1.0]) { const s = new THREE.Group(); (FURNITURE_OVERRIDES.bed || BUILD.bed)(s, w, d, 0.3, c); s.position.y = y; g.add(s); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(g, 0.05, h, 0.05, dk(c), sx * (w / 2 - 0.025), h / 2, sz * (d / 2 - 0.025));
    for (let i = 1; i < 5; i++) B(g, 0.03, 0.03, 0.3, dk(c), -w / 2 - 0.02, i * 0.25, d / 2 - 0.25, { ry: Math.PI / 2 });
  },
  cot(g, w, d, h, c) {
    B(g, w - 0.04, 0.1, d - 0.04, '#fbfaf7', 0, 0.35, 0);
    for (const s of [-1, 1]) { B(g, w, 0.04, 0.03, c, 0, h - 0.02, s * (d / 2 - 0.015)); B(g, 0.03, 0.04, d, c, s * (w / 2 - 0.015), h - 0.02, 0); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(g, 0.04, h, 0.04, c, sx * (w / 2 - 0.02), h / 2, sz * (d / 2 - 0.02));
    for (let x = -w / 2 + 0.06; x < w / 2 - 0.04; x += 0.07) for (const s of [-1, 1]) B(g, 0.015, h - 0.35, 0.015, c, x, 0.35 + (h - 0.35) / 2, s * (d / 2 - 0.015), { noShadow: true });
  },
  nightstand(g, w, d, h, c) { BUILD.cabinet(g, w, d, h, c, { drawers: true }); BUILD.lamp(g, 0.18, 0.18, 0.4, '#c9a46a', h); },
  ottoman(g, w, d, h, c, x) { B(g, w, h - 0.05, d, c, 0, 0.05 + (h - 0.05) / 2, 0, { mo: { roughness: 0.95 } }); legs(g, w, d, 0.05, '#2a2420', 0.05, 0.035); if (x && x.futon) for (let i = 1; i < 3; i++) B(g, 0.01, h - 0.06, d - 0.02, dk(c), -w / 2 + i * w / 3, 0.05 + (h - 0.05) / 2, 0, { noShadow: true }); },
  roundottoman(g, w, d, h, c) { Cy(g, w / 2, w / 2, h, c, 0, h / 2, 0, { sz: d / w, mo: { roughness: 0.95 } }); },
  mirror(g, w, d, h, c) { const m = B(g, w, h, 0.03, c, 0, h / 2, 0, { rx: -0.12 }); const gl = B(g, w - 0.06, h - 0.06, 0.005, '#cfe3ee', 0, h / 2, 0.02, { rx: -0.12, mo: { roughness: 0.02, metalness: 0.9 } }); gl.position.z = 0.018; m.position.z = 0; },
  piano(g, w, d, h, c) { B(g, w, h, d * 0.6, c, 0, h / 2, -d * 0.2, { mo: { roughness: 0.25 } }); B(g, w - 0.1, 0.04, d * 0.25, '#f6f4ee', 0, 0.72, d * 0.2); B(g, w, 0.06, d * 0.3, c, 0, 0.67, d * 0.18, { mo: { roughness: 0.25 } }); },
  fireplace(g, w, d, h, c) { B(g, w, h, d, c, 0, h / 2, 0); B(g, w * 0.5, h * 0.55, 0.02, '#2b2624', 0, h * 0.275, d / 2 + 0.005, { noShadow: true }); B(g, w + 0.08, 0.05, d + 0.06, shade(c, -0.05), 0, h + 0.025, 0); },
  appliance(g, w, d, h, c, x) { B(g, w, h, d, c, 0, h / 2, 0, { mo: { roughness: 0.35, metalness: 0.2 } }); if (x && x.drum) Cy(g, 0.17, 0.17, 0.02, '#9aa2aa', 0, h * 0.45, d / 2 + 0.005, { rx: Math.PI / 2 }); if (x && x.hob) B(g, w * 0.9, 0.012, d * 0.8, '#151618', 0, h + 0.006, 0); },
  trolley(g, w, d, h, c) { for (const y of [0.15, h / 2, h - 0.02]) B(g, w, 0.02, d, c, 0, y, 0); legs(g, w, d, h, '#333', 0.02, 0.02); },
  bath(g, w, d, h, c) { B(g, w, h, d, c, 0, h / 2, 0, { mo: { roughness: 0.2 } }); B(g, w - 0.14, 0.02, d - 0.14, '#dfeaf0', 0, h - 0.009, 0, { noShadow: true }); },
  rug(g, w, d, h, c, x, it) { const m = B(g, w, 0.012, d, c, 0, 0.006, 0, { m: rugMaterial(it) }); m.castShadow = false; },
  roundrug(g, w, d, h, c, x, it) { Cy(g, w / 2, w / 2, 0.012, c, 0, 0.006, 0, { sz: d / w, m: rugMaterial(it), seg: 48 }); },
  lamp(g, w, d, h, c, base) {
    base = typeof base === 'number' ? base : 0;
    Cy(g, w * 0.45, w * 0.5, 0.025, c, 0, base + 0.012, 0); Cy(g, 0.012, 0.012, h - 0.25, c, 0, base + (h - 0.25) / 2, 0);
    Cy(g, w * 0.42, w * 0.6, 0.26, '#f1ece3', 0, base + h - 0.13, 0, { open: true, mo: { emissive: new THREE.Color('#fff3e2'), emissiveIntensity: 0.35, side: THREE.DoubleSide } });
  },
  arclamp(g, w, d, h, c) {
    Cy(g, w / 2, w / 2, 0.04, '#555', 0, 0.02, -d / 2 + w / 2);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.04, -d / 2 + w / 2), new THREE.Vector3(0, h * 1.25, -d / 2 + w / 2), new THREE.Vector3(0, h * 0.85, d / 2 - 0.15));
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 30, 0.012, 8), fmat(c, { metalness: 0.6, roughness: 0.3 })); g.add(tube);
    const sh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), fmat(c, { side: THREE.DoubleSide, metalness: 0.6, roughness: 0.3 })); sh.position.set(0, h * 0.85 - 0.02, d / 2 - 0.15); g.add(sh);
  },
  plant(g, w, d, h, c) {
    const r = Math.min(w, d) / 2;
    Cy(g, r * 0.55, r * 0.45, Math.min(0.4, h * 0.3), '#8d6e57', 0, Math.min(0.4, h * 0.3) / 2, 0);
    const n = Math.max(4, Math.round(h * 5));
    for (let i = 0; i < n; i++) {
      const t = i / n, a = i * 2.4, rr = r * (0.3 + 0.7 * Math.sin(t * Math.PI) * 0.8);
      const s = new THREE.Mesh(new THREE.IcosahedronGeometry(r * 0.42, 0), mat(i % 2 ? FOLIAGE : shade(FOLIAGE, 0.14), { flatShading: true }));
      s.position.set(Math.cos(a) * rr, Math.min(0.4, h * 0.3) + t * (h - Math.min(0.4, h * 0.3)), Math.sin(a) * rr); g.add(s);
    }
  },
  screen(g, w, d, h, c) { const n = 3, pw = w / n; for (let i = 0; i < n; i++) B(g, Math.hypot(pw, d) - 0.01, h, 0.02, c, -w / 2 + pw * (i + 0.5), h / 2 + 0.02, 0, { ry: (i % 2 ? 1 : -1) * Math.atan2(d, pw) }); },
  lounger(g, w, d, h, c) { B(g, w, 0.06, d * 0.65, c, 0, h, d * 0.17); B(g, w, 0.06, d * 0.35, c, 0, h + 0.18, -d * 0.3, { rx: 0.6 }); legs(g, w, d * 0.9, h, '#888', 0.03, 0.03); },
  parasol(g, w, d, h, c) { Cy(g, w / 2, w / 2, 0.08, '#555', 0, 0.04, 0); Cy(g, 0.02, 0.02, h, '#ddd', 0, h / 2, 0); const cone = new THREE.Mesh(new THREE.ConeGeometry(1.35, 0.4, 8, 1, true), fmat(c, { side: THREE.DoubleSide })); cone.position.y = h - 0.15; g.add(cone); },
  bike(g, w, d, h, c) {
    for (const s of [-1, 1]) { const wh = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.02, 8, 32), fmat('#1d1d1d')); wh.position.set(s * (w / 2 - 0.36), 0.36, 0); wh.rotation.y = 0; g.add(wh); }
    B(g, w * 0.55, 0.03, 0.03, c, 0, 0.55, 0, { rz: 0.15 }); B(g, 0.03, 0.5, 0.03, c, -0.15, 0.6, 0, { rz: -0.3 }); B(g, 0.04, 0.03, d * 0.8, '#222', w / 2 - 0.42, 0.95, 0); B(g, 0.2, 0.04, 0.08, '#222', -0.25, 0.85, 0);
  },
  car(g, w, d, h, c) {
    B(g, w, h * 0.45, d, c, 0, 0.18 + h * 0.225, 0, { mo: { roughness: 0.35, metalness: 0.4 } });
    B(g, w * 0.86, h * 0.35, d * 0.5, '#2a3640', 0, 0.18 + h * 0.45 + h * 0.175, -d * 0.03, { mo: { roughness: 0.15, metalness: 0.5 } });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) Cy(g, 0.32, 0.32, 0.22, '#1b1d20', sx * (w / 2 - 0.1), 0.32, sz * (d / 2 - 0.75), { rz: Math.PI / 2 });
  },
  radiator(g, w, d, h, c) { B(g, w, h, d, c, 0, 0.15 + h / 2, 0, { mo: { roughness: 0.4 } }); },
  // keep-clear zones: a muted terracotta wash, not a piece
  zone(g, w, d, h) { B(g, w, 0.01, d, ZONE3D, 0, 0.01, 0, { m: mat(ZONE3D, { transparent: true, opacity: 0.3, depthWrite: false }) }); },
  console(g, w, d, h, c) { B(g, w, 0.04, d, c, 0, h - 0.02, 0); B(g, w - 0.04, 0.03, d - 0.04, c, 0, 0.18, 0); legs(g, w, d, h - 0.04, dk(c), 0.03, 0.03); },
  coatstand(g, w, d, h, c) { Cy(g, w * 0.4, w * 0.45, 0.03, c, 0, 0.015, 0); Cy(g, 0.015, 0.015, h, c, 0, h / 2, 0); for (let i = 0; i < 4; i++) B(g, 0.12, 0.012, 0.012, c, Math.cos(i * 1.57) * 0.05, h - 0.1, Math.sin(i * 1.57) * 0.05, { ry: -i * 1.57, rz: 0.4 }); },
};

/* Rugs reuse their 2D drawing as a texture. The cache keeps only rugs in the last furniture build. */
const RUG_TEX = new Map();
let rugsUsed = null;
function rugMaterial(it) {
  const D = def(it.ref), col = muted3d(D.color), key = [it.ref, col, it.w, it.d].join('|');
  if (rugsUsed) rugsUsed.add(key);
  if (RUG_TEX.has(key)) return RUG_TEX.get(key);
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-it.w / 2 - 5} ${-it.d / 2} ${Number(it.w) + 10} ${Number(it.d)}" width="512" height="${Math.round(512 * it.d / (it.w + 10))}">${iconMarkup(D.shape, it.w, it.d, col, D.extra)}</svg>`;
  const img = new Image();
  // resolves once the texture is on (or failed); exports wait for it
  m.userData.ready = new Promise(done => {
    img.onload = () => {
      if (!m.userData.disposed) { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.repeat.set((it.w) / (it.w + 10), 1); t.offset.set(5 / (it.w + 10), 0); m.map = t; m.needsUpdate = true; V3.needRender = true; }
      done();
    };
    img.onerror = done;
  });
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  RUG_TEX.set(key, m);
  return m;
}

/* Contact shadows: one soft radial blob (a canvas texture in the material cache, so clearMats
 * disposes it), on a plane per piece sized to its footprint; its geometry goes with the furniture. */
function blobMaterial() {
  const key = 'contact-shadow';
  if (MATS.has(key)) return MATS.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.45, 'rgba(0,0,0,.7)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const m = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0x2a2018, transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  MATS.set(key, m);
  return m;
}
function contactShadow(g, w, d) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.25 + 0.12, d * 1.25 + 0.12), blobMaterial());
  // just above a rug's top face (rugs are 12 mm), so pieces standing on rugs keep their shadow
  m.rotation.x = -Math.PI / 2; m.position.y = 0.012; m.renderOrder = 1;
  m.userData.contact = true; m.raycast = () => {};
  g.add(m);
}
/* A piece's bounds without its contact shadow (selection outline). Piece geometry never changes after
 * it is built, so each mesh's bounding box is computed once. */
const partBox = new THREE.Box3();
function pieceBox(g, box = new THREE.Box3()) {
  box.makeEmpty();
  g.updateWorldMatrix(true, true);
  g.traverse(o => {
    if (!o.isMesh || o.userData.contact) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    box.union(partBox.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
  });
  return box;
}

/* One piece, placed on its floor with that floor's level at y0, in its neutral tone (rugs in a muted
 * version of their colour). `contact` adds the contact shadow (on screen; not in the GLB). */
function pieceGroup(it, y0, contact = true) {
  const D = def(it.ref), g = new THREE.Group(), rug = isRug(it);
  (FURNITURE_OVERRIDES[D.shape] || BUILD[D.shape] || BUILD.cabinet)(g, it.w / 100, it.d / 100, (it.h || D.h) / 100, rug ? muted3d(D.color) : tone3d(D.color), D.extra, it);
  if (contact && !rug && D.shape !== 'zone') contactShadow(g, it.w / 100, it.d / 100);
  const [X, Z] = toWorldXZ(it.f, it.x, it.y);
  g.position.set(X, y0 + (isRug(it) ? 0.001 : 0.003), Z);
  g.rotation.y = -it.rot * Math.PI / 180;
  g.userData.id = it.id;
  return g;
}
function buildFurniture() {
  V3.dirtyFurn = false;
  disposeGroup(V3.furniture);
  dropWalkCache();
  const shown = new Set(floorsShown());
  rugsUsed = new Set();
  for (const it of layout().items) if (shown.has(it.f)) V3.furniture.add(pieceGroup(it, floorElev(it.f)));
  for (const [k, m] of RUG_TEX) if (!rugsUsed.has(k)) { m.userData.disposed = true; disposeMaterial(m); RUG_TEX.delete(k); }
  rugsUsed = null;
  if (V3.selBox) { V3.scene.remove(V3.selBox); V3.selBox.geometry.dispose(); V3.selBox.material.dispose(); V3.selBox = null; }
  const sel = V3.furniture.children.filter(g => S.sel.has(g.userData.id));
  if (sel.length) {
    const box = new THREE.Box3(), one = new THREE.Box3(); sel.forEach(g => box.union(pieceBox(g, one)));
    V3.selBox = new THREE.Box3Helper(box, new THREE.Color(isDark() ? SEL3D.dark : SEL3D.light)); V3.scene.add(V3.selBox);
  }
  V3.needRender = true;
}

/* Everything on show: the building and the furniture (pieces can sit outside the slab). */
function shownBox() { return new THREE.Box3().setFromObject(V3.building).union(new THREE.Box3().setFromObject(V3.furniture)); }

/* Near plane scaled with the viewing distance, so floor finishes 3 mm above the slab don't z-fight from afar. */
const nearFor = dist => clamp(dist / 200, 0.05, 0.5);
const VIEW_DIR = new THREE.Vector3(0.42, 1.05, 0.62).normalize();
/* Place `camera` on `dir` from the box centre, at the nearest distance where every corner of the box
 * fits both the vertical and the horizontal field of view, with `margin` to spare. */
function fitCamera(camera, box, dir = VIEW_DIR, margin = 1.08) {
  const c = box.getCenter(new THREE.Vector3()), d = dir.clone().normalize();
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), d).normalize(), up = new THREE.Vector3().crossVectors(d, right);
  const tv = Math.tan(camera.fov * Math.PI / 360), th = tv * camera.aspect, v = new THREE.Vector3();
  let dist = 1;
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    v.set(x, y, z).sub(c);
    const depth = v.dot(d);
    dist = Math.max(dist, depth + 0.5, depth + Math.abs(v.dot(right)) * margin / th, depth + Math.abs(v.dot(up)) * margin / tv);
  }
  camera.position.copy(c).addScaledVector(d, dist); camera.lookAt(c);
  camera.near = nearFor(dist); camera.far = Math.max(300, dist * 3); camera.updateProjectionMatrix();
  return { target: c, dist };
}
function frame3d() {
  sync3d();
  const b = shownBox();
  if (b.isEmpty()) return;
  const { target, dist } = fitCamera(V3.camera, b);
  V3.controls.target.copy(target); V3.controls.maxDistance = Math.max(80, dist * 1.5);
  V3.controls.update();
  V3.userOrbited = false; V3.wantFrame = false; V3.needRender = true;
}
/* Re-frame on the next 3D frame (scope, spread, floor or size change) unless the user has orbited since the last frame. */
function autoFrame3d() { if (V3.ready && !V3.userOrbited) V3.wantFrame = true; }

/* ---------- 3D pointer: select and drag pieces on the floor ---------- */
function setup3dPointer(el) {
  const ray = new THREE.Raycaster(), v = new THREE.Vector2();
  const pick = e => { const r = el.getBoundingClientRect(); v.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(v, V3.camera); };
  el.addEventListener('pointerdown', e => {
    blurInspector();
    if (V3.walk) { if (e.button === 0) { V3.look = { x: e.clientX, y: e.clientY, moved: 0 }; el.setPointerCapture(e.pointerId); } return; }
    if (e.button !== 0) return;
    pick(e);
    const hit = ray.intersectObjects(V3.furniture.children, true)[0];
    if (!hit) { V3.downAt = [e.clientX, e.clientY]; return; }
    let o = hit.object; while (o && !o.userData.id) o = o.parent;
    const it = layout().items.find(i => i.id === o.userData.id); if (!it) return;
    if (it.f !== S.view.floor) setFloor(it.f); // also rebuilds the building for the new floor
    S.sel.clear(); S.sel.add(it.id); S.selNote = null; S.selMeasure = null;
    renderAll();
    if (it.locked) return;
    V3.controls.enabled = false; el.setPointerCapture(e.pointerId);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -floorElev(it.f));
    const p = new THREE.Vector3(); ray.ray.intersectPlane(plane, p);
    begin(); V3.drag = { it, plane, ox: it.x - (p.x * 100 - PLAN[it.f].origin[0]), oy: it.y - (p.z * 100 - PLAN[it.f].origin[1]), moved: false };
  });
  el.addEventListener('pointermove', e => {
    if (V3.walk && V3.look) {
      const dx = e.clientX - V3.look.x, dy = e.clientY - V3.look.y;
      Object.assign(V3.look, { x: e.clientX, y: e.clientY, moved: V3.look.moved + Math.abs(dx) + Math.abs(dy) });
      // looking round takes over from a glide (a click's few pixels of jitter do not)
      if (V3.look.moved > WALK.clickPx) cancelGlide();
      V3.yaw -= dx * WALK.look; V3.pitch = clamp(V3.pitch - dy * WALK.look, -WALK.pitch, WALK.pitch);
      placeWalker(); return;
    }
    if (!V3.drag) return;
    pick(e); const p = new THREE.Vector3(); if (!ray.ray.intersectPlane(V3.drag.plane, p)) return;
    const it = V3.drag.it, F = PLAN[it.f];
    let x = p.x * 100 - F.origin[0] + V3.drag.ox, y = p.z * 100 - F.origin[1] + V3.drag.oy;
    if (S.view.snap && !e.altKey) { x = Math.round(x / 5) * 5; y = Math.round(y / 5) * 5; }
    it.x = round1(x); it.y = round1(y); V3.drag.moved = true;
    const g = V3.furniture.children.find(g => g.userData.id === it.id);
    if (g) {
      const [X, Z] = toWorldXZ(it.f, it.x, it.y); g.position.x = X; g.position.z = Z;
      // the selection box moves with the piece: its bounds relative to the piece, taken once per drag
      if (V3.selBox) {
        if (V3.drag.g !== g) { V3.drag.g = g; V3.drag.box = pieceBox(g).translate(g.position.clone().negate()); }
        V3.selBox.box.copy(V3.drag.box).translate(g.position);
      }
      V3.moved = true; V3.needRender = true;
    }
  });
  const up = e => {
    if (V3.walk) {
      const l = V3.look; V3.look = null;
      if (l && l.moved <= WALK.clickPx && e.type === 'pointerup') { pick(e); clickInWalk(ray); }
      return;
    }
    if (V3.drag) { const moved = V3.drag.moved; V3.drag = null; V3.controls.enabled = true; if (moved) { commit('Move'); renderAll(); } else H.pending = null; return; }
    if (V3.downAt && Math.hypot(e.clientX - V3.downAt[0], e.clientY - V3.downAt[1]) < 4 && S.sel.size) { S.sel.clear(); renderAll(); }
    V3.downAt = null;
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}

/* ---------- rooms and viewpoints ---------- */
const EYE = 1.6;   // walking eye height, m

/* A room's floor polygon (plan cm): the area its label is tied to or, for a label drawn outside
 * every area (a small WC), the nearest area of the same kind that no other label claims. */
function roomPoly(f, li) {
  const F = PLAN[f], l = F.labels[li];
  if (!l) return null;
  if (l.area >= 0) return F.areas[l.area].p;
  const claimed = new Set(F.labels.map(x => x.area));
  let best = null, bd = 260;
  F.areas.forEach((a, i) => {
    if (claimed.has(i) || a.k !== l.k) return;
    let cx = 0, cy = 0; for (let k = 0; k < a.p.length; k += 2) { cx += a.p[k]; cy += a.p[k + 1]; }
    const d = Math.hypot(cx / (a.p.length / 2) - l.x, cy / (a.p.length / 2) - l.y);
    if (d < bd) { bd = d; best = a.p; }
  });
  return best;
}
/* The rooms "Go to room" offers on floor f: indoor rooms first, then outside spaces; rooms under
 * 1 m² and labels with no floor area (voids) are left out. {i: label index, name, outdoor, poly}. */
function roomList(f) {
  const out = PLAN[f].labels.map((l, i) => ({ i, name: l.n, outdoor: l.k === 'outdoor', poly: roomPoly(f, i) }))
    .filter(r => r.poly && polyArea(r.poly) >= 1e4);
  return [...out.filter(r => !r.outdoor), ...out.filter(r => r.outdoor)];
}
/* Can a person stand at plan point (x, y) on floor f with `r` cm clear all round? Walls, joinery,
 * sanitaryware and off-plan cells block (the occupancy raster), and with `items` so do solid pieces. */
function clearAt(f, x, y, r, items) {
  const ok = (px, py) => { const c = cell(f, px, py); return c === 1 || c === 2; };
  if (!ok(x, y)) return false;
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; if (!ok(x + Math.cos(a) * r, y + Math.sin(a) * r)) return false; }
  return !items || !items.some(it => containsPoint(it, x, y, r));
}
/*
 * roomViewpoint(f, room) → where to stand in a room and which way to look, or null.
 *   f     floor index
 *   room  label index on that floor, or the room's name
 * The best viewpoint is the clear point in the room (45 cm from walls, joinery and solid pieces,
 * searched on a grid) with the longest unobstructed view along one of 16 directions (views may run
 * on through doorways), looking along that view; as in the reference planner's floorGeom.
 * Returns plan and world values:
 *   x, y    plan point, cm             pos    [X, Y, Z] world camera position, m (Y = floor level + eye)
 *   yaw     rad, the walker's convention (view direction (-sin yaw, 0, -cos yaw)); pitch 0
 *   eye     eye height above the floor, m (EYE)
 */
function roomViewpoint(f, room) {
  const F = PLAN[f]; if (!F) return null;
  const li = typeof room === 'number' ? room : F.labels.findIndex(l => l.n === room);
  const poly = roomPoly(f, li); if (!poly) return null;
  // labels sharing one area (a garden and its terrace) each take the part nearer to them
  const mates = F.labels.filter((l, i) => i !== li && roomPoly(f, i) === poly), me = F.labels[li];
  const mine = (x, y) => mates.every(l => Math.hypot(l.x - x, l.y - y) >= Math.hypot(me.x - x, me.y - y));
  const xs = poly.filter((_, k) => !(k % 2)), ys = poly.filter((_, k) => k % 2);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const step = Math.max(25, Math.min(x1 - x0, y1 - y0) / 8), DIRS = 16, items = floorItems(f).filter(solid);
  const run = (x, y, a) => { const dx = Math.cos(a), dy = Math.sin(a); let d = 0; while (d < 1200 && clearAt(f, x + dx * (d + 15), y + dy * (d + 15), 0)) d += 15; return d; };
  let best = null;
  for (const [r, its] of [[45, items], [28, items], [28, null]]) {
    for (let x = x0 + step / 2; x < x1; x += step) for (let y = y0 + step / 2; y < y1; y += step) {
      if (!pointInPoly(x, y, poly) || !mine(x, y) || !clearAt(f, x, y, r, its)) continue;
      for (let i = 0; i < DIRS; i++) { const a = i / DIRS * Math.PI * 2, d = run(x, y, a); if (!best || d > best.d) best = { x, y, a, d }; }
    }
    if (best) break;
  }
  // nowhere clear (a tiny or crowded room): stand at the label, looking down the plan
  if (!best) best = { x: me.x, y: me.y, a: Math.PI / 2 };
  const [X, Z] = toWorldXZ(f, best.x, best.y);
  return { x: best.x, y: best.y, pos: [X, floorElev(f) + EYE, Z], yaw: Math.atan2(-Math.cos(best.a), -Math.sin(best.a)), pitch: 0, eye: EYE };
}
/* The room a walk starts in by default: the floor's main indoor room (one with dimensions). */
function defaultRoom(f) {
  const rooms = roomList(f), dims = rooms.find(r => !r.outdoor && PLAN[f].labels[r.i].dims);
  return (dims || rooms[0] || { i: 0 }).i;
}

/* ---------- walk-through ---------- */
/* Where the walker can stand on floor f (walkable), kept until the pieces, the layout or the floor
 * change: pieces redrawn on the plan (renderItems) or in 3D (buildFurniture) drop it. */
let walkCache = null;
function floorWalk(f) {
  const L = layout();
  if (!walkCache || walkCache.f !== f || walkCache.L !== L) walkCache = { f, L, wk: walkable(f) };
  return walkCache.wk;
}
function dropWalkCache() { walkCache = null; }
/* Where a walk starts when a floor has no room viewpoint: its main room's label, or the floor's centre. */
function fallbackViewpoint(f) {
  const F = PLAN[f], l = F.labels[defaultRoom(f)], x = l ? l.x : F.w / 2, y = l ? l.y : F.h / 2;
  return { x, y, yaw: 0, pitch: 0, eye: EYE };
}
/* Walk on or off. `vp` (a roomViewpoint of room `li`) says where to start; by default the floor's
 * main room. */
function setWalk(on, vp, li) {
  const was = V3.walk;
  V3.walk = on; $('walkBtn').setAttribute('aria-pressed', String(on));
  $('walkHelp').hidden = !on;
  V3.controls.enabled = !on;
  V3.glide = null; V3.look = null; V3.keys.clear(); resetWalkSpeeds(); V3.lastWp = null;
  if (was !== on) mark3d(true);   // full-height walls while walking, the cutaway again after
  if (on) {
    const f = S.view.floor;
    if (!vp) { li = defaultRoom(f); vp = roomViewpoint(f, li) || fallbackViewpoint(f); }
    // start where the walker fits (the viewpoint nearly always is such a place), and not in a
    // pocket the pieces close off: then in the room's largest open stretch of floor
    const wk = floorWalk(f), poly = li != null && roomPoly(f, li);
    let p = nearestStand(wk, vp, WALK.radius, 45) || { x: vp.x, y: vp.y };
    if (poly) p = openStart(wk, p, poly) || p;
    V3.wp = p; V3.eye = vp.eye || EYE; V3.yaw = vp.yaw; V3.pitch = vp.pitch || 0;
    V3.camera.near = 0.05; V3.camera.updateProjectionMatrix();
    placeWalker();
    $('view3d').focus();
  } else { V3.wp = null; frame3d(); }
  $('plan').classList.toggle('walking', on);
  renderDynamic();   // the marker, and room names as walk targets
  V3.needRender = true;
}
/* "Go to room": walk from the room's best viewpoint. */
function goToRoom(li) {
  const vp = roomViewpoint(S.view.floor, li);
  if (vp) setWalk(true, vp, li);
}
/* While walking: walk along a route to the room's best viewpoint (or, when pieces close it off, the
 * nearest open floor of the room), turning to its view at the end (straight there when no route
 * reaches it). */
function walkToRoom(li) {
  const f = S.view.floor, vp = roomViewpoint(f, li), poly = roomPoly(f, li);
  if (!vp) return;
  const to = (poly && openStart(floorWalk(f), vp, poly)) || vp;
  if (!glideTo({ x: to.x, y: to.y }, vp.yaw)) setWalk(true, vp, li);
}
/* Glide along a route from the walker to plan point p (snapped to where the walker fits); false when
 * no route reaches it. */
function glideTo(p, endYaw) {
  const path = walkRoute(floorWalk(S.view.floor), V3.wp, p);
  if (!path) return false;
  resetWalkSpeeds();
  V3.glide = makeGlide(path, V3.yaw, endYaw);
  V3.needRender = true;
  return true;
}
function cancelGlide() { V3.glide = null; }
function resetWalkSpeeds() { V3.vel = { fwd: { x: 0, v: 0 }, side: { x: 0, v: 0 }, turn: { x: 0, v: 0 }, lift: { x: 0, v: 0 } }; }
/* A click in 3D while walking (the ray is set): a piece selects it; the floor (rugs count as floor)
 * walks there. */
function clickInWalk(ray) {
  const f = S.view.floor;
  const hit = ray.intersectObjects([V3.building, V3.furniture], true).find(h => !h.object.userData.contact);
  if (!hit) return;
  let o = hit.object; while (o && !o.userData.id) o = o.parent;
  const it = o && layout().items.find(i => i.id === o.userData.id);
  if (it && it.f !== f) return;   // a piece on a lower floor (Up to this floor)
  if (it && !isRug(it)) { S.sel.clear(); S.sel.add(it.id); S.selNote = null; S.selMeasure = null; renderAll(); return; }
  if (hit.point.y < floorElev(f) - 0.05) return;   // a lower floor seen through a stair void
  const o0 = PLAN[f].origin;
  glideTo({ x: hit.point.x * 100 - o0[0], y: hit.point.z * 100 - o0[1] });
}
/* Put the camera where the walker stands and looks, and the plan marker with it (the camera moved:
 * the next frame renders at pixel ratio 1). */
function placeWalker() {
  const f = S.view.floor, [X, Z] = toWorldXZ(f, V3.wp.x, V3.wp.y), c = V3.camera, cp = Math.cos(V3.pitch);
  c.position.set(X, floorElev(f) + V3.eye, Z);
  c.lookAt(X - Math.sin(V3.yaw) * cp, c.position.y + Math.sin(V3.pitch), Z - Math.cos(V3.yaw) * cp);
  // the shadow map is drawn again every SHADOW_WALK walked
  if (V3.lastWp) {
    V3.walked += Math.hypot(V3.wp.x - V3.lastWp.x, V3.wp.y - V3.lastWp.y);
    if (V3.walked >= SHADOW_WALK) { V3.renderer.shadowMap.needsUpdate = true; V3.walked = 0; }
  }
  V3.lastWp = { x: V3.wp.x, y: V3.wp.y };
  V3.moved = true; V3.needRender = true;
  renderWalker();
}
/* One frame of walking: a glide, or the keys' eased speeds (W S / ↑ ↓ forward and back, A D to the
 * side, ← → turn, Q E / PgDn PgUp eye height), with collision. True while anything moved. */
function walkStep(dt) {
  if (!V3.wp) return false;
  if (V3.glide) {
    const g = V3.glide.step(dt);
    V3.wp = g.pos; V3.yaw = g.yaw; if (g.done) V3.glide = null;
    placeWalker(); return true;
  }
  const k = V3.keys, on = (...n) => n.some(x => k.has(x)) ? 1 : 0, v = V3.vel;
  const fwd = on('w', 'arrowup') - on('s', 'arrowdown'), side = on('d') - on('a'), turn = on('arrowleft') - on('arrowright'), lift = on('e', 'pageup') - on('q', 'pagedown');
  if (!fwd && !side && !turn && !lift && Object.values(v).every(s => !s.x && !s.v)) return false;
  v.fwd = springStep(v.fwd, fwd * WALK.speed, dt, EASE_OMEGA, 1);
  v.side = springStep(v.side, side * WALK.speed, dt, EASE_OMEGA, 1);
  v.turn = springStep(v.turn, turn * WALK.turn, dt, EASE_OMEGA, 1e-3);
  v.lift = springStep(v.lift, lift * WALK.lift, dt, EASE_OMEGA, 1);
  if (v.turn.x) V3.yaw += v.turn.x * dt;
  if (v.lift.x) V3.eye = clamp(V3.eye + v.lift.x * dt / 100, WALK.eyeMin, WALK.eyeMax);
  if (v.fwd.x || v.side.x) {
    const s = Math.sin(V3.yaw), c = Math.cos(V3.yaw), f = v.fwd.x * dt, sd = v.side.x * dt;
    V3.wp = floorWalk(S.view.floor).move(V3.wp, { x: V3.wp.x - s * f + c * sd, y: V3.wp.y - c * f - s * sd }, WALK.radius);
  }
  placeWalker();
  return true;
}
/* The Go to room menu lists the current floor's rooms (rebuilt when the floor changes). */
let roomMenuFloor = -1;
function renderRoomMenu() {
  const el = $('roomGo'); if (!el || roomMenuFloor === S.view.floor) return;
  roomMenuFloor = S.view.floor;
  const rooms = roomList(S.view.floor), opt = r => `<option value="${Number(r.i)}">${esc(r.name)}</option>`;
  const inside = rooms.filter(r => !r.outdoor), outside = rooms.filter(r => r.outdoor);
  el.innerHTML = '<option value="">Go to room…</option>' + inside.map(opt).join('') + (outside.length ? `<optgroup label="Outside">${outside.map(opt).join('')}</optgroup>` : '');
  el.value = '';
}
function show3d(on) {
  V3.visible = on;
  if (on) {
    init3d();
    const first = !V3.framed;
    V3.dirtyBuild = V3.dirtyFurn = true; sync3d();
    resize3d();
    if (first) { frame3d(); V3.framed = true; }
  }
}
function mark3d(building) { if (building) V3.dirtyBuild = true; V3.dirtyFurn = true; V3.needRender = true; }

/* ---------- export scene: every floor stacked at its real level, walls full height ---------- */
function exportScene() {
  const root = new THREE.Group(); root.name = 'House';
  PLAN.forEach((F, fi) => {
    const fl = new THREE.Group(); fl.name = F.name + ' floor'; fl.position.y = ELEV[fi];
    const b = floorGroup(fi, false, true, true); b.name = 'Building'; fl.add(b);
    const fu = new THREE.Group(); fu.name = 'Furniture';
    for (const it of layout().items) if (it.f === fi) fu.add(pieceGroup(it, 0, false));
    fl.add(fu); root.add(fl);
  });
  return root;
}
function disposeExport(root) { disposeGroup(root); }

// handles for automated checks
Object.assign(V3, { shownBox, exportScene, disposeExport, rugCacheSize: () => RUG_TEX.size, roomViewpoint, roomList, walkable, floorWalk, walkRoute, nearestStand, openStart, placeWalker, WALK, cell, tone3d, neutral3d, muted3d, EYE, floorElev, isRug,
  openings, gapHeight, glazedSpans, gapReplaced, bayWalls, wallRings, fireplaceRecess, parts: BUILDING_PARTS, furnitureOverrides: FURNITURE_OVERRIDES, lightingHooks: LIGHTING_HOOKS });
