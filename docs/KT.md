# DataVault: knowledge transfer guide

Read this first. It explains what the system does, how data moves through it, why it is built this way, and what to watch out for. Details live in two other documents:

- [README](../README.md): setup, environment variables, schema, deployment settings
- [API guide](API.md): every endpoint with sample payloads, suitable for sharing with API consumers

## 1. What it does

DataVault receives JSON over HTTP and stores it in PostgreSQL. It accepts two kinds of data:

| Kind | Endpoint | Stored as |
| --- | --- | --- |
| **Cycle-count exports**: `CC_<id>.json` files with the result of a retail stock count (expected and seen quantities per SKU) | `POST /api/cycle-counts` | Structured tables: `stores`, `cycle_counts`, `cycle_count_products`, `cycle_count_locations` |
| **Any other JSON** | `POST /api/records` | One JSONB row per object in `records`, grouped by submission in `batches` |

There is no application UI. Data is sent with Postman, curl or another client. The page at `/` is a read-only table browser for checking what was stored.

## 2. How it fits together

```mermaid
flowchart LR
  client["Postman / curl / other client"] -->|POST JSON| api
  browser["Browser: table viewer at /"] -->|GET /api/tables| api
  subgraph app["One Node.js process (Express 5, TypeScript)"]
    api["Routes"] --> val["Validation (zod)"] --> svc["Services (SQL)"]
  end
  svc --> db[("PostgreSQL")]
```

The same process serves the API and the browser page. The code uses plain SQL through `pg`, with no ORM.

| Folder in `server/src` | Responsibility |
| --- | --- |
| `routes/` | URL, validation to apply, HTTP status. No SQL. |
| `validation/` | zod schemas and payload limits |
| `services/` | All SQL and transactions |
| `middleware/` | `validate()` and the error handler |
| `db/` | Connection pool, SSL settings, migration runner |
| `config/env.ts` | Reads and validates environment variables; the process exits if they are invalid |

## 3. What happens during a cycle-count import

This is the main flow. Follow it in `routes/cycleCounts.ts`, `validation/cycleCount.ts` and `services/cycleCountService.ts`.

1. **Parse.** The body can be up to 50 MB. It is either the raw export or `{ "filename", "data" }`.
2. **Validate.** Only the identifying fields are required (`ccId`, the store fields, each product's `sku`, each location's `gln`). Unknown fields are accepted. A failure returns `400` with the path of each bad field.
3. **Open a transaction.** Everything below succeeds or fails together.
4. **Upsert the store**, matched on `gln`.
5. **Upsert the cycle count**, matched on `ccId`.
6. **If the `ccId` already existed**, delete its old products and locations.
7. **Bulk insert** products and locations, using one query per list.
8. **Commit** and return `201` for a new count or `200` for a replacement.

Generic JSON follows the same pattern: validate, then insert one `batches` row and all `records` rows in one transaction.

## 4. Design decisions

| Decision | Reason |
| --- | --- |
| Re-importing a `ccId` replaces the earlier data | A sender can retry safely without creating duplicates |
| Unknown fields are accepted | A newer export format does not break imports |
| Product details are copied onto every count row | They are a snapshot at count time; there is no product master table |
| Negative quantities are allowed | The source data contains them |
| Bulk insert with `jsonb_to_recordset` | A count can have thousands of products; this avoids one query per row |
| Migrations run at startup under an advisory lock | Production runs two instances, and only one may migrate at a time |
| SSL is configured in code and `?sslmode=` is ignored | DigitalOcean signs database certificates with its own CA, which Node does not trust by default |

## 5. Live walkthrough

Start the app using the [README setup steps](../README.md#setup), then:

```bash
# 1. Is it up?
curl http://localhost:4000/api/health

# 2. Import a small cycle count: returns 201 and "replaced": false
curl -X POST http://localhost:4000/api/cycle-counts \
  -H 'Content-Type: application/json' \
  -d '{
    "ccId": "KT-DEMO-1",
    "store": { "gln": "KT-DEMO-STORE", "number": "0000", "name": "KT Demo Store", "type": "STORE" },
    "ccProductList": [
      { "product": { "sku": "SKU-1", "name": "Demo shoe" }, "expectedCount": 3, "seenCount": 2, "matchedCount": 2, "missingCount": 1 },
      { "product": { "sku": "SKU-2", "name": "Demo shirt" }, "expectedCount": 5, "seenCount": 5, "matchedCount": 5 }
    ],
    "countedLocationData": [ { "bizLocation": { "gln": "KT-DEMO-FLOOR", "type": "SALESFLOOR" } } ]
  }'

# 3. Run step 2 again: returns 200 and "replaced": true, with no duplicate rows

# 4. Show only the SKUs that did not match. Use the cycleCountId from step 2.
curl 'http://localhost:4000/api/cycle-counts/<cycleCountId>/products?onlyDiscrepancies=true'

# 5. See a validation error with the failing paths
curl -X POST http://localhost:4000/api/cycle-counts \
  -H 'Content-Type: application/json' -d '{"ccId":"KT-BAD"}'

# 6. Clean up. The demo store row stays, because there is no endpoint to delete a store.
curl -X DELETE http://localhost:4000/api/cycle-counts/<cycleCountId>
```

Between steps, open <http://localhost:4000> to see the rows. Run this locally, not against production.

## 6. Deployment

Production runs on DigitalOcean App Platform in Sydney: two instances and a managed PostgreSQL 18 database.

```
push to main  →  App Platform builds  →  new instances start  →  pending migrations run  →  health check  →  live
```

- **A push to `main` deploys to production**, including any new migration. The repository has no CI step in between.
- **Changes to `.do/app.yaml` are not picked up by a push.** Apply them with `doctl apps update <app-id> --spec .do/app.yaml`. Changes made in the DigitalOcean console are not written back to the file.
- **Migrations only go forward.** There is no rollback script, and editing a migration that has already run has no effect. Add a new numbered file instead.
- **Two instances run different versions briefly during a deploy**, so a migration should not break the version that is still running.
- If a migration fails, the new instance exits and logs `Migration failed: ...`.

## 7. Common changes

**Store a new field from the export**
1. Add a migration, for example `003_add_xyz.sql`, with `ALTER TABLE ... ADD COLUMN`.
2. Add the field to the schema in `validation/cycleCount.ts`.
3. Add it to the insert in `services/cycleCountService.ts`. For a `cycle_counts` column, also update the `ON CONFLICT DO UPDATE` list, or re-imports will not refresh it.
4. Add it to the read mapping in the same file if the API should return it.

**Add an endpoint**
1. Put the SQL in a service and the route in `routes/`, using `validate()` for input.
2. Register a new router in `app.ts`. The cycle-count router is registered *before* the global JSON parser so that it can use its own 50 MB limit. Keep that order.
3. Update `docs/API.md`.

Run `npm run typecheck` before pushing.

## 8. Known gaps and risks

**Address first**

1. **The API has no authentication.** Anyone who can reach the URL can import, read and delete data. `/api/tables` also exposes every table in the `public` schema, including the user IDs in cycle counts. CORS does not prevent this, because it only restricts browsers.
2. **There are no automated tests or CI**, although every push to `main` goes to production.

**Behaviour to know about**

- Deletes are permanent, and a re-import overwrites the earlier version. No history is kept.
- The original export file is not stored. Unknown fields on the count or its products are dropped. Locations are the exception: they keep the original entry in a `raw` column.
- If an export repeats a SKU, the last one wins. If it repeats a location, the first one wins.
- A badly formatted timestamp passes validation and then fails in PostgreSQL, so the client gets `500 DATABASE_ERROR` instead of a `400`.
- Deleting a single record does not update `record_count` on its batch.
- `GET /api/cycle-counts` returns at most 200 counts and `GET /api/batches` at most 50, with no paging.
- `/api/tables` counts every row in every table on each call, and its filter scans the whole table. Both will slow down as data grows.

## 9. When something goes wrong

| Symptom | Check |
| --- | --- |
| App does not start | Runtime logs. Startup prints the reason: invalid environment, database connection (with an SSL hint) or a failed migration. |
| `/api/health` returns `503` | The app is running but cannot reach the database. Check the cluster status and its Trusted Sources. |
| `400` on import | `error.details[].path` names the failing field |
| `413` on import | The body is over `MAX_IMPORT_BODY` (50 MB) or `MAX_JSON_BODY` (25 MB) |
| `500 DATABASE_ERROR` on import | Look for `Database error` in the logs. A bad timestamp or a number too large for its column are likely causes. |

## 10. Handover checklist

- [ ] Access to the GitHub repository `elumitas-india/datavault`
- [ ] Access to the DigitalOcean project (app, database, logs), and `doctl` set up
- [ ] Database backup and restore settings reviewed in DigitalOcean
- [ ] App running locally and the walkthrough in section 5 completed
- [ ] A real `CC_<id>.json` export imported locally
- [ ] Owner agreed for the authentication and testing gaps in section 8
