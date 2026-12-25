// CommonJS only, like Moment itself: `require()` gives the function.
const moment = require('./dist/cjs/compat/index.js').default;
module.exports = moment;
module.exports.default = moment;
