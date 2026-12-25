# Proof clips - melee / collision motion proof

Generated 2026-12-22 by `scripts/qa-proof-clips.mjs`
(`npm run build && QA_PORT=4277 node scripts/qa-proof-clips.mjs`).
Companion to the qa-proof2 stills; these are the owed motion clips.

How to read them: deterministic frame capture, not a screen recording.
Each frame steps the sim by the clip's dt sim-seconds (`__game.simulate`,
0.5 melee-contact / 1.0 others, see results JSON) and snapshots
the canvas, encoded at a per-clip fps for ~4x realtime motion.
560x350, quality=low, canvas only (no HUD). Every non-pair unit is
teleported >230m away so nothing third-party shoots or charges into
the proof. Videos and contact strips are gitignored; this index and
`docs/qa/qa-proof-clips-results.json` are the committed record.
Casualty totals are whole-battle (isolated background units still skirmish at range); the men column is the proof pair only.

| Clip | Scenario | Pair | Length | Outcome |
|---|---|---|---|---|
| [melee-contact.mp4](melee-contact.mp4) | Melee contact / hand-to-hand (Hastings shieldwall vs Norman infantry) | Fyrd (Gyrth, west) vs Norman Infantry | 36 frames, 18s sim, 4.5s clip, 0.25MB | contact frame 9, casualties 0->5, men 76v60 -> 73v58 |
| [overhang-wide-vs-narrow.mp4](overhang-wide-vs-narrow.mp4) | Wide-vs-narrow overhang fold (1700s line vs column) | Line Infantry vs Line Infantry | 22 frames, 22s sim, 5.5s clip, 0.26MB | contact frame 2, casualties 0->98, men 64v64 -> 26v23 |
| [matched-1v1.mp4](matched-1v1.mp4) | Matched 1v1 (identical line infantry, line vs line) | Line Infantry vs Line Infantry | 18 frames, 18s sim, 4.5s clip, 0.25MB | contact frame 0, casualties 0->85, men 64v64 -> 25v49 |
| [roman-face-to-face.mp4](roman-face-to-face.mp4) | Roman face-to-face (Sarmizegetusa legionaries vs Dacian warriors) | Legionaries vs Dacian Warriors | 18 frames, 18s sim, 4.5s clip, 0.29MB | contact frame 4, casualties 0->35, men 72v64 -> 66v48 |
| [cav-vs-square.mp4](cav-vs-square.mp4) | Cavalry vs square (1700s infantry square vs enemy cavalry) | Line Infantry vs Heavy Cavalry | 22 frames, 22s sim, 5.5s clip, 0.34MB | contact frame 7, casualties 0->52, men 64v36 -> 48v28 |

## What each clip proves

### melee-contact

Two formed units close, front ranks meet and fight hand-to-hand at weapon reach: men seek individual opponents, the line churns without interpenetrating into one blob, casualties accrue in contact.

![melee-contact approach/contact/late](melee-contact-contact.jpg)

Strip frames: 2, 9, 35 (approach / first contact / late). Collision at end: severe overlaps 8/1133 men (overlapPairs 152, per100 13.42).

### overhang-wide-vs-narrow

A wide line meeting a narrow column head-on: the overhanging wings beyond the column frontage fold around its flanks instead of queueing behind their own front rank (overhang-fold acceptance, tests/overhang-fold.test.mjs). Equal men (64v64); both units were wrecked in the exchange (26v23 at clip end), so the fold is visible but did not produce a cheap win here.

![overhang-wide-vs-narrow approach/contact/late](overhang-wide-vs-narrow-contact.jpg)

Strip frames: 2, 21 (approach / first contact / late). Collision at end: severe overlaps 16/992 men (overlapPairs 110, per100 11.09).

### matched-1v1

Control case: two identical units in identical formation meet head-on - no fold, no flank wrap, contact is front-rank to front-rank. Baseline the overhang clip is judged against. Outcome was lopsided (64v64 -> 25v49, one side routed after the point-blank exchange): identical units do not guarantee an even trade.

![matched-1v1 approach/contact/late](matched-1v1-contact.jpg)

Strip frames: 2, 0, 17 (approach / first contact / late). Collision at end: severe overlaps 23/1005 men (overlapPairs 95, per100 9.45).

### roman-face-to-face

Legionaries and Dacian warriors advance into face-to-face contact and fight at sword reach with dressed ranks behind the contact line - the Roman-era melee read (shields, pila-era kit) at close camera.

![roman-face-to-face approach/contact/late](roman-face-to-face-contact.jpg)

Strip frames: 2, 4, 17 (approach / first contact / late). Collision at end: severe overlaps 3/1221 men (overlapPairs 50, per100 4.1).

### cav-vs-square

Cavalry charges a formed, standing infantry square: the charge churns on the square face instead of riding through, cavalry recoils (36->28, gap reopens to 46m) and the square re-dresses. Not bloodless: square lost 64->48 men in the exchange.

![cav-vs-square approach/contact/late](cav-vs-square-contact.jpg)

Strip frames: 2, 7, 21 (approach / first contact / late). Collision at end: severe overlaps 16/1038 men (overlapPairs 106, per100 10.21).

