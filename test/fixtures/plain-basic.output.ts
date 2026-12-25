export function tomorrow() {
  return Temporal.Now.zonedDateTimeISO().add({ days: 1 }).toPlainDate().toString();
}

export const nowMs = Date.now();
export const unixSeconds = Math.floor(Date.now() / 1000);
export const iso = Temporal.Now.zonedDateTimeISO().toInstant().toString({ fractionalSecondDigits: 3 });
export const asDate = new Date(Temporal.Now.zonedDateTimeISO().subtract({ hours: 2 }).epochMilliseconds);
export const startOfToday = new Date(Temporal.Now.zonedDateTimeISO().startOfDay().epochMilliseconds);
export const nextQuarter = Temporal.Now.zonedDateTimeISO().add({ months: 3 }).toPlainDate().toString();
