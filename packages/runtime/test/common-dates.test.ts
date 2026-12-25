import moment from 'moment';
import { Temporal } from 'temporal-polyfill';
import { expect, it } from 'vitest';
import { toZoned, useTemporal } from '../src/index.js';

/** Dates written the usual way take a shorter route through the reader, which has to give the same result. */

useTemporal(Temporal);

let seed = 11;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const int = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
const any = <T>(list: readonly T[]): T => list[int(0, list.length - 1)];
const pad = (value: number, length = 2) => String(value).padStart(length, '0');

it('reads common dates like Moment, also those that do not exist', () => {
  for (let i = 0; i < 20_000; i++) {
    const year = any([0, 50, 99, 100, 1883, 1970, 2000, 2024, 9999, int(1900, 2100)]);
    const day = `${pad(year, 4)}-${pad(int(0, 13))}-${pad(any([0, 1, 28, 29, 30, 31, 32, int(1, 31)]))}`;
    const time = `${pad(any([0, 2, 23, 24, 25, int(0, 23)]))}:${pad(any([0, 30, 59, 60]))}`;
    const seconds = any(['', `:${pad(any([0, 59, 60]))}`, `:${pad(int(0, 59))}.${pad(int(0, 999), 3)}`, ':10.5', ':10.123456']);
    const text = day + any(['', any(['T', ' ']) + time + seconds + any(['', '', 'Z', 'Z', '+05:30', '-08:00', '+0200', '+99:99', ' Z'])]);
    const expected = moment(text, moment.ISO_8601).valueOf();
    expect(toZoned(text)?.epochMilliseconds ?? NaN, text).toBe(expected);
    expect(toZoned(text, 'utc')?.epochMilliseconds ?? NaN, `${text} in UTC`).toBe(moment.utc(text, moment.ISO_8601).valueOf());
  }
});
