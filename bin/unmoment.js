#!/usr/bin/env node
'use strict';
const path = require('node:path');
const fs = require('node:fs');

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const paths = args.filter((a) => !a.startsWith('--'));

if (paths.length === 0 || flags.has('--help')) {
  console.log(`Usage: unmoment <paths...> [--dry] [--polyfill] [--trust-types]
                           [--keep-moment] [--no-helpers] [--english]

Rewrites Moment.js calls to the Temporal API.

  --dry          Show what would change without writing files
  --polyfill     Import Temporal from 'temporal-polyfill' in changed files
  --keep-moment  Leave the imports of Moment as they are. Otherwise, objects that must stay
                 Moment objects come from a stand-in in unmoment-runtime
  --no-helpers   Only write plain Temporal, without functions from unmoment-runtime.
                 Converts far less
  --english      Convert dates shown as text to English, even if the project sets
                 another language in Moment
  --trust-types  Also convert code that is only safe if types are right and dates are
                 valid at runtime. Each one gets a "// CHECK(unmoment):" comment

Code that can't be converted safely is left as is and marked with a
"// TODO(unmoment):" comment. Search for that after running.`);
  process.exit(paths.length === 0 ? 1 : 0);
}

/** How to install a package here, going by the nearest lockfile. */
function installCommand() {
  const lockfiles = { 'pnpm-lock.yaml': 'pnpm add', 'yarn.lock': 'yarn add', 'bun.lock': 'bun add', 'bun.lockb': 'bun add', 'package-lock.json': 'npm install' };
  for (let dir = path.resolve(paths[0]); ; dir = path.dirname(dir)) {
    const found = Object.keys(lockfiles).find((name) => fs.existsSync(path.join(dir, name)));
    if (found) return lockfiles[found];
    if (dir === path.dirname(dir)) return 'npm install';
  }
}

const EXTENSIONS = /\.([cm]?[jt]s|[jt]sx|vue|svelte)$/;
const IGNORED = new Set(['node_modules', 'dist', '.git']);

/** All files with code in a folder, or the file itself. */
function filesIn(target) {
  if (!fs.statSync(target).isDirectory()) return EXTENSIONS.test(target) ? [target] : [];
  return fs.readdirSync(target, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(target, entry.name);
    if (entry.isDirectory()) return IGNORED.has(entry.name) ? [] : filesIn(file);
    return entry.isFile() && EXTENSIONS.test(entry.name) ? [file] : [];
  });
}

const missing = paths.filter((target) => !fs.existsSync(target));
if (missing.length) {
  console.error(`There is no file or folder called ${missing.join(' or ')}.`);
  process.exit(1);
}

const jscodeshift = require('jscodeshift').withParser('tsx');
const { default: transform, summary } = require('../dist/transform.js');

const dry = flags.has('--dry');
const options = {
  dry,
  polyfill: flags.has('--polyfill'),
  'trust-types': flags.has('--trust-types'),
  helpers: !flags.has('--no-helpers'),
  'keep-moment': flags.has('--keep-moment'),
  english: flags.has('--english'),
};
const files = [...new Set(paths.flatMap(filesIn))];
let changed = 0;
let failed = 0;
for (const file of files) {
  try {
    const source = fs.readFileSync(file, 'utf8');
    const result = transform({ path: file, source }, { j: jscodeshift, jscodeshift, stats() {}, report() {} }, options);
    if (!result || result === source) continue;
    changed++;
    if (dry) console.log(`\n--- ${file}\n${result}`);
    else fs.writeFileSync(file, result);
  } catch (error) {
    failed++;
    console.error(`Could not convert ${file}: ${error.message}`);
  }
}

const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;
console.log(`\nLooked at ${count(files.length, 'file')}${dry ? ', and would change' : ' and changed'} ${changed}${failed ? `. ${failed} could not be converted` : ''}.`);
console.log(`Converted ${count(summary.converted, 'expression')}, and left ${count(summary.skipped, 'comment')} for you to look at.`);
if (summary.needsMoment) {
  console.log(`The project still needs Moment, because ${summary.needsMoment}.`);
  if (summary.canReplaceMoment) console.log('To run that on Temporal too, let unmoment-compat take the place of Moment:\n  https://github.com/lukaarakic/unmoment#replacing-moment-without-changing-code');
} else if (summary.isMomentReplaced) {
  console.log('Imports of Moment stay as they are, because unmoment-compat already takes its place.');
}
if (summary.usesHelpers) {
  console.log(`The converted code needs unmoment-runtime:\n  ${installCommand()} unmoment-runtime${flags.has('--polyfill') ? ' temporal-polyfill' : ''}`);
}
if (failed) process.exitCode = 1;
