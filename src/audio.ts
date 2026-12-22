// Synthesized WebAudio only - no external files. Starts after a user gesture.
export class BattleAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = false;
  private lastVolley = 0; private lastCannon = 0; private lastClash = 0;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }
  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setValueAtTime(m ? 0 : 0.55, this.ctx.currentTime);
  }
  private noiseBuffer(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * seconds)), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  /** Musket volley: many staggered cracks. volume 0..1 by distance. */
  volley(volume = 0.7, muskets = 30) {
    if (!this.ctx || !this.master || this.muted) return;
    const now = performance.now();
    if (now - this.lastVolley < 90) return;
    this.lastVolley = now;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const n = Math.min(26, Math.max(6, Math.floor(muskets * 0.6)));
    for (let i = 0; i < n; i++) {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer(0.16);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 1400; f.Q.value = 0.7;
      const g = ctx.createGain();
      const t = t0 + Math.random() * 0.22;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime((0.16 * volume) / Math.sqrt(n / 8), t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      src.connect(f).connect(g).connect(this.master);
      src.start(t); src.stop(t + 0.2);
    }
  }
  cannon(volume = 0.9) {
    if (!this.ctx || !this.master || this.muted) return;
    const now = performance.now();
    if (now - this.lastCannon < 120) return;
    this.lastCannon = now;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer(0.9);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(420, t); f.frequency.exponentialRampToValueAtTime(60, t + 0.7);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9 * volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.85);
    src.connect(f).connect(g).connect(this.master); src.start(t); src.stop(t + 0.95);
    const osc = ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(68, t); osc.frequency.exponentialRampToValueAtTime(34, t + 0.5);
    const og = ctx.createGain(); og.gain.setValueAtTime(0.5 * volume, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    osc.connect(og).connect(this.master); osc.start(t); osc.stop(t + 0.6);
  }
  drum() {
    if (!this.ctx || !this.master || this.muted) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer(0.09);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 320; f.Q.value = 1.4;
      const g = ctx.createGain(); const t = t0 + i * 0.19;
      g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      src.connect(f).connect(g).connect(this.master); src.start(t); src.stop(t + 0.12);
    }
  }
  bugle(good = true) {
    if (!this.ctx || !this.master || this.muted) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const notes = good ? [392, 523, 659, 784] : [523, 440, 349];
    notes.forEach((fr, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = fr;
      const g = ctx.createGain(); const t = t0 + i * 0.16;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.03);
      g.gain.setValueAtTime(0.16, t + 0.12); g.gain.linearRampToValueAtTime(0, t + 0.17);
      o.connect(g).connect(this.master!); o.start(t); o.stop(t + 0.2);
    });
  }
  /**
   * Melee clash texture: short metallic pings + shield thumps, density
   * scaled by how many men are in contact. Rate-capped so a whole
   * battle line is a texture, not a machine gun. volume by camera dist.
   */
  clash(volume = 0.5, fighters = 20) {
    if (!this.ctx || !this.master || this.muted) return;
    const now = performance.now();
    if (now - this.lastClash < 150) return;
    this.lastClash = now;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const n = Math.min(9, Math.max(2, Math.round(fighters / 7)));
    for (let i = 0; i < n; i++) {
      const t = t0 + Math.random() * 0.16;
      if (Math.random() < 0.62) {
        // blade/shield-metal ping: inharmonic partials, fast decay
        const base = 1900 + Math.random() * 2600;
        for (const mult of [1, 1.51, 2.32]) {
          const o = ctx.createOscillator(); o.type = 'square';
          o.frequency.value = base * mult;
          const g = ctx.createGain();
          const amp = (0.028 * volume) / mult;
          g.gain.setValueAtTime(amp, t);
          g.gain.exponentialRampToValueAtTime(0.0004, t + 0.09 + Math.random() * 0.06);
          o.connect(g).connect(this.master);
          o.start(t); o.stop(t + 0.18);
        }
      } else {
        // shield/wood thump
        const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer(0.09);
        const f = ctx.createBiquadFilter(); f.type = 'bandpass';
        f.frequency.value = 380 + Math.random() * 420; f.Q.value = 1.1;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.11 * volume, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
        src.connect(f).connect(g).connect(this.master);
        src.start(t); src.stop(t + 0.12);
      }
    }
  }
  thud(volume = 0.4) {
    if (!this.ctx || !this.master || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer(0.25);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 240;
    const g = ctx.createGain(); g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    src.connect(f).connect(g).connect(this.master); src.start(t); src.stop(t + 0.3);
  }
}
