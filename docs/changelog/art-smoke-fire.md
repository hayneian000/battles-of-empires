## agent/art-smoke-fire - lit gun smoke, muzzle flash and real flames

- New `src/art/powder-fx.ts` draws gun smoke, a flash at every muzzle,
  cannon fire, flames and sparks in one draw call. Smoke is lit by the
  battle's sun and sky, takes its haze and glows near fire.
- `src/art/smoke.ts` keeps the bank `densityAt()` reads for musket
  accuracy, unchanged. It is no longer drawn.
- Campfires, burning tents and burning stores use the same flames. The
  orange cone and the orange dots at a regiment's centre are gone.
- Puffs are sized in metres. Before, a sharp phone screen drew them small.
- Low quality draws fewer, larger puffs.
- `tests/powder-fx.test.mjs`: density matches the old file, quality never
  changes it, same shots draw the same picture, limits hold.
- Not tested: frame rate on a real phone.
