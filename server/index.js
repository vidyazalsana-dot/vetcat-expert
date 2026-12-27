// Menjalankan server VetCat Expert di komputer sendiri atau hosting biasa.
// (Di Vercel, aplikasi yang sama dijalankan lewat api/index.js.)
import app from './app.js';

// Lokal: 127.0.0.1:3001. Hosting biasa: PORT diisi hosting, HOST=0.0.0.0.
const PORT = Number(process.env.PORT || process.env.API_PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1';
app.listen(PORT, HOST, () => {
  console.log(`VetCat berjalan di http://${HOST}:${PORT}${process.env.NODE_ENV === 'production' ? ' (production)' : ''}`);
});
