// Test arena (lane R): any two unit defs, instant 1v1, on flat / hill /
// woods / wall ground - or on any imported map-format battlefield.
// Pure builder + URL-param parsing; menu.ts owns the DOM, debug.ts the
// __game probes. The arena is an ordinary ScenarioDef (id 'arena' or
// the imported map's id) with exactly two spawns, so combat, morale,
// AI, observer and results all run unmodified.
import {
  deploymentZoneFor, scenarioFromMap, type MapDef,
} from './map-format.ts';
import type { ScenarioDef, Side, UnitSpawn } from './types.ts';
import { UNITS } from './units/index.ts';

export type ArenaTerrain = 'flat' | 'hill' | 'woods' | 'wall';
export const ARENA_TERRAINS: readonly ArenaTerrain[] = [
  'flat', 'hill', 'woods', 'wall',
];

export interface ArenaOpts {
  /** Unit def keys (any of UNITS). */
  a: string;
  b: string;
  /** Starting formations; must be in each def's formations list.
   *  Absent/invalid falls back to the def's first formation. */
  formA?: string;
  formB?: string;
  /** Side the player commands; 'ai' = watch both AI (observer). */
  side: Side | 'ai';
  terrain: ArenaTerrain;
  /** Imported map overriding the terrain preset. */
  map?: MapDef;
  /** Battle seed (startBattle explicit seed). */
  seed: number;
  /** Spawn separation in metres for presets (map zones win if map). */
  separation: number;
  /** Men multiplier for both units (spawn scale). */
  scale: number;
}

export const ARENA_DEFAULTS: ArenaOpts = {
  a: 'legionary', b: 'falxman', side: 'a', terrain: 'flat',
  seed: 12345, separation: 100, scale: 1,
};

/** Clamp/validate raw opts (URL params, debug calls, panel state) into
 *  a runnable ArenaOpts. Unknown defs/terrain fall back to defaults
 *  rather than throwing - a typo'd debug URL still opens the arena. */
export function normalizeArenaOpts(raw: Partial<ArenaOpts> = {}): ArenaOpts {
  const def = (k: unknown, fallback: string) =>
    typeof k === 'string' && UNITS[k] ? k : fallback;
  const form = (k: unknown, defKey: string) =>
    typeof k === 'string' && UNITS[defKey].formations.includes(k)
      ? k : UNITS[defKey].formations[0];
  const a = def(raw.a, ARENA_DEFAULTS.a);
  const b = def(raw.b, ARENA_DEFAULTS.b);
  const clampNum = (v: unknown, lo: number, hi: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.min(hi, Math.max(lo, v)) : fallback;
  return {
    a, b,
    formA: form(raw.formA, a),
    formB: form(raw.formB, b),
    side: raw.side === 'b' || raw.side === 'ai' ? raw.side : 'a',
    terrain: ARENA_TERRAINS.includes(raw.terrain as ArenaTerrain)
      ? raw.terrain as ArenaTerrain : 'flat',
    map: raw.map,
    seed: (typeof raw.seed === 'number' && Number.isFinite(raw.seed)
      ? raw.seed : ARENA_DEFAULTS.seed) >>> 0,
    separation: clampNum(raw.separation, 30, 240, ARENA_DEFAULTS.separation),
    scale: clampNum(raw.scale, 0.25, 3, 1),
  };
}

/** ?arena&a=legionary&b=knight&side=b&formA=shieldwall&terrain=hill
 *  &seed=7&sep=80&scale=1.5&ai=1 - returns null when ?arena is absent,
 *  so menu.ts can call it unconditionally at wire-up. */
export function arenaOptsFromParams(
  params: URLSearchParams,
): ArenaOpts | null {
  if (!params.has('arena')) return null;
  const num = (k: string) => {
    const v = params.get(k);
    return v === null ? undefined : Number(v);
  };
  return normalizeArenaOpts({
    a: params.get('a') ?? undefined,
    b: params.get('b') ?? undefined,
    formA: params.get('formA') ?? undefined,
    formB: params.get('formB') ?? undefined,
    side: params.has('ai') ? 'ai'
      : params.get('side') === 'b' ? 'b' : 'a',
    terrain: (params.get('terrain') ?? undefined) as ArenaOpts['terrain'],
    seed: num('seed'),
    separation: num('sep'),
    scale: num('scale'),
  });
}

/** Shareable debug URL query for an arena setup (inverse of above). */
export function arenaParams(opts: ArenaOpts): string {
  const o = normalizeArenaOpts(opts);
  const p = new URLSearchParams({
    arena: '1', a: o.a, b: o.b, terrain: o.terrain,
    seed: String(o.seed), sep: String(o.separation),
  });
  if (o.formA) p.set('formA', o.formA);
  if (o.formB) p.set('formB', o.formB);
  if (o.side === 'ai') p.set('ai', '1');
  else if (o.side === 'b') p.set('side', 'b');
  if (o.scale !== 1) p.set('scale', String(o.scale));
  return '?' + p.toString();
}

/** The four preset grounds as map-format battlefields. Side a forms up
 *  south (+z) facing north, side b north facing south, `separation`
 *  metres apart. Hill: crest under b (defender's high ground - swap
 *  sides to attack uphill). Woods: oak block between the units.
 *  Wall: fortress curtain + gate across the middle, b behind it. */
export function arenaMap(
  terrain: ArenaTerrain, separation = ARENA_DEFAULTS.separation,
): MapDef {
  const half = Math.min(120, Math.max(15, separation / 2));
  const base: MapDef = {
    format: 'boe-map', version: 1,
    id: 'arena', title: `Test Arena (${terrain})`,
    year: 'Arena', era: 'Test',
    factions: {
      a: { name: 'Arena A', commander: 'Tester A', banner: 'eagle', color: 0xa52a22 },
      b: { name: 'Arena B', commander: 'Tester B', banner: 'cross', color: 0x3d5a80 },
    },
    weather: 'clear', terrainKind: 'fields', terrain: 0,
    fogDensity: 0.0016, sunAngle: 0.8,
    height: { slopeZ: 0, hills: [], micro: 0 },
    features: [], zones: [],
    deploymentZones: [
      { side: 'a', x: 0, z: half, w: 160, d: 50, label: 'A deployment' },
      { side: 'b', x: 0, z: -half, w: 160, d: 50, label: 'B deployment' },
    ],
    objective: {
      type: 'rout',
      textA: 'Arena: rout the opposing unit.',
      textB: 'Arena: rout the opposing unit.',
    },
    aiNotes: 'Arena: the non-player unit advances; watch mode both advance.',
    signature: 'One unit against one unit, chosen defs/formations/ground/seed.',
  };
  if (terrain === 'hill') {
    // Crest under b's deployment, gentle enough to charge up/down.
    base.height = { slopeZ: 0, micro: 0.05,
      hills: [[0, -half, 8, 55], [-120, -half - 30, 3, 80], [120, half + 20, 1.5, 90]] };
  } else if (terrain === 'woods') {
    const woods = { species: 'oak' as const, density: 1, undergrowth: 0.5 };
    base.features = [{ kind: 'woods', x: 0, z: 0, w: 110, d: 46, woods }];
    base.zones = [{ x: 0, z: 0, r: 52, kind: 'woods', woods }];
    base.height = { slopeZ: 0, hills: [[-140, 0, 2, 90], [140, 0, 2, 90]], micro: 0.1 };
  } else if (terrain === 'wall') {
    base.terrainKind = 'fortress';
    base.features = [
      { kind: 'wall', x: -58, z: 0, w: 100, d: 5, label: 'Curtain wall' },
      { kind: 'wall', x: 58, z: 0, w: 100, d: 5, label: 'Curtain wall' },
      { kind: 'gate', x: 0, z: 0, w: 16, d: 6, label: 'Gatehouse' },
      { kind: 'tower', x: -108, z: 0, w: 12, d: 12 },
      { kind: 'tower', x: 108, z: 0, w: 12, d: 12 },
    ];
    // Inside the fortress is north (b's side): objective point tells
    // walls.ts/scene.ts which face is the parapet side. Rout still
    // decides the arena; the point is geometry metadata here.
    base.objective = { ...base.objective, x: 0, z: -half, r: 30 };
  }
  return base;
}

/** The two spawns for an arena setup on a map: zone centres, facing
 *  each other. Player unit holds (orders are the test); the AI unit
 *  advances. Watch mode: both advance. Generals keep their tag so
 *  morale aura/death rules apply. */
export function arenaSpawns(opts: ArenaOpts, map: MapDef): UnitSpawn[] {
  const o = normalizeArenaOpts(opts);
  const za = deploymentZoneFor(map, 'a');
  const zb = deploymentZoneFor(map, 'b');
  const facingTo = (from: { x: number, z: number },
                    to: { x: number, z: number }) =>
    Math.atan2(to.x - from.x, -(to.z - from.z));
  const mk = (defKey: string, side: Side, formation: string | undefined,
              zone: { x: number, z: number },
              foe: { x: number, z: number }): UnitSpawn => ({
    def: defKey, side, x: zone.x, z: zone.z,
    facing: facingTo(zone, foe),
    formation,
    plan: o.side === 'ai' || o.side !== side ? 'advance' : 'hold',
    scale: o.scale,
    name: `${UNITS[defKey].name} (${side.toUpperCase()})`,
    tag: UNITS[defKey].general ? 'general' : undefined,
  });
  return [
    mk(o.a, 'a', o.formA, za, zb),
    mk(o.b, 'b', o.formB, zb, za),
  ];
}

/** Full arena scenario for startBattle. With opts.map the imported
 *  battlefield is used as-is (its authored units replaced by the two
 *  arena units in its deployment zones). */
export function arenaScenario(raw: Partial<ArenaOpts> = {}): {
  opts: ArenaOpts; map: MapDef; scenario: ScenarioDef;
} {
  const opts = normalizeArenaOpts(raw);
  const map = opts.map ?? arenaMap(opts.terrain, opts.separation);
  const scenario = scenarioFromMap(map, arenaSpawns(opts, map));
  if (!opts.map) {
    scenario.title = `Test Arena: ${UNITS[opts.a].name} vs ${UNITS[opts.b].name}`;
    scenario.factionA = UNITS[opts.a].name;
    scenario.factionB = UNITS[opts.b].name;
  }
  return { opts, map, scenario };
}

/** One-line def summary for the arena panel / stats readout. */
export function arenaDefSummary(defKey: string): string {
  const d = UNITS[defKey];
  if (!d) return `${defKey}: unknown def`;
  const arm = d.artillery ? `artillery ${d.artillery}`
    : d.missile ? `missile ${d.missile}` : 'melee';
  return `${d.name}: ${d.men} men, morale ${d.morale}, quality ${d.quality}, ` +
    `armor ${d.armor}, shield ${d.shield}, melee ${d.melee}, ` +
    `charge ${d.charge}, speed ${d.speed}, ${arm}` +
    `${d.mounted ? ', mounted' : ''}${d.general ? ', general' : ''}, ` +
    `formations ${d.formations.join('/')}`;
}
