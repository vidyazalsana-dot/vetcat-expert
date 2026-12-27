// Koneksi ke database Neon (PostgreSQL).
// DATABASE_URL dibaca dari file .env oleh Node (lihat script di package.json),
// sehingga password database hanya ada di server, tidak pernah dikirim ke browser.
import pg from 'pg';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL belum diisi (file .env di lokal, atau Environment Variables di hosting).');
}

// Library pg sudah memperlakukan sslmode=require sebagai verify-full (sertifikat server dicek).
// Ditulis eksplisit agar perilakunya sama dan peringatan "SECURITY WARNING" tidak muncul.
const connectionString = process.env.DATABASE_URL.replace(/([?&]sslmode=)(prefer|require|verify-ca)\b/, '$1verify-full');

export const pool = new pg.Pool({
  connectionString,
  max: 5
});

// Menjalankan beberapa query sebagai satu transaksi: semua berhasil, atau semua dibatalkan.
export async function transaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
