import { ForumPost, Comment, ForumLike, ForumReport } from '../models/index.js';
import { CONTENT_STATUS } from '../config/community.constants.js';
import { AppError } from '../utils/AppError.js';
import { inTransaction } from '../utils/transaction.js';
import { publicUser, same } from '../utils/people.js';

const AUTHOR_FIELDS = 'username displayName governorate verification';
const EXCERPT_LENGTH = 200;
const PUBLISHED = CONTENT_STATUS.PUBLISHED;
const MODELS = { post: ForumPost, comment: Comment };

const notFound = () => new AppError(404, 'NOT_FOUND', 'Content not found');
const paginate = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });
const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  popular: { likeCount: -1, createdAt: -1, _id: -1 },
};

// ---------------------------------------------------------------- serialisation

async function likedSet(user, targetType, ids) {
  if (ids.length === 0) return new Set();
  const likes = await ForumLike.find({ user: user._id, targetType, target: { $in: ids } })
    .select('target')
    .lean();
  return new Set(likes.map((like) => String(like.target)));
}

/** Text is returned exactly as stored. It is plain text and must be displayed as text. */
function serializePost(post, viewer, liked, { full = false } = {}) {
  const isMine = same(post.author, viewer._id);
  return {
    id: String(post._id),
    title: post.title,
    body: full ? post.body : post.body.slice(0, EXCERPT_LENGTH),
    truncated: !full && post.body.length > EXCERPT_LENGTH,
    category: post.category,
    tags: post.tags ?? [],
    likeCount: post.likeCount,
    commentCount: post.commentCount,
    likedByMe: liked.has(String(post._id)),
    isMine,
    ...(isMine && { status: post.status }),
    createdAt: post.createdAt,
    editedAt: post.editedAt,
    author: publicUser(post.author),
  };
}

function serializeComment(comment, viewer, liked) {
  return {
    id: String(comment._id),
    body: comment.body,
    likeCount: comment.likeCount,
    likedByMe: liked.has(String(comment._id)),
    isMine: same(comment.author, viewer._id),
    createdAt: comment.createdAt,
    editedAt: comment.editedAt,
    author: publicUser(comment.author),
  };
}

// ---------------------------------------------------------------- posts

/** Published posts, or the author's own (not deleted) post. Anything else looks like it does not exist. */
async function loadVisiblePost(user, id) {
  const post = await ForumPost.findById(id).populate('author', AUTHOR_FIELDS).lean();
  const own = post && same(post.author, user._id);
  const visible = post && (post.status === PUBLISHED || (own && post.status !== CONTENT_STATUS.DELETED));
  if (!visible) throw notFound();
  return post;
}

export async function listPosts(user, { page, limit, category, q, sort }) {
  const filter = { status: PUBLISHED };
  if (category) filter.category = category;
  if (q) filter.$text = { $search: q };

  const [posts, total] = await Promise.all([
    ForumPost.find(filter).sort(SORTS[sort]).skip((page - 1) * limit).limit(limit).populate('author', AUTHOR_FIELDS).lean(),
    ForumPost.countDocuments(filter),
  ]);
  const liked = await likedSet(user, 'post', posts.map((post) => post._id));
  return { items: posts.map((post) => serializePost(post, user, liked)), pagination: paginate(page, limit, total) };
}

export async function getPost(user, id) {
  const post = await loadVisiblePost(user, id);
  return serializePost(post, user, await likedSet(user, 'post', [post._id]), { full: true });
}

export async function createPost(user, input) {
  const post = await ForumPost.create({ ...input, author: user._id }); // the author comes from the login
  return getPost(user, post._id);
}

export async function updatePost(user, id, updates) {
  const post = await ForumPost.findOne({ _id: id, author: user._id, status: PUBLISHED });
  if (!post) throw notFound();
  post.set(updates);
  post.editedAt = new Date();
  await post.save();
  return getPost(user, id);
}

export async function deletePost(user, id) {
  const deleted = await ForumPost.findOneAndUpdate(
    { _id: id, author: user._id, status: { $ne: CONTENT_STATUS.DELETED } },
    { $set: { status: CONTENT_STATUS.DELETED, deletedAt: new Date() } }
  );
  if (!deleted) throw notFound();
}

// ---------------------------------------------------------------- comments

export async function listComments(user, postId, { page, limit }) {
  await loadVisiblePost(user, postId);
  const filter = { post: postId, status: PUBLISHED };
  const [comments, total] = await Promise.all([
    Comment.find(filter).sort({ createdAt: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).populate('author', AUTHOR_FIELDS).lean(),
    Comment.countDocuments(filter),
  ]);
  const liked = await likedSet(user, 'comment', comments.map((comment) => comment._id));
  return { items: comments.map((comment) => serializeComment(comment, user, liked)), pagination: paginate(page, limit, total) };
}

export async function createComment(user, postId, { body }) {
  const post = await ForumPost.findOne({ _id: postId, status: PUBLISHED }).select('_id').lean();
  if (!post) throw notFound();

  const created = await inTransaction(async (session) => {
    const [comment] = await Comment.create([{ post: postId, author: user._id, body }], { session });
    await ForumPost.updateOne({ _id: postId }, { $inc: { commentCount: 1 } }, { session });
    return comment;
  });
  const comment = await Comment.findById(created._id).populate('author', AUTHOR_FIELDS).lean();
  return serializeComment(comment, user, new Set());
}

export async function updateComment(user, id, { body }) {
  const comment = await Comment.findOneAndUpdate(
    { _id: id, author: user._id, status: PUBLISHED },
    { $set: { body, editedAt: new Date() } },
    { returnDocument: 'after' }
  )
    .populate('author', AUTHOR_FIELDS)
    .lean();
  if (!comment) throw notFound();
  return serializeComment(comment, user, await likedSet(user, 'comment', [comment._id]));
}

export async function deleteComment(user, id) {
  await inTransaction(async (session) => {
    const removed = await Comment.findOneAndUpdate(
      { _id: id, author: user._id, status: PUBLISHED },
      { $set: { status: CONTENT_STATUS.DELETED, deletedAt: new Date() } },
      { session }
    );
    if (!removed) throw notFound();
    await ForumPost.updateOne({ _id: removed.post, commentCount: { $gt: 0 } }, { $inc: { commentCount: -1 } }, { session });
  });
}

// ---------------------------------------------------------------- likes and reports

/** The unique index makes a second like impossible, and the counter changes in the same transaction. */
export async function setLike(user, targetType, id, liked) {
  const Model = MODELS[targetType];
  if (!(await Model.exists({ _id: id, status: PUBLISHED }))) throw notFound();

  try {
    await inTransaction(async (session) => {
      if (liked) {
        await ForumLike.create([{ user: user._id, targetType, target: id }], { session });
        await Model.updateOne({ _id: id }, { $inc: { likeCount: 1 } }, { session });
      } else {
        const removed = await ForumLike.deleteOne({ user: user._id, targetType, target: id }, { session });
        if (removed.deletedCount === 1) {
          await Model.updateOne({ _id: id, likeCount: { $gt: 0 } }, { $inc: { likeCount: -1 } }, { session });
        }
      }
    });
  } catch (error) {
    if (error?.code !== 11000) throw error; // already liked: nothing to do
  }
  const { likeCount } = await Model.findById(id).select('likeCount').lean();
  return { liked, likeCount };
}

export async function reportContent(user, targetType, id, { reason, details }) {
  const target = await MODELS[targetType].findOne({ _id: id, status: PUBLISHED }).lean();
  if (!target) throw notFound();
  if (same(target.author, user._id)) throw new AppError(400, 'OWN_CONTENT', 'You cannot report your own content');

  try {
    await ForumReport.create({
      reporter: user._id,
      targetType,
      target: id,
      post: targetType === 'comment' ? target.post : undefined,
      reportedUser: target.author,
      reason,
      details,
    });
  } catch (error) {
    if (error?.code === 11000) throw new AppError(409, 'ALREADY_REPORTED', 'You have already reported this');
    throw error;
  }
}