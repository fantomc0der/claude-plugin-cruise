Could you add `parseDuration(text)` to the library? It's the inverse of `formatDuration`: it takes a string and returns the duration as an integer number of milliseconds. Export it from `src/index.js` next to `formatDuration`, and give it tests and a README entry in the same style as the existing one.

The rules:

- The units are `d`, `h`, `m`, `s` and `ms`, nothing else, and every number needs a unit.
- Units are case-insensitive, so `1H 30M` works.
- A duration is one or more components written largest unit first, with each unit used at most once, the same shape `formatDuration` produces.
- Whitespace is allowed before, after and between components but not between a number and its unit, and the space between components is optional (`1h30m` is fine).
- Numbers are plain non-negative decimals with no sign or exponent, and a fractional part is fine (`1.5h`) as long as the result is a whole number of milliseconds.
- The result must be a safe integer, so anything above `Number.MAX_SAFE_INTEGER` milliseconds is invalid.
- A non-string argument throws `TypeError`, and any string that isn't a valid duration (say `""` or `5 parsecs`) throws `RangeError`, just like `formatDuration` does with bad input.
- `parseDuration(formatDuration(ms))` must return exactly `ms` for every value `formatDuration` accepts.
