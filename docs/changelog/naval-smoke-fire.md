## agent/art-sea-smoke-fire - broadsides, explosions and sinkings at sea

- Sea battles draw smoke and fire with the land game's
  `src/art/powder-fx.ts`, scaled up for ships. It gained water columns,
  foam and glowing soot. The land battle looks the same.
- New `src/naval/powder.ts` (what each thing looks like) and
  `src/naval/debris.ts` (splinters, planks and spars that float, then sink).
  `effects.ts` keeps the timing and the sound.
- Broadsides: a flash at each gun that lights the water, and a rolling
  bank of smoke. Misses throw up water; hits throw splinters and sparks;
  chain shot tears cloth from the sails.
- Hurt ships burn from more places as the hull fails, and the fire moves
  with the ship.
- A magazine explosion breaks the hull in two. Other ships list, then go
  down by the bow or the stern, leaving foam and wreckage.
- The view shakes a little near an explosion, off with reduced motion.
- `docs/ownership.json`: naval may now import render.
- Battle rules (`src/naval/battle.ts`) are not touched.
- Not tested: frame rate on a real phone.
