import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { createTestContext, bearer } from '../helpers/context.js';

const ctx = await createTestContext('wassila_test_community');
const { api, models, registerAndVerify, loginAs, createAdmin } = ctx;
const { ForumPost, Comment, ForumLike, ForumReport } = models;

const URL = '/api/v1/community';

let author;
let reader;
let outsider;
let admin;

before(async () => {
  await ctx.start();
  author = await loginAs(await registerAndVerify());
  reader = await loginAs(await registerAndVerify());
  outsider = await loginAs(await registerAndVerify());
  admin = await createAdmin();
});
after(() => ctx.stop());

// ---------------------------------------------------------------- helpers

const postBody = (overrides = {}) => ({
  title: 'Quand récolter les olives ?',
  body: 'Mes olives changent de couleur.',
  category: 'olive',
  tags: ['Olive', 'récolte'],
  ...overrides,
});

async function newPost(session = author, overrides) {
  const res = await api.post(`${URL}/posts`).set(bearer(session.token)).send(postBody(overrides));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.post;
}

const comment = (session, post, body = 'Très bonne question') =>
  api.post(`${URL}/posts/${post.id}/comments`).set(bearer(session.token)).send({ body });
const getPost = (session, post) => api.get(`${URL}/posts/${post.id}`).set(bearer(session.token));
const like = (session, path, on = true) => api[on ? 'put' : 'delete'](`${URL}/${path}/like`).set(bearer(session.token));

// ---------------------------------------------------------------- posting

test('a post is plain text: HTML stays as text, the author comes from the login, tags are normalised', async () => {
  const payload = '<script>alert(1)</script><img src=x onerror=alert(1)>';
  const post = await newPost(author, { title: 'Titre sûr', body: payload });

  assert.equal(post.author.username, author.user.username);
  assert.deepEqual(post.tags, ['olive', 'récolte']);
  assert.equal(post.isMine, true);

  const res = await getPost(reader, post);
  assert.match(res.headers['content-type'], /application\/json/);
  assert.equal(res.body.data.post.body, payload, 'returned exactly as written, never altered or interpreted');
  assert.equal(res.body.data.post.isMine, false);
  assert.equal(res.body.data.post.status, undefined, 'status is private to the author');
});

test('invalid or malicious posts are rejected, and administrators and visitors cannot post', async () => {
  const bad = [
    ['author injected', { author: reader.user.id }],
    ['status injected', { status: 'published' }],
    ['likeCount injected', { likeCount: 999 }],
    ['unknown field', { pinned: true }],
    ['unknown category', { category: 'weapons' }],
    ['too many tags', { tags: ['a', 'b', 'c', 'd', 'e', 'f'] }],
    ['empty body', { body: '   ' }],
    ['huge body', { body: 'x'.repeat(5001) }],
    ['operator as title', { title: { $ne: null } }],
  ];
  for (const [label, overrides] of bad) {
    const res = await api.post(`${URL}/posts`).set(bearer(author.token)).send(postBody(overrides));
    assert.equal(res.status, 400, label);
  }
  assert.equal((await api.post(`${URL}/posts`).send(postBody())).status, 401);
  assert.equal((await api.post(`${URL}/posts`).set(bearer(admin.token)).send(postBody())).status, 403);
  assert.equal((await api.get(`${URL}/posts`).set(bearer(admin.token))).status, 403);
});

// ---------------------------------------------------------------- reading

test('the list shows excerpts, filters, searches and sorts; the detail shows the full text', async () => {
  const long = await newPost(author, { title: 'Zebra irrigation', body: 'y'.repeat(300), category: 'irrigation-soil' });
  const popular = await newPost(author, { title: 'Zebra dattes', category: 'dates' });
  await like(reader, `posts/${popular.id}`);

  const search = await api.get(`${URL}/posts?q=zebra&sort=popular`).set(bearer(reader.token));
  assert.equal(search.status, 200);
  assert.deepEqual(search.body.data.items.map((item) => item.id), [popular.id, long.id]);

  const excerpt = search.body.data.items.find((item) => item.id === long.id);
  assert.equal(excerpt.body.length, 200);
  assert.equal(excerpt.truncated, true);
  assert.equal((await getPost(reader, long)).body.data.post.body.length, 300);

  assert.equal((await api.get(`${URL}/posts?q=zebra&category=dates`).set(bearer(reader.token))).body.data.items.length, 1);
  assert.equal(search.body.data.items[0].likedByMe, true);
  const page2 = await api.get(`${URL}/posts?q=zebra&limit=1&page=2`).set(bearer(reader.token));
  assert.equal(page2.body.data.items.length, 1);

  for (const query of ['?sort=random', '?limit=1000', '?unknown=1', '?category[$ne]=dates', '?q=a']) {
    assert.equal((await api.get(`${URL}/posts${query}`).set(bearer(reader.token))).status, 400, query);
  }
  assert.equal((await api.get(`${URL}/posts/not-an-id`).set(bearer(reader.token))).status, 400);
  assert.equal((await api.get(`${URL}/posts/${new mongoose.Types.ObjectId()}`).set(bearer(reader.token))).status, 404);
});

// ---------------------------------------------------------------- ownership

test('only the author edits or deletes a post; a deleted post disappears for everyone', async () => {
  const post = await newPost();
  const edit = (session, body) => api.patch(`${URL}/posts/${post.id}`).set(bearer(session.token)).send(body);

  assert.equal((await edit(reader, { title: 'Hacked' })).status, 404);
  assert.equal((await api.delete(`${URL}/posts/${post.id}`).set(bearer(reader.token))).status, 404);
  assert.equal((await edit(admin, { title: 'Hacked' })).status, 403);
  for (const body of [{ author: reader.user.id }, { status: 'hidden' }, { likeCount: 5 }, {}]) {
    assert.equal((await edit(author, body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await ForumPost.findById(post.id)).title, 'Quand récolter les olives ?');

  const edited = await edit(author, { title: 'Titre corrigé' });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.data.post.title, 'Titre corrigé');
  assert.ok(edited.body.data.post.editedAt);

  assert.equal((await api.delete(`${URL}/posts/${post.id}`).set(bearer(author.token))).status, 204);
  assert.equal((await getPost(reader, post)).status, 404);
  assert.equal((await getPost(author, post)).status, 404);
  const list = await api.get(`${URL}/posts`).set(bearer(reader.token));
  assert.ok(!list.body.data.items.some((item) => item.id === post.id));
  assert.equal((await api.delete(`${URL}/posts/${post.id}`).set(bearer(author.token))).status, 404);
  assert.equal((await comment(reader, post)).status, 404, 'no comment on a deleted post');
});

// ---------------------------------------------------------------- comments

test('comments keep the counter right, can be edited and deleted by their author only', async () => {
  const post = await newPost();
  const created = await comment(reader, post, 'Attendez que les fruits soient noirs');
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const commentId = created.body.data.comment.id;
  assert.equal((await comment(outsider, post, '<b>gras</b>')).body.data.comment.body, '<b>gras</b>');
  assert.equal((await getPost(author, post)).body.data.post.commentCount, 2);

  const list = await api.get(`${URL}/posts/${post.id}/comments`).set(bearer(author.token));
  assert.equal(list.body.data.items.length, 2);
  assert.equal(list.body.data.items[0].author.username, reader.user.username);

  for (const body of [{ body: '' }, { body: 'x'.repeat(1001) }, { body: 'ok', author: author.user.id }, {}]) {
    assert.equal((await api.post(`${URL}/posts/${post.id}/comments`).set(bearer(reader.token)).send(body)).status, 400);
  }

  const edit = (session, text) => api.patch(`${URL}/comments/${commentId}`).set(bearer(session.token)).send({ body: text });
  assert.equal((await edit(outsider, 'Hacked')).status, 404);
  assert.equal((await edit(admin, 'Hacked')).status, 403);
  const edited = await edit(reader, 'Plutôt noirs');
  assert.equal(edited.body.data.comment.body, 'Plutôt noirs');
  assert.ok(edited.body.data.comment.editedAt);

  const remove = (session) => api.delete(`${URL}/comments/${commentId}`).set(bearer(session.token));
  assert.equal((await remove(outsider)).status, 404);
  assert.equal((await remove(reader)).status, 204);
  assert.equal((await remove(reader)).status, 404, 'already deleted');
  assert.equal((await getPost(author, post)).body.data.post.commentCount, 1, 'the counter went down once');
  assert.equal((await Comment.findById(commentId)).status, 'deleted', 'kept for moderation');
});

// ---------------------------------------------------------------- likes

test('likes are one per person, idempotent, and the counter always matches', async () => {
  const post = await newPost();

  assert.equal((await like(reader, `posts/${post.id}`)).body.data.likeCount, 1);
  assert.equal((await like(reader, `posts/${post.id}`)).body.data.likeCount, 1, 'liking twice changes nothing');
  assert.equal((await like(outsider, `posts/${post.id}`)).body.data.likeCount, 2);
  assert.equal((await getPost(reader, post)).body.data.post.likedByMe, true);
  assert.equal((await getPost(author, post)).body.data.post.likedByMe, false);

  assert.equal((await like(reader, `posts/${post.id}`, false)).body.data.likeCount, 1);
  assert.equal((await like(reader, `posts/${post.id}`, false)).body.data.likeCount, 1, 'unliking twice changes nothing');
  assert.equal(await ForumLike.countDocuments({ target: post.id }), 1);

  const results = await Promise.all([like(author, `posts/${post.id}`), like(author, `posts/${post.id}`)]);
  assert.deepEqual(results.map((res) => res.status), [200, 200]);
  assert.equal((await ForumPost.findById(post.id)).likeCount, 2, 'a race still gives one like');
  assert.equal(await ForumLike.countDocuments({ target: post.id }), 2);

  const created = (await comment(reader, post)).body.data.comment;
  assert.equal((await like(outsider, `comments/${created.id}`)).body.data.likeCount, 1);
  assert.equal((await like(admin, `posts/${post.id}`)).status, 403);
  assert.equal((await like(reader, `posts/${new mongoose.Types.ObjectId()}`)).status, 404);
});

// ---------------------------------------------------------------- reports

test('reports: others’ published content only, once each, never your own, with a valid reason', async () => {
  const post = await newPost();
  const created = (await comment(reader, post)).body.data.comment;
  const report = (session, path, body = { reason: 'spam' }) =>
    api.post(`${URL}/${path}/report`).set(bearer(session.token)).send(body);

  const own = await report(author, `posts/${post.id}`);
  assert.equal(own.status, 400);
  assert.equal(own.body.error.code, 'OWN_CONTENT');
  assert.equal((await report(reader, `posts/${post.id}`, { reason: 'because' })).status, 400);
  assert.equal((await report(reader, `posts/${post.id}`, { reason: 'spam', status: 'upheld' })).status, 400);
  assert.equal((await report(admin, `posts/${post.id}`)).status, 403);

  const first = await report(reader, `posts/${post.id}`, { reason: 'harassment', details: 'Insultes' });
  assert.equal(first.status, 201);
  const stored = await ForumReport.findOne({ target: post.id });
  assert.equal(String(stored.reporter), reader.user.id, 'the reporter comes from the login');
  assert.equal(String(stored.reportedUser), author.user.id);
  assert.equal(stored.status, 'open');

  const again = await report(reader, `posts/${post.id}`);
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'ALREADY_REPORTED');

  assert.equal((await report(outsider, `comments/${created.id}`)).status, 201);
  const forComment = await ForumReport.findOne({ target: created.id });
  assert.equal(String(forComment.post), post.id, 'a comment report keeps its post for context');

  await api.delete(`${URL}/posts/${post.id}`).set(bearer(author.token));
  assert.equal((await report(outsider, `posts/${post.id}`)).status, 404, 'deleted content cannot be reported');
});