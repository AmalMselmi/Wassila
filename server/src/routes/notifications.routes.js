import { Router } from 'express';
import * as controller from '../controllers/notification.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { idParamsSchema } from '../validators/common.validators.js';
import { listNotificationsQuerySchema } from '../validators/notification.validators.js';

const router = Router();

// Every signed-in role has its own notifications, and only its own.
router.use(authenticate);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/', validate({ query: listNotificationsQuerySchema }), controller.list);
router.get('/unread-count', controller.unreadCount);
router.post('/read-all', controller.readAll);
router.post('/:id/read', validate({ params: idParamsSchema }), controller.read);

export default router;