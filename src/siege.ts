// siege.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { aiControlled } from './ai';
import { applyCasualties, spawnParticles } from './combat';
import { G, type Unit } from './core';
import { emit, emitSound, emitToast } from './contracts/events';
import { orderAttack, orderMove } from './orders';
import { MAT } from './scene';
import { WALL_H } from './sim';
import { groundH } from './terrain';
import { aliveMen, isPlayer } from './units';
import { STAIR_WIDTH, type StairNode, type WallSegment, wallRoute } from './walls';
import * as THREE from 'three';

export function updateSiegeSystems(dt: number) {
  const gate = G.features.find(f => f.def.kind === 'gate');
  if (!gate) return;
  const wallZ = gate.def.z;
  // sector threat readout is in objectiveText; here: oil, gatehouse, ladder push-off, sally
  G.oilCd -= dt;
  const attackersAtGate = G.units.filter(u => u.side === 'a' && u.state !== 'routing' && u.state !== 'destroyed' &&
    !u.onWall && Math.hypot(u.x-gate.def.x, u.z-gate.def.z) < 15);
  if (!gate.destroyed && !G.gatehouseCaptured && attackersAtGate.length) {
    if (G.oilCd < 3 && !G.oilWarned) { G.oilWarned = true;
      emitToast('Boiling oil is being readied above the gate - move or take it!', attackersAtGate.some(u=>isPlayer(u)) ? 'bad' : ''); }
    if (G.oilCd <= 0) {
      G.oilCd = 18; G.oilWarned = false;
      for (const u of attackersAtGate) {
        const cas = Math.max(2, Math.round(aliveMen(u) * .09));
        applyCasualties(u, cas, null); u.morale -= 7;
        spawnParticles(u.x, groundH(u.x,u.z)+3.4, u.z, 22, 2, 4, .6, 1.2);
      }
      emitToast('Boiling oil pours from the gatehouse!', attackersAtGate.some(u=>isPlayer(u)) ? 'bad' : 'good');
      emitSound({ kind: 'thud', volume: .7 });
    }
  }
  // gatehouse capture: attackers on the wall walk above the gate hold it 15s
  if (!G.gatehouseCaptured) {
    const holders = G.units.filter(u => u.side === 'a' && u.onWall && u.state !== 'routing' &&
      Math.abs(u.x-gate.def.x) < 17 && Math.abs(u.z-wallZ) < 10)
      .reduce((sum,u) => sum + aliveMen(u), 0);
    const defenders = G.units.filter(u => u.side === 'b' && u.state !== 'routing' && u.state !== 'destroyed' &&
      Math.abs(u.x-gate.def.x) < 17 && Math.abs(u.z-wallZ) < 14)
      .reduce((sum,u) => sum + aliveMen(u), 0);
    if (holders > 14 && holders > defenders) {
      G.gatehouseTimer += dt;
      if (G.gatehouseTimer > 15) {
        G.gatehouseCaptured = true;
        if (!gate.destroyed) { gate.destroyed = true; gate.group.visible = false; }
        emitToast('Gatehouse captured! Oil and tower fire stop, the gate stands open.', G.playerSide==='a' ? 'good' : 'bad');
        emitSound({ kind: 'bugle', good: G.playerSide==='a' });
      }
    } else G.gatehouseTimer = Math.max(0, G.gatehouseTimer - dt);
  }
  // ladder push-off: wall defenders shove ladders away
  for (const u of G.units) {
    if (u.ladderT <= 0 || u.onWall || u.climbed < 3) continue;
    const defendersNear = G.units.some(d => d.side !== u.side && d.onWall && d.state !== 'routing' &&
      Math.abs(d.x-u.ladderX) < 22 && Math.abs(d.z-u.ladderZ) < 12);
    if (defendersNear && G.rng() < dt * .05) {
      const cas = Math.max(1, Math.round(u.climbed * .5));
      applyCasualties(u, cas, null);
      u.ladderT = 0; u.climbed = 0; u.hasDest = false; u.order = 'idle'; u.morale -= 6;
      emitToast(`Ladder pushed off the wall! ${u.name} loses ${cas} climbers.`, isPlayer(u) ? 'bad' : 'good');
    }
  }
  // defender sally: reserve cavalry sorties vs exposed artillery once gate is open
  // or attackers are shaken; handled via plan flip once
  if (gate.destroyed || G.gatehouseCaptured) {
    for (const u of G.units) {
      if (u.side === 'b' && u.def.mounted && u.plan === 'reserve' && !u.committed && aiControlled(u)) {
        const guns = G.units.find(e => e.side === 'a' && e.def.artillery && e.state !== 'destroyed');
        if (guns) { u.committed = true; u.plan = 'flank';
          emitToast('The garrison sallies against the guns!', G.playerSide==='b' ? 'good' : 'bad'); }
      }
    }
  }
}

export function buildStairGeometry(group: THREE.Group) {
  // Solid stone stairs on the inside face of curtain segments (never in
  // the gate passage; walls.ts places the nodes). Each tread is a solid
  // block from the ground up to its tread height, treads contiguous along
  // the ground->top run, so nothing floats and the mass reads as one
  // attached staircase. The run spans exactly ground node (foot of the
  // first tread) to top node (far edge of the top tread, on the walk),
  // matching the path nodes units climb. Sloped cheek stringers cap both
  // sides, inside the STAIR_WIDTH footprint walls.ts keeps clear of gates.
  for (const st of G.wallStairs) {
    const dx = st.topX - st.groundX, dz = st.topZ - st.groundZ;
    const run = Math.hypot(dx, dz);
    if (run < 1) continue;
    const groundY = groundH(st.groundX, st.groundZ);
    const topY = groundH(st.topX, st.topZ) + WALL_H;
    const baseY = Math.min(groundY, groundH(st.topX, st.topZ)) - .6;
    const stair = new THREE.Group();
    stair.position.set(st.groundX, 0, st.groundZ);
    stair.rotation.y = Math.atan2(dx, dz); // local +z = up the run
    const steps = 9;
    const tread = run / steps;
    for (let i = 0; i < steps; i++) {
      const treadY = groundY + (topY - groundY) * ((i + 1) / steps);
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(STAIR_WIDTH, treadY - baseY, tread + .06), MAT.stone);
      block.position.set(0, (treadY + baseY) / 2, tread * (i + .5));
      block.castShadow = true; block.receiveShadow = true;
      stair.add(block);
    }
    const slope = Math.atan2(topY - groundY, run);
    const stringerLen = Math.hypot(run, topY - groundY) + .4;
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(
        new THREE.BoxGeometry(.45, .95, stringerLen), MAT.stone);
      cheek.position.set(side * (STAIR_WIDTH / 2 - .225),
        (groundY + topY) / 2 + .18, run / 2);
      cheek.rotation.x = -slope;
      cheek.castShadow = true; cheek.receiveShadow = true;
      stair.add(cheek);
    }
    group.add(stair);
  }
}

export function wallOccupant(segId: string, except?: Unit): Unit | null {
  return G.units.find(u => u !== except && u.wallSeg === segId && u.onWall &&
    u.state !== 'destroyed' && u.state !== 'escaped' && aliveMen(u) > 0) ?? null;
}

export function nearestStair(x: number, z: number): StairNode | null {
  let best: StairNode | null = null, bd = 1e9;
  for (const st of G.wallStairs) {
    const d = Math.hypot(st.groundX - x, st.groundZ - z);
    if (d < bd) { bd = d; best = st; }
  }
  return best;
}

/** Best stair for reaching a target segment from the ground: ground
 *  distance plus the wall-walk route from the stair's segment to the
 *  target. Nearest-by-ground alone sends a courtyard unit ordered to the
 *  gatehouse up the back-wall stair (closer as the crow flies) and around
 *  the whole circuit, now that the gatehouse itself has no stair. */
function bestStairFor(u: Unit, seg: WallSegment): StairNode | null {
  const segById = new Map(G.wallSegments.map(s2 => [s2.id, s2]));
  let best: StairNode | null = null, bd = 1e9;
  for (const st of G.wallStairs) {
    const route = wallRoute(G.wallSegments, st.segmentId, seg.id);
    if (!route.length) continue;
    let walk = 0;
    for (let i = 1; i < route.length; i++) {
      const a = segById.get(route[i - 1])!, b = segById.get(route[i])!;
      walk += Math.hypot(b.cx - a.cx, b.cz - a.cz);
    }
    const d = Math.hypot(st.groundX - u.x, st.groundZ - u.z) + walk;
    if (d < bd) { bd = d; best = st; }
  }
  return best;
}

/** Order a unit onto a wall segment: stairs from inside, walk along the
 *  top, or ladders from outside. Returns false with a reason toast. */
export function orderToWall(u: Unit, seg: WallSegment, quiet = false): boolean {
  const say = (msg: string) => { if (!quiet && isPlayer(u)) emitToast(msg, 'bad'); };
  if (u.def.mounted && !u.dismounted) { say(`${u.name}: cavalry cannot man walls. Dismount first.`); return false; }
  if (u.def.artillery) { say(`${u.name}: guns cannot go on the wall walk.`); return false; }
  const occ = wallOccupant(seg.id, u);
  if (occ && occ.side === u.side) { say(`Wall segment full: ${occ.name} holds it (capacity ~${seg.capacityMen} men).`); return false; }
  if (occ && occ.side !== u.side) { orderAttack(u, occ, true, quiet); return true; }
  const segById = new Map(G.wallSegments.map(s2 => [s2.id, s2]));
  const path: {x:number;z:number;onWall:boolean}[] = [];
  if (u.onWall && u.wallSeg) {
    const route = wallRoute(G.wallSegments, u.wallSeg, seg.id);
    if (!route.length) { say('No wall-walk route to that segment.'); return false; }
    for (const id of route.slice(1)) { const s2 = segById.get(id)!; path.push({ x: s2.cx, z: s2.cz, onWall: true }); }
  } else {
    const insideZ = G.scenario.objective.z ?? -100;
    const inside = Math.sign(u.z - seg.cz) === Math.sign(insideZ - seg.cz) || u.z === seg.cz;
    if (!inside) {
      // outside: ladders (existing climb triggers when ordered beyond wall)
      u.wallSeg = seg.id;
      orderMove(u, seg.cx, seg.cz - Math.sign(seg.cz - insideZ) * 14, seg.outwardFacing, 0, quiet);
      if (!quiet && isPlayer(u)) emitToast(`${u.name}: ladders against the ${seg.kind === 'gatehouse' ? 'gatehouse' : 'wall'} - climbers are defenseless.`);
      return true;
    }
    const stair = G.wallStairs.filter(st => st.segmentId === seg.id)[0] ?? bestStairFor(u, seg);
    if (!stair) { say('No stairs reachable.'); return false; }
    path.push({ x: stair.groundX, z: stair.groundZ, onWall: false });
    path.push({ x: stair.topX, z: stair.topZ, onWall: true });
    const route = wallRoute(G.wallSegments, stair.segmentId, seg.id);
    for (const id of route) { const s2 = segById.get(id)!; path.push({ x: s2.cx, z: s2.cz, onWall: true }); }
  }
  u.wallPath = path; u.wallSeg = seg.id;
  u.hasDest = false; u.order = 'move'; u.target = null;
  u.destFacing = seg.outwardFacing;
  if (!quiet && isPlayer(u)) {
    emit({ type: 'marker', x: seg.cx, z: seg.cz, color: 0xffd98a });
    emitToast(`${u.name} to the ${seg.kind === 'gatehouse' ? 'gatehouse top' : 'wall walk'} (capacity ~${seg.capacityMen} men, parapet cover vs fire from outside).`, 'good');
  }
  return true;
}

export function leaveWallTo(u: Unit, x: number, z: number) {
  const stair = nearestStair(u.x, u.z);
  if (!stair) { orderMove(u, x, z, null, 0, true); return; }
  u.wallPath = [
    { x: stair.topX, z: stair.topZ, onWall: true },
    { x: stair.groundX, z: stair.groundZ, onWall: false },
    { x, z, onWall: false },
  ];
  u.wallSeg = null; u.hasDest = false; u.order = 'move'; u.target = null;
}
