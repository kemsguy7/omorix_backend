import {
  createProduct,
  updateProduct,
  addProductImages,
  transformProductData,
} from '../path/to/productController.js';
import {
  Product,
  ProductCategory,
  Category,
  ProductVariant,
  ProductImage,
} from '../path/to/models/index.js';
import sequelize from '../path/to/config/database.js';
import ApiResponse from '../path/to/utils/ApiResponse.js';
import { HTTP_STATUS_CODES, PRODUCT_STATUS } from '../path/to/constants/constant.js';
import { Op } from 'sequelize';

// Additional test cases for edge scenarios and error handling

describe('Additional Product Controller Tests', () => {
  const mockReq = {
    protocol: 'http',
    get: jest.fn(() => 'localhost:3000'),
    body: {},
    files: [],
    params: {},
  };
  const mockRes = {};
  const mockNext = jest.fn();
  let mockTransaction;

  beforeEach(() => {
    jest.clearAllMocks();
    mockTransaction = {
      commit: jest.fn(),
      rollback: jest.fn(),
    };
    sequelize.transaction.mockResolvedValue(mockTransaction);
    ApiResponse.success = jest.fn();
    ApiResponse.error = jest.fn();
  });

  describe('addProductImages', () => {
    beforeEach(() => {
      mockReq.params = { productId: 'test-product-id' };
      mockReq.files = [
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
      await addProductImages(mockReq, mockRes, mockNext);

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
        mockRes,
        'Product images added successfully',
        expect.any(Array),
      );
    });

    test('should return error if product not found', async () => {
      Product.findByPk.mockResolvedValue(null);

      await addProductImages(mockReq, mockRes, mockNext);

      expect(ApiResponse.error).toHaveBeenCalledWith(mockRes, 'Product not found', 404);
    });

    test('should return error if no images uploaded', async () => {
      mockReq.files = [];

      await addProductImages(mockReq, mockRes, mockNext);

      expect(ApiResponse.error).toHaveBeenCalledWith(mockRes, 'No images uploaded', 400);
    });

    test('should throw error if image file exceeds size limit', async () => {
      mockReq.files = [
        {
          buffer: Buffer.alloc(6 * 1024 * 1024), // 6MB - exceeds limit
          size: 6 * 1024 * 1024,
          mimetype: 'image/jpeg',
          originalname: 'large.jpg',
        },
      ];

      await addProductImages(mockReq, mockRes, mockNext);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(mockNext).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('exceeds maximum size of 5MB'),
        }),
      );
    });
  });

  describe('transformProductData', () => {
    const baseUrl = 'http://localhost:3000';

    test('should transform product data with images', () => {
      const mockProduct = {
        toJSON: () => ({
          id: 'product-123',
          name: 'Test Product',
          images: [
            { id: 'img-1', displayOrder: 0, isDefault: true, mimeType: 'image/jpeg' },
            { id: 'img-2', displayOrder: 1, isDefault: false, mimeType: 'image/png' },
          ],
          featuredImage: 'base64-data',
        }),
      };

      const result = transformProductData(mockProduct, baseUrl);

      expect(result.images[0].imageUrl).toBe(`${baseUrl}/api/products/images/img-1`);
      expect(result.images[0].imageData).toBeUndefined();
      expect(result.featuredImageUrl).toBe(`${baseUrl}/api/products/images/img-1`);
      expect(result.featuredImage).toBeUndefined();
    });

    test('should handle product with no images', () => {
      const mockProduct = {
        toJSON: () => ({
          id: 'product-123',
          name: 'Test Product',
          images: [],
        }),
      };

      const result = transformProductData(mockProduct, baseUrl);

      expect(result.featuredImageUrl).toBeUndefined();
      expect(result.images).toEqual([]);
    });

    test('should return null for null product', () => {
      const result = transformProductData(null);
      expect(result).toBeNull();
    });

    test('should prefer default image for featuredImageUrl', () => {
      const mockProduct = {
        toJSON: () => ({
          id: 'product-123',
          name: 'Test Product',
          images: [
            { id: 'img-1', displayOrder: 1, isDefault: false, mimeType: 'image/jpeg' },
            { id: 'img-2', displayOrder: 0, isDefault: true, mimeType: 'image/png' },
          ],
        }),
      };

      const result = transformProductData(mockProduct, baseUrl);

      expect(result.featuredImageUrl).toBe(`${baseUrl}/api/products/images/img-2`);
    });
  });

  describe('createProduct - Advanced Error Handling', () => {
    beforeEach(() => {
      mockReq.body = {
        name: 'Test Product',
        price: 99.99,
        sku: 'TEST-001',
        categoryIds: ['cat1', 'cat2'],
      };

      Product.findOne.mockResolvedValue(null);
      Category.findAll.mockResolvedValue([{ id: 'cat1' }, { id: 'cat2' }]);
    });

    test('should handle case-insensitive status matching', async () => {
      mockReq.body.isActive = 'active'; // lowercase

      await createProduct(mockReq, mockRes, mockNext);

      expect(Product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          isActive: PRODUCT_STATUS.ACTIVE,
        }),
        expect.any(Object),
      );
    });

    test('should handle database error during category creation', async () => {
      const dbError = new Error('Database error');
      ProductCategory.bulkCreate.mockRejectedValue(dbError);

      await createProduct(mockReq, mockRes, mockNext);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(mockNext).toHaveBeenCalledWith(dbError);
    });

    test('should create product with minimal required fields', async () => {
      mockReq.body = {
        name: 'Minimal Product',
        price: 29.99,
        sku: 'MIN-001',
      };

      await createProduct(mockReq, mockRes, mockNext);

      expect(Product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Minimal Product',
          price: 29.99,
          sku: 'MIN-001',
          stockQuantity: 0,
          discountPercentage: null,
          description: undefined,
        }),
        expect.any(Object),
      );
    });
  });

  describe('updateProduct - Advanced Error Handling', () => {
    beforeEach(() => {
      mockReq.params = { id: 'existing-product-id' };
      mockReq.body = {
        name: 'Updated Product',
        price: 129.99,
      };

      const mockProduct = {
        id: 'existing-product-id',
        update: jest.fn().mockResolvedValue(true),
      };

      Product.findByPk.mockResolvedValue(mockProduct);
    });

    test('should handle partial updates', async () => {
      mockReq.body = { price: 149.99 }; // Only updating price

      await updateProduct(mockReq, mockRes, mockNext);

      expect(Product.findByPk.mock.results[0].value.update).toHaveBeenCalledWith(
        expect.objectContaining({
          price: 149.99,
        }),
        expect.any(Object),
      );
    });

    test('should not destroy categories/variants if not provided in update', async () => {
      mockReq.body = {
        stockQuantity: 200, // Only updating stock quantity
      };

      await updateProduct(mockReq, mockRes, mockNext);

      expect(ProductCategory.destroy).not.toHaveBeenCalled();
      expect(ProductVariant.destroy).not.toHaveBeenCalled();
    });

    test('should rollback transaction on any error during update', async () => {
      const mockProduct = {
        id: 'existing-product-id',
        update: jest.fn().mockResolvedValue(true),
      };
      Product.findByPk.mockResolvedValue(mockProduct);

      // Simulate error during category bulkCreate
      ProductCategory.bulkCreate.mockRejectedValue(new Error('Category creation failed'));
      mockReq.body.categoryIds = ['cat1'];

      await updateProduct(mockReq, mockRes, mockNext);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
    });
  });

  describe('createProduct - Edge Cases', () => {
    beforeEach(() => {
      mockReq.body = {
        name: 'Test Product',
        price: 99.99,
        sku: 'TEST-001',
      };
      Product.findOne.mockResolvedValue(null);
    });

    test('should handle non-string isActive value', async () => {
      mockReq.body.isActive = { toString: () => 'Active' }; // Non-string but can be converted

      await createProduct(mockReq, mockRes, mockNext);

      expect(Product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          isActive: PRODUCT_STATUS.ACTIVE,
        }),
        expect.any(Object),
      );
    });

    test('should handle float string for price', async () => {
      mockReq.body.price = '99.99'; // String instead of number

      await createProduct(mockReq, mockRes, mockNext);

      expect(Product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          price: 99.99,
        }),
        expect.any(Object),
      );
    });

    test('should handle integer string for stockQuantity', async () => {
      mockReq.body.stockQuantity = '100'; // String instead of number

      await createProduct(mockReq, mockRes, mockNext);

      expect(Product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          stockQuantity: 100,
        }),
        expect.any(Object),
      );
    });
  });
});
