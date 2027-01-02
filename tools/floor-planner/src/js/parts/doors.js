// parts/doors.js — Lane 3: door leaves and architraves; registers into the seam in view3d.js.
/* Door openings ('door', 60–100 cm clear) get a painted leaf standing open at about 85° on the room
 * side, plus architraves on both wall faces; 'wide' openings (over 100 cm) get architraves only;
 * 'narrow' ones nothing. Leaves are visual only: walking collision stays computed from the plan
 * (walk.js), and the leaf stands just outside the opening, against the wall face, so it never sits
 * in the doorway, nor within a walker's radius of a "go to room" glide (with nowhere clear, no leaf).
 * In cutaway there are no leaves and the architraves stop at the cut (1.1 m). The architrave head sits
 * at the opening's head (gapHeight) and the leaf is 10 cm under it (2.0 m at the 2.1 m default, 2.4 m at most).
 * Architraves sit on the rastered wall's real face, which can be further out than the gap's depth.
 * Each mesh carries userData.door = { i: gap index, role: 'leaf' | 'architrave', piece: 'jamb' | 'head' | 'return',
 * face, e } (merging drops it; it is there for the checks, which call build() directly). */
{
  const LEAF_T = 0.04, LEAF_H = 2.0, LEAF_GAP = 0.01, OPEN = 85 * Math.PI / 180;
  const ARCH_W = 0.07, ARCH_T = 0.02, FACE_MAX = 25, LEAF_MAX = 2.4;
  const isFloor = c => c === 1 || c === 2;

  /* An opening's axes in plan cm: centre (cx, cy), u along the opening, n across the wall. */
  const frame = (F, o) => {
    const [gx, gy, gw, gh] = F.gaps[o.i];
    return { cx: gx + gw / 2, cy: gy + gh / 2, u: o.along === 'x' ? [1, 0] : [0, 1], n: o.along === 'x' ? [0, 1] : [1, 0], hw: o.clear / 2, hd: o.depth * 50 };
  };
  const at = (f, a, b) => [f.cx + f.u[0] * a + f.n[0] * b, f.cy + f.u[1] * a + f.n[1] * b];
  /* Where the wall face really is beside end e of the opening, on face s: its distance (cm) from the
   * opening's centre line: from the gap's half-depth, out while the raster is wall (the rastered wall can
   * be thicker than the gap) or back in to the wall (it can be thinner). null past FACE_MAX beyond the
   * gap (a crossing wall, not a face). */
  const faceAt = (fi, f, e, s) => faceAcross(fi, f, e * (f.hw + ARCH_W * 50), s);
  /* The same at any point a (cm) along the opening's axis. */
  const faceAcross = (fi, f, a, s) => {
    const wall = b => cell(fi, ...at(f, a, s * b)) === 4;
    let b = f.hd;
    // a wall thinner than the gap: come back in to its face
    while (b > 0.5 && !wall(b - 0.25)) b -= 0.5;
    while (wall(b + 0.25)) { b += 0.5; if (b - f.hd > FACE_MAX) return null; }
    return b;
  };

  /* The room side: the face (±1 along n) with more open floor in the metre in front of the opening. */
  const roomSide = (fi, f) => {
    const count = s => { let k = 0; for (let b = 5; b <= 100; b += 5) for (let a = -f.hw; a <= f.hw; a += 5) if (isFloor(cell(fi, ...at(f, a, s * (f.hd + b))))) k++; return k; };
    return count(1) >= count(-1) ? 1 : -1;
  };
  /* How far (cm, up to 150) the wall runs on, clear, past end e of the opening on face s. */
  const freeRun = (fi, f, e, s) => {
    const face = faceAt(fi, f, e, s) ?? f.hd;
    let d = 0;
    for (; d < 150; d += 5) { const a = e * (f.hw + d + 5); if (cell(fi, ...at(f, a, 0)) !== 4 || !isFloor(cell(fi, ...at(f, a, s * (face + 10))))) break; }
    return d;
  };
  /* The leaf's corners in plan cm for hinge end e on face s: it swings by OPEN from closed (across the
   * opening towards -e) into the room from the wall face there, its thickness within the opening's width. */
  const leafPlan = (fi, f, e, s) => {
    const L = f.hw * 2, du = -e * Math.cos(OPEN), dn = s * Math.sin(OPEN), pu = -e * Math.sin(OPEN), pn = -s * Math.cos(OPEN), t = LEAF_T * 100;
    // on the wall face where the wall is thicker than the gap; never inside the gap's clear rectangle
    const h0 = [e * f.hw, s * (Math.max(faceAt(fi, f, e, s) ?? f.hd, f.hd) + 0.5)];
    return { h0, du, dn, pu, pn, L, t, pts: [[0, 0], [L, 0], [L, t], [0, t]].map(([a, b]) => [h0[0] + du * a + pu * b, h0[1] + dn * a + pn * b]) };
  };
  /* The leaf hits a wall or joinery somewhere along either of its faces. */
  const blocked = (fi, f, lp) => {
    for (let a = 2; a <= lp.L; a += 2) for (const b of [0, lp.t]) if (cell(fi, ...at(f, lp.h0[0] + lp.du * a + lp.pu * b, lp.h0[1] + lp.dn * a + lp.pn * b)) >= 3) return true;
    return false;
  };
  /* Floor fi's "go to room" glides (walkToRoom's routes between every two indoor rooms), plan cm;
   * worked out at build time and kept until the floor's solid pieces change. */
  const GLIDES = new Map();
  const glides = fi => {
    const key = floorItems(fi).filter(solid).map(it => [it.x, it.y, it.w, it.d, it.rot]).join(';'), c = GLIDES.get(fi);
    if (c && c.key === key) return c.routes;
    const wk = walkable(fi), routes = [], vps = roomList(fi).filter(r => !r.outdoor).map(r => [roomViewpoint(fi, r.i), r.poly]).filter(v => v[0]);
    for (const [a] of vps) for (const [b, poly] of vps) { const r = a !== b && walkRoute(wk, a, openStart(wk, b, poly) || b); if (r) routes.push(r); }
    GLIDES.set(fi, { key, routes });
    return routes;
  };
  /* A glide passes within the walker's radius of the leaf (2 cm samples, so 1 cm more). */
  const inWay = (fi, f, lp) => glides(fi).some(r => r.some((p, k) => {
    const q = r[k + 1], n = q ? Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 2)) : 0;
    for (let j = 0; j <= n && q; j++) {
      const x = p.x + (q.x - p.x) * j / n - f.cx, y = p.y + (q.y - p.y) * j / n - f.cy;
      const a = x * f.u[0] + y * f.u[1] - lp.h0[0], b = x * f.n[0] + y * f.n[1] - lp.h0[1], l = a * lp.du + b * lp.dn, t = a * lp.pu + b * lp.pn;
      if (Math.hypot(Math.max(0, -l, l - lp.L), Math.max(0, -t, t - lp.t)) < WALK.radius + 1) return true;
    }
    return false;
  }));
  /* Hinge end and room side for a door: the room side has more open floor, the hinge is at the end with
   * the longer free wall run past it (the leaf would fold back against that wall), and a leaf that
   * would run into a wall or stand in a glide's way tries the other end, then the other face. null
   * when every way does (or the plan gap is drawn beside its wall): that door gets no leaf. */
  const hang = (fi, f) => {
    const s0 = roomSide(fi, f);
    for (const s of [s0, -s0]) {
      const ends = [1, -1].sort((p, q) => freeRun(fi, f, q, s) - freeRun(fi, f, p, s));
      for (const e of ends) { const lp = leafPlan(fi, f, e, s); if (!blocked(fi, f, lp) && !inWay(fi, f, lp)) return { e, s }; }
    }
    return null;
  };

  /* A box mesh in world metres: centre (plan cm a, b on the opening's axes), y range, size along u and
   * n (m), turned by yaw (radians, about Y). */
  const box = (ctx, f, a, b, y0, y1, su, sn, material, data, yaw = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(su, y1 - y0, sn), material);
    const [x, z] = ctx.toWorldXZ(ctx.fi, ...at(f, a, b));
    m.position.set(x, (y0 + y1) / 2, z);
    // the box's local X runs along u
    m.rotation.y = (f.u[0] ? 0 : -Math.PI / 2) + yaw;
    m.castShadow = m.receiveShadow = true; m.userData.door = data;
    return m;
  };

  const architraves = (ctx, f, o) => {
    // the opening's head (gapHeight: 2.1 m unless measured); floorGroup puts a lintel over it when there is room
    const HEAD = gapHeight(ctx.fi, o.i).head, out = [], lintel = ctx.F.ceil / 100 > HEAD + 0.05;
    // jambs run up past the head to its top; cut at the cutaway height, or at the ceiling without a lintel
    const top = Math.min(lintel ? HEAD + ARCH_W : ctx.wallH, ctx.wallH);
    for (const face of [1, -1]) {
      // jambs where there is a wall beside the opening, each on the real wall face there
      const jambs = [];
      for (const e of [1, -1]) {
        const w = cell(ctx.fi, ...at(f, e * (f.hw + ARCH_W * 50), 0)) === 4 ? faceAt(ctx.fi, f, e, face) : null;
        if (w === null) continue;
        jambs.push({ e, w });
        out.push(box(ctx, f, e * (f.hw + ARCH_W * 50), face * (w + ARCH_T * 50), 0, top, ARCH_W, ARCH_T, ctx.wallMats[1], { i: o.i, role: 'architrave', piece: 'jamb', face, e }));
      }
      // the head spans the jambs drawn (or the opening's edge where one is missing)
      if (!jambs.length || !lintel || ctx.cutaway || HEAD + ARCH_W > ctx.wallH) continue;
      const end = e => jambs.some(j => j.e === e) ? e * (f.hw + ARCH_W * 100) : e * f.hw;
      out.push(...head(ctx, f, o, face, end(-1), end(1), HEAD));
    }
    return out;
  };

  /* The head over u = a0…a1 (cm) on face `face`, split where the wall face under it steps, so every
   * piece sits on the face beneath it: beside the opening the raster's wall face; over the opening
   * (split exactly at ±hw) the lintel's face, which is the gap's half-depth unless the rastered wall is
   * thicker. Nothing over a crossing wall (no face within FACE_MAX). Pieces under 3 cm join their
   * neighbour, and a step of more than 2 cm between two pieces gets a return across it. */
  const head = (ctx, f, o, face, a0, a1, HEAD) => {
    const faceUnder = mid => {
      const w = cell(ctx.fi, ...at(f, mid, 0)) === 4 ? faceAcross(ctx.fi, f, mid, face) : f.hd;
      return Math.abs(mid) <= f.hw ? Math.max(f.hd, w ?? f.hd) : w;
    };
    // 1 cm samples within each stretch (beside, over, beside), joined while the face stays within 0.5 cm
    let runs = [];
    const cuts = [a0, ...[-f.hw, f.hw].filter(c => c > a0 && c < a1), a1];
    for (let k = 1; k < cuts.length; k++) for (let a = cuts[k - 1]; a < cuts[k] - 1e-6; a += 1) {
      const b = Math.min(a + 1, cuts[k]), w = faceUnder((a + b) / 2), last = runs[runs.length - 1];
      if (w !== null && last && last.w !== null && Math.abs(last.w - w) <= 0.5 && Math.abs(last.b - a) < 1e-6) last.b = b;
      else runs.push({ a, b, w });
    }
    // slivers join the touching neighbour nearer their face (the narrowest first, until none is left)
    for (;;) {
      const touching = (p, q) => q && q.w !== null && (Math.abs(q.b - p.a) < 1e-6 || Math.abs(q.a - p.b) < 1e-6);
      const k = runs.reduce((best, r, j) => r.w !== null && r.b - r.a < 3 && [runs[j - 1], runs[j + 1]].some(q => touching(r, q)) && (best < 0 || r.b - r.a < runs[best].b - runs[best].a) ? j : best, -1);
      if (k < 0) break;
      const r = runs[k], q = [runs[k - 1], runs[k + 1]].filter(q => touching(r, q)).sort((p, q) => Math.abs(p.w - r.w) - Math.abs(q.w - r.w))[0];
      q.a = Math.min(q.a, r.a); q.b = Math.max(q.b, r.b); runs.splice(k, 1);
    }
    runs = runs.filter(r => r.w !== null);
    const data = piece => ({ i: o.i, role: 'architrave', piece, face });
    const out = runs.map(r => box(ctx, f, (r.a + r.b) / 2, face * (r.w + ARCH_T * 50), HEAD, HEAD + ARCH_W, (r.b - r.a) / 100, ARCH_T, ctx.wallMats[1], data('head')));
    // returns: across the wall's side between two touching pieces, on the shallower piece's side
    for (let k = 1; k < runs.length; k++) {
      const p = runs[k - 1], q = runs[k];
      if (Math.abs(p.b - q.a) > 1e-6 || Math.abs(p.w - q.w) <= 2) continue;
      const lo = Math.min(p.w, q.w), hi = Math.max(p.w, q.w) + ARCH_T * 100, t = ARCH_T * 100;
      const a = p.w < q.w ? p.b - t / 2 : q.a + t / 2;
      out.push(box(ctx, f, a, face * (lo + hi) / 2, HEAD, HEAD + ARCH_W, ARCH_T, (hi - lo) / 100, ctx.wallMats[1], data('return')));
    }
    return out;
  };

  const leaf = (ctx, f, o) => {
    const h = hang(ctx.fi, f);
    if (!h) return [];
    const { e, s } = h, lp = leafPlan(ctx.fi, f, e, s);
    // centre of the leaf's footprint, and the turn of its long side away from u: rotation.y turns local
    // X towards -Z, so the turn is negated when u is world X (n is +Z) and kept when u is world Z (n is +X)
    const ca = lp.h0[0] + lp.du * lp.L / 2 + lp.pu * lp.t / 2, cb = lp.h0[1] + lp.dn * lp.L / 2 + lp.pn * lp.t / 2;
    const ang = Math.atan2(lp.dn, lp.du), yaw = f.u[0] ? -ang : ang;
    // 10 cm under the opening's head, up to 2.4 m; never under today's 2.0 m where the head is 2.1 m or more
    const top = gapHeight(ctx.fi, o.i).head, fit = Math.min(top - 0.1, LEAF_MAX);
    const height = Math.min(top >= 2.1 ? Math.max(LEAF_H, fit) : fit, ctx.wallH - LEAF_GAP - 0.02);
    const material = ctx.mat('#e2dcd1', { roughness: 0.55, name: 'Door leaf' });
    return [box(ctx, f, ca, cb, LEAF_GAP, LEAF_GAP + height, o.width, LEAF_T, material, { i: o.i, role: 'leaf', e, s }, yaw)];
  };

  BUILDING_PARTS.push({
    name: 'doors',
    build(ctx) {
      const out = [];
      for (const o of openings(ctx.fi)) {
        if (o.kind !== 'door' && o.kind !== 'wide') continue;
        const f = frame(ctx.F, o);
        out.push(...architraves(ctx, f, o));
        if (o.kind === 'door' && !ctx.cutaway) out.push(...leaf(ctx, f, o));
      }
      return out;
    },
  });
}
