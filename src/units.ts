// units.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { buildHorse, flattenGroup, soldierGeometry, type Pose } from './art/art';
import { MAT as ARTMAT } from './art/geo';
import { KIT_BY_ID, type Kit } from './art/kits';
import { G, clamp, traitMods, type Unit } from './core';
import { UNITS } from './data/units/index';
import { ARTILLERY, WEAPONS } from './data/weapons/index';
import { ZERO_MAT } from './render';
import { type Side } from './data/types';
import { buildBanner, buildGun } from './scene';
import { WALL_H } from './sim';
import { concealAt, groundH, inWoods, terrainField } from './terrain';
import { spottingRange } from './woods';
import * as THREE from 'three';

export function aliveMen(u: Unit): number { let n = 0; for (const m of u.men) if (m.alive) n++; return n; }

export function isPlayer(u: Unit): boolean { return !G.aiVsAi && u.side === G.playerSide; }

export function isConcealed(u: Unit): boolean {
  // Ground concealment (Lane C gradient + Lane F): silent troops in
  // woods/reeds (bake conceal >= 0.28) are hidden beyond their
  // spotting range until they run/gallop, shoot (revealed 6s), or
  // fight. Marching pace stays half-hidden at a longer spotting
  // range, per spec s3.2.
  return (inWoods(u.x, u.z) || concealAt(u.x, u.z) >= 0.28)
    && u.speedNow < 3.2 && !u.engaged
    && G.battleTime - u.lastFiredAt > 6 && u.state !== 'routing';
}

/** Distance (m) at which this unit is spotted in its current ground:
 *  deep oak ~48m, wood edge ~98m, orchard ~117m, marching x1.6,
 *  cavalry/artillery conceal at half effect. See woods.spottingRange. */
export function spottingRangeFor(u: Unit): number {
  return spottingRange(concealAt(u.x, u.z), {
    speed: u.speedNow, mounted: !!u.def.mounted,
    artillery: !!u.def.artillery, loose: u.formation === 'loose',
  });
}

export function visibilityRange(): number {
  if (G.scenario.weather === 'night') return 78;
  if (G.scenario.weather === 'fog') return 105;
  return 900;
}

// Spotting honesty cache (spec s3.5): minimap/render/input all read
// unitVisible per frame; the LOS part recomputes at 4Hz per unit or
// when it has moved >5m, whichever first.
const visibleCache = new WeakMap<Unit,
  { at: number; x: number; z: number; visible: boolean }>();

/** Is this enemy honestly spotted by the player's army (spec s3.5)?
 *  Hidden ambush, ground concealment beyond spotting range, fog/
 *  night visibility cap, and dead ground (no friendly unit within
 *  320m has eye-level LOS over crest/works/canopy) all hide it from
 *  minimap, banners and picking alike. Firing/engaged/routing units
 *  are known. Beyond 320m with no friendly near, army-level
 *  knowledge stands (scripted hidden flags own true ambush). */
export function unitVisible(u: Unit): boolean {
  if (u.side === G.playerSide || G.aiVsAi) return true;
  if (u.hidden && !u.revealed) return false;
  if (u.engaged || u.state === 'routing'
      || G.battleTime - u.lastFiredAt <= 6) return true;
  const hit = visibleCache.get(u);
  if (hit && G.battleTime - hit.at < 0.25
      && Math.hypot(u.x - hit.x, u.z - hit.z) < 5) return hit.visible;
  const friends = G.units
    .filter(f => f.side === G.playerSide && f.state !== 'destroyed'
      && f.state !== 'escaped')
    .map(f => ({ f, d: Math.hypot(f.x - u.x, f.z - u.z) }))
    .sort((a, b) => a.d - b.d);
  let visible = true;
  const nearest = friends[0]?.d ?? Infinity;
  if (isConcealed(u) && nearest >= spottingRangeFor(u)) visible = false;
  else if (nearest > visibilityRange()) visible = false;
  else if (nearest < 320) {
    // Dead ground: visible only if one of the nearest friendly units
    // actually sees it over the crest/through the wood edge.
    const field = terrainField();
    visible = friends.slice(0, 4).some(({ f, d }) => d < 320
      && field.losClear(f.x, f.z, u.x, u.z,
        1.7 + (f.onWall ? WALL_H : 0), 1.7 + (u.onWall ? WALL_H : 0)));
  }
  visibleCache.set(u, { at: G.battleTime, x: u.x, z: u.z, visible });
  return visible;
}

export function formationSlots(u: Unit): { x:number; z:number }[] {
  const aliveCount = aliveMen(u);
  const key = `${aliveCount}|${u.formation}|${u.width}`;
  if (u.slotsCache && u.slotsKey === key) return u.slotsCache;
  const result = computeFormationSlots(u);
  u.slotsCache = result; u.slotsKey = key;
  return result;
}

export function computeFormationSlots(u: Unit): { x:number; z:number }[] {
  const alive = u.men.filter(m => m.alive);
  const n = Math.max(1, alive.length);
  const slots: {x:number;z:number}[] = [];
  const f = u.formation;
  if (u.def.artillery) {
    const guns = ARTILLERY[u.def.artillery].guns;
    const per = Math.ceil(n / guns);
    for (let i = 0; i < n; i++) {
      const gi = Math.min(guns-1, Math.floor(i/per)), k = i - gi*per;
      const gx = (gi - (guns-1)/2) * 9;
      slots.push({ x: gx + (k%3-1)*1.45, z: 2.4 + Math.floor(k/3)*1.35 });
    }
    return slots;
  }
  if (f === 'square' || f === 'schiltron') {
    // Footprint + slot positions fixed from INITIAL strength: corners hold
    // their ground as men fall (gaps open in the hedge, survivors keep
    // their slot index) instead of the square shrinking/respacing and
    // twisting under attack. Slots may outnumber alive men.
    const per = Math.ceil(Math.max(n, u.initial || n)/4);
    const side = Math.max(9, per*0.85);
    for (let i = 0; i < per*4; i++) {
      // t = k/per (not k/(per-1)): each side owns its starting corner and
      // stops short of the next, so no two men spawn coincident on a
      // corner (the duplicated corners fed the separation solver exact
      // overlaps at battle start).
      const s = Math.floor(i/per), k = i - s*per, t = k/per;
      const a = -side/2 + t*side;
      if (s===0) slots.push({x:a,z:-side/2}); else if (s===1) slots.push({x:side/2,z:a});
      else if (s===2) slots.push({x:-a,z:side/2}); else slots.push({x:-side/2,z:-a});
    }
    return slots;
  }
  // Footage gap #10: default line is long and thin. Missile foot (the
  // footage's line infantry, and archers) dresses 2 ranks; melee foot
  // keeps 3 for weight in the push; mounted already 2. Square/schiltron
  // above and shieldwall/testudo (4) are untouched, and charge depth is
  // computed from formation + men in combat, not from these slots.
  const missileFoot = !u.def.mounted && !!u.def.missile &&
    ['musket','rifle1877','arquebus','handgun','bow','compositeBow','crossbow'].includes(u.def.missile);
  let ranks = missileFoot ? 2 : 3, spacing = .82, rankGap = 1.15;
  if (f === 'column') { ranks = Math.ceil(n/6); spacing = .85; }
  else if (f === 'loose') { ranks = 2; spacing = 2.1; rankGap = 2.4; }
  else if (f === 'shieldwall' || f === 'testudo') { ranks = 4; spacing = .72; rankGap = .95; }
  else if (f === 'wedge') { ranks = Math.ceil(Math.sqrt(n*1.6)); spacing = .95; }
  else if (u.def.mounted) { ranks = 2; spacing = 1.7; rankGap = 2.6; }
  if (f !== 'line') {
    const files = f === 'wedge' ? ranks : Math.ceil(n / ranks);
    for (let i = 0; i < n; i++) {
      if (f === 'wedge') {
        let row = 0, rem = i;
        while (rem > row) { rem -= (row+1); row++; }
        slots.push({ x: (rem - row/2) * spacing, z: row * rankGap });
      } else {
        const file = i % files, rank = Math.floor(i / files);
        slots.push({ x: (file - (files-1)/2) * spacing, z: rank * rankGap });
      }
    }
    return slots;
  }
  // --- line: front-loaded ranks, ragged ends after casualties ----------
  // Frontage shrinks at ~half the casualty rate (dressed strength), so a
  // shot-up line keeps most of its front with gaps instead of instantly
  // re-dressing into a shorter perfect rectangle. Rear ranks thin first
  // (men step up), partial ranks spread their gaps, ends come up short.
  // An explicit width drag overrides files exactly as before.
  const dressed = Math.min(u.initial || n, n + Math.round((Math.max(0, (u.initial || n) - n)) * .45));
  const files = u.width > 0
    ? clamp(Math.round(u.width / spacing), 6, 60)
    : Math.max(2, Math.ceil(dressed / ranks));
  const casFrac = u.initial > 0 ? clamp(1 - n / u.initial, 0, 1) : 0;
  const hash = (a: number, b: number) => {
    let h = (u.id * 374761393 + a * 668265263 + b * 2246822519) >>> 0;
    h = (h ^ (h >> 13)) >>> 0; h = Math.imul(h, 1274126177) >>> 0;
    return ((h ^ (h >> 16)) >>> 0) / 4294967295; // 0..1, stable per slot
  };
  let placed = 0;
  for (let rank = 0; placed < n; rank++) {
    const count = Math.min(files, n - placed); // front rank fills first
    for (let k = 0; k < count; k++) {
      // spread a partial rank across the full frontage (gaps between men,
      // ends short); a full rank is simply every file
      const fileF = count >= files ? k : (k + .5) * files / count - .5;
      const endness = files > 1 ? Math.abs(fileF - (files - 1) / 2) / ((files - 1) / 2) : 0;
      // dressing jitter: near-zero at full strength, growing toward the
      // ends as casualties mount; ends also trail slightly rearward.
      // z jitter is capped so the drag preview's rank count (maxZ/1.15)
      // still reads the true rank count.
      const amp = (.03 + casFrac * .42) * (.35 + .65 * endness);
      const jx = (hash(Math.round(fileF), rank) - .5) * amp * 1.1;
      const jz = (hash(rank, Math.round(fileF) + 57) - .5) * amp
        + endness * endness * casFrac * .45;
      slots.push({
        x: (fileF - (files - 1) / 2) * spacing + jx,
        z: rank * rankGap + clamp(jz, -.3, .38),
      });
      placed++;
    }
  }
  return slots;
}

export function slotWorld(u: Unit, s: {x:number;z:number}): {x:number;z:number} {
  const sin = Math.sin(u.facing), cos = Math.cos(u.facing);
  // facing 0 = north (-z); local +x = right (cos, sin), local +z = rear
  // (-sin, cos) - i.e. depth extends BEHIND the centre, front rank
  // (slot z=0) at the centre. The old transform mapped +z along the
  // facing, so every formation's depth dressed AHEAD of its centre
  // toward the enemy while front-rank seek (s.z<.6), banner-back
  // (z=3.2), gun crews (z=2.4) and the slot-assignment inverse all
  // assumed rear-behind: men were assigned rear slots then placed in
  // front, crossing through each other on every reassignment.
  const lx = s.x; let lz = s.z;
  // Slight terrain bend (footage gap #10): a line dressing across a slope
  // is not a ruler-straight rectangle - slots on higher ground sit a
  // little rearward, so the front follows the contour. Done here, not in
  // computeFormationSlots, because slots are cached by strength/formation
  // while the bend must move smoothly with the unit. Line/loose only:
  // square, schiltron, testudo and shieldwall keep their exact depths.
  if (u.formation === 'line' || u.formation === 'loose') {
    const wx = u.x + lx*cos - lz*sin, wz = u.z + lx*sin + lz*cos;
    const hDiff = groundH(wx, wz) - groundH(u.x, u.z);
    lz += clamp(hDiff * .16, -.8, .8);
  }
  return { x: u.x + lx*cos - lz*sin, z: u.z + lx*sin + lz*cos };
}

export function unitWidth(u: Unit): number {
  const slots = formationSlots(u);
  let mx = 4; for (const s of slots) mx = Math.max(mx, Math.abs(s.x)*2);
  return mx;
}

export function createUnits() {
  G.units = []; G.nextUnitId = 1;
  G.initialMen = { a: 0, b: 0 };
  let renderIdx = 0;
  const diffScale = (side: Side) => {
    if (G.aiVsAi || side === G.playerSide) return 1;
    return G.difficulty === 'easy' ? .85 : G.difficulty === 'hard' ? 1.15 : 1;
  };
  for (const spawn of G.scenario.units) {
    const def = UNITS[spawn.def];
    if (!def) continue;
    const scale = (spawn.scale ?? 1) * diffScale(spawn.side);
    const count = Math.max(6, Math.round(def.men * scale));
    const u: Unit = {
      id: G.nextUnitId++, defKey: spawn.def, def, side: spawn.side,
      name: spawn.name || def.name,
      x: spawn.x, z: spawn.z, facing: spawn.facing,
      destX: spawn.x, destZ: spawn.z, hasDest: false, destFacing: null,
      width: 0, formation: spawn.formation || (def.artillery ? 'line' : def.formations[0]),
      men: [], initial: count,
      morale: (def.morale + (traitMods(spawn.side).morale || 0)) * (spawn.side !== G.playerSide && !G.aiVsAi && G.difficulty==='hard' ? 1.12 :
                               spawn.side !== G.playerSide && !G.aiVsAi && G.difficulty==='easy' ? .9 : 1),
      fatigue: 0, state: 'steady', reload: 2 + G.rng()*4,
      ammo: def.missile ? Math.round(WEAPONS[def.missile].ammo * (traitMods(spawn.side).ammoMult || 1)) : def.artillery ? 40 : 0,
      // Run is the player default (Ian): player units spawn running and
      // walk only when deliberately toggled (hud 'run' act / R), persisting
      // per unit across orders until toggled back. Enemy/AI units spawn
      // walking as before; ai.ts sets u.run explicitly per plan, and
      // AI-vs-AI is unchanged (both sides spawn run:false).
      fireAtWill: true, run: !G.aiVsAi && spawn.side === G.playerSide,
      meleeMode: spawn.def.startsWith('dragoon'), order: 'idle', target: null,
      plan: spawn.plan || 'advance', hidden: !!spawn.hidden, revealed: !spawn.hidden,
      tag: spawn.tag || '', recentCas: 0, casAcc: 0, aiTimer: G.rng()*1.2, chargeCd: 0,
      lastFiredAt: -99, speedNow: 0, kills: 0, casualties: 0, artilleryMode: 'round',
      guns: [], banner: null, ring: null, baseRing: null, moraleTimer: G.rng()*.5,
      slotsCache: null, slotsKey: '', formationReadyAt: 0, shattered: false, stillSince: 0, routSince: 0,
      awake: !(G.scenario.id === 'targoviste' && spawn.side === 'b' && spawn.plan !== 'screen'),
      waypoint: null, committed: false, fireQueue: 0, volleyAt: -99, generalDead: false, engaged: false,
      onWall: !!spawn.onWall, ladderT: 0, ladderX: 0, ladderZ: 0, climbed: 0,
      wallSeg: null, wallPath: [], wallBlend: spawn.onWall ? 1 : 0,
      fireDrill: 'volley', autoRetreat: true, feignUntil: 0, feignFromX: 0, feignFromZ: 0,
      dismounted: false, bannerFallen: false, orderDelayUntil: 0,
    };
    for (let i = 0; i < count; i++) {
      u.men.push({ unit: u, x: u.x, y: groundH(u.x,u.z), z: u.z, alive: true, deadT: 0,
        phase: G.rng()*Math.PI*2, slotX: 0, slotZ: 0, flingX:0, flingY:0, flingZ:0, renderIdx: renderIdx++, slotIdx: i });
    }
    const slots = formationSlots(u);
    u.men.forEach((m, i) => {
      const s = slots[i] || {x:0,z:0}; m.slotX = s.x; m.slotZ = s.z;
      const w = slotWorld(u, s); m.x = w.x; m.z = w.z; m.y = groundH(w.x, w.z) + (u.onWall ? WALL_H : 0);
    });
    G.initialMen[spawn.side] += count;
    G.units.push(u);
  }
}

// Per-soldier desync (footage gap #1): each unit's men are split across
// PHASE_GROUPS instanced meshes by phase group; render.ts gives group g the
// pose geometry a g/PHASE_GROUPS cycle fraction ahead of group 0, so no two
// adjacent men share a stride/chop/ramrod phase (chorus-line fix).
export const PHASE_GROUPS = 4;

export interface UnitMesh {
  /** One instanced mesh per phase group; index = phase group. Holds every
   *  man of the unit (dead men still fall in place here for now, see below). */
  aliveIms: THREE.InstancedMesh[];
  /** Per man (index into u.men): his phase group. Fixed at attach time. */
  aliveGroupOf: Uint8Array;
  /** Per man (index into u.men): his instance slot inside aliveIms[group]. */
  aliveIndexOf: Uint16Array;
  /** Last pose key applied by render.ts (`pose:bucket`); '' forces a swap. */
  pose: string;
  kit: Kit;
  /** Dead men in a static baked 'fall' pose: corpses never cycle limb
   *  poses, follow slots, or rotate with the unit (deadFacing frozen). */
  deadIm: THREE.InstancedMesh;
  /** Riderless horse standing frozen at death facing/position (mounted). */
  deadHorseIm: THREE.InstancedMesh | null;
}

/** Assign each man a phase group from his own m.phase, nudged so neighbours
 *  never share a group: the previous man in formation order and the men one
 *  file left / one rank ahead (by initial slot grid) are forbidden, with the
 *  opposite phase (+2) preferred when the man's own phase collides. Groups
 *  are fixed for the battle; a formation change can put same-group men side
 *  by side occasionally, but bob/sway stay per-man so they never lockstep. */
export function assignPhaseGroups(u: Unit): { groupOf: Uint8Array; indexOf: Uint16Array; counts: number[] } {
  const cols = [...new Set(u.men.map(m => Math.round(m.slotX * 100)))].sort((a, b) => a - b);
  const rows = [...new Set(u.men.map(m => Math.round(m.slotZ * 100)))].sort((a, b) => a - b);
  const colOf = new Map(cols.map((v, i) => [v, i])), rowOf = new Map(rows.map((v, i) => [v, i]));
  const grid = new Map<string, number>();
  const groupOf = new Uint8Array(u.men.length), indexOf = new Uint16Array(u.men.length);
  const counts = new Array(PHASE_GROUPS).fill(0);
  let prev = -1;
  u.men.forEach((m, i) => {
    const col = colOf.get(Math.round(m.slotX * 100)) ?? 0;
    const row = rowOf.get(Math.round(m.slotZ * 100)) ?? 0;
    const forbidden = new Set([prev, grid.get(`${col - 1},${row}`) ?? -1, grid.get(`${col},${row - 1}`) ?? -1]);
    const own = Math.floor((((m.phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * PHASE_GROUPS) % PHASE_GROUPS;
    let g = own;
    for (const step of [0, 2, 1, 3]) { g = (own + step) % PHASE_GROUPS; if (!forbidden.has(g)) break; }
    groupOf[i] = g; indexOf[i] = counts[g]++; prev = g;
    grid.set(`${col},${row}`, g);
  });
  return { groupOf, indexOf, counts };
}

const _horseGeoCache = new Map<string, THREE.BufferGeometry>();
/** Standing horse with no rider (soldierGeometry's mounted rig always seats one). */
function riderlessHorseGeometry(kit: Kit): THREE.BufferGeometry {
  let geo = _horseGeoCache.get(kit.id);
  if (!geo) {
    const h = buildHorse(kit, { rider: false, seed: 3 }); // seed matches soldierGeometry
    h.setGait('stand');
    geo = flattenGroup(h.group);
    _horseGeoCache.set(kit.id, geo);
  }
  return geo;
}

export function kitFor(u: Unit): Kit {
  const byId: Record<string,string> = {
    legionary:'legionary', romanGeneral:'trajan', falxman:'falxman', dacianArcher:'dacianArcher',
    wallachianInf:'wallachian', wallachianArcher:'wallachianArcher', knight:'knight',
    janissary:'janissary', janissaryBow:'janissary', sipahi:'sipahi', boyarCavalry:'boyar',
    lineInfRed:'lineRed', lineInfBlue:'lineBlue', grenadierRed:'grenadier', grenadierBlue:'grenadier',
    hussarRed:'hussar', hussarBlue:'hussar', heavyCavRed:'cuirassier', heavyCavBlue:'cuirassier',
    romanianInf1877:'romanian1877', ottomanInf1877:'ottoman1877',
  };
  const known = KIT_BY_ID[byId[u.defKey] || ''];
  if (known && !!known.mounted === !!u.def.mounted) return known;
  const d = u.def;
  const hatMap: Record<string, Kit['hat']> = { helmet:'greatHelm', shako:'shako', turban:'turban',
    cap:'cap', furcap:'furCap', tricorn:'tricorn', hood:'hood', janissary:'janissary', none:'cap' };
  const wepMap: Record<string, Kit['weapon']> = { spear:'spear', sword:'sword', falx:'falx', bow:'bow',
    crossbow:'crossbow', musket:'musket', rifle:'rifle', lance:'lance', axe:'axe', club:'axe', handgun:'handgun' };
  return {
    id: u.defKey, name: d.name, era: '', coat: d.coat, facings: d.shieldColor, legs: d.legs,
    hat: hatMap[d.hat] || 'cap', hatColor: d.hatColor,
    armor: d.armor > .65 ? 'plate' : d.armor > .4 ? 'mail' : d.armor > .15 ? 'coat' : 'none',
    shield: d.shieldType, shieldColor: d.shieldColor, weapon: wepMap[d.weapon] || 'sword',
    crossbelt: !!d.missile && (d.missile === 'musket' || d.missile === 'rifle1877'),
    mounted: !!d.mounted, horse: d.horseColor ?? 0x6b4a2e, commander: !!d.general,
    note: '',
  };
}

export function poseFor(u: Unit): Pose {
  if (u.state === 'routing') return u.def.mounted ? 'charge' : 'rout';
  if (u.engaged) return u.def.mounted ? 'charge'
    : (u.def.weapon === 'sword' && u.def.shieldType !== 'none') ? 'thrust' : 'melee';
  if (u.speedNow > .4) return u.def.mounted ? (u.speedNow > 3.4 ? 'charge' : 'march') : 'march';
  if (u.def.missile && G.battleTime - u.volleyAt < .45) return 'fire';
  if (u.def.missile && u.reload < 1.2 && u.fireAtWill && u.ammo > 0) return 'aim';
  if (u.def.missile && G.battleTime - u.volleyAt < 6) return 'reload';
  return u.def.mounted ? 'seated' : 'stand';
}

export function attachUnitVisuals(group: THREE.Group) {
  const col = new THREE.Color(), col2 = new THREE.Color();
  G.unitMeshes.clear();
  for (const u of G.units) {
    const kit = kitFor(u);
    const pose = poseFor(u);
    const { groupOf, indexOf, counts } = assignPhaseGroups(u);
    const aliveIms: THREE.InstancedMesh[] = [];
    for (let g = 0; g < PHASE_GROUPS; g++) {
      const im2 = new THREE.InstancedMesh(
        soldierGeometry(kit, pose, g / PHASE_GROUPS), ARTMAT.vc, Math.max(1, counts[g]));
      im2.count = counts[g];
      im2.castShadow = G.quality === 'high'; im2.frustumCulled = false;
      im2.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(im2);
      aliveIms.push(im2);
    }
    // Dead men: static 'fall' pose geometry, never swapped with unit pose.
    // mounted:false so a dead rider is a fallen body, not horse+rider; the
    // horse is the separate riderless mesh below. (soldierGeometry caches by
    // kit.id+pose and only this call site asks for 'fall', so no collision
    // with the mounted rig.)
    const deadIm = new THREE.InstancedMesh(
      soldierGeometry({ ...kit, mounted: false }, 'fall'), ARTMAT.vc, u.men.length);
    deadIm.castShadow = G.quality === 'high'; deadIm.frustumCulled = false;
    deadIm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const deadHorseIm = kit.mounted
      ? new THREE.InstancedMesh(riderlessHorseGeometry(kit), ARTMAT.vc, u.men.length)
      : null;
    if (deadHorseIm) {
      deadHorseIm.castShadow = G.quality === 'high'; deadHorseIm.frustumCulled = false;
      deadHorseIm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    const tint = new THREE.Color();
    u.men.forEach((m, i) => {
      const v = .88 + G.rng()*.24; tint.setRGB(v,v,v);
      aliveIms[groupOf[i]].setColorAt(indexOf[i], tint);
      deadIm.setColorAt(i, tint); deadHorseIm?.setColorAt(i, tint);
      deadIm.setMatrixAt(i, ZERO_MAT); deadHorseIm?.setMatrixAt(i, ZERO_MAT);
    });
    for (const im2 of aliveIms) if (im2.instanceColor) im2.instanceColor.needsUpdate = true;
    if (deadIm.instanceColor) deadIm.instanceColor.needsUpdate = true;
    if (deadHorseIm?.instanceColor) deadHorseIm.instanceColor.needsUpdate = true;
    group.add(deadIm); if (deadHorseIm) group.add(deadHorseIm);
    G.unitMeshes.set(u.id, { aliveIms, aliveGroupOf: groupOf, aliveIndexOf: indexOf, deadIm, deadHorseIm, pose: '', kit });
  }
  for (const k in G.parts) G.parts[k].visible = false; // Path A replaces part instancing
  const total = G.units.reduce((s,u)=>s+u.men.length,0);
  for (const k in G.parts) for (let i=0;i<total;i++) G.parts[k].setMatrixAt(i, ZERO_MAT);
  const used = new Set<string>(['torso','head','legL','legR','armL','armR']);
  for (const u of G.units) {
    used.add('hat_'+u.def.hat); used.add('shield_'+u.def.shieldType); used.add('wep_'+u.def.weapon);
    if (u.def.mounted) { used.add('horseBody'); used.add('horseNeck'); used.add('horseLegF'); used.add('horseLegB'); used.add('saddle'); }
  }
  G.usedPartKeys = [...used].filter(k => G.parts[k]);
  for (const u of G.units) {
    if (u.def.artillery) {
      const art = ARTILLERY[u.def.artillery];
      for (let i = 0; i < art.guns; i++) {
        const gun = buildGun(u.def.artillery);
        u.guns.push(gun); group.add(gun.group);
      }
    }
    u.banner = buildBanner(u); group.add(u.banner);
    const ring = new THREE.Mesh(new THREE.RingGeometry(.84, 1, 48),
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI/2; ring.visible = false;
    u.ring = ring; group.add(ring);
    // own-unit base marker: subtle faction ring under every player unit
    const base = new THREE.Mesh(new THREE.RingGeometry(.94, 1, 48),
      new THREE.MeshBasicMaterial({ color: u.side === G.playerSide ? 0xff6a4a : 0x4a79c4,
        transparent: true, opacity: .4, side: THREE.DoubleSide, depthWrite: false }));
    base.rotation.x = -Math.PI/2; base.visible = false;
    u.baseRing = base; group.add(base);
    // instance colors
    for (const m of u.men) {
      const i = m.renderIdx, v = .9 + G.rng()*.2;
      col.set(u.def.coat).multiplyScalar(v); G.parts.torso.setColorAt(i, col);
      G.parts.armL.setColorAt(i, col); G.parts.armR.setColorAt(i, col); G.parts.saddle.setColorAt(i, col);
      col.set(u.def.legs).multiplyScalar(v); G.parts.legL.setColorAt(i, col); G.parts.legR.setColorAt(i, col);
      col.setHSL(.07, .42, .5 + G.rng()*.22); G.parts.head.setColorAt(i, col);
      col.set(u.def.hatColor).multiplyScalar(v);
      for (const k in G.parts) if (k.startsWith('hat_')) G.parts[k].setColorAt(i, col);
      col.set(u.def.shieldColor).multiplyScalar(.92+G.rng()*.16);
      for (const k in G.parts) if (k.startsWith('shield_')) G.parts[k].setColorAt(i, col);
      col.set(u.def.horseColor ?? 0x6b4a2e).multiplyScalar(.82+G.rng()*.4);
      G.parts.horseBody.setColorAt(i, col); G.parts.horseNeck.setColorAt(i, col);
      col2.copy(col).multiplyScalar(.8);
      G.parts.horseLegF.setColorAt(i, col2); G.parts.horseLegB.setColorAt(i, col2);
    }
  }
  for (const k in G.parts) if (G.parts[k].instanceColor) G.parts[k].instanceColor!.needsUpdate = true;
}
