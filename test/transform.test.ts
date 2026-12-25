import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import jscodeshift from 'jscodeshift';
import { applyTransform } from 'jscodeshift/src/testUtils';
import { describe, expect, it } from 'vitest';
import { canReplaceMoment } from '../src/project';
import * as transform from '../src/transform';

const dir = join(__dirname, 'fixtures');
// Names that start with "plain" only use Temporal itself.
const options: Record<string, Record<string, unknown>> = {
  'plain-polyfill': { polyfill: true, helpers: false },
  'plain-variables': { 'trust-types': true, helpers: false },
  'plain-cast': { 'trust-types': true, helpers: false },
  'plain-commonjs': { polyfill: true, helpers: false },
  commonjs: { polyfill: true },
};
const optionsFor = (name: string) => options[name] ?? (name.startsWith('plain') ? { helpers: false } : {});

describe('fixtures', () => {
  for (const file of readdirSync(dir).filter((f) => f.includes('.input.'))) {
    const name = file.split('.input.')[0];
    const ext = file.split('.input.')[1];
    it(name, () => {
      const input = readFileSync(join(dir, file), 'utf8');
      const expected = readFileSync(join(dir, `${name}.output.${ext}`), 'utf8');
      const output = applyTransform(transform, optionsFor(name), { source: input, path: join('/nowhere', file) });
      expect(output).toBe(expected.trim());
      // Running it again changes nothing.
      expect(applyTransform(transform, optionsFor(name), { source: output, path: join('/nowhere', file) })).toBe(output);
    });
  }
});

describe('formatting', () => {
  it('keeps everything it does not convert exactly as written', () => {
    const source = [
      'const moment = require("moment")',
      'const  odd   = { a:1,\tb : 2 }',
      'const x = !moment().isBefore(new Date( 0 )) // why',
      'const y = moment() /* lost? */ .unix()',
      'const z = moment().add( 1 , "day").year()',
      '',
    ].join('\r\n');
    expect(transform.default({ path: '/nowhere/x.js', source }, { jscodeshift } as any, { helpers: false })).toBe([
      'const moment = require("moment")',
      'const  odd   = { a:1,\tb : 2 }',
      'const x = !(Date.now() < new Date( 0 ).getTime()) // why',
      '// TODO(unmoment): a comment inside this chain would be lost.',
      'const y = moment() /* lost? */ .unix()',
      'const z = Temporal.Now.zonedDateTimeISO().add({ days: 1 }).year',
      '',
    ].join('\r\n'));
  });
});

describe('the stand-in for Moment', () => {
  const run = (source: string, options = {}, name = 'x.js') =>
    transform.default({ path: join('/nowhere', name), source }, { jscodeshift } as any, options);

  it('replaces every way to load Moment', () => {
    const source = [
      "import 'moment/locale/fr';",
      "import 'moment/min/locales';",
      "export { default as moment } from 'moment-timezone';",
      "const a = require('moment/moment');",
      "const b = import('moment');",
    ].join('\n');
    expect(run(source)).toBe([
      "import 'unmoment-runtime/locale/fr';",
      "import 'unmoment-runtime/locales';",
      "export { default as moment } from 'unmoment-runtime/compat';",
      "const a = require('unmoment-runtime/compat');",
      "const b = import('unmoment-runtime/compat');",
    ].join('\n'));
    expect(run(source, { polyfill: true })).toContain("from 'unmoment-runtime/compat-polyfilled'");
  });

  it('is not used with --keep-moment or --no-helpers', () => {
    const source = "import moment from 'moment';\nshow(moment());";
    expect(run(source, { 'keep-moment': true })).toContain("from 'moment'");
    expect(run(source, { helpers: false })).toContain("from 'moment'");
  });

  it('is not used when something else needs the same Moment', () => {
    for (const line of [
      "import 'moment-recur';",
      "import { DateRangePicker } from 'react-dates';",
      "import { AdapterMoment } from '@mui/x-date-pickers/AdapterMoment';",
      "import { Plugin } from 'obsidian';",
      'moment.updateOffset = () => {};',
      "define(['lodash', 'moment'], f);",
    ]) {
      expect(run(`import moment from 'moment';\n${line}\nshow(moment());`), line).toContain("import moment from 'moment'");
    }
  });

  it('is not used in a project that shares Moment, according to its package.json', () => {
    const project = (files: Record<string, object>) => {
      const root = mkdtempSync(join(tmpdir(), 'unmoment-'));
      for (const [name, content] of Object.entries(files)) {
        mkdirSync(dirname(join(root, name)), { recursive: true });
        writeFileSync(join(root, name), JSON.stringify(content));
      }
      const output = transform.default({ path: join(root, 'x.js'), source: "import moment from 'moment';\nshow(moment());" }, { jscodeshift } as any, {});
      rmSync(root, { recursive: true });
      return output;
    };
    const needsMoment = "import moment from 'moment'";
    expect(project({ 'package.json': { dependencies: { antd: '^5.1.0', moment: '^2.30.0' } } })).not.toContain(needsMoment);
    expect(project({ 'package.json': { dependencies: { antd: '^4.24.0' } } })).toContain(needsMoment);
    expect(project({ 'package.json': { peerDependencies: { moment: '^2.0.0' } } })).toContain(needsMoment);
    expect(project({ 'package.json': { dependencies: { picker: '1' } }, 'node_modules/picker/package.json': { peerDependencies: { moment: '2' } } })).toContain(needsMoment);
  });
});

describe('Vue and Svelte files', () => {
  it('converts scripts, and keeps what the template uses', () => {
    const source = [
      '<template><p>{{ shown.format("L") }} {{ moment().year() }}</p></template>',
      '<script setup>',
      "import moment from 'moment';",
      'const shown = moment();',
      "const hidden = moment('2024-01-31').add(1, 'day').toDate();",
      '</script>',
      '<style>p { color: red }</style>',
    ].join('\n');
    const output = transform.default({ path: '/nowhere/x.vue', source }, { jscodeshift } as any, {})!;
    expect(output).toContain('<template><p>{{ shown.format("L") }} {{ moment().year() }}</p></template>\n<script setup>');
    expect(output).toContain("import moment from 'unmoment-runtime/compat';");
    expect(output).toContain('const shown = moment();');
    expect(output).not.toContain("moment('2024-01-31')");
    expect(output).toContain('</script>\n<style>p { color: red }</style>');
  });
});

describe('plugins of Moment', () => {
  const run = (source: string, options = {}) => transform.default({ path: '/nowhere/x.js', source }, { jscodeshift } as any, options);

  it('come from unmoment-runtime too', () => {
    const source = [
      "import Moment from 'moment';",
      "import { extendMoment } from 'moment-range';",
      "import 'moment-duration-format';",
      'const moment = extendMoment(Moment);',
      "export const days = moment.range('2024-01-01', '2024-02-01').by('day');",
      "export const length = moment.duration(5, 'hours').format('h:mm');",
      'export const now = moment().valueOf();',
    ];
    expect(run(source.join('\n'))).toBe([
      "import Moment from 'unmoment-runtime/compat';",
      "import { extendMoment } from 'unmoment-runtime/plugins/moment-range';",
      "import 'unmoment-runtime/plugins/moment-duration-format';",
      ...source.slice(3, 5),
      '// TODO(unmoment): .format() of a duration is not converted yet.',
      source[5],
      'export const now = Date.now();',
    ].join('\n'));
    expect(run(source.join('\n'), { polyfill: true })).toContain("'unmoment-runtime/plugins/moment-range-polyfilled'");
    expect(run(source.join('\n'), { 'keep-moment': true })).toContain("'moment-range'");
  });

  it('keep Moment when unmoment-runtime does not have them', () => {
    for (const line of ["import 'moment-recur';", "import 'moment-range/dist/other';", "require('moment-hijri');"]) {
      expect(run(`import moment from 'moment';\n${line}\nshow(moment());`), line).toContain("import moment from 'moment'");
    }
    expect(run("import moment from 'moment';\nimport business from 'moment-business';\nshow(moment());")).toContain("'unmoment-runtime/compat'");
  });

  it('keeps the import of a plugin that gives Moment itself', () => {
    expect(run("const moment = require('moment-business-days');\nmodule.exports = moment().add(1, 'day').valueOf();")).toBe([
      "const moment = require('unmoment-runtime/plugins/moment-business-days');",
      'module.exports = Temporal.Now.zonedDateTimeISO().add({ days: 1 }).epochMilliseconds;',
    ].join('\n'));
  });

  it('leaves scripts that may run without require() alone', () => {
    const source = "if (typeof moment === 'undefined') {\n  var moment = require('moment');\n}\nshow(moment().valueOf());";
    expect(run(source)).toBe(source.replace("'moment'", "'unmoment-runtime/compat'"));
  });
});

it('knows when unmoment-compat can take the place of Moment', () => {
  for (const reason of ['react-dates', 'antd 4 or older', '@date-io/moment', 'moment-hijri']) expect(canReplaceMoment(`it uses ${reason}`), reason).toBe(true);
  for (const reason of ['it uses .updateOffset=f', 'it uses moment/src/lib', 'some files load it with define()', 'it shares Moment with the projects that use it (a peer dependency)']) {
    expect(canReplaceMoment(reason), reason).toBe(false);
  }
});

describe('files that use the name Temporal', () => {
  const run = (source: string, options = {}) => applyTransform(transform, options, { source, path: '/nowhere/a.ts' });
  const body = ["export const a = moment().add(1, 'day').valueOf();", 'let b: moment.Moment = moment();', 'b = moment();', 'show(b.year());'];
  const others = [
    "import Temporal from './history';\nTemporal(1);",
    "import { Temporal } from './history';\nTemporal(1);",
    "import { History as Temporal } from './history';",
    "import type { Temporal } from 'temporal-spec';",
    "const Temporal = require('sequelize-temporal');",
    "const { Temporal } = require('sequelize-temporal');",
    'class Temporal {}',
    'interface Temporal { id: number }',
    'export function save(Temporal: any) { return moment().year(); }',
  ];

  it('for something else get the Temporal API another way', () => {
    for (const other of others) {
      const source = ["import moment from 'moment';", other, ...body].join('\n');
      const plain = run(source);
      expect(plain, other).toContain('a = globalThis.Temporal.Now.zonedDateTimeISO().add({ days: 1 }).epochMilliseconds;');
      expect(plain, other).toContain('let b: globalThis.Temporal.ZonedDateTime = globalThis.Temporal.Now');
      expect(plain, other).not.toMatch(/(?<!globalThis\.)Temporal\.\w/);

      const polyfilled = run(source, { polyfill: true });
      expect(polyfilled, other).toContain("import { Temporal as Temporal_ } from 'temporal-polyfill';");
      expect(polyfilled, other).toContain('let b: Temporal_.ZonedDateTime = Temporal_.Now');
      expect(polyfilled, other).not.toMatch(/Temporal\.\w/);
    }
  });

  it('for the Temporal API keep using that name', () => {
    for (const own of [
      "import { Temporal } from 'temporal-polyfill';",
      "import { Temporal } from '@js-temporal/polyfill';",
      "import { Temporal } from './dates';\nshow(Temporal.Now.instant());",
      "const { Temporal } = require('./dates');\nshow(Temporal.PlainDate.from(x));",
      'const Temporal = globalThis.Temporal;',
      'show(Temporal.Now.instant()); // Temporal',
    ]) {
      const source = ["import moment from 'moment';", own, ...body].join('\n');
      expect(run(source), own).toContain('let b: Temporal.ZonedDateTime = Temporal.Now');
      if (own.includes(' Temporal }')) expect(run(source, { polyfill: true }).match(/\{ Temporal \}/g), own).toHaveLength(1);
    }
  });
});
