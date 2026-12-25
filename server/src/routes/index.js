import { Router } from 'express';
import healthRoutes from './health.routes.js';
import authRoutes from './auth.routes.js';
import usersRoutes from './users.routes.js';
import adminRoutes from './admin.routes.js';
import productImagesRoutes from './productImages.routes.js';
import productsRoutes from './products.routes.js';
import ordersRoutes from './orders.routes.js';
import demandsRoutes from './demands.routes.js';
import batchesRoutes from './batches.routes.js';
import harvestsRoutes from './harvests.routes.js';
import tripsRoutes from './trips.routes.js';
import tripRequestsRoutes from './tripRequests.routes.js';
import safetyRoutes from './safety.routes.js';
import communityRoutes from './community.routes.js';
import uploadsRoutes from './uploads.routes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/admin', adminRoutes);
router.use('/products', productImagesRoutes);
router.use('/products', productsRoutes);
router.use('/orders', ordersRoutes);
router.use('/demands', demandsRoutes);
router.use('/batches', batchesRoutes);
router.use('/harvests', harvestsRoutes);
router.use('/trips', tripsRoutes);
router.use('/trip-requests', tripRequestsRoutes);
router.use('/safety', safetyRoutes);
router.use('/community', communityRoutes);
router.use('/uploads', uploadsRoutes);

export default router;