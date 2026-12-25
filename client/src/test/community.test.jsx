import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import CommunityPage from '../features/community/CommunityPage.jsx';
import PostFormPage from '../features/community/PostFormPage.jsx';
import PostPage from '../features/community/PostPage.jsx';
import {
  createComment,
  createPost,
  deletePost,
  fetchComments,
  fetchPost,
  fetchPosts,
  reportContent,
  setLike,
} from '../services/community.js';
import { apiError, renderWithApp, userWithRole } from './render.js';

vi.mock('../services/community.js');

const member = { status: 'authenticated', user: userWithRole('member') };
const EVIL = '<img src=x onerror="alert(1)"><script>alert(2)</script>';

const post = (overrides = {}) => ({
  id: 'p1',
  title: 'Quand récolter ?',
  body: 'Mes olives changent de couleur.',
  truncated: false,
  category: 'olive',
  tags: ['olive'],
  likeCount: 1,
  commentCount: 0,
  likedByMe: false,
  isMine: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  author: { id: '9', username: 'salma.sfax' },
  ...overrides,
});

const commentsOf = (items = []) => ({ items, pagination: { page: 1, limit: 20, total: items.length, pages: items.length ? 1 : 0 } });

const renderPost = () =>
  renderWithApp(
    <Routes>
      <Route path="/community/:id" element={<PostPage />} />
      <Route path="/community" element={<p>FORUM LIST</p>} />
    </Routes>,
    { route: '/community/p1', auth: member }
  );

beforeEach(() => {
  vi.clearAllMocks();
  fetchComments.mockResolvedValue(commentsOf());
});

describe('forum list', () => {
  it('lists posts and sends the chosen filter to the API', async () => {
    const user = userEvent.setup();
    fetchPosts.mockResolvedValue({ items: [post()], pagination: { page: 1, limit: 10, total: 1, pages: 1 } });
    renderWithApp(<CommunityPage />, { auth: member });

    expect(await screen.findByRole('link', { name: 'Quand récolter ?' })).toHaveAttribute('href', '/community/p1');
    await user.selectOptions(screen.getByLabelText('Catégorie'), 'dates');
    expect(fetchPosts).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'dates', page: 1 }));
  });

  it('shows HTML in a post as plain text and never creates elements from it', async () => {
    fetchPosts.mockResolvedValue({ items: [post({ title: 'Test', body: EVIL })], pagination: { page: 1, limit: 10, total: 1, pages: 1 } });
    const { container } = renderWithApp(<CommunityPage />, { auth: member });

    expect(await screen.findByText(/onerror=/)).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
  });
});

describe('post page', () => {
  it('shows a hostile post body and comment as text only', async () => {
    fetchPost.mockResolvedValue(post({ body: EVIL }));
    fetchComments.mockResolvedValue(
      commentsOf([{ id: 'c1', body: EVIL, likeCount: 0, likedByMe: false, isMine: false, createdAt: '2026-12-01T10:00:00.000Z', author: { username: 'x' } }])
    );
    const { container } = renderPost();

    await screen.findAllByText(/onerror=/);
    expect(container.querySelector('main img')).toBeNull();
    expect(container.querySelector('main script')).toBeNull();
  });

  it('likes and unlikes with the counter coming from the server', async () => {
    const user = userEvent.setup();
    fetchPost.mockResolvedValue(post());
    setLike.mockResolvedValue({ liked: true, likeCount: 2 });
    renderPost();

    await user.click(await screen.findByRole('button', { name: /J’aime \(1\)/ }));
    expect(setLike).toHaveBeenCalledWith('posts', 'p1', true);
    expect(await screen.findByRole('button', { name: /Je n’aime plus \(2\)/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('an author sees edit and delete, other members see report instead', async () => {
    fetchPost.mockResolvedValue(post({ isMine: true }));
    const { unmount } = renderPost();
    expect(await screen.findByRole('link', { name: 'Modifier' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Signaler' })).not.toBeInTheDocument();
    unmount();

    fetchPost.mockResolvedValue(post());
    renderPost();
    expect(await screen.findByRole('button', { name: 'Signaler' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Modifier' })).not.toBeInTheDocument();
  });

  it('deleting a post asks for confirmation first', async () => {
    const user = userEvent.setup();
    fetchPost.mockResolvedValue(post({ isMine: true }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderPost();

    await user.click(await screen.findByRole('button', { name: 'Supprimer' }));
    expect(deletePost).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Supprimer' }));
    expect(deletePost).toHaveBeenCalledWith('p1');
    expect(await screen.findByText('FORUM LIST')).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('posts a comment, and reports content with a translated confirmation', async () => {
    const user = userEvent.setup();
    fetchPost.mockResolvedValue(post());
    createComment.mockResolvedValue({ id: 'c9' });
    reportContent.mockResolvedValue();
    renderPost();

    await user.type(await screen.findByLabelText('Écrire un commentaire'), 'Attendez novembre');
    await user.click(screen.getByRole('button', { name: 'Commenter' }));
    expect(createComment).toHaveBeenCalledWith('p1', { body: 'Attendez novembre' });
    expect(fetchComments).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole('button', { name: 'Signaler' }));
    await user.click(screen.getByRole('button', { name: 'Envoyer le signalement' }));
    expect(reportContent).toHaveBeenCalledWith('posts', 'p1', { reason: 'spam' });
    expect(await screen.findByText(/signalement a été envoyé/)).toBeInTheDocument();
  });

  it('translates the server’s refusal when reporting twice', async () => {
    const user = userEvent.setup();
    fetchPost.mockResolvedValue(post());
    reportContent.mockRejectedValue(apiError('ALREADY_REPORTED'));
    renderPost();

    await user.click(await screen.findByRole('button', { name: 'Signaler' }));
    await user.click(screen.getByRole('button', { name: 'Envoyer le signalement' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/déjà signalé/);
  });
});

describe('post form', () => {
  it('refuses an empty post, then sends tags as a list', async () => {
    const user = userEvent.setup();
    createPost.mockResolvedValue({ id: 'p9' });
    renderWithApp(
      <Routes>
        <Route path="/community/new" element={<PostFormPage />} />
        <Route path="/community/:id" element={<p>POST PAGE</p>} />
      </Routes>,
      { route: '/community/new', auth: member }
    );

    await user.click(screen.getByRole('button', { name: 'Publier' }));
    expect(createPost).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Titre'), 'Ma question');
    await user.type(screen.getByLabelText('Texte'), 'Voici ma question.');
    await user.type(screen.getByLabelText(/Mots-clés/), 'olive, récolte');
    await user.click(screen.getByRole('button', { name: 'Publier' }));

    expect(createPost).toHaveBeenCalledWith({ title: 'Ma question', body: 'Voici ma question.', category: 'general', tags: ['olive', 'récolte'] });
    expect(await screen.findByText('POST PAGE')).toBeInTheDocument();
  });
});