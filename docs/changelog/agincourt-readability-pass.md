## agent/agincourt-readability - both armies, the funnel woods and the mud read at deployment

Presentation only; Agincourt only apart from the tilt limit (`src/scene.ts`, new pure `src/art/agincourt-field.ts`).

- Framing: deployment camera fits both armies into the screen the HUD leaves
  open (measured from the live panels), inside the existing camera limits. The
  battle opens on that view on phones too, as it already did on desktop.
- Woods: closed canopy in two extra instanced draws (208 edge trees, 1,537
  crowns high / 1,072 low). One tapered edge through the authored steps, drawn
  gap ~211m at the French rear to ~142m behind the English. Fill trees are not
  in `G.trees`: no collider, cover or concealment. Crowns over men the player
  can already see dissolve; hidden enemies open no gap.
- Ground: one ploughed field between the woods, dark trodden mud and standing
  water in the low centre with a noise-frayed rim, paler rises at both ends.
  Darkest ground still follows the authored mud zones.
- Evidence: `stateHash` identical to base at 30s and 120s, seeds 7 and 42;
  Hastings frame pixel-identical; gate:fast green, 679/679 before and after.
- Cost at the same camera: +1 draw call, +87k tris low / +347k high.
- Camera: tilt limit raised from 1.25 to 1.50 rad in every battle (Ian approved),
  so the funnel reads from above. Start frames keep their old limits.
- Both mounted horns show during deployment (`units.unitVisible`, Ian approved);
  the concealment rule in battle and unit positions are unchanged.
- Gaps: minimap still draws the woods as circles; French are small on phones.
