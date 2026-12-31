// #43 step 5 (screens): behavior replacements for the source-text
// wiring tests in visibility-hysteresis (units/render/hud/combat
// regexes) and the HUD coverLabel / minimap spotting leftovers from
// terrain-combat's wiring test (removed by the combat area). Each
// test drives the real game (app harness) and checks what the
// player sees: who is spotted, what the minimap draws, what the
// panel says, how high a parapet defender's eyes are. The pure
// tracker rules stay in visibility-hysteresis.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

/** Quiet custom field: my line at (0,50), enemy line at (0,-50),
 *  everyone else parked at the edges, nobody shooting, battle
 *  phase at t=10. fn(me, foe, T) runs in the page. */
const scene = fn => app.battle('custom').then(() => app.eval(src => {
  const T = window.T, G = T.G;
  G.phase = 'battle'; G.battleTime = 10; G.aiVsAi = false;
  G.units.forEach((x, i) => {
    x.x = -200 + (i % 20) * 4; x.z = x.side === 'a' ? 165 : -165;
    x.morale = 80; x.fireAtWill = false; x.ammo = 0;
    x.hidden = false; x.revealed = false; x.engaged = false;
    x.state = 'steady'; x.speedNow = 0; x.lastFiredAt = -999;
  });
  const me = G.units.find(x => x.side === 'a' && x.def.missile
    && !x.def.mounted && x.formation === 'line');
  const foe = G.units.find(x => x.side === 'b' && x.def.missile
    && !x.def.mounted && x.formation === 'line');
  Object.assign(me, { x: 0, z: 50, facing: Math.PI });
  Object.assign(foe, { x: 0, z: -50, facing: 0 });
  return (0, eval)(`(${src})`)(me, foe, T);
}, String(fn)));

test('own side and observer see everyone; scripted ambush stays hidden, no ghost', async () => {
  const out = await scene((me, foe, T) => {
    const { G, units } = T;
    const own = units.unitVisible(me);
    foe.engaged = true; // spotted for sure
    const spotted = units.unitVisible(foe);
    foe.engaged = false; foe.hidden = true; foe.revealed = false;
    const ambush = units.unitVisible(foe);
    const ambushGhost = units.unitGhost(foe);
    G.aiVsAi = true;
    const observer = units.unitVisible(foe);
    return { own, spotted, ambush, ambushGhost, observer };
  });
  assert.equal(out.own, true, 'own regiment always known');
  assert.equal(out.spotted, true, 'engaged enemy spotted');
  assert.equal(out.ambush, false, 'scripted-hidden enemy not shown');
  assert.equal(out.ambushGhost, null, 'scripted ambush leaves no ghost');
  assert.equal(out.observer, true, 'observer mode sees everything');
});

test('weak sighting needs the confirm dwell; firing, melee and rout spot at once', async () => {
  const out = await scene((me, foe, T) => {
    const { G, units } = T;
    // 100m apart in the open: weak evidence only. Scripted-hide
    // first so the tracker starts cold (deployment kept it warm).
    foe.hidden = true; units.unitVisible(foe);
    foe.hidden = false;
    const instant = units.unitVisible(foe);
    G.battleTime += 0.3;
    const early = units.unitVisible(foe);
    G.battleTime += 0.4; // past the 0.6s confirm dwell
    const confirmed = units.unitVisible(foe);
    // Fresh enemies far away: strong evidence spots immediately.
    const others = G.units.filter(x => x.side === 'b' && x !== foe
      && !x.def.general).slice(0, 3);
    const [firing, melee, routing] = others;
    for (const u of others) { u.x = 0; u.z = -150; }
    // Cold-start each tracker first: deployment kept them warm, so
    // without this they read visible whatever the evidence (the
    // #65 review break: this test passed with firing reveal gone).
    for (const u of others) {
      u.hidden = true; units.unitVisible(u); u.hidden = false;
    }
    const firingCold = units.unitVisible(firing);
    firing.lastFiredAt = G.battleTime;
    melee.engaged = true;
    routing.state = 'routing';
    return { instant, early, confirmed, firingCold,
      firing: units.unitVisible(firing),
      melee: units.unitVisible(melee),
      routing: units.unitVisible(routing) };
  });
  assert.equal(out.instant, false, 'weak sighting does not spot instantly');
  assert.equal(out.early, false, 'still confirming at 0.3s');
  assert.equal(out.confirmed, true, 'spotted after the confirm dwell');
  assert.equal(out.firingCold, false, 'silent enemy not yet spotted');
  assert.equal(out.firing, true, 'firing enemy revealed at once');
  assert.equal(out.melee, true, 'engaged enemy known at once');
  assert.equal(out.routing, true, 'routing enemy known at once');
});

test('lost enemy leaves a fading ghost frozen at last-known, on the minimap too', async () => {
  const out = await scene((me, foe, T) => {
    const { G, units, hud } = T;
    foe.engaged = true;
    const spotted = units.unitVisible(foe); // at (0,-50), t=10
    foe.engaged = false;
    // Fog caps sight at 105m; foe slips away to (60,-150) unseen.
    G.scenario = { ...G.scenario, weather: 'fog' };
    foe.x = 60; foe.z = -150;
    let ghost = null, visible = true;
    for (let i = 0; i < 40 && !ghost; i++) {
      G.battleTime += 0.25;
      visible = units.unitVisible(foe);
      ghost = units.unitGhost(foe);
    }
    // Minimap: only me and foe alive, camera parked off-map.
    for (const u of G.units) if (u !== me && u !== foe) u.state = 'escaped';
    G.cam.x = G.cam.z = 999;
    hud.drawMinimap();
    const cv = document.getElementById('minimap');
    const g = cv.getContext('2d');
    const px = (x, z) => {
      const mx = Math.round((x + 230) / 460 * cv.width);
      const mz = Math.round((z + 170) / 340 * cv.height);
      const d = g.getImageData(mx - 4, mz - 4, 9, 9).data;
      let nonBg = 0;
      for (let i = 0; i < d.length; i += 4)
        if (!(d[i] === 0x5d && d[i + 1] === 0x70 && d[i + 2] === 0x40)) nonBg++;
      return nonBg;
    };
    return { spotted, visible, ghost,
      ghostPx: px(0, -50), foePx: px(60, -150) };
  });
  assert.equal(out.spotted, true);
  assert.equal(out.visible, false, 'lost in fog: no longer visible');
  assert.ok(out.ghost, 'ghost marker exists');
  assert.equal(out.ghost.x, 0, `ghost frozen at last-known x, actual ${out.ghost.x}`);
  assert.equal(out.ghost.z, -50, `ghost frozen at last-known z, actual ${out.ghost.z}`);
  assert.ok(out.ghost.alpha > 0 && out.ghost.alpha <= 1,
    `ghost alpha in (0,1], actual ${out.ghost.alpha}`);
  assert.ok(out.ghostPx > 0, 'minimap draws the ghost square');
  assert.equal(out.foePx, 0, 'minimap does not draw the unseen enemy (no x-ray)');
});

test('minimap draws a spotted enemy and hides a scripted ambush', async () => {
  const out = await scene((me, foe, T) => {
    const { G, hud } = T;
    for (const u of G.units) if (u !== me && u !== foe) u.state = 'escaped';
    G.cam.x = G.cam.z = 999;
    const cv = document.getElementById('minimap');
    const count = () => {
      hud.drawMinimap();
      const mx = Math.round((foe.x + 230) / 460 * cv.width);
      const mz = Math.round((foe.z + 170) / 340 * cv.height);
      const d = cv.getContext('2d').getImageData(mx - 4, mz - 4, 9, 9).data;
      let nonBg = 0;
      for (let i = 0; i < d.length; i += 4)
        if (!(d[i] === 0x5d && d[i + 1] === 0x70 && d[i + 2] === 0x40)) nonBg++;
      return nonBg;
    };
    foe.hidden = true; foe.revealed = false;
    const ambushPx = count();
    foe.hidden = false; foe.engaged = true;
    const spottedPx = count();
    return { ambushPx, spottedPx };
  });
  assert.equal(out.ambushPx, 0, 'ambush not on the minimap');
  assert.ok(out.spottedPx > 0, 'spotted enemy drawn on the minimap');
});

test('selected panel names the cover the volley math uses', async () => {
  const out = await scene((me, foe, T) => {
    const { hud, combat } = T;
    // Me tucked behind a stone wall from the foe: named cover, not bare %.
    T.G.features.push({ destroyed: false,
      def: { kind: 'wall', x: 0, z: 42, w: 60, d: 3 } });
    const label = combat.coverDetailFor(me, foe.x, foe.z).coverLabel;
    hud.selectUnits([me]);
    document.querySelector('#selPanel [data-act="expand"]')?.click();
    hud.updateHUD(true);
    const panel = document.querySelector('#selPanel').textContent;
    return { label, panelHasLabel: panel.includes(label),
      panelHasGround: panel.includes('Ground:') };
  });
  assert.ok(out.label.length > 0, 'cover has a name');
  assert.equal(out.panelHasGround, true, 'panel shows the ground readout');
  assert.equal(out.panelHasLabel, true,
    `panel names the same cover as the volley math (${out.label})`);
});

test('parapet: ducked defender hidden and flat-fire proof, step-up exposed', async () => {
  const out = await scene((me, foe, T) => {
    const { G, units, combat } = T;
    G.features.push({ destroyed: false,
      def: { kind: 'trench', x: 0, z: -50, w: 60, d: 10 } });
    // Reloading, hold position: ducked behind the parapet.
    Object.assign(foe, { reload: 20, fireAtWill: true, ammo: 10,
      speedNow: 0, lastFiredAt: -999 });
    const ducked = units.duckedBehindParapet(foe);
    const duckedEye = units.sightHeightFor(foe, 1.7);
    const duckedVisible = units.unitVisible(foe);
    const flat = combat.coverDetailFor(foe, me.x, me.z);
    // Loaded and manning the step: exposed, taller sight line.
    foe.reload = 0;
    const onStep = units.onFiringStep(foe);
    const stepEye = units.sightHeightFor(foe, 1.7);
    foe.engaged = true;
    const stepVisible = units.unitVisible(foe);
    foe.engaged = false;
    // Moving through the work is exposed, not ducked.
    foe.reload = 20; foe.speedNow = 2;
    const movingDucked = units.duckedBehindParapet(foe);
    const movingEye = units.sightHeightFor(foe, 1.7);
    return { ducked, duckedEye, duckedVisible,
      canTargetFlat: flat.canTargetFlat, deadGround: flat.deadGround,
      onStep, stepEye, stepVisible, movingDucked, movingEye };
  });
  assert.equal(out.ducked, true, 'reloading in the trench is ducked');
  assert.ok(out.duckedEye < 1.7,
    `ducked sight height below eye level, actual ${out.duckedEye}`);
  assert.equal(out.duckedVisible, false, 'ducked defender not spotted');
  assert.equal(out.canTargetFlat, false, 'flat fire cannot reach ducked defender');
  assert.equal(out.onStep, true, 'loaded defender mans the firing step');
  assert.ok(out.stepEye > 1.7,
    `step sight height above eye level, actual ${out.stepEye}`);
  assert.equal(out.stepVisible, true, 'defender on the step can be spotted');
  assert.equal(out.movingDucked, false, 'moving through a work is not ducked');
  assert.equal(out.movingEye, 1.7, 'moving defender at plain eye height');
});

/** Authored flat ground, one line regiment a side, battle phase at
 *  t=10, clear weather unless extra says otherwise. fn(me, foe, T,
 *  {setup, cold, tick, put}) runs in the page; setup(extra) starts a
 *  fresh authored battle and returns a fresh [me, foe] pair, cold(u)
 *  resets u's spotting tracker, tick(u, secs) polls unitVisible
 *  while battle time advances, put(u, x, z) moves men with the unit.
 *  Added for the #65 review: each rule below was mutation-checked
 *  (break the rule in src, the named test fails, revert). */
const authored = (extra, fn) => app.eval(async (ex, src) => {
  const T = window.T, { G, battle, units } = T;
  await window.__game.startBattle({ aiVsAi: true, seed: 5 });
  const line = u => u.def.missile && !u.def.mounted && !u.def.artillery
    && u.formation === 'line';
  const setup = (e2 = {}) => {
    battle.startBattle({ ...G.scenario, features: [], zones: [],
      road: undefined, river: undefined, weather: 'clear',
      heightProfile: { slopeZ: 0, micro: 0, hills: [] }, ...e2 },
      'a', true, 5);
    G.simming = true; G.aiVsAi = false; G.playerSide = 'a';
    G.phase = 'battle'; G.battleTime = 10;
    const me = G.units.find(u => u.side === 'a' && line(u));
    const foe = G.units.find(u => u.side === 'b' && line(u));
    G.units = G.units.filter(u => u === me || u === foe);
    for (const u of [me, foe]) Object.assign(u, { morale: 80,
      fireAtWill: false, ammo: 10, hidden: false, revealed: false,
      engaged: false, state: 'steady', speedNow: 0,
      lastFiredAt: -999, reload: 0, awake: true });
    return [me, foe];
  };
  const cold = u => { u.hidden = true; units.unitVisible(u); u.hidden = false; };
  const tick = (u, secs) => {
    let v;
    for (let t = 0; t < secs; t += 0.3) {
      G.battleTime += 0.3; v = units.unitVisible(u);
    }
    return v;
  };
  const put = (u, x, z) => {
    for (const s of u.men) { s.x += x - u.x; s.z += z - u.z; }
    u.x = x; u.z = z;
  };
  const [me, foe] = setup(ex);
  return (0, eval)(`(${src})`)(me, foe, T, { setup, cold, tick, put });
}, extra, String(fn));

test('firing reveals at once from cold, even beyond fog sight', async () => {
  const out = await authored({}, (me, foe, T, { cold, tick }) => {
    const { G, units } = T;
    G.scenario = { ...G.scenario, weather: 'fog' }; // sight cap 105m
    me.x = 0; me.z = 100; foe.x = 0; foe.z = -100; // 200m apart
    cold(foe);
    const silent = tick(foe, 3);
    foe.lastFiredAt = G.battleTime;
    const firing = units.unitVisible(foe); // no dwell: same instant
    return { silent, firing };
  });
  assert.equal(out.silent, false, 'silent enemy beyond fog sight stays hidden');
  assert.equal(out.firing, true, 'the volley itself reveals him at once');
});

test('ducked defender who just fired stays hidden behind the parapet', async () => {
  const out = await authored(
    { features: [{ kind: 'trench', x: 0, z: -50, w: 60, d: 10 }] },
    (me, foe, T, { setup, cold, tick }) => {
      const { G, units } = T;
      me.x = 0; me.z = 50; foe.x = 0; foe.z = -50;
      // Just fired, now ducked to reload (hold fire keeps him off
      // the step): muzzle smoke must not render him through the work.
      Object.assign(foe, { reload: 20, fireAtWill: false, ammo: 10,
        speedNow: 0, lastFiredAt: G.battleTime });
      const ducked = units.duckedBehindParapet(foe);
      cold(foe);
      const duckedSeen = tick(foe, 3);
      // Control: same trench, loaded and manning the step, just
      // fired - seen at once.
      const [me2, foe2] = setup(
        { features: [{ kind: 'trench', x: 0, z: -50, w: 60, d: 10 }] });
      me2.x = 0; me2.z = 50; foe2.x = 0; foe2.z = -50;
      Object.assign(foe2, { reload: 0, fireAtWill: true, ammo: 10,
        speedNow: 0, lastFiredAt: G.battleTime });
      cold(foe2);
      const stepSeen = units.unitVisible(foe2);
      return { ducked, duckedSeen, stepSeen };
    });
  assert.equal(out.ducked, true, 'reloading in the trench is ducked');
  assert.equal(out.duckedSeen, false,
    'just-fired but ducked: firing reveal does not show him');
  assert.equal(out.stepSeen, true, 'on the step and just fired: seen');
});

test('close range hysteresis: seen enemy kept at 35m, cold one not spotted', async () => {
  const out = await authored(
    { features: [{ kind: 'trench', x: 0, z: -35, w: 60, d: 10 }] },
    (me, foe, T, { cold, tick }) => {
      const { units } = T;
      // Ducked foe 35m off: between close-enter 30m and close-exit
      // 40m, and ducking gives no other evidence.
      me.x = 0; me.z = 0; foe.x = 0; foe.z = -35;
      Object.assign(foe, { reload: 20, fireAtWill: true, ammo: 10, speedNow: 0 });
      const ducked = units.duckedBehindParapet(foe);
      cold(foe);
      const coldSeen = tick(foe, 3);
      foe.engaged = true; units.unitVisible(foe); foe.engaged = false;
      const keptSeen = tick(foe, 6); // past every dwell
      return { ducked, coldSeen, keptSeen };
    });
  assert.equal(out.ducked, true);
  assert.equal(out.coldSeen, false, '35m does not spot a ducked enemy cold');
  assert.equal(out.keptSeen, true,
    'once seen, 35m close range keeps him seen (exit margin)');
});

test('spotting range hysteresis in woods: kept at 52m, not spotted cold', async () => {
  const out = await authored(
    { features: [{ kind: 'woods', x: 0, z: 0, w: 420, d: 310,
        woods: { species: 'oak' } }] },
    (me, foe, T, { cold, tick }) => {
      const { units } = T;
      // Deep oak spotting range ~48m: 52m is outside the enter
      // threshold (0.88x) but inside the exit one (1.15x).
      me.x = 0; me.z = 26; foe.x = 0; foe.z = -26;
      const range = units.spottingRangeFor(foe);
      const concealed = units.isConcealed(foe);
      cold(foe);
      const coldSeen = tick(foe, 3);
      foe.engaged = true; units.unitVisible(foe); foe.engaged = false;
      const keptSeen = tick(foe, 6);
      return { range, concealed, coldSeen, keptSeen };
    });
  assert.equal(out.concealed, true, 'foe concealed in deep oak');
  assert.ok(out.range > 45 && out.range < 52,
    `spotting range ${out.range.toFixed(1)}m puts 52m in the margin band`);
  assert.equal(out.coldSeen, false, '52m in oak does not spot cold');
  assert.equal(out.keptSeen, true,
    'once seen, the exit margin keeps him seen at 52m');
});

test('visibility range hysteresis in fog: kept at 110m, not spotted cold', async () => {
  const out = await authored({}, (me, foe, T, { cold, tick }) => {
    const { G, units } = T;
    G.scenario = { ...G.scenario, weather: 'fog' }; // cap 105m
    me.x = 0; me.z = 55; foe.x = 0; foe.z = -55; // 110m: enter 92m, exit 121m
    cold(foe);
    const coldSeen = tick(foe, 3);
    foe.engaged = true; units.unitVisible(foe); foe.engaged = false;
    const keptSeen = tick(foe, 6);
    return { coldSeen, keptSeen };
  });
  assert.equal(out.coldSeen, false, '110m in fog does not spot cold');
  assert.equal(out.keptSeen, true,
    'once seen, the exit margin keeps him seen at 110m in fog');
});

test('spotting uses parapet eye heights at both ends of the sightline', async () => {
  const out = await authored(
    { features: [{ kind: 'hedge', x: 0, z: -40, w: 80, d: 5 }] },
    (me, foe, T, { setup, cold, tick }) => {
      const { G, units } = T;
      // Target end: hedge (1.8m) just in front of the foe blocks an
      // eye-level sightline to a plain target; on the firing step
      // his raised sight height clears it and he is spotted.
      me.x = 0; me.z = 50; foe.x = 0; foe.z = -50;
      cold(foe);
      const plainTarget = tick(foe, 3);
      G.features.push({ destroyed: false,
        def: { kind: 'trench', x: 0, z: -50, w: 60, d: 10 } });
      Object.assign(foe, { reload: 0, fireAtWill: true, ammo: 10, speedNow: 0 });
      const onStep = units.onFiringStep(foe);
      cold(foe);
      const stepTarget = tick(foe, 3);
      // Spotter end: fence (1.4m) just in front of my ducked
      // regiment blocks its lowered sightline; stepping up (or
      // standing plain) sees over it.
      const [me2, foe2] = setup(
        { features: [{ kind: 'fence', x: 0, z: 40, w: 60, d: 2 }] });
      me2.x = 0; me2.z = 50; foe2.x = 0; foe2.z = -50;
      G.features.push({ destroyed: false,
        def: { kind: 'trench', x: 0, z: 50, w: 60, d: 10 } });
      Object.assign(me2, { reload: 20, fireAtWill: true, ammo: 10, speedNow: 0 });
      const meDucked = units.duckedBehindParapet(me2);
      cold(foe2);
      const duckedSpotter = tick(foe2, 3);
      me2.reload = 0; // manning the step
      cold(foe2);
      const stepSpotter = tick(foe2, 3);
      return { plainTarget, onStep, stepTarget,
        meDucked, duckedSpotter, stepSpotter };
    });
  assert.equal(out.plainTarget, false, 'hedge hides a plain target at 100m');
  assert.equal(out.onStep, true);
  assert.equal(out.stepTarget, true,
    'defender on the step is spotted over the hedge (raised target height)');
  assert.equal(out.meDucked, true);
  assert.equal(out.duckedSpotter, false,
    'ducked spotter cannot see over the fence (lowered eye height)');
  assert.equal(out.stepSpotter, true, 'stepped-up spotter sees over it');
});

test('shooting uses the shooter parapet height over a hedge', async () => {
  const out = await authored(
    { features: [{ kind: 'hedge', x: 0, z: 40, w: 80, d: 5 }] },
    (me, foe, T) => {
      const { G, combat } = T;
      // Hedge just in front of the shooter: eye-level fire is
      // partly masked, firing-step height clears it fully.
      me.x = 0; me.z = 50; me.facing = 0;
      foe.x = 0; foe.z = -50; foe.facing = Math.PI;
      const plain = combat.coverDetailFor(foe, me.x, me.z, 0);
      G.features.push({ destroyed: false,
        def: { kind: 'trench', x: 0, z: 50, w: 60, d: 10 } });
      Object.assign(me, { reload: 0, fireAtWill: true, ammo: 10, speedNow: 0 });
      const step = combat.coverDetailFor(foe, me.x, me.z, 0);
      return { plainExp: plain.exposure, plainClear: plain.clearFrac,
        stepExp: step.exposure, stepClear: step.clearFrac };
    });
  assert.ok(out.plainClear < 1,
    `hedge masks eye-level fire (clearFrac ${out.plainClear})`);
  assert.equal(out.stepClear, 1, 'firing step clears the hedge fully');
  assert.ok(out.stepExp > out.plainExp + 0.1,
    `step shooter exposure ${out.stepExp} vs plain ${out.plainExp}`);
});

test('shooting uses the target parapet height over a hedge', async () => {
  const out = await authored(
    { features: [{ kind: 'hedge', x: 0, z: -40, w: 80, d: 5 }] },
    (me, foe, T) => {
      const { G, combat } = T;
      // Hedge just in front of the target: plain and ducked
      // targets are masked, the step target shows over it.
      me.x = 0; me.z = 50; me.facing = 0;
      foe.x = 0; foe.z = -50; foe.facing = Math.PI;
      const plain = combat.coverDetailFor(foe, me.x, me.z, 0);
      G.features.push({ destroyed: false,
        def: { kind: 'trench', x: 0, z: -50, w: 60, d: 10 } });
      Object.assign(foe, { reload: 0, fireAtWill: true, ammo: 10, speedNow: 0 });
      const step = combat.coverDetailFor(foe, me.x, me.z, 0);
      foe.reload = 20; // ducked to reload
      const ducked = combat.coverDetailFor(foe, me.x, me.z, 0);
      return { plainClear: plain.clearFrac, stepClear: step.clearFrac,
        duckedClear: ducked.clearFrac, duckedFlat: ducked.canTargetFlat };
    });
  assert.equal(out.plainClear, 0, 'hedge masks a plain target');
  assert.ok(out.stepClear > 0.5,
    `step target shows over the hedge (clearFrac ${out.stepClear})`);
  assert.equal(out.duckedClear, 0, 'ducked target masked again');
  assert.equal(out.duckedFlat, false, 'flat fire cannot reach ducked target');
});

test('loaded regiment moving through a work holds fire; open and step fire', async () => {
  const out = await authored(
    { features: [{ kind: 'trench', x: 0, z: 40, w: 80, d: 10 }] },
    (me, foe, T, { setup, put }) => {
      const { combat } = T;
      // Speed 1.0 is the isolating case: too fast to man the step
      // (>= 0.8, so ducked behind the parapet) but under the
      // fire-while-moving gate (1.1). updateFire is called with
      // the mid-stride state the sim would hand it.
      const run = (works, speed) => {
        const [a, b] = setup(works
          ? { features: [{ kind: 'trench', x: 0, z: 40, w: 80, d: 10 }] }
          : {});
        put(b, 0, -40); b.facing = Math.PI; b.fireAtWill = false;
        b.revealed = true;
        put(a, 0, 40); a.facing = 0;
        Object.assign(a, { reload: 0, fireAtWill: true, ammo: 10,
          speedNow: speed, stillSince: -99 });
        combat.updateFire(a, 0.1);
        return a.ammo;
      };
      return { inWorks: run(true, 1.0), open: run(false, 1.0),
        onStep: run(true, 0) };
    });
  assert.equal(out.inWorks, 10, 'moving through the work: fire held');
  assert.equal(out.open, 9, 'same speed in the open: volley fired');
  assert.equal(out.onStep, 9, 'stationary on the step: volley fired');
});

test('ghost ring drawn on the field at last-known, gone next battle', async () => {
  const out = await authored({}, (me, foe, T) => {
    const { G, battle, units, scene } = T;
    me.x = 0; me.z = 50; foe.x = 0; foe.z = -50;
    foe.engaged = true; units.unitVisible(foe); foe.engaged = false;
    G.scenario = { ...G.scenario, weather: 'fog' };
    foe.x = 60; foe.z = -150; // slips away unseen
    let ghost = null;
    for (let i = 0; i < 40 && !ghost; i++) {
      G.battleTime += 0.25; units.unitVisible(foe);
      ghost = units.unitGhost(foe);
    }
    window.T.frame();
    const rings = [];
    G.worldGroup.traverse(o => {
      if (o.geometry?.type === 'RingGeometry' && o.visible)
        rings.push({ x: o.position.x, z: o.position.z,
          op: o.material.opacity, inWorld: o.parent === G.worldGroup });
    });
    // Next battle: no visible ghost ring anywhere in the scene.
    battle.startBattle({ ...G.scenario, features: [], zones: [],
      weather: 'clear' }, 'a', true, 5);
    G.phase = 'battle';
    window.T.frame();
    const after = [];
    scene.scene.traverse(o => {
      if (o.geometry?.type === 'RingGeometry' && o.visible
          && Math.abs(o.position.x) < 1 && Math.abs(o.position.z + 50) < 1)
        after.push({ x: o.position.x, z: o.position.z });
    });
    return { ghost, rings, after };
  });
  assert.ok(out.ghost, 'ghost exists');
  const ring = out.rings.find(r => Math.abs(r.x) < 1 && Math.abs(r.z + 50) < 1);
  assert.ok(ring, `visible ring at last-known (0,-50): ${JSON.stringify(out.rings)}`);
  assert.ok(ring.op > 0, `ring opacity ${ring.op}`);
  assert.equal(ring.inWorld, true, 'ring lives in the battle world group');
  assert.deepEqual(out.after, [], 'no ghost ring leaks into the next battle');
});

test('firing reveal lasts by weapon reload: musket still shown at 15s, bow not', async () => {
  const out = await authored({}, (me, foe, T, { setup, cold, tick }) => {
    const { G, units } = T;
    // Beyond fog sight, only the firing reveal can show him. Both
    // regiments fired 15s ago: a musket (26s reload, the Plevna
    // flicker was a flat 6s reveal under a 7.5s rifle reload) is
    // still revealed; a bow (6s reload) is long silent again.
    const run = missile => {
      const [a, b] = setup({});
      G.scenario = { ...G.scenario, weather: 'fog' };
      a.x = 0; a.z = 100; b.x = 0; b.z = -100; // 200m apart
      b.def = { ...b.def, missile };
      cold(b);
      b.lastFiredAt = G.battleTime - 15;
      return { reveal: units.firingRevealFor(b),
        seen: tick(b, 1.5) };
    };
    return { musket: run('musket'), bow: run('bow') };
  });
  assert.ok(out.musket.reveal > 15,
    `musket reveal ${out.musket.reveal}s outlasts its reload cycle`);
  assert.equal(out.musket.seen, true,
    'musket regiment still revealed 15s after its volley');
  assert.ok(out.bow.reveal < 15, `bow reveal ${out.bow.reveal}s is short`);
  assert.equal(out.bow.seen, false,
    'bow regiment silent for 15s is hidden again (reveal is bounded)');
});

test('observer and own-side sightings stay current: ghost at latest position', async () => {
  const out = await authored({}, (me, foe, T, { setup, cold }) => {
    const { G, units } = T;
    const pollGhost = u => {
      let ghost = null;
      for (let i = 0; i < 30 && !ghost; i++) {
        G.battleTime += 0.3;
        units.unitVisible(u);
        ghost = units.unitGhost(u);
      }
      return ghost;
    };
    // Observer: foe beyond fog sight, seen only because aiVsAi.
    // His tracker must follow him, so taking control does not
    // blink him out or ghost him where he used to be.
    G.scenario = { ...G.scenario, weather: 'fog' };
    me.x = 0; me.z = 100; foe.x = 0; foe.z = -100;
    cold(foe);
    G.aiVsAi = true;
    const observerSeen = units.unitVisible(foe);
    foe.x = 60; foe.z = -150; G.battleTime += 1;
    const observerMoved = units.unitVisible(foe);
    G.aiVsAi = false; // take control: now honestly unseen in fog
    const observerGhost = pollGhost(foe);
    // Own side: same warm tracker for my own regiment, checked by
    // handing the view to the other side afterwards.
    const [me2, foe2] = setup({});
    G.scenario = { ...G.scenario, weather: 'fog' };
    me2.x = 0; me2.z = 100; foe2.x = 0; foe2.z = -100;
    G.playerSide = 'b'; cold(me2); G.playerSide = 'a';
    const ownSeen = units.unitVisible(me2);
    me2.x = -60; me2.z = 150; G.battleTime += 1;
    const ownMoved = units.unitVisible(me2);
    G.playerSide = 'b'; // now me2 is the unseen enemy in fog
    const ownGhost = pollGhost(me2);
    return { observerSeen, observerMoved, observerGhost,
      ownSeen, ownMoved, ownGhost };
  });
  assert.equal(out.observerSeen, true);
  assert.equal(out.observerMoved, true);
  assert.ok(out.observerGhost, 'observer-warmed tracker ghosts, not blinks out');
  assert.equal(out.observerGhost.x, 60,
    `ghost at latest observer-seen x, actual ${out.observerGhost.x}`);
  assert.equal(out.observerGhost.z, -150,
    `ghost at latest observer-seen z, actual ${out.observerGhost.z}`);
  assert.equal(out.ownSeen, true);
  assert.equal(out.ownMoved, true);
  assert.ok(out.ownGhost, 'own-side tracker ghosts after the view flips');
  assert.equal(out.ownGhost.x, -60,
    `ghost at latest own-side x, actual ${out.ownGhost.x}`);
  assert.equal(out.ownGhost.z, 150,
    `ghost at latest own-side z, actual ${out.ownGhost.z}`);
});

test('dead-ground margin at 320m: not spotted cold, kept once seen', async () => {
  const out = await authored(
    { heightProfile: { slopeZ: 0, micro: 0, hills: [[0, 0, 12, 40]] } },
    (me, foe, T, { cold, tick }) => {
      const { units } = T;
      // 320m apart with a crest between: no honest LOS either way.
      // Inside the 340m spotting gate a cold enemy stays hidden,
      // but past the 300m losing gate a seen enemy is kept - the
      // margin that stops crest-line toggling at long range.
      me.x = 0; me.z = 160; foe.x = 0; foe.z = -160;
      cold(foe);
      const coldSeen = tick(foe, 3);
      foe.engaged = true; units.unitVisible(foe); foe.engaged = false;
      const keptSeen = tick(foe, 6); // past every dwell
      return { coldSeen, keptSeen };
    });
  assert.equal(out.coldSeen, false,
    '320m over a crest does not spot a cold enemy');
  assert.equal(out.keptSeen, true,
    'once seen, 320m over a crest keeps him seen (300/340 margin)');
});
