// behavior.ts - default (no-babysitting) behavior for PLAYER units:
// what a unit does when the player has given it no order, and the
// visible state word/icon that says so. Matrix + rationale:
// docs/DEFAULT_BEHAVIOR.md.
//
// Ownership: sim. This file is the PURE decision core (imports
// nothing, node-testable like ballistics.ts): given a plain snapshot
// of a unit and its nearest threat it returns one action. The glue
// that reads G / issues orders lives in ai.ts
// (updatePlayerDefaultBehavior, run in the AI phase so tick order in
// sim.ts is unchanged); hud.ts reads stance + state words from here.
// AI-controlled units never pass through this: their plans in ai.ts
// own their behavior, so observer/AI-vs-AI balance is untouched.
//
// Manual boundary (Ian): formation and artillery ammunition are
// NEVER changed by default behavior - the advisor may suggest, the
// player decides. Every action below is movement/facing/fire
// discipline only, and an explicit player order (move/attack/melee)
// always wins over a default.

export type Stance = 'guard' | 'chase';

export type BehaviorAction =
  | 'none'              // explicit order / routing / asleep: hands off
  | 'return-fire'       // ranged, enemy in arc+range: shoot (updateFire)
  | 'face-threat'       // MELEE guard only: turn to meet a closing threat
  | 'hold-arc'          // FAW target outside the firing arc: hold, no fire,
                        // anchor/facing/slots untouched (Ian: FAW never
                        // twists the whole formation to face its target)
  | 'hold-fire'         // fireAtWill off: stand, do not shoot
  | 'guard-hold'        // melee guard: hold anchor, fight contact only
  | 'chase'             // chase stance: auto-attack nearest in leash
  | 'skirmish-retreat'  // loose missile troops fall back from melee
  | 'artillery-engage'  // guns fire on auto target inside traverse arc
  | 'artillery-idle';   // guns: no target in range / holding / dry

export interface ThreatSnap {
  dist: number;          // metres centre-to-centre
  /** |bearing to threat - unit facing|, radians 0..PI. */
  angleAbs: number;
  mounted: boolean;
  routing: boolean;
  /** Threat has a missile weapon (can hurt us at range). */
  missile: boolean;
  artillery: boolean;
  /** Threat is closing on us (heading toward us and moving). */
  closing: boolean;
  name: string;
}

export interface BehaviorSnap {
  order: 'idle' | 'move' | 'attack' | 'melee';
  hasDest: boolean;
  engaged: boolean;
  routing: boolean;
  destroyed: boolean;
  awake: boolean;
  onWall: boolean;
  formation: string;
  /** square/schiltron/shieldwall/testudo: facing locked. */
  braced: boolean;
  mounted: boolean;
  general: boolean;
  hasMissile: boolean;
  /** Missile range metres, 0 when no missile weapon. */
  missileRange: number;
  hasArtillery: boolean;
  artilleryRange: number;
  meleeMode: boolean;
  fireAtWill: boolean;
  autoRetreat: boolean;
  ammo: number;
  stance: Stance;
  /** Seconds since this unit last auto-retreated (Infinity = never). */
  sinceRetreat: number;
  threat: ThreatSnap | null;
}

export interface BehaviorDecision {
  action: BehaviorAction;
  /** Short visible state word for panel/card (hud may layer morale
   *  words above this; see unitStateWord precedence). */
  word: string;
  /** One-glyph icon prefix for the state word. */
  icon: string;
  reason: string;
}

// Tunables (metres/seconds). Named so tests and docs cite the same
// numbers the sim runs.
export const BEHAVIOR = {
  /** Fire arc half-angle updateFire allows (combat.ts ang > 1.15).
   *  Inside it individual men aim (render bend / gun traverse);
   *  outside it FAW holds fire and the formation does not turn.
   *  Only an explicit attack/move order may turn/move/face. */
  fireArc: 1.15,
  /** Artillery traverse half-angle: guns slew on their trails only
   *  this far off the battery facing under FAW; beyond it they hold
   *  (state word) until an explicit attack order re-lays the battery. */
  artilleryArc: 0.65,
  /** Melee guard faces a closing threat inside this radius. */
  guardFaceDist: 46,
  /** ...or any threat this close, closing or not. */
  guardFaceCloseDist: 26,
  /** Chase stance leash: auto-attack nearest enemy inside this. */
  chaseLeash: 72,
  /** Skirmish retreat trigger vs mounted / foot melee threat. */
  skirmishTriggerMounted: 48,
  skirmishTriggerFoot: 30,
  /** Fallback distance per retreat order. */
  skirmishRetreatDist: 34,
  /** Minimum seconds between auto-retreat orders (kite, not jitter). */
  skirmishCooldown: 6,
  /** Facing turn rates, rad/s (foot line / artillery traverse).
   *  Battery traverse is manhandling trails and re-laying every
   *  piece: ~8 deg/s, so a flank charge gets seconds of grace and
   *  a rear charge none of the canister answer (cav-arty lane). */
  faceTurnRate: 1.05,
  artilleryTurnRate: 0.14,
} as const;

/** Signed smallest angle a-b in (-PI, PI]. Local: behavior.ts is the
 *  pure core and imports nothing (core.angDiff is the same math). */
export function angDelta(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/** FAW arc gate, shared by combat (fire/hold), ai (no facing writes),
 *  movement (bounded gun traverse) and render (individual aim bend):
 *  the signed offset of `bearing` from the unit's OWN facing when it
 *  lies inside `arc`, else null = hold fire, formation untouched.
 *  Perimeter formations pass arc=PI (every face bears). */
export function fawAimOffset(facing: number, bearing: number,
                             arc: number): number | null {
  const off = angDelta(bearing, facing);
  return Math.abs(off) <= arc ? off : null;
}

/** State word for an out-of-arc FAW hold (hud shows the same words
 *  via combat's holdReason: 'Holding fire - target out of arc'). */
export const OUT_OF_ARC_WORD = 'Holding fire - out of arc';

const ICONS: Record<BehaviorAction, string> = {
  'none': '',
  'return-fire': '◎',
  'face-threat': '⟳',
  'hold-arc': '✋',
  'hold-fire': '✋',
  'guard-hold': '◆',
  'chase': '➤',
  'skirmish-retreat': '↩',
  'artillery-engage': '◎',
  'artillery-idle': '◆',
};

function decide(action: BehaviorAction, word: string,
                reason: string): BehaviorDecision {
  return { action, word, icon: ICONS[action], reason };
}

/** The default-behavior matrix as one pure function. Order of checks
 *  is the precedence: explicit orders and incapacitated states first,
 *  then survival (skirmish), then fire, then guard/chase. */
export function defaultBehavior(s: BehaviorSnap): BehaviorDecision {
  if (s.destroyed || s.routing || !s.awake)
    return decide('none', '', 'routing/destroyed/asleep: no default');
  if (s.order === 'move' || s.hasDest)
    return decide('none', '', 'explicit move order wins');
  if (s.order === 'attack' || s.order === 'melee')
    return decide('none', '', 'explicit attack order wins');
  // From here: order idle, no destination - the unit is on its own.
  const t = s.threat;

  // --- artillery: auto-target (combat.pickArtilleryTarget) + traverse.
  // Ammunition type is manual and never touched here.
  if (s.hasArtillery) {
    if (!s.fireAtWill)
      return decide('artillery-idle', 'Holding fire',
        'hold-fire toggle off: guns silent, ammo choice stays manual');
    if (s.ammo <= 0)
      return decide('artillery-idle', 'Out of ammo', 'limbers empty');
    if (t && !t.routing && t.dist < s.artilleryRange && t.dist >= 26) {
      // Traverse is bounded: FAW slews the guns only inside
      // artilleryArc of the battery facing. Outside it the battery
      // holds (no whole-formation twist); an explicit attack order
      // is what re-lays the guns onto a flank target.
      if (t.angleAbs > BEHAVIOR.artilleryArc)
        return decide('hold-arc', OUT_OF_ARC_WORD,
          `${t.name} outside traverse arc: guns hold, battery facing kept`);
      return decide('artillery-engage', `Engaging ${t.name}`,
        'auto target in range and traverse arc; fire, ammo manual');
    }
    return decide('artillery-idle', 'No target in range',
      'guns wait loaded; player picks ammo and ground');
  }

  const ranged = s.hasMissile && !s.meleeMode;

  // --- skirmish retreat: loose-order missile foot only. Formation is
  // manual, so a line of muskets never breaks itself to fall back;
  // the player forms loose (or toggles auto-retreat off) to opt in/out.
  if (ranged && !s.mounted && !s.engaged && !s.onWall
      && s.formation === 'loose' && s.autoRetreat && t && !t.routing
      && !t.artillery && s.sinceRetreat >= BEHAVIOR.skirmishCooldown) {
    const trigger = t.mounted
      ? BEHAVIOR.skirmishTriggerMounted : BEHAVIOR.skirmishTriggerFoot;
    // A missile unit standing off to shoot is not a melee threat;
    // mounted troops and anything closing inside the trigger are.
    const meleeThreat = t.mounted || t.closing || t.dist < 18
      || (!t.missile && t.dist < trigger);
    if (t.dist < trigger && meleeThreat)
      return decide('skirmish-retreat', 'Falling back',
        `${t.name} closing inside ${trigger}m: loose skirmishers retire and keep firing`);
  }

  // --- ranged return fire / face the flank we cannot answer.
  if (ranged) {
    if (!s.fireAtWill)
      return decide('hold-fire', 'Holding fire',
        'hold-fire toggle: no return fire until released');
    if (s.ammo <= 0)
      return decide('guard-hold', 'Out of ammo',
        'dry: hold ground as melee troops until ordered');
    if (t && !t.routing && t.dist <= s.missileRange) {
      if (t.angleAbs <= BEHAVIOR.fireArc)
        return decide('return-fire', 'Return fire',
          `${t.name} in range and arc: fire at will, men aim individually`);
      if (s.braced || s.onWall)
        return decide('return-fire', 'Braced',
          'braced formation holds facing; faces fire independently');
      // FAW never twists the formation (Ian): a flank/rear target
      // outside the firing arc is NOT answered by turning the whole
      // unit - anchor, facing and slots stay exactly as ordered,
      // fire holds, and the state word says why. Turning to face it
      // is an explicit attack/move order.
      return decide('hold-arc', OUT_OF_ARC_WORD,
        `${t.name} on flank/rear outside firing arc: hold position and facing, no fire`);
    }
    return decide('guard-hold',
      s.formation === 'loose' && s.autoRetreat ? 'Skirmishing' : 'Guarding',
      'no enemy in range: hold ground, weapons ready');
  }

  // --- melee (incl. missile troops in melee mode, mounted, generals).
  if (s.engaged)
    return decide('guard-hold', 'In melee',
      'contact: fight where we stand, face the contact');
  if (s.stance === 'chase' && !s.general && t && !t.routing
      && t.dist <= BEHAVIOR.chaseLeash)
    return decide('chase', `Chasing ${t.name}`,
      'chase stance: pursue nearest enemy inside leash');
  if (t && !t.routing && !s.braced && !s.onWall
      && t.angleAbs > 0.5
      && (t.dist < BEHAVIOR.guardFaceCloseDist
          || (t.closing && t.dist < BEHAVIOR.guardFaceDist)))
    return decide('face-threat', 'Facing threat',
      `${t.name} closing on flank/rear: turn to meet it`);
  return decide('guard-hold',
    s.stance === 'chase' ? 'Chase stance' : 'Guarding',
    s.stance === 'chase'
      ? 'no enemy inside leash: wait, will pursue on contact range'
      : 'guard: hold anchor, no pursuit without orders');
}

// ------------------------------------------------- per-unit stance state
// Module-local WeakMaps keyed by the unit object (new battle = new
// objects = clean state), the same pattern combat.ts uses for charge
// tracks. No core.ts Unit field: stance is behavior-owned state, not
// a contract surface. Default stance is guard for every unit.
const stances = new WeakMap<object, Stance>();
const lastRetreatAt = new WeakMap<object, number>();
const retreatUntil = new WeakMap<object, number>();

export function stanceOf(u: object): Stance {
  return stances.get(u) ?? 'guard';
}
export function setStance(u: object, stance: Stance): void {
  stances.set(u, stance);
}
export function toggleStance(u: object): Stance {
  const next: Stance = stanceOf(u) === 'guard' ? 'chase' : 'guard';
  stances.set(u, next);
  return next;
}
/** Glue records each auto-retreat so the cooldown and the
 *  "Falling back" state word survive the move order it issues. */
export function noteRetreat(u: object, now: number, until: number): void {
  lastRetreatAt.set(u, now);
  retreatUntil.set(u, until);
}
export function sinceRetreat(u: object, now: number): number {
  const at = lastRetreatAt.get(u);
  return at === undefined ? Infinity : now - at;
}
export function isFallingBack(u: object, now: number): boolean {
  return (retreatUntil.get(u) ?? -Infinity) > now;
}
