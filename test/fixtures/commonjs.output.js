const { Temporal } = require('temporal-polyfill');
const { diff, humanize, toDuration, toZoned } = require('unmoment-runtime/polyfilled');

exports.hoursLeft = (end) => diff(toZoned(end), Temporal.Now.zonedDateTimeISO(), 'hours');
exports.length = (ms) => humanize(toDuration(ms));
