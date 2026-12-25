import moment from 'moment';

declare function save(m: moment.Moment): void;

export function unknownType(date) {
  return moment(date).format('YYYY-MM-DD');
}

export function passedOn() {
  const later = moment().add(3, 'days');
  save(later);
  return later.format('YYYY-MM-DD');
}

export function oneUnsupportedUse() {
  const later = moment().add(3, 'days');
  return later.isAfter(moment()) ? later.fromNow() : later.format('YYYY-MM-DD');
}

export function sharedObject(d: Date) {
  const start = moment(d);
  const end = start.add(1, 'day');
  return [start.valueOf(), end.valueOf()];
}

export function maybeMoment(d: Date, flag: boolean) {
  let m = moment(d);
  if (flag) m = null;
  return m && m.valueOf();
}

export function changesAndReads(d: Date) {
  const m = moment(d);
  const next = m.add(1, 'day').valueOf();
  return [m.valueOf(), next];
}

export const exported = moment();
export const age = (born: Date) => moment().diff(born, 'years');
export const utc = moment.utc().format();

export function shadowed(moment: () => { format(f: string): string }) {
  return moment().format('YYYY');
}

moment.now = () => 0;

export function unknownAmount(days: number) {
  const later = moment().add(days + 1, 'day');
  let other = moment();
  if (days) other = moment().add(days, 'day');
  return [later.year(), later.month(), other.date()];
}
