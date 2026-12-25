import { Router } from 'express';
import * as controller from '../controllers/harvest.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { ROLES } from '../config/constants.js';
import { idParamsSchema } from '../validators/common.validators.js';
import {
  createHarvestSchema,
  listHarvestsQuerySchema,
  updateHarvestSchema,
} from '../validators/harvest.validators.js';

const router = Router();

router.use(authenticate, requireRole(ROLES.MEMBER, ROLES.TRANSPORTER));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const byId = { params: idParamsSchema };

router.get('/', validate({ query: listHarvestsQuerySchema }), controller.list);
router.post('/', validate({ body: createHarvestSchema }), controller.create);
router.get('/:id', validate(byId), controller.get);
router.patch('/:id', validate({ ...byId, body: updateHarvestSchema }), controller.update);
router.post('/:id/join', validate(byId), controller.join);
router.post('/:id/leave', validate(byId), controller.leave);
router.post('/:id/cancel', validate(byId), controller.cancel);
router.post('/:id/complete', validate(byId), controller.complete);

export default router;