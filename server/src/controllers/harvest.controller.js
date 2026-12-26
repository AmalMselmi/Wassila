import { sendSuccess } from '../utils/apiResponse.js';
import * as harvestService from '../services/harvest.service.js';
import { notifyHarvestJoined } from '../services/notifyEvents.js';

const respond = (res, harvest, status = 200) => sendSuccess(res, { harvest }, status);
const idOf = (req) => req.validated.params.id;

export async function list(req, res) {
  return sendSuccess(res, await harvestService.listHarvests(req.user, req.validated.query));
}

export async function create(req, res) {
  return respond(res, await harvestService.createHarvest(req.user, req.validated.body), 201);
}

export async function get(req, res) {
  return respond(res, await harvestService.getHarvest(req.user, idOf(req)));
}

export async function update(req, res) {
  return respond(res, await harvestService.updateHarvest(req.user, idOf(req), req.validated.body));
}

export async function join(req, res) {
  const harvest = await harvestService.joinHarvest(req.user, idOf(req));
  await notifyHarvestJoined(req.user, harvest);
  return respond(res, harvest);
}

export async function leave(req, res) {
  return respond(res, await harvestService.leaveHarvest(req.user, idOf(req)));
}

export async function cancel(req, res) {
  return respond(res, await harvestService.cancelHarvest(req.user, idOf(req)));
}

export async function complete(req, res) {
  return respond(res, await harvestService.completeHarvest(req.user, idOf(req)));
}