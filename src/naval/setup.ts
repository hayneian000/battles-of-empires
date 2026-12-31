// setup.ts - the fleet screen: pick two navies, a battle size, a sea and
// your ships. Rules and prices live in navies.ts; this only shows them.
import * as THREE from 'three';
import { MAPS, SIZES, type MapId, type SizeId } from './data.ts';
import { FACTIONS, NAVIES, canAdd, checkFleet, pickCost, shipCount, suggestFleet, type FactionId, type FleetPick, type ShipType } from './navies.ts';
import { flagCanvas } from './flags.ts';
import { shipBody } from './ships.ts';

export interface Choice { me: FactionId; foe: FactionId; size: SizeId; map: MapId; fleet: FleetPick }
const KEY = 'boe-naval-setup';
const fresh = (): Choice => ({ me: 'britain', foe: 'france', size: 'fleet', map: 'strait', fleet: suggestFleet('britain', 'fleet') });
export function loadChoice(): Choice {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Choice | null;
    if (c && NAVIES[c.me] && NAVIES[c.foe] && SIZES[c.size] && MAPS[c.map] && !checkFleet(c.me, c.fleet, c.size)) return c;
  } catch { /* no storage, or an old save */ }
  return fresh();
}
export function saveChoice(c: Choice): void { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* private window */ } }

// ---------------------------------------------------------------- pictures

const pictures = new Map<string, string>();
/** Side views of a navy's ships, drawn once with a renderer of their own. */
function drawPictures(ships: ShipType[]): void {
  const todo = ships.filter(s => !pictures.has(s.id));
  if (!todo.length) return;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(300, 200, false);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1.5, 1, 1000), sun = new THREE.DirectionalLight('#ffe2b0', 2.8);
  sun.position.set(6, 7, 5);
  scene.add(new THREE.HemisphereLight('#ffeed2', '#51707a', 1.7), sun);
  for (const c of todo) {
    const { tilt, model, sails, flag } = shipBody({ c });
    for (const s of sails) s.m.rotation.y = s.square ? .5 : -.25;
    flag.rotation.y = .2;
    scene.add(tilt);
    // Same scale rule for all, eased so a gunboat is still readable.
    const mid = model.top * .47, far = 26 + Math.max(model.L * 1.35, model.top * 1.05) * 2.05;
    camera.position.set(far * .82, mid + far * .13, far * .5); camera.lookAt(0, mid, model.L * .04);
    renderer.render(scene, camera);
    pictures.set(c.id, renderer.domElement.toDataURL('image/webp', .85));
    scene.remove(tilt);
    flag.geometry.dispose();
  }
  renderer.dispose(); renderer.forceContextLoss();
}

// ---------------------------------------------------------------- the screen

const flagImage = (f: FactionId) => `<img src="${flagCanvas(f).toDataURL()}" alt="">`;
const pressed = (on: boolean) => `aria-pressed="${on}"`;
function shipCard(s: ShipType, c: Choice): string {
  const n = c.fleet[s.id] ?? 0, facts = [s.oars ? 'Oars' : '', s.deep ? '' : 'Crosses shoals'].filter(Boolean).join(', ');
  // Bars against the best ship of any navy.
  const bar = (label: string, share: number) => `<i title="${label}">${label}<u style="--w:${Math.round(Math.min(1, share) * 100)}%"></u></i>`;
  return `<div class="type${n ? ' on' : ''}"><img src="${pictures.get(s.id)}" alt=""><div class="about"><b>${s.name}</b><p>${s.note}${facts && `. <em>${facts}</em>`}</p>
    <div class="stats">${bar('Guns', s.guns * s.weight / s.reload / 2.15)}${bar('Hull', s.hull / 1540)}${bar('Speed', s.speed / 21)}</div></div>
    <div class="buy"><span>${s.cost}</span><button data-less="${s.id}" aria-label="One fewer ${s.name}" ${n ? '' : 'disabled'}>−</button><output>${n}</output><button data-more="${s.id}" aria-label="One more ${s.name}" ${canAdd(c.fleet, s, c.size) ? '' : 'disabled'}>+</button></div></div>`;
}
/** Fill `root` with the screen. Calls back whenever the choice changes, and to start. */
export function showSetup(root: HTMLElement, c: Choice, changed: () => void, go: () => void): void {
  const draw = () => {
    const navy = NAVIES[c.me], foe = NAVIES[c.foe], wrong = checkFleet(c.me, c.fleet, c.size), size = SIZES[c.size];
    drawPictures(navy.ships);
    const navies = (key: 'me' | 'foe') => FACTIONS.map(f => `<button data-${key}="${f}" ${pressed(c[key] === f)}>${flagImage(f)}<span>${NAVIES[f].name}</span></button>`).join('');
    root.innerHTML = `<h1>Sea battle</h1>
      <h2>Your navy</h2><div class="navies">${navies('me')}</div><p class="trait">${navy.trait}.</p>
      <h2>Enemy</h2><div class="navies">${navies('foe')}</div><p class="trait">${foe.trait}.</p>
      <div class="pair"><div><h2>Size</h2><div class="opts">${(Object.keys(SIZES) as SizeId[]).map(k => `<button data-size="${k}" ${pressed(c.size === k)}>${SIZES[k].label}<small>${SIZES[k].note}</small></button>`).join('')}</div></div>
      <div><h2>Sea</h2><div class="opts">${(Object.keys(MAPS) as MapId[]).map(k => `<button data-map="${k}" ${pressed(c.map === k)}>${MAPS[k].label}<small>${MAPS[k].note}</small></button>`).join('')}</div></div></div>
      <div class="fleethead"><h2>Your fleet</h2><button data-suggest>Suggest a fleet</button><button data-clear>Clear</button></div>
      <div class="types">${navy.ships.map(s => shipCard(s, c)).join('')}</div>
      <div class="launch"><div><b>${pickCost(c.fleet)} of ${size.points} points</b><small>${wrong || `${shipCount(c.fleet)} of up to ${size.maxShips} ships`}</small></div>
      <button id="start" ${wrong ? 'disabled' : ''}>Deploy your fleet</button></div>
      <a class="back" href="./">Back to the main menu</a>`;
  };
  root.onclick = e => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const d = b.dataset;
    if (b.id === 'start') { saveChoice(c); go(); return; }
    if (d.me) { c.me = d.me as FactionId; c.fleet = suggestFleet(c.me, c.size); }
    else if (d.foe) c.foe = d.foe as FactionId;
    else if (d.size) { c.size = d.size as SizeId; c.fleet = suggestFleet(c.me, c.size); }
    else if (d.map) c.map = d.map as MapId;
    else if (d.more) c.fleet[d.more] = (c.fleet[d.more] ?? 0) + 1;
    else if (d.less) { if (!--c.fleet[d.less]) delete c.fleet[d.less]; }
    else if ('suggest' in d) c.fleet = suggestFleet(c.me, c.size);
    else if ('clear' in d) c.fleet = {};
    else return;
    draw(); // the scroll position belongs to the parent, so it stays put
    changed();
  };
  draw();
}
