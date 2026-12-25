// Cross-module integration invariants (lane P audit, Dec 24 2026).
// The audit (docs/TEST_AUDIT.md) found the pure modules well tested
// but the integration modules (hud/render/scene/input/combat/
// movement/ai/orders/morale/sim/battle/menu/units/core/siege) never
// imported by any suite - only named in static-contract greps, and
// src/siege.ts named by none. These pins cover the contract surfaces
// in docs/OWNERSHIP.md that a lane can break silently: DOM ids in
// index.html, CSS media-query scope (BOE-064), stepSim tick order,
// WALL_H single source, the player-formation automation boundary
// (BOE-006), siege order guards, and wall/earthwork segment-id
// namespaces (wallOccupant/earthOccupant share one predicate, so an
// id collision would cross-wire occupancy).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildWallSegments } from '../src/walls.ts';
import { buildEarthworkSegments } from '../src/earthworks.ts';
import { ALL_SCENARIOS } from './data-helper.mjs';
import { SIEGE } from '../src/data/custom.ts';

const root = new URL('..', import.meta.url).pathname;
const read = p => readFileSync(join(root, p), 'utf8');
const html = read('index.html');

function srcFiles(dir = 'src') {
  const out = [];
  for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) out.push(...srcFiles(p));
    else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
}
const SRC = srcFiles().map(p => [p, read(p)]);

// --- BOE-064: deployment panel CSS swallowed by unclosed media query
test('index.html CSS: braces balanced, deployPanel outside reduced-motion', () => {
  const style = html.match(/<style>([\s\S]*?)<\/style>/)[1]
    .replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0, minDepth = 0;
  for (const ch of style) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    minDepth = Math.min(minDepth, depth);
  }
  // Known-bad ceiling BOE-081: one orphan declaration block + extra
  // closing brace at index.html:55 (browsers drop it; later rules
  // mask it). Exactly -1, no worse. Fixing index.html is outside
  // lane P; when fixed, tighten both asserts to 0. An unclosed
  // media query (BOE-064) pushes final depth above this ceiling.
  assert.equal(minDepth, -1, `CSS brace depth floor ${minDepth}, expected known-bad -1 (BOE-081)`);
  assert.equal(depth, -1, `CSS final brace depth ${depth}: unclosed block (BOE-064) or new orphan`);
  // Every @media block must close; #deployPanel rules must not live
  // inside prefers-reduced-motion (that was the Dec 24 bug: panel
  // unstyled, Start Battle unreachable in normal rendering).
  let idx = 0, deployOutside = 0;
  while (true) {
    const m = style.indexOf('@media', idx);
    if (m < 0) break;
    const open = style.indexOf('{', m);
    let d = 0, end = open;
    for (; end < style.length; end++) {
      if (style[end] === '{') d++;
      else if (style[end] === '}' && --d === 0) break;
    }
    assert.ok(end < style.length, `@media at ${m} never closes`);
    const header = style.slice(m, open), body = style.slice(open, end);
    if (header.includes('prefers-reduced-motion')) {
      assert.ok(!body.includes('#deployPanel'),
        '#deployPanel inside reduced-motion block (BOE-064)');
    }
    idx = end + 1;
  }
  deployOutside = (style.match(/#deployPanel/g) || []).length;
  assert.ok(deployOutside >= 3, `deployPanel rules missing (${deployOutside})`);
});

test('index.html ids: no duplicates except known-bad customCard x3 (BOE-065)', () => {
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  const counts = {};
  for (const id of ids) counts[id] = (counts[id] || 0) + 1;
  const dupes = Object.entries(counts).filter(([, n]) => n > 1);
  // Ceiling, not approval: fixing index.html is outside lane P.
  // When BOE-065 is fixed this must tighten to dupes == [].
  assert.deepEqual(dupes, [['customCard', 3]],
    `duplicate ids changed: ${JSON.stringify(dupes)}`);
});

test('DOM ids queried in src exist in index.html or are created in src', () => {
  const htmlIds = new Set([...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]));
  const allSrc = SRC.map(([, s]) => s).join('\n');
  const missing = [];
  for (const [file, s] of SRC) {
    for (const m of s.matchAll(/getElementById\('([^']+)'\)|querySelector\('#([A-Za-z0-9_-]+)'\)|\$\('#([A-Za-z0-9_-]+)'\)/g)) {
      const id = m[1] || m[2] || m[3];
      if (htmlIds.has(id)) continue;
      const created = allSrc.includes(`id="${id}"`) || allSrc.includes(`id='${id}'`) ||
        allSrc.includes(`.id = '${id}'`) || allSrc.includes(`.id="${id}"`);
      if (!created) missing.push(`${id} (${file})`);
    }
  }
  assert.deepEqual(missing, [], `queried DOM ids with no element: ${missing.join(', ')}`);
});

// --- sim tick order is a contract surface (OWNERSHIP.md #3)
test('stepSim tick order: ai/morale, movement, separation, fire, melee, physics, siege, objectives', () => {
  const sim = read('src/sim.ts');
  const body = sim.slice(sim.indexOf('export function stepSim'));
  const order = ['updateAI(u, dt); updateMorale(u, dt)', 'updateUnitMovement(u, dt)',
    'applySeparation(G.sepAcc)', 'updateFire(u, dt)', 'updateMeleeAndCharges(dt)',
    'G.scheduledHits', 'updatePhysics(dt)', 'updateSiegeSystems(dt)', 'checkObjectives(dt)'];
  let last = -1;
  for (const step of order) {
    const at = body.indexOf(step);
    assert.ok(at > last, `tick step out of order or missing: ${step}`);
    last = at;
  }
});

test('WALL_H has one definition (sim.ts) and wall consumers import it', () => {
  const defs = SRC.filter(([, s]) => /(?:export\s+)?const WALL_H\s*=/.test(s)).map(([f]) => f);
  assert.deepEqual(defs, ['src/sim.ts'], `WALL_H defined in ${defs}`);
  for (const f of ['src/scene.ts', 'src/movement.ts', 'src/input.ts']) {
    assert.match(read(f), /import \{[^}]*WALL_H[^}]*\} from '\.\/sim'/,
      `${f} must import WALL_H, not hard-code wall height (BOE-025)`);
  }
});

// --- BOE-006: formation/ammo manual for the player, always
test('automation boundary: AI auto-formation unreachable for player units', () => {
  const ai = read('src/ai.ts');
  assert.match(ai, /export function aiControlled\(u: Unit\): boolean \{ return G\.aiVsAi \|\| u\.side !== G\.playerSide; \}/);
  const updateAI = ai.slice(ai.indexOf('export function updateAI'));
  const guard = updateAI.indexOf('if (!aiControlled(u)) { updatePlayerDefaultBehavior(u, dt); return; }');
  assert.ok(guard >= 0, 'updateAI aiControlled guard missing');
  const firstFormation = updateAI.indexOf('setFormation(');
  assert.ok(firstFormation > guard,
    'setFormation reachable before aiControlled guard: player formation could auto-change');
  const behavior = ai.slice(ai.indexOf('export function updatePlayerDefaultBehavior'),
    ai.indexOf('export function updateAI'));
  assert.ok(!behavior.includes('setFormation('),
    'player default behaviour sets formation (Ian: formation manual always)');
});

// --- siege.ts: previously named by zero suites
test('siege order guards: mounted/artillery refused, occupant capacity, enemy attacks', () => {
  const siege = read('src/siege.ts');
  for (const fn of ['orderToWall', 'orderToEarthwork']) {
    const body = siege.slice(siege.indexOf(`export function ${fn}`));
    const head = body.slice(0, body.indexOf('\n}\n') > 0 ? body.indexOf('\n}\n') : 4000);
    assert.match(head, /u\.def\.mounted && !u\.dismounted/, `${fn}: cavalry guard`);
    assert.match(head, /u\.def\.artillery/, `${fn}: artillery guard`);
    assert.match(head, /occ\.side === u\.side/, `${fn}: same-side occupant refusal`);
    assert.match(head, /occ\.side !== u\.side\) \{ orderAttack/, `${fn}: enemy occupant attacks`);
  }
  assert.match(siege, /feat\?\.destroyed/, 'breached work refuses garrison');
  assert.match(siege, /aliveMen\(u\) > seg\.capacityMen \* 1\.7/, 'oversize unit refused a segment');
  assert.match(siege, /export function leaveWorksTo/, 'leave-works path exists');
  assert.match(siege, /seg\.accessX/, 'leave via rear access, not over the crest');
});

test('wall and earthwork segment ids are disjoint namespaces', () => {
  const wallIds = new Set();
  for (const sc of [SIEGE, ...ALL_SCENARIOS]) {
    for (const s of buildWallSegments(sc.features, sc.objective?.z ?? -100).segments) {
      assert.match(s.id, /^(seg|gate)\d+$/, `wall segment id ${s.id}`);
      wallIds.add(s.id);
    }
  }
  let earthCount = 0;
  for (const sc of [SIEGE, ...ALL_SCENARIOS]) {
    for (const s of buildEarthworkSegments(sc.features)) {
      assert.match(s.id, /^ew\d+-/, `earthwork segment id ${s.id}`);
      assert.ok(!wallIds.has(s.id), `segment id collision: ${s.id}`);
      earthCount++;
    }
  }
  assert.ok(wallIds.size > 0 && earthCount > 0,
    `namespaces exercised: wall=${wallIds.size} earth=${earthCount}`);
});
