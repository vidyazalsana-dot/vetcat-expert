// Sistem login pakar.
//
// Lapisan keamanan:
// 1. SQL injection     : semua query memakai parameter ($1), dan username hanya boleh
//                        huruf kecil, angka, titik, garis bawah (dicek sebelum query).
// 2. Password          : di-hash dengan scrypt + salt acak 16 byte; dibandingkan dengan
//                        timingSafeEqual agar waktu respons tidak membocorkan informasi.
// 3. Enumerasi akun    : username salah dan password salah memberi pesan yang SAMA, dan
//                        tetap menjalankan scrypt agar waktu responsnya juga sama.
// 4. Brute force       : maksimal 5 percobaan gagal per 15 menit (per username dan per IP).
// 5. Pencurian sesi    : token acak 32 byte di cookie HttpOnly (tidak bisa dibaca JavaScript),
//                        SameSite=Strict, dan Secure saat production. Database hanya
//                        menyimpan hash token. Sesi kedaluwarsa setelah 8 jam.
// 6. CSRF              : setiap request yang mengubah data wajib membawa header
//                        X-Requested-With, yang tidak bisa dikirim oleh situs lain.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { pool } from './db.js';

const scrypt = promisify(crypto.scrypt);

export const SESSION_COOKIE = 'vetcat_session';
const SESSION_HOURS = 8;
const USERNAME_RE = /^[a-z0-9_.]{3,32}$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;
const KEY_LEN = 64;

// ---------- Hash password ----------
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, KEY_LEN);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  const [algo, saltB64, hashB64] = String(stored).split('$');
  if (algo !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// Hash palsu untuk dicek saat username tidak ada, agar waktu respons tetap sama.
const DUMMY_HASH = await hashPassword(crypto.randomBytes(16).toString('hex'));

export function validateUsername(username) {
  return typeof username === 'string' && USERNAME_RE.test(username);
}

export function validatePassword(password) {
  return typeof password === 'string' && password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX;
}

// ---------- Pembatas percobaan login ----------
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;
const failures = new Map(); // key -> { count, first }

function isLocked(key) {
  const f = failures.get(key);
  if (!f) return false;
  if (Date.now() - f.first > WINDOW_MS) {
    failures.delete(key);
    return false;
  }
  return f.count >= MAX_FAILS;
}

function recordFailure(key) {
  const f = failures.get(key);
  if (!f || Date.now() - f.first > WINDOW_MS) failures.set(key, { count: 1, first: Date.now() });
  else f.count += 1;
}

// ---------- Cookie ----------
function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/api',
    maxAge: SESSION_HOURS * 60 * 60 * 1000
  };
}

const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');

// ---------- Middleware ----------

// Menolak request pengubah data yang tidak membawa header khusus (perlindungan CSRF).
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'VetCat') {
    return res.status(403).json({ error: 'Request ditolak.' });
  }
  next();
}

// Mengisi req.expert bila cookie sesi valid.
export async function loadSession(req, res, next) {
  try {
    const token = readCookie(req, SESSION_COOKIE);
    if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) {
      const { rows } = await pool.query(
        `SELECT e.id, e.username
           FROM expert_sessions s JOIN experts e ON e.id = s.expert_id
          WHERE s.token_hash = $1 AND s.expires_at > now()`,
        [hashToken(token)]
      );
      req.expert = rows[0] || null;
    }
    next();
  } catch (err) {
    next(err);
  }
}

// Hanya pakar yang sudah login yang boleh lanjut.
export function requireExpert(req, res, next) {
  if (!req.expert) return res.status(401).json({ error: 'Silakan login sebagai pakar terlebih dahulu.' });
  next();
}

// ---------- Route login / logout ----------
export function authRoutes(app, route) {
  app.post('/api/auth/login', route(async (req, res) => {
    const username = typeof req.body.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const keys = [`u:${username}`, `ip:${req.ip}`];

    if (keys.some(isLocked)) {
      return res.status(429).json({ error: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.' });
    }

    let expert = null;
    if (validateUsername(username) && password.length <= PASSWORD_MAX) {
      const { rows } = await pool.query(
        'SELECT id, username, password_hash FROM experts WHERE username = $1',
        [username]
      );
      expert = rows[0] || null;
    }
    // scrypt selalu dijalankan, ada atau tidaknya akun, agar waktu respons sama.
    const ok = await verifyPassword(password, expert ? expert.password_hash : DUMMY_HASH);

    if (!expert || !ok) {
      keys.forEach(recordFailure);
      return res.status(401).json({ error: 'Username atau password salah.' });
    }
    keys.forEach(k => failures.delete(k));

    const token = crypto.randomBytes(32).toString('base64url');
    await pool.query('DELETE FROM expert_sessions WHERE expires_at <= now()');
    await pool.query(
      `INSERT INTO expert_sessions (token_hash, expert_id, expires_at)
       VALUES ($1, $2, now() + make_interval(hours => $3))`,
      [hashToken(token), expert.id, SESSION_HOURS]
    );
    res.cookie(SESSION_COOKIE, token, cookieOptions());
    res.json({ username: expert.username });
  }));

  app.post('/api/auth/logout', route(async (req, res) => {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) await pool.query('DELETE FROM expert_sessions WHERE token_hash = $1', [hashToken(token)]);
    const { maxAge: _maxAge, ...opts } = cookieOptions();
    res.clearCookie(SESSION_COOKIE, opts);
    res.json({ ok: true });
  }));

  app.get('/api/auth/me', (req, res) => {
    res.json({ expert: req.expert ? { username: req.expert.username } : null });
  });
}
