/* ---------------------------------------------------------------------------
 * State, persistence, undo/redo and geometry.
 * PLAN (vector floors, cm) and UNDERLAY (data URLs) are injected by the build.
 * ------------------------------------------------------------------------- */

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round1 = v => Math.round(v * 10) / 10;
const PX = 1.6; // cm per pixel of the agent's drawing
const STORE_KEY = 'stratford-planner-v2';
const LEGACY_KEY = 'stratford-plan-v1';
const FLOOR_SHORT = ['LG', 'G', '1', '2', '3'];

/* ---------- catalogue lookup ---------- */
const DEFS = new Map();
for (const [id, name, cat, shape, w, d, h, color, extra] of CATALOGUE_ROWS)
  DEFS.set(id, { id, name, cat, shape, w, d, h, color, extra: extra || {}, own: false });
for (const [id, name, shape, w, d, h, color, qty, q, hint, cat, extra] of INVENTORY_ROWS)
  DEFS.set(id, { id, name, cat, shape, w, d, h, color, qty, q, hint, extra: extra || {}, own: true });
const def = ref => DEFS.get(ref) || (S.project.custom || []).find(c => c.id === ref) || DEFS.get('box');
const isRug = it => ['rug', 'roundrug', 'zone'].includes(def(it.ref).shape);
const isSurface = it => !!def(it.ref).extra.surface;
const solid = it => !isRug(it) && !isSurface(it) && !def(it.ref).extra.noCollide;
const itemName = it => it.name || def(it.ref).name;

/* ---------- state ---------- */
const S = {
  project: null,
  view: {
    floor: 1, mode: '2d', tool: 'select', grid: true, snap: true, clearances: true, dims: true, labels: true,
    underlay: false, underlayOpacity: 0.45, compare: null, panelLeft: true, panelRight: true,
  },
  sel: new Set(), selNote: null, selMeasure: null, clipboard: null,
};
const layout = () => S.project.layouts.find(l => l.id === S.project.active) || S.project.layouts[0];
const floorItems = (f = S.view.floor) => layout().items.filter(i => i.f === f);
const selectedItems = () => layout().items.filter(i => S.sel.has(i.id));

function fromPx(f, x, y) {
  const c = PLAN[f].crop;
  return [round1((x - c[0]) * PX), round1((y - c[1]) * PX)];
}

function newItem(ref, f, x, y, extra = {}) {
  const d = def(ref);
  return Object.assign({
    id: uid('i'), ref, f, x, y, w: d.w, d: d.d, h: d.h, rot: 0, color: d.color,
    status: d.own ? 'owned' : 'consider', price: '', link: '', notes: '', locked: false,
  }, extra);
}

function defaultProject() {
  const items = START_LAYOUT.map(([ref, f, x, y, rot]) => { const [cx, cy] = fromPx(f, x, y); return newItem(ref, f, cx, cy, { rot }); });
  faceSeats(items);
  const notes = START_NOTES.map(([f, x, y, kind, text]) => { const [cx, cy] = fromPx(f, x, y); return { id: uid('n'), f, x: cx, y: cy, kind, text }; });
  return {
    version: 2, name: '19 Stratford Road', custom: [], active: 'L1',
    layouts: [{ id: 'L1', name: 'Move-in proposal', items, notes, measures: [] }],
    settings: { walls: { lg: '#f1eee8', g: '#efebe4', f1: '#f2efea', f2: '#f2efea', f3: '#f2efea' }, floorFinish: 'oak' },
  };
}

/* Point dining chairs and stools at the nearest table (one-off, for imported layouts). */
function faceSeats(items) {
  const tables = items.filter(i => ['table', 'roundtable', 'desk'].includes(def(i.ref).shape) && !def(i.ref).extra.small);
  for (const it of items) {
    if (!['chair', 'stool'].includes(def(it.ref).shape)) continue;
    let best = null, bd = 1e9;
    for (const t of tables) if (t.f === it.f) { const dd = Math.hypot(t.x - it.x, t.y - it.y); if (dd < bd) { bd = dd; best = t; } }
    if (best && bd < 250) it.rot = Math.round(Math.atan2(-(best.x - it.x), best.y - it.y) * 180 / Math.PI / 5) * 5;
  }
}

/* Version-1 layouts were stored in drawing pixels with 0/90 rotation. */
function migrateLegacy(pieces) {
  const map = { sofa: 'my:sofa', ikea: 'my:ikea', chair: 'my:chair', coffee: 'my:coffee', console: 'my:console', side: 'my:side', book: 'my:book', cab: 'my:cab', dine: 'my:dine', dchair: 'my:dchair', dbench: 'my:dbench', zbench: 'my:zbench', desk: 'my:desk', stool: 'my:stool', trolley: 'my:trolley', ottom: 'my:ottom', bed: 'my:bed', bbench: 'my:bbench', night: 'my:night', futon: 'my:futon', rust: 'my:rust', taupe: 'my:taupe', zrug: 'my:zrug', red: 'my:red', runner: 'my:runner', dhaka: 'my:dhaka', floorlamp: 'my:floorlamp' };
  const items = [];
  for (const p of pieces) {
    if (!map[p.id] || !PLAN[p.f]) continue;
    const [x, y] = fromPx(p.f, p.x, p.y);
    const rot = p.id === 'bed' || p.id === 'night' ? (p.r ? 270 : 180) : (p.r || 0);
    items.push(newItem(map[p.id], p.f, x, y, { rot, w: p.w, d: p.d, measured: !!p.measured }));
  }
  faceSeats(items);
  return items;
}

function validProject(p) {
  return p && p.version === 2 && Array.isArray(p.layouts) && p.layouts.length && p.layouts.every(l => Array.isArray(l.items) && l.items.every(i =>
    i && typeof i.id === 'string' && Number.isInteger(i.f) && PLAN[i.f] && [i.x, i.y, i.w, i.d, i.rot].every(Number.isFinite) && i.w > 0 && i.d > 0));
}
function normalise(p) {
  p.custom = p.custom || []; p.settings = p.settings || defaultProject().settings;
  for (const l of p.layouts) { l.notes = l.notes || []; l.measures = l.measures || []; for (const i of l.items) { i.h = i.h || def(i.ref).h; i.color = i.color || def(i.ref).color; i.status = i.status || 'consider'; } }
  if (!p.layouts.some(l => l.id === p.active)) p.active = p.layouts[0].id;
  return p;
}

function loadProject() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (validProject(raw)) return normalise(raw);
  } catch { /* storage unavailable */ }
  const p = defaultProject();
  try {
    const old = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
    if (Array.isArray(old) && old.length) {
      const items = migrateLegacy(old);
      if (items.length) { p.layouts.unshift({ id: 'L0', name: 'My saved layout (v1)', items, notes: p.layouts[0].notes.map(n => ({ ...n, id: uid('n') })), measures: [] }); p.active = 'L0'; }
    }
  } catch { /* ignore */ }
  return p;
}

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  setSaveState('saving');
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S.project)); setSaveState('saved'); }
    catch { setSaveState('local'); }
  }, 250);
}

/* ---------- undo / redo ---------- */
const H = { undo: [], redo: [], pending: null };
function snapshot() { return JSON.stringify(S.project); }
function begin() { H.pending = snapshot(); }
function commit(label) {
  if (H.pending == null) return;
  const now = snapshot();
  if (now !== H.pending) { H.undo.push({ s: H.pending, label }); if (H.undo.length > 150) H.undo.shift(); H.redo = []; save(); }
  H.pending = null;
  updateHistoryButtons();
}
function change(label, fn) { begin(); fn(); commit(label); renderAll(); }
function undo() {
  const e = H.undo.pop(); if (!e) return;
  H.redo.push({ s: snapshot(), label: e.label }); S.project = JSON.parse(e.s); pruneSel(); save(); renderAll(); toast('Undid ' + e.label.toLowerCase());
}
function redo() {
  const e = H.redo.pop(); if (!e) return;
  H.undo.push({ s: snapshot(), label: e.label }); S.project = JSON.parse(e.s); pruneSel(); save(); renderAll(); toast('Redid ' + e.label.toLowerCase());
}
function pruneSel() {
  const ids = new Set(layout().items.map(i => i.id));
  for (const id of [...S.sel]) if (!ids.has(id)) S.sel.delete(id);
  if (S.selNote && !layout().notes.some(n => n.id === S.selNote)) S.selNote = null;
  if (S.selMeasure && !layout().measures.some(n => n.id === S.selMeasure)) S.selMeasure = null;
}

/* ---------- geometry ---------- */
function corners(it, pad = 0) {
  const a = it.rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), hw = it.w / 2 + pad, hd = it.d / 2 + pad;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => [it.x + x * c - y * s, it.y + x * s + y * c]);
}
function toLocal(it, x, y) {
  const a = -it.rot * Math.PI / 180, dx = x - it.x, dy = y - it.y;
  return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
}
function toWorld(it, lx, ly) {
  const a = it.rot * Math.PI / 180;
  return [it.x + lx * Math.cos(a) - ly * Math.sin(a), it.y + lx * Math.sin(a) + ly * Math.cos(a)];
}
function aabb(it) {
  const cs = corners(it), xs = cs.map(p => p[0]), ys = cs.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
function containsPoint(it, x, y, pad = 0) {
  const [lx, ly] = toLocal(it, x, y);
  return Math.abs(lx) <= it.w / 2 + pad && Math.abs(ly) <= it.d / 2 + pad;
}
function obbOverlap(a, b, tol = 1) {
  const A = corners(a, -tol / 2), B = corners(b, -tol / 2);
  for (const P of [A, B]) for (let i = 0; i < 2; i++) {
    const [x1, y1] = P[i], [x2, y2] = P[i + 1], nx = y2 - y1, ny = x1 - x2;
    const pa = A.map(([x, y]) => x * nx + y * ny), pb = B.map(([x, y]) => x * nx + y * ny);
    if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false;
  }
  return true;
}
function pointInPoly(x, y, flat) {
  let inside = false;
  for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) {
    const xi = flat[i], yi = flat[i + 1], xj = flat[j], yj = flat[j + 1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function polyArea(flat) {
  let a = 0;
  for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) a += (flat[j] + flat[i]) * (flat[j + 1] - flat[i + 1]);
  return Math.abs(a / 2);
}

/* Occupancy raster per floor at 2 cm per cell:
 * 0 outside, 1 outdoor, 2 indoor floor, 3 fixed joinery / sanitaryware, 4 wall. */
const RES = 2;
const RASTER = [];
function buildRasters() {
  for (const F of PLAN) {
    const W = Math.ceil(F.w / RES), Hh = Math.ceil(F.h / RES);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.scale(1 / RES, 1 / RES);
    const fillPoly = (flat, col) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i < flat.length; i += 2) g[i ? 'lineTo' : 'moveTo'](flat[i], flat[i + 1]); g.closePath(); g.fill(); };
    for (const a of F.areas) fillPoly(a.p, a.k === 'outdoor' ? 'rgb(45,0,0)' : 'rgb(100,0,0)');
    for (const p of F.fixtures) fillPoly(p, 'rgb(160,0,0)');
    g.fillStyle = 'rgb(235,0,0)';
    for (const grp of F.walls) { g.beginPath(); for (const ring of grp) { for (let i = 0; i < ring.length; i += 2) g[i ? 'lineTo' : 'moveTo'](ring[i], ring[i + 1]); g.closePath(); } g.fill('evenodd'); }
    const px = g.getImageData(0, 0, W, Hh).data, cells = new Uint8Array(W * Hh);
    for (let i = 0; i < cells.length; i++) { const r = px[i * 4]; cells[i] = r < 22 ? 0 : r < 72 ? 1 : r < 130 ? 2 : r < 198 ? 3 : 4; }
    RASTER.push({ W, H: Hh, cells });
  }
}
function cell(f, x, y) {
  const R = RASTER[f], cx = Math.floor(x / RES), cy = Math.floor(y / RES);
  if (cx < 0 || cy < 0 || cx >= R.W || cy >= R.H) return 0;
  return R.cells[cy * R.W + cx];
}

/* Rooms: each label is tied to the coloured area it sits in. */
function roomAt(f, x, y) {
  const F = PLAN[f];
  for (const l of F.labels) if (l.area >= 0 && pointInPoly(x, y, F.areas[l.area].p)) return l;
  let best = null, bd = 1e9;
  for (const l of F.labels) { const d = Math.hypot(l.x - x, l.y - y); if (d < bd) { bd = d; best = l; } }
  return bd < 260 ? best : null;
}

/* Sample the footprint and report what it hits. */
function fitIssues(it, items = floorItems(it.f)) {
  const issues = [];
  if (def(it.ref).extra.noCollide) return issues;
  let wall = 0, fix = 0, out = 0, total = 0;
  const nx = Math.max(2, Math.ceil(it.w / 8)), ny = Math.max(2, Math.ceil(it.d / 8));
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
    const lx = -it.w / 2 + 3 + (it.w - 6) * i / nx, ly = -it.d / 2 + 3 + (it.d - 6) * j / ny;
    const [x, y] = toWorld(it, lx, ly), c = cell(it.f, x, y);
    total++; if (c === 4) wall++; else if (c === 3) fix++; else if (c === 0) out++;
  }
  if (wall) issues.push({ k: 'wall', t: 'Crosses a wall' });
  if (fix > total * 0.03 && !isSurface(it)) issues.push({ k: 'fixture', t: isRug(it) ? 'Runs under fixed joinery' : 'Hits fixed joinery or sanitaryware' });
  if (out > total * 0.05) issues.push({ k: 'out', t: 'Partly outside the floor' });
  if (solid(it)) {
    const hits = items.filter(o => o !== it && o.id !== it.id && solid(o) && obbOverlap(it, o));
    if (hits.length) issues.push({ k: 'overlap', t: 'Overlaps ' + hits.map(itemName).join(', ') });
  }
  return issues;
}

/* Distance (cm) from a point along a direction to the first wall, fixture or solid piece. */
function ray(f, x, y, dx, dy, max, skip, items, opts = {}) {
  for (let t = 0; t <= max; t += 2) {
    const px = x + dx * t, py = y + dy * t, c = cell(f, px, py);
    if (c >= 3 || c === 0) return t;
    if (items) for (const o of items) if (!skip.has(o.id) && solid(o) && (!opts.ignore || !opts.ignore(o)) && containsPoint(o, px, py)) return t;
  }
  return Infinity;
}
/* Clear distances from each side of a piece (back, right, front, left). */
function sideGaps(it, max = 400, items = floorItems(it.f)) {
  const skip = new Set([it.id]), out = [];
  const sides = [[0, -1, it.w], [1, 0, it.d], [0, 1, it.w], [-1, 0, it.d]];
  for (const [ux, uy, span] of sides) {
    let best = Infinity, at = null;
    for (const t of [-0.38, 0, 0.38]) {
      const lx = ux ? ux * (it.w / 2 + 0.5) : t * span, ly = uy ? uy * (it.d / 2 + 0.5) : t * span;
      const [x, y] = toWorld(it, lx, ly);
      const a = it.rot * Math.PI / 180, dx = ux * Math.cos(a) - uy * Math.sin(a), dy = ux * Math.sin(a) + uy * Math.cos(a);
      const d = ray(it.f, x, y, dx, dy, max, skip, items);
      if (d < best) { best = d; at = [x, y, dx, dy]; }
    }
    out.push({ d: best, at });
  }
  return out;
}
function clearanceCheck(it, items = floorItems(it.f)) {
  const need = CLEARANCE[def(it.ref).shape];
  if (!need) return null;
  const skip = new Set([it.id]);
  const ignore = o => ['table', 'roundtable', 'ottoman', 'roundottoman', 'chair', 'officechair', 'stool', 'nightstand', 'bench'].includes(def(o.ref).shape) || def(o.ref).extra.low;
  let have = Infinity;
  for (const t of [-0.35, 0, 0.35]) {
    const [x, y] = toWorld(it, t * it.w, it.d / 2 + 0.5);
    const a = it.rot * Math.PI / 180;
    have = Math.min(have, ray(it.f, x, y, -Math.sin(a), Math.cos(a), need, skip, items, { ignore }));
  }
  return { need, have: Math.min(have, need), ok: have >= need };
}
function allIssues(items = floorItems()) {
  const out = [];
  for (const it of items) {
    const iss = fitIssues(it, items);
    const cl = S.view.clearances ? clearanceCheck(it, items) : null;
    if (cl && !cl.ok) iss.push({ k: 'clear', t: `Only ${Math.round(cl.have)} cm clear in front (aim for ${cl.need})` });
    if (iss.length) out.push({ it, iss });
  }
  return out;
}
