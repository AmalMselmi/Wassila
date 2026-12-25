import { sendSuccess } from '../utils/apiResponse.js';
import * as community from '../services/community.service.js';

const idOf = (req) => req.validated.params.id;

export const listPosts = async (req, res) => sendSuccess(res, await community.listPosts(req.user, req.validated.query));
export const getPost = async (req, res) => sendSuccess(res, { post: await community.getPost(req.user, idOf(req)) });
export const createPost = async (req, res) =>
  sendSuccess(res, { post: await community.createPost(req.user, req.validated.body) }, 201);
export const updatePost = async (req, res) =>
  sendSuccess(res, { post: await community.updatePost(req.user, idOf(req), req.validated.body) });
export const deletePost = async (req, res) => {
  await community.deletePost(req.user, idOf(req));
  return res.status(204).end();
};

export const listComments = async (req, res) =>
  sendSuccess(res, await community.listComments(req.user, idOf(req), req.validated.query));
export const createComment = async (req, res) =>
  sendSuccess(res, { comment: await community.createComment(req.user, idOf(req), req.validated.body) }, 201);
export const updateComment = async (req, res) =>
  sendSuccess(res, { comment: await community.updateComment(req.user, idOf(req), req.validated.body) });
export const deleteComment = async (req, res) => {
  await community.deleteComment(req.user, idOf(req));
  return res.status(204).end();
};

const like = (targetType, liked) => async (req, res) =>
  sendSuccess(res, await community.setLike(req.user, targetType, idOf(req), liked));
export const likePost = like('post', true);
export const unlikePost = like('post', false);
export const likeComment = like('comment', true);
export const unlikeComment = like('comment', false);

const report = (targetType) => async (req, res) => {
  await community.reportContent(req.user, targetType, idOf(req), req.validated.body);
  return sendSuccess(res, { reported: true }, 201);
};
export const reportPost = report('post');
export const reportComment = report('comment');