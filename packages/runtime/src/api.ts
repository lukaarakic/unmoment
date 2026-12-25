import { Clock, fromZoned, toTemporal } from './clock.js';
import type { MomentDuration } from './duration.js';
import * as format from './format.js';
import { isZoned, isMomentLike, open, readValue, toZoned } from './read.js';
import type { Zoned } from './temporal.js';
import * as units from './units.js';

/**
 * What converted code calls. A date can be a Temporal date or anything else `toZoned` reads, so that no Temporal
 * date has to be made only to be read again. `null` stands for what Moment calls an invalid date.
 */

type Maybe = Zoned | null;
type Unit = string | null | void;

/** Runs a change. A Temporal date it doesn't change is given back as it is. */
function change(date: unknown, run: (clock: Clock) => Clock | null): any {
  if (date === null) return null;
  const zoned = isZoned(date) ? date : null;
  const from = zoned ? fromZoned(zoned) : open(date);
  const to = from && run(from);
  return zoned && to === from ? zoned : toTemporal(to);
}

// ---- Reading ----

/** One unit of a date, like `date.get(unit)`: months count from 0 and weekdays from Sunday as 0. NaN for null. */
export const getUnit = (date: unknown, unit: string): number => units.getUnit(open(date), unit);

// ---- Changing ----

/**
 * Adds time, like `date.add(amount, unit)`. `amount` can also be an object such as `{ days: 1 }`,
 * a string such as `'01:30'`, or a duration. Moment's old order, with the unit first, also works.
 */
export function addTime<D extends Maybe>(date: D, amount: unknown, unit?: string | number | null | void): D;
export function addTime(date: unknown, amount: unknown, unit?: string | number | null | void): Maybe;
export function addTime(date: unknown, amount: unknown, unit?: string | number | null | void): Maybe {
  return change(date, (clock) => units.addTime(clock, amount, unit));
}

/** Subtracts time, like `date.subtract(amount, unit)`. */
export function subtractTime<D extends Maybe>(date: D, amount: unknown, unit?: string | number | null | void): D;
export function subtractTime(date: unknown, amount: unknown, unit?: string | number | null | void): Maybe;
export function subtractTime(date: unknown, amount: unknown, unit?: string | number | null | void): Maybe {
  return change(date, (clock) => units.subtractTime(clock, amount, unit));
}

/** Changes one unit, like `date.set(unit, value)`, or several at once, like `date.set({ hour: 9, minute: 30 })`. */
export function setUnit<D extends Maybe>(date: D, unit: string | object, value?: unknown): D;
export function setUnit(date: unknown, unit: string | object, value?: unknown): Maybe;
export function setUnit(date: unknown, unit: string | object, value?: unknown): Maybe {
  return change(date, (clock) => units.setUnit(clock, unit, value));
}

/** The start of the year, month, week, day or other unit a date is in, like `date.startOf(unit)`. */
export function startOf<D extends Maybe>(date: D, unit?: Unit): D;
export function startOf(date: unknown, unit?: Unit): Maybe;
export function startOf(date: unknown, unit?: Unit): Maybe {
  return change(date, (clock) => units.startOf(clock, unit));
}

/** The last millisecond of the year, month, week, day or other unit a date is in, like `date.endOf(unit)`. */
export function endOf<D extends Maybe>(date: D, unit?: Unit): D;
export function endOf(date: unknown, unit?: Unit): Maybe;
export function endOf(date: unknown, unit?: Unit): Maybe {
  return change(date, (clock) => units.endOf(clock, unit));
}

/** The same instant shown in another time zone. `'utc'` and `'local'` work like Moment's `utc()` and `local()`. */
export function inZone<D extends Maybe>(date: D, zone: string): D;
export function inZone(date: unknown, zone: string): Maybe;
export function inZone(date: unknown, zone: string): Maybe {
  return change(date, (clock) => units.inZone(clock, zone));
}

/** Shows a date in a time zone, like `date.tz(name, keepLocalTime)` of moment-timezone. Unknown zones change nothing. */
export function toTimeZone<D extends Maybe>(date: D, zone: string | null | undefined, keepLocalTime?: boolean): D;
export function toTimeZone(date: unknown, zone: string | null | undefined, keepLocalTime?: boolean): Maybe;
export function toTimeZone(date: unknown, zone: string | null | undefined, keepLocalTime = false): Maybe {
  return change(date, (clock) => units.toTimeZone(clock, zone, keepLocalTime));
}

/** Shows a date at a fixed offset, in minutes, or hours if below 16. Like `date.utcOffset(offset, keepLocalTime)`. */
export function atOffset<D extends Maybe>(date: D, offset: number | string | null | undefined, keepLocalTime?: boolean): D;
export function atOffset(date: unknown, offset: number | string | null | undefined, keepLocalTime?: boolean): Maybe;
export function atOffset(date: unknown, offset: number | string | null | undefined, keepLocalTime = false): Maybe {
  return change(date, (clock) => units.atOffset(clock, offset, keepLocalTime));
}

// ---- Comparing ----

/** Milliseconds since 1970 of any value `toZoned` reads, or NaN, like `moment(value).valueOf()`. */
export const toMs = (input?: unknown): number => (isZoned(input) ? input.epochMilliseconds : readMs(input));

/** Date drops fractions and refuses anything beyond its range, as Moment does. */
const readMs = (input: unknown): number => new Date(readValue(input).ms).getTime();

/** Like `moment(value).toDate()`: a new Date, which is an Invalid Date where Moment's would be. */
export const toDate = (input?: unknown): Date => new Date(toMs(input));

/**
 * Like `moment(value).toISOString()`. It gives null for an invalid date.
 * Moment's types don't say so either, and converted code has to keep compiling.
 */
export function toISOString(input?: unknown): string {
  const date = toDate(input);
  return Number.isNaN(date.getTime()) ? (null as unknown as string) : date.toISOString();
}

/** Whether `date` is before anything `toZoned` can read, like `date.isBefore(value, unit)`. False for invalid dates. */
export const isBefore = (date: unknown, value?: unknown, unit?: Unit): boolean =>
  unit ? units.isBefore(open(date), toMs(value), unit) : toMs(date) < toMs(value);

export const isAfter = (date: unknown, value?: unknown, unit?: Unit): boolean =>
  unit ? units.isAfter(open(date), toMs(value), unit) : toMs(date) > toMs(value);

export const isSame = (date: unknown, value?: unknown, unit?: Unit): boolean =>
  unit ? units.isSame(open(date), toMs(value), unit) : toMs(date) === toMs(value);

export function isSameOrBefore(date: unknown, value?: unknown, unit?: Unit): boolean {
  const [clock, ms] = [open(date), toMs(value)];
  return units.isSame(clock, ms, unit) || units.isBefore(clock, ms, unit);
}

export function isSameOrAfter(date: unknown, value?: unknown, unit?: Unit): boolean {
  const [clock, ms] = [open(date), toMs(value)];
  return units.isSame(clock, ms, unit) || units.isAfter(clock, ms, unit);
}

/** `bounds` says whether the ends count: `()` by default, `[]`, `[)` or `(]`. */
export const isBetween = (date: unknown, from: unknown, to: unknown, unit?: Unit, bounds = '()'): boolean =>
  units.isBetween(open(date), toMs(from), toMs(to), unit, bounds);

/** The time from `value` to `date` in a unit, like `date.diff(value, unit, precise)`. Whole units unless `precise`. */
export const diff = (date: unknown, value?: unknown, unit?: Unit, precise = false): number =>
  units.diff(open(date), open(value), unit, precise);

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
  return all.reduce((best, date) => (best && (!date || (date.epochMilliseconds - best.epochMilliseconds) * sign > 0) ? date : best));
}

// ---- Printing ----

/** Prints a date like `date.format(format)`. An invalid date gives `Invalid date`. */
export const formatDate = (date: unknown, pattern?: string | null): string => format.formatDate(open(date), pattern);

/** The distance from another date in words, such as `2 hours ago`, like `date.from(value, withoutSuffix)`. */
export const relativeTo = (date: unknown, value: unknown, withoutSuffix = false): string =>
  format.relativeTo(open(date), open(value), withoutSuffix);

/** The distance from now in words, such as `2 hours ago`, like `date.fromNow(withoutSuffix)`. */
export const fromNow = (date: unknown, withoutSuffix = false): string => relativeTo(date, undefined, withoutSuffix);

/** A date relative to a day, such as `Yesterday at 2:30 PM`, like `date.calendar(value, formats)`. */
export const calendar = (date: unknown, value?: unknown, formats: format.CalendarFormats = {}): string =>
  format.calendar(open(date), open(value || undefined), formats);
