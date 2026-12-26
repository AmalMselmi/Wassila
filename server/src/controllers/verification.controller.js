import { sendSuccess } from '../utils/apiResponse.js';
import * as verification from '../services/verification.service.js';

const idOf = (req) => req.validated.params.id;

export const mine = async (req, res) => sendSuccess(res, await verification.myStatus(req.user));
export const submit = async (req, res) =>
  sendSuccess(res, { request: await verification.submitVerification(req.user, req.validated.body, req.files, { req }) }, 201);

export const adminList = async (req, res) => sendSuccess(res, await verification.listForReview(req.user, req.validated.query));

export async function adminFile(req, res) {
  const { id, index } = req.validated.params;
  const { buffer, mimeType } = await verification.readFile(req.user, id, index, { req });
  res.set({
    'Content-Type': mimeType,
    'Content-Disposition': 'inline',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  return res.send(buffer);
}

export const adminApprove = async (req, res) =>
  sendSuccess(res, { result: await verification.approveVerification(req.user, idOf(req), { req }) });
export const adminReject = async (req, res) =>
  sendSuccess(res, { result: await verification.rejectVerification(req.user, idOf(req), req.validated.body, { req }) });