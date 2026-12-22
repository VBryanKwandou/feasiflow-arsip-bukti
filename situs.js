// Arsip Bukti FeasiFlow AI: pencarian indeks, pembuka menurut alamat, dan tampilan satu laman arsip.
// Semua isi arsip disisipkan sebagai teks (textContent), tidak pernah sebagai HTML.
"use strict";

const JALUR = {
  http: "Unduhan HTTP langsung dari komputer pengarsip (alamat IP rumah)",
  "playwright-lokal": "Dibuka dengan Chrome di komputer pengarsip lewat Playwright, untuk laman yang memerlukan JavaScript",
  cloudflare: "Dibuka lewat peramban di Cloudflare Worker",
  neon: "Simpanan laman aplikasi FeasiFlow AI (basis data Neon), teks yang dibaca agen saat analisis",
  beku: "Korpus laman beku uji ablasi skripsi (dibekukan 19 Desember 2026)",
};
const JALUR_ASAL = {
  http: "aslinya diunduh lewat HTTP",
  playwright: "aslinya dibuka dengan peramban Playwright",
  url_context: "aslinya salinan model Gemini lewat url_context, bukan unduhan langsung",
};
const TINGKAT = {
  1: "Tingkat 1, sumber resmi pemerintah atau regulator",
  2: "Tingkat 2, lembaga ilmiah atau internasional",
};

const angka = (n) => Number(n || 0).toLocaleString("id-ID");

function tanggal(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso || "";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(d) + " WIB";
}

async function sha256Hex(teks) {
  if (!window.crypto || !crypto.subtle) throw new Error("Peramban ini tidak menyediakan crypto.subtle");
  const hasil = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(teks));
  return Array.from(new Uint8Array(hasil)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const kunciDari = async (alamat) => (await sha256Hex(alamat.trim())).slice(0, 20);

function el(tag, teks, atribut) {
  const e = document.createElement(tag);
  if (teks !== undefined && teks !== null) e.textContent = teks;
  if (atribut) for (const [k, v] of Object.entries(atribut)) e.setAttribute(k, v);
  return e;
}

function tautanAman(alamat, teks) {
  const a = el("a", teks || alamat);
  if (/^https?:\/\//i.test(alamat)) {
    a.href = alamat;
    a.rel = "noopener noreferrer";
  }
  return a;
}

async function ambilJson(jalur) {
  const r = await fetch(jalur, { cache: "no-cache" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

// ── Beranda ────────────────────────────────────────────────────────────
async function beranda() {
  const info = document.getElementById("info-cari");
  const daftar = document.getElementById("hasil-cari");
  const kotak = document.getElementById("kotak-cari");
  let indeks = [];
  const perKunci = new Map();
  const perAlamat = new Map();

  try {
    indeks = await ambilJson("data/indeks.json");
    for (const x of indeks) { perKunci.set(x.kunci, x); perAlamat.set(x.alamat, x); }
    info.textContent = angka(indeks.length) + " laman resmi tersimpan. Ketik kata kunci untuk mencari.";
  } catch (e) {
    info.textContent = "Indeks gagal dimuat: " + e.message;
  }

  const cari = () => {
    const q = kotak.value.toLowerCase().trim();
    daftar.textContent = "";
    if (!q) {
      info.textContent = angka(indeks.length) + " laman resmi tersimpan. Ketik kata kunci untuk mencari.";
      return;
    }
    const kata = q.split(/\s+/).filter(Boolean);
    const cocok = indeks.filter((x) => {
      const t = (x.judul + " " + x.alamat).toLowerCase();
      return kata.every((k) => t.includes(k));
    });
    info.textContent = angka(cocok.length) + " laman cocok" + (cocok.length > 80 ? ", 80 pertama ditampilkan." : ".");
    for (const x of cocok.slice(0, 80)) {
      const li = el("li");
      li.appendChild(el("a", x.judul || x.alamat, { href: "laman.html?k=" + x.kunci }));
      li.appendChild(el("span", x.alamat, { class: "alamat" }));
      li.appendChild(el("span", "Diunduh " + tanggal(x.diambil) + ", " + angka(x.kata) + " kata, jalur " + x.jalur + (x.format && x.format !== "html" ? ", " + x.format.toUpperCase() : ""), { class: "alamat" }));
      daftar.appendChild(li);
    }
  };
  let jeda = null;
  kotak.addEventListener("input", () => { clearTimeout(jeda); jeda = setTimeout(cari, 150); });

  const formAlamat = document.getElementById("form-alamat");
  const infoAlamat = document.getElementById("info-alamat");
  formAlamat.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const alamat = document.getElementById("kotak-alamat").value.trim();
    if (!alamat) return;
    infoAlamat.textContent = "";
    try {
      const k = await kunciDari(alamat);
      if (perKunci.has(k)) { location.href = "laman.html?k=" + k; return; }
      // Alamat serupa: garis miring akhir, www, atau http/https berbeda.
      const varian = new Set();
      const tanpaMiring = alamat.replace(/\/+$/, "");
      varian.add(tanpaMiring); varian.add(tanpaMiring + "/");
      for (const v of Array.from(varian)) {
        varian.add(v.replace("://www.", "://"));
        if (!v.includes("://www.")) varian.add(v.replace("://", "://www."));
      }
      for (const v of Array.from(varian)) { varian.add(v.replace(/^http:/, "https:")); varian.add(v.replace(/^https:/, "http:")); }
      const mirip = Array.from(varian).filter((v) => v !== alamat && perAlamat.has(v)).map((v) => perAlamat.get(v));
      infoAlamat.appendChild(document.createTextNode("Alamat ini belum ada di arsip (kunci " + k + "). "));
      if (mirip.length) {
        infoAlamat.appendChild(document.createTextNode("Alamat serupa yang tersimpan: "));
        infoAlamat.appendChild(el("a", mirip[0].alamat, { href: "laman.html?k=" + mirip[0].kunci }));
      }
    } catch (e) {
      infoAlamat.textContent = "Kunci tidak dapat dihitung: " + e.message;
    }
  });

  try {
    const r = await ambilJson("data/ringkasan.json");
    const tb = document.querySelector("#tabel-sumber tbody");
    for (const b of r.berkas) {
      const tr = el("tr");
      tr.appendChild(el("td", b.sumber));
      const td = el("td");
      const berkas = b.berkas.split(" dan ").map((s) => s.trim());
      berkas.forEach((f, i) => {
        if (i) td.appendChild(document.createTextNode(" dan "));
        td.appendChild(f.endsWith("/") ? el("span", f, { class: "mono" }) : el("a", f, { href: f, class: "mono" }));
      });
      tr.appendChild(td);
      tr.appendChild(el("td", angka(b.rekaman), { class: "angka" }));
      tr.appendChild(el("td", b.satuan));
      tb.appendChild(tr);
    }
    const tf = document.querySelector("#tabel-sumber tfoot");
    const trTotal = el("tr");
    trTotal.appendChild(el("td", "Jumlah seluruh rekaman"));
    trTotal.appendChild(el("td", ""));
    trTotal.appendChild(el("td", angka(r.total_rekaman), { class: "angka" }));
    trTotal.appendChild(el("td", ""));
    tf.appendChild(trTotal);
    document.getElementById("info-ringkasan").textContent = "Disusun " + tanggal(r.dibuat) + ". " + angka(r.laman.belum_terarsip) + " alamat resmi lain belum dapat diunduh dan dicatat di data/gagal.json.";
    const tj = document.querySelector("#tabel-jalur tbody");
    for (const [j, n] of Object.entries(r.laman.per_jalur).sort((a, b) => b[1] - a[1])) {
      const tr = el("tr");
      tr.appendChild(el("td", j, { class: "mono" }));
      tr.appendChild(el("td", JALUR[j] || ""));
      tr.appendChild(el("td", angka(n), { class: "angka" }));
      tj.appendChild(tr);
    }
    document.getElementById("kaki-waktu").textContent = "Arsip Bukti FeasiFlow AI, disusun " + tanggal(r.dibuat) + ".";
  } catch (e) {
    document.getElementById("info-ringkasan").textContent = "Ringkasan gagal dimuat: " + e.message;
  }
}

// ── Satu laman arsip ───────────────────────────────────────────────────
async function laman() {
  const pesan = document.getElementById("pesan");
  const tampilPesan = (t) => { pesan.hidden = false; pesan.textContent = t; };
  const q = new URLSearchParams(location.search);
  let k = (q.get("k") || "").toLowerCase().trim();
  try {
    if (!k && q.get("u")) k = await kunciDari(q.get("u"));
  } catch (e) {
    tampilPesan("Kunci tidak dapat dihitung: " + e.message);
    return;
  }
  if (!/^[0-9a-f]{20}$/.test(k)) {
    document.getElementById("judul").textContent = "Laman arsip tidak ditemukan";
    tampilPesan("Alamat halaman ini harus memuat ?k= diikuti 20 karakter kunci arsip, atau ?u= diikuti alamat asli.");
    return;
  }
  let d;
  try {
    d = await ambilJson("data/laman/" + k + ".json");
  } catch (e) {
    document.getElementById("judul").textContent = "Laman arsip tidak ditemukan";
    tampilPesan("Tidak ada laman arsip dengan kunci " + k + " (" + e.message + ").");
    return;
  }
  document.title = d.judul + " - Arsip Bukti FeasiFlow AI";
  document.getElementById("judul").textContent = d.judul;
  document.getElementById("m-alamat").appendChild(tautanAman(d.alamat));
  document.getElementById("m-diambil").textContent = tanggal(d.diambil) + " (" + d.diambil + ")";
  document.getElementById("m-jalur").textContent = d.jalur + ": " + (JALUR[d.jalur] || "") + (d.jalur_asal ? "; " + (JALUR_ASAL[d.jalur_asal] || d.jalur_asal) : "") + ".";
  document.getElementById("m-tingkat").textContent = TINGKAT[d.tingkat] || String(d.tingkat);
  document.getElementById("m-kata").textContent = angka(d.kata) + (d.format && d.format !== "html" ? " (" + d.format.toUpperCase() + (d.halaman_pdf ? ", " + d.halaman_pdf + " halaman" : "") + ")" : "");
  document.getElementById("m-hash").textContent = d.sha256_teks;
  const cek = document.getElementById("m-cek");
  try {
    const h = await sha256Hex(d.teks);
    cek.textContent = h === d.sha256_teks
      ? "Cocok: hash teks dihitung ulang di peramban ini dan hasilnya sama."
      : "Tidak cocok: hash yang dihitung ulang adalah " + h + ".";
  } catch (e) {
    cek.textContent = "Hash tidak dapat dihitung ulang di peramban ini: " + e.message;
  }
  if (d.sha256_berkas) {
    document.getElementById("t-berkas").hidden = false;
    const dd = document.getElementById("m-berkas");
    dd.hidden = false;
    dd.appendChild(el("span", d.sha256_berkas, { class: "mono" }));
    dd.appendChild(document.createTextNode(" (" + angka(d.ukuran_berkas) + " byte)"));
  }
  const catatan = [];
  if (d.catatan) catatan.push(d.catatan);
  if (d.lembar_dimuat) catatan.push("Lembar yang dimuat: " + d.lembar_dimuat.join(", ") + (d.lembar_tidak_dimuat ? ". Tidak dimuat: " + d.lembar_tidak_dimuat.join(", ") : "") + ".");
  if (d.dipotong) catatan.push("Teks dipotong pada 60.000 karakter.");
  if (d.terbit) catatan.push("Tanggal terbit menurut laman: " + d.terbit + ".");
  if (catatan.length) {
    document.getElementById("t-catatan").hidden = false;
    const dd = document.getElementById("m-catatan");
    dd.hidden = false;
    dd.textContent = catatan.join(" ");
  }
  document.getElementById("m-json").appendChild(el("a", "data/laman/" + k + ".json", { href: "data/laman/" + k + ".json", class: "mono" }));
  document.getElementById("meta").hidden = false;
  document.getElementById("judul-teks").hidden = false;
  const t = document.getElementById("teks");
  t.hidden = false;
  t.textContent = d.teks;
}

if (document.body.dataset.halaman === "beranda") beranda();
else if (document.body.dataset.halaman === "laman") laman();
