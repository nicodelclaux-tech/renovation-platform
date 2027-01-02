// parts/furniture.js — Lane 5: softer furniture (FURNITURE_OVERRIDES); registers into the seam in view3d.js.
/* Sofas (and the armchair, sectional and chaise built from them), beds, tables, chairs and benches are
 * made of rounded boxes with separate cushions and thin tapered legs instead of sharp boxes. Each
 * piece fills the same w × d × h as before, takes its colours through fmat (the neutral ramp, so
 * tone3d/neutral3d still apply), and stays under about 3k triangles. Meshes are named furn_* (kept in
 * the GLB); legs are 'furn_leg'. Geometry is per piece and freed with the furniture group. */
{
  /* A box w × h × d with its edges rounded to radius r: a BoxGeometry with 2k+1 segments per side,
   * whose outer k segments are pushed onto the fillet (spread evenly in angle) and given the fillet's
   * exact normal, so shading is smooth across faces. k = 2 is 300 triangles, k = 1 is 108. */
  const furn_roundBox = (w, h, d, r, k = 2) => {
    w = Math.max(w, 0.005); h = Math.max(h, 0.005); d = Math.max(d, 0.005);
    r = Math.min(r, w / 2, h / 2, d / 2) * 0.999;
    if (r < 0.002) return new THREE.BoxGeometry(w, h, d);
    const n = 2 * k + 1, g = new THREE.BoxGeometry(w, h, d, n, n, n), hs = [w / 2, h / 2, d / 2];
    const P = g.attributes.position, N = g.attributes.normal, v = [0, 0, 0];
    // grid index i (0..n) along a half-size hh → coordinate: 0..k on the low fillet, n-k..n on the high one
    const edge = j => r * (1 - Math.tan(Math.PI / 4 * (1 - j / k)));
    const remap = (u, hh) => { const i = Math.round((u + hh) / (2 * hh) * n); return i <= k ? -hh + edge(i) : hh - edge(n - i); };
    for (let q = 0; q < P.count; q++) {
      v[0] = remap(P.getX(q), hs[0]); v[1] = remap(P.getY(q), hs[1]); v[2] = remap(P.getZ(q), hs[2]);
      const c = v.map((x, a) => Math.max(-(hs[a] - r), Math.min(hs[a] - r, x))), dv = v.map((x, a) => x - c[a]);
      const len = Math.hypot(dv[0], dv[1], dv[2]) || 1;
      P.setXYZ(q, c[0] + dv[0] / len * r, c[1] + dv[1] / len * r, c[2] + dv[2] / len * r);
      N.setXYZ(q, dv[0] / len, dv[1] / len, dv[2] / len);
    }
    return g;
  };
  /* Add a rounded box centred at (x, y, z). */
  const furn_box = (g, name, w, h, d, r, c, x, y, z, k = 2, mo) => {
    const m = new THREE.Mesh(furn_roundBox(w, h, d, r, k), fmat(c, mo));
    m.name = name; m.position.set(x, y, z); m.receiveShadow = true; g.add(m); return m;
  };
  /* A tapered round leg of height h standing on the floor at (x, z), or from y0 upwards. */
  const furn_leg = (g, x, z, h, rt, rb, c, y0 = 0, name = 'furn_leg') => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 10), fmat(c));
    m.name = name; m.position.set(x, y0 + h / 2, z); m.receiveShadow = true; g.add(m); return m;
  };
  const furn_legs = (g, w, d, h, c, inset, rt, rb) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) furn_leg(g, sx * (w / 2 - inset), sz * (d / 2 - inset), h, rt, rb, c);
  };
  const FOOT = '#2a2420', LEG = 0.06;

  /* A sofa of w × d × h: rounded back and arms, a plinth, seat and back cushions on short legs.
   * o.seats, o.armL / o.armR (default true), o.k (cushion smoothness; by default 2 up to 3 seats). */
  const furn_sofa = (g, w, d, h, c, o = {}) => {
    const armL = o.armL !== false, armR = o.armR !== false, arms = (armL ? 1 : 0) + (armR ? 1 : 0);
    const aw = Math.min(w * 0.1, 0.2, d * 0.24), bd = Math.min(0.24, d * 0.28), armH = Math.min(0.64, h - 0.04);
    const inner = w - arms * aw, n = o.seats || Math.max(1, Math.round(inner / 0.65)), cw = inner / n, x0 = -w / 2 + (armL ? aw : 0);
    const k = o.k || (n <= 3 ? 2 : 1), fr = o.frameK || 2;
    furn_legs(g, w, d, LEG, FOOT, 0.07, 0.018, 0.012);
    // the plinth tucks 2 cm under each arm but never past an open end
    const bl = x0 - (armL ? 0.02 : 0), br = x0 + inner + (armR ? 0.02 : 0);
    furn_box(g, 'furn_sofa_base', br - bl, 0.22, d - 0.02, 0.03, dk(c), (bl + br) / 2, LEG + 0.11, 0, 1);
    furn_box(g, 'furn_sofa_back', w, h - LEG, bd, Math.min(0.07, bd * 0.4), shade(c, -0.08), 0, LEG + (h - LEG) / 2, -d / 2 + bd / 2, fr);
    for (const [s, on] of [[-1, armL], [1, armR]]) if (on) furn_box(g, 'furn_sofa_arm', aw, armH - LEG, d, Math.min(0.07, aw * 0.45), shade(c, -0.04), s * (w / 2 - aw / 2), LEG + (armH - LEG) / 2, 0, fr);
    const seatD = d - bd - 0.01, backH = Math.max(0.18, h - 0.05 - 0.44);
    for (let i = 0; i < n; i++) {
      const cx = x0 + cw * (i + 0.5);
      furn_box(g, 'furn_sofa_seat', cw - 0.01, 0.16, seatD, 0.06, lt(c), cx, 0.36, -d / 2 + bd + seatD / 2, k);
      furn_box(g, 'furn_sofa_cushion', cw - 0.02, backH, 0.17, 0.07, c, cx, 0.44 + backH / 2, -d / 2 + bd + 0.085, k);
    }
  };

  Object.assign(FURNITURE_OVERRIDES, {
    sofa(g, w, d, h, c, x) { furn_sofa(g, w, d, h, c, { seats: x && x.seats }); },
    armchair(g, w, d, h, c) { furn_sofa(g, w, d, h, c, { seats: 1 }); },
    /* An L: a run along the back with its left arm (its last seat is the corner seat), and a return
     * down the right side with its far arm; cushions at the lower smoothness to stay under 3k triangles. */
    sectional(g, w, d, h, c) {
      const t = Math.min(1.0, d * 0.48);
      const a = new THREE.Group(); furn_sofa(a, w, t, h, c, { armR: false, k: 1 }); a.position.z = -d / 2 + t / 2; g.add(a);
      const b = new THREE.Group(); furn_sofa(b, d - t, t, h, c, { armL: false, k: 1, frameK: 1 });
      b.rotation.y = -Math.PI / 2; b.position.set(w / 2 - t / 2, 0, t / 2); g.add(b);
    },
    /* A three-seat sofa along the back with a long seat out to the front on the right. */
    chaise(g, w, d, h, c) {
      const sd = Math.min(0.95, d * 0.6), cw = Math.min(0.85, w * 0.36), ld = d - sd;
      const a = new THREE.Group(); furn_sofa(a, w, sd, h, c, { seats: 3, k: 1 }); a.position.z = -d / 2 + sd / 2; g.add(a);
      const cx = w / 2 - cw / 2;
      furn_box(g, 'furn_sofa_base', cw, 0.22, ld + 0.02, 0.03, dk(c), cx, LEG + 0.11, d / 2 - (ld + 0.02) / 2, 1);
      furn_box(g, 'furn_sofa_seat', cw - 0.02, 0.16, ld + 0.06, 0.06, lt(c), cx, 0.36, d / 2 - 0.005 - (ld + 0.06) / 2);
      for (const s of [-1, 1]) furn_leg(g, cx + s * (cw / 2 - 0.07), d / 2 - 0.07, LEG, 0.018, 0.012, FOOT);
    },
    /* Upholstered frame and headboard, a soft mattress, duvet and pillows, on short legs. */
    bed(g, w, d, h, c) {
      const fh = 0.32, mh = 0.22, lh = 0.08, hd = 0.1;
      furn_legs(g, w, d, lh, FOOT, 0.08, 0.02, 0.015);
      furn_box(g, 'furn_bed_frame', w, fh - lh, d - hd + 0.02, 0.04, c, 0, lh + (fh - lh) / 2, (hd - 0.02) / 2);
      furn_box(g, 'furn_bed_headboard', w, h - lh, hd, 0.045, shade(c, -0.08), 0, lh + (h - lh) / 2, -d / 2 + hd / 2);
      const md = d - hd - 0.06;
      furn_box(g, 'furn_bed_mattress', w - 0.06, mh, md, 0.07, '#f3f1ec', 0, fh + mh / 2, -d / 2 + hd + 0.01 + md / 2);
      const dd = d * 0.64;
      furn_box(g, 'furn_bed_duvet', w - 0.03, 0.07, dd, 0.035, shade(c, 0.1), 0, fh + mh + 0.01, d / 2 - 0.03 - dd / 2);
      const n = w > 1.1 ? 2 : 1, pw = (w - 0.2) / n;
      for (let i = 0; i < n; i++) furn_box(g, 'furn_bed_pillow', pw - 0.06, 0.13, 0.36, 0.065, '#ffffff', -w / 2 + 0.1 + pw * (i + 0.5), fh + mh + 0.06, -d / 2 + hd + 0.22);
    },
    /* A top with softened edges on slim tapered legs; an apron under dining tables, a shelf under low ones. */
    table(g, w, d, h, c, x) {
      const low = x && x.low, t = low ? 0.035 : 0.04, lc = dk(c), inset = Math.min(0.07, w / 5, d / 5);
      furn_box(g, 'furn_table_top', w, t, d, 0.012, c, 0, h - t / 2, 0, 2, { roughness: 0.55 });
      furn_legs(g, w, d, h - t, lc, inset, low ? 0.02 : 0.024, 0.015);
      if (low) furn_box(g, 'furn_table_shelf', w - 2 * inset, 0.025, d - 2 * inset, 0.01, lc, 0, 0.08, 0, 1);
      else for (const [aw, ad, ax, az] of [[w - 2 * inset, 0.022, 0, d / 2 - inset], [w - 2 * inset, 0.022, 0, -d / 2 + inset], [0.022, d - 2 * inset, w / 2 - inset, 0], [0.022, d - 2 * inset, -w / 2 + inset, 0]])
        furn_box(g, 'furn_table_apron', aw, 0.08, ad, 0.006, lc, ax, h - t - 0.04, az, 1);
    },
    /* A soft-edged seat on slim legs; the back legs run up as posts carrying a curved-edge back rail. */
    chair(g, w, d, h, c, x) {
      const sh = 0.46, lc = dk(c), inset = 0.03, woven = x && x.woven;
      for (const sx of [-1, 1]) {
        furn_leg(g, sx * (w / 2 - inset), d / 2 - inset, sh - 0.04, 0.016, 0.012, lc);
        furn_leg(g, sx * (w / 2 - inset), -d / 2 + inset, h, 0.016, 0.012, lc);
      }
      furn_box(g, 'furn_chair_seat', w, 0.05, d, 0.02, c, 0, sh - 0.025, 0);
      const bh = Math.min(woven ? 0.3 : 0.2, (h - sh) * 0.75);
      furn_box(g, 'furn_chair_back', w - 2 * inset, bh, 0.03, 0.012, woven ? shade(c, -0.1) : c, 0, h - 0.02 - bh / 2, -d / 2 + inset);
    },
    /* Upholstered benches: a soft cushion block on short legs; timber benches: a soft-edged top on slim legs. */
    bench(g, w, d, h, c, x) {
      if (x && x.soft) {
        furn_legs(g, w, d, 0.1, FOOT, 0.05, 0.018, 0.013);
        furn_box(g, 'furn_bench_cushion', w, h - 0.1, d, 0.05, c, 0, 0.1 + (h - 0.1) / 2, 0);
        return;
      }
      furn_box(g, 'furn_bench_top', w, 0.04, d, 0.012, (x && x.slats) || c, 0, h - 0.02, 0, 2, { roughness: 0.6 });
      furn_legs(g, w, d, h - 0.04, dk(c), Math.min(0.05, d / 4), 0.02, 0.015);
    },
  });
}
