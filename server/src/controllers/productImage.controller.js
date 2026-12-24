import { sendSuccess } from '../utils/apiResponse.js';
import * as productImageService from '../services/productImage.service.js';

export async function upload(req, res) {
  const result = await productImageService.addImage(req.user, req.validated.params.id, req.file);
  return sendSuccess(res, result, 201);
}

export async function remove(req, res) {
  const { id, imageId } = req.validated.params;
  return sendSuccess(res, await productImageService.removeImage(req.user, id, imageId));
}