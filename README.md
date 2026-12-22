# Arsip Bukti FeasiFlow AI

Arsip publik berisi laman dan data resmi yang dipakai agen FeasiFlow AI (prototipe skripsi: sistem multiagen yang
menilai ide startup fintech lending). Situs: https://vbryankwandou.github.io/feasiflow-arsip-bukti/

## Mengapa arsip ini ada

Agen FeasiFlow AI mengutip angka dari laman resmi (statistik OJK, tabel BPS, peraturan, data pemerintah daerah).
Aplikasi berjalan di server Vercel, dan sebagian situs resmi menolak alamat IP server: bps.go.id selalu menolak,
ojk.go.id kadang menolak. Laman bukti lalu gagal dibuka oleh aplikasi, padahal terbuka biasa dari peramban di rumah.

Karena itu laman resmi diunduh dari komputer pengembang (alamat IP rumah) dan disimpan di sini bersama alamat asli,
tanggal unduh, jalur pengambilan, dan hash SHA-256 teksnya. Penguji dapat membandingkan salinan dengan situs asli, dan
aplikasi dapat membaca salinan ini ketika situs asli menolak server.

## Isi

| Berkas | Isi |
|---|---|
| `data/laman/<KUNCI>.json` | Satu laman atau dokumen resmi (teks lengkap) |
| `data/indeks.json` | Daftar semua laman: `kunci`, `alamat`, `judul`, `diambil`, `tingkat`, `kata` (ditambah `jalur` dan `format`) |
| `data/pojk40-pasal.json` | 237 pasal POJK Nomor 40 Tahun 2024 tentang LPBBTI (bab, bagian, paragraf, pasal, isi) |
| `data/statistik-lpbbti.json` | Statistik LPBBTI OJK per wilayah, Desember 2021 sampai Desember 2025 (outstanding, rekening aktif, penyaluran, TWP90) |
| `data/twp90-provinsi.json` | TWP90 per provinsi, Statistik LPBBTI Desember 2025 Tabel 9 |
| `data/direktori-ojk.json` | Direktori penyelenggara LPBBTI berizin OJK (dipakai alat `cek_direktori_ojk`) |
| `data/jurnal.json` | Metadata jurnal ilmiah dari OpenAlex (CC0) dan cuplikan abstrak, tanpa teks lengkap |
| `data/rujukan-nonresmi.json` | Laman non-resmi yang pernah dibaca agen: judul dan alamat saja |
| `data/gagal.json` | Alamat resmi yang belum dapat diunduh, beserta galat terakhir |
| `data/ringkasan.json` | Jumlah rekaman per sumber dan waktu penyusunan |

Isi satu berkas laman:

```json
{
  "alamat": "alamat asli",
  "judul": "judul laman",
  "teks": "teks utama hasil ekstraksi (paling banyak 60.000 karakter)",
  "diambil": "waktu unduh, ISO 8601",
  "jalur": "http | playwright-lokal | cloudflare | neon | beku",
  "tingkat": 1,
  "sha256_teks": "SHA-256 heksadesimal dari kolom teks (UTF-8)",
  "kata": 1234
}
```

Kolom tambahan bila ada: `format` (html, pdf, xlsx), `jalur_asal` (jalur asli untuk salinan dari Neon atau korpus beku),
`terbit`, `sha256_berkas` dan `ukuran_berkas` (hash berkas PDF atau XLSX asli), `lembar_dimuat` dan
`lembar_tidak_dimuat` (lembar XLSX), `dipotong`, `catatan`, dan `sumber_daftar` (dari daftar mana alamat ditemukan).

## Kunci dan hash

- `KUNCI` = 20 karakter heksadesimal pertama dari SHA-256 alamat asli sesudah `trim()`, dikodekan UTF-8.
- `sha256_teks` = SHA-256 dari isi kolom `teks` persis seperti tersimpan, dikodekan UTF-8.

```js
const crypto = require("crypto");
const kunci = crypto.createHash("sha256").update(alamat.trim(), "utf8").digest("hex").slice(0, 20);
const cocok = crypto.createHash("sha256").update(laman.teks, "utf8").digest("hex") === laman.sha256_teks;
```

```python
import hashlib, json
kunci = hashlib.sha256(alamat.strip().encode("utf-8")).hexdigest()[:20]
laman = json.load(open(f"data/laman/{kunci}.json", encoding="utf-8"))
assert hashlib.sha256(laman["teks"].encode("utf-8")).hexdigest() == laman["sha256_teks"]
```

Halaman `laman.html?k=<KUNCI>` menampilkan satu laman dan menghitung ulang hash teksnya di peramban.
`laman.html?u=<alamat asli>` menghitung kuncinya lebih dulu.

## Asal data dan jalur

| Jalur | Arti |
|---|---|
| `beku` | Korpus laman beku uji ablasi skripsi (dibekukan 19 Desember 2026); teks yang dipakai keempat konfigurasi uji |
| `neon` | Simpanan laman aplikasi FeasiFlow AI di basis data Neon (`feasiflow_laman`), teks yang dibaca agen saat analisis |
| `http` | Diunduh ulang dari komputer pengembang lewat HTTP biasa dengan User-Agent peramban |
| `playwright-lokal` | Dibuka dengan Chrome di komputer pengembang lewat Playwright, untuk laman yang memerlukan JavaScript |
| `cloudflare` | Dibuka lewat peramban di Cloudflare Worker |

Alamat dikumpulkan dari: korpus laman beku uji ablasi, simpanan laman aplikasi (Neon), alamat yang pernah dibaca agen
(log alat `baca_laman`, termasuk yang gagal), hasil pencarian tersimpan aplikasi (hanya alamat resmi), dan daftar kurasi
laman resmi untuk penilaian ide fintech lending. Urutan pemilihan teks: korpus beku, lalu simpanan Neon yang terbaca
langsung, lalu unduhan baru, lalu simpanan Neon jalur `url_context` (salinan model Gemini) sebagai cadangan terakhir.

Teks diekstraksi dengan fungsi yang sama dengan aplikasi (`extractMainText`, termasuk pembaca tabel dinamis BPS).
Laman yang teksnya kurang dari 80 kata dianggap tidak terbaca, sama dengan aturan aplikasi, dan dicatat di
`data/gagal.json`. PDF diurai dengan unpdf. XLSX diurai lembar demi lembar; bila lebih dari 60.000 karakter,
lembar Tabel 9 dan Tabel 6 Statistik LPBBTI didahulukan dan lembar lain dicatat di `lembar_tidak_dimuat`.

## Aturan sumber

- Teks lengkap hanya untuk sumber resmi: situs pemerintah dan regulator Indonesia (`*.go.id`, termasuk ojk.go.id,
  bps.go.id, bi.go.id, peraturan.go.id, JDIH) dengan tingkat sumber 1 menurut aplikasi.
- Jurnal ilmiah: metadata OpenAlex (CC0) dan cuplikan abstrak paling banyak 300 karakter.
- Berita, blog, dan situs perusahaan tidak diarsipkan teksnya. Yang pernah dibaca agen dicatat judul dan alamatnya saja.
- Isi laman dan dokumen tetap milik instansi penerbitnya. Bila ada perbedaan, yang berlaku adalah situs asli.

## Menyusun ulang

Skrip ada di folder `skrip/` (Node.js 20 ke atas). Paket `@neondatabase/serverless`, `playwright-core`, dan `unpdf`
diambil dari `node_modules` repositori aplikasi lewat variabel `NODE_MODULES_FEASIFLOW`.

1. `skrip/ekspor-neon.cjs`: ekspor simpanan laman, pencarian, dan log `baca_laman` (butuh `DATABASE_URL`).
2. `skrip/kumpulkan.cjs`: kumpulkan kandidat alamat resmi dari semua sumber.
3. `skrip/temukan.cjs`: temukan laman dan dokumen dari laman daftar (Statistik dan Direktori LPBBTI OJK).
4. `skrip/unduh.cjs`: unduh lewat HTTP, lalu Chrome lokal bila teks kurang dari 80 kata.
5. `skrip/bangun.cjs`: susun `data/`.

Situs tidak memakai pelacak, iklan, atau berkas dari pihak luar.
