// Issue #22: formation drag ignores the camera, arrow points backwards.
// Ian's decision (Dec 30 2026): a drag starts with the regiment facing
// away from the camera, whichever end the drag starts from; swinging
// the line round turns the facing smoothly and never flips sides, so
// it can end up facing back at the camera; the arrow tip points the
// facing way and shows only while dragging; plain clicks unchanged.
// Real mouse/touch input on the running app (tests/app-harness.mjs).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, DESKTOP, openApp, PORTRAIT } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(DESKTOP); });
after(closeApp);

const deg = r => ((r * 180 / Math.PI) % 360 + 360) % 360;
const angDiffDeg = (a, b) => {
  const d = Math.abs(deg(a) - deg(b)) % 360;
  return d > 180 ? 360 - d : d;
};

/** Custom battle, one player regiment selected facing north, camera
 *  centred on it looking `yaw` (0 = north, PI/2 = east, PI = south). */
async function setup(yaw, count = 1) {
  await app.battle('custom', 'a', 5);
  return app.eval((y, n) => {
    const { G, hud } = window.T;
    const mine = G.units.filter(u => u.side === G.playerSide && !u.def.artillery);
    const list = mine.slice(0, n);
    for (const u of list) { u.facing = 0; u.destFacing = null; }
    hud.selectUnits(list);
    G.cam.x = list[0].x; G.cam.z = list[0].z;
    G.cam.yaw = y; G.cam.dist = 120; G.cam.pitch = 0.9;
    window.T.frame();
    return list.map(u => u.id);
  }, yaw, count);
}

const preview = (a = app) => a.eval(() => {
  const { G, THREE, scene } = window.T;
  const group = scene.scene.getObjectByName('formationPreview');
  let tipDot = null, depthTest = null;
  if (group?.visible && G.previewState) {
    group.updateMatrixWorld(true);
    group.traverse(o => {
      if (o.isMesh && o.geometry?.type === 'ConeGeometry') {
        const q = o.getWorldQuaternion(new THREE.Quaternion());
        const tip = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
        const f = G.previewState.facing;
        tipDot = tip.x * Math.sin(f) + tip.z * -Math.cos(f);
        depthTest = o.material.depthTest;
      }
    });
  }
  return { state: G.previewState, groupVisible: !!group?.visible, tipDot, depthTest };
});

const destFacings = ids => app.eval(
  list => list.map(id => window.T.G.units.find(u => u.id === id).destFacing), ids);

/** Right-press at `from`, move through `points`, leave the button down. */
async function rightDragHold(from, points, a = app) {
  await a.mouse('mouseMoved', ...from);
  await a.mouse('mousePressed', ...from, { button: 'right', buttons: 2 });
  for (const p of points)
    await a.mouse('mouseMoved', ...p, { button: 'right', buttons: 2 });
}
const rightRelease = (at, a = app) =>
  a.mouse('mouseReleased', ...at, { button: 'right', buttons: 0 });

test('drag faces away from camera at N/E/S/W, either drag direction', async () => {
  for (const [name, yaw] of [['north', 0], ['east', Math.PI / 2],
                             ['south', Math.PI], ['west', -Math.PI / 2]]) {
    for (const [dir, from, to] of [['L-to-R', [520, 450], [920, 450]],
                                   ['R-to-L', [920, 450], [520, 450]]]) {
      const ids = await setup(yaw);
      await rightDragHold(from, [to]);
      const p = await preview();
      assert.ok(p.state, `${name} ${dir}: preview while dragging`);
      assert.ok(angDiffDeg(p.state.facing, yaw) < 25,
        `${name} ${dir}: preview faces ${deg(p.state.facing).toFixed(0)}deg, ` +
        `want away from camera (${deg(yaw).toFixed(0)}deg)`);
      assert.ok(p.state.width > 10, `${name} ${dir}: drag sets width`);
      await rightRelease(to);
      const [dest] = await destFacings(ids);
      assert.ok(dest !== null && angDiffDeg(dest, yaw) < 25,
        `${name} ${dir}: order faces ${dest === null ? 'null' : deg(dest).toFixed(0)}deg`);
      const after = await preview();
      assert.equal(after.state, null, `${name} ${dir}: preview gone on release`);
      assert.equal(after.groupVisible, false, `${name} ${dir}: arrow gone on release`);
    }
  }
  assert.deepEqual(app.errors, []);
});

test('swinging the line turns facing smoothly, can face the camera', async () => {
  await setup(0); // camera looking north
  const start = [720, 450];
  const arc = [];
  for (let i = 0; i <= 12; i++) { // endpoint east -> north -> west on screen
    const a = Math.PI * i / 12;
    arc.push([start[0] + 200 * Math.cos(a), start[1] - 200 * Math.sin(a)]);
  }
  await rightDragHold(start, [arc[0]]);
  const facings = [(await preview()).state.facing];
  for (const p of arc.slice(1)) {
    await app.mouse('mouseMoved', ...p, { button: 'right', buttons: 2 });
    facings.push((await preview()).state.facing);
  }
  for (let i = 1; i < facings.length; i++)
    assert.ok(angDiffDeg(facings[i], facings[i - 1]) < 60,
      `step ${i}: facing jumped ${deg(facings[i - 1]).toFixed(0)} -> ` +
      `${deg(facings[i]).toFixed(0)}deg (side flip)`);
  assert.ok(angDiffDeg(facings.at(-1), Math.PI) < 25,
    `swung round: faces ${deg(facings.at(-1)).toFixed(0)}deg, want south (at camera)`);
  await rightRelease(arc.at(-1));
});

test('arrow tip points the facing way and is not occluded', async () => {
  await setup(Math.PI); // camera looking south: old code faced north here
  await rightDragHold([520, 450], [[920, 450]]);
  const p = await preview();
  assert.ok(p.groupVisible, 'arrow shown while dragging');
  assert.ok(p.tipDot > 0.9, `arrow tip dot facing = ${p.tipDot?.toFixed(2)}, want > 0.9`);
  assert.equal(p.depthTest, false, 'arrow drawn over troops/hedges/ground');
  await app.key('Escape');
  const cancelled = await preview();
  assert.equal(cancelled.state, null, 'preview gone on cancel');
  assert.equal(cancelled.groupVisible, false, 'arrow gone on cancel');
  await rightRelease([920, 450]);
});

test('plain right click unchanged: no facing pinned, no arrow', async () => {
  const ids = await setup(Math.PI);
  await app.clickAt(720, 380, { button: 'right' });
  const [dest] = await destFacings(ids);
  assert.equal(dest, null, 'plain click leaves facing to the walk, as before');
  const p = await preview();
  assert.equal(p.state, null, 'no preview after plain click');
  assert.equal(p.groupVisible, false, 'no arrow after plain click');
});

test('several regiments drag to the same camera-relative facing', async () => {
  const ids = await setup(Math.PI, 3);
  await rightDragHold([520, 450], [[920, 450]]);
  await rightRelease([920, 450]);
  for (const dest of await destFacings(ids))
    assert.ok(dest !== null && angDiffDeg(dest, Math.PI) < 25,
      `group order faces ${dest === null ? 'null' : deg(dest).toFixed(0)}deg, want south`);
});

test('deployment drag faces away from camera', async () => {
  const dep = await openApp(DESKTOP); // fresh page: menu, not a battle
  try {
  await dep.click('#testBtn');
  await dep.waitFor(() => window.T.G.phase === 'deployment');
  const ids = await dep.eval(() => {
    const { G, hud } = window.T;
    G.simming = true;
    const u = G.units.find(x => x.side === G.playerSide && !x.onWall && !x.def.artillery);
    u.facing = 0;
    hud.selectUnits([u]);
    G.cam.x = u.x; G.cam.z = u.z; G.cam.yaw = Math.PI;
    G.cam.dist = 120; G.cam.pitch = 0.9;
    window.T.frame();
    return [u.id, u.x, u.z];
  });
  await rightDragHold([620, 450], [[820, 450]], dep);
  const p = await preview(dep);
  assert.ok(p.state && angDiffDeg(p.state.facing, Math.PI) < 25,
    `deployment preview faces ${p.state ? deg(p.state.facing).toFixed(0) : 'none'}deg, want south`);
  await rightRelease([820, 450], dep);
  const placed = await dep.eval(id => {
    const u = window.T.G.units.find(x => x.id === id);
    return u.facing;
  }, ids[0]);
  assert.ok(angDiffDeg(placed, Math.PI) < 25,
    `deployed facing ${deg(placed).toFixed(0)}deg, want south`);
  assert.deepEqual(dep.errors, []);
  } finally { await dep.close(); }
});

test('mouse first move opposite the drag does not lock facing', async () => {
  // Review on PR #42: the side must not lock while the drag is still
  // short (<=26px, the release threshold), or a small first move the
  // wrong way makes the regiment face the camera.
  await setup(Math.PI); // camera looking south
  await rightDragHold([720, 450], [[705, 450], [920, 450]]);
  const p = await preview();
  assert.ok(p.state && angDiffDeg(p.state.facing, Math.PI) < 25,
    `preview faces ${p.state ? deg(p.state.facing).toFixed(0) : 'none'}deg, want south`);
  await rightRelease([920, 450]);
});

test('phone long-press drag faces away from camera', async () => {
  const phone = await openApp(PORTRAIT);
  try {
    const touch = (type, x, y) => phone.send('Input.dispatchTouchEvent',
      { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    // Drift during/just after the long press, then the real drag.
    // The drift must not lock the facing side (PR #42 review table).
    const cases = [
      ['south, drift with drag', Math.PI, [60, 300], [65, 300], [300, 300]],
      ['south, drift 1px opposite', Math.PI, [60, 300], [59, 300], [300, 300]],
      ['south, drift 5px opposite', Math.PI, [60, 300], [55, 300], [300, 300]],
      ['south, drift up', Math.PI, [60, 300], [60, 296], [300, 300]],
      ['north, drift 1px opposite', 0, [60, 300], [59, 300], [300, 300]],
      ['north, drift up', 0, [60, 300], [60, 296], [300, 300]],
      ['north, drift right then drag left', 0, [100, 300], [105, 300], [10, 300]],
      ['south, drift right then drag left', Math.PI, [100, 300], [105, 300], [10, 300]],
    ];
    for (const [name, yaw, from, drift, to] of cases) {
      await phone.battle('custom', 'a', 5);
      const id = await phone.eval(y => {
        const { G, hud } = window.T;
        const u = G.units.find(x => x.side === G.playerSide && !x.def.artillery);
        u.facing = 0; u.destFacing = null;
        hud.selectUnits([u]);
        G.cam.x = u.x; G.cam.z = u.z; G.cam.yaw = y;
        G.cam.dist = 120; G.cam.pitch = 0.9;
        window.T.frame();
        return u.id;
      }, yaw);
      await touch('touchStart', ...from); // clear of troops/HUD
      await new Promise(r => setTimeout(r, 600)); // long-press, finger still
      await touch('touchMove', ...drift);
      await touch('touchMove', ...to);
      // Sync on the final move being handled before reading facing:
      // the drift preview clamps to 10m wide, the real drag is wide.
      // Reading immediately raced under load and saw the drift
      // preview (82deg for drift-up) in CI on head 14207cf.
      let facing = null;
      for (let i = 0; i < 50; i++) {
        const p = await phone.eval(() => window.T.G.previewState);
        if (p && p.width > 15) { facing = p.facing; break; }
        await new Promise(r => setTimeout(r, 100));
      }
      assert.ok(facing !== null && angDiffDeg(facing, yaw) < 25,
        `${name}: long-press preview faces ${facing === null ? 'none' : deg(facing).toFixed(0)}deg, ` +
        `want ${deg(yaw).toFixed(0)}deg (away from camera)`);
      await touch('touchEnd', ...to);
      const dest = await phone.eval(
        i => window.T.G.units.find(u => u.id === i).destFacing, id);
      assert.ok(dest !== null && angDiffDeg(dest, yaw) < 25,
        `${name}: long-press order faces ${dest === null ? 'null' : deg(dest).toFixed(0)}deg, ` +
        `want ${deg(yaw).toFixed(0)}deg`);
    }
    assert.deepEqual(phone.errors, []);
  } finally { await phone.close(); }
});
