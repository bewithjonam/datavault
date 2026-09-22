# DataVault

Paste or upload JSON, validate it, store every object as a row in PostgreSQL, and browse what was inserted.

| Layer    | Stack                                                           |
| -------- | --------------------------------------------------------------- |
| Frontend | React 19 + TypeScript + Vite (`client/`)                        |
| Backend  | Node.js + Express 5 + TypeScript, `pg`, `zod` (`server/`)       |
| Database | PostgreSQL 13+ (`JSONB`, `gen_random_uuid()`)                   |

```
DataVault/
├── client/                    # React app
│   ├── src/
│   │   ├── api/client.ts      # typed fetch wrapper + ApiError
│   │   ├── components/        # JsonInput, RecordsTable, JsonViewer, Alert
│   │   ├── hooks/useRecords.ts
│   │   ├── utils/json.ts      # client-side parse / shape validation
│   │   ├── styles/global.css
│   │   ├── App.tsx
│   │   └── main.tsx
│   └── vite.config.ts         # proxies /api -> http://localhost:4000
├── server/                    # Express API
│   ├── migrations/            # plain SQL, applied in filename order
│   │   └── 001_create_records.sql
│   └── src/
│       ├── config/env.ts      # validated environment (zod)
│       ├── db/pool.ts         # pg Pool + withTransaction()
│       ├── db/migrate.ts      # migration runner
│       ├── middleware/        # validate(), errorHandler, notFoundHandler
│       ├── routes/            # records.ts, batches.ts
│       ├── services/recordService.ts
│       ├── validation/records.ts
│       ├── errors.ts
│       ├── app.ts
│       └── index.ts
├── scripts/create-db.mjs      # creates the DB named in DATABASE_URL
├── .env.example
└── package.json               # npm workspaces + top-level scripts
```

## Prerequisites

- Node.js 18 or newer (tested on 22)
- PostgreSQL 13 or newer, running locally or reachable over the network
- npm 9 or newer

## Setup

```bash
# 1. Install all dependencies (root, server, client)
npm install

# 2. Configure the environment
cp .env.example .env
#    Edit DATABASE_URL to match your PostgreSQL user/password/host, for example:
#    DATABASE_URL=postgres://postgres:postgres@localhost:5432/datavault

# 3. Create the database and apply the schema
npm run db:create
npm run db:migrate

# 4. Start API (port 4000) and client (port 5173) together
npm run dev
```

Open <http://localhost:5173>. Click **Load sample**, then **Save to database**.

### Environment variables

Defined in `.env` at the repo root (the server also reads `server/.env`).

| Variable        | Default                                              | Purpose                                                  |
| --------------- | ---------------------------------------------------- | -------------------------------------------------------- |
| `DATABASE_URL`  | *(required)*                                         | PostgreSQL connection string                             |
| `PORT`          | `4000`                                               | API port                                                 |
| `NODE_ENV`      | `development`                                        | `production` hides internal error messages               |
| `CORS_ORIGIN`   | `http://localhost:5173`                              | Comma-separated list of allowed browser origins          |
| `MAX_JSON_BODY` | `2mb`                                                | Maximum request body size for `POST /api/records`        |

Client: `VITE_API_BASE_URL` (optional). In development the Vite dev server proxies `/api` to the Express server, so nothing is needed. Set it only when the built client is hosted on a different origin than the API.

### Individual commands

```bash
npm run dev -w server      # API only, with reload (tsx watch)
npm run dev -w client      # Vite dev server only
npm run typecheck          # tsc for both packages
npm run build              # compiles server to server/dist, client to client/dist
npm start                  # runs the compiled server (node server/dist/index.js)
npm run db:migrate         # apply pending migrations
```

## Database schema

`server/migrations/001_create_records.sql`

```sql
CREATE TABLE batches (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source        TEXT NOT NULL CHECK (source IN ('paste', 'upload')),
  filename      TEXT,
  record_count  INTEGER NOT NULL CHECK (record_count > 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE records (
  id          BIGSERIAL PRIMARY KEY,
  batch_id    UUID NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,          -- index within the submitted array
  data        JSONB NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (batch_id, position)
);

CREATE INDEX records_batch_id_idx   ON records (batch_id);
CREATE INDEX records_created_at_idx ON records (created_at DESC);
CREATE INDEX records_data_gin_idx   ON records USING GIN (data jsonb_path_ops);
```

One submission creates one `batches` row and one `records` row per top-level object. The migration runner tracks applied files in a `schema_migrations` table. To add a migration, drop a new `NNN_name.sql` file in `server/migrations/` and run `npm run db:migrate`.

Query example using the GIN index:

```sql
SELECT id, data FROM records WHERE data @> '{"role": "Mathematician"}';
```

## Validation rules

Applied on the client for instant feedback and again on the server as the source of truth.

- Body must be valid JSON. Parse errors are reported with line and column where available.
- Top-level value must be a **single object** or an **array of objects**. Primitives, `null`, and empty arrays are rejected.
- Every object must have at least one property.
- Arrays are limited to 1,000 objects per submission. Nesting is limited to 32 levels.
- Property names must be non-empty and under 256 characters. Strings must not contain `\u0000` (not storable in `jsonb`).
- Request body is limited to `MAX_JSON_BODY` (default 2 MB).

Per-record problems come back as a list so the user can fix all of them at once:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "2 validation issues found.",
    "details": [
      { "path": "$[1]", "message": "Expected an object, received number." },
      { "path": "$[3]", "message": "Object must have at least one property." }
    ]
  }
}
```

## API

All responses are JSON. Errors use the shape `{ "error": { "code", "message", "details?" } }`.

### `POST /api/records`

Validate and insert JSON. Inserts are transactional: either every object is stored or none are.

Request body:

```json
{
  "source": "paste" | "upload",        // optional, default "paste"
  "filename": "people.json",           // optional
  "data": { ... } | [ { ... }, ... ] | "<raw JSON string>"
}
```

`data` may be the parsed JSON value or a raw string. Strings are parsed server-side so parse errors can be reported.

Response `201 Created`:

```json
{
  "message": "Inserted 2 records.",
  "batch": { "id": "7e52dc8c-…", "source": "upload", "filename": "people.json", "recordCount": 2, "createdAt": "…" },
  "records": [
    { "id": 1, "batchId": "7e52dc8c-…", "position": 0, "data": { "name": "Ada" }, "createdAt": "…" }
  ]
}
```

Errors: `400 VALIDATION_ERROR`, `400 INVALID_JSON`, `413 PAYLOAD_TOO_LARGE`, `503 DATABASE_UNAVAILABLE`.

### `GET /api/records?page=1&pageSize=25&batchId=<uuid>`

Newest first. `pageSize` is capped at 100. `batchId` is optional.

```json
{ "items": [ … ], "total": 3, "page": 1, "pageSize": 25, "totalPages": 1 }
```

### `GET /api/records/:id` → single record, `404` if missing
### `DELETE /api/records/:id` → `204`, `404` if missing
### `GET /api/batches` → 50 most recent submissions
### `GET /api/health` → `{ "status": "ok", "database": "up" }` or `503`

### curl examples

```bash
curl -X POST http://localhost:4000/api/records \
  -H 'Content-Type: application/json' \
  -d '{"data":[{"name":"Ada","born":1815},{"name":"Grace","born":1906}]}'

curl 'http://localhost:4000/api/records?page=1&pageSize=10'
```

## Frontend UX

- Live validation as you type: green border and "N records ready" when valid, red border with the parse error and line/column when not.
- **Upload file…** button or drag-and-drop for `.json` files up to 2 MB. The filename is stored with the batch.
- **Format** pretty-prints the input. **Load sample** fills in example data.
- Success and error banners at the top. Server-side validation details are listed per record path.
- Records table with expandable JSON, batch filter (click a batch id), pagination, and delete. Freshly inserted rows are highlighted.
- Light and dark colour schemes follow the OS preference.

## Production build

```bash
npm run build
NODE_ENV=production npm start          # serves the API on $PORT
```

Serve `client/dist/` from any static host. Either put it behind the same origin as the API with a `/api` reverse-proxy rule, or set `VITE_API_BASE_URL` at build time and add the client's origin to `CORS_ORIGIN`.

## Troubleshooting

- **`Cannot connect to PostgreSQL`** on startup: check that PostgreSQL is running (`pg_isready`) and that `DATABASE_URL` has the right user, password, and port.
- **`database "datavault" does not exist`**: run `npm run db:create` (or `createdb datavault`).
- **`function gen_random_uuid() does not exist`**: you are on PostgreSQL 12 or older. Run `CREATE EXTENSION pgcrypto;` in the database, or upgrade.
- **Client shows "Could not reach the API"**: the server is not running on port 4000, or `PORT` was changed without updating `VITE_API_PROXY_TARGET` / `vite.config.ts`.
