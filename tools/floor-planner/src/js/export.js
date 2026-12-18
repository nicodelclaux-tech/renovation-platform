/* ---------------------------------------------------------------------------
 * Export and import.
 * Inside Claude the page saves files through the `downloads` capability;
 * opened as a plain file it uses an ordinary browser download.
 * ------------------------------------------------------------------------- */

const IN_FRAME = (() => { try { return window.self !== window.top; } catch { return true; } })();
let DOWNLOADS = null;
try { Promise.resolve(window.claude?.use?.('downloads')).then(d => { if (d && typeof d.save === 'function') DOWNLOADS = d; }).catch(() => { }); } catch { }
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const baseName = () => slug(S.project.name) + '-' + slug(layout().name);

async function saveFile(name, data) {
  const blob = data instanceof Blob ? data : new Blob([data]);
  if (DOWNLOADS) {
    try { await DOWNLOADS.save({ filename: name, data: blob }); toast('Saved ' + name); return; }
    catch (e) {
      if (e && e.code === 'declined') { toast('Download cancelled'); return; }
      if (e && e.code === 'rate_limited') { toast('Another download is waiting – try again in a moment'); return; }
      if (e && e.code === 'rejected_extension' && /\.glb$/.test(name)) { return saveFile(name.replace(/\.glb$/, '.zip'), await zipStore([[name, new Uint8Array(await blob.arrayBuffer())]])); }
      if (e && e.code === 'host_unavailable') { toast('Open the planner in a browser on a computer to save files'); return; }
      toast('Couldn\'t save the file'); return;
    }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  toast(IN_FRAME && !DOWNLOADS ? 'If nothing downloaded, open the planner in its own tab' : 'Downloaded ' + name);
}

const FOOTNOTE = 'Redrawn from the letting agent\'s plan (not to scale)';

/* ---------- standalone plan SVG (always light palette) ---------- */
function floorSVG(f, o = {}) {
  const F = PLAN[f], b = contentBox(F), pad = 40, foot = o.titleBlock === false ? 0 : 150, pre = o.idPrefix || '';
  const x0 = b[0] - pad, y0 = b[1] - pad, w = b[2] + pad * 2, h = b[3] + pad * 2 + foot;
  const items = layout().items.filter(i => i.f === f).sort((a, b) => (isRug(b) - isRug(a)) || (a.h - b.h));
  const P = PAL.light, px = t => pre ? t.replace(/url\(#/g, `url(#${pre}`) : t;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${Math.round(w * (o.scale || 1))}" height="${Math.round(h * (o.scale || 1))}" font-family="Manrope, Helvetica, Arial, sans-serif">`;
  s += `<style>${planCss(P, pre)}</style><defs>${planDefs(pre)}</defs>`;
  s += px(floorMarkup(F, { grid: false }));
  s += `<g class="items">${px(items.map(it => itemMarkup(it)).join(''))}</g>`;
  // as on screen: room labels move off the note pins (drawn unscaled), and item labels, largest
  // piece first, show only where they clear the pins, the room labels and each other
  const notes = o.notes === false ? [] : layout().notes.filter(n => n.f === f);
  const rooms = roomLabels(F, 1.7, P.paper, notes.map(n => pinBox(n, 1)));
  const taken = rooms.taken, IL = '700 10px Manrope,system-ui,sans-serif';
  for (const it of items.filter(it => !isRug(it) && Math.min(it.w, it.d) >= 30).sort((a, b) => b.w * b.d - a.w * a.d)) {
    const c = it.color || def(it.ref).color, light = luma(c) > 0.55, name = itemName(it), max = Math.max(it.w, it.d) / 6.5;
    const t = name.length > max ? name.slice(0, max) + '…' : name, box = labelBox(t, IL, Number(it.x), Number(it.y) + 3, 1);
    if (taken.some(b => boxesHit(b, box))) continue;
    taken.push(box);
    s += `<text class="il" x="${Number(it.x)}" y="${Number(it.y) + 3}" style="font-size:10px;fill:${light ? '#15181c' : '#fff'};stroke:${light ? 'rgba(255,255,255,.8)' : 'rgba(0,0,0,.5)'};stroke-width:2.2px">${esc(t)}</text>`;
  }
  s += `<g class="roomlabels">${rooms.svg}</g>`;
  notes.forEach((n, i) => {
    const col = NOTE_COLOURS[n.kind] || NOTE_COLOURS.note;
    s += `<g class="pin" transform="translate(${Number(n.x)} ${Number(n.y)})"><path d="M0 0C-9-11-12-15-12-21A12 12 0 1 1 12-21C12-15 9-11 0 0Z" fill="${esc(col)}" stroke="#fff" stroke-width="2"/><text x="0" y="-17" text-anchor="middle" fill="#fff" style="font:800 11px Manrope,Helvetica,sans-serif">${i + 1}</text></g>`;
  });
  for (const m of layout().measures.filter(m => m.f === f)) {
    const len = Math.hypot(m.x2 - m.x1, m.y2 - m.y1), mx = (m.x1 + m.x2) / 2, my = (m.y1 + m.y2) / 2;
    s += `<line x1="${Number(m.x1)}" y1="${Number(m.y1)}" x2="${Number(m.x2)}" y2="${Number(m.y2)}" stroke="#101418" stroke-width="1.5"/><rect x="${mx - 26}" y="${my - 9}" width="52" height="18" rx="4" fill="#ffd84a"/><text x="${mx}" y="${my + 4}" text-anchor="middle" style="font:800 11px Manrope,Helvetica,sans-serif" fill="#101418">${(len / 100).toFixed(2)} m</text>`;
  }
  if (foot) {
    const ty = b[1] + b[3] + pad + 20, fx = x0 + 20, fs = 'font:500 13px Manrope,Helvetica,sans-serif';
    s += `<line x1="${fx}" x2="${x0 + w - 20}" y1="${ty}" y2="${ty}" stroke="#101418" stroke-width="2"/>`;
    s += `<text x="${fx}" y="${ty + 32}" style="font:800 22px Manrope,Helvetica,sans-serif" fill="#101418">${esc(S.project.name)} · ${esc(F.name)} floor</text>`;
    s += `<text class="footnote" x="${fx}" y="${ty + 54}" style="${fs}" fill="#5d6670">${esc(layout().name)} · ${items.length} pieces · ${today()}</text>`;
    s += `<text class="footnote" x="${fx}" y="${ty + 72}" style="${fs}" fill="#5d6670">${esc(FOOTNOTE)}</text>`;
    s += `<g class="scalebar" transform="translate(${fx} ${ty + 92})"><rect width="100" height="8" fill="#101418"/><rect x="100" width="100" height="8" fill="#fff" stroke="#101418"/><text y="26" style="font:600 11px Manrope,Helvetica,sans-serif">0</text><text x="100" y="26" text-anchor="middle" style="font:600 11px Manrope,Helvetica,sans-serif">1 m</text><text x="200" y="26" text-anchor="end" style="font:600 11px Manrope,Helvetica,sans-serif">2 m</text></g>`;
  }
  return s + '</svg>';
}

function svgToCanvas(svg, scale) {
  return new Promise((res, rej) => {
    const vb = /viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg);
    const w = Math.round(+vb[3] * scale), h = Math.round(+vb[4] * scale);
    const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h); res(c); };
    img.onerror = rej;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(/width="[\d.]+" height="[\d.]+"/, `width="${w}" height="${h}"`));
  });
}
const canvasBlob = (c, type = 'image/png', q) => new Promise(r => c.toBlob(r, type, q));

async function exportPNG() {
  const svg = floorSVG(S.view.floor);
  const vb = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(svg);
  const c = await svgToCanvas(svg, Math.min(3, 4200 / Math.max(+vb[1], +vb[2])));
  saveFile(`${baseName()}-${slug(PLAN[S.view.floor].name)}.png`, await canvasBlob(c));
}
function exportSVG() { saveFile(`${baseName()}-${slug(PLAN[S.view.floor].name)}.svg`, new Blob([floorSVG(S.view.floor)], { type: 'image/svg+xml' })); }

/* ---------- PDF: one A3 portrait page per floor, plus continuation pages for a long schedule ---------- */
let lastPdfPages = [];   // per page: {title, rows (piece names), notes (note numbers)}; read by the tests
async function exportPDF() {
  toast('Building PDF…');
  const PW = 1684, PH = 2384, pages = [], log = [], yMax = PH - 110;
  const head = (g, title, sub) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PH);
    g.fillStyle = '#ffd84a'; g.fillRect(0, 0, PW, 14);
    g.fillStyle = '#101418'; g.font = '800 46px Manrope, Helvetica, Arial, sans-serif'; g.fillText(title, 90, 120);
    g.fillStyle = '#5d6670'; g.font = '500 24px Manrope, Helvetica, Arial, sans-serif'; g.fillText(sub, 90, 162);
    g.fillStyle = '#d4d6d1'; g.fillRect(90, 190, PW - 180, 2);
    g.fillStyle = '#8a929b'; g.font = '500 18px Manrope, Helvetica, Arial, sans-serif';
    g.fillText(`${S.project.name} · ${layout().name} · ${today()} · ${FOOTNOTE}; check critical sizes on site.`, 90, PH - 60);
  };
  /* Draws as much of the queue (pieces, then notes) as fits between y and yMax; whatever is left stays queued. */
  const schedule = (g, q, x, y, colW, entry, first) => {
    if (first) { g.fillStyle = '#101418'; g.font = '800 26px Manrope, Helvetica, sans-serif'; g.fillText('Schedule', x, y); y += 40; }
    let noteHead = false;
    while (q.length) {
      const e = q[0];
      if (e.it) {
        if (y + 58 > yMax) break;
        const it = e.it, iss = fitIssues(it);
        g.fillStyle = it.color || def(it.ref).color; g.fillRect(x, y - 15, 16, 16); g.strokeStyle = '#101418'; g.lineWidth = 1; g.strokeRect(x, y - 15, 16, 16);
        g.fillStyle = '#101418'; g.font = '700 19px Manrope, Helvetica, sans-serif'; g.fillText(fitText(g, itemName(it), colW - 30), x + 28, y);
        g.fillStyle = iss.length ? '#c8402f' : '#5d6670'; g.font = '500 16px Manrope, Helvetica, sans-serif';
        g.fillText(fitText(g, `${it.w} × ${it.d} cm · ${STATUS.find(s => s[0] === it.status)?.[1] || ''}${it.price ? ' · £' + it.price : ''}${iss.length ? ' · ' + iss[0].t : ''}`, colW - 30), x + 28, y + 24);
        entry.rows.push(itemName(it)); y += 58; q.shift();
      } else {
        if (!noteHead) { if (y + 20 + 36 + 24 > yMax) break; noteHead = true; y += 20; g.fillStyle = '#101418'; g.font = '800 26px Manrope, Helvetica, sans-serif'; g.fillText('Notes', x, y); y += 36; }
        g.font = '500 17px Manrope, Helvetica, sans-serif'; g.fillStyle = '#2c333a';
        if (!e.lines) e.lines = wrapText(g, `${e.i}. ${e.n.text || ''}`, colW);
        if (y + 24 > yMax) break;
        while (e.lines.length && y + 24 <= yMax) { g.fillText(e.lines.shift(), x, y); y += 24; }
        if (e.lines.length) break;
        entry.notes.push(e.i); y += 10; q.shift();
      }
    }
  };
  for (let f = 0; f < PLAN.length; f++) {
    const items = layout().items.filter(i => i.f === f), name = `${PLAN[f].name} floor`;
    const q = items.map(it => ({ it })).concat(layout().notes.filter(n => n.f === f).map((n, i) => ({ n, i: i + 1 })));
    const c = document.createElement('canvas'); c.width = PW; c.height = PH; const g = c.getContext('2d');
    head(g, name, `${items.length} pieces · ${PLAN[f].labels.filter(l => l.dims).map(l => `${l.n} ${l.dims}`).join(' · ')}`);
    const svg = floorSVG(f, { titleBlock: false });
    const vb = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(svg);
    const areaW = PW * 0.6, areaH = PH - 360, sc = Math.min(areaW / +vb[1], areaH / +vb[2]);
    const pc = await svgToCanvas(svg, sc * 1.4);
    const dw = +vb[1] * sc, dh = +vb[2] * sc;
    g.drawImage(pc, 90 + (areaW - dw) / 2, 230 + (areaH - dh) / 2, dw, dh);
    // scale bar
    g.fillStyle = '#101418'; g.fillRect(90, PH - 130, 100 * sc, 8); g.font = '600 18px Manrope, Helvetica, sans-serif'; g.fillText('1 m', 90 + 100 * sc + 10, PH - 120);
    let entry = { title: name, rows: [], notes: [] };
    schedule(g, q, 90 + areaW + 50, 250, PW - (90 + areaW + 50) - 90, entry, true);
    pages.push(c); log.push(entry);
    // what did not fit goes on continuation pages, full width
    while (q.length) {
      const c2 = document.createElement('canvas'); c2.width = PW; c2.height = PH; const g2 = c2.getContext('2d');
      head(g2, `${name} (continued)`, 'Furniture schedule and notes');
      entry = { title: `${name} (continued)`, rows: [], notes: [] };
      schedule(g2, q, 90, 250, PW - 180, entry, false);
      pages.push(c2); log.push(entry);
    }
  }
  lastPdfPages = log;
  const jpgs = [];
  for (const c of pages) jpgs.push(new Uint8Array(await (await canvasBlob(c, 'image/jpeg', 0.9)).arrayBuffer()));
  saveFile(`${baseName()}.pdf`, new Blob([makePDF(jpgs, PW, PH)], { type: 'application/pdf' }));
}
function fitText(g, t, w) { if (g.measureText(t).width <= w) return t; while (t.length > 3 && g.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; }
function wrapText(g, t, w) { const out = []; let line = ''; for (const word of t.split(/\s+/)) { const tryL = line ? line + ' ' + word : word; if (g.measureText(tryL).width > w && line) { out.push(line); line = word; } else line = tryL; } if (line) out.push(line); return out; }

/* Minimal PDF writer: one full-page JPEG per A3 page. */
function makePDF(jpgs, pw, ph) {
  const W = 841.89, Hh = 1190.55; // A3 in points
  const enc = new TextEncoder(), parts = [], offsets = [];
  let len = 0;
  const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offsets[n] = len; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = jpgs.length, kids = [];
  for (let i = 0; i < n; i++) kids.push(`${3 + i * 3} 0 R`);
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${n} >>`));
  jpgs.forEach((j, i) => {
    const p = 3 + i * 3, c = p + 1, im = p + 2;
    obj(p, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${Hh}] /Resources << /XObject << /Im${i} ${im} 0 R >> >> /Contents ${c} 0 R >>`));
    const stream = `q ${W} 0 0 ${Hh} 0 0 cm /Im${i} Do Q`;
    obj(c, () => push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`));
    obj(im, () => { push(`<< /Type /XObject /Subtype /Image /Width ${pw} /Height ${ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.length} >>\nstream\n`); push(j); push('\nendstream'); });
  });
  const total = 3 + n * 3, xref = len;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let i = 1; i < total; i++) push(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

/* ---------- CSV / JSON ---------- */
function exportCSV() {
  // text cells starting with a formula trigger get a leading ' so spreadsheets show them as text; numbers stay numeric
  const q = v => {
    let t = String(v ?? '');
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(t)) t = "'" + t;
    return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  const rows = [['Layout', 'Floor', 'Room', 'Piece', 'Source', 'Width cm', 'Depth cm', 'Height cm', 'Status', 'Price GBP', 'Link', 'Notes', 'Fit issues']];
  for (const it of layout().items) {
    const D = def(it.ref), room = roomAt(it.f, it.x, it.y);
    rows.push([layout().name, PLAN[it.f].name, room ? room.n : '', itemName(it), it.measured ? 'Measured' : D.q || 'Library', it.w, it.d, it.h, STATUS.find(s => s[0] === it.status)?.[1] || '', it.price, it.link, it.notes, fitIssues(it).map(i => i.t).join('; ')]);
  }
  for (const d of DEFS.values()) if (d.own) { const left = d.qty - placedCount(d.id); for (let i = 0; i < left; i++) rows.push([layout().name, 'Not placed', '', d.name, d.q, d.w, d.d, d.h, 'Owned', '', '', d.hint || '', '']); }
  saveFile(`${baseName()}.csv`, new Blob(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' }));
}
function exportJSON() { saveFile(`${slug(S.project.name)}-project-${today()}.json`, new Blob([JSON.stringify(S.project, null, 1)], { type: 'application/json' })); }

/* ---------- 3D ---------- */
/* What the 3D view shows (its scope and floor), rendered offscreen at a fixed size and framed to fit.
 * The app's mode, camera and canvas are left as they were. */
async function export3dPNG(w = 1920, h = 1080) {
  init3d(); sync3d();
  await Promise.all(rugsReady(V3.furniture));
  const r = V3.renderer, cam = V3.camera.clone();
  cam.aspect = w / h;
  // keep the user's orbit angle when there is one; otherwise the default view
  fitCamera(cam, shownBox(), V3.framed && !V3.walk ? V3.camera.position.clone().sub(V3.controls.target) : undefined);
  const size = r.getSize(new THREE.Vector2()), pr = r.getPixelRatio(), sel = V3.selBox;
  if (sel) sel.visible = false;
  let blob;
  try {
    r.setPixelRatio(1); r.setSize(w, h, false); r.render(V3.scene, cam);
    blob = canvasBlob(r.domElement); // the bitmap is copied now, before the size is restored
  } finally {
    r.setPixelRatio(pr); r.setSize(size.x, size.y, false);
    if (sel) sel.visible = true;
    V3.needRender = true;
  }
  saveFile(`${baseName()}-3d.png`, await blob);
}
const rugsReady = g => { const out = []; g.traverse(o => { for (const m of [].concat(o.material || [])) if (m.userData.ready) out.push(m.userData.ready); }); return out; };
/* Every floor at its real level with full-height walls, whatever the 3D view shows. */
async function exportGLB() {
  const root = exportScene();
  await Promise.all(rugsReady(root));
  const done = () => disposeExport(root);
  new THREE.GLTFExporter().parse(root, buf => { done(); saveFile(`${baseName()}-house.glb`, new Blob([buf], { type: 'model/gltf-binary' })); }, err => { done(); toast('3D export failed: ' + (err && err.message || err)); }, { binary: true });
}

/* Store-only ZIP (used when a host refuses .glb). */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
async function zipStore(files) {
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  for (const [name, data] of files) {
    const nb = enc.encode(name), crc = crc32(data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nb.length, true);
    parts.push(h.buffer, nb, data);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
    central.push(c.buffer, nb); off += 30 + nb.length + data.length;
  }
  const csize = central.reduce((a, b) => a + (b.byteLength ?? b.length), 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, e.buffer], { type: 'application/zip' });
}

/* ---------- share code ---------- */
async function makeCode() {
  const bytes = new TextEncoder().encode(JSON.stringify({ ...S.project, layouts: [layout()] }));
  let out = bytes, tag = 'SRP0.';
  if (window.CompressionStream) { out = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); tag = 'SRP1.'; }
  let s = ''; for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode(...out.subarray(i, i + 0x8000));
  return tag + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function readCode(code) {
  code = code.trim(); const tag = code.slice(0, 5), b64 = code.slice(5).replace(/-/g, '+').replace(/_/g, '/');
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const raw = tag === 'SRP1.' ? new Uint8Array(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : bin;
  return JSON.parse(new TextDecoder().decode(raw));
}
async function shareDialog() {
  const code = await makeCode();
  openModal('Share this layout', `<p class="intro">Copy this code and send it. Whoever pastes it into <b>Export → Paste a share code</b> gets “${esc(layout().name)}” as a new layout, with nothing uploaded anywhere.</p>
    <textarea class="codebox" id="codeOut" readonly>${esc(code)}</textarea><div class="mfoot"><button class="btn primary" type="button" id="copyCode">Copy code</button></div>`);
  $('copyCode').onclick = async () => { try { await navigator.clipboard.writeText(code); toast('Code copied'); } catch { $('codeOut').select(); toast('Select the code and copy it'); } };
}
function pasteDialog() {
  openModal('Paste a share code', `<textarea class="codebox" id="codeIn" placeholder="SRP1.…" autofocus></textarea><div class="mfoot"><button class="btn" type="button" data-m="0">Cancel</button><button class="btn primary" type="button" id="codeGo">Add layout</button></div>`, 'narrow');
  $('codeGo').onclick = async () => {
    try { const res = normalise(await readCode($('codeIn').value)); if (!res) throw 0; closeModal(); mergeLayouts(res.project); repairedToast(res); }
    catch { toast('That code could not be read'); }
  };
}
function mergeLayouts(p) {
  change('Import layout', () => {
    // incoming custom pieces always get fresh ids so a local definition is never shadowed
    const remap = new Map();
    for (const c of p.custom || []) { const n = uid('c:'); remap.set(c.id, n); S.project.custom.push({ ...JSON.parse(JSON.stringify(c)), id: n }); }
    for (const l of p.layouts) {
      const c = JSON.parse(JSON.stringify(l)); c.id = uid('L'); c.name = suffixName(l.name, ' (imported)');
      for (const i of c.items) if (remap.has(i.ref)) i.ref = remap.get(i.ref);
      S.project.layouts.push(c); S.project.active = c.id;
    }
    S.sel.clear();
  });
  toast('Imported ' + layout().name);
}
function repairedToast(res) { if (res.repaired) toast(`Some damaged entries were repaired (${res.repaired})`); }
async function importFile(file) {
  try {
    const p = JSON.parse(await file.text());
    if (p && p.version === 1 && Array.isArray(p.pieces)) { const items = migrateLegacy(p.pieces); change('Import layout', () => { S.project.layouts.push({ id: uid('L'), name: suffixName(p.name || 'Imported', ' (v1)'), items, notes: [], measures: [] }); S.project.active = S.project.layouts[S.project.layouts.length - 1].id; }); toast('Imported version 1 layout'); return; }
    const res = normalise(p); if (!res) throw 0;
    const q = res.project;
    const choice = await choiceDialog('Open this project?', `“${q.name}” has ${q.layouts.length} ${q.layouts.length === 1 ? 'layout' : 'layouts'}. Replace everything in your project with it, or add its layouts alongside yours?`, [['add', 'Add as new layouts'], ['replace', 'Replace my project', true]]);
    if (choice === 'replace') { change('Open project', () => { S.project = q; S.sel.clear(); }); afterHistory(); renderAll(); }
    else if (choice === 'add') mergeLayouts(q);
    else return;
    repairedToast(res);
  } catch { toast('That file is not a planner project'); }
}

/* ---------- print (standalone file only) ---------- */
function printSheetHtml() {
  return PLAN.map((F, f) => `<section><h1>${esc(S.project.name)} · ${esc(F.name)} floor</h1><p>${esc(layout().name)} · ${today()}</p>${floorSVG(f, { titleBlock: false, idPrefix: `pr${f}-` }).replace(/<style>[\s\S]*?<\/style>/, m => m.replace(/(^|})\./g, '$1.printsheet .'))}</section>`).join('');
}
function printPlans() { $('printSheet').innerHTML = printSheetHtml(); window.print(); }

function exportDialog() {
  const card = (id, t, s, tag) => `<button class="excard" type="button" data-ex="${id}">${tag ? `<em>${tag}</em>` : ''}<b>${t}</b><span>${s}</span></button>`;
  const fl = PLAN[S.view.floor].name.toLowerCase();
  openModal('Export, share and import', `
    <div class="exsec">Drawings</div><div class="exgrid">
      ${card('pdf', 'All floors as PDF', 'A3 pages with each plan, a furniture schedule and your notes.', 'Best for sharing')}
      ${card('png', `This floor as an image`, `High-resolution PNG of the ${fl} floor with a title block and scale bar.`)}
      ${card('svg', 'This floor as SVG', 'Vector drawing you can open in Figma, Illustrator or a browser.')}
      ${IN_FRAME ? '' : card('print', 'Print', 'Every floor on its own page, from the browser print dialog.')}
    </div>
    <div class="exsec">3D</div><div class="exgrid">
      ${card('glb', '3D model (GLB)', 'Every floor with full-height walls, joinery and furniture, for Blender, SketchUp or AR viewers.')}
      ${card('shot', '3D snapshot', '1920 × 1080 PNG of what the 3D view shows, framed to fit.')}
    </div>
    <div class="exsec">Data</div><div class="exgrid">
      ${card('csv', 'Furniture list (CSV)', 'Every piece with room, size, status, price and fit issues, for a spreadsheet.')}
      ${card('json', 'Project file', 'Everything: all layouts, notes, measurements and custom pieces.')}
      ${card('share', 'Share code', 'A short text code for this layout. No upload, no account.')}
    </div>
    <div class="exsec">Bring in</div><div class="exgrid">
      ${card('open', 'Open a project file', 'Load a project or a version-1 layout file.')}
      ${card('paste', 'Paste a share code', 'Add a layout someone sent you.')}
      ${card('reset', 'Start again', 'Reset to the original move-in proposal. Undo is available.')}
    </div>`, 'wide');
  $('modalBody').onclick = e => {
    const b = e.target.closest('[data-ex]'); if (!b) return;
    const k = b.dataset.ex;
    if (!['share', 'paste', 'open', 'reset'].includes(k)) closeModal();
    ({ pdf: exportPDF, png: exportPNG, svg: exportSVG, print: printPlans, glb: exportGLB, shot: export3dPNG, csv: exportCSV, json: exportJSON, share: shareDialog, paste: pasteDialog, open: () => { closeModal(); $('fileIn').click(); }, reset: () => { closeModal(); resetProject(); } })[k]();
  };
}
