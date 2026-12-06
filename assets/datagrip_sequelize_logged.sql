-- Real Sequelize SQL captured from LOG_SQL for GET /api/products?limit=50.
-- Open in DataGrip → attach Supabase data source → Cmd+Enter on EXPLAIN.
-- Includes featuredImage plus joins to categories, variants, and images.

EXPLAIN (ANALYZE, BUFFERS)
SELECT "Product".*,
  "categories"."id" AS "categories.id",
  "categories"."name" AS "categories.name",
  "categories"."slug" AS "categories.slug",
  "categories"."description" AS "categories.description",
  "categories"."parentId" AS "categories.parentId",
  "categories"."image" AS "categories.image",
  "categories"."isActive" AS "categories.isActive",
  "categories"."displayOrder" AS "categories.displayOrder",
  "categories"."createdAt" AS "categories.createdAt",
  "categories"."updatedAt" AS "categories.updatedAt",
  "categories"."deletedAt" AS "categories.deletedAt",
  "variants"."id" AS "variants.id",
  "variants"."productId" AS "variants.productId",
  "variants"."size" AS "variants.size",
  "variants"."color" AS "variants.color",
  "variants"."material" AS "variants.material",
  "variants"."additionalAttributes" AS "variants.additionalAttributes",
  "variants"."price" AS "variants.price",
  "variants"."stockQuantity" AS "variants.stockQuantity",
  "variants"."sku" AS "variants.sku",
  "variants"."createdAt" AS "variants.createdAt",
  "variants"."updatedAt" AS "variants.updatedAt",
  "variants"."deletedAt" AS "variants.deletedAt",
  "images"."id" AS "images.id",
  "images"."displayOrder" AS "images.displayOrder",
  "images"."isDefault" AS "images.isDefault",
  "images"."mimeType" AS "images.mimeType"
FROM (
  SELECT
    "Product"."id",
    "Product"."name",
    "Product"."slug",
    "Product"."description",
    "Product"."price",
    "Product"."discountPercentage",
    "Product"."stockQuantity",
    "Product"."sku",
    "Product"."isActive",
    "Product"."featuredImage",
    "Product"."createdAt",
    "Product"."updatedAt",
    "Product"."deletedAt"
  FROM "Products" AS "Product"
  WHERE "Product"."isActive" = 'active'
  ORDER BY "Product"."createdAt" DESC
  LIMIT 50 OFFSET 0
) AS "Product"
LEFT OUTER JOIN (
  "ProductCategories" AS "categories->ProductCategory"
  INNER JOIN "Categories" AS "categories"
    ON "categories"."id" = "categories->ProductCategory"."categoryId"
   AND ("categories->ProductCategory"."deletedAt" IS NULL)
) ON "Product"."id" = "categories->ProductCategory"."productId"
  AND ("categories"."deletedAt" IS NULL)
LEFT OUTER JOIN "ProductVariants" AS "variants"
  ON "Product"."id" = "variants"."productId"
 AND ("variants"."deletedAt" IS NULL)
LEFT OUTER JOIN "ProductImages" AS "images"
  ON "Product"."id" = "images"."productId"
 AND ("images"."deletedAt" IS NULL)
ORDER BY "Product"."createdAt" DESC;
