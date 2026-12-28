// Test runner with glob discovery (code-split phase 0, scope 3.8).
//
// Replaces the hand-maintained tests/index.mjs registry (joint-hottest
// file in the repo; already caused silently-unrun suites once). Discovers
// tests/**/*.test.mjs, asserts the discovered count has not dropped below
// the known floor, and runs them with node's test runner.
//
// Usage: node scripts/run-tests.mjs [--group unit|app|replay] [substring ...]
//   --group runs one of three groups that together are the full suite, so CI
//   can run them side by side: replay = tests/replay-* (whole battles),
//   app = suites that drive headless Chrome, unit = everything else.
//   With substrings, only matching suites run (domain shard / single lane)
//   and the count floor is skipped. No args = full suite + count assertion.
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Floor, not exact count: adding a suite needs no edit here; deleting or
// renaming one so discovery silently loses it fails the gate. Raise the
// floor when suites are added in a batch (integrator, at merge).
const EXPECTED_MIN_SUITES = 93;

function discover(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...discover(p));
    else if (e.name.endsWith('.test.mjs')) out.push(relative(ROOT, p).split('\\').join('/'));
  }
  return out.sort();
}

const all = discover(join(ROOT, 'tests'));
const filters = process.argv.slice(2);
const at = filters.indexOf('--group');
const group = at >= 0 ? filters.splice(at, 2)[1] : null;
if (at >= 0 && !['unit', 'app', 'replay'].includes(group)) {
  console.error(`run-tests: unknown group ${group}, use unit, app or replay`);
  process.exit(1);
}
/** Every suite is in exactly one group, so no suite can fall between them. */
function groupOf(file) {
  if (file.startsWith('tests/replay-')) return 'replay';
  return /app-harness|BOE_CHROME|google-chrome|chromium|-geometry\.mjs/.test(readFileSync(join(ROOT, file), 'utf8')) ? 'app' : 'unit';
}
const selected = all.filter(f => (!group || groupOf(f) === group) && (!filters.length || filters.some(s => f.includes(s))));

if (!filters.length && all.length < EXPECTED_MIN_SUITES) {
  console.error(`run-tests: discovered ${all.length} suites, expected at least ${EXPECTED_MIN_SUITES} - a suite was deleted/renamed or discovery broke`);
  process.exit(1);
}
if (!selected.length) {
  console.error(`run-tests: no suites match ${filters.join(' ')} (discovered ${all.length})`);
  process.exit(1);
}
console.log(`run-tests: ${selected.length} suite(s)${group ? ` in group ${group}` : ''}${filters.length ? ` matching ${filters.join(' ')}` : ''} of ${all.length} discovered (floor ${EXPECTED_MIN_SUITES})`);
// BOE-067 / Ian Dec 25: wall-clock perf ceilings flake when suites run
// in parallel. The perf suite runs ALONE, after the rest, with median
// timings inside it. Ceilings unchanged.
const perf = selected.filter(f => f.includes('perf-path-queue'));
const rest = selected.filter(f => !f.includes('perf-path-queue'));
let status = 0;
if (rest.length) {
  const r = spawnSync(process.execPath, ['--test', ...rest], { cwd: ROOT, stdio: 'inherit' });
  status = r.status ?? 1;
}
if (perf.length) {
  console.log('run-tests: perf suite alone (BOE-067)');
  const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...perf], { cwd: ROOT, stdio: 'inherit' });
  status = status || (r.status ?? 1);
}
process.exit(status);
