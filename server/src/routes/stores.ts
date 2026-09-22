import { Router } from 'express';
import * as service from '../services/cycleCountService.js';

export const storesRouter = Router();

/** GET /api/stores */
storesRouter.get('/', async (_req, res) => {
  res.json({ items: await service.listStores() });
});
