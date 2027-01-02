// Shared data types. Imports nothing; every data file is typed by these.
// Code-split phase 2 (CODE_SPLIT_SCOPE.md 3.4): moved verbatim from the
// pre-split data files; values unchanged (tests/data-snapshot.json).



export interface WeaponDef {
  name: string; range: number; reload: number; // seconds
  sigma: number;        // angular spread multiplier (1 = smoothbore musket)
  penetration: number;  // 0..1 vs armor/shield
  arc: number;          // 0 flat, 1 high arcing (bows)
  speed: number;        // projectile m/s (visual travel)
  ammo: number;         // volleys
  smoke: number;        // 0..1 powder smoke
  /** Handled exactly like this other weapon: ranks, loading drill, model.
   *  Read it through weaponKind(), never by key. */
  like?: string;
  note: string;
}

export interface ArtilleryDef {
  name: string; range: number; reload: number; speed: number; guns: number;
  canisterRange: number; // 0 = none
  bolt: boolean;         // ballista bolt vs round shot
  note: string;
}

// Scenario definitions: maps, deployments, objectives, AI plans, weather.
// The engine (main.ts) is generic; battles are data. Coordinates: metres,
// x east, z south (so -z is north, up on the minimap). Battlefield roughly
// x -220..220, z -160..160, compressed from real ground (see briefings).

export type Side = 'a' | 'b';

export type AIPlan = 'advance'|'hold'|'defend'|'ambush'|'column'|'escape'|'skirmish'|'flank'|'reserve'|'assault'|'raid'|'counterattack'|'screen'|'decoy'|'ladder'|'wall';

export interface UnitSpawn {
  def: string; side: Side; x: number; z: number; facing: number; // radians, 0 = north(-z), clockwise
  name?: string; plan?: AIPlan; formation?: string; hidden?: boolean; tag?: string; scale?: number; onWall?: boolean;
}

export type FeatureKind = 'wall'|'fence'|'woods'|'building'|'tent'|'trench'|'redoubt'|'gate'|'bridge'|'campfire'|'rockpile'|'tower'|'stakes'|'supply'|'hedge'|'earthwork'|'gabion'|'cheval';
// 'earthwork'|'gabion'|'cheval' (deployment phase): player/AI-placed
// field works, never authored in battle data (yet). Contract with the
// earthworks visual lane: w = length across the frontage (stretched
// with the regiment), d = depth, rot = -facing (THREE rotation.y, so
// local +x runs along the owner's right and local -z is the FRONT,
// toward the enemy), facing = compass radians the work faces,
// side = owning side, tag = 'deploy:<side>:<unitId>:<kind>'.
// Numbers (cover/charge/hp/collider) live in src/deployment-core.ts.
// 'hedge' (spec s3.4): linear hedgerow bank, authored as a thin rect
// (long side = length, short side ~5m); gaps between segments are
// the gates cavalry/guns must use. Numbers: HEDGE in terrain-field.ts.

// Lane C woods authoring (spec s3.2). The spec type lives here with the
// other authoring types so data/ imports nothing; src/woods.ts (sim)
// holds the species numbers and re-exports these types. All optional:
// absent species falls back to the scenario default (woods.ts
// SCENARIO_SPECIES, injected at bake in terrain.ts), density is a
// multiplier on species density (0.3 sparse .. 1.6 dense), undergrowth
// overrides the species default (0..1).
export type WoodsSpecies = 'pine'|'oak'|'beech'|'coppice'|'orchard'|'poplar';
export interface WoodsSpec {
  species?: WoodsSpecies;
  density?: number;
  undergrowth?: number;
}

export interface Feature {
  kind: FeatureKind; x: number; z: number; w: number; d: number; rot?: number; label?: string; tag?: string;
  // Deployable works only: compass facing (front toward enemy) and
  // owning side. See FeatureKind note above.
  facing?: number; side?: Side;
  // Lane D bridge data (spec s3.3): men abreast the deck carries,
  // deck height above water, hit points. `ford: true` = bridge-kind
  // feature that is really a ford sill (Bannockburn), no deck raised.
  capacity?: number; deckH?: number; hp?: number; ford?: boolean;
  // Lane C woods only: species/density/undergrowth; absent = scenario
  // default species.
  woods?: WoodsSpec;
}

export interface Zone {
  x: number; z: number; r: number; kind: 'marsh'|'woods'|'rough'|'stream'|'mud';
  // Lane D marsh/mud polygon for the terrain bake (wetness gradient
  // across `falloff` metres, peak `wetness` at the core). x/z/r stay
  // the legacy circle zoneAt consumers read.
  points?: [number, number][]; wetness?: number; falloff?: number;
  // Lane C woods only: species/density/undergrowth. Author the same
  // spec as the matching woods feature - the bake takes the max canopy
  // of zone + feature, so a default-species zone would override an
  // authored orchard/coppice feature.
  woods?: WoodsSpec;
}

// Lane D water/roads data (spec s3.3/s3.4), baked by terrain-field.ts:
// a river is a meander chain of segments with per-vertex width/depth
// (width/depth at x1,z1, width2/depth2 at x2,z2). Depth classes:
// ford <=0.6m, wade 0.6-1.1m, deep >1.1m impassable except bridge/ford.
export interface RiverSeg {
  x1: number; z1: number; x2: number; z2: number; width: number;
  width2?: number; depth?: number; depth2?: number;
  ford?: boolean; current?: number; name?: string;
}
export type RoadClass = 'track'|'road'|'paved'|'causeway';
export interface RoadSeg {
  x1: number; z1: number; x2: number; z2: number;
  cls?: RoadClass; width?: number; // corridor full width, metres
}

// Authored height profile carried by a scenario/map (map format v1,
// docs/MAP_FORMAT.md). Structurally heightmap.HeightProfile; duplicated
// here so data/ imports nothing. When present it wins over the
// HEIGHT_PROFILES[id] lookup and the procedural fallback, which is what
// makes an imported/arena map's ground reproducible. hills entries are
// [x, z, heightM, sigmaM] gaussians; micro is the analytic micro-noise
// amplitude (default 0.35, 0 = billiard flat before the bake's bounded
// micro-relief). ridge is the Hastings-style logistic escarpment.
export interface ScenarioHeight {
  slopeZ: number;
  hills: [number, number, number, number][];
  micro?: number;
  ridge?: {
    westX: number; eastX: number;
    heightWest: number; heightEast: number;
    breakZWest: number; breakZEast: number;
    softWest: number; softEast: number;
    flankStart: number; flankEnd: number; flankDrop: number;
    riseWest: number; riseEast: number; riseZ: number; riseSoft: number;
  };
}

// Deployment zone (map format v1): where a side may/must form up.
// The arena spawns its two units at the zone centres; a future
// deployment phase / editor reads the rects. rot radians, as Feature.
export interface DeploymentZone {
  side: Side; x: number; z: number; w: number; d: number;
  rot?: number; label?: string;
}

export interface ObjectiveDef {
  type: 'rout'|'capture'|'hold'|'escape'|'destroy'|'raid'|'survive'|'checkWithdraw'|'captureHold'|'holdSquare';
  x?: number; z?: number; r?: number; seconds?: number;
  // Exit definition for objectives whose x/z is not the exit (raid: x/z is
  // the sultan's tent, exitX/exitZ/exitR is where Vlad must get out).
  // Single source of truth: objectives.ts checks it, ai.ts orders to it.
  exitX?: number; exitZ?: number; exitR?: number;
  textA: string; textB: string;
}

export interface ScenarioDef {
  id: string; title: string; year: string; era: string;
  /** Trait ids for this battle, when they are not the ones registered for its id. */
  factionIds?: { a: string; b: string };
  factionA: string; factionB: string; commanderA: string; commanderB: string;
  bannerA: string; bannerB: string; // glyph keys: eagle aurochs crescent cross dragon sun lion
  colorA: number; colorB: number;
  terrain: number; // base variant
  terrainKind: 'fields'|'fortress'|'pass'|'marsh'|'camp'|'valley'|'river'|'redoubt';
  weather: 'clear'|'fog'|'night'|'dawn'|'overcast'|'winter';
  fogDensity: number; sunAngle: number; // radians azimuth
  objective: ObjectiveDef;
  features: Feature[]; zones: Zone[];
  river?: RiverSeg[];
  road?: RoadSeg[];
  // Map-format ground (arena/imported maps): explicit height profile +
  // deployment zones. Absent on the 12 historical battles, whose ground
  // stays HEIGHT_PROFILES[id] + terrain-kind shaping.
  heightProfile?: ScenarioHeight;
  deploymentZones?: DeploymentZone[];
  units: UnitSpawn[];
  aiNotes: string;
  signature: string; // signature mechanism, shown in briefing
  intro?: CinematicIntro; // optional in-engine intro (src/cinematic.ts)
}

// ------------------------------------------------- cinematic intro data
// Data-driven Attila-style intro: letterbox, camera spline shots over the
// real deployment, units marching/idling at offsets from their spawn,
// weather, subtitles. The engine (src/cinematic.ts) snapshots the whole
// deployment and restores it exactly under the closing fade, so a shot may
// march a unit away from spawn (e.g. archers advancing to replant stakes)
// without touching the battle that follows. Coordinates are the scenario's
// own metres; cam yaw/pitch/dist are G.cam's (yaw 0 = camera south of the
// target looking north, pitch/dist clamped by scene.applyCamera).
export interface CinematicCamKey { x: number; z: number; yaw: number; dist: number; pitch: number }

export interface CinematicMove {
  side: Side;
  defs?: string[]; // unit def keys; omitted = whole side
  from: [number, number]; // [dx, dz] offset from spawn at shot start
  to: [number, number];   // offset at shot end (equal = idle in place)
}

export type CinematicSound = 'drum'|'drums'|'horn'|'hornLow'|'volley'|'thud';

export interface CinematicShot {
  id: string;
  dur: number; // seconds
  subtitle: string; // original narration text, shown in the letterbox
  subtitleB?: string; // caption variant when the player commands side b
  cam: CinematicCamKey[]; // spline keys, first -> ... -> last
  cut?: boolean; // hard cut (brief black dip) instead of a continuous move
  titleCard?: boolean; // big title + dateline over this shot
  endAtPlayerCam?: boolean; // last key replaced by the player's start camera
  rain?: number; // 0..1 rain intensity for this shot
  fog?: number; // fog density override for this shot
  dawn?: number; // 0 = pre-dawn gloom, 1 = full overcast morning
  bannerSide?: Side; // banners of this side loom large (close-up shots)
  volley?: { from: Side; at: number }; // arrow-volley silhouette at shot time `at`
  sound?: { kind: CinematicSound; at: number }[]; // synthesized cues, shot-local seconds
  moves?: CinematicMove[];
}

export interface CinematicIntro {
  id: string;
  title: string;    // title card, e.g. "AGINCOURT"
  dateline: string; // letterbox date card, e.g. "25 October 1415"
  place: string;    // under the dateline
  mud?: boolean;    // wet-ground sheen/puddles on the field
  swapForSideB?: [string, string]; // shot ids swapped when playing side b
  shots: CinematicShot[];
}

// Historical flavor for Battles of Empires.
// Numbers are given with their uncertainty on purpose. See docs/SOURCES.md
// and docs/BATTLE_RESEARCH.md for sources, disputes, and map grounding.

export interface BattleHistory {
  id: string;
  title: string;
  year: string;
  era: string;
  hook: string;
  briefing: string[];
  forces: string;
  whatHappened: string;
  whyItMatters: string;
  /** Side whose story the aftermath pair tells (lane 3i audit):
   *  aftermathWin is shown when THIS side wins, aftermathLose when
   *  the other side wins, whoever the player commanded - including
   *  neutral AI-vs-AI. Both texts are therefore written in neutral
   *  third person, never addressed to the protagonist as "you".
   *  Sarmizegetusa is the one 'b' (Dacians); the rest are 'a'. */
  protagonistSide: Side;
  aftermathWin: string;
  aftermathLose: string;
  uncertainty: string;
  commanders: { a: string; b: string };
  unitNotes: Record<string, string>;
  dateLine: string;
  placeLine: string;
  geography: string;
  deployment: string;
  compression: string;
}

export type HatType = 'helmet'|'shako'|'turban'|'cap'|'furcap'|'tricorn'|'hood'|'janissary'|'none';

export type ShieldType = 'scutum'|'round'|'kite'|'pavise'|'none';

export type WeaponVisual = 'spear'|'pike'|'sword'|'falx'|'bow'|'crossbow'|'musket'|'rifle'|'lance'|'axe'|'club'|'handgun';

export interface UnitDef {
  name: string; men: number; speed: number; // m/s walk
  morale: number; quality: number;          // quality ~ accuracy/melee skill
  armor: number; shield: number;            // 0..1 protection
  melee: number; charge: number;            // relative power
  ap?: number; // armor-piercing 0..1 (falx, axe, mace)
  missile?: string; artillery?: string;
  mounted?: boolean; general?: boolean;
  formations: string[];
  coat: number; legs: number; hat: HatType; hatColor: number;
  shieldType: ShieldType; shieldColor: number; weapon: WeaponVisual;
  horseColor?: number;
  note: string;
}

// ---------------------------------------------------------- faction traits
// Doctrine traits per FACTIONS_UNITS.md: small numbers, +/-5-10% in the
// trait's domain, each with a counter. mods keys are deliberately simple
// numeric fields so the coordinator can wire a subset:
//   morale        flat morale points added in the trait's situation
//   routThreshold morale points subtracted from the rout threshold
//   reloadMult / chargeMult / meleeMult / terrainMult / revealMult /
//   speedMult / ammoMult / coverMult   multipliers, 1 = neutral
//                 (terrainMult scales the terrain movement penalty,
//                  revealMult scales hidden-unit reveal distance)
//   missileQuality / artilleryQuality / auraRadius   multipliers
//   formationMult formation-change time multiplier
// Faction doctrine traits: small numeric mods; scope (which units, which
// situation) is stated in `detail` - wiring a trait army-wide when its
// detail says otherwise would break the design.
export interface FactionTrait {
  label: string;
  detail: string;
  mods: Record<string, number>;
}

export interface FactionTraits {
  name: string;
  traits: FactionTrait[];
}

/** One battle, self-describing: scenario + history + cinematic shots in
 *  a single file under src/data/battles/. The registry (registry.ts)
 *  discovers these by glob, validates them, and builds the tables the
 *  engine reads. Adding a battle = adding one file here. */
export interface BattleDef {
  /** Menu order; unique across battles. Romanian campaign first, then western. */
  order: number;
  chapter: 'romanian' | 'western';
  /** FACTION_TRAITS ids per side (scenario factionA/B stay display strings). */
  factionIds: { a: string; b: string };
  /** Authored attacker-south, mirrored by the registry so north is up and
   *  approach axes match history (the old scenarios.ts flipNS pass). */
  flipNS?: boolean;
  scenario: ScenarioDef;
  history: BattleHistory;
  intro?: CinematicIntro;
}
