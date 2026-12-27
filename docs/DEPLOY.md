# Deploy VetCat Expert ke Vercel

Paket **Hobby** Vercel gratis untuk proyek pribadi dan tidak meminta kartu kredit.

```
Browser ──HTTPS──> Vercel
                     ├── /           halaman React (dist/, dilayani CDN Vercel)
                     └── /api/...    serverless function (api/index.js → Express di server/app.js)
                                       └──> database Neon (PostgreSQL)
```

Frontend dan API berada di satu alamat. Cookie login memakai `SameSite=Strict`, jadi
login tidak akan bekerja kalau keduanya dipisah ke domain berbeda.

Konfigurasi Vercel ada di [`vercel.json`](../vercel.json): build, routing `/api` ke function,
fallback halaman React, dan header keamanan.

## Sebelum deploy (sekali saja, di komputer sendiri)

1. Pastikan semua perubahan sudah di-push ke GitHub (`git status` bersih).
2. Buat akun demo baca-saja untuk rekruter/penguji:
   ```
   npm run expert:create -- demo --demo
   ```
3. Isi CF pakar yang asli untuk setiap penyakit (Input Pakar → Diagnosa → Edit).

## Deploy pertama

1. Buka https://vercel.com/signup, pilih **Hobby**, lalu **Continue with GitHub**.
2. **Add New… → Project**, pilih repo `vetcat-expert`, klik **Import**.
3. Biarkan pengaturan build apa adanya (dibaca dari `vercel.json`).
4. Buka **Environment Variables** dan tambahkan:

   | Key | Value |
   |---|---|
   | `DATABASE_URL` | connection string Neon (Connect → pilih yang **pooled**) |
   | `EXPERT_APPROVAL` | `true` |
   | `BREVO_API_KEY` | API key Brevo (boleh menyusul) |
   | `MAIL_FROM` | `VetCat Expert <alamat@gmail.com>` (boleh menyusul) |

   `APP_URL` tidak perlu diisi: link di email otomatis memakai alamat produksi Vercel.
5. Klik **Deploy** dan tunggu sampai muncul **Congratulations**.

## Mengecek hasil deploy

- `https://<alamat>/api/health` harus menampilkan `{"ok":true,"path":"/api/health"}`.
- Buka aplikasi, jalankan satu diagnosa, cek muncul di Riwayat.
- Login dengan akun demo: dashboard tampil, tidak ada tombol tambah/edit/hapus.
- Login dengan akun pakar: bisa mengubah data.

Kalau ada error, buka project di Vercel → **Logs** (error server) atau **Deployments** →
deployment terakhir → **Build Logs** (error saat build).

## Update aplikasi

Setiap `git push` ke `main` memicu deploy ulang otomatis. Migrasi database ikut dijalankan
di tahap build dan aman dijalankan berulang kali. Mengubah Environment Variables baru berlaku
setelah **Redeploy** (Deployments → titik tiga → Redeploy).

## Email verifikasi (Brevo)

1. Daftar di https://www.brevo.com (paket gratis: 300 email/hari).
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender**: masukkan alamat email
   pengirim, lalu klik link konfirmasi yang dikirim Brevo ke alamat itu.
3. **SMTP & API → API Keys → Generate a new API key**. Salin key-nya (hanya tampil sekali).
4. Isi `BREVO_API_KEY` dan `MAIL_FROM` di Vercel (dan di `.env` lokal bila perlu), lalu Redeploy.

Kalau `BREVO_API_KEY` kosong, link verifikasi pendaftar hanya dicetak di **Logs** Vercel.
Pendaftar tetap harus disetujui developer (`EXPERT_APPROVAL=true`), jadi tidak ada orang asing
yang otomatis menjadi pakar.

Menyetujui akun dan membaca riwayat login dilakukan dari komputer sendiri (memakai database
Neon yang sama): `npm run admin -- accounts`, `npm run admin -- approve <username>`,
`npm run admin -- logs`.

## Catatan teknis

- Pembatas percobaan login/daftar disimpan di tabel `rate_limits` (bukan di memori), karena
  setiap request bisa ditangani instance function yang berbeda.
- Di Vercel, `X-Forwarded-For` diisi ulang oleh proxy Vercel, sehingga IP di riwayat login
  adalah IP asli pengguna.
- Request pertama setelah lama tidak dipakai sedikit lebih lambat (function dan database Neon
  perlu "bangun"), biasanya beberapa detik.
