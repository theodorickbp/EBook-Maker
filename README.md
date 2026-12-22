# BukuKita AI

Aplikasi web untuk membuat ebook dengan bantuan AI. Cukup bilang mau buku apa.

## Cara menjalankan
1. Install Node.js (versi LTS) dari https://nodejs.org
2. Ekstrak folder ini.
3. Windows: klik dua kali `start.bat`. Mac/Linux: buka terminal di folder ini, ketik `node server.js`.
4. Buka http://localhost:3000. Jangan tutup jendela hitamnya selama aplikasi dipakai.

Tidak perlu `npm install`.

## API itu apa, dan apa yang harus kamu lakukan?
API = "pintu" supaya aplikasimu bisa menyuruh AI milik Google (Gemini). API key = kata sandi pintu itu.

    Browser  ->  server.js (di laptopmu)  ->  API Gemini
             <-                            <-

Kodenya sudah jadi (`lib/gemini.js`). Kamu hanya perlu mengisi key:
1. Buka https://aistudio.google.com/apikey dan login.
2. Klik **Create API key**, salin.
3. Di aplikasi: **Pengaturan** -> tempel -> **Simpan**.
4. Coba ketik di chat: "Buatkan ebook tentang merawat kucing, 3 bab".

Penting:
- Jangan bagikan key, jangan upload folder `data/` (key tersimpan di `data/config.json`).
- Paket gratis punya batas pemakaian per menit dan per hari. Cek angkanya di AI Studio.
  Satu bab = 1 permintaan. Kalau model utama kena batas, aplikasi otomatis mencoba model lain.
- Di paket gratis, Google boleh memakai isi permintaanmu untuk meningkatkan produknya. Jangan masukkan data rahasia.

## Cara pakai
1. Chat: jelaskan bukunya. AI membuat judul dan daftar isi.
2. Periksa daftar isi, minta ubah kalau perlu.
3. Ketik "tulis semua bab".
4. Edit manual atau minta revisi ("bab 2 tambahkan contoh").
5. Isi nama penulis di Sampul, lalu ekspor PDF / EPUB / DOCX.
   Untuk PDF: pada jendela cetak pilih **Save as PDF**.

## Kalau bermasalah
| Pesan | Solusi |
| --- | --- |
| API key salah | Salin ulang key di Pengaturan |
| Kuota habis | Tunggu 1 menit, atau besok |
| Model tidak ditemukan | Ganti nama model di Pengaturan (lihat daftar di AI Studio) |
| Halaman tidak terbuka | Pastikan `node server.js` masih jalan |

## Isi folder
- `server.js` : server dan alamat API aplikasi
- `lib/gemini.js` : sambungan ke Gemini
- `lib/prompts.js` : instruksi untuk AI
- `lib/export.js` : pembuat EPUB, DOCX, Markdown
- `public/` : tampilan
- `data/` : buku dan pengaturan (dibuat otomatis)

## Batasan versi ini
Dipakai sendiri di satu komputer. Belum ada login, database, gambar AI, tabel di isi buku, atau pembayaran.
Kalau mau dionlinekan untuk banyak orang, tambahkan itu dulu (terutama login dan batas pemakaian).
Tulisan AI bisa salah, jadi baca ulang sebelum diterbitkan.

## Versi GitHub Pages (landing page + aplikasi di browser)
Folder `docs/` dibuat otomatis dari `public/`, `site/`, dan `lib/`. Setelah mengubah kode, jalankan:

    python3 build_pages.py

Lalu push. Di GitHub: Settings -> Pages -> Branch `main`, folder `/docs`.
- `site/` : landing page, privasi, ketentuan, cookie
- `public/` : aplikasi (dipakai server lokal dan versi Pages)
- `tools/shim.js` : pengganti server di browser, termasuk aturan penyimpanan API key

## Privasi dan persetujuan
- Tidak ada cookie, analitik, iklan, atau SDK pihak ketiga. Satu-satunya koneksi keluar: `generativelanguage.googleapis.com` (dibatasi CSP).
- API key hanya masuk localStorage jika pengguna memilih "Ingat API key". Bawaannya sessionStorage.
- Tombol "Hapus semua data" ada di menu titik tiga dan di Pengaturan.
- Halaman privasi, ketentuan, dan cookie adalah DRAF. Minta ahli hukum meninjau sebelum peluncuran publik.
