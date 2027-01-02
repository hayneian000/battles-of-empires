# Move line draws the real route (#115 Part A)

The move line and destination oval showed only the next bend of a
routed order, then jumped ahead at each bend: `orderDestination` in
render.ts read `destX`/`destZ`, which hold the current waypoint.

`orders.ts` now exposes `remainingRouteFor`: every bend still to walk
plus the final spot the unit will really end at (the nearest
reachable point when the ordered spot cannot be reached), or null
once arrived/halted. The line follows every remaining bend to that
final spot, and the oval and facing tick sit there from the moment
the order is given. A new order, halt, rout or arrival updates or
clears them; attack orders and wall walks are unchanged. A
destination rewritten without a new route (combat burst-through)
still draws straight to that destination, never a stale final spot.

Proved by tests/move-line-route.test.mjs (two-bend route, no jump at
a bend, unreachable, pending/holding, clearing, attack/wall
unchanged) and screenshots in docs/qa/move-line-115/.

Part B of #115, the pathfinding eval, is separate work.
