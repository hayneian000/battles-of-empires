#!/usr/bin/env node
// Fails a PR that changes the game and the things that judge it together.
//   node eval/check-protected.mjs <base-ref> [--tests-approved]
// Adding a new test file beside game code is always fine.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const JUDGES = [/^\.github\//, /^eval\//, /^scripts\/(run-tests|replay-[^/]+)\.mjs$/];
const GAME = [/^src\//, /^index\.html$/];

/** `changes` is [status, path] pairs from git diff --name-status --no-renames. */
export function problems(changes, testsApproved = false) {
  if (!changes.some(([, p]) => GAME.some(re => re.test(p)))) return [];
  const out = changes.filter(([, p]) => JUDGES.some(re => re.test(p)))
    .map(([, p]) => `${p}: change this in its own PR, not with game code`);
  if (!testsApproved) out.push(...changes.filter(([s, p]) => p.startsWith('tests/') && s !== 'A')
    .map(([, p]) => `${p}: existing test changed with game code; needs the tests-approved label`));
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const diff = execFileSync('git', ['diff', '--name-status', '--no-renames', `${process.argv[2]}...HEAD`], { encoding: 'utf8' });
  const bad = problems(diff.split('\n').filter(Boolean).map(l => l.split('\t')), process.argv.includes('--tests-approved'));
  bad.forEach(b => console.error(`protected: ${b}`));
  console.log(bad.length ? 'protected: FAIL' : 'protected: OK');
  process.exit(bad.length ? 1 : 0);
}
