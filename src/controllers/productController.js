import {
  Product,
  ProductCategory,
  Category,
  ProductVariant,
  ProductImage,
  OrderItem,
} from '../models/index.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS_CODES, ERROR_MESSAGES, PRODUCT_STATUS } from '../constants/constant.js';
import slugify from 'slugify';
import sequelize from '../config/database.js';
import { v4 as uuidv4 } from 'uuid';
import { Op } from 'sequelize';

// Helper function to transform product data for API responses
const transformProductData = (product, baseUrl = '') => {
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

// export const createProduct = async (req, res, next) => {
//   const t = await sequelize.transaction();
//   try {
//     const {
//       name,
//       description,
//       price,
//       discountPercentage,
//       stockQuantity,
//       sku,
//       isActive,
//       categoryIds = [],
//       variants = [],
//     } = req.body;

//     const slug = slugify(name, { lower: true, strict: true });
//     let normalizedStatus = PRODUCT_STATUS.ACTIVE;

//     if (isActive) {
//       const validStatuses = Object.values(PRODUCT_STATUS);
//       const normalizedInput = isActive.toLowerCase();
//       if (validStatuses.includes(isActive)) {
//         normalizedStatus = isActive;
//       } else {
//         const matchedStatus = validStatuses.find((s) => s.toLowerCase() === normalizedInput);
//         if (matchedStatus) normalizedStatus = matchedStatus;
//       }
//     }

//     const product = await Product.create(
//       {
//         name,
//         slug,
//         description,
//         price,
//         discountPercentage,
//         stockQuantity: stockQuantity || 0, // Centralized stock
//         sku,
//         isActive: normalizedStatus,
//         featuredImage:
//           req.files && req.files.length > 0 ? req.files[0].buffer.toString('base64') : null,
//       },
//       { transaction: t },
//     );

//     if (req.files && req.files.length > 0) {
//       const MAX_FILE_SIZE = 5 * 1024 * 1024;
//       const imageData = req.files.map((file, index) => {
//         if (file.size > MAX_FILE_SIZE)
//           throw new Error(`File ${file.originalname} exceeds maximum size of 5MB`);
//         return {
//           id: uuidv4(),
//           productId: product.id,
//           imageData: file.buffer.toString('base64'),
//           mimeType: file.mimetype,
//           displayOrder: index,
//           isDefault: index === 0,
//         };
//       });
//       await ProductImage.bulkCreate(imageData, { transaction: t, validate: true });
//     }

//     if (categoryIds.length > 0) {
//       const productCategories = categoryIds.map((categoryId) => ({
//         productId: product.id,
//         categoryId,
//         isPrimary: categoryId === categoryIds[0],
//       }));
//       await ProductCategory.bulkCreate(productCategories, { transaction: t });
//     }

//     // Apply product stock quantity to variants if variants exist
//     if (variants.length > 0) {
//       const variantData = variants.map((variant, index) => ({
//         id: uuidv4(),
//         productId: product.id,
//         size: variant.size || 'N/A',
//         color: variant.color || 'N/A',
//         material: variant.material || 'N/A',
//         price: variant.price || price,
//         // No stockQuantity here, managed at Product level
//         sku: `${slug}-${index + 1}`,
//         createdAt: new Date(),
//         updatedAt: new Date(),
//       }));
//       await ProductVariant.bulkCreate(variantData, { transaction: t });
//     }
//     // If no variants were provided, create a default variant with the product's stock
//     else if (stockQuantity) {
//       const defaultVariant = {
//         id: uuidv4(),
//         productId: product.id,
//         size: 'N/A',
//         color: 'N/A',
//         material: 'N/A',
//         price: price,
//         stockQuantity: stockQuantity,
//         sku: `${slug}-default`,
//         createdAt: new Date(),
//         updatedAt: new Date(),
//       };
//       await ProductVariant.create(defaultVariant, { transaction: t });
//     }

//     await t.commit();

//     const result = await Product.findByPk(product.id, {
//       include: [
//         { model: Category, as: 'categories', through: { attributes: [] } },
//         { model: ProductVariant, as: 'variants' },
//         {
//           model: ProductImage,
//           as: 'images',
//           attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
//         },
//       ],
//     });

//     const baseUrl = `${req.protocol}://${req.get('host')}`;
//     const transformedResult = transformProductData(result, baseUrl);

//     return ApiResponse.success(res, 'Product created successfully', transformedResult, 201);
//   } catch (error) {
//     await t.rollback();
//     next(error);
//   }
// };

//CREATE PRODCUT 4TH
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

    // Check if SKU already exists
    const existingSku = await Product.findOne({
      where: { sku },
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
      // First verify categories exist
      const existingCategories = await Category.findAll({
        where: { id: { [Op.in]: categoryIds } },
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

//
export const updateProduct = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const product = await Product.findByPk(req.params.id, { paranoid: false });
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

// export const deleteProduct = async (req, res, next) => {
//   try {
//     const product = await Product.findByPk(req.params.id, { paranoid: false });
//     if (!product) {
//       return ApiResponse.error(res, ERROR_MESSAGES.PRODUCT_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
//     }
//     await product.destroy({ force: true });
//     return ApiResponse.success(res, 'Product deleted', null, HTTP_STATUS_CODES.NO_CONTENT);
//   } catch (error) {
//     next(error);
//   }
// };

// Update the deleteProduct function in productController.js
export const deleteProduct = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const product = await Product.findByPk(req.params.id, { paranoid: false });
    if (!product) {
      return ApiResponse.error(res, ERROR_MESSAGES.PRODUCT_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }

    // Check if product has any related OrderItems (can't delete if it does)
    const orderItems = await OrderItem.count({
      where: { productId: product.id },
    });

    if (orderItems > 0) {
      return ApiResponse.error(
        res,
        'Cannot delete product because it is referenced by order items. Consider archiving instead.',
        HTTP_STATUS_CODES.CONFLICT,
      );
    }

    // Delete associated records first (to avoid foreign key constraints)
    await ProductCategory.destroy({
      where: { productId: product.id },
      transaction: t,
    });

    await ProductVariant.destroy({
      where: { productId: product.id },
      transaction: t,
    });

    await ProductImage.destroy({
      where: { productId: product.id },
      transaction: t,
    });

    await Wishlist.destroy({
      where: { productId: product.id },
      transaction: t,
    });

    await CartItem.destroy({
      where: { productId: product.id },
      transaction: t,
    });

    // Finally delete the product itself
    await product.destroy({ transaction: t });

    await t.commit();
    return ApiResponse.success(res, 'Product deleted', null, HTTP_STATUS_CODES.NO_CONTENT);
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

// Alternative function if you want to "soft delete" instead
export const softDeleteProduct = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const product = await Product.findByPk(req.params.id);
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
    return ApiResponse.success(res, 'Product archived successfully', product);
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

export const updateStock = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const product = await Product.findByPk(req.params.id, { paranoid: false });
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

export const archiveProduct = async (req, res, next) => {
  try {
    const product = await Product.findByPk(req.params.id, { paranoid: false });
    if (!product) {
      return ApiResponse.error(res, ERROR_MESSAGES.PRODUCT_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }
    await product.update({ isActive: PRODUCT_STATUS.ARCHIEVED });
    return ApiResponse.success(res, 'Product archived successfully', product);
  } catch (error) {
    next(error);
  }
};

export const restoreProduct = async (req, res, next) => {
  try {
    const product = await Product.findByPk(req.params.id, { paranoid: false });
    if (!product) {
      return ApiResponse.error(res, ERROR_MESSAGES.PRODUCT_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }
    await product.restore();
    return ApiResponse.success(res, 'Product restored successfully', product);
  } catch (error) {
    next(error);
  }
};

export const getProductImage = async (req, res, next) => {
  try {
    const { imageId } = req.params;
    const image = await ProductImage.findByPk(imageId);

    if (!image) {
      return ApiResponse.error(res, 'Image not found', 404);
    }

    const imageBuffer = Buffer.from(image.imageData, 'base64');
    res.set('Content-Type', image.mimeType);
    res.set('Cache-Control', 'public, max-age=31557600');
    return res.send(imageBuffer);
  } catch (error) {
    next(error);
  }
};

//updated  getAllProducts to handle the review statistics
export const getAllProducts = async (req, res, next) => {
  try {
    const {
      limit = 10,
      offset = 0,
      categoriesId,
      isActive = PRODUCT_STATUS.ACTIVE,
      minPrice,
      maxPrice,
      sort = 'createdAt_desc',
    } = req.query;
    const where = {};

    if (isActive) where.isActive = isActive;
    if (minPrice || maxPrice) {
      where.price = {};
      if (minPrice) where.price[Op.gte] = parseFloat(minPrice);
      if (maxPrice) where.price[Op.lte] = parseFloat(maxPrice);
    }

    let order = [['createdAt', 'DESC']];
    if (sort === 'price_asc') order = [['price', 'ASC']];
    if (sort === 'price_desc') order = [['price', 'DESC']];

    const products = await Product.findAll({
      where,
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
      limit: parseInt(limit),
      offset: parseInt(offset),
      order,
      paranoid: false,
    });

    const total = await Product.count({ where });

    const baseUrl = `${req.protocol}://${req.get('host')}`;

    // Get review stats for each product
    const transformedProducts = await Promise.all(
      products.map(async (product) => {
        const transformedProduct = transformProductData(product, baseUrl);
        // Add review statistics to the transformed product
        transformedProduct.reviews = await product.getReviewStatistics();
        return transformedProduct;
      }),
    );

    return ApiResponse.success(res, 'Products retrieved', {
      products: transformedProducts,
      pagination: { limit, offset, total },
    });
  } catch (error) {
    next(error);
  }
};

// export const getProductById = async (req, res, next) => {
//   try {
//     const product = await Product.findByPk(req.params.id, {
//       include: [
//         { model: Category, as: 'categories', through: { attributes: [] } },
//         { model: ProductVariant, as: 'variants' },
//         {
//           model: ProductImage,
//           as: 'images',
//           attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
//           order: [['displayOrder', 'ASC']],
//         },
//       ],
//       paranoid: false,
//     });

//     if (!product) {
//       return ApiResponse.error(res, ERROR_MESSAGES.PRODUCT_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
//     }

//     const baseUrl = `${req.protocol}://${req.get('host')}`;
//     const transformedProduct = transformProductData(product, baseUrl);

//     return ApiResponse.success(res, 'Product details', transformedProduct);
//   } catch (error) {
//     next(error);
//   }
// };

// new getProductById function with review statistics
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

    // Get review statistics for the product
    const reviewStats = await product.getReviewStatistics();

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const transformedProduct = transformProductData(product, baseUrl);

    // Add review statistics to the transformed product
    transformedProduct.reviews = reviewStats;

    return ApiResponse.success(res, 'Product details', transformedProduct);
  } catch (error) {
    next(error);
  }
};

// export const getProductsByCategory = async (req, res, next) => {
//   try {
//     const { limit = 10, offset = 0, isActive = true, sort = 'createdAt_desc' } = req.query;
//     let order = [['createdAt', 'DESC']];
//     if (sort === 'price_asc') order = [['price', 'ASC']];
//     if (sort === 'price_desc') order = [['price', 'DESC']];

//     // First, get the category and its full hierarchy
//     const mainCategory = await Category.findByPk(req.params.id, { paranoid: false });
//     if (!mainCategory) {
//       return ApiResponse.error(res, ERROR_MESSAGES.CATEGORY_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
//     }

//     // Get all subcategory IDs recursively
//     const subcategoryIds = await getCategoryTreeIds(mainCategory.id);
//     const allCategoryIds = [mainCategory.id, ...subcategoryIds];

//     // Find products associated with any category in the tree
//     const products = await Product.findAll({
//       include: [
//         {
//           model: Category,
//           as: 'categories',
//           where: {
//             id: { [Op.in]: allCategoryIds },
//             ...(isActive ? { isActive } : {}),
//           },
//           through: { attributes: [] },
//           paranoid: false,
//         },
//         { model: ProductVariant, as: 'variants' },
//         {
//           model: ProductImage,
//           as: 'images',
//           attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
//           order: [['displayOrder', 'ASC']],
//         },
//       ],
//       limit: parseInt(limit),
//       offset: parseInt(offset),
//       order,
//     });

//     // Count total products
//     const total = await Product.count({
//       include: [
//         {
//           model: Category,
//           as: 'categories',
//           where: {
//             id: { [Op.in]: allCategoryIds },
//             ...(isActive ? { isActive } : {}),
//           },
//           paranoid: false,
//         },
//       ],
//     });

//     const baseUrl = `${req.protocol}://${req.get('host')}`;
//     const transformedProducts = products.map((product) => transformProductData(product, baseUrl));

//     return ApiResponse.success(res, 'Products by category tree', {
//       products: transformedProducts,
//       pagination: { limit, offset, total },
//     });
//   } catch (error) {
//     next(error);
//   }
// };

// Helper function to recursively get all subcategory IDs in a category tree

//updated getProductsByCategory to handle the review statistics
export const getProductsByCategory = async (req, res, next) => {
  try {
    const { limit = 10, offset = 0, isActive = true, sort = 'createdAt_desc' } = req.query;
    let order = [['createdAt', 'DESC']];
    if (sort === 'price_asc') order = [['price', 'ASC']];
    if (sort === 'price_desc') order = [['price', 'DESC']];

    // First, get the category and its full hierarchy
    const mainCategory = await Category.findByPk(req.params.id, { paranoid: false });
    if (!mainCategory) {
      return ApiResponse.error(res, ERROR_MESSAGES.CATEGORY_NOT_FOUND, HTTP_STATUS_CODES.NOT_FOUND);
    }

    // Get all subcategory IDs recursively
    const subcategoryIds = await getCategoryTreeIds(mainCategory.id);
    const allCategoryIds = [mainCategory.id, ...subcategoryIds];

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
        },
      ],
      limit: parseInt(limit),
      offset: parseInt(offset),
      order,
    });

    // Count total products
    const total = await Product.count({
      include: [
        {
          model: Category,
          as: 'categories',
          where: {
            id: { [Op.in]: allCategoryIds },
            ...(isActive ? { isActive } : {}),
          },
          paranoid: false,
        },
      ],
    });

    const baseUrl = `${req.protocol}://${req.get('host')}`;

    // Get review stats for each product
    const transformedProducts = await Promise.all(
      products.map(async (product) => {
        const transformedProduct = transformProductData(product, baseUrl);
        // Add review statistics to the transformed product
        transformedProduct.reviews = await product.getReviewStatistics();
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

// Helper function to recursively get all subcategory IDs in a category tree
const getCategoryTreeIds = async (categoryId) => {
  const subcategories = await Category.findAll({
    where: { parentId: categoryId },
    paranoid: false,
  });

  if (!subcategories || subcategories.length === 0) {
    return [];
  }

  // Get direct subcategory IDs
  const subcategoryIds = subcategories.map((subcat) => subcat.id);

  // Recursively get sub-subcategory IDs
  const deeperIds = await Promise.all(subcategoryIds.map((id) => getCategoryTreeIds(id)));

  // Flatten and combine all IDs
  return [...subcategoryIds, ...deeperIds.flat()];
};
