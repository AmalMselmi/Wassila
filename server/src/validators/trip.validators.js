import { z } from 'zod';
import { GOVERNORATES, VEHICLE_TYPES } from '../config/constants.js';
import {
  MAX_SEATS_PER_REQUEST,
  TRIP_REQUEST_KINDS,
  TRIP_REQUEST_STATUS_VALUES,
} from '../config/mobility.constants.js';
import { objectIdSchema, paginationShape } from './common.validators.js';

const YEAR_MS = 366 * 24 * 60 * 60 * 1000;
const MAX_PRICE_MILLIMES = 1_000_000;

const placeSchema = z.strictObject({
  governorate: z.enum(GOVERNORATES),
  locality: z.string().trim().max(100).optional(),
});

const shape = {
  origin: placeSchema,
  destination: placeSchema,
  // Tunisia time (UTC+1, no daylight saving). Combined into `departureAt` below.
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD'),
  departureTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use the format HH:MM')
    .optional(),
  seatsTotal: z.number().int().min(0).max(60).optional(),
  pricePerSeatMillimes: z.number().int().min(0).max(MAX_PRICE_MILLIMES).optional(),
  cargoCapacityKg: z.number().min(0).max(40000).optional(),
  cargoPricePerKgMillimes: z.number().int().min(0).max(MAX_PRICE_MILLIMES).optional(),
  womenOnly: z.boolean().optional(),
  vehicleType: z.enum(VEHICLE_TYPES).optional(),
  vehicleModel: z.string().trim().max(80).optional(),
  harvestId: objectIdSchema.optional(),
  notes: z.string().trim().max(500).optional(),
};

function compose({ departureDate, departureTime, harvestId, ...rest }) {
  return {
    ...rest,
    departureAt: new Date(`${departureDate}T${departureTime ?? '08:00'}:00+01:00`),
    ...(harvestId && { harvest: harvestId }),
  };
}

const departureIsValid = ({ departureAt }) =>
  !Number.isNaN(departureAt.getTime()) &&
  departureAt.getTime() > Date.now() &&
  departureAt.getTime() < Date.now() + YEAR_MS;

export const createTripSchema = z
  .strictObject(shape)
  .transform(compose)
  .refine(departureIsValid, {
    message: 'The departure must be a real date in the future, within a year',
    path: ['departureDate'],
  })
  .refine((data) => (data.seatsTotal ?? 0) > 0 || (data.cargoCapacityKg ?? 0) > 0, {
    message: 'A trip needs seats or cargo capacity',
    path: ['seatsTotal'],
  });

// After publication only these can change. Capacity and time changes mean "cancel and republish".
export const updateTripSchema = z
  .strictObject({
    notes: z.string().trim().max(500).optional(),
    pricePerSeatMillimes: z.number().int().min(0).max(MAX_PRICE_MILLIMES).optional(),
    cargoPricePerKgMillimes: z.number().int().min(0).max(MAX_PRICE_MILLIMES).optional(),
    vehicleModel: z.string().trim().max(80).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'Provide at least one field to update');

export const listTripsQuerySchema = z.strictObject({
  ...paginationShape,
  scope: z.enum(['open', 'mine']).default('open'),
  origin: z.enum(GOVERNORATES).optional(),
  destination: z.enum(GOVERNORATES).optional(),
  kind: z.enum(TRIP_REQUEST_KINDS).optional(),
});

export const createRequestSchema = z
  .strictObject({
    kind: z.enum(TRIP_REQUEST_KINDS),
    seats: z.number().int().min(1).max(MAX_SEATS_PER_REQUEST).optional(),
    cargoKg: z.number().min(0.1).max(40000).optional(),
    cargoDescription: z.string().trim().max(300).optional(),
    pickupLocality: z.string().trim().max(100).optional(),
    message: z.string().trim().max(500).optional(),
  })
  .refine(
    (data) =>
      data.kind === 'passenger'
        ? data.seats !== undefined && data.cargoKg === undefined
        : data.cargoKg !== undefined && data.seats === undefined,
    { message: 'Give seats for a passenger request, or cargoKg for a cargo request', path: ['kind'] }
  );

export const listRequestsQuerySchema = z.strictObject({
  ...paginationShape,
  as: z.enum(['requester', 'transporter']).default('requester'),
  status: z.enum(TRIP_REQUEST_STATUS_VALUES).optional(),
  trip: objectIdSchema.optional(),
});

export const ratingSchema = z.strictObject({
  score: z.number().int().min(1).max(5),
  comment: z.string().trim().max(300).optional(),
});