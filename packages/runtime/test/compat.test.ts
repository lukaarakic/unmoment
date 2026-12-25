import real from 'moment-timezone';
import 'moment/min/locales';
import { createRequire } from 'node:module';
import { Temporal } from 'temporal-polyfill';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

/**
 * The stand-in for Moment has to act like Moment itself. Tests the built package, as projects use it.
 * `npm run test:moment` runs Moment's own test suite against it too.
 */

vi.setConfig({ testTimeout: 60_000 });
const require = createRequire(import.meta.url);
(globalThis as any).Temporal ??= Temporal;
const ours: typeof real = require('../compat.js');

const LOCALES = ['en', 'fr', 'de', 'ar', 'ja', 'ru', 'pl', 'zh-cn'];
const ZONES = ['Europe/Paris', 'America/Los_Angeles', 'Asia/Tokyo', 'Australia/Sydney', 'UTC', 'Asia/Kolkata'];
const UNITS = ['year', 'quarter', 'month', 'week', 'isoWeek', 'day', 'hour', 'minute', 'second', 'millisecond'] as const;
const FORMATS = ['L LT', 'LLLL', 'dddd Do MMMM YYYY', 'YYYY-MM-DD[T]HH:mm:ss.SSSZ', 'gggg-[W]ww E DDDo', 'h:mm a z', 'X x', ''];
const TEXTS = ['2024-03-10', '2024-03-10 02:30', '2024-06-01T10:00:00Z', '2024-06-01T10:00:00+05:00', '2024-W10-3', '2024-13-40', ''];

let seed = 11;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const any = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
const int = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));

beforeAll(() => {
  process.env.TZ = 'America/New_York';
  real.locale('en');
  for (const moment of [real, ours]) moment.suppressDeprecationWarnings = true;
});
afterAll(() => void real.locale('en'));

type Moment = real.Moment;
/** Everything there is to see about a date. */
const show = (m: Moment) => [
  m.isValid(), m.valueOf(), m.format(), m.format('LLLL gggg ww E DDDD'), m.toISOString(), JSON.stringify(m), m.utcOffset(), m.isUTC(), m.isLocal(),
  m.locale(), String(m), JSON.stringify(m.toObject()), m.isDST(), m.weekYear(), m.isoWeek(), m.daysInMonth(), m.tz() ?? null,
];

/** One random date, made the same way with both. */
function start(): (moment: typeof real) => Moment {
  const ms = Date.UTC(1995, 0, 1) + int(0, 1.2e12);
  const [zone, text, parts] = [any(ZONES), any(TEXTS), [int(1990, 2040), int(0, 11), int(1, 28), int(0, 23)]];
  return any<(moment: typeof real) => Moment>([
    (moment) => moment(ms),
    (moment) => moment.utc(ms),
    (moment) => moment.tz(ms, zone),
    (moment) => moment(new Date(ms)),
    (moment) => moment(text),
    (moment) => moment.utc(text),
    (moment) => moment.parseZone(text),
    (moment) => moment(parts),
    (moment) => moment({ year: parts[0], month: parts[1], day: parts[2] }),
    (moment) => moment(`${parts[2]}/${parts[1] + 1}/${parts[0]}`, 'D/M/YYYY', true),
    (moment) => moment.unix(ms / 1000),
  ]);
}

/** One random step, which changes the date in place or gives another one. */
function step(): (m: Moment, moment: typeof real) => unknown {
  const [unit, amount, zone, locale, other] = [any(UNITS), int(-40, 40), any(ZONES), any(LOCALES), start()];
  const plain = unit === 'isoWeek' ? 'week' : unit;
  return any<(m: Moment, moment: typeof real) => unknown>([
    (m) => m.add(amount, plain),
    (m) => m.subtract({ months: amount, hours: 5 }),
    (m) => m.add(any(['01:30', '1.02:00:00']), undefined as any),
    (m) => m.startOf(unit),
    (m) => m.endOf(unit),
    (m) => m.utc(),
    (m) => m.local(),
    (m) => m.tz(zone),
    (m) => m.utcOffset(amount * 15),
    (m) => m.locale(locale),
    (m) => m.set('month', Math.abs(amount) % 12).hour(Math.abs(amount) % 24),
    (m) => m.day(amount % 7).date(Math.abs(amount) % 28),
    (m) => m.isoWeekday((Math.abs(amount) % 7) + 1).week(Math.abs(amount) + 1),
    (m) => void m.clone().add(1, 'year'), // a copy, so m stays the same
    (m, moment) => m.diff(other(moment), plain, amount > 0),
    (m, moment) => [m.isSame(other(moment), unit), m.isBefore(other(moment), unit), m.isBetween(other(moment), other(moment), unit, '[]')],
    (m, moment) => [m.from(other(moment)), m.calendar(other(moment)), m.to(other(moment), true)],
    (m, moment) => moment.duration(m.diff(other(moment))).humanize(true),
    (m, moment) => moment.duration(amount * 1e7).locale(locale).toISOString(),
    (m, moment) => show(moment.max(m, other(moment))),
    (m) => m.get(plain as 'day'),
  ]);
}

const result = (value: unknown) => (real.isMoment(value) ? 'a date' : value === undefined ? 'nothing' : JSON.stringify(value));

it('acts like Moment through random programs', () => {
  for (let i = 0; i < 4000; i++) {
    const make = start();
    const steps = Array.from({ length: int(1, 5) }, step);
    const [a, b] = [make(real), make(ours)];
    const name = () => `program ${i}: ${make} then ${steps.join(' ; ')}`;
    expect(show(b), name()).toEqual(show(a));
    for (const run of steps) {
      const now = Date.now();
      const state = seed; // a step can pick at random itself
      const wanted = run(a, real);
      seed = state;
      const got = run(b, ours);
      if (Date.now() === now) expect(result(got), name()).toBe(result(wanted));
      expect(show(b), name()).toEqual(show(a));
      const format = any(FORMATS);
      expect(b.format(format), `${name()} as ${format}`).toBe(a.format(format));
    }
  }
});

it('reads text with random formats like Moment', () => {
  const formats = ['L', 'LLL', 'D MMMM YYYY', 'ddd MMM D YYYY HH:mm', 'YYYY-DDDD', 'GGGG-[W]WW-E', 'h:mm A', 'X', 'YYYYMMDDTHHmmss', 'YY/M/D'];
  for (let i = 0; i < 3000; i++) {
    const [from, to, locale, strict] = [any(formats), any(formats), any(LOCALES), any([true, false])];
    const text = real(Date.UTC(1995, 0, 1) + int(0, 1.2e12)).locale(locale).format(from);
    const read = (moment: typeof real) => {
      const m = moment(text, any([to, from, [from, to]]), locale, strict);
      return [...show(m), JSON.stringify(m.parsingFlags(), (key, value) => (key.startsWith('_') ? undefined : value))];
    };
    const state = seed;
    const wanted = read(real);
    seed = state;
    expect(read(ours), `${text} (${locale}) as ${to}, strict: ${strict}`).toEqual(wanted);
  }
});

it('works together with real Moment objects', () => {
  const [a, b] = [real.tz('2024-03-10T12:00:00Z', 'Asia/Tokyo'), ours.tz('2024-03-10T12:00:00Z', 'Asia/Tokyo')];
  expect(real.isMoment(b) && ours.isMoment(a)).toBe(true);
  expect(real(b).valueOf()).toBe(ours(a).valueOf());
  expect(a.isSame(b) && b.isSame(a)).toBe(true);
  expect(a.diff(b)).toBe(0);
  expect(ours(a).format()).toBe(a.format());
  expect((b as any).toTemporal().toString()).toBe('2024-03-10T21:00:00+09:00[Asia/Tokyo]');
});

it('has everything Moment has', () => {
  const missing = (theirs: object, mine: any) => Object.keys(theirs).filter((k) => !k.startsWith('_') && !['ISO_8601', 'RFC_2822', 'updateOffset', 'isDSTShifted'].includes(k) && typeof (theirs as any)[k] !== typeof mine[k]);
  expect(missing(real, ours)).toEqual([]);
  expect(missing(real.fn, ours.fn)).toEqual([]);
  expect(missing((real.duration as any).fn, (ours.duration as any).fn)).toEqual([]);
});

it('tells the same about invalid dates', () => {
  for (const read of [(m: typeof real) => m(null), (m) => m(''), (m) => m.utc(''), (m) => m.utc('2024-13-40'), (m) => m.parseZone(null as any), (m) => m('2024-13-40').utc()] as ((m: typeof real) => Moment)[]) {
    const about = (m: Moment) => [m.zoneAbbr(), m.inspect(), m.creationData().isUTC, m.format(), m.locale('fr').format()];
    expect(about(read(ours)), String(read)).toEqual(about(read(real)));
  }
  const flags = (moment: typeof real) => moment('Mon, 25 Dec 1995 13:30:00 GMT').parsingFlags().overflow;
  expect(flags(ours)).toBe(flags(real));
});

it("prints the zone's name when it was asked for, also if it is the computer's own", () => {
  for (const moment of [real, ours]) {
    expect(moment.tz('2024-01-01', 'America/New_York').format('z')).toBe('EST');
    expect(moment('2024-01-01').format('z')).toBe('');
    expect(moment.tz('2024-01-01', 'UTC').format('z zz')).toBe('UTC UTC');
    expect(moment.tz('2024-01-01', 'GMT').format('z')).toBe('GMT');
    expect(moment.utc('2024-01-01').format('z zz')).toBe('UTC Coordinated Universal Time');
  }
});

it('sees changes from outside, after it has worked out a date', () => {
  const date = ours('2024-01-15T12:00:00Z');
  expect(date.format('D HH')).toBe('15 07');
  date.toDate().setDate(1); // a copy
  (date as any)._d.setUTCDate(20); // what some plugins do
  expect(date.format('D HH')).toBe('20 07');
  process.env.TZ = 'Asia/Tokyo';
  try {
    expect([date.format('D HH'), date.hour()]).toEqual(['20 21', 21]);
  } finally {
    process.env.TZ = 'America/New_York';
  }
});

it('works inside a proxy, as in Vue, and compares field by field, as in tests', () => {
  const [a, b] = [ours('2024-01-15'), ours('2024-01-15')];
  const proxy = new Proxy(a, {});
  expect(proxy.add(1, 'day').format('L')).toBe('01/16/2024');
  expect(ours(proxy).startOf('month').format('L')).toBe('01/01/2024');
  b.add(1, 'day');
  b.format();
  expect(b).toEqual(a);
});

it('compares by unit like Moment, close to the edges and far from them', () => {
  for (let i = 0; i < 4000; i++) {
    const [ms, unit] = [Date.UTC(1995, 0, 1) + int(0, 1.2e12), any([...UNITS, 'date', 'weekday', 'nothing'])] as [number, any];
    const other = any([ms, ms + int(-9e7, 9e7), ms + int(-4e10, 4e10), +real(ms).startOf(unit), +real(ms).endOf(unit), +real(ms).endOf(unit) + 1, +real(ms).startOf(unit) - 1]);
    const compare = (moment: typeof real) => [moment(ms).isBefore(other, unit), moment(ms).isAfter(other, unit), moment(ms).isSame(other, unit)];
    expect(compare(ours), `${ms} ${other} ${unit}`).toEqual(compare(real));
  }
});

it('knows the clock changes of a zone', () => {
  for (const name of [...ZONES, 'Europe/London', 'Asia/Pyongyang', 'Africa/Casablanca', 'Australia/Lord_Howe', 'America/St_Johns']) {
    const [a, b] = [real, ours].map((moment) => moment.tz.zone(name)!);
    const changes = (zone: typeof a) => zone.untils.map((until, i) => `${until} ${zone.offsets[i]} ${zone.abbrs[i]}`).slice(zone.untils.findIndex((until) => until > 0));
    expect(changes(b), name).toEqual(changes(a));
    for (const until of a.untils.filter((time) => time > 0 && time < 2e12)) {
      for (const hours of [-3, -1.5, -0.5, 0, 0.5, 1.5, 3]) {
        const wall = until - a.utcOffset(until) * 6e4 + hours * 36e5;
        expect(b.parse(wall), `${name} ${wall}`).toBe(a.parse(wall));
      }
    }
  }
});
