// Balance-tuning pins (Dec 22 AI-vs-AI table, docs/BALANCE.md): the
// one-sided scenarios were retuned by spawn scale / objective timer /
// medieval unit numbers only, geography and spec deployments untouched.
// These assertions pin the tuned force shapes so a later data edit does
// not silently restore the measured blowouts: plevna A kept 26%,
// agincourt historical loser won, hastings Saxon survive-win with a
// stall, crecy resolved in 89s, protagonist A lost posada (41s escape,
// column 70% intact), targoviste, vaslui and calugareni.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS, MEDIEVAL_SCENARIOS } from './data-helper.mjs';
import { UNITS } from '../src/data/units/index.ts';
import { WESTERN_MEDIEVAL_UNITS as MEDIEVAL_UNITS } from '../src/data/units/western-medieval.ts';
import { WESTERN_MEDIEVAL_WEAPONS as MEDIEVAL_WEAPONS } from '../src/data/weapons/western-medieval.ts';

const ALL = Object.fromEntries([...SCENARIOS, ...MEDIEVAL_SCENARIOS].map(s => [s.id, s]));
const men = (id, side) => ALL[id].units.filter(u => u.side === side)
  .reduce((sum, u) => sum + Math.round((MEDIEVAL_UNITS[u.def] || UNITS[u.def]).men * (u.scale || 1)), 0);
const ratio = id => men(id, 'b') / men(id, 'a');

test('plevna: spec game scale attackers vs defenders, shorter consolidation', () => {
  // Spec: ~750 attackers vs ~580 defenders; Grivita 1 falls in a
  // minority-to-half of seeds, costly. Was 695v614, A kept 26%.
  assert.ok(men('plevna', 'a') >= 740, `attackers ${men('plevna', 'a')}`);
  assert.ok(men('plevna', 'b') <= 580, `defenders ${men('plevna', 'b')}`);
  assert.ok(ALL.plevna.objective.seconds <= 120, 'capture-hold consolidation shortened');
});

test('agincourt: Curry 4:3 shape, archer-heavy England', () => {
  // Was 548v852 (1.55) and France won the dusk count. Curry's
  // administrative-records ratio is ~4:3; briefing states the range.
  assert.ok(ratio('agincourt') >= 1.2 && ratio('agincourt') <= 1.42,
    `French:English ${ratio('agincourt').toFixed(2)}`);
  const archers = ALL.agincourt.units.filter(u => u.def === 'longbowman')
    .reduce((sum, u) => sum + Math.round(MEDIEVAL_UNITS.longbowman.men * (u.scale || 1)), 0);
  assert.ok(archers / men('agincourt', 'a') > 0.7, 'archers are the English army');
  assert.ok(MEDIEVAL_WEAPONS.longbow.ammo >= 32, 'arrow supply for a long press');
});

test('hastings: Norman combined arms outweigh the thinned wall', () => {
  // Was 560v578 and Saxons won the survive timer 433 left vs 291.
  // Post-terrain Saxon 3/3 (Lane G) at 519v651; balance2 497v709.
  // Modern ranges Norman 7-12k vs English 5-13k (conventional ~equal):
  // 1.42 is the Norman-favourable end of the range, chosen because the
  // crest/shieldwall terrain bonus is strong; fyrd carry Stamford
  // Bridge fatigue in morale. Cap 1.5 keeps it inside the ranges.
  assert.ok(ratio('hastings') >= 1.3 && ratio('hastings') <= 1.5,
    `Norman:Saxon ${ratio('hastings').toFixed(2)}`);
  assert.ok(MEDIEVAL_UNITS.fyrd.morale < MEDIEVAL_UNITS.housecarl.morale - 15,
    'fyrd fatigue gap vs housecarls');
  assert.equal(ALL.hastings.objective.seconds, 600, 'dusk timer unchanged');
});

test('crecy: French waves heavy enough for an evening, not 89s', () => {
  // Was 688v810, French fighting collapsed at 89s; post-terrain
  // France 3/3 at 664v906 (Lane G). Balance2 694v886 (1.27): longbows
  // up, knights down, second wave reserve. Band widened down because
  // the slope/longbow system, not French headcount, is the lever.
  assert.ok(ratio('crecy') >= 1.22 && ratio('crecy') <= 1.5,
    `French:English ${ratio('crecy').toFixed(2)}`);
  assert.ok(MEDIEVAL_UNITS.frenchKnight1346.morale >= 88,
    'knights charge again after repulse');
});

test('posada: exit block can wreck the column before the king is out', () => {
  // Historical shape is king out, army wrecked. Archer scale stays
  // spec-pinned 0.8. Balance2 observer: at the old shape the king
  // halted intact 2m short of the escape line and army-rout
  // adjudication gave Wallachia 3/3 at 59-70s; column/king scaled up
  // (367 men, king 1.1) plus objective z -158 gave Hungary 3/3 at
  // 36-38s with 78-102 column casualties. AI-objective lane: engine
  // fixed (exit zone + drive-through + column pace), objective back
  // to spec -150; observer numbers in docs/changelog/ai-objective-fix.md.
  const block = ALL.posada.units.filter(u => u.side === 'a' && !u.hidden)
    .reduce((sum, u) => sum + Math.round(UNITS[u.def].men * (u.scale || 1)), 0);
  assert.ok(block >= 150, `exit block ${block} men`); // iter3 measured 158, A8/20 median371s
  assert.ok(men('posada', 'b') <= 400, `column ${men('posada', 'b')}`); // iter3 487v387
  const king = ALL.posada.units.find(u => u.tag === 'general' && u.side === 'b');
  assert.ok((king.scale || 1) <= 1.15, 'royal guard is a guard, not a second army');
});

test('targoviste: raiders strong enough to burn and get out', () => {
  // Was 232v508 (2.19) and the raid was destroyed in 126s. Balance2
  // observer at 315v406: Ottoman 2/3; 349v370 (1.06) gave Wallachia
  // 2/3 at dawn 660s, but only because raid AI exited south through
  // the camp against a north objective check and milled to dawn.
  // AI-objective lane fixed the exit direction; camp mass restored,
  // ratio floor back to the pre-balance2 1.5. Observer numbers in
  // docs/changelog/ai-objective-fix.md.
  assert.ok(men('targoviste', 'a') >= 255, `raiders ${men('targoviste', 'a')}`);
  assert.ok(ratio('targoviste') >= 1.5 && ratio('targoviste') <= 1.85,
    `camp:raiders ${ratio('targoviste').toFixed(2)}`);
});

test('vaslui: spec ratio kept, quality moved into the trap arms', () => {
  // Spec ratio 1.3-1.4 Ottoman:Moldavian is an acceptance pin; the
  // tuning swaps men into hidden archers/boyars/centre and into
  // low-quality azap mass, out of janissaries/sipahis.
  const raw = side => ALL.vaslui.units.filter(u => u.side === side)
    .reduce((sum, u) => sum + UNITS[u.def].men * (u.scale || 1), 0);
  assert.ok(raw('b') / raw('a') >= 1.28 && raw('b') / raw('a') <= 1.45,
    `ratio ${(raw('b') / raw('a')).toFixed(2)}`);
  const boyars = ALL.vaslui.units.filter(u => u.def === 'boyarCavalry');
  assert.ok(boyars.every(u => (u.scale || 1) >= 1.1), 'flank charge has weight');
  const janissaries = ALL.vaslui.units.filter(u => u.def === 'janissaryBow');
  assert.ok(janissaries.every(u => (u.scale || 1) <= 0.9), 'household core trimmed');
});

test('calugareni: Kiraly is a third of the army, front can check', () => {
  // Spec: Kiraly reserve is a third of Mihai's army and covers the
  // withdrawal shoulder. Was 126 of 598 (21%) and A routed at 193s.
  const kiraly = ALL.calugareni.units.filter(u => (u.name || '').includes('Kiraly'))
    .reduce((sum, u) => sum + Math.round(UNITS[u.def].men * (u.scale || 1)), 0);
  const share = kiraly / men('calugareni', 'a');
  assert.ok(share >= 0.25 && share < 0.4, `Kiraly share ${(share * 100).toFixed(0)}%`);
  assert.ok(men('calugareni', 'a') >= men('calugareni', 'b'),
    'check + withdrawal is achievable, annihilation not required');
});
