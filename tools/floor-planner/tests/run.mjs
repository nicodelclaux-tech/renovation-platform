// Regression test runner:   node tests/run.mjs [filter]
//
// Conventions
// - Every tests/*.test.mjs file is imported in name order and each of its NAMED EXPORTED
//   async functions is one test, run in sequence (alphabetical by export name, as module namespaces list them). Default exports are ignored.
// - A test opens its own browser with open() from ./helpers.mjs (fresh context every time)
//   and throws (e.g. via assert) to fail. The runner closes any browser a test leaves open.
// - Tests run against the built file, so run `node build.mjs` first after changing src/.
// - An optional argument filters tests by "file › name" substring.
// The process exits non-zero if any test fails.
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { close } from './helpers.mjs';

const dir = dirname(fileURLToPath(import.meta.url));
const filter = process.argv[2] || '';
let pass = 0, fail = 0;
for (const file of readdirSync(dir).filter(f => f.endsWith('.test.mjs')).sort()) {
  const mod = await import(pathToFileURL(join(dir, file)).href);
  for (const [name, fn] of Object.entries(mod)) {
    if (typeof fn !== 'function' || name === 'default') continue;
    const label = `${file.replace(/\.test\.mjs$/, '')} › ${name}`;
    if (filter && !label.includes(filter)) continue;
    const t0 = Date.now();
    try { await fn(); pass++; console.log(`  ok    ${label} (${Date.now() - t0} ms)`); }
    catch (e) { fail++; console.log(`  FAIL  ${label}\n        ${String(e && e.stack || e).split('\n').slice(0, 4).join('\n        ')}`); }
    finally { await close(); }
  }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
