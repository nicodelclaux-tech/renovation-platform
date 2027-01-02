// parts/fireplace.js — F.fireplaces: a fireplace in place of the joinery fixture it names.
{
  BUILDING_PARTS.push({ name: 'fireplace', build(ctx) {
    const F = ctx.F, out = [], W = ctx.wallMats, mat = ctx.mat;
    for (const d of F.fireplaces || []) {
      const p = F.fixtures[d.fixture], f = Object.assign({ w: 160, h: 125, insert: [90, 100], hearth: [155, 42] }, d);
      if (!p) continue;
      const fr = fireplaceFrame(F, p), w = f.w, h = f.h / 100, [iw, ih] = f.insert, [hw, hd] = f.hearth;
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
      // a gap in the breast (the recess the fixture filled) is wall over the insert, flush with the breast
      // face, up to the ceiling (no lintel: floorGroup leaves it out); its top in the walls' cut ink, and
      // 5 mm into the wall either side (the tracing's slot between them is closed)
      F.gaps.forEach(([gx, gy, gw, gh], i) => {
        const r = fireplaceRecess(ctx.fi, i);
        if (!r || !pointInPoly(gx + gw / 2, gy + gh / 2, p)) return;
        const L = [r[0], r[1]], H = [r[0] + r[2], r[1] + r[3]], u = [L, H].map(q => (q[fr.c] - fr.back) * fr.s);
        box(L[fr.k] - fr.mid - 0.5, H[fr.k] - fr.mid + 0.5, Math.min(...u), 0, I, F.ceil / 100, [W[1], W[1], W[0], W[1], W[1], W[1]]);
      });
    }
    return out;
  } });
}
