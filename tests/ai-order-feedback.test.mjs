// Lane O: AI commit hysteresis, order ack/preview, rout explanations.
// Audit findings pinned here:
// - Reserve set committed=true but its branch ignored the flag, so a
//   committed reserve un-committed when the trigger cleared
//   (engagement ended / strength ratio crossed back over .82).
//   Counterattack had no latch; flank cavalry re-picked targets by
//   raw score each ~1s tick (near-equal targets flip-flopped);
//   square/testudo formed/unformed on one distance boundary.
// - Tap-move acked marker+drum only: no distance/path cost/blocked
//   reason; attack acked target name only; preview said BLOCKED
//   without naming why.
// - Rout toast/journal named no cause; rally countdown in the panel
//   promised a rally even when enemy proximity / low morale blocked it.
// Pure cores extracted exactly as run (ai.ts/orders.ts cannot be
// imported by node); ballistics helpers imported for real; wiring
// asserted as static contract (hud/input/morale pattern).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { rallyRead, routReasons } from '../src/ballistics.ts';

function extract(file, beginMark, endMark) {
  const src = readFileSync(new URL(file, import.meta.url), 'utf8');
  const begin = src.indexOf(beginMark);
  const end = src.indexOf(endMark);
  assert.ok(begin > 0 && end > begin, `pure core markers present in ${file}`);
  const js = ts.transpileModule(src.slice(begin, end), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}
const ai = extract('../src/ai.ts',
  '// === PURE COMMIT CORE BEGIN ===', '// === PURE COMMIT CORE END ===');
const ord = extract('../src/orders.ts',
  '// === PURE ORDER ACK CORE BEGIN ===', '// === PURE ORDER ACK CORE END ===');
const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const input = readFileSync(new URL('../src/input.ts', import.meta.url), 'utf8');
const morale = readFileSync(new URL('../src/morale.ts', import.meta.url), 'utf8');
const aiSrc = readFileSync(new URL('../src/ai.ts', import.meta.url), 'utf8');

test('reserve commit latches: trigger clearing never un-commits', () => {
  // enter thresholds unchanged
  assert.equal(ai.reserveCommits(false, true, 1.2, 300), true, 'friends engaged');
  assert.equal(ai.reserveCommits(false, false, 0.81, 300), true, 'losing');
  assert.equal(ai.reserveCommits(false, false, 1.2, 84), true, 'enemy close');
  assert.equal(ai.reserveCommits(false, false, 1.2, 300), false, 'holds in reserve');
  // the flip-flop: committed, then engagement ends and ratio recovers
  assert.equal(ai.reserveCommits(true, false, 1.4, 400), true, 'latched');
  // oscillating ratio around .82 cannot toggle a committed reserve
  let committed = false;
  const seq = [];
  for (const ratio of [0.9, 0.81, 0.85, 0.8, 0.95, 1.1]) {
    committed = ai.reserveCommits(committed, false, ratio, 300);
    seq.push(committed);
  }
  assert.deepEqual(seq, [false, true, true, true, true, true]);
});

test('counterattack commit latches the same way', () => {
  assert.equal(ai.counterattackCommits(false, 77, false), true);
  assert.equal(ai.counterattackCommits(false, 200, true), true);
  assert.equal(ai.counterattackCommits(false, 200, false), false);
  assert.equal(ai.counterattackCommits(true, 400, false), true, 'latched');
});

test('flank target stickiness: near-equal scores do not flip-flop', () => {
  const cands = [{ id: 1, score: 200 }, { id: 2, score: 215 }];
  assert.equal(ai.stickyTargetId(cands, 1), 1, 'keeps current within margin');
  assert.equal(ai.stickyTargetId(cands, null), 2, 'no current: best wins');
  assert.equal(ai.stickyTargetId(
    [{ id: 1, score: 200 }, { id: 2, score: 240 }], 1), 2,
    'clearly better target still takes over');
  assert.equal(ai.stickyTargetId(cands, 99), 2, 'dead/gone target never sticks');
  assert.equal(ai.stickyTargetId([], 1), null);
  // alternating raw-best by 10 points: pick never changes
  let pick = 1;
  for (let i = 0; i < 6; i++) {
    const a = 200 + (i % 2) * 10, b = 210 - (i % 2) * 10;
    pick = ai.stickyTargetId([{ id: 1, score: a }, { id: 2, score: b }], pick);
    assert.equal(pick, 1);
  }
});

test('formation hysteresis: threat on the boundary cannot flip square/testudo', () => {
  // square: form <88, unform >118
  assert.equal(ai.bracedWanted(false, 87, 88, 118), true);
  assert.equal(ai.bracedWanted(false, 95, 88, 118), false);
  assert.equal(ai.bracedWanted(true, 95, 88, 118), true, 'stays formed in band');
  assert.equal(ai.bracedWanted(true, 119, 88, 118), false);
  let active = false;
  for (const d of [120, 90, 87, 92, 86, 100, 117, 119]) {
    active = ai.bracedWanted(active, d, 88, 118);
  }
  assert.equal(active, false, 'one form, one unform across oscillation');
});

test('move ack: distance, path cost, reason, facing, blocked', () => {
  const clear = { status: 'ok', length: 142.4, cost: 150, reason: '',
    tooltip: 'clear route · 142m', narrowed: false };
  assert.equal(ord.moveAckText('Boyars', 1, clear, null),
    'Boyars: moving 142m.');
  assert.equal(ord.moveAckText('Boyars', 3, clear, Math.PI / 2),
    '3 units: moving 142m, facing 90°.');
  const marsh = { ...clear, cost: 142 * 1.9,
    reason: 'through marsh - slow, disordered' };
  assert.match(ord.moveAckText('Boyars', 1, marsh, null),
    /moving 142m, slow going - through marsh/);
  const blocked = { status: 'unreachable', length: 60, cost: 60,
    reason: 'deep water blocks the way; nearest reachable ground marked',
    tooltip: '', narrowed: false };
  assert.match(ord.moveAckText('Boyars', 1, blocked, 0),
    /blocked - deep water.*60m to nearest reachable ground, facing 0°/);
  assert.equal(ord.moveAckText('Boyars', 1,
    { ...clear, status: 'already', length: 0 }, null),
    'Boyars: already there.');
  assert.match(ord.moveAckText('Boyars', 1,
    { ...clear, provisional: true }, null), /routing…/);
  assert.equal(ord.moveAckText('Boyars', 1, null, null), 'Boyars: moving.');
});

test('attack ack: melee/fire/range state named', () => {
  assert.equal(ord.attackAckText('Boyars', 1, 'Janissaries', 86, true, null),
    'Boyars: charging Janissaries (86m).');
  assert.equal(ord.attackAckText('Archers', 2, 'Azaps', 210, false, 150),
    '2 units: advancing on Azaps (210m, range 150m).');
  assert.equal(ord.attackAckText('Archers', 1, 'Azaps', 120, false, 150),
    'Archers: firing on Azaps (120m, in range).');
});

test('preview blocked reason names the cause', () => {
  const feats = [{ kind: 'wall', x: 0, z: -70, w: 200, d: 6, destroyed: false },
    { kind: 'supply', x: 50, z: 50, w: 10, d: 10, destroyed: true }];
  assert.equal(ord.blockedReasonAt(10, -70, feats, false), 'the wall');
  assert.equal(ord.blockedReasonAt(50, 50, feats, false), null,
    'destroyed feature does not block');
  assert.equal(ord.blockedReasonAt(0, 0, feats, true), 'deep water');
  assert.equal(ord.blockedReasonAt(300, 0, feats, false), 'off the field');
  assert.equal(ord.blockedReasonAt(0, 0, feats, false), null);
});

test('rout reasons: top named factors by moraleTarget weight', () => {
  const base = { lossFraction: 0, recentCasualties: 0, men: 100,
    flankThreat: false, rearThreat: false, nearbyRouting: 0,
    generalDead: false, fatigue: 0, terrainMorale: 0 };
  assert.deepEqual(routReasons({ ...base, rearThreat: true, lossFraction: 0.6 }),
    ['heavy losses', 'hit in the rear'], 'losses 28.8 > rear 24 (tuning-longer)');
  assert.deepEqual(routReasons({ ...base, flankThreat: true, nearbyRouting: 2 }),
    ['flanked', 'friends routing nearby'],
    'damped cascade: flank 14 > 2 routing neighbours 10 (tuning-longer)');
  assert.deepEqual(routReasons({ ...base, generalDead: true, fatigue: 80 }),
    ['general fallen', 'exhausted']);
  assert.deepEqual(routReasons(base), [], 'no adverse factor, no invented cause');
  assert.deepEqual(routReasons({ ...base, terrainMorale: 4 }), [],
    'positive ground never named');
  assert.equal(routReasons({ ...base, rearThreat: true, flankThreat: true,
    lossFraction: 0.9, generalDead: true }).length, 2, 'capped at two');
});

test('rally read mirrors the rally gate, blockers named', () => {
  assert.match(rallyRead({ shattered: true, routForS: 99, morale: 90,
    enemyNear: false, generalNear: true }).text, /will not rally/);
  assert.match(rallyRead({ shattered: false, routForS: 10, morale: 90,
    enemyNear: false, generalNear: false }).text, /in 32s/);
  assert.match(rallyRead({ shattered: false, routForS: 50, morale: 30,
    enemyNear: false, generalNear: false }).text, /morale still too low/);
  assert.match(rallyRead({ shattered: false, routForS: 50, morale: 60,
    enemyNear: true, generalNear: false }).text, /enemy too close/);
  const ok = rallyRead({ shattered: false, routForS: 50, morale: 60,
    enemyNear: true, generalNear: true });
  assert.equal(ok.canRally, true);
  assert.match(ok.text, /around the general/);
});

test('wiring: AI latches, ack surfaces, rout reason toast/journal/panel', () => {
  assert.match(aiSrc, /reserveCommits\(u\.committed, reserveEngaged, strengthRatio, dEnemy\)/, 'tuning-longer engaged-share reserve gate');
  assert.match(aiSrc, /counterattackCommits\(u\.committed, dEnemy,/);
  assert.match(aiSrc, /stickyTargetId\(cands,/);
  assert.match(aiSrc, /bracedWanted\(u\.formation === 'square', cavDist, 88, 118\)/);
  assert.match(aiSrc, /bracedWanted\(u\.formation === 'testudo', archerDist, 175, 205\)/);
  // order ack on the info bar + named preview block
  assert.match(input, /showInfo\(moveAckText\(list\[0\]\.name, list\.length, lp\?\.result \?\? null, facing\)\)/);
  assert.match(input, /toast\(attackAckText\(/);
  assert.match(input, /BLOCKED: ' \+ blockedWhy/);
  // rout reason computed at transition, stored, toasted
  assert.match(morale, /lastRoutReason\.set\(u, reasons\.join\(', '\)\)/);
  assert.match(morale, /: routing\$\{reasons\.length/);
  assert.match(morale, /lastRallyReason\.set\(u, why\)/);
  // journal + panel + card read the same stored reason
  assert.match(hud, /routReason: routReasonFor\(u\), rallyReason: rallyReasonFor\(u\)/);
  assert.match(hud, /breaking and routing\$\{u\.routReason/);
  assert.match(hud, /const routWhy = u\.state === 'routing' \? routReasonFor\(u\) : ''/);
  assert.ok(hud.includes('${rally.text}'), 'rally blocker in panel');
  assert.ok(hud.includes('order: moving,'), 'order read in panel');
});
