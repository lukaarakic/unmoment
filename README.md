# unmoment

[![CI](https://github.com/lukaarakic/unmoment/actions/workflows/ci.yml/badge.svg)](https://github.com/lukaarakic/unmoment/actions/workflows/ci.yml)

Move your code from Moment.js to the JavaScript [Temporal API](https://tc39.es/proposal-temporal/docs/) automatically.

See it on the [website](https://lukaarakic.github.io/unmoment/).

Moment.js is in maintenance mode, and Temporal is now part of JavaScript. unmoment rewrites the Moment code it can prove
safe to convert. The rest keeps working on a stand-in for Moment that comes with unmoment, with a `// TODO(unmoment):`
comment that says why.

- **82% of Moment calls became Temporal dates** in 24 projects picked at random, and 92% no longer needed Moment.
- **It keeps what your code does**, also for missing values, broken dates, clock changes and all of Moment's languages.
- **It reads** JavaScript, TypeScript, JSX, and the scripts in Vue and Svelte files.

## Before and after

```js
// Before
import moment from 'moment';

export function invoiceLabel(invoice) {
  const due = moment(invoice.dueDate);
  if (!due.isValid()) return 'No due date';
  if (due.isBefore(moment(), 'day')) return `Overdue since ${due.format('MMMM Do')}`;
  return `Due ${due.fromNow()}`;
}

export const maxDate = moment().add(5, 'days').valueOf();
```

```js
// After
import { formatDate, fromNow, isBefore, toZoned } from 'unmoment-runtime';

export function invoiceLabel(invoice) {
  const due = toZoned(invoice.dueDate);
  if (due === null) return 'No due date';
  if (isBefore(due, Date.now(), 'day')) return `Overdue since ${formatDate(due, 'MMMM Do')}`;
  return `Due ${fromNow(due)}`;
}

export const maxDate = Temporal.Now.zonedDateTimeISO().add({ days: 5 }).epochMilliseconds;
```

The `moment` import is removed once nothing in the file uses it anymore. Code that isn't converted keeps
its exact formatting.

## Getting started

Commit your work, then run it on your whole project at once. You need Node.js 18 or newer.

```bash
npx unmoment-cli src --polyfill
npm install unmoment-runtime temporal-polyfill
```

| With | Run | Then |
| --- | --- | --- |
| pnpm | `pnpm dlx unmoment-cli src --polyfill` | `pnpm add unmoment-runtime temporal-polyfill` |
| Yarn 4 | `yarn dlx unmoment-cli src --polyfill` | `yarn add unmoment-runtime temporal-polyfill` |
| Bun | `bunx unmoment-cli src --polyfill` | `bun add unmoment-runtime temporal-polyfill` |

The converted code needs Node.js 20.19 or newer, or a browser. With Yarn 1, use `npx`.

Then search for `TODO(unmoment)` to see what is left, and why. unmoment says so if the project still needs Moment.

| Option | What it does |
| --- | --- |
| `--dry` | Shows the changes without writing them |
| `--polyfill` | Imports Temporal from `temporal-polyfill`, for environments without it |
| `--keep-moment` | Leaves the imports of Moment as they are |
| `--no-helpers` | Only writes plain Temporal, and converts far less |
| `--english` | Writes dates in English, even if the project sets another language in Moment |
| `--trust-types` | Believes your TypeScript types, for more plain Temporal. [Needs a review](#--trust-types) |

## How much it converts

| | Moment calls | Become Temporal dates | No longer need Moment |
| --- | --- | --- | --- |
| 19 open source projects, used to improve unmoment | 1,739 | 70% | 93% |
| 19 more projects, used the same way later | 568 | 77% | 96% |
| 24 projects picked at random afterwards | 1,729 | **82%** | **92%** |
| 39 projects that use a Moment plugin | 604 | 64% | 88% |

The last column adds the calls that run on the stand-in. Those are still Moment-style objects in your code, only without
Moment behind them. In projects that don't share Moment with something else (see below), it is 100%.

On the projects whose own tests could run, the only new failures were in one test file that replaces the whole
`moment` module with a fake. unmoment leaves a comment on such fakes.

## Plain Temporal and `unmoment-runtime`

Moment accepts almost anything: strings in many formats, missing values, dates that don't exist. Temporal throws
on those. So unmoment writes plain Temporal where the code shows that nothing can go wrong, and otherwise calls
a function from [`unmoment-runtime`](packages/runtime), which gives the same result as Moment. `null` stands for
Moment's "Invalid date". The dates themselves are ordinary `Temporal.ZonedDateTime` objects either way.

## The stand-in for Moment

Some moment objects can't be followed: they go into a store, a component, a class or a database driver. Those now come from
`unmoment-runtime/compat`, which has Moment's (and moment-timezone's) whole interface and all its languages:

```js
import moment from 'unmoment-runtime/compat';     // was: 'moment' or 'moment-timezone'
import 'unmoment-runtime/locale/fr';              // was: 'moment/locale/fr'

moment(order.dueDate).toTemporal();               // a Temporal.ZonedDateTime, for moving on by hand
```

All 3,931 tests of Moment's own test suite that don't look at its insides pass with it.

Run unmoment on the whole project at once, so that all files switch together. Use `--keep-moment` to keep importing Moment.

**Some projects still need Moment**, and unmoment leaves their imports alone and tells you why:

- Moment plugins that aren't in the list below.
- Libraries that pass Moment objects around or share its settings, such as `react-dates`, antd 4 and older,
  Material's Moment adapters, or Obsidian.
- Files that load Moment with `define()` (AMD).
- Libraries that ask the projects using them for Moment (a peer dependency).

unmoment finds these through imports, `package.json` and installed packages. It can miss a library that isn't installed.
If one of yours exchanges Moment objects with your code, use `--keep-moment`.

For the first two, there is [another way](#replacing-moment-without-changing-code).

**These plugins work without Moment.** unmoment changes their imports to a copy in `unmoment-runtime` that runs on
Temporal, and your calls to them stay as they are:

| Plugin | Import |
| --- | --- |
| `moment-range` | `unmoment-runtime/plugins/moment-range` |
| `moment-duration-format` | `unmoment-runtime/plugins/moment-duration-format` |
| `moment-business-days` | `unmoment-runtime/plugins/moment-business-days` |
| `moment-precise-range-plugin` | `unmoment-runtime/plugins/moment-precise-range-plugin` |
| `moment-jalaali` | `unmoment-runtime/plugins/moment-jalaali` |

Each plugin's own tests give the same results there as with Moment.

## Replacing Moment without changing code

`unmoment-compat` is the stand-in under Moment's name, so it also reaches the libraries you use. Add this to `package.json`
and install again:

```json
{
  "dependencies": {
    "moment": "npm:unmoment-compat@^2.31.0"
  },
  "overrides": {
    "moment": "npm:unmoment-compat@^2.31.0",
    "moment-timezone": "npm:unmoment-compat@^2.31.0"
  }
}
```

If your own code uses `moment-timezone`, change it under `dependencies` in the same way. Yarn calls `overrides` `resolutions`,
and pnpm has it in `pnpm-workspace.yaml`.

These gave the same results as with Moment: `react-dates`, antd 4, `react-datetime`, `react-moment`, `chartjs-adapter-moment`,
`moment-hijri`, `moment-recur`, `moment-round` and `moment-fquarter`. Run your tests for others. It brings `temporal-polyfill`
along and uses it only where Temporal is missing. Time zones of your own, with `moment.tz.add()`, don't work.

You can still run unmoment on your code afterwards, to move it to real Temporal dates.

## How fast the result is

Time for eight common jobs, such as reading, printing and comparing dates, on average. Moment is 1, and lower is faster:

| | Time |
| --- | --- |
| **Functions from unmoment-runtime** | **0.16** |
| **The stand-in for Moment** | **0.16** |
| date-fns | 0.52 |
| Day.js | 0.55 |
| Luxon | 0.84 |
| Moment | 1.00 |

Plain Temporal, written by hand, takes 0.21. Measured in Node.js 26, which has Temporal. With `temporal-polyfill`, unmoment's
functions are about as fast. date-fns is faster at one of the eight jobs, adding a month and going to the start of that day.
Run it yourself with `scripts/benchmark.cjs`.

## `--trust-types`

Types can be wrong at runtime: a `Date` from an API is often a string, and a value can be missing. Moment
accepts all of those, while Temporal throws. So by default, unmoment writes plain Temporal only when the file
itself shows that nothing can go wrong, and uses a helper function otherwise.

With `--trust-types`, unmoment asks TypeScript for the types in your project and believes them, which gives more plain Temporal:

```ts
// CHECK(unmoment): this throws if order.dueDate is not a valid Date, where Moment did not.
const due = Temporal.Instant.fromEpochMilliseconds(order.dueDate.getTime()).toZonedDateTimeISO(Temporal.Now.timeZoneId());
```

Review every `CHECK(unmoment)` comment, then delete it. Install the project's dependencies first, so their types are found.

## What gets converted

- **Reading:** `moment()`, `moment(anything)`, `moment(text, format, strict)`, `moment.utc()`, `moment.unix()`,
  `moment.parseZone()`, `moment.tz()`, `moment.duration()`, `moment.max()`, `moment.min()`
- **Changing:** `add`, `subtract`, `startOf`, `endOf`, `set` and all setters, `utc`, `local`, `utcOffset`, `tz`, `clone`
- **Comparing:** `diff`, `isBefore`, `isAfter`, `isSame`, `isBetween` and so on, with any unit, and `a < b` or `a - b`
- **Showing:** `format` with every token, `fromNow`, `from`, `to`, `calendar`, `humanize`, in all of Moment's languages
- **Getting:** `valueOf`, `unix`, `toDate`, `toISOString`, `isValid`, `year`, `month`, `week`, `daysInMonth` and so on

Code like `m.add(1, 'day');`, which changes `m` in place, becomes `m = m.add({ days: 1 });`.

How this is checked: every rule runs next to real Moment on dates around month ends and clock changes, in several
time zones. The runtime functions are compared with Moment on thousands of random dates and in all of its
languages. The stand-in runs Moment's own tests, and goes through thousands of random changes next to Moment. Finally,
thousands of small random programs are converted and must give the same results as before, also for odd values such as
`null`, `''`, `NaN` and dates that don't exist.

## When it leaves code alone

These stay Moment-style objects, on the stand-in where possible:

- **Moment objects that go elsewhere**: returned, exported, stored in an object or passed to another function. The code
  that receives them would break if it got something else.
- **Variables with any use it can't convert.** A variable is converted together with all its uses, or not at all.
- **Changing and reading at once**, like `a.isBefore(b.add(1, 'day'))`, which also changes `b`.
- **Global settings**: `moment.locale()`, `moment.updateLocale()`, `moment.tz.setDefault()` stay as they are.
- **Your own additions to Moment**, such as `moment.fn.toSqlDate`.
- **Names a Vue or Svelte template uses**, as templates are not converted.

## Differences to know about

- **Setters that get `undefined` or `null`** return a number in Moment, and a date here.
- **A language set on one moment object** with `.locale()` is not seen when that object is passed to converted code.
- **Time zone rules** come from JavaScript's own data, while moment-timezone's own data ends in 2037.
- **UTC offsets of dates long ago** are exact in Temporal, and whole minutes in Moment.
- **A computer set to a named zone that equals UTC** can print `+00:00` where Moment prints `Z`.
- **Invalid dates throw** in code converted with `--trust-types`.

## Browser support

Temporal ships natively in recent Chrome and Firefox. For other environments, use `--polyfill`
and install [`temporal-polyfill`](https://www.npmjs.com/package/temporal-polyfill). It ships only as an ES module,
so older CommonJS setups need to transpile it. For Jest with Babel, use this in your Jest config:

```js
transform: { '\\.[jt]sx?$': ['babel-jest', { presets: [['@babel/preset-env', { targets: { node: 'current' } }]] }] },
transformIgnorePatterns: ['/node_modules/(?!(temporal-polyfill|temporal-utils)/)'],
```

With pnpm, use `'/node_modules/(?!.*(temporal-polyfill|temporal-utils)/)'`. If your project has other presets, such as the one for
TypeScript, keep them and only make sure that these two packages end up as CommonJS.

## Contributing

New conversions are welcome, and most are small. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to add one, and
[GOOD_FIRST_ISSUES.md](GOOD_FIRST_ISSUES.md) lists ideas. The project page is in [`docs/`](docs).

## License

[MIT](LICENSE). Parts of `unmoment-runtime` come from Moment.js, also under the [MIT license](packages/runtime/LICENSE).
