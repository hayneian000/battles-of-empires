# Campaign map (design work)

A 3D test map of eastern North America in early July 1776. It is a design
mock-up, kept apart from the game. Nothing in `src/` uses it. Campaign code
waits until Ian says the battle gate has passed (see `docs/DIRECTION.md`).

## Look at it

    cd design/campaign-map/map && python3 -m http.server 8000

Open http://localhost:8000. It needs a web server, not a double-click, and
loads three.js and two fonts from the web.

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
| `tools/shot.mjs` | Screenshots, for checking changes |

## Decided by Ian, 30 December 2026

- Start in July 1776, with the middle-sized map
- Britain and the United States are playable
- Painted 3D look, with mountains rounded and kept fairly low
- Armies move on the map, in two-week turns

## Still open

- How each side wins. Suggested: Britain holds four of seven key towns for a
  year, or the United States outlasts British patience.
- 25 regions instead of 23 was suggested, and is what the map uses.

## Known limits

- The war tests are rough. Army sizes, supply and British patience are
  estimates, and Native nations, Spain and Loyalists take no part.
- Borders between Native nations are approximate.
- Not tested on a real phone or a slow laptop.
