-- Umur kucing pada riwayat diagnosa, disimpan dalam satuan bulan (0 - 360 bulan / 30 tahun).
ALTER TABLE diagnosis_logs ADD COLUMN IF NOT EXISTS cat_age_months integer
  CHECK (cat_age_months IS NULL OR cat_age_months BETWEEN 0 AND 360);
