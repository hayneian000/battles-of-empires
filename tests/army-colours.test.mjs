// Routing units turn pale on the small map, whatever side they are on. A side
// colour close to that would make steady units look as if they were running
// (review of #38: an army against itself).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ARMIES, armyBattle, buyArmy } from '../src/data/armies/index.ts';
import { customBattleScenario } from '../src/data/custom.ts';
import { sideColor } from '../src/flags.ts';

const lab = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c > .04045 ? ((c + .055) / 1.055) ** 2.4 : c / 12.92));
  const f = t => (t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((.4124 * r + .3576 * g + .1805 * b) / .9505), y = f(.2126 * r + .7152 * g + .0722 * b),
    z = f((.0193 * r + .1192 * g + .9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};

test('no side looks like a routing unit on the small map', () => {
  const routing = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8')
    .match(/state==='routing'\) g\.fillStyle = '(#[0-9a-f]{6})'/)[1];
  const base = customBattleScenario(1, 0, false, 1);
  for (const a of Object.values(ARMIES)) for (const b of Object.values(ARMIES)) {
    const sc = armyBattle(base, { mine: a.id, enemy: b.id, year: 1780, pick: buyArmy(a, { year: 1780 }) });
    for (const side of ['a', 'b']) {
      const c = sideColor(sc, side), d = Math.hypot(...lab(c).map((v, i) => v - lab(routing)[i]));
      assert.ok(d >= 25, `${a.name} v ${b.name}: ${c} is too close to routing ${routing} (${d.toFixed(0)})`);
    }
  }
});
