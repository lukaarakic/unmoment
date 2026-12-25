import moment from 'moment';

export function label(date: string | null) {
  const day = moment(date);
  if (!day.isValid()) return 'No date';
  day.startOf('day');
  return `${day.format('dddd, MMMM Do YYYY')} (${day.fromNow()})`;
}

export function isLate(due: Date, format: string) {
  const formatDate = (text: string) => text.trim();
  return moment(due).isBefore(moment(), 'day') ? formatDate(moment(due).format(format)) : '';
}

export function parse(text: string) {
  const parsed = moment(text, 'DD/MM/YYYY', true);
  return parsed.isValid() ? parsed.toDate() : null;
}

export function snooze(until: string) {
  const now = moment();
  return moment(until).isBefore(now.add(30, 'minutes'));
}
