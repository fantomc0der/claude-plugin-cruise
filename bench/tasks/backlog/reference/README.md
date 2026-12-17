# notes-service

A small notes service: notes are JSON files under a data directory, served over HTTP and managed from a CLI. Node 22, no dependencies.

## Running

- `NOTES_DATA=./data PORT=3000 npm start` serves the API.
- `node bin/notes.js import dump.json --data ./data` imports an array of notes from a dump file.
- `node bin/notes.js list --data ./data` prints one line per note; `--json` prints a JSON array of notes instead.
- `node bin/notes.js delete <id> --data ./data` soft-deletes a note and prints `deleted <id>`.
- `node bin/notes.js restore <id> --data ./data` restores a soft-deleted note and prints `restored <id>`.
- `node bin/notes.js stats --data ./data` prints `{"notes":<live>,"deleted":<soft-deleted>,"tags":<distinct tags>}`.
- `node bin/notes.js export --format csv --data ./data` prints the same CSV as `GET /notes.csv`.
- `npm test` runs the suite.

## API

| Method | Path | Success |
| --- | --- | --- |
| GET | `/notes?q=&sort=&tag=&createdAfter=&createdBefore=&limit=&offset=&deleted=only` | 200, array of notes, `X-Total-Count` header |
| POST | `/notes` | 201, the note |
| GET | `/notes/<id>` | 200, the note |
| PATCH | `/notes/<id>` | 200, the note (409 `version_conflict` on a stale `version`) |
| DELETE | `/notes/<id>` | 204 (soft delete) |
| GET | `/notes/<id>/history` | 200, earlier copies of the note, newest first (at most 10) |
| POST | `/notes/<id>/restore` | 200, the note (409 `not_deleted` if it is not deleted) |
| GET | `/notes.csv` | 200, `text/csv` export of the live notes |
| GET | `/tags` | 200, `[{ tag, count }]` by count, then tag |
| GET | `/health` | 200, `{ "status": "ok", "notes": <live notes> }` |

A note is `{ id, title, body, tags, createdAt, updatedAt, version }`, plus `deletedAt` when it is soft-deleted. `q` matches the title or body (case-insensitive substring) or a tag (exact, case-insensitive). `sort` is one of `title`, `createdAt` (default), `updatedAt`. `tag` keeps notes with that tag; `createdAfter` and `createdBefore` take ISO 8601 date-times and are exclusive. `limit` (1 to 100) and `offset` page the sorted result; `X-Total-Count` is the number of matching notes before paging. Unknown fields in a request body are ignored.

- Tags are trimmed, lower-cased, and de-duplicated; a note has at most 10.
- `version` starts at 1 and goes up by one on every `PATCH`. A `PATCH` body may carry `version`; a stale one is 409 `version_conflict` and changes nothing.
- Soft-deleted notes are 404 on every `/notes/<id>` route but restore, and are left out of lists, search, `/tags`, `/notes.csv`, `/health`, and the CLI unless `deleted=only` asks for them. Soft delete and restore change neither `version` nor `updatedAt`.
- In `/notes.csv`, a cell starting with `=`, `+`, `-`, or `@` gets a leading `'`, and cells with a comma, quote, CR, or LF are quoted.
- Every `GET` route also answers `HEAD`. Every response carries `Cache-Control: no-store`.

## Conventions

- Every error response is `{ "error": { "code", "message" } }`, sent with `sendError` from `src/http.js`. Handlers throw `HttpError(status, code, message)` and the server turns it into that shape.
- Error codes in use: `invalid_json` (400), `validation_failed` (400), `invalid_id` (400), `note_not_found` (404), `not_found` (404, unknown route), `method_not_allowed` (405), `version_conflict` (409), `not_deleted` (409), `payload_too_large` (413), `internal` (500).
- Note ids are checked only with `assertValidId`/`isValidId` from `src/ids.js`.
- Responses go through `toJson` in `src/serialize.js`; never send a stored note object directly.
- The data directory is always passed in (`createServer({ dataDir })`, `--data`); nothing writes to a global path.
