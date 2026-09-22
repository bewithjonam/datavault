import { Router } from 'express';
import express from 'express';
import { parsed, validate } from '../middleware/validate.js';
import {
  cycleCountIdParamSchema,
  importCycleCountBodySchema,
  productListQuerySchema,
  type ImportCycleCountBody,
  type ProductListQuery,
} from '../validation/cycleCount.js';
import * as service from '../services/cycleCountService.js';
import { env } from '../config/env.js';

export const cycleCountsRouter = Router();

/**
 * POST /api/cycle-counts
 * Body: the raw CC_<id>.json export, or { filename, data: <export> }.
 * Exports are large (multi-MB) so this route has its own body limit.
 */
cycleCountsRouter.post(
  '/',
  express.json({ limit: env.MAX_IMPORT_BODY }),
  validate('body', importCycleCountBodySchema),
  async (_req, res) => {
    const { data, filename } = parsed<ImportCycleCountBody>(res, 'body');
    const result = await service.importCycleCount(data, filename);
    res.status(result.replaced ? 200 : 201).json({
      message: `${result.replaced ? 'Re-imported' : 'Imported'} cycle count ${result.ccId}: ${result.productCount} products, ${result.locationCount} locations.`,
      ...result,
    });
  },
);

/** GET /api/cycle-counts */
cycleCountsRouter.get('/', async (_req, res) => {
  res.json({ items: await service.listCycleCounts() });
});

/** GET /api/cycle-counts/:id  (summary + store + locations) */
cycleCountsRouter.get('/:id', validate('params', cycleCountIdParamSchema), async (_req, res) => {
  const { id } = parsed<{ id: number }>(res, 'params');
  res.json(await service.getCycleCount(id));
});

/** GET /api/cycle-counts/:id/products?page=&pageSize=&search=&onlyDiscrepancies=true */
cycleCountsRouter.get(
  '/:id/products',
  validate('params', cycleCountIdParamSchema),
  validate('query', productListQuerySchema),
  async (_req, res) => {
    const { id } = parsed<{ id: number }>(res, 'params');
    const query = parsed<ProductListQuery>(res, 'query');
    res.json(await service.listProducts(id, query));
  },
);

/** DELETE /api/cycle-counts/:id  (cascades to products and locations) */
cycleCountsRouter.delete('/:id', validate('params', cycleCountIdParamSchema), async (_req, res) => {
  const { id } = parsed<{ id: number }>(res, 'params');
  await service.deleteCycleCount(id);
  res.status(204).end();
});
