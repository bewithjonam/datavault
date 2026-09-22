# DataVault API

Base URL: `https://rameshdatavault-3irzq.ondigitalocean.app`
Local:    `http://localhost:4000`

All requests and responses are JSON. Send `Content-Type: application/json`.
Browse everything that has been stored at the base URL in a browser (read-only table viewer).

Errors always look like:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Invalid request body.", "details": [ { "path": "data.ccId", "message": "Required" } ] } }
```

---

## 1. Cycle-count import

### `POST /api/cycle-counts`

Body: the cycle-count export file (`CC_<id>.json`) exactly as exported. Up to 50 MB.
Re-posting the same `ccId` replaces that count's products and locations (safe to retry).

**Minimal valid payload** (only the required fields, plus one product and one location):

```json
{
  "ccId": "1297507",
  "store": {
    "gln": "9328590.03018.0",
    "number": "3018",
    "name": "3018-Chadstone",
    "type": "STORE"
  },
  "ccClientStatus": "ACCEPTED",
  "ccServerStatus": "SUCCEEDED",
  "ccType": "INDIVIDUAL",
  "ccMode": "AUTHORITATIVE",
  "ccStartTime": "2026-08-31T23:06:57.143Z",
  "ccDeviceEndTime": "2026-08-31T23:06:57.207Z",
  "acceptedUserId": "RSM.3018@ausrpg",
  "totalExpectedCount": 3,
  "totalSeenCount": 2,
  "totalMatchedCount": 2,
  "totalExtraCount": 0,
  "totalMissingCount": 1,
  "accuracy": 66.67,
  "skuAccuracy": 50.0,
  "ccProductList": [
    {
      "product": {
        "sku": "198959317864",
        "name": "AIR JORDAN 6 RETRO LOW GG",
        "Style": "IQ5976",
        "StyleColour": "IQ5976-100",
        "Size": "7Y",
        "Category": "JORDAN",
        "Division": "FOOTWEAR",
        "Buyer": "FA",
        "Gender": "KIDS"
      },
      "expectedCount": 1,
      "seenCount": 1,
      "matchedCount": 1,
      "extraCount": 0,
      "missingCount": 0,
      "sellableCount": 1,
      "nonSellableCount": 0,
      "sellableMatchedCount": 1,
      "sellableExtraCount": 0,
      "sellableMissingCount": 0,
      "accuracy": 100.0,
      "skuAccuracy": 100.0,
      "ccApprovalThreshold": 90.0
    },
    {
      "product": {
        "sku": "192499276483",
        "name": "NIKE SHOX TL",
        "Style": "AV3595",
        "StyleColour": "AV3595-002",
        "Size": "9",
        "Category": "SPORTS INSPIRED",
        "Division": "FOOTWEAR",
        "Buyer": "FA26",
        "Gender": "MENS"
      },
      "expectedCount": 2,
      "seenCount": 1,
      "matchedCount": 1,
      "extraCount": 0,
      "missingCount": 1,
      "sellableCount": 1,
      "nonSellableCount": 1,
      "sellableMatchedCount": 1,
      "sellableExtraCount": 0,
      "sellableMissingCount": 1,
      "accuracy": 50.0,
      "skuAccuracy": 0.0,
      "ccApprovalThreshold": 90.0,
      "NonSellableData": [
        { "type": "RETIRED", "subtype": "POTENTIAL_THEFT", "description": "Item flagged due to potential theft", "quantity": 1 }
      ]
    }
  ],
  "countedLocationData": [
    {
      "countId": "1297216",
      "bizLocation": {
        "gln": "9328590.03018.0.8",
        "name": "3018-SalesFloor",
        "displayName": "3018-SalesFloor",
        "type": "SALESFLOOR"
      },
      "ccStartTime": "2026-08-31T21:04:35.990Z",
      "ccDeviceEndTime": "2026-08-31T22:03:35.487Z",
      "performedUserId": "RSM.3018,ausrpg"
    }
  ],
  "uncountedLocationData": []
}
```

Required fields: `ccId`, `store.gln`, `store.number`, `store.name`, `store.type`, `product.sku` on every product, `bizLocation.gln` on every location. Everything else is optional. Unknown fields are ignored, so the full export works unchanged.

Optional wrapper if you want to record the file name:

```json
{ "filename": "CC_1788217619442.json", "data": { ...the export... } }
```

**Response `201 Created`** (or `200 OK` when replacing an existing count):

```json
{
  "message": "Imported cycle count 1297507: 2 products, 1 locations.",
  "cycleCountId": 1,
  "ccId": "1297507",
  "storeId": 1,
  "productCount": 2,
  "locationCount": 1,
  "replaced": false
}
```

**curl**

```bash
curl -X POST https://rameshdatavault-3irzq.ondigitalocean.app/api/cycle-counts \
  -H "Content-Type: application/json" \
  --data-binary @"CC_1788217619442.json"
```

**Postman**: method `POST`, URL above, Body → `raw` → `JSON`, paste the file contents. Or Body → `binary`, choose the file, and add header `Content-Type: application/json`.

### Read back

| Method   | Path                                                   | Notes                                                        |
| -------- | ------------------------------------------------------ | ------------------------------------------------------------ |
| `GET`    | `/api/cycle-counts`                                    | All imported counts with store and totals                    |
| `GET`    | `/api/cycle-counts/{id}`                               | One count plus its locations                                 |
| `GET`    | `/api/cycle-counts/{id}/products`                      | Products, sorted by missing then extra count                 |
|          | `?page=1&pageSize=50`                                  | Paging, `pageSize` up to 500                                 |
|          | `?search=jordan`                                       | Matches sku, name, or style colour                           |
|          | `?onlyDiscrepancies=true`                              | Only rows where missing or extra count is non-zero           |
| `DELETE` | `/api/cycle-counts/{id}`                               | Removes the count and all its products and locations         |
| `GET`    | `/api/stores`                                          | Stores with the number of counts each                        |

`{id}` is the numeric `cycleCountId` returned by the import, not the `ccId`.

Example:

```bash
curl "https://rameshdatavault-3irzq.ondigitalocean.app/api/cycle-counts/1/products?onlyDiscrepancies=true&pageSize=20"
```

---

## 2. Generic JSON storage

For any other JSON you want to keep. Each top-level object becomes one row in the `records` table.

### `POST /api/records`

```json
{
  "source": "paste",
  "filename": "optional-name.json",
  "data": [
    { "name": "Ada Lovelace", "role": "Mathematician", "born": 1815 },
    { "name": "Grace Hopper", "role": "Computer scientist", "born": 1906 }
  ]
}
```

`data` is a single object or an array of objects (up to 10,000). `source` is `paste` or `upload`, default `paste`. `filename` is optional. Body limit 25 MB.

Response `201`:

```json
{
  "message": "Inserted 2 records.",
  "batch": { "id": "7e52dc8c-4fb9-4919-ae7d-a2f3a8a9d8b8", "source": "paste", "filename": null, "recordCount": 2, "createdAt": "2026-09-22T06:46:10.539Z" },
  "records": [
    { "id": 1, "batchId": "7e52dc8c-…", "position": 0, "data": { "name": "Ada Lovelace", "role": "Mathematician", "born": 1815 }, "createdAt": "…" },
    { "id": 2, "batchId": "7e52dc8c-…", "position": 1, "data": { "name": "Grace Hopper", "role": "Computer scientist", "born": 1906 }, "createdAt": "…" }
  ]
}
```

| Method   | Path                                         | Notes                                   |
| -------- | -------------------------------------------- | --------------------------------------- |
| `GET`    | `/api/records?page=1&pageSize=25`            | Newest first, `pageSize` up to 100      |
| `GET`    | `/api/records?batchId={uuid}`                | Only rows from one submission           |
| `GET`    | `/api/records/{id}`                          | One row                                 |
| `DELETE` | `/api/records/{id}`                          | Returns `204`                           |
| `GET`    | `/api/batches`                               | Recent submissions                      |
| `DELETE` | `/api/batches/{uuid}`                        | Removes a submission and all its records |

---

## 3. Raw table access (read-only)

The same endpoints the browser page uses.

| Method | Path                                                              | Notes                                          |
| ------ | ----------------------------------------------------------------- | ---------------------------------------------- |
| `GET`  | `/api/tables`                                                     | Every table with row count and column names    |
| `GET`  | `/api/tables/{name}?page=1&pageSize=50&orderBy=id&dir=desc`       | Rows. `pageSize` up to 200                     |
| `GET`  | `/api/tables/{name}?filter=text`                                  | Case-insensitive match across all columns      |

Tables: `stores`, `cycle_counts`, `cycle_count_products`, `cycle_count_locations`, `records`, `batches`, `schema_migrations`.

---

## 4. Health

`GET /api/health` → `{ "status": "ok", "database": "up" }`

---

## Common errors

| Status | Code                    | Meaning                                                     |
| ------ | ----------------------- | ----------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`      | A required field is missing or has the wrong type. See `details[].path` |
| 400    | `INVALID_JSON`          | Body is not valid JSON                                      |
| 404    | `NOT_FOUND`             | Unknown id or route                                         |
| 413    | `PAYLOAD_TOO_LARGE`     | Over 50 MB (cycle counts) or 25 MB (records)                |
| 503    | `DATABASE_UNAVAILABLE`  | Database connection problem, retry                          |
