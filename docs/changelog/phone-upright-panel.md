## agent/phone-upright-panel - upright phone selection keeps the field visible (#19)

- Portrait (402x874) with a regiment selected: the unit tray yields
  its card row to the selected panel (pause/speed/camera/medallion/
  clear stay in the tray foot; cards return on deselect), the
  controls hint and rotate tip yield while orders are open (the
  advisor stays), and the compact panel keeps Run/Halt/Fire/Melee/
  Formation/More and every secondary order one tap away. Stat
  tiles sit behind More, with the full card.
  The same compact panel applies sideways, where stat rows were
  clipped. Laptop layout unchanged. CSS only (`index.html`).
- Geometry (real Chrome, custom seed 5, HUD-zone union sampled):
  portrait clear battlefield 23.8% -> 52.1% (one selected),
  22.5% -> 49.7% (five at the opening camera); sideways
  40.4% -> 47.2% (one), five 47.1%. Desktop panel/tray
  rectangles identical before and after. Selected centres clear of the panel; required
  buttons reachable without scrolling, all panel buttons >=44px,
  no clipped button text or stat rows.
- New suite `tests/phone-upright-panel.test.mjs` (3 tests).
  Before/after screenshots: `~/workspace/boe-shots-19/`.
- Remaining gap: Ian's check on his real phone is still the gate;
  figures are Chrome at phone size, not a device. Switching
  regiments by card now takes a deselect first (or tap the
  regiment on the field) while upright.
- Review fix (#92): sideways stat bars are two columns with a
  48px right margin, clear of the 44px close button; four
  columns put the ammunition figure under it. The suite now
  asserts no stat figure overlaps any panel button, upright
  and sideways. The compact panel also applies to tablets
  held sideways.
