// Menemukan tautan laman resmi dari laman daftar (misalnya daftar Statistik LPBBTI dan Direktori LPBBTI OJK).
// Laman daftar dibuka dengan Chrome lokal, lalu semua tautan yang cocok dengan pola dicatat bersama teks tautannya.
// Pemakaian: node skrip/temukan.cjs <rencana.json> <keluaran.json>
// rencana.json: [{ "laman": "<alamat daftar>", "pola": "<regex alamat atau teks tautan>", "halaman": <jumlah halaman daftar>,
//                  "ikuti": "<regex tautan yang dibuka lagi>", "dokumen": "<regex tautan dokumen di laman yang diikuti>" }]
// Halaman daftar berikutnya dibuka dengan mengeklik nomor halaman (pager ASP.NET/SharePoint OJK).
const fs = require("node:fs");
const path = require("node:path");

const [fRencana, fKeluar] = process.argv.slice(2);
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function tautanDi(hal) {
  return hal.$$eval("a[href]", (as) => as.map((a) => ({ alamat: a.href, teks: (a.innerText || a.textContent || "").replace(/\s+/g, " ").trim() })));
}

(async () => {
  const dasar = process.env.NODE_MODULES_FEASIFLOW;
  const { chromium } = require(dasar ? path.join(dasar, "playwright-core") : "playwright-core");
  const peramban = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-blink-features=AutomationControlled"] });
  const ctx = await peramban.newContext({ userAgent: UA, locale: "id-ID" });
  const hasil = [];
  for (const r of JSON.parse(fs.readFileSync(fRencana, "utf8"))) {
    const pola = new RegExp(r.pola, "i");
    const hal = await ctx.newPage();
    const cocokDaftar = [];
    try {
      await hal.goto(r.laman, { waitUntil: "domcontentloaded", timeout: 60000 });
      try { await hal.waitForLoadState("networkidle", { timeout: 10000 }); } catch { /* lanjut */ }
      for (let i = 1; i <= (r.halaman || 1); i++) {
        if (i > 1) {
          const nomor = hal.locator("a.pagingButton", { hasText: new RegExp("^\\s*" + i + "\\s*$") }).first();
          if (!(await nomor.count())) { console.log("  nomor halaman", i, "tidak ada"); break; }
          await Promise.all([hal.waitForNavigation({ timeout: 60000 }).catch(() => {}), nomor.click()]);
          try { await hal.waitForLoadState("networkidle", { timeout: 10000 }); } catch { /* lanjut */ }
        }
        let n = 0;
        for (const t of await tautanDi(hal)) {
          if (!/^https?:/.test(t.alamat) || (!pola.test(t.alamat) && !pola.test(t.teks))) continue;
          hasil.push({ dari: r.laman, alamat: t.alamat, teks: t.teks });
          cocokDaftar.push(t);
          n++;
        }
        console.log(r.laman.slice(0, 90), "halaman", i, ":", n, "tautan cocok");
      }
    } catch (e) {
      console.log("gagal", r.laman, String(e).split("\n")[0].slice(0, 120));
    } finally {
      await hal.close();
    }
    if (r.ikuti) {
      const ikuti = new RegExp(r.ikuti, "i");
      const dok = new RegExp(r.dokumen || "\\.(pdf|xlsx?)($|\\?)", "i");
      const sudah = new Set();
      for (const t of cocokDaftar) {
        if (!ikuti.test(t.alamat) || sudah.has(t.alamat)) continue;
        sudah.add(t.alamat);
        const h2 = await ctx.newPage();
        try {
          await h2.goto(t.alamat, { waitUntil: "domcontentloaded", timeout: 60000 });
          try { await h2.waitForLoadState("networkidle", { timeout: 8000 }); } catch { /* lanjut */ }
          let n = 0;
          for (const d of await tautanDi(h2)) {
            if (!/^https?:/.test(d.alamat) || !dok.test(d.alamat)) continue;
            hasil.push({ dari: t.alamat, alamat: d.alamat, teks: d.teks || t.teks, induk_teks: t.teks });
            n++;
          }
          console.log("  diikuti:", t.teks.slice(0, 50), "->", n, "dokumen");
        } catch (e) {
          console.log("  gagal mengikuti", t.alamat.slice(0, 100), String(e).split("\n")[0].slice(0, 100));
        } finally {
          await h2.close();
        }
      }
    }
  }
  await peramban.close();
  const unik = new Map();
  for (const h of hasil) if (!unik.has(h.alamat)) unik.set(h.alamat, h);
  fs.writeFileSync(fKeluar, JSON.stringify([...unik.values()], null, 1));
  console.log("tautan unik:", unik.size);
})();
