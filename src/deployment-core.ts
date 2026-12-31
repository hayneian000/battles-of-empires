// deployment-core.ts - pure deployment-phase + deployable-works math.
// Imports only the army lists (plain data) at runtime, so node tests pin
// the numbers directly, like ballistics.ts / walls.ts.
//
// Design (Ian, Total War fandom earthworks): before the battle the
// DEFENDER's line/militia infantry may dig earthworks stretched to the
// regiment's frontage, artillery may raise gabionades, and (1700s)
// line infantry may instead plant a cheval de frise. Earthworks are
// strong against DIRECT fire (musket/rifle/crossbow flat shot and
// round shot / canister, which meet the parapet as a physics body),
// give NO protection in melee and NO protection against arcing fire
// (arrows fall behind the crest), and only minimally check cavalry.
// Cheval de frise is the opposite tool: weak vs shot, strong vs horse.
// Works are destructible by artillery. Stakes/abatis at Agincourt,
// Crecy, Plevna etc. stay authored features; this system is the
// player/AI-placed layer on top.
import { ARMY_UNITS } from './data/armies/index.ts';
import type { FeatureKind, Side } from './data/types.ts';

export type DeployableKind = 'earthwork' | 'gabion' | 'cheval';

export interface DeployableSpec {
  kind: DeployableKind;
  label: string;
  /** Deployment points charged against the defender's pool. */
  cost: number;
  /** Depth (front-to-back) of the placed rect, metres. */
  depth: number;
  /** Metres in front of the owning unit's centre the work sits. */
  frontOffset: number;
  /** Direct-fire cover 0..1 (arc < DIRECT_ARC_MAX). Arced fire: 0. */
  directCover: number;
  /** Melee protection: always 0 for field works (pinned by tests). */
  meleeCover: number;
  /** Charge impact multiplier when cavalry hits a defender behind it. */
  chargeFactor: number;
  /** Extra cavalry casualties on impact, fraction of the charging unit. */
  cavCasFrac: number;
  /** Artillery hit points (feature damage in combat.ts). */
  hp: number;
  /** Physics collider height: round shot meets the parapet. */
  colliderH: number;
  /** Crossing speed multipliers by move class. */
  crossing: { foot: number; mounted: number; artillery: number };
  /** Pather cost multiplier inside the rect by move class
   *  (pathfind.ts works charge): 1/crossing plus a disorder/climb
   *  surcharge, so a nearby gap beats climbing and a long unbroken
   *  line is still climbed (never a wall - crossing never walls).
   *  Guns pay most (a parapet/gabion line is not a road for limbers),
   *  horse pays dearest on cheval (spiked beam), foot climbs cheapest. */
  pathCost: { foot: number; mounted: number; artillery: number };
  blurb: string;
}

export const DEPLOYABLES: Record<DeployableKind, DeployableSpec> = {
  earthwork: {
    kind: 'earthwork', label: 'Earthwork', cost: 3, depth: 7,
    frontOffset: 5.5, directCover: 0.72, meleeCover: 0,
    chargeFactor: 0.82, cavCasFrac: 0.03, hp: 1400, colliderH: 2.0,
    crossing: { foot: 0.55, mounted: 0.35, artillery: 0.25 },
    pathCost: { foot: 4.0, mounted: 6.0, artillery: 8.0 },
    blurb: 'Dug parapet stretched to the regiment. Strong vs musket and round shot, nothing vs arrows over the crest or bayonets, barely checks horse.',
  },
  gabion: {
    kind: 'gabion', label: 'Gabionade', cost: 2, depth: 5,
    frontOffset: 6.5, directCover: 0.78, meleeCover: 0,
    chargeFactor: 0.9, cavCasFrac: 0.01, hp: 520, colliderH: 2.2,
    crossing: { foot: 0.6, mounted: 0.4, artillery: 0.3 },
    pathCost: { foot: 3.8, mounted: 5.4, artillery: 7.0 },
    blurb: 'Earth-filled wicker baskets before the guns. Crews shelter from direct shot; the baskets splinter under sustained artillery fire.',
  },
  cheval: {
    kind: 'cheval', label: 'Cheval de frise', cost: 2, depth: 4,
    frontOffset: 5, directCover: 0.18, meleeCover: 0,
    chargeFactor: 0.25, cavCasFrac: 0.12, hp: 260, colliderH: 1.6,
    crossing: { foot: 0.5, mounted: 0.3, artillery: 0.2 },
    pathCost: { foot: 3.6, mounted: 8.0, artillery: 10.0 },
    blurb: 'Spiked beam against cavalry. Little use against shot, and one round shot smashes it.',
  },
};

/** Weapon arc at/above which fire is arcing (bows 1, javelins .6):
 *  field works give it no cover at all. Below it (musket/rifle 0,
 *  crossbow/arbalest .35) fire is direct and meets the parapet. */
export const DIRECT_ARC_MAX = 0.6;

export function isDeployableKind(kind: string): kind is DeployableKind {
  return kind === 'earthwork' || kind === 'gabion' || kind === 'cheval';
}

/** Which side is the defender for deployable purposes, and the point
 *  pool. Era/scenario scoped: 1700s custom (side a holds, side b
 *  advances in the preset and the points builder alike) and Plevna
 *  (Ottoman side b in the redoubts). Everywhere else the deployment
 *  phase still runs (reposition in zone) but no works are offered:
 *  Agincourt/Crecy stakes and Plevna abatis are already authored, and
 *  medieval/ancient armies did not dig TW-style earthworks. */
export function defenderFor(scenarioId: string): Side | null {
  if (scenarioId === 'custom') return 'a';
  if (scenarioId === 'plevna') return 'b';
  return null;
}

export function deployableBudget(scenarioId: string): number {
  if (scenarioId === 'custom') return 10;
  if (scenarioId === 'plevna') return 9;
  return 0;
}

/** American war armies: ordinary foot, the kind an army can take any number of. */
function isArmyLineFoot(key: string): boolean {
  const u = ARMY_UNITS[key];
  return !!u && u.role === 'infantry' && !u.limit;
}

export interface DeployUnitLike {
  defKey: string;
  side: Side;
  mounted?: boolean;
  artillery?: boolean;
  general?: boolean;
  missile?: string;
}

/** Era-appropriate eligibility, TW rules: earthworks by line/militia
 *  foot of the defender only (not grenadiers, not light infantry,
 *  not cavalry, not the general); gabionades by defender artillery;
 *  cheval de frise by 1700s line infantry (the Empire-era tool; by
 *  1877 abatis and wire have replaced it, and Plevna's are authored). */
export function deployableOptions(
  scenarioId: string, u: DeployUnitLike,
): DeployableKind[] {
  if (defenderFor(scenarioId) !== u.side) return [];
  const out: DeployableKind[] = [];
  const lineFoot = !u.mounted && !u.artillery && !u.general &&
    (u.defKey.startsWith('lineInf') || u.defKey === 'ottomanInf1877' ||
     u.defKey.startsWith('militia') || isArmyLineFoot(u.defKey));
  if (lineFoot) out.push('earthwork');
  if (lineFoot && scenarioId === 'custom') out.push('cheval');
  if (u.artillery && !u.general) out.push('gabion');
  return out;
}

/** Work length: stretched with the regiment - the unit's current
 *  frontage, clamped so a column digs a short work and a stretched
 *  line cannot wall the whole field. Gabionades cover the battery
 *  frontage (guns at 9m spacing) instead. */
export function deployableLength(
  kind: DeployableKind, frontage: number, guns = 4,
): number {
  if (kind === 'gabion') return Math.max(16, Math.min(44, (guns - 1) * 9 + 10));
  return Math.max(10, Math.min(52, frontage));
}

/** Placed rect for a work anchored to a unit: centre in front of the
 *  unit along its facing, long axis across the frontage. `rot` is the
 *  THREE group rotation.y buildFeature applies; with rot = -facing
 *  local +x runs along the unit's right and local -z is the front
 *  (toward the enemy), which is the contract scene.ts renders. */
export function deployablePlacement(
  kind: DeployableKind, ux: number, uz: number, facing: number,
  frontage: number, guns = 4,
): { x: number; z: number; w: number; d: number; rot: number; facing: number } {
  const spec = DEPLOYABLES[kind];
  const fx = Math.sin(facing), fz = -Math.cos(facing);
  return {
    x: ux + fx * spec.frontOffset,
    z: uz + fz * spec.frontOffset,
    w: deployableLength(kind, frontage, guns),
    d: spec.depth,
    rot: -facing,
    facing,
  };
}

// ---------------------------------------------------------- geometry
export interface Pt { x: number; z: number }

/** Oriented rect: centre, half extents, facing (compass radians,
 *  0 = north/-z; long axis w runs across the facing). */
export interface ORect { x: number; z: number; hw: number; hd: number; facing: number }

export function rectCorners(r: ORect): Pt[] {
  const rx = Math.cos(r.facing), rz = Math.sin(r.facing); // right
  const fx = Math.sin(r.facing), fz = -Math.cos(r.facing); // front
  const out: Pt[] = [];
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const)
    out.push({
      x: r.x + rx * a * r.hw + fx * b * r.hd,
      z: r.z + rz * a * r.hw + fz * b * r.hd,
    });
  return out;
}

/** Local coords of a point in a rect frame: lat across, dep toward
 *  the front (positive = in front of the centre). */
export function rectLocal(r: ORect, x: number, z: number): { lat: number; dep: number } {
  const dx = x - r.x, dz = z - r.z;
  return {
    lat: dx * Math.cos(r.facing) + dz * Math.sin(r.facing),
    dep: dx * Math.sin(r.facing) - dz * Math.cos(r.facing),
  };
}

export function pointInRect(r: ORect, x: number, z: number, pad = 0): boolean {
  const { lat, dep } = rectLocal(r, x, z);
  return Math.abs(lat) <= r.hw + pad && Math.abs(dep) <= r.hd + pad;
}

/** SAT overlap of two oriented rects, shrunk by `shrink` metres on
 *  each so works/units that merely touch end-to-end are legal. */
export function rectsOverlap(a: ORect, b: ORect, shrink = 0): boolean {
  const axes: Pt[] = [];
  for (const r of [a, b]) {
    axes.push({ x: Math.cos(r.facing), z: Math.sin(r.facing) });
    axes.push({ x: Math.sin(r.facing), z: -Math.cos(r.facing) });
  }
  const ca = rectCorners({ ...a, hw: Math.max(0, a.hw - shrink), hd: Math.max(0, a.hd - shrink) });
  const cb = rectCorners({ ...b, hw: Math.max(0, b.hw - shrink), hd: Math.max(0, b.hd - shrink) });
  for (const ax of axes) {
    let [a0, a1] = [Infinity, -Infinity], [b0, b1] = [Infinity, -Infinity];
    for (const p of ca) { const v = p.x * ax.x + p.z * ax.z; a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
    for (const p of cb) { const v = p.x * ax.x + p.z * ax.z; b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}

// ------------------------------------------------------ deployment zone
export interface DeployZone {
  side: Side;
  /** Axis unit vector from this side's centroid toward the enemy. */
  ax: number; az: number;
  /** Bounds in axis coords: u along axis (toward enemy), v lateral. */
  uMin: number; uMax: number; vMin: number; vMax: number;
  cx: number; cz: number;
}

export const ZONE_FORWARD = 20; // metres past the foremost spawn
export const ZONE_REAR = 30;    // metres behind the rearmost spawn
export const ZONE_LATERAL = 22; // metres past the flank spawns

/** Deployment zone for one side: an oriented rectangle around its
 *  authored spawns, axis toward the enemy centroid. The forward edge
 *  stops ZONE_FORWARD past the foremost spawn, so neither army can
 *  deploy onto the other or across the scripted approach; ambush /
 *  pass / camp battles keep their shape because the zone hugs the
 *  spawns instead of covering half the map. */
export function deploymentZone(
  side: Side, own: Pt[], foe: Pt[],
): DeployZone {
  const cent = (pts: Pt[]) => ({
    x: pts.reduce((s, p) => s + p.x, 0) / Math.max(1, pts.length),
    z: pts.reduce((s, p) => s + p.z, 0) / Math.max(1, pts.length),
  });
  const c = cent(own), e = cent(foe);
  let ax = e.x - c.x, az = e.z - c.z;
  const len = Math.hypot(ax, az) || 1;
  ax /= len; az /= len;
  // Lateral axis: axis rotated so v grows to the side's right when
  // facing the enemy (right of facing (sin,-cos) is (cos,sin); with
  // axis = facing vector, right = (-az, ax) in xz-south coords).
  const vx = -az, vz = ax;
  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  for (const p of own) {
    const u = (p.x - c.x) * ax + (p.z - c.z) * az;
    const v = (p.x - c.x) * vx + (p.z - c.z) * vz;
    uMin = Math.min(uMin, u); uMax = Math.max(uMax, u);
    vMin = Math.min(vMin, v); vMax = Math.max(vMax, v);
  }
  return {
    side, ax, az, cx: c.x, cz: c.z,
    uMin: uMin - ZONE_REAR, uMax: uMax + ZONE_FORWARD,
    vMin: vMin - ZONE_LATERAL, vMax: vMax + ZONE_LATERAL,
  };
}

export function zoneUV(zone: DeployZone, x: number, z: number): { u: number; v: number } {
  const dx = x - zone.cx, dz = z - zone.cz;
  return { u: dx * zone.ax + dz * zone.az, v: dx * -zone.az + dz * zone.ax };
}

export function zonePoint(zone: DeployZone, u: number, v: number): Pt {
  return {
    x: zone.cx + zone.ax * u + -zone.az * v,
    z: zone.cz + zone.az * u + zone.ax * v,
  };
}

export function inZone(zone: DeployZone, x: number, z: number, pad = 0): boolean {
  const { u, v } = zoneUV(zone, x, z);
  return u >= zone.uMin - pad && u <= zone.uMax + pad &&
    v >= zone.vMin - pad && v <= zone.vMax + pad &&
    Math.abs(x) <= 232 && Math.abs(z) <= 172;
}

export function zoneCorners(zone: DeployZone): Pt[] {
  return [
    zonePoint(zone, zone.uMin, zone.vMin), zonePoint(zone, zone.uMax, zone.vMin),
    zonePoint(zone, zone.uMax, zone.vMax), zonePoint(zone, zone.uMin, zone.vMax),
  ];
}

// ------------------------------------------------------------ cover model
export interface WorkLike {
  kind: string; x: number; z: number; w: number; d: number;
  facing?: number; destroyed?: boolean;
}

/** Direct-fire cover a placed work gives a target, from a shooter.
 *  Directional: the shooter must be in front of the work and the
 *  target tucked behind its crest (within the work's length and a
 *  short step behind it). Arcing fire (arc >= DIRECT_ARC_MAX) gets
 *  exactly 0 - arrows fall behind the parapet. Melee never reads
 *  this; meleeCover is pinned 0 in the spec table. */
export function deployableCoverFor(
  work: WorkLike, tx: number, tz: number, sx: number, sz: number,
  arc = 0,
): number {
  if (!isDeployableKind(work.kind) || work.destroyed) return 0;
  if (arc >= DIRECT_ARC_MAX) return 0;
  const facing = work.facing ?? 0;
  const rect: ORect = { x: work.x, z: work.z, hw: work.w / 2, hd: work.d / 2, facing };
  const t = rectLocal(rect, tx, tz);
  // Target behind the crest: front rank a step behind the rear edge
  // up to a formation depth behind it, within the stretched length.
  if (Math.abs(t.lat) > rect.hw + 3) return 0;
  if (t.dep > rect.hd + 1 || t.dep < -rect.hd - 13) return 0;
  const s = rectLocal(rect, sx, sz);
  // Shooter in front of the work (not enfilading from behind/flank
  // beyond the ends): front hemisphere with a little tolerance.
  if (s.dep < 2) return 0;
  if (Math.abs(s.lat) > rect.hw + Math.max(18, s.dep * 0.9)) return 0;
  // Lateral taper at the ends of the stretched work.
  const endTaper = Math.abs(t.lat) <= rect.hw ? 1
    : Math.max(0, 1 - (Math.abs(t.lat) - rect.hw) / 3);
  return DEPLOYABLES[work.kind].directCover * endTaper;
}

/** Best deployable cover over all placed works. */
export function bestDeployableCover(
  works: WorkLike[], tx: number, tz: number, sx: number, sz: number,
  arc = 0,
): { cover: number; kind: DeployableKind | null } {
  let cover = 0, kind: DeployableKind | null = null;
  for (const w of works) {
    const c = deployableCoverFor(w, tx, tz, sx, sz, arc);
    if (c > cover) { cover = c; kind = w.kind as DeployableKind; }
  }
  return { cover, kind };
}

/** Charge effect of a work in front of the defender: earthworks
 *  barely check horse (x0.82, few down), cheval de frise breaks the
 *  charge (x0.25), gabionades sit between. Frontal only. */
export function deployableChargeEffect(
  works: WorkLike[], defX: number, defZ: number,
  cavX: number, cavZ: number,
): { factor: number; cavCasFrac: number; kind: DeployableKind | null } {
  let best: { factor: number; cavCasFrac: number; kind: DeployableKind | null } =
    { factor: 1, cavCasFrac: 0, kind: null };
  for (const w of works) {
    if (!isDeployableKind(w.kind) || w.destroyed) continue;
    // Reuse the cover geometry with arc 0: defender behind, cav in front.
    if (deployableCoverFor(w, defX, defZ, cavX, cavZ, 0) <= 0) continue;
    const spec = DEPLOYABLES[w.kind];
    if (spec.chargeFactor < best.factor)
      best = { factor: spec.chargeFactor, cavCasFrac: spec.cavCasFrac, kind: w.kind };
  }
  return best;
}

/** Crossing speed factor inside a work's rect (movement.ts). */
export function deployableCrossingFactor(
  kind: string, cls: 'foot' | 'mounted' | 'artillery',
): number {
  return isDeployableKind(kind) ? DEPLOYABLES[kind].crossing[cls] : 1;
}

/** Pather cost multiplier for crossing a placed work (orders.ts
 *  snapshots live works into PathOptions.works with this cost).
 *  Destroyed works are rubble: cost 1, and the pather drops them. */
export function deployablePathCost(
  kind: string, cls: 'foot' | 'mounted' | 'artillery' | 'wheeled',
  destroyed = false,
): number {
  if (destroyed || !isDeployableKind(kind)) return 1;
  return DEPLOYABLES[kind].pathCost[cls === 'wheeled' ? 'artillery' : cls];
}

export function workRect(work: WorkLike): ORect {
  return {
    x: work.x, z: work.z, hw: work.w / 2, hd: work.d / 2,
    facing: work.facing ?? 0,
  };
}

// ------------------------------------------------------------ AI plans
export type AIPlanVariant = 'historical' | 'dig-in' | 'refused-flank' | 'forward-guns' | 'deep';

/** Deterministic AI deployment variant from the battle seed and
 *  difficulty: Easy mostly keeps the authored deployment, Normal
 *  digs in or refuses a flank, Hard uses the full set. Same seed +
 *  difficulty = same plan (observer battles skip deployment, so the
 *  balance table is untouched; this only shapes player battles). */
export function aiPlanVariant(seed: number, difficulty: string): AIPlanVariant {
  const r = ((seed ^ 0x9e3779b9) >>> 0) % 100 / 100;
  if (difficulty === 'easy') return r < 0.7 ? 'historical' : 'dig-in';
  if (difficulty === 'hard')
    return r < 0.3 ? 'dig-in' : r < 0.55 ? 'refused-flank'
      : r < 0.8 ? 'forward-guns' : 'deep';
  return r < 0.45 ? 'dig-in' : r < 0.7 ? 'refused-flank'
    : r < 0.85 ? 'forward-guns' : 'deep';
}

export interface AIUnitLike extends DeployUnitLike {
  id: number; x: number; z: number; facing: number; plan: string;
}

export interface AIMove {
  unitId: number; dx: number; dz: number; facing?: number;
  dig?: DeployableKind;
}

/** Pure AI deployment plan: moves (metres, axis coords converted by
 *  the caller through the zone) + dig orders, spending the defender
 *  budget centre-first. Attackers get an echelon/refused-flank shift
 *  but never dig (works are the defender's tool). The runtime
 *  validates every move against zone/terrain/overlap and falls back
 *  to the authored spot, so a plan can never break a scripted setup.
 *  Coordinates here are zone-axis metres: du toward the enemy,
 *  dv to the side's right. */
export function aiDeploymentMoves(
  variant: AIPlanVariant, scenarioId: string, side: Side,
  units: AIUnitLike[], zone: DeployZone, budget: number,
): { moves: AIMove[]; spent: number } {
  const moves: AIMove[] = [];
  if (variant === 'historical') return { moves, spent: 0 };
  const defender = defenderFor(scenarioId) === side;
  const uv = units.map(unit => ({ ...zoneUV(zone, unit.x, unit.z), unit }));
  const vMid = uv.reduce((s, q) => s + q.v, 0) / Math.max(1, uv.length);
  const toWorld = (du: number, dv: number) => ({
    dx: zone.ax * du + -zone.az * dv,
    dz: zone.az * du + zone.ax * dv,
  });
  for (const { unit: u, v } of uv) {
    let du = 0, dv = 0;
    const flankSign = v >= vMid ? 1 : -1;
    if (variant === 'refused-flank') {
      // Strong flank forward, weak flank back, cavalry massed strong.
      if (u.mounted) { du = flankSign > 0 ? 8 : -6; dv = flankSign > 0 ? 10 : -4; }
      else if (!u.artillery && !u.general) du = flankSign > 0 ? 6 : -8;
      else if (u.general) dv = 8;
    } else if (variant === 'forward-guns') {
      if (u.artillery) du = 14;
      else if (!u.mounted && !u.general) du = 4;
      else if (u.mounted) dv = flankSign * 8;
    } else if (variant === 'deep') {
      if (!u.mounted && !u.artillery && !u.general) du = -9;
      else if (u.mounted) { du = -4; dv = flankSign * 6; }
      else if (u.general) du = -6;
    } else if (variant === 'dig-in') {
      if (u.mounted) dv = flankSign * 6;
      else if (!u.artillery && !u.general && defender) du = 3;
    }
    if (du || dv) moves.push({ unitId: u.id, ...toWorld(du, dv) });
  }
  // Dig orders: defender only, centre units first (they cover the
  // approach), artillery gabions before a third earthwork so the
  // guns are not naked. Hard/deep digs everything affordable.
  let spent = 0;
  if (defender && budget > 0) {
    const eligible = uv
      .filter(({ unit }) => deployableOptions(scenarioId, unit).length > 0)
      .sort((a, b) => Math.abs(a.v - vMid) - Math.abs(b.v - vMid));
    const guns = eligible.filter(({ unit }) => unit.artillery);
    const foot = eligible.filter(({ unit }) => !unit.artillery);
    const order: { u: AIUnitLike; kind: DeployableKind }[] = [];
    // Interleave: two earthworks, a gabionade, repeat.
    let fi = 0, gi = 0;
    while (fi < foot.length || gi < guns.length) {
      for (let k = 0; k < 2 && fi < foot.length; k++)
        order.push({ u: foot[fi++].unit, kind: 'earthwork' });
      if (gi < guns.length) order.push({ u: guns[gi++].unit, kind: 'gabion' });
    }
    for (const { u, kind } of order) {
      const cost = DEPLOYABLES[kind].cost;
      if (spent + cost > budget) continue;
      spent += cost;
      const mv = moves.find(m => m.unitId === u.id);
      if (mv) mv.dig = kind;
      else moves.push({ unitId: u.id, dx: 0, dz: 0, dig: kind });
    }
  }
  return { moves, spent };
}

/** Feature kinds a deployment placement may not overlap (solid
 *  authored works/buildings). Trench/redoubt/stakes/fence/hedge are
 *  ground a unit may legitimately deploy in or behind. */
export const DEPLOY_BLOCKING: ReadonlySet<FeatureKind> = new Set([
  'wall', 'building', 'tower', 'gate', 'tent', 'supply',
]);

/** Ambush/scripted setups (Posada column) put enemy spawns inside
 *  the geometric zone rectangle. Deployment placement therefore
 *  also keeps a standoff from every enemy unit: you may rearrange
 *  the ambush, not deploy on top of the column. 24m is inside the
 *  closest authored spawn gap (Vaslui 26m), so every authored
 *  spawn remains a legal deployment spot. */
export const ENEMY_STANDOFF = 24;
export function tooCloseToEnemy(
  x: number, z: number, enemies: { x: number; z: number }[],
): boolean {
  return enemies.some(e => Math.hypot(e.x - x, e.z - z) < ENEMY_STANDOFF);
}
