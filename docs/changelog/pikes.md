## agent/pikes - long pikes at Bannockburn only, reusable pike model

Ian decision (Dec 23, 2026): pikes at Bannockburn only historical,
no custom-battle pikes. Audit below notes the others excluded.
`~/workspace/empire-reference/PIKE_EVAL.md` was absent when this lane
ran, so mechanics follow the task brief, not Attila footage eval.

### Audit: all 12 battles + siege test + 1700s custom

Evidence = in-repo roster/unit notes and battle specs unless cited.
Confidence = confidence in the include/exclude call, not in exact
weapon lengths (medieval lengths are rarely contemporary-measured).

| Battle | Pike/long-spear evidence | Call | Confidence |
|---|---|---|---|
| Sarmizegetusa 106 | Legionaries pilum + gladius, auxilia spear, Dacian spear/falx. No sarissa phalanx present; contus is a cavalry lance, not an infantry pike block. | Exclude | High |
| Posada 1330 | Hungarian/Wallachian spear + shield, peasant axe/spear ambush in a pass. No formed long-pike block. | Exclude | High |
| Rovine 1394/95 | Wallachian/Ottoman spear and bow, sipahi lance. No pike block. | Exclude | High |
| Targoviste 1462 | Janissary bow, azap, Ottoman spear. Swiss pike warfare exists elsewhere by now; none present here. | Exclude | High |
| Vaslui 1475 | Moldavian/Szekely spear shieldwall, handgunners, Ottoman spear. No pike-block evidence in roster/spec. | Exclude | Med-high |
| Calugareni 1595 | Pike-and-shot era in Europe, but roster is Szekely/azap spear, janissary arquebus, sekban musket; no Landsknecht/Swiss pike block evidenced for either army in repo/spec. Closest borderline by date; excluded per Ian decision. | Exclude | Medium |
| Plevna 1877 | Rifles, bayonets, artillery. No pikes. | Exclude | High |
| Hastings 1066 | Fyrd spear shieldwall, housecarl Danish axe, Norman spear/couched lance. Shieldwall spears are not pike blocks. | Exclude | High |
| **Bannockburn 1314** | **Schiltrons: dense blocks of spears about twelve feet in Barbour's telling (in-repo spec/unit note), drilled to advance in echelon; English chroniclers describe a thick-set hedge/phalanx cavalry could not break. Secondary summaries put Scots spears at 12-14 ft, contemporary length evidence lacking.** | **Include: `schiltronSpearman` weapon `spear` -> `pike`** | **Med-high** (block + long spear certain; exact 12 ft is later telling) |
| Crecy 1346 | Welsh spearmen behind dismounted men-at-arms; men-at-arms fought with shortened lances/pollaxe/sword. No pike block. | Exclude | Med-high |
| Grunwald 1410 | Prussian foot and Smolensk banners spear + shieldwall, Czech crossbow/pavise. Weak secondary mentions of generic pikes/poles exist, but no formed Swiss/Landsknecht-style pike block; striking arm is knight banners. | Exclude | Medium |
| Agincourt 1415 | Dismounted men-at-arms, lances shortened for foot combat (French shorter than English in the tradition), pollaxe/sword, archer stakes. Shortened lance is not a pike block. | Exclude | High |
| Siege Test (generic) | Gate Guard spear + kite shield. Generic medieval; no pikes per Ian decision. | Exclude | High |
| Custom 1700s (c.1750) | Line infantry musket + bayonet, square vs cavalry. Bayonet hedge is not a pike; no custom pikes per Ian decision. | Exclude | High |

Borderline noted, not implemented: English foot at Bannockburn are
also described in some secondary accounts with ~12 ft spears. They
were not the moving schiltron arm, and Ian scoped pikes to the
schiltron; revisit only on his word. Sources consulted for the
schiltron call: in-repo `specs-western.md`/unit note (Barbour 12 ft),
https://en.wikipedia.org/wiki/Schiltron ,
https://erenow.org/postclassical/bannockburn-scotlands-greatest-victory/6.php

### Implementation (reusable, only Bannockburn uses it)

- `src/ballistics.ts` pure pike model: 3.66 m length, 2.35 m reach,
  4 point-ranks, cohesion (formation/speed/turn/ground/casualties),
  brace strength by angle, melee/push/cav-grind/missile factors,
  advance factor + speed cap, turn rate/time, disorder target.
  `chargeImpact`/`chargeStallAllowance`/`meleeContactMen`/
  `contactRole`/`meleePoseFor`/`formationRanks` take the pike terms.
- `src/combat.ts`: cohesion tracked per tick (turn rate measured,
  ground from bake sample); presented points blunt charge
  casualties/shock, impale cavalry, stall at the points, never
  burst through; pike melee replaces (never stacks with) spear +
  schiltron bonuses; push of pike; dense schiltron caps missile
  cover like square + per-hit density factor (Falkirk); forming a
  new shape with pikes +2.5 s.
- `src/movement.ts` (outside the named owned list, minimal hooks):
  pike reach 2.35 m in the pure collision core, wheeling at
  0.34 rad/s schiltron / 0.42 line vs 1.05 foot, advance factor +
  absolute cap (schiltron walk 0.61, run 1.18 m/s), extra
  rough/woods/marsh/mud/crossing speed + disorder penalties.
- `src/units.ts`: pike line dresses 4 ranks, tighter files; kit
  weapon map; engaged thrust pose. `src/render.ts` one line:
  contact role passes weapon so ranks 2-4 present points.
- Art: `src/art/equipment.ts` pike visual (butt -1.16 to point
  +2.71 from grip, langets, butt spike; spear is ~2.8 m total),
  `src/art/art.ts` upright carry at stand/idle/march, levelled
  points in charge/thrust/point poses.
- Data: `WeaponVisual` gains `'pike'`; only `schiltronSpearman`
  carries it; Bannockburn signature/unit note wording; snapshot
  hashes regenerated for units + Bannockburn scenario/history.
- Flank/rear model is rectilinear-block facing, not ring all-round:
  the schiltron slot shape is still the existing ring, but brace/
  melee/push read the attack angle, so flank/rear hits strip the
  denial as tasked. HUD schiltron text already said "dense pike
  ring", no HUD edit needed.

### A/B evidence (tests/pikes.test.mjs, 7 tests)

Same 36 cavalry at 8.5 m/s vs 90 foot, 4 ranks, only weapon changes:

- Frontal: sword def 6.9 / cav 1.1; braced spear def 2.4 / cav 2.6;
  pike def 1.9 / cav 6.6, shock 3.1. Stall allowance x0.25 of spear
  line; no burst-through presented points.
- Flank: pike def 13.1, rear 14.0, vs spear flank 11.7 - flanked
  pike is worse than spear, cav cost collapses. Melee vs horse
  frontal x1.98, flank x0.87-ish, rear lower; cav grind frontal
  x0.55, flank ~x0.95.
- Infantry: push frontal x1.31, flank x0.69; kill factor ~1.0
  frontal (push is the weapon); 4-rank pike contact men 42.8 vs
  3-rank spear 40.5 at 90 men.
- Missile: static schiltron kill-chance x1.22, moving x1.14,
  loose x1.0, plus square-like cover cap.
- Cohesion at walking advance: open 0.99, rough 0.71, woods 0.51,
  marsh 0.61, mud 0.69, crossing 0.44; ground speed x0.8/x0.64/
  x0.72/x0.82/x0.58 on top of generic terrain.
- Speed/turn: schiltron walk 0.61, run capped 1.18 m/s; pike line
  run 1.35 vs spear line 2.63; 90-degree wheel schiltron 4.6 s,
  line 3.7 s, ordinary foot 1.5 s.

### Gaps / not done

- No PIKE_EVAL.md existed; no Attila-footage tuning applied.
- Gate: `npm run gate:fast` clean on this branch (tsc, imports,
  ownership map, 319/319 tests incl. 7 new pike A/B tests). First
  gate run had a perf-ceiling flake under parallel load (85 ms vs
  7.7 ms isolated tick slice); isolated re-run and full re-run pass.
- No screenshot/visual QA of the long shafts in a real browser and
  no observer/balance re-run of Bannockburn on this branch; gate
  evidence is unit tests + typecheck only. Integrator should run
  observer seeds before merge: schiltron-vs-knight exchange is
  roughly preserved by design (defender loss similar, cav cost
  similar to old braced-spear schiltron), but missile density and
  flank penalties are new pressure on the Scots.
- AI cavalry already checks at square-like schiltron; it does not
  specifically refuse a frontal charge on a pike *line* (only
  reachable if a player re-forms schiltrons to line). It will pay
  the impalement cost - acceptable denial, noted.
- Legacy part-instancing has no `wep_pike` mesh in scene.ts;
  render falls back to `wep_sword` in that hidden layer. The live
  instanced kit geometry is the pike. Scene file not in owned list.
- English foot long-spear borderline above; Calugareni/Grunwald
  medium-confidence exclusions stand on absence of pike-block
  evidence plus Ian's Bannockburn-only decision.
