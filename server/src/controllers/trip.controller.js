import { sendSuccess } from '../utils/apiResponse.js';
import * as tripService from '../services/trip.service.js';
import * as requestService from '../services/tripRequest.service.js';

const respond = (res, trip, status = 200) => sendSuccess(res, { trip }, status);
const idOf = (req) => req.validated.params.id;

export async function list(req, res) {
  return sendSuccess(res, await tripService.listTrips(req.user, req.validated.query));
}

export async function create(req, res) {
  return respond(res, await tripService.createTrip(req.user, req.validated.body), 201);
}

export async function get(req, res) {
  return respond(res, await tripService.getTrip(req.user, idOf(req)));
}

export async function update(req, res) {
  return respond(res, await tripService.updateTrip(req.user, idOf(req), req.validated.body));
}

export async function start(req, res) {
  return respond(res, await tripService.startTrip(req.user, idOf(req)));
}

export async function complete(req, res) {
  return respond(res, await tripService.completeTrip(req.user, idOf(req)));
}

export async function cancel(req, res) {
  return respond(res, await tripService.cancelTrip(req.user, idOf(req), req.validated.body, { req }));
}

export async function createRequest(req, res) {
  const request = await requestService.createRequest(req.user, idOf(req), req.validated.body);
  return sendSuccess(res, { request }, 201);
}