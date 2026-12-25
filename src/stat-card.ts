// stat-card.ts - Total War-style unit stat card (lane E).
//
// One modular module: pure derivation + HTML rendering + overlay /
// roster / button helpers, so hud.ts and menu.ts need only one-line
// hooks (lane C is editing hud/index in parallel; keep it that way).
// All CSS is injected from here - index.html is untouched.
//
// NO FAKE NUMBERS. The sim has no TW stat block; every card value is
// a stated rescaling of a real sim quantity, and every row tooltip
// shows the raw sim inputs and the formula. Derivation table:
//
//   Armour          round(100 * def.armor)
//                   sim: melee grind taken x(1 - 0.42*armor*(1-ap)),
//                   missile kill chance x(1 - 0.72*armor) (combat.ts)
//   Shield          round(100 * def.shield)
//                   sim: frontal missile kill x(1 - 0.52*shield),
//                   other angles x(1 - 0.14*shield). No melee effect.
//   Leadership      def.morale + faction morale mod (moraleTarget base)
//   Speed           def.speed m/s walk; run = walk x1.95 foot /
//                   x1.62 mounted, guns capped 1.5 m/s (movement.ts).
//                   Bar full = 10 m/s run speed.
//   Melee Attack    round(50 * def.melee * def.quality * meleeMult)
//                   = combat grind power, rescaled (rate per fighter
//                   is 0.010 * power men/s before situational mods)
//   Weapon Strength round(50 * def.melee) - the weapon alone, before
//                   the quality (skill) factor in Melee Attack
//   Armour-Piercing round(100 * def.ap): share of the target armour's
//                   melee reduction ignored (combat.ts grind factor)
//   Melee Defence   round(50 * quality / (1 - 0.42*armor)) - DERIVED
//                   INDEX, labelled as such: the sim has no separate
//                   defence stat. Armour part is the exact grind
//                   reduction; quality is skill / charge resistance
//                   (chargeImpact defenderQuality uses quality too).
//   Charge Bonus    round(50 * def.charge * chargeMult). Mounted
//                   only in sim: impact speed scale is
//                   clamp(0.72 + 0.28*charge/1.25, 0.8, 1.25).
//                   Foot charge stat has no impact model - tooltip
//                   says so instead of pretending.
//   Bonus vs Cav    round(50 * (mult - 1)) where mult is the exact
//                   best-case frontal formed melee multiplier vs
//                   mounted: spear x1.6, pike pikeMeleeFactor frontal
//                   cohesive (ballistics.ts), schiltron x1.25,
//                   square/schiltron hedge x1.8 (hedgePowerFactor).
//                   Conditions are named in the tooltip.
//   Charge Defence  % of charge-impact casualties removed in the best
//                   available stance: square/shieldwall/schiltron
//                   x0.12 (88%), braced spear x0.35 (65%), frontal
//                   cohesive pike x(1 - 0.78*brace) (78% at brace 1).
//   Missile Range   weapon.range m (bar full = 350 m)
//   Reload          weapon.reload * reloadMult / clamp(quality,
//                   0.7, 1.3) s - combat.ts volley reload, before
//                   fatigue / platoon / random spread. 999 = pilum,
//                   one volley.
//   Ammo            weapon.ammo * ammoMult volleys (artillery: 40
//                   shells, combat.maxAmmo)
//   Penetration     round(100 * weapon.penetration): missile kill
//                   chance factor before armour/shield (combat.ts:
//                   pen * (1 - 0.72*armor) * (1 - shield factor),
//                   then x0.78 clamped 0.03..0.92)
//   Accuracy        round(100 * quality / sigma * missileQuality):
//                   the exact quality factor fireVolley computes.
//                   Bar full = 250.
//   Artillery       range m (bar full = 700 m), reload s (no quality
//                   or trait scaling in sim), guns, canister range.
//   Health          men alive / men initial. No per-man HP exists.
//   XP / Rank       kills are tracked per unit (core.Unit.kills);
//                   XP does not exist in the sim, so rank is DERIVED
//                   from kills per initial man (thresholds below)
//                   and labelled display-only: it grants no bonus.
//   Points          data/points.ts unitValue (custom-battle value).
//
// Bars are value/100 unless a row states its own full-scale above.
import { hedgePowerFactor, isPikeWeapon, pikeCohesion, pikeMeleeFactor } from './ballistics.ts';
import { unitValue } from './data/points.ts';
import { unitRole } from './data/unit-stats.ts';
import { UNITS } from './data/units/index.ts';
import { ARTILLERY, WEAPONS } from './data/weapons/index.ts';
import type { ArtilleryDef, ScenarioDef, UnitDef, WeaponDef } from './data/types.ts';

export interface StatRow {
  key: string; label: string; value: string;
  /** 0..1 bar fill. */
  bar: number;
  /** Raw sim inputs + formula + conditions. Shown on tap/hover. */
  tip: string;
}
export interface StatTrait { label: string; tip: string }
export interface StatGroup { title: string; rows: StatRow[] }

export interface StatCardOpts {
  /** Display name override (spawn name); default def.name. */
  name?: string;
  /** e.g. "Wallachia - side A" / faction label. */
  factionLabel?: string;
  /** Faction doctrine traits for this unit's side, if known. */
  factionTraits?: { label: string; detail: string }[];
  /** Aggregated faction trait mods (core.traitMods shape). */
  mods?: Record<string, number>;
  /** Live battle state; omit pre-battle (authored values shown). */
  live?: {
    menAlive: number; menInitial: number; morale: number;
    fatigue: number; kills: number; casualties: number;
    ammo?: number; ammoMax?: number; formation?: string; state?: string;
  };
  /** Pre-battle men multiplier already applied to the men shown
   *  (builder troops-per-unit / arena scale); men = def.men * scale. */
  menScale?: number;
  menNote?: string;
}

export interface StatCardModel {
  defKey: string; name: string; classLine: string;
  factionLabel: string; points: number;
  menText: string; healthBar: number;
  moraleText: string; moraleBar: number;
  recordText: string; xpRank: number; xpText: string;
  menAlive: number; menInitial: number; moraleNow: number;
  fatigue: number; ammoNow: number | null; ammoMax: number | null;
  traits: StatTrait[]; groups: StatGroup[]; note: string;
}

/** XP rank thresholds: kills per initial man for ranks 1..8. */
export const XP_RANK_THRESHOLDS = [0.2, 0.4, 0.7, 1.1, 1.6, 2.3, 3.2, 4.4];
export function xpRank(kills: number, menInitial: number): number {
  const per = kills / Math.max(1, menInitial);
  let rank = 0;
  for (const t of XP_RANK_THRESHOLDS) if (per >= t) rank++;
  return rank;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const pct = (v: number) => `${Math.round(v * 100)}%`;
const x2 = (v: number) => `x${v.toFixed(2)}`;
export const esc = (s: string) => s.replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const ROLE_LABEL: Record<string, string> = {
  general: 'General', artillery: 'Artillery',
  'mounted-missile': 'Missile Cavalry', mounted: 'Cavalry',
  missile: 'Missile Infantry', melee: 'Melee Infantry',
};
const FORMATION_TIP: Record<string, string> = {
  line: 'Line: 68% of men fire each volley, full frontage. Flank melee against you x1.35, rear x1.7.',
  column: 'Column: +12% march speed, only 40% fire. Good for roads and passes.',
  loose: 'Loose order: 95% fire, 22% of incoming missiles absorbed, melee power x0.75.',
  square: 'Square: cavalry charge impact x0.12 once formed, only 34% fire, speed x0.52, dense artillery target. No flank or rear.',
  schiltron: 'Schiltron: dense pike ring, charge impact x0.12, melee vs cavalry boosted even advancing, speed x0.45, helpless under archery if static.',
  shieldwall: 'Shieldwall: frontal missile cover, charge impact x0.12 once formed, speed x0.52. Incoming melee x0.72.',
  testudo: 'Testudo: heavy missile cover once formed, speed x0.52, incoming melee x0.72, weak if caught from flank/rear.',
  wedge: 'Wedge: charge impact speed scale x1.2, punches into a line at one point.',
};

/** Best-case frontal formed melee multiplier vs mounted, exact
 *  product of the factors combat.ts applies (they stack). */
export function bonusVsCavMult(def: UnitDef): { mult: number; parts: string[] } {
  const parts: string[] = [];
  let mult = 1;
  if (!def.mounted && isPikeWeapon(def.weapon)) {
    const cohesion = pikeCohesion({ formation: def.formations.includes('schiltron') ? 'schiltron' : 'line' });
    const f = pikeMeleeFactor({ enemyMounted: true, angle: 0, cohesion });
    mult *= f;
    parts.push(`presented pikes ${x2(f)} (frontal, cohesion ${cohesion.toFixed(2)}; flanked/disordered far less)`);
  } else if (!def.mounted && def.weapon === 'spear') {
    mult *= 1.6;
    parts.push('spear vs mounted x1.60 (vs infantry x0.90)');
  }
  if (!def.mounted && def.formations.includes('schiltron') && !isPikeWeapon(def.weapon)) {
    mult *= 1.25;
    parts.push('schiltron vs mounted x1.25');
  }
  const squareLike = def.formations.includes('square') || def.formations.includes('schiltron');
  if (!def.mounted && squareLike) {
    const f = hedgePowerFactor({
      attackerMounted: false, defenderSquareLike: false,
      defenderMounted: true, attackerSquareLike: true,
    });
    mult *= f;
    parts.push(`bayonet/pike hedge in ${def.formations.includes('square') ? 'square' : 'schiltron'} ${x2(f)} vs cavalry grinding the face (cavalry power vs the face x0.30)`);
  }
  return { mult, parts };
}

/** Best charge-impact casualty reduction available to this def. */
export function chargeDefence(def: UnitDef): { reduction: number; how: string } | null {
  if (def.mounted || def.artillery) return null;
  const options: { reduction: number; how: string }[] = [];
  const squareForm = ['square', 'shieldwall', 'schiltron'].find(f => def.formations.includes(f));
  if (squareForm) options.push({
    reduction: 0.88,
    how: `formed ${squareForm}: charge-impact casualties and shock x0.12`,
  });
  if (isPikeWeapon(def.weapon)) {
    const cohesion = pikeCohesion({ formation: def.formations.includes('schiltron') ? 'schiltron' : 'line' });
    options.push({
      reduction: 0.78 * cohesion,
      how: `frontal presented pikes at cohesion ${cohesion.toFixed(2)}: impact casualties x${(1 - 0.78 * cohesion).toFixed(2)}, shock x${(1 - 0.9 * cohesion).toFixed(2)}; flank/rear or disorder removes it`,
    });
  } else if (def.weapon === 'spear') {
    options.push({
      reduction: 0.65,
      how: 'braced spears (stationary, facing the charge): impact casualties x0.35, shock x0.22, chargers take ~11% impact losses',
    });
  }
  if (!options.length) return null;
  return options.sort((a, b) => b.reduction - a.reduction)[0];
}

function traitsFor(def: UnitDef, w: WeaponDef | null, a: ArtilleryDef | null,
                   opts: StatCardOpts): StatTrait[] {
  const t: StatTrait[] = [];
  const ap = def.ap ?? 0;
  if (def.general) t.push({ label: 'General', tip: 'Commander unit: morale/rally aura for nearby friendly units; his death shocks the army (-16 morale nearby).' });
  if (def.mounted && def.charge >= 1.25) t.push({ label: 'Shock Cavalry', tip: `Charge stat ${def.charge} (>= 1.25): mounted charge impact speed scale ${x2(Math.max(0.8, Math.min(1.25, 0.72 + 0.28 * def.charge / 1.25)))}. Needs run-up; checks refuse steady squares/spears.` });
  if (def.mounted && def.speed >= 5) t.push({ label: 'Fast Cavalry', tip: `Walk ${def.speed} m/s (>= 5), run ${(def.speed * 1.62).toFixed(1)} m/s.` });
  if (def.mounted && def.missile) t.push({ label: 'Missile Cavalry', tip: 'Shoots mounted; melee mode (M) closes instead of shooting.' });
  if (ap > 0) t.push({ label: `Armour-Piercing ${pct(ap)}`, tip: `Ignores ${pct(ap)} of the target armour's melee reduction: grind factor (1 - 0.42*armour*(1 - ${ap})).` });
  if (def.armor >= 0.6) t.push({ label: 'Heavily Armoured', tip: `Armour ${def.armor} (>= 0.60): melee taken x${(1 - 0.42 * def.armor).toFixed(2)}, missile kill chance x${(1 - 0.72 * def.armor).toFixed(2)} before shield.` });
  else if (def.armor >= 0.35) t.push({ label: 'Armoured', tip: `Armour ${def.armor} (>= 0.35): melee taken x${(1 - 0.42 * def.armor).toFixed(2)}, missile kill chance x${(1 - 0.72 * def.armor).toFixed(2)} before shield.` });
  if (def.shield > 0) t.push({ label: `Shielded (${def.shieldType})`, tip: `Shield ${def.shield}: frontal missile kill chance x${(1 - 0.52 * def.shield).toFixed(2)}, other angles x${(1 - 0.14 * def.shield).toFixed(2)}. Shields do not reduce melee grind in this sim.` });
  if (!def.mounted && isPikeWeapon(def.weapon)) t.push({ label: 'Pike Block', tip: '12-ft pikes: frontal cohesive melee vs cavalry x2.05, vs infantry x1.02 plus push x1.35; flanked/disordered pikes fight worse than spears. Dense blocks take +22% missile kills in schiltron/line.' });
  else if (!def.mounted && def.weapon === 'spear') t.push({ label: 'Anti-Cavalry (spears)', tip: 'Melee vs mounted x1.60, vs infantry x0.90. Braced stationary spears blunt charge impact (casualties x0.35).' });
  if (def.formations.includes('square')) t.push({ label: 'Charge Defence vs Cavalry', tip: FORMATION_TIP.square });
  if (w && w.arc >= 0.5) t.push({ label: 'Arcing Fire', tip: `${w.name} arc ${w.arc}: shoots over crests/cover at reduced quality instead of being blocked like flat fire.` });
  if (w && w.arc < 0.4 && w.smoke > 0) t.push({ label: 'Flat Trajectory', tip: `${w.name} arc ${w.arc}: needs line of sight; crest/deep-wood targets cannot be engaged. Volleys hold to 82% of range unless ordered.` });
  if (w && w.reload >= 999) t.push({ label: 'One Volley (pilum)', tip: `${w.name}: ammo ${w.ammo} volley, then melee. Reload stat 999 = never reloads.` });
  if (def.missile && def.formations.includes('loose')) t.push({ label: 'Skirmish (loose order)', tip: FORMATION_TIP.loose + ' Auto-retreat toggle applies to ranged units.' });
  if (a && a.canisterRange > 0) t.push({ label: `Canister ${a.canisterRange} m`, tip: 'Manual ammo switch (C): 26 pellets per gun under canister range, round shot beyond. Never auto-switched for the player.' });
  if (a && a.bolt) t.push({ label: 'Bolt Thrower', tip: 'Ballista bolt: tighter spread than round shot (elevation sigma 0.006 vs 0.011 rad), single heavy projectile.' });
  if (a && !a.bolt) t.push({ label: 'Round Shot', tip: 'Solid ball bounces through ranks; canister is the close-range option where fitted.' });
  for (const f of def.formations)
    t.push({ label: f[0].toUpperCase() + f.slice(1), tip: FORMATION_TIP[f] || f });
  for (const ft of opts.factionTraits || [])
    t.push({ label: `Doctrine: ${ft.label}`, tip: ft.detail });
  return t;
}

export function deriveStatCard(defKey: string, def: UnitDef,
                               opts: StatCardOpts = {}): StatCardModel {
  const w = def.missile ? WEAPONS[def.missile] : null;
  const a = def.artillery ? ARTILLERY[def.artillery] : null;
  const mods = opts.mods || {};
  const meleeMult = mods.meleeMult || 1;
  const chargeMult = mods.chargeMult || 1;
  const ap = def.ap ?? 0;
  const runSpeed = def.artillery ? Math.min(1.5, def.speed * 1.95)
    : def.speed * (def.mounted ? 1.62 : 1.95);

  const core: StatRow[] = [
    { key: 'armour', label: 'Armour', value: String(Math.round(100 * def.armor)),
      bar: clamp01(def.armor),
      tip: `round(100 x armour ${def.armor}). Sim: melee grind taken x${(1 - 0.42 * def.armor).toFixed(2)} (before attacker AP), missile kill chance x${(1 - 0.72 * def.armor).toFixed(2)}.` },
    { key: 'shield', label: 'Shield', value: String(Math.round(100 * def.shield)),
      bar: clamp01(def.shield),
      tip: def.shield > 0
        ? `round(100 x shield ${def.shield}, ${def.shieldType}). Frontal missile kill chance x${(1 - 0.52 * def.shield).toFixed(2)}, other angles x${(1 - 0.14 * def.shield).toFixed(2)}. No melee effect in this sim.`
        : 'No shield (shield 0): no missile reduction from a shield.' },
    { key: 'leadership', label: 'Leadership',
      value: String(Math.round(def.morale + (mods.morale || 0))),
      bar: clamp01((def.morale + (mods.morale || 0)) / 100),
      tip: `Morale base ${def.morale}${mods.morale ? ` + doctrine ${mods.morale}` : ''}. Morale drifts toward a target built on this base (losses, flank, fatigue, general); wavering under 38, rout at low morale.` },
    { key: 'speed', label: 'Speed', value: `${def.speed.toFixed(2).replace(/0$/, '')} m/s`,
      bar: clamp01(runSpeed / 10),
      tip: `Walk ${def.speed} m/s, run ${runSpeed.toFixed(1)} m/s (${def.artillery ? 'guns capped at 1.5 m/s' : def.mounted ? 'mounted run x1.62' : 'foot run x1.95'}; run is the default pace). Bar full = 10 m/s run. Formation/terrain/fatigue scale it in battle.` },
    { key: 'quality', label: 'Quality', value: String(Math.round(100 * def.quality)),
      bar: clamp01(def.quality / 1.5),
      tip: `round(100 x quality ${def.quality}). Skill multiplier: melee grind power and missile accuracy scale with it; reload divides by clamp(quality, 0.7, 1.3). Bar full = quality 1.50.` },
  ];

  const vsCav = bonusVsCavMult(def);
  const chargeDef = chargeDefence(def);
  const melee: StatRow[] = [
    { key: 'meleeAttack', label: 'Melee Attack',
      value: String(Math.round(50 * def.melee * def.quality * meleeMult)),
      bar: clamp01(50 * def.melee * def.quality * meleeMult / 100),
      tip: `round(50 x melee ${def.melee} x quality ${def.quality}${meleeMult !== 1 ? ` x doctrine ${meleeMult}` : ''}). This is combat grind power rescaled: casualties/s = fighters x 0.010 x power x density, before flank (x1.35/x1.7), height, formation and target-armour factors.` },
    { key: 'weaponStrength', label: 'Weapon Strength',
      value: String(Math.round(50 * def.melee)),
      bar: clamp01(50 * def.melee / 100),
      tip: `round(50 x melee ${def.melee}): the ${def.weapon} alone, before the quality factor that Melee Attack adds.` },
    { key: 'ap', label: 'Armour-Piercing', value: pct(ap), bar: clamp01(ap),
      tip: ap > 0
        ? `AP ${ap}: ignores ${pct(ap)} of target armour's melee reduction. Vs armour 0.60, grind factor ${(1 - 0.42 * 0.6 * (1 - ap)).toFixed(2)} instead of ${(1 - 0.42 * 0.6).toFixed(2)}.`
        : 'AP 0: full target-armour reduction applies (grind x(1 - 0.42 x armour)).' },
    { key: 'meleeDefence', label: 'Melee Defence',
      value: String(Math.round(50 * def.quality / (1 - 0.42 * def.armor))),
      bar: clamp01(50 * def.quality / (1 - 0.42 * def.armor) / 100),
      tip: `Derived index round(50 x quality ${def.quality} / (1 - 0.42 x armour ${def.armor})). The sim has no separate defence stat: armour exactly cuts incoming grind to x${(1 - 0.42 * def.armor).toFixed(2)}, quality is skill/charge resistance. Shieldwall/testudo also cut incoming melee to x0.72 when formed.` },
    { key: 'charge', label: 'Charge Bonus',
      value: String(Math.round(50 * def.charge * chargeMult)),
      bar: clamp01(50 * def.charge * chargeMult / 100),
      tip: def.mounted
        ? `round(50 x charge ${def.charge}${chargeMult !== 1 ? ` x doctrine ${chargeMult}` : ''}). Impact speed scale ${x2(Math.max(0.8, Math.min(1.25, 0.72 + 0.28 * def.charge / 1.25)) * chargeMult)} on actual gallop speed; momentum = men x (speed - 2.5). Run-up, depth, flank/rear (x1.7/x2.3), square/spears/pikes and ground all modify impact.`
        : `round(50 x charge ${def.charge}). Honest note: the sim's charge-impact model is mounted-only, so for foot this stat currently has no impact effect - closing speed is Speed, and melee is Melee Attack.` },
  ];
  if (!def.mounted && vsCav.mult > 1.01) melee.push({
    key: 'bonusVsCav', label: 'Bonus vs Cavalry',
    value: `+${Math.round(50 * (vsCav.mult - 1))}`,
    bar: clamp01((vsCav.mult - 1) / 2),
    tip: `Best-case frontal formed melee multiplier vs mounted ${x2(vsCav.mult)} = ${vsCav.parts.join(' x ')}. Bonus = round(50 x (mult - 1)). Conditions matter: flanked, disordered or unformed, most of this vanishes. No separate 'large' class exists - mounted is the large target.`,
  });
  if (chargeDef) melee.push({
    key: 'chargeDefence', label: 'Charge Defence vs Cav',
    value: pct(chargeDef.reduction), bar: clamp01(chargeDef.reduction),
    tip: `${pct(chargeDef.reduction)} of charge-impact casualties removed: ${chargeDef.how}.`,
  });

  const groups: StatGroup[] = [
    { title: 'Core', rows: core },
    { title: 'Melee', rows: melee },
  ];
  if (w) {
    const effReload = w.reload * (mods.reloadMult || 1) / Math.max(0.7, Math.min(1.3, def.quality));
    const ammoMax = Math.round(w.ammo * (mods.ammoMult || 1));
    groups.push({ title: `Missile - ${w.name}`, rows: [
      { key: 'range', label: 'Missile Range', value: `${w.range} m`,
        bar: clamp01(w.range / 350),
        tip: `${w.name} range ${w.range} m (bar full = 350 m). Height extends/shortens it; ${w.smoke > 0 ? 'smoke weapons hold volleys to 82% unless ordered' : 'arcing fire can engage over crests at reduced quality'}.` },
      { key: 'reload', label: 'Reload',
        value: w.reload >= 999 ? 'one volley' : `${effReload.toFixed(1)} s`,
        bar: w.reload >= 999 ? 0 : clamp01(1 - effReload / 40),
        tip: w.reload >= 999
          ? `${w.name} reload 999 = one volley, then melee.`
          : `Weapon reload ${w.reload} s x doctrine ${mods.reloadMult || 1} / clamp(quality ${def.quality}, 0.7, 1.3) = ${effReload.toFixed(1)} s between volleys, before fatigue, platoon fire (x0.34, half the shooters) and random spread. Bar: shorter is fuller (0 at 40 s).` },
      { key: 'ammo', label: 'Ammo',
        value: opts.live?.ammo !== undefined
          ? `${Math.ceil(opts.live.ammo)} / ${opts.live.ammoMax ?? ammoMax} volleys`
          : `${ammoMax} volleys`,
        bar: clamp01((opts.live?.ammo ?? ammoMax) / Math.max(1, opts.live?.ammoMax ?? ammoMax)),
        tip: `${w.ammo} volleys authored${mods.ammoMult ? ` x doctrine ammo ${mods.ammoMult} = ${ammoMax}` : ''}. Platoon fire spends 1/3 volley per ripple. Wagons resupply.` },
      { key: 'penetration', label: 'Penetration', value: pct(w.penetration),
        bar: clamp01(w.penetration),
        tip: `${w.name} penetration ${w.penetration}: kill chance per hit = ${w.penetration} x (1 - 0.72 x target armour) x (1 - shield factor), then x0.78 clamped 0.03..0.92. Vs armour 0.60 no shield: ${pct(Math.max(0.03, Math.min(0.92, w.penetration * (1 - 0.72 * 0.6) * 0.78)))}.` },
      { key: 'accuracy', label: 'Accuracy',
        value: String(Math.round(100 * def.quality / w.sigma * (mods.missileQuality || 1))),
        bar: clamp01(100 * def.quality / w.sigma * (mods.missileQuality || 1) / 250),
        tip: `round(100 x quality ${def.quality} / sigma ${w.sigma}${mods.missileQuality ? ` x doctrine ${mods.missileQuality}` : ''}): the exact accuracy factor fireVolley computes, before fog/night/movement/height/cover. Bar full = 250.` },
      { key: 'arc', label: 'Trajectory', value: w.arc >= 0.5 ? 'Arcing' : w.arc < 0.4 ? 'Flat' : 'Low arc',
        bar: clamp01(w.arc),
        tip: `Arc ${w.arc} (0 flat, 1 high arcing). Flat fire needs exposure/line of sight; arcing fire lands over crests and cover at reduced quality.` },
    ] });
  }
  if (a) {
    groups.push({ title: `Artillery - ${a.name}`, rows: [
      { key: 'range', label: 'Range', value: `${a.range} m`,
        bar: clamp01(a.range / 700),
        tip: `${a.name} range ${a.range} m (bar full = 700 m). Guns need to settle stationary before firing and traverse slowly.` },
      { key: 'reload', label: 'Reload', value: `${a.reload} s`,
        bar: clamp01(1 - a.reload / 60),
        tip: `${a.reload} s between battery salvos. Artillery reload has no quality/doctrine scaling in the sim; woods/marsh ground slows it (x1.8/x1.5), fatigue adds up to +50%. Bar: shorter is fuller (0 at 60 s).` },
      { key: 'guns', label: 'Guns', value: String(a.guns),
        bar: clamp01(a.guns / 4),
        tip: `${a.guns} guns per battery, firing staggered 0.45 s apart. Bar full = 4 guns.` },
      { key: 'canister', label: 'Canister',
        value: a.canisterRange > 0 ? `${a.canisterRange} m` : 'none',
        bar: clamp01(a.canisterRange / 160),
        tip: a.canisterRange > 0
          ? `Manual switch (C) under ${a.canisterRange} m: 26 pellets per gun. The player chooses; it never auto-switches.`
          : 'No canister for this piece: single projectile only.' },
      { key: 'ammo', label: 'Ammo',
        value: opts.live?.ammo !== undefined
          ? `${Math.floor(opts.live.ammo)} / ${opts.live.ammoMax ?? 40} shells`
          : '40 shells',
        bar: clamp01((opts.live?.ammo ?? 40) / Math.max(1, opts.live?.ammoMax ?? 40)),
        tip: 'Every battery carries 40 salvos (combat.maxAmmo); wagons resupply.' },
      { key: 'projectile', label: 'Projectile', value: a.bolt ? 'Bolt' : 'Round shot',
        bar: a.bolt ? 1 : 0.006 / 0.011,
        tip: a.bolt
          ? 'Ballista bolt: elevation sigma 0.006 rad, lateral 0.005 - tighter than round shot (0.011/0.009). Bar = 0.006 / elevation sigma, so tighter is fuller.'
          : 'Round shot bounces through ranks and damages works; spread sigma 0.011 rad elevation, 0.009 lateral. Bar = 0.006 / elevation sigma, so tighter is fuller.' },
    ] });
  }

  const live = opts.live;
  const menInitial = live ? live.menInitial : Math.round(def.men * (opts.menScale || 1));
  const menAlive = live ? live.menAlive : menInitial;
  const rank = live ? xpRank(live.kills, menInitial) : 0;
  const nextAt = rank < XP_RANK_THRESHOLDS.length
    ? Math.ceil(XP_RANK_THRESHOLDS[rank] * menInitial) : null;
  return {
    defKey,
    name: opts.name || def.name,
    classLine: `${ROLE_LABEL[unitRole(def)]} - ${a ? a.name : def.weapon}` +
      (live?.formation ? ` - ${live.formation}` : '') +
      (live?.state ? ` - ${live.state}` : ''),
    factionLabel: opts.factionLabel || '',
    points: unitValue(def),
    menText: live ? `${menAlive} / ${menInitial} men`
      : `${menInitial} men${opts.menNote ? ` (${opts.menNote})` : ''}`,
    healthBar: clamp01(menAlive / Math.max(1, menInitial)),
    moraleText: live
      ? `Morale ${Math.round(live.morale)} - Fatigue ${Math.round(live.fatigue)}`
      : `Morale ${Math.round(def.morale + (mods.morale || 0))} base`,
    moraleBar: clamp01((live ? live.morale : def.morale + (mods.morale || 0)) / 100),
    recordText: live ? `Kills ${live.kills} - Lost ${live.casualties}` : 'No battle record yet',
    xpRank: rank,
    xpText: live
      ? `XP rank ${rank} (${live.kills} kills, ${(live.kills / Math.max(1, menInitial)).toFixed(2)}/man${nextAt !== null ? `, next at ${nextAt} kills` : ', max'}) - derived display only, no sim bonus`
      : 'XP rank 0 - derived from kills in battle, display only',
    menAlive, menInitial,
    moraleNow: live ? live.morale : def.morale + (mods.morale || 0),
    fatigue: live ? live.fatigue : 0,
    ammoNow: live?.ammo !== undefined ? live.ammo
      : w ? Math.round(w.ammo * (mods.ammoMult || 1)) : a ? 40 : null,
    ammoMax: live?.ammoMax ?? (w ? Math.round(w.ammo * (mods.ammoMult || 1))
      : a ? 40 : null),
    traits: traitsFor(def, w, a, opts),
    groups,
    note: def.note,
  };
}

export function statCardModel(defKey: string, opts: StatCardOpts = {}): StatCardModel | null {
  const def = UNITS[defKey];
  return def ? deriveStatCard(defKey, def, opts) : null;
}

/** Aggregate faction trait mods exactly as core.traitMods does, for
 *  pre-battle surfaces where G.scenario is not this battle yet. */
export function modsFromTraits(
  traits: { mods: Record<string, number> }[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of traits) for (const k in t.mods)
    out[k] = (out[k] ?? (k.endsWith('Mult') ? 1 : 0)) *
      (k.endsWith('Mult') ? t.mods[k] : 1) + (k.endsWith('Mult') ? 0 : t.mods[k]);
  return out;
}

// ------------------------------------------------------------ rendering
let stylesIn = false;
export function ensureStatCardStyles(): void {
  if (stylesIn || typeof document === 'undefined') return;
  stylesIn = true;
  const st = document.createElement('style');
  st.id = 'statCardStyles';
  st.textContent = `
  .sc-card{box-sizing:border-box;text-align:left;color:var(--ink,#f3e9d2);
    font-size:13px;line-height:1.35}
  .sc-head{display:flex;align-items:flex-start;gap:8px}
  .sc-name{font-size:19px;color:var(--brass,#c9a24b);font-variant:small-caps;
    letter-spacing:.5px;line-height:1.15;flex:1;min-width:0}
  .sc-class{color:var(--ink-dim,#cbbd9c);font-size:12px;text-transform:capitalize}
  .sc-points{flex:none;background:#2a2214;border:1px solid var(--brass2,#8a6d2f);
    border-radius:8px;padding:3px 8px;font-size:12px;color:var(--ink,#f3e9d2)}
  .sc-live{margin:7px 0 2px}
  .sc-live-row{display:flex;justify-content:space-between;gap:8px;font-size:12.5px}
  .sc-bar{height:7px;background:#241b0e;border:1px solid #57451f;border-radius:4px;
    overflow:hidden;margin:2px 0 5px}
  .sc-bar>i{display:block;height:100%;background:var(--good,#7fb069)}
  .sc-bar.sc-mo>i{background:var(--brass,#c9a24b)}
  .sc-record{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12.5px;
    color:var(--ink-dim,#cbbd9c);margin:3px 0}
  .sc-chev{color:var(--brass,#c9a24b);letter-spacing:2px}
  .sc-traits{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}
  .sc-trait{background:#2a2214;color:var(--ink,#f3e9d2);border:1px solid #57451f;
    border-radius:999px;padding:4px 9px;font:inherit;font-size:11.5px;cursor:pointer;
    min-height:28px}
  .sc-trait:active,.sc-row:active{background:#3a2c14}
  .sc-group{margin-top:8px}
  .sc-group h4{margin:0 0 3px;font-size:12px;letter-spacing:1px;
    font-variant:small-caps;color:var(--brass,#c9a24b);
    border-bottom:1px solid #4a3a1c;padding-bottom:2px}
  .sc-row{display:grid;grid-template-columns:118px 1fr 64px;align-items:center;
    gap:8px;width:100%;box-sizing:border-box;background:none;border:0;
    color:inherit;font:inherit;font-size:12.5px;padding:3px 2px;cursor:pointer;
    text-align:left;min-height:26px}
  .sc-row .sc-lab{color:var(--ink-dim,#cbbd9c)}
  .sc-row .sc-val{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  .sc-row .sc-bar{margin:0}
  .sc-row .sc-bar>i{background:linear-gradient(90deg,#8a6d2f,var(--brass,#c9a24b))}
  .sc-tipbox{display:none;background:#14100a;border:1px solid var(--brass2,#8a6d2f);
    border-radius:8px;padding:7px 9px;font-size:12px;line-height:1.45;margin:6px 0}
  .sc-tipbox.on{display:block}
  .sc-note{font-style:italic;color:var(--ink-dim,#cbbd9c);font-size:12px;margin-top:8px}
  .sc-foot{color:var(--ink-dim,#cbbd9c);font-size:11px;margin-top:6px;line-height:1.4}
  .sc-open-btn{background:#2a2214;color:var(--ink,#f3e9d2);
    border:1px solid var(--brass2,#8a6d2f);border-radius:8px;padding:6px 10px;
    font:inherit;font-size:12.5px;cursor:pointer;min-height:36px}
  #scOverlay{position:fixed;inset:0;z-index:90;display:flex;align-items:center;
    justify-content:center;padding:12px;box-sizing:border-box;
    background:rgba(6,4,2,.78);touch-action:pan-y}
  #scOverlay .sc-sheet{position:relative;width:min(430px,96vw);
    max-height:min(92dvh,92vh);overflow-y:auto;overscroll-behavior:contain;
    background:rgba(24,20,14,.98);border:1px solid var(--brass,#c9a24b);
    border-radius:13px;padding:14px 16px;box-shadow:0 18px 60px rgba(0,0,0,.7)}
  #scOverlay .sc-close{position:absolute;top:6px;right:6px;width:44px;height:44px;
    border-radius:50%;background:#2a2214;color:var(--ink,#f3e9d2);
    border:1px solid var(--brass2,#8a6d2f);font-size:18px;cursor:pointer;z-index:2}
  #scOverlay .sc-name{padding-right:48px}
  .sc-roster{margin-top:14px;text-align:left}
  .sc-roster h3{color:var(--brass,#c9a24b);font-variant:small-caps;margin:10px 0 5px}
  .sc-roster .sc-chips{display:flex;flex-wrap:wrap;gap:5px}
  .sc-chip{background:#2a2214;color:var(--ink,#f3e9d2);border:1px solid #57451f;
    border-radius:8px;padding:7px 10px;font:inherit;font-size:12.5px;cursor:pointer;
    min-height:36px;text-align:left}
  /* Selected panel with the card open: wider, scrolls inside its own
     box above the tray - never overlaps tray/touch column. */
  #scOverlay .sc-points{margin-right:46px}
  /* Selected panel (compact + expanded): one header, no duplicate
     name/read/behaviour wall - details live behind More only. */
  /* Wider than the 248px tray reserve, so sit ABOVE the tray
     (--tray-h is the shared offset) and scroll inside the box;
     landscape-coarse keeps the beside-tray corner below. */
  #selPanel.sc-panel{width:min(336px,calc(100vw - 24px));
    max-width:min(336px,calc(100vw - 24px));padding:9px 11px;
    bottom:calc(var(--tray-h,246px) + 12px + env(safe-area-inset-bottom)
      + var(--vv-bottom,0px));
    max-height:calc(100dvh - var(--tray-h,246px) - 24px);
    overflow-y:auto;overscroll-behavior:contain}
  #selPanel.sc-panel #selName{display:none}
  #selPanel.sc-open{width:min(372px,calc(100vw - 24px));
    max-width:min(372px,calc(100vw - 24px));
    max-height:calc(100dvh - var(--tray-h,246px) - 24px);
    overflow-y:auto;overscroll-behavior:contain}
  #selPanel.sc-open .sc-points{margin-right:46px}
  .sc-compact-head{display:flex;align-items:baseline;gap:7px;min-width:0;
    padding-right:46px;white-space:nowrap;overflow:hidden}
  .sc-compact-name{font-size:17px;color:var(--brass,#c9a24b);
    font-variant:small-caps;letter-spacing:.4px;overflow:hidden;
    text-overflow:ellipsis}
  .sc-compact-meta{font-size:12.5px;color:var(--ink,#f3e9d2);
    font-variant-numeric:tabular-nums;flex:none}
  .sc-state{flex:none;background:#2a2214;border:1px solid #57451f;
    border-radius:999px;padding:2px 8px;font-size:11.5px;color:var(--ink,#f3e9d2)}
  .sc-bars{display:grid;grid-template-columns:1fr 1fr;gap:3px 12px;margin:7px 0 2px}
  .sc-bar-row{display:grid;grid-template-columns:16px 1fr 30px;align-items:center;
    gap:5px;font-size:11.5px;color:var(--ink-dim,#cbbd9c)}
  .sc-bar-row .sc-bar{margin:0;height:6px}
  .sc-bar-row b{color:var(--ink,#f3e9d2);text-align:right;
    font-variant-numeric:tabular-nums;font-weight:normal}
  .sc-bar.sc-fat>i{background:#b07a3a}
  .sc-bar.sc-ammo>i{background:#7a9ab0}
  .sc-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin:7px 0 2px}
  .sc-tile{background:#241b0e;border:1px solid #57451f;border-radius:8px;
    color:var(--ink,#f3e9d2);font:inherit;padding:5px 2px 4px;cursor:pointer;
    text-align:center;min-height:44px}
  .sc-tile .sc-tile-v{display:block;font-size:15px;line-height:1.15;
    font-variant-numeric:tabular-nums}
  .sc-tile .sc-tile-l{display:block;font-size:10px;letter-spacing:.4px;
    color:var(--ink-dim,#cbbd9c);font-variant:small-caps}
  .sc-orders{margin-top:7px}
  .sc-order-group{display:flex;align-items:center;gap:5px;margin-top:5px}
  .sc-order-label{flex:none;width:58px;font-size:10.5px;letter-spacing:.6px;
    font-variant:small-caps;color:var(--ink-dim,#cbbd9c)}
  .sc-order-btns{display:flex;flex-wrap:wrap;gap:5px;flex:1;min-width:0}
  #selPanel.sc-panel .obtn{min-height:44px;padding:6px 9px;font-size:13px;
    flex:1 1 auto}
  #selPanel.sc-panel .form-dd{flex:1;min-width:0;margin-top:0}
  #selPanel.sc-panel .form-dd>span{display:none}
  #selPanel.sc-panel .form-dd select{min-height:44px}
  .sc-details{margin-top:9px;border-top:1px solid #4a3a1c;padding-top:7px;
    font-size:12.5px;line-height:1.5;color:var(--ink-dim,#cbbd9c)}
  .sc-details h4{margin:0 0 3px;font-size:12px;letter-spacing:1px;
    font-variant:small-caps;color:var(--brass,#c9a24b)}
  @media (max-width:760px){
    #selPanel.sc-panel{left:8px;right:74px;width:auto;max-width:none}
    #selPanel.sc-open{left:8px;right:74px;width:auto;max-width:none;
      max-height:calc(100dvh - var(--tray-h,218px) - 76px)}
    .sc-row{grid-template-columns:104px 1fr 58px}
    .sc-order-label{width:50px}
  }
  @media (orientation:landscape) and (pointer:coarse){
    /* Above the tray (220px beside-tray cap cramped header/tiles);
       short landscape heights scroll inside the panel box. */
    #selPanel.sc-panel{width:min(330px,calc(100vw - 150px));
      max-width:min(330px,calc(100vw - 150px));
      bottom:calc(var(--tray-h,168px) + 12px + env(safe-area-inset-bottom)
        + var(--vv-bottom,0px));
      max-height:calc(100dvh - var(--tray-h,168px) - 24px)}
    #selPanel.sc-open{width:min(350px,calc(100vw - 150px));
      max-width:min(350px,calc(100vw - 150px));
      max-height:calc(100dvh - var(--tray-h,168px) - 24px)}
  }`;
  document.head.appendChild(st);
}

export function statCardHTML(m: StatCardModel): string {
  const chev = '◆'.repeat(m.xpRank) + '◇'.repeat(Math.max(0, 8 - m.xpRank));
  const row = (r: StatRow) =>
    `<button type="button" class="sc-row" data-sc-key="${r.key}" ` +
    `data-sc-tip="${esc(r.tip)}" title="${esc(r.tip)}" ` +
    `aria-label="${esc(r.label)} ${esc(r.value)}. ${esc(r.tip)}">` +
    `<span class="sc-lab">${esc(r.label)}</span>` +
    `<span class="sc-bar"><i style="width:${Math.round(r.bar * 100)}%"></i></span>` +
    `<span class="sc-val">${esc(r.value)}</span></button>`;
  return `<section class="sc-card" data-sc-card="${esc(m.defKey)}" aria-label="Unit stat card: ${esc(m.name)}">
    <div class="sc-head"><div class="sc-name">${esc(m.name)}
      <div class="sc-class" data-sc-live="class">${esc(m.classLine)}${m.factionLabel ? ` - ${esc(m.factionLabel)}` : ''}</div></div>
      <div class="sc-points" title="Custom-battle points (data/points.ts unitValue)">${m.points} pts</div></div>
    <div class="sc-live">
      <div class="sc-live-row"><span data-sc-live="men">${esc(m.menText)}</span><span>Health ${Math.round(m.healthBar * 100)}%</span></div>
      <div class="sc-bar"><i data-sc-live="health" style="width:${Math.round(m.healthBar * 100)}%"></i></div>
      <div class="sc-live-row"><span data-sc-live="morale">${esc(m.moraleText)}</span></div>
      <div class="sc-bar sc-mo"><i data-sc-live="moraleBar" style="width:${Math.round(m.moraleBar * 100)}%"></i></div>
    </div>
    <div class="sc-record"><span data-sc-live="record">${esc(m.recordText)}</span>
      <span class="sc-chev" data-sc-live="chev" title="${esc(m.xpText)}">${chev}</span>
      <span data-sc-live="xp">${esc(m.xpText)}</span></div>
    <div class="sc-traits">${m.traits.map(t =>
      `<button type="button" class="sc-trait" data-sc-tip="${esc(t.tip)}" title="${esc(t.tip)}">${esc(t.label)}</button>`).join('')}</div>
    <div class="sc-tipbox" data-sc-tipbox role="status"></div>
    ${m.groups.map(g => `<div class="sc-group"><h4>${esc(g.title)}</h4>${g.rows.map(row).join('')}</div>`).join('')}
    <div class="sc-note">${esc(m.note)}</div>
    <div class="sc-foot">Tap any stat or trait for its raw sim inputs and formula. Values are rescalings of the actual simulation numbers - no separate stat block exists.</div>
  </section>`;
}

/** Tap-to-explain: rows/traits write their tooltip into the card's
 *  tip box (hover title also set for desktop; coarse pointers have
 *  no hover). Idempotent per root. */
export function bindStatCardTips(root: ParentNode): void {
  const card = (root as Element).querySelector?.('.sc-card, .sc-compact') || (root as Element);
  if (!card || (card as HTMLElement).dataset?.scBound) return;
  (card as HTMLElement).dataset.scBound = '1';
  card.addEventListener('click', (ev) => {
    const el = (ev.target as Element).closest?.('[data-sc-tip]') as HTMLElement | null;
    if (!el) return;
    const box = card.querySelector('[data-sc-tipbox]') as HTMLElement | null;
    if (!box) return;
    const text = el.dataset.scTip || '';
    const same = box.classList.contains('on') && box.textContent === text;
    box.textContent = same ? '' : text;
    box.classList.toggle('on', !same);
  });
}

/** Refresh only the live fields of an already-rendered card (hud
 *  diff tick): men/health/morale/record/XP/ammo row. No rebuild, so
 *  an open tip box or a resting finger is never orphaned. */
export function updateStatCardLive(root: ParentNode, defKey: string,
                                   opts: StatCardOpts): void {
  const card = (root as Element).querySelector?.('.sc-card') as HTMLElement | null;
  if (!card || card.dataset.scCard !== defKey) return;
  const m = statCardModel(defKey, opts);
  if (!m) return;
  const set = (k: string, v: string) => {
    const el = card.querySelector(`[data-sc-live="${k}"]`);
    if (el && el.textContent !== v) el.textContent = v;
  };
  set('men', m.menText); set('morale', m.moraleText);
  set('class', m.classLine + (m.factionLabel ? ` - ${m.factionLabel}` : ''));
  set('record', m.recordText); set('xp', m.xpText);
  set('chev', '◆'.repeat(m.xpRank) + '◇'.repeat(Math.max(0, 8 - m.xpRank)));
  const health = card.querySelector('[data-sc-live="health"]') as HTMLElement | null;
  if (health) health.style.width = `${Math.round(m.healthBar * 100)}%`;
  const mo = card.querySelector('[data-sc-live="moraleBar"]') as HTMLElement | null;
  if (mo) mo.style.width = `${Math.round(m.moraleBar * 100)}%`;
  const ammoRow = card.querySelector('[data-sc-key="ammo"] .sc-val');
  const ammo = m.groups.flatMap(g => g.rows).find(r => r.key === 'ammo');
  if (ammoRow && ammo && ammoRow.textContent !== ammo.value)
    ammoRow.textContent = ammo.value;
}

/** Compact selected-unit header (Ian: no duplicated Eager/holding/
 *  formation/melee wall). ONE line: name, men, morale, single state
 *  word; icon bars for health/morale/fatigue/ammo; a 4-tile stat
 *  grid (tap = formula tip). Formation lives only in its dropdown,
 *  melee/fire only in their toggles, everything else behind More. */
export function compactStatHTML(m: StatCardModel, stateWord: string,
                                extra = ''): string {
  const rows = m.groups.flatMap(g => g.rows);
  const get = (k: string) => rows.find(r => r.key === k);
  const tiles = [
    ['armour', '⛨', 'Armour'], ['meleeAttack', '⚔', 'Melee'],
    ['charge', '»', 'Charge'],
    get('range') ? ['range', '◎', 'Range']
      : get('bonusVsCav') ? ['bonusVsCav', '♞', 'vs Cav']
      : ['shield', '⛨', 'Shield'],
  ] as const;
  const barRow = (icon: string, label: string, frac: number,
                  val: string, cls: string, key: string) =>
    `<div class="sc-bar-row" title="${label}"><span aria-hidden="true">${icon}</span>` +
    `<span class="sc-bar ${cls}"><i data-sc-live="${key}Bar" style="width:${Math.round(clamp01(frac) * 100)}%"></i></span>` +
    `<b data-sc-live="${key}Val">${esc(val)}</b></div>`;
  return `<div class="sc-compact" data-sc-card="${esc(m.defKey)}">
    <div class="sc-compact-head">
      <span class="sc-compact-name">${esc(m.name)}${esc(extra)}</span>
      <span class="sc-compact-meta" data-sc-live="menMeta">${m.menAlive}/${m.menInitial}</span>
      <span class="sc-compact-meta" title="Morale">★ <span data-sc-live="moraleMeta">${Math.round(m.moraleNow)}</span></span>
      <span class="sc-state" data-sc-live="stateWord">${esc(stateWord)}</span>
    </div>
    <div class="sc-bars">
      ${barRow('♥', 'Health (men alive)', m.healthBar, `${Math.round(m.healthBar * 100)}%`, '', 'health')}
      ${barRow('★', 'Morale', m.moraleBar, String(Math.round(m.moraleNow)), 'sc-mo', 'morale')}
      ${barRow('≋', 'Fatigue', m.fatigue / 100, String(Math.round(m.fatigue)), 'sc-fat', 'fatigue')}
      ${m.ammoNow !== null
        ? barRow('▦', 'Ammo', m.ammoNow / Math.max(1, m.ammoMax || 1),
            `${Math.ceil(m.ammoNow)}/${m.ammoMax}`, 'sc-ammo', 'ammo')
        : barRow('◆', 'XP rank (kills-derived, display only)', m.xpRank / 8,
            `◆${m.xpRank}`, 'sc-mo', 'xp')}
    </div>
    <div class="sc-grid">${tiles.map(([k, icon, label]) => {
      const r = get(k)!;
      return `<button type="button" class="sc-tile" data-sc-key="${k}" ` +
        `data-sc-tip="${esc(r.tip)}" title="${esc(r.label)}: ${esc(r.tip)}" ` +
        `aria-label="${esc(r.label)} ${esc(r.value)}">` +
        `<span class="sc-tile-v">${icon} ${esc(r.value)}</span>` +
        `<span class="sc-tile-l">${label}</span></button>`;
    }).join('')}</div>
    <div class="sc-tipbox" data-sc-tipbox role="status"></div>
  </div>`;
}

/** Refresh compact header/bars in place (hud diff tick). */
export function updateCompactLive(root: ParentNode, defKey: string,
                                  opts: StatCardOpts, stateWord: string,
                                  extra = ''): void {
  const card = (root as Element).querySelector?.('.sc-compact') as HTMLElement | null;
  if (!card || card.dataset.scCard !== defKey) return;
  const m = statCardModel(defKey, opts);
  if (!m) return;
  const set = (k: string, v: string) => {
    const el = card.querySelector(`[data-sc-live="${k}"]`);
    if (el && el.textContent !== v) el.textContent = v;
  };
  const bar = (k: string, frac: number) => {
    const el = card.querySelector(`[data-sc-live="${k}Bar"]`) as HTMLElement | null;
    if (el) el.style.width = `${Math.round(clamp01(frac) * 100)}%`;
  };
  set('menMeta', `${m.menAlive}/${m.menInitial}`);
  set('moraleMeta', String(Math.round(m.moraleNow)));
  set('stateWord', stateWord);
  set('healthVal', `${Math.round(m.healthBar * 100)}%`); bar('health', m.healthBar);
  set('moraleVal', String(Math.round(m.moraleNow))); bar('morale', m.moraleBar);
  set('fatigueVal', String(Math.round(m.fatigue))); bar('fatigue', m.fatigue / 100);
  if (m.ammoNow !== null) {
    set('ammoVal', `${Math.ceil(m.ammoNow)}/${m.ammoMax}`);
    bar('ammo', m.ammoNow / Math.max(1, m.ammoMax || 1));
  } else {
    set('xpVal', `◆${m.xpRank}`); bar('xp', m.xpRank / 8);
  }
  void extra;
}

export function closeStatCard(): void {
  document.getElementById('scOverlay')?.remove();
  document.removeEventListener('keydown', scEsc, true);
}
function scEsc(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') { ev.stopPropagation(); closeStatCard(); }
}

/** Full card as a modal sheet (briefing / builder / arena). */
export function openStatCard(defKey: string, opts: StatCardOpts = {}): boolean {
  const m = statCardModel(defKey, opts);
  if (!m || typeof document === 'undefined') return false;
  ensureStatCardStyles();
  closeStatCard();
  const ov = document.createElement('div');
  ov.id = 'scOverlay';
  ov.innerHTML = `<div class="sc-sheet" role="dialog" aria-modal="true" aria-label="Unit stat card">
    <button type="button" class="sc-close" aria-label="Close stat card">&#10005;</button>
    ${statCardHTML(m)}</div>`;
  ov.addEventListener('click', (ev) => {
    if (ev.target === ov || (ev.target as Element).closest('.sc-close'))
      closeStatCard();
  });
  document.body.appendChild(ov);
  bindStatCardTips(ov);
  document.addEventListener('keydown', scEsc, true);
  (ov.querySelector('.sc-close') as HTMLElement)?.focus?.();
  return true;
}

/** "Stats" button opening the card; optsFn evaluated at tap time so
 *  builder/arena selections stay current. */
export function statCardButton(defKey: string | (() => string),
                               optsFn: () => StatCardOpts = () => ({}),
                               label = 'Stats'): HTMLButtonElement {
  ensureStatCardStyles();
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'sc-open-btn';
  b.textContent = label;
  b.title = 'Full unit stat card (derived from the actual sim numbers)';
  b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openStatCard(typeof defKey === 'function' ? defKey() : defKey, optsFn());
  });
  return b;
}

/** Briefing roster: every distinct unit type on both sides as a
 *  tappable chip (count x name, men, points) opening its card.
 *  Inserted after the deployment-map note; rebuilt per briefing. */
export function renderBriefingRoster(
  sc: ScenarioDef,
  traitsForSide: (side: 'a' | 'b') => { label: string; detail: string }[],
  modsForSide: (side: 'a' | 'b') => Record<string, number> = () => ({}),
): void {
  if (typeof document === 'undefined') return;
  ensureStatCardStyles();
  document.getElementById('scRoster')?.remove();
  const anchor = document.getElementById('briefMapNote');
  if (!anchor) return;
  const wrap = document.createElement('div');
  wrap.id = 'scRoster';
  wrap.className = 'sc-roster';
  const h = document.createElement('h3');
  h.textContent = 'Unit stat cards - tap a unit type';
  wrap.appendChild(h);
  for (const side of ['a', 'b'] as const) {
    const counts = new Map<string, number>();
    for (const s of sc.units) if (s.side === side)
      counts.set(s.def, (counts.get(s.def) || 0) + 1);
    const label = side === 'a' ? sc.factionA : sc.factionB;
    const sub = document.createElement('div');
    sub.className = 'brief-note';
    sub.textContent = label;
    const chips = document.createElement('div');
    chips.className = 'sc-chips';
    for (const [defKey, n] of counts) {
      const def = UNITS[defKey];
      if (!def) continue;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'sc-chip';
      chip.dataset.def = defKey;
      chip.textContent = `${n} x ${def.name} - ${def.men} men - ${unitValue(def)} pts`;
      chip.addEventListener('click', () => openStatCard(defKey, {
        factionLabel: label,
        factionTraits: traitsForSide(side),
        mods: modsForSide(side),
        menNote: 'authored size; troops-per-unit and spawn scale multiply',
      }));
      chips.appendChild(chip);
    }
    wrap.append(sub, chips);
  }
  anchor.after(wrap);
}
