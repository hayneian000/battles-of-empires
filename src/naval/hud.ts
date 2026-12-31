// hud.ts - line cards, buttons, labels over ships and the result card.
import { SHOT } from './data.ts';
import { afloat, bearing, boardTarget, isFleet, isFree, lineOf, pickTarget, rakes, windFactor, wrap, type Battle, type Line, type Ship } from './battle.ts';
import { linesOf, shipsIn } from './lines.ts';
import { TEAM_COLOR, type ShipView } from './ships.ts';

export const $ = (id: string): HTMLElement => document.getElementById(id)!;
const button = (id: string) => $(id) as HTMLButtonElement;
export const press = (e: Element, on: boolean): void => { if (e.getAttribute('aria-pressed') !== String(on)) e.setAttribute('aria-pressed', String(on)); };
const text = (e: Element, t: string): void => { if (e.textContent !== t) e.textContent = t; };
const show = (id: string, on: boolean): void => { $(id).hidden = !on; };

let msgTimer = 0;
export function say(t: string, seconds = 3.6): void {
  $('msg').textContent = t; $('msg').style.opacity = '1';
  clearTimeout(msgTimer);
  msgTimer = window.setTimeout(() => { $('msg').style.opacity = '0'; }, seconds * 1000);
}

/** Card title: a lone ship goes by its name, a line by its place in the fleet. */
export const lineName = (b: Battle, l: Line): string => (l.ids.length === 1 ? b.ships[l.ids[0]].name : `Line ${linesOf(b, l.team).filter(q => q.ids.length > 1).indexOf(l) + 1}`);
let built = '';
/** Rebuild the cards only when lines were joined, split or lost their last ship. */
function buildCards(b: Battle, lines: Line[]): void {
  const key = lines.map(l => `${l.id}:${l.ids.join()}`).join('|');
  if (key === built) return;
  built = key;
  $('cards').innerHTML = lines.map(l => `<button class="ship" data-line="${l.id}"><b></b>${l.ids.length > 1
    ? `<span class="pips">${l.ids.map(() => '<i><u></u></i>').join('')}</span>`
    : '<span class="bars">Hull<i><u></u></i>Sails<i><u></u></i>Crew<i><u></u></i></span>'}</button>`).join('');
}
function updateCard(b: Battle, l: Line, card: HTMLButtonElement, sel: Set<number>): void {
  const bars = card.querySelectorAll('u'), ships = shipsIn(b, l), live = ships.filter(afloat);
  let note = '';
  if (!live.length) note = ships.length > 1 ? 'gone' : ships[0].state === 'sunk' ? 'sunk' : 'taken';
  else if (live.some(o => o.boarding !== null)) note = 'boarding';
  else if (live.some(o => o.aground > 0)) note = 'aground';
  else if (l.free) note = 'engaging';
  else if (l.prey !== null) note = 'attacking';
  text(card.querySelector('b')!, lineName(b, l) + (note && `, ${note}`));
  if (ships.length > 1) ships.forEach((o, k) => {
    bars[k].style.width = `${afloat(o) ? o.hull * 100 : 0}%`;
    bars[k].parentElement!.className = `${afloat(o) ? '' : 'x'}${sel.has(o.id) && sel.size < ships.length ? ' one' : ''}`;
  });
  else [ships[0].hull, ships[0].sail, ships[0].crew].forEach((v, k) => { bars[k].style.width = `${v * 100}%`; });
  card.disabled = !live.length;
  press(card, live.some(o => sel.has(o.id)));
}

export interface HudState { sel: Set<number>; paused: boolean; fast: boolean; sound: boolean; box: boolean; yaw: number }
export function updateHud(b: Battle, s: HudState): void {
  const ships = b.ships.filter(o => s.sel.has(o.id) && afloat(o)), first = ships[0] as Ship | undefined, fighting = b.phase === 'fight', deploying = b.phase === 'deploy';
  const lines = linesOf(b, 0);
  buildCards(b, lines);
  const cards = $('cards').children as HTMLCollectionOf<HTMLButtonElement>;
  lines.forEach((l, i) => updateCard(b, l, cards[i], s.sel));
  press($('all'), !!first && b.ships.every(o => o.team || !afloat(o) || s.sel.has(o.id)));
  for (const id of ['deploybar', 'left', 'right']) show(id, deploying);
  for (const id of ['fightbar', 'shot']) show(id, !deploying);
  show('fast', fighting); show('pause', fighting); show('power', fighting && isFleet(b));
  press($('box'), s.box);
  const picked = new Set(ships.map(o => o.line)), line = first && lineOf(b, first);
  button('join').disabled = ships.length < 2 || picked.size < 2 && shipsIn(b, line!).filter(afloat).length === ships.length;
  button('split').disabled = !ships.some(o => lineOf(b, o).ids.length > 1);
  button('form').disabled = !ships.some(o => lineOf(b, o).ids.length > 1);
  text($('form'), line?.form === 'abreast' ? 'Abreast' : 'Astern');
  for (const id of ['left', 'right', 'shot', 'sail', 'stop', 'hold', 'free']) button(id).disabled = !first;
  const power = $('power').children as HTMLCollectionOf<HTMLElement>;
  b.power.forEach((p, i) => { power[i].style.width = `${p * 50}%`; });
  if (fighting) {
    text($('shot'), first ? SHOT[first.shot].label : 'Shot');
    text($('sail'), first && first.set < 1 ? 'Half sail' : 'Full sail');
    press($('hold'), !!first?.hold); press($('free'), !!first && isFree(b, first));
    let can = false, rake = false;
    for (const o of ships) for (const side of [0, 1] as const) {
      const e = o.load[side] >= 1 && o.boarding === null ? pickTarget(b, o, side) : null;
      if (e) { can = true; rake ||= rakes(b, bearing(o, e), e) !== ''; }
    }
    button('fire').disabled = !can; $('fire').classList.toggle('rake', rake); text($('fire'), rake ? 'Rake!' : 'Fire');
    button('board').disabled = !ships.some(o => boardTarget(b, o));
  }
  press($('pause'), s.paused); text($('pause'), s.paused ? 'Resume' : 'Pause'); press($('fast'), s.fast); press($('snd'), s.sound);
  $('arrow').setAttribute('transform', `rotate(${-wrap(b.windTo - s.yaw) * 180 / Math.PI})`);
  const w = first ? windFactor(b.windTo, first.h) : 0;
  text($('spd'), !first ? '' : first.c.oars && w < .6 ? 'Under oars' : w > .88 ? 'Fast on this course' : w > .6 ? 'Fair speed' : 'Slow, close to the wind');
}

// ---------------------------------------------------------------- labels over ships

export type Project = (x: number, y: number, z: number) => { x: number; y: number; seen: boolean };
interface Tag { el: HTMLElement; name: HTMLElement; bar: HTMLElement }
const tags = new Map<number, Tag>();
const pops: { el: HTMLElement; o: Ship; t: number }[] = [];
export function clearLabels(): void { built = ''; tags.clear(); pops.length = 0; $('labels').textContent = ''; }
export function pop(o: Ship, words: string, color: string): void {
  const el = document.createElement('div');
  el.className = 'pop'; el.textContent = words; el.style.color = color;
  $('labels').append(el); pops.push({ el, o, t: 0 });
}
export function tagShip(b: Battle, v: ShipView, chosen: boolean, alone: boolean, project: Project): void {
  const o = v.o, small = isFleet(b);
  let tag = tags.get(o.id);
  if (!tag) {
    const el = document.createElement('div');
    el.className = `tag${small ? ' s' : ''}`;
    el.innerHTML = `<span></span><i><u style="background:${TEAM_COLOR[o.team]}"></u></i>`;
    $('labels').append(el);
    tag = { el, name: el.querySelector('span')!, bar: el.querySelector('u')! };
    tags.set(o.id, tag);
  }
  const p = project(o.x, v.top, o.z);
  tag.el.style.display = p.seen && o.state !== 'sunk' ? '' : 'none';
  tag.el.style.transform = `translate(${p.x}px,${p.y - 30}px)`;
  tag.el.classList.toggle('on', chosen);
  tag.bar.style.width = `${o.hull * 100}%`;
  text(tag.name, o.state === 'struck' ? 'Struck' : o.aground > 0 ? 'Aground' : small && !alone ? '' : o.name);
}
export function updatePops(real: number, project: Project): void {
  for (let i = pops.length; i--;) {
    const q = pops[i];
    if ((q.t += real) > 2.2) { q.el.remove(); pops.splice(i, 1); continue; }
    const p = project(q.o.x, 30, q.o.z);
    q.el.style.transform = `translate(${p.x}px,${p.y - q.t * 28}px) translate(-50%,-50%)`;
    q.el.style.opacity = String(Math.min(1, (2.2 - q.t) * 2));
  }
}

// ---------------------------------------------------------------- how to play, and the result

export function helpText(coarse: boolean): string {
  const lines = coarse
    ? ['Tap a ship to pick its line. Tap it again for that one ship.', 'In battle, tap the sea to sail there, or an enemy to attack in line.', 'Hold a finger still, then drag, to draw a line: ships form along it and face the arrow.', 'Drag the sea to move the view. Two fingers zoom and turn it. Box selects with a drag.']
    : ['Click a ship to pick its line, again for that one ship. Shift-click adds, Shift-drag draws a box.', 'Right-click the sea to sail there, or an enemy to attack in line.', 'Right-drag to draw a line: ships form along it and face the arrow.', 'Drag the sea to move the view, Alt or middle-drag to turn it, scroll to zoom. Space pauses.'];
  lines.push('Join makes one line of the ships you picked. Split sends them off alone.', 'Astern follows the leader in a column. Abreast sails side by side.',
    'Cross a bow or stern to rake: about twice the damage. Ships in a closed line cover each other, so only the two ends can be raked.', 'Engage lets captains find their own shots.');
  return `<ul>${lines.map(l => `<li>${l}</li>`).join('')}</ul>`;
}
export function resultText(b: Battle): { title: string; body: string } {
  const r = b.result!, minutes = Math.floor(b.t / 60), seconds = String(Math.floor(b.t % 60)).padStart(2, '0');
  const losses = (team: number) => {
    const fleet = b.ships.filter(o => o.team === team), n = (s: Ship['state']) => fleet.filter(o => o.state === s).length;
    return `${n('sunk')} sunk and ${n('struck')} taken, of ${fleet.length}`;
  };
  const share = (i: number) => (b.stats[i].damage ? Math.round(b.stats[i].rakeDamage / b.stats[i].damage * 100) : 0);
  const title = r.win === 0 ? (r.broke ? 'Their fleet breaks and runs' : 'The sea is yours') : r.win < 0 ? 'Nobody is left afloat' : r.broke ? 'Your fleet breaks off' : 'The day is lost';
  return { title, body: `<p>The fight lasted ${minutes}:${seconds}.</p><ul><li>Their losses: ${losses(1)}. Yours: ${losses(0)}.</li>
    <li>You fired ${b.stats[0].broadsides} broadsides, ${b.stats[0].rakes} raking, which did ${share(0)}% of your damage.</li>
    <li>The enemy fired ${b.stats[1].broadsides}, ${b.stats[1].rakes} raking, for ${share(1)}% of theirs.</li></ul>` };
}
