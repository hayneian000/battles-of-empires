// debug-overlay.ts - lane L debug mode. Self-contained diagnostics
// overlay: owns its DOM + CSS, injected pause-sheet toggle, and the
// snapshot builder. The only hook outside this file is one side-effect
// import in main.ts (after ./debug, so window.__game exists), so the
// parallel UI lanes (hud/menu/index.html) stay untouched and the
// selected panel never carries debug fields or duplicates.
//
// Enable paths, default OFF (player UI clean):
//   ?debug=1            session only, never written to storage
//   pause-sheet toggle  explicit opt-in: remembered in localStorage
//   ?debug=0            forces off for the session, overrides remembered
// Turning the pause toggle off clears the remembered opt-in.
import { getBattleSeed } from './battle';
import { disorderPenaltyAt, lossShockAt, moraleTarget } from './ballistics';
import { generalRadius, peekCommandState } from './command';
import { G, angDiff, traitMods, type Unit } from './core';
import { generalOf, rallyReasonFor, routReasonFor, terrainMoraleFor } from './morale';
import {
  chargeCohesionOf, chargeGaitOf, chargeLocked, lastCollisionStats,
  soldierRadius, unitContactInfo, unitDisorder,
} from './movement';
import { idleAnchorFor, lastPathFor, pendingPathCount } from './orders';
import { perfMs } from './sim';
import {
  aliveMen, duckedBehindParapet, isConcealed, onFiringStep,
  spottingRangeFor, unitGhost, unitVisible, visibilityRange,
} from './units';

// === PURE DEBUG-OVERLAY CORE BEGIN ===
// Pure so tests/debug-overlay.test.mjs can extract and exercise it
// exactly as the game runs it (this module cannot be imported by node).
export const DEBUG_STORAGE_KEY = 'boe-debug-overlay';
export type DebugSource = 'default' | 'url' | 'url-off' | 'remembered'
  | 'pause-toggle' | 'qa';

/** Resolve the initial enabled state. `search` is location.search,
 *  `stored` the raw localStorage value (null when never opted in).
 *  URL wins over storage both ways; storage only ever holds an
 *  explicit pause-toggle opt-in, so a shared ?debug=1 link can never
 *  silently turn the overlay on for later plain visits. */
export function resolveDebugEnabled(search: string,
    stored: string | null): { enabled: boolean; source: DebugSource } {
  const v = new URLSearchParams(search).get('debug');
  if (v === '1' || v === 'true' || v === 'on')
    return { enabled: true, source: 'url' };
  if (v === '0' || v === 'false' || v === 'off')
    return { enabled: false, source: 'url-off' };
  if (stored === '1') return { enabled: true, source: 'remembered' };
  return { enabled: false, source: 'default' };
}

export function debugSnapshotFilename(scenario: string, seed: number,
    battleTime: number): string {
  const safe = scenario.replace(/[^a-z0-9-]+/gi, '-').toLowerCase() || 'battle';
  return `boe-debug-${safe}-seed${seed >>> 0}-t${Math.max(0, Math.round(battleTime))}.json`;
}
// === PURE DEBUG-OVERLAY CORE END ===

const r2 = (n: number) => Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
const pt = (x: number, z: number) => ({ x: r2(x), z: r2(z) });

function unitRef(u: Unit | null | undefined) {
  return u ? { id: u.id, name: u.name, side: u.side, defKey: u.defKey } : null;
}

/** Morale factors exactly as morale.ts updateMorale computes them
 *  (same threat radii/angles), fed through the same moraleTarget, so
 *  the overlay names the inputs behind the number, not a parallel
 *  model. Read-only: recomputing never writes unit state. */
function moraleFactors(u: Unit) {
  const alive = aliveMen(u);
  let flankThreat = false, rearThreat = false, cavNear = false;
  for (const e of G.units) {
    if (e.side === u.side || e.state === 'destroyed' || e.state === 'escaped'
        || (e.hidden && !e.revealed)) continue;
    const d = Math.hypot(e.x - u.x, e.z - u.z);
    if (d < 62) {
      const ang = Math.abs(angDiff(Math.atan2(e.x - u.x, -(e.z - u.z)), u.facing));
      if (ang > 2.35) rearThreat = true; else if (ang > 1.25) flankThreat = true;
      if (e.def.mounted && d < 72) cavNear = true;
    }
  }
  let nearbyRouting = 0;
  for (const f of G.units)
    if (f.side === u.side && f !== u && f.state === 'routing'
        && Math.hypot(f.x - u.x, f.z - u.z) < 66) nearbyRouting++;
  const gen = generalOf(u.side);
  const genRadius = generalRadius(traitMods(u.side).auraRadius || 1,
    gen?.state === 'routing');
  const genDist = gen ? Math.hypot(gen.x - u.x, gen.z - u.z) : Infinity;
  const generalNear = !!gen && gen !== u && !gen.generalDead
    && gen.state !== 'routing' && genDist < genRadius;
  const terrain = terrainMoraleFor(u);
  const inputs = {
    base: u.def.morale,
    lossFraction: r2(1 - alive / Math.max(1, u.initial)),
    recentCasualties: r2(u.recentCas),
    lossShock: r2(lossShockAt(u)),
    men: alive,
    flankThreat, rearThreat, nearbyRouting,
    disorderPenalty: disorderPenaltyAt(u, G.battleTime),
    generalNear, generalDead: !!gen?.generalDead,
    fatigue: r2(u.fatigue),
    winningMelee: u.engaged && u.morale > 55,
    inSquareVsCav: u.formation === 'square' && cavNear,
    terrainMorale: terrain.delta,
  };
  return {
    morale: r2(u.morale),
    target: r2(moraleTarget({ ...inputs,
      lossFraction: 1 - alive / Math.max(1, u.initial),
      recentCasualties: u.recentCas, lossShock: lossShockAt(u),
      fatigue: u.fatigue })),
    factors: inputs,
    terrainLabel: terrain.label,
    general: gen ? { ...unitRef(gen), dist: r2(genDist),
      radius: r2(genRadius), near: generalNear,
      state: gen.state, dead: gen.generalDead } : null,
    routReason: routReasonFor(u) || null,
    rallyReason: rallyReasonFor(u) || null,
    shattered: u.shattered,
    routSince: u.state === 'routing' ? r2(u.routSince) : null,
  };
}

function unitDiagnostics(u: Unit) {
  const cs = peekCommandState(u);
  const byId = (id: number | null | undefined) =>
    id == null ? null : unitRef(G.units.find(e => e.id === id));
  const path = lastPathFor(u);
  const contact = unitContactInfo(u);
  const ghost = unitGhost(u);
  return {
    ...unitRef(u),
    state: {
      state: u.state, men: aliveMen(u), initial: u.initial,
      morale: r2(u.morale), fatigue: r2(u.fatigue),
      formation: u.formation, engaged: u.engaged, awake: u.awake,
      pos: pt(u.x, u.z), facing: r2(u.facing), speedNow: r2(u.speedNow),
      width: r2(u.width), onWall: u.onWall, wallSeg: u.wallSeg,
      kills: u.kills, casualties: u.casualties,
    },
    order: {
      order: u.order, plan: u.plan, hasDest: u.hasDest,
      dest: u.hasDest ? pt(u.destX, u.destZ) : null,
      destFacing: u.destFacing == null ? null : r2(u.destFacing),
      waypoint: u.waypoint ? pt(u.waypoint.x, u.waypoint.z) : null,
      run: u.run, committed: u.committed,
      orderDelayUntil: r2(u.orderDelayUntil),
      chargeCd: r2(u.chargeCd), aiTimer: r2(u.aiTimer),
    },
    target: {
      unit: unitRef(u.target),
      dist: u.target ? r2(Math.hypot(u.target.x - u.x, u.target.z - u.z)) : null,
      fireTarget: byId(cs?.fireTargetId),
      orderedTarget: byId(cs?.orderedTargetId),
      holdReason: cs?.holdReason || null,
      ammoMode: cs?.ammoMode ?? null,
      ammo: r2(u.ammo), reload: r2(u.reload),
      fireAtWill: u.fireAtWill, meleeMode: u.meleeMode,
      artilleryMode: u.artilleryMode, lastFiredAt: r2(u.lastFiredAt),
    },
    morale: moraleFactors(u),
    path: path ? {
      status: path.result.status, idx: path.idx,
      points: path.result.points.length,
      next: path.result.points[path.idx]
        ? pt(path.result.points[path.idx].x, path.result.points[path.idx].z) : null,
      remaining: path.result.points.slice(path.idx, path.idx + 12)
        .map(p => pt(p.x, p.z)),
      requested: pt(path.result.requested.x, path.result.requested.z),
      destination: pt(path.result.destination.x, path.result.destination.z),
      length: r2(path.result.length), cost: r2(path.result.cost),
      clearance: r2(path.result.clearance),
      anchor: path.anchor ? pt(path.anchor.x, path.anchor.z) : null,
    } : {
      status: null, idx: null, points: 0, next: null, remaining: [],
      anchor: (() => { const a = idleAnchorFor(u);
        return a ? pt(a.x, a.z) : null; })(),
      wallPathPoints: u.wallPath.length,
    },
    collision: {
      contactMen: contact.contactMen, pressure: r2(contact.pressure),
      contactCentroid: pt(contact.centroidX, contact.centroidZ),
      soldierRadius: r2(soldierRadius(u)), disorder: r2(unitDisorder(u)),
      chargeGait: chargeGaitOf(u), chargeCohesion: r2(chargeCohesionOf(u)),
      chargeLocked: chargeLocked(u),
    },
    visibility: {
      visible: unitVisible(u),
      ghost: ghost ? { x: r2(ghost.x), z: r2(ghost.z), alpha: r2(ghost.alpha) } : null,
      hidden: u.hidden, revealed: u.revealed, concealed: isConcealed(u),
      spottingRange: r2(spottingRangeFor(u)),
      visibilityRange: visibilityRange(),
      onFiringStep: onFiringStep(u), duckedBehindParapet: duckedBehindParapet(u),
    },
  };
}

/** Full exportable snapshot: battle header (seed/FPS/perf), the
 *  selected unit's diagnostics, global collision + path queue, and
 *  the recent order log. JSON-safe by construction (no cycles, no
 *  Infinity/NaN - r2 maps those to null). */
export function buildDebugSnapshot() {
  const u = G.selected[0] ?? null;
  return {
    schema: 'boe-debug-snapshot-v1',
    exportedAt: new Date().toISOString(),
    overlay: { enabled, source },
    battle: {
      scenario: G.scenario.id, phase: G.phase,
      battleTime: r2(G.battleTime), paused: G.paused,
      speedMul: G.speedMul, playerSide: G.playerSide, aiVsAi: G.aiVsAi,
      winner: G.winner, seed: getBattleSeed(), fps: G.fps,
      quality: G.quality, menScale: G.menScale,
      units: G.units.length,
      perfMs: Object.fromEntries(
        Object.entries(perfMs).map(([k, v]) => [k, r2(v)])),
    },
    selectedCount: G.selected.length,
    selectedIds: G.selected.map(x => x.id),
    unit: u ? unitDiagnostics(u) : null,
    collisionGlobal: { ...lastCollisionStats() },
    pathQueue: { pending: pendingPathCount() },
    pendingOrders: G.pendingOrders.length,
    orderLog: G.orderLog.slice(-12),
  };
}

export type DebugSnapshot = ReturnType<typeof buildDebugSnapshot>;

// ------------------------------------------------------------ overlay DOM
let enabled = false;
let source: DebugSource = 'default';
let timer: number | null = null;
let root: HTMLDivElement | null = null;
let bodyEl: HTMLPreElement | null = null;
let toggleBtn: HTMLButtonElement | null = null;

const CSS = `
#debugOverlay{position:fixed;top:calc(52px + env(safe-area-inset-top));
  right:calc(8px + env(safe-area-inset-right));z-index:45;
  width:min(340px,calc(100vw - 16px));max-height:min(68svh,640px);
  display:flex;flex-direction:column;box-sizing:border-box;
  background:rgba(10,12,10,.93);color:#d8f3c8;border:1px solid #5a7a3a;
  border-radius:9px;font:11px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;
  box-shadow:0 8px 24px rgba(0,0,0,.55)}
#debugOverlay .dbg-head{display:flex;align-items:center;gap:6px;
  padding:6px 8px;border-bottom:1px solid #3c5228}
#debugOverlay .dbg-title{flex:1;font-weight:700;letter-spacing:.06em;color:#b7e28c}
#debugOverlay button{background:#22331a;color:#d8f3c8;border:1px solid #5a7a3a;
  border-radius:6px;padding:5px 9px;font:inherit;cursor:pointer;min-height:32px}
#debugOverlay button:active{background:#31481f}
#debugOverlay pre{margin:0;padding:7px 9px;overflow:auto;white-space:pre-wrap;
  word-break:break-word;overscroll-behavior:contain}
@media (max-height:480px){#debugOverlay{top:calc(44px + env(safe-area-inset-top));
  max-height:calc(100svh - 52px);width:min(320px,calc(100vw - 16px))}}
`;

function ensureDom() {
  if (!document.getElementById('debugOverlayStyle')) {
    const style = document.createElement('style');
    style.id = 'debugOverlayStyle';
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  root = document.getElementById('debugOverlay') as HTMLDivElement | null;
  if (!root) {
    root = document.createElement('div');
    root.id = 'debugOverlay';
    root.setAttribute('role', 'complementary');
    root.setAttribute('aria-label', 'Debug diagnostics overlay');
    const head = document.createElement('div');
    head.className = 'dbg-head';
    const title = document.createElement('span');
    title.className = 'dbg-title';
    title.textContent = 'DEBUG';
    const exportBtn = document.createElement('button');
    exportBtn.id = 'debugExportBtn';
    exportBtn.textContent = 'Export JSON';
    exportBtn.addEventListener('click', exportSnapshot);
    const hideBtn = document.createElement('button');
    hideBtn.id = 'debugHideBtn';
    hideBtn.textContent = 'Hide';
    // Hide is session-only; the remembered opt-in (if any) is cleared
    // only by the pause toggle, so a stray tap cannot lose the pref.
    hideBtn.addEventListener('click', () => setDebugOverlay(false));
    head.append(title, exportBtn, hideBtn);
    bodyEl = document.createElement('pre');
    bodyEl.id = 'debugOverlayBody';
    root.append(head, bodyEl);
    document.body.appendChild(root);
  } else {
    bodyEl = root.querySelector('#debugOverlayBody') as HTMLPreElement | null;
  }
  return root;
}

/** Pause-sheet toggle, injected once (id-guarded). Re-ensured by a
 *  MutationObserver in case a parallel UI lane rebuilds #pauseBtns. */
function ensureToggle() {
  const host = document.getElementById('pauseBtns');
  if (!host) return;
  toggleBtn = document.getElementById('debugToggleBtn') as HTMLButtonElement | null;
  if (!toggleBtn) {
    toggleBtn = document.createElement('button');
    toggleBtn.id = 'debugToggleBtn';
    toggleBtn.className = 'tbtn';
    toggleBtn.setAttribute('data-tip',
      'Diagnostics overlay: unit state, order, target, morale factors, path, collision, visibility, FPS and seed. Off by default; turning it on here is remembered');
    toggleBtn.addEventListener('click', () =>
      setDebugOverlay(!enabled, { remember: true, source: 'pause-toggle' }));
    host.appendChild(toggleBtn);
  }
  syncToggle();
}

function syncToggle() {
  if (!toggleBtn) return;
  const label = `Debug overlay: ${enabled ? 'ON' : 'OFF'}`;
  if (toggleBtn.textContent !== label) toggleBtn.textContent = label;
  toggleBtn.classList.toggle('on', enabled);
  toggleBtn.setAttribute('aria-pressed', String(enabled));
}

const fmt = (v: unknown): string =>
  v === null || v === undefined ? '-' :
  typeof v === 'object' ? JSON.stringify(v) : String(v);

function render() {
  if (!enabled || !root || !bodyEl) return;
  const s = buildDebugSnapshot();
  const b = s.battle, u = s.unit;
  const lines: string[] = [
    `seed ${b.seed} · fps ${b.fps} · t ${fmt(b.battleTime)}s · ${b.scenario} · ${b.phase}${b.paused ? ' (paused)' : ''} · ${b.speedMul}x`,
    `side ${b.playerSide}${b.aiVsAi ? ' ai-vs-ai' : ''} · winner ${fmt(b.winner)} · quality ${b.quality} · men x${b.menScale} · source ${s.overlay.source}`,
    `perfMs ${fmt(b.perfMs)}`,
    `selected ${s.selectedCount} [${s.selectedIds.join(',')}] · pathQueue pending ${s.pathQueue.pending} · pendingOrders ${s.pendingOrders}`,
    `collision(global) men ${s.collisionGlobal.men} pairs ${s.collisionGlobal.pairs} severe ${s.collisionGlobal.severe} maxOverlap ${fmt(s.collisionGlobal.maxOverlap)} interpenetrating ${s.collisionGlobal.interpenetrating} (${fmt(s.collisionGlobal.pctInterpenetrating)}%)`,
  ];
  if (!u) {
    lines.push('', 'unit: none selected - select a unit for state/order/target/morale/path/collision/visibility');
  } else {
    const f = u.morale.factors;
    lines.push(
      '',
      `unit #${u.id} ${u.name} [${u.side}] ${u.defKey}`,
      `state ${u.state.state} · men ${u.state.men}/${u.state.initial} · morale ${fmt(u.state.morale)} · fatigue ${fmt(u.state.fatigue)} · ${u.state.formation}${u.state.engaged ? ' · engaged' : ''}${u.state.onWall ? ` · onWall ${fmt(u.state.wallSeg)}` : ''}`,
      `pos ${fmt(u.state.pos)} facing ${fmt(u.state.facing)} speed ${fmt(u.state.speedNow)} width ${fmt(u.state.width)} kills ${u.state.kills} casualties ${u.state.casualties}`,
      `order ${u.order.order} plan ${u.order.plan} dest ${fmt(u.order.dest)} destFacing ${fmt(u.order.destFacing)} waypoint ${fmt(u.order.waypoint)} run ${u.order.run} committed ${u.order.committed}`,
      `target ${u.target.unit ? `#${u.target.unit.id} ${u.target.unit.name}` : '-'} dist ${fmt(u.target.dist)} fireTarget ${fmt(u.target.fireTarget)} orderedTarget ${fmt(u.target.orderedTarget)} hold ${fmt(u.target.holdReason)} ammoMode ${fmt(u.target.ammoMode)}`,
      `ammo ${fmt(u.target.ammo)} reload ${fmt(u.target.reload)} fireAtWill ${u.target.fireAtWill} meleeMode ${u.target.meleeMode} artilleryMode ${u.target.artilleryMode}`,
      `morale ${fmt(u.morale.morale)} -> target ${fmt(u.morale.target)} · base ${f.base} loss ${fmt(f.lossFraction)} recentCas ${fmt(f.recentCasualties)} flank ${f.flankThreat} rear ${f.rearThreat} routingNear ${f.nearbyRouting}`,
      `morale factors generalNear ${f.generalNear} generalDead ${f.generalDead} fatigue ${fmt(f.fatigue)} winningMelee ${f.winningMelee} squareVsCav ${f.inSquareVsCav} terrain ${f.terrainMorale} (${u.morale.terrainLabel || '-'})`,
      `general ${fmt(u.morale.general)} routReason ${fmt(u.morale.routReason)} rallyReason ${fmt(u.morale.rallyReason)} shattered ${u.morale.shattered}`,
      `path status ${fmt(u.path.status)} idx ${fmt(u.path.idx)}/${u.path.points} next ${fmt(u.path.next)} dest ${fmt('destination' in u.path ? u.path.destination : null)} length ${fmt('length' in u.path ? u.path.length : null)} cost ${fmt('cost' in u.path ? u.path.cost : null)} anchor ${fmt(u.path.anchor)}`,
      `collision contactMen ${u.collision.contactMen} pressure ${fmt(u.collision.pressure)} centroid ${fmt(u.collision.contactCentroid)} radius ${fmt(u.collision.soldierRadius)} disorder ${fmt(u.collision.disorder)} gait ${u.collision.chargeGait} cohesion ${fmt(u.collision.chargeCohesion)} locked ${u.collision.chargeLocked}`,
      `visibility visible ${u.visibility.visible} ghost ${fmt(u.visibility.ghost)} hidden ${u.visibility.hidden} revealed ${u.visibility.revealed} concealed ${u.visibility.concealed} spotting ${fmt(u.visibility.spottingRange)} range ${u.visibility.visibilityRange} firingStep ${u.visibility.onFiringStep} ducked ${u.visibility.duckedBehindParapet}`,
    );
  }
  if (s.orderLog.length)
    lines.push('', `orderLog ${s.orderLog.map(o => `${o.kind}:${o.unit}@${Math.round(o.t)}`).join(' · ')}`);
  const text = lines.join('\n');
  if (bodyEl.textContent !== text) bodyEl.textContent = text;
}

export function exportSnapshot(): DebugSnapshot {
  const snap = buildDebugSnapshot();
  const blob = new Blob([JSON.stringify(snap, null, 2)],
    { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = debugSnapshotFilename(snap.battle.scenario,
    snap.battle.seed, snap.battle.battleTime ?? 0);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return snap;
}

export function setDebugOverlay(on: boolean,
    opts: { remember?: boolean; source?: DebugSource } = {}) {
  enabled = on;
  source = opts.source ?? (on ? 'qa' : source);
  if (opts.remember) {
    // The one and only storage write: an explicit pause-toggle choice.
    try {
      if (on) localStorage.setItem(DEBUG_STORAGE_KEY, '1');
      else localStorage.removeItem(DEBUG_STORAGE_KEY);
    } catch { /* private mode: session state still applies */ }
  }
  if (on) {
    ensureDom();
    root!.style.display = 'flex';
    render();
    if (timer === null)
      timer = window.setInterval(render, 250);
  } else {
    if (timer !== null) { clearInterval(timer); timer = null; }
    if (root) root.style.display = 'none';
  }
  syncToggle();
  return debugOverlayState();
}

export function debugOverlayState() {
  let remembered = false;
  try { remembered = localStorage.getItem(DEBUG_STORAGE_KEY) === '1'; }
  catch { /* private mode */ }
  return { enabled, source, remembered,
    overlayPresent: !!document.getElementById('debugOverlay'),
    togglePresent: !!document.getElementById('debugToggleBtn') };
}

// ------------------------------------------------------------ init (once)
{
  let stored: string | null = null;
  try { stored = localStorage.getItem(DEBUG_STORAGE_KEY); }
  catch { /* private mode: default off */ }
  const init = resolveDebugEnabled(location.search, stored);
  ensureToggle();
  // Parallel UI lanes may rebuild the pause sheet; keep exactly one
  // toggle without polling. The observer only fires on child changes
  // and ensureToggle is id-guarded, so it cannot loop or duplicate.
  const host = document.getElementById('pauseBtns');
  if (host && typeof MutationObserver !== 'undefined')
    new MutationObserver(() => ensureToggle())
      .observe(host, { childList: true });
  if (init.enabled) setDebugOverlay(true, { source: init.source });
  else { source = init.source; syncToggle(); }

  // Additive QA probes (debug.ts contract: never rename/remove).
  const game = (window as any).__game;
  if (game) {
    game.debugOverlay = debugOverlayState;
    game.debugSnapshot = buildDebugSnapshot;
    game.setDebugOverlay = (on: boolean, remember = false) =>
      setDebugOverlay(!!on, { remember: !!remember, source: 'qa' });
    game.exportDebugSnapshot = exportSnapshot;
  }
}
