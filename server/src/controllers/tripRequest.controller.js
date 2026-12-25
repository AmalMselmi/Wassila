import { sendSuccess } from '../utils/apiResponse.js';
import * as requestService from '../services/tripRequest.service.js';

const respond = (res, request, status = 200) => sendSuccess(res, { request }, status);
const idOf = (req) => req.validated.params.id;

export async function list(req, res) {
  return sendSuccess(res, await requestService.listRequests(req.user, req.validated.query));
}

export async function get(req, res) {
  return respond(res, await requestService.getRequest(req.user, idOf(req)));
}

export async function accept(req, res) {
  return respond(res, await requestService.acceptRequest(req.user, idOf(req)));
}

export async function refuse(req, res) {
  return respond(res, await requestService.refuseRequest(req.user, idOf(req), req.validated.body));
}

export async function cancel(req, res) {
  return respond(res, await requestService.cancelRequest(req.user, idOf(req)));
}

export async function confirm(req, res) {
  return respond(res, await requestService.confirmRequest(req.user, idOf(req), { req }));
}

export async function rate(req, res) {
  const rating = await requestService.rateRequest(req.user, idOf(req), req.validated.body);
  return sendSuccess(res, { rating }, 201);
}