// Ekstraksi teks utama, sama dengan aplikasi FeasiFlow AI (lib/agents-ts/search.ts: extractMainText dan tabelBps),
// ditambah pembaca judul HTML, teks PDF (unpdf), dan teks lembar kerja XLSX (tanpa pustaka luar).
const path = require("node:path");
const zlib = require("node:zlib");
const { pathToFileURL } = require("node:url");

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&middot;/g, "·")
    .replace(/&rarr;/g, "→")
    .replace(/&ndash;|&mdash;/g, "-")
    .replace(/&#(\d{1,6});/g, (_, d) => { const n = Number(d); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " "; })
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, x) => { const n = parseInt(x, 16); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " "; });
}

function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function extractMain(html) {
  let h = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<header[\s\S]*?<\/header>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<aside[\s\S]*?<\/aside>/gi, " ")
    .replace(/<(select|textarea|button)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(form|input)\b[^>]*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const prefer = h.match(/<article[\s\S]*?<\/article>/i) || h.match(/<main[\s\S]*?<\/main>/i);
  if (prefer && stripTags(prefer[0]).length > 400) h = prefer[0];
  h = h.replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (_m, isi) => {
    const sel = [];
    const reSel = /<(td|th)[^>]*>([\s\S]*?)<\/\1>/gi;
    let x;
    while ((x = reSel.exec(isi)) !== null) { const t = stripTags(x[2]); if (t) sel.push(t); }
    return sel.length ? `<p>${sel.join(" | ")}</p>` : " ";
  });
  const blocks = [];
  const re = /<(p|li|td|th|h[1-4])[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(h)) !== null) {
    const t = stripTags(m[2]);
    if (t.length > 25) blocks.push(t);
  }
  const joined = blocks.join("\n");
  return joined.length > 200 ? joined : stripTags(h);
}

function nilaiJson(teks, kunci, buka) {
  const tanda = `"${kunci}":${buka}`;
  const awal = teks.indexOf(tanda);
  if (awal < 0) return undefined;
  const tutup = buka === "[" ? "]" : "}";
  let i = awal + tanda.length - 1, dalam = 0, str = false;
  for (; i < teks.length; i++) {
    const c = teks[i];
    if (str) { if (c === "\\") i++; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === buka) dalam++;
    else if (c === tutup && --dalam === 0) break;
  }
  try { return JSON.parse(teks.slice(awal + tanda.length - 1, i + 1)); } catch { return undefined; }
}

/** Tabel dinamis BPS (muatan RSC self.__next_f.push) ditulis ulang sebagai baris "wilayah | rincian | tahun | nilai". */
function tabelBps(html) {
  if (!html.includes("datacontent")) return "";
  let rsc = "";
  const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
  let m;
  while ((m = re.exec(html)) !== null) { try { rsc += JSON.parse(`"${m[1]}"`); } catch { /* potongan rusak dilewati */ } }
  const sumber = rsc.includes('"datacontent":{') ? rsc : html;
  const isi = nilaiJson(sumber, "datacontent", "{");
  const vari = nilaiJson(sumber, "var", "[");
  const vervar = nilaiJson(sumber, "vervar", "[");
  if (!isi || !vari || !vari.length || !vervar || !vervar.length) return "";
  const tv = nilaiJson(sumber, "turvar", "[");
  const turvar = tv && tv.length ? tv : [{ val: 0, label: "" }];
  const tahun = nilaiJson(sumber, "tahun", "[") || [];
  const tt = nilaiJson(sumber, "turtahun", "[");
  const turtahun = tt && tt.length ? tt : [{ val: 0, label: "" }];
  const baris = [];
  for (const x of vari) {
    const catatan = x.note ? stripTags(x.note).slice(0, 300) : "";
    baris.push(`Tabel BPS: ${x.label}${x.unit ? ` (satuan: ${x.unit})` : ""}.${catatan ? " " + catatan : ""}`);
    for (const v of vervar) for (const t of turvar) for (const y of tahun) for (const z of turtahun) {
      const n = isi[`${v.val}${x.val}${t.val}${y.val}${z.val}`];
      if (n === undefined || n === null || n === "") continue;
      const rinci = t.label && !/^tidak ada$/i.test(t.label) ? ` | ${t.label}` : "";
      const per = z.label && !/^tahun(an)?$/i.test(z.label) ? ` ${z.label}` : "";
      baris.push(`${v.label}${rinci} | ${y.label}${per} | ${n}`);
      if (baris.length >= 800) return baris.join("\n");
    }
  }
  return baris.length > 1 ? baris.join("\n") : "";
}

/** Teks utama laman HTML. Tabel dinamis BPS, bila ada, ditaruh di depan. */
function extractMainText(html) {
  const tabel = tabelBps(html);
  const teks = extractMain(html);
  return tabel ? tabel + "\n" + teks : teks;
}

/** Judul laman: og:title, lalu <title>, lalu <h1>. */
function judulHtml(html) {
  const og = /<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']/i.exec(html)
    || /<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:title["']/i.exec(html);
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  for (const c of [t && t[1], og && og[1], h1 && h1[1]]) {
    const s = c ? stripTags(c) : "";
    if (s && s.length > 2) return s.slice(0, 300);
  }
  return "";
}

let unpdf = null;
/** Teks PDF per halaman (unpdf, pustaka yang sama dengan aplikasi). */
async function teksPdf(buf) {
  if (!unpdf) {
    const dasar = process.env.NODE_MODULES_FEASIFLOW;
    unpdf = await import(dasar ? pathToFileURL(path.join(dasar, "unpdf", "dist", "index.mjs")).href : "unpdf");
  }
  const dok = await unpdf.getDocumentProxy(new Uint8Array(buf));
  let judul = "";
  try {
    const meta = await dok.getMetadata();
    judul = (meta && meta.info && meta.info.Title) ? String(meta.info.Title).trim() : "";
  } catch { /* tanpa metadata */ }
  const { text, totalPages } = await unpdf.extractText(dok, { mergePages: false });
  const halaman = Array.isArray(text) ? text : [String(text)];
  const teks = halaman.map((t) => t.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
  return { teks, judul, halaman: totalPages };
}

/** Membaca isi berkas ZIP (XLSX) dari direktori pusatnya. */
function bacaZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("bukan berkas zip");
  const jumlah = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const isi = new Map();
  for (let n = 0; n < jumlah; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const metode = buf.readUInt16LE(p + 10);
    const ukuranTekan = buf.readUInt32LE(p + 20);
    const panjangNama = buf.readUInt16LE(p + 28);
    const panjangEkstra = buf.readUInt16LE(p + 30);
    const panjangKomentar = buf.readUInt16LE(p + 32);
    const offsetLokal = buf.readUInt32LE(p + 42);
    const nama = buf.slice(p + 46, p + 46 + panjangNama).toString("utf8");
    const lokalNama = buf.readUInt16LE(offsetLokal + 26);
    const lokalEkstra = buf.readUInt16LE(offsetLokal + 28);
    const awal = offsetLokal + 30 + lokalNama + lokalEkstra;
    const data = buf.slice(awal, awal + ukuranTekan);
    isi.set(nama, () => (metode === 0 ? data : zlib.inflateRawSync(data)));
    p += 46 + panjangNama + panjangEkstra + panjangKomentar;
  }
  return isi;
}

function teksXml(s) {
  return decodeEntities(s.replace(/<[^>]*>/g, ""));
}

/** Nomor gaya sel (cellXfs) yang berformat tanggal, dari xl/styles.xml. */
function gayaTanggal(styles) {
  const kustom = new Map();
  const reF = /<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g;
  let m;
  while ((m = reF.exec(styles)) !== null) kustom.set(Number(m[1]), decodeEntities(m[2]));
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles);
  const hasil = new Set();
  if (!xfs) return hasil;
  const reX = /<xf\b([^>]*)\/?>/g;
  let i = 0;
  while ((m = reX.exec(xfs[1])) !== null) {
    const id = /numFmtId="(\d+)"/.exec(m[1]);
    const n = id ? Number(id[1]) : 0;
    const kode = (kustom.get(n) || "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
    if ((n >= 14 && n <= 22) || (n >= 45 && n <= 47) || /[dy]|m{3,}/i.test(kode)) hasil.add(i);
    i++;
  }
  return hasil;
}

/** Nomor seri tanggal Excel menjadi TTTT-BB-HH. */
function tanggalExcel(seri) {
  const d = new Date(Math.round((seri - 25569) * 86400000));
  return isNaN(d.getTime()) ? String(seri) : d.toISOString().slice(0, 10);
}

/** Angka desimal panjang dibulatkan agar terbaca: 4 desimal untuk |n| >= 1, 6 angka bermakna untuk |n| < 1. */
function angkaRapi(s) {
  const n = Number(s);
  if (!isFinite(n) || Number.isInteger(n)) return s;
  return String(Math.abs(n) >= 1 ? Math.round(n * 1e4) / 1e4 : Number(n.toPrecision(6)));
}

/**
 * Teks lembar kerja XLSX: tiap lembar diawali "[Lembar: nama]", tiap baris menjadi "sel | sel | sel".
 * Sel bergaya tanggal ditulis TTTT-BB-HH; desimal panjang dibulatkan. Mengembalikan teks per lembar.
 */
function teksXlsx(buf) {
  const zip = bacaZip(buf);
  const ambil = (n) => (zip.has(n) ? zip.get(n)().toString("utf8") : "");
  const tanggal = gayaTanggal(ambil("xl/styles.xml"));
  const shared = [];
  const ss = ambil("xl/sharedStrings.xml");
  const reSi = /<si>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = reSi.exec(ss)) !== null) {
    const bagian = [];
    const reT = /<t[^>]*>([\s\S]*?)<\/t>/g;
    let t;
    while ((t = reT.exec(m[1])) !== null) bagian.push(teksXml(t[1]));
    shared.push(bagian.join(""));
  }
  const wb = ambil("xl/workbook.xml");
  const rel = ambil("xl/_rels/workbook.xml.rels");
  const target = new Map();
  const reRel = /<Relationship\b([^>]*)\/?>/g;
  while ((m = reRel.exec(rel)) !== null) {
    const id = /Id="([^"]+)"/.exec(m[1]);
    const tg = /Target="([^"]+)"/.exec(m[1]);
    if (id && tg) target.set(id[1], tg[1].replace(/^\/?xl\//, "").replace(/^\//, ""));
  }
  const lembar = [];
  const reSheet = /<sheet\b([^>]*)\/?>/g;
  while ((m = reSheet.exec(wb)) !== null) {
    const nama = /name="([^"]*)"/.exec(m[1]);
    const rid = /r:id="([^"]+)"/.exec(m[1]);
    if (nama && rid && target.has(rid[1])) lembar.push({ nama: decodeEntities(nama[1]), berkas: "xl/" + target.get(rid[1]) });
  }
  const perLembar = [];
  for (const l of lembar) {
    const xml = ambil(l.berkas);
    if (!xml) continue;
    const baris = [`[Lembar: ${l.nama.trim()}]`];
    const reRow = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let r;
    while ((r = reRow.exec(xml)) !== null) {
      const sel = [];
      const reC = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let c;
      while ((c = reC.exec(r[1])) !== null) {
        const atr = c[1] || "";
        const dalam = c[2] || "";
        const jenis = /\bt="([^"]+)"/.exec(atr);
        const gaya = /\bs="(\d+)"/.exec(atr);
        let nilai = "";
        if (jenis && jenis[1] === "s") {
          const v = /<v>([\s\S]*?)<\/v>/.exec(dalam);
          nilai = v ? shared[Number(v[1])] || "" : "";
        } else if (jenis && jenis[1] === "inlineStr") {
          nilai = teksXml(dalam);
        } else {
          const v = /<v>([\s\S]*?)<\/v>/.exec(dalam);
          nilai = v ? teksXml(v[1]) : "";
          if (nilai && (!jenis || jenis[1] === "n")) {
            const n = Number(nilai);
            nilai = gaya && tanggal.has(Number(gaya[1])) && n > 20000 && n < 80000 ? tanggalExcel(n) : angkaRapi(nilai);
          }
        }
        nilai = nilai.replace(/\s+/g, " ").trim();
        if (nilai) sel.push(nilai);
      }
      if (sel.length) baris.push(sel.join(" | "));
    }
    perLembar.push({ nama: l.nama.trim(), teks: baris.join("\n") });
  }
  return { teks: perLembar.map((l) => l.teks).join("\n"), lembar: perLembar.map((l) => l.nama), perLembar };
}

/**
 * Memilih lembar XLSX sampai batas karakter: lembar Tabel 9 dan Tabel 6 Statistik LPBBTI (dipakai aplikasi) lebih dulu,
 * lalu sampul, lalu tabel menurut lokasi, lalu sisanya. Lembar terpilih ditulis menurut urutan aslinya di buku kerja.
 */
function pilihLembar(perLembar, batas) {
  const skor = (l) => {
    const awal = l.teks.slice(0, 400);
    if (/Tabel 9\b/i.test(awal)) return 0;
    if (/Tabel 6\b/i.test(awal)) return 1;
    if (/cover|sampul/i.test(l.nama)) return 2;
    if (/Lokasi|Location|Provinsi|Province/i.test(awal)) return 3;
    return 4;
  };
  const urut = perLembar.map((l, i) => ({ ...l, i, s: skor(l) })).sort((a, b) => a.s - b.s || a.i - b.i);
  const dipilih = [];
  let panjang = 0;
  for (const l of urut) {
    if (panjang + l.teks.length + 1 > batas) continue;
    dipilih.push(l);
    panjang += l.teks.length + 1;
  }
  dipilih.sort((a, b) => a.i - b.i);
  const nama = new Set(dipilih.map((l) => l.nama));
  return {
    teks: dipilih.map((l) => l.teks).join("\n"),
    dimuat: dipilih.map((l) => l.nama),
    tidak_dimuat: perLembar.filter((l) => !nama.has(l.nama)).map((l) => l.nama),
  };
}

const hitungKata = (t) => (t || "").split(/\s+/).filter(Boolean).length;

module.exports = { extractMainText, judulHtml, teksPdf, teksXlsx, pilihLembar, stripTags, decodeEntities, hitungKata };
