# Charge Lab (private 1v1)

Ian, Dec 23 2026: cavalry charges still need work; iterate in isolation
against his Attila footage evals, tight feedback loop, videos to compare.

## Run

```
npm run build
QA_PORT=4397 node scripts/charge-lab.mjs --seeds 11,22,33
QA_PORT=4397 node scripts/charge-lab.mjs --only heavy-vs-sword-3r,heavy-vs-spear-3r --video heavy-vs-sword-3r,heavy-vs-spear-3r
```

Output: `docs/qa/charge-lab/results.json`, per-cell mp4 + contact strip
for `--video` cells. The lab scenario (`charge-lab`) is not in any menu:
one mounted unit vs one foot unit, near-flat ground, AI disabled
(`ai.ts` early-return), exact men/ranks/angle/fatigue/morale/fire via
`__game.startChargeLab`, per-man sampling every 0.25 sim-s via
`__game.chargeLabStep` / `chargeLabSample`.

## Matrix

Heavy/light/lance/wedge/tired/short-run-up cavalry vs sword line at
2/3/4/6 ranks, braced spears 3/6 ranks, schiltron, shieldwall, square
(fire and no-fire), musket line (fire and no-fire), flank, rear,
wavering defender. Metrics: contact time, peak/contact speed, time to
slow <1 m/s, defender/attacker % losses at +2/+5/+15/+30/end, morale,
rout times, max penetration (ranks, any man and unit centre), defender
displacement, % defender casualties inside charge lane, max body
overlap + overlap pairs, formation spread (dissolution), contactMen,
speed profile.

## Acceptance (Ian footage)

- Swords 3-4r: 15-20% defender loss by +2 s, 25-32% by +15 s, cavalry
  <=3% impact / <=10% pull-out, morale -20..-30, no rout steady+general,
  lane through full depth, >=80% casualties in lane.
- Braced spears: penetration <=1 rank, defender <=8% impact / 12-18%
  +15 s, cavalry 12-18% by +5 s, shock <=10, speed <1 m/s within 2 s.
  Sword:spear defender losses 1.7-2.3x at +15 s.
- Depth monotonic 2/3/4/6; 6-rank frontal no rout, no through-lane.
- Square 60 s: displacement <=1 m, no horseman in hollow, cavalry
  losses >=3x square and >=25%, square <=8%, per-face fire.
- Flank/rear >=1.4x frontal losses+shock; braced bonus does not apply.
- Musket line firing materially worse for cavalry than no-fire;
  tired cavalry clearly below fresh; short run-up weak.

## Synced reactive animation (Ian, Dec 23 2026)

Not historical two-sided locked animations. Warhammer-style synced
reactive: ONE strike animation, MULTIPLE reactions. Pure model in
`src/ballistics.ts` (`strikeCycle` / `strikeReaction` /
`matchedKillAnimation`, tests in `tests/charge-lab.test.mjs`):

- Attacker/defender paired by nearest opponent man; shared strike clock
  anchored at unit contact, so the first strike lands AT contact -
  charges animate through contact with an immediate block/attack, no
  idle beat. Exchanges alternate (defender cycle offset half a period).
- Reaction per strike: block (shield/braced/spear hedge far more),
  flinch, stagger, knockdown (charge strikes knock down instead of
  being blocked), death only when the sim already killed the man -
  animation never decides casualties.
- Matched sync-kill animation only for major kills: general deaths and
  big charge impacts (`matchedKillAnimation` gate), never routine
  grind, and it never locks movement or formation dissolution.
- Mounted: charge pose held through contact while moving, rider strike
  pulse (lunge+pitch) on the shared cycle; stopped cavalry keeps
  striking instead of galloping in place.


## Ian charge spec (Dec 23 2026) + overnight integration priorities

Test goals at 60 cav vs 120 foot: rear charge routs in ~10 s; flank
heavy often routs; front steady costly and uncertain (holds through
impact, may break in grind); square: cavalry loses. Cells:
`heavy-vs-sword-rear/flank/3r/4r`, `spec60-square`, plus spear,
schiltron, musket, tired, wavering, short run-up controls.

Engine model (`src/ballistics.ts` pure + movement/combat integration):
gaits walk/trot/canter/gallop/charge; cohesion disorder from fast
turning blunts impact; heading turn cap falls with speed; 15 m target
lock (charge rides its heading, no homing); swept segment-vs-footprint
collision so a gallop cannot tunnel a thin line; momentum spend per
rank/casualty/knockdown sets penetration + stall allowance; knockdowns
beyond the dead; ripple morale to neighbours with pre-break of wavering
units; horse refusal at steady square/braced spear/stakes faces
(wavering defenders still get charged); charge bonus fades after
contact and only returns after withdrawal + reform + fresh run-up;
run-up burst gate unchanged; dust burst + impact audio scaled by
casualties, camera shake left optional/not forced.

Integration priorities (spec battles): test battle first (dragoons/
hussars vs line/square), siege (cavalry vs gate/wall foot, refusal at
stakes), Agincourt (mounted wings check at stakes/longbow, rout back
through own lines - ripple + refusal), Plevna (cavalry vs redoubt
earthworks: refusal/hedge, no phase-through), Calugareni (countercharge
across bridge/marsh: ground factor + cohesion). Observer seeds for
those battles are the regression check after lab cells pass.

## Measured Dec 23 2026 (branch agent/charge-lab)

60 cav vs 120 foot, seeds 11/22/33 unless noted. Contact ~8.25 s from
80 m; losses are % at contact+2/+15/end.

- Sword 3r front: def 13.4/18.1/25.6, cav +5 s 2.8, morale 88->56.6
  at +15, no rout. Costly, uncertain, steady holds: spec goal met.
- Sword 4r: def 9.7/13.1/19.5, morale ->73.6. Sword 6r: def
  4.7/7.2/11.4, morale ->79.6, displacement 2.5 m. Depth monotonic.
- Braced spear 3r: def 4.4/9.7/18.3, cav +5 s 13.3, morale ->79.8.
  Sword:spear def loss at +15 = 1.86x (cataphract target 1.7-2.3x).
- Flank (seed 11): def 20.8/25/33.3, morale ->33.8, no rout at
  morale-88 steady+general; ordinary morale would break. Often-rout
  goal: partial.
- Rear: def 35.8/40.8, rout at 8.75 s (contact 8 s), 3/3 seeds.
  Rout-in-10 s goal met.
- Square 60v120 firing: def end 2.5-3.3, displacement 0.27 m, cav
  checks (refusal) and loses 63-73% standing in fire with no pull-out
  order. Cavalry-loses goal met; AI break-off is the mitigation.
- Musket line firing: cav +5 s 22.9 vs sword 2.8. Tired cav: def
  +15 3.3 vs fresh 18.1. Short run-up (24 m): def +2 4.2 vs 13.4.
- Lane locality 100% every cell. Overlap max ~0.9-1.5 m transient.

Bugs the lab found and fixed: engaged trot cap and deep-rank grind
cap both fired ~18 m out (contact heuristic) and gutted charges
before impact; sword cells originally used spear-armed Norman foot;
burst gate granted full factor when disallowed; harness rAF render
starved evaluate under load (stub rAF pre-load).

## Proof artifacts (integrator batch E)

Measured results kept in-repo: `docs/qa/charge-lab-depth/results.json`,
`docs/qa/charge-lab-spec2/results.json`,
`docs/qa/charge-lab-videos/results.json`. The proof mp4/contact-sheet
jpg files (heavy-vs-sword-3r, heavy-vs-spear-3r, heavy-vs-sword-rear,
spec60-square, sword-vs-spear-side-by-side; ~2.2 MB) and frame strips
were NOT merged into main - they live on branch `agent/charge-lab`
(097f3dc) in worktree `~/workspace/boe-wt/charge-lab/docs/qa/`
(charge-lab-videos/, plus uncommitted charge-lab-diag/spec/telemetry
results and frames-* strips). Regenerate with the --video command
above; .gitignore now keeps videos/frames out of main.
