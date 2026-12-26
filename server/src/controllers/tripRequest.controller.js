import { sendSuccess } from '../utils/apiResponse.js';
import * as requestService from '../services/tripRequest.service.js';
import { notifyRequest } from '../services/notifyEvents.js';

const idOf = (req) => req.validated.params.id;
const respond = (res, request, status = 200) => sendSuccess(res, { request }, status);

async function respondAndNotify(req, res, request, type) {
  await notifyRequest(req.user, request, type);
  return respond(res, request);
}

export async function list(req, res) {
  return sendSuccess(res, await requestService.listRequests(req.user, req.validated.query));
}

export async function get(req, res) {
  return respond(res, await requestService.getRequest(req.user, idOf(req)));
}

export async function accept(req, res) {
  return respondAndNotify(req, res, await requestService.acceptRequest(req.user, idOf(req)), 'trip_accepted');
}

export async function refuse(req, res) {
  return respondAndNotify(req, res, await requestService.refuseRequest(req.user, idOf(req), req.validated.body), 'trip_refused');
}

export async function cancel(req, res) {
  return respondAndNotify(req, res, await requestService.cancelRequest(req.user, idOf(req)), 'trip_cancelled');
}

export async function confirm(req, res) {
  return respondAndNotify(req, res, await requestService.confirmRequest(req.user, idOf(req), { req }), 'trip_confirmed');
}

export async function rate(req, res) {
  const rating = await requestService.rateRequest(req.user, idOf(req), req.validated.body);
  return sendSuccess(res, { rating }, 201);
}