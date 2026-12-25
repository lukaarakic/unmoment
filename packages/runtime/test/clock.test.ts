import { afterAll, expect, it } from 'vitest';
import { Clock, clockFromWall } from '../src/clock';

const TZ = process.env.TZ;
afterAll(() => void (TZ === undefined ? delete process.env.TZ : (process.env.TZ = TZ)));

let seed = 5;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

it('works out the parts of a date like Date', () => {
  const edges = [0, -1, 1, 864e5, -864e5, 864e13, -864e13 + 365 * 864e5, Date.UTC(2000, 1, 29), Date.UTC(1900, 1, 28, 23, 59, 59, 999), Date.UTC(-1, 11, 31), new Date(0).setUTCFullYear(0, 1, 29)];
  const range = (size: number) => Array.from({ length: 20_000 }, () => Math.floor((random() * 2 - 1) * size));
  for (const ms of [...edges, ...range(863e13), ...range(1e14), ...range(4e12)]) {
    const date = new Date(ms);
    const clock = new Clock(ms, '+00:00', 0);
    const dayOfYear = Math.round((date.getTime() - (ms % 864e5 + 864e5) % 864e5 - new Date(0).setUTCFullYear(date.getUTCFullYear(), 0, 1)) / 864e5) + 1;
    expect([clock.year, clock.month, clock.day, clock.hour, clock.minute, clock.second, clock.millisecond, clock.dayOfWeek % 7, clock.dayOfYear], String(ms)).toEqual([
      date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds(), date.getUTCDay(), dayOfYear,
    ]);
  }
});

it.each(['America/New_York', 'Europe/London', 'Australia/Lord_Howe', 'America/Sao_Paulo', 'America/St_Johns', 'Pacific/Apia', 'Africa/Casablanca', 'UTC'])('finds wall-clock times in %s like Date', (zone) => {
  process.env.TZ = zone;
  for (let i = 0; i < 40_000; i++) {
    const [year, day, minute] = [1970 + Math.floor(random() * 80), Math.floor(random() * 366), Math.floor(random() * 1440)];
    const date = new Date(year, 0, day, 0, minute);
    const clock = clockFromWall('', year, 0, day, 0, minute)!;
    expect(clock.epochMilliseconds, `${year} day ${day} minute ${minute}`).toBe(date.getTime());
    if (year > 1973) expect(clock.offset).toBe(-date.getTimezoneOffset() * 6e4);
  }
});
