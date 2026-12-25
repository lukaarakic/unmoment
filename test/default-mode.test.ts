// Converted code must match Moment for any value at all: undefined, invalid dates, strings where a
// Date was declared, Moment objects from code that isn't converted, and so on.
import jscodeshift from 'jscodeshift';
import moment from 'moment-timezone';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as transform from '../src/transform';
import { compile, convert, original } from './run';

const inputs = [
  'x', 'x as Date', 'new Date(x)', 'new Date(x).getTime()', 'x * 1000', 'x - 1', 'Date.now() - x', 'Date.now() - 1000',
  'moment(new Date(x))', 'moment(new Date(x)).toDate()', 'moment(new Date(x)).valueOf()', "'2024-02-30'", 'moment.unix(x)',
  "x, 'YYYY-MM-DD'", "x, ['DD/MM/YYYY', moment.ISO_8601], true", 'moment.utc(x)', "moment(x).format('YYYY-MM-DD')",
];
const uses = [
  (d: string) => `moment(${d}).valueOf()`,
  (d: string) => `moment(${d}).toDate().getTime()`,
  (d: string) => `moment(${d}).unix()`,
  (d: string) => `moment(${d}).format('YYYY-MM-DD')`,
  (d: string) => `moment(${d}).format()`,
  (d: string) => `moment(${d}).utc().format('LLLL Z')`,
  (d: string) => `moment.utc(${d}).add(1, 'day').valueOf()`,
  (d: string) => `moment.utc(${d}).format()`,
  (d: string) => `moment(${d}).isBefore(moment())`,
  (d: string) => `moment(${d}).isSame(moment(), 'day')`,
  (d: string) => `moment().isSameOrAfter(${d})`,
  (d: string) => `moment().diff(${d})`,
  (d: string) => `moment().diff(${d}, 'days')`,
  (d: string) => `moment(${d}).diff(moment(), 'months', true)`,
  (d: string) => `moment(${d}) < moment()`,
  (d: string) => `moment(${d}) - 5`,
  (d: string) => `moment(${d}).isValid()`,
  (d: string) => `!moment(${d}).isValid()`,
  (d: string) => `moment(${d}).endOf('month').toISOString()`,
  (d: string) => `moment(${d}).fromNow()`,
  (d: string) => `[moment(${d}).year(), moment(${d}).month(), moment(${d}).week(), moment(${d}).hours()]`,
  (d: string) => `new Date(moment(${d})).getTime()`,
  (d: string) => `moment.duration(moment(${d}).diff(moment())).humanize()`,
  (d: string) => `moment.max(moment(${d}), moment()).calendar()`,
];
const others = [
  ...["add(x, 'days')", "subtract(x, 'hours')", 'add(x)', "add({ days: x })", 'hour(x)', "set('month', x)", 'set({ hour: x })', "startOf(x)", 'day(x)', "tz(x || 'UTC')"].map((m) => `moment(1.7e12).${m}.valueOf()`),
  'moment.unix(x).valueOf()',
  'moment.unix(x).isAfter(moment())',
  "moment(1.7e12).isBetween(x, moment(), 'day', '[]')",
  "moment(1.7e12).format(x)",
  "moment.utc(1.7e12).format(x)",
  "moment('2024-03-10').isSame(x, x)",
  "moment.duration(x).asHours()",
  "moment.duration(x, 'minutes').hours()",
  "+moment.duration(x, 'minutes')",
  "1e9 / +moment.duration(5, 'hours') + (moment.duration(x) - 7)",
  'moment.duration(x) < moment.duration(1, "day")',
  'Number(moment.duration(x))',
  'new Date(moment.duration(x)).getTime()',
  'moment(1.7e12).add(moment.duration(x)).valueOf()',
  "moment(1.7e12).add('day', 2).subtract('minutes', x).valueOf()",
  'moment.parseZone(x).format()',
  'moment.max([x, moment(5)]).valueOf()',
  'moment.min(x).valueOf()',
  'moment(x, x).valueOf()',
  "moment.tz(x, 'Asia/Tokyo').format()",
];
const values = () => [
  undefined, null, new Date(NaN), NaN, new Date(0), 0, 1.7e9, 1700000000.4567, -1, Infinity, true, false, '', '5', 'day', '2024-03-10', '2024-03-10T10:00:00Z', '10/03/2024', '2024-13-45', 'x',
  {}, [], [2024, 1], { month: 5 }, { hours: 2 }, moment(1.71e12), moment.utc(1.71e12), moment(NaN), moment.tz(1.71e12, 'Asia/Tokyo'), moment(1.71e12).utcOffset(90), moment.duration(3, 'days'), [moment(9)],
];

beforeEach(() => void vi.useFakeTimers({ now: new Date('2024-03-09T15:45:30.123Z') }));
afterEach(() => void vi.useRealTimers());

/** The result, or null if Moment itself throws, in which case anything goes. */
function run(f: (x: unknown) => unknown, x: unknown) {
  try {
    return { result: f(x) };
  } catch {
    return null;
  }
}

// These read a unit instead of changing it when they are given nothing, so Moment gives a number and not a date.
const SETTER = /\.(hour|day|set)\(('month', )?x\)/;

function check(body: string, options: object = {}) {
  const after = compile(convert(body, 'x: Date', options));
  const before = original(body, 'x: Date');
  values().forEach((x, i) => {
    if (x == null && SETTER.test(body)) return;
    const expected = run(before, x);
    if (expected) expect({ result: after(values()[i]) }, `x = ${typeof x === 'object' ? JSON.stringify(x) : String(x)}, ${body}`).toEqual(expected);
  });
}

const expressions = [...inputs.flatMap((d) => uses.map((use) => use(d))), ...others];

describe('any value', () => {
  it.each(expressions)('%s', (expression) => {
    check(`return ${expression};`);
    check(`return ${expression};`, { helpers: false });
  });

  it('converts what is certain to plain Temporal', () => {
    const source = "import moment from 'moment';\nexport const f = (s) => [moment(new Date(s)).isBefore(moment()), moment(Date.now() - 5).year()];\n";
    const out = transform.default({ path: '/nowhere/x.js', source }, { jscodeshift } as any);
    expect(out).not.toMatch(/\bmoment\b/);
  });

  it('converts almost everything', () => {
    const left = expressions.filter((e) => !/max\(\[x|(isSameOrAfter|diff)\(x, \[/.test(e) && /\bmoment\b/.test(convert(`return ${e};`, 'x: Date', {}).split('\n').slice(3).join('\n')));
    expect(left).toEqual([]);
  });
});

describe('random programs', () => {
  let seed = 3;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const any = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const unit = () => any(['day', 'month', 'year', 'hours', 'week', 'isoWeek', 'minute', 'quarter']);
  const start = (): string => any(['moment()', 'moment(x)', 'moment.utc(x)', "moment('2024-03-10')", 'moment(new Date(x))', 'moment.utc()', "moment(x, 'YYYY-MM-DD')", 'moment(1.7e12)', 'moment.tz(x, "Europe/Paris")', `(x ? ${any(['moment(x)', 'moment()', 'a'])} : ${any(['moment(5)', 'b'])})`]);
  const change = (): string => any(['.add(1, "day")', `.subtract(3, "${any(['hours', 'months', 'days'])}")`, `.startOf("${unit()}")`, `.endOf("${unit()}")`, '.hour(5)', '.set({ minute: 7 })', '.add(x, "days")', '.date(3)', '.utc()', '.local()', '.add(moment.duration(5, "hours"))', '.utcOffset(60)', '.month("March")']);
  const chain = (from: string) => from + Array.from({ length: Math.floor(random() * 3) }, change).join('');
  const names = ['a', 'b', 'c'];
  const read = (): string => {
    const v = any(names);
    const date = any([v, any(names), `${v}.clone()${change()}`, start(), `${any(names)}${change()}`]);
    return any([
      `${v}.valueOf()`, `${date}.format()`, `${v}.format("LLL")`, `${date}.${any(['isBefore', 'isSame', 'isSameOrAfter'])}(${any([v, 'x', start()])}, "${unit()}")`, `${v}.diff(${date}, "${any(['days', 'months', 'hours'])}")`,
      `${v} - ${any(names)}`, `${v} - ${date}`, `Number(${date})`, `+${date}`, `${v}.isValid()`, `${date}.${any(['year', 'day', 'date', 'week', 'hour'])}()`, `moment.max(${v}, ${date}).valueOf()`, `${v}.toDate().getTime()`, `${v}.from(${date})`,
    ]);
  };
  const program = () => {
    const lines = [];
    lines.push(`let a = ${chain(start().replace(/\b[ab]\b(?!\w)/g, 'moment(7)'))};`);
    lines.push(any([`let b = ${chain('a.clone()')};`, `const b = ${chain(start().replace(/\bb\b/g, 'a'))};`, 'const b = a;', 'let b; b = moment(x);']));
    lines.push(any([`const c = ${chain(start())};`, 'const c = moment.min(a, b);', `let c; if (x) c = ${chain(start())}; else c = ${any(['a', 'b', 'moment()'])};`, 'const c = moment(b);']));
    const count = 1 + Math.floor(random() * 4);
    lines.push('const out = [];');
    for (let i = 0; i < count; i++) {
      const v = any(names);
      lines.push(any([`${v}${change()};`, `if (x) ${v}${change()};`, `out.push(${read()});`, `const f${i} = () => ${v}.valueOf(); ${v}${change()}; out.push(f${i}());`, `a = ${any([`a${change()}`, `b.clone()${change()}`, start().replace(/\bb\b/g, 'a')])};`]));
    }
    lines.push(`return [out, ${read()}, ${read()}, ${read()}];`);
    return lines.join('\n');
  };

  it.each(Array.from({ length: Number(process.env.BATCHES ?? 12) }, (_, i) => i))('batch %i', (batch) => {
    seed = Number(process.env.SEED ?? 1000) + batch * 7919;
    for (let i = 0; i < 60; i++) {
      const body = program();
      check(body);
      if (i % 3 === 0) check(body.replaceAll('add(x,', 'add(2,').replace(/\bx\b/g, 'new Date(5e11)'), { 'trust-types': true });
    }
  });
});
