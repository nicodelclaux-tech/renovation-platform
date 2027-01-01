/* ---------------------------------------------------------------------------
 * 2D plan: rendering and direct manipulation.
 * World units are centimetres. The camera maps world → screen with scale s.
 * ------------------------------------------------------------------------- */

/* Note pin colours by kind, from the palette (ok, accent, warning, sub), shared with the exports and
 * the inspector chips (.kind-*): white numbers on them reach 4.5:1. */
const NOTE_COLOURS = { keep: '#2e7048', compromise: '#9b5a3c', unplaced: '#b3261e', note: '#6b5f53' };

const SVGNS = 'http://www.w3.org/2000/svg';
const cams = {};            // per-floor camera memory
let cam = { x: 0, y: 0, s: 0.5 };
let svgW = 800, svgH = 600;
const flatPath = flat => { let d = 'M'; for (let i = 0; i < flat.length; i += 2) d += (i ? 'L' : '') + flat[i] + ',' + flat[i + 1]; return d + 'Z'; };
const fmtM = cm => (cm / 100).toFixed(2) + ' m';
const fmtCm = cm => Math.round(cm) + ' cm';

/* Plan palette (the reference planner's): one for light, one for its warm dark equivalent, matching
 * the dark tokens in styles.css. Exports always use light. paper is the plan background, room the
 * room fill (floor patterns are faint lines on it), piece/pieceLine/pieceDetail the furniture's
 * neutral fill, outline and inner lines. */
const PAL = {
  light: {
    paper: '#f3eee6', room: '#fbf8f3', wall: '#2f2924', detail: '#8a7d70', fix: '#f1ebe2', fixLine: '#c4b6a4',
    plank: '#efe6da', tile: '#ebe3d7', bath: '#f8f6f1', hall: '#f8f4ed', outdoor: '#f2f1e7', grass: '#dedfcb',
    label: '#2a2420', sub: '#6b5f53', line: '#e2d8cb', grid: 'rgba(42,36,32,.06)', gridMajor: 'rgba(42,36,32,.11)',
    piece: '#f7f3ec', pieceLine: '#3b332c', pieceDetail: '#a39585', accent: '#9b5a3c', warning: '#b3261e',
  },
  dark: {
    paper: '#171512', room: '#211d19', wall: '#e6ddd0', detail: '#8f8273', fix: '#2b2621', fixLine: '#4a4038',
    plank: '#2a2520', tile: '#2a2520', bath: '#1f1d1b', hall: '#1f1b18', outdoor: '#1c1d17', grass: '#2b2c22',
    label: '#efe8de', sub: '#b3a698', line: '#3a332c', grid: 'rgba(239,232,222,.05)', gridMajor: 'rgba(239,232,222,.1)',
    piece: '#3a332c', pieceLine: '#d9cfc2', pieceDetail: '#7d7164', accent: '#d08a68', warning: '#f07a6e',
  },
};
function isDark() {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
}
/* Plan styles. On screen (`screen`) piece lines keep one pixel width at any zoom; in the exports they
 * are in centimetres, so they scale with the drawing. Pieces (.ib.piece) are line drawings: every
 * part takes the neutral fill and a thin line; the silhouette parts icons.js marks .ol are darker
 * than the inner detail (outline strokes 1 px, or a line-only part's own width, e.g. screen panels). Rugs keep a
 * faint tint of their own colour so they read as rugs under the furniture; keep-clear zones a hatch. */
function planCss(p, screen = false) {
  const w = (px, cm) => screen ? `stroke-width:${px}px;vector-effect:non-scaling-stroke` : `stroke-width:${cm}px`;
  return `.a-bed{fill:url(#pPlank)}.a-living{fill:url(#pPlank)}.a-kitchen{fill:url(#pTile)}.a-bath{fill:url(#pTile2)}.a-hall{fill:${p.hall}}.a-outdoor{fill:url(#pGrass)}
.pb{fill:${p.room}}.pl{stroke:${p.plank}}.tb{fill:${p.room}}.tb2{fill:${p.bath}}.tl{stroke:${p.tile}}.gb{fill:${p.outdoor}}.gl{fill:${p.grass}}
.walls{fill:${p.wall}}.detail{fill:${p.detail}}.fix{fill:${p.fix};stroke:${p.fixLine};stroke-width:.8}
:root{--rlhalo:${p.room}}.rl{fill:${p.label};font:600 13px Manrope,system-ui,sans-serif;text-anchor:middle}.rs{fill:${p.sub};font:500 9.5px Manrope,system-ui,sans-serif;text-anchor:middle}
.gm{stroke:${p.grid}}.gM{stroke:${p.gridMajor}}.paper{fill:${p.paper}}
.il{font:700 9px Manrope,system-ui,sans-serif;text-anchor:middle;paint-order:stroke;stroke-linejoin:round;fill:${p.label};stroke:${p.piece}}
.ib.piece [fill]:not([fill=none]){fill:${p.piece}}
.ib.piece *{stroke:${p.pieceDetail};stroke-linejoin:round}
.ib.piece :not(line.ol){${w(0.6, 0.7)}}
.ib.piece .ol{stroke:${p.pieceLine}}
.ib.piece :not(line).ol{${w(1, 1.2)}}
${screen ? '.ib line.ol{vector-effect:non-scaling-stroke}\n' : ''}.ib.rug [fill]:not([fill=none]){fill-opacity:.2}
.ib.rug *{stroke:${p.pieceDetail};stroke-opacity:.6;${w(0.6, 0.7)}}
.ib.rug .ol{stroke:${p.pieceLine};stroke-opacity:.45;${w(1, 1.2)}}
.ib.zone .ol{stroke:${p.accent};stroke-dasharray:6 4;${w(1, 1.2)}}`;
}
function planDefs(p) {
  return `<pattern id="pPlank" width="120" height="14" patternUnits="userSpaceOnUse"><rect width="120" height="14" class="pb"/><path d="M0 13.5H120M38 0V14M98 0V14" class="pl" stroke-width=".7" fill="none"/></pattern>
<pattern id="pTile" width="30" height="30" patternUnits="userSpaceOnUse"><rect width="30" height="30" class="tb"/><path d="M0 29.6H30M29.6 0V30" class="tl" stroke-width=".6" fill="none"/></pattern>
<pattern id="pTile2" width="20" height="20" patternUnits="userSpaceOnUse"><rect width="20" height="20" class="tb2"/><path d="M0 19.6H20M19.6 0V20" class="tl" stroke-width=".5" fill="none"/></pattern>
<pattern id="pGrass" width="18" height="18" patternUnits="userSpaceOnUse"><rect width="18" height="18" class="gb"/><circle cx="4" cy="5" r="1.1" class="gl"/><circle cx="13" cy="13" r="1.1" class="gl"/></pattern>
<pattern id="pGrid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0V10H0" fill="none" class="gm" stroke-width=".5"/></pattern>
<pattern id="pGridM" width="100" height="100" patternUnits="userSpaceOnUse"><rect width="100" height="100" fill="url(#pGrid)"/><path d="M100 0V100H0" fill="none" class="gM" stroke-width="1"/></pattern>
<pattern id="pGridL" width="100" height="100" patternUnits="userSpaceOnUse"><path d="M100 0V100H0" fill="none" class="gM" stroke-width="1.4"/></pattern>
<pattern id="hatchZone" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="12" height="12" fill="${p.accent}" fill-opacity=".06"/><path d="M0 0V12" stroke="${p.accent}" stroke-width="1.2" stroke-opacity=".4"/></pattern>
<pattern id="hatchClear" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="10" height="10" fill="${p.accent}" fill-opacity=".04"/><path d="M0 0V10" stroke="${p.accent}" stroke-width="1" stroke-opacity=".28"/></pattern>
<pattern id="hatchBad" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="10" height="10" fill="${p.warning}" fill-opacity=".07"/><path d="M0 0V10" stroke="${p.warning}" stroke-width="1.2" stroke-opacity=".5"/></pattern>`;
}

/* Static floor drawing (areas, joinery, walls, labels) as markup. */
function floorMarkup(F, opts = {}) {
  let s = `<rect class="paper" x="-2000" y="-2000" width="${F.w + 4000}" height="${F.h + 4000}"/>`;
  for (const a of F.areas) s += `<path class="a-${a.k}" d="${flatPath(a.p)}"/>`;
  if (opts.underlay) s += `<image href="${esc(UNDERLAY[F.id])}" x="0" y="0" width="${F.w}" height="${F.h}" opacity="${Number(opts.underlayOpacity)}" style="mix-blend-mode:multiply" preserveAspectRatio="none"/>`;
  if (opts.grid) s += `<rect x="0" y="0" width="${F.w}" height="${F.h}" fill="url(#${opts.coarse ? 'pGridL' : 'pGridM'})" pointer-events="none"/>`;
  s += `<g class="fixg">${F.fixtures.map(p => `<path class="fix" d="${flatPath(p)}"/>`).join('')}</g>`;
  s += `<path class="detail" fill-rule="evenodd" d="${F.detail.map(flatPath).join('')}"/>`;
  s += `<path class="walls" fill-rule="evenodd" d="${F.walls.map(g => g.map(flatPath).join('')).join('')}"/>`;
  return s;
}

/* "10.86 × 4.26 m" → "10.86 × 4.26 m · 46.3 m²" */
function dimsText(dims) {
  const m = /([\d.]+) × ([\d.]+)/.exec(dims || '');
  return dims ? dims + (m ? ` · ${(m[1] * m[2]).toFixed(1)} m²` : '') : '';
}
/* Room labels placed clear of note pins, shared by the plan and the exports. `lines(l)` gives each
 * label's text lines as [cls, text, font, size px, baseline offset px] (font at size px, k world units
 * per pixel). A label that touches a pin moves to the nearest spot that keeps its centre in its room
 * and clears the pins and the labels placed so far. Returns {placed: [{l, lines, dx, dy}], taken}:
 * taken holds the pin and label boxes, so later labels (items) can avoid them. */
function placeRoomLabels(F, k, pins, lines) {
  const taken = [...pins], placed = [];
  for (const l of F.labels) {
    const ls = lines(l);
    const boxes = (dx, dy) => ls.map(([, t, font, , oy]) => labelBox(t, font, l.x + dx, l.y + oy * k + dy, k));
    const room = l.area >= 0 && F.areas[l.area] ? F.areas[l.area].p : null;
    const fits = (dx, dy) => boxes(dx, dy).every(b => !taken.some(p => boxesHit(b, p)) && (!room || pointInPoly((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, room)));
    let dx = 0, dy = 0;
    if (pins.length && boxes(0, 0).some(b => pins.some(p => boxesHit(b, p)))) {
      search: for (const sx of [0, 1, -1, 2, -2]) for (const sy of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8]) {
        if ((sx || sy) && fits(sx * 20 * k, sy * 12 * k)) { dx = sx * 20 * k; dy = sy * 12 * k; break search; }
      }
    }
    taken.push(...boxes(dx, dy));
    placed.push({ l, lines: ls, dx, dy });
  }
  return { placed, taken };
}
/* The box a note pin (drawn `k` world units per pixel) covers around its tip at (x, y). */
const pinBox = (n, k) => [n.x - 13 * k, n.y - 34 * k, n.x + 13 * k, n.y + k];
/* Room names and sizes as drawn by the exports (above the furniture, clear of the note pins drawn
 * unscaled at `pins`); `halo` gives them a paper-coloured outline so they stay legible over furniture.
 * Returns {svg, taken} (taken: see placeRoomLabels). */
function roomLabels(F, k = 1, halo, pins = []) {
  const hs = halo ? `;paint-order:stroke;stroke:${halo};stroke-width:${3 * k}px;stroke-linejoin:round` : '';
  const RL = '600 13px Manrope,system-ui,sans-serif', RS = '500 9.5px Manrope,system-ui,sans-serif';
  const { placed, taken } = placeRoomLabels(F, k, pins, l => l.dims
    ? [['rl', l.n, RL, 13, -4], ['rs', dimsText(l.dims), RS, 9.5, 9]]
    : [['rl', l.n, RL, 13, 4]]);
  let svg = '';
  for (const { l, lines, dx, dy } of placed) for (const [cls, t, , px, oy] of lines)
    svg += `<text class="${cls}" x="${l.x + dx}" y="${l.y + oy * k + dy}" style="font-size:${px * k}px${hs}">${esc(t)}</text>`;
  return { svg, taken };
}

function itemMarkup(it, o = {}) {
  const D = def(it.ref);
  const kind = D.shape === 'zone' ? 'zone' : isRug(it) ? 'rug' : 'piece';
  const body = `<g class="ib ${kind}">${iconMarkup(D.shape, it.w, it.d, D.color, D.extra)}</g>`;
  return `<g class="item${esc(o.cls || '')}" data-id="${esc(it.id)}" transform="translate(${Number(round1(it.x))} ${Number(round1(it.y))}) rotate(${Number(round1(it.rot))})">` +
    `<rect class="hit" x="${-Number(it.w) / 2}" y="${-Number(it.d) / 2}" width="${Number(it.w)}" height="${Number(it.d)}" fill="transparent"/>${body}` +
    (o.cls && o.cls.includes('bad') ? `<rect class="badframe" x="${-Number(it.w) / 2 - 1}" y="${-Number(it.d) / 2 - 1}" width="${Number(it.w) + 2}" height="${Number(it.d) + 2}" fill="none" vector-effect="non-scaling-stroke"/>` : '') + '</g>';
}

/* ---------- camera ---------- */
function applyCam() {
  const svg = $('plan');
  svg.setAttribute('viewBox', `${cam.x} ${cam.y} ${svgW / cam.s} ${svgH / cam.s}`);
  cams[S.view.floor] = { ...cam };
  $('zoomPct').textContent = Math.round(cam.s / fitScale() * 100) + '%';
  drawMinimapView();
  placeCard();
}
function fitScale() { return fitArea().s; }
/* Where the floor goes at fit: its drawing clears the plan pane's floating chrome (toolbars,
 * legend, minimap and zoom). Each piece of chrome is kept clear by keeping the floor above, below,
 * left or right of its rendered box; every combination is tried. The largest scale wins, except
 * that one within 8% of it that lets the floor sit nearer the middle of the pane is preferred.
 * Returns {s, x, y}: the scale and the floor's top-left corner in plan pixels. Cached until the
 * pane, the chrome or the floor changes. */
let fitMemo = null, chromeVer = 0;
function chromeBoxes() {
  const p = $('plan').getBoundingClientRect(), out = [];
  for (const el of $('planPane').querySelectorAll(':scope > .float')) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const c of el.children) {
      const r = c.getBoundingClientRect(); if (!r.width || !r.height) continue;
      x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
    }
    if (x1 > x0) out.push([Math.max(0, x0 - p.left), Math.max(0, y0 - p.top), Math.min(p.width, x1 - p.left), Math.min(p.height, y1 - p.top)]);
  }
  return out;
}
function fitArea() {
  const key = [S.view.floor, svgW, svgH, chromeVer].join('|');
  if (fitMemo && fitMemo.key === key) return fitMemo;
  const b = contentBox(PLAN[S.view.floor]), M = 24, G = 10, ch = chromeBoxes();
  const place = (s, l, t, r, btm) => {
    const w = b[2] * s, h = b[3] * s, x = clamp(svgW / 2 - w / 2, l, r - w), y = clamp(svgH / 2 - h / 2, t, btm - h);
    return { s, x, y, off: Math.hypot(x + w / 2 - svgW / 2, y + h / 2 - svgH / 2) };
  };
  // sides[i]: where the floor goes relative to chrome box i (0 below it, 1 above, 2 right of it, 3 left);
  // a box without a side yet is ignored
  const area = sides => {
    let l = M, t = M, r = svgW - M, btm = svgH - M;
    ch.forEach(([x0, y0, x1, y1], i) => {
      const side = sides[i];
      if (side == null) return;
      if (side === 0) t = Math.max(t, y1 + G); else if (side === 1) btm = Math.min(btm, y0 - G);
      else if (side === 2) l = Math.max(l, x1 + G); else r = Math.min(r, x0 - G);
    });
    return r - l < 40 || btm - t < 40 ? null : place(Math.min((r - l) / b[2], (btm - t) / b[3]), l, t, r, btm);
  };
  const opts = [];
  if (ch.length <= 4) {
    // the pane has three floats today: 4^3 = 64 combinations, all tried
    for (let c = 0; c < 4 ** ch.length; c++) { const sides = ch.map((_, i) => Math.floor(c / 4 ** i) % 4), o = area(sides); if (o) opts.push(o); }
  } else {
    // more chrome than that (4^n grows fast): choose each box's side greedily, best scale so far
    const sides = [];
    for (let i = 0; i < ch.length; i++) {
      let pick = 0, bestS = -1;
      for (let s4 = 0; s4 < 4; s4++) { const o = area([...sides, s4]); if (o && o.s > bestS) { bestS = o.s; pick = s4; } }
      sides.push(pick);
    }
    const o = area(sides); if (o) opts.push(o);
  }
  const top = Math.max(0, ...opts.map(o => o.s));
  // no room clear of the chrome (a tiny pane): fit to the whole pane
  const best = opts.filter(o => o.s >= top * 0.92).sort((p, q) => p.off - q.off || q.s - p.s)[0] ||
    place(Math.max(0.01, Math.min((svgW - 2 * M) / b[2], (svgH - 2 * M) / b[3])), M, M, svgW - M, svgH - M);
  return (fitMemo = { ...best, key });
}
function contentBox(F) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const g of F.walls) for (const r of g) for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]); }
  for (const a of F.areas) for (let i = 0; i < a.p.length; i += 2) { x0 = Math.min(x0, a.p[i]); x1 = Math.max(x1, a.p[i]); y0 = Math.min(y0, a.p[i + 1]); y1 = Math.max(y1, a.p[i + 1]); }
  return [x0, y0, x1 - x0, y1 - y0];
}
let fitCam = '';   // the camera fitView last set, to refit when the chrome moves before any pan or zoom
function fitView() {
  const F = PLAN[S.view.floor], b = contentBox(F), a = fitArea(), s = a.s;
  cam = { s, x: b[0] - a.x / s, y: b[1] - a.y / s };
  fitCam = JSON.stringify([S.view.floor, cam]);
  applyCam(); renderDynamic();
}
function zoomAt(factor, sx, sy) {
  const ns = clamp(cam.s * factor, fitScale() * 0.4, 12);
  const wx = cam.x + sx / cam.s, wy = cam.y + sy / cam.s;
  cam = { s: ns, x: wx - sx / ns, y: wy - sy / ns };
  applyCam(); renderDynamic();
}
function screenToWorld(e) {
  const r = $('plan').getBoundingClientRect();
  return [cam.x + (e.clientX - r.left) / cam.s, cam.y + (e.clientY - r.top) / cam.s];
}

/* ---------- rendering ---------- */
let baseKey = '';
function renderBase() {
  const F = PLAN[S.view.floor], dark = isDark();
  const coarse = cam.s < 0.9;
  const key = [S.view.floor, dark, S.view.grid, coarse, S.view.underlay, S.view.underlayOpacity].join('|');
  if (key === baseKey) return;
  baseKey = key;
  const P = dark ? PAL.dark : PAL.light;
  $('planStyle').textContent = planCss(P, true);
  $('planDefs').innerHTML = planDefs(P);
  $('lyBase').innerHTML = floorMarkup(F, { grid: S.view.grid, coarse, underlay: S.view.underlay, underlayOpacity: S.view.underlayOpacity, labels: false });
}

function renderItems() {
  dropWalkCache();   // pieces may have changed: the walker's obstacles with them
  const items = floorItems();
  const bad = new Set(allIssues(items).map(x => x.it.id));
  // rugs first, then by height so tall pieces sit on top
  const sorted = [...items].sort((a, b) => (isRug(b) - isRug(a)) || (a.h - b.h));
  $('lyItems').innerHTML = sorted.map(it => itemMarkup(it, { cls: (S.sel.has(it.id) ? ' sel' : '') + (bad.has(it.id) ? ' bad' : '') + (it.locked ? ' locked' : '') })).join('');
  updateWarnings(items);
}

function renderClearances() {
  if (!S.view.clearances) { $('lyClear').innerHTML = ''; return; }
  let s = '';
  for (const it of floorItems()) {
    const c = clearanceCheck(it); if (!c) continue;
    const show = S.sel.has(it.id) || !c.ok; if (!show) continue;
    s += `<g transform="translate(${Number(it.x)} ${Number(it.y)}) rotate(${Number(it.rot)})"><rect x="${-Number(it.w) / 2}" y="${Number(it.d) / 2}" width="${Number(it.w)}" height="${Number(c.need)}" class="clr${c.ok ? '' : ' bad'}" vector-effect="non-scaling-stroke"/></g>`;
  }
  $('lyClear').innerHTML = s;
}

function dimLine(x1, y1, x2, y2, label, cls = '') {
  x1 = Number(x1); y1 = Number(y1); x2 = Number(x2); y2 = Number(y2);
  const k = 1 / cam.s, mx = (x1 + x2) / 2, my = (y1 + y2) / 2, ang = Math.atan2(y2 - y1, x2 - x1);
  const nx = -Math.sin(ang) * 5 * k, ny = Math.cos(ang) * 5 * k;
  const tw = (label.length * 6.4 + 10) * k, th = 16 * k;
  return `<g class="dim ${esc(cls)}"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" vector-effect="non-scaling-stroke"/>` +
    `<line x1="${x1 - nx}" y1="${y1 - ny}" x2="${x1 + nx}" y2="${y1 + ny}" vector-effect="non-scaling-stroke"/><line x1="${x2 - nx}" y1="${y2 - ny}" x2="${x2 + nx}" y2="${y2 + ny}" vector-effect="non-scaling-stroke"/>` +
    `<rect x="${mx - tw / 2}" y="${my - th / 2}" width="${tw}" height="${th}" rx="${4 * k}"/><text x="${mx}" y="${my + 4 * k}" style="font-size:${11 * k}px">${esc(label)}</text></g>`;
}

/* Text extents for label placement, measured once per text and font (fonts.ready clears it). */
const textMemo = new Map();
let textCtx = null;
function textBox(str, font) {
  const key = font + '|' + str;
  let m = textMemo.get(key);
  if (!m) {
    textCtx = textCtx || document.createElement('canvas').getContext('2d');
    textCtx.font = font;
    const t = textCtx.measureText(str), px = parseFloat(/(\d+(\.\d+)?)px/.exec(font)[1]);
    m = { w: t.width, a: t.fontBoundingBoxAscent || px * 0.95, d: t.fontBoundingBoxDescent || px * 0.3 };
    if (textMemo.size > 2000) textMemo.clear();
    textMemo.set(key, m);
  }
  return m;
}
/* World-space box [x0, y0, x1, y1] of a centred label at (x, baseline y), k world units per pixel. */
function labelBox(str, font, x, y, k, pad = 1) {
  const m = textBox(str, font);
  return [x - (m.w / 2 + pad) * k, y - (m.a + pad) * k, x + (m.w / 2 + pad) * k, y + (m.d + pad) * k];
}
const boxesHit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
let hoverId = null;   // the piece under the mouse: its label is always shown
function setHover(id) { if (id !== hoverId) { hoverId = id; renderDynamic(); } }

function renderDynamic() {
  renderBase();
  const k = 1 / cam.s;
  // note pins (drawn on top of everything) are obstacles: a room label under one moves to the
  // nearest clear spot within its room; item labels under one are hidden
  const F = PLAN[S.view.floor];
  const pins = layout().notes.filter(n => n.f === S.view.floor).map(n => pinBox(n, k));
  // room labels (screen-size text); they always show and their boxes block item labels
  let lab = '';
  const RL = '600 12px Manrope,system-ui,sans-serif', RS = '500 10.5px Manrope,system-ui,sans-serif', IL = '700 10.5px Manrope,system-ui,sans-serif';
  const big = cam.s > 0.25;
  const { placed, taken } = placeRoomLabels(F, k, pins, l => l.dims && big
    ? [['rl', l.n, RL, 12, -3], ['rs', dimsText(l.dims), RS, 10.5, 12]]
    : [['rl', l.n, RL, 12, 4]]);
  // while walking, a room's name is a target: a click walks there
  const rooms = V3.walk ? new Set(roomList(S.view.floor).map(r => r.i)) : null;
  for (const { l, lines, dx, dy } of placed) for (const [cls, t, , px, oy] of lines) {
    const li = F.labels.indexOf(l), room = rooms && cls === 'rl' && rooms.has(li) ? ` data-room="${Number(li)}"` : '';
    lab += `<text class="${cls}"${room} x="${l.x + dx}" y="${l.y + oy * k + dy}" style="font-size:${px * k}px;paint-order:stroke;stroke:var(--rlhalo);stroke-width:${3 * k}px">${esc(t)}</text>`;
  }
  // item labels: hovered and selected pieces always; the rest by size, largest first, and only
  // where they clear the room labels and the item labels already placed
  if (S.view.labels) {
    const want = [];
    for (const it of floorItems()) {
      const forced = S.sel.has(it.id) || it.id === hoverId;
      if (isRug(it) && !forced) continue;
      const sw = Math.min(it.w, it.d) * cam.s; if (sw < 26 && !forced) continue;
      want.push({ it, forced, area: it.w * it.d });
    }
    want.sort((a, b) => (b.forced - a.forced) || (b.area - a.area));
    for (const { it, forced } of want) {
      const name = itemName(it), max = Math.max(it.w, it.d) * cam.s / 6.2;
      const t = name.length > max ? name.slice(0, Math.max(3, max - 1)) + '…' : name;
      const box = labelBox(t, IL, Number(it.x), Number(it.y) + 3 * k, k);
      if (!forced && taken.some(b => boxesHit(b, box))) continue;
      taken.push(box);
      lab += `<text class="il" data-for="${esc(it.id)}" x="${Number(it.x)}" y="${Number(it.y) + 3 * k}" style="font-size:${10.5 * k}px;stroke-width:${2.4 * k}px">${esc(t)}</text>`;
    }
  }
  $('lyLabels').innerHTML = lab;

  // measures + auto dimensions
  let dm = '';
  for (const m of layout().measures.filter(m => m.f === S.view.floor))
    dm += `<g data-measure="${esc(m.id)}" class="measure${S.selMeasure === m.id ? ' on' : ''}">${dimLine(m.x1, m.y1, m.x2, m.y2, fmtM(Math.hypot(m.x2 - m.x1, m.y2 - m.y1)), 'user')}<line class="mhit" x1="${Number(m.x1)}" y1="${Number(m.y1)}" x2="${Number(m.x2)}" y2="${Number(m.y2)}" stroke-width="${14 * k}"/></g>`;
  if (drag && drag.kind === 'measure') dm += dimLine(drag.x1, drag.y1, drag.x2, drag.y2, fmtM(Math.hypot(drag.x2 - drag.x1, drag.y2 - drag.y1)), 'user');
  const sel = selectedItems();
  if (S.view.dims && sel.length === 1 && !isRug(sel[0])) {
    for (const g of sideGaps(sel[0], 500)) if (g.d < 500 && g.d > 1 && g.at) {
      const [x, y, dx, dy] = g.at; dm += dimLine(x, y, x + dx * g.d, y + dy * g.d, fmtCm(g.d), g.d < 60 ? 'tight' : 'auto');
    }
  }
  $('lyDims').innerHTML = dm;

  // notes
  $('lyNotes').innerHTML = layout().notes.filter(n => n.f === S.view.floor).map((n, i) =>
    `<g class="pin${S.selNote === n.id ? ' on' : ''}" data-note="${esc(n.id)}" transform="translate(${Number(n.x)} ${Number(n.y)}) scale(${Number(k)})"><path d="M0 0C-9-11-12-15-12-21A12 12 0 1 1 12-21C12-15 9-11 0 0Z" fill="${esc(NOTE_COLOURS[n.kind] || NOTE_COLOURS.note)}" stroke="#fff" stroke-width="2"/><text x="0" y="-17" text-anchor="middle" fill="#fff" style="font:800 11px Manrope,system-ui,sans-serif">${i + 1}</text></g>`).join('');

  renderClearances();
  renderSelectionUI();
  renderWalker();
  placeCard();
}

/* The walker on the plan while walking: a dot (drag to move) with a view cone as wide as the 3D
 * view, and a handle on its rim (drag to turn). Screen-sized; the selection card keeps clear of it. */
function renderWalker() {
  const g = $('lyWalk'); if (!g) return;
  if (!V3.walk || !V3.wp) { if (g.firstChild) g.innerHTML = ''; return; }
  const k = 1 / cam.s, L = 64 * k, c = V3.camera;
  const half = c ? Math.atan(Math.tan(c.fov * Math.PI / 360) * c.aspect) : 0.6;
  const ex = Math.sin(half) * L, ey = -Math.cos(half) * L;
  const x = Number(round1(V3.wp.x)), y = Number(round1(V3.wp.y)), rot = Number((-V3.yaw * 180 / Math.PI).toFixed(2));
  g.innerHTML = `<g class="walker" data-card-avoid transform="translate(${x} ${y}) rotate(${rot})">` +
    `<path class="wcone" d="M0 0L${-ex} ${ey}A${L} ${L} 0 0 1 ${ex} ${ey}Z"/>` +
    `<line class="wrim" x1="0" y1="0" x2="0" y2="${-L}"/>` +
    `<circle class="wturn" data-walker="turn" cx="0" cy="${-L}" r="${6 * k}"/>` +
    `<circle class="wdot" data-walker="move" cx="0" cy="0" r="${8 * k}" stroke-width="${2.5 * k}"/></g>`;
}

function renderSelectionUI() {
  const k = 1 / cam.s; let s = '';
  const sel = selectedItems();
  // the piece under the mouse gets a quiet outline (the selection has its own)
  const hov = hoverId && !S.sel.has(hoverId) && !drag ? floorItems().find(i => i.id === hoverId) : null;
  if (hov) s += `<g transform="translate(${Number(hov.x)} ${Number(hov.y)}) rotate(${Number(hov.rot)})"><rect class="hoverbox" x="${-Number(hov.w) / 2 - 1.5 * k}" y="${-Number(hov.d) / 2 - 1.5 * k}" width="${Number(hov.w) + 3 * k}" height="${Number(hov.d) + 3 * k}" rx="${2 * k}" vector-effect="non-scaling-stroke"/></g>`;
  for (const it of sel) {
    s += `<g transform="translate(${Number(it.x)} ${Number(it.y)}) rotate(${Number(it.rot)})"><rect class="selbox" x="${-Number(it.w) / 2 - 2 * k}" y="${-Number(it.d) / 2 - 2 * k}" width="${Number(it.w) + 4 * k}" height="${Number(it.d) + 4 * k}" vector-effect="non-scaling-stroke"/>`;
    if (sel.length === 1 && !it.locked) {
      const hs = 9 * k;
      s += `<line x1="0" y1="${-Number(it.d) / 2}" x2="0" y2="${-Number(it.d) / 2 - 26 * k}" class="selbox" vector-effect="non-scaling-stroke"/><circle class="handle rot" data-h="rot" cx="0" cy="${-Number(it.d) / 2 - 26 * k}" r="${7 * k}" vector-effect="non-scaling-stroke"/>`;
      for (const [h, x, y] of [['r', Number(it.w) / 2, 0], ['l', -Number(it.w) / 2, 0], ['f', 0, Number(it.d) / 2], ['b', 0, -Number(it.d) / 2]])
        if (!(h === 'b' && Number(it.d) * cam.s < 40))
          s += `<rect class="handle" data-h="${h}" x="${x - hs / 2}" y="${y - hs / 2}" width="${hs}" height="${hs}" rx="${2 * k}" vector-effect="non-scaling-stroke"/>`;
    }
    if (it.locked) s += `<text x="0" y="${4 * k}" text-anchor="middle" style="font-size:${13 * k}px" class="lockmark">locked</text>`;
    s += '</g>';
  }
  if (drag && drag.kind === 'marquee') {
    const x = Math.min(drag.x1, drag.x2), y = Math.min(drag.y1, drag.y2);
    s += `<rect class="marquee" x="${x}" y="${y}" width="${Math.abs(drag.x2 - drag.x1)}" height="${Math.abs(drag.y2 - drag.y1)}" vector-effect="non-scaling-stroke"/>`;
  }
  if (drag && drag.guides) for (const g of drag.guides)
    s += g.axis === 'x' ? `<line class="guide" x1="${g.v}" x2="${g.v}" y1="${g.a - 40}" y2="${g.b + 40}" vector-effect="non-scaling-stroke"/>` : `<line class="guide" y1="${g.v}" y2="${g.v}" x1="${g.a - 40}" x2="${g.b + 40}" vector-effect="non-scaling-stroke"/>`;
  $('lyUI').innerHTML = s;
}

function renderPlan() { renderBase(); renderItems(); renderDynamic(); drawMinimap(); }

/* ---------- minimap ---------- */
function drawMinimap() {
  const F = PLAN[S.view.floor], b = contentBox(F), mm = $('minimap');
  mm.setAttribute('viewBox', `${b[0] - 20} ${b[1] - 20} ${b[2] + 40} ${b[3] + 40}`);
  $('mmBody').innerHTML = `<path d="${F.walls.map(g => g.map(flatPath).join('')).join('')}" fill="currentColor" fill-rule="evenodd"/>` +
    floorItems().filter(i => !isRug(i)).map(it => `<polygon points="${corners(it).map(p => p.join(',')).join(' ')}" class="mmi"/>`).join('');
  drawMinimapView();
}
function drawMinimapView() {
  const r = $('mmView'); if (!r) return;
  r.setAttribute('x', cam.x); r.setAttribute('y', cam.y); r.setAttribute('width', svgW / cam.s); r.setAttribute('height', svgH / cam.s);
}

/* ---------- interaction ---------- */
let drag = null;
/* What the last pointerdown hit: the click re-renders the pieces, so a dblclick's own target is stale. */
let downHit = {}, lastTap = null;
const pointers = new Map();
let spaceDown = false;

function hitInfo(e) {
  const t = e.target;
  const w = t.closest && t.closest('[data-walker]'); if (w) return { walker: w.dataset.walker };
  const rm = t.closest && t.closest('[data-room]'); if (rm) return { room: +rm.dataset.room };
  const h = t.closest && t.closest('[data-h]'); if (h) return { handle: h.dataset.h };
  const n = t.closest && t.closest('[data-note]'); if (n) return { note: n.dataset.note };
  const m = t.closest && t.closest('[data-measure]'); if (m) return { measure: m.dataset.measure };
  const i = t.closest && t.closest('[data-id]'); if (i) return { item: i.dataset.id };
  return {};
}

function setupPlan() {
  const svg = $('plan');
  const ro = new ResizeObserver(() => {
    const r = svg.getBoundingClientRect(); if (!r.width) return;
    const first = svgW === 800 && svgH === 600 && !cams[S.view.floor];
    svgW = r.width; svgH = r.height;
    if (first) fitView(); else { applyCam(); renderDynamic(); }
  });
  ro.observe(svg);
  // the chrome changed size (wrapped, hidden, fonts loaded): new fit area; refit if still at fit
  const pane = $('planPane'), tools = $('planTools');
  const cro = new ResizeObserver(() => {
    tools.classList.toggle('compact', pane.clientWidth > 0 && pane.clientWidth < 700);
    chromeVer++;
    if (fitCam === JSON.stringify([S.view.floor, cam]) && svg.getBoundingClientRect().width) fitView();
  });
  cro.observe(pane);
  for (const el of pane.querySelectorAll(':scope > .float')) { cro.observe(el); for (const c of el.children) cro.observe(c); }

  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const r = svg.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    const trackpadPan = !e.ctrlKey && e.deltaMode === 0 && Math.abs(e.deltaX) > 0.5;
    if (trackpadPan || e.shiftKey) { cam.x += (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) / cam.s; if (!e.shiftKey) cam.y += e.deltaY / cam.s; applyCam(); renderDynamic(); return; }
    zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022)), sx, sy);
  }, { passive: false });

  svg.addEventListener('pointerdown', onDown);
  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerup', onUp);
  svg.addEventListener('pointerleave', () => { if (!drag) setHover(null); });
  svg.addEventListener('pointercancel', onUp);
  svg.addEventListener('dblclick', e => {
    // a double-click on a piece is handled in onDown (the first click re-renders the piece, so the
    // browser may not send a dblclick at all); here only empty canvas is left
    const h = downHit;
    if (!h.item && !h.note && !h.measure && !h.handle && !h.walker && h.room == null) fitView();
  });
  svg.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  svg.addEventListener('drop', e => {
    e.preventDefault();
    blurInspector();   // a focused note or field commits its own step before the piece is added
    const ref = e.dataTransfer.getData('text/x-ref'); if (!ref) return;
    const [x, y] = screenToWorld(e); addItem(ref, x, y);
  });

  const mm = $('minimap');
  const mmMove = e => {
    const r = mm.getBoundingClientRect(), vb = mm.viewBox.baseVal;
    const sc = Math.max(vb.width / r.width, vb.height / r.height);
    const wx = vb.x + (e.clientX - r.left - (r.width - vb.width / sc) / 2) * sc, wy = vb.y + (e.clientY - r.top - (r.height - vb.height / sc) / 2) * sc;
    cam.x = wx - svgW / cam.s / 2; cam.y = wy - svgH / cam.s / 2; applyCam(); renderDynamic();
  };
  mm.addEventListener('pointerdown', e => { mm.setPointerCapture(e.pointerId); mmMove(e); mm.onpointermove = mmMove; });
  mm.addEventListener('pointerup', () => { mm.onpointermove = null; });
}

/* Blur a focused inspector field so its pending change commits before the selection moves. */
function blurInspector() {
  const a = document.activeElement;
  if (a && a !== document.body && $('inspector').contains(a)) a.blur();
}

function onDown(e) {
  downHit = hitInfo(e);
  const tap = lastTap; lastTap = null;   // only back-to-back presses on one piece make a double-click
  blurInspector();
  const svg = $('plan');
  svg.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 2) {
    // pinch / two-finger pan
    if (drag) cancelDrag();
    const [a, b] = [...pointers.values()];
    drag = { kind: 'pinch', d0: Math.hypot(a[0] - b[0], a[1] - b[1]), c0: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], cam0: { ...cam } };
    return;
  }
  const [wx, wy] = screenToWorld(e);
  if (e.button === 1 || spaceDown || S.view.tool === 'pan') {
    drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, cam0: { ...cam } }; svg.classList.add('panning'); return;
  }
  if (e.button !== 0) return;
  const hit = downHit;
  if (hit.walker && V3.walk) { cancelGlide(); drag = { kind: 'walker', turn: hit.walker === 'turn' }; return; }
  if (hit.room != null && V3.walk) { walkToRoom(hit.room); return; }
  if (S.view.tool === 'measure' && !hit.handle) {
    const [x, y] = snapPoint(wx, wy, e);
    drag = { kind: 'measure', x1: x, y1: y, x2: x, y2: y }; return;
  }
  if (S.view.tool === 'note' && !hit.note) {
    e.preventDefault();
    change('Add note', () => { const n = { id: uid('n'), f: S.view.floor, x: round1(wx), y: round1(wy), kind: 'note', text: '' }; layout().notes.push(n); S.selNote = n.id; S.sel.clear(); S.selMeasure = null; });
    setTool('select'); { const t = $('noteText'); if (t) t.focus(); } return;
  }
  if (hit.handle) {
    const it = selectedItems()[0]; if (!it) return;
    begin();
    drag = { kind: hit.handle === 'rot' ? 'rotate' : 'resize', h: hit.handle, it, start: { ...it } }; return;
  }
  if (hit.note) {
    S.selNote = hit.note; S.sel.clear(); S.selMeasure = null;
    const n = layout().notes.find(n => n.id === hit.note);
    begin(); drag = { kind: 'note', n, x0: n.x, y0: n.y, ox: n.x - wx, oy: n.y - wy, sx: e.clientX, sy: e.clientY };
    renderAll(); return;
  }
  if (hit.measure) { S.selMeasure = hit.measure; S.sel.clear(); S.selNote = null; renderAll(); return; }
  if (hit.item) {
    S.selNote = null; S.selMeasure = null;
    if (e.shiftKey || e.metaKey || e.ctrlKey) { S.sel.has(hit.item) ? S.sel.delete(hit.item) : S.sel.add(hit.item); renderAll(); return; }
    if (!S.sel.has(hit.item)) { S.sel.clear(); S.sel.add(hit.item); }
    lastTap = { id: hit.item, t: e.timeStamp, x: e.clientX, y: e.clientY };
    if (tap && tap.id === hit.item && e.timeStamp - tap.t < 450 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 8) {
      lastTap = null;
      const it = layout().items.find(i => i.id === hit.item);
      if (it && !it.locked) change('Rotate', () => { it.rot = (Math.round(it.rot / 90) * 90 + 90) % 360; }); else renderAll();
      return;
    }
    const movers = selectedItems().filter(i => !i.locked);
    begin();
    drag = { kind: 'move', sx: e.clientX, sy: e.clientY, wx, wy, moved: false, start: movers.map(i => ({ it: i, x: i.x, y: i.y })), e };
    renderAll(); return;
  }
  // empty canvas
  if (e.pointerType === 'touch') { drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, cam0: { ...cam }, tapClear: true }; return; }
  if (!e.shiftKey) { S.sel.clear(); S.selNote = null; S.selMeasure = null; }
  drag = { kind: 'marquee', x1: wx, y1: wy, x2: wx, y2: wy, base: new Set(S.sel) };
  renderAll();
}

/* A second pointer turned the gesture into a pinch: put back what the gesture changed. */
function cancelDrag() {
  const k = drag.kind;
  if (k === 'move') { for (const s of drag.start) { s.it.x = s.x; s.it.y = s.y; } }
  else if (k === 'rotate' || k === 'resize') Object.assign(drag.it, drag.start);
  else if (k === 'note') { drag.n.x = drag.x0; drag.n.y = drag.y0; }
  else return;
  H.pending = null; drag = null;
  renderAll();
}

function onMove(e) {
  const [wx, wy] = screenToWorld(e);
  $('cursorPos').textContent = `${(wx / 100).toFixed(2)}, ${(wy / 100).toFixed(2)} m`;
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (!drag) { setHover(e.pointerType === 'mouse' ? hitInfo(e).item || null : null); return; }
  if (drag.kind === 'pinch' && pointers.size >= 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const r = $('plan').getBoundingClientRect();
    const ns = clamp(drag.cam0.s * d / drag.d0, fitScale() * 0.4, 12);
    const wx0 = drag.cam0.x + (drag.c0[0] - r.left) / drag.cam0.s, wy0 = drag.cam0.y + (drag.c0[1] - r.top) / drag.cam0.s;
    cam = { s: ns, x: wx0 - (c[0] - r.left) / ns, y: wy0 - (c[1] - r.top) / ns };
    applyCam(); renderDynamic(); return;
  }
  if (drag.kind === 'pan') {
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.tapClear = false;
    cam.x = drag.cam0.x - (e.clientX - drag.sx) / cam.s; cam.y = drag.cam0.y - (e.clientY - drag.sy) / cam.s; applyCam(); renderDynamic(); return;
  }
  if (drag.kind === 'walker') {
    if (!V3.walk) return;
    // the walker follows wherever it fits (the nearest such point within 45 cm), so a drop is always clear
    if (drag.turn) V3.yaw = yawOf(wx - V3.wp.x, wy - V3.wp.y);
    else { const p = nearestStand(floorWalk(S.view.floor), { x: wx, y: wy }, WALK.radius, 45); if (p) V3.wp = p; }
    placeWalker(); return;
  }
  if (drag.kind === 'measure') { const [x, y] = snapPoint(wx, wy, e, [drag.x1, drag.y1]); drag.x2 = x; drag.y2 = y; renderDynamic(); return; }
  if (drag.kind === 'marquee') {
    drag.x2 = wx; drag.y2 = wy;
    const x0 = Math.min(drag.x1, wx), x1 = Math.max(drag.x1, wx), y0 = Math.min(drag.y1, wy), y1 = Math.max(drag.y1, wy);
    S.sel = new Set(drag.base);
    for (const it of floorItems()) if (it.x >= x0 && it.x <= x1 && it.y >= y0 && it.y <= y1) S.sel.add(it.id);
    renderItems(); renderSelectionUI(); return;
  }
  if (drag.kind === 'note') { drag.n.x = round1(wx + drag.ox); drag.n.y = round1(wy + drag.oy); renderDynamic(); return; }
  if (drag.kind === 'move') {
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 3) return;
    drag.moved = true;
    let dx = wx - drag.wx, dy = wy - drag.wy;
    [dx, dy] = snapMove(dx, dy, e);
    for (const s of drag.start) { s.it.x = round1(s.x + dx); s.it.y = round1(s.y + dy); }
    renderItems(); renderDynamic(); syncInspectorLive(); return;
  }
  if (drag.kind === 'rotate') {
    const it = drag.it;
    let a = Math.atan2(wy - it.y, wx - it.x) * 180 / Math.PI + 90;
    if (!e.altKey) { const step = e.shiftKey ? 45 : 15; a = Math.round(a / step) * step; }
    it.rot = ((Math.round(a * 10) / 10) % 360 + 360) % 360;
    renderItems(); renderDynamic(); syncInspectorLive(); return;
  }
  if (drag.kind === 'resize') {
    const it = drag.it, s0 = drag.start, [lx, ly] = toLocal(s0, wx, wy);
    const snap = v => S.view.snap && !e.altKey ? Math.round(v) : round1(v);
    if (drag.h === 'r' || drag.h === 'l') {
      const fixed = drag.h === 'r' ? -s0.w / 2 : s0.w / 2;
      const w = snap(Math.max(5, Math.abs(lx - fixed)));
      const cx = fixed + (drag.h === 'r' ? w / 2 : -w / 2);
      const [x, y] = toWorld(s0, cx, 0); Object.assign(it, { w, x: round1(x), y: round1(y) });
    } else {
      const fixed = drag.h === 'f' ? -s0.d / 2 : s0.d / 2;
      const d = snap(Math.max(5, Math.abs(ly - fixed)));
      const cy = fixed + (drag.h === 'f' ? d / 2 : -d / 2);
      const [x, y] = toWorld(s0, 0, cy); Object.assign(it, { d, x: round1(x), y: round1(y) });
    }
    it.measured = true;
    renderItems(); renderDynamic(); syncInspectorLive();
  }
}

function onUp(e) {
  pointers.delete(e.pointerId);
  if (!drag) return;
  const k = drag.kind;
  if (k === 'pinch') { if (pointers.size < 2) drag = null; return; }
  if (k === 'walker') { drag = null; placeCard(); return; }
  if (k === 'pan') { $('plan').classList.remove('panning'); if (drag.tapClear) { S.sel.clear(); S.selNote = null; S.selMeasure = null; drag = null; renderAll(); return; } }
  if (k === 'measure') {
    const len = Math.hypot(drag.x2 - drag.x1, drag.y2 - drag.y1);
    const m = { id: uid('m'), f: S.view.floor, x1: round1(drag.x1), y1: round1(drag.y1), x2: round1(drag.x2), y2: round1(drag.y2) };
    drag = null;
    if (len > 5) change('Add measurement', () => { layout().measures.push(m); S.selMeasure = m.id; });
    else renderDynamic();
    return;
  }
  if (k === 'move') { drag.guides = null; if (drag.moved) { commit('Move'); lastTap = null; } else H.pending = null; }
  if (k === 'rotate') commit('Rotate');
  if (k === 'resize') commit('Resize');
  if (k === 'note') {
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 3) commit('Move note');
    else { drag.n.x = drag.x0; drag.n.y = drag.y0; H.pending = null; }
  }
  drag = null;
  renderAll();
}

/* ---------- snapping ---------- */
function snapPoint(x, y, e, from) {
  if (e.altKey) return [x, y];
  if (from && e.shiftKey) { // lock to horizontal / vertical
    if (Math.abs(x - from[0]) > Math.abs(y - from[1])) y = from[1]; else x = from[0];
  }
  // snap onto wall faces close by
  const thr = 10 / cam.s;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const c0 = cell(S.view.floor, x, y); if (c0 >= 3) break;
    for (let t = 0; t <= thr; t += 1) if (cell(S.view.floor, x + dx * t, y + dy * t) === 4) { x += dx * t; y += dy * t; break; }
  }
  return S.view.snap ? [Math.round(x), Math.round(y)] : [x, y];
}

function snapMove(dx, dy, e) {
  drag.guides = null;
  if (e.altKey) return [dx, dy];
  const movers = drag.start.map(s => s.it);
  if (!movers.length) return [dx, dy];
  // group bounding box at proposed position
  const box = movers.map(s => aabb({ ...s, x: drag.start.find(t => t.it === s).x + dx, y: drag.start.find(t => t.it === s).y + dy }))
    .reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
  if (S.view.snap) {
    const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
    dx += Math.round(cx / 5) * 5 - cx; dy += Math.round(cy / 5) * 5 - cy;
    box[0] += Math.round(cx / 5) * 5 - cx; box[2] += Math.round(cx / 5) * 5 - cx; box[1] += Math.round(cy / 5) * 5 - cy; box[3] += Math.round(cy / 5) * 5 - cy;
  }
  const thr = 7 / cam.s, guides = [];
  const others = floorItems().filter(o => !S.sel.has(o.id));
  const xs = [box[0], (box[0] + box[2]) / 2, box[2]], ys = [box[1], (box[1] + box[3]) / 2, box[3]];
  let bx = null, by = null;
  for (const o of others) {
    const b = aabb(o), oxs = [b[0], (b[0] + b[2]) / 2, b[2]], oys = [b[1], (b[1] + b[3]) / 2, b[3]];
    for (const a of xs) for (const v of oxs) { const d = v - a; if (Math.abs(d) < thr && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, v, a: Math.min(b[1], box[1]), b: Math.max(b[3], box[3]) }; }
    for (const a of ys) for (const v of oys) { const d = v - a; if (Math.abs(d) < thr && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, v, a: Math.min(b[0], box[0]), b: Math.max(b[2], box[2]) }; }
  }
  if (bx) { dx += bx.d; guides.push({ axis: 'x', v: bx.v, a: bx.a, b: bx.b }); }
  if (by) { dy += by.d; guides.push({ axis: 'y', v: by.v, a: by.a, b: by.b }); }
  // pull against walls when a single upright piece is close to one
  if (movers.length === 1 && movers[0].rot % 90 === 0) {
    const it = movers[0], probe = { ...it, x: drag.start[0].x + dx, y: drag.start[0].y + dy };
    const bb = aabb(probe), wthr = 12 / cam.s + 4;
    const near = (x, y, ux, uy) => { for (let t = 0; t <= wthr; t += 1) { const c = cell(it.f, x + ux * t, y + uy * t); if (c >= 3) return t; } return null; };
    const cxm = (bb[0] + bb[2]) / 2, cym = (bb[1] + bb[3]) / 2;
    const L1 = near(bb[0] - 0.5, cym, -1, 0), R1 = near(bb[2] + 0.5, cym, 1, 0), T1 = near(cxm, bb[1] - 0.5, 0, -1), B1 = near(cxm, bb[3] + 0.5, 0, 1);
    if (!bx) { if (L1 != null && (R1 == null || L1 <= R1)) dx -= L1; else if (R1 != null) dx += R1; }
    if (!by) { if (T1 != null && (B1 == null || T1 <= B1)) dy -= T1; else if (B1 != null) dy += B1; }
  }
  drag.guides = guides;
  return [dx, dy];
}
