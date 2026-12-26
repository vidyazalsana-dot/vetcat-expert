// Membuat akun pakar baru, atau mengganti password akun yang sudah ada.
// Pakai: npm run expert:create -- <username>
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

const username = (process.argv[2] || '').trim().toLowerCase();
if (!validateUsername(username)) {
  console.error('Pakai: npm run expert:create -- <username>');
  console.error('Username 3-32 karakter: huruf kecil, angka, titik, atau garis bawah.');
  process.exit(1);
}

const password = await askHidden('Password (min. 8 karakter): ');
if (!validatePassword(password)) {
  console.error('Password harus 8-128 karakter.');
  process.exit(1);
}
const confirm = await askHidden('Ulangi password: ');
if (password !== confirm) {
  console.error('Password tidak sama.');
  process.exit(1);
}

const hash = await hashPassword(password);
const { rows } = await pool.query(
  `INSERT INTO experts (username, password_hash) VALUES ($1, $2)
   ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash
   RETURNING (xmax = 0) AS created`,
  [username, hash]
);
// Saat password diganti, semua sesi lama akun itu dihapus.
if (!rows[0].created) {
  await pool.query('DELETE FROM expert_sessions WHERE expert_id = (SELECT id FROM experts WHERE username = $1)', [username]);
}
console.log(rows[0].created ? `Akun pakar "${username}" dibuat.` : `Password "${username}" diperbarui.`);
await pool.end();
