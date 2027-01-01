// sound-worker.ts - bakes the sounds off the main thread, so the menu
// never stutters. Posts each take as it is ready, then null.
import { bakeAll } from './sound-bake.ts';
const post = (self as unknown as { postMessage(m: unknown, move?: Transferable[]): void });
for (const b of bakeAll()) post.postMessage(b, b.take.map(c => c.buffer as ArrayBuffer));
post.postMessage(null);
