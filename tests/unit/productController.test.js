import { jest } from '@jest/globals';

// Mock the dependencies before importing the controller
jest.unstable_mockModule('../../src/config/database.js', () => ({
  default: {
    transaction: jest.fn(() =>
      Promise.resolve({
        commit: jest.fn().mockResolvedValue(null),
        rollback: jest.fn().mockResolvedValue(null),
        finished: false,
      }),
    ),
    literal: jest.fn().mockImplementation((value) => value),
    fn: jest.fn(),
    col: jest.fn(),
  },
}));

jest.unstable_mockModule('../../src/models/index.js', () => ({
  Product: {
    findByPk: jest.fn(),
    findOne: jest.fn(),
    findAll: jest.fn(),
    create: jest.fn(),
    update: jest.fn().mockResolvedValue([1]),
  },
  ProductCategory: {
    findOne: jest.fn(),
    findAll: jest.fn(),
    bulkCreate: jest.fn(),
    destroy: jest.fn(),
    create: jest.fn(),
  },
  ProductVariant: {
    findByPk: jest.fn(),
    findAll: jest.fn(),
    bulkCreate: jest.fn(),
    create: jest.fn(),
    destroy: jest.fn(),
    update: jest.fn(),
  },
  ProductImage: {
    findAll: jest.fn(),
    bulkCreate: jest.fn(),
  },
  Category: {
    findByPk: jest.fn(),
    findAll: jest.fn(),
  },
  OrderItem: {
    count: jest.fn(),
  },
}));

jest.unstable_mockModule('../../src/utils/ApiResponse.js', () => ({
  default: {
    success: jest.fn((res, message, data, statusCode = 200) => ({
      status: statusCode,
      json: { success: true, message, data },
    })),
    error: jest.fn((res, message, statusCode = 400) => ({
      status: statusCode,
      json: { success: false, message },
    })),
  },
}));

jest.unstable_mockModule('slugify', () => ({
  default: jest.fn((str, options) => str.toLowerCase().replace(/\s+/g, '-')),
}));

jest.unstable_mockModule('uuid', () => ({
  v4: jest.fn().mockReturnValue('mock-uuid-4321'),
}));

// Import the controller and dependencies after mocking
const { createProduct, updateProduct, addProductImages, transformProductData } = await import(
  '../../src/controllers/productController.js'
);
const sequelize = (await import('../../src/config/database.js')).default;
const { Product, ProductCategory, Category, ProductVariant, ProductImage } = await import(
  '../../src/models/index.js'
);
const ApiResponse = (await import('../../src/utils/ApiResponse.js')).default;
const slugify = (await import('slugify')).default;
const { v4: uuidv4 } = await import('uuid');

// Import constants
import { PRODUCT_STATUS, HTTP_STATUS_CODES, ERROR_MESSAGES } from '../../src/constants/constant.js';
import { Op } from 'sequelize';

describe('Product Controller Tests', () => {
  let req;
  let res;
  let next;
  let mockTransaction;

  beforeEach(() => {
    // Reset all mocks
    jest.clearAllMocks();

    // Create a fresh mock transaction
    mockTransaction = {
      commit: jest.fn().mockResolvedValue(null),
      rollback: jest.fn().mockResolvedValue(null),
      finished: false,
    };
    sequelize.transaction.mockResolvedValue(mockTransaction);

    // Mock request object
    req = {
      body: {},
      params: {},
      protocol: 'http',
      get: jest.fn().mockReturnValue('example.com'),
      files: [],
      file: null,
    };

    // Mock response object
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      send: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
    };

    // Mock next function
    next = jest.fn();
  });

  describe('createProduct', () => {
    beforeEach(() => {
      // Setup basic request body
      req.body = {
        name: 'Test Product',
        description: 'Test Description',
        price: 99.99,
        discountPercentage: 10,
        stockQuantity: 100,
        sku: 'TEST-001',
        isActive: 'Active',
        categoryIds: ['cat1', 'cat2'],
        variants: [
          { size: 'M', color: 'Red', material: 'Cotton', price: 99.99 },
          { size: 'L', color: 'Blue', material: 'Cotton', price: 109.99 },
        ],
      };

      // Mock Product.create
      Product.create.mockResolvedValue({
        id: 'product-uuid',
        name: 'Test Product',
        slug: 'test-product',
        price: 99.99,
        stockQuantity: 100,
        getReviewStatistics: jest.fn().mockResolvedValue({
          avgRating: 0,
          totalReviews: 0,
          distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        }),
      });

      // Mock Product.findOne for SKU check
      Product.findOne.mockResolvedValue(null);

      // Mock ProductImage.bulkCreate
      ProductImage.bulkCreate.mockResolvedValue([]);

      // Mock ProductCategory.bulkCreate
      ProductCategory.bulkCreate.mockResolvedValue([]);

      // Mock ProductVariant.bulkCreate
      ProductVariant.bulkCreate.mockResolvedValue([]);

      // Mock Category.findAll
      Category.findAll.mockResolvedValue([{ id: 'cat1' }, { id: 'cat2' }]);

      // Mock Product.findByPk for final result
      Product.findByPk.mockResolvedValue({
        id: 'product-uuid',
        name: 'Test Product',
        slug: 'test-product',
        categories: [{ id: 'cat1' }, { id: 'cat2' }],
        variants: [{ id: 'variant1' }, { id: 'variant2' }],
        images: [{ id: 'image1', displayOrder: 0, isDefault: true }],
        toJSON: function () {
          return this;
        },
        getReviewStatistics: jest.fn().mockResolvedValue({
          avgRating: 0,
          totalReviews: 0,
          distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        }),
      });
    });

    test('should create a product successfully with all data', async () => {
      await createProduct(req, res, next);

      // Verify transaction is committed
      expect(mockTransaction.commit).toHaveBeenCalled();
      expect(mockTransaction.rollback).not.toHaveBeenCalled();

      // Verify Product.create was called with correct data
      expect(Product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Test Product',
          slug: 'test-product',
          description: 'Test Description',
          price: 99.99,
          discountPercentage: 10,
          stockQuantity: 100,
          sku: 'TEST-001',
          isActive: PRODUCT_STATUS.ACTIVE,
        }),
        { transaction: mockTransaction },
      );

      // Verify categories were verified
      expect(Category.findAll).toHaveBeenCalledWith({
        where: { id: { [Op.in]: ['cat1', 'cat2'] } },
        transaction: mockTransaction,
      });

      // Verify ProductCategory.bulkCreate was called
      expect(ProductCategory.bulkCreate).toHaveBeenCalledWith(
        [
          { productId: 'product-uuid', categoryId: 'cat1', isPrimary: true },
          { productId: 'product-uuid', categoryId: 'cat2', isPrimary: false },
        ],
        { transaction: mockTransaction, validate: true },
      );

      // Verify ProductVariant.bulkCreate was called
      expect(ProductVariant.bulkCreate).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            productId: 'product-uuid',
            size: 'M',
            color: 'Red',
            material: 'Cotton',
            price: 99.99,
          }),
        ]),
        { transaction: mockTransaction },
      );

      // Verify success response
      expect(ApiResponse.success).toHaveBeenCalledWith(
        res,
        'Product created successfully',
        expect.any(Object),
        201,
      );
    });

    test('should return error if required fields are missing', async () => {
      req.body = { description: 'Test' }; // Missing name, price, sku

      await createProduct(req, res, next);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(ApiResponse.error).toHaveBeenCalledWith(
        res,
        'Name, price, and SKU are required fields',
        HTTP_STATUS_CODES.BAD_REQUEST,
      );
    });

    test('should return error if SKU already exists', async () => {
      // Mock Product.findOne to return existing product
      Product.findOne.mockResolvedValue({ id: 'existing-product', sku: 'TEST-001' });

      await createProduct(req, res, next);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(ApiResponse.error).toHaveBeenCalledWith(
        res,
        'A product with this SKU already exists',
        HTTP_STATUS_CODES.CONFLICT,
      );
    });

    test('should create product with images', async () => {
      // Add mock files
      req.files = [
        {
          buffer: Buffer.from('image1'),
          size: 10,
          mimetype: 'image/jpeg',
          originalname: 'image1.jpg',
        },
        {
          buffer: Buffer.from('image2'),
          size: 10,
          mimetype: 'image/jpeg',
          originalname: 'image2.jpg',
        },
      ];

      await createProduct(req, res, next);

      expect(ProductImage.bulkCreate).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            productId: 'product-uuid',
            imageData: expect.any(String),
            mimeType: 'image/jpeg',
            displayOrder: 0,
            isDefault: true,
          }),
        ]),
        { transaction: mockTransaction, validate: true },
      );
    });

    test('should handle image file too large error', async () => {
      // Add mock file exceeding size limit
      req.files = [
        {
          buffer: Buffer.alloc(6 * 1024 * 1024),
          size: 6 * 1024 * 1024,
          mimetype: 'image/jpeg',
          originalname: 'large.jpg',
        },
      ];

      await createProduct(req, res, next);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('exceeds maximum size of 5MB'),
        }),
      );
    });

    test('should create default variant if no variants provided but stock quantity exists', async () => {
      req.body.variants = [];
      req.body.stockQuantity = 50;

      const mockProductVariantCreate = jest.fn().mockResolvedValue({});
      ProductVariant.create = mockProductVariantCreate;

      await createProduct(req, res, next);

      expect(mockProductVariantCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: 'product-uuid',
          size: 'N/A',
          color: 'N/A',
          material: 'N/A',
          price: 99.99,
          sku: 'test-product-default',
        }),
        { transaction: mockTransaction },
      );
    });

    test('should return error for non-existent categories', async () => {
      // Mock Category.findAll to return fewer categories than requested
      Category.findAll.mockResolvedValue([{ id: 'cat1' }]);

      await createProduct(req, res, next);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(ApiResponse.error).toHaveBeenCalledWith(
        res,
        'One or more specified categories do not exist',
        HTTP_STATUS_CODES.BAD_REQUEST,
      );
    });

    test('should handle SequelizeUniqueConstraintError', async () => {
      const uniqueError = new Error('Unique constraint error');
      uniqueError.name = 'SequelizeUniqueConstraintError';
      Product.create.mockRejectedValue(uniqueError);

      await createProduct(req, res, next);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(ApiResponse.error).toHaveBeenCalledWith(
        res,
        'A duplicate record exists. Please check SKU, slug, or other unique fields.',
        HTTP_STATUS_CODES.CONFLICT,
      );
    });
  });

  describe('updateProduct', () => {
    beforeEach(() => {
      req.params = { id: 'existing-product-id' };
      req.body = {
        name: 'Updated Product',
        price: 129.99,
        stockQuantity: 150,
        categoryIds: ['cat3', 'cat4'],
        variants: [{ size: 'XL', color: 'Green', material: 'Silk', price: 139.99 }],
      };

      // Mock existing product
      const mockProduct = {
        id: 'existing-product-id',
        name: 'Original Product',
        slug: 'original-product',
        update: jest.fn().mockResolvedValue(true),
      };

      Product.findByPk.mockResolvedValue(mockProduct);
      ProductCategory.destroy.mockResolvedValue(2);
      ProductCategory.bulkCreate.mockResolvedValue([]);
      ProductVariant.destroy.mockResolvedValue(2);
      ProductVariant.bulkCreate.mockResolvedValue([]);
      ProductVariant.update.mockResolvedValue([1]);
    });

    test('should update product successfully', async () => {
      await updateProduct(req, res, next);

      // Verify product update
      expect(Product.findByPk).toHaveBeenCalledWith('existing-product-id', { paranoid: false });

      // Verify categories were updated
      expect(ProductCategory.destroy).toHaveBeenCalledWith({
        where: { productId: 'existing-product-id' },
        transaction: mockTransaction,
      });

      expect(ProductCategory.bulkCreate).toHaveBeenCalledWith(
        expect.arrayContaining([
          { productId: 'existing-product-id', categoryId: 'cat3', isPrimary: true },
          { productId: 'existing-product-id', categoryId: 'cat4', isPrimary: false },
        ]),
        { transaction: mockTransaction },
      );

      // Verify variants were updated
      expect(ProductVariant.destroy).toHaveBeenCalledWith({
        where: { productId: 'existing-product-id' },
        transaction: mockTransaction,
      });

      expect(ProductVariant.bulkCreate).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            productId: 'existing-product-id',
            size: 'XL',
            color: 'Green',
            material: 'Silk',
            price: 139.99,
          }),
        ]),
        { transaction: mockTransaction },
      );

      expect(mockTransaction.commit).toHaveBeenCalled();
      expect(ApiResponse.success).toHaveBeenCalled();
    });

    test('should return error if product not found', async () => {
      Product.findByPk.mockResolvedValue(null);

      await updateProduct(req, res, next);

      expect(ApiResponse.error).toHaveBeenCalledWith(
        res,
        ERROR_MESSAGES.PRODUCT_NOT_FOUND,
        HTTP_STATUS_CODES.NOT_FOUND,
      );
    });

    test('should update product image when file is provided', async () => {
      req.file = {
        buffer: Buffer.from('updatedImage'),
        mimetype: 'image/jpeg',
      };

      const mockProduct = {
        id: 'existing-product-id',
        name: 'Original Product',
        slug: 'original-product',
        update: jest.fn().mockResolvedValue(true),
      };
      Product.findByPk.mockResolvedValue(mockProduct);

      await updateProduct(req, res, next);

      expect(mockProduct.update).toHaveBeenCalledWith(
        expect.objectContaining({
          featuredImage: expect.any(String),
        }),
        { transaction: mockTransaction },
      );
    });

    test('should update slug when name is changed', async () => {
      const mockProduct = {
        id: 'existing-product-id',
        update: jest.fn().mockResolvedValue(true),
      };
      Product.findByPk.mockResolvedValue(mockProduct);

      await updateProduct(req, res, next);

      expect(slugify).toHaveBeenCalledWith('Updated Product', { lower: true, strict: true });
      expect(mockProduct.update).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Updated Product',
          slug: 'updated-product',
        }),
        { transaction: mockTransaction },
      );
    });

    test('should handle update errors', async () => {
      const updateError = new Error('Update failed');
      const mockProduct = {
        id: 'existing-product-id',
        update: jest.fn().mockRejectedValue(updateError),
      };
      Product.findByPk.mockResolvedValue(mockProduct);

      await updateProduct(req, res, next);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(updateError);
    });

    test('should update stockQuantity for all variants when no new variants provided', async () => {
      req.body.variants = undefined;
      req.body.stockQuantity = 200;

      await updateProduct(req, res, next);

      expect(ProductVariant.update).toHaveBeenCalledWith(
        { stockQuantity: 200 },
        {
          where: { productId: 'existing-product-id' },
          transaction: mockTransaction,
        },
      );
    });
  });

  describe('addProductImages', () => {
    beforeEach(() => {
      req.params = { productId: 'test-product-id' };
      req.files = [
        {
          buffer: Buffer.from('image1'),
          size: 1024 * 1024, // 1MB
          mimetype: 'image/jpeg',
          originalname: 'test1.jpg',
        },
        {
          buffer: Buffer.from('image2'),
          size: 2 * 1024 * 1024, // 2MB
          mimetype: 'image/png',
          originalname: 'test2.png',
        },
      ];

      Product.findByPk.mockResolvedValue({ id: 'test-product-id' });
      ProductImage.bulkCreate.mockResolvedValue([]);
      ProductImage.findAll.mockResolvedValue([
        {
          id: 'image1',
          displayOrder: 0,
          isDefault: true,
          mimeType: 'image/jpeg',
          toJSON: function () {
            return this;
          },
        },
        {
          id: 'image2',
          displayOrder: 1,
          isDefault: false,
          mimeType: 'image/png',
          toJSON: function () {
            return this;
          },
        },
      ]);
    });

    test('should add images to existing product', async () => {
      await addProductImages(req, res, next);

      expect(Product.findByPk).toHaveBeenCalledWith('test-product-id', { paranoid: false });
      expect(ProductImage.bulkCreate).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            productId: 'test-product-id',
            imageData: expect.any(String),
            mimeType: 'image/jpeg',
            displayOrder: 0,
            isDefault: true,
          }),
          expect.objectContaining({
            productId: 'test-product-id',
            imageData: expect.any(String),
            mimeType: 'image/png',
            displayOrder: 1,
            isDefault: false,
          }),
        ]),
        { transaction: mockTransaction, validate: true },
      );

      expect(mockTransaction.commit).toHaveBeenCalled();
      expect(ApiResponse.success).toHaveBeenCalledWith(
        res,
        'Product images added successfully',
        expect.any(Array),
      );
    });

    test('should return error if product not found', async () => {
      Product.findByPk.mockResolvedValue(null);

      await addProductImages(req, res, next);

      expect(ApiResponse.error).toHaveBeenCalledWith(res, 'Product not found', 404);
    });

    test('should return error if no images uploaded', async () => {
      req.files = [];

      await addProductImages(req, res, next);

      expect(ApiResponse.error).toHaveBeenCalledWith(res, 'No images uploaded', 400);
    });

    test('should throw error if image file exceeds size limit', async () => {
      req.files = [
        {
          buffer: Buffer.alloc(6 * 1024 * 1024), // 6MB - exceeds limit
          size: 6 * 1024 * 1024,
          mimetype: 'image/jpeg',
          originalname: 'large.jpg',
        },
      ];

      await addProductImages(req, res, next);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('exceeds maximum size of 5MB'),
        }),
      );
    });
  });
});
