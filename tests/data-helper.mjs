// Shared data access for node tests (code-split phase 2).
//
// The app discovers battles via import.meta.glob in src/data/index.ts,
// which node cannot run. Tests discover the same files via fs and feed
// them to the same pure registry builder, so both paths validate and
// build identical tables. Import battle/unit/weapon data from here (or
// the narrow src/data/* tables), never from src/data/index.ts.
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRegistry } from '../src/data/registry.ts';
import { EXTRA_FACTION_IDS, FACTION_TRAITS } from '../src/data/factions.ts';

const battlesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'battles');
export const battleFiles = readdirSync(battlesDir).filter(f => f.endsWith('.ts')).sort();
const modules = {};
for (const f of battleFiles) modules[f] = await import(join(battlesDir, f));

export const REGISTRY = buildRegistry(modules);
export const ALL_SCENARIOS = REGISTRY.scenarios;
export const MENU_SCENARIOS = REGISTRY.menuScenarios;
export const ARCHIVED_SCENARIOS = REGISTRY.archivedScenarios;
export const MENU_IDS = REGISTRY.menuIds;
export const ARCHIVED_IDS = REGISTRY.archivedIds;
export const SCENARIOS = ALL_SCENARIOS.filter(s => REGISTRY.romanianIds.includes(s.id));
export const MEDIEVAL_SCENARIOS = ALL_SCENARIOS.filter(s => REGISTRY.westernIds.includes(s.id));
export const HISTORY = REGISTRY.history;
export const MEDIEVAL_HISTORY = Object.fromEntries(
  REGISTRY.westernIds.map(id => [id, HISTORY[id]]));
export const INTRO_BY_SCENARIO = REGISTRY.introByScenario;
export const AGINCOURT_INTRO = INTRO_BY_SCENARIO.agincourt;
export const HASTINGS_INTRO = INTRO_BY_SCENARIO.hastings;
export const FACTION_IDS = { ...REGISTRY.factionIds, ...EXTRA_FACTION_IDS };
export { FACTION_TRAITS };
export function introForScenario(sc) {
  return sc.intro ?? INTRO_BY_SCENARIO[sc.id] ?? null;
}
