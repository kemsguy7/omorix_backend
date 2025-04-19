// migrations/YYYYMMDDHHMMSS-modify-category-slug-constraint.js

// Using ESM format for exports
export async function up(queryInterface, Sequelize) {
  // Transaction to ensure all operations succeed or fail together
  const transaction = await queryInterface.sequelize.transaction();

  try {
    // 1. First, find the name of the existing unique constraint on the slug column
    const [results] = await queryInterface.sequelize.query(
      `
      SELECT
        tc.constraint_name
      FROM 
        information_schema.table_constraints AS tc 
      JOIN 
        information_schema.constraint_column_usage AS ccu
        ON ccu.constraint_name = tc.constraint_name
      WHERE 
        tc.constraint_type = 'UNIQUE' 
        AND tc.table_name = 'Categories'
        AND ccu.column_name = 'slug';
    `,
      { transaction },
    );

    // 2. Drop the existing unique constraint if it exists
    if (results && results.length > 0) {
      const constraintName = results[0].constraint_name;
      await queryInterface.sequelize.query(
        `
        ALTER TABLE "Categories" 
        DROP CONSTRAINT "${constraintName}";
      `,
        { transaction },
      );
    }

    // 3. Add the new composite index
    await queryInterface.sequelize.query(
      `
      CREATE UNIQUE INDEX "category_parent_slug_index" 
      ON "Categories" ("parentId", "slug")
      WHERE "deletedAt" IS NULL;
    `,
      { transaction },
    );

    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export async function down(queryInterface, Sequelize) {
  const transaction = await queryInterface.sequelize.transaction();

  try {
    // 1. Drop the new composite index
    await queryInterface.sequelize.query(
      `
      DROP INDEX IF EXISTS "category_parent_slug_index";
    `,
      { transaction },
    );

    // 2. Re-add the original unique constraint on slug
    await queryInterface.sequelize.query(
      `
      ALTER TABLE "Categories" 
      ADD CONSTRAINT "Categories_slug_unique" UNIQUE ("slug");
    `,
      { transaction },
    );

    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}
