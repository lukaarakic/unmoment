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

/** The time zone dates are read and shown in: the one from `moment.tz.setDefault()`, or `''` for the computer's own. */
export const localZone = (): string => settings.timeZone() || '';

/** Whether a time zone exists. */
export function isZone(name: unknown): name is string {
  if (typeof name !== 'string') return false;
  if (known.has(name)) return known.get(name)!;
  let valid = true;
  try {
    new (temporal().ZonedDateTime)(0n, name);
  } catch {
    valid = false;
  }
  known.set(name, valid);
  return valid;
}
const known = new Map<string, boolean>();

/** Whether this is a real date and time, in whole numbers. */
export const inRange = (year: number, month: number, day: number, h: number, m: number, s: number, ms: number): boolean =>
  month >= 0 && month < 12 && day > 0 && (day < 29 || day <= daysInMonth(year, month)) &&
  h >= 0 && h < 24 && m >= 0 && m < 60 && s >= 0 && s < 60 && ms >= 0 && ms < 1000;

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

/** Moment shows a date in UTC if it doesn't know the time zone. */
export function zoneId(zone: string | undefined): string | undefined {
  if (zone === undefined) return undefined;
  let id = ids.get(zone);
  if (!id) ids.set(zone, (id = !isZone(zone) || /^(etc\/)?(utc|gmt|uct|zulu)$/i.test(zone) ? UTC : zone));
  return id;
}
const ids = new Map<string, string>();

const TWO_DIGITS = Array.from({ length: 100 }, (_, i) => String(i).padStart(2, '0'));

export function pad(value: number, length: number, sign = false): string {
  if (!sign && length === 2 && value >= 0 && value < 100) return TWO_DIGITS[value];
  if (!sign && length === 4 && value >= 1000) return String(value);
  const digits = String(Math.abs(value)).padStart(length, '0');
  return (value >= 0 ? (sign ? '+' : '') : '-') + digits;
}

/** Rounds towards zero, and never gives -0. */
export const truncate = (value: number): number => Math.trunc(value) || 0;

export function toInt(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? truncate(number) : 0;
}
