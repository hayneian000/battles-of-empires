// movement.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { spawnDebris, spawnParticles } from './combat';
import { G, angDiff, clamp, lerp, traitMods, type Soldier, type Unit } from './core';
import { ARTILLERY, WEAPONS } from './data';
import { toast } from './hud';
import { haltUnit } from './orders';
import { MAT, WALK_INNER_LIMIT, WALK_OUTER_LIMIT } from './scene';
import { WALL_H } from './sim';
import { distToSegment, groundH, inRiver, inWoods, zoneAt } from './terrain';
import { aliveMen, formationSlots, slotWorld, unitVisible, unitWidth } from './units';
import { segmentAt } from './walls';
import * as THREE from 'three';

export function onRoad(x: number, z: number): boolean {
  return !!G.scenario.road?.some(r => distToSegment(x,z,r.x1,r.z1,r.x2,r.z2) < 5);
}

export function terrainSpeedFactor(u: Unit, x: number, z: number): number {
  let f = 1;
  if (zoneAt(x,z,'mud')) f *= u.def.mounted ? .35 : .55;
  if (zoneAt(x,z,'marsh')) f *= u.def.mounted ? .42 : .62;
  if (onRoad(x,z) && !zoneAt(x,z,'mud') && !zoneAt(x,z,'marsh')) f *= 1.18;
  if (inWoods(x,z)) f *= u.def.mounted ? .58 : .74;
  if (inRiver(x,z)) f *= .4;
  if (zoneAt(x,z,'rough')) f *= .66;
  for (const ft of G.features) {
    if (ft.destroyed || (ft.def.kind!=='fence' && ft.def.kind!=='stakes')) continue;
    if (Math.abs(x-ft.def.x) < ft.def.w/2 && Math.abs(z-ft.def.z) < ft.def.d/2+2.5) { f *= .5; break; }
  }
  const slope = groundH(x + Math.sin(u.facing)*4, z - Math.cos(u.facing)*4) - groundH(x,z);
  if (slope > 1.2) f *= clamp(1 - slope*.09, .45, 1);
  else if (slope < -1.2) f *= 1.08;
  return f;
}

// ---- collision: oriented feature rects, tree trunks, soldier separation ----
export const BLOCKING = new Set(['wall','building','tower','tent','supply','gate']);

/** Mounted centre clearance vs features. The old .75 let the horse body
 *  (rendered ~1.3x, muzzle ~2.5m ahead of the soldier centre, rump/tail
 *  ~1.8m behind) clip through wall faces (Ian screenshot, Dec 21). */
export const MOUNTED_FEATURE_RADIUS = 1.15;
// Oriented horse capsule samples along the facing axis: nose, centre,
// rump. A plain circle either clips the muzzle head-on or hovers metres
// off the wall side-on; samples keep the whole length out of the rect.
const HORSE_SAMPLES = [
  { along: 2.0, r: .62 },                    // muzzle reach 2.62
  { along: 0, r: MOUNTED_FEATURE_RADIUS },   // centre / flank
  { along: -1.25, r: .6 },                   // rump+tail reach 1.85
];

// Last resolved position per body, for swept entry-side push-out. A gallop
// step is small (fastest horse 5.7 m/s, slot step <= ~0.4m per 1/30s
// substep, separation push <= .32m), far under a wall's 5m depth, so a
// body cannot tunnel in one step; but slot catch-up / separation can land
// a body past a rect centreline, where min-penetration push-out would
// eject it through the far face. Remembering where it came from lets us
// push back out the entry face instead. Steps over 2.6m are teleports /
// spawns / ladder placements, not movement: no sweep for those.
const lastResolved = new WeakMap<object, {x:number;z:number}>();
function sweptPrev(m: {x:number;z:number}): {x:number;z:number} | undefined {
  const prev = lastResolved.get(m);
  if (!prev || Math.hypot(m.x - prev.x, m.z - prev.z) > 2.6) return undefined;
  return prev;
}

function resolvePointCollision(m: {x:number;z:number}, radius: number,
  checkFeatures: boolean, checkTrees: boolean,
  prev?: {x:number;z:number}) {
  for (const f of checkFeatures ? G.features : []) {
    if (f.destroyed || !BLOCKING.has(f.def.kind)) continue;
    const dx = m.x - f.def.x, dz = m.z - f.def.z;
    if (Math.abs(dx) > f.def.w/2 + radius + 2.6 ||
        Math.abs(dz) > f.def.d/2 + radius + 2.6) continue;
    const rot = f.def.rot || 0;
    const cos = Math.cos(-rot), sin = Math.sin(-rot);
    let lx = dx*cos - dz*sin, lz = dx*sin + dz*cos;
    const hx = f.def.w/2 + radius, hz = f.def.d/2 + radius;
    const inside = Math.abs(lx) < hx && Math.abs(lz) < hz;
    let resolved = false;
    if (prev) {
      const pdx = prev.x - f.def.x, pdz = prev.z - f.def.z;
      const plx = pdx*cos - pdz*sin, plz = pdx*sin + pdz*cos;
      const prevOutside = Math.abs(plx) >= hx || Math.abs(plz) >= hz;
      if (prevOutside && (lx !== plx || lz !== plz)) {
        // slab entry/exit times for the prev->current segment
        const vx = lx - plx, vz = lz - plz;
        const txa = vx ? (-hx - plx) / vx : -Infinity, txb = vx ? (hx - plx) / vx : Infinity;
        const tza = vz ? (-hz - plz) / vz : -Infinity, tzb = vz ? (hz - plz) / vz : Infinity;
        const tEnter = Math.max(Math.min(txa, txb), Math.min(tza, tzb));
        const tExit = Math.min(Math.max(txa, txb), Math.max(tza, tzb));
        // crossed the interior (not just grazed a face while sliding along it)
        const tm = (Math.max(tEnter, 0) + Math.min(tExit, 1)) / 2;
        const crossed = tEnter < tExit && tExit > 0 && tEnter < 1 &&
          Math.abs(plx + vx * tm) < hx && Math.abs(plz + vz * tm) < hz;
        if (inside || crossed) {
          // push back out the entry face, keeping the tangential slide
          const entryAxisX = tEnter > 1e-6
            ? Math.min(txa, txb) > Math.min(tza, tzb)
            : Math.abs(plx) - hx > Math.abs(plz) - hz;
          if (entryAxisX) lx = Math.sign(plx || lx || 1) * hx;
          else lz = Math.sign(plz || lz || 1) * hz;
          resolved = true;
        }
      }
    }
    if (!resolved && inside) {
      const pushX = hx - Math.abs(lx), pushZ = hz - Math.abs(lz);
      if (pushX < pushZ) lx = Math.sign(lx || 1) * hx;
      else lz = Math.sign(lz || 1) * hz;
      resolved = true;
    }
    if (resolved) {
      const c2 = Math.cos(rot), s2 = Math.sin(rot);
      m.x = f.def.x + lx*c2 - lz*s2;
      m.z = f.def.z + lx*s2 + lz*c2;
    }
  }
  // tree trunks via static spatial hash (cell 4m)
  if (!checkTrees) return;
  const tcx = Math.floor(m.x/4), tcz = Math.floor(m.z/4);
  for (let gx = tcx-1; gx <= tcx+1; gx++) for (let gz = tcz-1; gz <= tcz+1; gz++) {
    const arr = G.treeGrid.get(gx+','+gz); if (!arr) continue;
    for (const t of arr) {
      if (t.fallT > 0) continue;
      const dx = m.x - t.x, dz = m.z - t.z;
      if (Math.abs(dx) > radius + 1.2 || Math.abs(dz) > radius + 1.2) continue;
      const d2 = dx*dx + dz*dz, rr = radius + .34*t.s;
      if (d2 < rr*rr && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        m.x = t.x + dx/d*rr; m.z = t.z + dz/d*rr;
      }
    }
  }
}

export function resolveFeatureCollision(m: {x:number;z:number}, radius: number, checkFeatures = true, checkTrees = true) {
  resolvePointCollision(m, radius, checkFeatures, checkTrees, sweptPrev(m));
  lastResolved.set(m, { x: m.x, z: m.z });
}

/** Mounted collision: resolve every horse-capsule sample, translating the
 *  soldier centre by each sample's correction, so nose and rump stay out
 *  of wall faces at any approach angle. */
export function resolveMountedCollision(m: {x:number;z:number}, facing: number,
  checkFeatures = true, checkTrees = true) {
  const prev = sweptPrev(m);
  const fx = Math.sin(facing), fz = -Math.cos(facing);
  const applied = { x: 0, z: 0 };
  for (let pass = 0; pass < 2; pass++) {
    for (const s of HORSE_SAMPLES) {
      const p = { x: m.x + fx * s.along, z: m.z + fz * s.along };
      const before = { ...p };
      // prev sample shifted by corrections already applied, so the swept
      // segment is the body's own movement, not movement + correction
      const prevP = prev && pass === 0
        ? { x: prev.x + fx * s.along + applied.x, z: prev.z + fz * s.along + applied.z }
        : undefined;
      resolvePointCollision(p, s.r, checkFeatures, checkTrees, prevP);
      applied.x += p.x - before.x; applied.z += p.z - before.z;
      m.x += p.x - before.x; m.z += p.z - before.z;
    }
  }
  lastResolved.set(m, { x: m.x, z: m.z });
}

export function soldierRadius(u: Unit): number { return u.def.mounted ? .82 : .38; }

// ---- wall walk: keep on-wall soldiers on the slab (scene.ts WALK_*) ----
// A man on the walk is INSIDE the wall/gate feature rect by design, so
// feature collision must not run on him: it used to eject men (and the
// unit centre) to rect edge + radius, i.e. past the slab edge, leaving
// archers floating beside the wall at WALL_H (Ian's screenshot).
export function onWalk(u: Unit): boolean { return u.onWall || u.wallBlend > .5; }

interface WallWalkFrame { cx: number; cz: number; outX: number; outZ: number }
function wallWalkFrame(u: Unit): WallWalkFrame | null {
  const seg = G.wallSegments.find(s => s.id === u.wallSeg)
    ?? segmentAt(G.wallSegments, u.x, u.z, 30);
  if (!seg) return null;
  // outwardFacing is a game facing (0=north/-z, PI=south/+z)
  return { cx: seg.cx, cz: seg.cz,
    outX: Math.sin(seg.outwardFacing), outZ: -Math.cos(seg.outwardFacing) };
}
/** Signed offset from the walk centreline, positive toward the parapet. */
function walkOffset(fr: WallWalkFrame, x: number, z: number): number {
  return (x - fr.cx) * fr.outX + (z - fr.cz) * fr.outZ;
}
/** Hard-clamp a point's walk offset onto the slab (separation drift). */
function clampToWalk(fr: WallWalkFrame, m: {x:number;z:number}) {
  const o = walkOffset(fr, m.x, m.z);
  const c = clamp(o, -WALK_INNER_LIMIT, WALK_OUTER_LIMIT);
  if (c !== o) { m.x += fr.outX * (c - o); m.z += fr.outZ * (c - o); }
}

export function applySeparation(dt: number) {
  // spatial hash, cell 2.4m
  const cell = 2.4;
  const grid = new Map<number, Soldier[]>();
  const all: Soldier[] = [];
  for (const u of G.units) {
    if (u.state==='destroyed' || u.state==='escaped') continue;
    for (const m of u.men) {
      if (!m.alive) continue;
      all.push(m);
      const k = (Math.floor(m.x/cell)+200) * 1000 + (Math.floor(m.z/cell)+200);
      const arr = grid.get(k); if (arr) arr.push(m); else grid.set(k, [m]);
    }
  }
  const push = new Map<Soldier, {x:number;z:number}>();
  for (const m of all) {
    const cx = Math.floor(m.x/cell), cz = Math.floor(m.z/cell);
    const r1 = soldierRadius(m.unit);
    for (let gx = cx-1; gx <= cx+1; gx++) for (let gz = cz-1; gz <= cz+1; gz++) {
      const arr = grid.get((gx+200)*1000+(gz+200)); if (!arr) continue;
      for (const n of arr) {
        if (n === m || n.renderIdx <= m.renderIdx) continue;
        const dx = n.x-m.x, dz = n.z-m.z;
        const rr = r1 + soldierRadius(n.unit);
        const d2 = dx*dx+dz*dz;
        if (d2 >= rr*rr || d2 < 0.000001) continue;
        const d = Math.sqrt(d2), overlap = (rr-d) * .5;
        const ux = dx/d, uz = dz/d;
        const pm = push.get(m) || {x:0,z:0}; pm.x -= ux*overlap; pm.z -= uz*overlap; push.set(m, pm);
        const pn = push.get(n) || {x:0,z:0}; pn.x += ux*overlap; pn.z += uz*overlap; push.set(n, pn);
      }
    }
  }
  const maxPush = 2.6 * dt + .06;
  for (const [m, p] of push) {
    const len = Math.hypot(p.x, p.z);
    const scale = len > maxPush ? maxPush/len : 1;
    m.x += p.x*scale; m.z += p.z*scale;
    if (onWalk(m.unit)) {
      // on the slab: no feature ejection, separation may not shove a man
      // off the edge, and feet stay at walk height (was groundH: detached
      // shadow / sunk feet whenever separation touched a wall man)
      const fr = wallWalkFrame(m.unit);
      if (fr) clampToWalk(fr, m);
      m.y = groundH(m.x, m.z) + WALL_H * m.unit.wallBlend;
    } else {
      if (m.unit.def.mounted) resolveMountedCollision(m, m.unit.facing);
      else resolveFeatureCollision(m, soldierRadius(m.unit));
      m.y = groundH(m.x, m.z);
    }
  }
  // unit footprint avoidance: formations shoulder each other aside instead
  // of passing through; enemy contact stops at melee distance.
  for (let i = 0; i < G.units.length; i++) for (let j = i+1; j < G.units.length; j++) {
    const a = G.units[i], b = G.units[j];
    if (a.state==='destroyed'||b.state==='destroyed'||a.state==='escaped'||b.state==='escaped') continue;
    if (!aliveMen(a) || !aliveMen(b)) continue;
    const dx = b.x-a.x, dz = b.z-a.z;
    const d = Math.hypot(dx,dz);
    const friendly = a.side === b.side;
    const minD = friendly
      ? Math.max(9, (unitWidth(a)+unitWidth(b))*.30)
      : 7.5;
    if (d < minD && d > .01) {
      const pushAmt = Math.min((minD-d)*.5, 3.2*dt + .05);
      const ux = dx/d, uz = dz/d;
      const aFree = a.state!=='routing', bFree = b.state!=='routing';
      if (friendly) {
        // passage of lines: shoulder laterally past each other (opposite
        // offsets) instead of deadlocking head-on; slight slowdown via
        // separation while files interleave
        const px = -uz, pz = ux;
        if (aFree) { a.x += px*pushAmt*1.15 - ux*pushAmt*.25; a.z += pz*pushAmt*1.15 - uz*pushAmt*.25; }
        if (bFree) { b.x -= px*pushAmt*1.15 + ux*pushAmt*.25; b.z -= pz*pushAmt*1.15 + uz*pushAmt*.25; }
      } else {
        if (aFree) { a.x -= ux*pushAmt; a.z -= uz*pushAmt; }
        if (bFree) { b.x += ux*pushAmt; b.z += uz*pushAmt; }
      }
    }
  }
  // gates can be forced by infantry at close quarters
  for (const f of G.features) {
    if (f.destroyed || f.def.kind !== 'gate') continue;
    const attackers = G.units.filter(u => u.state!=='routing' && u.state!=='destroyed' &&
      !u.def.mounted && !u.def.artillery && Math.hypot(u.x-f.def.x, u.z-f.def.z) < 15);
    if (attackers.length) {
      f.hp -= dt * 5 * attackers.length;
      if (G.rng() < dt*2) spawnParticles(f.def.x, groundH(f.def.x,f.def.z)+2.5, f.def.z, 3, 1, 3, 1.2, .9);
      if (f.hp <= 0) {
        f.destroyed = true; f.group.visible = false;
        spawnDebris(f.def.x, groundH(f.def.x,f.def.z)+2.5, f.def.z, 12, MAT.wood);
        toast('The gate is forced!', 'good');
      }
    }
  }
}

// ---- cohesion / post-impact dissolution (footage gap #4) ----
// Disorder is implicit, derived from state/engaged/recentCas (charge impact
// spikes recentCas on both sides and sets engaged, so no combat trigger or
// core field is needed) and smoothed per unit: rises fast on impact/melee/
// rout, recovers slowly only when steady and disengaged (idle or marching
// formed), so a charge aftermath stays a loose crowd for ~15s, not a
// rectangle that snaps back. Visual only: casualties/morale untouched.
const disorderState = new WeakMap<Unit, number>();
export function unitDisorder(u: Unit): number { return disorderState.get(u) || 0; }

function disorderTarget(u: Unit): number {
  if (u.def.artillery) return 0; // crews stay at their guns
  let t: number;
  if (u.state === 'routing') t = 1;
  else if (u.engaged) t = (u.def.mounted ? .8 : .6) + Math.min(.2, u.recentCas * .04);
  else if (u.state === 'wavering') t = .45 + Math.min(.25, u.recentCas * .04);
  else t = Math.min(.45, u.recentCas * .045); // under fire loosens, formed march ~0
  const f = u.formation;
  if (f === 'square' || f === 'shieldwall' || f === 'schiltron' || f === 'testudo') t *= .35;
  else if (f === 'column') t *= .7;
  else if (f === 'loose') t = Math.min(1, t * 1.15);
  if (u.onWall) t *= .25; // wall walk stays dressed
  return clamp(t, 0, 1);
}

function updateDisorder(u: Unit, dt: number): number {
  const cur = disorderState.get(u) || 0;
  const target = disorderTarget(u);
  let next: number;
  if (target > cur) next = cur + (target - cur) * Math.min(1, dt * (u.state === 'routing' ? 1.5 : 2.4));
  else {
    // reforming is slow work, faster standing still than on the march
    const rate = u.speedNow < .3 ? .2 : .11;
    next = Math.max(target, cur - dt * rate);
  }
  disorderState.set(u, next);
  return next;
}

// deterministic per-man seed from phase (stable for the man's whole life,
// survives slot reassignment)
const hash01 = (n: number) => { const s = Math.sin(n) * 43758.5453; return s - Math.floor(s); };

// ---- riderless horses ----
// A dead rider's horse wanders: stands a few seconds, then walks off at an
// individual heading/speed with pauses, milling within ~26m of where the
// rider fell. State lives here (movement owns positions); the dead body
// itself never moves (m.x/m.z stay frozen for the bodies branch).
// RENDER CONTRACT (integrator / dead-bodies branch): in renderMen, for a
// dead mounted man, draw the rider parts at the frozen body anchor with
// deadFacing, but draw horseBody/horseNeck/horseLegF/horseLegB/saddle at
// riderlessHorse(m) {x,z,heading,speed} (heading uses unit-facing
// convention: 0 = north/-z, rotation.y = -heading; y = groundH(x,z);
// leg swing from speed, neck down when speed ~ 0). Null until the rider
// has fallen (deadT >= 1), so the horse starts at the body.
export interface RiderlessHorse { x: number; z: number; heading: number; speed: number; anchorX: number; anchorZ: number }
interface HorseState extends RiderlessHorse { waitUntil: number; walkSpeed: number }
const horseState = new WeakMap<Soldier, HorseState>();
export function riderlessHorse(m: Soldier): RiderlessHorse | null {
  if (m.alive || !m.unit.def.mounted) return null;
  return horseState.get(m) || null;
}

function updateRiderlessHorses(u: Unit, dt: number) {
  if (!u.def.mounted || u.dismounted) return;
  for (const m of u.men) {
    if (m.alive || m.deadT < 1) continue; // rider still falling: horse stands
    let h = horseState.get(m);
    if (!h) {
      h = { x: m.x, z: m.z, anchorX: m.x, anchorZ: m.z,
        heading: u.facing + (hash01(m.phase * 91.7) - .5) * 2.4,
        speed: 0, walkSpeed: .55 + hash01(m.phase * 47.3) * .6,
        waitUntil: G.battleTime + 1 + hash01(m.phase * 13.9) * 3.5 };
      horseState.set(m, h);
      continue;
    }
    if (G.battleTime < h.waitUntil) { h.speed = 0; continue; }
    // individual turning wander with graze pauses (seeded by phase)
    const turn = Math.sin(G.battleTime * (.16 + hash01(m.phase * 7.1) * .22) + m.phase * 3.1);
    h.heading += turn * dt * .55;
    const dxa = h.anchorX - h.x, dza = h.anchorZ - h.z;
    const dAnchor = Math.hypot(dxa, dza);
    if (dAnchor > 26) { // drift back toward the battlefield, don't leave it
      const home = Math.atan2(dxa, -dza);
      h.heading += clamp(angDiff(home, h.heading), -dt * .8, dt * .8);
    }
    const grazing = Math.sin(G.battleTime * .11 + m.phase * 5.3) < -.45;
    const wantSpeed = grazing ? .06 : h.walkSpeed;
    h.speed = lerp(h.speed, wantSpeed, Math.min(1, dt * .8));
    h.x += Math.sin(h.heading) * h.speed * dt;
    h.z += -Math.cos(h.heading) * h.speed * dt;
    h.x = clamp(h.x, -232, 232); h.z = clamp(h.z, -172, 172);
    resolveFeatureCollision(h, .82);
  }
}

export function updateUnitMovement(u: Unit, dt: number) {
  updateRiderlessHorses(u, dt); // even if the unit is destroyed/escaped
  const alive = aliveMen(u);
  if (!alive || u.state === 'destroyed' || u.state === 'escaped') { u.speedNow = 0; return; }
  // --- ladders: infantry ordered beyond a wall climbs it
  if (!u.onWall && !u.def.mounted && !u.def.artillery && u.state !== 'routing') {
    const destZ = u.hasDest ? u.destZ : (u.target ? u.target.z : u.z);
    for (const f of G.features) {
      if (f.destroyed || f.def.kind !== 'wall' || (f.def.label||'').includes('Stone wall')) continue;
      const horiz = f.def.w > f.def.d;
      if (!horiz) continue;
      const nearFace = Math.abs(u.x - f.def.x) < f.def.w/2 && Math.abs(u.z - (f.def.z + f.def.d/2)) < 9 && u.z > f.def.z;
      const wantsBeyond = destZ < f.def.z - 4;
      if (nearFace && wantsBeyond && u.ladderT === 0) {
        u.ladderT = 0.0001; u.ladderX = u.x; u.ladderZ = f.def.z; u.climbed = 0;
        toast(`Ladders against the wall! ${u.name} climbs - one man every few seconds, defenseless.`,
          u.side===G.playerSide && !G.aiVsAi ? 'good' : 'bad');
        if (G.worldGroup) {
          const lad = new THREE.Group();
          for (const off of [-.55,.55]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(.16,7.4,.16), MAT.woodDark);
            rail.position.set(off, 3.4, 0); lad.add(rail);
          }
          for (let i = 0; i < 9; i++) {
            const rung = new THREE.Mesh(new THREE.BoxGeometry(1.25,.13,.13), MAT.wood);
            rung.position.set(0, .6+i*.78, 0); lad.add(rung);
          }
          lad.position.set(u.x, groundH(u.x, f.def.z+f.def.d/2+1.6), f.def.z + f.def.d/2 + 1.6);
          lad.rotation.x = -.28;
          G.worldGroup.add(lad);
        }
      }
    }
  }
  if (u.ladderT > 0 && !u.onWall) {
    u.ladderT += dt;
    u.speedNow = 0;
    const menAlive = u.men.filter(m => m.alive);
    const shouldBeUp = Math.min(menAlive.length, Math.floor(u.ladderT / 1.4));
    menAlive.forEach((m, i) => {
      if (i < shouldBeUp) {
        const slot = formationSlots(u)[m.slotIdx] || {x:0,z:0};
        m.x = u.ladderX + slot.x*.55; m.z = u.ladderZ + slot.z*.4;
        m.y = groundH(m.x,m.z) + WALL_H;
      } else if (i === shouldBeUp) {
        const frac = (u.ladderT % 1.4) / 1.4;
        m.x = u.ladderX; m.z = u.ladderZ + 4.2 - frac*4.2;
        m.y = groundH(m.x,m.z) + WALL_H * frac;
      }
    });
    u.climbed = shouldBeUp;
    if (shouldBeUp >= Math.max(8, menAlive.length * .62)) {
      u.onWall = true; u.wallBlend = 1; u.ladderT = 0; u.x = u.ladderX; u.z = u.ladderZ;
      if (!u.wallSeg) u.wallSeg = segmentAt(G.wallSegments, u.x, u.z, 30)?.id ?? null;
      u.hasDest = false; u.order = 'idle';
      toast(`${u.name} is on the wall walk!`, u.side===G.playerSide && !G.aiVsAi ? 'good' : 'bad');
    }
    return;
  }
  // wall-walk path: stairs up, along segments, stairs down
  u.wallBlend = clamp(u.wallBlend + ((u.onWall ? 1 : 0) - u.wallBlend) * Math.min(1, dt*1.6), 0, 1);
  if (u.wallPath.length && u.state !== 'routing') {
    const wp = u.wallPath[0];
    const d = Math.hypot(wp.x-u.x, wp.z-u.z);
    if (d < 2.4) {
      u.wallPath.shift();
      u.onWall = wp.onWall;
      if (!u.wallPath.length) {
        u.order = 'idle';
        if (u.onWall && u.destFacing !== null) u.facing = u.destFacing;
      }
    } else {
      const wantFacing = Math.atan2(wp.x-u.x, -(wp.z-u.z));
      u.facing += clamp(angDiff(wantFacing, u.facing), -dt*1.6, dt*1.6);
      const speed = u.def.speed * (u.run ? 1.5 : 1) * (wp.onWall ? .92 : 1);
      u.x += (wp.x-u.x)/d * Math.min(d, speed*dt);
      u.z += (wp.z-u.z)/d * Math.min(d, speed*dt);
      u.speedNow = lerp(u.speedNow, speed, .2);
      u.onWall = wp.onWall || u.wallBlend > .5;
    }
    return;
  }
  // on-wall units ordered along the walk stay at wall z
  if (u.onWall && u.hasDest) { u.destZ = u.z; }
  let tx = u.x, tz = u.z, wantMove = false, wantRun = u.run;
  if (u.state === 'routing') {
    const homeNorthA = ['rovine','vaslui','calugareni','plevna'].includes(G.scenario.id);
    const exitZ = u.side === 'a' ? (homeNorthA ? -175 : 175)
      : (G.scenario.id==='posada' || G.scenario.id==='sarmizegetusa' || G.scenario.id==='targoviste' || homeNorthA ? (homeNorthA ? 175 : -175) : -175);
    tx = u.x * .55; tz = exitZ; wantMove = true; wantRun = true;
    if (Math.abs(u.z) > 168) { u.state = 'escaped'; if (u.banner) u.banner.visible = false; return; }
  } else if (u.order === 'attack' || u.order === 'melee') {
    const t = u.target;
    if (!t || t.state === 'destroyed' || t.state === 'escaped') { haltUnit(u); }
    else {
      const d = Math.hypot(t.x-u.x, t.z-u.z);
      // melee stop distance is centre-to-centre; front ranks sit near the
      // centre, so 11m left an 11m no-contact gap (Ian Hastings stall)
      let stopAt = 4.5;
      if (u.order === 'attack' && u.def.missile) stopAt = WEAPONS[u.def.missile].range * .8;
      else if (u.order === 'attack' && u.def.artillery) stopAt = ARTILLERY[u.def.artillery].range * .75;
      else if (u.def.mounted) stopAt = 5;
      if (d > stopAt) { tx = t.x; tz = t.z; wantMove = true;
        if (u.order === 'melee' && (u.def.mounted ? d < 85 : d < 34)) wantRun = true; }
      else {
        const wantFacing = Math.atan2(t.x-u.x, -(t.z-u.z));
        u.facing += clamp(angDiff(wantFacing, u.facing), -dt*1.4, dt*1.4);
      }
    }
  } else if (u.hasDest) {
    const d = Math.hypot(u.destX-u.x, u.destZ-u.z);
    if (d < 2.2) {
      u.hasDest = false; u.order = 'idle';
      if (u.destFacing !== null) u.facing = u.destFacing;
    } else { tx = u.destX; tz = u.destZ; wantMove = true; }
  }
  if (wantMove) {
    const wantFacing = Math.atan2(tx-u.x, -(tz-u.z));
    const turnRate = u.def.mounted ? 1.5 : 1.05;
    u.facing += clamp(angDiff(wantFacing, u.facing), -dt*turnRate, dt*turnRate);
    const aligned = Math.abs(angDiff(wantFacing, u.facing)) < .85;
    let speed = u.def.speed * (wantRun ? (u.def.mounted ? 1.62 : 1.95) : 1);
    if (u.formation === 'square' || u.formation === 'shieldwall' || u.formation === 'testudo') speed *= .52;
    if (u.formation === 'schiltron') speed *= .45;
    if (u.formation === 'column') speed *= 1.12;
    if (u.def.artillery) speed = Math.min(speed, 1.5);
    speed *= terrainSpeedFactor(u, u.x, u.z);
    { const tm = traitMods(u.side).terrainMult || 1;
      if (tm !== 1) speed *= 1; // terrain trait applied inside factor via speedMult below
      speed *= (traitMods(u.side).speedMult || 1); }
    if (u.dismounted) speed = Math.min(speed, 1.9);
    speed *= clamp(1 - u.fatigue*.0035, .62, 1);
    if (!aligned) speed *= .3;
    const d = Math.hypot(tx-u.x, tz-u.z);
    const step = Math.min(d, speed*dt);
    if (d > .01) {
      u.x += (tx-u.x)/d * step; u.z += (tz-u.z)/d * step;
    }
    u.speedNow = lerp(u.speedNow, speed, .18);
    u.fatigue = clamp(u.fatigue + dt * (wantRun ? (u.def.mounted ? 1.05 : .8) : .16) * (zoneAt(u.x,u.z,'mud') ? 2.4 : zoneAt(u.x,u.z,'marsh') ? 1.7 : onRoad(u.x,u.z) ? .7 : 1), 0, 100);
    if (u.def.mounted && u.speedNow > 4.4 && G.rng() < dt*7)
      spawnParticles(u.x, groundH(u.x,u.z)+.6, u.z, 2, 1, unitWidth(u)*.3, .8, 1.6);
  } else {
    u.speedNow = lerp(u.speedNow, 0, .2);
    if (u.speedNow < .25) { if (!u.stillSince) u.stillSince = G.battleTime; } else u.stillSince = 0;
    u.fatigue = clamp(u.fatigue - dt * (u.engaged ? .12 : 1.05), 0, 100);
    if (u.destFacing !== null && !u.hasDest) {
      u.facing += clamp(angDiff(u.destFacing, u.facing), -dt*1.2, dt*1.2);
    }
  }
  u.x = clamp(u.x, -232, 232); u.z = clamp(u.z, -172, 172);
  const nearBlocking = G.features.some(f => !f.destroyed && BLOCKING.has(f.def.kind) &&
    Math.abs(u.x-f.def.x) < f.def.w/2 + 26 && Math.abs(u.z-f.def.z) < f.def.d/2 + 26);
  const nearTrees = G.scenario.zones.some(zn => zn.kind==='woods' &&
      Math.hypot(u.x-zn.x, u.z-zn.z) < zn.r + 24) ||
    G.features.some(f => f.def.kind==='woods' && Math.abs(u.x-f.def.x) < f.def.w/2+24 && Math.abs(u.z-f.def.z) < f.def.d/2+24);
  // on-wall centre sits inside the wall rect on purpose; collision would
  // eject it to rect edge + 2.2, dragging the whole formation off the walk
  if (nearBlocking && !onWalk(u)) resolveFeatureCollision(u, 2.2, true, false);
  // soldiers to slots
  const slots = formationSlots(u);
  const aliveMenList = u.men.filter(m => m.alive);
  // stable slot assignment: when formation shape/count changes, each man
  // takes the nearest free slot instead of reshuffling by list index
  const assignKey = u.slotsKey + '|' + aliveMenList.length;
  if ((u as any)._assignKey !== assignKey) {
    (u as any)._assignKey = assignKey;
    const free = new Set(slots.map((_, i) => i));
    const cosF = Math.cos(-u.facing), sinF = Math.sin(-u.facing);
    const order = [...aliveMenList].sort((a,b) =>
      Math.hypot(a.x-u.x, a.z-u.z) - Math.hypot(b.x-u.x, b.z-u.z));
    for (const m of order) {
      const dx = m.x-u.x, dz = m.z-u.z;
      const lx = dx*cosF - dz*sinF, lz = dx*sinF + dz*cosF;
      let best = -1, bestD = 1e9;
      for (const i of free) {
        const d = (slots[i].x-lx)**2 + (slots[i].z-lz)**2;
        if (d < bestD) { bestD = d; best = i; }
      }
      if (best >= 0) { m.slotIdx = best; free.delete(best); }
    }
  }
  // On the wall walk, formation depth (rank gap x ranks, loose/shieldwall/
  // column especially) can exceed the slab depth and hang the rear rank
  // off the edge. Compress the slots' walk offsets onto the slab band
  // [-WALK_INNER_LIMIT, +WALK_OUTER_LIMIT]: scale only when the formation
  // is deeper than the band, shift only when it is displaced off it, so
  // rank spacing survives whenever it fits.
  const walkFr = onWalk(u) ? wallWalkFrame(u) : null;
  let walkScale = 1, walkShift = 0;
  if (walkFr && slots.length) {
    let lo = Infinity, hi = -Infinity;
    for (const s of slots) {
      const w = slotWorld(u, s), o = walkOffset(walkFr, w.x, w.z);
      if (o < lo) lo = o; if (o > hi) hi = o;
    }
    const band = WALK_INNER_LIMIT + WALK_OUTER_LIMIT;
    if (hi - lo > band) walkScale = band / (hi - lo);
    lo *= walkScale; hi *= walkScale;
    if (hi > WALK_OUTER_LIMIT) walkShift = WALK_OUTER_LIMIT - hi;
    if (lo + walkShift < -WALK_INNER_LIMIT) walkShift = -WALK_INNER_LIMIT - lo;
  }
  const disorder = updateDisorder(u, dt);
  const routing = u.state === 'routing';
  const halfWidth = unitWidth(u) / 2 + 1;
  aliveMenList.forEach((m) => {
    const s = slots[m.slotIdx] || slots[0] || {x:0,z:0};
    m.slotX = s.x; m.slotZ = s.z;
    let lx = s.x, lz = s.z;
    let speedFactor = 1;
    if (disorder > .01) {
      // per-man scatter seeded by phase: direction/radius fixed per man,
      // angle drifts slowly so the crowd mills instead of jittering in place
      const h1 = hash01(m.phase * 127.1 + u.id * 17.3);
      const h2 = hash01(m.phase * 311.7 + u.id * 29.1);
      const h3 = hash01(m.phase * 74.7 + u.id * 7.7);
      const ang = h1 * Math.PI * 2 + G.battleTime * (h3 - .5) * .12 * disorder;
      const mag = disorder * (u.def.mounted ? 3.8 : 2.0) * (routing ? 1.8 : 1) * (.25 + .75 * h2);
      lx += Math.cos(ang) * mag;
      lz += Math.sin(ang) * mag;
      if (routing) {
        // formation dissolves: men string out along the line of flight at
        // individual speeds/headings (lateral scatter above is the heading)
        lz += (h2 - .5) * 2 * disorder * (u.def.mounted ? 7 : 5.5);
        speedFactor = 1 + (h3 - .5) * .85;
      } else {
        speedFactor = 1 + disorder * (h3 - .5) * .45;
        if (u.engaged) {
          // melee front ranks push/bulge forward unevenly, centre most;
          // rear ranks stay back and scatter (still running in)
          const frontness = Math.exp(-Math.max(0, s.z) / 2.5);
          const centerness = 1 - Math.min(1, Math.abs(s.x) / halfWidth) * .45;
          lz -= disorder * (u.def.mounted ? 2.6 : 1.6) * frontness * centerness * (.4 + .9 * h1);
        }
      }
    }
    const w = slotWorld(u, { x: lx, z: lz });
    if (walkFr) {
      const o = walkOffset(walkFr, w.x, w.z);
      const c = clamp(o * walkScale + walkShift, -WALK_INNER_LIMIT, WALK_OUTER_LIMIT);
      w.x += walkFr.outX * (c - o); w.z += walkFr.outZ * (c - o);
    }
    const dx = w.x-m.x, dz = w.z-m.z, d = Math.hypot(dx,dz);
    const maxStep = (u.def.speed * (wantRun?1.95:1.35) + d*.55) * dt * speedFactor;
    if (d > .03) { const st = Math.min(d, maxStep); m.x += dx/d*st; m.z += dz/d*st; }
    if (walkFr) clampToWalk(walkFr, m); // never end a tick hanging off the slab
    else if (nearBlocking || nearTrees) {
      if (u.def.mounted) resolveMountedCollision(m, u.facing, nearBlocking, nearTrees);
      else resolveFeatureCollision(m, .5, nearBlocking, nearTrees);
    }
    m.y = groundH(m.x, m.z) + WALL_H * u.wallBlend;
  });
  // guns follow battery slots
  if (u.def.artillery) {
    const art = ARTILLERY[u.def.artillery];
    u.guns.forEach((gun, gi) => {
      const local = { x: (gi-(art.guns-1)/2)*9, z: 0 };
      const w = slotWorld(u, local);
      if (gun.x === 0 && gun.z === 0) { gun.x = w.x; gun.z = w.z; }
      const gdx = w.x-gun.x, gdz = w.z-gun.z, gd = Math.hypot(gdx,gdz);
      const maxStep = 2.1 * dt + gd * dt * .8;
      if (gd > .02) { const st = Math.min(gd, maxStep); gun.x += gdx/gd*st; gun.z += gdz/gd*st; }
      resolveFeatureCollision(gun, 1.25);
      gun.recoil = Math.max(0, gun.recoil - dt*1.5);
      const back = gun.recoil * 1.15;
      gun.group.position.set(gun.x - Math.sin(u.facing)*back, groundH(gun.x,gun.z), gun.z + Math.cos(u.facing)*back);
      gun.group.rotation.y = -u.facing;
      gun.group.visible = aliveMen(u) > 2 && unitVisible(u);
    });
  }
  if (u.banner) {
    const back = slotWorld(u, { x: 0, z: u.def.mounted ? 2 : 3.2 });
    if (walkFr) clampToWalk(walkFr, back); // banner pole stands on the slab too
    u.banner.position.set(back.x, groundH(back.x,back.z) + WALL_H * u.wallBlend + (u.def.mounted?1.2:0), back.z);
    u.banner.rotation.y = -u.facing + Math.sin(G.battleTime*2.2+u.id)*.05;
    const own = u.side === G.playerSide && !G.aiVsAi;
    u.banner.visible = G.flagMode !== 'off' && aliveMen(u) > 0 && unitVisible(u);
    // Cloth stays small (Attila): mild zoom growth only, the floating
    // icon below carries readability at tactical zoom instead of giant
    // cloth. Shrink zoomed in so the pole does not swamp the men.
    const zoomScale = clamp(G.cam.dist / 170, .7, 1.3);
    const baseScale = (own ? 1.28 : 1.05) * (G.flagMode === 'subtle' ? .68 : 1);
    const bannerScale = baseScale * zoomScale;
    u.banner.scale.setScalar(bannerScale);
    // Floating faction icon: counter-scaled to a near-constant screen
    // size (world width grows with camera distance, capped both ends so
    // it neither balloons close up nor vanishes zoomed out), faded at
    // close zoom where the cloth itself is the read. Routing swaps in
    // the white flash chip on the same ~2Hz beat as the cloth flash;
    // wavering tints amber; missile melee-mode keeps its orange tell.
    const icon = u.banner.getObjectByName('bannerIcon') as THREE.Sprite | undefined;
    if (icon) {
      const iconMat = icon.material as THREE.SpriteMaterial;
      const worldW = clamp(G.cam.dist * .03, 1.7, 6.4) * (icon.userData.iconScale as number || 1)
        * (G.flagMode === 'subtle' ? .8 : 1);
      icon.scale.set(worldW / bannerScale, worldW * .7 / bannerScale, 1);
      const routingIcon = u.state === 'routing';
      const flashOn = routingIcon && (u.shattered ||
        Math.floor(G.battleTime * 2 + u.id * .37) % 2 === 0);
      const wantMap = flashOn ? icon.userData.flashMap : icon.userData.normalMap;
      if (iconMat.map !== wantMap) { iconMat.map = wantMap; iconMat.needsUpdate = true; }
      iconMat.color.set(routingIcon ? 0xffffff
        : u.state === 'wavering' ? 0xffcf8a
        : u.meleeMode && u.def.missile ? 0xffa07a : 0xffffff);
      iconMat.opacity = (own ? .97 : .88) * clamp((G.cam.dist - 30) / 45, .22, 1);
      icon.visible = u.banner.visible;
    }
    const cloth = u.banner.getObjectByName('cloth') as THREE.Mesh | undefined;
    if (cloth) {
      // Rig: cloth origin is its top edge on the horizontal crossbar.
      // NO roll (rotation.z) and no centre yaw ever - that skewed the
      // plane diagonally off the bar. Motion is (a) hang angle about
      // the crossbar axis (rotation.x on the top-edge pivot) and
      // (b) CPU vertex wave in z from userData.base, amplitude growing
      // toward fly (u) and lower edge (v), top edge fixed (v = 0).
      // Routing droop = limp reduced wave + bigger hang angle swinging
      // the lower edge back, plus the white flash below - not a roll.
      const routing = u.state === 'routing';
      cloth.rotation.set(routing ? .34 + Math.sin(G.battleTime*1.6+u.id)*.04
        : Math.sin(G.battleTime*1.7+u.id*2)*.05, 0, 0);
      // morale on the flag: wavering pulses (scale from the top edge,
      // outline child follows), routing droops and flashes white
      const flash = u.state==='wavering' ? 1 + Math.sin(G.battleTime*5)*.12 : 1;
      cloth.scale.set(flash, flash, 1);
      if (u.banner.visible) {
        const amp = routing ? .022 : u.state==='wavering' ? .11 : .085;
        const phase = G.battleTime * (routing ? 2.6 : 5.4) + u.id * 2.1;
        for (const mesh of [cloth,
          u.banner.getObjectByName('flagOutline') as THREE.Mesh | undefined]) {
          if (!mesh) continue;
          const base = mesh.userData.base as Float32Array;
          const w = mesh.userData.clothW as number, h = mesh.userData.clothH as number;
          const pos = mesh.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i++) {
            const bx = base[i*3], by = base[i*3+1];
            const uu = clamp((bx + w/2) / w, 0, 1); // hoist -> fly
            const vv = clamp(-by / h, 0, 1); // top edge -> lower edge
            const weight = (.2 + .8*uu) * vv;
            pos.setZ(i, base[i*3+2] * (routing ? .35 : 1)
              + Math.sin(phase - uu*5.2 - vv*1.3) * amp * weight
              + Math.sin(phase*1.7 - uu*9.0) * amp * .3 * weight);
          }
          pos.needsUpdate = true;
          if (mesh === cloth) mesh.geometry.computeVertexNormals();
        }
      }
      const mat = cloth.material as THREE.MeshStandardMaterial;
      if (u.state==='routing' && u.shattered) {
        // shattered: stays white and dim, no flash - they are done
        mat.emissive.set(0xffffff); mat.emissiveIntensity = .45;
      } else if (u.state==='routing') {
        // Total War routing tell: flag flashes white at ~2Hz, both sides
        const on = Math.floor(G.battleTime*2 + u.id*.37) % 2 === 0;
        mat.emissiveMap = null; // white flash overlays the faction flag
        mat.emissive.set(0xffffff); mat.emissiveIntensity = on ? 1.15 : 0;
      } else if (u.state==='wavering') {
        // wavering: slower amber pulse, distinct from routing white
        mat.emissive.set(0xffb03a);
        mat.emissiveIntensity = .3 + (Math.sin(G.battleTime*5)*.5+.5)*.45;
      }
      else if (own) { mat.emissiveMap = mat.map; mat.emissive.set(0xffffff);
        mat.emissiveIntensity = .32; }
      else { mat.emissiveMap = null; mat.emissiveIntensity = 0; }
    }
    const outline = u.banner.getObjectByName('flagOutline');
    if (outline) outline.visible = G.flagMode === 'obvious';
    // (Pennant beacon retired: the floating banner icon above replaces
    // it, including routing flash and melee-mode tint.)
  }
}
