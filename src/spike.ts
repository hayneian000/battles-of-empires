// spike.ts - determinism spike for local-multiplayer lockstep (Dec 31
// 2026). Default off; ?spike=1 auto-runs one fixed battle and shows
// state hashes big on screen, so the same build can be opened on two
// devices (e.g. iPhone Safari vs Mac Chrome) and the hashes compared
// by eye or pasted back. Lockstep multiplayer needs both engines to
// produce the identical battle from the same seed + orders; this is
// the cheapest test of that before any netcode exists.
//
// The battle: custom 1700s line-of-battle (line/grenadier/light
// infantry, heavy cav, dragoons, artillery both sides, woods, hedges,
// buildings), AI vs AI so both commanders issue orders, plus scripted
// player-style orders at fixed ticks (move through woods, attack,
// melee charge, halt) so the order/path-queue path is exercised too.
// Fixed seed, fixed ticks via stepFixed, no rendering between ticks.
//
// Two hashes per checkpoint (every 100 ticks = 5 sim-seconds):
//   fine   positions to 1mm, facing to 1e-4 rad, morale to 0.01
//   coarse positions to 10cm, facing to 0.01 rad, morale to 1
// Fine matching across engines = lockstep as-is. Fine diverging but
// coarse holding for a full battle = tiny float differences that do
// not amplify; still usable with periodic resync. Coarse diverging =
// lockstep needs deterministic math or host-authoritative snapshots.

import { ensureRapier, startBattle } from './battle';
import { G, type Unit } from './core';
import { customBattleScenario } from './data/custom';
import { haltUnit, orderAttack, orderMove } from './orders';
import { stepFixed } from './sim';

export const SPIKE_SEED = 20261231;
export const SPIKE_MAX_TICKS = 12000; // 600 sim-seconds at 1/20
export const SPIKE_CHECK_EVERY = 100;

function mix(h: number, v: number): number {
  h ^= v | 0;
  return Math.imul(h, 16777619);
}
function mixStr(h: number, s: string): number {
  for (let i = 0; i < s.length; i++) h = mix(h, s.charCodeAt(i));
  return mix(h, s.length);
}

/** FNV-1a over quantized sim state. scale multiplies positions before
 *  rounding: 1000 = mm (fine), 10 = 10cm (coarse). */
export function spikeHash(scale: number): number {
  let h = 2166136261 | 0;
  h = mix(h, Math.round(G.battleTime * 20));
  h = mix(h, G.units.length);
  for (const u of G.units) {
    h = mix(h, u.id);
    h = mixStr(h, u.state);
    h = mixStr(h, u.order);
    h = mix(h, u.target ? u.target.id : 0);
    h = mix(h, Math.round(u.x * scale));
    h = mix(h, Math.round(u.z * scale));
    h = mix(h, Math.round(u.facing * scale * 10));
    h = mix(h, Math.round(u.morale * (scale === 1000 ? 100 : 1)));
    h = mix(h, Math.round(u.ammo * 10));
    h = mix(h, Math.round(u.reload * scale));
    h = mix(h, Math.round(u.fatigue * 100));
    h = mix(h, u.hidden ? 1 : 0);
    h = mix(h, u.revealed ? 1 : 0);
    for (const m of u.men) {
      h = mix(h, m.alive ? 1 : 0);
      h = mix(h, Math.round(m.x * scale));
      h = mix(h, Math.round(m.z * scale));
    }
  }
  h = mix(h, G.physBodies.length);
  for (const pb of G.physBodies) {
    h = mixStr(h, pb.kind);
    h = mix(h, Math.round(pb.mesh.position.x * scale));
    h = mix(h, Math.round(pb.mesh.position.y * scale));
    h = mix(h, Math.round(pb.mesh.position.z * scale));
  }
  for (const f of G.features) h = mix(h, Math.round(f.hp * 10));
  return h >>> 0;
}

const hex = (n: number) => n.toString(16).padStart(8, '0');

function pick(side: 'a' | 'b', defPrefix: string, nth = 0): Unit | undefined {
  return G.units.filter(u => u.side === side && u.defKey.startsWith(defPrefix))[nth];
}

/** Scripted orders at fixed ticks, same on every device. The AI
 *  commanders may countermand some; that is fine, the order entry
 *  points and path queue still run identically. */
function scriptedOrders(tick: number) {
  const a = (p: string, n = 0) => pick('a', p, n);
  const b = (p: string, n = 0) => pick('b', p, n);
  if (tick === 100) {
    const cav = a('heavyCav'); if (cav) orderMove(cav, -150, -40, null, 0, true);
    const drg = b('dragoon'); if (drg) orderMove(drg, 150, 40, null, 0, true);
  } else if (tick === 600) {
    const l1 = a('lightInf'); if (l1) orderMove(l1, -90, 0, null, 0, true);
    const l2 = b('lightInf'); if (l2) orderMove(l2, 90, 0, null, 0, true);
  } else if (tick === 1200) {
    const l1 = a('lineInf', 1), t1 = b('lineInf', 1);
    if (l1 && t1) orderAttack(l1, t1, false, true);
    const l2 = b('lineInf', 2), t2 = a('lineInf', 2);
    if (l2 && t2) orderAttack(l2, t2, false, true);
  } else if (tick === 2400) {
    const g = a('grenadier'); if (g) orderMove(g, 0, -30, null, 60, true);
    const g2 = b('grenadier'); if (g2) orderMove(g2, 0, 30, null, 60, true);
  } else if (tick === 3600) {
    const art = a('artillery') || a('horseArtillery');
    if (art) haltUnit(art);
    const cav = b('heavyCav'), t = a('lineInf', 0);
    if (cav && t) orderAttack(cav, t, true, true);
  }
}

export interface SpikeResult {
  seed: number;
  ticks: number;
  battleSeconds: number;
  winner: string | null;
  men: number;
  wallSeconds: number;
  msPerTick: number;
  fineFinal: string;
  coarseFinal: string;
  checkpoints: { tick: number; fine: string; coarse: string }[];
  userAgent: string;
}

export async function runSpike(
  onProgress?: (tick: number, maxTicks: number) => void,
  maxTicks: number = SPIKE_MAX_TICKS,
): Promise<SpikeResult> {
  // Suspend the rAF loop first: no rendering or HUD at any point, so
  // wall clock and frame rate cannot touch the sim (same as simulate()).
  G.simming = true;
  await ensureRapier();
  G.difficulty = 'normal';
  startBattle(customBattleScenario(1, 0, false, 1), 'a', true, SPIKE_SEED);
  // startBattle resets G.simming=false (battle.ts full state reset);
  // re-suspend straight away or the live loop adds clock-paced ticks
  // at every yield below and two runs in the same browser disagree.
  G.simming = true;
  const men = G.units.reduce((s, u) => s + u.men.length, 0);
  const checkpoints: SpikeResult['checkpoints'] = [];
  const t0 = performance.now();
  // Contamination guard: this loop is the only thing allowed to
  // advance the battle, so battle time must be exactly ticks/20.
  // Anything else (the live loop leaking back in) fails the run
  // loudly instead of printing hashes that cannot match anywhere.
  const assertUncontaminated = (ticks: number) => {
    if (Math.abs(G.battleTime - ticks / 20) > 1e-6)
      throw new Error(`spike contaminated: battleTime ${G.battleTime} `
        + `!= ${ticks} ticks/20 (${ticks / 20}) - something else `
        + 'advanced the sim during the run');
  };
  let tick = 0;
  while (tick < maxTicks && !G.winner) {
    scriptedOrders(tick);
    stepFixed(1, undefined, { snapshot: false });
    tick++;
    if (tick % SPIKE_CHECK_EVERY === 0) {
      assertUncontaminated(tick);
      checkpoints.push({
        tick,
        fine: hex(spikeHash(1000)),
        coarse: hex(spikeHash(10)),
      });
      onProgress?.(tick, maxTicks);
      // Yield so the progress UI paints and iOS does not kill the tab.
      await new Promise(r => setTimeout(r, 0));
    }
  }
  assertUncontaminated(tick);
  const wallSeconds = (performance.now() - t0) / 1000;
  // Combined hash over every checkpoint: one short string to compare.
  let hf = 2166136261 | 0, hc = 2166136261 | 0;
  for (const c of checkpoints) {
    hf = mixStr(hf, c.fine);
    hc = mixStr(hc, c.coarse);
  }
  const result: SpikeResult = {
    seed: SPIKE_SEED,
    ticks: tick,
    battleSeconds: Math.round(G.battleTime),
    winner: G.winner,
    men,
    wallSeconds: Math.round(wallSeconds * 10) / 10,
    msPerTick: Math.round((wallSeconds * 1000 / Math.max(1, tick)) * 100) / 100,
    fineFinal: hex(hf >>> 0),
    coarseFinal: hex(hc >>> 0),
    checkpoints,
    userAgent: navigator.userAgent,
  };
  (window as any).__spikeResult = result;
  return result;
}

function showSpikeUI() {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#111;'
    + 'color:#eee;font:14px/1.5 monospace;padding:16px;overflow:auto;'
    + '-webkit-user-select:text;user-select:text';
  el.innerHTML = '<div style="font-size:20px;margin-bottom:8px">'
    + 'Determinism spike</div><div id="spike-status">starting...</div>'
    + '<div id="spike-final" style="font-size:26px;margin:12px 0"></div>'
    + '<textarea id="spike-out" readonly style="width:100%;height:45vh;'
    + 'background:#222;color:#eee;font:12px monospace"></textarea>'
    + '<div style="margin-top:8px">Keep this tab open and the screen on '
    + 'until it says DONE. Then copy the text above and send it back.</div>';
  document.body.appendChild(el);
  const status = el.querySelector('#spike-status') as HTMLElement;
  const final = el.querySelector('#spike-final') as HTMLElement;
  const out = el.querySelector('#spike-out') as HTMLTextAreaElement;
  try { (navigator as any).wakeLock?.request('screen').catch(() => {}); } catch {}
  runSpike((tick, max) => {
    status.textContent = `running: tick ${tick}/${max} `
      + `(${Math.round(tick / max * 100)}% of 10 sim-minutes, `
      + 'ends early if a side wins)';
  }).then(r => {
    status.textContent = `DONE - ${r.ticks} ticks, ${r.battleSeconds} `
      + `sim-seconds, winner ${r.winner ?? 'none (time cap)'}, `
      + `${r.men} men, ${r.wallSeconds}s wall, ${r.msPerTick} ms/tick`;
    final.textContent = `fine ${r.fineFinal}  coarse ${r.coarseFinal}`;
    out.value = [
      `spike seed=${r.seed} ticks=${r.ticks} winner=${r.winner} men=${r.men}`,
      `fine=${r.fineFinal} coarse=${r.coarseFinal}`,
      `ua=${r.userAgent}`,
      ...r.checkpoints.map(c => `${c.tick} ${c.fine} ${c.coarse}`),
    ].join('\n');
  }).catch(e => {
    status.textContent = `FAILED: ${e?.message || e}`;
  });
}

(window as any).__spike = { run: runSpike, hash: spikeHash };

// ?spike=1 on the hosted game, or the standalone spike file opened
// directly (no query string when opened from a files app).
if (new URLSearchParams(location.search).has('spike')
    || location.pathname.includes('determinism-spike')) {
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', showSpikeUI);
  else showSpikeUI();
}
