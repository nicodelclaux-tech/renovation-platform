// parts/skirting.js — Lane 4: skirting boards and wall edges; registers into the seam in view3d.js.
{
  /* Skirting is 12 cm tall and 1.5 cm proud of the wall; the edge band is a soft shadow on the floor
   * from the wall face out to 12 cm, so 10.5 cm of it shows in front of the board. */
  const H = 0.12, DEPTH = 1.5, BAND = 12;

  /* The runs of wall face that border an indoor room, per floor (the plan never changes), broken at
   * the openings: { from, to: { p: plan cm on the face, m: offset per cm of depth (mitred) }, n: unit normal out }. */
  const CACHE = new Map();
  function runs(fi) {
    if (CACHE.has(fi)) return CACHE.get(fi);
    const F = PLAN[fi], out = [];
    const inWall = (x, y) => F.walls.some(g => g.filter(r => pointInPoly(x, y, r)).length % 2 === 1);
    // some fixtures (WC pans, basins) are cut out of the room polygons: those count as room too
    const rooms = F.areas.concat(F.fixtures.filter(p => {
      let x = 0, y = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; }
      return !F.areas.some(a => pointInPoly(x * 2 / p.length, y * 2 / p.length, a.p));
    }).map(p => ({ p, k: 'fixture' })));
    const indoor = (x, y, n) => {
      for (const u of [3, 8, 14]) {
        const px = x + n[0] * u, py = y + n[1] * u;
        if (inWall(px, py)) return false;
        const a = rooms.find(a => pointInPoly(px, py, a.p));
        if (a) return a.k !== 'outdoor';
      }
      return false;
    };
    for (const group of F.walls) group.forEach((ring, ri) => {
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
        // sampled every 5 cm, kept 6 cm off the corners (a perpendicular wall is there)
        const count = Math.max(1, Math.ceil(len / 5)), pad = Math.min(6, len / 2), spans = [];
        for (let k = 0; k < count; k++) {
          const t = clamp((k + 0.5) * len / count, pad, len - pad);
          if (!indoor(a[0] + d[0] * t, a[1] + d[1] * t, n)) continue;
          const s = spans[spans.length - 1], from = k * len / count, to = (k + 1) * len / count;
          if (s && from - s[1] < 1e-6) s[1] = to; else spans.push([from, to]);
        }
        return { a, b, d, n, len, spans };
      });
      // a short jog in a face follows its neighbours: its own samples fall inside the wall
      edges.forEach((e, i) => {
        const p = edges[(i + N - 1) % N], q = edges[(i + 1) % N];
        if (e.len < 12 && p.spans.some(s => s[1] > p.len - 1e-6) && q.spans.some(s => s[0] < 1e-6)) e.spans = [[0, e.len]];
      });
      const mitre = (n, m) => { const c = 1 + n[0] * m[0] + n[1] * m[1]; return c < 0.3 ? n : [(n[0] + m[0]) / c, (n[1] + m[1]) / c]; };
      edges.forEach((e, i) => {
        const ma = mitre(e.n, edges[(i + N - 1) % N].n), mb = mitre(e.n, edges[(i + 1) % N].n);
        // an end mitres round its corner, unless that would reach into an opening
        const end = (t, m, whole) => {
          const p = [e.a[0] + e.d[0] * t, e.a[1] + e.d[1] * t];
          return { p, m: whole && !inGap(F, p[0] + m[0] * DEPTH, p[1] + m[1] * DEPTH) ? m : e.n };
        };
        for (const s of e.spans) for (const [t0, t1] of outsideOpenings(F, e, s)) {
          out.push({ from: end(t0, ma, t0 < 1e-6), to: end(t1, mb, t1 > e.len - 1e-6), n: e.n });
        }
      });
    });
    CACHE.set(fi, out);
    return out;
  }
  const inGap = (F, x, y) => F.gaps.some(([gx, gy, gw, gh]) => x > gx && x < gx + gw && y > gy && y < gy + gh);
  /* The parts of span [t0, t1] of edge e whose skirting, DEPTH out from the face, stays out of every
   * opening. Across a gap's wall it is grown by 8 cm: wall faces and gap rectangles are traced a few
   * cm apart. */
  function outsideOpenings(F, e, span) {
    let spans = [span];
    for (const [gx, gy, gw, gh] of F.gaps) {
      const alongX = gw >= gh, mx = alongX ? 0.05 : 8, my = alongX ? 8 : 0.05;
      let lo = 0, hi = e.len;
      for (const [k, min, max] of [[0, gx - mx, gx + gw + mx], [1, gy - my, gy + gh + my]]) {
        const p = e.a[k], v = e.d[k], from = min - Math.max(0, e.n[k] * DEPTH), to = max - Math.min(0, e.n[k] * DEPTH);
        if (Math.abs(v) < 1e-9) { if (p <= from || p >= to) hi = -1; continue; }
        const u = (from - p) / v, w = (to - p) / v;
        lo = Math.max(lo, Math.min(u, w)); hi = Math.min(hi, Math.max(u, w));
      }
      if (hi > lo) spans = spans.flatMap(([s, t]) => [[s, Math.min(t, lo)], [Math.max(s, hi), t]]);
      spans = spans.filter(([s, t]) => t - s > 0.5);
    }
    return spans;
  }

  /* The convex polygon of [x, y, z, u, v] vertices less the rectangle [x0, x1] × [z0, z1], as convex
   * polygons: what lies beyond each side in turn is kept, what stays inside all four is dropped. */
  function minusRect(poly, x0, z0, x1, z1) {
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
  }
  /* A geometry from faces of 3 or 4 [x, y, z, u, v] vertices, each turned to face `normal`. */
  function quads(list) {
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
  }

  /* The edge band's material, cached with the others (clearMats disposes it and its gradient). */
  function edgeMaterial() {
    const key = 'skirt_edge';
    if (MATS.has(key)) return MATS.get(key);
    const c = document.createElement('canvas'); c.width = 4; c.height = 64;
    const g = c.getContext('2d'), gr = g.createLinearGradient(0, 64, 0, 0);   // v = 0, the wall, is the bottom row
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
    const m = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0x2a2018, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    MATS.set(key, m);
    return m;
  }

  BUILDING_PARTS.push({ name: 'skirting', build(ctx) {
    const o = ctx.F.origin, found = runs(ctx.fi);
    if (!found.length) return [];
    const at = (e, u, y, s, t) => [(o[0] + e.p[0] + e.m[0] * u) / 100, y, (o[1] + e.p[1] + e.m[1] * u) / 100, s, t];
    const board = [], band = [];
    for (const { from, to, n } of found) {
      const len = Math.hypot(to.p[0] - from.p[0], to.p[1] - from.p[1]), d = [(to.p[0] - from.p[0]) / len, 0, (to.p[1] - from.p[1]) / len];
      const front = [at(from, DEPTH, 0), at(to, DEPTH, 0), at(to, DEPTH, H), at(from, DEPTH, H)];
      board.push({ v: front, normal: [n[0], 0, n[1]] });
      board.push({ v: [at(from, 0, H), at(to, 0, H), front[2], front[3]], normal: [0, 1, 0] });
      board.push({ v: [at(from, 0, 0), front[0], front[3], at(from, 0, H)], normal: [-d[0], 0, -d[2]] });
      board.push({ v: [at(to, 0, 0), front[1], front[2], at(to, 0, H)], normal: d });
    }
    // just above the floor finishes (1 mm), below rugs; cut to the openings, which it can reach into
    for (const { from, to } of found) {
      const q = [at(from, 0, 0.004, 0, 0), at(to, 0, 0.004, 1, 0), at(to, BAND, 0.004, 1, 1), at(from, BAND, 0.004, 0, 1)];
      let polys = [[q[0], q[1], q[2]], [q[0], q[2], q[3]]];
      for (const [gx, gy, gw, gh] of ctx.F.gaps) polys = polys.flatMap(p => minusRect(p, (o[0] + gx) / 100, (o[1] + gy) / 100, (o[0] + gx + gw) / 100, (o[1] + gy + gh) / 100));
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
