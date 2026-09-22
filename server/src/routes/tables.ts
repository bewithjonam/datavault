import { Router } from 'express';
import { z } from 'zod';
import { parsed, validate } from '../middleware/validate.js';
import * as service from '../services/tableService.js';

export const tablesRouter = Router();

const tableNameSchema = z.object({
  name: z.string().regex(/^[a-z_][a-z0-9_]*$/i, 'Invalid table name'),
});

const browseQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  orderBy: z.string().regex(/^[a-z_][a-z0-9_]*$/i).optional(),
  dir: z.enum(['asc', 'desc']).default('desc'),
  filter: z.string().trim().min(1).max(200).optional(),
});
type BrowseQuery = z.infer<typeof browseQuerySchema>;

/** GET /api/tables — every table in the public schema with row counts */
tablesRouter.get('/', async (_req, res) => {
  res.json({ items: await service.listTables() });
});

/** GET /api/tables/:name?page=&pageSize=&orderBy=&dir=&filter= — paginated rows */
tablesRouter.get('/:name', validate('params', tableNameSchema), validate('query', browseQuerySchema), async (_req, res) => {
  const { name } = parsed<{ name: string }>(res, 'params');
  const q = parsed<BrowseQuery>(res, 'query');
  res.json(await service.browseTable(name, q));
});
