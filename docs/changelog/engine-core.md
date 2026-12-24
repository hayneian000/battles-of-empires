## agent/engine-core - engine audit + allocation/LOD adoption, determinism preserved

- Typed-array spatial hash + SoA scratch replaces Map-grid rebuilds in
  separation solver/overlap/contact scan; pair order identical, solver
  output bit-identical vs old code on identical inputs (microbench).
- Pooling: separation bodies/refs, particles, scheduled hits, gun
  queue, phys bodies + projectile meshes, fireVolley/melee/casualty
  scratch, traitMods cache, unitWidth cache, order-preview group.
  Splice retirement replaced by order-preserving compaction; RNG
  draw order unchanged.
- Render: per-frame scratch, distance LOD for contact-role split and
  shield litter via new pure src/engine-lod.ts quality profile,
  frustum culling with generous per-unit spheres (was off everywhere),
  partial buffer uploads, particle draw stride on low quality.
- New scripts/bench-engine.mjs (fixed-seed priority battles:
  test/siege/agincourt/plevna/calugareni, perf marks, draw calls,
  state fingerprint) + additive __game.engineStats() probe.
- Docs: docs/ENGINE_AUDIT.md adopt/defer/reject with numbers.
  Worker/WebGPU rejected with reasons; full SoA soldier state,
  aliveMen caching, auto-quality deferred.
- Tests: tests/engine-core.test.mjs (spatial order equivalence,
  determinism, allocation flatline, perf ceiling, LOD gates).
- Bench (45s, seed 424242, low): total sim wall -13%, separation
  -25%, draw calls/tris down in 4/5 battles, state fingerprints
  identical 5/5 before/after. Numbers in docs/ENGINE_AUDIT.md.
- Remaining gaps: device frame-time gate is Ian's iPhone/MacBook;
  bench wall times on contended VM are comparative only.
