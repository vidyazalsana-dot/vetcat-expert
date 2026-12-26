-- Menambah kolom tingkat keparahan penyakit (Ringan / Sedang / Bahaya / Darurat).
ALTER TABLE diseases ADD COLUMN IF NOT EXISTS severity text NOT NULL DEFAULT 'Sedang';
