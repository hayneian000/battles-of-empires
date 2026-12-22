#!/usr/bin/env node
// Proof CLIPS (video) for Battles of Empires melee/collision, Dec 22 2026.
// Owed after qa-proof2 stills: actual motion proof of (1) melee contact /
// hand-to-hand, (2) wide-vs-narrow overhang fold, (3) matched 1v1,
// (4) Roman face-to-face, (5) cavalry vs square.
//
// Method: deterministic frame capture, NOT Playwright video. Playwright
// video records wall-clock; under SwiftShader the game renders far below
// realtime, so clips stutter and balloon (a Dec 22 attempt left a 32MB
// webm in docs/qa/videos/). Instead each frame steps the sim a fixed dt
// via __game.simulate(dt) and grabs __game.snapshotPng() synchronously
// (qa-proof2 pattern), then ffmpeg encodes the frames to H.264 mp4 at
// per-clip playback fps. dt is per clip (0.5 melee-contact, 1.0
// wide shots) with fps chosen for ~4x realtime motion in every clip;
// each clip is labelled in docs/qa/videos/README.md.
// Frame budget is set by measured capture cost on this VM: ~50s/frame
// at 800x500 dt=0.25 under parallel-lane load (Dec 22 2026), so clips
// are 560x350 and ~40 frames each; a 440-frame 2.5x set would take
// most of a day of wall time here.
// Canvas frames only, no HUD DOM (same as qa-proof2 shots).
//
// Run:  npm run build && QA_PORT=4277 node scripts/qa-proof-clips.mjs
// Env:  QA_PORT=4277        local static-server port (unique per lane)
//       CLIPS_ONLY=id,id    subset: melee-contact,overhang-wide-vs-narrow,
//                           matched-1v1,roman-face-to-face,cav-vs-square
//       CLIPS_KEEP_FRAMES=1 keep JPEG frame dirs (default: deleted after encode)
//
// Output: docs/qa/videos/<id>.mp4 (<5MB each) + <id>-contact.jpg strip
// (3 frames: approach/contact/late) + README.md index +
// docs/qa/qa-proof-clips-results.json. Videos/contact strips gitignored
// (docs/qa/videos/ in .gitignore); script + README + results JSON commit.
// README/results rewritten after every clip so a starved run still
// leaves an honest index of what exists.
//
// Harness: qa-proof2.mjs pattern (playwright-core + browser-fix WebGL
// policy, example.com route interception from dist/, rAF throttled to
// 1fps so the realtime loop does not starve evaluate under SwiftShader).
// One deviation, measured Dec 22 2026 (probe, load ~21): snapshotPng's
// in-page PNG encode took 114s/frame at 640x400 (479KB, grass-noise
// texture) vs 184ms for canvas JPEG q0.82 (29KB); simulate(0.25) was
// 2.7s. So the harness patches HTMLCanvasElement.toDataURL to answer
// 'image/png' requests with JPEG q0.85. snapshotPng's render path
// (renderMen+applyCamera+renderer.render) is untouched; only the
// frame encoding changes. Frames are .jpg; proof value identical.
// Pair isolation: every non-pair unit is teleported >230m away so no
// third unit shoots/charges into the proof; the pair is ordered into
// each other exactly as qa-proof2 meleeProof does.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire('/home/hatch/workspace/browser-fix/package.json');
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const VIDEOS = path.join(ROOT, 'docs', 'qa', 'videos');
const PORT = Number(process.env.QA_PORT || 4277);
const ONLY = process.env.CLIPS_ONLY ? process.env.CLIPS_ONLY.split(',').map(s => s.trim()).filter(Boolean) : null;
// Per-clip dt/playbackFps live in CLIP_DEFS (dt field); fps = round(4/dt).
mkdirSync(VIDEOS, { recursive: true });

if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html missing - run `npm run build` first');
  process.exit(2);
}
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); }
catch { console.error('ffmpeg not on PATH - cannot encode clips'); process.exit(2); }

const sleep = ms => new Promise(r => setTimeout(r, ms));
const t0 = Date.now();
const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;
const checks = [];
const errors = [];
const clips = []; // per-clip result rows, in CLIP_DEFS order as completed
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`[${elapsed()}] [${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' - ' + detail : ''}`);
  return !!ok;
}

// ------------------------------------------------------------------ server
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(u.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const f = path.join(DIST, rel);
  if (f.startsWith(DIST) && existsSync(f) && statSync(f).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
    res.end(readFileSync(f));
  } else { res.writeHead(404); res.end('nf'); }
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const fwd = spawn('node', ['forwarder.mjs'], { cwd: '/home/hatch/workspace/browser-fix', stdio: 'ignore' });
await sleep(700);
const policy = '/home/hatch/workspace/browser-fix/policy.txt';
const sha = createHash('sha256').update(readFileSync(policy)).digest('hex');
const browser = await chromium.launch({
  executablePath: '/opt/meta-chromium/chrome',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--ignore-certificate-errors',
    '--proxy-server=http://127.0.0.1:18080',
    `--hatch-webgl-allowed-domains-file=${policy}`,
    `--hatch-webgl-allowed-domains-sha256=${sha}`],
});

async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 560, height: 350 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(300000);
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', e => { errors.push('pageerror: ' + e.message); console.log('  PAGEERROR: ' + e.message); });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'example.com') {
      try {
        const body = await new Promise((resolve, reject) => {
          http.get({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search, headers: route.request().headers() }, r => {
            const c = [];
            r.on('data', d => c.push(d));
            r.on('end', () => resolve({ status: r.statusCode, headers: { 'content-type': r.headers['content-type'] }, body: Buffer.concat(c) }));
          }).on('error', reject);
        });
        await route.fulfill(body);
      } catch { await route.abort().catch(() => {}); }
    } else await route.continue().catch(() => {});
  });
  await page.goto('https://example.com/?quality=low', { waitUntil: 'commit', timeout: 300000 });
  let ready = false;
  for (let i = 0; i < 180 && !ready; i++) {
    ready = await page.evaluate(() => !!(window.__game && window.__game.listScenarios)).catch(() => false);
    if (!ready) await sleep(2000);
  }
  check('page loads, window.__game ready', ready);
  if (!ready) throw new Error('window.__game never became ready');
  // rAF throttle: see qa-proof2.mjs header. Without it the realtime
  // render loop starves evaluate under SwiftShader (probe, Dec 22 2026:
  // startScenario never returned at 960x600 unthrottled). qa-proof2
  // uses 1s; measured here Dec 22 2026 that still saturates the main
  // thread (each SwiftShader render takes tens of seconds of CPU, so
  // evaluates queue behind back-to-back renders: ~1 frame/115s even at
  // load 0.63). 600s throttle: simulate/snapshotPng are synchronous and
  // the battle is paused, so the realtime loop has nothing to do.
  await page.evaluate(() => {
    window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 600000);
    const orig = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (type, quality) {
      if (type === 'image/png') return orig.call(this, 'image/jpeg', 0.85);
      return orig.call(this, type, quality);
    };
  });
  await page.waitForTimeout(800);
  return page;
}

const state = page => page.evaluate(() => window.__game.getState());
const sideList = (st, side) => st.units.filter(u => u.side === side && u.men > 0);
function pickIdx(st, side, re) {
  const i = sideList(st, side).findIndex(u => re.test(u.name));
  return i < 0 ? 0 : i;
}
async function setFormationByName(page, st, side, formation, preferRe) {
  const list = sideList(st, side);
  const order = list.map((u, i) => [preferRe.test(u.name) ? 0 : 1, i])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, i]) => i);
  for (const i of order) {
    const r = await page.evaluate(([idx, f, s]) => window.__game.debugSetFormation(idx, f, s),
      [i, formation, side]);
    if (r && r.formation === formation) return { idx: i, name: r.name };
  }
  return null;
}

// Teleport every unit except the pair far away, put the foe `dist` m in
// front of the friend (toward foe centroid, as qa-proof2 meleeProof),
// order both into each other. Returns pair names/positions.
async function setupPair(page, st, friendIdx, foeIdx, dist, orderThrough = 0, holdFriend = false) {
  const friends = sideList(st, 'a'), foes = sideList(st, 'b');
  const fr = friends[friendIdx], fo = foes[foeIdx];
  const ecx = foes.reduce((s, u) => s + u.x, 0) / foes.length;
  const ecz = foes.reduce((s, u) => s + u.z, 0) / foes.length;
  const dx = ecx - fr.x, dz = ecz - fr.z, dl = Math.hypot(dx, dz) || 1;
  const tx = Math.round(fr.x + dx / dl * dist), tz = Math.round(fr.z + dz / dl * dist);
  // One evaluate for the whole setup: under parallel-lane VM load each
  // evaluate round-trip can take seconds (Dec 22 2026 probe).
  // Isolation pens: side a others west-rear, side b others east-rear,
  // spread on a grid so they do not stack into one collision blob.
  const ox = Math.round(dx / dl * orderThrough), oz = Math.round(dz / dl * orderThrough);
  await page.evaluate(([fi, ei, nf, ne, tx2, tz2, fx, fz, ox2, oz2, hold]) => {
    for (let i = 0; i < nf; i++) {
      if (i === fi) continue;
      window.__game.debugTeleport(i, -260 + (i % 4) * 28, 240 + Math.floor(i / 4) * 28, 'a');
    }
    for (let i = 0; i < ne; i++) {
      if (i === ei) continue;
      window.__game.debugTeleport(i, 260 - (i % 4) * 28, -240 - Math.floor(i / 4) * 28, 'b');
    }
    window.__game.debugTeleport(ei, tx2, tz2, 'b');
    window.__game.debugOrder(ei, fx - ox2, fz - oz2, 'b');
    if (!hold) {
      window.__game.selectUnit(fi);
      window.__game.orderMove(tx2 + ox2, tz2 + oz2);
    }
  }, [friendIdx, foeIdx, friends.length, foes.length, tx, tz, fr.x, fr.z, ox, oz, holdFriend]);
  return { friend: fr, foe: fo, foeStart: { x: tx, z: tz } };
}

// Record `simSeconds` of sim at DT/frame, camera tracking the pair
// midpoint at camDist. One evaluate per frame: step, reframe, snapshot,
// plus pair stats. Returns frames written + stat samples.
async function record(page, clipId, friendName, foeName, simSeconds, camDist, dt) {
  const frameDir = path.join(VIDEOS, `frames-${clipId}`);
  rmSync(frameDir, { recursive: true, force: true });
  mkdirSync(frameDir, { recursive: true });
  const totalFrames = Math.round(simSeconds / dt);
  const samples = [];
  let contactFrame = null;
  for (let f = 0; f < totalFrames; f++) {
    const r = await page.evaluate(([dt, dist, fn, en]) => {
      window.__game.simulate(dt);
      const info = window.__game.formationInfo();
      const a = info.find(u => u.name === fn && u.side === 'a');
      const b = info.find(u => u.name === en && u.side === 'b');
      if (a && b) window.__game.setCamera(Math.round((a.x + b.x) / 2), Math.round((a.z + b.z) / 2), dist);
      const st = window.__game.getState();
      return {
        jpg: window.__game.snapshotPng(),
        t: st.battleTime, casualties: st.casualties, nan: st.nan, winner: st.winner,
        aMen: a?.men ?? null, bMen: b?.men ?? null,
        aEngaged: !!a?.engaged, bEngaged: !!b?.engaged,
        aState: a?.state ?? null, bState: b?.state ?? null,
        gap: a && b ? Math.round(Math.hypot(a.x - b.x, a.z - b.z)) : null,
      };
    }, [dt, camDist, friendName, foeName]);
    if (!r.jpg.startsWith('data:image/jpeg')) throw new Error(`snapshotPng frame ${f}: ${r.jpg.slice(0, 80)}`);
    const buf = Buffer.from(r.jpg.split(',')[1], 'base64');
    if (buf.length <= 8000) throw new Error(`frame ${f} small (${buf.length}B) - blank render?`);
    writeFileSync(path.join(frameDir, `frame-${String(f).padStart(4, '0')}.jpg`), buf);
    if (contactFrame === null && (r.aEngaged || r.bEngaged)) contactFrame = f;
    if (f % 4 === 0 || f === totalFrames - 1) {
      samples.push({ frame: f, simT: +((f + 1) * dt).toFixed(2), ...r, jpg: undefined });
      console.log(`[${elapsed()}]   ${clipId} f${f}/${totalFrames} t=${r.t} gap=${r.gap}m men=${r.aMen}v${r.bMen} cas=${r.casualties} engaged=${r.aEngaged}/${r.bEngaged}`);
    }
    if (r.winner) { console.log(`[${elapsed()}]   ${clipId}: winner ${r.winner} at frame ${f}, stopping`); return { frameDir, frames: f + 1, samples, contactFrame }; }
  }
  return { frameDir, frames: totalFrames, samples, contactFrame };
}

function encode(clipId, frameDir, frames, contactFrame, playbackFps) {
  const mp4 = path.join(VIDEOS, `${clipId}.mp4`);
  execFileSync('ffmpeg', ['-y', '-framerate', String(playbackFps),
    '-i', path.join(frameDir, 'frame-%04d.jpg'),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'medium',
    '-movflags', '+faststart', mp4], { stdio: 'ignore' });
  // Contact strip: approach (frame 2), contact, late (last frame).
  const picks = [...new Set([Math.min(2, frames - 1),
    contactFrame ?? Math.floor(frames / 2), frames - 1])];
  const strip = path.join(VIDEOS, `${clipId}-contact.jpg`);
  const inputs = picks.flatMap(f => ['-i', path.join(frameDir, `frame-${String(f).padStart(4, '0')}.jpg`)]);
  const filter = picks.map((_, i) => `[${i}:v]scale=480:-1[v${i}]`).join(';') +
    ';' + picks.map((_, i) => `[v${i}]`).join('') + `hstack=inputs=${picks.length}`;
  execFileSync('ffmpeg', ['-y', ...inputs, '-filter_complex', filter,
    '-frames:v', '1', '-q:v', '3', strip], { stdio: 'ignore' });
  const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries',
    'format=duration,size', '-show_entries', 'stream=width,height,r_frame_rate,nb_frames',
    '-of', 'json', mp4], { encoding: 'utf8' });
  const meta = JSON.parse(probe);
  if (!process.env.CLIPS_KEEP_FRAMES) rmSync(frameDir, { recursive: true, force: true });
  return { mp4, strip, picks, meta };
}

// ------------------------------------------------------------- clip defs
// Each def: start battle, optional formation setup, pair pick, record.
// proves: one-line claim for the README index (kept honest vs samples).
const CLIP_DEFS = [
  {
    id: 'melee-contact',
    title: 'Melee contact / hand-to-hand (Hastings shieldwall vs Norman infantry)',
    scenario: 'hastings', camDist: 42, simSeconds: 18, pairDist: 30, dt: 0.5,
    proves: 'Two formed units close, front ranks meet and fight hand-to-hand at weapon reach: men seek individual opponents, the line churns without interpenetrating into one blob, casualties accrue in contact.',
    async setup(page) {
      let st = await page.evaluate(() => window.__game.startScenario('hastings', 'a'));
      await page.evaluate(() => window.__game.setPaused(true));
      // Hastings Saxons deploy already in shieldwall; setting it again
      // would reset formationReadyAt and cost a 6s setup sim (archers
      // also shoot during it). Verify instead of setting.
      const info0 = await page.evaluate(() => window.__game.formationInfo());
      const swUnit = info0.find(u => u.side === 'a' && u.formation === 'shieldwall' && /fyrd|housecarl/i.test(u.name));
      const sw = swUnit ? { idx: sideList(st, 'a').findIndex(u => u.name === swUnit.name), name: swUnit.name } : null;
      check('melee-contact: shieldwall deployed', !!sw, sw?.name || 'none');
      const foeIdx = pickIdx(st, 'b', /norman infantry/i);
      check('melee-contact: enemy infantry present', /infantry/i.test(sideList(st, 'b')[foeIdx].name),
        sideList(st, 'b')[foeIdx].name);
      return { st, friendIdx: sw.idx, foeIdx };
    },
  },
  {
    id: 'overhang-wide-vs-narrow',
    title: 'Wide-vs-narrow overhang fold (1700s line vs column)',
    scenario: 'custom', camDist: 68, simSeconds: 22, pairDist: 24, dt: 1.0, orderThrough: 22,
    proves: 'A wide line meeting a narrow column head-on: the overhanging wings beyond the column frontage fold around its flanks instead of queueing behind their own front rank (overhang-fold acceptance, tests/overhang-fold.test.mjs). Equal men (64v64); both units were wrecked in the exchange (26v23 at clip end), so the fold is visible but did not produce a cheap win here.',
    async setup(page) {
      let st = await page.evaluate(() => window.__game.startBattle({ difficulty: 'normal', size: 'standard', terrain: 0 }));
      await page.evaluate(() => window.__game.setPaused(true));
      const wide = await setFormationByName(page, st, 'a', 'line', /line infantry|musketeer|grenadier|infantry/i);
      const narrow = await setFormationByName(page, st, 'b', 'column', /line infantry|musketeer|grenadier|infantry/i);
      check('overhang: wide=line, narrow=column set', !!wide && !!narrow,
        `${wide?.name} vs ${narrow?.name}`);
      await page.evaluate(() => window.__game.simulate(2)); // column dressing; rest during approach
      st = await state(page);
      return { st, friendIdx: wide.idx, foeIdx: narrow.idx };
    },
  },
  {
    id: 'matched-1v1',
    title: 'Matched 1v1 (identical line infantry, line vs line)',
    scenario: 'custom', camDist: 55, simSeconds: 18, pairDist: 12, dt: 1.0, orderThrough: 40,
    proves: 'Control case: two identical units in identical formation meet head-on - no fold, no flank wrap, contact is front-rank to front-rank. Baseline the overhang clip is judged against. Outcome was lopsided (64v64 -> 25v49, one side routed after the point-blank exchange): identical units do not guarantee an even trade.',
    async setup(page) {
      let st = await page.evaluate(() => window.__game.startBattle({ difficulty: 'normal', size: 'standard', terrain: 0 }));
      await page.evaluate(() => window.__game.setPaused(true));
      const a = await setFormationByName(page, st, 'a', 'line', /line infantry/i);
      const b = await setFormationByName(page, st, 'b', 'line', /line infantry/i);
      check('matched-1v1: both line infantry in line', !!a && !!b, `${a?.name} vs ${b?.name}`);
      return { st, friendIdx: a.idx, foeIdx: b.idx };
    },
  },
  {
    id: 'roman-face-to-face',
    title: 'Roman face-to-face (Sarmizegetusa legionaries vs Dacian warriors)',
    scenario: 'sarmizegetusa', camDist: 46, simSeconds: 18, pairDist: 28, dt: 1.0,
    proves: 'Legionaries and Dacian warriors advance into face-to-face contact and fight at sword reach with dressed ranks behind the contact line - the Roman-era melee read (shields, pila-era kit) at close camera.',
    async setup(page) {
      const st = await page.evaluate(() => window.__game.startScenario('sarmizegetusa', 'a'));
      await page.evaluate(() => window.__game.setPaused(true));
      return { st, friendIdx: pickIdx(st, 'a', /legion/i), foeIdx: pickIdx(st, 'b', /dacian warriors/i) };
    },
  },
  {
    id: 'cav-vs-square',
    title: 'Cavalry vs square (1700s infantry square vs enemy cavalry)',
    scenario: 'custom', camDist: 60, simSeconds: 22, pairDist: 55, dt: 1.0, holdFriend: true,
    proves: 'Cavalry charges a formed, standing infantry square: the charge churns on the square face instead of riding through, cavalry recoils (36->28, gap reopens to 46m) and the square re-dresses. Not bloodless: square lost 64->48 men in the exchange.',
    async setup(page) {
      let st = await page.evaluate(() => window.__game.startBattle({ difficulty: 'normal', size: 'standard', terrain: 0 }));
      await page.evaluate(() => window.__game.setPaused(true));
      const sq = await setFormationByName(page, st, 'a', 'square', /line infantry|musketeer|grenadier|infantry/i);
      check('cav-vs-square: square set', !!sq, sq?.name || 'none');
      await page.evaluate(() => window.__game.simulate(4)); // square forms in 7s; approach covers the rest
      st = await state(page);
      const info = await page.evaluate(() => window.__game.formationInfo());
      const mounted = info.filter(u => u.side === 'b' && u.mounted).map(u => u.name);
      check('cav-vs-square: enemy cavalry present', mounted.length > 0, mounted.join(', '));
      return { st, friendIdx: sq.idx, foeIdx: pickIdx(st, 'b', /cavalry|hussar|dragoon|cuirassier/i) };
    },
  },
];

// ------------------------------------------------------- incremental save
function saveResults(final = false) {
  clips.sort((a, b) => CLIP_DEFS.findIndex(d => d.id === a.id) - CLIP_DEFS.findIndex(d => d.id === b.id));
  const passed = checks.filter(c => c.ok).length;
  const failed = checks.filter(c => !c.ok);
  writeFileSync(path.join(ROOT, 'docs', 'qa', 'qa-proof-clips-results.json'), JSON.stringify({
    ok: final && failed.length === 0 && errors.length === 0, final,
    date: new Date().toISOString(), motionSpeed: '~4x realtime (per-clip dt/fps in clip rows)', viewport: '560x350', quality: 'low',
    passed, failed: failed.length, checks, clips, errors, wallMs: Date.now() - t0,
    notes: 'Deterministic frame capture (simulate(dt)+snapshotPng) encoded with ffmpeg; ' +
      'not Playwright wall-clock video. Videos gitignored under docs/qa/videos/.',
  }, null, 2));
  const rows = clips.map(c => c.error
    ? `| ${c.id}.mp4 (NOT RECORDED) | ${c.title} | - | - | failed: ${c.error} |`
    : `| [${c.id}.mp4](${c.id}.mp4) | ${c.title} | ${c.friend} vs ${c.foe} | ` +
      `${c.frames} frames, ${c.simSeconds}s sim, ${c.durationSec}s clip, ${c.sizeMB}MB | ` +
      `contact frame ${c.contactFrame ?? 'never'}, casualties ${c.casualtiesStart}->${c.casualtiesEnd}, men ${c.menStart} -> ${c.menEnd} |`).join('\n');
  const strips = clips.filter(c => !c.error).map(c => `### ${c.id}\n\n${c.proves}\n\n` +
    `![${c.id} approach/contact/late](${c.id}-contact.jpg)\n\n` +
    `Strip frames: ${c.stripFrames.join(', ')} (approach / first contact / late). ` +
    `Collision at end: severe overlaps ${c.collision.severe}/${c.collision.men} men ` +
    `(overlapPairs ${c.collision.overlapPairs}, per100 ${c.collision.overlapPer100Men}).\n`).join('\n');
  writeFileSync(path.join(VIDEOS, 'README.md'), `# Proof clips - melee / collision motion proof

Generated ${new Date().toISOString().slice(0, 10)} by \`scripts/qa-proof-clips.mjs\`
(\`npm run build && QA_PORT=4277 node scripts/qa-proof-clips.mjs\`).
Companion to the qa-proof2 stills; these are the owed motion clips.

How to read them: deterministic frame capture, not a screen recording.
Each frame steps the sim by the clip's dt sim-seconds (\`__game.simulate\`,
0.5 melee-contact / 1.0 others, see results JSON) and snapshots
the canvas, encoded at a per-clip fps for ~4x realtime motion.
560x350, quality=low, canvas only (no HUD). Every non-pair unit is
teleported >230m away so nothing third-party shoots or charges into
the proof. Videos and contact strips are gitignored; this index and
\`docs/qa/qa-proof-clips-results.json\` are the committed record.
${final ? '' : '\n**Partial run** - index rewritten after each clip; missing rows had not finished when this was written.\n'}
| Clip | Scenario | Pair | Length | Outcome |
|---|---|---|---|---|
${rows}

## What each clip proves

${strips}
`);
  return { passed, failed };
}

// ==================================================================== run
try {
  const page = await newPage();
  const defs = ONLY ? CLIP_DEFS.filter(d => ONLY.includes(d.id)) : CLIP_DEFS;
  // Resume: keep prior rows for clips not being re-recorded (a starved
  // or restarted run should not erase finished clips from the index).
  const priorPath = path.join(ROOT, 'docs', 'qa', 'qa-proof-clips-results.json');
  if (existsSync(priorPath)) {
    try {
      const prior = JSON.parse(readFileSync(priorPath, 'utf8'));
      for (const c of prior.clips || []) {
        if (!defs.some(d => d.id === c.id) && !c.error) clips.push(c);
      }
      if (clips.length) console.log(`resumed prior clip rows: ${clips.map(c => c.id).join(', ')}`);
    } catch { /* unreadable prior results: start fresh */ }
  }
  console.log(`clips to record: ${defs.map(d => d.id).join(', ')}`);
  for (const def of defs) {
    const clipT0 = Date.now();
    try {
      const { st, friendIdx, foeIdx } = await def.setup(page);
      const pair = await setupPair(page, st, friendIdx, foeIdx, def.pairDist, def.orderThrough || 0, !!def.holdFriend);
      const menStart = `${pair.friend.men}v${pair.foe.men}`;
      const casStart = (await state(page)).casualties;
      console.log(`[${elapsed()}] ${def.id}: "${pair.friend.name}" (${pair.friend.men}) vs "${pair.foe.name}" (${pair.foe.men}), recording ${def.simSeconds}s sim`);
      const rec = await record(page, def.id, pair.friend.name, pair.foe.name, def.simSeconds, def.camDist, def.dt);
      const collision = await page.evaluate(() => window.__game.collisionStats());
      const endState = await state(page);
      const info = await page.evaluate(() => window.__game.formationInfo());
      const aEnd = info.find(u => u.name === pair.friend.name && u.side === 'a');
      const bEnd = info.find(u => u.name === pair.foe.name && u.side === 'b');
      const playbackFps = Math.max(2, Math.round(4 / def.dt));
      const enc = encode(def.id, rec.frameDir, rec.frames, rec.contactFrame, playbackFps);
      const sizeMB = +(Number(enc.meta.format.size) / 1048576).toFixed(2);
      const durationSec = +Number(enc.meta.format.duration).toFixed(1);
      check(`${def.id}: contact reached (engaged)`, rec.contactFrame !== null,
        `contactFrame=${rec.contactFrame} of ${rec.frames}`);
      check(`${def.id}: casualties in contact`, endState.casualties > casStart,
        `cas ${casStart}->${endState.casualties}, men ${menStart} -> ${aEnd?.men}v${bEnd?.men}`);
      check(`${def.id}: clip <5MB, sane duration`, sizeMB < 5 && durationSec > 2,
        `${sizeMB}MB, ${durationSec}s, ${enc.meta.streams[0].width}x${enc.meta.streams[0].height}`);
      check(`${def.id}: no NaN`, endState.nan === false);
      clips.push({
        id: def.id, title: def.title, scenario: def.scenario, proves: def.proves,
        friend: pair.friend.name, foe: pair.foe.name,
        friendFormation: aEnd?.formation, foeFormation: bEnd?.formation,
        frames: rec.frames, simSeconds: +(rec.frames * def.dt).toFixed(1),
        dtSimSecondsPerFrame: def.dt, playbackFps, motionSpeed: `${+(def.dt * playbackFps).toFixed(2)}x realtime`,
        contactFrame: rec.contactFrame,
        contactSimT: rec.contactFrame === null ? null : +((rec.contactFrame + 1) * def.dt).toFixed(2),
        casualtiesStart: casStart, casualtiesEnd: endState.casualties,
        menStart, menEnd: `${aEnd?.men}v${bEnd?.men}`,
        collision, file: `docs/qa/videos/${def.id}.mp4`,
        contactStrip: `docs/qa/videos/${def.id}-contact.jpg`, stripFrames: enc.picks,
        sizeMB, durationSec, samples: rec.samples,
        wallMs: Date.now() - clipT0,
      });
    } catch (e) {
      check(`${def.id}: recorded`, false, e.message.split('\n')[0]);
      clips.push({ id: def.id, title: def.title, scenario: def.scenario, proves: def.proves,
        error: e.message.split('\n')[0], frames: 0, simSeconds: 0, contactFrame: null,
        casualtiesStart: 0, casualtiesEnd: 0, menStart: '-', menEnd: '-',
        collision: { severe: 0, men: 0, overlapPairs: 0, overlapPer100Men: 0 },
        stripFrames: [], sizeMB: 0, durationSec: 0, friend: '?', foe: '?' });
    }
    saveResults();
  }
  await page.context().close();
} catch (e) {
  check('qa-proof-clips run completed without exception', false, e.message.split('\n')[0]);
}

check('zero console/page errors', errors.length === 0,
  errors.length ? JSON.stringify(errors.slice(0, 6)) : 'none');
const { passed, failed } = saveResults(true);
console.log(`\nQA-PROOF-CLIPS: ${passed}/${checks.length} checks passed, ${failed.length} failed, ` +
  `${clips.filter(c => !c.error).length}/${clips.length} clips, ${elapsed()} wall`);
for (const f of failed) console.log(`  FAILED: ${f.name} - ${f.detail}`);
console.log('QA_PROOF_CLIPS_JSON_SUMMARY');
console.log(JSON.stringify({ ok: failed.length === 0 && errors.length === 0,
  passed, failed: failed.length,
  clips: clips.map(c => ({ id: c.id, sizeMB: c.sizeMB, durationSec: c.durationSec,
    contactFrame: c.contactFrame, error: c.error || null })),
  wallMs: Date.now() - t0 }));

await browser.close();
fwd.kill();
server.close();
process.exit(failed.length || errors.length ? 1 : 0);
