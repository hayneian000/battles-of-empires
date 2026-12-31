// army-picker.ts - owned module, see docs/OWNERSHIP.md. Custom battle screen:
// choose two armies of the American war, a year, and your troops (#33). The
// lists and every rule live in src/data/armies/; this file only shows them.
import { $, G } from './core';
import {
  ARMIES, ARMY_RULES, armyBattle, availableUnits, buyArmy, checkArmy, pickCost,
  type ArmyId, type ArmyPick, type ArmyUnit, type PickOptions,
} from './data/armies/index';
import type { ScenarioDef } from './data/types';
import { countUnits } from './grammar';
import { showInfo } from './input';
import { statCardButton } from './stat-card';

const S = {
  on: false, year: 1776 as number,
  mine: 'us' as ArmyId, enemy: 'britain' as ArmyId,
  pick: {} as ArmyPick,
};
const IDS = Object.keys(ARMIES) as ArmyId[];
const YEARS = Array.from({ length: ARMY_RULES.lastYear - ARMY_RULES.firstYear + 1 },
  (_, i) => ARMY_RULES.firstYear + i);
const ROLE_NAME = { infantry: 'Infantry', light: 'Light troops', cavalry: 'Cavalry', guns: 'Guns', general: 'General' };

const opts = (): PickOptions => ({ year: S.year, against: S.enemy });
const suggest = () => { S.pick = buyArmy(ARMIES[S.mine], opts()); };
const count = () => Object.values(S.pick).reduce((a, b) => a + b, 0);

/** True when the screen is set to the American war. */
export function armyMode(): boolean { return S.on; }

export function buildArmyBattle(base: ScenarioDef, scale: number, enemyScale: number): ScenarioDef {
  if (!count()) { suggest(); render(); } // an empty army cannot fight
  return armyBattle(base, {
    mine: S.mine, enemy: S.enemy, year: S.year, pick: { ...S.pick }, scale, enemyScale });
}

/** France joins in 1778, so choosing it moves an earlier year forward. */
function fixYear(note: boolean) {
  const late = [S.mine, S.enemy].map(id => ARMIES[id]).find(a => a.from > S.year);
  if (!late) return;
  S.year = late.from;
  if (note) showInfo(`${late.name} joins the war in ${late.from}. Year set to ${late.from}.`);
}

/** After a change of year or enemy, drop only what is no longer allowed. */
function trim() {
  const open = new Set(availableUnits(ARMIES[S.mine], opts()).map(u => u.key));
  for (const k in S.pick) if (!open.has(k)) delete S.pick[k];
}

function change(u: ArmyUnit, by: 1 | -1) {
  const n = (S.pick[u.key] || 0) + by;
  if (n < 0) return;
  const next = { ...S.pick, [u.key]: n };
  if (by > 0) {
    const problem = checkArmy(ARMIES[S.mine], next, opts())[0];
    if (problem) { showInfo(problem); return; }
  }
  if (!n) delete next[u.key];
  S.pick = next;
  render();
}

function unitRow(u: ArmyUnit): HTMLElement {
  const n = S.pick[u.key] || 0;
  const row = document.createElement('div');
  row.className = 'builder-row'; row.dataset.unit = u.key;
  const words = document.createElement('div');
  words.className = 'army-words';
  const name = document.createElement('b'); name.textContent = u.def.name;
  const info = document.createElement('small');
  info.textContent = `${u.cost} pts, ${Math.round(u.def.men * G.menScale)} men` + (u.limit ? `, max\u00a0${u.limit}` : '');
  words.append(name, info);
  const step = (text: string, label: string, by: 1 | -1) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = text; b.setAttribute('aria-label', `${label} ${u.def.name}`);
    if (by < 0 && !n) b.disabled = true;
    b.addEventListener('click', () => {
      change(u, by);
      // The row was rebuilt: keep keyboard focus on the same button.
      (document.querySelector(`[data-unit="${u.key}"] [aria-label^="${label}"]`) as HTMLElement | null)?.focus();
    });
    return b;
  };
  const num = document.createElement('span'); num.className = 'army-count'; num.textContent = String(n);
  const stats = statCardButton(u.key, () => ({
    factionLabel: ARMIES[S.mine].name, points: u.cost, menScale: G.menScale, menNote: `at ${G.menScale}x troops per unit`,
  }));
  stats.classList.add('army-stats');
  row.append(words, stats, step('-', 'Remove', -1), num, step('+', 'Add', 1));
  return row;
}

function render() {
  const army = ARMIES[S.mine];
  $('armyPicker').classList.toggle('hidden', !S.on);
  $('optSide').parentElement!.classList.toggle('hidden', S.on);
  $('builderWrap').classList.toggle('hidden', S.on);
  document.querySelectorAll<HTMLElement>('#optWar button').forEach(b =>
    b.classList.toggle('on', (b.dataset.v === 'america') === S.on));
  if (!S.on) return;
  ($('armyYear') as HTMLSelectElement).value = String(S.year);
  ($('armyMine') as HTMLSelectElement).value = S.mine;
  ($('armyEnemy') as HTMLSelectElement).value = S.enemy;
  const rows = $('armyRows'); rows.innerHTML = '';
  let role = '';
  for (const u of availableUnits(army, opts())) {
    if (u.role !== role) {
      role = u.role;
      const h = document.createElement('h4'); h.textContent = ROLE_NAME[u.role]; rows.append(h);
    }
    rows.append(unitRow(u));
  }
  $('armyTotal').textContent =
    `${countUnits(count())} and your general. ${pickCost(army, S.pick)} of ${ARMY_RULES.budget} points. ` +
    `The enemy spends about the same.`;
}

const CSS = `
  #armyPicker{text-align:left}
  #armyPicker select{flex:1;min-width:0;min-height:44px;background:#2a2214;color:var(--ink);
    border:1px solid #57451f;border-radius:8px;padding:8px 10px;font-size:16px}
  #armyRows{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0}
  #armyRows h4{grid-column:1/-1;margin:8px 0 0;color:var(--brass);font-variant:small-caps;font-size:15px}
  #armyRows .army-words{flex:1;min-width:0}
  #armyRows .army-words b,#armyRows .army-words small{display:block}
  #armyRows .army-words small{color:var(--ink-dim);font-size:12px;margin-top:2px}
  #armyRows .builder-row button{flex:none}
  #armyRows .builder-row button:disabled{opacity:.35}
  #armyRows .builder-row .army-stats{width:auto;min-width:52px;font-size:12px}
  #armyRows .army-count{min-width:16px;text-align:center;font-weight:bold}
  .army-tools{display:flex;gap:8px;margin:6px 0}
  .army-tools button{min-height:44px;flex:1;background:#2a2214;color:var(--ink);border:1px solid #57451f;border-radius:8px;font-size:14px}
  @media (max-width:760px){#armyRows{grid-template-columns:1fr}}`;

/** Adds the picker to the custom battle card. Built here, like the points
 *  builder, so index.html (a shared file) stays untouched. */
export function mountArmyPicker() {
  if (document.getElementById('armyPicker')) return;
  const css = document.createElement('style'); css.textContent = CSS; document.head.append(css);
  const war = document.createElement('div');
  war.className = 'opt-row';
  war.innerHTML = '<label>Armies</label><div class="seg" id="optWar">' +
    '<button data-v="classic" class="on" data-tip="Redcoats against Bluecoats, about 1750">Red and Blue</button>' +
    '<button data-v="america" data-tip="Pick any two of six armies, 1776 to 1781">American war</button></div>';
  const choice = (id: string, label: string) =>
    `<div class="opt-row"><label for="${id}">${label}</label><select id="${id}"></select></div>`;
  const box = document.createElement('div');
  box.id = 'armyPicker'; box.className = 'hidden';
  box.innerHTML = choice('armyMine', 'Your army') + choice('armyEnemy', 'Enemy army') + choice('armyYear', 'Year') +
    '<div class="army-tools"><button type="button" id="armySuggest">Suggest an army</button>' +
    '<button type="button" id="armyClear">Clear</button></div>' +
    '<div id="armyRows"></div><div id="armyTotal" class="brief-note" role="status"></div>';
  $('optSide').parentElement!.before(war, box);

  const fill = (id: string, items: [string, string][]) => {
    for (const [v, t] of items) $(id).append(new Option(t, v));
  };
  const names = IDS.map(id => [id, ARMIES[id].name] as [string, string]);
  fill('armyMine', names); fill('armyEnemy', names);
  fill('armyYear', YEARS.map(y => [String(y), String(y)]));
  const on = (id: string, fn: (v: string) => void) =>
    $(id).addEventListener('change', e => { fn((e.target as HTMLSelectElement).value); render(); });
  on('armyMine', v => { S.mine = v as ArmyId; fixYear(true); suggest(); });
  on('armyEnemy', v => { S.enemy = v as ArmyId; fixYear(true); trim(); });
  on('armyYear', v => { S.year = Number(v); fixYear(true); trim(); });
  $('armySuggest').addEventListener('click', () => { suggest(); render(); });
  $('armyClear').addEventListener('click', () => { S.pick = {}; render(); });
  document.querySelectorAll<HTMLElement>('#optWar button').forEach(b => b.addEventListener('click', () => {
    S.on = b.dataset.v === 'america';
    if (S.on && !count()) suggest();
    render();
  }));
}
