# Bug ledger - Battles of Empires (Ian reports, Dec 21-24 2026)

Owner: lane P (agent/bug-ledger); integrator updates Dec 24 review batch.
Base: main 64ebda3; review branch agent/review-dec24 (not live).
Scope: every Ian-reported bug/defect Dec 21-24 found in the records
available to this lane: docs/GAPS.md, docs/QA_PROCESS.md,
docs/ROLLING_CHANGELOG.md, docs/changelog/*, docs/qa/*, git history
(218 commits, root 9f40803 Dec 22 - Dec 21 work predates this repo
history; hashes 380b160/c033776 cited in GAPS/memory are NOT objects
in this repo and are marked pre-split/unverifiable), and the Dec 23
evening Ian direction list relayed in memory, plus external-playtest
items relayed Dec 24 (BOE-071..080, lanes Q/R/S fixing; not landed on
base 64ebda3, detail beyond the relayed titles was not supplied to
this lane and is not invented here). If Ian reported a bug
only in chat and no lane recorded it, it is not here - that absence is
itself a process gap (see BOE-070). Add rows; never delete rows.

## Closure rule (enforced by tests/bug-ledger.test.mjs)

- `CLOSED` requires ALL of: a regression test that was shown red
  before / green after where feasible (token `RG` in Proof), visual
  or integration proof (token `VIS` or `INT`), and a commit hash in
  this repo. Device-dependent bugs also need Ian's device retest
  (token `DEVICE`) before CLOSED.
- `VERIFIED` = fix landed + regression test + visual/integration
  proof on record, but red-green or Ian acceptance not documented.
- `FIXED-UNVERIFIED` = fix landed, proof incomplete. This is the
  honest status of most Dec 21-23 fixes: they shipped in rolling
  batches with gate-green + screenshots claimed in lane reports, but
  red-green was rarely recorded. Do not promote without evidence.
- `OPEN` = known, not fixed (or fix reverted/insufficient).
- `REJECTED` = Ian ruled it out. `FEATURE-*` = Ian-directed gap, not
  a bug; tracked here so it is not lost, counted separately.
- Every row: root cause (or `unknown`), regression test (or `NONE`),
  proof tokens (or `NONE`/`OWED`), commit (or `NONE`/`pre-split`),
  and what is still owed. A row with `OWED` cannot be CLOSED.

## Dec 21 2026 - first dogfood (mobile, UI, facing, siege)

| ID | Bug (Ian) | Status | Root cause | Regression test | Proof | Commit | Owed |
|---|---|---|---|---|---|---|---|
| BOE-001 | Mobile UI broken, hard to pan/order, buggy; laptop must be solid too | FIXED-UNVERIFIED | Synthetic-touch QA bypassed real touch pipeline; gesture arbitration bugs | tests/gestures.test.mjs (16) | INT double-QA A+B harness; DEVICE owed | pre-split | Ian iPhone 17 retest is ground truth; no DEVICE token yet |
| BOE-002 | UI blips/stutter | FIXED-UNVERIFIED | HUD rebuilt DOM per frame | tests/ui-diet.test.mjs, ui-card-tray geometry | VIS DOM harness | pre-split | Device frame check owed |
| BOE-003 | Hard to deselect | FIXED-UNVERIFIED | No panel X / tap-again / clear-selection paths | tests/ui-card-tray.test.mjs (tap again) | INT card-tray harness | effdb59 merge | Device confirm owed |
| BOE-004 | Selected-unit pop too big / cluttered HUD | FIXED-UNVERIFIED | Panel carried full detail by default | tests/ui-diet.test.mjs, modal-stable | VIS diet geometry | a1111e1, 050253e | Ian called pass 2 cluttered but much better; tray landed Dec 23, device owed |
| BOE-005 | Charge button unwanted; attack should auto-charge | FIXED-UNVERIFIED | Manual charge order contradicted automation boundary | NONE direct (orders contracts in melee-mode/ai-order-feedback) | INT QA scripts | pre-split | Direct regression test owed |
| BOE-006 | Formation must be manual dropdown, never auto for player | FIXED-UNVERIFIED | Automation boundary (Ian Dec 21) | tests/invariants-integration.test.mjs (aiControlled guard, default behavior sets no formation) | INT | this lane | RG: break guard turns test red (see TEST_AUDIT) |
| BOE-007 | Artillery shot type/ammo manual; range ring must be ammo-aware | FIXED-UNVERIFIED | Automation boundary; ring ignored round vs canister | tests/target-ammo-general.test.mjs (ammo choices) | VIS ring fade in earthworks tests | 6064e3b | Ring visual on device owed |
| BOE-008 | Flags not obvious; routing flag must flash white | FIXED-UNVERIFIED | Own-flag outline was solid white plane covering cloth from front | tests/flags.test.mjs rim-only outline | INT gate; VIS integrator sweep owed | 0247fdc | Ian device flag closeup owed |
| BOE-009 | Dragoons/ranged troops need melee mode | FIXED-UNVERIFIED | Ranged units always stopped to fire | tests/melee-mode.test.mjs (6) | INT qa-melee-mode | 47e7dc7 | Device confirm owed |
| BOE-010 | Models walk/fight backwards, all eras | FIXED-UNVERIFIED | Integration yaw off by PI | tests/animation-units.test.mjs facing contracts | VIS proof clips | pre-split batch 1 | Per-era visual sweep owed; Ian kept catching backward models Dec 22-23 |
| BOE-011 | Roman melee wrong (gladius thrust pose) | FIXED-UNVERIFIED | Generic pose for Roman kit | tests/animation-units.test.mjs pose legality | VIS owed | pre-split | Roman closeup owed |
| BOE-012 | Siege wall orders broken; gate must be sealed | FIXED-UNVERIFIED | No wall segment graph; gate junction leak | tests/walls.test.mjs (gateLeaks, stairs) | INT qa-siege-walls (timed out Dec 21, waiver S2) | 69b2da5, 77003b2 | Full siege-wall browser run owed |
| BOE-013 | No exit to main menu | FIXED-UNVERIFIED | Missing pause-sheet exit + confirm | NONE direct | INT qa-siege-walls Esc path | pre-split | Direct test owed |
| BOE-014 | Fire-at-will must default ON, labelled | FIXED-UNVERIFIED | Default off / ambiguous label | tests/melee-mode.test.mjs fire suppression semantics | INT | 47e7dc7 | - |
| BOE-015 | Max zoom too far; closer zoom wanted (34 to 20m) | FIXED-UNVERIFIED | Camera min distance | NONE direct | VIS qa-siege-walls closest zoom | pre-split | Direct test owed |
| BOE-016 | Formation drag preview + cancel missing | FIXED-UNVERIFIED | No ghost/slot dots/readout/Esc cancel | tests/formation-move.test.mjs (preview contracts) | INT | 0684ea7 | Device long-press-drag owed |
| BOE-017 | Swords/march/gallop direction wrong in integration | FIXED-UNVERIFIED | Same yaw family as BOE-010 | tests/animation-units.test.mjs phase sign | VIS proof clips | pre-split | RG sign-flip proof recorded Dec 22 for phase/facing contracts |
| BOE-018 | Melee stall: units stopped 11m apart, no contact | FIXED-UNVERIFIED | Centre-distance stopAt vs footprint contact | tests/collision.test.mjs, combat.test.mjs | INT melee proof clips | c95ad9b, ce1e7b2 | Ian footage match still top priority, not closed |
| BOE-019 | No soldier separation; men interpenetrate | FIXED-UNVERIFIED | No separation solver | tests/collision.test.mjs (blob overlap 0.003m) | INT | c95ad9b | Browser eyeball owed at merge; proof clips later |
| BOE-020 | Intent/stance orders, pause-on-contact pacing | REJECTED | Ian Dec 21: direct orders only, no slow-mo | NONE | NONE | NONE | Do not re-add |
| BOE-021 | Custom AI-vs-AI never resolved | FIXED-UNVERIFIED | No rout threshold / dusk cap | tests/observer.test.mjs | INT observer matrix | 4498cf5 | - |

## Dec 22 2026 - dogfood batch 2 (movement, walls, terrain, geography)

| ID | Bug (Ian) | Status | Root cause | Regression test | Proof | Commit | Owed |
|---|---|---|---|---|---|---|---|
| BOE-022 | Walk was player default; run must be default, walk a toggle | FIXED-UNVERIFIED | Default gait inverted vs Ian boundary | tests/movement-units.test.mjs gait/foot-slide | INT | c6d8c81 | - |
| BOE-023 | Dead troops follow slots, bob, rotate | FIXED-UNVERIFIED | Corpses kept in slot steering/render bob | tests/animation-units.test.mjs dead-frozen STRICT | VIS | 8c181a5, 8ff5711 | - |
| BOE-024 | Riderless horse vanishes / rider falls wrong | FIXED-UNVERIFIED | Riderless horses wandered forever, uncapped, unit-centred cull sphere | tests/riderless-horses.test.mjs cap/flee/cull | INT gate | ee862b7 | Visual flee sweep owed |
| BOE-025 | Wall archers float beside wall, not on walk | FIXED-UNVERIFIED | Slab top not at WALL_H; no on-wall clamp | tests/walls.test.mjs, invariants WALL_H single-source | VIS owed | 69b2da5 | Screenshot proof owed |
| BOE-026 | Stair in gate passage; one curtain had no stair | VERIFIED | Gatehouse segment got stair at gate centre | tests/walls.test.mjs stair placement pin | INT | 77003b2 | RG not recorded; hence not CLOSED |
| BOE-027 | Cavalry clip into wall face | FIXED-UNVERIFIED | Point collision vs oriented capsule | tests/collision.test.mjs feature blocking | INT | 77003b2 | - |
| BOE-028 | Flags roll/skew; cloth pivot wrong | FIXED-UNVERIFIED | Outline plane + canopy discs hid cloth/units | tests/flags.test.mjs | INT gate; VIS owed | 0247fdc | Device closeup owed |
| BOE-029 | No right-drag camera tilt | FIXED-UNVERIFIED | Missing input path | tests/gestures.test.mjs | INT scripted pointer QA owed | 400e626 | Camera-tilt scripted QA owed |
| BOE-030 | Hastings houses float/sink; terrain two-color seam (screenshot) | FIXED-UNVERIFIED | Foundation at centre height; apron different texture/UV | tests/terrain-surface.test.mjs | VIS contact sheet partial | 4a1c192, b01b6da | Contact sheet incomplete (Crecy/Grunwald/Agincourt/test/siege starts) |
| BOE-031 | Hastings Senlac relief too flat | FIXED-UNVERIFIED | Height profile under-scaled | tests/terrain.test.mjs, heightmap | INT numeric height proof | 7c328c2 | Balance recheck after relief owed then; observer later mixed |
| BOE-032 | Idle units circle/shoulder (Agincourt) | VERIFIED | Friendly avoidance orbited overlapping pairs | tests/idle-circles.test.mjs, movement-units idle STRICT | RG sign-flip proof Dec 22; INT | c4c2bae, c813a97 | Ian device confirm owed for CLOSED |
| BOE-033 | Coincident men flung by separation solver | VERIFIED | Zero-length split direction, unbounded correction | tests/movement-units.test.mjs max fling 0.6m STRICT | RG todo-to-strict flip; INT | c813a97 | - |
| BOE-034 | slotWorld depth inverted (rear rank in front); square twist | VERIFIED | Local +z sign inverted in slotWorld + mirrors | tests/movement-units.test.mjs slotWorld STRICT | RG; INT | c813a97 | - |
| BOE-035 | Portrait HUD overlap; mobile start framing wrong | FIXED-UNVERIFIED | HUD stack not below topbar in portrait | tests/qa-b-fix.test.mjs, ui-diet geometry | VIS | 2d966f7 | Device owed |
| BOE-036 | Plevna parapet ribbons, house proportions, river/road tone (QA-B) | FIXED-UNVERIFIED | Earthwork rendered as flat ribbons | tests/qa-b-fix.test.mjs | VIS | ea0442b | Superseded by earthworks rebuild BOE-052 |
| BOE-037 | Geography wrong: Targoviste axis, Bannockburn river, Sarmizegetusa, Vaslui, Calugareni, Posada, Rovine, Crecy | FIXED-UNVERIFIED | Authored data vs spec audit | tests/geo-bannock-crecy, ro-late, romanian-early, medieval | INT numeric proof; VIS sweep owed | 51f6504, 6af050d, 25c4a00 | Screenshot sweep + Ian gate owed |
| BOE-038 | Silently-unrun test suites | VERIFIED | Hand-maintained tests/index.mjs registry drift | scripts/run-tests.mjs glob + suite floor | RG discovery floor fails on deletion; INT | 5d0ef16, 4ab8079 | Floor is 30 vs 58 suites now; raise floor (integrator) |
| BOE-039 | Modal slips on rotate/resize | FIXED-UNVERIFIED | vh units + no visualViewport pinning | tests/modal-stable.test.mjs (8) | VIS geometry harness | f75c50d | Device rotate owed |
| BOE-040 | AI stalls; battles hang unresolved | FIXED-UNVERIFIED | No anti-stall pressure; state not reset between battles | tests/ai-stall.test.mjs, observer determinism | INT observer 66/66 resolved Dec 24 | 9a1c42a | Stuck/circling WARNs remain (BOE-066) |
| BOE-041 | Charge depth ignored; ranks did not matter | FIXED-UNVERIFIED | chargeImpact took no defender ranks; speed saturated | tests/combat.test.mjs, charge-lab.test.mjs monotonic depth | INT charge lab | ce1e7b2, b6e1487 | Flank vs steady+general still not routing (BOE-060) |
| BOE-042 | Square hedge grind sign; per-face fire missing | FIXED-UNVERIFIED | Sign error; fire from unit facing only | tests/square-facing.test.mjs, combat | INT | 71341bf, 86ff469 | - |
| BOE-043 | Morale read opaque (27 shown as Ready) | FIXED-UNVERIFIED | Label thresholds vs vocabulary mismatch | tests/hud-morale.test.mjs (7) | VIS panel/cards | d190890 | - |
| BOE-044 | Wide unit does not wrap narrow block (overhang) | FIXED-UNVERIFIED | Seek gate held formation discipline too rigidly | tests/overhang-fold.test.mjs (5) | INT contactMen 1.58-1.62x | 5119e0c | In-game proof clip owed |

## Dec 23 2026 - observer, earthworks, Agincourt, evening direction

| ID | Bug (Ian) | Status | Root cause | Regression test | Proof | Commit | Owed |
|---|---|---|---|---|---|---|---|
| BOE-045 | Observer inversions: Plevna/Hastings robust, Vaslui/Grunwald coin flips (8/12) | OPEN | Systemic path-timing: provisional-leg marching flipped assault battles | tests/path-timing-lever.test.mjs, observer.test.mjs | INT observer recheck 36/36 resolved | 2027fc2, 07fd154 | Lever restored Plevna/Vaslui; Hastings/Grunwald/Vaslui still inverted at n=6 Dec 24; full-table rerun + decision owed |
| BOE-046 | AI objective failures: Posada king escape, Targoviste raid exit | VERIFIED | flipNS did not mirror exitZ; raid alarm saturated before tents | tests/ai-objective.test.mjs red-green verified | RG; INT Posada 3/3, Targoviste 3/3 | feefe97, b792890 | - |
| BOE-047 | Agincourt layout wrong vs Ian maps; cavalry movement wrong | FIXED-UNVERIFIED | Deployment visibility, funnel woods, mud oval, schiltron fill | tests/agincourt-readability.test.mjs | INT gate; VIS integrator Agincourt shot | 7f3b3aa | Ian Agincourt gate approval NOT given; cinematic lock still gated |
| BOE-048 | Earthworks are mud piles; shots pass through forts | FIXED-UNVERIFIED | Whole-rectangle cover stamp, no parapet LOS band | tests/earthworks.test.mjs raycast absorbed/clears | VIS earthworks screenshots; INT | 988c660 | Plevna shape still wrong Dec 24 (BOE-062), partly fixed BOE-063 |
| BOE-049 | Stakes/abatis face wrong way | FIXED-UNVERIFIED | Stakes angled toward defender | tests/earthworks.test.mjs stakes outward audit all battles | VIS | 988c660, 43e5d09 | - |
| BOE-050 | Troops phase through earthworks | FIXED-UNVERIFIED | No solid parapet collision per class | tests/earthworks.test.mjs bake per-class + pathing | INT manning probe | 988c660 | Device/visual phase check owed |
| BOE-051 | Square faces all point one way (screenshot) | FIXED-UNVERIFIED | Per-man facing = unit facing for perimeter | tests/square-facing.test.mjs dot min 0.743/1.000 | VIS close screenshots in lane report | 86ff469 | RG not recorded |
| BOE-052 | Turkish units flicker in/out at Plevna (video t~2:13) | FIXED-UNVERIFIED | Binary spotting on thresholds; 6s firing reveal shorter than 7.5s rifle reload | tests/visibility-hysteresis.test.mjs (11) | INT | a5d8b41 | Visual flicker proof on device owed |
| BOE-053 | Musket troops have no melee mode | FIXED-UNVERIFIED | Toggle keyed to selected[0], mixed state unlabelled, artillery hit | tests/melee-mode.test.mjs whole UNITS table | INT qa-melee-mode | 47e7dc7 | Same row family as BOE-009; kept separate as Dec 23 re-report |
| BOE-054 | Reloading animation absent/wrong vs Ian video | FIXED-UNVERIFIED | 6s free-running ramming loop, not tied to reload timer | tests/reload-animation.test.mjs (10) | VIS docs/qa/reload-animation.md | 49ef3c2 | Ian video match confirm owed |
| BOE-055 | Bottom bar not Attila-like | FIXED-UNVERIFIED | Tray covered bottom quarter; panel controls below fold mobile | tests/ui-tray-fix.test.mjs + geometry; design-ui | INT gate; VIS integrator tray shots | 1776c4a, de848f1 | Ian iPhone tray confirm owed |
| BOE-056 | Pikes everywhere / wrong battles; Bannockburn only, keep historical | FIXED-UNVERIFIED | Pike model not scoped to evidence | tests/pikes.test.mjs (7) audit all 12+siege+custom | INT | 4ce641b | - |
| BOE-057 | More troops per unit wanted if performance permits | FIXED-UNVERIFIED | Fixed men per unit | tests/troop-density.test.mjs (14) opt-in Large/Huge | INT bench; DEVICE owed | 30be5cf, e0b6fc8 | Default stays Standard pending device gate |
| BOE-058 | Order feedback silent; AI commits flip-flop; rout unexplained | FIXED-UNVERIFIED | No ack/preview blocked reason; no commit hysteresis; no rout reason | tests/ai-order-feedback.test.mjs (10) | INT | 982c6f5 | - |
| BOE-059 | Deployment phase missing; deployable earthworks missing | FIXED-UNVERIFIED | Phase 1 feature, quality debt first | tests/deployment-earthworks.test.mjs (12) | VIS proof package; INT | 7e10754 | Panel CSS bug BOE-064 hid it Dec 24 |
| BOE-060 | Charge flank does not rout steady unit with general (charge lab) | FIXED-UNVERIFIED | Impact/morale model insufficient vs steady+general; PR #20 adds flank/rear charge disorder + starting-morale spread (line 80, light 70) | tests/charge-lab.test.mjs + flank-charge suites from PR #20 | INT PR #20 lab: weakened line breaks to flank, full line holds, front/square hold; review PASS on 89346d6, battle score INCONCLUSIVE 95.4 to 94.8; OWED Ian playtest | 89346d6 (PR #20, merge 5e8130d) | Ian playtest still owed; not closed on lab proof alone |
| BOE-061 | Battles too short / collapse in ~2 min (Agincourt 150-192s, Targoviste 22-24s) | FIXED-UNVERIFIED | Rout cascade: morale stack + early army adjudication + reserves commit at first contact | tests/tuning-longer.test.mjs shared-rule tests (morale cascade, charge shock, ripple, collapse, reserves); pacing-constant pin removed in #47, historical duration no longer protected | INT pure-model only; observer after-table OWED | 99c536f | Observer unverified: priority spot check in baseline-dec24; full table owed |

## Dec 24 2026 - overnight observer + morning proof package

| ID | Bug (Ian) | Status | Root cause | Regression test | Proof | Commit | Owed |
|---|---|---|---|---|---|---|---|
| BOE-062 | Rovine flips 0/6; Plevna garrison annihilated by fire, no melee contact; Hastings/Vaslui inverted at n=6 | OPEN | Rovine systemic attacker swing; Plevna cover broken (BOE-063); Hastings/Vaslui unresolved | NONE battle-shape band test | INT observer-overnight 10/12 seeds1-3, 66/66 resolved | 48d5dc6 report | Global tuning decision; do not buff Rovine alone to mask systemic effect |
| BOE-063 | Parapet cover destroyed in seconds: one round shot dealt ~10 feature hits | VERIFIED | Feature damage charged every physics step inside whole expanded rectangle | tests/earthworks.test.mjs parapet volley + one-ball-cannot-breach | INT observer rerun Plevna 239-379s, contact 160-250s | 84ed96d | RG not recorded; full-table rerun owed |
| BOE-064 | Deployment panel unstyled; Start Battle unreachable in panel | VERIFIED | Unclosed prefers-reduced-motion media query swallowed deployPanel CSS | tests/invariants-integration.test.mjs CSS brace/media-scope (this lane) | VIS real-browser panel shot; INT gate 506/506 | 64ebda3 | RG: removing brace turns new test red (TEST_AUDIT) |
| BOE-065 | Duplicate id customCard x3 in index.html (found this lane) | OPEN | Three menu cards share one id; CSS id selector styles all, getElementById would return first only; no JS refs today | tests/invariants-integration.test.mjs known-bad ceiling exactly 3, no other dupes | NONE | NONE | Fix in index.html lane (outside lane P ownership): class + unique ids, then tighten ceiling to 0 |
| BOE-066 | Stuck/circling units in observer games (51 stuck, 125 circling / 66 games) | OPEN | Wall/gate routing (Sarmizegetusa), missile units (Hastings Norman), Vaslui worst | tests/movement-units ceilings; NONE stuck-episode gate | INT observer-overnight WARN table | 48d5dc6 report | Per-battle routing fixes; ceilings are tripwires not approval |
| BOE-067 | Perf gate flakes under VM load (bake/tick ceilings) | FIXED-UNVERIFIED | Wall-clock ceilings measured under parallel-suite contention | tests/perf-path-queue.test.mjs median-of-runs; scripts/run-tests.mjs runs perf suite alone after rest; ceilings unchanged (Ian Dec 25) | INT perf suite alone 7/7, cross-map median 83.5ms<450, bake median 277ms<900, tick slice median 9.57ms<60 | pending | Full gate serial run to confirm no flake |
| BOE-068 | Siege test collapses fast (defenders 3/3, s2 90s); Sarmizegetusa stuck at walls | OPEN | Siege bimodal on staging Dec 30: defenders win 20/24, attacker gate-rush wins under 2min (seed101 105s); medieval wall test superseded by fort plan issues #30-32 | tests/walls.test.mjs; siege bench owed via issue #32 | INT observer + issue #32 24-seed table; OWED fort bench | NONE | Ian Dec 30: wait for the fort (#30-32); revisit gate/ladder numbers on fort bench, no balance change on old test |
| BOE-069 | Cinematic intros must not lock before geography/troops right | OPEN | Ian gate: Agincourt epic intro after layout approval | tests/cinematic.test.mjs gate shape | VIS owed | 5cec69f | Ian Agincourt approval owed (BOE-047) |
| BOE-070 | Bugs reported in chat with no ledger row (process) | OPEN | No single ledger until this file; lane reports scattered | tests/bug-ledger.test.mjs schema + closure rule | INT this lane | this lane | Integrator: every Ian bug gets a row same day |

## Dec 24 2026 - external playtest (relayed titles; lanes Q/R/S fixing)

Status OPEN for all: fixes are in lanes Q/R/S, none landed on base
64ebda3, so no root cause, regression test, proof, or commit can be
recorded yet. The fixing lane must fill root/test/proof/commit in its
own row before merge; closure rule above applies unchanged. Titles
are the relayed playtest wording; interpretation notes are marked
as such and must be corrected by the fixing lane if wrong.

| ID | Bug (external playtest) | Status | Root cause | Regression test | Proof | Commit | Owed |
|---|---|---|---|---|---|---|---|
| BOE-071 | AI passivity: idle player wins (AI does not press the battle) | FIXED-UNVERIFIED | No posture: defenders/attackers both sat; idle player won | tests/ai-posture.test.mjs; scripts/qa-idle-player.mjs | INT gate; idle spot in baseline-dec24 | bf753bc | Full idle matrix + Ian confirm owed |
| BOE-072 | Withdraw goes north (wrong direction / wrong exit) | FIXED-UNVERIFIED | Withdraw direction hard-coded per scenario, wrong for side/tag | tests/playtest-bugs.test.mjs withdrawPlan | INT gate | acd5cae | In-game withdraw per battle confirm owed |
| BOE-073 | Objective ring on the Sultan (ring/marker attached to wrong unit or objective) | FIXED-UNVERIFIED | Raid objective ring drawn on sultan tent unit | tests/playtest-bugs.test.mjs objectiveMarkerVisible | INT gate | acd5cae | Visual Targoviste confirm owed |
| BOE-074 | Alarm behaviour wrong (ambush/alarm trigger or read) | FIXED-UNVERIFIED | Alarm waking flat, then waves nominal: +7/s per melee pair saturated alarm ~12s after contact; pickets south of camp, 43m guard gap empty, raid rode straight to tent (22s, 5/5 Wallachia at c58533d) | tests/playtest-bugs.test.mjs alarmAwake/alarmHuntRadius; tests/targoviste-raid.test.mjs (alarm staging, blockers, picket delay, burn rate); placement pin removed in #47 | INT targeted suites; observer seeds1-8 median140.5s cas136.5/106 Wallachia2/8 (duration in band, winners below band) | acd5cae; dec25-targoviste branch | Final 20-seed median/winners (target 2-4min, Wallachia 40-60%) + Ian device confirm owed |
| BOE-075 | Advisor square suggestion wrong (timing, target, or player-formation boundary) | FIXED-UNVERIFIED | Square advisor took first threatened unit, unnamed | tests/playtest-bugs.test.mjs squareThreatScore | INT gate | acd5cae | Confirm no player auto-formation path (advisor only) |
| BOE-076 | WebGL dead menu (menu unusable when WebGL fails/unavailable) | FIXED-UNVERIFIED | No WebGL fallback; module died on renderer creation | tests/playtest-bugs.test.mjs webgl panel | INT gate | acd5cae | Forced-WebGL-failure browser proof owed |
| BOE-077 | Ctrl+A broken (select-all army shortcut) | FIXED-UNVERIFIED | Ctrl+A not wired to army select | tests/playtest-bugs.test.mjs | INT gate | acd5cae | Browser keyboard proof owed |
| BOE-078 | HUD shifts (layout jumps during battle) | FIXED-UNVERIFIED | Speed/pause/clock resized with label; tray/panel geometry shifts | tests/playtest-bugs.test.mjs, ui-tray-fix geometry | INT gate; VIS integrator shots | acd5cae, 1776c4a | Device layout confirm owed |
| BOE-079 | Dev text visible to player (debug/developer wording in UI) | FIXED-UNVERIFIED | Dev wording (test/siege test/boxes) in player UI | tests/playtest-bugs.test.mjs, playtest2 grammar | INT gate | acd5cae, eed0922 | Copy sweep on device owed |
| BOE-080 | Design items from external playtest (unspecified in relay) | FIXED-UNVERIFIED | Design bucket split: camera tray/aggregate/results (S), stat card (E), tray geometry (C) | tests/design-ui.test.mjs, stat-card.test.mjs | INT gate; VIS integrator shots | de848f1, dbf60f7, 1776c4a | Ian design gate owed; do not close as bucket |

| BOE-081 | Orphan CSS declarations + extra closing brace at index.html:55 (found lane P) | OPEN | .unit-card background/border/padding declarations orphaned after .uc-name rule closed; browsers drop them, later .unit-card rules mask visual impact | tests/invariants-integration.test.mjs known-bad CSS depth ceiling -1 | NONE | NONE | Fix in index.html lane: restore selector or delete orphans, then tighten CSS test depth to 0 |

## Ian-directed features/gaps Dec 23 (not bugs, tracked so not lost)

| ID | Item | Status | Root cause | Regression test | Proof | Commit | Owed |
|---|---|---|---|---|---|---|---|
| BOE-101 | Unit stats in data files / spreadsheet, not code | FEATURE-DONE-UNVERIFIED | Ian engine spec addition | tests/unit-stats.test.mjs (7) | INT export docs/unit-stats.json+csv | 701355e | - |
| BOE-102 | Default unit behaviour without orders (no babysitting) | FEATURE-DONE-UNVERIFIED | Ian spec addition | tests/default-behavior.test.mjs (8) | INT | 701355e, 4724c6e | Ian objection check on proposed defaults owed |
| BOE-103 | Target selection/switching + friendly-fire hold | FEATURE-DONE-UNVERIFIED | Ian spec addition | tests/target-ammo-general.test.mjs (18) | INT qa-target-ammo | 6064e3b | - |
| BOE-104 | Limited ammo fight-or-withdraw + resupply | FEATURE-DONE-UNVERIFIED | Ian spec addition | tests/target-ammo-general.test.mjs | INT | 6064e3b | - |
| BOE-105 | General command radius / rally / death penalty | FEATURE-DONE-UNVERIFIED | Ian spec addition | tests/target-ammo-general.test.mjs | INT | 6064e3b | - |
| BOE-106 | Army collapse when most broken | FEATURE-DONE-UNVERIFIED | Ian spec addition; contributes to BOE-061 duration | tests/target-ammo-general.test.mjs | INT observer collapse shape | 6064e3b | Duration tuning owed |
| BOE-107 | Test arena any two units; map format/editor; shared skeleton | FEATURE-DONE-UNVERIFIED | Ian spec additions; editor is format v1 + converters, not full editor UI | tests/arena-map.test.mjs (8), asset-skeleton (6) | INT qa-arena | 099281b | Map editor UI still owed if Ian wants it |
| BOE-108 | Waypoints, guard order, replay | FEATURE-OPEN | TW parity missing rows; deployment phase landed, these did not | NONE | NONE | NONE | Ian priority call |
| BOE-109 | Rank-fire / massed-fire ripple animation (stretch, after melee) | FEATURE-OPEN | Ian Dec 22 footage stretch | tests/reload-animation.test.mjs partial | VIS owed | 49ef3c2 partial | Per-rank states + smoke timing owed |
| BOE-110 | Siege focus deferred; field battles first | REJECTED | Ian Dec 21-23: focus battles, sieges later | NONE | NONE | NONE | Do not prioritise siege over field melee |

## Dec 24 2026 - review batch lanes (integrator, agent/review-dec24)

| BOE-082 | Fire-at-will twists formation to target | FIXED-UNVERIFIED | FAW wrote facing/anchor; no arc discipline | tests/faw-arc.test.mjs | INT gate | 63c96d3 | Visual arc proof owed |
| BOE-083 | Selection triangles only front rank / floating squares | FIXED-UNVERIFIED | Markers drawn per front-rank slot only | tests/select-markers.test.mjs | INT gate | 6f46df7 | Visual sweep owed |
| BOE-084 | Artillery guns missing in deployment | FIXED-UNVERIFIED | No sim tick in deployment, guns at origin | tests/artillery-deployment.test.mjs | INT gate; VIS integrator arty shot | f782bb2 | Device confirm owed |
| BOE-085 | Cavalry slow/weak vs artillery; crews stand vs charge | FIXED-UNVERIFIED | Gallop under-scaled; crew used formed-foot impact model | tests/cav-speed.test.mjs, cav-arty.test.mjs | INT gate | 33d4867, 2671790 | Proof clip / balance confirm owed |
| BOE-086 | Routed units linger, rally anywhere, aim at back of field | FIXED-UNVERIFIED | Rout stopped at rear; rally ungated | tests/rout-flee.test.mjs | INT gate | 472c6ce | Observer rout shape owed |
| BOE-087 | Messy UI needs debug mode | FIXED-UNVERIFIED | No default-off diagnostics overlay | tests/debug-overlay.test.mjs | INT gate; VIS integrator debug shot | eb385b1 | Ian debug UX confirm owed |
| BOE-088 | No stat-card comparison (Ian asked, answered Partly) | FIXED-UNVERIFIED | Panel text wall, no comparable stat model | tests/stat-card.test.mjs | INT gate; VIS lane screenshots + integrator | dbf60f7 | Ian stat-card gate owed |
| BOE-089 | Pather routes through placed works; reload/square proof owed | FIXED-UNVERIFIED | Works snapshot not in path cost | tests/path-works.test.mjs | INT gate | 0fd6196 | Proof clips eyeball owed |
| BOE-090 | Variable timestep: live vs simulate diverge | FIXED-UNVERIFIED | Frame-dt substeps capped 1/30 | tests/timestep.test.mjs | INT gate | f5531f6 | Determinism observer rerun owed |
| BOE-091 | Rear-threat morale with no contact (72/91 routs) | FIXED-UNVERIFIED | Proximity-only flank/rear penalty 62m | tests/threat-contact.test.mjs, morale-threats.test.mjs | INT gate | 5e6bf7b, d4f5d48 | Observer morale shape owed |
| BOE-092 | Movement/separation 81-93% sim time; FPS counter floor 10 | FIXED-UNVERIFIED | Per-man scans/allocs; fps accumulated capped dt | tests/perf-movement.test.mjs golden hash | INT gate | 4344e78 | Device fps + worker decision owed |
| BOE-093 | Playtest2: against-history, Vaslui Boyars, cav vs parapet, no-route naming, grammar | FIXED-UNVERIFIED | Multiple lane 3i-3m defects | tests/playtest2.test.mjs | INT gate | eed0922 | Visual results/Vaslui confirm owed |
| BOE-094 | Scaling limits unknown (max troops/side) | FIXED-UNVERIFIED | No bench matrix/thresholds | docs/SCALING.md, scripts/qa-scaling-bench.mjs | INT bench on VM | 10048c5 | Device thresholds owed |
| BOE-095 | Battles collapse too fast is systemic, Posada column exits intact 47s | OPEN | measure4: friends-routing cliff; fences delay king 1-2s. Posada Dec 25: tagged barricades solid until foot clears by HP/work, defile pace column x0.5/king x0.38, 60% Hungarian casualty rule before escape | tests/posada-barricades.test.mjs (6, red-green) | INT lean harness AI-vs-AI: baseline s1 B 43s casB 27%; iter1 n=5 A 5/5 median 215s all 60% cas; iter2 n=3 A 329s/B 319s/B 348s median 329s casB 47/52/48% (20-seed validation owed, coordinator full table) | 73dbde7 + tuning commit | Systemic pacing other battles still open; Posada 20-seed median/A-win 40-60% confirm owed |

## Counts (Dec 24 review batch, agent/review-dec24)

Bugs BOE-001..095: 95 rows. OPEN 9,
REJECTED 1, VERIFIED 8,
CLOSED 0, FIXED-UNVERIFIED 77.
Zero CLOSED remains the honest headline: Dec 24 lanes landed with
regression tests and gate proof, but red-green + Ian device proof
did not keep up. Tuning-longer (BOE-061) is observer-unverified.
Features BOE-101..111 counted separately.
tests/bug-ledger.test.mjs recounts statuses from this table; if this
paragraph and the test disagree, the test wins and this paragraph is
the bug.

## Dec 25 2026 - menu scope trim (Ian)

Historical menu is now exactly Posada, Targoviste, Calugareni, Plevna
and Agincourt, plus custom/test/siege/arena. Sarmizegetusa, Rovine,
Vaslui, Bannockburn, Crecy, Grunwald and Hastings are archived
(`ARCHIVED_BATTLE_IDS`, src/data/registry.ts): hidden from the menu,
data/history/intros retained, loadable by debug/direct id, reversible
by removing the id. No balance/QA scope on the archived seven while
archived (compile + menu regression only); their existing ledger rows
above are retained as history and are out of QA scope until restored.
Counts paragraph above also corrected to the table (BOE-067 flip in
cdd9601 had left OPEN/FIXED-UNVERIFIED stale).

| ID | Item | Status | Root cause | Regression test | Proof | Commit | Owed |
|---|---|---|---|---|---|---|---|
| BOE-111 | Menu scope trim: 5 historical kept, 7 archived reversible, custom/test/siege stay | FEATURE-DONE-UNVERIFIED | Ian Dec 25 scope decision; 12-battle menu/QA surface too wide | tests/menu-trim.test.mjs (exact kept5, archived retained/reversible, surfaces, defaults) | INT menu-trim + data-registry suites; compile gate | this lane | Ian menu eyeball on device; restore is one-line archive-list edit |

## Dec 25 2026 - PR5 QA screenshot/mobile sweep (DO NOT MERGE)

PR #5 tested 614eda6 pre-Posada/Targoviste/menu fixes, 45 runs, desktop playable with defects, phone not ready. Report/screenshots stay on PR5 branch (about 61MB images, not merged). Rows BOE-112..141 map D01..D30. D06/D07/D25 rechecked stale against current tree below; D01-D05 are next-phase P0.

Dec 30 2026 cleanup (Job 7, docs only): D01-D04/D08/D11/D12/D18/D19/D23/D24 landed in PR #6 (9162b3a), D05 in PR #10 (f9e4687), D09/D10/D13-D17/D20-D22/D25/D27-D30 in PR #11 (3a954ed), all on staging via main b6a4559. Those rows are FIXED-UNVERIFIED, not CLOSED: harness/test proof only, Ian iPhone 17 retest still owed. D26 (BOE-137) stays OPEN for Ian's device verdict. BOE-142 landed PR #14; BOE-143 (PR #36, merge f0b3b2c) and BOE-060 (PR #20, merge 5e8130d) are FIXED-UNVERIFIED on staging, BOE-060 still owing Ian's playtest; BOE-068 deferred to fort issues #30-32 per Ian Dec 30.

| ID | Item | Status | Root cause | Regression test | Proof | Commit | Owed |
|---|---|---|---|---|---|---|---|
| BOE-112 | PR5 D01 selected-unit panel crushed on phones both orientations, buttons 32-35px, dropdown off edge, men/morale 0-17px | FIXED-UNVERIFIED | Coarse-pointer orderBtns grid targets loose buttons, panel now labelled groups (PR5) | tests/phone-defects.test.mjs | INT VIS Chromium portrait+landscape QA (qa-phone-defects/fixture, PR #6); DEVICE owed | 9162b3a (PR #6, merge 8d0b79f) | Ian iPhone 17 retest; not closed on harness proof alone |
| BOE-113 | PR5 D02 landscape tray collapse, zoom-out under deselect X, filters cut off, 1.3 cards | FIXED-UNVERIFIED | Landscape tray-foot grid missing cam/clear areas (PR5) | tests/phone-defects.test.mjs | INT VIS Chromium portrait+landscape QA (qa-phone-defects/fixture, PR #6); DEVICE owed | 9162b3a (PR #6, merge 8d0b79f) | Ian iPhone 17 retest; not closed on harness proof alone |
| BOE-114 | PR5 D03 landscape deployment Start Battle covers Auto-deploy, tap starts battle | FIXED-UNVERIFIED | Sticky Start button overlays deployment controls (PR5) | tests/phone-defects.test.mjs | INT VIS Chromium portrait+landscape QA (qa-phone-defects/fixture, PR #6); DEVICE owed | 9162b3a (PR #6, merge 8d0b79f) | Ian iPhone 17 retest; not closed on harness proof alone |
| BOE-115 | PR5 D04 portrait tray collapse/general medallion under other buttons, untappable | FIXED-UNVERIFIED | Portrait tray overlap (PR5) | tests/phone-defects.test.mjs | INT VIS Chromium portrait+landscape QA (qa-phone-defects/fixture, PR #6); DEVICE owed | 9162b3a (PR #6, merge 8d0b79f) | Ian iPhone 17 retest; not closed on harness proof alone |
| BOE-116 | PR5 D05 Plevna army order onto works, unit centres walk ~76m from men, 8 infantry affected | FIXED-UNVERIFIED | wallPath branch moved unit centre then returned before updating men (93m lag reproduced) | tests/d05-wallpath-men.test.mjs RG | INT red-green centre-men test; DEVICE owed | f9e4687 (PR #10, merge 592e886) | Ian device confirm on Plevna works order |
| BOE-117 | PR5 D06 Posada side A lost 43-48s king out | FIXED-UNVERIFIED | Pre-fix 614eda6: fences non-solid, king ride-through | tests/posada-barricades.test.mjs RG | INT merged-tree AI-vs-AI 20 seeds Wallachia 8/20 median371s | 81209f3 | Stale vs current; Ian playtest both sides owed |
| BOE-118 | PR5 D07 idle Ottoman loses Targoviste 22s, advance-only Wallachia dawn defeat 11min | FIXED-UNVERIFIED | Pre-fix 614eda6: pickets south, alarm saturation, ride straight to tent | tests/targoviste-raid.test.mjs (alarm staging, blockers, picket delay, burn rate); placement pin removed in #47 | INT burn0.17 seeds1-6 Wallachia2/6 median108.5s, full20 running | 474a293 | Stale duration; final 20-seed + idle Ottoman recheck owed |
| BOE-119 | PR5 D08 card men/morale bars under 1px, portrait 0-12px | FIXED-UNVERIFIED | Flex shrink in fixed-height card (PR5) | NONE | INT VIS Chromium portrait+landscape QA (qa-phone-defects/fixture, PR #6); DEVICE owed | 9162b3a (PR #6, merge 8d0b79f) | Ian iPhone 17 retest; not closed on harness proof alone |
| BOE-120 | PR5 D09 formation dropdown 78px truncated text | FIXED-UNVERIFIED | Fixed width too narrow (PR5) | tests/playtest-bugs.test.mjs 'formation dropdown is wide enough to read the current formation' | INT PR #11 gate + touch QA; DEVICE owed | 3a954ed (PR #11, merge b6a4559) | Ian iPhone 17 retest; not closed on tests alone |
| BOE-121 | PR5 D10 panel duplicate men/morale, long state squeezes name | FIXED-UNVERIFIED | Duplicate readouts layout (PR5) | NONE | INT PR #11 gate + touch QA; DEVICE owed | 3a954ed (PR #11, merge b6a4559) | Ian iPhone 17 retest; not closed on tests alone |
| BOE-122 | PR5 D11 toasts/advisor cover panel and stat card | FIXED-UNVERIFIED | Overlay stacking (PR5) | NONE | INT VIS Chromium portrait+landscape QA (qa-phone-defects/fixture, PR #6); DEVICE owed | 9162b3a (PR #6, merge 8d0b79f) | Ian iPhone 17 retest; not closed on harness proof alone |
| BOE-123 | PR5 D12 top bar resizes mid-battle phones/siege | FIXED-UNVERIFIED | Objective hide/routing text reflow (PR5) | NONE | INT VIS Chromium portrait+landscape QA (qa-phone-defects/fixture, PR #6); DEVICE owed | 9162b3a (PR #6, merge 8d0b79f) | Ian iPhone 17 retest; not closed on harness proof alone |
| BOE-124 | PR5 D13 developer text in player UI menu/pause/stat card | FIXED-UNVERIFIED | Debug strings shipped (PR5) | tests/playtest-bugs.test.mjs 'dev notes scrubbed from player text' | INT PR #11 gate + touch QA; DEVICE owed | 3a954ed (PR #11, merge b6a4559) | Ian iPhone 17 retest; not closed on tests alone |
| BOE-125 | PR5 D14 Plevna bright white uncoloured bush object | FIXED-UNVERIFIED | No authored woods => zero planned trees, placeholder InstancedMesh instance left at identity, white canopy at origin | tests/lane-b-render.test.mjs D14 | VIS before/after Chromium shots (qa-lane-b.mjs); RG zero-scale assertion | 3a954ed (PR #11, merge b6a4559) | Ian eyeball Plevna origin |
| BOE-126 | PR5 D15 Calugareni arrow trail slabs thick at close zoom | FIXED-UNVERIFIED | Fixed world-width ribbon, no camera-distance cap | tests/trails.test.mjs D15 trailWidthAt | VIS before/after Chromium shots; shader mirrors helper | 3a954ed (PR #11, merge b6a4559) | Ian eyeball close-zoom volleys |
| BOE-127 | PR5 D16 Posada Hungarian archer/crossbow formation dropdown blank column | FIXED-UNVERIFIED | Spawn formation column not in hungarianArcher/crossbowman def formations | tests/data-registry.test.mjs D16 spawn-formation sweep | RG qa-lane-b dropdown value '' before, column after; VIS | 3a954ed (PR #11, merge b6a4559) | Ian eyeball dropdown |
| BOE-128 | PR5 D17 enemy cloth near black, flag icons mostly white vs routing white | FIXED-UNVERIFIED | Enemy cloth x0.78 dim, no emissive; white-field icons unbounded, flash chip plain white | tests/lane-b-render.test.mjs D17, tests/flags.test.mjs | VIS before/after Chromium shots | 3a954ed (PR #11, merge b6a4559) | Ian eyeball night/shade flags |
| BOE-129 | PR5 D18 touch targets under 44px deployment/rotate/order/briefing chips | FIXED-UNVERIFIED | CSS target sizes (PR5) | tests/phone-defects.test.mjs | INT VIS Chromium portrait+landscape QA (qa-phone-defects/fixture, PR #6); DEVICE owed | 9162b3a (PR #6, merge 8d0b79f) | Ian iPhone 17 retest; not closed on harness proof alone |
| BOE-130 | PR5 D19 briefing To Battle far below fold phones/desktop | FIXED-UNVERIFIED | Briefing length/layout (PR5) | tests/phone-defects.test.mjs | INT VIS Chromium portrait+landscape QA (qa-phone-defects/fixture, PR #6); DEVICE owed | 9162b3a (PR #6, merge 8d0b79f) | Ian iPhone 17 retest; not closed on harness proof alone |
| BOE-131 | PR5 D20 card long states cut mid-line | FIXED-UNVERIFIED | Card text truncation (PR5) | NONE | INT PR #11 gate + touch QA; DEVICE owed | 3a954ed (PR #11, merge b6a4559) | Ian iPhone 17 retest; not closed on tests alone |
| BOE-132 | PR5 D21 More/Withdraw tooltips cover formation dropdown | FIXED-UNVERIFIED | Tooltip placement (PR5) | NONE | INT PR #11 gate + touch QA; DEVICE owed | 3a954ed (PR #11, merge b6a4559) | Ian iPhone 17 retest; not closed on tests alone |
| BOE-133 | PR5 D22 strength bar always red player blue enemy vs flag colours | FIXED-UNVERIFIED | Hardcoded bar colours (PR5) | NONE | INT PR #11 gate + touch QA; DEVICE owed | 3a954ed (PR #11, merge b6a4559) | Ian iPhone 17 retest; not closed on tests alone |
| BOE-134 | PR5 D23 phone help/deployment text says mouse/WASD | FIXED-UNVERIFIED | Desktop copy on touch (PR5) | tests/phone-defects.test.mjs | INT VIS Chromium portrait+landscape QA (qa-phone-defects/fixture, PR #6); DEVICE owed | 9162b3a (PR #6, merge 8d0b79f) | Ian iPhone 17 retest; not closed on harness proof alone |
| BOE-135 | PR5 D24 results Rematch/Exit below fold, always landscape | FIXED-UNVERIFIED | Results layout height (PR5) | tests/phone-defects.test.mjs | INT VIS Chromium portrait+landscape QA (qa-phone-defects/fixture, PR #6); DEVICE owed | 9162b3a (PR #6, merge 8d0b79f) | Ian iPhone 17 retest; not closed on harness proof alone |
| BOE-136 | PR5 D25 archived battles listed, Twelve historical battles intro | FIXED-UNVERIFIED | Pre-menu-trim 614eda6 | tests/menu-trim.test.mjs RG | INT kept5 menu exact, archived7 hidden reversible | 0930da4 + 3a954ed (PR #11, merge b6a4559) | Stale; Ian menu eyeball owed |
| BOE-137 | PR5 D26 phone battlefield soft Low quality 1x pixel ratio | OPEN | Design choice, real phone check needed (PR5) | NONE | VIS PR5; OWED device | NONE | Ian iPhone verdict on Low/1x softness; unchanged Dec 30, no fix landed |
| BOE-138 | PR5 D27 Calugareni Ottoman objective ends with Wallachian phase goal | FIXED-UNVERIFIED | objectiveText appended Wallachian phases for both sides | tests/lane-b-render.test.mjs D27 | RG qa-lane-b objective FAIL before, side-specific after; VIS | 3a954ed (PR #11, merge b6a4559) | Ian eyeball Ottoman objective |
| BOE-139 | PR5 D28 Plevna Romanian flag cloth mirrored vs icon | FIXED-UNVERIFIED | DoubleSide plane mirrors texture on reverse face | tests/lane-b-render.test.mjs D28 shader flip | VIS tricolour front/reverse shots | 3a954ed (PR #11, merge b6a4559) | Ian eyeball tricolour both sides |
| BOE-140 | PR5 D29 siege gate flag icons large opaque covering men close zoom | FIXED-UNVERIFIED | Icon opacity floor 0.22 and 1.7m width floor at close zoom; fade updated only on sim ticks, so paused gate inspection kept tactical icons; wall/gate units no earlier fade | tests/lane-b-render.test.mjs D29 | VIS before/after gate close shots | 3a954ed (PR #11, merge b6a4559) | Ian eyeball gate close zoom |
| BOE-141 | PR5 D30 Targoviste black/grey bands past map edge close zoom | FIXED-UNVERIFIED | Backdrop hill cones could reach ~210m from centre into apron; apron ring normals area-weighted banding, coarse near rings | tests/lane-b-render.test.mjs D30 | VIS before/after edge shots | 3a954ed (PR #11, merge b6a4559) | Ian eyeball map edges at night |
| BOE-142 | Smoke wind not seeded: bankSerial feeds musket accuracy, same-seed rematch can differ | FIXED-UNVERIFIED | SmokeBank wind from construction serial, densityAt feeds musket accuracy | tests/smoke-wind-seed.test.mjs (3, red before/green after) | INT same-seed wind+density identical after intervening battles; PR #14 gate+compare green | 08bbd1f (PR #14, merge ac0aac1) | Ian acceptance; whole-battle same-seed hash on device not claimed |
| BOE-143 | startScenario('test') silently starts first menu battle (Sarmizegetusa when written, Posada later) | FIXED-UNVERIFIED | Unknown/test id fell through to first menu scenario; PR #36 maps test/custom to field battle and throws on unknown id | tests/start-scenario-id.test.mjs (4, red before/green after) | INT PR #36 CI 15/15, review PASS on 5c59aef, battle score INCONCLUSIVE 96.7 to 96.7 | 5c59aef (PR #36, merge f0b3b2c) | Ian acceptance; debug/QA entry point, no player path changed |
