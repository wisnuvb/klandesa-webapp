/**
 * Paket gratis (model freemium, 2026-12-23): desa terverifikasi memakai semua modul kerja tanpa biaya dan tanpa masa
 * berlaku. Yang berbayar hanya nilai tambah: website desa, kapasitas/GPS absensi, penyimpanan arsip, kredit AI.
 * Murni (tanpa DB) agar aman dipakai klien.
 */
import { isLengkapPlan } from "@/lib/billing/lengkap";

export const FREE_PLAN = "gratis" as const;
/** Kuota arsip bawaan paket gratis (GB). */
export const FREE_ARSIP_GB = 1;

export function isFreePlan(plan: unknown): boolean {
  return String(plan ?? "").toLowerCase() === FREE_PLAN;
}

/** Paket yang membuka penuh modul kerja: paket gratis dan Paket Lengkap (pembeli lama). */
export function opensAllModules(plan: unknown): boolean {
  return isFreePlan(plan) || isLengkapPlan(plan);
}

/** Nilai kolom desa untuk paket gratis (tanpa masa berlaku). */
export function freePlanData() {
  return { subscriptionPlan: FREE_PLAN, subscriptionStatus: "active", subscriptionExpiry: null, storageLimit: FREE_ARSIP_GB };
}
