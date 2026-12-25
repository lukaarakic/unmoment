const { diff, humanize, toDuration } = require('unmoment-runtime/polyfilled');

exports.hoursLeft = (end) => diff(end, Date.now(), 'hours');
exports.length = (ms) => humanize(toDuration(ms));
