import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = path.join(root, 'frontend', 'build');
const publicDir = path.join(root, 'public');

if (!fs.existsSync(path.join(buildDir, 'index.html'))) {
  console.error('frontend/build/index.html is missing.');
  process.exit(1);
}

fs.rmSync(publicDir, { recursive: true, force: true });
fs.cpSync(buildDir, publicDir, { recursive: true });
console.log(`Website copied to ${publicDir}`);
