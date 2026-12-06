/**
 * Seed synthetic catalog data for Dawn practice / recording.
 * Usage:
 *   node src/scripts/seedCatalog.js
 *
 * Env:
 *   DATABASE_URL (required)
 *   SEED_PRODUCTS (default 2500)
 *   SEED_RESET=true  -> truncate catalog tables first
 */
import dotenv from 'dotenv';
import { randomUUID } from 'crypto';
import sequelize from '../config/database.js';
import {
  Category,
  Product,
  ProductCategory,
  ProductVariant,
  ProductImage,
} from '../models/index.js';
import { PRODUCT_STATUS } from '../constants/constant.js';

dotenv.config();

const PRODUCT_COUNT = Number(process.env.SEED_PRODUCTS || 2500);
const RESET = process.env.SEED_RESET === 'true';

// ~12KB fake "image" payload so SELECT * on Products is expensive in list queries
const FAT_FEATURED = Buffer.alloc(9000, 7).toString('base64');
const TINY_IMAGE = Buffer.from('tiny-placeholder').toString('base64');

async function resetCatalog() {
  await sequelize.query('TRUNCATE TABLE "ProductImages", "ProductVariants", "ProductCategories", "Products", "Categories" RESTART IDENTITY CASCADE');
  console.log('Truncated catalog tables');
}

async function seed() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is missing');
  }

  console.log('Connecting...');
  await sequelize.authenticate();
  console.log('Creating/updating schema via sync()...');
  await sequelize.sync();

  if (RESET) {
    await resetCatalog();
  }

  const existing = await Product.count();
  if (existing > 100 && !RESET) {
    console.log(`Products already present (${existing}). Set SEED_RESET=true to rebuild.`);
    return;
  }

  const categoryDefs = [
    ['Men', 'men'],
    ['Women', 'women'],
    ['Kids', 'kids'],
    ['Accessories', 'accessories'],
    ['Shoes', 'shoes'],
    ['Sale', 'sale'],
    ['New Arrivals', 'new-arrivals'],
    ['Sportswear', 'sportswear'],
  ];

  const categories = [];
  for (const [name, slug] of categoryDefs) {
    const [row] = await Category.findOrCreate({
      where: { slug },
      defaults: {
        id: randomUUID(),
        name,
        slug,
        description: `${name} category`,
        isActive: true,
        displayOrder: categories.length,
      },
    });
    categories.push(row);
  }
  console.log(`Categories ready: ${categories.length}`);

  const batchSize = 100;
  let created = 0;

  for (let start = 0; start < PRODUCT_COUNT; start += batchSize) {
    const end = Math.min(start + batchSize, PRODUCT_COUNT);
    const products = [];
    const variants = [];
    const images = [];
    const links = [];

    for (let i = start; i < end; i++) {
      const id = randomUUID();
      const sku = `OMX-${String(i).padStart(6, '0')}`;
      const slug = `seed-product-${i}`;
      const price = (10 + (i % 190) + (i % 7) * 0.25).toFixed(2);
      const cat = categories[i % categories.length];

      products.push({
        id,
        name: `Seed Fashion Item ${i}`,
        slug,
        description: `Synthetic catalog row ${i} for latency testing. `.repeat(3),
        price,
        discountPercentage: i % 5 === 0 ? 10 : 0,
        stockQuantity: 20 + (i % 50),
        sku,
        isActive: PRODUCT_STATUS.ACTIVE,
        featuredImage: FAT_FEATURED,
        createdAt: new Date(Date.now() - i * 1000),
        updatedAt: new Date(),
      });

      variants.push(
        {
          id: randomUUID(),
          productId: id,
          size: 'M',
          color: 'Black',
          material: 'Cotton',
          price,
          sku: `${sku}-M-BLK`,
        },
        {
          id: randomUUID(),
          productId: id,
          size: 'L',
          color: 'Navy',
          material: 'Cotton',
          price,
          sku: `${sku}-L-NVY`,
        },
      );

      images.push({
        id: randomUUID(),
        productId: id,
        imageData: TINY_IMAGE,
        mimeType: 'image/png',
        displayOrder: 0,
        isDefault: true,
      });

      links.push({
        productId: id,
        categoryId: cat.id,
        isPrimary: true,
      });
    }

    await Product.bulkCreate(products);
    await ProductVariant.bulkCreate(variants);
    await ProductImage.bulkCreate(images);
    await ProductCategory.bulkCreate(links);
    created += products.length;
    console.log(`Seeded products ${created}/${PRODUCT_COUNT}`);
  }

  const total = await Product.count();
  console.log(`Done. Product count = ${total}`);
}

seed()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close();
  });
