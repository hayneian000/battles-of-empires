# Changelog fragments (code-split phase 0, scope 3.5)

Agents never edit `docs/ROLLING_CHANGELOG.md` or `docs/GAPS.md` directly -
they are shared ledgers and a merge-conflict surface. Instead each branch
writes one fragment:

```
docs/changelog/<branch-slug>.md     e.g. docs/changelog/codesplit-01.md
```

Fragment format: a `## <branch> - <one-line summary>` heading, then short
bullets (what changed, gate/QA evidence, remaining gaps). One file per
branch, so parallel branches never conflict here.

At merge, the integrator folds the fragment into `docs/ROLLING_CHANGELOG.md`
(and any gap notes into `docs/GAPS.md`), then deletes the fragment in the
merge commit. A fragment still present on main means it has not been
folded yet.

## Artifacts

QA result JSON, screenshots, contact sheets and videos are not committed:
they are gitignored (`docs/qa/screenshots/`, `docs/qa/videos/`,
`docs/qa/*results*.json`, `*.webm`, `*.log`) and live under
`~/workspace/empire-qa-artifacts/<branch>/` or are sent to Ian as files.
Reports link the artifact path; nothing generated is a merge surface.
