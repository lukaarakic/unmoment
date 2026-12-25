import { inZoneOf, offsetOf, toTemporal, type Clock } from './clock.js';
import { between, humanize } from './duration.js';
import { language, settings, type DateView, type Language } from './language.js';
import { tokensOf } from './names.js';
import { UTC, pad, systemZone } from './temporal.js';
import { clockAtHome } from './read.js';
import { diff, getUnit, startOf } from './units.js';
import { abbreviation } from './zone-names.js';

type Maybe = Clock | null;

/** A date with the methods of a moment object that Moment's language files call. */
class View {
  constructor(private readonly _date: Clock) {}
  isValid(): boolean { return true; }
  valueOf(): number { return this._date.epochMilliseconds; }
  format(format?: string): string { return formatDate(this._date, format); }
}
for (const name of ['year', 'month', 'date', 'day', 'weekday', 'isoWeekday', 'week', 'isoWeek', 'hour', 'minute', 'second']) {
  (View.prototype as any)[name] = (View.prototype as any)[`${name}s`] = function (this: { _date: Clock }) { return getUnit(this._date, name); };
}
const viewOf = (date: Clock) => new View(date) as unknown as DateView;

/** The era a date is in and the year in it, such as Reiwa 2 in Japanese. */
function eraOf(date: Clock): { name: string; abbr: string; narrow: string; year: number } {
  const eras = language().eras?.();
  if (!eras) {
    const abbr = date.year > 0 ? 'AD' : 'BC';
    return { name: date.year > 0 ? 'Anno Domini' : 'Before Christ', abbr, narrow: abbr, year: date.year > 0 ? date.year : 1 - date.year };
  }
  const day = startOf(date, 'day')!.epochMilliseconds;
  const era = eras.find((e) => (e.since <= day && day <= e.until) || (e.until <= day && day <= e.since));
  if (!era) return { name: '', abbr: '', narrow: '', year: date.year };
  const first = clockAtHome(era.since)!.year;
  return { ...era, year: (date.year - first) * (era.since <= era.until ? 1 : -1) + era.offset };
}

const isSystemZone = (date: Clock) => !date.zone || (date.fromTemporal && date.zone === systemZone());

/** Prints one token. `format` is the whole format, as some languages change the case of names with what is around them. */
type Printer = (date: Clock, words: Language, format: string) => string;

function zoneName(d: Clock): string {
  if (/^[+-]/.test(d.zone)) return 'UTC';
  if (isSystemZone(d)) return '';
  return abbreviation(d.zone, d.epochMilliseconds, d.offset / 6e4) ?? toTemporal(d)!.toLocaleString('en-US', { timeZoneName: 'short' }).split(' ').at(-1)!;
}

function printer(token: string): Printer {
  const { length } = token;
  const padded = (value: (d: Clock) => number, size = length): Printer => (d) => pad(value(d), size);
  const unit = (name: string): Printer => (d) => `${getUnit(d, name)}`;
  const paddedUnit = (name: string, size = length): Printer => (d) => pad(getUnit(d, name), size);
  const ordinal = (value: (d: Clock) => number, of: string): Printer => (d, words) => `${words.ordinal(value(d), of)}`;
  const twelve = (d: Clock) => d.hour % 12 || 12;
  switch (token) {
    case 'Y': return (d) => (d.year <= 9999 ? pad(d.year, 4) : `+${d.year}`);
    case 'YY': return padded((d) => d.year % 100);
    case 'YYYY': case 'YYYYY': return padded((d) => d.year);
    case 'YYYYYY': return (d) => pad(d.year, 6, true);
    case 'Q': return unit('quarter');
    case 'Qo': return ordinal((d) => getUnit(d, 'quarter'), 'Q');
    case 'M': case 'MM': return padded((d) => d.month);
    case 'Mo': return ordinal((d) => d.month, 'M');
    case 'MMM': return (d, words, format) => words.monthsShort(viewOf(d), format);
    case 'MMMM': return (d, words, format) => words.months(viewOf(d), format);
    case 'D': case 'DD': return padded((d) => d.day);
    case 'Do': return ordinal((d) => d.day, 'D');
    case 'DDD': return (d) => `${d.dayOfYear}`;
    case 'DDDD': return padded((d) => d.dayOfYear, 3);
    case 'DDDo': return ordinal((d) => d.dayOfYear, 'DDD');
    case 'd': return unit('day');
    case 'e': return unit('weekday');
    case 'do': return ordinal((d) => getUnit(d, 'day'), 'd');
    case 'dd': return (d, words, format) => words.weekdaysMin(viewOf(d), format);
    case 'ddd': return (d, words, format) => words.weekdaysShort(viewOf(d), format);
    case 'dddd': return (d, words, format) => words.weekdays(viewOf(d), format);
    case 'E': return (d) => `${d.dayOfWeek}`;
    case 'eHHmm': return (d) => getUnit(d, 'weekday') + pad(d.hour, 2) + pad(d.minute, 2);
    case 'w': case 'ww': return paddedUnit('week');
    case 'wo': return ordinal((d) => getUnit(d, 'week'), 'w');
    case 'W': case 'WW': return paddedUnit('isoWeek');
    case 'Wo': return ordinal((d) => getUnit(d, 'isoWeek'), 'W');
    case 'gg': return padded((d) => getUnit(d, 'weekYear') % 100);
    case 'gggg': case 'ggggg': return paddedUnit('weekYear');
    case 'GG': return padded((d) => getUnit(d, 'isoWeekYear') % 100);
    case 'GGGG': case 'GGGGG': return paddedUnit('isoWeekYear');
    case 'H': case 'HH': return padded((d) => d.hour);
    case 'h': case 'hh': return padded(twelve);
    case 'k': case 'kk': return padded((d) => d.hour || 24);
    case 'hmm': return (d) => twelve(d) + pad(d.minute, 2);
    case 'hmmss': return (d) => twelve(d) + pad(d.minute, 2) + pad(d.second, 2);
    case 'Hmm': return (d) => d.hour + pad(d.minute, 2);
    case 'Hmmss': return (d) => d.hour + pad(d.minute, 2) + pad(d.second, 2);
    case 'a': case 'A': return (d, words) => words.meridiem(d.hour, d.minute, token === 'a');
    case 'm': case 'mm': return padded((d) => d.minute);
    case 's': case 'ss': return padded((d) => d.second);
    case 'X': return (d) => `${Math.floor(d.epochMilliseconds / 1000)}`;
    case 'x': return (d) => `${d.epochMilliseconds}`;
    case 'Z': case 'ZZ': return (d) => {
      const offset = offsetOf(d);
      const size = Math.abs(offset);
      return (offset < 0 ? '-' : '+') + pad(Math.trunc(size / 60), 2) + (token === 'Z' ? ':' : '') + pad(size % 60, 2);
    };
    case 'z': return zoneName;
    case 'zz': return (d) => (/^[+-]/.test(d.zone) ? 'Coordinated Universal Time' : zoneName(d));
    case 'N': case 'NN': case 'NNN': return (d) => eraOf(d).abbr;
    case 'NNNN': return (d) => eraOf(d).name;
    case 'NNNNN': return (d) => eraOf(d).narrow;
    case 'y': case 'yy': case 'yyy': case 'yyyy': return padded((d) => eraOf(d).year);
    case 'yo': return ordinal((d) => eraOf(d).year, 'y');
  }
  if (/^S+$/.test(token)) {
    return length < 3 ? padded((d) => Math.trunc(d.millisecond / 10 ** (3 - length))) : (d) => pad(d.millisecond, 3) + '0'.repeat(length - 3);
  }
  const text = /\[[\s\S]/.test(token) ? token.replace(/^\[|\]$/g, '') : token.replace(/\\/g, '');
  return () => text;
}

interface Ready { whole: string; print: Printer[] }
/** What each list of tokens prints. The lists come from a cache, so a format gets the same one every time. */
const ready = new WeakMap<string[], Ready>();

/** Tokens that are often together, which are faster to print at once. */
const RUNS: Record<string, Printer> = {
  'YYYY-MM-DD': (d) => `${pad(d.year, 4)}-${pad(d.month, 2)}-${pad(d.day, 2)}`,
  'HH:mm:ss': (d) => `${pad(d.hour, 2)}:${pad(d.minute, 2)}:${pad(d.second, 2)}`,
  'HH:mm': (d) => `${pad(d.hour, 2)}:${pad(d.minute, 2)}`,
};

function prepare(tokens: string[]): Ready {
  let found = ready.get(tokens);
  if (found) return found;
  const print: Printer[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const size = [5, 3].find((n) => Object.hasOwn(RUNS, tokens.slice(i, i + n).join('')));
    print.push(size ? RUNS[tokens.slice(i, i + size).join('')] : printer(tokens[i]));
    if (size) i += size - 1;
  }
  ready.set(tokens, (found = { whole: tokens.join(''), print }));
  return found;
}

/** Moment prints a `Z` for dates in UTC, and for those in a zone set with moment-timezone while its offset is 0. */
const isUtc = (date: Clock) => date.zone === UTC || (date.offset === 0 && !isSystemZone(date));

export function formatDate(date: Maybe, format?: string | null): string {
  const words = language();
  if (!date) return words.invalidDate();
  const { whole, print } = prepare(tokensOf(format || settings.defaultFormat(isUtc(date))));
  let text = '';
  for (const one of print) text += one(date, words, whole);
  return words.postformat(text);
}

export const relativeTo = (date: Maybe, from: Maybe, withoutSuffix: boolean): string =>
  date && from ? humanize(between(from, date), !withoutSuffix) : language().invalidDate();

export interface CalendarFormats {
  sameDay?: string;
  nextDay?: string;
  nextWeek?: string;
  lastDay?: string;
  lastWeek?: string;
  sameElse?: string;
}

export function calendar(date: Maybe, now: Maybe, formats: CalendarFormats): string {
  if (!date) return language().invalidDate();
  const days = diff(date, now && startOf(inZoneOf(now, date.zone), 'day'), 'day', true);
  const key: keyof CalendarFormats =
    !(days >= -6 && days < 7) ? 'sameElse'
    : days < -1 ? 'lastWeek'
    : days < 0 ? 'lastDay'
    : days < 1 ? 'sameDay'
    : days < 2 ? 'nextDay'
    : 'nextWeek';
  return formatDate(date, formats[key] || language().calendar(key, viewOf(date), viewOf(now ?? date)));
}
