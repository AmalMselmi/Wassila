import { z } from 'zod';
import { GOVERNORATES } from '../config/constants.js';
import {
  UNITS,
  PRODUCT_CATEGORIES,
  BATCH_PRODUCTION_METHODS,
  BATCH_STATUS_VALUES,
  TRACE_EVENT_TYPES,
} from '../config/market.constants.js';
import { BATCH_CODE_REGEX } from '../utils/codes.js';
import { paginationShape } from './common.validators.js';

// "YYYY-MM-DD" becomes that day at 00:00 UTC. It can never be in the future.
const pastDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .transform((value) => new Date(`${value}T00:00:00.000Z`))
  .refine((date) => !Number.isNaN(date.getTime()), 'Invalid date')
  .refine((date) => date.getTime() <= Date.now(), 'The date cannot be in the future');

const placeSchema = z.strictObject({
  governorate: z.enum(GOVERNORATES),
  locality: z.string().trim().max(100).optional(),
});
const quantitySchema = z.strictObject({
  amount: z.number().min(0.001).max(1_000_000),
  unit: z.enum(UNITS),
});
// "organic_claimed" is a claim by the producer. There is no certification value.
const productionSchema = z.strictObject({
  method: z.enum(BATCH_PRODUCTION_METHODS).optional(),
  practices: z.string().trim().max(1000).optional(),
});

export const createBatchSchema = z.strictObject({
  productName: z.string().trim().min(2).max(80),
  category: z.enum(PRODUCT_CATEGORIES),
  origin: placeSchema,
  harvestDate: pastDay,
  quantity: quantitySchema,
  production: productionSchema.optional(),
});

export const updateBatchSchema = z
  .strictObject({
    productName: z.string().trim().min(2).max(80).optional(),
    category: z.enum(PRODUCT_CATEGORIES).optional(),
    origin: placeSchema.partial().optional(),
    harvestDate: pastDay.optional(),
    quantity: quantitySchema.partial().optional(),
    production: productionSchema.optional(),
    status: z.enum(BATCH_STATUS_VALUES).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'Provide at least one field to update');

// "batch_created" and "batch_edited" are written by the system only.
const SYSTEM_EVENTS = ['batch_created', 'batch_edited'];
const PRODUCER_EVENT_TYPES = TRACE_EVENT_TYPES.filter((type) => !SYSTEM_EVENTS.includes(type));

export const createEventSchema = z.strictObject({
  type: z.enum(PRODUCER_EVENT_TYPES),
  description: z.string().trim().min(1).max(500),
  occurredAt: pastDay.optional(),
  location: z
    .strictObject({
      governorate: z.enum(GOVERNORATES).optional(),
      locality: z.string().trim().max(100).optional(),
    })
    .optional(),
});

export const listBatchesQuerySchema = z.strictObject({
  ...paginationShape,
  status: z.enum(BATCH_STATUS_VALUES).optional(),
});

export const codeParamsSchema = z.strictObject({
  code: z.string().trim().toUpperCase().regex(BATCH_CODE_REGEX, 'Invalid code'),
});