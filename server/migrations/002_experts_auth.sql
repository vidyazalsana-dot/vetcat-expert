-- Akun pakar. Password TIDAK disimpan asli, hanya hash scrypt (format: scrypt$salt$hash).
CREATE TABLE IF NOT EXISTS experts (
  id            serial PRIMARY KEY,
  username      text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9_.]{3,32}$'),
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Sesi login. Yang disimpan hanya hash SHA-256 dari token, jadi kalau isi tabel
-- ini bocor, token aslinya (yang ada di cookie browser) tetap tidak diketahui.
CREATE TABLE IF NOT EXISTS expert_sessions (
  token_hash text PRIMARY KEY,
  expert_id  integer NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS expert_sessions_expires_idx ON expert_sessions (expires_at);
