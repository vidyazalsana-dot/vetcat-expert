-- Keterangan tambahan pada riwayat, misalnya alasan email verifikasi gagal dikirim
-- (pesan dari Brevo, tanpa API key), agar developer bisa melihatnya lewat npm run admin -- logs.
ALTER TABLE login_logs ADD COLUMN IF NOT EXISTS detail text;
