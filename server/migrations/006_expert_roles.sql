-- Peran akun pakar:
--   expert = pakar penuh (boleh menambah, mengubah, menghapus basis pengetahuan)
--   viewer = akun demo baca-saja (hanya melihat dashboard dan data, untuk rekruter/penguji)
ALTER TABLE experts ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'expert';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'experts_role_check') THEN
    ALTER TABLE experts ADD CONSTRAINT experts_role_check CHECK (role IN ('expert', 'viewer'));
  END IF;
END $$;
