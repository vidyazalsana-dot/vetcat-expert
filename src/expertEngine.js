// Mesin inferensi VetCat Expert: Forward Chaining + Certainty Factor (CF).
// File ini dipakai bersama oleh React (src/App.jsx) dan server (server/index.js),
// sehingga hasil di layar dan yang tersimpan di riwayat dihitung dengan cara yang sama.
//
// Alur:
// 1. Forward chaining: setiap aturan "IF gejala-gejala THEN penyakit" diperiksa
//    terhadap gejala yang dipilih pengguna.
// 2. Certainty Factor, untuk setiap gejala yang cocok:
//      CF(H,E) = CF pakar (bobot gejala pada aturan) x CF pengguna (tingkat keyakinan)
//    lalu digabung satu per satu:
//      CF gabungan = CF lama + CF baru x (1 - CF lama)
// 3. Penyakit diurutkan dari CF gabungan tertinggi.
// 4. Fasilitas penjelasan: setiap hasil membawa gejala yang terpenuhi, gejala yang
//    belum terpenuhi, dan langkah perhitungannya, untuk menjawab "Mengapa?".

// Pilihan keyakinan pengguna untuk setiap gejala yang dialami kucing.
export const USER_CF_OPTIONS = [
  { value: 0.4, label: 'Sedikit yakin' },
  { value: 0.6, label: 'Cukup yakin' },
  { value: 0.8, label: 'Yakin' },
  { value: 1.0, label: 'Sangat yakin' }
];
export const DEFAULT_USER_CF = 0.8;

// Bobot bawaan bila pakar belum mengisi CF untuk gejala pada suatu aturan.
export const DEFAULT_EXPERT_CF = 0.6;

const round = (n, digits = 4) => Math.round(n * 10 ** digits) / 10 ** digits;

export function expertCf(rule, factId) {
  const v = Number(rule?.fact_cf?.[factId]);
  return Number.isFinite(v) && v > 0 && v <= 1 ? v : DEFAULT_EXPERT_CF;
}

export function hasExpertCf(rule, factId) {
  const v = Number(rule?.fact_cf?.[factId]);
  return Number.isFinite(v) && v > 0 && v <= 1;
}

// Kategori bacaan hasil CF.
export function interpretCf(cf) {
  if (cf >= 0.8) return 'Sangat mungkin';
  if (cf >= 0.6) return 'Kemungkinan besar';
  if (cf >= 0.4) return 'Mungkin';
  if (cf > 0) return 'Kemungkinan kecil';
  return 'Tidak terindikasi';
}

/**
 * @param {Object<string, number>} answers  gejala yang dipilih -> CF pengguna, mis. { G01: 0.8 }
 * @param {Array} rulesList     [{ id, disease_id, required_fact_ids: [...], fact_cf: { G01: 0.7 } }]
 * @param {Array} diseasesList  [{ id, name, ... }]
 */
export function evaluateForwardChaining(answers, rulesList, diseasesList) {
  const matchedResults = [];

  for (const rule of rulesList) {
    const requiredFacts = rule.required_fact_ids || [];
    const matchedFacts = requiredFacts.filter(factId => answers[factId] !== undefined);
    if (matchedFacts.length === 0) continue;

    // Hitung CF gejala satu per satu, lalu gabungkan.
    let combined = 0;
    const steps = matchedFacts.map((factId, i) => {
      const cfExpert = expertCf(rule, factId);
      const cfUser = Number(answers[factId]);
      const cfHE = round(cfExpert * cfUser);
      const before = combined;
      combined = i === 0 ? cfHE : round(before + cfHE * (1 - before));
      return { factId, cfExpert, cfUser, cfHE, before: round(before), combined };
    });

    // Fasilitas penjelasan: gejala syarat yang belum dialami, dan keyakinan yang
    // bisa dicapai bila gejala-gejala itu ternyata juga dialami (CF pengguna 1.0).
    const missingFacts = requiredFacts.filter(factId => answers[factId] === undefined);
    const potentialCf = missingFacts.reduce(
      (acc, factId) => round(acc + expertCf(rule, factId) * (1 - acc)),
      combined
    );

    const diseaseInfo = diseasesList.find(d => d.id === rule.disease_id);
    matchedResults.push({
      ruleId: rule.id,
      disease: diseaseInfo || { id: rule.disease_id, name: 'Penyakit Tidak Dikenal', severity: 'Sedang', description: '-', first_aid: '-' },
      matchedFacts,
      missingFacts,
      requiredFacts,
      isExactMatch: matchedFacts.length === requiredFacts.length,
      matchPercentage: Math.round((matchedFacts.length / requiredFacts.length) * 100),
      cf: combined,
      cfPercent: Math.round(combined * 1000) / 10, // satu angka di belakang koma
      interpretation: interpretCf(combined),
      potentialCf,
      potentialCfPercent: Math.round(potentialCf * 1000) / 10,
      steps
    });
  }

  // Urutkan dari CF tertinggi; bila sama, dari kecocokan gejala tertinggi.
  return matchedResults.sort((a, b) => b.cf - a.cf || b.matchPercentage - a.matchPercentage);
}
