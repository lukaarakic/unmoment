# unmoment-compat

Takes the place of [Moment.js](https://momentjs.com) and moment-timezone, without changing any code, also for the libraries
you use. It has nearly their whole interface, and works with Temporal inside. It passes Moment's own tests, except for 13 of
3,943 that look at Moment's insides.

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

Its version is that of the Moment it stands for, because libraries ask for a version of Moment.

To move your code to real Temporal dates, run [unmoment](https://github.com/lukaarakic/unmoment) on it.

## Differences

- `moment.tz.add()` and `moment.tz.link()` can't add time zones that JavaScript doesn't have, and there are no lists of countries.
- UTC offsets of dates long ago are exact, while Moment rounds them to minutes.
- `temporal-polyfill` is loaded only where Temporal is missing, but bundlers include it either way.
