## agent/ai-objective-fix - escape/raid objective root causes, objective-commit for checkWithdraw/capture

Recovery: original agent killed by VM restart with the lane uncommitted
(ai.ts, objectives.ts, types.ts, posada/targoviste data, 3 test files,
new tests/ai-objective.test.mjs). Finisher committed it as WIP `dab95ed`,
verified the diff against balance2's documented bugs and
specs-romanian-early.md, kept the design, completed two half-done
pieces the first observer pass exposed (below), and observer-verified.

Root causes and fixes:
- Posada escape: objectives checked `genB.z < -150` strict while escape
  AI ordered the king TO objective z and arrival tolerance stopped him
  ~2m short intact; army-rout adjudication stole the escape. Fix:
  exit-zone semantics in objectives.ts (`exitReached`: corridor
  half-width r around x, line crossed with 2m stop margin; radius-from-
  centre alone is not out, the exit block stands inside the zone edge),
  escape AI drives THROUGH the exit (dest 34m past the line), generic
  collapse adjudication moved after the objective switch so a king at
  the exit wins that tick, king marches at column pace until 85m from
  the exit then runs the breakout (sprinting from spawn was the 36-38s
  king-out). Data workaround reverted: objective back to spec
  (0,-150) r=26 from -158.
- Targoviste raid: raid AI ordered exit south z=+168 through the camp
  while objectives checked Vlad out north z<-152; raiders milled and
  won at dawn. Fix: exit defined once in objective data
  (exitX/exitZ/exitR = 0/-152/120, new ObjectiveDef fields, flipNS
  mirrors exitZ), AI exit vector derived from it, Gales second force
  tagged `exitSouth` presses only to the camp south edge while alarm
  is low and retires south (spec: hesitant, failed to press, never
  crosses the camp). Camp mass restored toward historical: janissary
  .58->.87, foot .76->1.14, sipahi .7->1.05, pickets .85->1.28;
  camp:raiders 1.06 -> ~1.57, test floor back to 1.5.
- Found by finisher observer pass 1 (recovered work as-is): raid
  leaving on alarm>78 ordered Vlad out at 22-23s with score 0, a
  failed raid (Ottoman win seeds 1-2). Alarm saturates within ~15s of
  first contact (melee +7/s, volleys +3, artillery +14) long before
  raiders reach the tents; the south-exit bug had masked this by
  forcing raiders through the camp. Fix: `raidLeaving` is
  objective-aware (tent struck, or raidScore at the 2.2 win threshold,
  or 170s deadline under full alarm) and raiders press to the
  grand-tent area (objective x/z) instead of stopping at the guard
  line z=-88, where proximity burning never struck a tent.
- Calugareni/Sarmizegetusa non-resolution: anti-stall (50s/110s
  zero-casualty) cannot resolve either - trickle casualties reset the
  clock, and checkWithdraw phase 2 (withdraw) was announced but no AI
  plan executed it. Fix: objective-commit escalation in ai.ts -
  checkWithdraw phase>=2 orders side a to withdraw through the exit
  line (drive-through dests, spread x), capture/captureHold assault
  commits at level-2 pressure from 420s (generals/artillery exempt).
  Finisher pass 1 also showed the recovered withdrawn count used the
  objective r=40 as a corridor, leaving Kiraly's NW reserve (204 men,
  x=-150/-112) uncounted and Calugareni still adjudicating at 780s;
  withdrawn is now a line crossing anywhere (original z<-128
  semantics + stop margin), r=40 is the marker radius.

Tests: tests/ai-objective.test.mjs (8 tests, pure cores extracted as
run + static wiring contracts): exit-zone trigger incl. 2m stop-short
and zone-edge-not-out, drive-through dest, escape pace, raid exit
vector vs objective side (incl. Gales tag, flipNS exitZ), raid-leaving
objective-awareness, withdrawn line semantics, objective-commit
synthetic stall, adjudication ordering. Red-green verified: strict
line margin and hardcoded-south raid exit each fail exactly their
test, restore passes. Posada objective pin back to spec [0,-150,26];
Targoviste ratio pin floor 1.0 -> 1.5; data snapshot regenerated.

Observer (scripts/qa-observer-games.mjs, OBS_SHOTS=0, cap 900, seeds
1-3; JSON in ~/workspace/empire-qa-artifacts/aifix/obs*.json).
Balance2 -> recovered-work pass (obs1) -> final (obs2):
- Posada Hungary (king out): balance2 3/3 at 36-38s -> 3/3 at
  47/52/54s, column casualties 98/133/130 (was 78-102). Real escape
  through the spec exit zone, column wrecked paying for it. (obs1;
  no later change touches Posada, determinism re-run identical.)
- Targoviste Wallachia: balance2 2/3 at dawn 660s, stalls 140-290s
  -> recovered-work pass Ottoman 3/3 at 22-23s (alarm-alone leaving,
  above) -> final Wallachia 3/3 at 38/68/39s, sultan's tent struck
  all seeds, Vlad out north, zero casualty stalls, raider casualties
  29/84/31 against the restored camp. (obs4.)
- Calugareni Wallachia: balance2 2/3, all three 780s adjudication
  -> 3/3: 780s adjudication / 456s / 500s, seeds 2-3 resolving by
  executed withdrawal. Seed1 still adjudicates: engaged rearguard
  (boyar/Cocea cavalry engaged 230-260s) pinned by pursuit never
  gets 50% of initial men across the line; running the foot retire
  flipped seed1 to Ottoman 778s (rout episodes 13->17) and was
  reverted. (obs4.)
- Sarmizegetusa Rome: balance2 2/3 + seed3 unresolved at 900 cap
  (323v343) -> 3/3 at 206/351/884s. Seed3 resolves before nightfall
  adjudication but is a grind: capture-commit from 420s forces the
  assault, yet the holder test (aIn>45 and >1.6x bIn for 18s) is
  contested in the zone for minutes and Dacian wall archers sit
  stuck 90-620s. (obs1; no later change touches Sarmizegetusa.)
- Cross-battle check, Plevna Romanian (captureHold, deadline assault
  scoped out): 3/3 at 188/530/206s vs balance2 178/538/206s. (obs4.)
  With captureHold commit included, Plevna seed1 ran 490s (obs2,
  partial) - another reason it is scoped to capture only.

GAPS.md lines for the integrator (fragment convention: agents do not
edit GAPS.md directly): in the Balance bullet, replace "Still open:
Calugareni 780s adjudication all seeds, Sarmizegetusa seed3 unresolved
at 900 cap, timer/adjudication seeds at Hastings/Crecy/Vaslui,
Targoviste dawn wins with 140-290s stalls. Engine bugs found, not
masked: Posada escape strict z<-150 vs arrival stop at -148 (data
objective -158 workaround); Targoviste raid AI exits south z=+168
while objective checks Vlad north z<-152 (camp:raiders ratio 1.06 is
the data cost)." with the ai-objective-fix outcome: "Posada/Targoviste engine bugs fixed
(ai-objective-fix): exit-zone semantics + drive-through, raid exit
from objective data, camp:raiders back to ~1.57, Posada king out
47-54s, Targoviste raid resolves 38-68s tent-struck. Calugareni
withdraw executed (456/500s seeds 2-3, seed1 still 780 adjudication,
rearguard pinned); Sarmizegetusa resolves 3/3 but seed3 grinds to
884s. Timer/adjudication seeds remain at Hastings/Crecy/Vaslui/
Calugareni-seed1. n=3 chaos-sensitive; larger n owed."

Remaining gaps, honest:
- Targoviste raid now resolves fast (38-68s): proximity tent burning
  plus cavalry speed beats the restored camp mass before wake
  thresholds matter. Correct shape, short clock; slowing it is
  balance work, not done here.
- Calugareni seed1 adjudication and Sarmizegetusa seed3 884s grind
  remain (above). Anti-stall diagnosis: the 50s/110s zero-casualty
  clock is reset by trickle casualties in both, and neither battle's
  objective was being executed by AI (withdraw phase unexecuted;
  capture assault uncommitted) - objective-commit fixes the class,
  not every seed.
- Capture-commit applies to capture only; a future captureHold
  non-resolver would need its own evidence (Plevna seed1 evidence
  says deadline assault hurts there).
- Player-side raid/escape/withdraw orders are untouched (aiControlled
  guard); player Targoviste alarm pacing is unchanged and still
  saturates ~15s after contact - the meter is a clock that starts
  at first melee, worth a look in a balance lane.
