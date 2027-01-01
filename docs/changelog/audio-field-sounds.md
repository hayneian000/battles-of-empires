## agent/audio-field-sounds - new battle sounds, placed on the field

- Muskets, volleys, cannon, drums and hand to hand fighting have new
  sounds. Marching, cavalry, reloading, round shot landing and wind had
  none and now do. All are made in code: no recordings, no downloads.
- Sounds come from where they happen: left or right, louder close up,
  duller and later far off, with an echo. Zooming out now counts.
- Volleys close together all sound. Before, one within 0.09 s of another
  was dropped, and a cannon within 0.12 s.
- A limiter keeps a full battle from crackling.
- Drums: a short call answers an order, a roll for a charge, a march when
  the battle begins.
- Enemies the player cannot see stay silent unless they fire.
- New `src/sound-bake.ts` (makes the sounds), `src/sound-worker.ts` (does
  it off the main thread, about a second and a half on the test machine)
  and `src/battle-sound.ts` (what makes a noise, and when). It only reads
  the battle: a test checks the result is the same heard or not.
- Contract: the `volley` and `cannon` cues gain optional `x`, `z`.
- Still the old sounds, for the next PR: bugle, arrows, charge impact,
  rockfall. Shouting is not in yet. Naval battles and the intros keep
  their own sound code.
- Not tested: a real phone, and how it sounds in the game by ear.
