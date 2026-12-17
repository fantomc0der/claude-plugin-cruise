# notes-service

A small notes service: notes are JSON files under a data directory, served over HTTP and managed from a CLI. Node 22, no dependencies.

## Running

- `NOTES_DATA=./data PORT=3000 npm start` serves the API.
- `node bin/notes.js import dump.json --data ./data` imports an array of notes from a dump file.
- `node bin/notes.js list --data ./data` prints one line per note.
- `npm test` runs the suite.

## API

| Method | Path | Success |
| --- | --- | --- |
| GET | `/notes?q=&sort=` | 200, array of notes |
| POST | `/notes` | 201, the note |
| GET | `/notes/<id>` | 200, the note |
| PATCH | `/notes/<id>` | 200, the note |
| DELETE | `/notes/<id>` | 204 |
| POST | `/notes/<id>/export` with `{ "name" }` | 201, `{ "name" }` |
| GET | `/exports/<name>` | 200, the exported note |

A note is `{ id, subject, body, tags, createdAt, updatedAt }`. `q` matches the subject or body (case-insensitive substring) or a tag (exact, case-insensitive). `sort` is one of `subject`, `createdAt` (default), `updatedAt`. Unknown fields in a request body are ignored, except `title` (the field's old name), which is 400 `validation_failed`. Notes stored with `title` read as `subject` and are rewritten on their next update; `notes import` accepts either name.

Exports are files directly in `<dataDir>/exports`. An export name must be a plain file name (`/` and `\` are separators on every platform); anything else is 400 `invalid_export_name`. An existing export is never replaced (409 `export_exists`); a missing one is 404 `export_not_found`.

## Conventions

- Every error response is `{ "error": { "code", "message" } }`, sent with `sendError` from `src/http.js`. Handlers throw `HttpError(status, code, message)` and the server turns it into that shape.
- Error codes in use: `invalid_json` (400), `validation_failed` (400), `invalid_id` (400), `note_not_found` (404), `invalid_export_name` (400), `export_not_found` (404), `export_exists` (409), `not_found` (404, unknown route), `method_not_allowed` (405), `payload_too_large` (413), `internal` (500).
- Note ids are checked only with `assertValidId`/`isValidId` from `src/ids.js`.
- Responses go through `toJson` in `src/serialize.js`; never send a stored note object directly.
- The data directory is always passed in (`createServer({ dataDir })`, `--data`); nothing writes to a global path.
