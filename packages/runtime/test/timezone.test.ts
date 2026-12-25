import moment from 'moment-timezone';
import { Temporal } from 'temporal-polyfill';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import * as r from '../src/moment';

/** Dates in named time zones must behave like those of moment-timezone. */

vi.setConfig({ testTimeout: 30_000 });

beforeAll(() => {
  process.env.TZ = 'America/New_York';
  r.useTemporal(Temporal);
});
afterEach(() => void moment.tz.setDefault());

let seed = 5;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const any = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
const ZONES = ['Europe/Paris', 'America/Los_Angeles', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London', 'UTC', 'Asia/Kolkata', 'america/chicago', 'Nope/Nowhere'];
const show = (m: moment.Moment | r.Zoned | null) => {
  if (!m) return 'invalid';
  return moment.isMoment(m) ? (m.isValid() ? `${m.valueOf()} ${m.format()}` : 'invalid') : `${m.epochMilliseconds} ${r.formatDate(m)}`;
};
const ms = () => Date.UTC(1995, 0, 1) + Math.floor(random() * 1.2e12);

it('reads and changes dates in a zone', () => {
  moment.suppressDeprecationWarnings = true;
  const error = console.error;
  console.error = () => {};
  for (let i = 0; i < 1200; i++) {
    const [zone, other, at] = [any(ZONES), any(ZONES), ms()];
    const text = any(['2024-03-31', '2024-10-27 14:30', '2024-03-31T02:30:00', '2024-06-01T10:00:00Z', '2024-06-01T10:00:00+05:00', 'nope', '5 Mar 2024 10:00']);
    expect(show(r.toZoned(text, zone)), `${text} ${zone}`).toBe(show(moment.tz(text, zone)));
    expect(show(r.parseDate('31/03/2024 10:15', 'DD/MM/YYYY HH:mm', false, zone))).toBe(show(moment.tz('31/03/2024 10:15', 'DD/MM/YYYY HH:mm', zone)));
    const [m, z] = [moment.tz(at, zone), r.toZoned(at, zone)!];
    const name = `${zone} ${m.format()}`;
    expect(show(z), name).toBe(show(m));
    expect(show(r.toTimeZone(r.toZoned(at)!, zone)), name).toBe(show(moment(at).tz(zone)));
    expect(show(r.toTimeZone(z, other, true)), `${name} ${other}`).toBe(show(m.clone().tz(other, true)));
    expect(show(r.toZoned(m)), name).toBe(show(moment(m)));
    const unit = any(['year', 'month', 'week', 'isoWeek', 'day', 'hour', 'minute'] as const);
    expect(show(r.startOf(z, unit)), `${name} startOf ${unit}`).toBe(show(m.clone().startOf(unit)));
    expect(show(r.endOf(z, unit)), `${name} endOf ${unit}`).toBe(show(m.clone().endOf(unit)));
    const amount = Math.round(random() * 40 - 20);
    if (unit !== 'isoWeek') expect(show(r.addTime(z, amount, unit)), `${name} add ${amount} ${unit}`).toBe(show(m.clone().add(amount, unit)));
    const later = ms();
    expect(r.diff(z, r.toZoned(later, other), 'day'), name).toBe(m.diff(moment.tz(later, other), 'day'));
    expect(r.isSame(z, at + 4e7, 'day'), name).toBe(m.isSame(moment(at + 4e7), 'day'));
    expect(show(r.inZone(z, 'utc'))).toBe(show(m.clone().utc()));
    expect(show(r.inZone(z, 'local'))).toBe(show(m.clone().local()));
  }
  console.error = error;
});

it('follows moment.tz.setDefault()', () => {
  moment.tz.setDefault('Asia/Tokyo');
  for (const value of [0, '2024-03-10', '2024-03-10T10:00Z', new Date(5), [2024, 1, 2]] as any[]) {
    expect(show(r.toZoned(value)), String(value)).toBe(show(moment(value)));
  }
  expect(show(r.parseDate('10/03/2024', 'DD/MM/YYYY'))).toBe(show(moment('10/03/2024', 'DD/MM/YYYY')));
  expect(show(r.startOf(r.toZoned(1e12)!, 'day'))).toBe(show(moment(1e12).startOf('day')));
  expect(show(r.inZone(r.toZoned(1e12)!, 'local'))).toBe(show(moment(1e12).local()));
});
