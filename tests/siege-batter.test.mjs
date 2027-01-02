// Siege step 4 (#114): guns batter a fort wall section. Driven through
// the real game (app harness): select both batteries, click the south
// section the wall line stands on, and the section must fall, opening
// a breach, with the men on it dropped back inside - nobody left
// standing on a missing wall. A bastion refuses the order (Ian Dec 30:
// straight walls breach, corner bastions cannot).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(closeApp);

test('batter order: section falls, breach opens, men drop off inside', async () => {
  const r = await app.eval(async () => {
    await window.__game.startScenario('fort', 'a', 101);
    const G = window.T.G;
    const sec = G.features.find(f => f.def.tag === 'fort:section:S:2');
    const wallLine = G.units.find(u => u.name === 'Wall Line (parapet)');
    const before = { men: wallLine.men.filter(m => m.alive).length,
      onWall: wallLine.onWall, z: wallLine.z, hp: sec.hp, maxHp: sec.maxHp };
    // One solid hit from falling, so the suite measures the batter
    // mechanism, not the 2-4 minute tuning (siege bench owns that).
    sec.hp = 40;
    const mine = G.units.filter(u => u.side === 'a');
    const guns = mine.map((u, i) => u.def.artillery ? i : -1).filter(i => i >= 0);
    window.__game.selectUnits(guns);
    window.__game.orderMove(sec.def.x, sec.def.z);
    const toast = document.querySelector('#infoBar')?.textContent ?? '';
    const ordered = mine.filter(u => u.def.artillery)
      .map(u => window.T.command.peekCommandState(u)?.batterFeature ?? null);
    let breachAt = null;
    for (let t = 0; t < 150 && breachAt === null; t += 5) {
      window.__game.simulate(5);
      if (sec.destroyed) breachAt = G.battleTime;
    }
    window.__game.simulate(5); // let the dropped men settle
    const alive = wallLine.men.filter(m => m.alive);
    return { before, toast, ordered, breachAt,
      destroyed: sec.destroyed, hp: sec.hp, scaleY: sec.group.scale.y,
      line: { onWall: wallLine.onWall, wallSeg: wallLine.wallSeg,
        x: wallLine.x, z: wallLine.z, men: alive.length,
        maxManY: Math.max(...alive.map(m => m.y)),
        menOnSection: alive.filter(m =>
          Math.abs(m.x - sec.def.x) < 6 && Math.abs(m.z - sec.def.z) < 5
          && m.y > 3).length },
      segGone: !G.wallSegments.some(s => s.sectionId === 'fort-S-2'),
      routeRound: (() => { // walkway cut: neighbours no longer link through
        const p1 = G.wallSegments.find(s => s.id === 'fort-S-1-p');
        return p1 ? p1.neighbours.includes('fort-S-2-p') : null;
      })(),
    };
  });
  assert.match(r.toast, /batter/i, `batter ack toast: ${r.toast}`);
  assert.ok(r.ordered.every(v => v !== null),
    `both batteries hold a batter target: ${JSON.stringify(r.ordered)}`);
  assert.ok(r.breachAt !== null && r.destroyed,
    `section never fell (hp ${r.hp}, destroyed ${r.destroyed})`);
  assert.ok(r.scaleY < 0.5, `rubble slope stays low, scaleY ${r.scaleY}`);
  assert.equal(r.before.onWall, true, 'wall line starts on the section');
  assert.equal(r.line.onWall, false, 'men dropped off the falling section');
  assert.equal(r.line.wallSeg, null, 'no stale wall segment');
  assert.equal(r.line.menOnSection, 0, 'nobody floats on the missing wall');
  assert.ok(r.line.z < 44, `dropped back inside, z ${r.line.z.toFixed(1)}`);
  assert.ok(r.segGone, 'fallen section leaves the walk graph');
  assert.equal(r.routeRound, false, 'walkway is cut at the breach');
  assert.deepEqual(app.errors, []);
});

test('bastion refuses a batter order; guns keep no batter target', async () => {
  const r = await app.eval(async () => {
    await window.__game.startScenario('fort', 'a', 101);
    const G = window.T.G;
    const bas = G.features.find(f => f.def.tag === 'fort:bastion:SE');
    const mine = G.units.filter(u => u.side === 'a');
    const guns = mine.map((u, i) => u.def.artillery ? i : -1).filter(i => i >= 0);
    window.__game.selectUnits(guns);
    window.__game.orderMove(bas.def.x, bas.def.z);
    const toast = [...document.querySelectorAll('.toast')].at(-1)?.textContent ?? '';
    return { toast, hp: bas.hp,
      ordered: mine.filter(u => u.def.artillery)
        .map(u => window.T.command.peekCommandState(u)?.batterFeature ?? null) };
  });
  assert.match(r.toast, /too strong|bastion/i, `bastion refusal toast: ${r.toast}`);
  assert.ok(r.ordered.every(v => v === null),
    `no batter target on a bastion: ${JSON.stringify(r.ordered)}`);
  assert.deepEqual(app.errors, []);
});

test('section beside the regiment centre: overhanging men do not float', async () => {
  const r = await app.eval(async () => {
    await window.__game.startScenario('fort', 'a', 101);
    const G = window.T.G;
    // S:1 sits beside the wall lines' centre (x -6): the line is wider
    // than one 12m section, so its flank stands over S:1.
    const sec = G.features.find(f => f.def.tag === 'fort:section:S:1');
    const lines = G.units.filter(u => u.name.startsWith('Wall Line'));
    const flankBefore = lines.map(u => u.men.filter(m => m.alive
      && Math.abs(m.x - sec.def.x) <= sec.def.w / 2
      && Math.abs(m.z - sec.def.z) <= sec.def.d / 2 && m.y > 3).length);
    sec.hp = 40;
    const mine = G.units.filter(u => u.side === 'a');
    const guns = mine.map((u, i) => u.def.artillery ? i : -1).filter(i => i >= 0);
    window.__game.selectUnits(guns);
    window.__game.orderMove(sec.def.x, sec.def.z);
    let breachAt = null;
    for (let t = 0; t < 150 && breachAt === null; t += 5) {
      window.__game.simulate(5);
      if (sec.destroyed) breachAt = G.battleTime;
    }
    window.__game.simulate(15); // reviewer counted floaters 15s after
    const menOverGap = G.units.flatMap(u => u.men).filter(m => m.alive
      && Math.abs(m.x - sec.def.x) <= sec.def.w / 2
      && Math.abs(m.z - sec.def.z) <= sec.def.d / 2 && m.y > 3).length;
    return { flankBefore, breachAt, destroyed: sec.destroyed, menOverGap,
      lines: lines.map(u => ({ name: u.name, onWall: u.onWall,
        x: u.x, z: u.z, wallPath: u.wallPath.length })) };
  });
  assert.ok(r.flankBefore.some(n => n > 0),
    `setup: a flank stands over S:1 before it falls ${JSON.stringify(r.flankBefore)}`);
  assert.ok(r.breachAt !== null && r.destroyed, 'S:1 fell');
  assert.equal(r.menOverGap, 0,
    `no men float over the fallen section, lines ${JSON.stringify(r.lines)}`);
  assert.deepEqual(app.errors, []);
});

test('regiment in transit halts before a section that falls ahead of it', async () => {
  const r = await app.eval(async () => {
    await window.__game.startScenario('fort', 'b', 101);
    const G = window.T.G;
    const line = G.units.find(u => u.name === 'Wall Line (behind)');
    const sec = G.features.find(f => f.def.tag === 'fort:section:S:4');
    const mine = G.units.filter(u => u.side === 'b');
    window.__game.selectUnits([mine.indexOf(line)]);
    window.__game.orderMove(30, 46.5); // along the south wall, through S:4
    const pathBefore = line.wallPath.map(p => ({ x: p.x, z: p.z }));
    window.__game.simulate(2); // in transit, still west of S:4
    const atCollapse = { x: line.x, z: line.z, onWall: line.onWall };
    sec.destroyed = true; sec.hp = 0;
    window.T.combat.collapseWallFeature(sec);
    window.__game.simulate(40);
    const menOverGap = line.men.filter(m => m.alive
      && Math.abs(m.x - sec.def.x) <= sec.def.w / 2
      && Math.abs(m.z - sec.def.z) <= sec.def.d / 2 && m.y > 3).length;
    return { pathBefore, atCollapse, menOverGap,
      line: { x: line.x, z: line.z, onWall: line.onWall,
        wallSeg: line.wallSeg, wallPath: line.wallPath.length,
        order: line.order } };
  });
  assert.ok(r.pathBefore.length > 0, `setup: wall path ordered ${JSON.stringify(r.pathBefore)}`);
  assert.equal(r.menOverGap, 0,
    `no men cross the gap in mid-air, line ${JSON.stringify(r.line)}`);
  assert.ok(r.line.x < 12 || !r.line.onWall,
    `regiment halts west of the gap or drops inside, line ${JSON.stringify(r.line)}`);
  assert.equal(r.line.wallPath, 0, 'stale wall path cleared');
  // Sent TO the section that falls: same halt, nobody stops in the air.
  const r2 = await app.eval(async () => {
    await window.__game.startScenario('fort', 'b', 101);
    const G = window.T.G;
    const line = G.units.find(u => u.name === 'Wall Line (behind)');
    const sec = G.features.find(f => f.def.tag === 'fort:section:S:4');
    const mine = G.units.filter(u => u.side === 'b');
    window.__game.selectUnits([mine.indexOf(line)]);
    window.__game.orderMove(sec.def.x, 46.5);
    window.__game.simulate(2);
    sec.destroyed = true; sec.hp = 0;
    window.T.combat.collapseWallFeature(sec);
    window.__game.simulate(40);
    return { menOverGap: line.men.filter(m => m.alive
        && Math.abs(m.x - sec.def.x) <= sec.def.w / 2
        && Math.abs(m.z - sec.def.z) <= sec.def.d / 2 && m.y > 3).length,
      line: { x: line.x, z: line.z, onWall: line.onWall,
        wallPath: line.wallPath.length } };
  });
  assert.equal(r2.menOverGap, 0,
    `sent to the fallen section, nobody in the air ${JSON.stringify(r2.line)}`);
  assert.equal(r2.line.wallPath, 0, 'path to fallen section cleared');
  assert.deepEqual(app.errors, []);
});

test('siege map: ballistae batter the curtain down, men drop near where they stood', async () => {
  const r = await app.eval(async () => {
    await window.__game.startScenario('siege', 'a', 101);
    const G = window.T.G;
    const wall = G.features.find(f => f.def.label === 'Curtain wall' && f.def.x < 0);
    const archers = G.units.find(u => u.name === 'Wall Archers (west)');
    const before = { x: archers.x, z: archers.z, onWall: archers.onWall,
      hp: wall.hp, maxHp: wall.maxHp };
    wall.hp = 40; // one solid bolt from falling; tuning is not measured here
    // Own-wall guard: the garrison side may not batter its own wall.
    const ownGun = G.units.find(u => u.side === 'a' && u.def.artillery);
    ownGun.side = 'b';
    const ownWall = window.T.orders.orderBatter(ownGun, G.features.indexOf(wall), true);
    ownGun.side = 'a';
    const mine = G.units.filter(u => u.side === 'a');
    const guns = mine.map((u, i) => u.def.artillery ? i : -1).filter(i => i >= 0);
    window.__game.selectUnits(guns);
    window.__game.orderMove(wall.def.x, wall.def.z);
    const toast = document.querySelector('#infoBar')?.textContent ?? '';
    const ordered = mine.filter(u => u.def.artillery)
      .map(u => window.T.command.peekCommandState(u)?.batterFeature ?? null);
    let breachAt = null;
    for (let t = 0; t < 180 && breachAt === null; t += 5) {
      window.__game.simulate(5);
      if (wall.destroyed) breachAt = G.battleTime;
    }
    window.__game.simulate(5);
    const menOverGap = G.units.flatMap(u => u.men).filter(m => m.alive
      && Math.abs(m.x - wall.def.x) <= wall.def.w / 2
      && Math.abs(m.z - wall.def.z) <= wall.def.d / 2 && m.y > 3).length;
    return { before, toast, ordered, breachAt, destroyed: wall.destroyed,
      hp: wall.hp, menOverGap, ownWall,
      archers: { x: archers.x, z: archers.z, onWall: archers.onWall } };
  });
  assert.ok(r.ordered.every(v => v !== null),
    `ballistae hold a batter target: ${JSON.stringify(r.ordered)} toast ${r.toast}`);
  assert.ok(r.breachAt !== null && r.destroyed,
    `curtain never fell to bolts (hp ${r.hp})`);
  assert.equal(r.menOverGap, 0, 'nobody floats over the fallen curtain');
  assert.ok(Math.abs(r.archers.x - r.before.x) < 15,
    `archers drop near where they stood, x ${r.before.x} -> ${r.archers.x}`);
  assert.ok(r.archers.z < r.before.z - 2 && r.archers.z > r.before.z - 20,
    `archers drop just inside the wall, z ${r.before.z} -> ${r.archers.z}`);
  assert.equal(r.ownWall, false, 'garrison may not batter its own wall');
  assert.deepEqual(app.errors, []);
});

test('dead bodies over a fallen section drop to the ground too', async () => {
  const r = await app.eval(async () => {
    await window.__game.startScenario('fort', 'a', 101);
    const G = window.T.G;
    const sec = G.features.find(f => f.def.tag === 'fort:section:S:1');
    const over = m => Math.abs(m.x - sec.def.x) <= sec.def.w / 2
      && Math.abs(m.z - sec.def.z) <= sec.def.d / 2;
    // Kill every man standing over S:1, whichever regiment, plus plant
    // one body from a regiment that never stood on the wall.
    let killed = 0;
    for (const u of G.units) for (const m of u.men)
      if (m.alive && over(m) && m.y > 3) { m.alive = false; killed++; }
    const outsider = G.units.find(u => !u.onWall && u.men.some(m => m.alive));
    const planted = outsider.men.find(m => m.alive);
    planted.alive = false;
    planted.x = sec.def.x; planted.z = sec.def.z; planted.y = 5.3;
    const deadBefore = G.units.flatMap(u => u.men)
      .filter(m => !m.alive && over(m) && m.y > 3).length;
    sec.destroyed = true; sec.hp = 0;
    window.T.combat.collapseWallFeature(sec);
    window.__game.simulate(20); // reviewer counted bodies 20s after
    const deadAfter = G.units.flatMap(u => u.men)
      .filter(m => !m.alive && over(m) && m.y > 3).length;
    const aliveAfter = G.units.flatMap(u => u.men)
      .filter(m => m.alive && over(m) && m.y > 3).length;
    return { killed, deadBefore, deadAfter, aliveAfter,
      plantedY: planted.y };
  });
  assert.ok(r.deadBefore > 0, `setup: bodies over S:1 ${JSON.stringify(r)}`);
  assert.equal(r.deadAfter, 0,
    `no bodies hang over the breach ${JSON.stringify(r)}`);
  assert.equal(r.aliveAfter, 0, 'no living men over the breach either');
  assert.deepEqual(app.errors, []);
});

test('fallen section takes its ramp model with it', async () => {
  const r = await app.eval(async () => {
    await window.__game.startScenario('fort', 'a', 101);
    const G = window.T.G;
    const sec = G.features.find(f => f.def.tag === 'fort:section:S:1');
    const ramp = G.wallStairs.find(s => s.segmentId === 'fort-S-1-r');
    const model = ramp && G.worldGroup.children.find(c =>
      Math.abs(c.position.x - ramp.groundX) < .01
      && Math.abs(c.position.z - ramp.groundZ) < .01);
    const before = { ramp: !!ramp, model: !!model,
      visible: model ? model.visible : null,
      stairs: G.wallStairs.length };
    sec.destroyed = true; sec.hp = 0;
    window.T.combat.collapseWallFeature(sec);
    return { before,
      stairGone: !G.wallStairs.some(s => s.segmentId === 'fort-S-1-r'),
      modelGone: !model || model.visible === false
        || !G.worldGroup.children.includes(model) };
  });
  assert.ok(r.before.ramp && r.before.model && r.before.visible,
    `setup: S:1 ramp model stands ${JSON.stringify(r.before)}`);
  assert.ok(r.stairGone, 'ramp leaves the walk graph');
  assert.ok(r.modelGone, 'ramp model does not stand alone behind the gap');
  assert.deepEqual(app.errors, []);
});

test('siege masonry is tuned for a 2-4 minute batter, fort unchanged', async () => {
  const r = await app.eval(async () => {
    await window.__game.startScenario('siege', 'a', 101);
    const G = window.T.G;
    const curtain = G.features.find(f => f.def.label === 'Curtain wall');
    const gate = G.features.find(f => f.def.kind === 'gate');
    const siege = { curtain: curtain.maxHp, gate: gate.maxHp };
    await window.__game.startScenario('fort', 'a', 101);
    const sec = G.features.find(f => f.def.tag === 'fort:section:S:1');
    const fortGate = G.features.find(f => f.def.tag === 'fort:gate');
    return { siege, fort: { section: sec.maxHp, gate: fortGate.maxHp } };
  });
  // At the measured two-battery bolt rate (~17 hp/s) these land the
  // fall near 3 minutes; the old 900/520 fell in 60s/45s.
  assert.ok(r.siege.curtain >= 2400, `curtain hp ${r.siege.curtain}`);
  assert.ok(r.siege.gate >= 2000, `gate hp ${r.siege.gate}`);
  assert.equal(r.fort.section, 1400, 'fort section tuning untouched');
  assert.equal(r.fort.gate, 1800, 'fort gate tuning untouched');
  assert.deepEqual(app.errors, []);
});

test('infantry force a gate at staging speed despite batter health', async () => {
  // Review #117: gate health rose for gun battering (fort 520 -> 1800,
  // siege 520 -> 2400) but hacking stayed 5 hp/s per regiment, so men
  // could no longer force a gate. Staging: 520 hp at 5/s/regiment, so
  // 3 regiments force in ~35s of hacking. That speed must hold here;
  // making forcing harder is a separate Ian decision.
  const fort = await app.eval(async () => {
    await window.__game.startScenario('fort', 'a', 101);
    const G = window.T.G;
    const gate = G.features.find(f => f.def.tag === 'fort:gate');
    G.units.forEach(u => { u.fireAtWill = false; u.morale = 95; });
    const foot = G.units.filter(u => u.side === 'a' && !u.def.mounted
      && !u.def.artillery && !u.def.general).slice(0, 3);
    const spots = [[-8, -61], [0, -62], [8, -61]]; // within 15m of gate
    const pin = () => foot.forEach((u, i) => {
      u.x = spots[i][0]; u.z = spots[i][1]; u.morale = 95;
      u.state = 'idle'; u.order = 'idle'; u.hasDest = false;
    });
    pin();
    let forcedAt = null;
    for (let t = 0; t < 60 && forcedAt === null; t++) {
      window.__game.simulate(1); pin();
      if (gate.destroyed) forcedAt = G.battleTime;
    }
    return { maxHp: gate.maxHp, hp: gate.hp, forcedAt,
      attackers: foot.map(u => u.name) };
  });
  assert.ok(fort.forcedAt !== null,
    `3 regiments ${JSON.stringify(fort.attackers)} never forced the fort gate in 60s (hp ${fort.hp}/${fort.maxHp}); staging took ~35s`);
  assert.ok(fort.forcedAt >= 20 && fort.forcedAt <= 50,
    `fort gate forced at ${fort.forcedAt}s, expected staging ~35s (20-50)`);
  // Siege gate carries the higher batter health (2400): same hacking
  // time, measured as hp lost over 10s so the suite stays fast.
  const siege = await app.eval(async () => {
    await window.__game.startScenario('siege', 'a', 101);
    const G = window.T.G;
    const gate = G.features.find(f => f.def.kind === 'gate');
    G.units.forEach(u => { u.fireAtWill = false; u.morale = 95; });
    const foot = G.units.filter(u => u.side === 'a' && !u.def.mounted
      && !u.def.artillery && !u.def.general).slice(0, 3);
    const spots = [[-8, gate.def.z + 12], [0, gate.def.z + 13],
      [8, gate.def.z + 12]];
    const pin = () => foot.forEach((u, i) => {
      u.x = spots[i][0]; u.z = spots[i][1]; u.morale = 95;
      u.state = 'idle'; u.order = 'idle'; u.hasDest = false;
    });
    pin();
    const hp0 = gate.hp;
    for (let t = 0; t < 10; t++) { window.__game.simulate(1); pin(); }
    return { maxHp: gate.maxHp, lost: hp0 - gate.hp };
  });
  const siegeSeconds = siege.maxHp / (siege.lost / 10);
  assert.ok(siegeSeconds >= 25 && siegeSeconds <= 45,
    `siege gate hacking implies ${siegeSeconds.toFixed(1)}s to force with 3 regiments (lost ${siege.lost.toFixed(0)}hp/10s of ${siege.maxHp}), expected staging ~35s`);
  assert.deepEqual(app.errors, []);
});

test('body at the top of a fallen section ramp drops too', async () => {
  const r = await app.eval(async () => {
    await window.__game.startScenario('fort', 'a', 101);
    const G = window.T.G;
    const sec = G.features.find(f => f.def.tag === 'fort:section:S:1');
    const ramp = G.wallStairs.find(s => s.segmentId === 'fort-S-1-r');
    // Reviewer spot: just inside the section's inner face (z 44), on
    // the ramp near its top, outside the section rectangle.
    const outsider = G.units.find(u => !u.onWall && u.men.some(m => m.alive));
    const body = outsider.men.find(m => m.alive);
    body.alive = false;
    body.x = -20.7; body.z = 43.6; body.y = 5.4;
    const before = { ramp: !!ramp, x: body.x, z: body.z, y: body.y,
      inSection: Math.abs(body.x - sec.def.x) <= sec.def.w / 2
        && Math.abs(body.z - sec.def.z) <= sec.def.d / 2 };
    sec.destroyed = true; sec.hp = 0;
    window.T.combat.collapseWallFeature(sec);
    window.__game.simulate(5);
    return { before, y: body.y };
  });
  assert.ok(r.before.ramp && !r.before.inSection,
    `setup: body on ramp outside section ${JSON.stringify(r.before)}`);
  assert.ok(r.y < 2, `ramp-top body dropped to ground, y ${r.y}`);
  assert.deepEqual(app.errors, []);
});

test('canister choice reads target range, not scattered aim range', async () => {
  const r2 = await app.eval(async () => {
    await window.__game.startScenario('fort', 'a', 101);
    const G = window.T.G;
    const guns = G.units.find(u => u.side === 'a' && u.def.artillery);
    const target = G.units.find(u => u.side === 'b' && !u.def.artillery);
    guns.artilleryMode = 'canister';
    const gun = guns.guns[0];
    // 12-pounders: canisterRange 110, limit 137.5m. Target 100m north
    // of the gun (inside), aim scattered to 160m (outside). Pellets
    // (26) prove canister; a single ball proves round shot.
    target.x = gun.x; target.z = gun.z - 100;
    target.men.forEach(m => { m.x = target.x; m.z = target.z; });
    const before = G.physBodies.length;
    window.T.combat.fireGunAt(guns, gun, gun.x, gun.z - 160,
      target.men[0].y + 1, target);
    const spawned = G.physBodies.slice(before);
    return { kinds: spawned.map(b => b.kind),
      range: Math.hypot(target.x - gun.x, target.z - gun.z) };
  });
  assert.ok(r2.kinds.length > 1 && r2.kinds.every(k => k === 'pellet'),
    `target at ${r2.range}m with aim beyond canister limit fires canister pellets, got ${JSON.stringify(r2.kinds)}`);
  assert.deepEqual(app.errors, []);
});
