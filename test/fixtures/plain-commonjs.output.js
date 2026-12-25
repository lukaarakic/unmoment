'use strict';
const fs = require('fs');
const { Temporal } = require('temporal-polyfill');

module.exports = () => fs.writeFileSync('stamp', Temporal.Now.zonedDateTimeISO().toInstant().toString({ fractionalSecondDigits: 3 }));
