import { z } from 'zod';
import { GOVERNORATES } from '../config/constants.js';
import { UNITS, PRODUCT_CATEGORIES } from '../config/market.constants.js';
import { objectIdSchema, paginationShape } from './common.validators.js';

const MAX_QUANTITY = 1_000_000;
const MAX_PRICE_MILLIMES = 50_000_000;
const YEAR_MS = 366 * 24 * 60 * 60 * 1000;

// "YYYY-MM-DD", in the future, at most one year away. Stored as the end of that day (UTC).
const neededBySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .transform((value) => new Date(`${value}T23:59:59.999Z`))
  .refine((date) => !Number.isNaN(date.getTime()), 'Invalid date')
  .refine((date) => date.getTime() > Date.now(), 'The date must be in the future')
  .refine((date) => date.getTime() < Date.now() + YEAR_MS, 'The date is too far away');

export const createDemandSchema = z.strictObject({
  title: z.string().trim().min(3).max(100),
  description: z.string().trim().max(1000).optional(),
  productName: z.string().trim().min(2).max(80),
  category: z.enum(PRODUCT_CATEGORIES),
  quantityNeeded: z.strictObject({
    amount: z.number().min(0.001).max(MAX_QUANTITY),
    unit: z.enum(UNITS),
  }),
  maxUnitPriceMillimes: z.number().int().min(0).max(MAX_PRICE_MILLIMES).optional(),
  governorate: z.enum(GOVERNORATES).optional(),
  neededBy: neededBySchema,
});

export const contributionSchema = z.strictObject({
  quantity: z.number().min(0.001).max(MAX_QUANTITY),
  unitPriceMillimes: z.number().int().min(0).max(MAX_PRICE_MILLIMES),
  note: z.string().trim().max(300).optional(),
});

export const listDemandsQuerySchema = z.strictObject({
  ...paginationShape,
  scope: z.enum(['open', 'mine']).default('open'),
  category: z.enum(PRODUCT_CATEGORIES).optional(),
  governorate: z.enum(GOVERNORATES).optional(),
});

export const contributionParamsSchema = z.strictObject({
  id: objectIdSchema,
  contributionId: objectIdSchema,
});