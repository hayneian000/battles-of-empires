// cinematic.ts - in-engine battle intros (Attila-style), data-driven from
// ScenarioDef.intro / INTRO_BY_SCENARIO from the src/data registry. Owned module; see
// docs/OWNERSHIP.md. No HUD/index/combat/movement edits: the intro runs on
// its own RAF over the live deployment, pauses the sim (G.paused), drives
// G.cam along shot splines, offsets units from spawn, and restores the
// exact deployment/camera/HUD/light state under the closing fade.
//
// Top-level imports stay node-safe (three + types only) so unit tests can
// import the pure spline/timeline helpers; core/scene/terrain load lazily
// inside playIntro (they touch window/localStorage at module scope).
import * as THREE from 'three';
import type { CinematicCamKey, CinematicIntro, CinematicShot,
  CinematicSound } from './data/types';
import type { Unit } from './core';

// ------------------------------------------------------------ pure helpers
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const easeInOut = (t: number) => { t = clamp01(t); return t * t * (3 - 2 * t); };
// Camera moves keep some constant velocity so chained shots do not stall.
export const camEase = (t: number) => .35 * clamp01(t) + .65 * easeInOut(t);

export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t, t3 = t2 * t;
  return .5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

const unwrapNear = (a: number, ref: number) => {
  while (a - ref > Math.PI) a -= Math.PI * 2;
  while (a - ref < -Math.PI) a += Math.PI * 2;
  return a;
};

/** Sample a shot's camera spline at local t in [0,1]. Keys are joined with
 *  Catmull-Rom segments (endpoints duplicated); yaw takes the short arc. */
export function sampleCam(keys: CinematicCamKey[], t: number): CinematicCamKey {
  if (!keys.length) return { x: 0, z: 0, yaw: 0, dist: 160, pitch: .75 };
  if (keys.length === 1) return { ...keys[0] };
  const e = camEase(t);
  const seg = Math.min(keys.length - 2, Math.floor(e * (keys.length - 1)));
  const lt = e * (keys.length - 1) - seg;
  const at = (i: number) => keys[Math.max(0, Math.min(keys.length - 1, i))];
  const k0 = at(seg - 1), k1 = at(seg), k2 = at(seg + 1), k3 = at(seg + 2);
  const yaw1 = k1.yaw;
  return {
    x: catmullRom(k0.x, k1.x, k2.x, k3.x, lt),
    z: catmullRom(k0.z, k1.z, k2.z, k3.z, lt),
    yaw: catmullRom(unwrapNear(k0.yaw, yaw1), yaw1, unwrapNear(k2.yaw, yaw1), unwrapNear(k3.yaw, yaw1), lt),
    dist: catmullRom(k0.dist, k1.dist, k2.dist, k3.dist, lt),
    pitch: catmullRom(k0.pitch, k1.pitch, k2.pitch, k3.pitch, lt),
  };
}

export const introDuration = (intro: CinematicIntro) =>
  intro.shots.reduce((s, sh) => s + sh.dur, 0);

export function shotAt(intro: CinematicIntro, time: number):
  { shot: CinematicShot; index: number; local: number; t: number } {
  let acc = 0;
  for (let i = 0; i < intro.shots.length; i++) {
    const sh = intro.shots[i];
    if (time < acc + sh.dur || i === intro.shots.length - 1) {
      const local = Math.max(0, Math.min(sh.dur, time - acc));
      return { shot: sh, index: i, local, t: sh.dur ? local / sh.dur : 1 };
    }
    acc += sh.dur;
  }
  const sh = intro.shots[intro.shots.length - 1];
  return { shot: sh, index: intro.shots.length - 1, local: sh.dur, t: 1 };
}

/** Structural validation for intro data; returns human-readable errors. */
export function validateIntro(intro: CinematicIntro): string[] {
  const errs: string[] = [];
  if (!intro.title || !intro.dateline) errs.push('intro needs title and dateline');
  if (!intro.shots.length) errs.push('intro needs at least one shot');
  const ids = new Set<string>();
  for (const sh of intro.shots) {
    if (ids.has(sh.id)) errs.push(`duplicate shot id ${sh.id}`);
    ids.add(sh.id);
    if (!(sh.dur >= 2 && sh.dur <= 15)) errs.push(`${sh.id}: dur ${sh.dur} outside 2..15s`);
    if (!sh.subtitle || sh.subtitle.length > 220) errs.push(`${sh.id}: subtitle missing or >220 chars`);
    if (sh.cam.length < 2) errs.push(`${sh.id}: needs >=2 camera keys`);
    for (const k of sh.cam) {
      if (k.dist < 20 || k.dist > 300) errs.push(`${sh.id}: cam dist ${k.dist} outside applyCamera clamp 20..300`);
      if (k.pitch < .32 || k.pitch > 1.25) errs.push(`${sh.id}: cam pitch ${k.pitch} outside clamp .32..1.25`);
      if (Math.abs(k.x) > 205 || Math.abs(k.z) > 148) errs.push(`${sh.id}: cam target outside map bounds`);
    }
    for (const cue of sh.sound ?? [])
      if (cue.at < 0 || cue.at > sh.dur) errs.push(`${sh.id}: sound cue at ${cue.at} outside shot`);
    if (sh.volley && (sh.volley.at < 0 || sh.volley.at > sh.dur - 1))
      errs.push(`${sh.id}: volley at ${sh.volley.at} leaves no flight time`);
    for (const m of sh.moves ?? [])
      for (const v of [...m.from, ...m.to])
        if (Math.abs(v) > 40) errs.push(`${sh.id}: move offset ${v} too large (deployment restore is exact, but shots must stay on the field)`);
  }
  const total = introDuration(intro);
  if (total < 15 || total > 75) errs.push(`total duration ${total}s outside 15..75s`);
  return errs;
}


// ------------------------------------------------------------ sound design
// Synthesized WebAudio only (no assets): rain bed, war drums, horns,
// volley whoosh, mud thuds. Subtitles carry the narration; this is mood.
class CineAudio {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  rainGain: GainNode | null = null;
  noiseBuf: AudioBuffer | null = null;
  start() {
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      void this.ctx.resume();
      const ctx = this.ctx;
      this.master = ctx.createGain(); this.master.gain.value = .9;
      this.master.connect(ctx.destination);
      const len = ctx.sampleRate * 2;
      this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + .04 * w) / 1.04; d[i] = last * 3.2; }
      // rain bed: looped noise, band-passed hiss
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = .45;
      this.rainGain = ctx.createGain(); this.rainGain.gain.value = 0;
      src.connect(bp).connect(this.rainGain).connect(this.master);
      src.start();
    } catch { this.ctx = null; }
  }
  setRain(v: number) {
    if (this.ctx && this.rainGain)
      this.rainGain.gain.setTargetAtTime(.028 * v, this.ctx.currentTime, .4);
  }
  private noise(dur: number, type: BiquadFilterType, f0: number, f1: number, peak: number, q = .8) {
    if (!this.ctx || !this.master || !this.noiseBuf) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    src.playbackRate.value = .8 + Math.random() * .4;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + dur * .25);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    src.connect(flt).connect(g).connect(this.master);
    src.start(t, Math.random()); src.stop(t + dur + .05);
  }
  private tone(freq0: number, freq1: number, dur: number, type: OscillatorType, peak: number, delay = 0) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const osc = ctx.createOscillator(); osc.type = type;
    osc.frequency.setValueAtTime(freq0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(.12, dur * .2));
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t); osc.stop(t + dur + .05);
  }
  drum(delay = 0, big = false) {
    const go = () => { this.tone(big ? 74 : 88, 44, .5, 'sine', big ? .5 : .34); this.noise(.16, 'lowpass', 900, 220, .12); };
    if (delay > 0) window.setTimeout(go, delay * 1000); else go();
  }
  cue(kind: CinematicSound) {
    if (!this.ctx) return;
    try {
      if (kind === 'drum') this.drum(0, true);
      else if (kind === 'drums') { this.drum(0); this.drum(.42); this.drum(.84); this.drum(1.26, true); }
      else if (kind === 'horn' || kind === 'hornLow') {
        const base = kind === 'horn' ? 146.83 : 98; // D3 / G2
        for (const [mult, peak] of [[1, .11], [1.5, .05], [2.02, .035]] as const) {
          if (!this.ctx || !this.master) break;
          const ctx = this.ctx, t = ctx.currentTime;
          const osc = ctx.createOscillator(); osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(base * mult * .985, t);
          osc.frequency.linearRampToValueAtTime(base * mult, t + .35);
          const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 720;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(peak, t + .45);
          g.gain.setValueAtTime(peak, t + 1.5);
          g.gain.exponentialRampToValueAtTime(.0001, t + 2.3);
          osc.connect(flt).connect(g).connect(this.master);
          osc.start(t); osc.stop(t + 2.4);
        }
      }
      else if (kind === 'volley') this.noise(1.9, 'bandpass', 500, 2800, .16, 1.1);
      else if (kind === 'thud') { this.noise(.7, 'lowpass', 420, 90, .2); this.tone(58, 38, .7, 'sine', .22); }
    } catch { /* sound is garnish; never break the intro */ }
  }
  stop() {
    try {
      if (this.ctx && this.master) {
        this.master.gain.setTargetAtTime(0, this.ctx.currentTime, .18);
        const ctx = this.ctx;
        window.setTimeout(() => { void ctx.close().catch(() => {}); }, 700);
      }
    } catch { /* ignore */ }
    this.ctx = null;
  }
}

// ------------------------------------------------------------ runtime
const HUD_IDS = ['topbar', 'minimapWrap', 'unitCards', 'objectiveBar', 'hint',
  'touchControls', 'selPanel', 'infoBar', 'toasts', 'advisor', 'banner',
  'rotateHint', 'pauseSheet', 'help', 'results'];

let playing: Promise<boolean> | null = null;
let skipFn: (() => void) | null = null;
export const isIntroPlaying = () => !!playing;
export function skipIntro() { skipFn?.(); }

interface UnitSnap {
  u: Unit; x: number; z: number; speedNow: number; reload: number;
  men: { x: number; y: number; z: number }[];
  banner: { pos: THREE.Vector3; rotY: number; scale: number; visible: boolean; iconVisible: boolean | null } | null;
  guns: THREE.Vector3[];
}

const CSS = `
#cineRoot{position:fixed;inset:0;z-index:80;pointer-events:auto;touch-action:none;
  font-family:Georgia,'Times New Roman',serif;color:#f3e9d2;overflow:hidden}
#cineRoot .cine-bar{position:absolute;left:0;right:0;height:0;background:#000;z-index:3;
  transition:height 1.1s cubic-bezier(.6,0,.3,1)}
#cineRoot .cine-bar.top{top:0}#cineRoot .cine-bar.bot{bottom:0}
#cineRoot.on .cine-bar{height:clamp(46px,12vh,104px)}
#cineRoot .cine-fade{position:absolute;inset:0;background:#000;opacity:1;z-index:2;pointer-events:none}
#cineRoot .cine-vig{position:absolute;inset:0;z-index:1;pointer-events:none;
  background:radial-gradient(ellipse at 50% 46%,transparent 52%,rgba(0,0,0,.52) 100%)}
#cineRoot .cine-title{position:absolute;left:0;right:0;top:30%;z-index:4;text-align:center;
  opacity:0;pointer-events:none;padding:0 16px}
#cineRoot .cine-title h1{margin:0;font-size:clamp(38px,9vw,92px);letter-spacing:.34em;
  text-indent:.34em;font-weight:400;color:#f6ecd4;text-shadow:0 2px 26px #000,0 0 3px #000}
#cineRoot .cine-title .rule{width:min(420px,62vw);height:1px;margin:14px auto;
  background:linear-gradient(90deg,transparent,#c9a24b,transparent)}
#cineRoot .cine-title .date{font-size:clamp(15px,3.4vw,24px);letter-spacing:.22em;text-indent:.22em;text-shadow:0 1px 12px #000}
#cineRoot .cine-title .place{margin-top:6px;font-size:clamp(12px,2.6vw,17px);font-style:italic;color:#d8cba6;text-shadow:0 1px 10px #000}
#cineRoot .cine-sub{position:absolute;left:0;right:0;bottom:0;z-index:4;text-align:center;
  padding:0 clamp(14px,7vw,120px) calc(env(safe-area-inset-bottom,0px) + 12px);
  font-size:clamp(14px,2.5vw,20px);line-height:1.35;color:#efe4c8;
  text-shadow:0 1px 8px #000;opacity:0;transition:opacity .45s ease;pointer-events:none}
#cineRoot .cine-dateline{position:absolute;left:0;right:0;top:calc(env(safe-area-inset-top,0px) + 10px);
  z-index:4;text-align:center;font-size:clamp(11px,2.2vw,14px);letter-spacing:.3em;text-indent:.3em;
  color:#cbbd97;opacity:0;transition:opacity .8s ease;pointer-events:none}
#cineRoot .cine-skip{position:absolute;right:calc(env(safe-area-inset-right,0px) + 14px);
  bottom:calc(env(safe-area-inset-bottom,0px) + 12px);z-index:5;min-width:92px;min-height:44px;
  padding:10px 16px;border:1px solid rgba(201,162,75,.65);border-radius:999px;
  background:rgba(8,6,3,.62);color:#f3e9d2;font:inherit;font-size:14px;letter-spacing:.08em;cursor:pointer}
#cineRoot .cine-skip:active{background:rgba(60,44,16,.8)}
@media (max-width:640px){#cineRoot .cine-skip{bottom:auto;
  top:calc(env(safe-area-inset-top,0px) + 54px)}}
@media (max-height:480px){#cineRoot.on .cine-bar{height:44px}
  #cineRoot .cine-sub{font-size:13px;padding-bottom:6px}
  #cineRoot .cine-title{top:22%}}
`;

export function playIntro(introIn: CinematicIntro, playerSide: 'a' | 'b' = 'a'): Promise<boolean> {
  // Side-aware variant (spec): swap the two army shots and use subtitleB
  // captions when the player commands side b. Data-only per battle.
  const intro: CinematicIntro = playerSide === 'b'
    ? { ...introIn, shots: introIn.shots.map(sh =>
        sh.subtitleB ? { ...sh, subtitle: sh.subtitleB } : sh) }
    : introIn;
  if (playerSide === 'b' && introIn.swapForSideB) {
    const [idA, idB] = introIn.swapForSideB;
    const iA = intro.shots.findIndex(sh => sh.id === idA);
    const iB = intro.shots.findIndex(sh => sh.id === idB);
    if (iA >= 0 && iB >= 0) [intro.shots[iA], intro.shots[iB]] = [intro.shots[iB], intro.shots[iA]];
  }
  if (playing) return playing;
  playing = (async () => {
    const [{ G, $ }, { scene, hemi, sun }, { groundH }] = await Promise.all([
      import('./core'), import('./scene'), import('./terrain')]);
    if (G.phase !== 'battle' || !G.units.length) { playing = null; return false; }

    // ---- snapshot everything the intro touches
    const camSnap = { ...G.cam };
    const timeSnap = G.battleTime, pausedSnap = G.paused, flagSnap = G.flagMode;
    const selSnap = G.selected;
    const sunSnap = { intensity: sun.intensity, color: sun.color.clone() };
    const hemiSnap = { intensity: hemi.intensity, color: hemi.color.clone(), ground: hemi.groundColor.clone() };
    const fogSnap = scene.fog instanceof THREE.FogExp2
      ? { density: scene.fog.density, color: scene.fog.color.clone() } : null;
    const bgSnap = scene.background instanceof THREE.Color ? scene.background.clone() : null;
    const hudSnap = HUD_IDS.map(id => {
      const el = document.getElementById(id);
      return { el, hidden: el?.classList.contains('hidden') ?? true };
    });
    const snaps: UnitSnap[] = G.units.map(u => ({
      u, x: u.x, z: u.z, speedNow: u.speedNow, reload: u.reload,
      men: u.men.map(m => ({ x: m.x, y: m.y, z: m.z })),
      banner: u.banner ? {
        pos: u.banner.position.clone(), rotY: u.banner.rotation.y,
        scale: u.banner.scale.x, visible: u.banner.visible,
        iconVisible: (u.banner.getObjectByName('bannerIcon') as THREE.Sprite | undefined)?.visible ?? null,
      } : null,
      guns: u.guns.map(g => g.group.position.clone()),
    }));

    // ---- overlay DOM (own styles; index.html untouched)
    if (!document.getElementById('cineStyle')) {
      const st = document.createElement('style'); st.id = 'cineStyle'; st.textContent = CSS;
      document.head.appendChild(st);
    }
    const root = document.createElement('div');
    root.id = 'cineRoot'; root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', `${intro.title} intro. Tap or press Escape to skip.`);
    root.innerHTML = `
      <div class="cine-vig"></div><div class="cine-fade"></div>
      <div class="cine-bar top"></div><div class="cine-bar bot"></div>
      <div class="cine-dateline">${intro.dateline}</div>
      <div class="cine-title"><h1>${intro.title}</h1><div class="rule"></div>
        <div class="date">${intro.dateline}</div><div class="place">${intro.place}</div></div>
      <div class="cine-sub" aria-live="polite"></div>
      <button class="cine-skip" type="button">Skip &#9656;</button>`;
    document.body.appendChild(root);
    const fadeEl = root.querySelector('.cine-fade') as HTMLElement;
    const subEl = root.querySelector('.cine-sub') as HTMLElement;
    const titleEl = root.querySelector('.cine-title') as HTMLElement;
    const dateEl = root.querySelector('.cine-dateline') as HTMLElement;
    const skipBtn = root.querySelector('.cine-skip') as HTMLButtonElement;

    // ---- hide HUD, freeze sim, quiet gamey markers, cold grade
    const canvasEl = document.querySelector('canvas') as HTMLCanvasElement | null;
    const canvasFilterSnap = canvasEl?.style.filter ?? '';
    if (canvasEl) {
      canvasEl.style.transition = 'filter 1.2s ease';
      canvasEl.style.filter = 'saturate(.68) contrast(1.06) brightness(.94)';
    }
    G.paused = true; G.selected = []; G.flagMode = 'subtle';
    for (const h of hudSnap) h.el?.classList.add('hidden');

    // ---- weather rig: rain points + mud puddles (mobile-count scaled)
    const coarse = window.matchMedia?.('(pointer:coarse)').matches;
    const low = G.quality === 'low' || coarse;
    const fx = new THREE.Group(); scene.add(fx);
    const rainN = low ? 900 : 2200;
    const rainPos = new Float32Array(rainN * 3);
    const rainSeed = new Float32Array(rainN);
    for (let i = 0; i < rainN; i++) {
      rainPos[i * 3] = (Math.random() - .5) * 280;
      rainPos[i * 3 + 1] = Math.random() * 75;
      rainPos[i * 3 + 2] = (Math.random() - .5) * 280;
      rainSeed[i] = .75 + Math.random() * .5;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    const streak = document.createElement('canvas'); streak.width = 8; streak.height = 32;
    const sg = streak.getContext('2d')!;
    const grad = sg.createLinearGradient(0, 0, 0, 32);
    grad.addColorStop(0, 'rgba(200,215,225,0)'); grad.addColorStop(.5, 'rgba(200,215,225,.85)');
    grad.addColorStop(1, 'rgba(200,215,225,0)');
    sg.fillStyle = grad; sg.fillRect(3, 0, 2, 32);
    const rainMat = new THREE.PointsMaterial({
      size: 2.4, map: new THREE.CanvasTexture(streak), transparent: true, opacity: 0,
      depthWrite: false, color: 0xc7d5dd, sizeAttenuation: true });
    const rain = new THREE.Points(rainGeo, rainMat);
    rain.frustumCulled = false; fx.add(rain);
    if (intro.mud) {
      const pudGeo = new THREE.CircleGeometry(1, 20);
      const pudMat = new THREE.MeshBasicMaterial({
        color: 0x2e2a20, transparent: true, opacity: .24, depthWrite: false });
      let s = 14151025;
      const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
      for (let i = 0; i < (low ? 26 : 46); i++) {
        const x = (rnd() - .5) * 175, z = -72 + rnd() * 132;
        const p = new THREE.Mesh(pudGeo, pudMat);
        p.rotation.x = -Math.PI / 2; p.rotation.z = rnd() * Math.PI;
        p.scale.set(2.2 + rnd() * 4.5, .9 + rnd() * 1.6, 1);
        p.position.set(x, groundH(x, z) + .07, z);
        p.renderOrder = 1; fx.add(p);
      }
    }
    // arrow volley silhouette (line trails on ballistic arcs)
    const arrowN = low ? 140 : 260;
    const arrowPos = new Float32Array(arrowN * 6);
    const arrowGeo = new THREE.BufferGeometry();
    arrowGeo.setAttribute('position', new THREE.BufferAttribute(arrowPos, 3));
    const arrows = new THREE.LineSegments(arrowGeo, new THREE.LineBasicMaterial({
      color: 0x1c1a16, transparent: true, opacity: .85 }));
    arrows.frustumCulled = false; arrows.visible = false; fx.add(arrows);
    interface Arrow { sx: number; sz: number; ex: number; ez: number; apex: number; delay: number }
    let arrowData: Arrow[] = []; let volleyStart = -1;
    const launchVolley = (from: 'a' | 'b') => {
      const shooters = snaps.filter(sn => sn.u.side === from);
      const targets = snaps.filter(sn => sn.u.side !== from);
      if (!shooters.length || !targets.length) return;
      const sz = shooters.reduce((a, sn) => a + sn.z, 0) / shooters.length;
      const tz = targets.reduce((a, sn) => a + sn.z, 0) / targets.length;
      arrowData = Array.from({ length: arrowN }, (_, i) => {
        const sn = shooters[i % shooters.length];
        const m = sn.men[Math.floor(Math.random() * sn.men.length)];
        const sx = m ? m.x : sn.x;
        return { sx, sz: sz + (Math.random() - .5) * 8,
          ex: sx * .82 + (Math.random() - .5) * 26, ez: tz + (Math.random() - .5) * 22,
          apex: 24 + Math.random() * 14, delay: Math.random() * .55 };
      });
      volleyStart = time; arrows.visible = true;
    };

    const audio = new CineAudio(); audio.start();
    const total = introDuration(intro);
    let time = 0, last = performance.now(), curShot = -1, done = false;
    let fadeOutAt = -1, closeDur = .7, closeWall = 0; // skip shortens the closing fade
    const firedCues = new Set<string>();
    const dawnStops = {
      bg0: new THREE.Color(0x77879a), bg1: new THREE.Color(0xaebac0),
      sun0: new THREE.Color(0xffb37a), sun1: new THREE.Color(0xe8e2d2),
    };
    const tmpColor = new THREE.Color();

    const restore = () => {
      for (const sn of snaps) {
        sn.u.x = sn.x; sn.u.z = sn.z; sn.u.speedNow = sn.speedNow; sn.u.reload = sn.reload;
        sn.u.men.forEach((m, i) => { m.x = sn.men[i].x; m.y = sn.men[i].y; m.z = sn.men[i].z; });
        if (sn.u.banner && sn.banner) {
          sn.u.banner.position.copy(sn.banner.pos);
          sn.u.banner.rotation.y = sn.banner.rotY;
          sn.u.banner.scale.setScalar(sn.banner.scale);
          sn.u.banner.visible = sn.banner.visible;
          const icon = sn.u.banner.getObjectByName('bannerIcon') as THREE.Sprite | undefined;
          if (icon && sn.banner.iconVisible !== null) icon.visible = sn.banner.iconVisible;
        }
        sn.u.guns.forEach((g, i) => g.group.position.copy(sn.guns[i]));
      }
      Object.assign(G.cam, camSnap);
      G.battleTime = timeSnap; G.paused = pausedSnap; G.flagMode = flagSnap; G.selected = selSnap;
      sun.intensity = sunSnap.intensity; sun.color.copy(sunSnap.color);
      hemi.intensity = hemiSnap.intensity; hemi.color.copy(hemiSnap.color);
      hemi.groundColor.copy(hemiSnap.ground);
      if (fogSnap && scene.fog instanceof THREE.FogExp2) {
        scene.fog.density = fogSnap.density; scene.fog.color.copy(fogSnap.color);
      }
      if (bgSnap) scene.background = bgSnap;
      for (const h of hudSnap) if (h.el) h.el.classList.toggle('hidden', h.hidden);
      if (canvasEl) canvasEl.style.filter = canvasFilterSnap;
    };

    return await new Promise<boolean>((resolve) => {
      const finish = () => {
        if (done) return; done = true;
        restore();
        scene.remove(fx);
        fx.traverse(o => {
          const mesh = o as THREE.Mesh;
          mesh.geometry?.dispose?.();
          const mat = (mesh as any).material as THREE.Material | undefined;
          (mat as any)?.map?.dispose?.(); mat?.dispose?.();
        });
        audio.stop();
        window.removeEventListener('keydown', onKey, true);
        skipFn = null; playing = null;
        delete (window as any).__cinematic;
        root.style.transition = 'opacity .55s ease'; root.style.opacity = '0';
        window.setTimeout(() => root.remove(), 600);
        resolve(true);
      };
      const beginClose = () => { if (fadeOutAt < 0) { fadeOutAt = time; closeDur = .3; closeWall = performance.now(); } };
      skipFn = beginClose;
      const startedAt = performance.now();
      const onTap = () => { if (performance.now() - startedAt > 600) beginClose(); };
      root.addEventListener('pointerdown', onTap);
      skipBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); beginClose(); });
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape' || ev.key === 'Enter') {
          ev.preventDefault(); ev.stopPropagation(); beginClose();
        }
      };
      window.addEventListener('keydown', onKey, true);
      (window as any).__cinematic = {
        get playing() { return !done; }, get time() { return time; },
        get shot() { return intro.shots[Math.max(0, curShot)]?.id; },
        duration: total, skip: beginClose,
      };
      requestAnimationFrame(() => root.classList.add('on'));

      const frame = (now: number) => {
        if (done) return;
        const dt = Math.min(.5, Math.max(0, (now - last) / 1000)); // real-time even on slow frames
        last = now;
        if (!document.hidden) time += dt;
        G.battleTime = timeSnap + time; // drives march/idle animation only
        const closing = fadeOutAt >= 0 || time >= total;
        if (closing && fadeOutAt < 0) { fadeOutAt = time; closeWall = now; }
        const closeT = fadeOutAt >= 0 ? clamp01((now - closeWall) / (closeDur * 1000)) : 0;

        const { shot, index, local, t } = shotAt(intro, Math.min(time, total - .001));
        if (index !== curShot) {
          curShot = index;
          subEl.style.opacity = '0';
          window.setTimeout(() => {
            if (!done && curShot === index) { subEl.textContent = shot.subtitle; subEl.style.opacity = '1'; }
          }, 180);
          dateEl.style.opacity = shot.titleCard ? '0' : '1';
        }
        // sound cues
        (shot.sound ?? []).forEach((cue, i) => {
          const key = `${index}:${i}`;
          if (local >= cue.at && !firedCues.has(key)) { firedCues.add(key); audio.cue(cue.kind); }
        });
        if (shot.volley && local >= shot.volley.at && volleyStart < 0) launchVolley(shot.volley.from);
        if (!shot.volley && volleyStart >= 0 && time - volleyStart > 3.4) {
          volleyStart = -1; arrows.visible = false;
        }

        // camera spline (final shot lands on the player's start camera)
        const keys = shot.endAtPlayerCam
          ? [...shot.cam.slice(0, -1), { ...camSnap }] : shot.cam;
        Object.assign(G.cam, sampleCam(keys, t));

        // weather: lerp from previous shot's values across this shot
        const prev = intro.shots[Math.max(0, index - 1)];
        const mix = (a: number | undefined, b: number | undefined, dflt: number) =>
          (a ?? dflt) + ((b ?? dflt) - (a ?? dflt)) * easeInOut(Math.min(1, t * 1.6));
        const rainV = index === 0 ? (shot.rain ?? 0) : mix(prev.rain, shot.rain, 0);
        const fogV = index === 0 ? (shot.fog ?? fogSnap?.density ?? .002)
          : mix(prev.fog, shot.fog, fogSnap?.density ?? .002);
        const dawnV = index === 0 ? (shot.dawn ?? 1) : mix(prev.dawn, shot.dawn, 1);
        rainMat.opacity = .5 * rainV;
        audio.setRain(rainV);
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.density = fogV;
          scene.fog.color.copy(tmpColor.copy(dawnStops.bg0).lerp(dawnStops.bg1, dawnV));
        }
        scene.background = tmpColor.copy(dawnStops.bg0).lerp(dawnStops.bg1, dawnV).clone();
        sun.intensity = .65 + dawnV * .95;
        sun.color.copy(tmpColor.copy(dawnStops.sun0).lerp(dawnStops.sun1, dawnV));
        hemi.intensity = .62 + dawnV * .45;
        // rain fall, wrapped around the camera target
        if (rainV > .02) {
          rain.visible = true;
          for (let i = 0; i < rainN; i++) {
            let y = rainPos[i * 3 + 1] - dt * 52 * rainSeed[i];
            if (y < 0) y += 75;
            rainPos[i * 3 + 1] = y;
            rainPos[i * 3] += dt * 6; // wind slant
            if (rainPos[i * 3] > 140) rainPos[i * 3] -= 280;
          }
          rain.position.set(G.cam.x, 0, G.cam.z);
          rainGeo.attributes.position.needsUpdate = true;
        } else rain.visible = false;

        // unit offsets for this shot (march / idle), exact restore at end
        const off = new Map<Unit, { dx: number; dz: number; speed: number }>();
        for (const mv of shot.moves ?? []) {
          const e = easeInOut(t);
          const dx = mv.from[0] + (mv.to[0] - mv.from[0]) * e;
          const dz = mv.from[1] + (mv.to[1] - mv.from[1]) * e;
          const dist = Math.hypot(mv.to[0] - mv.from[0], mv.to[1] - mv.from[1]);
          const speed = dist > .5 ? Math.max(.55, Math.min(2.2, dist / shot.dur * 1.7)) : 0;
          for (const sn of snaps)
            if (sn.u.side === mv.side && (!mv.defs || mv.defs.includes(sn.u.defKey)))
              off.set(sn.u, { dx, dz, speed });
        }
        for (const sn of snaps) {
          const o = off.get(sn.u) ?? { dx: 0, dz: 0, speed: 0 };
          sn.u.x = sn.x + o.dx; sn.u.z = sn.z + o.dz; sn.u.speedNow = o.speed;
          // archers at the aim during the volley silhouette
          if (shot.volley && sn.u.side === shot.volley.from && sn.u.def.missile) sn.u.reload = .5;
          else sn.u.reload = sn.reload;
          sn.u.men.forEach((m, i) => {
            m.x = sn.men[i].x + o.dx; m.z = sn.men[i].z + o.dz;
            m.y = groundH(m.x, m.z) + (sn.men[i].y - groundH(sn.men[i].x, sn.men[i].z));
          });
          sn.u.guns.forEach((g, i) => {
            g.group.position.set(sn.guns[i].x + o.dx, sn.guns[i].y, sn.guns[i].z + o.dz);
          });
          if (sn.u.banner) {
            const back = sn.u.def.mounted ? 2 : 3.2;
            const bx = sn.u.x - Math.sin(sn.u.facing) * back;
            const bz = sn.u.z + Math.cos(sn.u.facing) * back;
            sn.u.banner.position.set(bx, groundH(bx, bz) + (sn.u.def.mounted ? 1.2 : 0), bz);
            sn.u.banner.rotation.y = -sn.u.facing + Math.sin(time * 2.2 + sn.u.id) * .05;
            sn.u.banner.scale.setScalar(shot.bannerSide === sn.u.side ? 1.65 : .95);
            sn.u.banner.visible = true;
            const icon = sn.u.banner.getObjectByName('bannerIcon') as THREE.Sprite | undefined;
            if (icon) icon.visible = false; // cloth only, no game icon
          }
        }

        // arrows on arcs
        if (arrows.visible && volleyStart >= 0) {
          const flight = 2.3;
          arrowData.forEach((a, i) => {
            const at = clamp01((time - volleyStart - a.delay) / flight);
            const px = a.sx + (a.ex - a.sx) * at, pz = a.sz + (a.ez - a.sz) * at;
            const py = 2 + Math.sin(at * Math.PI) * a.apex + at * 1;
            const at2 = clamp01(at - .035);
            const qx = a.sx + (a.ex - a.sx) * at2, qz = a.sz + (a.ez - a.sz) * at2;
            const qy = 2 + Math.sin(at2 * Math.PI) * a.apex + at2;
            arrowPos.set([qx, qy, qz, px, py, pz], i * 6);
          });
          arrowGeo.attributes.position.needsUpdate = true;
        }

        // title card + fades (open, cut dips, close)
        titleEl.style.opacity = shot.titleCard
          ? String(clamp01(local / 1.1) * clamp01((shot.dur - local) / 1.1)) : '0';
        const openFade = 1 - clamp01(time / 1.2);
        const cutDip = shot.cut && local < .3 ? (1 - local / .3) * .85 : 0;
        fadeEl.style.opacity = String(Math.max(openFade, cutDip, easeInOut(closeT)));
        subEl.style.opacity = closeT > 0 ? '0' : subEl.style.opacity;
        skipBtn.style.opacity = closeT > 0 ? '0' : '1';

        if (closeT >= 1) { finish(); return; }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  })();
  return playing;
}
