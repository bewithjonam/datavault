import { Router } from 'express';
import * as service from '../services/recordService.js';

export const batchesRouter = Router();

/** GET /api/batches — most recent upload/paste batches */
batchesRouter.get('/', async (_req, res) => {
  res.json({ items: await service.listBatches() });
});
