import type { JSCodeshift } from 'jscodeshift';

/**
 * Conversion rules: one Moment method in, one Temporal expression out.
 * This file knows nothing about variables or scopes; see analyze.ts for that.
 */

/** What an expression evaluates to, as far as unmoment can prove. */
export type Kind = 'moment' | 'duration' | 'date' | 'number' | 'string' | 'boolean';

/**
 * The time zone a moment object shows its value in: the computer's, or UTC (`moment.utc()`).
 * 'any' means that it is only known when the code runs, as when copying another moment object.
 */
export type Zone = 'local' | 'utc' | 'any';

/** An argument unmoment knows the type of, usable as a date or as epoch milliseconds. */
export interface DateInput {
  /** `readIn` is the zone an ISO string without an offset is read in. Moment uses local time by default. */
  zoned: (zone: Zone, readIn?: Zone) => any;
  epochMs: (readIn?: Zone) => any;
  /** Set for moment objects, which bring their own time zone. Null when it can't be known. */
  zone?: Zone | null;
  /** Set when the date can be invalid. */
  unchecked?: boolean;
  /** Set when it can be null, which stands for an invalid date. */
  nullable?: boolean;
}

/** The value a method is called on: a Temporal.ZonedDateTime, or its epoch milliseconds. */
export interface Receiver {
  node: any;
  /** Whether it can be null, which stands for an invalid date. */
  nullable: boolean;
  epochMs: () => any;
  zone: Zone;
}

export type RuleResult = { node: any; kind: Kind; mutates?: boolean; zone?: Zone; nullable?: boolean } | { todo: string };

// Moment unit names (and their aliases) mapped to Temporal duration fields.
export const UNIT_MAP: Record<string, string> = {
  y: 'years', year: 'years', years: 'years',
  Q: 'quarters', quarter: 'quarters', quarters: 'quarters', // Temporal has no quarters: 3 months
  M: 'months', month: 'months', months: 'months',
  w: 'weeks', week: 'weeks', weeks: 'weeks',
  d: 'days', day: 'days', days: 'days',
  h: 'hours', hour: 'hours', hours: 'hours',
  m: 'minutes', minute: 'minutes', minutes: 'minutes',
  s: 'seconds', second: 'seconds', seconds: 'seconds',
  ms: 'milliseconds', millisecond: 'milliseconds', milliseconds: 'milliseconds',
};

const MS_PER: Record<string, number> = { hours: 3_600_000, minutes: 60_000, seconds: 1000, milliseconds: 1 };

const COMPARE: Record<string, string> = {
  isBefore: '<',
  isAfter: '>',
  isSame: '===',
  isSameOrBefore: '<=',
  isSameOrAfter: '>=',
};

function unitOf(name: string | null): string | null {
  return name !== null && Object.hasOwn(UNIT_MAP, name) ? UNIT_MAP[name] : null;
}

export function builders(j: JSCodeshift) {
  const member = (obj: any, ...props: string[]) =>
    props.reduce((o, p) => j.memberExpression(o, j.identifier(p)), obj);
  const call = (obj: any, prop: string, args: any[] = []) => j.callExpression(member(obj, prop), args);
  const object = (props: Record<string, any>) =>
    j.objectExpression(
      Object.entries(props).map(([k, v]) =>
        j.property('init', j.identifier(k), typeof v === 'string' ? j.stringLiteral(v) : v),
      ),
    );
  const temporal = (type: string, method: string, args: any[] = []) =>
    j.callExpression(member(j.identifier('Temporal'), type, method), args);
  const timeZone = (zone: Zone) =>
    zone === 'utc' ? j.stringLiteral('UTC') : call(member(j.identifier('Temporal'), 'Now'), 'timeZoneId');
  return { member, call, object, temporal, timeZone };
}

export function stringValue(node: any): string | null {
  return node && (node.type === 'StringLiteral' || node.type === 'Literal') && typeof node.value === 'string'
    ? node.value
    : null;
}

/**
 * Converts `receiver.method(...args)`.
 * Read `receiver.node` only when a rule needs a real date: building one throws on invalid dates,
 * where comparing milliseconds gives false, as in Moment.
 * `input(i)` gives argument i as a date, or a reason when its type is unknown.
 * `assumeWhole(node)` records that the code now throws if a value is not a whole number.
 */
export function convertCall(
  j: JSCodeshift,
  receiver: Receiver,
  method: string,
  args: any[],
  input: (i: number) => DateInput | { todo: string },
  assumeWhole: (node: any) => void,
): RuleResult {
  const { member, call, object, timeZone } = builders(j);
  const stringArg = (i: number) => stringValue(args[i]);

  switch (method) {
    // Temporal objects are immutable, so clone() is not needed.
    case 'clone':
      return args.length === 0 ? { node: receiver.node, kind: 'moment' } : { todo: 'clone() with arguments is not supported.' };

    case 'add':
    case 'subtract': {
      if (args.length !== 2) return { todo: `${method}() is only converted in the form ${method}(amount, 'unit').` };
      const unit = unitOf(stringArg(1));
      if (unit === null) return { todo: `${method}() unit must be a known string literal.` };
      let amount = args[0];
      if (/Literal$/.test(amount.type) && !Number.isInteger(Number(amount.value))) {
        return { todo: `${method}() with a fractional amount is not converted: Temporal only accepts whole numbers.` };
      }
      assumeWhole(amount);
      if (unit === 'quarters') {
        amount = amount.type === 'NumericLiteral'
          ? j.numericLiteral(amount.value * 3)
          : j.binaryExpression('*', amount, j.numericLiteral(3));
      }
      const duration = object({ [unit === 'quarters' ? 'months' : unit]: amount });
      return { node: call(receiver.node, method, [duration]), kind: 'moment', mutates: true };
    }

    case 'startOf': {
      if (unitOf(stringArg(0)) === 'days' || stringArg(0) === 'date') return { node: call(receiver.node, 'startOfDay'), kind: 'moment', mutates: true };
      const first = { months: { day: j.numericLiteral(1) }, years: { month: j.numericLiteral(1), day: j.numericLiteral(1) } }[unitOf(stringArg(0)) as string];
      if (first) return { node: call(call(receiver.node, 'with', [object(first)]), 'startOfDay'), kind: 'moment', mutates: true };
      return { todo: `startOf('${stringArg(0) ?? '?'}') is not converted yet. Only 'day', 'month' and 'year' are supported.` };
    }

    case 'utc':
    case 'local': {
      if (args.length) return { todo: `${method}(keepLocalTime) is not converted.` };
      const next = method === 'utc' ? 'utc' : 'local';
      const node = next === receiver.zone ? receiver.node : call(receiver.node, 'withTimeZone', [timeZone(next)]);
      return { node, kind: 'moment', mutates: true, zone: next };
    }

    case 'isBefore':
    case 'isAfter':
    case 'isSame':
    case 'isSameOrBefore':
    case 'isSameOrAfter': {
      const op = COMPARE[method] as any;
      if (args.length > 2) return { todo: `${method}() with more than two arguments is not converted.` };
      const unit = args.length < 2 ? 'milliseconds' : unitOf(stringArg(1));
      let other: DateInput;
      if (args.length === 0) {
        const now = () => j.callExpression(member(j.identifier('Date'), 'now'), []);
        other = { epochMs: now, zoned: now };
      } else {
        const known = input(0);
        if ('todo' in known) return known;
        other = known;
      }
      const compare = (left: any, right: any) => ({ node: j.binaryExpression(op, left, right), kind: 'boolean' as const });
      switch (unit) {
        case 'milliseconds':
          return compare(receiver.epochMs(), other.epochMs());
        case 'years':
          return compare(member(receiver.node, 'year'), member(other.zoned(receiver.zone), 'year'));
        case 'months':
        case 'days': {
          const type = unit === 'days' ? 'PlainDate' : 'PlainYearMonth';
          const truncate = (node: any) =>
            unit === 'days' ? call(node, 'toPlainDate') : call(call(node, 'toPlainDate'), 'toPlainYearMonth');
          const [a, b] = [truncate(receiver.node), truncate(other.zoned(receiver.zone))];
          if (method === 'isSame') return { node: call(a, 'equals', [b]), kind: 'boolean' };
          return compare(builders(j).temporal(type, 'compare', [a, b]), j.numericLiteral(0));
        }
        default:
          return { todo: `${method}() is only converted for whole days, months and years, or without a unit.` };
      }
    }

    case 'isBetween': {
      if (args.length !== 2) return { todo: 'isBetween() is only converted in the form isBetween(start, end).' };
      if (receiver.node.type !== 'Identifier') return { todo: 'isBetween() is only converted when called on a variable.' };
      const from = input(0);
      const to = input(1);
      if ('todo' in from) return from;
      if ('todo' in to) return to;
      return {
        node: j.logicalExpression(
          '&&',
          j.binaryExpression('>', receiver.epochMs(), from.epochMs()),
          j.binaryExpression('<', receiver.epochMs(), to.epochMs()),
        ),
        kind: 'boolean',
      };
    }

    case 'diff': {
      if (args.length === 0) return { todo: 'diff() without arguments is not converted.' };
      const unit = args.length === 1 ? 'milliseconds' : unitOf(stringArg(1));
      if (unit === null) return { todo: 'diff() unit must be a known string literal.' };
      const precise = args.length > 2;
      if (precise && !(args.length === 3 && args[2].type === 'BooleanLiteral' && args[2].value)) {
        return { todo: 'diff() third argument must be the literal true.' };
      }
      const other = input(0);
      if ('todo' in other) return other;

      if (unit === 'milliseconds' || (precise && unit in MS_PER)) {
        const ms = j.binaryExpression('-', receiver.epochMs(), other.epochMs());
        return {
          node: unit === 'milliseconds' ? ms : j.binaryExpression('/', ms, j.numericLiteral(MS_PER[unit])),
          kind: 'number',
        };
      }
      if (precise) return { todo: `diff(..., '${stringArg(1)}', true) is not converted yet.` };
      const since = (a: any, b: any) =>
        member(call(a, 'since', [b, object({ largestUnit: unit })]), unit);
      if (unit in MS_PER) return { node: since(receiver.node, other.zoned(receiver.zone)), kind: 'number' };
      if (unit === 'days' || unit === 'weeks') {
        // Moment counts days on the wall clock. ZonedDateTime.since() differs around DST changes.
        return {
          node: since(call(receiver.node, 'toPlainDateTime'), call(other.zoned(receiver.zone), 'toPlainDateTime')),
          kind: 'number',
        };
      }
      return {
        todo: `diff(..., '${stringArg(1)}') is not converted: Moment and Temporal count months differently at month ends. Consider since() with largestUnit.`,
      };
    }

    case 'format': {
      const fmt = stringArg(0);
      switch (fmt) {
        case 'YYYY-MM-DD':
          return { node: call(call(receiver.node, 'toPlainDate'), 'toString'), kind: 'string' };
        case 'HH:mm':
          return { node: call(call(receiver.node, 'toPlainTime'), 'toString', [object({ smallestUnit: 'minute' })]), kind: 'string' };
        case 'HH:mm:ss':
          return { node: call(call(receiver.node, 'toPlainTime'), 'toString', [object({ smallestUnit: 'second' })]), kind: 'string' };
        case 'YYYY-MM-DDTHH:mm:ss':
        case 'YYYY-MM-DD[T]HH:mm:ss':
          return { node: call(call(receiver.node, 'toPlainDateTime'), 'toString', [object({ smallestUnit: 'second' })]), kind: 'string' };
        case 'YYYY':
          return { node: j.callExpression(j.identifier('String'), [member(receiver.node, 'year')]), kind: 'string' };
        default: {
          const shown = fmt !== null ? `'${fmt}'` : args.length ? '...' : '';
          return { todo: `format(${shown}) is not converted yet. Consider toLocaleString() or Intl.DateTimeFormat.` };
        }
      }
    }

    case 'toDate': {
      const ms = receiver.epochMs();
      const isNow = ms.type === 'CallExpression' && ms.callee.object?.name === 'Date' && ms.callee.property?.name === 'now';
      return { node: j.newExpression(j.identifier('Date'), isNow ? [] : [ms]), kind: 'date' };
    }
    case 'valueOf':
      return { node: receiver.epochMs(), kind: 'number' };
    case 'unix':
      return {
        node: call(j.identifier('Math'), 'floor', [j.binaryExpression('/', receiver.epochMs(), j.numericLiteral(1000))]),
        kind: 'number',
      };
    case 'toISOString':
      if (args.length) return { todo: 'toISOString(keepOffset) is not converted.' };
      return {
        node: call(call(receiver.node, 'toInstant'), 'toString', [object({ fractionalSecondDigits: j.numericLiteral(3) })]),
        kind: 'string',
      };

    // Getters. Moment months are 0-based and weekdays start on Sunday (0);
    // Temporal months are 1-based and weekdays run Monday (1) to Sunday (7).
    case 'year':
    case 'hour':
    case 'minute':
    case 'second':
    case 'millisecond':
      if (args.length) return { todo: `${method}(value) setters are not converted yet. Use .with({ ... }).` };
      return { node: member(receiver.node, method), kind: 'number' };
    case 'month':
      if (args.length) return { todo: 'month(value) setters are not converted yet. Use .with({ month }).' };
      return { node: j.binaryExpression('-', member(receiver.node, 'month'), j.numericLiteral(1)), kind: 'number' };
    case 'date':
      if (args.length) return { todo: 'date(value) setters are not converted yet. Use .with({ day }).' };
      return { node: member(receiver.node, 'day'), kind: 'number' };
    case 'day':
      if (args.length) return { todo: 'day(value) setters are not converted yet.' };
      return { node: j.binaryExpression('%', member(receiver.node, 'dayOfWeek'), j.numericLiteral(7)), kind: 'number' };

    default:
      return { todo: `.${method}() is not converted yet.` };
  }
}
