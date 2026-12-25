import moment, { Moment } from 'moment';

export function daysLeft(due: Date): number {
  const today = moment().startOf('day');
  const end = moment(due);
  return end.diff(today, 'days');
}

export function weekdays(from: Date, to: Date) {
  const names: number[] = [];
  const day = moment(from);
  while (day.isSameOrBefore(to, 'day')) {
    names.push(day.day());
    day.add(1, 'day');
  }
  return names;
}

export function latest(a: Date, b: Date) {
  let result: Moment = moment(a);
  if (moment(b).isAfter(result)) result = moment(b);
  return result.toDate();
}
