// Mengumpulkan alamat laman resmi dari semua sumber: korpus laman beku uji ablasi, simpanan laman aplikasi (Neon),
// alamat yang pernah dibaca agen (log baca_laman), hasil pencarian tersimpan, dan daftar kurasi.
// Keluaran: <kerja>/kandidat.json (seluruh kandidat beserta simpanannya) dan <kerja>/daftar-unduh.json (yang perlu diunduh).
// Pemakaian: FEASIFLOW_BEKU=<folder laman_beku.json> node skrip/kumpulkan.cjs <folder-kerja>
const fs = require("node:fs");
const path = require("node:path");
const { tingkatSumber, bolehArsipTeks, hostDari } = require("./tingkat.cjs");
const { hitungKata } = require("./ekstrak.cjs");

const kerja = path.resolve(process.argv[2] || "_kerja");
const baca = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const MIN_KATA = 80;
// Host aplikasi interaktif atau video yang tidak punya teks laman (sama dengan aplikasi).
const TAK_TERBACA = /(^|\.)(youtube\.com|youtu\.be|instagram\.com|facebook\.com|fb\.watch|tiktok\.com|x\.com|twitter\.com|threads\.net)$|^data\.ojk\.go\.id$/;

const kandidat = new Map();
const nonResmi = new Map();

function sah(alamat) {
  try {
    const u = new URL(alamat);
    return (u.protocol === "https:" || u.protocol === "http:") && !TAK_TERBACA.test(u.hostname.toLowerCase());
  } catch { return false; }
}

function tambah(alamat, sumber, data = {}) {
  alamat = String(alamat || "").trim();
  if (!sah(alamat)) return;
  if (!bolehArsipTeks(alamat)) {
    const t = tingkatSumber(alamat);
    const x = nonResmi.get(alamat) || { alamat, judul: "", tingkat: t, sumber: [] };
    if (!x.judul && data.judul) x.judul = data.judul;
    if (!x.sumber.includes(sumber)) x.sumber.push(sumber);
    nonResmi.set(alamat, x);
    return;
  }
  const k = kandidat.get(alamat) || { alamat, judul: "", tingkat: tingkatSumber(alamat), sumber: [], simpanan: [] };
  if (!k.judul && data.judul) k.judul = String(data.judul).trim();
  if (!k.sumber.includes(sumber)) k.sumber.push(sumber);
  if (data.simpanan) k.simpanan.push(data.simpanan);
  if (data.gagal_di_aplikasi) k.gagal_di_aplikasi = true;
  kandidat.set(alamat, k);
}

// 1. Korpus laman beku uji ablasi (19 Des 2026).
const folderBeku = process.env.FEASIFLOW_BEKU;
if (folderBeku && fs.existsSync(path.join(folderBeku, "laman_beku.json"))) {
  const b = baca(path.join(folderBeku, "laman_beku.json"));
  for (const l of b.laman) {
    tambah(l.alamat, "beku", { judul: l.judul, simpanan: { asal: "beku", jalur: l.jalur, teks: l.teks, diambil: b.diambil, terbit: l.terbit || "" } });
  }
  console.log("beku:", b.laman.length, "laman");
}

// 2. Simpanan laman aplikasi (Neon feasiflow_laman).
const fNeon = path.join(kerja, "neon");
if (fs.existsSync(path.join(fNeon, "laman.json"))) {
  const L = baca(path.join(fNeon, "laman.json"));
  for (const l of L) tambah(l.alamat, "neon", { simpanan: { asal: "neon", jalur: l.jalur, teks: l.teks, diambil: l.diambil, terbit: l.terbit || "" } });
  console.log("neon laman:", L.length);
}

// 3. Hasil pencarian tersimpan (Neon feasiflow_cari): judul dan alamat saja.
if (fs.existsSync(path.join(fNeon, "cari.json"))) {
  const C = baca(path.join(fNeon, "cari.json"));
  let n = 0;
  for (const c of C) for (const t of c.tautan || []) { tambah(t.alamat, "cari", { judul: t.judul }); n++; }
  console.log("neon cari:", C.length, "kueri,", n, "tautan");
}

// 4. Alamat yang dibaca agen (Neon feasiflow_log, alat baca_laman), termasuk yang gagal.
if (fs.existsSync(path.join(fNeon, "log-baca.json"))) {
  const G = baca(path.join(fNeon, "log-baca.json"));
  const gagal = new Set(), sukses = new Set();
  for (const g of G) {
    let arg = null;
    try { arg = JSON.parse(g.argumen); } catch { /* argumen terpotong */ }
    const daftar = arg ? [].concat(arg.daftar_alamat ?? arg.alamat ?? Object.values(arg)[0] ?? []) : [];
    for (const a of daftar) tambah(String(a).trim().replace(/[`'",;]+$/, ""), "log");
    const re = /\{"alamat":"((?:[^"\\]|\\.)*)","(galat|jalur)":"((?:[^"\\]|\\.)*)"/g;
    let m;
    while ((m = re.exec(g.keluaran || "")) !== null) {
      let u;
      try { u = JSON.parse('"' + m[1] + '"'); } catch { u = m[1]; }
      if (m[2] === "galat" && /tidak terbaca|tidak tersedia|sudah gagal/.test(m[3])) gagal.add(u);
      if (m[2] === "jalur") sukses.add(u);
    }
  }
  for (const u of gagal) if (!sukses.has(u)) tambah(u, "log", { gagal_di_aplikasi: true });
  console.log("neon log baca_laman:", G.length, "baris; gagal tanpa sukses:", [...gagal].filter((u) => !sukses.has(u)).length);
}

// 5. Daftar kurasi laman resmi kunci untuk penilaian ide fintech lending.
const fKurasi = path.join(__dirname, "kurasi.json");
if (fs.existsSync(fKurasi)) {
  const K = baca(fKurasi);
  for (const k of K) tambah(typeof k === "string" ? k : k.alamat, "kurasi", typeof k === "string" ? {} : k);
  console.log("kurasi:", K.length);
}

// Laman perlu diunduh bila tidak ada simpanan verbatim (HTTP atau peramban) dengan sedikitnya 80 kata,
// atau bila judulnya belum diketahui.
const daftarUnduh = [];
for (const k of kandidat.values()) {
  const verbatim = k.simpanan.filter((s) => s.jalur !== "url_context" && hitungKata(s.teks) >= MIN_KATA);
  k.perlu_unduh = verbatim.length === 0;
  k.perlu_judul = !k.judul;
  if (k.perlu_unduh || k.perlu_judul) daftarUnduh.push(k.alamat);
}

fs.writeFileSync(path.join(kerja, "kandidat.json"), JSON.stringify([...kandidat.values()]));
fs.writeFileSync(path.join(kerja, "nonresmi.json"), JSON.stringify([...nonResmi.values()]));
fs.writeFileSync(path.join(kerja, "daftar-unduh.json"), JSON.stringify(daftarUnduh, null, 0));
const perHost = {};
for (const k of kandidat.values()) { const h = hostDari(k.alamat).replace(/^www\./, ""); perHost[h] = (perHost[h] || 0) + 1; }
console.log("kandidat resmi:", kandidat.size, "| perlu unduh:", [...kandidat.values()].filter((k) => k.perlu_unduh).length,
  "| perlu judul saja:", [...kandidat.values()].filter((k) => !k.perlu_unduh && k.perlu_judul).length, "| non-resmi:", nonResmi.size);
console.log("host terbanyak:", Object.entries(perHost).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([h, n]) => h + " " + n).join(", "));
