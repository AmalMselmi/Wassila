import { sendSuccess } from '../utils/apiResponse.js';
import * as productService from '../services/product.service.js';

export async function list(req, res) {
  return sendSuccess(res, await productService.listProducts(req.validated.query));
}

export async function listMine(req, res) {
  return sendSuccess(res, await productService.listMyProducts(req.user, req.validated.query));
}

export async function get(req, res) {
  const product = await productService.getPublicProduct(req.validated.params.id);
  return sendSuccess(res, { product });
}

export async function create(req, res) {
  const product = await productService.createProduct(req.user, req.validated.body);
  return sendSuccess(res, { product }, 201);
}

export async function update(req, res) {
  const product = await productService.updateProduct(req.user, req.validated.params.id, req.validated.body);
  return sendSuccess(res, { product });
}

export async function remove(req, res) {
  await productService.removeProduct(req.user, req.validated.params.id);
  return res.status(204).end();
}

export async function getMine(req, res) {
  const product = await productService.getMyProduct(req.user, req.validated.params.id);
  return sendSuccess(res, { product });
}