import api from './api.js';
import { withoutEmpty } from '../utils/format.js';

async function act(id, action, body) {
  const { data } = await api.post(`/orders/${id}/${action}`, body);
  return data.data;
}

export async function createOrder(body) {
  const { data } = await api.post('/orders', body);
  return data.data.order;
}

export async function fetchOrders(params) {
  const { data } = await api.get('/orders', { params: withoutEmpty(params) });
  return data.data;
}

export async function fetchOrder(id) {
  const { data } = await api.get(`/orders/${id}`);
  return data.data.order;
}

export const acceptOrder = async (id) => (await act(id, 'accept')).order;
export const prepareOrder = async (id) => (await act(id, 'prepare')).order;
export const rejectOrder = async (id, reason) => (await act(id, 'reject', reason ? { reason } : undefined)).order;
export const cancelOrder = async (id, reason) => (await act(id, 'cancel', reason ? { reason } : undefined)).order;
export const counterOffer = async (id, body) => (await act(id, 'counter-offer', body)).order;
export const confirmDelivery = async (id, token) => (await act(id, 'confirm-delivery', { token })).order;

// These two return { order, deliveryToken, deliveryTokenExpiresAt }. The code is shown only once.
export const dispatchOrder = (id) => act(id, 'dispatch');
export const reissueDeliveryToken = (id) => act(id, 'delivery-token');