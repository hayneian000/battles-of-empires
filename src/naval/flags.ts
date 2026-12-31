// flags.ts - naval ensigns of 1775 to 1783, drawn on a canvas. The British
// union has no red saltire (that came in 1801), the Americans fly the Grand
// Union, and Spain the Burgundy cross used at sea until 1785.
import * as THREE from 'three';
import type { FactionId } from './navies.ts';

const W = 180, H = 108;
type Pen = CanvasRenderingContext2D;
const box = (g: Pen, color: string, x: number, y: number, w: number, h: number) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
function line(g: Pen, color: string, width: number, ...p: number[]): void {
  g.strokeStyle = color; g.lineWidth = width; g.beginPath();
  for (let i = 0; i < p.length; i += 4) { g.moveTo(p[i], p[i + 1]); g.lineTo(p[i + 2], p[i + 3]); }
  g.stroke();
}
function union(g: Pen, w: number, h: number): void {
  g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip();
  box(g, '#1f3a6e', 0, 0, w, h);
  line(g, '#f4efe2', h * .2, 0, 0, w, h, 0, h, w, 0);
  line(g, '#f4efe2', h * .34, w / 2, 0, w / 2, h, 0, h / 2, w, h / 2);
  line(g, '#b8262b', h * .2, w / 2, 0, w / 2, h, 0, h / 2, w, h / 2);
  g.restore();
}
const DRAW: Record<FactionId, (g: Pen) => void> = {
  britain(g) { box(g, '#b8262b', 0, 0, W, H); union(g, W * .45, H * .5); },
  us(g) { for (let i = 0; i < 13; i++) box(g, i % 2 ? '#f4efe2' : '#b8262b', 0, H * i / 13, W, H / 13 + 1); union(g, W * .42, H * 7 / 13); },
  france(g) {
    box(g, '#f7f3e6', 0, 0, W, H);
    // Scattered gold lilies, so white cloth never reads as surrender.
    g.fillStyle = '#cf9a2b';
    const petal = (x: number, y: number, rx: number, ry: number, a: number) => { g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, 7); g.fill(); };
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4 + r % 2; i++) {
      const x = W * ((i + .5) / (4 + r % 2)), y = H * (.19 + r * .31);
      petal(x, y - 4, 4, 12, 0); petal(x - 8, y - 1, 3.4, 9, -.55); petal(x + 8, y - 1, 3.4, 9, .55);
      box(g, '#cf9a2b', x - 9, y + 4, 18, 3); petal(x, y + 10, 2.4, 6, 0);
    }
  },
  spain(g) {
    box(g, '#f5f0df', 0, 0, W, H);
    line(g, '#b3202a', 13, 14, 8, W - 14, H - 8, 14, H - 8, W - 14, 8);
    g.strokeStyle = '#b3202a'; g.lineWidth = 6; // ragged edges of the cross
    for (let i = 1; i < 8; i++) for (const up of [0, 1]) {
      const x = 14 + (W - 28) * i / 8, y = up ? H - 8 - (H - 16) * i / 8 : 8 + (H - 16) * i / 8;
      g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x, y + 12); g.stroke();
    }
  },
  dutch(g) { box(g, '#b1282d', 0, 0, W, H); box(g, '#f5f1e4', 0, H / 3, W, H / 3); box(g, '#26437c', 0, H * 2 / 3, W, H / 3 + 1); },
};
const canvases = new Map<FactionId, HTMLCanvasElement>(), textures = new Map<FactionId, THREE.Texture>();
export function flagCanvas(id: FactionId): HTMLCanvasElement {
  let c = canvases.get(id);
  if (!c) {
    c = document.createElement('canvas'); c.width = W; c.height = H;
    DRAW[id](c.getContext('2d')!);
    canvases.set(id, c);
  }
  return c;
}
export function flagTexture(id: FactionId): THREE.Texture {
  let t = textures.get(id);
  if (!t) { t = new THREE.CanvasTexture(flagCanvas(id)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; textures.set(id, t); }
  return t;
}
