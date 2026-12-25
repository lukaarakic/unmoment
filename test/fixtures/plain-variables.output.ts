export function daysLeft(due: Date): number {
  const today = Temporal.Now.zonedDateTimeISO().startOfDay();
  // CHECK(unmoment): this throws if due is not a valid Date, where Moment did not.
  const end = Temporal.Instant.fromEpochMilliseconds(due.getTime()).toZonedDateTimeISO(Temporal.Now.timeZoneId());
  return end.toPlainDateTime().since(today.toPlainDateTime(), { largestUnit: 'days' }).days;
}

export function weekdays(from: Date, to: Date) {
  const names: number[] = [];
  // CHECK(unmoment): this throws if from is not a valid Date, where Moment did not.
  let day = Temporal.Instant.fromEpochMilliseconds(from.getTime()).toZonedDateTimeISO(Temporal.Now.timeZoneId());
  // CHECK(unmoment): this throws if to is not a valid Date, where Moment did not.
  while (Temporal.PlainDate.compare(
    day.toPlainDate(),
    Temporal.Instant.fromEpochMilliseconds(to.getTime()).toZonedDateTimeISO(Temporal.Now.timeZoneId()).toPlainDate()
  ) <= 0) {
    names.push(day.dayOfWeek % 7);
    day = day.add({ days: 1 });
  }
  return names;
}

export function latest(a: Date, b: Date) {
  // CHECK(unmoment): this throws if a is not a valid Date, where Moment did not.
  let result: Temporal.ZonedDateTime = Temporal.Instant.fromEpochMilliseconds(a.getTime()).toZonedDateTimeISO(Temporal.Now.timeZoneId());
  // CHECK(unmoment): this throws if b is not a valid Date, where Moment did not.
  if (b.getTime() > result.epochMilliseconds) result = Temporal.Instant.fromEpochMilliseconds(b.getTime()).toZonedDateTimeISO(Temporal.Now.timeZoneId());
  return new Date(result.epochMilliseconds);
}
