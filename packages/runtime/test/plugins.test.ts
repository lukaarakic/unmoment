import { createRequire } from 'node:module';
import { Temporal } from 'temporal-polyfill';
import { beforeAll, expect, it, vi } from 'vitest';

/** Plugins must do the same on the stand-in as on Moment itself. Tests the built package, as projects use it. */

vi.setConfig({ testTimeout: 60_000 });
const require = createRequire(import.meta.url);
(globalThis as any).Temporal ??= Temporal;
beforeAll(() => void (process.env.TZ = 'America/New_York'));

/** Moment with a plugin: the real ones, and the ones from here. */
function both(name: string): [any, any][] {
  return [
    [require('moment'), require(name)],
    [require('../compat.js'), require(`../plugins/${name}.js`)],
  ];
}

let seed = 3;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const int = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
const any = <T>(list: readonly T[]): T => list[int(0, list.length - 1)];
const ms = () => Date.UTC(2000, 0, 1) + int(0, 1e12);

/** Runs the same thing many times with both, and compares what comes out. */
function compare(name: string, make: () => (moment: any, plugin: any) => unknown) {
  const [real, ours] = both(name);
  for (let i = 0; i < 500; i++) {
    const run = make();
    expect(JSON.stringify(run(...ours)), `${name} ${i}: ${run}`).toBe(JSON.stringify(run(...real)));
  }
}

it('moment-range', () => {
  compare('moment-range', () => {
    const [a, b, c, d] = [ms(), ms(), ms(), ms()].sort();
    const [unit, near] = [any(['year', 'month', 'week', 'day', 'hour']), a + int(0, 1e9)];
    return (Moment, { extendMoment }) => {
      const moment = extendMoment(Moment);
      const [one, two] = [moment.range(moment(a), moment(c)), moment.range(moment(b), moment(d))];
      return [
        one.toString(), one.diff(unit), one.contains(moment(b)), one.overlaps(two), one.intersect(two)?.toString(), one.add(two)?.toString(),
        one.subtract(two).map(String), one.snapTo(unit).toString(), one.center().format(), moment(b).within(one), moment.isRange(one),
        Array.from(moment.range(a, near).by('day'), (m: any) => m.format('L')), moment(a).range(unit).toString(),
        moment.rangeFromInterval(unit, 3, moment(a)).toString(),
      ];
    };
  });
});

it('moment-duration-format', () => {
  compare('moment-duration-format', () => {
    const [amount, unit] = [int(-5000, 90000), any(['seconds', 'minutes', 'hours', 'days'])];
    const [format, precision] = [any(['h:mm:ss', 'd [days], h [hrs], m [min]', 'y __, M __, d __', 'hh:mm', 'M _, w _, d _', undefined]), int(0, 2)];
    const settings = any([{}, { trim: false }, { trim: 'both' }, { largest: 2 }, { useGrouping: false }]);
    return (moment) => [moment.duration(amount, unit).format(format, precision, settings), moment.duration(amount, unit).format()];
  });
});

it('moment-business-days', () => {
  compare('moment-business-days', () => {
    const [a, b, days] = [ms(), ms(), int(-30, 30)];
    return (moment) => {
      const m = moment(a);
      return [
        m.isBusinessDay(), m.businessAdd(days).format(), m.businessSubtract(days).format(), m.businessDiff(moment(a + (b % 1e10))),
        m.nextBusinessDay().format(), m.prevBusinessDay().format(), m.monthBusinessDays().length, m.businessDaysIntoMonth(),
      ];
    };
  });
});

it('moment-precise-range-plugin', () => {
  compare('moment-precise-range-plugin', () => {
    const [a, b] = [ms(), ms()];
    return (moment) => [moment.preciseDiff(moment(a), moment(b)), moment(a).preciseDiff(moment(b), true)];
  });
});

it('moment-jalaali', () => {
  compare('moment-jalaali', () => {
    const [a, amount, unit] = [ms(), int(-30, 30), any(['jMonth', 'jYear', 'day'])];
    return (_, moment) => {
      const m = moment(a);
      const text = m.format('jYYYY/jM/jD');
      return [
        text, m.format('jD jMMMM jYYYY dddd HH:mm jw'), moment(text, 'jYYYY/jM/jD').format('YYYY-MM-DD'), m.clone().add(amount, unit).format(),
        m.clone().startOf(unit).format(), m.clone().endOf(unit).format(), m.jDayOfYear(), m.jWeek(), moment.jDaysInMonth(m.jYear(), m.jMonth()),
      ];
    };
  });
});
