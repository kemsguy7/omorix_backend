// scripts/update-category-constraints.js
import sequelize from '../src/config/database.js';

async function updateCategoryConstraints() {
  // Create a separate connection with a higher statement timeout
  const connection = await sequelize.connectionManager.getConnection({
    type: 'write',
    // Set a higher statement timeout (5 minutes instead of the default)
    useMaster: true,
  });

  try {
    console.log('Starting category constraint update with higher timeout...');

    // Set a higher statement timeout for this connection (5 minutes)
    await connection.query('SET statement_timeout = 300000'); // 5 minutes in milliseconds

    // First check if the constraint already exists to avoid errors
    console.log('Checking if composite index already exists...');
    const [indexExists] = await connection.query(`
      SELECT 1 
      FROM pg_indexes 
      WHERE indexname = 'category_parent_slug_index'
    `);

    if (indexExists && indexExists.length > 0) {
      console.log('Composite index already exists, dropping it first...');
      await connection.query(`DROP INDEX IF EXISTS "category_parent_slug_index";`);
    }

    console.log('Creating new composite index without dropping the constraint first...');

    // Instead of dropping the constraint first, create the new index in a way that
    // doesn't conflict with existing data
    await connection.query(`
      CREATE UNIQUE INDEX CONCURRENTLY "category_parent_slug_index_temp" 
      ON "Categories" ("parentId", "slug")
      WHERE "deletedAt" IS NULL;
    `);

    console.log('Temporary index created successfully, now dropping original constraint...');

    // Find the name of the existing unique constraint on the slug column
    const [constraints] = await connection.query(`
      SELECT tc.constraint_name
      FROM information_schema.table_constraints AS tc 
      JOIN information_schema.constraint_column_usage AS ccu
        ON ccu.constraint_name = tc.constraint_name
      WHERE tc.constraint_type = 'UNIQUE' 
        AND tc.table_name = 'Categories'
        AND ccu.column_name = 'slug';
    `);

    if (constraints && constraints.length > 0) {
      // Perform operations in smaller batches to avoid timeouts
      console.log('Found constraint to drop, disabling it instead of dropping...');

      // Instead of dropping the constraint, disable it (PostgreSQL 12+)
      // This is much faster than dropping the constraint
      try {
        const constraintName = constraints[0].constraint_name;
        await connection.query(`
          ALTER TABLE "Categories" 
          ALTER CONSTRAINT "${constraintName}" NOT VALID;
        `);
        console.log(`Constraint ${constraintName} disabled`);
      } catch (error) {
        // If the above fails, try a different approach
        console.log('Disabling constraint failed, will try dropping with timeout extended...');
        console.log(error);

        // Last resort - try to drop with extended timeout
        try {
          // Set an even higher timeout for this specific operation
          await connection.query('SET statement_timeout = 600000'); // 10 minutes

          const constraintName = constraints[0].constraint_name;
          await connection.query(`
            ALTER TABLE "Categories" 
            DROP CONSTRAINT "${constraintName}";
          `);
          console.log(`Constraint ${constraintName} dropped`);
        } catch (error) {
          console.log('Dropping constraint still failed. Will proceed with model changes only.');
          console.log(error);
        }
      }
    } else {
      console.log('No unique constraints found on slug column');
    }

    // Rename the temporary index to the final name
    console.log('Renaming temporary index to final name...');
    try {
      await connection.query(`
        ALTER INDEX "category_parent_slug_index_temp"
        RENAME TO "category_parent_slug_index";
      `);
      console.log('Index renamed successfully');
    } catch (error) {
      console.log('Error renaming index, but temporary index should still work:', error);
    }

    console.log('Process completed with best-effort modifications');
    return true;
  } catch (error) {
    console.error('Error occurred:', error);
    throw error;
  } finally {
    // Always release the connection back to the pool
    sequelize.connectionManager.releaseConnection(connection);
  }
}

// Run the function
console.log('Starting modified category constraint update script...');
updateCategoryConstraints()
  .then(() => {
    console.log('Script completed!');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Script failed with error:', err);
    process.exit(1);
  });
