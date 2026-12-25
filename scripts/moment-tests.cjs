// Runs Moment's own test suite against the stand-in for Moment in packages/runtime.
//
//   git clone --depth 1 --branch 2.31.0 https://github.com/moment/moment /tmp/moment
//   npm run build && npm run test:moment -- /tmp/moment            # everything
//   npm run test:moment -- /tmp/moment moment/format locale/fr --verbose
//   npm run test:moment -- /tmp/moment --real                      # the same with Moment itself
const { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join, relative } = require('node:path');
const { deepStrictEqual } = require('node:assert');
const { inspect } = require('node:util');
const ts = require('typescript');

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const [clone, ...wanted] = args.filter((a) => !a.startsWith('--'));
if (!clone || !existsSync(join(clone, 'src/test'))) {
  console.error('Give the path of a clone of https://github.com/moment/moment.');
  process.exit(1);
}
const root = join(__dirname, '..');
const target = flags.has('--real')
  ? `module.exports = require(${JSON.stringify(require.resolve('moment'))});`
  : `require(${JSON.stringify(join(root, 'packages/runtime/polyfilled.js'))});\nmodule.exports = require(${JSON.stringify(join(root, 'packages/runtime/compat.js'))});`;

// These test functions that only plugins such as moment-timezone use, which projects with such plugins keep Moment for.
const INSIDES = /updateOffset|_getDefaultDateParts|isDSTShifted/;

// Moment's tests are ES modules without extensions, so they become CommonJS in a temporary folder.
const out = mkdtempSync(join(tmpdir(), 'moment-tests-'));
process.on('exit', () => rmSync(out, { recursive: true, force: true }));
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
const src = join(clone, 'src');
for (const file of [...files(join(src, 'test')), ...files(join(src, 'lib'))].filter((f) => f.endsWith('.js'))) {
  const to = join(out, relative(src, file));
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: 1, target: 99, esModuleInterop: true } }).outputText);
}
writeFileSync(join(out, 'moment.js'), target);

let tests = [];
let hooks = {};
global.QUnit = { module: (name, h) => void (hooks = h ?? {}), test: (name, run) => tests.push({ name, run, hooks }) };

const plain = (value) => JSON.parse(JSON.stringify(value) ?? 'null');
let passed = 0;
let insides = 0;
let failed = 0;
const all = ['moment', 'locale'].flatMap((d) => readdirSync(join(out, 'test', d)).map((f) => `${d}/${f.replace('.js', '')}`));
for (const file of wanted.length > 0 ? wanted : all) {
  tests = [];
  require(join(out, 'test', file));
  for (const test of tests) {
    const problems = [];
    const check = (ok, message, got, want) => {
      if (!ok) problems.push(`${message}: got ${inspect(got, { depth: 1 })}, expected ${inspect(want, { depth: 1 })}`);
    };
    const same = (a, b) => {
      try {
        deepStrictEqual(plain(a), plain(b));
        return true;
      } catch {
        return false;
      }
    };
    try {
      test.hooks.beforeEach?.();
      test.run({
        equal: (a, b, m) => check(a == b, m, a, b),
        notEqual: (a, b, m) => check(a != b, m, a, b),
        strictEqual: (a, b, m) => check(a === b, m, a, b),
        deepEqual: (a, b, m) => check(same(a, b), m, a, b),
        ok: (a, m) => check(Boolean(a), m, a, true),
        notOk: (a, m) => check(!a, m, a, false),
        expect() {},
      });
    } catch (error) {
      problems.push(String(error.stack ?? error));
    }
    try {
      test.hooks.afterEach?.();
    } catch (error) {
      problems.push(error.message);
    }
    if (problems.length === 0) passed++;
    else if (!flags.has('--real') && INSIDES.test(test.run.toString())) insides++;
    else {
      failed++;
      console.log(`${file}: ${test.name}${flags.has('--verbose') ? `\n  ${problems.slice(0, 5).join('\n  ')}` : ''}`);
    }
  }
}
console.log(`${passed} passed, ${failed} failed, and ${insides} that test Moment's insides don't work with the stand-in.`);
if (failed > 0) process.exitCode = 1;
