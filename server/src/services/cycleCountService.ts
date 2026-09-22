import type pg from 'pg';
import { pool, withTransaction } from '../db/pool.js';
import { NotFoundError } from '../errors.js';
import type { CycleCountInput, LocationInput, ProductCountInput, ProductListQuery } from '../validation/cycleCount.js';

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

/** '' or undefined -> null; otherwise the ISO string (Postgres parses it). */
const ts = (v: string | undefined): string | null => (v && v.trim() ? v : null);
const orNull = <T>(v: T | undefined): T | null => (v === undefined ? null : v);

/* ------------------------------------------------------------------ */
/* row types                                                           */
/* ------------------------------------------------------------------ */

export interface StoreRow {
  id: number;
  gln: string;
  number: string;
  name: string;
  type: string;
}

export interface CycleCountSummary {
  id: number;
  ccId: string;
  store: StoreRow;
  clientStatus: string | null;
  serverStatus: string | null;
  ccType: string | null;
  ccMode: string | null;
  startTime: string | null;
  deviceEndTime: string | null;
  accuracy: number | null;
  skuAccuracy: number | null;
  totalExpectedCount: number | null;
  totalSeenCount: number | null;
  totalMatchedCount: number | null;
  totalExtraCount: number | null;
  totalMissingCount: number | null;
  productCount: number;
  locationCount: number;
  sourceFilename: string | null;
  importedAt: string;
}

export interface LocationRow {
  id: number;
  counted: boolean;
  countId: string | null;
  gln: string;
  name: string | null;
  displayName: string | null;
  type: string | null;
  startTime: string | null;
  deviceEndTime: string | null;
  performedUserId: string | null;
}

export interface ProductRow {
  id: number;
  sku: string;
  name: string | null;
  style: string | null;
  styleColour: string | null;
  size: string | null;
  category: string | null;
  division: string | null;
  buyer: string | null;
  gender: string | null;
  expectedCount: number;
  seenCount: number;
  matchedCount: number;
  extraCount: number;
  missingCount: number;
  sellableCount: number;
  nonSellableCount: number;
  accuracy: number | null;
  skuAccuracy: number | null;
  nonSellableData: unknown[] | null;
}

/* ------------------------------------------------------------------ */
/* import                                                              */
/* ------------------------------------------------------------------ */

export interface ImportResult {
  cycleCountId: number;
  ccId: string;
  storeId: number;
  productCount: number;
  locationCount: number;
  replaced: boolean;
}

/**
 * Imports one cycle-count export. Idempotent on ccId: re-importing the same
 * count replaces its products and locations inside a single transaction.
 */
export async function importCycleCount(input: CycleCountInput, filename?: string): Promise<ImportResult> {
  return withTransaction(async (client) => {
    const storeId = await upsertStore(client, input.store);

    const existing = await client.query<{ id: string }>('SELECT id FROM cycle_counts WHERE cc_id = $1', [input.ccId]);
    const replaced = (existing.rowCount ?? 0) > 0;

    const ccRes = await client.query<{ id: string }>(
      `INSERT INTO cycle_counts (
         cc_id, store_id, client_status, server_status, cc_type, cc_mode,
         start_time, device_end_time, accepted_time, acceptance_completion_time, last_streamed_msg_time,
         accepted_user_id, session_id, product_data_level, accuracy_calc_mode, accuracy_threshold,
         accuracy, sku_accuracy,
         total_expected_count, total_seen_count, total_matched_count, total_extra_count, total_missing_count,
         total_sellable_count, total_non_sellable_count, total_sellable_matched_count,
         total_sellable_extra_count, total_sellable_missing_count,
         data_received_progress, item_received_count,
         is_force_process_enabled, is_manually_released, soh_includes_only_sellable,
         has_more, is_all_cycle_countable_locations_included, udfs, source_filename
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10, $11,
         $12, $13, $14, $15, $16,
         $17, $18,
         $19, $20, $21, $22, $23,
         $24, $25, $26,
         $27, $28,
         $29, $30,
         $31, $32, $33,
         $34, $35, $36, $37
       )
       ON CONFLICT (cc_id) DO UPDATE SET
         store_id = EXCLUDED.store_id,
         client_status = EXCLUDED.client_status,
         server_status = EXCLUDED.server_status,
         cc_type = EXCLUDED.cc_type,
         cc_mode = EXCLUDED.cc_mode,
         start_time = EXCLUDED.start_time,
         device_end_time = EXCLUDED.device_end_time,
         accepted_time = EXCLUDED.accepted_time,
         acceptance_completion_time = EXCLUDED.acceptance_completion_time,
         last_streamed_msg_time = EXCLUDED.last_streamed_msg_time,
         accepted_user_id = EXCLUDED.accepted_user_id,
         session_id = EXCLUDED.session_id,
         product_data_level = EXCLUDED.product_data_level,
         accuracy_calc_mode = EXCLUDED.accuracy_calc_mode,
         accuracy_threshold = EXCLUDED.accuracy_threshold,
         accuracy = EXCLUDED.accuracy,
         sku_accuracy = EXCLUDED.sku_accuracy,
         total_expected_count = EXCLUDED.total_expected_count,
         total_seen_count = EXCLUDED.total_seen_count,
         total_matched_count = EXCLUDED.total_matched_count,
         total_extra_count = EXCLUDED.total_extra_count,
         total_missing_count = EXCLUDED.total_missing_count,
         total_sellable_count = EXCLUDED.total_sellable_count,
         total_non_sellable_count = EXCLUDED.total_non_sellable_count,
         total_sellable_matched_count = EXCLUDED.total_sellable_matched_count,
         total_sellable_extra_count = EXCLUDED.total_sellable_extra_count,
         total_sellable_missing_count = EXCLUDED.total_sellable_missing_count,
         data_received_progress = EXCLUDED.data_received_progress,
         item_received_count = EXCLUDED.item_received_count,
         is_force_process_enabled = EXCLUDED.is_force_process_enabled,
         is_manually_released = EXCLUDED.is_manually_released,
         soh_includes_only_sellable = EXCLUDED.soh_includes_only_sellable,
         has_more = EXCLUDED.has_more,
         is_all_cycle_countable_locations_included = EXCLUDED.is_all_cycle_countable_locations_included,
         udfs = EXCLUDED.udfs,
         source_filename = EXCLUDED.source_filename,
         imported_at = now()
       RETURNING id`,
      [
        input.ccId, storeId, orNull(input.ccClientStatus), orNull(input.ccServerStatus), orNull(input.ccType), orNull(input.ccMode),
        ts(input.ccStartTime), ts(input.ccDeviceEndTime), ts(input.ccAcceptedTime), ts(input.ccAcceptanceCompletionTime), ts(input.ccLastStreamedMsgTime),
        orNull(input.acceptedUserId), orNull(input.sessionId), orNull(input.productDataLevel), orNull(input.ccAccuracyCalcMode), orNull(input.ccAccuracyThreshold),
        orNull(input.accuracy), orNull(input.skuAccuracy),
        orNull(input.totalExpectedCount), orNull(input.totalSeenCount), orNull(input.totalMatchedCount), orNull(input.totalExtraCount), orNull(input.totalMissingCount),
        orNull(input.totalSellableCount), orNull(input.totalNonSellableCount), orNull(input.totalSellableMatchedCount),
        orNull(input.totalSellableExtraCount), orNull(input.totalSellableMissingCount),
        orNull(input.dataReceivedProgress), orNull(input.itemReceivedCount),
        orNull(input.isForceProcessEnabled), orNull(input.isManuallyReleasedCC), orNull(input.sohIncludesOnlySellable),
        orNull(input.hasMore), orNull(input.isAllCycleCountableLocationsIncluded), JSON.stringify(input.udfs), filename ?? null,
      ],
    );
    const cycleCountId = Number(ccRes.rows[0]!.id);

    if (replaced) {
      await client.query('DELETE FROM cycle_count_products WHERE cycle_count_id = $1', [cycleCountId]);
      await client.query('DELETE FROM cycle_count_locations WHERE cycle_count_id = $1', [cycleCountId]);
    }

    const productCount = await insertProducts(client, cycleCountId, input.ccProductList);
    const locationCount =
      (await insertLocations(client, cycleCountId, input.countedLocationData, true)) +
      (await insertLocations(client, cycleCountId, input.uncountedLocationData, false));

    return { cycleCountId, ccId: input.ccId, storeId, productCount, locationCount, replaced };
  });
}

async function upsertStore(client: pg.PoolClient, store: CycleCountInput['store']): Promise<number> {
  const res = await client.query<{ id: number }>(
    `INSERT INTO stores (gln, number, name, type)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (gln) DO UPDATE SET
       number = EXCLUDED.number, name = EXCLUDED.name, type = EXCLUDED.type, updated_at = now()
     RETURNING id`,
    [store.gln, store.number, store.name, store.type],
  );
  return res.rows[0]!.id;
}

/** Bulk insert via jsonb_to_recordset: one round-trip regardless of list size. */
async function insertProducts(client: pg.PoolClient, cycleCountId: number, items: ProductCountInput[]): Promise<number> {
  if (items.length === 0) return 0;

  // De-duplicate on sku (last wins) so the UNIQUE constraint cannot abort the import.
  const bySku = new Map<string, ProductCountInput>();
  for (const item of items) bySku.set(item.product.sku, item);

  const rows = [...bySku.values()].map((p) => ({
    sku: p.product.sku,
    name: orNull(p.product.name),
    style: orNull(p.product.Style),
    style_colour: orNull(p.product.StyleColour),
    size: orNull(p.product.Size),
    category: orNull(p.product.Category),
    division: orNull(p.product.Division),
    buyer: orNull(p.product.Buyer),
    gender: orNull(p.product.Gender),
    expected_count: p.expectedCount ?? 0,
    seen_count: p.seenCount ?? 0,
    matched_count: p.matchedCount ?? 0,
    extra_count: p.extraCount ?? 0,
    missing_count: p.missingCount ?? 0,
    sellable_count: p.sellableCount ?? 0,
    non_sellable_count: p.nonSellableCount ?? 0,
    sellable_matched_count: p.sellableMatchedCount ?? 0,
    sellable_extra_count: p.sellableExtraCount ?? 0,
    sellable_missing_count: p.sellableMissingCount ?? 0,
    accuracy: orNull(p.accuracy),
    sku_accuracy: orNull(p.skuAccuracy),
    approval_threshold: orNull(p.ccApprovalThreshold),
    non_sellable_data: p.NonSellableData ?? null,
  }));

  const res = await client.query(
    `INSERT INTO cycle_count_products (
       cycle_count_id, sku, name, style, style_colour, size, category, division, buyer, gender,
       expected_count, seen_count, matched_count, extra_count, missing_count,
       sellable_count, non_sellable_count, sellable_matched_count, sellable_extra_count, sellable_missing_count,
       accuracy, sku_accuracy, approval_threshold, non_sellable_data
     )
     SELECT $1, t.sku, t.name, t.style, t.style_colour, t.size, t.category, t.division, t.buyer, t.gender,
            t.expected_count, t.seen_count, t.matched_count, t.extra_count, t.missing_count,
            t.sellable_count, t.non_sellable_count, t.sellable_matched_count, t.sellable_extra_count, t.sellable_missing_count,
            t.accuracy, t.sku_accuracy, t.approval_threshold, t.non_sellable_data
     FROM jsonb_to_recordset($2::jsonb) AS t(
       sku TEXT, name TEXT, style TEXT, style_colour TEXT, size TEXT, category TEXT, division TEXT, buyer TEXT, gender TEXT,
       expected_count INTEGER, seen_count INTEGER, matched_count INTEGER, extra_count INTEGER, missing_count INTEGER,
       sellable_count INTEGER, non_sellable_count INTEGER, sellable_matched_count INTEGER, sellable_extra_count INTEGER, sellable_missing_count INTEGER,
       accuracy NUMERIC, sku_accuracy NUMERIC, approval_threshold NUMERIC, non_sellable_data JSONB
     )`,
    [cycleCountId, JSON.stringify(rows)],
  );
  return res.rowCount ?? 0;
}

async function insertLocations(client: pg.PoolClient, cycleCountId: number, items: LocationInput[], counted: boolean): Promise<number> {
  if (items.length === 0) return 0;
  const rows = items.map((l) => ({
    count_id: orNull(l.countId),
    location_gln: l.bizLocation.gln,
    location_name: orNull(l.bizLocation.name),
    location_display_name: orNull(l.bizLocation.displayName),
    location_type: orNull(l.bizLocation.type),
    start_time: ts(l.ccStartTime),
    device_end_time: ts(l.ccDeviceEndTime),
    performed_user_id: orNull(l.performedUserId),
    raw: l,
  }));
  const res = await client.query(
    `INSERT INTO cycle_count_locations (
       cycle_count_id, counted, count_id, location_gln, location_name, location_display_name, location_type,
       start_time, device_end_time, performed_user_id, raw
     )
     SELECT $1, $2, t.count_id, t.location_gln, t.location_name, t.location_display_name, t.location_type,
            t.start_time, t.device_end_time, t.performed_user_id, t.raw
     FROM jsonb_to_recordset($3::jsonb) AS t(
       count_id TEXT, location_gln TEXT, location_name TEXT, location_display_name TEXT, location_type TEXT,
       start_time TIMESTAMPTZ, device_end_time TIMESTAMPTZ, performed_user_id TEXT, raw JSONB
     )
     ON CONFLICT (cycle_count_id, location_gln, counted) DO NOTHING`,
    [cycleCountId, counted, JSON.stringify(rows)],
  );
  return res.rowCount ?? 0;
}

/* ------------------------------------------------------------------ */
/* reads                                                               */
/* ------------------------------------------------------------------ */

const SUMMARY_SELECT = `
  SELECT cc.id, cc.cc_id, cc.client_status, cc.server_status, cc.cc_type, cc.cc_mode,
         cc.start_time, cc.device_end_time, cc.accuracy, cc.sku_accuracy,
         cc.total_expected_count, cc.total_seen_count, cc.total_matched_count, cc.total_extra_count, cc.total_missing_count,
         cc.source_filename, cc.imported_at,
         s.id AS store_id, s.gln AS store_gln, s.number AS store_number, s.name AS store_name, s.type AS store_type,
         (SELECT COUNT(*) FROM cycle_count_products p WHERE p.cycle_count_id = cc.id)::int  AS product_count,
         (SELECT COUNT(*) FROM cycle_count_locations l WHERE l.cycle_count_id = cc.id)::int AS location_count
  FROM cycle_counts cc
  JOIN stores s ON s.id = cc.store_id`;

interface SummaryDb {
  id: string; cc_id: string; client_status: string | null; server_status: string | null; cc_type: string | null; cc_mode: string | null;
  start_time: Date | null; device_end_time: Date | null; accuracy: string | null; sku_accuracy: string | null;
  total_expected_count: number | null; total_seen_count: number | null; total_matched_count: number | null;
  total_extra_count: number | null; total_missing_count: number | null; source_filename: string | null; imported_at: Date;
  store_id: number; store_gln: string; store_number: string; store_name: string; store_type: string;
  product_count: number; location_count: number;
}

const numOrNull = (v: string | number | null) => (v === null ? null : Number(v));
const isoOrNull = (d: Date | null) => (d ? d.toISOString() : null);

const toSummary = (r: SummaryDb): CycleCountSummary => ({
  id: Number(r.id),
  ccId: r.cc_id,
  store: { id: r.store_id, gln: r.store_gln, number: r.store_number, name: r.store_name, type: r.store_type },
  clientStatus: r.client_status,
  serverStatus: r.server_status,
  ccType: r.cc_type,
  ccMode: r.cc_mode,
  startTime: isoOrNull(r.start_time),
  deviceEndTime: isoOrNull(r.device_end_time),
  accuracy: numOrNull(r.accuracy),
  skuAccuracy: numOrNull(r.sku_accuracy),
  totalExpectedCount: r.total_expected_count,
  totalSeenCount: r.total_seen_count,
  totalMatchedCount: r.total_matched_count,
  totalExtraCount: r.total_extra_count,
  totalMissingCount: r.total_missing_count,
  productCount: r.product_count,
  locationCount: r.location_count,
  sourceFilename: r.source_filename,
  importedAt: r.imported_at.toISOString(),
});

export async function listCycleCounts(): Promise<CycleCountSummary[]> {
  const res = await pool.query<SummaryDb>(`${SUMMARY_SELECT} ORDER BY cc.start_time DESC NULLS LAST, cc.id DESC LIMIT 200`);
  return res.rows.map(toSummary);
}

export async function getCycleCount(id: number): Promise<CycleCountSummary & { locations: LocationRow[] }> {
  const res = await pool.query<SummaryDb>(`${SUMMARY_SELECT} WHERE cc.id = $1`, [id]);
  const row = res.rows[0];
  if (!row) throw new NotFoundError(`Cycle count ${id} not found`);

  const locs = await pool.query<{
    id: string; counted: boolean; count_id: string | null; location_gln: string; location_name: string | null;
    location_display_name: string | null; location_type: string | null; start_time: Date | null; device_end_time: Date | null; performed_user_id: string | null;
  }>('SELECT * FROM cycle_count_locations WHERE cycle_count_id = $1 ORDER BY counted DESC, start_time', [id]);

  return {
    ...toSummary(row),
    locations: locs.rows.map((l) => ({
      id: Number(l.id),
      counted: l.counted,
      countId: l.count_id,
      gln: l.location_gln,
      name: l.location_name,
      displayName: l.location_display_name,
      type: l.location_type,
      startTime: isoOrNull(l.start_time),
      deviceEndTime: isoOrNull(l.device_end_time),
      performedUserId: l.performed_user_id,
    })),
  };
}

export async function listProducts(cycleCountId: number, q: ProductListQuery) {
  const exists = await pool.query('SELECT 1 FROM cycle_counts WHERE id = $1', [cycleCountId]);
  if (exists.rowCount === 0) throw new NotFoundError(`Cycle count ${cycleCountId} not found`);

  const where: string[] = ['cycle_count_id = $1'];
  const params: unknown[] = [cycleCountId];
  if (q.search) {
    params.push(`%${q.search}%`);
    where.push(`(sku ILIKE $${params.length} OR name ILIKE $${params.length} OR style_colour ILIKE $${params.length})`);
  }
  if (q.onlyDiscrepancies) where.push('(missing_count <> 0 OR extra_count <> 0)');
  const whereSql = `WHERE ${where.join(' AND ')}`;

  const total = Number((await pool.query<{ c: string }>(`SELECT COUNT(*)::text AS c FROM cycle_count_products ${whereSql}`, params)).rows[0]?.c ?? 0);

  const rows = await pool.query<Record<string, unknown>>(
    `SELECT * FROM cycle_count_products ${whereSql}
     ORDER BY missing_count DESC, extra_count DESC, sku
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, q.pageSize, (q.page - 1) * q.pageSize],
  );

  const items: ProductRow[] = rows.rows.map((r) => ({
    id: Number(r.id),
    sku: r.sku as string,
    name: r.name as string | null,
    style: r.style as string | null,
    styleColour: r.style_colour as string | null,
    size: r.size as string | null,
    category: r.category as string | null,
    division: r.division as string | null,
    buyer: r.buyer as string | null,
    gender: r.gender as string | null,
    expectedCount: r.expected_count as number,
    seenCount: r.seen_count as number,
    matchedCount: r.matched_count as number,
    extraCount: r.extra_count as number,
    missingCount: r.missing_count as number,
    sellableCount: r.sellable_count as number,
    nonSellableCount: r.non_sellable_count as number,
    accuracy: numOrNull(r.accuracy as string | null),
    skuAccuracy: numOrNull(r.sku_accuracy as string | null),
    nonSellableData: (r.non_sellable_data as unknown[] | null) ?? null,
  }));

  return { items, total, page: q.page, pageSize: q.pageSize, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) };
}

export async function deleteCycleCount(id: number): Promise<void> {
  const res = await pool.query('DELETE FROM cycle_counts WHERE id = $1', [id]);
  if (res.rowCount === 0) throw new NotFoundError(`Cycle count ${id} not found`);
}

export async function listStores(): Promise<(StoreRow & { cycleCountCount: number })[]> {
  const res = await pool.query<StoreRow & { cycle_count_count: number }>(
    `SELECT s.id, s.gln, s.number, s.name, s.type,
            (SELECT COUNT(*) FROM cycle_counts cc WHERE cc.store_id = s.id)::int AS cycle_count_count
     FROM stores s ORDER BY s.number`,
  );
  return res.rows.map(({ cycle_count_count, ...s }) => ({ ...s, cycleCountCount: cycle_count_count }));
}
