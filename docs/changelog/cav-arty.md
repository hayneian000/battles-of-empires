## agent/cav-arty - cavalry overruns exposed guns, canister and support infantry check it

Ian (Dec 24 2026): cavalry stronger vs artillery. Arena-tuned;
combat/ai/artillery behavior only, no data/stat changes (tuning lane
parallel), no publish.

### What was wrong (before, 64ebda3)

- Charge impact treated a 26-man crew as a 3-rank formed body:
  casualties capped at 30% (7.8 men) at every angle, frontal shock
  34 (morale 72 -> 38, crew stands), even a rear charge left morale
  at 20, above the rout floor. Crew then ground on serving the guns;
  nothing silenced or captured a battery short of killing every man.
- AI guns fired round shot at closing cavalry and were overrun
  during the 38 s reload; canister mode only switched inside 101 m,
  by which time the load was already spent.
- Guns fired at targets on any bearing (no traverse/facing gate),
  including point-blank canister into a rear charge.

### Model (pure reads in src/ballistics.ts, glue combat.ts/ai.ts)

- `chargeImpact` crew terms: no dressed depth, casualty cap
  55/65/75% front/flank/rear, shock cap 58/66/74, crew sidearms
  barely cost horse; a just-fired canister discharge still blunts
  impact and is where frontal cavalry pays. Weak/short-runup
  charges still fail to break a steady crew. Formed-foot numbers
  unchanged (pinned in tests).
- Support infantry is the counter: `artillerySupportStrength`
  (formed foot beside the guns, square full cover, routing/distant/
  mounted friends no cover) scales impact casualties/shock/cap,
  raises cavalry cost, suppresses abandonment and capture, and
  steadies the crew in the grind (`gunCrewMeleeFactor`, morale
  drain while horse is among the guns).
- Crew abandonment at impact (`crewAbandonRead`): unprotected crew
  breaks off the guns, toast names it; protected crew stands.
- Silenced/captured (`gunsSilencedRead`, `gunCaptureRead`, gun
  state in combat.ts): crew driven off / too few left / horse among
  the guns / captured all stop fire whatever the reload clock says
  (hold reason in HUD); horse left unopposed on an abandoned,
  unsupported battery captures/spikes it in 18 s. A rallied crew
  re-mans uncaptured guns.
- Canister discipline (`canisterDiscipline`, AI crews only; player
  ammunition stays manual): save the load when cavalry closing
  inside the reload window would forfeit canister, traverse onto
  the horse, fire inside 0.85x canister range. Parked cavalry does
  not own the ammo choice.
- Traverse is physical: battery turn 0.4 -> 0.14 rad/s
  (behavior.ts/movement.ts), facing gate 0.65 rad in fire control
  with `traversing guns` hold reason. Rear charges get no canister
  answer; close flank charges mostly none; frontal canister is
  unaffected.
- AI: flank cavalry scores exposed guns +130 but protected guns
  130 - 165*support (a trap, not a prize); hold/defend melee foot
  beside a threatened battery interposes at 64 m instead of 46 m
  (missile support already volleys and squares).

### Evidence

- tests/cav-arty.test.mjs (10 tests): frontal/flank/rear crew
  impact, canister blunting, weak charge, protected vs exposed,
  discipline ranges/traverse, silenced/capture, grind factors,
  formed-foot regression pin, combat/ai wiring + player-ammo
  manual gate.
- Arena before/after (charge lab, 36 hussars vs 26-man 12-pounder
  crew, seeds 11/22/33, means; crew/cav loss %):
  - front 160 m, guns firing: crew loss at contact 29.5 -> 34.6,
    end 44.9 -> 50.0 (13 men left), rout 12.7 s after contact ->
    0.3 s; cavalry loss 7.4 -> 26.9 - the held canister discharge
    at 92 m is the frontal price (before: round shot at 113 m).
  - front 160 m, guns silent: crew end loss 43.6 -> 56.4,
    rout 13.5 s -> 0.4 s after contact, cavalry loss 6.5 -> 0.
  - flank 120 m: crew end loss 28.2 -> 55.1 (18.7 -> 11.7 men,
    end morale 24.4 -> 7.4), shots 1.0 -> 0.7 (traverse mostly
    too slow; two seeds still got a late canister off at ~35 m),
    cavalry loss 6.5 -> 10.2.
  - rear 120 m: crew end loss 29.5 -> 67.9 (18.3 -> 8.3 men,
    end morale 24.8 -> 0.6), shots 1.0 -> 0, cavalry loss
    5.6 -> 0. Devastating, as ordered.
  - Seeded pure impact (300 seeds/cell, combat variance):
    front/flank/rear exposed crew loss 55/65/75%, abandon 100%;
    front after canister fired 32% crew / 7.3% cav, still breaks;
    front protected (support 0.89) 23.6% crew / 8.8% cav, no
    abandon; flank protected 39.1% crew, no abandon.
- Gate: tsc --noEmit clean; check-imports report-only (ballistics
  now 1132 lines, over the 1000 size warn - integrator may split);
  check-ownership OK; full suite 515/516 pass, sole failure
  perf-path-queue bake ceiling (1010 ms vs ceiling) which fails
  identically on unmodified 64ebda3 under parallel-lane load -
  load flake, not this lane. Vite build clean.

### Gaps / not done

- Protected-guns cell is pure-model + AI-scoring evidence only; the
  1v1 charge lab has no third unit for a live support-infantry
  arena cell. Integrator may want a custom-battle observer check
  that protected batteries survive flank cavalry in situ.
- Capture is a timer + toast + permanent silence; no visual
  spiking/captured-gun state change (render/art not owned here),
  and captured guns cannot be turned by the captors.
- Crew abandonment routes the crew unit; men do not individually
  flee to the support square and re-man from there - rally and
  return is the existing rout/rally path.
- Observer/balance re-run owed before merge: traverse slowing and
  canister discipline change AI gun output in every gunpowder
  battle (custom, Plevna, Calugareni/Targoviste bombards have no
  canister but do traverse slower).
