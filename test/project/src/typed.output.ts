import moment from 'moment';
import type { Order } from './model';

export function convertible(order: Order) {
  // CHECK(unmoment): this throws if order.createdAt is not a valid Date, where Moment did not.
  const created = Temporal.Instant.fromEpochMilliseconds(order.createdAt.getTime()).toZonedDateTimeISO(Temporal.Now.timeZoneId());
  // CHECK(unmoment): this throws if order.window.start is not a valid Moment object, where Moment did not.
  // CHECK(unmoment): this throws if order.dueMs is not a valid number, where Moment did not.
  const isOpen = Temporal.Now.zonedDateTimeISO().epochMilliseconds > order.window.start.valueOf() && created.epochMilliseconds < order.dueMs;
  // CHECK(unmoment): this throws if order.paidAt is not a valid Date, where Moment did not.
  if (order.paidAt) return Temporal.Instant.fromEpochMilliseconds(order.paidAt.getTime()).toZonedDateTimeISO(Temporal.Now.timeZoneId()).toPlainDate().toString();
  // CHECK(unmoment): this throws if order.updated is not a valid Date or number, where Moment did not.
  // CHECK(unmoment): this throws if order.window.start is not a valid Moment object, where Moment did not.
  return isOpen ? Temporal.Instant.fromEpochMilliseconds(new Date(order.updated).getTime()).toZonedDateTimeISO(Temporal.Now.timeZoneId()).year : created.toPlainDateTime().since(
    Temporal.Instant.fromEpochMilliseconds(order.window.start.valueOf()).toZonedDateTimeISO(Temporal.Now.timeZoneId()).toPlainDateTime(),
    { largestUnit: 'days' }
  ).days;
}

export function notCertain(order: Order) {
  // May be undefined, a string, null, or in UTC mode.
  // TODO(unmoment): can't tell whether this value is a Date, number, string or moment object. If it is a Date, give it a Date type or wrap it in new Date().
  const a = moment(order.paidAt).valueOf();
  // TODO(unmoment): this value is a string, and Moment accepts more date formats than Temporal does. Use Temporal.PlainDate.from() or Temporal.Instant.from() if you know its format.
  const b = moment(order.label).valueOf();
  // TODO(unmoment): can't tell whether this value is a Date, number, string or moment object. If it is a Date, give it a Date type or wrap it in new Date().
  const c = moment().isBefore(order.window.end);
  // TODO(unmoment): can't tell whether the copied moment object is in local time or UTC.
  const d = moment(order.window.start).format('YYYY-MM-DD');
  return [a, b, c, d];
}
