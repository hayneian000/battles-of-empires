// split-main.mjs - behavior-preserving module split of src/main.ts.
//
// Why scripted: main.ts is edited by rolling fix batches. A hand split goes
// stale instantly; this transform is deterministic and re-runnable on the
// latest main.ts at merge time. It uses the TypeScript checker to resolve
// every identifier to its declaration, so shadowed locals/params are never
// rewritten by mistake.
//
// Model:
// - Mutable game state -> single exported object `G` in src/core.ts.
//   References to state globals become G.<name>. This is the shared contract
//   every system module reads/writes; no module owns a private copy.
// - Each top-level function/const/interface moves to its owning module
//   (ranges below, by section anchor line numbers of the CURRENT main.ts -
//   re-check anchors if sections move) and is exported.
// - Cross-module references become generated imports. Function-declaration
//   cycles are fine in ESM as long as nothing calls across modules during
//   module evaluation; top-level const initializers only touch THREE/core.
// - main.ts keeps only the frame loop + init wiring.
//
// Usage: node scripts/split-main.mjs [srcDir]   (default src, in place;
// backs up main.ts to main.ts.presplit)
import ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';

const SRC = process.argv[2] || 'src';
const mainPath = path.join(SRC, 'main.ts');
const text = fs.readFileSync(mainPath, 'utf8');
const lines = text.split('\n');
const lineStarts=[0]; for(let i=0;i<text.length;i++) if(text[i]==='\n') lineStarts.push(i+1);
const lineOf=(pos)=>{let lo=0,hi=lineStarts.length-1;while(lo<hi){const mid=(lo+hi+1)>>1;if(lineStarts[mid]<=pos)lo=mid;else hi=mid-1;}return lo+1;};

// ---- module assignment by start-line ranges (section anchors) ----
const RANGES = [
  // [startLine, module]
  [1, 'core'],        // imports, data merge, factions, types, utils, state
  [130, 'scene'],     // three setup, camera, resize
  [200, 'terrain'],   // groundH, zones
  [278, 'scene'],     // canvas textures, banner texture
  [361, 'scene'],     // scene building, soldier meshes, guns, banners
  [860, 'combat'],    // buildPhysics
  [902, 'units'],     // formation slots, createUnits, kits/poses, visuals
  [1144, 'orders'],   // advise/toast/marker/orders (advise+toast -> hud below)
  [1198, 'combat'],   // combat helpers, missile fire, physics bodies
  [1581, 'morale'],   // sideStrength, generalOf, updateMorale
  [1643, 'movement'], // onRoad, terrainSpeedFactor, collision, separation, movement
  [2040, 'combat'],   // updateFire, melee/charges, casualties
  [2192, 'ai'],
  [2382, 'objectives'],
  [2595, 'siege'],    // updateSiegeSystems, WALL_H
  [2660, 'sim'],      // perf, stepSim
  [2754, 'render'],   // renderMen
  [2989, 'battle'],   // weather, rapier load, custom, startBattle
  [3128, 'hud'],
  [3548, 'menu'],     // menu/briefing/wireUI
  [3912, 'input'],
  [3984, 'siege'],    // stair geometry, wall orders (inside input section)
  [4062, 'input'],    // formation preview, orders-at-point, gestures wiring
  [4458, 'main'],     // frame loop
  [4503, 'debug'],    // QA/debug API
  [4659, 'main'],     // init
];
const OVERRIDES = { advise: 'hud', toast: 'hud', addMarker: 'hud', updateRotateHint: 'hud', tryLandscapeLock: 'hud', updateBoxOverlay: 'render' };
function moduleForLine(l) {
  let m = 'core';
  for (const [start, mod] of RANGES) if (l >= start) m = mod;
  return m;
}

// ---- state globals -> G (everything mutable or shared-object) ----
const STATE = new Set(('RAPIER rng audio phase scenario playerSide aiVsAi difficulty showBoxes boxGroup quality ' +
  'units features physBodies particles battleTime speedMul paused winner winReason routedEver selected groups ' +
  'alarm objectivePhase captureTimer holdTimer raidScore suppliesBurned sultanTentStruck decoyActiveUntil ' +
  'ambushSprung gatehouseCaptured gatehouseTimer oilCd oilWarned wallSegments wallStairs initialMen stats trees ' +
  'treeGrid scheduledHits gunQueue markers smokeBank pendingOrders worldGroup rapierWorld rapierReady rapierPromise ' +
  'cam rotateDismissed parts particlePoints rangeRing rangeRingInner rangeLabel rangeLabelText showRangeRings ' +
  'advisorOn flagMode orderLog extraRings objectiveMarker nextUnitId usedPartKeys unitMeshes advisorAction ' +
  'advisorCooldownUntil advisorDismissedUntil sepAcc simming briefingScenario briefingSide menuSort customOpts ' +
  'keys previewGroup previewState previewCancelled pointers dragStart rightDragStart pinchDist pinchAngle pinchMid ' +
  'twistAcc boxMode selSig selExpanded infoTimer lastT fpsCount fpsTime fps hudTimer frameCount minimapTick ' +
  'panelBuilds panelStructSig hudCache flagTexCache').split(' '));
// explicit GameState types where inference from the initializer would be wrong
const STATE_TYPES = {
  RAPIER: 'any', rng: '() => number', audio: 'BattleAudio', phase: 'Phase', scenario: 'ScenarioDef',
  playerSide: 'Side', difficulty: "'easy'|'normal'|'hard'", quality: "'high'|'low'",
  winner: 'Side | null', briefingSide: 'Side', menuSort: "'chapters'|'chrono'",
  flagMode: "'obvious'|'subtle'|'off'", customOpts: "{ difficulty: string; size: string; terrain: number; side: string }",
  pinchMid: '{ x: number; y: number }', cam: '{ x: number; z: number; yaw: number; dist: number; pitch: number }',
  stats: '{ shotsFired: number; cannonFired: number; charges: number }',
  initialMen: 'Record<Side, number>',
};

const program = ts.createProgram([mainPath], {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, skipLibCheck: true,
});
const checker = program.getTypeChecker();
const sf = program.getSourceFile(path.resolve(mainPath)) || program.getSourceFiles().find(f => f.fileName.endsWith('main.ts'));
if (!sf) { console.error('main.ts not in program'); process.exit(1); }

// ---- collect top-level declarations ----
const decls = new Map(); // name -> {node, module, kind}
const importDecls = [];  // {spec, names: Map localName -> {imported, isType}}
for (const stmt of sf.statements) {
  if (ts.isImportDeclaration(stmt)) {
    const spec = stmt.moduleSpecifier.text;
    const names = new Map();
    const nb = stmt.importClause?.namedBindings;
    if (nb && ts.isNamespaceImport(nb)) names.set(nb.name.text, { imported: '*', isType: false });
    if (nb && ts.isNamedImports(nb)) for (const el of nb.elements)
      names.set(el.name.text, { imported: (el.propertyName || el.name).text, isType: !!el.isTypeOnly });
    importDecls.push({ spec, names });
    continue;
  }
  const startLine = lineOf(stmt.getStart(sf));
  const register = (name, node, kind) => {
    if (decls.has(name)) console.warn('duplicate top-level', name);
    decls.set(name, { node, stmt, module: OVERRIDES[name] || moduleForLine(startLine), kind, startLine });
  };
  if (ts.isFunctionDeclaration(stmt) && stmt.name) register(stmt.name.text, stmt, 'function');
  else if (ts.isInterfaceDeclaration(stmt)) register(stmt.name.text, stmt, 'interface');
  else if (ts.isTypeAliasDeclaration(stmt)) register(stmt.name.text, stmt, 'type');
  else if (ts.isClassDeclaration(stmt) && stmt.name) register(stmt.name.text, stmt, 'class');
  else if (ts.isVariableStatement(stmt)) {
    for (const d of stmt.declarationList.declarations)
      if (ts.isIdentifier(d.name)) register(d.name.text, d, 'var');
  }
}
const importOf = new Map(); // localName -> {spec, imported, isType}
for (const im of importDecls) for (const [local, v] of im.names) importOf.set(local, { spec: im.spec, ...v });

// symbol -> top-level name (only for decls in this file / imports)
function topNameOf(idNode) {
  let sym = (ts.isShorthandPropertyAssignment(idNode.parent) && idNode.parent.name === idNode)
    ? checker.getShorthandAssignmentValueSymbol(idNode.parent)
    : checker.getSymbolAtLocation(idNode);
  if (!sym) return null;
  if (sym.flags & ts.SymbolFlags.Alias) { try { sym = checker.getAliasedSymbol(sym); } catch { /* keep */ } }
  const ds = sym.getDeclarations() || [];
  for (const d of ds) {
    if (d.getSourceFile() === sf) {
      const name = d.name && ts.isIdentifier(d.name) ? d.name.text : null;
      // identity check: a shadowed local/param with the same name must NOT match
      if (name && decls.has(name) && (decls.get(name).node === d || decls.get(name).stmt === d)) return name;
      return null; // local/param in this file
    }
  }
  // imported symbol: match by local name if the identifier text is an import
  if (importOf.has(idNode.text)) {
    const orig = checker.getSymbolAtLocation(idNode);
    const ods = orig?.getDeclarations() || [];
    if (ods.some(d => ts.isImportSpecifier(d) || ts.isNamespaceImport(d))) return '@import:' + idNode.text;
  }
  return null;
}

// ---- walk a statement, collect rewrites + external references ----
function analyze(stmt) {
  const rewrites = []; // {start,end,text} absolute offsets
  const refs = new Set(); // top-level names or @import:name referenced
  const visit = (node) => {
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      const isDeclName = (ts.isVariableDeclaration(parent) || ts.isFunctionDeclaration(parent) ||
        ts.isInterfaceDeclaration(parent) || ts.isTypeAliasDeclaration(parent) ||
        ts.isClassDeclaration(parent) || ts.isParameter(parent) || ts.isPropertyDeclaration(parent) ||
        ts.isMethodDeclaration(parent) || ts.isGetAccessorDeclaration(parent) ||
        ts.isSetAccessorDeclaration(parent) || ts.isEnumMember(parent)) && parent.name === node;
      const isPropName = (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isPropertySignature(parent) && parent.name === node) ||
        (ts.isMethodSignature(parent) && parent.name === node) ||
        (ts.isBindingElement(parent) && parent.propertyName === node);
      if (!isDeclName && !isPropName) {
        const top = topNameOf(node);
        if (top) {
          refs.add(top);
          if (!top.startsWith('@import:') && STATE.has(top)) {
            if (ts.isShorthandPropertyAssignment(parent) && parent.name === node)
              rewrites.push({ start: node.getStart(sf), end: node.getEnd(), text: `${top}: G.${top}` });
            else
              rewrites.push({ start: node.getStart(sf), end: node.getEnd(), text: `G.${top}` });
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(stmt);
  return { rewrites, refs };
}

function sliceWithRewrites(start, end, rewrites) {
  let out = '', pos = start;
  for (const r of rewrites.filter(r => r.start >= start && r.end <= end).sort((a, b) => a.start - b.start)) {
    out += text.slice(pos, r.start) + r.text; pos = r.end;
  }
  return out + text.slice(pos, end);
}

// leading comment block for a statement (section banners etc.)
function leadingComments(stmt) {
  const ranges = ts.getLeadingCommentRanges(text, stmt.getFullStart()) || [];
  return ranges.map(r => text.slice(r.pos, r.end)).join('\n');
}

// ---- build module bodies ----
const modules = new Map(); // name -> {chunks:[], refs:Set}
const mod = (m) => { if (!modules.has(m)) modules.set(m, { chunks: [], refs: new Set() }); return modules.get(m); };
const stateProps = []; // {name, typeText|null, initText, refs}
const seenVarStmts = new Set();

for (const stmt of sf.statements) {
  if (ts.isImportDeclaration(stmt)) continue;
  const startLine = lineOf(stmt.getStart(sf));
  const { rewrites, refs } = analyze(stmt);

  if (ts.isVariableStatement(stmt)) {
    const names = stmt.declarationList.declarations.filter(d => ts.isIdentifier(d.name)).map(d => d.name.text);
    const stateNames = names.filter(n => STATE.has(n));
    const otherNames = names.filter(n => !STATE.has(n));
    for (const d of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(d.name)) continue;
      const name = d.name.text;
      if (STATE.has(name)) {
        const init = d.initializer
          ? sliceWithRewrites(d.initializer.getStart(sf), d.initializer.getEnd(), rewrites)
          : 'undefined as any';
        const litType = d.initializer && ts.isNumericLiteral(d.initializer) ? 'number'
          : d.initializer && (d.initializer.kind===ts.SyntaxKind.TrueKeyword||d.initializer.kind===ts.SyntaxKind.FalseKeyword) ? 'boolean'
          : d.initializer && ts.isStringLiteral(d.initializer) ? 'string' : null;
        const typeText = STATE_TYPES[name] || litType || (d.type ? sliceWithRewrites(d.type.getStart(sf), d.type.getEnd(), rewrites) : null);
        stateProps.push({ name, typeText, init, refs, order: d.getStart(sf) });
      }
    }
    if (otherNames.length) {
      // re-emit only non-state declarators, exported, in owning module
      const m = OVERRIDES[otherNames[0]] || moduleForLine(startLine);
      const kw = (stmt.declarationList.flags & ts.NodeFlags.Const) ? 'const' : 'let';
      const parts = stmt.declarationList.declarations
        .filter(d => ts.isIdentifier(d.name) && !STATE.has(d.name.text))
        .map(d => sliceWithRewrites(d.getStart(sf), d.getEnd(), rewrites));
      const c = leadingComments(stmt);
      mod(m).chunks.push((c ? c + '\n' : '') + `export ${kw} ${parts.join(', ')};`);
      for (const r of refs) mod(m).refs.add(r);
    }
    continue;
  }

  // function/interface/type/class or bare statement
  let name = null, m;
  if ((ts.isFunctionDeclaration(stmt) || ts.isInterfaceDeclaration(stmt) ||
       ts.isTypeAliasDeclaration(stmt) || ts.isClassDeclaration(stmt)) && stmt.name) {
    name = stmt.name.text;
    m = OVERRIDES[name] || moduleForLine(startLine);
  } else {
    m = moduleForLine(startLine); // bare statement (merges, scene.add, init call...)
    if (startLine < 130) m = 'core';
  }
  let body = sliceWithRewrites(stmt.getStart(sf), stmt.getEnd(), rewrites);
  if (name && !/^export\b/.test(body)) body = 'export ' + body;
  const c = leadingComments(stmt);
  mod(m).chunks.push((c ? c + '\n' : '') + body);
  for (const r of refs) mod(m).refs.add(r);
}

// ---- core.ts: state object + interface, inserted after types/utils chunks ----
// stateProps order = original declaration order; initializers may reference
// earlier G props (rewritten) and imports.
stateProps.sort((a, b) => a.order - b.order);
const coreRefs = mod('core').refs;
for (const p of stateProps) for (const r of p.refs) coreRefs.add(r);
const ifaceLines = stateProps.map(p => `  ${p.name}: ${p.typeText || 'any'};`);
const gLines = stateProps.map(p => `  ${p.name}: ${p.init},`);
const stateChunk =
  `// ---- shared game state (the contract every system module uses) ----\n` +
  `// Owned by core; systems read/write G.* directly. Adding a field here is a\n` +
  `// contract change: integrator merges it first, then dependents rebase.\n` +
  `export interface GameState {\n${ifaceLines.join('\n')}\n}\n` +
  `export const G: GameState = {\n${gLines.join('\n')}\n};`;
// place state chunk at end of core (types/utils above it; traitMods uses G at
// call time only, so order within core is safe)
mod('core').chunks.push(stateChunk);

// ---- generate imports per module ----
const HEADER = (m) => `// ${m}.ts - owned module, see docs/OWNERSHIP.md. Split from main.ts by\n// scripts/split-main.mjs; behavior-preserving. Shared state lives in core.G.\n`;
fs.copyFileSync(mainPath, mainPath + '.presplit');
for (const [m, { chunks, refs }] of modules) {
  const bySpec = new Map(); // spec -> Set of import clause parts
  const add = (spec, part) => { if (!bySpec.has(spec)) bySpec.set(spec, new Set()); bySpec.get(spec).add(part); };
  let usesG = false;
  for (const r of refs) {
    if (r.startsWith('@import:')) {
      const local = r.slice(8);
      const im = importOf.get(local);
      if (!im) continue;
      if (im.imported === '*') add(im.spec, `* as ${local}`);
      else add(im.spec, (im.isType ? 'type ' : '') + (im.imported === local ? local : `${im.imported} as ${local}`));
    } else if (STATE.has(r)) {
      if (m !== 'core') usesG = true;
    } else {
      const owner = decls.get(r)?.module;
      if (owner && owner !== m) {
        const kind = decls.get(r).kind;
        add('./' + owner, (kind === 'interface' || kind === 'type' ? 'type ' : '') + r);
      }
    }
  }
  if (usesG) add('./core', 'G');
  // core itself: G defined locally; drop self-imports
  bySpec.delete('./' + m);
  const importLines = [];
  for (const [spec, parts] of [...bySpec.entries()].sort()) {
    const arr = [...parts];
    const ns = arr.filter(p => p.startsWith('* as'));
    const named = arr.filter(p => !p.startsWith('* as')).sort();
    for (const n of ns) importLines.push(`import ${n} from '${spec}';`);
    if (named.length) importLines.push(`import { ${named.join(', ')} } from '${spec}';`);
  }
  if (m === 'main') importLines.push("import './debug'; // side effect: installs window.__game QA API");
  const out = HEADER(m) + importLines.join('\n') + '\n\n' + chunks.join('\n\n') + '\n';
  fs.writeFileSync(path.join(SRC, m + '.ts'), out);
  console.log(m + '.ts', out.split('\n').length, 'lines,', chunks.length, 'chunks');
}
console.log('state props:', stateProps.length, stateProps.map(p => p.name).join(','));
const missing = [...STATE].filter(s => !stateProps.some(p => p.name === s));
if (missing.length) console.warn('STATE names not found as declarations:', missing.join(','));
