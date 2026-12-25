import moment from 'moment';
import { Temporal } from 'temporal-polyfill';
import { expect, it } from 'vitest';
import { formatDate, parseDate, toZoned, useTemporal } from '../src/index.js';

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
    const text = day + any(['', any(['T', ' ']) + time + seconds + any(['', '', 'Z', 'Z', '+05:30', '-08:00', '+0200', '+99:99', '-12:00', '-12:01', '+14:00', '+14:01', '-00:00', ' Z'])]);
    const expected = moment(text, moment.ISO_8601).valueOf();
    expect(toZoned(text)?.epochMilliseconds ?? NaN, text).toBe(expected);
    expect(toZoned(text, 'utc')?.epochMilliseconds ?? NaN, `${text} in UTC`).toBe(moment.utc(text, moment.ISO_8601).valueOf());
  }
});

it('reads text in common formats like Moment', () => {
  const formats = ['DD/MM/YYYY', 'YYYY-MM-DD', 'D.M.YYYY', 'M/D/YYYY HH:mm', 'YYYYMMDD', 'YYYY-MM-DD HH:mm:ss', 'YYYY-MM-DD HH:mm:ss.SSS', 'L', 'MM/YYYY', 'DD-MM', 'HH:mm DD.MM.YYYY', 'YYYY/M/D H:mm'];
  for (let i = 0; i < 20_000; i++) {
    const format = any(formats);
    // Text that fits, text for another format, and dates that don't exist.
    const text = moment([int(1890, 2100), int(0, 11), int(1, 28), int(0, 23), int(0, 59), int(0, 59), int(0, 999)])
      .format(random() < 0.8 ? format : any(formats))
      .replace(/28|12/g, (part) => any([part, '30', '31', '32', '13']));
    const strict = random() < 0.3;
    const what = `${text} as ${format}${strict ? ', strictly' : ''}`;
    expect(formatDate(parseDate(text, format, strict), 'x'), what).toBe(moment(text, format, strict).format('x'));
    expect(formatDate(parseDate(text, format, strict, 'utc')), what).toBe(moment.utc(text, format, strict).format());
  }
});
