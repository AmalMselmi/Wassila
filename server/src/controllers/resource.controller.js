import { sendSuccess } from '../utils/apiResponse.js';
import * as resources from '../services/resource.service.js';

const idOf = (req) => req.validated.params.id;
const noStore = (res) => res.set('Cache-Control', 'private, no-store');

export const listApproved = async (req, res) => sendSuccess(res, await resources.listApproved(req.user, req.validated.query));
export const listMine = async (req, res) => sendSuccess(res, await resources.listMine(req.user, req.validated.query));
export const get = async (req, res) => sendSuccess(res, { resource: await resources.getResource(req.user, idOf(req)) });
export const create = async (req, res) =>
  sendSuccess(res, { resource: await resources.createResource(req.user, req.validated.body, req.file) }, 201);
export const archive = async (req, res) => {
  await resources.archiveResource(req.user, idOf(req));
  return res.status(204).end();
};

/** The file goes through the API: authorised, as an attachment, with a fixed type and no sniffing. */
export async function download(req, res, next) {
  const { filePath, mimeType, filename } = await resources.getDownload(req.user, idOf(req));
  noStore(res);
  res.set({
    'Content-Type': mimeType,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'X-Content-Type-Options': 'nosniff',
  });
  res.sendFile(filePath, { dotfiles: 'deny' }, (error) => {
    if (error) next(error);
  });
}

export const adminList = async (req, res) => sendSuccess(res, await resources.listForReview(req.user, req.validated.query));
export const adminApprove = async (req, res) =>
  sendSuccess(res, { resource: await resources.approveResource(req.user, idOf(req), { req }) });
export const adminReject = async (req, res) =>
  sendSuccess(res, { resource: await resources.rejectResource(req.user, idOf(req), req.validated.body, { req }) });