# Design notes

## Clean-room behavioral reference

Tuning for the 1700s custom battle (reload cadence, volley raggedness and
misfires, artillery cycle and unlimber time, cavalry closing speed, square
forming time, morale states and rally timing) was informed by a clean-room
behavioral reference study of period battle-game mechanics from public
guides and community knowledge, cross-checked across sources with
confidence labels. No proprietary code, assets, text, or stat tables were
used; all code and assets here are original, and numbers were adapted to
this engine's scale and then verified in simulation. Where reference
mechanics conflicted with legibility (hidden reload state, instant square
bonus, hidden morale math, passive AI artillery), legibility won: reload
and morale state are shown on unit cards, square/testudo bonuses apply
only once the formation has actually formed, and the AI advances its guns
and protects its general.

Era scaling is deliberate: bows shoot faster with arcing fire and weaker
armor penetration; handguns and arquebuses reload far slower than 1700s
muskets; 1877 breech-loaders reload in seconds at several times musket
range, which is why earthworks and cover dominate Grivita. The ratios are
the point: closing under fire costs about one reload cycle, shock beats
attrition, flank beats front.
