// contracts/events.ts - typed event bus (code-split phase 1, scope 3.3).
//
// Integrator-owned contract: imports nothing, additive-only between
// batches (new variants / optional fields; renames are a contract-vN
// event). Events are notifications out of the simulation, never control
// flow: anything needing a return value is a port call, not an event.
//
// Sim modules emit toast/advisor/sound/marker/results here instead of
// importing hud or touching G.audio; hud subscribes and renders/plays
// them. That deletes the sim -> ui import edge (hud fan-in) and the
// cycles that ran through it.

export type ToastKind = '' | 'bad' | 'good';

export type SoundCue =
  | { kind: 'bugle'; good: boolean }
  | { kind: 'volley'; volume: number; muskets: number }
  | { kind: 'cannon'; volume: number }
  | { kind: 'clash'; volume: number; fighters: number }
  | { kind: 'thud'; volume: number }
  | { kind: 'drum' };

export type GameEvent =
  | { type: 'toast'; msg: string; kind: ToastKind }
  | { type: 'advisor'; text: string; action: () => void }
  | { type: 'sound'; cue: SoundCue }
  | { type: 'marker'; x: number; z: number; color: number }
  | { type: 'results'; playerWon: boolean; stars: number; menFrac: number; foe: { total: number } };

export type GameEventHandler = (event: GameEvent) => void;

const handlers = new Set<GameEventHandler>();

/** Subscribe to game events. Returns an unsubscribe function. */
export function onGameEvent(handler: GameEventHandler): () => void {
  handlers.add(handler);
  return () => { handlers.delete(handler); };
}

/** Emit synchronously to all subscribers (same timing as the direct
 *  hud/audio calls this replaces). No subscribers = dropped, which is
 *  what lets sim modules load and run headless in tests. */
export function emit(event: GameEvent): void {
  for (const handler of handlers) handler(event);
}

// Convenience emitters so sim call sites stay one-liners.
export function emitToast(msg: string, kind: ToastKind = ''): void {
  emit({ type: 'toast', msg, kind });
}
export function emitSound(cue: SoundCue): void {
  emit({ type: 'sound', cue });
}
export function emitAdvisor(text: string, action: () => void): void {
  emit({ type: 'advisor', text, action });
}
