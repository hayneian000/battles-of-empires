// Arrow-trail profile/alpha tests (src/art/trails.ts pure helpers).
// The shader mirrors trailAlphaAt; these pin the readable-bundle contract:
// dense dark streak behind the head, faint ghost over the flown arc,
// nothing ahead of the head, fade to zero after impact.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  arcHeightFor, trailAlphaAt, trailJitter, trailProfileFor, trailWidthAt,
} from '../src/art/trails.ts';

test('longbow is the signature bundle: widest arrow, longest streak/fade', () => {
  const lb = trailProfileFor('longbow');
  for (const key of ['bow', 'compositeBow', 'crossbow', 'arbalest']) {
    const p = trailProfileFor(key);
    assert.ok(lb.width > p.width, `longbow width ${lb.width} <= ${key} ${p.width}`);
    assert.ok(lb.streak > p.streak, `longbow streak ${lb.streak} <= ${key} ${p.streak}`);
    assert.ok(lb.fade > p.fade, `longbow fade ${lb.fade} <= ${key} ${p.fade}`);
  }
  // javelin/pilum/bolt are heavier shafts: thicker than any arrow
  for (const key of ['javelin', 'pilum', 'bolt'])
    assert.ok(trailProfileFor(key).width > lb.width, `${key} should out-thicken longbow`);
  // unknown weapon falls back to the bow profile, never undefined
  assert.equal(trailProfileFor('nope'), trailProfileFor('bow'));
});

test('arc height: bows loft, crossbows skim, always bounded', () => {
  const bowH = arcHeightFor(1, 150, trailProfileFor('bow'));
  const xbowH = arcHeightFor(.35, 120, trailProfileFor('crossbow'));
  assert.ok(bowH > 10 && bowH < 20, `bow apex ${bowH}m at 150m`);
  assert.ok(xbowH < bowH / 2, `crossbow apex ${xbowH}m should skim vs bow ${bowH}m`);
  assert.equal(arcHeightFor(1, 10000, trailProfileFor('longbow')), 30); // cap
  assert.ok(arcHeightFor(0, 40, trailProfileFor('crossbow')) >= 1.1);   // floor
});

test('alpha: nothing ahead of head, streak > ghost, origin stays legible', () => {
  const p = trailProfileFor('longbow');
  assert.equal(trailAlphaAt(.8, .5, 0, p), 0);          // ahead of the head
  assert.equal(trailAlphaAt(0, 0, 0, p), 0);            // not yet loosed
  const head = trailAlphaAt(.5, .5, 0, p);
  const midStreak = trailAlphaAt(.3, .5, 0, p);
  const ghost = trailAlphaAt(0, .5, 0, p);               // origin, behind streak
  assert.ok(head > midStreak && midStreak > ghost,
    `head ${head} > streak ${midStreak} > ghost ${ghost}`);
  assert.ok(ghost > 0, 'origin ghost must persist so the volley source reads');
  assert.ok(head >= .5, 'head alpha must be dense/dark, not tracer-thin');
});

test('alpha fades to zero after impact within the profile fade', () => {
  const p = trailProfileFor('longbow');
  const atImpact = trailAlphaAt(1, 1, 0, p);
  const half = trailAlphaAt(1, 1.2, p.fade / 2, p);
  const done = trailAlphaAt(1, 1.5, p.fade, p);
  assert.ok(atImpact > half && half > 0, `impact ${atImpact} > half-fade ${half} > 0`);
  assert.equal(done, 0);
  assert.equal(trailAlphaAt(.2, 2, p.fade * 2, p), 0);   // whole arc gone
});

test('jitter is deterministic, bounded, and varies per arrow', () => {
  const a = trailJitter(12345), b = trailJitter(12345), c = trailJitter(12346);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  for (let seed = 0; seed < 500; seed++) {
    const [lat, heightMul, delay] = trailJitter(seed * 97 + 13);
    assert.ok(Math.abs(lat) <= 2.2, `lat ${lat}`);
    assert.ok(heightMul >= .88 && heightMul <= 1.12, `heightMul ${heightMul}`);
    assert.ok(delay >= 0 && delay <= .14, `delay ${delay}`);
  }
});

// D15: fixed world-width ribbons became slabs at close zoom. Width
// must shrink with camera distance below tactical range, stay full
// width far out, and never vanish.
test('trail width caps apparent thickness at close zoom (D15)', () => {
  const w = trailProfileFor('bow').width;
  assert.equal(trailWidthAt(w, 200), w, 'full width at tactical zoom');
  assert.equal(trailWidthAt(w, 90), w);
  assert.ok(trailWidthAt(w, 45) < w * 0.6, 'half distance, ~half width');
  assert.ok(trailWidthAt(w, 25) < w * 0.35, 'close zoom is a streak, not a slab');
  assert.ok(trailWidthAt(w, 5) >= w * 0.16, 'floored, never invisible');
  assert.ok(trailWidthAt(w, 25) < trailWidthAt(w, 60), 'monotonic in distance');
});
