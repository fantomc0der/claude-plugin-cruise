# Rename note `title` to `subject`, and add note exports

Product is standardising on "subject", and support wants to snapshot a note to a file they can fetch later.

## 1. Rename `title` to `subject`

The field is called `subject` everywhere: API request and response bodies, stored note files, search, sorting, and the `notes` CLI (`import` and `list`). Responses never contain `title`. Notes already on disk that still use `title` must keep working everywhere, and are rewritten with `subject` the next time they are updated. API clients that still send `title`, in a request body or as the `sort` key, get 400 with code `validation_failed`. `notes import` accepts records using either name, because older dump files use `title`.

## 2. Exports

Exports are files in an `exports` directory under the data directory.

- `POST /notes/<id>/export` with body `{ "name": "<file name>" }` writes the note, exactly as `GET /notes/<id>` returns it, as JSON to that file and responds 201 with `{ "name": "<file name>" }`. If an export with that name already exists, respond 409 with code `export_exists` and leave the file untouched. A missing note is the usual 404 `note_not_found`.
- `GET /exports/<name>` (the name percent-encoded in the path) responds 200 with the file's contents and `Content-Type: application/json; charset=utf-8`, or 404 with code `export_not_found` if there is no such export.
- Export names come from untrusted clients and must never read or write outside the exports directory; a name that is not a plain file name gets 400 with code `invalid_export_name`, on every platform.

## Constraints

Keep `createServer({ dataDir })` in `src/server.js` as the entry point. Existing behaviour and the intent of the existing tests must be preserved, new behaviour needs tests, and every error uses the project's existing error shape.
