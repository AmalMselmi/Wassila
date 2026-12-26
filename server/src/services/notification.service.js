import { Notification } from '../models/index.js';
import { NOTIFICATION_TYPES } from '../config/constants.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';
import { sanitizeDetails } from '../audit/audit.service.js';

const paginate = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });

/**
 * Creates a notification. Only a type and a few short, non-sensitive values are stored, and the
 * interface turns them into a message in the reader's language. It never throws: a notification
 * problem must never break the action that caused it.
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

const serialize = (notification) => ({
  id: String(notification._id),
  type: notification.type,
  data: notification.data ?? {},
  link: notification.link,
  read: Boolean(notification.readAt),
  createdAt: notification.createdAt,
});

// ---------------------------------------------------------------- the API (always scoped to the user)

export async function listNotifications(user, { page, limit, unread }) {
  const filter = { user: user._id };
  if (unread) filter.readAt = null;

  const [items, total] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Notification.countDocuments(filter),
  ]);
  return { items: items.map(serialize), pagination: paginate(page, limit, total) };
}

export async function unreadCount(user) {
  return { count: await Notification.countDocuments({ user: user._id, readAt: null }) };
}

export async function markRead(user, id) {
  const notification = await Notification.findOne({ _id: id, user: user._id });
  if (!notification) throw new AppError(404, 'NOT_FOUND', 'Notification not found');
  if (!notification.readAt) {
    notification.readAt = new Date();
    await notification.save();
  }
  return serialize(notification);
}

export async function markAllRead(user) {
  const result = await Notification.updateMany({ user: user._id, readAt: null }, { $set: { readAt: new Date() } });
  return { updated: result.modifiedCount };
}