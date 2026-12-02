import { z } from 'zod';
import { GOVERNORATES, LANGUAGES, GENDERS, VEHICLE_TYPES } from '../config/constants.js';
import { passwordSchema } from './auth.validators.js';

const expertProfileUpdate = z.strictObject({
  isExpert: z.boolean().optional(),
  specializations: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
  yearsOfExperience: z.number().int().min(0).max(60).optional(),
  qualification: z.string().trim().max(200).optional(),
  services: z.string().trim().max(500).optional(),
});

const transporterProfileUpdate = z.strictObject({
  vehicleType: z.enum(VEHICLE_TYPES).optional(),
  vehicleModel: z.string().trim().max(80).optional(),
  plateNumber: z.string().trim().max(20).optional(),
  seats: z.number().int().min(1).max(60).optional(),
  cargoCapacityKg: z.number().min(0).max(40000).optional(),
});

export const updateProfileSchema = z
  .strictObject({
    displayName: z.string().trim().min(2).max(60).optional(),
    bio: z.string().trim().max(500).optional(),
    language: z.enum(LANGUAGES).optional(),
    governorate: z.enum(GOVERNORATES).optional(),
    gender: z.enum(GENDERS).optional(),
    expertProfile: expertProfileUpdate.optional(),
    transporterProfile: transporterProfileUpdate.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'Provide at least one field to update');

export const changePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const deleteAccountSchema = z.strictObject({
  password: z.string().min(1).max(128),
  confirmation: z.literal('DELETE'),
});