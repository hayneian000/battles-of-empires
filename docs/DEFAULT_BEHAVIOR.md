# Default behavior matrix (player units, no orders)

What a player unit does when left alone, so the player commands the
battle instead of babysitting every card. Pure decision core:
`src/behavior.ts` (`defaultBehavior`); glue that reads the field and
issues orders: `updatePlayerDefaultBehavior` in `src/ai.ts`, run in
the AI phase of `stepSim` (tick order unchanged). **AI-controlled
units never pass through this** — enemy plans and AI-vs-AI observer
balance are untouched.

Precedence, always: routing/destroyed/asleep → hands off. Explicit
move/attack/melee order → hands off (the player's order wins, pulling
out of melee stays possible). Only an idle unit with no destination
gets a default.

## Manual boundary (never automated)

- **Formation** — dropdown only. Default behavior never forms square,
  loose, or anything else; the advisor may suggest. (AI units still
  auto-square etc. under their plans; that is enemy doctrine.)
- **Artillery ammunition** — round/canister button only. Guns pick
  targets and traverse; the player picks the shell. Advisor suggests
  canister inside canister range.
- Fire drill (volley/platoon), run/walk, melee-vs-fire mode: player
  toggles, persisted per unit, never flipped by a default.

## Matrix

| Situation (idle, no order) | Default | State word (icon) | Toggle |
|---|---|---|---|
| Ranged, enemy in range + fire arc (≤66°) | Return fire at will; smoke weapons hold volley to 82% range | ◎ Return fire / Firing! / Reloading / Holding volley | Fire at will ON/OFF (hold fire) |
| Ranged, enemy in range on flank/rear (outside 66° firing arc) | **Hold anchor/facing/slots, no fire** — FAW never twists the formation to face its target; men aim individually only inside the arc. Turning to answer is an explicit attack/move order | ✋ Holding fire - out of arc | attack order |
| Ranged braced (square/shieldwall/…) | Hold facing; square faces fire independently | ◆ Braced | formation (manual) |
| Ranged, hold fire set | Stand silent | ✋ Holding fire | Fire at will |
| Ranged, out of ammo | Hold ground as melee troops | Out of ammo | melee mode / orders |
| Loose missile foot, melee threat closing (cavalry <48m, foot <30m) | Fall back 34m away, face threat, keep firing; 6s cooldown between retreats | ↩ Falling back, then ◎ Skirmishing | Skirmish retreat ON/OFF (default ON, loose only) |
| Line missile foot, same threat | Stand and return fire — a line never breaks itself | ◎ Return fire | form loose (manual) to opt into retreat |
| Melee, guard stance (default) | Hold anchor; fight contact; face a closing flank threat (<46m closing, <26m any); **no pursuit**, routers ignored | ◆ Guarding / ⚔ In melee | Stance: Guard/Chase |
| Melee, chase stance | Auto-attack nearest enemy ≤72m, pursue it (incl. if it routs); generals exempt | ➤ Chase stance / ➤ Chasing X / ⚔ Charging | Stance: Guard/Chase |
| Ordered melee attack (any stance) | Chase target until destroyed/escaped; auto-charge in range (no Charge button) | ➤ Chasing X → ⚔ Charging → ⚔ In melee | new order / Halt |
| Artillery, target in range + traverse arc (≤37° off battery facing) | Auto-target best visible enemy (men/square/exposure score, dead ground skipped), guns traverse on their trails inside the arc only, fire when settled. Outside the arc: hold, battery facing kept; explicit attack order re-lays the battery | ◎ Engaging X / ◎ Firing at X / ✋ Holding fire - out of arc | Fire at will; ammo manual |
| Artillery, no target / hold fire / dry | Wait loaded, silent | ◆ No target in range / ✋ Holding fire / Out of ammo | — |
| Wavering/routing/hidden/asleep | Morale words outrank behavior words | Wavering / Broken / Hidden / Asleep | — |

Notes and honest limits:

- Skirmish retreat **buys time** (roughly doubles time-to-contact vs
  standing in the seeded kite test); foot cannot outrun cavalry
  forever. It retreats directly away from the threat — screening
  toward your own line is still the player's positioning call.
- Guard facing overwrites a drag-set facing when a threat closes on
  the flank: meeting the charge frontally beats keeping the parade
  facing. Braced formations are exempt (facing locked). This is
  melee guard only - ranged FAW never turns the formation (above);
  AI plan shooters likewise attack by explicit order (bounded turn),
  never a facing snap, and AI guns re-lay by explicit in-place order.
- Return-fire target choice is `updateFire`'s existing nearest-enemy
  pick; artillery target choice is `combat.pickArtilleryTarget`,
  shared verbatim between firing, traverse, and the HUD word, so the
  panel never names a target the guns are not engaging.
- Chase stance chains: after its target dies it may pick the next
  enemy inside the 72m leash from its new position. Guard is the
  default precisely so this never happens unasked.
- Stance is behavior-owned state (WeakMap in `behavior.ts`), not a
  `core.ts` Unit field; a new battle resets every unit to guard.

## Visibility

Selected panel: behavior line under the morale read — icon + state
word + governing toggles (`◆ Guarding · stance: guard · formation:
Line (manual)`). Unit cards: `Steady · ◆ Guarding` etc. Toggles:
Stance (compact row for melee units, expanded for missile units),
Skirmish retreat (compact row, missile foot), Fire at will, Melee/
Fire mode, formation dropdown, ammo button — all diff-updated in
place like the rest of the panel.

## Tests

`tests/default-behavior.test.mjs`: seeded 20Hz scenario simulations
of the decision core (FAW flank hold, guard facing/no-chase,
skirmish kite vs cavalry, chase leash, artillery words, manual
boundary) + static wiring contracts for ai/combat/hud glue.
`tests/faw-arc.test.mjs`: FAW heading/footprint-unchanged regression
vs explicit-attack turn, bounded artillery traverse, arc gates.
