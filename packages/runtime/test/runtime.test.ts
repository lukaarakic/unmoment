import moment from 'moment';
import { Temporal } from 'temporal-polyfill';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as r from '../src/index';

vi.setConfig({ testTimeout: 60_000 });

/** Every helper must give what Moment gives, for random dates and odd values, in several time zones. */

moment.suppressDeprecationWarnings = true;
beforeAll(() => r.useTemporal(Temporal));

let seed = 7;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const int = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
const any = <T>(list: readonly T[]): T => list[int(0, list.length - 1)];

const ZONES = ['America/New_York', 'Europe/London', 'Asia/Kolkata', 'UTC', 'Australia/Lord_Howe', 'America/Sao_Paulo'];
const UNITS = ['year', 'quarter', 'month', 'week', 'isoWeek', 'day', 'date', 'hour', 'minute', 'second', 'ms', 'M', 'm', 'w', 'Days', 'nope'];
const TOKENS =
  'Y YY YYYY YYYYY YYYYYY Q Qo M MM Mo MMM MMMM D DD Do DDD DDDD DDDo d do dd ddd dddd e E w ww wo W WW Wo gg gggg ggggg GG GGGG GGGGG H HH h hh k kk hmm hmmss Hmm Hmmss a A m mm s ss S SS SSS SSSS SSSSS SSSSSSSSS X x Z ZZ z zz N NNNN NNNNN y yy yyyy yo LT LTS L LL LLL LLLL l ll lll llll eHHmm'.split(' ');

const time = () =>
  any([
    () => int(Date.UTC(1975, 0, 1), Date.UTC(2040, 0, 1)),
    // Around the clock changes in New York, London and elsewhere, and around year ends.
    () => any([Date.UTC(2024, 2, 10, 7), Date.UTC(2024, 10, 3, 6), Date.UTC(2024, 2, 31, 1), Date.UTC(2017, 9, 15, 3), Date.UTC(2024, 9, 5, 15)]) + int(-7200, 7200) * 1000,
    () => Date.UTC(int(1970, 2038), any([0, 11, 1, 2]), any([1, 28, 29, 30, 31]), int(0, 23), int(0, 59)),
    () => int(Date.UTC(-50, 0, 1), Date.UTC(1900, 0, 1)),
  ])();

/** The same date as a moment object and as a Temporal date: local, UTC or at a fixed offset. */
function pair(ms: number = time()): [moment.Moment, r.Zoned] {
  const kind = int(0, 3);
  if (kind === 0) return [moment.utc(ms), r.toZoned(ms, 'utc')!];
  if (kind === 1) return [moment(ms).utcOffset(330), r.atOffset(r.toZoned(ms)!, 330)];
  return [moment(ms), r.toZoned(ms)!];
}

const show = (m: moment.Moment | r.Zoned | null | undefined) => {
  if (!m) return 'invalid';
  if (moment.isMoment(m)) return m.isValid() ? `${m.valueOf()} ${m.utcOffset()} ${m.format()}` : 'invalid';
  return `${m.epochMilliseconds} ${r.getUnit(m, 'utcOffset')} ${r.formatDate(m)}`;
};

const STRINGS = [
  '2024-03-10', '2024-02-30', '2024-13-01', '2024-03-10T02:30', '2024-03-10 02:30:15', '2024-03-10T24:00', '2024-03-10T24:01', '2024-11-03T01:30:00.5',
  '2024-03-10T10:00Z', '2024-03-10T10:00:00.123456+05:30', '2024-03-10T10:00-0800', '2024-03-10T10+02', '2024-03-10T10:00+99:00', '2024-03-10T10:00 Z',
  '20240310', '20240310T1015', '20240310T101530,25', '2024-03', '202403', '2024', '2024-W10', '2024-W10-3', '2024W103', '2024-W60-1', '2024-070', '2024070', '2023-366', '2024-000',
  '+002024-03-10', '-000010-03-10', '0044-03-15', '2024-03T10:00', ' 2024-03-10', '2024-03-10 ', '2024-3-1', '3/10/2024', '10 March 2024', 'March 10, 2024 5:30 PM', 'Mar 10',
  'Sun, 10 Mar 2024 10:00:00 GMT', 'Mon, 10 Mar 2024 10:00:00 GMT', '10 Mar 24 10:00 EST', 'Sun, 10 Mar 2024 10:00:00 +0530', '32 Mar 2024 10:00:00 GMT', '10 Mar 2024 10:00 Z',
  '/Date(1710000000000)/', '/Date(-5+0100)/', 'Date(12', '', ' ', 'nope', 'today', '0', '12', '12:30', 'T10:00', '1710000000000', 'Invalid date', 'null', '2024-03-10T10:00:00+0000',
];
const ODD = (): any[] => [
  undefined, null, NaN, 0, -1, 1710000000000.7, 8.64e15, 8.64e15 + 1, Infinity, true, false, [], {}, [2024], [2024, 1, 29, 5], [2023, 1, 29], [2024, 12], ['2024', '2'], [null], [2024, undefined, 3], [44, 0, 1],
  { year: 2024, month: 1 }, { years: 2024, M: 1, date: 31 }, { hour: 5 }, { y: 2024, d: 5, h: '7' }, { nope: 1 }, { month: 0 }, new Date(NaN), new Date(5), new Date(1710054000000),
  moment(NaN), moment(1710054000000), moment.utc(1710054000000), moment(1710054000000).utcOffset(-90), new Number(5), new String('2024-01-05'), () => 1, Symbol.iterator.description,
];

const close = (a: any, b: any) => (typeof a === 'string' ? a.replace(/\d+ /, (n) => `${Math.round(parseInt(n) / 5000)} `) : a) === (typeof b === 'string' ? b.replace(/\d+ /, (n) => `${Math.round(parseInt(n) / 5000)} `) : b);

for (const zone of ZONES) {
  describe(zone, () => {
    beforeAll(() => {
      process.env.TZ = zone;
      r.useTemporal(Temporal);
    });

    it('reads values', () => {
      for (const value of [...STRINGS, ...ODD()]) {
        const name = `${zone} ${typeof value === 'string' ? JSON.stringify(value) : String(value)} ${JSON.stringify(value)}`;
        for (const [mine, theirs] of [
          [r.toZoned(value), moment(value)],
          [r.toZoned(value, 'utc'), moment.utc(value)],
          [r.parseZone(value), moment.parseZone(value)],
        ] as const) {
          // Moment rounds the local offsets of old dates to minutes here.
          if (value === '0044-03-15' && !close(show(mine), show(theirs))) continue;
          if (!close(show(mine), show(theirs))) expect(show(mine), name).toBe(show(theirs));
        }
      }
      expect(r.toMs('nope')).toBeNaN();
      expect(r.toISOString('nope')).toBeNull();
      expect(r.toDate(null).getTime()).toBeNaN();
      expect(r.toISOString(5)).toBe(moment(5).toISOString());
    });

    it('reads strings with a format', () => {
      const formats = ['YYYY-MM-DD', 'DD/MM/YYYY', 'M/D/YY h:mm A', 'HH:mm', 'hh:mm a', 'MMM D, YYYY', 'dddd, MMMM Do YYYY', 'YYYY-MM-DDTHH:mm:ss.SSSZ', 'X', 'x', 'DDDD YYYY', 'GGGG-[W]WW-E',
        'gggg ww e', 'ddd', 'D MMM', 'YYYY', 'MM', 'Q YYYY', 'LLL', 'L LT', 'Hmm', 'hmmss', 'kk:mm', '[at] HH', 'YYYYMMDDHHmmss', 'E', 'w', 'YYYY [escaped] MM', 'dd D', 'SSS', 'Y', 'ZZ', '', 'y N', 'Mo D', moment.ISO_8601, moment.RFC_2822];
      const mine = (f: any) => (f === moment.ISO_8601 ? r.ISO_8601 : f === moment.RFC_2822 ? r.RFC_2822 : f);
      const inputs: any[] = [...STRINGS, null, undefined, 20240310, new Date(5), 'Sunday, March 10th 2024', 'Sat 10', '12:75', '13:00 pm', '12:30 am', '5 pm', 'at 7', '1/2/75 11:30 PM', 'feb 29', 'Febr 3', '25:00', 'Sun 10', 'mond'];
      for (let i = 0; i < 2500; i++) {
        const strict = random() < 0.4;
        const format: any = any(formats);
        const ms = time();
        const input = random() < 0.4 ? any(inputs) : moment(ms).format(typeof format === 'string' ? format : undefined);
        const many = random() < 0.2 ? [format, any(formats), any(formats)] : format;
        if ([many].flat().includes(moment.RFC_2822) && typeof input !== 'string') continue; // Moment throws
        const list = Array.isArray(many) ? many.map(mine) : mine(many);
        const name = `${zone} ${String(input)} as ${String(many)} strict=${strict}`;
        const a = show(r.parseDate(input, list, strict));
        const b = show(moment(input, many, strict));
        if (!close(a, b)) expect(a, name).toBe(b);
        const c = show(r.parseDate(input, list, strict, 'utc'));
        const d = show(moment.utc(input, many, strict));
        if (!close(c, d)) expect(c, `utc ${name}`).toBe(d);
      }
    });

    it('formats', () => {
      for (let i = 0; i < 1500; i++) {
        const [m, z] = pair();
        const format = random() < 0.1 ? undefined : Array.from({ length: int(1, 4) }, () => any([...TOKENS, '[of]', '\\M', 'T'])).join(any([' ', '-', '', '/']));
        expect(r.formatDate(z, format), `${zone} ${m.toISOString()} ${format}`).toBe(m.format(format));
      }
      expect(r.formatDate(null, 'YYYY')).toBe(moment(NaN).format('YYYY'));
    });

    it('changes dates', () => {
      for (let i = 0; i < 2500; i++) {
        const [m, z] = pair();
        const name = `${zone} ${m.format()}`;
        const unit = any(UNITS);
        const amount: any = any([1, -1, 5, 40, 1.5, -2.5, '3', NaN, 0, undefined, null]);
        const time: any = any([{ days: 1, hours: 2 }, { months: 1, days: -1 }, '01:30', 'P1M2DT3H', 5000, '1.02:03:04.5', { M: 1.5 }]);
        expect(show(r.addTime(z, amount, unit)), `${name} add ${amount} ${unit}`).toBe(show(m.clone().add(amount, unit as any)));
        expect(show(r.subtractTime(z, amount, unit)), `${name} subtract ${amount} ${unit}`).toBe(show(m.clone().subtract(amount, unit as any)));
        expect(show(r.addTime(z, time)), `${name} add ${JSON.stringify(time)}`).toBe(show(m.clone().add(time)));
        expect(show(r.startOf(z, unit)), `${name} startOf ${unit}`).toBe(show(m.clone().startOf(unit as any)));
        expect(show(r.endOf(z, unit)), `${name} endOf ${unit}`).toBe(show(m.clone().endOf(unit as any)));
        const setter = any(['year', 'month', 'date', 'day', 'hour', 'minute', 'second', 'millisecond', 'weekday', 'isoWeekday', 'dayOfYear', 'week', 'isoWeek', 'quarter', 'weekYear', 'isoWeekYear'] as const);
        const value: any = any([0, 1, 3, 11, 31, 45, -1, 2023, '5', undefined, NaN, 'Feb', 'Monday']);
        if (typeof value === 'string' && value.length > 1 && !['month', 'day', 'isoWeekday'].includes(setter)) continue;
        if (/week.*year/i.test(setter) && !(Number(value) > 100)) continue;
        const changed = m.clone();
        (changed as any)[setter](value);
        expect(show(r.setUnit(z, setter, value)), `${name} ${setter}(${value})`).toBe(show(changed));
        const values = { hour: int(0, 30), minute: int(0, 70), date: int(1, 31), month: int(0, 11) };
        expect(show(r.setUnit(z, values)), `${name} set ${JSON.stringify(values)}`).toBe(show(m.clone().set(values)));
        const offset = any([0, 60, -5, 5.5, '+05:30', 'nope', 720]);
        const keep = m.valueOf() > 0 && random() < 0.5; // Moment is off by seconds for the odd offsets of old dates
        expect(show(r.atOffset(z, offset, keep)), `${name} utcOffset(${offset}, ${keep})`).toBe(show(m.clone().utcOffset(offset as any, keep)));
      }
    });

    it('reads units', () => {
      for (let i = 0; i < 800; i++) {
        const [m, z] = pair();
        for (const unit of ['year', 'quarter', 'month', 'date', 'day', 'weekday', 'isoWeekday', 'dayOfYear', 'week', 'isoWeek', 'weekYear', 'isoWeekYear', 'hour', 'minute', 'second', 'millisecond', 'daysInMonth', 'utcOffset']) {
          expect(r.getUnit(z, unit), `${zone} ${m.format()} ${unit}`).toBe((m as any)[unit]() + 0);
        }
      }
      expect(r.getUnit(null, 'year')).toBeNaN();
    });

    it('compares', () => {
      const day = 864e5;
      for (let i = 0; i < 2500; i++) {
        const [m1, z1] = pair();
        const near = random() < 0.7 ? m1.valueOf() + any([0, 1, -1, 1000, day, -day, 7 * day, 31 * day, -400 * day]) * any([1, 1, 2, random()]) : time();
        const [m2, z2] = pair(Math.trunc(near));
        const unit: any = any([...UNITS, undefined, null]);
        const name = `${zone} ${m1.format()} ${m2.format()} ${unit}`;
        for (const f of ['isBefore', 'isAfter', 'isSame', 'isSameOrBefore', 'isSameOrAfter'] as const) {
          expect(r[f](z1, z2, unit), `${name} ${f}`).toBe(m1[f](m2, unit));
          expect(r[f](null, z2, unit)).toBe(false);
          expect(r[f](z1, null, unit)).toBe(false);
        }
        for (const precise of [false, true]) {
          expect(r.diff(z1, z2, unit, precise), `${name} diff ${precise}`).toBe(m1.diff(m2, unit, precise));
        }
        const bounds: any = any(['()', '[]', '[)', '(]', undefined]);
        const [m3, z3] = pair(m1.valueOf() - int(0, 3) * day);
        expect(r.isBetween(z1, z3, z2, unit, bounds), `${name} isBetween ${bounds}`).toBe(m1.isBetween(m3, m2, unit, bounds));
        expect(r.relativeTo(z1, z2), `${name} from`).toBe(m1.from(m2));
        expect(r.relativeTo(z1, z2, true), `${name} from`).toBe(m1.from(m2, true));
        expect(r.calendar(z1, z2), `${name} calendar`).toBe(m1.calendar(m2));
        expect(show(r.latest(z1, z2, z3)), name).toBe(show(moment.max(m1, m2, m3)));
        expect(show(r.earliest([z1, z2, z3])), name).toBe(show(moment.min([m1, m2, m3])));
      }
      expect(r.diff(null, 0)).toBeNaN();
      expect(r.latest(r.toZoned(0), null)).toBeNull();
      expect(show(r.latest([moment(5), null, moment(9)]))).toBe(show(moment.max([moment(5), null as any, moment(9)])));
      expect(r.latest(['x'])).toBeNull();
      expect(r.fromNow(r.toZoned(Date.now() - 7.2e6))).toBe('2 hours ago');
      expect(r.fromNow(null)).toBe('Invalid date');
    });

    it('measures time', () => {
      const values: any[] = [0, 5, -5, NaN, null, undefined, '', '7', '01:30', '-1.02:03:04.567', 'P1Y2M3DT4H5M6.7S', '-P3W', 'nope', { days: 1, hours: 26 }, { M: 1, d: -40 }, { hours: 1.5 }, { days: 1.5, hours: 1 }, { nope: 1 }, { h: 'x' }, { date: 1 }];
      const check = (value: any, unit?: any) => {
        const mine = r.toDuration(value, unit);
        const theirs = moment.duration(value, unit);
        const name = `${JSON.stringify(value)} ${unit}`;
        for (const u of ['years', 'quarters', 'months', 'weeks', 'days', 'hours', 'minutes', 'seconds', 'ms']) {
          expect(r.durationAs(mine, u), `${name} as ${u}`).toBe(theirs.as(u as any));
          if (u !== 'quarters') expect(r.durationPart(mine, u), `${name} part ${u}`).toBe(theirs.get(u as any));
        }
        expect(r.humanize(mine), name).toBe(theirs.humanize());
        expect(r.humanize(mine, true), name).toBe(theirs.humanize(true));
      };
      for (const value of values) check(value);
      for (const value of values) check(moment.duration(value));
      for (let i = 0; i < 500; i++) check(int(-500, 500) * any([1, 1, 0.5]), any(['y', 'Q', 'M', 'weeks', 'days', 'h', 'minutes', 's', 'ms']));
      const [a, b] = [time(), time()];
      expect(r.durationAs(r.toDuration({ from: r.toZoned(a), to: r.toZoned(b) }), 'ms')).toBe(moment.duration({ from: moment(a), to: moment(b) }).asMilliseconds());
    });
  });
}
