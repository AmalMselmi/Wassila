import { z } from 'zod';
import { AUDIT_OUTCOMES } from '../config/constants.js';
import { paginationShape } from './common.validators.js';

export const auditLogQuerySchema = z.strictObject({
  ...paginationShape,
  action: z
    .string()
    .trim()
    .max(80)
    .regex(/^[a-z_]+(\.[a-z_]+)+$/, 'Action must look like "entity.verb"')
    .optional(),
  outcome: z.enum(AUDIT_OUTCOMES).optional(),
});