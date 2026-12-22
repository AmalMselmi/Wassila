import { Router } from 'express';
import * as controller from '../controllers/order.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { ROLES } from '../config/constants.js';
import { idParamsSchema } from '../validators/common.validators.js';
import {
  createOrderSchema,
  reasonSchema,
  counterOfferSchema,
  confirmDeliverySchema,
  listOrdersQuerySchema,
} from '../validators/order.validators.js';

const router = Router();

// Administrators moderate the marketplace (Part 5.12) but do not trade.
router.use(authenticate, requireRole(ROLES.MEMBER, ROLES.TRANSPORTER));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const byId = { params: idParamsSchema };

router.post('/', validate({ body: createOrderSchema }), controller.create);
router.get('/', validate({ query: listOrdersQuerySchema }), controller.list);
router.get('/:id', validate(byId), controller.get);

router.post('/:id/accept', validate(byId), controller.accept);
router.post('/:id/reject', validate({ ...byId, body: reasonSchema }), controller.reject);
router.post('/:id/counter-offer', validate({ ...byId, body: counterOfferSchema }), controller.counterOffer);
router.post('/:id/prepare', validate(byId), controller.prepare);
router.post('/:id/dispatch', validate(byId), controller.dispatch);
router.post('/:id/delivery-token', validate(byId), controller.reissueToken);
router.post('/:id/confirm-delivery', validate({ ...byId, body: confirmDeliverySchema }), controller.confirmDelivery);
router.post('/:id/cancel', validate({ ...byId, body: reasonSchema }), controller.cancel);

export default router;