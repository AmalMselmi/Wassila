import api from './api.js';
import { withoutEmpty } from '../utils/format.js';

export async function fetchHarvests(params) {
  const { data } = await api.get('/harvests', { params: withoutEmpty(params) });
  return data.data;
}

export async function fetchHarvest(id) {
  const { data } = await api.get(`/harvests/${id}`);
  return data.data.harvest;
}

export async function createHarvest(body) {
  const { data } = await api.post('/harvests', body);
  return data.data.harvest;
}

export async function updateHarvest(id, body) {
  const { data } = await api.patch(`/harvests/${id}`, body);
  return data.data.harvest;
}

async function act(id, action) {
  const { data } = await api.post(`/harvests/${id}/${action}`);
  return data.data.harvest;
}

export const joinHarvest = (id) => act(id, 'join');
export const leaveHarvest = (id) => act(id, 'leave');
export const cancelHarvest = (id) => act(id, 'cancel');
export const completeHarvest = (id) => act(id, 'complete');