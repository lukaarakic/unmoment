'use strict';
const fs = require('fs'),
  moment = require('moment');

module.exports = () => fs.writeFileSync('stamp', moment().toISOString());
