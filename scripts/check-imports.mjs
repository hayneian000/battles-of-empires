// Import-rule check (code-split phase 0, CODE_SPLIT_SCOPE.md 3.1).
//
// Parses static imports under src/, builds the module graph, and reports:
//   - import cycles (fundamental/cycle-basis count; plus SCC summary)
//   - domain-arrow violations against docs/ownership.json mayImport/external
//   - files over the size budget (warn >700 lines, fail-candidate >1000)
//   - fan-in/fan-out for the hub files (core, hud)
//
// Phase 0/1: report-only, exit 0 - the current graph has known cycles and
// arrows that phases 1-3 remove. `--strict` exits 1 on any cycle, arrow
// violation, or non-exempt file over the fail budget; phase 3 flips
// gate:fast to --strict once cycles reach 0.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const strict = process.argv.includes('--strict');
const ownership = JSON.parse(readFileSync(join(ROOT, 'docs/ownership.json'), 'utf8'));

export function globToRegExp(glob) {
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
const domainMatchers = Object.entries(ownership.domains).map(([name, d]) => ({
  name, ...d, res: d.paths.map(globToRegExp),
}));
export function domainOf(rel) {
  const hits = domainMatchers.filter(d => d.res.some(re => re.test(rel))).map(d => d.name);
  return hits;
}

function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

const files = walk(join(ROOT, 'src')).sort();
const rel = p => relative(ROOT, p).split('\\').join('/');
const nodes = new Map(); // rel -> {imports:Set<rel>, external:Set<string>, lines}
const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;

for (const f of files) {
  const text = readFileSync(f, 'utf8');
  const imports = new Set(), external = new Set();
  for (const m of text.matchAll(IMPORT_RE)) {
    const spec = m[1];
    if (!spec.startsWith('.')) { external.add(spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/')); continue; }
    let target = resolve(dirname(f), spec);
    if (!target.endsWith('.ts')) target += '.ts';
    try { statSync(target); imports.add(rel(target)); }
    catch {
      // Directory import (./data/units) resolves to its index.ts.
      const idx = resolve(dirname(f), spec, 'index.ts');
      try { statSync(idx); imports.add(rel(idx)); }
      catch { console.log(`WARN unresolved import ${rel(f)} -> ${spec}`); }
    }
  }
  // import.meta.glob('./battles/*.ts') is a dependency the import regex
  // cannot see; add the globbed files as edges so cycles/arrows stay honest.
  for (const m of text.matchAll(/import\.meta\.glob\('([^']+)'/g)) {
    const dir = resolve(dirname(f), m[1].replace(/\/\*\.ts$/, ''));
    try {
      for (const name of readdirSync(dir)) if (name.endsWith('.ts')) imports.add(rel(join(dir, name)));
    } catch { console.log(`WARN unresolved glob ${rel(f)} -> ${m[1]}`); }
  }
  nodes.set(rel(f), { imports, external, lines: text.split('\n').length });
}

// Fan-in / fan-out
const fanIn = new Map([...nodes.keys()].map(k => [k, 0]));
for (const { imports } of nodes.values()) for (const t of imports) fanIn.set(t, (fanIn.get(t) ?? 0) + 1);

// Fundamental cycles: back edges of a DFS spanning forest. Each back edge
// closes exactly one cycle; the count is the cycle-basis dimension
// (E - V + components inside SCCs). Elementary-cycle enumeration is not
// used: on this graph it explodes combinatorially (the scope doc's "46"
// is not reproducible that way), while the basis count is stable,
// order-independent in total, and drops by one per cycle edge removed.
const cycles = [];
{
  const state = new Map(); // 1 = on DFS stack, 2 = done
  const parent = new Map();
  const dfs = v => {
    state.set(v, 1);
    for (const w of [...nodes.get(v).imports].sort()) {
      if (!state.has(w)) { parent.set(w, v); dfs(w); }
      else if (state.get(w) === 1) {
        const path = [v];
        for (let x = v; x !== w; x = parent.get(x)) path.unshift(parent.get(x));
        cycles.push([...path, w]);
      }
    }
    state.set(v, 2);
  };
  for (const v of [...nodes.keys()].sort()) if (!state.has(v)) dfs(v);
}

// SCCs (Tarjan) - the coarse "how tangled" number alongside cycle count.
let index = 0; const idx = new Map(), low = new Map(), onStack = new Set(), tarjan = [], sccs = [];
function strongconnect(v) {
  idx.set(v, index); low.set(v, index); index++;
  tarjan.push(v); onStack.add(v);
  for (const w of nodes.get(v).imports) {
    if (!idx.has(w)) { strongconnect(w); low.set(v, Math.min(low.get(v), low.get(w))); }
    else if (onStack.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
  }
  if (low.get(v) === idx.get(v)) {
    const scc = []; let w;
    do { w = tarjan.pop(); onStack.delete(w); scc.push(w); } while (w !== v);
    if (scc.length > 1) sccs.push(scc.sort());
  }
}
for (const v of nodes.keys()) if (!idx.has(v)) strongconnect(v);

// Arrow violations
const violations = [];
for (const [file, { imports, external }] of nodes) {
  const [domain] = domainOf(file);
  if (!domain) { violations.push(`${file}: no domain in ownership.json`); continue; }
  const rule = domainMatchers.find(d => d.name === domain);
  for (const t of imports) {
    const [td] = domainOf(t);
    if (td && !rule.mayImport.includes(td)) violations.push(`${file} (${domain}) -> ${t} (${td})`);
  }
  for (const ext of external)
    if (!rule.external.includes(ext)) violations.push(`${file} (${domain}) -> external '${ext}'`);
}

// Size budget
const { warnLines, failLines } = ownership.sizeBudget;
const exempt = new Set(ownership.sizeExempt);
const oversize = [...nodes].filter(([, n]) => n.lines > warnLines)
  .sort((a, b) => b[1].lines - a[1].lines);
const failSize = oversize.filter(([f, n]) => n.lines > failLines && !exempt.has(f));

console.log(`check-imports: ${nodes.size} modules, ${[...nodes.values()].reduce((s, n) => s + n.imports.size, 0)} internal edges`);
console.log(`cycles: ${cycles.length} fundamental (cycle-basis), ${sccs.length} SCC(s)${sccs.length ? ` largest ${Math.max(...sccs.map(s => s.length))} modules` : ''}`);
for (const scc of sccs) console.log(`  SCC: ${scc.join(', ')}`);
if (process.argv.includes('--cycles')) for (const c of cycles) console.log(`  cycle: ${c.join(' -> ')}`);
console.log(`arrow violations: ${violations.length}`);
if (process.argv.includes('--arrows')) for (const v of violations) console.log(`  arrow: ${v}`);
else {
  const byPair = {};
  for (const v of violations) { const m = v.match(/\((\w+)\) -> .*?\((\w+)\)/) || v.match(/\((\w+)\) -> external/); const k = m ? (m[2] ? `${m[1]}->${m[2]}` : `${m[1]}->external`) : 'other'; byPair[k] = (byPair[k] ?? 0) + 1; }
  for (const [k, n] of Object.entries(byPair).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${n}`);
}
console.log(`size: warn >${warnLines}, fail >${failLines} (exempt: ${[...exempt].join(', ')})`);
for (const [f, n] of oversize) console.log(`  ${n.lines > failLines ? 'FAIL-SIZE' : 'warn-size'} ${f}: ${n.lines} lines${exempt.has(f) ? ' (exempt)' : ''}`);
for (const hub of ['src/core.ts', 'src/hud.ts'])
  if (nodes.has(hub)) console.log(`hub ${hub}: fan-in ${fanIn.get(hub)}, fan-out ${nodes.get(hub).imports.size}`);
const topFanIn = [...fanIn].sort((a, b) => b[1] - a[1]).slice(0, 5);
console.log(`top fan-in: ${topFanIn.map(([f, n]) => `${f}=${n}`).join(' ')}`);

if (strict && (cycles.length || violations.length || failSize.length)) {
  console.log('check-imports --strict: FAIL');
  process.exit(1);
}
console.log(`check-imports: ${strict ? 'OK (strict)' : 'report-only (phase 0/1; --strict to enforce)'}`);
