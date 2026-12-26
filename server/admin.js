// Alat khusus developer / pemegang server. Membaca database langsung memakai
// DATABASE_URL di .env, sehingga TIDAK bisa diakses dari browser atau internet.
//
// Pakai:
//   npm run admin -- logs                     20 aktivitas login terakhir
//   npm run admin -- logs --limit 100         jumlah baris lain
//   npm run admin -- logs --user budi         hanya untuk username tertentu
//   npm run admin -- logs --event login_failed
//   npm run admin -- accounts                 daftar semua akun pakar + statusnya
//   npm run admin -- approve <username>       setujui akun (setelah email terverifikasi)
//   npm run admin -- revoke <username>        cabut persetujuan + paksa logout
import { pool } from './db.js';

const EVENT_LABEL = {
  signup: 'Daftar akun',
  signup_duplicate_email: 'Daftar (email sudah dipakai)',
  email_verified: 'Email diverifikasi',
  verification_resent: 'Kirim ulang link verifikasi',
  login_success: 'Login BERHASIL',
  login_failed: 'Login gagal (password/username salah)',
  login_locked: 'Login diblokir (terlalu banyak percobaan)',
  login_unverified: 'Login ditolak (email belum diverifikasi)',
  login_pending: 'Login ditolak (belum disetujui)',
  logout: 'Logout'
};

const fmt = d => (d ? new Date(d).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'medium' }) : '-');

function option(args, name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

async function showLogs(args) {
  const limit = Math.min(Math.max(parseInt(option(args, 'limit', '20'), 10) || 20, 1), 1000);
  const user = option(args, 'user', null);
  const event = option(args, 'event', null);
  const { rows } = await pool.query(
    `SELECT created_at, event, username, ip, user_agent
       FROM login_logs
      WHERE ($1::text IS NULL OR username = lower($1))
        AND ($2::text IS NULL OR event = $2)
      ORDER BY created_at DESC
      LIMIT $3`,
    [user, event, limit]
  );
  if (rows.length === 0) return console.log('Belum ada riwayat.');
  console.table(rows.map(r => ({
    Waktu: fmt(r.created_at),
    Aktivitas: EVENT_LABEL[r.event] || r.event,
    Username: r.username || '-',
    IP: r.ip || '-',
    Browser: (r.user_agent || '-').slice(0, 40)
  })));
}

async function showAccounts() {
  const { rows } = await pool.query(
    `SELECT username, full_name, email, role, created_at, email_verified_at, approved_at, last_login_at
       FROM experts ORDER BY created_at`
  );
  if (rows.length === 0) return console.log('Belum ada akun pakar.');
  console.table(rows.map(r => ({
    Username: r.username,
    Nama: r.full_name || '-',
    Peran: r.role === 'viewer' ? 'demo' : 'pakar',
    Email: r.email || '-',
    Daftar: fmt(r.created_at),
    'Email OK': r.email_verified_at ? 'Ya' : 'Belum',
    Disetujui: r.approved_at ? 'Ya' : 'Belum',
    'Login terakhir': fmt(r.last_login_at)
  })));
}

async function approve(username) {
  const { rows } = await pool.query('SELECT email_verified_at, approved_at FROM experts WHERE username = lower($1)', [username]);
  if (!rows[0]) return console.error(`Akun "${username}" tidak ditemukan.`);
  if (!rows[0].email_verified_at) return console.error(`Email akun "${username}" belum diverifikasi. Tunggu sampai pemilik akun mengklik link verifikasi.`);
  if (rows[0].approved_at) return console.log(`Akun "${username}" sudah disetujui sebelumnya.`);
  await pool.query('UPDATE experts SET approved_at = now() WHERE username = lower($1)', [username]);
  console.log(`Akun "${username}" disetujui dan sekarang bisa login.`);
}

async function revoke(username) {
  const { rowCount } = await pool.query('UPDATE experts SET approved_at = NULL WHERE username = lower($1)', [username]);
  if (!rowCount) return console.error(`Akun "${username}" tidak ditemukan.`);
  await pool.query('DELETE FROM expert_sessions WHERE expert_id = (SELECT id FROM experts WHERE username = lower($1))', [username]);
  console.log(`Persetujuan akun "${username}" dicabut dan semua sesinya dikeluarkan.`);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'logs') await showLogs(args);
  else if (command === 'accounts') await showAccounts();
  else if (command === 'approve' && args[0]) await approve(args[0]);
  else if (command === 'revoke' && args[0]) await revoke(args[0]);
  else {
    console.log(`Perintah:
  npm run admin -- logs [--limit 50] [--user <username>] [--event <jenis>]
  npm run admin -- accounts
  npm run admin -- approve <username>
  npm run admin -- revoke <username>

Jenis event: ${Object.keys(EVENT_LABEL).join(', ')}`);
  }
} finally {
  await pool.end();
}
