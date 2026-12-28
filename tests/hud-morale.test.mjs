// HUD morale read (Attila A8/D4): named dominant factor + combat
// read on the selected panel and unit cards, one morale vocabulary,
// diff-only panel/card updates. The helper is asserted in node against
// ballistics.ts, the HUD around it on the running app
// (tests/app-harness.mjs).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, LANDSCAPE, openApp, PORTRAIT } from './app-harness.mjs';
import { meleeMoraleRead } from '../src/ballistics.ts';

test('helper ladder: morale 27 is Wavering with named factor + losing read', () => {
  const base = { state: 'wavering', morale: 27, lossFraction: 0.5, fatigue: 20,
    charging: false, generalNear: false, flanked: false,
    recentCasualties: 7, recentKills: 1 };
  assert.deepEqual(meleeMoraleRead(base),
    { label: 'Wavering', factor: 'Casualties sustained', combat: 'losing' });
  assert.equal(meleeMoraleRead({ ...base, morale: 80, lossFraction: 0,
    charging: true, recentCasualties: 0, recentKills: 0 }).factor, 'Charging');
  assert.equal(meleeMoraleRead({ ...base, morale: 80, lossFraction: 0,
    generalNear: true, recentCasualties: 0, recentKills: 0 }).factor, 'General nearby');
  assert.equal(meleeMoraleRead({ ...base, flanked: true }).factor, 'Flanked');
  assert.equal(meleeMoraleRead({ ...base, morale: 70, lossFraction: 0.1,
    recentCasualties: 1, recentKills: 8 }).combat, 'winning');
  assert.equal(meleeMoraleRead({ ...base, morale: 70, lossFraction: 0.1,
    recentCasualties: 3, recentKills: 4 }).combat, 'even');
});

let app;
before(async () => { app = await openApp(); });
after(closeApp);
/** A quiet field: unit u steady at the origin facing north, enemy e and
 *  the general far off, everyone else further still. fn(u, e, gen, T). */
const scene = (fn, id = 'custom') => app.battle(id).then(() => app.eval((id2, src) => {
  const T = window.T, G = T.G;
  G.units.forEach((x, i) => { x.x = -200 + (i % 20) * 4; x.z = x.side === 'a' ? 165 : -165; });
  const u = G.units.find(x => x.side === 'a' && x.def.missile && x.formation === 'line');
  const e = G.units.find(x => x.side === 'b' && !x.def.mounted && x.def.missile);
  const gen = G.units.find(x => x.side === 'a' && x.def.general);
  Object.assign(u, { x: 100, z: 0, facing: 0, morale: 80 });
  return (0, eval)(`(${src})`)(u, e, gen, T);
}, id, String(fn)));

test('hud reads morale from live unit inputs', async () => {
  const f = await scene((u, e, gen, T) => {
    const out = {}, read = () => T.hud.moraleRead(u);
    const kill = n => u.men.forEach((m, i) => { m.alive = i >= n; });
    out.quiet = read().factor;
    kill(Math.ceil(u.men.length * 0.4)); out.losses = read().factor; kill(0);
    u.fatigue = 70; out.fatigue = read().factor; u.fatigue = 0;
    // the general steadies inside his radius only, and not himself
    const r = 200; gen.z = 0;
    let edge = 0; for (let d = 1; d < r; d++) { gen.x = u.x - d; if (read().factor === 'General nearby') edge = d; }
    out.edge = edge; out.radius = Math.round(T.command.generalRadius(1));
    out.self = T.hud.moraleRead(gen).factor;
    gen.x = u.x - 10; gen.state = 'routing'; out.routingGeneral = read().factor; gen.state = 'steady';
    out.withGeneral = read().factor; gen.x = -200; gen.z = 165;
    // an enemy on the flank, but a square has no flank
    e.x = u.x + 9; e.z = 0; out.flank = read().factor;
    u.formation = 'square'; out.square = read().factor; u.formation = 'line';
    e.x = u.x + 60; out.farFlank = read().factor;
    e.x = u.x; e.z = -20; Object.assign(u, { order: 'attack', target: e, speedNow: 4, run: true });
    out.charging = read().factor;
    return out;
  });
  assert.deepEqual([f.quiet, f.losses, f.fatigue], ['In melee', 'Casualties sustained', 'Winded']);
  assert.ok(Math.abs(f.edge - f.radius) <= 1, `aura ends at ${f.edge}m, command.ts says ${f.radius}m`);
  assert.deepEqual([f.withGeneral, f.self, f.routingGeneral], ['General nearby', 'In melee', 'In melee']);
  assert.deepEqual([f.flank, f.square, f.farFlank], ['Flanked', 'In melee', 'In melee']);
  assert.equal(f.charging, 'Charging');

  // the sim's shattered flag decides, not the helper's morale<6 guess
  const rout = await scene((u, e, gen, T) => {
    const label = (morale, shattered) => { Object.assign(u, { state: 'routing', morale, shattered });
      return T.hud.moraleRead(u).label; };
    const labels = [label(5, false), label(20, true)];
    Object.assign(u, { shattered: false }); Object.assign(gen, { x: u.x - 10, z: 0 });
    return { labels, text: T.hud.panelReadText(u, T.hud.moraleRead(u)).main };
  });
  assert.deepEqual(rout.labels, ['Routing', 'Shattered']);
  assert.equal(rout.text, 'Routing', 'no positive factor named on a routing unit');
});

test('recent exchange is sampled from cumulative kills/casualties', async () => {
  const x = await scene((u, e, gen, T) => {
    const { G } = T, at = (t, kills, casualties) => { G.battleTime = t;
      Object.assign(u, { kills, casualties }); T.hud.updateHUD(true);
      const r = T.hud.moraleRead(u); return [r.exchange.kills, r.exchange.cas, r.inCombat, r.combat]; };
    at(80, 40, 30); at(90, 40, 30);
    const out = { start: at(100, 40, 30), blows: at(103, 48, 31), hold: at(110, 48, 31), old: at(120, 48, 31) };
    out.losing = at(121, 48, 40);
    // history is warmed for units nobody has selected, enemies included
    G.selected = []; e.kills = 0; e.casualties = 0; 
    for (const t of [130, 140, 150]) { G.battleTime = t; T.hud.updateHUD(true); }
    e.kills = 9; G.battleTime = 152; T.hud.updateHUD(true);
    out.enemy = T.hud.moraleRead(e).exchange;
    return out;
  });
  assert.deepEqual(x.start, [0, 0, false, 'even'], 'old totals are not a fight');
  assert.deepEqual(x.blows, [8, 1, true, 'winning']);
  assert.deepEqual(x.hold, [8, 1, true, 'winning'], 'inside the 12s window');
  assert.deepEqual(x.old, [0, 0, false, 'even'], 'forgotten after it');
  assert.deepEqual(x.losing, [0, 9, true, 'losing']);
  assert.deepEqual(x.enemy, { kills: 9, cas: 0 });
});

test('one morale vocabulary: 27 reads Wavering, never Ready', async () => {
  const w = await scene((u, e, gen, T) => {
    const at = m => { u.morale = m; return T.hud.moraleWord(u); };
    const words = [27, 37, 38, 57, 58, 90].map(at);
    const doing = o => { const was = { ...u }; Object.assign(u, { morale: 27 }, o);
      const word = T.hud.unitStateWord(u); Object.assign(u, was); return word; };
    u.morale = 27; T.hud.selectUnits([u]); T.hud.handleOrderButton('expand');
    return { words, idle: doing({}), marching: doing({ speedNow: 1, run: false }), running: doing({ speedNow: 3, run: true }),
      screen: document.getElementById('selPanel').innerText + document.getElementById('unitCards').innerText };
  });
  assert.deepEqual(w.words, ['Wavering', 'Wavering', 'Steady', 'Steady', 'Eager', 'Eager']);
  assert.deepEqual([w.idle, w.marching, w.running], ['Wavering', 'Wavering', 'Wavering'],
    'wavering outranks Ready and activity words');
  assert.match(w.screen, /Wavering/);
  assert.doesNotMatch(w.screen, /Confident|Shaken/, 'old ladder words gone');
});

test('panel read line is diffed spans, no per-tick innerHTML rebuild', async () => {
  const p = await scene((u, e, gen, T) => {
    const { G, hud } = T, q = s => document.querySelector('#selPanel ' + s);
    hud.selectUnits([u]); hud.handleOrderButton('expand');
    const nodes = () => ['#formSelect', '[data-act="run"]', '[data-ss="readMain"]', '[data-ss="readCombat"]'].map(q);
    const was = nodes(), before = q('[data-ss="readMain"]').textContent;
    G.battleTime = 50; hud.updateHUD(true); q('#formSelect').focus();
    G.battleTime = 52; Object.assign(u, { morale: 27, kills: u.kills + 2, casualties: u.casualties + 9, engaged: true });
    u.men.slice(0, 30).forEach(m => { m.alive = false; });
    hud.updateHUD(true);
    return { same: nodes().every((n, i) => n === was[i]), focused: document.activeElement === was[0],
      before, main: q('[data-ss="readMain"]').textContent, combat: q('[data-ss="readCombat"]').textContent,
      factors: q('[data-ss="factors"]').textContent };
  });
  assert.ok(p.same, 'a tick keeps the very same buttons, dropdown and spans');
  assert.ok(p.focused, 'so an open dropdown is not closed under the finger');
  assert.notEqual(p.before, p.main);
  assert.equal(p.main, 'Wavering: Casualties sustained');
  assert.equal(p.combat, ' · combat losing');
  assert.match(p.factors, /exchange \+2\/-9/, 'expanded panel shows the numbers behind the read');
});

test('unit cards carry the compact read, sig-diffed', async () => {
  const c = await scene(async (u, e, gen, T) => {
    const { G, hud } = T, card = document.querySelector(`.unit-card[data-unit-id="${u.id}"]`);
    const text = () => { hud.updateHUD(true); return card.querySelector('.uc-state').textContent; };
    const out = {};
    G.battleTime = 50; text(); G.battleTime = 52;
    Object.assign(u, { morale: 27, casualties: u.casualties + 9 });
    u.men.slice(0, 30).forEach(m => { m.alive = false; });
    out.casualties = text(); out.cls = card.querySelector('.uc-state').className;
    let writes = 0; const mo = new MutationObserver(r => { writes += r.length; });
    mo.observe(card, { subtree: true, childList: true, attributes: true, characterData: true });
    text(); text(); await new Promise(r => setTimeout(r)); out.idleWrites = writes;
    u.morale = 70; text(); await new Promise(r => setTimeout(r)); out.changeWrites = writes; mo.disconnect();
    u.men.forEach(m => { m.alive = true; }); text();
    // only the read changes here: men, morale and state do not
    Object.assign(gen, { x: u.x - 10, z: 0 });
    out.general = text();
    out.panel = hud.panelReadText(u, hud.moraleRead(u)).main;
    return out;
  });
  assert.equal(c.casualties, 'Wavering: Casualties · losing', 'compact factor name + combat word');
  assert.match(c.cls, /read-wavering/);
  assert.equal(c.idleWrites, 0, 'an unchanged card is not touched');
  assert.ok(c.changeWrites > 0);
  assert.match(c.general, /General near(?!by)/); assert.match(c.panel, /General nearby/, 'panel keeps full names');
});

test('card/panel read CSS: wrapped reserved lines, severity colours', async () => {
  for (const size of [{}, PORTRAIT, LANDSCAPE]) {
    const a = await openApp(size); await a.battle('custom');
    const m = await a.eval(() => {
      const { hud, G } = window.T, card = document.querySelector('.unit-card'), st = card.querySelector('.uc-state');
      const at = t => { st.textContent = t; const r = st.getBoundingClientRect();
        return { card: card.getBoundingClientRect().height, top: r.top, cut: st.scrollHeight - st.clientHeight }; };
      const short = at('Eager'), long = at('Wavering: General near · winning');
      hud.selectUnits([G.units[0]]);
      const colour = (el, cls) => { el.className = el.className.replace(/ ?read-\w+/g, '') + ' read-' + cls;
        return getComputedStyle(el).color; };
      hud.handleOrderButton('expand');
      const line = document.querySelector('[data-ss="readMain"]');
      const all = el => Object.fromEntries(['none', 'winning', 'losing', 'even', 'wavering', 'routing'].map(c => [c, colour(el, c)]));
      return { short, long, card: all(st), panel: all(line) };
    });
    assert.deepEqual([m.long.card, m.long.top], [m.short.card, m.short.top], 'a longer read never shifts the card');
    assert.equal(m.long.cut, 0, 'and wraps instead of being cut');
    for (const c of [m.card, m.panel]) {
      assert.equal(new Set([c.none, c.winning, c.losing, c.even, c.wavering]).size, 5, JSON.stringify(c));
      const [r, g] = c.winning.match(/\d+/g).map(Number), [r2, g2] = c.routing.match(/\d+/g).map(Number);
      assert.ok(g > r && r2 > g2, 'winning is green, routing is red');
    }
    assert.deepEqual(a.errors, []);
    await a.close();
  }
});
