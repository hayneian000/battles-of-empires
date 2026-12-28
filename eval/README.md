# Battle scorer

Plays the 1700s custom battle many times without a screen and turns the
results into one score out of 100. Targets live in `config.json`.

| Part | On target when |
|---|---|
| length | AI battles last 5 to 10 minutes |
| resolved | battles end before the dusk cutoff |
| balance | neither side wins nearly every time |
| punishesIdle | a player who gives no orders loses |
| beatsRush | a player who only charges usually loses |

A change is judged on the same seeds as the version it would replace:
KEEP, REJECT or INCONCLUSIVE. INCONCLUSIVE means seed luck could explain
the difference, so it is not evidence of a gain.

**Limit:** this catches regressions. It cannot tell whether a battle feels
good, and the current game already scores well on most parts. Ian's play
test decides feel.

    node eval/score.mjs run --out base.json
    node eval/score.mjs show base.json

Builders never edit this folder in a PR that touches the game.
