// Bottom unit-card tray (lane E): tall portrait cards in a framed
// tray after Ian's Attila bottom-screen reference. Pure core extracted
// from hud.ts and exercised exactly as the game runs it; DOM/CSS
// wiring asserted as static contract (hud.ts cannot be imported by
// node). Live geometry + screenshots: tests/ui-card-tray-geometry.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const menu = readFileSync(new URL('../src/menu.ts', import.meta.url), 'utf8');

function extract(src, begin, end) {
  const a = src.indexOf(begin), b = src.indexOf(end);
  assert.ok(a >= 0 && b > a, `pure core markers ${begin}`);
  const js = ts.transpileModule(src.slice(a, b), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}
const { cardRole, trayBucket, trayFilterMatch, cardStateClass, trayGroupKeys,
        eraBucket, portraitSvg, roleIconSvg, bannerGlyphSvg } =
  extract(hud, '// === PURE CARD TRAY CORE BEGIN ===',
    '// === PURE CARD TRAY CORE END ===');

test('role: general and artillery outrank mounted; spear foot is spear', () => {
  assert.equal(cardRole({ general: true, mounted: true, weapon: 'sword' }), 'general');
  assert.equal(cardRole({ artillery: 'cannon1700', mounted: true }), 'artillery');
  assert.equal(cardRole({ mounted: true, missile: 'compositeBow', weapon: 'bow' }), 'cavalry');
  assert.equal(cardRole({ missile: 'bow', weapon: 'bow' }), 'missile');
  assert.equal(cardRole({ weapon: 'spear' }), 'spear');
  assert.equal(cardRole({ weapon: 'sword' }), 'melee');
  assert.equal(cardRole({ weapon: 'falx' }), 'melee');
});

test('army tabs are a disjoint total filter (no fake tabs)', () => {
  const defs = [
    { weapon: 'sword' },                                  // melee
    { weapon: 'spear' },                                  // melee
    { missile: 'bow', weapon: 'bow' },                    // missile
    { artillery: 'cannon1700', weapon: 'sword' },         // missile
    { mounted: true, weapon: 'sword' },                   // cav
    { mounted: true, missile: 'musket', weapon: 'musket' }, // dragoon: cav
    { general: true, mounted: true, weapon: 'sword' },    // cav bucket
    { general: true, weapon: 'sword' },                   // melee bucket
  ];
  const buckets = defs.map(trayBucket);
  assert.deepEqual(buckets,
    ['melee', 'melee', 'missile', 'missile', 'cav', 'cav', 'cav', 'melee']);
  for (const f of ['melee', 'missile', 'cav'])
    assert.equal(defs.filter(d => trayFilterMatch(f, d)).length,
      buckets.filter(b => b === f).length, f);
  assert.equal(defs.filter(d => trayFilterMatch('all', d)).length, defs.length);
});

test('card state: shattered dim > routing flash > wavering amber', () => {
  assert.equal(cardStateClass('routing', true, 5), 'shattered');
  assert.equal(cardStateClass('routing', false, 20), 'routing');
  assert.equal(cardStateClass('wavering', false, 30), 'wavering');
  assert.equal(cardStateClass('steady', false, 27), 'wavering',
    'morale ladder: 27 is wavering before the sim flips state');
  assert.equal(cardStateClass('steady', false, 80), '');
  assert.equal(cardStateClass('destroyed', false, 0), 'dead');
  assert.equal(cardStateClass('escaped', false, 90), 'dead');
});

test('group chips only for groups that exist, numeric order', () => {
  assert.deepEqual(trayGroupKeys({}), []);
  assert.deepEqual(trayGroupKeys({ 2: [{}], 10: [{}], 1: [], 3: [{}] }),
    ['2', '3', '10']);
});

test('era buckets from scenario year strings', () => {
  assert.equal(eraBucket('106'), 'ancient');
  assert.equal(eraBucket('1415'), 'medieval');
  assert.equal(eraBucket('1394 or 1395'), 'medieval');
  assert.equal(eraBucket('c. 1750'), 'gunpowder');
  assert.equal(eraBucket('1877'), 'rifle');
  assert.equal(eraBucket('Generic'), 'gunpowder');
});

const baseOpts = { role: 'melee', weapon: 'sword', hat: 'helmet', shield: 'round',
  coat: '#2e4a7a', legs: '#3a3428', hatColor: '#b8bcc2', shieldColor: '#8a3a3a',
  horse: '#4a3626', faction: '#2e4a7a', era: 'medieval' };

test('portrait is original inline SVG in def/faction colours, no external art', () => {
  for (const role of ['general', 'artillery', 'cavalry', 'missile', 'spear', 'melee']) {
    const svg = portraitSvg({ ...baseOpts, role });
    assert.match(svg, /^<svg viewBox="0 0 64 84"/, role);
    assert.ok(!/<image|href=|url\(|http/.test(svg), `${role}: no external refs`);
    assert.ok(svg.includes('#2e4a7a'), `${role}: coat/faction colour used`);
  }
  // role silhouettes actually differ
  const svgs = new Set(['general', 'artillery', 'cavalry', 'melee']
    .map(role => portraitSvg({ ...baseOpts, role })));
  assert.equal(svgs.size, 4);
  // weapon/hat/shield/era variants differ too
  assert.notEqual(portraitSvg(baseOpts),
    portraitSvg({ ...baseOpts, weapon: 'bow', shield: 'none' }));
  assert.notEqual(portraitSvg(baseOpts),
    portraitSvg({ ...baseOpts, hat: 'shako', era: 'gunpowder' }));
  // hostile colour strings cannot break out of the SVG
  const evil = portraitSvg({ ...baseOpts, coat: 'red"/><script>alert(1)</script>' });
  assert.ok(!evil.includes('<script'), 'colour input is validated');
});

test('role icons + medallion glyphs cover every role/banner key', () => {
  for (const role of ['general', 'artillery', 'cavalry', 'missile', 'spear', 'melee'])
    assert.match(roleIconSvg(role), /^<svg viewBox="0 0 24 24"/, role);
  for (const key of ['eagle', 'aurochs', 'crescent', 'cross', 'dragon', 'sun', 'lion'])
    assert.match(bannerGlyphSvg(key), /^<svg viewBox="0 0 24 24"/, key);
  assert.ok(bannerGlyphSvg('unknown-key').length > 40, 'glyph fallback renders');
});

test('tray DOM: count top, bars under it, portrait, name, read, role tile', () => {
  const build = hud.slice(hud.indexOf('export function buildUnitCards'),
    hud.indexOf('export function clearSelection'));
  const order = ['uc-count uc-men', 'bar hp', 'bar mo', 'uc-portrait',
                 'uc-name', 'uc-state', 'uc-role'].map(s => build.indexOf(s));
  assert.ok(order.every(i => i >= 0), 'all card parts built');
  assert.deepEqual(order, [...order].sort((a, b) => a - b),
    'count, health bar, morale bar, portrait, name, state, role tile');
  for (const cls of ['tray-frame', 'tray-scroll', 'tray-foot', 'tray-pause',
                     'tray-speed', 'tray-collapse', 'tray-medallion',
                     'tray-tabs', 'tray-groups', 'tray-clear'])
    assert.ok(build.includes(cls), cls);
  for (const f of ['all', 'melee', 'missile', 'cav'])
    assert.ok(build.includes(`tab('${f}'`), `filter tab ${f}`);
  assert.match(build, /portraitSvg\(\{/, 'portrait from def data');
  assert.match(build, /eraBucket\(G\.scenario\.year\)/, 'era from scenario');
  assert.match(build, /escapeHtml\(u\.name\)/, 'unit name escaped');
  // tap selected card again deselects (existing contract, kept)
  assert.match(build, /G\.selected\[0\] === u\)\s*\n?\s*clearSelection/);
});

test('round pause/speed proxy the existing controls, no duplicated logic', () => {
  assert.match(hud, /\$\('pauseBtn'\)\.click\(\)/, 'tray pause clicks topbar pause');
  assert.match(hud, /\$\('speedBtn'\)\.click\(\)/, 'tray speed clicks topbar speed');
  assert.ok(menu.includes("$('pauseBtn').addEventListener('click', togglePause)"),
    'menu still owns pause wiring');
  assert.ok(menu.includes("$('speedBtn').addEventListener('click', cycleSpeed)"),
    'menu still owns speed wiring');
  assert.match(hud, /export function syncTrayChrome/, 'chrome synced from G state');
  assert.match(hud, /trayGroupKeys\(G\.groups\)/, 'group chips from real groups');
  assert.match(hud, /selectUnits\(list\); centerOnUnit\(list\[0\]\)/,
    'group chip recalls the group');
  assert.match(hud, /trayGeneral\(\)/, 'medallion selects the general');
});

test('filter hides cards, selection un-hides, tick diffs state classes', () => {
  assert.match(hud, /const show = trayFilterMatch\(trayFilter, u\.def\)/);
  assert.match(hud, /classList\.toggle\('tray-hide', !show\)/);
  assert.match(hud, /!trayFilterMatch\(trayFilter, G\.selected\[0\]\.def\)/,
    'selecting a filtered-out unit falls back to All');
  for (const cls of ['routing', 'shattered', 'wavering', 'dead', 'sel'])
    assert.ok(hud.includes(`classList.toggle('${cls}'`), `tick toggles ${cls}`);
  assert.match(hud, /_men\.textContent = String\(alive\)/, 'men count on top');
});

test('tray CSS: framed, tall cards, states, snap scroll, 44px, safe areas', () => {
  const css = html.slice(html.indexOf('bottom unit-card tray (lane E)'));
  assert.ok(css.length > 1000, 'tray CSS block present');
  assert.match(css, /\.tray-frame\{[^}]*border:2px solid/, 'framed tray');
  assert.match(css, /\.unit-card\{[^}]*height:124px/, 'compact desktop cards (lane C)');
  assert.match(css, /\.uc-count\{[^}]*linear-gradient\(#8fae4e/, 'green count band');
  assert.match(css, /\.unit-card\.sel\{[^}]*box-shadow:0 0 0 2px var\(--brass\)/,
    'selected glow');
  assert.match(css, /@keyframes routwhite/, 'routing white flash');
  assert.match(css, /\.unit-card\.wavering\{[^}]*#e0a83c/, 'wavering amber');
  assert.match(css, /\.unit-card\.shattered\{[^}]*grayscale/, 'shattered dim');
  assert.match(css, /\.tray-scroll\{[^}]*scroll-snap-type:x proximity/, 'snap scroll');
  assert.match(css, /\.tray-round\{[^}]*width:44px;height:44px/, 'round buttons');
  assert.match(css, /\.tray-tab\{[^}]*min-height:44px/, 'tab targets');
  assert.match(css, /env\(safe-area-inset-bottom\)/, 'safe area bottom');
  assert.match(css, /env\(safe-area-inset-left\)/, 'safe area sides');
  assert.match(css, /--tray-h/, 'neighbour zones offset from tray height');
  assert.match(css, /body\.tray-collapsed\{--tray-h:/, 'collapsed height published');
  assert.match(css, /prefers-reduced-motion/, 'flash respects reduced motion');
  assert.match(css, /\.uc-name\{[^}]*-webkit-line-clamp:2/, 'name wraps 2 lines');
  assert.match(css, /\.uc-state\.read-routing\{color:#a02c1c\}/,
    'morale read colours readable on parchment');
  assert.match(hud, /guardDragScroll\(scroll\)/, 'drag guard on card scroller');
  assert.match(hud, /guardDragScroll\(wrap\.querySelector\('\.tray-tabs'\)/,
    'drag guard on tab strip');
  assert.match(hud, /\}, true\);/, 'drag guard suppresses in capture phase');
  // no external art anywhere in the tray block
  assert.ok(!/url\(http|url\(['"]?\//.test(css), 'no external textures/images');
});

test('help documents tray tabs, medallion, collapse, deselect', () => {
  assert.match(html, /Tray tabs filter All \/ Melee \/ Missile \/ Cav/);
  assert.match(html, /medallion selects your general/);
  assert.match(html, /chevron collapses the tray/);
});
