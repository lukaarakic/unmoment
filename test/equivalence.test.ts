// Runs the original Moment code and the converted Temporal code side by side
// and checks they produce the same result, on many dates and in several time zones.
import { Temporal } from 'temporal-polyfill';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compile, convert, original } from './run';

// In every expression, `a` and `b` are Date objects. Add yours here when you add a rule.
const expressions = [
  // add, subtract, startOf, clone
  "moment(a).add(1, 'day').format('YYYY-MM-DD')",
  "moment(a).add(1, 'day').valueOf()",
  "moment(a).subtract(40, 'days').valueOf()",
  "moment(a).add(2, 'M').valueOf()",
  "moment(a).add(1, 'Q').valueOf()",
  "moment(a).add(a.getDate(), 'quarters').valueOf()",
  "moment(a).subtract(1, 'y').valueOf()",
  "moment(a).add(3, 'weeks').valueOf()",
  "moment(a).add(30, 'h').valueOf()",
  "moment(a).clone().add(90, 'm').valueOf()",
  "moment(a).add(-90, 's').add(5, 'ms').valueOf()",
  "moment(a).startOf('day').valueOf()",
  "moment(a).startOf('date').valueOf()",
  // moment(...)
  'moment().valueOf()',
  'moment(new Date()).valueOf()',
  'moment(a).valueOf()',
  'moment(a.getTime()).valueOf()',
  'moment(moment(a)).valueOf()',
  "moment(moment(a).add(1, 'day').toDate()).valueOf()",
  "moment('2024-03-10').valueOf()",
  "moment('2024-03-10T02:30').valueOf()",
  "moment('2024-11-03T01:30:15').valueOf()",
  "moment('2024-07-01T10:00:00.250Z').valueOf()",
  "moment('2024-07-01T10:00:00+05:30').valueOf()",
  'moment.unix(1700000000).valueOf()',
  'moment.unix(a.getTime() / 1000).valueOf()',
  'moment.unix(a.getTime() / 1234567).valueOf()',
  'moment(a.getTime() * 0.123).valueOf()',
  // UTC
  'moment.utc().hour()',
  ...['a', 'a.getTime()', 'moment(a)', "'2024-03-10'", "'2024-03-10T02:30'", "'2024-07-01T10:00:00+05:30'"].flatMap((x) => [
    `moment.utc(${x}).valueOf()`,
    `moment.utc(${x}).format('YYYY-MM-DDTHH:mm:ss')`,
    `moment.utc(${x}).startOf('day').add(1, 'M').valueOf()`,
  ]),
  "moment(a).utc().format('YYYY-MM-DDTHH:mm:ss')",
  "moment(moment.utc(a)).format('YYYY-MM-DDTHH:mm:ss')",
  "moment.utc(a).local().format('YYYY-MM-DDTHH:mm:ss')",
  "moment.utc(a).isSame(b, 'day')",
  "moment.utc(a).isBefore(moment(b), 'day')",
  "moment(a).isAfter(moment.utc(b), 'month')",
  "moment.utc(a).diff(moment(b), 'days')",
  "moment(a).diff(moment.utc(b), 'days')",
  "moment(a).diff(moment.utc(b), 'hours')",
  "moment.utc(a).diff(b, 'weeks')",
  "moment.utc(a).isSame('2024-03-10', 'day')",
  "moment.utc(a).isBefore('2024-03-10T02:30')",
  "moment.utc(a).diff('2024-03-10', 'days')",
  // format
  "moment(a).format('YYYY-MM-DD')",
  "moment(a).format('HH:mm')",
  "moment(a).format('HH:mm:ss')",
  "moment(a).format('YYYY-MM-DDTHH:mm:ss')",
  "moment(a).format('YYYY-MM-DD[T]HH:mm:ss')",
  "moment(a).format('YYYY')",
  // other outputs
  'moment(a).unix()',
  'moment(a).toISOString()',
  'moment(a).toDate().getTime()',
  // getters
  ...['year', 'month', 'date', 'day', 'hour', 'minute', 'second', 'millisecond'].map((m) => `moment(a).${m}()`),
  // comparisons
  ...['isBefore', 'isAfter', 'isSame', 'isSameOrBefore', 'isSameOrAfter'].flatMap((m) => [
    `moment(a).${m}(b)`,
    `moment(a).${m}(moment(a))`,
    `moment(a).${m}()`,
    `moment(a).${m}('2024-03-10')`,
    ...['day', 'month', 'year'].map((unit) => `moment(a).${m}(b, '${unit}')`),
  ]),
  'moment(a) < moment(b)',
  'moment(a) >= moment(b)',
  'moment(a) - moment(b)',
  '+moment(a)',
  // diff
  'moment(a).diff(b)',
  ...['ms', 'seconds', 'minutes', 'hours', 'days', 'weeks'].map((unit) => `moment(a).diff(moment(b), '${unit}')`),
  ...['seconds', 'minutes', 'hours'].map((unit) => `moment(a).diff(b, '${unit}', true)`),
];

// Snippets with variables. Each one sets `result`.
const snippets = {
  'variable used later': `
    const later = moment(a).add(3, 'days');
    result = [later.format('YYYY-MM-DD'), later.hour(), later.isBefore(b)];`,
  'variable changed in place': `
    const m = moment(a);
    const copy = m.clone();
    m.add(1, 'day').startOf('day');
    result = [m.valueOf(), copy.valueOf(), m.diff(copy, 'hours')];`,
  'loop over days': `
    const day = moment(a).startOf('day');
    const end = day.clone().add(5, 'days');
    result = [];
    while (day.isBefore(end)) { result.push(day.format('YYYY-MM-DD')); day.add(1, 'day'); }`,
  'for loop': `
    const end = moment(a).add(4, 'days');
    result = [];
    for (const m = moment(a); m.isBefore(end); m.add(1, 'day')) result.push(m.date());`,
  'reassigned variable': `
    let m = moment(a);
    if (m.isAfter(b)) m = moment(b);
    m = m.subtract(1, 'month');
    result = m.valueOf();`,
  'change seen by a closure': `
    const m = moment(a);
    const read = () => m.valueOf();
    m.add(1, 'day');
    result = read();`,
  'UTC variable': `
    const m = moment.utc(a);
    m.add(1, 'day').startOf('day');
    const copy = moment(m);
    result = [m.format('YYYY-MM-DDTHH:mm:ss'), copy.hour(), m.diff(b, 'days')];`,
  'isBetween': `
    const m = moment(a);
    result = [m.isBetween(b, moment(b).add(1, 'month')), m.isBetween(m, b)];`,
};

const HOUR = 3_600_000;
const dates = [
  '2024-01-31T12:00:00Z', '2024-02-29T23:59:59.999Z', '2023-12-31T18:30:00Z', '2025-02-28T00:00:00Z', '1969-07-20T20:17:40.5Z',
  // Around the New York DST changes, hour by hour.
  ...[-25, -24, -23, -2, -1, 0, 1, 2, 23, 24, 25].flatMap((h) => [
    new Date(Date.UTC(2024, 2, 10, 7, 20) + h * HOUR).toISOString(),
    new Date(Date.UTC(2024, 10, 3, 6, 40) + h * HOUR).toISOString(),
  ]),
];

const body = (code: string) => `let result;\n${code}\nreturn result;`;
const params = 'a: Date, b: Date';

const TZ = process.env.TZ;
beforeEach(() => void vi.useFakeTimers({ now: new Date('2024-03-09T15:45:30.123Z') }));
afterEach(() => {
  vi.useRealTimers();
  if (TZ === undefined) delete process.env.TZ;
  else process.env.TZ = TZ;
});

const cases = [...expressions.map((e) => [e, `result = ${e};`]), ...Object.entries(snippets)];

const modes = { 'plain Temporal': { helpers: false, 'trust-types': true }, 'trusted types': { 'trust-types': true }, default: {} };
const runs = ['UTC', 'America/New_York', 'Asia/Kolkata', 'America/Sao_Paulo'].flatMap((zone) => Object.entries(modes).map(([mode, options]) => ({ zone, mode, options })));

describe.each(runs)('same result as Moment in $zone, $mode', ({ zone, options }) => {
  it.each(cases)('%s', (_name, code) => {
    process.env.TZ = zone;
    expect(Temporal.Now.timeZoneId().replace('Calcutta', 'Kolkata')).toBe(zone);
    const before = original(body(code), params);
    const converted = convert(body(code), params, options);
    expect(converted).not.toMatch(/\bmoment(?!-)\b/);
    const after = compile(converted);
    const usesB = /\bb\b/.test(code);
    for (const a of dates) {
      for (const b of usesB ? dates : [a]) {
        const [x, y] = [new Date(a), new Date(b)];
        expect(after(x, y), `a = ${a}, b = ${b}`).toEqual(before(x, y));
      }
    }
  });
});
