# Units go round low stone walls (#75)

A regiment ordered across the custom map's 52x3m stone wall marched
straight at it, pushed against it, then gave up: the planned route
crossed the wall. The 2m terrain bake did block the wall's row, but
the 4m path grid sampled only every second bake row, and this wall's
blocked row fell between two path rows, so the planner saw clear
ground where collision saw a wall.

An A* edge now checks the bake cells between its two nodes: an edge
crossing impassable bake ground is barred, and segment cost checks
blocked ground every metre so string pulling cannot shortcut back
through. Thin walls, buildings and deep water can no longer hide
between path rows.
Every unit goes round a low stone wall, per Ian's decision; nobody
climbs it.

Review then found routes rounding an end only 2m out, inside the
2.2m radius collision holds a unit centre off a wall face, so the
centre snagged at the corner and the order dropped. Clearance
distances now come from a distance transform of the bake itself
(between-row cells included), not just impassable path nodes, and
a segment passing within the collision radius of blocked ground
is clearance-blocked, so string pulling and the straight shortcut
cannot cut a corner the centre cannot walk. Endpoint samples are
exempt, so a unit beside a wall can still leave and a destination
at its foot can still be reached.

Proved by tests/stone-wall-route.test.mjs: the three orders from
#75 at their exact coordinates, the reverse of the third, and
three varied orders that snagged at an end, for line infantry,
heavy cavalry and foot artillery. The planned route must also
stay out of the wall's 2.2m collision margin. All arrive.
