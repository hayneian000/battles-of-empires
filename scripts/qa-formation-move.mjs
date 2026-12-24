// Formation-move proof sheet (lane N): top-down SVG snapshots from the
// real slot/separation/steering harness (tests/move-anim-harness.mjs),
// NOT an in-game screenshot. Panels: (1) 36m line folded to a 10m lane
// threading a 20m gap, (2) wheel 90deg in place, (3) about-face march.
// Usage: node scripts/qa-formation-move.mjs [out.svg]
// Default out: ~/workspace/empire-qa-artifacts/formation-move/proof.svg
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import * as H from '../tests/move-anim-harness.mjs';

const DT = 1 / 30;
const panels = [];

function runPanel(title, setup, seconds, view) {
  const frames = [];
  const u = setup();
  for (let step = 0; step < Math.round(seconds / DT); step++) {
    const t = step * DT;
    H.stepUnit(u, DT);
    if (step % 3 === 0) H.applySeparation([u], .1);
    if (step % Math.round(4 / DT) === 0)
      frames.push({ t, men: u.men.filter(m => m.alive).map(m => [m.x, m.z]),
        cx: u.x, cz: u.z, facing: u.facing });
  }
  frames.push({ t: seconds, men: u.men.filter(m => m.alive).map(m => [m.x, m.z]),
    cx: u.x, cz: u.z, facing: u.facing });
  panels.push({ title, frames, view });
  console.log(title, 'frames', frames.length,
    'final centre', u.x.toFixed(1), u.z.toFixed(1), 'facing', u.facing.toFixed(2));
}

// 1. Narrow gap (same fixture as tests/formation-move.test.mjs)
H.moveG.features = [
  { def: { kind: 'building', x: -45, z: 0, w: 70, d: 5, rot: 0 }, destroyed: false },
  { def: { kind: 'building', x: 45, z: 0, w: 70, d: 5, rot: 0 }, destroyed: false },
];
runPanel('1. Narrow gap: 36m line, lane fold half=5m, 20m gap', () => {
  const u = H.makeUnit('legionary', { count: 60, width: 36, x: 0, z: 35, facing: 0, seed: 61 });
  u._narrowHalf = 5;
  u.destX = 0; u.destZ = -55; u.hasDest = true; u.order = 'move';
  return u;
}, 64, { x0: -55, x1: 55, z0: -70, z1: 50, walls: true });

// 2. Wheel 90 degrees in place, wide line
H.moveG.features = [];
runPanel('2. Wheel 90deg in place: 36m line, width-capped rate', () => {
  const u = H.makeUnit('legionary', { count: 60, width: 36, facing: 0, seed: 31 });
  u.destFacing = Math.PI / 2;
  return u;
}, 16, { x0: -30, x1: 30, z0: -30, z1: 30 });

// 3. About-face march to own rear
runPanel('3. About-face march 45m to own rear (re-dress epoch)', () => {
  const u = H.makeUnit('legionary', { x: 0, z: 0, facing: 0, run: true, seed: 32 });
  u.destX = 0; u.destZ = 45; u.hasDest = true; u.order = 'move';
  return u;
}, 36, { x0: -30, x1: 30, z0: -20, z1: 65 });

const PW = 460, PH = 460, GAP = 16, HEAD = 44;
const W = panels.length * PW + (panels.length + 1) * GAP;
const HGT = PH + HEAD + GAP * 2;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${HGT}" viewBox="0 0 ${W} ${HGT}">\n`;
svg += `<rect width="${W}" height="${HGT}" fill="#101418"/>\n`;
svg += `<text x="${GAP}" y="26" fill="#e8eef4" font-family="sans-serif" font-size="17">` +
  `Formation movement proof (harness sim, top-down, north up; dots = men every 4s, fading = earlier)</text>\n`;
panels.forEach((panel, pi) => {
  const ox = GAP + pi * (PW + GAP), oy = HEAD + GAP;
  const { x0, x1, z0, z1 } = panel.view;
  const sx = (x) => ox + (x - x0) / (x1 - x0) * PW;
  const sz = (z) => oy + (z - z0) / (z1 - z0) * PH; // z south = down
  svg += `<rect x="${ox}" y="${oy}" width="${PW}" height="${PH}" fill="#1a2129" stroke="#3a4654"/>\n`;
  if (panel.view.walls) {
    for (const [wx, ww] of [[-80, 70], [10, 70]])
      svg += `<rect x="${sx(wx)}" y="${sz(-2.5)}" width="${sx(wx + ww) - sx(wx)}" ` +
        `height="${sz(2.5) - sz(-2.5)}" fill="#8a4b3a"/>\n`;
  }
  panel.frames.forEach((fr, fi) => {
    const last = fi === panel.frames.length - 1;
    const op = last ? .95 : .14 + .5 * (fi / panel.frames.length);
    const col = last ? '#ffd166' : '#7fb2e5';
    for (const [mx, mz] of fr.men)
      svg += `<circle cx="${sx(mx).toFixed(1)}" cy="${sz(mz).toFixed(1)}" r="${last ? 2.4 : 1.7}" fill="${col}" opacity="${op.toFixed(2)}"/>\n`;
    // facing tick from centre
    const fx = fr.cx + Math.sin(fr.facing) * 7, fz = fr.cz - Math.cos(fr.facing) * 7;
    svg += `<line x1="${sx(fr.cx)}" y1="${sz(fr.cz)}" x2="${sx(fx)}" y2="${sz(fz)}" ` +
      `stroke="${last ? '#ffd166' : '#7fb2e5'}" stroke-width="${last ? 2.4 : 1}" opacity="${op}"/>\n`;
  });
  svg += `<text x="${ox + 6}" y="${oy + PH - 8}" fill="#e8eef4" font-family="sans-serif" font-size="13">${esc(panel.title)}</text>\n`;
});
svg += '</svg>\n';

const out = process.argv[2] ||
  join(homedir(), 'workspace/empire-qa-artifacts/formation-move/proof.svg');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, svg);
console.log('wrote', out, svg.length, 'bytes');
