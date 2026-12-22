import { Router } from 'express';
import healthRoutes from './health.routes.js';
import authRoutes from './auth.routes.js';
import usersRoutes from './users.routes.js';
import adminRoutes from './admin.routes.js';
import productsRoutes from './products.routes.js';
import ordersRoutes from './orders.routes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/admin', adminRoutes);
router.use('/products', productsRoutes);
router.use('/orders', ordersRoutes);

export default router;