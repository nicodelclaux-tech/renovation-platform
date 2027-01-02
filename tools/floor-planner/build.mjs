// Build the planner into one self-contained HTML file (works offline).
//   node build.mjs   →   stratford-road-planner.html
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const read = p => readFileSync(join(root, p), 'utf8');
const plan = JSON.parse(read('src/plan-data.json'));
const underlay = Object.fromEntries(plan.map(f => [f.id, 'data:image/webp;base64,' + readFileSync(join(root, 'src/underlay', f.id + '.webp')).toString('base64')]));
const data = `const PLAN = ${JSON.stringify(plan)};\nconst UNDERLAY = ${JSON.stringify(underlay)};`.replace(/</g, '\\u003c');
const vendor = ['vendor/three.min.js', 'vendor/OrbitControls.js', 'vendor/GLTFExporter.js', 'vendor/RoomEnvironment.js'].map(read).join('\n;\n');
// the 3D realism parts register into view3d.js's seam (BUILDING_PARTS, FURNITURE_OVERRIDES, LIGHTING_HOOKS)
const parts = ['ceilings.js', 'windows.js', 'doors.js', 'skirting.js', 'fireplace.js', 'furniture.js', 'daylight.js'].map(f => 'parts/' + f);
const app = ['catalog.js', 'icons.js', 'core.js', 'walk.js', 'plan2d.js', 'view3d.js', ...parts, 'export.js', 'ui.js', 'app.js'].map(f => `// ---- ${f}\n` + read('src/js/' + f)).join('\n');
const html = read('src/index.html')
  .replace('/*STYLE*/', () => read('src/styles.css'))
  .replace('/*DATA*/', () => data)
  .replace('/*VENDOR*/', () => vendor.replace(/<\/script/gi, '<\\/script'))
  .replace('/*APP*/', () => `{\n${app}\n}`);
const out = join(root, 'stratford-road-planner.html');
writeFileSync(out, html);
console.log(`Wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
