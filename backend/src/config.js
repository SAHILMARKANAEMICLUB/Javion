import fs from 'fs';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const platformPort = process.env.PORT;
dotenv.config({ path: path.join(root, '.env') });
if (platformPort) process.env.PORT = platformPort;

const port = Number(process.env.PORT) || 4000;
const database = process.env.MYSQL_DATABASE || 'javion';

if (!/^[A-Za-z0-9_]+$/.test(database)) {
  throw new Error('MYSQL_DATABASE may only contain letters, numbers, and underscores');
}

export const config = {
  root,
  port,
  mysql: {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT) || 3306,
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database,
  },
  jwtSecret: process.env.JWT_SECRET || 'dev-only-change-me',
  adminEmail: String(process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  publicBaseUrl: String(process.env.PUBLIC_BASE_URL || `http://localhost:${port}`).replace(/\/$/, ''),
  uploadsDir: path.join(root, 'uploads'),
  schemaPath: path.join(root, 'sql', 'schema.sql'),
  siteDir: [path.resolve(root, '../public'), path.resolve(root, '../public_html')].find((dir) =>
    fs.existsSync(path.join(dir, 'index.html'))
  ) || path.resolve(root, '../public'),
};
