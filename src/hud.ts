// hud.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { kitFromUnitDef } from './art/kits';
import { nativeFigureSvg } from './art/native-portrait';
import { meleeMoraleRead } from './ballistics';
import { rallyRead } from './ballistics'; // lane O rally blocker read
import { BEHAVIOR, OUT_OF_ARC_WORD, fawAimOffset, isFallingBack, stanceOf, toggleStance } from './behavior';
import { onGameEvent, requestTakeControl, type SoundCue } from './contracts/events';
import {
  ammoChoice, collapseThreshold, commandState, generalRadius,
  peekCommandState, GENERAL_DEATH_TARGET_PENALTY, GENERAL_MORALE_BONUS,
  RALLY_MORALE_NEAR_GENERAL, RALLY_SECONDS_ALONE, RALLY_SECONDS_NEAR_GENERAL,
} from './command';
import {
  coverDetailFor, maxAmmo, nearestEnemy, ownWagon, pickArtilleryTarget,
  playerFormations, releaseRocks, setFormation, wagonStandPoint,
} from './combat';
import { $, G, angDiff, clamp, fmtTime, isCoarse, traitMods, type Unit } from './core';
import { threatContactRead } from './threat-contact';
import { battleFacing } from './movement';
import { ARTILLERY, WEAPONS, bracedFormation } from './data/weapons/index';
import { sideColor } from './flags';
import { ARMY_UNITS } from './data/armies/index';
import { FACTION_IDS, HISTORY } from './data/index';
import { FACTION_TRAITS } from './data/factions';
import {
  bindStatCardTips, compactStatHTML, ensureStatCardStyles, statCardHTML,
  statCardModel, updateCompactLive, updateStatCardLive, type StatCardOpts,
} from './stat-card'; // lane E stat card + compact panel (modular hooks)
import { againstHistory, countNoun, countUnits } from './grammar';
import { showInfo } from './input';
import { generalOf, rallyReasonFor, routReasonFor, sideStrength, terrainMoraleFor } from './morale';
import { objectiveMarkerVisible, objectiveText, withdrawPlan } from './objectives';
import { haltUnit, lastPathFor, orderAttack, orderMove } from './orders';
import { type Side } from './data/types';
import { camera } from './scene';
import { groundH, slopeAlong, terrainField } from './terrain';
import { groundLabel, sampleAt } from './terrain-combat';
import { aliveMen, isLightGunFoot, isPlayer, unitGhost, unitVisible, unitWidth } from './units';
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

// === PURE ADVISOR CORE BEGIN ===
// Pure so tests/playtest-bugs.test.mjs can extract and exercise it
// exactly as run (hud.ts cannot be imported by node).
export interface SquareThreat {
  id: number; name: string;
  cavName: string; cavDist: number; cavMen: number;
  flank: number;   // 0 frontal, 1 flank, 2 rear (bearing vs facing)
  morale: number; men: number;
}

/** The unit most threatened by cavalry, for the square advice. The
 *  old advisor took the FIRST threatened unit in spawn order, so it
 *  named (and squared) a unit with cavalry 79m away in front while
 *  another was about to take a rear charge at 25m. Score: closeness
 *  dominates, then flank/rear approach, cavalry mass, and the
 *  victim's own shakiness. Only candidates inside SQUARE_ADVISE_M
 *  count; ties break to the closer cavalry, then lower id (stable). */
export const SQUARE_ADVISE_M = 80;
export function squareThreatScore(t: SquareThreat): number {
  return (SQUARE_ADVISE_M - t.cavDist) * 2
    + t.flank * 26
    + Math.min(40, t.cavMen) * .5
    + Math.max(0, 60 - t.morale) * .4;
}
export function mostThreatenedSquare(
    cands: SquareThreat[]): SquareThreat | null {
  let best: SquareThreat | null = null;
  for (const c of cands) {
    if (c.cavDist >= SQUARE_ADVISE_M) continue;
    if (!best
      || squareThreatScore(c) > squareThreatScore(best)
      || (squareThreatScore(c) === squareThreatScore(best)
        && (c.cavDist < best.cavDist
          || (c.cavDist === best.cavDist && c.id < best.id))))
      best = c;
  }
  return best;
}
// === PURE ADVISOR CORE END ===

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
  if (G.simming) return; // a fast-forwarded battle is silent
  switch (cue.kind) {
    case 'bugle': G.audio.bugle(cue.good); break;
    case 'volley': G.audio.volley(cue.x ?? G.cam.x, cue.z ?? G.cam.z, cue.muskets); break;
    case 'cannon': G.audio.cannon(cue.x ?? G.cam.x, cue.z ?? G.cam.z); break;
    case 'clash': break; // battle-sound.ts plays each fight where it happens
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
  state: string; shattered: boolean; generalDead: boolean; general: boolean;
  routReason?: string; rallyReason?: string;
  nearGeneral: boolean; ammoMode: string }
export interface ObserverWorldSnap { engagedAny: boolean; ambush: boolean;
  gatehouse: boolean; gateDestroyed: boolean; objectivePhase: number;
  supplies: number; sultan: boolean; winner: string; alarmBand: number;
  winReason: string }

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
        text: `${u.name}: down - the ${u.side === 'a' ? factionA : factionB} general has fallen (-16 morale nearby, -6 far off, no rally bonus).` });
    else if (u.state === 'destroyed' && p.state !== 'destroyed')
      out.push({ t, kind: 'banner', side: u.side,
        text: `${u.name}: destroyed, its banner falls.` });
    else if (u.state === 'escaped' && p.state !== 'escaped')
      out.push({ t, kind: 'escaped', side: u.side, text: `${u.name}: escaped from the field.` });
    else if (u.state === 'routing' && p.state !== 'routing')
      out.push({ t, kind: 'rout', side: u.side,
        text: `${u.name}: breaking and routing${u.routReason ? ' - ' + u.routReason : ''}${u.general ? ' - the general flees!' : ''}.` });
    else if (p.state === 'routing' && (u.state === 'wavering' || u.state === 'steady'))
      out.push({ t, kind: 'rally', side: u.side,
        text: u.nearGeneral ? `${u.name}: rallying under the general's eye.`
          : u.rallyReason ? `${u.name}: ${u.rallyReason}.` : `${u.name}: rallying.` });
    if (u.ammoMode && u.ammoMode !== p.ammoMode)
      out.push({ t, kind: 'ammo', side: u.side,
        text: u.ammoMode === 'resupply'
          ? `${u.name}: falling back to the wagons to resupply.`
          : `${u.name}: out of ammunition, withdrawing on the general.` });
    if (u.shattered && !p.shattered && u.state === 'routing')
      out.push({ t, kind: 'shattered', side: u.side,
        text: `${u.name}: shattered, will not rally.` });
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
        text: currWorld.winReason
          || `${currWorld.winner === 'a' ? factionA : factionB} wins the battle.` });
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

// === PURE DESIGN CORE BEGIN ===
// Lane S design: multi-select aggregate, results kills/losses,
// turning point, surviving-regiment consequence ledger. Pure so
// tests/design-ui.test.mjs extracts and exercises it exactly as run.
export interface SelAggInput { name: string; alive: number; initial: number;
  morale: number; fatigue: number; kills: number; casualties: number;
  state: string; arm: 'melee' | 'missile' | 'cav' }
export interface SelAgg { count: number; alive: number; initial: number;
  morale: number; fatigue: number; kills: number; losses: number;
  routing: number; wavering: number; melee: number; missile: number;
  cav: number; weakest: string | null }
export function aggregateSelection(list: SelAggInput[]): SelAgg {
  const a: SelAgg = { count: list.length, alive: 0, initial: 0, morale: 0,
    fatigue: 0, kills: 0, losses: 0, routing: 0, wavering: 0,
    melee: 0, missile: 0, cav: 0, weakest: null };
  let mSum = 0, fSum = 0, weakFrac = 2;
  for (const u of list) {
    a.alive += u.alive; a.initial += u.initial; a.kills += u.kills;
    a.losses += u.casualties; a[u.arm]++;
    mSum += u.morale * Math.max(1, u.alive);
    fSum += u.fatigue * Math.max(1, u.alive);
    if (u.state === 'routing') a.routing++;
    else if (u.state === 'wavering' || u.morale < 32) a.wavering++;
    const frac = u.alive / Math.max(1, u.initial);
    if (frac < weakFrac) { weakFrac = frac; a.weakest = u.name; }
  }
  const w = Math.max(1, a.alive);
  a.morale = Math.round(mSum / w); a.fatigue = Math.round(fSum / w);
  return a;
}
export function selectionAggregateText(a: SelAgg): string {
  if (a.count < 2) return '';
  const arms = [a.melee ? `${a.melee} melee` : '',
    a.missile ? `${a.missile} missile` : '', a.cav ? `${a.cav} cav` : '']
    .filter(Boolean).join(' \u00b7 ');
  const state = [a.routing ? `${a.routing} routing` : '',
    a.wavering ? `${a.wavering} wavering` : ''].filter(Boolean).join(' \u00b7 ');
  return `${a.count} units \u00b7 ${arms} \u00b7 kills ${a.kills} / lost ${a.losses}` +
    ` \u00b7 fatigue ${a.fatigue}` + (state ? ` \u00b7 ${state}` : ' \u00b7 steady') +
    (a.weakest ? ` \u00b7 weakest: ${a.weakest}` : '');
}
export interface ResultUnitInput { name: string; alive: number;
  initial: number; kills: number; casualties: number; state: string }
export interface SideResult { kills: number; losses: number; regiments: number;
  surviving: { name: string; alive: number; initial: number; frac: number }[];
  destroyed: string[]; best: string | null; bestKills: number;
  hardest: string | null; hardestLosses: number }
export function sideResultSummary(list: ResultUnitInput[]): SideResult {
  const r: SideResult = { kills: 0, losses: 0, regiments: list.length,
    surviving: [], destroyed: [], best: null, bestKills: 0,
    hardest: null, hardestLosses: 0 };
  for (const u of list) {
    r.kills += u.kills; r.losses += u.casualties;
    if (u.kills > r.bestKills) { r.bestKills = u.kills; r.best = u.name; }
    if (u.casualties > r.hardestLosses) {
      r.hardestLosses = u.casualties; r.hardest = u.name; }
    if (u.alive > 0 && u.state !== 'destroyed' && u.state !== 'escaped')
      r.surviving.push({ name: u.name, alive: u.alive, initial: u.initial,
        frac: u.alive / Math.max(1, u.initial) });
    else r.destroyed.push(u.name);
  }
  r.surviving.sort((x, y) => y.frac - x.frac);
  return r;
}
export function turningPoint(
    events: { t: number; kind: string; text: string }[]):
    { t: number; text: string } | null {
  const weight: Record<string, number> = { general: 100, shattered: 70,
    banner: 60, objective: 55, rout: 40, rally: 30, escaped: 20,
    ammo: 10, contact: 5 };
  let best: { t: number; text: string } | null = null, bestW = 0;
  for (const e of events) {
    const w = weight[e.kind] || 0;
    if (!w) continue;
    // Later equal-weight breaks decide more of the outcome.
    if (w > bestW || (w === bestW && best && e.t > best.t)) {
      bestW = w; best = { t: e.t, text: e.text }; }
  }
  return best;
}
export function consequenceText(r: SideResult, faction: string): string {
  const march = r.surviving.slice(0, 4)
    .map(u => `${u.name} (${u.alive}/${u.initial})`).join(', ');
  const more = r.surviving.length > 4
    ? ` and ${r.surviving.length - 4} more` : '';
  const gone = r.destroyed.length
    ? ` ${r.destroyed.length} regiment${r.destroyed.length===1?'':'s'} destroyed or fled would need rebuilding: ${r.destroyed.slice(0, 3).join(', ')}${r.destroyed.length > 3 ? '\u2026' : ''}.`
    : ' No regiment was destroyed.';
  return march
    ? `${faction} regiments that would march on: ${march}${more}.${gone}`
    : `No ${faction} regiment survives in fighting order.${gone}`;
}
// === PURE DESIGN CORE END ===


interface ObserverSession { active: boolean; seed: number;
  samples: ObserverSample[]; events: ObserverEvent[];
  prevUnits: ObserverUnitSnap[]; prevWorld: ObserverWorldSnap | null;
  lastSampleT: number; lastEventT: number; takenSide: Side | null }
const obs: ObserverSession = { active: false, seed: 0, samples: [], events: [],
  prevUnits: [], prevWorld: null, lastSampleT: -99, lastEventT: -99, takenSide: null };

// Results journal: same diff as the observer journal, kept for every
// battle (not just AI vs AI) so results can name a turning point.
// Reset rides resetObserver, which battle.ts calls at every start.
const resJournal: { events: ObserverEvent[]; prevUnits: ObserverUnitSnap[];
  prevWorld: ObserverWorldSnap | null; lastT: number } =
  { events: [], prevUnits: [], prevWorld: null, lastT: -99 };
export function resetObserver(seed: number, active: boolean) {
  resJournal.events = []; resJournal.prevUnits = [];
  resJournal.prevWorld = null; resJournal.lastT = -99;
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
    winReason: G.winReason || '',
  };
}
function observerUnitSnaps(): ObserverUnitSnap[] {
  return G.units.map(u => {
    const gen = generalOf(u.side);
    return { id: u.id, name: u.name, side: u.side, state: u.state,
      shattered: u.shattered, generalDead: u.generalDead,
      general: !!u.def.general,
      routReason: routReasonFor(u), rallyReason: rallyReasonFor(u),
      nearGeneral: !!gen && gen !== u && !gen.generalDead
        && gen.state !== 'routing'
        && Math.hypot(gen.x - u.x, gen.z - u.z)
          < generalRadius(traitMods(u.side).auraRadius || 1),
      ammoMode: peekCommandState(u)?.ammoMode || '' };
  });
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
function sampleResultsJournal(force = false) {
  if (G.phase !== 'battle' && G.phase !== 'results') return;
  const t = G.battleTime;
  if (!force && t - resJournal.lastT < .5) return;
  const units = observerUnitSnaps(), world = observerWorldSnap();
  if (resJournal.prevUnits.length) {
    const fresh = diffObserverEvents(resJournal.prevUnits, units,
      resJournal.prevWorld, world, Math.round(t),
      G.scenario.factionA, G.scenario.factionB);
    resJournal.events.push(...fresh);
    if (resJournal.events.length > 240)
      resJournal.events.splice(0, resJournal.events.length - 240);
  }
  resJournal.prevUnits = units; resJournal.prevWorld = world;
  resJournal.lastT = t;
}
export function sampleObserver(force = false) {
  sampleResultsJournal(force);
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
  const colA = sideColor(G.scenario, 'a');
  const colB = sideColor(G.scenario, 'b');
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
        el.style.color = sideColor(G.scenario, side); }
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
        showInfo(`Inspecting ${u.name} (${u.side === 'a' ? G.scenario.factionA : G.scenario.factionB}): ${aliveMen(u)}/${u.initial} ${u.initial === 1 ? 'man' : 'men'}, morale ${Math.round(u.morale)}. No orders while watching.`);
      }
    } else if (p.type === 'touch') {
      swallow();
      if (G.selected.length) clearSelection('Selection cleared. Tap any unit to inspect it.');
      else showInfo('Tap any unit or card to inspect it. Pause for graphs, journal and take control.');
    }
    // mouse ground click: input deselects, as in normal play
  }, true);
}

// === PURE MELEE MODE CORE BEGIN ===
// Melee mode semantics (lane G): a stance for missile troops only -
// line/grenadier/rifle/Janissary/archer/dragoon and every other def
// with a missile weapon. Artillery and pure melee troops have no
// melee mode: toggling a mixed selection touches only the eligible
// ranged units and explains the exclusion instead of silently
// flagging guns (which used to turn their attack order into a melee
// charge). While ON, fire-at-will is suppressed in every order
// (idle, moving, attack) - combat.ts mirrors meleeModeSuppressesFire
// inline because it cannot import hud; keep the two in sync.
// Pure so tests/melee-mode.test.mjs can extract and exercise it
// exactly as the game runs it (hud.ts itself cannot be imported).
export interface MeleeModeUnitLike {
  def: { missile?: string; artillery?: string };
  meleeMode: boolean; fireAtWill: boolean;
}
export function isMeleeModeEligible(u: MeleeModeUnitLike): boolean {
  return !!u.def.missile && !u.def.artillery;
}
export function isFireAtWillEligible(u: MeleeModeUnitLike): boolean {
  return !!u.def.missile || !!u.def.artillery;
}
/** Attack order closes to melee (bayonet) vs stops to shoot: ranged
 *  troops follow their melee-mode stance, pure melee troops always
 *  close, artillery never charges - it advances into gun range. */
export function attackOrderIsMelee(u: MeleeModeUnitLike): boolean {
  if (isMeleeModeEligible(u)) return u.meleeMode;
  return !u.def.artillery;
}
/** Fire-at-will suppression: a melee order, or melee mode itself in
 *  any order (idle/moving included), means no shooting. Turning
 *  melee mode OFF resumes fire-at-will (reload keeps ticking). */
export function meleeModeSuppressesFire(
    u: MeleeModeUnitLike & { order: string }): boolean {
  return u.order === 'melee' || (isMeleeModeEligible(u) && u.meleeMode);
}
export interface ToggleSummary {
  eligible: number; on: number; excluded: number;
  state: 'none' | 'on' | 'off' | 'mixed';
  /** Value the next toggle applies to every eligible unit: mixed
   *  first unifies ON, all-on turns OFF, all-off turns ON. */
  next: boolean;
}
export function toggleSummary<T extends MeleeModeUnitLike>(
    list: T[], eligible: (u: T) => boolean, get: (u: T) => boolean): ToggleSummary {
  const units = list.filter(eligible);
  const on = units.filter(get).length;
  const state = !units.length ? 'none'
    : on === units.length ? 'on' : on === 0 ? 'off' : 'mixed';
  return { eligible: units.length, on, excluded: list.length - units.length,
           state, next: state !== 'on' };
}
export function meleeModeSummary(list: MeleeModeUnitLike[]): ToggleSummary {
  return toggleSummary(list, isMeleeModeEligible, u => u.meleeMode);
}
export function fireAtWillSummary(list: MeleeModeUnitLike[]): ToggleSummary {
  return toggleSummary(list, isFireAtWillEligible, u => u.fireAtWill);
}
/** Unambiguous panel label: names the stance and its current state
 *  (the old "⚔ Melee / ⚔ Fire" read as either state or action), with
 *  the on/total count whenever more than one ranged unit is picked. */
export function meleeModeLabel(s: ToggleSummary): string {
  if (s.state === 'none') return '\u2694 Melee mode: n/a';
  if (s.state === 'mixed') return `\u2694 Melee mode: MIXED (${s.on}/${s.eligible} on)`;
  const count = s.eligible > 1 ? ` (${s.on}/${s.eligible})` : '';
  return s.state === 'on' ? `\u2694 Melee mode: ON${count}`
                          : `\u2694 Melee mode: OFF (fire mode)${count}`;
}
export function fireAtWillLabel(s: ToggleSummary): string {
  if (s.state === 'mixed') return `Fire at will: MIXED (${s.on}/${s.eligible} on)`;
  const count = s.eligible > 1 ? ` (${s.on}/${s.eligible})` : '';
  return s.state === 'on' ? `Fire at will: ON${count}` : `Hold fire${count}`;
}
/** Persistent card badge: shown whenever melee mode is ON, whatever
 *  the unit is doing (marching/wavering/in melee all used to hide
 *  the old state-word-only tell). Null = fire mode / not eligible. */
export function meleeModeBadge(u: MeleeModeUnitLike): string | null {
  return isMeleeModeEligible(u) && u.meleeMode ? '\u2694 MELEE MODE' : null;
}
// === PURE MELEE MODE CORE END ===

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
  if (u.state==='routing') {
    if (u.shattered) return 'Shattered';
    const gen = generalOf(u.side);
    const nearGen = !!gen && gen !== u && !gen.generalDead
      && gen.state !== 'routing'
      && Math.hypot(gen.x-u.x, gen.z-u.z)
        < generalRadius(traitMods(u.side).auraRadius || 1);
    const needed = nearGen ? RALLY_SECONDS_NEAR_GENERAL : RALLY_SECONDS_ALONE;
    return `Broken - rally in ${Math.max(0, Math.ceil(needed-(G.battleTime-u.routSince)))}s`;
  }
  if (u.engaged) return 'In melee';
  const cs = peekCommandState(u);
  if (cs?.ammoMode === 'resupply')
    return Math.hypot(cs.wagonX - u.x, cs.wagonZ - u.z) > 24
      ? `To the wagons (${cs.wagonLabel || 'supply'})`
      : 'Resupplying at the wagons';
  if (cs?.ammoMode === 'withdraw')
    return u.hasDest ? 'Falling back (out of ammo)' : 'Withdrawn (out of ammo)';
  if (cs?.holdReason) return `Holding fire - ${cs.holdReason}`;
  if (u.hidden && !u.revealed) return 'Hidden';
  if (!u.awake) return 'Asleep';
  // Wavering outranks activity words: a morale-27 unit is Wavering,
  // not Ready/Reloading/Marching (the read line names the factor).
  if (u.state==='wavering' || u.morale < 38) return 'Wavering';
  // Default-behavior words (docs/DEFAULT_BEHAVIOR.md): what the unit
  // is doing without orders must be readable at a glance.
  if (isFallingBack(u, G.battleTime)) return 'Falling back';
  if (u.order==='melee' && u.target
      && Math.hypot(u.target.x-u.x, u.target.z-u.z) >= (u.def.mounted?58:30))
    return `Chasing ${u.target.name}`;
  if (u.speedNow > .4) return u.run ? 'Running' : 'Marching';
  // Melee mode outranks every firing word: fire-at-will is suppressed
  // while it is ON, so Firing/Reloading/Holding volley would all lie.
  // (Idle melee-mode stance words live in the idle block below; a
  // moving/attacking melee-mode unit reads this, per lane G.)
  if (isMeleeModeEligible(u) && u.meleeMode && !(u.order==='idle' && !u.hasDest)) return 'Melee mode - no fire';
  // Artillery: hold-fire and the real auto target outrank the loaded
  // ammo word (ammo choice itself is manual; panel line names it).
  if (u.def.artillery) {
    if (!u.fireAtWill) return 'Holding fire';
    if (u.ammo <= 0) return 'Out of ammo';
    const t = pickArtilleryTarget(u);
    if (t) {
      // Bounded traverse: outside the arc FAW holds, battery facing
      // kept - the word must not claim Engaging (combat holds too).
      if (fawAimOffset(u.facing, Math.atan2(t.x-u.x, -(t.z-u.z)),
          BEHAVIOR.artilleryArc) === null
          && !(u.order === 'attack' && u.target === t))
        return OUT_OF_ARC_WORD;
      return G.battleTime-u.lastFiredAt < 4
        ? `Firing at ${t.name}` : `Engaging ${t.name}`;
    }
    return 'No target in range';
  }
  if (u.def.missile && u.ammo<=0 && !u.meleeMode) return 'Out of ammo';
  if (!u.fireAtWill && u.def.missile && !u.meleeMode) return 'Holding fire';
  if (u.def.missile && !u.meleeMode && G.battleTime-u.volleyAt < 3) return 'Firing!';
  if (u.def.missile && !u.meleeMode && u.reload > 1 && u.ammo < WEAPONS[u.def.missile].ammo) return `Reloading ${Math.ceil(u.reload)}s`;
  if (u.def.missile && !u.meleeMode && WEAPONS[u.def.missile].smoke > 0) {
    const foe = nearestEnemy(u, WEAPONS[u.def.missile].range * 1.2, true);
    if (foe && Math.hypot(foe.x-u.x, foe.z-u.z) > WEAPONS[u.def.missile].range * .82
        && Math.hypot(foe.x-u.x, foe.z-u.z) <= WEAPONS[u.def.missile].range)
      return 'Holding volley';
  }
  if (u.order==='idle' && !u.hasDest) {
    if (bracedFormation(u.formation)) return 'Braced';
    if (u.def.missile && !u.meleeMode) {
      const foe = nearestEnemy(u, WEAPONS[u.def.missile].range, true);
      if (foe) return fawAimOffset(u.facing,
          Math.atan2(foe.x-u.x, -(foe.z-u.z)), BEHAVIOR.fireArc) !== null
        ? 'Return fire' : OUT_OF_ARC_WORD;
      return u.formation==='loose' && u.autoRetreat && !u.def.mounted
        ? 'Skirmishing' : 'Guarding';
    }
    if (u.meleeMode && u.def.missile)
      return stanceOf(u)==='chase' ? 'Melee mode · chase' : 'Melee mode';
    return stanceOf(u)==='chase' ? 'Chase stance' : 'Guarding';
  }
  if (u.meleeMode && u.def.missile) return 'Melee mode';
  return 'Ready';
}

/** One-glyph icon for a state word (panel + card prefix). Words
 *  without a behavior meaning (morale/march) get none. */
export function behaviorIcon(word: string): string {
  if (word.startsWith('Falling back')) return '↩ ';
  if (word.startsWith('Chasing') || word.startsWith('Chase')) return '➤ ';
  if (word.startsWith('Guarding') || word.startsWith('Braced')
      || word.startsWith('No target')) return '◆ ';
  if (word.startsWith('Return fire') || word.startsWith('Firing')
      || word.startsWith('Engaging') || word.startsWith('Skirmishing')) return '◎ ';
  if (word.startsWith('Holding fire') || word.startsWith('Holding volley')) return '✋ ';
  if (word.startsWith('Charging') || word.startsWith('In melee')) return '⚔ ';
  return '';
}

/** Panel behavior line: icon + state word + the toggles that govern
 *  the default, so the matrix is visible where orders are given.
 *  Formation/ammo are named manual - default behavior never sets them. */
export function behaviorLine(u: Unit): string {
  const word = unitStateWord(u);
  // Enemy/AI units follow plans, not player defaults/toggles: word only.
  if (!isPlayer(u)) return `${behaviorIcon(word)}${word}`;
  const parts = [`${behaviorIcon(word)}${word}`];
  if (u.def.artillery) {
    parts.push(u.artilleryMode==='canister' ? 'canister (manual)' : 'round shot (manual)');
    parts.push(u.fireAtWill ? 'fire at will' : 'holding fire');
  } else if (u.def.missile && !u.meleeMode) {
    parts.push(u.fireAtWill ? 'fire at will' : 'holding fire');
    if (!u.def.mounted)
      parts.push(u.autoRetreat
        ? (u.formation==='loose' ? 'skirmish retreat on' : 'skirmish retreat on (loose only)')
        : 'skirmish retreat off');
  } else {
    parts.push(stanceOf(u)==='chase' ? 'stance: chase' : 'stance: guard');
    if (u.meleeMode && u.def.missile) parts.push('melee mode');
  }
  parts.push(`formation: ${formationLabel(u.formation)} (manual)`);
  return parts.join(' · ');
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

// Flank/rear read mirrors morale.ts tiers (lane 2d,
// threat-contact.ts): "Flanked" only when a flank/rear penalty is
// actually being paid - contact, an incoming charge, or a close
// unengaged enemy. An idle enemy 40m+ off the flank/rear (even
// while this unit is engaged frontally) no longer reads Flanked,
// and routing enemies threaten nobody. A ring formation has no
// flank. Contact/charge flags mirror morale.ts exactly.
function flankedNow(u: Unit): boolean {
  if (u.formation === 'square' || u.formation === 'schiltron') return false;
  const threat = threatContactRead({ x: u.x, z: u.z, facing: battleFacing(u) },
    G.units.filter(e => e.side !== u.side)
      .map(e => ({ x: e.x, z: e.z, state: e.state,
        mounted: !!e.def.mounted, hidden: e.hidden, revealed: e.revealed,
        contact: u.engaged && e.engaged
          && (e.target === u || u.target === e
            || Math.hypot(e.x - u.x, e.z - u.z) <= 16),
        chargingAtSelf: e.target === u
          && (e.order === 'attack' || e.order === 'melee')
          && e.speedNow > (e.def.mounted ? 3.1 : 2.2) })));
  return threat.flankPenalty > 0 || threat.rearPenalty > 0;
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
    // same aura radius as morale.ts (command.ts); the general is
    // not "nearby" himself, and a routing general steadies nobody
    generalNear: !!gen && gen !== u && !gen.generalDead
      && gen.state !== 'routing' &&
      Math.hypot(gen.x-u.x, gen.z-u.z)
        < generalRadius(traitMods(u.side).auraRadius || 1),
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
  // Routing read names why they broke (stored at the transition),
  // not a generic melee factor (lane O).
  const routWhy = u.state === 'routing' ? routReasonFor(u) : '';
  const factor = routWhy
    ? routWhy.charAt(0).toUpperCase() + routWhy.slice(1) : read.factor;
  return { label, factor, combat: read.combat, inCombat, exchange };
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
  if (short && (act === 'Ready' || act === 'Holding fire' || act === 'Melee mode - no fire'))
    return `${r.label}: ${short}`;
  return `${r.label} · ${behaviorIcon(act)}${act}`;
}

// Colour class: severity (routing/wavering) outranks the combat word
// on cards; the panel colours its combat span separately.
export function readClass(r: MoraleRead | null): string {
  if (!r) return '';
  if (r.label === 'Routing' || r.label === 'Shattered') return 'read-routing';
  if (r.label === 'Wavering') return 'read-wavering';
  return r.inCombat ? `read-${r.combat}` : '';
}

// ---- bottom unit-card tray (lane E): tall portrait cards in a framed
// tray, after the Attila bottom screen Ian supplied. ALL art here is
// original procedural SVG drawn from unit-def data (coat/legs/hat/
// shield/weapon/horse colours, faction colour, era) - no copied
// assets, textures, icons or external images.

/** The Six Nations and Cherokee get their own card figure; others none. */
function nativeFigure(defKey: string, def: Unit['def']): string | undefined {
  const kit = kitFromUnitDef(defKey, def);
  return kit.dress && nativeFigureSvg(kit.dress, kit.dressRole ?? 'warrior');
}

// === PURE CARD TRAY CORE BEGIN ===
// Pure so tests/ui-card-tray.test.mjs can extract and exercise it
// exactly as the game runs it (hud.ts cannot be imported by node).
export type CardRole = 'general' | 'artillery' | 'cavalry' | 'missile' | 'spear' | 'melee';
export type TrayFilter = 'all' | 'melee' | 'missile' | 'cav';
export interface CardDefLike {
  general?: boolean; artillery?: string; mounted?: boolean;
  missile?: string; weapon?: string;
}

/** Role tile / portrait kind. General and guns outrank mounted, so a
 *  mounted general reads as general and horse artillery as artillery. */
export function cardRole(def: CardDefLike): CardRole {
  if (def.general) return 'general';
  if (def.artillery) return 'artillery';
  if (def.mounted) return 'cavalry';
  if (def.missile) return 'missile';
  if (def.weapon === 'spear' || def.weapon === 'lance') return 'spear';
  return 'melee';
}

/** Army-tab bucket. Disjoint and total: mounted (horse archers,
 *  dragoons, mounted general included) is cav; foot missile and
 *  artillery are missile; everything else is melee. */
export function trayBucket(def: CardDefLike): 'melee' | 'missile' | 'cav' {
  if (def.mounted) return 'cav';
  if (def.artillery || def.missile) return 'missile';
  return 'melee';
}
export function trayFilterMatch(filter: TrayFilter, def: CardDefLike): boolean {
  return filter === 'all' || trayBucket(def) === filter;
}

/** Card state class: shattered (dim) outranks routing (white flash),
 *  which outranks wavering (amber). Morale <38 is wavering even if
 *  the sim state has not flipped yet (same ladder as moraleWord). */
export function cardStateClass(state: string, shattered: boolean, morale: number): string {
  if (state === 'destroyed' || state === 'escaped') return 'dead';
  if (state === 'routing') return shattered ? 'shattered' : 'routing';
  if (state === 'wavering' || morale < 38) return 'wavering';
  return '';
}

/** Control-group keys that actually hold units, numeric order.
 *  Empty groups never render a chip (no fake tabs). */
export function trayGroupKeys(groups: Record<string, unknown[]>): string[] {
  return Object.keys(groups)
    .filter(k => Array.isArray(groups[k]) && groups[k].length > 0)
    .sort((a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0));
}

/** Lane C: metres to shift the camera target toward the camera so
 *  the centred unit / own line sits in the visible band above the
 *  bottom tray instead of behind it. Proportional to camera
 *  distance and the tray's share of viewport height; zero when the
 *  tray is hidden, capped so a huge tray share cannot fling the
 *  target. Factor tuned against projected unit positions in
 *  tests/ui-tray-fix-geometry.mjs (unit lands near the centre of
 *  the band above the tray at desktop and phone sizes). */
export function trayCameraOffset(dist: number, trayH: number, vh: number): number {
  if (!(dist > 0) || !(trayH > 0) || !(vh > 0)) return 0;
  const frac = Math.min(0.3, trayH / vh);
  return dist * frac * 0.62;
}

export type EraBucket = 'ancient' | 'medieval' | 'gunpowder' | 'rifle';
export function eraBucket(year: string): EraBucket {
  const m = /(\d{3,4})/.exec(year || '');
  const y = m ? parseInt(m[1], 10) : 1750; // generic/siege: gunpowder dress
  if (y < 600) return 'ancient';
  if (y < 1500) return 'medieval';
  if (y < 1850) return 'gunpowder';
  return 'rifle';
}

const HEX = /^#[0-9a-fA-F]{6}$/;
function col(v: string | undefined, fallback: string): string {
  return v && HEX.test(v) ? v : fallback;
}
/** Darken a #rrggbb colour by factor f (0..1) for silhouette shading. */
function shade(v: string, f: number): string {
  const n = parseInt(v.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * f);
  const g = Math.round(((n >> 8) & 255) * f);
  const b = Math.round((n & 255) * f);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

export interface PortraitOpts {
  role: CardRole; weapon: string; hat: string; shield: string;
  coat: string; legs: string; hatColor: string; shieldColor: string;
  horse: string; faction: string; era: EraBucket;
  /** A whole figure drawn elsewhere (Native nations: art/native-portrait.ts). */
  figure?: string;
}

/** Original soldier portrait, 64x84 viewBox. Filled silhouettes:
 *  foot figure with era dress + shield + weapon, mounted figure on
 *  a horse, gun crew beside a cannon, general under a pennant. */
export function portraitSvg(o: PortraitOpts): string {
  const coat = col(o.coat, '#5d4a32'), coatD = shade(coat, .68);
  const legs = col(o.legs, '#3a3428'), hatC = col(o.hatColor, '#2e2a24');
  const shieldC = col(o.shieldColor, '#7a5a34'), shieldD = shade(shieldC, .7);
  const horse = col(o.horse, '#4a3626'), horseD = shade(horse, .66);
  const faction = col(o.faction, '#8a6d2f');
  const skin = '#c9a07a', steel = '#b9bcc2', wood = '#6b4a2a', dark = '#241d14';
  const bg = `<rect width="64" height="84" fill="#d9cdae"/>` +
    `<path d="M4 84 V26 Q32 2 60 26 V84 Z" fill="${faction}" opacity=".16"/>` +
    `<ellipse cx="32" cy="79" rx="24" ry="4" fill="#8a7a58" opacity=".55"/>`;

  const hat = (cx: number, cy: number): string => {
    switch (o.hat) {
      case 'helmet': return `<path d="M${cx - 6} ${cy} a6 6 0 0 1 12 0 Z" fill="${hatC}"/>` +
        `<rect x="${cx - 7}" y="${cy}" width="14" height="2" rx="1" fill="${shade(hatC, .75)}"/>` +
        (o.era === 'ancient'
          ? `<path d="M${cx - 6} ${cy - 6} Q${cx} ${cy - 13} ${cx + 6} ${cy - 6} L${cx + 4} ${cy - 4} Q${cx} ${cy - 9} ${cx - 4} ${cy - 4} Z" fill="${faction}"/>` : '');
      case 'shako': return `<path d="M${cx - 5} ${cy + 1} L${cx - 4} ${cy - 9} H${cx + 4} L${cx + 5} ${cy + 1} Z" fill="${hatC}"/>` +
        `<rect x="${cx - 6}" y="${cy + 1}" width="12" height="2" rx="1" fill="${dark}"/>` +
        `<circle cx="${cx}" cy="${cy - 5}" r="1.8" fill="${faction}"/>`;
      case 'turban': return `<ellipse cx="${cx}" cy="${cy - 3}" rx="7" ry="5" fill="${hatC}"/>` +
        `<path d="M${cx - 7} ${cy - 2} Q${cx} ${cy + 2} ${cx + 7} ${cy - 2}" stroke="${shade(hatC, .7)}" stroke-width="1.6" fill="none"/>`;
      case 'janissary': return `<path d="M${cx - 5} ${cy + 2} L${cx - 3} ${cy - 8} Q${cx + 5} ${cy - 11} ${cx + 6} ${cy - 2} L${cx + 5} ${cy + 10} L${cx + 1} ${cy + 10} L${cx + 1} ${cy + 1} Z" fill="${hatC}"/>`;
      case 'tricorn': return `<path d="M${cx - 9} ${cy + 1} Q${cx} ${cy - 7} ${cx + 9} ${cy + 1} Q${cx} ${cy + 4} ${cx - 9} ${cy + 1} Z" fill="${hatC}"/>`;
      case 'furcap': return `<path d="M${cx - 6} ${cy + 1} a6 6 0 0 1 12 0 Z" fill="${hatC}"/>` +
        `<rect x="${cx - 6}" y="${cy}" width="12" height="3" rx="1.5" fill="${shade(hatC, .65)}"/>`;
      case 'hood': return `<path d="M${cx - 7} ${cy + 8} Q${cx - 8} ${cy - 7} ${cx} ${cy - 8} Q${cx + 8} ${cy - 7} ${cx + 7} ${cy + 8} L${cx + 4} ${cy + 8} Q${cx + 5} ${cy - 4} ${cx} ${cy - 4} Q${cx - 5} ${cy - 4} ${cx - 4} ${cy + 8} Z" fill="${hatC}"/>`;
      case 'cap': return `<path d="M${cx - 6} ${cy} a6 5 0 0 1 12 0 Z" fill="${hatC}"/>` +
        `<rect x="${cx - 2}" y="${cy}" width="9" height="2" rx="1" fill="${shade(hatC, .75)}"/>`;
      default: return `<path d="M${cx - 5} ${cy} a5 5 0 0 1 10 0 Z" fill="${dark}"/>`;
    }
  };
  const head = (cx: number, cy: number) =>
    `<circle cx="${cx}" cy="${cy + 3}" r="5" fill="${skin}"/>` + hat(cx, cy);
  const shield = (x: number, y: number): string => {
    switch (o.shield) {
      case 'scutum': return `<path d="M${x} ${y} h15 v26 q0 6 -7.5 6 q-7.5 0 -7.5 -6 Z" fill="${shieldC}"/>` +
        `<path d="M${x + 7.5} ${y + 2} v28" stroke="${shieldD}" stroke-width="2"/>` +
        `<circle cx="${x + 7.5}" cy="${y + 14}" r="3" fill="${steel}"/>`;
      case 'round': return `<circle cx="${x + 8}" cy="${y + 13}" r="12" fill="${shieldC}"/>` +
        `<path d="M${x + 8} ${y + 1} a12 12 0 0 1 0 24 Z" fill="${faction}" opacity=".55"/>` +
        `<circle cx="${x + 8}" cy="${y + 13}" r="3.2" fill="${steel}"/>`;
      case 'kite': return `<path d="M${x} ${y} h16 v16 q0 12 -8 18 q-8 -6 -8 -18 Z" fill="${shieldC}"/>` +
        `<path d="M${x + 8} ${y + 3} v26 M${x + 3} ${y + 10} h10" stroke="${faction}" stroke-width="3"/>`;
      case 'pavise': return `<path d="M${x} ${y} h16 v30 h-16 Z" fill="${shieldC}"/>` +
        `<path d="M${x + 8} ${y} v30" stroke="${shieldD}" stroke-width="2"/>` +
        `<circle cx="${x + 8}" cy="${y + 10}" r="3" fill="${faction}"/>`;
      default: return '';
    }
  };
  const weapon = (x: number, y: number): string => {
    switch (o.weapon) {
      case 'spear': case 'lance':
        return `<path d="M${x} ${y + 34} L${x + 2} ${y - 16}" stroke="${wood}" stroke-width="2.4"/>` +
          `<path d="M${x + 2} ${y - 22} l3 7 h-6 Z" fill="${steel}"/>`;
      case 'bow':
        return `<path d="M${x + 6} ${y - 14} Q${x + 14} ${y + 4} ${x + 6} ${y + 22}" stroke="${wood}" stroke-width="2.6" fill="none"/>` +
          `<path d="M${x + 6} ${y - 14} L${x + 6} ${y + 22}" stroke="${dark}" stroke-width="1"/>` +
          `<path d="M${x - 4} ${y + 4} H${x + 12}" stroke="${wood}" stroke-width="1.8"/>` +
          `<path d="M${x + 12} ${y + 4} l-4 -2 v4 Z" fill="${steel}"/>`;
      case 'crossbow':
        return `<path d="M${x - 2} ${y + 16} L${x + 10} ${y - 6}" stroke="${wood}" stroke-width="3"/>` +
          `<path d="M${x - 4} ${y - 8} Q${x + 6} ${y - 2} ${x + 14} ${y - 12}" stroke="${dark}" stroke-width="2.4" fill="none"/>`;
      case 'musket': case 'rifle':
        return `<path d="M${x - 3} ${y + 26} L${x + 11} ${y - 16}" stroke="${wood}" stroke-width="3.4"/>` +
          `<path d="M${x + 8} ${y - 8} L${x + 13} ${y - 21}" stroke="${steel}" stroke-width="1.8"/>`;
      case 'axe':
        return `<path d="M${x} ${y + 26} L${x + 6} ${y - 12}" stroke="${wood}" stroke-width="2.6"/>` +
          `<path d="M${x + 6} ${y - 14} q9 2 8 10 q-6 3 -9 -2 Z" fill="${steel}"/>`;
      case 'falx':
        return `<path d="M${x} ${y + 26} L${x + 4} ${y - 4}" stroke="${wood}" stroke-width="2.6"/>` +
          `<path d="M${x + 4} ${y - 4} Q${x + 14} ${y - 12} ${x + 13} ${y - 22} Q${x + 7} ${y - 14} ${x + 2} ${y - 8} Z" fill="${steel}"/>`;
      case 'club':
        return `<path d="M${x} ${y + 24} L${x + 7} ${y - 8}" stroke="${wood}" stroke-width="4" stroke-linecap="round"/>`;
      case 'handgun':
        return `<path d="M${x - 2} ${y + 20} L${x + 8} ${y - 8}" stroke="${wood}" stroke-width="3"/>` +
          `<rect x="${x + 5}" y="${y - 13}" width="4" height="8" rx="1.5" fill="${dark}" transform="rotate(20 ${x + 7} ${y - 9})"/>`;
      default: // sword
        return `<path d="M${x} ${y + 18} L${x + 11} ${y - 14}" stroke="${steel}" stroke-width="3"/>` +
          `<path d="M${x - 2} ${y + 14} l7 4" stroke="#8a6d2f" stroke-width="2.6"/>`;
    }
  };
  const eraDress = (cx: number, y: number): string => {
    if (o.era === 'medieval')
      return `<path d="M${cx - 2} ${y} h4 v20 h-4 Z" fill="${faction}" opacity=".8"/>`;
    if (o.era === 'gunpowder')
      return `<path d="M${cx - 8} ${y + 2} L${cx + 8} ${y + 16} l-2.4 3 L${cx - 10} ${y + 5} Z" fill="#e8e2d2"/>`;
    if (o.era === 'rifle')
      return `<rect x="${cx - 11}" y="${y + 2}" width="5" height="13" rx="2" fill="${coatD}"/>` +
        `<path d="M${cx - 8} ${y + 16} h16" stroke="${dark}" stroke-width="2.4"/>`;
    return `<path d="M${cx - 8} ${y + 14} h16" stroke="#8a6d2f" stroke-width="2.6"/>`;
  };
  const footFigure = (cx: number, top: number, s: number): string => {
    const y = top;
    return `<g transform="translate(${cx - 32 * s} ${y - 8 * s}) scale(${s})">` +
      `<path d="M25 52 h6 l1 24 h-6 Z M34 52 h6 l2 24 h-6 Z" fill="${legs}"/>` +
      `<path d="M24 76 h9 v3 h-9 Z M35 76 h9 v3 h-9 Z" fill="${dark}"/>` +
      `<path d="M23 26 Q32 21 41 26 L43 54 Q32 58 21 54 Z" fill="${coat}"/>` +
      eraDress(32, 27) +
      `<path d="M24 28 L15 44 l4 3 L27 34 Z" fill="${coatD}"/>` +
      `<path d="M40 28 L49 40 l-4 4 L37 34 Z" fill="${coatD}"/>` +
      head(32, 15) + shield(6, 34) + weapon(46, 30) + `</g>`;
  };

  let body = '';
  if (o.figure) {
    body = (o.role === 'general'
      ? `<path d="M8 78 V8" stroke="${wood}" stroke-width="2.2"/><path d="M8 8 h14 l-4 5 4 5 H8 Z" fill="${faction}"/>` : '') +
      `<g transform="translate(0 1)">${o.figure}</g>`;
  } else if (o.role === 'cavalry' || o.role === 'general') {
    body = (o.role === 'general'
      ? `<path d="M14 78 V8" stroke="${wood}" stroke-width="2.6"/>` +
        `<path d="M14 8 h20 l-5 6 5 6 H14 Z" fill="${faction}"/>` +
        `<circle cx="21" cy="14" r="2.6" fill="#e3c26a"/>` : '') +
      `<path d="M12 52 Q10 40 22 38 L42 36 Q54 34 56 26 L60 18 Q63 16 62 22 L58 34 Q58 44 50 48 L48 66 h-5 l-2 -14 H26 l-2 14 h-5 l1 -14 Q13 52 12 52 Z" fill="${horse}"/>` +
      `<path d="M56 26 Q52 18 57 12 L60 18 Q58 26 58 34 Z" fill="${horseD}"/>` +
      `<path d="M13 44 Q6 54 8 68 L13 66 Q12 54 16 46 Z" fill="${horseD}"/>` +
      `<rect x="27" y="34" width="17" height="8" rx="2" fill="${faction}"/>` +
      `<circle cx="59" cy="21" r="1.4" fill="${dark}"/>` +
      `<path d="M30 36 L28 52 h5 l3 -12 Z M40 36 L44 50 h5 l-4 -14 Z" fill="${legs}"/>` +
      `<path d="M28 14 Q36 10 43 14 L44 36 Q36 39 27 36 Z" fill="${coat}"/>` +
      eraDress(35, 16) +
      `<path d="M42 16 L51 27 l-4 4 L39 22 Z" fill="${coatD}"/>` +
      head(35, 4) + shield(12, 20) + weapon(48, 16) +
      (o.role === 'general'
        ? `<path d="M54 2 l1.5 3 3.3 .5 -2.4 2.3 .6 3.3 -3 -1.6 -3 1.6 .6 -3.3 -2.4 -2.3 3.3 -.5 Z" fill="#e3c26a"/>` : '');
  } else if (o.role === 'artillery') {
    body = footFigure(20, 6, .92) +
      `<circle cx="46" cy="66" r="11" fill="none" stroke="${wood}" stroke-width="3.4"/>` +
      `<circle cx="46" cy="66" r="2.6" fill="${dark}"/>` +
      `<path d="M46 55 v22 M35 66 h22 M38 58 l16 16 M54 58 L38 74" stroke="${wood}" stroke-width="2"/>` +
      `<path d="M34 62 L58 44 l4 6 L40 68 Z" fill="${dark}"/>` +
      `<circle cx="60" cy="46" r="3.4" fill="${dark}"/>` +
      `<path d="M40 66 L26 78 h5 L46 68 Z" fill="${wood}"/>`;
  } else {
    body = footFigure(32, 4, 1);
  }
  return `<svg viewBox="0 0 64 84" aria-hidden="true" focusable="false">${bg}${body}</svg>`;
}

/** Original role-tile icon (sword / bow / spear / horse / cannon /
 *  star), 24x24, stroked in currentColor. */
export function roleIconSvg(role: CardRole): string {
  const p: Record<CardRole, string> = {
    melee: '<path d="M5 19 L17 7 M14 4 l6 6 -3 1 -4 -4 Z M4 15 l5 5 M3 21 l2 -2"/>',
    spear: '<path d="M12 21 V8 M12 2 l3.5 6 h-7 Z M8 21 h8"/>',
    missile: '<path d="M7 3 Q17 12 7 21 M7 3 V21 M4 12 H19 M19 12 l-4 -2.4 v4.8 Z"/>',
    cavalry: '<path d="M6 21 V12 Q6 6 12 5 L17 3 l1 4 Q21 9 19 13 L14 14 V21 M6 15 h8"/>',
    artillery: '<circle cx="9" cy="16" r="5"/><path d="M9 16 L20 7 l2 3 L12 18 M9 11 v10 M4 16 h10"/>',
    general: '<path d="M12 3 l2.7 5.6 6.1.9 -4.4 4.3 1 6.1 -5.4 -2.9 -5.4 2.9 1 -6.1 -4.4 -4.3 6.1 -.9 Z"/>',
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" ` +
    `stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${p[role]}</svg>`;
}

/** Original medallion glyph by scenario banner key. */
export function bannerGlyphSvg(key: string): string {
  const p: Record<string, string> = {
    eagle: '<path d="M12 20 V9 M12 10 Q5 4 2 5 Q4 11 10 12 M12 10 Q19 4 22 5 Q20 11 14 12 M9 20 h6 M12 6 a2.4 2.4 0 1 0 .1 0"/>',
    aurochs: '<path d="M4 5 Q2 12 8 13 M20 5 Q22 12 16 13 M8 10 h8 l-1.4 9 h-5.2 Z M10 15 h.1 M14 15 h.1"/>',
    crescent: '<path d="M17 4 a9 9 0 1 0 3 13 A11 11 0 0 1 17 4 Z M18 6 l.8 1.8 2 .3 -1.4 1.4 .3 2 -1.7 -1 -1.7 1 .3 -2 -1.4 -1.4 2 -.3 Z"/>',
    cross: '<path d="M12 3 v18 M6 9 h12"/>',
    dragon: '<path d="M5 20 Q14 18 12 12 Q10 6 17 4 M17 4 l3 -1 -1 3 M12 12 Q7 10 6 5 Q11 7 13 10"/>',
    sun: '<circle cx="12" cy="12" r="4.4"/><path d="M12 2 v4 M12 18 v4 M2 12 h4 M18 12 h4 M5 5 l2.8 2.8 M16.2 16.2 L19 19 M19 5 l-2.8 2.8 M7.8 16.2 L5 19"/>',
    lion: '<path d="M4 17 Q3 10 9 9 L15 7 a3.4 3.4 0 1 1 3 5 L14 14 v4 M7 18 v-5 M12 18 v-4 M4 12 Q2 8 5 6"/>',
  };
  const body = p[key] || p.sun;
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" ` +
    `stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}
// === PURE CARD TRAY CORE END ===

export function cardUnits(): Unit[] {
  // Watching AI vs AI: cards for BOTH armies (inspect any unit);
  // normal play: player side only, as before.
  return G.aiVsAi ? [...G.units] : G.units.filter(x => x.side === G.playerSide);
}

let trayFilter: TrayFilter = 'all';
let trayCollapsed = false;
let trayGroupSig = '';
// Lane C initial framing: battle.ts centres the camera between the
// armies, which puts the player's own line behind the bottom tray.
// Shift the target toward the camera once per battle (new units
// array) so the own line starts in the visible band. Fine pointer:
// immediately (scene.ts keeps the battle camera). Coarse: scene.ts
// reframes on the first applyCamera, so wait until the camera has
// moved from the build-time snapshot (or a short deadline) and
// offset that framing instead - never yank a camera the player
// has already panned (take-control reuses the units array, so it
// never re-frames).
let trayFramedUnits: Unit[] | null = null;
let trayFramePending: { units: Unit[]; x: number; z: number;
                        dist: number; yaw: number; until: number } | null = null;
function trayHeightPx(): number {
  const tray = document.getElementById('unitCards');
  if (!tray || tray.classList.contains('hidden')) return 0;
  return tray.getBoundingClientRect().height;
}
export function offsetCameraForTray() {
  const off = trayCameraOffset(G.cam.dist, trayHeightPx(), window.innerHeight);
  if (!off) return;
  // toward the camera horizontally (scene.ts applyCamera:
  // camera sits at target + (-sin yaw, +cos yaw) * cos pitch * dist)
  G.cam.x -= Math.sin(G.cam.yaw) * off;
  G.cam.z += Math.cos(G.cam.yaw) * off;
}
function maybeOffsetInitialCamera() {
  if (trayFramedUnits === G.units) return;
  trayFramedUnits = G.units; // mark even in observer: take-control must not yank camera
  if (G.aiVsAi) return;
  if (!isCoarse()) { offsetCameraForTray(); return; }
  trayFramePending = { units: G.units, x: G.cam.x, z: G.cam.z,
    dist: G.cam.dist, yaw: G.cam.yaw, until: performance.now() + 900 };
}
function consumePendingTrayFrame() {
  const p = trayFramePending;
  if (!p) return;
  if (p.units !== G.units || G.phase === 'menu' || G.phase === 'briefing') {
    trayFramePending = null; return;
  }
  const reframed = Math.abs(G.cam.x - p.x) > 0.5 || Math.abs(G.cam.z - p.z) > 0.5 ||
    Math.abs(G.cam.dist - p.dist) > 0.5 || Math.abs(G.cam.yaw - p.yaw) > 0.01;
  if (reframed || performance.now() > p.until) {
    trayFramePending = null;
    offsetCameraForTray();
  }
}

const hexCol = (n: number) => `#${(n >>> 0).toString(16).padStart(6, '0').slice(-6)}`;

function trayGeneral(): Unit | null {
  const side = G.aiVsAi ? (G.selected[0]?.side ?? 'a') : G.playerSide;
  return generalOf(side);
}

/** Sync tray chrome that changes outside the card tick: pause/speed
 *  round buttons (proxies for the existing topbar controls, which
 *  menu.ts wires), deselect X, collapse chevron, general medallion
 *  state, and control-group chips (rebuilt only when groups change). */
export function syncTrayChrome() {
  const tray = document.getElementById('unitCards');
  if (!tray || !tray.querySelector('.tray-frame')) return;
  const pause = tray.querySelector('.tray-pause') as HTMLButtonElement | null;
  if (pause) {
    const icon = G.paused ? '\u25B6' : '\u275A\u275A';
    if (pause.textContent !== icon) pause.textContent = icon;
    pause.classList.toggle('on', G.paused);
    pause.setAttribute('aria-label', G.paused ? 'Resume battle' : 'Pause battle');
  }
  const speed = tray.querySelector('.tray-speed') as HTMLButtonElement | null;
  if (speed) {
    const label = `${G.speedMul}x`;
    if (speed.textContent !== label) speed.textContent = label;
    speed.classList.toggle('on', G.speedMul !== 1);
  }
  const clear = tray.querySelector('.tray-clear') as HTMLButtonElement | null;
  if (clear) clear.disabled = G.selected.length === 0;
  const box = tray.querySelector('.tray-box') as HTMLButtonElement | null;
  if (box) {
    box.classList.toggle('on', G.boxMode);
    box.classList.toggle('hidden', G.aiVsAi); // box select is an order tool
    box.setAttribute('aria-pressed', String(G.boxMode));
  }
  const focus = tray.querySelector('.tray-focus') as HTMLButtonElement | null;
  if (focus) focus.disabled = G.selected.length === 0;
  const selName = tray.querySelector('.tray-selname');
  if (selName) {
    const u = G.selected[0];
    const text = u ? `${u.name}${G.selected.length > 1 ? ` +${G.selected.length - 1}` : ''}` : 'No unit selected';
    if (selName.textContent !== text) selName.textContent = text;
  }
  const medallion = tray.querySelector('.tray-medallion') as HTMLButtonElement | null;
  if (medallion) {
    const gen = trayGeneral();
    const dead = !gen || gen.generalDead || gen.state === 'destroyed' || gen.state === 'escaped';
    medallion.classList.toggle('dead', dead);
    medallion.classList.toggle('routing', !!gen && gen.state === 'routing' && !dead);
    medallion.classList.toggle('sel', !!gen && G.selected.includes(gen));
    const faction = gen && gen.side === 'b' ? G.scenario.factionB : G.scenario.factionA;
    medallion.setAttribute('aria-label', dead
      ? `${faction} general has fallen`
      : `Select general: ${gen!.name} (${faction})`);
    medallion.title = medallion.getAttribute('aria-label')!;
  }
  // Control-group chips: only groups that exist, rebuilt on change.
  const sig = trayGroupKeys(G.groups)
    .map(k => `${k}:${G.groups[k].map(u => u.id).join(',')}`).join('|');
  if (sig !== trayGroupSig) {
    trayGroupSig = sig;
    const holder = tray.querySelector('.tray-groups');
    if (holder) {
      holder.innerHTML = '';
      for (const k of trayGroupKeys(G.groups)) {
        const chip = document.createElement('button');
        chip.className = 'tray-tab tray-group';
        chip.textContent = `G${k}`;
        chip.title = `Recall control group ${k} (${countUnits(G.groups[k].length)}, key ${k})`;
        chip.setAttribute('aria-label', chip.title);
        chip.addEventListener('click', () => {
          pokeHud();
          const list = G.groups[k] || [];
          if (list.length) { selectUnits(list); centerOnUnit(list[0]); }
        });
        holder.appendChild(chip);
      }
    }
  }
}

function applyTrayFilter() {
  const tray = $('unitCards');
  let visible = 0;
  tray.querySelectorAll('.unit-card').forEach(card => {
    const u = (card as any)._unit as Unit;
    const show = trayFilterMatch(trayFilter, u.def);
    if (show) visible++;
    card.classList.toggle('tray-hide', !show);
  });
  const empty = tray.querySelector('.tray-empty') as HTMLElement | null;
  if (empty) {
    empty.classList.toggle('hidden', visible > 0);
    empty.textContent = `No ${trayFilter} units in this army.`;
  }
  tray.querySelectorAll('.tray-tab[data-filter]').forEach(tab => {
    const on = (tab as HTMLElement).dataset.filter === trayFilter;
    tab.classList.toggle('on', on);
    tab.setAttribute('aria-selected', String(on));
  });
}

export function buildUnitCards() {
  // A fresh battle starts clean: a results/pause/help overlay left
  // over the field would swallow tray taps (zoom-in hit results).
  for (const id of ['results', 'pauseSheet', 'help'])
    document.getElementById(id)?.classList.add('hidden');
  const wrap = $('unitCards'); wrap.innerHTML = '';
  trayFilter = 'all'; trayGroupSig = '\u0000'; // force chip rebuild
  wrap.classList.toggle('tray-collapsed', trayCollapsed);
  document.body.classList.toggle('tray-collapsed', trayCollapsed);
  const units = cardUnits();
  const counts: Record<TrayFilter, number> = { all: units.length, melee: 0, missile: 0, cav: 0 };
  for (const u of units) counts[trayBucket(u.def)]++;
  const side = G.aiVsAi ? 'a' : G.playerSide;
  const factionCol = sideColor(G.scenario, side);
  const banner = side === 'a' ? G.scenario.bannerA : G.scenario.bannerB;
  const tab = (f: TrayFilter, label: string) =>
    `<button class="tray-tab${f === 'all' ? ' on' : ''}" data-filter="${f}" role="tab" ` +
    `aria-selected="${f === 'all'}" title="Show ${label.toLowerCase()} units (${counts[f]})">` +
    `${label}<span class="tray-tab-n">${counts[f]}</span></button>`;
  wrap.innerHTML =
    `<div class="tray-frame">` +
    `<div class="tray-scroll" role="listbox" aria-label="Your units">` +
      `<div class="tray-empty hidden"></div></div>` +
    `<div class="tray-foot">` +
      `<div class="tray-foot-l">` +
        `<button class="tray-round tray-pause" aria-label="Pause battle" title="Pause / resume (Space). Pause sheet holds sound, quality, help, footprints, restart and exit">&#10073;&#10073;</button>` +
        `<button class="tray-round tray-speed" aria-label="Battle speed" title="Battle speed: 0.5x, 1x, 2x, 3x">1x</button>` +
        `<button class="tray-round tray-collapse" aria-expanded="${!trayCollapsed}" ` +
          `aria-label="${trayCollapsed ? 'Expand unit tray' : 'Collapse unit tray'}" ` +
          `title="${trayCollapsed ? 'Expand unit tray' : 'Collapse unit tray'}">${trayCollapsed ? '&#9650;' : '&#9660;'}</button>` +
      `</div>` +
      // Camera cluster integrated into the tray (lane S): the floating
      // touch column is gone; these proxy the menu-wired camera/box
      // controls, exactly like tray pause/speed proxy theirs.
      `<div class="tray-foot-cam" role="group" aria-label="Camera">` +
        `<button class="tray-round tray-zoom-out" aria-label="Zoom out" title="Zoom out (wheel / pinch also zoom)">&minus;</button>` +
        `<button class="tray-round tray-focus" aria-label="Focus selected unit" title="Focus camera on the selected unit" disabled>&#9673;</button>` +
        `<button class="tray-round tray-zoom-in" aria-label="Zoom in" title="Zoom in (wheel / pinch also zoom)">+</button>` +
        `<button class="tray-round tray-box" aria-label="Box select mode" aria-pressed="false" title="Box select: drag a rectangle to select several units">&#9634;</button>` +
      `</div>` +
      `<button class="tray-medallion" style="background:${factionCol}">${bannerGlyphSvg(banner)}</button>` +
      `<div class="tray-foot-r">` +
        `<span class="tray-selname" aria-hidden="true"></span>` +
        `<div class="tray-tabs" role="tablist" aria-label="Filter units by arm">` +
          tab('all', 'All') + tab('melee', 'Melee') + tab('missile', 'Missile') + tab('cav', 'Cav') +
          `<span class="tray-groups"></span>` +
        `</div>` +
      `</div>` +
      `<button class="tray-round tray-clear" aria-label="Deselect unit" title="Deselect (Esc)" disabled>&#10005;</button>` +
    `</div></div>`;
  const scroll = wrap.querySelector('.tray-scroll') as HTMLElement;
  // Drag-scroll must not end in a card/tab tap: suppress the click in
  // the CAPTURE phase (a bubble handler runs after the card's own
  // click, too late). Applies to the card scroller and the tab strip.
  const guardDragScroll = (el: HTMLElement) => {
    let downX = 0, downY = 0, suppressClick = false;
    el.addEventListener('pointerdown', (ev) => {
      downX = ev.clientX; downY = ev.clientY; suppressClick = false;
    });
    el.addEventListener('pointermove', (ev) => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 10) suppressClick = true;
    });
    el.addEventListener('click', (ev) => {
      if (suppressClick) { ev.stopPropagation(); ev.preventDefault(); suppressClick = false; }
    }, true);
  };
  guardDragScroll(scroll);
  guardDragScroll(wrap.querySelector('.tray-tabs') as HTMLElement);
  const era = eraBucket(G.scenario.year);
  for (const u of units) {
    const role = cardRole(u.def);
    const b = document.createElement('button');
    b.className = 'unit-card'; b.dataset.unitId = String(u.id); b.dataset.role = role;
    b.setAttribute('role', 'option');
    b.style.setProperty('--faction', sideColor(G.scenario, u.side));
    b.title = `${u.name} (${u.side === 'a' ? G.scenario.factionA : G.scenario.factionB}): ${u.def.note}` +
      (u.def.general
        ? ` Rally radius ${Math.round(generalRadius(traitMods(u.side).auraRadius || 1))}m: +${GENERAL_MORALE_BONUS} morale inside, routing units rally in ~${RALLY_SECONDS_NEAR_GENERAL}s (vs ${RALLY_SECONDS_ALONE}s alone). If he falls: -16 morale nearby, -6 far off, -${GENERAL_DEATH_TARGET_PENALTY} ongoing, no rally bonus.`
        : '');
    b.setAttribute('aria-label', b.title);
    // Melee-mode badge (lane G) rides the tray card as an overlay on
    // the portrait (index.html tray block): absolute, so toggling it
    // never shifts card height, the portrait, name, state or role
    // tile at any breakpoint, and it stays visible in landscape
    // where the name is hidden. Native title, not data-tip: the
    // tray scroller would clip a ::after tooltip.
    b.innerHTML =
      `<span class="uc-count uc-men"></span>` +
      `<span class="bar hp" title="Men remaining"><i></i></span>` +
      `<span class="bar mo" title="Morale"><i></i></span>` +
      `<span class="uc-portrait">${portraitSvg({
        role, weapon: u.def.weapon, hat: u.def.hat, shield: u.def.shieldType,
        coat: hexCol(u.def.coat), legs: hexCol(u.def.legs),
        hatColor: hexCol(u.def.hatColor), shieldColor: hexCol(u.def.shieldColor),
        horse: hexCol(u.def.horseColor ?? 0x4a3626),
        faction: sideColor(G.scenario, u.side), era, figure: nativeFigure(u.defKey, u.def),
      })}</span>` +
      `<span class="uc-name">${escapeHtml(u.name)}</span>` +
      `<span class="uc-mode hidden"></span>` +
      `<span class="uc-state"></span>` +
      `<span class="uc-role" title="${role}">${roleIconSvg(role)}</span>`;
    // cache child refs once; the 0.3s tick diffs text/width/class only
    (b as any)._unit = u;
    (b as any)._mode = b.querySelector('.uc-mode');
    (b as any)._men = b.querySelector('.uc-men');
    (b as any)._hp = b.querySelector('.bar.hp>i');
    (b as any)._mo = b.querySelector('.bar.mo>i');
    (b as any)._state = b.querySelector('.uc-state');
    b.addEventListener('click', () => {
      if (G.selected.length === 1 && G.selected[0] === u)
        clearSelection(`${u.name} deselected.`);
      else { selectUnits([u]); centerOnUnit(u); }
    });
    scroll.appendChild(b);
  }
  wrap.querySelectorAll('.tray-tab[data-filter]').forEach(tabEl => {
    tabEl.addEventListener('click', () => {
      pokeHud();
      trayFilter = (tabEl as HTMLElement).dataset.filter as TrayFilter;
      applyTrayFilter();
    });
  });
  // Round pause/speed proxy the existing topbar controls (menu.ts
  // owns togglePause/cycleSpeed and their state); never duplicate
  // the speed/pause logic here.
  (wrap.querySelector('.tray-pause') as HTMLButtonElement)
    .addEventListener('click', () => { pokeHud(); $('pauseBtn').click(); syncTrayChrome(); });
  (wrap.querySelector('.tray-speed') as HTMLButtonElement)
    .addEventListener('click', () => { pokeHud(); $('speedBtn').click(); syncTrayChrome(); });
  (wrap.querySelector('.tray-clear') as HTMLButtonElement)
    .addEventListener('click', () => { if (G.selected.length) clearSelection(); });
  // Camera tray proxies (menu.ts owns zoom/focus/box wiring + state).
  const proxy = (sel: string, id: string) =>
    (wrap.querySelector(sel) as HTMLButtonElement)
      .addEventListener('click', () => { pokeHud(); $(id).click(); syncTrayChrome(); });
  proxy('.tray-zoom-in', 'zoomInBtn');
  proxy('.tray-zoom-out', 'zoomOutBtn');
  proxy('.tray-focus', 'focusBtn');
  proxy('.tray-box', 'boxBtn');
  (wrap.querySelector('.tray-collapse') as HTMLButtonElement)
    .addEventListener('click', (ev) => {
      pokeHud();
      trayCollapsed = !trayCollapsed;
      wrap.classList.toggle('tray-collapsed', trayCollapsed);
      document.body.classList.toggle('tray-collapsed', trayCollapsed);
      const btn = ev.currentTarget as HTMLButtonElement;
      btn.innerHTML = trayCollapsed ? '&#9650;' : '&#9660;';
      btn.setAttribute('aria-expanded', String(!trayCollapsed));
      btn.setAttribute('aria-label', trayCollapsed ? 'Expand unit tray' : 'Collapse unit tray');
      btn.title = btn.getAttribute('aria-label')!;
    });
  (wrap.querySelector('.tray-medallion') as HTMLButtonElement)
    .addEventListener('click', () => {
      const gen = trayGeneral();
      if (!gen || gen.generalDead || gen.state === 'destroyed' || gen.state === 'escaped') {
        showInfo('Your general has fallen. His troops fight on without him.');
        return;
      }
      if (G.selected.length === 1 && G.selected[0] === gen)
        clearSelection(`${gen.name} deselected.`);
      else { selectUnits([gen]); centerOnUnit(gen); }
    });
  applyTrayFilter();
  syncTrayChrome();
  maybeOffsetInitialCamera();
  updateHUD(true);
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
  // A battlefield/group selection the tray filter hides would leave
  // the selected card invisible: fall back to All so it can glow.
  if (G.selected[0] && !trayFilterMatch(trayFilter, G.selected[0].def)) {
    trayFilter = 'all'; applyTrayFilter();
  }
  updateSelPanel(); updateHUD(true);
  const u = G.selected[0];
  if (u) {
    // only scroll the tray if the card is actually off-screen, and never
    // smooth-scroll under the player's finger
    const card = document.querySelector(`.unit-card[data-unit-id="${u.id}"]`) as HTMLElement | null;
    const wrap = document.querySelector('.tray-scroll') as HTMLElement | null;
    if (card && wrap && !trayCollapsed) {
      const cr = card.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      if (cr.left < wr.left || cr.right > wr.right)
        wrap.scrollLeft += (cr.left + cr.width/2) - (wr.left + wr.width/2);
    }
  }
}

export function centerOnUnit(u: Unit) {
  G.cam.x = u.x; G.cam.z = u.z;
  offsetCameraForTray();
}

export function setText(id: string, v: string) {
  if (G.hudCache[id] === v) return; G.hudCache[id] = v; $(id).textContent = v;
}

export function setWidth(id: string, pct: number) {
  const v = pct.toFixed(1);
  if (G.hudCache[id] === v) return; G.hudCache[id] = v; $(id).style.width = v + '%';
}

export function updateHUD(force = false) {
  consumePendingTrayFrame();
  // advisor: at most one suggestion per 45s, dismissible for 3 min
  if (G.phase === 'battle' && !G.aiVsAi && G.battleTime > 12) {
    // Most threatened unit, not first in spawn order (pure core
    // above); only cavalry the player can actually see counts.
    const squareCands: (SquareThreat & { unit: Unit })[] = [];
    for (const u of G.units) {
      if (!isPlayer(u) || u.def.mounted || u.def.artillery
        || !u.def.formations.includes('square') || u.formation === 'square'
        || u.state === 'routing' || u.state === 'destroyed'
        || u.state === 'escaped') continue;
      let cav: Unit | null = null, cavDist = Infinity;
      for (const e of G.units) {
        if (e.side === u.side || !e.def.mounted || e.state === 'routing'
          || e.state === 'destroyed' || e.state === 'escaped'
          || !unitVisible(e)) continue;
        const d = Math.hypot(e.x - u.x, e.z - u.z);
        if (d < cavDist) { cavDist = d; cav = e; }
      }
      if (!cav || cavDist >= SQUARE_ADVISE_M) continue;
      const bearing = Math.atan2(cav.x - u.x, -(cav.z - u.z));
      const off = Math.abs(angDiff(bearing, u.facing));
      squareCands.push({
        id: u.id, name: u.name, unit: u,
        cavName: cav.name, cavDist, cavMen: aliveMen(cav),
        flank: off > 2.2 ? 2 : off > 1.1 ? 1 : 0,
        morale: u.morale, men: aliveMen(u),
      });
    }
    const threat = mostThreatenedSquare(squareCands);
    const threatened = threat
      ? squareCands.find(c => c.id === threat.id)?.unit : undefined;
    if (threat && threatened) advise(
      `Advisor: ${threat.cavName} ${Math.round(threat.cavDist)}m from ${threat.name}`
      + `${threat.flank === 2 ? ', on its rear' : threat.flank === 1 ? ', on its flank' : ''}. Form square?`,
      () => { setFormation(threatened, 'square'); selectUnits([threatened]); });
    else {
      const gun = G.units.find(u => isPlayer(u) && u.def.artillery && u.artilleryMode === 'round' &&
        !!u.def.artillery && ARTILLERY[u.def.artillery].canisterRange &&
        G.units.some(e => e.side !== u.side && e.state !== 'routing' &&
          Math.hypot(e.x-u.x,e.z-u.z) < (ARTILLERY[u.def.artillery!].canisterRange || 0)));
      if (gun) advise(`Advisor: enemy inside canister range of ${gun.name}. Switch to canister?`,
        () => { gun.artilleryMode = 'canister'; selectUnits([gun]); G.selSig=''; updateSelPanel(); });
      const dry = G.units.find(u => isPlayer(u)
        && (u.def.missile || u.def.artillery) && u.ammo <= 0
        && u.state !== 'routing' && !peekCommandState(u)?.ammoMode);
      if (dry) {
        const foe = nearestEnemy(dry, 900, false);
        const wagon = ownWagon(dry);
        const read = ammoChoice({
          ammo: dry.ammo, maxAmmo: maxAmmo(dry),
          weaponAmmo: dry.def.missile ? WEAPONS[dry.def.missile].ammo : 40,
          artillery: !!dry.def.artillery,
          mounted: !!dry.def.mounted && !dry.dismounted,
          melee: dry.def.melee, plan: dry.plan,
          objectiveType: G.scenario.objective.type,
          enemyDist: foe ? Math.hypot(foe.x - dry.x, foe.z - dry.z) : 999,
          enemyWavering: foe?.state === 'wavering' || foe?.state === 'routing',
          engaged: dry.engaged, wagonDist: wagon ? wagon.dist : null,
          morale: dry.morale, onWall: dry.onWall,
        });
        const verb = read.choice === 'resupply'
          ? `fall back to ${wagon?.label.toLowerCase() || 'the wagons'} and resupply`
          : read.choice === 'melee' ? 'fight in melee with sidearms'
          : read.choice === 'withdraw' ? 'withdraw on the general'
          : 'hold their ground and fight in place if reached';
        advise(`Advisor: ${dry.name} is out of ammo (${read.reason}). ${verb[0].toUpperCase()}${verb.slice(1)}?`,
          () => {
            selectUnits([dry]);
            if (read.choice === 'resupply') handleOrderButton('resupply');
            else if (read.choice === 'melee') handleOrderButton('ammomelee');
            else if (read.choice === 'withdraw') handleOrderButton('ammowithdraw');
          });
      }
    }
  }
  if (G.phase !== 'battle' && G.phase !== 'results' && G.phase !== 'deployment') return;
  sampleObserver();
  const mine = sideStrength(G.playerSide), foe = sideStrength(G.playerSide==='a'?'b':'a');
  const tot = Math.max(1, mine.fighting + foe.fighting);
  setWidth('balPlayer', (G.aiVsAi ? sideStrength('a').fighting : mine.fighting)/tot*100);
  // D22: bar segments wear each side's faction colour (flag primary),
  // never a fixed red-player/blue-enemy pair.
  const balWrap = $('balanceWrap');
  balWrap.style.setProperty('--bal-a',
    sideColor(G.scenario, G.aiVsAi ? 'a' : G.playerSide));
  balWrap.style.setProperty('--bal-b',
    sideColor(G.scenario, G.aiVsAi ? 'b' : G.playerSide === 'a' ? 'b' : 'a'));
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
    const foeFrac = foe.fighting / Math.max(1, G.initialMen[G.playerSide==='a'?'b':'a']);
    const myFrac = mine.fighting / Math.max(1, G.initialMen[G.playerSide]);
    const foeBreak = collapseThreshold(G.scenario.objective.type,
      G.playerSide === 'a' ? 'b' : 'a');
    const myBreak = collapseThreshold(G.scenario.objective.type, G.playerSide);
    setText('balMid',
      G.battleTime > 45 && foeFrac < foeBreak + .1
        ? `Enemy near breaking (${Math.round(foeFrac*100)}% fighting, breaks at ${Math.round(foeBreak*100)}%)`
      : G.battleTime > 45 && myFrac < myBreak + .1
        ? `Your army near breaking (${Math.round(myFrac*100)}% fighting, breaks at ${Math.round(myBreak*100)}%)`
      : mine.fighting > foe.fighting*1.15 ? 'You are winning' :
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
  // cards (tray: each card carries its unit; filter hides, never reorders)
  syncTrayChrome();
  const cards = $('unitCards').querySelectorAll('.unit-card');
  cards.forEach(cardEl => {
    const card = cardEl as HTMLElement;
    const u = (card as any)._unit as Unit;
    if (!u) return;
    const alive = aliveMen(u);
    const read = moraleRead(u);
    const readText = cardReadText(u, read), rClass = readClass(read);
    const stateCls = cardStateClass(u.state, u.shattered, u.morale);
    // Persistent melee-mode badge: independent of the morale/activity
    // read, so marching/wavering/in-melee ranged troops still show it.
    const badge = meleeModeBadge(u);
    const sig = `${alive}|${Math.round(u.morale)}|${G.selected.includes(u)?1:0}|${readText}|${rClass}|${stateCls}|${badge || ''}`;
    if ((card as any)._sig === sig) return;
    (card as any)._sig = sig;
    card.classList.toggle('sel', G.selected.includes(u));
    card.setAttribute('aria-selected', String(G.selected.includes(u)));
    card.classList.toggle('routing', stateCls === 'routing');
    card.classList.toggle('shattered', stateCls === 'shattered');
    card.classList.toggle('wavering', stateCls === 'wavering');
    card.classList.toggle('dead', stateCls === 'dead' || alive === 0);
    card.classList.toggle('melee-mode', !!badge);
    const modeEl = (card as any)._mode as HTMLElement;
    if (modeEl.textContent !== (badge || '')) modeEl.textContent = badge || '';
    modeEl.classList.toggle('hidden', !badge);
    const tip = `${u.name} (${u.side === 'a' ? G.scenario.factionA : G.scenario.factionB}): ${u.def.note}` +
      (u.def.general ? ` Rally radius ${Math.round(generalRadius(traitMods(u.side).auraRadius || 1))}m: +${GENERAL_MORALE_BONUS} morale inside, routing units rally in ~${RALLY_SECONDS_NEAR_GENERAL}s (vs ${RALLY_SECONDS_ALONE}s alone). If he falls: -16 morale nearby, -6 far off, -${GENERAL_DEATH_TARGET_PENALTY} ongoing, no rally bonus.` : '') +
      (badge ? ' Melee mode ON: no fire at will; attack orders close to melee instead of stopping to shoot (M toggles).' : '');
    if (card.title !== tip) card.title = tip;
    (card as any)._men.textContent = String(alive);
    card.setAttribute('aria-label',
      `${u.name}: ${alive} of ${u.initial} men, morale ${Math.round(u.morale)}, ${readText}` +
      (badge ? ', melee mode on, no fire' : ''));
    (card as any)._hp.style.width = `${alive/Math.max(1,u.initial)*100}%`;
    (card as any)._mo.style.width = `${clamp(u.morale,0,100)}%`;
    const stateEl = (card as any)._state as HTMLElement;
    if (stateEl.textContent !== readText) stateEl.textContent = readText;
    const cls = 'uc-state' + (rClass ? ' ' + rClass : '');
    if (stateEl.className !== cls) stateEl.className = cls;
  });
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
    loose: 'Loose order: 95% fire, 22% of incoming missiles absorbed (light troops with guns kneel when standing still: 30%), melee power x0.75',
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

// Lane E stat card opts for a live unit (shared by panel build + diff).
function statCardOptsFor(u: Unit): StatCardOpts {
  const ids = G.scenario.factionIds ?? FACTION_IDS[G.scenario.id];
  const fac = ids ? FACTION_TRAITS[u.side === 'a' ? ids.a : ids.b] : null;
  return {
    name: u.name,
    factionLabel: u.side === 'a' ? G.scenario.factionA : G.scenario.factionB,
    factionTraits: fac?.traits, mods: traitMods(u.side), points: ARMY_UNITS[u.defKey]?.cost,
    live: {
      menAlive: aliveMen(u), menInitial: u.initial, morale: u.morale,
      fatigue: u.fatigue, kills: u.kills, casualties: u.casualties,
      ammo: (u.def.missile || u.def.artillery) ? u.ammo : undefined,
      ammoMax: (u.def.missile || u.def.artillery) ? maxAmmo(u) : undefined,
      formation: u.formation, state: u.state,
    },
  };
}

function diffSelPanel(panel: HTMLElement, u: Unit, extra: string) {
  // Toggle labels read the WHOLE selection, not selected[0]: a mixed
  // pick (ranged + guns/melee, or ranged in different stances) must
  // say MIXED with counts instead of showing the first unit's state.
  const sel = G.selected.length ? G.selected : [u];
  const meleeSum = meleeModeSummary(sel);
  const fireSum = fireAtWillSummary(sel);
  const alive = aliveMen(u);
  const w = u.def.missile ? WEAPONS[u.def.missile] : null;
  const art = u.def.artillery ? ARTILLERY[u.def.artillery] : null;
  const read = moraleRead(u);
  const q = (k: string) => panel.querySelector(`[data-ss="${k}"]`);
  setNodeText(panel.querySelector('#selName'), sel.length > 1
    ? `${sel.length} units selected` : u.name + extra);
  const agg = aggregateSelection(sel.map(x => ({ name: x.name,
    alive: aliveMen(x), initial: x.initial, morale: x.morale,
    fatigue: x.fatigue, kills: x.kills, casualties: x.casualties,
    state: x.state, arm: trayBucket(x.def) })));
  setNodeText(q('aggregate'), selectionAggregateText(agg));
  setNodeText(q('men'), sel.length > 1
    ? `${agg.alive}/${agg.initial}` : `${alive}/${u.initial}`);
  setNodeText(q('morale'), String(sel.length > 1
    ? agg.morale : Math.round(u.morale)));
  setNodeText(q('moraleWord'), moraleWord(u));
  setNodeText(q('state'), unitStateWord(u));
  setNodeText(q('behavior'), behaviorLine(u));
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
    `${u.side==='a'?G.scenario.factionA:G.scenario.factionB}` +
    ` \u00b7 ${u.order === 'idle' ? 'holding position'
      : u.order === 'move' ? 'on the march'
      : u.order === 'attack' ? 'advancing to engage'
      : u.order === 'melee' ? 'closing to fight hand to hand' : u.order}` +
    `${u.target ? ' \u2192 ' + u.target.name : ''}` +
    ` \u00b7 kills ${u.kills} / lost ${u.casualties}`);
  setNodeText(q('fatigue'), String(Math.round(u.fatigue)));
  setNodeText(q('formation'), formationLabel(u.formation));
  const cs = peekCommandState(u);
  const fireTarget = cs?.fireTargetId != null
    ? G.units.find(e => e.id === cs.fireTargetId) : null;
  const batterF = cs?.batterFeature != null
    ? G.features[cs.batterFeature] : null;
  const targetRead = batterF && !batterF.destroyed
    ? ` \u00b7 battering the ${batterF.def.kind === 'gate' ? 'gate' : 'wall section'} (${Math.max(0, Math.round(batterF.hp / batterF.maxHp * 100))}% standing)`
    : cs?.holdReason
    ? ` \u00b7 holding fire - ${cs.holdReason}`
    : fireTarget && u.ammo > 0
      ? ` \u00b7 shooting at ${fireTarget.name}${cs?.orderedTargetId === fireTarget.id ? ' (ordered, held)' : ''}`
      : '';
  const ammoRead = cs?.ammoMode === 'resupply'
    ? ` \u00b7 resupplying at ${cs.wagonLabel.toLowerCase()}`
    : cs?.ammoMode === 'withdraw' ? ' \u00b7 withdrawing dry' : '';
  if (w) setNodeText(q('weapon'),
    `${w.name}: range ${w.range}m \u00b7 ammo ${Math.ceil(u.ammo)}/${maxAmmo(u)} volleys \u00b7 ${u.fireDrill} fire${targetRead}${ammoRead}`);
  if (art) setNodeText(q('artillery'),
    `${art.name}: range ${art.range}m \u00b7 ammo ${Math.floor(u.ammo)}/${maxAmmo(u)}${targetRead}${ammoRead}`);
  // General radius read: his own tooltip line, or where this unit
  // stands relative to his radius (same numbers morale.ts uses).
  {
    const gen = generalOf(u.side);
    const radius = Math.round(generalRadius(traitMods(u.side).auraRadius || 1,
      gen?.state === 'routing'));
    setNodeText(q('general'), u.def.general
      ? (u.generalDead
        ? `General fallen: -${GENERAL_DEATH_TARGET_PENALTY} morale ongoing, no rally bonus.`
        : `Rally radius ${radius}m: +${GENERAL_MORALE_BONUS} morale inside, routers rally in ~${RALLY_SECONDS_NEAR_GENERAL}s at morale ${RALLY_MORALE_NEAR_GENERAL}+ (vs ${RALLY_SECONDS_ALONE}s alone). If he falls: -16 nearby, -6 far off.`)
      : !gen ? ''
      : gen.generalDead
        ? `General fallen (-${GENERAL_DEATH_TARGET_PENALTY} morale, no rally bonus).`
        : gen.state === 'routing'
          ? `General routing: rally radius halved to ${radius}m, no rally bonus.`
          : Math.hypot(gen.x - u.x, gen.z - u.z) < radius
            ? `Inside the general's radius (${Math.round(Math.hypot(gen.x - u.x, gen.z - u.z))}/${radius}m, +${GENERAL_MORALE_BONUS} morale).`
            : `Outside the general's radius (${Math.round(Math.hypot(gen.x - u.x, gen.z - u.z))}/${radius}m).`);
  }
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
  const gen = generalOf(u.side);
  const rally = u.state === 'routing' ? rallyRead({
    shattered: u.shattered, routForS: G.battleTime - u.routSince,
    morale: u.morale, enemyNear: !!nearestEnemy(u, 78),
    generalNear: !!gen && gen !== u && !gen.generalDead
      && gen.state !== 'routing'
      && Math.hypot(gen.x-u.x, gen.z-u.z)
        < generalRadius(traitMods(u.side).auraRadius || 1) }) : null;
  const lp = lastPathFor(u);
  const orderRead = u.order === 'move' && u.waypoint
    ? ` \u00b7 order: moving, ${Math.round(Math.hypot(u.waypoint.x-u.x, u.waypoint.z-u.z))}m to go`
      + (lp?.result.reason && lp.result.reason !== 'routing'
          ? ` (${lp.result.reason})` : '')
      + (u.destFacing !== null
          ? `, facing ${Math.round(((u.destFacing*180/Math.PI)%360+360)%360)}\u00b0` : '')
    : (u.order === 'attack' || u.order === 'melee') && u.target
      ? ` \u00b7 order: ${u.order === 'melee' ? 'charging' : 'attacking'} ${u.target.name}`
      : '';
  setNodeText(q('factors'),
    `Morale factors: losses ${Math.round((1-alive/Math.max(1,u.initial))*100)}% \u00b7 fatigue ${Math.round(u.fatigue)}` +
    (u.engaged ? ' \u00b7 in melee' : '') +
    (read && read.inCombat
      ? ` \u00b7 exchange +${read.exchange.kills}/-${read.exchange.cas} (${EXCHANGE_WINDOW}s)` : '') +
    (rally ? ` \u00b7 ${rally.text}` : '') + orderRead);
  // Selection stance line (always in the stats skeleton): what the
  // toggle will touch and what it excludes, before any click.
  setNodeText(q('mode'),
    meleeSum.state === 'none'
      ? (sel.some(x => x.def.artillery)
          ? 'Melee mode: n/a - artillery has no melee mode (guns keep firing; M does not affect them)'
          : 'Melee mode: n/a - melee troops already close to fight')
      : `${meleeModeLabel(meleeSum)}${meleeSum.state === 'on' || meleeSum.state === 'mixed'
            ? ' - no fire at will while ON' : ' - attack orders stop in range and shoot'}` +
        (meleeSum.excluded
          ? ` \u00b7 ${countNoun(meleeSum.excluded, 'selected unit')} unaffected (artillery/melee troops)` : ''));
  // Compact icon toggles: short visible label, full unambiguous
  // wording in aria-label (title/data-tip carries the explanation).
  const setBtn = (act: string, label: string, on: boolean, mixed = false,
                  aria = label) => {
    const b = panel.querySelector(`button[data-act="${act}"]`) as HTMLElement | null;
    if (b) { if (b.textContent !== label) b.textContent = label;
      if (b.getAttribute('aria-label') !== aria) b.setAttribute('aria-label', aria);
      b.classList.toggle('on', on); b.classList.toggle('mixed', mixed); }
  };
  setBtn('run', u.run ? '\u00bb Run' : '\u00bb Walk', u.run, false,
    u.run ? 'Run: ON (default)' : 'Run: OFF (walk)');
  setBtn('meleemode', meleeSum.state === 'none' ? '\u2694 Melee n/a'
      : meleeSum.state === 'mixed' ? `\u2694 Melee ${meleeSum.on}/${meleeSum.eligible}`
      : meleeSum.state === 'on' ? '\u2694 Melee ON' : '\u2694 Melee OFF',
    meleeSum.state === 'on', meleeSum.state === 'mixed',
    meleeSum.state === 'none'
      ? (sel.some(x => x.def.artillery) ? '\u2694 Melee mode: n/a (artillery)'
                                        : '\u2694 Melee mode: n/a (melee troops)')
      : meleeModeLabel(meleeSum));
  if (fireSum.eligible)
    setBtn('fire', fireSum.state === 'mixed'
        ? `\u25ce Fire ${fireSum.on}/${fireSum.eligible}`
        : fireSum.state === 'on' ? '\u25ce Fire ON' : '\u25ce Hold fire',
      fireSum.state === 'on', fireSum.state === 'mixed',
      fireAtWillLabel(fireSum));
  const skirmishSum = toggleSummary(sel, isMeleeModeEligible, x => x.autoRetreat);
  if (skirmishSum.eligible)
    setBtn('skirmish', skirmishSum.state === 'mixed'
        ? `\u21a9 Retreat ${skirmishSum.on}/${skirmishSum.eligible}`
        : skirmishSum.state === 'on' ? '\u21a9 Retreat ON' : '\u21a9 Retreat OFF',
      skirmishSum.state === 'on', skirmishSum.state === 'mixed',
      skirmishSum.state === 'mixed'
        ? `Auto-retreat: MIXED (${skirmishSum.on}/${skirmishSum.eligible} on)`
        : skirmishSum.state === 'on' ? 'Auto-retreat: ON' : 'Auto-retreat: OFF');
  const drillSum = toggleSummary(sel,
    x => isMeleeModeEligible(x) && WEAPONS[x.def.missile!].smoke > 0,
    x => x.fireDrill === 'platoon');
  if (drillSum.eligible)
    setBtn('drill', drillSum.state === 'mixed'
        ? `\u224b Drill ${drillSum.on}/${drillSum.eligible}`
        : drillSum.state === 'on' ? '\u224b Platoon' : '\u224b Volley',
      drillSum.state === 'on', drillSum.state === 'mixed',
      drillSum.state === 'mixed'
        ? `Fire drill: MIXED (${drillSum.on}/${drillSum.eligible} platoon)`
        : drillSum.state === 'on' ? 'Platoon fire' : 'Volley fire');
  const ammoSum = toggleSummary(sel,
    x => !!x.def.artillery && !!ARTILLERY[x.def.artillery].canisterRange,
    x => x.artilleryMode === 'canister');
  if (ammoSum.eligible)
    setBtn('ammo', ammoSum.state === 'mixed'
        ? `\u25cf Ammo ${ammoSum.on}/${ammoSum.eligible}`
        : ammoSum.state === 'on' ? '\u25cf Canister' : '\u25cf Round',
      ammoSum.state === 'on', ammoSum.state === 'mixed',
      ammoSum.state === 'mixed'
        ? `Ammo: MIXED (${ammoSum.on}/${ammoSum.eligible} canister)`
        : ammoSum.state === 'on' ? 'Canister' : 'Round shot');
  setBtn('stance', stanceOf(u)==='chase' ? '➤ Chase' : '◆ Guard',
    stanceOf(u)==='chase', false,
    stanceOf(u)==='chase' ? 'Stance: Chase' : 'Stance: Guard');
  const formSel = panel.querySelector('#formSelect') as HTMLSelectElement | null;
  if (formSel && document.activeElement !== formSel && formSel.value !== u.formation)
    formSel.value = u.formation;
  if (G.selExpanded) updateStatCardLive(panel, u.defKey, statCardOptsFor(u));
  else updateCompactLive(panel, u.defKey, statCardOptsFor(u), unitStateWord(u), extra);
}

export function updateSelPanel() {
  const panel = $('selPanel');
  // A selected unit that escapes leaves the map (#70): drop it from
  // the selection so its panel, markers and rings go with it.
  if (G.selected.some(x => x.state === 'escaped')) {
    G.selected = G.selected.filter(x => x.state !== 'escaped');
    G.selSig = '';
    const cb = document.getElementById('clearSelBtn');
    if (cb) cb.classList.toggle('hidden', G.selected.length === 0);
  }
  const u = G.selected[0];
  panel.classList.toggle('expanded', G.selExpanded);
  if (!u || G.phase !== 'battle') { panel.classList.add('hidden'); panel.classList.remove('sc-open', 'sc-panel'); G.selSig = ''; G.panelStructSig = ''; return; }
  const w = u.def.missile ? WEAPONS[u.def.missile] : null;
  const art = u.def.artillery ? ARTILLERY[u.def.artillery] : null;
  const extra = G.selected.length > 1 ? ` +${G.selected.length-1} more selected` : '';
  // Controls follow the whole selection, not selected[0]: picking a
  // gun or a melee unit first must not hide the ranged controls for
  // the line/grenadiers/archers picked with it (lane G finding).
  const sel = G.selected;
  const meleeSum = meleeModeSummary(sel);
  const fireSum = fireAtWillSummary(sel);
  const anyArtillery = sel.some(x => x.def.artillery);
  const anyCanister = sel.some(x => x.def.artillery &&
    ARTILLERY[x.def.artillery].canisterRange);
  const anySmoke = sel.some(x => isMeleeModeEligible(x) &&
    WEAPONS[x.def.missile!].smoke > 0);
  // Inspect-only: watching AI vs AI, or a unit that is not yours.
  // Panel shows stats/plan and (while watching) take-control; it
  // never renders order controls or the formation dropdown.
  const inspectOnly = G.aiVsAi || u.side !== G.playerSide;
  const cavNear = G.units.some(e => e.side !== u.side && e.def.mounted && e.state !== 'routing' &&
    Math.hypot(e.x-u.x, e.z-u.z) < 95);
  // Fixed geometry: the cavalry hint rides the label tooltip, never
  // the label text - appending it widened the label, shrank the
  // dropdown, and (via structSig) rebuilt the panel mid-press.
  const formHint = cavNear && u.def.formations.includes('square') && u.formation !== 'square'
    ? 'Cavalry near - consider square' : 'Formation (manual; never changes on its own)';
  // Structure signature: only rebuild the DOM when the set of controls
  // changes. Stats/labels update in place below, so a finger resting on a
  // button or the formation dropdown is never orphaned mid-press (the old
  // code rebuilt innerHTML whenever morale/state changed).
  const ammoLow = (w || art) && u.ammo <= Math.max(2, maxAmmo(u) * .25);
  const wagon = (w || art) ? ownWagon(u) : null;
  const structSig = [G.selected.map(x=>x.id).join(','), G.selExpanded?1:0,
    u.def.formations.join('/'), u.formation, w?1:0, art?.canisterRange?1:0, u.def.mounted?1:0, G.scenario.id,
    meleeSum.eligible, fireSum.eligible, anyArtillery?1:0, anyCanister?1:0,
    anySmoke?1:0,
    inspectOnly?'inspect':'orders', G.aiVsAi?'ai':'',
    ammoLow ? 'ammolow' : '', wagon ? wagon.label : 'nowagon',
    peekCommandState(u)?.ammoMode || ''].join('|');
  // Stats skeleton: fixed data-ss spans filled by diffSelPanel.
  // Rebuilt only with the panel structure (selection/expand/controls),
  // never per tick.
  const readLine = `<div><span data-ss="readMain" class="morale-read"></span><span data-ss="readCombat" class="morale-read"></span></div>`;
  // Compact panel: header + bars + stat grid ONLY (stat-card.ts).
  // The read/behaviour/mode/ground text wall lives in Details
  // (expanded) - never duplicated in compact, where the tray card
  // already carries the morale/activity read.
  const statsSkeleton = G.selExpanded ? `
      <div data-ss="aggregate" class="sel-aggregate"></div>
      <div data-sc-slot></div>
      <div class="sc-details"><h4>Details</h4>
      ${readLine}
      <div data-ss="behavior"></div>
      ${w ? '<div data-ss="weapon"></div>' : ''}
      ${art ? '<div data-ss="artillery"></div>' : ''}
      <div data-ss="mode"></div>
      <div data-ss="general"></div>
      <div data-ss="ground"></div>
      <div data-ss="factors"></div>
      ${inspectOnly ? '<div data-ss="aiPlan"></div>' : ''}
      </div>`
    : `<div data-ss="aggregate" class="sel-aggregate"></div><div data-sc-slot></div>`;
  if (structSig === G.panelStructSig && !panel.classList.contains('hidden')) {
    diffSelPanel(panel, u, extra);
    return;
  }
  G.panelStructSig = structSig;
  G.panelBuilds++;
  panel.classList.remove('hidden');
  // Orders grouped Move / Fire / Formation (+ Special when a
  // scenario grants one): icon toggles, full wording in aria-label
  // and data-tip. data-act values unchanged for handleOrderButton.
  const grp = { move: '', fire: '', form: '', special: '' };
  const btn = (id:string,label:string,tip:string,on=false,dis=false,aria=label) =>
    `<button class="obtn ${on?'on':''}" data-act="${id}" title="${tip}" aria-label="${aria}" ${dis?'disabled':''}>${label}</button>`;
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
    if (G.aiVsAi) grp.special += btn('takecontrol',
      `Take control: ${u.side==='a'?G.scenario.factionA:G.scenario.factionB}`,
      'Stop the AI for this side and command it yourself from here. Current orders stand until you countermand them');
  } else {
  grp.move += btn('run', u.run?'\u00bb Run':'\u00bb Walk', runTip, u.run, false, u.run?'Run: ON (default)':'Run: OFF (walk)');
  grp.move += btn('halt', '\u25a0 Halt', 'Halt and face the nearest enemy');
  // Melee mode button is ALWAYS present so its absence never reads
  // as a bug: with no ranged unit selected it explains itself (and
  // clicking / pressing M toasts the same, changing nothing).
  if (meleeSum.eligible) grp.fire += btn('meleemode', meleeSum.state==='mixed'?`\u2694 Melee ${meleeSum.on}/${meleeSum.eligible}`:meleeSum.state==='on'?'\u2694 Melee ON':'\u2694 Melee OFF',
    `Melee mode (M) for the ${countNoun(meleeSum.eligible, 'ranged unit')} selected` +
    (meleeSum.excluded ? `; ${countNoun(meleeSum.excluded, 'artillery/melee unit')} ${meleeSum.excluded === 1 ? 'is' : 'are'} unaffected` : '') +
    `. ON: no fire at will in any order (idle, moving or attacking) and attack orders close to bayonet/melee instead of stopping to shoot. OFF (fire mode): attack orders advance into range and shoot, fire at will resumes. ` +
    (meleeSum.state === 'mixed' ? 'Mixed selection: next toggle turns melee mode ON for all ranged units, then OFF. ' : '') +
    'Dragoons start ON; every other ranged unit starts OFF', meleeSum.state === 'on', false, meleeModeLabel(meleeSum));
  else grp.fire += btn('meleemode', '\u2694 Melee n/a',
    anyArtillery
      ? 'Artillery has no melee mode: guns never charge and M does not affect them. Use Fire at will / Hold fire (H) and Round shot / Canister (C); pick ranged troops (line, grenadiers, rifles, Janissaries, archers, dragoons) for melee mode'
      : 'Melee troops have no melee mode: they already close to fight on an attack order. Melee mode (M) is the ranged-troop stance (line, grenadiers, rifles, Janissaries, archers, dragoons): stop shooting and close with the bayonet', false, false, anyArtillery ? '\u2694 Melee mode: n/a (artillery)' : '\u2694 Melee mode: n/a (melee troops)');
  if (fireSum.eligible) grp.fire += btn('fire', fireSum.state==='mixed'?`\u25ce Fire ${fireSum.on}/${fireSum.eligible}`:fireSum.state==='on'?'\u25ce Fire ON':'\u25ce Hold fire',
    `Fire at will is ON by default (H toggles hold fire) for the ${countNoun(fireSum.eligible, 'shooting unit')} selected. ${w ? `${w.name}: range ${w.range}m, reload ${w.reload}s. ` : ''}Volleys hold to effective range automatically; holding fire for point-blank can break a charge. Ranged units in melee mode do not fire even with fire at will ON - turn melee mode OFF (M) and they resume`, fireSum.state === 'on', false, fireAtWillLabel(fireSum));
  if (meleeSum.eligible) grp.fire += btn('skirmish', '\u21a9 Retreat ON',
    'Skirmisher auto-retreat: loose missile troops fall back from melee threat. Applies to the ranged units selected', false, false, 'Auto-retreat');
  if (anySmoke) grp.fire += btn('drill', '\u224b Volley',
    'Fire drill: Volley = 68% of men every ~26s. Platoon = half the shooters every ~9s, steady ripple, less shock. Applies to the gunpowder ranged units selected', false, false, 'Fire drill: Volley / Platoon');
  // Stance toggle (default behavior): pure melee units get it in the
  // compact row; missile units in the expanded row (governs melee
  // mode). Artillery has no stance (traverse + manual ammo instead).
  if (!art) grp.form += btn('stance', stanceOf(u)==='chase' ? '➤ Chase' : '◆ Guard',
    w ? 'Stance for melee mode: Guard (default) holds ground and faces flank threats; Chase auto-attacks the nearest enemy within 72m when idle'
      : 'Guard (default): hold this ground, face flank threats, fight contact, no pursuit. Chase: idle unit auto-attacks the nearest enemy within 72m and pursues routers. Explicit orders always win',
    stanceOf(u)==='chase', false, stanceOf(u)==='chase' ? 'Stance: Chase' : 'Stance: Guard');
  // Ammunition choices, contextual when low/dry (manual for the
  // player; the AI makes the same choice itself - command.ts).
  if ((w || art) && ammoLow) {
    grp.fire += btn('resupply',
      wagon ? '\u21ba Resupply' : '\u21ba No wagons',
      wagon
        ? `Fall back to ${wagon.label.toLowerCase()} (${Math.round(wagon.dist)}m) and refill to ${maxAmmo(u)} volleys over time beside the wagons. Halt or a fresh order cancels`
        : 'No intact wagons or baggage of yours on this field: fight in melee or withdraw instead',
      peekCommandState(u)?.ammoMode === 'resupply', !wagon, wagon ? `Resupply: ${wagon.label}` : 'Resupply: no wagons');
    grp.fire += btn('ammomelee', '\u2694 Fight',
      'Close with sidearms (bayonets, hatchets, swords) instead of shooting dry', false, false, 'Fight in melee');
    grp.fire += btn('ammowithdraw', '\u21a9 Withdraw',
      'Fall back on the general in good order; rally radius steadies them there',
      peekCommandState(u)?.ammoMode === 'withdraw', false, 'Withdraw dry');
  }
  // no Charge button: attack order auto-charges at proper distance
  // formation is a manual dropdown (Ian decision), never auto-changed
  const playerFs = playerFormations(u);
  formSelect = playerFs.length > 1
    ? `<label class="form-dd" title="${formHint}"><span>Formation</span><select id="formSelect" aria-label="Formation">` +
      playerFs.map(f => {
        // Light foot with guns kneel standing still in loose order (30%),
        // everyone else in loose order gets the plain 22%.
        const looseShort = isLightGunFoot(u)
          ? '95% fire, 30% cover if still'
          : u.def.missile ? '95% fire, 22% missile cover' : '22% missile cover, melee x0.75';
        const short: Record<string,string> = u.def.missile
          ? { line:'68% fire', column:'+12% march, 40% fire',
          loose:looseShort, square:'anti-cavalry, 34% fire',
          schiltron:'anti-cavalry, slow', shieldwall:'50% missile cover, slow',
          testudo:'78% missile cover, slow', wedge:'charge x1.3' }
          : { line:'full frontage', column:'+12% march speed',
          loose:looseShort, square:'anti-cavalry ring',
          schiltron:'anti-cavalry, slow', shieldwall:'50% missile cover, slow',
          testudo:'78% missile cover, slow', wedge:'charge x1.3' };
        return `<option value="${f}" ${f===u.formation?'selected':''}>${formationLabel(f)} - ${short[f] || ''}</option>`;
      }).join('') +
      `</select></label>`
    : '';
  if (anyCanister) {
    const canisterRange = Math.max(...sel.filter(x => x.def.artillery)
      .map(x => ARTILLERY[x.def.artillery!].canisterRange || 0));
    grp.fire += btn('ammo', '\u25cf Round',
      `Switch ammunition (C) for the artillery selected. Round shot bounces through ranks at range; canister is a giant shotgun under ${canisterRange}m`, false, false, 'Ammo: Round shot / Canister');
  }
  if (G.scenario.id==='posada' && G.playerSide==='a' && G.features.some(f=>f.def.tag==='rocks'&&!f.destroyed))
    grp.special += btn('rocks', '\u25b2 Rocks!', 'Drop rockfalls and logs into the pass now, wherever the column is');
  if (G.scenario.id==='vaslui' && G.playerSide==='a')
    grp.special += btn('decoy', '\u266a Decoys', 'Trumpets and drums in the fog draw the Ottomans toward your chosen ground');
  // Withdraw direction comes from the objective + side (objectives.ts
  // withdrawPlan), per selected unit: Targoviste main force north
  // through the raid exit, Gales south the way he entered, defenders
  // and the Calugareni Ottomans toward their own rear. Mixed picks
  // read 'Withdraw home' because each unit retires its own way.
  {
    const plans = sel.map(x => withdrawPlan(G.scenario.objective, x.side, x.tag));
    if (plans.some(p => p)) {
      const dirs = new Set(plans.filter(p => p).map(p => p!.dirZ));
      const label = dirs.size === 1
        ? plans.find(p => p)!.label : 'Withdraw home';
      grp.special += btn('withdraw', label,
        'Order selected units to retire in good order toward home, each by its own exit');
    }
  }
  }
  const orderGroup = (label: string, inner: string) => inner
    ? `<div class="sc-order-group"><span class="sc-order-label">${label}</span><div class="sc-order-btns">${inner}</div></div>` : '';
  const ordersHTML = inspectOnly
    ? orderGroup('Special', grp.special)
    : orderGroup('Move', grp.move) + orderGroup('Fire', grp.fire) +
      orderGroup('Formation', `<div class="form-wrap">${formSelect}</div>` + grp.form) +
      orderGroup('Special', grp.special);
  panel.innerHTML = `
    <button id="selClose" data-act="deselect" aria-label="Deselect unit" title="Deselect (Esc)">&#10005;</button>
    <div id="selName">${u.name}${extra}</div>
    <div id="selStats">${statsSkeleton}</div>
    <div class="sc-orders" id="orderBtns">${ordersHTML}
      <div class="sc-order-group"><span class="sc-order-label">Details</span>
      <div class="sc-order-btns"><button class="obtn" data-act="${G.selExpanded?'collapse':'expand'}" aria-label="${G.selExpanded?'Less detail':'More: full stat card and details'}" title="${G.selExpanded?'Compact panel':'Full unit stat card and details'}">\u24d8 ${G.selExpanded?'Less':'More'}</button></div></div>
    </div>`;
  panel.querySelectorAll('button[data-act]').forEach(b => {
    b.addEventListener('click', () => handleOrderButton((b as HTMLElement).dataset.act!));
  });
  const formSel = panel.querySelector('#formSelect') as HTMLSelectElement | null;
  if (formSel) formSel.addEventListener('change', () => {
    for (const uu of G.selected) setFormation(uu, formSel.value as any);
    formSel.blur();
    updateSelPanel();
  });
  // Lane E: compact header/grid, or full stat card + Details (More).
  ensureStatCardStyles();
  panel.classList.add('sc-panel');
  panel.classList.toggle('sc-open', G.selExpanded);
  {
    const slot = panel.querySelector('[data-sc-slot]');
    const model = statCardModel(u.defKey,
      { ...statCardOptsFor(u), name: u.name + extra });
    if (slot && model) {
      slot.innerHTML = G.selExpanded ? statCardHTML(model)
        : compactStatHTML(model, unitStateWord(u));
      bindStatCardTips(slot);
    }
  }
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
      const fs = playerFormations(u).filter(f => f !== 'column');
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
    // Scoped to shooting units (ranged + artillery); mixed first
    // unifies ON. Melee troops' fireAtWill flag is never touched.
    const sum = fireAtWillSummary(list);
    if (!sum.eligible) {
      toast('Hold fire (H) applies to ranged troops and artillery - none selected.', 'bad');
    } else {
      const v = sum.next;
      for (const u of list) if (isFireAtWillEligible(u)) u.fireAtWill = v;
      toast(v ? `Fire at will ON for ${countNoun(sum.eligible, 'shooting unit')}. Ranged units in melee mode still hold until melee mode is OFF (M).`
              : `Hold fire: ${countNoun(sum.eligible, 'shooting unit')} ${sum.eligible === 1 ? 'saves' : 'save'} it for point-blank.`);
    }
  }
  else if (act === 'skirmish') {
    const sum = toggleSummary(list, isMeleeModeEligible, u => u.autoRetreat);
    if (!sum.eligible) toast('Auto-retreat applies to ranged troops - none selected.', 'bad');
    else {
      const v = sum.next;
      for (const u of list) if (isMeleeModeEligible(u)) u.autoRetreat = v;
      toast(v ? `Skirmisher auto-retreat ON (${countNoun(sum.eligible, 'ranged unit')}).`
              : `Skirmisher auto-retreat OFF (${countNoun(sum.eligible, 'ranged unit')}): ${sum.eligible === 1 ? 'it' : 'they'} will stand.`);
    }
  }
  else if (act === 'stance') {
    const v = stanceOf(list[0]) === 'guard' ? 'chase' : 'guard';
    list.forEach(u => { if (stanceOf(u) !== v) toggleStance(u); });
    toast(v === 'chase'
      ? 'Chase stance: idle units auto-attack enemies within 72m and pursue routers.'
      : 'Guard stance: hold ground, face flank threats, no pursuit without orders.');
    G.selSig=''; updateSelPanel();
  }
  else if (act === 'drill') {
    const eligible = (u: Unit) => isMeleeModeEligible(u) && WEAPONS[u.def.missile!].smoke > 0;
    const sum = toggleSummary(list, eligible, u => u.fireDrill === 'platoon');
    if (!sum.eligible) toast('Fire drill applies to gunpowder ranged troops - none selected.', 'bad');
    else {
      const v = sum.next ? 'platoon' : 'volley';
      for (const u of list) if (eligible(u)) u.fireDrill = v;
      toast(v === 'platoon' ? `Platoon fire (${countUnits(sum.eligible)}): steady ripple, half the men every ~9s.`
                            : `Volley fire (${countUnits(sum.eligible)}): full crash every ~26s.`);
    }
  }
  else if (act === 'meleemode') {
    // Only ranged units toggle. Artillery/melee troops in the pick
    // keep their stance, orders and fire exactly as they were; with
    // no ranged unit selected, M explains itself and changes nothing
    // (it used to flag guns and turn their attack into a charge).
    const sum = meleeModeSummary(list);
    if (!sum.eligible) {
      toast(list.some(u => u.def.artillery)
        ? 'Artillery has no melee mode: guns never charge and M does not affect them. Use Hold fire (H) / Canister (C), or pick ranged troops for melee mode.'
        : 'Melee troops have no melee mode: they already close to fight. M is for ranged troops (line, grenadiers, rifles, Janissaries, archers, dragoons).', 'bad');
    } else {
      const v = sum.next; // mixed -> all ON first, all ON -> OFF
      for (const u of list) {
        if (!isMeleeModeEligible(u)) continue;
        u.meleeMode = v;
        // Retarget a live attack order at once: ON closes to bayonet
        // instead of stopping in range to shoot; OFF stops in range
        // and fire-at-will resumes (reload kept ticking while ON).
        if (u.target && (u.order === 'attack' || u.order === 'melee'))
          u.order = v ? 'melee' : 'attack';
      }
      const excluded = sum.excluded
        ? ` ${countNoun(sum.excluded, 'artillery/melee unit')} unaffected.` : '';
      toast(v ? `Melee mode ON for ${countNoun(sum.eligible, 'ranged unit')}: no fire at will while ON; attack orders close to bayonet/melee, no stopping to fire.${excluded}`
              : `Melee mode OFF (fire mode) for ${countNoun(sum.eligible, 'ranged unit')}: fire at will resumes; attack orders advance into range and shoot.${excluded}`);
    }
    updateSelPanel();
  }
  else if (act === 'melee') {
    // V = charge nearest: ranged troops enter melee mode and close,
    // melee troops charge as always, artillery is excluded and
    // explained - guns are never ordered into a melee charge.
    let any = false, guns = 0;
    for (const u of list) {
      if (u.def.artillery) { guns++; continue; }
      if (isMeleeModeEligible(u)) u.meleeMode = true;
      const e = nearestEnemy(u, 900, false);
      if (e && orderAttack(u, e, true)) any = true;
    }
    if (any) { toast(guns ? `Charge! ${countNoun(guns, 'artillery unit')} excluded - guns do not charge.` : 'Charge!');
      G.audio.drum('charge'); }
    else if (guns) toast('Artillery cannot charge: guns have no melee mode. Order them to attack and they advance into gun range and shoot.', 'bad');
    updateSelPanel();
  }
  else if (act.startsWith('form:')) {
    const f = act.slice(5);
    let any = false;
    for (const u of list) if (f !== 'column' && u.def.formations.includes(f)) { setFormation(u, f); any = true; }
    toast(any ? `Forming ${formationLabel(f).toLowerCase()}. ${formationTip(list[0],f)}` :
      `${list[0].name} cannot form ${formationLabel(f).toLowerCase()}.`, any?'':'bad');
  }
  else if (act === 'ammo') {
    const eligible = (u: Unit) => !!u.def.artillery &&
      !!ARTILLERY[u.def.artillery].canisterRange;
    const sum = toggleSummary(list, eligible, u => u.artilleryMode === 'canister');
    if (!sum.eligible) toast('Canister (C) applies to artillery with canister shot - none selected.', 'bad');
    else {
      const v = sum.next ? 'canister' : 'round';
      for (const u of list) if (eligible(u)) u.artilleryMode = v;
      toast(v === 'canister' ? `Canister loaded (${countNoun(sum.eligible, 'gun unit')}). Wait until they are close.`
                             : `Round shot loaded (${countNoun(sum.eligible, 'gun unit')}).`);
    }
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
  else if (act === 'resupply') {
    let any = false;
    for (const u of list) {
      if (!u.def.missile && !u.def.artillery) continue;
      const wagon = ownWagon(u);
      if (!wagon) continue;
      const stand = wagonStandPoint(u, wagon);
      orderMove(u, stand.x, stand.z, null, 0, true);
      const cs = commandState(u);
      cs.ammoMode = 'resupply'; cs.ammoModeSince = G.battleTime;
      cs.wagonX = wagon.x; cs.wagonZ = wagon.z; cs.wagonLabel = wagon.label;
      cs.resupplyAnnounced = false;
      u.run = true; any = true;
    }
    toast(any ? 'Back to the wagons to resupply. They refill beside the park; keep the enemy off them.'
              : 'No intact wagons of yours on this field.', any ? '' : 'bad');
    G.selSig=''; updateSelPanel();
  }
  else if (act === 'ammomelee') {
    let any = false;
    for (const u of list) {
      // Guns never charge and melee troops already fight hand to
      // hand: only ranged troops take melee mode (lane G boundary).
      if (!isMeleeModeEligible(u)) continue;
      u.meleeMode = true;
      const e = nearestEnemy(u, 900, false);
      if (e && orderAttack(u, e, true)) { u.run = true; any = true; }
    }
    toast(any ? 'Sidearms out - fight in melee.' : 'No enemy to close with.', any ? '' : 'bad');
  }
  else if (act === 'ammowithdraw') {
    for (const u of list) {
      if (!u.def.missile && !u.def.artillery) continue;
      const gen = generalOf(u.side);
      const foe = nearestEnemy(u, 900, false);
      const away = foe ? (Math.sign(u.z - foe.z) || 1) : (u.side === 'a' ? 1 : -1);
      const dest = gen && !gen.generalDead
        ? { x: gen.x + (u.id % 5 - 2) * 10, z: gen.z + away * 16 }
        : { x: u.x * .6, z: away * 148 };
      orderMove(u, dest.x, dest.z, null, 0, true);
      const cs = commandState(u);
      cs.ammoMode = 'withdraw'; cs.ammoModeSince = G.battleTime;
      u.run = true;
    }
    toast('Withdrawing dry on the general.');
    G.selSig=''; updateSelPanel();
  }
  else if (act === 'withdraw') {
    // Per-unit plan from objective + side + tag (withdrawPlan): the
    // old hardcoded z sent Targoviste raiders south through the camp
    // while the objective checks Vlad out north.
    // Deliberate walk despite run being the default: good order, not a rout.
    let ordered = 0;
    const dirs = new Set<number>();
    for (const u of list) {
      const p = withdrawPlan(G.scenario.objective, u.side, u.tag);
      if (!p) continue;
      const destX = p.destX === null ? u.x * .6 : u.x * .6 + p.destX * .4;
      orderMove(u, destX, p.destZ, p.dirZ < 0 ? 0 : Math.PI, 0, true);
      u.run = false; ordered++; dirs.add(p.dirZ);
    }
    toast(ordered
      ? `Withdrawing ${dirs.size === 1 ? (dirs.has(-1) ? 'north' : 'south') : 'home'} in good order. Keep the enemy off your backs.`
      : 'No withdrawal route is marked in this battle.', ordered ? '' : 'bad');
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
  // Woods features as well as woods zones: Deep Forest authors its woods
  // as feature strips with no zones (zones would change battle rules),
  // and its small map showed an open field. Same green as a woods zone;
  // maps with both just get it twice.
  g.fillStyle = 'rgba(46,74,40,.9)';
  for (const f of G.features) {
    if (f.destroyed || f.def.kind !== 'woods') continue;
    g.fillRect(mx(f.def.x-f.def.w/2), mz(f.def.z-f.def.d/2), f.def.w/460*W, f.def.d/340*H);
  }
  if (G.scenario.river) { g.strokeStyle = '#4a86a0'; g.lineWidth = 5; g.beginPath();
    for (const r of G.scenario.river) { g.moveTo(mx(r.x1),mz(r.z1)); g.lineTo(mx(r.x2),mz(r.z2)); } g.stroke(); }
  for (const f of G.features) {
    if (f.destroyed) continue;
    g.fillStyle = f.def.kind==='wall'||f.def.kind==='building' ? '#b8b0a0' :
      f.def.kind==='tent' ? '#d8cdb0' : f.def.kind==='trench'||f.def.kind==='redoubt'||f.def.kind==='earthwork'||f.def.kind==='gabion' ? '#7a6242' : f.def.kind==='cheval' ? '#a8845a' : 'rgba(0,0,0,0)';
    if (g.fillStyle !== 'rgba(0, 0, 0, 0)') g.fillRect(mx(f.def.x-f.def.w/2), mz(f.def.z-f.def.d/2), f.def.w/460*W, Math.max(2,f.def.d/340*H));
  }
  const o = G.scenario.objective;
  // No minimap ring on a raid: it would mark the sultan's tent among
  // the decoys (objectives.ts objectiveMarkerVisible).
  if (o.x!==undefined && o.z!==undefined && objectiveMarkerVisible(o)) {
    g.strokeStyle = '#ffd98a'; g.lineWidth = 2;
    g.beginPath(); g.arc(mx(o.x), mz(o.z), (o.r||24)/460*W, 0, 7); g.stroke();
  }
  for (const u of G.units) {
    if (u.state==='destroyed' || u.state==='escaped') continue;
    if (!unitVisible(u)) {
      // Last-known ghost: fading hollow square at the frozen position.
      const ghost = unitGhost(u);
      if (ghost) {
        g.globalAlpha = ghost.alpha;
        g.strokeStyle = sideColor(G.scenario, u.side); g.lineWidth = 1.4;
        g.strokeRect(mx(ghost.x)-3, mz(ghost.z)-3, 6, 6);
        g.globalAlpha = 1;
      }
      continue;
    }
    g.fillStyle = sideColor(G.scenario, u.side);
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
  // Against history (lane 3i): protagonist-side data, same text for
  // a player on either side and for neutral AI-vs-AI; label names
  // the actual winner. No history (custom/siege) = no row.
  const aftermath = againstHistory(HISTORY[G.scenario.id], G.winner,
    G.scenario.factionA, G.scenario.factionB);
  $('resTitle').textContent = G.aiVsAi ? `${G.winner==='a'?G.scenario.factionA:G.scenario.factionB} wins` :
    playerWon ? 'Victory' : 'Defeat';
  $('resSub').textContent = `${G.scenario.title}, ${G.scenario.year}. ${G.winReason}`;
  const resMine = obs.active ? sideStrength('a') : mine;
  const resFoe = obs.active ? sideStrength('b') : foe;
  const resMineInit = obs.active ? G.initialMen.a : G.initialMen[G.playerSide];
  const resFoeInit = obs.active ? G.initialMen.b : G.initialMen[G.playerSide==='a'?'b':'a'];
  const myCas = resMineInit - resMine.total;
  const foeCas = resFoeInit - resFoe.total;
  // Kills credited / losses / surviving regiments per side, from the
  // same per-unit counters the cards and panel read. Kills credited
  // need not equal enemy losses (rout, escape, uncredited fire).
  const mineSide: Side = obs.active ? 'a' : G.playerSide;
  const foeSide: Side = mineSide === 'a' ? 'b' : 'a';
  const sumOf = (side: Side) => sideResultSummary(G.units
    .filter(u => u.side === side)
    .map(u => ({ name: u.name, alive: aliveMen(u), initial: u.initial,
      kills: u.kills, casualties: u.casualties, state: u.state })));
  const mySum = sumOf(mineSide), foeSum = sumOf(foeSide);
  const myFaction = mineSide === 'a' ? G.scenario.factionA : G.scenario.factionB;
  const foeFaction = foeSide === 'a' ? G.scenario.factionA : G.scenario.factionB;
  const tp = turningPoint(obs.active && obs.events.length
    ? obs.events : resJournal.events);
  const consequence = consequenceText(mySum, myFaction);
  // Consequence ledger (lightweight chain): surviving regiments are
  // saved locally and surfaced on the menu; carrying their strength
  // into a next battle needs a battle-setup contract (proposal doc).
  try {
    localStorage.setItem('boe-consequence-ledger', JSON.stringify({
      scenario: G.scenario.id, title: G.scenario.title,
      year: G.scenario.year, faction: myFaction,
      won: obs.active ? G.winner === mineSide : playerWon,
      kills: mySum.kills, losses: myCas,
      surviving: mySum.surviving.map(u =>
        ({ name: u.name, alive: u.alive, initial: u.initial })),
      destroyed: mySum.destroyed,
      turningPoint: tp ? { t: tp.t, text: tp.text } : null,
      at: Date.now(),
    }));
  } catch { /* private mode: ledger is best-effort */ }
  $('resTable').innerHTML = `
    <tr><th></th><th>${obs.active ? G.scenario.factionA : `You (${G.playerSide==='a'?G.scenario.factionA:G.scenario.factionB})`}</th><th>${obs.active ? G.scenario.factionB : 'Enemy'}</th></tr>
    <tr><td>Men remaining</td><td>${resMine.total} / ${resMineInit}</td><td>${resFoe.total} / ${resFoeInit}</td></tr>
    <tr><td>Losses</td><td>${myCas}</td><td>${foeCas}</td></tr>
    <tr><td>Kills credited</td><td>${mySum.kills}</td><td>${foeSum.kills}</td></tr>
    <tr><td>Regiments surviving</td><td>${mySum.surviving.length} / ${mySum.regiments}</td><td>${foeSum.surviving.length} / ${foeSum.regiments}</td></tr>
    ${mySum.best ? `<tr><td>Deadliest regiment</td><td colspan="2">${escapeHtml(mySum.best)} - ${mySum.bestKills} kills${mySum.hardest ? ` \u00b7 hardest hit: ${escapeHtml(mySum.hardest)} (${mySum.hardestLosses} lost)` : ''}</td></tr>` : ''}
    ${tp ? `<tr><td>Turning point</td><td colspan="2" style="text-align:left;line-height:1.5"><b>${fmtTime(tp.t)}</b> - ${escapeHtml(tp.text)}</td></tr>` : ''}
    <tr><td>Aftermath ledger</td><td colspan="2" style="text-align:left;line-height:1.5">${escapeHtml(consequence)} <i>Saved on this device; see the menu.</i></td></tr>
    <tr><td>Enemy aftermath</td><td colspan="2" style="text-align:left;line-height:1.5">${escapeHtml(consequenceText(foeSum, foeFaction))}</td></tr>
    <tr><td>Battle time</td><td colspan="2">${fmtTime(G.battleTime)}</td></tr>
    <tr><td>Volleys / cannon shots / charges</td><td colspan="2">${countNoun(G.stats.shotsFired, 'man', 'men')} fired · ${countNoun(G.stats.cannonFired, 'cannon shot')} · ${countNoun(G.stats.charges, 'charge')}</td></tr>
    ${!G.aiVsAi && G.scenario.id!=='custom' ? `<tr><td>Rating</td><td colspan="2"><span class="stars" style="font-size:24px">${'★'.repeat(stars)}${'☆'.repeat(3-stars)}</span></td></tr>` : ''}
    ${aftermath ? `<tr><td colspan="3" style="text-align:left;line-height:1.55"><b style="color:var(--brass)">${aftermath.label}:</b> ${aftermath.text}</td></tr>` : ''}`;
  // The 1.4s delay lets the banner land first; if a new battle has
  // already started by then, this battle's results must not paint
  // over it and swallow tray taps (zoom-in hit the results overlay).
  const decidedUnits = G.units;
  setTimeout(() => {
    if (G.units !== decidedUnits || G.phase !== 'results') return;
    syncModalStability();
    $('results').classList.remove('hidden');
    const card = $('results').querySelector('.card'); if (card) card.scrollTop = 0;
    renderObserverPanels();
  }, 1400);
  const banner = $('banner');
  banner.textContent = G.aiVsAi ? 'Battle decided' : playerWon ? 'Victory' : 'Defeat';
  banner.classList.remove('hidden');
  setTimeout(() => banner.classList.add('hidden'), 3200);
  void menFrac;
}
