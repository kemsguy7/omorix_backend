import { Sequelize, Op } from 'sequelize';
import sequelize from '../config/database.js';
import { Order, Product, OrderItem, User } from '../models/index.js';
import ApiResponse from '../utils/ApiResponse.js';
import { HTTP_STATUS_CODES, ORDER_STATUS } from '../constants/constant.js';

/**
 * Get order statistics for admin dashboard
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 */

export const getOrderStatistics = async (req, res, next) => {
  try {
    // Default period is current month, but can be overridden by query param
    const { period = 'month' } = req.query;

    let dateFilter = {};
    const now = new Date();

    switch (period) {
      case 'week':
        // Last 7 days
        dateFilter = {
          createdAt: {
            [Op.gte]: new Date(now.setDate(now.getDate() - 7)),
          },
        };
        break;
      case 'month':
        // Current month
        dateFilter = {
          createdAt: {
            [Op.gte]: new Date(now.getFullYear(), now.getMonth(), 1),
          },
        };
        break;
      case 'year':
        // Current year
        dateFilter = {
          createdAt: {
            [Op.gte]: new Date(now.getFullYear(), 0, 1),
          },
        };
        break;
      case 'all':
        // All time, no filter
        dateFilter = {};
        break;
      default:
        dateFilter = {
          createdAt: {
            [Op.gte]: new Date(now.getFullYear(), now.getMonth(), 1),
          },
        };
    }

    // Count orders by status
    const orderCounts = await Order.findAll({
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      where: dateFilter,
      group: ['status'],
      raw: true,
    });

    // Transform to object format
    const orderStatusCounts = {
      [ORDER_STATUS.PENDING]: 0,
      [ORDER_STATUS.PROCESSING]: 0,
      [ORDER_STATUS.SHIPPED]: 0,
      [ORDER_STATUS.DELIVERED]: 0,
      [ORDER_STATUS.CANCELED]: 0,
    };

    orderCounts.forEach((item) => {
      orderStatusCounts[item.status] = parseInt(item.count);
    });

    // Calculate total orders
    const totalOrders = Object.values(orderStatusCounts).reduce((sum, count) => sum + count, 0);

    // Calculate percentage change compared to previous period
    let previousPeriodFilter = {};
    switch (period) {
      case 'week':
        previousPeriodFilter = {
          createdAt: {
            [Op.lt]: new Date(now.setDate(now.getDate() - 7)),
            [Op.gte]: new Date(now.setDate(now.getDate() - 14)),
          },
        };
        break;
      case 'month':
        const lastMonth = new Date();
        lastMonth.setMonth(lastMonth.getMonth() - 1);
        previousPeriodFilter = {
          createdAt: {
            [Op.gte]: new Date(lastMonth.getFullYear(), lastMonth.getMonth(), 1),
            [Op.lt]: new Date(now.getFullYear(), now.getMonth(), 1),
          },
        };
        break;
      case 'year':
        previousPeriodFilter = {
          createdAt: {
            [Op.gte]: new Date(now.getFullYear() - 1, 0, 1),
            [Op.lt]: new Date(now.getFullYear(), 0, 1),
          },
        };
        break;
      default:
        previousPeriodFilter = {};
    }

    let orderChange = 0;
    if (Object.keys(previousPeriodFilter).length) {
      const previousPeriodCount = await Order.count({ where: previousPeriodFilter });
      if (previousPeriodCount > 0) {
        orderChange = Math.round(((totalOrders - previousPeriodCount) / previousPeriodCount) * 100);
      } else if (totalOrders > 0) {
        orderChange = 100; // If there were no orders in the previous period
      }
    }

    // Count total customers (users who have placed at least one order)
    const customerCount = await Order.count({
      distinct: true,
      col: 'userId',
      where: dateFilter,
    });

    // Get previous period customer count
    let customerChange = 0;
    if (Object.keys(previousPeriodFilter).length) {
      const previousCustomerCount = await Order.count({
        distinct: true,
        col: 'userId',
        where: previousPeriodFilter,
      });

      if (previousCustomerCount > 0) {
        customerChange = Math.round(
          ((customerCount - previousCustomerCount) / previousCustomerCount) * 100,
        );
      } else if (customerCount > 0) {
        customerChange = 100;
      }
    }

    // Recent orders
    const recentOrders = await Order.findAll({
      limit: 5,
      order: [['createdAt', 'DESC']],
      include: [{ model: OrderItem, as: 'items' }],
    });

    return ApiResponse.success(res, 'Order statistics retrieved successfully', {
      period,
      orderCount: totalOrders,
      ordersChange: orderChange,
      customerCount,
      customersChange: customerChange,
      pendingOrders: orderStatusCounts[ORDER_STATUS.PENDING],
      processingOrders: orderStatusCounts[ORDER_STATUS.PROCESSING],
      shippedOrders: orderStatusCounts[ORDER_STATUS.SHIPPED],
      deliveredOrders: orderStatusCounts[ORDER_STATUS.DELIVERED],
      canceledOrders: orderStatusCounts[ORDER_STATUS.CANCELED],
      orderStatusCounts,
      recentOrders,
    });
  } catch (error) {
    console.error('Error in getOrderStatistics:', error.message, error.stack);
    next(error);
  }
};

/**
 * Get sales statistics for admin dashboard
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 */
export const getSalesStatistics = async (req, res, next) => {
  try {
    const { period = 'year' } = req.query;

    // Calculate monthly sales data for the current year
    const currentYear = new Date().getFullYear();
    let salesData = [];
    let pieData = [];
    let totalSales = 0;

    if (period === 'year' || period === 'all') {
      // Get monthly sales for current year
      const monthlySales = await Order.findAll({
        attributes: [
          [sequelize.fn('date_part', 'month', sequelize.col('createdAt')), 'month'],
          [sequelize.fn('SUM', sequelize.col('totalAmount')), 'total'],
        ],
        where: {
          paymentStatus: 'completed',
          createdAt:
            period === 'year'
              ? {
                  [Op.gte]: new Date(currentYear, 0, 1),
                }
              : {},
        },
        group: [sequelize.fn('date_part', 'month', sequelize.col('createdAt'))],
        order: [sequelize.fn('date_part', 'month', sequelize.col('createdAt'))],
        raw: true,
      });

      // Format sales data
      const months = [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
      ];
      salesData = months.map((name, index) => {
        const monthNumber = index + 1;
        const monthData = monthlySales.find((item) => parseInt(item.month) === monthNumber);
        const value = monthData ? parseFloat(monthData.total) : 0;

        // Add to total sales
        totalSales += value;

        return { name, value };
      });
    }

    // Get sales by product category
    const categoryQuery = await OrderItem.findAll({
      attributes: [
        [sequelize.col('"ProductCategories"."name"'), 'name'],
        [sequelize.fn('SUM', sequelize.col('OrderItem.subtotal')), 'value'],
      ],
      include: [
        {
          model: Product,
          as: 'product',
          attributes: [],
          include: [
            {
              model: sequelize.models.Category,
              as: 'categories',
              attributes: [],
              through: { attributes: [] },
            },
          ],
        },
      ],
      where:
        period === 'year'
          ? {
              createdAt: {
                [Op.gte]: new Date(currentYear, 0, 1),
              },
            }
          : {},
      group: [sequelize.col('"ProductCategories"."name"')],
      order: [[sequelize.fn('SUM', sequelize.col('OrderItem.subtotal')), 'DESC']],
      raw: true,
      limit: 4,
    });

    pieData = categoryQuery.map((item) => ({
      name: item.name || 'Uncategorized',
      value: parseFloat(item.value),
    }));

    // If we don't have enough categories, pad with placeholders
    if (pieData.length < 4) {
      const placeholders = [
        { name: 'Section 1', value: 30 },
        { name: 'Section 2', value: 25 },
        { name: 'Section 3', value: 25 },
        { name: 'Section 4', value: 20 },
      ];

      for (let i = pieData.length; i < 4; i++) {
        pieData.push(placeholders[i]);
      }
    }

    // Calculate total sales from successful orders
    if (totalSales === 0) {
      const totalSalesQuery = await Order.sum('totalAmount', {
        where: {
          paymentStatus: 'completed',
          ...(period === 'year'
            ? {
                createdAt: {
                  [Op.gte]: new Date(currentYear, 0, 1),
                },
              }
            : {}),
        },
      });

      totalSales = totalSalesQuery || 0;
    }

    return ApiResponse.success(res, 'Sales statistics retrieved successfully', {
      period,
      salesData,
      pieData,
      totalSales: parseFloat(totalSales.toFixed(2)),
    });
  } catch (error) {
    console.error('Error in getSalesStatistics:', error.message, error.stack);
    next(error);
  }
};

/**
 * Get product statistics for admin dashboard
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 */
export const getProductStatistics = async (req, res, next) => {
  try {
    // Count total products
    const totalProducts = await Product.count();

    // Count out of stock products
    const outOfStock = await Product.count({
      where: {
        stockQuantity: 0,
      },
    });

    // Count low stock products (less than 10)
    const lowStock = await Product.count({
      where: {
        stockQuantity: {
          [Op.gt]: 0,
          [Op.lt]: 10,
        },
      },
    });

    // Get low stock products details
    const lowStockProducts = await Product.findAll({
      where: {
        stockQuantity: {
          [Op.gt]: 0,
          [Op.lt]: 10,
        },
      },
      attributes: ['id', 'name', 'sku', 'stockQuantity', 'price'],
      limit: 10,
      order: [['stockQuantity', 'ASC']],
    });

    return ApiResponse.success(res, 'Product statistics retrieved successfully', {
      totalProducts,
      outOfStock,
      lowStock,
      lowStockProducts,
    });
  } catch (error) {
    console.error('Error in getProductStatistics:', error.message, error.stack);
    next(error);
  }
};

/**
 * Get combined dashboard statistics for admin
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 */
export const getDashboardStatistics = async (req, res, next) => {
  try {
    const { period = 'month' } = req.query;

    // Order stats
    const now = new Date();
    let dateFilter = {};

    switch (period) {
      case 'week':
        dateFilter = {
          createdAt: {
            [Op.gte]: new Date(now.setDate(now.getDate() - 7)),
          },
        };
        break;
      case 'month':
        dateFilter = {
          createdAt: {
            [Op.gte]: new Date(now.getFullYear(), now.getMonth(), 1),
          },
        };
        break;
      case 'year':
        dateFilter = {
          createdAt: {
            [Op.gte]: new Date(now.getFullYear(), 0, 1),
          },
        };
        break;
      case 'all':
        dateFilter = {};
        break;
      default:
        dateFilter = {
          createdAt: {
            [Op.gte]: new Date(now.getFullYear(), now.getMonth(), 1),
          },
        };
    }

    // Count orders by status
    const orderCounts = await Order.findAll({
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      where: dateFilter,
      group: ['status'],
      raw: true,
    });

    const orderStatusCounts = {
      [ORDER_STATUS.PENDING]: 0,
      [ORDER_STATUS.PROCESSING]: 0,
      [ORDER_STATUS.SHIPPED]: 0,
      [ORDER_STATUS.DELIVERED]: 0,
      [ORDER_STATUS.CANCELED]: 0,
    };

    orderCounts.forEach((item) => {
      orderStatusCounts[item.status] = parseInt(item.count);
    });

    const totalOrders = Object.values(orderStatusCounts).reduce((sum, count) => sum + count, 0);

    // Count total unique customers
    const customerCount = await Order.count({
      distinct: true,
      col: 'userId',
      where: dateFilter,
    });

    // Sales data
    const currentYear = new Date().getFullYear();
    const monthlySales = await Order.findAll({
      attributes: [
        [sequelize.fn('date_part', 'month', sequelize.col('createdAt')), 'month'],
        [sequelize.fn('SUM', sequelize.col('totalAmount')), 'total'],
      ],
      where: {
        paymentStatus: 'completed',
        createdAt: {
          [Op.gte]: new Date(currentYear, 0, 1),
        },
      },
      group: [sequelize.fn('date_part', 'month', sequelize.col('createdAt'))],
      order: [sequelize.fn('date_part', 'month', sequelize.col('createdAt'))],
      raw: true,
    });

    // Format sales data
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    const salesData = months.map((name, index) => {
      const monthNumber = index + 1;
      const monthData = monthlySales.find((item) => parseInt(item.month) === monthNumber);
      return { name, value: monthData ? parseFloat(monthData.total) : 0 };
    });

    // Category pie data
    const categoryQuery = await OrderItem.findAll({
      attributes: [
        [sequelize.col('"product->categories"."name"'), 'name'],
        [sequelize.fn('SUM', sequelize.col('OrderItem.subtotal')), 'value'],
      ],
      include: [
        {
          model: Product,
          as: 'product',
          attributes: [],
          include: [
            {
              model: sequelize.models.Category,
              as: 'categories',
              attributes: [],
              through: { attributes: [] },
            },
          ],
        },
      ],
      where: {
        createdAt: {
          [Op.gte]: new Date(currentYear, 0, 1),
        },
      },
      group: [sequelize.col('"product->categories"."name"')],
      order: [[sequelize.fn('SUM', sequelize.col('OrderItem.subtotal')), 'DESC']],
      raw: true,
      limit: 4,
    });

    let pieData = categoryQuery.map((item) => ({
      name: item.name || 'Uncategorized',
      value: parseFloat(item.value),
    }));

    // If we don't have enough categories, pad with placeholders
    if (pieData.length < 4) {
      const placeholders = [
        { name: 'Section 1', value: 30 },
        { name: 'Section 2', value: 25 },
        { name: 'Section 3', value: 25 },
        { name: 'Section 4', value: 20 },
      ];

      for (let i = pieData.length; i < 4; i++) {
        pieData.push(placeholders[i]);
      }
    }

    // Calculate total sales
    const totalSales =
      (await Order.sum('totalAmount', {
        where: {
          paymentStatus: 'completed',
          createdAt: {
            [Op.gte]: new Date(currentYear, 0, 1),
          },
        },
      })) || 0;

    // Product stats
    const productStats = await Product.findAll({
      attributes: [
        [
          sequelize.literal(`
          CASE 
            WHEN "stockQuantity" = 0 THEN 'outOfStock'
            WHEN "stockQuantity" < 10 THEN 'lowStock'
            ELSE 'inStock'
          END
        `),
          'stockStatus',
        ],
        [sequelize.fn('COUNT', sequelize.col('id')), 'count'],
      ],
      group: [
        sequelize.literal(`
        CASE 
          WHEN "stockQuantity" = 0 THEN 'outOfStock'
          WHEN "stockQuantity" < 10 THEN 'lowStock'
          ELSE 'inStock'
        END
      `),
      ],
      raw: true,
    });

    const productStatsMap = {
      outOfStock: 0,
      lowStock: 0,
      inStock: 0,
    };

    productStats.forEach((stat) => {
      productStatsMap[stat.stockStatus] = parseInt(stat.count);
    });

    const totalProducts = Object.values(productStatsMap).reduce((sum, count) => sum + count, 0);

    return ApiResponse.success(res, 'Dashboard statistics retrieved successfully', {
      period,
      orderCount: totalOrders,
      customerCount,
      pendingOrders: orderStatusCounts[ORDER_STATUS.PENDING],
      completedOrders: orderStatusCounts[ORDER_STATUS.DELIVERED],
      processingOrders: orderStatusCounts[ORDER_STATUS.PROCESSING],
      shippedOrders: orderStatusCounts[ORDER_STATUS.SHIPPED],
      canceledOrders: orderStatusCounts[ORDER_STATUS.CANCELED],
      salesData,
      pieData,
      totalSales: parseFloat(totalSales.toFixed(2)),
      totalProducts,
      outOfStock: productStatsMap.outOfStock,
      lowStock: productStatsMap.lowStock,
    });
  } catch (error) {
    console.error('Error in getDashboardStatistics:', error.message, error.stack);
    next(error);
  }
};
