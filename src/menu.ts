// menu.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { applyWeather, customFromPoints, ensureRapier, getBattleSeed, nextSeed, startBattle, takeControl } from './battle';
import { playIntro } from './cinematic';
import { $, G, clamp, doctrineText, isCoarse } from './core';
import { countUnits } from './grammar';
import { UNITS } from './data/units/index';
import { drawFlag, flagKeyFor, sideColor } from './flags';
import { ALL_SCENARIOS, FACTION_IDS, HISTORY, MENU_SCENARIOS, ROMANIAN_IDS, introForScenario } from './data/index';
import { FACTION_TRAITS, MEDIEVAL_CHAPTER } from './data/factions';
import {
  modsFromTraits, openStatCard, renderBriefingRoster, statCardButton,
  type StatCardOpts,
} from './stat-card'; // lane E stat card (modular; minimal hooks here)
import { centerOnUnit, clearSelection, observerActive, offsetCameraForTray, renderObserverPanels, syncModalStability, toast, tryLandscapeLock, updateRotateHint } from './hud';
import { showInfo } from './input';
import { POINTS, unitValue } from './data/points';
import { FORT, SIEGE, customBattleScenario } from './data/custom';
import {
  ARENA_DEFAULTS, ARENA_TERRAINS, arenaDefSummary, arenaMap,
  arenaOptsFromParams, arenaParams, arenaScenario, normalizeArenaOpts,
  type ArenaOpts,
} from './data/arena';
import { armyMode, buildArmyBattle, mountArmyPicker } from './army-picker';
import { serializeMap, validateMap, type MapDef } from './data/map-format';
import type { ScenarioDef, Side } from './data/types';
import { resize } from './scene';
import { clearDeployment } from './deployment';
import { groundH, inWoods, zoneAt } from './terrain';

export function progressStars(id: string): number {
  try { return (JSON.parse(localStorage.getItem('voivodes-progress') || '{}')[id] || 0) as number; }
  catch { return 0; }
}

// Lane E: doctrine traits/mods for a scenario side, pre-battle.
function statTraitsFor(scenarioId: string, side: 'a' | 'b') {
  const ids = FACTION_IDS[scenarioId];
  const fac = ids ? FACTION_TRAITS[side === 'a' ? ids.a : ids.b] : null;
  return fac?.traits || [];
}
function statOptsFor(scenarioId: string, side: 'a' | 'b',
                     extra: StatCardOpts = {}): StatCardOpts {
  const traits = statTraitsFor(scenarioId, side);
  return { factionTraits: traits, mods: modsFromTraits(traits), ...extra };
}

// Historical menu only: archived battles (registry ARCHIVED_BATTLE_IDS)
// never render here; they stay loadable by debug/direct id.
export function menuScenarios(): ScenarioDef[] {
  if (G.menuSort === 'chrono')
    return [...MENU_SCENARIOS].sort((a,b) => parseInt(a.year) - parseInt(b.year));
  return MENU_SCENARIOS;
}

export function buildMenu() {
  // Consequence ledger from the last results screen (hud.ts saves it):
  // surviving regiments surface here, under Historical battles, so
  // the chain battle -> aftermath -> menu is visible. Strength does
  // not yet carry into the next battle (see
  // docs/design-ui-consequence-chain.md for the contract proposal).
  const ledgerEl = document.getElementById('consequenceLine');
  if (ledgerEl) {
    try {
      const raw = localStorage.getItem('boe-consequence-ledger');
      const led = raw ? JSON.parse(raw) : null;
      if (led && Array.isArray(led.surviving)) {
        const names = led.surviving.slice(0, 3)
          .map((u: any) => `${u.name} (${u.alive}/${u.initial})`).join(', ');
        ledgerEl.textContent =
          `Last battle ledger - ${led.title}, ${led.year}: ${led.faction} ` +
          `${led.won ? 'won' : 'lost'}, kills ${led.kills} / losses ${led.losses}. ` +
          (led.surviving.length
            ? `Surviving regiments that would march on: ${names}` +
              `${led.surviving.length > 3 ? ` and ${led.surviving.length - 3} more` : ''}.`
            : 'No regiment survived in fighting order.') +
          (led.turningPoint ? ` Turning point: ${led.turningPoint.text}` : '');
        ledgerEl.classList.remove('hidden');
      } else ledgerEl.classList.add('hidden');
    } catch { ledgerEl.classList.add('hidden'); }
  }
  const list = $('scenarioList'); list.innerHTML = '';
  let lastChapter = '';
  const chapterOf = (sc: ScenarioDef) => ROMANIAN_IDS.includes(sc.id)
    ? 'Romanian battles campaign' : MEDIEVAL_CHAPTER;
  for (const sc of menuScenarios()) {
    const hist = HISTORY[sc.id];
    const stars = progressStars(sc.id);
    if (G.menuSort === 'chapters' && chapterOf(sc) !== lastChapter) {
      lastChapter = chapterOf(sc);
      const h = document.createElement('div');
      h.className = 'sc-year'; h.style.cssText = 'grid-column:1/-1;margin-top:10px;font-size:15px';
      h.textContent = lastChapter;
      list.appendChild(h);
    }
    const card = document.createElement('button');
    card.className = 'sc-card'; card.dataset.scenario = sc.id;
    card.innerHTML = `<div class="sc-year">${sc.year} · ${sc.era}</div>
      <div class="sc-title">${sc.title}</div>
      <div class="sc-hook">${hist ? hist.hook : sc.signature}</div>
      <div class="sc-meta"><span>${sc.commanderA} vs ${sc.commanderB}</span>
      <span class="stars">${stars ? '★'.repeat(stars)+'☆'.repeat(3-stars) : ''}</span></div>`;
    card.addEventListener('click', () => { G.audio.unlock(); openBriefing(sc.id); });
    list.appendChild(card);
  }
}

export function drawDeployment(sc: ScenarioDef) {
  const cv = $('deployCanvas') as HTMLCanvasElement;
  const g = cv.getContext('2d'); if (!g) return;
  const W = cv.width, H = cv.height;
  const mx = (x:number) => (x+235)/470*W, mz = (z:number) => (z+175)/350*H;
  // terrain tint by sampling height/kind
  for (let py = 0; py < H; py += 8) for (let px = 0; px < W; px += 8) {
    const x = px/W*470-235, z = py/H*350-175;
    const save = G.scenario; G.scenario = sc;
    const h = groundH(x,z);
    const marsh = zoneAt(x,z,'marsh'), woods = inWoods(x,z);
    G.scenario = save;
    g.fillStyle = marsh ? '#77683f' : woods ? '#3f5c36' : h > 14 ? '#8d8a80' : h > 7 ? '#7d8a55' : '#667a44';
    g.fillRect(px, py, 8, 8);
  }
  if (sc.river) { g.strokeStyle = '#4a86a0'; g.lineWidth = 9; g.beginPath();
    for (const r of sc.river) { g.moveTo(mx(r.x1),mz(r.z1)); g.lineTo(mx(r.x2),mz(r.z2)); } g.stroke(); }
  if (sc.road) { g.strokeStyle = 'rgba(196,170,120,.9)'; g.lineWidth = 4; g.setLineDash([8,6]); g.beginPath();
    for (const r of sc.road) { g.moveTo(mx(r.x1),mz(r.z1)); g.lineTo(mx(r.x2),mz(r.z2)); } g.stroke(); g.setLineDash([]); }
  g.font = '13px Georgia'; 
  for (const f of sc.features) {
    if (f.kind==='woods') continue;
    g.fillStyle = f.kind==='wall'||f.kind==='building'||f.kind==='tower' ? '#c9c2b2' :
      f.kind==='tent' ? '#e3d6b4' : f.kind==='trench'||f.kind==='redoubt' ? '#8a6d42' :
      f.kind==='bridge' ? '#a8845a' : f.kind==='campfire' ? '#ff9a3a' : 'rgba(230,220,190,.75)';
    g.fillRect(mx(f.x-f.w/2), mz(f.z-f.d/2), Math.max(3,f.w/470*W), Math.max(3,f.d/350*H));
    if (f.label) { g.fillStyle = '#f3e9d2'; g.fillText(f.label, mx(f.x)+6, mz(f.z)-4); }
  }
  const o = sc.objective;
  if (o.x!==undefined && o.z!==undefined) {
    g.strokeStyle = '#ffd98a'; g.lineWidth = 3;
    g.beginPath(); g.arc(mx(o.x), mz(o.z), (o.r||24)/470*W, 0, 7); g.stroke();
    g.fillStyle = '#ffd98a'; g.font = 'bold 20px Georgia'; g.fillText('★', mx(o.x)-8, mz(o.z)+7);
    g.font = '13px Georgia'; g.fillText('Objective', mx(o.x)+14, mz(o.z)+4);
  }
  for (const s of sc.units) {
    const def = UNITS[s.def];
    g.save(); g.translate(mx(s.x), mz(s.z)); g.rotate(s.facing);
    g.fillStyle = sideColor(sc, s.side);
    if (s.hidden) g.globalAlpha = .55;
    const wpx = def?.mounted ? 15 : def?.artillery ? 17 : 21;
    g.fillRect(-wpx/2, -5, wpx, 10);
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0,-11); g.lineTo(4,-5); g.lineTo(-4,-5); g.closePath(); g.fill();
    g.restore();
  }
  g.fillStyle = '#f3e9d2'; g.font = 'bold 19px Georgia'; g.fillText('N', W-34, 28);
  g.beginPath(); g.moveTo(W-26,34); g.lineTo(W-33,52); g.lineTo(W-19,52); g.closePath(); g.fill();
  g.font = '14px Georgia';
  g.save(); g.translate(14, H-34); drawFlag(g, flagKeyFor(sc.id,'a',sc.factionA), 30, 20); g.restore();
  g.fillStyle = '#f3e9d2'; g.fillText(sc.factionA, 52, H-20);
  g.save(); g.translate(14, H-60); drawFlag(g, flagKeyFor(sc.id,'b',sc.factionB), 30, 20); g.restore();
  g.fillStyle = '#f3e9d2'; g.fillText(sc.factionB, 52, H-46);
}

export function openBriefing(id: string) {
  const sc = ALL_SCENARIOS.find(s => s.id === id) || MENU_SCENARIOS[0];
  G.briefingScenario = sc; G.briefingSide = 'a'; G.phase = 'briefing';
  const hist = HISTORY[sc.id];
  $('briefTitle').textContent = `${sc.title} · ${sc.year}`;
  $('briefDateline').textContent = hist ? `${hist.dateLine} - ${hist.placeLine}` : sc.era;
  const protagonist: Side = sc.id==='sarmizegetusa' ? 'b' : 'a';
  void protagonist;
  $('briefText').innerHTML = hist ? `
    ${hist.briefing.map(p => `<p>${p}</p>`).join('')}
    <h3>Forces</h3><p>${hist.forces}</p>
    <h3>Ground</h3><p>${hist.geography}</p>
    <h3>Starting situation</h3><p>${hist.deployment}</p>
    <h3>What happened</h3><p>${hist.whatHappened}</p>
    <h3>Why it matters</h3><p>${hist.whyItMatters}</p>
    <h3>Honest uncertainty</h3><p>${hist.uncertainty}</p>
    <h3>What decides it</h3><p>${sc.signature}</p>
    <h3>Doctrine</h3><p><b>${sc.factionA}:</b> ${doctrineText('a') || 'No special doctrine.'}</p>
    <p><b>${sc.factionB}:</b> ${doctrineText('b') || 'No special doctrine.'}</p>`
    : `<p>${sc.signature}</p>`;
  $('briefMapNote').textContent = (hist ? hist.compression + ' ' : '')
    + 'Difficulty also sets enemy terrain competence: Easy ignores ground, Normal uses it, Hard uses it fully. ' +
    'Blocks are units in their faction colours (arrow = facing), the dashed line is the road, the gold star is the objective. North is up.';
  const sideSeg = $('briefSide'); sideSeg.innerHTML = '';
  for (const side of ['a','b'] as Side[]) {
    const b = document.createElement('button');
    b.textContent = side==='a' ? `${sc.factionA} (${sc.commanderA})` : `${sc.factionB} (${sc.commanderB})`;
    b.className = side === G.briefingSide ? 'on' : '';
    b.setAttribute('data-tip', side==='a' ? sc.objective.textA : sc.objective.textB);
    b.addEventListener('click', () => {
      G.briefingSide = side;
      sideSeg.querySelectorAll('button').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
    });
    sideSeg.appendChild(b);
  }
  $('menu').classList.add('hidden');
  $('setup').classList.add('hidden');
  $('briefing').classList.remove('hidden');
  // cinematic replay hook: button lives beside To Battle (created in wireUI)
  const introBtn = document.getElementById('briefIntroBtn');
  if (introBtn) {
    const hasIntro = !!introForScenario(sc);
    introBtn.classList.toggle('hidden', !hasIntro);
    document.getElementById('briefIntroToggle')?.classList.toggle('hidden', !hasIntro);
    if (hasIntro) introBtn.textContent =
      localStorage.getItem(`boe-intro-seen-${sc.id}`) ? '▶ Replay Intro' : '▶ Watch Intro';
  }
  drawDeployment(sc);
  renderBriefingRoster(sc,
    side => statTraitsFor(sc.id, side),
    side => modsFromTraits(statTraitsFor(sc.id, side)));
  $('briefing').scrollTop = 0; $('briefing').scrollLeft = 0; syncModalStability();
}

export function segWire(id: string, cb: (v: string) => void) {
  const el = $(id);
  el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    el.querySelectorAll('button').forEach(x => x.classList.remove('on'));
    b.classList.add('on');
    cb((b as HTMLElement).dataset.v!);
  }));
}

export function wireUI() {
  buildMenu();
  wireArena();
  const startTest = async () => {
    G.audio.unlock(); void tryLandscapeLock(); await ensureRapier();
    G.difficulty = 'normal';
    startBattle(customBattleScenario(1, 0, false, 1), 'a', false, undefined,
      { deploy: true, onExit: backToMenu });
    toast('Field Battle: deploy first - drag units in the gold zone, dig earthworks with line infantry, then Start Battle.', 'good');
  };
  // Observer entry: fresh random seed per watch (shown in toast /
  // pause / results); rematch same-seed reproduces it exactly,
  // rematch new-seed steps it deterministically (battle.nextSeed).
  const watchSeed = () => (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0;
  const startWatch = async (sc: ScenarioDef, side: Side = 'a') => {
    G.audio.unlock(); void tryLandscapeLock(); await ensureRapier();
    G.difficulty = 'normal'; // even terms both sides
    startBattle(sc, side, true, watchSeed());
  };
  $('testWatchBtn').addEventListener('click', () =>
    startWatch(customBattleScenario(1, 0, false, 1), 'a'));
  $('siegeWatchBtn').addEventListener('click', () => startWatch(SIEGE, 'a'));
  $('sortToggle').addEventListener('click', () => {
    G.menuSort = G.menuSort === 'chapters' ? 'chrono' : 'chapters';
    $('sortToggle').textContent = G.menuSort === 'chapters' ? 'Order: chapters' : 'Order: chronological (1330-1877)';
    buildMenu();
  });
  $('testBtn').addEventListener('click', startTest);
  const startSiege = async (side: Side) => {
    G.audio.unlock(); void tryLandscapeLock(); await ensureRapier(); G.difficulty = 'normal';
    startBattle(SIEGE, side, false, undefined, { deploy: true, onExit: backToMenu });
    toast(side==='a' ? 'Fortress Siege: deploy, then force the gate, ladder the walls (order infantry beyond them), or breach with ballistae.'
                     : 'Fortress Siege: deploy the reserve, then man the parapet (55% cover, height bonus). Wall archers stay on the wall.', 'good');
  };
  $('siegeAtkBtn').addEventListener('click', () => startSiege('a'));
  $('siegeDefBtn').addEventListener('click', () => startSiege('b'));
  if (new URLSearchParams(location.search).has('siege')) startSiege('a');
  // Fort test link (Issue #30): ?fort attacks, ?fort=b defends. No menu
  // button yet; the old siege keeps its menu entry until the new one
  // is playable (approved plan, Issue #25).
  const fortParam = new URLSearchParams(location.search).get('fort');
  if (fortParam !== null) void (async () => {
    G.audio.unlock(); await ensureRapier(); G.difficulty = 'normal';
    startBattle(FORT, fortParam === 'b' ? 'b' : 'a', false, undefined, { onExit: backToMenu });
  })();
  if (new URLSearchParams(location.search).has('test')) startTest();
  $('rotateDismiss').addEventListener('click', () => { G.rotateDismissed = true; updateRotateHint(); });
  $('hintDismiss').addEventListener('click', () => {
    localStorage.setItem('boe-hint-dismissed', '1');
    $('hint').classList.add('hidden');
  });
  $('zoomInBtn').addEventListener('click', () => { G.cam.dist = clamp(G.cam.dist*.72, 20, 340); });
  $('zoomOutBtn').addEventListener('click', () => { G.cam.dist = clamp(G.cam.dist*1.38, 20, 340); });
  $('focusBtn').addEventListener('click', () => {
    const u = G.selected[0];
    if (u) { G.cam.dist = clamp(Math.min(G.cam.dist, 70), 20, 340); centerOnUnit(u); showInfo(`Focused ${u.name}.`); }
    else showInfo('Select a unit first, then tap focus.');
  });
  $('clearSelBtn').addEventListener('click', () => clearSelection());
  $('boxBtn').addEventListener('click', () => {
    G.boxMode = !G.boxMode;
    $('boxBtn').classList.toggle('on', G.boxMode);
    showInfo(G.boxMode ? 'Box select ON: drag a rectangle around your units.' : 'Box select off. Tap units to select.');
  });
  if (isCoarse()) {
    // Swap only the hint text: assigning innerHTML would destroy the
    // #hintDismiss button (and its click listener wired above), leaving
    // the touch hint undismissible.
    const hint = $('hint'), dismiss = $('hintDismiss');
    for (const node of [...hint.childNodes]) if (node !== dismiss) node.remove();
    hint.insertAdjacentHTML('beforeend', 'Tap unit = select &middot; ground = move &middot; enemy = attack<br>Drag = pan &middot; pinch = zoom/rotate &middot; &#9634; = box select<br>Run is default; walk, melee mode (ranged troops), formation in panel; exit in pause');
    // D23: phone help/setup must not instruct mouse/keyboard controls.
    const swap = (root: HTMLElement) => {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        n.textContent = (n.textContent || '')
          .replace(/left-click/gi, 'tap').replace(/right-click/gi, 'tap')
          .replace(/right-drag/gi, 'drag').replace(/click a unit card/gi, 'tap a unit card')
          .replace(/Ctrl\+A to select your whole army, or Ctrl\+1\.\.9 to set a group, 1\.\.9 to recall/g,
            'the box-select button to select several units')
          .replace(/WASD \/ arrows \/ Alt-drag pan, Q\/E rotate, wheel zoom, minimap click jumps/g,
            'drag to pan, pinch to zoom and rotate, tap the minimap to jump')
          .replace(/<b>WASD<\/b> pan, <b>Q\/E<\/b> rotate, wheel zoom, right-drag with nothing selected tilts the camera\. <b>Space<\/b> pause\./g,
            'drag to pan, pinch to zoom and rotate. Pause is in the tray.')
          .replace(/Space or the round pause button/g, 'The round pause button')
          .replace(/Esc \(with nothing selected\) opens the pause sheet/g,
            'The pause sheet holds')
          .replace(/R or the Run button/g, 'The Run button')
          .replace(/M or the Melee mode button/g, 'The Melee mode button')
          .replace(/G is the quick square\/shieldwall toggle/g, 'formation is manual in the panel')
          .replace(/H: save/g, 'Save').replace(/G toggles/g, 'The formation dropdown toggles')
          .replace(/V = attack nearest enemy\./g, '')
          .replace(/C: artillery/g, 'The ammo button: artillery')
          .replace(/WASD/g, 'Drag').replace(/Q\/E/g, 'pinch')
          .replace(/wheel zoom/g, 'pinch zoom').replace(/Space/g, 'Pause');
      }
    };
    swap($('help')); swap($('setup'));
  }
  $('boxesBtn').addEventListener('click', () => {
    G.showBoxes = !G.showBoxes;
    $('boxesBtn').classList.toggle('on', G.showBoxes);
    toast(G.showBoxes ? 'Footprints ON: yellow marks each unit\'s ground footprint.' : 'Footprints off.');
  });
  $('restartBtn').addEventListener('click', async () => {
    await ensureRapier();
    startBattle(G.scenario, G.playerSide, G.aiVsAi, getBattleSeed(),
      G.aiVsAi ? {} : { deploy: true, onExit: backToMenu });
    toast(G.aiVsAi ? `Restarted watching from deployment (same seed ${getBattleSeed()}).`
                   : 'Back to deployment: rearrange, dig, then Start Battle.');
  });
  // Observer pause/results controls: take either side, rematch seeds.
  const rematchWatch = async (seed: number) => {
    $('results').classList.add('hidden');
    $('pauseSheet').classList.add('hidden');
    G.paused = false;
    $('pauseBtn').innerHTML = '&#10073;&#10073;'; $('pauseBtn').classList.remove('on');
    await ensureRapier();
    startBattle(G.scenario, 'a', true, seed);
  };
  $('obsTakeA').addEventListener('click', () => { if (takeControl('a') && G.paused) togglePause(); });
  $('obsTakeB').addEventListener('click', () => { if (takeControl('b') && G.paused) togglePause(); });
  $('obsRematchSameBtn').addEventListener('click', () => rematchWatch(getBattleSeed()));
  $('obsRematchNewBtn').addEventListener('click', () => rematchWatch(nextSeed(getBattleSeed())));
  $('resRematchSameBtn').addEventListener('click', () => rematchWatch(getBattleSeed()));
  $('resRematchNewBtn').addEventListener('click', () => rematchWatch(nextSeed(getBattleSeed())));

  const BUILDER_BUDGET = 1800;
  const builderArmy: Record<string, number> = {};
  const builderTypes = () => {
    const suf = G.customOpts.side === 'blue' ? 'Blue' : 'Red';
    return ['lineInf'+suf,'grenadier'+suf,'lightInf'+suf,'heavyCav'+suf,'hussar'+suf,'dragoon'+suf,
      ...(suf==='Red' ? ['rifleLightRed'] : ['horseArtilleryBlue']), 'artillery'+suf];
  };
  const builderPoints = () => Object.entries(builderArmy)
    .reduce((sum,[k,n]) => sum + n * unitValue(UNITS[k]), 0);
  const builderCount = () => Object.values(builderArmy).reduce((a,b)=>a+b,0);
  const renderBuilder = () => {
    const rows = $('builderRows'); if (!rows) return; rows.innerHTML = '';
    for (const k of builderTypes()) {
      const d = UNITS[k]; if (!d) continue;
      const row = document.createElement('div'); row.className = 'builder-row';
      row.innerHTML = `<b>${d.name}</b><span>${unitValue(d)} pts - ${Math.round(d.men * G.menScale)} men</span>` +
        `<button aria-label="remove">-</button><span>${builderArmy[k]||0}</span><button aria-label="add">+</button>`;
      const btns2 = row.querySelectorAll('button');
      btns2[0].addEventListener('click', () => { builderArmy[k] = Math.max(0,(builderArmy[k]||0)-1); renderBuilder(); });
      btns2[1].addEventListener('click', () => {
        const art = Object.entries(builderArmy).filter(([kk])=>UNITS[kk].artillery)
          .reduce((a,[,n])=>a+n,0);
        if (builderPoints() + unitValue(d) > BUILDER_BUDGET) { showInfo('Over the 1800 point budget.'); return; }
        if (builderCount() >= POINTS.maxUnits) { showInfo('Max 16 units.'); return; }
        if (d.artillery && art >= POINTS.artilleryCap) { showInfo('Max 3 artillery.'); return; }
        builderArmy[k] = (builderArmy[k]||0)+1; renderBuilder();
      });
      const sb = statCardButton(k, () => statOptsFor('custom',
        G.customOpts.side === 'blue' ? 'b' : 'a', {
          factionLabel: G.customOpts.side === 'blue' ? 'Bluecoats' : 'Redcoats',
          menScale: G.menScale,
          menNote: `at ${G.menScale}x troops per unit`,
        }));
      sb.style.width = 'auto'; sb.style.minWidth = '54px'; sb.style.fontSize = '12px';
      row.appendChild(sb);
      rows.appendChild(row);
    }
    $('builderTotal').textContent = builderCount()
      ? `Your army: ${countUnits(builderCount())}, ${builderPoints()} / ${BUILDER_BUDGET} points. Start uses this army.`
      : 'No units picked: Start uses the preset line of battle.';
  };
  $('customBtn').addEventListener('click', () => { renderBuilder();
    G.audio.unlock();
    $('menu').classList.add('hidden'); $('setup').classList.remove('hidden');
    const sc = $('setup').querySelector('.setup-card'); if (sc) sc.scrollTop = 0;
    syncModalStability();
  });
  $('customBackBtn').addEventListener('click', () => {
    $('setup').classList.add('hidden'); $('menu').classList.remove('hidden');
  });
  $('briefBack').addEventListener('click', () => {
    $('briefing').classList.add('hidden'); $('menu').classList.remove('hidden'); G.phase = 'menu'; buildMenu();
  });
  segWire('briefDiff', v => { G.difficulty = v as typeof G.difficulty; });
  // Cinematic intro: plays on first To Battle for scenarios that have one,
  // replayable any time from the briefing button. Headless QA (webdriver)
  // skips the auto-play so sim lanes see the deployment immediately;
  // ?intro=1 forces it, the replay button always plays.
  const startWithIntro = async (force: boolean) => {
    G.audio.unlock(); void tryLandscapeLock(); await ensureRapier();
    const sc = G.briefingScenario;
    const side = G.briefingSide;
    const intro = introForScenario(sc);
    const seen = localStorage.getItem(`boe-intro-seen-${sc.id}`);
    const forced = force || new URLSearchParams(location.search).has('intro');
    const introsOff = localStorage.getItem('boe-intros-off') === '1';
    const playAfterDeploy = intro && (forced || (!seen && !introsOff && !navigator.webdriver));
    if (playAfterDeploy) localStorage.setItem(`boe-intro-seen-${sc.id}`, '1');
    // Deployment phase first; the cinematic (which snapshots and
    // restores the deployment) plays over YOUR arrangement when you
    // press Start Battle.
    startBattle(sc, side, false, undefined, {
      deploy: true, onExit: backToMenu,
      onBattleStart: playAfterDeploy
        ? () => { void playIntro(intro, side); } : undefined,
    });
  };
  $('briefStart').addEventListener('click', () => { void startWithIntro(false); });
  $('briefWatchBtn').addEventListener('click', () => {
    void startWatch(G.briefingScenario, G.briefingSide);
  });
  const introBtn = document.createElement('button');
  introBtn.id = 'briefIntroBtn'; introBtn.className = 'ghost-btn hidden';
  introBtn.textContent = '▶ Watch Intro';
  introBtn.addEventListener('click', () => { void startWithIntro(true); });
  $('briefStart').after(introBtn);
  const introToggle = document.createElement('button');
  introToggle.id = 'briefIntroToggle'; introToggle.className = 'ghost-btn hidden';
  const syncToggle = () => {
    introToggle.textContent = localStorage.getItem('boe-intros-off') === '1'
      ? 'Intros: Off' : 'Intros: On';
  };
  syncToggle();
  introToggle.addEventListener('click', () => {
    if (localStorage.getItem('boe-intros-off') === '1')
      localStorage.removeItem('boe-intros-off');
    else localStorage.setItem('boe-intros-off', '1');
    syncToggle();
  });
  introBtn.after(introToggle);
  segWire('optDiff', v => { G.customOpts.difficulty = v; G.difficulty = v as typeof G.difficulty; updateDiffNote(); });
  segWire('optSize', v => { G.customOpts.size = v; });
  segWire('optTerrain', v => { G.customOpts.terrain = parseInt(v); });
  segWire('optSide', v => { G.customOpts.side = v; for (const k in builderArmy) delete builderArmy[k]; renderBuilder(); });
  segWire('optQuality', v => { G.quality = v as typeof G.quality; applyQuality(); });
  updateDiffNote();
  const buildCustom = (even: boolean) => {
    const scale = G.customOpts.size==='small' ? .68 : G.customOpts.size==='large' ? 1.5 : 1;
    const enemyScale = even ? 1
      : G.difficulty==='easy' ? .85 : G.difficulty==='hard' ? 1.15 : 1;
    let sc2 = customBattleScenario(scale, G.customOpts.terrain, G.customOpts.side==='blue', enemyScale);
    if (armyMode()) return buildArmyBattle(sc2, scale, enemyScale);
    if (builderCount() > 0) sc2 = customFromPoints(sc2, builderArmy, G.customOpts.side==='blue' ? 'blue' : 'red');
    return sc2;
  };
  $('startBtn').addEventListener('click', async () => {
    G.audio.unlock(); await ensureRapier();
    G.difficulty = G.customOpts.difficulty as typeof G.difficulty;
    startBattle(buildCustom(false), 'a', false, undefined,
      { deploy: true, onExit: backToMenu });
  });
  $('customSetupWatchBtn').addEventListener('click', () =>
    startWatch(buildCustom(true), 'a'));
  $('customWatchBtn').addEventListener('click', () =>
    startWatch(buildCustom(true), 'a'));
  const rangeBtn = document.createElement('button');
  rangeBtn.className = 'tbtn'; rangeBtn.textContent = 'Range rings: ON';
  rangeBtn.addEventListener('click', () => {
    G.showRangeRings = !G.showRangeRings;
    rangeBtn.textContent = `Range rings: ${G.showRangeRings ? 'ON' : 'OFF'}`;
  });
  $('pauseBtns').appendChild(rangeBtn);
  const advBtn = document.createElement('button');
  advBtn.className = 'tbtn'; advBtn.textContent = 'Advisor: ON';
  advBtn.addEventListener('click', () => {
    G.advisorOn = !G.advisorOn;
    advBtn.textContent = `Advisor: ${G.advisorOn ? 'ON' : 'OFF'}`;
    if (!G.advisorOn) $('advisor').classList.add('hidden');
  });
  $('pauseBtns').appendChild(advBtn);
  const flagBtn = document.createElement('button');
  flagBtn.className = 'tbtn'; flagBtn.textContent = 'Flags: OBVIOUS';
  flagBtn.addEventListener('click', () => {
    G.flagMode = G.flagMode === 'obvious' ? 'subtle' : G.flagMode === 'subtle' ? 'off' : 'obvious';
    flagBtn.textContent = `Flags: ${G.flagMode.toUpperCase()}`;
    showInfo(G.flagMode === 'obvious' ? 'Your units: big outlined flags, pennant and base ring. Enemy flags dimmer.'
      : G.flagMode === 'subtle' ? 'Flags subtle: smaller, no base rings.' : 'Flags off.');
  });
  $('pauseBtns').appendChild(flagBtn);
  // Troops per unit (troop-density lane): 1x / 1.5x / 2x men in every
  // unit, both armies, formations deeper not wider (frontage as
  // authored). Read at battle creation and snapshotted there, so
  // changing it mid-battle applies to the NEXT battle - the toast and
  // the button label both say so. Persisted like the intro toggle.
  const menLabel = () => G.menScale === 2 ? 'Troops per unit: HUGE (2x)'
    : G.menScale === 1.5 ? 'Troops per unit: LARGE (1.5x)'
    : 'Troops per unit: STANDARD (1x)';
  const menBtn = document.createElement('button');
  menBtn.className = 'tbtn'; menBtn.textContent = menLabel();
  menBtn.setAttribute('data-tip', 'Men in every unit, both armies. Formations get deeper, not wider. Applies from the next battle; bigger armies need a faster phone');
  const syncMenSegs = () => {
    menBtn.textContent = menLabel();
    document.querySelectorAll('[data-men-seg] button').forEach(b =>
      b.classList.toggle('on', parseFloat((b as HTMLElement).dataset.v!) === G.menScale));
  };
  const setMenScale = (v: number, announce: boolean) => {
    G.menScale = v;
    try { localStorage.setItem('boe-men-scale', String(v)); } catch { /* private mode */ }
    syncMenSegs();
    if (announce) showInfo(v === 1
      ? 'Troops per unit STANDARD (1x) from the next battle.'
      : `Troops per unit ${v === 2 ? 'HUGE (2x)' : 'LARGE (1.5x)'} from the next battle: every unit fields ${v}x men in deeper formations, both armies alike. Restart or start a new battle to see it.`);
  };
  menBtn.addEventListener('click', () =>
    setMenScale(G.menScale === 1 ? 1.5 : G.menScale === 1.5 ? 2 : 1, true));
  $('pauseBtns').appendChild(menBtn);
  // Same choice where battles are set up: briefing (after difficulty)
  // and custom setup (after graphics), injected so index.html - the
  // shared HUD hotspot - stays untouched.
  const menSegRow = (label: string) => {
    const row = document.createElement('div');
    row.className = 'opt-row';
    row.innerHTML = `<label>${label}</label><div class="seg" data-men-seg>` +
      `<button data-v="1" data-tip="Authored unit sizes">Standard</button>` +
      `<button data-v="1.5" data-tip="1.5x men per unit, deeper formations, both armies">Large 1.5x</button>` +
      `<button data-v="2" data-tip="2x men per unit, deeper formations, both armies. Needs a faster phone">Huge 2x</button></div>`;
    row.querySelectorAll('button').forEach(b => b.addEventListener('click', () =>
      setMenScale(parseFloat((b as HTMLElement).dataset.v!), false)));
    return row;
  };
  const briefDiff = document.getElementById('briefDiff');
  if (briefDiff) {
    // Briefing uses h3 + seg, not opt-row.
    const h = document.createElement('h3');
    h.textContent = 'Troops per unit';
    const segRow = menSegRow('Troops per unit');
    const seg = segRow.querySelector('[data-men-seg]')!;
    briefDiff.after(h, seg);
  }
  const optQuality = document.getElementById('optQuality');
  if (optQuality?.parentElement) optQuality.parentElement.after(menSegRow('Troops per unit'));
  syncMenSegs();
  // Army builder DOM (lane E): index.html carries the builder CSS and
  // renderBuilder/buildCustom are wired, but the rows container was
  // lost from the setup card - inject it here (shared-file hotspot
  // stays untouched) so the builder and its stat cards are reachable.
  if (!document.getElementById('builderRows')) {
    const wrap = document.createElement('div');
    wrap.id = 'builderWrap';
    wrap.innerHTML = '<h3 style="color:var(--brass);font-variant:small-caps;' +
      'margin:14px 0 4px">Army builder (1800 pts) - Stats opens the unit card</h3>' +
      '<div id="builderRows"></div><div id="builderTotal" class="brief-note"></div>';
    const startBtn = document.getElementById('startBtn');
    if (startBtn?.parentElement) startBtn.parentElement.insertBefore(wrap, startBtn);
    renderBuilder();
  }
  mountArmyPicker();
  // UI diet: these controls live only in the pause sheet (statically in
  // index.html); re-appending orders them after the range/advisor/flags
  // toggles above, with Exit to Main Menu last and full-width.
  for (const id of ['soundBtn','qualityBtn','helpBtn','boxesBtn','restartBtn','menuBtn','fps'])
    $('pauseBtns').appendChild($(id));
  $('resumeBtn').addEventListener('click', () => { if (G.paused) togglePause(); });
  $('advisorDo').addEventListener('click', () => {
    $('advisor').classList.add('hidden'); G.advisorAction?.(); G.advisorAction = null;
  });
  $('advisorDismiss').addEventListener('click', () => {
    $('advisor').classList.add('hidden'); G.advisorDismissedUntil = G.battleTime + 180;
  });
  $('pauseBtn').addEventListener('click', togglePause);
  $('speedBtn').addEventListener('click', cycleSpeed);
  $('soundBtn').addEventListener('click', () => {
    G.audio.unlock(); G.audio.setMuted(!G.audio.muted);
    $('soundBtn').textContent = G.audio.muted ? 'Muted' : 'Sound';
    $('soundBtn').classList.toggle('on', G.audio.muted);
  });
  $('qualityBtn').addEventListener('click', () => {
    G.quality = G.quality==='high' ? 'low' : 'high'; applyQuality();
    toast(`Graphics: ${G.quality}. ${G.quality==='high'?'Shadows on, full resolution.':'Shadows off, lower resolution for speed.'}`);
  });
  $('helpBtn').addEventListener('click', () => {
    syncModalStability();
    $('help').classList.remove('hidden');
    const card = $('help').querySelector('.card'); if (card) card.scrollTop = 0;
  });
  $('helpClose').addEventListener('click', () => $('help').classList.add('hidden'));
  let exitArmed = 0;
  $('menuBtn').addEventListener('click', () => {
    if (G.phase === 'battle' && !G.winner && performance.now() - exitArmed > 4000) {
      exitArmed = performance.now();
      $('menuBtn').textContent = 'Tap again to exit battle';
      toast('Exit to main menu? Tap Exit again to confirm - battle progress is lost.', 'bad');
      window.setTimeout(() => { $('menuBtn').textContent = 'Exit to Main Menu'; }, 4200);
      return;
    }
    exitArmed = 0; $('menuBtn').textContent = 'Exit to Main Menu';
    backToMenu();
  });
  $('rematchBtn').addEventListener('click', async () => {
    $('results').classList.add('hidden'); await ensureRapier();
    // Observer session (incl. after take-control): rematch watches
    // again with the same seed; the seed buttons beside it say so.
    if (observerActive()) startBattle(G.scenario, 'a', true, getBattleSeed());
    else startBattle(G.scenario, G.playerSide, G.aiVsAi, getBattleSeed(),
      G.aiVsAi ? {} : { deploy: true, onExit: backToMenu });
  });
  $('newBattleBtn').addEventListener('click', backToMenu);
  ($('minimap') as HTMLCanvasElement).addEventListener('click', (ev) => {
    const r = (ev.target as HTMLElement).getBoundingClientRect();
    G.cam.x = ((ev.clientX-r.left)/r.width)*460-230;
    G.cam.z = ((ev.clientY-r.top)/r.height)*340-170;
  });
}

export function updateDiffNote() {
  $('diffNote').textContent = G.customOpts.difficulty==='easy'
    ? 'Easy: enemy fields 15% fewer men, shoots 20% worse, reacts slowly, and ignores terrain.'
    : G.customOpts.difficulty==='hard'
    ? 'Hard: enemy fields 15% more men, +15% accuracy and morale, reacts fast, and uses terrain fully - crest, wood edge, dead ground, threat-aware routes. No hidden cheats beyond that.'
    : 'Normal: even armies, even skill, enemy uses terrain. The honest fight.';
}

export function applyQuality() {
  $('qualityBtn').textContent = G.quality==='high' ? 'High' : 'Low';
  applyWeather(); resize();
}

export function togglePause() {
  if (G.phase === 'deployment') {
    toast('Deployment: arrange your army, then Start Battle. Exit is in the deployment panel.');
    return;
  }
  G.paused = !G.paused;
  syncModalStability();
  $('pauseSheet').classList.toggle('hidden', !G.paused || G.phase !== 'battle');
  if (G.paused) { const card = $('pauseSheet').querySelector('.card'); if (card) card.scrollTop = 0;
    renderObserverPanels(); }
  $('pauseBtn').innerHTML = G.paused ? '&#9654;' : '&#10073;&#10073;';
  $('pauseBtn').classList.toggle('on', G.paused);
  if (G.phase==='battle') toast(G.paused
    ? (G.aiVsAi ? 'Paused. Graphs, journal, take control and rematch below.'
                : 'Paused. Issue orders freely.')
    : 'Battle resumes.');
}

export function cycleSpeed() {
  const speeds = G.aiVsAi || G.speedMul > 3 ? [.5, 1, 2, 3, 4] : [.5, 1, 2, 3];
  G.speedMul = speeds[(speeds.indexOf(G.speedMul)+1) % speeds.length];
  $('speedBtn').textContent = `${G.speedMul}x`;
}

export function backToMenu() {
  arenaActive = false;
  document.body.classList.remove('arena-on');
  const ap = document.getElementById('arenaPanel'); if (ap) ap.style.display = 'none';
  clearDeployment();
  G.phase = 'menu'; G.winner = null; G.paused = false; G.speedMul = 1;
  G.selected = []; G.panelStructSig = '';
  $('pauseBtn').innerHTML = '&#10073;&#10073;'; $('pauseBtn').classList.remove('on');
  $('speedBtn').textContent = '1x';
  $('toasts').innerHTML = ''; $('advisor').classList.add('hidden');
  $('rotateHint').classList.add('hidden'); $('banner').classList.add('hidden');
  for (const id of ['topbar','minimapWrap','unitCards','objectiveBar','hint','selPanel','results','briefing','setup','touchControls','infoBar','help','deployPanel'])
    $(id).classList.add('hidden');
  $('pauseSheet').classList.add('hidden');
  $('menu').classList.remove('hidden');
  updateRotateHint();
  buildMenu();
}

// ============================================================ duel arena
// Lane R: any two unit defs, instant 1v1 (menu card + ?arena debug URL
// + __game.startArena). DOM is injected here instead of index.html so
// the shared HUD file stays untouched; builder/params are pure in
// data/arena.ts, map JSON in data/map-format.ts. The setup overlay is
// also the minimal map editor: preset grounds regenerate the JSON,
// edit/validate/import/export roundtrip through validateMap.
let arenaOpts: ArenaOpts = { ...ARENA_DEFAULTS };
let arenaActive = false;
let arenaTimer: number | null = null;

export function currentArenaOpts(): ArenaOpts { return arenaOpts; }

export async function startArena(raw: Partial<ArenaOpts> = {}): Promise<ArenaOpts> {
  arenaOpts = normalizeArenaOpts({ ...arenaOpts, ...raw });
  const { opts, scenario } = arenaScenario(arenaOpts);
  arenaOpts = opts;
  G.audio.unlock(); void tryLandscapeLock();
  await ensureRapier();
  // Starting (menu, setup, debug URL, or __game) always closes the
  // setup overlay; startBattle resets pause, so drop the paused flag.
  document.getElementById('arenaSetup')?.classList.add('hidden');
  arenaSetupPaused = false;
  G.difficulty = 'normal'; // arena is an even-terms test, always
  startBattle(scenario, opts.side === 'ai' ? 'a' : opts.side,
    opts.side === 'ai', opts.seed);
  arenaActive = true;
  // Lane C: arena stats replace the hint (body.arena-on hides it)
  document.body.classList.add('arena-on');
  $('hint').classList.add('hidden');
  // Frame both units: centre between spawns, behind the player's side.
  const [ua, ub] = G.units;
  if (ua && ub) {
    G.cam.x = (ua.x + ub.x) / 2; G.cam.z = (ua.z + ub.z) / 2;
    G.cam.dist = clamp(Math.hypot(ua.x - ub.x, ua.z - ub.z) * 1.15, 70, 230);
    G.cam.yaw = opts.side === 'b' ? Math.PI : 0;
    G.cam.pitch = 0.8;
    offsetCameraForTray();
  }
  showArenaPanel();
  if (!opts.map) {
    try { history.replaceState(null, '', arenaParams(opts)); } catch { /* file:// */ }
  }
  toast(`Arena: ${UNITS[opts.a].name} vs ${UNITS[opts.b].name} on ` +
    `${opts.map ? `map "${opts.map.id}"` : opts.terrain} ground, seed ${opts.seed}. ` +
    (opts.side === 'ai' ? 'Watching both AI.' : 'Your unit holds; give it orders when ready.'), 'good');
  return opts;
}

export function arenaStatsText(): string {
  const lines = [
    `t=${G.battleTime.toFixed(1)}s seed=${getBattleSeed()} ` +
    `phase=${G.phase}${G.winner ? ` winner=${G.winner}` : ''} fps=${G.fps}`,
  ];
  for (const u of G.units) {
    const alive = u.men.filter(m => m.alive).length;
    lines.push(
      `${u.side.toUpperCase()} ${u.name} [${u.defKey}/${u.formation}] ` +
      `${alive}/${u.initial} men morale ${Math.round(u.morale)} ${u.state}` +
      `${u.engaged ? ' ENGAGED' : ''} kills ${u.kills} cas ${u.casualties} ` +
      `ammo ${u.ammo} fatigue ${Math.round(u.fatigue)} ` +
      `order ${u.order} @(${Math.round(u.x)},${Math.round(u.z)})`);
  }
  return lines.join('\n');
}

export function arenaState() {
  return {
    active: arenaActive,
    opts: { ...arenaOpts, map: arenaOpts.map?.id ?? null },
    seed: getBattleSeed(),
    stats: arenaStatsText(),
    units: G.units.map(u => ({
      defKey: u.defKey, side: u.side, formation: u.formation,
      men: u.men.filter(m => m.alive).length, initial: u.initial,
      morale: Math.round(u.morale), state: u.state, kills: u.kills,
      casualties: u.casualties, engaged: u.engaged,
      x: Math.round(u.x), z: Math.round(u.z),
    })),
  };
}

function arenaEl<K extends keyof HTMLElementTagNameMap>(
  tag: K, css: string, text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.style.cssText = css;
  if (text !== undefined) el.textContent = text;
  return el;
}
const ARENA_BTN = 'background:#3a2c14;color:#f3e9d2;border:1px solid #c9a227;' +
  'border-radius:8px;padding:7px 12px;font:inherit;cursor:pointer';
const ARENA_INPUT = 'background:#1d1608;color:#f3e9d2;border:1px solid #8a6d2f;' +
  'border-radius:6px;padding:6px;font:inherit;max-width:100%';

function arenaCardOpts(u: (typeof G.units)[number]): StatCardOpts {
  return statOptsFor(G.scenario.id, u.side, {
    name: u.name,
    factionLabel: u.side === 'a' ? G.scenario.factionA : G.scenario.factionB,
    live: {
      menAlive: u.men.filter(m => m.alive).length, menInitial: u.initial,
      morale: u.morale, fatigue: u.fatigue, kills: u.kills,
      casualties: u.casualties,
      ammo: (u.def.missile || u.def.artillery) ? u.ammo : undefined,
      ammoMax: u.def.artillery ? 40 : undefined,
      formation: u.formation, state: u.state,
    },
  });
}

function showArenaPanel() {
  let panel = document.getElementById('arenaPanel');
  if (!panel) {
    // Lane C: layout in index.html #arenaPanel (clears tray/hint/panel)
    panel = arenaEl('div', '');
    panel.id = 'arenaPanel';
    const title = arenaEl('div', '', 'Duel Arena');
    title.id = 'arenaPanelTitle';
    const stats = arenaEl('pre', '');
    stats.id = 'arenaStats';
    const row = arenaEl('div', '');
    row.className = 'arena-row';
    const mkBtn = (label: string, fn: () => void) => {
      const b = arenaEl('button', ARENA_BTN, label);
      b.addEventListener('click', fn);
      row.appendChild(b);
      return b;
    };
    mkBtn('Reset (same seed)', () => { void startArena({}); });
    mkBtn('New seed', () => {
      void startArena({ seed: nextSeed(arenaOpts.seed) });
    });
    mkBtn('Setup', () => openArenaSetup());
    mkBtn('Card A', () => { const u = G.units[0]; if (u) openStatCard(u.defKey, arenaCardOpts(u)); });
    mkBtn('Card B', () => { const u = G.units[1]; if (u) openStatCard(u.defKey, arenaCardOpts(u)); });
    mkBtn('Stats on/off', () => {
      const st = document.getElementById('arenaStats');
      if (st) st.style.display = st.style.display === 'none' ? '' : 'none';
    });
    panel.append(title, stats, row);
    document.body.appendChild(panel);
  }
  panel.style.display = '';
  const title = document.getElementById('arenaPanelTitle');
  if (title) title.textContent =
    `Duel Arena: ${UNITS[arenaOpts.a].name} vs ${UNITS[arenaOpts.b].name} ` +
    `(${arenaOpts.map ? 'map ' + arenaOpts.map.id : arenaOpts.terrain}, seed ${arenaOpts.seed})`;
  if (arenaTimer !== null) window.clearInterval(arenaTimer);
  const tick = () => {
    if (!arenaActive || G.phase === 'menu' || G.phase === 'briefing') {
      if (panel) panel.style.display = 'none';
      return;
    }
    const stats = document.getElementById('arenaStats');
    if (stats) stats.textContent = arenaStatsText();
  };
  tick();
  arenaTimer = window.setInterval(tick, 250);
}

function fillDefSelect(sel: HTMLSelectElement, value: string) {
  sel.innerHTML = '';
  for (const key of Object.keys(UNITS).sort()) {
    const o = document.createElement('option');
    o.value = key;
    o.textContent = `${UNITS[key].name} (${key})`;
    sel.appendChild(o);
  }
  sel.value = value;
}
function fillFormationSelect(sel: HTMLSelectElement, defKey: string,
                             value?: string) {
  sel.innerHTML = '';
  for (const f of UNITS[defKey].formations) {
    const o = document.createElement('option');
    o.value = f; o.textContent = f;
    sel.appendChild(o);
  }
  sel.value = value && UNITS[defKey].formations.includes(value)
    ? value : UNITS[defKey].formations[0];
}

let arenaSetupBuilt = false;
let arenaSetupPaused = false;
export function openArenaSetup() {
  if (!arenaSetupBuilt) buildArenaSetup();
  syncArenaSetup();
  // Editing a map mid-battle should not cost the battle: pause on
  // open, resume on close (Start resets pause via startBattle).
  arenaSetupPaused = G.phase === 'battle' && !G.paused;
  if (arenaSetupPaused) togglePause();
  $('arenaSetup').classList.remove('hidden');
}
function closeArenaSetup() {
  $('arenaSetup').classList.add('hidden');
  if (arenaSetupPaused && G.phase === 'battle' && G.paused) togglePause();
  arenaSetupPaused = false;
}

function syncArenaSetup() {
  const get = (id: string) => document.getElementById(id) as HTMLInputElement;
  fillDefSelect(get('arenaDefA') as unknown as HTMLSelectElement, arenaOpts.a);
  fillDefSelect(get('arenaDefB') as unknown as HTMLSelectElement, arenaOpts.b);
  fillFormationSelect(get('arenaFormA') as unknown as HTMLSelectElement,
    arenaOpts.a, arenaOpts.formA);
  fillFormationSelect(get('arenaFormB') as unknown as HTMLSelectElement,
    arenaOpts.b, arenaOpts.formB);
  get('arenaSide').value = arenaOpts.side;
  get('arenaTerrain').value = arenaOpts.terrain;
  get('arenaSeed').value = String(arenaOpts.seed);
  get('arenaSep').value = String(arenaOpts.separation);
  get('arenaScale').value = String(arenaOpts.scale);
  refreshArenaSummaries();
  const map = arenaOpts.map ?? arenaMap(arenaOpts.terrain, arenaOpts.separation);
  get('arenaMapJson').value = serializeMap(map);
  get('arenaMapMsg').textContent = arenaOpts.map
    ? `Custom ground "${arenaOpts.map.id}" loaded. Start uses it; ` +
      'changing terrain preset clears it.'
    : 'Preset ground. Edit, check it, then Load & Start - or save it to a file.';
}

function refreshArenaSummaries() {
  const get = (id: string) => document.getElementById(id) as HTMLInputElement;
  const a = get('arenaDefA').value, b = get('arenaDefB').value;
  get('arenaSumA').textContent = arenaDefSummary(a);
  get('arenaSumB').textContent = arenaDefSummary(b);
}

function readArenaSetup(): Partial<ArenaOpts> {
  const get = (id: string) => document.getElementById(id) as HTMLInputElement;
  return {
    a: get('arenaDefA').value, b: get('arenaDefB').value,
    formA: get('arenaFormA').value, formB: get('arenaFormB').value,
    side: get('arenaSide').value as ArenaOpts['side'],
    terrain: get('arenaTerrain').value as ArenaOpts['terrain'],
    seed: Number(get('arenaSeed').value),
    separation: Number(get('arenaSep').value),
    scale: Number(get('arenaScale').value),
  };
}

function buildArenaSetup() {
  arenaSetupBuilt = true;
  const overlay = arenaEl('div',
    'position:fixed;inset:0;z-index:60;overflow:auto;padding:14px;' +
    'background:radial-gradient(ellipse at 50% 35%,rgba(60,48,26,.55),rgba(8,6,3,.92) 75%);' +
    'display:flex;align-items:flex-start;justify-content:center');
  overlay.id = 'arenaSetup';
  overlay.className = 'hidden';
  const card = arenaEl('div',
    'background:rgba(24,20,14,.97);border:1px solid #c9a227;border-radius:14px;' +
    'max-width:760px;width:100%;padding:20px 22px;color:#f3e9d2');
  card.className = 'arena-card';
  const h = arenaEl('h2', 'margin:0 0 4px;color:#e8c96a', 'Duel Arena');
  const sub = arenaEl('div', 'color:#cbbd97;margin-bottom:14px;font-size:14px',
    'Any two units, instant one-on-one. Pick unit types, formations, your side and ground - or load a custom ground.');
  card.append(h, sub);

  const grid = arenaEl('div',
    'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:12px');
  const field = (label: string, control: HTMLElement, id?: string) => {
    const wrap = arenaEl('label', 'display:block;font-size:13px;color:#cbbd97');
    wrap.append(arenaEl('div', 'margin-bottom:4px', label), control);
    if (id) control.id = id;
    return wrap;
  };
  const sel = () => arenaEl('select', ARENA_INPUT + ';width:100%');
  const defA = sel(), defB = sel(), formA = sel(), formB = sel();
  const sumA = arenaEl('div', 'font-size:12px;color:#cbbd97;margin-top:4px');
  sumA.id = 'arenaSumA';
  const sumB = arenaEl('div', 'font-size:12px;color:#cbbd97;margin-top:4px');
  sumB.id = 'arenaSumB';
  const colA = arenaEl('div', '');
  colA.append(field('Unit A (south)', defA, 'arenaDefA'),
    field('Formation A', formA, 'arenaFormA'), sumA);
  const colB = arenaEl('div', '');
  colB.append(field('Unit B (north)', defB, 'arenaDefB'),
    field('Formation B', formB, 'arenaFormB'), sumB);
  grid.append(colA, colB);
  card.appendChild(grid);

  const row2 = arenaEl('div',
    'display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));' +
    'gap:12px;margin-top:12px');
  const side = sel();
  for (const [v, t] of [['a', 'Play side A'], ['b', 'Play side B'],
                        ['ai', 'Watch AI vs AI']] as const) {
    const o = document.createElement('option');
    o.value = v; o.textContent = t; side.appendChild(o);
  }
  const terrain = sel();
  for (const t of ARENA_TERRAINS) {
    const o = document.createElement('option');
    o.value = t;
    o.textContent = t === 'hill' ? 'hill (B holds crest)'
      : t === 'wall' ? 'wall + gate (B behind)' : t;
    terrain.appendChild(o);
  }
  const seed = arenaEl('input', ARENA_INPUT + ';width:100%');
  seed.type = 'number';
  const sep = arenaEl('input', ARENA_INPUT + ';width:100%');
  sep.type = 'number'; sep.min = '30'; sep.max = '240'; sep.step = '10';
  const scale = sel();
  for (const v of ['0.5', '1', '1.5', '2']) {
    const o = document.createElement('option');
    o.value = v; o.textContent = `${v}x men`; scale.appendChild(o);
  }
  row2.append(field('Your side', side, 'arenaSide'),
    field('Ground', terrain, 'arenaTerrain'),
    field('Seed', seed, 'arenaSeed'),
    field('Separation (m)', sep, 'arenaSep'),
    field('Unit size', scale, 'arenaScale'));
  card.appendChild(row2);
  // Lane E: full stat card for each picked def (current selection).
  sumA.after(statCardButton(() => defA.value, () => ({
    factionLabel: 'Arena unit A', menScale: Number(scale.value) || 1,
    menNote: `at ${scale.value}x arena scale, formation ${formA.value}`,
  }), 'Unit A stat card'));
  sumB.after(statCardButton(() => defB.value, () => ({
    factionLabel: 'Arena unit B', menScale: Number(scale.value) || 1,
    menNote: `at ${scale.value}x arena scale, formation ${formB.value}`,
  }), 'Unit B stat card'));

  // Minimal map editor: JSON textarea + validate/import/export.
  const mapH = arenaEl('h3', 'margin:18px 0 6px;color:#e8c96a',
    'Custom ground');
  const json = arenaEl('textarea',
    ARENA_INPUT + ';width:100%;height:180px;font-family:monospace;' +
    'font-size:12px;box-sizing:border-box');
  json.id = 'arenaMapJson';
  json.spellcheck = false;
  const msg = arenaEl('pre',
    'white-space:pre-wrap;font-size:12.5px;color:#cbbd97;margin:8px 0');
  msg.id = 'arenaMapMsg';
  const mapRow = arenaEl('div', 'display:flex;flex-wrap:wrap;gap:6px');
  const validateBtn = arenaEl('button', ARENA_BTN, 'Check ground');
  const importBtn = arenaEl('button', ARENA_BTN, 'Load ground & Start');
  const exportBtn = arenaEl('button', ARENA_BTN, 'Save ground file');
  const presetBtn = arenaEl('button', ARENA_BTN, 'Restore preset ground');
  mapRow.append(validateBtn, importBtn, exportBtn, presetBtn);
  card.append(mapH, json, msg, mapRow);

  const startRow = arenaEl('div',
    'display:flex;flex-wrap:wrap;gap:8px;margin-top:18px');
  const startBtn = arenaEl('button',
    ARENA_BTN + ';font-size:18px;padding:12px 26px;background:#6b5210',
    'Start Arena');
  const closeBtn = arenaEl('button', ARENA_BTN, 'Close');
  startRow.append(startBtn, closeBtn);
  card.appendChild(startRow);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  const onDef = (which: 'A' | 'B') => () => {
    const def = (which === 'A' ? defA : defB).value;
    fillFormationSelect(which === 'A' ? formA : formB, def);
    refreshArenaSummaries();
  };
  defA.addEventListener('change', onDef('A'));
  defB.addEventListener('change', onDef('B'));
  terrain.addEventListener('change', () => {
    arenaOpts = { ...arenaOpts, map: undefined,
      terrain: terrain.value as ArenaOpts['terrain'] };
    json.value = serializeMap(arenaMap(arenaOpts.terrain,
      Number(sep.value) || ARENA_DEFAULTS.separation));
    msg.textContent = 'Preset restored. Edit, check it, then Load & Start.';
  });
  const checkMap = (): MapDef | null => {
    let parsed: unknown;
    try { parsed = JSON.parse(json.value); }
    catch (e) {
      msg.textContent = `That ground file could not be read: ${(e as Error).message}`;
      return null;
    }
    const v = validateMap(parsed, UNITS);
    msg.textContent = [
      ...(v.ok ? ['Ground is valid.'] : v.errors.map(e => `Problem: ${e}`)),
      ...v.warnings.map(w => `Note: ${w}`),
    ].join('\n');
    return v.map;
  };
  validateBtn.addEventListener('click', () => { checkMap(); });
  importBtn.addEventListener('click', () => {
    const map = checkMap();
    if (!map) return;
    arenaSetupPaused = false;
    overlay.classList.add('hidden');
    void startArena({ ...readArenaSetup(), map });
  });
  exportBtn.addEventListener('click', () => {
    const map = checkMap();
    if (!map) return;
    const blob = new Blob([serializeMap(map)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `boe-map-${map.id}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
  presetBtn.addEventListener('click', () => {
    arenaOpts = { ...arenaOpts, map: undefined };
    json.value = serializeMap(arenaMap(terrain.value as ArenaOpts['terrain'],
      Number(sep.value) || ARENA_DEFAULTS.separation));
    msg.textContent = 'Preset restored from ground + separation.';
  });
  startBtn.addEventListener('click', () => {
    arenaSetupPaused = false;
    overlay.classList.add('hidden');
    // A loaded imported map stays until the terrain preset changes.
    void startArena({ ...readArenaSetup(), map: arenaOpts.map });
  });
  closeBtn.addEventListener('click', () => closeArenaSetup());
}

/** Menu card + ?arena debug-URL autostart. Called from wireUI. */
export function wireArena() {
  const inner = document.querySelector('.menu-inner');
  if (inner && !document.getElementById('arenaCard')) {
    const card = arenaEl('div',
      'border:1px solid #c9a227;border-radius:12px;padding:14px 16px;' +
      'margin:12px 0;text-align:left;background:rgba(24,20,14,.55)');
    card.id = 'arenaCard';
    const title = arenaEl('div', 'font-size:20px;color:#e8c96a',
      'Duel Arena');
    const hook = arenaEl('div', 'color:#cbbd97;margin:4px 0 10px',
      'Any two units head-to-head, instant: pick unit types, formations, side and flat, hill, woods or wall ground.');
    const row = arenaEl('div', 'display:flex;gap:8px;flex-wrap:wrap');
    const quick = arenaEl('button',
      ARENA_BTN + ';font-size:17px;padding:11px 22px;background:#6b5210',
      'Quick Arena');
    quick.id = 'arenaQuickBtn';
    quick.addEventListener('click', () => { void startArena({}); });
    const setup = arenaEl('button', ARENA_BTN, 'Duel Setup');
    setup.id = 'arenaSetupBtn';
    setup.addEventListener('click', () => openArenaSetup());
    row.append(quick, setup);
    card.append(title, hook, row);
    // Sandbox tool: after the sandbox section, never above history.
    const sandbox = document.getElementById('sandboxSection');
    if (sandbox?.parentElement === inner)
      sandbox.after(card);
    else inner.appendChild(card);
  }
  const fromUrl = arenaOptsFromParams(new URLSearchParams(location.search));
  if (fromUrl) void startArena(fromUrl);
}
