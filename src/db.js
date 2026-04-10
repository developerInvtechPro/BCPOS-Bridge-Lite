import { Sequelize } from 'sequelize';

let sequelize = null;

export function dbEnabled() {
  return Boolean(process.env.DB_NAME && process.env.DB_USER && process.env.DB_PASSWORD);
}

export function getSequelize() {
  if (sequelize) return sequelize;
  if (!dbEnabled()) return null;

  sequelize = new Sequelize(process.env.DB_NAME, process.env.DB_USER, process.env.DB_PASSWORD, {
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT, 10) || 1433,
    dialect: process.env.DB_DIALECT || 'mssql',
    logging: process.env.DB_LOGGING === 'true' ? console.log : false,
    timezone: process.env.DB_TIMEZONE,
    dialectOptions: {
      options: {
        useUTC: process.env.DB_USE_UTC === 'true',
        encrypt: process.env.DB_ENCRYPT === 'true',
        trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE === 'true',
        enableArithAbort: process.env.DB_ENABLE_ARITH_ABORT === 'true',
      },
    },
    pool: {
      max: parseInt(process.env.DB_POOL_MAX, 10) || 10,
      min: parseInt(process.env.DB_POOL_MIN, 10) || 0,
      acquire: parseInt(process.env.DB_POOL_ACQUIRE, 10) || 30000,
      idle: parseInt(process.env.DB_POOL_IDLE, 10) || 10000,
    },
  });

  return sequelize;
}

export async function pingDb() {
  const db = getSequelize();
  if (!db) return false;
  await db.authenticate();
  return true;
}
