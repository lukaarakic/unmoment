// Writes files with the names that Moment and moment-timezone have, all of which lead to unmoment-runtime.
const { mkdirSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const root = join(__dirname, '..');
for (const name of readdirSync(root)) if (/\.(js|d\.ts)$/.test(name) || ['locale', 'min', 'dist', 'builds', 'data'].includes(name)) rmSync(join(root, name), { recursive: true });
const write = (path, code) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), `${code}\n`);
};
/** The way from a file to the folder of the package. */
const up = (path) => '../'.repeat(path.split('/').length - 1) || './';

write('moment.js', `// The polyfill is only used where JavaScript doesn't have Temporal yet.
if (!globalThis.Temporal) require('unmoment-runtime/polyfilled');
module.exports = require('unmoment-runtime/compat');`);
write('moment.d.ts', `import moment = require('unmoment-runtime/compat');\nexport = moment;`);

const zoneBuilds = ['', '-with-data', '-with-data-10-year-range', '-with-data-1970-2030', '-with-data-2012-2022'].flatMap((data) => ['', '.min'].map((min) => `builds/moment-timezone${data}${min}`));
for (const path of ['index', 'moment-timezone', 'min/moment.min', 'dist/moment', ...zoneBuilds]) {
  write(`${path}.js`, `module.exports = require('${up(path)}moment.js');`);
  write(`${path}.d.ts`, `import moment = require('${up(path)}moment');\nexport = moment;`);
}
// JavaScript has the time zones already, so there is nothing to load.
write('data/packed/latest.json', '{ "version": "2026f", "zones": [], "links": [], "countries": [] }');

const languages = readdirSync(join(dirname(require.resolve('unmoment-runtime/package.json')), 'locale')).filter((name) => name.endsWith('.js'));
for (const name of languages) {
  for (const path of [`locale/${name}`, `dist/locale/${name}`]) write(path, `require('${up(path)}moment.js');\nmodule.exports = require('unmoment-runtime/locale/${name.slice(0, -3)}');`);
}
for (const min of ['', '.min']) {
  write(`min/locales${min}.js`, `require('../moment.js');\nrequire('unmoment-runtime/locales');`);
  write(`min/moment-with-locales${min}.js`, `require('unmoment-runtime/locales');\nmodule.exports = require('../moment.js');\nmodule.exports.locale('en');`);
}
