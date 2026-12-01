/**
 * Download catalogue images and upsert them into MySQL.
 * Usage: cd backend && npm run seed
 */

import { createHash } from 'crypto';
import { createRequire } from 'module';
import fs from 'fs/promises';
import path from 'path';
import { config } from './src/config.js';
import { getPool, initDb } from './src/db.js';

const require = createRequire(import.meta.url);
const { SEED_PRODUCTS } = require('../frontend/supabase/seedData.js');

function tinyJpeg() {
  return Buffer.from(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAABAAEBAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGfAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//Z',
    'base64'
  );
}

async function downloadImage(remoteUrl) {
  try {
    const res = await fetch(remoteUrl, {
      headers: { 'User-Agent': 'JavionSeed/1.0' },
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100) throw new Error('file too small');
    const type = res.headers.get('content-type') || 'image/jpeg';
    return { buf, contentType: type.split(';')[0].trim() || 'image/jpeg' };
  } catch (err) {
    console.warn(`  download failed (${err.message}), using placeholder`);
    return { buf: tinyJpeg(), contentType: 'image/jpeg' };
  }
}

function extFor(contentType) {
  if (contentType.includes('png')) return 'png';
  if (contentType.includes('webp')) return 'webp';
  if (contentType.includes('gif')) return 'gif';
  return 'jpg';
}

async function cacheUpload(cache, remoteUrl, label) {
  if (!remoteUrl) return '';
  if (cache.has(remoteUrl)) return cache.get(remoteUrl);

  console.log(`  image: ${label}`);
  const { buf, contentType } = await downloadImage(remoteUrl);
  const hash = createHash('sha1').update(remoteUrl).digest('hex').slice(0, 12);
  const relative = `seed/${hash}.${extFor(contentType)}`;
  const abs = path.join(config.uploadsDir, relative);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, buf);
  const publicUrl = `${config.publicBaseUrl}/uploads/${relative}`;
  cache.set(remoteUrl, publicUrl);
  return publicUrl;
}

async function main() {
  await initDb();
  const pool = getPool();
  const imageCache = new Map();
  let created = 0;
  let updated = 0;

  for (const item of SEED_PRODUCTS) {
    console.log(`Product: ${item.slug}`);
    const image = await cacheUpload(imageCache, item.image, `${item.slug}/main`);
    const gallery = [];
    for (let i = 0; i < (item.gallery || []).length; i += 1) {
      const url = await cacheUpload(imageCache, item.gallery[i], `${item.slug}/g${i + 1}`);
      if (url) gallery.push(url);
    }

    const params = [
      item.name,
      item.category,
      item.grades || '',
      item.sizes || '',
      item.finish || '',
      item.description || '',
      item.overview || '',
      JSON.stringify(item.applications || []),
      JSON.stringify(item.standards || []),
      JSON.stringify(item.features || []),
      image,
      JSON.stringify(gallery),
      1,
      item.sort_order || 0,
      item.slug,
    ];

    const [existing] = await pool.query('SELECT id FROM products WHERE slug = ? LIMIT 1', [item.slug]);
    if (existing[0]) {
      await pool.query(
        `UPDATE products SET
          name = ?, category = ?, grades = ?, sizes = ?, finish = ?, description = ?, overview = ?,
          applications = ?, standards = ?, features = ?, image = ?, gallery = ?, is_published = ?, sort_order = ?
         WHERE slug = ?`,
        params
      );
      updated += 1;
    } else {
      await pool.query(
        `INSERT INTO products
          (name, category, grades, sizes, finish, description, overview, applications, standards, features, image, gallery, is_published, sort_order, slug)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params
      );
      created += 1;
    }
  }

  console.log(`\nDone. created=${created} updated=${updated}`);
  console.log(`Images saved under ${path.join(config.uploadsDir, 'seed')}`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
