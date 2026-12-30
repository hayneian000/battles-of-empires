## agent/sim-battle-length - late battles re-engage instead of regrouping to dusk

- AI-vs-AI scorer seeds 1-24: median 593s, 11/24 past 600s, 4 to
  dusk. Cause (seed 14 timeline): after ~400s both armies regroup
  toward their own edges and re-approach too slowly; even in contact,
  standoff volleys cannot reach the 26% collapse line before dusk.
- New pure `reengageWanted` in ai.ts: from 480s, separated rout-battle
  armies march back into contact. Defenders and non-rout objectives
  exempt. Rebased on #15: the 540s point-blank press was dropped - it
  duplicated #15's finish block and lost to an idle player (seed
  16001 idle-a); finishing is finishLevel's job. The march itself is
  strength-guarded: a weaker or nearly-broken army does not press.
- New tests/ai-reengage.test.mjs.
