import { sendSuccess } from '../utils/apiResponse.js';
import * as orderService from '../services/order.service.js';
import { notifyOrder } from '../services/notifyEvents.js';

const idOf = (req) => req.validated.params.id;
const respond = (res, order, status = 200) => sendSuccess(res, { order }, status);

/** Tells the other party, then answers. */
async function respondAndNotify(req, res, order, type, status = 200) {
  await notifyOrder(req.user, order, type);
  return respond(res, order, status);
}

export async function create(req, res) {
  const order = await orderService.createOrder(req.user, req.validated.body);
  return respondAndNotify(req, res, order, 'order_requested', 201);
}

export async function list(req, res) {
  return sendSuccess(res, await orderService.listOrders(req.user, req.validated.query));
}

export async function get(req, res) {
  return respond(res, await orderService.getOrder(req.user, idOf(req)));
}

export async function accept(req, res) {
  return respondAndNotify(req, res, await orderService.acceptOrder(req.user, idOf(req)), 'order_updated');
}

export async function reject(req, res) {
  return respondAndNotify(req, res, await orderService.rejectOrder(req.user, idOf(req), req.validated.body), 'order_updated');
}

export async function counterOffer(req, res) {
  return respondAndNotify(req, res, await orderService.counterOffer(req.user, idOf(req), req.validated.body), 'order_updated');
}

export async function prepare(req, res) {
  return respondAndNotify(req, res, await orderService.prepareOrder(req.user, idOf(req)), 'order_updated');
}

export async function dispatch(req, res) {
  const result = await orderService.dispatchOrder(req.user, idOf(req));
  await notifyOrder(req.user, result.order, 'order_updated');
  return sendSuccess(res, result);
}

export async function reissueToken(req, res) {
  return sendSuccess(res, await orderService.reissueDeliveryToken(req.user, idOf(req), { req }));
}

export async function confirmDelivery(req, res) {
  const { token } = req.validated.body;
  const order = await orderService.confirmDelivery(req.user, idOf(req), token, { req });
  return respondAndNotify(req, res, order, 'order_updated');
}

export async function cancel(req, res) {
  const order = await orderService.cancelOrder(req.user, idOf(req), req.validated.body, { req });
  return respondAndNotify(req, res, order, 'order_updated');
}