## agent/dec25-menu-trim - historical menu trimmed to five, seven archived

- Ian scope (Dec 25): menu = Posada, Targoviste, Calugareni, Plevna,
  Agincourt, plus custom/test (field battle + arena)/siege unchanged.
- Archived Sarmizegetusa, Rovine, Vaslui, Bannockburn, Crecy,
  Grunwald, Hastings via `ARCHIVED_BATTLE_IDS` in
  `src/data/registry.ts`: registry exposes menuScenarios/menuIds vs
  archivedScenarios/archivedIds; all 12 stay in scenarios/history/
  factions/intros and load by debug/direct id (`listScenarios`
  unchanged, new `menuScenarios`/`archivedScenarios` debug probes).
  Restore = remove the id from the list. No battle data deleted.
- Menu renders MENU_SCENARIOS (chapters + chronological 1330-1877);
  defaults/backdrop moved off archived battles (core MENU_SCENARIOS[0],
  menu backdrop Calugareni, unknown-id fallbacks to menu[0]).
- Menu copy/title, README and package description updated to the
  five-battle scope; BATTLE_RESEARCH/SOURCES left as the archived
  battles' retained research record. Ledger BOE-111 + counts-paragraph
  drift fix (BOE-067); status-dec25 scope note. Integrator: fold into
  GAPS QA-scope rows (all-12 tables now kept-five + custom/siege/test).
- No balance/QA on archived seven beyond compile + menu regression
  (tests/menu-trim.test.mjs). Commander files untouched.
