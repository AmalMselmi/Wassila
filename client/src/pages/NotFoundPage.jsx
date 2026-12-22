import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

export default function NotFoundPage() {
  const { t } = useTranslation();

  return (
    <section>
      <h1>{t('notFound.title')}</h1>
      <Link to="/" className="btn">
        {t('notFound.back')}
      </Link>
    </section>
  );
}