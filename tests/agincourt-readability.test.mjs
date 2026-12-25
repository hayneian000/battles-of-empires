// Lane B readability (Ian, Dec 24 2026): Agincourt French invisible
// during deployment, sparse funnel woods, mud oval; Bannockburn
// schiltron hollow ring with upright pikes. Pins the four fixes:
//  - deployment weak evidence confirms at once (battleTime frozen),
//    hidden/concealed stay hidden
//  - funnel woods authored density/undergrowth, tree plan count up
//  - mud polygons lobed (many points, concave), scene edge wobble +
//    interior wet breakup
//  - schiltron filled grid slots, levelled 'point' pose outward
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as H from './move-anim-harness.mjs';
import { planTrees } from '../src/woods.ts';

const srcOf = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const unitsSrc = H.unitsSrc, sceneSrc = srcOf('../src/scene.ts');
const agincourt = H.ALL_BATTLES.find(s => s.id === 'agincourt');

test('deployment: weak evidence confirms at once, cache does not freeze it', () => {
  // battleTime is frozen at 0 in deployment, so the 0.6s confirm
  // dwell + 4Hz cache keyed on battleTime hid every enemy unit.
  assert.match(unitsSrc, /const deploying = G\.phase === 'deployment';/);
  assert.match(unitsSrc, /if \(!deploying && hit && now - hit\.at < 0\.25/);
  assert.match(unitsSrc, /if \(deploying && evidence === 'weak'\) evidence = 'strong';/);
  // Scripted-hidden ambush still wins over deployment visibility.
  const hiddenAt = unitsSrc.indexOf("if (u.hidden && !u.revealed) { visStates.delete(u); return false; }");
  const deployAt = unitsSrc.indexOf("const deploying = G.phase === 'deployment';");
  assert.ok(hiddenAt > 0 && deployAt > hiddenAt, 'hidden check precedes deployment confirm');
});

test('agincourt funnel woods: authored density, tree plan fills the funnel', () => {
  const woods = agincourt.features.filter(f => f.kind === 'woods');
  assert.equal(woods.length, 6);
  for (const f of woods) {
    assert.ok(f.woods?.density >= 1.3, `woods density ${f.woods?.density}`);
    assert.ok(f.woods?.undergrowth >= 0.55, `undergrowth ${f.woods?.undergrowth}`);
  }
  for (const zn of agincourt.zones.filter(z => z.kind === 'woods'))
    assert.deepEqual(zn.woods, { density: 1.35, undergrowth: 0.6 },
      'zone spec matches feature spec (bake max)');
  const plan = planTrees(agincourt.features, agincourt.zones, 'agincourt');
  const bare = planTrees(
    woods.map(f => ({ ...f, woods: undefined })),
    agincourt.zones.map(z => ({ ...z, woods: undefined })), 'agincourt');
  console.log(`[agincourt woods] trees ${bare.trees.length} -> ${plan.trees.length}, scrub ${bare.scrub.length} -> ${plan.scrub.length}`);
  assert.ok(plan.trees.length > bare.trees.length * 1.25, 'density plants materially more trees');
  assert.ok(plan.scrub.length > bare.scrub.length * 1.4, 'undergrowth scrub up');
  // Scene canopy widening is the visual half of the same fix.
  assert.match(sceneSrc, /: 1\.38;/, 'leaf canopy wide multiplier');
});

test('agincourt mud: lobed polygons, not ovals; scene breaks the edge', () => {
  const mud = agincourt.zones.filter(z => z.kind === 'mud');
  assert.equal(mud.length, 4);
  for (const zn of mud) {
    assert.ok(zn.points.length >= 14, `mud polygon ${zn.points.length} points`);
    // At least one concave (reflex) vertex: an oval has none.
    let reflex = 0;
    const p = zn.points;
    for (let i = 0; i < p.length; i++) {
      const [ax, az] = p[(i + p.length - 1) % p.length];
      const [bx, bz] = p[i];
      const [cx, cz] = p[(i + 1) % p.length];
      if ((bx - ax) * (cz - bz) - (bz - az) * (cx - bx) < 0) reflex++;
    }
    // Winding sign flips the reflex test; either way a lobed polygon
    // has both signs, a convex oval only one.
    assert.ok(reflex > 0 && reflex < p.length, `mud polygon reflex mix ${reflex}/${p.length}`);
  }
  assert.match(sceneSrc, /const wobble = \(px: number, pz: number\) =>/);
  assert.match(sceneSrc, /mudRaw > -30 \? mudRaw \+ wobble\(x, z\) : mudRaw/);
  assert.match(sceneSrc, /float wetPatch = sin\(wxz\.x \* 0\.16/);
});

test('schiltron: filled grid slots, no hollow centre', () => {
  const u = H.makeUnit('schiltronSpearman', { formation: 'schiltron', count: 90, facing: Math.PI / 2, seed: 6 });
  const slots = H.unitsFns.formationSlots(u);
  assert.equal(slots.length, 90, 'slots from initial strength');
  // Interior filled: centre has a man within one spacing.
  const centreDist = Math.min(...slots.map(s => Math.hypot(s.x, s.z)));
  assert.ok(centreDist < 1.35, `nearest man to centre ${centreDist.toFixed(2)}m (ring was ~9.8m)`);
  // No coincident slots, spacing sane, block ~12m across not 19.5m ring.
  const seen = new Set(slots.map(s => `${s.x.toFixed(2)},${s.z.toFixed(2)}`));
  assert.equal(seen.size, slots.length, 'no coincident slots');
  const width = Math.max(...slots.map(s => Math.abs(s.x))) * 2;
  console.log(`[schiltron] 90 men width ${width.toFixed(1)}m centreDist ${centreDist.toFixed(2)}m`);
  assert.ok(width > 9 && width < 15, `filled block width ${width.toFixed(1)}m`);
  // Casualties: slots fixed from initial, gaps open, no shrink.
  u.men.slice(0, 30).forEach(m => { m.alive = false; });
  u.slotsCache = null;
  const after = H.unitsFns.formationSlots(u);
  assert.equal(after.length, 90, 'slots survive casualties');
  assert.equal(Math.max(...after.map(s => Math.abs(s.x))) * 2, width, 'block does not shrink');
});

test('schiltron/square ground contact: men stand on groundH, no float', () => {
  // Parent note Dec 24: square corner floating canopy is flag-trees
  // lane; this lane's proof must show schiltron/square men grounded.
  // Spawn dressing puts every man at groundH(slot)+worksH (worksH 0
  // off works) and render draws at m.y+bob (bob <= .09 moving, idle
  // sway only) - no formation-dependent lift for perimeter men.
  assert.match(unitsSrc, /m\.y = groundH\(w\.x, w\.z\) \+ u\.worksH;/);
  const renderSrc = srcOf('../src/render.ts');
  assert.match(renderSrc, /dummy\.position\.set\(interpScratch\.x \+ offX, interpScratch\.y \+ bob, interpScratch\.z \+ offZ\);/, 'T1 interpolation of grounded m.y, no lift');
  assert.doesNotMatch(renderSrc, /perimeter[^\n]*\n[^\n]*dummy\.position\.set\(m\.x \+ offX, m\.y \+ [1-9]/);
});

test('schiltron: pikes levelled outward standing and advancing', () => {
  const mk = (formation, speedNow, state = 'fighting') => ({
    formation, speedNow, state, engaged: false, def: { weapon: 'pike', mounted: false },
    meleeMode: false, reload: 0, reloadTotal: 0, volleyAt: -99, fireAtWill: true, ammo: 0,
  });
  assert.equal(H.unitsFns.poseFor(mk('schiltron', 0)), 'point', 'standing levelled');
  assert.equal(H.unitsFns.poseFor(mk('schiltron', 0.6)), 'point', 'advancing hedge levelled');
  assert.equal(H.unitsFns.poseFor(mk('column', 1.2)), 'march', 'column pikes upright on march');
  assert.equal(H.unitsFns.poseFor(mk('schiltron', 2, 'routing')), 'rout', 'routing dissolves');
  const engaged = mk('schiltron', 0); engaged.engaged = true;
  assert.equal(H.unitsFns.poseFor(engaged), 'thrust', 'contact thrusts');
});
