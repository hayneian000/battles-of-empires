#!/usr/bin/env bash
# Downloads the public-domain data the build needs into sources/ (about 75 MB, not committed).
set -euo pipefail
cd "$(dirname "$0")/sources"
npm install --no-audit --no-fund --no-save --prefix . us-atlas@3 topojson-client@3 three@0.158.0
mkdir -p ne && cd ne
for f in ne_10m_rivers_lake_centerlines ne_10m_lakes ne_10m_land ne_10m_rivers_north_america ne_10m_admin_1_states_provinces; do
  [ -s "$f.geojson" ] || curl -sfL -o "$f.geojson" "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/$f.geojson"
done
