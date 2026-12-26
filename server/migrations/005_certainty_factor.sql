-- Certainty Factor.
-- rules.fact_cf           : CF pakar per gejala pada aturan, mis. {"G01": 0.8, "G02": 0.6}
-- diagnosis_logs.user_cf  : jawaban keyakinan pengguna per gejala, mis. {"G01": 1.0}
-- diagnosis_logs.cf_result: CF gabungan penyakit teratas (0 - 1)
ALTER TABLE rules          ADD COLUMN IF NOT EXISTS fact_cf   jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE diagnosis_logs ADD COLUMN IF NOT EXISTS user_cf   jsonb;
ALTER TABLE diagnosis_logs ADD COLUMN IF NOT EXISTS cf_result numeric(5,4)
  CHECK (cf_result IS NULL OR cf_result BETWEEN 0 AND 1);
