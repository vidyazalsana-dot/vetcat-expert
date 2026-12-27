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
//   npm run admin -- link <username> [--url https://alamat-aplikasi]
//                                             buat link verifikasi email tanpa mengirim email
//   npm run admin -- unblock [ip-atau-username]
//                                             buka blokir pembatas login/daftar (tanpa argumen: semua)
//   npm run admin -- revoke <username>        cabut persetujuan + paksa logout
import { pool, transaction } from './db.js';
import { hashToken, newToken, VERIFY_HOURS } from './auth.js';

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
  logout: 'Logout',
  email_failed: 'Email verifikasi GAGAL dikirim'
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
    `SELECT created_at, event, username, ip, user_agent, detail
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
  // Keterangan (mis. alasan email gagal) dicetak utuh di bawah tabel agar tidak terpotong.
  const withDetail = rows.filter(r => r.detail);
  for (const r of withDetail) console.log(`\n[${fmt(r.created_at)}] ${r.username || '-'}: ${r.detail}`);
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

// Membuat link verifikasi baru dan mencetaknya di terminal (tanpa email).
// Link lama milik akun itu tidak berlaku lagi. Hanya bisa dijalankan pemegang .env (developer).
async function verificationLink(username, args) {
  const { rows } = await pool.query(
    'SELECT id, username, email, email_verified_at FROM experts WHERE username = lower($1)', [username]
  );
  const expert = rows[0];
  if (!expert) return console.error(`Akun "${username}" tidak ditemukan.`);
  if (expert.email_verified_at) return console.log(`Email akun "${expert.username}" sudah diverifikasi. Lanjutkan dengan: npm run admin -- approve ${expert.username}`);

  const token = newToken();
  await transaction(async (db) => {
    await db.query('DELETE FROM email_verifications WHERE expert_id = $1', [expert.id]);
    await db.query(
      `INSERT INTO email_verifications (token_hash, expert_id, expires_at)
       VALUES ($1, $2, now() + make_interval(hours => $3))`,
      [hashToken(token), expert.id, VERIFY_HOURS]
    );
  });
  const base = option(args, 'url', process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, '');
  console.log(`Link verifikasi untuk "${expert.username}" (${expert.email}), berlaku ${VERIFY_HOURS} jam, sekali pakai:\n`);
  console.log(`  ${base}/?verify=${token}\n`);
  console.log('Buka link di browser. Setelah itu setujui akunnya: npm run admin -- approve ' + expert.username);
}

// Membuka blokir pembatas percobaan (login, daftar, kirim ulang link).
// Tanpa argumen: hapus semua blokir. Dengan argumen: hanya untuk IP atau username itu.
async function unblock(target) {
  const keys = target ? [`ip:${target}`, `u:${target.toLowerCase()}`, `e:${target.toLowerCase()}`] : null;
  const { rows } = await pool.query(
    `DELETE FROM rate_limits WHERE ($1::text[] IS NULL OR key = ANY($1)) RETURNING bucket, key, count, reset_at`,
    [keys]
  );
  if (rows.length === 0) return console.log(target ? `Tidak ada blokir untuk "${target}".` : 'Tidak ada blokir aktif.');
  const active = rows.filter(r => new Date(r.reset_at) > new Date());
  for (const r of active) console.log(`Dibuka: ${r.bucket} ${r.key} (${r.count}x percobaan)`);
  console.log(`${active.length} blokir/penghitung aktif dibuka${rows.length > active.length ? `, ${rows.length - active.length} catatan kedaluwarsa dibersihkan` : ''}.`);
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
  else if (command === 'unblock') await unblock(args[0]);
  else if (command === 'link' && args[0] && !args[0].startsWith('--')) await verificationLink(args[0], args.slice(1));
  else if (command === 'revoke' && args[0]) await revoke(args[0]);
  else {
    console.log(`Perintah:
  npm run admin -- logs [--limit 50] [--user <username>] [--event <jenis>]
  npm run admin -- accounts
  npm run admin -- approve <username>
  npm run admin -- link <username> [--url https://alamat-aplikasi]
  npm run admin -- unblock [ip-atau-username]
  npm run admin -- revoke <username>

Jenis event: ${Object.keys(EVENT_LABEL).join(', ')}`);
  }
} finally {
  await pool.end();
}
