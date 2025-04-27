import sequelize from '../config/database.js';
import {
  Cart,
  CartItem,
  Product,
  ProductVariant,
  Order,
  OrderItem,
  User,
  ProductImage,
} from '../models/index.js';
import ApiResponse from '../utils/ApiResponse.js';
import {
  HTTP_STATUS_CODES,
  ERROR_MESSAGES,
  ORDER_STATUS,
  CART_STATUS,
  PAYMENT_METHODS,
  SHIPPING_METHODS,
  PAYMENT_STATUS,
  SHIPPING_FEES,
} from '../constants/constant.js';
import { sendOrderConfirmationEmail } from '../services/emailService.js';


// Corrected getCartItems helper function
async function getCartItems(cartId) {
  try {
    const items = await CartItem.findAll({
      where: { cartId },
      include: [
        {
          model: Product,
          as: 'product',
          include: [
            {
              model: ProductVariant,
              as: 'variants',
              required: false,
            },
            {
              model: ProductImage,
              as: 'images',
              attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
              required: false,
            }
          ],
        },
      ],
    });
    
    if (!items.length) {
      console.warn(`No items found for cartId: ${cartId}`);
    }
    
    return items;
  } catch (error) {
    console.error('Error in getCartItems:', error.message, error.stack);
    return [];
  }
}

// Improved getCart function with sessionId consistency
export const getCart = async (req, res, next) => {
  try {
    let cart;
    
    // Check if the user is authenticated
    if (req.user && req.user.id) {
      console.log('GetCart - Authenticated user:', req.user.id);
      
      // Find or create a cart for the authenticated user
      const activeCarts = await Cart.findAll({
        where: { userId: req.user.id, status: CART_STATUS.ACTIVE },
        order: [['createdAt', 'ASC']],
      });
      
      cart = activeCarts.length
        ? activeCarts[0]
        : await Cart.create({
            userId: req.user.id,
            sessionId: null,
            status: CART_STATUS.ACTIVE,
            expiryDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          });
    } else {
      // Handle guest users with session
      // Ensure we use the same sessionId consistently
      const sessionId = req.session?.id || req.cookies?.sessionId || 'guest-session';
      console.log('GetCart - Guest user with session:', sessionId);
      
      const activeCarts = await Cart.findAll({
        where: { sessionId, status: CART_STATUS.ACTIVE },
        order: [['createdAt', 'ASC']],
      });
      
      cart = activeCarts.length
        ? activeCarts[0]
        : await Cart.create({
            userId: null,
            sessionId,
            status: CART_STATUS.ACTIVE,
            expiryDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          });
          
      // Set a cookie with the sessionId if it wasn't already there
      if (!req.cookies?.sessionId) {
        res.cookie('sessionId', sessionId, { 
          maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
          httpOnly: true 
        });
      }
    }

    console.log(`Cart found/created with ID: ${cart.id}, UserId: ${cart.userId}, SessionId: ${cart.sessionId}`);

    // Improved query to fetch all cart items with their complete data
    const cartItems = await CartItem.findAll({
      where: { cartId: cart.id },
      include: [
        {
          model: Product,
          as: 'product',
          include: [
            { 
              model: ProductVariant, 
              as: 'variants', 
              required: false 
            },
            {
              model: ProductImage,
              as: 'images',
              attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
              required: false,
            },
          ],
        },
      ],
    });

    console.log(`Found ${cartItems.length} items in cart ${cart.id}`);

    // Format the cart items with proper image URLs
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const formattedItems = cartItems.map((item) => {
      // Skip if product is null (shouldn't happen, but just in case)
      if (!item.product) {
        console.warn(`CartItem ${item.id} has no associated product`);
        return null;
      }

      const product = item.product;
      
      // Find the matching variant if there is one
      const variant = item.variantId && product.variants && product.variants.length > 0
        ? product.variants.find(v => v.id === item.variantId)
        : null;

      // Get default image if available
      let imageUrl = null;
      if (product.images && product.images.length > 0) {
        const defaultImage = product.images.find(img => img.isDefault) || product.images[0];
        imageUrl = `${baseUrl}/api/products/images/${defaultImage.id}`;
      }

      return {
        id: item.id,
        cartId: item.cartId,
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        unitPrice: parseFloat(item.unitPrice || (variant ? variant.price : product.price)),
        addedAt: item.addedAt,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        product: {
          id: product.id,
          name: product.name,
          slug: product.slug,
          description: product.description,
          price: parseFloat(product.price),
          discountPercentage: product.discountPercentage || 0,
          stockQuantity: product.stockQuantity,
          sku: product.sku,
          isActive: product.isActive,
          imageUrl: imageUrl,
          featuredImageUrl: imageUrl,
          createdAt: product.createdAt,
          updatedAt: product.updatedAt,
          variants: variant
            ? [
                {
                  id: variant.id,
                  productId: variant.productId,
                  size: variant.size,
                  color: variant.color,
                  material: variant.material,
                  additionalAttributes: variant.additionalAttributes || null,
                  price: parseFloat(variant.price || product.price),
                  stockQuantity: variant.stockQuantity || null,
                  sku: variant.sku,
                  createdAt: variant.createdAt,
                  updatedAt: variant.updatedAt,
                },
              ]
            : [],
        },
      };
    }).filter(Boolean); // Remove any null items

    // Calculate cart summary
    const subtotal = formattedItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    const discount = 0;
    const shipping = 0;
    const tax = 0; // No tax as requested
    const grandTotal = subtotal - discount + shipping + tax;

    // Prepare response
    const response = {
      cart: {
        id: cart.id,
        userId: cart.userId,
        sessionId: cart.sessionId,
        status: cart.status,
        expiryDate: cart.expiryDate,
        createdAt: cart.createdAt,
        updatedAt: cart.updatedAt,
      },
      items: formattedItems,
      summary: {
        subtotal: parseFloat(subtotal.toFixed(2)),
        discount: parseFloat(discount.toFixed(2)),
        shipping: parseFloat(shipping.toFixed(2)),
        tax: parseFloat(tax.toFixed(2)),
        grandTotal: parseFloat(grandTotal.toFixed(2)),
        itemCount: formattedItems.length,
      },
    };

    return ApiResponse.success(res, 'Cart retrieved successfully', response);
  } catch (error) {
    console.error('Error in getCart:', error.message, error.stack);
    next(error);
  }
};


// Improved addToCart function with consistent sessionId handling
export const addToCart = async (req, res, next) => {
  const { productId, variantId, quantity } = req.body;
  let t;
  try {
    t = await sequelize.transaction();

    if (!productId) throw new Error('productId is required');
    if (quantity <= 0) throw new Error('Quantity must be positive');

    let cart;
    if (req.user && req.user.id) {
      cart = await Cart.findOne({
        where: { userId: req.user.id, status: CART_STATUS.ACTIVE },
        order: [['createdAt', 'ASC']],
        transaction: t,
      });
      if (!cart) {
        cart = await Cart.create(
          {
            userId: req.user.id,
            sessionId: null,
            status: CART_STATUS.ACTIVE,
            expiryDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          },
          { transaction: t },
        );
      }
    } else {
      // Use the same sessionId approach for consistency
      const sessionId = req.session?.id || req.cookies?.sessionId || 'guest-session';
      
      cart = await Cart.findOne({
        where: { sessionId, status: CART_STATUS.ACTIVE },
        order: [['createdAt', 'ASC']],
        transaction: t,
      });
      
      if (!cart) {
        cart = await Cart.create(
          {
            userId: null,
            sessionId,
            status: CART_STATUS.ACTIVE,
            expiryDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          },
          { transaction: t },
        );
      }
      
      // Set a cookie with the sessionId if it wasn't already there
      if (!req.cookies?.sessionId) {
        res.cookie('sessionId', sessionId, { 
          maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
          httpOnly: true 
        });
      }
    }

    const product = await Product.findByPk(productId, {
      transaction: t,
      include: [
        {
          model: ProductImage,
          as: 'images',
          attributes: ['id', 'isDefault', 'mimeType'],
          where: { isDefault: true },
          required: false,
        },
      ],
    });

    if (!product) throw new Error(ERROR_MESSAGES.PRODUCT_NOT_FOUND);

    if (product.stockQuantity < quantity) {
      throw new Error('Insufficient stock for product');
    }

    let unitPrice;
    if (variantId) {
      const productVariant = await ProductVariant.findByPk(variantId, { transaction: t });
      if (!productVariant || productVariant.productId !== productId) {
        throw new Error('Invalid product variant');
      }
      unitPrice = parseFloat(productVariant.price || product.price);
    } else {
      unitPrice = parseFloat(product.price);
    }

    if (isNaN(unitPrice) || unitPrice <= 0) {
      throw new Error(`Invalid price for product: ${unitPrice}`);
    }

    const existingItem = await CartItem.findOne({
      where: { cartId: cart.id, productId, variantId: variantId || null },
      transaction: t,
    });

    if (existingItem) {
      const totalQuantity = existingItem.quantity + quantity;
      if (product.stockQuantity < totalQuantity) {
        throw new Error('Insufficient stock for product');
      }
      await existingItem.update({ quantity: totalQuantity, unitPrice }, { transaction: t });
    } else {
      await CartItem.create(
        {
          cartId: cart.id,
          productId,
          variantId: variantId || null,
          quantity,
          unitPrice,
          addedAt: new Date(),
        },
        { transaction: t },
      );
    }

    await t.commit();

    // Get updated cart with proper image URL handling
    const cartItems = await CartItem.findAll({
      where: { cartId: cart.id },
      include: [
        {
          model: Product,
          as: 'product',
          include: [
            { model: ProductVariant, as: 'variants', required: false },
            {
              model: ProductImage,
              as: 'images',
              attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
              required: false,
              where: { isDefault: true },
            },
          ],
        },
      ],
    });

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const formattedItems = cartItems.map((item) => {
      const product = item.product;
      const variant = item.variantId ? product.variants.find((v) => v.id === item.variantId) : null;

      // Get default image if available
      let imageUrl = null;
      if (product.images && product.images.length > 0) {
        const defaultImage = product.images.find((img) => img.isDefault) || product.images[0];
        imageUrl = `${baseUrl}/api/products/images/${defaultImage.id}`;
      }

      return {
        id: item.id,
        cartId: item.cartId,
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        unitPrice: parseFloat(item.unitPrice),
        addedAt: item.addedAt,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        product: {
          id: product.id,
          name: product.name,
          slug: product.slug,
          description: product.description,
          price: parseFloat(product.price),
          discountPercentage: product.discountPercentage || 0,
          stockQuantity: product.stockQuantity,
          sku: product.sku,
          isActive: product.isActive,
          imageUrl: imageUrl, // Use this instead of the base64 data
          featuredImageUrl: imageUrl, // Use this instead of featuredImage
          createdAt: product.createdAt,
          updatedAt: product.updatedAt,
          variants: variant
            ? [
                {
                  id: variant.id,
                  productId: variant.productId,
                  size: variant.size,
                  color: variant.color,
                  material: variant.material,
                  additionalAttributes: variant.additionalAttributes || null,
                  price: parseFloat(variant.price || product.price),
                  stockQuantity: null,
                  sku: variant.sku,
                  createdAt: variant.createdAt,
                  updatedAt: variant.updatedAt,
                },
              ]
            : [],
        },
      };
    });

    const subtotal = formattedItems.reduce(
      (sum, item) => sum + parseFloat(item.unitPrice) * item.quantity,
      0,
    );
    const discount = 0;
    const shipping = 0;
    const tax = 0; // No tax as requested
    const grandTotal = subtotal - discount + shipping + tax;

    return ApiResponse.success(res, 'Item added to cart', {
      cartItems: formattedItems,
      summary: {
        subtotal: parseFloat(subtotal.toFixed(2)),
        discount: parseFloat(discount.toFixed(2)),
        shipping: parseFloat(shipping.toFixed(2)),
        tax: parseFloat(tax.toFixed(2)),
        grandTotal: parseFloat(grandTotal.toFixed(2)),
        itemCount: formattedItems.length,
      },
    });
  } catch (error) {
    if (t && !t.finished) await t.rollback();
    console.error('Error in addToCart:', error.message, error.stack);
    next(error);
  }
};

// Improved updateCart function with consistent sessionId handling
export const updateCart = async (req, res, next) => {
  const { items } = req.body;
  const t = await sequelize.transaction();
  try {
    let cart;

    if (req.user && req.user.id) {
      // Authenticated user
      cart = await Cart.findOne({
        where: { userId: req.user.id, status: CART_STATUS.ACTIVE },
        transaction: t,
      });
    } else {
      // Guest user with consistent sessionId handling
      const sessionId = req.session?.id || req.cookies?.sessionId || 'guest-session';
      cart = await Cart.findOne({
        where: { sessionId, status: CART_STATUS.ACTIVE },
        transaction: t,
      });
      
      // Set a cookie with the sessionId if it wasn't already there
      if (!req.cookies?.sessionId) {
        res.cookie('sessionId', sessionId, { 
          maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
          httpOnly: true 
        });
      }
    }

    if (!cart) {
      throw new Error(ERROR_MESSAGES.CART_NOT_FOUND || 'Shopping cart not found');
    }

    for (const item of items) {
      const product = await Product.findByPk(item.productId, {
        transaction: t,
        include: [
          {
            model: ProductImage,
            as: 'images',
            attributes: ['id', 'isDefault', 'mimeType'],
            required: false,
            where: { isDefault: true },
          },
        ],
      });

      if (!product) throw new Error(ERROR_MESSAGES.PRODUCT_NOT_FOUND);

      if (product.stockQuantity < item.quantity) {
        throw new Error(`Insufficient stock for product ${product.name}`);
      }

      let unitPrice = product.price;
      if (item.variantId) {
        const variant = await ProductVariant.findByPk(item.variantId, { transaction: t });
        if (!variant || variant.productId !== item.productId) {
          throw new Error('Invalid product variant');
        }
        unitPrice = parseFloat(variant.price || product.price);
      }
      unitPrice = parseFloat(unitPrice);

      const existingItem = await CartItem.findOne({
        where: { cartId: cart.id, productId: item.productId, variantId: item.variantId || null },
        transaction: t,
      });

      if (existingItem) {
        await existingItem.update({ quantity: item.quantity, unitPrice }, { transaction: t });
      } else {
        await CartItem.create(
          {
            cartId: cart.id,
            productId: item.productId,
            variantId: item.variantId || null,
            quantity: item.quantity,
            unitPrice,
            addedAt: new Date(),
          },
          { transaction: t },
        );
      }
    }

    await t.commit();

    // Get updated cart with proper image URL handling
    const cartItems = await CartItem.findAll({
      where: { cartId: cart.id },
      include: [
        {
          model: Product,
          as: 'product',
          include: [
            { model: ProductVariant, as: 'variants', required: false },
            {
              model: ProductImage,
              as: 'images',
              attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
              required: false,
              where: { isDefault: true },
            },
          ],
        },
      ],
    });

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const formattedItems = cartItems.map((item) => {
      const product = item.product;
      const variant = item.variantId ? product.variants.find((v) => v.id === item.variantId) : null;

      // Get default image if available
      let imageUrl = null;
      if (product.images && product.images.length > 0) {
        const defaultImage = product.images.find((img) => img.isDefault) || product.images[0];
        imageUrl = `${baseUrl}/api/products/images/${defaultImage.id}`;
      }

      return {
        id: item.id,
        cartId: item.cartId,
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        unitPrice: parseFloat(item.unitPrice),
        addedAt: item.addedAt,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        product: {
          id: product.id,
          name: product.name,
          slug: product.slug,
          description: product.description,
          price: parseFloat(product.price),
          discountPercentage: product.discountPercentage || 0,
          stockQuantity: product.stockQuantity,
          sku: product.sku,
          isActive: product.isActive,
          imageUrl: imageUrl, // Use this instead of the base64 data
          featuredImageUrl: imageUrl, // Use this instead of featuredImage
          createdAt: product.createdAt,
          updatedAt: product.updatedAt,
          variants: variant
            ? [
                {
                  id: variant.id,
                  productId: variant.productId,
                  size: variant.size,
                  color: variant.color,
                  material: variant.material,
                  additionalAttributes: variant.additionalAttributes || null,
                  price: parseFloat(variant.price || product.price),
                  stockQuantity: null,
                  sku: variant.sku,
                  createdAt: variant.createdAt,
                  updatedAt: variant.updatedAt,
                },
              ]
            : [],
        },
      };
    });

    const subtotal = formattedItems.reduce(
      (sum, item) => sum + parseFloat(item.unitPrice) * item.quantity,
      0,
    );
    const discount = 0;
    const shipping = 0;
    const tax = 0; // No tax as requested
    const grandTotal = subtotal - discount + shipping + tax;

    return ApiResponse.success(res, 'Cart updated', {
      cartItems: formattedItems,
      summary: {
        subtotal: parseFloat(subtotal.toFixed(2)),
        discount: parseFloat(discount.toFixed(2)),
        shipping: parseFloat(shipping.toFixed(2)),
        tax: parseFloat(tax.toFixed(2)),
        grandTotal: parseFloat(grandTotal.toFixed(2)),
        itemCount: formattedItems.length,
      },
    });
  } catch (error) {
    if (t && !t.finished) await t.rollback();
    console.error('Error in updateCart:', error.message, error.stack);
    next(error);
  }
};

// Improved removeFromCart function with guest user support
export const removeFromCart = async (req, res, next) => {
  const { productId, variantId } = req.body;
  try {
    let cart;

    if (req.user && req.user.id) {
      // Authenticated user
      cart = await Cart.findOne({ 
        where: { userId: req.user.id, status: CART_STATUS.ACTIVE } 
      });
    } else {
      // Guest user with consistent sessionId handling
      const sessionId = req.session?.id || req.cookies?.sessionId || 'guest-session';
      cart = await Cart.findOne({ 
        where: { sessionId, status: CART_STATUS.ACTIVE } 
      });
      
      // Set a cookie with the sessionId if it wasn't already there
      if (!req.cookies?.sessionId) {
        res.cookie('sessionId', sessionId, { 
          maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
          httpOnly: true 
        });
      }
    }

    if (!cart) throw new Error(ERROR_MESSAGES.CART_NOT_FOUND);

    const item = await CartItem.findOne({
      where: { cartId: cart.id, productId, variantId: variantId || null },
    });
    
    if (!item) throw new Error(ERROR_MESSAGES.CART_ITEM_NOT_FOUND);

    await item.destroy();
    
    // Get updated cart items for response
    const updatedItems = await CartItem.findAll({
      where: { cartId: cart.id },
      include: [
        {
          model: Product,
          as: 'product',
          include: [
            { model: ProductVariant, as: 'variants', required: false },
            {
              model: ProductImage,
              as: 'images',
              attributes: ['id', 'displayOrder', 'isDefault', 'mimeType'],
              required: false,
            },
          ],
        },
      ],
    });
    
    // Format and calculate summary
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const formattedItems = updatedItems.map((item) => {
      const product = item.product;
      const variant = item.variantId && product.variants && product.variants.length > 0
        ? product.variants.find(v => v.id === item.variantId)
        : null;

      // Get default image if available
      let imageUrl = null;
      if (product.images && product.images.length > 0) {
        const defaultImage = product.images.find(img => img.isDefault) || product.images[0];
        imageUrl = `${baseUrl}/api/products/images/${defaultImage.id}`;
      }

      return {
        id: item.id,
        cartId: item.cartId,
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        unitPrice: parseFloat(item.unitPrice),
        addedAt: item.addedAt,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        product: {
          id: product.id,
          name: product.name,
          slug: product.slug,
          description: product.description,
          price: parseFloat(product.price),
          discountPercentage: product.discountPercentage || 0,
          stockQuantity: product.stockQuantity,
          sku: product.sku,
          isActive: product.isActive,
          imageUrl: imageUrl,
          featuredImageUrl: imageUrl,
          createdAt: product.createdAt,
          updatedAt: product.updatedAt,
          variants: variant
            ? [
                {
                  id: variant.id,
                  productId: variant.productId,
                  size: variant.size,
                  color: variant.color,
                  material: variant.material,
                  additionalAttributes: variant.additionalAttributes || null,
                  price: parseFloat(variant.price || product.price),
                  stockQuantity: variant.stockQuantity || null,
                  sku: variant.sku,
                  createdAt: variant.createdAt,
                  updatedAt: variant.updatedAt,
                },
              ]
            : [],
        },
      };
    });
    
    const subtotal = formattedItems.reduce(
      (sum, item) => sum + parseFloat(item.unitPrice) * item.quantity,
      0,
    );
    
    return ApiResponse.success(res, 'Item removed from cart', {
      cartItems: formattedItems,
      summary: {
        subtotal: parseFloat(subtotal.toFixed(2)),
        discount: 0,
        shipping: 0,
        tax: 0, // No tax as requested
        grandTotal: subtotal,
        itemCount: formattedItems.length,
      },
    });
  } catch (error) {
    console.error('Error in removeFromCart:', error.message, error.stack);
    next(error);
  }
};

// Improved checkout function with no tax calculation and fixed ProductImage query
export const checkout = async (req, res, next) => {
  const {
    firstName,
    lastName,
    phone,
    email,
    deliveryAddress,
    city,
    postCode,
    country,
    paymentMethod: rawPaymentMethod,
    shippingMethod,
  } = req.body;

  const t = await sequelize.transaction();
  try {
    let cart;
    let userEmail;

    const validPaymentMethods = Object.values(PAYMENT_METHODS);
    const paymentMethod = validPaymentMethods.find(
      (method) => method.toLowerCase() === rawPaymentMethod?.toLowerCase(),
    )
      ? rawPaymentMethod.toLowerCase()
      : PAYMENT_METHODS.PAYPAL || 'paypal';

    if (req.user && req.user.id) {
      cart = await Cart.findOne({
        where: { userId: req.user.id, status: CART_STATUS.ACTIVE },
        transaction: t,
      });
      
      if (!cart) {
        cart = await Cart.create(
          {
            userId: req.user.id,
            status: CART_STATUS.ACTIVE,
            expiryDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          },
          { transaction: t },
        );
      }
      
      const user = await User.findByPk(req.user.id, { attributes: ['email'], transaction: t });
      userEmail = user.email;
    } else {
      // Guest user with consistent sessionId handling
      const sessionId = req.session?.id || req.cookies?.sessionId || 'guest-session';
      
      cart = await Cart.findOne({
        where: { sessionId, status: CART_STATUS.ACTIVE },
        transaction: t,
      });
      
      if (!cart) {
        cart = await Cart.create(
          {
            sessionId,
            status: CART_STATUS.ACTIVE,
            expiryDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          },
          { transaction: t },
        );
      }
      
      if (!email) throw new Error('Email is required for guest checkout');
      userEmail = email;
      
      // Set a cookie with the sessionId if it wasn't already there
      if (!req.cookies?.sessionId) {
        res.cookie('sessionId', sessionId, { 
          maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
          httpOnly: true 
        });
      }
    }

    if (!cart) throw new Error(ERROR_MESSAGES.CART_NOT_FOUND);

    const items = await CartItem.findAll({ 
      where: { cartId: cart.id }, 
      transaction: t 
    });
    
    if (!items.length) throw new Error(ERROR_MESSAGES.CART_EMPTY);

    console.log(`Found ${items.length} items in cart ${cart.id} for checkout.`);

    const productIds = items.map((item) => item.productId);
    const variantIds = items.map((item) => item.variantId).filter(Boolean);
    
    const [products, variants] = await Promise.all([
      Product.findAll({ 
        where: { id: productIds },
        include: [
          {
            model: ProductImage,
            as: 'images',
            attributes: ['id', 'isDefault'], // Removed 'url' attribute which doesn't exist
            where: { isDefault: true },
            required: false,
            limit: 1,
          },
        ],
        transaction: t 
      }),
      ProductVariant.findAll({ 
        where: { id: variantIds }, 
        transaction: t 
      }),
    ]);

    const productMap = new Map(products.map((product) => [product.id, product]));
    const variantMap = new Map(variants.map((variant) => [variant.id, variant]));

    let subtotal = 0;
    const orderItemsDetails = [];
    
    for (const item of items) {
      const product = productMap.get(item.productId);
      if (!product) {
        throw new Error(`Product not found: ${item.productId}`);
      }
      
      const variant = item.variantId ? variantMap.get(item.variantId) : null;
      
      if (product.stockQuantity < item.quantity) {
        throw new Error(`Insufficient stock for product ${product.name} (available: ${product.stockQuantity})`);
      }

      const unitPrice = variant
        ? parseFloat(variant.price || product.price)
        : parseFloat(product.price);
        
      if (isNaN(unitPrice)) throw new Error(`Invalid price for product ${product.name}`);

      subtotal += unitPrice * item.quantity;
      orderItemsDetails.push({
        name: product.name,
        quantity: item.quantity,
        unitPrice: unitPrice.toFixed(2),
        total: (unitPrice * item.quantity).toFixed(2),
      });
    }

    const deliveryFee =
      shippingMethod && SHIPPING_FEES[shippingMethod] !== undefined
        ? parseFloat(SHIPPING_FEES[shippingMethod])
        : 0.0;
    const discount = 0.0;
    // No tax calculation as requested
    const tax = 0.0;
    const totalAmount = subtotal - discount + deliveryFee + tax;
    const orderNumber = `ORD-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

    console.log(`Creating order with total: ${totalAmount.toFixed(2)}, tax: ${tax.toFixed(2)}`);

    const order = await Order.create(
      {
        userId: req.user?.id || null,
        orderNumber,
        status: ORDER_STATUS.PENDING,
        totalAmount,
        subtotal,
        tax, // Explicitly set to 0
        deliveryFee,
        discount,
        firstName,
        lastName,
        deliveryAddress,
        city,
        postCode,
        country,
        phone,
        paymentMethod,
        paymentStatus: PAYMENT_STATUS.PENDING,
        shippingMethod: shippingMethod || null,
        email: userEmail,
        processedAt: new Date(),
      },
      { transaction: t },
    );

    const orderItems = items.map((item) => {
      const product = productMap.get(item.productId);
      const variant = item.variantId ? variantMap.get(item.variantId) : null;
      const unitPrice = variant
        ? parseFloat(variant.price || product.price)
        : parseFloat(product.price);
        
      // Get product image
      const productImage = product.images && product.images.length > 0 
        ? product.images[0] 
        : null;

      return {
        orderId: order.id,
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        unitPrice,
        subtotal: unitPrice * item.quantity,
        productSnapshot: {
          name: product.name,
          price: unitPrice,
          imageId: productImage ? productImage.id : null,
          variant: variant ? { size: variant.size, color: variant.color } : null,
        },
      };
    });

    await OrderItem.bulkCreate(orderItems, { transaction: t });

    // Update Product stock only
    await Promise.all(
      items.map(async ({ productId, quantity }) => {
        await Product.update(
          { stockQuantity: sequelize.literal(`"stockQuantity" - ${quantity}`) },
          { where: { id: productId }, transaction: t },
        );
      }),
    );

    await Cart.update(
      { status: CART_STATUS.CONVERTED },
      { where: { id: cart.id }, transaction: t },
    );
    await CartItem.destroy({ where: { cartId: cart.id }, transaction: t });

    await t.commit();

    let paypalOrderData = null;
    if (paymentMethod === PAYMENT_METHODS.PAYPAL) {
      try {
        const orderWithItems = await Order.findByPk(order.id, {
          include: [{ model: OrderItem, as: 'items' }],
        });

        const paypalOrderInfo = {
          id: orderWithItems.id,
          orderNumber: orderWithItems.orderNumber,
          totalAmount: parseFloat(orderWithItems.totalAmount),
          subtotal: parseFloat(orderWithItems.subtotal),
          tax: 0.0, // Explicitly set to 0 for PayPal
          deliveryFee: parseFloat(orderWithItems.deliveryFee || 0),
          discount: parseFloat(orderWithItems.discount || 0),
          firstName: orderWithItems.firstName,
          lastName: orderWithItems.lastName,
          deliveryAddress: orderWithItems.deliveryAddress,
          city: orderWithItems.city,
          postCode: orderWithItems.postCode,
          items: orderWithItems.items.map((item) => ({
            productId: item.productId,
            name: item.productSnapshot?.name || `Product ID: ${item.productId}`,
            unitPrice: parseFloat(item.unitPrice),
            quantity: item.quantity,
          })),
        };

        const paypalService = await import('../services/paypalService.js');
        paypalOrderData = await paypalService.createPayPalOrder(paypalOrderInfo);

        await Order.update({ paypalOrderId: paypalOrderData.id }, { where: { id: order.id } });
      } catch (paypalError) {
        console.error('PayPal order creation error:', paypalError);
      }
    } else {
      try {
        const orderWithItems = await Order.findByPk(order.id, {
          include: [{ model: OrderItem, as: 'items' }],
        });
        await sendOrderConfirmationEmail(userEmail, orderWithItems, orderWithItems.items);
      } catch (emailError) {
        console.error('Error sending order confirmation email:', emailError);
      }
    }

    const financialSummary = {
      subtotal: parseFloat(subtotal.toFixed(2)),
      discount: parseFloat(discount.toFixed(2)),
      deliveryFee: parseFloat(deliveryFee.toFixed(2)),
      tax: 0.0, // Always 0 tax in summary
      totalAmount: parseFloat(totalAmount.toFixed(2)),
      itemCount: items.length,
    };

    if (paymentMethod === PAYMENT_METHODS.PAYPAL && paypalOrderData) {
      return ApiResponse.success(
        res,
        'Checkout successful - Redirecting to PayPal',
        {
          orderId: order.id,
          orderNumber: order.orderNumber,
          summary: financialSummary,
          paypal: {
            orderId: paypalOrderData.id,
            approvalUrl: paypalOrderData.links.find((link) => link.rel === 'approve').href,
          },
        },
        HTTP_STATUS_CODES.CREATED,
      );
    } else {
      return ApiResponse.success(
        res,
        'Checkout successful',
        {
          orderId: order.id,
          orderNumber: order.orderNumber,
          summary: financialSummary,
        },
        HTTP_STATUS_CODES.CREATED,
      );
    }
  } catch (error) {
    await t.rollback();
    console.error('Checkout error:', error);
    next(error);
  }
};