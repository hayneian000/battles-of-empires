// data.ts - ships, shot, sea maps and fleets for the sea battle test.
// Numbers are first guesses tuned by simulated battles, not historical
// ratings. Angles are radians; heading 0 points along +z.
export type Team = 0 | 1;
export type ShipClass = 'first' | 'heavy' | 'light' | 'sloop' | 'battery';
export type ShotKind = 'ball' | 'chain' | 'grape';
export type BattleId = 'skirmish' | 'squadron' | 'fleet';

export interface ClassDef {
  label: string;
  /** Length on the water, used for spacing. */
  len: number;
  /** Best speed, units per second. */
  speed: number;
  /** Degrees per second at full speed. */
  turn: number;
  /** Guns on one side. */
  guns: number;
  range: number;
  /** Seconds to reload one side. */
  reload: number;
  hull: number;
  crew: number;
  /** Deep ships run aground on shoals. */
  deep: boolean;
}

export const CLASS: Record<ShipClass, ClassDef> = {
  first: { label: 'Three-decker', len: 60, speed: 11.5, turn: 7.5, guns: 36, range: 195, reload: 20, hull: 1250, crew: 640, deep: true },
  heavy: { label: 'Two-decker', len: 50, speed: 13, turn: 9, guns: 26, range: 190, reload: 17, hull: 900, crew: 460, deep: true },
  light: { label: 'Frigate', len: 38, speed: 17, turn: 15, guns: 15, range: 175, reload: 12, hull: 520, crew: 240, deep: false },
  sloop: { label: 'Sloop', len: 29, speed: 19, turn: 21, guns: 8, range: 150, reload: 9, hull: 300, crew: 120, deep: false },
  battery: { label: 'Battery', len: 20, speed: 0, turn: 0, guns: 12, range: 215, reload: 13, hull: 800, crew: 200, deep: false },
};

/** Damage per ball that hits. `range` scales the ship's own range. */
export const SHOT: Record<ShotKind, { label: string; tip: string; hull: number; sail: number; crew: number; range: number }> = {
  ball: { label: 'Round shot', tip: 'Round shot: best against the hull, full range', hull: 5, sail: .15, crew: .75, range: 1 },
  chain: { label: 'Chain shot', tip: 'Chain shot: cuts sails to slow a ship, medium range', hull: 1.1, sail: 1, crew: .45, range: .7 },
  grape: { label: 'Grapeshot', tip: 'Grapeshot: clears the decks before boarding, short range', hull: .8, sail: .1, crew: 3.2, range: .5 },
};

export const DEG = Math.PI / 180;
/** Half the arc a broadside covers, either side of straight out. */
export const ARC = 38 * DEG;
/** Shot within 30 degrees of a ship's length rakes it. */
export const RAKE_COS = Math.cos(30 * DEG);

export interface Circle { x: number; z: number; r: number }
export interface SeaMap { bound: number; islands: Circle[]; shoals: Circle[]; battery?: { x: number; z: number } }

const ISLET: SeaMap = {
  bound: 430,
  islands: [{ x: 85, z: 0, r: 52 }, { x: 128, z: 36, r: 44 }, { x: 62, z: 42, r: 30 }],
  shoals: [{ x: 2, z: -18, r: 40 }, { x: -42, z: 14, r: 36 }, { x: 0, z: 42, r: 28 }],
};
const STRAIT: SeaMap = {
  bound: 640,
  islands: [{ x: 190, z: -10, r: 66 }, { x: 250, z: 44, r: 58 }, { x: 160, z: 62, r: 42 },
    { x: -215, z: 30, r: 50 }, { x: -262, z: -8, r: 42 }],
  shoals: [{ x: 92, z: 0, r: 44 }, { x: -140, z: 62, r: 42 }, { x: -300, z: 62, r: 40 }],
  battery: { x: 148, z: 48 },
};

/** Team 0 deploys at -z, team 1 at the mirrored band at +z. */
export interface Zone { halfWidth: number; near: number; far: number }
export interface SquadronDef { name: string; /** Start position across the zone. */ x: number; ships: ShipClass[] }
export interface BattleDef {
  label: string; note: string; map: SeaMap; zone: Zone;
  /** Where the leaders start, measured from the middle of the map. */
  front: number;
  /** Damage scale: bigger fleets need tougher ships to last 5 to 10 minutes. */
  damage: number;
  /** How much slower the enemy reloads. */
  enemyReload: number;
  fleet: SquadronDef[];
}

export const BATTLES: Record<BattleId, BattleDef> = {
  skirmish: {
    label: 'Skirmish', note: '2 against 2', map: ISLET, zone: { halfWidth: 230, near: 180, far: 400 }, front: 265, damage: 1, enemyReload: 1.3,
    fleet: [{ name: 'Two-decker', x: -70, ships: ['heavy'] }, { name: 'Frigate', x: 10, ships: ['light'] }],
  },
  squadron: {
    label: 'Squadrons', note: '5 against 5', map: ISLET, zone: { halfWidth: 230, near: 180, far: 415 }, front: 275, damage: .7, enemyReload: 1.15,
    fleet: [{ name: 'Line', x: -60, ships: ['heavy', 'heavy'] }, { name: 'Light', x: 50, ships: ['light', 'light', 'sloop'] }],
  },
  fleet: {
    label: 'Fleet battle', note: '10 against 10', map: STRAIT, zone: { halfWidth: 330, near: 230, far: 620 }, front: 350, damage: .62, enemyReload: 1.15,
    fleet: [{ name: 'Centre', x: -20, ships: ['first', 'heavy', 'heavy', 'heavy'] },
      { name: 'Van', x: -170, ships: ['heavy', 'heavy', 'heavy'] },
      { name: 'Light', x: 130, ships: ['light', 'light', 'sloop'] }],
  },
};
