// Tells Node which build is which, as both use the .js extension.
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');

for (const [dir, type] of [['esm', 'module'], ['cjs', 'commonjs']]) {
  writeFileSync(join(__dirname, '..', 'dist', dir, 'package.json'), `${JSON.stringify({ type }, null, 2)}\n`);
}
