// Shared helpers for the Playwright regression tests (see run.mjs for the conventions).
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

export const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'stratford-road-planner.html');
export const URL = pathToFileURL(FILE).href;
export const STORE_KEY = 'stratford-planner-v2';

// require() (unlike import) honours NODE_PATH, where the preinstalled playwright lives.
const { chromium, devices } = createRequire(import.meta.url)('playwright');
export { devices };
const opened = new Set();

/**
 * Launch Chromium with a fresh context and load the built planner.
 *   viewport     {width, height}; defaults to 1440×900
 *   storage      {key: string} written to localStorage once, before the first load (not on reloads)
 *   initScript   function or source string run before every page script (on every load)
 *   colorScheme  'light' | 'dark'
 *   device       optional Playwright device descriptor (e.g. devices['iPhone 13']): its user agent,
 *                touch, mobile flag and pixel ratio are used; an explicit viewport still wins
 * Returns {browser, context, page, errors}. `errors` collects page errors and console errors
 * (messages containing "GPU stall" are ignored).
 */
export async function open({ viewport, storage, initScript, colorScheme, device } = {}) {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const h = { browser };
  opened.add(h);
  const vp = viewport || (device && device.viewport) || { width: 1440, height: 900 };
  const context = await browser.newContext({ deviceScaleFactor: 1, ...(device || {}), viewport: vp, acceptDownloads: true, ...(colorScheme ? { colorScheme } : {}) });
  if (storage) {
    await context.addInitScript(entries => {
      if (sessionStorage.getItem('__test-seeded')) return;
      sessionStorage.setItem('__test-seeded', '1');
      for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
    }, storage);
  }
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('GPU stall')) errors.push('console: ' + m.text()); });
  await page.goto(URL);
  await page.waitForFunction(() => !!window.planner, null, { timeout: 15000 });
  return Object.assign(h, { context, page, errors });
}

/** Close one handle from open(), or every browser still open when called without arguments. */
export async function close(h) {
  const list = h ? [h] : [...opened];
  for (const x of list) { opened.delete(x); await x.browser.close().catch(() => {}); }
}

/** assert(cond, msg); assert.equal(actual, expected, msg) uses strict equality. */
export function assert(cond, msg = 'assertion failed') { if (!cond) throw new Error(msg); }
assert.equal = (actual, expected, msg = 'values differ') => {
  if (actual !== expected) throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};
