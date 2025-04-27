import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';
import slugify from 'slugify';

const Category = sequelize.define(
  'Category',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: {
        notNull: {
          msg: 'Category name is required',
        },
        notEmpty: {
          msg: 'Category name cannot be empty',
        },
      },
    },
    slug: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    image: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      defaultValue: true,
    },
    displayOrder: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
    parentId: {
      type: DataTypes.UUID,
      allowNull: true,
      references: {
        model: 'Categories',
        key: 'id',
      },
    },
  },
  {
    timestamps: true,
    paranoid: true,
    indexes: [
      // Add these indexes:
      { name: 'category_parent_id_index', fields: ['parentId'] },
      { name: 'category_is_active_index', fields: ['isActive'] },
      { name: 'category_display_order_index', fields: ['displayOrder'] }
    ],
    hooks: {
      // Generate slug before validation (affects both create and update)
      beforeValidate: async (category) => {
        // Only generate slug if name exists and either slug is missing or name has changed
        if (category.name && (!category.slug || category.changed('name'))) {
          try {
            if (category.parentId) {
              // Safe access to parentId substring
              const parentPrefix =
                typeof category.parentId === 'string' ? category.parentId.substring(0, 8) : 'sub';
              category.slug = `${parentPrefix}-${slugify(category.name, { lower: true, strict: true })}`;
            } else {
              category.slug = slugify(category.name, { lower: true, strict: true });
            }
          } catch (error) {
            // Fallback if any error occurs in slug generation
            category.slug = slugify(category.name || 'category', { lower: true, strict: true });
          }
        }
      },
    },
  },
);


export default Category;
