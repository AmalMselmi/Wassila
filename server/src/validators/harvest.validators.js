import { z } from 'zod';
import { GOVERNORATES } from '../config/constants.js';
import { UNITS } from '../config/market.constants.js';
import { paginationShape } from './common.validators.js';

const YEAR_MS = 366 * 24 * 60 * 60 * 1000;

const shape = {
  title: z.string().trim().min(3).max(100),
  description: z.string().trim().max(1000).optional(),
  crop: z.string().trim().min(2).max(80),
  // Tunisia time (UTC+1, no daylight saving). Combined into `startsAt` below.
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD'),
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use the format HH:MM')
    .optional(),
  governorate: z.enum(GOVERNORATES).optional(),
  locality: z.string().trim().max(100).optional(),
  expectedQuantity: z
    .strictObject({ amount: z.number().min(0.001).max(1_000_000), unit: z.enum(UNITS) })
    .optional(),
  helpersNeeded: z.number().int().min(0).max(200).optional(),
  transportNeeded: z.boolean().optional(),
};
const partialShape = Object.fromEntries(Object.entries(shape).map(([key, schema]) => [key, schema.optional()]));

// Replaces startDate + startTime with a single `startsAt` date.
function composeStart({ startDate, startTime, ...rest }) {
  if (!startDate) return rest;
  return { ...rest, startsAt: new Date(`${startDate}T${startTime ?? '08:00'}:00+01:00`) };
}

// A harvest must start in the future, within a year. An impossible date gives an invalid Date.
const startIsValid = (data) =>
  !data.startsAt ||
  (!Number.isNaN(data.startsAt.getTime()) &&
    data.startsAt.getTime() > Date.now() &&
    data.startsAt.getTime() < Date.now() + YEAR_MS);

const startError = { message: 'The start must be a real date in the future, within a year', path: ['startDate'] };

export const createHarvestSchema = z.strictObject(shape).transform(composeStart).refine(startIsValid, startError);

export const updateHarvestSchema = z
  .strictObject(partialShape)
  .refine((data) => Object.keys(data).length > 0, 'Provide at least one field to update')
  .refine((data) => !data.startTime || data.startDate, {
    message: 'startDate is required with startTime',
    path: ['startDate'],
  })
  .transform(composeStart)
  .refine(startIsValid, startError);

export const listHarvestsQuerySchema = z.strictObject({
  ...paginationShape,
  scope: z.enum(['open', 'mine', 'joined']).default('open'),
  governorate: z.enum(GOVERNORATES).optional(),
  transport: z.enum(['true']).optional(),
});