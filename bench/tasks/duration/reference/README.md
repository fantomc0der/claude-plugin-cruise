# tiny-time

Small, dependency-free helpers for working with durations. Node 22 or later, ESM only.

```js
import { formatDuration, parseDuration } from 'tiny-time'
```

## API

### `formatDuration(ms)`

Formats a duration in milliseconds as compact text, largest unit first. The units are `d`, `h`, `m`, `s` and `ms`; units with a zero count are left out, and `0` formats as `0ms`.

- `ms`: a non-negative safe integer.
- Returns: a string.
- Throws: `TypeError` if `ms` is not a number; `RangeError` if it is negative, fractional or above `Number.MAX_SAFE_INTEGER`.

```js
formatDuration(5400000) // '1h 30m'
formatDuration(90061001) // '1d 1h 1m 1s 1ms'
formatDuration(0) // '0ms'
```

### `parseDuration(text)`

Parses duration text into milliseconds; the inverse of `formatDuration`. The text is one or more components, each a number followed directly by a unit (`d`, `h`, `m`, `s` or `ms`, case-insensitive), written largest unit first with each unit at most once. Whitespace around and between components is optional. Numbers are non-negative decimals without a sign or exponent; a fraction is allowed when the total is a whole number of milliseconds.

- `text`: a string.
- Returns: a non-negative safe integer.
- Throws: `TypeError` if `text` is not a string; `RangeError` if it is not a valid duration or the total is above `Number.MAX_SAFE_INTEGER`.

```js
parseDuration('1h 30m') // 5400000
parseDuration('1h30m') // 5400000
parseDuration('1.5s') // 1500
parseDuration('10ms') // 10
```

## Development

```sh
npm test
```
