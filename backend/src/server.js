import fs from 'fs';
import fsPromises from 'fs/promises';
import path from 'path';
import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { config } from './config.js';
import { getDbError, getPool, initDb, mapProduct } from './db.js';

const UPLOAD_MARKER = '/uploads/';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function asList(value) {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  return String(value || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function likeTerm(value) {
  const safe = String(value || '')
    .replace(/[%_\\]/g, ' ')
    .trim()
    .toLowerCase();
  return safe ? `%${safe}%` : '';
}

function publicUploadUrl(relativePath) {
  return `${config.publicBaseUrl}${UPLOAD_MARKER}${relativePath}`;
}

function resolveUploadPath(url) {
  const raw = String(url || '');
  const idx = raw.indexOf(UPLOAD_MARKER);
  if (idx === -1) return null;
  let rel = decodeURIComponent(raw.slice(idx + UPLOAD_MARKER.length).split('?')[0]);
  rel = rel.replace(/^\/+/, '');
  if (!rel || rel.includes('..') || rel.includes('\\') || !/^[A-Za-z0-9._/-]+$/.test(rel)) return null;
  const root = path.resolve(config.uploadsDir);
  const abs = path.resolve(root, rel);
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  return abs;
}

function isManagedUpload(url) {
  return Boolean(resolveUploadPath(url));
}

async function fileExists(abs) {
  try {
    const stat = await fsPromises.stat(abs);
    return stat.isFile();
  } catch {
    return false;
  }
}

async function assertAllowedImage(url, label) {
  if (!url) throw new HttpError(400, `${label} is required.`);
  if (isManagedUpload(url)) {
    const abs = resolveUploadPath(url);
    if (!(await fileExists(abs))) {
      throw new HttpError(400, `${label} file was not found. Upload it again.`);
    }
    return;
  }
  if (!/^https?:\/\//i.test(url)) {
    throw new HttpError(400, `${label} must be an uploaded file or an http(s) URL.`);
  }
}

function toDbPayload(payload) {
  const slug = String(payload.slug || '').trim();
  const name = String(payload.name || '').trim();
  const category = String(payload.category || '').trim();
  if (!name || name.length < 2) throw new HttpError(400, 'Product name is required.');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new HttpError(400, 'Slug must use lowercase letters, numbers, and hyphens.');
  }
  if (!category) throw new HttpError(400, 'Category is required.');

  return {
    slug,
    name,
    category,
    grades: String(payload.grades || ''),
    sizes: String(payload.sizes || ''),
    finish: String(payload.finish || ''),
    description: String(payload.description || ''),
    overview: String(payload.overview || ''),
    applications: asList(payload.applications),
    standards: asList(payload.standards),
    features: asList(payload.features),
    image: String(payload.image || '').trim(),
    gallery: asList(payload.gallery),
    is_published: payload.is_published !== false && payload.is_published !== 0 ? 1 : 0,
    sort_order: Number(payload.sort_order) || 0,
  };
}

async function urlUsedByOtherProduct(url, exceptId) {
  const params = [url, url];
  let sql = `SELECT id FROM products WHERE (image = ? OR JSON_SEARCH(gallery, 'one', ?) IS NOT NULL)`;
  if (exceptId) {
    sql += ' AND id <> ?';
    params.push(exceptId);
  }
  sql += ' LIMIT 1';
  const [rows] = await getPool().query(sql, params);
  return rows.length > 0;
}

async function deleteUploadIfUnused(url, exceptId) {
  if (!isManagedUpload(url)) return;
  if (await urlUsedByOtherProduct(url, exceptId)) return;
  const abs = resolveUploadPath(url);
  if (abs) await fsPromises.unlink(abs).catch(() => {});
}

function requireAdmin(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return next(new HttpError(401, 'Not authenticated'));
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    req.admin = { id: payload.sub, email: payload.email };
    return next();
  } catch {
    return next(new HttpError(401, 'Not authenticated'));
  }
}

function passwordError(password) {
  if (!password || password.length < 10) return 'Password must be at least 10 characters.';
  if (!/[A-Z]/.test(password)) return 'Include at least one uppercase letter.';
  if (!/[a-z]/.test(password)) return 'Include at least one lowercase letter.';
  if (!/[0-9]/.test(password)) return 'Include at least one number.';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Include at least one symbol (e.g. !@#$).';
  return '';
}

function productFilters(query, { publishedOnly }) {
  const where = [];
  const params = [];
  if (publishedOnly) where.push('is_published = 1');
  if (query.category && query.category !== 'All') {
    where.push('category = ?');
    params.push(String(query.category));
  }
  const term = likeTerm(query.q);
  if (term) {
    where.push('(LOWER(name) LIKE ? OR LOWER(description) LIKE ? OR LOWER(slug) LIKE ?)');
    params.push(term, term, term);
  }
  return {
    sql: where.length ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, config.uploadsDir),
    filename: (_req, file, cb) => {
      const ext = (path.extname(file.originalname) || '.jpg').toLowerCase().replace(/[^a-z0-9.]/g, '') || '.jpg';
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext.startsWith('.') ? ext : `.${ext}`}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 12 },
  fileFilter: (_req, file, cb) => {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) {
      cb(new HttpError(400, 'Only JPEG, PNG, WebP, and GIF images are allowed'));
      return;
    }
    cb(null, true);
  },
});

async function listProducts(req, res) {
  const { sql, params } = productFilters(req.query, { publishedOnly: true });
  const [rows] = await getPool().query(
    `SELECT * FROM products ${sql} ORDER BY sort_order ASC, name ASC`,
    params
  );
  res.json(rows.map(mapProduct));
}

async function listCategories(_req, res) {
  const [rows] = await getPool().query(
    `SELECT DISTINCT category FROM products WHERE is_published = 1 AND category <> '' ORDER BY category ASC`
  );
  res.json(['All', ...rows.map((row) => row.category)]);
}

async function getPublishedBySlug(req, res) {
  const [rows] = await getPool().query(
    'SELECT * FROM products WHERE slug = ? AND is_published = 1 LIMIT 1',
    [req.params.slug]
  );
  if (!rows[0]) throw new HttpError(404, 'Product not found');
  res.json(mapProduct(rows[0]));
}

async function relatedProducts(req, res) {
  const limit = Math.min(Math.max(Number(req.query.limit) || 3, 1), 12);
  const [currentRows] = await getPool().query(
    'SELECT * FROM products WHERE slug = ? AND is_published = 1 LIMIT 1',
    [req.params.slug]
  );
  const current = currentRows[0];
  if (!current) throw new HttpError(404, 'Product not found');

  const [same] = await getPool().query(
    `SELECT * FROM products WHERE is_published = 1 AND category = ? AND slug <> ? ORDER BY sort_order ASC, name ASC`,
    [current.category, current.slug]
  );
  const [others] = await getPool().query(
    `SELECT * FROM products WHERE is_published = 1 AND category <> ? AND slug <> ? ORDER BY sort_order ASC, name ASC`,
    [current.category, current.slug]
  );
  res.json([...same, ...others].slice(0, limit).map(mapProduct));
}

async function login(req, res) {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const [rows] = await getPool().query('SELECT * FROM admins WHERE email = ? LIMIT 1', [email]);
  const admin = rows[0];
  const matches = admin ? await bcrypt.compare(password, admin.password_hash) : false;
  if (!admin || !matches) throw new HttpError(401, 'Invalid email or password');

  const token = jwt.sign({ sub: admin.id, email: admin.email }, config.jwtSecret, { expiresIn: '7d' });
  res.json({
    ok: true,
    token,
    username: admin.email,
    must_change_password: false,
  });
}

function me(req, res) {
  res.json({
    id: req.admin.id,
    username: req.admin.email,
    must_change_password: false,
  });
}

async function changePassword(req, res) {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  const problem = passwordError(newPassword);
  if (problem) throw new HttpError(400, problem);
  if (currentPassword === newPassword) {
    throw new HttpError(400, 'New password must be different from the current password.');
  }

  const [rows] = await getPool().query('SELECT * FROM admins WHERE id = ? LIMIT 1', [req.admin.id]);
  const admin = rows[0];
  if (!admin) throw new HttpError(401, 'Not authenticated');
  const matches = await bcrypt.compare(currentPassword, admin.password_hash);
  if (!matches) throw new HttpError(400, 'Current password is incorrect');

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await getPool().query('UPDATE admins SET password_hash = ? WHERE id = ?', [passwordHash, admin.id]);
  res.json({ ok: true, detail: 'Password updated' });
}

async function adminList(req, res) {
  const { sql, params } = productFilters(req.query, { publishedOnly: false });
  const [rows] = await getPool().query(
    `SELECT * FROM products ${sql} ORDER BY sort_order ASC, name ASC`,
    params
  );
  res.json(rows.map(mapProduct));
}

async function adminGet(req, res) {
  const [rows] = await getPool().query('SELECT * FROM products WHERE id = ? LIMIT 1', [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'Product not found');
  res.json(mapProduct(rows[0]));
}

const INSERT_SQL = `INSERT INTO products
  (slug, name, category, grades, sizes, finish, description, overview, applications, standards, features, image, gallery, is_published, sort_order)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

function insertParams(row) {
  return [
    row.slug,
    row.name,
    row.category,
    row.grades,
    row.sizes,
    row.finish,
    row.description,
    row.overview,
    JSON.stringify(row.applications),
    JSON.stringify(row.standards),
    JSON.stringify(row.features),
    row.image,
    JSON.stringify(row.gallery),
    row.is_published,
    row.sort_order,
  ];
}

async function adminCreate(req, res) {
  const row = toDbPayload(req.body || {});
  await assertAllowedImage(row.image, 'Main image');
  for (const url of row.gallery) await assertAllowedImage(url, 'Gallery image');
  try {
    const [result] = await getPool().query(INSERT_SQL, insertParams(row));
    const [rows] = await getPool().query('SELECT * FROM products WHERE id = ?', [result.insertId]);
    res.status(201).json(mapProduct(rows[0]));
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'A product with this slug already exists.');
    throw error;
  }
}

async function adminUpdate(req, res) {
  const id = Number(req.params.id);
  const [currentRows] = await getPool().query('SELECT * FROM products WHERE id = ? LIMIT 1', [id]);
  const current = currentRows[0];
  if (!current) throw new HttpError(404, 'Product not found');

  const row = toDbPayload({ ...mapProduct(current), ...req.body });
  await assertAllowedImage(row.image, 'Main image');
  for (const url of row.gallery) await assertAllowedImage(url, 'Gallery image');

  try {
    await getPool().query(
      `UPDATE products SET
        slug = ?, name = ?, category = ?, grades = ?, sizes = ?, finish = ?, description = ?, overview = ?,
        applications = ?, standards = ?, features = ?, image = ?, gallery = ?, is_published = ?, sort_order = ?
       WHERE id = ?`,
      [...insertParams(row), id]
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'A product with this slug already exists.');
    throw error;
  }

  const [rows] = await getPool().query('SELECT * FROM products WHERE id = ?', [id]);
  const saved = mapProduct(rows[0]);
  const keep = new Set([saved.image, ...saved.gallery].filter(Boolean));
  const previous = [current.image, ...asList(current.gallery)];
  for (const url of previous) {
    if (url && !keep.has(url)) await deleteUploadIfUnused(url, id);
  }
  res.json(saved);
}

async function adminDelete(req, res) {
  const id = Number(req.params.id);
  const [rows] = await getPool().query('SELECT * FROM products WHERE id = ? LIMIT 1', [id]);
  const current = rows[0];
  if (!current) throw new HttpError(404, 'Product not found');
  await getPool().query('DELETE FROM products WHERE id = ?', [id]);
  const urls = [current.image, ...asList(current.gallery)];
  for (const url of urls) await deleteUploadIfUnused(url, id);
  res.json({ ok: true, deleted_id: id });
}

function adminUpload(req, res) {
  const files = req.files || [];
  if (!files.length) throw new HttpError(400, 'No files selected');
  const urls = files.map((file) => publicUploadUrl(file.filename));
  res.json({ urls, url: urls[0] });
}

async function adminDeleteUpload(req, res) {
  const url = String(req.body?.url || '');
  if (!isManagedUpload(url)) throw new HttpError(400, 'Only uploaded product images can be deleted this way');
  if (await urlUsedByOtherProduct(url)) {
    throw new HttpError(400, 'This image is still used by a product');
  }
  const abs = resolveUploadPath(url);
  if (abs) await fsPromises.unlink(abs).catch(() => {});
  res.json({ ok: true });
}

function asyncRoute(handler) {
  return (req, res, next) => {
    try {
      Promise.resolve(handler(req, res, next)).catch(next);
    } catch (error) {
      next(error);
    }
  };
}

export function createApp() {
  fs.mkdirSync(config.uploadsDir, { recursive: true });

  const app = express();
  app.set('trust proxy', true);
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(UPLOAD_MARKER.replace(/\/$/, ''), express.static(config.uploadsDir, { maxAge: '7d' }));

  app.get('/api/health', (_req, res) => {
    const databaseError = getDbError();
    if (databaseError) {
      res.status(503).json({ ok: false, database: 'mysql', message: databaseError.message });
      return;
    }
    res.json({ ok: true, database: 'mysql' });
  });

  app.get('/api/products', asyncRoute(listProducts));
  app.get('/api/categories', asyncRoute(listCategories));
  app.get('/api/products/:slug/related', asyncRoute(relatedProducts));
  app.get('/api/products/:slug', asyncRoute(getPublishedBySlug));

  app.post('/api/admin/login', asyncRoute(login));
  app.post('/api/admin/logout', (_req, res) => res.json({ ok: true }));
  app.get('/api/admin/me', requireAdmin, me);
  app.post('/api/admin/password', requireAdmin, asyncRoute(changePassword));
  app.get('/api/admin/products', requireAdmin, asyncRoute(adminList));
  app.get('/api/admin/products/:id', requireAdmin, asyncRoute(adminGet));
  app.post('/api/admin/products', requireAdmin, asyncRoute(adminCreate));
  app.put('/api/admin/products/:id', requireAdmin, asyncRoute(adminUpdate));
  app.delete('/api/admin/products/:id', requireAdmin, asyncRoute(adminDelete));
  app.post('/api/admin/uploads', requireAdmin, upload.array('files', 12), asyncRoute(adminUpload));
  app.delete('/api/admin/uploads', requireAdmin, asyncRoute(adminDeleteUpload));

  const siteIndex = path.join(config.siteDir, 'index.html');
  const siteReady = fs.existsSync(siteIndex);
  if (siteReady) {
    app.use(express.static(config.siteDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
      res.sendFile(siteIndex);
    });
    console.log(`[javion] Website ${config.siteDir}`);
  }

  initDb().catch((error) => {
    console.error('[javion] Database is not ready. The site stays online.');
    console.error(error.message || error);
  });

  app.use((error, _req, res, _next) => {
    if (error instanceof multer.MulterError) {
      const message = error.code === 'LIMIT_FILE_SIZE' ? 'Image must be 5 MB or smaller.' : error.message;
      res.status(400).json({ message });
      return;
    }
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ message: status >= 500 ? 'Request failed' : error.message || 'Request failed' });
  });

  return app;
}

const app = createApp();
app.listen(config.port, '0.0.0.0', () => {
  console.log(`[javion] listening on 0.0.0.0:${config.port}`);
  console.log(`[javion] site ${config.siteDir}`);
  console.log(`[javion] MySQL ${config.mysql.user}@${config.mysql.host}:${config.mysql.port}/${config.mysql.database}`);
});
