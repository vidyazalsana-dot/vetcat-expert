// Server API VetCat Expert.
// Browser (React) -> /api/... -> server ini -> database Neon.
//
// Prinsip keamanan yang dipakai:
// 1. Password database hanya ada di server (.env), tidak di kode React.
// 2. Semua query memakai parameter ($1, $2, ...), bukan menyambung string,
//    sehingga aman dari SQL injection.
// 3. Setiap input dicek (wajib diisi, panjang maksimal, format kode, nilai yang diizinkan).
// 4. Saat pengembangan, server hanya mendengarkan di localhost. Saat online (HOST=0.0.0.0)
//    server berada di belakang proxy hosting yang memakai HTTPS.
// 5. Pesan error database asli hanya dicetak di terminal, tidak dikirim ke browser.
// 6. Menambah/mengubah/menghapus gejala dan diagnosa hanya untuk pakar yang login (lihat auth.js).
import express from 'express';
import { pool, transaction } from './db.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { csrfGuard, loadSession, requireExpert, requireEditor, authRoutes } from './auth.js';
import { evaluateForwardChaining, USER_CF_OPTIONS } from '../src/expertEngine.js';

const app = express();
app.disable('x-powered-by');
// Percayai header X-Forwarded-For hanya dari proxy yang dikenal, agar req.ip berisi IP asli
// pengguna untuk riwayat login dan pembatas percobaan login.
//   Lokal  : proxy Vite di komputer yang sama ('loopback').
//   Online : TRUST_PROXY=1 (satu lapis proxy hosting, misalnya Render).
const trustProxy = process.env.TRUST_PROXY;
app.set('trust proxy', trustProxy ? (/^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy) : 'loopback');

// Header keamanan dasar untuk semua respons.
const isProduction = process.env.NODE_ENV === 'production';
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
      "connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
  });
  if (isProduction) res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
});
app.use(express.json({ limit: '50kb' }));
app.use('/api', csrfGuard, loadSession);

const SEVERITIES = ['Ringan', 'Sedang', 'Bahaya', 'Darurat'];

// ---------- Validasi input ----------
class BadRequest extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function text(value, field, { required = false, max = 500 } = {}) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (required && !v) throw new BadRequest(`${field} wajib diisi.`);
  if (v.length > max) throw new BadRequest(`${field} maksimal ${max} karakter.`);
  return v;
}

// Kode berupa huruf diikuti angka, mis. G01 (gejala) atau P01 (penyakit).
function code(value, field) {
  const v = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!/^[A-Z]{1,3}\d{1,4}$/.test(v)) {
    throw new BadRequest(`${field} harus berupa huruf diikuti angka, mis. G01 atau P01.`);
  }
  return v;
}

function codeList(value, field) {
  if (!Array.isArray(value) || value.length === 0) throw new BadRequest(`${field} minimal 1.`);
  return [...new Set(value.map(v => code(v, field)))];
}

// Membuat kode berikutnya secara otomatis, mengikuti awalan yang sudah dipakai
// di tabel (mis. G01 -> G13, P03 -> P04). Tabel dikunci selama transaksi agar dua
// penyimpanan yang bersamaan tidak mendapat kode yang sama.
async function nextCode(db, table, fallbackPrefix) {
  await db.query(`LOCK TABLE ${table} IN SHARE ROW EXCLUSIVE MODE`);
  const { rows } = await db.query(`SELECT id FROM ${table}`);
  const parsed = rows.map(r => /^([A-Z]+)(\d+)$/i.exec(r.id)).filter(Boolean);
  const prefix = parsed[0]?.[1].toUpperCase() || fallbackPrefix;
  const max = parsed
    .filter(m => m[1].toUpperCase() === prefix)
    .reduce((acc, m) => Math.max(acc, Number(m[2])), 0);
  return `${prefix}${String(max + 1).padStart(2, '0')}`;
}

// Membungkus handler async supaya error otomatis diteruskan ke penangan error di bawah.
const route = fn => (req, res, next) => fn(req, res).catch(next);

// ---------- Login pakar ----------
authRoutes(app, route);

// ---------- Ambil semua data ----------
app.get('/api/data', route(async (req, res) => {
  const [facts, diseases, rules, history] = await Promise.all([
    pool.query('SELECT id, name, category FROM facts ORDER BY id'),
    pool.query('SELECT id, name, severity, description, first_aid FROM diseases ORDER BY id'),
    pool.query('SELECT id, disease_id, required_fact_ids, fact_cf FROM rules ORDER BY id'),
    pool.query(`
      SELECT l.id, l.created_at, l.cat_name, l.cat_age_months, l.selected_facts, l.user_cf, l.cf_result, l.diagnosed_disease_id,
             json_build_object('name', d.name, 'severity', d.severity) AS diseases
      FROM diagnosis_logs l
      LEFT JOIN diseases d ON d.id = l.diagnosed_disease_id
      ORDER BY l.created_at DESC
      LIMIT 10`)
  ]);
  res.json({
    facts: facts.rows,
    diseases: diseases.rows,
    rules: rules.rows,
    history: history.rows
  });
}));

// ---------- Gejala (facts) ----------
app.post('/api/facts', requireEditor, route(async (req, res) => {
  const name = text(req.body.name, 'Nama gejala', { required: true, max: 200 });
  const category = text(req.body.category, 'Kategori', { max: 60 }) || 'Umum';
  const id = await transaction(async (db) => {
    const newId = await nextCode(db, 'facts', 'G');
    await db.query('INSERT INTO facts (id, name, category) VALUES ($1, $2, $3)', [newId, name, category]);
    return newId;
  });
  res.status(201).json({ id });
}));

app.put('/api/facts/:id', requireEditor, route(async (req, res) => {
  const id = code(req.params.id, 'Kode gejala');
  const name = text(req.body.name, 'Nama gejala', { required: true, max: 200 });
  const category = text(req.body.category, 'Kategori', { max: 60 }) || 'Umum';
  const r = await pool.query('UPDATE facts SET name = $2, category = $3 WHERE id = $1', [id, name, category]);
  if (r.rowCount === 0) throw new BadRequest(`Gejala ${id} tidak ditemukan.`, 404);
  res.json({ id });
}));

app.delete('/api/facts/:id', requireEditor, route(async (req, res) => {
  const id = code(req.params.id, 'Kode gejala');
  await transaction(async (db) => {
    // Lepaskan gejala dari semua aturan yang memakainya, baru hapus gejalanya.
    await db.query('UPDATE rules SET required_fact_ids = array_remove(required_fact_ids, $1) WHERE $1 = ANY(required_fact_ids)', [id]);
    const r = await db.query('DELETE FROM facts WHERE id = $1', [id]);
    if (r.rowCount === 0) throw new BadRequest(`Gejala ${id} tidak ditemukan.`, 404);
  });
  res.json({ id });
}));

// ---------- Diagnosa (diseases + rules) ----------
function readDisease(body) {
  const severity = SEVERITIES.includes(body.severity) ? body.severity : 'Sedang';
  return {
    name: text(body.name, 'Nama penyakit', { required: true, max: 200 }),
    severity,
    description: text(body.description, 'Deskripsi', { max: 2000 }),
    first_aid: text(body.first_aid, 'Penanganan', { max: 2000 }),
    fact_ids: codeList(body.fact_ids, 'Gejala penyusun aturan'),
    fact_cf: body.fact_cf
  };
}

// CF pakar per gejala: wajib ada untuk setiap gejala aturan, 0.1 - 1.0.
function readExpertCf(raw, factIds) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BadRequest('CF pakar untuk setiap gejala wajib diisi.');
  }
  const out = {};
  for (const id of factIds) {
    const v = Number(raw[id]);
    if (!Number.isFinite(v) || v < 0.1 || v > 1) {
      throw new BadRequest(`CF pakar gejala ${id} harus antara 0.1 dan 1.0.`);
    }
    out[id] = Math.round(v * 100) / 100;
  }
  return out;
}

async function saveRule(db, diseaseId, factIds, rawCf) {
  // Pastikan semua gejala yang dipilih memang ada.
  const found = await db.query('SELECT id FROM facts WHERE id = ANY($1)', [factIds]);
  if (found.rowCount !== factIds.length) throw new BadRequest('Ada gejala yang tidak ditemukan.');
  const ordered = found.rows.map(r => r.id).sort();
  const factCf = readExpertCf(rawCf, ordered);

  const updated = await db.query(
    'UPDATE rules SET required_fact_ids = $2, fact_cf = $3 WHERE disease_id = $1',
    [diseaseId, ordered, factCf]
  );
  if (updated.rowCount === 0) {
    await db.query('INSERT INTO rules (disease_id, required_fact_ids, fact_cf) VALUES ($1, $2, $3)', [diseaseId, ordered, factCf]);
  }
}

app.post('/api/diseases', requireEditor, route(async (req, res) => {
  const d = readDisease(req.body);
  const id = await transaction(async (db) => {
    const newId = await nextCode(db, 'diseases', 'P');
    await db.query(
      'INSERT INTO diseases (id, name, severity, description, first_aid) VALUES ($1, $2, $3, $4, $5)',
      [newId, d.name, d.severity, d.description, d.first_aid]
    );
    await saveRule(db, newId, d.fact_ids, d.fact_cf);
    return newId;
  });
  res.status(201).json({ id });
}));

app.put('/api/diseases/:id', requireEditor, route(async (req, res) => {
  const id = code(req.params.id, 'Kode penyakit');
  const d = readDisease(req.body);
  await transaction(async (db) => {
    const r = await db.query(
      'UPDATE diseases SET name = $2, severity = $3, description = $4, first_aid = $5 WHERE id = $1',
      [id, d.name, d.severity, d.description, d.first_aid]
    );
    if (r.rowCount === 0) throw new BadRequest(`Penyakit ${id} tidak ditemukan.`, 404);
    await saveRule(db, id, d.fact_ids, d.fact_cf);
  });
  res.json({ id });
}));

app.delete('/api/diseases/:id', requireEditor, route(async (req, res) => {
  const id = code(req.params.id, 'Kode penyakit');
  // Aturan ikut terhapus otomatis (ON DELETE CASCADE di database).
  const r = await pool.query('DELETE FROM diseases WHERE id = $1', [id]);
  if (r.rowCount === 0) throw new BadRequest(`Penyakit ${id} tidak ditemukan.`, 404);
  res.json({ id });
}));

// ---------- Dashboard statistik (khusus pakar) ----------
const STAT_RANGES = [7, 30, 90];

app.get('/api/stats', requireExpert, route(async (req, res) => {
  // Rentang hari hanya boleh salah satu nilai yang diizinkan.
  const days = STAT_RANGES.includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  // Batas awal: tengah malam WIB, (days - 1) hari yang lalu, sehingga hari ini ikut terhitung.
  const since = `(date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') - make_interval(days => $1 - 1)) AT TIME ZONE 'Asia/Jakarta'`;

  const [totals, topDiseases, topFacts, timeline] = await Promise.all([
    pool.query(`
      SELECT (SELECT count(*) FROM diagnosis_logs WHERE created_at >= ${since})::int AS diagnoses,
             (SELECT count(*) FROM diagnosis_logs)::int AS diagnoses_all,
             (SELECT count(*) FROM facts)::int     AS facts,
             (SELECT count(*) FROM diseases)::int  AS diseases,
             (SELECT count(*) FROM rules)::int     AS rules`, [days]),
    pool.query(`
      SELECT d.id, d.name, count(*)::int AS total
        FROM diagnosis_logs l JOIN diseases d ON d.id = l.diagnosed_disease_id
       WHERE l.created_at >= ${since}
       GROUP BY d.id, d.name
       ORDER BY total DESC, d.id
       LIMIT 10`, [days]),
    pool.query(`
      SELECT f.id, f.name, count(*)::int AS total
        FROM diagnosis_logs l
        CROSS JOIN LATERAL unnest(l.selected_facts) AS s(fact_id)
        JOIN facts f ON f.id = s.fact_id
       WHERE l.created_at >= ${since}
       GROUP BY f.id, f.name
       ORDER BY total DESC, f.id
       LIMIT 10`, [days]),
    pool.query(`
      SELECT to_char(day, 'YYYY-MM-DD') AS date, count(l.id)::int AS total
        FROM generate_series(
               date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') - make_interval(days => $1 - 1),
               date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta'),
               interval '1 day') AS day
        LEFT JOIN diagnosis_logs l
               ON date_trunc('day', l.created_at AT TIME ZONE 'Asia/Jakarta') = day
       GROUP BY day
       ORDER BY day`, [days])
  ]);

  res.json({
    days,
    totals: totals.rows[0],
    topDiseases: topDiseases.rows,
    topFacts: topFacts.rows,
    timeline: timeline.rows
  });
}));

// ---------- Riwayat diagnosa ----------
app.post('/api/history', route(async (req, res) => {
  const catName = text(req.body.cat_name, 'Nama kucing', { required: true, max: 100 });
  const age = req.body.cat_age_months;
  if (!Number.isInteger(age) || age < 0 || age > 360) {
    throw new BadRequest('Umur kucing harus diisi (0 bulan - 30 tahun).');
  }

  // Jawaban pengguna: { kode gejala: CF pengguna }. Nilai CF hanya boleh dari pilihan yang ada.
  const raw = req.body.answers;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequest('Gejala minimal 1.');
  const facts = codeList(Object.keys(raw), 'Gejala');
  if (facts.length > 100) throw new BadRequest('Terlalu banyak gejala.');
  const allowed = USER_CF_OPTIONS.map(o => o.value);
  const answers = {};
  for (const id of facts) {
    const v = Number(raw[id]);
    if (!allowed.includes(v)) throw new BadRequest(`Tingkat keyakinan gejala ${id} tidak valid.`);
    answers[id] = v;
  }

  // Diagnosa dihitung ulang di server dari aturan di database, sehingga hasil yang
  // tersimpan tidak bisa dimanipulasi dari browser.
  const [rules, diseases] = await Promise.all([
    pool.query('SELECT id, disease_id, required_fact_ids, fact_cf FROM rules'),
    pool.query('SELECT id, name FROM diseases')
  ]);
  const top = evaluateForwardChaining(answers, rules.rows, diseases.rows)[0] || null;

  await pool.query(
    `INSERT INTO diagnosis_logs (cat_name, cat_age_months, selected_facts, user_cf, diagnosed_disease_id, cf_result)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [catName, age, facts, answers, top?.disease.id || null, top ? top.cf : null]
  );
  res.status(201).json({ diagnosed_disease_id: top?.disease.id || null, cf: top ? top.cf : null });
}));

// Dipakai hosting untuk mengecek server masih hidup (tanpa menyentuh database).
app.get('/healthz', (req, res) => res.json({ ok: true }));

app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

// ---------- Aplikasi web (hasil npm run build) ----------
// Saat online, server ini juga mengirim halaman React dari folder dist/,
// sehingga aplikasi dan API berada di satu alamat (cookie login tetap bekerja).
const distDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.get(/.*/, (req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

// ---------- Penangan error ----------
app.use((err, req, res, _next) => {
  if (err instanceof BadRequest) return res.status(err.status).json({ error: err.message });
  // Kode error PostgreSQL yang umum diterjemahkan menjadi pesan yang mudah dipahami.
  if (err.code === '23505') return res.status(409).json({ error: 'Kode tersebut sudah dipakai.' });
  if (err.code === '23503') return res.status(409).json({ error: 'Data masih dipakai di tabel lain (mis. riwayat diagnosa), jadi tidak bisa dihapus.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Format data tidak valid.' });
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan di server. Lihat terminal untuk detailnya.' });
});

// Lokal: 127.0.0.1:3001. Online: hosting mengisi PORT, dan HOST=0.0.0.0.
const PORT = Number(process.env.PORT || process.env.API_PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1';
app.listen(PORT, HOST, () => {
  console.log(`VetCat berjalan di http://${HOST}:${PORT}${isProduction ? ' (production)' : ''}`);
});
