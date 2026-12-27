-- Pembatas percobaan (login, daftar, kirim ulang link) disimpan di database, bukan di memori,
-- agar tetap berlaku saat server berjalan sebagai beberapa serverless function (Vercel).
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket   text        NOT NULL,
  key      text        NOT NULL,
  count    integer     NOT NULL,
  reset_at timestamptz NOT NULL,
  PRIMARY KEY (bucket, key)
);
CREATE INDEX IF NOT EXISTS rate_limits_reset_at_idx ON rate_limits (reset_at);
