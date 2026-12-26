import { z } from 'zod';
import { VERIFICATION_REQUEST_STATUS_VALUES } from '../config/constants.js';
import { objectIdSchema, paginationShape } from './common.validators.js';

export const submitVerificationSchema = z.strictObject({
  method: z.enum(['selfie_id', 'driver_documents']),
});

export const adminVerificationsQuerySchema = z.strictObject({
  ...paginationShape,
  status: z.enum(VERIFICATION_REQUEST_STATUS_VALUES).default('pending'),
});

export const verificationFileParamsSchema = z.strictObject({
  id: objectIdSchema,
  index: z.coerce.number().int().min(0).max(4),
});