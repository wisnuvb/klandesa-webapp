import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { freePlanData, isFreePlan } from "@/lib/billing/free-plan";

export type SubscriptionStatusSummary = {
  subscriptionPlan?: string | null;
  subscriptionStatus?: string | null;
  subscriptionExpiry?: Date | null;
};

export type SubscriptionPhase = "trial" | "grace" | "active" | "inactive";

/** Lama uji coba lama; pendaftaran baru tidak lagi memakai uji coba (dipakai metrik desa lama). */
export const TRIAL_DAYS = 14;
/** Tampilkan banner peringatan saat paket berbayar akan habis dalam N hari. */
export const SUBSCRIPTION_EXPIRING_SOON_DAYS = 30;
export const SUBSCRIPTION_EXPIRING_URGENT_DAYS = 7;
/** Peringatan add-on modul bulanan akan habis. */
export const MODULE_ADDON_EXPIRING_SOON_DAYS = 7;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function isExpired(expiry: Date | null | undefined, now = Date.now()): boolean {
  if (!expiry) return false;
  return expiry.getTime() <= now;
}

/**
 * Fase langganan tanpa mutasi DB (sync). Model freemium: masa berlaku yang habis TIDAK mengunci desa, ia turun ke paket
 * gratis (fase "active"). "inactive" hanya untuk yang sengaja dimatikan admin (inactive/cancelled) atau status tak dikenal.
 */
export function resolveSubscriptionPhase(
  village: SubscriptionStatusSummary,
  now = Date.now(),
): SubscriptionPhase {
  const status = String(village.subscriptionStatus ?? "").toLowerCase();
  const expiry = village.subscriptionExpiry;

  if (status === "active") return "active";
  if (status === "trial") return isExpired(expiry, now) ? "active" : "trial";
  if (status === "grace") return isExpired(expiry, now) ? "active" : "grace";
  return "inactive";
}

export function isVillageSubscriptionReadable(
  village: SubscriptionStatusSummary,
  now = Date.now(),
): boolean {
  const phase = resolveSubscriptionPhase(village, now);
  return phase === "trial" || phase === "grace" || phase === "active";
}

export function isVillageSubscriptionWritable(
  village: SubscriptionStatusSummary,
  now = Date.now(),
): boolean {
  const phase = resolveSubscriptionPhase(village, now);
  return phase === "trial" || phase === "active";
}

/**
 * Backward-compatible: readable for GET/HEAD/OPTIONS, writable for mutations.
 * Without method → readable (UI status checks).
 */
export function isVillageSubscriptionActive(
  village: SubscriptionStatusSummary,
  method?: string,
  now = Date.now(),
): boolean {
  const m = method?.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") {
    return isVillageSubscriptionReadable(village, now);
  }
  if (m) {
    return isVillageSubscriptionWritable(village, now);
  }
  return isVillageSubscriptionReadable(village, now);
}

/** Paid subscription active (not trial/grace). */
export function isVillagePaidSubscriptionActive(
  village: SubscriptionStatusSummary,
  now = Date.now(),
): boolean {
  if (isFreePlan(village.subscriptionPlan)) return false;
  const status = String(village.subscriptionStatus ?? "").toLowerCase();
  if (status !== "active") return false;
  if (isExpired(village.subscriptionExpiry, now)) return false;
  return true;
}

export function getSubscriptionDaysRemaining(
  village: SubscriptionStatusSummary,
  now = Date.now(),
): number | null {
  const expiry = village.subscriptionExpiry;
  if (!expiry) return null;
  const diff = expiry.getTime() - now;
  if (diff <= 0) return 0;
  return Math.ceil(diff / MS_PER_DAY);
}

export type SubscriptionPhaseInfo = {
  phase: SubscriptionPhase;
  readable: boolean;
  writable: boolean;
  daysRemaining: number | null;
  status: string;
  expiry: string | null;
};

export function getSubscriptionPhaseInfo(
  village: SubscriptionStatusSummary,
  now = Date.now(),
): SubscriptionPhaseInfo {
  const phase = resolveSubscriptionPhase(village, now);
  return {
    phase,
    readable: phase === "trial" || phase === "grace" || phase === "active",
    writable: phase === "trial" || phase === "active",
    daysRemaining: getSubscriptionDaysRemaining(village, now),
    status: String(village.subscriptionStatus ?? "").toLowerCase(),
    expiry: village.subscriptionExpiry?.toISOString() ?? null,
  };
}

/**
 * Pindahkan desa yang masa uji coba/tenggang/langganannya habis ke paket gratis (ditulis saat pertama diakses).
 * `changed` = true hanya bila baris desa benar-benar ditulis; pemanggil yang sudah memegang baris desa cukup mengambil
 * ulang saat `changed`. Status yang dimatikan admin (inactive/cancelled) tidak disentuh.
 */
export async function applySubscriptionTransition(
  villageId: number,
  village: SubscriptionStatusSummary,
): Promise<{ phase: SubscriptionPhase; changed: boolean }> {
  const status = String(village.subscriptionStatus ?? "").toLowerCase();
  const lapsed = (status === "trial" || status === "grace" || status === "active") && isExpired(village.subscriptionExpiry);

  if (lapsed) {
    await prisma.village.update({ where: { id: villageId }, data: freePlanData() });
    return { phase: "active", changed: true };
  }

  return { phase: resolveSubscriptionPhase(village), changed: false };
}

/** Seperti applySubscriptionTransition, hanya mengembalikan fasenya. */
export async function resolveSubscriptionPhaseWithTransition(
  villageId: number,
  village: SubscriptionStatusSummary,
): Promise<SubscriptionPhase> {
  return (await applySubscriptionTransition(villageId, village)).phase;
}

const SUBSCRIPTION_EXEMPT_PREFIXES = [
  "/api/billing",
  "/api/village/onboarding",
  "/api/auth",
  // Tandai dibaca bukan perubahan data desa; tetap boleh saat trial/grace mode baca saja (rute memeriksa keterbacaan sendiri).
  "/api/notifications/read",
  // Ganti kata sandi sendiri: urusan keamanan akun, tidak boleh ikut terkunci saat langganan berakhir.
  "/api/account/password",
  // Izin efektif akun sendiri untuk menu/halaman di klien: tetap harus terbaca saat langganan berakhir (halaman Billing dll.).
  "/api/account/permissions",
];

export function isSubscriptionExemptPath(pathname: string): boolean {
  return SUBSCRIPTION_EXEMPT_PREFIXES.some((p) => pathname.startsWith(p));
}

export function subscriptionBlockedResponse(village?: SubscriptionStatusSummary) {
  const status = String(village?.subscriptionStatus ?? "").toLowerCase() || null;
  const expiry = village?.subscriptionExpiry ? village.subscriptionExpiry.toISOString() : null;
  const phase = village ? resolveSubscriptionPhase(village) : "inactive";
  return NextResponse.json(
    {
      error: "Langganan belum aktif. Silakan lakukan pembayaran untuk mengaktifkan fitur ini.",
      code: "SUBSCRIPTION_INACTIVE",
      subscription: { status, expiry, phase },
      billingUrl: "/billing",
    },
    { status: 402 },
  );
}

export function subscriptionReadOnlyResponse(village?: SubscriptionStatusSummary) {
  const info = village ? getSubscriptionPhaseInfo(village) : null;
  return NextResponse.json(
    {
      error:
        "Masa trial/grace dalam mode baca saja. Aktifkan paket untuk menambah atau mengubah data.",
      code: "SUBSCRIPTION_READ_ONLY",
      subscription: info,
      billingUrl: "/billing",
    },
    { status: 403 },
  );
}

export function assertSubscriptionForMethod(
  village: SubscriptionStatusSummary,
  method: string,
): NextResponse | null {
  const m = method.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") {
    if (!isVillageSubscriptionReadable(village)) {
      return subscriptionBlockedResponse(village);
    }
    return null;
  }
  if (!isVillageSubscriptionReadable(village)) {
    return subscriptionBlockedResponse(village);
  }
  if (!isVillageSubscriptionWritable(village)) {
    return subscriptionReadOnlyResponse(village);
  }
  return null;
}
