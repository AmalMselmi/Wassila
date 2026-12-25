import { sendSuccess } from '../utils/apiResponse.js';
import * as batchService from '../services/batch.service.js';

const idOf = (req) => req.validated.params.id;

export async function publicTrace(req, res) {
  return sendSuccess(res, { trace: await batchService.getPublicTrace(req.validated.params.code) });
}

export async function list(req, res) {
  return sendSuccess(res, await batchService.listMyBatches(req.user, req.validated.query));
}

export async function create(req, res) {
  return sendSuccess(res, { batch: await batchService.createBatch(req.user, req.validated.body) }, 201);
}

export async function get(req, res) {
  return sendSuccess(res, { batch: await batchService.getMyBatch(req.user, idOf(req)) });
}

export async function update(req, res) {
  return sendSuccess(res, { batch: await batchService.updateBatch(req.user, idOf(req), req.validated.body) });
}

export async function addEvent(req, res) {
  return sendSuccess(res, { batch: await batchService.addEvent(req.user, idOf(req), req.validated.body) }, 201);
}