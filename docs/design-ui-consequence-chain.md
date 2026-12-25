# Consequence chain: surviving regiments (lane S)

## Shipped in this lane (lightweight)

Results now compute, per side, kills credited, losses, regiments
surviving, deadliest / hardest-hit regiment, a turning point (from an
always-on results journal reusing the observer event diff), and an
"Aftermath ledger" line naming the regiments that would march on and
those that would need rebuilding. The player's ledger is saved to
`localStorage` (`boe-consequence-ledger`: scenario, faction, won,
kills/losses, surviving regiments with men left, destroyed list,
turning point) and surfaced on the menu under Historical battles.

That closes the visible chain battle -> aftermath -> menu with no
contract change: hud.ts owns results, menu.ts owns the menu, both
already read localStorage for progress/settings.

## Not shipped: strength carrying into the next battle

Making surviving regiments actually start the next battle depleted
(or veteran) needs contracts this lane does not own:

- battle setup (`src/battle.ts` startBattle / `src/units.ts`
  createUnits): a hook to scale a named unit's starting men, morale
  or a veterancy bonus after creation, before deployment.
- A matching rule: which ledger applies to which scenario/side
  (same faction next chronological battle? rematch? custom?), and an
  explicit player opt-in on the briefing ("Carry over: 1st Line
  42/50") so historical deployments stay honest by default.
- Determinism: observer same-seed and QA probes must ignore or
  record the carry-over, or replays silently diverge.
- Balance: depleted winners snowball losses; a veteran bonus
  (+morale/accuracy capped, e.g. +5 morale at 3+ kills per man left)
  plus partial replenishment (recover half the losses between
  battles, destroyed regiments return at 50% as "rebuilt") is the
  usual campaign compromise.

Proposal: integrator adds an optional `carryOver` parameter to
startBattle (list of {unitName, menFrac, veteran}) applied in
createUnits; hud/menu then pass the saved ledger when the player
ticks the briefing opt-in. Until that contract exists, the ledger
is record and flavour only, and the UI says so ("would march on",
"saved on this device") rather than implying a mechanical effect.
