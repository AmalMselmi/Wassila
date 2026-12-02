import { z } from 'zod';

export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid identifier');
export const idParamsSchema = z.strictObject({ id: objectIdSchema });

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const familyParamsSchema = z.strictObject({
  family: z.string().regex(UUID_REGEX, 'Invalid identifier'),
});

// Query-string values arrive as text, so they are coerced to numbers with safe bounds.
export const paginationShape = {
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};