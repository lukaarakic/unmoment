// Copies popular plugins of Moment, so that they extend the stand-in instead of Moment itself.
const { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const to = join(__dirname, '..', 'plugins');
rmSync(to, { recursive: true, force: true });
mkdirSync(to);

/** The folder of an installed package. */
function folder(name) {
  const path = module.paths.map((p) => join(p, name)).find((p) => existsSync(join(p, 'package.json')));
  if (!path) throw new Error(`${name} is not installed.`);
  return path;
}

function change(file, source, pattern, replacement) {
  const changed = source.replace(pattern, replacement);
  if (changed === source) throw new Error(`${file} does not load Moment the way it used to: update scripts/plugins.cjs.`);
  return changed;
}

function banner(name) {
  const { version, license } = JSON.parse(readFileSync(join(folder(name), 'package.json'), 'utf8'));
  const file = readdirSync(folder(name)).find((f) => /^licen[sc]e/i.test(f));
  const text = file ? readFileSync(join(folder(name), file), 'utf8').trim().replaceAll('*/', '* /') : `License: ${license}`;
  return `/*!\n${name} ${version}, changed to load unmoment's stand-in for Moment.\n\n${text}\n*/\n`;
}

function write(name, code) {
  writeFileSync(join(to, `${name}.js`), banner(name) + code);
}

/** `types` is the package that has the types, if there are any. */
function plugin(name, types) {
  const main = JSON.parse(readFileSync(join(folder(name), 'package.json'), 'utf8')).main;
  const path = [join(folder(name), main), join(folder(name), `${main}.js`)].find((p) => p.endsWith('.js') && existsSync(p));
  let code = change(path, readFileSync(path, 'utf8'), /require\((['"])moment(\/moment)?\1\)/g, "require('../compat.js')");
  code = code.replace(/\n\/\/# sourceMappingURL=.*/, '').replace("require('jalaali-js')", "require('./jalaali-js.js')");
  write(name, code);
  // Plugins can be the first thing that a file loads.
  writeFileSync(join(to, `${name}-polyfilled.js`), `require('../polyfilled.js');\nmodule.exports = require('./${name}.js');\n`);

  const { types: declared, typings: older } = JSON.parse(readFileSync(join(folder(types), 'package.json'), 'utf8'));
  const typesPath = join(folder(types), declared ?? older ?? 'index.d.ts');
  const typings = change(typesPath, readFileSync(typesPath, 'utf8'), /(['"])moment\1/g, "'../compat'")
    .replace("import * as moment from '../compat'", "import moment = require('../compat')");
  const all = /^export = /m.test(typings) || !/^export /m.test(typings);
  writeFileSync(join(to, `${name}.d.ts`), typings);
  writeFileSync(join(to, `${name}-polyfilled.d.ts`), all ? `import plugin = require('./${name}');\nexport = plugin;\n` : `export * from './${name}';\n`);
}

plugin('moment-range', 'moment-range');
plugin('moment-duration-format', '@types/moment-duration-format');
plugin('moment-business-days', 'moment-business-days');
plugin('moment-precise-range-plugin', '@types/moment-precise-range-plugin');
plugin('moment-jalaali', '@types/moment-jalaali');
write('jalaali-js', readFileSync(join(folder('jalaali-js'), 'index.js'), 'utf8'));
