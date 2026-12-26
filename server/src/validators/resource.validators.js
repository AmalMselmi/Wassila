import { z } from 'zod';
import {
  RESOURCE_CATEGORIES,
  RESOURCE_LANGUAGES,
  RESOURCE_STATUS_VALUES,
} from '../config/community.constants.js';
import { paginationShape } from './common.validators.js';

// Text fields arrive with the file (multipart), so they are validated after the upload step.
export const createResourceSchema = z.strictObject({
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(10).max(2000),
  category: z.enum(RESOURCE_CATEGORIES),
  language: z.enum(RESOURCE_LANGUAGES).optional(),
});

export const listResourcesQuerySchema = z.strictObject({
  ...paginationShape,
  category: z.enum(RESOURCE_CATEGORIES).optional(),
  language: z.enum(RESOURCE_LANGUAGES).optional(),
  q: z.string().trim().min(2).max(60).optional(),
});

export const myResourcesQuerySchema = z.strictObject({
  ...paginationShape,
  status: z.enum(RESOURCE_STATUS_VALUES).optional(),
});

export const adminResourcesQuerySchema = z.strictObject({
  ...paginationShape,
  status: z.enum(RESOURCE_STATUS_VALUES).default('pending'),
});

// A reason is mandatory when rejecting.
export const rejectSchema = z.strictObject({ reason: z.string().trim().min(5).max(500) });