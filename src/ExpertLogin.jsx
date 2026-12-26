import React, { useState } from 'react';
import { Lock, LogIn, UserPlus, Eye, EyeOff, MailCheck, Send } from 'lucide-react';
import { api } from './api';

// Form login & daftar pakar. Validasi sebenarnya ada di server; validasi di sini
// hanya untuk kenyamanan pengguna.
const emptySignup = { full_name: '', username: '', email: '', password: '', confirm: '' };

export default function ExpertLogin({ onLoggedIn, notice }) {
  const [mode, setMode] = useState('login'); // 'login' | 'signup' | 'done'
  const [login, setLogin] = useState({ username: '', password: '' });
  const [signup, setSignup] = useState(emptySignup);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [unverifiedEmail, setUnverifiedEmail] = useState('');
  const [loading, setLoading] = useState(false);

  const switchMode = (m) => {
    setMode(m);
    setError('');
    setInfo('');
    setUnverifiedEmail('');
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setUnverifiedEmail('');
    if (!login.username.trim() || !login.password) return setError('Username dan password wajib diisi.');
    setLoading(true);
    try {
      const res = await api.login(login.username.trim(), login.password);
      setLogin({ username: '', password: '' });
      onLoggedIn(res);
    } catch (err) {
      setError(err.message);
      if (err.data?.code === 'EMAIL_UNVERIFIED') setUnverifiedEmail(err.data.email);
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setLoading(true);
    try {
      const res = await api.resendVerification(unverifiedEmail);
      setError('');
      setInfo(res.message);
      setUnverifiedEmail('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    setError('');
    const { full_name, username, email, password, confirm } = signup;
    if (!full_name.trim() || !username.trim() || !email.trim() || !password) return setError('Semua kolom wajib diisi.');
    if (!/^[a-z0-9_.]{3,32}$/.test(username.trim().toLowerCase())) {
      return setError('Username 3-32 karakter: huruf kecil, angka, titik, atau garis bawah.');
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      return setError('Password minimal 8 karakter dan harus berisi huruf serta angka.');
    }
    if (password !== confirm) return setError('Ulangi password tidak sama.');

    setLoading(true);
    try {
      const res = await api.signup({ full_name, username, email, password });
      setSignup(emptySignup);
      setInfo(res.message);
      setMode('done');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const inputCls = 'w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:outline-none';
  const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

  const passwordToggle = (
    <button
      type="button"
      onClick={() => setShowPassword(v => !v)}
      aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
      className="absolute right-2 top-1.5 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
    >
      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
    </button>
  );

  const alerts = (
    <>
      {notice && (
        <div role="status" className={`rounded-lg p-3 text-sm border ${notice.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
          {notice.text}
        </div>
      )}
      {error && <div role="alert" className="rounded-lg p-3 text-sm border bg-rose-50 border-rose-200 text-rose-800">{error}</div>}
      {info && <div role="status" className="rounded-lg p-3 text-sm border bg-emerald-50 border-emerald-200 text-emerald-800">{info}</div>}
    </>
  );

  if (mode === 'done') {
    return (
      <div className="max-w-sm mx-auto mt-8 bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-4 text-center">
        <div className="w-12 h-12 mx-auto rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
          <MailCheck className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold text-slate-800">Cek Email Kamu</h2>
        <p className="text-sm text-slate-600">{info}</p>
        <p className="text-xs text-slate-500">Tidak ada email? Periksa folder spam, atau login lalu pilih "kirim ulang link".</p>
        <button onClick={() => switchMode('login')} className="w-full bg-teal-600 hover:bg-teal-700 text-white font-bold py-2.5 rounded-lg cursor-pointer">
          Kembali ke Login
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-sm mx-auto mt-8 space-y-3">
      <div className="flex bg-slate-200 p-1 rounded-xl">
        <button onClick={() => switchMode('login')} className={`flex-1 py-2 rounded-lg text-sm font-medium flex items-center justify-center gap-2 cursor-pointer ${mode === 'login' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'}`}>
          <LogIn className="w-4 h-4" /> Masuk
        </button>
        <button onClick={() => switchMode('signup')} className={`flex-1 py-2 rounded-lg text-sm font-medium flex items-center justify-center gap-2 cursor-pointer ${mode === 'signup' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'}`}>
          <UserPlus className="w-4 h-4" /> Daftar
        </button>
      </div>

      {mode === 'login' ? (
        <form onSubmit={handleLogin} className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-4">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 mx-auto rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
              <Lock className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-bold text-slate-800">Login Pakar</h2>
            <p className="text-xs text-slate-500">Halaman ini khusus pakar untuk mengelola gejala dan diagnosa.</p>
          </div>

          {alerts}
          {unverifiedEmail && (
            <button type="button" onClick={handleResend} disabled={loading} className="w-full text-sm font-semibold text-teal-700 border border-teal-300 bg-teal-50 hover:bg-teal-100 py-2 rounded-lg flex items-center justify-center gap-2 cursor-pointer">
              <Send className="w-4 h-4" /> Kirim ulang link verifikasi
            </button>
          )}

          <div>
            <label htmlFor="login-username" className={labelCls}>Username</label>
            <input id="login-username" className={inputCls} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={32}
              value={login.username} onChange={e => setLogin({ ...login, username: e.target.value })} />
          </div>
          <div>
            <label htmlFor="login-password" className={labelCls}>Password</label>
            <div className="relative">
              <input id="login-password" type={showPassword ? 'text' : 'password'} className={`${inputCls} pr-10`} autoComplete="current-password" maxLength={128}
                value={login.password} onChange={e => setLogin({ ...login, password: e.target.value })} />
              {passwordToggle}
            </div>
          </div>

          <button type="submit" disabled={loading} className="w-full bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white font-bold py-2.5 rounded-lg flex items-center justify-center gap-2 cursor-pointer">
            <LogIn className="w-4 h-4" /> {loading ? 'Memeriksa...' : 'Masuk'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleSignup} className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-4">
          <div className="text-center space-y-1">
            <h2 className="text-xl font-bold text-slate-800">Daftar Akun Pakar</h2>
            <p className="text-xs text-slate-500">Link verifikasi akan dikirim ke email kamu. Akun juga perlu disetujui pengelola sebelum bisa dipakai.</p>
          </div>

          {alerts}

          <div>
            <label htmlFor="su-name" className={labelCls}>Nama Lengkap</label>
            <input id="su-name" className={inputCls} autoComplete="name" maxLength={100}
              value={signup.full_name} onChange={e => setSignup({ ...signup, full_name: e.target.value })} />
          </div>
          <div>
            <label htmlFor="su-username" className={labelCls}>Username</label>
            <input id="su-username" className={inputCls} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={32}
              placeholder="huruf kecil, angka, titik, _"
              value={signup.username} onChange={e => setSignup({ ...signup, username: e.target.value.toLowerCase() })} />
          </div>
          <div>
            <label htmlFor="su-email" className={labelCls}>Email</label>
            <input id="su-email" type="email" className={inputCls} autoComplete="email" maxLength={254}
              value={signup.email} onChange={e => setSignup({ ...signup, email: e.target.value })} />
          </div>
          <div>
            <label htmlFor="su-password" className={labelCls}>Password</label>
            <div className="relative">
              <input id="su-password" type={showPassword ? 'text' : 'password'} className={`${inputCls} pr-10`} autoComplete="new-password" maxLength={128}
                placeholder="min. 8 karakter, huruf + angka"
                value={signup.password} onChange={e => setSignup({ ...signup, password: e.target.value })} />
              {passwordToggle}
            </div>
          </div>
          <div>
            <label htmlFor="su-confirm" className={labelCls}>Ulangi Password</label>
            <input id="su-confirm" type={showPassword ? 'text' : 'password'} className={inputCls} autoComplete="new-password" maxLength={128}
              value={signup.confirm} onChange={e => setSignup({ ...signup, confirm: e.target.value })} />
          </div>

          <button type="submit" disabled={loading} className="w-full bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white font-bold py-2.5 rounded-lg flex items-center justify-center gap-2 cursor-pointer">
            <UserPlus className="w-4 h-4" /> {loading ? 'Mendaftarkan...' : 'Daftar'}
          </button>
        </form>
      )}
    </div>
  );
}
