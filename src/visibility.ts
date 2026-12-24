// visibility.ts - pure spotting state machine (visibility-hysteresis
// lane). Import-free for node --test, like woods.ts/ballistics.ts.
//
// Why: unitVisible used to be a binary function of the current tick -
// eye-level LOS over a redoubt crest, a concealment range, a 6s firing
// reveal. At Plevna the garrisons sit exactly on those thresholds:
// rifle reload is 7.5s, so a firing garrison popped out for ~1.5s
// between volleys whenever LOS was blocked, and LOS itself flips as
// the nearest four attackers move (cache recomputes at 4Hz). Ian's
// Dec 23 video shows whole redoubt units toggling at sub-second scale.
//
// Fix shape: evidence (strong/weak/none) feeds a per-unit tracker with
// separate enter/exit thresholds (units.ts picks the threshold by
// current phase), a confirm dwell before weak evidence spots a unit,
// a minimum visible dwell + exit-confirm before it is lost, then a
// last-known ghost marker that fades at the FROZEN last-seen position
// (no x-ray tracking through woods/dead ground), then a minimum
// hidden dwell before weak evidence can re-spot it. Strong evidence
// (melee/close range, firing inside its reveal window, engaged,
// routing) always spots immediately, from any phase.

export type VisPhase = 'hidden' | 'visible' | 'ghost';
export type VisEvidence = 'strong' | 'weak' | 'none';

export const VIS = {
  /** Weak evidence must hold this long to spot a hidden/ghost unit. */
  confirmS: 0.6,
  /** A spotted unit stays spotted at least this long. */
  minVisibleS: 3.0,
  /** No evidence must hold this long before visible -> ghost. */
  exitConfirmS: 1.4,
  /** Last-known ghost marker lifetime (fades over this span). */
  ghostS: 9.0,
  /** After the ghost fades, weak evidence cannot re-spot for this long. */
  minHiddenS: 1.6,
  /** Enter threshold multiplier on a spotting/visibility range. */
  enterMult: 0.88,
  /** Exit threshold multiplier (wider: once seen, harder to lose). */
  exitMult: 1.15,
  /** Close range (m) that always spots, enter / exit (hysteresis). */
  closeEnterM: 30,
  closeExitM: 40,
} as const;

/** Range threshold for the unit's current phase: a hidden unit must
 *  come well inside the nominal range to be spotted; a visible one
 *  must go well outside it to be lost. The band between is the
 *  no-oscillation zone. */
export function rangeThreshold(range: number, currentlyVisible: boolean): number {
  return range * (currentlyVisible ? VIS.exitMult : VIS.enterMult);
}

/** How long firing (muzzle flash + smoke) reveals a unit, from its
 *  weapon reload. Must exceed the reload or a unit in continuous fire
 *  flickers between volleys (rifle1877: reload 7.5s vs the old flat
 *  6s reveal - the Plevna bug). Bounded: capped at 30s so a silent
 *  gun goes back to last-known, then hidden. */
export function firingRevealS(reloadS: number | undefined): number {
  if (!reloadS || !isFinite(reloadS)) return 6;
  return Math.min(30, Math.max(9, reloadS * 1.3 + 2));
}

export interface VisState {
  phase: VisPhase;
  /** When the current phase began. */
  since: number;
  /** When the unit last became visible. */
  enteredAt: number;
  /** Last time evidence (weak or strong) actually saw the unit. */
  lastSeenAt: number;
  /** Frozen last-known position (ghost marker; never tracks unseen). */
  lastX: number;
  lastZ: number;
  /** Weak evidence has held since (confirm dwell), or null. */
  evidenceSince: number | null;
  /** No evidence has held since (exit confirm), or null. */
  noEvidenceSince: number | null;
  /** When the ghost faded to hidden (min-hidden dwell anchor). */
  hiddenSince: number;
  /** Phase changes so far (QA transition counting). */
  transitions: number;
}

export function newVisState(): VisState {
  return {
    phase: 'hidden', since: -Infinity, enteredAt: -Infinity,
    lastSeenAt: -Infinity, lastX: 0, lastZ: 0,
    evidenceSince: null, noEvidenceSince: null,
    hiddenSince: -Infinity, transitions: 0,
  };
}

function setPhase(st: VisState, phase: VisPhase, now: number): void {
  if (st.phase === phase) return;
  st.phase = phase;
  st.since = now;
  st.transitions++;
  if (phase === 'visible') st.enteredAt = now;
  if (phase === 'hidden') st.hiddenSince = now;
}

/** Feed one spotting evaluation. x/z is the unit's true position; it
 *  is only recorded while evidence actually sees the unit, so the
 *  ghost marker stays at the last-known spot. Returns the phase. */
export function updateVisibility(
  st: VisState, now: number, evidence: VisEvidence, x: number, z: number,
): VisPhase {
  if (evidence === 'strong') {
    st.lastSeenAt = now; st.lastX = x; st.lastZ = z;
    st.evidenceSince = null; st.noEvidenceSince = null;
    setPhase(st, 'visible', now);
    return st.phase;
  }
  if (evidence === 'weak') {
    st.noEvidenceSince = null;
    if (st.phase === 'visible') {
      st.lastSeenAt = now; st.lastX = x; st.lastZ = z;
      st.evidenceSince = null;
      return st.phase;
    }
    // Hidden/ghost: confirm dwell, plus min-hidden dwell after a fade.
    if (st.phase === 'hidden' && now - st.hiddenSince < VIS.minHiddenS) {
      st.evidenceSince = null;
      expireGhost(st, now);
      return st.phase;
    }
    if (st.evidenceSince === null) st.evidenceSince = now;
    if (now - st.evidenceSince >= VIS.confirmS) {
      st.lastSeenAt = now; st.lastX = x; st.lastZ = z;
      st.evidenceSince = null;
      setPhase(st, 'visible', now);
    } else {
      expireGhost(st, now);
    }
    return st.phase;
  }
  // No evidence.
  st.evidenceSince = null;
  if (st.phase === 'visible') {
    if (st.noEvidenceSince === null) st.noEvidenceSince = now;
    if (now - st.enteredAt >= VIS.minVisibleS
        && now - st.noEvidenceSince >= VIS.exitConfirmS) {
      st.noEvidenceSince = null;
      setPhase(st, 'ghost', now);
    }
  } else {
    expireGhost(st, now);
  }
  return st.phase;
}

/** Ghost -> hidden once the marker has faded. Idempotent; safe to
 *  call from render/minimap peeks between evaluations. */
export function expireGhost(st: VisState, now: number): void {
  if (st.phase === 'ghost' && now - st.since >= VIS.ghostS) {
    setPhase(st, 'hidden', now);
  }
}

/** Ghost marker opacity 0..0.8, or null when not a ghost. */
export function ghostAlpha(st: VisState, now: number): number | null {
  expireGhost(st, now);
  if (st.phase !== 'ghost') return null;
  const left = 1 - (now - st.since) / VIS.ghostS;
  return Math.max(0, Math.min(0.8, left * 0.8));
}

// ---------------------------------------------------------- parapet
// Fort parapet LOS vs shooting (Ian, Dec 23): redoubt/trench cover
// height (3m/1.8m bake stamp over the whole work) blocked eye-level
// LOS into the work, yet exposure partial credit (~0.21) still let
// flat fire shoot in AND out - defenders fired through a parapet the
// player could not see them behind, and attackers shot invisible men.
// Coordinated rule: missile foot in a work are either ON the firing
// step (stepped up to aim/fire: raised sight height both ways, so if
// they can shoot over the crest they can be seen over it) or ducked
// behind the parapet reloading (lowered sight height, no flat fire
// in or out, ghost/hidden to the enemy). Step-up lead exceeds the
// visibility confirm dwell, so a defender is spotted BEFORE the
// volley, never shoot-through-invisible.
export const PARAPET = {
  /** Step up this long before the weapon is ready (s). */
  stepUpLeadS: 1.6,
  /** Stay on the step this long after firing before ducking (s).
   *  With stepUpLeadS this covers a breech-loader cycle (7.5s), so a
   *  garrison in continuous fire stays up and visible - some files
   *  always man the parapet - while slow weapons (musket 26s) duck
   *  behind it for most of the reload. */
  duckAfterS: 6.0,
  /** Sight-height bonus on the firing step (m over base eye height). */
  stepHeightM: 1.6,
  /** Sight height while ducked behind the parapet (m). */
  duckedHeightM: 0.9,
} as const;

export interface FiringStepInput {
  inWorks: boolean;
  missile: boolean;
  mounted: boolean;
  artillery: boolean;
  speed: number;
  reload: number;
  sinceFired: number;
  engaged: boolean;
  fireAtWill: boolean;
  ammo: number;
}

/** Is this unit up on the firing step, exposed over the parapet?
 *  Only stationary missile foot in a trench/redoubt with a loaded or
 *  nearly-loaded weapon (or just fired, or in melee at the parapet).
 *  Reloading, moving, hold-fire or out-of-ammo troops stay ducked. */
export function firingStepUp(i: FiringStepInput): boolean {
  return i.inWorks && i.missile && !i.mounted && !i.artillery
    && i.speed < 0.8 && i.fireAtWill && i.ammo > 0
    && (i.engaged || i.reload <= PARAPET.stepUpLeadS
      || i.sinceFired <= PARAPET.duckAfterS);
}
