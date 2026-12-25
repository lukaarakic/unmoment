/**
 * Languages: everything `moment.defineLocale()` and the language files of Moment need.
 * Ported from Moment.js (MIT, (c) JS Foundation and other contributors) with as few changes as possible.
 */
import { MONTHS, WEEKDAYS } from '../names.js';

const hasOwnProp = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const { isArray } = Array;
const isFunction = (value) => typeof value === 'function';
const isObject = (value) => Object.prototype.toString.call(value) === '[object Object]';
const { indexOf } = Array.prototype;
const extend = Object.assign;
const regexEscape = (text) => text.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
const matchWord =
  /[0-9]{0,256}['a-z\u00A0-\u05FF\u0700-\uD7FF\uF900-\uFDCF\uFDF0-\uFF07\uFF10-\uFFEF]{1,256}|[\u0600-\u06FF\/]{1,256}(\s*?[\u0600-\u06FF]{1,256}){1,2}/i;
const formattingTokens =
  /(\[[^\[]*\])|(\\)?([Hh]mm(ss)?|Mo|MM?M?M?|Do|DDDo|DD?D?D?|ddd?d?|do?|w[o|w]?|W[o|W]?|Qo?|N{1,5}|YYYYYY|YYYYY|YYYY|YY|y{2,4}|yo?|gg(ggg?)?|GG(GGG?)?|e|E|a|A|hh?|HH?|kk?|mm?|ss?|S{1,9}|x|X|zz?|ZZ?|.)/g;

/** Set by the main file: makes a date, and reports the use of something Moment calls deprecated. */
let createUTC;
let createLocal;
let deprecateSimple = () => {};
export function connect(functions) {
  ({ createUTC, createLocal, deprecateSimple } = functions);
}

export function Locale(config) {
  if (config != null) {
    this.set(config);
  }
}
const proto = Locale.prototype;

// ---- Months ----

var defaultLocaleMonths =
    MONTHS,
  defaultLocaleMonthsShort =
    MONTHS.map((name) => name.slice(0, 3)),
  MONTHS_IN_FORMAT = /D[oD]?(\[[^\[\]]*\]|\s)+MMMM?/,
  defaultMonthsShortRegex = matchWord,
  defaultMonthsRegex = matchWord,
  monthsParseProperties = [
    'monthsParse',
    'longMonthsParse',
    'shortMonthsParse',
    'monthsRegex',
    'monthsShortRegex',
    'monthsStrictRegex',
    'monthsShortStrictRegex',
  ];

function clearMonthsParseCache(locale, config) {
  var i, prop;
  for (i = 0; i < monthsParseProperties.length; i++) {
    prop = monthsParseProperties[i];
    if (!hasOwnProp(config, prop)) {
      delete locale['_' + prop];
    }
  }
}

function localeMonths(m, format) {
  if (!m) {
    return isArray(this._months)
      ? this._months
      : this._months['standalone'];
  }
  return isArray(this._months)
    ? this._months[m.month()]
    : this._months[
        (this._months.isFormat || MONTHS_IN_FORMAT).test(format)
          ? 'format'
          : 'standalone'
      ][m.month()];
}

function localeMonthsShort(m, format) {
  if (!m) {
    return isArray(this._monthsShort)
      ? this._monthsShort
      : this._monthsShort['standalone'];
  }
  return isArray(this._monthsShort)
    ? this._monthsShort[m.month()]
    : this._monthsShort[
        MONTHS_IN_FORMAT.test(format) ? 'format' : 'standalone'
      ][m.month()];
}

function handleStrictMonthParse(monthName, format, strict) {
  var i,
    ii,
    mom,
    llc = monthName.toLocaleLowerCase();
  if (!this._monthsParse) {
    // this is not used
    this._monthsParse = [];
    this._longMonthsParse = [];
    this._shortMonthsParse = [];
    for (i = 0; i < 12; ++i) {
      mom = createUTC([2000, i]);
      this._shortMonthsParse[i] = this.monthsShort(
        mom,
        ''
      ).toLocaleLowerCase();
      this._longMonthsParse[i] = this.months(mom, '').toLocaleLowerCase();
    }
  }

  if (strict) {
    if (format === 'MMM') {
      ii = indexOf.call(this._shortMonthsParse, llc);
      return ii !== -1 ? ii : null;
    } else {
      ii = indexOf.call(this._longMonthsParse, llc);
      return ii !== -1 ? ii : null;
    }
  } else {
    if (format === 'MMM') {
      ii = indexOf.call(this._shortMonthsParse, llc);
      if (ii !== -1) {
        return ii;
      }
      ii = indexOf.call(this._longMonthsParse, llc);
      return ii !== -1 ? ii : null;
    } else {
      ii = indexOf.call(this._longMonthsParse, llc);
      if (ii !== -1) {
        return ii;
      }
      ii = indexOf.call(this._shortMonthsParse, llc);
      return ii !== -1 ? ii : null;
    }
  }
}

function localeMonthsParse(monthName, format, strict) {
  var i, mom, regex;

  if (this._monthsParseExact) {
    return handleStrictMonthParse.call(this, monthName, format, strict);
  }

  if (!this._monthsParse) {
    this._monthsParse = [];
    this._longMonthsParse = [];
    this._shortMonthsParse = [];
  }

  // TODO: add sorting
  // Sorting makes sure if one month (or abbr) is a prefix of another
  // see sorting in computeMonthsParse
  for (i = 0; i < 12; i++) {
    // make the regex if we don't have it already
    mom = createUTC([2000, i]);
    if (strict && !this._longMonthsParse[i]) {
      this._longMonthsParse[i] = new RegExp(
        '^' + this.months(mom, '').replace('.', '') + '$',
        'i'
      );
      this._shortMonthsParse[i] = new RegExp(
        '^' + this.monthsShort(mom, '').replace('.', '') + '$',
        'i'
      );
    }
    if (!strict && !this._monthsParse[i]) {
      regex =
        '^' + this.months(mom, '') + '|^' + this.monthsShort(mom, '');
      this._monthsParse[i] = new RegExp(regex.replace('.', ''), 'i');
    }
    // test the regex
    if (
      strict &&
      format === 'MMMM' &&
      this._longMonthsParse[i].test(monthName)
    ) {
      return i;
    } else if (
      strict &&
      format === 'MMM' &&
      this._shortMonthsParse[i].test(monthName)
    ) {
      return i;
    } else if (!strict && this._monthsParse[i].test(monthName)) {
      return i;
    }
  }
}

function monthsShortRegex(isStrict) {
  if (this._monthsParseExact) {
    if (!hasOwnProp(this, '_monthsRegex')) {
      computeMonthsParse.call(this);
    }
    if (isStrict) {
      return this._monthsShortStrictRegex;
    } else {
      return this._monthsShortRegex;
    }
  } else {
    if (!hasOwnProp(this, '_monthsShortRegex')) {
      this._monthsShortRegex = defaultMonthsShortRegex;
    }
    return this._monthsShortStrictRegex && isStrict
      ? this._monthsShortStrictRegex
      : this._monthsShortRegex;
  }
}

function monthsRegex(isStrict) {
  if (this._monthsParseExact) {
    if (!hasOwnProp(this, '_monthsRegex')) {
      computeMonthsParse.call(this);
    }
    if (isStrict) {
      return this._monthsStrictRegex;
    } else {
      return this._monthsRegex;
    }
  } else {
    if (!hasOwnProp(this, '_monthsRegex')) {
      this._monthsRegex = defaultMonthsRegex;
    }
    return this._monthsStrictRegex && isStrict
      ? this._monthsStrictRegex
      : this._monthsRegex;
  }
}

function computeMonthsParse() {
  function cmpLenRev(a, b) {
    return b.length - a.length;
  }

  var shortPieces = [],
    longPieces = [],
    mixedPieces = [],
    i,
    mom,
    shortP,
    longP;
  for (i = 0; i < 12; i++) {
    // make the regex if we don't have it already
    mom = createUTC([2000, i]);
    shortP = regexEscape(this.monthsShort(mom, ''));
    longP = regexEscape(this.months(mom, ''));
    shortPieces.push(shortP);
    longPieces.push(longP);
    mixedPieces.push(longP);
    mixedPieces.push(shortP);
  }
  // Sorting makes sure if one month (or abbr) is a prefix of another it
  // will match the longer piece.
  shortPieces.sort(cmpLenRev);
  longPieces.sort(cmpLenRev);
  mixedPieces.sort(cmpLenRev);

  this._monthsRegex = new RegExp('^(' + mixedPieces.join('|') + ')', 'i');
  this._monthsShortRegex = this._monthsRegex;
  this._monthsStrictRegex = new RegExp(
    '^(' + longPieces.join('|') + ')',
    'i'
  );
  this._monthsShortStrictRegex = new RegExp(
    '^(' + shortPieces.join('|') + ')',
    'i'
  );
}

// ---- Days of the week ----

var defaultLocaleWeekdays =
    WEEKDAYS,
  defaultLocaleWeekdaysShort = WEEKDAYS.map((name) => name.slice(0, 3)),
  defaultLocaleWeekdaysMin = WEEKDAYS.map((name) => name.slice(0, 2)),
  defaultWeekdaysRegex = matchWord,
  defaultWeekdaysShortRegex = matchWord,
  defaultWeekdaysMinRegex = matchWord,
  weekdaysParseProperties = [
    'weekdaysParse',
    'fullWeekdaysParse',
    'shortWeekdaysParse',
    'minWeekdaysParse',
    'weekdaysRegex',
    'weekdaysShortRegex',
    'weekdaysMinRegex',
    'weekdaysStrictRegex',
    'weekdaysShortStrictRegex',
    'weekdaysMinStrictRegex',
  ];

function shiftWeekdays(ws, n) {
  return ws.slice(n, 7).concat(ws.slice(0, n));
}

function clearWeekdaysParseCache(locale, config) {
  var i, prop;
  for (i = 0; i < weekdaysParseProperties.length; i++) {
    prop = weekdaysParseProperties[i];
    if (!hasOwnProp(config, prop)) {
      delete locale['_' + prop];
    }
  }
}

function localeWeekdays(m, format) {
  var weekdays = isArray(this._weekdays)
    ? this._weekdays
    : this._weekdays[
        m && m !== true && this._weekdays.isFormat.test(format)
          ? 'format'
          : 'standalone'
      ];
  return m === true
    ? shiftWeekdays(weekdays, this._week.dow)
    : m
      ? weekdays[m.day()]
      : weekdays;
}

function localeWeekdaysShort(m) {
  return m === true
    ? shiftWeekdays(this._weekdaysShort, this._week.dow)
    : m
      ? this._weekdaysShort[m.day()]
      : this._weekdaysShort;
}

function localeWeekdaysMin(m) {
  return m === true
    ? shiftWeekdays(this._weekdaysMin, this._week.dow)
    : m
      ? this._weekdaysMin[m.day()]
      : this._weekdaysMin;
}

function handleStrictWeekdayParse(weekdayName, format, strict) {
  var i,
    ii,
    mom,
    llc = weekdayName.toLocaleLowerCase();
  if (!this._weekdaysParse) {
    this._weekdaysParse = [];
    this._shortWeekdaysParse = [];
    this._minWeekdaysParse = [];

    for (i = 0; i < 7; ++i) {
      mom = createUTC([2000, 1]).day(i);
      this._minWeekdaysParse[i] = this.weekdaysMin(
        mom,
        ''
      ).toLocaleLowerCase();
      this._shortWeekdaysParse[i] = this.weekdaysShort(
        mom,
        ''
      ).toLocaleLowerCase();
      this._weekdaysParse[i] = this.weekdays(mom, '').toLocaleLowerCase();
    }
  }

  if (strict) {
    if (format === 'dddd') {
      ii = indexOf.call(this._weekdaysParse, llc);
      return ii !== -1 ? ii : null;
    } else if (format === 'ddd') {
      ii = indexOf.call(this._shortWeekdaysParse, llc);
      return ii !== -1 ? ii : null;
    } else {
      ii = indexOf.call(this._minWeekdaysParse, llc);
      return ii !== -1 ? ii : null;
    }
  } else {
    if (format === 'dddd') {
      ii = indexOf.call(this._weekdaysParse, llc);
      if (ii !== -1) {
        return ii;
      }
      ii = indexOf.call(this._shortWeekdaysParse, llc);
      if (ii !== -1) {
        return ii;
      }
      ii = indexOf.call(this._minWeekdaysParse, llc);
      return ii !== -1 ? ii : null;
    } else if (format === 'ddd') {
      ii = indexOf.call(this._shortWeekdaysParse, llc);
      if (ii !== -1) {
        return ii;
      }
      ii = indexOf.call(this._weekdaysParse, llc);
      if (ii !== -1) {
        return ii;
      }
      ii = indexOf.call(this._minWeekdaysParse, llc);
      return ii !== -1 ? ii : null;
    } else {
      ii = indexOf.call(this._minWeekdaysParse, llc);
      if (ii !== -1) {
        return ii;
      }
      ii = indexOf.call(this._weekdaysParse, llc);
      if (ii !== -1) {
        return ii;
      }
      ii = indexOf.call(this._shortWeekdaysParse, llc);
      return ii !== -1 ? ii : null;
    }
  }
}

function localeWeekdaysParse(weekdayName, format, strict) {
  var i, mom, regex;

  if (this._weekdaysParseExact) {
    return handleStrictWeekdayParse.call(this, weekdayName, format, strict);
  }

  if (!this._weekdaysParse) {
    this._weekdaysParse = [];
    this._minWeekdaysParse = [];
    this._shortWeekdaysParse = [];
    this._fullWeekdaysParse = [];
  }

  for (i = 0; i < 7; i++) {
    // make the regex if we don't have it already

    mom = createUTC([2000, 1]).day(i);
    if (strict && !this._fullWeekdaysParse[i]) {
      this._fullWeekdaysParse[i] = new RegExp(
        '^' + this.weekdays(mom, '').replace('.', '\\.?') + '$',
        'i'
      );
      this._shortWeekdaysParse[i] = new RegExp(
        '^' + this.weekdaysShort(mom, '').replace('.', '\\.?') + '$',
        'i'
      );
      this._minWeekdaysParse[i] = new RegExp(
        '^' + this.weekdaysMin(mom, '').replace('.', '\\.?') + '$',
        'i'
      );
    }
    if (!this._weekdaysParse[i]) {
      regex =
        '^' +
        this.weekdays(mom, '') +
        '|^' +
        this.weekdaysShort(mom, '') +
        '|^' +
        this.weekdaysMin(mom, '');
      this._weekdaysParse[i] = new RegExp(regex.replace('.', ''), 'i');
    }
    // test the regex
    if (
      strict &&
      format === 'dddd' &&
      this._fullWeekdaysParse[i].test(weekdayName)
    ) {
      return i;
    } else if (
      strict &&
      format === 'ddd' &&
      this._shortWeekdaysParse[i].test(weekdayName)
    ) {
      return i;
    } else if (
      strict &&
      format === 'dd' &&
      this._minWeekdaysParse[i].test(weekdayName)
    ) {
      return i;
    } else if (!strict && this._weekdaysParse[i].test(weekdayName)) {
      return i;
    }
  }
}

function weekdaysRegex(isStrict) {
  if (this._weekdaysParseExact) {
    if (!hasOwnProp(this, '_weekdaysRegex')) {
      computeWeekdaysParse.call(this);
    }
    if (isStrict) {
      return this._weekdaysStrictRegex;
    } else {
      return this._weekdaysRegex;
    }
  } else {
    if (!hasOwnProp(this, '_weekdaysRegex')) {
      this._weekdaysRegex = defaultWeekdaysRegex;
    }
    return this._weekdaysStrictRegex && isStrict
      ? this._weekdaysStrictRegex
      : this._weekdaysRegex;
  }
}

function weekdaysShortRegex(isStrict) {
  if (this._weekdaysParseExact) {
    if (!hasOwnProp(this, '_weekdaysRegex')) {
      computeWeekdaysParse.call(this);
    }
    if (isStrict) {
      return this._weekdaysShortStrictRegex;
    } else {
      return this._weekdaysShortRegex;
    }
  } else {
    if (!hasOwnProp(this, '_weekdaysShortRegex')) {
      this._weekdaysShortRegex = defaultWeekdaysShortRegex;
    }
    return this._weekdaysShortStrictRegex && isStrict
      ? this._weekdaysShortStrictRegex
      : this._weekdaysShortRegex;
  }
}

function weekdaysMinRegex(isStrict) {
  if (this._weekdaysParseExact) {
    if (!hasOwnProp(this, '_weekdaysRegex')) {
      computeWeekdaysParse.call(this);
    }
    if (isStrict) {
      return this._weekdaysMinStrictRegex;
    } else {
      return this._weekdaysMinRegex;
    }
  } else {
    if (!hasOwnProp(this, '_weekdaysMinRegex')) {
      this._weekdaysMinRegex = defaultWeekdaysMinRegex;
    }
    return this._weekdaysMinStrictRegex && isStrict
      ? this._weekdaysMinStrictRegex
      : this._weekdaysMinRegex;
  }
}

function computeWeekdaysParse() {
  function cmpLenRev(a, b) {
    return b.length - a.length;
  }

  var minPieces = [],
    shortPieces = [],
    longPieces = [],
    mixedPieces = [],
    i,
    mom,
    minp,
    shortp,
    longp;
  for (i = 0; i < 7; i++) {
    // make the regex if we don't have it already
    mom = createUTC([2000, 1]).day(i);
    minp = regexEscape(this.weekdaysMin(mom, ''));
    shortp = regexEscape(this.weekdaysShort(mom, ''));
    longp = regexEscape(this.weekdays(mom, ''));
    minPieces.push(minp);
    shortPieces.push(shortp);
    longPieces.push(longp);
    mixedPieces.push(minp);
    mixedPieces.push(shortp);
    mixedPieces.push(longp);
  }
  // Sorting makes sure if one weekday (or abbr) is a prefix of another it
  // will match the longer piece.
  minPieces.sort(cmpLenRev);
  shortPieces.sort(cmpLenRev);
  longPieces.sort(cmpLenRev);
  mixedPieces.sort(cmpLenRev);

  this._weekdaysRegex = new RegExp('^(' + mixedPieces.join('|') + ')', 'i');
  this._weekdaysShortRegex = this._weekdaysRegex;
  this._weekdaysMinRegex = this._weekdaysRegex;

  this._weekdaysStrictRegex = new RegExp(
    '^(' + longPieces.join('|') + ')',
    'i'
  );
  this._weekdaysShortStrictRegex = new RegExp(
    '^(' + shortPieces.join('|') + ')',
    'i'
  );
  this._weekdaysMinStrictRegex = new RegExp(
    '^(' + minPieces.join('|') + ')',
    'i'
  );
}

// ---- Eras ----

function localeEras(m, format) {
  var i,
    l,
    date,
    eras = this._eras || getLocale('en')._eras;
  for (i = 0, l = eras.length; i < l; ++i) {
    switch (typeof eras[i].since) {
      case 'string':
        // truncate time
        date = createLocal(eras[i].since).startOf('day');
        eras[i].since = date.valueOf();
        break;
    }

    switch (typeof eras[i].until) {
      case 'undefined':
        eras[i].until = +Infinity;
        break;
      case 'string':
        // truncate time
        date = createLocal(eras[i].until).startOf('day').valueOf();
        eras[i].until = date.valueOf();
        break;
    }
  }
  return eras;
}

function localeErasParse(eraName, format, strict) {
  var i,
    l,
    eras = this.eras(),
    name,
    abbr,
    narrow;
  eraName = eraName.toUpperCase();

  for (i = 0, l = eras.length; i < l; ++i) {
    name = eras[i].name.toUpperCase();
    abbr = eras[i].abbr.toUpperCase();
    narrow = eras[i].narrow.toUpperCase();

    if (strict) {
      switch (format) {
        case 'N':
        case 'NN':
        case 'NNN':
          if (abbr === eraName) {
            return eras[i];
          }
          break;

        case 'NNNN':
          if (name === eraName) {
            return eras[i];
          }
          break;

        case 'NNNNN':
          if (narrow === eraName) {
            return eras[i];
          }
          break;
      }
    } else if ([name, abbr, narrow].indexOf(eraName) >= 0) {
      return eras[i];
    }
  }
}

function localeErasConvertYear(era, year) {
  var dir = era.since <= era.until ? +1 : -1;
  if (year === undefined) {
    return createLocal(era.since).year();
  } else {
    return createLocal(era.since).year() + (year - era.offset) * dir;
  }
}

function erasNameRegex(isStrict) {
  if (!hasOwnProp(this, '_erasNameRegex')) {
    computeErasParse.call(this);
  }
  return isStrict ? this._erasNameRegex : this._erasRegex;
}

function erasAbbrRegex(isStrict) {
  if (!hasOwnProp(this, '_erasAbbrRegex')) {
    computeErasParse.call(this);
  }
  return isStrict ? this._erasAbbrRegex : this._erasRegex;
}

function erasNarrowRegex(isStrict) {
  if (!hasOwnProp(this, '_erasNarrowRegex')) {
    computeErasParse.call(this);
  }
  return isStrict ? this._erasNarrowRegex : this._erasRegex;
}

function computeErasParse() {
  var abbrPieces = [],
    namePieces = [],
    narrowPieces = [],
    mixedPieces = [],
    i,
    l,
    erasName,
    erasAbbr,
    erasNarrow,
    eras = this.eras();

  for (i = 0, l = eras.length; i < l; ++i) {
    erasName = regexEscape(eras[i].name);
    erasAbbr = regexEscape(eras[i].abbr);
    erasNarrow = regexEscape(eras[i].narrow);

    namePieces.push(erasName);
    abbrPieces.push(erasAbbr);
    narrowPieces.push(erasNarrow);
    mixedPieces.push(erasName);
    mixedPieces.push(erasAbbr);
    mixedPieces.push(erasNarrow);
  }

  this._erasRegex = new RegExp('^(' + mixedPieces.join('|') + ')', 'i');
  this._erasNameRegex = new RegExp('^(' + namePieces.join('|') + ')', 'i');
  this._erasAbbrRegex = new RegExp('^(' + abbrPieces.join('|') + ')', 'i');
  this._erasNarrowRegex = new RegExp(
    '^(' + narrowPieces.join('|') + ')',
    'i'
  );
}

// ---- Formats, calendar and relative time ----

var defaultLongDateFormat = {
  LTS: 'h:mm:ss A',
  LT: 'h:mm A',
  L: 'MM/DD/YYYY',
  LL: 'MMMM D, YYYY',
  LLL: 'MMMM D, YYYY h:mm A',
  LLLL: 'dddd, MMMM D, YYYY h:mm A',
};

function longDateFormat(key) {
  var format = this._longDateFormat[key],
    formatUpper = this._longDateFormat[key.toUpperCase()],
    formatCache = this._longDateFormatCache;

  if (format || !formatUpper) {
    return format;
  }

  if (
    formatCache &&
    formatCache[key] &&
    formatCache[key].formatUpper === formatUpper
  ) {
    return formatCache[key].format;
  }

  format = formatUpper
    .match(formattingTokens)
    .map(function (tok) {
      if (
        tok === 'MMMM' ||
        tok === 'MM' ||
        tok === 'DD' ||
        tok === 'dddd'
      ) {
        return tok.slice(1);
      }
      return tok;
    })
    .join('');

  if (!formatCache) {
    formatCache = this._longDateFormatCache = {};
  }
  formatCache[key] = {
    formatUpper: formatUpper,
    format: format,
  };
  return format;
}

var defaultCalendar = {
  sameDay: '[Today at] LT',
  nextDay: '[Tomorrow at] LT',
  nextWeek: 'dddd [at] LT',
  lastDay: '[Yesterday at] LT',
  lastWeek: '[Last] dddd [at] LT',
  sameElse: 'L',
};

function calendar(key, mom, now) {
  var output = this._calendar[key] || this._calendar['sameElse'];
  return isFunction(output) ? output.call(mom, now) : output;
}

var defaultRelativeTime = {
  future: 'in %s',
  past: '%s ago',
  s: 'a few seconds',
  ss: '%d seconds',
  m: 'a minute',
  mm: '%d minutes',
  h: 'an hour',
  hh: '%d hours',
  d: 'a day',
  dd: '%d days',
  w: 'a week',
  ww: '%d weeks',
  M: 'a month',
  MM: '%d months',
  y: 'a year',
  yy: '%d years',
};

function relativeTimeWithoutPostformat(
  number,
  withoutSuffix,
  string,
  isFuture
) {
  var output = this._relativeTime[string];
  return isFunction(output)
    ? output(number, withoutSuffix, string, isFuture)
    : output.replace(/%d/i, number);
}

function relativeTime(number, withoutSuffix, string, isFuture) {
  return this.postformat(
    relativeTimeWithoutPostformat.call(
      this,
      number,
      withoutSuffix,
      string,
      isFuture
    )
  );
}

function pastFutureWithoutPostformat(diff, output) {
  var format = this._relativeTime[diff > 0 ? 'future' : 'past'];
  return isFunction(format) ? format(output) : format.replace(/%s/i, output);
}

function pastFuture(diff, output) {
  return this.postformat(
    pastFutureWithoutPostformat.call(this, diff, output)
  );
}

function set(config) {
  var prop, i;
  clearMonthsParseCache(this, config);
  clearWeekdaysParseCache(this, config);
  for (i in config) {
    if (hasOwnProp(config, i)) {
      prop = config[i];
      if (isFunction(prop)) {
        this[i] = prop;
      } else {
        this['_' + i] = prop;
      }
    }
  }
  this._config = config;
  // Lenient ordinal parsing accepts just a number in addition to
  // number + (possibly) stuff coming from _dayOfMonthOrdinalParse.
  // TODO: Remove "ordinalParse" fallback in next major release.
  this._dayOfMonthOrdinalParseLenient = new RegExp(
    (this._dayOfMonthOrdinalParse.source || this._ordinalParse.source) +
      '|' +
      /\d{1,2}/.source
  );
}

function mergeConfigs(parentConfig, childConfig) {
  var res = extend({}, parentConfig),
    prop;
  for (prop in childConfig) {
    if (hasOwnProp(childConfig, prop)) {
      if (isObject(parentConfig[prop]) && isObject(childConfig[prop])) {
        res[prop] = {};
        extend(res[prop], parentConfig[prop]);
        extend(res[prop], childConfig[prop]);
      } else if (childConfig[prop] != null) {
        res[prop] = childConfig[prop];
      } else {
        delete res[prop];
      }
    }
  }
  for (prop in parentConfig) {
    if (
      hasOwnProp(parentConfig, prop) &&
      !hasOwnProp(childConfig, prop) &&
      isObject(parentConfig[prop])
    ) {
      // make sure changes to properties don't modify parent config
      res[prop] = extend({}, res[prop]);
    }
  }
  return res;
}

Object.assign(proto, {
  calendar, longDateFormat, relativeTime, pastFuture, set,
  invalidDate() { return this._invalidDate; },
  ordinal(number) { return this._ordinal.replace('%d', number); },
  preparse: (text) => text,
  postformat: (text) => text,
  eras: localeEras, erasParse: localeErasParse, erasConvertYear: localeErasConvertYear,
  erasAbbrRegex, erasNameRegex, erasNarrowRegex,
  months: localeMonths, monthsShort: localeMonthsShort, monthsParse: localeMonthsParse, monthsRegex, monthsShortRegex,
  week(date) { return date.clone().locale(this._abbr).week(); },
  firstDayOfYear() { return this._week.doy; },
  firstDayOfWeek() { return this._week.dow; },
  weekdays: localeWeekdays, weekdaysMin: localeWeekdaysMin, weekdaysShort: localeWeekdaysShort,
  weekdaysParse: localeWeekdaysParse, weekdaysRegex, weekdaysShortRegex, weekdaysMinRegex,
  isPM: (input) => (input + '').toLowerCase().charAt(0) === 'p',
  meridiem: (hours, minutes, isLower) => (hours > 11 ? (isLower ? 'pm' : 'PM') : isLower ? 'am' : 'AM'),
});

const baseConfig = {
  calendar: defaultCalendar,
  longDateFormat: defaultLongDateFormat,
  invalidDate: 'Invalid date',
  ordinal: '%d',
  dayOfMonthOrdinalParse: /\d{1,2}/,
  relativeTime: defaultRelativeTime,
  months: defaultLocaleMonths,
  monthsShort: defaultLocaleMonthsShort,
  week: { dow: 0, doy: 6 },
  weekdays: defaultLocaleWeekdays,
  weekdaysMin: defaultLocaleWeekdaysMin,
  weekdaysShort: defaultLocaleWeekdaysShort,
  meridiemParse: /[ap]\.?m?\.?/i,
};

// ---- All languages ----

// internal storage for locale config files
var locales = {},
  localeFamilies = {},
  globalLocale,
  // Cap chooseLocale's prefix walk: real tags have few subtags, so this bounds an
  // excessively long, hyphen-heavy name without changing resolution for valid locales.
  MAX_LOCALE_SUBTAGS = 50;

function commonPrefix(arr1, arr2) {
  var i,
    minl = Math.min(arr1.length, arr2.length);
  for (i = 0; i < minl; i += 1) {
    if (arr1[i] !== arr2[i]) {
      return i;
    }
  }
  return minl;
}

function normalizeLocale(key) {
  return key ? key.toLowerCase().replace('_', '-') : key;
}

// pick the locale from the array
// try ['en-au', 'en-gb'] as 'en-au', 'en-gb', 'en', as in move through the list trying each
// substring from most specific to least, but move to the next array item if it's a more specific variant than the current root
function chooseLocale(names) {
  var i = 0,
    j,
    next,
    locale,
    split;

  while (i < names.length) {
    split = normalizeLocale(names[i]).split('-');
    j = Math.min(split.length, MAX_LOCALE_SUBTAGS);
    next = normalizeLocale(names[i + 1]);
    next = next ? next.split('-') : null;
    while (j > 0) {
      locale = loadLocale(split.slice(0, j).join('-'));
      if (locale) {
        return locale;
      }
      if (
        next &&
        next.length >= j &&
        commonPrefix(split, next) >= j - 1
      ) {
        //the next array item is better than a shallower substring of this one
        break;
      }
      j--;
    }
    i++;
  }
  return globalLocale;
}

function isLocaleNameSane(name) {
  // Only canonical locale module names are safe to append to the require path.
  return typeof name === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);
}

function loadLocale(name) {
  var oldLocale = null,
    aliasedRequire,
    normalizedName;

  // Preserve exact custom locale names before trying the canonical built-in name.
  // Use hasOwnProp rather than a plain lookup so that names like "__proto__",
  // "constructor", or "prototype" can't resolve to an inherited Object.prototype
  // property instead of a real (or missing) locale entry.
  if (hasOwnProp(locales, name)) {
    return locales[name];
  }

  normalizedName = normalizeLocale(name);
  if (hasOwnProp(locales, normalizedName)) {
    return locales[normalizedName];
  }

  if (isLocaleNameSane(normalizedName) && typeof require === 'function') {
    try {
      oldLocale = globalLocale._abbr;
      // By another name, as Moment does: webpack still finds the languages, and other bundlers leave them out.
      aliasedRequire = require;
      aliasedRequire('../../../locale/' + normalizedName + '.js');
      getSetGlobalLocale(oldLocale);
    } catch (e) {
      locales[normalizedName] = null; // null means not found
    }
  }
  if (hasOwnProp(locales, normalizedName)) {
    return locales[normalizedName];
  }
}

// This function will load locale and then set the global locale.  If
// no arguments are passed in, it will simply return the current global
// locale key.
export function getSetGlobalLocale(key, values) {
  var data;
  if (key) {
    if (values === undefined) {
      data = getLocale(key);
    } else {
      data = defineLocale(key, values);
    }

    if (data) {
      // moment.duration._locale = moment._locale = data;
      globalLocale = data;
    } else {
      if (typeof console !== 'undefined' && console.warn) {
        //warn user if arguments are passed but the locale could not be set
        console.warn(
          'Locale ' + key + ' not found. Did you forget to load it?'
        );
      }
    }
  }

  return globalLocale._abbr;
}

export function defineLocale(name, config) {
  if (config !== null) {
    var locale,
      parentConfig = baseConfig;
    config.abbr = name;
    if (locales[name] != null) {
      deprecateSimple(
        'defineLocaleOverride',
        'use moment.updateLocale(localeName, config) to change ' +
          'an existing locale. moment.defineLocale(localeName, ' +
          'config) should only be used for creating a new locale ' +
          'See http://momentjs.com/guides/#/warnings/define-locale/ for more info.'
      );
      parentConfig = locales[name]._config;
    } else if (config.parentLocale != null) {
      if (locales[config.parentLocale] != null) {
        parentConfig = locales[config.parentLocale]._config;
      } else {
        locale = loadLocale(config.parentLocale);
        if (locale != null) {
          parentConfig = locale._config;
        } else {
          if (!localeFamilies[config.parentLocale]) {
            localeFamilies[config.parentLocale] = [];
          }
          localeFamilies[config.parentLocale].push({
            name: name,
            config: config,
          });
          return null;
        }
      }
    }
    locales[name] = new Locale(mergeConfigs(parentConfig, config));

    if (localeFamilies[name]) {
      localeFamilies[name].forEach(function (x) {
        defineLocale(x.name, x.config);
      });
    }

    // backwards compat for now: also set the locale
    // make sure we set the locale AFTER all child locales have been
    // created, so we won't end up with the child locale set.
    getSetGlobalLocale(name);

    return locales[name];
  } else {
    // useful for testing
    delete locales[name];
    return null;
  }
}

export function updateLocale(name, config) {
  var locale,
    tmpLocale = loadLocale(name),
    parentConfig = baseConfig;

  if (tmpLocale != null) {
    name = tmpLocale._abbr;
  }

  if (config != null) {
    if (locales[name] != null && locales[name].parentLocale != null) {
      // Update existing child locale in-place to avoid memory-leaks
      locales[name].set(mergeConfigs(locales[name]._config, config));
    } else {
      // MERGE
      if (tmpLocale != null) {
        parentConfig = tmpLocale._config;
      }
      config = mergeConfigs(parentConfig, config);
      if (tmpLocale == null) {
        // updateLocale is called for creating a new locale
        // Set abbr so it will have a name (getters return
        // undefined otherwise).
        config.abbr = name;
      }
      locale = new Locale(config);
      locale.parentLocale = locales[name];
      locales[name] = locale;
    }

    // backwards compat for now: also set the locale
    getSetGlobalLocale(name);
  } else {
    // pass null for config to unupdate, useful for tests
    if (locales[name] != null) {
      if (locales[name].parentLocale != null) {
        locales[name] = locales[name].parentLocale;
        if (name === getSetGlobalLocale()) {
          getSetGlobalLocale(name);
        }
      } else if (locales[name] != null) {
        delete locales[name];
      }
    }
  }
  return locales[name];
}

// returns locale data
export function getLocale(key) {
  var locale;

  if (key && key._locale && key._locale._abbr) {
    key = key._locale._abbr;
  }

  if (!key) {
    return globalLocale;
  }

  if (!isArray(key)) {
    //short-circuit everything else
    locale = loadLocale(key);
    if (locale) {
      return locale;
    }
    key = [key];
  }

  return chooseLocale(key);
}

export function listLocales() {
  return Object.keys(locales);
}

getSetGlobalLocale('en', {
  eras: [
    {
      since: '0001-01-01',
      until: +Infinity,
      offset: 1,
      name: 'Anno Domini',
      narrow: 'AD',
      abbr: 'AD',
    },
    {
      since: '0000-12-31',
      until: -Infinity,
      offset: 1,
      name: 'Before Christ',
      narrow: 'BC',
      abbr: 'BC',
    },
  ],
  dayOfMonthOrdinalParse: /\d{1,2}(th|st|nd|rd)/,
  ordinal: function (number) {
    var b = number % 10,
      output =
        Math.trunc((number % 100) / 10) === 1
          ? 'th'
          : b === 1
            ? 'st'
            : b === 2
            ? 'nd'
            : b === 3
              ? 'rd'
              : 'th';
    return number + output;
  },
});
