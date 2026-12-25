import api from './api.js';
import { withoutEmpty } from '../utils/format.js';

export async function fetchBatches(params) {
  const { data } = await api.get('/batches', { params: withoutEmpty(params) });
  return data.data;
}

export async function fetchBatch(id) {
  const { data } = await api.get(`/batches/${id}`);
  return data.data.batch;
}

export async function createBatch(body) {
  const { data } = await api.post('/batches', body);
  return data.data.batch;
}

export async function updateBatch(id, body) {
  const { data } = await api.patch(`/batches/${id}`, body);
  return data.data.batch;
}

export async function addBatchEvent(id, body) {
  const { data } = await api.post(`/batches/${id}/events`, body);
  return data.data.batch;
}

/** Public: no login needed. */
export async function fetchTrace(code) {
  const { data } = await api.get(`/batches/public/${encodeURIComponent(code)}`);
  return data.data.trace;
}