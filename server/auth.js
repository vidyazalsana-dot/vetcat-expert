// Sistem akun pakar: daftar (sign up), verifikasi email, login, logout, dan riwayat login.
//
// Lapisan keamanan:
// 1. SQL injection     : semua query memakai parameter ($1), dan setiap input dicek
//                        formatnya (username, email, panjang) sebelum menyentuh database.
// 2. Password          : di-hash dengan scrypt + salt acak 16 byte; dibandingkan dengan
//                        timingSafeEqual agar waktu respons tidak membocorkan informasi.
// 3. Enumerasi akun    : username salah dan password salah memberi pesan yang SAMA, dan
//                        tetap menjalankan scrypt agar waktu responsnya juga sama.
// 4. Brute force/spam  : percobaan login, daftar, dan kirim ulang email dibatasi per IP.
// 5. Pencurian sesi    : token acak 32 byte di cookie HttpOnly (tidak bisa dibaca JavaScript),
//                        SameSite=Strict, dan Secure saat production. Database hanya
//                        menyimpan hash token. Sesi kedaluwarsa setelah 8 jam.
// 6. CSRF              : setiap request yang mengubah data wajib membawa header
//                        X-Requested-With, yang tidak bisa dikirim oleh situs lain.
// 7. Verifikasi email  : akun baru tidak bisa login sebelum link di email diklik. Link
//                        sekali pakai, berlaku 24 jam, dan hanya hash-nya yang disimpan.
// 8. Persetujuan       : (bawaan aktif) akun juga harus disetujui developer lewat
//                        `npm run admin -- approve <username>`. Matikan dengan
//                        EXPERT_APPROVAL=false di .env.
// 9. Audit             : setiap login berhasil/gagal, logout, daftar, dan verifikasi dicatat
//                        di tabel login_logs (waktu, username, IP, browser).
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { pool, transaction } from './db.js';
import { sendVerificationEmail } from './mailer.js';

const scrypt = promisify(crypto.scrypt);

export const SESSION_COOKIE = 'vetcat_session';
const SESSION_HOURS = 8;
export const VERIFY_HOURS = 24;
const USERNAME_RE = /^[a-z0-9_.]{3,32}$/;
const EMAIL_RE = /^[^\s@<>()[\],;:"]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;
const KEY_LEN = 64;

export const APPROVAL_REQUIRED = process.env.EXPERT_APPROVAL !== 'false';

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

export const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');
export const newToken = () => crypto.randomBytes(32).toString('base64url');

// ---------- Validasi ----------
export function validateUsername(username) {
  return typeof username === 'string' && USERNAME_RE.test(username);
}

export function validateEmail(email) {
  return typeof email === 'string' && email.length <= 254 && EMAIL_RE.test(email);
}

// Minimal 8 karakter, mengandung huruf dan angka.
export function validatePassword(password) {
  return typeof password === 'string'
    && password.length >= PASSWORD_MIN
    && password.length <= PASSWORD_MAX
    && /[A-Za-z]/.test(password)
    && /\d/.test(password);
}

class AuthError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

// ---------- Pembatas percobaan ----------
// Penghitung disimpan di tabel rate_limits (bukan di memori server), agar tetap berlaku
// walaupun request ditangani oleh instance server yang berbeda-beda (serverless).
// Jendela waktu dihitung sejak percobaan pertama, seperti sebelumnya.
function createLimiter(bucket, windowMs, max) {
  const clean = keys => keys.map(k => String(k).slice(0, 200));
  return {
    async anyLocked(keys) {
      const { rows } = await pool.query(
        `SELECT 1 FROM rate_limits
          WHERE bucket = $1 AND key = ANY($2) AND reset_at > now() AND count >= $3 LIMIT 1`,
        [bucket, clean(keys), max]
      );
      return rows.length > 0;
    },
    async hitAll(keys) {
      for (const key of clean(keys)) {
        await pool.query(
          `INSERT INTO rate_limits (bucket, key, count, reset_at)
           VALUES ($1, $2, 1, now() + make_interval(secs => $3))
           ON CONFLICT (bucket, key) DO UPDATE SET
             count    = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.count + 1 END,
             reset_at = CASE WHEN rate_limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END`,
          [bucket, key, windowMs / 1000]
        );
      }
      // Sesekali bersihkan penghitung yang sudah kedaluwarsa.
      if (Math.random() < 0.05) await pool.query('DELETE FROM rate_limits WHERE reset_at <= now()');
    },
    async resetAll(keys) {
      await pool.query('DELETE FROM rate_limits WHERE bucket = $1 AND key = ANY($2)', [bucket, clean(keys)]);
    },
    // Membatalkan satu hitungan, untuk percobaan yang gagal karena kesalahan server (bukan pengguna).
    async refundAll(keys) {
      await pool.query(
        'UPDATE rate_limits SET count = greatest(count - 1, 0) WHERE bucket = $1 AND key = ANY($2) AND reset_at > now()',
        [bucket, clean(keys)]
      );
    }
  };
}

const loginLimiter = createLimiter('login', 15 * 60 * 1000, 5);   // 5 gagal / 15 menit
const signupLimiter = createLimiter('signup', 60 * 60 * 1000, 5); // 5 daftar / jam / IP
const resendLimiter = createLimiter('resend', 60 * 60 * 1000, 3); // 3 kirim ulang / jam

// ---------- Riwayat (audit log) ----------
// Pencatatan tidak boleh menggagalkan proses utama, jadi error-nya hanya dicetak.
async function logEvent(req, event, { username = null, expertId = null, detail = null } = {}) {
  try {
    await pool.query(
      'INSERT INTO login_logs (event, username, expert_id, ip, user_agent, detail) VALUES ($1, $2, $3, $4, $5, $6)',
      [event, username ? String(username).slice(0, 64) : null, expertId, req.ip,
        String(req.get('User-Agent') || '').slice(0, 300), detail ? String(detail).slice(0, 500) : null]
    );
  } catch (err) {
    console.error('Gagal mencatat login_logs:', err.message);
  }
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
    secure: process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL),
    path: '/api',
    maxAge: SESSION_HOURS * 60 * 60 * 1000
  };
}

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
    if (token && TOKEN_RE.test(token)) {
      const { rows } = await pool.query(
        `SELECT e.id, e.username, e.full_name, e.role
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

// Hanya pakar penuh yang boleh mengubah basis pengetahuan.
// Akun demo (role viewer) ditolak di server, bukan hanya disembunyikan tombolnya.
export function requireEditor(req, res, next) {
  if (!req.expert) return res.status(401).json({ error: 'Silakan login sebagai pakar terlebih dahulu.' });
  if (req.expert.role !== 'expert') return res.status(403).json({ error: 'Akun demo hanya bisa melihat data, tidak bisa mengubahnya.' });
  next();
}

const publicExpert = (e) => ({ username: e.username, full_name: e.full_name, role: e.role });

// Membuat token verifikasi baru (token lama milik akun itu dihapus) lalu mengirim email.
async function issueVerification(db, expert) {
  const token = newToken();
  await db.query('DELETE FROM email_verifications WHERE expert_id = $1', [expert.id]);
  await db.query(
    `INSERT INTO email_verifications (token_hash, expert_id, expires_at)
     VALUES ($1, $2, now() + make_interval(hours => $3))`,
    [hashToken(token), expert.id, VERIFY_HOURS]
  );
  await sendVerificationEmail({ to: expert.email, name: expert.full_name || expert.username, token });
}

const str = v => (typeof v === 'string' ? v : '');

// ---------- Route ----------
export function authRoutes(app, route) {
  // Pesan error dari AuthError dikirim ke pengguna; error lain diteruskan ke penangan umum.
  const authRoute = fn => route(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (!(err instanceof AuthError)) throw err;
      res.status(err.status).json({ error: err.message, ...err.extra });
    }
  });

  // ----- Daftar -----
  app.post('/api/auth/signup', authRoute(async (req, res) => {
    const ipKey = `ip:${req.ip}`;
    if (await signupLimiter.anyLocked([ipKey])) {
      throw new AuthError('Terlalu banyak pendaftaran dari jaringan ini. Coba lagi nanti.', 429);
    }

    const fullName = str(req.body.full_name).trim().replace(/\s+/g, ' ');
    const username = str(req.body.username).trim().toLowerCase();
    const email = str(req.body.email).trim().toLowerCase();
    const password = str(req.body.password);

    if (fullName.length < 3 || fullName.length > 100) throw new AuthError('Nama lengkap 3-100 karakter.');
    if (/[<>]/.test(fullName)) throw new AuthError('Nama lengkap tidak boleh mengandung < atau >.');
    if (!validateUsername(username)) throw new AuthError('Username 3-32 karakter: huruf kecil, angka, titik, atau garis bawah.');
    if (!validateEmail(email)) throw new AuthError('Format email tidak valid.');
    if (!validatePassword(password)) throw new AuthError('Password minimal 8 karakter dan harus berisi huruf serta angka.');

    await signupLimiter.hitAll([ipKey]);
    // Hash dibuat lebih dulu agar waktu respons sama, baik email sudah terdaftar atau belum.
    const passwordHash = await hashPassword(password);
    const taken = await pool.query(
      'SELECT username = $1 AS same_username, lower(email) = $2 AS same_email FROM experts WHERE username = $1 OR lower(email) = $2',
      [username, email]
    );
    if (taken.rows.some(r => r.same_username)) throw new AuthError('Username sudah dipakai, pilih yang lain.', 409);

    const okMessage = { message: `Pendaftaran diterima. Cek email ${email} dan klik link verifikasi (berlaku ${VERIFY_HOURS} jam).` };
    // Email yang sudah terdaftar tidak diberitahukan, agar orang lain tidak bisa
    // mengecek email siapa saja yang terdaftar. Responsnya dibuat sama persis.
    if (taken.rows.some(r => r.same_email)) {
      await logEvent(req, 'signup_duplicate_email', { username });
      return res.status(201).json(okMessage);
    }

    // Akun dan token dibuat dalam satu transaksi: jika email gagal dikirim, akun dibatalkan.
    let emailError = null;
    const expert = await transaction(async (db) => {
      const { rows } = await db.query(
        `INSERT INTO experts (username, full_name, email, password_hash)
         VALUES ($1, $2, $3, $4) RETURNING id, username, full_name, email`,
        [username, fullName, email, passwordHash]
      );
      try {
        await issueVerification(db, rows[0]);
      } catch (err) {
        emailError = err;
        throw err;
      }
      return rows[0];
    }).catch(async (err) => {
      if (!emailError) throw err;
      // Alasan dari layanan email dicatat untuk developer (npm run admin -- logs --event email_failed),
      // pengguna hanya menerima pesan umum.
      console.error('Gagal mengirim email verifikasi:', emailError.message);
      await logEvent(req, 'email_failed', { username, detail: emailError.message });
      // Kegagalan layanan email bukan kesalahan pendaftar, jadi tidak dihitung pembatas.
      await signupLimiter.refundAll([ipKey]);
      throw new AuthError('Email verifikasi gagal dikirim. Periksa alamat email atau coba lagi nanti.', 502);
    });

    await logEvent(req, 'signup', { username, expertId: expert.id });
    res.status(201).json(okMessage);
  }));

  // ----- Klik link verifikasi -----
  app.post('/api/auth/verify-email', authRoute(async (req, res) => {
    const token = str(req.body.token);
    const invalid = new AuthError('Link verifikasi tidak valid atau sudah kedaluwarsa. Minta link baru dari halaman login.', 400);
    if (!TOKEN_RE.test(token)) throw invalid;

    const expert = await transaction(async (db) => {
      const { rows } = await db.query(
        `SELECT v.expert_id, e.username, e.approved_at
           FROM email_verifications v JOIN experts e ON e.id = v.expert_id
          WHERE v.token_hash = $1 AND v.used_at IS NULL AND v.expires_at > now()
          FOR UPDATE OF v`,
        [hashToken(token)]
      );
      if (!rows[0]) throw invalid;
      await db.query('UPDATE email_verifications SET used_at = now() WHERE token_hash = $1', [hashToken(token)]);
      await db.query('UPDATE experts SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [rows[0].expert_id]);
      return rows[0];
    });

    await logEvent(req, 'email_verified', { username: expert.username, expertId: expert.expert_id });
    const waiting = APPROVAL_REQUIRED && !expert.approved_at;
    res.json({
      message: waiting
        ? 'Email berhasil diverifikasi. Akun kamu sedang menunggu persetujuan developer sebelum bisa login.'
        : 'Email berhasil diverifikasi. Silakan login.'
    });
  }));

  // ----- Kirim ulang link verifikasi -----
  app.post('/api/auth/resend-verification', authRoute(async (req, res) => {
    const email = str(req.body.email).trim().toLowerCase();
    if (!validateEmail(email)) throw new AuthError('Format email tidak valid.');
    const keys = [`ip:${req.ip}`, `e:${email}`];
    if (await resendLimiter.anyLocked(keys)) throw new AuthError('Terlalu sering meminta link. Coba lagi dalam 1 jam.', 429);
    await resendLimiter.hitAll(keys);

    const { rows } = await pool.query(
      'SELECT id, username, full_name, email FROM experts WHERE lower(email) = $1 AND email_verified_at IS NULL',
      [email]
    );
    if (rows[0]) {
      try {
        await transaction(db => issueVerification(db, rows[0]));
        await logEvent(req, 'verification_resent', { username: rows[0].username, expertId: rows[0].id });
      } catch (err) {
        console.error('Gagal mengirim ulang email verifikasi:', err.message);
        await logEvent(req, 'email_failed', { username: rows[0].username, expertId: rows[0].id, detail: err.message });
      }
    }
    // Jawaban selalu sama, ada atau tidaknya akun dengan email tersebut.
    res.json({ message: 'Jika email tersebut terdaftar dan belum diverifikasi, link baru sudah dikirim.' });
  }));

  // ----- Login -----
  app.post('/api/auth/login', authRoute(async (req, res) => {
    const username = str(req.body.username).trim().toLowerCase();
    const password = str(req.body.password);
    const keys = [`u:${username}`, `ip:${req.ip}`];

    if (await loginLimiter.anyLocked(keys)) {
      await logEvent(req, 'login_locked', { username });
      throw new AuthError('Terlalu banyak percobaan login. Coba lagi dalam 15 menit.', 429);
    }

    let expert = null;
    if (validateUsername(username) && password.length <= PASSWORD_MAX) {
      const { rows } = await pool.query(
        'SELECT id, username, full_name, email, role, password_hash, email_verified_at, approved_at FROM experts WHERE username = $1',
        [username]
      );
      expert = rows[0] || null;
    }
    // scrypt selalu dijalankan, ada atau tidaknya akun, agar waktu respons sama.
    const ok = await verifyPassword(password, expert ? expert.password_hash : DUMMY_HASH);

    if (!expert || !ok) {
      await loginLimiter.hitAll(keys);
      await logEvent(req, 'login_failed', { username, expertId: expert?.id });
      throw new AuthError('Username atau password salah.', 401);
    }
    await loginLimiter.resetAll(keys);

    // Status akun hanya diberitahukan setelah password terbukti benar.
    if (!expert.email_verified_at) {
      await logEvent(req, 'login_unverified', { username, expertId: expert.id });
      throw new AuthError('Email belum diverifikasi. Cek kotak masuk email kamu atau kirim ulang link verifikasi.', 403, {
        code: 'EMAIL_UNVERIFIED',
        email: expert.email
      });
    }
    if (APPROVAL_REQUIRED && !expert.approved_at) {
      await logEvent(req, 'login_pending', { username, expertId: expert.id });
      throw new AuthError('Akun kamu belum disetujui developer. Hubungi pengelola server.', 403);
    }

    const token = newToken();
    await pool.query('DELETE FROM expert_sessions WHERE expires_at <= now()');
    await pool.query(
      `INSERT INTO expert_sessions (token_hash, expert_id, expires_at)
       VALUES ($1, $2, now() + make_interval(hours => $3))`,
      [hashToken(token), expert.id, SESSION_HOURS]
    );
    await pool.query('UPDATE experts SET last_login_at = now() WHERE id = $1', [expert.id]);
    await logEvent(req, 'login_success', { username, expertId: expert.id });

    res.cookie(SESSION_COOKIE, token, cookieOptions());
    res.json(publicExpert(expert));
  }));

  // ----- Logout -----
  app.post('/api/auth/logout', route(async (req, res) => {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) await pool.query('DELETE FROM expert_sessions WHERE token_hash = $1', [hashToken(token)]);
    if (req.expert) await logEvent(req, 'logout', { username: req.expert.username, expertId: req.expert.id });
    const { maxAge: _maxAge, ...opts } = cookieOptions();
    res.clearCookie(SESSION_COOKIE, opts);
    res.json({ ok: true });
  }));

  app.get('/api/auth/me', (req, res) => {
    res.json({ expert: req.expert ? publicExpert(req.expert) : null });
  });
}
