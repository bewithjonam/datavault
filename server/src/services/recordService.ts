import { pool, withTransaction } from '../db/pool.js';
import { NotFoundError } from '../errors.js';
import type { JsonObject, ListRecordsQuery } from '../validation/records.js';

export interface RecordRow {
  id: number;
  batchId: string;
  position: number;
  data: JsonObject;
  createdAt: string;
}

export interface BatchRow {
  id: string;
  source: 'paste' | 'upload';
  filename: string | null;
  recordCount: number;
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface DbRecord {
  id: string; // BIGSERIAL comes back as string from pg
  batch_id: string;
  position: number;
  data: JsonObject;
  created_at: Date;
}

interface DbBatch {
  id: string;
  source: 'paste' | 'upload';
  filename: string | null;
  record_count: number;
  created_at: Date;
}

const toRecord = (r: DbRecord): RecordRow => ({
  id: Number(r.id),
  batchId: r.batch_id,
  position: r.position,
  data: r.data,
  createdAt: r.created_at.toISOString(),
});

const toBatch = (b: DbBatch): BatchRow => ({
  id: b.id,
  source: b.source,
  filename: b.filename,
  recordCount: b.record_count,
  createdAt: b.created_at.toISOString(),
});

export async function insertRecords(
  records: JsonObject[],
  meta: { source: 'paste' | 'upload'; filename?: string | undefined },
): Promise<{ batch: BatchRow; records: RecordRow[] }> {
  return withTransaction(async (client) => {
    const batchRes = await client.query<DbBatch>(
      `INSERT INTO batches (source, filename, record_count)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [meta.source, meta.filename ?? null, records.length],
    );
    const batch = batchRes.rows[0]!;

    // Single multi-row insert using unnest; each JSON object is passed as a serialised string.
    const recordRes = await client.query<DbRecord>(
      `INSERT INTO records (batch_id, position, data)
       SELECT $1::uuid, ord - 1, val
       FROM unnest($2::jsonb[]) WITH ORDINALITY AS t(val, ord)
       RETURNING *`,
      [batch.id, records.map((r) => JSON.stringify(r))],
    );

    return { batch: toBatch(batch), records: recordRes.rows.map(toRecord) };
  });
}

export async function listRecords(query: ListRecordsQuery): Promise<Page<RecordRow>> {
  const { page, pageSize, batchId } = query;
  const where = batchId ? 'WHERE batch_id = $1' : '';
  const params: unknown[] = batchId ? [batchId] : [];

  const countRes = await pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM records ${where}`, params);
  const total = Number(countRes.rows[0]?.count ?? 0);

  const offset = (page - 1) * pageSize;
  const rowsRes = await pool.query<DbRecord>(
    `SELECT * FROM records ${where}
     ORDER BY created_at DESC, id DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, offset],
  );

  return {
    items: rowsRes.rows.map(toRecord),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getRecord(id: number): Promise<RecordRow> {
  const res = await pool.query<DbRecord>('SELECT * FROM records WHERE id = $1', [id]);
  const row = res.rows[0];
  if (!row) throw new NotFoundError(`Record ${id} not found`);
  return toRecord(row);
}

export async function deleteRecord(id: number): Promise<void> {
  const res = await pool.query('DELETE FROM records WHERE id = $1', [id]);
  if (res.rowCount === 0) throw new NotFoundError(`Record ${id} not found`);
}

/** Deletes a batch and, via ON DELETE CASCADE, every record that came from it. */
export async function deleteBatch(id: string): Promise<{ recordsDeleted: number }> {
  return withTransaction(async (client) => {
    const count = await client.query<{ c: string }>('SELECT COUNT(*)::text AS c FROM records WHERE batch_id = $1', [id]);
    const res = await client.query('DELETE FROM batches WHERE id = $1', [id]);
    if (res.rowCount === 0) throw new NotFoundError(`Batch ${id} not found`);
    return { recordsDeleted: Number(count.rows[0]?.c ?? 0) };
  });
}

export async function listBatches(limit = 50): Promise<BatchRow[]> {
  const res = await pool.query<DbBatch>('SELECT * FROM batches ORDER BY created_at DESC LIMIT $1', [limit]);
  return res.rows.map(toBatch);
}
