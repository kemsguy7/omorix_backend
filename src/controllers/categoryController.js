import { Category, ProductCategory, Product } from '../models/index.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS_CODES, ERROR_MESSAGES } from '../constants/constant.js';
import { Op } from 'sequelize';
import slugify from 'slugify';

// Cache for category hierarchy to avoid repeated database queries
const categoryCache = new Map();
const CACHE_TTL = 10 * 60 * 1000; // 10 minutes in milliseconds

// Helper function to transform category data for API responses
const transformCategoryData = (category, req) => {
  if (!category) return null;

  const categoryJSON = category.toJSON ? category.toJSON() : { ...category };

  // Determine protocol: prefer X-Forwarded-Proto header, fall back to req.protocol
  const protocol = req.headers['x-forwarded-proto'] || req.protocol;
  const host = req.get('host');
  const baseUrl = `${protocol}://${host}`;

  // Add image URL if image exists
  if (categoryJSON.image) {
    categoryJSON.imageUrl = `${baseUrl}/api/categories/images/${categoryJSON.id}`;
    // Remove the large base64 string from response
    delete categoryJSON.image;
  }

  // Transform subcategories recursively if they exist
  if (categoryJSON.subcategories && categoryJSON.subcategories.length > 0) {
    categoryJSON.subcategories = categoryJSON.subcategories.map((subcat) =>
      transformCategoryData(subcat, req),
    );
  }

  return categoryJSON;
};

// Helper function to get cached category data or fetch it
const getCachedCategoryHierarchy = async (activeOnly = true) => {
  const cacheKey = `hierarchy_${activeOnly}`;
  const cached = categoryCache.get(cacheKey);
  
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }
  
  // Cache miss - fetch from database
  const where = { parentId: null };
  if (activeOnly) {
    where.isActive = true;
  }
  
  // Get main categories (where parentId is null)
  const mainCategories = await Category.findAll({
    where,
    order: [['displayOrder', 'ASC']],
    paranoid: false,
  });

  // For each main category, fetch its complete hierarchy
  const categoriesWithHierarchy = await Promise.all(
    mainCategories.map(async (mainCategory) => {
      const categoryWithSubcategories = await Category.findByPk(mainCategory.id, {
        include: [
          {
            model: Category,
            as: 'subcategories',
            paranoid: false,
            where: activeOnly ? { isActive: true } : {},
            include: [
              {
                model: Category,
                as: 'subcategories',
                paranoid: false,
                where: activeOnly ? { isActive: true } : {},
              },
            ],
          },
        ],
        paranoid: false,
      });

      return categoryWithSubcategories;
    }),
  );
  
  // Cache the result
  categoryCache.set(cacheKey, {
    data: categoriesWithHierarchy,
    timestamp: Date.now()
  });
  
  return categoriesWithHierarchy;
};

// Optimized getAllCategories using caching
export const getAllCategories = async (req, res, next) => {
  try {
    // Get cached or fresh category hierarchy
    const categoriesWithHierarchy = await getCachedCategoryHierarchy(true);

    // Transform categories to include image URLs
    const transformedCategories = categoriesWithHierarchy.map((category) =>
      transformCategoryData(category, req),
    );

    return ApiResponse.success(res, 'Categories retrieved', transformedCategories);
  } catch (error) {
    next(error);
  }
};

// Optimized getCategoryDetails using optimized queries
export const getCategoryDetails = async (req, res, next) => {
  try {
    // Check if category exists with a lightweight query first
    const categoryExists = await Category.findByPk(req.params.id, {
      attributes: ['id'],
      paranoid: false
    });
    
    if (!categoryExists) {
      return ApiResponse.error(res, ERROR_MESSAGES.CATEGORY_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }
    
    // Now get the full category with its relations
    const category = await Category.findByPk(req.params.id, {
      include: [
        {
          model: Category,
          as: 'subcategories',
          paranoid: false,
          include: [
            {
              model: Category,
              as: 'subcategories',
              paranoid: false,
            },
          ],
        },
        {
          model: Product,
          as: 'products',
          through: { attributes: [] },
          paranoid: false,
          // Limit to just a few products for the category view
          limit: 6,
          attributes: ['id', 'name', 'slug', 'price', 'discountPercentage']
        },
      ],
      paranoid: false,
    });

    // Transform category to include image URL
    const transformedCategory = transformCategoryData(category, req);

    return ApiResponse.success(res, 'Category details', transformedCategory);
  } catch (error) {
    next(error);
  }
};

// Optimized getSubcategoryDetails with more efficient queries
export const getSubcategoryDetails = async (req, res, next) => {
  try {
    const { subcategoryId } = req.params;

    // First check if subcategory exists with minimal query
    const subcategoryExists = await Category.findOne({
      where: {
        id: subcategoryId,
        parentId: { [Op.not]: null } // Ensure this is a subcategory
      },
      attributes: ['id', 'parentId'],
      paranoid: false
    });
    
    if (!subcategoryExists) {
      return ApiResponse.error(res, 'Subcategory not found', HTTP_STATUS_CODES.NOT_FOUND);
    }

    // Now get the full subcategory with relations
    const subcategory = await Category.findOne({
      where: { id: subcategoryId },
      include: [
        {
          model: Category,
          as: 'subcategories',
          paranoid: false,
        },
        {
          model: Product,
          as: 'products',
          through: { attributes: [] },
          paranoid: false,
          // Limit products for performance
          limit: 6,
          attributes: ['id', 'name', 'slug', 'price', 'discountPercentage']
        },
      ],
      paranoid: false,
    });

    // Transform subcategory to include image URL
    const transformedSubcategory = transformCategoryData(subcategory, req);

    return ApiResponse.success(res, 'Subcategory details', transformedSubcategory);
  } catch (error) {
    next(error);
  }
};

// Optimized getSubSubcategories with better error handling
export const getSubSubcategories = async (req, res, next) => {
  try {
    const { subcategoryId } = req.params;

    // First verify this is a valid subcategory with a minimal query
    const subcategory = await Category.findByPk(subcategoryId, {
      attributes: ['id', 'parentId'],
      paranoid: false
    });

    if (!subcategory || subcategory.parentId === null) {
      return ApiResponse.error(res, 'Invalid subcategory ID', HTTP_STATUS_CODES.NOT_FOUND);
    }

    // Get all subsubcategories under this subcategory
    const subSubcategories = await Category.findAll({
      where: {
        parentId: subcategoryId,
        isActive: true,
      },
      order: [['displayOrder', 'ASC']],
      paranoid: false,
      // Only select fields we need for better performance
      attributes: ['id', 'name', 'slug', 'description', 'image', 'isActive', 'displayOrder', 'parentId']
    });

    // Transform subsubcategories to include image URLs
    const transformedSubSubcategories = subSubcategories.map((category) =>
      transformCategoryData(category, req),
    );

    return ApiResponse.success(res, 'Sub-subcategories retrieved', transformedSubSubcategories);
  } catch (error) {
    next(error);
  }
};

// Optimized getSubSubcategoryDetails
export const getSubSubcategoryDetails = async (req, res, next) => {
  try {
    const { subSubcategoryId } = req.params;

    // Check if sub-subcategory exists with minimal query
    const subSubExists = await Category.findByPk(subSubcategoryId, {
      attributes: ['id', 'parentId'],
      paranoid: false
    });
    
    if (!subSubExists) {
      return ApiResponse.error(res, 'Sub-subcategory not found', HTTP_STATUS_CODES.NOT_FOUND);
    }

    // Get the full sub-subcategory with relations
    const subSubcategory = await Category.findByPk(subSubcategoryId, {
      include: [
        {
          model: Product,
          as: 'products',
          through: { attributes: [] },
          paranoid: false,
          // Limit products for better performance
          limit: 6,
          attributes: ['id', 'name', 'slug', 'price', 'discountPercentage']
        },
      ],
      paranoid: false,
    });

    // Verify this is actually a sub-subcategory by checking its parent's parent
    const parent = await Category.findByPk(subSubcategory.parentId, {
      attributes: ['id', 'parentId'],
      paranoid: false
    });
    
    if (!parent || parent.parentId === null) {
      return ApiResponse.error(res, 'Not a valid sub-subcategory', HTTP_STATUS_CODES.BAD_REQUEST);
    }

    // Transform sub-subcategory to include image URL
    const transformedSubSubcategory = transformCategoryData(subSubcategory, req);

    return ApiResponse.success(res, 'Sub-subcategory details', transformedSubSubcategory);
  } catch (error) {
    next(error);
  }
};

// Optimized getCategoryImage with efficient caching headers
export const getCategoryImage = async (req, res, next) => {
  try {
    const { id } = req.params;
    const category = await Category.findByPk(id, {
      attributes: ['id', 'image'], // Only get necessary fields
      paranoid: false
    });

    if (!category || !category.image) {
      return ApiResponse.error(res, 'Image not found', 404);
    }

    const imageBuffer = Buffer.from(category.image, 'base64');
    
    // Set proper cache headers
    res.set('Content-Type', 'image/jpeg'); // You might want to store and use the actual mime type
    res.set('Cache-Control', 'public, max-age=31557600'); // Cache for 1 year
    res.set('ETag', `"${Buffer.from(id).toString('base64')}"`); // Add ETag for caching
    
    return res.send(imageBuffer);
  } catch (error) {
    next(error);
  }
};

// Optimized createSubCategory
export const createSubCategory = async (req, res, next) => {
  try {
    // Check if parent exists with minimal query
    const parent = await Category.findByPk(req.params.categoryId, {
      attributes: ['id', 'parentId'],
      paranoid: false
    });
    
    if (!parent) {
      return ApiResponse.error(
        res,
        ERROR_MESSAGES.PARENT_CATEGORY_NOT_FOUND,
        HTTP_STATUS_CODES.NOT_FOUND,
      );
    }

    // Ensure that we're creating a subcategory under a main category
    if (parent.parentId !== null) {
      return ApiResponse.error(
        res,
        'Cannot create subcategory under another subcategory. Use createSubSubCategory instead.',
        HTTP_STATUS_CODES.BAD_REQUEST,
      );
    }

    const { name, description, image, isActive, displayOrder } = req.body;
    const categoryImage = req.file ? req.file.buffer.toString('base64') : image;

    // First check if a category with the same name exists under this parent
    const existingCategory = await Category.findOne({
      where: {
        name,
        parentId: parent.id,
      },
      attributes: ['id'], // Only get id field
      paranoid: false
    });

    if (existingCategory) {
      return ApiResponse.error(
        res,
        'A subcategory with this name already exists under this parent category',
        HTTP_STATUS_CODES.CONFLICT,
      );
    }

    // If no duplicate exists, proceed with creation
    const category = await Category.create({
      name,
      description,
      image: categoryImage,
      isActive: isActive !== undefined ? isActive : true,
      displayOrder: displayOrder || 0,
      parentId: parent.id,
    });

    // Clear the cache since we've modified the category structure
    categoryCache.clear();

    // Transform response to include image URL
    const transformedCategory = transformCategoryData(category, req);

    return ApiResponse.success(
      res,
      'Sub-category created',
      transformedCategory,
      HTTP_STATUS_CODES.CREATED,
    );
  } catch (error) {
    next(error);
  }
};

// Optimized createSubSubCategory
export const createSubSubCategory = async (req, res, next) => {
  try {
    // Check if parent exists with minimal query
    const parent = await Category.findByPk(req.params.subCategoryId, {
      attributes: ['id', 'parentId'],
      paranoid: false
    });
    
    if (!parent) {
      return ApiResponse.error(
        res,
        ERROR_MESSAGES.PARENT_CATEGORY_NOT_FOUND,
        HTTP_STATUS_CODES.NOT_FOUND,
      );
    }

    // Ensure we're creating a subsubcategory under a subcategory (not a main category)
    if (parent.parentId === null) {
      return ApiResponse.error(
        res,
        'Cannot create a sub-subcategory directly under a main category.',
        HTTP_STATUS_CODES.BAD_REQUEST,
      );
    }

    const { name, description, image, isActive, displayOrder } = req.body;
    const categoryImage = req.file ? req.file.buffer.toString('base64') : image;

    // First check if a category with the same name exists under this parent
    const existingCategory = await Category.findOne({
      where: {
        name,
        parentId: parent.id,
      },
      attributes: ['id'], // Only get id field
      paranoid: false
    });

    if (existingCategory) {
      return ApiResponse.error(
        res,
        'A sub-subcategory with this name already exists under this parent category',
        HTTP_STATUS_CODES.CONFLICT,
      );
    }

    const category = await Category.create({
      name,
      description,
      image: categoryImage,
      isActive: isActive !== undefined ? isActive : true,
      displayOrder: displayOrder || 0,
      parentId: parent.id,
    });

    // Clear the cache since we've modified the category structure
    categoryCache.clear();

    // Transform response to include image URL
    const transformedCategory = transformCategoryData(category, req);

    return ApiResponse.success(
      res,
      'Sub-sub-category created',
      transformedCategory,
      HTTP_STATUS_CODES.CREATED,
    );
  } catch (error) {
    next(error);
  }
};

// Optimized createMainCategory
export const createMainCategory = async (req, res, next) => {
  try {
    const { name, description, image, isActive, displayOrder } = req.body;
    const categoryImage = req.file ? req.file.buffer.toString('base64') : image;

    // Check if a main category with the same name already exists
    const existingCategory = await Category.findOne({
      where: {
        name,
        parentId: null, // Main categories have null parentId
      },
      attributes: ['id'], // Only get id field
      paranoid: false
    });

    if (existingCategory) {
      return ApiResponse.error(
        res,
        'A main category with this name already exists',
        HTTP_STATUS_CODES.CONFLICT,
      );
    }

    const category = await Category.create({
      name,
      description,
      image: categoryImage,
      isActive: isActive !== undefined ? isActive : true,
      displayOrder: displayOrder || 0,
    });

    // Clear the cache since we've modified the category structure
    categoryCache.clear();

    // Transform response to include image URL
    const transformedCategory = transformCategoryData(category, req);

    return ApiResponse.success(
      res,
      'Main category created',
      transformedCategory,
      HTTP_STATUS_CODES.CREATED,
    );
  } catch (error) {
    next(error);
  }
};

// Optimized updateCategory
export const updateCategory = async (req, res, next) => {
  try {
    // Check if category exists with minimal query
    const categoryExists = await Category.findByPk(req.params.id, {
      attributes: ['id'],
      paranoid: false
    });
    
    if (!categoryExists) {
      return ApiResponse.error(res, ERROR_MESSAGES.CATEGORY_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }
    
    // Get the full category for update
    const category = await Category.findByPk(req.params.id, {
      paranoid: false
    });

    const { name, description, image, isActive, displayOrder, parentId } = req.body;
    // We'll let the model hooks handle the slug creation/update
    let categoryImage;
    if (req.file) {
      categoryImage = req.file.buffer.toString('base64');
    } else if (image === null) {
      categoryImage = null;
    } else {
      categoryImage = image || category.image;
    }

    await category.update({
      name,
      description,
      image: categoryImage,
      isActive: isActive !== undefined ? isActive : category.isActive,
      displayOrder: displayOrder || category.displayOrder,
      parentId,
    });

    // Clear the cache since we've modified a category
    categoryCache.clear();

    // Transform response to include image URL
    const transformedCategory = transformCategoryData(category, req);

    return ApiResponse.success(res, 'Category updated', transformedCategory);
  } catch (error) {
    next(error);
  }
};

// Optimized getAllCategoriesWithDeleted using shared caching mechanism
export const getAllCategoriesWithDeleted = async (req, res, next) => {
  try {
    // Get cached or fresh category hierarchy including deleted ones
    const categoriesWithHierarchy = await getCachedCategoryHierarchy(false);

    // Transform categories to include image URLs
    const transformedCategories = categoriesWithHierarchy.map((category) =>
      transformCategoryData(category, req),
    );

    return ApiResponse.success(
      res,
      'Categories retrieved (including deleted)',
      transformedCategories,
    );
  } catch (error) {
    next(error);
  }
};

// Optimized forceDeleteCategory
export const forceDeleteCategory = async (req, res, next) => {
  try {
    const { id } = req.params;

    // Find category including soft-deleted ones with minimal query
    const category = await Category.findOne({
      where: { id },
      attributes: ['id'],
      paranoid: false,
    });

    if (!category) {
      return ApiResponse.error(res, ERROR_MESSAGES.CATEGORY_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }

    // Use count queries which are more efficient for checking existence
    const [hasProducts, hasSubcategories] = await Promise.all([
      // Check for associated products (including soft-deleted associations)
      ProductCategory.count({
        where: { categoryId: id },
        paranoid: false,
      }),
      
      // Check for subcategories (including soft-deleted ones)
      Category.count({
        where: { parentId: id },
        paranoid: false,
      })
    ]);

    if (hasProducts > 0 || hasSubcategories > 0) {
      return ApiResponse.error(
        res,
        ERROR_MESSAGES.CATEGORY_CONTAINS_PRODUCTS,
        HTTP_STATUS_CODES.CONFLICT,
        {
          hasProducts: hasProducts > 0,
          hasSubcategories: hasSubcategories > 0,
        },
      );
    }

    await category.destroy({ force: true }); // Permanent deletion
    
    // Clear the cache since we've deleted a category
    categoryCache.clear();
    
    return ApiResponse.success(
      res,
      'Category permanently deleted',
      null,
      HTTP_STATUS_CODES.NO_CONTENT,
    );
  } catch (error) {
    next(error);
  }
};

// Optimized restoreCategory
export const restoreCategory = async (req, res, next) => {
  try {
    const { id } = req.params;

    const category = await Category.findOne({
      where: { id },
      paranoid: false,
    });

    if (!category) {
      return ApiResponse.error(res, ERROR_MESSAGES.CATEGORY_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }

    if (category.deletedAt === null) {
      return ApiResponse.error(res, 'Category is not deleted', HTTP_STATUS_CODES.BAD_REQUEST);
    }

    // Check if parent category exists and is not deleted
    if (category.parentId) {
      const parent = await Category.findByPk(category.parentId, {
        attributes: ['id', 'deletedAt'],
        paranoid: false
      });
      
      if (!parent || parent.deletedAt !== null) {
        return ApiResponse.error(
          res,
          'Parent category is deleted or does not exist',
          HTTP_STATUS_CODES.CONFLICT,
        );
      }
    }

    await category.restore();
    
    // Clear the cache since we've restored a category
    categoryCache.clear();

    // Transform response to include image URL
    const transformedCategory = transformCategoryData(category, req);

    return ApiResponse.success(res, 'Category restored successfully', transformedCategory);
  } catch (error) {
    next(error);
  }
};

// Optimized deleteCategory (soft delete)
export const deleteCategory = async (req, res, next) => {
  try {
    const { id } = req.params;

    // Find category (only non-deleted ones) with minimal query
    const category = await Category.findByPk(id, {
      attributes: ['id', 'deletedAt']
    });

    if (!category) {
      return ApiResponse.error(
        res,
        ERROR_MESSAGES.CATEGORY_NOT_FOUND,
        HTTP_STATUS_CODES.NOT_FOUND,
        { id },
      );
    }

    // Check if category is already soft-deleted
    if (category.deletedAt !== null) {
      return ApiResponse.error(res, 'Category is already deleted', HTTP_STATUS_CODES.CONFLICT, {
        deletedAt: category.deletedAt,
      });
    }

    // Use efficient count queries in parallel
    const [hasProducts, hasSubcategories] = await Promise.all([
      ProductCategory.count({ 
        where: { categoryId: id } 
      }),
      
      Category.count({ 
        where: { parentId: id } 
      })
    ]);

    if (hasProducts > 0 || hasSubcategories > 0) {
      return ApiResponse.error(
        res,
        ERROR_MESSAGES.CATEGORY_CONTAINS_PRODUCTS,
        HTTP_STATUS_CODES.CONFLICT,
        {
          hasProducts: hasProducts > 0,
          hasSubcategories: hasSubcategories > 0,
        },
      );
    }

    await category.destroy(); // Soft delete
    
    // Clear the cache since we've soft-deleted a category
    categoryCache.clear();
    
    return ApiResponse.success(
      res,
      'Category soft deleted successfully',
      null,
      HTTP_STATUS_CODES.NO_CONTENT,
    );
  } catch (error) {
    next(error);
  }
};