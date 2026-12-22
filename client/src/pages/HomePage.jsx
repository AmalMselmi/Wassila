import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth.js';

export default function HomePage() {
  const { t } = useTranslation();
  const { status } = useAuth();

  return (
    <section>
      <h1>{t('home.title')}</h1>
      <p className="lead">{t('home.subtitle')}</p>
      <p className="muted">{t('home.status')}</p>
      {status === 'anonymous' && (
        <p className="actions">
          <Link to="/register" className="btn">
            {t('nav.register')}
          </Link>
          <Link to="/login" className="btn btn-secondary">
            {t('nav.login')}
          </Link>
        </p>
      )}
    </section>
  );
}