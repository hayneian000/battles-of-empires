// Test runner with glob discovery (code-split phase 0, scope 3.8).
//
// Replaces the hand-maintained tests/index.mjs registry (joint-hottest
// file in the repo; already caused silently-unrun suites once). Discovers
// tests/**/*.test.mjs, asserts the discovered count has not dropped below
// the known floor, and runs them with node's test runner.
//
// Usage: node scripts/run-tests.mjs [substring ...]
//   With substrings, only matching suites run (domain shard / single lane)
//   and the count floor is skipped. No args = full suite + count assertion.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Floor, not exact count: adding a suite needs no edit here; deleting or
// renaming one so discovery silently loses it fails the gate. Raise the
// floor when suites are added in a batch (integrator, at merge).
const EXPECTED_MIN_SUITES = 30; // +terrain-water-roads (Lane D), +woods (Lane C), +observer (observer merge)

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
const selected = filters.length ? all.filter(f => filters.some(s => f.includes(s))) : all;

if (!filters.length && all.length < EXPECTED_MIN_SUITES) {
  console.error(`run-tests: discovered ${all.length} suites, expected at least ${EXPECTED_MIN_SUITES} - a suite was deleted/renamed or discovery broke`);
  process.exit(1);
}
if (!selected.length) {
  console.error(`run-tests: no suites match ${filters.join(' ')} (discovered ${all.length})`);
  process.exit(1);
}
console.log(`run-tests: ${selected.length} suite(s)${filters.length ? ` matching ${filters.join(' ')}` : ''} of ${all.length} discovered (floor ${EXPECTED_MIN_SUITES})`);
const r = spawnSync(process.execPath, ['--test', ...selected], { cwd: ROOT, stdio: 'inherit' });
process.exit(r.status ?? 1);
