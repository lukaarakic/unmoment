import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import moment from 'moment';
import { Temporal } from 'temporal-polyfill';
import { afterAll, beforeAll, expect, it } from 'vitest';
import * as r from '../src/moment';

/** In every language Moment has, the helpers must print and read what Moment does. */

const require = createRequire(import.meta.url);
const languages = readdirSync(join(dirname(require.resolve('moment')), 'locale')).map((f) => f.replace('.js', ''));

moment.suppressDeprecationWarnings = true;
beforeAll(() => {
  process.env.TZ = 'America/New_York';
  r.useTemporal(Temporal);
  for (const name of languages) require(`moment/locale/${name}`);
});
afterAll(() => void moment.locale('en'));

let seed = 11;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const any = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];

const FORMATS = [
  'LT', 'LTS', 'L', 'LL', 'LLL', 'LLLL', 'l', 'll', 'lll', 'llll', 'D MMMM YYYY', 'MMMM', 'MMM D', 'Do MMMM', 'dddd D MMM', '[le] dddd', 'dd ddd', 'h:mm a', 'hh A',
  'Do DDDo wo Wo Mo Qo do', 'YYYY-MM-DD', 'w gggg e', undefined, 'D [de] MMMM', 'MMMM YYYY', 'dddd',
];

it.each(languages.map((l) => [l]))('%s', (name) => {
  moment.locale(name);
  for (let i = 0; i < 120; i++) {
    const ms = Date.UTC(1990, 0, 1) + Math.floor(random() * 1.5e12);
    const [m, z] = [moment(ms), r.toZoned(ms)!];
    const format = any(FORMATS);
    const text = m.format(format);
    const at = `${m.toISOString()} ${format}`;
    expect(r.formatDate(z, format), at).toBe(text);

    const other = ms + any([1e4, 5e4, 1e6, 1e7, 1e8, 5e8, 3e9, 1e11]) * (random() * 4 - 2);
    expect(r.relativeTo(z, other), at).toBe(m.from(other));
    expect(r.relativeTo(z, other, true), at).toBe(m.from(other, true));
    const day = ms + Math.round(random() * 20 - 10) * 864e5;
    expect(r.calendar(z, day), `${at} ${new Date(day).toISOString()}`).toBe(m.calendar(moment(day)));

    for (const strict of [false, true]) {
      const [mine, theirs] = [r.parseDate(text, format, strict), moment(text, format, strict)];
      expect(r.toMs(mine), `${text} as ${format} strict=${strict}`).toBe(theirs.valueOf());
    }
    for (const unit of ['week', 'weekday', 'weekYear'] as const) expect(r.getUnit(z, unit)).toBe(m[unit]());
    expect(r.toMs(r.startOf(z, 'week'))).toBe(m.clone().startOf('week').valueOf());
    expect(r.toMs(r.endOf(z, 'week'))).toBe(m.clone().endOf('week').valueOf());
    expect(r.toMs(r.setUnit(z, 'weekday', 3))).toBe(m.clone().weekday(3).valueOf());
    expect(r.toMs(r.setUnit(z, 'week', 9))).toBe(m.clone().week(9).valueOf());
  }
  expect(r.formatDate(null)).toBe(moment(NaN).format());
});

it('follows settings of Moment that change later', () => {
  moment.locale('en');
  const hour = r.toDuration(50, 'minutes');
  expect(r.humanize(hour)).toBe('an hour');
  moment.relativeTimeThreshold('m', 55);
  expect(r.humanize(hour)).toBe('50 minutes');
  moment.relativeTimeThreshold('w', 4);
  expect(r.humanize(r.toDuration(15, 'days'))).toBe(moment.duration(15, 'days').humanize());
  moment.relativeTimeThreshold('m', 45);
  moment.relativeTimeThreshold('w', null as any);
  moment.locale('fr');
  expect(r.formatDate(r.toZoned('2024-03-10'), 'dddd LL')).toBe('dimanche 10 mars 2024');
});
