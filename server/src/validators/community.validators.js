import { z } from 'zod';
import { FORUM_CATEGORIES, FORUM_REPORT_REASONS } from '../config/community.constants.js';
import { paginationShape } from './common.validators.js';

export const createPostSchema = z.strictObject({
  title: z.string().trim().min(3).max(150),
  body: z.string().trim().min(1).max(5000),
  category: z.enum(FORUM_CATEGORIES).optional(),
  tags: z.array(z.string().trim().toLowerCase().min(1).max(30)).max(5).optional(),
});

export const updatePostSchema = createPostSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, 'Provide at least one field to update');

export const commentSchema = z.strictObject({ body: z.string().trim().min(1).max(1000) });

export const reportContentSchema = z.strictObject({
  reason: z.enum(FORUM_REPORT_REASONS),
  details: z.string().trim().max(500).optional(),
});

export const listPostsQuerySchema = z.strictObject({
  ...paginationShape,
  category: z.enum(FORUM_CATEGORIES).optional(),
  q: z.string().trim().min(2).max(60).optional(),
  sort: z.enum(['newest', 'popular']).default('newest'),
});

export const listCommentsQuerySchema = z.strictObject({ ...paginationShape });