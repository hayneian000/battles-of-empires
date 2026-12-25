## agent/stat-card - Total War-style unit stat card, derived from sim numbers

Ian asked for our version of the Total War stat card. The sim has no
TW stat block, so every card value is a stated rescaling of a real
sim quantity - no invented stats. Full derivation table is in the
header of `src/stat-card.ts`; every row/trait on the card taps open
to its raw sim inputs and formula (hover title on desktop too).

### Derivation (summary)

- Armour `round(100*armor)`, Shield `round(100*shield)`,
  Leadership `morale + doctrine morale`, Speed walk m/s (run x1.95
  foot / x1.62 mounted, guns capped 1.5), Quality `round(100*quality)`.
- Melee Attack `round(50*melee*quality*meleeMult)` (combat grind
  power rescaled), Weapon Strength `round(50*melee)`,
  Armour-Piercing `ap` as %, Charge Bonus `round(50*charge*chargeMult)`.
- Melee Defence `round(50*quality/(1-0.42*armor))` - labelled a
  derived index on the card: the sim has no separate defence stat.
- Bonus vs Cavalry `round(50*(mult-1))` from the exact best-case
  frontal formed multiplier (spear x1.6, presented pikes via
  `pikeMeleeFactor`, schiltron x1.25, square/schiltron hedge x1.8),
  conditions named. Charge Defence vs Cav = % of charge-impact
  casualties removed in the best stance (square/shieldwall/schiltron
  88%, braced spear 65%, frontal cohesive pike 78%).
- Missile: range m, reload `weapon.reload*reloadMult/clamp(quality,
  0.7,1.3)` s (pilum = one volley), ammo volleys (x doctrine),
  penetration %, Accuracy `round(100*quality/sigma*missileQuality)`,
  trajectory from arc. Artillery: range/reload/guns/canister/ammo
  (40 shells)/projectile with real spread sigmas.
- Health = men alive / initial (no per-man HP exists). Kills are
  tracked per unit already; XP does not exist in the sim, so rank
  0-8 is derived from kills per initial man (thresholds
  0.2/0.4/0.7/1.1/1.6/2.3/3.2/4.4) and labelled display-only, no
  sim bonus. Points = `data/points.ts unitValue`.
- Foot Charge Bonus tooltip admits the charge-impact model is
  mounted-only; shield tooltip admits shields have no melee effect.
  Honest gaps stay visible instead of being papered over.

### Surfaces (modular: new `src/stat-card.ts`, one-line hooks)

- Selected unit: More - Stat Card expands the panel with the full
  card (live men/health/morale/fatigue/kills/lost/XP/ammo refresh on
  the existing diff tick, no rebuild). Panel widens/scrolls inside
  its own box above the tray; portrait and landscape rules in the
  injected CSS, index.html untouched.
- Briefing: roster chips for every distinct unit type on both sides
  (count x name, men, points) under the deployment map, tap opens
  the card with that side's doctrine traits/mods.
- Custom builder: Stats button per row (men at current
  troops-per-unit). Also revived the builder rows container, which
  was missing from the setup card while its CSS/logic remained -
  injected from menu.ts, not index.html.
- Arena: Unit A/B stat card buttons in setup (current picks, arena
  scale/formation noted) and Card A/Card B live buttons in the arena
  panel.
- Card is a modal sheet on briefing/builder/arena (backdrop/Esc/
  close), inline in the selected panel in battle.

### Tests / proof

- `tests/stat-card.test.mjs`: every one of the 117 unit defs renders
  a complete finite card, formulas pinned, monotonicity in every sim
  input, anti-cav/charge-defence factors vs sim constants, XP rank
  monotonic/capped/per-man fair, trait conditions.
- `scripts/qa-stat-card.mjs`: headless screenshots (desktop +
  mobile portrait/landscape) of melee/missile/cavalry/artillery/pike
  cards, tap-expand in battle, briefing roster, builder, arena;
  overlap assertions for panel vs tray/touch column.

### Compact selected panel (Ian: duplicated Eager/holding/formation/melee wall)

- Compact (default): ONE header line (name, men alive/initial,
  morale, single state word), icon bars for health/morale/fatigue/
  ammo (XP rank when no ammo), 4-tile stat grid (Armour/Melee/
  Charge/Range-or-vs-Cav-or-Shield, tap = formula tip). No morale
  read, behaviour line, mode line, ground/general text - the tray
  card already carries the morale/activity read, so the panel does
  not repeat it (tray lane owns tray cards; this lane only removed
  the panel-side duplicates).
- Orders grouped Move / Fire / Formation (+ Special for scenario
  buttons, Details for More/Less): icon toggles with short visible
  labels, full unambiguous wording in aria-label + data-tip
  (melee/fire mixed counts preserved). Formation dropdown + stance
  in Formation; skirmish retreat + fire drill now in Fire group in
  compact too (were expanded-only). data-act values unchanged.
- Expanded (More): full stat card, then a Details section holding
  the old text (read/behaviour/weapon/mode/general/ground/factors/
  AI plan) - details/tooltip/expand only, nothing duplicated in
  compact. Panel width/max-width fixed so the card actually gets
  its 372px; duplicate panel name hidden (card/compact header is
  the name).
- scripts/qa-melee-mode.mjs updated to read full labels from
  aria-label and the mode line from Details.
- Finish pass: panel sits above the tray (`--tray-h` offset, scrolls
  in its own box) at every breakpoint - the 336/372px widths broke
  the 248px tray reserve and overlapped the tray on desktop/
  landscape (qa-compact-panel 4 overlap fails -> 18/18). Dry-ammo
  button visible label is now "Fight" (aria "Fight in melee") so it
  cannot be confused with the Melee ON/OFF mode toggle; melee-mode
  and target-ammo wiring tests updated to the grouped/short-label
  form.
