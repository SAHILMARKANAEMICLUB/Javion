import fs from 'fs/promises';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { config } from './config.js';

let pool;
let dbError = null;

export function getPool() {
  if (!pool) {
    const error = new Error(dbError?.message || 'Database is not connected');
    error.status = 503;
    throw error;
  }
  return pool;
}

export function getDbError() {
  return dbError;
}

function asList(value) {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value === 'string' && value) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch {
      return [];
    }
  }
  return [];
}

export function mapProduct(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    slug: row.slug,
    name: row.name,
    category: row.category,
    grades: row.grades || '',
    sizes: row.sizes || '',
    finish: row.finish || '',
    description: row.description || '',
    overview: row.overview || '',
    applications: asList(row.applications),
    standards: asList(row.standards),
    features: asList(row.features),
    image: row.image || '',
    gallery: asList(row.gallery),
    is_published: Boolean(row.is_published),
    sort_order: Number(row.sort_order) || 0,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

export async function initDb() {
  dbError = null;
  try {
    return await connectDb();
  } catch (error) {
    dbError = error;
    pool = null;
    throw error;
  }
}

async function connectDb() {
  const bootstrap = await mysql.createConnection({
    host: config.mysql.host,
    port: config.mysql.port,
    user: config.mysql.user,
    password: config.mysql.password,
    database: config.mysql.database,
    multipleStatements: true,
    connectTimeout: 15000,
  });

  try {
    await bootstrap.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.mysql.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } catch (error) {
    // Hostinger creates the database in hPanel and does not allow CREATE DATABASE.
    console.warn('[javion] Skipping CREATE DATABASE:', error.message);
  }
  await bootstrap.end();

  pool = mysql.createPool({
    ...config.mysql,
    waitForConnections: true,
    connectionLimit: 10,
    namedPlaceholders: false,
    multipleStatements: true,
    timezone: 'Z',
  });

  const schema = await fs.readFile(config.schemaPath, 'utf8');
  await pool.query(schema);

  if (config.adminEmail && config.adminPassword) {
    const [existing] = await pool.query('SELECT id FROM admins WHERE email = ? LIMIT 1', [config.adminEmail]);
    if (!existing.length) {
      const passwordHash = await bcrypt.hash(config.adminPassword, 10);
      await pool.query('INSERT INTO admins (email, password_hash) VALUES (?, ?)', [
        config.adminEmail,
        passwordHash,
      ]);
      console.log(`[javion] Created admin user ${config.adminEmail}`);
    }
  } else {
    const [admins] = await pool.query('SELECT id FROM admins LIMIT 1');
    if (!admins.length) {
      console.warn('[javion] No admin user. Set ADMIN_EMAIL and ADMIN_PASSWORD in backend/.env and restart.');
    }
  }

  return pool;
}
