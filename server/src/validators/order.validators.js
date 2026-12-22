import { z } from 'zod';
import { GOVERNORATES } from '../config/constants.js';
import { ORDER_DELIVERY_METHODS, ORDER_STATUS_VALUES } from '../config/market.constants.js';
import { objectIdSchema, paginationShape } from './common.validators.js';

const MAX_QUANTITY = 1_000_000;
const MAX_PRICE_MILLIMES = 50_000_000;

export const createOrderSchema = z.strictObject({
  productId: objectIdSchema,
  quantity: z.number().min(0.001).max(MAX_QUANTITY),
  delivery: z
    .strictObject({
      method: z.enum(ORDER_DELIVERY_METHODS).optional(),
      governorate: z.enum(GOVERNORATES).optional(),
      note: z.string().trim().max(300).optional(),
    })
    .optional(),
  buyerNote: z.string().trim().max(500).optional(),
});

// Used by reject and cancel. The body is optional (an absent body means "no reason").
export const reasonSchema = z
  .strictObject({ reason: z.string().trim().min(1).max(300).optional() })
  .default({});

export const counterOfferSchema = z
  .strictObject({
    quantity: z.number().min(0.001).max(MAX_QUANTITY).optional(),
    unitPriceMillimes: z.number().int().min(0).max(MAX_PRICE_MILLIMES).optional(),
    message: z.string().trim().max(300).optional(),
  })
  .refine(
    (data) => data.quantity !== undefined || data.unitPriceMillimes !== undefined,
    'Propose a quantity, a price, or both'
  );

// 32 random bytes, base64url: always 43 characters.
export const confirmDeliverySchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Invalid delivery code'),
});

export const listOrdersQuerySchema = z.strictObject({
  ...paginationShape,
  as: z.enum(['buyer', 'seller']).default('buyer'),
  status: z.enum(ORDER_STATUS_VALUES).optional(),
});