import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fetchMe } from '../../services/auth.js';
import { errorCode } from '../../utils/errors.js';

export default function AccountPage() {
  const { t } = useTranslation();
  const [state, setState] = useState({ loading: true, user: null, error: null });

  useEffect(() => {
    let active = true;
    fetchMe()
      .then((user) => {
        if (active) setState({ loading: false, user, error: null });
      })
      .catch((error) => {
        if (active) setState({ loading: false, user: null, error: errorCode(error) });
      });
    return () => {
      active = false;
    };
  }, []);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) {
    return (
      <p className="error" role="alert">
        {t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}
      </p>
    );
  }

  const { user } = state;
  return (
    <section className="narrow">
      <h1>{t('account.title')}</h1>
      <dl className="details">
        <dt>{t('account.username')}</dt>
        <dd dir="ltr">{user.username}</dd>

        <dt>{t('account.role')}</dt>
        <dd>{t(`roles.${user.role}`)}</dd>

        <dt>{t('account.governorate')}</dt>
        <dd>{t(`governorates.${user.governorate}`)}</dd>

        <dt>{t('account.phone')}</dt>
        <dd dir="ltr">{user.phone}</dd>

        <dt>{t('account.phoneVerified')}</dt>
        <dd>{user.verification.phoneVerified ? t('common.yes') : t('common.no')}</dd>

        <dt>{t('account.identity')}</dt>
        <dd>{t(`identity.${user.verification.identityStatus}`)}</dd>
      </dl>
    </section>
  );
}