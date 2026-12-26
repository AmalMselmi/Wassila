import { Router } from 'express';
import * as controller from '../controllers/resource.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { uploadDocument } from '../middleware/uploadFiles.js';
import { uploadLimiter } from '../middleware/rateLimiters.js';
import { ROLES } from '../config/constants.js';
import { idParamsSchema } from '../validators/common.validators.js';
import { createResourceSchema, listResourcesQuerySchema, myResourcesQuerySchema } from '../validators/resource.validators.js';

const router = Router();

// Every signed-in role can read the library (administrators need it to review).
router.use(authenticate);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const authors = requireRole(ROLES.MEMBER, ROLES.TRANSPORTER);
const byId = { params: idParamsSchema };

router.get('/', validate({ query: listResourcesQuerySchema }), controller.listApproved);
router.get('/mine', authors, validate({ query: myResourcesQuerySchema }), controller.listMine);
router.post('/', authors, uploadLimiter, uploadDocument, validate({ body: createResourceSchema }), controller.create);
router.get('/:id', validate(byId), controller.get);
router.get('/:id/download', validate(byId), controller.download);
router.delete('/:id', authors, validate(byId), controller.archive);

export default router;