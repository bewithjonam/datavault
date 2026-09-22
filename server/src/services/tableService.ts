import { pool } from '../db/pool.js';
import { NotFoundError, ValidationError } from '../errors.js';

export interface TableInfo {
  name: string;
  rowCount: number;
  columns: string[];
}

interface ColumnMeta {
  name: string;
  dataType: string;
}

/** Tables in the public schema. Acts as the allow-list for browsing. */
export async function listTables(): Promise<TableInfo[]> {
  const tables = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
     ORDER BY table_name`,
  );

  const out: TableInfo[] = [];
  for (const { table_name } of tables.rows) {
    const cols = await getColumns(table_name);
    const count = await pool.query<{ c: string }>(`SELECT COUNT(*)::text AS c FROM ${quoteIdent(table_name)}`);
    out.push({ name: table_name, rowCount: Number(count.rows[0]?.c ?? 0), columns: cols.map((c) => c.name) });
  }
  return out;
}

async function getColumns(table: string): Promise<ColumnMeta[]> {
  const res = await pool.query<{ column_name: string; data_type: string }>(
    `SELECT column_name, data_type FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position`,
    [table],
  );
  return res.rows.map((r) => ({ name: r.column_name, dataType: r.data_type }));
}

async function assertTable(table: string): Promise<ColumnMeta[]> {
  const cols = await getColumns(table);
  if (cols.length === 0) throw new NotFoundError(`Table "${table}" does not exist`);
  return cols;
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

export interface BrowseQuery {
  page: number;
  pageSize: number;
  orderBy?: string | undefined;
  dir: 'asc' | 'desc';
  filter?: string | undefined; // free-text match against every column (cast to text)
}

export async function browseTable(table: string, q: BrowseQuery) {
  const cols = await assertTable(table);
  const colNames = cols.map((c) => c.name);

  const orderCol = q.orderBy ?? (colNames.includes('id') ? 'id' : colNames[0]!);
  if (!colNames.includes(orderCol)) {
    throw new ValidationError(`Unknown column "${orderCol}" for table "${table}".`, [
      { path: 'orderBy', message: `Must be one of: ${colNames.join(', ')}` },
    ]);
  }

  const params: unknown[] = [];
  let where = '';
  if (q.filter) {
    params.push(`%${q.filter}%`);
    where = `WHERE ${colNames.map((c) => `${quoteIdent(c)}::text ILIKE $1`).join(' OR ')}`;
  }

  const total = Number(
    (await pool.query<{ c: string }>(`SELECT COUNT(*)::text AS c FROM ${quoteIdent(table)} ${where}`, params)).rows[0]?.c ?? 0,
  );

  const rows = await pool.query<Record<string, unknown>>(
    `SELECT * FROM ${quoteIdent(table)} ${where}
     ORDER BY ${quoteIdent(orderCol)} ${q.dir === 'asc' ? 'ASC' : 'DESC'} NULLS LAST
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, q.pageSize, (q.page - 1) * q.pageSize],
  );

  return {
    table,
    columns: cols,
    rows: rows.rows,
    total,
    page: q.page,
    pageSize: q.pageSize,
    totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
    orderBy: orderCol,
    dir: q.dir,
  };
}
