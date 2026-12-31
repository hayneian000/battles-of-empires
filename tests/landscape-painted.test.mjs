// #28 painted landscape: field hedges are joined-up waist-high rows
// (lower/lighter than authored cover hedges), tree crowns carry
// vertex-colour undersides with SRGB instance colours, clear weather
// gets a sky dome + warm light, overcast keeps its authored look.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(closeApp);

test('#28 field hedges: waist-high joined rows, not cover hedges', async () => {
  await app.battle('custom');
  const f = await app.eval(() => {
    const { G, THREE } = window.T;
    const scrub = G.worldGroup.getObjectByName('hedgeScrub');
    if (!scrub) return null;
    const m = new THREE.Matrix4(), p = new THREE.Vector3(),
      q = new THREE.Quaternion(), s = new THREE.Vector3();
    // Geometry top before instance scale, from the bounding box.
    scrub.geometry.computeBoundingBox();
    const geoTop = scrub.geometry.boundingBox.max.y;
    const geoLen = scrub.geometry.boundingBox.max.x
      - scrub.geometry.boundingBox.min.x;
    let minTop = Infinity, maxTop = 0, minLen = Infinity;
    // North-south pieces by z band: the south bands are generated
    // last, so an instance cap that slices the list drops exactly
    // the rows around the player's own army (PR #46 review).
    const southBands = [0, 0, 0];
    const axis = new THREE.Vector3();
    for (let i = 0; i < scrub.count; i++) {
      scrub.getMatrixAt(i, m); m.decompose(p, q, s);
      minTop = Math.min(minTop, geoTop * s.y);
      maxTop = Math.max(maxTop, geoTop * s.y);
      minLen = Math.min(minLen, geoLen * s.x);
      axis.set(1, 0, 0).applyQuaternion(q);
      if (Math.abs(axis.z) > 0.7 && p.z >= 80 && p.z < 200)
        southBands[Math.min(2, Math.floor((p.z - 80) / 40))]++;
    }
    const cover = G.worldGroup.getObjectByName('hedgeRow');
    return { count: scrub.count, minTop, maxTop, minLen, southBands,
      vertexColors: !!scrub.geometry.attributes.color,
      coverPresent: !!cover };
  });
  assert.ok(f, 'custom battle has field hedges');
  assert.ok(f.count > 100, `hedge instances ${f.count}`);
  assert.ok(f.maxTop <= 1.1 && f.minTop >= 0.9,
    `field hedge tops ${f.minTop.toFixed(2)}-${f.maxTop.toFixed(2)}m (#28 asks 0.9-1.1m, under 1.8m cover hedges)`);
  assert.ok(f.southBands.every(n => n > 10),
    `north-south hedge pieces south of z=80 by 40m band: ${f.southBands} (south rows must not be capped away)`);
  assert.ok(f.minLen > 3.4,
    `shortest hedge instance ${f.minLen.toFixed(2)}m spans the 3.4m spacing (joined-up)`);
  assert.ok(f.vertexColors, 'hedge blobs carry underside shading');
});

test('#28 trees: vertex-colour crowns, natural instance greens', async () => {
  await app.battle('custom');
  const f = await app.eval(() => {
    const { G, THREE } = window.T;
    const leafs = G.worldGroup.getObjectByName('treeLeafs');
    const col = leafs.geometry.attributes.color;
    let min = Infinity, max = 0;
    if (col) for (let i = 0; i < col.count; i++) {
      min = Math.min(min, col.getY(i)); max = Math.max(max, col.getY(i));
    }
    const c = new THREE.Color(); let greens = 0, drawn = 0;
    const m = new THREE.Matrix4(), p = new THREE.Vector3(),
      q = new THREE.Quaternion(), s = new THREE.Vector3();
    for (let i = 0; i < leafs.count; i++) {
      leafs.getMatrixAt(i, m); m.decompose(p, q, s);
      if (Math.abs(s.x) < 1e-6) continue;
      drawn++; leafs.getColorAt(i, c);
      if (c.g > c.r && c.g > c.b) greens++;
    }
    return { hasColor: !!col, min, max, drawn, greens,
      vertexColors: leafs.material.vertexColors };
  });
  assert.ok(f.hasColor && f.vertexColors, 'crowns use vertex colours');
  assert.ok(f.max - f.min > 0.4,
    `crown shading range ${f.min.toFixed(2)}-${f.max.toFixed(2)} (dark undersides)`);
  assert.ok(f.drawn > 0 && f.greens / f.drawn > 0.8,
    `${f.greens}/${f.drawn} crowns green-dominant`);
});

test('#28 sky: dome in clear weather, none in overcast/night', async () => {
  await app.battle('plevna'); // clear
  assert.ok(await app.eval(() =>
    !!window.T.G.worldGroup.getObjectByName('skyDome')),
    'Plevna (clear) has the painted sky dome');
  // Camera at the south map edge, full zoom out, lowest pitch (the
  // PR #46 review shot): a dome fixed at the map centre puts its far
  // side past camera.far and leaves a grey hole in the sky. The dome
  // must follow the camera so the whole shell stays inside far.
  const sky = await app.eval(() => {
    const { G, THREE } = window.T;
    Object.assign(G.cam, { x: 0, z: 170, yaw: 0, dist: 330, pitch: 0.32 });
    window.T.frame();
    const dome = G.worldGroup.getObjectByName('skyDome');
    const cam = window.T.scene.camera;
    const domePos = new THREE.Vector3();
    dome.getWorldPosition(domePos);
    return { gap: domePos.distanceTo(cam.position),
      radius: dome.geometry.parameters.radius, far: cam.far,
      camZ: cam.position.z };
  });
  assert.ok(sky.camZ > 400, `camera pushed to map edge (z=${sky.camZ.toFixed(0)})`);
  assert.ok(sky.gap + sky.radius < sky.far,
    `sky dome follows camera: centre ${sky.gap.toFixed(0)}m from camera, ` +
    `radius ${sky.radius} + gap inside far plane ${sky.far}`);
  // Displayed sky colour (PR #46 review): the dome shader must run
  // the output colourspec conversion, or its authored horizon cream
  // (237,219,184) reaches the screen unconverted as orange
  // (216,181,122). The stub renderer draws nothing, so the check is
  // on the shader the real renderer compiles, plus the haze colour
  // staying close to the horizon so the hills/sky edge stays soft.
  const col = await app.eval(() => {
    const { G, THREE } = window.T;
    const dome = G.worldGroup.getObjectByName('skyDome');
    const frag = dome.material.fragmentShader;
    const horizon = dome.material.uniforms.a.value
      .getRGB(new THREE.Color(), THREE.SRGBColorSpace);
    const fog = window.T.scene.scene.fog.color
      .getRGB(new THREE.Color(), THREE.SRGBColorSpace);
    return { converts: frag.indexOf('#include <colorspace_fragment>')
        > frag.indexOf('gl_FragColor'),
      horizon: horizon.toArray(), fog: fog.toArray() };
  });
  assert.ok(col.converts,
    'sky dome shader converts colours for the screen (colorspace_fragment)');
  const edge = Math.hypot(...col.horizon.map((v, i) => v - col.fog[i]));
  assert.ok(edge < 0.22,
    `haze ${col.fog.map(v => v.toFixed(2))} close to horizon ` +
    `${col.horizon.map(v => v.toFixed(2))} (distance ${edge.toFixed(2)})`);
  await app.battle('agincourt'); // overcast, authored look
  assert.ok(!(await app.eval(() =>
    !!window.T.G.worldGroup.getObjectByName('skyDome'))),
    'Agincourt (overcast) keeps its authored sky');
  await app.battle('targoviste'); // night
  assert.ok(!(await app.eval(() =>
    !!window.T.G.worldGroup.getObjectByName('skyDome'))),
    'Targoviste (night) has no sky dome');
});

test('#28 grass: light enough for dark regiments on a phone', async () => {
  // PR #46 review, custom seed 5 phone shot: grass brightness halved
  // vs staging (0.183 -> 0.092) and green riflemen contrast fell
  // 2.9 -> 1.7. The stub renderer cannot measure displayed pixels,
  // so guard the albedo the shader starts from: mean linear
  // luminance of the grass texture. Staging grass averaged ~0.20;
  // the first painted palette averaged ~0.13.
  const mean = await app.eval(() => {
    const img = window.T.scene.grassTex.image;
    const data = img.getContext('2d')
      .getImageData(0, 0, img.width, img.height).data;
    const lin = v => { v /= 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    let sum = 0, n = 0;
    for (let i = 0; i < data.length; i += 16) {
      sum += 0.2126 * lin(data[i]) + 0.7152 * lin(data[i + 1])
        + 0.0722 * lin(data[i + 2]);
      n++;
    }
    return sum / n;
  });
  assert.ok(mean > 0.17,
    `grass texture mean linear luminance ${mean.toFixed(3)} ` +
    '(staging ~0.20; dark regiments need the field light behind them)');
});
