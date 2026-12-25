import { commonDate, commonFormat, newFlags, offsetFromText, parseArray, parseFormat, parseObject, parseText, type ISO_8601, type RFC_2822, type Parsed, type Reader } from './parse.js';
import { language, settings } from './language.js';
import { clockAt, clockFromWall, fromZoned, keepWall, toTemporal, type Clock } from './clock.js';
import { UTC, localZone, offsetZone, zoneId, type Zoned } from './temporal.js';

export type Format = string | typeof ISO_8601 | typeof RFC_2822;

const tagOf = (value: unknown): string => Object.prototype.toString.call(value).slice(8, -1);
export const isZoned = (value: unknown): value is Zoned =>
  typeof value === 'object' && value !== null && (value as any)[Symbol.toStringTag] === 'Temporal.ZonedDateTime';

/** A Moment object, or one from moment-timezone. Code that isn't converted yet still makes these. */
export interface MomentLike {
  _isAMomentObject: true;
  _isUTC?: boolean;
  _z?: { name: string } | null;
  isValid(): boolean;
  valueOf(): number;
  utcOffset(): number;
}
export const isMomentLike = (value: any): value is MomentLike => value != null && value._isAMomentObject === true;

class ZoneReader implements Reader {
  readonly utc: boolean;
  readonly dateInUtc: boolean;
  /** Moment takes the time once, also when it tries several formats. */
  private sampled: number | undefined;

  constructor(private readonly zone: string | undefined, readonly strict: boolean) {
    this.utc = zone === UTC;
    this.dateInUtc = zone !== undefined;
  }
  today(utc: boolean): number[] {
    const now = new Date((this.sampled ??= settings.now()));
    if (utc) return [now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()];
    const date = clockAt(this.sampled, this.utc ? '' : (this.zone ?? ''))!;
    return [date.year, date.month - 1, date.day];
  }
  toMs(parts: number[], utc: boolean): number {
    const zone = utc ? UTC : (this.zone ?? localZone());
    return clockFromWall(zone, parts[0], parts[1], parts[2], parts[3], parts[4], parts[5], parts[6])?.epochMilliseconds ?? NaN;
  }
}

/**
 * Reads anything Moment does. `zone` is where dates without an offset are, and in the result the zone the value brings
 * itself, with `''` for the computer's own. With `flags`, it also says what was wrong with a text.
 */
export function readValue(input: unknown, zone?: string, formats?: Format | Format[], strict = false, flags = false): Parsed & { zone?: string } {
  if (formats === undefined) {
    if (typeof input === 'string' && input !== '' && !flags) {
      input = language().preparse(input);
      const reader = new ZoneReader(zone, strict);
      return commonDate(input, reader) ?? parseText(input as string, reader);
    }
    if (typeof input === 'number') return { ms: input };
    if (input instanceof Date) return { ms: input.getTime() };
  }
  if (input === null || (formats === undefined && input === '')) return { ms: NaN, flags: newFlags({ nullInput: true }) };
  // Both keep the time zone they show their value in.
  if (isMomentLike(input)) {
    const own = input._z ? input._z.name : input._isUTC ? offsetZone(input.utcOffset()) : '';
    return { ms: input.isValid() ? input.valueOf() : NaN, zone: own };
  }
  if (isZoned(input)) return { ms: input.epochMilliseconds, zone: input.timeZoneId };

  const tag = tagOf(input);
  if (tag === 'Date') return { ms: (input as Date).getTime() };
  if ((tag === 'Object' || tag === 'Array') && Object.getOwnPropertyNames(input).length === (tag === 'Array' ? 1 : 0)) input = undefined;
  if (typeof input === 'string') input = language().preparse(input);
  const reader = new ZoneReader(zone, strict);
  const common = flags || !formats ? null : commonFormat(input, formats, reader);
  if (common) return common;
  if (formats) return parseFormat('' + input, formats, reader);
  if (input === undefined) return { ms: settings.now() };
  if (typeof input === 'string') return parseText(input, reader);
  switch (tag) {
    case 'Temporal.Instant': return { ms: (input as { epochMilliseconds: number }).epochMilliseconds };
    case 'Number': return { ms: Number(input) };
    case 'Array': return parseArray(input as unknown[], reader);
    case 'Object': return parseObject(input as object, reader);
    default: return { ms: settings.fallback(input, zone !== undefined) };
  }
}

/** A date as these functions work on it, from anything `toZoned` reads. */
export function open(input: unknown): Clock | null {
  if (input === null) return null;
  if (isZoned(input)) return fromZoned(input);
  const value = readValue(input);
  return clockAt(value.ms, value.zone ?? localZone());
}

export const clockAtHome = (ms: number): Clock | null => clockAt(ms, localZone());

/**
 * Reads a value the way `moment(value)` does: a date, a timestamp in milliseconds, a string, an array, an object,
 * or a Moment object. `undefined` is now. Gives null where Moment gives an invalid date.
 *
 * `zone` is a time zone name, or `'utc'` for what `moment.utc(value)` does.
 */
export function toZoned(input?: undefined, zone?: string): Zoned;
export function toZoned(input: unknown, zone?: string): Zoned | null;
export function toZoned(input?: unknown, zone?: string): Zoned | null {
  const target = zoneId(zone);
  const value = readValue(input, target);
  return toTemporal(clockAt(value.ms, target ?? value.zone ?? localZone()));
}

/** Reads a string in a given format, or the first of several that fits best, like `moment(value, format, strict)`. */
export function parseDate(input: unknown, format?: Format | Format[] | boolean | null, strict = false, zone?: string): Zoned | null {
  const target = zoneId(zone);
  if (typeof format === 'boolean') [format, strict] = [undefined, format]; // moment(value, true)
  const value = readValue(input, target, format || undefined, strict);
  return toTemporal(clockAt(value.ms, target ?? value.zone ?? localZone()));
}

/** Reads a date and keeps the offset written in it, like `moment.parseZone(value)`. */
export function parseZone(input?: unknown, format?: Format | Format[], strict = false): Zoned | null {
  const value = readValue(input, undefined, format || undefined, strict);
  let offset: number | null | undefined = value.offset;
  if (offset == null && typeof input === 'string') {
    offset = offsetFromText(input, /Z|[+-]\d\d:?\d\d/gi);
    if (offset == null) {
      const local = clockAt(value.ms, localZone());
      return toTemporal(local && keepWall(local, UTC));
    }
    if (Math.abs(offset) < 16) offset *= 60;
  }
  return toTemporal(clockAt(value.ms, offset == null ? (value.zone ?? localZone()) : offsetZone(offset)));
}
