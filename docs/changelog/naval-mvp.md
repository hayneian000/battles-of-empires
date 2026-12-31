## agent/naval-mvp - sea battle MVP with a deployment phase

A first playable sea battle on its own page, `naval.html`, linked from the
main menu as an early test. Asked for by Ian on 31 Dec 2026 after he played
the throwaway prototype.

- Three sizes: 2 v 2, 5 v 5 and 10 v 10, in squadrons that follow their
  leader in line. Five kinds of ship, three kinds of shot, raking, boarding,
  running aground, and a coastal battery on the 10 v 10 map.
- Deployment: drag a squadron (or one ship) inside the gold zone, turn it,
  reset, then Start battle. Ships cannot start on land, on a shoal too
  shallow for them, outside the zone or on top of each other. The enemy
  deploys first, in one of three ways picked by the seed.
- Rules, captains and deployment have no drawing in them and use only the
  battle's seed. 15 new tests cover them.
- New `naval` domain in `docs/ownership.json`. It imports nothing from the
  land game and shares no state with it.
- The page is built by its own step (`vite.naval.config.ts`), so the land
  build and `vite.config.ts` are unchanged.
- Simulated battles, computer against computer: about 4 minutes for 2 v 2 and
  5 v 5, about 6 to 7 for 10 v 10.

Gaps: no real phone tested. Holding a line is not yet clearly better than
letting captains loose; line morale is next. No link to the campaign.
`docs/DIRECTION.md` and `README.md` still say playable naval combat is
undecided; that wording is Ian's to change.
