// Mengunduh laman resmi dari komputer ini: HTTP biasa dengan User-Agent peramban, lalu Chrome lokal lewat
// playwright-core bila teks HTTP kurang dari 80 kata, lalu (opsional, hemat) Cloudflare Worker.
// Pemakaian: node skrip/unduh.cjs <daftar.json> <folder-hasil> [--tanpa-peramban] [--worker <maks>] [--ulang]
// daftar.json: larik alamat (string) atau objek { alamat }.
// Kunci Worker dibaca dari berkas yang ditunjuk FEASIFLOW_KUNCI_CF dan tidak pernah ditampilkan.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { extractMainText, judulHtml, teksPdf, teksXlsx, hitungKata } = require("./ekstrak.cjs");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const KEPALA = {
  "User-Agent": UA,
  "Accept-Language": "id-ID,id;q=0.9,en;q=0.8",
  Accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8",
};
const MIN_KATA = 80;
const MAKS_BYTE = 30 * 1024 * 1024;

const args = process.argv.slice(2);
const [berkasDaftar, folderHasil] = args;
const tanpaPeramban = args.includes("--tanpa-peramban");
const ulang = args.includes("--ulang");
const iw = args.indexOf("--worker");
const maksWorker = iw >= 0 ? Number(args[iw + 1] || 0) : 0;
const folderMentah = path.join(folderHasil, "..", "mentah");
fs.mkdirSync(folderHasil, { recursive: true });
fs.mkdirSync(folderMentah, { recursive: true });

const kunci = (alamat) => crypto.createHash("sha256").update(alamat.trim(), "utf8").digest("hex").slice(0, 20);
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));
const host = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ""; } };

function bacaCache(alamat) {
  const f = path.join(folderHasil, kunci(alamat) + ".json");
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
}
function tulisCache(h) {
  fs.writeFileSync(path.join(folderHasil, kunci(h.alamat) + ".json"), JSON.stringify(h));
}
const cukup = (h) => h && h.kata >= MIN_KATA;

/** Mengubah bytes jawaban menjadi teks menurut jenis isinya. */
async function uraiIsi(alamat, jenis, buf) {
  const j = (jenis || "").toLowerCase();
  const kepala = buf.slice(0, 5).toString("latin1");
  if (j.includes("pdf") || kepala.startsWith("%PDF")) {
    const p = await teksPdf(buf);
    return { teks: p.teks, judul: p.judul, format: "pdf", halaman: p.halaman };
  }
  if (j.includes("spreadsheetml") || (/\.xlsx($|\?)/i.test(alamat) && kepala.startsWith("PK"))) {
    const x = teksXlsx(buf);
    return { teks: x.teks, judul: "", format: "xlsx", lembar: x.lembar };
  }
  if (j && !j.includes("html") && !j.includes("text") && !j.includes("xml")) return { teks: "", judul: "", format: j.split(";")[0] };
  const html = buf.toString("utf8");
  return { teks: extractMainText(html), judul: judulHtml(html), format: "html", html };
}

function simpanMentah(alamat, format, data) {
  const ext = format === "pdf" ? ".pdf" : format === "xlsx" ? ".xlsx" : ".html";
  try { fs.writeFileSync(path.join(folderMentah, kunci(alamat) + ext), data); } catch { /* abaikan */ }
}

async function lewatHttp(alamat) {
  const mulai = Date.now();
  try {
    const res = await fetch(alamat, { headers: KEPALA, redirect: "follow", signal: AbortSignal.timeout(45000) });
    const jenis = res.headers.get("content-type") || "";
    const ab = await res.arrayBuffer();
    if (ab.byteLength > MAKS_BYTE) return { jalur: "http", status: res.status, kata: 0, galat: "berkas terlalu besar" };
    const buf = Buffer.from(ab);
    if (!res.ok) return { jalur: "http", status: res.status, kata: 0, galat: "HTTP " + res.status, ms: Date.now() - mulai };
    const u = await uraiIsi(alamat, jenis, buf);
    simpanMentah(alamat, u.format, u.html !== undefined ? u.html : buf);
    return {
      jalur: "http", status: res.status, jenis: jenis.split(";")[0], format: u.format, akhir: res.url,
      teks: u.teks, judul: u.judul, kata: hitungKata(u.teks), ms: Date.now() - mulai,
      ...(u.halaman ? { halaman: u.halaman } : {}), ...(u.lembar ? { lembar: u.lembar } : {}),
    };
  } catch (e) {
    const sebab = e && e.cause && (e.cause.code || e.cause.message) ? " (" + (e.cause.code || e.cause.message) + ")" : "";
    return { jalur: "http", kata: 0, galat: String(e && e.message ? e.message : e).slice(0, 160) + sebab, ms: Date.now() - mulai };
  }
}

let peramban = null;
let konteks = null;
async function bukaPeramban() {
  if (konteks) return konteks;
  const dasar = process.env.NODE_MODULES_FEASIFLOW;
  const { chromium } = require(dasar ? path.join(dasar, "playwright-core") : "playwright-core");
  peramban = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-blink-features=AutomationControlled"] });
  konteks = await peramban.newContext({ userAgent: UA, locale: "id-ID", acceptDownloads: false, ignoreHTTPSErrors: false });
  return konteks;
}

async function lewatPeramban(alamat) {
  const mulai = Date.now();
  const ctx = await bukaPeramban();
  const hal = await ctx.newPage();
  try {
    let jawab = null;
    try {
      jawab = await hal.goto(alamat, { waitUntil: "domcontentloaded", timeout: 60000 });
    } catch (e) {
      // Berkas (PDF, XLSX) memicu unduhan, bukan laman: diambil lewat jaringan peramban yang sama.
      if (/download/i.test(String(e))) {
        const r = await ctx.request.get(alamat, { timeout: 60000 });
        const buf = Buffer.from(await r.body());
        if (!r.ok()) return { jalur: "playwright-lokal", status: r.status(), kata: 0, galat: "HTTP " + r.status() };
        const u = await uraiIsi(alamat, r.headers()["content-type"] || "", buf);
        simpanMentah(alamat, u.format, buf);
        return { jalur: "playwright-lokal", status: r.status(), format: u.format, teks: u.teks, judul: u.judul, kata: hitungKata(u.teks), ms: Date.now() - mulai, ...(u.halaman ? { halaman: u.halaman } : {}) };
      }
      throw e;
    }
    const jenis = jawab ? (jawab.headers()["content-type"] || "") : "";
    if (/pdf|spreadsheetml/i.test(jenis)) {
      const buf = Buffer.from(await jawab.body());
      const u = await uraiIsi(alamat, jenis, buf);
      simpanMentah(alamat, u.format, buf);
      return { jalur: "playwright-lokal", status: jawab.status(), format: u.format, teks: u.teks, judul: u.judul, kata: hitungKata(u.teks), ms: Date.now() - mulai };
    }
    try { await hal.waitForLoadState("networkidle", { timeout: 10000 }); } catch { /* lanjut */ }
    let html = await hal.content();
    let teks = extractMainText(html);
    for (let i = 0; i < 2 && hitungKata(teks) < MIN_KATA; i++) {
      await hal.waitForTimeout(4000);
      html = await hal.content();
      teks = extractMainText(html);
    }
    simpanMentah(alamat, "html", html);
    const status = jawab ? jawab.status() : 0;
    const judul = (await hal.title().catch(() => "")) || judulHtml(html);
    return { jalur: "playwright-lokal", status, format: "html", akhir: hal.url(), teks, judul: judul.trim().slice(0, 300), kata: hitungKata(teks), ms: Date.now() - mulai, ...(status >= 400 ? { galat: "HTTP " + status } : {}) };
  } catch (e) {
    return { jalur: "playwright-lokal", kata: 0, galat: String(e && e.message ? e.message : e).split("\n")[0].slice(0, 160), ms: Date.now() - mulai };
  } finally {
    await hal.close().catch(() => {});
  }
}

let kunciCf = null;
async function lewatWorker(alamat) {
  const mulai = Date.now();
  try {
    if (kunciCf === null) kunciCf = fs.readFileSync(process.env.FEASIFLOW_KUNCI_CF, "utf8").trim();
    const res = await fetch(process.env.FEASIFLOW_WORKER_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-kunci": kunciCf },
      body: JSON.stringify({ url: alamat }),
      signal: AbortSignal.timeout(90000),
    });
    const jenis = res.headers.get("content-type") || "";
    const isi = await res.text();
    if (!res.ok) return { jalur: "cloudflare", status: res.status, kata: 0, galat: "Worker HTTP " + res.status + ": " + isi.slice(0, 120) };
    let html = isi, judul = "";
    if (jenis.includes("json")) {
      const j = JSON.parse(isi);
      html = j.html || j.konten || j.content || j.isi || "";
      judul = j.judul || j.title || "";
      const teksLangsung = j.teks || j.text || "";
      if (!html && teksLangsung) return { jalur: "cloudflare", status: res.status, format: "teks", teks: teksLangsung, judul, kata: hitungKata(teksLangsung), ms: Date.now() - mulai };
      if (j.galat || j.error) return { jalur: "cloudflare", status: res.status, kata: 0, galat: String(j.galat || j.error).slice(0, 160) };
    }
    const teks = extractMainText(html);
    simpanMentah(alamat, "html", html);
    return { jalur: "cloudflare", status: res.status, format: "html", teks, judul: judul || judulHtml(html), kata: hitungKata(teks), ms: Date.now() - mulai };
  } catch (e) {
    return { jalur: "cloudflare", kata: 0, galat: String(e && e.message ? e.message : e).slice(0, 160), ms: Date.now() - mulai };
  }
}

/** Kolam kerja dengan batas serentak keseluruhan dan per host. */
async function kolam(daftar, serentak, perHost, kerja) {
  const aktifHost = new Map();
  let i = 0, aktif = 0, selesai = 0;
  return new Promise((beres) => {
    const lanjut = () => {
      if (selesai === daftar.length) return beres();
      while (aktif < serentak) {
        const idx = daftar.findIndex((u, k) => k >= i && u && (aktifHost.get(host(u)) || 0) < perHost);
        if (idx < 0) break;
        const u = daftar[idx];
        daftar[idx] = daftar[i];
        daftar[i] = u;
        i++;
        aktif++;
        aktifHost.set(host(u), (aktifHost.get(host(u)) || 0) + 1);
        kerja(u).catch((e) => console.error("galat kerja", String(e).slice(0, 120))).finally(() => {
          aktif--; selesai++;
          aktifHost.set(host(u), aktifHost.get(host(u)) - 1);
          lanjut();
        });
      }
    };
    if (!daftar.length) return beres();
    lanjut();
  });
}

function catat(alamat, hasil, sebelumnya) {
  const percobaan = [...((sebelumnya && sebelumnya.percobaan) || []), { jalur: hasil.jalur, waktu: new Date().toISOString(), status: hasil.status || 0, kata: hasil.kata || 0, ...(hasil.galat ? { galat: hasil.galat } : {}) }];
  const baik = hasil.kata >= MIN_KATA || !cukup(sebelumnya) && hasil.kata > ((sebelumnya && sebelumnya.kata) || 0);
  const pakai = baik ? hasil : sebelumnya || hasil;
  const rekam = {
    alamat,
    judul: pakai.judul || (sebelumnya && sebelumnya.judul) || "",
    teks: pakai.teks || "",
    kata: pakai.kata || 0,
    jalur: pakai.jalur,
    diambil: baik ? new Date().toISOString() : (sebelumnya && sebelumnya.diambil) || new Date().toISOString(),
    status: pakai.status || 0,
    format: pakai.format || "",
    ...(pakai.akhir && pakai.akhir !== alamat ? { akhir: pakai.akhir } : {}),
    ...(pakai.halaman ? { halaman: pakai.halaman } : {}),
    ...(pakai.lembar ? { lembar: pakai.lembar } : {}),
    percobaan,
  };
  tulisCache(rekam);
  return rekam;
}

(async () => {
  const daftar = Array.from(new Set(JSON.parse(fs.readFileSync(berkasDaftar, "utf8")).map((x) => (typeof x === "string" ? x : x.alamat).trim())));
  console.log("alamat:", daftar.length);
  // Tahap 1: HTTP.
  const tahap1 = daftar.filter((u) => ulang || !cukup(bacaCache(u)) && !((bacaCache(u) || {}).percobaan || []).some((p) => p.jalur === "http"));
  console.log("tahap HTTP:", tahap1.length);
  let n = 0;
  await kolam([...tahap1], 6, 2, async (u) => {
    const h = await lewatHttp(u);
    const r = catat(u, h, bacaCache(u));
    n++;
    if (n % 20 === 0 || h.kata < MIN_KATA) console.log(`[http ${n}/${tahap1.length}] ${h.kata} kata ${h.galat ? "(" + h.galat + ")" : ""} ${u.slice(0, 110)}`);
    return r;
  });
  // Tahap 2: Chrome lokal.
  if (!tanpaPeramban) {
    const tahap2 = daftar.filter((u) => !cukup(bacaCache(u)) && !((bacaCache(u) || {}).percobaan || []).some((p) => p.jalur === "playwright-lokal" && !ulang));
    console.log("tahap peramban lokal:", tahap2.length);
    n = 0;
    await kolam([...tahap2], 3, 1, async (u) => {
      const h = await lewatPeramban(u);
      catat(u, h, bacaCache(u));
      n++;
      console.log(`[peramban ${n}/${tahap2.length}] ${h.kata} kata ${h.galat ? "(" + h.galat + ")" : ""} ${u.slice(0, 110)}`);
    });
    if (peramban) await peramban.close().catch(() => {});
  }
  // Tahap 3: Cloudflare Worker, satu per satu dengan jeda, hanya untuk yang masih gagal.
  if (maksWorker > 0 && process.env.FEASIFLOW_WORKER_URL && process.env.FEASIFLOW_KUNCI_CF) {
    const tahap3 = daftar.filter((u) => !cukup(bacaCache(u)) && !((bacaCache(u) || {}).percobaan || []).some((p) => p.jalur === "cloudflare")).slice(0, maksWorker);
    console.log("tahap Worker:", tahap3.length);
    for (const u of tahap3) {
      const h = await lewatWorker(u);
      catat(u, h, bacaCache(u));
      console.log(`[worker] ${h.kata} kata ${h.galat ? "(" + h.galat + ")" : ""} ${u.slice(0, 110)}`);
      await tidur(15000);
    }
  }
  const semua = daftar.map((u) => bacaCache(u));
  const baik = semua.filter(cukup).length;
  console.log(`selesai: ${baik} dari ${daftar.length} alamat terbaca (>= ${MIN_KATA} kata)`);
})();
