import { Router } from 'express';
import * as controller from '../controllers/trip.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { ROLES } from '../config/constants.js';
import { idParamsSchema } from '../validators/common.validators.js';
import { reasonSchema } from '../validators/order.validators.js';
import {
  createRequestSchema,
  createTripSchema,
  listTripsQuerySchema,
  updateTripSchema,
} from '../validators/trip.validators.js';

const router = Router();

router.use(authenticate, requireRole(ROLES.MEMBER, ROLES.TRANSPORTER));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const byId = { params: idParamsSchema };
// Only transporters publish and manage trips. Members can browse and request.
const transporterOnly = requireRole(ROLES.TRANSPORTER);

router.get('/', validate({ query: listTripsQuerySchema }), controller.list);
router.post('/', transporterOnly, validate({ body: createTripSchema }), controller.create);
router.get('/:id', validate(byId), controller.get);
router.patch('/:id', transporterOnly, validate({ ...byId, body: updateTripSchema }), controller.update);
router.post('/:id/start', transporterOnly, validate(byId), controller.start);
router.post('/:id/complete', transporterOnly, validate(byId), controller.complete);
router.post('/:id/cancel', transporterOnly, validate({ ...byId, body: reasonSchema }), controller.cancel);
router.post('/:id/requests', validate({ ...byId, body: createRequestSchema }), controller.createRequest);

export default router;