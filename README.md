# Battles of Empires

**Play it: https://hayneian000.github.io/battles-of-empires/**

A browser real-time battle game: five historical battles on the menu
(Posada, Targoviste, Calugareni and Plevna, plus Agincourt; 1330 to
1877), each playable from either side, plus a 1700s custom battle with
points army builder (line volleys, square against cavalry, round shot
and canister), a field-battle test, a fortress siege test and a test
arena. No campaign map, just the battle. History is the briefing; the
outcome is yours, and the results screen compares your result with
what actually happened, including where the record is disputed.

Scope trim (Ian, Dec 25 2026): Sarmizegetusa, Rovine, Vaslui, Hastings,
Bannockburn, Crecy and Grunwald are archived - hidden from the menu,
not deleted. Their data stays in `src/data/battles/` and in the
registry, loadable by debug/direct id, with no balance/QA scope while
archived. Removing an id from `ARCHIVED_BATTLE_IDS`
(`src/data/registry.ts`) restores it to the menu.

## The battles

1. **Posada (1330)** - Basarab I ambushes Charles I of Hungary in a mountain
   pass. Hidden archers, rockfalls and logs, a column strung out in a defile.
   Get the king out, or destroy the column.
2. **Night Attack at Târgoviște (1462)** - Vlad Țepeș raids Mehmed II's camp
   at night. Stealth, an alarm meter, decoy grand tents, burn and escape.
   Killing the sultan is possible, hard, and scored as alternate history.
3. **Călugăreni (1595)** - Mihai Viteazul checks Sinan Pasha at the Neajlov
   bridge, countercharges, then withdraws in good order. Winning is not
   annihilation.
4. **Plevna: Grivița Redoubt (1877)** - Romanian infantry (with Russian
   support) storm the Grivița redoubt: trenches, earthworks, breech-loading
   rifles, artillery preparation, capture and hold.

5. **Agincourt (1415)** - Henry V's longbowmen and dismounted men-at-arms
   behind stakes in the mud vs the French vanguard and main battle.

Plus **Custom Battle: Line of Battle, 1700s** - Redcoats vs Bluecoats with
difficulty, army size, terrain, and a points army builder. **Field
Battle** (test), **Fortress Siege** (siege test) and **Test Arena**
stay on the menu for quick iteration.

Phone friendly: tap unit to select, tap ground to move, tap enemy to attack
(auto-charge at proper distance), pinch zoom/rotate, drag pan, double-tap
focus, box-select toggle, formation dropdown, range rings, advisor
suggestions. Formation and artillery shot type are always manual.

Every battle has a researched briefing (context, commanders, forces with
uncertainty stated, the ground, the starting situation, what happened, why
it matters, and what historians still argue about), a deployment diagram
generated from the actual scenario data, and an aftermath comparing your
result to history. Sources and per-battle research notes:
[docs/SOURCES.md](docs/SOURCES.md) and
[docs/BATTLE_RESEARCH.md](docs/BATTLE_RESEARCH.md). Maps are recognizable
abstractions of the real ground, compressed for playability; each briefing
states the compression and any conjectural placement.

## Controls

- **Select**: left-click, drag a box, click a unit card, Ctrl+1..9 set a
  control group, 1..9 recall.
- **Move / attack**: right-click ground to march, right-click an enemy to
  attack. **Right-drag** to set facing and line width.
- **Camera**: WASD/arrows pan, Q/E rotate, wheel zoom, middle-drag pan,
  minimap click jumps.
- **Space** pause, speed button 0.5x-3x. **R** run, **H** hold fire,
  **V** charge, **G** square/shieldwall, **C** canister/round shot.
- **Touch**: tap unit or card to select, tap ground to move, tap enemy to
  attack, drag to pan, pinch to zoom.
- Formations (era-appropriate): line, column, loose/skirmish, square,
  shieldwall, testudo, wedge. Every button and stat has a tooltip.

Armies break by morale before they are annihilated: casualties, flank and
rear threats, nearby routs, fatigue, and your general's proximity all count.
Watch the strength bar, objective tracker, and unit cards.

## Engine and physics

- **Three.js** (WebGL) with instanced rendering: several hundred individual
  soldiers per side, each with era/faction kit (helmets, turbans, shakos,
  shields, falxes, muskets), marching/melee/reload animation, banners with
  procedural glyphs, shadows, fog, and per-battle weather and time of day.
- **Rapier** (`@dimforge/rapier3d-compat`) rigid-body physics where it is
  visible: artillery round shot bounces and rolls over real terrain and
  through ranks, canister is a 26-pellet physics cone, ballista bolts
  pierce, Posada rockfalls and logs tumble into the pass, debris flies when
  fences, tents, and gates are smashed, trees fall.
- Musket, bow, crossbow, and rifle fire is geometric: shots travel with
  angular spread by weapon, quality, range, fatigue, fog, and height, and
  hit or miss individual men based on formation density and cover (walls,
  trenches, woods, testudo). Terrain height affects movement, line of
  sight, and projectile arcs. Marsh slows and disorders cavalry and formed
  units; rivers and bridges are chokepoints.
- Synthesized WebAudio only (volleys, cannon, drums, bugles), no audio files.
- Data-driven design: unit definitions, weapon profiles, terrain features,
  and scenario definitions (map, deployments, objectives, AI plan, weather,
  briefing) are data in `src/data.ts` and `src/scenarios.ts`. Adding an
  eighth battle is mostly new data.

## Run locally

```bash
npm install
npm run dev      # http://127.0.0.1:5178/
npm test         # physics/combat/terrain tests with measured numbers
npm run build    # dist/ works from any static server (relative paths)
```

Node 24 recommended (tests import the TypeScript ballistics module directly
via type stripping).

## Honest status

Playable end to end, the five menu battles plus custom/test/siege/arena, either side, three
difficulties, local star ratings. Known simplifications: army sizes are
compressed to hundreds of men; sieges and multi-day battles are compressed
into one engagement; exact sites/deployments are conjectural where the
briefings say so; cavalry horses vanish when their rider falls; there is no
campaign layer, multiplayer, or naval combat; AI is a competent period
opponent, not a grandmaster. See the briefings for per-battle deviations.

## Screenshots

![Menu](docs/screenshots/menu.jpg)
![Night Attack at Targoviste](docs/screenshots/scenario-targoviste.jpg)
![Calugareni bridge](docs/screenshots/scenario-calugareni.jpg)
![1700s custom battle](docs/screenshots/custom-combat.jpg)
