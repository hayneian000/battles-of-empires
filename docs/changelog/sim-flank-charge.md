## agent/sim-flank-charge - BOE-060: flank charge disorders the formation

- Charge shock was transient: cavalry burst through a flank, contact
  ended, morale recovered. Lab: flank morale 88 -> 45 at +15s, routs
  0/3 vs steady+general; rear also 0/3.
- Flank/rear impact now disorders the regiment for a redress window
  (`chargeDisorder` in ballistics, noted in combat, read by morale):
  morale target drops while files are rolled up, scaled by impact
  casualties, fading as the formation dresses. General aura still
  applies on top. Square/braced faces do not disorder; frontal impact
  barely does. Loose-order troops take far less (no dressed ranks to
  roll up); casualties and shock still land in full.
- Ian's revision: no quality/discipline field; starting morale is the
  dial, and the line/light gap widened a little. Line infantry morale
  74 -> 80 and light 72 -> 70 (both colours; 10-point gap,
  grenadiers 84). Line 82/light 72 was clearer in the lab but the
  scorer's idle/balance parts fell on the same seeds, so both
  shifted down keeping the gap. Uniform
  disorder penalty tuned so morale level decides; disorder builds
  over ~6s (full-strength line lasts ~7s after flank contact, not
  ~2s), prices the approach angle (wheeling to face a flank charge
  still disorders - at normal sizes small regiments turned out of
  the flank entirely), and scales up against smaller regiments.
  A second charge never cancels disorder from the first: each hit
  keeps its own build-up/hold/fade curve and the penalty is the max
  over live hits, so an equal/stronger follow-up cannot restart the
  build-up from zero (27 -> 0 bug, review Dec 30). Size scaling is
  foot-only; cavalry regiments are small by design and took 40.6
  against the 28 cap. Lab,
  general folded in, seeds 11/22/33/44: 60v120 flank light routs
  4/4, line 3/4, grenadiers 1/4, rear line 4/4; normal sizes 36 cav
  vs lineInfBlue flank 64 holds 0/4 (morale15 41), flank
  half-strength 32 routs 4/4, rear 64 routs 4/4. Front holds,
  square cavalry loses heavily.
- Data snapshot units hash regenerated (deliberate data change).
- New `tests/flank-charge-disorder.test.mjs` and in-game
  `tests/flank-charge-lab.test.mjs` (real charge via startChargeLab).
