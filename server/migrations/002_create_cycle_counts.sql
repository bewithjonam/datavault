-- 002_create_cycle_counts.sql
-- Structured tables for retail cycle-count exports (CC_<id>.json).
--
--   stores                 one row per physical store (upserted by GLN)
--   cycle_counts           one row per exported cycle count (the JSON root)
--   cycle_count_products   one row per ccProductList item (per-SKU counts)
--   cycle_count_locations  one row per counted / uncounted location

CREATE TABLE IF NOT EXISTS stores (
  id          SERIAL PRIMARY KEY,
  gln         TEXT NOT NULL UNIQUE,          -- store.gln
  number      TEXT NOT NULL,                 -- store.number
  name        TEXT NOT NULL,                 -- store.name
  type        TEXT NOT NULL,                 -- store.type (STORE, ...)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cycle_counts (
  id                                        BIGSERIAL PRIMARY KEY,
  cc_id                                     TEXT NOT NULL UNIQUE,          -- ccId
  store_id                                  INTEGER NOT NULL REFERENCES stores(id),
  client_status                             TEXT,                          -- ccClientStatus
  server_status                             TEXT,                          -- ccServerStatus
  cc_type                                   TEXT,                          -- ccType
  cc_mode                                   TEXT,                          -- ccMode
  start_time                                TIMESTAMPTZ,                   -- ccStartTime
  device_end_time                           TIMESTAMPTZ,                   -- ccDeviceEndTime
  accepted_time                             TIMESTAMPTZ,                   -- ccAcceptedTime
  acceptance_completion_time                TIMESTAMPTZ,                   -- ccAcceptanceCompletionTime
  last_streamed_msg_time                    TIMESTAMPTZ,                   -- ccLastStreamedMsgTime ('' -> NULL)
  accepted_user_id                          TEXT,
  session_id                                TEXT,
  product_data_level                        TEXT,
  accuracy_calc_mode                        TEXT,                          -- ccAccuracyCalcMode
  accuracy_threshold                        NUMERIC(6,2),                  -- ccAccuracyThreshold
  accuracy                                  NUMERIC(6,2),
  sku_accuracy                              NUMERIC(6,2),
  total_expected_count                      INTEGER,
  total_seen_count                          INTEGER,
  total_matched_count                       INTEGER,
  total_extra_count                         INTEGER,
  total_missing_count                       INTEGER,
  total_sellable_count                      INTEGER,
  total_non_sellable_count                  INTEGER,
  total_sellable_matched_count              INTEGER,
  total_sellable_extra_count                INTEGER,
  total_sellable_missing_count              INTEGER,
  data_received_progress                    NUMERIC(6,2),
  item_received_count                       INTEGER,
  is_force_process_enabled                  BOOLEAN,
  is_manually_released                      BOOLEAN,                       -- isManuallyReleasedCC
  soh_includes_only_sellable                BOOLEAN,
  has_more                                  BOOLEAN,
  is_all_cycle_countable_locations_included BOOLEAN,
  udfs                                      JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_filename                           TEXT,
  imported_at                               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cycle_counts_store_id_idx   ON cycle_counts (store_id);
CREATE INDEX IF NOT EXISTS cycle_counts_start_time_idx ON cycle_counts (start_time DESC);

CREATE TABLE IF NOT EXISTS cycle_count_products (
  id                      BIGSERIAL PRIMARY KEY,
  cycle_count_id          BIGINT NOT NULL REFERENCES cycle_counts(id) ON DELETE CASCADE,
  -- product.*  (snapshot of the product master at count time)
  sku                     TEXT NOT NULL,
  name                    TEXT,
  style                   TEXT,
  style_colour            TEXT,
  size                    TEXT,
  category                TEXT,
  division                TEXT,
  buyer                   TEXT,
  gender                  TEXT,
  -- count results (source data can be negative, so no >= 0 checks)
  expected_count          INTEGER NOT NULL DEFAULT 0,
  seen_count              INTEGER NOT NULL DEFAULT 0,
  matched_count           INTEGER NOT NULL DEFAULT 0,
  extra_count             INTEGER NOT NULL DEFAULT 0,
  missing_count           INTEGER NOT NULL DEFAULT 0,
  sellable_count          INTEGER NOT NULL DEFAULT 0,
  non_sellable_count      INTEGER NOT NULL DEFAULT 0,
  sellable_matched_count  INTEGER NOT NULL DEFAULT 0,
  sellable_extra_count    INTEGER NOT NULL DEFAULT 0,
  sellable_missing_count  INTEGER NOT NULL DEFAULT 0,
  accuracy                NUMERIC(6,2),
  sku_accuracy            NUMERIC(6,2),
  approval_threshold      NUMERIC(6,2),                -- ccApprovalThreshold
  -- NonSellableData: [{ type, subtype, description, quantity }], present on a minority of rows
  non_sellable_data       JSONB,
  UNIQUE (cycle_count_id, sku)
);

CREATE INDEX IF NOT EXISTS cycle_count_products_sku_idx          ON cycle_count_products (sku);
CREATE INDEX IF NOT EXISTS cycle_count_products_style_colour_idx ON cycle_count_products (style_colour);
CREATE INDEX IF NOT EXISTS cycle_count_products_missing_idx      ON cycle_count_products (cycle_count_id, missing_count DESC);

CREATE TABLE IF NOT EXISTS cycle_count_locations (
  id                    BIGSERIAL PRIMARY KEY,
  cycle_count_id        BIGINT NOT NULL REFERENCES cycle_counts(id) ON DELETE CASCADE,
  counted               BOOLEAN NOT NULL,             -- true = countedLocationData, false = uncountedLocationData
  count_id              TEXT,                         -- countId
  location_gln          TEXT NOT NULL,                -- bizLocation.gln
  location_name         TEXT,                         -- bizLocation.name
  location_display_name TEXT,                         -- bizLocation.displayName
  location_type         TEXT,                         -- bizLocation.type (SALESFLOOR, BACKROOM, ...)
  start_time            TIMESTAMPTZ,                  -- ccStartTime
  device_end_time       TIMESTAMPTZ,                  -- ccDeviceEndTime
  performed_user_id     TEXT,
  raw                   JSONB NOT NULL,               -- original entry, kept for fields we don't model yet
  UNIQUE (cycle_count_id, location_gln, counted)
);

CREATE INDEX IF NOT EXISTS cycle_count_locations_cc_idx ON cycle_count_locations (cycle_count_id);
