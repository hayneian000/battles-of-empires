// Map format v1 (docs/MAP_FORMAT.md, docs/map.schema.json): the JSON
// interchange form of a battlefield - height profile, trees (woods
// features/zones with species), walls and every other Feature, zones,
// river/road, deployment zones, objective and (optionally) unit spawns.
// Pure: imports only data/types, so node tests, the arena editor and a
// future standalone editor all validate/convert through this one module.
//
// Design rules:
// - A MapDef converts to a ScenarioDef the engine already runs
//   (scenarioFromMap); the reverse (mapFromScenario) exports any live
//   scenario, lossily only where the engine has no map concept
//   (history/intro/doctrine are not map data).
// - Validation never throws on bad input: validateMap returns every
//   problem with a JSON path, so the editor can list them all at once.
//   parseMap is the throwing convenience for code paths that want it.
// - Coordinates are engine metres: x east, z south, field roughly
//   x -235..235, z -175..175. Facing radians, 0 = north (-z).
import type {
  AIPlan, DeploymentZone, Feature, FeatureKind, ObjectiveDef, RiverSeg,
  RoadSeg, ScenarioDef, ScenarioHeight, Side, UnitSpawn, WoodsSpecies, Zone,
} from './types.ts';

export const MAP_FORMAT = 'boe-map';
export const MAP_VERSION = 1;
/** Playable field bounds the validator enforces (engine camera/bake). */
export const MAP_BOUNDS = { x: 235, z: 175 } as const;

export interface MapFaction {
  name: string; commander: string; banner: string; color: number;
}

export interface MapDef {
  format: typeof MAP_FORMAT;
  version: typeof MAP_VERSION;
  id: string;
  title: string;
  year: string;
  era: string;
  factions: { a: MapFaction; b: MapFaction };
  weather: ScenarioDef['weather'];
  terrainKind: ScenarioDef['terrainKind'];
  /** Legacy procedural variant (only used when height is absent). */
  terrain: number;
  fogDensity: number;
  sunAngle: number;
  /** Explicit ground; absent = HEIGHT_PROFILES[id]/procedural fallback. */
  height?: ScenarioHeight;
  features: Feature[];
  zones: Zone[];
  river?: RiverSeg[];
  road?: RoadSeg[];
  deploymentZones: DeploymentZone[];
  objective: ObjectiveDef;
  /** Optional authored spawns. The arena replaces these with its two
   *  chosen units placed in the deployment zones. */
  units?: UnitSpawn[];
  aiNotes: string;
  signature: string;
}

export interface MapValidation {
  ok: boolean;
  errors: string[];
  warnings: string[];
  map: MapDef | null;
}

export const FEATURE_KINDS: readonly FeatureKind[] = [
  'wall', 'fence', 'woods', 'building', 'tent', 'trench', 'redoubt',
  'gate', 'bridge', 'campfire', 'rockpile', 'tower', 'stakes', 'supply',
  'hedge',
];
export const ZONE_KINDS: readonly Zone['kind'][] = [
  'marsh', 'woods', 'rough', 'stream', 'mud',
];
export const WOODS_SPECIES: readonly WoodsSpecies[] = [
  'pine', 'oak', 'beech', 'coppice', 'orchard', 'poplar',
];
export const OBJECTIVE_TYPES: readonly ObjectiveDef['type'][] = [
  'rout', 'capture', 'hold', 'escape', 'destroy', 'raid', 'survive',
  'checkWithdraw', 'captureHold', 'holdSquare',
];
export const FORMATION_KINDS: readonly string[] = [
  'line', 'column', 'loose', 'square', 'schiltron', 'shieldwall',
  'testudo', 'wedge',
];
export const AI_PLANS: readonly AIPlan[] = [
  'advance', 'hold', 'defend', 'ambush', 'column', 'escape', 'skirmish',
  'flank', 'reserve', 'assault', 'raid', 'counterattack', 'screen',
  'decoy', 'ladder', 'wall',
];
const WEATHERS = ['clear', 'fog', 'night', 'dawn', 'overcast', 'winter'];
const TERRAIN_KINDS = [
  'fields', 'fortress', 'pass', 'marsh', 'camp', 'valley', 'river', 'redoubt',
];
const ROAD_CLASSES = ['track', 'road', 'paved', 'causeway'];
const TOP_KEYS = new Set([
  'format', 'version', 'id', 'title', 'year', 'era', 'factions', 'weather',
  'terrainKind', 'terrain', 'fogDensity', 'sunAngle', 'height', 'features',
  'zones', 'river', 'road', 'deploymentZones', 'objective', 'units',
  'aiNotes', 'signature',
]);

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/** Validate unknown JSON as a map. `knownDefs` (unit def keys ->
 *  formations) enables spawn checks; without it spawns are only
 *  shape-checked, so a map can be validated before defs load. */
export function validateMap(
  input: unknown,
  knownDefs?: Record<string, { formations: string[] }>,
): MapValidation {
  const errors: string[] = [], warnings: string[] = [];
  const err = (path: string, msg: string) => errors.push(`${path}: ${msg}`);
  if (!isObj(input)) {
    return { ok: false, errors: ['$: map must be a JSON object'],
      warnings, map: null };
  }
  for (const k of Object.keys(input))
    if (!TOP_KEYS.has(k)) warnings.push(`$.${k}: unknown key (ignored)`);
  if (input.format !== MAP_FORMAT)
    err('$.format', `must be "${MAP_FORMAT}"`);
  if (input.version !== MAP_VERSION)
    err('$.version', `must be ${MAP_VERSION} (got ${JSON.stringify(input.version)})`);
  const str = (path: string, v: unknown, required = true) => {
    if (v === undefined && !required) return;
    if (typeof v !== 'string' || !v.trim()) err(path, 'must be a non-empty string');
  };
  str('$.id', input.id);
  if (typeof input.id === 'string' && !/^[a-z0-9][a-z0-9-]*$/.test(input.id))
    err('$.id', 'must be lowercase letters/digits/hyphens');
  str('$.title', input.title); str('$.year', input.year); str('$.era', input.era);
  str('$.aiNotes', input.aiNotes, false); str('$.signature', input.signature, false);
  if (!WEATHERS.includes(input.weather as string))
    err('$.weather', `must be one of ${WEATHERS.join('|')}`);
  if (!TERRAIN_KINDS.includes(input.terrainKind as string))
    err('$.terrainKind', `must be one of ${TERRAIN_KINDS.join('|')}`);
  const num = (path: string, v: unknown, lo: number, hi: number,
               required = true) => {
    if (v === undefined && !required) return;
    if (!isNum(v)) { err(path, 'must be a finite number'); return; }
    if (v < lo || v > hi) err(path, `must be in [${lo}, ${hi}] (got ${v})`);
  };
  num('$.terrain', input.terrain ?? 0, 0, 9);
  num('$.fogDensity', input.fogDensity, 0, 0.02);
  num('$.sunAngle', input.sunAngle, -Math.PI * 2, Math.PI * 2);

  // factions
  if (!isObj(input.factions)) err('$.factions', 'must be an object {a, b}');
  else for (const side of ['a', 'b'] as const) {
    const f = input.factions[side], p = `$.factions.${side}`;
    if (!isObj(f)) { err(p, 'must be an object'); continue; }
    str(`${p}.name`, f.name); str(`${p}.commander`, f.commander);
    str(`${p}.banner`, f.banner);
    if (!Number.isInteger(f.color) || (f.color as number) < 0
        || (f.color as number) > 0xffffff)
      err(`${p}.color`, 'must be an integer 0x000000..0xffffff');
  }

  // height profile
  if (input.height !== undefined) {
    const h = input.height, p = '$.height';
    if (!isObj(h)) err(p, 'must be an object');
    else {
      num(`${p}.slopeZ`, h.slopeZ, -0.2, 0.2);
      num(`${p}.micro`, h.micro, 0, 2, false);
      if (!Array.isArray(h.hills)) err(`${p}.hills`, 'must be an array');
      else h.hills.forEach((hill, i) => {
        const hp = `${p}.hills[${i}]`;
        if (!Array.isArray(hill) || hill.length !== 4 || !hill.every(isNum)) {
          err(hp, 'must be [x, z, heightM, sigmaM] numbers'); return;
        }
        num(`${hp}[0]`, hill[0], -MAP_BOUNDS.x, MAP_BOUNDS.x);
        num(`${hp}[1]`, hill[1], -MAP_BOUNDS.z, MAP_BOUNDS.z);
        num(`${hp}[2]`, hill[2], -25, 45);
        num(`${hp}[3]`, hill[3], 4, 400);
      });
      if (h.ridge !== undefined) {
        if (!isObj(h.ridge)) err(`${p}.ridge`, 'must be an object');
        else for (const k of ['westX', 'eastX', 'heightWest', 'heightEast',
          'breakZWest', 'breakZEast', 'softWest', 'softEast', 'flankStart',
          'flankEnd', 'flankDrop', 'riseWest', 'riseEast', 'riseZ',
          'riseSoft'])
          num(`${p}.ridge.${k}`, h.ridge[k], -500, 500);
      }
    }
  } else warnings.push('$.height: absent - ground falls back to the ' +
    'built-in profile for this id / procedural variant');

  const rect = (p: string, f: Record<string, unknown>) => {
    num(`${p}.x`, f.x, -MAP_BOUNDS.x, MAP_BOUNDS.x);
    num(`${p}.z`, f.z, -MAP_BOUNDS.z, MAP_BOUNDS.z);
    num(`${p}.w`, f.w, 0.5, MAP_BOUNDS.x * 2);
    num(`${p}.d`, f.d, 0.5, MAP_BOUNDS.z * 2);
    num(`${p}.rot`, f.rot, -Math.PI * 2, Math.PI * 2, false);
  };
  const woodsSpec = (p: string, w: unknown) => {
    if (w === undefined) return;
    if (!isObj(w)) { err(p, 'must be an object'); return; }
    if (w.species !== undefined
        && !WOODS_SPECIES.includes(w.species as WoodsSpecies))
      err(`${p}.species`, `must be one of ${WOODS_SPECIES.join('|')}`);
    num(`${p}.density`, w.density, 0.1, 2.5, false);
    num(`${p}.undergrowth`, w.undergrowth, 0, 1, false);
  };

  // features (walls, trees/woods, buildings, works...)
  if (!Array.isArray(input.features)) err('$.features', 'must be an array');
  else input.features.forEach((f, i) => {
    const p = `$.features[${i}]`;
    if (!isObj(f)) { err(p, 'must be an object'); return; }
    if (!FEATURE_KINDS.includes(f.kind as FeatureKind))
      err(`${p}.kind`, `must be one of ${FEATURE_KINDS.join('|')}`);
    rect(p, f);
    woodsSpec(`${p}.woods`, f.woods);
    num(`${p}.hp`, f.hp, 1, 100000, false);
    num(`${p}.capacity`, f.capacity, 1, 20, false);
    num(`${p}.deckH`, f.deckH, 0, 20, false);
  });

  // zones
  if (!Array.isArray(input.zones)) err('$.zones', 'must be an array');
  else input.zones.forEach((zn, i) => {
    const p = `$.zones[${i}]`;
    if (!isObj(zn)) { err(p, 'must be an object'); return; }
    if (!ZONE_KINDS.includes(zn.kind as Zone['kind']))
      err(`${p}.kind`, `must be one of ${ZONE_KINDS.join('|')}`);
    num(`${p}.x`, zn.x, -MAP_BOUNDS.x, MAP_BOUNDS.x);
    num(`${p}.z`, zn.z, -MAP_BOUNDS.z, MAP_BOUNDS.z);
    num(`${p}.r`, zn.r, 1, 300);
    woodsSpec(`${p}.woods`, zn.woods);
    num(`${p}.wetness`, zn.wetness, 0, 1, false);
    num(`${p}.falloff`, zn.falloff, 0, 120, false);
    if (zn.points !== undefined) {
      if (!Array.isArray(zn.points) || zn.points.length < 3
          || !zn.points.every(pt => Array.isArray(pt) && pt.length === 2
            && pt.every(isNum)))
        err(`${p}.points`, 'must be >=3 [x, z] number pairs');
    }
  });
  // Woods feature without a matching woods zone (or vice versa) still
  // bakes (max canopy), but tree placement reads both - warn, not error.
  if (Array.isArray(input.features) && Array.isArray(input.zones)) {
    const fw = input.features.some(f => isObj(f) && f.kind === 'woods');
    const zw = input.zones.some(z => isObj(z) && z.kind === 'woods');
    if (fw !== zw) warnings.push('woods: feature/zone mismatch - author ' +
      'both a woods feature and a woods zone with the same species spec');
  }

  // river / road segment chains
  const segs = (name: 'river' | 'road') => {
    const list = input[name];
    if (list === undefined) return;
    if (!Array.isArray(list)) { err(`$.${name}`, 'must be an array'); return; }
    list.forEach((r, i) => {
      const p = `$.${name}[${i}]`;
      if (!isObj(r)) { err(p, 'must be an object'); return; }
      num(`${p}.x1`, r.x1, -MAP_BOUNDS.x - 60, MAP_BOUNDS.x + 60);
      num(`${p}.z1`, r.z1, -MAP_BOUNDS.z - 60, MAP_BOUNDS.z + 60);
      num(`${p}.x2`, r.x2, -MAP_BOUNDS.x - 60, MAP_BOUNDS.x + 60);
      num(`${p}.z2`, r.z2, -MAP_BOUNDS.z - 60, MAP_BOUNDS.z + 60);
      num(`${p}.width`, r.width, 0.5, 80, name === 'river');
      if (name === 'river') {
        num(`${p}.width2`, r.width2, 0.5, 80, false);
        num(`${p}.depth`, r.depth, 0, 6, false);
        num(`${p}.depth2`, r.depth2, 0, 6, false);
        num(`${p}.current`, r.current, 0, 3, false);
      } else if (r.cls !== undefined && !ROAD_CLASSES.includes(r.cls as string))
        err(`${p}.cls`, `must be one of ${ROAD_CLASSES.join('|')}`);
    });
  };
  segs('river'); segs('road');

  // deployment zones: at least one per side, so arena/editor placement
  // never has to guess. Opposite zones overlapping is a warning (a
  // deliberate meeting engagement), same-side overlap is fine.
  if (!Array.isArray(input.deploymentZones) || !input.deploymentZones.length)
    err('$.deploymentZones', 'must be a non-empty array');
  else {
    const seen = new Set<string>();
    input.deploymentZones.forEach((dz, i) => {
      const p = `$.deploymentZones[${i}]`;
      if (!isObj(dz)) { err(p, 'must be an object'); return; }
      if (dz.side !== 'a' && dz.side !== 'b')
        err(`${p}.side`, 'must be "a" or "b"');
      else seen.add(dz.side);
      rect(p, dz);
    });
    for (const side of ['a', 'b'])
      if (!seen.has(side))
        err('$.deploymentZones', `no zone for side "${side}"`);
    const zones = input.deploymentZones.filter(isObj);
    for (const a of zones) for (const b of zones)
      if (a.side === 'a' && b.side === 'b'
          && Math.abs((a.x as number) - (b.x as number))
            < ((a.w as number) + (b.w as number)) / 2
          && Math.abs((a.z as number) - (b.z as number))
            < ((a.d as number) + (b.d as number)) / 2)
        warnings.push('$.deploymentZones: side a and b zones overlap');
  }

  // objective
  if (!isObj(input.objective)) err('$.objective', 'must be an object');
  else {
    const o = input.objective;
    if (!OBJECTIVE_TYPES.includes(o.type as ObjectiveDef['type']))
      err('$.objective.type', `must be one of ${OBJECTIVE_TYPES.join('|')}`);
    str('$.objective.textA', o.textA); str('$.objective.textB', o.textB);
    num('$.objective.x', o.x, -MAP_BOUNDS.x, MAP_BOUNDS.x, false);
    num('$.objective.z', o.z, -MAP_BOUNDS.z, MAP_BOUNDS.z, false);
    num('$.objective.r', o.r, 1, 200, false);
    num('$.objective.seconds', o.seconds, 1, 100000, false);
    if ((o.type === 'capture' || o.type === 'captureHold'
        || o.type === 'holdSquare')
        && (o.x === undefined || o.z === undefined))
      err('$.objective', `${o.type} needs x/z (the held point)`);
  }

  // optional authored spawns
  if (input.units !== undefined) {
    if (!Array.isArray(input.units)) err('$.units', 'must be an array');
    else input.units.forEach((u, i) => {
      const p = `$.units[${i}]`;
      if (!isObj(u)) { err(p, 'must be an object'); return; }
      str(`${p}.def`, u.def);
      if (u.side !== 'a' && u.side !== 'b') err(`${p}.side`, 'must be "a" or "b"');
      num(`${p}.x`, u.x, -MAP_BOUNDS.x, MAP_BOUNDS.x);
      num(`${p}.z`, u.z, -MAP_BOUNDS.z, MAP_BOUNDS.z);
      num(`${p}.facing`, u.facing, -Math.PI * 2, Math.PI * 2);
      if (u.plan !== undefined && !AI_PLANS.includes(u.plan as AIPlan))
        err(`${p}.plan`, `must be one of ${AI_PLANS.join('|')}`);
      num(`${p}.scale`, u.scale, 0.1, 4, false);
      const def = knownDefs && typeof u.def === 'string'
        ? knownDefs[u.def] : undefined;
      if (knownDefs && typeof u.def === 'string' && !def)
        err(`${p}.def`, `unknown unit def "${u.def}"`);
      if (u.formation !== undefined
          && !FORMATION_KINDS.includes(u.formation as string))
        err(`${p}.formation`,
          `must be one of ${FORMATION_KINDS.join('|')}`);
      else if (def && u.formation !== undefined
          && !def.formations.includes(u.formation as string))
        // Warning, not error: the engine trusts spawn.formation and
        // authored battles use off-list formations (Posada archers in
        // column). The arena picker only offers on-list formations.
        warnings.push(`${p}.formation: "${String(u.formation)}" not in ` +
          `${String(u.def)} formations (${def.formations.join('/')})`);
    });
  }

  const ok = errors.length === 0;
  return { ok, errors, warnings, map: ok ? normalizeMap(input) : null };
}

/** Fill defaults + deep-copy, so callers can mutate the result freely
 *  and roundtrips are stable (serialize -> parse -> serialize). */
function normalizeMap(input: Record<string, unknown>): MapDef {
  const m = structuredClone(input) as unknown as MapDef;
  m.terrain = m.terrain ?? 0;
  m.aiNotes = m.aiNotes ?? '';
  m.signature = m.signature ?? '';
  m.features = m.features ?? [];
  m.zones = m.zones ?? [];
  return m;
}

/** Parse + validate, throwing one Error listing every problem. */
export function parseMap(
  json: string | unknown,
  knownDefs?: Record<string, { formations: string[] }>,
): MapDef {
  let input: unknown = json;
  if (typeof json === 'string') {
    try { input = JSON.parse(json); }
    catch (e) { throw new Error(`map JSON does not parse: ${(e as Error).message}`); }
  }
  const v = validateMap(input, knownDefs);
  if (!v.ok || !v.map)
    throw new Error(`invalid map:\n  ${v.errors.join('\n  ')}`);
  return v.map;
}

/** Stable JSON export (2-space, trailing newline) for files/clipboard. */
export function serializeMap(map: MapDef): string {
  return JSON.stringify(map, null, 2) + '\n';
}

/** Map -> engine scenario. `units` overrides the map's authored spawns
 *  (the arena's two chosen units); without either, the scenario has no
 *  units and startBattle would field empty armies - callers that need
 *  troops pass units or author them in the map. */
export function scenarioFromMap(map: MapDef, units?: UnitSpawn[]): ScenarioDef {
  return {
    id: map.id, title: map.title, year: map.year, era: map.era,
    factionA: map.factions.a.name, factionB: map.factions.b.name,
    commanderA: map.factions.a.commander,
    commanderB: map.factions.b.commander,
    bannerA: map.factions.a.banner, bannerB: map.factions.b.banner,
    colorA: map.factions.a.color, colorB: map.factions.b.color,
    terrain: map.terrain, terrainKind: map.terrainKind,
    weather: map.weather, fogDensity: map.fogDensity,
    sunAngle: map.sunAngle,
    objective: structuredClone(map.objective),
    features: structuredClone(map.features),
    zones: structuredClone(map.zones),
    river: map.river ? structuredClone(map.river) : undefined,
    road: map.road ? structuredClone(map.road) : undefined,
    units: structuredClone(units ?? map.units ?? []),
    aiNotes: map.aiNotes, signature: map.signature,
    heightProfile: map.height ? structuredClone(map.height) : undefined,
    deploymentZones: structuredClone(map.deploymentZones),
  };
}

/** Engine scenario -> map export. Deployment zones default to each
 *  side's spawn bounding box (padded) when the scenario carries none,
 *  so exporting a historical battle still yields a valid map. Height
 *  is exported only when the scenario carries an explicit profile;
 *  historical ground lives in HEIGHT_PROFILES[id] and the exported
 *  map keeps the same id, so it resolves identically in-engine. */
export function mapFromScenario(sc: ScenarioDef): MapDef {
  const zones = sc.deploymentZones?.length
    ? structuredClone(sc.deploymentZones)
    : (['a', 'b'] as Side[]).map(side => {
        const spawns = sc.units.filter(u => u.side === side);
        if (!spawns.length)
          return { side, x: 0, z: side === 'a' ? 90 : -90, w: 160, d: 60 };
        const xs = spawns.map(u => u.x), zs = spawns.map(u => u.z);
        const x0 = Math.min(...xs), x1 = Math.max(...xs);
        const z0 = Math.min(...zs), z1 = Math.max(...zs);
        return {
          side, x: (x0 + x1) / 2, z: (z0 + z1) / 2,
          w: Math.min(MAP_BOUNDS.x * 2, Math.max(60, x1 - x0 + 60)),
          d: Math.min(MAP_BOUNDS.z * 2, Math.max(50, z1 - z0 + 50)),
        };
      });
  return {
    format: MAP_FORMAT, version: MAP_VERSION,
    id: sc.id, title: sc.title, year: sc.year, era: sc.era,
    factions: {
      a: { name: sc.factionA, commander: sc.commanderA,
        banner: sc.bannerA, color: sc.colorA },
      b: { name: sc.factionB, commander: sc.commanderB,
        banner: sc.bannerB, color: sc.colorB },
    },
    weather: sc.weather, terrainKind: sc.terrainKind, terrain: sc.terrain,
    fogDensity: sc.fogDensity, sunAngle: sc.sunAngle,
    height: sc.heightProfile ? structuredClone(sc.heightProfile) : undefined,
    features: structuredClone(sc.features),
    zones: structuredClone(sc.zones),
    river: sc.river ? structuredClone(sc.river) : undefined,
    road: sc.road ? structuredClone(sc.road) : undefined,
    deploymentZones: zones,
    objective: structuredClone(sc.objective),
    units: structuredClone(sc.units),
    aiNotes: sc.aiNotes, signature: sc.signature,
  };
}

/** First deployment zone for a side (arena spawn point). */
export function deploymentZoneFor(map: MapDef, side: Side): DeploymentZone {
  const dz = map.deploymentZones.find(z => z.side === side);
  if (!dz) throw new Error(`map ${map.id}: no deployment zone for side ${side}`);
  return dz;
}
