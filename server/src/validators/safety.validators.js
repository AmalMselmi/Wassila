import { z } from 'zod';
import { MAX_LOCATION_SHARE_HOURS, REPORT_CATEGORIES, TRUSTED_CONTACT_RELATIONSHIPS } from '../config/mobility.constants.js';
import { normalizePhone, isE164 } from '../utils/phone.js';
import { objectIdSchema } from './common.validators.js';

const locationShape = {
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(100000).optional(),
};

export const createContactSchema = z.strictObject({
  name: z.string().trim().min(2).max(60),
  phone: z.string().trim().transform(normalizePhone).refine(isE164, 'Enter a valid phone number'),
  relationship: z.enum(TRUSTED_CONTACT_RELATIONSHIPS).optional(),
});

export const createShareSchema = z.strictObject({
  tripId: objectIdSchema,
  contactIds: z
    .array(objectIdSchema)
    .min(1)
    .max(3)
    .refine((ids) => new Set(ids).size === ids.length, 'Each contact only once'),
  hours: z.number().int().min(1).max(MAX_LOCATION_SHARE_HOURS),
});

export const updateLocationSchema = z.strictObject(locationShape);

export const sosSchema = z.strictObject({
  tripId: objectIdSchema.optional(),
  message: z.string().trim().max(200).optional(),
  // Location is attached only when the user sends it with this alert (opt-in each time).
  location: z.strictObject(locationShape).optional(),
});

export const reportSchema = z.strictObject({
  tripId: objectIdSchema,
  reportedUserId: objectIdSchema.optional(),
  category: z.enum(REPORT_CATEGORIES),
  description: z.string().trim().min(10).max(1000),
});

export const viewTokenParamsSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Invalid link'),
});