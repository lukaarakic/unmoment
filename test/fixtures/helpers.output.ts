import moment from 'unmoment-runtime/compat';
import { formatDate as formatDate_, fromNow, isBefore, parseDate, startOf, toDate, toZoned } from 'unmoment-runtime';

export function label(date: string | null) {
  let day = toZoned(date);
  if (day === null) return 'No date';
  day = startOf(day, 'day');
  return `${formatDate_(day, 'dddd, MMMM Do YYYY')} (${fromNow(day)})`;
}

export function isLate(due: Date, format: string) {
  const formatDate = (text: string) => text.trim();
  return isBefore(toZoned(due), Temporal.Now.zonedDateTimeISO(), 'day') ? formatDate(formatDate_(toZoned(due), format)) : '';
}

export function parse(text: string) {
  const parsed = parseDate(text, 'DD/MM/YYYY', true);
  return (parsed !== null) ? toDate(parsed) : null;
}

export function snooze(until: string) {
  // TODO(unmoment): 'now' stays a Moment object: this chain changes 'now' in place and also uses the result. Use now.clone() if that was not intended.
  const now = moment();
  return isBefore(toZoned(until), now.add(30, 'minutes'));
}
