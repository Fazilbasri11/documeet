# DocuMeet Telegram Bot (Tanpa Ubah Google Apps Script)

Bot Telegram pribadi untuk membuat **Undangan Rapat PDF** langsung dari template [`templates/UND_template.docx`](../templates/UND_template.docx) dan mengirimkannya **hanya ke Telegram Anda** (dokumen Absen, Risalah, dan Berita Acara tidak dibuat/dikirim, dan tidak dibroadcast ke orang lain).

Bot ini langsung memakai endpoint `GAS_URL` DocuMeet yang sudah ada, jadi Anda **tidak perlu membuka atau mengubah Google Apps Script sama sekali**.

---

## Fitur

- **Perintah bahasa santai** atau terstruktur, contoh:
  - `buat rapat besok jam 10 di Aula tentang Evaluasi Mingguan`
  - `rapat senin pukul 09.30 agenda Koordinasi Teknis`
  - `/rapat 2026-12-20 14:00 | Ruang Rapat | Pleno Rutin`
  - `/rapat` (mode langkah demi langkah dengan tombol cepat)
- **Nomor surat & daftar `Yth.` otomatis** mengambil dari Google Sheets via `GAS_URL`.
- **Cek bentrok jadwal** otomatis (jeda minimal 1 jam pada tanggal & tempat yang sama).
- **Pencatatan otomatis ke Spreadsheet Apps Script (`AUTO_SYNC_CLOUD=true`)**: setiap bot membuat undangan, nomor surat otomatis dicatat ke Google Sheets (`simpanNomor`), arsip disimpan (`simpanArsip`), dan PDF diupload ke Google Drive (`uploadFile`), sehingga penomoran dengan web DocuMeet tetap urut. Jika ingin uji coba tanpa mencatat nomor ke Sheets, gunakan `/draft ...`.
- **Privat**: bisa dikunci hanya untuk Telegram User ID Anda (`ALLOWED_USER_IDS`).

---

## 1. Buat Bot di Telegram

1. Buka `@BotFather` di Telegram, kirim `/newbot`.
2. Ikuti instruksi hingga mendapat **Bot Token**.

---

## 2. Menjalankan di Komputer / VPS Lokal

### Prasyarat
- **Node.js 18+**
- **LibreOffice** (dipakai untuk konversi `.docx` -> `.pdf` agar kop surat & layout 100% rapi)
  - Ubuntu/Debian: `sudo apt-get install libreoffice-writer fonts-liberation`
  - macOS: `brew install --cask libreoffice`
  - Windows: install LibreOffice dari situs resminya (`soffice.exe` otomatis dideteksi di `C:\Program Files\LibreOffice\program\soffice.exe`)

### Langkah Install & Jalankan
```bash
cd bot
cp .env.example .env
# Edit .env dan isi TELEGRAM_BOT_TOKEN=...

npm install
npm start
```

### Mengunci Bot Hanya untuk Anda
1. Chat bot Anda di Telegram lalu kirim `/myid`.
2. Salin angka User ID yang muncul ke `bot/.env`:
   ```env
   ALLOWED_USER_IDS=123456789
   ```
3. Restart bot (`npm start`).

---

## 3. Deploy 24 Jam via Docker (Railway / Render / VPS)

Karena butuh LibreOffice untuk konversi PDF, cara paling praktis untuk hosting 24 jam adalah deploy menggunakan [`bot/Dockerfile`](./Dockerfile) dengan **root directory = root repo** (bukan `bot/`, agar folder `templates/` ikut terbawa):

```bash
# Build dari root repo documeet:
docker build -f bot/Dockerfile -t documeet-bot .
docker run -d --name documeet-bot --restart unless-stopped --env-file bot/.env documeet-bot
```

Di platform seperti **Railway** atau **Render**:
- Connect repo GitHub ini.
- Atur Dockerfile path ke `bot/Dockerfile` (build context tetap root repo `.`).
- Tambahkan Environment Variables sesuai `bot/.env.example` (`TELEGRAM_BOT_TOKEN`, `ALLOWED_USER_IDS`, dll.).
