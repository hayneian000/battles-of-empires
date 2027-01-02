// audio.ts - plays the battle. Sounds are baked by sound-bake.ts (no
// recordings, no downloads), then placed on the field: where you look
// from sets left and right, loudness, muffling, echo and the delay of
// sound crossing the field. Starts after a user gesture, as browsers ask.
// What makes a noise, and when, is battle-sound.ts.
import { SR, bakeAll, type Baked, type SoundName } from './sound-bake.ts';

type Placed = Exclude<SoundName, 'wind' | 'echo'>;
/** gain: loudness right beside it. half: metres at which that has halved.
 *  close: a small sound of men and horses, kept nearly free of echo. */
const MIX: Record<Placed, { gain: number; half: number; close?: true }> = {
  musket: { gain: .5, half: 75 }, volley: { gain: 1.15, half: 90 }, cannon: { gain: 1.25, half: 130 }, impact: { gain: .6, half: 60 },
  melee: { gain: .5, half: 42, close: true }, step: { gain: .34, half: 30, close: true }, gallop: { gain: .42, half: 50, close: true }, reload: { gain: .32, half: 24, close: true },
  march: { gain: .42, half: 65 }, charge: { gain: .45, half: 65 }, order: { gain: .42, half: 65 },
};
/** Most sounds playing at once; quiet ones give way first. */
const MAX_VOICES = 56;
const SOUND_SPEED = 343;

export interface Ear { x: number; y: number; z: number; yaw: number }
/** How a sound reaches the ear. Pure, for the tests. */
export function hear(name: Placed, x: number, z: number, ear: Ear): { metres: number; delay: number; gain: number; pan: number; cutoff: number; echo: number } {
  const m = MIX[name], dx = x - ear.x, dz = z - ear.z, metres = Math.hypot(dx, dz, ear.y);
  const side = dx * Math.cos(ear.yaw) + dz * Math.sin(ear.yaw); // metres to the right of the view
  return {
    metres, delay: metres / SOUND_SPEED, gain: m.gain / (1 + (metres / m.half) ** 1.35),
    pan: Math.max(-.85, Math.min(.85, side / (metres + 25))),
    cutoff: Math.max(500, 19000 / (1 + (metres / 110) ** 1.6)),
    echo: (m.close ? .06 : .16) + Math.min(.8, metres / 380),
  };
}

export class BattleAudio {
  muted = false;
  /** Set each frame by battle-sound.ts. */
  readonly ear: Ear = { x: 0, y: 90, z: 0, yaw: 0 };
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private field: AudioNode | null = null; private verb: ConvolverNode | null = null; private air: GainNode | null = null;
  private bank = new Map<SoundName, AudioBuffer[]>();
  private last = new Map<SoundName, number>();
  private voices = 0; private airLevel = 0; private lastDrum = -9;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      const ctx = this.ctx = new AC() as AudioContext;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(ctx.destination);
      this.buildField(ctx);
      this.bake();
      // the wind never stops by itself, so silence a hidden tab
      document.addEventListener('visibilitychange', () => { void (document.hidden ? ctx.suspend() : ctx.resume()); });
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }
  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setValueAtTime(m ? 0 : 1, this.ctx.currentTime);
  }
  /** Sounds ready so far, for QA. */
  get ready(): number { return [...this.bank.values()].reduce((n, b) => n + b.length, 0); }

  /** dry and echo -> gentle limiter -> soft ceiling, so a full battle never crackles. */
  private buildField(ctx: AudioContext) {
    const gain = (v: number) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const cut = (hz: number) => { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hz; return f; };
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -15; limit.knee.value = 9; limit.ratio.value = 7; limit.attack.value = .003; limit.release.value = .22;
    const ceiling = ctx.createWaveShaper(), curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) { const v = i / 1024 - 1, a = Math.abs(v); curve[i] = a < .6 ? v : Math.sign(v) * (.6 + .36 * Math.tanh((a - .6) / .36)); }
    ceiling.curve = curve;
    this.field = cut(38); this.field.connect(limit);
    this.verb = ctx.createConvolver(); this.verb.connect(cut(140)).connect(gain(1.1)).connect(limit);
    this.air = gain(0); this.air.connect(limit);
    limit.connect(gain(.95)).connect(ceiling).connect(this.master!);
  }

  /** In a worker, so the menu stays smooth; on the page if that fails. */
  private bake() {
    const slowly = async () => { for (const b of bakeAll()) { this.store(b.name, b.take); await new Promise(r => setTimeout(r)); } };
    try {
      const w = new Worker(new URL('./sound-worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<{ name: SoundName; take: Baked } | null>) => { if (e.data) this.store(e.data.name, e.data.take); else w.terminate(); };
      w.onerror = () => { w.terminate(); this.bank.clear(); void slowly(); };
    } catch { void slowly(); }
  }
  private store(name: SoundName, take: Baked) {
    const ctx = this.ctx!;
    if (name === 'echo') {
      // an echo must be at the device's own rate (often 48000) or the browser refuses it
      const k = SR / ctx.sampleRate, n = Math.floor((take[0].length - 1) / k), b = ctx.createBuffer(2, n, ctx.sampleRate);
      take.forEach((d, c) => { const y = b.getChannelData(c); for (let i = 0; i < n; i++) { const p = i * k, a = Math.floor(p); y[i] = d[a] + ((d[a + 1] ?? 0) - d[a]) * (p - a); } });
      this.verb!.buffer = b;
      return;
    }
    const b = ctx.createBuffer(take.length, take[0].length, SR);
    take.forEach((d, c) => b.getChannelData(c).set(d));
    if (name === 'wind') { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(this.air!); s.start(); return; }
    const takes = this.bank.get(name); if (takes) takes.push(b); else this.bank.set(name, [b]);
  }

  /** Wind: 0 in the menus, more the higher you are. */
  setAir(level: number) {
    if (!this.ctx || !this.air || Math.abs(level - this.airLevel) < .004) return;
    this.airLevel = level; this.air.gain.setTargetAtTime(level, this.ctx.currentTime, .4);
  }

  /** Plays a sound at a place on the field. */
  at(name: Placed, x: number, z: number, loud = 1) {
    const ctx = this.ctx, takes = this.bank.get(name);
    if (!ctx || !this.field || !this.verb || !takes || this.muted || ctx.state !== 'running') return;
    const h = hear(name, x, z, this.ear), g = h.gain * loud;
    if (g < .004 || this.voices >= MAX_VOICES || (this.voices > MAX_VOICES / 2 && g < .05)) return;
    let i = Math.floor(Math.random() * takes.length); // render-side only: never the sim's rng
    if (takes.length > 1 && i === this.last.get(name)) i = (i + 1) % takes.length; // not the same take twice running
    this.last.set(name, i);
    const src = ctx.createBufferSource(), far = ctx.createBiquadFilter(), vol = ctx.createGain(), pan = ctx.createStereoPanner(), echo = ctx.createGain();
    src.buffer = takes[i]; src.playbackRate.value = .94 + Math.random() * .12;
    far.type = 'lowpass'; far.Q.value = .5; far.frequency.value = h.cutoff; vol.gain.value = g; pan.pan.value = h.pan; echo.gain.value = h.echo;
    src.connect(far).connect(vol).connect(pan).connect(this.field); vol.connect(echo).connect(this.verb);
    src.start(ctx.currentTime + h.delay); this.voices++;
    src.onended = () => { this.voices--; for (const n of [src, far, vol, pan, echo]) n.disconnect(); };
  }

  /** Musket fire. A full volley is one baked sound; a rippling or thinned line is single shots. */
  volley(x: number, z: number, muskets: number) {
    if (muskets >= 12) { this.at('volley', x, z, Math.min(1.15, .6 + muskets / 90)); return; }
    for (let i = 0; i < Math.min(3, Math.ceil(muskets / 3)); i++) this.at('musket', x + (Math.random() - .5) * 16, z);
  }
  cannon(x: number, z: number) { this.at('cannon', x, z); }
  /** Your own drummers, always near you. 'order' answers a click, so it is short. */
  drum(call: 'order' | 'march' | 'charge' = 'order') {
    const now = this.ctx?.currentTime ?? 0;
    if (call === 'order' && now - this.lastDrum < 1.6) return;
    this.lastDrum = now;
    const e = this.ear; this.at(call, e.x, e.z, call === 'order' ? .7 : 1);
  }

  // ---- still the old synthesized sounds: the next pass replaces them
  private noiseBuffer(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * seconds)), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  bugle(good = true) {
    if (!this.ctx || !this.master || this.muted) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const notes = good ? [392, 523, 659, 784] : [523, 440, 349];
    notes.forEach((fr, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = fr;
      const g = ctx.createGain(); const t = t0 + i * 0.16;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.03);
      g.gain.setValueAtTime(0.09, t + 0.12); g.gain.linearRampToValueAtTime(0, t + 0.17);
      o.connect(g).connect(this.master!); o.start(t); o.stop(t + 0.2);
    });
  }
  /** Arrows leaving, charges landing, rocks falling. */
  thud(volume = 0.4) {
    if (!this.ctx || !this.master || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer(0.25);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 240;
    const g = ctx.createGain(); g.gain.setValueAtTime(volume * .55, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    src.connect(f).connect(g).connect(this.master); src.start(t); src.stop(t + 0.3);
  }
}
