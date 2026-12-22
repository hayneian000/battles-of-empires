// siege.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { aiControlled } from './ai';
import { applyCasualties, spawnParticles } from './combat';
import { G, type Unit } from './core';
import { addMarker, toast } from './hud';
import { orderAttack, orderMove } from './orders';
import { MAT } from './scene';
import { WALL_H } from './sim';
import { groundH } from './terrain';
import { aliveMen, isPlayer } from './units';
import { type StairNode, type WallSegment, wallRoute } from './walls';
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
      toast('Boiling oil is being readied above the gate - move or take it!', attackersAtGate.some(u=>isPlayer(u)) ? 'bad' : ''); }
    if (G.oilCd <= 0) {
      G.oilCd = 18; G.oilWarned = false;
      for (const u of attackersAtGate) {
        const cas = Math.max(2, Math.round(aliveMen(u) * .09));
        applyCasualties(u, cas, null); u.morale -= 7;
        spawnParticles(u.x, groundH(u.x,u.z)+3.4, u.z, 22, 2, 4, .6, 1.2);
      }
      toast('Boiling oil pours from the gatehouse!', attackersAtGate.some(u=>isPlayer(u)) ? 'bad' : 'good');
      G.audio.thud(.7);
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
        toast('Gatehouse captured! Oil and tower fire stop, the gate stands open.', G.playerSide==='a' ? 'good' : 'bad');
        G.audio.bugle(G.playerSide==='a');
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
      toast(`Ladder pushed off the wall! ${u.name} loses ${cas} climbers.`, isPlayer(u) ? 'bad' : 'good');
    }
  }
  // defender sally: reserve cavalry sorties vs exposed artillery once gate is open
  // or attackers are shaken; handled via plan flip once
  if (gate.destroyed || G.gatehouseCaptured) {
    for (const u of G.units) {
      if (u.side === 'b' && u.def.mounted && u.plan === 'reserve' && !u.committed && aiControlled(u)) {
        const guns = G.units.find(e => e.side === 'a' && e.def.artillery && e.state !== 'destroyed');
        if (guns) { u.committed = true; u.plan = 'flank';
          toast('The garrison sallies against the guns!', G.playerSide==='b' ? 'good' : 'bad'); }
      }
    }
  }
}

export function buildStairGeometry(group: THREE.Group) {
  // visible stone stairs on the inside face: access points you can see
  for (const st of G.wallStairs) {
    const steps = 7;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const x = st.groundX + (st.topX - st.groundX) * t;
      const z = st.groundZ + (st.topZ - st.groundZ) * t;
      const step = new THREE.Mesh(new THREE.BoxGeometry(4.6, .8, 1.7), MAT.stone);
      step.position.set(x, groundH(x, z) + WALL_H * t - .4, z);
      step.castShadow = true; step.receiveShadow = true;
      group.add(step);
    }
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

/** Order a unit onto a wall segment: stairs from inside, walk along the
 *  top, or ladders from outside. Returns false with a reason toast. */
export function orderToWall(u: Unit, seg: WallSegment, quiet = false): boolean {
  const say = (msg: string) => { if (!quiet && isPlayer(u)) toast(msg, 'bad'); };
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
      if (!quiet && isPlayer(u)) toast(`${u.name}: ladders against the ${seg.kind === 'gatehouse' ? 'gatehouse' : 'wall'} - climbers are defenseless.`);
      return true;
    }
    const stair = G.wallStairs.filter(st => st.segmentId === seg.id)[0] ?? nearestStair(u.x, u.z);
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
    addMarker(seg.cx, seg.cz, 0xffd98a);
    toast(`${u.name} to the ${seg.kind === 'gatehouse' ? 'gatehouse top' : 'wall walk'} (capacity ~${seg.capacityMen} men, parapet cover vs fire from outside).`, 'good');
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
