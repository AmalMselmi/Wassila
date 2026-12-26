import { Notification } from '../models/index.js';
import { NOTIFICATION_TYPES } from '../config/constants.js';
import { logger } from '../utils/logger.js';
import { sanitizeDetails } from '../audit/audit.service.js';

/**
 * Creates a notification. Only a type and a few short, non-sensitive values are stored, and the
 * interface turns them into a message in the reader's language.
 */
export async function notify(userId, type, { data, link } = {}) {
  try {
    if (!userId || !NOTIFICATION_TYPES.includes(type)) return;
    await Notification.create({
      user: userId,
      type,
      data: sanitizeDetails(data) ?? {},
      ...(link && { link }),
    });
  } catch (error) {
    logger.warn({ err: error, type }, 'Notification could not be created');
  }
}