import React, { useState, useEffect, useMemo, useRef } from 'react';
import { api, setUnauthorizedHandler } from './api';
import { evaluateForwardChaining, USER_CF_OPTIONS, DEFAULT_USER_CF } from './expertEngine';
import ExpertPanel from './ExpertPanel';
import ExpertLogin from './ExpertLogin';
import {
  Stethoscope,
  Activity,
  BookOpen,
  History,
  Database,
  AlertTriangle,
  CheckCircle,
  PlusCircle,
  Search,
  FileText,
  Heart,
  ShieldAlert,
  Info,
  Settings,
  Menu,
  X,
  Sparkles,
  Check,
  Square,
  CheckSquare,
  LogOut,
  UserCheck
} from 'lucide-react';

// Data Cadangan (Fallback) jika Supabase kosong agar UI langsung terisi keluhan
const FALLBACK_FACTS = [
  { id: 'S01', name: 'Demam tinggi (>39.5°C)', category: 'Umum' },
  { id: 'S02', name: 'Lemas / Letargi parah', category: 'Umum' },
  { id: 'S03', name: 'Nafsu makan menurun / Anoreksia', category: 'Umum' },
  { id: 'S04', name: 'Dehidrasi (kulit lambat kembali)', category: 'Umum' },
  { id: 'S06', name: 'Muntah berulang / Busa / Kuning', category: 'Pencernaan' },
  { id: 'S07', name: 'Diare cair / Berdarah / Bau menyengat', category: 'Pencernaan' },
  { id: 'S10', name: 'Bersin-bersin sering', category: 'Pernapasan' },
  { id: 'S11', name: 'Batuk / Napas berbunyi (Grok)', category: 'Pernapasan' },
  { id: 'S13', name: 'Sariawan / Luka di lidah & gusi', category: 'Mulut' },
  { id: 'S16', name: 'Belek / Cairan kental pada mata', category: 'Mata & Hidung' },
  { id: 'S19', name: 'Mengejan saat pipis / Kesakitan', category: 'Perkemihan' },
  { id: 'S23', name: 'Garuk-garuk berlebihan / Gelisah', category: 'Kulit & Bulu' }
];

const FALLBACK_DISEASES = [
  { id: 'D01', name: 'Feline Panleukopenia (Distemper)', severity: 'Darurat', description: 'Virus sangat menular menyerang pencernaan.', first_aid: 'Isolasi, jaga kehangatan, segera bawa ke vet.' },
  { id: 'D02', name: 'Feline Calicivirus (Flu & Sariawan)', severity: 'Sedang', description: 'Infeksi saluran napas atas dengan sariawan.', first_aid: 'Bersihkan mata/hidung, berikan makanan basah hangat.' }
];

const FALLBACK_RULES = [
  { id: 1, disease_id: 'D01', required_fact_ids: ['S01', 'S02', 'S06', 'S07'] },
  { id: 2, disease_id: 'D02', required_fact_ids: ['S01', 'S10', 'S13'] }
];

// Mengubah isian umur (angka + satuan) menjadi jumlah bulan.
function toMonths(age, unit) {
  const n = Number(age);
  return unit === 'tahun' ? Math.round(n * 12) : Math.round(n);
}

// Menampilkan umur dari jumlah bulan, mis. 30 -> "2 tahun 6 bulan".
function formatAge(months) {
  if (months === null || months === undefined) return null;
  if (months < 12) return `${months} bulan`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return rest ? `${years} tahun ${rest} bulan` : `${years} tahun`;
}

export default function App() {
  // Link verifikasi email (/?verify=...) langsung membuka tab pakar.
  const [activeTab, setActiveTab] = useState(
    () => (new URLSearchParams(window.location.search).has('verify') ? 'expert' : 'diagnose')
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

const [facts, setFacts] = useState([]);
  const [diseases, setDiseases] = useState([]);
  const [rules, setRules] = useState([]);
  const [historyRecords, setHistoryRecords] = useState([]);
  const [loading, setLoading] = useState(true); // Mulai dengan status loading true

  const [catProfile, setCatProfile] = useState({ name: '', age: '', ageUnit: 'tahun' });
  // Gejala yang dipilih -> tingkat keyakinan pengguna (CF pengguna), mis. { G01: 0.8 }.
  const [answers, setAnswers] = useState({});
  const selectedFacts = useMemo(() => Object.keys(answers), [answers]);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState('Semua');
  const [diagnosisResults, setDiagnosisResults] = useState(null);
  const [saveStatus, setSaveStatus] = useState(null); // { state: 'saving' | 'saved' | 'error', text }
  const lastSavedKey = useRef(null);
  const resultsRef = useRef(null);

  // Pakar yang sedang login (null = belum login). Status asli disimpan di server.
  const [expert, setExpert] = useState(null);
  const [authNotice, setAuthNotice] = useState(null);

  useEffect(() => {
    fetchAllData();
    api.me().then(res => setExpert(res.expert)).catch(() => setExpert(null));

    // Dibuka dari link verifikasi email: /?verify=<token>
    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get('verify');
    if (verifyToken) {
      // Token langsung dihapus dari alamat browser agar tidak tersimpan di riwayat
      // dan tidak terkirim dua kali.
      window.history.replaceState(null, '', window.location.pathname);
      api.verifyEmail(verifyToken)
        .then(res => setAuthNotice({ type: 'success', text: res.message }))
        .catch(err => setAuthNotice({ type: 'error', text: err.message }));
    }

    // Jika sesi habis saat sedang bekerja, kembali ke form login.
    setUnauthorizedHandler(() => setExpert(null));
  }, []);

  // Menu navigasi (dipakai di desktop dan HP).
  const NAV_ITEMS = [
    { key: 'diagnose', label: 'Diagnosa Pakar', icon: Activity },
    { key: 'history', label: 'Riwayat', icon: History },
    { key: 'expert', label: 'Input Pakar', icon: Database }
  ];

  const goTo = (tab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  // Menu HP bisa ditutup dengan tombol Escape.
  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const onKey = e => { if (e.key === 'Escape') setMobileMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  const handleLogout = async () => {
    try {
      await api.logout();
    } finally {
      setExpert(null);
    }
  };

  async function fetchAllData() {
    setLoading(true);
    try {
      const data = await api.getAll();
      setFacts(data.facts);
      setDiseases(data.diseases);
      setRules(data.rules);
      setHistoryRecords(data.history);
    } catch (err) {
      console.error('Gagal mengambil data dari server:', err);
      alert(`Gagal mengambil data dari server: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }
  
  const categories = useMemo(() => {
    const cats = facts.map(f => f.category || 'Umum').filter(Boolean);
    return ['Semua', ...new Set(cats)];
  }, [facts]);

  const filteredFacts = useMemo(() => {
    return facts.filter(f => {
      const matchCat = activeCategory === 'Semua' || (f.category || 'Umum').toLowerCase() === activeCategory.toLowerCase();
      const matchSearch = f.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          f.id.toLowerCase().includes(searchTerm.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [facts, activeCategory, searchTerm]);

  // Nama gejala dan label keyakinan, untuk fasilitas penjelasan.
  const factNames = useMemo(() => Object.fromEntries(facts.map(f => [f.id, f.name])), [facts]);
  const cfLabel = v => USER_CF_OPTIONS.find(o => o.value === Number(v))?.label || v;

  const handleToggleFact = (id) => {
    setAnswers(prev => {
      const next = { ...prev };
      if (id in next) delete next[id];
      else next[id] = DEFAULT_USER_CF;
      return next;
    });
  };

  const handleAnswerCf = (id, value) => {
    setAnswers(prev => ({ ...prev, [id]: Number(value) }));
  };

  const handleRunForwardChaining = async () => {
    const name = catProfile.name.trim();
    const ageNum = Number(catProfile.age);
    if (!name) {
      alert('Isi nama kucing terlebih dahulu.');
      return;
    }
    if (catProfile.age === '' || !Number.isFinite(ageNum) || ageNum < 0) {
      alert('Isi umur kucing dengan angka yang benar.');
      return;
    }
    const ageMonths = toMonths(ageNum, catProfile.ageUnit);
    if (ageMonths > 360) {
      alert('Umur kucing maksimal 30 tahun.');
      return;
    }
    if (selectedFacts.length === 0) {
      alert('Pilih minimal 1 keluhan / gejala yang dialami oleh kucing!');
      return;
    }

    const answered = { ...answers };
    const results = evaluateForwardChaining(answered, rules, diseases);
    const facts = Object.keys(answered);

    setDiagnosisResults({
      timestamp: new Date().toISOString(),
      // Data pasien & gejala disalin saat diagnosa diproses, agar yang tersimpan
      // ke riwayat sama persis dengan yang didiagnosa walau form diubah setelahnya.
      catProfile: { name, ageMonths },
      selectedFacts: facts,
      selectedCount: facts.length,
      results
    });

    // Di layar kecil, panel hasil ada di bawah daftar gejala: gulir otomatis ke sana.
    if (window.matchMedia('(max-width: 1023px)').matches) {
      requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }

    // Riwayat disimpan otomatis. Diagnosa yang sama persis (nama, umur, gejala)
    // tidak disimpan dua kali bila tombol Proses diklik berulang.
    const key = JSON.stringify([name.toLowerCase(), ageMonths, Object.entries(answered).sort()]);
    if (key === lastSavedKey.current) {
      setSaveStatus({ state: 'saved', text: 'Sudah tersimpan di riwayat' });
      return;
    }

    setSaveStatus({ state: 'saving', text: 'Menyimpan ke riwayat...' });
    try {
      await api.saveHistory({
        cat_name: name,
        cat_age_months: ageMonths,
        answers: answered
      });
      lastSavedKey.current = key;
      setSaveStatus({ state: 'saved', text: 'Tersimpan otomatis di riwayat' });
      fetchAllData();
    } catch (e) {
      setSaveStatus({ state: 'error', text: `Gagal menyimpan riwayat: ${e.message}` });
    }
  };

  const getSeverityBadge = (severity) => {
    switch (severity) {
      case 'Darurat':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-700 border border-rose-300 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> Darurat</span>;
      case 'Bahaya':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1"><ShieldAlert className="w-3.5 h-3.5" /> Bahaya</span>;
      case 'Sedang':
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-yellow-100 text-yellow-800 border border-yellow-300 flex items-center gap-1"><Info className="w-3.5 h-3.5" /> Sedang</span>;
      default:
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1"><CheckCircle className="w-3.5 h-3.5" /> Ringan</span>;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans flex flex-col">
      <header className="bg-teal-700 text-white shadow-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center space-x-3 cursor-pointer min-w-0" onClick={() => goTo('diagnose')}>
              <div className="bg-white p-2 rounded-xl text-teal-700 shadow-inner">
                <Stethoscope className="w-6 h-6" />
              </div>
              <div>
                <h1 className="font-bold text-lg leading-tight flex items-center gap-2">
                  VetCat Expert <span className="hidden sm:inline text-xs bg-teal-500 text-teal-100 px-2 py-0.5 rounded-full font-mono">Forward Chaining</span>
                </h1>
                <p className="text-xs text-teal-200">Sistem Pakar Diagnosa Kesehatan Kucing</p>
              </div>
            </div>

            {/* Navigasi desktop */}
            <nav className="hidden md:flex space-x-1" aria-label="Navigasi utama">
              {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  onClick={() => goTo(key)}
                  aria-current={activeTab === key ? 'page' : undefined}
                  className={`px-3 py-2 rounded-lg text-sm font-medium transition flex items-center gap-2 cursor-pointer ${activeTab === key ? 'bg-teal-800 text-white' : 'text-teal-100 hover:bg-teal-600'}`}
                >
                  <Icon className="w-4 h-4" /> {label}
                </button>
              ))}
              {expert && (
                <div className="flex items-center gap-2 pl-3 ml-2 border-l border-teal-500">
                  <span className="text-xs text-teal-100 flex items-center gap-1">
                    <UserCheck className="w-4 h-4" /> {expert.full_name || expert.username}
                  </span>
                  <button onClick={handleLogout} className="px-3 py-2 rounded-lg text-sm font-medium text-teal-100 hover:bg-teal-600 flex items-center gap-2 cursor-pointer">
                    <LogOut className="w-4 h-4" /> Keluar
                  </button>
                </div>
              )}
            </nav>

            {/* Tombol menu HP */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(open => !open)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-menu"
              aria-label={mobileMenuOpen ? 'Tutup menu' : 'Buka menu'}
              className="md:hidden p-2 -mr-2 rounded-lg text-teal-50 hover:bg-teal-600 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>

        {/* Menu HP */}
        {mobileMenuOpen && (
          <nav id="mobile-menu" aria-label="Navigasi utama" className="md:hidden border-t border-teal-600 bg-teal-700 px-4 pb-4 pt-2 space-y-1 shadow-lg">
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => goTo(key)}
                aria-current={activeTab === key ? 'page' : undefined}
                className={`w-full px-3 py-3 rounded-lg text-base font-medium flex items-center gap-3 cursor-pointer ${activeTab === key ? 'bg-teal-800 text-white' : 'text-teal-50 hover:bg-teal-600'}`}
              >
                <Icon className="w-5 h-5" /> {label}
              </button>
            ))}
            {expert && (
              <div className="mt-2 pt-3 border-t border-teal-600 flex items-center justify-between gap-2">
                <span className="text-sm text-teal-100 flex items-center gap-2 min-w-0">
                  <UserCheck className="w-5 h-5 shrink-0" />
                  <span className="truncate">{expert.full_name || expert.username}</span>
                </span>
                <button onClick={() => { setMobileMenuOpen(false); handleLogout(); }} className="px-3 py-2 rounded-lg text-sm font-medium text-teal-50 hover:bg-teal-600 flex items-center gap-2 cursor-pointer shrink-0">
                  <LogOut className="w-4 h-4" /> Keluar
                </button>
              </div>
            )}
          </nav>
        )}
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {activeTab === 'diagnose' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            
            {/* KOLOM KIRI: PILIH KELUHAN */}
            <div className="lg:col-span-7 space-y-6">
              {/* Data Kucing */}
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 space-y-4">
                <h3 className="text-base font-bold text-slate-800 flex items-center gap-2 border-b pb-3">
                  <Heart className="w-5 h-5 text-teal-600" /> Data Kucing
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="cat-name" className="block text-xs font-semibold text-slate-600 mb-1">Nama Kucing *</label>
                    <input
                      id="cat-name"
                      type="text"
                      maxLength={100}
                      placeholder="mis: Mochi"
                      value={catProfile.name}
                      onChange={e => setCatProfile({ ...catProfile, name: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="cat-age" className="block text-xs font-semibold text-slate-600 mb-1">Umur *</label>
                    <div className="flex gap-2">
                      <input
                        id="cat-age"
                        type="number"
                        min="0"
                        max={catProfile.ageUnit === 'tahun' ? 30 : 360}
                        step={catProfile.ageUnit === 'tahun' ? '0.5' : '1'}
                        placeholder="mis: 2"
                        value={catProfile.age}
                        onChange={e => setCatProfile({ ...catProfile, age: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:outline-none"
                      />
                      <select
                        aria-label="Satuan umur"
                        value={catProfile.ageUnit}
                        onChange={e => setCatProfile({ ...catProfile, ageUnit: e.target.value })}
                        className="px-2 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:outline-none bg-white"
                      >
                        <option value="bulan">bulan</option>
                        <option value="tahun">tahun</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 space-y-4">
                <div className="flex items-center justify-between border-b pb-3">
                  <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                    <Activity className="w-5 h-5 text-teal-600" /> Pilih Keluhan / Gejala Kucing
                  </h3>
                  <span className="text-xs font-bold px-3 py-1 bg-teal-50 text-teal-700 rounded-full">
                    {selectedFacts.length} Dipilih
                  </span>
                </div>

                {/* Search Bar */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    placeholder="Cari keluhan (mis: Demam, Muntah, Bersin)..."
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  />
                </div>

                {/* Kategori Filter */}
                <div className="flex flex-wrap gap-1.5">
                  {categories.map(cat => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setActiveCategory(cat)}
                      className={`px-3 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
                        activeCategory === cat ? 'bg-teal-700 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {/* Daftar Checkbox Keluhan */}
                <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                  {filteredFacts.length === 0 ? (
                    <div className="text-center py-8 text-slate-400 text-sm">
                      Keluhan tidak ditemukan.
                    </div>
                  ) : (
                    filteredFacts.map(fact => {
                      const isChecked = selectedFacts.includes(fact.id);
                      return (
                        <div
                          key={fact.id}
                          onClick={() => handleToggleFact(fact.id)}
                          className={`p-3 rounded-xl border transition flex items-center justify-between cursor-pointer ${
                            isChecked ? 'bg-teal-50/80 border-teal-400 shadow-sm' : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            {isChecked ? <CheckSquare className="w-5 h-5 text-teal-600" /> : <Square className="w-5 h-5 text-slate-400" />}
                            <div>
                              <span className="text-xs font-mono font-bold text-teal-700 mr-2">[{fact.id}]</span>
                              <span className="text-sm font-semibold text-slate-800">{fact.name}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {isChecked && (
                              <select
                                aria-label={`Seberapa yakin kucing mengalami ${fact.name}`}
                                value={answers[fact.id]}
                                onClick={e => e.stopPropagation()}
                                onChange={e => handleAnswerCf(fact.id, e.target.value)}
                                className="text-xs border border-teal-300 bg-white rounded-lg px-2 py-1 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                              >
                                {USER_CF_OPTIONS.map(o => (
                                  <option key={o.value} value={o.value}>{o.label} ({o.value.toFixed(1)})</option>
                                ))}
                              </select>
                            )}
                            <span className="text-[10px] text-teal-700 bg-teal-100 px-2 py-0.5 rounded font-medium">
                              {fact.category || 'Umum'}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <button
                  onClick={handleRunForwardChaining}
                  className="w-full bg-teal-600 hover:bg-teal-700 text-white font-bold py-3 px-4 rounded-xl shadow-md transition flex items-center justify-center gap-2 text-base mt-4 cursor-pointer"
                >
                  <Sparkles className="w-5 h-5 text-amber-300" />
                  Proses Diagnosa
                </button>
              </div>
            </div>

            {/* KOLOM KANAN: HASIL DIAGNOSA */}
            <div className="lg:col-span-5">
              <div ref={resultsRef} className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 space-y-5 lg:sticky lg:top-20 scroll-mt-20">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                  <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2 whitespace-nowrap">
                    <Stethoscope className="w-5 h-5 text-teal-600" /> Hasil Diagnosa
                  </h3>
                  {saveStatus && (
                    <span
                      role="status"
                      className={`text-xs font-semibold px-3 py-1.5 rounded-lg border flex items-center gap-1 ${
                        saveStatus.state === 'error'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : saveStatus.state === 'saving'
                            ? 'bg-slate-50 text-slate-600 border-slate-200'
                            : 'bg-teal-50 text-teal-700 border-teal-200'
                      }`}
                    >
                      {saveStatus.state === 'error' ? <AlertTriangle className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                      {saveStatus.text}
                    </span>
                  )}
                </div>

                {diagnosisResults && (
                  <p className="text-sm text-slate-600">
                    Pasien: <strong className="text-slate-800">{diagnosisResults.catProfile.name}</strong>
                    <span className="text-slate-400"> · {formatAge(diagnosisResults.catProfile.ageMonths)}</span>
                  </p>
                )}

                {!diagnosisResults ? (
                  <div className="text-center py-12 px-4 space-y-3">
                    <Activity className="w-8 h-8 text-teal-600 mx-auto" />
                    <h4 className="font-semibold text-slate-700">Belum Ada Hasil Diagnosa</h4>
                    <p className="text-xs text-slate-500">Centang keluhan di sebelah kiri lalu klik tombol proses.</p>
                  </div>
                ) : diagnosisResults.results.length === 0 ? (
                  <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-4 text-sm">
                    Tidak ada aturan rule yang cocok dengan kombinasi keluhan ini.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {diagnosisResults.results.map((res, idx) => {
                      const top = idx === 0;
                      return (
                        <div key={res.ruleId} className={`rounded-2xl p-4 border ${top ? 'bg-emerald-50 border-emerald-400' : 'bg-slate-50 border-slate-200'}`}>
                          <div className="flex justify-between items-start gap-3">
                            <div>
                              <span className="text-[10px] font-bold text-teal-700 uppercase">
                                {top ? 'Diagnosa utama · ' : ''}{res.interpretation}
                              </span>
                              <h4 className="text-base font-bold text-slate-900">{res.disease?.name}</h4>
                            </div>
                            {getSeverityBadge(res.disease?.severity)}
                          </div>

                          {/* Tingkat keyakinan (Certainty Factor) */}
                          <div className="mt-3">
                            <div className="flex items-baseline justify-between">
                              <span className="text-xs text-slate-600">Tingkat keyakinan (CF)</span>
                              <span className="text-xl font-bold text-slate-900 tabular-nums">{res.cfPercent.toLocaleString('id-ID')}%</span>
                            </div>
                            <div className="h-2 mt-1 rounded-r bg-slate-200" role="presentation">
                              <div className="h-2 bg-teal-600" style={{ width: `${Math.max(res.cfPercent, 1)}%`, borderRadius: '0 4px 4px 0' }} />
                            </div>
                            <p className="text-[11px] text-slate-500 mt-1">
                              Gejala cocok {res.matchedFacts.length} dari {res.requiredFacts.length} ({res.matchPercentage}%)
                            </p>
                          </div>

                          {/* Fasilitas penjelasan: mengapa sistem sampai pada kesimpulan ini */}
                          <details className="mt-3 text-xs" open={top}>
                            <summary className="cursor-pointer text-teal-700 font-semibold">Mengapa {res.disease?.name}?</summary>
                            <div className="mt-2 space-y-2 text-slate-700">
                              <p>
                                Aturan <strong>R{res.ruleId}</strong> terpicu karena <strong>{res.matchedFacts.length} dari {res.requiredFacts.length}</strong> gejala
                                syaratnya dialami kucing. Dari tingkat keyakinan setiap gejala, sistem menghitung
                                keyakinan <strong>{res.cfPercent.toLocaleString('id-ID')}%</strong> ({res.interpretation.toLowerCase()}).
                              </p>

                              <div>
                                <p className="font-semibold text-slate-800">Gejala yang terpenuhi</p>
                                <ul className="mt-1 space-y-1">
                                  {res.steps.map(st => (
                                    <li key={st.factId} className="flex items-start gap-1.5">
                                      <CheckCircle className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" aria-hidden="true" />
                                      <span>
                                        <span className="font-mono text-teal-700">{st.factId}</span> {factNames[st.factId] || ''}
                                        <span className="text-slate-500"> — {cfLabel(st.cfUser).toLowerCase()} ({st.cfUser}), bobot pakar {st.cfExpert}</span>
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>

                              <div>
                                <p className="font-semibold text-slate-800">Gejala yang belum terpenuhi</p>
                                {res.missingFacts.length === 0 ? (
                                  <p className="mt-1 text-slate-500">Semua gejala syarat aturan ini terpenuhi.</p>
                                ) : (
                                  <>
                                    <ul className="mt-1 space-y-1">
                                      {res.missingFacts.map(id => (
                                        <li key={id} className="flex items-start gap-1.5">
                                          <Square className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                                          <span><span className="font-mono text-slate-500">{id}</span> {factNames[id] || ''}</span>
                                        </li>
                                      ))}
                                    </ul>
                                    <p className="mt-1 text-slate-500">
                                      Jika gejala di atas juga dialami (sangat yakin), keyakinan bisa naik hingga{' '}
                                      <strong className="text-slate-700">{res.potentialCfPercent.toLocaleString('id-ID')}%</strong>.
                                      Periksa kembali kondisi kucing untuk gejala tersebut.
                                    </p>
                                  </>
                                )}
                              </div>
                            </div>
                          </details>

                          <details className="mt-2 text-xs">
                            <summary className="cursor-pointer text-teal-700 font-semibold">Lihat perhitungan CF</summary>
                            <p className="mt-2 text-slate-600">
                              <strong>Aturan:</strong> IF ({res.requiredFacts.join(' AND ')}) THEN {res.disease?.id}
                            </p>
                            <table className="w-full mt-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
                              <thead className="bg-slate-50 text-slate-600">
                                <tr>
                                  <th className="text-left px-2 py-1">Gejala</th>
                                  <th className="text-right px-2 py-1">CF pakar</th>
                                  <th className="text-right px-2 py-1">CF user</th>
                                  <th className="text-right px-2 py-1">CF(H,E)</th>
                                  <th className="text-right px-2 py-1">CF gabungan</th>
                                </tr>
                              </thead>
                              <tbody className="tabular-nums">
                                {res.steps.map((st, k) => (
                                  <tr key={st.factId} className="border-t border-slate-100">
                                    <td className="px-2 py-1 font-mono">{st.factId}</td>
                                    <td className="px-2 py-1 text-right">{st.cfExpert}</td>
                                    <td className="px-2 py-1 text-right">{st.cfUser}</td>
                                    <td className="px-2 py-1 text-right">{st.cfHE}</td>
                                    <td className="px-2 py-1 text-right" title={k === 0 ? 'CF gejala pertama' : `${st.before} + ${st.cfHE} × (1 − ${st.before})`}>
                                      {st.combined}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            <p className="mt-2 text-slate-500">
                              CF(H,E) = CF pakar × CF user. CF gabungan = CF lama + CF baru × (1 − CF lama).
                            </p>
                          </details>

                          {top && (
                            <div className="mt-3 bg-white p-3 rounded-xl border border-emerald-200 text-xs space-y-1">
                              <p><strong>Deskripsi:</strong> {res.disease?.description}</p>
                              <p className="text-rose-700"><strong>Penanganan:</strong> {res.disease?.first_aid}</p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

          </div>
        )}

        {activeTab === 'expert' && (
          expert
            ? <ExpertPanel facts={facts} diseases={diseases} rules={rules} onDataChanged={fetchAllData} readOnly={expert.role === 'viewer'} />
            : <ExpertLogin onLoggedIn={(e) => { setAuthNotice(null); setExpert(e); }} notice={authNotice} />
        )}

        {activeTab === 'history' && (
          <div className="space-y-6">
            <h2 className="text-2xl font-bold text-slate-800">Riwayat Diagnosis</h2>
            <div className="space-y-3">
              {historyRecords.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada riwayat tersimpan.</p>
              ) : (
                historyRecords.map(log => (
                  <div key={log.id} className="bg-white p-4 rounded-xl border flex justify-between items-center">
                    <div>
                      <h4 className="font-bold text-slate-800">
                        {log.cat_name}
                        {log.cat_age_months !== null && log.cat_age_months !== undefined && (
                          <span className="ml-2 text-xs font-normal text-slate-500">({formatAge(log.cat_age_months)})</span>
                        )}
                      </h4>
                      <p className="text-xs text-slate-500">
                        Penyakit:{' '}
                        {log.diseases?.name
                          ? <strong className="text-teal-700">{log.diseases.name}</strong>
                          : <span className="italic">tidak ada aturan yang cocok</span>}
                        {log.cf_result !== null && log.cf_result !== undefined && (
                          <span className="ml-2 text-slate-600">· keyakinan {(Number(log.cf_result) * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%</span>
                        )}
                      </p>
                    </div>
                    <span className="text-xs text-slate-400">{new Date(log.created_at).toLocaleDateString('id-ID')}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}