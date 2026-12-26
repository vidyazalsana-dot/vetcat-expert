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

  saveHistory: (log) => request('POST', '/api/history', log)
};
