// Builds docs/converter.js: the converter, for the editor on the webpage.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// What the converter needs of Node.js, for a page that has no files.
const STAND_INS = {
  fs: 'export const existsSync = () => false; export const readFileSync = () => ""; export const readdirSync = () => []; export default {}',
  path: 'export const resolve = (p) => p; export const dirname = () => "/"; export const join = (...p) => p.join("/"); export default { resolve, dirname, join, sep: "/" }',
  os: 'export const EOL = "\\n"; export default { EOL }',
  assert: 'const ok = (value, message) => { if (!value) throw new Error(message || "Assertion failed"); }; module.exports = Object.assign(ok, { ok, strictEqual: (a, b) => ok(a === b), equal: (a, b) => ok(a == b), deepEqual() {} })',
  crypto: 'module.exports = {}',
  // Only for --trust-types.
  typescript: 'module.exports = {}',
  // Parsers of jscodeshift and recast that unmoment doesn't use.
  'flow-parser': 'module.exports = {}',
  esprima: 'module.exports = {}',
};

const packages = new Set();
await build({
  input: join(root, 'scripts/page-worker.ts'),
  platform: 'browser',
  transform: { define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' } },
  plugins: [
    {
      name: 'stand-ins',
      resolveId(id) {
        const name = id.replace(/^node:/, '');
        return Object.hasOwn(STAND_INS, name) ? `\0stand-in:${name}` : null;
      },
      load(id) {
        if (id.startsWith('\0stand-in:')) return STAND_INS[id.slice('\0stand-in:'.length)];
        const folder = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(id)?.[0];
        if (folder) packages.add(folder);
        return null;
      },
    },
  ],
  output: { file: join(root, 'docs/converter.js'), format: 'iife', name: 'unmoment', minify: true, comments: false, banner: '/* unmoment, MIT license. Licenses of the packages inside: converter-licenses.txt */' },
});

const licenses = [...packages].sort().map((folder) => {
  const { name, version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  const file = readdirSync(folder).find((f) => /^licen[sc]e/i.test(f));
  return `${name} ${version} (${license})\n\n${file ? readFileSync(join(folder, file), 'utf8').trim() : ''}`;
});
writeFileSync(join(root, 'docs/converter-licenses.txt'), licenses.join(`\n\n${'-'.repeat(80)}\n\n`) + '\n');
console.log(`${relative(root, join(root, 'docs/converter.js'))}: ${licenses.length} packages`);
