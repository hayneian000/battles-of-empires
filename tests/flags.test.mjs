// Historical flag keys (src/flags.ts): every FlagKey carries label+primary
// info, and flagKeyFor maps each scenario's real factionA/factionB display
// strings (src/data/battles/*.ts) to that faction's own flag -
// never the generic red/blue of the custom 1700s battle. Ian Dec 21 2026:
// "If I am england, my flag should be the medieval english flag".
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';
import { FLAG_INFO, flagKeyFor } from '../src/flags.ts';
import { SCENARIOS, MEDIEVAL_SCENARIOS } from './data-helper.mjs';
import { ARMIES } from '../src/data/armies/index.ts';
import { SIEGE, customBattleScenario } from '../src/data/custom.ts';

// The FlagKey union in src/flags.ts, spelled out: types are erased at
// runtime, so this list is what pins FLAG_INFO to the union. Adding a key
// to the union without FLAG_INFO (or vice versa) fails here.
const FLAG_KEYS = [
  'rome', 'dacia', 'wallachia', 'moldavia', 'hungary', 'ottoman',
  'ottoman1877', 'romania1877', 'anglosaxon', 'normandy', 'scotland',
  'england', 'france', 'polandLithuania', 'teutonic', 'redcoats',
  'bluecoats', 'attackers', 'defenders', 'grandUnion', 'plainColours',
];

test('FLAG_INFO covers exactly the FlagKey set, each with label + primary', () => {
  assert.deepEqual(Object.keys(FLAG_INFO).sort(), [...FLAG_KEYS].sort());
  const labels = new Set();
  for (const key of FLAG_KEYS) {
    const info = FLAG_INFO[key];
    assert.equal(typeof info.label, 'string', `${key} label`);
    assert.ok(info.label.trim().length > 0, `${key} label non-empty`);
    assert.match(info.primary, /^#[0-9a-f]{6}$/i, `${key} primary is a hex colour`);
    labels.add(info.label);
  }
  assert.equal(labels.size, FLAG_KEYS.length, 'labels are distinct per flag');
});

// Expected flag per scenario side, keyed by scenario id. The faction strings
// themselves come from the scenario definitions, so a renamed faction that
// no longer matches flagKeyFor fails here instead of silently falling back
// to attackers/defenders in game.
const EXPECTED = {
  sarmizegetusa: ['rome', 'dacia'],            // Roman Empire / Dacian Kingdom
  posada: ['wallachia', 'hungary'],            // Wallachia / Kingdom of Hungary
  rovine: ['wallachia', 'ottoman'],            // Wallachia / Ottoman Empire
  targoviste: ['wallachia', 'ottoman'],
  vaslui: ['moldavia', 'ottoman'],             // Moldavia / Ottoman Empire
  calugareni: ['wallachia', 'ottoman'],
  plevna: ['romania1877', 'ottoman1877'],      // Romania (with Russia) / Ottoman Empire, 1877 variants
  hastings: ['anglosaxon', 'normandy'],        // Anglo-Saxon England / Normandy
  bannockburn: ['scotland', 'england'],        // Scotland / England
  crecy: ['england', 'france'],                // England / France
  grunwald: ['polandLithuania', 'teutonic'],   // Poland-Lithuania / Teutonic Order
  agincourt: ['england', 'france'],
  siege: ['attackers', 'defenders'],           // Attackers / Defenders (generic test)
};

const ALL_SCENARIOS = [...SCENARIOS, ...MEDIEVAL_SCENARIOS, SIEGE];

test('expected map covers every shipped scenario, no stale ids', () => {
  assert.deepEqual(
    ALL_SCENARIOS.map(s => s.id).sort(),
    Object.keys(EXPECTED).sort(),
    'a new scenario needs an explicit flag expectation here',
  );
});

for (const sc of ALL_SCENARIOS) {
  test(`${sc.id}: ${sc.factionA} / ${sc.factionB} fly their own flags`, () => {
    const [wantA, wantB] = EXPECTED[sc.id];
    assert.equal(flagKeyFor(sc.id, 'a', sc.factionA), wantA, `side a (${sc.factionA})`);
    assert.equal(flagKeyFor(sc.id, 'b', sc.factionB), wantB, `side b (${sc.factionB})`);
    assert.notEqual(wantA, wantB, 'the two sides never share a flag');
  });
}

test('medieval England/France are not the 1700s redcoats/bluecoats', () => {
  for (const id of ['bannockburn', 'crecy', 'agincourt']) {
    const sc = MEDIEVAL_SCENARIOS.find(s => s.id === id);
    for (const [side, faction] of [['a', sc.factionA], ['b', sc.factionB]]) {
      const key = flagKeyFor(sc.id, side, faction);
      assert.notEqual(key, 'redcoats', `${id} ${faction}`);
      assert.notEqual(key, 'bluecoats', `${id} ${faction}`);
    }
  }
  assert.equal(flagKeyFor('crecy', 'a', 'England'), 'england');
  assert.equal(flagKeyFor('crecy', 'b', 'France'), 'france');
});

test('Anglo-Saxon England beats the plain England match (Hastings ordering)', () => {
  // 'Anglo-Saxon England' contains 'england'; the anglo-saxon check must win.
  assert.equal(flagKeyFor('hastings', 'a', 'Anglo-Saxon England'), 'anglosaxon');
  assert.equal(flagKeyFor('hastings', 'b', 'Normandy'), 'normandy');
});

test('Plevna 1877 variants beat the generic Ottoman/Romania matches', () => {
  assert.equal(flagKeyFor('plevna', 'a', 'Romania (with Russia)'), 'romania1877');
  assert.equal(flagKeyFor('plevna', 'b', 'Ottoman Empire'), 'ottoman1877');
  // Same faction string outside Plevna keeps the earlier Ottoman flag.
  assert.equal(flagKeyFor('rovine', 'b', 'Ottoman Empire'), 'ottoman');
});

test('custom 1700s battle: redcoats/bluecoats in both orientations', () => {
  const asRed = customBattleScenario(1, 0, false, 1);
  assert.equal(asRed.factionA, 'Redcoats');
  assert.equal(flagKeyFor(asRed.id, 'a', asRed.factionA), 'redcoats');
  assert.equal(flagKeyFor(asRed.id, 'b', asRed.factionB), 'bluecoats');
  const asBlue = customBattleScenario(1, 0, true, 1);
  assert.equal(asBlue.factionA, 'Bluecoats');
  assert.equal(flagKeyFor(asBlue.id, 'a', asBlue.factionA), 'bluecoats');
  assert.equal(flagKeyFor(asBlue.id, 'b', asBlue.factionB), 'redcoats');
});

test('siege test sides and unknown factions fall back by side', () => {
  assert.equal(flagKeyFor(SIEGE.id, 'a', SIEGE.factionA), 'attackers');
  assert.equal(flagKeyFor(SIEGE.id, 'b', SIEGE.factionB), 'defenders');
  assert.equal(flagKeyFor('unknown', 'a', 'Some New Faction'), 'attackers');
  assert.equal(flagKeyFor('unknown', 'b', 'Some New Faction'), 'defenders');
});

test('faction matching is case-insensitive', () => {
  assert.equal(flagKeyFor('crecy', 'a', 'ENGLAND'), 'england');
  assert.equal(flagKeyFor('grunwald', 'b', 'teutonic order'), 'teutonic');
});

test('every FlagKey is reachable from a shipped scenario side', () => {
  const reached = new Set();
  for (const sc of ALL_SCENARIOS) {
    reached.add(flagKeyFor(sc.id, 'a', sc.factionA));
    reached.add(flagKeyFor(sc.id, 'b', sc.factionB));
  }
  const custom = customBattleScenario(1, 0, false, 1);
  reached.add(flagKeyFor(custom.id, 'a', custom.factionA));
  reached.add(flagKeyFor(custom.id, 'b', custom.factionB));
  for (const a of Object.values(ARMIES)) reached.add(flagKeyFor(custom.id, 'a', a.name)); // army picker
  assert.deepEqual([...reached].sort(), [...FLAG_KEYS].sort(),
    'no dead flag keys, and no scenario side resolves outside the union');
});

// Ian, test deployment (British line from the front): own banner was a
// blank white rectangle under a correct Union Jack icon. Root cause was
// NOT the cloth texture - cloth is DoubleSide - but the own-flag
// outline: a SOLID white plane offset behind the cloth, which from the
// front sits in front of the cloth and covers it. Pin the fix: rim-only
// frame texture (transparent centre, alphaTest), cloth DoubleSide for
// every faction, and white flash only while routing - read off the live
// scene graph (tests/app-harness.mjs).
let app;
before(async () => { app = await openApp({ before: () => { // what canvases were asked to write
    const real = CanvasRenderingContext2D.prototype.fillText; window.written = [];
    CanvasRenderingContext2D.prototype.fillText = function (t, ...r) { window.written.push(t); return real.call(this, t, ...r); };
  } }); });
after(closeApp);

test('own-flag outline is a rim-only frame, never a solid white plane', async () => {
  await app.battle('custom');
  const f = await app.eval(() => { const { G, THREE } = window.T;
    const outline = u => u.banner.getObjectByName('flagOutline'), o = outline(G.units.find(u => u.side === 'a'));
    const im = o.material.map.image, px = im.getContext('2d').getImageData(0, 0, im.width, im.height).data;
    const alpha = (x, y) => px[(Math.round(y * (im.height - 1)) * im.width + Math.round(x * (im.width - 1))) * 4 + 3];
    let clear = 0; for (let i = 3; i < px.length; i += 4) if (px[i] < 128) clear++;
    return { centre: alpha(.5, .5), rim: [alpha(.5, 0), alpha(.5, 1), alpha(0, .5), alpha(1, .5)],
      clear: clear / (px.length / 4), cut: o.material.alphaTest, both: o.material.side === THREE.DoubleSide,
      enemy: !!outline(G.units.find(u => u.side === 'b')) }; });
  assert.equal(f.centre, 0, 'the cloth shows through the middle');
  assert.deepEqual(f.rim, [255, 255, 255, 255], 'white on all four edges');
  assert.ok(f.clear > 0.6, `${Math.round(f.clear * 100)}% of the frame is open`);
  assert.ok(f.cut > 0 && f.both, 'the open part is discarded, from either face');
  assert.equal(f.enemy, false, 'only your own flags carry it');
});

test('faction cloth is DoubleSide (front and back, all factions)', async () => {
  for (const id of ['posada', 'targoviste', 'calugareni', 'plevna', 'agincourt', 'custom', 'siege']) {
    await app.battle(id);
    const c = await app.eval(() => { const { G, THREE, scene } = window.T;
      return G.units.map(u => { const m = u.banner.getObjectByName('cloth').material;
        return [m.side === THREE.DoubleSide, m.map === scene.flagTexture(scene.sideFlagKey(u.side))]; }); });
    assert.ok(c.length && c.every(([both, own]) => both && own), `${id}: every banner, its own faction, both faces`);
  }
  assert.ok(await app.eval(() => { const { THREE } = window.T, b = window.T['art/equipment'].buildBanner('cross', 0x884422);
    return b.getObjectByName('cloth').material.side === THREE.DoubleSide; }), 'also straight from the art builder');
});

test('blank-white flash is routing-only (cloth + icon)', async () => {
  await app.battle('custom');
  const flag = (side, state, t, shattered = false) => app.eval((sd, st, at, sh) => { const { G, movement } = window.T;
    const u = G.units.find(x => x.side === sd); Object.assign(u, { state: st, shattered: sh, morale: 80 }); G.battleTime = at;
    movement.updateUnitMovement(u, 0);
    const m = u.banner.getObjectByName('cloth').material, icon = u.banner.getObjectByName('bannerIcon');
    return { mapped: m.emissiveMap === m.map, glow: +m.emissiveIntensity.toFixed(2), white: icon.material.map === icon.userData.flashMap }; },
  side, state, t, shattered);
  const own = { mapped: true, glow: 0.32, white: false };
  for (let t = 10; t < 11; t += 0.25) assert.deepEqual(await flag('a', 'steady', t), own, 'steady: faction colours, always');
  const beat = [];
  for (let t = 10; t < 12; t += 0.25) { const f = await flag('a', 'routing', t);
    assert.equal(f.mapped, false); assert.equal(f.white, f.glow > 1, 'cloth and icon flash together'); beat.push(f.white); }
  assert.ok(beat.includes(true) && beat.includes(false), 'routing blinks');
  for (let t = 10; t < 11; t += 0.25) assert.equal((await flag('a', 'routing', t, true)).white, true, 'shattered stays white');
  assert.deepEqual(await flag('a', 'steady', 12), own, 'a rally restores the flag');
  // D17: enemy steady cloth keeps a small emissive floor of its own
  // colours (was 0 + 0.78 dim: dark flags read near-black), still
  // well under own cloth and the routing flash.
  assert.deepEqual(await flag('b', 'steady', 12), { mapped: true, glow: 0.16, white: false }, 'enemy cloth emissive floor');
});

test('canopy colour is instance HSL only (no double-darkening), deployment fades canopy', async () => {
  const trees = () => app.eval(() => { const { G, THREE } = window.T;
    return ['treePines', 'treeLeafs'].map(n => { const m = G.worldGroup.getObjectByName(n), c = new THREE.Color();
      m.getColorAt(0, c); return { base: m.material.color.getHex(), instance: c.getHSL({}).s > .05,
        opacity: m.material.opacity, solid: m.material.depthWrite }; }); });
  await app.eval(() => window.T.menu.backToMenu());
  await app.click('#testBtn');
  await app.waitFor(() => window.T.G.phase === 'deployment');
  for (const t of await trees()) assert.deepEqual(t, { base: 0xffffff, instance: true, opacity: .45, solid: false },
    'deploying: see your men through the crowns');
  await app.click('#deployStartBtn');
  for (const t of await trees()) assert.deepEqual(t, { base: 0xffffff, instance: true, opacity: 1, solid: true }, 'battle: solid again');
});

test('deployment zone marker is labelled', async () => {
  await app.eval(() => { window.T.menu.backToMenu(); window.written.length = 0; });
  await app.click('#testBtn');
  await app.waitFor(() => window.T.G.phase === 'deployment');
  const label = () => app.eval(() => { const l = window.T.G.worldGroup.getObjectByName('deployZoneLabel');
    return l && { visible: l.visible, above: l.position.y - window.T.terrain.groundH(l.position.x, l.position.z),
      text: window.written.includes('YOUR DEPLOYMENT ZONE') }; });
  const l = await label();
  assert.ok(l?.visible && l.text && l.above > 2, JSON.stringify(l));
  await app.click('#deployStartBtn');
  assert.ok(!(await label()), 'and it leaves with the zone');
  assert.deepEqual(app.errors, []);
});
