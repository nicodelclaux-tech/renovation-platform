/* ---------------------------------------------------------------------------
 * Walking, ported from the reference planner (floorGeom, route, walkMotion), in plan cm:
 * where a person can stand on a floor, walking routes across it, and the eased motion of the
 * walker (springs for key speeds, a glide along a route).
 * Yaw is the 3D walker's convention: the view runs along plan (-sin yaw, -cos yaw).
 * ------------------------------------------------------------------------- */

/* Walker values (the reference's, in cm and m): body radius, walk speed, turn and eye-lift rates,
 * drag-to-look rate, pitch limit, eye height limits, and the most a click may move (px). */
const WALK = { radius: 28, speed: 140, turn: 1.4, lift: 60, look: 0.0035, pitch: 1.3, eyeMin: 0.9, eyeMax: 2.2, clickPx: 4 };
/* In a doorway narrower than the body (the redrawn plans' doorways are often 55–65 cm), the walker
 * turns sideways: there it needs only this much clear of the walls (cm). Pieces always keep the
 * full radius. */
const SQUEEZE = 16;
/* Route grid pitch, how far a click may be moved to a place you can stand, clearance sample step (cm). */
const ROUTE_CELL = 15, ROUTE_SNAP = 45, ROUTE_SAMPLE = 5;

/* A rectangle [x0, y0, x1, y1] contains (x, y). */
const inRect = (r, x, y) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];

/*
 * Where a person can stand on floor f: on a room or outdoor floor or in a doorway, with `radius`
 * clear of walls, windows, joinery and sanitaryware (the occupancy raster) and, unless `pieces` is
 * false, of solid furniture (rugs, zones and surfaces do not block). In a door opening the walls
 * need only SQUEEZE clear (pieces still the full radius). Moves slide along obstacles.
 * Returns {canStand(x, y, radius, pieces = true), move(from, to, radius), w, h}.
 */
function walkable(f) {
  const F = PLAN[f];
  // doorways reach 6 cm past both wall faces, so the gap joins the floors either side
  const rect = ([x, y, w, h], e) => w < h ? [x - e, y, x + w + e, y + h] : [x, y - e, x + w, y + h + e];
  const doors = F.gaps.filter(g => !g[4]).map(g => rect(g, 6)), windows = F.gaps.filter(g => g[4]).map(g => rect(g, 0));
  const items = floorItems(f).filter(solid).map(it => ({ it, box: aabb(it) }));
  // the bay walls (F.bayWalls), which the raster leaves out
  const inBay = (x, y) => (F.bayWalls || []).some(({ a, b, t }) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), u = ((x - a[0]) * dx + (y - a[1]) * dy) / L;
    return u >= 0 && u <= L && Math.abs((y - a[1]) * dx - (x - a[0]) * dy) / L < t / 2;
  });
  const floorAt = (x, y) => {
    if (inBay(x, y) || windows.some(r => inRect(r, x, y))) return false;
    if (doors.some(r => inRect(r, x, y))) return true;
    const c = cell(f, x, y);
    if (c === 1 || c === 2) return true;
    // a seam up to 12 cm wide between two floors (a threshold line, the edge between areas) is floor
    const fl = (px, py) => { const k = cell(f, px, py); return k === 1 || k === 2; };
    return c === 0 && ((fl(x - 6, y) && fl(x + 6, y)) || (fl(x, y - 6) && fl(x, y + 6)));
  };
  // a wall (not joinery, not a piece) or a window at (x, y): what door openings are cut in
  const wallAt = (x, y) => inBay(x, y) || windows.some(r => inRect(r, x, y)) || (!doors.some(r => inRect(r, x, y)) && cell(f, x, y) === 4);
  const nearDoor = (x, y, r) => doors.some(d => Math.hypot(Math.max(d[0] - x, 0, x - d[2]), Math.max(d[1] - y, 0, y - d[3])) <= r);
  // every test point: on a ring at q (16 points) and one at half of it (8 points)
  const ringOk = (x, y, q, ok) => {
    for (let k = 0; k < 16; k++) {
      const a = k * Math.PI / 8, c = Math.cos(a), s = Math.sin(a);
      if (!ok(x + c * q, y + s * q) || (!(k % 2) && !ok(x + c * q / 2, y + s * q / 2))) return false;
    }
    return true;
  };
  /* In a door opening: walls on opposite sides. Every direction in which a wall is within r has a
   * wall roughly the other way too (within 45°), within r + 20 cm: an opening under ~76 cm wide.
   * Door gaps the plan data lists count, and so do openings it misses (a splayed doorway). */
  const inOpening = (x, y, r) => {
    if (nearDoor(x, y, r)) return true;
    const wallWithin = (a, D) => { const c = Math.cos(a), s = Math.sin(a); for (let d = 2; d <= D; d += 2) if (wallAt(x + c * d, y + s * d)) return true; return false; };
    let walls = 0;
    for (let k = 0; k < 16; k++) {
      const a = k * Math.PI / 8;
      if (!wallWithin(a, r)) continue;
      walls++;
      if (![-2, -1, 0, 1, 2].some(j => wallWithin(a + Math.PI + j * Math.PI / 8, r + 20))) return false;
    }
    return walls > 0;
  };
  const canStand = (x, y, r, pieces = true) => {
    // the pieces within reach of this test
    const near = pieces ? items.filter(({ box: b }) => x > b[0] - r && x < b[2] + r && y > b[1] - r && y < b[3] + r).map(n => n.it) : [];
    // pieces always keep the whole radius clear (their footprints' exact distance)
    if (!floorAt(x, y) || near.some(it => pieceDist(it, x, y) < Math.max(r, 1e-9))) return false;
    if (r <= 0) return true;
    if (ringOk(x, y, r, floorAt)) return true;
    // squeezing through a door opening: the walls only SQUEEZE clear
    return r > SQUEEZE && ringOk(x, y, SQUEEZE, floorAt) && inOpening(x, y, r);
  };
  return {
    canStand, w: F.w, h: F.h,
    move(from, to, r) {
      // a walker standing in a piece (it was moved onto them) may walk out of it, and one stuck
      // too close to a wall (a start with no clear spot) anywhere on the floor
      const free = canStand(from.x, from.y, r), clear = free || canStand(from.x, from.y, r, false);
      const ok = p => clear ? canStand(p.x, p.y, r, free) : canStand(p.x, p.y, 0, false);
      if (ok(to)) return to;
      const xOnly = { x: to.x, y: from.y }; if (ok(xOnly)) return xOnly;
      const yOnly = { x: from.x, y: to.y }; if (ok(yOnly)) return yOnly;
      return from;
    },
  };
}

/* The nearest point to p (within `reach` cm, searched in rings) where the walker can stand; null if none. */
function nearestStand(wk, p, r = WALK.radius, reach = 120) {
  if (wk.canStand(p.x, p.y, r)) return { x: p.x, y: p.y };
  for (let d = 5; d <= reach; d += 5) {
    const n = Math.max(8, Math.round(2 * Math.PI * d / 5));
    for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI, q = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d }; if (wk.canStand(q.x, q.y, r)) return q; }
  }
  return null;
}

/* Distance (cm) from (x, y) to a piece's footprint; 0 inside it. */
function pieceDist(it, x, y) {
  const [lx, ly] = toLocal(it, x, y);
  return Math.hypot(Math.max(Math.abs(lx) - it.w / 2, 0), Math.max(Math.abs(ly) - it.d / 2, 0));
}

/* A start at p that is not hemmed in by pieces: p itself when at least MIN_ROOM cells (about 3 m²)
 * of floor can be walked to from it; otherwise the point of the room (flat polygon `poly`, cm)
 * nearest p in the largest stretch of floor the walker can move about in. null if nowhere fits. */
const MIN_ROOM = 150;
function openStart(wk, p, poly, r = WALK.radius) {
  const xs = poly.filter((_, k) => !(k % 2)), ys = poly.filter((_, k) => k % 2);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), nx = Math.ceil((Math.max(...xs) - x0) / ROUTE_CELL) + 1, ny = Math.ceil((Math.max(...ys) - y0) / ROUTE_CELL) + 1;
  const at = i => ({ x: x0 + (i % nx) * ROUTE_CELL, y: y0 + Math.floor(i / nx) * ROUTE_CELL });
  const ok = new Int8Array(nx * ny).fill(-1), comp = new Int32Array(nx * ny).fill(-1);
  const free = i => { if (ok[i] < 0) { const c = at(i); ok[i] = pointInPoly(c.x, c.y, poly) && wk.canStand(c.x, c.y, r) ? 1 : 0; } return ok[i] === 1; };
  const fill = (s, id) => {
    const q = [s]; comp[s] = id; let n = 0;
    while (q.length) {
      const i = q.pop(); n++;
      const x = i % nx, y = Math.floor(i / nx);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy, j = Y * nx + X;
        if (X >= 0 && Y >= 0 && X < nx && Y < ny && comp[j] < 0 && free(j)) { comp[j] = id; q.push(j); }
      }
    }
    return n;
  };
  const sizes = [];
  for (let i = 0; i < nx * ny; i++) if (comp[i] < 0 && free(i)) sizes.push(fill(i, sizes.length));
  if (!sizes.length) return null;
  // the component p is in (the free cell nearest it, if clear in a straight line)
  let near = -1, nd = Infinity;
  for (let i = 0; i < nx * ny; i++) if (comp[i] >= 0) { const c = at(i), d = Math.hypot(c.x - p.x, c.y - p.y); if (d < nd && (d < 1 || clearLine(wk, p, c, r))) { nd = d; near = i; } }
  if (near >= 0 && nd <= ROUTE_CELL && sizes[comp[near]] >= MIN_ROOM) return { x: p.x, y: p.y };
  const big = sizes.indexOf(Math.max(...sizes));
  let best = null, bd = Infinity;
  for (let i = 0; i < nx * ny; i++) if (comp[i] === big) { const c = at(i), d = Math.hypot(c.x - p.x, c.y - p.y); if (d < bd) { bd = d; best = c; } }
  return best;
}

/* A straight walk from a to b keeps `r` clear all the way. */
function clearLine(wk, a, b, r) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / ROUTE_SAMPLE);
  for (let k = 1; k < n; k++) if (!wk.canStand(a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n, r)) return false;
  return true;
}

/* Binary min-heap of cell indices keyed by f[i]. */
function heap(f) {
  const a = [];
  return {
    get size() { return a.length; },
    push(i) { a.push(i); let k = a.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (f[a[p]] <= f[a[k]]) break; [a[p], a[k]] = [a[k], a[p]]; k = p; } },
    pop() {
      const top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last; let k = 0;
        for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < a.length && f[a[l]] < f[a[m]]) m = l; if (r < a.length && f[a[r]] < f[a[m]]) m = r; if (m === k) break; [a[m], a[k]] = [a[k], a[m]]; k = m; }
      }
      return top;
    },
  };
}
const NB8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

/*
 * A walking route from `from` to `to` (plan cm) keeping `r` clear, as a polyline starting at
 * `from`: A* over a 15 cm grid (8 neighbours, no cutting a blocked corner), then string-pulled so
 * it walks straight lines. A target a little too close to an obstacle is moved to the nearest
 * cell you can stand in (≤ 45 cm). null if the target is in a wall or off the floor, or unreachable.
 */
function walkRoute(wk, from, to, r = WALK.radius) {
  if (!wk.canStand(to.x, to.y, 0, false)) return null;
  const end = wk.canStand(to.x, to.y, r) ? to : null;
  if (end && wk.canStand(from.x, from.y, r) && clearLine(wk, from, end, r)) return [from, end];
  const nx = Math.ceil(wk.w / ROUTE_CELL) + 1, ny = Math.ceil(wk.h / ROUTE_CELL) + 1, N = nx * ny;
  const ok = new Uint8Array(N);   // 0 untested, 1 can stand, 2 cannot (tested when first reached)
  const centre = i => ({ x: (i % nx) * ROUTE_CELL, y: Math.floor(i / nx) * ROUTE_CELL });
  const free = i => { if (!ok[i]) { const c = centre(i); ok[i] = wk.canStand(c.x, c.y, r) ? 1 : 2; } return ok[i] === 1; };
  const nearest = p => {
    const cx = Math.round(p.x / ROUTE_CELL), cy = Math.round(p.y / ROUTE_CELL), n = Math.ceil(ROUTE_SNAP / ROUTE_CELL);
    let best = null, bd = ROUTE_SNAP;
    for (let dy = -n; dy <= n; dy++) for (let dx = -n; dx <= n; dx++) {
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= nx || y >= ny) continue;
      const i = y * nx + x, c = centre(i), d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d <= bd && free(i)) { bd = d; best = i; }
    }
    return best;
  };
  const s = nearest(from), t = nearest(to);
  if (s === null || t === null) return null;
  const goal = end || centre(t);
  const gs = new Float64Array(N).fill(Infinity), fs = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const tx = t % nx, ty = Math.floor(t / nx);
  const h = i => { const dx = Math.abs(i % nx - tx), dy = Math.abs(Math.floor(i / nx) - ty); return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy); };
  const open = heap(fs);
  gs[s] = 0; fs[s] = h(s); open.push(s);
  let found = false;
  while (open.size) {
    const i = open.pop();
    if (closed[i]) continue;
    if (i === t) { found = true; break; }
    closed[i] = 1;
    const x = i % nx, y = Math.floor(i / nx);
    for (const [dx, dy, c] of NB8) {
      const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue;
      const j = Y * nx + X;
      if (closed[j] || !free(j)) continue;
      if (dx && dy && (!free(y * nx + X) || !free(Y * nx + x))) continue;   // no corner cutting
      const g = gs[i] + c;
      if (g < gs[j]) { gs[j] = g; prev[j] = i; fs[j] = g + h(j); open.push(j); }
    }
  }
  if (!found) return null;
  const cells = [];
  for (let i = t; i !== -1; i = prev[i]) cells.push(centre(i));
  cells.reverse();
  return pullRoute(wk, [from, ...cells, goal], r);
}
/* String-pulling: from each kept point, skip ahead to the furthest point in clear sight. */
function pullRoute(wk, pts, r) {
  const out = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = i + 1, k = j + 1, misses = 0;
    while (k < pts.length && misses < 6) { if (clearLine(wk, pts[i], pts[k], r)) { j = k; misses = 0; } else misses++; k++; }
    out.push(pts[j]); i = j;
  }
  return out.filter((p, n) => n === 0 || Math.hypot(p.x - out[n - 1].x, p.y - out[n - 1].y) > 0.1);
}

/* ---------- motion ---------- */
/* Critically damped spring towards `target` by `dt` s (exact, so stable at any frame time); snaps
 * onto the target once within `eps` and nearly still. ω = 20/s reaches 95 % of a step in ≈ 0.24 s. */
const EASE_OMEGA = 20;
function springStep(s, target, dt, omega = EASE_OMEGA, eps = 1e-3) {
  const off = s.x - target, e = Math.exp(-omega * dt), t = (s.v + omega * off) * dt;
  const x = target + (off + t) * e, v = (s.v - omega * t) * e;
  return Math.abs(x - target) < eps && Math.abs(v) < eps * omega ? { x: target, v: 0 } : { x, v };
}
/* Shortest signed angle from a to b, in (−π, π]. */
function angleDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}
/* The walker's yaw looking along plan direction (dx, dy). */
const yawOf = (dx, dy) => Math.atan2(-dx, -dy);

/* Glide speed (cm/s) and the longest a glide may take (s); a quarter of it speeds up, a quarter slows. */
const GLIDE_SPEED = 160, GLIDE_MAX_TIME = 2.2, GLIDE_RAMP = 0.25;
/* Distance along the glide (0..1) at time fraction u: a trapezoidal speed profile. */
function glideProgress(u) {
  const c = clamp(u, 0, 1), vmax = 1 / (1 - GLIDE_RAMP);
  if (c < GLIDE_RAMP) return 0.5 * vmax * c * c / GLIDE_RAMP;
  if (c > 1 - GLIDE_RAMP) { const r = 1 - c; return 1 - 0.5 * vmax * r * r / GLIDE_RAMP; }
  return 0.5 * vmax * GLIDE_RAMP + vmax * (c - GLIDE_RAMP);
}
const glideDuration = len => Math.min(GLIDE_MAX_TIME, Math.max(0.5, 0.4 + len / GLIDE_SPEED));

/* A walk along a polyline (plan cm), advanced with step(dt) → {pos, yaw, done}; it faces a point a
 * little ahead on the route and, near the end, turns to `endYaw` (by default the last leg's). */
function makeGlide(path, startYaw, endYaw) {
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const length = cum[cum.length - 1], duration = glideDuration(length), n = path.length;
  const last = n > 1 ? yawOf(path[n - 1].x - path[n - 2].x, path[n - 1].y - path[n - 2].y) : startYaw;
  const end = endYaw ?? (length > 0.1 ? last : startYaw);
  let t = 0, yaw = { x: startYaw, v: 0 };
  const at = s => {
    if (s <= 0 || n < 2) return { ...path[0] };
    if (s >= length) return { ...path[n - 1] };
    let i = 1; while (cum[i] < s) i++;
    const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), a = path[i - 1], b = path[i];
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  };
  return {
    path, length, duration, endYaw: end,
    step(dt) {
      t += dt;
      const u = Math.min(1, t / duration), s = glideProgress(u) * length, pos = at(s), ahead = at(s + 70);
      const travel = Math.hypot(ahead.x - pos.x, ahead.y - pos.y) > 5 ? yawOf(ahead.x - pos.x, ahead.y - pos.y) : end;
      const want = u > 0.85 ? end : travel;
      yaw = springStep(yaw, yaw.x + angleDiff(yaw.x, want), dt, 10, 1e-3);
      const done = u >= 1 && (Math.abs(angleDiff(yaw.x, end)) < 0.01 || t > duration + 0.6);
      if (done) yaw = { x: yaw.x + angleDiff(yaw.x, end), v: 0 };
      return { pos, yaw: yaw.x, done };
    },
  };
}
