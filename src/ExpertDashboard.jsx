import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Activity, BarChart3, ListChecks, RefreshCw, Stethoscope, Table2, GitBranch } from 'lucide-react';
import { api } from './api';

// Dashboard statistik halaman pakar.
// Setiap grafik hanya punya satu seri data, jadi memakai satu warna (teal, warna utama
// aplikasi). Teks memakai warna teks biasa, bukan warna grafik. Setiap grafik punya
// tooltip saat disorot dan tombol "Lihat tabel" agar data tidak hanya dibaca dari warna.
const COLORS = {
  bar: '#0d9488',       // teal-600, kontras 3.7:1 terhadap putih
  barHover: '#0f766e',  // teal-700
  track: '#f1f5f9',     // slate-100
  grid: '#e2e8f0',      // slate-200
  axis: '#64748b',      // slate-500
  text: '#1e293b'       // slate-800
};

const RANGES = [7, 30, 90];

const fmtNum = n => n.toLocaleString('id-ID');
const fmtDay = iso => new Date(`${iso}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
const fmtDayLong = iso => new Date(`${iso}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

// Lebar elemen yang mengikuti ukuran layar, untuk menggambar SVG yang responsif.
function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

// Nilai sumbu Y yang "rapi": 0, lalu kelipatan bulat sampai >= nilai terbesar.
function niceTicks(max) {
  if (max <= 4) return Array.from({ length: Math.max(max, 1) + 1 }, (_, i) => i);
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map(m => m * pow).find(s => s >= rough);
  const ticks = [];
  for (let v = 0; v < max + step; v += step) ticks.push(v);
  return ticks;
}

// ---------- Komponen kecil ----------
function StatTile({ icon: Icon, label, value, note }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4">
      <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
        <Icon className="w-4 h-4 text-teal-600" aria-hidden="true" /> {label}
      </div>
      <div className="text-3xl font-bold text-slate-800 mt-1 tabular-nums">{fmtNum(value)}</div>
      {note && <div className="text-[11px] text-slate-400 mt-0.5">{note}</div>}
    </div>
  );
}

function Card({ title, subtitle, showTable, onToggleTable, children }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-800">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        {onToggleTable && (
          <button
            onClick={onToggleTable}
            aria-pressed={showTable}
            className="text-xs font-medium text-slate-600 hover:text-teal-700 border border-slate-200 hover:border-teal-300 rounded-lg px-2.5 py-1 flex items-center gap-1 shrink-0 cursor-pointer"
          >
            {showTable ? <BarChart3 className="w-3.5 h-3.5" /> : <Table2 className="w-3.5 h-3.5" />}
            {showTable ? 'Lihat grafik' : 'Lihat tabel'}
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

function EmptyState({ text }) {
  return <p className="text-sm text-slate-400 text-center py-10">{text}</p>;
}

function DataTable({ columns, rows }) {
  return (
    <div className="max-h-80 overflow-y-auto border border-slate-200 rounded-lg">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-slate-600 text-xs sticky top-0">
          <tr>
            {columns.map(c => (
              <th key={c.key} className={`px-3 py-2 font-semibold ${c.numeric ? 'text-right' : 'text-left'}`}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-slate-100">
              {columns.map(c => (
                <td key={c.key} className={`px-3 py-1.5 ${c.numeric ? 'text-right tabular-nums' : ''}`}>{r[c.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- Bar horizontal berperingkat ----------
// Satu baris per item: nama, batang (dimulai dari garis dasar yang sama), dan angka.
function RankedBars({ items, total, unit }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(...items.map(i => i.total), 1);

  return (
    <ol className="space-y-1" aria-label="Peringkat">
      {items.map((item, idx) => {
        const pct = total ? Math.round((item.total / total) * 100) : 0;
        const active = hover === item.id;
        return (
          <li
            key={item.id}
            onMouseEnter={() => setHover(item.id)}
            onMouseLeave={() => setHover(null)}
            className={`relative grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-lg px-2 py-1.5 ${active ? 'bg-slate-50' : ''}`}
          >
            <span className="text-sm text-slate-700 truncate" title={`${item.id} - ${item.name}`}>
              <span className="text-xs text-slate-400 tabular-nums mr-1.5">{idx + 1}.</span>
              {item.name}
            </span>
            <div className="col-span-2 sm:col-span-1 sm:order-none order-last h-3 rounded-r" style={{ background: COLORS.track }}>
              <div
                className="h-3 transition-[width] duration-300"
                style={{
                  width: `${(item.total / max) * 100}%`,
                  minWidth: 4,
                  background: active ? COLORS.barHover : COLORS.bar,
                  borderRadius: '0 4px 4px 0'
                }}
              />
            </div>
            <span className="text-sm font-semibold text-slate-800 tabular-nums text-right">{fmtNum(item.total)}</span>
            {active && (
              <div role="tooltip" className="absolute z-10 right-2 -top-9 bg-slate-800 text-white text-xs rounded-lg px-2.5 py-1.5 shadow-lg pointer-events-none whitespace-nowrap">
                <span className="font-mono text-teal-200 mr-1">{item.id}</span>
                {fmtNum(item.total)} {unit} · {pct}% dari {fmtNum(total)} diagnosa
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// ---------- Grafik kolom riwayat per hari ----------
function TimelineChart({ data }) {
  const [wrapRef, width] = useWidth();
  const [hover, setHover] = useState(null);

  const height = 220;
  const pad = { top: 12, right: 8, bottom: 26, left: 32 };
  const innerW = Math.max(width - pad.left - pad.right, 0);
  const innerH = height - pad.top - pad.bottom;

  const max = Math.max(...data.map(d => d.total), 0);
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const slot = data.length ? innerW / data.length : 0;
  const gap = 2; // jarak antar batang
  const barW = Math.max(slot - gap, 1);
  const y = v => pad.top + innerH - (v / top) * innerH;

  // Label tanggal di sumbu X dibuat jarang agar tidak bertumpuk.
  const labelEvery = Math.max(1, Math.ceil(56 / Math.max(slot, 1)));

  // Batang dengan ujung atas membulat 4px, menempel di garis dasar.
  const barPath = (x, v) => {
    const h = innerH - (y(v) - pad.top);
    if (h <= 0) return '';
    const r = Math.min(4, barW / 2, h);
    const yt = y(v);
    const yb = pad.top + innerH;
    return `M${x},${yb} V${yt + r} Q${x},${yt} ${x + r},${yt} H${x + barW - r} Q${x + barW},${yt} ${x + barW},${yt + r} V${yb} Z`;
  };

  const hovered = hover !== null ? data[hover] : null;

  return (
    <div ref={wrapRef} className="relative">
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`Grafik jumlah diagnosa per hari, ${data.length} hari terakhir`}>
          {/* Garis bantu horizontal yang samar */}
          {ticks.map(t => (
            <g key={t}>
              <line x1={pad.left} x2={pad.left + innerW} y1={y(t)} y2={y(t)} stroke={COLORS.grid} strokeWidth={1} />
              <text x={pad.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill={COLORS.axis}>{t}</text>
            </g>
          ))}

          {data.map((d, i) => {
            const x = pad.left + i * slot + gap / 2;
            return (
              <g key={d.date}>
                <path d={barPath(x, d.total)} fill={hover === i ? COLORS.barHover : COLORS.bar} />
                {i % labelEvery === 0 && (
                  <text x={x + barW / 2} y={height - 8} textAnchor="middle" fontSize="11" fill={COLORS.axis}>{fmtDay(d.date)}</text>
                )}
                {/* Area sorot setinggi grafik, lebih besar dari batangnya */}
                <rect
                  x={pad.left + i * slot}
                  y={pad.top}
                  width={slot}
                  height={innerH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                />
              </g>
            );
          })}
        </svg>
      )}

      {hovered && (
        <div
          role="tooltip"
          className="absolute z-10 bg-slate-800 text-white text-xs rounded-lg px-2.5 py-1.5 shadow-lg pointer-events-none whitespace-nowrap"
          style={{
            left: Math.min(Math.max(pad.left + hover * slot + slot / 2, 70), width - 70),
            top: Math.max(y(hovered.total) - 44, 0),
            transform: 'translateX(-50%)'
          }}
        >
          <div className="text-slate-300">{fmtDayLong(hovered.date)}</div>
          <div className="font-semibold">{fmtNum(hovered.total)} diagnosa</div>
        </div>
      )}
    </div>
  );
}

// ---------- Halaman dashboard ----------
export default function ExpertDashboard() {
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [tables, setTables] = useState({ diseases: false, facts: false, timeline: false });

  const load = useCallback(async (range) => {
    setLoading(true);
    setError('');
    try {
      setStats(await api.getStats(range));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(days);
  }, [days, load]);

  const toggle = key => setTables(t => ({ ...t, [key]: !t[key] }));
  const rangeLabel = `${days} hari terakhir`;

  return (
    <div className="space-y-5">
      {/* Filter: satu baris di atas semua grafik */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex bg-slate-200 p-1 rounded-xl" role="group" aria-label="Rentang waktu">
          {RANGES.map(r => (
            <button
              key={r}
              onClick={() => setDays(r)}
              aria-pressed={days === r}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium cursor-pointer ${days === r ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'}`}
            >
              {r} hari
            </button>
          ))}
        </div>
        <button
          onClick={() => load(days)}
          disabled={loading}
          className="text-sm text-slate-600 hover:text-teal-700 flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Muat ulang
        </button>
      </div>

      {error && <div role="alert" className="rounded-xl p-3 text-sm border bg-rose-50 border-rose-200 text-rose-800">{error}</div>}

      {!stats ? (
        !error && <EmptyState text="Memuat statistik..." />
      ) : (
        <div className={`space-y-5 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          {/* Baris angka ringkas */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatTile icon={Activity} label="Diagnosa" value={stats.totals.diagnoses} note={`${rangeLabel} · ${fmtNum(stats.totals.diagnoses_all)} total`} />
            <StatTile icon={ListChecks} label="Gejala" value={stats.totals.facts} note="di basis pengetahuan" />
            <StatTile icon={Stethoscope} label="Penyakit" value={stats.totals.diseases} note="di basis pengetahuan" />
            <StatTile icon={GitBranch} label="Aturan" value={stats.totals.rules} note="aturan forward chaining" />
          </div>

          <Card
            title="Riwayat Diagnosa per Hari"
            subtitle={`Jumlah diagnosa yang disimpan, ${rangeLabel} (WIB)`}
            showTable={tables.timeline}
            onToggleTable={() => toggle('timeline')}
          >
            {stats.totals.diagnoses === 0 ? (
              <EmptyState text={`Belum ada diagnosa tersimpan dalam ${rangeLabel}.`} />
            ) : tables.timeline ? (
              <DataTable
                columns={[{ key: 'tanggal', label: 'Tanggal' }, { key: 'jumlah', label: 'Diagnosa', numeric: true }]}
                rows={[...stats.timeline].reverse().map(d => ({ tanggal: fmtDayLong(d.date), jumlah: fmtNum(d.total) }))}
              />
            ) : (
              <TimelineChart data={stats.timeline} />
            )}
          </Card>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <Card
              title="Penyakit Paling Sering Terdiagnosa"
              subtitle={`10 teratas, ${rangeLabel}`}
              showTable={tables.diseases}
              onToggleTable={() => toggle('diseases')}
            >
              {stats.topDiseases.length === 0 ? (
                <EmptyState text="Belum ada data penyakit terdiagnosa." />
              ) : tables.diseases ? (
                <DataTable
                  columns={[{ key: 'kode', label: 'Kode' }, { key: 'nama', label: 'Penyakit' }, { key: 'jumlah', label: 'Diagnosa', numeric: true }]}
                  rows={stats.topDiseases.map(d => ({ kode: d.id, nama: d.name, jumlah: fmtNum(d.total) }))}
                />
              ) : (
                <RankedBars items={stats.topDiseases} total={stats.totals.diagnoses} unit="kali terdiagnosa" />
              )}
            </Card>

            <Card
              title="Gejala Paling Sering Dikeluhkan"
              subtitle={`10 teratas dari gejala yang dipilih saat diagnosa, ${rangeLabel}`}
              showTable={tables.facts}
              onToggleTable={() => toggle('facts')}
            >
              {stats.topFacts.length === 0 ? (
                <EmptyState text="Belum ada data gejala dari riwayat diagnosa." />
              ) : tables.facts ? (
                <DataTable
                  columns={[{ key: 'kode', label: 'Kode' }, { key: 'nama', label: 'Gejala' }, { key: 'jumlah', label: 'Dipilih', numeric: true }]}
                  rows={stats.topFacts.map(f => ({ kode: f.id, nama: f.name, jumlah: fmtNum(f.total) }))}
                />
              ) : (
                <RankedBars items={stats.topFacts} total={stats.totals.diagnoses} unit="kali dipilih" />
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
