// Unit-card figure for the Six Nations and Cherokee, matching the soldiers
// drawn by woodland-dress.ts. Same 64x84 card as portraitSvg in hud.ts.
import type { Dress, DressRole } from './woodland-dress.ts';

/** One card figure per unit role, in the nation's shared accent. */
export function nativeFigureSvg(d: Dress, role: DressRole): string {
  const six = d === 'sixNations', scout = role === 'scout', brant = role === 'volunteers';
  const silver = '#d3d9de', wood = '#5a3a22', skin = '#b07850', hair = '#1b1512', hide = '#8a6039', gold = '#d9b64e';
  const shirt = brant ? '#ece5d3' : six ? (scout ? '#a9835a' : role === 'veteran' ? '#5f7896' : '#ece5d3')
    : scout ? '#8c6f45' : role === 'leader' ? '#35506f' : role === 'veteran' ? '#7a5a3a' : '#3e6a8c';
  const legs = six ? '#a3281f' : '#2e4a3c', flap = six ? '#23385f' : '#8e2a23';
  const sash = six ? '#7b2748' : '#b5532b', cloth = six ? '#3b4f78' : '#c7502f';
  const blanket = role === 'leader' || (role === 'warrior' && six);
  const path = (p: string, fill: string) => `<path d="${p}" fill="${fill}"/>`;
  const line = (p: string, c: string, w: number) => `<path d="${p}" stroke="${c}" stroke-width="${w}" fill="none"/>`;
  const dots = role === 'veteran' || role === 'leader' ? [[28, 31], [36, 31], [28, 36], [36, 36], [28, 41], [36, 41]]
    : scout ? [] : [[28, 33], [36, 33]];
  // a second man in a green jacket and round hat stands behind Brant's warrior
  const loyalist = brant ? '<g transform="translate(17 -3) scale(.9)">' +
    path('M25 52 h6 l1 26 h-6 Z M34 52 h6 l2 26 h-6 Z', '#8a7a5c') + path('M23 25 Q32 20 41 25 L43 56 Q32 59 21 56 Z', '#3d5a3a') +
    path('M40 27 L47 44 L42 47 L37 34 Z', '#2f472d') + '<circle cx="44" cy="47" r="2.4" fill="#dcae86"/>' +
    path('M25 78 h8 v4 h-9 Z M35 78 h8 v4 h-8 Z', '#241d14') +
    '<circle cx="32" cy="17" r="5" fill="#dcae86"/>' + path('M23 13 h18 v2 h-18 Z M27 13 v-6 h10 v6 Z', '#1f1b19') + '</g>' : '';
  const headwear = !six && !scout || (six && role === 'veteran')
    ? path('M25 14 Q24 5 32 5 Q40 5 39 14 Q32 10 25 14 Z', cloth) + line('M25.5 11 Q32 6.5 38.5 11', '#00000040', 1.4) +
      path('M37 7 L43 -1 L41 9 Z', '#efe9da')
    : path('M29 9 Q32 6 36 9 L38 16 L36 16 Z', hair) + path('M34 8 L42 0 L38 10 Z', '#efe9da') + path('M35 10 L45 6 L38 12 Z', '#6b5138');
  return loyalist + `<g${brant ? ' transform="translate(-7 1)"' : ''}>` +
    (blanket ? path('M36 23 Q47 25 49 38 L50 62 L38 60 Z', six ? '#23385f' : '#2e4a3c') + line('M38.4 58.6 L50 60.6', gold, 2) : '') +
    path('M25 54 h6 l1 21 h-6 Z M34 54 h6 l1 21 h-6 Z', legs) + line('M25.2 64 h6 M34.2 64 h6', sash, 1.6) +
    path('M24 75 h9 v4 h-10 Z M34 75 h8 l2 4 h-10 Z', hide) +
    path('M23 26 Q32 20 41 26 L44 58 Q32 61 20 58 Z', shirt) +
    (six ? '' : line('M20.5 57.5 Q32 61 43.5 57.5', '#e6dbc0', 2) + line('M34 27 V47', '#e6dbc0', 1.4)) +
    path('M29.5 23 h5 L32 29 Z', skin) + path('M28 52 h8 v12 h-8 Z', flap) +
    path('M22 47 Q32 50 42.4 47 l.4 4 Q32 54 21.6 51 Z', sash) + path('M25 51 l-2 12 h3 l2 -12 Z', sash) +
    line('M25 25 L41 46', hide, 1.4) + path('M39 45 h7 v7 h-7 Z', hide) +
    dots.map(([x, y]) => path(`M${x} ${y - 1.6} l1.6 1.6 -1.6 1.6 -1.6 -1.6 Z`, silver)).join('') +
    (role === 'leader' ? line('M28.5 26 Q32 31 35.5 26', silver, 1.8) : '') +
    line('M16 62 L43 24', wood, 3.2) + line('M34 36.6 L46 19.6', '#8d9298', 1.6) +             // gun across the body, no bayonet
    path('M24 27 L16 42 L23 52 L26 49 L21 42 L28 33 Z', shirt) + path('M40 27 L47 36 L39 34 L36 31 Z', shirt) +
    `<circle cx="24" cy="50.5" r="2.4" fill="${skin}"/><circle cx="38" cy="32" r="2.4" fill="${skin}"/>` +
    `<ellipse cx="32" cy="15" rx="5" ry="6" fill="${skin}"/>` + headwear +
    `<circle cx="27" cy="18" r="1" fill="${silver}"/><circle cx="37" cy="18" r="1" fill="${silver}"/>` + '</g>';
}
