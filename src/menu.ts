// menu.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by
// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.
import { applyWeather, customFromPoints, ensureRapier, getBattleSeed, nextSeed, startBattle, takeControl } from './battle';
import { playIntro } from './cinematic';
import { $, G, clamp, doctrineText, isCoarse } from './core';
import { UNITS } from './data/units/index';
import { FLAG_INFO, drawFlag, flagKeyFor } from './flags';
import { ALL_SCENARIOS, HISTORY, ROMANIAN_IDS, introForScenario } from './data/index';
import { clearSelection, observerActive, renderObserverPanels, syncModalStability, toast, tryLandscapeLock, updateRotateHint } from './hud';
import { showInfo } from './input';
import { POINTS, unitValue } from './data/points';
import { SIEGE, customBattleScenario } from './data/custom';
import type { ScenarioDef, Side } from './data/types';
import { resize } from './scene';
import { groundH, inWoods, zoneAt } from './terrain';

export function progressStars(id: string): number {
  try { return (JSON.parse(localStorage.getItem('voivodes-progress') || '{}')[id] || 0) as number; }
  catch { return 0; }
}

export function menuScenarios(): ScenarioDef[] {
  if (G.menuSort === 'chrono')
    return [...ALL_SCENARIOS].sort((a,b) => parseInt(a.year) - parseInt(b.year));
  return ALL_SCENARIOS;
}

export function buildMenu() {
  const list = $('scenarioList'); list.innerHTML = '';
  let lastChapter = '';
  const chapterOf = (sc: ScenarioDef) => ROMANIAN_IDS.includes(sc.id)
    ? 'Romanian battles campaign' : 'Britain, France and the North';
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
    g.fillStyle = FLAG_INFO[flagKeyFor(sc.id, s.side, s.side==='a' ? sc.factionA : sc.factionB)].primary;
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
  const sc = ALL_SCENARIOS.find(s => s.id === id) || ALL_SCENARIOS[0];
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
    <h3>Signature mechanics</h3><p>${sc.signature}</p>
    <h3>Doctrine</h3><p><b>${sc.factionA}:</b> ${doctrineText('a') || 'No special doctrine.'}</p>
    <p><b>${sc.factionB}:</b> ${doctrineText('b') || 'No special doctrine.'}</p>`
    : `<p>${sc.signature}</p>`;
  $('briefMapNote').textContent = (hist ? hist.compression + ' ' : '')
    + 'Difficulty also sets enemy terrain competence: Easy ignores ground, Normal uses it, Hard uses it fully. ' +
    'Deployment diagram generated from the actual scenario data: red/blue blocks are units (arrow = facing), dashed line is the road, gold star is the objective. North is up.';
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
  const startTest = async () => {
    G.audio.unlock(); void tryLandscapeLock(); await ensureRapier();
    G.difficulty = 'normal';
    startBattle(customBattleScenario(1, 0, false, 1), 'a', false);
    toast('Test Battle: select units, right-click to move or attack. Pause > Boxes shows collision footprints.', 'good');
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
    $('sortToggle').textContent = G.menuSort === 'chapters' ? 'Order: chapters' : 'Order: chronological (106-1877)';
    buildMenu();
  });
  $('testBtn').addEventListener('click', startTest);
  const startSiege = async (side: Side) => {
    G.audio.unlock(); void tryLandscapeLock(); await ensureRapier(); G.difficulty = 'normal';
    startBattle(SIEGE, side, false);
    toast(side==='a' ? 'Siege Test: force the gate, ladder the walls (order infantry beyond them), or breach with ballistae.'
                     : 'Siege Test: your archers man the parapet (55% cover, height bonus). Shift the reserve to the threatened sector.', 'good');
  };
  $('siegeAtkBtn').addEventListener('click', () => startSiege('a'));
  $('siegeDefBtn').addEventListener('click', () => startSiege('b'));
  if (new URLSearchParams(location.search).has('siege')) startSiege('a');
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
    if (u) { G.cam.x = u.x; G.cam.z = u.z; G.cam.dist = clamp(Math.min(G.cam.dist, 70), 20, 340); showInfo(`Focused ${u.name}.`); }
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
    hint.insertAdjacentHTML('beforeend', 'Tap unit = select &middot; ground = move &middot; enemy = attack<br>Drag = pan &middot; pinch = zoom/rotate &middot; &#9634; = box select<br>Run is default; walk, melee/fire, formation in panel; exit in pause');
  }
  $('boxesBtn').addEventListener('click', () => {
    G.showBoxes = !G.showBoxes;
    $('boxesBtn').classList.toggle('on', G.showBoxes);
    toast(G.showBoxes ? 'Collision boxes ON: yellow = unit footprint, rings = soldier separation radius.' : 'Collision boxes off.');
  });
  $('restartBtn').addEventListener('click', async () => {
    await ensureRapier();
    startBattle(G.scenario, G.playerSide, G.aiVsAi, getBattleSeed());
    toast(G.aiVsAi ? `Restarted watching from deployment (same seed ${getBattleSeed()}).`
                   : 'Battle restarted from deployment.');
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
      row.innerHTML = `<b>${d.name}</b><span>${unitValue(d)} pts - ${d.men} men</span>` +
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
      rows.appendChild(row);
    }
    $('builderTotal').textContent = builderCount()
      ? `Your army: ${builderCount()} units, ${builderPoints()} / ${BUILDER_BUDGET} points. Start uses this army.`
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
    startBattle(sc, G.briefingSide, false);
    const intro = introForScenario(sc);
    const seen = localStorage.getItem(`boe-intro-seen-${sc.id}`);
    const forced = force || new URLSearchParams(location.search).has('intro');
    const introsOff = localStorage.getItem('boe-intros-off') === '1';
    if (intro && (forced || (!seen && !introsOff && !navigator.webdriver))) {
      localStorage.setItem(`boe-intro-seen-${sc.id}`, '1');
      void playIntro(intro, G.briefingSide);
    }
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
    if (builderCount() > 0) sc2 = customFromPoints(sc2, builderArmy, G.customOpts.side==='blue' ? 'blue' : 'red');
    return sc2;
  };
  $('startBtn').addEventListener('click', async () => {
    G.audio.unlock(); await ensureRapier();
    G.difficulty = G.customOpts.difficulty as typeof G.difficulty;
    startBattle(buildCustom(false), 'a', false);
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
    const card = $('help').querySelector('.card'); if (card) card.scrollTop = 0;
    $('help').classList.remove('hidden');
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
    else startBattle(G.scenario, G.playerSide, G.aiVsAi, getBattleSeed());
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
  G.phase = 'menu'; G.winner = null; G.paused = false; G.speedMul = 1;
  G.selected = []; G.panelStructSig = '';
  $('pauseBtn').innerHTML = '&#10073;&#10073;'; $('pauseBtn').classList.remove('on');
  $('speedBtn').textContent = '1x';
  $('toasts').innerHTML = ''; $('advisor').classList.add('hidden');
  $('rotateHint').classList.add('hidden'); $('banner').classList.add('hidden');
  for (const id of ['topbar','minimapWrap','unitCards','objectiveBar','hint','selPanel','results','briefing','setup','touchControls','infoBar','help'])
    $(id).classList.add('hidden');
  $('pauseSheet').classList.add('hidden');
  $('menu').classList.remove('hidden');
  updateRotateHint();
  buildMenu();
}
