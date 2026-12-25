// Tuning-longer pins (Dec 24 2026, docs/qa/tuning-longer.md):
// observer overnight on 9b3753e showed battles collapsing by rout
// cascade in ~2-3 min (Agincourt 150-192s, Rovine 0/6, Hastings
// Norman 2/6, Targoviste 22-24s raid-objective artefact). These
// assertions pin the damped cascade so a later edit does not
// silently restore the instant-collapse numbers: morale target
// weights, charge shock caps, ripple, army-collapse adjudication
// points, and reserve wave commitment share.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { moraleTarget, chargeImpact, moraleRippleShock } from '../src/ballistics.ts';
import { armyCollapse, collapseThreshold } from '../src/command.ts';
import ts from 'typescript';
// ai.ts cannot be imported by node (extensionless imports); extract
// the pure commit core exactly as tests/ai-order-feedback.test.mjs does.
function extractAi() {
  const src = readFileSync(new URL('../src/ai.ts', import.meta.url), 'utf8');
  const begin = src.indexOf('// === PURE COMMIT CORE BEGIN ===');
  const end = src.indexOf('// === PURE COMMIT CORE END ===');
  assert.ok(begin > 0 && end > begin, 'pure commit core markers present');
  const js = ts.transpileModule(src.slice(begin, end), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}
const { engagedMenShare, RESERVE_ENGAGED_SHARE, COUNTERATTACK_ENGAGED_SHARE } = extractAi();

const base = {
  base: 75, lossFraction: 0, recentCasualties: 0, men: 180,
  flankThreat: false, rearThreat: false, nearbyRouting: 0,
  generalNear: false, generalDead: false, fatigue: 0,
  winningMelee: false, inSquareVsCav: false,
};

test('morale cascade damped: mauled + flanked + neighbours routing wavers, not routs', () => {
  // Old weights: 75 - 13.75 (25% losses) - 16 (10% recent) - 14
  // (flank) - 18 (2 routing) = 13.25, below the rout line 17 on
  // first contact. New target must stay wavering (>= 17, < 38):
  // a second push breaks it, reserves/general get a window.
  const t = moraleTarget({ ...base, lossFraction: 0.25,
    recentCasualties: 18, flankThreat: true, nearbyRouting: 2 });
  assert.ok(t >= 20 && t < 38, `target ${t} should waver, not rout`);
  // Catastrophe still routs: half the unit gone, rear threat,
  // three neighbours routing, general dead.
  const dead = moraleTarget({ ...base, lossFraction: 0.5,
    recentCasualties: 30, rearThreat: true, nearbyRouting: 3,
    generalDead: true, fatigue: 60 });
  assert.ok(dead < 17, `catastrophe target ${dead} should rout`);
  // Routing neighbours alone cannot break a fresh unit.
  const fresh = moraleTarget({ ...base, nearbyRouting: 4 });
  assert.ok(fresh >= 55, `fresh unit beside routers ${fresh} stays steady-ish`);
});

test('charge shock: rear still routs steady foot, front/flank damped', () => {
  const spec = (extra) => chargeImpact({ cavMen: 60, speed: 9.18,
    defenderMen: 120, square: false, flank: false,
    volleyAtPointBlank: false, defenderQuality: 0.882,
    defenderRanks: 4, burstFactor: 1, ...extra });
  const front = spec({}), flank = spec({ flank: true }),
    rear = spec({ flank: true, rear: true });
  assert.ok(rear.moraleShock > 38 && rear.moraleShock <= 46,
    `rear shock ${rear.moraleShock} routs but is capped at 46`);
  assert.ok(flank.moraleShock < 38, `flank shock ${flank.moraleShock} under cap`);
  assert.ok(front.moraleShock < 22, `front shock ${front.moraleShock} holds steady foot`);
  assert.ok(rear.casualties > flank.casualties
    && flank.casualties > front.casualties, 'casualty ordering unchanged');
});

test('ripple: neighbours waver, do not pre-break', () => {
  const near = moraleRippleShock({ shock: 40, distance: 20, defenderRouted: true });
  const mid = moraleRippleShock({ shock: 40, distance: 45, defenderRouted: false });
  assert.ok(near > mid && mid > 0, 'ripple falls with distance');
  assert.ok(near < 10, `routed neighbour at 20m ripples ${near}, not a rout by itself`);
  assert.equal(moraleRippleShock({ shock: 40, distance: 120, defenderRouted: true }), 0);
});

test('army collapse: adjudication points deeper, cascade needs a real break', () => {
  assert.equal(collapseThreshold('rout', 'a'), 0.26);
  assert.ok(collapseThreshold('survive', 'a') < collapseThreshold('survive', 'b'));
  assert.ok(collapseThreshold('escape', 'a') < collapseThreshold('capture', 'a'),
    'story objectives keep the extreme backstop');
  const o = { objectiveType: 'rout', battleTime: 300,
    fightingFracA: 0.8, fightingFracB: 0.8,
    routingFracA: 0, routingFracB: 0,
    generalDeadA: false, generalDeadB: false };
  // Old cascade ended this: 45% routing / 42% fighting (13% casualties).
  assert.equal(armyCollapse({ ...o, fightingFracB: 0.42, routingFracB: 0.5 }), null,
    'half routing but 42% still fighting: battle continues, rally window open');
  const cascade = armyCollapse({ ...o, fightingFracB: 0.38, routingFracB: 0.55 });
  assert.equal(cascade.kind, 'routing-cascade');
  assert.equal(armyCollapse({ ...o, fightingFracB: 0.27 }), null,
    '27% fighting is above the 26% break point');
  assert.equal(armyCollapse({ ...o, fightingFracB: 0.25 }).kind, 'threshold');
  assert.equal(armyCollapse({ ...o, fightingFracB: 0.38, generalDeadB: true }), null,
    'dead general alone does not end a battle at 38% fighting');
  assert.equal(armyCollapse({ ...o, fightingFracB: 0.33, generalDeadB: true }).kind,
    'general-dead');
  // Story objectives exempt from cascade/general adjudication.
  assert.equal(armyCollapse({ ...o, objectiveType: 'raid',
    fightingFracB: 0.38, routingFracB: 0.55 }), null);
});

test('reserves commit as a wave: engaged men share, not any friend engaged', () => {
  const units = [
    { side: 'b', engaged: true, state: 'steady', men: 50 },
    { side: 'b', engaged: false, state: 'steady', men: 200 },
    { side: 'b', engaged: true, state: 'routing', men: 80 },
    { side: 'a', engaged: true, state: 'steady', men: 300 },
  ];
  // Routing men are not fighting; share is 50 / 250.
  assert.equal(engagedMenShare(units, 'b'), 0.2);
  assert.ok(engagedMenShare(units, 'b') < RESERVE_ENGAGED_SHARE,
    'first contact does not commit the reserve');
  assert.ok(engagedMenShare(units, 'b') >= COUNTERATTACK_ENGAGED_SHARE,
    'counterattack wings react earlier than reserves');
  assert.equal(engagedMenShare([], 'b'), 0);
});

test('wiring: grind/missile/fatigue/morale-drift constants are the tuned ones', () => {
  const combat = readFileSync(new URL('../src/combat.ts', import.meta.url), 'utf8');
  const morale = readFileSync(new URL('../src/morale.ts', import.meta.url), 'utf8');
  assert.match(combat, /fighters \* \.0085 \* power/, 'melee grind -15%');
  assert.match(combat, /killChance \* \.68/, 'missile lethality damped');
  assert.match(combat, /fatigue \+ dt\*\.65/, 'melee fatigue slower');
  assert.match(morale, /target < u\.morale \? 1\.7 : 1\.0/, 'morale drift damped');
  assert.match(morale, /threatContactRead\(u,/, 'tiered threat-contact supersedes 48m proximity radius');
});
