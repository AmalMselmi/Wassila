import { z } from 'zod';
import { GOVERNORATES, LANGUAGES, GENDERS } from '../config/constants.js';
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_BYTES } from '../config/security.js';
import { normalizePhone, isE164 } from '../utils/phone.js';

// A short blocklist of obviously weak passwords (not exhaustive).
const COMMON_PASSWORDS = new Set([
  'password123',
  'password1234',
  '1234567890',
  '0123456789',
  '12345678910',
  'qwertyuiop',
  'azertyuiop',
  'motdepasse',
  'motdepasse1',
  'iloveyou123',
  'wassila2026',
  'wassila123',
  'tunisie2026',
  'tunisie123',
]);

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Username must have at least 3 characters')
  .max(30, 'Username must have at most 30 characters')
  .regex(/^[a-z0-9._-]+$/, 'Use only letters, digits, dot, underscore and hyphen');

const phoneSchema = z
  .string()
  .trim()
  .transform(normalizePhone)
  .refine(isE164, 'Enter a valid phone number');

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must have at least ${PASSWORD_MIN_LENGTH} characters`)
  .refine(
    (value) => Buffer.byteLength(value, 'utf8') <= PASSWORD_MAX_BYTES,
    `Password must be at most ${PASSWORD_MAX_BYTES} bytes`
  )
  .refine((value) => !COMMON_PASSWORDS.has(value.toLowerCase()), 'This password is too common');

const codeSchema = z.string().trim().regex(/^\d{6}$/, 'The code has 6 digits');

export const registerSchema = z
  .strictObject({
    username: usernameSchema,
    password: passwordSchema,
    phone: phoneSchema,
    governorate: z.enum(GOVERNORATES),
    // Only these two roles can be chosen. Admin accounts are never created through the API.
    role: z.enum(['member', 'transporter']).default('member'),
    language: z.enum(LANGUAGES).default('fr'),
    gender: z.enum(GENDERS).optional(),
    displayName: z.string().trim().min(2).max(60).optional(),
    acceptTerms: z.boolean().refine((value) => value === true, 'You must accept the terms'),
  })
  .refine((data) => !data.password.toLowerCase().includes(data.username), {
    path: ['password'],
    message: 'Password must not contain your username',
  });

export const verifyPhoneSchema = z.strictObject({
  phone: phoneSchema,
  code: codeSchema,
});

export const resendPhoneSchema = z.strictObject({
  phone: phoneSchema,
});

export const loginSchema = z.strictObject({
  username: z.string().trim().toLowerCase().min(1).max(30),
  // Upper bound only protects the server from huge inputs. The real rule is checked in the service.
  password: z.string().min(1).max(128),
});

export const forgotPasswordSchema = z.strictObject({
  phone: phoneSchema,
});

export const resetPasswordSchema = z.strictObject({
  phone: phoneSchema,
  code: codeSchema,
  newPassword: passwordSchema,
});