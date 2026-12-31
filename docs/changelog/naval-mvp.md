## design/naval - sea battles: five navies, drawn lines and a deployment phase

A playable sea battle on its own page, `naval.html`, linked from the main menu
as an early test. Lives on the long-running `design/naval` branch (Ian, 31 Dec
2026).

- **Navies:** Britain, the United States, France, Spain and the Dutch Republic,
  with 6 or 7 ship types each, a trait each, period ensigns, and a fleet bought
  with points. The Americans have no ship of the line of their own, only
  French 74s on loan. Prices come from fighting value, never typed by hand.
- **Lines:** pick, box, join and split ships freely. A right-drag (on touch,
  hold then drag) draws a line astern or abreast, in deployment and in battle,
  the way formation drags work on land.
- **Deployment fixes:** ships can be grabbed by hull or sails, slide along the
  zone edge, and step to the nearest free water instead of being refused.
- **Art:** hulls painted per navy with stern windows, gunports and rigging;
  seven rigs from three-decker to gunboat; sails come down with damage. Hull
  paint is our own choice to tell navies apart, not researched.
- **Seas:** Islet, Strait and Lake narrows. The coastal battery is gone for now
  (Ian).
- Rules, captains, lines and deployment have no drawing in them and use only
  the battle's seed. 44 tests cover them, one rule each.
- New `naval` domain in `docs/ownership.json`; it imports nothing from the land
  game. Built by its own step (`vite.naval.config.ts`).

Simulated round robin, computer against computer with suggested fleets: each
navy wins 40 to 63% of fleet battles and 36 to 66% of squadron battles. Fleet
battles last about 6 minutes, squadron battles about 4.

Gaps: no real phone or laptop tested. Holding a line is not yet clearly better
than letting captains loose; line morale is next. Galleys and gunboats fire
broadsides, though the real ones carried their heavy guns in the bow. Ship
names are from the period but not matched to rates. No campaign link.
`docs/DIRECTION.md` and `README.md` still say playable naval combat is
undecided; that wording is Ian's to change.
