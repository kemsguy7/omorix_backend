import Sequelize from 'sequelize'
import dotenv from 'dotenv'
import path from 'path'
import { fileURLToPath } from 'url'

// Always load omorix_backend/.env regardless of process cwd
const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, '../../.env') })

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is missing. Set it in omorix_backend/.env')
}

const sequelize = new Sequelize(process.env.DATABASE_URL, {
  dialect: 'postgres',
  logging:
    process.env.LOG_SQL === 'true' || process.env.NODE_ENV === 'development'
      ? (msg) => console.log(msg)
      : false,
  pool: {
    max: 5,
    min: 0,
    acquire: 30000,
    idle: 10000
  },
  dialectOptions: {
    ssl: {
      require: true,
      rejectUnauthorized: false
    },
    // Prefer IPv4 — Supabase direct hosts are often IPv6-only on free tier
    family: 4
  }
})

export default sequelize


// import Sequelize from 'sequelize';
// import dotenv from 'dotenv';

// dotenv.config();

// const sequelize = new Sequelize(process.env.DATABASE_URL, {
//   dialect: 'mysql',
//   host: 'localhost', // Use localhost for TCP or socket resolution
//   port: 8889, // Explicit port for TCP
//   dialectOptions: {
//     socketPath: '/Applications/MAMP/tmp/mysql/mysql.sock' // Fallback to socket if TCP fails
//   },
//   logging: process.env.NODE_ENV === 'development' ? console.log : false,
//   define: {
//     timestamps: true,
//     paranoid: true
//   }
// });

// export default sequelize;