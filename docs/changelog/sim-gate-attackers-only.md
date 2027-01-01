## agent/sim-gate-attackers-only - defenders no longer knock down their own gate (#109)

- Gate loop in `src/movement.ts` counted any infantry within 15m;
  siege Gate Archers spawn 6m inside the gate, so the garrison
  broke its own gate (520 to 370 hp in 30s, idle attacker wins).
  Now the defending side (b in siege, fort, Sarmizegetusa) cannot
  force its own gate; the arena wall gate has no defender, so
  either side can force it (review fix: side b advancing in the
  arena was stalemated).
- New `tests/gate-attackers-only.test.mjs`: defenders at gate 30s
  leave hp unchanged, attacker foot at gate damages it, and arena
  side b at the wall gate damages it. Failed before (370 / arena
  hp unchanged), passes after. Idle-attacker bench 300s: gate
  520 hp, standing, no winner.
