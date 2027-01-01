/* ---------------------------------------------------------------------------
 * Top-down furniture drawings (SVG markup), centred on (0,0) in centimetres.
 * The back of every piece is at the top (-y).
 * ------------------------------------------------------------------------- */

/* '#rrggbb' or the short '#rgb' form (expanded, so '#ddd' is #dddddd). */
function hexToRgb(h) {
  let x = h.replace('#', '');
  if (x.length === 3) x = x.replace(/./g, c => c + c);
  const n = parseInt(x, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(h, amt) {
  const [r, g, b] = hexToRgb(h);
  const f = v => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return '#' + [f(r), f(g), f(b)].map(v => v.toString(16).padStart(2, '0')).join('');
}
function luma(h) { const [r, g, b] = hexToRgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }

/* o.ol (or L's last argument) marks a part of the piece's silhouette: the plan outlines those parts
 * darker than the inner detail (see planCss in plan2d.js). */
const OL = o => o && o.ol ? ' class="ol"' : '';
const R = (x, y, w, h, fill, o = {}) =>
  `<rect${OL(o)} x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(w, 0).toFixed(1)}" height="${Math.max(h, 0).toFixed(1)}"${o.rx ? ` rx="${o.rx.toFixed(1)}"` : ''} fill="${esc(fill)}"${o.s ? ` stroke="${esc(o.s)}" stroke-width="${Number(o.sw) || 0.8}"` : ''}${o.op ? ` fill-opacity="${Number(o.op)}"` : ''}/>`;
const C = (cx, cy, r, fill, o = {}) =>
  `<circle${OL(o)} cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${Math.max(r, 0).toFixed(1)}" fill="${esc(fill)}"${o.s ? ` stroke="${esc(o.s)}" stroke-width="${Number(o.sw) || 0.8}"` : ''}/>`;
const E = (cx, cy, rx, ry, fill, o = {}) =>
  `<ellipse${OL(o)} cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${Math.max(rx, 0).toFixed(1)}" ry="${Math.max(ry, 0).toFixed(1)}" fill="${esc(fill)}"${o.s ? ` stroke="${esc(o.s)}" stroke-width="${Number(o.sw) || 0.8}"` : ''}/>`;
const L = (x1, y1, x2, y2, c, sw = 0.8, ol = false) =>
  `<line${ol ? ' class="ol"' : ''} x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${esc(c)}" stroke-width="${Number(sw)}" stroke-linecap="round"/>`;
const PATH = (d, fill, o = {}) => `<path${OL(o)} d="${esc(d)}" fill="${esc(fill)}"${o.s ? ` stroke="${esc(o.s)}" stroke-width="${Number(o.sw) || 0.8}"` : ''}/>`;

function sofaIcon(w, d, c, seats) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.22), back = shade(c, -0.1), arm = shade(c, -0.06);
  const bh = Math.min(d * 0.28, 26), aw = Math.min(w * 0.1, 22, d * 0.24);
  let s = R(X, Y, w, d, c, { rx: Math.min(8, d * 0.1), s: line, ol: 1 });
  s += R(X + 1, Y + 1, w - 2, bh, back, { rx: 6 });
  s += R(X + 1, Y + bh * 0.4, aw, d - bh * 0.4 - 1, arm, { rx: aw * 0.45, s: line, sw: 0.5 });
  s += R(X + w - aw - 1, Y + bh * 0.4, aw, d - bh * 0.4 - 1, arm, { rx: aw * 0.45, s: line, sw: 0.5 });
  const n = seats || Math.max(1, Math.round((w - 2 * aw) / 65));
  const cw = (w - 2 * aw - 4) / n;
  for (let i = 0; i < n; i++) s += R(X + aw + 2 + i * cw + 1, Y + bh + 1, cw - 2, d - bh - 5, shade(c, 0.06), { rx: 5, s: line, sw: 0.5 });
  return s;
}
function armchairIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.22);
  const m = Math.min(w, d);
  return R(X, Y, w, d, c, { rx: m * 0.3, s: line, ol: 1 }) + R(X + 3, Y + 2, w - 6, d * 0.3, shade(c, -0.08), { rx: m * 0.18 }) +
    R(X + w * 0.18, Y + d * 0.32, w * 0.64, d * 0.6, shade(c, 0.08), { rx: m * 0.16, s: line, sw: 0.5 });
}
function tableIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.2);
  let s = R(X, Y, w, d, c, { rx: 2, s: line, ol: 1 });
  const n = Math.max(2, Math.round(d / 11));
  for (let i = 1; i < n; i++) s += L(X + 2, Y + i * d / n, X + w - 2, Y + i * d / n, shade(c, -0.08), 0.5);
  return s + R(X + 2, Y + 2, w - 4, d - 4, 'none', { s: shade(c, 0.12), sw: 0.6 });
}
function roundTableIcon(w, d, c) {
  const line = shade(c, -0.22);
  return E(0, 0, w / 2, d / 2, c, { s: line, ol: 1 }) + E(0, 0, w / 2 - 4, d / 2 - 4, 'none', { s: shade(c, 0.14), sw: 0.6 }) +
    (Math.min(w, d) > 60 ? E(0, 0, w * 0.12, d * 0.12, 'none', { s: shade(c, -0.1), sw: 0.5 }) : '');
}
function chairIcon(w, d, c, extra) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.25), m = Math.min(w, d);
  let s = R(X, Y, w, d, c, { rx: m * 0.16, s: line, ol: 1 });
  if (extra && extra.woven) for (let i = 1; i < 5; i++) s += L(X + 2, Y + d * 0.2 + i * d * 0.16, X + w - 2, Y + d * 0.2 + i * d * 0.16, shade(c, 0.25), 0.6);
  return s + R(X + 1, Y + 1, w - 2, d * 0.2, shade(c, -0.18), { rx: m * 0.1 });
}
function stoolIcon(w, d, c) {
  const m = Math.min(w, d) / 2;
  return C(0, 0, m, c, { s: shade(c, -0.3), ol: 1 }) + C(0, 0, m * 0.66, shade(c, 0.12));
}
function benchIcon(w, d, c, extra) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.22);
  let s = R(X, Y, w, d, c, { rx: extra && extra.soft ? 5 : 2, s: line, ol: 1 });
  if (extra && extra.slats) for (let i = 0; i < 4; i++) s += R(X + 2 + i * (w - 4) / 4, Y + 2, (w - 4) / 4 - 1.6, d - 4, extra.slats);
  else if (extra && extra.soft) for (let i = 1; i < 5; i++) s += C(X + i * w / 5, 0, 1.3, line);
  else s += L(X + 3, 0, X + w - 3, 0, shade(c, -0.12), 0.6);
  return s;
}
function cabinetIcon(w, d, c, extra) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.28);
  let s = R(X, Y, w, d, c, { rx: 1.5, s: line, ol: 1 });
  if (extra && extra.planter) return s + R(X + 3, Y + 3, w - 6, d - 6, '#6f8f5c', { rx: 3 }) + C(X + w * 0.3, 0, d * 0.25, '#5d7f4d') + C(X + w * 0.7, 2, d * 0.22, '#7aa067');
  if (extra && extra.worktop) return s + R(X + 3, Y + 3, w - 6, d - 6, 'none', { s: shade(c, -0.12), sw: 0.6 });
  const doors = Math.max(1, Math.round(w / 50));
  for (let i = 1; i < doors; i++) s += L(X + i * w / doors, Y + 2, X + i * w / doors, Y + d - 2, line, 0.6);
  s += L(X + 2, Y + d - 3, X + w - 2, Y + d - 3, shade(c, 0.15), 0.8);
  for (let i = 0; i < doors; i++) s += C(X + (i + 0.5) * w / doors, Y + d - 6, 1.2, line);
  return s;
}
function wardrobeIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.3);
  let s = R(X, Y, w, d, c, { rx: 1, s: line, sw: 1, ol: 1 });
  s += L(X + 4, Y + d * 0.42, X + w - 4, Y + d * 0.42, shade(c, -0.18), 0.8);
  const doors = Math.max(2, Math.round(w / 50));
  for (let i = 1; i < doors; i++) s += L(X + i * w / doors, Y + d * 0.75, X + i * w / doors, Y + d, line, 0.8);
  return s + L(X, Y + d - 1, X + w, Y + d - 1, line, 1.2);
}
function bookcaseIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.3);
  let s = R(X, Y, w, d, c, { rx: 1, s: line, ol: 1 }) + R(X + 1.5, Y + 1.5, w - 3, d - 3, shade(c, 0.2));
  const bays = Math.max(1, Math.round(w / 40));
  const cols = ['#8c4a3c', '#3e5a6e', '#c9a25e', '#5e7a52', '#7b5f86', '#b9b2a4'];
  for (let i = 0; i < bays; i++) {
    const bx = X + 1.5 + i * (w - 3) / bays, bw = (w - 3) / bays;
    let x = bx + 1.5, k = i * 3;
    while (x < bx + bw - 3) { const t = 2 + ((k * 7) % 3); s += R(x, Y + 3, t, d - 6, cols[k % cols.length]); x += t + 0.6; k++; }
    if (i) s += L(bx, Y + 1.5, bx, Y + d - 1.5, line, 1);
  }
  return s;
}
function mediaIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.3), lite = shade(c, 0.18);
  let s = R(X, Y, w, d, c, { rx: 1.5, s: line, ol: 1 });
  const n = Math.max(2, Math.round(w / 55));
  for (let i = 0; i < n; i++) s += R(X + 2 + i * (w - 4) / n, Y + 2, (w - 4) / n - 2, d - 4, 'none', { s: lite, sw: 0.7 });
  return s;
}
function tvIcon(w, d, c) {
  const X = -w / 2;
  return R(X + w * 0.3, -d / 2, w * 0.4, d, '#5a5d62', { rx: 2, ol: 1 }) + R(X, -3, w, 6, c, { rx: 1, s: '#000', ol: 1 }) + L(X + 3, 3, X + w - 3, 3, '#7aa7d6', 0.8);
}
function deskIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.25);
  let s = R(X, Y, w, d, c, { rx: 1.5, s: line, ol: 1 }) + R(X + 2, Y + 2, w - 4, d - 4, 'none', { s: shade(c, -0.1), sw: 0.6 });
  s += R(X + w * 0.36, Y + d * 0.12, w * 0.28, d * 0.1, '#2b2d30', { rx: 1 });
  s += R(X + w * 0.42, Y + d * 0.52, w * 0.16, d * 0.18, '#dcdcdc', { rx: 1, s: '#9a9a9a', sw: 0.4 });
  return s;
}
function cornerDeskIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.25), t = Math.min(70, w * 0.47, d * 0.47);
  return PATH(`M${X},${Y}h${w}v${t}h${-(w - t)}v${d - t}h${-t}Z`, c, { s: line, ol: 1 }) + R(X + t * 0.2, Y + t * 0.15, t * 0.5, 7, '#2b2d30', { rx: 1 });
}
function officeChairIcon(w, d, c) {
  const m = Math.min(w, d) / 2;
  let s = '';
  for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5 - Math.PI / 2; s += L(0, 0, Math.cos(a) * m * 0.95, Math.sin(a) * m * 0.95, '#555', 2.2, true); }
  return s + C(0, 4, m * 0.62, c, { s: '#000', sw: 0.5, ol: 1 }) + R(-m * 0.6, -m * 0.95, m * 1.2, m * 0.38, shade(c, -0.2), { rx: 4, ol: 1 });
}
function bedIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.22), hb = Math.min(10, d * 0.06);
  let s = R(X, Y, w, d, c, { rx: 3, s: line, ol: 1 });
  s += R(X, Y, w, hb, shade(c, -0.35), { rx: 2 });
  const pillows = w > 110 ? 2 : 1, pw = (w - 14 - (pillows - 1) * 6) / pillows;
  for (let i = 0; i < pillows; i++) s += R(X + 7 + i * (pw + 6), Y + hb + 5, pw, Math.min(30, d * 0.14), '#f8f7f4', { rx: 5, s: '#c9c4ba', sw: 0.6 });
  const dy = Y + hb + 5 + Math.min(30, d * 0.14) + 6;
  s += R(X + 2, dy, w - 4, d - (dy - Y) - 2, shade(c, 0.14), { rx: 3, s: line, sw: 0.6 });
  s += L(X + 2, dy + 18, X + w - 2, dy + 18, line, 0.6);
  return s;
}
function bunkIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2;
  return bedIcon(w, d, c) + L(X + 4, Y + d * 0.55, X + 4, Y + d - 6, '#7a6a55', 2) + L(X + 4, Y + d * 0.62, X + 10, Y + d * 0.62, '#7a6a55', 1) +
    L(X + 4, Y + d * 0.72, X + 10, Y + d * 0.72, '#7a6a55', 1);
}
function cotIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.3);
  let s = R(X, Y, w, d, c, { rx: 3, s: line, sw: 1.2, ol: 1 }) + R(X + 4, Y + 4, w - 8, d - 8, '#fbfaf7', { rx: 2 });
  for (let x = X + 8; x < X + w - 4; x += 6) { s += L(x, Y + 1, x, Y + 3, line, 0.7); s += L(x, Y + d - 3, x, Y + d - 1, line, 0.7); }
  return s;
}
function nightstandIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.28);
  return R(X, Y, w, d, c, { rx: 1.5, s: line, ol: 1 }) + R(X + 3, Y + 3, w - 6, d - 6, 'none', { s: shade(c, -0.12), sw: 0.6 }) + C(0, 0, Math.min(w, d) * 0.18, '#f1e6c8', { s: '#c7b37a', sw: 0.6 });
}
function ottomanIcon(w, d, c, extra) {
  const X = -w / 2, Y = -d / 2, line = shade(c, -0.22), m = Math.min(w, d);
  let s = R(X, Y, w, d, c, { rx: m * 0.18, s: line, ol: 1 }) + R(X + 3, Y + 3, w - 6, d - 6, shade(c, 0.08), { rx: m * 0.14, s: shade(c, -0.08), sw: 0.5 });
  if (extra && extra.futon) for (let i = 1; i < 3; i++) s += L(X + i * w / 3, Y + 2, X + i * w / 3, Y + d - 2, line, 1);
  return s;
}
function roundOttomanIcon(w, d, c) {
  return E(0, 0, w / 2, d / 2, c, { s: shade(c, -0.25), ol: 1 }) + E(0, 0, w / 2 - 4, d / 2 - 4, 'none', { s: shade(c, 0.15), sw: 0.7 });
}
function mirrorIcon(w, d, c) {
  const X = -w / 2;
  return R(X, -d / 2, w, 4, c, { rx: 1, ol: 1 }) + R(X + 2, -d / 2 + 1, w - 4, 2, '#cfe3ee') + L(X + 4, -d / 2 + 4, X + w * 0.3, d / 2, shade(c, -0.3), 1) + L(X + w - 4, -d / 2 + 4, X + w * 0.7, d / 2, shade(c, -0.3), 1);
}
function pianoIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2;
  let s = R(X, Y, w, d * 0.6, c, { rx: 1.5, s: '#000', ol: 1 }) + R(X + 4, Y + d * 0.6, w - 8, d * 0.18, '#f6f4ee', { s: '#333', sw: 0.5, ol: 1 });
  for (let x = X + 7; x < X + w - 6; x += 4.5) s += R(x, Y + d * 0.6, 2.2, d * 0.1, '#111');
  return s + R(X + w * 0.3, Y + d * 0.82, w * 0.4, d * 0.16, shade(c, 0.1), { rx: 2, ol: 1 });
}
function fireplaceIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2;
  return R(X, Y, w, d, c, { s: shade(c, -0.3), ol: 1 }) + R(X + w * 0.25, Y, w * 0.5, d * 0.65, '#3a3532') + R(X + w * 0.32, Y + 2, w * 0.36, d * 0.3, '#c86f3a', { op: 0.6 });
}
function applianceIcon(w, d, c, extra) {
  const X = -w / 2, Y = -d / 2, line = shade(c, luma(c) > 0.5 ? -0.35 : 0.3);
  let s = R(X, Y, w, d, c, { rx: 2, s: line, ol: 1 });
  if (extra && extra.hob) { const n = w > 70 ? 3 : 2; for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) s += C(X + (i + 0.5) * w / n, Y + (j + 0.5) * d / 2 - 2, Math.min(w / n, d / 2) * 0.3, 'none', { s: line, sw: 1 }); }
  else if (extra && extra.drum) s += C(0, 2, Math.min(w, d) * 0.32, 'none', { s: line, sw: 1.2 });
  else s += L(X + 3, Y + d - 4, X + w - 3, Y + d - 4, line, 0.8);
  return s;
}
function trolleyIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2;
  let s = R(X, Y, w, d, c, { rx: 2, ol: 1 }) + R(X + 2, Y + 2, w - 4, d - 4, shade(c, 0.2));
  for (let i = 1; i < 4; i++) s += L(X + 2, Y + i * d / 4, X + w - 2, Y + i * d / 4, c, 0.7);
  return s;
}
function bathIcon(w, d, c) {
  return R(-w / 2, -d / 2, w, d, c, { rx: Math.min(w, d) * 0.45, s: '#9aa3a8', ol: 1 }) + R(-w / 2 + 7, -d / 2 + 7, w - 14, d - 14, '#e4eef3', { rx: Math.min(w, d) * 0.35, s: '#b9c4ca', sw: 0.6 }) + C(w / 2 - 18, 0, 2.2, '#9aa3a8');
}
function rugIcon(w, d, c, extra) {
  const X = -w / 2, Y = -d / 2, p = extra && extra.pattern;
  let s = R(X, Y, w, d, c, { ol: 1 });
  if (p === 'rust') { const n = 9; for (let i = 1; i < n; i += 2) s += R(X, Y + i * d / n, w, d / n, '#e2c79c'); s += R(X + 3, Y + 3, w - 6, d - 6, 'none', { s: '#7e3f23', sw: 1 }); }
  else if (p === 'stripes') { s += R(X, Y + d * 0.2, w, d * 0.08, shade(c, -0.35)) + R(X, Y + d * 0.72, w, d * 0.08, shade(c, -0.35)) + R(X + 3, Y + 3, w - 6, d - 6, 'none', { s: shade(c, -0.2), sw: 1 }); }
  else if (p === 'weave') { for (let x = X + 4; x < X + w; x += 5) s += L(x, Y, x, Y + d, shade(c, -0.12), 0.35); for (let y = Y + 4; y < Y + d; y += 5) s += L(X, y, X + w, y, shade(c, -0.12), 0.35); s += R(X + 3, Y + 3, w - 6, d - 6, 'none', { s: shade(c, -0.3), sw: 1 }); }
  else if (p === 'fringe') {
    for (let i = 1; i < 6; i++) s += R(X, Y + i * d / 6 - 1, w, 2, i % 2 ? '#e7d3b4' : shade(c, -0.35));
    s += R(X + 4, Y + 4, w - 8, d - 8, 'none', { s: '#e7d3b4', sw: 1 });
    for (let y = Y + 2; y < Y + d - 1; y += 2.6) s += L(X - 4, y, X, y, '#e7d3b4', 0.6) + L(X + w, y, X + w + 4, y, '#e7d3b4', 0.6);
  } else { s += R(X + 4, Y + 4, w - 8, d - 8, 'none', { s: shade(c, -0.15), sw: 1 }) + R(X + 9, Y + 9, w - 18, d - 18, 'none', { s: shade(c, 0.15), sw: 1 }); }
  return s;
}
function roundRugIcon(w, d, c) {
  return E(0, 0, w / 2, d / 2, c, { ol: 1 }) + E(0, 0, w / 2 - 6, d / 2 - 6, 'none', { s: shade(c, -0.15), sw: 1 }) + E(0, 0, w / 2 - 14, d / 2 - 14, 'none', { s: shade(c, 0.15), sw: 0.8 });
}
function lampIcon(w, d, c) {
  const m = Math.min(w, d) / 2;
  return C(0, 0, m, '#f3e7bf', { s: '#b9a867', sw: 0.8, ol: 1 }) + C(0, 0, m * 0.35, c);
}
function arcLampIcon(w, d, c) {
  const m = w / 2;
  return C(0, -d / 2 + m, m, c, { ol: 1 }) + PATH(`M0,${(-d / 2 + m).toFixed(1)} Q${(w * 0.6).toFixed(1)},0 0,${(d / 2 - m).toFixed(1)}`, 'none', { s: c, sw: 2, ol: 1 }) + C(0, d / 2 - m, m * 0.9, '#f3e7bf', { s: '#b9a867', sw: 0.8, ol: 1 });
}
function plantIcon(w, d, c) {
  const m = Math.min(w, d) / 2;
  let s = C(0, 0, m * 0.55, '#8d6e57');
  for (let i = 0; i < 7; i++) { const a = i * 0.9; s += E(Math.cos(a) * m * 0.5, Math.sin(a) * m * 0.5, m * 0.42, m * 0.24, i % 2 ? c : shade(c, 0.2), { ol: 1 }).replace('/>', ` transform="rotate(${(a * 57.3).toFixed(0)} ${(Math.cos(a) * m * 0.5).toFixed(1)} ${(Math.sin(a) * m * 0.5).toFixed(1)})"/>`); }
  return s;
}
function screenIcon(w, d, c) {
  const n = 3, pw = w / n; let s = '', y = -d / 2;
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push([-w / 2 + i * pw, i % 2 ? y + d : y]);
  for (let i = 0; i < n; i++) s += L(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], c, 3, true);
  return s;
}
function loungerIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2;
  let s = R(X, Y, w, d, c, { rx: 4, s: shade(c, -0.3), ol: 1 }) + R(X + 3, Y + 3, w - 6, d * 0.3, shade(c, -0.1), { rx: 3 });
  for (let y = Y + d * 0.38; y < Y + d - 4; y += 8) s += L(X + 3, y, X + w - 3, y, shade(c, -0.15), 0.6);
  return s;
}
function parasolIcon(w, d, c) {
  const r = 135;
  let s = C(0, 0, r, c, { s: shade(c, -0.25), sw: 1, ol: 1 }).replace('/>', ' fill-opacity=".55"/>');
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; s += L(0, 0, Math.cos(a) * r, Math.sin(a) * r, shade(c, -0.25), 0.8); }
  return s + R(-w / 2, -d / 2, w, d, '#555', { rx: 3, ol: 1 });
}
function bikeIcon(w, d, c) {
  const X = -w / 2;
  return R(X + 2, -1.5, w * 0.36, 3, '#222', { rx: 1.5, ol: 1 }) + R(X + w * 0.62, -1.5, w * 0.36, 3, '#222', { rx: 1.5, ol: 1 }) + L(X + w * 0.2, 0, X + w * 0.8, 0, c, 3, true) + L(X + w * 0.82, -d / 2 + 6, X + w * 0.82, d / 2 - 6, '#333', 2.4, true) + R(X + w * 0.3, -5, 18, 10, '#333', { rx: 4, ol: 1 });
}
function carIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2;
  let s = R(X, Y, w, d, c, { rx: w * 0.2, s: shade(c, -0.35), sw: 1.2, ol: 1 });
  s += R(X + w * 0.12, Y + d * 0.22, w * 0.76, d * 0.16, '#2a3640', { rx: 8 });
  s += R(X + w * 0.14, Y + d * 0.68, w * 0.72, d * 0.12, '#2a3640', { rx: 8 });
  s += R(X + w * 0.12, Y + d * 0.4, w * 0.76, d * 0.26, shade(c, 0.1), { rx: 6 });
  for (const [x, y] of [[X - 3, Y + d * 0.15], [X + w - 5, Y + d * 0.15], [X - 3, Y + d * 0.75], [X + w - 5, Y + d * 0.75]]) s += R(x, y, 8, d * 0.12, '#1b1d20', { rx: 3 });
  return s;
}
function radiatorIcon(w, d, c) {
  let s = R(-w / 2, -d / 2, w, d, c, { s: '#8a9096', ol: 1 });
  for (let x = -w / 2 + 5; x < w / 2; x += 5) s += L(x, -d / 2, x, d / 2, '#a9b0b6', 0.6);
  return s;
}
function zoneIcon(w, d) {
  return R(-w / 2, -d / 2, w, d, 'url(#hatchZone)', { s: '#9b5a3c', sw: 1.2, ol: 1 });
}
function sectionalIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2, t = Math.min(100, d * 0.48), line = shade(c, -0.22);
  let s = PATH(`M${X},${Y}h${w}v${d}h${-t}v${-(d - t)}h${-(w - t)}Z`, c, { s: line, ol: 1 });
  s += R(X + 1, Y + 1, w - 2, 24, shade(c, -0.1), { rx: 6 }) + R(X + w - 25, Y + 1, 24, d - 2, shade(c, -0.1), { rx: 6 });
  const n = Math.max(2, Math.round((w - t) / 70));
  for (let i = 0; i < n; i++) s += R(X + 4 + i * (w - t - 6) / n, Y + 27, (w - t - 6) / n - 3, t - 32, shade(c, 0.06), { rx: 5, s: line, sw: 0.5 });
  s += R(X + w - t + 2, Y + 27, t - 29, d - 31, shade(c, 0.06), { rx: 5, s: line, sw: 0.5 });
  return s;
}
function chaiseIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2, sd = Math.min(95, d * 0.6), cw = Math.min(85, w * 0.36), line = shade(c, -0.22);
  return `<g transform="translate(0 ${(-(d - sd) / 2).toFixed(1)})">${sofaIcon(w, sd, c, 3)}</g>` +
    R(X + w - cw, Y + sd - 6, cw, d - sd + 6, shade(c, 0.06), { rx: 6, s: line, ol: 1 });
}
function consoleIcon(w, d, c) {
  const X = -w / 2, Y = -d / 2;
  return R(X, Y, w, d, c, { rx: 1.5, s: shade(c, -0.3), ol: 1 }) + R(X + 3, Y + 3, w - 6, d - 6, 'none', { s: shade(c, 0.18), sw: 0.6 });
}
function coatstandIcon(w, d, c) {
  const m = Math.min(w, d) / 2;
  let s = '';
  for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; s += L(0, 0, Math.cos(a) * m, Math.sin(a) * m, c, 2, true); }
  return s + C(0, 0, 3, c, { ol: 1 });
}

const ICONS = {
  sofa: (w, d, c, x) => sofaIcon(w, d, c, x && x.seats), sectional: sectionalIcon, chaise: chaiseIcon, armchair: armchairIcon,
  table: tableIcon, roundtable: roundTableIcon, chair: chairIcon, stool: stoolIcon, bench: benchIcon, cabinet: cabinetIcon,
  wardrobe: wardrobeIcon, bookcase: bookcaseIcon, media: mediaIcon, tv: tvIcon, desk: deskIcon, cornerdesk: cornerDeskIcon,
  officechair: officeChairIcon, bed: bedIcon, bunk: bunkIcon, cot: cotIcon, nightstand: nightstandIcon, ottoman: ottomanIcon,
  roundottoman: roundOttomanIcon, mirror: mirrorIcon, piano: pianoIcon, fireplace: fireplaceIcon, appliance: applianceIcon,
  trolley: trolleyIcon, bath: bathIcon, rug: rugIcon, roundrug: roundRugIcon, lamp: lampIcon, arclamp: arcLampIcon,
  plant: plantIcon, screen: screenIcon, lounger: loungerIcon, parasol: parasolIcon, bike: bikeIcon, car: carIcon,
  radiator: radiatorIcon, zone: zoneIcon, console: consoleIcon, coatstand: coatstandIcon,
};

function iconMarkup(shape, w, d, color, extra) {
  const f = ICONS[shape] || cabinetIcon;
  return f(w, d, color, extra || {});
}

/* Small preview for library cards: fits the piece into a 64×64 box. */
function iconThumb(def) {
  const big = Math.max(def.w, def.d) * 1.12;
  const pad = def.shape === 'parasol' ? 300 : big;
  return `<svg viewBox="${-pad / 2} ${-pad / 2} ${pad} ${pad}" aria-hidden="true">${iconMarkup(def.shape, def.w, def.d, def.color, def.extra)}</svg>`;
}
