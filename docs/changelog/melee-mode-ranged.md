## agent/melee-mode-ranged - melee mode for all ranged troops: mixed panel, card badge, fire suppression

Fixes the lane-G findings (toggle keyed to selected[0], multi-select
hiding it, mixed state unlabelled, toggling hitting artillery/melee
troops, no persistent card indicator, ambiguous Melee/Fire label,
fire-at-will only suppressed on a melee order, artillery unexplained
and M misleading on guns).

- Semantics: melee mode is a stance for missile troops only - every
  ranged def (line, grenadier, rifle, Janissary, archer, dragoon,
  horse archers, handgunners, crossbowmen, pilum/javelin troops).
  Pure core in hud.ts (isMeleeModeEligible / meleeModeSummary /
  meleeModeLabel / meleeModeBadge / attackOrderIsMelee /
  meleeModeSuppressesFire), extracted and exercised by
  tests/melee-mode.test.mjs over the whole UNITS table.
- Panel: controls derive from the whole selection, never
  selected[0] - a gun or melee unit picked first no longer hides the
  ranged controls. Label is unambiguous: "⚔ Melee mode: ON",
  "OFF (fire mode)", "MIXED (1/3 on)" with counts; a stance line in
  the stats names the exclusion ("2 selected unit(s) unaffected
  (artillery/melee troops)"). Mixed toggle unifies ON first, then
  OFF. Fire-at-will / auto-retreat / fire drill / canister got the
  same scoped mixed semantics instead of keying off list[0].
- Artillery excluded and explained: panel always shows the button;
  with no ranged unit selected it reads "Melee mode: n/a
  (artillery)" / "(melee troops)", tooltip + click/M toast explain,
  and nothing changes - guns are never flagged or ordered to charge
  (the old toggle turned a gun's attack order into melee). V charge
  likewise excludes artillery with a toast.
- Cards: persistent orange "⚔ MELEE MODE" badge under the name
  whenever ON, independent of the morale/activity read (marching /
  wavering / in-melee used to hide the tell); sig-diffed, tooltip
  updated. State word is "Melee mode - no fire" and outranks every
  firing word.
- Behaviour: fire-at-will is suppressed while melee mode is ON in
  every order (idle, moving, attack, square faces), not just a melee
  order; reload keeps ticking so OFF resumes fire at once. Attack
  order in melee mode is a bayonet charge: closes to contact
  (movement stopAt 4.5m), auto-runs inside 34m, never stops in range
  to shoot; toggling ON/OFF retargets a live attack order at once.
  Aim pose/render aiming also respect the stance. Dragoons still
  start ON (now visibly badged and genuinely not shooting until
  toggled OFF - including AI dragoons, a small balance shift to
  watch in the next observer table); all other ranged start OFF.
- Help text rewritten for the stance, mixed semantics and the
  artillery exclusion.
- QA: tests/melee-mode.test.mjs (6 tests: every ranged def label/
  badge/attack/suppression, every artillery def inert, mixed
  counts/scope, combat + wiring contracts). Seeded browser QA
  scripts/qa-melee-mode.mjs (custom seed 20261223 + Calugareni
  Janissaries, Agincourt longbowmen, Plevna rifles; desktop +
  iPhone mixed panel, artillery M no-op, idle suppression/resume,
  bayonet close) - screenshots/results in
  ~/workspace/empire-qa-artifacts/melee-mode-ranged/.
- Debug (additive): unitModes gains defKey/missile/artillery/
  fireAtWill/ammo/engaged; selectUnits(indices) + orderButton(act)
  probes for mixed-selection QA.
