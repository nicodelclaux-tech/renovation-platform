// parts/windows.js — Lane 2: window frames, glazing bars and glass; registers into the seam in view3d.js.
/* Each window opening (openings(fi), kind 'window') gets, between the 0.85 m sill wall and the 2.1 m
 * lintel: a painted frame (5 cm) around the opening, glazing bars (2.5 cm, a meeting rail and one or
 * more uprights), the glass set back toward the outside of the wall, and a window board that reaches
 * 4 cm into the room at the sill. Frames and bars share one frame material; the board uses the trim
 * (wallMats[1]) and the glass the pane material floorGroup used before. In the cutaway there is no
 * glass and everything stops at the 1.1 m cut.
 * windowInfo(fi) → [{ x, z, y0, y1, width, normal: [nx, nz] }]: each glass rectangle in world metres
 * (centre, bottom, top, width) and its unit normal pointing into the room. Pure; cached per floor. */
const WIN_SILL = 0.85, WIN_HEAD = 2.1, WIN_FRAME = 0.05, WIN_BAR = 0.025, WIN_BOARD = 0.04;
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
/* The window head: the 2.1 m lintel, or the ceiling where that is lower. */
const win_head = F => Math.min(WIN_HEAD, F.ceil / 100);

function windowInfo(fi) {
  if (WIN_INFO.has(fi)) return WIN_INFO.get(fi);
  const head = win_head(PLAN[fi]);
  const out = openings(fi).filter(o => o.kind === 'window').map(o => {
    const s = win_side(fi, o), normal = o.along === 'z' ? [s, 0] : [0, s], back = win_setback(o);
    return { x: o.x - normal[0] * back, z: o.z - normal[1] * back, y0: WIN_SILL + WIN_FRAME, y1: head - WIN_FRAME, width: o.width - 2 * WIN_FRAME, normal };
  });
  WIN_INFO.set(fi, out);
  return out;
}

BUILDING_PARTS.push({ name: 'windows', build(ctx) {
  const { fi, F, cutaway, wallMats, mat } = ctx;
  const frameMat = mat('#f8f6f1', { roughness: 0.6, name: 'win-frame' });
  const glassMat = mat('#a9cbe0', { transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0.1 });
  const top = cutaway ? 1.1 : win_head(F);
  const out = [];
  const info = windowInfo(fi);   // in the order of the floor's window openings
  openings(fi).filter(o => o.kind === 'window').forEach((o, k) => {
    const [nx, nz] = info[k].normal, back = win_setback(o);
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
    const hw = o.width / 2, head = win_head(F), f = WIN_FRAME;
    // the frame: from 1.5 cm outside the glass (never past the outer wall face) to 3.5 cm inside it
    const fOut = Math.max(-back - 0.015, -o.depth / 2), fIn = -back + 0.035;
    box('frame', frameMat, -hw, -hw + f, WIN_SILL, head, fOut, fIn);
    box('frame', frameMat, hw - f, hw, WIN_SILL, head, fOut, fIn);
    box('frame', frameMat, -hw + f, hw - f, WIN_SILL, WIN_SILL + f, fOut, fIn);
    box('frame', frameMat, -hw + f, hw - f, head - f, head, fOut, fIn);
    // glazing bars on the glass: a meeting rail halfway up and evenly spaced uprights
    const gw = o.width - 2 * f, g0 = WIN_SILL + f, g1 = head - f, b = WIN_BAR / 2, bo = Math.max(-back - 0.012, -o.depth / 2), bi = -back + 0.018;
    const midY = (g0 + g1) / 2;
    box('bar', frameMat, -hw + f, hw - f, midY - b, midY + b, bo, bi);
    const panes = Math.max(2, Math.round(gw / 0.4));
    for (let p = 1; p < panes; p++) { const u = -hw + f + gw * p / panes; box('bar', frameMat, u - b, u + b, g0, g1, bo, bi); }
    // the glass, 1 cm thick at the setback (none in the cutaway), its outer face kept 3 mm behind the
    // bars' (on thin walls both would sit on the outer wall face and flicker)
    if (!cutaway) box('glass', glassMat, -hw + f, hw - f, g0, g1, Math.max(-back - 0.005, bo + 0.003), -back + 0.005, false);
    // the window board: from the frame's inner face to 4 cm past the room face, 4 cm wider each side
    box('board', wallMats[1], -hw - 0.04, hw + 0.04, WIN_SILL - 0.02, WIN_SILL + 0.01, fIn, o.depth / 2 + WIN_BOARD);
  });
  return out;
} });
V3.windowInfo = windowInfo;   // handle for automated checks (the daylight lane calls windowInfo directly)
