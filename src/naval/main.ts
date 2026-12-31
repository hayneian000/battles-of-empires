// main.ts - the sea battle page: camera, input, deployment and the loop.
// Separate from the land game: it shares the build, not any state.
import * as THREE from 'three';
import { DEG, SHOT, type BattleId, type ShotKind } from './data.ts';
import { afloat, board, createBattle, dist, fire, isFleet, isFree, stepBattle, type Battle, type SeaEvent, type Ship, type Side } from './battle.ts';
import { createMinds, lineOf } from './captains.ts';
import { PROBLEM_TEXT, beginBattle, deployEnemy, inLine, placeShip, placeSquadron, resetFleet, turnShips, type Problem } from './deploy.ts';
import { createScene } from './scene.ts';
import { createShipView, type ShipView } from './ships.ts';
import { Effects } from './effects.ts';
import {
  $, buildCards, buildShots, chosenShips, clearLabels, closeCard, introText, openCard, pop, press, resultText, say, tagShip,
  updateHud, updatePops, type Project, type Selection,
} from './hud.ts';

const STEP = 1 / 30;
const coarse = matchMedia('(pointer:coarse)').matches, canvas = $('c') as HTMLCanvasElement;
const sea = createScene(canvas, coarse), effects = new Effects(sea.scene, coarse), minds = createMinds();
const cam = { x: 0, z: 0, yaw: 0, pitch: .45, d: 300 };
let battle: Battle, size: BattleId = 'fleet', views: ShipView[] = [], sel: Selection = { squadrons: [0], one: null };
let zone: THREE.Group | null = null, playing = false, paused = false, fast = false, ending = false, warnUntil = 0, clock = 0;

// ---------------------------------------------------------------- setting up

/** The gold deployment zone, clipped to the edge of the map. */
function zoneOutline(b: Battle): THREE.Group {
  const { halfWidth: w, near, far } = b.def.zone, shape = new THREE.Shape(), pts: [number, number][] = [];
  const clip = (x: number, d: number): [number, number] => [x, Math.min(d, Math.sqrt(Math.max(0, b.map.bound ** 2 - x * x)))];
  pts.push([-w, near], [w, near]);
  for (let i = 0; i <= 24; i++) pts.push(clip(w - 2 * w * i / 24, far));
  pts.forEach(([x, d], i) => (i ? shape.lineTo(x, d) : shape.moveTo(x, d)));
  const g = new THREE.Group(), gold = { color: '#f2c14e', transparent: true, depthWrite: false, side: THREE.DoubleSide };
  const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ ...gold, opacity: .13 }));
  fill.rotation.x = -Math.PI / 2; fill.position.y = .3;
  g.add(fill);
  const edge = new THREE.MeshBasicMaterial({ ...gold, opacity: .85 });
  pts.forEach(([x, d], i) => {
    const [x2, d2] = pts[(i + 1) % pts.length], m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, Math.hypot(x2 - x, d2 - d)).rotateX(-Math.PI / 2), edge);
    m.position.set((x + x2) / 2, .35, -(d + d2) / 2); m.rotation.y = Math.atan2(x2 - x, -(d2 - d));
    g.add(m);
  });
  g.children.forEach(m => { m.renderOrder = 1; });
  return g;
}
function dropZone(): void {
  if (!zone) return;
  sea.scene.remove(zone);
  zone.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
  zone = null;
}

/** A fresh battle, both fleets on their starting lines. */
function setUp(): void {
  views.forEach(v => v.remove());
  effects.clear(); clearLabels(); dropZone();
  battle = createBattle(size, Math.floor(Math.random() * 2 ** 31));
  deployEnemy(battle); resetFleet(battle, 0);
  sea.setMap(battle.map);
  views = battle.ships.map(o => createShipView(sea.scene, o));
  sel = { squadrons: [0], one: null }; ending = paused = false;
  // Far enough back to see every squadron, also on a tall phone.
  const fleet = battle.squadrons[0].map(q => battle.ships[q.ids[0]].x), left = Math.min(...fleet), right = Math.max(...fleet);
  const fit = ((right - left) / 2 + 45) / (Math.tan(23 * DEG) * innerWidth / innerHeight);
  const d = Math.max(fit, (isFleet(battle) ? 1.15 : .9) * battle.def.front);
  Object.assign(cam, { x: (left + right) / 2, z: -battle.def.front * .82, yaw: 0, pitch: innerWidth < innerHeight ? .85 : .62, d });
  buildCards(battle);
}
function toDeployment(): void {
  effects.unlock();
  if (battle.phase !== 'deploy') setUp();
  playing = true;
  zone = zoneOutline(battle); sea.scene.add(zone);
  closeCard();
  say(coarse ? 'Drag a ship to move its squadron inside the gold zone' : 'Drag a ship to move its squadron. Right-click to face it that way', 6);
}
function toBattle(): void {
  if (!beginBattle(battle)) return;
  dropZone();
  cam.pitch = .46; cam.d = Math.min(cam.d, 480);
  say(coarse ? 'Pick a squadron, then tap the sea to sail there' : 'Pick a squadron, then right-click the sea to sail there', 5);
}
function finish(): void {
  playing = false;
  const { title, body } = resultText(battle);
  openCard(title, body, 'Deploy again', size, pickSize, toDeployment);
}
function pickSize(id: BattleId): void { size = id; if (battle.phase !== 'over') setUp(); }

// ---------------------------------------------------------------- camera

function placeCamera(): void {
  cam.pitch = Math.min(1.35, Math.max(.16, cam.pitch)); cam.d = Math.min(1100, Math.max(70, cam.d));
  const l = Math.hypot(cam.x, cam.z), max = battle.map.bound;
  if (l > max) { cam.x *= max / l; cam.z *= max / l; }
  const flat = Math.cos(cam.pitch) * cam.d;
  sea.camera.position.set(cam.x - Math.sin(cam.yaw) * flat, Math.sin(cam.pitch) * cam.d + 6, cam.z - Math.cos(cam.yaw) * flat);
  sea.camera.lookAt(cam.x, 8, cam.z);
  // Lift the middle of the view clear of the controls.
  sea.camera.setViewOffset(innerWidth, innerHeight, 0, playing ? Math.min(.12 * innerHeight, 57) : 0, innerWidth, innerHeight);
  sea.camera.updateMatrixWorld();
}
const spot = new THREE.Vector3();
const project: Project = (x, y, z) => {
  spot.set(x, y, z).project(sea.camera);
  return { x: (spot.x + 1) / 2 * innerWidth, y: (1 - spot.y) / 2 * innerHeight, seen: spot.z < 1 };
};
const ray = new THREE.Raycaster(), water = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function waterAt(x: number, y: number): THREE.Vector3 | null {
  ray.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2), sea.camera);
  return ray.ray.intersectPlane(water, new THREE.Vector3());
}
function shipAt(x: number, y: number): Ship | null {
  let best: Ship | null = null, near = coarse ? 46 : 38;
  for (const { o, H } of views) {
    const p = project(o.x, H, o.z), d = Math.hypot(p.x - x, p.y - y);
    if (afloat(o) && p.seen && d < near) { near = d; best = o; }
  }
  return best;
}

// ---------------------------------------------------------------- orders

const picked = () => chosenShips(battle, sel);
/** First pick takes the squadron, a second pick takes that one ship. */
function pick(o: Ship): void {
  const many = battle.squadrons[0][o.squadron].ids.length > 1, again = sel.one === null && sel.squadrons.length === 1 && sel.squadrons[0] === o.squadron;
  sel = { squadrons: [o.squadron], one: many && (o.solo || again) ? o.id : null };
}
function sailTo(p: THREE.Vector3): void {
  const shallow = (ships: Ship[]) => {
    if (ships.some(o => o.c.deep) && battle.map.shoals.some(c => dist(c, p) < c.r)) say('Shallow water there: your big ships will run aground');
  };
  if (sel.one !== null) {
    const o = battle.ships[sel.one];
    if (!afloat(o)) return;
    if (!o.solo && battle.squadrons[0][o.squadron].ids.length > 1) say('Ship detached. Give its squadron an order to call it back');
    o.solo = true; o.free = false; o.order = { k: 'go', x: p.x, z: p.z };
    shallow([o]);
    return;
  }
  let base: { x: number; z: number; h: number } | null = null;
  for (const i of sel.squadrons) {
    const q = battle.squadrons[0][i], ships = q.ids.map(k => battle.ships[k]).filter(afloat);
    if (!ships.length) continue;
    q.free = false;
    for (const o of ships) { o.solo = false; o.free = false; }
    const lead = lineOf(battle, q)[0] ?? ships[0];
    base ??= { x: lead.x, z: lead.z, h: Math.atan2(p.x - lead.x, p.z - lead.z) };
    // Squadrons ordered together keep their places side by side.
    const side = Math.max(-150, Math.min(150, (lead.x - base.x) * Math.cos(base.h) - (lead.z - base.z) * Math.sin(base.h)));
    lead.order = { k: 'go', x: p.x + Math.cos(base.h) * side, z: p.z - Math.sin(base.h) * side };
    shallow(ships);
  }
}
function tap(x: number, y: number, order: boolean, touch: boolean): void {
  if (!playing || battle.phase === 'over') return;
  const o = shipAt(x, y), p = waterAt(x, y);
  if (battle.phase === 'deploy') {
    if (order) { if (p) faceTowards(p); } else if (o && !o.team) pick(o);
    return;
  }
  if (o && !o.team && !order) { pick(o); return; }
  if (o?.team) {
    for (const s of picked()) s.focus = o.id;
    say(`Guns will favour the enemy ${o.c.label.toLowerCase()}`);
    return;
  }
  if ((order || touch) && p) sailTo(p);
}
function toggleFree(): void {
  const ships = picked();
  if (!ships.length) return;
  const free = !isFree(battle, ships[0]);
  if (sel.one !== null && battle.squadrons[0][ships[0].squadron].ids.length > 1) Object.assign(ships[0], { solo: true, free });
  else for (const i of sel.squadrons) {
    battle.squadrons[0][i].free = free;
    for (const k of battle.squadrons[0][i].ids) battle.ships[k].solo = false;
  }
  if (!free) for (const o of ships) if (o.order.k !== 'go') o.order = { k: 'head', h: o.h, sail: .7 };
  say(free ? 'Captains will find their own shots' : 'Back under your orders');
}

// ---------------------------------------------------------------- deployment

function refuse(why: Problem): void {
  if (!why) return;
  warnUntil = clock + .25;
  say(PROBLEM_TEXT[why], 2);
}
/** Ships that turn together: one ship, or each picked squadron's line. */
function deployGroups(): Ship[][] {
  return sel.one !== null ? [[battle.ships[sel.one]]] : sel.squadrons.map(i => inLine(battle, battle.squadrons[0][i])).filter(l => l.length);
}
const turnPicked = (degrees: number) => { for (const g of deployGroups()) refuse(turnShips(battle, g, degrees)); };
function faceTowards(p: THREE.Vector3): void {
  for (const g of deployGroups()) refuse(turnShips(battle, g, (Math.atan2(p.x - g[0].x, p.z - g[0].z) - g[0].h) / DEG));
}
interface Carry { o: Ship; lead: Ship; dx: number; dz: number }
/** Start dragging the ship under the pointer, or its whole squadron. */
function pickUp(x: number, y: number): Carry | null {
  const o = battle.phase === 'deploy' && playing ? shipAt(x, y) : null, p = o && waterAt(x, y);
  if (!o || !p || o.team) return null;
  if (sel.one !== o.id && (o.solo || !sel.squadrons.includes(o.squadron) || sel.squadrons.length > 1 || sel.one !== null))
    sel = { squadrons: [o.squadron], one: o.solo ? o.id : null };
  const lead = sel.one !== null ? o : inLine(battle, battle.squadrons[0][o.squadron])[0];
  return { o, lead, dx: lead.x - p.x, dz: lead.z - p.z };
}
function carryTo(c: Carry, x: number, y: number): void {
  const p = waterAt(x, y);
  if (!p) return;
  refuse(sel.one !== null ? placeShip(battle, c.lead, p.x + c.dx, p.z + c.dz) : placeSquadron(battle, 0, c.o.squadron, p.x + c.dx, p.z + c.dz));
}

// ---------------------------------------------------------------- pointer and keys

const pointers = new Map<number, { x: number; y: number; button: number }>();
let moved = 0, pinch: { d: number; r: number; m: number } | null = null, carry: Carry | null = null;
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button });
  moved = pointers.size === 1 ? 0 : 99; pinch = null;
  carry = pointers.size === 1 && e.button === 0 ? pickUp(e.clientX, e.clientY) : null;
});
canvas.addEventListener('pointermove', e => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (pointers.size === 1) {
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved <= 9) return;
    if (carry) carryTo(carry, e.clientX, e.clientY);
    else if (p.button) { cam.yaw -= dx * .006; cam.pitch += dy * .005; }
    else {
      const k = cam.d * .0016, f = k * 1.4;
      cam.x += Math.cos(cam.yaw) * dx * k + Math.sin(cam.yaw) * dy * f;
      cam.z += -Math.sin(cam.yaw) * dx * k + Math.cos(cam.yaw) * dy * f;
    }
    return;
  }
  const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y), r = Math.atan2(b.y - a.y, b.x - a.x), m = (a.y + b.y) / 2;
  if (pinch) { cam.d *= pinch.d / d; cam.yaw += Math.atan2(Math.sin(r - pinch.r), Math.cos(r - pinch.r)); cam.pitch += (m - pinch.m) * .004; }
  pinch = { d, r, m };
});
function release(e: PointerEvent): void {
  const p = pointers.get(e.pointerId);
  pointers.delete(e.pointerId); pinch = null; carry = null;
  if (p && e.type === 'pointerup' && moved <= 9 && !pointers.size) tap(e.clientX, e.clientY, p.button === 2, e.pointerType !== 'mouse');
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('wheel', e => { e.preventDefault(); cam.d *= Math.exp(e.deltaY * .0011); }, { passive: false });
const keys = new Set<string>();
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  keys.add(k);
  if (!playing || e.repeat) return;
  if (k === ' ' && battle.phase === 'fight' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); $('pause').click(); }
  if ('123'.includes(k) && battle.squadrons[0][+k - 1]) sel = { squadrons: [+k - 1], one: null };
  if (k === '4') $('all').click();
  if (k === 'f' && battle.phase === 'fight') $('fire').click();
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
function keyCamera(real: number): void {
  const on = (...k: string[]) => (k.some(q => keys.has(q)) ? 1 : 0), k = real * cam.d * .8;
  const right = on('d', 'arrowright') - on('a', 'arrowleft'), up = on('w', 'arrowup') - on('s', 'arrowdown');
  cam.x += (-Math.cos(cam.yaw) * right + Math.sin(cam.yaw) * up) * k;
  cam.z += (Math.sin(cam.yaw) * right + Math.cos(cam.yaw) * up) * k;
  cam.yaw += (on('q') - on('e')) * real * 1.4;
}

// ---------------------------------------------------------------- buttons

buildShots();
$('cards').onclick = e => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  const i = Number(b.dataset.i), again = sel.one === null && sel.squadrons.length === 1 && sel.squadrons[0] === i;
  sel = { squadrons: b.id === 'all' ? battle.squadrons[0].map((_, k) => k) : [i], one: null };
  const lead = again ? picked()[0] : undefined; // picked already: go and look
  if (lead) { cam.x = lead.x; cam.z = lead.z; }
};
$('shots').onclick = e => {
  const kind = (e.target as HTMLElement).closest('button')?.dataset.k as ShotKind | undefined;
  if (!kind) return;
  for (const o of picked()) o.shot = kind;
  say(SHOT[kind].tip);
};
$('sail').onclick = () => { const s = picked(), set = s[0]?.set === 1 ? .5 : 1; for (const o of s) o.set = set; };
$('hold').onclick = () => {
  const s = picked(), hold = !s[0]?.hold;
  for (const o of s) o.hold = hold;
  if (s.length) say(hold ? 'Holding fire: press Fire when you like the shot' : 'Guns will fire as soon as they bear');
};
$('fire').onclick = () => {
  let n = 0;
  for (const o of picked()) for (const side of [0, 1] as Side[]) if (fire(battle, o, side)) n++;
  if (!n) say('No loaded side has a target in its arc');
};
$('free').onclick = toggleFree;
$('board').onclick = () => { picked().some(o => board(battle, o)); };
$('pause').onclick = () => { paused = !paused; };
$('fast').onclick = () => { fast = !fast; };
$('snd').onclick = () => { effects.sound = !effects.sound; effects.unlock(); press($('snd'), effects.sound); };
$('left').onclick = () => turnPicked(15);
$('right').onclick = () => turnPicked(-15);
$('reset').onclick = () => { resetFleet(battle, 0); sel = { squadrons: [0], one: null }; };
$('begin').onclick = toBattle;

// ---------------------------------------------------------------- loop

function tell(e: SeaEvent): void {
  const many = isFleet(battle);
  if (e.k === 'fire') {
    const to = views[e.to];
    effects.broadside(battle, e, views[e.from], to, cam, many);
    if (e.rake) effects.after(battle.t + e.d / 150 + .3, () => pop(to.o, e.rake === 'stern' ? 'Stern rake!' : 'Bow rake!', to.o.team ? '#ffd36b' : '#ff9a86'));
    return;
  }
  const v = views[e.k === 'board' ? e.from : e.id], o = v.o, name = `${o.team ? 'The enemy' : 'Your'} ${o.c.label.toLowerCase()}`;
  if (e.k === 'ground') { say(`${name} has run aground!`); pop(o, 'Aground!', '#f3e9d2'); }
  else if (e.k === 'board') { say(`${name} is boarding!`); pop(o, 'Boarding!', '#ffd36b'); }
  else if (e.k === 'silence') { say('The battery is silenced!'); pop(o, 'Silenced!', '#ffd36b'); }
  else if (e.k === 'strike') { say(o.team ? `${name} strikes her colours` : `${name} has been taken`); v.strikeFlag(); }
  else if (e.k === 'sink') say(`${name} is going down`);
  else { say(`${name} blows up!`); v.blownUp = true; effects.explode(o); }
}

let last = 0, owed = 0;
function frame(now: number): void {
  requestAnimationFrame(frame);
  const real = Math.min(.05, Math.max(0, (now - last) / 1000)), dt = (playing || battle.phase === 'over') && !paused ? real * (fast ? 2 : 1) : 0;
  last = now; clock += real;
  if (battle.phase === 'fight') for (owed += dt; owed >= STEP; owed -= STEP) stepBattle(battle, minds, STEP);
  // Shot already in the air keeps flying after the last ship gives in.
  else if (battle.phase === 'over') battle.t += dt;
  for (const e of battle.events.splice(0)) tell(e);
  if (battle.phase === 'over' && !ending) { ending = true; paused = false; setTimeout(finish, 3200); }
  if (playing) keyCamera(real);
  placeCamera();
  sea.update(clock, battle.windTo);
  effects.update(battle, dt);
  const chosen = new Set(playing && battle.phase !== 'over' ? picked() : []), fighting = battle.phase === 'fight';
  for (const v of views) {
    const on = chosen.has(v.o), focused = !!v.o.team && [...chosen].some(o => o.focus === v.o.id);
    v.update(battle, { time: clock, real, dt, chosen: on, focused, bad: on && clock < warnUntil, fighting });
    if (fighting) effects.smoulder(v, battle.windTo, dt);
    if (playing) tagShip(battle, v, on, sel.one === v.o.id, project);
  }
  updatePops(real, project);
  if (playing) updateHud(battle, { sel, paused, fast, sound: effects.sound, yaw: cam.yaw });
  sea.renderer.render(sea.scene, sea.camera);
}
function resize(): void { sea.resize(); effects.resize(sea.renderer.getPixelRatio()); }
addEventListener('resize', resize);
resize();
setUp();
openCard('Sea battle', introText(coarse), 'Deploy your fleet', size, pickSize, toDeployment);
requestAnimationFrame(frame);
/** Same idea as window.__game on the land page: for QA scripts. */
Object.assign(window, { __naval: { get battle() { return battle; }, get views() { return views; }, get sel() { return sel; }, cam, project, minds, stepBattle, renderer: sea.renderer } });
