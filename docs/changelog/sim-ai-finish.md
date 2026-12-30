## agent/sim-ai-finish - AI closes in and finishes a decided battle

- Idle-b scorer seeds 1-6: AI won 2/6 only at dusk (720.05s) and
  after 695s in 2 more. Once ahead it held volley standoff and ground
  too slowly to break the idle army.
- New pure `finishLevel` in ai.ts: in a rout battle, an attacking or
  even-terms AI that is clearly ahead (foe at 62% fighting or less and
  outnumbered by 22%, or late and ahead) closes to point-blank volley
  range; dry/missile-less troops and cavalry charge. Designated
  defenders keep their ground; non-rout objectives unchanged.
- New tests/ai-finish.test.mjs (4 tests).
