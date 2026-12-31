# Direction (Ian, Dec 28 2026)

Battles of Empires becomes an 18th-century grand strategy game: run a nation
on a campaign map, and fight its battles in real time. Focus moves away from
Romanian history and standalone historical battles.

**Battles come first.** The campaign is only worth building if its battles
are good, so campaign code waits for the battle gate below.

## An original game

We work in the same genre as the big 1700s strategy games. Real history,
real geography and common genre ideas are ours to use. Everything specific is
made here: name, map drawing, interface, art, text, music, nation traits,
unit rosters and numbers. Agents do not copy another game's assets, wording,
data tables, map layout or screens. Balance numbers come from history and
our own scorer.

## Stages

Each stage ends with Ian playing it. No stage starts before the last passes.

1. **Battle core.** 1700s line battles that are clear, tense and fair:
   volleys, bayonet charges, cavalry, artillery, squares, morale, generals,
   and an AI that uses them.
2. **Campaign skeleton.** A small map, about 6 nations and 20 regions. Take
   turns, move armies, fight the battle, carry losses back, save and load.
3. **A nation to run.** Towns, money, recruitment, research, unrest.
4. **Other nations.** Diplomacy, alliances, trade, and a campaign AI with
   goals.
5. **The wider world.** More regions and overseas theatres. Sea battles are
   resolved by calculation first; playable naval combat is decided later.

## Battle gate (ends stage 1)

- Scorer: 90 or more over 100 fresh seeds, with no part under 80%.
- No open serious bug in the custom battle or siege.
- A stronger test opponent than idle and rush, and the AI holds up to it.
- Ian plays five battles on phone and laptop and wants to play a sixth.

## Technical rules for the campaign

- It lives in its own folder, runs without a screen, and is seeded, so whole
  campaigns can be simulated overnight like battles are now.
- It talks to battles through one contract: armies, ground and seed in;
  winner, survivors and experience out.
- Nations, regions and units are data files, not code.

## What happens to today's content

The five historical battles stay playable and get no new work, except where
an engine fix needs it. The custom 1700s battle and siege are the main scope.
All battles share one set of rules. Historical battles must load and run, but
their balance is not protected.
