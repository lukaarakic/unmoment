import { systemZone, temporal, type Zoned } from './temporal.js';
import { daysInMonth, isLeapYear } from './weeks.js';

/** 400 years, after which the calendar repeats. */
const CYCLE = 146097 * 864e5;

/**
 * A date and time while these functions work on it. Making a Temporal date costs more than most calculations, so one
 * is made only for a result. The parts have the names they have in Temporal.
 */
export class Clock {
  readonly epochMilliseconds: number;
  /** The name of the time zone, or `''` for the computer's own, which plain dates know most about. */
  readonly zone: string;
  /** Milliseconds ahead of UTC. */
  readonly offset: number;
  /** What the clock shows, in milliseconds as if it was UTC. */
  readonly wall: number;
  /** The same as days since 1970 and milliseconds since midnight. */
  private readonly days: number;
  private readonly time: number;
  /** Year, month and day in one number, once something asks for them. */
  private date: number | undefined = undefined;
  /** Whether it was read from a Temporal date, which can't tell if its zone was asked for or is just the computer's. */
  fromTemporal = false;

  constructor(ms: number, zone: string, offset = offsetAt(ms, zone)) {
    this.epochMilliseconds = ms;
    this.zone = zone;
    this.offset = offset;
    this.wall = ms + offset;
    this.days = Math.floor(this.wall / 864e5);
    this.time = this.wall - this.days * 864e5;
  }

  /** The year, 4 bits for the month and 5 for the day. Working these out is several times faster than asking a Date. */
  private packed(): number {
    if (this.date !== undefined) return this.date;
    // Counts from 1 March of the year 0, so that a leap day is the last day of a year.
    const days = this.days + 719468;
    const cycle = Math.floor(days / 146097);
    const day = days - cycle * 146097;
    const year = ((day - ((day / 1460) | 0) + ((day / 36524) | 0) - ((day / 146096) | 0)) / 365) | 0;
    const inYear = day - (365 * year + (year >> 2) - ((year / 100) | 0));
    const march = ((5 * inYear + 2) / 153) | 0;
    const month = march < 10 ? march + 3 : march - 9;
    const inMonth = inYear - (((153 * march + 2) / 5) | 0) + 1;
    return (this.date = ((year + cycle * 400 + (month < 3 ? 1 : 0)) << 9) | (month << 5) | inMonth);
  }

  get year(): number { return this.packed() >> 9; }
  get month(): number { return (this.packed() >> 5) & 15; }
  get day(): number { return this.packed() & 31; }
  get hour(): number { return (this.time / 36e5) | 0; }
  get minute(): number { return ((this.time / 6e4) | 0) % 60; }
  get second(): number { return ((this.time / 1e3) | 0) % 60; }
  get millisecond(): number { return this.time % 1e3; }
  /** From Monday as 1. */
  get dayOfWeek(): number { return (((this.days + 3) % 7) + 7) % 7 + 1; }
  get dayOfYear(): number {
    const { year, month, day } = this;
    return ((275 * month) / 9 | 0) - (month > 2 ? (isLeapYear(year) ? 1 : 2) : 0) + day - 30;
  }
  get daysInMonth(): number { return daysInMonth(this.year, this.month - 1); }
  get inLeapYear(): boolean { return isLeapYear(this.year); }
  get timeZoneId(): string { return this.zone || systemZone(); }
}

/** The last Temporal date made here, as the next function often gets it. */
let last: { date: Zoned; clock: Clock } | undefined;

export function fromZoned(date: Zoned): Clock {
  const clock = last?.date === date ? last.clock : new Clock(date.epochMilliseconds, date.timeZoneId, date.offsetNanoseconds / 1e6);
  clock.fromTemporal = true;
  return clock;
}

export function toTemporal(clock: Clock | null): Zoned | null {
  if (!clock) return null;
  const { epochMilliseconds: ms, timeZoneId: zone } = clock;
  const date = new (temporal().ZonedDateTime)(BigInt(ms) * 1_000_000n, zone);
  // With its name, as the computer's zone could become another one.
  last = { date, clock: clock.zone ? clock : new Clock(ms, zone, clock.offset) };
  return date;
}

/** The date at these milliseconds since 1970, or null if there is no such date. */
export function clockAt(ms: number, zone: string): Clock | null {
  // Date drops fractions and refuses anything beyond its range, as Moment does.
  const whole = new Date(ms).getTime();
  return Number.isNaN(whole) ? null : new Clock(whole, zone);
}

export const inZoneOf = (clock: Clock, zone: string): Clock => (clock.zone === zone ? clock : new Clock(clock.epochMilliseconds, zone));

/** Minutes ahead of UTC. Without seconds, which old dates can have, like Moment. */
export const offsetOf = (clock: Clock): number => Math.trunc(clock.offset / 6e4) || 0;

/** A wall-clock time in a zone. `month` counts from 0, and values out of range roll over, as in Date. */
export function clockFromWall(zone: string, year: number, month = 0, day = 1, h = 0, m = 0, s = 0, ms = 0): Clock | null {
  // Date takes the years 0 to 99 for 1900 to 1999.
  const early = year > -1 && year < 100;
  const wall = Date.UTC(early ? year + 400 : year, month, day, h, m, s, ms) - (early ? CYCLE : 0);
  let time: number;
  if (zone) {
    time = Number.isNaN(wall) ? NaN : msShowing(wall, zone);
  } else {
    // Date takes long to look for the offset, so it only does when the clocks change around that time.
    // They never changed twice within two days since 1973.
    if (wall > RECENT + 864e5) {
      const offset = offsetAt(wall - 864e5, '');
      if (offsetAt(wall + 864e5, '') === offset) return new Clock(wall - offset, zone, offset);
    }
    const date = new Date(early ? year + 400 : year, month, day, h, m, s, ms);
    if (early) date.setFullYear(date.getFullYear() - 400);
    time = date.getTime();
    if (time > RECENT) return new Clock(time, zone, -date.getTimezoneOffset() * 6e4);
  }
  return Number.isNaN(time) ? null : new Clock(time, zone);
}

/** The same wall-clock time in another zone. */
export const keepWall = (clock: Clock, zone: string): Clock | null =>
  clockFromWall(zone, clock.year, clock.month - 1, clock.day, clock.hour, clock.minute, clock.second, clock.millisecond);

// ---- Offsets ----

/** A stretch of time in which a zone keeps the same offset. */
interface Period { since: number; until: number; offset: number }

/** The periods found so far in each zone. */
const periods = new Map<string, Period[]>();

function periodAt(ms: number, zone: string): Period {
  let known = periods.get(zone);
  if (!known) periods.set(zone, (known = []));
  for (const period of known) if (ms >= period.since && ms < period.until) return period;
  const found = findPeriod(ms, zone);
  if (found.until > found.since) known.push(found);
  return found;
}

function findPeriod(ms: number, zone: string): Period {
  const fixed = /^([+-])(\d\d):(\d\d)$/.exec(zone);
  if (fixed) return { since: -Infinity, until: Infinity, offset: (Number(fixed[2]) * 60 + Number(fixed[3])) * (fixed[1] === '-' ? -6e4 : 6e4) || 0 };
  const at = (time: number) => temporal().Instant.fromEpochMilliseconds(time).toZonedDateTimeISO(zone);
  const date = at(ms);
  const offset = date.offsetNanoseconds / 1e6;
  // Older versions of Temporal can't look for the next change.
  if (!date.getTimeZoneTransition || Math.abs(ms) > 8e15) return { since: ms, until: ms, offset };
  return {
    since: at(ms + 1).getTimeZoneTransition('previous')?.epochMilliseconds ?? -Infinity,
    until: date.getTimeZoneTransition('next')?.epochMilliseconds ?? Infinity,
    offset,
  };
}

/** The offsets of a zone up to some time, each with the time it starts. Only the first if this version of Temporal can't tell. */
export function offsetsUntil(zone: string, to: number): { since: number; offset: number }[] {
  let date = temporal().Instant.fromEpochMilliseconds(-8e15).toZonedDateTimeISO(zone);
  const found = [{ since: -Infinity, offset: date.offsetNanoseconds / 1e6 }];
  for (;;) {
    const next = date.getTimeZoneTransition?.('next');
    if (!next || next.epochMilliseconds >= to) return found;
    date = next;
    found.push({ since: date.epochMilliseconds, offset: date.offsetNanoseconds / 1e6 });
  }
}

/** Since then, all offsets are whole minutes, which is all that Date gives. The last one with seconds ended in 1972. */
const RECENT = 1e11;

/** How far a zone is ahead of UTC at some time, in milliseconds. */
function offsetAt(ms: number, zone: string): number {
  if (zone) return periodAt(ms, zone).offset;
  const date = new Date(ms);
  if (ms > RECENT) return -date.getTimezoneOffset() * 6e4;
  const day = new Date(0).setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
  return day + date.getHours() * 36e5 + date.getMinutes() * 6e4 + date.getSeconds() * 1e3 + date.getMilliseconds() - ms;
}

/** When a zone shows a wall-clock time. The first of two, and later if the clock skips it, as Date and Temporal do. */
function msShowing(wall: number, zone: string): number {
  const before = periodAt(wall - 864e5, zone);
  const after = periodAt(wall + 864e5, zone);
  if (before === after) return wall - before.offset;
  if (before.until !== after.since) {
    const date = new Date(wall);
    const plain = temporal().PlainDateTime.from(date.toISOString().slice(0, -1));
    return plain.toZonedDateTime(zone).epochMilliseconds;
  }
  const first = wall - before.offset;
  const second = wall - after.offset;
  return first < before.until || second < after.since ? first : second;
}
