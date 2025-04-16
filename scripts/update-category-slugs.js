// scripts/update-category-slugs.js
import Category from '../src/models/productCategory.js';
import slugify from 'slugify';
import { Op } from 'sequelize';

async function updateCategorySlugFormat() {
  try {
    console.log('Starting category slug update process...');

    // Find all subcategories (categories with parentId)
    const subcategories = await Category.findAll({
      where: {
        parentId: {
          [Op.ne]: null, // Only get categories with parents
        },
      },
    });

    console.log(`Found ${subcategories.length} subcategories to check`);
    let updateCount = 0;
    let errorCount = 0;

    // Process each subcategory
    for (const category of subcategories) {
      try {
        // Generate the new slug format that includes parent ID
        const newSlug = `${category.parentId.substring(0, 8)}-${slugify(category.name, { lower: true, strict: true })}`;

        // Check if the slug needs updating
        if (category.slug !== newSlug) {
          console.log(`Updating category "${category.name}" (ID: ${category.id}):`);
          console.log(`  Old slug: ${category.slug}`);
          console.log(`  New slug: ${newSlug}`);

          // Update the slug
          await category.update({ slug: newSlug });
          updateCount++;
        }
      } catch (error) {
        console.error(`Error updating category ${category.id} (${category.name}):`, error);
        errorCount++;
      }
    }

    console.log('\nSummary:');
    console.log(`Total subcategories checked: ${subcategories.length}`);
    console.log(`Updated: ${updateCount}`);
    console.log(`Errors: ${errorCount}`);
    console.log('Slug update process completed');
  } catch (error) {
    console.error('Fatal error in slug update process:', error);
    throw error;
  }
}

// Run the update function
console.log('Starting category slug update script...');
updateCategorySlugFormat()
  .then(() => {
    console.log('Script completed successfully!');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Script failed with error:', err);
    process.exit(1);
  });
