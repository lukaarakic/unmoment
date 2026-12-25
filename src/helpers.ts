import type { JSCodeshift } from 'jscodeshift';
import { UNIT_MAP, stringValue, type Receiver, type RuleResult } from './rules';

/**
 * Rules that convert to unmoment-runtime functions. They work for every value Moment accepts, including
 * invalid dates, so they are used when plain Temporal could behave differently or has no equivalent.
 */

/** Builds a call to a function from unmoment-runtime. */
export type Helper = (name: string, args: any[]) => any;

/** Methods whose first arguments are read as dates. */
export const DATE_ARGS: Record<string, number> = {
  isBefore: 1, isAfter: 1, isSame: 1, isSameOrBefore: 1, isSameOrAfter: 1, isBetween: 2, diff: 1, from: 1, to: 1, calendar: 1,
  min: Infinity, max: Infinity,
};

const PLURALS: Record<string, string> = {
  years: 'year', quarters: 'quarter', months: 'month', dates: 'date', days: 'day', hours: 'hour', minutes: 'minute',
  seconds: 'second', milliseconds: 'millisecond', weeks: 'week', isoWeeks: 'isoWeek',
};
const UNITS = new Set([
  'year', 'quarter', 'month', 'date', 'day', 'hour', 'minute', 'second', 'millisecond', 'weekday', 'isoWeekday', 'dayOfYear',
  'week', 'isoWeek', 'weekYear', 'isoWeekYear',
]);
const DURATION_UNITS = new Set(['years', 'months', 'weeks', 'days', 'hours', 'minutes', 'seconds', 'milliseconds']);

export interface HelperInput {
  j: JSCodeshift;
  helper: Helper;
  /** An argument as it should be passed on: converted if it is a moment object, else as written. */
  value: (i: number) => any;
  args: any[];
}

export function helperCall(receiver: Receiver, method: string, input: HelperInput): RuleResult {
  const { j, helper, value, args } = input;
  const { node } = receiver;
  const text = (value: string) => j.stringLiteral(value);
  const rest = (from: number) => args.slice(from);
  const first = stringValue(args[0]);
  const number = (node: any): RuleResult => ({ node, kind: 'number', nullable: true });
  const moment = (node: any, nullable: boolean, more = {}): RuleResult => ({ node, kind: 'moment', mutates: true, nullable, ...more });
  const isNumber = (arg: any): boolean => arg?.type === 'NumericLiteral' || (arg?.type === 'UnaryExpression' && isNumber(arg.argument));
  /** Whether a unit is known, as unknown ones can give invalid dates. */
  const known = (unit: string | null) => unit !== null && Object.hasOwn(UNIT_MAP, unit);
  const tooMany = (count: number) => args.length > count && { todo: `${method}() with more than ${count} arguments is not converted.` };

  switch (method) {
    case 'clone':
      return args.length === 0 ? { node, kind: 'moment', nullable: receiver.nullable } : { todo: 'clone() with arguments is not supported.' };
    case 'isValid':
      return { node: j.binaryExpression('!==', node, j.nullLiteral()), kind: 'boolean' };

    case 'add':
    case 'subtract':
      if (args.length === 0) return { todo: `${method}() without arguments is not converted.` };
      return tooMany(2) || moment(helper(`${method}Time`, [node, value(0), ...rest(1)]), receiver.nullable || !isNumber(args[0]));

    case 'startOf':
    case 'endOf':
      return tooMany(1) || moment(helper(method, [node, ...args]), receiver.nullable || !(known(first) || first === 'isoWeek' || first === 'date'));

    case 'utc':
    case 'local': {
      if (args.length === 0) return moment(helper('inZone', [node, text(method)]), receiver.nullable, { zone: method });
      const keep = args[0].type === 'BooleanLiteral' && args[0].value;
      if (method === 'utc' && keep) return moment(helper('atOffset', [node, j.numericLiteral(0), args[0]]), receiver.nullable, { zone: 'utc' });
      return { todo: `${method}(keepLocalTime) is not converted.` };
    }
    case 'tz': // moment-timezone
      if (args.length === 0) return { todo: 'tz() without arguments is not converted.' };
      return tooMany(2) || moment(helper('toTimeZone', [node, ...args]), receiver.nullable, { zone: 'any' });
    case 'utcOffset':
      if (args.length === 0) return number(helper('getUnit', [node, text('utcOffset')]));
      return tooMany(2) || moment(helper('atOffset', [node, ...args]), receiver.nullable, { zone: 'any' });

    case 'isBefore':
    case 'isAfter':
    case 'isSame':
    case 'isSameOrBefore':
    case 'isSameOrAfter':
      return tooMany(2) || { node: helper(method, [node, ...(args.length ? [value(0)] : []), ...rest(1)]), kind: 'boolean' };
    case 'isBetween':
      if (args.length < 2) return { todo: 'isBetween() needs two dates.' };
      return tooMany(4) || { node: helper(method, [node, value(0), value(1), ...rest(2)]), kind: 'boolean' };
    case 'diff':
      return tooMany(3) || number(helper('diff', [node, ...(args.length ? [value(0)] : []), ...rest(1)]));

    case 'format': {
      if (args.length === 0 && receiver.zone === 'utc') return { node: helper('formatDate', [node, text('YYYY-MM-DDTHH:mm:ss[Z]')]), kind: 'string' };
      if (receiver.zone === 'any' && first !== null && /z/.test(first.replace(/\[[^\]]*\]/g, ''))) {
        return { todo: 'time zone names such as EST come from moment-timezone, and other sources write some differently.' };
      }
      // A plain Temporal date in UTC looks like a local one on a computer set to UTC. These formats tell them apart.
      const zoned = receiver.zone === 'utc' && (first === null || /z/.test(first.replace(/\[[^\]]*\]/g, '')));
      return tooMany(1) || { node: helper('formatDate', [zoned ? helper('inZone', [node, text('utc')]) : node, ...args]), kind: 'string' };
    }
    case 'toString':
      if (args.length) return { todo: 'toString() with arguments is not converted.' };
      return { node: helper('formatDate', [node, text('ddd MMM DD YYYY HH:mm:ss [GMT]ZZ')]), kind: 'string' };
    case 'fromNow':
      return tooMany(1) || { node: helper('fromNow', [node, ...args]), kind: 'string' };
    case 'from':
      if (args.length === 0) return { todo: 'from() needs a date.' };
      return tooMany(2) || { node: helper('relativeTo', [node, value(0), ...rest(1)]), kind: 'string' };
    case 'calendar': {
      const formats = args[1];
      const plain = !formats || (formats.type === 'ObjectExpression' && formats.properties.every((p: any) => stringValue(p.value) !== null));
      if (!plain || (args.length === 1 && args[0].type !== 'NullLiteral')) return { todo: 'calendar() with these arguments is not converted.' };
      return tooMany(2) || { node: helper('calendar', [node, ...(args.length ? [value(0)] : []), ...rest(1)]), kind: 'string' };
    }

    case 'toDate':
      return { node: helper('toDate', [node]), kind: 'date', nullable: true };
    case 'valueOf':
      return number(receiver.epochMs());
    case 'unix':
      return number(j.callExpression(j.memberExpression(j.identifier('Math'), j.identifier('floor')), [
        j.binaryExpression('/', receiver.epochMs(), j.numericLiteral(1000)),
      ]));
    case 'toJSON':
    case 'toISOString':
      if (args.length) return { todo: 'toISOString(keepOffset) is not converted.' };
      return { node: helper('toISOString', [node]), kind: 'string' };
    case 'daysInMonth':
      return number(helper('getUnit', [node, text(method)]));

    case 'get':
      if (args.length !== 1) return { todo: 'get() needs one unit.' };
      if (first === null || !known(first)) return { todo: 'get() is only converted with a known unit.' };
      return number(helper('getUnit', [node, args[0]]));
    case 'set':
      if (args.length === 0) return { todo: 'set() without arguments is not converted.' };
      return tooMany(2) || moment(helper('setUnit', [node, ...args]), receiver.nullable || !isNumber(args[1]));
  }

  const unit = Object.hasOwn(PLURALS, method) ? PLURALS[method] : method;
  if (UNITS.has(unit)) {
    if (args.length === 0) return number(helper('getUnit', [node, text(unit)]));
    return tooMany(1) || moment(helper('setUnit', [node, text(unit), args[0]]), receiver.nullable || !isNumber(args[0]));
  }
  return { todo: `.${method}() is not converted yet.` };
}

/** Converts a method of `moment.duration(...)`. */
export function durationCall(node: any, method: string, { j, helper, args }: HelperInput): RuleResult {
  const text = (value: string) => j.stringLiteral(value);
  const number = (node: any): RuleResult => ({ node, kind: 'number', nullable: true });
  const as = /^as([A-Z][a-z]+)$/.exec(method);
  if (as && args.length === 0) return number(helper('durationAs', [node, text(as[1] === 'Milliseconds' ? 'ms' : as[1].toLowerCase())]));
  if (method === 'valueOf' && args.length === 0) return number(helper('durationAs', [node, text('ms')]));
  if (args.length === 1 && (method === 'as' || method === 'get')) {
    const unit = stringValue(args[0]);
    if (unit === null || !Object.hasOwn(UNIT_MAP, unit)) return { todo: `${method}() is only converted with a known unit.` };
    return number(helper(method === 'as' ? 'durationAs' : 'durationPart', [node, args[0]]));
  }
  if (DURATION_UNITS.has(method) && args.length === 0) return number(helper('durationPart', [node, text(method)]));
  if (method === 'humanize') {
    if (args.length > 1 || (args[0] && args[0].type !== 'BooleanLiteral')) return { todo: 'humanize() with thresholds is not converted.' };
    return { node: helper('humanize', [node, ...args]), kind: 'string' };
  }
  return { todo: `.${method}() of a duration is not converted yet.` };
}
