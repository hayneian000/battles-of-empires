// Bottom unit-card tray (lane E): tall portrait cards in a framed
// tray after Ian's Attila bottom-screen reference. Pure core extracted
// from hud.ts and exercised exactly as the game runs it; DOM, CSS and
// clicks are asserted on the running app (tests/app-harness.mjs).
// Worst-case geometry + screenshots: tests/ui-card-tray-geometry.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { closeApp, openApp } from './app-harness.mjs';

const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');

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

let app;
before(async () => { app = await openApp(); });
after(closeApp);
const refresh = () => app.eval(() => window.T.hud.updateHUD(true));
const selected = () => app.eval(() => window.T.G.selected.map(u => u.id));

test('tray DOM: count top, bars under it, portrait, name, read, role tile', async () => {
  await app.battle('custom');
  const card = await app.eval(() => {
    const c = document.querySelector('.unit-card'), box = c.getBoundingClientRect();
    const at = s => { const r = c.querySelector(s).getBoundingClientRect();
      return { top: r.top - box.top, mid: r.top + r.height / 2 - box.top,
        h: r.height, right: box.right - r.right }; };
    return { h: box.height, parts: ['.uc-count', '.bar.hp', '.bar.mo', '.uc-portrait',
      '.uc-name', '.uc-state'].map(at), role: at('.uc-role') };
  });
  for (const p of [...card.parts, card.role]) assert.ok(p.h > 0, 'every card part is laid out');
  const mids = card.parts.map(p => p.mid);
  assert.deepEqual(mids, [...mids].sort((a, b) => a - b),
    'count, health bar, morale bar, portrait, name, state top to bottom');
  assert.ok(card.role.right < 10 && card.role.top < 10, 'role tile in the top right corner');
  for (const cls of ['tray-frame', 'tray-scroll', 'tray-foot', 'tray-pause',
                     'tray-speed', 'tray-collapse', 'tray-medallion',
                     'tray-tabs', 'tray-clear'])
    assert.ok((await app.box(`#unitCards .${cls}`))?.shown, cls);

  // tabs count the army they filter
  const tray = await app.eval(() => ({
    tabs: Object.fromEntries([...document.querySelectorAll('.tray-tab[data-filter]')]
      .map(t => [t.dataset.filter, +t.querySelector('.tray-tab-n').textContent])),
    defs: window.T.G.units.filter(u => u.side === 'a').map(u => ({ ...u.def })),
    portraits: [...document.querySelectorAll('.uc-portrait')].map(p => p.innerHTML) }));
  for (const f of ['all', 'melee', 'missile', 'cav'])
    assert.equal(tray.tabs[f], tray.defs.filter(d => trayFilterMatch(f, d)).length, `tab ${f}`);
  // portraits are dressed from each unit's def and the battle's era
  const hex = n => `#${n.toString(16).padStart(6, '0')}`;
  tray.defs.forEach((d, i) => assert.ok(tray.portraits[i].includes(hex(d.coat)), `${d.name} coat`));
  assert.ok(new Set(tray.portraits).size >= 5, 'different arms look different');
  const crossbelt = '#e8e2d2';
  assert.ok(tray.portraits[0].includes(crossbelt), '1750: gunpowder crossbelt');
  await app.battle('agincourt');
  assert.ok(!(await app.eval(() => document.querySelector('.uc-portrait').innerHTML))
    .includes(crossbelt), '1415: no crossbelt');

  // a unit name is text, never markup
  const name = await app.eval(() => {
    window.T.G.units.find(u => u.side === 'a').name = '<img src=x>Guards';
    window.T.hud.buildUnitCards();
    const n = document.querySelector('.uc-name');
    return { text: n.textContent, imgs: n.querySelectorAll('img').length };
  });
  assert.deepEqual(name, { text: '<img src=x>Guards', imgs: 0 });

  // tap selects, tap again deselects
  const id = await app.eval(() => +document.querySelector('.unit-card').dataset.unitId);
  await app.click('.unit-card'); assert.deepEqual(await selected(), [id]);
  await app.click('.unit-card'); assert.deepEqual(await selected(), []);
});

test('round pause/speed proxy the existing controls, no duplicated logic', async () => {
  await app.battle('custom');
  const state = () => app.eval(() => ({ paused: window.T.G.paused, speed: window.T.G.speedMul,
    trayPause: document.querySelector('.tray-pause').classList.contains('on'),
    topPause: document.querySelector('#pauseBtn').classList.contains('on'),
    traySpeed: document.querySelector('.tray-speed').textContent,
    topSpeed: document.querySelector('#speedBtn').textContent }));
  await app.click('.tray-speed');
  assert.deepEqual(await state(), { paused: false, speed: 2, trayPause: false, topPause: false,
    traySpeed: '2x', topSpeed: '2x' }, 'one click = one step, both labels agree');
  await app.click('.tray-pause');
  assert.deepEqual(await state(), { paused: true, speed: 2, trayPause: true, topPause: true,
    traySpeed: '2x', topSpeed: '2x' }, 'one click pauses exactly once');
  assert.ok((await app.box('#pauseSheet .card')).shown, 'pause sheet opens');
  await app.click('#resumeBtn'); await refresh();
  assert.equal((await state()).trayPause, false, 'tray follows a resume made elsewhere');

  // group chips: only real groups, and a chip recalls + centres its group
  assert.equal(await app.eval(() => document.querySelectorAll('.tray-group').length), 0);
  const ids = await app.eval(() => {
    const two = window.T.G.units.filter(u => u.side === 'a').slice(-3, -1);
    window.T.hud.selectUnits(two); return two.map(u => u.id); });
  await app.key('3', { ctrl: true });
  await app.eval(() => { window.T.hud.clearSelection(); window.T.G.cam.x = 200; });
  assert.deepEqual(await app.eval(() =>
    [...document.querySelectorAll('.tray-group')].map(c => c.textContent)), ['G3']);
  await app.click('.tray-group');
  assert.deepEqual(await selected(), ids, 'chip recalls the group');
  assert.ok(await app.eval(() => Math.abs(window.T.G.cam.x - window.T.G.selected[0].x) < 1),
    'camera goes to the group');

  await app.click('.tray-medallion');
  assert.deepEqual(await app.eval(() => window.T.G.selected.map(u => [u.side, !!u.def.general])),
    [['a', true]], 'medallion selects the general');
});

test('filter hides cards, selection un-hides, tick diffs state classes', async () => {
  await app.battle('custom');
  const visible = () => app.eval(() => [...document.querySelectorAll('.unit-card')]
    .filter(c => c.getBoundingClientRect().width > 0).map(c => c.dataset.role));
  const all = (await visible()).length;
  await app.click('.tray-tab[data-filter="cav"]');
  const cav = await visible();
  assert.ok(cav.length > 0 && cav.length < all && cav.every(r => r === 'cavalry' || r === 'general'),
    `cav tab shows ${cav}`);
  await app.eval(() => window.T.hud.selectUnits(
    [window.T.G.units.find(u => u.side === 'a' && u.def.artillery)]));
  assert.equal((await visible()).length, all, 'selecting a filtered-out unit falls back to All');
  assert.ok((await app.box('.unit-card.sel')).shown, 'and its card is visible, highlighted');

  const cards = await app.eval(() => {
    const { G, hud } = window.T, us = G.units.filter(u => u.side === 'a');
    us[0].state = 'routing';
    us[1].state = 'routing'; us[1].shattered = true;
    us[2].state = 'wavering';
    us[3].state = 'destroyed';
    us[4].men.slice(0, 11).forEach(m => { m.alive = false; });
    hud.updateHUD(true);
    const c = us.map(u => document.querySelector(`.unit-card[data-unit-id="${u.id}"]`));
    return { cls: c.slice(0, 5).map(x => ['routing', 'shattered', 'wavering', 'dead']
      .filter(k => x.classList.contains(k)).join()),
    men: c[4].querySelector('.uc-count').textContent, want: us[4].men.length - 11 };
  });
  assert.deepEqual(cards.cls, ['routing', 'shattered', 'wavering', 'dead', '']);
  assert.equal(cards.men, String(cards.want), 'men count on top follows casualties');
  // and back: a rallied unit loses its state
  assert.equal(await app.eval(() => { const u = window.T.G.units.find(x => x.side === 'a');
    u.state = 'steady'; u.morale = 80; window.T.hud.updateHUD(true);
    return document.querySelector('.unit-card').classList.contains('routing'); }), false);
});

test('tray CSS: framed, tall cards, states, snap scroll, 44px, safe areas', async () => {
  await app.battle('custom');
  assert.equal(await app.css('.tray-frame', 'border-top-width'), '2px', 'framed tray');
  const card = await app.box('.unit-card');
  assert.deepEqual([card.w, card.h], [100, 124], 'compact desktop cards (lane C)');
  const [r, g, b] = (await app.css('.uc-count', 'background-image')).match(/\d+/g).map(Number);
  assert.ok(g > r && g > b, `green count band (${r},${g},${b})`);
  assert.match(await app.css('.tray-scroll', 'scroll-snap-type'), /^x/, 'snap scroll');
  for (const sel of ['.tray-pause', '.tray-speed', '.tray-collapse', '.tray-clear', '.tray-tab']) {
    const t = await app.box(sel);
    assert.ok(t.h >= 44 && t.w >= 44, `${sel} is a 44px target (${t.w}x${t.h})`);
  }

  // states read differently at a glance
  const look = await app.eval(() => {
    const { G, hud } = window.T, us = G.units.filter(u => u.side === 'a');
    us[0].state = 'routing'; us[1].state = 'routing'; us[1].shattered = true;
    us[2].state = 'wavering'; us[2].morale = 30;
    us[3].name = 'The Extraordinarily Long Winded Regiment Of Foot From Beyond The Hills';
    hud.buildUnitCards(); hud.selectUnits([us[4]]);
    const c = us.map(u => document.querySelector(`.unit-card[data-unit-id="${u.id}"]`));
    const st = (el, p, pseudo) => getComputedStyle(el, pseudo)[p];
    const name = c[3].querySelector('.uc-name');
    return { plain: st(c[5], 'boxShadow'), sel: st(c[4], 'boxShadow'),
      wavering: st(c[2], 'borderRightColor'), flash: st(c[0], 'animationName', '::after'),
      shattered: st(c[1], 'filter'), readColor: st(c[0].querySelector('.uc-state'), 'color'),
      nameLines: name.getBoundingClientRect().height / parseFloat(st(name, 'lineHeight')) };
  });
  assert.notEqual(look.sel, look.plain, 'selected glow');
  assert.match(look.sel, /rgb\(201, 162, 75\) 0px 0px 0px 2px/, '2px brass ring');
  assert.equal(look.wavering, 'rgb(224, 168, 60)', 'wavering amber');
  assert.equal(look.flash, 'routwhite', 'routing white flash');
  assert.match(look.shattered, /grayscale/, 'shattered dim');
  assert.equal(look.readColor, 'rgb(160, 44, 28)', 'routing read is readable on parchment');
  assert.ok(look.nameLines > 1.5 && look.nameLines < 3, `long name wraps to 2 lines (${look.nameLines})`);
  await app.media([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  assert.equal(await app.css('.unit-card.routing', 'animation-name'), 'none',
    'flash respects reduced motion');
  await app.media([]);

  // home bar and notch push the tray; neighbours follow its height
  const free = await app.box('#unitCards');
  await app.safeArea({ bottom: 34, left: 40, right: 40 });
  const inset = await app.box('#unitCards');
  await app.safeArea({});
  assert.equal(free.bottom - inset.bottom, 34, 'safe area bottom');
  assert.deepEqual([inset.x - free.x, free.right - inset.right], [40, 40], 'safe area sides');
  await app.eval(() => window.T.input.showInfo('hello'));
  const info = await app.box('#infoBar');
  assert.ok(info.bottom <= free.y, 'info bar sits above the tray');
  await app.click('.tray-collapse');
  const small = await app.box('#unitCards');
  const lower = await app.box('#infoBar');
  assert.ok(small.h < free.h / 2, `collapsed ${small.h}px of ${free.h}px`);
  assert.ok(lower.bottom > info.bottom + 80 && lower.bottom <= small.y, 'info bar follows it down');
  await app.click('.tray-collapse');

  // a drag that ends on a card or tab scrolls, it does not tap
  for (const [sel, probe] of [
    ['.unit-card', () => window.T.G.selected.length],
    ['.tray-tab[data-filter="missile"]', () => +document
      .querySelector('.tray-tab[data-filter="missile"]').classList.contains('on')]]) {
    await app.eval(() => window.T.hud.clearSelection());
    const c = await app.box(sel), y = c.y + c.h / 2;
    await app.drag([c.x + 4, y], [c.x + c.w - 4, y]);
    assert.equal(await app.eval(probe), 0, `drag across ${sel} is not a tap`);
    await app.click(sel);
    assert.equal(await app.eval(probe), 1, `a tap on ${sel} still works`);
  }
  assert.deepEqual(await app.eval(() => performance.getEntriesByType('resource')
    .map(e => new URL(e.name).origin).filter(o => o !== location.origin)), [],
  'no external textures/images');
});

test('help documents tray tabs, medallion, collapse, deselect', async () => {
  await app.battle('custom');
  await app.click('.tray-pause'); await app.click('#helpBtn');
  const select = await app.eval(() => [...document.querySelectorAll('#help .help-grid > div')]
    .filter(d => d.getBoundingClientRect().height > 0).map(d => d.textContent)
    .find(t => /^Select/.test(t)));
  assert.ok(select, 'the Select help is on screen');
  for (const tab of await app.eval(() =>
    [...document.querySelectorAll('.tray-tab[data-filter]')].map(t => t.firstChild.textContent)))
    assert.ok(select.includes(tab), `help names the ${tab} tab`);
  assert.match(select, /medallion selects your general/);
  assert.match(select, /chevron collapses the tray/);
  assert.match(select, /to deselect/);
  assert.deepEqual(app.errors, []);
});
