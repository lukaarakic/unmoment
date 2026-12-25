const month = Temporal.Now.zonedDateTimeISO().month - 1;
const weekday = Temporal.Now.zonedDateTimeISO().dayOfWeek % 7;
const dayOfMonth = Temporal.Now.zonedDateTimeISO().day;
const year = Temporal.Now.zonedDateTimeISO().year;
