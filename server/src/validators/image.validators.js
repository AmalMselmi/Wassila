import { z } from 'zod';
import { IMAGE_ID_PATTERN } from '../config/storage.js';
import { objectIdSchema } from './common.validators.js';

export const imageParamsSchema = z.strictObject({
  id: objectIdSchema,
  imageId: z.string().regex(IMAGE_ID_PATTERN, 'Invalid identifier'),
});