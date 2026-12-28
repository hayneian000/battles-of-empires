// Selection foot markers (Ian, Dec 24 2026): a selected two-rank unit
// showed yellow triangles on only half its men - the old code marked
// the front-rank slotZ band only. Semantics now: EVERY living man of
// every selected unit gets a marker, every rank/formation/state; only
// the dead drop out. Drives the REAL visitSelectedFootMarkers extracted
// from render.ts over real formation slots (move-anim harness), and
// checks the drawn markers on the running app (tests/app-harness.mjs).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';
import * as H from './move-anim-harness.mjs';

const F = H.evalExtracted(
  [H.extractFnText(H.renderSrc, 'visitSelectedFootMarkers', 'render.ts')],
  {}, ['visitSelectedFootMarkers']);
const visit = F.visitSelectedFootMarkers;

const CAP = (() => {
  const m = /const FOOT_MARKER_CAP = (\d+);/.exec(H.renderSrc);
  assert.ok(m, 'FOOT_MARKER_CAP const in render.ts');
  return Number(m[1]);
})();

function markersOf(selected, cap = CAP) {
  const got = [];
  const n = visit(selected, cap, (u, m) => got.push([u, m]));
  assert.equal(n, got.length, 'returned count != visited count');
  return got;
}
const aliveOf = (units) => units.flatMap(u => u.men.filter(m => m.alive));
const rankKey = (m) => Math.round(m.slotZ * 20) / 20;
function perRank(men) {
  const c = new Map();
  for (const m of men) c.set(rankKey(m), (c.get(rankKey(m)) || 0) + 1);
  return c;
}

test('two-rank unit: markers on BOTH ranks, not half the unit (the bug)', () => {
  const u = H.makeUnit('lineInfRed', { formation: 'line', count: 64, seed: 7 });
  const ranks = perRank(u.men);
  assert.equal(ranks.size, 2, `expected a two-rank unit, got ranks ${[...ranks]}`);
  const got = markersOf([u]);
  assert.equal(got.length, 64, `markers ${got.length} != 64 living men`);
  // Every man exactly once, and the rear rank is fully marked.
  assert.equal(new Set(got.map(([, m]) => m)).size, 64, 'a man marked twice / skipped');
  assert.deepEqual(perRank(got.map(([, m]) => m)), ranks,
    'per-rank marker counts != per-rank living counts');
  const rearZ = Math.max(...ranks.keys());
  assert.equal(got.filter(([, m]) => rankKey(m) === rearZ).length, ranks.get(rearZ),
    'rear rank not fully marked');
  console.log(`[select-markers] two-rank line: ranks=${[...ranks.values()]} markers=${got.length}`);
});

test('every rank depth and formation: marker count == living count', () => {
  const cases = [
    // [def, formation, count, expected distinct slotZ ranks (null = any >1)]
    ['lineInfRed', 'line', 64, 2],        // missile foot, 2 ranks
    ['legionary', 'line', 60, 3],         // melee foot, 3 ranks
    ['schiltronSpearman', 'line', 64, 4], // pike line, 4 ranks
    ['legionary', 'shieldwall', 64, 4],
    ['legionary', 'testudo', 64, 4],
    ['lineInfRed', 'loose', 64, 2],
    ['lineInfRed', 'column', 60, 10],     // 6 files deep
    ['knight', 'line', 36, 2],            // mounted, 2 ranks
    ['knight', 'wedge', 36, null],
    ['lineInfRed', 'square', 64, null],   // rear face included
    ['schiltronSpearman', 'schiltron', 80, null],
    ['artilleryRed', 'line', 24, null],   // gun crews
    ['romanArcher', 'line', 61, 2],       // ragged rear rank (odd count)
  ];
  for (const [def, formation, count, wantRanks] of cases) {
    const u = H.makeUnit(def, { formation, count, seed: 11 });
    const ranks = perRank(u.men);
    if (wantRanks !== null)
      assert.equal(ranks.size, wantRanks,
        `${def}/${formation}: ${ranks.size} ranks, expected ${wantRanks} (fixture drift?)`);
    else assert.ok(ranks.size > 1, `${def}/${formation}: single rank, fixture too shallow`);
    const got = markersOf([u]);
    assert.equal(got.length, count, `${def}/${formation}: markers ${got.length} != ${count}`);
    assert.deepEqual(perRank(got.map(([, m]) => m)), ranks,
      `${def}/${formation}: per-rank markers != per-rank men`);
    assert.ok(got.every(([uu]) => uu === u), `${def}/${formation}: marker on wrong unit`);
  }
  console.log(`[select-markers] ${cases.length} formation/rank cases all fully marked`);
});

test('casualties: dead men drop out, survivors in every rank stay marked', () => {
  const u = H.makeUnit('schiltronSpearman', { formation: 'line', count: 64, seed: 3 });
  const minZ = Math.min(...u.men.map(rankKey));
  // Wipe the whole front rank plus every third man behind it.
  let killed = 0;
  u.men.forEach((m, i) => {
    if (rankKey(m) === minZ || i % 3 === 0) { m.alive = false; killed++; }
  });
  const alive = aliveOf([u]);
  assert.ok(killed > 16 && alive.length > 0, `fixture: killed ${killed}, alive ${alive.length}`);
  const got = markersOf([u]);
  assert.equal(got.length, alive.length, `markers ${got.length} != ${alive.length} survivors`);
  assert.ok(got.every(([, m]) => m.alive), 'a dead man got a marker');
  assert.deepEqual(new Set(got.map(([, m]) => m)), new Set(alive), 'marked set != survivor set');
  assert.deepEqual(perRank(got.map(([, m]) => m)), perRank(alive),
    'per-rank markers != per-rank survivors');
  // Nobody left: no markers (and no crash on an all-dead selection).
  for (const m of u.men) m.alive = false;
  assert.equal(markersOf([u]).length, 0, 'all-dead unit still marked');
  console.log(`[select-markers] casualties: killed=${killed} markers=${alive.length}`);
});

test('multi-select: counts sum across units, routing men included', () => {
  const a = H.makeUnit('lineInfRed', { formation: 'line', count: 64, seed: 21 });
  const b = H.makeUnit('knight', { formation: 'wedge', count: 36, seed: 22 });
  const c = H.makeUnit('legionary', { formation: 'shieldwall', count: 60, seed: 23 });
  c.state = 'routing'; // selected routing unit: still selected, still marked
  b.men.forEach((m, i) => { if (i % 4 === 0) m.alive = false; });
  const sel = [a, b, c];
  const alive = aliveOf(sel);
  const got = markersOf(sel);
  assert.equal(got.length, alive.length,
    `multi markers ${got.length} != ${alive.length} living selected`);
  assert.deepEqual(new Set(got.map(([, m]) => m)), new Set(alive),
    'multi-select marked set != living selected set');
  for (const u of sel)
    assert.equal(got.filter(([uu]) => uu === u).length, u.men.filter(m => m.alive).length,
      `${u.defKey}/${u.formation} (${u.state}) under-marked in multi-select`);
  // Selection order preserved (instance order is stable frame to frame).
  const order = [...new Set(got.map(([uu]) => uu))];
  assert.deepEqual(order, sel, 'marker unit order != selection order');
  assert.equal(markersOf([]).length, 0, 'empty selection marked something');
  console.log(`[select-markers] multi: ${sel.map(u => u.men.filter(m => m.alive).length).join('+')} = ${got.length}`);
});

test('pool cap: covers whole-army HUGE multi-select, truncates exactly', () => {
  // Largest authored unit is 80 men; HUGE scale doubles it. Even 40
  // such units selected at once must fit, or the tail silently loses
  // markers - the same bug class at army scale.
  assert.ok(CAP >= 40 * 160, `FOOT_MARKER_CAP ${CAP} too small for every-man markers`);
  const u = H.makeUnit('lineInfRed', { formation: 'line', count: 64, seed: 5 });
  assert.equal(markersOf([u], 10).length, 10, 'cap 10 not exact');
  assert.equal(markersOf([u, u], 100).length, 100, 'cap across units not exact');
  assert.equal(markersOf([u], 0).length, 0, 'cap 0 marked something');
});

let app;
before(async () => { app = await openApp(); });
after(closeApp);
test('render wiring: a marker is drawn under every living selected man', async () => {
  await app.battle('custom');
  const draw = ids => app.eval(list => { const { G, hud, THREE, scene } = window.T;
    hud.selectUnits(G.units.filter(u => list.includes(u.id))); window.T.frame();
    let im; scene.scene.traverse(o => { if (o instanceof THREE.InstancedMesh && o.renderOrder === 7) im = o; });
    const at = p => `${p.x.toFixed(2)},${p.z.toFixed(2)}`;
    return { shown: im.visible, drawn: im.visible ? window.T.drawn(im).map(at).sort() : [],
      men: G.selected.flatMap(u => u.men.filter(m => m.alive)).map(at).sort() }; }, ids);
  const ids = await app.eval(() => { const us = window.T.G.units.filter(u => u.side === 'a');
    const pick = [us.find(u => u.def.missile), us.find(u => u.def.mounted), us.find(u => u.def.artillery)];
    pick[0].men.filter((m, i) => i % 3 === 0).forEach(m => { m.alive = false; });
    pick[1].state = 'routing'; return pick.map(u => u.id); });
  const all = await draw(ids);
  assert.ok(all.men.length > 80, `fixture: ${all.men.length} men`);
  assert.deepEqual(all.drawn, all.men, 'front rank, rear rank, casualties, routers: exactly the living');
  assert.equal((await draw([])).shown, false, 'nothing selected, nothing drawn');
  assert.deepEqual(app.errors, []);
});
