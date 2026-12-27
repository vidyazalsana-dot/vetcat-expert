// Pintu masuk serverless function di Vercel.
// vercel.json mengarahkan semua request /api/... ke sini, lalu Express yang menentukan rutenya.
// Halaman React (folder dist/) dilayani langsung oleh CDN Vercel.
import app from '../server/app.js';

export default app;
