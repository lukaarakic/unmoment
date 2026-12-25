import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const bin = join(__dirname, '..', 'bin', 'unmoment.js');
const source = "import moment from 'moment';\nexport const day = (date) => moment(date).format('LL');\n";

/** A project with one file in src, one in node_modules and one that isn't code. */
function project(lockfile?: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'unmoment-'));
  for (const name of ['src/deep', 'src/node_modules/x']) {
    mkdirSync(join(dir, name), { recursive: true });
    writeFileSync(join(dir, name, 'day.js'), source);
    writeFileSync(join(dir, name, 'notes.md'), source);
  }
  if (lockfile) writeFileSync(join(dir, lockfile), '');
  return dir;
}
const run = (cwd: string, ...args: string[]) => execFileSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' });
const read = (dir: string, name: string) => readFileSync(join(dir, name), 'utf8');

it('converts the code in a folder and nothing else', () => {
  const dir = project();
  const output = run(dir, 'src');
  expect(output).toContain('Looked at 1 file and changed 1.');
  expect(output).toContain('Converted 1 expression, and left 0 comments');
  expect(read(dir, 'src/deep/day.js')).toBe("import { formatDate } from 'unmoment-runtime';\nexport const day = (date) => formatDate(date, 'LL');\n");
  for (const name of ['src/node_modules/x/day.js', 'src/deep/notes.md']) expect(read(dir, name)).toBe(source);
});

it('only shows the result with --dry', () => {
  const dir = project();
  expect(run(dir, 'src', '--dry')).toContain("formatDate(date, 'LL')");
  expect(read(dir, 'src/deep/day.js')).toBe(source);
});

it.each([
  [undefined, 'npm install'], ['package-lock.json', 'npm install'], ['pnpm-lock.yaml', 'pnpm add'], ['yarn.lock', 'yarn add'], ['bun.lock', 'bun add'],
])('with %s, says to use %s', (lockfile, command) => {
  expect(run(project(lockfile), 'src', '--polyfill')).toContain(`  ${command} unmoment-runtime temporal-polyfill\n`);
});

it('fails on paths that do not exist and files it cannot read', () => {
  const dir = project();
  writeFileSync(join(dir, 'src/broken.js'), "import moment from 'moment';\nmoment(");
  const broken = spawnSync(process.execPath, [bin, 'src'], { cwd: dir, encoding: 'utf8' });
  expect(broken.status).toBe(1);
  expect(broken.stderr).toContain('broken.js');
  expect(broken.stdout).toContain('Looked at 2 files and changed 1. 1 could not be converted.');
  expect(spawnSync(process.execPath, [bin, 'nope'], { cwd: dir }).status).toBe(1);
});

it('says that a library needs Moment, unless unmoment-compat already takes its place', () => {
  const output = (moment: string) => {
    const dir = project();
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { moment, 'react-dates': '^21.8.0' } }));
    return run(dir, 'src', '--dry');
  };
  const before = output('^2.29.4');
  expect(before).toContain('The project still needs Moment, because it uses react-dates.');
  expect(before).toContain('let unmoment-compat take the place of Moment');
  const after = output('npm:unmoment-compat@^2.31.0');
  expect(after).toContain('unmoment-compat already takes its place');
  expect(after).not.toMatch(/still needs Moment|let unmoment-compat/);
});
