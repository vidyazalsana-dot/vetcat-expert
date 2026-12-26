// Menjalankan semua file .sql di folder server/migrations secara berurutan.
// Pakai: npm run db:migrate
// File SQL ditulis "idempotent" (IF NOT EXISTS), jadi aman dijalankan berulang kali.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();

for (const file of files) {
  await pool.query(fs.readFileSync(path.join(dir, file), 'utf8'));
  console.log(`✓ ${file}`);
}
await pool.end();
