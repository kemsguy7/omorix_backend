-- Apply after choosing indexes (non-blocking).
-- CONCURRENTLY avoids long exclusive locks on a shared host.
-- IMPORTANT: Auto-commit ON in DataGrip. CONCURRENTLY cannot run inside a transaction.
-- Run each CREATE INDEX alone (Cmd+Enter), then the EXPLAIN.

CREATE INDEX CONCURRENTLY IF NOT EXISTS products_active_created_idx
  ON "Products" ("isActive", "createdAt" DESC)
  WHERE "deletedAt" IS NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS products_active_price_idx
  ON "Products" ("isActive", "price")
  WHERE "deletedAt" IS NULL;

-- Expect Index Scan (not Seq Scan) on products_active_created_idx
EXPLAIN (ANALYZE, BUFFERS)
SELECT
  "id", "name", "slug", "description", "price", "discountPercentage",
  "stockQuantity", "sku", "isActive", "createdAt", "updatedAt", "deletedAt"
FROM "Products" AS "Product"
WHERE "Product"."isActive" = 'active'
  AND "Product"."deletedAt" IS NULL
ORDER BY "Product"."createdAt" DESC
LIMIT 50 OFFSET 0;
