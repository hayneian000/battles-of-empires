// sound-bake.ts - every field sound, made from maths: no recordings, no
// downloads. Pure functions that fill sample arrays, so they run in a
// worker (sound-worker.ts), on the page, or in node for the tests.
// Tuned with Ian on the "Battle sound test" page (Dec 31 2026). Learnt
// there: steel, buckles and locks are filtered noise. Pure notes that
// fade slowly sound like a wind chime.

/** Samples a second of everything baked here. */
export const SR = 44100;
const TAU = Math.PI * 2;
type Rand = () => number;
export type SoundName = 'musket' | 'volley' | 'cannon' | 'impact' | 'melee' | 'step' | 'gallop'
  | 'reload' | 'march' | 'charge' | 'order' | 'wind' | 'echo';
/** One sound: one channel, or two (left, right). */
export type Baked = Float32Array[];

function rng(seed: number): Rand { let a = seed >>> 0 || 1; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const bell = (r: Rand) => (r() + r() + r() + r() - 2) * .87; // about normal, sd .5
const buf = (s: number) => new Float32Array(Math.ceil(s * SR));

// Biquad whose frequency can move: f is a number or a function of seconds.
function filt(x: Float32Array, type: 'lp' | 'hp' | 'bp', f: number | ((t: number) => number), q = .707): Float32Array {
  const y = new Float32Array(x.length), move = typeof f === 'function' ? f : null;
  let b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const set = (fr: number) => {
    const w = TAU * Math.min(SR * .45, Math.max(15, fr)) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
    if (type === 'lp') { b1 = (1 - c) / a0; b0 = b2 = b1 / 2; }
    else if (type === 'hp') { b1 = -(1 + c) / a0; b0 = b2 = -b1 / 2; }
    else { b0 = al / a0; b1 = 0; b2 = -b0; }
    a1 = -2 * c / a0; a2 = (1 - al) / a0;
  };
  if (typeof f === 'number') set(f);
  for (let i = 0; i < x.length; i++) {
    if (move && !(i & 31)) set(move(i / SR));
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
// Noise that starts at `at`, rises over `up`, and fades with time constant `fall`.
function hiss(len: number, r: Rand, at: number, up: number, fall: number): Float32Array {
  const y = buf(len), s = Math.floor(at * SR);
  for (let i = s; i < y.length; i++) { const t = (i - s) / SR; y[i] = (r() * 2 - 1) * Math.min(1, t / up) * Math.exp(-t / fall); }
  return y;
}
function add(y: Float32Array, x: Float32Array, g = 1, at = 0): Float32Array { const s = Math.floor(at * SR); for (let i = 0; i < x.length && i + s < y.length; i++) if (i + s >= 0) y[i + s] += x[i] * g; return y; }
function tone(y: Float32Array, at: number, f0: number, f1: number, glide: number, fall: number, g: number, ph = 0): void {
  for (let i = Math.floor(at * SR), n = 0, p = ph; i < y.length; i++, n++) {
    const t = n / SR, e = Math.exp(-t / fall); if (e < 1e-4) break;
    p += TAU * (f1 + (f0 - f1) * Math.exp(-t / glide)) / SR; y[i] += Math.sin(p) * e * g * Math.min(1, t / .0015);
  }
}
// Pressure wave of a gun: a sudden jump, then a dip below zero.
function blast(y: Float32Array, at: number, T: number, g: number): void { const s = Math.floor(at * SR), n = Math.floor(T * 9 * SR); for (let i = 0; i < n && s + i < y.length; i++) { const t = i / SR / T; y[s + i] += (1 - t) * Math.exp(-t) * g; } }
function squash(y: Float32Array, drive: number): Float32Array { for (let i = 0; i < y.length; i++) y[i] = Math.tanh(y[i] * drive); return y; }
function level(y: Float32Array, peak = .9): Float32Array {
  let m = 1e-9; for (const v of y) m = Math.max(m, Math.abs(v));
  const k = peak / m, f = Math.min(y.length, Math.floor(.03 * SR));
  for (let i = 0; i < y.length; i++) y[i] *= k * Math.min(1, (y.length - i) / f);
  return y;
}

// ---- guns
function musket(seed: number): Float32Array {
  const r = rng(seed), y = buf(1.1), at = .03 + r() * .02, k = .85 + r() * .35; // k: bigger charge, lower voice
  add(y, filt(hiss(.06, r, 0, .0004, .004), 'hp', 3200), .22);              // flint on steel
  add(y, filt(hiss(.12, r, .004, .01, .03), 'bp', 5200, .8), .1);           // pan fizz
  const b = buf(1.1);
  blast(b, at, .0011 * k, 1.5);
  add(b, filt(hiss(1.1, r, at, .0003, .009), 'hp', 1500), 1.5);   // crack
  add(b, filt(hiss(1.1, r, at, .0008, .045 * k), 'bp', t => 1900 / k * Math.exp(-t * 7) + 420, .5), 3.6);
  add(b, filt(hiss(1.1, r, at, .002, .085 * k), 'lp', 330 / k, .8), 1.15); // thump
  tone(b, at, 210 / k, 78 / k, .02, .055 * k, .34);
  squash(b, 1.5); add(y, b);
  const back = filt(b, 'lp', 1500);                                          // slap off the ground and trees
  for (let i = 0, t = .05; i < 4; i++) { t += .05 + r() * .11; add(y, back, .2 * Math.exp(-i * .5), t); }
  add(y, filt(hiss(1.1, r, at + .03, .05, .22), 'bp', t => 900 * Math.exp(-t * 2.2) + 180, .5), .16);
  return level(y);
}
// A company firing together: most on the word, a few late. Stereo, spread along the line.
function volley(seed: number, shots: Float32Array[], men = 34): Float32Array[] {
  const r = rng(seed), L = buf(2.9), R = buf(2.9);
  for (let i = 0; i < men; i++) {
    const late = r() < .16, t = .04 + Math.abs(bell(r)) * .16 + (late ? r() * .55 : 0) + r() * .03;
    const pan = (i / (men - 1) * 2 - 1) * .7, g = .5 + r() * .5, s = shots[Math.floor(r() * shots.length)];
    add(L, s, g * Math.cos((pan + 1) * Math.PI / 4), t); add(R, s, g * Math.sin((pan + 1) * Math.PI / 4), t);
  }
  const roll = filt(hiss(2.1, r, .08, .12, .3), 'lp', t => 520 * Math.exp(-t * 1.6) + 90, .7);
  add(L, roll, 1.5); add(R, roll, 1.5, .007);
  return pair(L, R, .3);
}
function pair(L: Float32Array, R: Float32Array, drive: number): Float32Array[] { // squash and level both sides together
  let m = 1e-9; squash(L, drive); squash(R, drive); for (const c of [L, R]) for (const v of c) m = Math.max(m, Math.abs(v));
  for (const c of [L, R]) for (let i = 0; i < c.length; i++) c[i] *= .9 / m * Math.min(1, (c.length - i) / 2000);
  return [L, R];
}
function cannon(seed: number): Float32Array {
  const r = rng(seed), len = 3.6, y = buf(len), k = .9 + r() * .3, at = .012;
  blast(y, at, .0052 * k, 2.1);
  add(y, filt(hiss(.4, r, at, .0004, .016), 'hp', 900), 2.2);
  add(y, filt(hiss(len, r, at, .001, .09 * k), 'bp', t => 950 * Math.exp(-t * 5) + 260, .5), 3.6); // the body of the bang
  add(y, filt(hiss(len, r, at, .0015, .14 * k), 'lp', t => 2600 * Math.exp(-t * 9) + 140, .7), 2.6);
  add(y, filt(hiss(len, r, at, .006, .34 * k), 'lp', 130 / k, .9), 2.1);
  tone(y, at, 120 / k, 41 / k, .07, .3 * k, .62);
  tone(y, at, 190 / k, 82 / k, .05, .16 * k, .5);                   // heard on phone speakers, which have no deep bass
  squash(y, 1.7);
  // the boom rolling away over the field, in uneven swells
  const roll = filt(hiss(len, r, .1, .15, .8), 'bp', t => 420 * Math.exp(-t * 1.1) + 90, .6);
  const n = 9, sw = Array.from({ length: n + 2 }, () => .35 + r());
  for (let i = 0; i < roll.length; i++) { const p = i / roll.length * n, a = Math.floor(p), f = p - a; roll[i] *= sw[a] * (1 - f) + sw[a + 1] * f; }
  return level(add(y, roll, 1.5));
}
function impact(seed: number): Float32Array { // round shot into earth, then clods coming down
  const r = rng(seed), y = buf(1.5);
  add(y, filt(hiss(1.5, r, 0, .001, .07), 'lp', t => 1500 * Math.exp(-t * 12) + 160), 3); tone(y, 0, 150, 58, .03, .08, .6);
  add(y, filt(hiss(1.5, r, .02, .06, .16), 'bp', 1900, .5), .9);
  for (let i = 0; i < 42; i++) { const c = filt(hiss(.05, r, 0, .001, .007 + r() * .01), 'bp', 300 + r() * 1500, 1); add(y, c, .5 * r(), .22 + r() * .9); }
  return level(squash(y, 1.3));
}
// ---- men and horses
function steel(r: Rand): Float32Array { // one blow: musket wood on wood, a dull clack of bayonet on barrel, or a short scrape
  // Steel is filtered noise that dies in hundredths of a second. Pure notes ring like a wind chime.
  const y = buf(.4), kind = r(), wood = (f: number, g: number) => {
    add(y, filt(hiss(.2, r, 0, .0006, .02), 'bp', f, 2.2), 3 * g); add(y, filt(hiss(.2, r, 0, .0005, .009), 'bp', f * 2.7, 1.2), 1.6 * g);
  };
  if (kind < .36) {
    const f = 1700 + r() * 1100;
    for (const m of [1, 1.62, 2.43]) add(y, filt(hiss(.2, r, 0, .0004, .010 + r() * .012), 'bp', f * m * (.94 + r() * .12), 5), 2.2 / m);
    add(y, filt(hiss(.05, r, 0, .0003, .003), 'hp', 2200), .9); wood(330 + r() * 250, .6);
  } else if (kind < .5) {
    const a = 1900 + r() * 900, b = a * (1.2 + r() * .4), d = .05 + r() * .07;
    add(y, filt(hiss(.4, r, 0, .015, d / 2), 'bp', t => a + (b - a) * Math.min(1, t / d), 1.8), .8);
  } else wood(260 + r() * 420, 1);
  return y;
}
function melee(seed: number): Float32Array[] {
  const r = rng(seed), L = buf(1), R = buf(1);
  for (let i = 0; i < 13; i++) { const s = steel(r), p = r(), g = .25 + r() * r(), t = r() * .5; add(L, s, g * (1 - p), t); add(R, s, g * p, t); }
  for (let i = 0; i < 6; i++) { const s = filt(hiss(.2, r, 0, .003, .035), 'lp', 380), p = r(), t = r() * .5; add(L, s, 1.1 * (1 - p), t); add(R, s, 1.1 * p, t); }
  return pair(L, R, 1);
}
function step(seed: number): Float32Array[] { // forty men putting a foot down nearly together, on grass
  const r = rng(seed), L = buf(.5), R = buf(.5);
  for (let i = 0; i < 40; i++) {
    const s = buf(.16), t = .06 + bell(r) * .05, p = r();
    tone(s, 0, 150, 85, .015, .014, .2); add(s, filt(hiss(.16, r, 0, .006, .024), 'bp', 450 + r() * 1200, .7), 1.5);
    add(L, s, 1 - p, t); add(R, s, p, t);
  }
  for (let i = 0; i < 7; i++) { const s = filt(hiss(.06, r, 0, .001, .006), 'bp', 2400 + r() * 1800, 2);  const p = r(), t = .05 + r() * .25; add(L, s, 1 - p, t); add(R, s, p, t); } // buckles
  return pair(L, R, .3);
}
function gallop(seed: number): Float32Array[] { // one stride of a troop: three beats and a gap, each horse out of step
  const r = rng(seed), L = buf(.85), R = buf(.85);
  for (let h = 0; h < 16; h++) {
    const o = r() * .42, p = r(), g = .5 + r() * .5;
    for (const b of [0, .09, .17]) {
      const s = buf(.2), f = 95 + r() * 60; tone(s, 0, f * 1.7, f, .012, .03, 1); add(s, filt(hiss(.2, r, 0, .002, .02), 'bp', 480 + r() * 1100, .7), 2.2);
      const t = o + b + r() * .02; add(L, s, g * (1 - p), t); add(R, s, g * p, t);
    }
  }
  return pair(L, R, .5);
}
function reload(seed: number): Float32Array[] { // ramrods, locks and cartridge boxes along the line
  const r = rng(seed), L = buf(2.2), R = buf(2.2);
  for (let i = 0; i < 26; i++) {
    const s = buf(.45), p = r(), t = r() * 1.7;
    if (r() < .5) { add(s, filt(hiss(.45, r, 0, .05, .08), 'bp', t => 2600 + t * 5200, 4), .9); add(s, filt(hiss(.06, r, 0, .0005, .008), 'bp', 1900, 3), .9, .2); }
    else { const f = 1300 + r() * 1700; add(s, filt(hiss(.05, r, 0, .0004, .004), 'bp', f, 2), 2); add(s, filt(hiss(.06, r, 0, .0005, .007), 'bp', f * .8, 3), 1.2, .03 + r() * .03); }
    add(L, s, 1 - p, t); add(R, s, p, t);
  }
  return pair(L, R, .6);
}
// ---- field drums
function hit(seed: number, hard: number): Float32Array {
  const r = rng(seed), y = buf(.42), f = 168 * (1 + bell(r) * .02);
  [[1, .1, 1], [1.59, .07, .6], [2.14, .05, .45], [2.65, .04, .25]].forEach(([m, d, g]) => tone(y, 0, f * m * 1.12, f * m, .012, d, g * (.5 + hard * .5)));
  add(y, filt(filt(hiss(.42, r, .001, .001, .05 + hard * .045), 'hp', 1400), 'lp', 7500), 2.9 * hard + .5); // gut snares
  add(y, filt(hiss(.03, r, 0, .0003, .003), 'hp', 2200), .8);
  return squash(y, 1.2);
}
// 'march' is 8 beats, 'charge' a fast roll that swells, 'order' a one-second answer to a click.
function drums(seed: number, kind: 'march' | 'charge' | 'order'): Float32Array[] {
  const r = rng(seed), beat = .6, len = kind === 'march' ? beat * 8 + .5 : kind === 'charge' ? 2.6 : 1.5, L = buf(len), R = buf(len), plan: [number, number][] = [];
  if (kind === 'march') {
    const flam = (b: number, h: number) => plan.push([b - .05, h * .4], [b, h]), roll = (b: number, n: number, h: number) => { for (let i = 0; i < n; i++) plan.push([b + i * .11, .28 + .1 * (i & 1)]); plan.push([b + n * .11, h]); };
    flam(.06, 1); flam(1, .8); roll(2, 5, .85); flam(3, .9); flam(4, 1); roll(4.5, 4, .7); flam(5.5, .7); roll(6, 8, 1); flam(7.45, .8);
  } else if (kind === 'order') for (const [b, h] of [[.05, .5], [.1, 1], [.5, .35], [.62, .4], [.74, .5], [.86, .6], [1, 1]]) plan.push([b, h]);
  else for (let t = 0, i = 0; t < 2; i++) { const p = t / 2; plan.push([(t + .02) / beat, .25 + p * .6 + (i % 4 ? 0 : .15)]); t += .085 - p * .03; }
  for (let d = 0; d < 4; d++) {
    const pan = .2 + d * .2, off = bell(r) * .012 + .015, set = [.25, .5, .75, 1].map((h, i) => hit(seed * 9 + d * 7 + i, h));
    for (const [b, h] of plan) { const s = set[Math.min(3, Math.floor(h * 3.99))], t = b * beat + off + bell(r) * .005, g = h * (.9 + r() * .2); add(L, s, g * (1 - pan), t); add(R, s, g * pan, t); }
  }
  return pair(L, R, .6);
}
function wind(seed: number): Float32Array[] { // loops: the end is blended into the start
  const len = 9, x = 1.5, out: Float32Array[] = [];
  for (let c = 0; c < 2; c++) {
    const r = rng(seed + c * 77), n = buf(len + x); let b = 0; for (let i = 0; i < n.length; i++) { b = b * .985 + (r() * 2 - 1) * .12; n[i] = b; }
    const a = r() * 6, y = filt(n, 'bp', t => 330 + 170 * Math.sin(t * .9 + a) + 90 * Math.sin(t * 2.3 + a), .7), z = buf(len), X = Math.floor(x * SR);
    for (let i = 0; i < z.length; i++) { const f = i < X ? i / X : 1; z[i] = y[i] * Math.sqrt(f) + (i < X ? y[i + z.length] * Math.sqrt(1 - f) : 0); }
    let m = 0; for (const v of z) m = Math.max(m, Math.abs(v)); for (let i = 0; i < z.length; i++) z[i] *= .9 / m; out.push(z);
  }
  return out;
}
// Echo of open country: a gap, a few slaps from tree lines, then a thin dark tail.
function echo(seed: number): Float32Array[] {
  const out: Float32Array[] = [];
  for (let c = 0; c < 2; c++) {
    const r = rng(seed + c * 31), y = buf(3.2), n = filt(hiss(3.2, r, .07, .16, .6), 'lp', t => 2300 * Math.exp(-t * 1.3) + 160, .6); add(y, n, .5);
    for (const t of [.09, .16, .27, .41, .6, .86]) add(y, filt(hiss(.12, r, 0, .004, .018), 'lp', 2000 - t * 1500), 1.5 * Math.exp(-t * 1.7), t + r() * .025);
    for (let i = 0; i < 1500; i++) y[y.length - 1 - i] *= i / 1500; out.push(y);
  }
  return out;
}

/** Every sound and how many versions of it, most needed first. */
export const BAKES: { name: SoundName; takes: number; make: (take: number, shots: Float32Array[]) => Baked }[] = [
  { name: 'echo', takes: 1, make: () => echo(8) },
  { name: 'musket', takes: 6, make: i => [musket(11 + i)] },
  { name: 'volley', takes: 4, make: (i, shots) => volley(40 + i, shots) },
  { name: 'cannon', takes: 4, make: i => [cannon(70 + i)] },
  { name: 'order', takes: 1, make: () => drums(5, 'order') },
  { name: 'march', takes: 1, make: () => drums(5, 'march') },
  { name: 'charge', takes: 1, make: () => drums(6, 'charge') },
  { name: 'wind', takes: 1, make: () => wind(7) },
  { name: 'step', takes: 5, make: i => step(130 + i) },
  { name: 'gallop', takes: 4, make: i => gallop(150 + i) },
  { name: 'impact', takes: 3, make: i => [impact(90 + i)] },
  { name: 'melee', takes: 7, make: i => melee(110 + i) },
  { name: 'reload', takes: 3, make: i => reload(170 + i) },
];

/** Bakes everything, handing over each finished take. */
export function* bakeAll(): Generator<{ name: SoundName; take: Baked }> {
  const shots: Float32Array[] = [];
  for (const b of BAKES) for (let i = 0; i < b.takes; i++) {
    const take = b.make(i, shots);
    if (b.name === 'musket') shots.push(take[0].slice()); // volleys are built from these
    yield { name: b.name, take };
  }
}
