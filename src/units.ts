// units.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { buildHorse, flattenGroup, soldierGeometry, type Pose } from './art/art';
import { MAT as ARTMAT } from './art/geo';
import { dressMaterial, lookOf } from './art/woodland-dress';
import { kitFromUnitDef, type Kit } from './art/kits';
import { G, angDiff, clamp, traitMods, type Soldier, type Unit } from './core';
import { UNITS } from './data/units/index';
import { ARTILLERY, WEAPONS } from './data/weapons/index';
import { ZERO_MAT } from './render';
import { type Side } from './data/types';
import { buildBanner, buildGun } from './scene';
import { WALL_H } from './sim';
import { concealAt, groundH, inWoods, terrainField } from './terrain';
import { TREE_SIGHT, spottingRange } from './woods';
import { PARAPET, VIS, firingRevealS, firingStepUp, ghostAlpha, newVisState, rangeThreshold, updateVisibility, type VisEvidence, type VisState } from './visibility';
import * as THREE from 'three';

export function aliveMen(u: Unit): number { let n = 0; for (const m of u.men) if (m.alive) n++; return n; }

// ============================================================ troop density
// Ian: more troops per unit if performance permits. G.menScale (1 / 1.5 / 2)
// multiplies every unit's men at creation, preserving army ratios. The
// footprint decision is DEEP, not wide and not denser:
//  - Wide (files x scale, ranks fixed) doubles frontage: authored
//    deployments space units 18-24m apart with 16-31m widths already, so
//    2x-wide lines spawn interpenetrating their neighbours, friendly
//    avoidance (minD from unitWidth) churns, and flank/wrap geometry
//    (wrap target capped at 14m, edge-contact heuristic capped at 26m
//    width) stops meaning what balance tuned it to mean.
//  - Denser (same footprint, spacing /sqrt(scale)) puts foot spacing
//    0.58m inside the 0.68m body diameter: constant solver pressure,
//    interpenetration, and missile target density (geometric shot
//    resolution) all rise; separation neighbour count rises with it.
//  - Deep (ranks x scale, files ~unchanged) preserves frontage exactly:
//    deployment spacing, friendly minD, contact edge, charge lane width
//    and missile target width are all as authored. Depth extends
//    rearward from the front rank (slot z), so the front rank stands
//    where it always stood. Cost: melee contact men (front 1-2 ranks)
//    do not scale, so melee casualty FRACTION rate falls as scale rises
//    while missile/charge fraction rates are preserved (shooters and
//    charge momentum scale with men). Measured in
//    docs/changelog/troop-density.md; combat ranks (ballistics
//    formationRanks) deliberately stay at base depth so charge-depth /
//    push factors do not silently rebalance foot vs cavalry - the
//    multiplier is a representation scale, not a depth order. A player
//    width-drag still deepens for real (files from width, ranks follow).
// Square/schiltron split the difference (side x sqrt, spacing /sqrt):
// perimeter spacing 0.85m cannot halve inside the body diameter, and a
// 2x-side square is a 4x-area obstacle balance never tuned. Column
// (6 files fixed), wedge (sqrt ranks) and artillery crews (3-wide grid
// per gun) already deepen/sqrt-scale with men and need no change.
// Artillery crews and generals' retinues scale fully: guns are fixed,
// but an unscaled crew dies fractionally scale-times faster under
// scaled missile fire and the battery silences early; an unscaled
// retinue shrinks relative to every cavalry unit around it.
// ?menfp=wide|sqrt exists only so the bench harness can measure the
// rejected footprints in the same build; shipped behaviour is deep.
// === PURE TROOP DENSITY BEGIN ===
// Extracted and unit-tested by tests/troop-density.test.mjs (this file
// imports three/scene, so node cannot import it whole). Keep this block
// dependency-free.
export type MenFootprint = 'deep' | 'wide' | 'sqrt';
/** Only 1 / 1.5 / 2 are legal settings; anything else is standard. */
export function normalizeMenScale(v: number): number {
  return v === 1.5 || v === 2 ? v : 1;
}
/** Men a unit fields: authored def x spawn scale x difficulty x density. */
export function menCountFor(defMen: number, spawnScale: number,
                            diffScale: number, menScale: number): number {
  return Math.max(6, Math.round(defMen * spawnScale * diffScale
    * normalizeMenScale(menScale)));
}
/** Rank-count multiplier: deep scales ranks with men (frontage fixed),
 *  wide keeps ranks (frontage scales), sqrt splits both. */
export function rankScaleFor(menScale: number, fp: MenFootprint): number {
  const s = normalizeMenScale(menScale);
  return fp === 'wide' ? 1 : fp === 'sqrt' ? Math.sqrt(s) : s;
}
export function scaledRanksFor(base: number, menScale: number,
                               fp: MenFootprint): number {
  return Math.max(base, Math.round(base * rankScaleFor(menScale, fp)));
}
/** Square/schiltron side: perimeter men `per` a side at 0.85m spacing,
 *  spacing tightened by sqrt(scale) so side grows only sqrt(scale). */
export function squareSideFor(per: number, menScale: number): number {
  return Math.max(9, per * 0.85 / Math.sqrt(normalizeMenScale(menScale)));
}
// === PURE TROOP DENSITY END ===
let battleMenScale = 1;
let battleMenFootprint: MenFootprint = 'deep';
let menFootprintOverride: MenFootprint | null = null;
/** Bench/QA only (debug.setMenFootprint): force the footprint variant
 *  for the next battle so the harness can measure wide/sqrt without a
 *  page reload per config. Null = shipped deep (or ?menfp=). */
export function setMenFootprintOverride(fp: MenFootprint | null) {
  menFootprintOverride = fp;
}
/** Multiplier the current battle was created with (snapshot). */
export function activeMenScale(): number { return battleMenScale; }
function scaledRanks(base: number): number {
  return scaledRanksFor(base, battleMenScale, battleMenFootprint);
}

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

/** Trees between two regiments hide them from each other, whatever ground
 *  either stands on: a man on a forest road is not seen by someone deep in
 *  the wood beside it, and firing does not make trees transparent.
 *
 *  Remembered per pair of 2m squares, and worked out from those squares, not
 *  from the exact positions. So the answer never depends on who asked first,
 *  and drawing the screen cannot change a battle. slack above 1 sees a
 *  little deeper: the player's view uses it so a regiment does not blink. */
const treeMemo = new WeakMap<object, { any: boolean; seen: Map<number, number> }>();
export function treesHide(a: { x: number; z: number }, b: { x: number; z: number }, slack = 1): boolean {
  const field = terrainField();
  let memo = treeMemo.get(field);
  if (!memo) {
    memo = { any: field.canopy.some(c => c > .05), seen: new Map() };
    treeMemo.set(field, memo);
  }
  if (!memo.any) return false;
  const q = (p: { x: number; z: number }) =>
    (Math.round(p.x / 2) + 2048) * 4096 + Math.round(p.z / 2) + 2048;
  const qa = q(a), qb = q(b), lo = Math.min(qa, qb), hi = Math.max(qa, qb);
  const key = lo * 16777216 + hi;
  const known = memo.seen.get(key);
  if (known !== undefined) return known > TREE_SIGHT * slack;
  const at = (k: number): [number, number] => [(Math.floor(k / 4096) - 2048) * 2, (k % 4096 - 2048) * 2];
  const screen = field.treeScreen(...at(lo), ...at(hi));
  if (memo.seen.size > 60000) memo.seen.clear();
  memo.seen.set(key, screen);
  return screen > TREE_SIGHT * slack;
}

/** The one rule for "u does not know where e is", for choosing targets and
 *  for the computer's plans: a quiet unit in cover beyond its spotting range,
 *  or too many trees between them. d is the distance between them. */
export function unseenBy(u: Unit, e: Unit, d: number): boolean {
  return (isConcealed(e) && d > spottingRangeFor(e)) || treesHide(u, e);
}

export function visibilityRange(): number {
  if (G.scenario.weather === 'night') return 78;
  if (G.scenario.weather === 'fog') return 105;
  return 900;
}

// Spotting honesty cache (spec s3.5): minimap/render/input all read
// unitVisible per frame; the LOS part recomputes at 4Hz per unit or
// when it has moved >5m, whichever first. The binary evidence feeds a
// per-unit hysteresis tracker (visibility.ts): enter/exit thresholds,
// confirm + minimum dwells, and a fading last-known ghost instead of
// popping - Plevna redoubt garrisons sat on every threshold at once
// (LOS over the crest, rifle reload 7.5s vs the old 6s firing reveal).
const visibleCache = new WeakMap<Unit, { at: number; x: number; z: number }>();
const visStates = new WeakMap<Unit, VisState>();
function visState(u: Unit): VisState {
  let st = visStates.get(u);
  if (!st) { st = newVisState(); visStates.set(u, st); }
  return st;
}

/** Seconds this unit stays revealed after firing (muzzle/smoke):
 *  derived from weapon reload so continuous fire never flickers
 *  between volleys, capped so a silent unit is lost again. */
export function firingRevealFor(u: Unit): number {
  const reload = u.def.missile ? WEAPONS[u.def.missile].reload
    : u.def.artillery ? ARTILLERY[u.def.artillery].reload : undefined;
  return firingRevealS(reload);
}

/** Centre inside a live trench/redoubt work (rot-aware). */
export function inParapetWorks(u: Unit): boolean {
  for (const f of G.features) {
    if (f.destroyed) continue;
    const d = f.def;
    if (d.kind !== 'trench' && d.kind !== 'redoubt') continue;
    const rot = d.rot || 0;
    const dx = u.x - d.x, dz = u.z - d.z;
    const lx = dx * Math.cos(-rot) - dz * Math.sin(-rot);
    const lz = dx * Math.sin(-rot) + dz * Math.cos(-rot);
    if (Math.abs(lx) < d.w / 2 + 2 && Math.abs(lz) < d.d / 2 + 2) return true;
  }
  return false;
}

/** Up on the firing step, exposed over the parapet (visibility.ts
 *  PARAPET): can shoot over the crest and be seen over it. Ducked
 *  defenders (reloading/hold-fire, stationary) are behind the
 *  parapet: hidden, and flat fire neither leaves nor reaches them. */
function onFiringStepIn(u: Unit, inWorks: boolean): boolean {
  return firingStepUp({
    inWorks, missile: !!u.def.missile,
    mounted: !!u.def.mounted, artillery: !!u.def.artillery,
    speed: u.speedNow, reload: u.reload,
    sinceFired: G.battleTime - u.lastFiredAt,
    engaged: u.engaged, fireAtWill: u.fireAtWill, ammo: u.ammo,
  });
}
export function onFiringStep(u: Unit): boolean {
  return onFiringStepIn(u, inParapetWorks(u));
}

/** Ducked behind a parapet: stationary foot in a work, not on the
 *  step, not in melee/rout. Mounted/artillery show over works and
 *  never duck; troops moving through a work are exposed crossing it,
 *  not hidden/immune mid-stride (tracker dwells absorb slot shuffles). */
export function duckedBehindParapet(u: Unit): boolean {
  return !u.onWall && !u.def.mounted && !u.def.artillery
    && !u.engaged && u.state !== 'routing' && u.speedNow < 0.8
    && inParapetWorks(u) && !onFiringStep(u);
}

/** Eye/target sight height for LOS + exposure, shared by spotting
 *  (unitVisible) and shooting (combat coverDetailFor) so the two can
 *  never disagree about the parapet: wall walk and firing step raise
 *  it, ducking behind the parapet lowers it. Works membership is
 *  computed once: cover reads call this per shooter/target pair. */
export function sightHeightFor(u: Unit, base: number): number {
  // Manning a work: stand height is worksH (earthwork firing step
  // stepH, wall walk WALL_H); eye 2.0 over the stand surface clears
  // the crest (earthworks.ts profile), hysteresis base may raise it.
  if (u.onWall) return Math.max(base, 2.0) + (u.worksH || WALL_H);
  if (!inParapetWorks(u)) return base;
  if (onFiringStepIn(u, true)) return base + PARAPET.stepHeightM;
  if (!u.def.mounted && !u.def.artillery && !u.engaged
      && u.state !== 'routing' && u.speedNow < 0.8) {
    return PARAPET.duckedHeightM;
  }
  return base;
}

/** Is this enemy honestly spotted by the player's army (spec s3.5)?
 *  Hidden ambush, ground concealment beyond spotting range, fog/
 *  night visibility cap, and dead ground (no friendly unit within
 *  ~320m has eye-level LOS over crest/works/canopy) all hide it from
 *  minimap, banners and picking alike. Firing (bounded reveal),
 *  engaged, routing and close-range units are always known; observer
 *  mode sees everything. Beyond ~320m with no friendly near, army-
 *  level knowledge stands (scripted hidden flags own true ambush).
 *  Thresholds are phase-dependent (enter stricter than exit) and the
 *  tracker dwells/ghost in visibility.ts keep a unit on a threshold
 *  from toggling: lost units fade as a last-known marker (unitGhost)
 *  at the frozen last-seen position, never tracking unseen. */
export function unitVisible(u: Unit): boolean {
  const now = G.battleTime;
  if (u.side === G.playerSide || G.aiVsAi) {
    // Known to the viewer: keep the tracker warm so taking control
    // (observer -> player) does not blink the whole enemy army.
    updateVisibility(visState(u), now, 'strong', u.x, u.z);
    return true;
  }
  if (u.hidden && !u.revealed) { visStates.delete(u); return false; }
  const st = visState(u);
  // Firing reveal does not render men through a parapet they have
  // ducked behind to reload: the ghost marker carries last-known.
  const ducked = duckedBehindParapet(u);
  const strongNow = u.engaged || u.state === 'routing'
    || (!ducked && now - u.lastFiredAt <= firingRevealFor(u));
  if (strongNow) {
    updateVisibility(st, now, 'strong', u.x, u.z);
    return true;
  }
  // Deployment phase: battleTime is frozen at 0, so the tracker's
  // confirm dwell (0.6s of battle time) could never elapse and every
  // enemy unit stayed invisible for the whole deployment - Ian at
  // Agincourt could not see the French army he was deploying against.
  // The armies deploy in sight of each other (the AI's works are
  // explicitly visible), so weak evidence confirms at once here;
  // scripted-hidden and genuinely concealed/dead-ground units
  // (evidence 'none') stay hidden, ambush included. The 4Hz cache
  // also keys on frozen battleTime, so it must not short-circuit.
  const deploying = G.phase === 'deployment';
  // Agincourt's two mounted horns are drawn up in plain view at the
  // wood edges, but the west rect sits 4m further in than the east one,
  // so only Rambures counted as in woods and vanished (Ian: show both).
  // Deployment view only: isConcealed is untouched, so AI targeting,
  // shooting and battle-time spotting keep the ordinary woods rule.
  if (deploying && u.tag?.startsWith('agincourt-horn-')) {
    updateVisibility(st, now, 'strong', u.x, u.z);
    return true;
  }
  const hit = visibleCache.get(u);
  if (!deploying && hit && now - hit.at < 0.25
      && Math.hypot(u.x - hit.x, u.z - hit.z) < 5) return st.phase === 'visible';
  const friends = G.units
    .filter(f => f.side === G.playerSide && f.state !== 'destroyed'
      && f.state !== 'escaped')
    .map(f => ({ f, d: Math.hypot(f.x - u.x, f.z - u.z) }))
    .sort((a, b) => a.d - b.d);
  const nearest = friends[0]?.d ?? Infinity;
  const wasVisible = st.phase === 'visible';
  let evidence: VisEvidence = 'weak';
  // What our men can shoot at, the player can see: the same rule for
  // both, or they would fire on an empty-looking wood.
  const field = terrainField();
  const h = wasVisible ? 2.2 : 1.7;
  const sees = (f: Unit) => !treesHide(f, u, wasVisible ? VIS.exitMult : 1)
    && field.losClear(f.x, f.z, u.x, u.z,
      sightHeightFor(f, h), sightHeightFor(u, h), { canopyBlock: Infinity });
  const inShot = friends.slice(0, 4).some(({ f, d }) => !unseenBy(f, u, d) && sees(f));
  if (nearest <= (wasVisible ? VIS.closeExitM : VIS.closeEnterM)) {
    evidence = 'strong'; // melee/close range: always visible
  } else if (ducked) {
    evidence = 'none'; // behind the parapet: hidden at any range
  } else if (!inShot && isConcealed(u)
      && nearest >= rangeThreshold(spottingRangeFor(u), wasVisible)) {
    evidence = 'none';
  } else if (nearest > rangeThreshold(visibilityRange(), wasVisible)) {
    evidence = 'none';
  } else if (nearest < (wasVisible ? 300 : 340)) {
    // Dead ground: visible only if one of the nearest friendly units
    // actually sees it over the crest and through the trees. Gate and
    // eye height both carry hysteresis: stricter to spot, easier to
    // keep, so a crest-line unit does not toggle as attackers move.
    const seen = friends.slice(0, 4).some(({ f, d }) => d < 340 && sees(f));
    evidence = seen ? 'weak' : 'none';
  }
  if (deploying && evidence === 'weak') evidence = 'strong';
  updateVisibility(st, now, evidence, u.x, u.z);
  visibleCache.set(u, { at: now, x: u.x, z: u.z });
  return st.phase === 'visible';
}

/** Last-known ghost marker for a recently lost enemy, or null.
 *  Position is frozen where it was last actually seen and alpha
 *  fades to zero over VIS.ghostS - a memory, not x-ray vision. */
export function unitGhost(u: Unit): { x: number; z: number; alpha: number } | null {
  if (u.side === G.playerSide || G.aiVsAi) return null;
  if (u.hidden && !u.revealed) return null;
  if (u.state === 'destroyed' || u.state === 'escaped') return null;
  const st = visStates.get(u);
  if (!st) return null;
  const alpha = ghostAlpha(st, G.battleTime);
  return alpha === null ? null : { x: st.lastX, z: st.lastZ, alpha };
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
  if (f === 'schiltron') {
    // Filled block, not a hollow ring (Ian, Dec 24: the ring read as an
    // empty square with a spear fence). A schiltron is a dense mass:
    // every man stands in the grid, outer ranks level pikes outward
    // (poseFor 'point' + radial soldierFacing), inner ranks' points
    // layer over the men in front. Slots fixed from INITIAL strength
    // like the square below: gaps open as men fall, survivors keep
    // their slot instead of the block shrinking under attack. Spacing
    // 1.35m keeps the 90-man block ~12m across (ring was ~19.5m of
    // mostly air); menScale grows cols/rows, so side grows sqrt(scale)
    // at constant spacing, same law as the square.
    const total = Math.max(n, u.initial || n);
    const cols = Math.ceil(Math.sqrt(total));
    const rows = Math.ceil(total / cols);
    const spacing = 1.35;
    for (let i = 0; i < total; i++) {
      const col = i % cols, row = Math.floor(i / cols);
      slots.push({ x: (col - (cols - 1) / 2) * spacing,
                   z: (row - (rows - 1) / 2) * spacing });
    }
    return slots;
  }
  if (f === 'square') {
    // Footprint + slot positions fixed from INITIAL strength: corners hold
    // their ground as men fall (gaps open in the hedge, survivors keep
    // their slot index) instead of the square shrinking/respacing and
    // twisting under attack. Slots may outnumber alive men.
    const per = Math.ceil(Math.max(n, u.initial || n)/4);
    // Density: side x sqrt(scale), spacing /sqrt(scale) (see header).
    const side = squareSideFor(per, battleMenScale);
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
    ['musket','rifle1877','arquebus','handgun','bow','compositeBow','crossbow'].includes(WEAPONS[u.def.missile]?.like ?? u.def.missile);
  let ranks = scaledRanks(missileFoot ? 2 : 3), spacing = .82, rankGap = 1.15;
  // Pike line: 4 dressed ranks (deep-scaled with troop density),
  // tighter files, points of ranks 1-4 presented (ballistics
  // PIKE_POINT_RANKS / formationRanks mirror at base depth).
  if (f === 'line' && u.def.weapon === 'pike' && !u.def.mounted) {
    ranks = scaledRanks(4); spacing = .78; rankGap = 1.0;
  }
  if (f === 'column') { ranks = Math.ceil(n/6); spacing = .85; }
  else if (f === 'loose') { ranks = scaledRanks(2); spacing = 2.1; rankGap = 2.4; }
  else if (f === 'shieldwall' || f === 'testudo') { ranks = scaledRanks(4); spacing = .72; rankGap = .95; }
  else if (f === 'wedge') { ranks = Math.ceil(Math.sqrt(n*1.6)); spacing = .95; }
  else if (u.def.mounted) { ranks = scaledRanks(2); spacing = 1.7; rankGap = 2.6; }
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

// Width cached by slots-array identity: formationSlots returns the
// same cached array until strength/formation/width changes, and
// unitWidth is called per melee pair / movement tick.
const unitWidthCache = new WeakMap<{ x:number; z:number }[], number>();
// ---- per-face perimeter facing (square / schiltron) ---------------------
// Ian screenshot: a formed square with every model, musket and shield
// pointing the unit's way, rear face included. The unit facing is only
// the formation's reference direction; a man on the perimeter faces OUT
// of his own face. Square: face normal per side, corner men diagonal
// (45 degrees, covering both faces). Schiltron: radial, each man along
// centre->slot, so the ring reads as a ring not four dressed lines.
// Local slot axes: +x right, +z rear, front face at z<0 (slotWorld), so
// a local outward bearing is atan2(lx, -lz) and world facing is simply
// u.facing + that bearing (facing 0 = north/-z, vector (sin f, -cos f)).
/** Foot trained to fight in loose order with guns, in any army. */
export const isLightGunFoot = (u: Unit): boolean => u.def.formations[0] === 'loose'
  && !!u.def.missile && WEAPONS[u.def.missile].smoke > 0 && !u.def.mounted && !u.def.artillery;

/** Share of shots that miss light foot who kneel and crouch, instead of the
 *  22% of plain loose order: about one hit in ten fewer (Ian, 31 Dec 2026). */
export const KNEEL_COVER = .3;

/** Standing still in loose order and not fighting hand to hand: they get low. */
export const keepsLow = (u: Unit): boolean => isLightGunFoot(u) && u.formation === 'loose'
  && u.state !== 'routing' && !u.engaged && u.speedNow <= .6;

export function isPerimeterFormation(formation: string): boolean {
  return formation === 'square' || formation === 'schiltron';
}

export function perimeterFacing(
    u: Pick<Unit, 'formation' | 'facing'>,
    slot: { x: number; z: number }): number | null {
  if (!isPerimeterFormation(u.formation)) return null;
  const ax = Math.abs(slot.x), az = Math.abs(slot.z);
  if (ax < 1e-6 && az < 1e-6) return u.facing; // centre: no outward
  let local: number;
  if (u.formation === 'schiltron') {
    local = Math.atan2(slot.x, -slot.z); // radial
  } else if (Math.abs(ax - az) <= .35 && Math.min(ax, az) > 1) {
    // Corner slot (both coords at the half-side; the next man along a
    // face is a full slot spacing, >=.85m, away from equality): diagonal.
    local = Math.atan2(slot.x, -slot.z);
  } else if (az >= ax) {
    local = slot.z < 0 ? 0 : Math.PI; // front / rear face normal
  } else {
    local = slot.x > 0 ? Math.PI / 2 : -Math.PI / 2; // right / left face
  }
  return u.facing + local;
}

/** The direction this man himself faces: outward on a square/schiltron
 *  perimeter, the unit facing everywhere else (and once routing, when
 *  the perimeter has dissolved and every man runs the unit's way). */
export function soldierFacing(u: Unit, m: Soldier): number {
  if (u.state === 'routing') return u.facing;
  return perimeterFacing(u, { x: m.slotX, z: m.slotZ }) ?? u.facing;
}

/** Alive men whose own face can bear on `bearing` (dot of his outward
 *  facing with the bearing direction above minDot): the firing face of
 *  a square (corners included, dot .71), the bearing sector of a
 *  schiltron ring. Non-perimeter formations return every alive man. */
export function faceMenToward(u: Unit, bearing: number, minDot = .35): Soldier[] {
  const alive = u.men.filter(m => m.alive);
  if (!isPerimeterFormation(u.formation) || u.state === 'routing') return alive;
  const bx = Math.sin(bearing), bz = -Math.cos(bearing);
  return alive.filter(m => {
    const f = soldierFacing(u, m);
    return Math.sin(f) * bx - Math.cos(f) * bz > minDot;
  });
}

/** Bounded turn toward a target facing: formation transitions rotate
 *  each man to his new face over ~1s instead of snapping (or twisting
 *  through the long way round), and an idle man's target never moves,
 *  so his facing is bit-stable frame to frame. */
export function turnManFacingToward(current: number, target: number, maxStep: number): number {
  return current + clamp(angDiff(target, current), -Math.abs(maxStep), Math.abs(maxStep));
}

export function unitWidth(u: Unit): number {
  const slots = formationSlots(u);
  let mx = unitWidthCache.get(slots);
  if (mx === undefined) {
    mx = 4; for (const s of slots) mx = Math.max(mx, Math.abs(s.x)*2);
    unitWidthCache.set(slots, mx);
  }
  return mx;
}

export function createUnits() {
  // Snapshot the density setting for this battle: slots read the
  // snapshot, so toggling the setting mid-battle cannot reshape units
  // already on the field; it applies to the next battle.
  battleMenScale = normalizeMenScale(G.menScale);
  const fp = new URLSearchParams(location.search).get('menfp');
  battleMenFootprint = menFootprintOverride
    ?? (fp === 'wide' || fp === 'sqrt' ? fp : 'deep');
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
    // Troop density multiplies on top of authored spawn scale and
    // difficulty scale, both sides alike (ratios preserved). Custom
    // battle size 'large' (spawn scale 1.5) stacks with it by design:
    // that is the player's explicit biggest-battle choice.
    const count = menCountFor(def.men, spawn.scale ?? 1,
      diffScale(spawn.side), battleMenScale);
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
      meleeMode: spawn.def.startsWith('dragoon') || def.missile === 'carbine', order: 'idle', target: null,
      plan: spawn.plan || 'advance', hidden: !!spawn.hidden, revealed: !spawn.hidden,
      tag: spawn.tag || '', recentCas: 0, casAcc: 0, aiTimer: G.rng()*1.2, chargeCd: 0,
      lastFiredAt: -99, speedNow: 0, kills: 0, casualties: 0, artilleryMode: 'round',
      guns: [], banner: null, ring: null, baseRing: null, moraleTimer: G.rng()*.5,
      slotsCache: null, slotsKey: '', formationReadyAt: 0, shattered: false, stillSince: 0, routSince: 0,
      awake: !(G.scenario.id === 'targoviste' && spawn.side === 'b' && spawn.plan !== 'screen'),
      waypoint: null, committed: false, fireQueue: 0, volleyAt: -99, generalDead: false, engaged: false,
      onWall: !!spawn.onWall, ladderT: 0, ladderX: 0, ladderZ: 0, climbed: 0,
      wallSeg: null, wallPath: [], wallBlend: spawn.onWall ? 1 : 0, worksH: spawn.onWall ? WALL_H : 0,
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
      const w = slotWorld(u, s); m.x = w.x; m.z = w.z; m.y = groundH(w.x, w.z) + u.worksH;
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
  // Mapping + synthetic fallback live in art/kits.ts (lane R asset
  // audit); this stays as the sim-side entry point.
  return kitFromUnitDef(u.defKey, u.def);
}

export function poseFor(u: Unit): Pose {
  if (u.state === 'routing') return u.def.mounted ? 'charge' : 'rout';
  if (u.engaged) return u.def.mounted ? 'charge'
    : (u.def.weapon === 'sword' && u.def.shieldType !== 'none')
      || u.def.weapon === 'pike' ? 'thrust' : 'melee';
  // Schiltron: pikes levelled outward as the formation's standing
  // identity, advancing included (the moving hedge is the Bannockburn
  // point) - not upright slope-arms until contact. Each man faces
  // radially out (soldierFacing), so 'point' presents his pike out of
  // his own side of the filled block. Column/line pikes keep march/
  // stand (points upright on the march, ballistics pikeAdvanceFactor).
  if (u.formation === 'schiltron' && u.def.weapon === 'pike') return 'point';
  if (u.speedNow > .4) return u.def.mounted ? (u.speedNow > 3.4 ? 'charge' : 'march') : 'march';
  // Lane H: the reload pose runs the whole actual timer (musket 26 s,
  // handgun 36 s), not a 6 s window after the volley. reloadTotal is set
  // by combat at the shot; before the first shot the unit is loaded, so
  // no reload pose. The last 1.2 s is present/aim, then fire/recoil.
  // Lane G: melee mode suppresses the aim pose (no shooting while ON);
  // the reload pose stays - reload keeps ticking under the stance, so
  // toggling OFF resumes fire at once, matching combat/render.
  if ((u.def.missile || u.def.artillery) && G.battleTime - u.volleyAt < .45) return 'fire';
  if ((u.def.missile || u.def.artillery) && !(u.meleeMode && u.def.missile && !u.def.artillery)
      && u.reload < 1.2 && u.fireAtWill && u.ammo > 0) return 'aim';
  if ((u.def.missile || u.def.artillery) && u.reloadTotal && u.reload >= 1.2) return 'reload';
  return u.def.mounted ? 'seated' : 'stand';
}

export function attachUnitVisuals(group: THREE.Group) {
  const col = new THREE.Color(), col2 = new THREE.Color();
  G.unitMeshes.clear();
  for (const u of G.units) {
    const kit = kitFor(u);
    const pose = poseFor(u);
    const { groupOf, indexOf, counts } = assignPhaseGroups(u);
    const bodyMat = kit.dress ? dressMaterial(kit.dress, kit.dressRole ?? 'warrior') : ARTMAT.vc;
    const aliveIms: THREE.InstancedMesh[] = [];
    for (let g = 0; g < PHASE_GROUPS; g++) {
      const im2 = new THREE.InstancedMesh(
        soldierGeometry(kit, pose, g / PHASE_GROUPS), bodyMat, Math.max(1, counts[g]));
      im2.count = counts[g];
      im2.castShadow = G.quality === 'high'; im2.frustumCulled = true;
      im2.boundingSphere = new THREE.Sphere(new THREE.Vector3(u.x, 0, u.z), 90);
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
      soldierGeometry({ ...kit, mounted: false }, 'fall'), bodyMat, u.men.length);
    deadIm.castShadow = G.quality === 'high'; deadIm.frustumCulled = true;
    deadIm.boundingSphere = new THREE.Sphere(new THREE.Vector3(u.x, 0, u.z), 130);
    deadIm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const deadHorseIm = kit.mounted
      ? new THREE.InstancedMesh(riderlessHorseGeometry(kit), ARTMAT.vc, u.men.length)
      : null;
    if (deadHorseIm) {
      deadHorseIm.castShadow = G.quality === 'high'; deadHorseIm.frustumCulled = true;
      deadHorseIm.boundingSphere = new THREE.Sphere(new THREE.Vector3(u.x, 0, u.z), 130);
      deadHorseIm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    const tint = new THREE.Color();
    u.men.forEach((m, i) => {
      const v = .88 + G.rng()*.24;
      if (kit.dress) tint.setRGB(v, lookOf(u.id, i), 0); else tint.setRGB(v,v,v);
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
