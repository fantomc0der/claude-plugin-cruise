# Notes backlog: paging, soft delete, versions, tags, CSV, CLI

Small backlog items for the notes service. Each stands alone unless it says otherwise.

## API

1. `GET /notes` accepts `limit` (an integer from 1 to 100) and `offset` (an integer from 0), applied after sorting; any other value is 400 `validation_failed`. Without `limit`, every matching note is returned. The response carries an `X-Total-Count` header: the number of notes matching every filter, counted before `limit` and `offset`.
2. `GET /notes?tag=<tag>` returns only notes carrying that tag. The parameter is normalised the same way as stored tags (item 10).
3. `GET /notes?createdAfter=<date-time>&createdBefore=<date-time>` keeps notes created strictly after or strictly before the given ISO 8601 date-time; a value that does not parse as a date is 400 `validation_failed`.
4. `DELETE /notes/<id>` becomes a soft delete: it still responds 204, but the note is kept with a `deletedAt` timestamp. A soft-deleted note is 404 `note_not_found` on every `/notes/<id>` route except restore.
5. `GET /notes?deleted=only` lists only soft-deleted notes, each including its `deletedAt`; the other filters, sorting, and paging apply as usual. Any other value of `deleted` is 400 `validation_failed`.
6. `POST /notes/<id>/restore` clears `deletedAt` and responds 200 with the note; restoring a note that is not deleted is 409 `not_deleted`.
7. Every note has an integer `version` in responses: 1 when created, plus 1 on each successful `PATCH`. Notes already on disk without one are version 1.
8. `PATCH` accepts an optional `version` in the body. If it is not an integer the response is 400 `validation_failed`; if it differs from the note's current version the response is 409 `version_conflict` and nothing changes.
9. Every successful `PATCH` keeps a copy of the note as it was before the change. `GET /notes/<id>/history` returns those copies newest first, each in the same shape as `GET /notes/<id>`; only the 10 most recent are kept.
10. Tags are normalised on create, on update, and in `notes import`: trimmed, lower-cased, and de-duplicated keeping the first occurrence. More than 10 tags after normalisation is 400 `validation_failed`.
11. `GET /tags` returns `[{ "tag": "<tag>", "count": <notes carrying it> }]`, sorted by count descending, then tag ascending.
12. `GET /notes.csv` responds 200 with `Content-Type: text/csv; charset=utf-8`: a header row `id,title,body,tags,createdAt,updatedAt`, then one row per note in the default `GET /notes` order, tags joined with `;`, every row ending in `\r\n`. A cell containing a comma, double quote, CR, or LF is wrapped in double quotes with inner quotes doubled. A cell starting with `=`, `+`, `-`, or `@` is prefixed with `'` before quoting, so spreadsheets do not run it.
13. Every `GET` route also answers `HEAD` with the same status and headers and no body, and every 405 response lists `HEAD` in `Allow` wherever it lists `GET`.
14. Every response, errors and 204s included, carries `Cache-Control: no-store`.
15. `GET /health` responds 200 with exactly `{ "status": "ok", "notes": <number of notes> }`.

## CLI

16. `notes delete <id>` soft-deletes a note and prints `deleted <id>`; `notes restore <id>` restores it and prints `restored <id>`. Either exits 1 with a message on stderr when the note does not exist.
17. `notes stats` prints one line of JSON: `{"notes":<live notes>,"deleted":<soft-deleted notes>,"tags":<distinct tags on live notes>}`.
18. `notes list --json` prints a JSON array of the notes, each exactly as `GET /notes/<id>` returns it, in the same order as the text output. Without `--json` the output is unchanged.
19. `notes export --format csv` prints exactly the document `GET /notes.csv` returns. A missing or different format is a usage error (exit 2).

## Docs

20. In `README.md`, add a row to the API table for each new route and a line under Running for each new CLI command.

## Rules across items

Soft-deleted notes are left out of `GET /notes`, search, `X-Total-Count`, `GET /tags`, `GET /notes.csv`, `GET /health`, `notes list`, and `notes export`, unless `deleted=only` asks for them. Soft delete and restore are not updates: they change neither `version` nor `updatedAt`, and add no history.

## Constraints

Keep `createServer({ dataDir })` in `src/server.js` as the entry point. Existing behaviour and the intent of the existing tests must be preserved, new behaviour needs tests, and every error uses the project's existing error shape.
