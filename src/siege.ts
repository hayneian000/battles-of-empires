// siege.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { aiControlled } from './ai';
import { applyCasualties, spawnParticles } from './combat';
import { G, type Unit } from './core';
import { emit, emitSound, emitToast } from './contracts/events';
import { countNoun } from './grammar';
import { meleeRejectText, orderAttack, orderMove } from './orders';
import { MAT } from './scene';
import { WALL_H } from './sim';
import { groundH } from './terrain';
import { aliveMen, formationSlots, isPlayer, slotWorld } from './units';
import { segmentAt, STAIR_WIDTH, type StairNode, type WallSegment, wallRoute } from './walls';
import { earthRoute, earthworkRuns, localToWorld, type EWSegment } from './earthworks';
import * as THREE from 'three';

export function updateSiegeSystems(dt: number) {
  for (const u of G.units) {
    if (!u.onWall || !u.wallPath.length) continue;
    const cur = G.wallSegments.find(s2 => s2.id === u.wallSeg);
    if (!cur?.fort) continue;
    const near = segmentAt(G.wallSegments, u.x, u.z, 14);
    if (near?.fort && near.id !== u.wallSeg && !wallOccupant(near.id, u))
      u.wallSeg = near.id;
  }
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
      emitToast(`Ladder pushed off the wall! ${u.name} loses ${countNoun(cas, 'climber')}.`, isPlayer(u) ? 'bad' : 'good');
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
    stair.name = `wall-stair:${st.id}`; // collapse hides it with its section
    stair.position.set(st.groundX, 0, st.groundZ);
    stair.rotation.y = Math.atan2(dx, dz); // local +z = up the run
    const width = st.width ?? STAIR_WIDTH;
    const steps = st.ramp ? 7 : 9;
    const tread = run / steps;
    for (let i = 0; i < steps; i++) {
      const treadY = groundY + (topY - groundY) * ((i + 1) / steps);
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(width, treadY - baseY, tread + .06), MAT.stone);
      block.position.set(0, (treadY + baseY) / 2, tread * (i + .5));
      block.castShadow = true; block.receiveShadow = true;
      stair.add(block);
    }
    const slope = Math.atan2(topY - groundY, run);
    const stringerLen = Math.hypot(run, topY - groundY) + .4;
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(
        new THREE.BoxGeometry(.45, .95, stringerLen), MAT.stone);
      cheek.position.set(side * (width / 2 - .225),
        (groundY + topY) / 2 + .18, run / 2);
      cheek.rotation.x = -slope;
      cheek.castShadow = true; cheek.receiveShadow = true;
      stair.add(cheek);
    }
    group.add(stair);
  }
  // Fort square flagpole (Issue #30): visible from the walls, marks the
  // capture objective. Placeholder timber pole + defender-colour flag.
  if (G.scenario.id === 'fort') {
    const pole = new THREE.Group();
    const gy = groundH(0, 0);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(.18, .26, 13, 8), MAT.woodDark);
    mast.position.set(0, gy + 6.5, 0); mast.castShadow = true; pole.add(mast);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.2, .08),
      new THREE.MeshStandardMaterial({ color: G.scenario.colorB, roughness: .9 }));
    flag.position.set(1.9, gy + 11.6, 0); flag.castShadow = true; pole.add(flag);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.0, .8, 10), MAT.stone);
    base.position.set(0, gy + .4, 0); base.receiveShadow = true; pole.add(base);
    group.add(pole);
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
  if (!G.wallSegments.some(s2 => s2.id === seg.id)) {
    say('That section has fallen - the walkway is gone there.');
    return false;
  }
  const occ = wallOccupant(seg.id, u);
  if (u.def.mounted && !u.dismounted) {
    // Enemy-held segment: the order is a charge, name it as such (3k).
    say(occ && occ.side !== u.side
      ? meleeRejectText(u.name, seg.kind === 'gatehouse' ? 'the gatehouse top' : 'the wall walk')
      : `${u.name}: cavalry cannot man the wall. Dismount first.`);
    return false;
  }
  if (u.def.artillery) { say(`${u.name}: guns cannot go on the wall walk.`); return false; }
  if (occ && occ.side === u.side) { say(`Wall segment full: ${occ.name} holds it (capacity ~${seg.capacityMen} men).`); return false; }
  if (occ && occ.side !== u.side) { orderAttack(u, occ, true, quiet); return true; }
  const segById = new Map(G.wallSegments.map(s2 => [s2.id, s2]));
  const path: {x:number;z:number;onWall:boolean}[] = [];
  if (u.onWall && u.wallSeg) {
    const route = wallRoute(G.wallSegments, u.wallSeg, seg.id);
    if (!route.length) { say('No wall-walk route to that segment.'); return false; }
    for (const id of route.slice(1)) { const s2 = segById.get(id)!; path.push({ x: s2.cx, z: s2.cz, onWall: true }); }
  } else {
    const outX = Math.sin(seg.outwardFacing), outZ = -Math.cos(seg.outwardFacing);
    const inside = (u.x - seg.cx) * outX + (u.z - seg.cz) * outZ <= 0;
    if (!inside) {
      // outside: ladders (existing climb triggers when ordered beyond wall)
      u.wallSeg = seg.id;
      orderMove(u, seg.cx - outX * 14, seg.cz - outZ * 14, seg.outwardFacing, 0, quiet);
      if (!quiet && isPlayer(u)) emitToast(`${u.name}: ladders against the ${seg.kind === 'gatehouse' ? 'gatehouse' : seg.kind === 'bastion' ? 'bastion' : 'wall'} - climbers are defenseless.`);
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
    emitToast(`${u.name} to the ${seg.kind === 'gatehouse' ? 'gatehouse top' : seg.kind === 'bastion' ? 'bastion' : 'wall walk'} (capacity ~${seg.capacityMen} men, parapet cover vs fire from outside).`, 'good');
  }
  return true;
}

export function leaveWallTo(u: Unit, x: number, z: number) {
  let stair = nearestStair(u.x, u.z);
  const cur = G.wallSegments.find(s2 => s2.id === u.wallSeg);
  if (cur?.fort) {
    const segById = new Map(G.wallSegments.map(s2 => [s2.id, s2]));
    let bd = 1e9;
    for (const st of G.wallStairs) {
      const route = wallRoute(G.wallSegments, cur.id, st.segmentId);
      if (!route.length) continue;
      let walk = 0, px = u.x, pz = u.z;
      for (const id of route) {
        const s2 = segById.get(id)!;
        walk += Math.hypot(s2.cx - px, s2.cz - pz); px = s2.cx; pz = s2.cz;
      }
      const d = walk + Math.hypot(x - st.groundX, z - st.groundZ);
      if (d < bd) { bd = d; stair = st; }
    }
    // walk the graph to the ramp top, not a straight line across corners
    if (stair) {
      const route = wallRoute(G.wallSegments, cur.id, stair.segmentId);
      const segById2 = new Map(G.wallSegments.map(s2 => [s2.id, s2]));
      u.wallPath = [
        ...route.slice(1).map(id => {
          const s2 = segById2.get(id)!;
          return { x: s2.cx, z: s2.cz, onWall: true };
        }),
        { x: stair.topX, z: stair.topZ, onWall: true },
        { x: stair.groundX, z: stair.groundZ, onWall: false },
        { x, z, onWall: false },
      ];
      u.wallSeg = null; u.hasDest = false; u.order = 'move'; u.target = null;
      return;
    }
  }
  if (!stair) { orderMove(u, x, z, null, 0, true); return; }
  u.wallPath = [
    { x: stair.topX, z: stair.topZ, onWall: true },
    { x: stair.groundX, z: stair.groundZ, onWall: false },
    { x, z, onWall: false },
  ];
  u.wallSeg = null; u.hasDest = false; u.order = 'move'; u.target = null;
}

// ---------------------------------------------------------- earthworks
// Mannable parapet segments (earthworks.ts): infantry order to a
// segment, path in from the rear slope (access foot -> firing step),
// fire over the crest with parapet cover, leave/redeploy along the
// step or down the rear slope. Same wallPath/onWall machinery as the
// wall walk; worksH carries the step height instead of WALL_H.

export function earthOccupant(segId: string, except?: Unit): Unit | null {
  return G.units.find(u => u !== except && u.wallSeg === segId && u.onWall &&
    u.state !== 'destroyed' && u.state !== 'escaped' && aliveMen(u) > 0) ?? null;
}
export function earthSegmentOf(u: Unit): EWSegment | null {
  return G.earthSegments.find(s => s.id === u.wallSeg) ?? null;
}

export function orderToEarthwork(u: Unit, seg: EWSegment, quiet = false): boolean {
  const say = (msg: string) => { if (!quiet && isPlayer(u)) emitToast(msg, 'bad'); };
  const occ = earthOccupant(seg.id, u);
  if (u.def.mounted && !u.dismounted) {
    say(occ && occ.side !== u.side
      ? meleeRejectText(u.name, `the ${seg.label} parapet`)
      : `${u.name}: cavalry cannot man the parapet. Dismount first.`);
    return false;
  }
  if (u.def.artillery) { say(`${u.name}: guns fight from the embrasure platforms, not the firing step.`); return false; }
  const feat = G.features[seg.featureIdx];
  if (feat?.destroyed) { say(`${seg.label} is breached - the parapet will not hold a firing line.`); return false; }
  if (occ && occ.side === u.side) {
    say(`Parapet segment full: ${occ.name} holds it (capacity ~${seg.capacityMen} men).`); return false;
  }
  if (occ && occ.side !== u.side) { orderAttack(u, occ, true, quiet); return true; }
  if (aliveMen(u) > seg.capacityMen * 1.7) {
    say(`${u.name} is too large for one parapet segment (capacity ~${seg.capacityMen} men).`); return false;
  }
  const segById = new Map(G.earthSegments.map(s2 => [s2.id, s2]));
  const path: { x: number; z: number; onWall: boolean; h?: number }[] = [];
  const cur = earthSegmentOf(u);
  if (u.onWall && cur && cur.featureIdx === seg.featureIdx) {
    // redeploy along the firing step
    const route = earthRoute(G.earthSegments, cur.id, seg.id);
    if (!route.length) { say('No firing-step route to that segment.'); return false; }
    for (const id of route.slice(1)) {
      const s2 = segById.get(id)!;
      path.push({ x: s2.cx, z: s2.cz, onWall: true, h: s2.stepH });
    }
  } else {
    // approach from the rear slope: access foot, climb to the step.
    // Attackers coming from the front are routed to the rear access
    // by the ground pather first leg (waypoint movement is straight,
    // so give the entrance-side access of the same work when the
    // unit is on the enemy side of the crest).
    const dot = (u.x - seg.crestX) * seg.outwardX + (u.z - seg.crestZ) * seg.outwardZ;
    if (dot > 6) {
      const rear = G.earthSegments
        .filter(s2 => s2.featureIdx === seg.featureIdx && s2.side === 'rear')
        .sort((a, b) => Math.hypot(a.accessX - u.x, a.accessZ - u.z)
                      - Math.hypot(b.accessX - u.x, b.accessZ - u.z))[0];
      if (rear) path.push({ x: rear.accessX, z: rear.accessZ, onWall: false, h: 0 });
    }
    path.push({ x: seg.accessX, z: seg.accessZ, onWall: false, h: 0 });
    path.push({ x: seg.cx, z: seg.cz, onWall: true, h: seg.stepH });
  }
  u.wallPath = path; u.wallSeg = seg.id; u.worksH = seg.stepH;
  u.hasDest = false; u.order = 'move'; u.target = null;
  u.destFacing = seg.outwardFacing;
  if (!quiet && isPlayer(u)) {
    emit({ type: 'marker', x: seg.crestX, z: seg.crestZ, color: 0xffd98a });
    emitToast(`${u.name} to the ${seg.label} parapet (capacity ~${seg.capacityMen} men, firing step, parapet cover vs frontal fire).`, 'good');
  }
  return true;
}

/** Leave a manned work (wall or earthwork) for a ground destination:
 *  down the rear slope / stairs, then march. */
export function leaveWorksTo(u: Unit, x: number, z: number) {
  const seg = earthSegmentOf(u);
  if (seg) {
    u.wallPath = [
      { x: seg.accessX, z: seg.accessZ, onWall: false, h: 0 },
      { x, z, onWall: false, h: 0 },
    ];
    u.wallSeg = null; u.hasDest = false; u.order = 'move'; u.target = null;
    return;
  }
  leaveWallTo(u, x, z);
}

/** Spawn garrison: defend/hold infantry authored inside a work start
 *  on its firing step (defenders at the parapet, not standing away
 *  from it in the interior). Called once from battle setup. */
export function assignEarthworkGarrison() {
  // Guns authored inside a work sit on its embrasure platform (crew at
  // the gun, lane through the parapet), not deep in the interior.
  for (const u of G.units) {
    if (!u.def.artillery) continue;
    if (u.plan !== 'defend' && u.plan !== 'hold' && u.plan !== 'wall') continue;
    for (const [fi, f] of G.scenario.features.entries()) {
      if (f.kind !== 'redoubt' && f.kind !== 'trench') continue;
      if (Math.abs(u.x - f.x) > f.w / 2 + 5 || Math.abs(u.z - f.z) > f.d / 2 + 5) continue;
      const front = earthworkRuns(f, fi)[0];
      if (!front?.embrasures.length) continue;
      const emb = front.embrasures[0];
      const pc = localToWorld(f, front.cx + front.dx * emb - front.nx * 7.5,
                                 front.cz + front.dz * emb - front.nz * 7.5);
      u.x = pc.x; u.z = pc.z; u.destX = u.x; u.destZ = u.z;
      const wn = localToWorld(f, front.nx, front.nz), wo = localToWorld(f, 0, 0);
      u.facing = Math.atan2(wn.x - wo.x, -(wn.z - wo.z)); u.destFacing = u.facing;
      const slots = formationSlots(u);
      u.men.forEach((m, i) => {
        const s = slots[i] || { x: 0, z: 0 }; m.slotX = s.x; m.slotZ = s.z;
        const w = slotWorld(u, s); m.x = w.x; m.z = w.z;
        m.y = groundH(w.x, w.z) + u.worksH;
      });
      break;
    }
  }
  for (const u of G.units) {
    if (u.onWall || u.def.mounted || u.def.artillery || u.def.general) continue;
    if (u.plan !== 'defend' && u.plan !== 'hold' && u.plan !== 'wall') continue;
    // nearest segment whose work contains the spawn (expanded rect)
    let best: EWSegment | null = null, bd = 1e9;
    for (const seg of G.earthSegments) {
      const f = G.scenario.features[seg.featureIdx];
      if (Math.abs(u.x - f.x) > f.w / 2 + 5 || Math.abs(u.z - f.z) > f.d / 2 + 5) continue;
      if (earthOccupant(seg.id, u)) continue;
      // prefer front/trench segments, then flank, rear last (Grivita 1
      // garrison spawns tie front/flank distance and took the flanks,
      // leaving the assault face thin). Also prefer the redoubt's own
      // parapet over an overlapping gun-pit/trench segment, and a
      // segment facing the way the garrison spawns facing: overlapping
      // traverse/communication segments face sideways, and manning one
      // left the forward-trench garrison at 0.27 cover vs the assault
      // (Dec 24 2026 probe).
      const faceDot = seg.outwardX * Math.sin(u.facing)
        + seg.outwardZ * -Math.cos(u.facing);
      const d = Math.hypot(seg.cx - u.x, seg.cz - u.z)
        + (seg.side === 'rear' ? 60 : seg.side === 'flank' ? 18 : 0)
        + (seg.kind === 'redoubt' ? -15 : 0)
        + (1 - faceDot) * 30;
      if (d < bd) { bd = d; best = seg; }
    }
    if (!best) continue;
    u.x = best.cx; u.z = best.cz; u.destX = u.x; u.destZ = u.z;
    u.facing = best.outwardFacing; u.destFacing = best.outwardFacing;
    u.onWall = true; u.wallBlend = 1; u.wallSeg = best.id; u.worksH = best.stepH;
    // Dress the men along the firing step at once (paused t=0 shots
    // showed an empty parapet: all men stacked at the segment centre).
    const slots = formationSlots(u);
    u.men.forEach((m, i) => {
      const s = slots[i] || { x: 0, z: 0 }; m.slotX = s.x; m.slotZ = s.z;
      const w = slotWorld(u, s); m.x = w.x; m.z = w.z;
      m.y = groundH(w.x, w.z) + u.worksH;
    });
  }
}
