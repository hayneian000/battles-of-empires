// orders.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { G, clamp, type Unit } from './core';
import { WEAPONS } from './data';
import { toast } from './hud';
import { isPlayer } from './units';

export function orderMove(u: Unit, x: number, z: number, facing: number | null = null, width = 0, quiet = false): boolean {
  if (u.state === 'routing') { if (!quiet && isPlayer(u)) toast(`${u.name} is routing and will not obey orders.`, 'bad'); return false; }
  if (u.state === 'destroyed' || u.state === 'escaped') return false;
  if (!u.awake) { if (!quiet && isPlayer(u)) toast(`${u.name} is asleep. The alarm must rise before they can act.`, 'bad'); return false; }
  u.destX = clamp(x, -225, 225); u.destZ = clamp(z, -165, 165);
  u.hasDest = true; u.order = 'move'; u.target = null; // meleeMode stance persists
  u.destFacing = facing; if (width > 0) u.width = width;
  u.revealed = true;
  return true;
}

export function orderAttack(u: Unit, target: Unit, melee = false, quiet = false): boolean {
  if (u.state === 'routing') { if (!quiet && isPlayer(u)) toast(`${u.name} is routing and will not obey orders.`, 'bad'); return false; }
  if (!u.awake) { if (!quiet && isPlayer(u)) toast(`${u.name} is asleep and cannot attack yet.`, 'bad'); return false; }
  u.target = target; u.order = melee ? 'melee' : 'attack'; u.hasDest = false;
  u.revealed = true;
  if (!quiet && isPlayer(u)) {
    const friendNear = G.units.find(f => f.side === u.side && f !== u && f.state !== 'destroyed' &&
      Math.hypot(f.x-target.x, f.z-target.z) < 14);
    if (friendNear && u.def.missile && !melee)
      toast(`Warning: ${friendNear.name} is in the beaten zone - friendly fire risk!`, 'bad');
    const d = Math.hypot(u.x-target.x, u.z-target.z);
    if (u.def.missile && !melee && d > WEAPONS[u.def.missile].range)
      toast(`${u.name} advancing into range (${Math.round(d)}m, weapon range ${WEAPONS[u.def.missile].range}m).`);
  }
  return true;
}

export function haltUnit(u: Unit) { u.hasDest = false; u.order = 'idle'; u.target = null; }
