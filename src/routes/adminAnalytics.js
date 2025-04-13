import express from 'express';
import { isAuth, isAdmin } from '../middlewares/authMiddleware.js';
import {
  getOrderStatistics,
  getSalesStatistics,
  getProductStatistics,
  getDashboardStatistics,
} from '../controllers/adminAnalyticsController.js';

const router = express.Router();

// Admin dashboard statistics routes
router.get('/orders/stats', isAuth, isAdmin, getOrderStatistics);
router.get('/sales/stats', isAuth, isAdmin, getSalesStatistics);
router.get('/products/stats', isAuth, isAdmin, getProductStatistics);
router.get('/dashboard', isAuth, isAdmin, getDashboardStatistics);

export default router;
