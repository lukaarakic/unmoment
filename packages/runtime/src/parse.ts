import { english, language, settings } from './language.js';
import { tokensOf, unitValues } from './names.js';
import { inRange, toInt } from './temporal.js';
import { ISO_WEEK, dayOfYearFromWeek, daysInMonth, daysInYear, localeWeek, weekOfYear, weeksInYear } from './weeks.js';

/**
 * Turns strings, arrays and objects into dates by Moment's rules, including the forgiving ones.
 * Adapted from Moment.js (MIT, (c) JS Foundation and other contributors).
 */

/** Stands for `moment.ISO_8601` as a format. */
export const ISO_8601: unique symbol = Symbol('ISO_8601');
/** Stands for `moment.RFC_2822` as a format. */
export const RFC_2822: unique symbol = Symbol('RFC_2822');
type Format = string | typeof ISO_8601 | typeof RFC_2822;

/** How to turn wall-clock values into milliseconds in the zone the text is read in. */
export interface Reader {
  utc: boolean;
  strict: boolean;
  /** Whether text that only Date can read is in UTC. */
  dateInUtc: boolean;
  /** Year, month from 0 and day, for what a text leaves out. */
  today: (utc: boolean) => number[];
  toMs: (parts: number[], utc: boolean) => number;
}

/** `offset` is the one written in the text, in minutes. `common` says that `commonDate` read it. */
export interface Parsed { ms: number; offset?: number; format?: Format; flags?: Flags; common?: boolean }

/** What was wrong with a text, as Moment's `parsingFlags()` tells it. */
export interface Flags {
  empty: boolean;
  unusedTokens: string[];
  unusedInput: string[];
  /** The index of the first part that is out of range, -1 if none is, and -2 if that was not checked. */
  overflow: number;
  charsLeftOver: number;
  nullInput: boolean;
  invalidEra: string | null;
  invalidMonth: string | null;
  invalidOffset: string | null;
  invalidWeekday?: string;
  invalidFormat: boolean;
  userInvalidated: boolean;
  iso: boolean;
  parsedDateParts: (number | undefined)[];
  era: unknown;
  meridiem: string | null | undefined;
  rfc2822: boolean;
  weekdayMismatch: boolean;
  bigHour?: boolean;
  /** How badly the text fits a format, when there were several to choose from. */
  score?: number;
}

export const newFlags = (known: Partial<Flags> = {}): Flags => ({
  empty: false, unusedTokens: [], unusedInput: [], overflow: -2, charsLeftOver: 0, nullInput: false, invalidEra: null, invalidMonth: null,
  invalidOffset: null, invalidFormat: false, userInvalidated: false, iso: false, parsedDateParts: [], era: null, meridiem: null,
  rfc2822: false, weekdayMismatch: false, ...known,
});

interface State {
  /** year, month (from 0), day, hour, minute, second, millisecond */
  parts: (number | undefined)[];
  week?: Record<string, number>;
  dayOfYear?: number;
  offset?: number;
  utc: boolean;
  /** Set by the X and x tokens. */
  ms?: number;
  meridiem?: string;
  /** The first year of an era, and which way it counts. */
  toYear?: (year: number | undefined) => number;
  bigHour?: boolean;
  invalid: boolean;
  flags: Flags;
}

const pick = (value: number | undefined, fallback: number) => value ?? fallback;

/** Milliseconds for a date given in parts, where missing parts come from today. NaN if there is no such date. */
function assemble(state: State, reader: Reader): number {
  if (state.ms !== undefined) {
    state.flags.overflow = -1;
    return state.ms;
  }
  const { parts, week } = state;
  const today = () => reader.today(state.utc);
  let overflow = -1;

  if (week && parts[2] == null && parts[1] == null) {
    const [year, month, date] = reader.today(false);
    const dayOfYear = Math.round((Date.UTC(year, month, date) - Date.UTC(year, 0, 1)) / 864e5) + 1;
    const iso = week.GG != null || week.W != null || week.E != null;
    const rule = iso ? ISO_WEEK : localeWeek();
    const current = weekOfYear(year, dayOfYear, rule);
    const weekYear = pick(iso ? week.GG : week.gg, pick(parts[0], current.year));
    const number = iso ? pick(week.W, 1) : pick(week.w, current.week);
    let weekday = iso ? pick(week.E, 1) : rule.dow;
    let wrong = iso && (weekday < 1 || weekday > 7);
    const day = iso ? undefined : (week.d ?? week.e);
    if (day !== undefined) {
      weekday = week.d ?? day + rule.dow;
      wrong = day < 0 || day > 6;
    }
    if (number < 1 || number > weeksInYear(weekYear, rule)) {
      overflow = 7;
    } else if (wrong) {
      overflow = 8;
    } else {
      const found = dayOfYearFromWeek(weekYear, number, weekday, rule);
      parts[0] = found.year;
      state.dayOfYear = found.dayOfYear;
    }
  }

  if (state.dayOfYear != null) {
    const year = parts[0] ?? today()[0];
    if (state.dayOfYear > daysInYear(year) || state.dayOfYear === 0) overflow = 2;
    const date = new Date(Date.UTC(2000, 0, 1));
    date.setUTCFullYear(year, 0, state.dayOfYear);
    parts[1] = date.getUTCMonth();
    parts[2] = date.getUTCDate();
  }

  const defaulted = parts[0] == null || parts[1] == null || parts[2] == null;
  let i = 0;
  for (; i < 3 && parts[i] == null; i++) parts[i] = today()[i];
  for (; i < 7; i++) parts[i] ??= i === 2 ? 1 : 0;

  const [year, month, day, hour, minute, second, ms] = parts as number[];
  const midnight = hour === 24 && minute === 0 && second === 0 && ms === 0;
  const outside =
    month < 0 || month > 11 ? 1
    : day < 1 || day > daysInMonth(year, month) ? 2
    : hour < 0 || (hour > 23 && !midnight) ? 3
    : minute < 0 || minute > 59 ? 4
    : second < 0 || second > 59 ? 5
    : ms < 0 || ms > 999 ? 6
    : -1;
  if (outside >= 0 && !(overflow === 2 && outside > 2)) overflow = outside;
  state.flags.overflow = overflow;
  if (overflow >= 0 || (parts as number[]).some(Number.isNaN)) return NaN;

  if (week?.d !== undefined && !defaulted) {
    const date = new Date(Date.UTC(2000, 0, 1));
    date.setUTCFullYear(year, month, day);
    if (date.getUTCDay() !== week.d) {
      state.flags.weekdayMismatch = true;
      return NaN;
    }
  }
  const result = reader.toMs([year, month, midnight ? day + 1 : day, midnight ? 0 : hour, minute, second, ms], state.utc);
  return result - (state.offset ?? 0) * 60_000;
}

const newState = (reader: Reader, parts: State['parts'] = []): State => ({ parts, utc: reader.utc, invalid: false, flags: newFlags() });

export function parseArray(values: unknown[], reader: Reader): Parsed {
  const state = newState(reader, values.slice(0, 7).map((v) => parseInt(v as string, 10)));
  return { ms: assemble(state, reader), flags: state.flags };
}

export function parseObject(object: object, reader: Reader): Parsed {
  const v = unitValues(object);
  const values = [v.year, v.month, v.day === undefined ? v.date : v.day, v.hour, v.minute, v.second, v.millisecond];
  const state = newState(reader, values.map((n) => n && parseInt(n, 10)));
  return { ms: assemble(state, reader), flags: state.flags };
}

// ---- Text written the usual way ----

const milliseconds = (digits: string) => toInt(Number(`0.${digits}`) * 1000);

/** The number in two digits of a text, or NaN. */
function two(text: string, at: number): number {
  const tens = text.charCodeAt(at) - 48;
  const ones = text.charCodeAt(at + 1) - 48;
  return tens >= 0 && tens <= 9 && ones >= 0 && ones <= 9 ? tens * 10 + ones : NaN;
}

const [DASH, DOT, COLON, SPACE, T, Z, PLUS] = [...'-.: TZ+'].map((sign) => sign.charCodeAt(0));

/**
 * Reads text such as `2024-01-31T10:00:00.000Z` or `2024-01-31`, as most dates are written. This gives what the full
 * reader below gives, only much faster. Null for anything that isn't written like this, or isn't a real date.
 */
export function commonDate(text: unknown, reader: Reader): Parsed | null {
  if (typeof text !== 'string' || text.length < 10 || text.length > 29) return null;
  const year = two(text, 0) * 100 + two(text, 2);
  const month = two(text, 5) - 1;
  const day = two(text, 8);
  if (!(year >= 100) || text.charCodeAt(4) !== DASH || text.charCodeAt(7) !== DASH) return null;
  let hour = 0;
  let minute = 0;
  let second = 0;
  let ms = 0;
  let offset: number | undefined;
  let at = 10;
  if (text.length > 10) {
    const separator = text.charCodeAt(10);
    if ((separator !== T && separator !== SPACE) || text.charCodeAt(13) !== COLON) return null;
    hour = two(text, 11);
    minute = two(text, 14);
    at = 16;
    if (text.charCodeAt(at) === COLON) {
      second = two(text, 17);
      at = 19;
      if (text.charCodeAt(at) === DOT) {
        const last = text.charCodeAt(22) - 48;
        ms = last >= 0 && last <= 9 ? two(text, 20) * 10 + last : NaN;
        at = 23;
      }
    }
    const sign = text.charCodeAt(at);
    if (sign === Z) {
      offset = 0;
      at += 1;
    } else if ((sign === PLUS || sign === DASH) && text.charCodeAt(at + 3) === COLON) {
      const hours = two(text, at + 1);
      const minutes = two(text, at + 4);
      offset = (hours * 60 + minutes) * (sign === DASH ? -1 : 1) || 0;
      if (Number.isNaN(hours) || !(minutes < 60) || offset < -720 || offset > 840) return null;
      at += 6;
    }
  }
  if (at !== text.length || !inRange(year, month, day, hour, minute, second, ms)) return null;
  if (offset === undefined) return { ms: reader.toMs([year, month, day, hour, minute, second, ms], reader.utc), common: true };
  return { ms: Date.UTC(year, month, day, hour, minute, second, ms) - offset * 60_000, offset, common: true };
}

/** The format Moment finds in a text that `commonDate` can read. */
export function commonDateFormat(text: string): string {
  if (text.length === 10) return 'YYYY-MM-DD';
  if (text.length === 24 && text[19] === '.' && text[10] === 'T') return 'YYYY-MM-DDTHH:mm:ss.SSSSZ';
  const time = text.slice(11);
  return 'YYYY-MM-DD' + (time && text[10] + 'HH:mm' + (time[5] === ':' ? ':ss' : '') + (time.includes('.') ? '.SSSS' : '') + (/[Z+-]/.test(time) ? 'Z' : ''));
}

const COMMON_TOKENS: Record<string, [part: number, pattern: string]> = {
  YYYY: [0, '(\\d{4})'], MM: [1, '(\\d\\d)'], M: [1, '(\\d\\d?)'], DD: [2, '(\\d\\d)'], D: [2, '(\\d\\d?)'], HH: [3, '(\\d\\d)'], H: [3, '(\\d\\d?)'],
  mm: [4, '(\\d\\d)'], ss: [5, '(\\d\\d)'], SSS: [6, '(\\d{3})'],
};
interface CommonFormat { pattern: RegExp; parts: number[]; loose: boolean }
const commonFormats = new WeakMap<string[], CommonFormat | false>();

/** A pattern for a format of plain numbers with signs in between, such as `DD/MM/YYYY HH:mm`. */
function commonPattern(tokens: string[]): CommonFormat | false {
  let known = commonFormats.get(tokens);
  if (known !== undefined) return known;
  known = false;
  const parts: number[] = [];
  let pattern = '';
  let loose = false;
  const fits = tokens.every((token, i) => {
    const common = Object.hasOwn(COMMON_TOKENS, token) && COMMON_TOKENS[token];
    if (!common) {
      pattern += token === ' ' ? ' ' : `\\${token}`;
      return /^[-\/.:, ]$/.test(token);
    }
    if (parts.includes(common[0])) return false;
    parts.push(common[0]);
    pattern += common[1];
    // One or two digits: then the next token has to be a sign, to see where the number ends.
    if (token.length === 1) loose = true;
    return token.length > 1 || i === tokens.length - 1 || !Object.hasOwn(COMMON_TOKENS, tokens[i + 1]);
  });
  if (fits && [0, 1, 2].every((part) => parts.includes(part))) known = { pattern: new RegExp(`^${pattern}$`), parts, loose };
  commonFormats.set(tokens, known);
  return known;
}

/** Reads text that is written exactly as its format says. Null for anything else. */
export function commonFormat(input: unknown, format: Format | Format[], reader: Reader): Parsed | null {
  if (typeof input !== 'string' || typeof format !== 'string') return null;
  const common = commonPattern(tokensOf(format));
  const found = common && !(common.loose && reader.strict) && common.pattern.exec(input);
  if (!found) return null;
  const parts: [number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0];
  common.parts.forEach((part, i) => {
    const digits = found[i + 1];
    parts[part] = part === 6 ? milliseconds(digits) : Number(digits) - (part === 1 ? 1 : 0);
  });
  return parts[0] >= 100 && inRange(...parts) ? { ms: reader.toMs(parts, reader.utc), format } : null;
}

// ---- Strings with a format ----

const OFFSET = /Z|[+-]\d\d(?::?\d\d)?/gi;
const NO_ZERO = /^[1-9]\d?/;
const HAS_ZERO = /^([1-9]\d|\d)/;
const ERA = /^(Anno Domini|Before Christ|AD|BC)/i;

/** Per token: what it matches, and what it matches in strict mode. */
const PATTERNS: Record<string, [RegExp, RegExp?]> = {};
const match = (tokens: string, loose: RegExp, strict?: RegExp) => {
  for (const token of tokens.split(' ')) PATTERNS[token] = [loose, strict];
};
match('Y G g', /[+-]?\d+/);
match('YY GG gg MM DD HH hh kk mm ss ww WW', /\d\d?/, /\d\d/);
match('YYYY GGGG gggg', /\d{1,4}/, /\d{4}/);
match('YYYYY YYYYYY GGGGG ggggg', /[+-]?\d{1,6}/, /[+-]?\d{6}/);
match('M D h k w W', /\d\d?/, NO_ZERO);
match('H m s', /\d\d?/, HAS_ZERO);
match('d e E', /\d\d?/);
match('DDD', /\d{1,3}/);
match('DDDD', /\d{3}/);
match('hmm Hmm', /\d\d\d\d?/);
match('hmmss Hmmss eHHmm', /\d\d\d\d\d\d?/);
match('S', /\d{1,3}/, /\d/);
match('SS', /\d{1,3}/, /\d\d/);
match('SSS', /\d{1,3}/, /\d{3}/);
match('SSSS SSSSS SSSSSS SSSSSSS SSSSSSSS SSSSSSSSS y yy yyy yyyy yo', /\d+/);
match('Q', /\d/);
match('x', /[+-]?\d+/);
match('X', /[+-]?\d+(\.\d{1,3})?/);
match('Z ZZ', OFFSET);
match('N NN NNN NNNN NNNNN', ERA);

/** What a token matches, where that depends on the language. */
function languagePattern(token: string, strict: boolean): RegExp | null {
  const current = language();
  switch (token) {
    case 'MMMM': return current.monthsRegex(strict);
    case 'MMM': return current.monthsShortRegex(strict);
    case 'dddd': return current.weekdaysRegex(strict);
    case 'ddd': return current.weekdaysShortRegex(strict);
    case 'dd': return current.weekdaysMinRegex(strict);
    case 'Do': return strict ? current._dayOfMonthOrdinalParse : current._dayOfMonthOrdinalParseLenient;
    case 'a': case 'A': return current._meridiemParse;
    case 'N': case 'NN': case 'NNN': return current.erasAbbrRegex?.(strict) ?? null;
    case 'NNNN': return current.erasNameRegex?.(strict) ?? null;
    case 'NNNNN': return current.erasNarrowRegex?.(strict) ?? null;
    case 'yo': return current._eraYearOrdinalRegex ?? null;
    default: return null;
  }
}

// Tokens that can be printed but not read.
const PRINT_ONLY = new Set(['Mo', 'DDDo', 'do', 'wo', 'Wo', 'Qo', 'z', 'zz']);

const twoDigitYear = (text: string) => settings.twoDigitYear(text);

export function offsetFromText(text: string, pattern: RegExp = OFFSET): number | null {
  const found = text.match(pattern);
  if (!found) return null;
  const parts: any[] = found[found.length - 1].match(/([+-]|\d\d)/gi) ?? ['-', 0, 0];
  const minutes = parts[1] * 60 + toInt(parts[2]);
  if (toInt(parts[2]) > 59 || minutes > (parts[0] === '+' ? 14 : 12) * 60) return null;
  return minutes === 0 ? 0 : parts[0] === '+' ? minutes : -minutes;
}

export const monthFromName = (text: string) => language().monthsParse(text) ?? null;
export const weekdayFromName = (text: string) => language().weekdaysParse(text) ?? null;

function read(token: string, text: string, state: State, strict: boolean): void {
  const { parts } = state;
  const week = () => (state.week ??= {});
  switch (token) {
    case 'yo': {
      const { _eraYearOrdinalRegex: pattern, eraYearOrdinalParse } = language();
      parts[0] = eraYearOrdinalParse ? eraYearOrdinalParse(text, pattern ? text.match(pattern) : null) : parseInt(text, 10);
      return;
    }
    case 'Y': parts[0] = parseInt(text, 10); return;
    case 'YY': parts[0] = twoDigitYear(text); return;
    case 'YYYY': parts[0] = text.length === 2 ? twoDigitYear(text) : toInt(text); return;
    case 'YYYYY': case 'YYYYYY': case 'y': case 'yy': case 'yyy': case 'yyyy': parts[0] = toInt(text); return;
    case 'Q': parts[1] = (toInt(text) - 1) * 3; return;
    case 'M': case 'MM': parts[1] = toInt(text) - 1; return;
    case 'MMM': case 'MMMM': {
      const month = language().monthsParse(text, token, strict);
      if (month == null) state.flags.invalidMonth = text;
      else parts[1] = month;
      return;
    }
    case 'D': case 'DD': parts[2] = toInt(text); return;
    case 'Do': parts[2] = toInt(/\d\d?/.exec(text)![0]); return;
    case 'DDD': case 'DDDD': state.dayOfYear = toInt(text); return;
    case 'dd': case 'ddd': case 'dddd': {
      const day = language().weekdaysParse(text, token, strict);
      if (day == null) state.flags.invalidWeekday = text;
      else week().d = day;
      return;
    }
    case 'd': case 'e': case 'E': week()[token] = toInt(text); return;
    case 'w': case 'ww': case 'W': case 'WW': week()[token[0]] = toInt(text); return;
    case 'gg': case 'GG': week()[token] = twoDigitYear(text); return;
    case 'gggg': case 'ggggg': case 'GGGG': case 'GGGGG': week()[token.slice(0, 2)] = toInt(text); return;
    case 'eHHmm':
      week().e = toInt(text.slice(0, -4));
      parts[3] = toInt(text.slice(-4, -2));
      parts[4] = toInt(text.slice(-2));
      return;
    case 'H': case 'HH': parts[3] = toInt(text); return;
    case 'k': case 'kk': parts[3] = toInt(text) === 24 ? 0 : toInt(text); return;
    case 'h': case 'hh': parts[3] = toInt(text); state.bigHour = true; return;
    case 'hmm': case 'Hmm':
      parts[3] = toInt(text.slice(0, -2));
      parts[4] = toInt(text.slice(-2));
      if (token === 'hmm') state.bigHour = true;
      return;
    case 'hmmss': case 'Hmmss':
      parts[3] = toInt(text.slice(0, -4));
      parts[4] = toInt(text.slice(-4, -2));
      parts[5] = toInt(text.slice(-2));
      if (token === 'hmmss') state.bigHour = true;
      return;
    case 'a': case 'A': state.meridiem = text; return;
    case 'm': case 'mm': parts[4] = toInt(text); return;
    case 's': case 'ss': parts[5] = toInt(text); return;
    case 'X': state.ms = parseFloat(text) * 1000; return;
    case 'x': state.ms = toInt(text); return;
    case 'Z': case 'ZZ': {
      const offset = offsetFromText(text);
      state.utc = true;
      if (offset === null) state.flags.invalidOffset = text;
      else state.offset = offset;
      return;
    }
  }
  if (token[0] === 'S') parts[6] = toInt(Number(`0.${text}`) * 1000);
  if (token[0] === 'N') {
    const current = language();
    if (current.erasParse) {
      const era = current.erasParse(text, token, strict);
      if (era) state.toYear = (year) => current.erasConvertYear!(era, year);
      else state.flags.invalidEra = text;
      state.flags.era = era ?? null;
    } else {
      state.toYear = /^a/i.test(text) ? (year = 1) => year : (year = 1) => 1 - year;
    }
  }
}

function literal(token: string): RegExp {
  let pattern = literals.get(token);
  if (!pattern) {
    if (literals.size > 500) literals.clear();
    literals.set(token, (pattern = newLiteral(token)));
  }
  return pattern;
}
const literals = new Map<string, RegExp>();

function newLiteral(token: string): RegExp {
  const text = token
    .replace('\\', '')
    .replace(/\\(\[)|\\(\])|\[([^\]\[]*)\]|\\(.)/g, (_, a, b, c, d) => a || b || c || d);
  return new RegExp(text.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&'));
}

/** `score` counts what didn't fit: the lowest one wins when there are several formats. */
function withFormat(input: string, format: string, reader: Reader): Parsed & { score: number } {
  const { strict } = reader;
  const state = newState(reader);
  let text = input;
  let used = 0;
  const { flags } = state;
  flags.empty = true;
  for (const token of tokensOf(format)) {
    const [loose, exact] = Object.hasOwn(PATTERNS, token) ? PATTERNS[token] : [];
    const known = languagePattern(token, strict) ?? ((strict && exact) || loose);
    const pattern = known ?? literal(token);
    const found = text.match(pattern)?.[0];
    if (found) {
      const skipped = text.slice(0, text.indexOf(found));
      if (skipped) flags.unusedInput.push(skipped);
      text = text.slice(skipped.length + found.length);
      used += found.length;
    }
    if (known || PRINT_ONLY.has(token)) {
      if (found) flags.empty = false;
      else flags.unusedTokens.push(token);
      if (found && known) read(token, found, state, strict);
    } else if (strict && !found) {
      flags.unusedTokens.push(token);
    }
  }
  if (text) flags.unusedInput.push(text);

  const { parts } = state;
  if (state.bigHour && parts[3]! <= 12 && parts[3]! > 0) state.bigHour = undefined;
  flags.bigHour = state.bigHour;
  flags.parsedDateParts = parts.slice();
  flags.meridiem = state.meridiem;
  const anyPart = parts.some((p) => p != null);
  if (state.meridiem !== undefined) {
    const current = language();
    if (current.meridiemHour) {
      parts[3] = current.meridiemHour(parts[3]!, state.meridiem);
    } else {
      const pm = current.isPM(state.meridiem);
      if (pm && parts[3]! < 12) parts[3]! += 12;
      if (!pm && parts[3] === 12) parts[3] = 0;
    }
  }
  if (state.toYear) parts[0] = state.toYear(parts[0]);

  const left = input.length - used;
  flags.charsLeftOver = left;
  let ms = assemble(state, reader);
  const wrongName = flags.invalidMonth || flags.invalidWeekday || flags.invalidOffset || flags.invalidEra;
  if (flags.empty || state.invalid || wrongName || (state.meridiem && !anyPart)) ms = NaN;
  if (strict && (left > 0 || flags.unusedTokens.length > 0 || state.bigHour)) ms = NaN;
  return { ms, offset: state.offset, format, flags, score: left + flags.unusedTokens.length * 10 };
}

export function parseFormat(input: string, format: Format | Format[], reader: Reader): Parsed {
  if (!Array.isArray(format)) return oneFormat(input, format, reader);
  let best: (Parsed & { score: number }) | null = null;
  let found = false;
  for (const f of format) {
    const result = oneFormat(input, f, reader);
    if (result.flags) result.flags.score = result.score;
    const valid = !Number.isNaN(result.ms);
    if (!best || result.score < best.score || (valid && !found)) best = result;
    found ||= valid;
  }
  return best ?? { ms: NaN, flags: newFlags({ invalidFormat: true }) };
}

function oneFormat(input: string, format: Format, reader: Reader): Parsed & { score: number } {
  if (format === ISO_8601) return { score: 0, ...(parseIso(input, reader) ?? { ms: NaN }) };
  if (format === RFC_2822) return { score: 0, ...(parseRfc2822(input) ?? { ms: NaN }) };
  return withFormat(input, format, reader);
}

// ---- Strings without a format ----

const EXTENDED =
  /^\s*((?:[+-]\d{6}|\d{4})-(?:\d\d-\d\d|W\d\d-\d|W\d\d|\d\d\d|\d\d))(?:(T| )(\d\d(?::\d\d(?::\d\d(?:[.,]\d+)?)?)?)([+-]\d\d(?::?\d\d)?|\s*Z)?)?$/;
const BASIC =
  /^\s*((?:[+-]\d{6}|\d{4})(?:\d\d\d\d|W\d\d\d|W\d\d|\d\d\d|\d\d|))(?:(T| )(\d\d(?:\d\d(?:\d\d(?:[.,]\d+)?)?)?)([+-]\d\d(?::?\d\d)?|\s*Z)?)?$/;
/** Date formats, with whether a time can follow. */
const ISO_DATES: [string, RegExp, boolean][] = [
  ['YYYYYY-MM-DD', /[+-]\d{6}-\d\d-\d\d/, true],
  ['YYYY-MM-DD', /\d{4}-\d\d-\d\d/, true],
  ['GGGG-[W]WW-E', /\d{4}-W\d\d-\d/, true],
  ['GGGG-[W]WW', /\d{4}-W\d\d/, false],
  ['YYYY-DDD', /\d{4}-\d{3}/, true],
  ['YYYY-MM', /\d{4}-\d\d/, false],
  ['YYYYYYMMDD', /[+-]\d{10}/, true],
  ['YYYYMMDD', /\d{8}/, true],
  ['GGGG[W]WWE', /\d{4}W\d{3}/, true],
  ['GGGG[W]WW', /\d{4}W\d{2}/, false],
  ['YYYYDDD', /\d{7}/, true],
  ['YYYYMM', /\d{6}/, false],
  ['YYYY', /\d{4}/, false],
];
const ISO_TIMES: [string, RegExp][] = [
  ['HH:mm:ss.SSSS', /\d\d:\d\d:\d\d\.\d+/],
  ['HH:mm:ss,SSSS', /\d\d:\d\d:\d\d,\d+/],
  ['HH:mm:ss', /\d\d:\d\d:\d\d/],
  ['HH:mm', /\d\d:\d\d/],
  ['HHmmss.SSSS', /\d{6}\.\d+/],
  ['HHmmss,SSSS', /\d{6},\d+/],
  ['HHmmss', /\d{6}/],
  ['HHmm', /\d{4}/],
  ['HH', /\d\d/],
];

/** Null when the text isn't ISO 8601 at all, and NaN when it is but names no real date. */
function parseIso(text: string, reader: Reader): Parsed | null {
  const found = EXTENDED.exec(text) ?? BASIC.exec(text);
  const date = found && ISO_DATES.find(([, pattern]) => pattern.test(found[1]));
  if (!date) return null;
  const [, , separator, clock, offset] = found;
  if (clock && !date[2]) return null;
  const time = clock ? separator + ISO_TIMES.find(([, pattern]) => pattern.test(clock))![0] : '';
  const result = withFormat(text, date[0] + time + (offset ? 'Z' : ''), reader);
  result.flags!.iso = true;
  return result;
}

const RFC =
  /^(?:(Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s)?(\d{1,2})\s(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s(\d{2,4})\s(\d\d):(\d\d)(?::(\d\d))?\s(?:(UT|GMT|[ECMP][SD]T)|([Zz])|([+-]\d{4}))$/;
const RFC_ZONES: Record<string, number> = { UT: 0, GMT: 0, EDT: -4, EST: -5, CDT: -5, CST: -6, MDT: -6, MST: -7, PDT: -7, PST: -8 };

function parseRfc2822(text: string): Parsed | null {
  const clean = text.replace(/\([^()]*\)|[\n\t]/g, ' ').replace(/(\s\s+)/g, ' ').trim();
  const found = RFC.exec(clean);
  if (!found) return null;
  const [, weekday, dayText, monthText, yearText, hour, minute, second = '0', zone, military, numeric] = found;
  let year = parseInt(yearText, 10);
  if (year <= 49) year += 2000;
  else if (year <= 999) year += 1900;
  const month = english.monthsParse(monthText)!;
  const day = Number(dayText);
  if (weekday && english.weekdaysParse(weekday) !== new Date(year, month, day).getDay()) {
    return { ms: NaN, flags: newFlags({ weekdayMismatch: true }) };
  }
  let offset = 0;
  if (zone) offset = RFC_ZONES[zone] * 60;
  else if (!military) {
    const hhmm = parseInt(numeric, 10);
    offset = ((hhmm - (hhmm % 100)) / 100) * 60 + (hhmm % 100);
  }
  const overflow =
    day < 1 || day > daysInMonth(year, month) ? 2
    : +hour > 23 && !(+hour === 24 && +minute === 0 && +second === 0) ? 3
    : +minute > 59 ? 4
    : +second > 59 ? 5
    : -1;
  return { ms: overflow < 0 ? Date.UTC(year, month, day, +hour, +minute, +second) - offset * 60_000 : NaN, offset, flags: newFlags({ rfc2822: true, overflow }) };
}

export function parseText(text: string, reader: Reader): Parsed {
  const aspNet = /^\/?Date\((-?\d+)/i.exec(text);
  if (aspNet) return { ms: Number(aspNet[1]) };
  const known = parseIso(text, reader) ?? parseRfc2822(text);
  if (known) return known;
  return { ms: reader.strict ? NaN : settings.fallback(text, reader.dateInUtc) };
}
