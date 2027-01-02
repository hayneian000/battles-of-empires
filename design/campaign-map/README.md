# Campaign map (design work)

A 3D test map of eastern North America and the Caribbean in early July 1776. It is a design
mock-up, kept apart from the game. Nothing in `src/` uses it. Campaign code
waits until Ian says the battle gate has passed (see `docs/DIRECTION.md`).

## Look at it

    cd design/campaign-map/map && python3 -m http.server 8000

Open http://localhost:8000. It needs a web server, not a double-click, and
loads three.js and two fonts from the web.

Controls match battles. Left-click an army to select it, left-click open ground
to deselect, right-click to move or attack. On touch, tap the army, then tap
where to send it. Armies march along roads, rivers
and passes, and British ones can sail from ports. Fleets sail about twice as far
as a road march. Boarding takes 10 days and landing another 10. Click a town to see and add buildings, which go up
on the map. Click open land for its province:
every settlement and army in it, and one tax for all of yours. Harbours speed up boarding and landing, depots give armies extra
days, and farms grow the town. A place has two kinds of
defender. Defences give a garrison: 500, 900 or 1,800 men. The town gives militia: up to
400, 1,000, 2,000, 4,000 or 7,000 by level, and never more than 4% of its people. All the
militia turn out at 60 satisfaction, half at 40 and nobody at 20. A place with neither
falls at once. One with no walls can only be attacked. Earthworks, a star fort or a great
fortress hold out 3, 5 or 8 turns, plus one for each depot level, and an army can besiege
or storm them. Each turn a
siege costs the besiegers 2% of their men (4% in winter) and the defenders 5%. The walls
weaken halfway and a breach opens on the last turn. An open harbour stops the clock. A
friendly army outside, or one trapped inside, can attack the besiegers. Armies that meet in the open can fight, and the
beaten side falls back or is captured. Attacks are
settled by calculation, with up to 20% of luck either way, until real battles are linked.

Each side has a purse. Taxes by class, plantations, markets and sea trade fill it, and
Britain also gets £20,000 a turn from London. Soldiers cost £1 a turn each, and buildings
cost £3,000 to £60,000. In debt, nothing can be built and 2% of the men go home each turn.
Looting pays ten turns of a
town's tax, and razing five.

Country people grow food and everyone eats it, armies included. It is shared between
neighbouring provinces a side holds, and by sea between open harbours. An enemy fleet
close by shuts a harbour, and ice shuts the St. Lawrence in winter. When a group of
provinces eats more than it grows and its stores run out, the hungriest go short: people
leave and get angry, and soldiers there lose 3% a turn. All the numbers are first guesses.

The Recruit tab turns townspeople into units. Three in a hundred of the upper and lower
classes are willing at the start, and 0.05% more come forward each turn. Militia can come
from anyone; line infantry, light horse and artillery need your own culture and a barracks
of level 1, 2 or 3. British ports can also bring regulars from Britain. Up to 10 units
can queue in a town. One trains at a time, plus one per barracks level, and ships from
Britain have their own queue. A new unit joins
an army beside the town, or starts one. An army holds 20 units. Select one to split units
off, send them home or join another army. Tired units fill up beside a friendly town.

A fort always keeps its defences. Only forts and old stone towns can reach level 3
defences. 

Each province has one main settlement and one to three minor ones. Every place has
a main building, and its level (village to great city) sets how many slots it has
and how good its other buildings can get. A level needs enough people living in the
town, and country people move in each turn, faster with farms, a market or a harbour.
Minor settlements stop at level 3. A place that falls 20% below its level's
requirement drops a level, and buildings that no longer fit close. Defences use a
slot but don't depend on size. The levels need 1,500, 5,000, 18,000 and 45,000
townspeople, set so that hardly anywhere starts at its top level. Country people held in
slavery move to town less, so plantation towns grow slowly. Every settlement owns the land around it. End a march
at an enemy settlement with no enemy army beside it, and you can occupy, loot or
raze it. Hold the mouse over almost anything for an explanation: towns, armies, mood,
culture, people, buildings, slots and taxes. On touch, tap the underlined words, or
hold a button. Looting burns houses and drops each building a level. A razed place is
empty, unowned land until an army stays four turns to resettle it. Each place has
people in three classes, and its houses are drawn from the number living in town.
People grow 3.5% a year, faster with farms, and not at all beside an enemy army.
Looting drives out a tenth and razing drives out everyone; most reach the nearest
town of their side. Resettling takes 1,000 people from another settlement.

Each settlement has a mix of cultures, and each class has a satisfaction score. A
foreign culture, tax, troops in people's homes and a recent capture lower it. A
meeting house and a garrison raise it. Under 40, raids start: people stop growing
and armies there lose 2 days of marching. Under 20 for two turns, people rise. With
no troops there, the settlement joins the side that shares its culture. With troops,
the rising fails and they lose 5% of their men. Calm rule slowly shifts culture
towards the owner. The buttons at the top left colour the map by owner, culture or
satisfaction.

An army keeps its orders until it arrives, and its route stays on the map. End turn moves the date on two
weeks. December to March is winter: slower marches, and the northern lakes
close. You can order both sides. Other nations' moves are not built yet.

## Rebuild it

    ./fetch-sources.sh
    pip install shapely pyproj numpy scipy scikit-image opencv-contrib-python-headless
    cd tools && python3 bake.py

| File | What it does |
| --- | --- |
| `tools/meta.py` | Regions, owners, towns, routes and armies. Edit this first. |
| `tools/build.py` | Region shapes from county, coast and river data |
| `tools/bake.py` | Heights, borders, ground paint and trees, written to `map/` |
| `tools/model.py` | March times and route finding |
| `tools/war.py`, `tools/run_wars.py` | Rough simulated wars. Results in `results.json` |
| `tools/map-data.json` | The finished region and route data |
| `tools/play-test.mjs` | Plays building and marching with a mouse, then by touch |
| `tools/people.py` | Starting people for every settlement, with what is sourced and what is a guess |
| `tools/route-test.mjs` | Checks that orders and routes stay put |
| `tools/level-test.mjs` | Checks slots, settlement levels, shrinking and knocking down |
| `tools/unrest-test.mjs` | Plays culture, tax, raids and risings, and checks the People panel on both screen sizes |
| `tools/prov-test.mjs` | Opens province panels and uses them. Add `desk` or `phone` to run one size |
| `tools/econ-test.mjs` | Checks taxes, wages, prices, debt, food and hunger |
| `tools/recruit-test.mjs` | Raises, trains, joins, splits and sends home units |
| `tools/siege-test.mjs` | Besieges, starves out, storms and relieves |
| `tools/capture-test.mjs` | Plays capturing, looting, razing and resettling, by mouse and touch |
| `tools/shot.mjs` | Screenshots, for checking changes |

## Decided by Ian, 30 December 2026

- Start in July 1776, with the middle-sized map. On 31 December Ian asked for
  Newfoundland and the Caribbean as well
- Britain and the United States are playable
- Painted 3D look, with mountains rounded and kept fairly low
- Armies move on the map, in two-week turns

## Still open

- How each side wins. Suggested: Britain holds four of seven key towns for a
  year, or the United States outlasts British patience.
- 25 regions instead of 23 was suggested, and is what the map uses.

## Known limits

- March times on the map differ from the `model.py` table, because armies now
  walk over real ground. In summer, New York to Williamsburg takes 41 days (39
  in 1781) and Montreal to Ticonderoga 16 (14 in 1777). Staunton to
  Boonesborough is the worst match: 78 days against 54 in the table.
- Small islands are drawn 1.3 to 3.4 times too large, or a town would not fit on
  them. St. Eustatius is also moved a little. `GROW` in `build.py` lists them.
- France, Spain, the Dutch and the Danes hold islands but stay neutral: nobody can
  attack them yet. The United States has no fleet, so it can't reach any island.
- Births are set to 30% of the mainland rate in the Caribbean, as a rough stand-in
  for the death rate there. The trade that brought enslaved people is not modelled.
- Trinidad, Curaçao, Labrador, Mexico and Central and South America are scenery.
- Sea travel is slower than in history, on purpose, so a fleet can't reach the
  whole coast in one turn.
- Colony totals are 1775 estimates. How they are shared between settlements, most
  town sizes, and the numbers for Canada, Florida, Louisiana, Kentucky, the
  islands and the Native nations are mostly guesses. `tools/people.py` marks which is which.
- The culture mix of every settlement is a guess.
- A rising changes the owner directly. It will become a battle once battles are
  linked to the map.
- Settlement land is worked out from travel time inside each province. It is a
  game guess, not a record of real county lines.
- Only Howe's, Clinton's and Lee's army sizes come from sources. The rest are
  estimates.

- The war tests are rough. Army sizes, supply and British patience are
  estimates, and Native nations, Spain and Loyalists take no part.
- Borders between Native nations are approximate.
- Not tested on a real phone or a slow laptop.
