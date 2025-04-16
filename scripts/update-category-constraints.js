// scripts/update-category-constraints.js
import sequelize from '../src/config/database.js';

async function updateCategoryConstraints() {
  let connection = null;

  try {
    console.log('Starting simplified constraint update process...');

    // Get a connection
    connection = await sequelize.getConnection();

    // Set a higher statement timeout (5 minutes)
    console.log('Setting higher statement timeout...');
    await connection.query('SET statement_timeout = 300000');

    // Check if the composite index already exists
    console.log('Checking if composite index already exists...');
    const [indexResults] = await connection.query(`
      SELECT indexname 
      FROM pg_indexes 
      WHERE indexname = 'category_parent_slug_index'
    `);

    const indexExists = indexResults && indexResults.length > 0;
    if (indexExists) {
      console.log('Composite index already exists, will skip creation');
    } else {
      console.log('Creating new composite index CONCURRENTLY (this may take some time)...');
      try {
        // Creating index concurrently must be outside a transaction
        await connection.query(`
          CREATE UNIQUE INDEX CONCURRENTLY "category_parent_slug_index" 
          ON "Categories" ("parentId", "slug")
          WHERE "deletedAt" IS NULL
        `);
        console.log('Composite index created successfully');
      } catch (error) {
        console.error('Error creating index:', error);
        throw error;
      }
    }

    console.log('Process completed successfully');
    return true;
  } catch (error) {
    console.error('Error occurred:', error);
    throw error;
  } finally {
    if (connection) {
      try {
        // Release the connection back to the pool
        await connection.release();
        console.log('Connection released');
      } catch (releaseError) {
        console.error('Error releasing connection:', releaseError);
      }
    }
  }
}

// Run the function
console.log('Starting simplified constraint update script...');
updateCategoryConstraints()
  .then(() => {
    console.log('Script completed!');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Script failed with error:', err);
    process.exit(1);
  });
