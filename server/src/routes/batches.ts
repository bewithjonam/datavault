import { Router } from 'express';
import { z } from 'zod';
import * as service from '../services/recordService.js';
import { parsed, validate } from '../middleware/validate.js';

export const batchesRouter = Router();

const batchIdSchema = z.object({ id: z.string().uuid('id must be a UUID') });

/** GET /api/batches — most recent upload/paste batches */
batchesRouter.get('/', async (_req, res) => {
  res.json({ items: await service.listBatches() });
});

/** DELETE /api/batches/:id — removes the batch and all records imported with it */
batchesRouter.delete('/:id', validate('params', batchIdSchema), async (_req, res) => {
  const { id } = parsed<{ id: string }>(res, 'params');
  const result = await service.deleteBatch(id);
  res.json({ message: `Deleted batch ${id} and ${result.recordsDeleted} record${result.recordsDeleted === 1 ? '' : 's'}.`, ...result });
});
