#!/usr/bin/env node
'use strict';
const path = require('node:path');
const { existsSync } = require('node:fs');
const { run } = require('jscodeshift/src/Runner');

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
    const found = Object.keys(lockfiles).find((name) => existsSync(path.join(dir, name)));
    if (found) return lockfiles[found];
    if (dir === path.dirname(dir)) return 'npm install';
  }
}

run(path.join(__dirname, '..', 'dist', 'transform.js'), paths, {
  extensions: 'js,jsx,ts,tsx,mjs,cjs,mts,cts,vue,svelte',
  ignorePattern: ['**/node_modules/**', '**/dist/**'],
  dry: flags.has('--dry'),
  print: flags.has('--dry'),
  polyfill: flags.has('--polyfill'),
  'trust-types': flags.has('--trust-types'),
  helpers: !flags.has('--no-helpers'),
  'keep-moment': flags.has('--keep-moment'),
  english: flags.has('--english'),
  // One process, so TypeScript loads the project only once.
  runInBand: true,
  verbose: 0,
}).then((stats) => {
  const { summary } = require('../dist/transform.js');
  console.log(`\nConverted ${summary.converted} expressions, and left ${summary.skipped} comments for you to look at.`);
  if (summary.needsMoment) console.log(`The project still needs Moment, because ${summary.needsMoment}.`);
  if (summary.usesHelpers) {
    console.log(`The converted code needs unmoment-runtime:\n  ${installCommand()} unmoment-runtime${flags.has('--polyfill') ? ' temporal-polyfill' : ''}`);
  }
  if (stats.error > 0) process.exitCode = 1;
});
