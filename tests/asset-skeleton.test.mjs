// Asset skeleton audit (lane R, docs/ASSET_SKELETON.md): one shared
// soldier skeleton, swappable hat/uniform/armor/shield/weapon parts.
// Pins: catalogs complete, every kit + every unit def resolves to a
// valid kit, kit swaps change the geometry cache key (and geometry),
// rig sockets/names exist for attachment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ARMOR_KINDS, HAT_KINDS, KITS, KIT_BY_ID, SHIELD_KINDS,
  kitFromUnitDef, kitSignature, validateKit,
} from '../src/art/kits.ts';
import { WEAPON_KINDS, buildWeapon } from '../src/art/equipment.ts';
import { buildHorse, buildSoldier, soldierGeometry } from '../src/art/art.ts';
import { UNITS } from '../src/data/units/index.ts';

test('skeleton: part catalogs are non-empty and duplicate-free', () => {
  for (const [name, list] of [['hats', HAT_KINDS], ['shields', SHIELD_KINDS],
      ['armor', ARMOR_KINDS], ['weapons', WEAPON_KINDS]]) {
    assert.ok(list.length >= 4, `${name}: ${list.length}`);
    assert.equal(new Set(list).size, list.length, `${name} duplicates`);
  }
  console.log(`[skeleton] ${HAT_KINDS.length} hats, ${WEAPON_KINDS.length} ` +
    `weapons, ${SHIELD_KINDS.length} shields, ${ARMOR_KINDS.length} armor, ` +
    `${KITS.length} authored kits`);
});

test('skeleton: every authored kit is valid and buildable', () => {
  const ids = new Set();
  for (const kit of KITS) {
    assert.ok(!ids.has(kit.id), `duplicate kit id ${kit.id}`);
    ids.add(kit.id);
    assert.deepEqual(validateKit(kit), [], `${kit.id} invalid`);
    assert.ok(WEAPON_KINDS.includes(kit.weapon), `${kit.id} weapon`);
    const geo = soldierGeometry(kit, kit.mounted ? 'charge' : 'stand');
    assert.ok(geo.getAttribute('position').count > 100,
      `${kit.id} geometry has vertices`);
  }
});

test('skeleton: every unit def resolves to a valid kit', () => {
  let authored = 0;
  for (const [key, def] of Object.entries(UNITS)) {
    const kit = kitFromUnitDef(key, def);
    assert.deepEqual(validateKit(kit), [], `${key} -> ${kit.id} invalid`);
    assert.ok(WEAPON_KINDS.includes(kit.weapon), `${key} weapon ${kit.weapon}`);
    assert.equal(!!kit.mounted, !!def.mounted, `${key} mounted agrees`);
    if (KIT_BY_ID[kit.id] === kit) authored++;
  }
  console.log(`[skeleton] ${Object.keys(UNITS).length} defs, ` +
    `${authored} on authored kits, rest synthesized`);
});

test('skeleton: swapping parts changes signature and geometry', () => {
  const base = KIT_BY_ID.legionary;
  const swaps = [
    { ...base, hat: 'tricorn' },
    { ...base, coat: 0x224488 },
    { ...base, weapon: 'musket' },
    { ...base, shield: 'kite' },
    { ...base, armor: 'coat' },
    { ...base, mounted: true, horse: 0x332211 },
  ];
  const baseGeo = soldierGeometry(base, 'stand');
  for (const swapped of swaps) {
    assert.notEqual(kitSignature(swapped), kitSignature(base),
      `swap ${JSON.stringify(swapped.hat)}/${swapped.weapon} signature`);
    // Same kit.id, different parts: must NOT return the cached base
    // geometry (the pre-lane-R stale-cache failure).
    assert.notEqual(soldierGeometry(swapped, 'stand'), baseGeo);
  }
  // identical kit still hits the cache
  assert.equal(soldierGeometry({ ...base }, 'stand'), baseGeo);
});

test('skeleton: rig sockets and node names for attachment', () => {
  const rig = buildSoldier(KIT_BY_ID.legionary);
  for (const key of ['head', 'torso', 'handL', 'handR', 'shieldMount'])
    assert.ok(rig.sockets[key], `socket ${key}`);
  assert.equal(rig.group.getObjectByName('socket:head'), rig.sockets.head);
  assert.equal(rig.group.getObjectByName('socket:handR'), rig.sockets.handR);
  assert.equal(rig.group.getObjectByName('hat')?.parent, rig.sockets.head,
    'hat rides the head socket');
  assert.equal(rig.group.getObjectByName('weapon')?.parent,
    rig.sockets.handR, 'weapon rides the right hand');
  assert.ok(rig.group.getObjectByName('armL.shoulder'));
  assert.ok(rig.group.getObjectByName('legR.knee'));
  const noShield = buildSoldier({ ...KIT_BY_ID.falxman });
  assert.equal(noShield.sockets.shieldMount, null);
  const horse = buildHorse(KIT_BY_ID.knight);
  assert.ok(horse.saddle, 'saddle socket');
  assert.equal(horse.rider.group.parent, horse.saddle,
    'rider sits in the saddle socket');
  assert.equal(horse.group.getObjectByName('socket:saddle'), horse.saddle);
  const riderless = buildHorse(KIT_BY_ID.knight, { rider: false });
  assert.equal(riderless.rider, null);
  // every weapon kind builds a named-able group
  for (const kind of WEAPON_KINDS) {
    const w = buildWeapon(kind);
    assert.ok(w.children.length > 0, `${kind} has meshes`);
  }
});

test('skeleton: validateKit rejects bad parts/colors', () => {
  assert.ok(validateKit({ ...KIT_BY_ID.legionary, hat: 'crown' }).length);
  assert.ok(validateKit({ ...KIT_BY_ID.legionary, coat: -5 }).length);
  assert.ok(validateKit({ ...KIT_BY_ID.legionary, scale: 9 }).length);
  assert.deepEqual(validateKit(KIT_BY_ID.legionary), []);
});
