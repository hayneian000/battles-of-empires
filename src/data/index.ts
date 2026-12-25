// Data registry entry point (code-split phase 2, scope 3.4).
//
// Battles are discovered by glob - adding/editing a battle is adding/editing
// one file in battles/, with no registry list to touch and no merge surface
// shared with other content agents. Validation lives in registry.ts (pure,
// node-testable); this file is the Vite-only glob wrapper, so node tests
// import registry.ts + the battle files directly instead of this module.
//
// Sim/render/ui modules should import the narrow tables they need
// (data/units, data/weapons, data/types) rather than this index, so the
// glob (and all battle data) only loads through app composition points.
import { EXTRA_FACTION_IDS } from './factions.ts';
import { buildRegistry } from './registry.ts';
import type { CinematicIntro, ScenarioDef } from './types.ts';

const modules = import.meta.glob('./battles/*.ts', { eager: true });
export const REGISTRY = buildRegistry(modules);

/** All 12 historical battles, order-sorted, archived included.
 *  Debug/direct-id lookup uses this; the menu uses MENU_SCENARIOS. */
export const ALL_SCENARIOS: ScenarioDef[] = REGISTRY.scenarios;
/** Historical menu (Ian Dec 25 scope trim): Posada, Targoviste,
 *  Calugareni, Plevna, Agincourt. Custom/test/siege are separate. */
export const MENU_SCENARIOS: ScenarioDef[] = REGISTRY.menuScenarios;
export const MENU_IDS = REGISTRY.menuIds;
/** Archived battles: hidden from the menu, data retained, reversible
 *  via ARCHIVED_BATTLE_IDS in registry.ts. */
export const ARCHIVED_SCENARIOS: ScenarioDef[] = REGISTRY.archivedScenarios;
export const ARCHIVED_IDS = REGISTRY.archivedIds;
export const HISTORY = REGISTRY.history;
export const INTRO_BY_SCENARIO = REGISTRY.introByScenario;
export const ROMANIAN_IDS = REGISTRY.romanianIds;
/** FACTION_TRAITS ids per scenario, incl. custom/siege. */
export const FACTION_IDS: Record<string, { a: string; b: string }> = {
  ...REGISTRY.factionIds, ...EXTRA_FACTION_IDS,
};

export function introForScenario(sc: ScenarioDef): CinematicIntro | null {
  return sc.intro ?? INTRO_BY_SCENARIO[sc.id] ?? null;
}
