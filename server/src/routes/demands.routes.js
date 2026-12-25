import { Router } from 'express';
import * as controller from '../controllers/demand.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { ROLES } from '../config/constants.js';
import { idParamsSchema } from '../validators/common.validators.js';
import {
  createDemandSchema,
  contributionSchema,
  listDemandsQuerySchema,
  contributionParamsSchema,
} from '../validators/demand.validators.js';

const router = Router();

router.use(authenticate, requireRole(ROLES.MEMBER, ROLES.TRANSPORTER));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const byId = { params: idParamsSchema };
const byContribution = { params: contributionParamsSchema };

router.get('/', validate({ query: listDemandsQuerySchema }), controller.list);
router.post('/', validate({ body: createDemandSchema }), controller.create);
router.get('/:id', validate(byId), controller.get);
router.post('/:id/close', validate(byId), controller.close);
router.post('/:id/contributions', validate({ ...byId, body: contributionSchema }), controller.contribute);
router.post('/:id/contributions/:contributionId/accept', validate(byContribution), controller.accept);
router.post('/:id/contributions/:contributionId/reject', validate(byContribution), controller.reject);
router.post('/:id/contributions/:contributionId/withdraw', validate(byContribution), controller.withdraw);

export default router;