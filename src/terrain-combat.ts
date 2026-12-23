// terrain-combat.ts - Terrain parity Lane F (TERRAIN_PARITY_SPEC
// s3.1 slope, s3.5 cover/LOS/exposure, s3.7 AI terrain use, s6 A/B).
// Pure combat/AI terrain math over the Lane A bake: every consumer
// (combat, movement, morale, AI, orders, HUD) reads the same numbers
// here, so what the HUD names is what the sim charges for.
//
// Imports only pure modules (terrain-field tables WATER_SPEED /
// ROAD_CLASS / Surface, woods gradients) with .ts extensions so
// node --test loads this file directly, same rule as pathfind.ts.
// No core.G / three / DOM: field is a structural interface that
// TerrainField satisfies and tests pass synthetic bakes.
import {
  HEDGE, ROAD_CLASS, Surface, WATER_SPEED, waterClass,
  type ExposureDetail, type MoveClass, type RoadClass, type SurfaceId,
} from './terrain-field.ts';
import { woodsMissileBlock, woodsSpeedFactor } from './woods.ts';

export type { MoveClass };

/** Structural subset of TerrainField this lane reads. */
export interface CombatField {
  heightAt(x: number, z: number): number;
  slopeAt(x: number, z: number): number;
  slopeAlong(x: number, z: number, heading: number): number;
  surfaceAt(x: number, z: number): SurfaceId;
  canopyAt(x: number, z: number): number;
  concealAt(x: number, z: number): number;
  coverHeightAt(x: number, z: number): number;
  wetnessAt(x: number, z: number): number;
  waterDepthAt(x: number, z: number): number;
  roadClassAt(x: number, z: number): RoadClass | null;
  hedgeAt(x: number, z: number): number;
  moveCostAt(x: number, z: number, cls: MoveClass): number;
  canopyDepth(tx: number, tz: number, fx: number, fz: number): number;
  exposureDetail(tx: number, tz: number, fx: number, fz: number,
    opts?: { frontage?: number; facing?: number }): ExposureDetail;
  losClear(ax: number, az: number, bx: number, bz: number,
    eyeH?: number, targetH?: number): boolean;
}

const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, v));
const clamp01 = (v: number) => clamp(v, 0, 1);

// ------------------------------------------------------------- s3.1 slope
/** Continuous grade speed factor (spec s3.1): 10% up x0.78, 20% x0.56,
 *  downhill foot cap x1.15, cavalry x1.08 (horses check downhill). */
export function slopeSpeedFactor(grade: number, mounted = false): number {
  if (grade > 0) return clamp(1 - 2.2 * grade, 0.35, 1);
  return clamp(1 + 0.9 * Math.abs(grade), 1, mounted ? 1.08 : 1.15);
}
/** Side slope across the frontage: cohesion/speed x0.92 above 12%. */
export function sideSlopeSpeedFactor(sideGrade: number): number {
  const a = Math.abs(sideGrade);
  return a <= 0.12 ? 1 : clamp(1 - 0.55 * (a - 0.12), 0.86, 0.92);
}
/** Fatigue multiplier on a grade: uphill run x(1+6*grade), downhill
 *  x0.8; walking uphill still costs, at half the running rate. */
export function slopeFatigueFactor(grade: number, running: boolean): number {
  if (grade > 0.01) return Math.min(2.4, 1 + (running ? 6 : 3) * grade);
  if (grade < -0.02) return 0.8;
  return 1;
}
/** Resting recovery on steep ground: half rate above 15% slope. */
export function slopeRecoveryFactor(slopeMag: number): number {
  return slopeMag > 0.15 ? 0.5 : 1;
}
/** Charge impact scale from height drop over the final 30m (spec
 *  s3.1): downhill +2%/m cap +30%, uphill -3%/m cap -45%. Grade at
 *  contact (slopeAlong) sharpens it: a charge still climbing at
 *  contact is weaker than the drop alone says. */
export function chargeSlopeFactor(heightDrop30: number,
                                  gradeAtContact: number): number {
  const drop = heightDrop30 >= 0
    ? 1 + Math.min(0.30, 0.02 * heightDrop30)
    : 1 - Math.min(0.45, -0.03 * heightDrop30);
  const grade = gradeAtContact > 0
    ? clamp(1 - 0.9 * gradeAtContact, 0.72, 1)
    : clamp(1 - 0.35 * gradeAtContact, 1, 1.08);
  return clamp(drop * grade, 0.5, 1.38);
}
/** No burst bonus charging up >22% grade or through a crossing
 *  (spec s3.1/s3.3: charge bonus zero in ford/wade). */
export function chargeBurstAllowed(gradeAtContact: number,
                                   crossing: boolean): boolean {
  return !crossing && gradeAtContact <= 0.22;
}
/** Melee height advantage from contact-rank height diff: +2%/m,
 *  cap +25% (spec s3.1), symmetric downside floored. */
export function meleeHeightFactor(heightDiff: number): number {
  return clamp(1 + 0.02 * heightDiff, 0.75, 1.25);
}
/** Missile range from height diff: +0.8%/m cap +20% (spec s3.1). */
export function missileRangeFactor(heightDiff: number): number {
  return clamp(1 + 0.008 * heightDiff, 0.85, 1.2);
}
/** Missile quality from height diff (plunging fire reads the target,
 *  shooting uphill at a crest does not): kept at the pre-Lane-F
 *  1.2%/m so the exposure model is the balance change, not this. */
export function missileQualityHeightFactor(heightDiff: number): number {
  return clamp(1 + 0.012 * heightDiff, 0.75, 1.3);
}

// ------------------------------------------------- surface / crossing sim
export interface SurfaceSample {
  surface: SurfaceId;
  wetness: number;
  canopy: number;
  waterDepth: number;
  roadClass: RoadClass | null;
  /** 1 inside an authored hedge bank (spec s3.4), else 0. */
  hedge: number;
}
export function sampleAt(field: CombatField, x: number, z: number):
    SurfaceSample {
  return {
    surface: field.surfaceAt(x, z), wetness: field.wetnessAt(x, z),
    canopy: field.canopyAt(x, z), waterDepth: field.waterDepthAt(x, z),
    roadClass: field.roadClassAt(x, z),
    hedge: field.hedgeAt(x, z),
  };
}
export function isCrossingSurface(surface: SurfaceId): boolean {
  return surface === Surface.Ford || surface === Surface.ShallowWater
    || surface === Surface.DeepWater;
}
/** Deep water is a wall in movement, not a speed bump (spec s3.3);
 *  wade stops guns/wagons. Bridge deck / ford surfaces are the gates. */
export function isImpassableSample(s: SurfaceSample, cls: MoveClass):
    boolean {
  if (s.surface === Surface.DeepWater) return true;
  if (isCrossingSurface(s.surface) && s.waterDepth > 0)
    return WATER_SPEED[waterClass(s.waterDepth)][cls] <= 0;
  if (s.surface === Surface.ShallowWater)
    return cls === 'artillery' || cls === 'wheeled';
  return false;
}
/** Hedge crossing speed factor (spec s3.4): foot x0.45, cavalry
 *  x0.3, guns/wagons x0.2 (HEDGE table in terrain-field). Movement
 *  charges this at the unit centre/front rank, marchTime per
 *  segment - one table, both consumers. */
export function hedgeSpeedFactor(cls: MoveClass): number {
  return HEDGE.speed[cls];
}
/** Cavalry cannot charge through an intact hedge (spec s3.4): true
 *  when a hedge bank lies on the charge segment within 12m of the
 *  defender (defender tucked behind it) or under the cavalry itself.
 *  A hedge further out is crossed at x0.3 first and the charge can
 *  re-form beyond it - that is the gap/gate rule, not a wall. */
export function hedgeChargeBlocked(field: CombatField,
    cavX: number, cavZ: number, defX: number, defZ: number): boolean {
  if (field.hedgeAt(cavX, cavZ) > 0) return true;
  const dist = Math.hypot(defX - cavX, defZ - cavZ);
  if (dist < 1e-6) return false;
  for (let d = Math.max(0, dist - 12); d < dist; d += 1) {
    const t = d / dist;
    if (field.hedgeAt(cavX + (defX - cavX) * t,
                      cavZ + (defZ - cavZ) * t) > 0) return true;
  }
  return false;
}

/** Hedge crossing disorder target (spec s3.4 "+ disorder"):
 *  pushing through the bank breaks dressing, cavalry worse than
 *  foot, both worse than marsh. Movement's disorderTarget reads
 *  this; recovery is its slow reform rate, so a unit that crossed
 *  arrives disordered and must re-dress. */
export function hedgeDisorder(mounted: boolean): number {
  return mounted ? 0.55 : 0.45;
}
/** Directional hedge cover (spec s3.4: cover 0.4 directional):
 *  HEDGE.cover when a hedge bank lies on the shot line within 14m
 *  of the target (target tucked behind it), else 0. Same-side fire
 *  and a target far behind the hedge get no feature cover - the
 *  exposure ray-march still credits the bank's coverHeight.
 *  Combat feeds this into exposureRead as the works floor, so the
 *  HUD names "Hedge" from the same number casualties use. */
export function hedgeCoverFor(field: CombatField,
    tx: number, tz: number, fx: number, fz: number): number {
  const dist = Math.hypot(tx - fx, tz - fz);
  if (dist < 1e-6) return 0;
  for (let d = Math.max(0, dist - 14); d < dist - 1; d += 1) {
    const t = d / dist;
    if (field.hedgeAt(fx + (tx - fx) * t,
                      fz + (tz - fz) * t) > 0) return HEDGE.cover;
  }
  return 0;
}

/** Sim speed factor from the bake surface (spec s3.3/s3.4): road
 *  classes and water classes read the Lane D tables directly, marsh/
 *  mud grade with wetness (rim faster than core, as the bake cost
 *  does), canopy multiplies off-road (Lane C gradient). 0 = wall. */
export function surfaceSpeedFactor(s: SurfaceSample, cls: MoveClass):
    number {
  const mounted = cls === 'mounted';
  const artillery = cls === 'artillery' || cls === 'wheeled';
  let f: number;
  switch (s.surface) {
    case Surface.Road: case Surface.Track:
      f = s.roadClass ? ROAD_CLASS[s.roadClass].speed
        : s.surface === Surface.Track ? ROAD_CLASS.track.speed
        : ROAD_CLASS.road.speed;
      break;
    case Surface.BridgeDeck: f = 1; break;
    case Surface.Ford: case Surface.ShallowWater: case Surface.DeepWater: {
      const wc = s.surface === Surface.DeepWater ? 'deep'
        : s.waterDepth > 0 ? waterClass(s.waterDepth)
        : s.surface === Surface.Ford ? 'ford' : 'wade';
      f = WATER_SPEED[wc][cls];
      break;
    }
    case Surface.Marsh: {
      const core = artillery ? 0.25 : mounted ? 0.4 : 0.6;
      f = 1 - (1 - core) * clamp01(0.35 + 0.75 * s.wetness);
      break;
    }
    case Surface.Mud: {
      const core = artillery ? 0.3 : mounted ? 0.35 : 0.55;
      f = 1 - (1 - core) * clamp01(0.35 + 0.75 * s.wetness);
      break;
    }
    case Surface.Plough: f = mounted ? 0.85 : 0.9; break;
    case Surface.Sand: f = 0.82; break;
    case Surface.Scree: f = 0.66; break;
    case Surface.Rock: f = 0.45; break;
    case Surface.Snow: f = 0.9; break;
    default: f = 1;
  }
  if (f <= 0) return 0;
  const engineered = s.surface === Surface.Road
    || s.surface === Surface.Track || s.surface === Surface.BridgeDeck
    || s.surface === Surface.Ford;
  if (!engineered)
    f *= woodsSpeedFactor(s.canopy, { mounted, artillery });
  return f;
}
/** Melee power in a crossing / marsh / mud (spec s3.3: ford/wade
 *  x0.65; marsh/mud keep the pre-Lane-F ratios, now surface-read). */
export function surfaceMeleeFactor(s: SurfaceSample, mounted: boolean):
    number {
  if (isCrossingSurface(s.surface)) return 0.65;
  if (s.surface === Surface.Marsh) return mounted ? 0.65 : 0.8;
  if (s.surface === Surface.Mud) return mounted ? 0.55 : 0.78;
  return 1;
}
/** Charge ground factor: crossing kills the bonus, marsh x0.35
 *  (spec s3.3), mud blunts, canopy grades via Lane C. Min, not
 *  product: the worst ground under the charge is the charge. */
export function chargeGroundFactor(s: SurfaceSample, canopy: number):
    number {
  let f = 1;
  if (isCrossingSurface(s.surface)) f = Math.min(f, 0.5);
  if (s.surface === Surface.Marsh) f = Math.min(f, 0.35);
  if (s.surface === Surface.Mud) f = Math.min(f, 0.55);
  const can = canopy <= 0.05 ? 1 : clamp(1 - 0.65 * canopy, 0.4, 1);
  return Math.min(f, can);
}
/** Fatigue rate multiplier from ground (spec s3.1/s3.3/s3.4): road
 *  class table, mud x2.4, marsh x1.7, crossing x1.8, canopy drag,
 *  slope via slopeFatigueFactor. */
export function terrainFatigueFactor(s: SurfaceSample, grade: number,
                                     running: boolean): number {
  let f = 1;
  if ((s.surface === Surface.Road || s.surface === Surface.Track)
      && s.roadClass) f = ROAD_CLASS[s.roadClass].fatigue;
  else if (s.surface === Surface.Mud) f = 2.4;
  else if (s.surface === Surface.Marsh) f = 1.7;
  else if (isCrossingSurface(s.surface)) f = 1.8;
  else if (s.surface === Surface.BridgeDeck) f = 0.85;
  f *= 1 + 0.3 * clamp01(s.canopy);
  return f * slopeFatigueFactor(grade, running);
}

// ------------------------------------------------------- s3.5 exposure
export interface ExposureRead {
  /** 0..1 fraction of the target effectively exposed to this fire. */
  exposure: number;
  /** 1 - exposure: the cover number casualties scale by. */
  cover: number;
  /** Exposure to flat fire regardless of this weapon's arc. */
  flatExposure: number;
  /** Terrain-only exposure (geometry+canopy+surface, before works
   *  floor / formation): the targeting gate reads this, so a testudo
   *  in a wood is hard to hurt, not impossible to aim at. */
  terrainExposure: number;
  /** Ray-march clear fraction over rank points x heights, with
   *  cover-height blockers credited partial (a fence is not a crest). */
  geoExposure: number;
  clearFrac: number;
  canopyDepth: number;
  woodsCover: number;
  surfaceCover: number;
  featureCover: number;
  formationCover: number;
  /** Named dominant cover source for the HUD readout. */
  coverName: string;
  /** e.g. "Cover 38% · Woods", "Cover 100% · Crest - dead ground". */
  coverLabel: string;
  /** Flat fire may target: terrainExposure > 0.15 (spec s3.5). */
  canTargetFlat: boolean;
  /** Dead ground: terrainExposure < 0.25 (spec s3.1). */
  deadGround: boolean;
  /** Arcing fire into dead ground shoots at x0.5 quality (s3.1). */
  qualityFactor: number;
}
export interface ExposureReadOptions {
  frontage?: number;
  facing?: number;
  eyeH?: number;
  targetH?: number;
  /** Weapon arc: >=0.6 arcing (bows), below flat (musket/crossbow). */
  arc?: number;
  /** Works cover floor from feature kinds (wall/trench/fence...),
   *  directional test owned by combat; name for the HUD. */
  featureCover?: number;
  featureName?: string;
  formationCover?: number;
  formationName?: string;
  /** Dense square: cover capped at 8% from works/woods/formation,
   *  never overriding terrain dead ground. */
  square?: boolean;
  /** Points whose bake coverHeight must be ignored (destroyed
   *  fence/gate/wall: rubble does not stop shot like the work did). */
  ignoreCoverAt?: (x: number, z: number) => boolean;
}

/** Exposure of a target to fire from a shooter (spec s3.5): ray-march
 *  shooter eye to the target rank line (frontage samples x 3 heights,
 *  hull-down is a gradient) over height + coverHeight, canopy-depth
 *  integral and surface cover as absorbers, works as a cover floor,
 *  formation multiplying exposure. Replaces the old cover max(). */
export function exposureRead(field: CombatField,
    tx: number, tz: number, fx: number, fz: number,
    opts: ExposureReadOptions = {}): ExposureRead {
  const eyeH = opts.eyeH ?? 1.7, targetH = opts.targetH ?? 1.7;
  const arc = opts.arc ?? 0;
  const arcing = arc >= 0.6;
  const frontage = opts.frontage ?? 0;
  let rx: number, rz: number;
  if (opts.facing !== undefined) {
    rx = Math.cos(opts.facing); rz = Math.sin(opts.facing);
  } else {
    const d = Math.hypot(tx - fx, tz - fz) || 1;
    rx = -(tz - fz) / d; rz = (tx - fx) / d;
  }
  const n = frontage > 0 ? clamp(Math.round(frontage / 6) + 1, 3, 13) : 1;
  const eyeY = field.heightAt(fx, fz) + eyeH;
  let credit = 0, clear = 0, total = 0;
  let heightBlocked = 0, coverBlocked = 0;
  for (let i = 0; i < n; i++) {
    const off = n === 1 ? 0 : (i / (n - 1) - 0.5) * frontage;
    const px = tx + rx * off, pz = tz + rz * off;
    const dist = Math.hypot(px - fx, pz - fz);
    const groundY = field.heightAt(px, pz);
    for (const hf of [0.3, 0.65, 1]) {
      total++;
      if (dist < 1e-6) { credit += 1; clear++; continue; }
      const topY = groundY + targetH * hf;
      const step = 2;
      let blocked: 'height' | 'cover' | null = null;
      let maxCoverH = 0;
      for (let d = step; d < dist - 0.5; d += step) {
        const t = d / dist;
        const x = fx + (px - fx) * t, z = fz + (pz - fz) * t;
        const sight = eyeY + (topY - eyeY) * t;
        const ground = field.heightAt(x, z);
        if (ground > sight + 0.02) { blocked = 'height'; break; }
        const ch = opts.ignoreCoverAt?.(x, z) ? 0
          : field.coverHeightAt(x, z);
        if (ch > 0 && ground + ch > sight) {
          if (blocked !== 'cover') blocked = 'cover';
          if (ch > maxCoverH) maxCoverH = ch;
        }
      }
      if (blocked === 'height') heightBlocked++;
      else if (blocked === 'cover') {
        coverBlocked++;
        // Partial credit by work height: fence 1.4m lets ~65% of the
        // shot that geometry blocks through/over (spec fence cover
        // 0.3, not the 0.67 raw geometry says); wall/building ~18%.
        credit += clamp(1.05 - 0.28 * maxCoverH, 0.18, 0.65);
      } else { credit += 1; clear++; }
    }
  }
  const geo = total ? credit / total : 1;
  const canopyDepth = field.canopyDepth(tx, tz, fx, fz);
  const surf = field.surfaceAt(tx, tz);
  const surfaceCover = surf === Surface.Marsh ? 0.10
    : surf === Surface.Mud ? 0.05 : 0;
  const woodsFlat = woodsMissileBlock(canopyDepth, 0);
  const terrainFlat = clamp01(geo * (1 - woodsFlat) * (1 - surfaceCover));

  const combine = (geoE: number, woods: number, surfC: number,
                   feat: number, form: number): number => {
    let e = clamp01(geoE * (1 - woods) * (1 - surfC));
    e = Math.min(e, 1 - clamp01(feat));
    e *= 1 - clamp01(form);
    if (opts.square) e = Math.max(e, Math.min(geoE, 0.92));
    return clamp01(e);
  };
  const featureCover = opts.featureCover ?? 0;
  const formationCover = opts.formationCover ?? 0;
  const flatExposure = combine(geo, woodsFlat, surfaceCover,
    featureCover, formationCover);
  let exposure = flatExposure;
  let woodsCover = woodsFlat;
  let featureEff = featureCover, formationEff = formationCover;
  let geoEff = geo;
  if (arcing) {
    // Arrows arc over crest/works (cover x0.45) but fall through
    // crowns (canopy block rises, Lane C): independent absorbers.
    geoEff = 1 - (1 - geo) * 0.45;
    woodsCover = woodsMissileBlock(canopyDepth, arc);
    featureEff = featureCover * 0.45;
    formationEff = formationCover * 0.45;
    exposure = combine(geoEff, woodsCover, surfaceCover * 0.45,
      featureEff, formationEff);
  }
  const cover = 1 - exposure;
  const contributions: [number, string][] = [
    [1 - geoEff, heightBlocked >= coverBlocked
      ? 'Crest - dead ground' : (opts.featureName ?? 'Works')],
    [woodsCover, 'Woods'],
    [featureEff, opts.featureName ?? 'Works'],
    [formationEff, opts.formationName ?? 'Formation'],
    [surfaceCover, surf === Surface.Marsh ? 'Marsh' : 'Mud'],
  ];
  contributions.sort((a, b) => b[0] - a[0]);
  const coverName = cover < 0.04 ? 'Open ground'
    : contributions[0][0] > 0.04 ? contributions[0][1] : 'Open ground';
  const coverLabel = cover < 0.04
    ? 'Exposed · open ground'
    : `Cover ${Math.round(cover * 100)}% · ${coverName}`;
  return {
    exposure, cover, flatExposure, terrainExposure: terrainFlat,
    geoExposure: geo, clearFrac: total ? clear / total : 1,
    canopyDepth, woodsCover, surfaceCover,
    featureCover: featureEff, formationCover: formationEff,
    coverName, coverLabel,
    canTargetFlat: terrainFlat > 0.15,
    deadGround: terrainFlat < 0.25,
    qualityFactor: arcing && geo < 0.25 ? 0.5 : 1,
  };
}

// ------------------------------------------------------ morale / labels
export interface TerrainMoraleRead { delta: number; label: string }
/** Named terrain morale (spec s3.1/s3.3): holding crest/redoubt/
 *  wood edge +4 "good ground", attacking uphill into formed enemy
 *  -4, caught at a crossing under fire -6. */
export function terrainMorale(opts: {
  canopy: number; conceal: number; slopeFront: number;
  gradeToEnemy: number; engaged: boolean; crossing: boolean;
  underFire: boolean; works: boolean;
}): TerrainMoraleRead {
  let delta = 0;
  const labels: string[] = [];
  const woodEdge = opts.canopy >= 0.18 && opts.canopy <= 0.62
    && opts.conceal >= 0.28;
  if (opts.works || opts.slopeFront < -0.07 || woodEdge) {
    delta += 4; labels.push('Good ground');
  }
  if (opts.engaged && opts.gradeToEnemy > 0.08) {
    delta -= 4; labels.push('Attacking uphill');
  }
  if (opts.crossing && opts.underFire) {
    delta -= 6; labels.push('Caught at the crossing');
  }
  return { delta: clamp(delta, -8, 4), label: labels.join(' · ') };
}

/** Short ground name for the HUD panel: what the unit stands on. */
export function groundLabel(s: SurfaceSample, slopeFront: number,
                            conceal: number): string {
  if (s.surface === Surface.BridgeDeck) return 'Bridge';
  if (s.surface === Surface.Ford) return 'Ford';
  if (isCrossingSurface(s.surface)) return 'River crossing';
  if (s.surface === Surface.Marsh) return 'Marsh';
  if (s.surface === Surface.Mud) return 'Mud';
  if ((s.surface === Surface.Road || s.surface === Surface.Track)
      && s.roadClass)
    return s.roadClass === 'causeway' ? 'Causeway'
      : `${s.roadClass[0].toUpperCase()}${s.roadClass.slice(1)}`;
  if (s.hedge > 0) return 'Hedge';
  if (s.canopy > 0.62) return 'Deep wood';
  if (s.canopy >= 0.18) return conceal >= 0.28 ? 'Wood edge' : 'Woods';
  if (s.surface === Surface.Plough) return 'Plough';
  if (s.surface === Surface.Scree || s.surface === Surface.Rock)
    return 'Rough ground';
  if (slopeFront < -0.07) return 'Crest / forward slope';
  if (slopeFront > 0.07) return 'Reverse slope';
  return 'Open ground';
}

// ------------------------------------------------------------ s3.7 AI
export type AiRole = 'line' | 'missile' | 'skirmish' | 'cavalry'
  | 'artillery' | 'reserve' | 'general';
export type Difficulty = 'easy' | 'normal' | 'hard';
/** Terrain competence is the difficulty dial (spec s3.7): easy AI
 *  ignores ground, normal uses it, hard uses it fully. AI-vs-AI is
 *  even terms: both sides full scoring. */
export function difficultyTerrainScale(difficulty: Difficulty,
                                       aiVsAi: boolean): number {
  if (aiVsAi) return 1;
  return difficulty === 'easy' ? 0 : difficulty === 'hard' ? 1 : 0.65;
}
export interface GroundScore {
  score: number;
  heightAdv: number;
  crestDrop: number;
  anchor: number;
  fieldOfFire: number;
  deadGround: number;
  cover: number;
  badGround: number;
  reasons: string[];
}
export interface ScoreGroundOptions {
  role: AiRole;
  facing: number;
  enemyX?: number;
  enemyZ?: number;
  width?: number;
  difficulty?: Difficulty;
  aiVsAi?: boolean;
}
const ROLE_CLS: Record<AiRole, MoveClass> = {
  line: 'foot', missile: 'foot', skirmish: 'foot', cavalry: 'mounted',
  artillery: 'artillery', reserve: 'foot', general: 'mounted',
};
/** Score a candidate position (spec s3.7 deployment): height, flank
 *  anchors (wood/river/steep), field of fire over the approach,
 *  dead ground from the enemy, role cover, bad-ground refusal.
 *  Score units are comparable across candidates for one role. */
export function scoreGround(field: CombatField, x: number, z: number,
                            opts: ScoreGroundOptions): GroundScore {
  const scale = difficultyTerrainScale(opts.difficulty ?? 'normal',
    !!opts.aiVsAi);
  const role = opts.role;
  const cls = ROLE_CLS[role];
  const s = sampleAt(field, x, z);
  const conceal = field.concealAt(x, z);
  const height = field.heightAt(x, z);
  const slopeMag = field.slopeAt(x, z);
  const fwdX = Math.sin(opts.facing), fwdZ = -Math.cos(opts.facing);
  const latX = Math.cos(opts.facing), latZ = Math.sin(opts.facing);
  const crestDrop = height - field.heightAt(x + fwdX * 35, z + fwdZ * 35);
  const hasEnemy = opts.enemyX !== undefined && opts.enemyZ !== undefined;
  const heightAdv = hasEnemy
    ? height - field.heightAt(opts.enemyX!, opts.enemyZ!) : crestDrop;
  // Flank anchors: impassable / dense wood / marsh / steep / works
  // beside a flank is ground cavalry cannot turn (spec s3.7).
  const halfW = Math.max(10, (opts.width ?? 36) / 2 + 12);
  const anchorSide = (sign: number): number => {
    const ax = x + latX * halfW * sign, az = z + latZ * halfW * sign;
    const as = sampleAt(field, ax, az);
    if (isImpassableSample(as, 'foot')
        || !Number.isFinite(field.moveCostAt(ax, az, 'foot'))) return 1;
    if (as.canopy > 0.45) return 0.8;
    if (as.surface === Surface.Marsh) return 0.7;
    if (field.slopeAt(ax, az) > 0.25) return 0.6;
    if (field.coverHeightAt(ax, az) > 1) return 0.5;
    return 0;
  };
  const aL = anchorSide(-1), aR = anchorSide(1);
  const anchor = Math.max(aL, aR) + 0.3 * Math.min(aL, aR);
  // Field of fire: how exposed the approach/enemy is from here.
  const approachX = hasEnemy ? opts.enemyX! : x + fwdX * 70;
  const approachZ = hasEnemy ? opts.enemyZ! : z + fwdZ * 70;
  const fieldOfFire = field.exposureDetail(approachX, approachZ, x, z,
    { frontage: 30 }).exposure;
  // Dead ground: how little of this position the enemy can see.
  const seenFromX = hasEnemy ? opts.enemyX! : x + fwdX * 90;
  const seenFromZ = hasEnemy ? opts.enemyZ! : z + fwdZ * 90;
  const deadGround = 1 - field.exposureDetail(x, z, seenFromX, seenFromZ,
    { frontage: Math.min(48, opts.width ?? 36) }).exposure;
  // Role cover: skirmishers want the wood edge, guns/cavalry want
  // none of it, reserves want concealment.
  const idealCanopy = role === 'skirmish' || role === 'missile' ? 0.35
    : role === 'reserve' ? 0.5 : role === 'line' ? 0.22 : 0;
  const cover = clamp01(1 - Math.abs(s.canopy - idealCanopy) / 0.55);
  // Bad ground refusal.
  const moveCost = field.moveCostAt(x, z, cls);
  let bad = Number.isFinite(moveCost)
    ? Math.max(0, moveCost - 1) * (role === 'cavalry' ? 14
      : role === 'artillery' ? 12 : 8)
    : 60;
  if (s.surface === Surface.Marsh || s.surface === Surface.Mud)
    bad += role === 'cavalry' ? 16 : role === 'artillery' ? 18 : 7;
  if (isCrossingSurface(s.surface)) bad += 22;
  if (s.canopy > 0.4 && (role === 'artillery' || role === 'cavalry'))
    bad += (s.canopy - 0.4) * 46;
  if (slopeMag > 0.16)
    bad += (slopeMag - 0.16) * (role === 'cavalry' ? 90
      : role === 'artillery' ? 70 : 40);
  bad += s.wetness * (role === 'cavalry' ? 5 : 2.5);
  const roadBonus = s.roadClass
    ? (role === 'reserve' || role === 'artillery' ? 3.5
      : role === 'cavalry' ? 2.5 : 1) : 0;
  const w = {
    line:      { h: 2.6, crest: 2.2, anchor: 9, fof: 7, dead: 3, cov: 4, con: 2 },
    missile:   { h: 2.8, crest: 2.4, anchor: 7, fof: 13, dead: 2, cov: 7, con: 3 },
    skirmish:  { h: 1.6, crest: 1.4, anchor: 5, fof: 11, dead: 5, cov: 11, con: 7 },
    cavalry:   { h: 1.4, crest: 0.6, anchor: 2, fof: 2, dead: 4, cov: 0, con: 2 },
    artillery: { h: 3.2, crest: 3.0, anchor: 4, fof: 16, dead: 1, cov: 0, con: 0 },
    reserve:   { h: 0.8, crest: -0.6, anchor: 4, fof: 1, dead: 15, cov: 6, con: 8 },
    general:   { h: 1.2, crest: 0.4, anchor: 3, fof: 3, dead: 9, cov: 3, con: 4 },
  }[role];
  const raw = heightAdv * w.h + crestDrop * w.crest + anchor * w.anchor
    + fieldOfFire * w.fof + deadGround * w.dead + cover * w.cov
    + conceal * w.con + roadBonus - bad;
  const reasons: string[] = [];
  if (heightAdv > 2) reasons.push('high ground');
  if (crestDrop > 1.5) reasons.push('crest');
  if (anchor >= 0.8) reasons.push('anchored flank');
  if (fieldOfFire > 0.8) reasons.push('field of fire');
  if (deadGround > 0.55) reasons.push('dead ground');
  if (s.canopy >= 0.18 && s.canopy <= 0.62) reasons.push('wood edge');
  if (bad > 12) reasons.push('bad ground');
  return {
    score: raw * scale, heightAdv, crestDrop, anchor, fieldOfFire,
    deadGround, cover, badGround: bad, reasons,
  };
}
export interface BestGround extends GroundScore { x: number; z: number }
/** Best candidate near a point (deployment/maneuver/reserve search).
 *  Deterministic grid + distance penalty; easy difficulty (scale 0)
 *  returns the centre unchanged - the dial is real, not cosmetic. */
export function bestGroundNear(field: CombatField, cx: number, cz: number,
    opts: ScoreGroundOptions & { radius?: number; step?: number }):
    BestGround {
  const centre = scoreGround(field, cx, cz, opts);
  if (difficultyTerrainScale(opts.difficulty ?? 'normal', !!opts.aiVsAi)
      <= 0)
    return { ...centre, x: cx, z: cz };
  const radius = opts.radius ?? 42, step = opts.step ?? 14;
  let best: BestGround = { ...centre, x: cx, z: cz };
  for (let dx = -radius; dx <= radius; dx += step)
    for (let dz = -radius; dz <= radius; dz += step) {
      if (!dx && !dz) continue;
      if (Math.hypot(dx, dz) > radius) continue;
      const x = clamp(cx + dx, -225, 225), z = clamp(cz + dz, -165, 165);
      const sc = scoreGround(field, x, z, opts);
      const adjusted = sc.score - Math.hypot(dx, dz) * 0.05;
      if (adjusted > best.score)
        best = { ...sc, score: adjusted, x, z };
    }
  return best;
}

// ------------------------------------------- threat stamp / routing
export interface ThreatSource {
  x: number; z: number;
  /** Effective danger range (m): missile/artillery range, melee ~45. */
  range: number;
  /** 0..1 danger weight (guns > muskets > melee threat). */
  power: number;
}
/** Enemy-threat cost stamp for AI pathfinding (spec s3.6/s3.7):
 *  routes bend out of beaten zones; strength is the difficulty dial.
 *  Caller filters to known/spotted enemies - no x-ray threat. */
export function threatCostAt(threats: readonly ThreatSource[],
                             x: number, z: number, strength = 1): number {
  if (strength <= 0 || !threats.length) return 1;
  let add = 0;
  for (const t of threats) {
    const r = Math.max(20, t.range * 0.75);
    // Axis reject before hypot/exp: |dx| > r*2.2 implies d > r*2.2,
    // so the sum is bit-identical; this runs per A* node/sample for
    // AI threat-stamp routes (perf lane).
    const dx = x - t.x, dz = z - t.z, reach = r * 2.2;
    if (dx > reach || dx < -reach || dz > reach || dz < -reach) continue;
    const d = Math.hypot(dx, dz);
    if (d > reach) continue;
    add += t.power * Math.exp(-(d / r) * (d / r));
  }
  return Math.min(2.4, 1 + strength * add);
}
export interface RouteBadness {
  avgCost: number;
  impassableFrac: number;
  /** Direct line is bad enough to route around (marsh/river/steep). */
  bad: boolean;
}
/** Sampled direct-line ground quality: AI advance orders route via
 *  the pather only when the straight line is actually bad, so open
 *  fields keep the old direct behaviour (and anti-stall timing). */
export function routeBadness(field: CombatField, ax: number, az: number,
    bx: number, bz: number, cls: MoveClass): RouteBadness {
  const dist = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(dist / 8));
  let sum = 0, imp = 0;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const c = field.moveCostAt(ax + (bx - ax) * t, az + (bz - az) * t, cls);
    if (!Number.isFinite(c)) { imp++; sum += 6; }
    else sum += Math.min(6, c);
  }
  const avgCost = sum / n, impassableFrac = imp / n;
  return { avgCost, impassableFrac,
    bad: avgCost > 1.35 || impassableFrac > 0.02 };
}
/** Rout steering (spec s3.1/s3.7): routed units prefer road/ford/
 *  downhill exits over deep water and marsh, by sampled route cost
 *  to candidate exit lanes. Returns the lane x to run for. */
export function chooseRoutX(field: CombatField, x: number, z: number,
                            exitDir: number, cls: MoveClass): number {
  const tz = clamp(z + exitDir * 70, -168, 168);
  const curH = field.heightAt(x, z);
  let bestX = x, bestScore = Infinity;
  for (const off of [-120, -90, -60, -30, 0, 30, 60, 90, 120]) {
    const cx = clamp(x + off, -220, 220);
    const rb = routeBadness(field, x, z, cx, tz, cls);
    const score = rb.avgCost + rb.impassableFrac * 10
      + Math.abs(off) / 220
      + Math.max(0, field.heightAt(cx, tz) - curH) * 0.02;
    if (score < bestScore) { bestScore = score; bestX = cx; }
  }
  return bestX;
}
/** Integrated march time over bake surface + slope (A/B timing:
 *  crossing, marsh vs road, uphill arrival). Infinity = impassable
 *  centre line (deep water for this class). */
export function marchTime(field: CombatField, ax: number, az: number,
    bx: number, bz: number, baseSpeed: number, cls: MoveClass): number {
  const dist = Math.hypot(bx - ax, bz - az);
  if (dist < 1e-6) return 0;
  const heading = Math.atan2(bx - ax, -(bz - az));
  const n = Math.max(1, Math.ceil(dist / 2));
  const seg = dist / n;
  let time = 0;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const s = sampleAt(field, x, z);
    if (isImpassableSample(s, cls)) return Infinity;
    const f = surfaceSpeedFactor(s, cls)
      * (s.hedge > 0 ? hedgeSpeedFactor(cls) : 1)
      * slopeSpeedFactor(field.slopeAlong(x, z, heading),
        cls === 'mounted')
      * sideSlopeSpeedFactor(field.slopeAlong(x, z, heading + Math.PI / 2));
    if (f <= 0) return Infinity;
    time += seg / (baseSpeed * f);
  }
  return time;
}
