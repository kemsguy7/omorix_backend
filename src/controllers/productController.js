import {
  Product,
  ProductCategory,
  Category,
  ProductVariant,
  ProductImage,
  OrderItem,
  Wishlist,
  CartItem
} from '../models/index.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS_CODES, ERROR_MESSAGES, PRODUCT_STATUS } from '../constants/constant.js';
import slugify from 'slugify';
import sequelize from '../config/database.js';
import { v4 as uuidv4 } from 'uuid';
import { Op } from 'sequelize';

// Improved helper function with caching mechanism for review statistics
const productStatsCache = new Map();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes in milliseconds

// Helper function to transform product data for API responses
export const transformProductData = (product, baseUrl = '') => {
  if (!product) return null;

  const productJSON = product.toJSON ? product.toJSON() : { ...product };

  // Transform images to include URLs
  if (productJSON.images && productJSON.images.length > 0) {
    productJSON.images = productJSON.images.map((image) => ({
      ...image,
      imageUrl: `${baseUrl}/api/products/images/${image.id}`,
      imageData: undefined,
    }));
  }

  // Remove the base64 featuredImage from response and use first image URL instead
  if (productJSON.images && productJSON.images.length > 0) {
    productJSON.featuredImageUrl =
      productJSON.images.find((img) => img.isDefault)?.imageUrl || productJSON.images[0].imageUrl;
  }
  delete productJSON.featuredImage;

  return productJSON;
};


// Efficiently get review statistics with caching
const getProductReviewStats = async (product) => {
  // Check cache first
  const cacheKey = product.id;
  const cachedStats = productStatsCache.get(cacheKey);
  
  if (cachedStats && Date.now() - cachedStats.timestamp < CACHE_TTL) {
    return cachedStats.data;
  }
  
  // Cache miss - calculate the stats
  const stats = await product.getReviewStatistics();
  
  // Cache the result
  productStatsCache.set(cacheKey, {
    data: stats,
    timestamp: Date.now()
  });
  
  return stats;
};

// Optimized product image handling
export const addProductImages = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const { productId } = req.params;
    const product = await Product.findByPk(productId, { paranoid: false });

    if (!product) {
      return ApiResponse.error(res, 'Product not found', 404);
    }

    if (!req.files || req.files.length === 0) {
      return ApiResponse.error(res, 'No images uploaded', 400);
    }

    const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
    const imageData = req.files.map((file, index) => {
      if (file.size > MAX_FILE_SIZE) {
        throw new Error(`File ${file.originalname} exceeds maximum size of 5MB`);
      }

      return {
        id: uuidv4(),
        productId: product.id,
        imageData: file.buffer.toString('base64'),
        mimeType: file.mimetype,
        displayOrder: index,
        isDefault: index === 0,
      };
    });

    await ProductImage.bulkCreate(imageData, { transaction: t, validate: true });
    await t.commit();

    const images = await ProductImage.findAll({
      where: { productId: product.id },
      attributes: ['id', 'displayOrder', 'isDefault', 'createdAt', 'mimeType'],
    });

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const transformedImages = images.map((image) => ({
      ...image.toJSON(),
      imageUrl: `${baseUrl}/products/images/${image.id}`,
    }));

    return ApiResponse.success(res, 'Product images added successfully', transformedImages);
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

// Optimized product creation
export const createProduct = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const {
      name,
      description,
      price,
      discountPercentage,
      stockQuantity,
      sku,
      isActive,
      categoryIds = [],
      variants = [],
    } = req.body;

    // Input validation
    if (!name || !price || !sku) {
      await t.rollback();
      return ApiResponse.error(
        res,
        'Name, price, and SKU are required fields',
        HTTP_STATUS_CODES.BAD_REQUEST,
      );
    }

    // Check if SKU already exists - use index
    const existingSku = await Product.findOne({
      where: { sku },
      attributes: ['id'], // Only select the id field to minimize data transfer
      transaction: t,
    });

    if (existingSku) {
      await t.rollback();
      return ApiResponse.error(
        res,
        'A product with this SKU already exists',
        HTTP_STATUS_CODES.CONFLICT,
      );
    }

    const slug = slugify(name, { lower: true, strict: true });
    let normalizedStatus = PRODUCT_STATUS.ACTIVE;

    if (isActive) {
      const validStatuses = Object.values(PRODUCT_STATUS);
      const normalizedInput = isActive.toLowerCase ? isActive.toLowerCase() : isActive;
      if (validStatuses.includes(isActive)) {
        normalizedStatus = isActive;
      } else {
        const matchedStatus = validStatuses.find((s) => s.toLowerCase() === normalizedInput);
        if (matchedStatus) normalizedStatus = matchedStatus;
      }
    }

    // Create the main product record
    const product = await Product.create(
      {
        name,
        slug,
        description,
        price: parseFloat(price),
        discountPercentage: discountPercentage ? parseInt(discountPercentage) : null,
        stockQuantity: stockQuantity ? parseInt(stockQuantity) : 0,
        sku,
        isActive: normalizedStatus,
        featuredImage:
          req.files && req.files.length > 0 ? req.files[0].buffer.toString('base64') : null,
      },
      { transaction: t },
    );

    // Process product images
    if (req.files && req.files.length > 0) {
      const MAX_FILE_SIZE = 5 * 1024 * 1024;
      const imageData = req.files.map((file, index) => {
        if (file.size > MAX_FILE_SIZE) {
          throw new Error(`File ${file.originalname} exceeds maximum size of 5MB`);
        }
        return {
          id: uuidv4(),
          productId: product.id,
          imageData: file.buffer.toString('base64'),
          mimeType: file.mimetype,
          displayOrder: index,
          isDefault: index === 0,
        };
      });

      await ProductImage.bulkCreate(imageData, {
        transaction: t,
        validate: true,
      });
    }

    // Handle category associations if provided
    if (categoryIds.length > 0) {
      // First verify categories exist - only get necessary fields
      const existingCategories = await Category.findAll({
        where: { id: { [Op.in]: categoryIds } },
        attributes: ['id'], // Only select the id field
        transaction: t,
      });

      if (existingCategories.length !== categoryIds.length) {
        await t.rollback();
        return ApiResponse.error(
          res,
          'One or more specified categories do not exist',
          HTTP_STATUS_CODES.BAD_REQUEST,
        );
      }

      // Now create the associations
      const productCategories = categoryIds.map((categoryId) => ({
        productId: product.id,
        categoryId,
        isPrimary: categoryId === categoryIds[0],
      }));

      await ProductCategory.bulkCreate(productCategories, {
        transaction: t,
        validate: true,
      });
    }

    // Create variants if provided
    if (variants.length > 0) {
      const variantData = variants.map((variant, index) => ({
        id: uuidv4(),
        productId: product.id,
        size: variant.size || 'N/A',
        color: variant.color || 'N/A',
        material: variant.material || 'N/A',
        price: variant.price || product.price,
        // Removed stockQuantity from variants as it's managed at Product level
        sku: `${slug}-${index + 1}`,
      }));

      await ProductVariant.bulkCreate(variantData, { transaction: t });
    }
    // If no variants were provided but we have stock, create a default variant
    else if (stockQuantity) {
      const defaultVariant = {
        id: uuidv4(),
        productId: product.id,
        size: 'N/A',
        color: 'N/A',
        material: 'N/A',
        price: parseFloat(price),
        sku: `${slug}-default`,
      };

      await ProductVariant.create(defaultVariant, { transaction: t });
    }

    await t.commit();

    // Fetch the newly created product with all associations
    const result = await Product.findByPk(product.id, {
      include: [
        { model: Category, as: 'categories', through: { attributes: [] } },
        { model: ProductVariant, as: 'variants' },
        {
          model: ProductImage,
          as: 'images',
          attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
        },
      ],
    });

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const transformedResult = transformProductData(result, baseUrl);

    // Add empty review statistics
    transformedResult.reviews = await product.getReviewStatistics();

    return ApiResponse.success(res, 'Product created successfully', transformedResult, 201);
  } catch (error) {
    await t.rollback();
    console.error('Error creating product:', error);

    if (error.name === 'SequelizeUniqueConstraintError') {
      return ApiResponse.error(
        res,
        'A duplicate record exists. Please check SKU, slug, or other unique fields.',
        HTTP_STATUS_CODES.CONFLICT,
      );
    }

    next(error);
  }
};

// Optimized product update
export const updateProduct = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    // Only select fields we need to update
    const product = await Product.findByPk(req.params.id, { 
      paranoid: false,
      attributes: ['id', 'slug', 'price'] // Only get fields we need
    });
    
    if (!product) {
      return ApiResponse.error(res, ERROR_MESSAGES.PRODUCT_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }

    const updatedData = { ...req.body };
    if (req.file) updatedData.featuredImage = req.file.buffer.toString('base64');
    if (updatedData.name)
      updatedData.slug = slugify(updatedData.name, { lower: true, strict: true });
    await product.update(updatedData, { transaction: t }); // stockQuantity updated here if provided

    if (req.body.categoryIds) {
      await ProductCategory.destroy({ where: { productId: product.id }, transaction: t });
      const productCategories = req.body.categoryIds.map((categoryId) => ({
        productId: product.id,
        categoryId,
        isPrimary: categoryId === req.body.categoryIds[0],
      }));
      await ProductCategory.bulkCreate(productCategories, { transaction: t });
    }

    // If stockQuantity is updated at product level, update it for all variants as well
    const stockQuantityUpdated = req.body.stockQuantity !== undefined;

    if (req.body.variants) {
      await ProductVariant.destroy({ where: { productId: product.id }, transaction: t });
      const variantData = req.body.variants.map((variant, index) => ({
        id: uuidv4(),
        productId: product.id,
        size: variant.size || 'N/A',
        color: variant.color || 'N/A',
        material: variant.material || 'N/A',
        price: variant.price || product.price,
        // No stockQuantity here, managed at Product level
        sku: `${product.slug}-${index + 1}`,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));
      await ProductVariant.bulkCreate(variantData, { transaction: t });
    }
    // If stockQuantity is updated but no variants are provided in the update
    else if (stockQuantityUpdated) {
      // Update stock quantity for all existing variants
      await ProductVariant.update(
        { stockQuantity: req.body.stockQuantity },
        {
          where: { productId: product.id },
          transaction: t,
        },
      );
    }

    await t.commit();

    const result = await Product.findByPk(product.id, {
      include: [
        { model: Category, as: 'categories', through: { attributes: [] } },
        { model: ProductVariant, as: 'variants' },
        {
          model: ProductImage,
          as: 'images',
          attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
        },
      ],
    });

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const transformedResult = transformProductData(result, baseUrl);

    return ApiResponse.success(res, 'Product updated successfully', transformedResult);
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

// Modified product deletion with force delete option
export const deleteProduct = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const { id } = req.params;
    const { force } = req.query; // Add query param to determine force delete
    
    // First check if product exists without fetching all fields
    const productExists = await Product.findByPk(id, { 
      paranoid: false,
      attributes: ['id'] // Only get id
    });
    
    if (!productExists) {
      return ApiResponse.error(res, ERROR_MESSAGES.PRODUCT_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }

    // Check if product has any related OrderItems (handle differently if force=true)
    if (force !== 'true') {
      const orderItems = await OrderItem.count({
        where: { productId: productExists.id },
      });

      if (orderItems > 0) {
        return ApiResponse.error(
          res,
          'Cannot delete product because it is referenced by order items. Consider archiving instead or use force=true query parameter.',
          HTTP_STATUS_CODES.CONFLICT,
        );
      }
    }

    // Delete associated records using optimized bulk operations
    await Promise.all([
      ProductCategory.destroy({
        where: { productId: productExists.id },
        transaction: t,
      }),
      ProductVariant.destroy({
        where: { productId: productExists.id },
        transaction: t,
      }),
      ProductImage.destroy({
        where: { productId: productExists.id },
        transaction: t,
      }),
      Wishlist.destroy({
        where: { productId: productExists.id },
        transaction: t,
      }),
      CartItem.destroy({
        where: { productId: productExists.id },
        transaction: t,
      })
    ]);

    // If force=true, handle order items by setting productId to null
    if (force === 'true') {
      console.log(`Force deleting product: ${id}`);
      await OrderItem.update(
        { productId: null },
        { 
          where: { productId: productExists.id },
          transaction: t 
        }
      );
    }

    // Finally delete the product itself
    await Product.destroy({ 
      where: { id: productExists.id },
      force: true, // Always use force: true to ignore paranoid mode
      transaction: t 
    });

    await t.commit();
    
    // Clear the cache for this product
    if (productStatsCache && productStatsCache.delete) {
      productStatsCache.delete(productExists.id);
    }
    
    return ApiResponse.success(
      res, 
      force === 'true' 
        ? 'Product forcefully deleted including all references' 
        : 'Product deleted successfully', 
      null, 
      HTTP_STATUS_CODES.NO_CONTENT
    );
  } catch (error) {
    await t.rollback();
    console.error('Delete product error:', error);
    next(error);
  }
};

// Optimized soft delete function
export const softDeleteProduct = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const product = await Product.findByPk(req.params.id, {
      attributes: ['id'] // Only get necessary fields
    });
    
    if (!product) {
      return ApiResponse.error(res, ERROR_MESSAGES.PRODUCT_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }

    // Update the product to be inactive instead of deleting
    await product.update(
      {
        isActive: PRODUCT_STATUS.ARCHIEVED,
      },
      { transaction: t },
    );

    await t.commit();
    
    // Get the updated product for response
    const updatedProduct = await Product.findByPk(product.id);
    return ApiResponse.success(res, 'Product archived successfully', updatedProduct);
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

// Optimized stock update function
export const updateStock = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const product = await Product.findByPk(req.params.id, { 
      paranoid: false,
      attributes: ['id'] // Only get id field
    });
    
    if (!product) {
      return ApiResponse.error(res, ERROR_MESSAGES.PRODUCT_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }
    
    const { stockQuantity } = req.body;
    if (stockQuantity === undefined || stockQuantity < 0) {
      return ApiResponse.error(res, 'Invalid stock quantity', HTTP_STATUS_CODES.BAD_REQUEST);
    }
    
    await product.update({ stockQuantity }, { transaction: t });
    await t.commit();

    const updatedProduct = await Product.findByPk(product.id, {
      include: [
        { model: ProductVariant, as: 'variants' },
        {
          model: ProductImage,
          as: 'images',
          attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
        },
      ],
    });
    
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const transformedProduct = transformProductData(updatedProduct, baseUrl);

    return ApiResponse.success(res, 'Stock updated successfully', transformedProduct);
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

// Simplified and optimized product archive function
export const archiveProduct = async (req, res, next) => {
  try {
    const product = await Product.findByPk(req.params.id, { 
      paranoid: false,
      attributes: ['id'] // Only get id
    });
    
    if (!product) {
      return ApiResponse.error(res, ERROR_MESSAGES.PRODUCT_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }
    
    await product.update({ isActive: PRODUCT_STATUS.ARCHIEVED });
    
    const updatedProduct = await Product.findByPk(product.id);
    return ApiResponse.success(res, 'Product archived successfully', updatedProduct);
  } catch (error) {
    next(error);
  }
};

// Simplified and optimized product restore function
export const restoreProduct = async (req, res, next) => {
  try {
    const product = await Product.findByPk(req.params.id, { 
      paranoid: false,
      attributes: ['id'] // Only get id
    });
    
    if (!product) {
      return ApiResponse.error(res, ERROR_MESSAGES.PRODUCT_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }
    
    await product.restore();
    
    const restoredProduct = await Product.findByPk(product.id);
    return ApiResponse.success(res, 'Product restored successfully', restoredProduct);
  } catch (error) {
    next(error);
  }
};

// Optimized product image retrieval with caching headers
export const getProductImage = async (req, res, next) => {
  try {
    const { imageId } = req.params;
    const image = await ProductImage.findByPk(imageId, {
      attributes: ['imageData', 'mimeType'] // Only get necessary fields
    });

    if (!image) {
      return ApiResponse.error(res, 'Image not found', 404);
    }

    const imageBuffer = Buffer.from(image.imageData, 'base64');
    res.set('Content-Type', image.mimeType);
    res.set('Cache-Control', 'public, max-age=31557600'); // 1 year cache
    res.set('ETag', `"${Buffer.from(imageId).toString('base64')}""`); // Add ETag for caching
    return res.send(imageBuffer);
  } catch (error) {
    next(error);
  }
};

// Highly optimized getAllProducts function with efficient query building
export const getAllProducts = async (req, res, next) => {
  try {
    const {
      limit,
      offset = 0,
      categoriesId,
      isActive = PRODUCT_STATUS.ACTIVE,
      minPrice,
      maxPrice,
      sort = 'createdAt_desc',
    } = req.query;

    const where = {};
    const include = [];

    // Apply filters
    if (isActive) where.isActive = isActive;
    if (minPrice || maxPrice) {
      where.price = {};
      if (minPrice) where.price[Op.gte] = parseFloat(minPrice);
      if (maxPrice) where.price[Op.lte] = parseFloat(maxPrice);
    }

    // Only include category filter if categoriesId is provided
    if (categoriesId) {
      include.push({
        model: Category,
        as: 'categories',
        through: { attributes: [] },
        where: { id: categoriesId },
        required: true
      });
    } else {
      include.push({
        model: Category,
        as: 'categories',
        through: { attributes: [] },
        required: false
      });
    }

    // Add other includes
    include.push(
      { model: ProductVariant, as: 'variants' },
      {
        model: ProductImage,
        as: 'images',
        attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
        order: [['displayOrder', 'ASC']],
        limit: 1, // Performance optimization: Only fetch first image
      }
    );

    // Determine sorting order
    let order = [['createdAt', 'DESC']];
    if (sort === 'price_asc') order = [['price', 'ASC']];
    if (sort === 'price_desc') order = [['price', 'DESC']];

    // Set pagination options - default to reasonable number if limit isn't specified
    const parsedLimit = limit ? parseInt(limit) : 24; // More reasonable default limit
    const parsedOffset = parseInt(offset);

    // Calculate total count with optimized query (without includes)
    const total = await Product.count({ where });

    // Get products with associations
    const products = await Product.findAll({
      where,
      include,
      limit: parsedLimit,
      offset: parsedOffset,
      order,
      paranoid: false,
      distinct: true // Ensure correct count with associations
    });

    const baseUrl = `${req.protocol}://${req.get('host')}`;

    // Transform products - use Promise.all for parallel processing
    const transformedProducts = await Promise.all(
      products.map(async (product) => {
        const transformedProduct = transformProductData(product, baseUrl);
        // Add review statistics to the transformed product - with caching
        transformedProduct.reviews = await getProductReviewStats(product);
        return transformedProduct;
      }),
    );

    return ApiResponse.success(res, 'Products retrieved', {
      products: transformedProducts,
      pagination: { limit: parsedLimit, offset: parsedOffset, total },
    });
  } catch (error) {
    console.error('Error fetching products:', error);
    next(error);
  }
};

// Optimized getProductById with caching for review statistics
export const getProductById = async (req, res, next) => {
  try {
    const product = await Product.findByPk(req.params.id, {
      include: [
        { model: Category, as: 'categories', through: { attributes: [] } },
        { model: ProductVariant, as: 'variants' },
        {
          model: ProductImage,
          as: 'images',
          attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
          order: [['displayOrder', 'ASC']],
        },
      ],
      paranoid: false,
    });

    if (!product) {
      return ApiResponse.error(res, ERROR_MESSAGES.PRODUCT_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }

    // Get review statistics for the product - using cache
    const reviewStats = await getProductReviewStats(product);

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const transformedProduct = transformProductData(product, baseUrl);

    // Add review statistics to the transformed product
    transformedProduct.reviews = reviewStats;

    return ApiResponse.success(res, 'Product details', transformedProduct);
  } catch (error) {
    next(error);
  }
};

// Optimized getProductsByCategory with caching and more efficient queries
export const getProductsByCategory = async (req, res, next) => {
  try {
    const { limit = 10, offset = 0, isActive = true, sort = 'createdAt_desc' } = req.query;
    let order = [['createdAt', 'DESC']];
    if (sort === 'price_asc') order = [['price', 'ASC']];
    if (sort === 'price_desc') order = [['price', 'DESC']];

    // First, check if category exists - optimized query
    const categoryExists = await Category.findByPk(req.params.id, { 
      paranoid: false,
      attributes: ['id'] // Only get id
    });
    
    if (!categoryExists) {
      return ApiResponse.error(res, ERROR_MESSAGES.CATEGORY_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }

    // Get all subcategory IDs recursively - more efficiently with a single query where possible
    const subcategoryIds = await getCategoryTreeIds(categoryExists.id);
    const allCategoryIds = [categoryExists.id, ...subcategoryIds];

    // Find products associated with any category in the tree
    const products = await Product.findAll({
      include: [
        {
          model: Category,
          as: 'categories',
          where: {
            id: { [Op.in]: allCategoryIds },
            ...(isActive ? { isActive } : {}),
          },
          through: { attributes: [] },
          paranoid: false,
        },
        { model: ProductVariant, as: 'variants' },
        {
          model: ProductImage,
          as: 'images',
          attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
          order: [['displayOrder', 'ASC']],
          limit: 1, // Only get first image for list view
        },
      ],
      limit: parseInt(limit),
      offset: parseInt(offset),
      order,
      distinct: true
    });

    // Count total products with a simplified query
    const total = await ProductCategory.count({
      where: { 
        categoryId: { [Op.in]: allCategoryIds } 
      },
      distinct: true,
      col: 'productId'
    });

    const baseUrl = `${req.protocol}://${req.get('host')}`;

    // Get review stats for each product with cache
    const transformedProducts = await Promise.all(
      products.map(async (product) => {
        const transformedProduct = transformProductData(product, baseUrl);
        // Add review statistics to the transformed product
        transformedProduct.reviews = await getProductReviewStats(product);
        return transformedProduct;
      }),
    );

    return ApiResponse.success(res, 'Products by category tree', {
      products: transformedProducts,
      pagination: { limit, offset, total },
    });
  } catch (error) {
    next(error);
  }
};

// Optimized helper function to get category tree IDs
const getCategoryTreeIds = async (categoryId) => {
  // Use a more efficient approach with a recursive CTE when possible, 
  // falling back to application-level recursion if needed
  
  try {
    // Try using a simpler query to get all subcategories at once
    const subcategories = await Category.findAll({
      where: { parentId: categoryId },
      paranoid: false,
      attributes: ['id', 'parentId'] // Only get what we need
    });

    if (!subcategories || subcategories.length === 0) {
      return [];
    }

    // Get direct subcategory IDs
    const subcategoryIds = subcategories.map((subcat) => subcat.id);

    // Recursively get deeper subcategories in parallel
    const deeperIdsPromises = subcategoryIds.map((id) => getCategoryTreeIds(id));
    const deeperIdsArrays = await Promise.all(deeperIdsPromises);
    
    // Flatten and combine all IDs
    return [...subcategoryIds, ...deeperIdsArrays.flat()];
  } catch (error) {
    console.error('Error fetching category tree:', error);
    return [];
  }
};