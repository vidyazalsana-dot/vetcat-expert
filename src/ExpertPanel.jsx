import React, { useState, useMemo } from 'react';
import { api } from './api';
import ExpertDashboard from './ExpertDashboard';
import { hasExpertCf } from './expertEngine';
import {
  PlusCircle,
  Pencil,
  Trash2,
  Save,
  X,
  ListChecks,
  Stethoscope,
  CheckSquare,
  Square,
  Search,
  LayoutDashboard
} from 'lucide-react';

const SEVERITIES = ['Ringan', 'Sedang', 'Bahaya', 'Darurat'];

// Membuat kode berikutnya mengikuti awalan yang sudah dipakai di data,
// mis. G01, G02 ... untuk gejala dan P01, P02 ... untuk penyakit.
function nextId(fallbackPrefix, items) {
  const parsed = items
    .map(item => String(item.id).match(/^([A-Za-z]+)(\d+)$/))
    .filter(Boolean);
  const prefix = parsed[0]?.[1].toUpperCase() || fallbackPrefix;
  const max = parsed
    .filter(m => m[1].toUpperCase() === prefix)
    .reduce((acc, m) => Math.max(acc, parseInt(m[2], 10)), 0);
  return `${prefix}${String(max + 1).padStart(2, '0')}`;
}

const emptyFact = { name: '', category: 'Umum' };
// fact_cf: CF pakar per gejala, mis. { G01: '0.8' } (string selama diketik di form).
const emptyDisease = { name: '', severity: 'Sedang', description: '', first_aid: '', fact_ids: [], fact_cf: {} };

export default function ExpertPanel({ facts, diseases, rules, onDataChanged, readOnly = false }) {
  const [section, setSection] = useState('dashboard');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  // ---------- State form gejala ----------
  const [factForm, setFactForm] = useState(emptyFact);
  const [editingFactId, setEditingFactId] = useState(null);

  // ---------- State form diagnosa ----------
  const [diseaseForm, setDiseaseForm] = useState(emptyDisease);
  const [editingDiseaseId, setEditingDiseaseId] = useState(null);
  const [factSearch, setFactSearch] = useState('');

  const existingCategories = useMemo(
    () => [...new Set(facts.map(f => f.category || 'Umum'))],
    [facts]
  );

  const showMessage = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 4000);
  };

  // ================= GEJALA =================
  const resetFactForm = () => {
    setFactForm(emptyFact);
    setEditingFactId(null);
  };

  const handleEditFact = (fact) => {
    setEditingFactId(fact.id);
    setFactForm({ name: fact.name, category: fact.category || 'Umum' });
  };

  // Menjalankan satu aksi ke server, lalu menampilkan pesan berhasil / gagal.
  const perform = async (action, successText) => {
    setSaving(true);
    try {
      const result = await action();
      showMessage('success', typeof successText === 'function' ? successText(result) : successText);
      onDataChanged();
      return true;
    } catch (err) {
      showMessage('error', err.message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFact = async (e) => {
    e.preventDefault();
    const name = factForm.name.trim();
    const category = factForm.category.trim() || 'Umum';
    if (!name) return showMessage('error', 'Nama gejala wajib diisi.');

    // Kode gejala baru dibuat otomatis oleh server.
    const ok = await perform(
      () => editingFactId
        ? api.updateFact(editingFactId, { name, category })
        : api.addFact({ name, category }),
      (res) => `Gejala ${res.id} berhasil ${editingFactId ? 'diperbarui' : 'ditambahkan'}.`
    );
    if (ok) resetFactForm();
  };

  const handleDeleteFact = async (fact) => {
    const usedBy = rules.filter(r => (r.required_fact_ids || []).includes(fact.id));
    const warn = usedBy.length
      ? `\n\nGejala ini dipakai di ${usedBy.length} aturan dan akan dihapus dari aturan tersebut.`
      : '';
    if (!window.confirm(`Hapus gejala [${fact.id}] ${fact.name}?${warn}`)) return;

    const ok = await perform(() => api.deleteFact(fact.id), `Gejala ${fact.id} dihapus.`);
    if (ok && editingFactId === fact.id) resetFactForm();
  };

  // ================= DIAGNOSA (PENYAKIT + ATURAN) =================
  const resetDiseaseForm = () => {
    setDiseaseForm(emptyDisease);
    setEditingDiseaseId(null);
  };

  const handleEditDisease = (disease) => {
    const rule = rules.find(r => r.disease_id === disease.id);
    setEditingDiseaseId(disease.id);
    setDiseaseForm({
      name: disease.name || '',
      severity: disease.severity || 'Sedang',
      description: disease.description || '',
      first_aid: disease.first_aid || '',
      fact_ids: rule?.required_fact_ids || [],
      fact_cf: Object.fromEntries(
        (rule?.required_fact_ids || []).map(id => [id, hasExpertCf(rule, id) ? String(rule.fact_cf[id]) : ''])
      )
    });
  };

  const toggleDiseaseFact = (id) => {
    setDiseaseForm(prev => {
      const removing = prev.fact_ids.includes(id);
      const fact_cf = { ...prev.fact_cf };
      if (removing) delete fact_cf[id];
      else fact_cf[id] = fact_cf[id] ?? '';
      return {
        ...prev,
        fact_ids: removing ? prev.fact_ids.filter(f => f !== id) : [...prev.fact_ids, id],
        fact_cf
      };
    });
  };

  const setFactCf = (id, value) => {
    setDiseaseForm(prev => ({ ...prev, fact_cf: { ...prev.fact_cf, [id]: value } }));
  };

  const handleSaveDisease = async (e) => {
    e.preventDefault();
    const name = diseaseForm.name.trim();
    if (!name) return showMessage('error', 'Nama penyakit / diagnosa wajib diisi.');
    if (diseaseForm.fact_ids.length === 0) {
      return showMessage('error', 'Pilih minimal 1 gejala sebagai aturan (rule) diagnosa.');
    }
    const fact_cf = {};
    for (const id of diseaseForm.fact_ids) {
      const v = Number(String(diseaseForm.fact_cf[id] ?? '').replace(',', '.'));
      if (diseaseForm.fact_cf[id] === '' || !Number.isFinite(v) || v < 0.1 || v > 1) {
        return showMessage('error', `Isi CF pakar gejala ${id} dengan angka 0.1 - 1.0.`);
      }
      fact_cf[id] = v;
    }

    // Server membuat kode penyakit baru secara otomatis, lalu menyimpan
    // penyakit dan aturannya sekaligus dalam satu transaksi.
    const payload = {
      name,
      severity: diseaseForm.severity,
      description: diseaseForm.description.trim(),
      first_aid: diseaseForm.first_aid.trim(),
      fact_ids: diseaseForm.fact_ids,
      fact_cf
    };

    const ok = await perform(
      () => editingDiseaseId ? api.updateDisease(editingDiseaseId, payload) : api.addDisease(payload),
      (res) => `Diagnosa ${res.id} berhasil ${editingDiseaseId ? 'diperbarui' : 'ditambahkan'}.`
    );
    if (ok) resetDiseaseForm();
  };

  const handleDeleteDisease = async (disease) => {
    if (!window.confirm(`Hapus diagnosa [${disease.id}] ${disease.name} beserta aturannya?`)) return;

    const ok = await perform(() => api.deleteDisease(disease.id), `Diagnosa ${disease.id} dihapus.`);
    if (ok && editingDiseaseId === disease.id) resetDiseaseForm();
  };

  const filteredFactOptions = facts.filter(f =>
    `${f.id} ${f.name} ${f.category}`.toLowerCase().includes(factSearch.toLowerCase())
  );

  const inputCls = 'w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:outline-none';
  const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-800">Input Pakar</h2>
          <p className="text-sm text-slate-500">Kelola basis pengetahuan: data gejala, penyakit, dan aturan diagnosa.</p>
        </div>
        <div className="flex bg-slate-200 p-1 rounded-xl">
          <button
            onClick={() => setSection('dashboard')}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 cursor-pointer ${section === 'dashboard' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'}`}
          >
            <LayoutDashboard className="w-4 h-4" /> Dashboard
          </button>
          <button
            onClick={() => setSection('facts')}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 cursor-pointer ${section === 'facts' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'}`}
          >
            <ListChecks className="w-4 h-4" /> Gejala ({facts.length})
          </button>
          <button
            onClick={() => setSection('diseases')}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 cursor-pointer ${section === 'diseases' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'}`}
          >
            <Stethoscope className="w-4 h-4" /> Diagnosa ({diseases.length})
          </button>
        </div>
      </div>

      {readOnly && (
        <div className="rounded-xl p-3 text-sm border bg-sky-50 border-sky-200 text-sky-900">
          <strong>Mode demo (baca saja).</strong> Kamu bisa melihat dashboard, gejala, dan aturan diagnosa,
          tetapi tidak bisa menambah, mengubah, atau menghapus data.
        </div>
      )}

      {message && (
        <div className={`rounded-xl p-3 text-sm border ${message.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
          {message.text}
        </div>
      )}

      {section === 'dashboard' && <ExpertDashboard />}

      {section === 'facts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Form gejala */}
          {!readOnly && <form onSubmit={handleSaveFact} className="lg:col-span-4 bg-white rounded-2xl shadow-sm border border-slate-200 p-5 space-y-4 h-fit">
            <h3 className="font-bold text-slate-800 flex items-center gap-2 border-b pb-3">
              <PlusCircle className="w-5 h-5 text-teal-600" />
              {editingFactId ? `Edit Gejala ${editingFactId}` : 'Tambah Gejala Baru'}
            </h3>
            <div>
              <label className={labelCls}>Kode Gejala</label>
              <input
                className={`${inputCls} font-mono font-bold text-teal-700 bg-slate-100 cursor-not-allowed`}
                value={editingFactId || nextId('G', facts)}
                readOnly
                tabIndex={-1}
              />
              {!editingFactId && <p className="text-[11px] text-slate-400 mt-1">Kode dibuat otomatis saat disimpan.</p>}
            </div>
            <div>
              <label className={labelCls}>Nama Gejala *</label>
              <input
                className={inputCls}
                placeholder="mis: Mata merah dan berair"
                value={factForm.name}
                onChange={e => setFactForm({ ...factForm, name: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Kategori</label>
              <input
                className={inputCls}
                list="fact-categories"
                placeholder="mis: Umum, Pencernaan, Kulit & Bulu"
                value={factForm.category}
                onChange={e => setFactForm({ ...factForm, category: e.target.value })}
              />
              <datalist id="fact-categories">
                {existingCategories.map(c => <option key={c} value={c} />)}
              </datalist>
            </div>
            <div className="flex gap-2">
              <button disabled={saving} type="submit" className="flex-1 bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white font-bold py-2 rounded-lg flex items-center justify-center gap-2 cursor-pointer">
                <Save className="w-4 h-4" /> {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
              {editingFactId && (
                <button type="button" onClick={resetFactForm} className="px-3 py-2 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </form>}

          {/* Tabel gejala */}
          <div className={`${readOnly ? 'lg:col-span-12' : 'lg:col-span-8'} bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden`}>
            <table className="w-full text-sm">
              <thead className="bg-slate-100 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="text-left px-4 py-3">Kode</th>
                  <th className="text-left px-4 py-3">Gejala</th>
                  <th className="text-left px-4 py-3">Kategori</th>
                  <th className="px-4 py-3 w-24"></th>
                </tr>
              </thead>
              <tbody>
                {facts.length === 0 ? (
                  <tr><td colSpan={4} className="text-center py-8 text-slate-400">Belum ada data gejala.</td></tr>
                ) : facts.map(f => (
                  <tr key={f.id} className={`border-t ${editingFactId === f.id ? 'bg-teal-50' : ''}`}>
                    <td className="px-4 py-2 font-mono font-bold text-teal-700">{f.id}</td>
                    <td className="px-4 py-2">{f.name}</td>
                    <td className="px-4 py-2"><span className="text-[11px] bg-teal-100 text-teal-700 px-2 py-0.5 rounded">{f.category || 'Umum'}</span></td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-1">
                        {!readOnly && <><button onClick={() => handleEditFact(f)} title="Edit" className="p-1.5 rounded hover:bg-slate-100 text-slate-600 cursor-pointer"><Pencil className="w-4 h-4" /></button>
                        <button onClick={() => handleDeleteFact(f)} disabled={saving} title="Hapus" className="p-1.5 rounded hover:bg-rose-50 text-rose-600 cursor-pointer"><Trash2 className="w-4 h-4" /></button></>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'diseases' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Form diagnosa */}
          {!readOnly && <form onSubmit={handleSaveDisease} className="lg:col-span-5 bg-white rounded-2xl shadow-sm border border-slate-200 p-5 space-y-4 h-fit">
            <h3 className="font-bold text-slate-800 flex items-center gap-2 border-b pb-3">
              <PlusCircle className="w-5 h-5 text-teal-600" />
              {editingDiseaseId ? `Edit Diagnosa ${editingDiseaseId}` : 'Tambah Diagnosa Baru'}
            </h3>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Kode</label>
                <input
                  className={`${inputCls} font-mono font-bold text-teal-700 bg-slate-100 cursor-not-allowed`}
                  value={editingDiseaseId || nextId('P', diseases)}
                  readOnly
                  tabIndex={-1}
                  title="Kode dibuat otomatis saat disimpan"
                />
              </div>
              <div className="col-span-2">
                <label className={labelCls}>Tingkat Keparahan</label>
                <select
                  className={inputCls}
                  value={diseaseForm.severity}
                  onChange={e => setDiseaseForm({ ...diseaseForm, severity: e.target.value })}
                >
                  {SEVERITIES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className={labelCls}>Nama Penyakit / Diagnosa *</label>
              <input
                className={inputCls}
                placeholder="mis: Feline Infectious Peritonitis (FIP)"
                value={diseaseForm.name}
                onChange={e => setDiseaseForm({ ...diseaseForm, name: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Deskripsi</label>
              <textarea
                rows={2}
                className={inputCls}
                value={diseaseForm.description}
                onChange={e => setDiseaseForm({ ...diseaseForm, description: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Penanganan / Pertolongan Pertama</label>
              <textarea
                rows={2}
                className={inputCls}
                value={diseaseForm.first_aid}
                onChange={e => setDiseaseForm({ ...diseaseForm, first_aid: e.target.value })}
              />
            </div>

            {/* Pilih gejala untuk aturan */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className={labelCls}>Gejala Penyusun Aturan + CF Pakar *</label>
                <span className="text-[11px] font-bold px-2 py-0.5 bg-teal-50 text-teal-700 rounded-full">{diseaseForm.fact_ids.length} dipilih</span>
              </div>
              <p className="text-[11px] text-slate-500">
                CF pakar (0.1 - 1.0) = seberapa kuat gejala menandakan penyakit ini. Contoh: 1.0 sangat khas, 0.8 kuat, 0.6 sedang, 0.4 lemah.
              </p>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  className={`${inputCls} pl-9`}
                  placeholder="Cari gejala..."
                  value={factSearch}
                  onChange={e => setFactSearch(e.target.value)}
                />
              </div>
              <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-lg divide-y">
                {filteredFactOptions.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-4">Tidak ada gejala. Tambahkan di tab Gejala.</p>
                ) : filteredFactOptions.map(f => {
                  const checked = diseaseForm.fact_ids.includes(f.id);
                  return (
                    <div
                      key={f.id}
                      onClick={() => toggleDiseaseFact(f.id)}
                      className={`px-3 py-2 flex items-center gap-2 cursor-pointer text-sm ${checked ? 'bg-teal-50' : 'hover:bg-slate-50'}`}
                    >
                      {checked ? <CheckSquare className="w-4 h-4 text-teal-600 shrink-0" /> : <Square className="w-4 h-4 text-slate-400 shrink-0" />}
                      <span className="font-mono text-xs font-bold text-teal-700">{f.id}</span>
                      <span className="flex-1">{f.name}</span>
                      {checked && (
                        <label className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                          <span className="text-[11px] font-semibold text-slate-500">CF</span>
                          <input
                            type="number"
                            min="0.1"
                            max="1"
                            step="0.05"
                            placeholder="0.1-1"
                            aria-label={`CF pakar untuk gejala ${f.id}`}
                            value={diseaseForm.fact_cf[f.id] ?? ''}
                            onChange={e => setFactCf(f.id, e.target.value)}
                            className={`w-20 px-2 py-1 text-xs border rounded-md focus:ring-2 focus:ring-teal-500 focus:outline-none ${diseaseForm.fact_cf[f.id] === '' ? 'border-amber-400 bg-amber-50' : 'border-slate-300'}`}
                          />
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
              {diseaseForm.fact_ids.length > 0 && (
                <p className="text-[11px] text-slate-500 font-mono">
                  IF ({facts.map(f => f.id).filter(id => diseaseForm.fact_ids.includes(id)).map(id => `${id}[${diseaseForm.fact_cf[id] || '?'}]`).join(' AND ')}) THEN {editingDiseaseId || nextId('P', diseases)}
                </p>
              )}
            </div>

            <div className="flex gap-2">
              <button disabled={saving} type="submit" className="flex-1 bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white font-bold py-2 rounded-lg flex items-center justify-center gap-2 cursor-pointer">
                <Save className="w-4 h-4" /> {saving ? 'Menyimpan...' : 'Simpan Diagnosa'}
              </button>
              {editingDiseaseId && (
                <button type="button" onClick={resetDiseaseForm} className="px-3 py-2 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </form>}

          {/* Daftar diagnosa */}
          <div className={`${readOnly ? 'lg:col-span-12' : 'lg:col-span-7'} space-y-3`}>
            {diseases.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-400 text-sm">Belum ada data diagnosa.</div>
            ) : diseases.map(d => {
              const rule = rules.find(r => r.disease_id === d.id);
              return (
                <div key={d.id} className={`bg-white rounded-2xl border p-4 ${editingDiseaseId === d.id ? 'border-teal-400 bg-teal-50/50' : 'border-slate-200'}`}>
                  <div className="flex justify-between items-start gap-3">
                    <div>
                      <span className="font-mono text-xs font-bold text-teal-700">{d.id}</span>
                      <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{d.severity}</span>
                      <h4 className="font-bold text-slate-900">{d.name}</h4>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      {!readOnly && <><button onClick={() => handleEditDisease(d)} title="Edit" className="p-1.5 rounded hover:bg-slate-100 text-slate-600 cursor-pointer"><Pencil className="w-4 h-4" /></button>
                      <button onClick={() => handleDeleteDisease(d)} disabled={saving} title="Hapus" className="p-1.5 rounded hover:bg-rose-50 text-rose-600 cursor-pointer"><Trash2 className="w-4 h-4" /></button></>}
                    </div>
                  </div>
                  {d.description && <p className="text-xs text-slate-600 mt-1">{d.description}</p>}
                  <p className="text-xs mt-2 font-mono text-slate-500">
                    {rule && rule.required_fact_ids?.length
                      ? `IF (${rule.required_fact_ids.map(id => `${id}[${hasExpertCf(rule, id) ? rule.fact_cf[id] : '?'}]`).join(' AND ')}) THEN ${d.id}`
                      : <span className="text-amber-600">Belum ada aturan — penyakit ini tidak akan terdiagnosa.</span>}
                  </p>
                  {rule && rule.required_fact_ids?.some(id => !hasExpertCf(rule, id)) && (
                    <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 mt-2">
                      CF pakar belum lengkap (tanda ?). Sementara dihitung dengan nilai bawaan 0.6 — klik Edit untuk mengisinya.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
