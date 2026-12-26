import { sendSuccess } from '../utils/apiResponse.js';
import * as notifications from '../services/notification.service.js';

export const list = async (req, res) => sendSuccess(res, await notifications.listNotifications(req.user, req.validated.query));
export const unreadCount = async (req, res) => sendSuccess(res, await notifications.unreadCount(req.user));
export const read = async (req, res) =>
  sendSuccess(res, { notification: await notifications.markRead(req.user, req.validated.params.id) });
export const readAll = async (req, res) => sendSuccess(res, await notifications.markAllRead(req.user));