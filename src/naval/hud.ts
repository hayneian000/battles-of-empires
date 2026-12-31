// hud.ts - cards, buttons, labels over ships and the start/result card.
import { BATTLES, SHOT, type BattleId, type ShotKind } from './data.ts';
import { afloat, bearing, boardTarget, isFleet, isFree, pickTarget, rakeOf, windFactor, wrap, type Battle, type Ship } from './battle.ts';
import { TEAM_COLOR, type ShipView } from './ships.ts';

export const $ = (id: string): HTMLElement => document.getElementById(id)!;
const button = (id: string) => $(id) as HTMLButtonElement;
export const press = (e: Element, on: boolean): void => { if (e.getAttribute('aria-pressed') !== String(on)) e.setAttribute('aria-pressed', String(on)); };
const text = (e: Element, t: string): void => { if (e.textContent !== t) e.textContent = t; };
const show = (id: string, on: boolean): void => { $(id).hidden = !on; };

/** What the player has picked: whole squadrons, or one ship. */
export interface Selection { squadrons: number[]; one: number | null }
export function chosenShips(b: Battle, sel: Selection): Ship[] {
  const all = sel.one !== null ? [b.ships[sel.one]] : sel.squadrons.flatMap(i => b.squadrons[0][i].ids.map(k => b.ships[k])).filter(o => !o.solo);
  return all.filter(afloat);
}

let msgTimer = 0;
export function say(t: string, seconds = 3.6): void {
  $('msg').textContent = t; $('msg').style.opacity = '1';
  clearTimeout(msgTimer);
  msgTimer = window.setTimeout(() => { $('msg').style.opacity = '0'; }, seconds * 1000);
}

export function buildCards(b: Battle): void {
  $('cards').innerHTML = b.squadrons[0].map((q, i) => `<button class="ship" id="s${i}" data-i="${i}"><b></b>${q.ids.length > 1
    ? `<span class="pips">${q.ids.map(() => '<i><u></u></i>').join('')}</span>`
    : '<span>Hull<i><u></u></i>Sails<i><u></u></i>Crew<i><u></u></i></span>'}</button>`).join('') + '<button id="all">All</button>';
}
export function buildShots(): void {
  $('shots').innerHTML = (Object.keys(SHOT) as ShotKind[]).map(k => `<button data-k="${k}">${SHOT[k].label}</button>`).join('');
}

function squadronCard(b: Battle, i: number, picked: boolean): void {
  const q = b.squadrons[0][i], card = button(`s${i}`), bars = card.querySelectorAll('u'), ships = q.ids.map(k => b.ships[k]), live = ships.filter(afloat);
  let note = '';
  if (!live.length) note = ships.length > 1 ? 'gone' : ships[0].state === 'sunk' ? 'sunk' : 'taken';
  else if (live.some(o => o.boarding !== null)) note = 'boarding';
  else if (live.some(o => o.aground > 0)) note = 'aground';
  else if (q.free) note = 'engaging';
  text(card.querySelector('b')!, q.name + (note && `, ${note}`));
  if (ships.length > 1) ships.forEach((o, k) => { bars[k].style.width = `${afloat(o) ? o.hull * 100 : 0}%`; bars[k].parentElement!.classList.toggle('x', !afloat(o)); });
  else [ships[0].hull, ships[0].sail, ships[0].crew].forEach((v, k) => { bars[k].style.width = `${v * 100}%`; });
  card.disabled = !live.length;
  press(card, picked);
}

export interface HudState { sel: Selection; paused: boolean; fast: boolean; sound: boolean; yaw: number }
export function updateHud(b: Battle, s: HudState): void {
  const ships = chosenShips(b, s.sel), first = ships[0] as Ship | undefined, fighting = b.phase === 'fight';
  b.squadrons[0].forEach((_, i) => squadronCard(b, i, s.sel.squadrons.includes(i)));
  press($('all'), s.sel.squadrons.length > 1);
  show('deploybar', b.phase === 'deploy'); show('fightbar', b.phase !== 'deploy'); show('shots', b.phase !== 'deploy');
  show('fast', fighting); show('pause', fighting); show('power', fighting && isFleet(b));
  const power = $('power').children as HTMLCollectionOf<HTMLElement>;
  b.power.forEach((p, i) => { power[i].style.width = `${p * 50}%`; });
  if (first && fighting) {
    for (const k of $('shots').children) press(k, (k as HTMLElement).dataset.k === first.shot);
    text($('sail'), first.set < 1 ? 'Half sail' : 'Full sail');
    press($('hold'), first.hold); press($('free'), isFree(b, first));
    let can = false, rake = false;
    for (const o of ships) for (const side of [0, 1] as const) {
      const e = o.load[side] >= 1 && o.boarding === null ? pickTarget(b, o, side) : null;
      if (e) { can = true; rake ||= !e.battery && rakeOf(bearing(o, e), e.h) !== ''; }
    }
    button('fire').disabled = !can; $('fire').classList.toggle('rake', rake); text($('fire'), rake ? 'Rake!' : 'Fire');
    button('board').disabled = !ships.some(o => boardTarget(b, o));
  }
  press($('pause'), s.paused); text($('pause'), s.paused ? 'Resume' : 'Pause'); press($('fast'), s.fast); press($('snd'), s.sound);
  $('arrow').setAttribute('transform', `rotate(${-wrap(b.windTo - s.yaw) * 180 / Math.PI})`);
  const w = first ? windFactor(b.windTo, first.h) : 0;
  text($('spd'), !first ? '' : w > .88 ? 'Fast on this course' : w > .6 ? 'Fair speed' : 'Slow, close to the wind');
}

// ---------------------------------------------------------------- labels over ships

export type Project = (x: number, y: number, z: number) => { x: number; y: number; seen: boolean };
interface Tag { el: HTMLElement; name: HTMLElement; bar: HTMLElement }
const tags = new Map<number, Tag>();
const pops: { el: HTMLElement; o: Ship; t: number }[] = [];
export function clearLabels(): void { tags.clear(); pops.length = 0; $('labels').textContent = ''; }
export function pop(o: Ship, words: string, color: string): void {
  const el = document.createElement('div');
  el.className = 'pop'; el.textContent = words; el.style.color = color;
  $('labels').append(el); pops.push({ el, o, t: 0 });
}
export function tagShip(b: Battle, v: ShipView, chosen: boolean, alone: boolean, project: Project): void {
  const o = v.o, small = isFleet(b) && !o.battery;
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
  text(tag.name, o.state === 'struck' ? (o.battery ? 'Silenced' : 'Struck') : o.aground > 0 ? 'Aground' : small && !alone ? '' : o.c.label);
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

// ---------------------------------------------------------------- start and result card

export function openCard(title: string, body: string, go: string, current: BattleId, onPick: (id: BattleId) => void, onGo: () => void): void {
  $('card').innerHTML = `<h1>${title}</h1>${body}<div id="pick">${(Object.keys(BATTLES) as BattleId[]).map(k =>
    `<button data-b="${k}" aria-pressed="${k === current}">${BATTLES[k].label}<small>${BATTLES[k].note}</small></button>`).join('')}</div>
    <button id="start">${go}</button> <a class="back" href="./">Back to the main menu</a>`;
  $('veil').hidden = false; $('bar').hidden = true; $('labels').hidden = true;
  $('start').onclick = onGo;
  $('pick').onclick = e => {
    const k = (e.target as HTMLElement).closest('button');
    if (!k) return;
    for (const q of $('pick').children) press(q, q === k);
    onPick(k.dataset.b as BattleId);
  };
}
export function closeCard(): void { $('veil').hidden = true; $('bar').hidden = false; $('labels').hidden = false; }

export function introText(coarse: boolean): string {
  const lines = coarse
    ? ['Deploy first: drag a ship to move its squadron, then turn it with the buttons.', 'In battle, tap a ship to pick its squadron, then tap the sea. The rest follow in line. Tap again for that one ship.', 'Drag the sea to move the view. Two fingers zoom and turn it.']
    : ['Deploy first: drag a ship to move its squadron. Right-click makes it face that way.', 'In battle, click a ship to pick its squadron, then right-click the sea. The rest follow in line. Click again for that one ship.', 'Drag the sea to move the view, right-drag to turn it, scroll to zoom. Space pauses.'];
  lines.push('Press Engage and the captains find their own shots.', 'Pale water is shallow: only frigates and sloops can cross it.');
  return `<p>Your guns point sideways. Cross an enemy's bow or stern and your shot runs the length of the ship, doing about twice the damage.</p><ul>${lines.map(l => `<li>${l}</li>`).join('')}</ul>`;
}
export function resultText(b: Battle): { title: string; body: string } {
  const r = b.result!, minutes = Math.floor(b.t / 60), seconds = String(Math.floor(b.t % 60)).padStart(2, '0');
  const losses = (team: number) => {
    const fleet = b.ships.filter(o => o.team === team && !o.battery), n = (s: Ship['state']) => fleet.filter(o => o.state === s).length;
    return `${n('sunk')} sunk and ${n('struck')} taken, of ${fleet.length}`;
  };
  const share = (i: number) => (b.stats[i].damage ? Math.round(b.stats[i].rakeDamage / b.stats[i].damage * 100) : 0);
  const title = r.win === 0 ? (r.broke ? 'Their fleet breaks and runs' : 'The sea is yours') : r.win < 0 ? 'Nobody is left afloat' : r.broke ? 'Your fleet breaks off' : 'The day is lost';
  return { title, body: `<p>The fight lasted ${minutes}:${seconds}.</p><ul><li>Their losses: ${losses(1)}. Yours: ${losses(0)}.</li>
    <li>You fired ${b.stats[0].broadsides} broadsides, ${b.stats[0].rakes} raking, which did ${share(0)}% of your damage.</li>
    <li>The enemy fired ${b.stats[1].broadsides}, ${b.stats[1].rakes} raking, for ${share(1)}% of theirs.</li></ul>` };
}
