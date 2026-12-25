import moment from 'moment';
import type { Order } from './model';

export function convertible(order: Order) {
  const created = moment(order.createdAt);
  const isOpen = moment().isAfter(order.window.start) && created.isBefore(order.dueMs);
  if (order.paidAt) return moment(order.paidAt).format('YYYY-MM-DD');
  return isOpen ? moment(order.updated).year() : created.diff(order.window.start, 'days');
}

export function notCertain(order: Order) {
  // May be undefined, a string, null, or in UTC mode.
  const a = moment(order.paidAt).valueOf();
  const b = moment(order.label).valueOf();
  const c = moment().isBefore(order.window.end);
  const d = moment(order.window.start).format('YYYY-MM-DD');
  return [a, b, c, d];
}
