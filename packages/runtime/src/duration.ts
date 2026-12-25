import { language, settings } from './language.js';
import { unitName, unitValues } from './names.js';
import { inZoneOf, type Clock } from './clock.js';
import { open } from './read.js';
import { toInt, truncate } from './temporal.js';
import { addMonths } from './units.js';

/** A length of time as Moment keeps it: months and days don't have a fixed length, so they stay apart. */
export interface MomentDuration {
  readonly months: number;
  readonly days: number;
  readonly milliseconds: number;
}

const HMS = /^(-|\+)?(?:(\d*)[. ])?(\d+):(\d+)(?::(\d+)(\.\d*)?)?$/;
const ISO =
  /^(-|\+)?P(?:([-+]?[0-9,.]*)Y)?(?:([-+]?[0-9,.]*)M)?(?:([-+]?[0-9,.]*)W)?(?:([-+]?[0-9,.]*)D)?(?:T(?:([-+]?[0-9,.]*)H)?(?:([-+]?[0-9,.]*)M)?(?:([-+]?[0-9,.]*)S)?)?$/;
const INVALID: MomentDuration = Object.freeze({ months: NaN, days: NaN, milliseconds: NaN });
const ORDER = ['year', 'quarter', 'month', 'week', 'day', 'hour', 'minute', 'second', 'millisecond'];

const isOurs = (value: any): value is MomentDuration & { [OURS]: true } => value?.[OURS] === true;
const OURS = Symbol.for('unmoment.duration');

function make(months: number, days: number, milliseconds: number): MomentDuration {
  return Object.freeze(Object.defineProperty({ months, days, milliseconds }, OURS, { value: true }));
}

/** Reads a length of time the way `moment.duration(value, unit)` does. */
export function toDuration(input?: unknown, unit?: string): MomentDuration {
  const { valid, ...parts } = readDuration(input, unit);
  return valid ? make(parts.months, parts.days, parts.milliseconds) : INVALID;
}

/** A number of one unit, without going through everything a duration can be. */
export function simpleDuration(amount: number, unit: string | undefined): MomentDuration | null {
  const value = amount || 0;
  switch (unit) {
    case 'year': return { months: value * 12, days: 0, milliseconds: 0 };
    case 'month': return { months: value, days: 0, milliseconds: 0 };
    case 'week': return { months: 0, days: value * 7, milliseconds: 0 };
    case 'day': return { months: 0, days: value, milliseconds: 0 };
    case 'hour': return { months: 0, days: 0, milliseconds: value * 1e3 * 60 * 60 }; // in the order Moment multiplies
    case 'minute': return { months: 0, days: 0, milliseconds: value * 6e4 };
    case 'second': return { months: 0, days: 0, milliseconds: value * 1e3 };
    case 'millisecond': return { months: 0, days: 0, milliseconds: value };
    default: return null;
  }
}

/** Moment still adds what it could read of an invalid duration, so this gives the parts either way. */
export function readDuration(input?: unknown, unit?: string): MomentDuration & { valid: boolean } {
  const value = input as any;
  if (isOurs(value)) return { ...value, valid: true };
  // A duration made by Moment itself.
  if (value && typeof value === 'object' && '_milliseconds' in value && '_months' in value) {
    return { months: value._months, days: value._days, milliseconds: value._milliseconds, valid: value.isValid?.() !== false };
  }
  let parts: Record<string, any> = {};
  let found: RegExpExecArray | null;
  if (typeof value === 'number' || !Number.isNaN(Number(value))) {
    parts = { [unit || 'ms']: Number(value) };
  } else if ((found = HMS.exec(value))) {
    const sign = found[1] === '-' ? -1 : 1;
    const [d, h, m, s] = found.slice(2, 6).map((n) => toInt(n) * sign);
    parts = { d, h, m, s, ms: toInt(Math.round(Number(found[6] ?? 0) * 1000)) * sign };
  } else if ((found = ISO.exec(value))) {
    const sign = found[1] === '-' ? -1 : 1;
    const [y, M, w, d, h, m, s] = found.slice(2).map((n) => ((n && parseFloat(n.replace(',', '.'))) || 0) * sign);
    parts = { y, M, w, d, h, m, s };
  } else if (value && typeof value === 'object') {
    if ('from' in value || 'to' in value) return { ...between(open(value.from), open(value.to)), valid: true };
    parts = value;
  }

  const v = unitValues(parts);
  let valid = Object.keys(v).every((name) => ORDER.includes(name));
  let fractional = false;
  for (const name of ORDER) {
    if (v[name] != null && Number.isNaN(Number(v[name]))) valid = false;
    if (!v[name]) continue;
    if (fractional) valid = false; // only the smallest unit can have a fraction
    fractional ||= parseFloat(v[name]) !== toInt(v[name]);
  }
  return {
    months: Number(v.month || 0) + (v.quarter || 0) * 3 + (v.year || 0) * 12,
    days: Number(v.day || 0) + (v.week || v.isoWeek || 0) * 7,
    milliseconds: Number(v.millisecond || 0) + (v.second || 0) * 1e3 + (v.minute || 0) * 6e4 + (v.hour || 0) * 1e3 * 60 * 60,
    valid,
  };
}

/** What has to be added to `from` to get to `to`, in whole months and the rest in milliseconds. */
export function between(from: Clock | null, to: Clock | null): MomentDuration {
  if (!from || !to) return { months: 0, days: 0, milliseconds: 0 };
  const end = inZoneOf(to, from.zone);
  if (from.epochMilliseconds < end.epochMilliseconds) return positive(from, end);
  const { months, milliseconds } = positive(end, from);
  return { months: -months, days: 0, milliseconds: -milliseconds };
}

function positive(from: Clock, to: Clock): MomentDuration {
  let months = to.month - from.month + (to.year - from.year) * 12;
  let reached = addMonths(from, months)!;
  if (reached.epochMilliseconds > to.epochMilliseconds) reached = addMonths(from, --months)!;
  return { months, days: 0, milliseconds: to.epochMilliseconds - reached.epochMilliseconds };
}

// 400 years are 4800 months and 146097 days.
const toMonths = (days: number) => (days * 4800) / 146097;
const toDays = (months: number) => (months * 146097) / 4800;

/** The whole length in one unit, like `duration.as(unit)` and `duration.asHours()`. */
export function durationAs(duration: MomentDuration, unit: string): number {
  const { months, milliseconds } = duration;
  const name = unitName(unit);
  const divide = { month: 1, quarter: 3, year: 12 }[name as string];
  if (divide) return (months + toMonths(duration.days + milliseconds / 864e5)) / divide;
  const days = duration.days + Math.round(toDays(months));
  switch (name) {
    case 'week': return days / 7 + milliseconds / 6048e5;
    case 'day': return days + milliseconds / 864e5;
    case 'hour': return days * 24 + milliseconds / 36e5;
    case 'minute': return days * 1440 + milliseconds / 6e4;
    case 'second': return days * 86400 + milliseconds / 1000;
    case 'millisecond': return Math.floor(days * 864e5) + milliseconds;
    default: throw new Error(`Unknown unit ${unit}`);
  }
}

const awayFromZero = (value: number) => (value < 0 ? Math.floor(value) : Math.ceil(value));

/** A length written out in years, months, days and so on. */
export function durationParts(duration: MomentDuration) {
  let { months, days, milliseconds } = duration;
  if (!(months >= 0 && days >= 0 && milliseconds >= 0) && !(months <= 0 && days <= 0 && milliseconds <= 0)) {
    milliseconds += awayFromZero(toDays(months) + days) * 864e5;
    days = 0;
    months = 0;
  }
  const seconds = truncate(milliseconds / 1000);
  const minutes = truncate(seconds / 60);
  const hours = truncate(minutes / 60);
  days += truncate(hours / 24);
  const fromDays = truncate(toMonths(days));
  months += fromDays;
  days -= awayFromZero(toDays(fromDays));
  return {
    milliseconds: milliseconds % 1000, seconds: seconds % 60, minutes: minutes % 60, hours: hours % 24,
    days, months: months % 12, years: truncate(months / 12),
  };
}

/** One part of a length written out in years, months, days and so on, like `duration.get(unit)` and `duration.hours()`. */
export function durationPart(duration: MomentDuration, unit: string): number {
  if (Number.isNaN(duration.milliseconds)) return NaN;
  const parts = durationParts(duration);
  const name = unitName(unit);
  return name === 'week' ? truncate(parts.days / 7) : (parts[`${name}s` as keyof typeof parts] ?? NaN);
}

/** Words for a length of time, such as `2 hours`, or `in 2 hours` with `suffix`. Like `duration.humanize(suffix)`. */
export function humanize(duration: MomentDuration, suffix = false): string {
  const current = language();
  if (Number.isNaN(duration.milliseconds)) return current.invalidDate();
  const size = { months: Math.abs(duration.months), days: Math.abs(duration.days), milliseconds: Math.abs(duration.milliseconds) };
  const as = (unit: string) => settings.round(durationAs(size, unit));
  const under = (value: number, unit: string) => value < (settings.threshold(unit) ?? 0);
  const pick = (): [string, number] => {
    let count = as('s');
    if (count <= (settings.threshold('ss') ?? 0)) return ['s', count];
    if (under(count, 's')) return ['ss', count];
    for (const name of settings.threshold('w') === null ? ['m', 'h', 'd', 'M'] : ['m', 'h', 'd', 'w', 'M']) {
      count = as(name);
      if (count <= 1) return [name, 1];
      if (under(count, name)) return [name + name, count];
    }
    count = as('y');
    return count <= 1 ? ['y', 1] : ['yy', count];
  };
  const [unit, value] = pick();
  const difference = durationAs(duration, 'ms');
  let words = current.relativeTime(value || 1, !suffix, unit, difference > 0);
  if (suffix) words = current.pastFuture(difference, words);
  return current.postformat(words);
}

