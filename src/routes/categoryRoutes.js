import express from 'express';
import { authenticateToken, requireRole } from '../utils/authMiddleware.js';
import {
  getAllCategories,
  getAllCategoriesWithDeleted, // New endpoint
  getCategoryDetails,
  getSubcategoryDetails,
  getSubSubcategories,
  getSubSubcategoryDetails,
  createMainCategory,
  createSubCategory,
  createSubSubCategory,
  updateCategory,
  deleteCategory,
  forceDeleteCategory, // New endpoint
  restoreCategory, // New endpoint
  getCategoryImage,
} from '../controllers/categoryController.js';
import { categorySchema } from '../validations/index.js';
import { ROLES } from '../constants/constant.js';
import { validateRequest } from '../middlewares/authValidate.js';
import { uploadCategoryImage } from '../middlewares/authValidate.js';

const router = express.Router();

// Public routes
router.get('/categories', getAllCategories);
router.get('/categories/:id', getCategoryDetails);
router.get('/categories/subcategory/:subcategoryId', getSubcategoryDetails);
router.get('/categories/subcategory/:subcategoryId/subsubcategories', getSubSubcategories);
router.get('/categories/subsubcategory/:subSubcategoryId', getSubSubcategoryDetails);
router.get('/categories/images/:id', getCategoryImage);

// Admin routes
router.post(
  '/admin/categories',
  authenticateToken,
  requireRole(ROLES.ADMIN),
  uploadCategoryImage,
  validateRequest(categorySchema),
  createMainCategory,
);
router.post(
  '/admin/categories/:categoryId/sub',
  authenticateToken,
  requireRole(ROLES.ADMIN),
  uploadCategoryImage,
  validateRequest(categorySchema),
  createSubCategory,
);
router.post(
  '/admin/categories/:subCategoryId/subsub',
  authenticateToken,
  requireRole(ROLES.ADMIN),
  uploadCategoryImage,
  validateRequest(categorySchema),
  createSubSubCategory,
);
router.patch(
  '/admin/categories/:id',
  authenticateToken,
  requireRole(ROLES.ADMIN),
  uploadCategoryImage,
  validateRequest(categorySchema),
  updateCategory,
);
router.delete('/admin/categories/:id', authenticateToken, requireRole(ROLES.ADMIN), deleteCategory);

// New admin routes for soft delete management
router.delete(
  '/admin/categories/:id/force',
  authenticateToken,
  requireRole(ROLES.ADMIN),
  forceDeleteCategory,
);
router.patch(
  '/admin/categories/:id/restore',
  authenticateToken,
  requireRole(ROLES.ADMIN),
  restoreCategory,
);
router.get(
  '/admin/categories/with-deleted',
  authenticateToken,
  requireRole(ROLES.ADMIN),
  getAllCategoriesWithDeleted,
);

export default router;
