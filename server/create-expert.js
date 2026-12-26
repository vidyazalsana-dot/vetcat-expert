// Membuat akun pakar baru, atau mengganti password akun yang sudah ada.
// Pakai: npm run expert:create -- <username>
//        npm run expert:create -- <username> --demo   (akun demo baca-saja untuk rekruter)
// Password diketik di terminal dan tidak ditampilkan di layar.
import readline from 'node:readline';
import { pool } from './db.js';
import { hashPassword, validateUsername, validatePassword } from './auth.js';

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.stdoutMuted = false;
    rl._writeToOutput = (s) => { if (!rl.stdoutMuted) rl.output.write(s); };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    rl.stdoutMuted = true;
  });
}

const args = process.argv.slice(2);
const role = args.includes('--demo') ? 'viewer' : 'expert';
const username = (args.find(a => !a.startsWith('--')) || '').trim().toLowerCase();
if (!validateUsername(username)) {
  console.error('Pakai: npm run expert:create -- <username>');
  console.error('Username 3-32 karakter: huruf kecil, angka, titik, atau garis bawah.');
  process.exit(1);
}

const password = await askHidden('Password (min. 8 karakter, huruf + angka): ');
if (!validatePassword(password)) {
  console.error('Password minimal 8 karakter dan harus berisi huruf serta angka.');
  process.exit(1);
}
const confirm = await askHidden('Ulangi password: ');
if (password !== confirm) {
  console.error('Password tidak sama.');
  process.exit(1);
}

const hash = await hashPassword(password);
const { rows } = await pool.query(
  // Akun yang dibuat langsung oleh developer dianggap sudah terverifikasi dan disetujui.
  `INSERT INTO experts (username, password_hash, role, email_verified_at, approved_at) VALUES ($1, $2, $3, now(), now())
   ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = EXCLUDED.role
   RETURNING (xmax = 0) AS created`,
  [username, hash, role]
);
// Saat password diganti, semua sesi lama akun itu dihapus.
if (!rows[0].created) {
  await pool.query('DELETE FROM expert_sessions WHERE expert_id = (SELECT id FROM experts WHERE username = $1)', [username]);
}
const kind = role === 'viewer' ? 'Akun demo (baca-saja)' : 'Akun pakar';
console.log(rows[0].created ? `${kind} "${username}" dibuat.` : `${kind} "${username}": password diperbarui.`);
await pool.end();
