// Server API VetCat Expert.
// Browser (React) -> /api/... -> server ini -> database Neon.
//
// Prinsip keamanan yang dipakai:
// 1. Password database hanya ada di server (.env), tidak di kode React.
// 2. Semua query memakai parameter ($1, $2, ...), bukan menyambung string,
//    sehingga aman dari SQL injection.
// 3. Setiap input dicek (wajib diisi, panjang maksimal, format kode, nilai yang diizinkan).
// 4. Server hanya mendengarkan di localhost, jadi tidak bisa diakses dari komputer lain.
// 5. Pesan error database asli hanya dicetak di terminal, tidak dikirim ke browser.
import express from 'express';
import { pool } from './db.js';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '50kb' }));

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

// Membungkus handler async supaya error otomatis diteruskan ke penangan error di bawah.
const route = fn => (req, res, next) => fn(req, res).catch(next);

// ---------- Ambil semua data ----------
app.get('/api/data', route(async (req, res) => {
  const [facts, diseases, rules, history] = await Promise.all([
    pool.query('SELECT id, name, category FROM facts ORDER BY id'),
    pool.query('SELECT id, name, severity, description, first_aid FROM diseases ORDER BY id'),
    pool.query('SELECT id, disease_id, required_fact_ids FROM rules ORDER BY id'),
    pool.query(`
      SELECT l.id, l.created_at, l.cat_name, l.selected_facts, l.diagnosed_disease_id,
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

// ---------- Riwayat diagnosa ----------
app.post('/api/history', route(async (req, res) => {
  const catName = text(req.body.cat_name, 'Nama kucing', { max: 100 }) || 'Kucing Tanpa Nama';
  const facts = codeList(req.body.selected_facts, 'Gejala');
  const diseaseId = req.body.diagnosed_disease_id ? code(req.body.diagnosed_disease_id, 'Kode penyakit') : null;
  await pool.query(
    'INSERT INTO diagnosis_logs (cat_name, selected_facts, diagnosed_disease_id) VALUES ($1, $2, $3)',
    [catName, facts, diseaseId]
  );
  res.status(201).json({ ok: true });
}));

// ---------- Penangan error ----------
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

app.use((err, req, res, _next) => {
  if (err instanceof BadRequest) return res.status(err.status).json({ error: err.message });
  // Kode error PostgreSQL yang umum diterjemahkan menjadi pesan yang mudah dipahami.
  if (err.code === '23505') return res.status(409).json({ error: 'Kode tersebut sudah dipakai.' });
  if (err.code === '23503') return res.status(409).json({ error: 'Data masih dipakai di tabel lain (mis. riwayat diagnosa), jadi tidak bisa dihapus.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Format data tidak valid.' });
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan di server. Lihat terminal untuk detailnya.' });
});

const PORT = Number(process.env.API_PORT) || 3001;
app.listen(PORT, '127.0.0.1', () => {
  console.log(`API VetCat berjalan di http://127.0.0.1:${PORT}`);
});
