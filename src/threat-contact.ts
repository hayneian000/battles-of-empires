// threat-contact.ts - pure flank/rear threat tiers for morale
// (lane 2d). Imports nothing; morale.ts and hud.ts consume it.
//
// The old read was proximity-only: any enemy inside 62m off the
// front face cost the full flank/rear morale-target penalty
// (-14/-24) and routReasons called it 'flanked' / 'hit in the
// rear' even if that enemy was idle, unengaged, and had never
// touched the unit. Tiers now:
//   full   - actual melee contact on that face, or a charge
//            coming at that face (caller asserts both flags;
//            geometry here re-checks range so stale flags at
//            range cannot claim a hit)
//   small  - enemy close (< CLOSE_THREAT_RADIUS) on flank/rear
//            but not in contact: present and worrying, not a hit
//   none   - anything further off: an idle enemy 40m behind a
//            fresh unit costs it nothing
// Hit wording is gated on the contact flags, so 'hit in the rear'
// is only ever said about a unit actually being hit there.
//
// Coordination with the T2 morale lane (agent/t2-morale, threatRead
// in ballistics.ts): same exclusions (routing/destroyed/escaped/
// hidden-unrevealed threaten nobody), same 62m threat radius, same
// angle gates (flank > 1.25, rear > 2.35), same cavNear radius
// (72m mounted, wider than the threat radius so a square steadies
// before the charge arrives). This read supersets threatRead's
// flank/rear booleans with tiers; at merge, morale.ts keeps this
// call for flank/rear/cavNear and T2's winningMelee/recentKills.

/** Enemy inside this range off the front face can threaten it. */
export const THREAT_RADIUS = 62;
/** Mounted enemy inside this range counts as cavalry near. */
export const CAV_NEAR_RADIUS = 72;
/** Close-but-unengaged tier radius (matches the HUD's old
 *  unengaged 'Flanked' distance, so display and morale agree). */
export const CLOSE_THREAT_RADIUS = 34;
/** Centre distance beyond which a claimed contact is stale:
 *  combat's contact heuristic never engages centres past ~30m. */
export const CONTACT_MAX_RADIUS = 32;

export const FULL_FLANK_PENALTY = 14;
export const FULL_REAR_PENALTY = 24;
export const CLOSE_FLANK_PENALTY = 5;
export const CLOSE_REAR_PENALTY = 8;

export interface ThreatEnemy {
  x: number; z: number; state: string; mounted: boolean;
  hidden: boolean; revealed: boolean;
  /** Actually in melee contact with this unit (caller-computed:
   *  both engaged and linked, not merely both fighting someone). */
  contact: boolean;
  /** Charging/attacking this unit at charge speed right now. */
  chargingAtSelf: boolean;
}

export interface ThreatContactRead {
  flankPenalty: number; rearPenalty: number;
  /** Contact on that face: the only state 'hit'/'flanked'
   *  wording may describe. */
  flankHit: boolean; rearHit: boolean;
  /** Full penalty from an incoming charge, not yet a hit. */
  flankCharge: boolean; rearCharge: boolean;
  cavNear: boolean;
}

export function threatContactRead(
  self: { x: number; z: number; facing: number },
  enemies: ThreatEnemy[],
): ThreatContactRead {
  const read: ThreatContactRead = {
    flankPenalty: 0, rearPenalty: 0,
    flankHit: false, rearHit: false,
    flankCharge: false, rearCharge: false, cavNear: false,
  };
  for (const e of enemies) {
    if (e.state === 'routing' || e.state === 'destroyed'
        || e.state === 'escaped' || (e.hidden && !e.revealed)) continue;
    const d = Math.hypot(e.x - self.x, e.z - self.z);
    if (e.mounted && d < CAV_NEAR_RADIUS) read.cavNear = true;
    if (d >= THREAT_RADIUS) continue;
    let ang = Math.atan2(e.x - self.x, -(e.z - self.z)) - self.facing;
    while (ang > Math.PI) ang -= Math.PI * 2;
    while (ang < -Math.PI) ang += Math.PI * 2;
    ang = Math.abs(ang);
    const rear = ang > 2.35;
    if (!rear && ang <= 1.25) continue; // frontal: normal grind
    const hit = e.contact && d <= CONTACT_MAX_RADIUS;
    const charge = !hit && e.chargingAtSelf;
    const penalty = hit || charge
      ? (rear ? FULL_REAR_PENALTY : FULL_FLANK_PENALTY)
      : d < CLOSE_THREAT_RADIUS
        ? (rear ? CLOSE_REAR_PENALTY : CLOSE_FLANK_PENALTY)
        : 0;
    if (rear) {
      read.rearPenalty = Math.max(read.rearPenalty, penalty);
      read.rearHit ||= hit;
      read.rearCharge ||= charge;
    } else {
      read.flankPenalty = Math.max(read.flankPenalty, penalty);
      read.flankHit ||= hit;
      read.flankCharge ||= charge;
    }
  }
  return read;
}
