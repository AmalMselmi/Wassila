import { sendSuccess } from '../utils/apiResponse.js';
import * as orderService from '../services/order.service.js';

const respond = (res, order, status = 200) => sendSuccess(res, { order }, status);
const idOf = (req) => req.validated.params.id;

export async function create(req, res) {
  return respond(res, await orderService.createOrder(req.user, req.validated.body), 201);
}

export async function list(req, res) {
  return sendSuccess(res, await orderService.listOrders(req.user, req.validated.query));
}

export async function get(req, res) {
  return respond(res, await orderService.getOrder(req.user, idOf(req)));
}

export async function accept(req, res) {
  return respond(res, await orderService.acceptOrder(req.user, idOf(req)));
}

export async function reject(req, res) {
  return respond(res, await orderService.rejectOrder(req.user, idOf(req), req.validated.body));
}

export async function counterOffer(req, res) {
  return respond(res, await orderService.counterOffer(req.user, idOf(req), req.validated.body));
}

export async function prepare(req, res) {
  return respond(res, await orderService.prepareOrder(req.user, idOf(req)));
}

export async function dispatch(req, res) {
  return sendSuccess(res, await orderService.dispatchOrder(req.user, idOf(req)));
}

export async function reissueToken(req, res) {
  return sendSuccess(res, await orderService.reissueDeliveryToken(req.user, idOf(req), { req }));
}

export async function confirmDelivery(req, res) {
  const { token } = req.validated.body;
  return respond(res, await orderService.confirmDelivery(req.user, idOf(req), token, { req }));
}

export async function cancel(req, res) {
  return respond(res, await orderService.cancelOrder(req.user, idOf(req), req.validated.body, { req }));
}