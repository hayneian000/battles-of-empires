// main.ts - the sea battle page: fleet screen, deployment, battle and loop.
// Separate from the land game: it shares the build, not any state.
import * as THREE from 'three';
import { DEG, SHOT, SHOT_KINDS } from './data.ts';
import { afloat, board, createBattle, dist, fire, isFleet, isFree, lineOf, stepBattle, type Battle, type SeaEvent, type Ship, type Side } from './battle.ts';
import { createMinds } from './captains.ts';
import { fleetList, suggestFleet } from './navies.ts';
import { claimLines, drawnPoses, formLine, linePoses, linesOf, liveIn, orderAhead, orderAttack, orderDrawn, orderStop, orderTo, reform, shift, splitUp, turnedPoses, type Pose } from './lines.ts';
import { PROBLEM_TEXT, beginBattle, deployEnemy, makeRoom, place, problemWith, resetFleet, type Problem } from './deploy.ts';
import { createScene } from './scene.ts';
import { LinePreview, createShipView, type ShipView } from './ships.ts';
import { Effects } from './effects.ts';
import { listen, type Drag } from './controls.ts';
import { loadChoice, showSetup } from './setup.ts';
import { $, clearLabels, helpText, pop, press, resultText, say, tagShip, updateHud, updatePops, type Project } from './hud.ts';

const STEP = 1 / 30;
const coarse = matchMedia('(pointer:coarse)').matches, canvas = $('c') as HTMLCanvasElement;
const sea = createScene(canvas, coarse), effects = new Effects(sea.scene, coarse), minds = createMinds(), preview = new LinePreview(sea.scene);
const cam = { x: 0, z: 0, yaw: 0, pitch: .45, d: 300 }, choice = loadChoice();
/** Ids of the ships the player has picked. */
const sel = new Set<number>();
let battle: Battle, views: ShipView[] = [], zone: THREE.Group | null = null;
let playing = false, paused = false, fast = false, boxMode = false, ending = false, clock = 0;

// ---------------------------------------------------------------- setting up

/** The gold deployment zone, clipped to the edge of the map. */
function zoneOutline(b: Battle): THREE.Group {
  const { halfWidth: w, near, far } = b.map.zone, shape = new THREE.Shape(), pts: [number, number][] = [[-w, near], [w, near]];
  for (let i = 0; i <= 24; i++) { const x = w - 2 * w * i / 24; pts.push([x, Math.min(far, Math.sqrt(Math.max(0, b.map.bound ** 2 - x * x)))]); }
  pts.forEach(([x, d], i) => (i ? shape.lineTo(x, d) : shape.moveTo(x, d)));
  const g = new THREE.Group(), gold = { color: '#f2c14e', transparent: true, depthWrite: false, side: THREE.DoubleSide };
  const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ ...gold, opacity: .1 }));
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
/** Look at the player's whole fleet, also on a tall phone. */
function frameFleet(): void {
  const mine = battle.ships.filter(o => !o.team), xs = mine.map(o => o.x), zs = mine.map(o => o.z);
  const wide = (Math.max(...xs) - Math.min(...xs)) / 2 + 50, tall = innerWidth < innerHeight;
  Object.assign(cam, { x: (Math.max(...xs) + Math.min(...xs)) / 2, z: Math.max(...zs) * .72 + Math.min(...zs) * .28, yaw: 0, pitch: tall ? .88 : .7,
    d: Math.max(330, wide / (Math.tan(23 * DEG) * innerWidth / innerHeight)) });
}
function setUp(): void {
  views.forEach(v => v.remove());
  effects.clear(); clearLabels(); dropZone(); preview.hide(); sel.clear();
  battle = createBattle({
    map: choice.map, seed: Math.floor(Math.random() * 2 ** 31), factions: [choice.me, choice.foe],
    fleets: [fleetList(choice.fleet), fleetList(suggestFleet(choice.foe, choice.size))],
  });
  if (!battle.ships.some(o => !o.team)) return; // fleet screen with nothing bought yet
  deployEnemy(battle); resetFleet(battle, 0);
  sea.setMap(battle.map);
  views = battle.ships.map(o => createShipView(sea.scene, o));
  ending = paused = boxMode = false;
  frameFleet();
}
function openSetup(): void {
  playing = false;
  showOverlay();
  $('veil').classList.add('full');
  showSetup($('card'), choice, () => {}, toDeployment);
  $('veil').scrollTop = 0;
}
function showOverlay(): void { $('veil').hidden = false; $('bar').hidden = $('labels').hidden = $('top').hidden = true; }
function toDeployment(): void {
  effects.unlock();
  setUp();
  playing = true;
  for (const l of linesOf(battle, 0).slice(0, 1)) for (const i of l.ids) sel.add(i);
  zone = zoneOutline(battle); sea.scene.add(zone);
  $('veil').hidden = true; $('bar').hidden = $('labels').hidden = $('top').hidden = false;
  say(coarse ? 'Drag ships to move them. Hold, then drag, to draw a line' : 'Drag ships to move them. Right-drag to draw a line', 6);
}
function toBattle(): void {
  if (!beginBattle(battle)) return;
  dropZone(); preview.hide();
  orderAhead(battle, linesOf(battle, 0)); // under way from the start
  frameFleet();
  cam.z -= cam.d * .06; cam.d *= 1.12; cam.pitch = Math.min(cam.pitch, .72);
  say(coarse ? 'Tap the sea to sail there, or an enemy to attack in line' : 'Right-click the sea to sail there, or an enemy to attack in line', 6);
}
function finish(): void {
  playing = false;
  const { title, body } = resultText(battle);
  showOverlay();
  $('veil').classList.remove('full');
  $('card').onclick = null;
  $('card').innerHTML = `<h1>${title}</h1>${body}<button id="start">Same fleets again</button> <button id="change">Change fleets</button>`;
  $('start').onclick = toDeployment; $('change').onclick = openSetup;
}

// ---------------------------------------------------------------- camera and picking

function placeCamera(): void {
  cam.pitch = Math.min(1.35, Math.max(.16, cam.pitch)); cam.d = Math.min(1300, Math.max(60, cam.d));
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
function toSegment(x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x, dy = b.y - a.y, t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + dx * t - x, a.y + dy * t - y);
}
/** The ship under the pointer: anywhere on the hull or up the masts. With `team`, only that side's. */
function shipAt(x: number, y: number, team?: number): Ship | null {
  let best: Ship | null = null, top = Infinity;
  for (const v of views) {
    const o = v.o;
    if (!afloat(o) || (team !== undefined && o.team !== team)) continue;
    const foot = project(o.x, 2, o.z), sx = Math.sin(o.h) * v.L / 2, sz = Math.cos(o.h) * v.L / 2;
    if (!foot.seen) continue;
    const bow = project(o.x + sx, 4, o.z + sz), stern = project(o.x - sx, 4, o.z - sz), mast = project(o.x, v.top * .85, o.z);
    const wide = Math.hypot(mast.x - foot.x, mast.y - foot.y) * .22; // sails reach out from the mast
    if (!mast.seen || !bow.seen || !stern.seen) continue; // partly behind the camera
    const hull = toSegment(x, y, bow, stern), rig = toSegment(x, y, foot, mast), near = Math.min(hull, rig);
    // Where ships overlap, the one whose middle is nearest wins, not the biggest.
    if (Math.min(hull - 4, rig - wide) < (coarse ? 20 : 9) && near < top) { top = near; best = o; }
  }
  return best;
}

// ---------------------------------------------------------------- picking ships

const picked = (): Ship[] => battle.ships.filter(o => sel.has(o.id) && afloat(o));
const choose = (ships: Ship[], add = false) => { if (!add) sel.clear(); for (const o of ships) sel.add(o.id); };
/** The picked ships line by line, without changing any line yet. */
function groups(): { ships: Ship[]; form: 'astern' | 'abreast' }[] {
  return linesOf(battle, 0).map(l => ({ ships: liveIn(battle, l).filter(o => sel.has(o.id)), form: l.form })).filter(g => g.ships.length);
}
/** First pick takes the line, a second pick that one ship. Shift adds or takes away. */
function pick(o: Ship, add: boolean): void {
  const mates = liveIn(battle, lineOf(battle, o));
  if (add) { if (sel.has(o.id)) sel.delete(o.id); else sel.add(o.id); }
  else if (mates.length > 1 && sel.size === mates.length && mates.every(q => sel.has(q.id))) choose([o]);
  else choose(mates);
}

// ---------------------------------------------------------------- moving and ordering

const refuse = (why: Problem): void => { if (why) say(PROBLEM_TEXT[why], 2.4); };
const blocked = (p: { x: number; z: number }): boolean => battle.map.islands.some(c => dist(c, p) < c.r + 8);
function warnShallow(poses: { o: Ship; x: number; z: number }[]): void {
  if (poses.some(p => p.o.c.deep && battle.map.shoals.some(c => dist(c, p) < c.r))) say('Shallow water there: your deep ships will run aground');
}
/** Deployment: put these ships here and leave them as drawn until they get an order. */
function settle(poses: Pose[]): boolean {
  const why = place(battle, poses);
  refuse(why);
  if (!why) for (const l of claimLines(battle, poses.map(p => p.o))) l.posted = true;
  return !why;
}
function goTo(p: THREE.Vector3): void {
  if (!picked().length) { say('Pick some ships first'); return; }
  if (battle.phase === 'deploy') { // move the picked ships here as they stand
    const poses = picked().map(o => ({ o, x: o.x, z: o.z, h: o.h })), n = poses.length;
    settle(makeRoom(battle, shift(poses, p.x - poses.reduce((a, q) => a + q.x, 0) / n, p.z - poses.reduce((a, q) => a + q.z, 0) / n)));
    return;
  }
  if (blocked(p)) { say('That is land'); return; }
  orderTo(battle, claimLines(battle, picked()), p);
  warnShallow(picked().map(o => ({ o, x: p.x, z: p.z })));
}
function turn(degrees: number): void {
  const poses = groups().flatMap(g => turnedPoses(g.ships, g.form, degrees * DEG));
  settle(makeRoom(battle, poses));
}

let grab: { from: THREE.Vector3; start: Pose[]; legal: Pose[]; why: Problem } | null = null;
let drawn: { from: THREE.Vector3; poses: Pose[]; legal: boolean } | null = null;
let boxFrom: { x: number; y: number } | null = null;
const put = (poses: Pose[]) => { for (const p of poses) { p.o.x = p.x; p.o.z = p.z; } };

function startDrag(kind: Drag, x: number, y: number): void {
  const from = waterAt(x, y);
  if (kind === 'carry' && from) {
    const o = shipAt(x, y);
    if (o && !sel.has(o.id)) choose(liveIn(battle, lineOf(battle, o)));
    const start = picked().map(q => ({ o: q, x: q.x, z: q.z, h: q.h }));
    grab = { from, start, legal: start, why: '' };
  } else if (kind === 'draw' && from) {
    drawn = { from, poses: [], legal: false };
    if (coarse) say('Drag to draw the line', 1.5);
  } else if (kind === 'box') boxFrom = { x, y };
}
function moveDrag(kind: Drag, x: number, y: number, dx: number, dy: number): void {
  if (kind === 'pan') {
    const k = cam.d * .0016, f = k * 1.4;
    cam.x += Math.cos(cam.yaw) * dx * k + Math.sin(cam.yaw) * dy * f;
    cam.z += -Math.sin(cam.yaw) * dx * k + Math.cos(cam.yaw) * dy * f;
  } else if (kind === 'tilt') { cam.yaw -= dx * .006; cam.pitch += dy * .005; }
  else if (kind === 'box' && boxFrom) {
    Object.assign($('boxview').style, { left: `${Math.min(x, boxFrom.x)}px`, top: `${Math.min(y, boxFrom.y)}px`, width: `${Math.abs(x - boxFrom.x)}px`, height: `${Math.abs(y - boxFrom.y)}px` });
    $('boxview').hidden = false;
  } else if (kind === 'carry' && grab) {
    const p = waterAt(x, y);
    if (!p) return;
    // Ships follow the pointer, slide along the zone's edge and step round others. No room at all shows red.
    const poses = makeRoom(battle, shift(grab.start, p.x - grab.from.x, p.z - grab.from.z));
    grab.why = problemWith(battle, poses);
    if (!grab.why) grab.legal = poses;
    put(poses);
  } else if (kind === 'draw' && drawn) {
    const p = waterAt(x, y);
    if (!p) return;
    const poses = drawnPoses(groups(), drawn.from, p, cam.yaw);
    drawn.poses = battle.phase === 'deploy' ? makeRoom(battle, poses) : poses;
    drawn.legal = battle.phase === 'deploy' ? !problemWith(battle, drawn.poses) : !drawn.poses.some(blocked);
    preview.show(drawn.poses, drawn.legal);
  }
}
function endDrag(kind: Drag, x: number, y: number): void {
  if (kind === 'carry' && grab) {
    put(grab.start); // judge the drop from where the ships really were
    if (grab.why) say(`${PROBLEM_TEXT[grab.why]}. Moved to the nearest good spot`, 2.4);
    settle(grab.legal);
  } else if (kind === 'draw' && drawn?.poses.length) {
    if (battle.phase === 'deploy') settle(drawn.poses);
    else if (!drawn.legal) say('Part of that line is on land');
    else { orderDrawn(battle, drawn.poses); warnShallow(drawn.poses); }
  } else if (kind === 'box' && boxFrom) {
    const [l, r] = [boxFrom.x, x].sort((a, b) => a - b), [t, d] = [boxFrom.y, y].sort((a, b) => a - b);
    choose(battle.ships.filter(o => { const p = project(o.x, 6, o.z); return !o.team && afloat(o) && p.seen && p.x >= l && p.x <= r && p.y >= t && p.y <= d; }));
    boxMode = false;
  }
  clearDrag();
}
function clearDrag(): void { grab = null; drawn = null; boxFrom = null; preview.hide(); $('boxview').hidden = true; }

listen(canvas, {
  kind(p) {
    if (!playing || battle.phase === 'over') return p.button ? 'tilt' : 'pan';
    if (p.button === 1 || (p.button === 2 && (p.alt || !picked().length))) return 'tilt';
    if (p.button === 2) return 'draw';
    if (boxMode || (p.shift && !p.touch)) return 'box';
    const o = battle.phase === 'deploy' ? shipAt(p.x, p.y) : null;
    return o && !o.team ? 'carry' : 'pan';
  },
  canDraw: () => playing && battle.phase !== 'over' && !boxMode && picked().length > 0,
  start: startDrag, move: moveDrag, end: endDrag,
  cancel() { if (grab) put(grab.start); clearDrag(); },
  tap(p) {
    if (!playing || battle.phase === 'over' || p.button === 1) return;
    const order = p.button === 2, at = waterAt(p.x, p.y);
    // An order is meant for the enemy, even with your own sails in the way.
    const o = (order ? shipAt(p.x, p.y, 1) : null) ?? shipAt(p.x, p.y);
    if (o && !o.team && !order) { pick(o, p.shift); return; }
    if (o?.team && battle.phase === 'fight' && picked().length) {
      if (order || p.touch) {
        orderAttack(battle, claimLines(battle, picked()), o);
        say(`Attacking ${o.name} in line`);
      } else {
        for (const s of picked()) s.focus = o.id;
        say(`Guns will favour the enemy ${o.name}`);
      }
    } else if ((order || p.touch) && at) goTo(at);
    else if (!p.shift) sel.clear();
  },
  pinch(zoom, twist, lift) { cam.d *= zoom; cam.yaw += twist; cam.pitch += lift * .004; },
  zoom(delta) { cam.d *= Math.exp(delta * .0011); },
});

// ---------------------------------------------------------------- keys and buttons

const keys = new Set<string>();
// A clicked button must not keep the keyboard, or Space would press it again instead of pausing.
addEventListener('click', e => { if (e.detail && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur(); });
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'a' && playing) { e.preventDefault(); $('all').click(); return; }
  if (e.ctrlKey || e.metaKey) return;
  keys.add(k);
  if (!playing || e.repeat) return;
  if (k === ' ' && battle.phase === 'fight' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); $('pause').click(); }
  const line = k >= '1' && k <= '9' ? linesOf(battle, 0)[Number(k) - 1] : undefined;
  if (line) choose(liveIn(battle, line));
  if (k === 'escape') sel.clear();
  if (k === 'g') $('join').click();
  if (k === 'x' && battle.phase === 'fight') $('stop').click();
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
$('cards').onclick = e => {
  const b = (e.target as HTMLElement).closest('button'), line = b && battle.lines.find(l => l.id === Number(b.dataset.line));
  if (!line) return;
  const ships = liveIn(battle, line), again = ships.length === sel.size && ships.every(o => sel.has(o.id));
  if (again && ships[0]) { cam.x = ships[0].x; cam.z = ships[0].z; } // picked already: go and look
  else choose(ships, e.shiftKey);
};
$('all').onclick = () => choose(battle.ships.filter(o => !o.team && afloat(o)));
$('box').onclick = () => { boxMode = !boxMode; if (boxMode) say('Drag a box around your ships'); };
$('join').onclick = () => {
  const ships = picked();
  if (ships.length < 2) return;
  const l = formLine(battle, ships);
  l.posted = l.free = false;
  if (battle.phase === 'fight') orderAhead(battle, [l]);
  if (battle.phase === 'deploy') { // close up behind the leader where that fits
    const lead = ships.find(o => o.id === l.ids[0])!, why = place(battle, makeRoom(battle, linePoses(liveIn(battle, l), l.form, lead.x, lead.z, lead.h)));
    l.posted = !!why;
  }
  say(`${ships.length} ships joined in one line`);
};
$('split').onclick = () => {
  const ships = picked();
  splitUp(battle, ships);
  if (battle.phase === 'fight') orderAhead(battle, claimLines(battle, ships));
  else for (const o of ships) lineOf(battle, o).posted = true;
};
$('form').onclick = () => {
  const lines = claimLines(battle, picked()), form = lines[0]?.form === 'astern' ? 'abreast' : 'astern';
  for (const l of lines) {
    if (battle.phase === 'fight') { reform(battle, l, form); continue; }
    const ships = liveIn(battle, l), flat = linePoses(ships, form, 0, 0, ships[0].h), n = ships.length;
    const mid = (k: 'x' | 'z') => ships.reduce((a, o) => a + o[k], 0) / n - flat.reduce((a, p) => a + p[k], 0) / n;
    if (settle(makeRoom(battle, shift(flat, mid('x'), mid('z'))))) l.form = form;
  }
  if (battle.phase === 'fight') say(form === 'astern' ? 'Forming line astern' : 'Forming line abreast');
};
$('left').onclick = () => turn(15);
$('right').onclick = () => turn(-15);
$('reset').onclick = () => { resetFleet(battle, 0); sel.clear(); frameFleet(); };
$('fleets').onclick = openSetup;
$('begin').onclick = toBattle;
$('shot').onclick = () => {
  const s = picked();
  if (!s.length) return;
  const kind = SHOT_KINDS[(SHOT_KINDS.indexOf(s[0].shot) + 1) % SHOT_KINDS.length];
  for (const o of s) o.shot = kind;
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
$('free').onclick = () => {
  const s = picked();
  if (!s.length) return;
  const free = !isFree(battle, s[0]);
  const lines = claimLines(battle, s);
  orderAhead(battle, lines);
  if (free) for (const l of lines) { l.free = true; l.posted = false; }
  say(free ? 'Captains will find their own shots' : 'Back under your orders');
};
$('stop').onclick = () => { if (picked().length) { orderStop(battle, claimLines(battle, picked())); say('Heaving to'); } };
$('board').onclick = () => { picked().some(o => board(battle, o)); };
$('pause').onclick = () => { paused = !paused; };
$('fast').onclick = () => { fast = !fast; };
$('snd').onclick = () => { effects.sound = !effects.sound; effects.unlock(); press($('snd'), effects.sound); };
$('help').onclick = () => { $('helpcard').hidden = !$('helpcard').hidden; if (battle.phase === 'fight') paused = !$('helpcard').hidden; };
$('helpcard').innerHTML = `${helpText(coarse)}<button id="closehelp">Got it</button>`;
$('closehelp').onclick = () => $('help').click();

// ---------------------------------------------------------------- loop

function tell(e: SeaEvent): void {
  if (e.k === 'fire') {
    const to = views[e.to];
    effects.broadside(battle, e, views[e.from], to, cam, isFleet(battle));
    if (e.rake) effects.after(battle.t + e.d / 150 + .3, () => pop(to.o, e.rake === 'stern' ? 'Stern rake!' : 'Bow rake!', to.o.team ? '#ffd36b' : '#ff9a86'));
    return;
  }
  const v = views[e.k === 'board' ? e.from : e.id], o = v.o, name = o.team ? `Enemy ${o.name}` : o.name;
  if (e.k === 'ground') { say(`${name} has run aground!`); pop(o, 'Aground!', '#f3e9d2'); }
  else if (e.k === 'board') { say(`${name} is boarding ${battle.ships[e.to].name}!`); pop(o, 'Boarding!', '#ffd36b'); }
  else if (e.k === 'strike') { say(o.team ? `${name} strikes her colours` : `${name} has been taken`); v.strikeFlag(); }
  else if (e.k === 'sink') say(`${name} is going down`);
  else { say(`${name} blows up!`); v.blownUp = true; effects.explode(o); }
}

let last = 0, owed = 0;
function frame(now: number): void {
  requestAnimationFrame(frame);
  const real = Math.min(.05, Math.max(0, (now - last) / 1000)), dt = (playing || battle.phase === 'over') && !paused ? real * (fast ? 2 : 1) : 0;
  last = now; clock += real;
  if (battle.phase === 'fight' && playing) for (owed += dt; owed >= STEP; owed -= STEP) stepBattle(battle, minds, STEP);
  // Shot already in the air keeps flying after the last ship gives in.
  else if (battle.phase === 'over') battle.t += dt;
  for (const e of battle.events.splice(0)) tell(e);
  if (battle.phase === 'over' && !ending) { ending = true; paused = false; const over = battle; setTimeout(() => { if (battle === over) finish(); }, 3200); }
  if (playing) keyCamera(real);
  placeCamera();
  sea.update(clock, battle.windTo);
  effects.update(battle, dt);
  const chosen = new Set(playing && battle.phase !== 'over' ? picked() : []), fighting = battle.phase === 'fight';
  for (const v of views) {
    const on = chosen.has(v.o), focused = !!v.o.team && [...chosen].some(o => o.focus === v.o.id);
    v.update(battle, { time: clock, real, dt, chosen: on, many: chosen.size > 1, focused, bad: on && !!grab?.why, fighting });
    if (fighting) effects.smoulder(v, battle.windTo, dt);
    if (playing) tagShip(battle, v, on, on && chosen.size === 1, project);
  }
  updatePops(real, project);
  if (playing) updateHud(battle, { sel, paused, fast, sound: effects.sound, box: boxMode, yaw: cam.yaw });
  sea.renderer.render(sea.scene, sea.camera);
}
function resize(): void { sea.resize(); effects.resize(sea.renderer.getPixelRatio()); }
addEventListener('resize', resize);
resize();
setUp();
openSetup();
requestAnimationFrame(frame);
/** Same idea as window.__game on the land page: for QA scripts. */
Object.assign(window, { __naval: { get battle() { return battle; }, get views() { return views; }, sel, cam, project, minds, stepBattle, renderer: sea.renderer } });
