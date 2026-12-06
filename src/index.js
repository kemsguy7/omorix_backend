import dotenv from 'dotenv';
import app from './app.js';
import sequelize from './config/database.js';
import logger from './utils/logger.js';

dotenv.config();

const PORT = process.env.PORT || 3000;

async function startServer() {
  try {
    await sequelize.authenticate();
    // Staging/prod: do NOT use sync({ alter: true }) — prefer migrations / controlled sync.
    // Seed script creates schema when needed. Keep sync(false) for boot safety.
    if (process.env.DB_SYNC === 'true') {
      await sequelize.sync();
      logger.info('Sequelize sync completed (DB_SYNC=true)');
    }

    app.listen(PORT, '0.0.0.0', () => {
      logger.info(`Server is running on port ${PORT}`);
    });
  } catch (error) {
    logger.error('Failed to start server due to database connection error:', error);
    process.exit(1);
  }
}

startServer();
