## agent/plevna-works - Plevna Ottoman engineered works + orientation audit

Research (web/public sources, checked Dec 23 2026):
- Tiered works: Britannica 1911 - trenches 4 ft deep, redoubt command
  10-16 ft, parapets ~14 ft thick, flank trenches plus "in some cases
  two lines of trench to the front, thus giving three tiers of fire";
  two wings + general reserve organisation.
  https://en.wikisource.org/wiki/1911_Encyclop%C3%A6dia_Britannica/Plevna
- Connected system: by 1 Sept the commanding positions "had been
  crowned with works and were connected by a series of rifle-pits and
  trenches" (Decisive Battles Since Waterloo, ch. XXI).
  https://en.wikisource.org/wiki/Decisive_Battles_Since_Waterloo/Chapter_21
- Covered ways: contemporary correspondence - "the redoubts are all
  connected by deep trenches or covered ways", pickets in slight
  trenches in front (MacGahan/Forbes war correspondence, 1878).
  https://dn710800.ca.archive.org/0/items/warcorresponden02macggoog/warcorresponden02macggoog_djvu.txt
- Two mutually supportive Grivitsa redoubts, ~1,000-man garrisons,
  ditch + thick parapet, chief engineer Tefik Pasha, covered trenches
  linking the Janik Bair redoubts, mutual-support fields of fire
  (Warfare History Network summary; dimensions there run larger than
  Britannica/Fiebeger - treated as upper-bound popular figures).
  https://warfarehistorynetwork.com/article/plevna-under-seige/
- Profile: Fiebeger, Field Fortification (1903) - Turkish parapets at
  Plevna up to 16.5 ft thick, banquette in the counterscarp.
  https://archive.org/stream/atextbookonfiel03fiebgoog/atextbookonfiel03fiebgoog_djvu.txt
- Counterweight: The Times correspondent entering Plevna 11 Dec 1877
  found works "practically uninjured" by shellfire, bomb-proof shelters
  in the pit walls, outpost pits, but "no double lines of infantry
  trenches" where he inspected - so double lines are sector-dependent
  (Britannica's "in some cases"), not a uniform system. Modelled as
  tiers at the two Grivitsa redoubts only, stated as reconstruction.
  https://library.xtreamfmstories.com/read/imperialism-and-mr-gladstone-1876-1887-pg53354?c=11
- WIRE VERDICT - NO barbed wire at Plevna: first battlefield use is
  Spanish-American War (Santiago, 1898), then Boer War extensively;
  British manuals of the 1880s are the first to describe stringing it.
  The 1877 obstacle belt is abatis/stakes/ditch only; no wire feature
  or label added.
  https://en.wikipedia.org/wiki/Barbed_wire
  https://encyclopedia.1914-1918-online.net/article/barbed-wire/
- Counterattacks: Romanians took Grivitsa after four assaults and
  "repelled three counterattacks" the next day - the reserve echelon
  behind the support trench is that force.
  https://wiki-gateway.eudic.net/wikipedia_en/Battle_of_Plevna.html

Scenario (src/data/battles/plevna.ts only):
- Tiered belts per redoubt from existing kinds: rifle-pit outposts,
  segmented abatis/stakes, forward trench (Grivita 1) / flank trenches
  (Grivita 2), redoubt parapets with bastion gun pits (trench kind),
  support trenches, covered communication trenches (rot=PI/2 trench
  runs linking forward line, redoubt flanks, support line), traverses
  (rot=PI/2 spurs) on forward/support lines. 17 -> 41 features.
- Offset assault/sortie gaps: stakes gaps flank the axis, forward-
  trench lane on the axis - a lane through one belt is enfiladed from
  the next, and pathing/player orders have real gaps instead of every
  unit grinding crossing cost (path-timing lever noted below).
- Every tier manned (pickets, forward/flank/support garrisons);
  redoubt garrisons moved from redoubt centre to the firing step
  3-6m behind the front parapet; guns in bastion gun pits. Reserves
  unchanged in role (counterattack from Pleven direction, behind the
  support trench). Scales retuned for the stronger works: attackers
  820, defenders 513 (was 797v503); objective/hold unchanged.

Orientation audit (Ian, Dec 23 2026) - audit + fixes:
- Stakes were wrong twice: single sparse row of cones at fixed
  rotation.x=+.85, points tipped toward the DEFENDERS on any work
  south of map centre (Plevna post-flip included). Now dense
  staggered instanced rows (3 rows, 1.35m spacing, branch stakes
  between) angled 45deg outward, front-signed like trench/redoubt
  (src/scene.ts stakes case; affects all stakes battles - Agincourt,
  Crecy, Grunwald, Bannockburn pits, camps - all checked front =
  toward map-centre enemy approach).
- Gabions were isolated wood cylinders every 11m = tree stumps. Now
  a near-contiguous revetment row of wicker baskets (open cylinder
  wall, earth-fill top disc, two withy bands), instanced 3 meshes
  per redoubt (src/scene.ts redoubt case).
- Defenders away from parapet: spawn audit above; garrisons now on
  the firing step, forward garrison in its segment, guns in pits.
- Range ring drew through the fort: it was a closed strip at
  ground+0.7 crossing parapet and interior. Now LineSegments clipped
  at trench/redoubt/wall/building footprints (rot-aware, +4m ribbon
  margin), ring breaks at the work (src/scene.ts buffers,
  src/render.ts drawRing).

Contract gaps flagged for earthworks/integrator lanes (not fixed here):
- combat.ts coverDetailFor nearTarget/between is axis-aligned
  (rot ignored): rotated communication trenches grant cover in a
  wrong-shaped box. Bake/physics/scene honour rot; cover should too.
- registry flipNS does not negate feature rot (authored rot mirrors
  wrong); PI/2 runs are symmetric so this lane is safe, diagonal
  works are not.
- Pather will not thread stakes/trench gaps: 6m belt at crossing x2
  (~+6 cost) beats a 30m detour; hedge has a disorder costFactor to
  make gaps win, stakes/trench crossing does not (terrain-field).
  Assault lanes work for orders/visuals today.
- No mannable-segment/wall-graph for earthworks: garrisons are
  defend-plan units at authored posts; AI will not re-man a segment
  or move along covered ways as a graph. Earthworks lane contract:
  segment list (kind trench/redoubt, label, firing-step offset)
  would let AI man/relieve tiers like wall segments.
- New kinds NOT added: wire (anachronistic), abatis vs stakes,
  rifle-pit, traverse, gun-pit, communication trench all ride the
  existing trench/stakes kinds with labels. If earthworks lane adds
  kinds, labels here are the migration keys.

Evidence: tests/plevna-works.test.mjs (tiers/gaps/manning/bake/
path/orientation pins), data-snapshot plevna entry regenerated,
gate:fast + observer + screenshots in branch report.

Integrator merge (batch B, after agent/earthworks): DATA-ONLY for
scene/render - this lane's stakes/gabion/range-ring scene+render
fixes were dropped as superseded by the earthworks lane
(earthworks.ts + art/earthworks-art.ts: outward-audited angled
stakes, woven gabions, ringFadeAt). Scenario data, research,
tests and data-snapshot taken. Earthworks wire was era-gated
('Industrial') which would have shown barbed wire at Plevna
1877; integrator added earthworks.wireEntanglement(year, era)
(year >= 1898) wired through scene ewCtx -> art ctx.wire, so no
wire renders at Plevna. Orientation test pins re-pointed at the
earthworks implementation; bake pin moved to the crest band
(interior stamps no cover); earthworks embrasure pin now tracks
the bastion gun pit at x=-70.
