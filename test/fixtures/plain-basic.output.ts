export function tomorrow() {
  return Temporal.Now.zonedDateTimeISO().add({ days: 1 }).toPlainDate().toString();
}

export const nowMs = Temporal.Now.zonedDateTimeISO().epochMilliseconds;
export const unixSeconds = Math.floor(Temporal.Now.zonedDateTimeISO().epochMilliseconds / 1000);
export const iso = Temporal.Now.zonedDateTimeISO().toInstant().toString({ fractionalSecondDigits: 3 });
export const asDate = new Date(Temporal.Now.zonedDateTimeISO().subtract({ hours: 2 }).epochMilliseconds);
export const startOfToday = new Date(Temporal.Now.zonedDateTimeISO().startOfDay().epochMilliseconds);
export const nextQuarter = Temporal.Now.zonedDateTimeISO().add({ months: 3 }).toPlainDate().toString();
