// parts/doors.js — Lane 3: door leaves and architraves; registers into the seam in view3d.js.
/* Door openings ('door', 60–100 cm clear) get a painted leaf standing open at about 85° on the room
 * side, plus architraves on both wall faces; 'wide' openings (over 100 cm) get architraves only;
 * 'narrow' ones nothing. Leaves are visual only: walking collision stays computed from the plan
 * (walk.js), and the leaf stands just outside the opening, against the wall face, so it never sits
 * in the doorway. In cutaway there are no leaves and the architraves stop at the cut (1.1 m).
 * Each mesh carries userData.door = { i: gap index, role: 'leaf' | 'architrave', face } (merging
 * drops it; it is there for the checks, which call build() directly). */
{
  const LEAF_T = 0.04, LEAF_H = 2.0, LEAF_GAP = 0.01, OPEN = 85 * Math.PI / 180;
  const ARCH_W = 0.07, ARCH_T = 0.02, HEAD = 2.1;
  const isFloor = c => c === 1 || c === 2;

  /* An opening's axes in plan cm: centre (cx, cy), u along the opening, n across the wall. */
  const frame = (F, o) => {
    const [gx, gy, gw, gh] = F.gaps[o.i];
    return { cx: gx + gw / 2, cy: gy + gh / 2, u: o.along === 'x' ? [1, 0] : [0, 1], n: o.along === 'x' ? [0, 1] : [1, 0], hw: o.clear / 2, hd: o.depth * 50 };
  };
  const at = (f, a, b) => [f.cx + f.u[0] * a + f.n[0] * b, f.cy + f.u[1] * a + f.n[1] * b];

  /* The room side: the face (±1 along n) with more open floor in the metre in front of the opening. */
  const roomSide = (fi, f) => {
    const count = s => { let k = 0; for (let b = 5; b <= 100; b += 5) for (let a = -f.hw; a <= f.hw; a += 5) if (isFloor(cell(fi, ...at(f, a, s * (f.hd + b))))) k++; return k; };
    return count(1) >= count(-1) ? 1 : -1;
  };
  /* How far (cm, up to 150) the wall runs on, clear, past end e of the opening on face s. */
  const freeRun = (fi, f, e, s) => {
    let d = 0;
    for (; d < 150; d += 5) { const a = e * (f.hw + d + 5); if (cell(fi, ...at(f, a, 0)) !== 4 || !isFloor(cell(fi, ...at(f, a, s * (f.hd + 10))))) break; }
    return d;
  };
  /* The leaf's corners in plan cm for hinge end e on face s: it swings by OPEN from closed (across the
   * opening towards -e) into the room, its thickness on the side away from the opening. */
  const leafPlan = (f, e, s) => {
    const L = f.hw * 2, du = -e * Math.cos(OPEN), dn = s * Math.sin(OPEN), pu = e * Math.sin(OPEN), pn = s * Math.cos(OPEN), t = LEAF_T * 100;
    const h0 = [e * f.hw, s * (f.hd + 0.5)];
    return { h0, du, dn, pu, pn, L, t, pts: [[0, 0], [L, 0], [L, t], [0, t]].map(([a, b]) => [h0[0] + du * a + pu * b, h0[1] + dn * a + pn * b]) };
  };
  /* The leaf hits a wall or joinery somewhere along either of its faces. */
  const blocked = (fi, f, lp) => {
    for (let a = 2; a <= lp.L; a += 2) for (const b of [0, lp.t]) if (cell(fi, ...at(f, lp.h0[0] + lp.du * a + lp.pu * b, lp.h0[1] + lp.dn * a + lp.pn * b)) >= 3) return true;
    return false;
  };
  /* Hinge end and room side for a door: the room side has more open floor, the hinge is at the end with
   * the longer free wall run past it (the leaf would fold back against that wall), and a leaf that
   * would run into a wall tries the other end, then the other face. null when every way runs into one
   * (a plan gap drawn beside its wall rather than in it): that door gets no leaf. */
  const hang = (fi, f) => {
    const s0 = roomSide(fi, f);
    for (const s of [s0, -s0]) {
      const ends = [1, -1].sort((p, q) => freeRun(fi, f, q, s) - freeRun(fi, f, p, s));
      for (const e of ends) if (!blocked(fi, f, leafPlan(f, e, s))) return { e, s };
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
    const out = [], lintel = ctx.F.ceil / 100 > 2.15;
    // jambs run up past the head to its top; cut at the cutaway height, or at the ceiling without a lintel
    const top = Math.min(lintel ? HEAD + ARCH_W : ctx.wallH, ctx.wallH);
    for (const face of [1, -1]) {
      const b = face * (f.hd + ARCH_T * 50);
      for (const e of [1, -1]) {
        const a = e * (f.hw + ARCH_W * 50);
        if (cell(ctx.fi, ...at(f, a, 0)) === 4) out.push(box(ctx, f, a, b, 0, top, ARCH_W, ARCH_T, ctx.wallMats[1], { i: o.i, role: 'architrave', face }));
      }
      if (lintel && !ctx.cutaway && HEAD + ARCH_W <= ctx.wallH) out.push(box(ctx, f, 0, b, HEAD, HEAD + ARCH_W, o.width + 2 * ARCH_W, ARCH_T, ctx.wallMats[1], { i: o.i, role: 'architrave', face }));
    }
    return out;
  };

  const leaf = (ctx, f, o) => {
    const h = hang(ctx.fi, f);
    if (!h) return [];
    const { e, s } = h, lp = leafPlan(f, e, s);
    // centre of the leaf's footprint, and the turn of its long side away from u: rotation.y turns local
    // X towards -Z, so the turn is negated when u is world X (n is +Z) and kept when u is world Z (n is +X)
    const ca = lp.h0[0] + lp.du * lp.L / 2 + lp.pu * lp.t / 2, cb = lp.h0[1] + lp.dn * lp.L / 2 + lp.pn * lp.t / 2;
    const ang = Math.atan2(lp.dn, lp.du), yaw = f.u[0] ? -ang : ang;
    const height = Math.min(LEAF_H, ctx.wallH - LEAF_GAP - 0.02);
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
