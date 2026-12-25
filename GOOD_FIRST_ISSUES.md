# Starter issues to open on GitHub

Open each one with the `good first issue` label, or `help wanted` for the larger ones.

Smaller:

1. `moment.now()` -> `Date.now()`
2. Plain Temporal for more `format()` patterns, such as `DD/MM/YYYY` and `HH:mm`-like ones, when the date is certainly valid
3. Plain Temporal for `startOf` and `endOf` with `month`, `year` and `hour`
4. `--report` flag: list every TODO left in the codebase with file and line
5. Shorter output: write `date === null` without parentheses in conditional expressions
6. Docs: a migration guide page with Moment quirks and their Temporal equivalents

Larger:

7. Convert code that changes and reads a date at once, like `a.isBefore(b.add(1, 'day'))`
8. Convert functions that take or return moment objects, when every caller is in the same project
9. Moment objects stored in object properties
10. `.locale()` on a single date
11. Custom Moment plugins, such as a project's own `moment.fn.toSqlDate`
12. Convert expressions in Vue and Svelte templates
13. More plugins that work without Moment, such as `moment-hijri` and `moment-recur` (add them in `packages/runtime/scripts/plugins.cjs`)
