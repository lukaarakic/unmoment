import { readDuration } from './duration.js';
import { unitName, unitValues } from './names.js';
import { monthFromName, offsetFromText, weekdayFromName } from './parse.js';
import { isMomentLike, isZoned, toZoned, zoneId } from './read.js';
import { UTC, fromMs, fromPlain, fromWallClock, isZone, offsetOf, offsetZone, plain, systemZone, truncate, type Zoned } from './temporal.js';
import { ISO_WEEK, dayOfYearFromWeek, daysInMonth, isLeapYear, localeWeek, weekOfYear, weeksInYear } from './weeks.js';

type Maybe = Zoned | null;

const clock = (d: Zoned): [number, number, number, number] => [d.hour, d.minute, d.second, d.millisecond];

// ---- Reading ----

/** One unit of a date, like `date.get(unit)`: months count from 0 and weekdays from Sunday as 0. NaN for null. */
export function getUnit(date: Maybe, unit: string): number {
  if (!date) return NaN;
  switch (unit === 'daysInMonth' || unit === 'utcOffset' ? unit : unitName(unit)) {
    case 'year': return date.year;
    case 'quarter': return Math.ceil(date.month / 3);
    case 'month': return date.month - 1;
    case 'date': return date.day;
    case 'day': return date.dayOfWeek % 7;
    case 'weekday': return (date.dayOfWeek + 7 - localeWeek().dow) % 7;
    case 'isoWeekday': return date.dayOfWeek;
    case 'dayOfYear': return date.dayOfYear;
    case 'week': return weekOfYear(date.year, date.dayOfYear, localeWeek()).week;
    case 'weekYear': return weekOfYear(date.year, date.dayOfYear, localeWeek()).year;
    case 'isoWeek': return weekOfYear(date.year, date.dayOfYear, ISO_WEEK).week;
    case 'isoWeekYear': return weekOfYear(date.year, date.dayOfYear, ISO_WEEK).year;
    case 'hour': return date.hour;
    case 'minute': return date.minute;
    case 'second': return date.second;
    case 'millisecond': return date.millisecond;
    case 'daysInMonth': return date.daysInMonth;
    case 'utcOffset': return offsetOf(date);
    default: return NaN;
  }
}

// ---- Changing ----

const moveDays = (date: Zoned, days: number): Maybe => {
  const by = Math.sign(days) * Math.round(Math.abs(days));
  if (!by) return date;
  return fromWallClock(date.timeZoneId, date.year, date.month - 1, date.day + by, ...clock(date));
};

/** Moves to a month, counted from January of this year as 0. The day is moved back if the month is shorter. */
function toMonth(date: Zoned, month: number): Maybe {
  const whole = Math.trunc(month);
  const day = date.day < 29 ? date.day : Math.min(date.day, daysInMonth(date.year, whole));
  return fromWallClock(date.timeZoneId, date.year, whole, day, ...clock(date));
}

export const addMonths = (date: Zoned, months: number): Maybe =>
  months ? toMonth(date, date.month - 1 + months) : date;

function move(date: Maybe, amount: unknown, unit: unknown, sign: 1 | -1): Maybe {
  if (!date) return null;
  // Moment also takes the two the other way round.
  if (unit !== undefined && unit !== null && !Number.isNaN(Number(unit))) [amount, unit] = [unit, amount];
  const { months, days, milliseconds } = readDuration(amount, unit as string);
  let result: Maybe = date;
  const wholeMonths = Math.sign(months) * Math.round(Math.abs(months));
  if (wholeMonths) result = addMonths(result, wholeMonths * sign);
  if (result && days) result = moveDays(result, days * sign);
  if (result && milliseconds) result = fromMs(result.epochMilliseconds + milliseconds * sign, date.timeZoneId);
  return result;
}

/**
 * Adds time, like `date.add(amount, unit)`. `amount` can also be an object such as `{ days: 1 }`,
 * a string such as `'01:30'`, or a duration. Moment's old order, with the unit first, also works.
 */
export function addTime<D extends Maybe>(date: D, amount: unknown, unit?: string | number | null | void): D {
  return move(date, amount, unit, 1) as D;
}

/** Subtracts time, like `date.subtract(amount, unit)`. */
export function subtractTime<D extends Maybe>(date: D, amount: unknown, unit?: string | number | null | void): D {
  return move(date, amount, unit, -1) as D;
}

const PRIORITY: Record<string, number> = {
  year: 1, weekYear: 1, isoWeekYear: 1, dayOfYear: 4, week: 5, isoWeek: 5, quarter: 7, month: 8, date: 9,
  day: 11, weekday: 11, isoWeekday: 11, hour: 13, minute: 14, second: 15, millisecond: 16,
};

/** Units in the order Moment sets them. */
export const inOrder = (names: string[]): string[] => [...names].sort((a, b) => PRIORITY[a] - PRIORITY[b]);

/** Changes one unit, like `date.set(unit, value)`, or several at once, like `date.set({ hour: 9, minute: 30 })`. */
export function setUnit<D extends Maybe>(date: D, unit: string | object, value?: unknown): D {
  let result: Maybe = date;
  if (typeof unit === 'object') {
    const values = unitValues(unit ?? {});
    for (const name of inOrder(Object.keys(values))) result = setOne(result, name, values[name]);
  } else {
    result = setOne(result, unitName(unit), value);
  }
  return result as D;
}

function setOne(date: Maybe, unit: string | undefined, value: any): Maybe {
  if (!date || value == null) return date;
  const { timeZoneId: zone, year, day } = date;
  const month = date.month - 1;
  const time = clock(date);
  const weekday = date.dayOfWeek % 7;
  switch (unit) {
    case 'month': {
      if (typeof value === 'string') {
        value = /^\d+$/.test(value) ? Number(value) : monthFromName(value);
        if (value === null) return date;
      }
      return toMonth(date, Number(value));
    }
    case 'quarter': return toMonth(date, (value - 1) * 3 + (month % 3));
    case 'day': return moveDays(date, parseWeekday(value) - weekday);
    case 'weekday': return moveDays(date, value - getUnit(date, unit));
    case 'isoWeekday': {
      const to = typeof value === 'string' ? weekdayFromName(value)! % 7 || 7 : Number(value);
      if (Number.isNaN(to)) return weekday ? date : moveDays(date, -7);
      return moveDays(date, (weekday ? to : to - 7) - weekday);
    }
    case 'dayOfYear': return moveDays(date, value - date.dayOfYear);
    case 'week': case 'isoWeek': return moveDays(date, (value - getUnit(date, unit)) * 7);
    case 'weekYear': case 'isoWeekYear': {
      const rule = unit === 'weekYear' ? localeWeek() : ISO_WEEK;
      const week = Math.min(weekOfYear(year, date.dayOfYear, rule).week, weeksInYear(Number(value), rule));
      const to = dayOfYearFromWeek(Number(value), week, unit === 'weekYear' ? getUnit(date, 'weekday') + rule.dow : date.dayOfWeek, rule);
      return fromWallClock(zone, to.year, 0, to.dayOfYear, ...time);
    }
  }
  const number = Number(value);
  if (Number.isNaN(number)) return date;
  switch (unit) {
    case 'year': {
      const to = Math.trunc(number);
      return fromWallClock(zone, to, month, day === 29 && month === 1 && !isLeapYear(number) ? 28 : day, ...time);
    }
    case 'date': return fromWallClock(zone, year, month, number, ...time);
    case 'hour': case 'minute': case 'second': case 'millisecond':
      time[['hour', 'minute', 'second', 'millisecond'].indexOf(unit)] = number;
      return fromPlain(zone, plain(year, month, day, ...time));
    default: return date;
  }
}

function parseWeekday(value: unknown): number {
  if (typeof value !== 'string') return Number(value);
  return Number.isNaN(Number(value)) ? (weekdayFromName(value) ?? 0) : parseInt(value, 10);
}

/** The first moment of a unit: null where Moment gives an invalid date. */
function floor(date: Zoned, unit: string, ahead: 0 | 1): Maybe {
  const { timeZoneId: zone, year, day } = date;
  const month = date.month - 1;
  const at = (y: number, m = 0, d = 1) => fromWallClock(zone, y, m, d);
  const ms = date.epochMilliseconds;
  const step = (size: number, shift = 0) => fromMs(ms - ((((ms + shift) % size) + size) % size) + ahead * size, zone);
  switch (unit) {
    case 'year': return at(year + ahead);
    case 'quarter': return at(year, month - (month % 3) + 3 * ahead);
    case 'month': return at(year, month + ahead);
    case 'week': return at(year, month, day - getUnit(date, 'weekday') + 7 * ahead);
    case 'isoWeek': return at(year, month, day - (date.dayOfWeek - 1) + 7 * ahead);
    case 'day': case 'date': return at(year, month, day + ahead);
    case 'hour': return step(36e5, offsetOf(date) * 6e4);
    case 'minute': return step(6e4);
    case 'second': return step(1e3);
    default: return null;
  }
}

/** The start of the year, month, week, day or other unit a date is in, like `date.startOf(unit)`. */
export function startOf<D extends Maybe>(date: D, unit?: string | null | void): D {
  const name = unitName(unit);
  if (!date || !name || name === 'millisecond') return date;
  return floor(date, name, 0) as D;
}

/** The last millisecond of the year, month, week, day or other unit a date is in, like `date.endOf(unit)`. */
export function endOf<D extends Maybe>(date: D, unit?: string | null | void): D {
  const name = unitName(unit);
  if (!date || !name || name === 'millisecond') return date;
  const next = floor(date, name, 1);
  return (next && fromMs(next.epochMilliseconds - 1, date.timeZoneId)) as D;
}

/** The same instant shown in another time zone. `'utc'` and `'local'` work like Moment's `utc()` and `local()`. */
export function inZone<D extends Maybe>(date: D, zone: string): D {
  return (date && date.withTimeZone(zone === 'local' ? systemZone() : zoneId(zone)!)) as D;
}

/** Shows a date in a time zone, like `date.tz(name, keepLocalTime)` of moment-timezone. Unknown zones change nothing. */
export function toTimeZone<D extends Maybe>(date: D, zone: string | null | undefined, keepLocalTime = false): D {
  if (!date || !isZone(zone)) return date;
  const id = zoneId(zone)!;
  return (keepLocalTime ? date.toPlainDateTime().toZonedDateTime(id) : date.withTimeZone(id)) as D;
}

/** Shows a date at a fixed offset, in minutes, or hours if below 16. Like `date.utcOffset(offset, keepLocalTime)`. */
export function atOffset<D extends Maybe>(date: D, offset: number | string | null | undefined, keepLocalTime = false): D {
  if (!date || offset == null) return date;
  const minutes = typeof offset === 'string' ? offsetFromText(offset) : Math.abs(offset) < 16 ? offset * 60 : offset;
  if (minutes === null || Number.isNaN(minutes)) return date;
  const zone = minutes === 0 ? UTC : offsetZone(minutes);
  return (keepLocalTime ? date.toPlainDateTime().toZonedDateTime(zone) : date.withTimeZone(zone)) as D;
}

// ---- Comparing ----

const msOf = (date: Maybe) => date?.epochMilliseconds ?? NaN;
// Moment reads anything that isn't a date object the way moment(value) does.
const other = (value: unknown) => msOf(toZoned(value));

/** Whether `date` is before anything `toZoned` can read, like `date.isBefore(value, unit)`. False for invalid dates. */
export function isBefore(date: Maybe, value?: unknown, unit?: string | null | void): boolean {
  return msOf(endOf(date, unit ?? undefined)) < other(value);
}

export function isAfter(date: Maybe, value?: unknown, unit?: string | null | void): boolean {
  return msOf(startOf(date, unit ?? undefined)) > other(value);
}

export function isSame(date: Maybe, value?: unknown, unit?: string | null | void): boolean {
  const ms = other(value);
  return msOf(startOf(date, unit ?? undefined)) <= ms && ms <= msOf(endOf(date, unit ?? undefined));
}

export function isSameOrBefore(date: Maybe, value?: unknown, unit?: string | null | void): boolean {
  return isSame(date, value, unit) || isBefore(date, value, unit);
}

export function isSameOrAfter(date: Maybe, value?: unknown, unit?: string | null | void): boolean {
  return isSame(date, value, unit) || isAfter(date, value, unit);
}

/** `bounds` says whether the ends count: `()` by default, `[]`, `[)` or `(]`. */
export function isBetween(date: Maybe, from: unknown, to: unknown, unit?: string | null | void, bounds = '()'): boolean {
  const [start, end] = [toZoned(from), toZoned(to)];
  if (!date || !start || !end) return false;
  return (
    (bounds[0] === '(' ? isAfter(date, start, unit) : !isBefore(date, start, unit)) &&
    (bounds[1] === ')' ? isBefore(date, end, unit) : !isAfter(date, end, unit))
  );
}

function monthDiff(a: Zoned, b: Zoned): number {
  if (a.day < b.day) return -monthDiff(b, a);
  const whole = (b.year - a.year) * 12 + (b.month - a.month);
  const anchor = msOf(addMonths(a, whole));
  const rest = msOf(b) - anchor;
  const next = msOf(addMonths(a, rest < 0 ? whole - 1 : whole + 1));
  return -(whole + rest / Math.abs(next - anchor)) || 0;
}

/** The time from `value` to `date` in a unit, like `date.diff(value, unit, precise)`. Whole units unless `precise`. */
export function diff(date: Maybe, value?: unknown, unit?: string | null | void, precise = false): number {
  const from = date && toZoned(value)?.withTimeZone(date.timeZoneId);
  if (!from) return NaN;
  const ms = msOf(date) - msOf(from);
  const wallClock = ms - (offsetOf(from) - offsetOf(date)) * 6e4;
  let result: number;
  switch (unitName(unit)) {
    case 'year': result = monthDiff(date, from) / 12; break;
    case 'quarter': result = monthDiff(date, from) / 3; break;
    case 'month': result = monthDiff(date, from); break;
    case 'week': result = wallClock / 6048e5; break;
    case 'day': result = wallClock / 864e5; break;
    case 'hour': result = ms / 36e5; break;
    case 'minute': result = ms / 6e4; break;
    case 'second': result = ms / 1e3; break;
    default: result = ms;
  }
  return precise ? result : truncate(result);
}

/**
 * The earliest of some dates, like `moment.min()`. Null if one is null, and now if there are none.
 * It also takes an array, which can hold Moment objects. Anything in it that isn't a date is skipped.
 */
export const earliest = (...dates: Maybe[] | [readonly unknown[]]): Maybe => extreme(dates, -1);
/** The latest of some dates, like `moment.max()`. See `earliest`. */
export const latest = (...dates: Maybe[] | [readonly unknown[]]): Maybe => extreme(dates, 1);

function extreme(dates: unknown[], sign: 1 | -1): Maybe {
  let all = dates as Maybe[];
  if (dates.length === 1) {
    const list: unknown[] = Array.isArray(dates[0]) ? dates[0] : dates;
    all = list.filter((d) => isZoned(d) || isMomentLike(d)).map((d) => toZoned(d));
    if (list.length > 0 && all.length === 0) return null;
  }
  if (all.length === 0) return toZoned();
  return all.reduce((best, date) => (best && (!date || (msOf(date) - msOf(best)) * sign > 0) ? date : best));
}
