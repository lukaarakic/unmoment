import { newFlags, parseArray, parseFormat, parseObject, parseText, offsetFromText, type ISO_8601, type RFC_2822, type Parsed, type Reader } from './parse.js';
import { language, settings } from './language.js';
import { UTC, fromMs, fromWallClock, inRange, isZone, localZone, offsetZone, systemZone, type Zoned } from './temporal.js';

export type Format = string | typeof ISO_8601 | typeof RFC_2822;

const tagOf = (value: unknown): string => Object.prototype.toString.call(value).slice(8, -1);
export const isZoned = (value: unknown): value is Zoned => tagOf(value) === 'Temporal.ZonedDateTime';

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

function readerFor(zone: string | undefined, strict: boolean): Reader {
  // Moment takes the time once, also when it tries several formats.
  let sampled: number | undefined;
  return {
    utc: zone === UTC,
    strict,
    dateInUtc: zone !== undefined,
    today(utc) {
      const now = new Date((sampled ??= settings.now()));
      if (utc) return [now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()];
      const date = fromMs(sampled, zone && zone !== UTC ? zone : systemZone())!;
      return [date.year, date.month - 1, date.day];
    },
    toMs: ([year, month, day, ...time], utc) =>
      fromWallClock(utc ? UTC : (zone ?? localZone()), year, month, day, ...time)?.epochMilliseconds ?? NaN,
  };
}

export function readValue(input: unknown, zone?: string, formats?: Format | Format[], strict = false): Parsed & { zone?: string } {
  if (input === null || (formats === undefined && input === '')) return { ms: NaN, flags: newFlags({ nullInput: true }) };
  // Both keep the time zone they show their value in.
  if (isMomentLike(input)) {
    const own = input._z ? input._z.name : input._isUTC ? offsetZone(input.utcOffset()) : systemZone();
    return { ms: input.isValid() ? input.valueOf() : NaN, zone: own };
  }
  if (isZoned(input)) return { ms: input.epochMilliseconds, zone: input.timeZoneId };

  const tag = tagOf(input);
  if (tag === 'Date') return { ms: (input as Date).getTime() };
  if ((tag === 'Object' || tag === 'Array') && Object.getOwnPropertyNames(input).length === (tag === 'Array' ? 1 : 0)) input = undefined;
  if (typeof input === 'string') input = language().preparse(input);
  if (formats) return parseFormat('' + input, formats, readerFor(zone, strict));
  if (input === undefined) return { ms: settings.now() };
  if (typeof input === 'string') return parseText(input, readerFor(zone, strict));
  switch (tag) {
    case 'Temporal.Instant': return { ms: (input as { epochMilliseconds: number }).epochMilliseconds };
    case 'Number': return { ms: Number(input) };
    case 'Array': return parseArray(input as unknown[], readerFor(zone, strict));
    case 'Object': return parseObject(input as object, readerFor(zone, strict));
    default: return { ms: settings.fallback(input, zone !== undefined) };
  }
}

const COMMON = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d{3}))?)?(?:(Z)|([+-])(0\d|1[0-4]):([0-5]\d))?)?$/;

/** Reads the way most dates are written, such as `2024-01-31T10:00:00.000Z`, without the full parser. Null for anything else. */
function commonDate(text: string, zone: string): Zoned | null {
  const found = COMMON.exec(text);
  if (!found) return null;
  const [year, month, day, h, m, s, ms] = [+found[1], +found[2] - 1, +found[3], +(found[4] ?? 0), +(found[5] ?? 0), +(found[6] ?? 0), +(found[7] ?? 0)];
  if (year < 100 || !inRange(year, month, day, h, m, s, ms)) return null;
  if (!found[8] && !found[9]) return fromWallClock(zone, year, month, day, h, m, s, ms);
  const offset = found[8] ? 0 : (+found[10] * 60 + +found[11]) * (found[9] === '-' ? -1 : 1);
  return fromMs(Date.UTC(year, month, day, h, m, s, ms) - offset * 60_000, zone);
}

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
  if (typeof input === 'string') {
    const common = commonDate(language().preparse(input), target ?? localZone());
    if (common) return common;
  }
  const value = readValue(input, target);
  return fromMs(value.ms, target ?? value.zone ?? localZone());
}

/** Reads a string in a given format, or the first of several that fits best, like `moment(value, format, strict)`. */
export function parseDate(input: unknown, format?: Format | Format[] | boolean | null, strict = false, zone?: string): Zoned | null {
  const target = zoneId(zone);
  if (typeof format === 'boolean') [format, strict] = [undefined, format]; // moment(value, true)
  const value = readValue(input, target, format || undefined, strict);
  return fromMs(value.ms, target ?? value.zone ?? localZone());
}

/** Reads a date and keeps the offset written in it, like `moment.parseZone(value)`. */
export function parseZone(input?: unknown, format?: Format | Format[], strict = false): Zoned | null {
  const value = readValue(input, undefined, format || undefined, strict);
  let offset: number | null | undefined = value.offset;
  if (offset == null && typeof input === 'string') {
    offset = offsetFromText(input, /Z|[+-]\d\d:?\d\d/gi);
    if (offset == null) return fromMs(value.ms, localZone())?.toPlainDateTime().toZonedDateTime(UTC) ?? null;
    if (Math.abs(offset) < 16) offset *= 60;
  }
  return fromMs(value.ms, offset == null ? (value.zone ?? localZone()) : offsetZone(offset));
}

/** Milliseconds since 1970 of any value `toZoned` reads, or NaN, like `moment(value).valueOf()`. */
export function toMs(input?: unknown): number {
  return toZoned(input)?.epochMilliseconds ?? NaN;
}

/** Like `moment(value).toDate()`: a new Date, which is an Invalid Date where Moment's would be. */
export function toDate(input?: unknown): Date {
  return new Date(toMs(input));
}

/**
 * Like `moment(value).toISOString()`. It gives null for an invalid date.
 * Moment's types don't say so either, and converted code has to keep compiling.
 */
export function toISOString(input?: unknown): string {
  const ms = toMs(input);
  return Number.isNaN(ms) ? (null as unknown as string) : new Date(ms).toISOString();
}

/** Moment shows a date in UTC if it doesn't know the time zone. */
export const zoneId = (zone: string | undefined): string | undefined =>
  zone === undefined ? undefined : !isZone(zone) || /^(etc\/)?(utc|gmt|uct|zulu)$/i.test(zone) ? UTC : zone;

