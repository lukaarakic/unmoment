const orders = [{ at: new Date(0) }];

// CHECK(unmoment): this throws if order.at is not a valid Date, where Moment did not.
export const days = orders.map((order) => Temporal.Instant.fromEpochMilliseconds(order.at.getTime()).toZonedDateTimeISO(Temporal.Now.timeZoneId()).toPlainDate().toString());
