/** `t` is the i18next translation function. Unknown types fall back to a generic message. */
export function describeNotification(t, notification) {
  const { type, data = {} } = notification;
  const values = { ...data };
  if (type === 'order_updated' && data.status) values.status = t(`orderStatus.${data.status}`, { defaultValue: data.status });
  if (type === 'demand_contribution') values.event = t(`notifications.events.${data.event}`, { defaultValue: '' });

  const key = `notifications.types.${type}`;
  return t(key, { ...values, defaultValue: t('notifications.types.unknown') });
}