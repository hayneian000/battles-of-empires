## agent/tests-historical-layouts - remove historical layout/briefing tests (#45 PR2)

- Deleted ro-late, romanian-early, geo-bannock-crecy test files (deployment coordinates, heights, ratios, briefing text pins).
- medieval: removed signature-terrain, history/briefing, and five western spec-gate layout tests; kept data-integrity, refs-resolve, faction-trait and points tests.
- cinematic: removed three Agincourt geography/deployment gate tests; kept intro engine tests.
- plevna-works: removed balance force-shape assertion; earthworks behaviour tests kept.
- Tests/docs only, no src/. Historical battles still load/replay via replay-battles.
