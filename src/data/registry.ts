// Battle registry: pure builder + validation (code-split phase 2, scope 3.4).
//
// src/data/index.ts feeds this the import.meta.glob of battles/*.ts (Vite);
// node tests feed it the same files discovered via fs, because node cannot
// run import.meta.glob. Keeping the builder pure is what makes the glob
// testable: a battle file with a wrong export, a duplicate id/order, or a
// missing field fails here loudly instead of silently vanishing (the
// tests/index.mjs failure mode, inverted - scope section 6).
import type { BattleDef, BattleHistory, CinematicIntro, ScenarioDef } from './types.ts';

/** Menu scope trim (Ian, Dec 25 2026): these battles are ARCHIVED -
 *  hidden from the historical menu, not deleted. Their files, scenario,
 *  history, factions and intros stay in the registry and stay loadable
 *  by debug/direct id; no balance/QA scope on them until Ian restores
 *  one. Reversible: remove an id here and it returns to the menu.
 *  Kept on the menu: posada, targoviste, calugareni, plevna, agincourt
 *  (plus custom/test/siege, which are not registry battles). */
export const ARCHIVED_BATTLE_IDS = [
  'sarmizegetusa', 'rovine', 'vaslui',
  'hastings', 'bannockburn', 'crecy', 'grunwald',
] as const;

export interface BattleRegistry {
  battles: BattleDef[]; // sorted by order, archived included
  scenarios: ScenarioDef[]; // all battles, order-sorted; intro attached, flipNS applied
  /** Historical-menu battles only (archived filtered out), menu order. */
  menuScenarios: ScenarioDef[];
  /** Archived battles (hidden from menu, data retained), menu order. */
  archivedScenarios: ScenarioDef[];
  menuIds: string[];
  archivedIds: string[];
  history: Record<string, BattleHistory>;
  introByScenario: Record<string, CinematicIntro>;
  factionIds: Record<string, { a: string; b: string }>;
  romanianIds: string[];
  westernIds: string[];
}

const SCENARIO_FIELDS = [
  'id', 'title', 'year', 'era', 'factionA', 'factionB', 'commanderA', 'commanderB',
  'bannerA', 'bannerB', 'colorA', 'colorB', 'terrain', 'terrainKind', 'weather',
  'fogDensity', 'sunAngle', 'objective', 'features', 'zones', 'units', 'aiNotes', 'signature',
] as const;
const HISTORY_FIELDS = [
  'id', 'title', 'year', 'era', 'hook', 'briefing', 'forces', 'whatHappened',
  'whyItMatters', 'protagonistSide', 'aftermathWin', 'aftermathLose', 'uncertainty', 'commanders',
  'unitNotes', 'dateLine', 'placeLine', 'geography', 'deployment', 'compression',
] as const;

/** Mirror an authored attacker-south scenario so north is up (the old
 *  scenarios.ts flipNS pass). Returns a copy; the authored data in the
 *  battle file is never mutated, so rebuilding the registry is idempotent. */
function flipNS(sc: ScenarioDef): ScenarioDef {
  const out = structuredClone(sc);
  for (const u of out.units) { u.z = -u.z; u.facing = Math.PI - u.facing; }
  for (const f of out.features) f.z = -f.z;
  for (const z of out.zones) {
    z.z = -z.z;
    if (z.points) for (const p of z.points) p[1] = -p[1];
  }
  if (out.river) for (const r of out.river) { r.z1 = -r.z1; r.z2 = -r.z2; }
  if (out.road) for (const r of out.road) { r.z1 = -r.z1; r.z2 = -r.z2; }
  if (out.objective.z !== undefined) out.objective.z = -out.objective.z;
  if (out.objective.exitZ !== undefined) out.objective.exitZ = -out.objective.exitZ;
  return out;
}

/** Validate battle modules and build the engine tables. `modules` is the
 *  glob record (path -> module) or a plain array of modules; each module's
 *  default export must be a BattleDef. `archivedIds` hides battles from
 *  the menu tables only (data retained; pass [] to restore all).
 *  Throws listing every problem. */
export function buildRegistry(
  modules: Record<string, unknown> | unknown[],
  archivedIds: readonly string[] = ARCHIVED_BATTLE_IDS,
): BattleRegistry {
  const entries: [string, unknown][] = Array.isArray(modules)
    ? modules.map((m, i) => [`module[${i}]`, m])
    : Object.entries(modules);
  const problems: string[] = [];
  const battles: BattleDef[] = [];
  for (const [path, mod] of entries) {
    const def = (mod as { default?: BattleDef } | null)?.default;
    if (!def || typeof def !== 'object') { problems.push(`${path}: no default BattleDef export`); continue; }
    battles.push(def);
    const label = def.scenario?.id ?? path;
    if (!Number.isInteger(def.order)) problems.push(`${label}: order must be an integer`);
    if (def.chapter !== 'romanian' && def.chapter !== 'western')
      problems.push(`${label}: chapter must be 'romanian' or 'western'`);
    if (!def.factionIds?.a || !def.factionIds?.b) problems.push(`${label}: factionIds.a/b required`);
    if (!def.scenario) problems.push(`${label}: scenario required`);
    else {
      for (const f of SCENARIO_FIELDS)
        if (def.scenario[f] === undefined) problems.push(`${label}: scenario.${f} missing`);
      if (!def.scenario.units?.length) problems.push(`${label}: scenario.units empty`);
      if (!def.scenario.objective?.textA || !def.scenario.objective?.textB)
        problems.push(`${label}: scenario.objective.textA/textB required`);
    }
    if (!def.history) problems.push(`${label}: history required`);
    else {
      for (const f of HISTORY_FIELDS)
        if (def.history[f] === undefined) problems.push(`${label}: history.${f} missing`);
      if (def.history.protagonistSide !== 'a' && def.history.protagonistSide !== 'b')
        problems.push(`${label}: history.protagonistSide must be 'a' or 'b'`);
      for (const f of ['aftermathWin', 'aftermathLose'] as const)
        if (!def.history[f]?.trim())
          problems.push(`${label}: history.${f} must be non-empty`);
      if (def.history.aftermathWin === def.history.aftermathLose)
        problems.push(`${label}: history.aftermathWin/Lose must differ`);
      if (def.scenario && def.history.id !== def.scenario.id)
        problems.push(`${label}: history.id '${def.history.id}' != scenario.id`);
    }
    if (def.intro && !def.intro.shots?.length) problems.push(`${label}: intro.shots empty`);
  }
  const seenIds = new Set<string>(), seenOrders = new Set<number>();
  for (const b of battles) {
    const id = b.scenario?.id;
    if (id) { if (seenIds.has(id)) problems.push(`duplicate battle id '${id}'`); seenIds.add(id); }
    if (seenOrders.has(b.order)) problems.push(`duplicate battle order ${b.order} (${id})`);
    seenOrders.add(b.order);
  }
  const archived = new Set<string>();
  for (const id of archivedIds) {
    if (archived.has(id)) problems.push(`duplicate archived battle id '${id}'`);
    archived.add(id);
  }
  if (problems.length) throw new Error(`battle registry invalid:\n  ${problems.join('\n  ')}`);

  battles.sort((a, b) => a.order - b.order);
  const scenarios: ScenarioDef[] = [], history: BattleRegistry['history'] = {};
  const introByScenario: BattleRegistry['introByScenario'] = {};
  const factionIds: BattleRegistry['factionIds'] = {};
  for (const b of battles) {
    const sc = b.flipNS ? flipNS(b.scenario) : b.scenario;
    scenarios.push(b.intro ? { ...sc, intro: b.intro } : sc);
    history[b.scenario.id] = b.history;
    if (b.intro) introByScenario[b.scenario.id] = b.intro;
    factionIds[b.scenario.id] = b.factionIds;
  }
  const menuScenarios = scenarios.filter(s => !archived.has(s.id));
  const archivedScenarios = scenarios.filter(s => archived.has(s.id));
  return {
    battles, scenarios, menuScenarios, archivedScenarios,
    menuIds: menuScenarios.map(s => s.id),
    archivedIds: archivedScenarios.map(s => s.id),
    history, introByScenario, factionIds,
    romanianIds: battles.filter(b => b.chapter === 'romanian').map(b => b.scenario.id),
    westernIds: battles.filter(b => b.chapter === 'western').map(b => b.scenario.id),
  };
}
