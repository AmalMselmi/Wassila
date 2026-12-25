import { Router } from 'express';
import * as controller from '../controllers/batch.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { lookupLimiter } from '../middleware/rateLimiters.js';
import { ROLES } from '../config/constants.js';
import { idParamsSchema } from '../validators/common.validators.js';
import {
  codeParamsSchema,
  createBatchSchema,
  createEventSchema,
  listBatchesQuerySchema,
  updateBatchSchema,
} from '../validators/batch.validators.js';

const router = Router();

// Public: what the producer declared, for anyone who scans the QR code.
router.get('/public/:code', lookupLimiter, validate({ params: codeParamsSchema }), controller.publicTrace);

router.use(authenticate, requireRole(ROLES.MEMBER, ROLES.TRANSPORTER));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const byId = { params: idParamsSchema };

router.get('/', validate({ query: listBatchesQuerySchema }), controller.list);
router.post('/', validate({ body: createBatchSchema }), controller.create);
router.get('/:id', validate(byId), controller.get);
router.patch('/:id', validate({ ...byId, body: updateBatchSchema }), controller.update);
router.post('/:id/events', validate({ ...byId, body: createEventSchema }), controller.addEvent);

export default router;