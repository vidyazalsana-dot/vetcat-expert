# Deploy VetCat Expert ke Render

Aplikasi berjalan sebagai **satu layanan web** di Render:

```
Browser ──HTTPS──> Render (Express)
                     ├── /        halaman React (folder dist/, hasil npm run build)
                     └── /api/... API
                                   └──> database Neon (PostgreSQL)
```

Frontend dan API sengaja berada di satu alamat. Cookie login memakai `SameSite=Strict`,
jadi login tidak akan bekerja kalau frontend dan API dipisah ke domain berbeda.

Konfigurasi Render ada di [`render.yaml`](../render.yaml).

## Sebelum deploy (sekali saja, di komputer sendiri)

1. Pastikan semua perubahan sudah di-push ke GitHub (`git status` bersih, `git push`).
2. Buat akun demo baca-saja untuk rekruter/penguji:
   ```
   npm run expert:create -- demo --demo
   ```
   Akun ini bisa melihat dashboard dan data, tetapi server menolak setiap perubahan (403).
3. Isi CF pakar yang asli untuk setiap penyakit (Input Pakar → Diagnosa → Edit).

## Deploy pertama

1. Daftar di https://render.com memakai akun GitHub.
2. Klik **New → Blueprint**, pilih repo `vetcat-expert`. Render membaca `render.yaml`.
3. Render meminta nilai variabel rahasia:

   | Variabel | Isi |
   |---|---|
   | `DATABASE_URL` | connection string Neon (Dashboard Neon → Connect; pilih yang **pooled**) |
   | `APP_URL` | kosongkan dulu; isi setelah alamat Render diketahui |
   | `BREVO_API_KEY`, `MAIL_FROM` | API key Brevo dan alamat pengirim terverifikasi (lihat bagian email) |

4. Klik **Apply**. Render menjalankan:
   - build: `npm ci --include=dev && npm run build && node server/migrate.js`
   - start: `npm start`
5. Setelah status **Live**, salin alamat aplikasi (mis. `https://vetcat-expert.onrender.com`),
   isi ke `APP_URL` di **Environment**, lalu simpan (Render deploy ulang otomatis).

## Mengecek hasil deploy

- `https://<alamat>/healthz` harus menampilkan `{"ok":true}`.
- Buka aplikasi, jalankan satu diagnosa, cek muncul di Riwayat.
- Login dengan akun demo: dashboard tampil, tidak ada tombol tambah/edit/hapus.
- Login dengan akun pakar: bisa mengubah data.

## Update aplikasi

Setiap `git push` ke `main` memicu deploy ulang otomatis. Migrasi database ikut dijalankan
di tahap build, dan aman dijalankan berulang kali.

## Email verifikasi

Email dikirim lewat **API Brevo** (HTTPS), bukan SMTP, karena paket gratis Render memblokir port SMTP.

1. Daftar di https://www.brevo.com (paket gratis: 300 email/hari).
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender**: masukkan alamat email
   pengirim, lalu klik link konfirmasi yang dikirim Brevo ke alamat itu.
3. **SMTP & API → API Keys → Generate a new API key**. Salin key-nya (hanya tampil sekali).
4. Isi di Render (Environment) dan di `.env` lokal:
   ```
   BREVO_API_KEY=xkeysib-...
   MAIL_FROM="VetCat Expert <alamat-pengirim@gmail.com>"
   ```

Kalau `BREVO_API_KEY` kosong, link verifikasi pendaftar dicetak di **Logs** Render, bukan dikirim.
Pendaftar tetap harus disetujui developer (`EXPERT_APPROVAL=true`), jadi tidak ada orang asing
yang otomatis menjadi pakar.

Menyetujui akun dan membaca riwayat login dilakukan dari komputer sendiri (memakai database
Neon yang sama): `npm run admin -- accounts`, `npm run admin -- approve <username>`,
`npm run admin -- logs`.

## Batasan paket gratis

- Layanan tidur setelah ±15 menit tanpa pengunjung. Pengunjung berikutnya menunggu
  ±1 menit saat server bangun.
- Neon paket gratis juga menidurkan database saat tidak dipakai; request pertama sedikit lebih lambat.
