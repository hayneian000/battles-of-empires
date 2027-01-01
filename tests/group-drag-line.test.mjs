// Issue #71 (Ian, Dec 31 2026): dragging several units should line
// them up side by side with a small, fixed gap. Before: issueOrderAt
// kept each unit's old offset from the group centre and gave every
// unit the full drag width, so staggered units stayed staggered and
// the edge-to-edge gap measured 38 / 15 / 4 m for short / medium /
// long drags (two 64-man line regiments, centres 52 m apart), with
// frontage stretched from 25.5 m natural to 48.4 m on a long drag.
// Done when: front ranks on one line (within 1 m), gap always 4 m
// edge to edge whatever the drag length, men keep normal spacing,
// left-to-right order kept, drag length shared (too short grows
// evenly at both ends, too long centres at natural widths), preview
// matches, mixed infantry/cavalry/guns + deployment + phone drag,
// plain click and single unit unchanged, line clamped inside map.
// Real app in headless Chrome (tests/app-harness.mjs); orders are
// issued through the same input.issueOrderAt the pointer handlers
// call, plus one real phone long-press drag.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, DESKTOP, openApp, PORTRAIT } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(DESKTOP); });
after(closeApp);

/** Place named player units at given spots, select them (in the
 *  order given), issue a formation drag to (cx, cz) facing `facing`
 *  with drag length `width`, and report each unit's destination
 *  anchor, ordered width, actual frontage and front-rank spacing.
 *  facing null = plain click. */
async function dragOrder(spots, cx, cz, facing, width) {
  await app.battle('custom', 'a', 5);
  return app.eval((sp, x, z, f, w) => {
    const { G, hud, input, units } = window.T;
    const used = new Set();
    const list = sp.map(s => {
      const u = G.units.find(v => v.side === G.playerSide
        && v.name === s.name && !used.has(v.id));
      used.add(u.id);
      u.x = s.x; u.z = s.z; u.facing = 0; u.width = 0; u.slotsKey = '';
      if (s.formation) { u.formation = s.formation; u.slotsKey = ''; }
      return u;
    });
    hud.selectUnits(list);
    const natural = list.map(u => units.unitWidth(u));
    input.issueOrderAt(x, z, f, w);
    return list.map((u, i) => {
      const slots = units.formationSlots(u);
      const front = slots.filter(s => s.z < 0.6).map(s => s.x)
        .sort((a, b) => a - b);
      const gaps = front.slice(1).map((v, k) => v - front[k])
        .filter(g => g > 0.2).sort((a, b) => a - b);
      return {
        name: u.name, formation: u.formation, natural: natural[i],
        destX: u.waypoint?.x ?? u.destX, destZ: u.waypoint?.z ?? u.destZ,
        width: u.width, frontage: units.unitWidth(u),
        destFacing: u.destFacing,
        manSpacing: gaps.length ? gaps[Math.floor(gaps.length / 2)] : null,
      };
    });
  }, spots, cx, cz, facing, width);
}

const twoLine = [
  { name: 'Line Infantry', x: -26, z: 60 },
  { name: 'Line Infantry', x: 26, z: 78 },
];

test('two regiments: 4m gap and one front line at every drag length', async () => {
  for (const dragW of [15, 38, 64, 120]) {
    const [a, b] = await dragOrder(twoLine, 0, 0, 0, dragW);
    const gap = Math.abs(b.destX - a.destX) - (a.frontage + b.frontage) / 2;
    assert.ok(Math.abs(gap - 4) <= 1,
      `drag ${dragW}m: gap ${gap.toFixed(1)}m, want 4m`);
    assert.ok(Math.abs(b.destZ - a.destZ) <= 1,
      `drag ${dragW}m: front ranks ${Math.abs(b.destZ - a.destZ).toFixed(1)}m apart in depth, want one line`);
    assert.ok(a.destX < b.destX, `drag ${dragW}m: left-to-right order kept`);
    for (const u of [a, b]) {
      assert.ok(u.frontage <= u.natural + 0.6,
        `drag ${dragW}m: frontage ${u.frontage.toFixed(1)}m stretched past natural ${u.natural.toFixed(1)}m`);
      assert.ok(Math.abs(u.manSpacing - 0.82) < 0.15,
        `drag ${dragW}m: men ${u.manSpacing?.toFixed(2)}m apart, want normal 0.82m`);
      assert.equal(u.destFacing, 0, `drag ${dragW}m: facing north as dragged`);
    }
    // Line centred on the drag centre whether it grew or shrank.
    const mid = (a.destX - a.frontage / 2 + b.destX + b.frontage / 2) / 2;
    assert.ok(Math.abs(mid) <= 1,
      `drag ${dragW}m: line centre ${mid.toFixed(1)}, want centred on drag (0)`);
  }
  assert.deepEqual(app.errors, []);
});

test('drag length is shared: medium drag widens both, short drag grows evenly', async () => {
  const [a, b] = await dragOrder(twoLine, 0, 0, 0, 44);
  const total = (b.destX + b.frontage / 2) - (a.destX - a.frontage / 2);
  assert.ok(Math.abs(total - 44) <= 2,
    `44m drag shared: line is ${total.toFixed(1)}m, want about 44m`);
  assert.ok(Math.abs(a.frontage - b.frontage) <= 1,
    `equal regiments share equally: ${a.frontage.toFixed(1)} vs ${b.frontage.toFixed(1)}m`);
  const [c, d] = await dragOrder(twoLine, 0, 0, 0, 15);
  const shortTotal = (d.destX + d.frontage / 2) - (c.destX - c.frontage / 2);
  assert.ok(shortTotal > 15,
    `15m drag too short: line grows to ${shortTotal.toFixed(1)}m at narrowest widths`);
  assert.ok(c.frontage >= 10 && d.frontage >= 10,
    `narrowest sensible width, not a column: ${c.frontage.toFixed(1)}m`);
});

test('mixed cavalry, guns, infantry facing east keep order, gap, line', async () => {
  // Facing east, left-to-right runs toward +z. Selection order is
  // scrambled on purpose; destinations must follow the ground order.
  const spots = [
    { name: 'Line Infantry', x: 30, z: 60 },
    { name: 'Heavy Cavalry', x: -20, z: -60 },
    { name: 'Foot Artillery', x: 10, z: 0 },
  ];
  const [inf, cav, guns] = await dragOrder(spots, 0, 0, Math.PI / 2, 90);
  assert.ok(cav.destZ < guns.destZ && guns.destZ < inf.destZ,
    `order kept facing east: cav z=${cav.destZ.toFixed(1)} guns z=${guns.destZ.toFixed(1)} inf z=${inf.destZ.toFixed(1)}`);
  for (const [l, r] of [[cav, guns], [guns, inf]]) {
    const gap = Math.abs(r.destZ - l.destZ) - (l.frontage + r.frontage) / 2;
    assert.ok(Math.abs(gap - 4) <= 1,
      `${l.name} to ${r.name}: gap ${gap.toFixed(1)}m, want 4m`);
  }
  const xs = [inf.destX, cav.destX, guns.destX];
  assert.ok(Math.max(...xs) - Math.min(...xs) <= 1,
    `fronts on one line facing east: anchor x ${xs.map(v => v.toFixed(1)).join(', ')}`);
  for (const u of [inf, cav, guns])
    assert.ok(u.frontage <= u.natural + 0.6,
      `${u.name} frontage ${u.frontage.toFixed(1)}m past natural ${u.natural.toFixed(1)}m`);
});

test('plain click with several units keeps their layout', async () => {
  const [a, b] = await dragOrder(twoLine, 0, 0, null, 0);
  assert.ok(Math.abs((b.destX - a.destX) - 52) <= 1
    && Math.abs((b.destZ - a.destZ) - 18) <= 1,
    `plain click keeps offsets: dests (${a.destX.toFixed(1)},${a.destZ.toFixed(1)}) (${b.destX.toFixed(1)},${b.destZ.toFixed(1)})`);
  assert.equal(a.destFacing, null, 'plain click pins no facing');
});

test('one unit behaves as now: full drag width, centred on drag', async () => {
  const [a] = await dragOrder([{ name: 'Line Infantry', x: -26, z: 60 }], 10, -20, 0, 48);
  assert.ok(Math.abs(a.destX - 10) <= 1 && Math.abs(a.destZ + 20) <= 1,
    `single dest (${a.destX.toFixed(1)},${a.destZ.toFixed(1)}), want drag centre (10,-20)`);
  assert.equal(a.width, 48, 'single unit takes the full drag width as before');
});

test('line that would leave the map is moved back inside', async () => {
  const [a, b] = await dragOrder(twoLine, 218, 0, 0, 64);
  for (const u of [a, b]) {
    assert.ok(u.destX + u.frontage / 2 <= 225.5,
      `right edge ${(u.destX + u.frontage / 2).toFixed(1)} inside map (225)`);
    assert.ok(u.destX - u.frontage / 2 >= -225.5, 'left edge inside map');
  }
  const gap = Math.abs(b.destX - a.destX) - (a.frontage + b.frontage) / 2;
  assert.ok(Math.abs(gap - 4) <= 1, `gap still 4m after clamp: ${gap.toFixed(1)}m`);
});

test('group drag length is not capped at the single-unit 64m', async () => {
  await app.battle('custom', 'a', 5);
  const widths = await app.eval(() => {
    const { G, hud, input } = window.T;
    const list = G.units.filter(u => u.side === G.playerSide
      && u.name === 'Line Infantry').slice(0, 3);
    hud.selectUnits(list);
    input.beginFormationDrag();
    const group = input.dragFormation({ x: -60, z: 0 }, { x: 60, z: 0 }).width;
    hud.selectUnits([list[0]]);
    input.beginFormationDrag();
    const single = input.dragFormation({ x: -60, z: 0 }, { x: 60, z: 0 }).width;
    return { group, single };
  });
  assert.ok(widths.group > 64,
    `three regiments can drag a ${widths.group}m line, not capped at 64m`);
  assert.equal(widths.single, 64, 'single-unit drag cap unchanged');
});

test('preview footprints show the planned line, gap included', async () => {
  await app.battle('custom', 'a', 5);
  const fp = await app.eval(() => {
    const { G, hud, input, scene } = window.T;
    const list = G.units.filter(u => u.side === G.playerSide
      && u.name === 'Line Infantry').slice(0, 2);
    list[0].x = -26; list[0].z = 60; list[1].x = 26; list[1].z = 78;
    for (const u of list) { u.facing = 0; u.width = 0; u.slotsKey = ''; }
    hud.selectUnits(list);
    input.updateFormationPreview(0, 0, 0, 38);
    const group = scene.scene.getObjectByName('formationPreview');
    const prints = [];
    group.traverse(o => {
      if (o.isMesh && o.name === 'footprint' && o.visible)
        prints.push({ x: o.position.x, z: o.position.z, w: o.scale.x });
    });
    return prints.sort((p, q) => p.x - q.x);
  });
  assert.equal(fp.length, 2, 'one footprint per unit');
  // Footprints are padded 1m each side, so a 4m man-to-man gap
  // reads as about 2m between footprint edges.
  const gap = (fp[1].x - fp[0].x) - (fp[0].w + fp[1].w) / 2;
  assert.ok(Math.abs(gap - 2) <= 1,
    `preview footprint gap ${gap.toFixed(1)}m, want about 2m (4m between men)`);
  assert.ok(Math.abs(fp[1].z - fp[0].z) <= 1,
    `preview footprints level: z ${fp[0].z.toFixed(1)} vs ${fp[1].z.toFixed(1)}`);
});

test('deployment group drag lines up with the same gap', async () => {
  const dep = await openApp(DESKTOP);
  try {
    await dep.click('#testBtn');
    await dep.waitFor(() => window.T.G.phase === 'deployment');
    const placed = await dep.eval(() => {
      const { G, hud, input, units } = window.T;
      G.simming = true;
      const list = G.units.filter(u => u.side === G.playerSide
        && u.name === 'Line Infantry' && !u.onWall).slice(0, 2);
      const cx = (list[0].x + list[1].x) / 2, cz = (list[0].z + list[1].z) / 2;
      // Stagger them first, then drag-place facing north.
      list[0].z = cz - 9; list[1].z = cz + 9;
      hud.selectUnits(list);
      const ok = input.deployPlaceGroup(cx, cz, 0, 44);
      return {
        ok,
        units: list.map(u => ({
          x: u.x, z: u.z, facing: u.facing,
          frontage: units.unitWidth(u),
        })),
      };
    });
    assert.ok(placed.ok, 'deployment group placement accepted');
    const [a, b] = placed.units;
    const gap = Math.abs(b.x - a.x) - (a.frontage + b.frontage) / 2;
    assert.ok(Math.abs(gap - 4) <= 1,
      `deployment gap ${gap.toFixed(1)}m, want 4m`);
    assert.ok(Math.abs(b.z - a.z) <= 1,
      `deployment front ranks level: z ${a.z.toFixed(1)} vs ${b.z.toFixed(1)}`);
    assert.deepEqual(dep.errors, []);
  } finally { await dep.close(); }
});

test('phone long-press group drag lines up with the same gap', async () => {
  const phone = await openApp(PORTRAIT);
  try {
    await phone.battle('custom', 'a', 5);
    const ids = await phone.eval(() => {
      const { G, hud } = window.T;
      const list = G.units.filter(u => u.side === G.playerSide
        && u.name === 'Line Infantry').slice(0, 2);
      list[0].x = -26; list[0].z = 60; list[1].x = 26; list[1].z = 78;
      for (const u of list) { u.facing = 0; u.width = 0; u.slotsKey = ''; }
      hud.selectUnits(list);
      G.cam.x = 0; G.cam.z = 40; G.cam.yaw = 0;
      G.cam.dist = 160; G.cam.pitch = 0.9;
      window.T.frame();
      return list.map(u => u.id);
    });
    const touch = (type, x, y) => phone.send('Input.dispatchTouchEvent',
      { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await touch('touchStart', 60, 300);
    await new Promise(r => setTimeout(r, 600)); // long-press
    await touch('touchMove', 65, 300); // drift: long-press registers
    await touch('touchMove', 340, 300);
    let previewWidth = null;
    for (let i = 0; i < 50; i++) {
      const p = await phone.eval(() => window.T.G.previewState);
      if (p && p.width > 15) { previewWidth = p.width; break; }
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(previewWidth !== null, 'long-press preview while dragging');
    await touch('touchEnd', 340, 300);
    const dests = await phone.eval(list => list.map(id => {
      const u = window.T.G.units.find(v => v.id === id);
      return {
        destX: u.waypoint?.x ?? u.destX, destZ: u.waypoint?.z ?? u.destZ,
        frontage: window.T.units.unitWidth(u), destFacing: u.destFacing,
      };
    }), ids);
    const [a, b] = dests;
    assert.ok(a.destFacing !== null, 'phone drag pinned a facing');
    // Gap along the facing's right axis, depth along the facing.
    const f = a.destFacing, rx = Math.cos(f), rz = Math.sin(f);
    const along = Math.abs((b.destX - a.destX) * rx + (b.destZ - a.destZ) * rz);
    const depth = Math.abs((b.destX - a.destX) * Math.sin(f)
      - (b.destZ - a.destZ) * Math.cos(f));
    const gap = along - (a.frontage + b.frontage) / 2;
    assert.ok(Math.abs(gap - 4) <= 1,
      `phone drag gap ${gap.toFixed(1)}m, want 4m`);
    assert.ok(depth <= 1, `phone drag front ranks level: ${depth.toFixed(1)}m apart`);
    assert.deepEqual(phone.errors, []);
  } finally { await phone.close(); }
});

/** March-and-measure (review of PR #94): the plan was right but the
 *  men stopped short of it - a regiment counted as arrived within
 *  2.2 m of its place, so gaps measured 5.3-8.0 m and fronts up to
 *  4.7 m apart once they had marched there. Place the units dressed
 *  at `spots`, drag to (cx, cz) facing north with length `width`,
 *  run the real sim until every unit is idle, wait a further 10 s
 *  for the men to dress, then measure the men themselves (extents
 *  of the living), not the ordered destinations. */
async function dragMarch(spots, cx, cz, width) {
  await app.battle('custom', 'a', 5);
  return app.eval((sp, x, z, w) => {
    const { G, hud, input, deployment, sim } = window.T;
    const used = new Set();
    const list = sp.map(s => {
      const u = G.units.find(v => v.side === G.playerSide
        && v.name === s.name && !used.has(v.id));
      used.add(u.id);
      u.width = 0; u.formation = 'line'; u.fireAtWill = false;
      deployment.placeUnit(u, s.x, s.z, 0, 0, 'line');
      return u;
    });
    // Park everyone else at the far edges so the march is unopposed
    // and no bystander regiment is standing in the drag line.
    let park = 0;
    for (const u of G.units) {
      if (used.has(u.id) || u.onWall) continue;
      deployment.placeUnit(u, -200 + (park % 8) * 55,
        u.side === G.playerSide ? 155 : -155, u.facing, u.width,
        u.formation);
      park++;
    }
    hud.selectUnits(list);
    input.issueOrderAt(x, z, 0, w);
    const planned = list.map(u => ({
      x: u.waypoint?.x ?? u.destX, z: u.waypoint?.z ?? u.destZ,
    }));
    let idleAt = null;
    for (let tick = 0; tick < 3000; tick++) { // 150 s cap at 1/20
      sim.stepFixed(1, null, { snapshot: false });
      if (idleAt === null
          && list.every(u => !u.hasDest && u.order === 'idle'))
        idleAt = tick;
      if (idleAt !== null && tick >= idleAt + 200) break; // +10 s dress
    }
    return list.map((u, i) => {
      const men = u.men.filter(m => m.alive);
      return {
        name: u.name, order: u.order, hasDest: u.hasDest,
        planned: planned[i],
        centreErr: Math.hypot(u.x - planned[i].x, u.z - planned[i].z),
        minX: Math.min(...men.map(m => m.x)),
        maxX: Math.max(...men.map(m => m.x)),
        frontZ: Math.min(...men.map(m => m.z)),
        facing: u.facing,
      };
    }).sort((a, b) => a.minX - b.minX);
  }, spots, cx, cz, width);
}

function assertMarchedLine(units, label) {
  for (const u of units) {
    assert.equal(u.order, 'idle', `${label}: ${u.name} still ${u.order}`);
    assert.ok(u.centreErr <= 1,
      `${label}: centre settled ${u.centreErr.toFixed(1)}m from its planned place, want within 1m`);
  }
  for (let i = 1; i < units.length; i++) {
    const gap = units[i].minX - units[i - 1].maxX;
    assert.ok(Math.abs(gap - 4) <= 1,
      `${label}: gap between regiments ${i} and ${i + 1} is ${gap.toFixed(1)}m where the men stand, want 4m`);
  }
  const fronts = units.map(u => u.frontZ);
  const spread = Math.max(...fronts) - Math.min(...fronts);
  assert.ok(spread <= 1,
    `${label}: front ranks ${spread.toFixed(1)}m apart where the men stand, want one line`);
}

test('marched there: two regiments closing in from the sides stand 4m apart, fronts level', async () => {
  const units = await dragMarch([
    { name: 'Line Infantry', x: -55, z: 88 },
    { name: 'Line Infantry', x: 55, z: 72 },
  ], 0, 80, 60);
  assertMarchedLine(units, 'closing in');
  assert.deepEqual(app.errors, []);
});

test('marched there: three regiments spreading from a stack stand 4m apart, fronts level', async () => {
  const units = await dragMarch([
    { name: 'Line Infantry', x: 0, z: 85 },
    { name: 'Line Infantry', x: 0, z: 85 },
    { name: 'Line Infantry', x: 0, z: 85 },
  ], 0, 55, 90);
  assertMarchedLine(units, 'stack spread');
  assert.deepEqual(app.errors, []);
});
