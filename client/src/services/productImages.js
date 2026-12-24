import api from './api.js';

export async function uploadProductImage(productId, file) {
  const form = new FormData();
  form.append('image', file);
  const { data } = await api.post(`/products/${productId}/images`, form);
  return data.data.images;
}

export async function deleteProductImage(productId, imageId) {
  const { data } = await api.delete(`/products/${productId}/images/${imageId}`);
  return data.data.images;
}