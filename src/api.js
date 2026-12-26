// Pembantu untuk memanggil server API (server/index.js).
// Menggantikan supabase.from(...): React tidak lagi terhubung langsung ke database.

// Dipanggil saat server menjawab 401 (sesi habis / belum login).
let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

async function request(method, url, body) {
  const headers = { 'X-Requested-With': 'VetCat' }; // wajib untuk perlindungan CSRF di server
  if (body) headers['Content-Type'] = 'application/json';

  const res = await fetch(url, {
    method,
    headers,
    credentials: 'same-origin', // kirim cookie sesi login
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith('/api/auth/login')) onUnauthorized();
  if (!res.ok) throw new Error(data.error || `Server error (${res.status})`);
  return data;
}

export const api = {
  me: () => request('GET', '/api/auth/me'),
  login: (username, password) => request('POST', '/api/auth/login', { username, password }),
  logout: () => request('POST', '/api/auth/logout'),


  getAll: () => request('GET', '/api/data'),

  addFact: (fact) => request('POST', '/api/facts', fact),
  updateFact: (id, fact) => request('PUT', `/api/facts/${encodeURIComponent(id)}`, fact),
  deleteFact: (id) => request('DELETE', `/api/facts/${encodeURIComponent(id)}`),

  addDisease: (disease) => request('POST', '/api/diseases', disease),
  updateDisease: (id, disease) => request('PUT', `/api/diseases/${encodeURIComponent(id)}`, disease),
  deleteDisease: (id) => request('DELETE', `/api/diseases/${encodeURIComponent(id)}`),

  saveHistory: (log) => request('POST', '/api/history', log)
};
