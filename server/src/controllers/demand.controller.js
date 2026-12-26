import { sendSuccess } from '../utils/apiResponse.js';
import * as demandService from '../services/demand.service.js';
import { notifyOffer, notifyOfferDecision } from '../services/notifyEvents.js';

const respond = (res, demand, status = 200) => sendSuccess(res, { demand }, status);

export async function list(req, res) {
  return sendSuccess(res, await demandService.listDemands(req.user, req.validated.query));
}

export async function create(req, res) {
  return respond(res, await demandService.createDemand(req.user, req.validated.body), 201);
}

export async function get(req, res) {
  return respond(res, await demandService.getDemand(req.user, req.validated.params.id));
}

export async function close(req, res) {
  return respond(res, await demandService.closeDemand(req.user, req.validated.params.id));
}

export async function contribute(req, res) {
  const demand = await demandService.contribute(req.user, req.validated.params.id, req.validated.body);
  await notifyOffer(req.user, demand);
  return respond(res, demand);
}

export async function accept(req, res) {
  const { id, contributionId } = req.validated.params;
  const demand = await demandService.acceptContribution(req.user, id, contributionId);
  await notifyOfferDecision(demand, contributionId, 'accepted');
  return respond(res, demand);
}

export async function reject(req, res) {
  const { id, contributionId } = req.validated.params;
  const demand = await demandService.rejectContribution(req.user, id, contributionId);
  await notifyOfferDecision(demand, contributionId, 'rejected');
  return respond(res, demand);
}

export async function withdraw(req, res) {
  const { id, contributionId } = req.validated.params;
  return respond(res, await demandService.withdrawContribution(req.user, id, contributionId));
}