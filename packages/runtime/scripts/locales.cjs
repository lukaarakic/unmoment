// Copies the language files and types of the installed Moment, so that they work without it.
const { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const from = join(dirname(require.resolve('moment')), 'locale');
const to = join(__dirname, '..', 'locale');
rmSync(to, { recursive: true, force: true });
mkdirSync(to);
const names = readdirSync(from);
for (const name of names) {
  const source = readFileSync(join(from, name), 'utf8');
  const changed = source.replace("require('../moment')", "require('../compat.js')").replaceAll('global.moment', 'global.unmoment');
  if (changed === source) throw new Error(`${name} does not look like a language file of Moment.`);
  writeFileSync(join(to, name), changed);
}
writeFileSync(join(__dirname, '..', 'locales.js'), `// Every language, like 'moment/min/locales'.\n${names.map((name) => `require('./locale/${name}');`).join('\n')}\n`);

// The types of Moment, with what moment-timezone adds that also works here.
const types = readFileSync(join(dirname(require.resolve('moment')), 'moment.d.ts'), 'utf8').replace(/\r/g, '');
const zones = `
  interface MomentZone {
    name: string;
    abbr(timestamp: number): string;
    utcOffset(timestamp: number): number;
    parse(timestamp: number): number;
  }

  interface MomentTimezone {
    (): Moment;
    (timezone: string): Moment;
    (date: MomentInput, timezone: string): Moment;
    (date: MomentInput, format: MomentFormatSpecification, timezone: string): Moment;
    (date: MomentInput, format: MomentFormatSpecification, strict: boolean, timezone: string): Moment;
    (date: MomentInput, format: MomentFormatSpecification, language: string, timezone: string): Moment;
    (date: MomentInput, format: MomentFormatSpecification, language: string, strict: boolean, timezone: string): Moment;
    guess(ignoreCache?: boolean): string;
    names(): string[];
    zone(name: string): MomentZone | null;
    setDefault(timezone?: string): typeof moment;
    zoneExists(name: string): boolean;
    /** These do nothing for zones that JavaScript knows, and throw for others. */
    add(packed: string | string[]): void;
    link(packed: string | string[]): void;
    load(data: { version: string; zones: string[]; links: string[] }): void;
    version: string;
    dataVersion: string;
  }
  export const tz: MomentTimezone;

  interface Moment {
    tz(): string | undefined;
    tz(timezone: string, keepLocalTime?: boolean): Moment;
    /** This date as a Temporal.ZonedDateTime. Null if it is invalid. */
    toTemporal(): import('temporal-spec').Temporal.ZonedDateTime | null;
  }
}

export = moment;
`;
const end = /\n}\s*export = moment;\s*$/;
if (!end.test(types)) throw new Error("Moment's types changed: update scripts/locales.cjs.");
writeFileSync(join(__dirname, '..', 'compat.d.ts'), `// From Moment.js (MIT, (c) JS Foundation and other contributors).\n${types.replace(end, `\n${zones}`)}`);
