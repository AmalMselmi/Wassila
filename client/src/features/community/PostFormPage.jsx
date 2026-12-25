import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { createPost, fetchPost, updatePost } from '../../services/community.js';
import { errorCode, invalidFields } from '../../utils/errors.js';

const CATEGORIES = ['general', 'olive', 'dates', 'fruit-trees', 'vegetables', 'irrigation-soil', 'pests-diseases', 'marketing', 'handicrafts', 'transport', 'questions'];

export default function PostFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [state, setState] = useState({ loading: isEdit, error: null });
  const [form, setForm] = useState({ title: '', body: '', category: 'general', tags: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!id) return undefined;
    let active = true;
    fetchPost(id)
      .then((post) => {
        if (!active) return;
        if (!post.isMine) setState({ loading: false, error: 'FORBIDDEN' });
        else {
          setForm({ title: post.title, body: post.body, category: post.category, tags: post.tags.join(', ') });
          setState({ loading: false, error: null });
        }
      })
      .catch((err) => {
        if (active) setState({ loading: false, error: errorCode(err) });
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) return <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;

  const change = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);

    const tags = form.tags.split(',').map((tag) => tag.trim()).filter(Boolean);
    const problems = {};
    if (form.title.trim().length < 3) problems.title = t('validation.required');
    if (!form.body.trim()) problems.body = t('validation.required');
    if (tags.length > 5) problems.tags = t('errors.FIELD_INVALID');
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;

    const body = { title: form.title.trim(), body: form.body.trim(), category: form.category, tags };
    setSubmitting(true);
    try {
      const post = isEdit ? await updatePost(id, body) : await createPost(body);
      navigate(`/community/${post.id}`);
    } catch (err) {
      const code = errorCode(err);
      if (code === 'VALIDATION_ERROR') {
        const rejected = {};
        for (const name of Object.keys(invalidFields(err))) rejected[name] = t('errors.FIELD_INVALID');
        setFieldErrors(rejected);
      } else {
        setError(code);
      }
      setSubmitting(false);
    }
  }

  return (
    <section className="narrow">
      <h1>{isEdit ? t('community.form.editTitle') : t('community.form.createTitle')}</h1>
      <form onSubmit={handleSubmit} noValidate>
        <FormField id="title" label={t('community.form.title')} error={fieldErrors.title} type="text" value={form.title} onChange={change} />
        <FormField id="body" as="textarea" rows="8" label={t('community.form.body')} hint={t('community.form.plainText')} error={fieldErrors.body} value={form.body} onChange={change} />
        <FormField id="category" as="select" label={t('community.form.category')} value={form.category} onChange={change}>
          {CATEGORIES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`forumCategories.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField id="tags" label={t('community.form.tags')} error={fieldErrors.tags} type="text" value={form.tags} onChange={change} />

        {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

        <div className="actions">
          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? t('community.form.saving') : t('community.form.save')}
          </button>
          <Link to={isEdit ? `/community/${id}` : '/community'} className="btn btn-secondary">
            {t('community.form.cancel')}
          </Link>
        </div>
      </form>
    </section>
  );
}