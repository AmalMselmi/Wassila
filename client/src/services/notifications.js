import api from './api.js';
import { withoutEmpty } from '../utils/format.js';

export async function fetchNotifications(params) {
  const { data } = await api.get('/notifications', { params: withoutEmpty(params) });
  return data.data;
}
export async function fetchUnreadCount() {
  const { data } = await api.get('/notifications/unread-count');
  return data.data.count;
}
export async function markNotificationRead(id) {
  await api.post(`/notifications/${id}/read`);
}
export async function markAllNotificationsRead() {
  await api.post('/notifications/read-all');
}