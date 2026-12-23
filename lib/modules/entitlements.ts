import type { DesaPackageTier } from "@/lib/billing/catalog";
import { BILLING_CATALOG } from "@/lib/billing/catalog";
import { LENGKAP_INCLUDED_MODULE_IDS, isLengkapPlan } from "@/lib/billing/lengkap";
import { opensAllModules } from "@/lib/billing/free-plan";
import { getModuleById, VILLAGE_MODULE_REGISTRY, type ModuleDefinition } from "./registry";

/** Tingkat syarat modul (starter/profesional/enterprise). Paket Lengkap bukan tingkat modul: ia berperingkat seperti starter (lihat lengkap.ts). */
export type PackageTier = Exclude<DesaPackageTier, "lengkap">;

const TIER_RANK: Record<PackageTier, number> = {
  starter: 1,
  profesional: 2,
  enterprise: 3,
};

export type ModuleEntitlementDef = {
  moduleId: string;
  minPackageTier: PackageTier;
  addonProductCode?: string;
  /** Modul khusus add-on tanpa tier paket (AI, GPS). */
  addonOnly?: boolean;
};

const CORE_STARTER_IDS = new Set([
  "dashboard",
  "data-warga",
  "data-kk",
  "data-perangkat",
  "data-jabatan",
  "statistik",
  "potensi",
  "anggaran",
  "koperasi",
  "ukm",
  "permohonan-warga",
  "layanan-mandiri",
  "layanan-surat",
  "pengumuman-desa",
  "forum-diskusi",
  "pengaduan-masyarakat",
  "aspirasi-publik",
  "bantuan-program-keluarga",
  "galeri-desa",
  "absensi",
  "arsip",
  "pengaturan-desa",
  "akses-pengguna",
  "billing",
  // Resource-limited modules — accessible to all tiers, capacity varies
  "keuangan",
  "bumdes",
  "pkk",
  "sdgs",
  "peta-infrastruktur",
  "sinkronisasi-data",
]);

const PROFESIONAL_IDS = new Set([
  "lingkungan",
  "pertanian",
  "partisipasi-rtrw",
  "rpjmdes",
  "website",
]);

const ENTERPRISE_IDS = new Set<string>();

const ADDON_ONLY: Record<string, string> = {
  "asisten-ai": "ai_credits",
};

function inferMinTier(moduleId: string): PackageTier {
  if (CORE_STARTER_IDS.has(moduleId)) return "starter";
  if (PROFESIONAL_IDS.has(moduleId)) return "profesional";
  if (ENTERPRISE_IDS.has(moduleId)) return "enterprise";
  return "starter";
}

function inferAddonCode(mod: ModuleDefinition): string | undefined {
  if (ADDON_ONLY[mod.id]) return ADDON_ONLY[mod.id];
  if (mod.billingAddon) return mod.billingAddon;
  if (PROFESIONAL_IDS.has(mod.id) && !mod.billingAddon) {
    return mod.id.replace(/-/g, "_");
  }
  return undefined;
}

function buildEntitlements(): ModuleEntitlementDef[] {
  return VILLAGE_MODULE_REGISTRY.map((mod) => ({
    moduleId: mod.id,
    minPackageTier: inferMinTier(mod.id),
    addonProductCode: inferAddonCode(mod),
    addonOnly: Boolean(ADDON_ONLY[mod.id]),
  }));
}

export const MODULE_ENTITLEMENTS: ModuleEntitlementDef[] = buildEntitlements();

const ENTITLEMENT_BY_ID = new Map(
  MODULE_ENTITLEMENTS.map((e) => [e.moduleId, e]),
);

export function getModuleEntitlement(moduleId: string): ModuleEntitlementDef | undefined {
  return ENTITLEMENT_BY_ID.get(moduleId);
}

export function tierMeetsMinimum(
  villageTier: string | null | undefined,
  required: PackageTier,
): boolean {
  const normalized = String(villageTier ?? "starter").toLowerCase() as PackageTier;
  const rank = TIER_RANK[normalized] ?? 0;
  return rank >= TIER_RANK[required];
}

/**
 * Tier efektif. Trial desa paket lama = profesional. Trial Paket Lengkap tidak dinaikkan:
 * desa mencoba persis apa yang akan dibeli (semua fitur dibuka lewat LENGKAP_INCLUDED_MODULE_IDS).
 */
export function effectivePackageTier(
  subscriptionPlan: string | null | undefined,
  subscriptionStatus: string | null | undefined,
): PackageTier {
  const status = String(subscriptionStatus ?? "").toLowerCase();
  if (status === "trial" && !isLengkapPlan(subscriptionPlan)) return "profesional";
  const plan = String(subscriptionPlan ?? "starter").toLowerCase() as PackageTier;
  if (plan === "profesional" || plan === "enterprise") return plan;
  return "starter";
}

export type ActiveModuleSub = {
  moduleCode: string;
  planCode: string | null;
  expiryDate: Date;
};

/** Module IDs that are accessible to all tiers but with resource limits for Starter. */
export const RESOURCE_LIMITED_IDS = new Set([
  "keuangan",
  "bumdes",
  "pkk",
  "sdgs",
  "peta-infrastruktur",
  "sinkronisasi-data",
]);

export type ModuleAccessResult = {
  entitled: boolean;
  source: "package" | "addon" | null;
  minPackageTier: PackageTier;
  addonMonthlyFee: number | null;
  locked: boolean;
  /** True when the module is accessible but resource-limited (Starter without add-on). */
  hasResourceLimit?: boolean;
  /** ISO expiry add-on bulanan (jika akses via add-on). */
  addonExpiry?: string | null;
  addonDaysRemaining?: number | null;
};

export function getModuleAddonMonthlyFee(addonCode: string | undefined): number | null {
  if (!addonCode) return null;
  const moduleAddons = BILLING_CATALOG.module_addon as Record<
    string,
    { monthlyFee: number }
  >;
  if (moduleAddons[addonCode]) return moduleAddons[addonCode].monthlyFee;
  if (addonCode === "absensi") {
    return BILLING_CATALOG.absensi.tiers.starter.monthlyFee;
  }
  if (addonCode === "arsip") {
    return BILLING_CATALOG.arsip.tiers.starter.monthlyFee;
  }
  if (addonCode === "ai_credits") return null;
  if (addonCode === "absensi_gps_addon") {
    return BILLING_CATALOG.absensi_gps_addon.monthlyFee;
  }
  return null;
}

export function resolveModuleAccess(
  moduleId: string,
  opts: {
    subscriptionPlan: string | null | undefined;
    subscriptionStatus: string | null | undefined;
    subscriptionReadable: boolean;
    activeAddons: ActiveModuleSub[];
    websiteActive?: boolean;
    absensiGpsActive?: boolean;
  },
): ModuleAccessResult {
  const ent = getModuleEntitlement(moduleId);
  const mod = getModuleById(moduleId);
  if (!ent || !mod) {
    return {
      entitled: true,
      source: "package",
      minPackageTier: "starter",
      addonMonthlyFee: null,
      locked: false,
    };
  }

  if (moduleId === "pengaturan-desa" || moduleId === "akses-pengguna" || moduleId === "billing" || moduleId === "dashboard") {
    return {
      entitled: opts.subscriptionReadable,
      source: "package",
      minPackageTier: ent.minPackageTier,
      addonMonthlyFee: null,
      locked: !opts.subscriptionReadable,
    };
  }

  const effectiveTier = effectivePackageTier(
    opts.subscriptionPlan,
    opts.subscriptionStatus,
  );
  // Paket gratis dan Paket Lengkap berperingkat seperti Starter, tetapi membuka penuh semua modul fitur (lengkap.ts).
  const lengkapIncludes =
    opensAllModules(opts.subscriptionPlan) && LENGKAP_INCLUDED_MODULE_IDS.has(moduleId);
  const inPackage = tierMeetsMinimum(effectiveTier, ent.minPackageTier) || lengkapIncludes;

  const addonCode = ent.addonProductCode;
  const now = Date.now();
  const activeAddon =
    addonCode &&
    opts.activeAddons.find(
      (s) =>
        s.moduleCode === addonCode && s.expiryDate.getTime() > now,
    );
  const hasAddon = Boolean(activeAddon);
  const addonDaysRemaining = activeAddon
    ? Math.max(
        0,
        Math.ceil((activeAddon.expiryDate.getTime() - now) / (24 * 60 * 60 * 1000)),
      )
    : null;

  const websiteEntitled =
    moduleId === "website" && opts.websiteActive === true;

  const entitled =
    opts.subscriptionReadable &&
    (inPackage || hasAddon || websiteEntitled);

  const hasResourceLimit =
    RESOURCE_LIMITED_IDS.has(moduleId) &&
    opts.subscriptionReadable &&
    Boolean(entitled) &&
    !hasAddon &&
    !lengkapIncludes &&
    effectiveTier === "starter";

  return {
    entitled: Boolean(entitled),
    source: inPackage ? "package" : hasAddon || websiteEntitled ? "addon" : null,
    minPackageTier: ent.minPackageTier,
    // Modul yang sudah termasuk di Paket Lengkap tidak ditawarkan sebagai add-on.
    addonMonthlyFee: lengkapIncludes ? null : getModuleAddonMonthlyFee(addonCode),
    locked: opts.subscriptionReadable && !entitled,
    hasResourceLimit,
    addonExpiry: activeAddon ? activeAddon.expiryDate.toISOString() : null,
    addonDaysRemaining,
  };
}

export function listModuleEntitlementsForVillage(opts: {
  subscriptionPlan: string | null | undefined;
  subscriptionStatus: string | null | undefined;
  subscriptionReadable: boolean;
  activeAddons: ActiveModuleSub[];
  websiteActive?: boolean;
}): Record<string, ModuleAccessResult> {
  const out: Record<string, ModuleAccessResult> = {};
  for (const ent of MODULE_ENTITLEMENTS) {
    out[ent.moduleId] = resolveModuleAccess(ent.moduleId, opts);
  }
  return out;
}
