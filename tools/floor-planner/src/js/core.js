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
    underlay: false, underlayOpacity: 0.45, panelLeft: true, panelRight: true,
    split: 0.5,   // the plan pane's share of the stage in Split view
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
    id: uid('i'), ref, f, x, y, w: d.w, d: d.d, h: d.h, rot: 0, link: '', notes: '', locked: false,
  }, extra);
}

function defaultProject() {
  const items = START_LAYOUT.map(([ref, f, x, y, rot]) => { const [cx, cy] = fromPx(f, x, y); return newItem(ref, f, cx, cy, { rot }); });
  faceSeats(items);
  const notes = START_NOTES.map(([f, x, y, kind, text]) => { const [cx, cy] = fromPx(f, x, y); return { id: uid('n'), f, x: cx, y: cy, kind, text }; });
  return {
    version: 2, name: '19 Stratford Road', custom: [], active: 'L1',
    layouts: [{ id: 'L1', name: 'Move-in proposal', items, notes, measures: [] }],
  };
}
/* Point dining chairs and stools at the nearest table (one-off, for imported layouts). */
function faceSeats(items) {
  const tables = items.filter(i => ['table', 'roundtable', 'desk'].includes(def(i.ref).shape) && !def(i.ref).extra.small);
  for (const it of items) {
    if (!['chair', 'stool'].includes(def(it.ref).shape)) continue;
    let best = null, bd = 1e9;
    for (const t of tables) if (t.f === it.f) { const dd = Math.hypot(t.x - it.x, t.y - it.y); if (dd < bd) { bd = dd; best = t; } }
    if (best && bd < 250) it.rot = (Math.round(Math.atan2(-(best.x - it.x), best.y - it.y) * 180 / Math.PI / 5) * 5 + 360) % 360;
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
  const res = normalise({ version: 2, layouts: [{ id: 'L', items }] });
  return res ? res.project.layouts[0].items : [];
}

/* ---------- validation and repair of stored, imported and shared projects ----------
 * normalise(raw) builds a clean copy: every id, colour, number, enum and string is checked,
 * bad values are replaced or the entry dropped. Returns {project, repaired} where repaired
 * counts the entries fixed or dropped, or null when there is no recognisable layout at all.
 * Missing optional fields quietly take their defaults (older saves) and are not counted. */
const ID_RE = /^[A-Za-z0-9_:.-]{1,64}$/;
const COLOUR_RE = /^#[0-9a-fA-F]{6}$/;
const XY_MIN = -5000, XY_MAX = 10000, SIZE_MIN = 1, SIZE_MAX = 2000;
/* String caps shared by the loader and the inputs that write these fields (maxlength). */
const NAME_MAX = 200, TEXT_MAX = 2000;
/* `base` + `suffix`, with the base shortened so the whole name stays within NAME_MAX. */
const suffixName = (base, suffix) => String(base).slice(0, NAME_MAX - suffix.length) + suffix;
/* Fields of removed features found in older saves (see keepOldItemFields and oldSettings). */
const OLD_STATUSES = ['owned', 'buy', 'consider'];
/* The wall colours and floor finish of an older save: the valid ones, or null when there are none. */
function oldSettings(st) {
  const out = {};
  const walls = PLAN.map(F => [F.id, st?.walls?.[F.id]]).filter(([, c]) => typeof c === 'string' && COLOUR_RE.test(c));
  if (walls.length) out.walls = Object.fromEntries(walls);
  if (typeof st?.floorFinish === 'string' && st.floorFinish) out.floorFinish = st.floorFinish.slice(0, NAME_MAX);
  return Object.keys(out).length ? out : null;
}
function normalise(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.layouts)) return null;
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  let repaired = 0, dirty = false;
  const flag = v => { dirty = true; return v; };
  // value checkers: undefined takes the default quietly, anything else invalid marks the entry dirty
  const id = (v, prefix, seen) => {
    if (typeof v === 'string' && ID_RE.test(v) && !seen.has(v)) { seen.add(v); return v; }
    dirty = true; const n = uid(prefix); seen.add(n); return n;
  };
  const num = (v, lo, hi, dflt) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return v === undefined ? dflt : flag(dflt);
    const c = clamp(v, lo, hi); if (c !== v) dirty = true; return c;
  };
  const str = (v, max, dflt = '') => {
    if (v === undefined || v === null) return v === null ? flag(dflt) : dflt;
    const s = String(v).slice(0, max); if (typeof v !== 'string' || s !== v) dirty = true; return s;
  };
  const oneOf = (v, list, dflt) => list.includes(v) ? v : v === undefined ? dflt : flag(dflt);
  const colour = (v, dflt) => typeof v === 'string' && COLOUR_RE.test(v) ? v : v === undefined ? dflt : flag(dflt);
  const floor = v => typeof v === 'number' && Number.isFinite(v) ? num(Math.round(v) === v ? v : flag(Math.round(v)), 0, PLAN.length - 1) : undefined;
  // any finite angle is meaningful, so bringing it into [0, 360) is not counted as a repair
  const rot = v => typeof v === 'number' && Number.isFinite(v) ? ((v % 360) + 360) % 360 : v === undefined ? 0 : flag(0);
  // Item status, price and colour belonged to removed features. Nothing reads them, but valid values
  // from an older save are carried along; anything else is left out without counting as damage.
  const keepOldItemFields = (out, it) => {
    if (OLD_STATUSES.includes(it.status)) out.status = it.status;
    const p = typeof it.price === 'string' && it.price.trim() !== '' ? +it.price : it.price;
    if (typeof p === 'number' && Number.isFinite(p) && p >= 0) out.price = p;
    if (COLOUR_RE.test(it.color)) out.color = it.color;
  };
  // run one entry through its cleaner; count it once if it was dropped or anything in it was fixed
  const entries = (list, clean) => {
    if (!Array.isArray(list)) { if (list !== undefined) repaired++; return []; }
    const out = [];
    for (const x of list) {
      dirty = false;
      const c = isObj(x) ? clean(x) : null;
      if (!c) { repaired++; continue; }
      if (dirty) repaired++;
      out.push(c);
    }
    return out;
  };

  const kinds = NOTE_KINDS.map(k => k[0]), cats = CATEGORIES.map(c => c[0]);
  const shapes = [...new Set([...CATALOGUE_ROWS.map(r => r[3]), ...INVENTORY_ROWS.map(r => r[2])])];

  // custom pieces first, so item refs can follow any re-issued id
  const customSeen = new Set(), customIds = new Map();
  const customRaw = isObj(raw.custom) ? Object.values(raw.custom) : raw.custom;
  const custom = entries(customRaw, c => {
    const cid = id(c.id, 'c:', customSeen);
    if (typeof c.id === 'string' && !ID_RE.test(c.id) && !customIds.has(c.id)) customIds.set(c.id, cid);
    return {
      id: cid, name: str(c.name, NAME_MAX, 'Custom piece') || 'Custom piece', cat: oneOf(c.cat, cats, 'other'), shape: oneOf(c.shape, shapes, 'cabinet'),
      w: num(c.w, SIZE_MIN, SIZE_MAX, 100), d: num(c.d, SIZE_MIN, SIZE_MAX, 50), h: num(c.h, SIZE_MIN, SIZE_MAX, 75), color: colour(c.color, '#b9b3a6'),
      extra: isObj(c.extra) ? Object.fromEntries(Object.entries(c.extra).filter(([k, v]) => /^[A-Za-z]{1,32}$/.test(k) && (typeof v === 'boolean' || Number.isFinite(v)))) : {},
      own: false, custom: true,
    };
  });
  const customById = new Map(custom.map(c => [c.id, c]));
  const lookup = ref => DEFS.get(ref) || customById.get(ref) || DEFS.get('box');

  const layoutSeen = new Set(), layoutIds = new Map();
  const layouts = entries(raw.layouts, l => {
    if (!Array.isArray(l.items)) return null;
    const lid = id(l.id, 'L', layoutSeen);
    if (typeof l.id === 'string' && !ID_RE.test(l.id) && !layoutIds.has(l.id)) layoutIds.set(l.id, lid);
    const name = str(l.name, NAME_MAX, 'Layout') || 'Layout';
    const layoutDirty = dirty;
    const itemSeen = new Set(), noteSeen = new Set(), measureSeen = new Set();
    const items = entries(l.items, it => {
      const f = floor(it.f); if (f === undefined) return null;
      const x = num(it.x, XY_MIN, XY_MAX), y = num(it.y, XY_MIN, XY_MAX); if (x === undefined || y === undefined) return null;
      let ref = customIds.get(it.ref) || it.ref;
      if (typeof ref !== 'string' || !ID_RE.test(ref)) ref = flag('box');
      const D = lookup(ref);
      const out = {
        id: id(it.id, 'i', itemSeen), ref, f, x, y,
        w: num(it.w, SIZE_MIN, SIZE_MAX, D.w), d: num(it.d, SIZE_MIN, SIZE_MAX, D.d), h: num(it.h, SIZE_MIN, SIZE_MAX, D.h),
        rot: rot(it.rot), link: str(it.link, TEXT_MAX), notes: str(it.notes, TEXT_MAX), locked: it.locked === true, measured: it.measured === true,
      };
      if (it.name !== undefined && it.name !== '') out.name = str(it.name, NAME_MAX);
      keepOldItemFields(out, it);
      return out;
    });
    const notes = entries(l.notes, n => {
      const f = floor(n.f), x = num(n.x, XY_MIN, XY_MAX), y = num(n.y, XY_MIN, XY_MAX);
      if (f === undefined || x === undefined || y === undefined) return null;
      return { id: id(n.id, 'n', noteSeen), f, x, y, kind: oneOf(n.kind, kinds, 'note'), text: str(n.text, TEXT_MAX) };
    });
    const measures = entries(l.measures, m => {
      const f = floor(m.f), c = ['x1', 'y1', 'x2', 'y2'].map(k => num(m[k], XY_MIN, XY_MAX));
      if (f === undefined || c.includes(undefined)) return null;
      return { id: id(m.id, 'm', measureSeen), f, x1: c[0], y1: c[1], x2: c[2], y2: c[3] };
    });
    dirty = layoutDirty;
    return { id: lid, name, items, notes, measures };
  });
  if (!layouts.length) return null;

  dirty = false;
  const name = str(raw.name, NAME_MAX, '19 Stratford Road');
  let active = layoutIds.get(raw.active) || raw.active;
  if (!layouts.some(l => l.id === active)) active = layouts[0].id;
  if (raw.version !== 2 || dirty) repaired++;
  const project = { version: 2, name, custom, active, layouts };
  const settings = oldSettings(raw.settings);
  if (settings) project.settings = settings;
  return { project, repaired };
}

/* View settings kept in this browser (STORE_KEY + ':view'): only these keys, with these types,
 * and numbers clamped to their range. Anything else in the stored object is ignored. */
const VIEW_MODES = ['2d', 'split', '3d'], VIEW_TOGGLES = ['grid', 'snap', 'clearances', 'dims', 'labels'];
const SPLIT_MIN = 0.25, SPLIT_MAX = 0.75;
function normaliseView(raw) {
  const out = {}, fin = v => typeof v === 'number' && Number.isFinite(v);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const k of VIEW_TOGGLES) if (typeof raw[k] === 'boolean') out[k] = raw[k];
  if (fin(raw.underlayOpacity)) out.underlayOpacity = clamp(raw.underlayOpacity, 0, 1);
  if (VIEW_MODES.includes(raw.mode)) out.mode = raw.mode;
  if (fin(raw.split)) out.split = clamp(raw.split, SPLIT_MIN, SPLIT_MAX);
  return out;
}
function saveView() {
  const v = { mode: S.view.mode, split: S.view.split, underlayOpacity: S.view.underlayOpacity };
  for (const k of VIEW_TOGGLES) v[k] = S.view[k];
  try { localStorage.setItem(STORE_KEY + ':view', JSON.stringify(v)); } catch { /* storage unavailable */ }
}

/* Read the saved project. Damaged entries are repaired, never a reason to throw the project away;
 * a save that cannot be read at all is copied to a ':corrupt-<time>' key before anything replaces it.
 * Returns {project, changed, notice}: changed means it differs from what is stored (save it),
 * notice is a message to show once the UI is up. */
function loadProject() {
  let text = null, notice = '';
  try { text = localStorage.getItem(STORE_KEY); } catch { /* storage unavailable */ }
  if (text != null) {
    let res = null;
    try { res = normalise(JSON.parse(text)); } catch { /* unreadable */ }
    if (res) return { project: res.project, changed: res.repaired > 0, notice: res.repaired ? `Some damaged entries were repaired (${res.repaired})` : '' };
    try { localStorage.setItem(STORE_KEY + ':corrupt-' + Date.now(), text); notice = 'Your saved project could not be read, so a backup copy was kept and the starting layout opened'; }
    catch { return { project: defaultProject(), changed: false, notice: 'Your saved project could not be read and no backup could be made – it stays untouched until you make a change' }; }
  }
  const p = defaultProject();
  try {
    const old = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
    if (Array.isArray(old) && old.length) {
      const items = migrateLegacy(old);
      if (items.length) { p.layouts.unshift({ id: 'L0', name: 'My saved layout (v1)', items, notes: p.layouts[0].notes.map(n => ({ ...n, id: uid('n') })), measures: [] }); p.active = 'L0'; }
    }
  } catch { /* ignore */ }
  return { project: p, changed: true, notice };
}

let saveTimer = 0;
function writeSave() {
  saveTimer = 0;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S.project)); setSaveState('saved'); }
  catch { setSaveState('local'); }
}
function save() {
  clearTimeout(saveTimer);
  setSaveState('saving');
  saveTimer = setTimeout(writeSave, 250);
}
/* Write a pending debounced save straight away (page hidden or closing). */
function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  writeSave();
}

/* ---------- undo / redo ---------- */
const H = { undo: [], redo: [], pending: null, nudge: 0, token: null };
function snapshot() { return JSON.stringify(S.project); }
/* Arrow-key nudges stay open for a moment so a run of presses is one step; close it now. */
function flushNudge() {
  if (!H.nudge) return;
  clearTimeout(H.nudge); H.nudge = 0;
  commit('Nudge');
}
/* begin() returns a fresh token; owns(token) is true while that snapshot is still the open one. */
function begin() { flushNudge(); H.pending = snapshot(); return (H.token = {}); }
function owns(token) { return !!token && token === H.token && H.pending != null; }
function commit(label) {
  if (H.pending == null) return;
  const now = snapshot();
  if (now !== H.pending) { H.undo.push({ s: H.pending, label }); if (H.undo.length > 150) H.undo.shift(); H.redo = []; save(); }
  H.pending = null;
  updateHistoryButtons();
}
function change(label, fn) { begin(); fn(); dropEmptyNote(); commit(label); renderAll(); }
function restoreFrom(e, other) {
  other.push({ s: snapshot(), label: e.label }); S.project = JSON.parse(e.s); pruneSel(); save();
  afterHistory(); renderAll();
}
function undo() {
  flushNudge();
  const e = H.undo.pop(); if (!e) return;
  restoreFrom(e, H.redo); toast('Undid ' + e.label.toLowerCase());
}
function redo() {
  flushNudge();
  const e = H.redo.pop(); if (!e) return;
  restoreFrom(e, H.undo); toast('Redid ' + e.label.toLowerCase());
}
function pruneSel() {
  const items = new Map(layout().items.map(i => [i.id, i]));
  for (const id of [...S.sel]) { const it = items.get(id); if (!it || it.f !== S.view.floor) S.sel.delete(id); }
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
    if (hits.length) { const names = hits.map(itemName); issues.push({ k: 'overlap', t: 'Overlaps ' + names.join(', '), names }); }
  }
  return issues;
}

/* Display text of an issue: overlap lists show three names plus "+N more" (exports keep i.t in full). */
function issueText(i) {
  return i.k === 'overlap' && i.names ? 'Overlaps ' + i.names.slice(0, 3).join(', ') + (i.names.length > 3 ? ` +${i.names.length - 3} more` : '') : i.t;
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
