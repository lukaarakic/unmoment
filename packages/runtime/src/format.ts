import { between, humanize } from './duration.js';
import { language, settings, type DateView } from './language.js';
import { tokensOf } from './names.js';
import { toZoned } from './read.js';
import { UTC, isFixedOffset, offsetOf, pad, systemZone, type Zoned } from './temporal.js';
import { diff, getUnit, startOf } from './units.js';
import { abbreviation } from './zone-names.js';

type Maybe = Zoned | null;

/** A date with the methods of a moment object that Moment's language files call. */
function viewOf(date: Zoned): DateView {
  const unit = (name: string) => () => getUnit(date, name);
  const view: DateView = { isValid: () => true, valueOf: () => date.epochMilliseconds, format: (f?: string) => formatDate(date, f) };
  for (const name of ['year', 'month', 'date', 'day', 'weekday', 'isoWeekday', 'week', 'isoWeek', 'hour', 'minute', 'second']) {
    view[name] = unit(name);
    view[`${name}s`] = unit(name);
  }
  return view;
}

/** The era a date is in and the year in it, such as Reiwa 2 in Japanese. */
function eraOf(date: Zoned): { name: string; abbr: string; narrow: string; year: number } {
  const eras = language().eras?.();
  if (!eras) {
    const abbr = date.year > 0 ? 'AD' : 'BC';
    return { name: date.year > 0 ? 'Anno Domini' : 'Before Christ', abbr, narrow: abbr, year: date.year > 0 ? date.year : 1 - date.year };
  }
  const day = date.startOfDay().epochMilliseconds;
  const era = eras.find((e) => (e.since <= day && day <= e.until) || (e.until <= day && day <= e.since));
  if (!era) return { name: '', abbr: '', narrow: '', year: date.year };
  const first = toZoned(era.since)!.year;
  return { ...era, year: (date.year - first) * (era.since <= era.until ? 1 : -1) + era.offset };
}

function printToken(token: string, d: Zoned, format: string): string {
  const words = language();
  const ordinal = (value: number, of: string) => `${words.ordinal(value, of)}`;
  const unit = (name: string) => getUnit(d, name);
  const { length } = token;
  const twelve = d.hour % 12 || 12;
  switch (token) {
    case 'Y': return d.year <= 9999 ? pad(d.year, 4) : `+${d.year}`;
    case 'YY': return pad(d.year % 100, 2);
    case 'YYYY': case 'YYYYY': return pad(d.year, length);
    case 'YYYYYY': return pad(d.year, 6, true);
    case 'Q': return `${unit('quarter')}`;
    case 'Qo': return ordinal(unit('quarter'), 'Q');
    case 'M': case 'MM': return pad(d.month, length);
    case 'Mo': return ordinal(d.month, 'M');
    case 'MMM': return words.monthsShort(viewOf(d), format);
    case 'MMMM': return words.months(viewOf(d), format);
    case 'D': case 'DD': return pad(d.day, length);
    case 'Do': return ordinal(d.day, 'D');
    case 'DDD': return `${d.dayOfYear}`;
    case 'DDDD': return pad(d.dayOfYear, 3);
    case 'DDDo': return ordinal(d.dayOfYear, 'DDD');
    case 'd': return `${unit('day')}`;
    case 'e': return `${unit('weekday')}`;
    case 'do': return ordinal(unit('day'), 'd');
    case 'dd': return words.weekdaysMin(viewOf(d), format);
    case 'ddd': return words.weekdaysShort(viewOf(d), format);
    case 'dddd': return words.weekdays(viewOf(d), format);
    case 'E': return `${d.dayOfWeek}`;
    case 'eHHmm': return unit('weekday') + pad(d.hour, 2) + pad(d.minute, 2);
    case 'w': case 'ww': return pad(unit('week'), length);
    case 'wo': return ordinal(unit('week'), 'w');
    case 'W': case 'WW': return pad(unit('isoWeek'), length);
    case 'Wo': return ordinal(unit('isoWeek'), 'W');
    case 'gg': return pad(unit('weekYear') % 100, 2);
    case 'gggg': case 'ggggg': return pad(unit('weekYear'), length);
    case 'GG': return pad(unit('isoWeekYear') % 100, 2);
    case 'GGGG': case 'GGGGG': return pad(unit('isoWeekYear'), length);
    case 'H': case 'HH': return pad(d.hour, length);
    case 'h': case 'hh': return pad(twelve, length);
    case 'k': case 'kk': return pad(d.hour || 24, length);
    case 'hmm': return twelve + pad(d.minute, 2);
    case 'hmmss': return twelve + pad(d.minute, 2) + pad(d.second, 2);
    case 'Hmm': return d.hour + pad(d.minute, 2);
    case 'Hmmss': return d.hour + pad(d.minute, 2) + pad(d.second, 2);
    case 'a': case 'A': return words.meridiem(d.hour, d.minute, token === 'a');
    case 'm': case 'mm': return pad(d.minute, length);
    case 's': case 'ss': return pad(d.second, length);
    case 'X': return `${Math.floor(d.epochMilliseconds / 1000)}`;
    case 'x': return `${d.epochMilliseconds}`;
    case 'Z': case 'ZZ': {
      const offset = offsetOf(d);
      const size = Math.abs(offset);
      return (offset < 0 ? '-' : '+') + pad(Math.trunc(size / 60), 2) + (token === 'Z' ? ':' : '') + pad(size % 60, 2);
    }
    case 'z': return isFixedOffset(d) ? 'UTC' : d.timeZoneId === systemZone() ? '' : (abbreviation(d.timeZoneId, d.epochMilliseconds, d.offsetNanoseconds / 6e10) ??
      d.toLocaleString('en-US', { timeZoneName: 'short' }).split(' ').at(-1)!);
    case 'zz': return isFixedOffset(d) ? 'Coordinated Universal Time' : printToken('z', d, format);
    case 'N': case 'NN': case 'NNN': return eraOf(d).abbr;
    case 'NNNN': return eraOf(d).name;
    case 'NNNNN': return eraOf(d).narrow;
    case 'y': case 'yy': case 'yyy': case 'yyyy': return pad(eraOf(d).year, length);
    case 'yo': return ordinal(eraOf(d).year, 'y');
  }
  if (/^S+$/.test(token)) return length < 3 ? pad(Math.trunc(d.millisecond / 10 ** (3 - length)), length) : pad(d.millisecond, 3) + '0'.repeat(length - 3);
  return /\[[\s\S]/.test(token) ? token.replace(/^\[|\]$/g, '') : token.replace(/\\/g, '');
}

/** Moment prints a `Z` for dates in UTC, and for those in a zone set with moment-timezone while its offset is 0. */
const isUtc = (date: Zoned) => date.timeZoneId === UTC || (date.offsetNanoseconds === 0 && date.timeZoneId !== systemZone());

/** Prints a date like `date.format(format)`. An invalid date gives `Invalid date`. */
export function formatDate(date: Maybe, format?: string | null): string {
  if (!date) return language().invalidDate();
  const tokens = tokensOf(format || settings.defaultFormat(isUtc(date)));
  // Some languages change the case of month names with what is around them.
  const whole = tokens.join('');
  return language().postformat(tokens.map((token) => printToken(token, date, whole)).join(''));
}

/** The distance from another date in words, such as `2 hours ago`, like `date.from(value, withoutSuffix)`. */
export function relativeTo(date: Maybe, value: unknown, withoutSuffix = false): string {
  const from = toZoned(value);
  return date && from ? humanize(between(from, date), !withoutSuffix) : language().invalidDate();
}

/** The distance from now in words, such as `2 hours ago`, like `date.fromNow(withoutSuffix)`. */
export function fromNow(date: Maybe, withoutSuffix = false): string {
  return relativeTo(date, undefined, withoutSuffix);
}

export interface CalendarFormats {
  sameDay?: string;
  nextDay?: string;
  nextWeek?: string;
  lastDay?: string;
  lastWeek?: string;
  sameElse?: string;
}

/** A date relative to a day, such as `Yesterday at 2:30 PM`, like `date.calendar(value, formats)`. */
export function calendar(date: Maybe, value?: unknown, formats: CalendarFormats = {}): string {
  if (!date) return language().invalidDate();
  const now = toZoned(value || undefined);
  const day = startOf(now?.withTimeZone(date.timeZoneId) ?? null, 'day');
  const days = diff(date, day, 'day', true);
  const key: keyof CalendarFormats =
    !(days >= -6 && days < 7) ? 'sameElse'
    : days < -1 ? 'lastWeek'
    : days < 0 ? 'lastDay'
    : days < 1 ? 'sameDay'
    : days < 2 ? 'nextDay'
    : 'nextWeek';
  return formatDate(date, formats[key] || language().calendar(key, viewOf(date), viewOf(now ?? date)));
}
