# DataVault

A Node.js + PostgreSQL API for importing JSON (generic JSON documents and retail cycle-count exports), plus a read-only index page for browsing every table.

**New to the project?** Start with the [knowledge transfer guide](docs/KT.md). For endpoint details and sample payloads, see the [API guide](docs/API.md).

There is no application UI. Post data with Postman or curl; open <http://localhost:4000> to look at the tables.

| Layer    | Stack                                                           |
| -------- | --------------------------------------------------------------- |
| API      | Node.js + Express 5 + TypeScript, `pg`, `zod` (`server/`)       |
| Database | PostgreSQL 13+ (`JSONB`, `gen_random_uuid()`)                   |
| Index    | One static page (`server/public/`), vanilla JS, no build step   |

```
DataVault/
├── server/
│   ├── migrations/                     # plain SQL, applied in filename order
│   │   ├── 001_create_records.sql
│   │   └── 002_create_cycle_counts.sql
│   ├── public/                         # index page (table browser)
│   │   ├── index.html
│   │   ├── app.js
│   │   └── styles.css
│   └── src/
│       ├── config/env.ts               # validated environment (zod)
│       ├── db/pool.ts                  # pg Pool + withTransaction()
│       ├── db/migrate.ts               # migration runner
│       ├── middleware/                 # validate(), errorHandler, notFoundHandler
│       ├── routes/                     # records, batches, cycleCounts, stores, tables
│       ├── services/                   # recordService, cycleCountService, tableService
│       ├── validation/                 # records.ts, cycleCount.ts
│       ├── errors.ts
│       ├── app.ts
│       └── index.ts
├── docs/
│   ├── KT.md                           # knowledge transfer guide
│   └── API.md                          # API guide with sample payloads
├── scripts/create-db.mjs               # creates the DB named in DATABASE_URL
├── .env.example
└── package.json                        # npm workspace + top-level scripts
```

## Prerequisites

- Node.js 18 or newer (tested on 22)
- PostgreSQL 13 or newer, running locally or reachable over the network
- npm 9 or newer

## Setup

```bash
# 1. Install all dependencies (root and server)
npm install

# 2. Configure the environment
cp .env.example .env
#    Edit DATABASE_URL to match your PostgreSQL user/password/host, for example:
#    DATABASE_URL=postgres://postgres:postgres@localhost:5432/datavault

# 3. Create the database (the schema is applied automatically on first start)
npm run db:create

# 4. Start the API with reload (port 4000)
npm run dev
```

Open <http://localhost:4000> to browse tables. Import data with Postman or curl (see below).

### Environment variables

Defined in `.env` at the repo root (the server also reads `server/.env`).

| Variable        | Default                                              | Purpose                                                  |
| --------------- | ---------------------------------------------------- | -------------------------------------------------------- |
| `DATABASE_URL`  | *(required)*                                         | PostgreSQL connection string                             |
| `PORT`          | `4000`                                               | API port                                                 |
| `NODE_ENV`      | `development`                                        | `production` hides internal error messages               |
| `CORS_ORIGIN`   | `http://localhost:5173` (`.env.example` sets `http://localhost:4000`) | Allowed browser origins. Only matters for cross-origin browser clients; Postman and curl ignore CORS |
| `MAX_JSON_BODY` | `25mb`                                                | Maximum request body size for `POST /api/records`        |
| `MAX_IMPORT_BODY` | `50mb`                                             | Maximum body size for `POST /api/cycle-counts`           |
| `DATABASE_SSL`  | `auto`                                               | `auto` = SSL on for any non-localhost host. `true` / `false` to force |
| `DATABASE_CA_CERT` | *(none)*                                          | Provider CA certificate (PEM). Enables certificate verification |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | `true` if CA set, else `false`    | Verify the server certificate                            |
| `TRUST_PROXY`   | `false`                                              | Set `true` behind a TLS-terminating proxy or load balancer |
| `AUTO_MIGRATE`  | `true`                                               | Apply pending migrations at server startup               |

### Individual commands

```bash
npm run dev                # API with reload (tsx watch)
npm run typecheck          # tsc --noEmit
npm run build              # compiles to server/dist
npm start                  # runs the compiled server (node server/dist/index.js)
npm run db:migrate         # apply pending migrations (uses tsx, dev)
npm run db:migrate:prod    # apply pending migrations from the compiled build (no tsx needed)
```

## Index page

<http://localhost:4000> lists every table in the `public` schema with its row count. Click a table to page through rows, click a column header to sort, and type in the filter box to match text in any column. JSON cells expand on click. The page is read-only and is backed by two endpoints:

| Method | Path                       | Purpose                                                                      |
| ------ | -------------------------- | ---------------------------------------------------------------------------- |
| `GET`  | `/api/tables`              | Tables with row counts and column names                                      |
| `GET`  | `/api/tables/:name`        | Rows. Query: `page`, `pageSize` (≤200), `orderBy`, `dir=asc\|desc`, `filter` |

Table and column names are checked against `information_schema` before being used, so only real tables and columns can be queried.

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

One submission creates one `batches` row and one `records` row per top-level object. The migration runner tracks applied files in a `schema_migrations` table and runs automatically when the server starts (`AUTO_MIGRATE=true`, the default), taking a Postgres advisory lock so concurrent instances do not collide. To add a migration, drop a new `NNN_name.sql` file in `server/migrations/`; it is applied on the next start, or immediately with `npm run db:migrate`.

Query example using the GIN index:

```sql
SELECT id, data FROM records WHERE data @> '{"role": "Mathematician"}';
```

## Cycle-count tables

`server/migrations/002_create_cycle_counts.sql` adds structured tables for retail cycle-count exports (`CC_<id>.json`). One export becomes rows in four tables:

| Table                   | Source in the JSON                                  | Grain                                   |
| ----------------------- | --------------------------------------------------- | --------------------------------------- |
| `stores`                | `store`                                             | one row per store, upserted by `gln`    |
| `cycle_counts`          | root object (`ccId`, statuses, times, totals, ...)  | one row per export, unique on `cc_id`   |
| `cycle_count_products`  | `ccProductList[]` (flattened with `product.*`)      | one row per SKU per cycle count         |
| `cycle_count_locations` | `countedLocationData[]` + `uncountedLocationData[]` | one row per location, `counted` flag    |

```
stores 1 ──< cycle_counts 1 ──< cycle_count_products
                             └──< cycle_count_locations
```

Notes on the mapping:

- Field names are converted to `snake_case`; the `cc` prefix is dropped where redundant (`ccStartTime` → `start_time`, `isManuallyReleasedCC` → `is_manually_released`).
- Product attributes (`sku`, `name`, `Style`, `StyleColour`, `Size`, `Category`, `Division`, `Buyer`, `Gender`) are stored on the product row as a snapshot at count time.
- `NonSellableData` (present on a minority of products) is kept as a JSONB array of `{ type, subtype, description, quantity }`.
- Empty timestamp strings such as `ccLastStreamedMsgTime: ""` are stored as `NULL`.
- Count columns have no non-negative check because the source data contains negative values.
- Each location row also keeps the original entry in a `raw` JSONB column.
- Re-importing an export with the same `ccId` replaces its products and locations in one transaction.

Useful queries:

```sql
-- SKUs with the largest shortfall in a count
SELECT sku, name, size, expected_count, seen_count, missing_count
FROM cycle_count_products WHERE cycle_count_id = 1
ORDER BY missing_count DESC LIMIT 20;

-- accuracy by division
SELECT division, sum(expected_count) expected, sum(seen_count) seen,
       round(100.0 * sum(matched_count) / nullif(sum(expected_count), 0), 2) AS accuracy
FROM cycle_count_products WHERE cycle_count_id = 1 GROUP BY division ORDER BY expected DESC;

-- non-sellable reasons
SELECT e->>'subtype' AS reason, sum((e->>'quantity')::int) AS qty
FROM cycle_count_products, jsonb_array_elements(non_sellable_data) e
WHERE cycle_count_id = 1 GROUP BY 1 ORDER BY 2 DESC;
```

### Cycle-count API

| Method   | Path                                    | Purpose                                                                  |
| -------- | --------------------------------------- | ------------------------------------------------------------------------ |
| `POST`   | `/api/cycle-counts`                     | Import an export. Body is the raw `CC_<id>.json`, or `{ filename, data }` |
| `GET`    | `/api/cycle-counts`                     | Recent counts with store and row counts                                  |
| `GET`    | `/api/cycle-counts/:id`                 | One count with its locations                                             |
| `GET`    | `/api/cycle-counts/:id/products`        | Paginated products. Query: `page`, `pageSize` (≤500), `search`, `onlyDiscrepancies=true` |
| `DELETE` | `/api/cycle-counts/:id`                 | Remove a count and its products/locations                                |
| `GET`    | `/api/stores`                           | Stores with number of counts                                             |

```bash
curl -X POST http://localhost:4000/api/cycle-counts \
  -H 'Content-Type: application/json' \
  --data-binary @"CC_1788217619442.json"
# {"message":"Imported cycle count 1297507: 4897 products, 3 locations.", ...}

curl 'http://localhost:4000/api/cycle-counts/1/products?onlyDiscrepancies=true&search=jordan'
```

Validation is lenient on unknown keys so newer exports still import. Required fields are `ccId`, `store.gln/number/name/type`, `product.sku` on every product, and `bizLocation.gln` on every location. Errors list the failing path, for example `data.ccProductList.12.product.sku`.

**Postman:** `POST http://localhost:4000/api/cycle-counts`, Body → raw → JSON, paste the file contents (or use Body → binary and pick the file with a `Content-Type: application/json` header). The default limit is 50 MB (`MAX_IMPORT_BODY`).

## Validation rules

Applied to `POST /api/records`.

- Body must be valid JSON. Parse errors are reported with line and column where available.
- Top-level value must be a **single object** or an **array of objects**. Primitives, `null`, and empty arrays are rejected.
- Every object must have at least one property.
- Arrays are limited to 10,000 objects per submission. Nesting is limited to 32 levels.
- Property names must be non-empty and under 256 characters. Strings must not contain `\u0000` (not storable in `jsonb`).
- Request body is limited to `MAX_JSON_BODY` (default 25 MB).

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
### `DELETE /api/batches/:id` → removes the batch and every record imported with it
### `GET /api/health` → `{ "status": "ok", "database": "up" }` or `503`

### curl examples

```bash
curl -X POST http://localhost:4000/api/records \
  -H 'Content-Type: application/json' \
  -d '{"data":[{"name":"Ada","born":1815},{"name":"Grace","born":1906}]}'

curl 'http://localhost:4000/api/records?page=1&pageSize=10'
```

## Deploying to DigitalOcean

DigitalOcean Managed PostgreSQL only accepts SSL connections and signs its certificate with DigitalOcean's own CA, which Node does not trust by default. Without SSL configuration you get one of:

- `no pg_hba.conf entry for host "...", user "...", database "...", no encryption` (SSL not enabled)
- `self-signed certificate in certificate chain` / `SELF_SIGNED_CERT_IN_CHAIN` (SSL on, CA not trusted)

The pool configures SSL explicitly from the variables above; any `?sslmode=` in `DATABASE_URL` is ignored.

### App Platform (recommended)

A ready-made spec lives in `.do/app.yaml`. Apply it with `doctl apps update <app-id> --spec .do/app.yaml` (or `doctl apps create --spec .do/app.yaml`). App Platform does not read the file on push, so re-run that command after editing it.

If you configure the app in the console instead, use these settings:

| Setting        | Value                                                                    |
| -------------- | ------------------------------------------------------------------------ |
| Source dir     | `/` (the repo root; npm workspaces need the root `package.json`)         |
| Build command  | `npm ci && npm run build`                                                |
| Run command    | `npm start` (pending migrations are applied at startup)                  |
| HTTP port      | `4000` (or set `PORT` to match)                                          |

Environment variables (Settings → App-Level Environment Variables):

```
NODE_ENV=production
DATABASE_URL=${db.DATABASE_URL}        # bindable variable from the attached database
DATABASE_CA_CERT=${db.CA_CERT}         # bindable variable; enables certificate verification
TRUST_PROXY=true
CORS_ORIGIN=https://<your-app>.ondigitalocean.app
```

`db` is the component name of your database in the app spec; adjust if you named it differently. With `DATABASE_CA_CERT` set, the certificate is fully verified. If you skip it, the connection is still encrypted but unverified, and the server logs a warning at startup.

### Droplet / Docker / other hosts

Download the CA certificate from the cluster's **Connection details** panel and provide it as a single-line value with `\n` escapes, or paste the multi-line PEM into your secrets manager:

```
DATABASE_URL=postgres://doadmin:<password>@<host>:25060/defaultdb
DATABASE_CA_CERT="-----BEGIN CERTIFICATE-----\nMIIEQTCCAqmgAw...\n-----END CERTIFICATE-----"
```

Fastest unblock while testing (encrypted, but the certificate is not verified):

```
DATABASE_SSL=true
DATABASE_SSL_REJECT_UNAUTHORIZED=false
```

### Checking the connection

On startup the server prints the effective SSL mode and a hint for the three common failures:

```
Cannot connect to PostgreSQL at postgres://***@db...ondigitalocean.com:25060/defaultdb
self-signed certificate in certificate chain
SSL: on (verify=true, ca=none)
Hint: certificate not trusted. Set DATABASE_CA_CERT to the provider CA (PEM), or DATABASE_SSL_REJECT_UNAUTHORIZED=false.
```

Also make sure the App Platform app (or the Droplet's IP) is added under the database cluster's **Trusted Sources**, otherwise the connection times out before SSL is negotiated.

## Production build

```bash
npm run build
NODE_ENV=production npm start          # API and index page on $PORT
```

The index page is served by Express from `server/public`, so a single process serves everything.

## Troubleshooting

- **`Cannot connect to PostgreSQL`** on startup: check that PostgreSQL is running (`pg_isready`) and that `DATABASE_URL` has the right user, password, and port.
- **`database "datavault" does not exist`**: run `npm run db:create` (or `createdb datavault`).
- **`function gen_random_uuid() does not exist`**: you are on PostgreSQL 12 or older. Run `CREATE EXTENSION pgcrypto;` in the database, or upgrade.
- **Index page is blank / "API unreachable"**: the server is not running, or the browser blocked the request. Check `GET /api/health`.
