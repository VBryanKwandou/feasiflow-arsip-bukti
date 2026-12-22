// Menyusun arsip publik dari kandidat, unduhan, dan berkas data FeasiFlow AI.
// Keluaran: data/laman/<KUNCI>.json, data/indeks.json, data/*.json, data/ringkasan.json.
// KUNCI = 20 karakter heksadesimal pertama SHA-256 dari alamat asli sesudah trim() (UTF-8).
// Pemakaian: FEASIFLOW_BEKU=<folder beku> FEASIFLOW_PASAL=<json pasal> FEASIFLOW_REPO=<repo feasiflow-ai>
//            node skrip/bangun.cjs <folder-kerja> <folder-situs>
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { hitungKata, teksXlsx, pilihLembar } = require("./ekstrak.cjs");
const { tingkatSumber } = require("./tingkat.cjs");

const kerja = path.resolve(process.argv[2] || "_kerja");
const situs = path.resolve(process.argv[3] || ".");
const folderData = path.join(situs, "data");
const folderLaman = path.join(folderData, "laman");
const MIN_KATA = 80;
const MAKS_TEKS = 60000;
const sekarang = new Date().toISOString();

const sha256 = (x) => crypto.createHash("sha256").update(x).digest("hex");
const kunci = (alamat) => sha256(Buffer.from(alamat.trim(), "utf8")).slice(0, 20);
const baca = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const tulis = (f, o, indent) => fs.writeFileSync(f, JSON.stringify(o, null, indent) + "\n");

/** Teks dirapikan: CRLF menjadi LF, spasi di ujung baris dibuang, baris kosong beruntun dipadatkan. */
const rapikan = (t) => String(t || "").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/** Judul dari nama berkas pada alamat (untuk PDF dan XLSX yang metadatanya sering kosong atau keliru). */
function judulBerkas(alamat) {
  try {
    const nama = decodeURIComponent(new URL(alamat).pathname.split("/").pop() || "");
    return nama.replace(/\.(pdf|xlsx?|docx?)$/i, "").replace(/[_+]+/g, " ").replace(/\s+/g, " ").trim();
  } catch { return ""; }
}

function judulAlamat(alamat) {
  try {
    const u = new URL(alamat);
    const akhir = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || "");
    const bersih = akhir.replace(/\.(html?|aspx|php)$/i, "").replace(/[-_+]+/g, " ").trim();
    return bersih ? `${bersih} (${u.hostname})` : u.hostname;
  } catch { return alamat; }
}

const JUDUL_BURUK = /^(attendance record|untitled|microsoft word|document|pink & grey|powerpoint|slide \d+|\s*)$/i;

fs.mkdirSync(folderLaman, { recursive: true });
for (const f of fs.readdirSync(folderLaman)) if (f.endsWith(".json")) fs.unlinkSync(path.join(folderLaman, f));

const kandidat = baca(path.join(kerja, "kandidat.json"));
const folderUnduh = path.join(kerja, "unduhan");
const folderMentah = path.join(kerja, "mentah");
const unduhan = (alamat) => {
  const f = path.join(folderUnduh, kunci(alamat) + ".json");
  return fs.existsSync(f) ? baca(f) : null;
};
const mentah = (alamat) => {
  for (const ext of [".pdf", ".xlsx"]) {
    const f = path.join(folderMentah, kunci(alamat) + ext);
    if (fs.existsSync(f)) return { berkas: f, ext };
  }
  return null;
};

const indeks = [];
const gagal = [];
const hitungJalur = {};
const hitungSumber = {};
const hitungHost = {};

for (const k of kandidat) {
  const alamat = k.alamat.trim();
  const tingkat = tingkatSumber(alamat);
  const u = unduhan(alamat);
  const verbatim = (asal) => k.simpanan.find((s) => s.asal === asal && s.jalur !== "url_context" && hitungKata(s.teks) >= MIN_KATA);
  const viaUrlContext = k.simpanan.find((s) => s.asal === "neon" && s.jalur === "url_context" && hitungKata(s.teks) >= MIN_KATA);
  const segar = u && u.kata >= MIN_KATA ? u : null;

  // Urutan pilihan: korpus beku (teks yang dipakai uji ablasi), simpanan Neon yang terbaca langsung,
  // unduhan baru dari komputer ini, lalu simpanan Neon jalur url_context (salinan model) sebagai cadangan terakhir.
  let rekam = null;
  const sb = verbatim("beku");
  const sn = verbatim("neon");
  if (sb) rekam = { teks: sb.teks, jalur: "beku", jalur_asal: sb.jalur, diambil: sb.diambil, terbit: sb.terbit };
  else if (sn) rekam = { teks: sn.teks, jalur: "neon", jalur_asal: sn.jalur, diambil: sn.diambil, terbit: sn.terbit };
  else if (segar) {
    rekam = { teks: segar.teks, jalur: segar.jalur, diambil: segar.diambil, format: segar.format };
    if (viaUrlContext) rekam.catatan = "Simpanan aplikasi untuk laman ini berasal dari url_context Gemini (salinan model); arsip memakai salinan langsung dari situs asli.";
    const m = mentah(alamat);
    if (m) {
      const buf = fs.readFileSync(m.berkas);
      rekam.sha256_berkas = sha256(buf);
      rekam.ukuran_berkas = buf.length;
      if (m.ext === ".xlsx") {
        const x = teksXlsx(buf);
        const p = pilihLembar(x.perLembar, MAKS_TEKS - 200);
        rekam.teks = p.teks;
        rekam.lembar_dimuat = p.dimuat;
        if (p.tidak_dimuat.length) {
          rekam.lembar_tidak_dimuat = p.tidak_dimuat;
          rekam.catatan = "Buku kerja lebih panjang dari batas 60.000 karakter; lembar yang dimuat dipilih (Tabel 9 dan Tabel 6 lebih dulu). Berkas asli dapat dicocokkan dengan sha256_berkas.";
        }
      }
      if (segar.halaman) rekam.halaman = segar.halaman;
    }
  } else if (viaUrlContext) {
    rekam = { teks: viaUrlContext.teks, jalur: "neon", jalur_asal: "url_context", diambil: viaUrlContext.diambil, terbit: viaUrlContext.terbit,
      catatan: "Situs asli tidak dapat diunduh ulang dari komputer pengarsip; teks ini salinan url_context Gemini yang disimpan aplikasi, bukan salinan langsung." };
  }

  if (!rekam) {
    const percobaan = (u && u.percobaan) || [];
    const terakhir = percobaan[percobaan.length - 1];
    gagal.push({
      alamat, judul: k.judul || (u && u.judul) || "", tingkat, sumber: k.sumber,
      kata_terbaik: Math.max(u ? u.kata : 0, ...k.simpanan.map((s) => hitungKata(s.teks))),
      galat: terakhir ? (terakhir.galat || `teks hanya ${terakhir.kata} kata`) : "belum dicoba",
      jalur_dicoba: percobaan.map((p) => p.jalur),
    });
    continue;
  }

  let teks = rapikan(rekam.teks);
  const dipotong = teks.length > MAKS_TEKS;
  if (dipotong) teks = teks.slice(0, MAKS_TEKS);
  const format = rekam.format || (/\.pdf($|\?)/i.test(alamat) ? "pdf" : /\.xlsx($|\?)/i.test(alamat) ? "xlsx" : "html");
  let judul = (k.judul || "").trim();
  const judulUnduhan = u && u.judul ? u.judul.trim() : "";
  if (!judul && format === "html" && judulUnduhan && !JUDUL_BURUK.test(judulUnduhan)) judul = judulUnduhan;
  if (!judul && format !== "html") judul = judulBerkas(alamat);
  if (!judul && judulUnduhan && !JUDUL_BURUK.test(judulUnduhan)) judul = judulUnduhan;
  if (!judul) judul = judulAlamat(alamat);

  const kc = kunci(alamat);
  const obj = {
    alamat,
    judul,
    teks,
    diambil: new Date(rekam.diambil).toISOString(),
    jalur: rekam.jalur,
    tingkat,
    sha256_teks: sha256(Buffer.from(teks, "utf8")),
    kata: hitungKata(teks),
    format,
    ...(rekam.jalur_asal ? { jalur_asal: rekam.jalur_asal } : {}),
    ...(rekam.terbit ? { terbit: rekam.terbit } : {}),
    ...(rekam.sha256_berkas ? { sha256_berkas: rekam.sha256_berkas, ukuran_berkas: rekam.ukuran_berkas } : {}),
    ...(rekam.halaman ? { halaman_pdf: rekam.halaman } : {}),
    ...(rekam.lembar_dimuat ? { lembar_dimuat: rekam.lembar_dimuat } : {}),
    ...(rekam.lembar_tidak_dimuat ? { lembar_tidak_dimuat: rekam.lembar_tidak_dimuat } : {}),
    ...(dipotong ? { dipotong: true } : {}),
    ...(rekam.catatan ? { catatan: rekam.catatan } : {}),
    sumber_daftar: k.sumber,
  };
  tulis(path.join(folderLaman, kc + ".json"), obj, 1);
  indeks.push({ kunci: kc, alamat, judul, diambil: obj.diambil, tingkat, kata: obj.kata, jalur: obj.jalur, format });
  hitungJalur[obj.jalur] = (hitungJalur[obj.jalur] || 0) + 1;
  for (const s of k.sumber) hitungSumber[s] = (hitungSumber[s] || 0) + 1;
  const h = new URL(alamat).hostname.replace(/^www\./, "");
  hitungHost[h] = (hitungHost[h] || 0) + 1;
}

indeks.sort((a, b) => a.tingkat - b.tingkat || a.alamat.localeCompare(b.alamat));
tulis(path.join(folderData, "indeks.json"), indeks, 0);
gagal.sort((a, b) => a.alamat.localeCompare(b.alamat));
tulis(path.join(folderData, "gagal.json"), { dibuat: sekarang, keterangan: "Alamat resmi yang belum dapat diarsipkan (teks kurang dari 80 kata setelah HTTP dan Chrome lokal, atau galat jaringan).", jumlah: gagal.length, alamat: gagal }, 1);

// Rujukan non-resmi yang pernah dibaca agen: hanya judul dan alamat, tanpa teks (hak cipta media dan perusahaan).
const nonResmi = baca(path.join(kerja, "nonresmi.json"))
  .filter((x) => x.sumber.some((s) => s === "beku" || s === "neon" || s === "log"))
  .map((x) => ({ alamat: x.alamat, judul: x.judul || "", tingkat: x.tingkat }))
  .sort((a, b) => a.alamat.localeCompare(b.alamat));
tulis(path.join(folderData, "rujukan-nonresmi.json"), { keterangan: "Laman non-resmi (media, situs perusahaan, blog) yang pernah dibaca agen. Hanya judul dan alamat; teksnya tidak diarsipkan karena hak cipta.", jumlah: nonResmi.length, rujukan: nonResmi }, 1);

// ── Berkas data terstruktur ─────────────────────────────────────────────
const ringkasanBerkas = [];

// POJK 40/2024 per pasal.
const fPasal = process.env.FEASIFLOW_PASAL;
const pasal = baca(fPasal);
const POJK_HALAMAN = "https://ojk.go.id/id/regulasi/Pages/POJK-40-Tahun-2024-Layanan-Pendanaan-Bersama-Berbasis-Teknologi-Informasi.aspx";
const pojkObj = {
  judul: "Peraturan Otoritas Jasa Keuangan Nomor 40 Tahun 2024 tentang Layanan Pendanaan Bersama Berbasis Teknologi Informasi",
  sumber: POJK_HALAMAN,
  keterangan: "Isi pasal diekstraksi dari salinan PDF resmi OJK (" + pasal.halaman_pdf + " halaman). Dipakai alat baca_pasal agen A1.",
  jumlah_pasal: pasal.pasal.length,
  sha256_berkas_asal: sha256(fs.readFileSync(fPasal)),
  pasal: pasal.pasal,
};
tulis(path.join(folderData, "pojk40-pasal.json"), pojkObj, 1);
ringkasanBerkas.push({ berkas: "data/pojk40-pasal.json", sumber: "POJK 40/2024 (OJK)", rekaman: pasal.pasal.length, satuan: "pasal" });

// Statistik LPBBTI, TWP90, direktori: salinan berkas data aplikasi, struktur asli dipertahankan.
const repo = process.env.FEASIFLOW_REPO;
const dataApp = (nama) => {
  const f = path.join(repo, "lib", "tiga-agen", nama);
  return { obj: baca(f), sha: sha256(fs.readFileSync(f)) };
};
const st = dataApp("statistik-lpbbti.json");
let barisStat = 0;
for (const w of Object.values(st.obj.wilayah)) for (const ukuran of Object.values(w)) barisStat += Object.keys(ukuran).length;
tulis(path.join(folderData, "statistik-lpbbti.json"), { ...st.obj, arsip: { disalin_dari: "lib/tiga-agen/statistik-lpbbti.json (repositori feasiflow-ai)", sha256_berkas_asal: st.sha, nilai_data: barisStat, wilayah: Object.keys(st.obj.wilayah).length } }, 1);
ringkasanBerkas.push({ berkas: "data/statistik-lpbbti.json", sumber: "Statistik LPBBTI OJK Des 2021 sampai Des 2025", rekaman: barisStat, satuan: "nilai per wilayah, ukuran, dan tahun" });

const tw = dataApp("twp90-provinsi.json");
const nTw = Object.keys(tw.obj.twp90).length;
tulis(path.join(folderData, "twp90-provinsi.json"), { ...tw.obj, arsip: { disalin_dari: "lib/tiga-agen/twp90-provinsi.json (repositori feasiflow-ai)", sha256_berkas_asal: tw.sha, wilayah: nTw } }, 1);
ringkasanBerkas.push({ berkas: "data/twp90-provinsi.json", sumber: "TWP90 per provinsi, Statistik LPBBTI Des 2025 Tabel 9", rekaman: nTw, satuan: "wilayah" });

const dr = dataApp("direktori-lpbbti.json");
tulis(path.join(folderData, "direktori-ojk.json"), { ...dr.obj, arsip: { disalin_dari: "lib/tiga-agen/direktori-lpbbti.json (repositori feasiflow-ai), dipakai alat cek_direktori_ojk", sha256_berkas_asal: dr.sha } }, 1);
ringkasanBerkas.push({ berkas: "data/direktori-ojk.json", sumber: "Direktori LPBBTI berizin OJK, Maret 2026", rekaman: dr.obj.penyelenggara.length, satuan: "penyelenggara" });

// Jurnal OpenAlex (CC0): metadata dan cuplikan abstrak saja.
const jb = baca(path.join(process.env.FEASIFLOW_BEKU, "jurnal_beku.json"));
const cuplik = (s, n = 300) => {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  if (t.length <= n) return t;
  const p = t.slice(0, n);
  return p.slice(0, Math.max(p.lastIndexOf(" "), n - 40)).trim() + " …";
};
const jurnal = jb.jurnal.map((j) => ({
  doi: /doi\.org\//i.test(j.alamat) ? j.alamat.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "") : "",
  alamat: j.alamat,
  judul: j.judul,
  jurnal: j.jurnal,
  terbit: j.terbit,
  cuplikan_abstrak: cuplik(j.abstrak),
}));
tulis(path.join(folderData, "jurnal.json"), {
  sumber: "OpenAlex (metadata berlisensi CC0), korpus beku uji ablasi FeasiFlow AI",
  diambil: jb.diambil,
  terbit_sejak: jb.terbit_sejak,
  keterangan: "Hanya metadata (judul, jurnal, tanggal terbit, DOI) dan cuplikan abstrak paling banyak 300 karakter. Teks lengkap artikel tidak diarsipkan.",
  kueri: jb.kueri,
  jumlah: jurnal.length,
  jurnal,
}, 1);
ringkasanBerkas.push({ berkas: "data/jurnal.json", sumber: "Jurnal ilmiah OpenAlex (metadata)", rekaman: jurnal.length, satuan: "artikel" });

ringkasanBerkas.unshift({ berkas: "data/indeks.json dan data/laman/", sumber: "Laman dan dokumen resmi (teks lengkap)", rekaman: indeks.length, satuan: "laman" });
ringkasanBerkas.push({ berkas: "data/rujukan-nonresmi.json", sumber: "Rujukan non-resmi yang dibaca agen (judul dan alamat saja)", rekaman: nonResmi.length, satuan: "alamat" });

const total = ringkasanBerkas.reduce((a, b) => a + b.rekaman, 0);
tulis(path.join(folderData, "ringkasan.json"), {
  judul: "Arsip Bukti FeasiFlow AI",
  dibuat: sekarang,
  total_rekaman: total,
  berkas: ringkasanBerkas,
  laman: {
    jumlah: indeks.length,
    per_jalur: hitungJalur,
    per_tingkat: indeks.reduce((a, x) => ((a[x.tingkat] = (a[x.tingkat] || 0) + 1), a), {}),
    per_format: indeks.reduce((a, x) => ((a[x.format] = (a[x.format] || 0) + 1), a), {}),
    per_daftar_sumber: hitungSumber,
    host_terbanyak: Object.entries(hitungHost).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([host, jumlah]) => ({ host, jumlah })),
    belum_terarsip: gagal.length,
  },
}, 1);

console.log("laman diarsipkan:", indeks.length, "| gagal:", gagal.length, "| jalur:", JSON.stringify(hitungJalur));
console.log("total rekaman:", total, ringkasanBerkas.map((b) => b.berkas.replace("data/", "") + "=" + b.rekaman).join(", "));
