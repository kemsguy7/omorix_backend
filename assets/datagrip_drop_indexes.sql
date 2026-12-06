-- Reset practice indexes so baseline bench FAILs again (feat start).
-- Auto-commit ON in DataGrip. Run EACH statement alone (Cmd+Enter).
-- CONCURRENTLY cannot run inside a transaction.

DROP INDEX CONCURRENTLY IF EXISTS products_active_created_idx;
DROP INDEX CONCURRENTLY IF EXISTS products_active_price_idx;

-- Confirm they are gone (expect 0 rows):
SELECT indexname
FROM pg_indexes
WHERE tablename = 'Products'
  AND indexname IN (
    'products_active_created_idx',
    'products_active_price_idx'
  );
