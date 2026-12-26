# Panduan Lengkap Portofolio & CV Generator (v3)

Dokumen ini menjelaskan cara kerja, struktur folder, cara mengubah isi CV & portofolio, pengaturan sandi, penggunaan file lokal (`portfolio/`) maupun Google Drive, hingga cara membuat akun GitHub dan mempublikasikannya ke `username.github.io`.

---

## 1. Struktur Folder

```text
root/
├── generate-v3.ps1          # Script utama untuk membangun website ke folder dist/
├── README.md                # Panduan ini
├── portfolio/               # Folder tempat menyimpan file portofolio lokal (asli)
│   ├── sample1.png          # Contoh file di root folder portfolio
│   └── sample-folder/
│       └── sample2.png      # Contoh file di dalam subfolder
├── dist/                    # HASIL GENERATE (dibuat otomatis saat menjalankan generate-v3.ps1)
│   ├── index.html           # Website final siap pakai (sudah terenkripsi)
│   └── assets/              # Salinan file portofolio lokal (acak jika pakai -Acak)
└── src-v3/
    ├── engine/              # Mesin utama (HTML, CSS, JS, dan fungsi enkripsi)
    │   ├── template.html
    │   ├── styles.css
    │   ├── app.js
    │   └── helpers.ps1
    └── profiles/            # Data per orang (terpisah dari engine)
        ├── john-doe/        # Contoh profil lengkap #1 (Software Engineer & HR)
        └── jane-doe/        # Contoh profil lengkap #2 (Product Designer & Umum)
```

> **Catatan `dist/`:** Folder `dist/` **bukan folder sumber**, melainkan **hasil generate otomatis** dari `generate-v3.ps1`. Jangan mengedit file di dalam `dist/` secara manual karena seluruh isinya akan dihapus dan dibuat ulang setiap kali script dijalankan.

Setiap folder di dalam `src-v3/profiles/<nama>/` memiliki struktur yang sama:

```text
src-v3/profiles/<nama>/
├── identity.json            # Data identitas, kontak, domain, nama perusahaan, dan kunci obfuskasi
├── portfolio/
│   ├── file.json            # Daftar item portofolio, lokasi folder lokal, filter perusahaan & fungsi
│   └── gdrive.json          # Daftar ID Google Drive yang dipakai oleh secureKey
├── cv-it/
│   ├── profile.json         # Pengaturan aktif/nonaktif, sandi, grup portofolio, & deskripsi hero
│   └── cv.html              # Isi lengkap halaman CV versi ini
└── cv-hr/
    ├── profile.json
    └── cv.html
```

---

## 2. Cara Kerja Singkat

1. `generate-v3.ps1` membaca semua folder orang di `src-v3/profiles/`.
2. Untuk setiap subfolder CV yang memiliki `profile.json` dengan `"aktif": true`:
   - Item portofolio di `portfolio/file.json` difilter berdasarkan kecocokan `groups`.
   - File lokal disalin ke `dist/assets/...` (tidak pernah mengubah atau me-rename file asli di `portfolio/`).
   - Item Google Drive dicocokkan dengan ID yang ada di `portfolio/gdrive.json`.
   - Semua teks sensitif (nama, kontak, domain, CV HTML, kartu portofolio, dan deskripsi hero) dienkripsi menggunakan **PBKDF2-SHA256 + AES-256-CBC + HMAC-SHA256** untuk setiap password di array `passwords`.
3. Semua data terenkripsi digabung ke dalam satu file **`dist/index.html`**.
4. Saat pengunjung membuka `dist/index.html`, halaman hanya menampilkan **Layar Sandi (Welcome Gate)**. Sandi yang dimasukkan menentukan **orang dan versi CV mana** yang terbuka (*multi-password routing*).

---

## 3. Cara Menjalankan Build (Generate)

Jalankan perintah berikut di **PowerShell** dari folder `root/` (sejajar dengan `generate-v3.ps1`):

```powershell
# 1. Build biasa (nama folder & file di dist/assets/ tetap rapi, cocok untuk tes lokal)
powershell -ExecutionPolicy Bypass -File .\generate-v3.ps1

# 2. Build mode acak (nama folder & file di dist/assets/ diacak, direkomendasikan untuk publik/GitHub Pages)
powershell -ExecutionPolicy Bypass -File .\generate-v3.ps1 -Acak

# 3. Build sekaligus cek apakah link/ID Google Drive aktif (butuh koneksi internet)
powershell -ExecutionPolicy Bypass -File .\generate-v3.ps1 -CekDrive

# 4. Gabungan (acak nama file + cek ID Google Drive)
powershell -ExecutionPolicy Bypass -File .\generate-v3.ps1 -Acak -CekDrive
```

Hasil generate selalu tersimpan di folder **`dist/`**:
- `dist/index.html` — file utama website (sudah berisi CSS, JS, dan data terenkripsi)
- `dist/assets/` — salinan file portofolio lokal yang dipakai oleh profil aktif

> **Tips:** Kamu bisa langsung membuka `dist/index.html` dengan klik dua kali (protokol `file://`) untuk menguji sandi, tampilan CV, dan modal preview secara lokal.

---

## 4. Daftar Sandi Sampel (John Doe & Jane Doe)

Sandi berikut sudah aktif dan siap dicoba pada hasil build:

| Profil | Folder | Versi CV | Sandi | Group Filter |
| :--- | :--- | :--- | :--- | :--- |
| **John Doe** | `src-v3/profiles/john-doe/cv-it/` | CV IT | `demo-john-it` | `["it"]` |
| **John Doe** | `src-v3/profiles/john-doe/cv-hr/` | CV HR | `demo-john-hr` | `["hr"]` |
| **Jane Doe** | `src-v3/profiles/jane-doe/cv-it/` | CV UI/UX | `demo-jane-it` | `["design"]` |
| **Jane Doe** | `src-v3/profiles/jane-doe/cv-hr/` | CV Umum | `demo-jane-hr` | `["hr"]` |

> **Aturan penting sandi:** Tidak boleh ada dua `profile.json` aktif yang memakai sandi persis sama (huruf besar/kecil dibedakan). Jika sama, `generate-v3.ps1` akan berhenti dengan pesan error `Sandi dipakai dua kali`.

---

## 5. Penjelasan Lengkap Setiap File Konfigurasi

### A. `identity.json` (Kamus Identitas & Obfuskasi)
Berisi pasangan `"kunci": "nilai"` yang otomatis menggantikan elemen HTML dengan `data-obf="kunci"` atau `data-obf-href="kunci"`.

**Kunci bawaan yang dipakai engine (`app.js`):**

| Kunci | Fungsi | Contoh |
| :--- | :--- | :--- |
| `fu_nm` | Nama lengkap (hero & header CV) | `"John Doe"` |
| `fs_nm` | Nama panggilan (navbar & judul PDF ATS) | `"John"` |
| `re_te` | Jabatan / headline di bawah nama | `"Software Engineer &bull; Lorem Ipsum"` |
| `el_ar` | Alamat email | `"john.doe@example.com"` |
| `ph_nu` | Nomor telepon / WhatsApp | `"0800 1111 2222"` |
| `lk_m` | URL LinkedIn | `"https://www.linkedin.com/in/example/"` |
| `gh_user` | Username GitHub | `"john-doe-sample"` |
| `gh_url` | URL profil GitHub | `"https://github.com/example/john-doe"` |
| `gh_site` | URL website / GitHub Pages | `"https://example.github.io/"` |
| `de_m` | URL alternatif portofolio (Google Drive) | `"https://drive.google.com/drive/folders/...?usp=sharing"` |
| `gd_host` | Host Google Drive (**wajib** agar link Drive bekerja) | `"drive.google.com"` |
| `doc_host` | Host Google Docs (**wajib** untuk tipe `doc`) | `"docs.google.com"` |
| `gh_host` | Host thumbnail gambar Drive (**wajib** untuk `type: "image"`) | `"lh3.googleusercontent.com"` |

Kamu juga bebas menambahkan kunci kustom seperti `co_alpha`, `sup_a`, `edu_s1`, dll., lalu memanggilnya di `cv.html`:
```html
<span class="job-company" data-obf="co_alpha"></span>
<a href="#" target="_blank" rel="noopener" data-obf-href="sup_a_lk" data-obf="sup_a"></a>
```

---

### B. `cv-it/profile.json` atau `cv-hr/profile.json`

```json
{
  "aktif": true,
  "nama": "CV IT - John Doe",
  "passwords": [
    "demo-john-it"
  ],
  "tampilkanCv": [
    "cv-it"
  ],
  "groups": [
    "it"
  ],
  "deskripsi": "Deskripsi singkat yang muncul di bagian atas (Hero Banner)."
}
```

- **`aktif`**: `true` untuk ikut di-generate, `false` untuk sementara disembunyikan (sandinya tidak dimasukkan ke `dist/index.html`).
- **`nama`**: Nama label CV di dropdown jika satu sandi membuka lebih dari satu CV.
- **`passwords`**: Bisa diisi lebih dari satu sandi (contoh: `["sandi-a", "sandi-b"]`). Kedua sandi tersebut akan membuka isi CV dan portofolio yang sama.
- **`tampilkanCv`**: Daftar nama subfolder CV yang boleh dibuka dengan sandi ini. Contoh `["cv-it", "cv-hr"]` akan memunculkan pemilih CV (dropdown) di halaman CV.
- **`groups`**: Menentukan item mana saja di `portfolio/file.json` yang boleh tampil. Item akan muncul jika minimal satu tag di `item.groups` cocok dengan `profile.groups`.
- **`deskripsi`**: Teks ringkasan yang muncul di Hero Banner setelah login.

---

### C. `portfolio/file.json` (File Lokal & Item Portofolio)

Contoh penggunaan folder root `portfolio/` sekaligus subfolder `portfolio/sample-folder/`:

```json
{
  "folder": "portfolio",
  "perusahaan": {
    "all": "Semua Perusahaan / Periode",
    "alpha": "<span data-obf=\"co_alpha\"></span> (2024 &ndash; Sekarang)",
    "personal_docs": "Berkas &amp; Sampel Google Drive"
  },
  "fungsi": {
    "all": "Semua Fungsi Sistem",
    "web_ui": "&#128640; Web Dashboard &amp; UI Preview",
    "workflow_doc": "&#128193; Dokumentasi &amp; Subfolder Asset",
    "drive_embed": "&#128196; Pratinjau File Google Drive"
  },
  "items": [
    {
      "path": "sample1.png",
      "title": "Sample 1 - Dashboard Overview",
      "ext": "png",
      "domain": "alpha-sample.example.com",
      "companyKey": "alpha",
      "company": "PT Alpha Teknologi Contoh",
      "fn": "web_ui",
      "secureKey": "",
      "isPasFoto": false,
      "isObfuscatedName": false,
      "groups": ["it", "hr"]
    },
    {
      "path": "sample-folder/sample2.png",
      "title": "Sample 2 - Subfolder Workflow Asset",
      "ext": "png",
      "domain": "beta-demo.example.com",
      "companyKey": "beta",
      "company": "PT Beta Solusi Digital",
      "fn": "workflow_doc",
      "secureKey": "",
      "isPasFoto": false,
      "isObfuscatedName": false,
      "groups": ["it", "hr"]
    }
  ]
}
```

**Penjelasan field penting di setiap item:**
- **`folder`** (di bagian paling atas): Path folder relatif dari root proyek (misal `"portfolio"`), atau path absolut Windows (misal `"D:/Arsip/Portfolio"`).
- **`path`**: Lokasi file di dalam `folder`. Gunakan garis miring `/` untuk subfolder (`"sample-folder/sample2.png"`). Untuk item Google Drive (`secureKey` tidak kosong), `path` hanya menjadi label internal dan tidak dicari di disk.
- **`companyKey`**: Harus cocok dengan salah satu kunci di objek `perusahaan`.
- **`fn`**: Harus cocok dengan salah satu kunci di objek `fungsi`.
- **`secureKey`**: Kosongkan (`""`) untuk file lokal. Isi dengan nama kunci di `gdrive.json` jika file berasal dari Google Drive.
- **`isPasFoto`**: Set `true` hanya untuk kartu foto profil (dipasangkan dengan `secureKey: "pato"`).
- **`isObfuscatedName`**: Set `true` jika judul kartu ingin disamarkan/blur sampai disentuh/di-hover.
- **`groups`**: Daftar label grup (misal `["it"]`, `["hr"]`, `["it", "hr"]`, `["design"]`).

---

### D. `portfolio/gdrive.json` (Integrasi Link Google Drive)

Ambil bagian **ID** dari masing-masing URL Google Drive / Google Docs:
- **Pas Foto**: `https://drive.google.com/file/d/13FLQ3FNleD-AXj_wU-I4e7EGao_HCQsU/view?usp=sharing`  
  → ID: **`13FLQ3FNleD-AXj_wU-I4e7EGao_HCQsU`**
- **Drive PDF**: `https://drive.google.com/file/d/1Y1K5vFiKK8z63A6wXMRkjUvhAUUM7GO4/view?usp=sharing`  
  → ID: **`1Y1K5vFiKK8z63A6wXMRkjUvhAUUM7GO4`**
- **Drive Docs**: `https://docs.google.com/document/d/1W6v5ldB1tS0bfg6muFFqBF9CK73G4clW/edit?usp=sharing&ouid=108042199400384892144&rtpof=true&sd=true`  
  → ID: **`1W6v5ldB1tS0bfg6muFFqBF9CK73G4clW`**
- **Folder Alternative Portfolio**: `https://drive.google.com/drive/folders/1KCiygU-1EHB56v9jfuBAxcIc7xp1uyul?usp=sharing`  
  → ID: **`1KCiygU-1EHB56v9jfuBAxcIc7xp1uyul`**

Contoh isi `gdrive.json` di profil sampel `john-doe` dan `jane-doe`:

```json
{
  "pato": {
    "id": "13FLQ3FNleD-AXj_wU-I4e7EGao_HCQsU",
    "type": "image",
    "driveType": "file"
  },
  "sample-drive-pdf": {
    "id": "1Y1K5vFiKK8z63A6wXMRkjUvhAUUM7GO4",
    "type": "embed_drive",
    "driveType": "file"
  },
  "sample-drive-doc": {
    "id": "1W6v5ldB1tS0bfg6muFFqBF9CK73G4clW",
    "type": "document",
    "driveType": "doc"
  },
  "drive-portfolio-folder": {
    "id": "1KCiygU-1EHB56v9jfuBAxcIc7xp1uyul",
    "type": "folder",
    "driveType": "folder"
  }
}
```

**Kombinasi `type` dan `driveType` yang didukung:**

| Jenis Aset Google Drive | `type` | `driveType` | Keterangan |
| :--- | :--- | :--- | :--- |
| Gambar / Pas Foto | `"image"` | `"file"` | Dimuat langsung sebagai gambar (`lh3.googleusercontent.com/d/<ID>`) |
| PDF / ZIP / File umum | `"embed_drive"` | `"file"` | Ditampilkan di iframe preview Google Drive |
| Google Docs | `"document"` | `"doc"` | Ditampilkan via `docs.google.com/document/d/<ID>/preview` |
| Folder Google Drive | `"folder"` | `"folder"` | Ditampilkan sebagai folder grid (`embeddedfolderview`) |

> **Catatan khusus:** Kunci **`"pato"`** dipakai otomatis oleh `app.js` untuk menampilkan **foto profil di header CV**, dan **`"drive-portfolio-folder"`** + `de_m` di `identity.json` dipakai untuk link/QR *Alternative Portfolio*. Pastikan semua file & folder Drive sudah *Anyone with the link can view*.

---

## 6. Cara Mengedit `cv.html`

File `cv.html` hanya berisi isi `<article class="cv-document">...</article>` (bukan `<html>` penuh). Komponen utama yang tersedia:
- **Header & Kontak**: `.header-card`, `#cvCandidateName`, `#cvCandidateRole`, `.contact-matrix`, `#photoWrapper`, `#qrWrapper`.
- **Ringkasan Profesional**: `.summary-box` dengan `<span class="sum-sent">...</span>`. Tombol **Full** dan **Ringkas** otomatis menyalin teks sesuai batas karakter di kotak angka `.cv-limit-input`.
- **Keahlian**: `.skill-category-row` berisi `.skill-label` dan `.chip`.
- **Pengalaman Kerja**: Setiap posisi berada di dalam `<article class="role-card">`. Untuk peran bertingkat/promosi di satu perusahaan, gunakan `.career-stack` dan `.stack-period-block`.
- **Pemisah Halaman Cetak (PDF)**: Letakkan `<div class="page-break-target"></div>` di tempat kamu ingin halaman kedua dimulai saat dicetak.
- **Mode ATS**: Tombol **Preview ATS** otomatis menampilkan versi polos satu kolom yang ramah sistem perekrutan langsung dari isi `cv.html`.

---

## 7. Cara Menambah Profil Orang Baru

1. Duplikasi folder `src-v3/profiles/john-doe/` menjadi misalnya `src-v3/profiles/dimas/`.
2. Ubah `dimas/identity.json` (nama, email, HP, link, dan kunci perusahaan/pendidikan).
3. Ubah `dimas/portfolio/file.json` dan `dimas/portfolio/gdrive.json`.
4. Ubah `dimas/cv-it/profile.json` dan `dimas/cv-hr/profile.json` — pastikan **`passwords` unik** (berbeda dari semua profil lain).
5. Edit isi `dimas/cv-it/cv.html` dan `dimas/cv-hr/cv.html`.
6. Jalankan ulang `generate-v3.ps1`.

---

## 8. Cara Membuat Akun GitHub & Publish ke `username.github.io`

### A. Membuat Akun GitHub (Gratis)
1. Buka **https://github.com** di browser.
2. Klik tombol **Sign up** di pojok kanan atas.
3. Masukkan **email aktif**, buat **password**, lalu pilih **username**.
   > **Penting:** `username` yang kamu pilih akan langsung menjadi alamat website portofolio kamu: **`https://<username>.github.io/`**. Pilih nama yang rapi dan mudah diketik.
4. Selesaikan verifikasi puzzle/CAPTCHA, lalu masukkan **kode verifikasi** yang dikirim GitHub ke email kamu.
5. Jika ditanya preferensi akun, pilih paket **Free** lalu lanjut ke halaman dashboard GitHub.

### B. Membuat Repository `username.github.io`
1. Setelah login, klik tombol **+** di pojok kanan atas → pilih **New repository** (atau tombol hijau **New**).
2. Pada kolom **Repository name**, ketik **persis** format:
   ```text
   <username>.github.io
   ```
   *(Contoh: jika username kamu `budi-dev`, nama repository wajib `budi-dev.github.io`)*
3. Pilih visibilitas **Public** *(wajib Public untuk GitHub Pages gratis)*.
4. Jangan ubah pengaturan lain dulu, lalu klik **Create repository**.

### C. Upload Isi Folder `dist/` (Bukan `src-v3/`)
> **Peringatan Keamanan:** **JANGAN** upload folder `src-v3/`, `portfolio/`, atau `generate-v3.ps1` ke repository publik, karena sandi dan file mentah tertulis di dalamnya.

1. Pastikan kamu sudah menjalankan build mode acak:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\generate-v3.ps1 -Acak
   ```
2. Di halaman repository `<username>.github.io` yang baru dibuat, klik tautan **uploading an existing file** (atau tombol **Add file → Upload files**).
3. Buka folder **`dist/`** di komputermu. **Pilih isinya saja** (yaitu file **`index.html`** dan folder **`assets/`**), lalu *drag & drop* ke halaman upload GitHub.
   - Pastikan struktur di repository nanti terlihat seperti ini (sejajar di root repo, **bukan** masuk ke dalam subfolder `dist/`):
     ```text
     <username>.github.io/
     ├── index.html
     └── assets/
     ```
4. Tunggu semua file selesai diunggah. Di bagian bawah, isi pesan commit (contoh: `Deploy portfolio v3`) lalu klik **Commit changes**.

### D. Mengaktifkan GitHub Pages agar Online
1. Di repository `<username>.github.io`, klik tab **Settings**.
2. Di menu kiri, pilih **Pages**.
3. Pada bagian **Build and deployment**:
   - **Source**: pilih **Deploy from a branch**.
   - **Branch**: pilih **`main`** dan folder **`/ (root)`**, lalu klik **Save**.
4. Tunggu sekitar **1–3 menit**. Kamu bisa memantau proses build di tab **Actions** sampai ikonnya berubah hijau.
5. Refresh halaman **Settings → Pages** — akan muncul kotak hijau berisi link website aktifmu:
   ```text
   https://<username>.github.io/
   ```

### E. Cara Memperbarui Website Jika Ada Perubahan CV/Portofolio
1. Edit file sumber di `src-v3/` atau tambah file baru di `portfolio/`.
2. Jalankan ulang build:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\generate-v3.ps1 -Acak
   ```
3. Jika memakai `-Acak`, **hapus dulu folder `assets/` lama** di repository GitHub agar tidak menumpuk file duplikat.
4. Upload ulang **`index.html`** dan folder **`assets/`** yang baru dari dalam `dist/`, lalu klik **Commit changes**.
5. Tunggu 1–2 menit lalu refresh browser (`Ctrl + F5` untuk membersihkan cache).

### F. Tips Backup Proyek Asli
- Simpan proyek asli (`src-v3/`, `portfolio/`, `generate-v3.ps1`, dan `README.md`) di penyimpanan lokal/cloud pribadi atau di **repository GitHub terpisah yang berstatus Private**.

---

## 9. Troubleshooting Cepat

| Masalah | Penyebab & Solusi |
| :--- | :--- |
| `Sandi dipakai dua kali` | Ada dua `profile.json` aktif yang memiliki password sama persis. Ganti salah satunya. |
| Judul kartu muncul `[ERROR] ...` | File lokal tidak ditemukan di `<folder>/<path>`, atau `id` di `gdrive.json` kosong / gagal diakses saat `-CekDrive`. |
| Link Google Drive / foto tidak muncul | Pastikan kunci `gd_host`, `doc_host`, dan `gh_host` ada di `identity.json`, dan file Drive sudah *Anyone with the link can view*. |
| Error `ConvertFrom-Json` | Ada koma berlebih atau tanda kutip kurang di salah satu file `.json`. Cek validitas JSON dengan VS Code atau JSON validator. |
| Nama perusahaan/teks muncul kosong | Nilai `data-obf="kunci"` di HTML atau `file.json` tidak ada di `identity.json`. |
| `username.github.io` muncul error 404 | Pastikan nama repo persis `<username>.github.io`, `index.html` ada langsung di root repo (bukan di dalam folder `dist/`), dan **Settings → Pages** sudah di-set ke branch `main` / `(root)`. |
