"""Redraw the agent's raster floor plan as per-floor vector data (centimetres).

The agent drawing is consistently ~0.625 px/cm (1.6 cm per pixel) across all
printed room dimensions, so one scale is used for every floor.

Usage: python3 scripts/vectorize.py   (needs numpy, opencv-python-headless, pillow)
Writes src/plan-data.json and src/underlay/*.webp
"""
import cv2, numpy as np, json, os
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = Image.open(os.path.join(ROOT, 'assets', 'agent-plan.gif')).convert('RGB')
im = np.array(SRC).astype(int)
S = 1.6           # cm per pixel
FRONT = 1230      # px: street-facing main wall line shared by every floor
FLOORS = [
  # id, name, crop box (px), ceiling height (cm), rooms: (name, printed dims, label px)
  ('lg', 'Lower ground', (160, 40, 570, 1585), 260, [
    ('Garden', '5.67 × 5.40 m', (351, 170), 'outdoor'), ('Terrace', '3.85 × 2.16 m', (356, 318), 'outdoor'),
    ('Kitchen / dining', '9.84 × 4.09 m', (332, 640), 'kitchen'), ('Bedroom', '5.40 × 4.17 m', (353, 1146), 'bed'),
    ('Shower room', '', (505, 1050), 'bath'), ('Store', '', (507, 1410), 'hall')]),
  ('g', 'Ground', (635, 420, 1050, 1700), 330, [
    ('Terrace', '5.67 × 1.21 m', (900, 560), 'outdoor'), ('Reception room', '10.96 × 4.26 m', (804, 1040), 'living'),
    ('WC', '', (975, 455), 'bath'), ('Hall', '', (975, 1180), 'hall'), ('Void', '', (800, 1345), 'outdoor'),
    ('Off-street parking', '', (845, 1530), 'outdoor')]),
  ('f1', 'First', (1095, 585, 1495, 1245), 280, [
    ('Balcony', '', (1230, 630), 'outdoor'), ('Bedroom', '5.55 × 4.96 m', (1282, 1080), 'bed'),
    ('Bathroom', '', (1260, 790), 'bath'), ('Landing', '', (1420, 760), 'hall')]),
  ('f2', 'Second', (1550, 675, 1940, 1255), 270, [
    ('Rear bedroom', '3.61 × 3.48 m', (1697, 820), 'bed'), ('Front bedroom', '4.81 × 3.52 m', (1697, 1068), 'bed'),
    ('Bathroom', '', (1860, 1090), 'bath'), ('Landing', '', (1850, 830), 'hall')]),
  ('f3', 'Third', (1985, 675, 2380, 1240), 250, [
    ('Bedroom', '4.72 × 4.58 m', (2172, 935), 'bed'), ('Terrace', '4.32 × 2.36 m', (2160, 1160), 'outdoor'),
    ('Shower room', '', (2300, 740), 'bath')]),
]
COLS = {'kitchen': (218, 201, 228), 'bed': (241, 208, 177), 'living': (219, 211, 202), 'bath': (212, 237, 252),
        'hall': (182, 181, 181), 'stair': (176, 176, 176), 'outdoor': (230, 235, 199), 'fixture': (255, 255, 255)}
tot = im.sum(axis=2)
wall = cv2.morphologyEx((tot < 60).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
walld = cv2.dilate(wall, np.ones((3, 3), np.uint8))
thin = (tot < 400).astype(np.uint8) & (1 - walld)

# --- strip the agent's lettering: clusters of glyph-sized components on a line
n, lab, st, _ = cv2.connectedComponentsWithStats((tot < 330).astype(np.uint8) & (1 - walld), 8)
ch = sorted([i for i in range(1, n) if 9 <= st[i, 3] <= 24 and st[i, 2] <= 26 and st[i, 4] > 12], key=lambda i: st[i, 0])
used = set()
for i in ch:
    if i in used: continue
    grp = [i]; used.add(i); changed = True
    while changed:
        changed = False
        x0 = min(st[j, 0] for j in grp); x1 = max(st[j, 0] + st[j, 2] for j in grp)
        y0 = min(st[j, 1] for j in grp); y1 = max(st[j, 1] + st[j, 3] for j in grp)
        for j in ch:
            if j not in used and st[j, 1] < y1 + 3 and st[j, 1] + st[j, 3] > y0 - 3 and st[j, 0] < x1 + 12 and st[j, 0] + st[j, 2] > x0 - 12:
                grp.append(j); used.add(j); changed = True
    x0 = min(st[j, 0] for j in grp); x1 = max(st[j, 0] + st[j, 2] for j in grp)
    y0 = min(st[j, 1] for j in grp); y1 = max(st[j, 1] + st[j, 3] for j in grp)
    if len(grp) >= 3 and not (x1 - x0 < 40 and y1 - y0 > 30):
        thin[y0 - 4:y1 + 4, x0 - 4:x1 + 4] = 0
for x0, y0, x1, y1 in [(725, 770, 825, 870), (1622, 806, 1682, 834), (1622, 1054, 1682, 1082)]:  # CH marker, stray feet marks
    thin[y0:y1, x0:x1] = 0
thin[1640:, :] = 0  # floor captions
# drop specks (dimension arrow tips)
n, lab, st, _ = cv2.connectedComponentsWithStats(thin, 8)
for i in range(1, n):
    if st[i, 2] < 7 and st[i, 3] < 7: thin[lab == i] = 0

def polys(mask, eps, minA, mode):
    cs, _ = cv2.findContours((mask * 255).astype(np.uint8), mode, cv2.CHAIN_APPROX_SIMPLE)
    out = []
    for c in cs:
        if mode != cv2.RETR_CCOMP and abs(cv2.contourArea(c)) < minA: continue
        a = cv2.approxPolyDP(c, eps, True).reshape(-1, 2)
        if len(a) >= 3: out.append([v for x, y in a for v in (int(round(x * S)), int(round(y * S)))])
    return out

def wall_groups(mask):
    cs, h = cv2.findContours((mask * 255).astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    conv = lambda c: [v for x, y in cv2.approxPolyDP(c, 1.0, True).reshape(-1, 2) for v in (int(round(x * S)), int(round(y * S)))]
    groups = []
    for i, c in enumerate(cs):
        if h[0][i][3] != -1 or abs(cv2.contourArea(c)) < 40: continue
        g = [conv(c)]
        for j, d in enumerate(cs):
            if h[0][j][3] == i and abs(cv2.contourArea(d)) >= 20: g.append(conv(d))
        groups.append(g)
    return groups

def gaps(w, t):
    L = 75; out = []
    for k in (np.ones((1, L), np.uint8), np.ones((L, 1), np.uint8)):
        c = cv2.morphologyEx(w, cv2.MORPH_CLOSE, k) & (1 - w)
        n, lab, st, _ = cv2.connectedComponentsWithStats(c, 4)
        for i in range(1, n):
            x, y, ww, hh, a = st[i]
            th, ln = min(ww, hh), max(ww, hh)
            if th < 4 or th > 26 or ln < 12 or ln > L or a < ww * hh * 0.6: continue
            win = t[y:y + hh, x:x + ww].sum() > ln * 1.2 and ln >= 25
            out.append([int(round(v * S)) for v in (x, y, ww, hh)] + [1 if win else 0])
    return out

def inside(poly, x, y):
    pts = np.array(poly).reshape(-1, 2).astype(np.float32)
    return cv2.pointPolygonTest(pts, (float(x), float(y)), False) >= 0

os.makedirs(os.path.join(ROOT, 'src', 'underlay'), exist_ok=True)
out = []
for fid, name, (x0, y0, x1, y1), ceil, rooms in FLOORS:
    sl = (slice(y0, y1), slice(x0, x1)); c = im[sl]
    fw = wall[sl]
    ys, xs = np.nonzero(fw)
    fl = {'id': fid, 'name': name, 'w': round((x1 - x0) * S), 'h': round((y1 - y0) * S), 'ceil': ceil,
          'origin': [round((x0 - 160) * S), round((y0 - FRONT) * S)],   # stacking offset (cm) relative to the shared facade
          'walls': wall_groups(fw), 'crop': [x0, y0], 'detail': polys(thin[sl], 0.6, 0, cv2.RETR_CCOMP),
          'gaps': gaps(fw, thin[sl]), 'areas': [], 'fixtures': [], 'labels': []}
    # left party wall alignment
    fl['origin'][0] = round(-(xs.min()) * S)
    for k, col in COLS.items():
        m = (np.abs(c - np.array(col)).sum(axis=2) <= 6).astype(np.uint8)
        if k == 'fixture':
            m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
            for p in polys(m, 1.0, 120, cv2.RETR_EXTERNAL):
                if max(p[1::2]) < (1640 - y0) * S: fl['fixtures'].append(p)
        else:
            m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
            for p in polys(m, 1.5, 300, cv2.RETR_EXTERNAL):
                fl['areas'].append({'k': 'hall' if k == 'stair' else k, 'p': p})
    for rn, dims, (lx, ly), kind in rooms:
        lx2, ly2 = round((lx - x0) * S), round((ly - y0) * S)
        idx = next((i for i, a in enumerate(fl['areas']) if inside(a['p'], lx2, ly2)), -1)
        fl['labels'].append({'n': rn, 'dims': dims, 'x': lx2, 'y': ly2, 'k': kind, 'area': idx})
    # underlay crop (greyscale webp, for "trace check")
    Image.fromarray(np.array(SRC)[sl]).convert('L').save(os.path.join(ROOT, 'src', 'underlay', fid + '.webp'), quality=72)
    out.append(fl)
json.dump(out, open(os.path.join(ROOT, 'src', 'plan-data.json'), 'w'), separators=(',', ':'))
for f in out:
    print(f['id'], f['w'], f['h'], f['origin'], len(f['walls']), len(f['detail']), len(f['fixtures']), [(l['n'], l['area']) for l in f['labels']])
