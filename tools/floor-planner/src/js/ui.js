/* ---------------------------------------------------------------------------
 * Panels, inspector, menus, dialogs and keyboard.
 * ------------------------------------------------------------------------- */

const LIB = { tab: 'mine', cat: 'all', filter: 'all', q: '' };
const STATUS = [['owned', 'Owned'], ['buy', 'To buy'], ['consider', 'Considering']];
const SWATCHES = ['#eadfca', '#c9b8a0', '#8a949c', '#5d6b78', '#2f3033', '#a47b52', '#7a5a3c', '#d8d5ce', '#6f7f73', '#b3603a', '#c9a98a', '#3d6e9e'];
const NOTE_KINDS = [['keep', 'Keep'], ['compromise', 'Compromise'], ['unplaced', 'Unplaced'], ['note', 'Note']];
/* A price is empty or a number >= 0, kept as a string like the field. */
const cleanPrice = v => { const n = parseFloat(v); return Number.isFinite(n) ? String(Math.max(0, n)) : ''; };
const money = v => '£' + Math.round(v).toLocaleString('en-GB');

/* A pinned note left empty is dropped once it is no longer selected. Its add step goes with it
 * (or, if that step is not the latest, nothing is recorded), so it never costs an undo step. */
let lastNote = null;
function dropEmptyNote() {
  const id = lastNote; lastNote = S.selNote;
  if (!id || id === S.selNote) return;
  const l = layout(), n = l.notes.find(x => x.id === id);
  if (!n || (n.text || '').trim()) return;
  l.notes = l.notes.filter(x => x.id !== id);
  const strip = s => { const p = JSON.parse(s); for (const L of p.layouts) L.notes = L.notes.filter(x => x.id !== id); return JSON.stringify(p); };
  if (H.pending != null) H.pending = strip(H.pending);
  const top = H.undo[H.undo.length - 1];
  if (top && top.label === 'Add note' && top.s === (H.pending != null ? H.pending : snapshot())) H.undo.pop();
  save();
}
function renderAll() {
  dropEmptyNote();
  renderFloors(); renderPlan(); renderInspector(); renderLibrary(); updateHistoryButtons(); updateStatus();
  if (V3.ready) { mark3d(false); }
  $('layoutName').textContent = layout().name;
  $('layoutBtn').setAttribute('aria-label', 'Layouts: ' + layout().name); $('layoutBtn').title = 'Layouts: ' + layout().name;
  if (document.activeElement !== $('projName')) $('projName').value = S.project.name;
  $('appTitle').textContent = S.project.name;
  document.title = S.project.name + ' · Furniture planner';
}

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  $('toasts').append(t); setTimeout(() => t.remove(), 2600);
  placeToasts();
}
/* A scroller shows a fade at each edge with more content beyond it (.fade-s start, .fade-e end);
 * the More menu scrolls down, the others sideways. */
function syncFade(el) {
  const v = el.classList.contains('more');
  const pos = v ? el.scrollTop : el.scrollLeft, size = v ? el.clientHeight : el.clientWidth, all = v ? el.scrollHeight : el.scrollWidth;
  el.classList.toggle('fade-s', pos > 1); el.classList.toggle('fade-e', pos + size < all - 1);
}
function bindFade(el) {
  el.addEventListener('scroll', () => syncFade(el), { passive: true });
  const ro = new ResizeObserver(() => syncFade(el)); ro.observe(el);
  for (const c of el.children) ro.observe(c);
}
/* While a dialog is open the toasts sit just above it (only the newest if the room runs out),
 * never over it; otherwise they go back to their place above the status bar. */
function placeToasts() {
  const box = $('toasts'), m = $('modal');
  if (m.hidden) { box.style.top = ''; box.style.bottom = ''; return; }
  const r = m.getBoundingClientRect(), gap = 8, room = () => box.offsetHeight + 2 * gap;
  while (box.children.length > 1 && room() > Math.max(r.top, innerHeight - r.bottom)) box.firstElementChild.remove();
  box.style.bottom = 'auto';
  box.style.top = (r.top >= room() || r.top >= innerHeight - r.bottom ? Math.max(gap, r.top - gap - box.offsetHeight) : r.bottom + gap) + 'px';
}
function setSaveState(s) {
  const el = $('saveState'); el.className = 'save ' + s;
  el.textContent = s === 'saving' ? 'Saving…' : s === 'local' ? 'Not saved – export to keep' : 'Saved in this browser';
}
function updateHistoryButtons() {
  $('undoBtn').disabled = !H.undo.length; $('redoBtn').disabled = !H.redo.length;
  $('undoBtn').title = H.undo.length ? `Undo ${H.undo[H.undo.length - 1].label.toLowerCase()} (Ctrl/⌘ Z)` : 'Nothing to undo';
}
function updateWarnings(items) {
  const n = allIssues(items).length, b = $('warnBtn');
  b.classList.toggle('ok', !n);
  $('warnText').textContent = n ? `${n} fit ${n === 1 ? 'issue' : 'issues'} on this floor` : 'No fit issues on this floor';
}
function updateStatus() {
  const sel = selectedItems();
  $('selInfo').textContent = sel.length === 1 ? `${itemName(sel[0])} · ${sel[0].w} × ${sel[0].d} cm` : sel.length ? `${sel.length} pieces selected` : `${floorItems().length} pieces on ${PLAN[S.view.floor].name.toLowerCase()} floor`;
}

/* ---------- floors / modes ---------- */
function renderFloors() {
  const nav = $('floors');
  if (!nav.children.length) PLAN.forEach((F, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.floor = i;
    b.innerHTML = `${esc(FLOOR_SHORT[i])}<small class="fl-long"> ${esc(i === 0 ? 'Lower gr.' : F.name)}</small>`;
    b.title = F.name + ' floor (' + (i + 1) + ')'; b.setAttribute('aria-label', F.name + ' floor');
    b.onclick = () => setFloor(i); nav.append(b);
  });
  for (const b of nav.children) b.setAttribute('aria-pressed', String(+b.dataset.floor === S.view.floor));
}
function setFloor(i) {
  if (i === S.view.floor || !PLAN[i]) return;
  S.view.floor = i; S.sel.clear(); S.selNote = null; S.selMeasure = null; baseKey = '';
  if (cams[i]) { cam = { ...cams[i] }; applyCam(); } else fitView();
  if (V3.ready) { mark3d(true); if (V3.walk) setWalk(false); }
  renderAll();
  autoFrame3d();
  $('wallColor').value = (S.project.settings.walls || {})[PLAN[i].id] || '#efebe4';
}
/* After S.project was replaced (undo/redo, Open project, reset): settings outside the plan (wall
 * colours) may differ, and a restored empty note is selected again so it is dropped once left. */
function afterHistory() {
  $('wallColor').value = (S.project.settings.walls || {})[PLAN[S.view.floor].id] || '#efebe4';
  clearMats();
  if (V3.ready) mark3d(true);
  const empty = layout().notes.find(n => n.id !== S.selNote && !(n.text || '').trim());
  if (empty) {
    if (empty.f !== S.view.floor) setFloor(empty.f);
    S.selNote = empty.id; S.sel.clear(); S.selMeasure = null;
  }
}
function setMode(m) {
  S.view.mode = m;
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
  $('planPane').hidden = m === '3d'; $('pane3d').hidden = m === '2d';
  $('stage').classList.toggle('split', m === 'split');
  show3d(m !== '2d');
  if (m !== '3d') requestAnimationFrame(() => { const r = $('plan').getBoundingClientRect(); svgW = r.width; svgH = r.height; fitView(); });
}
function setTool(t) {
  S.view.tool = t;
  for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === t));
  $('planPane').className = 'pane plan-pane tool-' + t;
}
function setToggle(k, v) {
  S.view[k] = v ?? !S.view[k];
  for (const b of document.querySelectorAll('[data-toggle]')) b.setAttribute('aria-pressed', String(!!S.view[b.dataset.toggle]));
  $('underlayCtl').hidden = !S.view.underlay;
  try { localStorage.setItem(STORE_KEY + ':view', JSON.stringify({ grid: S.view.grid, snap: S.view.snap, clearances: S.view.clearances, dims: S.view.dims, labels: S.view.labels, underlayOpacity: S.view.underlayOpacity })); } catch { }
  baseKey = ''; renderPlan(); renderInspector();
}

/* ---------- library ---------- */
function placedCount(ref) { let n = 0; for (const l of [layout()]) for (const i of l.items) if (i.ref === ref) n++; return n; }
function renderLibrary() {
  for (const b of document.querySelectorAll('[data-lib]')) { b.setAttribute('aria-selected', String(b.dataset.lib === LIB.tab)); b.tabIndex = b.dataset.lib === LIB.tab ? 0 : -1; }
  const chips = LIB.tab === 'mine'
    ? [['all', 'All'], ['unplaced', 'Not placed'], ['check', 'Needs measuring'], ['rugs', 'Rugs']]
    : [['all', 'All'], ...CATEGORIES, ...(S.project.custom.length ? [['custom', 'Custom']] : [])];
  const cur = LIB.tab === 'mine' ? LIB.filter : LIB.cat;
  $('libChips').innerHTML = chips.map(([k, n]) => `<button type="button" class="chip${k === cur ? ' on' : ''}" data-chip="${esc(k)}" aria-pressed="${k === cur}">${esc(n)}</button>`).join('');
  const q = LIB.q.trim().toLowerCase();
  let defs = [...DEFS.values()].filter(d => LIB.tab === 'mine' ? d.own : !d.own).concat(LIB.tab === 'catalogue' ? S.project.custom : []);
  if (q) defs = defs.filter(d => (d.name + ' ' + d.cat + ' ' + d.shape).toLowerCase().includes(q));
  if (LIB.tab === 'mine') {
    if (LIB.filter === 'unplaced') defs = defs.filter(d => d.qty - placedCount(d.id) > 0);
    if (LIB.filter === 'check') defs = defs.filter(d => SOURCE_INFO[d.q] && SOURCE_INFO[d.q][0] !== 'verified');
    if (LIB.filter === 'rugs') defs = defs.filter(d => d.cat === 'rugs');
  } else if (LIB.cat === 'custom') defs = S.project.custom;
  else if (LIB.cat !== 'all') defs = defs.filter(d => d.cat === LIB.cat);
  const card = d => {
    const left = d.own ? d.qty - placedCount(d.id) : null;
    const si = d.own && SOURCE_INFO[d.q];
    const src = si ? `<span class="badge ${esc(si[0])}" title="${esc(si[1])}">${esc(si[2])}</span>` : '';
    return `<div class="card${left === 0 ? ' spent' : ''}" draggable="true" data-ref="${esc(d.id)}" tabindex="0" role="button" aria-label="Add ${esc(d.name)}">` +
      `<div class="thumb">${iconThumb(d)}</div><div><div class="cname">${esc(d.name)}</div><div class="cmeta">${Number(d.w)} × ${Number(d.d)} cm ${src}</div></div>` +
      (d.own ? `<span class="qty${left ? '' : ' zero'}" title="${Math.max(0, left)} of ${Number(d.qty)} not yet placed in this layout">${Math.max(0, left)} left</span>` : '') + '</div>';
  };
  let html = '';
  if (!defs.length) html = `<div class="empty">Nothing matches “${esc(LIB.q)}”.</div>`;
  else if (LIB.tab === 'catalogue' && LIB.cat === 'all' && !q) {
    for (const [k, n] of CATEGORIES) { const g = defs.filter(d => d.cat === k); if (g.length) html += `<div class="libgroup">${esc(n)}</div>` + g.map(card).join(''); }
    if (S.project.custom.length) html += '<div class="libgroup">Custom</div>' + S.project.custom.map(card).join('');
  } else html = defs.map(card).join('');
  const list = $('libList'), had = list.contains(document.activeElement) ? document.activeElement.dataset.ref : null;
  list.innerHTML = html;
  if (had) { const c = [...list.querySelectorAll('[data-ref]')].find(x => x.dataset.ref === had); if (c) c.focus(); }
}
/* The indoor room with the biggest floor area (label position = its centre). */
function largestRoom(f) {
  const F = PLAN[f], areaOf = l => { const p = F.areas[l.area].p; let a = 0; for (let i = 0, n = p.length; i < n; i += 2) { const j = (i + 2) % n; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } return Math.abs(a) / 2; };
  const rooms = F.labels.filter(l => l.k !== 'outdoor' && l.area >= 0 && F.areas[l.area]);
  return rooms.sort((a, b) => areaOf(b) - areaOf(a))[0] || F.labels.find(l => l.dims) || F.labels[0];
}
function viewCentre() { return [cam.x + svgW / cam.s / 2, cam.y + svgH / cam.s / 2]; }
function addItem(ref, x, y) {
  const d = def(ref);
  if (d.own && d.qty - placedCount(ref) <= 0) toast(`All ${d.qty} of “${d.name}” are already placed – adding an extra copy`);
  if (x == null) {
    [x, y] = viewCentre();
    if (S.view.mode === '3d') { const l = largestRoom(S.view.floor); x = l.x; y = l.y; }
  }
  const it = newItem(ref, S.view.floor, Math.round(x), Math.round(y));
  change('Add ' + d.name, () => { layout().items.push(it); S.sel = new Set([it.id]); S.selNote = null; S.selMeasure = null; });
  if (drawerOpen() === 'left') setDrawer(null);
}

/* ---------- inspector ----------
 * The panel records what it was rendered for (data-panel, data-target) and every handler
 * resolves its target from that, never from the selection at event time. While the target is
 * unchanged the existing DOM is patched in place, so focus is kept and a click that straddles
 * a re-render (mousedown, blur → change → render, mouseup) still lands on the same button. */
let inspKey = '';
function renderInspector() {
  const el = $('inspector'), sel = selectedItems();
  const note = S.selNote && layout().notes.find(n => n.id === S.selNote);
  const meas = S.selMeasure && layout().measures.find(n => n.id === S.selMeasure);
  const [panel, target, html] =
    sel.length === 1 ? ['item', sel[0].id, () => itemPanel(sel[0])]
      : sel.length > 1 ? ['multi', sel.map(i => i.id).join(','), () => multiPanel(sel)]
        : note ? ['note', note.id, () => notePanel(note)]
          : meas ? ['measure', meas.id, () => measurePanel(meas)]
            : ['floor', String(S.view.floor), floorPanel];
  const key = panel + ':' + target;
  if (key === inspKey) { const next = document.createElement('div'); next.innerHTML = html(); morphChildren(el, next); }
  else { el.innerHTML = html(); el.dataset.panel = panel; el.dataset.target = target; inspKey = key; }
}
/* Bring cur's subtree in line with next's: same-shaped nodes are updated in place (attributes,
 * text, form values except on the focused field), anything else is replaced. */
function morphChildren(cur, next) {
  const a = [...cur.childNodes], b = [...next.childNodes];
  for (let i = 0; i < b.length; i++) {
    const c = a[i], n = b[i];
    if (!c) cur.append(n);
    else if (c.nodeType !== n.nodeType || c.nodeName !== n.nodeName) cur.replaceChild(n, c);
    else if (c.nodeType === 1) morphNode(c, n);
    else if (c.nodeValue !== n.nodeValue) c.nodeValue = n.nodeValue;
  }
  for (let i = b.length; i < a.length; i++) a[i].remove();
}
function morphNode(c, n) {
  const focused = c === document.activeElement;
  for (const at of [...c.attributes]) if (!n.hasAttribute(at.name)) c.removeAttribute(at.name);
  for (const at of n.attributes) if (!(focused && at.name === 'value') && c.getAttribute(at.name) !== at.value) c.setAttribute(at.name, at.value);
  if (c.tagName === 'TEXTAREA') { if (!focused && c.value !== n.value) c.value = n.value; return; }
  morphChildren(c, n);
  if ((c.tagName === 'INPUT' || c.tagName === 'SELECT') && !focused && c.value !== n.value) c.value = n.value;
}
/* The pieces / note / measurement the inspector panel was rendered for. */
function inspTarget() {
  const el = $('inspector'), id = el.dataset.target || '', panel = el.dataset.panel;
  if (panel === 'item' || panel === 'multi') { const ids = new Set(id.split(',')); return { panel, items: layout().items.filter(i => ids.has(i.id)) }; }
  if (panel === 'note') return { panel, note: layout().notes.find(n => n.id === id), items: [] };
  if (panel === 'measure') return { panel, measure: layout().measures.find(m => m.id === id), items: [] };
  return { panel, items: [] };
}
function syncInspectorLive() {
  const it = selectedItems()[0]; if (!it || S.sel.size !== 1) { updateStatus(); return; }
  for (const [id, v] of [['fX', it.x], ['fY', it.y], ['fW', it.w], ['fD', it.d], ['fRot', it.rot]]) { const e = $(id); if (e && document.activeElement !== e) e.value = round1(v); }
  updateStatus();
}

function issueList(it) {
  const iss = fitIssues(it);
  const cl = clearanceCheck(it);
  const lis = iss.map(i => `<li>${esc(issueText(i))}</li>`);
  if (cl) lis.push(cl.ok ? `<li class="ok">${cl.need} cm clear in front</li>` : `<li class="warnc">Only ${Math.round(cl.have)} cm clear in front – aim for ${cl.need} cm</li>`);
  if (!iss.length) lis.unshift('<li class="ok">Fits between walls and fixed joinery</li>');
  return `<ul class="issues">${lis.join('')}</ul>`;
}

function itemPanel(it) {
  const D = def(it.ref), room = roomAt(it.f, it.x, it.y);
  const src = it.measured ? SOURCE_INFO.Measured : D.own && SOURCE_INFO[D.q];
  const gaps = sideGaps(it, 600);
  const g = v => v === Infinity || v > 600 ? '–' : Math.round(v) + ' cm';
  return `<div class="ihead"><div class="thumb">${iconThumb({ ...D, w: it.w, d: it.d, color: it.color })}</div><div style="flex:1">
    <input class="ititle" id="fName" value="${esc(itemName(it))}" maxlength="${NAME_MAX}" aria-label="Name">
    <div class="isub">${esc(room ? room.n : 'Outside the rooms')} · ${esc(PLAN[it.f].name)} floor ${src ? `<span class="badge ${esc(src[0])}">${esc(src[1])}</span>` : ''}</div></div></div>
  ${D.hint ? `<div class="note-hint">${esc(D.hint)}</div>` : ''}
  <h3>Size</h3>
  <div class="fields">
    <label class="f">Width<span class="unit" data-u="cm"><input id="fW" type="number" min="5" max="1000" step="1" value="${Number(it.w)}" inputmode="decimal"></span></label>
    <label class="f">Depth<span class="unit" data-u="cm"><input id="fD" type="number" min="5" max="1000" step="1" value="${Number(it.d)}" inputmode="decimal"></span></label>
    <label class="f">Height<span class="unit" data-u="cm"><input id="fH" type="number" min="1" max="400" step="1" value="${Number(it.h)}" inputmode="decimal"></span></label>
  </div>
  <h3>Position</h3>
  <div class="fields">
    <label class="f">Across<span class="unit" data-u="cm"><input id="fX" type="number" min="${XY_MIN}" max="${XY_MAX}" step="1" value="${Number(round1(it.x))}"></span></label>
    <label class="f">Down<span class="unit" data-u="cm"><input id="fY" type="number" min="${XY_MIN}" max="${XY_MAX}" step="1" value="${Number(round1(it.y))}"></span></label>
    <label class="f">Rotation<span class="unit" data-u="°"><input id="fRot" type="number" step="1" value="${Number(round1(it.rot))}"></span></label>
  </div>
  <div class="row" style="margin-top:8px">
    <button class="btn sm" type="button" data-act="rotL" title="Rotate 90° anticlockwise (Shift R)">⟲ 90°</button>
    <button class="btn sm" type="button" data-act="rotR" title="Rotate 90° clockwise (R)">⟳ 90°</button>
    <label class="f" style="flex:1 1 110px"><select id="fFloor" aria-label="Move to floor">${PLAN.map((F, i) => `<option value="${Number(i)}"${i === it.f ? ' selected' : ''}>${F.name} floor</option>`).join('')}</select></label>
  </div>
  <h3>Clear space around it</h3>
  <div class="fields" style="grid-template-columns:repeat(4,minmax(0,1fr))">
    ${['Back', 'Right', 'Front', 'Left'].map((n, i) => `<div class="kpi"><span>${n}</span><b style="font-size:15px">${g(gaps[i].d)}</b></div>`).join('')}
  </div>
  <h3>Fit check</h3>${issueList(it)}
  <h3>Finish</h3>
  <div class="swatches">${SWATCHES.map(c => `<button type="button" class="sw${(it.color || '').toLowerCase() === c ? ' on' : ''}" style="background:${esc(c)}" data-color="${esc(c)}" aria-label="Colour ${esc(c)}"></button>`).join('')}
    <input type="color" class="swpick" id="fColor" value="${esc(it.color || D.color)}" aria-label="Custom colour"></div>
  <h3>Plan &amp; budget</h3>
  <div class="seg" role="group" aria-label="Status" style="width:100%">${STATUS.map(([k, n]) => `<button type="button" style="flex:1;justify-content:center" data-status="${esc(k)}" aria-pressed="${it.status === k}">${esc(n)}</button>`).join('')}</div>
  <div class="fields two" style="margin-top:8px">
    <label class="f">Price<span class="unit" data-u="£"><input id="fPrice" type="number" min="0" step="1" value="${esc(it.price)}" placeholder="0"></span></label>
    <label class="f">Link<input id="fLink" type="url" maxlength="${TEXT_MAX}" value="${esc(it.link)}" placeholder="https://"></label>
    <label class="f full">Notes<textarea id="fNotes" maxlength="${TEXT_MAX}" placeholder="Fabric, delivery date, what to check…">${esc(it.notes)}</textarea></label>
  </div>
  <h3>Actions</h3>
  <div class="row">
    <button class="btn sm" type="button" data-act="dup" title="Ctrl/⌘ D">Duplicate</button>
    <button class="btn sm" type="button" data-act="lock">${it.locked ? 'Unlock' : 'Lock'}</button>
    <button class="btn sm" type="button" data-act="reset" ${it.w === D.w && it.d === D.d && it.h === D.h ? 'disabled' : ''}>Reset size</button>
    <button class="btn sm danger" type="button" data-act="del" title="Delete">Remove</button>
  </div>`;
}

function multiPanel(sel) {
  const total = sel.reduce((a, i) => a + (+i.price || 0), 0);
  const al = [['left', 'Left edges'], ['hcenter', 'Centres across'], ['right', 'Right edges'], ['top', 'Top edges'], ['vcenter', 'Centres down'], ['bottom', 'Bottom edges']];
  return `<h3>${sel.length} pieces selected</h3>
  <div class="kpis"><div class="kpi"><b>${sel.length}</b><span>pieces</span></div><div class="kpi"><b>${money(total)}</b><span>priced</span></div><div class="kpi"><b>${sel.filter(i => fitIssues(i).length).length}</b><span>with issues</span></div></div>
  <h3>Align</h3><div class="row">${al.map(([k, n]) => `<button class="btn sm" type="button" data-align="${k}">${n}</button>`).join('')}</div>
  <h3>Distribute</h3><div class="row"><button class="btn sm" type="button" data-dist="x" ${sel.length < 3 ? 'disabled' : ''}>Evenly across</button><button class="btn sm" type="button" data-dist="y" ${sel.length < 3 ? 'disabled' : ''}>Evenly down</button></div>
  <h3>Set status</h3><div class="seg" style="width:100%">${STATUS.map(([k, n]) => `<button type="button" style="flex:1;justify-content:center" data-status="${esc(k)}">${esc(n)}</button>`).join('')}</div>
  <h3>Actions</h3><div class="row"><button class="btn sm" type="button" data-act="rotR">Rotate 90°</button><button class="btn sm" type="button" data-act="dup">Duplicate</button><button class="btn sm" type="button" data-act="lock">${sel.every(i => i.locked) ? 'Unlock all' : 'Lock all'}</button><button class="btn sm danger" type="button" data-act="del">Remove</button></div>
  <ul class="issues" style="margin-top:14px">${sel.map(i => `<li class="${fitIssues(i).length ? '' : 'ok'}"><button type="button" data-pick="${esc(i.id)}">${esc(itemName(i))}</button></li>`).join('')}</ul>`;
}

function notePanel(n) {
  const idx = layout().notes.filter(x => x.f === n.f).indexOf(n) + 1;
  return `<h3>Pinned note ${idx}</h3>
  <div class="seg" role="group" aria-label="Kind" style="width:100%;flex-wrap:wrap">${NOTE_KINDS.map(([k, t]) => `<button type="button" style="flex:1 1 auto;justify-content:center;padding:0 6px" data-kind="${esc(k)}" aria-pressed="${n.kind === k}">${esc(t)}</button>`).join('')}</div>
  <label class="f full" style="margin-top:10px">Note<textarea id="noteText" rows="8" maxlength="${TEXT_MAX}" placeholder="What needs checking here?">${esc(n.text)}</textarea></label>
  <div class="row" style="margin-top:10px"><button class="btn sm danger" type="button" data-act="delNote">Delete note</button></div>
  <p class="hint">Drag the pin on the plan to move it.</p>`;
}
function measurePanel(m) {
  const len = Math.hypot(m.x2 - m.x1, m.y2 - m.y1);
  return `<h3>Measurement</h3><div class="kpis"><div class="kpi" style="grid-column:span 2"><b>${(len / 100).toFixed(2)} m</b><span>${Math.round(len)} cm on the redrawn plan</span></div></div>
  <p class="intro" style="margin-top:12px">The plan is redrawn from the agent's drawing (not to scale), so confirm anything critical with a tape measure.</p>
  <div class="row"><button class="btn sm danger" type="button" data-act="delMeasure">Delete measurement</button></div>`;
}

function floorPanel() {
  const F = PLAN[S.view.floor], items = floorItems(), iss = allIssues(items);
  const notes = layout().notes.filter(n => n.f === S.view.floor);
  const spend = items.filter(i => i.status !== 'owned').reduce((a, i) => a + (+i.price || 0), 0);
  const rooms = F.labels.filter(l => l.dims || l.k !== 'outdoor');
  return `<h3>${esc(F.name)} floor</h3>
  <div class="kpis"><div class="kpi"><b>${items.length}</b><span>pieces</span></div><div class="kpi"><b style="color:${iss.length ? 'var(--bad)' : 'var(--ok)'}">${iss.length}</b><span>fit issues</span></div><div class="kpi"><b>${money(spend)}</b><span>to spend</span></div></div>
  <h3>Rooms</h3><div class="rooms">${rooms.map(l => `<div class="room"><span>${esc(l.n)}</span><span>${esc(l.dims || '')}</span></div>`).join('')}<div class="room"><span>Ceiling height</span><span>${(F.ceil / 100).toFixed(2)} m${S.view.floor === 1 ? ' (on plan)' : ' (est.)'}</span></div></div>
  ${iss.length ? `<h3>Fit issues</h3><ul class="issues">${iss.map(x => `<li><button type="button" data-pick="${esc(x.it.id)}"><b>${esc(itemName(x.it))}</b> – ${esc(x.iss.map(issueText).join('; '))}</button></li>`).join('')}</ul>` : ''}
  <h3>Pinned notes</h3>${notes.length ? `<div class="notes-list">${notes.map((n, i) => `<button type="button" class="notecard" data-note-pick="${esc(n.id)}"><i class="kind-${esc(n.kind)}">${i + 1}</i><span>${esc(n.text || 'Empty note')}</span></button>`).join('')}</div>` : '<p class="intro">None on this floor. Use the pin tool (N) to add one.</p>'}
  <h3>About this plan</h3>
  <p class="intro">Redrawn floor by floor from the letting agent's drawing, which is marked “not to scale”. The drawing is consistent at about 1.6 cm per pixel across every printed room size, so pieces line up well, but check doors, stairs, radiators and joinery in person before you buy. Turn on <b>Original</b> to compare against the agent's drawing.</p>`;
}

/* ---------- inspector events ---------- */
function bindInspector() {
  const el = $('inspector');
  const num = (e, it, fn, label) => {
    const v = parseFloat(e.value); if (!Number.isFinite(v) || !it) return;
    change(label, () => fn(it, v));
  };
  // note text: one "Edit note" step per focus session, snapshot taken before the first keystroke
  let noteTok = null;
  const noteCommit = () => { if (owns(noteTok)) { commit('Edit note'); renderAll(); } noteTok = null; };
  el.addEventListener('focusin', e => { if (e.target.id === 'noteText') noteTok = begin(); });
  el.addEventListener('focusout', e => { if (e.target.id === 'noteText') noteCommit(); });
  el.addEventListener('change', e => {
    const t = e.target, id = t.id, T = inspTarget(), it = T.panel === 'item' ? T.items[0] : null;
    if (id === 'fW') num(t, it, (i, v) => { i.w = clamp(v, 5, 1000); i.measured = true; }, 'Resize');
    else if (id === 'fD') num(t, it, (i, v) => { i.d = clamp(v, 5, 1000); i.measured = true; }, 'Resize');
    else if (id === 'fH') num(t, it, (i, v) => { i.h = clamp(v, 1, 400); }, 'Change height');
    else if (id === 'fX') num(t, it, (i, v) => { i.x = clamp(v, XY_MIN, XY_MAX); t.value = round1(i.x); }, 'Move');
    else if (id === 'fY') num(t, it, (i, v) => { i.y = clamp(v, XY_MIN, XY_MAX); t.value = round1(i.y); }, 'Move');
    else if (id === 'fRot') num(t, it, (i, v) => { i.rot = ((v % 360) + 360) % 360; }, 'Rotate');
    else if (id === 'fFloor' && it) { const f = +t.value; change('Move to floor', () => { const l = PLAN[f].labels.find(l => l.dims) || PLAN[f].labels[0]; it.f = f; it.x = l.x; it.y = l.y; }); setFloor(f); S.sel = new Set([it.id]); renderAll(); }
    else if (id === 'fColor' && it) change('Change colour', () => { it.color = t.value; });
    else if (id === 'fName' && it) change('Rename', () => { const v = t.value.trim().slice(0, NAME_MAX); it.name = v && v !== def(it.ref).name ? v : ''; });
    else if (id === 'fPrice' && it) change('Set price', () => { it.price = cleanPrice(t.value); t.value = it.price; });
    else if (id === 'fLink' && it) change('Set link', () => { it.link = t.value.trim().slice(0, TEXT_MAX); });
    else if (id === 'fNotes' && it) change('Edit notes', () => { it.notes = t.value.slice(0, TEXT_MAX); });
    else if (id === 'noteText' && T.note) { T.note.text = t.value.slice(0, TEXT_MAX); noteCommit(); }
  });
  el.addEventListener('input', e => {
    if (e.target.id === 'noteText') { const n = inspTarget().note; if (n) { n.text = e.target.value.slice(0, TEXT_MAX); save(); } }
  });
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.target.blur(); });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const T = inspTarget(), sel = T.items;
    if (b.dataset.color) change('Change colour', () => sel.forEach(i => { i.color = b.dataset.color; }));
    else if (b.dataset.status) change('Set status', () => sel.forEach(i => { i.status = b.dataset.status; }));
    else if (b.dataset.kind) { const n = T.note; if (n) change('Change note type', () => { n.kind = b.dataset.kind; }); }
    else if (b.dataset.pick) { const it = layout().items.find(i => i.id === b.dataset.pick); if (it) { if (it.f !== S.view.floor) setFloor(it.f); S.sel = new Set([it.id]); focusItem(it); renderAll(); } }
    else if (b.dataset.notePick) { S.selNote = b.dataset.notePick; S.sel.clear(); renderAll(); }
    else if (b.dataset.align) alignSel(b.dataset.align);
    else if (b.dataset.dist) distributeSel(b.dataset.dist);
    else if (b.dataset.act) action(b.dataset.act, T);
  });
}
function focusItem(it) {
  const vx = svgW / cam.s, vy = svgH / cam.s;
  if (it.x < cam.x || it.x > cam.x + vx || it.y < cam.y || it.y > cam.y + vy) { cam.x = it.x - vx / 2; cam.y = it.y - vy / 2; applyCam(); }
}

/* T: the inspector target (inspTarget()) when the action comes from the panel, else the selection. */
function action(a, T) {
  const sel = (T ? T.items : selectedItems()).filter(i => a === 'lock' || a === 'del' || !i.locked);
  const noteId = T ? T.note && T.note.id : S.selNote, measureId = T ? T.measure && T.measure.id : S.selMeasure;
  if (a === 'rotR' || a === 'rotL') { if (sel.length) change('Rotate', () => sel.forEach(i => { i.rot = ((Math.round(i.rot / 90) * 90 + (a === 'rotR' ? 90 : -90)) % 360 + 360) % 360; })); }
  else if (a === 'dup') duplicateSel();
  else if (a === 'del') deleteSel(sel);
  else if (a === 'lock') { const lock = !sel.every(i => i.locked); change(lock ? 'Lock' : 'Unlock', () => sel.forEach(i => { i.locked = lock; })); }
  else if (a === 'reset') change('Reset size', () => sel.forEach(i => { const D = def(i.ref); i.w = D.w; i.d = D.d; i.h = D.h; i.measured = false; }));
  else if (a === 'delNote' && noteId) change('Delete note', () => { layout().notes = layout().notes.filter(n => n.id !== noteId); if (S.selNote === noteId) S.selNote = null; });
  else if (a === 'delMeasure' && measureId) change('Delete measurement', () => { layout().measures = layout().measures.filter(n => n.id !== measureId); if (S.selMeasure === measureId) S.selMeasure = null; });
}
function duplicateSel(offset = 25) {
  const sel = selectedItems(); if (!sel.length) return;
  change('Duplicate', () => { const copies = sel.map(i => ({ ...i, id: uid('i'), x: i.x + offset, y: i.y + offset, locked: false })); layout().items.push(...copies); S.sel = new Set(copies.map(c => c.id)); });
}
/* items: the pieces to remove (from the inspector panel), else the selection. Locked pieces stay. */
function deleteSel(items) {
  if (!items) {
    if (S.selNote) return action('delNote');
    if (S.selMeasure) return action('delMeasure');
    items = selectedItems();
  }
  if (!items.length) return;
  const gone = items.filter(i => !i.locked);
  if (gone.length < items.length) toast('Locked pieces were kept – unlock them to delete');
  if (!gone.length) return;
  const ids = new Set(gone.map(i => i.id));
  change(gone.length > 1 ? `Remove ${gone.length} pieces` : 'Remove ' + itemName(gone[0]), () => { layout().items = layout().items.filter(i => !ids.has(i.id)); for (const id of ids) S.sel.delete(id); });
}
function alignSel(k) {
  const sel = selectedItems().filter(i => !i.locked); if (sel.length < 2) return;
  const bs = sel.map(aabb), U = [Math.min(...bs.map(b => b[0])), Math.min(...bs.map(b => b[1])), Math.max(...bs.map(b => b[2])), Math.max(...bs.map(b => b[3]))];
  change('Align', () => sel.forEach((it, i) => {
    const b = bs[i];
    if (k === 'left') it.x += U[0] - b[0]; if (k === 'right') it.x += U[2] - b[2]; if (k === 'hcenter') it.x += (U[0] + U[2]) / 2 - (b[0] + b[2]) / 2;
    if (k === 'top') it.y += U[1] - b[1]; if (k === 'bottom') it.y += U[3] - b[3]; if (k === 'vcenter') it.y += (U[1] + U[3]) / 2 - (b[1] + b[3]) / 2;
    it.x = round1(it.x); it.y = round1(it.y);
  }));
}
function distributeSel(axis) {
  const sel = selectedItems().filter(i => !i.locked); if (sel.length < 3) return;
  const k = axis === 'x' ? 'x' : 'y'; const s = [...sel].sort((a, b) => a[k] - b[k]);
  const a = s[0][k], b = s[s.length - 1][k];
  change('Distribute', () => s.forEach((it, i) => { it[k] = round1(a + (b - a) * i / (s.length - 1)); }));
}

/* ---------- popup menus (role=menu) ----------
 * Shared keyboard support: ArrowUp/ArrowDown (wrapping), Home and End move between the items,
 * Escape and Tab close the menu. close(refocus) hides it; refocus asks for focus on its button. */
function menuItems(menu) { return [...menu.querySelectorAll('[role=menuitem]')].filter(b => !b.disabled && b.getClientRects().length); }
function menuFocus(menu, i) { const it = menuItems(menu); if (it.length) it[(i % it.length + it.length) % it.length].focus(); }
function bindMenuKeys(menu, close) {
  menu.addEventListener('keydown', e => {
    const i = menuItems(menu).indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i < 0 ? -1 : i - 1, Home: 0, End: -1 }[e.key];
    if (to != null) { e.preventDefault(); e.stopPropagation(); menuFocus(menu, to); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'Tab') close(true);   // focus goes back to the button, then Tab moves on from there
  });
}

/* ---------- drawers ----------
 * At 980 px and below the library and details panels slide over the stage. While one is open the
 * scrim sits behind it (tap to close), Escape closes it and the closed drawers are inert. */
const NARROW = matchMedia('(max-width:980px)');
function drawerOpen() { const c = $('app').classList; return c.contains('show-left') ? 'left' : c.contains('show-right') ? 'right' : null; }
/* side: 'left', 'right' or null. Focus inside a drawer that closes goes back to its toggle. */
function setDrawer(side) {
  const was = drawerOpen();
  $('app').classList.toggle('show-left', side === 'left'); $('app').classList.toggle('show-right', side === 'right');
  for (const [k, t, p] of [['left', 'toggleLeft', 'leftPanel'], ['right', 'toggleRight', 'rightPanel']]) {
    $(t).setAttribute('aria-expanded', String(side === k));
    if (was === k && side !== k && $(p).contains(document.activeElement)) $(t).focus();
  }
  syncScrim();
}
/* The scrim serves the modal (above everything) and an open drawer (under the drawer). */
function syncScrim() {
  const narrow = NARROW.matches, side = drawerOpen(), modal = !$('modal').hidden;
  $('leftPanel').inert = narrow && side !== 'left'; $('rightPanel').inert = narrow && side !== 'right';
  $('scrim').hidden = !modal && !(narrow && side);
  $('scrim').classList.toggle('drawer', !modal);
}

/* ---------- layouts menu ---------- */
function renderLayoutMenu() { $('layoutMenu').innerHTML = layoutMenuHtml(); }
/* The layout entries, shared by the Layouts menu and (on phones) the More menu. */
function layoutMenuHtml() {
  return `<div class="mh">Layouts</div>` + S.project.layouts.map(l => `<button class="mi${l.id === S.project.active ? ' cur' : ''}" type="button" data-layout="${esc(l.id)}" role="menuitem">${esc(l.name)}<small>${l.items.length} pieces</small></button>`).join('') +
    `<hr><button class="mi" type="button" data-lact="dup" role="menuitem">Duplicate this layout</button>
    <button class="mi" type="button" data-lact="new" role="menuitem">New empty layout</button>
    <button class="mi" type="button" data-lact="rename" role="menuitem">Rename this layout…</button>
    <div class="mh">Compare</div>` + S.project.layouts.filter(l => l.id !== S.project.active).map(l => `<button class="mi${S.view.compare === l.id ? ' cur' : ''}" type="button" data-compare="${esc(l.id)}" role="menuitem">Show “${esc(l.name)}” as outlines</button>`).join('') +
    (S.view.compare ? '<button class="mi" type="button" data-compare="" role="menuitem">Hide comparison</button>' : '') +
    (S.project.layouts.length < 2 ? '<p class="hint" style="padding:0 10px 6px">Duplicate the layout to try an alternative, then compare the two.</p>' : '') +
    (S.project.layouts.length > 1 ? `<hr><button class="mi" type="button" data-lact="del" role="menuitem" style="color:var(--bad)">Delete this layout…</button>` : '');
}
/* Open or close a popup menu (open undefined: toggle). render fills it before it opens;
 * refocus: when closing, put focus back on its button (Escape, Tab, a chosen item). */
function popMenu(m, b, render, open, refocus) {
  const was = !m.hidden;
  open = open ?? m.hidden;
  if (open) render();
  m.hidden = !open; b.setAttribute('aria-expanded', String(open));
  if (open) menuFocus(m, 0); else if (refocus && was) b.focus();
}
function toggleMenu(open, refocus) { popMenu($('layoutMenu'), $('layoutBtn'), renderLayoutMenu, open, refocus); }
function moreMenu(open, refocus) { popMenu($('moreMenu'), $('moreBtn'), renderMoreMenu, open, refocus); syncFade($('moreMenu')); }
/* What the header has no room for at 980 px and below; .ph entries only on phones (≤560 px),
 * where the Layouts, List & budget and Help buttons are gone from the header. */
function renderMoreMenu() {
  const mi = (k, label, cls = '') => `<button class="mi${cls}" type="button" role="menuitem" data-more="${k}">${label}</button>`;
  $('moreMenu').innerHTML = mi('rename', 'Rename project…') + mi('split', 'Split view', S.view.mode === 'split' ? ' cur' : '') +
    mi('list', 'List &amp; budget', ' ph') + mi('palette', 'Command palette') + mi('help', 'Shortcuts and help', ' ph') +
    `<div class="ph"><hr>${layoutMenuHtml()}</div>`;
}
async function renameProject() {
  const v = await promptDialog('Rename project', 'Name', S.project.name);
  if (v) change('Rename project', () => { S.project.name = v; });
}
function duplicateLayout() {
  change('Duplicate layout', () => { const c = JSON.parse(JSON.stringify(layout())); c.id = uid('L'); c.name = suffixName(layout().name, ' (copy)'); c.items.forEach(i => { i.id = uid('i'); }); S.project.layouts.push(c); S.view.compare = S.project.active; S.project.active = c.id; S.sel.clear(); });
}
function bindLayoutMenu() {
  $('layoutBtn').onclick = e => { e.stopPropagation(); toggleMenu(); };
  $('moreBtn').onclick = e => { e.stopPropagation(); moreMenu(); };
  document.addEventListener('pointerdown', e => {
    if (!$('layoutMenu').hidden && !e.target.closest('.layoutwrap')) toggleMenu(false);
    if (!$('moreMenu').hidden && !e.target.closest('.morewrap')) moreMenu(false);
  });
  bindMenuKeys($('layoutMenu'), refocus => toggleMenu(false, refocus));
  bindMenuKeys($('moreMenu'), refocus => moreMenu(false, refocus));
  $('layoutMenu').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    toggleMenu(false, true); layoutAction(b);
  });
  $('moreMenu').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    moreMenu(false, true);
    const a = { rename: renameProject, split: () => setMode(S.view.mode === 'split' ? '2d' : 'split'), list: listDialog, palette: paletteDialog, help: shortcutsDialog }[b.dataset.more];
    if (a) a(); else layoutAction(b);
  });
}
/* A chosen entry of the layout menu (in either menu). */
async function layoutAction(b) {
  if (b.dataset.layout) { S.project.active = b.dataset.layout; if (S.view.compare === b.dataset.layout) S.view.compare = null; S.sel.clear(); save(); renderAll(); toast('Switched to ' + layout().name); }
  else if ('compare' in b.dataset) { S.view.compare = b.dataset.compare || null; renderPlan(); }
  else if (b.dataset.lact === 'dup') duplicateLayout();
  else if (b.dataset.lact === 'new') change('New layout', () => { const c = { id: uid('L'), name: 'Layout ' + (S.project.layouts.length + 1), items: [], notes: [], measures: [] }; S.project.layouts.push(c); S.project.active = c.id; S.sel.clear(); });
  else if (b.dataset.lact === 'rename') { const v = await promptDialog('Rename layout', 'Name', layout().name); if (v) change('Rename layout', () => { layout().name = v; }); }
  else if (b.dataset.lact === 'del') { if (await confirmDialog('Delete layout?', `“${layout().name}” and its ${layout().items.length} pieces will be removed. You can undo this.`, 'Delete')) change('Delete layout', () => { S.project.layouts = S.project.layouts.filter(l => l.id !== S.project.active); S.project.active = S.project.layouts[0].id; if (S.view.compare === S.project.active) S.view.compare = null; S.sel.clear(); }); }
}

/* ---------- dialogs ---------- */
/* While the dialog is open the app behind it is inert and Tab cycles inside it; on close, focus
 * returns to the control that opened it (a dialog replacing another keeps the first opener). */
let modalDone = null, modalOpener = null;
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const focusables = root => [...root.querySelectorAll(FOCUSABLE)].filter(el => el.getClientRects().length);
function openModal(title, html, cls = '') {
  if ($('modal').hidden) { const a = document.activeElement; modalOpener = a && a !== document.body ? a : null; }
  // a menu left open (e.g. the dialog came from a shortcut) would still show once the dialog closes
  if (!$('layoutMenu').hidden) toggleMenu(false);
  if (!$('moreMenu').hidden) moreMenu(false);
  $('modalTitle').textContent = title; $('modalBody').innerHTML = html;
  $('modal').className = 'modal ' + cls; $('modal').hidden = false;
  $('app').inert = true; syncScrim(); placeToasts();
  const body = $('modalBody');
  (body.querySelector('[autofocus]') || focusables(body)[0] || $('modal')).focus();
}
function closeModal(v) {
  $('modal').hidden = true; $('app').inert = false; syncScrim(); placeToasts();
  const o = modalOpener; modalOpener = null;
  // an opener that is gone, hidden or now inert (e.g. in a drawer that closed): fall back to the
  // drawer's toggle on narrow screens, else the plan
  const usable = el => el && el.isConnected && !el.closest('[inert]') && el.getClientRects().length;
  if (o && !usable(o)) { const p = o.closest && o.closest('.panel'); const f = p && NARROW.matches ? $(p.id === 'leftPanel' ? 'toggleLeft' : 'toggleRight') : $('plan'); if (usable(f)) f.focus(); }
  else if (o) o.focus();
  const d = modalDone; modalDone = null; if (d) d(v);
}
function trapTab(e) {
  const m = $('modal'), f = focusables(m), a = document.activeElement;
  if (!f.length) { e.preventDefault(); m.focus(); return; }
  const first = f[0], last = f[f.length - 1];
  if (!m.contains(a)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  else if (e.shiftKey && (a === first || a === m)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
}
function confirmDialog(title, text, ok = 'OK') {
  return new Promise(res => { openModal(title, `<p class="intro">${esc(text)}</p><div class="mfoot"><button class="btn" type="button" data-m="0">Cancel</button><button class="btn primary" type="button" data-m="1" autofocus>${esc(ok)}</button></div>`, 'narrow'); modalDone = v => res(!!v); });
}
/* Several explicit choices. Resolves with the chosen key; Cancel, Escape, ✕ and a scrim click resolve null. */
function choiceDialog(title, text, choices) {
  return new Promise(res => {
    openModal(title, `<p class="intro">${esc(text)}</p><div class="mfoot"><button class="btn" type="button" data-m="0">Cancel</button>${choices.map(([k, label, primary]) => `<button class="btn${primary ? ' primary' : ''}" type="button" data-choice="${esc(k)}">${esc(label)}</button>`).join('')}</div>`, 'narrow');
    modalDone = v => res(v && typeof v === 'object' ? v.choice : null);
  });
}
function promptDialog(title, label, value = '') {
  return new Promise(res => {
    openModal(title, `<form id="pform"><label class="f full">${esc(label)}<input id="pval" value="${esc(value)}" maxlength="${NAME_MAX}" autofocus></label><div class="mfoot"><button class="btn" type="button" data-m="0">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`, 'narrow');
    modalDone = v => res(v ? $('pval') && $('pval').value.trim().slice(0, NAME_MAX) || v : null);
    $('pform').onsubmit = e => { e.preventDefault(); const v = $('pval').value.trim().slice(0, NAME_MAX); modalDone = null; closeModal(); res(v || null); };
  });
}
function bindModal() {
  $('modalClose').onclick = () => closeModal();
  $('scrim').onclick = () => { if (!$('modal').hidden) closeModal(); else setDrawer(null); };
  $('modal').addEventListener('click', e => {
    const c = e.target.closest('[data-choice]'); if (c) { closeModal({ choice: c.dataset.choice }); return; }
    const b = e.target.closest('[data-m]'); if (b) closeModal(b.dataset.m === '1');
  });
}

function customDialog() {
  const shapes = [...new Set(CATALOGUE_ROWS.map(r => r[3]))].sort();
  openModal('Make a custom piece', `<form id="cform"><div class="fields two">
    <label class="f full">Name<input id="cName" required maxlength="${NAME_MAX}" placeholder="e.g. Grandma's chest" autofocus></label>
    <label class="f">Drawn as<select id="cShape">${shapes.map(s => `<option${s === 'cabinet' ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
    <label class="f">Group<select id="cCat">${CATEGORIES.map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('')}</select></label>
    <label class="f">Width (cm)<input id="cW" type="number" min="5" max="1000" value="100" required></label>
    <label class="f">Depth (cm)<input id="cD" type="number" min="5" max="1000" value="50" required></label>
    <label class="f">Height (cm)<input id="cH" type="number" min="1" max="400" value="75" required></label>
    <label class="f">Colour<input id="cC" type="color" value="#b9b3a6"></label>
  </div><div class="mfoot"><button class="btn" type="button" data-m="0">Cancel</button><button class="btn primary" type="submit">Add to library and plan</button></div></form>`, 'narrow');
  $('cform').onsubmit = e => {
    e.preventDefault();
    const d = { id: uid('c:'), name: $('cName').value.trim().slice(0, NAME_MAX) || 'Custom piece', cat: $('cCat').value, shape: $('cShape').value, w: +$('cW').value, d: +$('cD').value, h: +$('cH').value, color: $('cC').value, extra: {}, own: false, custom: true };
    closeModal();
    change('Create custom piece', () => { S.project.custom.push(d); });
    LIB.tab = 'catalogue'; LIB.cat = 'custom'; addItem(d.id);
  };
}

function shortcutsDialog() {
  const k = [['Select / pan / measure / note', 'V H M N'], ['Pan while held', 'Space'], ['Select next / previous piece', ']  ·  ['], ['Rotate 90°', 'R  ·  Shift R'], ['Move', 'Arrows  ·  Shift = 10 cm'], ['Duplicate', '⌘/Ctrl D'], ['Copy / paste', '⌘/Ctrl C  V'], ['Undo / redo', '⌘/Ctrl Z  ·  Shift ⌘/Ctrl Z'], ['Select all on floor', '⌘/Ctrl A'], ['Delete', 'Delete / Backspace'], ['Lock', 'K'], ['Floors', '1 – 5  ·  PgUp PgDn'], ['Plan / split / 3D', '` cycles'], ['Zoom', '+  −  ·  0 to fit'], ['Grid / snap / clearance', 'G  S  C'], ['Distances / labels / original', 'D  L  O'], ['Bypass snapping', 'Hold Alt while dragging'], ['Rotate in 45° steps', 'Hold Shift on the round handle'], ['Command palette', '⌘/Ctrl K']];
  openModal('Shortcuts and tips', `<div class="kbd">${k.map(([a, b]) => `<div><span>${a}</span><kbd>${b}</kbd></div>`).join('')}</div>
  <h3 style="font-size:13px;margin:18px 0 6px">How to use it</h3><div class="about">
  <p>Drag pieces from <b>My furniture</b> or the <b>Library</b> onto the plan. Drag to move, use the round handle to rotate and the square handles to resize. Pieces snap to walls, to the 5 cm grid and into line with each other.</p>
  <p>Red dashed outlines mean a piece crosses a wall, sits on joinery or overlaps another piece. Hatched zones show the space a piece needs in front of it. Blue dimensions show the clear distance to the nearest wall or piece.</p>
  <p>Use <b>Layouts</b> to try alternatives side by side, and <b>List &amp; budget</b> to track what to buy. Everything saves in this browser; export a project file to move it to another device.</p></div>`, 'wide');
}

/* ---------- list & budget ---------- */
function listDialog() {
  const items = layout().items;
  const total = st => items.filter(i => i.status === st).reduce((a, i) => a + (+i.price || 0), 0);
  const rows = PLAN.map((F, f) => {
    const its = items.filter(i => i.f === f); if (!its.length) return '';
    return `<tr class="grp"><td colspan="6">${esc(F.name)} floor · ${its.length} pieces</td></tr>` + its.map(i => {
      const room = roomAt(f, i.x, i.y), iss = fitIssues(i);
      return `<tr><td><b>${esc(itemName(i))}</b><div class="cmeta">${esc(room ? room.n : '')}${iss.length ? ' · <span style="color:var(--bad)">' + esc(issueText(iss[0])) + '</span>' : ''}</div></td><td class="num">${Number(i.w)} × ${Number(i.d)}</td>
      <td><select data-lst="${esc(i.id)}">${STATUS.map(([k, n]) => `<option value="${esc(k)}"${i.status === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></td>
      <td><input class="price" data-lpr="${esc(i.id)}" type="number" min="0" value="${esc(i.price)}" placeholder="£"></td>
      <td>${/^https:\/\//.test(i.link || '') ? `<a href="${esc(i.link)}" target="_blank" rel="noopener">Link</a>` : ''}</td>
      <td><button class="btn sm ghost" type="button" data-goto="${esc(i.id)}">Show</button></td></tr>`;
    }).join('');
  }).join('');
  const unplaced = [...DEFS.values()].filter(d => d.own && d.qty - placedCount(d.id) > 0);
  openModal('List & budget', `<div class="totals">
    <div class="kpi"><b>${items.length}</b><span>pieces in “${esc(layout().name)}”</span></div>
    <div class="kpi"><b id="kBuy">${money(total('buy'))}</b><span>to buy</span></div>
    <div class="kpi"><b id="kConsider">${money(total('consider'))}</b><span>considering</span></div>
    <div class="kpi"><b>${unplaced.reduce((a, d) => a + d.qty - placedCount(d.id), 0)}</b><span>owned, not placed</span></div></div>
    <div style="overflow-x:auto"><table class="list"><thead><tr><th>Piece</th><th class="num">Size cm</th><th>Status</th><th>Price</th><th>Link</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="empty">No pieces yet.</td></tr>'}</tbody></table></div>
    ${unplaced.length ? `<h3 style="font-size:13px;margin:20px 0 6px">Owned but not placed</h3><table class="list"><tbody>${unplaced.map(d => `<tr><td><b>${esc(d.name)}</b><div class="cmeta">${esc(d.hint || '')}</div></td><td class="num">${Number(d.w)} × ${Number(d.d)}</td><td class="num">${Number(d.qty - placedCount(d.id))} of ${Number(d.qty)}</td><td><button class="btn sm" type="button" data-addref="${esc(d.id)}">Place</button></td></tr>`).join('')}</tbody></table>` : ''}
    <div class="mfoot"><button class="btn" type="button" id="csvBtn">Download CSV</button></div>`, 'wide');
  const body = $('modalBody');
  body.onchange = e => {
    const t = e.target, id = t.dataset.lst || t.dataset.lpr; const it = items.find(i => i.id === id); if (!it) return;
    change(t.dataset.lst ? 'Set status' : 'Set price', () => { if (t.dataset.lst) it.status = t.value; else { it.price = cleanPrice(t.value); t.value = it.price; } });
    $('kBuy').textContent = money(total('buy')); $('kConsider').textContent = money(total('consider'));
  };
  body.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.goto) { const it = items.find(i => i.id === b.dataset.goto); closeModal(); if (it) { if (S.view.mode === '3d') setMode('2d'); if (it.f !== S.view.floor) setFloor(it.f); S.sel = new Set([it.id]); focusItem(it); renderAll(); } }
    if (b.dataset.addref) { closeModal(); addItem(b.dataset.addref); }
    if (b.id === 'csvBtn') exportCSV();
  };
}

/* ---------- command palette ---------- */
function commands() {
  const c = [
    ['Plan view', () => setMode('2d'), '`'], ['Split view', () => setMode('split')], ['3D view', () => setMode('3d')],
    ...PLAN.map((F, i) => [`Go to ${F.name} floor`, () => setFloor(i), String(i + 1)]),
    ['Fit floor to screen', fitView, '0'], ['Toggle grid', () => setToggle('grid'), 'G'], ['Toggle snapping', () => setToggle('snap'), 'S'],
    ['Toggle clearance zones', () => setToggle('clearances'), 'C'], ['Toggle distances', () => setToggle('dims'), 'D'], ['Toggle original drawing', () => setToggle('underlay'), 'O'],
    ['Measure', () => setTool('measure'), 'M'], ['Pin a note', () => setTool('note'), 'N'],
    ['List & budget', listDialog], ['Export…', exportDialog], ['Make a custom piece', customDialog], ['Shortcuts and tips', shortcutsDialog, '?'],
    ['Duplicate this layout', duplicateLayout], ['Undo', undo, '⌘Z'], ['Redo', redo, '⇧⌘Z'],
    ['Reset to the move-in proposal…', resetProject],
  ];
  for (const d of [...DEFS.values(), ...S.project.custom]) c.push([`Add ${d.name}`, () => addItem(d.id), d.own ? 'mine' : d.cat]);
  return c;
}
function paletteDialog() {
  openModal('Commands', `<div class="pal"><input id="palQ" placeholder="Type a command or a piece of furniture…" autofocus autocomplete="off"><ul id="palList" role="listbox"></ul></div>`, 'palette');
  const all = commands(); let cur = 0, shown = [];
  const draw = () => {
    const q = $('palQ').value.trim().toLowerCase();
    const rank = n => { n = n.toLowerCase(); return n === q ? 0 : n.startsWith(q) ? 1 : 2; };
    shown = all.filter(([n]) => !q || q.split(/\s+/).every(w => n.toLowerCase().includes(w)));
    if (q) shown = shown.map((c, i) => [rank(c[0]), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
    shown = shown.slice(0, 40);
    cur = Math.min(cur, Math.max(0, shown.length - 1));
    $('palList').innerHTML = shown.map(([n, , k], i) => `<li role="option" data-i="${i}" class="${i === cur ? 'on' : ''}"><span>${esc(n)}</span><small>${esc(k || '')}</small></li>`).join('') || '<li>No match</li>';
  };
  const run = i => { const c = shown[i]; if (!c) return; closeModal(); c[1](); };
  $('palQ').oninput = () => { cur = 0; draw(); };
  $('palQ').onkeydown = e => {
    if (e.key === 'ArrowDown') { cur = Math.min(shown.length - 1, cur + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { cur = Math.max(0, cur - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') { run(cur); e.preventDefault(); }
  };
  $('palList').onclick = e => { const li = e.target.closest('li[data-i]'); if (li) run(+li.dataset.i); };
  draw();
}

async function resetProject() {
  if (!await confirmDialog('Reset to the move-in proposal?', 'Your layouts are replaced by the original proposal. You can undo this.', 'Reset')) return;
  change('Reset project', () => { const keep = S.project.name; S.project = defaultProject(); S.project.name = keep; S.sel.clear(); S.view.compare = null; });
  afterHistory(); renderAll();
}

/* ---------- keyboard ---------- */
const CONTROLS = 'button, a, [role=button], [role=tab], [role=menuitem], select, input, textarea, [contenteditable]';
const ARROW_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
/* Controls that use the arrows themselves; on plain buttons and cards the arrows still move the selection. */
const ARROW_CONTROLS = 'input, select, textarea, [contenteditable], [role=tab], [role=menuitem]';
/* Select exactly one piece: the next (dir 1) or previous (-1) on this floor in layout order, wrapping. */
function cycleSelection(dir) {
  const items = floorItems(); if (!items.length) return;
  const cur = items.findIndex(i => S.sel.has(i.id));
  const it = items[cur < 0 ? (dir > 0 ? 0 : items.length - 1) : (cur + dir + items.length) % items.length];
  S.sel = new Set([it.id]); S.selNote = null; S.selMeasure = null;
  focusItem(it); renderAll();
}
function bindKeys() {
  addEventListener('keydown', e => {
    const tag = e.target.tagName, typing = /INPUT|TEXTAREA|SELECT/.test(tag) || e.target.isContentEditable;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (!$('modal').hidden) { if (e.key === 'Escape') closeModal(); else if (e.key === 'Tab') trapTab(e); return; }
    if (mod && k === 'k') { e.preventDefault(); paletteDialog(); return; }
    if (typing) {
      if (e.key === 'Escape') {
        e.target.blur();
        // one Escape leaves a field inside an open drawer and closes the drawer
        const side = NARROW.matches && drawerOpen();
        if (side && e.target.closest('.panel')) { setDrawer(null); $(side === 'left' ? 'toggleLeft' : 'toggleRight').focus(); }
      }
      return;
    }
    if (V3.walk && V3.visible) {
      if (e.key === 'Escape') { setWalk(false); return; }
      V3.keys.add(k === 'shift' ? 'shift' : k); if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault(); return;
    }
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); redo(); return; }
    if (mod && k === 'd') { e.preventDefault(); duplicateSel(); return; }
    if (mod && k === 'a') { e.preventDefault(); S.sel = new Set(floorItems().map(i => i.id)); renderAll(); return; }
    if (mod && k === 'c') { const sel = selectedItems(); if (sel.length) { S.clipboard = JSON.stringify(sel); toast(`Copied ${sel.length} ${sel.length === 1 ? 'piece' : 'pieces'}`); } return; }
    if (mod && k === 'v') { if (S.clipboard) { const src = JSON.parse(S.clipboard); change('Paste', () => { const [cx, cy] = viewCentre(); const ax = src.reduce((a, i) => a + i.x, 0) / src.length, ay = src.reduce((a, i) => a + i.y, 0) / src.length; const c = src.map(i => ({ ...i, id: uid('i'), f: S.view.floor, x: round1(i.x - ax + cx), y: round1(i.y - ay + cy) })); layout().items.push(...c); S.sel = new Set(c.map(i => i.id)); }); } return; }
    if (mod) return;
    // keys a focused control handles itself; Delete is left only to text fields (the typing check above)
    if ((e.key === ' ' || e.key === 'Enter') && e.target.closest && e.target.closest(CONTROLS)) return;
    if (ARROW_KEYS.includes(e.key) && e.target.closest && e.target.closest(ARROW_CONTROLS)) return;
    if (e.key === ' ') { spaceDown = true; $('plan').classList.add('panning'); e.preventDefault(); return; }
    if (e.key === 'Escape' && !$('layoutMenu').hidden) { toggleMenu(false, true); return; }
    if (e.key === 'Escape' && !$('moreMenu').hidden) { moreMenu(false, true); return; }
    if (e.key === 'Escape' && NARROW.matches && drawerOpen()) { const t = $(drawerOpen() === 'left' ? 'toggleLeft' : 'toggleRight'); setDrawer(null); t.focus(); return; }
    if (e.key === 'Escape') { if (S.view.tool !== 'select') setTool('select'); else { S.sel.clear(); S.selNote = null; S.selMeasure = null; renderAll(); } return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSel(); return; }
    if (e.key === '?') { shortcutsDialog(); return; }
    if (e.key === '`') { e.preventDefault(); setMode({ '2d': 'split', split: '3d', '3d': '2d' }[S.view.mode]); return; }
    if (e.key === '[' || e.key === ']') { e.preventDefault(); cycleSelection(e.key === ']' ? 1 : -1); return; }
    if (e.key === 'PageUp') { setFloor(Math.min(PLAN.length - 1, S.view.floor + 1)); return; }
    if (e.key === 'PageDown') { setFloor(Math.max(0, S.view.floor - 1)); return; }
    if (/^[1-5]$/.test(e.key)) { setFloor(+e.key - 1); return; }
    const arrows = { arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] }[k];
    if (arrows) {
      const sel = selectedItems().filter(i => !i.locked); if (!sel.length) { const st = 60 / cam.s; cam.x += arrows[0] * st; cam.y += arrows[1] * st; applyCam(); renderDynamic(); e.preventDefault(); return; }
      e.preventDefault(); const st = e.shiftKey ? 10 : 1;
      if (!H.nudge) begin(); sel.forEach(i => { i.x = round1(i.x + arrows[0] * st); i.y = round1(i.y + arrows[1] * st); });
      clearTimeout(H.nudge); H.nudge = setTimeout(flushNudge, 400);
      renderItems(); renderDynamic(); syncInspectorLive(); if (V3.ready) mark3d(false); return;
    }
    const map = { v: () => setTool('select'), h: () => setTool('pan'), m: () => setTool('measure'), n: () => setTool('note'), g: () => setToggle('grid'), s: () => setToggle('snap'), c: () => setToggle('clearances'), d: () => setToggle('dims'), l: () => setToggle('labels'), o: () => setToggle('underlay'), r: () => action(e.shiftKey ? 'rotL' : 'rotR'), k: () => action('lock'), '0': fitView, '=': () => zoomAt(1.25, svgW / 2, svgH / 2), '+': () => zoomAt(1.25, svgW / 2, svgH / 2), '-': () => zoomAt(0.8, svgW / 2, svgH / 2) };
    if (map[k]) { map[k](); e.preventDefault(); }
  });
  addEventListener('keyup', e => {
    const k = e.key.toLowerCase();
    V3.keys.delete(k); if (k === 'shift') V3.keys.delete('shift');
    if (e.key === ' ') { spaceDown = false; $('plan').classList.remove('panning'); }
  });
  addEventListener('blur', () => { V3.keys.clear(); spaceDown = false; });
}

/* ---------- wiring ---------- */
function bindUI() {
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => setMode(b.dataset.mode);
  for (const b of document.querySelectorAll('[data-tool]')) b.onclick = () => setTool(b.dataset.tool);
  for (const b of document.querySelectorAll('[data-toggle]')) b.onclick = () => setToggle(b.dataset.toggle);
  $('underlayOpacity').value = S.view.underlayOpacity;
  $('underlayOpacity').oninput = e => { S.view.underlayOpacity = +e.target.value; renderBase(); };
  $('underlayOpacity').onchange = () => setToggle('underlay', true);
  $('zoomIn').onclick = () => zoomAt(1.25, svgW / 2, svgH / 2);
  $('zoomOut').onclick = () => zoomAt(0.8, svgW / 2, svgH / 2);
  $('zoomFit').onclick = fitView;
  $('undoBtn').onclick = undo; $('redoBtn').onclick = redo;
  $('listBtn').onclick = listDialog; $('exportBtn').onclick = exportDialog; $('paletteBtn').onclick = paletteDialog; $('helpBtn').onclick = shortcutsDialog;
  $('customBtn').onclick = customDialog;
  $('warnBtn').onclick = () => { S.sel.clear(); S.selNote = null; S.selMeasure = null; renderAll(); setDrawer('right'); };
  $('projName').maxLength = NAME_MAX;
  $('projName').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } };
  $('projName').onchange = e => change('Rename project', () => { S.project.name = e.target.value.trim().slice(0, NAME_MAX) || '19 Stratford Road'; });
  $('toggleLeft').onclick = () => setDrawer(drawerOpen() === 'left' ? null : 'left');
  $('toggleRight').onclick = () => setDrawer(drawerOpen() === 'right' ? null : 'right');
  for (const b of document.querySelectorAll('[data-close-drawer]')) b.onclick = () => setDrawer(null);
  NARROW.addEventListener('change', () => { moreMenu(false); if (NARROW.matches) syncScrim(); else setDrawer(null); });
  syncScrim();
  // toasts follow the dialog when it or the window changes size
  new ResizeObserver(placeToasts).observe($('modal'));
  addEventListener('resize', placeToasts);
  for (const el of [$('planTools'), $('moreMenu'), document.querySelector('.views')]) bindFade(el);

  // library
  for (const b of document.querySelectorAll('[data-lib]')) b.onclick = () => { LIB.tab = b.dataset.lib; renderLibrary(); };
  // tablist keys (roving tabindex): Left/Right wrap, Home/End jump; the tab moved to is activated
  document.querySelector('.ptabs').addEventListener('keydown', e => {
    const tabs = [...document.querySelectorAll('[data-lib]')], i = tabs.indexOf(e.target);
    const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (i < 0 || j == null) return;
    e.preventDefault();
    const t = tabs[(j + tabs.length) % tabs.length]; LIB.tab = t.dataset.lib; renderLibrary(); t.focus();
  });
  $('libSearch').oninput = e => { LIB.q = e.target.value; renderLibrary(); };
  $('libChips').onclick = e => { const c = e.target.closest('[data-chip]'); if (!c) return; if (LIB.tab === 'mine') LIB.filter = c.dataset.chip; else LIB.cat = c.dataset.chip; renderLibrary(); };
  const list = $('libList');
  list.addEventListener('dragstart', e => { const c = e.target.closest('[data-ref]'); if (!c) return; e.dataTransfer.setData('text/x-ref', c.dataset.ref); e.dataTransfer.effectAllowed = 'copy'; });
  // Committing a focused note/field re-renders the list between press and release, and the browser then
  // sends no click: when that happened, add the pressed card on release instead.
  let lost = null;
  list.addEventListener('pointerdown', e => { const c = e.target.closest('[data-ref]'); lost = null; blurInspector(); if (c && !c.isConnected) lost = c.dataset.ref; });
  list.addEventListener('pointerup', () => { const ref = lost; lost = null; if (ref) addItem(ref); });
  list.addEventListener('click', e => { const c = e.target.closest('[data-ref]'); if (c) addItem(c.dataset.ref); });
  list.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.ref) { e.preventDefault(); addItem(e.target.dataset.ref); } });

  // 3D toolbar
  for (const b of document.querySelectorAll('[data-scope]')) b.onclick = () => {
    V3.scope = b.dataset.scope; for (const x of document.querySelectorAll('[data-scope]')) x.setAttribute('aria-pressed', String(x === b));
    $('explodeCtl').hidden = V3.scope !== 'house'; mark3d(true); autoFrame3d();
  };
  $('explode').oninput = e => { V3.explode = +e.target.value; mark3d(true); autoFrame3d(); };
  $('cutawayBtn').onclick = () => { V3.cutaway = !V3.cutaway; $('cutawayBtn').setAttribute('aria-pressed', String(V3.cutaway)); mark3d(true); };
  $('walkBtn').onclick = () => setWalk(!V3.walk);
  $('frameBtn').onclick = () => { if (V3.walk) setWalk(false); frame3d(); };
  // one undo step per picker session: snapshot when it is opened, record when it is closed
  const wall = $('wallColor');
  // pointerdown comes before the focus moves: commit a focused inspector field (e.g. note text) first
  let wallTok = null;
  const wallBegin = () => { blurInspector(); if (!owns(wallTok)) wallTok = begin(); };
  const wallCommit = () => { if (owns(wallTok)) commit('Wall colour'); wallTok = null; };
  wall.addEventListener('pointerdown', wallBegin); wall.addEventListener('focus', wallBegin);
  wall.oninput = e => { wallBegin(); S.project.settings.walls[PLAN[S.view.floor].id] = e.target.value; clearMats(); mark3d(true); };
  wall.onchange = wallCommit; wall.addEventListener('blur', wallCommit);

  bindInspector(); bindLayoutMenu(); bindModal(); bindKeys();
  for (const b of document.querySelectorAll('[data-toggle]')) b.setAttribute('aria-pressed', String(!!S.view[b.dataset.toggle]));
  $('legend').innerHTML = `<span><i style="background:transparent;border:2px dashed var(--bad)"></i>Fit issue</span><span><i style="background:repeating-linear-gradient(45deg,#3c8dbc55 0 2px,transparent 2px 5px);border:1px dashed #3c8dbc"></i>Space needed</span><span><i style="background:#2b6cb0"></i>Distance</span>`;
}
