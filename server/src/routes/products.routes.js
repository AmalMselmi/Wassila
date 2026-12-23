import { Router } from 'express';
import * as controller from '../controllers/product.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { ROLES } from '../config/constants.js';
import { idParamsSchema } from '../validators/common.validators.js';
import {
  createProductSchema,
  updateProductSchema,
  listProductsQuerySchema,
  myProductsQuerySchema,
} from '../validators/product.validators.js';

const router = Router();

// Administrators moderate the marketplace (Part 5.12) but do not sell.
const sellersOnly = [authenticate, requireRole(ROLES.MEMBER, ROLES.TRANSPORTER)];

// Public: only active products are visible, with no private seller data.
router.get('/', validate({ query: listProductsQuerySchema }), controller.list);

router.get('/mine', ...sellersOnly, validate({ query: myProductsQuerySchema }), controller.listMine);
router.get('/mine/:id', ...sellersOnly, validate({ params: idParamsSchema }), controller.getMine);
router.get('/:id', validate({ params: idParamsSchema }), controller.get);

router.post('/', ...sellersOnly, validate({ body: createProductSchema }), controller.create);
router.patch(
  '/:id',
  ...sellersOnly,
  validate({ params: idParamsSchema, body: updateProductSchema }),
  controller.update
);
router.delete('/:id', ...sellersOnly, validate({ params: idParamsSchema }), controller.remove);

export default router;