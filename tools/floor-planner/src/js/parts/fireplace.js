// parts/fireplace.js — F.fireplaces: a fireplace in place of the joinery fixture it names.
{
  /* The fixture's frame: its long side is along the wall, the room where an area is, the back the wall
   * face (marched to from its front at both ends; else its far side). P(t, u) → plan [x, y], t cm along
   * from its centre and u cm out from the back. */
  const fp_frame = (F, p) => {
    const xs = p.filter((_, i) => !(i % 2)), ys = p.filter((_, i) => i % 2), lo = [Math.min(...xs), Math.min(...ys)], hi = [Math.max(...xs), Math.max(...ys)];
    const k = hi[0] - lo[0] >= hi[1] - lo[1] ? 0 : 1, c = 1 - k, mid = (lo[k] + hi[k]) / 2, at = (a, b) => { const q = []; q[k] = a; q[c] = b; return q; };
    const s = [5, 10, 20].some(d => F.areas.some(a => a.k !== 'outdoor' && pointInPoly(...at(mid, hi[c] + d), a.p))) ? 1 : -1;
    const front = s > 0 ? hi[c] : lo[c], far = s > 0 ? lo[c] : hi[c];
    let back = far;
    for (const e of [lo[k] + 3, hi[k] - 3]) for (let v = front; (v - far) * s >= 0; v -= s) {
      if (F.walls.some(g => g.filter(r => pointInPoly(...at(e, v), r)).length % 2)) { if ((v - back) * s > 0) back = v; break; }
    }
    return { k, c, mid, s, back, far: (far - back) * s, P: (t, u) => at(mid + t, back + s * u) };
  };

  BUILDING_PARTS.push({ name: 'fireplace', build(ctx) {
    const F = ctx.F, out = [], W = ctx.wallMats, mat = ctx.mat;
    for (const d of F.fireplaces || []) {
      const p = F.fixtures[d.fixture], f = Object.assign({ w: 160, h: 125, insert: [90, 100], hearth: [155, 42] }, d);
      if (!p) continue;
      const fr = fp_frame(F, p), w = f.w, h = f.h / 100, [iw, ih] = f.insert, [hw, hd] = f.hearth;
      // t0…t1 along and u0…u1 out (cm), y0…y1 (m), cut at the walls' height (1.1 m in the cutaway)
      const box = (t0, t1, u0, u1, y0, y1, m) => {
        y1 = Math.min(y1, ctx.wallH);
        if (y1 <= y0) return;
        const a = ctx.toWorldXZ(ctx.fi, ...fr.P(t0, u0)), b = ctx.toWorldXZ(ctx.fi, ...fr.P(t1, u1));
        const g = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(b[0] - a[0]), y1 - y0, Math.abs(b[1] - a[1])), m);
        g.position.set((a[0] + b[0]) / 2, (y0 + y1) / 2, (a[1] + b[1]) / 2); g.castShadow = g.receiveShadow = true;
        out.push(g);
      };
      // stone pilasters and frieze 12 deep, corbels under the 4 cm shelf (18 deep), the insert 6 behind
      const stone = mat('#c9bea8'), B = w / 2 - 10, sh = h - 0.04, I = ih / 100, back = Math.min(0, fr.far) - 5;
      for (const g of [-1, 1]) { box(g * iw / 2, g * B, 0, 12, 0, I, stone); box(g * (B - 2), g * (B - 20), 12, 16, sh - 0.16, sh, stone); }
      box(-B, B, 0, 12, I, sh, stone);
      box(-w / 2, w / 2, 0, 18, sh, h, stone);
      box(-iw / 2, iw / 2, back, 6, 0, I, mat('#1c1c1d', { roughness: 0.7 }));
      box(-hw / 2, hw / 2, 0, hd, 0, 0.02, mat('#2b2e31', { roughness: 0.6 }));
      // a gap in the breast (the recess the fixture filled) is wall over the insert, up to its head
      // (in the cutaway, only up to the breast face: the frieze's cut top is there)
      F.gaps.forEach(([gx, gy, gw, gh], i) => {
        if (!pointInPoly(gx + gw / 2, gy + gh / 2, p)) return;
        const L = [gx, gy], H = [gx + gw, gy + gh], u = [L, H].map(q => (q[fr.c] - fr.back) * fr.s);
        box(L[fr.k] - fr.mid, H[fr.k] - fr.mid, Math.min(back, ...u), ctx.cutaway ? 0 : Math.max(...u), I, gapHeight(ctx.fi, i).head, ctx.cutaway ? [W[1], W[1], W[0], W[1], W[1], W[1]] : W[1]);
      });
    }
    return out;
  } });
}
