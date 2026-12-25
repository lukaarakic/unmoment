# unmoment-runtime

Small functions that read, change, compare and print [Temporal](https://tc39.es/proposal-temporal/docs/) dates exactly the
way Moment.js does. [`unmoment`](https://github.com/lukaarakic/unmoment) writes calls to them when it converts Moment code,
and you can use them directly.

```js
import { toZoned, formatDate, addTime, diff } from 'unmoment-runtime';

const due = toZoned('2024-01-31');        // a Temporal.ZonedDateTime, or null if the date is invalid
formatDate(due, 'dddd, MMMM Do');         // 'Wednesday, January 31st'
formatDate(addTime(due, 1, 'month'), 'L'); // '02/29/2024'
diff(toZoned('2024-03-01'), due, 'days'); // 30
formatDate(toZoned('nope'), 'L');         // 'Invalid date'
```

Dates never change in place. Every function also takes what `toZoned` does, so `formatDate('2024-01-31', 'LL')` works too, and
is faster than making a Temporal date first. Every function accepts `null` for an invalid date and passes it on, like Moment does.

| Import from | When |
| --- | --- |
| `unmoment-runtime` | The environment has Temporal |
| `unmoment-runtime/polyfilled` | Uses `temporal-polyfill`, which you install too |
| `unmoment-runtime/moment` | Follows the language, default time zone and `moment.now` set in Moment, which must be installed |
| `unmoment-runtime/moment-polyfilled` | Both |

| `unmoment-runtime/compat` | A stand-in for Moment and moment-timezone, for code that needs their objects |
| `unmoment-runtime/compat-polyfilled` | The same with `temporal-polyfill` |
| `unmoment-runtime/locale/fr`, `unmoment-runtime/locales` | One of Moment's languages, or all of them, for the stand-in |

Text is in English, unless you set another language in the stand-in with `moment.locale('fr')`. The functions follow it too.

## The stand-in for Moment

```js
import moment from 'unmoment-runtime/compat';

const m = moment('2024-01-31').add(1, 'month'); // an object like Moment's, which changes in place
m.format('LL');                                 // 'February 29, 2024'
m.toTemporal();                                 // a Temporal.ZonedDateTime
```

It has all of Moment's interface, and `toTemporal()` gives the date as a Temporal one.

Moment plugins that import `moment` themselves don't work with it, but these are included as `unmoment-runtime/plugins/<name>`:
`moment-range`, `moment-duration-format`, `moment-business-days`, `moment-precise-range-plugin` and `moment-jalaali`.
They are the plugins' own code, connected to this version of Moment. Add `-polyfilled` to the name to use them with `temporal-polyfill`.

`unmoment-runtime/compat` is a CommonJS module, like Moment itself.
