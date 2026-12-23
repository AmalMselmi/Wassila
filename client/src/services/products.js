import api from './api.js';
import { withoutEmpty } from '../utils/format.js';

export async function fetchProducts(params) {
  const { data } = await api.get('/products', { params: withoutEmpty(params) });
  return data.data;
}

export async function fetchProduct(id) {
  const { data } = await api.get(`/products/${id}`);
  return data.data.product;
}

export async function fetchMyProducts(params) {
  const { data } = await api.get('/products/mine', { params: withoutEmpty(params) });
  return data.data;
}

export async function fetchMyProduct(id) {
  const { data } = await api.get(`/products/mine/${id}`);
  return data.data.product;
}

export async function createProduct(body) {
  const { data } = await api.post('/products', body);
  return data.data.product;
}

export async function updateProduct(id, body) {
  const { data } = await api.patch(`/products/${id}`, body);
  return data.data.product;
}

export async function removeProduct(id) {
  await api.delete(`/products/${id}`);
}