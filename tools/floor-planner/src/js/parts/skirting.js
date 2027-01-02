// parts/skirting.js — Lane 4: skirting boards and wall edges; registers into the seam in view3d.js.
{
  /* Skirting is F.skirting cm tall (12 by default) and 1.5 cm proud of the wall; the edge band is a soft
   * shadow on the floor from the wall face out to 12 cm, so 10.5 cm of it shows in front of the board.
   * A picture rail (F.pictureRail, cm) and a dado rail (F.dadoRail) are 3 cm tall and 2 cm proud. */
  const DEPTH = 1.5, BAND = 12, RAIL = [3, 2];

  /* The runs of skirting per floor (the plan never changes): along the wall faces and window sills that
   * border an indoor room, broken at the door openings (every gap that is not a window, and a glazed
   * span's width). With `rail` (cm), a rail's on the walls of `kind` rooms: broken only where an
   * opening's head reaches the rail (and across a span's wall filling), running across the faces of lower
   * openings instead.
   * { from, to: { p: plan cm on the face, m: offset per cm out from it (mitred), d: board depth, cm },
   *   n: unit normal out, cuts: the gaps the edge band is cut to }. */
  const CACHE = new Map();
  const runs = (fi, rail, kind) => {
    const key = fi + ':' + rail + kind;
    if (CACHE.has(key)) return CACHE.get(key);
    const F = PLAN[fi], out = [], dep = rail ? RAIL[1] : DEPTH;
    // [x, y, w, h, win, head cm]: the gaps no glazed span replaces, and the spans as doors
    // (a breast recess as the fireplace fills it: flush with the breast face)
    const gaps = F.gaps.map((g, i) => !gapReplaced(fi, i) && [...(fireplaceRecess(fi, i) || g.slice(0, 4)), ...g.slice(4), gapHeight(fi, i).head * 100]).filter(Boolean)
      .concat((F.glazedSpans || []).map(s => { const [a, b] = rail && s.fill || [s.x0, s.x1]; return [a, s.y - s.depth / 2, b - a, s.depth, 0, Infinity]; }));
    const recesses = F.gaps.map((_, i) => fireplaceRecess(fi, i)).filter(Boolean);
    const walls = wallRings(fi), inWall = (x, y) => walls.some(g => g.filter(r => pointInPoly(x, y, r)).length % 2 === 1) || inGap(recesses, x, y);
    // some fixtures (WC pans, basins) are cut out of the room polygons: those count as room too
    const rooms = F.areas.concat(F.fixtures.filter(p => {
      let x = 0, y = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; }
      return !F.areas.some(a => pointInPoly(x * 2 / p.length, y * 2 / p.length, a.p));
    }).map(p => ({ p, k: 'fixture' })));
    // a rail borders rooms of its kind only (living: the picture rail, hall: the dado), and runs on
    // behind the joinery cut out of them
    // (on a floor with a measured skirting, a window's reveal is not: the sill box and frame are there,
    // and where they are traced short of it, a board would stand alone in the slot)
    const reveals = F.skirting != null && !rail ? gaps.filter(g => g[4]) : [];
    const indoor = (x, y, n) => {
      if (inGap(reveals, x + n[0] * 3, y + n[1] * 3)) return false;
      for (const u of rail ? [3, 8, 14, 30, 60] : [3, 8, 14]) {
        const px = x + n[0] * u, py = y + n[1] * u;
        if (inWall(px, py)) return false;
        const a = (rail ? F.areas : rooms).find(a => pointInPoly(px, py, a.p));
        if (a) return rail ? a.k === kind : a.k !== 'outdoor';
      }
      return false;
    };
    /* The parts of a face from a along unit d that border a room: sampled every 5 cm, kept 6 cm off
     * the ends (a perpendicular wall is there). */
    const roomSpans = (a, d, n, len) => {
      const count = Math.max(1, Math.ceil(len / 5)), pad = Math.min(6, len / 2), spans = [];
      for (let k = 0; k < count; k++) {
        const t = clamp((k + 0.5) * len / count, pad, len - pad);
        if (!indoor(a[0] + d[0] * t, a[1] + d[1] * t, n)) continue;
        const s = spans[spans.length - 1], from = k * len / count, to = (k + 1) * len / count;
        if (s && from - s[1] < 1e-6) s[1] = to; else spans.push([from, to]);
      }
      return spans;
    };
    // (no rail over a bay window)
    for (const group of walls) if (!(rail && group.win)) group.forEach((ring, ri) => {
      const pts = [];
      for (let i = 0; i < ring.length; i += 2) {
        const p = [ring[i], ring[i + 1]], q = pts[pts.length - 1];
        if (!q || q[0] !== p[0] || q[1] !== p[1]) pts.push(p);
      }
      const N = pts.length;
      let area = 0;
      for (let i = 0; i < N; i++) { const p = pts[i], q = pts[(i + 1) % N]; area += p[0] * q[1] - q[0] * p[1]; }
      const side = (area > 0 ? 1 : -1) * (ri ? -1 : 1);   // holes: the wall is outside the ring
      const edges = pts.map((a, i) => {
        const b = pts[(i + 1) % N], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [d[1] * side, -d[0] * side];
        return { a, b, d, n, len, spans: roomSpans(a, d, n, len) };
      });
      // a short jog in a face follows its neighbours: its own samples fall inside the wall
      edges.forEach((e, i) => {
        const p = edges[(i + N - 1) % N], q = edges[(i + 1) % N];
        if (e.len < 12 && p.spans.some(s => s[1] > p.len - 1e-6) && q.spans.some(s => s[0] < 1e-6)) e.spans = [[0, e.len]];
      });
      const mitre = (n, m) => { const c = 1 + n[0] * m[0] + n[1] * m[1]; return c < 0.3 ? n : [(n[0] + m[0]) / c, (n[1] + m[1]) / c]; };
      for (const e of edges) e.cut = e.spans.flatMap(s => outsideOpenings(gaps, e, s, dep, F.skirting != null));
      edges.forEach((e, i) => {
        const prev = edges[(i + N - 1) % N], next = edges[(i + 1) % N];
        // an end mitres round its corner only where the next face carries skirting up to that corner,
        // and not into an opening; otherwise it is square
        const ma = prev.cut.some(s => s[1] > prev.len - 0.5) ? mitre(e.n, prev.n) : e.n;
        const mb = next.cut.some(s => s[0] < 0.5) ? mitre(e.n, next.n) : e.n;
        const end = (t, m, whole) => {
          const p = [e.a[0] + e.d[0] * t, e.a[1] + e.d[1] * t];
          return { p, m: whole && !inGap(gaps, p[0] + m[0] * dep, p[1] + m[1] * dep) ? m : e.n, d: dep };
        };
        for (const [t0, t1] of e.cut) out.push({ from: end(t0, ma, t0 < 0.5), to: end(t1, mb, t1 > e.len - 0.5), n: e.n, cuts: gaps });
      });
    });
    // the skirting runs along window sills, cut at doors; the rail along openings under it, cut at the rest
    const low = g => rail ? g[5] < rail : g[4];
    out.push(...sillRuns(gaps.filter(low), gaps.filter(g => !low(g)), out, roomSpans, dep, !!rail));
    CACHE.set(key, out);
    return out;
  };
  /* Under a window the wall is the sill box floorGroup builds from the gap rectangle, which no wall
   * ring crosses: its long sides that face a room get skirting too, cut at doors only. Where a wall
   * run ends beside the sill (traced a few cm apart), the sill run starts there, with its front in
   * line with that wall's board, but at least 5 mm proud of the sill. Where instead a side wall's run
   * comes up to the sill's end, the two are mitred into an inner corner. (The rail runs the same way
   * along the lintels of openings under it: `along` are the gaps run along, `doors` those cut at.) */
  const sillRuns = (along, doors, walls, roomSpans, dep, rail) => {
    const out = [];
    const ends = walls.flatMap(r => [{ end: r.from, other: r.to, n: r.n }, { end: r.to, other: r.from, n: r.n }]);
    for (const [gx, gy, gw, gh] of along) {
      const k = gw >= gh ? 0 : 1, c = 1 - k, lo = [gx, gy], size = [gw, gh];
      for (const sign of [-1, 1]) {
        const a = [0, 0], d = [0, 0], n = [0, 0], len = size[k];
        a[k] = lo[k]; a[c] = lo[c] + (sign > 0 ? size[c] : 0); d[k] = 1; n[c] = sign;
        const e = { a, d, n, len };
        for (const span of roomSpans(a, d, n, len)) for (const [t0, t1] of outsideOpenings(doors, e, span, dep)) {
          const end = (t, atSillEnd, inward) => {
            const p = [a[0] + d[0] * t, a[1] + d[1] * t];
            let near = null, best = Infinity;
            if (atSillEnd) for (const w of ends) {
              const along = Math.abs(w.end.p[k] - p[k]), across = Math.abs(w.end.p[c] - p[c]);
              if (w.n[c] * sign > 0.9 && along <= 12 && across <= 8 && along + across < best) { near = w; best = along + across; }
            }
            // (the rail keeps to 1–3 cm proud of the lintel it is on: past that its end is square)
            const nd = near && (near.end.p[c] - a[c]) * sign + dep;
            if (near && (!rail || nd <= 3)) {
              p[k] = near.end.p[k];
              return { p, m: n, d: Math.max(rail ? 1 : 0.5, nd) };
            }
            // a side wall: its end is at (or a little short of) the sill face, and the corner is inner
            const side = atSillEnd && ends.find(w => Math.abs(w.n[k]) > 0.9 && w.n[k] * inward > 0 && (w.other.p[c] - w.end.p[c]) * sign > 0 &&
              Math.abs(w.end.p[k] - p[k]) <= 3 && Math.abs(w.end.p[c] - a[c]) <= 10);
            if (!side) return { p, m: n, d: dep };
            const m = [n[0] + side.n[0], n[1] + side.n[1]];
            p[k] = side.end.p[k];
            side.end.p = p.slice(); side.end.m = m;
            return { p, m, d: dep };
          };
          out.push({ from: end(t0, t0 < 0.5, 1), to: end(t1, t1 > len - 0.5, -1), n, cuts: doors });
        }
      }
    }
    return out;
  };
  const inGap = (gaps, x, y) => gaps.some(([gx, gy, gw, gh]) => x > gx && x < gx + gw && y > gy && y < gy + gh);
  /* The parts of span [t0, t1] of edge e whose skirting, dep out from the face, stays out of every
   * one of the gaps. Across a gap's wall it is grown by 8 cm: wall faces and gap rectangles are traced a few
   * cm apart. With `against` (a floor with a measured skirting, F.skirting: other floors keep their
   * cuts as they are), a face square to the gap that runs on more than that past it is not the opening's
   * reveal but a wall the opening stands against: on that side it is cut at the gap itself, with no stub
   * left short of the opening. */
  const outsideOpenings = (gaps, e, span, dep, against = false) => {
    let spans = [span];
    for (const [gx, gy, gw, gh, win] of gaps) {
      const alongX = gw >= gh, c = alongX ? 1 : 0, square = Math.abs(e.d[c]) > 0.9;
      // (a side wall running into a window sill goes right up to its face)
      const across = win && square ? 0 : 8, g0 = c ? gy : gx, g1 = g0 + (c ? gh : gw);
      const e0 = Math.min(e.a[c], e.a[c] + e.d[c] * e.len), e1 = Math.max(e.a[c], e.a[c] + e.d[c] * e.len);
      const m = [against && square && e0 < g0 - across ? 0.05 : across, against && square && e1 > g1 + across ? 0.05 : across];
      const mx = alongX ? [0.05, 0.05] : m, my = alongX ? m : [0.05, 0.05];
      let lo = 0, hi = e.len;
      for (const [k, min, max] of [[0, gx - mx[0], gx + gw + mx[1]], [1, gy - my[0], gy + gh + my[1]]]) {
        const p = e.a[k], v = e.d[k], from = min - Math.max(0, e.n[k] * dep), to = max - Math.min(0, e.n[k] * dep);
        if (Math.abs(v) < 1e-9) { if (p <= from || p >= to) hi = -1; continue; }
        const u = (from - p) / v, w = (to - p) / v;
        lo = Math.max(lo, Math.min(u, w)); hi = Math.min(hi, Math.max(u, w));
      }
      if (hi > lo) spans = spans.flatMap(([s, t]) => [[s, Math.min(t, lo)], [Math.max(s, hi), t]]);
      spans = spans.filter(([s, t]) => t - s > 0.5);
    }
    return spans;
  };

  /* The convex polygon of [x, y, z, u, v] vertices less the rectangle [x0, x1] × [z0, z1], as convex
   * polygons: what lies beyond each side in turn is kept, what stays inside all four is dropped. */
  const minusRect = (poly, x0, z0, x1, z1) => {
    const out = [];
    let rest = poly;
    for (const [k, sign, edge] of [[0, -1, x0], [0, 1, x1], [2, -1, z0], [2, 1, z1]]) {
      const keep = [], drop = [];
      rest.forEach((p, i) => {
        // (a vertex on the side's line belongs to both halves)
        const q = rest[(i + 1) % rest.length], off = v => { const d = sign * (v[k] - edge); return Math.abs(d) < 1e-6 ? 0 : d; }, a = off(p), b = off(q);
        if (a >= 0) keep.push(p);
        if (a <= 0) drop.push(p);
        if (a * b < 0) { const c = p.map((v, j) => v + (q[j] - v) * a / (a - b)); keep.push(c); drop.push(c); }
      });
      if (keep.length > 2 && keep.some(p => sign * (p[k] - edge) > 1e-6)) out.push(keep);
      rest = drop;
      if (rest.length < 3) break;
    }
    return out;
  };
  /* A geometry from faces of 3 or 4 [x, y, z, u, v] vertices, each turned to face `normal`. */
  const quads = list => {
    const pos = [], nor = [], uv = [];
    const A = new THREE.Vector3(), Bv = new THREE.Vector3(), C = new THREE.Vector3();
    for (const { v, normal } of list) {
      A.fromArray(v[0]); Bv.fromArray(v[1]).sub(A); C.fromArray(v[2]).sub(A);
      const order = Bv.cross(C).dot(A.fromArray(normal)) >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      if (v.length === 3) order.length = 3;
      for (const i of order) { pos.push(v[i][0], v[i][1], v[i][2]); nor.push(...normal); uv.push(v[i][3] || 0, v[i][4] || 0); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return g;
  };

  /* The edge band's material, cached with the others (clearMats disposes it and its gradient). */
  const edgeMaterial = () => {
    const key = 'skirt_edge';
    if (MATS.has(key)) return MATS.get(key);
    const c = document.createElement('canvas'); c.width = 4; c.height = 64;
    const g = c.getContext('2d'), gr = g.createLinearGradient(0, 64, 0, 0);   // v = 0, the wall, is the bottom row
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
    const m = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0x2a2018, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    MATS.set(key, m);
    return m;
  };

  BUILDING_PARTS.push({ name: 'skirting', build(ctx) {
    const F = ctx.F, o = F.origin, found = runs(ctx.fi);
    if (!found.length) return [];
    const at = (e, u, y, s, t) => [(o[0] + e.p[0] + e.m[0] * u) / 100, y, (o[1] + e.p[1] + e.m[1] * u) / 100, s, t];
    const board = [], band = [];
    // boards from y0 to y1 (m): front, top, ends, and (the rail, seen from below) the underside
    const boxes = (list, y0, y1, under) => { for (const { from, to, n } of list) {
      const len = Math.hypot(to.p[0] - from.p[0], to.p[1] - from.p[1]), d = [(to.p[0] - from.p[0]) / len, 0, (to.p[1] - from.p[1]) / len];
      const front = [at(from, from.d, y0), at(to, to.d, y0), at(to, to.d, y1), at(from, from.d, y1)];
      board.push({ v: front, normal: [n[0], 0, n[1]] });
      board.push({ v: [at(from, 0, y1), at(to, 0, y1), front[2], front[3]], normal: [0, 1, 0] });
      if (under) board.push({ v: [at(from, 0, y0), at(to, 0, y0), front[1], front[0]], normal: [0, -1, 0] });
      board.push({ v: [at(from, 0, y0), front[0], front[3], at(from, 0, y1)], normal: [-d[0], 0, -d[2]] });
      board.push({ v: [at(to, 0, y0), front[1], front[2], at(to, 0, y1)], normal: d });
    } };
    boxes(found, 0, (F.skirting || 12) / 100);
    // the rails only while walking, like the cornice (the overview looks down over cut walls); a picture
    // rail's chain of runs under 5 cm long at its front (the end of a reveal) would only stud the wall, so it goes
    const chains = list => {
      const id = list.map((_, i) => i), root = i => id[i] === i ? i : id[i] = root(id[i]), len = {}, ends = e => [e.from.p, e.to.p];
      list.forEach((e, i) => list.forEach((q, j) => { if (j < i && ends(q).some(v => ends(e).some(w => Math.hypot(v[0] - w[0], v[1] - w[1]) < 0.1))) id[root(i)] = root(j); }));
      const front = (v, k) => v.p[k] + v.m[k] * v.d;
      list.forEach((e, i) => { len[root(i)] = (len[root(i)] || 0) + Math.hypot(front(e.to, 0) - front(e.from, 0), front(e.to, 1) - front(e.from, 1)); });
      return list.filter((_, i) => len[root(i)] >= 5);
    };
    if (ctx.walking) for (const [R, k] of [[F.pictureRail, 'living'], [F.dadoRail, 'hall']]) if (R) boxes(k === 'living' ? chains(runs(ctx.fi, R, k)) : runs(ctx.fi, R, k), (R - RAIL[0] / 2) / 100, (R + RAIL[0] / 2) / 100, true);
    // just above the floor finishes (1 mm), below rugs; cut to the openings, which it can reach into
    for (const { from, to, cuts } of found) {
      const q = [at(from, 0, 0.004, 0, 0), at(to, 0, 0.004, 1, 0), at(to, BAND, 0.004, 1, 1), at(from, BAND, 0.004, 0, 1)];
      let polys = [[q[0], q[1], q[2]], [q[0], q[2], q[3]]];
      for (const [gx, gy, gw, gh] of cuts) polys = polys.flatMap(p => minusRect(p, (o[0] + gx) / 100, (o[1] + gy) / 100, (o[0] + gx + gw) / 100, (o[1] + gy + gh) / 100));
      for (const p of polys) for (let i = 2; i < p.length; i++) band.push({ v: [p[0], p[i - 1], p[i]], normal: [0, 1, 0] });
    }
    // trim, shadowed like the walls, so it merges into their mesh
    const skirt = new THREE.Mesh(quads(board), ctx.wallMats[1]);
    skirt.name = 'skirt_board'; skirt.castShadow = skirt.receiveShadow = true;
    if (ctx.export) return [skirt];
    const edge = new THREE.Mesh(quads(band), edgeMaterial());
    edge.name = 'skirt_edge';
    return [skirt, edge];
  } });
}
