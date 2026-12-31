## agent/tests-formation-move-behavior - #43 step 6 piece 2: formation movement in the real game

The six steering tests in `tests/formation-move.test.mjs` no longer
run the copied mirror (`stepUnit`/`runSim`/`applySeparation` from
`tests/move-anim-harness.mjs`). Wheel, about-face, column/line
transitions, square move and the five heading cases run in the real
charge lab in headless Chrome; the narrow gap is a wide regiment
ordered through the real siege gate, folding to max |x| 6.2 m in
the gate and reforming to 14.8 m after. The file moves from the
unit group to the app group. Pure checks (slot assignment, fold,
wheel rate, stuck recovery, priority routes) and the orders-wiring
source-text test are unchanged; the harness import remains for
those fixtures until pieces 3-4.

Measured: wheel settles 2.75 s, max facing step 0.156 rad/0.25 s,
slot err95 0.28 m; about-face arrives 16.75 s, total turn 3.14 rad,
efficiency 0.954; transitions crossing 0.0%/0.4%, slot err95
0.27 m; square (lineInfRed now, the mirror let legionary form a
square its formation list forbids) extent 13.8x13.9 m; heading
cases efficiency 0.961, heading error 0. Throwaway-break proof:
flipping the man-to-slot step sign in a throwaway copy of
`src/movement.ts` fails wheel, about-face, transitions and square
(gap/seeded did not finish inside a 240 s timeout under that break
because men never dress). Reverted; tests/docs only, no `src/`
change. Local file run 12/12; it is slower than the mirror version
(app harness + real sim, gap test is the long pole at ~12 s).
