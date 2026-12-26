-- Data pendaftaran pakar.
ALTER TABLE experts ADD COLUMN IF NOT EXISTS full_name         text;
ALTER TABLE experts ADD COLUMN IF NOT EXISTS email             text;
ALTER TABLE experts ADD COLUMN IF NOT EXISTS email_verified_at timestamptz; -- NULL = email belum diverifikasi
ALTER TABLE experts ADD COLUMN IF NOT EXISTS approved_at       timestamptz; -- NULL = belum disetujui developer
ALTER TABLE experts ADD COLUMN IF NOT EXISTS last_login_at     timestamptz;

-- Satu email hanya boleh dipakai satu akun (huruf besar/kecil dianggap sama).
CREATE UNIQUE INDEX IF NOT EXISTS experts_email_unique ON experts (lower(email));

-- Token link verifikasi email. Hanya hash-nya yang disimpan; sekali pakai; berlaku 24 jam.
CREATE TABLE IF NOT EXISTS email_verifications (
  token_hash text PRIMARY KEY,
  expert_id  integer NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Riwayat aktivitas akun (login berhasil/gagal, logout, daftar, verifikasi).
-- Tidak ada endpoint web untuk membaca tabel ini: hanya bisa dilihat dari server
-- dengan perintah `npm run admin -- logs`.
CREATE TABLE IF NOT EXISTS login_logs (
  id         bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  event      text NOT NULL,
  username   text,
  expert_id  integer REFERENCES experts(id) ON DELETE SET NULL,
  ip         text,
  user_agent text
);

CREATE INDEX IF NOT EXISTS login_logs_created_idx ON login_logs (created_at DESC);
