import { sendSuccess } from '../utils/apiResponse.js';
import * as adminService from '../services/admin.service.js';

export async function listAuditLogs(req, res) {
  const result = await adminService.listAuditLogs(req.validated.query);
  return sendSuccess(res, result);
}