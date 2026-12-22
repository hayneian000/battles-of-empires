## agent/codesplit-01 - code-split phase 0 guardrails + phase 1 toast cycle

- Phase 0: scripts/check-imports.mjs (cycles/arrows/size, report-only),
  docs/ownership.json + scripts/check-ownership.mjs, glob test discovery
  (tests/index.mjs registry deleted, count floor 23), changelog-fragment
  policy, publish.py explicit src/** glob.
- Phase 1: src/contracts/events.ts typed bus; sim modules emit
  toast/advisor/sound/marker/results instead of importing hud / touching
  G.audio; hud subscribes. Counts in the phase 1 commit message.
