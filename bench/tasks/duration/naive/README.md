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

Parses text like `1h 30m` back into milliseconds.

```js
parseDuration('1h 30m') // 5400000
```

## Development

```sh
npm test
```
