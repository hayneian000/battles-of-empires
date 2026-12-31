// Historical faction flags, drawn procedurally on canvas (original art,
// historical designs). Ian Dec 21 2026: "the enemy and my flag always look
// the same I am always red, enemy blue. If I am england, my flag should be
// the medieval english flag". Player identification is outline/ring/pennant,
// never recoloring the faction.

export type FlagKey =
  | 'rome' | 'dacia' | 'wallachia' | 'moldavia' | 'hungary' | 'ottoman'
  | 'ottoman1877' | 'romania1877' | 'anglosaxon' | 'normandy' | 'scotland'
  | 'england' | 'france' | 'polandLithuania' | 'teutonic' | 'redcoats'
  | 'bluecoats' | 'attackers' | 'defenders' | 'grandUnion' | 'plainColours';

export const FLAG_INFO: Record<FlagKey, { label: string; primary: string }> = {
  rome: { label: 'Rome - SPQR', primary: '#a52a22' },
  dacia: { label: 'Dacia - draco', primary: '#5d6b4a' },
  wallachia: { label: 'Wallachia - eagle & cross', primary: '#2e4a7a' },
  moldavia: { label: 'Moldavia - aurochs head', primary: '#7a2e2e' },
  hungary: { label: 'Hungary - Arpad stripes', primary: '#a03028' },
  ottoman: { label: 'Ottoman - crescent', primary: '#1e6b4a' },
  ottoman1877: { label: 'Ottoman 1877 - red crescent', primary: '#b02020' },
  romania1877: { label: 'Romania 1877 - tricolour', primary: '#2e4a8a' },
  anglosaxon: { label: 'Anglo-Saxon England - Wessex dragon', primary: '#8a1f1f' },
  normandy: { label: 'Normandy - two gold lions', primary: '#a52a22' },
  scotland: { label: 'Scotland - saltire', primary: '#2e5aa8' },
  england: { label: 'England - royal arms, three lions', primary: '#a52a22' },
  france: { label: 'France - fleur-de-lis', primary: '#243a7a' },
  polandLithuania: { label: 'Poland-Lithuania - eagle & knight', primary: '#a52a22' },
  teutonic: { label: 'Teutonic Order - black cross', primary: '#e8e4da' },
  redcoats: { label: 'Redcoats - Union flag (pre-1801)', primary: '#a52a22' },
  bluecoats: { label: 'Bluecoats - French royal', primary: '#2e4a8a' },
  attackers: { label: 'Attackers (siege test)', primary: '#a52a22' },
  defenders: { label: 'Defenders (siege test)', primary: '#3d5a80' },
  grandUnion: { label: 'United States - Grand Union', primary: '#a52a22' },
  plainColours: { label: 'Plain colours, no emblem yet', primary: '#8a7350' },
};

/** The colour that marks a side on the strength bar, small map, cards and
 *  graphs. Normally its flag's main colour. Chosen armies (factionIds) use the
 *  battle's own colours: two of them can fly flags of the same colour, or even
 *  the same flag, and the sides must still be easy to tell apart. */
export function sideColor(
  sc: { id: string; factionA: string; factionB: string; colorA: number; colorB: number; factionIds?: object },
  side: 'a' | 'b',
): string {
  if (sc.factionIds) return '#' + (side === 'a' ? sc.colorA : sc.colorB).toString(16).padStart(6, '0');
  return FLAG_INFO[flagKeyFor(sc.id, side, side === 'a' ? sc.factionA : sc.factionB)].primary;
}

export function flagKeyFor(scenarioId: string, side: 'a' | 'b', faction: string): FlagKey {
  const f = faction.toLowerCase();
  if (scenarioId === 'plevna') return side === 'a' ? 'romania1877' : 'ottoman1877';
  if (f.includes('roman empire')) return 'rome';
  if (f.includes('dacian')) return 'dacia';
  if (f.includes('wallachia')) return 'wallachia';
  if (f.includes('moldavia')) return 'moldavia';
  if (f.includes('hungary')) return 'hungary';
  if (f.includes('ottoman')) return 'ottoman';
  if (f.includes('romania')) return 'romania1877';
  if (f.includes('anglo-saxon')) return 'anglosaxon';
  if (f.includes('normandy')) return 'normandy';
  if (f.includes('scotland')) return 'scotland';
  if (f.includes('england')) return 'england';
  if (f.includes('france')) return 'france';
  if (f.includes('poland')) return 'polandLithuania';
  if (f.includes('teutonic')) return 'teutonic';
  if (f.includes('redcoat') || f.includes('great britain')) return 'redcoats';
  if (f.includes('bluecoat')) return 'bluecoats';
  if (f.includes('united states')) return 'grandUnion';
  // No invented emblems: German colours still need research, and the Native
  // nations' marker is for an advisor from each nation to settle.
  if (f.includes('german states') || f.includes('six nations') || f.includes('cherokee')) return 'plainColours';
  return side === 'a' ? 'attackers' : 'defenders';
}

/** Cloth emissive intensity by side. D17: enemy cloth had none and a
 *  0.78 colour dim, so dark faction flags (Ottoman green, Wallachian
 *  blue) read near-black in shade/night while own cloth glowed. Enemy
 *  gets a floor of its own colours; own stays brighter + white rim.
 *  Routing flash (white, ~1.15, no map) still outshines both. */
export const OWN_CLOTH_EMISSIVE = 0.32;
export const ENEMY_CLOTH_EMISSIVE = 0.16;

/** Floating banner-icon opacity by camera distance. D29: the old
 *  0.22 floor kept icons large and opaque at close zoom, covering the
 *  men at the siege gate where units cluster on the wall walk. Fade
 *  fully out close in (the cloth itself is the read there), full
 *  strength at tactical zoom; wall/gate units fade earlier. */
export function bannerIconOpacity(own: boolean, camDist: number,
                                  onWall = false): number {
  const fade = Math.max(0, Math.min(1, (camDist - 26) / 55));
  const wall = onWall ? Math.max(0.25, Math.min(1, (camDist - 30) / 70)) : 1;
  return (own ? 0.97 : 0.88) * fade * wall;
}

/** Floating banner-icon world width: near-constant screen size,
 *  capped both ends. D29 lowers the close-zoom floor so the chip
 *  shrinks with the fade instead of ballooning over the men. */
export function bannerIconWorldW(camDist: number, iconScale = 1,
                                 subtle = false): number {
  return Math.max(1.25, Math.min(6.4, camDist * 0.03))
    * iconScale * (subtle ? 0.8 : 1);
}

type G = CanvasRenderingContext2D;
const GOLD = '#e3c26a', WHITE = '#f2ead8';

function lion(g: G, x: number, y: number, s: number, color: string) {
  // stylised lion passant: body, head, legs, tail
  g.fillStyle = color; g.strokeStyle = color;
  g.beginPath(); g.ellipse(x, y, s * .42, s * .2, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(x + s * .45, y - s * .16, s * .19, 0, Math.PI * 2); g.fill();
  g.lineWidth = s * .13; g.lineCap = 'round';
  for (const [lx, ly] of [[-.3, .34], [-.08, .38], [.22, .38], [.4, .3]]) {
    g.beginPath(); g.moveTo(x + lx * s, y + s * .12); g.lineTo(x + lx * s, y + ly * s); g.stroke();
  }
  g.lineWidth = s * .1;
  g.beginPath(); g.moveTo(x - s * .42, y - s * .05);
  g.quadraticCurveTo(x - s * .62, y - s * .4, x - s * .45, y - s * .52); g.stroke();
}
function eagle(g: G, x: number, y: number, s: number, color: string) {
  g.fillStyle = color;
  for (const dir of [-1, 1]) { // wings
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + dir * s * .55, y - s * .42);
    g.lineTo(x + dir * s * .5, y - s * .05);
    g.lineTo(x + dir * s * .34, y + s * .02);
    g.lineTo(x + dir * s * .3, y + s * .3);
    g.lineTo(x, y + s * .18);
    g.closePath(); g.fill();
  }
  g.beginPath(); g.ellipse(x, y + s * .08, s * .15, s * .34, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(x + s * .08, y - s * .34, s * .13, 0, Math.PI * 2); g.fill();
  g.beginPath(); // beak
  g.moveTo(x + s * .18, y - s * .36); g.lineTo(x + s * .34, y - s * .28);
  g.lineTo(x + s * .16, y - s * .22); g.closePath(); g.fill();
}
function fleur(g: G, x: number, y: number, s: number, color: string) {
  g.fillStyle = color;
  for (const [dx, dy, r] of [[0, -.3, .17], [-.26, -.08, .14], [.26, -.08, .14]] as const) {
    g.beginPath(); g.ellipse(x + dx * s, y + dy * s, r * s * .75, r * s * 1.5, dx, 0, Math.PI * 2); g.fill();
  }
  g.fillRect(x - s * .3, y + s * .08, s * .6, s * .13);
  g.beginPath(); g.moveTo(x - s * .14, y + s * .24); g.lineTo(x + s * .14, y + s * .24);
  g.lineTo(x, y + s * .52); g.closePath(); g.fill();
}
function crescent(g: G, x: number, y: number, s: number, color: string, bg: string) {
  g.fillStyle = color;
  g.beginPath(); g.arc(x, y, s * .42, 0, Math.PI * 2); g.fill();
  g.fillStyle = bg;
  g.beginPath(); g.arc(x + s * .18, y - s * .04, s * .36, 0, Math.PI * 2); g.fill();
  g.fillStyle = color; // star
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? s * .09 : s * .2;
    const px = x + s * .48 + Math.cos(a) * r, py = y + Math.sin(a) * r;
    i ? g.lineTo(px, py) : g.moveTo(px, py);
  }
  g.closePath(); g.fill();
}
function cross(g: G, x: number, y: number, s: number, color: string) {
  g.fillStyle = color;
  g.fillRect(x - s * .11, y - s * .5, s * .22, s);
  g.fillRect(x - s * .38, y - s * .18, s * .76, s * .22);
}
function aurochs(g: G, x: number, y: number, s: number, color: string) {
  g.fillStyle = color; g.strokeStyle = color; g.lineCap = 'round';
  g.beginPath(); g.ellipse(x, y + s * .08, s * .3, s * .38, 0, 0, Math.PI * 2); g.fill();
  g.lineWidth = s * .13;
  for (const dir of [-1, 1]) { // horns
    g.beginPath(); g.moveTo(x + dir * s * .26, y - s * .18);
    g.quadraticCurveTo(x + dir * s * .58, y - s * .3, x + dir * s * .52, y - s * .58); g.stroke();
    g.beginPath(); g.ellipse(x + dir * s * .38, y + s * .02, s * .14, s * .08, dir * .6, 0, Math.PI * 2); g.fill();
  }
  g.beginPath(); g.arc(x, y - s * .34, s * .1, 0, Math.PI * 2); g.fill(); // star between horns
}
function dragon(g: G, x: number, y: number, s: number, color: string) {
  g.strokeStyle = color; g.fillStyle = color; g.lineCap = 'round';
  g.lineWidth = s * .17;
  g.beginPath(); g.moveTo(x - s * .5, y + s * .3);
  g.quadraticCurveTo(x - s * .1, y - s * .35, x + s * .34, y - s * .18); g.stroke();
  g.beginPath(); g.arc(x + s * .46, y - s * .2, s * .15, 0, Math.PI * 2); g.fill(); // head
  g.beginPath(); // wing
  g.moveTo(x - s * .05, y - s * .1); g.lineTo(x - s * .3, y - s * .58);
  g.lineTo(x + s * .22, y - s * .34); g.closePath(); g.fill();
  g.lineWidth = s * .11;
  for (const lx of [-.25, .18]) {
    g.beginPath(); g.moveTo(x + lx * s, y + s * .05); g.lineTo(x + lx * s, y + s * .42); g.stroke();
  }
}
function knight(g: G, x: number, y: number, s: number, color: string) {
  // Vytis, very stylised: horse + rider + raised sword
  g.fillStyle = color; g.strokeStyle = color; g.lineCap = 'round';
  g.beginPath(); g.ellipse(x, y + s * .12, s * .42, s * .2, 0, 0, Math.PI * 2); g.fill();
  g.lineWidth = s * .13;
  g.beginPath(); g.moveTo(x + s * .34, y); g.lineTo(x + s * .52, y - s * .3); g.stroke(); // neck
  g.beginPath(); g.arc(x + s * .56, y - s * .34, s * .12, 0, Math.PI * 2); g.fill();
  for (const lx of [-.3, -.05, .25]) {
    g.beginPath(); g.moveTo(x + lx * s, y + s * .26); g.lineTo(x + (lx + .08) * s, y + s * .55); g.stroke();
  }
  g.beginPath(); g.ellipse(x - s * .02, y - s * .28, s * .14, s * .26, 0, 0, Math.PI * 2); g.fill(); // rider
  g.beginPath(); g.arc(x - s * .02, y - s * .6, s * .12, 0, Math.PI * 2); g.fill();
  g.lineWidth = s * .08;
  g.beginPath(); g.moveTo(x + s * .1, y - s * .42); g.lineTo(x + s * .42, y - s * .72); g.stroke(); // sword
}

/** The British union of 1707, filling w by h. No red diagonals before 1801. */
function union(g: G, w: number, h: number) {
  const cx = w / 2, cy = h / 2;
  g.fillStyle = '#243a7a'; g.fillRect(0, 0, w, h);
  g.strokeStyle = WHITE; g.lineWidth = h * .2;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke();
  g.fillStyle = WHITE; g.fillRect(cx - h * .17, 0, h * .34, h); g.fillRect(0, cy - h * .17, w, h * .34);
  g.fillStyle = '#a52a22'; g.fillRect(cx - h * .1, 0, h * .2, h); g.fillRect(0, cy - h * .1, w, h * .2);
}

export function drawFlag(g: G, key: FlagKey, w: number, h: number) {
  const cx = w / 2, cy = h / 2;
  switch (key) {
    case 'rome':
      g.fillStyle = '#a52a22'; g.fillRect(0, 0, w, h);
      g.strokeStyle = GOLD; g.lineWidth = h * .045; g.strokeRect(h * .06, h * .06, w - h * .12, h - h * .12);
      eagle(g, cx, cy - h * .12, h * .62, GOLD);
      g.fillStyle = GOLD; g.font = `bold ${h * .24}px Georgia, serif`;
      g.textAlign = 'center'; g.fillText('SPQR', cx, h * .9);
      break;
    case 'dacia':
      g.fillStyle = '#5d6b4a'; g.fillRect(0, 0, w, h);
      dragon(g, cx, cy, h * .95, GOLD);
      break;
    case 'wallachia':
      g.fillStyle = '#2e4a7a'; g.fillRect(0, 0, w, h);
      eagle(g, cx, cy + h * .06, h * .78, GOLD);
      cross(g, cx + h * .3, cy - h * .3, h * .34, GOLD);
      break;
    case 'moldavia':
      g.fillStyle = '#7a2e2e'; g.fillRect(0, 0, w, h);
      aurochs(g, cx, cy, h * .9, GOLD);
      break;
    case 'hungary':
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? WHITE : '#a03028'; g.fillRect(0, h * i / 8, w, h / 8 + 1); }
      cross(g, cx, cy, h * .62, GOLD);
      break;
    case 'ottoman':
      g.fillStyle = '#1e6b4a'; g.fillRect(0, 0, w, h);
      crescent(g, cx - w * .06, cy, h * .95, WHITE, '#1e6b4a');
      break;
    case 'ottoman1877':
      g.fillStyle = '#b02020'; g.fillRect(0, 0, w, h);
      crescent(g, cx - w * .06, cy, h * .95, WHITE, '#b02020');
      break;
    case 'romania1877':
      g.fillStyle = '#2e4a8a'; g.fillRect(0, 0, w / 3, h);
      g.fillStyle = '#e3c26a'; g.fillRect(w / 3, 0, w / 3, h);
      g.fillStyle = '#a52a22'; g.fillRect(2 * w / 3, 0, w / 3 + 1, h);
      break;
    case 'anglosaxon':
      g.fillStyle = '#8a1f1f'; g.fillRect(0, 0, w, h);
      dragon(g, cx, cy, h * 1.0, GOLD);
      break;
    case 'normandy':
      g.fillStyle = '#a52a22'; g.fillRect(0, 0, w, h);
      lion(g, cx, h * .3, h * .52, GOLD);
      lion(g, cx, h * .72, h * .52, GOLD);
      break;
    case 'scotland':
      g.fillStyle = '#2e5aa8'; g.fillRect(0, 0, w, h);
      g.strokeStyle = WHITE; g.lineWidth = h * .17;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke();
      break;
    case 'england':
      g.fillStyle = '#a52a22'; g.fillRect(0, 0, w, h);
      lion(g, cx, h * .22, h * .44, GOLD);
      lion(g, cx, h * .52, h * .44, GOLD);
      lion(g, cx, h * .82, h * .44, GOLD);
      break;
    case 'france':
      g.fillStyle = '#243a7a'; g.fillRect(0, 0, w, h);
      fleur(g, cx, h * .28, h * .5, GOLD);
      fleur(g, w * .28, h * .72, h * .5, GOLD);
      fleur(g, w * .72, h * .72, h * .5, GOLD);
      break;
    case 'polandLithuania':
      g.fillStyle = '#a52a22'; g.fillRect(0, 0, w / 2, h);
      g.fillStyle = '#8a1f2e'; g.fillRect(w / 2, 0, w / 2, h);
      eagle(g, w * .25, cy, h * .8, WHITE);
      knight(g, w * .73, cy + h * .05, h * .78, WHITE);
      break;
    case 'teutonic':
      g.fillStyle = WHITE; g.fillRect(0, 0, w, h);
      g.fillStyle = '#1c1c22';
      g.fillRect(cx - h * .11, 0, h * .22, h);
      g.fillRect(0, cy - h * .11, w, h * .22);
      break;
    case 'redcoats': {
      // Union flag as flown c.1750: white saltire + red cross on blue.
      // No red diagonal - that arrived with the 1801 union (Issue #27).
      g.fillStyle = '#243a7a'; g.fillRect(0, 0, w, h);
      g.strokeStyle = WHITE; g.lineWidth = h * .2;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke();
      g.fillStyle = WHITE; g.fillRect(cx - h * .17, 0, h * .34, h); g.fillRect(0, cy - h * .17, w, h * .34);
      g.fillStyle = '#a52a22'; g.fillRect(cx - h * .1, 0, h * .2, h); g.fillRect(0, cy - h * .1, w, h * .2);
      break;
    }
    case 'bluecoats':
      // French colour of the period: blue quarters, narrow white cross,
      // gold lilies. Mostly blue, so it cannot read as the white routing
      // flash (Issue #27).
      g.fillStyle = '#23468f'; g.fillRect(0, 0, w, h);
      g.fillStyle = WHITE;
      g.fillRect(cx - h * .075, 0, h * .15, h); g.fillRect(0, cy - h * .075, w, h * .15);
      for (const [a, b] of [[.18, .19], [.82, .19], [.18, .81], [.82, .81]] as const)
        fleur(g, w * a, h * b, h * .34, GOLD);
      break;
    case 'grandUnion': {
      // 13 stripes, red first and last, under the British union of 1707:
      // the red diagonals only came in 1801.
      for (let i = 0; i < 13; i++) {
        g.fillStyle = i % 2 ? WHITE : '#a52a22';
        g.fillRect(0, h * i / 13, w, h / 13 + 1);
      }
      g.save(); g.beginPath(); g.rect(0, 0, w * .46, h * 7 / 13); g.clip();
      union(g, w * .46, h * 7 / 13);
      g.restore();
      break;
    }
    case 'plainColours':
      g.fillStyle = '#8a7350'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#5c4a30'; g.lineWidth = h * .12;
      g.strokeRect(h * .06, h * .06, w - h * .12, h - h * .12);
      break;
    case 'defenders':
      g.fillStyle = '#3d5a80'; g.fillRect(0, 0, w, h);
      cross(g, cx, cy, h * .8, WHITE);
      break;
    default:
      g.fillStyle = '#a52a22'; g.fillRect(0, 0, w, h);
      eagle(g, cx, cy, h * .85, GOLD);
  }
  // cloth shading: hoist darker, fly lighter
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, 'rgba(0,0,0,.18)'); grad.addColorStop(.5, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(255,255,255,.10)');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
}
