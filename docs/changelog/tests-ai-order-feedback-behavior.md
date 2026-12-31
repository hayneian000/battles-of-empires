# AI order-feedback wiring tests become behavior tests (#43 step 5)

The source-text wiring test at the end of
`tests/ai-order-feedback.test.mjs` is replaced by
`tests/ai-order-feedback-behavior.test.mjs`, which drives the real
game: committed reserve/counterattack advance after their trigger
clears while uncommitted ones wait, flank cavalry keeps a near-equal
target, square/testudo form and unform across their hysteresis
bands, move/attack order acks and the preview BLOCKED reason name
distance/target/cause, and the rout reason reaches toast, unit
card, selected panel and journal. Pure-rule tests stay in
`ai-order-feedback.test.mjs`. Tests only; no game code changed.

Review follow-up: three rules the first version only checked with
hand-made snapshots or pure functions now drive the real game - a
regiment routs and the journal entry names why, it rallies and the
journal entry names the stored rally reason, and an uncommitted
reserve commits once enough friends are in melee contact (and waits
with nobody engaged).
