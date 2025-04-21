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
  Cart: {
    findOne: jest.fn(),
    findAll: jest.fn(),
    create: jest.fn(),
    update: jest.fn().mockResolvedValue([1]),
  },
  CartItem: {
    findOne: jest.fn(),
    findAll: jest.fn(),
    create: jest.fn(),
    destroy: jest.fn(),
    update: jest.fn(),
  },
  Product: {
    findByPk: jest.fn(),
    findAll: jest.fn(),
    update: jest.fn().mockResolvedValue([1]),
  },
  ProductVariant: {
    findByPk: jest.fn(),
    findAll: jest.fn(),
  },
  ProductImage: {},
  Order: {
    create: jest.fn(),
    update: jest.fn().mockResolvedValue([1]),
    findByPk: jest.fn(),
  },
  OrderItem: {
    bulkCreate: jest.fn(),
  },
  User: {
    findByPk: jest.fn(),
  },
}));

jest.unstable_mockModule('../../src/utils/ApiResponse.js', () => ({
  default: {
    success: jest.fn((res, message, data) => ({
      status: 200,
      json: { success: true, message, data },
    })),
  },
}));

jest.unstable_mockModule('../../src/services/emailService.js', () => ({
  sendOrderConfirmationEmail: jest.fn().mockResolvedValue(true),
}));

jest.unstable_mockModule('../../src/services/paypalService.js', () => ({
  createPayPalOrder: jest.fn().mockResolvedValue({
    id: 'paypal123',
    links: [{ rel: 'approve', href: 'https://www.paypal.com/approve/paypal123' }],
  }),
}));

// Import the controller and dependencies after mocking
const { addToCart, updateCart, checkout } = await import('../../src/controllers/cartController.js');
const sequelize = (await import('../../src/config/database.js')).default;
const { Cart, CartItem, Product, ProductVariant, Order, OrderItem, User } = await import(
  '../../src/models/index.js'
);
const ApiResponse = (await import('../../src/utils/ApiResponse.js')).default;
const { sendOrderConfirmationEmail } = await import('../../src/services/emailService.js');
const { createPayPalOrder } = await import('../../src/services/paypalService.js');

// Import constants
import {
  CART_STATUS,
  ORDER_STATUS,
  PAYMENT_STATUS,
  PAYMENT_METHODS,
  SHIPPING_FEES,
} from '../../src/constants/constant.js';

describe('Cart Controller', () => {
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
      user: { id: 'user123' },
      protocol: 'http',
      get: jest.fn().mockReturnValue('example.com'),
      session: { id: 'session123' },
    };

    // Mock response object
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };

    // Mock next function
    next = jest.fn();

    // Setup default mocks
    Cart.findOne.mockResolvedValue({
      id: 'cart123',
      userId: 'user123',
      sessionId: null,
      status: CART_STATUS.ACTIVE,
    });

    Cart.create.mockResolvedValue({
      id: 'new-cart123',
      userId: 'user123',
      sessionId: null,
      status: CART_STATUS.ACTIVE,
    });

    // Updated Product.findByPk mock to match actual implementation
    Product.findByPk.mockImplementation((id, options) => {
      return Promise.resolve({
        id: 'product123',
        name: 'Test Product',
        price: 10.99,
        stockQuantity: 10,
        images: [{ id: 'img123', isDefault: true, mimeType: 'image/jpeg' }],
      });
    });

    ProductVariant.findByPk.mockResolvedValue({
      id: 'variant123',
      productId: 'product123',
      price: 15.99,
      size: 'M',
      color: 'Blue',
    });

    CartItem.findOne.mockResolvedValue(null);
    CartItem.create.mockResolvedValue({
      id: 'cartItem123',
      cartId: 'cart123',
      productId: 'product123',
      variantId: 'variant123',
      quantity: 2,
      unitPrice: 15.99,
    });

    CartItem.findAll.mockResolvedValue([
      {
        id: 'cartItem123',
        cartId: 'cart123',
        productId: 'product123',
        variantId: 'variant123',
        quantity: 2,
        unitPrice: 15.99,
        product: {
          id: 'product123',
          name: 'Test Product',
          price: 10.99,
          images: [{ id: 'img123', isDefault: true, mimeType: 'image/jpeg' }],
          variants: [
            {
              id: 'variant123',
              productId: 'product123',
              price: 15.99,
              size: 'M',
              color: 'Blue',
            },
          ],
        },
      },
    ]);

    User.findByPk.mockResolvedValue({
      id: 'user123',
      email: 'user@example.com',
    });

    Order.create.mockResolvedValue({
      id: 'order123',
      orderNumber: 'ORD-12345',
      status: ORDER_STATUS.PENDING,
      paymentStatus: PAYMENT_STATUS.PENDING,
      totalAmount: 42.97,
      subtotal: 37.97,
      tax: 1.9,
      deliveryFee: 5.0,
      discount: 0,
      firstName: 'Test',
      lastName: 'User',
      deliveryAddress: '123 Test St',
      city: 'Test City',
      postCode: '12345',
      items: [
        {
          productId: 'product123',
          variantId: 'variant123',
          quantity: 2,
          unitPrice: 15.99,
          productSnapshot: {
            name: 'Test Product 1',
          },
        },
      ],
    });

    OrderItem.bulkCreate.mockResolvedValue([
      {
        id: 'orderItem123',
        orderId: 'order123',
        productId: 'product123',
        variantId: 'variant123',
        quantity: 2,
        unitPrice: 15.99,
        subtotal: 31.98,
      },
    ]);

    // Setup SHIPPING_FEES mock
    global.SHIPPING_FEES = {
      standard: 5.0,
      express: 10.0,
    };
  });

  describe('addToCart', () => {
    beforeEach(() => {
      // Set up request body
      req.body = {
        productId: 'product123',
        variantId: 'variant123',
        quantity: 2,
      };

      // Mock Cart responses
      Cart.findOne.mockResolvedValue({
        id: 'cart123',
        userId: 'user123',
        sessionId: null,
        status: CART_STATUS.ACTIVE,
      });

      Cart.create.mockResolvedValue({
        id: 'new-cart123',
        userId: 'user123',
        sessionId: null,
        status: CART_STATUS.ACTIVE,
      });

      // Mock Product response
      Product.findByPk.mockResolvedValue({
        id: 'product123',
        name: 'Test Product',
        price: 10.99,
        stockQuantity: 10,
        images: [{ id: 'img123', isDefault: true, mimeType: 'image/jpeg' }],
      });

      // Mock ProductVariant response
      ProductVariant.findByPk.mockResolvedValue({
        id: 'variant123',
        productId: 'product123',
        price: 15.99,
        size: 'M',
        color: 'Blue',
      });

      // Mock CartItem responses
      CartItem.findOne.mockResolvedValue(null);
      CartItem.create.mockResolvedValue({
        id: 'cartItem123',
        cartId: 'cart123',
        productId: 'product123',
        variantId: 'variant123',
        quantity: 2,
        unitPrice: 15.99,
      });

      // Mock CartItem.findAll for getting updated cart
      CartItem.findAll.mockResolvedValue([
        {
          id: 'cartItem123',
          cartId: 'cart123',
          productId: 'product123',
          variantId: 'variant123',
          quantity: 2,
          unitPrice: 15.99,
          addedAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
          product: {
            id: 'product123',
            name: 'Test Product',
            slug: 'test-product',
            description: 'Test description',
            price: 10.99,
            discountPercentage: 0,
            stockQuantity: 10,
            sku: 'TEST123',
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
            images: [{ id: 'img123', isDefault: true, mimeType: 'image/jpeg' }],
            variants: [
              {
                id: 'variant123',
                productId: 'product123',
                size: 'M',
                color: 'Blue',
                material: 'Cotton',
                additionalAttributes: null,
                price: 15.99,
                sku: 'TEST123-M-BLUE',
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            ],
          },
        },
      ]);
    });

    test('should add a new item to the cart for authenticated user', async () => {
      await addToCart(req, res, next);

      // Check if correct cart was found/created
      expect(Cart.findOne).toHaveBeenCalledWith({
        where: {
          userId: 'user123',
          status: CART_STATUS.ACTIVE,
        },
        order: [['createdAt', 'ASC']],
        transaction: expect.any(Object),
      });

      // Check if product was found
      expect(Product.findByPk).toHaveBeenCalledWith('product123', expect.any(Object));

      // Check if variant was found
      expect(ProductVariant.findByPk).toHaveBeenCalledWith('variant123', expect.any(Object));

      // Check if cart item was checked for existence
      expect(CartItem.findOne).toHaveBeenCalledWith({
        where: {
          cartId: 'cart123',
          productId: 'product123',
          variantId: 'variant123',
        },
        transaction: expect.any(Object),
      });

      // Check if cart item was created
      expect(CartItem.create).toHaveBeenCalledWith(
        expect.objectContaining({
          cartId: 'cart123',
          productId: 'product123',
          variantId: 'variant123',
          quantity: 2,
          unitPrice: 15.99,
        }),
        expect.any(Object),
      );

      // Check if response was sent
      expect(ApiResponse.success).toHaveBeenCalledWith(
        res,
        'Item added to cart',
        expect.objectContaining({
          cartItems: expect.any(Array),
          summary: expect.objectContaining({
            subtotal: expect.any(Number),
            discount: expect.any(Number),
            shipping: expect.any(Number),
            tax: expect.any(Number),
            grandTotal: expect.any(Number),
            itemCount: expect.any(Number),
          }),
        }),
      );
    });

    test('should create new cart if no active cart exists', async () => {
      // Mock no active cart
      Cart.findOne.mockResolvedValueOnce(null);

      await addToCart(req, res, next);

      // Check if cart was created
      expect(Cart.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user123',
          sessionId: null,
          status: CART_STATUS.ACTIVE,
        }),
        expect.any(Object),
      );
    });

    test('should update quantity if item already exists in cart', async () => {
      // Mock existing cart item
      const existingItem = {
        id: 'cartItem123',
        cartId: 'cart123',
        productId: 'product123',
        variantId: 'variant123',
        quantity: 1,
        unitPrice: 15.99,
        update: jest.fn().mockResolvedValue({}),
      };

      CartItem.findOne.mockResolvedValueOnce(existingItem);

      await addToCart(req, res, next);

      // Check if item was updated instead of created
      expect(existingItem.update).toHaveBeenCalledWith(
        expect.objectContaining({
          quantity: 3, // 1 existing + 2 new
          unitPrice: 15.99,
        }),
        expect.any(Object),
      );

      expect(CartItem.create).not.toHaveBeenCalled();
    });

    test('should handle insufficient stock', async () => {
      // Mock product with low stock
      Product.findByPk.mockResolvedValueOnce({
        id: 'product123',
        name: 'Test Product',
        price: 10.99,
        stockQuantity: 1, // Only 1 available
        images: [{ id: 'img123', isDefault: true, mimeType: 'image/jpeg' }],
      });

      await addToCart(req, res, next);

      // Check if error was passed to next
      expect(next).toHaveBeenCalledWith(expect.any(Error));
    });

    test('should handle guest users with session ID', async () => {
      // Remove user from request
      req.user = null;

      await addToCart(req, res, next);

      // Check if correct cart was found/created
      expect(Cart.findOne).toHaveBeenCalledWith({
        where: {
          sessionId: 'session123',
          status: CART_STATUS.ACTIVE,
        },
        order: [['createdAt', 'ASC']],
        transaction: expect.any(Object),
      });
    });
  });
  describe('updateCart', () => {
    beforeEach(() => {
      req.body = {
        items: [
          {
            productId: 'product123',
            variantId: 'variant123',
            quantity: 3,
          },
        ],
      };
    });

    test('should update cart items for authenticated user', async () => {
      await updateCart(req, res, next);
      expect(Cart.findOne).toHaveBeenCalled();
      expect(Product.findByPk).toHaveBeenCalled();
      expect(mockTransaction.commit).toHaveBeenCalled();
      expect(ApiResponse.success).toHaveBeenCalled();
    });

    test('should handle cart not found', async () => {
      Cart.findOne.mockResolvedValueOnce(null);
      await updateCart(req, res, next);
      expect(next).toHaveBeenCalledWith(expect.any(Error));
      expect(mockTransaction.rollback).toHaveBeenCalled();
    });

    test('should handle insufficient stock', async () => {
      Product.findByPk.mockResolvedValueOnce({
        id: 'product123',
        name: 'Test Product',
        price: 10.99,
        stockQuantity: 2,
        images: [{ id: 'img123', isDefault: true, mimeType: 'image/jpeg' }],
      });

      await updateCart(req, res, next);
      expect(next).toHaveBeenCalledWith(expect.any(Error));
      expect(mockTransaction.rollback).toHaveBeenCalled();
    });

    test('should handle guest users with session ID', async () => {
      req.user = null;
      await updateCart(req, res, next);
      expect(Cart.findOne).toHaveBeenCalledWith({
        where: {
          sessionId: 'session123',
          status: CART_STATUS.ACTIVE,
        },
        transaction: mockTransaction,
      });
    });
  });

  describe('checkout', () => {
    beforeEach(() => {
      // Set up default request body for checkout
      req.body = {
        firstName: 'Test',
        lastName: 'User',
        phone: '1234567890',
        email: 'user@example.com',
        deliveryAddress: '123 Test St',
        city: 'Test City',
        postCode: '12345',
        country: 'Test Country',
        paymentMethod: PAYMENT_METHODS.PAYPAL,
        shippingMethod: 'standard',
        taxRate: 5,
      };
    });

    test('should successfully checkout for authenticated user with PayPal', async () => {
      await checkout(req, res, next);

      // Check if cart was found
      expect(Cart.findOne).toHaveBeenCalledWith({
        where: { userId: 'user123', status: CART_STATUS.ACTIVE },
        transaction: expect.any(Object),
      });

      // Check if user was found
      expect(User.findByPk).toHaveBeenCalledWith('user123', {
        attributes: ['email'],
        transaction: expect.any(Object),
      });

      // Check if order was created
      expect(Order.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user123',
          status: ORDER_STATUS.PENDING,
          paymentStatus: PAYMENT_STATUS.PENDING,
          paymentMethod: PAYMENT_METHODS.PAYPAL,
        }),
        expect.any(Object),
      );

      // Check if order items were created
      expect(OrderItem.bulkCreate).toHaveBeenCalled();

      // Check if product stock was updated
      expect(Product.update).toHaveBeenCalled();

      // Check if cart status was updated
      expect(Cart.update).toHaveBeenCalledWith(
        { status: CART_STATUS.CONVERTED },
        { where: { id: 'cart123' }, transaction: expect.any(Object) },
      );

      // Check if cart items were removed
      expect(CartItem.destroy).toHaveBeenCalledWith({
        where: { cartId: 'cart123' },
        transaction: expect.any(Object),
      });

      // Check if PayPal order was created
      expect(createPayPalOrder).toHaveBeenCalled();

      // Check if response was sent
      expect(ApiResponse.success).toHaveBeenCalledWith(
        res,
        'Checkout successful - Redirecting to PayPal',
        expect.objectContaining({
          orderId: expect.any(String),
          orderNumber: expect.any(String),
          paypal: expect.objectContaining({
            orderId: 'paypal123',
            approvalUrl: 'https://www.paypal.com/approve/paypal123',
          }),
        }),
        HTTP_STATUS_CODES.CREATED,
      );

      // Check if transaction was committed
      expect(mockTransaction.commit).toHaveBeenCalled();
    });

    test('should successfully checkout for guest user', async () => {
      req.user = null;
      req.body.email = 'guest@example.com';

      await checkout(req, res, next);

      // Check if cart was found with session ID
      expect(Cart.findOne).toHaveBeenCalledWith({
        where: { sessionId: 'session123', status: CART_STATUS.ACTIVE },
        transaction: expect.any(Object),
      });

      // Check if order was created
      expect(Order.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: null,
          email: 'guest@example.com',
          status: ORDER_STATUS.PENDING,
          paymentStatus: PAYMENT_STATUS.PENDING,
        }),
        expect.any(Object),
      );

      // Check if response was sent
      expect(ApiResponse.success).toHaveBeenCalledWith(
        res,
        'Checkout successful - Redirecting to PayPal',
        expect.any(Object),
        HTTP_STATUS_CODES.CREATED,
      );

      // Check if transaction was committed
      expect(mockTransaction.commit).toHaveBeenCalled();
    });

    test('should handle empty cart', async () => {
      // Mock empty cart items
      CartItem.findAll.mockResolvedValueOnce([]);

      await checkout(req, res, next);

      // Check if error was passed to next
      expect(next).toHaveBeenCalledWith(expect.any(Error));
      expect(next.mock.calls[0][0].message).toBe(ERROR_MESSAGES.CART_EMPTY);

      // Check if transaction was rolled back
      expect(mockTransaction.rollback).toHaveBeenCalled();
    });

    test('should handle insufficient stock', async () => {
      // Mock product with insufficient stock
      Product.findAll.mockResolvedValueOnce([
        {
          id: 'product123',
          name: 'Test Product',
          price: 10.99,
          stockQuantity: 1, // Less than required (2)
          images: [{ id: 'img123', isDefault: true, mimeType: 'image/jpeg' }],
        },
      ]);

      await checkout(req, res, next);

      // Check if error was passed to next
      expect(next).toHaveBeenCalledWith(expect.any(Error));
      expect(next.mock.calls[0][0].message).toContain('Insufficient stock');

      // Check if transaction was rolled back
      expect(mockTransaction.rollback).toHaveBeenCalled();
    });

    test('should handle missing email for guest checkout', async () => {
      req.user = null;
      req.body.email = undefined;

      await checkout(req, res, next);

      // Check if error was passed to next
      expect(next).toHaveBeenCalledWith(expect.any(Error));
      expect(next.mock.calls[0][0].message).toBe('Email is required for guest checkout');

      // Check if transaction was rolled back
      expect(mockTransaction.rollback).toHaveBeenCalled();
    });

    test('should handle PayPal order creation failure', async () => {
      // Mock PayPal order creation failure
      createPayPalOrder.mockRejectedValueOnce(new Error('PayPal error'));

      await checkout(req, res, next);

      // Check if response was still sent (error is caught and logged)
      expect(ApiResponse.success).toHaveBeenCalledWith(
        res,
        'Checkout successful - Redirecting to PayPal',
        expect.any(Object),
        HTTP_STATUS_CODES.CREATED,
      );

      // Check if transaction was committed
      expect(mockTransaction.commit).toHaveBeenCalled();
    });

    test('should handle non-PayPal payment method', async () => {
      req.body.paymentMethod = 'credit_card';

      await checkout(req, res, next);

      // Check if order confirmation email was attempted
      expect(sendOrderConfirmationEmail).toHaveBeenCalled();

      // Check if response was sent without PayPal data
      expect(ApiResponse.success).toHaveBeenCalledWith(
        res,
        'Checkout successful',
        expect.objectContaining({
          orderId: expect.any(String),
          orderNumber: expect.any(String),
          summary: expect.any(Object),
        }),
        HTTP_STATUS_CODES.CREATED,
      );

      // Check if PayPal order was not created
      expect(createPayPalOrder).not.toHaveBeenCalled();
    });

    test('should create new cart if none exists', async () => {
      // Mock no active cart
      Cart.findOne.mockResolvedValueOnce(null);

      await checkout(req, res, next);

      // Check if new cart was created
      expect(Cart.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user123',
          status: CART_STATUS.ACTIVE,
        }),
        expect.any(Object),
      );

      // Check if error was passed due to empty cart
      expect(next).toHaveBeenCalledWith(expect.any(Error));
      expect(next.mock.calls[0][0].message).toBe(ERROR_MESSAGES.CART_EMPTY);
    });

    test('should calculate correct financial summary', async () => {
      await checkout(req, res, next);

      // Check if response contains correct financial summary
      expect(ApiResponse.success).toHaveBeenCalledWith(
        res,
        expect.any(String),
        expect.objectContaining({
          summary: expect.objectContaining({
            subtotal: 31.98, // 2 * 15.99
            discount: 0,
            deliveryFee: 5.0, // standard shipping
            tax: 1.6, // 5% of 31.98
            totalAmount: 38.58,
            itemCount: 1,
          }),
        }),
        HTTP_STATUS_CODES.CREATED,
      );
    });
  });
});
