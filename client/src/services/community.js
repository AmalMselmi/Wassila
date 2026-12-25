import api from './api.js';
import { withoutEmpty } from '../utils/format.js';

const payload = (response) => response.data.data;

export async function fetchPosts(params) {
  return payload(await api.get('/community/posts', { params: withoutEmpty(params) }));
}
export async function fetchPost(id) {
  return payload(await api.get(`/community/posts/${id}`)).post;
}
export async function createPost(body) {
  return payload(await api.post('/community/posts', body)).post;
}
export async function updatePost(id, body) {
  return payload(await api.patch(`/community/posts/${id}`, body)).post;
}
export async function deletePost(id) {
  await api.delete(`/community/posts/${id}`);
}
export async function fetchComments(postId, params) {
  return payload(await api.get(`/community/posts/${postId}/comments`, { params }));
}
export async function createComment(postId, body) {
  return payload(await api.post(`/community/posts/${postId}/comments`, body)).comment;
}
export async function deleteComment(id) {
  await api.delete(`/community/comments/${id}`);
}
/** targetType: "posts" or "comments". Returns { liked, likeCount }. */
export async function setLike(targetType, id, liked) {
  const response = await (liked ? api.put : api.delete).call(api, `/community/${targetType}/${id}/like`);
  return payload(response);
}
export async function reportContent(targetType, id, body) {
  await api.post(`/community/${targetType}/${id}/report`, body);
}