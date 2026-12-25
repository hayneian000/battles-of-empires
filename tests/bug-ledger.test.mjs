// Bug-ledger schema + closure rule (lane P, Dec 24 2026).
// docs/BUG_LEDGER.md is the single record of Ian-reported bugs
// Dec 21-24 plus external-playtest items. This suite makes the
// closure rule mechanical: no CLOSED without red-green regression
// (RG) + visual/integration proof (VIS/INT) + a commit hash, every
// row carries root/test/proof/commit/owed, IDs are unique and
// sequential in the bug range, and OPEN rows say what is owed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const md = readFileSync(new URL('../docs/BUG_LEDGER.md', import.meta.url), 'utf8');
const rows = [];
for (const line of md.split('\n')) {
  const m = line.match(/^\| (BOE-\d+) \| (.*) \|$/);
  if (!m) continue;
  const cells = m[2].split(' | ');
  assert.equal(cells.length, 7, `${m[1]}: expected 7 cells after ID, got ${cells.length}: ${line}`);
  const [bug, status, root, regression, proof, commit, owed] = cells;
  rows.push({ id: m[1], bug, status, root, regression, proof, commit, owed });
}

const STATUSES = new Set([
  'OPEN', 'FIXED-UNVERIFIED', 'VERIFIED', 'CLOSED', 'REJECTED',
  'FEATURE-OPEN', 'FEATURE-DONE-UNVERIFIED',
]);

test('ledger has the Dec 21-24 bug range plus feature rows, IDs unique', () => {
  assert.ok(rows.length >= 90, `only ${rows.length} rows`);
  const ids = rows.map(r => r.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate ledger IDs');
  const bugs = rows.filter(r => Number(r.id.slice(4)) < 100).map(r => Number(r.id.slice(4)));
  assert.deepEqual(bugs, Array.from({ length: bugs.length }, (_, i) => i + 1),
    'bug IDs BOE-001.. must be sequential with no gaps (add rows, never delete)');
  // External-playtest relay Dec 24 (lanes Q/R/S fixing) must stay present.
  for (const id of ['BOE-071', 'BOE-072', 'BOE-073', 'BOE-074', 'BOE-075',
                    'BOE-076', 'BOE-077', 'BOE-078', 'BOE-079', 'BOE-080']) {
    assert.ok(ids.includes(id), `${id} external-playtest row missing`);
  }
});

test('every row: known status, non-empty root/test/proof/commit/owed', () => {
  for (const r of rows) {
    assert.ok(STATUSES.has(r.status), `${r.id}: unknown status ${r.status}`);
    for (const k of ['bug', 'root', 'regression', 'proof', 'commit', 'owed']) {
      assert.ok(r[k] && r[k].trim().length > 0, `${r.id}: empty ${k}`);
    }
  }
});

test('closure rule: CLOSED needs RG + VIS/INT + commit hash, no OWED', () => {
  for (const r of rows.filter(r => r.status === 'CLOSED')) {
    assert.match(r.proof, /\bRG\b/, `${r.id}: CLOSED without red-green proof`);
    assert.match(r.proof, /\b(VIS|INT)\b/, `${r.id}: CLOSED without visual/integration proof`);
    assert.match(r.commit, /\b[0-9a-f]{7,40}\b/, `${r.id}: CLOSED without commit hash`);
    assert.doesNotMatch(r.proof + r.owed, /\bOWED\b/, `${r.id}: CLOSED but proof still owed`);
    assert.doesNotMatch(r.regression, /^NONE/, `${r.id}: CLOSED without regression test`);
  }
});

test('VERIFIED needs a regression test and VIS or INT proof on record', () => {
  for (const r of rows.filter(r => r.status === 'VERIFIED')) {
    assert.doesNotMatch(r.regression, /^NONE/, `${r.id}: VERIFIED without regression test`);
    assert.match(r.proof, /\b(VIS|INT|RG)\b/, `${r.id}: VERIFIED without proof token`);
  }
});

test('OPEN rows name what is owed; unlanded fixes claim no commit', () => {
  for (const r of rows.filter(r => r.status === 'OPEN' || r.status === 'FEATURE-OPEN')) {
    assert.ok(r.owed.length > 10, `${r.id}: OPEN without a concrete owed step`);
  }
  // External playtest: lanes Q/R/S fixing, nothing landed on base
  // 64ebda3. Until a fixing lane fills its row, these must not claim
  // a root cause, test, proof, or commit they do not have.
  for (const r of rows.filter(r => Number(r.id.slice(4)) >= 71 && Number(r.id.slice(4)) <= 80)) {
    if (r.status === 'OPEN') {
      assert.equal(r.commit, 'NONE', `${r.id}: OPEN external item claims a commit`);
      assert.match(r.proof, /OWED/, `${r.id}: OPEN external item must mark proof owed`);
    }
  }
});

test('counts paragraph matches the table (test wins over prose)', () => {
  const bugs = rows.filter(r => Number(r.id.slice(4)) < 100);
  const count = s => bugs.filter(r => r.status === s).length;
  const line = md.slice(md.indexOf('Bugs BOE-'), md.indexOf('Bugs BOE-') + 500);
  assert.ok(line, 'counts paragraph missing');
  assert.match(line, new RegExp(`Bugs BOE-001\\.\\.${String(bugs.length).padStart(3, '0')}: ${bugs.length} rows`));
  assert.match(line, new RegExp(`OPEN ${count('OPEN')}\\b`));
  assert.match(line, new RegExp(`VERIFIED ${count('VERIFIED')}\\b`));
  assert.match(line, new RegExp(`CLOSED ${count('CLOSED')}\\b`));
  assert.match(line, new RegExp(`FIXED-UNVERIFIED ${count('FIXED-UNVERIFIED')}\\b`));
  console.log(`[ledger] ${rows.length} rows, bugs=${bugs.length} ` +
    [...STATUSES].map(s => `${s}=${rows.filter(r => r.status === s).length}`).join(' '));
});
