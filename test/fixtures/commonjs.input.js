const moment = require('moment');

exports.hoursLeft = (end) => moment(end).diff(moment(), 'hours');
exports.length = (ms) => moment.duration(ms).humanize();
