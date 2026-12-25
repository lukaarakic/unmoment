import type { Temporal as T } from 'temporal-spec';
import { settings, shared } from './language.js';
import { daysInMonth } from './weeks.js';

/** A date and time in a time zone. `null` stands for what Moment calls an invalid date. */
export type Zoned = T.ZonedDateTime;

/** Makes these functions use a given Temporal implementation instead of the global one. */
export function useTemporal(implementation: unknown): void {
  shared.temporal = implementation;
}

export function temporal(): typeof T {
  const found = (shared.temporal as typeof T | undefined) ?? (globalThis as { Temporal?: typeof T }).Temporal;
  if (!found) {
    throw new Error(
      "unmoment-runtime needs Temporal, which this environment doesn't have. Install temporal-polyfill and import from 'unmoment-runtime/polyfilled'.",
    );
  }
  return found;
}

/**
 * The computer's own time zone. Asking for its name is slow, so it is asked again only after a second, or when the
 * offsets of some dates show that it is another one.
 */
export function systemZone(): string {
  const now = Date.now();
  if (!system || Math.abs(now - system.at) > 1000 || PROBES.some((probe, i) => probe.getTimezoneOffset() !== system!.offsets[i])) {
    system = { zone: temporal().Now.timeZoneId(), offsets: PROBES.map((probe) => probe.getTimezoneOffset()), at: now };
  }
  return system.zone;
}
let system: { zone: string; offsets: number[]; at: number } | undefined;
const PROBES = [0, 3e11, 8e11, 13e11, 17e11, 1715e9].map((ms) => new Date(ms));

/** The time zone dates are read and shown in, unless `moment.tz.setDefault()` says otherwise. */
export const localZone = (): string => settings.timeZone() || systemZone();

/** Whether a time zone exists. */
export function isZone(name: unknown): name is string {
  if (typeof name !== 'string') return false;
  if (known.has(name)) return known.get(name)!;
  let valid = true;
  try {
    temporal().Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(name);
  } catch {
    valid = false;
  }
  known.set(name, valid);
  return valid;
}
const known = new Map<string, boolean>();

/** The date at these milliseconds since 1970, or null if there is no such date. */
export function fromMs(ms: number, zone: string): Zoned | null {
  // Date drops fractions and refuses anything beyond its range, as Moment does.
  const whole = new Date(ms).getTime();
  if (Number.isNaN(whole)) return null;
  return temporal().Instant.fromEpochMilliseconds(whole).toZonedDateTimeISO(zone);
}

/** A wall-clock time in a zone. `month` counts from 0, and values out of range roll over, as in Date. */
export function fromWallClock(zone: string, year: number, month = 0, day = 1, ...time: number[]): Zoned | null {
  return fromPlain(zone, plain(year, month, day, ...time));
}

export function plain(year: number, month = 0, day = 1, h = 0, m = 0, s = 0, ms = 0): T.PlainDateTime | null {
  if (![year, month, day, h, m, s, ms].every(Number.isFinite)) return null;
  try {
    const { PlainDateTime } = temporal();
    // Nothing rolls over in most dates, and then one step is enough.
    if (inRange(year, month, day, h, m, s, ms)) return new PlainDateTime(year, month + 1, day, h, m, s, ms);
    return new PlainDateTime(year + Math.floor(month / 12), (((month % 12) + 12) % 12) + 1, 1)
      .add({ days: Math.trunc(day) - 1 })
      .add({ hours: Math.trunc(h) })
      .add({ minutes: Math.trunc(m) })
      .add({ seconds: Math.trunc(s) })
      .add({ milliseconds: Math.trunc(ms) });
  } catch {
    return null; // beyond what Temporal can hold
  }
}

/** Whether this is a real date and time, in whole numbers. */
export const inRange = (year: number, month: number, day: number, h: number, m: number, s: number, ms: number): boolean =>
  [year, month, day, h, m, s, ms].every(Number.isInteger) && month >= 0 && month < 12 && day > 0 && (day < 29 || day <= daysInMonth(year, month)) &&
  h >= 0 && h < 24 && m >= 0 && m < 60 && s >= 0 && s < 60 && ms >= 0 && ms < 1000;

export function fromPlain(zone: string, value: T.PlainDateTime | null): Zoned | null {
  try {
    return value && value.toZonedDateTime(zone);
  } catch {
    return null;
  }
}
/** Minutes ahead of UTC. Without seconds, which old dates can have, like Moment. */
export const offsetOf = (date: Zoned): number => Math.trunc(date.offsetNanoseconds / 6e10);

/** The name of a zone that is always this many minutes ahead of UTC, such as `+05:30`. */
export function offsetZone(minutes: number): string {
  const size = Math.abs(minutes);
  return `${minutes < 0 ? '-' : '+'}${pad(Math.trunc(size / 60), 2)}:${pad(size % 60, 2)}`;
}

/**
 * Dates made by `moment.utc()` print `Z` where local dates in a computer set to UTC print `+00:00`.
 * They get the zone `+00:00`, while the computer's own zone is called `UTC`.
 */
export const UTC = '+00:00';

export const isFixedOffset = (date: Zoned): boolean => /^[+-]/.test(date.timeZoneId);

export function pad(value: number, length: number, sign = false): string {
  const digits = String(Math.abs(value)).padStart(length, '0');
  return (value >= 0 ? (sign ? '+' : '') : '-') + digits;
}

/** Rounds towards zero, and never gives -0. */
export const truncate = (value: number): number => Math.trunc(value) || 0;

export function toInt(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? truncate(number) : 0;
}
