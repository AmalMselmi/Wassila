import { z } from 'zod';
import { paginationShape } from './common.validators.js';

export const listNotificationsQuerySchema = z.strictObject({
  ...paginationShape,
  unread: z.enum(['true']).optional().transform((value) => value === 'true'),
});