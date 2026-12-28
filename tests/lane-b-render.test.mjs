// Lane B render/data defects (PR5 D14, D17, D27-D29) against the
// live scene graph (tests/app-harness.mjs). D15/D16 live in
// trails.test.mjs / data-registry.test.mjs; D25 in menu-trim.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';
import {
  ENEMY_CLOTH_EMISSIVE, OWN_CLOTH_EMISSIVE,
  bannerIconOpacity, bannerIconWorldW,
} from '../src/flags.ts';

let app;
before(async () => { app = await openApp(); });
after(closeApp);

// D14: Plevna has no authored woods, so planTrees returns zero trees.
// The placeholder InstancedMesh instance must be zero-scale, not an
// identity-matrix white canopy at the origin.
test('D14 treeless battle draws no placeholder canopy at origin', async () => {
  await app.battle('plevna');
  const f = await app.eval(() => {
    const { G, THREE } = window.T;
    const scale = name => {
      const m = G.worldGroup.getObjectByName(name);
      const out = [];
      const mat = new THREE.Matrix4(), p = new THREE.Vector3(),
        q = new THREE.Quaternion(), s = new THREE.Vector3();
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, mat); mat.decompose(p, q, s);
        out.push([+s.x.toFixed(3), +s.y.toFixed(3), +s.z.toFixed(3)]);
      }
      return out;
    };
    return { trees: G.trees.length,
      trunks: scale('treeTrunks'), pines: scale('treePines'),
      leafs: scale('treeLeafs'), scrub: scale('treeUndergrowth') };
  });
  assert.equal(f.trees, 0, 'Plevna plans no trees (bare downs)');
  for (const [name, scales] of Object.entries(f).slice(1))
    assert.ok(scales.every(s => s.every(v => v === 0)),
      `${name} placeholder instance is zero-scale, got ${JSON.stringify(scales)}`);
});

// D27: Calugareni phase suffix must match the player's side.
test('D27 Calugareni objective phase text is side-specific', async () => {
  for (const [side, want, ban] of [
    ['a', /withdraw north-west in good order/, /cut off the withdrawal/],
    ['b', /force the crossing/, /withdraw north-west in good order/],
  ]) {
    await app.battle('calugareni', side);
    for (const phase of [0, 1, 2]) {
      const text = await app.eval(p => {
        window.T.G.objectivePhase = p;
        return window.__game.getState().objective;
      }, phase);
      assert.ok(!ban.test(text), `side ${side} phase ${phase}: ${text}`);
      if (phase === (side === 'a' ? 2 : 0))
        assert.match(text, want, `side ${side} phase ${phase}`);
    }
  }
});

// D17 + D28: enemy cloth emissive floor, own brighter, and the cloth
// shader un-mirrors the reverse face.
test('D17/D28 cloth emissive floor and unmirrored reverse', async () => {
  await app.battle('plevna');
  const f = await app.eval(() => {
    const { G } = window.T;
    const cloth = side => G.units.find(u => u.side === side)
      .banner.getObjectByName('cloth').material;
    const own = cloth('a'), foe = cloth('b');
    // Run the compile patch over a stub shader to pin the flip.
    const shader = { fragmentShader:
      '#include <map_fragment>\n#include <emissivemap_fragment>' };
    own.onBeforeCompile(shader);
    return {
      ownGlow: own.emissiveIntensity, foeGlow: foe.emissiveIntensity,
      ownMapped: own.emissiveMap === own.map,
      foeMapped: foe.emissiveMap === foe.map,
      foeColor: foe.color.getHex(),
      flip: shader.fragmentShader.includes('gl_FrontFacing')
        && shader.fragmentShader.includes('1.0 - vMapUv.x')
        && shader.fragmentShader.includes('1.0 - vEmissiveMapUv.x'),
      cacheKey: own.customProgramCacheKey(),
    };
  });
  assert.equal(f.ownGlow, OWN_CLOTH_EMISSIVE);
  assert.equal(f.foeGlow, ENEMY_CLOTH_EMISSIVE);
  assert.ok(f.foeGlow > 0 && f.foeGlow < f.ownGlow,
    'enemy floor present but dimmer than own');
  assert.ok(f.ownMapped && f.foeMapped, 'emissive carries faction colours');
  assert.equal(f.foeColor, 0xffffff, 'no 0.78 enemy dim (D17)');
  assert.ok(f.flip, 'reverse face UV flip compiled in (D28)');
  assert.ok(f.cacheKey, 'patched program has its own cache key');
});

// D29: icon fade/size contract (pure helpers movement.ts applies).
test('D29 banner icons fade out at close zoom, earlier on walls', () => {
  assert.equal(bannerIconOpacity(true, 20), 0, 'gone at minimum zoom');
  assert.ok(bannerIconOpacity(true, 38) < 0.25,
    `gate close zoom faint: ${bannerIconOpacity(true, 38)}`);
  assert.ok(bannerIconOpacity(false, 38, true)
    < bannerIconOpacity(false, 38, false), 'wall units fade earlier');
  assert.ok(bannerIconOpacity(true, 120) > 0.9, 'full at tactical zoom');
  assert.ok(bannerIconOpacity(false, 120) > 0.8);
  assert.ok(bannerIconWorldW(38) < 1.7, 'chip shrinks close in');
  assert.equal(bannerIconWorldW(300), 6.4, 'capped zoomed out');
});

// D30: backdrop hills must stay beyond the apron near field, and
// apron normals are analytic (no ring banding) on flat Targoviste.
test('D30 hills clear the apron, apron normals unbanded', async () => {
  await app.battle('targoviste');
  const f = await app.eval(() => {
    const { G } = window.T;
    const hills = G.worldGroup.getObjectByName('backdropHills');
    const hp = hills.geometry.attributes.position;
    let minR = Infinity;
    for (let i = 0; i < hp.count; i++)
      minR = Math.min(minR, Math.hypot(hp.getX(i), hp.getZ(i)));
    const apron = G.worldGroup.getObjectByName('terrainApron');
    const n = apron.geometry.attributes.normal;
    let minNy = Infinity, rings = new Set();
    const p = apron.geometry.attributes.position;
    for (let i = 0; i < n.count; i++) {
      minNy = Math.min(minNy, n.getY(i));
      rings.add(Math.round(Math.max(Math.abs(p.getX(i)) - 260,
        Math.abs(p.getZ(i)) - 200)));
    }
    return { minR: Math.round(minR), minNy: +minNy.toFixed(3),
      ringCount: rings.size };
  });
  assert.ok(f.minR > 400, `nearest hill vertex ${f.minR}m from centre`);
  assert.ok(f.minNy > 0.9, `flat-camp apron normals up, min ny ${f.minNy}`);
  assert.ok(f.ringCount >= 12, `dense near rings: ${f.ringCount}`);
});

// D29 (paused zoom): icon fade must follow the camera in the render
// path. Zooming to the gate while paused runs no sim tick, so a
// movement-only fade left tactical icons large/opaque over the men.
test('D29 icon fade follows camera without a sim tick', async () => {
  await app.battle('siege');
  const f = await app.eval(() => {
    const { G } = window.T;
    const icons = () => G.units.filter(u => u.banner?.visible)
      .map(u => u.banner.getObjectByName('bannerIcon'))
      .filter(Boolean)
      .map(i => +i.material.opacity.toFixed(3));
    G.cam.dist = 220; window.T.frame();
    const far = icons();
    G.cam.dist = 38; window.T.frame(); // no tick: render only
    const close = icons();
    return { farMax: Math.max(...far), closeMax: Math.max(...close),
      n: close.length };
  });
  assert.ok(f.n > 0, 'visible banner icons present');
  assert.ok(f.farMax > 0.8, `tactical zoom icons opaque: ${f.farMax}`);
  assert.ok(f.closeMax < 0.25, `paused close zoom faded: ${f.closeMax}`);
});
