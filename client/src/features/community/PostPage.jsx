import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import Pagination from '../../components/common/Pagination.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { createComment, deleteComment, deletePost, fetchComments, fetchPost, setLike } from '../../services/community.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';
import ReportBox from './ReportBox.jsx';

export default function PostPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const navigate = useNavigate();

  const [state, setState] = useState({ loading: true, post: null, error: null });
  const [commentsPage, setCommentsPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [comments, setComments] = useState(null);
  const [text, setText] = useState('');
  const [report, setReport] = useState(null); // { type: 'posts' | 'comments', id }
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetchPost(id)
      .then((post) => {
        if (active) setState({ loading: false, post, error: null });
      })
      .catch((err) => {
        if (active) setState({ loading: false, post: null, error: errorCode(err) });
      });
    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    let active = true;
    fetchComments(id, { page: commentsPage, limit: 20 })
      .then((data) => {
        if (active) setComments(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id, commentsPage, reloadKey]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) return <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;

  const { post } = state;
  const patchPost = (changes) => setState((current) => ({ ...current, post: { ...current.post, ...changes } }));

  async function run(work) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  const likePost = () =>
    run(async () => {
      const result = await setLike('posts', id, !post.likedByMe);
      patchPost({ likedByMe: result.liked, likeCount: result.likeCount });
    });

  const likeComment = (comment) =>
    run(async () => {
      const result = await setLike('comments', comment.id, !comment.likedByMe);
      setComments((current) => ({
        ...current,
        items: current.items.map((item) =>
          item.id === comment.id ? { ...item, likedByMe: result.liked, likeCount: result.likeCount } : item
        ),
      }));
    });

  const removePost = () => {
    if (!window.confirm(t('community.post.confirmDelete'))) return;
    run(async () => {
      await deletePost(id);
      navigate('/community');
    });
  };

  const removeComment = (comment) => {
    if (!window.confirm(t('community.post.confirmDeleteComment'))) return;
    run(async () => {
      await deleteComment(comment.id);
      patchPost({ commentCount: Math.max(post.commentCount - 1, 0) });
      setReloadKey((key) => key + 1);
    });
  };

  function submitComment(event) {
    event.preventDefault();
    if (!text.trim()) return;
    run(async () => {
      await createComment(id, { body: text.trim() });
      setText('');
      patchPost({ commentCount: post.commentCount + 1 });
      setReloadKey((key) => key + 1);
    });
  }

  return (
    <section className="stack">
      <h1>{post.title}</h1>
      <p className="hint">
        {post.author?.displayName ?? post.author?.username} · {t(`forumCategories.${post.category}`)} · {formatDate(post.createdAt, lang)}
        {post.editedAt && ` · ${t('community.post.edited')}`}
      </p>
      {/* Plain text, displayed as text (React escapes it). */}
      <p className="preserve">{post.body}</p>
      {post.tags.length > 0 && <p className="hint">{post.tags.map((tag) => `#${tag}`).join(' ')}</p>}

      {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

      <div className="actions">
        <button type="button" className="btn btn-secondary" aria-pressed={post.likedByMe} disabled={busy} onClick={likePost}>
          {post.likedByMe ? t('community.post.unlike') : t('community.post.like')} ({post.likeCount})
        </button>
        {post.isMine ? (
          <>
            <Link to={`/community/${id}/edit`} className="btn btn-secondary">
              {t('community.post.edit')}
            </Link>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={removePost}>
              {t('community.post.delete')}
            </button>
          </>
        ) : (
          <button type="button" className="btn-link" onClick={() => setReport({ type: 'posts', id })}>
            {t('community.post.report')}
          </button>
        )}
      </div>

      {report && <ReportBox key={report.id} targetType={report.type} targetId={report.id} />}

      <h2>
        {t('community.post.commentsTitle')} ({post.commentCount})
      </h2>
      {comments && comments.items.length === 0 && <p className="muted">{t('community.post.noComments')}</p>}
      <ul className="list">
        {comments?.items.map((comment) => (
          <li key={comment.id} className="card">
            <p className="hint">
              {comment.author?.displayName ?? comment.author?.username} · {formatDate(comment.createdAt, lang)}
            </p>
            <p className="preserve">{comment.body}</p>
            <div className="actions">
              <button type="button" className="btn-link" aria-pressed={comment.likedByMe} disabled={busy} onClick={() => likeComment(comment)}>
                {comment.likedByMe ? t('community.post.unlike') : t('community.post.like')} ({comment.likeCount})
              </button>
              {comment.isMine ? (
                <button type="button" className="btn-link" disabled={busy} onClick={() => removeComment(comment)}>
                  {t('community.post.deleteComment')}
                </button>
              ) : (
                <button type="button" className="btn-link" onClick={() => setReport({ type: 'comments', id: comment.id })}>
                  {t('community.post.report')}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>

      {comments && comments.items.length > 0 && (
        <Pagination page={comments.pagination.page} pages={comments.pagination.pages} total={comments.pagination.total} onChange={setCommentsPage} />
      )}

      <form onSubmit={submitComment} noValidate className="card">
        <FormField id="comment" as="textarea" rows="3" label={t('community.post.write')} value={text} onChange={(event) => setText(event.target.value)} />
        <button type="submit" className="btn" disabled={busy || !text.trim()}>
          {busy ? t('community.post.sending') : t('community.post.send')}
        </button>
      </form>
    </section>
  );
}