import { Router } from 'express';
import * as controller from '../controllers/admin.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { ROLES } from '../config/constants.js';
import { auditLogQuerySchema } from '../validators/admin.validators.js';

const router = Router();

router.use(authenticate);
router.use(requireRole(ROLES.ADMIN));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/audit-logs', validate({ query: auditLogQuerySchema }), controller.listAuditLogs);

export default router;