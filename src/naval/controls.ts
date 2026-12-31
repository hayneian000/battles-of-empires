// controls.ts - what a press on the sea means, kept the same as the land
// battles: left picks, right orders, a right-drag draws a line, Alt or the
// middle button turns the view. On touch, hold still then drag to draw.
export type Drag = 'pan' | 'tilt' | 'draw' | 'carry' | 'box';
export interface Press { x: number; y: number; button: number; touch: boolean; shift: boolean; alt: boolean }
export interface Handlers {
  /** What a drag from here should do. */
  kind(p: Press): Drag;
  /** May a still finger start drawing a line? */
  canDraw(): boolean;
  start(kind: Drag, x: number, y: number): void;
  move(kind: Drag, x: number, y: number, dx: number, dy: number): void;
  end(kind: Drag, x: number, y: number): void;
  cancel(): void;
  tap(p: Press): void;
  pinch(zoom: number, twist: number, lift: number): void;
  zoom(delta: number): void;
}
const SLOP = 9, HOLD_MS = 420;

export function listen(canvas: HTMLCanvasElement, on: Handlers): void {
  const down = new Map<number, { x: number; y: number }>();
  let first: Press | null = null, drag: Drag | null = null, wander = 0, hold = 0, pinch: { d: number; r: number; m: number } | null = null;
  const stop = () => { clearTimeout(hold); if (drag) on.cancel(); drag = null; first = null; };

  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch = null;
    if (down.size > 1) { stop(); return; }
    const p: Press = { x: e.clientX, y: e.clientY, button: e.button, touch: e.pointerType !== 'mouse', shift: e.shiftKey, alt: e.altKey };
    first = p; wander = 0; drag = null;
    clearTimeout(hold);
    if (p.touch && on.canDraw()) hold = window.setTimeout(() => {
      if (first !== p || drag) return;
      drag = 'draw'; on.start('draw', p.x, p.y);
    }, HOLD_MS);
  });
  canvas.addEventListener('pointermove', e => {
    const p = down.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (down.size > 1) {
      const [a, b] = [...down.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, r = Math.atan2(b.y - a.y, b.x - a.x), m = (a.y + b.y) / 2;
      if (pinch) on.pinch(pinch.d / d, Math.atan2(Math.sin(r - pinch.r), Math.cos(r - pinch.r)), m - pinch.m);
      pinch = { d, r, m };
      return;
    }
    if (!first) return;
    if (!drag) {
      wander = Math.max(wander, Math.hypot(p.x - first.x, p.y - first.y));
      if (wander <= SLOP) return;
      clearTimeout(hold);
      drag = on.kind(first);
      on.start(drag, first.x, first.y);
      on.move(drag, p.x, p.y, p.x - first.x, p.y - first.y);
      return;
    }
    on.move(drag, p.x, p.y, dx, dy);
  });
  canvas.addEventListener('pointerup', e => {
    down.delete(e.pointerId); pinch = null; clearTimeout(hold);
    const p = first, d = drag;
    first = drag = null;
    if (d) on.end(d, e.clientX, e.clientY);
    else if (p && !down.size) on.tap(p);
  });
  canvas.addEventListener('pointercancel', e => { down.delete(e.pointerId); pinch = null; stop(); });
  addEventListener('blur', () => { down.clear(); stop(); });
  canvas.addEventListener('wheel', e => { e.preventDefault(); on.zoom(e.deltaY); }, { passive: false });
}
