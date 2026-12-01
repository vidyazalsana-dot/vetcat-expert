export function evaluateForwardChaining(selectedFactIds, rulesList, diseasesList) {
  const matchedResults = [];

  for (const rule of rulesList) {
    const requiredFacts = rule.required_fact_ids || [];
    
    // Cek apakah semua gejala syarat (required facts) ada di dalam gejala yang dipilih user
    const matchedFacts = requiredFacts.filter(factId => selectedFactIds.includes(factId));
    
    // Exact Match jika semua syarat terpenuhi
    const isExactMatch = requiredFacts.length > 0 && matchedFacts.length === requiredFacts.length;
    
    // Hitung persentase kecocokan
    const matchPercentage = requiredFacts.length > 0 
      ? Math.round((matchedFacts.length / requiredFacts.length) * 100) 
      : 0;

    const diseaseInfo = diseasesList.find(d => d.id === rule.disease_id);

    if (matchedFacts.length > 0) {
      matchedResults.push({
        ruleId: rule.id,
        disease: diseaseInfo || { name: 'Penyakit Tidak Dikenal', severity: 'Sedang', description: '-', first_aid: '-' },
        matchedFacts,
        requiredFacts,
        isExactMatch,
        matchPercentage
      });
    }
  }

  // Urutkan berdasarkan persentase kecocokan tertinggi
  return matchedResults.sort((a, b) => b.matchPercentage - a.matchPercentage);
}