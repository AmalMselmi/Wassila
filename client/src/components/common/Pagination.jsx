import { useTranslation } from 'react-i18next';

export default function Pagination({ page, pages, total, onChange }) {
  const { t } = useTranslation();
  const last = Math.max(pages, 1);

  return (
    <div className="pagination">
      <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        {t('pagination.previous')}
      </button>
      <span>
        {t('pagination.page', { page, pages: last })} · {t('pagination.total', { total })}
      </span>
      <button type="button" className="btn btn-secondary" disabled={page >= last} onClick={() => onChange(page + 1)}>
        {t('pagination.next')}
      </button>
    </div>
  );
}