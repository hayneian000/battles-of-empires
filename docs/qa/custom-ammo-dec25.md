# Custom battle ammo stall: measurement and proposal (Dec 25)

20 custom AI-vs-AI games, seeds 1-20, commander active both sides.
Redcoats (a) 15, Bluecoats (b) 5. Median 503s (8.4 min), range
318-720s. Cutoff 720s: 3/20. Casualties median 289/341. Stuck
units 3 total. No NaN/errors.

## Ammo
Infantry units tracked: 300 (line/grenadier/light/rifle, both sides).
Start ammo 16 volleys.
- Ran fully dry: 24/300 (8%). Dry time median 480s.
- Hit low (<=25%, <=4 left): 150/300 (50%). Low time median 420s.
- Ended with <=1 volley: 100/300 (33%).
- Side a: dry 19/160, low 92/160. Side b: dry 5/140, low 58/140.
  The winning side shoots itself dry more; it is not losing for
  lack of ammo, it is stalling after winning the firefight.
- Artillery (40 rounds) never ran dry. Dragoons barely fired.

Dry is not way too quick: median dry at 8 min, only 8% dry at all.
The stall is the long tail: half the infantry is low by 7 min,
casualties/min falls from about 80/min (minutes 0-5) to 58-60
(min 6-7), 41-56 (min 8-10), 29 (min 11). Battles that reach
720s do so with both armies shot to pieces and low on ammo,
neither able to finish the other.

Casualties/min median by minute: 79.5, 63, 84.5, 85, 80.5, 73,
58, 60.5, 41, 56, 45.5, 29.

## Proposal (Ian decision Dec 25)
Primary: commander orders bayonet charge / melee when ammo runs
out. Commander agent owns commander files; spec for them:
- Trigger per unit: ammo <=1 volley (not 0; endAmmo=1 is the
  common stall state, 76/300 ended exactly there) AND unit not
  routing, men >= 40% of start, morale not wavering.
- Target: nearest known enemy infantry/artillery within 160m,
  prefer units also low/dry or already engaged; no charge into
  formed cavalry front, no charge uphill into guns with canister
  unspent if avoidable.
- Army condition: only when at least half the line is low/dry or
  battle time > 420s, so early single-unit dry does not suicide.
- Keep one formed reserve uncommitted if available. Artillery
  keeps firing; cavalry covers flanks / pursues routers.
- Player side: same rule only via advisor one-tap, never auto,
  formation/artillery stay manual per Ian boundary.
Expected: converts 720s cutoff tail into a melee decision inside
5-10 min, target cutoff <1/20. Risk: charges into steady lines
die; morale/men gates above are the guard.

Secondary options compared:
a. More rounds/man (16 -> 24): dry median moves past battle end,
   but firefight gets bloodier/longer; median already 503s, this
   pushes toward cutoff, not away. Only if dry were way too
   quick; measurement says it is not. Reject as primary.
b. Slower long-range fire (hold volleys beyond ~100m to half
   rate): preserves ammo for effective range, likely fewer
   wasted long shots, may shorten decision. Cheap, no commander
   edit. Good complement, test after melee-on-empty.
c. Low-ammo morale penalty: forces rout/decision, but artificial;
   punishes the winning side that shot more (side a dry 19 vs 5).
   Reject unless melee charge fails QA.

Recommendation: commander melee-on-empty as specced, then b if
cutoff stays >=1/20. Do not build here; commander agent owns it.
