import api from './api.js';
import { withoutEmpty } from '../utils/format.js';

export async function fetchDemands(params) {
  const { data } = await api.get('/demands', { params: withoutEmpty(params) });
  return data.data;
}

export async function fetchDemand(id) {
  const { data } = await api.get(`/demands/${id}`);
  return data.data.demand;
}

export async function createDemand(body) {
  const { data } = await api.post('/demands', body);
  return data.data.demand;
}

async function act(path, body) {
  const { data } = await api.post(`/demands/${path}`, body);
  return data.data.demand;
}

export const closeDemand = (id) => act(`${id}/close`);
export const contribute = (id, body) => act(`${id}/contributions`, body);
export const acceptContribution = (id, contributionId) => act(`${id}/contributions/${contributionId}/accept`);
export const rejectContribution = (id, contributionId) => act(`${id}/contributions/${contributionId}/reject`);
export const withdrawContribution = (id, contributionId) => act(`${id}/contributions/${contributionId}/withdraw`);