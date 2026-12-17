/* ---------------------------------------------------------------------------
 * Boot.
 * ------------------------------------------------------------------------- */
function boot() {
  const loaded = loadProject();
  S.project = loaded.project;
  try { Object.assign(S.view, JSON.parse(localStorage.getItem(STORE_KEY + ':view') || '{}')); } catch { }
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
  const retheme = () => { baseKey = ''; renderPlan(); applyTheme3d(); MATS.clear(); if (V3.ready) mark3d(true); };
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);
  if (document.fonts) document.fonts.ready.then(() => { baseKey = ''; renderPlan(); });
}
boot();
// Small read-only handle for scripting and automated checks.
window.planner = { get state() { return S; }, layout, floorItems, selectedItems, get cam() { return cam; }, fitIssues, renderAll };
