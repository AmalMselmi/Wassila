import { Router } from 'express';
import * as controller from '../controllers/tripRequest.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { ROLES } from '../config/constants.js';
import { idParamsSchema } from '../validators/common.validators.js';
import { reasonSchema } from '../validators/order.validators.js';
import { listRequestsQuerySchema, ratingSchema } from '../validators/trip.validators.js';

const router = Router();

router.use(authenticate, requireRole(ROLES.MEMBER, ROLES.TRANSPORTER));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const byId = { params: idParamsSchema };

router.get('/', validate({ query: listRequestsQuerySchema }), controller.list);
router.get('/:id', validate(byId), controller.get);
router.post('/:id/accept', validate(byId), controller.accept);
router.post('/:id/refuse', validate({ ...byId, body: reasonSchema }), controller.refuse);
router.post('/:id/cancel', validate(byId), controller.cancel);
router.post('/:id/confirm', validate(byId), controller.confirm);
router.post('/:id/rating', validate({ ...byId, body: ratingSchema }), controller.rate);

export default router;