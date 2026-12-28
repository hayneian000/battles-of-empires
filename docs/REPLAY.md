# Replay and determinism harness

Records a battle as setup + timestamped player orders, replays it headlessly,
and checks that everything came out the same: winner, end time, casualties per
side, and every unit's and man's final state, bit for bit.

It uses only `window.__game` and the game's own fixed-step sim. No production
code was changed for it.

## Commands

```
# record: a plan with orders, or a plain AI vs AI battle
node scripts/replay-cli.mjs record plan.json --out my.json
node scripts/replay-cli.mjs record targoviste --side ai --seed 42 --out my.json

# replay and compare (exit 0 identical, 1 diverged, 2 bad file)
node scripts/replay-cli.mjs verify docs/replays/example-custom.json
node scripts/replay-cli.mjs verify my.json --fps 30 --speed 3
node scripts/replay-cli.mjs verify my.json --matrix   # all fps x speed

# after an intended balance change: same orders, new result
node scripts/replay-cli.mjs rerecord docs/replays/example-custom.json

node scripts/run-tests.mjs replay     # just these tests
```

A plan is `{ "battle": {...}, "until": 120, "orders": [...] }` with the order
rows below, using `time` in seconds. `until` is optional; without it the battle
runs to its winner.

Battles: `posada targoviste calugareni plevna agincourt custom test siege`.
`test` (Field Battle) is the standard custom map.

## Replay file

Plain JSON, one order per line. Example: `docs/replays/example-custom.json`.

| Field | Meaning |
|---|---|
| `battle` | `id`, `side` (`a`, `b`, or `ai` for AI vs AI), `seed`, `difficulty`, `density` (troops per unit: 1, 1.5, 2), `quality`, `battleNumber` (see limits) |
| `recordedOn` | fingerprints of the game code and of the JavaScript engine's maths |
| `endTick` | last tick; 20 ticks = 1 second |
| `orders` | `tick` (authoritative), `time` (for reading), `type`, `units` (stable ids), and the order's details |
| `checkpoints` | state hash every 10s, so a divergence is placed in time |
| `result` | winner, end time, casualties, state hash, one line per unit |

Order types: `move` (x, z), `attack` (target id; x, z is where it was clicked),
`formation`, `shot` (`round` or `canister`), and `button` for any other panel
action (`run`, `halt`, `fire`, `melee`, `withdraw`, ...).

An order that does not land (wrong target, dead unit, formation the unit lacks)
is refused when recording and reported as a divergence when replaying.

## How it works

- `scripts/replay-headless.mjs` runs the real `src/main.ts` in plain Node. Only
  `WebGLRenderer` and the browser globals are stand-ins.
- `scripts/replay-core.mjs` records, replays and compares. It has no Node
  imports and needs only an object with the `__game` API.
- Replays run in fast-forward (`simulateSampled`) or through the real frame
  loop at a chosen frame rate and speed.
- `result.hash` is `__game.stateHash()`: raw float bits of every unit and man.
  It does not include a loaded shot type or ammo, so a changed `shot` order
  shows once a gun fires with it.

## Limits

1. **Real play cannot be recorded yet.** Only orders issued through the harness
   are captured. See missing hooks.
2. **Exact replay needs the same JavaScript engine family.** Node 22 and
   Chrome 159 round the last digit of `sin`, `exp`, `atan` and others
   differently, and battles amplify it. `verify` prints a note on a mismatch.
3. **Smoke wind is not seeded.** It comes from how many battles the page has
   started (`bankSerial` in `src/art/smoke.ts`) and feeds musket accuracy, so
   the same seed can give a different battle later on the same page
   (Calugareni seed 42: 511.6s as the first battle, 524.2s as the eighth).
   `battleNumber` reproduces this; the API cannot report the number.
4. Any `src` change alters the game fingerprint. The example test then skips;
   the other tests record fresh, so they keep checking determinism.

## Missing hooks

Needed before a player's own battle can be recorded and replayed:

1. **Order listener**, e.g. `__game.onPlayerOrder(cb)`, giving tick, unit ids
   and full arguments. `G.orderLog` keeps only kind, first unit name and time,
   and panel buttons are not logged at all. It must fire from:
   - `issueOrderAt` in `input.ts`
   - `handleOrderButton` in `hud.ts`, plus the formation dropdown and the
     advisor's square and canister buttons, which bypass it
   - `takeControl` in `battle.ts`
   - placement and digging in `deployment.ts`
2. **Full order injection.** `__game.orderMove` takes only x and z; it needs
   facing, width and the Shift "direct" flag. `deployPlace` needs width and
   formation. The file format reserves `facing`, `width` and `direct` and
   refuses them until then.
3. **Battle setup.** Difficulty and battle number cannot be read back, a
   points-built custom army cannot be started, and `startScenario('test')`
   silently starts Sarmizegetusa (`startObserver('test')` is right).
