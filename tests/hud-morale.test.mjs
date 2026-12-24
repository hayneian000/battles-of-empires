// HUD morale read (Attila A8/D4): named dominant factor + combat
// read on the selected panel and unit cards, one morale vocabulary,
// diff-only panel/card updates. hud.ts cannot be imported in node
// (extensionless module imports), so HUD wiring is asserted as a
// static contract like ui-diet.test.mjs; the helper behaviour behind
// it is asserted for real against ballistics.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { meleeMoraleRead } from '../src/ballistics.ts';

const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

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

test('hud wires meleeMoraleRead with live unit inputs', () => {
  assert.match(hud, /import \{ meleeMoraleRead \} from '\.\/ballistics'/);
  assert.match(hud, /meleeMoraleRead\(\{/);
  for (const field of ['charging', 'generalNear', 'flanked',
                       'recentCasualties: exchange.cas', 'recentKills: exchange.kills',
                       'lossFraction:', 'fatigue: u.fatigue'])
    assert.ok(hud.includes(field), `helper input ${field} wired`);
  // general aura matches morale.ts radius; general is not near himself
  assert.match(hud, /generalRadius\(traitMods\(u\.side\)\.auraRadius \|\| 1\)/,
    'radius from command.ts, same number morale.ts and the ring use');
  assert.match(hud, /gen !== u/);
  // ring formations have no flank to name
  assert.match(hud, /formation === 'square' \|\| u\.formation === 'schiltron'/);
  // sim shattered flag is authority over helper morale<6 guess:
  // routing at morale 5 can still rally, shattered may sit above 6
  assert.match(hud, /u\.state === 'routing'\s*\? \(u\.shattered \? 'Shattered' : 'Routing'\)/);
  // no positive factor named on a routing unit
  assert.match(hud, /u\.state === 'routing' &&\s*\(r\.factor === 'General nearby'/);
});

test('recent exchange is sampled from cumulative kills/casualties', () => {
  assert.match(hud, /const EXCHANGE_WINDOW = 12/);
  assert.match(hud, /kills: u\.kills, cas: u\.casualties/);
  assert.match(hud, /u\.kills - base\.kills/);
  assert.match(hud, /u\.casualties - base\.cas/);
  assert.match(hud, /for \(const u of G\.units\) recentExchange\(u\)/,
    'exchange history warmed for all units');
  // combat word only once blows are exchanged, not on charge/rout alone
  assert.match(hud, /const inCombat = u\.engaged \|\| exchange\.kills \+ exchange\.cas > 0/);
});

test('one morale vocabulary: 27 reads Wavering, never Ready', () => {
  assert.ok(!/Confident|Shaken/.test(hud), 'old ladder words gone');
  const moraleWord = hud.slice(hud.indexOf('export function moraleWord'),
                               hud.indexOf('export function isCharging'));
  assert.match(moraleWord, /u\.morale < 38\) return 'Wavering'/);
  assert.match(moraleWord, /u\.morale < 58\) return 'Steady'/);
  assert.match(moraleWord, /return 'Eager'/);
  const stateWord = hud.slice(hud.indexOf('export function unitStateWord'),
                              hud.indexOf('// ---- morale read'));
  const waveringAt = stateWord.indexOf("return 'Wavering'");
  assert.ok(waveringAt >= 0 && waveringAt < stateWord.indexOf("return 'Ready'"),
    'wavering outranks Ready');
  assert.ok(waveringAt < stateWord.indexOf("return 'Marching'") ||
            waveringAt < stateWord.indexOf("'Running' : 'Marching'"),
    'wavering outranks activity words');
});

test('panel read line is diffed spans, no per-tick innerHTML rebuild', () => {
  assert.ok(hud.includes('data-ss="readMain"'), 'panel read main span');
  assert.ok(hud.includes('data-ss="readCombat"'), 'panel combat span');
  assert.match(hud, /function diffSelPanel/);
  assert.match(hud, /panelReadText\(u, read\)/);
  assert.ok(!hud.includes('stats.innerHTML'), 'stats innerHTML rebuild gone');
  assert.ok(!hud.includes('statsHtml'), 'stats html string gone');
  const panelFn = hud.slice(hud.indexOf('export function updateSelPanel'),
                            hud.indexOf('export function handleOrderButton'));
  assert.equal(panelFn.match(/panel\.innerHTML/g).length, 1,
    'panel innerHTML only in the structure build');
  assert.match(panelFn, /structSig === G\.panelStructSig[\s\S]*?diffSelPanel\(panel, u, extra\);\s*return;/,
    'same-structure ticks diff only');
  // expanded panel shows the exchange numbers behind the read
  assert.match(hud, /exchange \+\$\{read\.exchange\.kills\}\/-\$\{read\.exchange\.cas\}/);
});

test('unit cards carry the compact read, sig-diffed', () => {
  assert.match(hud, /const readText = cardReadText\(u, read\)/);
  assert.match(hud, /const sig = `\$\{alive\}\|\$\{Math\.round\(u\.morale\)\}/);
  assert.ok(hud.includes('|${readText}|${rClass}'), 'card sig includes read + class');
  assert.match(hud, /\(card as any\)\._state/);
  // compact factor names for the narrow card; panel keeps full names
  assert.match(hud, /'Casualties sustained': 'Casualties'/);
  assert.match(hud, /'General nearby': 'General near'/);
  assert.match(hud, /\$\{r\.label\}: \$\{short\} · \$\{r\.combat\}/);
});

test('card/panel read CSS: wrapped reserved lines, severity colours', () => {
  const block = html.slice(html.indexOf('morale read (Attila A8/D4)'));
  assert.match(block, /\.uc-state\{white-space:normal/);
  assert.match(block, /min-height:38px/, '3-line reserved card read');
  assert.match(block, /#infoBar\{bottom:calc\(124px/, 'infoBar clears taller strip');
  assert.match(block, /#selPanel\{bottom:calc\(118px/, 'portrait panel clears taller strip');
  assert.match(block, /-webkit-line-clamp:2/);
  for (const cls of ['.read-winning', '.read-losing', '.read-even',
                     '.read-wavering', '.read-routing', '.morale-read'])
    assert.ok(block.includes(cls), `${cls} styled`);
});
