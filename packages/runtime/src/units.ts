import { readDuration, simpleDuration } from './duration.js';
import { unitName, unitValues } from './names.js';
import { monthFromName, offsetFromText, weekdayFromName } from './parse.js';
import { clockAt, clockFromWall, inZoneOf, keepWall, offsetOf, type Clock } from './clock.js';
import { UTC, isZone, offsetZone, truncate, zoneId } from './temporal.js';
import { ISO_WEEK, dayOfYearFromWeek, daysInMonth, isLeapYear, localeWeek, weekOfYear, weeksInYear } from './weeks.js';

/** These work on a `Clock`, and `api.ts` lets them take and give Temporal dates. */
type Maybe = Clock | null;

const clock = (d: Clock): [number, number, number, number] => [d.hour, d.minute, d.second, d.millisecond];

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

const moveDays = (date: Clock, days: number): Maybe => {
  const by = Math.sign(days) * Math.round(Math.abs(days));
  if (!by) return date;
  return clockFromWall(date.zone, date.year, date.month - 1, date.day + by, ...clock(date));
};

/** Moves to a month, counted from January of this year as 0. The day is moved back if the month is shorter. */
function toMonth(date: Clock, month: number): Maybe {
  const whole = Math.trunc(month);
  const day = date.day < 29 ? date.day : Math.min(date.day, daysInMonth(date.year, whole));
  return clockFromWall(date.zone, date.year, whole, day, ...clock(date));
}

export const addMonths = (date: Clock, months: number): Maybe =>
  months ? toMonth(date, date.month - 1 + months) : date;

function move(date: Maybe, amount: unknown, unit: unknown, sign: 1 | -1): Maybe {
  if (!date) return null;
  // Moment also takes the two the other way round.
  if (unit !== undefined && unit !== null && !Number.isNaN(Number(unit))) [amount, unit] = [unit, amount];
  const { months, days, milliseconds } = (typeof amount === 'number' && simpleDuration(amount, unitName(unit))) || readDuration(amount, unit as string);
  let result: Maybe = date;
  const wholeMonths = Math.sign(months) * Math.round(Math.abs(months));
  if (wholeMonths) result = addMonths(result, wholeMonths * sign);
  if (result && days) result = moveDays(result, days * sign);
  if (result && milliseconds) result = clockAt(result.epochMilliseconds + milliseconds * sign, date.zone);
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
  const { zone, year, day } = date;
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
      return clockFromWall(zone, to.year, 0, to.dayOfYear, ...time);
    }
  }
  const number = Number(value);
  if (Number.isNaN(number)) return date;
  switch (unit) {
    case 'year': {
      const to = Math.trunc(number);
      return clockFromWall(zone, to, month, day === 29 && month === 1 && !isLeapYear(number) ? 28 : day, ...time);
    }
    case 'date': return clockFromWall(zone, year, month, number, ...time);
    case 'hour': case 'minute': case 'second': case 'millisecond':
      time[['hour', 'minute', 'second', 'millisecond'].indexOf(unit)] = number;
      return clockFromWall(zone, year, month, day, ...time);
    default: return date;
  }
}

function parseWeekday(value: unknown): number {
  if (typeof value !== 'string') return Number(value);
  return Number.isNaN(Number(value)) ? (weekdayFromName(value) ?? 0) : parseInt(value, 10);
}

/** The first moment of a unit: null where Moment gives an invalid date. */
function floor(date: Clock, unit: string, ahead: 0 | 1): Maybe {
  const { zone, year, day } = date;
  const month = date.month - 1;
  const at = (y: number, m = 0, d = 1) => clockFromWall(zone, y, m, d);
  const ms = date.epochMilliseconds;
  const step = (size: number, shift = 0) => clockAt(ms - ((((ms + shift) % size) + size) % size) + ahead * size, zone);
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
  return (next && clockAt(next.epochMilliseconds - 1, date.zone)) as D;
}

/** The same instant shown in another time zone. `'utc'` and `'local'` work like Moment's `utc()` and `local()`. */
export function inZone<D extends Maybe>(date: D, zone: string): D {
  return (date && inZoneOf(date, zone === 'local' ? '' : zoneId(zone)!)) as D;
}

/** Shows a date in a time zone, like `date.tz(name, keepLocalTime)` of moment-timezone. Unknown zones change nothing. */
export function toTimeZone<D extends Maybe>(date: D, zone: string | null | undefined, keepLocalTime = false): D {
  if (!date || !isZone(zone)) return date;
  const id = zoneId(zone)!;
  return (keepLocalTime ? keepWall(date, id) : inZoneOf(date, id)) as D;
}

/** Shows a date at a fixed offset, in minutes, or hours if below 16. Like `date.utcOffset(offset, keepLocalTime)`. */
export function atOffset<D extends Maybe>(date: D, offset: number | string | null | undefined, keepLocalTime = false): D {
  if (!date || offset == null) return date;
  const minutes = typeof offset === 'string' ? offsetFromText(offset) : Math.abs(offset) < 16 ? offset * 60 : offset;
  if (minutes === null || Number.isNaN(minutes)) return date;
  const zone = minutes === 0 ? UTC : offsetZone(minutes);
  return (keepLocalTime ? keepWall(date, zone) : inZoneOf(date, zone)) as D;
}

// ---- Comparing ----

const msOf = (date: Maybe) => date?.epochMilliseconds ?? NaN;

/** More than any of these can last. Times further apart are never in the same one, which saves looking for its ends. */
const LONGEST: Record<string, number> = {
  second: 1e3, minute: 6e4, hour: 72e5, day: 3 * 864e5, date: 3 * 864e5, week: 9 * 864e5, isoWeek: 9 * 864e5, month: 33 * 864e5, quarter: 94 * 864e5, year: 368 * 864e5,
};
const farApart = (difference: number, unit: string | null | void) => Math.abs(difference) > (LONGEST[unitName(unit) as string] ?? NaN);

export function isBefore(date: Maybe, ms: number, unit?: string | null | void): boolean {
  const own = msOf(date);
  if (!unit || own >= ms || farApart(ms - own, unit)) return own < ms;
  return msOf(endOf(date, unit)) < ms;
}
export function isAfter(date: Maybe, ms: number, unit?: string | null | void): boolean {
  const own = msOf(date);
  if (!unit || own <= ms || farApart(ms - own, unit)) return own > ms;
  return msOf(startOf(date, unit)) > ms;
}
export function isSame(date: Maybe, ms: number, unit?: string | null | void): boolean {
  const own = msOf(date);
  if (!unit) return own === ms;
  if (farApart(ms - own, unit)) return false;
  return own > ms ? msOf(startOf(date, unit)) <= ms : ms <= msOf(endOf(date, unit));
}

export function isBetween(date: Maybe, start: number, end: number, unit?: string | null | void, bounds = '()'): boolean {
  if (!date || Number.isNaN(start) || Number.isNaN(end)) return false;
  return (
    (bounds[0] === '(' ? isAfter(date, start, unit) : !isBefore(date, start, unit)) &&
    (bounds[1] === ')' ? isBefore(date, end, unit) : !isAfter(date, end, unit))
  );
}

function monthDiff(a: Clock, b: Clock): number {
  if (a.day < b.day) return -monthDiff(b, a);
  const whole = (b.year - a.year) * 12 + (b.month - a.month);
  const anchor = msOf(addMonths(a, whole));
  const rest = msOf(b) - anchor;
  const next = msOf(addMonths(a, rest < 0 ? whole - 1 : whole + 1));
  return -(whole + rest / Math.abs(next - anchor)) || 0;
}

/** The time from `value` to `date` in a unit. Whole units unless `precise`. */
export function diff(date: Maybe, value: Maybe, unit?: string | null | void, precise = false): number {
  if (!date || !value) return NaN;
  const from = inZoneOf(value, date.zone);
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
