// Ekspor simpanan laman (feasiflow_laman), simpanan pencarian (feasiflow_cari), dan alamat yang pernah dibaca agen
// (feasiflow_log, alat baca_laman) dari basis data Neon aplikasi FeasiFlow AI ke folder kerja lokal (_kerja/neon).
// Alamat basis data dibaca dari variabel lingkungan DATABASE_URL dan tidak pernah ditulis atau ditampilkan.
// Pemakaian: node skrip/ekspor-neon.cjs <folder-keluaran>
const fs = require("node:fs");
const path = require("node:path");

const modul = process.env.NODE_MODULES_FEASIFLOW
  ? path.join(process.env.NODE_MODULES_FEASIFLOW, "@neondatabase", "serverless")
  : "@neondatabase/serverless";
const { neon } = require(modul);

const keluar = path.resolve(process.argv[2] || "_kerja/neon");
fs.mkdirSync(keluar, { recursive: true });

(async () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL kosong");
  const sql = neon(process.env.DATABASE_URL);

  const kolom = await sql`SELECT table_name, column_name, data_type FROM information_schema.columns
    WHERE table_name IN ('feasiflow_laman', 'feasiflow_cari', 'feasiflow_log') ORDER BY table_name, ordinal_position`;
  console.log("kolom:", kolom.map((k) => `${k.table_name}.${k.column_name}`).join(", "));

  const laman = await sql`SELECT alamat, jalur, terbit, teks,
      to_char(diambil AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS diambil
    FROM feasiflow_laman ORDER BY diambil`;
  fs.writeFileSync(path.join(keluar, "laman.json"), JSON.stringify(laman));
  console.log("feasiflow_laman:", laman.length, "baris");

  const cari = await sql`SELECT kueri, tautan, to_char(dibuat AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS dibuat
    FROM feasiflow_cari ORDER BY dibuat`;
  fs.writeFileSync(path.join(keluar, "cari.json"), JSON.stringify(cari));
  console.log("feasiflow_cari:", cari.length, "baris");

  // Hanya argumen dan potongan keluaran alat baca_laman: cukup untuk mengetahui alamat mana yang gagal dibaca.
  const log = await sql`SELECT argumen, left(keluaran, 60000) AS keluaran,
      to_char(waktu AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS waktu
    FROM feasiflow_log WHERE alat = 'baca_laman' ORDER BY waktu`;
  fs.writeFileSync(path.join(keluar, "log-baca.json"), JSON.stringify(log));
  console.log("feasiflow_log baca_laman:", log.length, "baris");
})().catch((e) => {
  console.error("gagal:", String(e && e.message ? e.message : e).replace(/postgres(ql)?:\/\/\S+/gi, "[alamat-db]").slice(0, 300));
  process.exit(1);
});
