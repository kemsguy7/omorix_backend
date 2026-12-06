/**
 * Replacement for getAllProducts in src/controllers/productController.js
 * Apply after DataGrip diagnosis (Seq Scan + fat featuredImage on list).
 *
 * Changes vs slow list handler:
 * 1) explicit lean attributes (no featuredImage)
 * 2) apply categoriesId filter (was previously ignored)
 * 3) slim category include only — images/variants on detail route
 * 4) findAll + count in parallel (one Supabase RTT class)
 * 5) cap limit for shared VPS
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

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 50);
    const safeOffset = Math.max(parseInt(offset, 10) || 0, 0);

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

    const categoryInclude = {
      model: Category,
      as: 'categories',
      attributes: ['id', 'name', 'slug'],
      through: { attributes: [] },
      required: Boolean(categoriesId),
      ...(categoriesId ? { where: { id: categoriesId } } : {}),
    };

    const listQuery = {
      where,
      attributes: [
        'id',
        'name',
        'slug',
        'description',
        'price',
        'discountPercentage',
        'stockQuantity',
        'sku',
        'isActive',
        'createdAt',
        'updatedAt',
        'deletedAt',
      ],
      include: [categoryInclude],
      limit: safeLimit,
      offset: safeOffset,
      order,
      paranoid: false,
      subQuery: false,
    };

    const countQuery = {
      where,
      include: categoriesId
        ? [
            {
              model: Category,
              as: 'categories',
              where: { id: categoriesId },
              required: true,
            },
          ]
        : [],
      distinct: true,
    };

    const [products, total] = await Promise.all([
      Product.findAll(listQuery),
      Product.count(countQuery),
    ]);

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const transformedProducts = products.map((product) => transformProductData(product, baseUrl));

    return ApiResponse.success(res, 'Products retrieved', {
      products: transformedProducts,
      pagination: { limit: safeLimit, offset: safeOffset, total },
    });
  } catch (error) {
    next(error);
  }
};
