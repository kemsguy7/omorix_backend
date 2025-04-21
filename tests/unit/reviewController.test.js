import { jest } from '@jest/globals';

// Mock the dependencies before importing the controller
jest.unstable_mockModule('../../src/config/database.js', () => ({
  default: jest.fn(),
}));

jest.unstable_mockModule('../../src/models/index.js', () => ({
  Review: {
    findOne: jest.fn(),
    findAndCountAll: jest.fn(),
    findByPk: jest.fn(),
    create: jest.fn(),
  },
  Product: {
    findByPk: jest.fn(),
  },
  Order: {
    findAll: jest.fn(),
  },
  OrderItem: {},
  User: {},
}));

jest.unstable_mockModule('../../src/utils/ApiResponse.js', () => ({
  default: {
    success: jest.fn((res, message, data, statusCode = 200) => ({
      status: statusCode,
      json: { success: true, message, data },
    })),
    error: jest.fn((res, message, statusCode) => ({
      status: statusCode,
      json: { success: false, message },
    })),
  },
}));

// Import the controller and dependencies after mocking
const { addReview, getProductReviews, getUserProductReview, getProductReviewStats, deleteReview } =
  await import('../../src/controllers/reviewController.js');
const { Review, Product, Order } = await import('../../src/models/index.js');
const ApiResponse = (await import('../../src/utils/ApiResponse.js')).default;

// Import constants
import { HTTP_STATUS_CODES, ERROR_MESSAGES, ORDER_STATUS } from '../../src/constants/constant.js';

describe('Review Controller', () => {
  let req;
  let res;
  let next;

  beforeEach(() => {
    // Reset all mocks
    jest.clearAllMocks();

    // Mock request object
    req = {
      body: {},
      params: {},
      query: {},
      user: { id: 'user123' },
    };

    // Mock response object
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };

    // Mock next function
    next = jest.fn();
  });

  describe('addReview', () => {
    beforeEach(() => {
      req.body = {
        productId: 'product123',
        rating: 5,
        title: 'Great product',
        comment: 'I love this product!',
      };

      Product.findByPk.mockResolvedValue({
        id: 'product123',
        name: 'Test Product',
      });

      Order.findAll.mockResolvedValue([
        {
          id: 'order123',
          items: [{ productId: 'product123', quantity: 1 }],
        },
      ]);

      Review.findOne.mockResolvedValue(null);

      Review.create.mockResolvedValue({
        id: 'review123',
        userId: 'user123',
        productId: 'product123',
        rating: 5,
        title: 'Great product',
        comment: 'I love this product!',
        isVerifiedPurchase: true,
        isApproved: true,
      });
    });

    test('should create a new review for purchased product', async () => {
      await addReview(req, res, next);

      // Check if product was found
      expect(Product.findByPk).toHaveBeenCalledWith('product123');

      // Check if user purchases were verified
      expect(Order.findAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'user123',
            status: expect.any(Object),
          }),
        }),
      );

      // Check if existing review was checked
      expect(Review.findOne).toHaveBeenCalledWith({
        where: { userId: 'user123', productId: 'product123' },
      });

      // Check if review was created
      expect(Review.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user123',
          productId: 'product123',
          rating: 5,
          title: 'Great product',
          comment: 'I love this product!',
          isVerifiedPurchase: true,
          isApproved: true,
        }),
      );

      // Check if success response was sent
      expect(ApiResponse.success).toHaveBeenCalledWith(
        res,
        'Review submitted successfully',
        expect.any(Object),
        HTTP_STATUS_CODES.CREATED,
      );
    });

    test('should update existing review', async () => {
      const existingReview = {
        id: 'review123',
        userId: 'user123',
        productId: 'product123',
        rating: 4,
        update: jest.fn().mockResolvedValue({
          id: 'review123',
          userId: 'user123',
          productId: 'product123',
          rating: 5,
          title: 'Great product',
          comment: 'I love this product!',
          isVerifiedPurchase: true,
          isApproved: true,
        }),
      };

      Review.findOne.mockResolvedValue(existingReview);

      await addReview(req, res, next);

      // Check if review was updated
      expect(existingReview.update).toHaveBeenCalledWith(
        expect.objectContaining({
          rating: 5,
          title: 'Great product',
          comment: 'I love this product!',
          isVerifiedPurchase: true,
        }),
      );

      // Check if success response was sent
      expect(ApiResponse.success).toHaveBeenCalledWith(
        res,
        'Review updated successfully',
        expect.any(Object),
        HTTP_STATUS_CODES.OK,
      );
    });

    test('should handle product not found', async () => {
      Product.findByPk.mockResolvedValue(null);

      await addReview(req, res, next);

      expect(ApiResponse.error).toHaveBeenCalledWith(
        res,
        ERROR_MESSAGES.PRODUCT_NOT_FOUND,
        HTTP_STATUS_CODES.NOT_FOUND,
      );
    });

    test('should prevent review if user has not purchased product', async () => {
      Order.findAll.mockResolvedValue([]);

      await addReview(req, res, next);

      expect(ApiResponse.error).toHaveBeenCalledWith(
        res,
        'You can only review products you have purchased',
        HTTP_STATUS_CODES.FORBIDDEN,
      );
    });
  });

  describe('getProductReviews', () => {
    beforeEach(() => {
      req.params.productId = 'product123';
      req.query = { limit: 10, offset: 0, sort: 'newest' };

      Product.findByPk.mockResolvedValue({
        id: 'product123',
        name: 'Test Product',
        getReviewStatistics: jest.fn().mockResolvedValue({
          averageRating: 4.5,
          totalReviews: 2,
          ratingDistribution: { 5: 1, 4: 1, 3: 0, 2: 0, 1: 0 },
        }),
      });

      Review.findAndCountAll.mockResolvedValue({
        rows: [
          {
            id: 'review1',
            userId: 'user1',
            productId: 'product123',
            rating: 5,
            title: 'Great!',
            comment: 'Excellent product',
            createdAt: new Date(),
          },
          {
            id: 'review2',
            userId: 'user2',
            productId: 'product123',
            rating: 4,
            title: 'Good',
            comment: 'Pretty good',
            createdAt: new Date(),
          },
        ],
        count: 2,
      });
    });

    test('should retrieve product reviews with statistics', async () => {
      await getProductReviews(req, res, next);

      // Check if product was found
      expect(Product.findByPk).toHaveBeenCalledWith('product123');

      // Check if reviews were retrieved
      expect(Review.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { productId: 'product123' },
          limit: 10,
          offset: 0,
          order: [['createdAt', 'DESC']],
        }),
      );

      // Check if statistics were retrieved
      const product = await Product.findByPk.mock.results[0].value;
      expect(product.getReviewStatistics).toHaveBeenCalled();

      // Check if success response was sent
      expect(ApiResponse.success).toHaveBeenCalledWith(
        res,
        'Reviews retrieved successfully',
        expect.objectContaining({
          reviews: expect.any(Array),
          pagination: expect.any(Object),
          stats: expect.any(Object),
        }),
        HTTP_STATUS_CODES.OK,
      );
    });

    test('should handle different sort options', async () => {
      req.query.sort = 'highest';

      await getProductReviews(req, res, next);

      expect(Review.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({
          order: [['rating', 'DESC']],
        }),
      );
    });

    test('should handle product not found', async () => {
      Product.findByPk.mockResolvedValue(null);

      await getProductReviews(req, res, next);

      expect(ApiResponse.error).toHaveBeenCalledWith(
        res,
        ERROR_MESSAGES.PRODUCT_NOT_FOUND,
        HTTP_STATUS_CODES.NOT_FOUND,
      );
    });
  });

  describe('deleteReview', () => {
    beforeEach(() => {
      req.params.reviewId = 'review123';

      Review.findByPk.mockResolvedValue({
        id: 'review123',
        userId: 'user123',
        productId: 'product123',
        destroy: jest.fn().mockResolvedValue(true),
      });
    });

    test('should delete own review', async () => {
      await deleteReview(req, res, next);

      // Check if review was found
      expect(Review.findByPk).toHaveBeenCalledWith('review123');

      // Check if review was deleted
      const review = await Review.findByPk.mock.results[0].value;
      expect(review.destroy).toHaveBeenCalled();

      // Check if success response was sent
      expect(ApiResponse.success).toHaveBeenCalledWith(
        res,
        'Review deleted successfully',
        null,
        HTTP_STATUS_CODES.OK,
      );
    });

    test('should prevent deleting other users reviews', async () => {
      Review.findByPk.mockResolvedValue({
        id: 'review123',
        userId: 'otherUser',
        productId: 'product123',
      });

      await deleteReview(req, res, next);

      expect(ApiResponse.error).toHaveBeenCalledWith(
        res,
        'You can only delete your own reviews',
        HTTP_STATUS_CODES.FORBIDDEN,
      );
    });

    test('should handle review not found', async () => {
      Review.findByPk.mockResolvedValue(null);

      await deleteReview(req, res, next);

      expect(ApiResponse.error).toHaveBeenCalledWith(
        res,
        'Review not found',
        HTTP_STATUS_CODES.NOT_FOUND,
      );
    });
  });
});
