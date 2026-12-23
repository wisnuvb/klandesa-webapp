/**
 * Kalimat penawaran publik (model freemium, 2026-12): satu sumber untuk /harga, beranda, navbar, dan halaman iklan.
 * Angka selalu dibaca dari katalog dan aturan paket, jangan ditulis ulang di halaman.
 */
import { AI_CREDIT_PACKAGES, AI_FREE_CREDITS } from "@/lib/ai/credit-packages";
import { maxHistoryDaysForTier, staffLimitForTier } from "@/lib/attendance/capacity";
import { BILLING_CATALOG, formatIdr } from "@/lib/billing/catalog";
import { FREE_ARSIP_GB } from "@/lib/billing/free-plan";
import { UNVERIFIED_RESIDENT_LIMIT } from "@/lib/village-verification/status";

export const FREE_CTA = "Daftar gratis";
export const FREE_HEADLINE = "Gratis untuk desa terverifikasi";
export const PAID_ONLY_LINE = "Bayar hanya untuk layanan tambahan.";

export const FREE_LIMITS = {
  attendanceStaff: staffLimitForTier("FREE"),
  attendanceHistoryDays: maxHistoryDaysForTier("FREE"),
  arsipGb: FREE_ARSIP_GB,
  aiCredits: AI_FREE_CREDITS,
  unverifiedResidents: UNVERIFIED_RESIDENT_LIMIT,
} as const;

export const PAID_FROM = {
  websiteSetup: formatIdr(BILLING_CATALOG.website_custom.setupFee),
  websiteMonthly: formatIdr(BILLING_CATALOG.website_custom.monthlyFee),
  attendanceCapacity: formatIdr(BILLING_CATALOG.absensi.tiers.starter.monthlyFee),
  gps: formatIdr(BILLING_CATALOG.absensi_gps_addon.monthlyFee),
  arsip: formatIdr(BILLING_CATALOG.arsip.tiers.starter.monthlyFee),
  aiPackage: formatIdr(AI_CREDIT_PACKAGES[0].price),
  aiPackageCredits: AI_CREDIT_PACKAGES[0].credits,
} as const;

export const VERIFICATION_SUMMARY =
  "Daftar, konfirmasi email, lalu unggah SK jabatan dan surat penunjukan berkop desa. Tim kami memeriksanya secara manual.";
