import { z } from 'zod';
import { GOVERNORATES } from '../config/constants.js';
import { UNITS, PRODUCT_CATEGORIES, PRODUCT_STATUS_VALUES } from '../config/market.constants.js';
import { objectIdSchema, paginationShape } from './common.validators.js';

const MAX_PRICE_MILLIMES = 50_000_000; // 50,000 TND per unit
const MAX_QUANTITY = 1_000_000;

export const createProductSchema = z.strictObject({
  title: z.string().trim().min(3).max(100),
  description: z.string().trim().max(2000).optional(),
  category: z.enum(PRODUCT_CATEGORIES),
  // 1 TND = 1000 millimes. Whole numbers only.
  priceMillimes: z.number().int().min(0).max(MAX_PRICE_MILLIMES),
  unit: z.enum(UNITS),
  quantityAvailable: z.number().min(0).max(MAX_QUANTITY),
  minOrderQuantity: z.number().min(0.001).max(MAX_QUANTITY).optional(),
  governorate: z.enum(GOVERNORATES).optional(),
  batch: objectIdSchema.optional(),
});

export const updateProductSchema = createProductSchema
  .partial()
  .extend({
    // Sellers can only pause or reactivate. "removed" is set by DELETE, "sold_out" is automatic.
    status: z.enum(['active', 'paused']).optional(),
    batch: objectIdSchema.nullable().optional(), // null removes the link
  })
  .refine((data) => Object.keys(data).length > 0, 'Provide at least one field to update');

export const listProductsQuerySchema = z.strictObject({
  ...paginationShape,
  category: z.enum(PRODUCT_CATEGORIES).optional(),
  governorate: z.enum(GOVERNORATES).optional(),
  q: z.string().trim().min(2).max(60).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc']).default('newest'),
});

export const myProductsQuerySchema = z.strictObject({
  ...paginationShape,
  status: z.enum(PRODUCT_STATUS_VALUES).optional(),
});