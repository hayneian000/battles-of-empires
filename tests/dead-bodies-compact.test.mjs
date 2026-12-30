// Invisible bodies (#26): deadIm/deadHorseIm used to draw every man in
// the regiment with the living scaled to zero (~2.45M invisible
// triangles at battle start). Corpses and riderless horses are now
// packed into the front instance slots and mesh.count is the packed
// total, so only the actually dead / riderless are drawn - same
// matrix, same per-man tint, in roster order.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(closeApp);

test('dead/horse meshes draw only the dead, packed with their own tint', async () => {
  await app.battle('custom');
  const r = await app.eval(() => {
    const { G, combat, movement } = window.T;
    const foot = G.units.find(u => u.side === 'a' && !u.def.mounted
      && !u.def.artillery && !u.def.general);
    const cav = G.units.find(u => u.side === 'a' && u.def.mounted && !u.def.general);
    const snap = u => {
      const um = G.unitMeshes.get(u.id);
      const tintOf = i => {
        const c = um.aliveIms[um.aliveGroupOf[i]].instanceColor;
        return +c.getX(um.aliveIndexOf[i]).toFixed(4);
      };
      const deadIdx = u.men.map((m, i) => m.alive ? -1 : i).filter(i => i >= 0);
      return {
        men: u.men.length, dead: deadIdx.length,
        deadCount: um.deadIm.count, deadVisible: um.deadIm.visible,
        deadDrawn: window.T.drawn(um.deadIm).length,
        // packed slot k holds the k-th dead man in roster order, with
        // his tint (not the tint of whoever held that slot before)
        deadTints: deadIdx.map((_, k) => +um.deadIm.instanceColor.getX(k).toFixed(4)),
        wantTints: deadIdx.map(tintOf),
        deadAt: window.T.drawn(um.deadIm).map(p => [Math.round(p.x), Math.round(p.z)]).sort(),
        menAt: deadIdx.map(i => [Math.round(u.men[i].x), Math.round(u.men[i].z)]).sort(),
        horseCount: um.deadHorseIm ? um.deadHorseIm.count : null,
        horseDrawn: um.deadHorseIm ? window.T.drawn(um.deadHorseIm).length : null,
        horsesLive: u.men.map(movement.riderlessHorse).filter(h => h && !h.gone).length,
      };
    };
    window.T.frame();
    const start = { foot: snap(foot), cav: snap(cav) };
    // Kill a non-contiguous subset: packing must close the gaps.
    [2, 5, 9].forEach(i => combat.killSoldier(foot.men[i], null));
    [1, 4].forEach(i => combat.killSoldier(cav.men[i], null));
    window.__game.simulate(3); G.simming = true; window.T.frame();
    const mid = { foot: snap(foot), cav: snap(cav) };
    // Kill an earlier-roster man AFTER later ones: his corpse takes
    // slot 0, whose tint buffer previously held man 2's tint. Reading
    // the tint back out of the packed buffer would corrupt it.
    combat.killSoldier(foot.men[0], null);
    window.__game.simulate(1); G.simming = true; window.T.frame();
    const late = { foot: snap(foot), cav: snap(cav) };
    return { start, mid, late };
  });
  for (const [when, s] of Object.entries(r)) {
    for (const kind of ['foot', 'cav']) {
      const u = s[kind];
      assert.equal(u.deadCount, u.dead, `${when} ${kind}: deadIm.count == dead men`);
      assert.equal(u.deadDrawn, u.dead, `${when} ${kind}: every packed corpse drawn, no zero-scale slots`);
      assert.equal(u.deadVisible, u.dead > 0, `${when} ${kind}: deadIm visible iff corpses exist`);
      assert.deepEqual(u.deadTints, u.wantTints, `${when} ${kind}: corpse tints follow their men`);
      if (kind === 'foot')
        assert.deepEqual(u.deadAt, u.menAt, `${when} foot: corpses where the men fell`);
      if (u.horseCount !== null) {
        assert.equal(u.horseCount, u.horsesLive, `${when} ${kind}: deadHorseIm.count == riderless horses`);
        assert.equal(u.horseDrawn, u.horsesLive, `${when} ${kind}: every packed horse drawn`);
      }
    }
  }
  assert.equal(r.start.foot.dead, 0, 'fixture: nobody dead at start');
  assert.equal(r.mid.foot.dead, 3, 'fixture: three foot dead');
  assert.equal(r.late.foot.dead, 4, 'fixture: late kill added');
  assert.deepEqual(app.errors, []);
});
