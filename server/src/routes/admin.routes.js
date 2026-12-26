import { Router } from 'express';
import * as controller from '../controllers/admin.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { ROLES } from '../config/constants.js';
import { auditLogQuerySchema } from '../validators/admin.validators.js';
import * as resourceController from '../controllers/resource.controller.js';
import * as verificationController from '../controllers/verification.controller.js';
import { idParamsSchema } from '../validators/common.validators.js';
import { adminResourcesQuerySchema, rejectSchema } from '../validators/resource.validators.js';
import { adminVerificationsQuerySchema, verificationFileParamsSchema } from '../validators/verification.validators.js';

const router = Router();

router.use(authenticate);
router.use(requireRole(ROLES.ADMIN));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/audit-logs', validate({ query: auditLogQuerySchema }), controller.listAuditLogs);

const byId = { params: idParamsSchema };

// Resource moderation
router.get('/resources', validate({ query: adminResourcesQuerySchema }), resourceController.adminList);
router.post('/resources/:id/approve', validate(byId), resourceController.adminApprove);
router.post('/resources/:id/reject', validate({ ...byId, body: rejectSchema }), resourceController.adminReject);

// Identity verification review (files are encrypted, viewed one at a time, and deleted on decision)
router.get('/verifications', validate({ query: adminVerificationsQuerySchema }), verificationController.adminList);
router.get('/verifications/:id/files/:index', validate({ params: verificationFileParamsSchema }), verificationController.adminFile);
router.post('/verifications/:id/approve', validate(byId), verificationController.adminApprove);
router.post('/verifications/:id/reject', validate({ ...byId, body: rejectSchema }), verificationController.adminReject);

export default router;