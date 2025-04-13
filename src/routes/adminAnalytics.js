import express from 'express';

import { authenticateToken, requireRole } from '../utils/authMiddleware.js';
import {
  getOrderStatistics,
  getSalesStatistics,
  getProductStatistics,
  getDashboardStatistics,
} from '../controllers/adminAnalyticsController.js';
import { ROLES } from '../constants/constant.js';

const router = express.Router();

// Admin dashboard statistics routes
router.get('/orders/stats', authenticateToken, requireRole(ROLES.ADMIN), getOrderStatistics);
router.get('/sales/stats', authenticateToken, requireRole(ROLES.ADMIN), getSalesStatistics);
router.get('/products/stats', authenticateToken, requireRole(ROLES.ADMIN), getProductStatistics);
router.get('/dashboard', authenticateToken, requireRole(ROLES.ADMIN), getDashboardStatistics);

export default router;
