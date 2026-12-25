import { Router } from 'express';
import * as controller from '../controllers/safety.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { locationLimiter, lookupLimiter, sensitiveLimiter } from '../middleware/rateLimiters.js';
import { ROLES } from '../config/constants.js';
import { idParamsSchema } from '../validators/common.validators.js';
import {
  createContactSchema,
  createShareSchema,
  reportSchema,
  sosSchema,
  updateLocationSchema,
  viewTokenParamsSchema,
} from '../validators/safety.validators.js';

const router = Router();

// Public: a trusted contact opens the link they were given. Never cached, rate-limited.
router.get(
  '/view/:token',
  lookupLimiter,
  (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  },
  validate({ params: viewTokenParamsSchema }),
  controller.viewShare
);

router.use(authenticate, requireRole(ROLES.MEMBER, ROLES.TRANSPORTER));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const byId = { params: idParamsSchema };

router.get('/contacts', controller.listContacts);
router.post('/contacts', validate({ body: createContactSchema }), controller.addContact);
router.delete('/contacts/:id', validate(byId), controller.removeContact);

router.post('/location-shares', validate({ body: createShareSchema }), controller.createShare);
router.get('/location-shares', controller.listShares);
router.put('/location-shares/:id/location', locationLimiter, validate({ ...byId, body: updateLocationSchema }), controller.updateLocation);
router.delete('/location-shares/:id', validate(byId), controller.revokeShare);

router.post('/sos', sensitiveLimiter, validate({ body: sosSchema }), controller.triggerSos);
router.get('/sos', controller.listSos);
router.post('/sos/:id/cancel', validate(byId), controller.cancelSos);

router.post('/reports', validate({ body: reportSchema }), controller.createReport);

export default router;