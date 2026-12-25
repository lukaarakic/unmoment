import moment from 'moment';

declare function save(m: moment.Moment): void;

export function unknownType(date) {
  // TODO(unmoment): can't tell whether 'date' is a Date, number, string or moment object. If it is a Date, give it a Date type or wrap it in new Date().
  return moment(date).format('YYYY-MM-DD');
}

export function passedOn() {
  // TODO(unmoment): 'later' stays a Moment object: a moment object is passed to a function. Moment and Temporal objects are not interchangeable, so the code that receives it has to change too.
  const later = moment().add(3, 'days');
  save(later);
  return later.format('YYYY-MM-DD');
}

export function oneUnsupportedUse() {
  // TODO(unmoment): 'later' stays a Moment object: .fromNow() is not converted yet.
  const later = moment().add(3, 'days');
  // TODO(unmoment): 'later' stays a Moment object.
  return later.isAfter(moment()) ? later.fromNow() : later.format('YYYY-MM-DD');
}

export function sharedObject(d: Date) {
  // TODO(unmoment): 'start' stays a Moment object: it would throw if d is not a valid Date. Use --trust-types if it always is.
  const start = moment(d);
  const end = start.add(1, 'day');
  return [start.valueOf(), end.valueOf()];
}

export function maybeMoment(d: Date, flag: boolean) {
  // TODO(unmoment): 'm' stays a Moment object: it would throw if d is not a valid Date. Use --trust-types if it always is.
  let m = moment(d);
  if (flag) m = null;
  return m && m.valueOf();
}

export function changesAndReads(d: Date) {
  // TODO(unmoment): 'm' stays a Moment object: it would throw if d is not a valid Date. Use --trust-types if it always is.
  const m = moment(d);
  const next = m.add(1, 'day').valueOf();
  return [m.valueOf(), next];
}

// TODO(unmoment): 'exported' stays a Moment object: it is exported.
export const exported = moment();
// TODO(unmoment): diff(..., 'years') is not converted: Moment and Temporal count months differently at month ends. Consider since() with largestUnit.
export const age = (born: Date) => moment().diff(born, 'years');
// TODO(unmoment): format() is not converted yet. Consider toLocaleString() or Intl.DateTimeFormat.
export const utc = moment.utc().format();

export function shadowed(moment: () => { format(f: string): string }) {
  return moment().format('YYYY');
}

// TODO(unmoment): converted code ignores moment.now, in this file and in others. Fake the global Date instead.
moment.now = () => 0;

export function unknownAmount(days: number) {
  // TODO(unmoment): 'later' stays a Moment object: it would throw if days + 1 is not a valid whole number. Use --trust-types if it always is.
  const later = moment().add(days + 1, 'day');
  // TODO(unmoment): 'other' stays a Moment object: it would throw if days is not a valid whole number. Use --trust-types if it always is.
  let other = moment();
  // TODO(unmoment): 'other' stays a Moment object: it would throw if days is not a valid whole number. Use --trust-types if it always is.
  if (days) other = moment().add(days, 'day');
  return [later.year(), later.month(), other.date()];
}
