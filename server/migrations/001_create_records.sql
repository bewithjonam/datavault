-- 001_create_records.sql
-- A "batch" is one upload/paste action. Each top-level JSON object in the
-- submitted payload becomes one row in "records", linked to its batch.

CREATE TABLE IF NOT EXISTS batches (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source        TEXT NOT NULL CHECK (source IN ('paste', 'upload')),
  filename      TEXT,
  record_count  INTEGER NOT NULL CHECK (record_count > 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS records (
  id          BIGSERIAL PRIMARY KEY,
  batch_id    UUID NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,                 -- index of the object within its batch
  data        JSONB NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (batch_id, position)
);

CREATE INDEX IF NOT EXISTS records_batch_id_idx  ON records (batch_id);
CREATE INDEX IF NOT EXISTS records_created_at_idx ON records (created_at DESC);
-- GIN index enables fast containment queries such as: data @> '{"status":"active"}'
CREATE INDEX IF NOT EXISTS records_data_gin_idx  ON records USING GIN (data jsonb_path_ops);
