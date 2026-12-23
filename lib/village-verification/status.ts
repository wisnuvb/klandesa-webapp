/**
 * Status verifikasi desa (murni, aman untuk klien). Pendaftaran publik membuat desa UNVERIFIED ("mode coba"); data warga
 * sungguhan, aplikasi warga, dan halaman publik baru terbuka setelah dokumennya disetujui super admin.
 */
export const VERIFICATION_STATUSES = ["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

/** Batas data warga dalam mode coba: cukup untuk mencoba surat dan KK, tidak cukup untuk memindahkan data desa. */
export const UNVERIFIED_RESIDENT_LIMIT = 20;
export const VILLAGE_UNVERIFIED_CODE = "VILLAGE_UNVERIFIED";
export const VERIFICATION_PATH = "/verifikasi-desa";

/** Gagal tertutup: hanya nilai "VERIFIED" yang dianggap terverifikasi (select yang lupa kolom ini ikut ditolak). */
export function isVillageVerified(village: { verificationStatus?: string | null } | null | undefined): boolean {
  return village?.verificationStatus === "VERIFIED";
}

export function unverifiedMessage(feature: string): string {
  return `${feature} baru bisa dipakai setelah desa terverifikasi. Ajukan di halaman Verifikasi Desa.`;
}
