import { MONTHS, WEEKDAYS } from './names.js';

/** The part of a moment object that Moment's language files use. */
export interface DateView {
  [getter: string]: any;
}

/** `since` and `until` are in milliseconds. An era can count backwards. */
export interface Era { since: number; until: number; offset: number; name: string; abbr: string; narrow: string }

/** A language, with the methods of Moment's `moment.localeData()`, so that one of those works here too. */
export interface Language {
  months(date: DateView, format: string): string;
  monthsShort(date: DateView, format: string): string;
  weekdays(date: DateView, format: string): string;
  weekdaysShort(date: DateView, format: string): string;
  weekdaysMin(date: DateView, format: string): string;
  monthsParse(text: string, token?: string, strict?: boolean): number | null | undefined;
  weekdaysParse(text: string, token?: string, strict?: boolean): number | null | undefined;
  monthsRegex(strict: boolean): RegExp;
  monthsShortRegex(strict: boolean): RegExp;
  weekdaysRegex(strict: boolean): RegExp;
  weekdaysShortRegex(strict: boolean): RegExp;
  weekdaysMinRegex(strict: boolean): RegExp;
  firstDayOfWeek(): number;
  firstDayOfYear(): number;
  ordinal(value: number, token: string): string;
  meridiem(hours: number, minutes: number, lower: boolean): string;
  isPM(text: string): boolean;
  meridiemHour?(hour: number, meridiem: string): number;
  longDateFormat(token: string): string | undefined;
  calendar(key: string, date: DateView, now: DateView): string;
  relativeTime(value: number, withoutSuffix: boolean, unit: string, isFuture: boolean): string;
  pastFuture(difference: number, words: string): string;
  invalidDate(): string;
  preparse(text: string): string;
  postformat(text: string): string;
  eras?(): Era[];
  erasParse?(name: string, token: string, strict: boolean): Era | undefined;
  erasConvertYear?(era: Era, year?: number): number;
  erasNameRegex?(strict: boolean): RegExp;
  erasAbbrRegex?(strict: boolean): RegExp;
  erasNarrowRegex?(strict: boolean): RegExp;
  _eraYearOrdinalRegex?: RegExp;
  eraYearOrdinalParse?(input: string, match: RegExpMatchArray | null): number;
  _meridiemParse: RegExp;
  _dayOfMonthOrdinalParse: RegExp;
  _dayOfMonthOrdinalParseLenient: RegExp;
}

/** What can be set on Moment as a whole. */
export interface Settings {
  language(): Language;
  threshold(unit: string): number | null;
  round(value: number): number;
  defaultFormat(utc: boolean): string;
  /** The time zone set with `moment.tz.setDefault()`. */
  timeZone(): string | undefined;
  /** The current time in milliseconds, which tests can fake with `moment.now = ...`. */
  now(): number;
  /** Reads text no format fits, or a value of another type, in milliseconds. */
  fallback(input: unknown, utc: boolean): number;
  twoDigitYear(text: string): number;
}

const WORD =
  /[0-9]{0,256}['a-z\u00A0-\u05FF\u0700-\uD7FF\uF900-\uFDCF\uFDF0-\uFF07\uFF10-\uFFEF]{1,256}|[\u0600-\u06FF\/]{1,256}(\s*?[\u0600-\u06FF]{1,256}){1,2}/i;

const LONG_FORMATS: Record<string, string> = {
  LTS: 'h:mm:ss A',
  LT: 'h:mm A',
  L: 'MM/DD/YYYY',
  LL: 'MMMM D, YYYY',
  LLL: 'MMMM D, YYYY h:mm A',
  LLLL: 'dddd, MMMM D, YYYY h:mm A',
  l: 'M/D/YYYY',
  ll: 'MMM D, YYYY',
  lll: 'MMM D, YYYY h:mm A',
  llll: 'ddd, MMM D, YYYY h:mm A',
};

const CALENDAR: Record<string, string> = {
  sameDay: '[Today at] LT',
  nextDay: '[Tomorrow at] LT',
  nextWeek: 'dddd [at] LT',
  lastDay: '[Yesterday at] LT',
  lastWeek: '[Last] dddd [at] LT',
  sameElse: 'L',
};

const RELATIVE: Record<string, string> = {
  s: 'a few seconds', ss: '%d seconds', m: 'a minute', mm: '%d minutes', h: 'an hour', hh: '%d hours', d: 'a day', dd: '%d days',
  w: 'a week', ww: '%d weeks', M: 'a month', MM: '%d months', y: 'a year', yy: '%d years',
};

/** Strict: the whole text is the name at one length. Otherwise the text only has to start with the shortest one. */
function parseName(names: string[], shortest: number, text: string, length: number, strict?: boolean): number | null {
  const lower = text.toLowerCase();
  const index = names.findIndex((name) => {
    const full = name.toLowerCase();
    return strict ? lower === full.slice(0, length) : lower.startsWith(full.slice(0, shortest));
  });
  return index < 0 ? null : index;
}

export const english: Language = {
  months: (date) => MONTHS[date.month()],
  monthsShort: (date) => MONTHS[date.month()].slice(0, 3),
  weekdays: (date) => WEEKDAYS[date.day()],
  weekdaysShort: (date) => WEEKDAYS[date.day()].slice(0, 3),
  weekdaysMin: (date) => WEEKDAYS[date.day()].slice(0, 2),
  monthsParse: (text, token, strict) => parseName(MONTHS, 3, text, token === 'MMM' ? 3 : 99, strict),
  weekdaysParse: (text, token, strict) => parseName(WEEKDAYS, 2, text, token === 'dddd' ? 99 : (token?.length ?? 0), strict),
  monthsRegex: () => WORD,
  monthsShortRegex: () => WORD,
  weekdaysRegex: () => WORD,
  weekdaysShortRegex: () => WORD,
  weekdaysMinRegex: () => WORD,
  firstDayOfWeek: () => 0,
  firstDayOfYear: () => 6,
  ordinal(value) {
    const last = Math.trunc((value % 100) / 10) === 1 ? 0 : value % 10;
    return value + (['th', 'st', 'nd', 'rd'][last] ?? 'th');
  },
  meridiem: (hours, _, lower) => (lower ? (hours > 11 ? 'pm' : 'am') : hours > 11 ? 'PM' : 'AM'),
  isPM: (text) => text[0].toLowerCase() === 'p',
  longDateFormat: (token) => LONG_FORMATS[token],
  calendar: (key) => CALENDAR[key],
  relativeTime: (value, _, unit) => RELATIVE[unit].replace('%d', String(value)),
  pastFuture: (difference, words) => (difference > 0 ? `in ${words}` : `${words} ago`),
  invalidDate: () => 'Invalid date',
  preparse: (text) => text,
  postformat: (text) => text,
  _meridiemParse: /[ap]\.?m?\.?/i,
  _dayOfMonthOrdinalParse: /\d{1,2}(th|st|nd|rd)/,
  _dayOfMonthOrdinalParseLenient: /\d{1,2}(th|st|nd|rd)|\d{1,2}/,
};

const THRESHOLDS: Record<string, number | null> = { ss: 44, s: 45, m: 45, h: 22, d: 26, w: null, M: 11 };

/**
 * What all copies of this package in a program share: bundlers and Node can load it both as an ES module
 * and as CommonJS, and a language set in one has to count in the other.
 */
export const shared: { settings?: Settings; temporal?: unknown } =
  ((globalThis as any)[Symbol.for('unmoment-runtime')] ??= {});

export const settings: Settings = (shared.settings ??= {
  language: () => english,
  threshold: (unit) => THRESHOLDS[unit],
  round: Math.round,
  defaultFormat: (utc) => (utc ? 'YYYY-MM-DDTHH:mm:ss[Z]' : 'YYYY-MM-DDTHH:mm:ssZ'),
  timeZone: () => undefined,
  now: () => Date.now(),
  fallback: (input, utc) => new Date(`${input}${utc ? ' UTC' : ''}`).getTime(),
  twoDigitYear(text) {
    const year = parseInt(text, 10) || 0;
    return year + (year > 68 ? 1900 : 2000);
  },
});

/** Makes these functions follow other settings, such as those of a copy of Moment. */
export function useSettings(changed: Partial<Settings>): void {
  Object.assign(settings, changed);
}

/** Runs something in another language. */
export function inLanguage<T>(other: Language, run: () => T): T {
  const before = settings.language;
  if (before() === other) return run();
  settings.language = () => other;
  try {
    return run();
  } finally {
    settings.language = before;
  }
}

export const language = (): Language => settings.language();

