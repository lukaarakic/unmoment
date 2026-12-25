import moment from 'moment';

const today = Temporal.Now.zonedDateTimeISO().toPlainDate().toString();
// TODO(unmoment): moment(...) with a format (parsing) is not converted yet.
const parsed = moment('2024-01-01', 'YYYY-MM-DD');
// TODO(unmoment): format('dddd, MMMM Do') is not converted yet. Consider toLocaleString() or Intl.DateTimeFormat.
const label = moment().format('dddd, MMMM Do');
const later = Temporal.Now.zonedDateTimeISO().add({ days: 3 });
