// fort.ts - the 1700s timber-and-earth fort (siege step 1, Issue #30).
// Pure layout model + scenario data: no engine imports beyond data
// types, so tests/fort.test.mjs can pin the geometry, the walkway
// capacity and the ramp-redundancy graph without a browser. walls.ts
// turns fortWalkNodes()/fortRamps() into the live wall graph; siege.ts
// orders units over it. Invented layout, not copied from another game.
//
// Plan (metres, x east, z south, attacker from the south):
//   curtain centrelines on a square at +/-49, walkway 10 deep
//   (outer face 54, inner face 44), straight run -36..36 made of six
//   12m sections per side (north: four sections + a 24m gate).
//   Corner bastions are rotated-square platforms centred on the
//   curtain corners (+/-49,+/-49), tips at +/-74.5, so the fort is
//   about 149m across and the bastions project ~20m beyond the walls.
//   The walkway has two rows of segments (parapet row + rear row,
//   centres 2.5m either side of the centreline): one line regiment
//   formed at the parapet, a second formed behind it. Each curtain
//   has two broad ramps (8m wide) down to the inside, at the second
//   section from each end, so removing any one straight section
//   still leaves every walkway node a route to the square.
import { N, S } from './data/define.ts';
import type { Feature, ScenarioDef } from './data/types.ts';

export const FORT = {
  centreline: 49,        // curtain centreline distance from fort centre
  walkDepth: 10,         // walkway depth (wall feature depth)
  runHalf: 36,           // straight curtain half-length between bastions
  sectionLen: 12,        // breachable section length
  sectionHp: 1400,       // per-section health: two batteries open one
                       // in 2-4 min at earth-absorb shot damage (#114
                       // bench: 420 fell to the second salvo, 0:45)
  bastionSize: 36,       // rotated-square bastion platform side
  bastionHp: 100000,     // bastions are marked not breachable (data only)
  gateW: 24,             // back gate width (replaces two north sections)
  rowOffset: 2.5,        // parapet/rear row centres from the centreline
  rampWidth: 8,          // broad ramps, not narrow stairs
  rampGroundInset: 15,   // ramp foot distance inside the centreline
  squareHalf: 22,        // open square half-size around the flagpole
} as const;

/** Line regiment footprint (64 men, 2 ranks, .82m files, 1.15m rank
 *  gap - src/units.ts computeFormationSlots, lineInf defs). */
export const LINE_REGIMENT = { men: 64, width: 25.42, depth: 1.15 } as const;

export type FortSide = 'S' | 'E' | 'N' | 'W';
export const FORT_SIDES: FortSide[] = ['S', 'E', 'N', 'W'];
/** Outward unit vector per side. */
export const SIDE_OUT: Record<FortSide, { x: number; z: number }> = {
  S: { x: 0, z: 1 }, E: { x: 1, z: 0 }, N: { x: 0, z: -1 }, W: { x: -1, z: 0 },
};
/** Game facing (0 = north, clockwise) looking outward per side. */
export const SIDE_FACING: Record<FortSide, number> = {
  S: Math.PI, E: Math.PI / 2, N: 0, W: -Math.PI / 2,
};
/** Point on a curtain: t along the run (-36..36), off outward from centreline. */
export function curtainPoint(side: FortSide, t: number, off: number):
  { x: number; z: number } {
  const c = FORT.centreline + off;
  switch (side) {
    case 'S': return { x: t, z: c };
    case 'N': return { x: -t, z: -c };
    case 'E': return { x: c, z: -t };
    case 'W': return { x: -c, z: t };
  }
}

export interface FortSection {
  id: string; side: FortSide; index: number;
  cx: number; cz: number; breachable: true; hp: number;
}
export interface FortBastion {
  id: string; corner: 'SE' | 'NE' | 'NW' | 'SW';
  cx: number; cz: number; breachable: false; hp: number; facing: number;
}
const SECTION_CENTRES = [-30, -18, -6, 6, 18, 30];
export function fortSections(): FortSection[] {
  const out: FortSection[] = [];
  for (const side of FORT_SIDES)
    SECTION_CENTRES.forEach((t, index) => {
      if (side === 'N' && (index === 2 || index === 3)) return; // the gate
      const p = curtainPoint(side, t, 0);
      out.push({ id: `fort-${side}-${index}`, side, index, cx: p.x, cz: p.z,
        breachable: true, hp: FORT.sectionHp });
    });
  return out;
}
export function fortBastions(): FortBastion[] {
  const c = FORT.centreline;
  return [
    { id: 'fort-bastion-SE', corner: 'SE', cx: c, cz: c, breachable: false, hp: FORT.bastionHp, facing: 3 * Math.PI / 4 },
    { id: 'fort-bastion-NE', corner: 'NE', cx: c, cz: -c, breachable: false, hp: FORT.bastionHp, facing: Math.PI / 4 },
    { id: 'fort-bastion-NW', corner: 'NW', cx: -c, cz: -c, breachable: false, hp: FORT.bastionHp, facing: -Math.PI / 4 },
    { id: 'fort-bastion-SW', corner: 'SW', cx: -c, cz: c, breachable: false, hp: FORT.bastionHp, facing: 5 * Math.PI / 4 },
  ];
}
/** Bastion tip distance from fort centre along each axis (half diagonal). */
export const BASTION_TIP = FORT.centreline + FORT.bastionSize * Math.SQRT1_2;

export interface FortRamp {
  id: string; side: FortSide; sectionIndex: number;
  topX: number; topZ: number; groundX: number; groundZ: number; width: number;
}
/** Two ramps per curtain, at the second section from each end. */
export function fortRamps(): FortRamp[] {
  const out: FortRamp[] = [];
  for (const side of FORT_SIDES)
    for (const index of [1, 4]) {
      const t = SECTION_CENTRES[index];
      const top = curtainPoint(side, t, -FORT.rowOffset);
      const ground = curtainPoint(side, t, -FORT.rampGroundInset);
      out.push({ id: `fort-ramp-${side}-${index}`, side, sectionIndex: index,
        topX: top.x, topZ: top.z, groundX: ground.x, groundZ: ground.z,
        width: FORT.rampWidth });
    }
  return out;
}

// ---------------------------------------------------------- walk graph
export interface FortWalkNode {
  id: string;
  kind: 'curtain' | 'bastion' | 'gatehouse';
  cx: number; cz: number;
  ax: number; az: number; bx: number; bz: number; // centreline endpoints
  length: number; horiz: boolean; outwardFacing: number;
  capacityMen: number;
  row: 'parapet' | 'rear' | 'bastion' | 'gate';
  side?: FortSide; sectionId?: string;
  breachable: boolean; hp: number;
  neighbours: string[];
}
/** Walkway graph: parapet + rear row per section, one node per bastion,
 *  gatehouse rows on the north curtain. Neighbours run along each row,
 *  across rows at the same section, and into the bastions at the ends. */
export function fortWalkNodes(): FortWalkNode[] {
  const nodes: FortWalkNode[] = [];
  const byId = new Map<string, FortWalkNode>();
  const add = (n: FortWalkNode) => { nodes.push(n); byId.set(n.id, n); };
  const link = (a: string, b: string) => {
    const na = byId.get(a), nb = byId.get(b);
    if (!na || !nb) return;
    if (!na.neighbours.includes(b)) na.neighbours.push(b);
    if (!nb.neighbours.includes(a)) nb.neighbours.push(a);
  };
  for (const sec of fortSections())
    for (const row of ['parapet', 'rear'] as const) {
      const off = row === 'parapet' ? FORT.rowOffset : -FORT.rowOffset;
      const t = SECTION_CENTRES[sec.index];
      const c = curtainPoint(sec.side, t, off);
      const a = curtainPoint(sec.side, t - FORT.sectionLen / 2, off);
      const b = curtainPoint(sec.side, t + FORT.sectionLen / 2, off);
      add({ id: `${sec.id}-${row === 'parapet' ? 'p' : 'r'}`, kind: 'curtain',
        cx: c.x, cz: c.z, ax: a.x, az: a.z, bx: b.x, bz: b.z,
        length: FORT.sectionLen, horiz: sec.side === 'S' || sec.side === 'N',
        outwardFacing: SIDE_FACING[sec.side], capacityMen: LINE_REGIMENT.men,
        row, side: sec.side, sectionId: sec.id,
        breachable: true, hp: sec.hp, neighbours: [] });
    }
  for (const row of ['parapet', 'rear'] as const) {
    const off = row === 'parapet' ? FORT.rowOffset : -FORT.rowOffset;
    const c = curtainPoint('N', 0, off);
    const a = curtainPoint('N', -FORT.gateW / 2, off);
    const b = curtainPoint('N', FORT.gateW / 2, off);
    add({ id: `fort-gate-${row === 'parapet' ? 'p' : 'r'}`, kind: 'gatehouse',
      cx: c.x, cz: c.z, ax: a.x, az: a.z, bx: b.x, bz: b.z,
      length: FORT.gateW, horiz: true, outwardFacing: SIDE_FACING.N,
      capacityMen: LINE_REGIMENT.men, row, side: 'N',
      breachable: true, hp: 520, neighbours: [] });
  }
  for (const bas of fortBastions())
    add({ id: bas.id, kind: 'bastion', cx: bas.cx, cz: bas.cz,
      ax: bas.cx, az: bas.cz, bx: bas.cx, bz: bas.cz,
      length: FORT.bastionSize, horiz: true, outwardFacing: bas.facing,
      capacityMen: LINE_REGIMENT.men, row: 'bastion',
      breachable: false, hp: bas.hp, neighbours: [] });
  // along-row + cross-row links per curtain (gate rows slot into north)
  for (const side of FORT_SIDES) {
    const ids: (string | null)[] = SECTION_CENTRES.map((_, i) =>
      side === 'N' && (i === 2 || i === 3) ? null : `fort-${side}-${i}`);
    for (const r of ['p', 'r']) {
      const chain = side === 'N'
        ? [`${ids[0]}-${r}`, `${ids[1]}-${r}`, `fort-gate-${r}`, `${ids[4]}-${r}`, `${ids[5]}-${r}`]
        : ids.map(id => `${id}-${r}`);
      for (let i = 1; i < chain.length; i++) link(chain[i - 1], chain[i]);
    }
    for (const id of ids) if (id) link(`${id}-p`, `${id}-r`);
    if (side === 'N') link('fort-gate-p', 'fort-gate-r');
  }
  // curtain ends into bastions: S run west->east, E south->north, etc.
  // (curtainPoint t runs S: -x..+x, E: +z..-z, N: +x..-x, W: -z..+z)
  const ends: [FortSide, string, string][] = [
    ['S', 'fort-bastion-SW', 'fort-bastion-SE'],
    ['E', 'fort-bastion-SE', 'fort-bastion-NE'],
    ['N', 'fort-bastion-NE', 'fort-bastion-NW'],
    ['W', 'fort-bastion-NW', 'fort-bastion-SW'],
  ];
  for (const [side, atStart, atEnd] of ends)
    for (const r of ['p', 'r']) {
      link(`fort-${side}-0-${r}`, atStart);
      link(`fort-${side}-5-${r}`, atEnd);
    }
  return nodes;
}

/** Node ids that can reach the square (a ramp foot, then open ground),
 *  optionally with one straight section removed (both its rows gone).
 *  Ramp tops sit on the rear row of their section. */
export function fortNodesReachingSquare(removedSectionId?: string): Set<string> {
  const nodes = fortWalkNodes().filter(n => !removedSectionId || n.sectionId !== removedSectionId);
  const byId = new Map(nodes.map(n => [n.id, n]));
  const seen = new Set<string>();
  const queue: string[] = [];
  for (const ramp of fortRamps()) {
    if (removedSectionId === `fort-${ramp.side}-${ramp.sectionIndex}`) continue;
    const topId = `fort-${ramp.side}-${ramp.sectionIndex}-r`;
    if (byId.has(topId) && !seen.has(topId)) { seen.add(topId); queue.push(topId); }
  }
  while (queue.length) {
    const cur = byId.get(queue.shift()!)!;
    for (const nb of cur.neighbours)
      if (byId.has(nb) && !seen.has(nb)) { seen.add(nb); queue.push(nb); }
  }
  return seen;
}

/** Is a point on the walkway top (section/gate rects + bastion diamonds)?
 *  Margin shrinks the footprint (men must stand fully on it). */
export function pointOnFortWalkway(x: number, z: number, margin = 0): boolean {
  const c = FORT.centreline, half = FORT.walkDepth / 2 - margin;
  for (const side of FORT_SIDES) {
    const out = SIDE_OUT[side];
    const along = side === 'S' ? x : side === 'N' ? -x : side === 'E' ? -z : z;
    const off = (x * out.x + z * out.z) - c;
    if (Math.abs(along) <= FORT.runHalf - margin && Math.abs(off) <= half)
      return true;
  }
  const diag = FORT.bastionSize * Math.SQRT1_2 - margin * Math.SQRT2;
  for (const bas of fortBastions())
    if (Math.abs(x - bas.cx) + Math.abs(z - bas.cz) <= diag) return true;
  return false;
}

// ---------------------------------------------------------- battering
/** Siege step 4 (#114): what guns may be ordered to batter. Straight
 *  wall sections and gates fall; corner bastions are too strong
 *  (Ian Dec 30) and low field walls are not a batter target. */
export function isBatterableFeature(def:
    { kind: string; tag?: string; label?: string }): boolean {
  if ((def.tag || '').startsWith('fort:bastion')) return false;
  if ((def.label || '').includes('Stone wall')) return false;
  return def.kind === 'wall' || def.kind === 'gate';
}
export function isBastionFeature(def: { tag?: string }): boolean {
  return (def.tag || '').startsWith('fort:bastion');
}
/** Three visible stages (#25 s6): intact, damaged (half gone),
 *  breached. Read from hp fraction so every wall size stages alike. */
export function sectionStage(hp: number, maxHp: number):
    'intact' | 'damaged' | 'breached' {
  if (hp <= 0) return 'breached';
  return hp <= maxHp / 2 ? 'damaged' : 'intact';
}

// ---------------------------------------------------------- scenario
export function fortFeatures(): Feature[] {
  const feats: Feature[] = [];
  for (const sec of fortSections()) {
    const horiz = sec.side === 'S' || sec.side === 'N';
    feats.push({ kind: 'wall', x: sec.cx, z: sec.cz,
      w: horiz ? FORT.sectionLen : FORT.walkDepth,
      d: horiz ? FORT.walkDepth : FORT.sectionLen,
      hp: sec.hp, tag: `fort:section:${sec.side}:${sec.index}`,
      label: 'Fort wall' });
  }
  for (const bas of fortBastions())
    feats.push({ kind: 'wall', x: bas.cx, z: bas.cz,
      w: FORT.bastionSize, d: FORT.bastionSize, rot: Math.PI / 4,
      hp: bas.hp, tag: `fort:bastion:${bas.corner}`, label: 'Bastion' });
  feats.push({ kind: 'gate', x: 0, z: -FORT.centreline, w: FORT.gateW,
    d: FORT.walkDepth, hp: 1800, tag: 'fort:gate', label: 'Back gate' });
  // inside buildings, clear of the square, ramp lanes and gate lane
  feats.push({ kind: 'building', x: -32, z: -24, w: 14, d: 10, label: 'Barracks' });
  feats.push({ kind: 'building', x: 32, z: -24, w: 14, d: 10, label: 'Store' });
  // outside context: woods on the flanks, fences on the approach
  feats.push({ kind: 'woods', x: -150, z: 60, w: 70, d: 110 });
  feats.push({ kind: 'woods', x: 152, z: 40, w: 66, d: 100 });
  feats.push({ kind: 'fence', x: -64, z: 86, w: 56, d: 2 });
  feats.push({ kind: 'fence', x: 66, z: 78, w: 48, d: 2 });
  return feats;
}

export function fortScenario(): ScenarioDef {
  const p = FORT.centreline + FORT.rowOffset;   // parapet row, south
  const r = FORT.centreline - FORT.rowOffset;   // rear row, south
  return {
    id: 'fort', title: 'The Fort', year: 'c. 1750', era: '1700s',
    factionA: 'Attackers', factionB: 'Garrison',
    commanderA: 'Besieger', commanderB: 'Commandant',
    bannerA: 'cross', bannerB: 'sun', colorA: 0xa52a22, colorB: 0x2e4a8a,
    terrain: 0, terrainKind: 'fortress', weather: 'clear',
    fogDensity: 0.0016, sunAngle: 0.8,
    heightProfile: { slopeZ: 0, hills: [], micro: 0 },
    objective: { type: 'capture', x: 0, z: 0, r: 26, seconds: 900,
      textA: 'Take the fort: storm the walls and hold the square around the flagpole.',
      textB: 'Hold the fort: man the parapet and bastions, and keep the square.' },
    signature: 'Four bastions, 12m wall sections, broad ramps, and a square to hold.',
    aiNotes: 'Attackers assault the front wall; the garrison mans the parapet and bastions.',
    features: fortFeatures(),
    zones: [{ x: -150, z: 60, r: 46, kind: 'woods' },
            { x: 152, z: 40, r: 44, kind: 'woods' }],
    road: [{ x1: 0, z1: 170, x2: 0, z2: 58, cls: 'road', width: 8 },
           { x1: 0, z1: -58, x2: 0, z2: -170, cls: 'road', width: 8 }],
    units: [
      // attacker: 5 line, 2 grenadiers, 1 light, 2 foot batteries,
      // 1 dragoons, 1 general
      ...[-52, -26, 0, 26, 52].map(x =>
        ({ def: 'lineInfRed', side: 'a' as const, x, z: 104, facing: N, plan: 'assault' as const })),
      { def: 'grenadierRed', side: 'a', x: -20, z: 124, facing: N, plan: 'assault' },
      { def: 'grenadierRed', side: 'a', x: 20, z: 124, facing: N, plan: 'assault' },
      { def: 'lightInfRed', side: 'a', x: -80, z: 92, facing: N, plan: 'screen', formation: 'loose' },
      { def: 'artilleryRed', side: 'a', x: -34, z: 130, facing: N, plan: 'hold' },
      { def: 'artilleryRed', side: 'a', x: 34, z: 130, facing: N, plan: 'hold' },
      { def: 'dragoonRed', side: 'a', x: 86, z: 112, facing: N, plan: 'flank' },
      { def: 'generalRed', side: 'a', x: 0, z: 144, facing: N, plan: 'reserve', name: 'General & Staff', tag: 'general' },
      // defender: 4 line, 1 grenadiers, 1 light, 1 dragoons, 1 general.
      // Two line regiments on the front walkway (parapet + behind),
      // one in each front bastion, light over the back gate.
      { def: 'lineInfBlue', side: 'b', x: -6, z: p, facing: S, plan: 'wall', onWall: true, name: 'Wall Line (parapet)' },
      { def: 'lineInfBlue', side: 'b', x: -6, z: r, facing: S, plan: 'wall', onWall: true, name: 'Wall Line (behind)' },
      { def: 'lineInfBlue', side: 'b', x: FORT.centreline, z: FORT.centreline, facing: 3 * Math.PI / 4, plan: 'wall', onWall: true, name: 'Bastion Line (east)' },
      { def: 'lineInfBlue', side: 'b', x: -FORT.centreline, z: FORT.centreline, facing: 5 * Math.PI / 4, plan: 'wall', onWall: true, name: 'Bastion Line (west)' },
      { def: 'grenadierBlue', side: 'b', x: 0, z: 12, facing: S, plan: 'defend', name: 'Square Reserve' },
      { def: 'lightInfBlue', side: 'b', x: 0, z: -(FORT.centreline + FORT.rowOffset), facing: N, plan: 'wall', onWall: true, name: 'Gate Light Infantry' },
      { def: 'dragoonBlue', side: 'b', x: -22, z: -12, facing: S, plan: 'reserve' },
      { def: 'generalBlue', side: 'b', x: 0, z: -8, facing: S, plan: 'reserve', name: 'General & Staff', tag: 'general' },
    ],
  };
}
