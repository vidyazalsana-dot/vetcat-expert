// Unit test mesin inferensi (src/expertEngine.js).
// Jalankan: npm test
//
// Angka harapan dihitung manual dari rumus, bukan disalin dari keluaran kode:
//   CF(H,E)     = CF pakar x CF pengguna
//   CF gabungan = CF lama + CF baru x (1 - CF lama)

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateForwardChaining,
  expertCf,
  hasExpertCf,
  interpretCf,
  USER_CF_OPTIONS,
  DEFAULT_EXPERT_CF
} from '../src/expertEngine.js';

const close = (actual, expected, msg) =>
  assert.ok(Math.abs(actual - expected) < 1e-4, `${msg ?? ''} harapan ${expected}, didapat ${actual}`);

const diseases = [
  { id: 'P01', name: 'Panleukopenia', severity: 'Darurat' },
  { id: 'P02', name: 'Flu Kucing', severity: 'Sedang' },
  { id: 'P03', name: 'Scabies', severity: 'Ringan' }
];

const rules = [
  { id: 1, disease_id: 'P01', required_fact_ids: ['G01', 'G02', 'G03'], fact_cf: { G01: 0.8, G02: 0.5, G03: 0.9 } },
  { id: 2, disease_id: 'P02', required_fact_ids: ['G01', 'G04'], fact_cf: { G01: 0.4, G04: 0.7 } },
  { id: 3, disease_id: 'P03', required_fact_ids: ['G05'], fact_cf: { G05: 0.9 } }
];

describe('perhitungan Certainty Factor', () => {
  test('satu gejala: CF = CF pakar x CF pengguna', () => {
    const [r] = evaluateForwardChaining({ G05: 0.8 }, rules, diseases);
    close(r.cf, 0.72); // 0.9 x 0.8
    assert.equal(r.cfPercent, 72);
  });

  test('dua gejala digabung dengan rumus CF kombinasi', () => {
    const r = evaluateForwardChaining({ G01: 0.8, G02: 1.0 }, rules, diseases)
      .find(x => x.disease.id === 'P01');
    // G01: 0.8 x 0.8 = 0.64 ; G02: 0.5 x 1.0 = 0.5
    // gabungan: 0.64 + 0.5 x (1 - 0.64) = 0.82
    close(r.cf, 0.82);
    assert.deepEqual(r.steps.map(s => s.cfHE), [0.64, 0.5]);
    assert.deepEqual(r.steps.map(s => s.combined), [0.64, 0.82]);
    assert.equal(r.steps[1].before, 0.64);
  });

  test('contoh dari uji browser: 3 gejala bobot bawaan 0.6 -> 84,2%', () => {
    const rule = { id: 9, disease_id: 'P01', required_fact_ids: ['G01', 'G02', 'G03'] };
    const [r] = evaluateForwardChaining({ G01: 0.8, G02: 1.0, G03: 0.4 }, [rule], diseases);
    // 0.48 -> 0.48 + 0.6 x 0.52 = 0.792 -> 0.792 + 0.24 x 0.208 = 0.84192
    close(r.cf, 0.8419);
    assert.equal(r.cfPercent, 84.2);
  });

  test('urutan gejala tidak mengubah hasil (rumus kombinasi komutatif)', () => {
    const rule = { id: 9, disease_id: 'P01', required_fact_ids: ['G01', 'G02', 'G03'], fact_cf: { G01: 0.7, G02: 0.3, G03: 0.55 } };
    const reversed = { ...rule, required_fact_ids: ['G03', 'G02', 'G01'] };
    const answers = { G01: 0.6, G02: 1.0, G03: 0.8 };
    const [a] = evaluateForwardChaining(answers, [rule], diseases);
    const [b] = evaluateForwardChaining(answers, [reversed], diseases);
    close(a.cf, b.cf);
  });

  test('menambah gejala tidak pernah menurunkan CF, dan CF tidak melebihi 1', () => {
    let prev = 0;
    const answers = {};
    for (const id of ['G01', 'G02', 'G03']) {
      answers[id] = 1.0;
      const r = evaluateForwardChaining(answers, rules, diseases).find(x => x.disease.id === 'P01');
      assert.ok(r.cf >= prev, `CF turun setelah ${id}`);
      assert.ok(r.cf <= 1, `CF melebihi 1 setelah ${id}`);
      prev = r.cf;
    }
  });

  test('semua gejala sangat yakin dengan bobot 1.0 memberi CF tepat 1', () => {
    const rule = { id: 9, disease_id: 'P01', required_fact_ids: ['G01', 'G02'], fact_cf: { G01: 1, G02: 1 } };
    const [r] = evaluateForwardChaining({ G01: 1, G02: 1 }, [rule], diseases);
    assert.equal(r.cf, 1);
    assert.equal(r.interpretation, 'Sangat mungkin');
  });
});

describe('forward chaining', () => {
  test('tanpa gejala yang cocok, tidak ada hasil', () => {
    assert.deepEqual(evaluateForwardChaining({}, rules, diseases), []);
    assert.deepEqual(evaluateForwardChaining({ G99: 1 }, rules, diseases), []);
  });

  test('aturan tanpa gejala syarat dilewati', () => {
    const empty = { id: 9, disease_id: 'P01', required_fact_ids: [] };
    const noList = { id: 10, disease_id: 'P02' };
    assert.deepEqual(evaluateForwardChaining({ G01: 1 }, [empty, noList], diseases), []);
  });

  test('satu gejala bisa memicu beberapa aturan sekaligus', () => {
    const res = evaluateForwardChaining({ G01: 1.0 }, rules, diseases);
    assert.deepEqual(res.map(r => r.disease.id).sort(), ['P01', 'P02']);
  });

  test('kecocokan sebagian dan penuh', () => {
    const res = evaluateForwardChaining({ G01: 1, G04: 1, G02: 1 }, rules, diseases);
    const p01 = res.find(r => r.disease.id === 'P01');
    const p02 = res.find(r => r.disease.id === 'P02');
    assert.equal(p01.isExactMatch, false);
    assert.equal(p01.matchPercentage, 67); // 2 dari 3
    assert.equal(p02.isExactMatch, true);
    assert.equal(p02.matchPercentage, 100);
  });

  test('hasil diurutkan dari CF tertinggi', () => {
    const res = evaluateForwardChaining({ G01: 1, G04: 1, G05: 0.4 }, rules, diseases);
    // P01: 0.8 ; P02: 0.4 + 0.7 x 0.6 = 0.82 ; P03: 0.9 x 0.4 = 0.36
    assert.deepEqual(res.map(r => r.disease.id), ['P02', 'P01', 'P03']);
    for (let i = 1; i < res.length; i++) assert.ok(res[i - 1].cf >= res[i].cf);
  });

  test('CF sama: kecocokan gejala yang lebih tinggi didahulukan', () => {
    const a = { id: 1, disease_id: 'P01', required_fact_ids: ['G01', 'G02'], fact_cf: { G01: 0.5, G02: 0.5 } };
    const b = { id: 2, disease_id: 'P02', required_fact_ids: ['G01'], fact_cf: { G01: 0.5 } };
    const res = evaluateForwardChaining({ G01: 1 }, [a, b], diseases);
    assert.equal(res[0].cf, res[1].cf);
    assert.equal(res[0].disease.id, 'P02'); // 100% cocok, mengalahkan 50%
  });

  test('penyakit yang tidak ada di daftar memakai data pengganti, bukan error', () => {
    const rule = { id: 9, disease_id: 'P99', required_fact_ids: ['G01'] };
    const [r] = evaluateForwardChaining({ G01: 1 }, [rule], diseases);
    assert.equal(r.disease.id, 'P99');
    assert.equal(r.disease.name, 'Penyakit Tidak Dikenal');
  });

  test('tidak mengubah data masukan', () => {
    const answers = { G01: 0.8, G02: 0.6 };
    const snapshot = JSON.stringify([answers, rules, diseases]);
    evaluateForwardChaining(answers, rules, diseases);
    assert.equal(JSON.stringify([answers, rules, diseases]), snapshot);
  });
});

describe('fasilitas penjelasan', () => {
  test('mencatat gejala terpenuhi, belum terpenuhi, dan id aturan', () => {
    const r = evaluateForwardChaining({ G01: 0.8 }, rules, diseases).find(x => x.disease.id === 'P01');
    assert.equal(r.ruleId, 1);
    assert.deepEqual(r.matchedFacts, ['G01']);
    assert.deepEqual(r.missingFacts, ['G02', 'G03']);
    assert.deepEqual(r.requiredFacts, ['G01', 'G02', 'G03']);
  });

  test('potensi CF bila gejala yang belum terpenuhi juga dialami', () => {
    const r = evaluateForwardChaining({ G01: 0.8 }, rules, diseases).find(x => x.disease.id === 'P01');
    // 0.64 -> + 0.5 x 0.36 = 0.82 -> + 0.9 x 0.18 = 0.982
    close(r.potentialCf, 0.982);
    assert.equal(r.potentialCfPercent, 98.2);
  });

  test('kecocokan penuh: tidak ada gejala tersisa, potensi = CF sekarang', () => {
    const [r] = evaluateForwardChaining({ G05: 0.6 }, rules, diseases);
    assert.deepEqual(r.missingFacts, []);
    assert.equal(r.potentialCf, r.cf);
  });
});

describe('CF pakar', () => {
  test('memakai nilai pakar bila valid', () => {
    assert.equal(expertCf(rules[0], 'G03'), 0.9);
    assert.equal(hasExpertCf(rules[0], 'G03'), true);
  });

  test('nilai kosong atau tidak valid jatuh ke bawaan', () => {
    const rule = { fact_cf: { A: 0, B: 1.5, C: 'abc', D: -0.2, E: null } };
    for (const id of ['A', 'B', 'C', 'D', 'E', 'Z']) {
      assert.equal(expertCf(rule, id), DEFAULT_EXPERT_CF, id);
      assert.equal(hasExpertCf(rule, id), false, id);
    }
    assert.equal(expertCf({}, 'A'), DEFAULT_EXPERT_CF);
    assert.equal(expertCf(undefined, 'A'), DEFAULT_EXPERT_CF);
  });

  test('angka dalam bentuk teks (dari JSON database) tetap terbaca', () => {
    assert.equal(expertCf({ fact_cf: { A: '0.75' } }, 'A'), 0.75);
  });
});

describe('interpretasi dan pilihan keyakinan', () => {
  test('batas kategori interpretasi', () => {
    assert.equal(interpretCf(1), 'Sangat mungkin');
    assert.equal(interpretCf(0.8), 'Sangat mungkin');
    assert.equal(interpretCf(0.7999), 'Kemungkinan besar');
    assert.equal(interpretCf(0.6), 'Kemungkinan besar');
    assert.equal(interpretCf(0.4), 'Mungkin');
    assert.equal(interpretCf(0.39), 'Kemungkinan kecil');
    assert.equal(interpretCf(0.01), 'Kemungkinan kecil');
    assert.equal(interpretCf(0), 'Tidak terindikasi');
  });

  test('pilihan keyakinan pengguna berada di (0, 1] dan berurutan naik', () => {
    const values = USER_CF_OPTIONS.map(o => o.value);
    assert.ok(values.every(v => v > 0 && v <= 1));
    assert.deepEqual(values, [...values].sort((a, b) => a - b));
    assert.equal(new Set(values).size, values.length);
  });
});
