/* ---------------------------------------------------------------------------
 * Boot.
 * ------------------------------------------------------------------------- */
function boot() {
  const loaded = loadProject();
  S.project = loaded.project;
  try {
    // only the keys saveView writes, with the expected types
    const v = JSON.parse(localStorage.getItem(STORE_KEY + ':view') || '{}');
    if (v && typeof v === 'object') {
      for (const k of ['grid', 'snap', 'clearances', 'dims', 'labels']) if (typeof v[k] === 'boolean') S.view[k] = v[k];
      if (typeof v.underlayOpacity === 'number' && Number.isFinite(v.underlayOpacity)) S.view.underlayOpacity = Math.min(1, Math.max(0, v.underlayOpacity));
    }
  } catch { }
  S.view.underlay = false;
  buildRasters();
  bindUI();
  setupPlan();
  $('fileIn').onchange = e => { const f = e.target.files[0]; if (f) importFile(f); e.target.value = ''; };
  $('wallColor').value = S.project.settings.walls[PLAN[S.view.floor].id] || '#efebe4';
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
window.planner = { get state() { return S; }, layout, floorItems, selectedItems, get cam() { return cam; }, fitIssues, renderAll, get v3() { return V3; }, get plan() { return PLAN; }, toast, floorSVG, exportPDF, printSheetHtml, get pdfPages() { return lastPdfPages; } };
