# Path-reload QA (Lane D, Dec 24 2026)

Proof for (1) the pather routing around placed deployable works and
(2) close reload / square / earthworks clips. Script:
`scripts/qa-path-reload.mjs` (real dist build, deterministic
simulate/snapshot frames, ffmpeg H.264 + ffprobe recorded per clip).
Artifacts (gitignored, outside repo):
`~/workspace/empire-qa-artifacts/path-reload/` - frames, contact
sheets, `*.mp4`, `results.json`; run log
`~/workspace/empire-qa-artifacts/path-reload-qa.log`.

Run: `npm run build && QA_PORT=4293 QA_OUT=~/workspace/empire-qa-artifacts/path-reload node scripts/qa-path-reload.mjs`
(`SCENES_ONLY=earthworks-gap` etc. for a subset rerun.)

## Scenes

- **reload-musket**: custom 1700s line infantry, `forceVolley`
  starts the real reload timer, frames at t=0.2/2/5/8/11/14/17/20/
  23/25 s into the timer. Eyeball (contact sheet viewed): volley
  smoke at t=0.2, muskets grounded muzzle-up through the middle
  frames with front rank kneeling, shoulder/present by t=23-25.
  One dead man in the foreground (return fire before the enemy was
  penned) - staging artifact, not animation.
- **square-close**: line infantry set to square, enemy heavy cavalry
  ordered in from 62m, frames every 2 s. Eyeball: hollow square
  readable from the first frame, face volley smoke as cavalry
  closes, contact + dead horses in the last frames; faces hold
  outward, no backward-facing rank visible at this zoom.
- **earthworks-gap**: deployment phase, two earthworks dug for the
  centre line regiments (works at x=-26/+26, z=87, w=25), battle
  started, foot artillery at (-34,108) ordered to (-34,35) - straight
  line climbs the left earthwork. `pathInfo` probe: routed points
  [(-48,88), (-34,35)], length 79m, worksMetres 3.3 (flank clip
  only; full climb would be ~8.6), reason "flanks over earthwork -
  disordered" - the guns bend around the work's end instead of
  climbing the parapet. Frames show both parapets with the line
  behind them, the centre gap, and the battery marching around the
  left end. (First QA run's check asserted the centre gap
  specifically and failed on this correct around-the-end route;
  check fixed to end-or-gap, scene rerun with SCENES_ONLY: all
  checks PASS, errors 0. The subset rerun overwrote results.json
  with the earthworks scene only; reload/square ffprobe rows are
  from the first full run's log, re-verified with ffprobe after.)

## ffprobe (from results.json, counted frames)

| clip | codec | size | frames | duration | bytes |
|---|---|---|---|---|---|
| reload-musket.mp4 | h264 | 640x400 | 11 | 5.04 s | 205056 |
| square-close.mp4 | h264 | 640x400 | 6 | 2.56 s | 102640 |
| earthworks-gap.mp4 | h264 | 640x400 | 5 | 2.04 s | 59706 |

## Unit regression

`tests/path-works.test.mjs` pins the routing rules headlessly
(gap vs climb per class, cheval horse check, rubble, thin-beam
chord, wide flank, direct warn, rotated, chunked = synchronous);
see docs/changelog/path-reload.md for the cost table.
