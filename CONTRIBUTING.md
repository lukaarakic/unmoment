# Contributing to unmoment

Thanks for helping! Most contributions are a single new conversion rule, and a first PR usually takes under an hour.

## Setup

```bash
npm install
npm test
```

The repository has three packages: `unmoment` (the converter, in `src/`), `unmoment-runtime` (the functions that
converted code calls, in `packages/runtime/`) and `unmoment-compat` (files with the names Moment's have, which lead to the
runtime, in `packages/compat/`). Run `npm run build` after changing either.

The runtime also has a stand-in for Moment itself, in `packages/runtime/src/compat/`. `scripts/moment-tests.cjs` runs Moment's
own test suite against it, and explains how at the top.

The webpage is `docs/index.html`. Its editor runs a bundled copy of the converter, `docs/converter.js`. You don't need to
update that in a pull request. `npm run build:page` builds it again, which is worth doing before a release.

## How a conversion is chosen

For each Moment method, `src/analyze.ts` first tries the plain Temporal rule in `src/rules.ts`. If that isn't certain to
behave the same, it uses the helper rule in `src/helpers.ts`, which calls a function from the runtime.

## Adding a conversion

1. Pick an issue labelled `good first issue` and comment that you're taking it.
2. If the runtime can't do it yet, add a function in `packages/runtime/src/`, and compare it with real Moment
   in `packages/runtime/test/runtime.test.ts`.
3. Add a `case` in `src/helpers.ts` (or in `src/rules.ts` if plain Temporal always gives the same result).
4. Add the expression to `test/default-mode.test.ts`, which runs it with odd values next to real Moment. For plain Temporal
   rules, also add it to `test/equivalence.test.ts`.
5. If it changes how code is written, add a fixture pair in `test/fixtures/` (`name.input.ts` and `name.output.ts`).
6. Run `npm test`, then open a PR with a before-and-after example in the description.

## Ground rules

- Never produce code that silently behaves differently. When in doubt, leave the code alone and add a TODO.
- Watch for Moment's quirks: months are 0-based, weekdays start on Sunday, and objects are mutable.
- Be kind in reviews and issues.
