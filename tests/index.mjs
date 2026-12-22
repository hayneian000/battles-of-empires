// Entry point for `node --test tests/` (the package.json test script).
// Node 24's test runner does not search a bare directory argument - it
// resolves it as a module - so tests/package.json points "main" here and
// this file imports every suite. Add new *.test.mjs files to this list.
// (Running a suite directly, e.g. `node --test tests/physics.test.mjs`,
// also works and does not need this file.)
import './physics.test.mjs';
import './combat.test.mjs';
import './terrain.test.mjs';
import './heightmap.test.mjs';
import './medieval.test.mjs';
import './gestures.test.mjs';
import './walls.test.mjs';
import './flags.test.mjs';
import './collision.test.mjs';
import './romanian-early.test.mjs';
import './modal-stable.test.mjs';
import './ai-stall.test.mjs';
import './overhang-fold.test.mjs';
import './geo-bannock-crecy.test.mjs';
import './hud-morale.test.mjs';
import './ro-late.test.mjs';
import './trails.test.mjs';
import './ui-diet.test.mjs';
import './cinematic.test.mjs';
import './idle-circles.test.mjs';
import './balance-tuning.test.mjs';
import './movement-units.test.mjs';
import './animation-units.test.mjs';
import './terrain-field.test.mjs';
