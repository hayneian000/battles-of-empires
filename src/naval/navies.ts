// navies.ts - five navies of the American war: their ships, what each does
// well, and buying a fleet. Ship types follow the real navies of 1775 to
// 1783; the numbers are ours, tuned by simulated battles.
import { SIZES, type SizeId } from './data.ts';

export type FactionId = 'britain' | 'us' | 'france' | 'spain' | 'dutch';
export type Rig = 'ship' | 'brig' | 'schooner' | 'cutter' | 'xebec' | 'galley' | 'gunboat';
export type HullId = 'first' | 'eighty' | 'third' | 'sixtyfour' | 'fifty' | 'indiaman' | 'frigate' | 'sixth' | 'sloop' | 'brig' | 'xebec' | 'cutter' | 'schooner' | 'galley' | 'gunboat';

export interface HullDef {
  rig: Rig;
  /** Covered rows of gunports, for drawing. */
  decks: number;
  /** Length on the water, used for spacing. */
  len: number;
  /** Best speed, units per second. */
  speed: number;
  /** Degrees per second at full speed. */
  turn: number;
  /** Guns on one side, and how hard each hits (a 74's guns = 1). */
  guns: number; weight: number;
  range: number;
  /** Seconds to reload one side. */
  reload: number;
  hull: number; crew: number;
  /** Deep ships run aground on shoals. */
  deep: boolean;
  /** Speed under oars, whatever the wind. */
  oars: number;
}
const H = (rig: Rig, decks: number, len: number, speed: number, turn: number, guns: number, weight: number, range: number,
  reload: number, hull: number, crew: number, deep = false, oars = 0): HullDef => ({ rig, decks, len, speed, turn, guns, weight, range, reload, hull, crew, deep, oars });
export const HULLS: Record<HullId, HullDef> = {
  first: H('ship', 3, 60, 11.5, 7.5, 36, 1.05, 195, 20, 1250, 640, true),
  eighty: H('ship', 2, 56, 12.5, 8.2, 30, 1.05, 195, 18, 1050, 560, true),
  third: H('ship', 2, 50, 13, 9, 26, 1, 190, 17, 900, 460, true),
  sixtyfour: H('ship', 2, 47, 13, 9.8, 22, .92, 188, 16, 770, 390, true),
  fifty: H('ship', 2, 43, 13.5, 11, 18, .88, 185, 15, 640, 310, true),
  indiaman: H('ship', 1, 44, 12.5, 9.8, 17, .85, 180, 16, 620, 330, true),
  frigate: H('ship', 1, 38, 17, 15, 15, .85, 178, 12, 520, 240),
  sixth: H('ship', 1, 33, 17, 17, 10, .78, 165, 11, 400, 170),
  sloop: H('ship', 1, 29, 18.5, 21, 8, .72, 155, 9.5, 300, 120),
  brig: H('brig', 1, 27, 18.5, 22, 7, .72, 150, 9.5, 275, 105),
  xebec: H('xebec', 1, 33, 19, 20, 11, .75, 165, 11, 370, 200),
  cutter: H('cutter', 1, 22, 20, 25, 5, .65, 140, 8.5, 190, 65),
  schooner: H('schooner', 1, 22, 19.5, 24, 5, .6, 140, 8.5, 180, 55),
  galley: H('galley', 0, 24, 13, 26, 3, 2.1, 185, 11, 220, 80, false, 9.5),
  gunboat: H('gunboat', 0, 16, 11, 30, 2, 2, 190, 12, 140, 40, false, 8.5),
};

/** A ship as it sails: the hull with its navy's habits worked in. */
export interface ShipType extends HullDef {
  id: string; name: string; note: string; hullId: HullId;
  /** Whose colours it flies: allies serve in another navy's fleet. */
  colours: FactionId;
  cost: number; max: number;
  /** Extra damage to sails from firing high. */
  highShot: number;
  /** Strength hand to hand. */
  boarding: number;
}
interface Habits { reload?: number; hull?: number; speed?: number; crew?: number; highShot?: number; boarding?: number }
interface Entry { hull: HullId; name: string; note: string; max?: number; colours?: FactionId; tweak?: Partial<HullDef> }
interface NavyDef { name: string; adjective: string; from: number; trait: string; habits: Habits; roster: Entry[]; buy: HullId[]; names: string[] }

const NAVY: Record<FactionId, NavyDef> = {
  britain: {
    name: 'Great Britain', adjective: 'British', from: 1775, trait: 'Drilled gunners: reload 6% faster',
    habits: { reload: .94 },
    roster: [
      { hull: 'first', name: 'First rate, 100', note: 'Three gun decks. Slow, and very hard to beat', max: 1 },
      { hull: 'third', name: 'Third rate, 74', note: 'The backbone of the line' },
      { hull: 'sixtyfour', name: 'Sixty-four', note: 'Older and lighter, still fit for the line' },
      { hull: 'fifty', name: 'Fifty', note: 'Small two-decker, a common flagship overseas' },
      { hull: 'frigate', name: 'Frigate, 32', note: 'Fast, crosses shoals, rakes slower ships' },
      { hull: 'sloop', name: 'Sloop of war', note: 'Small, quick and cheap' },
      { hull: 'cutter', name: 'Cutter', note: 'One tall mast. Fastest thing afloat, and fragile', max: 4 },
    ],
    buy: ['third', 'frigate', 'third', 'sixtyfour', 'sloop', 'third', 'frigate', 'third', 'fifty', 'sixtyfour', 'cutter'],
    names: ['Bellona', 'Royal Oak', 'Ajax', 'Montagu', 'Centaur', 'Resolution', 'Monarch', 'Intrepid', 'Alcide', 'Princessa', 'Shrewsbury', 'Terrible', 'Barfleur', 'Invincible', 'Prudent', 'Europe'],
  },
  us: {
    name: 'United States', adjective: 'American', from: 1775, trait: 'Bold crews: board 30% harder, sail a little faster. No ships of the line of their own',
    habits: { boarding: 1.3, speed: 1.04, reload: .96 },
    roster: [
      { hull: 'third', name: 'French 74 (ally)', note: 'On loan from 1778: the only ship here fit for the line', max: 4, colours: 'france' },
      { hull: 'indiaman', name: 'Converted Indiaman, 40', note: 'A big merchantman full of guns and men. Board with her' },
      { hull: 'frigate', name: 'Continental frigate, 32', note: 'Large and fast for her rate' },
      { hull: 'sixth', name: 'Ship, 24', note: 'A light frigate' },
      { hull: 'brig', name: 'Brig, 14', note: 'Two masts, handy and cheap' },
      { hull: 'schooner', name: 'Schooner', note: 'Quick on any course', max: 4 },
      { hull: 'galley', name: 'Row galley', note: 'Oars and a few heavy guns: ignores the wind', max: 5 },
    ],
    buy: ['frigate', 'third', 'frigate', 'galley', 'third', 'indiaman', 'frigate', 'third', 'frigate', 'indiaman', 'sixth', 'third', 'brig', 'sixth'],
    names: ['Randolph', 'Hancock', 'Raleigh', 'Alliance', 'Warren', 'Providence', 'Trumbull', 'Boston', 'Deane', 'Confederacy', 'Ranger', 'Alfred', 'Columbus', 'Lexington', 'Saratoga', 'Reprisal'],
  },
  france: {
    name: 'France', adjective: 'French', from: 1778, trait: 'Fire high: far more sail damage. Finer hulls, 5% faster',
    habits: { highShot: 2.4, speed: 1.06, reload: .92 },
    roster: [
      { hull: 'first', name: 'Three-decker, 104', note: 'A fleet flagship', max: 1 },
      { hull: 'eighty', name: 'Eighty', note: 'The best two-decker of the war', max: 2 },
      { hull: 'third', name: 'Seventy-four', note: 'The type the French invented' },
      { hull: 'sixtyfour', name: 'Sixty-four', note: 'Cheap weight in the line' },
      { hull: 'frigate', name: 'Frigate, 32', note: 'Fast scout and raider' },
      { hull: 'sloop', name: 'Corvette', note: 'Small, quick and cheap' },
      { hull: 'cutter', name: 'Cutter', note: 'Fast and fragile', max: 4 },
    ],
    buy: ['third', 'frigate', 'third', 'sixtyfour', 'sloop', 'eighty', 'third', 'frigate', 'sixtyfour', 'third', 'sloop'],
    names: ['Languedoc', 'Zélé', 'César', 'Hector', 'Marseillais', 'Bourgogne', 'Pluton', 'Auguste', 'Citoyen', 'Glorieux', 'Souverain', 'Diadème', 'Réfléchi', 'Caton', 'Northumberland', 'Palmier'],
  },
  spain: {
    name: 'Spain', adjective: 'Spanish', from: 1779, trait: 'Heavy timbers: tougher hulls. Slower to sail and reload',
    habits: { hull: 1.1, reload: 1.12, speed: .98 },
    roster: [
      { hull: 'first', name: 'Three-decker, 112', note: 'The biggest ship in the war', max: 1, tweak: { hull: 1400, guns: 38, speed: 10.5, len: 63 } },
      { hull: 'third', name: 'Seventy', note: 'Very stout for her guns', tweak: { guns: 25 } },
      { hull: 'frigate', name: 'Frigate, 34', note: 'Solid, a little slower', tweak: { speed: 16 } },
      { hull: 'xebec', name: 'Xebec', note: 'Three lateen sails: fast, full of men' },
      { hull: 'brig', name: 'Brig', note: 'Handy and cheap' },
      { hull: 'gunboat', name: 'Gunboat', note: 'One heavy gun and oars: hard to hit back at in a calm', max: 5 },
    ],
    buy: ['third', 'frigate', 'third', 'xebec', 'third', 'gunboat', 'third', 'frigate', 'third', 'xebec', 'gunboat'],
    names: ['San Julián', 'San Eugenio', 'Monarca', 'Princesa', 'Diligente', 'San Agustín', 'San Lorenzo', 'Santo Domingo', 'San Ramón', 'Arrogante', 'Serio', 'Velasco', 'Magnánimo', 'Gallardo', 'Dragón', 'Firme'],
  },
  dutch: {
    name: 'Dutch Republic', adjective: 'Dutch', from: 1780, trait: 'Flat hulls: ships up to 56 guns cross shoals. Stubborn crews',
    habits: { crew: 1.12, hull: 1.05, reload: .96 },
    roster: [
      { hull: 'third', name: 'Sixty-eight', note: 'The largest they had ready', max: 3, tweak: { guns: 24, len: 48 } },
      { hull: 'fifty', name: 'Fifty-six', note: 'A two-decker that can cross a shoal', tweak: { guns: 20, hull: 690, deep: false, len: 44 } },
      { hull: 'indiaman', name: 'Forty-four', note: 'Two light decks, also shallow', tweak: { decks: 2, speed: 13.5, turn: 11.5, deep: false, len: 40 } },
      { hull: 'frigate', name: 'Frigate, 36', note: 'Good all-rounder' },
      { hull: 'sloop', name: 'Sloop', note: 'Small, quick and cheap' },
      { hull: 'cutter', name: 'Cutter', note: 'Fast and fragile', max: 4 },
    ],
    buy: ['fifty', 'frigate', 'third', 'fifty', 'sloop', 'indiaman', 'third', 'fifty', 'frigate', 'third', 'cutter', 'fifty'],
    names: ['Admiraal de Ruyter', 'Admiraal Generaal', 'Holland', 'Batavier', 'Erfprins', 'Piet Hein', 'Argo', 'Zephyr', 'Medemblik', 'Dolfijn', 'Ajax', 'Venus', 'Bellona', 'Amphitrite', 'Eensgezindheid', 'Spion'],
  },
};
export const FACTIONS = Object.keys(NAVY) as FactionId[];
export interface Navy { id: FactionId; name: string; adjective: string; from: number; trait: string; ships: ShipType[]; buy: HullId[]; names: string[] }

/** Points from fighting value, so a price can never drift from the numbers. A plain 74 is 100. */
function priceOf(s: HullDef & { highShot: number; boarding: number }): number {
  const fire = s.guns * s.weight / s.reload * (1 + (s.highShot - 1) * .04), body = s.hull + s.crew * .35 * s.boarding;
  // Toughness counts for more than fire: a ship that dies early stops shooting.
  const worth = Math.pow(fire / (26 / 17), .3) * Math.pow(body / (900 + 460 * .35), 1.12) * Math.pow(s.speed / 13, .2);
  return Math.max(5, Math.round(worth * 20) * 5);
}
function build(id: FactionId): Navy {
  const n = NAVY[id];
  const ships = n.roster.map((e): ShipType => {
    const k = e.colours ? NAVY[e.colours].habits : n.habits, h = { ...HULLS[e.hull], ...e.tweak };
    const s = {
      ...h, reload: h.reload * (k.reload ?? 1), hull: Math.round(h.hull * (k.hull ?? 1)), speed: h.speed * (k.speed ?? 1),
      crew: Math.round(h.crew * (k.crew ?? 1)), highShot: k.highShot ?? 1, boarding: k.boarding ?? 1,
    };
    return { ...s, id: `${id}-${e.hull}`, name: e.name, note: e.note, hullId: e.hull, colours: e.colours ?? id, cost: priceOf(s), max: e.max ?? 14 };
  });
  return { id, name: n.name, adjective: n.adjective, from: n.from, trait: n.trait, ships, buy: n.buy, names: n.names };
}
export const NAVIES = Object.fromEntries(FACTIONS.map(f => [f, build(f)])) as Record<FactionId, Navy>;
export function shipType(id: string): ShipType {
  const s = NAVIES[id.split('-')[0] as FactionId]?.ships.find(q => q.id === id);
  if (!s) throw new Error(`unknown ship ${id}`);
  return s;
}

// ---------------------------------------------------------------- buying a fleet

/** How many of each ship type, by id. */
export type FleetPick = Record<string, number>;
export const shipCount = (p: FleetPick): number => Object.values(p).reduce((a, b) => a + b, 0);
export const pickCost = (p: FleetPick): number => Object.entries(p).reduce((n, [id, k]) => n + shipType(id).cost * k, 0);
export function canAdd(p: FleetPick, s: ShipType, size: SizeId): boolean {
  return (p[s.id] ?? 0) < s.max && shipCount(p) < SIZES[size].maxShips && pickCost(p) + s.cost <= SIZES[size].points;
}
/** Empty string when the fleet can sail, or what is wrong with it. */
export function checkFleet(faction: FactionId, p: FleetPick, size: SizeId): string {
  const { points, maxShips } = SIZES[size];
  for (const [id, k] of Object.entries(p)) {
    const s = NAVIES[faction].ships.find(q => q.id === id);
    if (!s) return `${id} is not in this navy`;
    if (!Number.isInteger(k) || k < 0) return 'Ship counts must be whole numbers';
    if (k > s.max) return `At most ${s.max} of ${s.name}`;
  }
  if (!shipCount(p)) return 'Pick at least one ship';
  if (shipCount(p) > maxShips) return `At most ${maxShips} ships`;
  return pickCost(p) > points ? `Over by ${pickCost(p) - points} points` : '';
}
/** A sensible mixed fleet: go round the navy's shopping list, then fill up. */
export function suggestFleet(faction: FactionId, size: SizeId): FleetPick {
  const { ships, buy } = NAVIES[faction], p: FleetPick = {};
  const add = (s: ShipType): boolean => { if (!canAdd(p, s, size)) return false; p[s.id] = (p[s.id] ?? 0) + 1; return true; };
  for (const h of buy) add(ships.find(s => s.hullId === h)!);
  const dearest = [...ships].filter(s => s.hullId !== 'first').sort((a, b) => b.cost - a.cost);
  while (dearest.some(add)); // spend what is left
  return p;
}
/** Ship ids, biggest first. */
export const fleetList = (p: FleetPick): string[] => Object.entries(p)
  .flatMap(([id, k]) => Array<string>(k).fill(id)).sort((a, b) => shipType(b).cost - shipType(a).cost || a.localeCompare(b));
