// parts/ceilings.js — Lane 1: ceilings and cornices while walking; registers into the seam in view3d.js.
{
  /* The cornice's chamfered profile, [out from the wall face, below the ceiling], m: 8 × 8 cm. */
  const ceil_PROFILE = [[0, 0.08], [0.015, 0.065], [0.065, 0.015], [0.08, 0]];

  const ceil_inGap = (F, x, y, grow = 0) => F.gaps.some(([gx, gy, w, h]) => x > gx - grow && x < gx + w + grow && y > gy - grow && y < gy + h + grow);
  const ceil_inWall = (fi, x, y) => wallRings(fi).some(g => pointInPoly(x, y, g[0]) && !g.slice(1).some(h => pointInPoly(x, y, h)));
  const ceil_inRoom = (F, x, y) => F.areas.some(a => a.k !== 'outdoor' && pointInPoly(x, y, a.p));

  /* What is indoors on floor fi, on a grid of CELL cm. The traced areas stop short of the fitted joinery
   * (and leave slivers round it) and some glazed walls are traced only as joinery, so indoors is whatever
   * cannot be reached from outdoors (beyond the plan, or a garden, terrace or courtyard) without crossing
   * a wall, an opening, an indoor area or joinery (all but the lightwell, traced as one).
   * { has(x, y) (plan cm), rects: [[x0, y0, x1, y1]] plan cm }; cached (the plan never changes). */
  const ceil_CELL = 5, ceil_PAD = 50, ceil_INDOORS = new Map();
  const ceil_indoors = fi => {
    if (ceil_INDOORS.has(fi)) return ceil_INDOORS.get(fi);
    const F = PLAN[fi], C = ceil_CELL, W = Math.ceil((F.w + 2 * ceil_PAD) / C), H = Math.ceil((F.h + 2 * ceil_PAD) / C);
    const at = i => i * C - ceil_PAD + C / 2, seen = new Uint8Array(W * H), queue = [];   // 1 outside, 2 wall, opening or room
    const joinery = F.fixtures.filter(p => !F.labels.some(l => l.k === 'outdoor' && pointInPoly(l.x, l.y, p)));
    const inJoinery = (x, y) => joinery.some(p => [[0, 0], [2, 2], [2, -2], [-2, 2], [-2, -2]].some(([dx, dy]) => pointInPoly(x + dx, y + dy, p)));
    const visit = (i, j) => {
      if (i < 0 || j < 0 || i >= W || j >= H || seen[j * W + i]) return;
      const x = at(i), y = at(j);
      // openings and joinery grown a little: the tracing leaves 1 cm slits between some and their walls
      if (ceil_inGap(F, x, y, 2) || ceil_inWall(fi, x, y) || ceil_inRoom(F, x, y) || inJoinery(x, y)) { seen[j * W + i] = 2; return; }
      seen[j * W + i] = 1; queue.push(i, j);
    };
    for (let i = 0; i < W; i++) { visit(i, 0); visit(i, H - 1); }
    for (let j = 0; j < H; j++) { visit(0, j); visit(W - 1, j); }
    // a walled-in courtyard has no way in from the border: start from the outdoor areas too
    const gardens = F.areas.filter(a => a.k === 'outdoor');
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (gardens.some(a => pointInPoly(at(i), at(j), a.p))) visit(i, j);
    while (queue.length) { const j = queue.pop(), i = queue.pop(); visit(i - 1, j); visit(i + 1, j); visit(i, j - 1); visit(i, j + 1); }
    const has = (x, y) => {
      const i = Math.floor((x + ceil_PAD) / C), j = Math.floor((y + ceil_PAD) / C);
      return i >= 0 && j >= 0 && i < W && j < H && seen[j * W + i] !== 1;
    };
    // the indoor cells as rectangles: runs along each row, joined with an equal run in the row before
    const rects = [];
    let open = new Map();
    for (let j = 0; j < H; j++) {
      const next = new Map();
      for (let i = 0; i < W; i++) {
        if (seen[j * W + i] === 1 || !has(at(i), at(j))) continue;
        const from = i;
        while (i + 1 < W && seen[j * W + i + 1] !== 1) i++;
        const key = from + ',' + i, r = open.get(key) || [at(from) - C / 2, at(j) - C / 2, at(i) + C / 2, 0];
        if (!open.has(key)) rects.push(r);
        r[3] = at(j) + C / 2; next.set(key, r);
      }
      open = next;
    }
    const out = { has, rects };
    ceil_INDOORS.set(fi, out);
    return out;
  };

  /* The wall over the openings of floor fi at the ceiling, plan cm [x, y, w, h]: the lintels floorGroup
   * builds (not over an opening whose head is within 5 cm of the ceiling, nor over a gap a glazed span
   * replaces), a breast recess as the fireplace fills it, a glazed span's filling over its head, and the
   * downstands (so the cornice runs along both their faces). */
  const ceil_lintels = fi => {
    const F = PLAN[fi], top = F.ceil / 100;
    return F.gaps.map((g, i) => gapReplaced(fi, i) || gapHeight(fi, i).head >= top - 0.05 ? null : fireplaceRecess(fi, i) || g).filter(Boolean)
      .concat((F.glazedSpans || []).filter(s => top > Math.min(s.head / 100, top - 0.02) + 0.005).map(s => { const [a, b] = s.fill || [s.x0, s.x1]; return [a, s.y - s.depth / 2, b - a, s.depth]; }),
        (F.downstands || []).map(([x, y, u, v]) => [x, y, u - x, v - y]));
  };

  /* The wall-face runs of floor F that the cornice follows, plan cm: [{ a, b, n }], n the unit normal into
   * the room. The wall tops are the walls plus the lintels (ceil_lintels), so every edge of both is cut
   * into short steps and a step is kept where one side of it is open and indoors. Neighbouring edges of a
   * ring that are both kept share a mitre vector (a.m, b.m). */
  const ceil_runs = fi => {
    const F = PLAN[fi], indoor = ceil_indoors(fi).has, lintels = ceil_lintels(fi);
    const rings = [...wallRings(fi).flat(), ...lintels.map(([x, y, w, h]) => [x, y, x + w, y, x + w, y + h, x, y + h])];
    const solid = (x, y) => lintels.some(([gx, gy, w, h]) => x > gx && x < gx + w && y > gy && y < gy + h) || ceil_inWall(fi, x, y);
    const runs = [], ringEdges = rings.map(p => {
      const edges = [];
      for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length, x = p[i], y = p[i + 1], dx = p[j] - x, dy = p[j + 1] - y, L = Math.hypot(dx, dy);
        if (L < 0.5) continue;
        const kept = [], steps = Math.ceil(L / 5);
        for (const s of [1, -1]) {
          const n = [s * -dy / L, s * dx / L];
          let from = null;
          for (let k = 0; k <= steps; k++) {
            const t = (k + 0.5) / steps, px = x + dx * t, py = y + dy * t;
            const keep = k < steps && !solid(px + n[0], py + n[1]) && indoor(px + n[0] * 4, py + n[1] * 4);
            if (keep && from === null) from = k;
            if (!keep && from !== null) {
              const at = q => [x + dx * q / steps, y + dy * q / steps];
              kept.push({ a: { p: at(from) }, b: { p: at(k) }, n, starts: from === 0, ends: k === steps, short: (k - from) * L / steps < 10 });
              from = null;
            }
          }
        }
        edges.push(kept);
      }
      return edges;
    });
    /* On a floor with bay walls, an end of a short run also links where it meets (within 1 cm) a run 10 cm
     * or more long of another ring: at the bay's main corners the face's next edge is buried in the bay
     * wall's ring. (Only there: elsewhere it would bring back stubs the plan's tracing leaves.) */
    const longEnds = ringEdges.flatMap((edges, ri) => edges.flatMap(kept => kept.filter(r => !r.short).flatMap(r => [[ri, r, r.a], [ri, r, r.b]])));
    ringEdges.forEach((edges, ri) => {
      const meetsLong = q => F.bayWalls && longEnds.find(([rj, , v]) => rj !== ri && Math.hypot(v.p[0] - q.p[0], v.p[1] - q.p[1]) < 1);
      /* A run under 10 cm alone (the end of a thin lintel or mullion, a stray step of the tracing) would
       * only stud the crown, so it goes; one that links two kept runs (the end of a thin wall, a jog) stays,
       * or the crown would have a notch there. A ring whose runs are all short has no crown to link. */
      const E = edges.length, before = i => edges[(i + E - 1) % E], after = i => edges[(i + 1) % E];
      for (let changed = true; changed;) {
        changed = false;
        edges.forEach((kept, i) => {
          for (const r of kept) {
            if (!r.short || r.drop) continue;
            r.joins = [[r.a, r.starts && before(i).some(q => q.ends && !q.drop) || meetsLong(r.a)], [r.b, r.ends && after(i).some(q => q.starts && !q.drop) || meetsLong(r.b)]];
            const linked = r.joins.every(j => j[1]);
            if (!linked) { r.drop = true; changed = true; }
          }
        });
      }
      const alone = edges.every(kept => kept.every(r => r.short || r.drop));
      edges.forEach((kept, i) => { edges[i] = alone ? [] : kept.filter(r => !r.drop); });
      // a short run kept for another ring's run meets it there, mitred
      for (const r of edges.flat()) for (const [end, j] of r.joins || []) if (j && j.length) {
        const [, q, v] = j, dot = r.n[0] * q.n[0] + r.n[1] * q.n[1];
        end.p = v.p;
        if (dot > -0.5 && !v.m) end.m = v.m = [(r.n[0] + q.n[0]) / (1 + dot), (r.n[1] + q.n[1]) / (1 + dot)];
      }
      edges.forEach((kept, i) => {
        for (const r of kept) {
          if (!r.ends) continue;
          const next = edges[(i + 1) % edges.length].find(q => q.starts), dot = next && r.n[0] * next.n[0] + r.n[1] * next.n[1];
          // a near reversal has no usable mitre: leave those ends square
          if (next && dot > -0.5) r.b.m = next.a.m = [(r.n[0] + next.n[0]) / (1 + dot), (r.n[1] + next.n[1]) / (1 + dot)];
        }
        runs.push(...kept);
      });
    });
    return runs;
  };

  /* Triangles as a flat-shaded geometry that mergeByMaterial takes (position, normal, uv). */
  const ceil_geometry = pos => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    g.computeVertexNormals();
    return g;
  };

  /* The cornice under a ceiling at height H (m) as one flat-shaded geometry. */
  const ceil_cornice = (ctx, H) => {
    const pos = [], A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    for (const { a, b, n } of ceil_runs(ctx.fi)) {
      const point = (end, [out, down]) => {
        const m = end.m || n, [x, z] = ctx.toWorldXZ(ctx.fi, end.p[0] + m[0] * out * 100, end.p[1] + m[1] * out * 100);
        return [x, H - down, z];
      };
      for (let i = 1; i < ceil_PROFILE.length; i++) {
        const p = ceil_PROFILE[i - 1], q = ceil_PROFILE[i], a0 = point(a, p), a1 = point(a, q), b0 = point(b, p), b1 = point(b, q);
        // wind the quad so its front faces into the room and down
        const out = q[0] - p[0], up = p[1] - q[1];
        A.fromArray(a0); B.fromArray(b0).sub(A); C.fromArray(a1).sub(A); B.cross(C);
        const front = B.x * n[0] * up - B.y * out + B.z * n[1] * up > 0;
        for (const v of front ? [a0, b0, a1, a1, b0, b1] : [a0, a1, b0, a1, b1, b0]) pos.push(...v);
      }
    }
    return ceil_geometry(pos);
  };

  /* The ceiling at height H (m): the indoor rectangles, faces down. */
  const ceil_ceiling = (ctx, H) => {
    const pos = [];
    for (const [x0, y0, x1, y1] of ceil_indoors(ctx.fi).rects) {
      const [ax, az] = ctx.toWorldXZ(ctx.fi, x0, y0), [bx, bz] = ctx.toWorldXZ(ctx.fi, x1, y1);
      pos.push(ax, H, az, bx, H, az, bx, H, bz, ax, H, az, bx, H, bz, ax, H, bz);
    }
    return ceil_geometry(pos);
  };

  /* Only while walking: the overview looks down into the rooms, and exports leave ceilings out. Nothing
   * here casts shadows (a casting ceiling would shut the sun out of every room); both receive them, so a
   * cornice is sunlit only where its wall is. A down face gets little of the room light: a lighter white
   * and a small glow of its own keep it calm, a little below the walls, and still shaded by the light. */
  BUILDING_PARTS.push({
    name: 'ceilings',
    build(ctx) {
      if (!ctx.walking) return [];
      const H = ctx.F.ceil / 100, white = ctx.mat('#fbf8f3', { roughness: 0.92, emissive: '#606060' });
      return [ceil_ceiling(ctx, H), ceil_cornice(ctx, H)].map(g => {
        const m = new THREE.Mesh(g, white); m.receiveShadow = true; return m;
      });
    },
  });
}
