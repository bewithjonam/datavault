import { z } from 'zod';

/**
 * Zod schema for a cycle-count export (CC_<id>.json).
 * Unknown keys are allowed (passthrough) so newer exports do not fail validation;
 * only the fields modelled below are persisted.
 */

const isoOrEmpty = z.string().optional();
const num = z.number().optional();
const int = z.number().int().optional();
const bool = z.boolean().optional();

export const storeSchema = z
  .object({
    gln: z.string().min(1, 'store.gln is required'),
    number: z.string().min(1),
    name: z.string().min(1),
    type: z.string().min(1),
  })
  .passthrough();

export const productSchema = z
  .object({
    sku: z.string().min(1, 'product.sku is required'),
    name: z.string().optional(),
    Style: z.string().optional(),
    StyleColour: z.string().optional(),
    Size: z.string().optional(),
    Category: z.string().optional(),
    Division: z.string().optional(),
    Buyer: z.string().optional(),
    Gender: z.string().optional(),
  })
  .passthrough();

export const nonSellableEntrySchema = z
  .object({
    type: z.string().optional(),
    subtype: z.string().optional(),
    description: z.string().optional(),
    quantity: z.number().optional(),
  })
  .passthrough();

export const productCountSchema = z
  .object({
    product: productSchema,
    expectedCount: int,
    seenCount: int,
    matchedCount: int,
    extraCount: int,
    missingCount: int,
    sellableCount: int,
    nonSellableCount: int,
    sellableMatchedCount: int,
    sellableExtraCount: int,
    sellableMissingCount: int,
    accuracy: num,
    skuAccuracy: num,
    ccApprovalThreshold: num,
    NonSellableData: z.array(nonSellableEntrySchema).optional(),
  })
  .passthrough();

export const locationSchema = z
  .object({
    countId: z.string().optional(),
    bizLocation: z
      .object({
        gln: z.string().min(1, 'bizLocation.gln is required'),
        name: z.string().optional(),
        displayName: z.string().optional(),
        type: z.string().optional(),
      })
      .passthrough(),
    ccStartTime: isoOrEmpty,
    ccDeviceEndTime: isoOrEmpty,
    performedUserId: z.string().optional(),
  })
  .passthrough();

export const cycleCountSchema = z
  .object({
    ccId: z.string().min(1, 'ccId is required'),
    store: storeSchema,
    ccClientStatus: z.string().optional(),
    ccServerStatus: z.string().optional(),
    ccType: z.string().optional(),
    ccMode: z.string().optional(),
    ccStartTime: isoOrEmpty,
    ccDeviceEndTime: isoOrEmpty,
    ccAcceptedTime: isoOrEmpty,
    ccAcceptanceCompletionTime: isoOrEmpty,
    ccLastStreamedMsgTime: isoOrEmpty,
    acceptedUserId: z.string().optional(),
    sessionId: z.string().optional(),
    productDataLevel: z.string().optional(),
    ccAccuracyCalcMode: z.string().optional(),
    ccAccuracyThreshold: num,
    accuracy: num,
    skuAccuracy: num,
    totalExpectedCount: int,
    totalSeenCount: int,
    totalMatchedCount: int,
    totalExtraCount: int,
    totalMissingCount: int,
    totalSellableCount: int,
    totalNonSellableCount: int,
    totalSellableMatchedCount: int,
    totalSellableExtraCount: int,
    totalSellableMissingCount: int,
    dataReceivedProgress: num,
    itemReceivedCount: int,
    isForceProcessEnabled: bool,
    isManuallyReleasedCC: bool,
    sohIncludesOnlySellable: bool,
    hasMore: bool,
    isAllCycleCountableLocationsIncluded: bool,
    udfs: z.array(z.unknown()).default([]),
    ccProductList: z.array(productCountSchema).default([]),
    countedLocationData: z.array(locationSchema).default([]),
    uncountedLocationData: z.array(locationSchema).default([]),
  })
  .passthrough();

export type CycleCountInput = z.infer<typeof cycleCountSchema>;
export type ProductCountInput = z.infer<typeof productCountSchema>;
export type LocationInput = z.infer<typeof locationSchema>;

/** Body accepted by POST /api/cycle-counts: either the raw export, or { filename, data: <export> }. */
const isWrapped = (b: unknown): boolean =>
  typeof b === 'object' && b !== null && 'data' in b && !('ccId' in b);

export const importCycleCountBodySchema = z.preprocess(
  (body) => (isWrapped(body) ? body : { data: body }),
  z.object({ filename: z.string().trim().min(1).max(255).optional(), data: cycleCountSchema }),
);

export type ImportCycleCountBody = z.infer<typeof importCycleCountBodySchema>;

export const cycleCountIdParamSchema = z.object({
  id: z
    .string()
    .regex(/^\d+$/, 'id must be a positive integer')
    .transform(Number)
    .refine((n) => n > 0 && Number.isSafeInteger(n), 'id must be a positive integer'),
});

export const productListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
  search: z.string().trim().min(1).max(100).optional(),
  onlyDiscrepancies: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});
export type ProductListQuery = z.infer<typeof productListQuerySchema>;
