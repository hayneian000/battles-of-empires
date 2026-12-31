// data.ts - shot, sea maps and battle sizes. Ships are in navies.ts.
// Angles are radians; heading 0 points along +z.
export type Team = 0 | 1;
export type ShotKind = 'ball' | 'chain' | 'grape';
export type MapId = 'islet' | 'strait' | 'narrows';
export type SizeId = 'skirmish' | 'squadron' | 'fleet';
/** Line astern follows the leader; line abreast sails side by side. */
export type Formation = 'astern' | 'abreast';

/** Damage per ball that hits. `range` scales the ship's own range. */
export const SHOT: Record<ShotKind, { label: string; tip: string; hull: number; sail: number; crew: number; range: number }> = {
  ball: { label: 'Round shot', tip: 'Round shot: best against the hull, full range', hull: 5, sail: .15, crew: .75, range: 1 },
  chain: { label: 'Chain shot', tip: 'Chain shot: cuts sails to slow a ship, medium range', hull: 1.1, sail: 1, crew: .45, range: .7 },
  grape: { label: 'Grapeshot', tip: 'Grapeshot: clears the decks before boarding, short range', hull: .8, sail: .1, crew: 3.2, range: .5 },
};
export const SHOT_KINDS = Object.keys(SHOT) as ShotKind[];

export const DEG = Math.PI / 180;
/** Half the arc a broadside covers, either side of straight out. */
export const ARC = 38 * DEG;
/** Shot within 30 degrees of a ship's length rakes it. */
export const RAKE_COS = Math.cos(30 * DEG);

export interface Circle { x: number; z: number; r: number }
/** Team 0 deploys at -z, team 1 in the mirrored band at +z. */
export interface Zone { halfWidth: number; near: number; far: number }
export interface SeaMap { label: string; note: string; bound: number; zone: Zone; islands: Circle[]; shoals: Circle[] }

/** Hills down one shore of a lake. */
const shore = (side: 1 | -1): Circle[] => [-330, -165, 0, 165, 330].map((z, i) => ({ x: side * (355 + (i % 2) * 14), z, r: 104 - (i % 2) * 8 }));
export const MAPS: Record<MapId, SeaMap> = {
  islet: {
    label: 'Islet', note: 'One island and a shoal', bound: 540, zone: { halfWidth: 270, near: 190, far: 500 },
    islands: [{ x: 85, z: 0, r: 52 }, { x: 128, z: 36, r: 44 }, { x: 62, z: 42, r: 30 }],
    shoals: [{ x: 2, z: -18, r: 40 }, { x: -42, z: 14, r: 36 }, { x: 0, z: 42, r: 28 }],
  },
  strait: {
    label: 'Strait', note: 'Two islands, open middle', bound: 640, zone: { halfWidth: 330, near: 230, far: 600 },
    islands: [{ x: 190, z: -10, r: 66 }, { x: 250, z: 44, r: 58 }, { x: 160, z: 62, r: 42 }, { x: -215, z: 30, r: 50 }, { x: -262, z: -8, r: 42 }],
    shoals: [{ x: 92, z: 0, r: 44 }, { x: -140, z: 62, r: 42 }, { x: -300, z: 62, r: 40 }],
  },
  narrows: {
    label: 'Lake narrows', note: 'Shores both sides, a shallow back channel', bound: 600, zone: { halfWidth: 215, near: 200, far: 560 },
    islands: [...shore(-1), ...shore(1), { x: -78, z: -28, r: 40 }, { x: -70, z: 34, r: 44 }],
    shoals: [{ x: -168, z: 4, r: 44 }, { x: -20, z: 78, r: 26 }],
  },
};

export interface SizeDef { label: string; note: string; points: number; maxShips: number }
export const SIZES: Record<SizeId, SizeDef> = {
  skirmish: { label: 'Skirmish', note: '2 to 5 ships', points: 200, maxShips: 5 },
  squadron: { label: 'Squadron', note: '4 to 9 ships', points: 450, maxShips: 9 },
  fleet: { label: 'Fleet', note: '8 to 14 ships', points: 850, maxShips: 14 },
};
