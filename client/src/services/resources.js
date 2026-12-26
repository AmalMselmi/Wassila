import api from './api.js';
import { withoutEmpty } from '../utils/format.js';

const payload = (response) => response.data.data;

export async function fetchResources(params) {
  return payload(await api.get('/resources', { params: withoutEmpty(params) }));
}
export async function fetchMyResources(params) {
  return payload(await api.get('/resources/mine', { params: withoutEmpty(params) }));
}
export async function fetchResource(id) {
  return payload(await api.get(`/resources/${id}`)).resource;
}
export async function createResource(fields, file) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) if (value) form.append(key, value);
  if (file) form.append('file', file);
  return payload(await api.post('/resources', form)).resource;
}
export async function withdrawResource(id) {
  await api.delete(`/resources/${id}`);
}
export async function downloadResource(id) {
  const response = await api.get(`/resources/${id}/download`, { responseType: 'blob' });
  const match = /filename="([^"]+)"/.exec(response.headers['content-disposition'] ?? '');
  return { blob: response.data, filename: match?.[1] ?? 'document' };
}

export async function fetchVerificationStatus() {
  return payload(await api.get('/verification/me'));
}
/** files: { selfie: File, idFront: File, ... } */
export async function submitVerification(method, files) {
  const form = new FormData();
  form.append('method', method);
  for (const [field, file] of Object.entries(files)) form.append(field, file);
  return payload(await api.post('/verification', form)).request;
}