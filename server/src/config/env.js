import { z } from 'zod';

const secret = z
  .string()
  .min(32, 'must be at least 32 characters')
  .refine((value) => !value.toLowerCase().includes('change-me'), {
    message: 'replace the placeholder with a generated random secret',
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z
    .string()
    .min(1)
    .refine((uri) => uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://'), {
      message: 'must start with mongodb:// or mongodb+srv://',
    }),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
    ),

  // ---- Secrets ----
  JWT_ACCESS_SECRET: secret,
  OTP_PEPPER: secret,
  // 64 hexadecimal characters (32 bytes). Encrypts identity-verification images.
  FILE_ENCRYPTION_KEY: z.string().regex(/^[a-fA-F0-9]{64}$/, 'must be 64 hexadecimal characters'),

  // ---- Tokens ----
  JWT_ISSUER: z.string().min(1).default('wassila-api'),
  JWT_AUDIENCE: z.string().min(1).default('wassila-client'),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
  REFRESH_IDLE_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  REFRESH_ABSOLUTE_DAYS: z.coerce.number().int().min(1).max(365).default(30),

  // ---- Cookies, SMS, rate limiting ----
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  SMS_PROVIDER: z.enum(['console']).default('console'),
  // Only ever set to "false" by automated tests. Refused in production.
  RATE_LIMITS_ENABLED: z.enum(['true', 'false']).default('true'),
});

const parsed = envSchema.safeParse(process.env);

const problems = [];
if (!parsed.success) {
  // Print only variable names and messages, never values (they may be secrets).
  for (const issue of parsed.error.issues) {
    problems.push(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
} else {
  const data = parsed.data;
  if (data.JWT_ACCESS_SECRET === data.OTP_PEPPER) {
    problems.push('  - OTP_PEPPER: must be different from JWT_ACCESS_SECRET');
  }
  if (data.REFRESH_ABSOLUTE_DAYS < data.REFRESH_IDLE_DAYS) {
    problems.push('  - REFRESH_ABSOLUTE_DAYS: must be at least REFRESH_IDLE_DAYS');
  }
  if (data.NODE_ENV === 'production') {
    if (data.SMS_PROVIDER === 'console') {
      problems.push('  - SMS_PROVIDER: the console provider is not allowed in production');
    }
    if (data.COOKIE_SECURE === 'false') {
      problems.push('  - COOKIE_SECURE: must be true in production');
    }
    if (data.RATE_LIMITS_ENABLED === 'false') {
      problems.push('  - RATE_LIMITS_ENABLED: cannot be disabled in production');
    }
  }
}

if (problems.length > 0) {
  console.error(`Invalid environment configuration:\n${problems.join('\n')}`);
  process.exit(1);
}

const data = parsed.data;

export const env = Object.freeze({
  ...data,
  COOKIE_SECURE:
    data.COOKIE_SECURE === undefined ? data.NODE_ENV === 'production' : data.COOKIE_SECURE === 'true',
  RATE_LIMITS_ENABLED: data.RATE_LIMITS_ENABLED === 'true',
});