import { useTranslation } from 'react-i18next';

const TONE = {
  active: 'success',
  accepted: 'success',
  delivered: 'success',
  fulfilled: 'success',
  pending: 'info',
  counter_offered: 'info',
  preparing: 'info',
  dispatched: 'info',
  scheduled: 'info',
  in_progress: 'info',
  refused: 'danger',
  open: 'info',
  offered: 'info',
  paused: 'muted',
  sold_out: 'muted',
  closed: 'muted',
  expired: 'muted',
  withdrawn: 'muted',
  rejected: 'danger',
  cancelled: 'danger',
  removed: 'danger',
};

/** kind: "product" | "order" | "demand" | "contribution" (the text comes from `${kind}Status.*`). */
export default function StatusBadge({ kind, status }) {
  const { t } = useTranslation();
  return <span className={`badge badge-${TONE[status] ?? 'muted'}`}>{t(`${kind}Status.${status}`)}</span>;
}