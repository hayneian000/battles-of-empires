## agent/tests-historical-balance - remove historical balance tests (#45 PR1)

- Ian Dec 31: same rules every battle, gameplay not bent to keep a
  historical battle balanced. Tests/docs only, no src/.
- Deleted tests/balance-tuning.test.mjs (8 tests fixing historical
  army sizes/winners). Removed Targoviste picket/guard-gap layout
  pins and the tuning-longer wiring test pinning pacing constants.
- Kept shared-rule tests (morale cascade, charge shock, ripple,
  army collapse, reserves) and Targoviste-only code tests (alarm,
  raid blockers, pickets, tent burning) per #45 out-of-scope.
- replay-battles load/replay check untouched.
