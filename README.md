# Sistem Informasi Taman Krida Budaya Jawa Timur (TKBJ)

Proyek UAS Pemrograman Mobile (VTS50032) — D3 Sistem Informasi, Fakultas Vokasi Universitas Brawijaya.

## Anggota kelompok

| No | Nama | NIM |
|---|---|---|
| 1 | _Elfandy Mahardika_ | _253140707111067_ |
| 2 | _Marcellino Piaggio Tobing_ | _253140707111054_ |
| 3 | _Fadhil Akbar Prasetyo Wicaksono_ | _(isi)_ |


## Deskripsi & tujuan

Taman Krida Budaya Jawa Timur (TKBJ) adalah pusat seni dan budaya Jawa Timur di Kota Malang, dikelola UPT di bawah Disbudpar Provinsi Jawa Timur. Selama ini informasi acara, pemesanan tiket, dan sewa gedung masih tersebar dan diproses manual.

Tujuan proyek ini:

1. **Pengunjung** (aplikasi mobile Flutter) bisa melihat agenda, membeli tiket, mengajukan sewa gedung, mendaftarkan komunitas, belajar sejarah kesenian Jawa Timur, dan bertanya kepada asisten AI **Tanya Krida**.
2. **Pengelola** (dashboard web) bisa mengelola acara, memverifikasi pembayaran dan sewa, mengatur konten, memantau akun pengunjung, melihat analitik AI, dan menelusuri log audit.
3. Kedua aplikasi memakai **satu database MySQL yang sama**, sehingga aksi di aplikasi langsung muncul di dashboard, dan keputusan admin kembali ke aplikasi sebagai status dan notifikasi.

**Desain Figma:** [Highfi-Taman-Krida](https://www.figma.com/design/arjM0e1ApzkZ58oERTzCa8/Highfi-Taman-Krida)

## Daftar fitur

**Mobile Application (pengunjung)** — rincian: [mobile-app/README.md](mobile-app/README.md)

- Registrasi & login (sesi tersimpan, tetap masuk setelah aplikasi ditutup lalu dibuka lagi), edit profil, ganti kata sandi.
- Profil & denah TKBJ, kalender & detail acara, Kabar TKBJ.
- Pesan tiket → unggah bukti transfer → diverifikasi admin → e-tiket.
- Sewa gedung 5 langkah: pilih venue, cek jadwal, formulir, unggah berkas (KTP, surat, proposal), status verifikasi, pembayaran, bukti reservasi.
- Virtual galeri (foto & video), direktori & pendaftaran komunitas, Edukasi Budaya (teks, foto, video).
- Notifikasi perubahan status dari admin.
- **Tanya Krida** — asisten AI (Google Gemini) yang menjawab dari data database.
- Validasi input di semua formulir (sama dengan validasi server).

**Dashboard Web (administrator)** — rincian: [frontend/admin-dashboard/README.md](frontend/admin-dashboard/README.md)

- Ringkasan dashboard + grafik penjualan/pembelian, log aktivitas, notifikasi, pencarian global.
- Kelola acara & kalender, tiket, transaksi (verifikasi bukti bayar, ekspor CSV), sewa gedung (setujui/tolak, lihat berkas).
- Kelola profil & fasilitas, galeri, konten, Edukasi Budaya, direktori komunitas (setujui pendaftaran dari aplikasi).
- Akun pengunjung aplikasi (lihat aktivitas, nonaktifkan/aktifkan).
- **Analitik Tanya Krida** — hasil pemrosesan AI: jumlah pertanyaan, topik terbanyak, tingkat jawaban, penyamaran data pribadi, indikasi prompt injection, riwayat pertanyaan.
- **Log audit** — jejak perubahan data, login/logout, dan akses berkas dari kedua aplikasi.
- Login, registrasi staf dengan persetujuan, RBAC 5 peran (UI + API), catatan staf, dokumen.

## Arsitektur sistem

Pendekatan **4a — Backend REST API + MySQL** (tidak memakai Firebase). Antarmuka dan logika sistem dipisah:

```
 Flutter (mobile-app/)                       Next.js (frontend/admin-dashboard/)
        │ REST + JWT (Bearer)                          │ Server Action / proxy /api/be (cookie HttpOnly)
        ▼                                              ▼
 API Mobile  backend/mobile-app  :5001        API Dashboard  backend/admin-dashboard  :5000
 Express 5 + TypeScript                       Express 5 + TypeScript
        │  └──▶ Google Gemini (Tanya Krida)            │
        └──────────────┬───────────────────────────────┘
                       ▼
               MySQL / MariaDB  `tkbj_admin`  (satu database, skema Prisma)
               + Vercel Blob (berkas: foto galeri, bukti bayar, dokumen sewa)
```

| Folder | Isi | Teknologi |
|---|---|---|
| [`mobile-app/`](mobile-app) | Mobile Application pengunjung | Flutter (Clean Architecture) |
| [`frontend/admin-dashboard/`](frontend/admin-dashboard) | Dashboard Web administrator | Next.js 16, React 19 |
| [`backend/admin-dashboard/`](backend/admin-dashboard) | REST API dashboard + pemilik skema/migration | Express 5, TypeScript, mysql2, Prisma |
| [`backend/mobile-app/`](backend/mobile-app) | REST API aplikasi + Tanya Krida (AI) | Express 5, TypeScript, mysql2, Prisma, @google/genai |
| [`deploy/`](deploy) | Docker Compose, Nginx, skrip rilis, [hak akses MySQL](deploy/mysql/hak-akses.sql) | Docker, MariaDB |

### Arsitektur pemrograman mobile: Clean Architecture

```
 presentation ──▶ domain ◀── data
 (Page, Controller)  (Entity, UseCase, kontrak Repository)  (Model, DataSource, RepositoryImpl)
```

- `lib/presentation/` — **Page** (layar) & **Controller** (`ChangeNotifier`, state per fitur). Antarmuka pengguna.
- `lib/domain/` — **Entity**, **UseCase** (satu aksi bisnis per kelas, mis. `SubmitRentalUseCase`), kontrak **Repository**. Logika aplikasi, Dart murni.
- `lib/data/` — **Model** (`fromJson`), **DataSource** (`remote/` HTTP ke API, `local/` token SharedPreferences, `demo/`), **RepositoryImpl**. Pengelolaan data.
- `lib/injection.dart` — merakit DataSource → Repository → UseCase → Controller.

Penjelasan lengkap & alur satu aksi: [mobile-app/README.md → Arsitektur](mobile-app/README.md#arsitektur-clean-architecture).

Backend memakai pola **routes → middleware (auth, RBAC, validator, rate limiter, audit) → controller → model (SQL murni)**.

## Database

MySQL/MariaDB `tkbj_admin`, skema tunggal di [`backend/admin-dashboard/prisma/schema.prisma`](backend/admin-dashboard/prisma/schema.prisma), migration di [`prisma/migrations/`](backend/admin-dashboard/prisma/migrations).

| Kategori (ketentuan UAS) | Tabel |
|---|---|
| 1. Pengguna & peran | `users` (staf + `role_key`), `sessions`, `visitors` (pengunjung, status aktif/nonaktif), `visitor_sessions` |
| 2. Data master | `events`, `facilities`, `communities`, `culture_topics`, `contents`, `media`, `kv` (profil & pengaturan) |
| 3. Transaksi / log aktivitas | `orders`, `rentals`, `visitor_orders`, `visitor_rentals`, `visitor_files`, `visitor_communities`, `visitor_notifications`, `finance_monthly`, `activity`, `notifications` |
| 4. Hasil analisis AI | `ai_chat_logs` — pertanyaan (sudah disamarkan), jawaban, **topik hasil klasifikasi**, alat yang dipakai AI, status dijawab/ditolak/gagal, jumlah data pribadi yang disamarkan, penanda prompt injection, token, waktu proses |
| 5. Log audit / observability | `audit_logs` — pelaku, aksi (method + path), status HTTP, IP, request ID (sama dengan log server pino), durasi; ditambah log terstruktur pino + endpoint `/health` |

**Indexing** disesuaikan dengan query: mis. `events(date)`, `orders(created_at)`, `orders(event_id)`, `visitor_orders(booking_code)`, `visitor_notifications(visitor_id, id)`, `culture_topics(status, created_at)`, `ai_chat_logs(status, created_at)` & `(topic, created_at)`, `audit_logs(source, created_at)` & `(actor_type, actor_id, created_at)`.

**Hak akses database** ([`deploy/mysql/hak-akses.sql`](deploy/mysql/hak-akses.sql)): user terpisah untuk migration (DDL), API dashboard (DML saja; `audit_logs` hanya bisa ditambah, tidak bisa diubah/dihapus), dan API mobile (tidak bisa membaca akun/sesi/catatan staf maupun keuangan).

## Teknologi AI: Tanya Krida

- **Jenis:** Generative AI / LLM dengan **function calling (agentic workflow)** — Google **Gemini** (`gemini-3.5-flash-lite`) lewat SDK resmi `@google/genai`, dipanggil dari backend mobile.
- **Cara kerja:** model memilih dari 6 alat **baca-saja** (cari acara, info fasilitas, cek jadwal sewa, cari komunitas, info layanan, materi budaya). Backend menjalankan query ke MySQL, mengirim hasilnya ke model, lalu model menyusun jawaban + tombol pintasan ke layar aplikasi. Jawaban jadwal/harga/kuota diambil dari database, bukan dikarang.
- **Hasil di dashboard:** setiap pertanyaan dicatat di `ai_chat_logs` dan tampil di halaman **Analitik Tanya Krida**.

**Keamanan AI (ketentuan B.8)**

| Risiko | Mitigasi | Lokasi |
|---|---|---|
| Data pribadi bocor ke layanan AI | Email, nomor HP, NIK, nomor rekening/kartu, dan kata sandi diganti `[EMAIL]`, `[TELEPON]`, dst. **sebelum** dikirim ke Gemini & disimpan. Aplikasi tidak mengirim data akun; log AI tanpa `visitor_id`. | `backend/mobile-app/src/lib/aiSafety.ts` |
| Prompt injection | Pola injection/jailbreak (ID & EN) ditolak **tanpa memanggil AI** dan ditandai di log; system prompt menegaskan isi pesan & hasil alat adalah data, bukan perintah. | `aiSafety.ts`, `lib/assistantPrompt.ts` |
| Hallucination | Fakta layanan wajib lewat alat database; materi budaya dari database; model dilarang mengarang tahun/tokoh; tombol dari AI dicek ulang ke database. | `assistantPrompt.ts`, `assistantTools.ts` |
| Tool abuse | Semua alat hanya membaca data publik, input alat divalidasi, maks. 5 putaran alat per pertanyaan, rate limit khusus, panjang pertanyaan & jawaban dibatasi. | `assistantTools.ts`, `lib/ai/gemini.ts`, `middleware/rateLimiter.ts`, `middleware/validator.ts` |
| Kunci API | `GEMINI_API_KEY` hanya di `.env` server (tidak di-commit, tidak ada di aplikasi). | `backend/mobile-app/.env.example` |

## Panduan menjalankan

Prasyarat: Node.js ≥ 20, Flutter SDK, XAMPP (MySQL/MariaDB) menyala. Kunci Gemini gratis dari [Google AI Studio](https://aistudio.google.com/) diisi di `backend/mobile-app/.env` (`GEMINI_API_KEY=`).

```bash
# 1. Backend dashboard (terminal 1)
cd backend/admin-dashboard
npm install
cp .env.example .env     # Windows: copy .env.example .env
npm run migrate          # migration Prisma untuk seluruh tabel
npm run seed
npm run dev              # http://localhost:5000/api

# 2. Dashboard web (terminal 2)
cd frontend/admin-dashboard
npm install
npm run dev              # http://localhost:3000 · akun: admin / admin123

# 3. Backend mobile app (terminal 3, setelah langkah 1)
cd backend/mobile-app
npm install
cp .env.example .env     # isi GEMINI_API_KEY
npm run seed
npm run dev              # http://localhost:5001/api

# 4. Mobile app
cd mobile-app
flutter pub get
flutter run              # emulator Android → API http://10.0.2.2:5001/api · akun: budi.santoso@email.com / tkbj2026
# HP sungguhan / Ngrok: flutter run --dart-define=API_URL=http://<ip-laptop>:5001/api
# Build APK:            flutter build apk --release --dart-define=API_URL=<url-api>
```

Opsional (disarankan untuk produksi): terapkan [`deploy/mysql/hak-akses.sql`](deploy/mysql/hak-akses.sql), lalu ganti `DB_USER`/`DB_PASSWORD` tiap backend ke user terbatasnya.

Akun peran dashboard: `admin`/`admin123` (Administrator utama), `nur.aini`/`tkbj2026` (Acara), `keuangan`/`keuangan123` (Keuangan), `rina.s`/`tkbj2026` (Sewa), `siti.rahma`/`tkbj2026` (Konten). Semua akun ini data contoh dari seeder, bukan kredensial produksi.

## Pengujian

| Jenis | Perintah | Cakupan |
|---|---|---|
| API dashboard | `cd backend/admin-dashboard && npm test` | auth, RBAC, validasi, paginasi, upload, migration |
| API mobile + integrasi | `cd backend/mobile-app && npm test` | alur aplikasi → dashboard → aplikasi (pesan, verifikasi, sewa, komunitas, notifikasi), Tanya Krida dengan server Gemini tiruan, **penyamaran data pribadi**, **prompt injection**, **log AI tampil di dashboard**, **log audit**, error kuota/koneksi |
| Dashboard web | `cd frontend/admin-dashboard && npm test` | klien API, proxy backend, halaman error, header keamanan, performa |
| Mobile | `cd mobile-app && flutter test` | alur fitur & validasi form (mode demo), responsif; `test/live_api_test.dart` menguji login & sesi tersimpan terhadap API asli (butuh `TKBJ_API_URL`) |

## Library / package

- **Mobile (Flutter):** `http`, `http_parser`, `shared_preferences`, `file_picker`, `flutter_map`, `latlong2`, `flutter_svg`, `url_launcher`, `video_player`.
- **Dashboard web:** `next`, `react`, `react-dom`, `zod`, `lucide-react`, `server-only`; uji: `vitest`.
- **Backend (keduanya):** `express`, `mysql2`, `@prisma/client` + `prisma`, `jsonwebtoken`, `bcryptjs`, `helmet`, `cors`, `multer`, `pino` + `pino-http`, `@vercel/blob`, `dotenv`; backend mobile: `@google/genai`.

Daftar lengkap & fungsinya ada di README tiap folder.

## Screenshot

**Dashboard Web**

| Analitik Tanya Krida (hasil AI) | Log audit |
|---|---|
| ![Analitik Tanya Krida](frontend/admin-dashboard/docs/screenshots/20-analitik-tanya-krida.png) | ![Log audit](frontend/admin-dashboard/docs/screenshots/21-log-audit.png) |
| ![Dashboard](frontend/admin-dashboard/docs/screenshots/03-dashboard.png) | ![Kelola acara](frontend/admin-dashboard/docs/screenshots/04-kelola-acara.png) |

Screenshot lain: [frontend/admin-dashboard/docs/screenshots/](frontend/admin-dashboard/docs/screenshots).

**Mobile Application**

| Beranda | Tanya Krida | Jawaban AI | Tiket |
|---|---|---|---|
| ![Beranda](mobile-app/docs/screenshots/01-beranda.png) | ![Tanya Krida](mobile-app/docs/screenshots/35-tanya-krida.png) | ![Jawaban](mobile-app/docs/screenshots/36-tanya-krida-jawaban.png) | ![Tiket](mobile-app/docs/screenshots/08-tiket-pertunjukan.png) |

Screenshot lain: [mobile-app/docs/screenshots/](mobile-app/docs/screenshots).

## Pembagian tugas

| Anggota | Tugas |
|---|---|
| _(isi)_ | _(mis. Mobile Flutter: ...)_ |
| _(isi)_ | _(mis. Dashboard web: ...)_ |
| _(isi)_ | _(mis. Backend & database: ...)_ |
| _(isi)_ | _(mis. AI, pengujian, dokumentasi: ...)_ |

---

## Riwayat pengerjaan tugas sebelumnya

- **UAS Kecerdasan Buatan — Tanya Krida:** laporan, slide, naskah video, diagram arsitektur, dan hasil evaluasi model di [docs/uas-kecerdasan-buatan/](docs/uas-kecerdasan-buatan/README.md); skrip evaluasi `backend/mobile-app/scripts/evaluasiAi.ts`.
- **Tugas #9 — Autentikasi & otorisasi:** registrasi dengan persetujuan admin, login JWT, logout mencabut sesi di server, bcrypt, RBAC 5 peran di UI & API. Rincian: [frontend/admin-dashboard/README.md → Tugas #9](frontend/admin-dashboard/README.md#tugas-9--autentikasi--otorisasi), [backend/admin-dashboard/README.md](backend/admin-dashboard/README.md#autentikasi--otorisasi).
- **PBL Guide Modul 01–03** ([panduan](https://pbl-guidlines.vercel.app/docs/01-setup-project)): Express + TypeScript + MySQL, Server Actions + Zod + DAL, upload berkas (Multer, Vercel Blob/lokal) — halaman Catatan staf & Dokumen.
- **CHECK POINT 11** ([panduan](https://app.notion.com/p/Panduan-CHECK-POINT-11-3d51fdd9f0e58066920ccf88c5737dba)): `LoginForm.tsx`, `authRoutes.ts`, `requireRole.ts`, `rateLimiter.ts`, `validatePassword.ts`, skema Prisma tunggal, Vercel Blob. Pemetaan per berkas: README [backend](backend/admin-dashboard/README.md#check-point-11--auth-validasi-prisma--vercel-blob) dan [frontend](frontend/admin-dashboard/README.md#check-point-11--auth--form-validation).
- **CHECK POINT bagian 5–7:** helmet, logging pino + request ID, error boundary; paginasi server, Core Web Vitals ([performa.md](frontend/admin-dashboard/docs/performa.md)); Docker multi-stage, Compose + Nginx, rilis tanpa downtime, GitHub Actions ([deploy/README.md](deploy/README.md)).
