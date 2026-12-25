import { sendSuccess } from '../utils/apiResponse.js';
import * as safetyService from '../services/safety.service.js';

const idOf = (req) => req.validated.params.id;

export async function viewShare(req, res) {
  return sendSuccess(res, { share: await safetyService.viewShare(req.validated.params.token) });
}

export async function listContacts(req, res) {
  return sendSuccess(res, { contacts: await safetyService.listContacts(req.user) });
}

export async function addContact(req, res) {
  return sendSuccess(res, { contact: await safetyService.addContact(req.user, req.validated.body) }, 201);
}

export async function removeContact(req, res) {
  await safetyService.removeContact(req.user, idOf(req));
  return res.status(204).end();
}

export async function createShare(req, res) {
  return sendSuccess(res, await safetyService.createShare(req.user, req.validated.body, { req }), 201);
}

export async function listShares(req, res) {
  return sendSuccess(res, { shares: await safetyService.listShares(req.user) });
}

export async function updateLocation(req, res) {
  await safetyService.updateLocation(req.user, idOf(req), req.validated.body);
  return res.status(204).end();
}

export async function revokeShare(req, res) {
  await safetyService.revokeShare(req.user, idOf(req));
  return res.status(204).end();
}

export async function triggerSos(req, res) {
  return sendSuccess(res, { alert: await safetyService.triggerSos(req.user, req.validated.body, { req }) }, 201);
}

export async function listSos(req, res) {
  return sendSuccess(res, { alerts: await safetyService.listMySos(req.user) });
}

export async function cancelSos(req, res) {
  return sendSuccess(res, { alert: await safetyService.cancelSos(req.user, idOf(req)) });
}

export async function createReport(req, res) {
  return sendSuccess(res, { report: await safetyService.createReport(req.user, req.validated.body, { req }) }, 201);
}