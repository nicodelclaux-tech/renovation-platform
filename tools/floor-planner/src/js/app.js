/* ---------------------------------------------------------------------------
 * Boot.
 * ------------------------------------------------------------------------- */
function boot() {
  const loaded = loadProject();
  S.project = loaded.project;
  let saved = {};
  try { saved = normaliseView(JSON.parse(localStorage.getItem(STORE_KEY + ':view') || '{}')); } catch { }
  Object.assign(S.view, saved);
  // a first visit opens in Split on a laptop screen, in Plan on narrow ones; a saved choice wins
  if (!saved.mode) S.view.mode = NARROW.matches ? '2d' : 'split';
  S.view.underlay = false;
  buildRasters();
  bindUI();
  setupPlan();
  setSplit(S.view.split, false);
  setMode(S.view.mode, false);
  $('fileIn').onchange = e => { const f = e.target.files[0]; if (f) importFile(f); e.target.value = ''; };
  renderAll();
  if (loaded.changed) save();
  if (loaded.notice) toast(loaded.notice);
  addEventListener('pagehide', flushSave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
  // theme follows the viewer's setting
  const retheme = () => { baseKey = ''; renderPlan(); applyTheme3d(); clearMats(); if (V3.ready) mark3d(true); };
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);
  if (document.fonts) document.fonts.ready.then(() => { baseKey = ''; textMemo.clear(); renderPlan(); });
}
boot();
// Small read-only handle for scripting and automated checks.
window.planner = { get state() { return S; }, layout, floorItems, selectedItems, get cam() { return cam; }, fitIssues, renderAll, get v3() { return V3; }, get plan() { return PLAN; }, toast, floorSVG, exportPDF, get pdfPages() { return lastPdfPages; } };
