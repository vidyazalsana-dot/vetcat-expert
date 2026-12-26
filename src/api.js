// Pembantu untuk memanggil server API (server/index.js).
// Menggantikan supabase.from(...): React tidak lagi terhubung langsung ke database.
async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server error (${res.status})`);
  return data;
}

export const api = {
  getAll: () => request('GET', '/api/data'),

  addFact: (fact) => request('POST', '/api/facts', fact),
  updateFact: (id, fact) => request('PUT', `/api/facts/${encodeURIComponent(id)}`, fact),
  deleteFact: (id) => request('DELETE', `/api/facts/${encodeURIComponent(id)}`),

  addDisease: (disease) => request('POST', '/api/diseases', disease),
  updateDisease: (id, disease) => request('PUT', `/api/diseases/${encodeURIComponent(id)}`, disease),
  deleteDisease: (id) => request('DELETE', `/api/diseases/${encodeURIComponent(id)}`),

  saveHistory: (log) => request('POST', '/api/history', log)
};
