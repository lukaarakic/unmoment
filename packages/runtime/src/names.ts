import { language } from './language.js';

/** Unit names Moment accepts, and the one each stands for. Longer names ignore case. */
const ALIASES: Record<string, string> = {
  D: 'date', d: 'day', e: 'weekday', E: 'isoWeekday', DDD: 'dayOfYear', h: 'hour', ms: 'millisecond', m: 'minute',
  M: 'month', Q: 'quarter', s: 'second', gg: 'weekYear', GG: 'isoWeekYear', w: 'week', W: 'isoWeek', y: 'year',
};
for (const unit of [
  'date', 'day', 'weekday', 'isoWeekday', 'dayOfYear', 'hour', 'millisecond', 'minute', 'month', 'quarter', 'second',
  'weekYear', 'isoWeekYear', 'week', 'isoWeek', 'year',
]) {
  ALIASES[unit.toLowerCase()] = unit;
  ALIASES[(unit === 'dayOfYear' ? 'dayofyear' : unit.toLowerCase()) + 's'] = unit;
}

const own = (name: string) => (Object.hasOwn(ALIASES, name) ? ALIASES[name] : undefined);

export function unitName(unit: unknown): string | undefined {
  return typeof unit === 'string' ? (own(unit) ?? own(unit.toLowerCase())) : undefined;
}

/** `{ days: 1, M: 2 }` as `{ day: 1, month: 2 }`, without anything that isn't a unit. */
export function unitValues(object: object): Record<string, any> {
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(object)) {
    const unit = unitName(key);
    if (unit) result[unit] = value;
  }
  return result;
}

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const TOKEN =
  /(\[[^\[]*\])|(\\e)|(\\)?(eHHmm|[Hh]mm(ss)?|Mo|MM?M?M?|Do|DDDo|DD?D?D?|ddd?d?|do?|w[o|w]?|W[o|W]?|Qo?|N{1,5}|YYYYYY|YYYYY|YYYY|YY|y{2,4}|yo?|gg(ggg?)?|GG(GGG?)?|e|E|a|A|hh?|HH?|kk?|mm?|ss?|S{1,9}|x|X|zz?|ZZ?|.)/g;

const LONG = /(\[[^\[]*\])|(\\)?(LTS|LT|LL?L?L?|l{1,4})/g;

/** Writes out formats such as `LL`, which can be made of others. */
function expand(format: string): string {
  const { longDateFormat } = language();
  for (let i = 0; i < 6 && format.search(LONG) >= 0; i++) {
    const next = format.replace(LONG, (text) => longDateFormat.call(language(), text) || text);
    if (next === format) break;
    format = next;
  }
  return format;
}

const cache = new Map<string, string[]>();
/** Formats that mean the same in every language. */
const withoutLong = new Map<string, string[]>();
const isLong = (format: string) => format.match(LONG)?.some((text) => text[0] !== '[' && text[0] !== '\\') ?? false;

/** Splits a format such as `MMM D [at] HH:mm` into its tokens. */
export function tokensOf(format: string): string[] {
  const ready = withoutLong.get(format);
  if (ready) return ready;
  const expanded = expand(format);
  let tokens = cache.get(expanded);
  if (!tokens) {
    tokens = expanded.match(TOKEN) ?? [];
    if (cache.size > 500) cache.clear();
    cache.set(expanded, tokens);
  }
  if (!isLong(format)) {
    if (withoutLong.size > 500) withoutLong.clear();
    withoutLong.set(format, tokens);
  }
  return tokens;
}
