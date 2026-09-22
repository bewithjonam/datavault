import { Router } from 'express';
import {
  createRecordsBodySchema,
  idParamSchema,
  listRecordsQuerySchema,
  normaliseRecords,
  type CreateRecordsBody,
  type ListRecordsQuery,
} from '../validation/records.js';
import { validate, parsed } from '../middleware/validate.js';
import * as service from '../services/recordService.js';

export const recordsRouter = Router();

/**
 * POST /api/records
 * Body: { source?: 'paste' | 'upload', filename?: string, data: object | object[] | string }
 * Validates the JSON and inserts one row per top-level object.
 */
recordsRouter.post('/', validate('body', createRecordsBodySchema), async (req, res) => {
  const body = parsed<CreateRecordsBody>(res, 'body');
  const records = normaliseRecords(body.data);
  const result = await service.insertRecords(records, { source: body.source, filename: body.filename });
  res.status(201).json({
    message: `Inserted ${result.records.length} record${result.records.length === 1 ? '' : 's'}.`,
    batch: result.batch,
    records: result.records,
  });
});

/** GET /api/records?page=1&pageSize=25&batchId=<uuid> */
recordsRouter.get('/', validate('query', listRecordsQuerySchema), async (_req, res) => {
  const query = parsed<ListRecordsQuery>(res, 'query');
  res.json(await service.listRecords(query));
});

/** GET /api/records/:id */
recordsRouter.get('/:id', validate('params', idParamSchema), async (_req, res) => {
  const { id } = parsed<{ id: number }>(res, 'params');
  res.json(await service.getRecord(id));
});

/** DELETE /api/records/:id */
recordsRouter.delete('/:id', validate('params', idParamSchema), async (_req, res) => {
  const { id } = parsed<{ id: number }>(res, 'params');
  await service.deleteRecord(id);
  res.status(204).end();
});
