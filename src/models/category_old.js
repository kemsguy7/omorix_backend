// import { DataTypes } from 'sequelize'
// import sequelize from '../config/database.js'

// const Category = sequelize.define(
//   'Category',
//   {
//     id: {
//       type: DataTypes.UUID,
//       defaultValue: DataTypes.UUIDV4,
//       primaryKey: true
//     },
//     name: {
//       type: DataTypes.STRING,
//       allowNull: false
//     },
//     slug: {
//       type: DataTypes.STRING,
//       allowNull: false,
//       unique: true
//     },
//     description: {
//       type: DataTypes.TEXT,
//       allowNull: true
//     },
//     parentId: {
//       type: DataTypes.UUID,
//       allowNull: true,
//       references: {
//         model: 'Categories',
//         key: 'id'
//       }
//     },
//     image: {
//       type: DataTypes.TEXT,
//       allowNull: true
//     },
//     isActive: {
//       type: DataTypes.BOOLEAN,
//       defaultValue: true
//     },
//     displayOrder: {
//       type: DataTypes.INTEGER,
//       defaultValue: 0
//     }
//   },
//   {
//     timestamps: true,
//     paranoid: true,
//     indexes: [
//       { name: 'category_slug_index', fields: ['slug'], unique: true },
//       { name: 'category_parent_index', fields: ['parentId'] }
//     ]
//   }
// )

// export default Category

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
    },
    slug: {
      type: DataTypes.STRING,
      allowNull: false,
      // Remove unique: true if it exists here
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
    // Note: Don't define indexes here since we're managing them with migrations
    hooks: {
      beforeCreate: async (category) => {
        if (category.name) {
          // If it has a parent, include parent ID in the slug
          if (category.parentId) {
            category.slug = `${category.parentId.substring(0, 8)}-${slugify(category.name, { lower: true, strict: true })}`;
          } else {
            category.slug = slugify(category.name, { lower: true, strict: true });
          }
        }
      },
      beforeUpdate: async (category) => {
        // Only update slug if name has changed
        if (category.changed('name')) {
          if (category.parentId) {
            category.slug = `${category.parentId.substring(0, 8)}-${slugify(category.name, { lower: true, strict: true })}`;
          } else {
            category.slug = slugify(category.name, { lower: true, strict: true });
          }
        }
        // Handle parent ID changes
        else if (category.changed('parentId')) {
          if (category.parentId) {
            category.slug = `${category.parentId.substring(0, 8)}-${slugify(category.name, { lower: true, strict: true })}`;
          } else {
            category.slug = slugify(category.name, { lower: true, strict: true });
          }
        }
      },
    },
  },
);

// Define associations
Category.associate = (models) => {
  Category.hasMany(models.Category, {
    as: 'subcategories',
    foreignKey: 'parentId',
  });
  Category.belongsTo(models.Category, {
    as: 'parent',
    foreignKey: 'parentId',
  });
  Category.belongsToMany(models.Product, {
    through: models.ProductCategory,
    as: 'products',
    foreignKey: 'categoryId',
  });
};

export default Category;
