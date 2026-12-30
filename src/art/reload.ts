// Reload-cycle choreography tables (Lane H, Ian's Warhammer handgunner
// reference, Dec 23 2026): fire/recoil -> lower butt to ground -> charge ->
// ramrod draw/ram x2-3/return -> prime -> shoulder/present/aim, stretched
// over the unit's ACTUAL reload timer (combat sets Unit.reloadTotal when it
// sets Unit.reload), never a free-running loop. Pure data + math, no THREE,
// so tests/reload-animation.test.mjs imports it directly.
//
// Progress p in [0,1] = 1 - reload/reloadTotal. Pause/speed need no code
// here: u.reload ticks with sim dt, so p freezes on pause and scales with
// speedMul exactly like the shot it is counting down to.

import { weaponKind } from '../data/weapons/index.ts';

export type ReloadVariant =
  | 'musket' | 'rifle1877' | 'arquebus' | 'handgun'
  | 'crossbow' | 'longbow' | 'bow' | 'artillery' | 'thrown' | 'none';

export interface ReloadPhase { name: string; from: number; to: number }

/** Phase boundaries as fractions of the whole reload timer. Contiguous,
 *  covering [0,1]; the pose engine in art.ts keyframes on these edges. */
export const RELOAD_PHASES: Record<Exclude<ReloadVariant, 'none'>, ReloadPhase[]> = {
  // Flintlock musket, 26 s: cartridge drill, prime/cock last before present.
  musket: [
    { name: 'recoil', from: 0, to: .03 },
    { name: 'lower', from: .03, to: .10 },        // butt to ground, muzzle up
    { name: 'cartridge', from: .10, to: .26 },    // pouch, bite, pour powder+ball
    { name: 'ramrod-draw', from: .26, to: .36 },
    { name: 'ram', from: .36, to: .58 },          // three strokes
    { name: 'ramrod-return', from: .58, to: .68 },
    { name: 'prime', from: .68, to: .78 },        // pan, cock
    { name: 'shoulder', from: .78, to: .88 },
    { name: 'present', from: .88, to: 1 },
  ],
  // Matchlock arquebus, 32 s: flask + ball, fork rest, match priming.
  arquebus: [
    { name: 'recoil', from: 0, to: .03 },
    { name: 'lower', from: .03, to: .12 },
    { name: 'powder', from: .12, to: .30 },       // flask pour, ball, wad
    { name: 'ramrod-draw', from: .30, to: .40 },
    { name: 'ram', from: .40, to: .62 },
    { name: 'ramrod-return', from: .62, to: .72 },
    { name: 'prime', from: .72, to: .84 },        // prime pan, blow match
    { name: 'shoulder', from: .84, to: .92 },
    { name: 'present', from: .92, to: 1 },
  ],
  // Hand cannon on a tiller, 36 s: horn, ball, two heavy ram strokes.
  handgun: [
    { name: 'recoil', from: 0, to: .04 },
    { name: 'lower', from: .04, to: .14 },        // tiller butt grounded
    { name: 'powder', from: .14, to: .34 },       // horn pour, ball, wad
    { name: 'ramrod-draw', from: .34, to: .44 },
    { name: 'ram', from: .44, to: .64 },          // two strokes
    { name: 'ramrod-return', from: .64, to: .74 },
    { name: 'prime', from: .74, to: .86 },        // prime touch-hole, match
    { name: 'shoulder', from: .86, to: .93 },
    { name: 'present', from: .93, to: 1 },
  ],
  // 1877 breech-loader, 7.5 s: no ramrod, lever + cartridge.
  rifle1877: [
    { name: 'recoil', from: 0, to: .06 },
    { name: 'lower', from: .06, to: .20 },        // down to the waist
    { name: 'breech-open', from: .20, to: .38 },  // under-lever down
    { name: 'cartridge', from: .38, to: .60 },    // pouch, insert round
    { name: 'breech-close', from: .60, to: .76 }, // lever up, cock
    { name: 'shoulder', from: .76, to: .88 },
    { name: 'present', from: .88, to: 1 },
  ],
  // Crossbow / arbalest, 14-16 s: stirrup on the ground, belt-hook span.
  crossbow: [
    { name: 'recoil', from: 0, to: .03 },
    { name: 'lower', from: .03, to: .14 },        // prod down, foot in stirrup
    { name: 'span', from: .14, to: .52 },         // bend, hook, haul string to nut
    { name: 'bolt', from: .52, to: .68 },         // lay bolt in groove
    { name: 'raise', from: .68, to: .84 },
    { name: 'present', from: .84, to: 1 },
  ],
  // Longbow, 5.5 s: nock, raise, full draw, hold.
  longbow: [
    { name: 'loose', from: 0, to: .08 },
    { name: 'nock', from: .08, to: .34 },
    { name: 'raise', from: .34, to: .52 },
    { name: 'draw', from: .52, to: .84 },
    { name: 'hold', from: .84, to: 1 },
  ],
  // War / composite bow, 5-6 s: faster nock and draw.
  bow: [
    { name: 'loose', from: 0, to: .08 },
    { name: 'nock', from: .08, to: .30 },
    { name: 'raise', from: .30, to: .46 },
    { name: 'draw', from: .46, to: .80 },
    { name: 'hold', from: .80, to: 1 },
  ],
  // Gun crew, 11-46 s by piece: sponge, charge, shot, ram, prime, lay.
  // Per-man roles (phase group) split the work; see art.ts crew poses.
  artillery: [
    { name: 'recoil', from: 0, to: .04 },
    { name: 'sponge', from: .04, to: .28 },
    { name: 'load', from: .28, to: .50 },         // charge bag, then shot
    { name: 'ram', from: .50, to: .72 },
    { name: 'prime', from: .72, to: .86 },        // vent prime, linstock
    { name: 'lay', from: .86, to: 1 },            // stand clear, ready
  ],
  // Javelin / pilum: reach to the bundle, raise to throw.
  thrown: [
    { name: 'throw', from: 0, to: .10 },
    { name: 'reach', from: .10, to: .45 },
    { name: 'raise', from: .45, to: .75 },
    { name: 'present', from: .75, to: 1 },
  ],
};

/** Ram strokes inside the 'ram' phase, by variant. */
export const RAM_STROKES: Partial<Record<ReloadVariant, number>> = {
  musket: 3, arquebus: 3, handgun: 2, artillery: 3,
};

export function reloadVariantFor(missile?: string, artillery?: string): ReloadVariant {
  if (artillery) return 'artillery';
  switch (missile && weaponKind(missile)) {
    case 'musket': return 'musket';
    case 'rifle1877': return 'rifle1877';
    case 'arquebus': return 'arquebus';
    case 'handgun': return 'handgun';
    case 'crossbow': case 'arbalest': return 'crossbow';
    case 'longbow': return 'longbow';
    case 'bow': case 'compositeBow': return 'bow';
    case 'javelin': case 'pilum': return 'thrown';
    default: return 'none';
  }
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Cycle progress from the live timer. reloadTotal is the exact value
 *  combat assigned to u.reload at the shot (quality/trait/fatigue/platoon
 *  already folded in); undefined before the first shot = loaded, p=1. */
export function reloadProgress(reload: number, reloadTotal?: number): number {
  if (!reloadTotal || reloadTotal <= 0) return 1;
  return clamp01(1 - reload / reloadTotal);
}

/** Per-phase-group desync offsets, in progress units. Adjacent men sit in
 *  different phase groups (units.assignPhaseGroups), so neighbours are
 *  always >= .03 of the cycle apart - about 0.8 s on a musket, 0.2 s on a
 *  longbow - with no chorus line and the volley still reading as one drill.
 *  Gun crews coordinate tighter (half offsets). */
const GROUP_OFFSETS = [-.045, .03, -.015, .045];
export function groupOffset(group: number, variant: ReloadVariant): number {
  const base = GROUP_OFFSETS[((group % 4) + 4) % 4];
  return variant === 'artillery' ? base * .5 : base;
}

export function manProgress(reload: number, reloadTotal: number | undefined,
                            group: number, variant: ReloadVariant): number {
  return clamp01(reloadProgress(reload, reloadTotal) + groupOffset(group, variant));
}

export function phaseAt(variant: ReloadVariant, p: number): ReloadPhase | null {
  if (variant === 'none') return null;
  const table = RELOAD_PHASES[variant];
  const c = clamp01(p);
  return table.find(ph => c >= ph.from && c < ph.to) ?? table[table.length - 1];
}

/** 1700s line infantry: front rank kneels through reload and present so
 *  the rear ranks fire over them. Only where the formation supports it -
 *  line formation, musket variant, front-rank slot (slotZ ~ 0). */
export function kneelsFrontRank(variant: ReloadVariant, formation: string, slotZ: number): boolean {
  return variant === 'musket' && formation === 'line' && slotZ < .6;
}
