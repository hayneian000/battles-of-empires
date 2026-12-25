// grammar.ts - player-text pluralisation (lane 3m). Pure, no imports:
// node tests load it directly. Replaces developer-style parenthesised-plural
// strings and bare plural templates ("1 charges", "1 climbers")
// with the singular/plural the count actually takes.

/** "1 unit" / "3 units"; irregular plurals pass both forms. */
export function countNoun(n: number, singular: string,
                          plural?: string): string {
  return `${n} ${n === 1 ? singular : (plural ?? `${singular}s`)}`;
}

export const countUnits = (n: number): string => countNoun(n, 'unit');
export const countMen = (n: number): string => countNoun(n, 'man', 'men');

/** Results "Against history" row (lane 3i). The aftermath pair is
 *  protagonist-perspective data (see BattleHistory.protagonistSide):
 *  win text when the protagonist side won, lose text when it did
 *  not - the same selection for a player on either side and for
 *  neutral AI-vs-AI, which is why the texts are neutral third
 *  person. The label names the actual winner so the row can never
 *  read as addressed to the wrong army. Null when the scenario has
 *  no history (custom/siege/arena are not historical battles). */
export function againstHistory(
    hist: { protagonistSide: 'a' | 'b'; aftermathWin: string;
            aftermathLose: string } | null | undefined,
    winner: 'a' | 'b' | null, factionA: string, factionB: string):
    { label: string; text: string } | null {
  if (!hist || !winner) return null;
  const winnerFaction = winner === 'a' ? factionA : factionB;
  return {
    label: `Against history (${winnerFaction} wins)`,
    text: winner === hist.protagonistSide
      ? hist.aftermathWin : hist.aftermathLose,
  };
}
