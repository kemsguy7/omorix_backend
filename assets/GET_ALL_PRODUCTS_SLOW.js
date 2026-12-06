/**
 * SLOW baseline getAllProducts — paste over the live export in
 * src/controllers/productController.js before recording step 2.
 *
 * Intentionally heavy list path:
 * - SELECT * style product rows (includes featuredImage)
 * - joins categories + variants + images
 * - sequential count after findAll
 * - categoriesId ignored
 * - no limit cap
 *
 * After diagnosis, replace with assets/GET_ALL_PRODUCTS_FIXED.js
 */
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
    const transformedProducts = products.map((product) => transformProductData(product, baseUrl));

    return ApiResponse.success(res, 'Products retrieved', {
      products: transformedProducts,
      pagination: { limit, offset, total },
    });
  } catch (error) {
    next(error);
  }
};
