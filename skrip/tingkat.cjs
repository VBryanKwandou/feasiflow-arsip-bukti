// Tingkat sumber, sama dengan aplikasi FeasiFlow AI (lib/tiga-agen/alat.ts tingkatSumber dan lib/agents-ts/search.ts tierOf):
// 1 resmi (seluruh *.go.id dan domain regulator), 2 ilmiah dan lembaga internasional, 3 media arus utama, 4 lainnya.
const TIER1 = ["ojk.go.id", "bps.go.id", "bi.go.id", "kemenkeu.go.id", "peraturan.go.id", "jdih.go.id"];
const TIER2_MEDIA = [
  "kontan.co.id", "bisnis.com", "katadata.co.id", "cnbcindonesia.com", "kompas.com", "tempo.co", "fintech.id",
  "techinasia.com", "dailysocial.id", "afpi.or.id", "antaranews.com", "rri.co.id", "detik.com", "cnnindonesia.com",
  "republika.co.id", "infobanknews.com",
];
const ILMIAH = ["doi.org", "worldbank.org", "jbs.cam.ac.uk", "imf.org", "adb.org", "oecd.org"];
const REPOSITORI = ["researchgate.net", "academia.edu", "scribd.com", "slideshare.net"];

function hostDari(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/\.$/, ""); } catch { return ""; }
}
const cocokDomain = (url, d) => {
  const h = hostDari(url);
  return !!h && (h === d || h.endsWith("." + d));
};
function tierOf(url) {
  if (TIER1.some((d) => cocokDomain(url, d)) || hostDari(url).endsWith(".go.id")) return 1;
  if (TIER2_MEDIA.some((d) => cocokDomain(url, d))) return 2;
  return 3;
}
function tingkatSumber(url) {
  if (REPOSITORI.some((d) => cocokDomain(url, d))) return 4;
  const t = tierOf(url);
  if (t === 1) return 1;
  if (ILMIAH.some((d) => cocokDomain(url, d))) return 2;
  return t === 2 ? 3 : 4;
}

/**
 * Laman yang teks lengkapnya boleh diarsipkan: situs resmi pemerintah dan regulator Indonesia (tingkat 1), serta
 * lembaga internasional yang menerbitkan dengan lisensi terbuka (World Bank, CC BY 4.0). Laman jurnal (doi.org),
 * media, dan situs perusahaan tidak diarsipkan teksnya.
 */
const TERBUKA_INTERNASIONAL = ["worldbank.org"];
function bolehArsipTeks(url) {
  const t = tingkatSumber(url);
  if (t === 1) return true;
  return t === 2 && TERBUKA_INTERNASIONAL.some((d) => cocokDomain(url, d));
}

module.exports = { hostDari, cocokDomain, tierOf, tingkatSumber, bolehArsipTeks };
