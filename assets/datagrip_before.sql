-- Open this file in DataGrip (File → Open). Do NOT paste from Terminal.
-- Attach your Supabase data source at the top of the editor.
-- Run ONE statement at a time: put cursor inside it → Cmd+Enter.
-- For the real Sequelize query EXPLAIN, open datagrip_sequelize_logged.sql instead.
-- Goal: show Seq Scan / fat vs slim width before the fix.

-- 1) How fat is the Products table because of featuredImage?
SELECT
  pg_size_pretty(pg_total_relation_size('"Products"')) AS products_total,
  pg_size_pretty(pg_relation_size('"Products"')) AS products_table,
  COUNT(*) AS product_rows
FROM "Products";

-- 2) Average featuredImage size (bytes of text)
SELECT
  ROUND(AVG(LENGTH("featuredImage"))) AS avg_featured_chars,
  MAX(LENGTH("featuredImage")) AS max_featured_chars
FROM "Products"
WHERE "featuredImage" IS NOT NULL;

-- 3) Typical list query shape WITHOUT excluding featuredImage (SLOW)
EXPLAIN (ANALYZE, BUFFERS)
SELECT "Product".*
FROM "Products" AS "Product"
WHERE "Product"."isActive" = 'active'
  AND "Product"."deletedAt" IS NULL
ORDER BY "Product"."createdAt" DESC
LIMIT 50 OFFSET 0;

-- 4) Same query but excluding fat column (what optimized Sequelize attributes do)
EXPLAIN (ANALYZE, BUFFERS)
SELECT
  "id", "name", "slug", "description", "price", "discountPercentage",
  "stockQuantity", "sku", "isActive", "createdAt", "updatedAt", "deletedAt"
FROM "Products" AS "Product"
WHERE "Product"."isActive" = 'active'
  AND "Product"."deletedAt" IS NULL
ORDER BY "Product"."createdAt" DESC
LIMIT 50 OFFSET 0;

-- 5) Useful index for active + createdAt sort (apply after diagnosis; see datagrip_after_index.sql)
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS products_active_created_idx
--   ON "Products" ("isActive", "createdAt" DESC)
--   WHERE "deletedAt" IS NULL;
