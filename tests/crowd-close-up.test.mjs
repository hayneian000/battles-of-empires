// Close up, a unit is drawn as one crowd of separate men; far off, by the
// shared poses. Never both, never neither, and the battle never notices.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(closeApp);

test('close up each living man is drawn once, near his real spot; far off the crowd is off', async () => {
  await app.battle('custom');
  const r = await app.eval(() => {
    const { G, scene } = window.T, u = G.units.find(x => x.side === 'a' && !x.def.mounted && !x.def.artillery && !x.def.general);
    window.__game.simulate(1); G.simming = true;
    const look = dist => {
      G.cam.x = u.x; G.cam.z = u.z; G.cam.dist = dist; window.T.frame();
      const um = G.unitMeshes.get(u.id), crowd = um.aliveIms[0].parent.children.find(o => o.name === 'crowd' && o.count === u.men.length
        && Math.abs(o.boundingSphere.center.x - u.x) < .1 && Math.abs(o.boundingSphere.center.z - u.z) < .1);
      const men = crowd ? window.T.drawn(crowd) : [];
      return { crowd: !!crowd && crowd.visible, shared: um.aliveIms.some(im => im.layers.test(scene.camera.layers)), n: men.length,
        worst: Math.max(0, ...men.map(p => Math.min(...u.men.map(m => Math.hypot(m.x - p.x, m.z - p.z))))) };
    };
    return { men: u.men.length, near: look(40), far: look(420), again: look(40) };
  });
  for (const v of [r.near, r.again]) {
    assert.deepEqual([v.crowd, v.shared, v.n], [true, false, r.men]);
    assert.ok(v.worst < .5, `${v.worst} m from the nearest real man`);
  }
  assert.deepEqual([r.far.crowd, r.far.shared], [false, true]);
  assert.deepEqual(app.errors, []);
});

test('in deployment a small move and a turn take the drawn men with the regiment', async () => {
  await app.eval(() => window.T.menu.backToMenu());
  await app.click('#customBtn');
  await app.click('#startBtn');
  await app.waitFor(() => window.T.G.phase === 'deployment');
  const r = await app.eval(() => {
    const { G, THREE } = window.T;
    const u = G.units.find(x => x.side === 'a' && !x.def.mounted && !x.def.artillery && !x.def.general && x.men.length > 20);
    const frame = () => { G.cam.x = u.x; G.cam.z = u.z; G.cam.dist = 40; window.T.frame(); };
    frame(); // men first drawn where they stand, battleTime still 0
    for (let i = 0; i < 5; i++) { window.T.deployment.placeUnit(u, u.x + .5, u.z, u.facing); frame(); }
    for (let i = 0; i < 6; i++) { window.T.deployment.placeUnit(u, u.x, u.z, u.facing + Math.PI / 12); frame(); }
    const um = G.unitMeshes.get(u.id);
    const crowd = um.aliveIms[0].parent.children.find(o => o.name === 'crowd' && o.visible && o.count === u.men.length
      && Math.abs(o.boundingSphere.center.x - u.x) < .1 && Math.abs(o.boundingSphere.center.z - u.z) < .1);
    if (!crowd) return { crowd: false, phase: G.phase, battleTime: G.battleTime };
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    let worst = 0, worstFace = 0;
    for (let k = 0; k < crowd.count; k++) {
      crowd.getMatrixAt(k, m4); m4.decompose(p, q, sc);
      const man = u.men[k];
      worst = Math.max(worst, Math.hypot(p.x - man.x, p.z - man.z));
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      const err = Math.atan2(f.x, -f.z) - u.facing;
      worstFace = Math.max(worstFace, Math.abs(Math.atan2(Math.sin(err), Math.cos(err))));
    }
    return { crowd: true, phase: G.phase, battleTime: G.battleTime, men: u.men.length, worst, worstFace };
  });
  assert.equal(r.phase, 'deployment');
  assert.equal(r.battleTime, 0);
  assert.ok(r.crowd, 'close-up crowd drawn in deployment');
  assert.ok(r.worst < .5, `furthest drawn man ${r.worst.toFixed(2)} m from his real spot after a 2.5 m move and 90 degree turn`);
  assert.ok(r.worstFace < .1, `worst facing error ${r.worstFace.toFixed(2)} rad after a 90 degree turn`);
  assert.deepEqual(app.errors, []);
});

test('looking closely does not change the battle', async () => {
  const run = async dist => {
    await app.battle('custom');
    return app.eval(d => {
      const { G } = window.T;
      G.cam.dist = d;
      for (let i = 0; i < 40; i++) { window.__game.simulate(.5); G.simming = true; const u = G.units[i % G.units.length]; G.cam.x = u.x; G.cam.z = u.z; window.T.frame(); }
      return window.__game.stateHash().hash;
    }, dist);
  };
  assert.equal(await run(40), await run(420));
});

test('close up, a unit that escapes the map takes its living men with it', async () => {
  await app.battle('custom');
  const r = await app.eval(() => {
    const { G } = window.T, u = G.units.find(x => x.side === 'a' && !x.def.mounted && !x.def.artillery && !x.def.general);
    window.__game.simulate(1); G.simming = true;
    G.cam.x = u.x; G.cam.z = u.z; G.cam.dist = 40;
    const near = () => { window.T.frame(); const um = G.unitMeshes.get(u.id);
      return um.aliveIms[0].parent.children.filter(o => o.name === 'crowd' && o.visible && o.count >= u.men.length - 1
        && Math.hypot(o.boundingSphere.center.x - u.x, o.boundingSphere.center.z - u.z) < .1).length; };
    const before = near(); u.state = 'escaped';
    return { before, after: near() };
  });
  assert.deepEqual(r, { before: 1, after: 0 });
});
