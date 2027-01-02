// parts/windows.js — Lane 2: window frames, glazing bars and glass; registers into the seam in view3d.js.
/* Each window opening (openings(fi), kind 'window') gets, between its sill wall and its lintel
 * (gapHeight(fi, i): 0.85 m and 2.1 m unless the floor has measured heights): a painted frame (5 cm)
 * around the opening, glazing bars (2.5 cm, a meeting rail and one or more uprights), the glass set
 * back toward the outside of the wall, and a window board that reaches 4 cm into the room at the
 * sill. Frames and bars share one frame material; the board uses the trim
 * (wallMats[1]) and the glass the pane material floorGroup used before. In the cutaway there is no
 * glass and everything stops at the 1.1 m cut.
 * windowInfo(fi) → [{ x, z, y0, y1, width, normal: [nx, nz] }]: each glass rectangle in world metres
 * (centre, bottom, top, width) and its unit normal pointing into the room. Pure; cached per floor. */
const WIN_FRAME = 0.05, WIN_BAR = 0.025, WIN_BOARD = 0.04;
const WIN_INFO = new Map();

/* The in-room side of window opening o on floor fi: +1 or −1 along the axis across the wall. Probes
 * both sides across the glass width and a few depths for indoor (and outdoor) areas; a tie faces the
 * middle of the floor's content. */
function win_side(fi, o) {
  const F = PLAN[fi], [ox, oy] = F.origin, cx = o.x * 100 - ox, cy = o.z * 100 - oy, acrossX = o.along === 'z';
  const score = s => {
    let n = 0;
    for (const d of [10, 30, 60]) for (let t = -0.4; t <= 0.4001; t += 0.2) {
      const a = o.depth * 50 + d, b = t * o.clear;
      const [x, y] = acrossX ? [cx + s * a, cy + b] : [cx + b, cy + s * a];
      const ar = F.areas.find(ar => pointInPoly(x, y, ar.p));
      if (ar) n += ar.k === 'outdoor' ? -1 : 1;
    }
    return n;
  };
  const d = score(1) - score(-1);
  if (d) return d > 0 ? 1 : -1;
  const e = contentBox(F), mid = acrossX ? e[0] + e[2] / 2 - cx : e[1] + e[3] / 2 - cy;
  return mid >= 0 ? 1 : -1;
}
/* The glass setback from the wall mid-line toward the outside: 1 cm short of the outer face, 3.5–6 cm. */
const win_setback = o => Math.min(0.06, Math.max(0.035, o.depth / 2 - 0.01));

function windowInfo(fi) {
  if (WIN_INFO.has(fi)) return WIN_INFO.get(fi);
  const out = openings(fi).filter(o => o.kind === 'window').map(o => {
    const s = win_side(fi, o), normal = o.along === 'z' ? [s, 0] : [0, s], back = win_setback(o), { sill, head } = gapHeight(fi, o.i);
    return { x: o.x - normal[0] * back, z: o.z - normal[1] * back, y0: sill + WIN_FRAME, y1: head - WIN_FRAME, width: o.width - 2 * WIN_FRAME, normal };
  });
  WIN_INFO.set(fi, out);
  return out;
}

/* Floor fi's glazed spans (glazedSpans(fi), view3d.js) as glass rectangles, in the shape of windowInfo
 * plus face: [x, z], the wall's inner face at the span's centre (the daylight lane starts its patch
 * there). Pure; cached per floor. */
const WIN_SPAN_INFO = new Map();
function glazedInfo(fi) {
  if (WIN_SPAN_INFO.has(fi)) return WIN_SPAN_INFO.get(fi);
  const out = glazedSpans(fi).map(o => {
    const s = win_side(fi, o), normal = [0, s], back = win_setback(o);
    return { x: o.x, z: o.z - s * back, y0: o.sill + WIN_FRAME, y1: o.head - WIN_FRAME, width: o.width - 2 * WIN_FRAME, normal, face: [o.x, o.z + s * o.depth / 2] };
  });
  WIN_SPAN_INFO.set(fi, out);
  return out;
}

/* Floor fi's bay windows (bayWalls) as glass rectangles, as glazedInfo. */
const bayInfo = fi => bayWalls(fi).wins.map(b => {
  const c = Math.cos(b.phi), s = Math.sin(b.phi), at = v => [b.x + v * s, b.z + v * c], [x, z] = at(-b.s * win_setback(b));
  return { x, z, y0: b.sill + WIN_FRAME, y1: b.head - WIN_FRAME, width: b.width - 2 * WIN_FRAME, normal: [b.s * s, b.s * c], face: at(b.s * b.depth / 2) };
});

/* The frame, bars, glass and (for a window) the board of opening o, into out: normal into the room,
 * glass `back` toward the outside, from sill to head (m), clipped to top. Uprights are [u, width] (m
 * along the opening from its centre); a window has evenly spaced glazing bars, a span its mullions. */
function win_glaze(out, o, normal, back, sill, head, top, cutaway, mats, uprights, board) {
  const [nx, nz] = normal, { frameMat, glassMat, trim } = mats;
  /* A box spanning u0..u1 along the opening, y0..y1 up (clipped to the top) and n0..n1 along the
   * normal from the wall mid-line; skipped when it lies wholly above the top. */
  const box = (role, m, u0, u1, y0, y1, n0, n1, shadow = true) => {
    y1 = Math.min(y1, top); if (y1 - y0 < 1e-4) return;
    const su = u1 - u0, sn = n1 - n0, uc = (u0 + u1) / 2, nc = (n0 + n1) / 2;
    const mesh = new THREE.Mesh(o.along === 'x' ? new THREE.BoxGeometry(su, y1 - y0, sn) : new THREE.BoxGeometry(sn, y1 - y0, su), m);
    mesh.position.set(o.x + (o.along === 'x' ? uc : nc * nx), (y0 + y1) / 2, o.z + (o.along === 'x' ? nc * nz : uc));
    mesh.castShadow = mesh.receiveShadow = shadow;
    mesh.userData.win = role; mesh.userData.op = o.i;
    out.push(mesh);
  };
  const hw = o.width / 2, f = WIN_FRAME;
  // the frame: from 1.5 cm outside the glass (never past the outer wall face) to 3.5 cm inside it
  const fOut = Math.max(-back - 0.015, -o.depth / 2), fIn = -back + 0.035;
  box('frame', frameMat, -hw, -hw + f, sill, head, fOut, fIn);
  box('frame', frameMat, hw - f, hw, sill, head, fOut, fIn);
  box('frame', frameMat, -hw + f, hw - f, sill, sill + f, fOut, fIn);
  box('frame', frameMat, -hw + f, hw - f, head - f, head, fOut, fIn);
  // glazing bars on the glass: a meeting rail halfway up and the uprights
  const g0 = sill + f, g1 = head - f, b = WIN_BAR / 2, bo = Math.max(-back - 0.012, -o.depth / 2), bi = -back + 0.018;
  const midY = (g0 + g1) / 2;
  box('bar', frameMat, -hw + f, hw - f, midY - b, midY + b, bo, bi);
  for (const [u, w] of uprights) box('bar', frameMat, u - w / 2, u + w / 2, g0, g1, bo, bi);
  // the glass, 1 cm thick at the setback (none in the cutaway), its outer face kept 3 mm behind the
  // bars' (on thin walls both would sit on the outer wall face and flicker)
  if (!cutaway) box('glass', glassMat, -hw + f, hw - f, g0, g1, Math.max(-back - 0.005, bo + 0.003), -back + 0.005, false);
  // the window board: from the frame's inner face to 4 cm past the room face, 4 cm wider each side
  if (board) box('board', trim, -hw - 0.04, hw + 0.04, sill - 0.02, sill + 0.01, fIn, o.depth / 2 + WIN_BOARD);
}

BUILDING_PARTS.push({ name: 'windows', build(ctx) {
  const { fi, cutaway, wallMats, mat } = ctx;
  const mats = { frameMat: mat('#f8f6f1', { roughness: 0.6, name: 'win-frame' }), glassMat: mat('#a9cbe0', { transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0.1 }), trim: wallMats[1] };
  const out = [];
  const info = windowInfo(fi);   // in the order of the floor's window openings
  // (evenly spaced uprights, about 40 cm apart)
  const glaze = (o, normal, sill, head) => {
    const gw = o.width - 2 * WIN_FRAME, panes = Math.max(2, Math.round(gw / 0.4)), ups = [];
    for (let p = 1; p < panes; p++) ups.push([-o.width / 2 + WIN_FRAME + gw * p / panes, WIN_BAR]);
    win_glaze(out, o, normal, win_setback(o), sill, head, cutaway ? Math.min(1.1, head) : head, cutaway, mats, ups, true);
  };
  openings(fi).filter(o => o.kind === 'window').forEach((o, k) => {
    if (gapReplaced(fi, o.i)) return;   // a glazed span draws it
    const { sill, head } = gapHeight(fi, o.i);
    glaze(o, info[k].normal, sill, head);
  });
  // a bay window: built along x at the origin, then turned and moved onto its wall
  for (const b of bayWalls(fi).wins) {
    const n = out.length;
    glaze(Object.assign({}, b, { x: 0, z: 0, along: 'x' }), [0, b.s], b.sill, b.head);
    for (const m of out.slice(n)) { m.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), b.phi); m.position.x += b.x; m.position.z += b.z; m.rotation.y = b.phi; }
  }
  // glazed spans: mullions as wide as the frame, no board (the threshold is floorGroup's)
  glazedInfo(fi).forEach((w, k) => {
    const o = glazedSpans(fi)[k], top = cutaway ? Math.min(1.1, o.head) : o.head;
    win_glaze(out, o, w.normal, win_setback(o), o.sill, o.head, top, cutaway, mats, o.mullions.map(u => [u, WIN_FRAME]), false);
  });
  return out;
} });
V3.windowInfo = windowInfo; V3.glazedInfo = glazedInfo; V3.bayInfo = bayInfo;   // handles for automated checks (the daylight lane calls them directly)
