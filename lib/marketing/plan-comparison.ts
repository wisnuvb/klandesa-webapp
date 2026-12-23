/**
 * Tabel perbandingan di /harga (pola halaman harga Slack: kolom paket, baris fitur per kelompok, batas ditulis sebagai angka).
 * Semua angka dibaca dari FREE_LIMITS / PAID_FROM / katalog; jangan menulis ulang angka di sini. Hanya mencatat batas yang
 * benar-benar dipaksakan kode (lib/village-verification/gate.ts, lib/attendance/capacity.ts, lib/digitalArchive/storage-limit.ts).
 */
import { BILLING_CATALOG, formatIdr } from "@/lib/billing/catalog";
import { FREE_LIMITS, PAID_FROM } from "@/lib/marketing/offer";

/** "yes" = termasuk, "no" = tidak tersedia, "none" = tidak berlaku di kolom ini, string = batas/harga. */
export type ComparisonCell = "yes" | "no" | "none" | { text: string; note?: string };

export interface ComparisonRow {
  label: string;
  hint?: string;
  trial: ComparisonCell;
  free: ComparisonCell;
  paid: ComparisonCell;
}

export interface ComparisonGroup {
  title: string;
  rows: ComparisonRow[];
}

export const COMPARISON_COLUMNS = [
  { key: "trial", name: "Mode coba", caption: "Baru mendaftar, belum diverifikasi", price: "Rp0" },
  { key: "free", name: "Paket Gratis", caption: "Desa terverifikasi, tanpa tanggal berakhir", price: "Rp0" },
  { key: "paid", name: "Layanan tambahan", caption: "Opsional, bayar sesuai kebutuhan", price: "Sesuai layanan" },
] as const;

const arsipTiers = BILLING_CATALOG.arsip.tiers;
const arsipMax = arsipTiers.promax;

export const COMPARISON_GROUPS: ComparisonGroup[] = [
  {
    title: "Akses & data warga",
    rows: [
      {
        label: "Data warga",
        hint: "Jumlah warga yang boleh tersimpan",
        trial: { text: `Maks. ${FREE_LIMITS.unverifiedResidents} warga` },
        free: { text: "Tanpa batas" },
        paid: "none",
      },
      { label: "Impor data warga massal", trial: "no", free: "yes", paid: "none" },
      {
        label: "Tampil di aplikasi warga",
        hint: "Warga bisa mencari desa dan mendaftar dengan kode aktivasi",
        trial: "no",
        free: "yes",
        paid: "none",
      },
      { label: "Halaman Rapor Desa publik", trial: "no", free: "yes", paid: "none" },
    ],
  },
  {
    title: "Modul kerja desa",
    rows: [
      {
        label: "Kependudukan, kartu keluarga, dan perangkat desa",
        trial: { text: "Ya", note: `dalam batas ${FREE_LIMITS.unverifiedResidents} warga` },
        free: "yes",
        paid: "none",
      },
      {
        label: "Surat (37 jenis), antrian, pengaduan, dan pengumuman",
        trial: { text: "Ya", note: "untuk dicoba" },
        free: "yes",
        paid: "none",
      },
      {
        label: "Keuangan desa, APB Desa, Dana Desa, BLT, dan BUMDes",
        trial: { text: "Ya", note: "untuk dicoba" },
        free: "yes",
        paid: "none",
      },
      {
        label: "Perencanaan, SDGs Desa, GIS, dan program lapangan",
        trial: { text: "Ya", note: "untuk dicoba" },
        free: "yes",
        paid: "none",
      },
      { label: "Aplikasi seluler perangkat desa dan RT", trial: "yes", free: "yes", paid: "none" },
    ],
  },
  {
    title: "Absensi perangkat desa",
    rows: [
      {
        label: "Absensi QR",
        hint: "Jumlah perangkat desa dan lama riwayat yang bisa dilihat",
        trial: { text: `${FREE_LIMITS.attendanceStaff} perangkat`, note: `riwayat ${FREE_LIMITS.attendanceHistoryDays} hari` },
        free: { text: `${FREE_LIMITS.attendanceStaff} perangkat`, note: `riwayat ${FREE_LIMITS.attendanceHistoryDays} hari` },
        paid: { text: `Mulai ${PAID_FROM.attendanceCapacity}/bulan`, note: "tambah kapasitas dan riwayat" },
      },
      {
        label: "GPS radius kantor desa",
        trial: "no",
        free: "no",
        paid: { text: `${PAID_FROM.gps}/bulan` },
      },
    ],
  },
  {
    title: "Penyimpanan & AI",
    rows: [
      {
        label: "Arsip digital",
        hint: "File tidak dihapus bila langganan penyimpanan berakhir",
        trial: { text: `${FREE_LIMITS.arsipGb} GB` },
        free: { text: `${FREE_LIMITS.arsipGb} GB` },
        paid: {
          text: `${arsipTiers.starter.storageGb} sampai ${arsipMax.storageGb} GB`,
          note: `${formatIdr(arsipTiers.starter.monthlyFee)} sampai ${formatIdr(arsipMax.monthlyFee)}/bulan`,
        },
      },
      {
        label: "Kredit Asisten Desa AI",
        hint: "1 kredit untuk 1 pertanyaan",
        trial: { text: "0 kredit" },
        free: { text: `${FREE_LIMITS.aiCredits.toLocaleString("id-ID")} kredit`, note: "sekali, saat disetujui" },
        paid: {
          text: `Isi ulang mulai ${PAID_FROM.aiPackage}`,
          note: `${PAID_FROM.aiPackageCredits} kredit`,
        },
      },
    ],
  },
  {
    title: "Website & wilayah",
    rows: [
      {
        label: "Website Desa kustom",
        hint: "Dibangun dan dikelola tim Klandesa",
        trial: "no",
        free: "no",
        paid: {
          text: `${PAID_FROM.websiteSetup} di awal`,
          note: `12 bulan pertama termasuk, lalu ${PAID_FROM.websiteMonthly}/bulan`,
        },
      },
      {
        label: "Dashboard kabupaten dan kecamatan",
        hint: "Pantau banyak desa dari satu tempat",
        trial: "no",
        free: "no",
        paid: { text: "Hubungi kami", note: "lisensi sesuai jumlah desa" },
      },
    ],
  },
];
