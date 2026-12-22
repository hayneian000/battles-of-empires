// hud.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { meleeMoraleRead } from './ballistics';
import { onGameEvent, requestTakeControl, type SoundCue } from './contracts/events';
import { coverDetailFor, nearestEnemy, releaseRocks, setFormation } from './combat';
import { $, G, angDiff, clamp, fmtTime, isCoarse, traitMods, type Unit } from './core';
import { ARTILLERY, WEAPONS } from './data/weapons/index';
import { FLAG_INFO } from './flags';
import { HISTORY } from './data/index';
import { showInfo } from './input';
import { generalOf, sideStrength, terrainMoraleFor } from './morale';
import { objectiveText } from './objectives';
import { haltUnit, orderAttack, orderMove } from './orders';
import { type Side } from './data/types';
import { camera, sideFlagKey } from './scene';
import { groundH, slopeAlong, terrainField } from './terrain';
import { groundLabel, sampleAt } from './terrain-combat';
import { aliveMen, isPlayer, unitVisible, unitWidth } from './units';
import * as THREE from 'three';


// ---- mobile HUD auto-fade (UI diet pass 2, Ian: still a little cluttered)
// On coarse pointers the HUD zones fade to ghosts after 4s without a touch,
// order, selection change, toast or advisor event, so the battlefield owns
// the screen like the footage. The first tap while faded only wakes the HUD
// (swallowed in capture phase) so it can never become an accidental order
// through a pointer-events:none zone. Desktop (fine pointer) never fades.
let lastHudActivity = performance.now();
let lastHudWakeAt = -1e9; // observer inspect must not act on the wake tap
export function pokeHud() {
  lastHudActivity = performance.now();
  document.body.classList.remove('hud-idle');
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (ev) => {
    if (document.body.classList.contains('hud-idle') && isCoarse() && G.phase === 'battle') {
      lastHudWakeAt = performance.now();
      pokeHud();
      ev.stopPropagation(); ev.preventDefault();
    } else pokeHud();
  }, true);
  window.addEventListener('keydown', pokeHud);
  window.addEventListener('wheel', pokeHud, { passive: true });
  window.setInterval(() => {
    const sheetOpen = !$('pauseSheet').classList.contains('hidden') ||
      !$('help').classList.contains('hidden');
    const idle = isCoarse() && G.phase === 'battle' && !G.paused && !sheetOpen &&
      performance.now() - lastHudActivity > 4000;
    document.body.classList.toggle('hud-idle', idle);
  }, 400);
}

// ---- modal stability (Ian: modals slip like the flip/rotate popup)
// position:fixed anchors to the layout viewport; on mobile Safari the
// visual viewport is offset from it by the URL bar / pinch zoom, and
// orientationchange fires before the new dimensions settle, so fixed
// modals visibly slip on rotate and as chrome shows/hides. Publish the
// visual viewport as CSS vars (index.html modal block pins overlays to
// --vv-top/left/width/height and lifts bottom popups by --vv-bottom),
// re-syncing on every signal that can move it, including delayed
// post-rotate settles. Vars only write when they actually change, so
// steady state never churns layout.
const MODAL_IDS = ['pauseSheet', 'help', 'results', 'setup', 'briefing', 'menu'];

// QA-B defect 1: portrait left stack (advisor/infoBar/toasts/hint) sat at
// a fixed top:104px+safe-area, but the top cluster grows with the
// objective row (2-4 wrapped lines at battle start), so infoBar/hint
// overlapped the topbar by 262x20-31px. Publish the measured topbar
// bottom as --stack-top; index.html portrait rules stack below it
// (safe-area included, since the rect already sits below the notch).
// Re-measured on every modal/viewport sync and every HUD tick (the
// objective row hides at 25s, shrinking the cluster); writes only on
// change so steady state never churns layout.
export function syncLeftStackTop() {
  if (typeof window === 'undefined') return;
  const topbar = document.getElementById('topbar');
  if (!topbar || topbar.classList.contains('hidden')) return;
  const bottom = topbar.getBoundingClientRect().bottom;
  if (!(bottom > 0)) return;
  const root = document.documentElement.style;
  const v = `${Math.round(bottom + 6)}px`;
  if (root.getPropertyValue('--stack-top') !== v) root.setProperty('--stack-top', v);
}
export function syncModalStability() {
  if (typeof window === 'undefined') return;
  const vv = window.visualViewport;
  const top = vv ? vv.offsetTop : 0, left = vv ? vv.offsetLeft : 0;
  const width = vv ? vv.width : window.innerWidth;
  const height = vv ? vv.height : window.innerHeight;
  const bottom = Math.max(0, window.innerHeight - top - height);
  const root = document.documentElement.style;
  const set = (name: string, px: number) => {
    const v = `${Math.round(px * 100) / 100}px`;
    if (root.getPropertyValue(name) !== v) root.setProperty(name, v);
  };
  set('--vv-top', top); set('--vv-left', left);
  set('--vv-width', width); set('--vv-height', height);
  set('--vv-bottom', bottom);
  // Body scroll lock while any modal/screen is up (CSS: body.modal-open).
  const open = MODAL_IDS.some(id => {
    const el = document.getElementById(id);
    return el && !el.classList.contains('hidden');
  });
  document.body.classList.toggle('modal-open', open);
  syncLeftStackTop();
}
if (typeof window !== 'undefined') {
  const syncSoon = () => {
    syncModalStability();
    requestAnimationFrame(syncModalStability);
  };
  window.addEventListener('resize', syncSoon);
  window.addEventListener('pageshow', syncSoon);
  window.visualViewport?.addEventListener('resize', syncSoon);
  window.visualViewport?.addEventListener('scroll', syncSoon);
  window.addEventListener('orientationchange', () => {
    // A native formation-dropdown picker left open across a rotate can
    // stick offset from its select on iOS: close it before geometry moves.
    const ae = document.activeElement;
    if (ae instanceof HTMLSelectElement) ae.blur();
    syncSoon();
    // iOS reports stale dimensions at orientationchange; re-pin as the
    // new viewport settles so the modal lands once, in place.
    window.setTimeout(syncModalStability, 60);
    window.setTimeout(syncModalStability, 350);
    window.setTimeout(() => { syncModalStability(); updateRotateHint(); }, 60);
  });
  // Any modal opening/closing (pause, help, results, setup, briefing,
  // menu) re-evaluates the scroll lock without callers remembering to.
  const mo = new MutationObserver(syncModalStability);
  for (const id of MODAL_IDS) {
    const el = document.getElementById(id);
    if (el) mo.observe(el, { attributes: true, attributeFilter: ['class'] });
  }
  syncModalStability();
}

let rotateHintTimer = 0;
export function updateRotateHint() {
  const el = document.getElementById('rotateHint'); if (!el) return;
  const vv = window.visualViewport;
  const w = vv ? vv.width : window.innerWidth;
  const h = vv ? vv.height : window.innerHeight;
  const show = G.phase === 'battle' && !G.rotateDismissed && isCoarse() && h > w;
  el.classList.toggle('hidden', !show);
  // One timer only, armed on the hidden->shown edge: the old code armed
  // a fresh 7s dismiss on every resize, so rotating away and back (or
  // URL-bar resizes) stacked timers that killed the hint mid-view or
  // dismissed it permanently while it was off-screen in landscape.
  if (show && !rotateHintTimer) {
    rotateHintTimer = window.setTimeout(() => {
      rotateHintTimer = 0; G.rotateDismissed = true; el.classList.add('hidden');
    }, 7000);
  } else if (!show && rotateHintTimer) {
    window.clearTimeout(rotateHintTimer); rotateHintTimer = 0;
  }
}

export async function tryLandscapeLock() {
  // Android Chrome: fullscreen + orientation lock after a user tap.
  // iOS Safari does not allow web pages to lock orientation: graceful no-op.
  try {
    if (!isCoarse()) return;
    const el = document.documentElement as any;
    if (el.requestFullscreen && !document.fullscreenElement) await el.requestFullscreen();
    const so: any = (screen as any).orientation;
    if (so?.lock) await so.lock('landscape');
  } catch { /* unsupported: portrait layout still works */ }
}

export function advise(text: string, action: () => void) {
  if (G.battleTime < G.advisorCooldownUntil || G.battleTime < G.advisorDismissedUntil) return;
  if (G.phase !== 'battle' || G.aiVsAi || !G.advisorOn) return;
  pokeHud();
  G.advisorCooldownUntil = G.battleTime + 45;
  G.advisorAction = action;
  $('advisorText').textContent = text;
  $('advisor').classList.remove('hidden');
}

export function toast(msg: string, kind: ''|'bad'|'good' = '') {
  pokeHud();
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' '+kind : '');
  el.textContent = msg;
  $('toasts').appendChild(el);
  while ($('toasts').children.length > 3) $('toasts').firstChild?.remove();
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .6s'; setTimeout(() => el.remove(), 650); }, 5200);
}

export function addMarker(x: number, z: number, color = 0xffd98a) {
  if (!G.worldGroup) return;
  const m = new THREE.Mesh(new THREE.RingGeometry(2.2, 3.1, 28),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .95, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI/2; m.position.set(x, groundH(x,z)+.35, z);
  G.worldGroup.add(m); G.markers.push({ mesh: m, life: 1.6 });
}

// Sim -> ui notifications arrive on the contracts event bus (code-split
// phase 1): sim modules emit, hud renders/plays. Sound cues dispatch to
// G.audio here so sim never touches audio either.
function playSoundCue(cue: SoundCue) {
  switch (cue.kind) {
    case 'bugle': G.audio.bugle(cue.good); break;
    case 'volley': G.audio.volley(cue.volume, cue.muskets); break;
    case 'cannon': G.audio.cannon(cue.volume); break;
    case 'clash': G.audio.clash(cue.volume, cue.fighters); break;
    case 'thud': G.audio.thud(cue.volume); break;
    case 'drum': G.audio.drum(); break;
  }
}
onGameEvent(event => {
  switch (event.type) {
    case 'toast': toast(event.msg, event.kind); break;
    case 'advisor': advise(event.text, event.action); break;
    case 'sound': playSoundCue(event.cue); break;
    case 'marker': addMarker(event.x, event.z, event.color); break;
    case 'results': showResults(event.playerWon, event.stars, event.menFrac, event.foe); break;
  }
});

// ============================================================ observer (AI vs AI)
// Ian: watch any battle AI vs AI - free camera, inspect any unit with
// no orders issued, strength+morale graphs, event journal, take
// control of either side mid-battle, rematch same/new seed. The sim
// side already existed (G.aiVsAi: ai.ts drives both armies, even
// difficulty scaling in units.ts/combat.ts); this is the watching
// layer. Session state lives here (hud-owned); battle.ts owns the
// seed + take-control flag flip, menu.ts owns entry/pause buttons.
// Sampling rides updateHUD's 0.3s tick in real time and debug.ts
// simulate() per step, so fast-forwarded battles journal/graph with
// true sim timestamps instead of one lump at the end.

// === PURE OBSERVER CORE BEGIN ===
// Pure so tests/observer.test.mjs can extract and exercise it exactly
// as the game runs it (hud.ts itself cannot be imported by node).
export interface ObserverSample { t: number; aFight: number; bFight: number;
  aMorale: number; bMorale: number }
export interface ObserverEvent { t: number; kind: string; side: string; text: string }
export interface ObserverUnitSnap { id: number; name: string; side: string;
  state: string; shattered: boolean; generalDead: boolean; general: boolean }
export interface ObserverWorldSnap { engagedAny: boolean; ambush: boolean;
  gatehouse: boolean; gateDestroyed: boolean; objectivePhase: number;
  supplies: number; sultan: boolean; winner: string; alarmBand: number }

export function weightedMorale(pairs: { men: number; morale: number }[]): number {
  let men = 0, sum = 0;
  for (const p of pairs) if (p.men > 0) { men += p.men; sum += p.men * p.morale; }
  return men ? Math.round(sum / men) : 0;
}

/** Event journal diff: rout/rally/shatter, banner falls (destroyed),
 *  escaped, general down, first contact, ambush, gate/gatehouse,
 *  objective phase, supplies/sultan tent, alarm bands, winner. */
export function diffObserverEvents(
  prevUnits: ObserverUnitSnap[], currUnits: ObserverUnitSnap[],
  prevWorld: ObserverWorldSnap | null, currWorld: ObserverWorldSnap,
  t: number, factionA: string, factionB: string): ObserverEvent[] {
  const out: ObserverEvent[] = [];
  const prev = new Map(prevUnits.map(u => [u.id, u]));
  for (const u of currUnits) {
    const p = prev.get(u.id);
    if (!p) continue;
    if (u.generalDead && !p.generalDead)
      out.push({ t, kind: 'general', side: u.side,
        text: `${u.name} is down - the ${u.side === 'a' ? factionA : factionB} general has fallen.` });
    else if (u.state === 'destroyed' && p.state !== 'destroyed')
      out.push({ t, kind: 'banner', side: u.side,
        text: `${u.name} is destroyed - its banner falls.` });
    else if (u.state === 'escaped' && p.state !== 'escaped')
      out.push({ t, kind: 'escaped', side: u.side, text: `${u.name} escapes the field.` });
    else if (u.state === 'routing' && p.state !== 'routing')
      out.push({ t, kind: 'rout', side: u.side,
        text: `${u.name} breaks and routs${u.general ? ' - the general flees!' : ''}.` });
    else if (p.state === 'routing' && (u.state === 'wavering' || u.state === 'steady'))
      out.push({ t, kind: 'rally', side: u.side, text: `${u.name} rallies.` });
    if (u.shattered && !p.shattered && u.state === 'routing')
      out.push({ t, kind: 'shattered', side: u.side,
        text: `${u.name} is shattered and will not rally.` });
  }
  if (prevWorld) {
    if (currWorld.engagedAny && !prevWorld.engagedAny)
      out.push({ t, kind: 'contact', side: '', text: 'First contact - the lines meet.' });
    if (currWorld.ambush && !prevWorld.ambush)
      out.push({ t, kind: 'ambush', side: '', text: 'The ambush is sprung.' });
    if (currWorld.gateDestroyed && !prevWorld.gateDestroyed)
      out.push({ t, kind: 'objective', side: 'a', text: 'The gate is forced.' });
    if (currWorld.gatehouse && !prevWorld.gatehouse)
      out.push({ t, kind: 'objective', side: 'a', text: 'The gatehouse is taken.' });
    if (currWorld.objectivePhase !== prevWorld.objectivePhase)
      out.push({ t, kind: 'objective', side: '',
        text: `Objective phase ${currWorld.objectivePhase + 1} begins.` });
    if (currWorld.supplies > prevWorld.supplies)
      out.push({ t, kind: 'objective', side: 'a',
        text: `Supply park burned (${currWorld.supplies}).` });
    if (currWorld.sultan && !prevWorld.sultan)
      out.push({ t, kind: 'objective', side: 'a', text: "The sultan's tent is struck." });
    if (currWorld.alarmBand > prevWorld.alarmBand && currWorld.alarmBand >= 1)
      out.push({ t, kind: 'objective', side: 'b',
        text: currWorld.alarmBand >= 2 ? 'The camp is fully alarmed.' : 'Alarm spreads through the camp.' });
    if (currWorld.winner && !prevWorld.winner)
      out.push({ t, kind: 'winner', side: currWorld.winner,
        text: `${currWorld.winner === 'a' ? factionA : factionB} wins the battle.` });
  }
  return out;
}

/** Sparkline points for one series, scaled into a w x h box. Time
 *  axis spans at least 60s so early samples do not hug the right edge. */
export function observerGraphPoints(samples: ObserverSample[],
  key: 'aFight' | 'bFight' | 'aMorale' | 'bMorale',
  w: number, h: number, maxV: number): { x: number; y: number }[] {
  if (!samples.length || maxV <= 0) return [];
  const maxT = Math.max(60, samples[samples.length - 1].t);
  return samples.map(s => ({
    x: Math.round(s.t / maxT * (w - 2) + 1),
    y: Math.round(h - 2 - Math.max(0, Math.min(1, s[key] / maxV)) * (h - 4)),
  }));
}
// === PURE OBSERVER CORE END ===

interface ObserverSession { active: boolean; seed: number;
  samples: ObserverSample[]; events: ObserverEvent[];
  prevUnits: ObserverUnitSnap[]; prevWorld: ObserverWorldSnap | null;
  lastSampleT: number; lastEventT: number; takenSide: Side | null }
const obs: ObserverSession = { active: false, seed: 0, samples: [], events: [],
  prevUnits: [], prevWorld: null, lastSampleT: -99, lastEventT: -99, takenSide: null };

export function resetObserver(seed: number, active: boolean) {
  obs.active = active; obs.seed = seed >>> 0; obs.samples = []; obs.events = [];
  obs.prevUnits = []; obs.prevWorld = null;
  obs.lastSampleT = -99; obs.lastEventT = -99; obs.takenSide = null;
  if (active) obs.events.push({ t: 0, kind: 'start', side: '',
    text: `Watching AI vs AI (seed ${obs.seed}).` });
}
export function observerActive(): boolean { return obs.active; }
export function observerSeed(): number { return obs.seed; }
export function observerInfo() {
  return { active: obs.active, seed: obs.seed, aiVsAi: G.aiVsAi,
    playerSide: G.playerSide, takenSide: obs.takenSide,
    samples: obs.samples.length,
    lastSample: obs.samples[obs.samples.length - 1] || null,
    events: obs.events.map(e => ({ ...e })) };
}
export function noteObserverEvent(kind: string, side: string, text: string) {
  if (!obs.active) return;
  obs.events.push({ t: Math.round(G.battleTime), kind, side, text });
  if (obs.events.length > 240) obs.events.splice(0, obs.events.length - 240);
}
export function noteTakenControl(side: Side) { obs.takenSide = side; }

function observerWorldSnap(): ObserverWorldSnap {
  const gate = G.features.find(f => f.def.kind === 'gate');
  return {
    engagedAny: G.units.some(u => u.engaged),
    ambush: G.ambushSprung, gatehouse: G.gatehouseCaptured,
    gateDestroyed: !!gate?.destroyed, objectivePhase: G.objectivePhase,
    supplies: G.suppliesBurned, sultan: G.sultanTentStruck,
    winner: G.winner || '', alarmBand: G.alarm >= 100 ? 2 : G.alarm >= 50 ? 1 : 0,
  };
}
function observerUnitSnaps(): ObserverUnitSnap[] {
  return G.units.map(u => ({ id: u.id, name: u.name, side: u.side, state: u.state,
    shattered: u.shattered, generalDead: u.generalDead, general: !!u.def.general }));
}
function sideMorale(side: Side): number {
  return weightedMorale(G.units
    .filter(u => u.side === side && u.state !== 'routing' &&
      u.state !== 'destroyed' && u.state !== 'escaped')
    .map(u => ({ men: aliveMen(u), morale: u.morale })));
}

/** Sample graphs (every 2 sim-s) + journal transitions (every 0.5
 *  sim-s). Cheap: ~30 units. No-op outside an observer session, so
 *  normal battles pay one boolean check per HUD tick. */
export function sampleObserver(force = false) {
  if (!obs.active || (G.phase !== 'battle' && G.phase !== 'results')) return;
  const t = G.battleTime;
  if (force || t - obs.lastEventT >= .5) {
    const units = observerUnitSnaps(), world = observerWorldSnap();
    if (obs.prevUnits.length) {
      const fresh = diffObserverEvents(obs.prevUnits, units, obs.prevWorld, world,
        Math.round(t), G.scenario.factionA, G.scenario.factionB);
      for (const e of fresh) noteObserverEvent(e.kind, e.side, e.text);
      // noteObserverEvent re-stamps with battleTime; keep diff time exact
      for (let i = 0; i < fresh.length; i++)
        obs.events[obs.events.length - fresh.length + i].t = fresh[i].t;
    }
    obs.prevUnits = units; obs.prevWorld = world; obs.lastEventT = t;
  }
  if (force || t - obs.lastSampleT >= 2) {
    obs.samples.push({ t: Math.round(t),
      aFight: sideStrength('a').fighting, bFight: sideStrength('b').fighting,
      aMorale: sideMorale('a'), bMorale: sideMorale('b') });
    if (obs.samples.length > 900) obs.samples.splice(0, obs.samples.length - 900);
    obs.lastSampleT = t;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;',
    '"': '&quot;', "'": '&#39;' }[c]!));
}

function drawObserverGraph(cv: HTMLCanvasElement) {
  const g = cv.getContext('2d'); if (!g) return;
  const W = cv.width, H = cv.height;
  g.fillStyle = 'rgba(16,12,7,.92)'; g.fillRect(0, 0, W, H);
  const colA = FLAG_INFO[sideFlagKey('a')].primary;
  const colB = FLAG_INFO[sideFlagKey('b')].primary;
  const last = obs.samples[obs.samples.length - 1];
  const maxFight = Math.max(50, G.initialMen.a, G.initialMen.b,
    ...obs.samples.map(s => Math.max(s.aFight, s.bFight)));
  const panel = (y0: number, ph: number, label: string,
    ka: 'aFight' | 'aMorale', kb: 'bFight' | 'bMorale', maxV: number,
    va: number, vb: number) => {
    g.strokeStyle = 'rgba(201,162,75,.35)'; g.lineWidth = 1;
    g.strokeRect(4.5, y0 + .5, W - 9, ph - 1);
    g.fillStyle = '#cbbd9c'; g.font = '12px Georgia'; g.textAlign = 'left';
    g.fillText(label, 8, y0 + 14);
    const line = (key: 'aFight'|'bFight'|'aMorale'|'bMorale', col: string) => {
      const pts = observerGraphPoints(obs.samples, key, W - 10, ph - 18, maxV);
      if (pts.length < 2) return;
      g.strokeStyle = col; g.lineWidth = 2.4; g.beginPath();
      pts.forEach((p, i) => i ? g.lineTo(p.x + 5, p.y + y0 + 16)
                              : g.moveTo(p.x + 5, p.y + y0 + 16));
      g.stroke();
    };
    line(ka, colA); line(kb, colB);
    g.textAlign = 'right'; g.font = 'bold 12px Georgia';
    g.fillStyle = colA; g.fillText(String(va), W - 44, y0 + 14);
    g.fillStyle = '#cbbd9c'; g.fillText('/', W - 36, y0 + 14);
    g.fillStyle = colB; g.fillText(String(vb), W - 8, y0 + 14);
    g.textAlign = 'left';
  };
  panel(2, H / 2 - 4, 'Men fighting', 'aFight', 'bFight', maxFight,
    last?.aFight ?? 0, last?.bFight ?? 0);
  panel(H / 2 + 2, H / 2 - 4, 'Avg morale', 'aMorale', 'bMorale', 100,
    last?.aMorale ?? 0, last?.bMorale ?? 0);
}

/** Fill pause-sheet + results observer sections (seed, graphs,
 *  journal, take-control visibility). Called when those sheets open
 *  and on take-control; never per tick, so no HUD churn by default. */
export function renderObserverPanels() {
  for (const prefix of ['obs', 'resObs']) {
    const box = document.getElementById(prefix + 'Box');
    if (!box) continue;
    const show = obs.active && (G.phase === 'battle' || G.phase === 'results');
    box.classList.toggle('hidden', !show);
    if (!show) continue;
    const seedEl = document.getElementById(prefix + 'Seed');
    if (seedEl) seedEl.textContent =
      `Seed ${obs.seed} · ${G.scenario.factionA} vs ${G.scenario.factionB}` +
      (obs.takenSide ? ` · you took control of ${obs.takenSide === 'a' ? G.scenario.factionA : G.scenario.factionB}` : '');
    const cv = document.getElementById(prefix + 'Graph') as HTMLCanvasElement | null;
    if (cv) drawObserverGraph(cv);
    for (const [suffix, side] of [['LegendA', 'a'], ['LegendB', 'b']] as const) {
      const el = document.getElementById(prefix + suffix);
      if (el) { el.textContent = side === 'a' ? G.scenario.factionA : G.scenario.factionB;
        el.style.color = FLAG_INFO[sideFlagKey(side)].primary; }
    }
    const journal = document.getElementById(prefix + 'Journal');
    if (journal) journal.innerHTML = obs.events.length
      ? [...obs.events].reverse().map(e =>
          `<div class="obs-ev"><span>${fmtTime(e.t)}</span>${escapeHtml(e.text)}</div>`).join('')
      : '<div class="obs-ev">No events yet.</div>';
  }
  // take-control only while both sides are still AI
  const takeRow = document.getElementById('obsTakeRow');
  if (takeRow) takeRow.classList.toggle('hidden', !G.aiVsAi);
  const takeA = document.getElementById('obsTakeA');
  if (takeA) takeA.textContent = `Take control: ${G.scenario.factionA}`;
  const takeB = document.getElementById('obsTakeB');
  if (takeB) takeB.textContent = `Take control: ${G.scenario.factionB}`;
  for (const id of ['resRematchSameBtn', 'resRematchNewBtn']) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !obs.active);
  }
}

// Inspect picking: input.ts owns orders and only picks the player
// side, so observer taps/clicks are intercepted here in capture phase
// (hud-owned) before input sees the release. A tap on ANY unit
// selects it for inspection; a tap on ground deselects; a right-click
// never orders. Drags (pan/tilt/pinch/box) pass through untouched,
// except the release of a long-press drag, which input would turn
// into a formation order attempt.
let obsPress: { id: number; x: number; y: number; t: number; button: number;
  type: string } | null = null;
function observerUnitAt(clientX: number, clientY: number, radiusPx: number): Unit | null {
  let best: Unit | null = null, bd = radiusPx;
  for (const u of G.units) {
    if (u.state === 'destroyed' || u.state === 'escaped' || !unitVisible(u)) continue;
    const v = new THREE.Vector3(u.x, groundH(u.x, u.z) + (u.onWall ? 5.4 : 0) + 2.2, u.z)
      .project(camera);
    if (v.z > 1) continue;
    const sx = (v.x * .5 + .5) * window.innerWidth;
    const sy = (-v.y * .5 + .5) * window.innerHeight;
    const d = Math.hypot(sx - clientX, sy - clientY) - Math.min(20, unitWidth(u) * .3);
    if (d < bd) { bd = d; best = u; }
  }
  return best;
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (ev) => {
    if (!G.aiVsAi || G.phase !== 'battle') { obsPress = null; return; }
    const target = ev.target as HTMLElement;
    if (target?.tagName !== 'CANVAS') { obsPress = null; return; }
    if (performance.now() - lastHudWakeAt < 50) { obsPress = null; return; }
    obsPress = { id: ev.pointerId, x: ev.clientX, y: ev.clientY,
      t: performance.now(), button: ev.button, type: ev.pointerType };
    // Right-drag must tilt/rotate even with a unit inspected: input
    // decides tilt-vs-formation at press from selection, so hide the
    // selection for the press and restore it on the bubble pass.
    if (ev.pointerType === 'mouse' && ev.button === 2 && G.selected.length) {
      const saved = G.selected; G.selected = [];
      window.addEventListener('pointerdown', () => { G.selected = saved; },
        { once: true });
    }
  }, true);
  window.addEventListener('pointerup', (ev) => {
    const p = obsPress; obsPress = null;
    if (!p || p.id !== ev.pointerId || !G.aiVsAi || G.phase !== 'battle') return;
    if ((ev.target as HTMLElement)?.tagName !== 'CANVAS') return;
    const moved = Math.hypot(ev.clientX - p.x, ev.clientY - p.y);
    const held = performance.now() - p.t;
    const swallow = () => {
      ev.stopPropagation(); ev.preventDefault();
      G.pointers.delete(ev.pointerId); G.dragStart = null; G.rightDragStart = null;
      document.getElementById('dragBox')?.classList.add('hidden');
    };
    if (p.button === 2 && p.type === 'mouse') {
      if (moved <= 10) { swallow();
        showInfo('Watching AI vs AI: no orders. Inspect any unit, or take control from pause.'); }
      return; // drag = camera tilt, input handles it
    }
    if (moved > 10) {
      // long-press drag release would be a formation order in input
      if (p.type === 'touch' && held > 450 && !G.boxMode) { swallow();
        showInfo('Watching AI vs AI: drag pans the camera. Tap any unit to inspect it.'); }
      return;
    }
    const u = observerUnitAt(ev.clientX, ev.clientY, p.type === 'touch' ? 70 : 54);
    if (u) {
      swallow();
      if (G.selected.length === 1 && G.selected[0] === u)
        clearSelection(`${u.name} deselected.`);
      else {
        selectUnits([u]);
        showInfo(`Inspecting ${u.name} (${u.side === 'a' ? G.scenario.factionA : G.scenario.factionB}): ${aliveMen(u)}/${u.initial} men, morale ${Math.round(u.morale)}. No orders while watching.`);
      }
    } else if (p.type === 'touch') {
      swallow();
      if (G.selected.length) clearSelection('Selection cleared. Tap any unit to inspect it.');
      else showInfo('Tap any unit or card to inspect it. Pause for graphs, journal and take control.');
    }
    // mouse ground click: input deselects, as in normal play
  }, true);
}

// ============================================================ UI
// Morale ladder (Attila A8): one vocabulary everywhere - the
// meleeMoraleRead label (Eager >=58, Steady 38-57, Wavering <38,
// Routing/Shattered). moraleWord mirrors those thresholds so the
// panel number, the read line and the cards can never disagree
// (morale 27 is Wavering, never Ready or old ladder words).
export function moraleWord(u: Unit): string {
  if (u.state==='routing') return u.shattered ? 'Shattered' : 'Routing';
  if (u.state==='destroyed') return 'Destroyed';
  if (u.state==='escaped') return 'Escaped';
  if (!u.awake) return 'Asleep';
  if (u.morale < 38) return 'Wavering';
  if (u.morale < 58) return 'Steady';
  return 'Eager';
}

export function isCharging(u: Unit): boolean {
  return u.state !== 'routing' &&
    (u.order==='attack'||u.order==='melee') && !!u.target && !u.engaged &&
    Math.hypot(u.target.x-u.x,u.target.z-u.z) < (u.def.mounted?58:30) &&
    (u.run || u.order==='melee');
}

export function unitStateWord(u: Unit): string {
  if (isCharging(u)) return 'Charging';
  if (u.state==='routing') return u.shattered ? 'Shattered' :
    `Broken - rally in ${Math.max(0, Math.ceil(42-(G.battleTime-u.routSince)))}s`;
  if (u.engaged) return 'In melee';
  if (u.hidden && !u.revealed) return 'Hidden';
  if (!u.awake) return 'Asleep';
  // Wavering outranks activity words: a morale-27 unit is Wavering,
  // not Ready/Reloading/Marching (the read line names the factor).
  if (u.state==='wavering' || u.morale < 38) return 'Wavering';
  if (u.speedNow > .4) return u.run ? 'Running' : 'Marching';
  if (u.def.artillery) return u.artilleryMode==='canister' ? 'Canister loaded' : 'Round shot loaded';
  if (u.def.missile && u.ammo<=0) return 'Out of ammo';
  if (u.def.missile && G.battleTime-u.volleyAt < 3) return 'Firing!';
  if (u.def.missile && u.reload > 1 && u.ammo < WEAPONS[u.def.missile].ammo) return `Reloading ${Math.ceil(u.reload)}s`;
  if (u.def.missile && WEAPONS[u.def.missile].smoke > 0) {
    const foe = nearestEnemy(u, WEAPONS[u.def.missile].range * 1.2, true);
    if (foe && Math.hypot(foe.x-u.x, foe.z-u.z) > WEAPONS[u.def.missile].range * .82)
      return 'Holding volley';
  }
  if (!u.fireAtWill && (u.def.missile || u.def.artillery)) return 'Holding fire';
  if (u.meleeMode && u.def.missile) return 'Melee mode';
  return 'Ready';
}

// ---- morale read (A8): named dominant factor + combat read ----
// Unit has cumulative kills/casualties but no recent-kills field, so
// the HUD samples both counters on its 0.3s tick and diffs them over
// a rolling window for the winning/even/losing exchange. HUD-local
// state only; combat/morale own the numbers behind the helper.
const EXCHANGE_WINDOW = 12; // sim-seconds of casualty exchange
interface ExchangeSample { t: number; kills: number; cas: number }
const exchangeHist = new WeakMap<Unit, ExchangeSample[]>();
export function recentExchange(u: Unit): { kills: number; cas: number } {
  const now = G.battleTime;
  let h = exchangeHist.get(u);
  if (!h) { h = []; exchangeHist.set(u, h); }
  const last = h[h.length-1];
  if (last && (u.kills < last.kills || u.casualties < last.cas)) h.length = 0;
  if (!h.length || now - h[h.length-1].t >= 0.25)
    h.push({ t: now, kills: u.kills, cas: u.casualties });
  // keep the newest sample at/before the window edge as the baseline
  while (h.length > 2 && h[1].t <= now - EXCHANGE_WINDOW) h.shift();
  const base = h[0];
  return { kills: Math.max(0, u.kills - base.kills),
           cas: Math.max(0, u.casualties - base.cas) };
}

export interface MoraleRead {
  label: string; factor: string; combat: 'winning'|'even'|'losing';
  inCombat: boolean; exchange: { kills: number; cas: number };
}

// Flank/rear threat mirrors morale.ts (enemy within 62m off the front
// face); a ring formation has no flank. Display only calls it
// "Flanked" when engaged or the threat is close, so a distant unit
// off the flank never masks a Charging read.
function flankedNow(u: Unit): boolean {
  if (u.formation === 'square' || u.formation === 'schiltron') return false;
  let nearest = Infinity;
  for (const e of G.units) {
    if (e.side === u.side || e.state === 'destroyed' || e.state === 'escaped' ||
        (e.hidden && !e.revealed)) continue;
    const d = Math.hypot(e.x-u.x, e.z-u.z);
    if (d >= 62) continue;
    const ang = Math.abs(angDiff(Math.atan2(e.x-u.x, -(e.z-u.z)), u.facing));
    if (ang > 1.25) nearest = Math.min(nearest, d);
  }
  return u.engaged ? nearest < 62 : nearest < 34;
}

export function moraleRead(u: Unit): MoraleRead | null {
  if (u.state === 'destroyed' || u.state === 'escaped' || !u.awake) return null;
  const alive = aliveMen(u);
  if (!alive) return null;
  const gen = generalOf(u.side);
  const charging = isCharging(u);
  const exchange = recentExchange(u);
  const read = meleeMoraleRead({
    state: u.state, morale: u.morale,
    lossFraction: 1 - alive / Math.max(1, u.initial),
    fatigue: u.fatigue, charging,
    // same aura radius as morale.ts; the general is not "nearby" himself
    generalNear: !!gen && gen !== u && !gen.generalDead &&
      Math.hypot(gen.x-u.x, gen.z-u.z) < 78 * (traitMods(u.side).auraRadius || 1),
    flanked: flankedNow(u),
    recentCasualties: exchange.cas, recentKills: exchange.kills,
  });
  // sim shattered flag is authority: helper guesses from morale<6,
  // but a routing unit at morale 5 with shattered=false can still
  // rally, and one shattered at <32% strength may sit above 6
  const label = u.state === 'routing'
    ? (u.shattered ? 'Shattered' : 'Routing') : read.label;
  // combat word only once blows are actually exchanged: a charge
  // not yet landed and a rout not being pursued have no exchange
  const inCombat = u.engaged || exchange.kills + exchange.cas > 0;
  return { label, factor: read.factor, combat: read.combat, inCombat, exchange };
}

// The helper's fallback factor assumes melee; out of melee there is
// no dominant factor to name, so the label stands alone. A positive
// factor on a routing unit ("Routing: General nearby") contradicts
// the state, so routing only names adverse factors.
function factorShown(u: Unit, r: MoraleRead): string | null {
  if (r.factor === 'In melee' && !u.engaged) return null;
  if (u.state === 'routing' &&
      (r.factor === 'General nearby' || r.factor === 'Charging')) return null;
  return r.factor;
}

const FACTOR_SHORT: Record<string, string> = {
  'Casualties sustained': 'Casualties',
  'General nearby': 'General near',
  'In melee': 'Melee',
};

// Full read for the selected panel: "Wavering: Casualties sustained
// · combat losing" (combat word only when actually in a fight).
export function panelReadText(u: Unit, r: MoraleRead): { main: string; combat: string } {
  const f = factorShown(u, r);
  return { main: f ? `${r.label}: ${f}` : r.label,
           combat: r.inCombat ? ` · combat ${r.combat}` : '' };
}

// Compact read for unit cards (reserved 2-line wrap, no truncation).
// In a fight or wavering/routing the read owns the line; otherwise
// the activity word shares it, with a real factor named when idle.
export function cardReadText(u: Unit, r: MoraleRead | null): string {
  if (!r) return moraleWord(u);
  const f = factorShown(u, r);
  const short = f ? (FACTOR_SHORT[f] || f) : null;
  if (r.inCombat)
    return short ? `${r.label}: ${short} · ${r.combat}` : `${r.label} · ${r.combat}`;
  if (r.label === 'Routing' || r.label === 'Shattered' || r.factor === 'Charging')
    return short ? `${r.label}: ${short}` : r.label;
  if (r.label === 'Wavering')
    return short ? `${r.label}: ${short}` : r.label;
  const act = unitStateWord(u);
  if (short && (act === 'Ready' || act === 'Holding fire' || act === 'Melee mode'))
    return `${r.label}: ${short}`;
  return `${r.label} · ${act}`;
}

// Colour class: severity (routing/wavering) outranks the combat word
// on cards; the panel colours its combat span separately.
export function readClass(r: MoraleRead | null): string {
  if (!r) return '';
  if (r.label === 'Routing' || r.label === 'Shattered') return 'read-routing';
  if (r.label === 'Wavering') return 'read-wavering';
  return r.inCombat ? `read-${r.combat}` : '';
}

export function cardUnits(): Unit[] {
  // Watching AI vs AI: cards for BOTH armies (inspect any unit);
  // normal play: player side only, as before.
  return G.aiVsAi ? [...G.units] : G.units.filter(x => x.side === G.playerSide);
}

export function buildUnitCards() {
  const wrap = $('unitCards'); wrap.innerHTML = '';
  let downX = 0, downY = 0, suppressClick = false;
  wrap.onpointerdown = (ev) => { downX = ev.clientX; downY = ev.clientY; suppressClick = false; };
  wrap.onpointermove = (ev) => {
    if (Math.hypot(ev.clientX-downX, ev.clientY-downY) > 10) suppressClick = true;
  };
  wrap.onclick = (ev) => { if (suppressClick) { ev.stopPropagation(); ev.preventDefault(); suppressClick = false; } };
  for (const u of cardUnits()) {
    const b = document.createElement('button');
    b.className = 'unit-card'; b.dataset.unitId = String(u.id);
    b.style.borderTop = `3px solid ${FLAG_INFO[sideFlagKey(u.side)].primary}`;
    b.setAttribute('data-tip', `${u.name} (${u.side==='a'?G.scenario.factionA:G.scenario.factionB}): ${u.def.note}`);
    b.innerHTML = `<div class="uc-name">${u.name}</div><div class="uc-men"></div>
      <div class="bar hp"><i></i></div><div class="bar mo"><i></i></div><div class="uc-state"></div>`;
    // cache child refs once; the 0.3s tick diffs text/width/class only
    (b as any)._men = b.querySelector('.uc-men');
    (b as any)._hp = b.querySelector('.bar.hp>i');
    (b as any)._mo = b.querySelector('.bar.mo>i');
    (b as any)._state = b.querySelector('.uc-state');
    b.addEventListener('click', () => {
      if (G.selected.length === 1 && G.selected[0] === u) clearSelection(`${u.name} deselected.`);
      else { selectUnits([u]); centerOnUnit(u); }
    });
    wrap.appendChild(b);
  }
}

export function clearSelection(msg = 'Selection cleared. Tap a unit or card to select.') {
  G.selected = []; G.selSig = '';
  updateSelPanel(); updateHUD(true);
  const cb = document.getElementById('clearSelBtn'); if (cb) cb.classList.add('hidden');
  showInfo(msg);
}

export function selectUnits(list: Unit[]) {
  pokeHud();
  G.selected = list.filter(u => u.state!=='destroyed' && u.state!=='escaped');
  const cb = document.getElementById('clearSelBtn');
  if (cb) cb.classList.toggle('hidden', G.selected.length === 0);
  updateSelPanel(); updateHUD(true);
  const u = G.selected[0];
  if (u) {
    // only scroll the strip if the card is actually off-screen, and never
    // smooth-scroll under the player's finger
    const card = document.querySelector(`.unit-card[data-unit-id="${u.id}"]`) as HTMLElement | null;
    const wrap = $('unitCards');
    if (card) {
      const cr = card.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      if (cr.left < wr.left || cr.right > wr.right)
        wrap.scrollLeft += (cr.left + cr.width/2) - (wr.left + wr.width/2);
    }
  }
}

export function centerOnUnit(u: Unit) { G.cam.x = u.x; G.cam.z = u.z; }

export function setText(id: string, v: string) {
  if (G.hudCache[id] === v) return; G.hudCache[id] = v; $(id).textContent = v;
}

export function setWidth(id: string, pct: number) {
  const v = pct.toFixed(1);
  if (G.hudCache[id] === v) return; G.hudCache[id] = v; $(id).style.width = v + '%';
}

export function updateHUD(force = false) {
  // advisor: at most one suggestion per 45s, dismissible for 3 min
  if (G.phase === 'battle' && !G.aiVsAi && G.battleTime > 12) {
    const threatened = G.units.find(u => isPlayer(u) && !u.def.mounted && !u.def.artillery &&
      u.def.formations.includes('square') && u.formation !== 'square' && u.state !== 'routing' &&
      G.units.some(e => e.side !== u.side && e.def.mounted && e.state !== 'routing' &&
        Math.hypot(e.x-u.x, e.z-u.z) < 80));
    if (threatened) advise(`Advisor: cavalry near ${threatened.name}. Form square?`,
      () => { setFormation(threatened, 'square'); selectUnits([threatened]); });
    else {
      const gun = G.units.find(u => isPlayer(u) && u.def.artillery && u.artilleryMode === 'round' &&
        !!u.def.artillery && ARTILLERY[u.def.artillery].canisterRange &&
        G.units.some(e => e.side !== u.side && e.state !== 'routing' &&
          Math.hypot(e.x-u.x,e.z-u.z) < (ARTILLERY[u.def.artillery!].canisterRange || 0)));
      if (gun) advise(`Advisor: enemy inside canister range of ${gun.name}. Switch to canister?`,
        () => { gun.artilleryMode = 'canister'; selectUnits([gun]); G.selSig=''; updateSelPanel(); });
      const dry = G.units.find(u => isPlayer(u) && u.def.missile && u.ammo <= 0 && u.state !== 'routing');
      if (dry) advise(`Advisor: ${dry.name} is out of ammo. Pull back to the wagons or charge?`,
        () => selectUnits([dry]));
    }
  }
  if (G.phase !== 'battle' && G.phase !== 'results') return;
  sampleObserver();
  const mine = sideStrength(G.playerSide), foe = sideStrength(G.playerSide==='a'?'b':'a');
  const tot = Math.max(1, mine.fighting + foe.fighting);
  setWidth('balPlayer', (G.aiVsAi ? sideStrength('a').fighting : mine.fighting)/tot*100);
  if (G.aiVsAi) {
    const fa = G.scenario.factionA, fb = G.scenario.factionB;
    const A = sideStrength('a'), B = sideStrength('b');
    setText('balPlayerText', `${fa}: ${A.fighting} fighting${A.routing?` (${A.routing} routing)`:''}`);
    setText('balEnemyText', `${fb}: ${B.fighting} fighting${B.routing?` (${B.routing} routing)`:''}`);
    setText('balMid', A.fighting > B.fighting*1.15 ? `${fa} ahead` :
      B.fighting > A.fighting*1.15 ? `${fb} ahead` : 'Evenly matched');
  } else {
    setText('balPlayerText', `You: ${mine.fighting} fighting${mine.routing?` (${mine.routing} routing)`:''}`);
    setText('balEnemyText', `Enemy: ${foe.fighting} fighting${foe.routing?` (${foe.routing} routing)`:''}`);
    setText('balMid', mine.fighting > foe.fighting*1.15 ? 'You are winning' :
      foe.fighting > mine.fighting*1.15 ? 'Enemy ahead' : 'Evenly matched');
  }
  setText('clock', fmtTime(Math.max(0, G.battleTime)));
  setText('objectiveText', G.aiVsAi
    ? `${G.scenario.factionA}: ${G.scenario.objective.textA} | ${G.scenario.factionB}: ${G.scenario.objective.textB}`
    : objectiveText());
  // Mobile diet: the objective row is contextual - shown at battle start
  // (first 25 sim-seconds) and whenever the alarm mechanic is live
  // (Targoviste); otherwise the top cluster collapses to balance+clock.
  if (isCoarse())
    $('objectiveBar').classList.toggle('hidden',
      G.battleTime > 25 && G.scenario.id !== 'targoviste');
  const alarmWrap = $('alarmWrap');
  if (G.scenario.id === 'targoviste') {
    alarmWrap.classList.remove('hidden');
    setWidth('alarmFill', G.alarm);
  } else alarmWrap.classList.add('hidden');
  // Objective row shown/hidden above changes topbar height: keep the
  // portrait left stack below it (QA-B defect 1).
  syncLeftStackTop();
  // warm the exchange history for every unit, so selecting any unit
  // (enemy included) mid-fight shows a real combat read immediately
  for (const u of G.units) recentExchange(u);
  // cards
  const cards = $('unitCards').children;
  const mineUnits = cardUnits();
  for (let i = 0; i < cards.length && i < mineUnits.length; i++) {
    const u = mineUnits[i], card = cards[i] as HTMLElement;
    const alive = aliveMen(u);
    const read = moraleRead(u);
    const readText = cardReadText(u, read), rClass = readClass(read);
    const sig = `${alive}|${Math.round(u.morale)}|${G.selected.includes(u)?1:0}|${readText}|${rClass}`;
    if ((card as any)._sig === sig) continue;
    (card as any)._sig = sig;
    card.classList.toggle('sel', G.selected.includes(u));
    card.classList.toggle('routing', u.state==='routing');
    card.classList.toggle('dead', alive===0);
    (card as any)._men.textContent = `${alive}/${u.initial} men`;
    (card as any)._hp.style.width = `${alive/u.initial*100}%`;
    (card as any)._mo.style.width = `${clamp(u.morale,0,100)}%`;
    const stateEl = (card as any)._state as HTMLElement;
    if (stateEl.textContent !== readText) stateEl.textContent = readText;
    const cls = 'uc-state' + (rClass ? ' ' + rClass : '');
    if (stateEl.className !== cls) stateEl.className = cls;
  }
  if (force) updateSelPanel();
  if (force || (++G.minimapTick % 3 === 0)) drawMinimap();
}

export function formationLabel(f: string): string {
  return { line:'Line', column:'Column', loose:'Loose', square:'Square', schiltron:'Schiltron', shieldwall:'Shieldwall',
           testudo:'Testudo', wedge:'Wedge' }[f] || f;
}

export function formationTip(u: Unit, f: string): string {
  const tips: Record<string,string> = {
    line: 'Line: 68% of men fire each volley, full frontage. Flank melee against you x1.35, rear x1.7',
    column: 'Column: +12% march speed, only 40% fire. Good for roads, passes, redeploying',
    loose: 'Loose order: 95% fire, 22% of incoming missiles absorbed, melee power x0.75',
    square: 'Square: cavalry charge impact ~x0.15 once formed (7s), only 34% fire, speed x0.52, dense artillery target',
    shieldwall: 'Shieldwall: frontal missile cover + charge blunted once formed (5s), speed x0.52. Braced spears: frontal charge x0.2, melee vs cavalry x1.6',
    testudo: 'Testudo: heavy missile cover once formed (5s), speed x0.52, weak if caught in melee from flank/rear (x1.35/x1.7)',
    wedge: 'Wedge: charge impact x1.3, punches into a line at one point',
    schiltron: 'Schiltron: dense pike ring, frontal charge x0.2 and melee vs cavalry x1.6 even advancing, speed x0.45, helpless under archery if static',
  };
  return tips[f] || f;
}


// Diff-only panel refresh: every dynamic value lives in a data-ss
// span created by the structure build; ticks set textContent/class
// only where changed. No innerHTML rebuild per tick, so buttons and
// the formation dropdown are never orphaned mid-press.
function setNodeText(el: Element | null, v: string) {
  if (el && el.textContent !== v) el.textContent = v;
}

function diffSelPanel(panel: HTMLElement, u: Unit, extra: string) {
  const alive = aliveMen(u);
  const w = u.def.missile ? WEAPONS[u.def.missile] : null;
  const art = u.def.artillery ? ARTILLERY[u.def.artillery] : null;
  const read = moraleRead(u);
  const q = (k: string) => panel.querySelector(`[data-ss="${k}"]`);
  setNodeText(panel.querySelector('#selName'), u.name + extra);
  setNodeText(q('men'), `${alive}/${u.initial}`);
  setNodeText(q('morale'), String(Math.round(u.morale)));
  setNodeText(q('moraleWord'), moraleWord(u));
  setNodeText(q('state'), unitStateWord(u));
  const pr = read ? panelReadText(u, read) : { main: '', combat: '' };
  const main = q('readMain'), comb = q('readCombat');
  setNodeText(main, pr.main);
  setNodeText(comb, pr.combat);
  const sev = read && (read.label === 'Routing' || read.label === 'Shattered')
    ? ' read-routing' : read && read.label === 'Wavering' ? ' read-wavering' : '';
  if (main && main.className !== 'morale-read' + sev) main.className = 'morale-read' + sev;
  const combCls = read && read.inCombat ? `morale-read read-${read.combat}` : 'morale-read';
  if (comb && comb.className !== combCls) comb.className = combCls;
  setNodeText(q('aiPlan'),
    `${u.side==='a'?G.scenario.factionA:G.scenario.factionB} \u00b7 AI plan: ${u.plan}` +
    ` \u00b7 order: ${u.order}${u.target ? ' \u2192 ' + u.target.name : ''}` +
    ` \u00b7 kills ${u.kills} / lost ${u.casualties}`);
  setNodeText(q('fatigue'), String(Math.round(u.fatigue)));
  setNodeText(q('formation'), formationLabel(u.formation));
  if (w) setNodeText(q('weapon'),
    `${w.name}: range ${w.range}m \u00b7 ammo ${Math.ceil(u.ammo)} volleys \u00b7 ${u.fireDrill} fire`);
  if (art) setNodeText(q('artillery'), `${art.name}: range ${art.range}m \u00b7 ammo ${u.ammo}`);
  // Named cover readout (spec s3.5): ground the unit stands on plus
  // exposure-model cover vs the nearest enemy, source named. Same
  // coverDetailFor the volley math consumes - no display-only number.
  {
    const field = terrainField();
    const ground = sampleAt(field, u.x, u.z);
    const label = groundLabel(ground, slopeAlong(u.x, u.z, u.facing),
      field.concealAt(u.x, u.z));
    const foe = nearestEnemy(u, 240);
    const tm = terrainMoraleFor(u);
    setNodeText(q('ground'),
      `Ground: ${label}` +
      (foe ? ` \u00b7 ${coverDetailFor(u, foe.x, foe.z).coverLabel}` : '') +
      (tm.label ? ` \u00b7 ${tm.label} (${tm.delta > 0 ? '+' : ''}${tm.delta})` : ''));
  }
  setNodeText(q('factors'),
    `Morale factors: losses ${Math.round((1-alive/Math.max(1,u.initial))*100)}% \u00b7 fatigue ${Math.round(u.fatigue)}` +
    (u.engaged ? ' \u00b7 in melee' : '') +
    (read && read.inCombat
      ? ` \u00b7 exchange +${read.exchange.kills}/-${read.exchange.cas} (${EXCHANGE_WINDOW}s)` : '') +
    (u.state === 'routing'
      ? (u.shattered ? ' \u00b7 shattered, will not rally'
                     : ' \u00b7 broken, may rally if left alone ~45s') : ''));
  const setBtn = (act: string, label: string, on: boolean) => {
    const b = panel.querySelector(`button[data-act="${act}"]`) as HTMLElement | null;
    if (b) { if (b.textContent !== label) b.textContent = label; b.classList.toggle('on', on); }
  };
  setBtn('run', u.run ? 'Run: ON (default)' : 'Run: OFF (walk)', u.run);
  if (w) setBtn('meleemode', u.meleeMode ? '\u2694 Melee' : '\u2694 Fire', u.meleeMode);
  setBtn('fire', u.fireAtWill ? 'Fire at will: ON' : 'Hold fire', u.fireAtWill);
  if (w) setBtn('skirmish', u.autoRetreat ? 'Auto-retreat: ON' : 'Auto-retreat: OFF', u.autoRetreat);
  if (w) setBtn('drill', u.fireDrill==='platoon' ? 'Platoon fire' : 'Volley fire', u.fireDrill==='platoon');
  if (art) setBtn('ammo', u.artilleryMode==='canister' ? 'Canister' : 'Round shot',
    u.artilleryMode==='canister');
  const formSel = panel.querySelector('#formSelect') as HTMLSelectElement | null;
  if (formSel && document.activeElement !== formSel && formSel.value !== u.formation)
    formSel.value = u.formation;
}

export function updateSelPanel() {
  const panel = $('selPanel');
  const u = G.selected[0];
  if (!u || G.phase !== 'battle') { panel.classList.add('hidden'); G.selSig = ''; G.panelStructSig = ''; return; }
  const w = u.def.missile ? WEAPONS[u.def.missile] : null;
  const art = u.def.artillery ? ARTILLERY[u.def.artillery] : null;
  const extra = G.selected.length > 1 ? ` +${G.selected.length-1} more selected` : '';
  // Inspect-only: watching AI vs AI, or a unit that is not yours.
  // Panel shows stats/plan and (while watching) take-control; it
  // never renders order controls or the formation dropdown.
  const inspectOnly = G.aiVsAi || u.side !== G.playerSide;
  const cavNear = G.units.some(e => e.side !== u.side && e.def.mounted && e.state !== 'routing' &&
    Math.hypot(e.x-u.x, e.z-u.z) < 95);
  const formHint = cavNear && u.def.formations.includes('square') && u.formation !== 'square'
    ? ' (cavalry near - square?)' : '';
  // Structure signature: only rebuild the DOM when the set of controls
  // changes. Stats/labels update in place below, so a finger resting on a
  // button or the formation dropdown is never orphaned mid-press (the old
  // code rebuilt innerHTML whenever morale/state changed).
  const structSig = [G.selected.map(x=>x.id).join(','), G.selExpanded?1:0,
    u.def.formations.join('/'), w?1:0, art?.canisterRange?1:0, G.scenario.id,
    formHint, inspectOnly?'inspect':'orders', G.aiVsAi?'ai':''].join('|');
  // Stats skeleton: fixed data-ss spans filled by diffSelPanel.
  // Rebuilt only with the panel structure (selection/expand/controls),
  // never per tick.
  const readLine = `<div><span data-ss="readMain" class="morale-read"></span><span data-ss="readCombat" class="morale-read"></span></div>`;
  const statsSkeleton = G.selExpanded ? `
      <div><b data-ss="men"></b> men \u00b7 Morale <b data-ss="morale"></b> (<span data-ss="moraleWord"></span>)</div>
      ${readLine}
      <div>Fatigue <b data-ss="fatigue"></b> \u00b7 Formation <b data-ss="formation"></b> \u00b7 <span data-ss="state"></span></div>
      ${w ? '<div data-ss="weapon"></div>' : ''}
      ${art ? '<div data-ss="artillery"></div>' : ''}
      <div data-ss="ground"></div>
      <div data-ss="factors"></div>
      ${inspectOnly ? '<div data-ss="aiPlan"></div>' : ''}
      <div style="font-style:italic">${u.def.note}</div>`
    : `<div><b data-ss="men"></b> men \u00b7 Morale <b data-ss="morale"></b> \u00b7 <span data-ss="state"></span></div>
      ${readLine}<div data-ss="ground"></div>${inspectOnly ? '<div data-ss="aiPlan"></div>' : ''}`;
  if (structSig === G.panelStructSig && !panel.classList.contains('hidden')) {
    diffSelPanel(panel, u, extra);
    return;
  }
  G.panelStructSig = structSig;
  G.panelBuilds++;
  panel.classList.remove('hidden');
  let btns = '';
  const btn = (id:string,label:string,tip:string,on=false,dis=false) =>
    `<button class="obtn ${on?'on':''}" data-act="${id}" data-tip="${tip}" ${dis?'disabled':''}>${label}</button>`;
  // Numbers verified against movement.ts: run speed x1.95 foot / x1.62
  // mounted (x1.5 on wall walks; guns capped at 1.5 m/s); fatigue per
  // second running .8 foot / 1.05 mounted vs .16 walking (terrain scales
  // it). Running has no formation-shake effect in code, so none is claimed.
  const runTip = `Run is ON by default (R toggles walk). ${u.def.artillery
    ? 'Guns are capped at 1.5 m/s, so run gains less; fatigue +0.8/s running vs +0.16/s walking'
    : u.def.mounted
    ? 'Mounted run is 62% faster than walk; fatigue +1.05/s running vs +0.16/s walking'
    : 'Foot run is 95% faster than walk (50% on wall walks); fatigue +0.8/s running vs +0.16/s walking'}. Walk is deliberate and persists per unit until toggled back`;
  let formSelect = '';
  if (inspectOnly) {
    if (G.aiVsAi) btns += btn('takecontrol',
      `Take control: ${u.side==='a'?G.scenario.factionA:G.scenario.factionB}`,
      'Stop the AI for this side and command it yourself from here. Current orders stand until you countermand them');
  } else {
  btns += btn('run', u.run?'Run: ON (default)':'Run: OFF (walk)', runTip, u.run);
  btns += btn('halt', 'Halt', 'Halt and face the nearest enemy');
  if (w && !art) btns += btn('meleemode', u.meleeMode?'\u2694 Melee':'\u2694 Fire',
    'Melee mode (M): attack order closes to melee and auto-charges instead of stopping to fire. Fire mode: attack advances into range and shoots. Dragoons default to melee', u.meleeMode);
  if (w || art) btns += btn('fire', u.fireAtWill?'Fire at will: ON':'Hold fire',
    `Fire at will is ON by default (H toggles hold fire). ${w ? `${w.name}: range ${w.range}m, reload ${w.reload}s. ` : ''}Volleys hold to effective range automatically; holding fire for point-blank can break a charge`, u.fireAtWill);
  if (G.selExpanded && w) btns += btn('skirmish', u.autoRetreat ? 'Auto-retreat: ON' : 'Auto-retreat: OFF',
    'Skirmisher auto-retreat: loose missile troops fall back from melee threat. Toggle per unit', u.autoRetreat);
  if (G.selExpanded && w && w.smoke > 0) btns += btn('drill', u.fireDrill==='platoon' ? 'Platoon fire' : 'Volley fire',
    'Fire drill: Volley = 68% of men every ~26s. Platoon = half the shooters every ~9s, steady ripple, less shock', u.fireDrill==='platoon');
  // no Charge button: attack order auto-charges at proper distance
  // formation is a manual dropdown (Ian decision), never auto-changed
  formSelect = u.def.formations.length > 1
    ? `<label class="form-dd"><span>Formation${formHint}</span><select id="formSelect" aria-label="Formation">` +
      u.def.formations.map(f => {
        const short: Record<string,string> = u.def.missile
          ? { line:'68% fire', column:'+12% march, 40% fire',
          loose:'95% fire, 22% missile cover', square:'anti-cavalry, 34% fire',
          schiltron:'anti-cavalry, slow', shieldwall:'50% missile cover, slow',
          testudo:'78% missile cover, slow', wedge:'charge x1.3' }
          : { line:'full frontage', column:'+12% march speed',
          loose:'22% missile cover, melee x0.75', square:'anti-cavalry ring',
          schiltron:'anti-cavalry, slow', shieldwall:'50% missile cover, slow',
          testudo:'78% missile cover, slow', wedge:'charge x1.3' };
        return `<option value="${f}" ${f===u.formation?'selected':''}>${formationLabel(f)} - ${short[f] || ''}</option>`;
      }).join('') +
      `</select></label>`
    : '';
  if (art && art.canisterRange)
    btns += btn('ammo', u.artilleryMode==='canister'?'Canister':'Round shot',
      `Switch ammunition (C). Round shot bounces through ranks at range; canister is a giant shotgun under ${art.canisterRange}m`, u.artilleryMode==='canister');
  if (G.scenario.id==='posada' && G.playerSide==='a' && G.features.some(f=>f.def.tag==='rocks'&&!f.destroyed))
    btns += btn('rocks', 'Release rocks!', 'Drop rockfalls and logs into the pass now, wherever the column is');
  if (G.scenario.id==='vaslui' && G.playerSide==='a')
    btns += btn('decoy', 'Sound decoy trumpets', 'Trumpets and drums in the fog draw the Ottomans toward your chosen ground');
  if ((G.scenario.id==='calugareni' || G.scenario.id==='targoviste') && G.playerSide==='a')
    btns += btn('withdraw', G.scenario.id==='calugareni' ? 'Withdraw north' : 'Withdraw south', 'Order selected units to retire in good order toward home');
  }
  panel.innerHTML = `
    <button id="selClose" data-act="deselect" aria-label="Deselect unit" data-tip="Deselect (Esc)">&#10005;</button>
    <div id="selName">${u.name}${extra}</div>
    <div id="selStats">${statsSkeleton}</div>
    <div>${formSelect}</div><div id="orderBtns">${btns}<button class="obtn" data-act="${G.selExpanded?'collapse':'expand'}" data-tip="${G.selExpanded?'Compact panel':'More orders and details'}">${G.selExpanded?'Less':'More'}</button></div>`;
  panel.querySelectorAll('button[data-act]').forEach(b => {
    b.addEventListener('click', () => handleOrderButton((b as HTMLElement).dataset.act!));
  });
  const formSel = panel.querySelector('#formSelect') as HTMLSelectElement | null;
  if (formSel) formSel.addEventListener('change', () => {
    for (const uu of G.selected) setFormation(uu, formSel.value as any);
    formSel.blur();
    updateSelPanel();
  });
  diffSelPanel(panel, u, extra);
}

export function handleOrderButton(act: string) {
  if (act === 'takecontrol') {
    const u = G.selected[0];
    if (u && G.aiVsAi) requestTakeControl(u.side);
    return;
  }
  if (G.aiVsAi && act !== 'expand' && act !== 'collapse' && act !== 'deselect') {
    toast('Watching AI vs AI: inspect only, no orders. Take control to command a side.');
    return;
  }
  if (act === 'expand') { G.selExpanded = true; G.selSig=''; updateSelPanel(); return; }
  if (act === 'collapse') { G.selExpanded = false; G.selSig=''; updateSelPanel(); return; }
  if (act === 'formcycle') {
    for (const u of G.selected) {
      const fs = u.def.formations;
      const cavNear = G.units.some(e => e.side !== u.side && e.def.mounted && e.state !== 'routing' &&
        Math.hypot(e.x-u.x, e.z-u.z) < 95);
      if (cavNear && fs.includes('square') && u.formation !== 'square') setFormation(u, 'square');
      else setFormation(u, fs[(fs.indexOf(u.formation)+1) % fs.length]);
    }
    G.selSig=''; updateSelPanel(); return;
  }
  G.audio.unlock();
  if (act === 'deselect') { clearSelection(); return; }
  const list = G.selected.filter(u => isPlayer(u));
  if (!list.length) { toast('Select one of your units first.', 'bad'); return; }
  if (act === 'run') { const v = !list[0].run; list.forEach(u => u.run = v);
    toast(v ? 'Run restored (default). Watch fatigue.'
            : 'Walking - deliberate pace. Persists per unit until you toggle run back on (R).'); }
  else if (act === 'halt') { list.forEach(haltUnit); toast('Halted.'); }
  else if (act === 'fire') {
    const v = !list[0].fireAtWill; list.forEach(u => u.fireAtWill = v);
    toast(v ? 'Fire at will ON.' : 'Hold fire. Save it for point-blank.');
  }
  else if (act === 'skirmish') {
    const v = !list[0].autoRetreat;
    list.forEach(u => u.autoRetreat = v);
    toast(v ? 'Skirmisher auto-retreat ON.' : 'Skirmisher auto-retreat OFF: they will stand.');
    G.selSig=''; updateSelPanel();
  }
  else if (act === 'drill') {
    const v = list[0].fireDrill === 'platoon' ? 'volley' : 'platoon';
    list.forEach(u => u.fireDrill = v);
    toast(v === 'platoon' ? 'Platoon fire: steady ripple, half the men every ~9s.' : 'Volley fire: full crash every ~26s.');
  }
  else if (act === 'meleemode') {
    const v = !list[0].meleeMode;
    for (const u of list) {
      u.meleeMode = v;
      // retarget current attack order immediately
      if (u.target && (u.order === 'attack' || u.order === 'melee'))
        u.order = v || !u.def.missile ? 'melee' : 'attack';
    }
    toast(v ? 'Melee mode: attack orders close and charge, no stopping to fire.'
            : 'Fire mode: attack orders advance into range and shoot.');
    updateSelPanel();
  }
  else if (act === 'melee') {
    let any = false;
    for (const u of list) { u.meleeMode = true; const e = nearestEnemy(u, 900, false); if (e && orderAttack(u, e, true)) any = true; }
    if (any) { toast('Charge!'); G.audio.drum(); }
  }
  else if (act.startsWith('form:')) {
    const f = act.slice(5);
    let any = false;
    for (const u of list) if (u.def.formations.includes(f)) { setFormation(u, f); any = true; }
    toast(any ? `Forming ${formationLabel(f).toLowerCase()}. ${formationTip(list[0],f)}` :
      `${list[0].name} cannot form ${formationLabel(f).toLowerCase()}.`, any?'':'bad');
  }
  else if (act === 'ammo') {
    for (const u of list) if (u.def.artillery) u.artilleryMode = u.artilleryMode==='canister' ? 'round' : 'canister';
    toast(list[0].artilleryMode==='canister' ? 'Canister loaded. Wait until they are close.' : 'Round shot loaded.');
  }
  else if (act === 'rocks') {
    let n = 0;
    for (const f of G.features) if (f.def.tag==='rocks' && !f.destroyed) { releaseRocks(f); n++; }
    if (!n) toast('No rockfalls remain.', 'bad');
  }
  else if (act === 'decoy') {
    G.decoyActiveUntil = G.battleTime + 95;
    G.audio.bugle(true); G.audio.drum();
    toast('Trumpets sound in the fog. The Ottoman advance bends toward the noise.', 'good');
  }
  else if (act === 'withdraw') {
    const wz = G.scenario.id==='calugareni' ? -158 : 158;
    // Deliberate walk despite run being the default: good order, not a rout.
    for (const u of list) { orderMove(u, u.x*.6, wz, wz<0?0:Math.PI, 0, true); u.run = false; }
    toast('Withdrawing in good order. Keep the enemy off your backs.');
  }
  updateSelPanel();
}

export function drawMinimap() {
  const cv = $('minimap') as HTMLCanvasElement;
  const g = cv.getContext('2d'); if (!g) return;
  const W = cv.width, H = cv.height;
  const mx = (x:number) => (x+230)/460*W, mz = (z:number) => (z+170)/340*H;
  g.fillStyle = G.scenario.weather==='night' ? '#16202e' : '#5d7040'; g.fillRect(0,0,W,H);
  for (const zn of G.scenario.zones) {
    g.fillStyle = zn.kind==='marsh' ? 'rgba(110,96,58,.85)' : zn.kind==='woods' ? 'rgba(46,74,40,.9)' : 'rgba(120,116,104,.7)';
    g.beginPath(); g.arc(mx(zn.x), mz(zn.z), zn.r/460*W, 0, 7); g.fill();
  }
  if (G.scenario.river) { g.strokeStyle = '#4a86a0'; g.lineWidth = 5; g.beginPath();
    for (const r of G.scenario.river) { g.moveTo(mx(r.x1),mz(r.z1)); g.lineTo(mx(r.x2),mz(r.z2)); } g.stroke(); }
  for (const f of G.features) {
    if (f.destroyed) continue;
    g.fillStyle = f.def.kind==='wall'||f.def.kind==='building' ? '#b8b0a0' :
      f.def.kind==='tent' ? '#d8cdb0' : f.def.kind==='trench'||f.def.kind==='redoubt' ? '#7a6242' : 'rgba(0,0,0,0)';
    if (g.fillStyle !== 'rgba(0, 0, 0, 0)') g.fillRect(mx(f.def.x-f.def.w/2), mz(f.def.z-f.def.d/2), f.def.w/460*W, Math.max(2,f.def.d/340*H));
  }
  const o = G.scenario.objective;
  if (o.x!==undefined && o.z!==undefined) {
    g.strokeStyle = '#ffd98a'; g.lineWidth = 2;
    g.beginPath(); g.arc(mx(o.x), mz(o.z), (o.r||24)/460*W, 0, 7); g.stroke();
  }
  for (const u of G.units) {
    if (u.state==='destroyed' || u.state==='escaped' || !unitVisible(u)) continue;
    g.fillStyle = FLAG_INFO[sideFlagKey(u.side)].primary;
    if (u.state==='routing') g.fillStyle = '#e8e2d2';
    const s = u.side===G.playerSide ? 7 : 5;
    g.fillRect(mx(u.x)-s/2, mz(u.z)-s/2, s, s);
    if (u.side===G.playerSide) { g.strokeStyle = '#ffffff'; g.lineWidth = 1.4;
      g.strokeRect(mx(u.x)-s/2, mz(u.z)-s/2, s, s); }
    if (G.selected.includes(u)) { g.strokeStyle = '#ffd98a'; g.lineWidth = 2; g.strokeRect(mx(u.x)-6, mz(u.z)-6, 12, 12); }
  }
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.5;
  g.strokeRect(mx(G.cam.x)-26, mz(G.cam.z)-19, 52, 38);
  g.fillStyle = '#f3e9d2'; g.font = 'bold 17px Georgia'; g.fillText('N', W-22, 22);
  g.beginPath(); g.moveTo(W-16,26); g.lineTo(W-21,38); g.lineTo(W-11,38); g.closePath(); g.fill();
}

export function showResults(playerWon: boolean, stars: number, menFrac: number, foe: {total:number}) {
  sampleObserver(true);
  const mine = sideStrength(G.playerSide);
  const hist = HISTORY[G.scenario.id];
  const protagonist: Side = G.scenario.id==='sarmizegetusa' ? 'b' : 'a';
  let aftermath = '';
  if (hist) {
    const protagonistWon = G.winner === protagonist;
    aftermath = protagonistWon ? hist.aftermathWin : hist.aftermathLose;
  }
  $('resTitle').textContent = G.aiVsAi ? `${G.winner==='a'?G.scenario.factionA:G.scenario.factionB} wins` :
    playerWon ? 'Victory' : 'Defeat';
  $('resSub').textContent = `${G.scenario.title}, ${G.scenario.year}. ${G.winReason}`;
  const resMine = obs.active ? sideStrength('a') : mine;
  const resFoe = obs.active ? sideStrength('b') : foe;
  const resMineInit = obs.active ? G.initialMen.a : G.initialMen[G.playerSide];
  const resFoeInit = obs.active ? G.initialMen.b : G.initialMen[G.playerSide==='a'?'b':'a'];
  const myCas = resMineInit - resMine.total;
  const foeCas = resFoeInit - resFoe.total;
  $('resTable').innerHTML = `
    <tr><th></th><th>${obs.active ? G.scenario.factionA : `You (${G.playerSide==='a'?G.scenario.factionA:G.scenario.factionB})`}</th><th>${obs.active ? G.scenario.factionB : 'Enemy'}</th></tr>
    <tr><td>Men remaining</td><td>${resMine.total} / ${resMineInit}</td><td>${resFoe.total} / ${resFoeInit}</td></tr>
    <tr><td>Casualties</td><td>${myCas}</td><td>${foeCas}</td></tr>
    <tr><td>Battle time</td><td colspan="2">${fmtTime(G.battleTime)}</td></tr>
    <tr><td>Volleys / cannon shots / charges</td><td colspan="2">${G.stats.shotsFired} men fired · ${G.stats.cannonFired} guns · ${G.stats.charges} charges</td></tr>
    ${!G.aiVsAi && G.scenario.id!=='custom' ? `<tr><td>Rating</td><td colspan="2"><span class="stars" style="font-size:24px">${'★'.repeat(stars)}${'☆'.repeat(3-stars)}</span></td></tr>` : ''}
    ${aftermath ? `<tr><td colspan="3" style="text-align:left;line-height:1.55"><b style="color:var(--brass)">Against history:</b> ${aftermath}</td></tr>` : ''}`;
  setTimeout(() => {
    syncModalStability();
    const card = $('results').querySelector('.card'); if (card) card.scrollTop = 0;
    $('results').classList.remove('hidden');
    renderObserverPanels();
  }, 1400);
  const banner = $('banner');
  banner.textContent = G.aiVsAi ? 'Battle decided' : playerWon ? 'Victory' : 'Defeat';
  banner.classList.remove('hidden');
  setTimeout(() => banner.classList.add('hidden'), 3200);
  void menFrac;
}
