import AuditLog from '../models/AuditLog.js';
import { logger } from '../utils/logger.js';

// Keys that must never be stored in an audit record.
const SENSITIVE_KEY = /pass|token|secret|otp|authorization|cookie|phone|message|content|body/i;
const MAX_KEYS = 10;
const MAX_STRING_LENGTH = 200;

/** Keeps only small, non-sensitive, primitive values. */
export function sanitizeDetails(details) {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return undefined;

  const clean = {};
  for (const [key, value] of Object.entries(details).slice(0, MAX_KEYS)) {
    if (SENSITIVE_KEY.test(key)) continue;
    if (typeof value === 'string') clean[key] = value.slice(0, MAX_STRING_LENGTH);
    else if (typeof value === 'number' || typeof value === 'boolean') clean[key] = value;
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

/**
 * Records an audit entry. `req` is optional (provides the actor and request id).
 * Failures are logged but never thrown: an audit problem must not crash a request.
 */
export async function recordAudit({ req, actor, action, targetType, targetId, outcome, details }) {
  try {
    const user = actor ?? req?.user;
    await AuditLog.create({
      actor: user?._id,
      actorRole: user?.role,
      action,
      targetType,
      targetId,
      outcome,
      requestId: req?.id ? String(req.id) : undefined,
      details: sanitizeDetails(details),
    });
  } catch (err) {
    logger.error({ err, action }, 'Failed to write audit log');
  }
}