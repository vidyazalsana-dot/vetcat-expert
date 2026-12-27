# Daftar Perintah VetCat Expert

Semua perintah diketik di **terminal VS Code** (menu **Terminal → New Terminal**), di folder proyek.
Setiap kotak bisa langsung disalin. Ganti bagian `budi` dengan username yang sebenarnya.

Perintah yang membaca database (`admin`, `expert:create`, `db:migrate`) memakai `DATABASE_URL`
di file `.env`. Database lokal dan website online sama (Neon), jadi perubahannya langsung
berlaku di https://vetcat-expert.vercel.app.

---

## 1. Menjalankan aplikasi di komputer sendiri

Menjalankan aplikasi (web + API sekaligus), lalu buka http://localhost:5173:
```bash
npm run dev
```

Menghentikan aplikasi: tekan `Ctrl + C` di terminal yang menjalankan `npm run dev`.

Memasang paket (sekali saja setelah clone, atau bila `package.json` berubah):
```bash
npm install
```

Membuat file `.env` dari contoh (sekali saja setelah clone, lalu isi nilainya):
```bash
cp .env.example .env
```

---

## 2. Akun pakar

Membuat akun pakar penuh (bisa mengubah data). Password diketik setelahnya dan tidak tampil di layar:
```bash
npm run expert:create -- budi
```

Membuat akun demo baca-saja (untuk rekruter/penguji):
```bash
npm run expert:create -- demo --demo
```

Mengganti password akun (jalankan lagi dengan username yang sama):
```bash
npm run expert:create -- budi
```

---

## 3. Mengelola pendaftar (khusus developer)

Melihat semua akun (email, sudah diverifikasi atau belum, disetujui atau belum, login terakhir):
```bash
npm run admin -- accounts
```

Membuat link verifikasi email tanpa mengirim email, untuk website online:
```bash
npm run admin -- link budi --url https://vetcat-expert.vercel.app
```

Membuat link verifikasi untuk aplikasi lokal (`npm run dev`):
```bash
npm run admin -- link budi
```

Menyetujui akun (setelah emailnya diverifikasi), supaya bisa login:
```bash
npm run admin -- approve budi
```

Mencabut akses akun dan memaksanya logout:
```bash
npm run admin -- revoke budi
```

Membuka blokir "Terlalu banyak percobaan/pendaftaran" untuk semua jaringan dan akun:
```bash
npm run admin -- unblock
```

Membuka blokir hanya untuk satu IP atau username (lihat IP-nya di `npm run admin -- logs`):
```bash
npm run admin -- unblock budi
```

Menampilkan bantuan semua perintah admin:
```bash
npm run admin
```

---

## 4. Riwayat login (khusus developer)

20 aktivitas login terakhir:
```bash
npm run admin -- logs
```

100 aktivitas terakhir:
```bash
npm run admin -- logs --limit 100
```

Aktivitas satu akun:
```bash
npm run admin -- logs --user budi
```

Hanya login yang gagal:
```bash
npm run admin -- logs --event login_failed
```

Hanya login yang berhasil:
```bash
npm run admin -- logs --event login_success
```

Hanya login yang diblokir karena terlalu banyak percobaan:
```bash
npm run admin -- logs --event login_locked
```

Jenis event lain yang bisa dipakai di `--event`:
`signup`, `signup_duplicate_email`, `email_verified`, `verification_resent`,
`login_unverified`, `login_pending`, `logout`.

---

## 5. Database

Menjalankan migrasi (membuat/menambah tabel dan kolom; aman dijalankan berulang kali):
```bash
npm run db:migrate
```

Di Vercel, migrasi otomatis dijalankan setiap deploy.

---

## 6. Memeriksa kode

Menjalankan unit test mesin inferensi (forward chaining + certainty factor):
```bash
npm test
```

Memeriksa kesalahan penulisan kode:
```bash
npm run lint
```

Mencoba build seperti di Vercel (hasilnya di folder `dist/`):
```bash
npm run build
```

---

## 7. Git dan GitHub

Melihat file yang berubah:
```bash
git status
```

Melihat 10 commit terakhir:
```bash
git log --oneline -10
```

Menyimpan semua perubahan sebagai commit (ganti pesannya):
```bash
git add -A
git commit -m "Jelaskan perubahan di sini"
```

Mengunggah ke GitHub (otomatis memicu deploy ulang di Vercel):
```bash
git push
```

Mengambil perubahan terbaru dari GitHub:
```bash
git pull
```

Memastikan file `.env` tidak ikut ter-commit (hasilnya harus kosong):
```bash
git ls-files .env
```

---

## 8. Mengecek website online

Cek server hidup (harus menampilkan `{"ok":true,...}`):
```bash
curl https://vetcat-expert.vercel.app/api/health
```

Cek header keamanan halaman utama:
```bash
curl -sI https://vetcat-expert.vercel.app/ | grep -iE "content-security|x-frame|strict-transport|x-content|referrer"
```

---

## Urutan cepat: menerima pendaftar baru

```bash
npm run admin -- accounts
npm run admin -- link budi --url https://vetcat-expert.vercel.app
npm run admin -- approve budi
npm run admin -- logs --event email_failed
```

1. `accounts`: cari username pendaftar.
2. `link`: buka link yang tercetak di browser (atau biarkan pendaftar mengklik email verifikasinya).
3. `approve`: setelah itu pendaftar bisa login di Input Pakar.
4. memberikan informasi email yang mencoba untuk mendaftar