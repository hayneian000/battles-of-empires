// Ownership-map check (code-split phase 0, CODE_SPLIT_SCOPE.md 3.6).
//
// No args (gate:fast): validate docs/ownership.json covers every src file
// exactly once, so the map can never silently go stale (the cinematic.ts /
// terrain-field.ts failure mode).
//
// --domain <name> [--base <ref>]: check the branch diff against <base>
// (default main) touches only that domain's paths. tests/** and
// docs/changelog/** are universal (own test file + changelog fragment);
// the integrator domain and integratorOnly paths require --domain app
// (or contracts, for src/contracts/**).
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ownership = JSON.parse(readFileSync(join(ROOT, 'docs/ownership.json'), 'utf8'));

// Glob/domain helpers duplicated from check-imports.mjs so each script is
// standalone (importing check-imports would run its report).
function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
      else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}
const domainMatchers = Object.entries(ownership.domains).map(([name, d]) => ({ name, res: d.paths.map(globToRegExp) }));
function domainOf(rel) { return domainMatchers.filter(d => d.res.some(re => re.test(rel))).map(d => d.name); }

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };

function walk(dir, suffix) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, suffix));
    else if (!suffix || e.name.endsWith(suffix)) out.push(relative(ROOT, p).split('\\').join('/'));
  }
  return out;
}

// 1. Map completeness: every src/**/*.ts in exactly one domain.
let failed = false;
for (const f of walk(join(ROOT, 'src'), '.ts')) {
  const hits = domainOf(f);
  if (hits.length !== 1) { console.log(`ownership: ${f} in ${hits.length} domains (${hits.join(', ') || 'none'})`); failed = true; }
}
for (const [name, d] of Object.entries(ownership.domains))
  if (!d.paths?.length || !d.owner) { console.log(`ownership: domain ${name} missing paths/owner`); failed = true; }
if (!failed) console.log(`ownership: map OK, ${Object.keys(ownership.domains).length} domains cover all src files exactly once`);

// 2. Optional branch-diff check.
const domain = opt('--domain');
if (domain) {
  if (!ownership.domains[domain]) { console.log(`ownership: unknown domain '${domain}'`); process.exit(1); }
  const base = opt('--base') ?? 'main';
  const diff = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(Boolean);
  const universal = [/^tests\//, /^docs\/changelog\//];
  const integratorRes = ownership.integratorOnly.map(globToRegExp);
  const isIntegrator = domain === 'app' || domain === 'contracts';
  for (const f of diff) {
    if (universal.some(re => re.test(f))) continue;
    if (integratorRes.some(re => re.test(f)) && !isIntegrator) {
      console.log(`ownership: ${f} is integrator-only, branch domain is ${domain}`); failed = true; continue;
    }
    const hits = domainOf(f);
    if (!hits.includes(domain) && !(isIntegrator && hits.length)) {
      console.log(`ownership: ${f} (${hits.join(', ') || 'unmapped'}) outside domain ${domain}`); failed = true;
    }
  }
  console.log(`ownership: diff vs ${base}: ${diff.length} files, domain ${domain}: ${failed ? 'FAIL' : 'OK'}`);
}
process.exit(failed ? 1 : 0);
